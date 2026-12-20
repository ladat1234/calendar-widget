// Decides whether "Show desktop" (Win+D) is still on, from the windows below the widget in z-order
// (nearest first). While it is on, the desktop window (Progman) sits above every ordinary app window,
// so the first ordinary window under the widget is the desktop itself. Topmost windows (the taskbar,
// the tray overflow flyout, the Start menu) and hidden, cloaked or empty windows don't count: opening
// one of them must not end "Show desktop" for the widget.
const DESKTOP_CLASSES = ['Progman', 'WorkerW'];

function desktopStillShown(below) {
  for (const w of below) {
    if (!w.visible || w.cloaked || w.topmost || w.empty) continue;
    return DESKTOP_CLASSES.includes(w.cls);
  }
  return false;
}

module.exports = { desktopStillShown };
