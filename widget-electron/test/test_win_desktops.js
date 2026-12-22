'use strict';
// lib/winDesktops.js — the Windows side of a page's desktop memory. COM itself only runs on Windows; here the
// GUID formatting (what is saved and handed back to MoveWindowToDesktop) and the soft no-op elsewhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const desktops = require('../lib/winDesktops');

test('a desktop GUID is saved in registry form', () => {
  const g = { Data1: 0xaa509086, Data2: 0x5ca9, Data3: 0x4c25, Data4: [0x8f, 0x95, 0x58, 0x9d, 0x3c, 0x07, 0xb4, 0x8a] };
  assert.equal(desktops.guidToString(g), '{AA509086-5CA9-4C25-8F95-589D3C07B48A}');
});

test('GUID_NULL means no desktop', () => {
  assert.equal(desktops.guidToString({ Data1: 0, Data2: 0, Data3: 0, Data4: new Uint8Array(8) }), null);
});

test('off Windows it never touches a window', () => {
  if (process.platform === 'win32') return;
  assert.equal(desktops.getSpaceForWindow({}), null);
  assert.doesNotThrow(() => desktops.moveWindowToSpace({}, '{AA509086-5CA9-4C25-8F95-589D3C07B48A}'));
});
