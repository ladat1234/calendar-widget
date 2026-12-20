const { contextBridge, ipcRenderer } = require('electron');

const subscribe = (channel) => (cb) => {
  const handler = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('widgetApi', {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: subscribe('state'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  onSettings: subscribe('settings'),
  setView: (year, month) => ipcRenderer.invoke('view:set', { year, month }),
  refresh: () => ipcRenderer.invoke('sync:refresh'),
  login: () => ipcRenderer.invoke('auth:login'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  chooseCredentials: () => ipcRenderer.invoke('auth:chooseCredentials'),
  createEvent: (calendarId, body) => ipcRenderer.invoke('event:create', { calendarId, body }),
  updateEvent: (calendarId, eventId, body) => ipcRenderer.invoke('event:update', { calendarId, eventId, body }),
  getRecurrence: (calendarId, eventId) => ipcRenderer.invoke('event:recurrence', { calendarId, eventId }),
  deleteEvent: (calendarId, eventId) => ipcRenderer.invoke('event:delete', { calendarId, eventId }),
  getCompact: () => ipcRenderer.invoke('compact:get'),
  setCompact: (collapsed) => ipcRenderer.invoke('compact:set', collapsed),
  onCompact: subscribe('compact'),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  openSettings: () => ipcRenderer.invoke('settings:open'),
  openSetupGuide: () => ipcRenderer.invoke('setup:open'),
  getUpdate: () => ipcRenderer.invoke('update:get'),
  onUpdate: subscribe('update'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
});
