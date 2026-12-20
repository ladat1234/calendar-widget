(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dates'));
  else root.EventPayload = factory(root.Dates);
})(typeof self !== 'undefined' ? self : this, function (Dates) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const localIso = (d) => `${Dates.dateKey(d)}T${Dates.hm(d)}:00`;
  const MONTHS_SHORT = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
  const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

  // Reminder choices offered in the form, in minutes before the event.
  const REMINDER_MINUTES = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080];
  const REPEATS = ['none', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

  function at(key, time) {
    const b = Dates.keyToDate(key);
    const [h, m] = time.split(':').map(Number);
    return new Date(b.getFullYear(), b.getMonth(), b.getDate(), h, m);
  }

  function validateForm(f) {
    if (!f.startDate || !f.endDate) return 'נא למלא תאריך';
    if (f.allDay) return f.endDate < f.startDate ? 'תאריך הסיום לפני תאריך ההתחלה' : null;
    if (!f.startTime || !f.endTime) return 'נא למלא שעה';
    return at(f.endDate, f.endTime) <= at(f.startDate, f.startTime) ? 'הסיום חייב להיות אחרי ההתחלה' : null;
  }

  function remindersBody(r) {
    if (r === 'default') return { useDefault: true };
    if (r === 'none') return { useDefault: false, overrides: [] };
    return { useDefault: false, overrides: [{ method: 'popup', minutes: Number(r) }] };
  }

  // opts.forPatch: an update, where the unused time representation must be cleared.
  // opts.initial: the form as it was opened; on update only fields that changed are sent, so a rich-text
  // description or extra reminders that the form can't show are left alone.
  function formToEventBody(form, timeZone, opts) {
    const forPatch = !!(opts && opts.forPatch);
    const initial = opts && opts.initial;
    const changed = (k) => !initial || String(initial[k] ?? '') !== String(form[k] ?? '');
    const summary = (form.summary || '').trim() || '(ללא כותרת)';
    let start, end;
    if (form.allDay) {
      start = { date: form.startDate };
      end = { date: Dates.addDays(form.endDate, 1) };
      if (forPatch) Object.assign(start, { dateTime: null, timeZone: null }), Object.assign(end, { dateTime: null, timeZone: null });
    } else {
      start = { dateTime: localIso(at(form.startDate, form.startTime)), timeZone };
      end = { dateTime: localIso(at(form.endDate, form.endTime)), timeZone };
      if (forPatch) start.date = null, end.date = null;
    }
    const body = { summary, start, end };
    const location = (form.location || '').trim();
    if (changed('location') && (forPatch || location)) body.location = location;
    const description = (form.description || '').trimEnd();
    if (changed('description') && (forPatch || description)) body.description = description;
    const reminder = form.reminder || 'default';
    if (changed('reminder') && (forPatch || reminder !== 'default')) body.reminders = remindersBody(reminder);
    if (!forPatch && form.recurrence && form.recurrence !== 'none') body.recurrence = [`RRULE:FREQ=${form.recurrence}`];
    return body;
  }

  function reminderOf(reminders) {
    if (!reminders || reminders.useDefault) return 'default';
    const list = reminders.overrides || [];
    return list.length ? String(Math.min(...list.map((o) => o.minutes))) : 'none';
  }

  function eventToForm(ev, toPlain) {
    const span = Dates.eventSpan(ev);
    const extra = {
      location: ev.location || '',
      description: toPlain ? toPlain(ev.description || '') : ev.description || '',
      reminder: reminderOf(ev.reminders),
      recurrence: 'none',
    };
    if (span.allDay) {
      return { summary: ev.summary || '', allDay: true, startDate: span.startKey, startTime: '09:00', endDate: span.endKey, endTime: '10:00', ...extra };
    }
    return {
      summary: ev.summary || '', allDay: false,
      startDate: span.startKey, startTime: Dates.hm(span.start),
      endDate: Dates.dateKey(span.end), endTime: Dates.hm(span.end),
      ...extra,
    };
  }

  function newEventForm(dateKey, now) {
    const startTime = dateKey === Dates.dateKey(now) ? `${pad(Math.min(23, now.getHours() + 1))}:00` : '09:00';
    const e = new Date(at(dateKey, startTime).getTime() + 3600000);
    return {
      summary: '', allDay: false, startDate: dateKey, startTime, endDate: Dates.dateKey(e), endTime: Dates.hm(e),
      location: '', description: '', reminder: 'default', recurrence: 'none',
    };
  }

  // Moving the start keeps the event's length, as in Google Calendar.
  function moveStart(form, startDate, startTime) {
    if (form.allDay) {
      const days = Math.round((Dates.keyToDate(form.endDate) - Dates.keyToDate(form.startDate)) / 86400000);
      return { ...form, startDate, startTime, endDate: Dates.addDays(startDate, Math.max(0, days)) };
    }
    const len = Math.max(0, at(form.endDate, form.endTime) - at(form.startDate, form.startTime));
    const e = new Date(at(startDate, startTime).getTime() + len);
    return { ...form, startDate, startTime, endDate: Dates.dateKey(e), endTime: Dates.hm(e) };
  }

  function reminderText(min) {
    min = Number(min);
    if (min === 0) return 'בזמן האירוע';
    if (min % 10080 === 0) return min === 10080 ? 'שבוע לפני' : `${min / 10080} שבועות לפני`;
    if (min % 1440 === 0) return min === 1440 ? 'יום לפני' : min === 2880 ? 'יומיים לפני' : `${min / 1440} ימים לפני`;
    if (min % 60 === 0) return min === 60 ? 'שעה לפני' : min === 120 ? 'שעתיים לפני' : `${min / 60} שעות לפני`;
    return `${min} דקות לפני`;
  }

  // The reminder lines an event card shows; useDefault falls back to the calendar's own defaults.
  function reminderLines(reminders, calendarDefaults) {
    const list = !reminders || reminders.useDefault ? calendarDefaults || [] : reminders.overrides || [];
    return [...new Set(list.map((o) => o.minutes))].sort((a, b) => a - b).map(reminderText);
  }

  function shortDate(key) {
    const d = Dates.keyToDate(key);
    return `${d.getDate()} ב${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }

  // A one-line Hebrew description of an RRULE, like Google's "שבועי ביום שלישי, עד 21 בדצמ׳ 2026".
  function describeRecurrence(rules, startKey) {
    const line = (rules || []).find((r) => r.startsWith('RRULE:'));
    if (!line) return '';
    const p = Object.fromEntries(line.slice(6).split(';').map((kv) => kv.split('=')));
    const n = Number(p.INTERVAL || 1);
    const start = Dates.keyToDate(startKey);
    let text;
    if (p.FREQ === 'DAILY') text = n > 1 ? `כל ${n} ימים` : 'כל יום';
    else if (p.FREQ === 'WEEKLY') {
      const days = (p.BYDAY ? p.BYDAY.split(',') : [RRULE_DAYS[start.getDay()]])
        .map((d) => RRULE_DAYS.indexOf(d.slice(-2))).filter((i) => i >= 0).sort().map((i) => Dates.DAY_NAMES[i]);
      text = (n > 1 ? `כל ${n} שבועות` : 'שבועי') + (days.length ? ` ב${days.join(', ')}` : '');
    } else if (p.FREQ === 'MONTHLY') text = n > 1 ? `כל ${n} חודשים` : `חודשי ב-${start.getDate()} בחודש`;
    else if (p.FREQ === 'YEARLY') text = n > 1 ? `כל ${n} שנים` : `שנתי ב-${start.getDate()} ב${Dates.MONTHS[start.getMonth()]}`;
    else return 'אירוע חוזר';
    if (p.UNTIL) text += `, עד ${shortDate(`${p.UNTIL.slice(0, 4)}-${p.UNTIL.slice(4, 6)}-${p.UNTIL.slice(6, 8)}`)}`;
    else if (p.COUNT) text += `, ${p.COUNT} פעמים`;
    return text;
  }

  return {
    REMINDER_MINUTES, REPEATS, validateForm, formToEventBody, eventToForm, newEventForm, moveStart,
    reminderText, reminderLines, describeRecurrence,
  };
});
