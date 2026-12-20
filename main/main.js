const { app, BrowserWindow, ipcMain, globalShortcut, nativeTheme, powerMonitor, shell, dialog, screen } = require('electron');
const path = require('path');
const settings = require('./settings');
const sync = require('./sync');
const calendarApi = require('./calendarApi');
const { createWidgetWindow } = require('./widgetWindow');
const { createTray } = require('./tray');
const updater = require('./updater');
const compactMode = require('./compactMode');
const { ensureVisible } = require('../lib/geometry');
const { DEFAULT_SIZE } = require('../lib/settingsSchema');

let auth = null;
try { auth = require('./auth'); } catch { /* added in Task 6 */ }
let LayerController;
try { ({ LayerController } = require('./windowLayer')); } catch { /* added in Task 5 */ }

// The settings folder keeps its original name, so renaming the app doesn't lose settings or the Google login.
app.setPath('userData', path.join(app.getPath('appData'), 'Calendar Widget'));
if (!app.requestSingleInstanceLock()) app.quit();
// Same id as build.appId, so Windows shows the update notification under this app.
app.setAppUserModelId('local.calendar-widget');

const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const PRELOAD = path.join(__dirname, '..', 'preload.js');
let widget = null;
let settingsWin = null;
let setupWin = null;
let tray = null;
let refreshTimer = null;

const makeWidget = () => createWidgetWindow(LayerController);

function broadcast(channel, payload) {
  for (const w of [widget, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

// Brings the widget in front of other windows; in desktop mode it drops back behind them on blur.
function bringWidgetForward() {
  if (!widget || widget.isDestroyed()) return;
  widget.layer.setHidden(false);
  widget.show();
  widget.moveTop();
  widget.focus();
}

// Shortcut / tray click: a widget that is covered by other windows (desktop layer) is brought
// forward first; only a widget the user is already looking at gets hidden.
function toggleWidget() {
  if (!widget || widget.isDestroyed()) return;
  const inFront = widget.isVisible() && (widget.isFocused() || settings.get().layer !== 'desktop');
  if (inFront) {
    widget.layer.setHidden(true);
    widget.hide();
  } else {
    bringWidgetForward();
  }
}

function recreateWidget() {
  const old = widget;
  widget = makeWidget();
  if (old && !old.isDestroyed()) old.destroy();
}

function childWindow(file, opts) {
  const win = new BrowserWindow({
    icon: ICON,
    autoHideMenuBar: true,
    ...opts,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, '..', 'renderer', file));
  return win;
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.focus();
  settingsWin = childWindow('settings.html', { width: 480, height: 760, title: 'הגדרות ווידג\'ט יומן' });
  settingsWin.on('closed', () => { settingsWin = null; });
}

function openSetupGuide() {
  if (setupWin && !setupWin.isDestroyed()) return setupWin.focus();
  setupWin = childWindow('setup.html', { width: 620, height: 760, title: 'חיבור ליומן גוגל — מדריך' });
  setupWin.on('closed', () => { setupWin = null; });
}

function applyShortcut(s) {
  globalShortcut.unregisterAll();
  try {
    if (!globalShortcut.register(s.shortcut, toggleWidget)) console.warn('shortcut already taken:', s.shortcut);
  } catch (e) {
    console.warn('invalid shortcut:', s.shortcut, e.message);
  }
}
function applyRefreshTimer(s) {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => sync.sync(), s.refreshMinutes * 60000);
}
function applyLogin(s) {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.startWithWindows, args: ['--startup'] });
}

