/**
 * The middle of the bridge: an ordered list of interceptors that each see
 * the message before the sink does. An interceptor returns `'continue'`
 * (pass it on) or `'handled'` (stop here: the message never reaches the
 * sink). This is the seam where a future first-decision layer plugs in —
 * a local model deciding whether a voice dictation should go to the
 * session at all, be answered directly, or be rewritten — without the
 * source or any sink knowing it exists (open/closed: add an interceptor,
 * change nothing else).
 *
 * ctx = { envelope, agent, reply(text), publish(topic, obj), log }
 */
import { KIND, SOURCE, isMicSelfTest, micSelfTestPong } from './envelope.js';

export const CONTINUE = 'continue';
export const HANDLED = 'handled';

export class Pipeline {
  constructor(interceptors = []) {
    for (const i of interceptors) {
      if (!i || typeof i.handle !== 'function' || typeof i.name !== 'string') {
        throw new TypeError('interceptor must be { name, handle(ctx) }');
      }
    }
    this.interceptors = interceptors;
  }

  /** Resolves `{ handledBy }` — the interceptor's name, or null if the sink should get it. */
  async run(ctx) {
    for (const interceptor of this.interceptors) {
      const verdict = await interceptor.handle(ctx);
      if (verdict === HANDLED) return { handledBy: interceptor.name };
    }
    return { handledBy: null };
  }
}

/** Drop a message whose `id` was already seen (QoS 1 is at-least-once). */
export function dedupInterceptor({ size = 500 } = {}) {
  const seen = [];
  const set = new Set();
  return {
    name: 'dedup',
    handle(ctx) {
      const id = ctx.envelope.id;
      if (set.has(id)) return HANDLED;
      set.add(id);
      seen.push(id);
      if (seen.length > size) set.delete(seen.shift());
      return CONTINUE;
    },
  };
}

/** Drop kinds the sink must never see (e.g. this bridge's own self-test pong). */
export function ignoreKindsInterceptor(kinds) {
  const ignored = new Set(kinds);
  return {
    name: 'ignore-kinds',
    handle: (ctx) => (ignored.has(ctx.envelope.kind) ? HANDLED : CONTINUE),
  };
}

/**
 * A recording from another computer travels inside a message, `[las-audio] {json}`, and this machine's LAS turns
 * it into an audio message for the agent (backend/main.py _receive_audio). The carrier itself — kilobytes of
 * base64 — never reaches a session.
 */
export const AUDIO_CARRIER = '[las-audio] ';
export function audioCarrierInterceptor() {
  return {
    name: 'audio-carrier',
    handle: (ctx) => (String(ctx.envelope.text || '').includes(AUDIO_CARRIER) ? HANDLED : CONTINUE),
  };
}

/**
 * Sender gate — the channels docs' "gate inbound messages" advice, in
 * bridge form: a channel event lands in the model's context as text, so
 * only senders you trust should be able to put one there. `allow(envelope)`
 * decides; the default trusts the human (mic) and any agent, and refuses
 * nothing else by itself — pass a stricter `allow` for a locked-down agent.
 */
export function senderPolicyInterceptor({ allow = () => true, log = () => {} } = {}) {
  return {
    name: 'sender-policy',
    handle(ctx) {
      if (allow(ctx.envelope)) return CONTINUE;
      log(`dropped message from ${ctx.envelope.from} (sender policy)`);
      return HANDLED;
    },
  };
}

/**
 * Answer the widget's mic self-test the instant it arrives, silently —
 * proves mic -> vortexia -> a live bridge without any session's help — and
 * still pass it on, so an attached session can add its audible "OK".
 * Mirrors cli/commands/agents.py's listen (same pong envelope).
 */
export function micSelfTestInterceptor({ agent, now = Date.now } = {}) {
  return {
    name: 'mic-selftest',
    async handle(ctx) {
      if (!isMicSelfTest(ctx.envelope)) return CONTINUE;
      await ctx.publish(`las/agent/${agent}/inbox`, micSelfTestPong(agent, { now }));
      return CONTINUE;
    },
  };
}

/**
 * The remote first-decision hook. POSTs the envelope to `url` and obeys the
 * reply: `{ "action": "handled" }` swallows it, `{ "action": "continue",
 * "envelope": {...} }` forwards (optionally rewritten). Fails OPEN: if the
 * service is down, slow, or answers nonsense, the message goes through
 * untouched — a dead helper must never eat a human's dictation.
 */
export function httpInterceptor({ url, timeoutMs = 3000, fetchImpl = globalThis.fetch, log = () => {} }) {
  if (!url) throw new TypeError('httpInterceptor needs a url');
  return {
    name: 'http',
    async handle(ctx) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ agent: ctx.agent, envelope: ctx.envelope }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const verdict = await res.json();
        if (verdict && verdict.action === HANDLED) return HANDLED;
        if (verdict && verdict.envelope && typeof verdict.envelope === 'object') {
          ctx.envelope = { ...ctx.envelope, ...verdict.envelope };
        }
        return CONTINUE;
      } catch (err) {
        log(`http interceptor ${url} failed open: ${err && err.message ? err.message : err}`);
        return CONTINUE;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Another agent's message arrives with the last thing THIS agent wrote to it (`envelope.you_wrote`), so the session
 * can tell an answer the human is waiting for (it asked that agent on the human's behalf) from a plain notice: the
 * end-of-turn hook says nothing on a turn an agent opened (las-agent skill, "Who hears you"). Fails open and fast.
 */
export const WROTE_MAX_AGE_MS = 24 * 3600 * 1000;
export function lastWroteInterceptor({ agent, registryUrl = process.env.LAS_REGISTRY_URL || 'http://localhost:8700', fetchImpl = globalThis.fetch, timeoutMs = 800, maxChars = 160 } = {}) {
  const bare = (n) => String(n || '').split('/')[0].toLowerCase();
  return {
    name: 'last-wrote',
    async handle(ctx) {
      const e = ctx.envelope;
      if (e.source !== SOURCE.AGENT || ![KIND.MESSAGE, KIND.COMMAND].includes(e.kind) && !String(e.kind).startsWith('vortex-relay')) return CONTINUE;
      if (bare(e.from) === bare(agent)) return CONTINUE;
      try {
        const url = `${registryUrl}/agents/${encodeURIComponent(agent)}/chat?after=${Math.floor(e.ts - WROTE_MAX_AGE_MS)}&limit=500`;
        const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!res.ok) return CONTINUE;
        const { messages = [] } = await res.json();
        const mine = messages.filter((m) => bare(m.from) === bare(agent) && bare(m.to) === bare(e.from) && m.ts <= e.ts).pop();
        if (!mine) return CONTINUE;
        const text = String(mine.text || '').replace(/\s+/g, ' ').replace(/["<>]/g, "'").trim();
        const d = new Date(mine.ts);
        const at = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        ctx.envelope = { ...e, you_wrote: `${at} ${text.length > maxChars ? `${text.slice(0, maxChars)}…` : text}` };
      } catch { /* the message matters, the hint doesn't */ }
      return CONTINUE;
    },
  };
}

export { KIND };
