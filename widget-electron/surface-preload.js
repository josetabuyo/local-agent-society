'use strict';

// The bridge of an agent's page running as a desktop widget (surfaces.js).
// Small on purpose: an agent writes its own page, so the page gets only what
// its own window and its own settings need, never the widget's API. Only the
// LAS page may name another agent (surfaces.js checks it).
const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (cb) => { ipcRenderer.on(channel, (_event, value) => cb(value)); };

contextBridge.exposeInMainWorld('lasShell', {
  state: () => ipcRenderer.invoke('surface:state'),
  onDoor: listen('window:occlusion-state'),
  onPrefs: listen('prefs:changed'),
  gesture: (phase, kind, dx, dy) => ipcRenderer.send('surface:gesture', phase, kind, dx, dy),
  menu: (es) => ipcRenderer.send('surface:menu', !!es),
  next: (size, cx, cy) => ipcRenderer.send('surface:next', String(size), Number(cx), Number(cy)),
  // The size dial: start answers where the window is on it (0 an icon … 1 the whole screen); then live values; then let go.
  dialStart: (cx, cy) => ipcRenderer.invoke('surface:dial-start', Number(cx), Number(cy)),
  dialAt: (cx, cy) => ipcRenderer.send('surface:dial-at', Number(cx), Number(cy)),
  dial: (s) => ipcRenderer.send('surface:dial', Number(s)),
  dialEnd: (s) => ipcRenderer.send('surface:dial-end', Number(s)),
  mute: (on) => ipcRenderer.send('surface:mute', !!on),
  // The panel (cli/panel.js): the window grows for it ('config' | 'write') and, with null, goes back to the bounds
  // it had, or to one of its shapes. Resolves when it is there.
  panel: (kind, glide, shape) => ipcRenderer.invoke('surface:panel', kind, !!glide, shape || null),
  prefs: (name) => ipcRenderer.invoke('surface:prefs', name || null),
  set: (name, patch) => ipcRenderer.send('surface:set', name || null, patch),
  phones: () => ipcRenderer.send('surface:phones'),
  // A new terminal in this agent's folder; the LAS page may name the agent it is showing (its zoom).
  // `how` (cli/terminals.py ACTIONS): 'terminal' only the folder, 'continue' Claude on its last conversation, 'claude', 'codex', 'folder'.
  terminal: (name, how) => ipcRenderer.invoke('surface:terminal', typeof name === 'string' ? name : null, typeof how === 'string' ? how : null),
  // An agent's tile carried off the page: 'start' (with its name), then 'drop' where the hand is, or 'cancel'.
  lift: (phase, name) => ipcRenderer.send('surface:lift', String(phase), typeof name === 'string' ? name : null),
  // Go to an agent's window, wherever it is (opened here when it is closed).
  go: (name) => ipcRenderer.send('surface:go', String(name)),
  remove: (name) => ipcRenderer.invoke('surface:remove', name),
  close: () => ipcRenderer.send('surface:close'),
  toBrowser: () => ipcRenderer.send('surface:to-browser'),
});
