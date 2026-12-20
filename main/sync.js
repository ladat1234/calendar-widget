const { EventEmitter } = require('events');
const auth = require('./auth');
const api = require('./calendarApi');
const cache = require('./cache');
const settings = require('./settings');
const Dates = require('../lib/dates');

const emitter = new EventEmitter();
const now = new Date();
let view = { year: now.getFullYear(), month: now.getMonth() };
let state = { status: 'loading', syncing: false, calendars: [], events: [], range: null, lastSync: null, error: null };
let running = null;
let again = false;

function getState() {
  const hidden = new Set(settings.get().hiddenCalendars);
  return { ...state, events: state.events.filter((e) => !hidden.has(e.calendarId)), view, hiddenCalendars: [...hidden] };
}
const emit = () => emitter.emit('state', getState());
function set(patch) { state = { ...state, ...patch }; emit(); }

function init() {
  const c = cache.read();
  if (c) state = { ...state, calendars: c.calendars || [], events: c.events || [], range: c.range || null, lastSync: c.lastSync || null };
  if (!auth.hasCredentials()) state.status = 'needsSetup';
  else if (!auth.isLoggedIn()) state.status = 'needsAuth';
}

function neededRange() {
  return Dates.computeFetchRange(view.year, view.month, Dates.dateKey(new Date()), settings.get().agendaDays);
}
const covers = (r, need) => !!r && r.startKey <= need.startKey && r.endKey >= need.endKey;

async function doSync() {
  if (!auth.hasCredentials()) return set({ status: 'needsSetup' });
  if (!auth.isLoggedIn()) return set({ status: 'needsAuth' });
  const need = neededRange();
  set({ syncing: true });
  try {
    const calendars = await api.listCalendars();
    const hidden = new Set(settings.get().hiddenCalendars);
    const timeMin = Dates.keyToDate(need.startKey).toISOString();
    const timeMax = Dates.keyToDate(need.endKey).toISOString();
    const lists = await Promise.all(calendars.filter((c) => !hidden.has(c.id)).map(async (c) =>
      (await api.listEvents(c.id, timeMin, timeMax)).map((e) => ({ ...e, calendarId: c.id, color: c.color, calendarName: c.name, canEdit: c.canEdit, defaultReminders: c.defaultReminders }))));
    const events = lists.flat();
    const lastSync = Date.now();
    cache.write({ calendars, events, range: need, lastSync });
    set({ status: 'ok', syncing: false, calendars, events, range: need, lastSync, error: null });
  } catch (e) {
    if (e instanceof auth.AuthError) return set({ status: e.code, syncing: false });
    if (e instanceof api.ApiError) return set({ status: 'error', syncing: false, error: e.message });
    console.error('sync failed:', e);
    set({ status: 'offline', syncing: false, error: e.message });
  }
}

function sync() {
  if (running) { again = true; return running; }
  running = doSync().finally(() => {
    running = null;
    if (again) { again = false; sync(); }
  });
  return running;
}

function setView(year, month) {
  view = { year, month };
  emit();
  if (!covers(state.range, neededRange())) sync();
}

function reset() {
  cache.clear();
  set({ status: auth.hasCredentials() ? 'needsAuth' : 'needsSetup', calendars: [], events: [], range: null, lastSync: null, error: null });
}

async function mutate(fn) {
  try {
    await fn();
    return { ok: true };
  } catch (e) {
    if (e instanceof auth.AuthError) set({ status: e.code });
    return { ok: false, error: e instanceof api.ApiError || e instanceof auth.AuthError ? e.message : 'אין חיבור לאינטרנט' };
  } finally {
    sync();
  }
}

module.exports = {
  init,
  getState,
  onState: (cb) => emitter.on('state', cb),
  sync,
  setView,
  reset,
  refreshView: emit,
  createEvent: (calendarId, body) => mutate(() => api.insertEvent(calendarId, body)),
  updateEvent: (calendarId, eventId, body) => mutate(() => api.patchEvent(calendarId, eventId, body)),
  deleteEvent: (calendarId, eventId) => mutate(() => api.deleteEvent(calendarId, eventId)),
};
