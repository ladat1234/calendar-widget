const koffi = require('koffi');

let user32 = null;
function lib() {
  if (!user32) {
    const u = koffi.load('user32.dll');
    user32 = {
      SetWindowPos: u.func('bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)'),
    };
  }
  return user32;
}

const HWND_BOTTOM = 1;
const SWP_FLAGS = 0x0001 | 0x0002 | 0x0010; // NOSIZE | NOMOVE | NOACTIVATE

function hwndOf(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigInt64LE(0)) : buf.readInt32LE(0);
}

function sendToBottom(win) {
  try {
    lib().SetWindowPos(hwndOf(win), HWND_BOTTOM, 0, 0, 0, 0, SWP_FLAGS);
  } catch (e) {
    console.error('sendToBottom failed:', e.message);
  }
}

class LayerController {
  constructor(win) {
    this.win = win;
    this.mode = 'normal';
    this.userHidden = false;
    this.timer = null;
    win.on('blur', () => { if (this.mode === 'desktop') sendToBottom(win); });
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
      sendToBottom(this.win);
      this.timer = setInterval(() => this.tick(), 500);
    }
  }

  // Keeps the widget on the desktop after "Show desktop" (Win+D) hides or minimizes it.
  tick() {
    if (this.win.isDestroyed()) return this.dispose();
    if (this.userHidden || this.win.isFocused()) return;
    if (this.win.isMinimized() || !this.win.isVisible()) {
      this.win.showInactive();
      sendToBottom(this.win);
    }
  }

  setHidden(hidden) { this.userHidden = hidden; }

  dispose() { clearInterval(this.timer); this.timer = null; }
}

module.exports = { LayerController, sendToBottom };
