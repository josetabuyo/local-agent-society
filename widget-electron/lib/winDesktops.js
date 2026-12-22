'use strict';

/**
 * Windows virtual desktops for OUR OWN BrowserWindows — the Windows side of
 * lib/spaces.js, so a page comes back on its own desktop after a restart
 * (`las update`) instead of every page piling onto the current one (Joel,
 * joel-win, 2026-12-22).
 *
 * Uses the documented COM interface IVirtualDesktopManager (shobjidl_core.h,
 * Windows 10+): GetWindowDesktopId reads a window's desktop as a GUID, and
 * MoveWindowToDesktop moves a window — only one owned by the calling process,
 * which is exactly our case. Called through koffi (vtable function pointers),
 * no native addon.
 *
 * A desktop id is the GUID as a string, `{xxxxxxxx-xxxx-…}`. Fails soft
 * everywhere: any error means desktop memory silently doesn't work — never a
 * crash. A GUID of a desktop that was since removed just leaves the window
 * where it opened.
 */

const supported = process.platform === 'win32';

const CLSID_VirtualDesktopManager = '{AA509086-5CA9-4C25-8F95-589D3C07B48A}';
const IID_IVirtualDesktopManager = '{A5CD92FF-29BE-454C-8D04-D82879FB3F1B}';
const CLSCTX_ALL = 0x17;
const COINIT_APARTMENTTHREADED = 0x2;
// vtable: IUnknown (0 QueryInterface, 1 AddRef, 2 Release), then 3 IsWindowOnCurrentVirtualDesktop,
// 4 GetWindowDesktopId, 5 MoveWindowToDesktop.
const SLOT = { isOnCurrent: 3, getId: 4, move: 5 };

let api = null;
let initError = null;

function init() {
  if (api || initError) return;
  try {
    const koffi = require('koffi');
    const GUID = koffi.struct('LAS_GUID', { Data1: 'uint32_t', Data2: 'uint16_t', Data3: 'uint16_t', Data4: koffi.array('uint8_t', 8) });
    const ole32 = koffi.load('ole32.dll');
    const CoInitializeEx = ole32.func('long __stdcall CoInitializeEx(void *reserved, uint32_t coinit)');
    const CLSIDFromString = ole32.func('long __stdcall CLSIDFromString(str16 text, _Out_ LAS_GUID *id)');
    const CoCreateInstance = ole32.func('long __stdcall CoCreateInstance(LAS_GUID *clsid, void *outer, uint32_t ctx, LAS_GUID *iid, _Out_ void **out)');
    const protos = {
      isOnCurrent: koffi.proto('long __stdcall LAS_IVDM_IsOnCurrent(void *self, void *hwnd, _Out_ int *on)'),
      getId: koffi.proto('long __stdcall LAS_IVDM_GetId(void *self, void *hwnd, _Out_ LAS_GUID *id)'),
      move: koffi.proto('long __stdcall LAS_IVDM_Move(void *self, void *hwnd, LAS_GUID *id)'),
    };

    // Electron's main thread already has COM up; this only adds a reference (S_FALSE) or says another mode is set.
    CoInitializeEx(null, COINIT_APARTMENTTHREADED);
    const guid = (text) => { const g = {}; if (CLSIDFromString(text, g) !== 0) throw new Error(`bad GUID ${text}`); return g; };
    const out = [null];
    const hr = CoCreateInstance(guid(CLSID_VirtualDesktopManager), null, CLSCTX_ALL, guid(IID_IVirtualDesktopManager), out);
    if (hr !== 0 || !out[0]) throw new Error(`CoCreateInstance(VirtualDesktopManager) failed: 0x${(hr >>> 0).toString(16)}`);
    const self = out[0];
    const vtbl = koffi.decode(self, 'void *');
    const ptrSize = koffi.sizeof('void *');
    const method = (slot) => koffi.decode(vtbl, slot * ptrSize, 'void *');
    const call = (name, ...args) => koffi.call(method(SLOT[name]), protos[name], self, ...args);
    api = { koffi, guid, call };
  } catch (err) {
    initError = err;
    console.warn('[widget] desktops: Windows virtual desktops unavailable:', err && err.message);
  }
}

function hwndOf(win) {
  if (!win || win.isDestroyed()) return null;
  try {
    return api.koffi.decode(win.getNativeWindowHandle(), 'void *');
  } catch {
    return null;
  }
}

const hex = (n, width) => n.toString(16).toUpperCase().padStart(width, '0');

/** `{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}`, or null for GUID_NULL. */
function guidToString(g) {
  const d4 = Array.from(g.Data4, (b) => hex(b, 2));
  const s = `{${hex(g.Data1 >>> 0, 8)}-${hex(g.Data2, 4)}-${hex(g.Data3, 4)}-${d4.slice(0, 2).join('')}-${d4.slice(2).join('')}}`;
  return /^\{[0-]+\}$/.test(s) ? null : s;
}

/**
 * The virtual desktop this window is on, as a GUID string, or null.
 * @param {import('electron').BrowserWindow} win
 * @returns {string|null}
 */
function getSpaceForWindow(win) {
  if (!supported) return null;
  init();
  if (!api) return null;
  const hwnd = hwndOf(win);
  if (!hwnd) return null;
  try {
    const id = {};
    if (api.call('getId', hwnd, id) !== 0) return null;
    return guidToString(id);
  } catch (err) {
    console.warn('[widget] desktops: getSpaceForWindow failed:', err && err.message);
    return null;
  }
}

/**
 * Moves THIS APP'S OWN window to the given virtual desktop (a GUID string).
 * @param {import('electron').BrowserWindow} win
 * @param {string} desktopId
 */
function moveWindowToSpace(win, desktopId) {
  if (!supported || !desktopId || !/^\{[0-9A-Fa-f-]{36}\}$/.test(String(desktopId))) return;
  init();
  if (!api) return;
  const hwnd = hwndOf(win);
  if (!hwnd) return;
  try {
    const hr = api.call('move', hwnd, api.guid(String(desktopId)));
    if (hr !== 0) console.warn(`[widget] desktops: MoveWindowToDesktop ${desktopId} answered 0x${(hr >>> 0).toString(16)} (desktop gone?)`);
  } catch (err) {
    console.warn('[widget] desktops: moveWindowToSpace failed:', err && err.message);
  }
}

/**
 * Is this window on the desktop being shown right now? true / false, or null when Windows can't say.
 * What makes a page grow into its banner while it is on a desktop the user left (main.js, desiredTileState).
 * @param {import('electron').BrowserWindow} win
 * @returns {boolean|null}
 */
function isOnCurrentDesktop(win) {
  if (!supported) return null;
  init();
  if (!api) return null;
  const hwnd = hwndOf(win);
  if (!hwnd) return null;
  try {
    const on = [0];
    if (api.call('isOnCurrent', hwnd, on) !== 0) return null;
    return on[0] !== 0;
  } catch (err) {
    console.warn('[widget] desktops: isOnCurrentDesktop failed:', err && err.message);
    return null;
  }
}

// Which desktop is current is not in the documented interface: Windows says only whether a window is on it.
// Callers treat null as "unknown" (bubbles fall back to visibility; pages never grow on Windows anyway).
const getCurrentSpaceForWindow = () => null;
const getSpaceOrderForWindow = () => null;

module.exports = { supported, getSpaceForWindow, getCurrentSpaceForWindow, getSpaceOrderForWindow, moveWindowToSpace, isOnCurrentDesktop, guidToString };
