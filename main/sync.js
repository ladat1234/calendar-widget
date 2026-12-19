// Temporary stub (Task 4). Replaced entirely in Task 6.
const { EventEmitter } = require('events');
const settings = require('./settings');

const emitter = new EventEmitter();
const now = new Date();
let view = { year: now.getFullYear(), month: now.getMonth() };
const base = { status: 'needsSetup', syncing: false, calendars: [], events: [], range: null, lastSync: null, error: null };

const getState = () => ({ ...base, view, hiddenCalendars: settings.get().hiddenCalendars });
const emit = () => emitter.emit('state', getState());
const notReady = async () => ({ ok: false, error: 'not implemented' });

module.exports = {
  init() {},
  getState,
  onState: (cb) => emitter.on('state', cb),
  sync: async () => emit(),
  setView(year, month) { view = { year, month }; emit(); },
  reset: emit,
  refreshView: emit,
  createEvent: notReady,
  updateEvent: notReady,
  deleteEvent: notReady,
};
