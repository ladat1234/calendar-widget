window.EventDialog = (() => {
  let ctx = null;
  const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 480];

  const h = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = (label, cls, onClick) => {
    const b = h('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  };
  const field = (label, input) => {
    const f = h('label', 'field');
    f.append(h('span', null, label), input);
    return f;
  };
  const durLabel = (m) => {
    if (m < 60) return `${m} דקות`;
    if (m === 60) return 'שעה';
    if (m === 120) return 'שעתיים';
    if (m % 60) return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} שעות`;
    return `${m / 60} שעות`;
  };
  function plainText(html) {
    if (!html) return '';
    return new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n'), 'text/html').body.textContent || '';
  }
  function errorLine(parent) {
    const e = h('div', 'error');
    parent.appendChild(e);
    return (msg) => { e.textContent = msg || ''; };
  }
  function open(node) {
    ctx.overlay.replaceChildren(node);
    ctx.overlay.hidden = false;
  }
  function close() {
    if (!ctx) return;
    ctx.overlay.hidden = true;
    ctx.overlay.replaceChildren();
  }

  function showDetails(ev, c) {
    ctx = c;
    const d = h('div', 'dialog');
    d.appendChild(h('h2', null, ev.summary || '(ללא כותרת)'));
    d.appendChild(h('div', 'meta', Dates.describeEventWhen(ev, Dates.dateKey(new Date()))));
    const cal = h('div', 'meta');
    const dot = h('span', 'cal-dot');
    dot.style.background = ev.color;
    cal.append(dot, ev.calendarName || '');
    d.appendChild(cal);
    if (ev.location) d.appendChild(h('div', 'meta', '📍 ' + ev.location));
    const desc = plainText(ev.description).trim();
    if (desc) d.appendChild(h('div', 'desc', desc));
    const row = h('div', 'row');
    const showError = errorLine(d);
    d.appendChild(row);

    const confirmDelete = () => {
      row.replaceChildren(
        h('span', 'confirm-text', ev.recurringEventId ? 'למחוק את המופע הזה?' : 'למחוק את האירוע?'),
        btn('מחק', 'danger', async (e) => {
          e.currentTarget.disabled = true;
          const r = await ctx.api.deleteEvent(ev.calendarId, ev.id);
          if (r.ok) close();
          else { showError(r.error); actions(); }
        }),
        btn('ביטול', 'secondary', actions),
      );
    };
    function actions() {
      row.replaceChildren();
      if (ev.canEdit) {
        row.appendChild(btn('עריכה', '', () => showForm({ mode: 'edit', event: ev }, ctx)));
        row.appendChild(btn('מחיקה', 'danger', confirmDelete));
      }
      if (ev.htmlLink) row.appendChild(btn('פתח ביומן גוגל', 'secondary', () => ctx.api.openExternal(ev.htmlLink)));
      row.appendChild(btn('סגור', 'secondary', close));
    }
    actions();
    open(d);
  }

  function showForm({ mode, event, date }, c) {
    ctx = c;
    const st = ctx.getState();
    const form = mode === 'edit' ? EventPayload.eventToForm(event) : EventPayload.newEventForm(date, new Date());
    const d = h('div', 'dialog');
    d.appendChild(h('h2', null, mode === 'edit' ? 'עריכת אירוע' : 'אירוע חדש'));

    const title = h('input');
    title.value = form.summary;
    title.placeholder = 'כותרת';
    d.appendChild(field('כותרת', title));

    const dateIn = h('input');
    dateIn.type = 'date';
    dateIn.value = form.date;
    d.appendChild(field('תאריך', dateIn));

    const allDayLabel = h('label', 'check');
    const allDay = h('input');
    allDay.type = 'checkbox';
    allDay.checked = form.allDay;
    allDayLabel.append(allDay, 'כל היום');
    d.appendChild(allDayLabel);

    const timeRow = h('div', 'inline');
    const timeIn = h('input');
    timeIn.type = 'time';
    timeIn.value = form.startTime;
    const durSel = h('select');
    const durs = DURATIONS.includes(form.durationMin) ? DURATIONS : [...DURATIONS, form.durationMin].sort((a, b) => a - b);
    for (const m of durs) {
      const o = h('option', null, durLabel(m));
      o.value = String(m);
      durSel.appendChild(o);
    }
    durSel.value = String(form.durationMin);
    timeRow.append(field('שעה', timeIn), field('משך', durSel));
    d.appendChild(timeRow);
    const syncAllDay = () => { timeRow.hidden = allDay.checked; };
    allDay.addEventListener('change', syncAllDay);
    syncAllDay();

    let calSel = null;
    if (mode === 'create') {
      const hidden = new Set(st.hiddenCalendars || []);
      let cals = st.calendars.filter((x) => x.canEdit && !hidden.has(x.id));
      if (!cals.length) cals = st.calendars.filter((x) => x.canEdit);
      calSel = h('select');
      for (const cal of cals) {
        const o = h('option', null, cal.name);
        o.value = cal.id;
        calSel.appendChild(o);
      }
      const primary = cals.find((x) => x.primary);
      if (primary) calSel.value = primary.id;
      d.appendChild(field('יומן', calSel));
    }

    const showError = errorLine(d);
    const row = h('div', 'row');
    const save = btn('שמור', '', async () => {
      if (!dateIn.value || (!allDay.checked && !timeIn.value)) return showError('נא למלא תאריך ושעה');
      if (calSel && !calSel.value) return showError('אין יומן שאפשר להוסיף אליו אירועים');
      save.disabled = true;
      showError('');
      const f = { summary: title.value, allDay: allDay.checked, date: dateIn.value, startTime: timeIn.value || '09:00', durationMin: Number(durSel.value) };
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const body = EventPayload.formToEventBody(f, tz, { forPatch: mode === 'edit' });
      const r = mode === 'edit'
        ? await ctx.api.updateEvent(event.calendarId, event.id, body)
        : await ctx.api.createEvent(calSel.value, body);
      if (r.ok) close();
      else { save.disabled = false; showError(r.error); }
    });
    row.append(save, btn('ביטול', 'secondary', close));
    d.appendChild(row);
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });
    open(d);
    title.focus();
  }

  return { showDetails, showForm, close };
})();
