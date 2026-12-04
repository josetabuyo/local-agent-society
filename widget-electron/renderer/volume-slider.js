'use strict';

/**
 * Press and hold a 🔊 button → a slider for the volume of ALL of Local Agent
 * Society (every agent's voice, the mic pings), apart from the system volume:
 * LAS can be quiet while a call or music stays loud, or the other way round —
 * and a quieter LAS is less of itself picked up by an open mic.
 *
 * Same gesture on a widget's 🔊 and a speech bubble's 🔊. A short click keeps
 * doing what the button did (mute / silence this message); a hold of HOLD_MS
 * opens the slider instead (and swallows that click). Still holding, sliding
 * left/right sets the volume. Once a value is chosen it hides by itself after
 * CHOSEN_MS — hovering does NOT keep it (2026-12-04: a widget window that
 * isn't key on macOS may never get the pointerleave, and the slider stayed
 * up forever); it also hides on leaving, on Escape, when the window loses
 * focus, and after IDLE_MS untouched.
 *
 * attachVolumeHold(button, { get: () => Promise<number>, set: (v) => Promise<number>, onChange: (cb) => void })
 * — volume is 0..1. Pure helper volumeFromX for the node tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LasVolume = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const HOLD_MS = 450;
  const LINGER_MS = 1200;
  const IDLE_MS = 5000;
  const CHOSEN_MS = 1500;   // a value was chosen: the slider goes away on its own

  /** Volume (0..1, 2 decimals) for a pointer at x over a track [left, left+width]. */
  function volumeFromX(x, left, width) {
    if (!(width > 0)) return 1;
    return Math.round(Math.max(0, Math.min(1, (x - left) / width)) * 100) / 100;
  }

  const CSS = `
  .las-volume{position:fixed;z-index:2147483647;display:flex;align-items:center;gap:6px;
    padding:4px 8px;border-radius:12px;background:rgba(20,20,24,.92);color:#fff;
    font:600 11px -apple-system,system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.35);
    -webkit-app-region:no-drag;user-select:none}
  .las-volume input{width:110px;margin:0;accent-color:#fff;-webkit-app-region:no-drag}
  .las-volume span{min-width:30px;text-align:right}`;

  function attachVolumeHold(button, { get, set, onChange }) {
    if (!button || button.dataset.volumeHold) return;
    button.dataset.volumeHold = '1';
    if (!document.getElementById('las-volume-css')) {
      const style = document.createElement('style');
      style.id = 'las-volume-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    const box = document.createElement('div');
    box.className = 'las-volume';
    box.hidden = true;
    box.title = 'Volume of Local Agent Society (all agents) — the rest of the system keeps its own';
    box.innerHTML = '<span aria-hidden="true">🔈</span><input type="range" min="0" max="100" step="1" aria-label="Local Agent Society volume"><span class="pct"></span>';
    document.body.appendChild(box);
    const range = box.querySelector('input');
    const pct = box.querySelector('.pct');

    let holdTimer = null;
    let swallowClick = false;
    let dragging = false;
    let hideTimer = null;

    const show = (v) => {
      range.value = String(Math.round(v * 100));
      pct.textContent = `${range.value}%`;
    };
    const commit = async (v) => {
      show(v);
      scheduleHide(CHOSEN_MS);
      try { show(await set(v)); } catch { /* backend/main gone: keep what's shown */ }
    };
    const scheduleHide = (ms) => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { box.hidden = true; }, ms);
    };
    const place = () => {
      const b = button.getBoundingClientRect();
      box.hidden = false;
      const w = box.offsetWidth;
      const h = box.offsetHeight;
      const left = Math.max(4, Math.min(window.innerWidth - w - 4, b.left + b.width / 2 - w / 2));
      const above = b.top - h - 6;
      const top = above >= 4 ? above : Math.min(window.innerHeight - h - 4, b.bottom + 6);
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
    };
    const open = async () => {
      swallowClick = true;
      dragging = true;
      try { show(await get()); } catch { show(1); }
      place();
      scheduleHide(IDLE_MS);
    };

    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(open, HOLD_MS);
    });
    const cancelHold = () => clearTimeout(holdTimer);
    button.addEventListener('pointerleave', () => { if (!dragging) cancelHold(); });
    document.addEventListener('pointermove', (e) => {
      if (!dragging || box.hidden) return;
      const r = range.getBoundingClientRect();
      const v = volumeFromX(e.clientX, r.left, r.width);
      show(v);
      scheduleHide(IDLE_MS);
    });
    document.addEventListener('pointerup', () => {
      cancelHold();
      if (dragging && !box.hidden) commit(Number(range.value) / 100);
      dragging = false;
    });
    // The click that ends a hold is not a click (no mute, no hush).
    button.addEventListener('click', (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopImmediatePropagation();
      e.preventDefault();
    }, true);

    range.addEventListener('input', () => { pct.textContent = `${range.value}%`; scheduleHide(IDLE_MS); });
    range.addEventListener('change', () => commit(Number(range.value) / 100));
    // Grabbing the thumb again keeps it up while dragging; nothing else does.
    range.addEventListener('pointerdown', () => scheduleHide(IDLE_MS));
    box.addEventListener('pointerleave', () => scheduleHide(LINGER_MS));
    document.addEventListener('mouseleave', () => { if (!box.hidden) scheduleHide(LINGER_MS); });
    window.addEventListener('blur', () => { if (!dragging) box.hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') box.hidden = true; });
    if (onChange) onChange((v) => { if (!box.hidden) show(v); });
  }

  return { HOLD_MS, CHOSEN_MS, volumeFromX, attachVolumeHold };
});
