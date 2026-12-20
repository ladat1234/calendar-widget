const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSettings, DEFAULTS } = require('../lib/settingsSchema');

test('empty input gives defaults', () => {
  assert.deepEqual(normalizeSettings({}), { ...DEFAULTS, hiddenCalendars: [] });
  assert.deepEqual(normalizeSettings(null), { ...DEFAULTS, hiddenCalendars: [] });
});

test('numbers are clamped and invalid values fall back', () => {
  assert.equal(normalizeSettings({ opacity: 150 }).opacity, 100);
  assert.equal(normalizeSettings({ opacity: -5 }).opacity, 0);
  assert.equal(normalizeSettings({ opacity: 'x' }).opacity, 55);
  assert.equal(normalizeSettings({ agendaDays: 99 }).agendaDays, 30);
  assert.equal(normalizeSettings({ fontScale: 10 }).fontScale, 80);
});

test('grid events and Hebrew dates are off by default and keep booleans only', () => {
  assert.equal(normalizeSettings({}).showEventsInGrid, false);
  assert.equal(normalizeSettings({}).hebrewDates, false);
  assert.equal(normalizeSettings({ showEventsInGrid: true, hebrewDates: true }).hebrewDates, true);
  assert.equal(normalizeSettings({ showEventsInGrid: 'yes' }).showEventsInGrid, false);
});

test('enums, colours, shortcut, calendars', () => {
  assert.equal(normalizeSettings({ layer: 'weird' }).layer, 'desktop');
  assert.equal(normalizeSettings({ theme: 'dark' }).theme, 'dark');
  assert.equal(normalizeSettings({ accent: 'red' }).accent, '#0a84ff');
  assert.equal(normalizeSettings({ accent: '#FF0000' }).accent, '#ff0000');
  assert.equal(normalizeSettings({ shortcut: '  ' }).shortcut, 'Ctrl+Alt+C');
  assert.deepEqual(normalizeSettings({ hiddenCalendars: ['a', 3, 'b'] }).hiddenCalendars, ['a', 'b']);
});

test('bounds validation', () => {
  assert.equal(normalizeSettings({ bounds: { x: 1, y: 2 } }).bounds, null);
  assert.deepEqual(normalizeSettings({ bounds: { x: 1.4, y: 2, width: 100, height: 900 } }).bounds, { x: 1, y: 2, width: 260, height: 900 });
});

test('compact mode is off by default and keeps booleans only', () => {
  assert.equal(normalizeSettings({}).compact, false);
  assert.equal(normalizeSettings({ compact: true }).compact, true);
  assert.equal(normalizeSettings({ compact: 1 }).compact, false);
});
