const { BrowserWindow, screen, shell } = require('electron');
const path = require('path');
const settings = require('./settings');
const compactMode = require('./compactMode');
const { snapBounds, ensureVisible } = require('../lib/geometry');
const { DEFAULT_SIZE } = require('../lib/settingsSchema');

// Replaced in Task 5 by the real implementation in ./windowLayer.
class NoopLayer {
  constructor(win) { this.win = win; }
  apply(mode) { this.win.setAlwaysOnTop(mode === 'top'); }
  setHidden() {}
  dispose() {}
}

function createWidgetWindow(LayerController = NoopLayer) {
  const s = settings.get();
  const bounds = ensureVisible(s.bounds, screen.getAllDisplays().map((d) => d.workArea), DEFAULT_SIZE);
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: !s.locked,
    movable: !s.locked,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    minWidth: 260,
    minHeight: 300,
    ...(s.blur ? { backgroundMaterial: 'acrylic', backgroundColor: '#00000000' } : { transparent: true, backgroundColor: '#00000000' }),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'widget.html'));
  const layer = new LayerController(win);
  win.layer = layer;
  win.once('ready-to-show', () => {
    win.showInactive();
    layer.apply(s.layer);
  });
  win.on('moved', () => {
    if (win.compactCollapsed) return;
    let nb = win.getBounds();
    if (settings.get().snap) {
      const sb = snapBounds(nb, screen.getDisplayMatching(nb).workArea, 16);
      if (sb.x !== nb.x || sb.y !== nb.y) { win.setBounds(sb); nb = sb; }
    }
    settings.update({ bounds: nb });
  });
  win.on('resized', () => { if (!win.compactCollapsed) settings.update({ bounds: win.getBounds() }); });
  win.on('closed', () => layer.dispose());
  if (!s.bounds) settings.update({ bounds });
  // Compact mode starts as the bar, before the window is first shown.
  compactMode.setCollapsed(win, true);
  return win;
}

module.exports = { createWidgetWindow };
