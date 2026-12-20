const koffi = require('koffi');
const { desktopStillShown } = require('../lib/desktopShown');

const RECT = koffi.struct({ left: 'long', top: 'long', right: 'long', bottom: 'long' });

let user32 = null;
function lib() {
  if (!user32) {
    const u = koffi.load('user32.dll');
    user32 = {
      SetWindowPos: u.func('bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)'),
      GetForegroundWindow: u.func('intptr_t __stdcall GetForegroundWindow()'),
      GetWindow: u.func('intptr_t __stdcall GetWindow(intptr_t hWnd, uint32_t uCmd)'),
      GetClassNameW: u.func('int __stdcall GetClassNameW(intptr_t hWnd, _Out_ uint16_t *lpClassName, int nMaxCount)'),
      IsWindowVisible: u.func('bool __stdcall IsWindowVisible(intptr_t hWnd)'),
      GetWindowLongPtrW: u.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hWnd, int nIndex)'),
      GetWindowRect: u.func('__stdcall', 'GetWindowRect', 'bool', ['intptr_t', koffi.out(koffi.pointer(RECT))]),
      DwmGetWindowAttribute: koffi.load('dwmapi.dll').func('int __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32_t attr, _Out_ int *pv, uint32_t cb)'),
    };
  }
  return user32;
}

const HWND_BOTTOM = 1;
const HWND_TOPMOST = -1;
const HWND_NOTOPMOST = -2;
const GW_HWNDNEXT = 2; // the window below
const GW_HWNDPREV = 3; // the window above
const GWL_EXSTYLE = -20;
const WS_EX_TOPMOST = 0x8;
const DWMWA_CLOAKED = 14;
const SWP_FLAGS = 0x0001 | 0x0002 | 0x0010; // NOSIZE | NOMOVE | NOACTIVATE

function hwndOf(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigInt64LE(0)) : buf.readInt32LE(0);
}

function sendToBottom(win) {
  try {
    const u = lib();
    u.SetWindowPos(hwndOf(win), HWND_NOTOPMOST, 0, 0, 0, 0, SWP_FLAGS);
    u.SetWindowPos(hwndOf(win), HWND_BOTTOM, 0, 0, 0, 0, SWP_FLAGS);
  } catch (e) {
    console.error('sendToBottom failed:', e.message);
  }
}

function className(h) {
  const buf = new Uint16Array(64);
  const n = lib().GetClassNameW(h, buf, 64);
  return String.fromCharCode(...buf.subarray(0, n));
}

// Windows 11 "Show desktop" (Win+D) does not minimize windows: it raises the desktop window
// (class Progman) above every normal window, which buries a widget that sits at the bottom.
function desktopIsAbove(win) {
  const u = lib();
  for (let h = u.GetWindow(hwndOf(win), GW_HWNDPREV), i = 0; h && i < 500; h = u.GetWindow(h, GW_HWNDPREV), i++) {
    if (className(h) === 'Progman') return true;
  }
  return false;
}

function describe(h) {
  const u = lib();
  const rect = {};
  u.GetWindowRect(h, rect);
  const cloaked = [0];
  u.DwmGetWindowAttribute(h, DWMWA_CLOAKED, cloaked, 4);
  return {
    cls: className(h),
    visible: u.IsWindowVisible(h),
    cloaked: cloaked[0] !== 0,
    topmost: (Number(u.GetWindowLongPtrW(h, GWL_EXSTYLE)) & WS_EX_TOPMOST) !== 0,
    empty: rect.right <= rect.left || rect.bottom <= rect.top,
  };
}

// The windows under the widget, nearest first, until the first ordinary one decides the answer.
function* windowsBelow(win) {
  const u = lib();
  for (let h = u.GetWindow(hwndOf(win), GW_HWNDNEXT), i = 0; h && i < 500; h = u.GetWindow(h, GW_HWNDNEXT), i++) {
    yield describe(h);
  }
}

// Windows won't let a background app move a window above the foreground window (the desktop, during
// "Show desktop"), but it does allow making it topmost. sendToBottom() clears that once windows return.
function raiseAboveDesktop(win) {
  try {
    lib().SetWindowPos(hwndOf(win), HWND_TOPMOST, 0, 0, 0, 0, SWP_FLAGS);
  } catch (e) {
    console.error('raiseAboveDesktop failed:', e.message);
  }
}

class LayerController {
  constructor(win) {
    this.win = win;
    this.mode = 'normal';
    this.userHidden = false;
    this.timer = null;
    this.raisedForDesktop = false;
    win.on('blur', () => { if (this.mode === 'desktop') { this.raisedForDesktop = false; sendToBottom(win); } });
    win.on('minimize', () => {
      if (this.mode === 'desktop' && !this.userHidden) { win.restore(); sendToBottom(win); }
    });
  }

  apply(mode) {
    this.mode = mode;
    clearInterval(this.timer);
    this.timer = null;
    if (this.win.isDestroyed()) return;
    if (mode === 'top') {
      this.win.setAlwaysOnTop(true, 'floating');
      return;
    }
    this.win.setAlwaysOnTop(false);
    if (mode === 'desktop') {
      this.raisedForDesktop = false;
      sendToBottom(this.win);
      this.timer = setInterval(() => this.tick(), 250);
    }
  }

  // Keeps the widget on the desktop: visible during "Show desktop" (Win+D), back at the bottom afterwards.
  tick() {
    if (this.win.isDestroyed()) return this.dispose();
    if (this.userHidden) return;
    try {
      // Electron's isFocused() can stay true after Windows refuses to activate the window, so ask Windows.
      const fg = lib().GetForegroundWindow();
      if (fg === hwndOf(this.win)) return;
      if (this.win.isMinimized() || !this.win.isVisible()) {
        this.win.showInactive();
        sendToBottom(this.win);
      }
      if (desktopIsAbove(this.win)) {
        raiseAboveDesktop(this.win);
        this.raisedForDesktop = true;
      } else if (this.raisedForDesktop && !desktopStillShown(windowsBelow(this.win))) {
        this.raisedForDesktop = false;
        sendToBottom(this.win);
      }
    } catch (e) {
      console.error('desktop layer tick failed:', e.message);
    }
  }

  setHidden(hidden) { this.userHidden = hidden; }

  dispose() { clearInterval(this.timer); this.timer = null; }
}

module.exports = { LayerController, sendToBottom };
