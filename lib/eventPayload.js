(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dates'));
  else root.EventPayload = factory(root.Dates);
})(typeof self !== 'undefined' ? self : this, function (Dates) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const localIso = (d) => `${Dates.dateKey(d)}T${Dates.hm(d)}:00`;

  function formToEventBody(form, timeZone, opts) {
    const forPatch = !!(opts && opts.forPatch);
    const summary = (form.summary || '').trim() || '(ללא כותרת)';
    if (form.allDay) {
      const start = { date: form.date };
      const end = { date: Dates.addDays(form.date, 1) };
      if (forPatch) Object.assign(start, { dateTime: null, timeZone: null }), Object.assign(end, { dateTime: null, timeZone: null });
      return { summary, start, end };
    }
    const [h, m] = form.startTime.split(':').map(Number);
    const base = Dates.keyToDate(form.date);
    const s = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m);
    const e = new Date(s.getTime() + form.durationMin * 60000);
    const start = { dateTime: localIso(s), timeZone };
    const end = { dateTime: localIso(e), timeZone };
    if (forPatch) start.date = null, end.date = null;
    return { summary, start, end };
  }

  function eventToForm(ev) {
    const span = Dates.eventSpan(ev);
    if (span.allDay) return { summary: ev.summary || '', allDay: true, date: span.startKey, startTime: '09:00', durationMin: 60 };
    return {
      summary: ev.summary || '',
      allDay: false,
      date: span.startKey,
      startTime: Dates.hm(span.start),
      durationMin: Math.max(5, Math.round((span.end - span.start) / 60000)),
    };
  }

  function newEventForm(dateKey, now) {
    const startTime = dateKey === Dates.dateKey(now) ? `${pad(Math.min(23, now.getHours() + 1))}:00` : '09:00';
    return { summary: '', allDay: false, date: dateKey, startTime, durationMin: 60 };
  }

  return { formToEventBody, eventToForm, newEventForm };
});
