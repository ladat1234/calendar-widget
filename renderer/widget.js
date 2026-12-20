(() => {
  const api = window.widgetApi;
  const $ = (id) => document.getElementById(id);
  const els = { title: $('monthTitle'), days: $('days'), weekdays: $('weekdays'), agenda: $('agenda'), status: $('status'), overlay: $('overlay') };
  const now0 = new Date();
  let view = { year: now0.getFullYear(), month: now0.getMonth() };
  let state = null;
  let settings = null;
  let selectedKey = null;
  let lastToday = Dates.dateKey(now0);
  let loginBusy = false;
  let errorText = null;
  const ctx = { api, overlay: els.overlay, getState: () => state };

  function applySettings(s) {
    settings = s;
    const r = document.documentElement.style;
    r.setProperty('--accent', s.accent);
    r.setProperty('--bg-opacity', String(s.opacity / 100));
    r.setProperty('--radius', `${s.radius}px`);
    r.setProperty('--font-scale', String(s.fontScale / 100));
    document.body.classList.toggle('blur', s.blur);
    document.body.classList.toggle('locked', s.locked);
    render();
  }

  function setView(year, month) {
    const d = new Date(year, month, 1);
    view = { year: d.getFullYear(), month: d.getMonth() };
    api.setView(view.year, view.month);
    render();
  }

  function render() {
    if (!state || !settings) return;
    const tk = Dates.dateKey(new Date());
    const name = document.createElement('span');
    name.textContent = Dates.MONTHS[view.month] + ' ';
    const year = document.createElement('span');
    year.className = 'year';
    year.textContent = view.year;
    els.title.replaceChildren(name, year);
    if (settings.hebrewDates) {
      const heb = document.createElement('div');
      heb.className = 'heb-month';
      heb.textContent = HebrewDate.hebrewMonthRange(view.year, view.month);
      els.title.appendChild(heb);
    }
    MonthGrid.render(els.days, els.weekdays, {
      year: view.year, month: view.month, todayKey: tk, selectedKey, eventsByDay: Dates.eventsByDay(state.events),
      showEvents: settings.showEventsInGrid, hebrew: settings.hebrewDates,
    }, onSelectDay);
    renderAgenda(tk);
    renderStatus();
    DayPopover.refresh();
  }

  function cta(text, buttons) {
    const box = document.createElement('div');
    box.className = 'cta';
    const p = document.createElement('p');
    p.textContent = text;
    box.appendChild(p);
    for (const [label, onClick, cls] of buttons) {
      const b = document.createElement('button');
      b.className = cls === 'link' ? 'link' : 'btn';
      b.textContent = label;
      b.addEventListener('click', onClick);
      box.appendChild(b);
    }
    els.agenda.replaceChildren(box);
  }

  function renderAgenda(tk) {
    const st = state.status;
    if (st === 'needsSetup') {
      return cta('כדי להתחיל, צריך לחבר את הווידג\'ט לחשבון גוגל.', [
        ['בחר קובץ הרשאות (JSON)', chooseCreds],
        ['איך משיגים את הקובץ?', () => api.openSetupGuide(), 'link'],
      ]);
    }
    if (st === 'needsAuth') {
      return cta(loginBusy ? 'ממתין להתחברות בדפדפן…' : 'התחבר כדי לראות את האירועים שלך.', loginBusy ? [] : [['התחבר עם גוגל', login]]);
    }
    if (st === 'loading' && !state.events.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = 'טוען…';
      return els.agenda.replaceChildren(e);
    }
    const groups = selectedKey ? Dates.buildAgenda(state.events, selectedKey, 1) : Dates.buildAgenda(state.events, tk, settings.agendaDays);
    Agenda.render(els.agenda, { groups, todayKey: tk, now: new Date(), selectedKey, hebrew: settings.hebrewDates }, (ev) => EventDialog.showDetails(ev, ctx));
  }

  function renderStatus() {
    const left = document.createElement('span');
    const time = state.lastSync ? new Date(state.lastSync).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : null;
    if (errorText) left.textContent = errorText;
    else if (state.syncing) left.textContent = 'מסנכרן…';
    else if (state.status === 'offline') left.textContent = 'לא מקוון' + (time ? ` · עודכן ${time}` : '');
    else if (state.status === 'error') left.textContent = 'שגיאה: ' + (state.error || '');
    else if (time) left.textContent = `עודכן ${time}`;
    const refresh = document.createElement('button');
    refresh.className = 'link';
    refresh.title = 'רענן';
    refresh.textContent = '↻';
    refresh.addEventListener('click', () => api.refresh());
    els.status.replaceChildren(left, refresh);
  }

  function flashError(msg) {
    errorText = msg;
    renderStatus();
    setTimeout(() => { errorText = null; if (state) renderStatus(); }, 6000);
  }
  async function chooseCreds() {
    const r = await api.chooseCredentials();
    if (!r.ok && r.error) flashError(r.error);
  }
  async function login() {
    loginBusy = true;
    render();
    const r = await api.login();
    loginBusy = false;
    if (!r.ok) flashError('ההתחברות נכשלה: ' + r.error);
    render();
  }

  function onSelectDay(key) {
    selectedKey = key === selectedKey ? null : key;
    const d = Dates.keyToDate(key);
    if (selectedKey && (d.getMonth() !== view.month || d.getFullYear() !== view.year)) return setView(d.getFullYear(), d.getMonth());
    render();
  }

  $('prevBtn').addEventListener('click', () => { selectedKey = null; setView(view.year, view.month - 1); });
  $('nextBtn').addEventListener('click', () => { selectedKey = null; setView(view.year, view.month + 1); });
  $('todayBtn').addEventListener('click', () => { const n = new Date(); selectedKey = null; setView(n.getFullYear(), n.getMonth()); });
  $('addBtn').addEventListener('click', () => {
    if (!state || state.status === 'needsSetup' || state.status === 'needsAuth') return;
    EventDialog.showForm({ mode: 'create', date: selectedKey || Dates.dateKey(new Date()) }, ctx);
  });
  $('settingsBtn').addEventListener('click', () => api.openSettings());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { DayPopover.hide(); EventDialog.close(); } });
  DayPopover.init({
    root: document.getElementById('root'), daysEl: els.days, ctx,
    getData: (key) => ({
      events: state && state.status !== 'needsSetup' && state.status !== 'needsAuth' ? Dates.eventsByDay(state.events)[key] || [] : [],
      todayKey: Dates.dateKey(new Date()), hebrew: !!(settings && settings.hebrewDates),
    }),
  });
  window.addEventListener('online', () => api.refresh());

  setInterval(() => {
    const tk = Dates.dateKey(new Date());
    if (tk !== lastToday) {
      const old = Dates.keyToDate(lastToday);
      lastToday = tk;
      if (view.year === old.getFullYear() && view.month === old.getMonth()) {
        const n = new Date();
        return setView(n.getFullYear(), n.getMonth());
      }
    }
    render();
  }, 60000);

  api.onState((s) => { state = s; render(); });
  api.onSettings(applySettings);
  Promise.all([api.getState(), api.getSettings()]).then(([s, st]) => {
    state = s;
    api.setView(view.year, view.month);
    applySettings(st);
  });
})();
