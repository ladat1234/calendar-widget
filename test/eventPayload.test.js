const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/eventPayload');

const form = (over) => ({
  summary: 'Meet', allDay: false, startDate: '2026-12-20', startTime: '10:00', endDate: '2026-12-20', endTime: '11:00',
  location: '', description: '', reminder: 'default', recurrence: 'none', ...over,
});

test('all-day body uses exclusive end date and trims the title', () => {
  assert.deepEqual(P.formToEventBody(form({ summary: ' Party ', allDay: true, endDate: '2026-12-21' }), 'Asia/Jerusalem'), {
    summary: 'Party', start: { date: '2026-12-20' }, end: { date: '2026-12-22' },
  });
});

test('timed body crosses midnight correctly', () => {
  assert.deepEqual(P.formToEventBody(form({ startTime: '23:30', endDate: '2026-12-21', endTime: '00:30' }), 'Asia/Jerusalem'), {
    summary: 'Meet',
    start: { dateTime: '2026-12-20T23:30:00', timeZone: 'Asia/Jerusalem' },
    end: { dateTime: '2026-12-21T00:30:00', timeZone: 'Asia/Jerusalem' },
  });
});

test('create body carries location, description, reminder and recurrence when set', () => {
  const b = P.formToEventBody(form({ location: ' Tel Aviv ', description: 'notes\n', reminder: '30', recurrence: 'WEEKLY' }), 'UTC');
  assert.equal(b.location, 'Tel Aviv');
  assert.equal(b.description, 'notes');
  assert.deepEqual(b.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] });
  assert.deepEqual(b.recurrence, ['RRULE:FREQ=WEEKLY']);
  assert.deepEqual(P.formToEventBody(form({ reminder: 'none' }), 'UTC').reminders, { useDefault: false, overrides: [] });
});

test('patch bodies null out the other time representation; empty title gets a placeholder', () => {
  const a = P.formToEventBody(form({ summary: '', allDay: true }), 'UTC', { forPatch: true });
  assert.equal(a.summary, '(ללא כותרת)');
  assert.deepEqual(a.start, { date: '2026-12-20', dateTime: null, timeZone: null });
  const t = P.formToEventBody(form(), 'UTC', { forPatch: true });
  assert.deepEqual(t.start, { dateTime: '2026-12-20T10:00:00', timeZone: 'UTC', date: null });
});

test('patch sends only the extra fields that changed, never recurrence', () => {
  const initial = form({ description: 'rich', reminder: '10' });
  const same = P.formToEventBody({ ...initial, recurrence: 'DAILY' }, 'UTC', { forPatch: true, initial });
  assert.equal('description' in same || 'reminders' in same || 'location' in same || 'recurrence' in same, false);
  const cleared = P.formToEventBody({ ...initial, description: '', reminder: 'default' }, 'UTC', { forPatch: true, initial });
  assert.equal(cleared.description, '');
  assert.deepEqual(cleared.reminders, { useDefault: true });
});

test('validateForm rejects an end before the start', () => {
  assert.equal(P.validateForm(form()), null);
  assert.ok(P.validateForm(form({ endTime: '09:00' })));
  assert.ok(P.validateForm(form({ allDay: true, endDate: '2026-12-19' })));
  assert.equal(P.validateForm(form({ startTime: '23:00', endDate: '2026-12-21', endTime: '01:00' })), null);
});

test('eventToForm for timed and all-day events', () => {
  assert.deepEqual(P.eventToForm({ summary: 'S', start: { dateTime: '2026-12-20T10:00:00' }, end: { dateTime: '2026-12-20T11:30:00' }, location: 'L', reminders: { useDefault: false, overrides: [{ minutes: 30 }, { minutes: 10 }] } }),
    form({ summary: 'S', endTime: '11:30', location: 'L', reminder: '10' }));
  assert.deepEqual(P.eventToForm({ start: { date: '2026-12-24' }, end: { date: '2026-12-26' }, description: '<b>x</b>' }, (s) => s.replace(/<[^>]+>/g, '')),
    form({ summary: '', allDay: true, startDate: '2026-12-24', startTime: '09:00', endDate: '2026-12-25', endTime: '10:00', description: 'x' }));
  assert.equal(P.eventToForm({ start: { dateTime: '2026-12-20T23:00:00' }, end: { dateTime: '2026-12-21T00:00:00' } }).endDate, '2026-12-21');
});

test('newEventForm picks next full hour today, 09:00 other days, one hour long', () => {
  const now = new Date(2026, 11, 20, 14, 10);
  assert.equal(P.newEventForm('2026-12-20', now).startTime, '15:00');
  assert.deepEqual(P.newEventForm('2026-12-21', now), form({ summary: '', startDate: '2026-12-21', startTime: '09:00', endDate: '2026-12-21', endTime: '10:00' }));
  const late = P.newEventForm('2026-12-20', new Date(2026, 11, 20, 23, 30));
  assert.deepEqual([late.startTime, late.endDate, late.endTime], ['23:00', '2026-12-21', '00:00']);
});

test('moveStart keeps the length of timed and all-day events', () => {
  const m = P.moveStart(form({ endTime: '11:30' }), '2026-12-22', '23:00');
  assert.deepEqual([m.startDate, m.startTime, m.endDate, m.endTime], ['2026-12-22', '23:00', '2026-12-23', '00:30']);
  const a = P.moveStart(form({ allDay: true, endDate: '2026-12-22' }), '2026-12-25', '10:00');
  assert.deepEqual([a.startDate, a.endDate], ['2026-12-25', '2026-12-27']);
});

test('reminder texts and lines', () => {
  assert.equal(P.reminderText(30), '30 דקות לפני');
  assert.equal(P.reminderText(60), 'שעה לפני');
  assert.equal(P.reminderText(1440), 'יום לפני');
  assert.equal(P.reminderText(0), 'בזמן האירוע');
  assert.deepEqual(P.reminderLines({ useDefault: true }, [{ method: 'popup', minutes: 30 }]), ['30 דקות לפני']);
  assert.deepEqual(P.reminderLines({ useDefault: false, overrides: [{ minutes: 60 }, { minutes: 10 }] }, []), ['10 דקות לפני', 'שעה לפני']);
  assert.deepEqual(P.reminderLines(null, null), []);
});

test('describeRecurrence matches Google wording', () => {
  assert.equal(P.describeRecurrence(['RRULE:FREQ=WEEKLY;UNTIL=20261221T215959Z;BYDAY=TU'], '2026-12-15'), 'שבועי ביום שלישי, עד 21 בדצמ׳ 2026');
  assert.equal(P.describeRecurrence(['RRULE:FREQ=WEEKLY'], '2026-12-15'), 'שבועי ביום שלישי');
  assert.equal(P.describeRecurrence(['RRULE:FREQ=DAILY;COUNT=5'], '2026-12-15'), 'כל יום, 5 פעמים');
  assert.equal(P.describeRecurrence(['RRULE:FREQ=MONTHLY;INTERVAL=2'], '2026-12-15'), 'כל 2 חודשים');
  assert.equal(P.describeRecurrence(['RRULE:FREQ=YEARLY'], '2026-12-15'), 'שנתי ב-15 בדצמבר');
  assert.equal(P.describeRecurrence([], '2026-12-15'), '');
});
