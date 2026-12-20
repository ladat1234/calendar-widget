(() => {
  const api = window.widgetApi;
  const $ = (id) => document.getElementById(id);
  let s = null;
  let st = null;
  const SWATCHES = ['#0a84ff', '#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#30b0c7', '#5e5ce6', '#af52de', '#ff2d55', '#8e8e93'];

  for (const c of SWATCHES) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.style.background = c;
    b.title = c;
    b.addEventListener('click', () => api.setSettings({ accent: c }));
    $('swatches').appendChild(b);
  }

  for (const el of document.querySelectorAll('[data-key]')) {
    const live = el.type === 'range' || el.type === 'color';
    el.addEventListener(live ? 'input' : 'change', () => {
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.type === 'range' || el.dataset.type === 'number') v = Number(v);
      api.setSettings({ [el.dataset.key]: v });
    });
  }

  const setSize = (dim, value) => { if (s.bounds) api.setSettings({ bounds: { ...s.bounds, [dim]: value } }); };
  $('widthIn').addEventListener('input', (e) => setSize('width', Number(e.target.value)));
  $('heightIn').addEventListener('input', (e) => setSize('height', Number(e.target.value)));
  $('resetPosBtn').addEventListener('click', () => api.setSettings({ bounds: null }));

  $('loginBtn').addEventListener('click', async () => {
    $('accountError').textContent = '';
    $('loginBtn').disabled = true;
    const r = await api.login();
    $('loginBtn').disabled = false;
    if (!r.ok) $('accountError').textContent = 'ההתחברות נכשלה: ' + r.error;
  });
  $('logoutBtn').addEventListener('click', () => api.logout());
  $('credsBtn').addEventListener('click', async () => {
    $('accountError').textContent = '';
    const r = await api.chooseCredentials();
    if (!r.ok && r.error) $('accountError').textContent = r.error;
  });
  $('guideBtn').addEventListener('click', () => api.openSetupGuide());

  const shortcut = $('shortcutIn');
  shortcut.addEventListener('keydown', (e) => {
    e.preventDefault();
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    let key = null;
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
    else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
    else if (/^F([1-9]|1[0-2])$/.test(e.code)) key = e.code;
    if (!mods.length || !key) return;
    api.setSettings({ shortcut: [...mods, key].join('+') });
  });

  function fill() {
    document.documentElement.style.setProperty('--accent', s.accent);
    for (const el of document.querySelectorAll('[data-key]')) {
      const v = s[el.dataset.key];
      if (el.type === 'checkbox') el.checked = v;
      else el.value = String(v);
    }
    for (const o of document.querySelectorAll('[data-out]')) o.textContent = s[o.dataset.out] + (o.dataset.suffix || '');
    if (s.bounds) {
      $('widthIn').value = s.bounds.width;
      $('heightIn').value = s.bounds.height;
      $('widthOut').textContent = s.bounds.width;
      $('heightOut').textContent = s.bounds.height;
    }
    shortcut.value = s.shortcut;
    for (const b of document.querySelectorAll('.swatch')) b.classList.toggle('active', b.title === s.accent);
  }

  function fillAccount() {
    const labels = {
      needsSetup: 'חסר קובץ הרשאות של Google Cloud.',
      needsAuth: 'לא מחובר.',
      ok: 'מחובר ✓',
      offline: 'מחובר (אין חיבור לאינטרנט כרגע)',
      error: 'מחובר, אבל הייתה שגיאה: ' + (st.error || ''),
      loading: 'טוען…',
    };
    $('accountStatus').textContent = labels[st.status] || '';
    $('loginBtn').hidden = st.status !== 'needsAuth';
    $('logoutBtn').hidden = st.status === 'needsAuth' || st.status === 'needsSetup';
    $('credsBtn').hidden = st.status !== 'needsSetup';
    $('guideBtn').hidden = st.status !== 'needsSetup';
    const list = $('calendars');
    list.replaceChildren();
    if (!st.calendars.length) { list.textContent = 'אין יומנים להצגה עדיין.'; return; }
    const hidden = new Set(s.hiddenCalendars);
    for (const c of st.calendars) {
      const label = document.createElement('label');
      label.className = 'cal';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !hidden.has(c.id);
      cb.addEventListener('change', () => {
        const next = new Set(s.hiddenCalendars);
        if (cb.checked) next.delete(c.id); else next.add(c.id);
        api.setSettings({ hiddenCalendars: [...next] });
      });
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = c.color;
      label.append(cb, dot, c.name);
      list.appendChild(label);
    }
  }

  function fillUpdate(u) {
    const text = {
      disabled: 'עדכונים אוטומטיים פועלים רק בגרסה המותקנת.',
      idle: 'עדכונים נבדקים אוטומטית כל כמה שעות.',
      checking: 'בודק אם יש עדכון…',
      upToDate: 'יש לך את הגרסה האחרונה ✓',
      downloading: `מוריד את גרסה ${u.newVersion}… ${u.progress}%`,
      ready: `גרסה ${u.newVersion} מוכנה. היא תותקן ביציאה הבאה, או עכשיו בלחיצה על הכפתור.`,
      error: 'הבדיקה נכשלה: ' + (u.error || '').split('\n')[0].slice(0, 120),
    }[u.status] || '';
    $('updateStatus').textContent = `גרסה ${u.version}. ${text}`;
    $('checkUpdateBtn').hidden = u.status === 'disabled' || u.status === 'ready';
    $('checkUpdateBtn').disabled = u.status === 'checking' || u.status === 'downloading';
    $('installUpdateBtn').hidden = u.status !== 'ready';
  }
  $('checkUpdateBtn').addEventListener('click', () => api.checkUpdate());
  $('installUpdateBtn').addEventListener('click', () => api.installUpdate());
  api.onUpdate(fillUpdate);
  api.getUpdate().then(fillUpdate);

  api.onSettings((ns) => { s = ns; fill(); if (st) fillAccount(); });
  api.onState((ns) => { st = ns; if (s) fillAccount(); });
  Promise.all([api.getSettings(), api.getState()]).then(([a, b]) => { s = a; st = b; fill(); fillAccount(); });
})();
