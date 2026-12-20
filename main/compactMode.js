// Compact mode: the widget rests as a thin bar and opens to its full size while the pointer is on it.
// The renderer decides when (hover in, pointer out); this module changes the window and tells it the result.
const { screen } = require('electron');
const settings = require('./settings');
const { barBounds } = require('../lib/geometry');

const BAR_HEIGHT = 40;
const MIN_FULL = { width: 260, height: 300 };

function notify(win) {
  if (!win.webContents.isDestroyed()) win.webContents.send('compact', !!win.compactCollapsed);
}

// Back to a normal window without moving it, for callers that set the bounds themselves.
function markExpanded(win) {
  if (!win.compactCollapsed) return;
  win.compactCollapsed = false;
  win.setMinimumSize(MIN_FULL.width, MIN_FULL.height);
  win.setResizable(!settings.get().locked);
  notify(win);
}

function setCollapsed(win, collapsed) {
  if (!win || win.isDestroyed()) return false;
  const s = settings.get();
  const want = !!collapsed && s.compact && !!s.bounds;
  if (want === !!win.compactCollapsed) return want;
  if (want) {
    win.compactCollapsed = true;
    win.setResizable(false);
    win.setMinimumSize(200, BAR_HEIGHT);
    win.setBounds(barBounds(s.bounds, screen.getDisplayMatching(s.bounds).workArea, BAR_HEIGHT));
    notify(win);
  } else {
    markExpanded(win);
    win.setBounds(s.bounds);
  }
  return want;
}

module.exports = { setCollapsed, markExpanded, BAR_HEIGHT };
