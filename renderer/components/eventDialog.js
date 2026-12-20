window.EventDialog = (() => {
  let ctx = null;
  const recurrenceCache = new Map();

  const ICONS = {
    edit: '<path d="M11.3 2.7l2 2-8 8H3.3v-2z M9.8 4.2l2 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
    trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>',
    open: '<path d="M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
    close: '<path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    pin: '<path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="6.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/>',
    bell: '<path d="M4 11.5h8l-1-1.5V7a3 3 0 0 0-6 0v3zM6.8 13.3a1.3 1.3 0 0 0 2.4 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/>',
    cal: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
    text: '<path d="M3 4h10M3 7h10M3 10h10M3 13h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
    repeat: '<path d="M3 7V6a2 2 0 0 1 2-2h7l-2-2M13 9v1a2 2 0 0 1-2 2H4l2 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
    plus: '<path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  };
  const svg = (name) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 16 16');
    s.innerHTML = ICONS[name];
    return s;
  };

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
  const iconBtn = (name, title, onClick) => {
    const b = h('button', 'icon-btn');
    b.type = 'button';
    b.title = title;
    b.appendChild(svg(name));
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); });
    return b;
  };
  const field = (label, input, cls) => {
    const f = h('label', 'field' + (cls ? ' ' + cls : ''));
    f.append(h('span', null, label), input);
    return f;
  };
  const line = (icon, content) => {
    const l = h('div', 'ev-line');
    const t = h('div', 'ev-line-text');
    t.append(content);
    l.append(svg(icon), t);
    return l;
  };
  function plainText(html) {
    if (!html) return '';
    return new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n'), 'text/html').body.textContent || '';
  }
  function errorLine(parent) {
    const e = h('div', 'error');
    parent.appendChild(e);
    return (msg) => { e.textContent = msg || ''; };
  }
  function open(node) {
    window.DayPopover && DayPopover.hide();
    ctx.overlay.replaceChildren(node);
    ctx.overlay.hidden = false;
  }
  function close() {
    if (!ctx) return;
    ctx.overlay.hidden = true;
    ctx.overlay.replaceChildren();
    window.dispatchEvent(new Event('eventdialog:closed'));
  }
  const isOpen = () => !!ctx && !ctx.overlay.hidden;

  function recurrenceText(ev, c) {
    if (!ev.recurringEventId) return Promise.resolve('');
    const key = ev.calendarId + '|' + ev.recurringEventId;
    if (!recurrenceCache.has(key)) {
      recurrenceCache.set(key, c.api.getRecurrence(ev.calendarId, ev.recurringEventId)
        .then((rules) => EventPayload.describeRecurrence(rules, Dates.eventSpan(ev).startKey) || 'אירוע חוזר')
        .catch(() => 'אירוע חוזר'));
    }
    return recurrenceCache.get(key);
  }

  // A Google-style event card: actions on top, colour square and title, then the details.
  // opts: { c, onClose, onChanged } — onClose adds a close button, onChanged runs after a delete.
  function buildCard(ev, opts) {
    const c = opts.c;
    const card = h('div', 'ev-card');
    const tools = h('div', 'ev-tools');
    card.appendChild(tools);

    const head = h('div', 'ev-head');
    const sq = h('span', 'ev-sq');
    sq.style.background = ev.color;
    const titles = h('div', 'ev-titles');
    titles.appendChild(h('div', 'ev-title', ev.summary || '(ללא כותרת)'));
    titles.appendChild(h('div', 'ev-when', Dates.describeEventWhen(ev, Dates.dateKey(new Date()))));
    if (ev.recurringEventId) {
      const rec = h('div', 'ev-when', 'אירוע חוזר');
      titles.appendChild(rec);
      recurrenceText(ev, c).then((t) => { rec.textContent = t; });
    }
    head.append(sq, titles);
    card.appendChild(head);

    if (ev.location) card.appendChild(line('pin', ev.location));
    const reminders = EventPayload.reminderLines(ev.reminders, ev.defaultReminders);
    if (reminders.length) card.appendChild(line('bell', reminders.join(', ')));
    if (ev.calendarName) card.appendChild(line('cal', ev.calendarName));
    const desc = plainText(ev.description).trim();
    if (desc) {
      const d = line('text', desc);
      d.classList.add('ev-desc');
      card.appendChild(d);
    }
    const showError = errorLine(card);

    function confirmDelete() {
      tools.replaceChildren(
        h('span', 'confirm-text', ev.recurringEventId ? 'למחוק את המופע הזה?' : 'למחוק את האירוע?'),
        btn('מחק', 'danger small', async (e) => {
          e.stopPropagation();
          e.currentTarget.disabled = true;
          const r = await c.api.deleteEvent(ev.calendarId, ev.id);
          if (r.ok) opts.onChanged && opts.onChanged();
          else { showError(r.error); actions(); }
        }),
        btn('ביטול', 'secondary small', (e) => { e.stopPropagation(); actions(); }),
      );
    }
    function actions() {
      tools.replaceChildren();
      if (ev.canEdit) {
        tools.appendChild(iconBtn('edit', 'עריכה', () => showForm({ mode: 'edit', event: ev }, c)));
        tools.appendChild(iconBtn('trash', 'מחיקה', confirmDelete));
      }
      if (ev.htmlLink) tools.appendChild(iconBtn('open', 'פתח ביומן גוגל', () => c.api.openExternal(ev.htmlLink)));
      tools.appendChild(h('span', 'spacer'));
      if (opts.onClose) tools.appendChild(iconBtn('close', 'סגור', opts.onClose));
    }
    actions();
    return card;
  }

  function showDetails(ev, c) {
    ctx = c;
    const d = h('div', 'dialog');
    d.appendChild(buildCard(ev, { c, onClose: close, onChanged: close }));
    open(d);
  }

  function showForm({ mode, event, date }, c) {
    ctx = c;
    const st = ctx.getState();
    const initial = mode === 'edit' ? EventPayload.eventToForm(event, (s) => plainText(s).trim()) : EventPayload.newEventForm(date, new Date());
    let form = { ...initial };
    const d = h('div', 'dialog form');

    const top = h('div', 'form-top');
    top.append(h('h2', null, mode === 'edit' ? 'עריכת אירוע' : 'אירוע חדש'), h('span', 'spacer'), iconBtn('close', 'סגור', close));
    d.appendChild(top);

    const title = h('input', 'title-input');
    title.value = form.summary;
    title.placeholder = 'הוספת כותרת';
    d.appendChild(title);

    const mk = (type, value) => { const i = h('input'); i.type = type; i.value = value; return i; };
    const startDate = mk('date', form.startDate), startTime = mk('time', form.startTime);
    const endDate = mk('date', form.endDate), endTime = mk('time', form.endTime);
    const startRow = h('div', 'inline');
    startRow.append(field('התחלה', startDate), field('שעה', startTime, 'time-field'));
    const endRow = h('div', 'inline');
    endRow.append(field('סיום', endDate), field('שעה', endTime, 'time-field'));
    d.append(startRow, endRow);

    const allDayLabel = h('label', 'check');
    const allDay = mk('checkbox', '');
    allDay.checked = form.allDay;
    allDayLabel.append(allDay, 'כל היום');
    d.appendChild(allDayLabel);

    const syncInputs = () => {
      startDate.value = form.startDate; startTime.value = form.startTime;
      endDate.value = form.endDate; endTime.value = form.endTime;
      for (const el of d.querySelectorAll('.time-field')) el.hidden = allDay.checked;
    };
    const onStart = () => {
      if (!startDate.value || (!allDay.checked && !startTime.value)) return;
      form = EventPayload.moveStart(form, startDate.value, startTime.value || form.startTime);
      syncInputs();
      updateRepeatLabels();
    };
    startDate.addEventListener('change', onStart);
    startTime.addEventListener('change', onStart);
    endDate.addEventListener('change', () => { form.endDate = endDate.value; });
    endTime.addEventListener('change', () => { form.endTime = endTime.value; });
    allDay.addEventListener('change', () => { form.allDay = allDay.checked; syncInputs(); });

    let repeatSel = null;
    const updateRepeatLabels = () => {
      if (!repeatSel) return;
      const sd = Dates.keyToDate(form.startDate);
      const labels = {
        none: 'לא חוזר', DAILY: 'כל יום', WEEKLY: `כל שבוע ב${Dates.DAY_NAMES[sd.getDay()]}`,
        MONTHLY: `כל חודש ב-${sd.getDate()} בחודש`, YEARLY: `כל שנה ב-${sd.getDate()} ב${Dates.MONTHS[sd.getMonth()]}`,
      };
      for (const o of repeatSel.options) o.textContent = labels[o.value];
    };
    if (mode === 'create') {
      repeatSel = h('select');
      for (const v of EventPayload.REPEATS) { const o = h('option'); o.value = v; repeatSel.appendChild(o); }
      repeatSel.value = form.recurrence;
      updateRepeatLabels();
      d.appendChild(field('חזרה', repeatSel));
    } else if (event.recurringEventId) {
      d.appendChild(h('div', 'note', 'זה אירוע חוזר: השינויים יחולו רק על המופע הזה.'));
    }

    const location = mk('text', form.location);
    location.placeholder = 'הוספת מיקום';
    d.appendChild(field('מיקום', location));

    const reminderSel = h('select');
    const reminderValues = ['default', 'none', ...EventPayload.REMINDER_MINUTES.map(String)];
    if (!reminderValues.includes(form.reminder)) reminderValues.push(form.reminder);
    for (const v of reminderValues) {
      const o = h('option', null, v === 'default' ? 'ברירת המחדל של היומן' : v === 'none' ? 'ללא התראה' : EventPayload.reminderText(v));
      o.value = v;
      reminderSel.appendChild(o);
    }
    reminderSel.value = form.reminder;
    d.appendChild(field('התראה', reminderSel));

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

    const desc = h('textarea');
    desc.rows = 3;
    desc.value = form.description;
    desc.placeholder = 'הוספת תיאור';
    d.appendChild(field('תיאור', desc));

    const showError = errorLine(d);
    const row = h('div', 'row');
    const save = btn('שמירה', '', async () => {
      form = {
        ...form, summary: title.value, allDay: allDay.checked,
        startDate: startDate.value, startTime: startTime.value, endDate: endDate.value, endTime: endTime.value,
        location: location.value, description: desc.value, reminder: reminderSel.value,
        recurrence: repeatSel ? repeatSel.value : 'none',
      };
      const invalid = EventPayload.validateForm(form);
      if (invalid) return showError(invalid);
      if (calSel && !calSel.value) return showError('אין יומן שאפשר להוסיף אליו אירועים');
      save.disabled = true;
      showError('');
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const body = EventPayload.formToEventBody(form, tz, mode === 'edit' ? { forPatch: true, initial } : {});
      const r = mode === 'edit'
        ? await ctx.api.updateEvent(event.calendarId, event.id, body)
        : await ctx.api.createEvent(calSel.value, body);
      if (r.ok) close();
      else { save.disabled = false; showError(r.error); }
    });
    row.append(save, btn('ביטול', 'secondary', close));
    d.appendChild(row);
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });
    syncInputs();
    open(d);
    title.focus();
  }

  return { showDetails, showForm, close, isOpen, buildCard, svg };
})();