function onSettingsChanged(s, prev) {
  nativeTheme.themeSource = s.theme;
  if (s.bounds === null) {
    if (widget && !widget.isDestroyed()) compactMode.markExpanded(widget);
    const nb = ensureVisible(null, screen.getAllDisplays().map((d) => d.workArea), DEFAULT_SIZE);
    if (widget && !widget.isDestroyed()) widget.setBounds(nb);
    settings.update({ bounds: nb });
    return;
  }
  broadcast('settings', s);
  if (!s.compact && prev.compact && widget && !widget.isDestroyed()) compactMode.setCollapsed(widget, false);
  if (s.blur !== prev.blur) recreateWidget();
  else if (widget && !widget.isDestroyed() && widget.compactCollapsed) {
    // The bar keeps its size; the full bounds and resizing apply the next time it opens.
    if (s.layer !== prev.layer) widget.layer.apply(s.layer);
    if (s.locked !== prev.locked) widget.setMovable(!s.locked);
  }
  else if (widget && !widget.isDestroyed()) {
    if (s.layer !== prev.layer) widget.layer.apply(s.layer);
    if (s.locked !== prev.locked) { widget.setMovable(!s.locked); widget.setResizable(!s.locked); }
    const cur = widget.getBounds();
    if (cur.width !== s.bounds.width || cur.height !== s.bounds.height) widget.setBounds({ ...cur, width: s.bounds.width, height: s.bounds.height });
  }
  if (s.shortcut !== prev.shortcut) applyShortcut(s);
  if (s.refreshMinutes !== prev.refreshMinutes) applyRefreshTimer(s);
  if (s.startWithWindows !== prev.startWithWindows) applyLogin(s);
  if (s.hiddenCalendars.join('\n') !== prev.hiddenCalendars.join('\n')) { sync.refreshView(); sync.sync(); }
  else if (s.agendaDays !== prev.agendaDays) sync.sync();
}

const result = async (fn) => {
  try { await fn(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
};

function registerIpc() {
  ipcMain.handle('state:get', () => sync.getState());
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:set', (_e, patch) => settings.update(patch));
  ipcMain.handle('view:set', (_e, { year, month }) => sync.setView(year, month));
  ipcMain.handle('sync:refresh', () => sync.sync());
  ipcMain.handle('auth:login', () => result(async () => {
    if (!auth) throw new Error('not available yet');
    await auth.login();
    await sync.sync();
  }));
  ipcMain.handle('auth:logout', () => result(async () => {
    if (auth) await auth.logout();
    sync.reset();
  }));
  ipcMain.handle('auth:chooseCredentials', async () => {
    if (!auth) return { ok: false, error: 'not available yet' };
    const r = await dialog.showOpenDialog({
      title: 'בחר את קובץ ה-JSON שהורדת מ-Google Cloud',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    return result(async () => { auth.importCredentials(r.filePaths[0]); await sync.sync(); });
  });
  ipcMain.handle('event:create', (_e, { calendarId, body }) => sync.createEvent(calendarId, body));
  ipcMain.handle('event:update', (_e, { calendarId, eventId, body }) => sync.updateEvent(calendarId, eventId, body));
  ipcMain.handle('event:recurrence', async (_e, { calendarId, eventId }) => {
    try { return (await calendarApi.getEvent(calendarId, eventId)).recurrence || []; } catch { return []; }
  });
  ipcMain.handle('event:delete', (_e, { calendarId, eventId }) => sync.deleteEvent(calendarId, eventId));
  ipcMain.handle('compact:get', (e) => !!(BrowserWindow.fromWebContents(e.sender) || {}).compactCollapsed);
  ipcMain.handle('compact:set', (e, collapsed) => compactMode.setCollapsed(BrowserWindow.fromWebContents(e.sender), collapsed));
  ipcMain.handle('shell:open', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('settings:open', () => openSettings());
  ipcMain.handle('setup:open', () => openSetupGuide());
  ipcMain.handle('update:get', () => updater.getState());
  ipcMain.handle('update:check', () => updater.check(true));
  ipcMain.handle('update:install', () => updater.installNow());
}

app.whenReady().then(() => {
  const s = settings.load();
  nativeTheme.themeSource = s.theme;
  sync.init();
  sync.onState((st) => broadcast('state', st));
  settings.onChange(onSettingsChanged);
  registerIpc();
  widget = makeWidget();
  if (!process.argv.includes('--startup')) widget.once('ready-to-show', () => setTimeout(bringWidgetForward, 150));
  tray = createTray({ iconPath: ICON, onToggle: toggleWidget, onRefresh: () => sync.sync(), onSettings: openSettings, onQuit: () => app.quit(), onInstallUpdate: () => updater.installNow() });
  updater.init((u) => {
    broadcast('update', u);
    tray.setUpdateReady(u.status === 'ready' ? u.newVersion : null);
  });
  applyShortcut(s);
  applyRefreshTimer(s);
  applyLogin(s);
  powerMonitor.on('resume', () => setTimeout(() => sync.sync(), 5000));
  sync.sync();
});

app.on('second-instance', () => {
  bringWidgetForward();
});
app.on('window-all-closed', () => { /* stay alive in the tray */ });
app.on('will-quit', () => globalShortcut.unregisterAll());
