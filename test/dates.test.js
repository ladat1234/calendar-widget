const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../lib/dates');

test('dateKey / keyToDate / addDays round-trip, across DST and month ends', () => {
  assert.equal(D.dateKey(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(D.dateKey(D.keyToDate('2026-12-20')), '2026-12-20');
  assert.equal(D.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(D.addDays('2026-03-27', 1), '2026-03-28');
  assert.equal(D.addDays('2026-10-24', 2), '2026-10-26');
  assert.equal(D.addDays('2026-03-01', -1), '2026-02-28');
});

test('buildMonthGrid: December 2026 starts on Tuesday', () => {
  const g = D.buildMonthGrid(2026, 11, '2026-12-20');
  assert.equal(g.length, 42);
  assert.equal(g[0].key, '2026-11-29');
  assert.equal(g[0].inMonth, false);
  assert.equal(g[2].key, '2026-12-01');
  assert.equal(g[2].inMonth, true);
  assert.equal(g[21].key, '2026-12-20');
  assert.equal(g[21].isToday, true);
  assert.equal(g.filter((c) => c.isToday).length, 1);
  assert.equal(g[41].key, '2027-01-09');
});

test('buildMonthGrid: month starting Sunday and Saturday, leap February', () => {
  assert.equal(D.buildMonthGrid(2026, 1, 'x')[0].key, '2026-02-01');
  const aug = D.buildMonthGrid(2026, 7, 'x');
  assert.equal(aug[0].key, '2026-07-26');
  assert.equal(aug[6].key, '2026-08-01');
  const feb28 = D.buildMonthGrid(2028, 1, 'x');
  assert.ok(feb28.some((c) => c.key === '2028-02-29' && c.inMonth));
});

test('eventDayKeys: all-day multi-day uses exclusive end date', () => {
  const ev = { start: { date: '2026-12-20' }, end: { date: '2026-12-23' } };
  assert.deepEqual(D.eventDayKeys(ev), ['2026-12-20', '2026-12-21', '2026-12-22']);
});

test('eventDayKeys: timed events, midnight end excluded, overnight spans two days', () => {
  const toMidnight = { start: { dateTime: '2026-12-20T22:00:00' }, end: { dateTime: '2026-12-21T00:00:00' } };
  assert.deepEqual(D.eventDayKeys(toMidnight), ['2026-12-20']);
  const overnight = { start: { dateTime: '2026-12-20T22:00:00' }, end: { dateTime: '2026-12-21T02:00:00' } };
  assert.deepEqual(D.eventDayKeys(overnight), ['2026-12-20', '2026-12-21']);
});

test('eventsByDay + buildAgenda: all-day first, then by start time; only days with events', () => {
  const a = { summary: 'B', start: { dateTime: '2026-12-20T14:00:00' }, end: { dateTime: '2026-12-20T15:00:00' } };
  const b = { summary: 'A', start: { dateTime: '2026-12-20T09:00:00' }, end: { dateTime: '2026-12-20T10:00:00' } };
  const c = { summary: 'Holiday', start: { date: '2026-12-20' }, end: { date: '2026-12-21' } };
  const d = { summary: 'Later', start: { dateTime: '2026-12-25T09:00:00' }, end: { dateTime: '2026-12-25T10:00:00' } };
  const byDay = D.eventsByDay([a, b, c, d]);
  assert.deepEqual(byDay['2026-12-20'].map((e) => e.summary), ['Holiday', 'A', 'B']);
  const agenda = D.buildAgenda([a, b, c, d], '2026-12-20', 7);
  assert.deepEqual(agenda.map((g) => g.key), ['2026-12-20', '2026-12-25']);
  assert.deepEqual(D.buildAgenda([a, b, c, d], '2026-12-20', 3).map((g) => g.key), ['2026-12-20']);
});

test('dayLabel', () => {
  assert.equal(D.dayLabel('2026-12-20', '2026-12-20'), 'היום');
  assert.equal(D.dayLabel('2026-12-21', '2026-12-20'), 'מחר');
  assert.equal(D.dayLabel('2026-12-22', '2026-12-20'), 'יום שלישי, 22 בדצמבר');
});

test('formatEventTime and describeEventWhen', () => {
  const timed = { start: { dateTime: '2026-12-20T10:00:00' }, end: { dateTime: '2026-12-20T11:30:00' } };
  const allDay = { start: { date: '2026-12-20' }, end: { date: '2026-12-21' } };
  const multi = { start: { dateTime: '2026-12-20T22:00:00' }, end: { dateTime: '2026-12-22T02:00:00' } };
  assert.equal(D.formatEventTime(timed, '2026-12-20'), '10:00–11:30');
  assert.equal(D.formatEventTime(allDay, '2026-12-20'), 'כל היום');
  assert.equal(D.formatEventTime(multi, '2026-12-20'), 'מ-22:00');
  assert.equal(D.formatEventTime(multi, '2026-12-21'), 'כל היום');
  assert.equal(D.formatEventTime(multi, '2026-12-22'), 'עד 02:00');
  assert.equal(D.describeEventWhen(timed, '2026-12-20'), 'היום · 10:00–11:30');
  assert.equal(D.describeEventWhen(allDay, '2026-12-19'), 'מחר · כל היום');
  assert.equal(D.describeEventWhen(multi, '2026-12-20'), 'היום 22:00 – יום שלישי, 22 בדצמבר 02:00');
});

test('computeFetchRange covers grid and agenda with 7-day margin', () => {
  assert.deepEqual(D.computeFetchRange(2026, 11, '2026-12-20', 7), { startKey: '2026-11-22', endKey: '2027-01-16' });
  assert.deepEqual(D.computeFetchRange(2026, 0, '2026-12-20', 30), { startKey: '2025-12-21', endKey: '2027-01-26' });
});
