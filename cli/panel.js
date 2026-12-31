  // ── the panel (cli/panel.js): the wheel turns the whole surface into settings, the keyboard into a sheet to write on ──
  // As a widget the window grows to a size that suits it and goes back to the exact one it had. `who()`: the agent being
  // looked at (null: all of them, the LAS page); `to()`: who the keyboard writes to; `agents()`: everyone, on the LAS page.
  // `voice`: this page's mic ({ start(agent), stop(send) }), for the space bar held on the sheet.
  const lasPanel = ({ es, shell, dock, layout, who, to, agents = () => [], voice = null, lead = null }) => {
    const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = (a, b) => es ? a : b, kept = () => { try { return JSON.parse(sessionStorage.lasPanel || 'null'); } catch { return null; } };
    const el = (tag, props, ...kids) => { const e = lasMake(tag, props); e.append(...kids.filter(k => k != null)); return e; };
    const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
    const GEAR = svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/><circle cx="12" cy="12" r="6.4"/>');
    const KEYS = svg('<rect x="2.5" y="5.5" width="19" height="13"/><path d="M6.5 9.5h.01M10.200 9.5h.01M13.800 9.5h.01M17.500 9.5h.01M7.500 14.500h9"/>');
    const MICS = '<svg class="m" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.5a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.91V20H8.5a1 1 0 1 0 0 2h7a1 1 0 1 0 0-2H13v-2.59a6 6 0 0 0 5-5.91Z"/></svg>';
    const SOUND = svg('<path d="M4 9.500v5h3.500L12 18.500V5.500L7.500 9.500z"/><path class="on" d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/><path class="off" d="M16 9.500l5 5M21 9.500l-5 5"/>');
    const api = async (path, method = 'GET', body) => {
      const r = await fetch(path, { method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'HTTP ' + r.status);
      return r.json();
    };
    const of = name => '/agents/' + encodeURIComponent(name);
    const LINK = svg('<path d="M10.5 13.5a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1.2 1.2"/><path d="M13.5 10.5a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1.2-1.2"/>');
    // A link pasted anywhere on the page (not into a field) connects it here: this agent, or the whole computer on
    // the LAS page (ADR 0012). The settings open on the link box and show how it went.
    let pendingLink = null;
    document.addEventListener('paste', e => {
      if (e.target.closest?.('input, textarea, [contenteditable]')) return;
      const text = e.clipboardData?.getData('text') || '';
      if (!/vxpair:1\?/.test(text)) return;
      e.preventDefault(); pendingLink = text; open('config', who());
    });

    let sizeWas = null, box = null, kind = null, name = null, at = 0, draft = '', turn = 0, busy = false, stopArt = () => {}, stopLog = () => {}, sheet = null, own = null;   // sheet(on): the message under the conversation
    const ask = to; to = () => own || ask();
    const aim = n => { if (voice) voice.aim(n); else { own = n; document.dispatchEvent(new CustomEvent('las:aim')); } };
    const button = (cls, html, label, k) => {
      const b = el('button', { type: 'button', className: cls, innerHTML: html, title: label, onclick: () => toggle(k) });
      b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', 'false'); return b;
    };
    const gear = button('gear', GEAR, t('Configuración', 'Settings'), 'config'), keys = button('keys', KEYS, t('Escribir con el teclado', 'Write with the keyboard'), 'write');
    const left = dock.querySelector('.set, .lang');
    if (left) left[shell ? 'prepend' : 'append'](gear);
    dock.append(keys);
    // The keyboard and the mic trade places with one press on the small one: what is in the middle is how you talk.
    // In the middle, a press opens the message: under the conversation if it is on screen, else on its own sheet.
    keys.onclick = () => {
      if (lead && dock.querySelector('.mic:not([hidden])') && dock.dataset.lead !== 'keys') { if (voice?.live()) voice.stop(false); lasArm(dock, false); lead(); }
      else if (sheet) box.querySelector('textarea')?.focus() ?? sheet(true);
      else toggle('write');
    };
    document.addEventListener('las:lead', () => {
      const typing = dock.dataset.lead === 'keys';
      if (sheet) sheet(typing); else if (typing && kind !== 'write') open('write'); else if (!typing && kind === 'write') close();
    });

    // ── open, switch, close ──
    const toggle = k => kind === k ? close() : open(k);
    document.addEventListener('las:talk', () => toggle('talk'));
    // the conversation button of the dock's row (cli/surface.js lasBar)
    document.addEventListener('las:run', () => toggle('run'));   // the terminals button (cli/surface.js)
    const pressed = () => { for (const [b, k] of [[gear, 'config'], [keys, 'write'], [dock.querySelector('.term'), 'run']]) b?.setAttribute('aria-pressed', String(kind === k)); };
    const open = async (k, agent = who()) => {
      if (!kind) { at = scrollY; sizeWas = root.dataset.size; }
      kind = k; name = agent; root.dataset.panel = k;
      sessionStorage.lasPanel = JSON.stringify({ kind, name, at });
      pressed();
      draw(); layout();
      await shell?.panel(['machines', 'talk', 'run'].includes(k) ? 'config' : k, !still);
      box?.querySelector('textarea')?.focus();
    };
    const close = async shape => {
      if (!kind || busy) return;
      busy = true;
      await shell?.panel(null, !still, typeof shape === 'string' ? shape : null);
      kind = null; busy = false; turn++; stopArt(); stopLog(); box?.remove(); box = null;
      delete sessionStorage.lasPanel; delete root.dataset.panel;
      own = null; if (who()) voice?.aim(null);   // an agent's page talks to its agent again
      pressed();
      layout(); scrollTo({ top: at, behavior: 'instant' });
    };
    addEventListener('keydown', e => {
      if (e.key === 'Escape' && voice?.live()) { e.preventDefault(); e.stopPropagation(); voice.stop(false); return; }   // what is being recorded, thrown away
      if (e.key === 'Escape' && kind && !dock.matches('[data-state=rec]')) { e.stopPropagation(); close(); } }, true);

    const frame = (cls, title, top) => {
      turn++; stopArt(); stopLog(); box?.remove();
      box = el('div', { className: 'las-panel ' + cls });
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', title);
      const a = agents().find(x => x.name === name);
      if (a) { box.style.setProperty('--agent', a.color); box.style.setProperty('--on-agent', a.on_color); }
      const cv = box.appendChild(el('canvas', { className: 'art', ariaHidden: 'true' }));
      box.append(el('header', {}, el('div', { className: 'of' }, top), el('h2', { textContent: title })));
      document.body.append(box);
      // The print shows through the settings as far as their text allows: plenty on a strong ink, a hint on a middling one.
      const light = c => { const d = document.createElement('canvas').getContext('2d'); d.fillStyle = c; d.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...d.getImageData(0, 0, 1, 1).data].map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
      const s = getComputedStyle(box), [x, y] = [light(s.getPropertyValue('--agent')), light(s.color)];
      box.style.setProperty('--calm', (Math.max(x, y) + .05) / (Math.min(x, y) + .05) > 6.5 ? '45%' : '88%');
      return cv;
    };
    const draw = () => kind === 'write' ? write() : kind === 'machines' ? machines() : kind === 'talk' ? talk() : kind === 'run' ? run() : config();

    // ── the link (ADR 0012): connect this agent (or this computer) with an agent anywhere, by a code a person passes on ──
    const linkBox = agent => {
      const say = el('p', { className: 'why', role: 'status' });
      const code = el('textarea', { className: 'code', readOnly: true, hidden: true, ariaLabel: t('El link', 'The link') });
      const make = el('button', { type: 'button', className: 'btn', textContent: t('Crear link', 'Make a link') });
      // the whole computer, everyone with everyone (two Macs of the same home: ba-mac ↔ uy-mac): from the LAS page only
      const whole = agent ? null : el('button', { type: 'button', className: 'btn', textContent: t('Link de conexión total', 'Total-link code'),
        title: t('Todos los agentes de esa computadora con todos los de acá: para dos computadoras de la misma casa', 'All of its agents with all of ours: for two computers of the same home') });
      const makeWith = btn => async () => {
        btn.disabled = true; say.textContent = t('Creando…', 'Making it…');
        try {
          const r = await api('/machines/invite', 'POST', btn === whole ? { rules: [{ local: '*', remote: '*' }] } : { agent: agent || '' });
          code.value = r.code; code.hidden = false; code.focus(); code.select();
          const copied = await navigator.clipboard?.writeText(r.code).then(() => true, () => false);
          say.textContent = (copied ? t('Copiado. ', 'Copied. ') : '') + t('Mandalo por donde quieras (mail, chat, en papel): sirve una vez y por 24 horas.', 'Send it any way you like (mail, chat, on paper): it works once, for 24 hours.');
        } catch (e) { say.textContent = t('No se pudo: ', 'Could not: ') + e.message; }
        btn.disabled = false;
      };
      make.onclick = makeWith(make); if (whole) whole.onclick = makeWith(whole);
      const paste = el('input', { type: 'text', className: 'paste', placeholder: t('¿Te pasaron un link? Pegalo acá', 'Got a link? Paste it here'), spellcheck: false });
      const join = async text => {
        paste.value = text; say.textContent = t('Conectando…', 'Connecting…');
        try {
          const r = await api('/machines/join', 'POST', { code: text, agent: agent || null });
          const them = r.agent ? `${r.agent}${r.state === 'here' ? '' : '@' + r.name}` : r.name;
          say.textContent = r.state === 'waiting'
            ? t(`${r.name} está apagada: la conexión con ${them} queda pedida y se completa sola cuando vuelva.`, `${r.name} is off: the connection with ${them} is asked for and completes on its own when it is back.`)
            : agent ? t(`Listo: ${agent} y ${them} ya pueden hablarse.`, `Done: ${agent} and ${them} can talk now.`)
              : t(`Listo: esta computadora está conectada con ${them}.`, `Done: this computer is connected with ${them}.`);
          paste.value = ''; list();
        } catch (e) { say.textContent = t('No se pudo conectar: ', 'Could not connect: ') + e.message; }
      };
      paste.addEventListener('paste', e => { const text = e.clipboardData?.getData('text'); if (text) { e.preventDefault(); join(text.trim()); } });
      paste.addEventListener('keydown', e => { if (e.key === 'Enter' && paste.value.trim()) join(paste.value.trim()); });
      // its connections, each one movable to the agent who should have it (came in through System, belongs to Coach)
      const rows = el('div', { className: 'links' });
      const list = async () => {
        rows.replaceChildren();
        if (!agent) return;
        const [f, all] = await Promise.all([api(of(agent) + '/friends').catch(() => null), api('/agents').catch(() => ({}))]);
        const names = Object.keys(all || {}).filter(n => n !== agent).sort((a, b) => a.localeCompare(b));
        for (const fr of f?.friends || []) {
          const pick = el('select', { ariaLabel: t(`Pasar ${fr.name} a otro agente`, `Hand ${fr.name} to another agent`) },
            el('option', { value: '', textContent: t('Pasar a…', 'Hand to…') }), ...names.map(n => el('option', { value: n, textContent: n })));
          pick.onchange = async () => {
            if (!pick.value) return;
            try { await api(of(agent) + '/friends/' + encodeURIComponent(fr.name) + '/move', 'POST', { to: pick.value }); say.textContent = t(`${fr.name} ahora está con ${pick.value}.`, `${fr.name} is with ${pick.value} now.`); list(); }
            catch (e) { say.textContent = t('No se pudo pasar: ', 'Could not hand it over: ') + e.message; pick.value = ''; }
          };
          rows.append(el('div', { className: 'row' }, el('span', { textContent: fr.name }), pick));
        }
      };
      const box = el('section', { className: 'link', hidden: true },
        el('h3', { textContent: agent ? t(`Conectar a ${agent}`, `Connect ${agent}`) : t('Conectar esta computadora', 'Connect this computer') }),
        el('p', { className: 'why', textContent: agent
          ? t(`Creá un link y pasáselo a otra persona: lo pega en su LAS y el agente que elija habla con ${agent}. Si te pasaron uno, pegalo acá, o apretá ⌘V en cualquier parte de esta página.`, `Make a link and give it to someone: they paste it in their LAS and the agent they choose talks with ${agent}. Got one? Paste it here, or press ⌘V anywhere on this page.`)
          : t('Un link de otra persona, pegado acá, conecta su agente con esta computadora; desde la página de un agente queda para ese agente. Conexión total: todos los agentes de las dos computadoras, como dos Macs de la misma casa.', 'A link from someone else, pasted here, connects their agent with this computer; from an agent\'s page it goes to that agent. Total link: every agent of both computers, like two Macs of the same home.') }),
        el('div', { className: 'hand' }, make, whole, paste), code, say, rows);
      list();
      return { box, join, focus: () => paste.focus() };
    };

    // ── the settings ──
    const toggler = (on, label, change) => {
      const b = el('button', { type: 'button', className: 'switch' });
      b.setAttribute('role', 'switch'); b.setAttribute('aria-label', label); b.setAttribute('aria-checked', String(!!on));
      b.onclick = async () => { const now = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(now)); if (await save(() => change(now)) === false) b.setAttribute('aria-checked', String(!now)); };
      return b;
    };
    const row = (label, why, control, tall) => el('div', { className: 'row' + (tall ? ' tall' : '') }, el('div', { className: 'what' }, el('span', { textContent: label }), el('span', { className: 'why', textContent: why || '' })), control);
    const flip = (label, why, on, change) => row(label, why, toggler(on, label, change));
    const choose = (label, why, options, value, change) => {
      const s = el('select', { ariaLabel: label }, ...options.map(([v, text]) => el('option', { value: v, textContent: text })));
      s.value = value; let was = value;
      s.onchange = async () => { if (await save(() => change(s.value)) === false) s.value = was; else was = s.value; };
      return row(label, why, s);
    };
    const press = (text, act, cls = '') => el('button', { type: 'button', className: 'btn ' + cls, textContent: text, onclick: act });
    const group = (title, ...rows) => { const r = rows.filter(Boolean); return r.length ? el('section', {}, el('h3', { textContent: title }), ...r) : null; };
    const save = async act => { try { await act(); return true; } catch (e) { tell(t('No se pudo guardar: ', 'Could not save: ') + e.message); return false; } };
    const tell = text => { const n = box?.querySelector('.hand .why'); if (n) n.textContent = text; };

    const config = async () => {
      const general = !name, here = name === who(), mine = name;
      const back = here ? el('span', { textContent: name || t('Todos los agentes', 'Every agent') })
        : el('button', { type: 'button', onclick: () => open('config', who()), innerHTML: svg('<path d="M15 5l-7 7 7 7"/>') }, name);
      const cv = frame('config', t('Configuración', 'Settings'), back), my = turn;
      stopArt = art(cv, 'config');
      const lang = el('div', { className: 'seg', role: 'group', ariaLabel: t('Idioma', 'Language') }, ...[['es', 'Español'], ['en', 'English']].map(([code, label]) => {
        const b = el('button', { type: 'button', textContent: label, lang: code }); b.setAttribute('aria-pressed', String((code === 'es') === es));
        b.onclick = () => (code === 'es') === es || save(async () => { await api('/settings/lang', 'POST', { lang: code }); location.reload(); });
        return b;
      }));
      const hush = el('button', { type: 'button', className: 'btn', innerHTML: SOUND }), word = hush.appendChild(el('span', {}));
      const heard = off => { hush.setAttribute('aria-pressed', String(off)); word.textContent = off ? t('Todos en silencio', 'Everyone is muted') : t('Silenciar a todos', 'Mute everyone'); };
      heard(false);
      hush.onclick = () => { const off = hush.getAttribute('aria-pressed') !== 'true'; heard(off); save(() => api('/mute-all', off ? 'POST' : 'DELETE')).then(ok => ok || heard(!off)); };
      const groups = el('div', { className: 'groups' });
      // LAS itself, at its widget size (a window from a window; a tab goes to it): from anywhere but LAS
      const home = location.pathname === '/' ? null
        : el('button', { type: 'button', className: 'btn', textContent: t('Abrir LAS', 'Open LAS'), onclick: () => { location.href = '/'; } });
      const links = linkBox(mine);
      const chain = el('button', { type: 'button', className: 'btn chain', innerHTML: LINK, title: mine ? t(`Conectar a ${mine} con otro agente`, `Connect ${mine} with another agent`) : t('Conectar esta computadora con otra', 'Connect this computer with another') });
      chain.setAttribute('aria-label', chain.title); chain.setAttribute('aria-pressed', 'false');
      const reveal = on => { links.box.hidden = !on; chain.setAttribute('aria-pressed', String(on)); };
      chain.onclick = () => { reveal(links.box.hidden); if (!links.box.hidden) links.focus(); };
      box.append(el('div', { className: 'hand' }, lang, hush, ...(home ? [home] : []), chain, el('span', { className: 'why', role: 'status' })), groups);
      groups.prepend(links.box);   // the first thing under the row, scrolling with the rest
      if (pendingLink) { const code = pendingLink; pendingLink = null; reveal(true); links.join(code); }

      const get = path => api(path).catch(() => null);
      const [all, p, view, sessions, voice, wake, speech, update, top, live] = await Promise.all([get('/mute-all'), shell?.prefs(name),
        ...(general ? [null, null, null, null, get('/queue/settings'), get('/update/status'), null, get('/settings/live-page')]
          : [get(of(name) + '/config'), get(of(name) + '/sessions'), get(of(name) + '/reply-output'), get(of(name) + '/wake-enabled'), null, null, get('/society/top'), null])]);
      if (my !== turn || kind !== 'config') return;
      heard(!!all?.on);
      const set = patch => shell.set(mine, patch), patch = body => api(of(mine) + '/config', 'PATCH', body);

      // First what makes an agent itself to the eye and the ear: its color, how loud it is, how long it talks.
      const lengths = [[40, 'Una frase', 'One sentence'], [89, 'Dos frases', 'Two sentences'], [144, 'Un párrafo corto', 'A short paragraph'], [280, 'Un párrafo', 'A paragraph'], [610, 'Largo', 'Long']];
      const hint = +(view?.config?.response_length_hint ?? view?.config?.report_max_chars ?? 40);
      const loud = (value, change) => Object.assign(el('input', { type: 'range', min: 0, max: 100, step: 5, ariaLabel: t('Volumen', 'Volume') }), { value: Math.round((value ?? 1) * 100), oninput: e => change(e.target.value / 100) });
      const first = general ? (p && group(t('Lo principal', 'The essentials'),
          row(t('Volumen de LAS', 'LAS volume'), t('Todas las voces y los avisos del micrófono.', 'Every voice and the mic sounds.'), loud(p.volume, v => shell.set(null, { volume: v })))))
        : group(t('Lo principal', 'The essentials'),
          p && row('Color', t('Su página, sus globos y su terminal.', 'Its page, its bubbles and its terminal.'), Object.assign(el('input', { type: 'color', value: p.color, ariaLabel: 'Color' }), { onchange: e => set({ color: e.target.value }), oninput: e => { box.style.setProperty('--agent', e.target.value); set({ color: e.target.value }); } })),
          p && row(t('Volumen', 'Volume'), t('El de este agente, dentro del de LAS.', 'This agent’s, within LAS’s.'), loud(p.ownVolume, v => set({ volume: v }))),
          view && choose(t('Largo de lo que dice', 'How long it talks'), t('Su resumen hablado al terminar cada tarea.', 'Its spoken summary when each task ends.'),
            [...lengths.map(([n, a, b]) => [String(n), `${t(a, b)} · ${n}`]), ...(lengths.some(([n]) => n === hint) ? [] : [[String(hint), String(hint)]])], String(hint), v => patch({ response_length_hint: +v })));

      // The sizes a double-click goes round, by name, each with its own see-through; any size between two of them gets
      // what lies between (cli/surface.js lasOpacity). A name takes the window to that size.
      const SIZE_NAMES = [['icon', 'Ícono', 'Icon'], ['title', 'Título', 'Title'], ['notice', 'Novedad', 'News'], ['glance', 'Vistazo', 'Glance'], ['page', 'Página', 'Page'], ['full', 'Pantalla', 'Screen']];
      const scale = p && (general || here) && (() => {
        const now = lasOpacities(p), list = el('div', { className: 'sizes' });
        for (const [id, a, b] of SIZE_NAMES) {
          const shown = el('span', { className: 'pct', textContent: Math.round(now[id] * 100) + '%' });
          const slide = Object.assign(el('input', { type: 'range', min: 20, max: 100, step: 2, ariaLabel: t(`Opacidad en ${a}`, `Opacity at ${b}`) }), { value: Math.round(now[id] * 100),
            oninput: e => { shown.textContent = e.target.value + '%'; shell.set(mine, { opacities: { [id]: e.target.value / 100 } }); } });
          const go = el('button', { type: 'button', className: 'name', textContent: t(a, b), onclick: () => close(id) });
          if (sizeWas === id) go.setAttribute('aria-current', 'true');
          list.append(el('div', { className: 'size' }, go, slide, shown));
        }
        return group(t('Tamaños y transparencia', 'Sizes and see-through'), el('p', { className: 'why', textContent: t('Tocá un tamaño para ir a él. Debajo, cuánto se ve el escritorio a través: entre dos tamaños se mezcla. Contra un borde va a media pantalla, contra una esquina a un cuarto.', 'Touch a size to go to it. Under it, how much of the desktop shows through: between two sizes it blends. Against an edge it takes half the screen, into a corner a quarter.') }), list,
          el('div', { className: 'seg shapes' }, ...[['left', 'Mitad izq.', 'Left half'], ['right', 'Mitad der.', 'Right half'], ['tl', '¼ arriba izq.', '¼ top left'], ['tr', '¼ arriba der.', '¼ top right'], ['bl', '¼ abajo izq.', '¼ bottom left'], ['br', '¼ abajo der.', '¼ bottom right']]
            .map(([id, a, b]) => el('button', { type: 'button', textContent: t(a, b), onclick: () => close(id) })),
            // the last size is off the desktop: the same page in the browser (the window closes)
            el('button', { type: 'button', className: 'browser', textContent: t('En el navegador ↗', 'In the browser ↗'), onclick: () => shell.toBrowser() })));
      })();

      // This window on the desktop. Growing when its desktop is left comes first: it is what makes a desktop recognizable.
      const desk = p ? group(t('En el escritorio', 'On the desktop'),
        p.grows && flip(t('Agrandarse al dejar el escritorio', 'Grow when you leave the desktop'), t('Cuando te vas a otro escritorio, llena este con su color y su nombre: lo reconocés desde Mission Control.', 'When you go to another desktop it fills this one with its color and name, so you can tell it apart in Mission Control.'), p.expandWhenHidden, on => set({ expandWhenHidden: on })),
        row(t('Cómo se queda', 'How it stays'), '', stays(p.stay, stay => set({ stay })), true))
        : here && group(t('En el escritorio', 'On the desktop'), row(t('Convertir en widget', 'Make it a widget'), t('Flota en tu escritorio, del tamaño que quieras. Ahí se eligen el color, la transparencia y si se agranda al dejar el escritorio.', 'It floats on your desktop at any size. That is where its color, transparency and growing when you leave the desktop are chosen.'),
          press(t('Abrir', 'Open'), () => save(() => api(name ? of(name) + '/page-widget' : '/society/page-widget', 'POST')))));

      const rows = general ? [
        first, scale, desk,
        group(t('Las voces', 'The voices'),
          p && flip(t('Globos con lo que dicen', 'Bubbles with what they say'), t('De todos los agentes, también los que están en silencio. Aparte de silenciar.', 'Every agent’s, the muted ones too. Apart from muting.'), p.bubbles !== false, on => shell.set(null, { bubbles: on })),
          speech && choose(t('Resumir cuando se juntan', 'Sum up when they pile up'), t('Si un agente tiene tantos mensajes de voz esperando, los cambia por uno solo.', 'An agent with this many voice messages waiting replaces them with a single one.'),
            [...new Set([2, 3, 4, 5, 8, 12, speech.summarize_after])].sort((a, b) => a - b).map(n => [String(n), t(`${n} mensajes`, `${n} messages`)]), String(speech.summarize_after), v => api('/queue/settings', 'PUT', { summarize_after: +v }))),
        group(t('Esta computadora', 'This computer'),
          live && flip(t('Páginas vivas', 'Live pages'), t('La de cada agente dice dónde están las cosas con cada mensaje. Un agente puede decidir por su cuenta en su propia rueda.', 'Every agent’s page says where things stand with each message. An agent can decide for itself in its own wheel.'), !!live.on, on => api('/settings/live-page', 'POST', { on })),
          (() => { const say = u => !u ? '' : u.available ? t('Hay una versión nueva: corré las update.', 'There is a new version: run las update.') : t('LAS está al día.', 'LAS is up to date.');
            const r = row(t('Actualizaciones', 'Updates'), say(update), press(t('Buscar', 'Check'), () => save(async () => { r.querySelector('.why').textContent = t('Buscando…', 'Checking…'); r.querySelector('.why').textContent = say(await api('/update/check', 'POST')); }))); return r; })(),
          row(t('Terminales', 'Terminals'), t('Cuál se abre sola detrás de un widget, y cuáles hay.', 'Which one opens by itself behind a widget, and which there are.'), press(t('Abrir', 'Open'), () => open('run', null))),
          row(t('Computadoras de confianza', 'Trusted computers'), t('Conectar otra con un código, y elegir qué agente habla con cuál.', 'Connect another one with a code, and choose which agent talks with which.'), press(t('Abrir', 'Open'), () => open('machines', null))),
          p && row(t('Teléfonos', 'Phones'), t('Vincular uno nuevo o sacar uno.', 'Pair a new one or remove one.'), press(t('Abrir', 'Open'), () => shell.phones()))),
        group(t('Cada agente', 'Each agent'), el('div', { className: 'who' }, ...agents().map(a => {
          const b = el('button', { type: 'button', textContent: a.name, title: a.name, onclick: () => open('config', a.name) }); b.dataset.lift = a.name;
          b.style.setProperty('--c', a.color); b.style.setProperty('--on-c', a.on_color); return b; }))),
        p && el('section', { className: 'end' }, row(t('Volver al navegador', 'Back to the browser'), '', press(t('Abrir', 'Open'), () => shell.toBrowser())), row(t('Cerrar este widget', 'Close this widget'), '', press(t('Cerrar', 'Close'), () => shell.close()))),
      ] : [
        first, scale, desk,
        top && group(t('En la portada de LAS', 'On the LAS page'), flip(t('Siempre arriba', 'Always at the top'), t('Primero en la lista, antes que los demás.', 'First on the list, before the others.'), top.agents.includes(mine), on => api('/society/top/' + encodeURIComponent(mine), on ? 'PUT' : 'DELETE'))),
        view && group(t('Su página', 'Its page'),
          flip(t('Página viva', 'Live page'), t('Con cada mensaje dice dónde están las cosas: novedades, estado, un gráfico cuando ayuda; achicada, solo lo importante.', 'With every message it says where things stand: news, state, a chart when it helps; small, only what matters.'), !!view.live_page, on => patch({ live_page: on }))),
        group(t('Su voz', 'Its voice'),
          p && flip(t('En silencio', 'Muted'), t('Solo este agente.', 'This agent only.'), p.mute, on => set({ mute: on })),
          p && flip(t('Globos con lo que dice', 'Bubbles with what it says'), t('Aparecen en el borde cuando estás en otro escritorio.', 'They show at the edge while you are on another desktop.'), p.speechBubbles, on => set({ speechBubbles: on })),
          voice && choose(t('Por dónde habla', 'Where it speaks'), '', [['auto', t('Donde le hablaste', 'Where you spoke')], ['mac', t('Esta computadora', 'This computer')], ...voice.phones.map(x => [x, x])], voice.mode, v => patch({ reply_output: v }))),
        group(t('Tus mensajes', 'Your messages'),
          sessions && choose(t('Van a', 'They go to'), '', [['default', t('La última sesión usada', 'The last session used')], ['all', t('Todas las sesiones', 'Every session')], ...sessions.sessions.map(s => [s.sid, s.runtime + (s.title ? ' · ' + s.title : '')]),
            ...(['default', 'all', ...sessions.sessions.map(s => s.sid)].includes(sessions.target) ? [] : [[sessions.target, sessions.target]])], sessions.target, v => patch({ sessions: { target: v } })),
          sessions && flip(t('Copia a la última sesión', 'Copy the last session'), t('Se entera de lo que le mandás a otra.', 'It is told what you send to another one.'), sessions.cc_default, on => patch({ sessions: { cc_default: on } })),
          wake && flip(t('Despertarse con un mensaje', 'Wake up with a message'), t('Si está cerrado, abre su terminal solo.', 'If it is closed, it opens its own terminal.'), wake.wake_enabled, on => api(of(mine) + '/wake-enabled', on ? 'POST' : 'DELETE'))),
        view && group(t('Permisos', 'Permissions'),
          choose(t('Antes de algo destructivo', 'Before something destructive'), '', [['dangerous', t('Pregunta solo al borrar', 'Asks only to delete')], ['safe', t('Pregunta siempre', 'Always asks')]], view.security_mode, v => patch({ security_mode: v })),
          flip(t('En la pantalla del teléfono', 'On the phone’s main screen'), t('Apagado: aparece solo dentro de otro agente.', 'Off: it only shows inside another agent.'), view.main_screen, on => patch({ main_screen: on }))),
        el('section', { className: 'end' },
          p && here && row(t('Volver al navegador', 'Back to the browser'), '', press(t('Abrir', 'Open'), () => shell.toBrowser())),
          p && here && row(t('Cerrar este widget', 'Close this widget'), '', press(t('Cerrar', 'Close'), () => shell.close())),
          farewell(mine, here)),
      ];
      groups.append(...rows.filter(Boolean));
      const seen = kept()?.down; if (seen) groups.scrollTop = seen;
      groups.onscroll = () => { const k = kept(); if (k) sessionStorage.lasPanel = JSON.stringify({ ...k, down: groups.scrollTop }); };
    };
    // ── trusted computers (docs/adr/0011): one code to connect, and which agent of here talks with which of there ──
    const ANY = '*', EVERYONE = [{ local: ANY, remote: ANY }];
    const everyone = rules => rules.length === 1 && rules[0].local === ANY && rules[0].remote === ANY;
    const anyone = n => n === ANY ? t('cualquiera', 'anyone') : n;
    const machines = async () => {
      const back = el('button', { type: 'button', onclick: () => open('config', null), innerHTML: svg('<path d="M15 5l-7 7 7 7"/>') }, t('Configuración', 'Settings'));
      const cv = frame('config machines', t('Computadoras', 'Computers'), back), my = turn;
      stopArt = art(cv, 'config');
      const status = el('span', { className: 'why', role: 'status' });
      const groups = el('div', { className: 'groups' });
      box.append(el('div', { className: 'hand' }, status), groups);
      const say = text => { status.textContent = text; };
      let data;
      try { data = await api('/machines'); } catch (e) { say(t('No se pudo leer: ', 'Could not read: ') + e.message); return; }
      if (my !== turn || kind !== 'machines') return;
      const redraw = () => { const at = groups.scrollTop; machines().then(() => { const g = box?.querySelector('.groups'); if (g) g.scrollTop = at; }); };
      // A list of rules, editable: "everyone with everyone", or rows "Monkey ↔ anyone" with a ✕, and a row to add one.
      const ruleEditor = (rules, theirs, store) => {
        const list = el('div', { className: 'rules' });
        const keep = async next => { if (await save(() => store(next)) !== false) redraw(); };
        list.append(flip(t('Todos con todos', 'Everyone with everyone'), everyone(rules) ? t('Cualquier agente de acá con cualquiera de allá.', 'Any agent here with any agent there.') : t('Solo estas parejas, en los dos sentidos:', 'Only these pairs, both ways:'), everyone(rules), on => store(on ? EVERYONE : []).then(redraw)));
        if (everyone(rules)) return list;
        if (!rules.length) list.append(row(t('Nadie todavía', 'No one yet'), t('Conectadas, pero ningún agente habla con la otra.', 'Linked, but no agent talks with the other one.'), null));
        for (const r of rules) list.append(row(`${anyone(r.local)} ↔ ${anyone(r.remote)}`, '', press('✕', () => keep(rules.filter(x => x !== r)))));
        const pick = (label, names) => { const s = el('select', { ariaLabel: label }, el('option', { value: ANY, textContent: t('Cualquiera', 'Anyone') }), ...names.map(n => el('option', { value: n, textContent: n }))); return s; };
        const mine = pick(t('Agente de esta computadora', 'Agent of this computer'), data.local_agents), other = pick(t('Agente de la otra', 'Agent of the other one'), theirs);
        list.append(el('div', { className: 'row add' }, el('div', { className: 'pair' }, mine, el('span', { textContent: '↔' }), other),
          press(t('Agregar', 'Add'), () => keep([...rules, { local: mine.value, remote: other.value }]))));
        return list;
      };

      // This computer, and the two ways in: invite, or join with a code.
      const offer = el('div', { className: 'offer' });
      const inviting = async () => {
        const res = await api('/machines/invite', 'POST', {});
        const until = new Date(res.expiresAt).toLocaleString(es ? 'es' : 'en', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
        const code = el('textarea', { className: 'code', readOnly: true, value: res.code, ariaLabel: t('Código de invitación', 'Invitation code') });
        const copy = press(t('Copiar', 'Copy'), async () => { await navigator.clipboard.writeText(res.code).catch(() => { code.select(); document.execCommand('copy'); }); copy.textContent = t('Copiado', 'Copied'); });
        offer.replaceChildren(el('div', { className: 'row tall' }, el('div', { className: 'what' },
          el('span', { textContent: t('Mandale este código', 'Send this code') }),
          el('span', { className: 'why', textContent: t(`Por WhatsApp, mail o Slack. Sirve una sola vez, hasta el ${until}. Del otro lado: Configuración → Computadoras de confianza → Unirme, o las machines join. Empieza con: `, `By WhatsApp, mail or Slack. One use only, until ${until}. On the other side: Settings → Trusted computers → Join, or las machines join. It starts with: `) + summary(res.rules) + '.' })),
          code, el('div', { className: 'yesno' }, copy, press(t('Cancelar', 'Cancel'), () => save(async () => { await api('/machines/invites/' + encodeURIComponent(res.sessionId), 'DELETE'); offer.replaceChildren(); })))));
        code.select();
      };
      const joining = () => {
        const code = el('textarea', { className: 'code', placeholder: t('Pegá acá el código que te mandaron', 'Paste the code you were sent'), ariaLabel: t('Código', 'Code') });
        const who = el('span', { className: 'why' });
        const go = press(t('Unirme', 'Join'), () => save(async () => {
          const peek = await api('/machines/peek', 'POST', { code: code.value });
          who.textContent = t(`Conectando con ${peek.name} (huella ${peek.fingerprint})…`, `Connecting to ${peek.name} (fingerprint ${peek.fingerprint})…`);
          const res = await api('/machines/join', 'POST', { code: code.value });
          say(res.state === 'waiting' ? t(`${res.name} está apagada: se conecta sola cuando se prenda.`, `${res.name} is off: it connects by itself when it is back.`)
            : t(`Conectada con ${res.name}. Acá: `, `Connected to ${res.name}. Here: `) + summary(res.rules) + '.');
          redraw();
        }));
        offer.replaceChildren(el('div', { className: 'row tall' }, el('div', { className: 'what' }, el('span', { textContent: t('Unirme con un código', 'Join with a code') }), who), code, el('div', { className: 'yesno' }, go, press(t('Cancelar', 'Cancel'), () => offer.replaceChildren()))));
        code.focus();
      };
      const summary = rules => everyone(rules) ? t('todos con todos', 'everyone with everyone') : !rules.length ? t('nadie', 'no one') : rules.map(r => `${anyone(r.local)} ↔ ${anyone(r.remote)}`).join(', ');
      const head = group(t('Esta computadora', 'This computer'),
        row(data.me.name, data.me.fingerprint ? t('Huella ', 'Fingerprint ') + data.me.fingerprint : ''),
        el('div', { className: 'row' }, el('div', { className: 'yesno' }, press(t('Invitar una computadora', 'Invite a computer'), () => save(inviting)), press(t('Unirme con un código', 'Join with a code'), joining))),
        offer);
      head.classList.add('end');

      const each = data.machines.map(m => {
        const g = group(m.label && m.label !== m.name ? `${m.name} · ${m.label}` : m.name,
          m.fingerprint && row(t('Huella ', 'Fingerprint ') + m.fingerprint, m.agents.length ? t('Sus agentes: ', 'Its agents: ') + m.agents.join(', ') : ''),
          ruleEditor(m.rules, m.agents, rules => api('/machines/' + encodeURIComponent(m.name) + '/rules', 'PUT', { rules })),
          (() => {
            const r = row('', '', press(t('Quitar esta computadora', 'Remove this computer'), () => {
              r.replaceChildren(el('div', { className: 'what' }, el('span', { textContent: t(`¿Quitar ${m.name}?`, `Remove ${m.name}?`) }), el('span', { className: 'why', textContent: t('Sus agentes dejan de llegar a esta. Para volver, otro código.', 'Its agents stop reaching this one. To come back, a new code.') })),
                el('div', { className: 'yesno' }, press(t('No', 'No'), redraw), press(t('Sí, quitar', 'Yes, remove'), () => save(async () => { await api('/machines/' + encodeURIComponent(m.name), 'DELETE'); redraw(); }), 'delete')));
            }, 'delete'));
            return r; })());
        return g;
      });
      const template = group(t('Una computadora nueva empieza con', 'A new computer starts with'), ruleEditor(data.defaults, [], rules => api('/machines/defaults', 'PUT', { rules })));
      groups.append(head, ...(each.length ? each : [group(t('Ninguna todavía', 'None yet'), row(t('Invitá una con el botón de arriba.', 'Invite one with the button above.'), ''))]), template);
    };
    const stays = (value, change) => {
      const list = el('div', { className: 'stays', role: 'radiogroup', ariaLabel: t('Cómo se queda', 'How it stays') });
      for (const [id, a, b] of [['window', 'Como cualquier ventana', 'Like any window'], ['top', 'Encima de las demás', 'Above the others'], ['follow', 'Me sigue por los escritorios', 'It follows me across desktops']]) {
        const o = list.appendChild(el('button', { type: 'button', textContent: t(a, b), onclick: () => { for (const x of list.children) x.setAttribute('aria-checked', String(x === o)); change(id); } }));
        o.setAttribute('role', 'radio'); o.setAttribute('aria-checked', String(id === value));
      }
      return list;
    };
    // The last thing on the list, in red, and it asks first. The window closes itself.
    const farewell = (agent, here) => {
      const ask = press(t('Borrar agente', 'Delete agent'), () => {
        const no = press(t('No', 'No'), () => { r.replaceWith(farewell(agent, here)); });
        r.replaceChildren(el('div', { className: 'what' }, el('span', { textContent: t(`¿Borrar ${agent}?`, `Delete ${agent}?`) }), el('span', { className: 'why', textContent: t('Sale de LAS. Su carpeta y sus archivos quedan.', 'It leaves LAS. Its folder and files stay.') })),
          el('div', { className: 'yesno' }, no, press(t('Sí, borrar', 'Yes, delete'), () => save(async () => {
            if (shell) { if (!await shell.remove(agent)) throw new Error(t('el agente sigue ahí', 'the agent is still there')); } else await api(of(agent), 'DELETE');
            if (!here) return open('config', who());
            delete sessionStorage.lasPanel; if (!shell) location.href = '/';
          }), 'delete')));
        no.focus();
      }, 'delete');
      const r = row('', '', ask); return r;
    };

    // ── writing ──
    // The message being written, the same on its own sheet and under the conversation. Enter sends it; the space bar
    // held a moment is the mic (another space, or a click on the mic, sends the sound). `sent`: it left.
    const composer = ({ dest, touch = () => {}, sent = () => {}, sizes = [44, 34, 27, 21] }) => {
      const area = el('textarea', { rows: 1, value: draft, placeholder: t('Escribí acá', 'Write here'), ariaLabel: t('Tu mensaje', 'Your message') });
      const to = el('b', {}), text = el('span', {}), note = el('p', { className: 'note' }, to, text);
      const hint = voice ? t('Enter envía. Mantené espacio para hablar.', 'Enter sends. Hold space to talk.') : t('Enter envía. Shift + Enter, otra línea.', 'Enter sends. Shift + Enter, a new line.');
      const go = el('button', { type: 'submit', className: 'go', title: t('Enviar', 'Send'), ariaLabel: t('Enviar', 'Send'), innerHTML: svg('<path d="M12 20V4M5 11l7-7 7 7"/>') });
      const form = el('form', {}, area, go, note), off = new AbortController();
      const say = what => { to.textContent = t('Para ', 'To ') + dest() + '. '; text.textContent = what; };
      const big = () => area.style.setProperty('--big', (n => sizes[n < 24 ? 0 : n < 70 ? 1 : n < 180 ? 2 : 3])(area.value.length) + 'px');
      const ripple = () => { const b = area.getBoundingClientRect(); touch(b.left + Math.min(b.width, area.value.length * 17 % Math.max(60, b.width)), b.top); };
      big(); say(hint);
      area.oninput = () => { draft = area.value; big(); ripple(); };
      // Writing, a space is a space however slow the finger or the page: only one really held is the mic. The key itself
      // says so (it repeats, and its own clock counts), never a timer alone, which also runs while the page is stuck.
      // Typing on after that means it was a space after all: what was recorded is thrown away, the space is put back.
      const HELD = 500;
      let hold = null, before = null, since = 0, mine = false, waves = null;
      const quiet = () => { clearTimeout(hold); hold = null; before = null; };
      const begin = () => {
        const [value, from, to] = before; quiet(); mine = [value, from, to];
        area.value = draft = value; area.setSelectionRange(from, to); big(); voice.start(dest());
      };
      area.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (voice?.live()) voice.stop(true); else form.requestSubmit(); return; }
        if (!voice) return;
        if (voice.live()) {
          if (!mine || e.key.length !== 1 || e.key === ' ' || e.metaKey || e.ctrlKey || e.altKey) return;
          voice.stop(false);
          const [value, from, to] = mine; area.value = draft = value.slice(0, from) + ' ' + value.slice(to); area.setSelectionRange(from + 1, from + 1); big();
          return;   // and the letter follows
        }
        if (e.key !== ' ' || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) { quiet(); return; }
        if (e.repeat) { e.preventDefault(); if (before && e.timeStamp - since >= HELD) begin(); return; }
        quiet(); before = [area.value, area.selectionStart, area.selectionEnd]; since = e.timeStamp; mine = false;
        // a keyboard set not to repeat: twice as long, and only if no key is waiting to be read
        hold = setTimeout(() => { hold = setTimeout(() => { if (before) begin(); }, 80); }, HELD * 2);
      });
      area.addEventListener('keyup', e => { if (e.key === ' ') quiet(); }); area.addEventListener('blur', quiet);
      document.addEventListener('las:rec', e => {
        const { on, ok } = e.detail; clearInterval(waves);
        if (on) { form.dataset.rec = ''; say(t('Te escucho. Espacio envía, Esc lo descarta.', 'Listening. Space sends, Esc throws it away.'));
          waves = setInterval(() => { const b = area.getBoundingClientRect(); touch(b.left + Math.random() * b.width, b.top); }, 260); return; }
        delete form.dataset.rec; say(ok === false ? t('No se envió: muy corto, o falló el micrófono.', 'Not sent: too short, or the mic failed.') : hint);
        if (ok) sent();
      }, { signal: off.signal });
      form.onsubmit = async e => {
        e.preventDefault();
        const words = area.value.trim(), who = dest(); if (!words) return;
        area.value = draft = ''; big(); area.focus();
        try { await api('/agents/send', 'POST', { message: words, to: who, source: 'human', from_agent: who }); say(hint); sent(who); }
        catch (err) { if (!area.value) { area.value = draft = words; big(); } say(t('No se envió: ', 'Not sent: ') + err.message); }
      };
      return { form, area, say: () => say(hint), stop: () => { off.abort(); quiet(); clearInterval(waves); } };
    };

    // The sheet: the last of what was said with an agent, and your message. Sent, it goes away: what you were looking at
    // comes back, the agent takes it from there, and the conversation keeps it.
    const write = () => {
      const people = agents();
      let dest = name || to() || people[0]?.name;
      if (!dest) return;
      const pick = !name && people.length ? el('select', { ariaLabel: t('Para quién', 'To whom') }, ...people.map(a => el('option', { value: a.name, textContent: a.name }))) : null;
      if (pick) pick.value = dest;
      const cv = frame('write', t('Escribile', 'Write'), el('span', { textContent: pick ? t('Para', 'To') : t('Para ', 'To ') + dest })), my = turn;
      if (pick) box.querySelector('.of').append(pick);
      const ink = () => { const a = people.find(x => x.name === dest); if (a) { box.style.setProperty('--agent', a.color); box.style.setProperty('--on-agent', a.on_color); } };
      const log = el('div', { className: 'log', ariaLive: 'polite' }), picture = art(cv, 'write'); stopArt = picture;
      const c = composer({ dest: () => dest, touch: (x, y) => picture.touch(x, y), sent: who => { close(); if (who) voice?.tell(t(`Mensaje enviado a ${who}.`, `Message sent to ${who}.`)); } });
      box.append(log, c.form); ink();
      let shown = '';
      const look = async () => {
        const m = await api(of(dest) + '/chat?limit=14').catch(() => null);
        if (!m || my !== turn) return;
        const lines = m.messages.filter(x => x.text && (x.kind === 'speak' || x.source === 'human' || x.source === 'agent'));
        const mine = x => x.source === 'human', its = x => x.kind === 'speak';
        const sig = dest + lines.map(x => x.id || x.ts).join();
        if (sig === shown) return;
        shown = sig;
        const plain = x => x.kind === 'audio' || x.audio ? 'Audio' + (/\((\d+ s)/.exec(x.text)?.[1] ? ', ' + /\((\d+ s)/.exec(x.text)[1] : '')
          : its(x) ? x.text.replace(/^(Reportando|Reporting): /, '').replace(new RegExp(`\\s${dest.replace(/[^\w\s-]/g, '\\$&')}\\.$`), '') : x.text;
        log.replaceChildren(...lines.map(x => mine(x) ? el('p', { className: 'me', textContent: plain(x) })
          : el('p', {}, its(x) ? null : el('b', { textContent: x.from === dest ? t('A ', 'To ') + x.to : x.from }), plain(x))));
        for (const p of log.children) p.onclick = () => { if (!getSelection().toString()) p.classList.toggle('whole'); };
        log.scrollTop = log.scrollHeight;
      };
      if (pick) pick.onchange = () => { dest = pick.value; aim(dest); ink(); c.say(); look(); c.area.focus(); };
      look(); const timer = setInterval(look, 1000); stopLog = () => { clearInterval(timer); c.stop(); };
    };

    // ── the print behind: the halftone of the covers, here two gears in mesh, or the waves your keys send out ──
    // ── the conversation (ADR 0012 follow-up): everyone in this page's scope — the agent and the agents inside it; on
    // the LAS page, every agent — in time, one column per speaker, each bubble centred on its speaker's column and in
    // its color, so many voices can be followed at once. Polls /conversation. ──
    const talk = async () => {
      const cv = frame('talk', t('La conversación', 'The conversation'), el('span', { textContent: name || t('Todos los agentes', 'Every agent') })), my = turn;
      stopArt = art(cv, 'config');
      // The chips say who is talking, each hung over its column, and who YOU talk to: a press on one points the mic (or
      // the keyboard, whichever is in the middle of the dock) at it, a short hold starts recording for it.
      const heads = el('div', { className: 'heads' }), chips = new Map(), list = el('div', { className: 'talk', ariaLive: 'polite' });
      box.append(heads, list);
      const state = await api((location.pathname.startsWith('/device/') ? '/device' : '') + '/society/state').catch(() => ({ agents: [] }));
      if (my !== turn) return;
      const ink = new Map([...(state.agents || []), ...(state.remote || [])].map(a => [a.name, a]));
      const scope = name ? [name, ...(state.agents || []).filter(a => a.parent === name).map(a => a.name)] : [];
      // what you say has no column of its own: it is the agent's you said it to, in its color, signed by you
      const human = m => m.source === 'human' && m.from !== 'queue' && m.from !== 'speech-queue';
      const who = m => m.from === 'queue' || m.from === 'speech-queue' ? m.to : human(m) ? m.to || m.from : m.from;
      const cols = [...(name ? [name] : [to()].filter(Boolean))];   // who you talk to is always in sight
      const strip = (m, s) => m.kind === 'speak' ? m.text.replace(/^(Reportando|Reporting): /, '').replace(new RegExp(`\\s${s.replace(/[^\w\s-]/g, '\\$&')}\\.$`), '') : m.text;
      let last = null, shown = 0, end = true;
      // Reading the end stays at the end, whatever changes the room it has (the window's size, the sheet under it).
      const seen = new Set(), toEnd = () => { list.scrollTop = list.scrollHeight; };
      list.addEventListener('scroll', () => { end = list.scrollTop + list.clientHeight >= list.scrollHeight - 40; }, { passive: true });
      const chip = c => {
        const a = ink.get(c), mine = a && !c.includes('@');
        const stem = el('i', {}), b = el(mine ? 'button' : 'span', { className: 'chip' }, el('span', { className: 'way', innerHTML: MICS + KEYS }), c);
        for (const x of [b, stem]) if (a) { x.style.setProperty('--agent', a.color); x.style.setProperty('--on-agent', a.on_color); }
        heads.append(stem, b);
        if (mine) {
          b.type = 'button'; b.dataset.lift = c; b.title = t(`Clic: hablarle a ${c}. Mantenido: graba.`, `Click: talk to ${c}. Held: records.`);
          const typing = () => dock.dataset.lead === 'keys' || !voice;
          lasHold(b, () => {
            if (voice?.live()) { if (to() === c) voice.stop(true); else voice.aim(c); return; }
            aim(c); if (typing()) { compose(true); comp?.area.focus(); } else lasArm(dock, true);
          }, () => { if (!voice || voice.live()) return; aim(c); lasArm(dock, true); voice.start(c); });
        }
        return { chip: b, stem };
      };
      // who you talk to, marked: with the mic, or with the keyboard; red while it records
      const mark = () => {
        const typing = dock.dataset.lead === 'keys' || (!voice && comp), on = typing || 'armed' in dock.dataset || voice?.live();
        for (const [c, { chip, stem }] of chips) { const it = on && c === to(); chip.classList.toggle('on', !!it); stem.classList.toggle('on', !!it); chip.dataset.way = typing && !voice?.live() ? 'keys' : 'mic'; chip.toggleAttribute('data-rec', !!(it && voice?.live())); if (chip.type) chip.setAttribute('aria-pressed', String(!!it)); }
        if (comp) { const a = ink.get(to()); if (a) { comp.form.style.setProperty('--agent', a.color); comp.form.style.setProperty('--on-agent', a.on_color); } if (!voice?.live()) comp.say(); }
      };
      // with the keyboard in the middle, the message is written right here, under the conversation
      let comp = null;
      const compose = on => {
        if (!!on === !!comp) return;
        const end = list.scrollTop + list.clientHeight >= list.scrollHeight - 40;
        if (on) { comp = composer({ dest: to, sizes: [26, 24, 21, 18], sent: () => { list.scrollTop = list.scrollHeight; look(); } }); box.append(comp.form); comp.area.focus(); }
        else { comp.stop(); comp.form.remove(); comp = null; }
        if (end) list.scrollTop = list.scrollHeight;
        mark();
      };
      sheet = compose;
      const off = new AbortController(), on = { signal: off.signal };
      for (const e of ['las:aim', 'las:rec']) document.addEventListener(e, () => { mark(); if (e === 'las:rec') look(); }, on);
      const place = () => {
        const n = Math.max(cols.length, 1);
        list.style.setProperty('--n', n);
        for (const c of cols) if (!chips.has(c)) chips.set(c, chip(c));
        // Whole names: each chip as near its column as it fits, on the first line with room, its stem down to the column.
        const W = heads.clientWidth, ends = [], put = [], ROW = 42;
        heads.classList.remove('tight');
        const fit = () => { ends.length = put.length = 0; cols.forEach((c, i) => {
          const el = chips.get(c).chip, w = el.offsetWidth, mid = (i + .5) / n * W, x = Math.max(0, Math.min(mid - w / 2, W - w));
          let r = ends.findIndex(e => x >= e + 6); if (r < 0) r = ends.length;
          ends[r] = x + w; put.push([c, x, mid, r]);
        }); };
        fit(); if (ends.length > 4) { heads.classList.add('tight'); fit(); }
        const rows = Math.max(1, ends.length);
        heads.style.height = rows * ROW + 10 + 'px';
        for (const [c, x, mid, r] of put) { const { chip, stem } = chips.get(c); chip.style.left = x + 'px'; chip.style.bottom = 10 + r * ROW + 'px'; chip.style.zIndex = 10 - r; stem.style.left = mid + 'px'; stem.style.height = 12 + r * ROW + 'px'; }
        for (const b of list.children) b.style.setProperty('--c', ((cols.indexOf(b.dataset.who) + .5) / n * 100) + '%');
      };
      const look = async () => {
        const q = new URLSearchParams({ limit: '160', agents: scope.join(',') });
        if (last != null) q.set('after', String(last - 120000));   // a message can arrive after a later one (another computer's): look back, each once
        const r = await api((location.pathname.startsWith('/device/') ? '/device' : '') + '/conversation?' + q).catch(() => null);
        if (!r || my !== turn) return;
        const fresh = r.messages.filter(m => { const k = m.id || `${m.from}:${m.ts}:${m.text}`; return !seen.has(k) && seen.add(k) && m.text && !['react', 'probe', 'cc', 'title-request'].includes(m.kind); });
        if (r.messages.length) last = Math.max(last ?? 0, r.messages[r.messages.length - 1].ts);
        if (!fresh.length) return;
        const stick = end;
        for (const m of fresh) {
          const s = who(m), you = human(m); if (!cols.includes(s)) cols.push(s);
          const a = ink.get(s) || ink.get(String(s).split('@')[0]);
          const bubble = el('p', { className: 'bubble' + (you ? ' human' : '') },
            el('b', { textContent: you ? t('Vos', 'You') + ' → ' + s : s + (m.from !== 'queue' && m.from !== 'speech-queue' && m.to && m.to !== s ? ' → ' + m.to : '') }),
            el('span', { textContent: m.kind === 'audio' || m.audio ? '🎙 ' + t('Audio', 'Audio') : strip(m, s) }),
            el('time', { textContent: new Date(m.ts).toLocaleTimeString(es ? 'es' : 'en', { hour: '2-digit', minute: '2-digit' }) }));
          bubble.dataset.who = s; bubble.dataset.ts = m.ts;
          if (a) { bubble.style.setProperty('--agent', a.color); bubble.style.setProperty('--on-agent', a.on_color); }
          // One press shows it whole; two go to its agent's window, as a click on its notification does.
          const agent = s, here = ink.get(agent) && !agent.includes('@');
          if (here) bubble.title = t(`Doble clic: ir a ${agent}`, `Double click: go to ${agent}`);
          lasPresses(bubble, () => { if (!getSelection().toString()) bubble.classList.toggle('whole'); }, () => {
            getSelection().removeAllRanges();
            if (!here) return;
            if (agent === name && location.pathname !== '/') close(); else lasGo(shell, agent);
          });
          let before = null; for (let b = list.lastChild; b && +b.dataset.ts > m.ts; b = b.previousSibling) before = b;
          list.insertBefore(bubble, before); shown++;
        }
        while (list.children.length > 400) list.firstChild.remove();
        place();
        mark();
        if (stick || shown === fresh.length) toEnd();
      };
      let wide = 0; const ro = new ResizeObserver(() => { if (cols.length && heads.clientWidth !== wide) { wide = heads.clientWidth; place(); } }); ro.observe(heads);
      const room = new ResizeObserver(() => { if (end) toEnd(); }); room.observe(list);
      let timer = null; stopLog = () => { clearInterval(timer); off.abort(); ro.disconnect(); room.disconnect(); comp?.stop(); sheet = null; };
      compose(dock.dataset.lead === 'keys');
      await look(); if (my === turn) timer = setInterval(look, 3000);
    };

    // ── terminals. An agent's: the ones it has open, one more, and what opens by itself (docs/adr/0013). LAS's, from its
    // page: which ones there are, on or off, the usual one for everybody. Both end with commands to copy. ──
    const DOES = { terminal: ['Una terminal en su carpeta', 'A terminal in its folder'], continue: ['Seguir con Claude donde quedó', 'Carry on with Claude'], claude: ['Claude en una terminal', 'Claude in a terminal'], codex: ['Codex en una terminal', 'Codex in a terminal'], folder: ['Abrir su carpeta', 'Open its folder'] };
    const run = async () => {
      const back = name && name === who() ? el('span', { textContent: name }) : name || who() ? el('button', { type: 'button', onclick: () => open('config', who()), innerHTML: svg('<path d="M15 5l-7 7 7 7"/>') }, name || t('Configuración', 'Settings')) : el('span', { textContent: t('Para todos los agentes', 'For every agent') });
      const cv = frame('config run', t('Terminales', 'Terminals'), back), my = turn;
      stopArt = art(cv, 'config');
      const win = /Windows/.test(navigator.userAgent), done = win ? '; if ($?) { exit }' : ' && exit';
      const say = el('span', { className: 'why', role: 'status' });
      const groups = el('div', { className: 'groups' });
      box.append(el('div', { className: 'hand' }, ...(shell?.terminal ? [press(t('Abrir una terminal', 'Open a terminal'), () => save(async () => { const r = await shell.terminal(name || undefined, 'terminal'); if (!r?.ok) throw new Error(r?.error || '?'); }))] : []), say), groups);
      const redraw = async () => { const y = groups.scrollTop; await run(); const g = box?.querySelector('.groups'); if (g) g.scrollTop = y; };
      const act = (doing, go) => async () => { say.textContent = doing; if (await save(go)) redraw(); };
      let data, open_;
      try { [data, open_] = await Promise.all([api('/terminals' + (name ? '?agent=' + encodeURIComponent(name) : '')), name ? api(of(name) + '/sessions') : null]); }
      catch (e) { say.textContent = t('No se pudo leer: ', 'Could not read: ') + e.message; return; }
      if (my !== turn || kind !== 'run') return;
      const label = id => id === 'none' ? t('Ninguna', 'None') : data.runtimes.find(r => r.id === id)?.label || id;
      const on = data.runtimes.filter(r => r.on), NONE = ['none', t('Ninguna', 'None')], LAS = '';
      const does = id => t(...DOES[id]);

      const copyable = (cmd, what) => {
        const code = el('code', { textContent: cmd });
        const b = el('button', { type: 'button', className: 'btn copy', textContent: t('Copiar', 'Copy'), ariaLabel: t('Copiar el comando', 'Copy the command') });
        b.onclick = async () => {
          const ok = await navigator.clipboard?.writeText(cmd).then(() => true, () => false);
          if (!ok) { const r = document.createRange(); r.selectNodeContents(code); getSelection().removeAllRanges(); getSelection().addRange(r); }
          b.textContent = ok ? t('Copiado', 'Copied') : t('Seleccionado: ⌘C', 'Selected: ⌘C'); setTimeout(() => { b.textContent = t('Copiar', 'Copy'); }, 1500);
        };
        return el('div', { className: 'row cmd' }, el('div', {}, code, el('p', { className: 'why', textContent: what })), b);
      };
      const paste = el('section', {}, el('h3', { textContent: t('Para pegar en la terminal', 'To paste in the terminal') }),
        copyable('las claude', t('Claude con LAS, en esta terminal.', 'Claude with LAS, in this terminal.')),
        copyable('las codex', t('Codex con LAS, en esta terminal.', 'Codex with LAS, in this terminal.')),
        copyable('las claude --headless' + done, t('Claude sin terminal: la ventana se cierra y queda escuchando.', 'Claude with no terminal: the window closes and it keeps listening.')),
        copyable('las codex --headless' + done, t('Codex sin terminal, igual.', 'Codex with no terminal, the same.')),
        copyable('las claude --headless --resume' + done, t('Sigue sin terminal la última conversación de esta carpeta.', 'Carries on, with no terminal, the last conversation of this folder.')),
        copyable('las shell', t('Una terminal sin IA: los mensajes llegan escritos y los comandos se ejecutan después de preguntarte.', 'A terminal with no AI: messages arrive written, commands run after asking you.')));

      if (name) {
        const rows = open_.sessions.map(s => {
          const temp = s.sid === data.temp;
          const r = row(label(s.runtime) + (s.default && open_.sessions.length > 1 ? t(' · la que te escucha', ' · the one listening') : ''),
            temp ? t('Temporal, sin terminal: se va al cerrar el widget o al abrir una terminal.', 'Temporary, no terminal: it leaves when the widget closes or a terminal opens.') : s.title || (s.detached ? t('Sin terminal', 'No terminal') : t('En una terminal', 'In a terminal')),
            press(t('Cerrar', 'Close'), e => { const b = e.currentTarget;   // it asks first: what it is doing is cut short
              if (b.dataset.sure) return act(t('Cerrando…', 'Closing…'), () => api(of(name) + '/sessions/' + encodeURIComponent(s.sid) + '/close', 'POST'))();
              b.dataset.sure = 1; b.classList.add('delete'); b.textContent = t('Sí, cerrar', 'Yes, close'); setTimeout(() => { delete b.dataset.sure; b.classList.remove('delete'); b.textContent = t('Cerrar', 'Close'); }, 4000); }));
          return r;
        });
        groups.append(
          group(t('Abiertas ahora', 'Open now'), ...(rows.length ? rows : [row(t('Ninguna', 'None'), data.error ? t('La última no abrió: ', 'The last one did not open: ') + data.error : t('Hablale o escribile y se abre una sola.', 'Talk or write to it and one opens by itself.'))])),
          group(t('Abrir una sin terminal', 'Open one with no terminal'), el('p', { className: 'why', textContent: t('No ocupa ninguna ventana: le hablás o le escribís desde acá y te contesta con su voz.', 'It takes no window: you talk or write to it from here and it answers in its voice.') }),
            el('div', { className: 'yesno' }, ...on.map(r => press(r.label, act(t(`Abriendo ${r.label}…`, `Opening ${r.label}…`), () => api(of(name) + '/sessions/voice', 'POST', { runtime: r.id })))))),
          group(t('Lo de siempre', 'The usual'),
            choose(t('Al abrir el widget', 'When the widget opens'), t('Si no hay ninguna, abre esta, temporal y sin terminal.', 'With none open, it opens this one, temporary, with no terminal.'),
              [[LAS, t('La de LAS', 'LAS’s') + ' · ' + label(data.default)], ...on.map(r => [r.id, r.label]), NONE], [...on.map(r => r.id), 'none'].includes(data.own.default) ? data.own.default : LAS, v => api(of(name) + '/config', 'PATCH', { terminal: v || null })),
            choose(t('Doble clic en el botón', 'Double click on the button'), '',
              [[LAS, t('Lo de LAS', 'LAS’s') + ' · ' + does(data.double)], ...data.actions.map(a => [a, does(a)])], data.own.double || LAS, v => api(of(name) + '/config', 'PATCH', { terminal_double: v || null }))),
          paste);
        return;
      }
      const change = patch => api('/terminals', 'POST', patch);
      const command = el('input', { type: 'text', className: 'paste', placeholder: 'ollama run gemma3', spellcheck: false, ariaLabel: t('El comando', 'The command') });
      const add = act(t('Agregando…', 'Adding…'), () => change({ add: command.value }));
      command.addEventListener('keydown', e => { if (e.key === 'Enter' && command.value.trim()) add(); });
      groups.append(
        group(t('Lo de siempre', 'The usual'),
          choose(t('Al abrir un widget', 'When a widget opens'), t('Si el agente no tiene ninguna, abre esta, temporal y sin terminal. Cada agente puede elegir otra en su botón.', 'If the agent has none, it opens this one, temporary, with no terminal. Each agent can choose another in its button.'),
            [...on.map(r => [r.id, r.label]), NONE], data.default, v => change({ default: v })),
          choose(t('Doble clic en el botón', 'Double click on the button'), t('El botón de terminales de cada agente.', 'The terminals button of each agent.'), data.actions.map(a => [a, does(a)]), data.double, v => change({ double: v }))),
        group(t('Las que hay', 'The ones there are'),
          ...data.runtimes.map(r => { const sw = toggler(r.on, r.label, now => change({ [now ? 'on' : 'off']: r.id }).then(redraw));
            return row(r.label, r.command, r.added ? el('div', { className: 'yesno' }, press(t('Quitar', 'Remove'), act('…', () => change({ remove: r.id }))), sw) : sw); }),
          el('div', { className: 'row tall' }, el('div', { className: 'what' }, el('span', { textContent: t('Agregar otra', 'Add another') }),
            el('span', { className: 'why', textContent: t('Cualquier programa que reciba el mensaje al final del comando y escriba la respuesta.', 'Any program that takes the message at the end of the command and writes the answer.') })),
            el('div', { className: 'addone' }, command, press(t('Agregar', 'Add'), add)))),
        paste);
    };

    const art = (cv, what) => {
      const g = cv.getContext('2d'), drops = []; let W = 0, H = 0, on = true, last = 0, t0 = performance.now();
      const size = () => { const d = Math.min(devicePixelRatio, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); };
      const tooth = (x, y, cx, cy, R, n, a) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy); if (d > R * 1.2 || d < R * .34) return 0;
        const rim = R * (1 + .11 * Math.tanh(4 * Math.sin(Math.atan2(dy, dx) * n + a))); return Math.max(0, Math.min(1, (rim - d) / 14)) * Math.min(1, (d - R * .34) / 14); };
      const paint = now => {
        const step = Math.max(11, W / 100), s = (now - t0) / 1000, R = Math.min(W * .46, H * .34), r = R * 7 / 12, cx = W - R * .72, cy = H - R * .78, k = (R + r) * 1.02, bx = cx - k * .74, by = cy - k * .673;
        g.clearRect(0, 0, W, H); g.fillStyle = getComputedStyle(cv).color; g.globalAlpha = what === 'config' ? .3 : .24; g.beginPath();
        for (let i = 0, y = 0; y < H + step; y += step * .866, i++) for (let x = i % 2 * step / 2; x < W + step; x += step) {
          let v = 0;
          if (what === 'config') v = Math.max(tooth(x, y, cx, cy, R, 12, s * .9), tooth(x, y, bx, by, r, 7, -s * .9 + 1.2));
          else {
            v = .2 + .16 * Math.sin(Math.hypot(x - W * .9, y - H * .1) / 46 - s * .9) + .12 * Math.sin(Math.hypot(x - W * .1, y - H * .9) / 38 - s * .7);
            for (const p of drops) { const age = (now - p.at) / 1000, d = Math.hypot(x - p.x, y - p.y) - age * 420; v += Math.exp(-d * d / 2600) * Math.exp(-age * 1.9); }
          }
          const rad = step * .52 * Math.min(1, v);
          if (rad > .5) { g.moveTo(x + rad, y); g.arc(x, y, rad, 0, 7); }
        }
        g.fill();
      };
      const ro = new ResizeObserver(() => { size(); paint(last || t0); }); ro.observe(cv);
      const loop = now => { if (!on) return; if (now - last > 33 && !('door' in root.dataset)) { last = now; while (drops[0] && now - drops[0].at > 2600) drops.shift(); paint(now); } requestAnimationFrame(loop); };
      if (!still) requestAnimationFrame(loop);
      const stop = () => { on = false; ro.disconnect(); };
      stop.touch = (x, y) => { drops.push({ x, y, at: performance.now() }); if (drops.length > 14) drops.shift(); };
      return stop;
    };

    // A reload with the panel open (the language, the color) comes back to it; the window is still grown.
    const was = kept();
    if (was?.kind) { open(was.kind, was.name); at = was.at || 0; }
    return { open, close, toggle };
  };
