const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/eventPayload');

test('all-day body uses exclusive end date and trims the title', () => {
  assert.deepEqual(P.formToEventBody({ summary: ' Party ', allDay: true, date: '2026-12-20', startTime: '09:00', durationMin: 60 }, 'Asia/Jerusalem'), {
    summary: 'Party', start: { date: '2026-12-20' }, end: { date: '2026-12-21' },
  });
});

test('timed body crosses midnight correctly', () => {
  assert.deepEqual(P.formToEventBody({ summary: 'Meet', allDay: false, date: '2026-12-20', startTime: '23:30', durationMin: 60 }, 'Asia/Jerusalem'), {
    summary: 'Meet',
    start: { dateTime: '2026-12-20T23:30:00', timeZone: 'Asia/Jerusalem' },
    end: { dateTime: '2026-12-21T00:30:00', timeZone: 'Asia/Jerusalem' },
  });
});

test('patch bodies null out the other time representation; empty title gets a placeholder', () => {
  const a = P.formToEventBody({ summary: '', allDay: true, date: '2026-12-20', startTime: '09:00', durationMin: 60 }, 'UTC', { forPatch: true });
  assert.equal(a.summary, '(ללא כותרת)');
  assert.deepEqual(a.start, { date: '2026-12-20', dateTime: null, timeZone: null });
  const t = P.formToEventBody({ summary: 'x', allDay: false, date: '2026-12-20', startTime: '10:00', durationMin: 30 }, 'UTC', { forPatch: true });
  assert.deepEqual(t.start, { dateTime: '2026-12-20T10:00:00', timeZone: 'UTC', date: null });
});

test('eventToForm for timed and all-day events', () => {
  assert.deepEqual(P.eventToForm({ summary: 'S', start: { dateTime: '2026-12-20T10:00:00' }, end: { dateTime: '2026-12-20T11:30:00' } }),
    { summary: 'S', allDay: false, date: '2026-12-20', startTime: '10:00', durationMin: 90 });
  assert.deepEqual(P.eventToForm({ start: { date: '2026-12-24' }, end: { date: '2026-12-25' } }),
    { summary: '', allDay: true, date: '2026-12-24', startTime: '09:00', durationMin: 60 });
});

test('newEventForm picks next full hour today, 09:00 other days, capped at 23:00', () => {
  const now = new Date(2026, 11, 20, 14, 10);
  assert.equal(P.newEventForm('2026-12-20', now).startTime, '15:00');
  assert.equal(P.newEventForm('2026-12-21', now).startTime, '09:00');
  assert.equal(P.newEventForm('2026-12-20', new Date(2026, 11, 20, 23, 30)).startTime, '23:00');
  assert.deepEqual(P.newEventForm('2026-12-21', now), { summary: '', allDay: false, date: '2026-12-21', startTime: '09:00', durationMin: 60 });
});
