(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Dates = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY_NAMES = ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'];
  const DAY_SHORT = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

  const pad = (n) => String(n).padStart(2, '0');
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  function keyToDate(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(key, n) {
    const d = keyToDate(key);
    return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
  }
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

  function buildMonthGrid(year, month, todayKey) {
    const first = new Date(year, month, 1);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(year, month, 1 - first.getDay() + i);
      const key = dateKey(d);
      cells.push({ key, day: d.getDate(), inMonth: d.getMonth() === first.getMonth(), isToday: key === todayKey });
    }
    return cells;
  }

  function eventSpan(ev) {
    if (ev.start && ev.start.date) {
      const endExclusive = ev.end && ev.end.date ? ev.end.date : addDays(ev.start.date, 1);
      const endKey = addDays(endExclusive, -1);
      return { allDay: true, startKey: ev.start.date, endKey: endKey < ev.start.date ? ev.start.date : endKey };
    }
    const start = new Date(ev.start.dateTime);
    const end = new Date(ev.end.dateTime);
    const startKey = dateKey(start);
    let endKey = dateKey(end);
    const atMidnight = end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0;
    if (atMidnight && endKey > startKey) endKey = addDays(endKey, -1);
    if (endKey < startKey) endKey = startKey;
    return { allDay: false, startKey, endKey, start, end };
  }

  function eventDayKeys(ev) {
    const { startKey, endKey } = eventSpan(ev);
    const keys = [];
    for (let k = startKey; k <= endKey && keys.length < 366; k = addDays(k, 1)) keys.push(k);
    return keys;
  }

  function compareEvents(a, b) {
    const sa = eventSpan(a), sb = eventSpan(b);
    if (sa.allDay !== sb.allDay) return sa.allDay ? -1 : 1;
    if (!sa.allDay) {
      const diff = sa.start - sb.start;
      if (diff) return diff;
    }
    return (a.summary || '').localeCompare(b.summary || '');
  }

  function eventsByDay(events) {
    const map = {};
    for (const ev of events) for (const k of eventDayKeys(ev)) (map[k] = map[k] || []).push(ev);
    for (const k of Object.keys(map)) map[k].sort(compareEvents);
    return map;
  }

  function buildAgenda(events, fromKey, days) {
    const byDay = eventsByDay(events);
    const groups = [];
    for (let i = 0; i < days; i++) {
      const key = addDays(fromKey, i);
      if (byDay[key]) groups.push({ key, events: byDay[key] });
    }
    return groups;
  }

  function dayLabel(key, todayKey) {
    if (key === todayKey) return 'היום';
    if (key === addDays(todayKey, 1)) return 'מחר';
    const d = keyToDate(key);
    return `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ב${MONTHS[d.getMonth()]}`;
  }

  function formatEventTime(ev, dayKey) {
    const s = eventSpan(ev);
    if (s.allDay) return 'כל היום';
    if (s.startKey === s.endKey) return `${hm(s.start)}–${hm(s.end)}`;
    if (dayKey === s.startKey) return `מ-${hm(s.start)}`;
    if (dayKey === s.endKey) return `עד ${hm(s.end)}`;
    return 'כל היום';
  }

  function describeEventWhen(ev, todayKey) {
    const s = eventSpan(ev);
    if (s.allDay) {
      if (s.startKey === s.endKey) return `${dayLabel(s.startKey, todayKey)} · כל היום`;
      return `${dayLabel(s.startKey, todayKey)} – ${dayLabel(s.endKey, todayKey)}`;
    }
    if (s.startKey === s.endKey) return `${dayLabel(s.startKey, todayKey)} · ${hm(s.start)}–${hm(s.end)}`;
    return `${dayLabel(s.startKey, todayKey)} ${hm(s.start)} – ${dayLabel(s.endKey, todayKey)} ${hm(s.end)}`;
  }

  function computeFetchRange(year, month, todayKey, agendaDays) {
    const grid = buildMonthGrid(year, month, todayKey);
    const gridStart = grid[0].key, gridEnd = grid[41].key;
    const agendaEnd = addDays(todayKey, agendaDays);
    const min = gridStart < todayKey ? gridStart : todayKey;
    const max = gridEnd > agendaEnd ? gridEnd : agendaEnd;
    return { startKey: addDays(min, -7), endKey: addDays(max, 7) };
  }

  return {
    DAY_NAMES, DAY_SHORT, MONTHS, dateKey, keyToDate, addDays, hm, buildMonthGrid, eventSpan, eventDayKeys,
    compareEvents, eventsByDay, buildAgenda, dayLabel, formatEventTime, describeEventWhen, computeFetchRange,
  };
});
