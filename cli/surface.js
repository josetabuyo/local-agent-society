  // ── shared by every page that is also a widget (cli/surface.js, put here when the page is rendered) ──
  // The door (a desktop left behind, seen as a Mission Control thumbnail): the halftone that much closer.
  const LAS_DOOR_ZOOM = 9;
  const lasMake = (tag, props = {}) => Object.assign(document.createElement(tag), props);
  // One page for every size of window: its name goes in html[data-size] and surface.css does the rest.
  const lasSize = (w, h) => w <= 140 && h <= 140 ? 'icon' : h < 130 ? (w < 200 ? 'icon' : 'title') : h < 280 ? 'notice' : h < 480 && w <= 600 ? 'glance' : 'page';
  // One opacity per named size (the double-click round, widget-electron/surfaces.js SIZES), chosen in the wheel; any
  // size in between gets the one interpolated between its two neighbours, by area (on a log scale: an icon and a
  // title differ as much as a page and the whole screen).
  const LAS_SIZES = [['icon', 72, 72], ['title', 300, 84], ['notice', 340, 190], ['glance', 360, 420], ['page', 440, 680]];
  const lasOpacities = (p = {}) => { const mid = Number.isFinite(p.opacity) ? p.opacity : .72;
    return { icon: 1, title: 1, notice: mid, glance: mid, page: mid, full: 1, ...(p.opacities || {}) }; };
  const lasOpacity = (w, h, W, H, p) => {
    const o = lasOpacities(p), at = [...LAS_SIZES.map(([id, sw, sh]) => [Math.log(sw * sh), o[id]]), [Math.log(Math.max(W * H, 440 * 680 * 2)), o.full]];
    const x = Math.log(Math.max(1, w * h));
    if (x <= at[0][0]) return at[0][1];
    for (let i = 1; i < at.length; i++) if (x <= at[i][0]) { const [a, va] = at[i - 1], [b, vb] = at[i]; return va + (vb - va) * (x - a) / (b - a); }
    return at[at.length - 1][1];
  };
  // Black or white, whichever reads on `hex` (cli/commands/page.py on_color): a color changed live repaints at once.
  const lasOnColor = hex => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
    const l = .2126 * r + .7152 * g + .0722 * b; return (l + .05) / .05 >= 1.05 / (l + .05) ? '#000000' : '#ffffff'; };
  // The dock's top row, the window's own little title bar (the same on every page): the house on the left, when
  // there is a level above; the rest of the row carries the window (nothing drawn: the empty band is the grip); the
  // size button and the ✕ on the right. In a browser tab there is no window to carry, size or close: the row is
  // only there for the house. `up(go, label)`: the house goes one level up (a function or an address), or goes away.
  const lasBar = ({ es, shell, dock }) => {
    const root = document.documentElement, svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    const bar = dock.insertBefore(lasMake('div', { className: 'bar' }), dock.firstChild);
    const knob = (cls, label, d, act) => { const b = bar.appendChild(lasMake('button', { type: 'button', className: cls, title: label, innerHTML: svg(d), onclick: act })); b.setAttribute('aria-label', label); return b; };
    let go = null;
    // The conversation, always first, over the wheel and the voice, whether there is a house beside it or not: everyone in this page's scope talking, in time
    // (cli/panel.js opens it on this event: the bar knows nothing of the panel)
    knob('talk', es ? 'La conversación: todos los de acá, en el tiempo' : 'The conversation: everyone here, in time',
      '<path d="M4 5h11v8H9l-4 3v-3H4z"/><path d="M15 9h5v8h-1v3l-4-3h-5v-1"/>', () => document.dispatchEvent(new CustomEvent('las:talk')));
    const house = knob('up', '', '<path d="M3.5 11.5L12 4l8.5 7.5"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>', () => { if (typeof go === 'function') go(); else if (go) location.href = go; });
    bar.appendChild(lasMake('span', { className: 'drag', title: shell ? (es ? 'Arrastrá para mover · contra un borde: media pantalla; contra una esquina: un cuarto' : 'Drag to move · against an edge: half the screen; into a corner: a quarter') : '' }));
    if (shell) {
      // Size: a tap goes to the next size (like a double-click); held and dragged it is a dial, from the icon to the whole
      // screen, live, with the window staying under the hand (right or down: bigger). Let go wide, it settles into
      // the whole screen or a half, so its corners are where they always are (widget-electron/surfaces.js dialSettle).
      const sizer = knob('size', es ? 'Tamaño: tocá para el siguiente, o mantené y arrastrá para achicar o agrandar' : 'Size: tap for the next one, or hold and drag to shrink or grow', '<path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6"/>', null);
      sizer.style.touchAction = 'none';
      const NAMES = es ? ['Ícono', 'Título', 'Novedad', 'Vistazo', 'Página', 'Pantalla'] : ['Icon', 'Title', 'News', 'Glance', 'Page', 'Screen'];
      const dial = document.body.appendChild(lasMake('div', { className: 'dial', hidden: true }));
      dial.append(...NAMES.map(n => lasMake('span', { textContent: n })), lasMake('i'));
      sizer.addEventListener('pointerdown', e => {
        if (e.button) return;
        e.preventDefault(); sizer.setPointerCapture(e.pointerId);
        const x0 = e.screenX, y0 = e.screenY, mid = () => { const r = sizer.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
        let s0 = null, s = null, dialing = false;
        // after each new size has been laid out, say where the button landed: the window moves so it stays put
        const landed = () => { if (dialing) requestAnimationFrame(() => shell.dialAt(...mid())); };
        const move = ev => {
          if (!dialing && Math.abs(ev.screenX - x0) + Math.abs(ev.screenY - y0) < 5) return;
          if (!dialing) { dialing = true; addEventListener('resize', landed); shell.dialStart(...mid()).then(v => { s0 = v; }); }
          if (s0 == null) return;
          s = Math.max(0, Math.min(1, s0 + (ev.screenX - x0 + ev.screenY - y0) / 420));
          dial.style.top = dock.getBoundingClientRect().bottom + 10 + 'px'; dial.hidden = false;
          dial.style.setProperty('--at', s);
          shell.dial(s);
        };
        const up = ev => {
          sizer.removeEventListener('pointermove', move); sizer.removeEventListener('pointerup', up); sizer.removeEventListener('pointercancel', up);
          dial.hidden = true; removeEventListener('resize', landed);
          if (dialing) shell.dialEnd(s ?? s0 ?? 0);
          else if (ev.type === 'pointerup') {
            // a tap: the next size, grown down and to the left, the button kept under the hand
            const once = () => { removeEventListener('resize', once); requestAnimationFrame(() => shell.dialAt(...mid())); };
            addEventListener('resize', once); setTimeout(() => removeEventListener('resize', once), 900);
            shell.next(root.dataset.size, ...mid());
          }
        };
        sizer.addEventListener('pointermove', move); sizer.addEventListener('pointerup', up); sizer.addEventListener('pointercancel', up);
      });
      knob('x', es ? 'Cerrar' : 'Close', '<path d="M6 6l12 12M18 6L6 18"/>', () => shell.close());
    }
    const show = () => { house.hidden = !go; };
    show();
    return { up: (to, label) => { go = to || null; house.title = label || ''; house.setAttribute('aria-label', house.title); show(); } };
  };
  // The name at the small sizes and on the door, as big as the window takes. False on a whole page: it fits its own.
  const lasFitSmall = (head, cover, shell) => {
    const root = document.documentElement, size = root.dataset.size, door = 'door' in root.dataset;
    if (size === 'page' && !door) return false;
    head.style.fontSize = '100px'; head.style.width = 'max-content';
    const left = parseFloat(getComputedStyle(head).paddingLeft), text = head.offsetWidth - left * 2;
    head.style.width = '';
    // One size per size of window, the same for every agent; a name too long for the width shrinks to fit it. As a
    // window the dock floats over the name and comes only with the hand, so the name never makes room for it; in a
    // browser tab (no shell) the dock is always there and the name stops short of it.
    const dock = document.querySelector('.dock');
    const room = cover.clientWidth - left - (door || shell ? left : dock && getComputedStyle(dock).display !== 'none' ? dock.offsetWidth + 22 : 62);
    const standard = door ? innerHeight * .4 : { icon: 0, title: 40, notice: 46, glance: 52 }[size] ?? 52;
    const px = Math.max(0, Math.min(100 * room / text, standard, innerHeight * .7));
    // never a smudge: a name that would go under 22px shows as the icon (its initials) instead (Javier, 2026-12-21)
    if (px < 22 && !door && size !== 'icon') { root.dataset.size = 'icon'; return true; }
    head.style.fontSize = px + 'px';
    return true;
  };
  // The dock's lead: the mic in the middle, for a terminal you talk to, or the keyboard, for one you type to. Carry
  // one onto the other and they swap places and sizes, in one movement (FLIP); kept per agent on this machine.
  const lasLead = (dock, agent, toggle = false) => {
    const key = 'las-lead:' + agent;
    let lead = ''; try { lead = localStorage[key] || ''; } catch {}
    if (toggle) lead = dock.dataset.lead === 'keys' ? '' : 'keys';
    const els = [dock.querySelector('.mic'), dock.querySelector('.keys')].filter(Boolean), before = els.map(e => e.getBoundingClientRect());
    if (lead) dock.dataset.lead = lead; else delete dock.dataset.lead;
    if (!toggle) return;
    document.dispatchEvent(new CustomEvent('las:lead'));
    try { if (lead) localStorage[key] = lead; else delete localStorage[key]; } catch {}
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    els.forEach((e, i) => {
      const a = before[i], b = e.getBoundingClientRect();
      if (!a.width || !b.width) return;
      // they go round each other, each on its own arc, one growing while the other shrinks
      const dx = a.left + a.width / 2 - b.left - b.width / 2, dy = a.top + a.height / 2 - b.top - b.height / 2, k = a.width / b.width, bow = .42;
      e.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})`, easing: 'cubic-bezier(.4, 0, .7, .6)' },
                 { transform: `translate(${dx / 2 - dy * bow}px, ${dy / 2 + dx * bow}px) scale(${(k + 1) / 2})`, easing: 'cubic-bezier(.3, .4, .2, 1)', offset: .42 },
                 { transform: 'scale(1.07)', offset: .82 }, { transform: 'none' }], { duration: 560 });
    });
  };
  // The keyboard carried onto the mic swaps them too.
  const lasLeadDrag = (dock, agent) => {
    const keys = dock.querySelector('.keys'), mic = dock.querySelector('.mic');
    if (!keys || !mic) return;
    let from = null, moved = false;
    keys.addEventListener('pointerdown', e => { if (e.button) return; from = { x: e.clientX, y: e.clientY }; moved = false; keys.setPointerCapture(e.pointerId); });
    keys.addEventListener('pointermove', e => {
      if (!from) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (!moved && Math.hypot(dx, dy) < 14) return;
      moved = true; keys.style.transform = `translate(${dx}px, ${dy}px)`; keys.style.zIndex = 5;
      const r = mic.getBoundingClientRect(); mic.classList.toggle('las-drop', e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
    });
    const end = e => {
      if (!from) return;
      from = null; keys.style.transform = ''; keys.style.zIndex = '';
      const hit = mic.classList.contains('las-drop'); mic.classList.remove('las-drop');
      if (moved && hit && e.type === 'pointerup') lasLead(dock, agent, true);
    };
    keys.addEventListener('pointerup', end); keys.addEventListener('pointercancel', end);
    keys.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopImmediatePropagation(); moved = false; } }, true);
  };
  // An agent's tile (its card, its chip, its name in a list) carried off the page and let go anywhere: its widget is
  // there, where the hand was. In the app the slab under the hand is a window of its own, so it leaves this one; in a
  // browser tab it is drawn here and the app is asked for the widget. Back on its own spot, or Esc: nothing happens.
  // `knows(name)`: only agents of this computer have a widget here.
  const lasLift = ({ shell, knows, color = () => null, fail = () => {} }) => {
    const TILE = '[data-lift], .card[data-name], .tile[data-name], a[data-open]';
    let from = null, ghost = null, moved = false;
    const tileAt = t => { const el = t.closest?.(TILE), n = el && (el.dataset.lift || el.dataset.name || el.dataset.open); return n && knows(n) ? { el, name: n } : null; };
    document.addEventListener('dragstart', e => { if (tileAt(e.target)) e.preventDefault(); }, true);   // not the link's own drag
    document.addEventListener('selectstart', e => { if (from) e.preventDefault(); }, true);
    document.addEventListener('pointerdown', e => {
      moved = false;
      if (e.button || e.pointerType === 'touch' || e.ctrlKey || e.metaKey || e.target.closest?.('.mic, .copy, .ref, input, select, textarea, button:not([data-lift])')) return;
      // the innermost one: a chip inside a card is its own agent
      const chip = e.target.closest?.('a[data-open]:not(.open), [data-lift]'), t = (chip && tileAt(chip)) || tileAt(e.target);
      if (t) from = { ...t, x: e.clientX, y: e.clientY, home: t.el.getBoundingClientRect(), id: e.pointerId };
    }, true);
    document.addEventListener('las:held', () => { if (!moved) from = null; });   // held still: it talks, it isn't carried
    const end = (e, drop) => {
      const f = from; from = null;
      if (!f || !moved) return;
      document.documentElement.classList.remove('las-lifting');
      ghost?.remove(); ghost = null;
      setTimeout(() => { moved = false; }, 0);
      const back = !drop || (e.clientX >= f.home.left && e.clientX <= f.home.right && e.clientY >= f.home.top && e.clientY <= f.home.bottom);
      if (shell?.lift) return shell.lift(back ? 'cancel' : 'drop');
      if (!back) fetch(`/agents/${encodeURIComponent(f.name)}/page-widget?x=${Math.round(e.screenX)}&y=${Math.round(e.screenY)}`, { method: 'POST' }).then(r => { if (!r.ok) throw 0; }).catch(() => fail(f.name));
    };
    addEventListener('pointermove', e => {
      if (!from || e.pointerId !== from.id) return;
      if (!moved) {
        if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < 10) return;
        moved = true;
        // held by the page itself: the list it came from may be drawn again meanwhile
        try { document.documentElement.setPointerCapture(e.pointerId); } catch {}
        document.documentElement.classList.add('las-lifting');
        if (shell?.lift) shell.lift('start', from.name);
        else {
          const ink = color(from.name);
          ghost = document.body.appendChild(lasMake('div', { className: 'las-ghost', textContent: from.name }));
          if (ink) { ghost.style.background = ink.color; ghost.style.color = ink.on_color; }
        }
      }
      if (ghost) { ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; }
    }, true);
    addEventListener('pointerup', e => end(e, true), true);
    addEventListener('pointercancel', e => end(e, false), true);
    addEventListener('keydown', e => { if (e.key === 'Escape' && from && moved) { e.stopPropagation(); end(e, false); } }, true);
    addEventListener('click', e => { if (moved) { moved = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);   // the click that ends a carry
  };
  // Go to an agent's window, wherever it is, as a click on its notification does.
  const lasGo = (shell, name) => shell?.go ? shell.go(name) : fetch(`/agents/${encodeURIComponent(name)}/page-widget?focus=1`, { method: 'POST' });
  // The mic, raw: stereo when it is. Some Macs say "two channels" for their one built-in mic and then hand over pure
  // zeros (uy-mac, 2026-12-31: every take silent), so a stereo mic proves it sounds once; if it doesn't, it is opened
  // as one channel, and that is remembered for that mic.
  const lasOpenMic = async () => {
    const key = id => 'las-mic:' + id, known = id => { try { return localStorage[key(id)]; } catch { return ''; } }, keep = (id, v) => { try { localStorage[key(id)] = v; } catch {} };
    const get = n => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: n, sampleRate: { ideal: 48000 }, sampleSize: { ideal: 24 } } });
    const stream = await get({ ideal: 2 }), { channelCount = 1, deviceId = '' } = stream.getAudioTracks()[0].getSettings(), was = known(deviceId);
    if (channelCount < 2 || was === 'stereo') return stream;
    if (was !== 'mono') {
      const ctx = new AudioContext(), ear = ctx.createAnalyser(), data = new Float32Array(ear.fftSize);
      ctx.createMediaStreamSource(stream).connect(ear);
      let heard = false;
      for (let i = 0; i < 12 && !heard; i++) { await new Promise(r => setTimeout(r, 40)); ear.getFloatTimeDomainData(data); heard = data.some(v => v !== 0); }
      ctx.close().catch(() => {});
      if (heard) { keep(deviceId, 'stereo'); return stream; }
      keep(deviceId, 'mono');
    }
    stream.getTracks().forEach(t => t.stop());
    return get({ exact: 1 }).catch(() => get(1));
  };
  // A take of nothing but zeros is never sent; that mic is tried again as one channel.
  const lasSilent = r => { if (r.chunks.some(c => c.some(v => v !== 0))) return false; try { const id = r.stream?.getAudioTracks()[0].getSettings().deviceId || ''; if (r.channels > 1) localStorage['las-mic:' + id] = 'mono'; } catch {} return true; };
  // Talking is one gesture everywhere: a press chooses (the mic, or an agent's chip), a short hold starts recording, and
  // it goes on until another press or the space bar sends it; Esc throws it away. The space bar held is the mic too,
  // once the mic is chosen (`data-armed` on the dock). `voice`: the page's mic { start(name), stop(send), live(), aim(name), target() }.
  const LAS_HOLD = 330;
  const lasHold = (el, tap, hold) => {
    let timer = null, from = null, did = false;
    const off = () => { clearTimeout(timer); timer = null; };
    el.addEventListener('pointerdown', e => { if (e.button) return; did = false; from = [e.clientX, e.clientY]; off(); timer = setTimeout(() => { timer = null; did = true; document.dispatchEvent(new CustomEvent('las:held')); hold(); }, LAS_HOLD); });
    el.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8) off(); });
    for (const k of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(k, off);
    el.addEventListener('click', () => { if (did) did = false; else tap(); });
  };
  const lasArm = (dock, on) => { if (on) dock.dataset.armed = ''; else delete dock.dataset.armed; document.dispatchEvent(new CustomEvent('las:aim')); };
  const lasSpace = (dock, voice) => {
    let timer = null, eat = false;
    const field = e => e.target.closest?.('input, textarea, select, [contenteditable]');
    addEventListener('keydown', e => {
      if (e.key !== ' ' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) { clearTimeout(timer); timer = null; return; }
      if (voice.live()) { e.preventDefault(); e.stopPropagation(); eat = true; if (!e.repeat) voice.stop(true); return; }
      if (!('armed' in dock.dataset) || field(e)) return;
      e.preventDefault(); e.stopPropagation(); eat = true;
      if (!e.repeat) { clearTimeout(timer); timer = setTimeout(() => { timer = null; voice.start(voice.target()); }, LAS_HOLD); }
    }, true);
    addEventListener('keyup', e => { if (e.key !== ' ') return; clearTimeout(timer); timer = null; if (eat) { eat = false; e.preventDefault(); e.stopPropagation(); } }, true);
  };
  // One press and two on the same button, without making one press wait long: `one` runs after a moment; a slow
  // second press takes it back (it is a switch) before `two`.
  const lasPresses = (el, one, two) => {
    let timer = null, done = false;
    el.addEventListener('click', e => {
      if (e.detail >= 2) {
        if (e.detail > 2) return;
        clearTimeout(timer); timer = null;
        if (done) { done = false; one(); }
        two(); return;
      }
      done = false; clearTimeout(timer);
      if (!e.detail) { one(); return; }   // the keyboard
      timer = setTimeout(() => { timer = null; done = true; one(); }, 230);
    });
  };
  // The page as a desktop widget (`shell`: widget-electron/surface-preload.js): transparency, the door, carrying and
  // sizing the window, and the wheel and the speaker in the dock, where a browser tab has the language.
  // `termFor`: the agent whose folder the dock's terminal opens, when the window shows one that is not its own (the LAS
  // page zoomed on an agent); null = the window's own folder.
  const lasSurface = ({ es, shell, cover, layout, dock, carry, muteLabel, recolor, termFor = () => null }) => {
    const root = document.documentElement;
    root.dataset.shell = '';
    // See-through only at the sizes in between: tiny it must be found at a glance, and from half the screen on it is
    // what you are reading. An agent opened inside the LAS page (its frame) keeps the criterion of the window it is in.
    let wanted = {};
    const solid = p => {
      if (p && (p.opacity != null || p.opacities)) wanted = p;
      // An agent's own page takes its new color at once (the file catches up behind it: the backend rewrites its head).
      if (recolor && /^#[0-9a-f]{6}$/i.test(p?.color || '')) { root.style.setProperty('--agent', p.color); root.style.setProperty('--on-agent', lasOnColor(p.color)); }
      // The door and the panel are not sizes: the door is seen from afar (solid), the panel is read (its own sheet).
      const value = 'door' in root.dataset ? '100%' : Math.round(lasOpacity(innerWidth, innerHeight, screen.availWidth, screen.availHeight, wanted) * 100) + '%';
      for (const r of [root, ...[...document.querySelectorAll('iframe.frame')].map(f => f.contentDocument?.documentElement)]) if (r) { r.dataset.shell = ''; r.style.setProperty('--solid', value); }
    };
    addEventListener('resize', () => solid());
    document.addEventListener('load', e => { if (e.target.matches?.('iframe.frame')) solid(); }, true);
    let at = 0;
    const door = on => {   // the reader comes back to the line they left
      if (on === 'door' in root.dataset) return;
      if (on) { at = scrollY; root.dataset.door = ''; } else delete root.dataset.door;
      layout();
      if (!on) { scrollTo({ top: at, behavior: 'instant' }); document.dispatchEvent(new CustomEvent('las:look')); }
    };
    shell.onDoor(on => { door(on); solid(); }); shell.onPrefs(solid);
    shell.state().then(s => { solid(s); if (s) door(s.door); });
    // The cover and the cards' headers carry the window; the corner sizes it. Screen pixels: the page moves under the hand.
    const gesture = (el, kind, skip) => el.addEventListener('pointerdown', e => {
      if (e.button || e.ctrlKey || (skip && e.target.closest(skip))) return;
      const from = kind === 'resize' ? el : e.target.closest(carry);
      if (!from) return;
      from.setPointerCapture(e.pointerId);
      const x = e.screenX, y = e.screenY, tell = phase => ev => shell.gesture(phase, kind, ev.screenX - x, ev.screenY - y);
      const move = tell('move'), end = ev => { for (const [t, f] of on) from.removeEventListener(t, f); shell.gesture('end', kind, 0, 0); };
      const on = [['pointermove', move], ['pointerup', end], ['pointercancel', end]];
      for (const [t, f] of on) from.addEventListener(t, f);
      shell.gesture('start', kind, 0, 0);
    });
    // The dock carries the window wherever the page is scrolled: all of it but its buttons (lasBar's row included).
    carry += ', .dock';
    gesture(document.body, 'move', 'button, a, input, select, textarea, summary, .glance, .grip');
    gesture(document.body.appendChild(lasMake('div', { className: 'grip', title: es ? 'Tamaño' : 'Size' })), 'resize');
    cover.addEventListener('dblclick', e => { if (!e.target.closest('button, a, input, select, textarea, .glance')) shell.next(root.dataset.size); });
    addEventListener('contextmenu', e => { if ('panel' in root.dataset) return; e.preventDefault(); shell.menu(es); });

    const set = dock.appendChild(lasMake('div', { className: 'set' }));
    const mute = set.appendChild(lasMake('button', { type: 'button', className: 'mute',
      innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.500V5.500L7.500 9.500z"/><path class="on" d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/><path class="off" d="M16 9.500l5 5M21 9.500l-5 5"/></svg>' }));
    const heard = p => { if (!p || p.mute == null) return; mute.setAttribute('aria-pressed', String(!!p.mute)); mute.title = p.mute ? (es ? 'En silencio: tocá para que hable' : 'Muted: press to let it speak') : (muteLabel || (es ? 'Silenciar a este agente' : 'Mute this agent')); mute.setAttribute('aria-label', mute.title); };
    heard({ mute: false });
    mute.addEventListener('click', () => { const on = mute.getAttribute('aria-pressed') !== 'true'; heard({ mute: on }); shell.mute(on); });
    shell.onPrefs(heard); shell.state().then(heard);

    // The terminals: a press opens their panel (cli/panel.js) and another one goes back, like the wheel. Two presses do
    // the usual thing: a terminal in this agent's folder, nothing else, unless another was chosen in that panel.
    if (shell.terminal) {
      const term = dock.appendChild(lasMake('button', { type: 'button', className: 'term',
        innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15"/><path d="M7 10l3 2.5L7 15M12.5 15.5H17"/></svg>' }));
      term.setAttribute('aria-pressed', 'false');
      const menu = () => document.dispatchEvent(new CustomEvent('las:run'));
      const DOES = es ? { terminal: 'una terminal en su carpeta', continue: 'seguir la última conversación de Claude', claude: 'Claude en una terminal', codex: 'Codex en una terminal', folder: 'su carpeta' }
        : { terminal: 'a terminal in its folder', continue: 'carry on the last Claude conversation', claude: 'Claude in a terminal', codex: 'Codex in a terminal', folder: 'its folder' };
      const usual = async () => {
        const who = termFor() || document.querySelector('meta[name=las-agent]')?.content || '';
        try { return (await (await fetch('/terminals' + (who ? '?agent=' + encodeURIComponent(who) : ''), { cache: 'no-store' })).json()).effective.double; } catch { return 'terminal'; }
      };
      const name = async () => { const does = DOES[await usual()] || DOES.terminal; term.title = es ? `Terminales · doble clic: ${does}` : `Terminals · double click: ${does}`; term.setAttribute('aria-label', term.title); };
      name(); term.addEventListener('pointerenter', name); term.addEventListener('focus', name);
      lasPresses(term, menu, async () => { term.classList.add('went'); setTimeout(() => term.classList.remove('went'), 900); shell.terminal(termFor() || undefined, await usual()); });
      term.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); menu(); });
    }
  };
