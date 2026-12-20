// Automatic updates from GitHub Releases (electron-updater). Only the installed app updates itself;
// `npm start` reports status "disabled".
const { app, Notification } = require('electron');

const CHECK_DELAY_MS = 30 * 1000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

let autoUpdater = null;
let listener = () => {};
let checkedByUser = false;
const state = { status: 'idle', version: app.getVersion(), newVersion: null, progress: 0, error: null };

function set(patch) {
  Object.assign(state, patch);
  listener({ ...state });
}

function notifyReady(version) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: 'עדכון לווידג\'ט היומן מוכן', body: `גרסה ${version} הורדה. לחץ כאן כדי להפעיל מחדש ולהתקין, או שהיא תותקן ביציאה הבאה.` });
  n.on('click', installNow);
  n.show();
}

function init(onChange) {
  if (onChange) listener = onChange;
  if (!app.isPackaged) return set({ status: 'disabled' });
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: null }));
  autoUpdater.on('update-available', (info) => set({ status: 'downloading', newVersion: info.version, progress: 0 }));
  autoUpdater.on('download-progress', (p) => set({ progress: Math.round(p.percent) }));
  autoUpdater.on('update-not-available', () => set({ status: 'upToDate' }));
  autoUpdater.on('update-downloaded', (info) => {
    set({ status: 'ready', newVersion: info.version });
    notifyReady(info.version);
  });
  // A failed background check (offline, GitHub down) is retried on the next interval; only show it when the user asked.
  autoUpdater.on('error', (e) => set({ status: checkedByUser ? 'error' : 'idle', error: e.message }));
  setTimeout(check, CHECK_DELAY_MS);
  setInterval(check, CHECK_EVERY_MS);
}

function check(byUser = false) {
  if (!autoUpdater || state.status === 'downloading' || state.status === 'ready') return;
  checkedByUser = byUser;
  autoUpdater.checkForUpdates().catch(() => { /* reported through the 'error' event */ });
}

function installNow() {
  if (autoUpdater && state.status === 'ready') autoUpdater.quitAndInstall(true, true);
}

module.exports = { init, check, installNow, getState: () => ({ ...state }) };
