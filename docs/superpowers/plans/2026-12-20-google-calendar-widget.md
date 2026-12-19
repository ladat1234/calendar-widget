# Google Calendar Desktop Widget Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Apple-style, fully customizable Google Calendar widget for Windows 11 (month grid + agenda, add/edit/delete events).

**Architecture:** Electron app. Main process owns settings, Google OAuth, Calendar API calls, sync state, the window layer (koffi → user32) and the tray. Renderers (widget, settings, setup guide) are sandboxed and talk through a preload `contextBridge` API (`window.widgetApi`). All date logic lives in pure UMD modules under `lib/` that run both in Node tests and in the renderer via `<script>`.

**Tech Stack:** Electron (latest), koffi, plain HTML/CSS/JS, `node:test`, electron-builder (NSIS).

## Global Constraints

- Platform: Windows 11; native blur via `backgroundMaterial: 'acrylic'`.
- UI language Hebrew, `dir="rtl"`, week starts Sunday.
- Renderer: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; network/tokens only in main.
- OAuth: Desktop-app client, loopback `http://127.0.0.1:<random port>` + PKCE (S256); scopes `https://www.googleapis.com/auth/calendar.events` and `https://www.googleapis.com/auth/calendar.readonly`.
- Tokens encrypted with `safeStorage`; files in `app.getPath('userData')`: `settings.json`, `cache.json`, `credentials.json`, `token.bin`.
- Defaults: opacity 55, blur on, theme system, accent `#0a84ff`, radius 18, font 100%, layer `desktop`, agenda 7 days, refresh 5 min, shortcut `Ctrl+Alt+C`, size 340×580, snap threshold 16 px.
- Out of scope: multiple accounts, notifications, week/day views, editing whole recurring series.
- Deviation from spec (decided while planning): setup instructions are an in-app page `renderer/setup.html` instead of `SETUP.md` (a .md inside the packaged asar can't be opened by the OS).

---

### Task 1: Project scaffold + date logic

**Files:**
- Create: `package.json`, `lib/dates.js`
- Test: `test/dates.test.js`

**Interfaces:**
- Produces (`lib/dates.js`, UMD: `require('./dates')` in Node, `window.Dates` in browser):
  - `DAY_NAMES: string[7]`, `DAY_SHORT: string[7]`, `MONTHS: string[12]`
  - `dateKey(d: Date): 'YYYY-MM-DD'` (local), `keyToDate(key): Date` (local midnight), `addDays(key, n): key`, `hm(d): 'HH:MM'`
  - `buildMonthGrid(year, month0, todayKey): {key, day, inMonth, isToday}[42]`
  - `eventSpan(ev): {allDay, startKey, endKey (inclusive), start?: Date, end?: Date}`
  - `eventDayKeys(ev): key[]`, `compareEvents(a, b): number`, `eventsByDay(events): {[key]: ev[]}`
  - `buildAgenda(events, fromKey, days): {key, events}[]` (only days that have events)
  - `dayLabel(key, todayKey): string`, `formatEventTime(ev, dayKey): string`, `describeEventWhen(ev, todayKey): string`
  - `computeFetchRange(year, month0, todayKey, agendaDays): {startKey, endKey}`

- [ ] **Step 1: Create package.json and install dependencies**

```json file=package.json
{
  "name": "calendar-widget",
  "productName": "Calendar Widget",
  "version": "1.0.0",
  "description": "Google Calendar desktop widget for Windows",
  "main": "main/main.js",
  "scripts": {
    "start": "electron .",
    "test": "node --test",
    "icon": "node scripts/make-icon.js",
    "dist": "electron-builder --win nsis"
  },
  "build": {
    "appId": "local.calendar-widget",
    "productName": "Calendar Widget",
    "files": ["main/**", "renderer/**", "lib/**", "preload.js", "assets/**", "package.json"],
    "win": { "target": "nsis", "icon": "assets/icon.png" },
    "nsis": { "oneClick": false, "allowToChangeInstallationDirectory": true }
  }
}
```

Run: `npm i koffi && npm i -D electron electron-builder`
Expected: installs without errors.

- [ ] **Step 2: Write the failing tests**

```js file=test/dates.test.js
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
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL with "Cannot find module '../lib/dates'".

- [ ] **Step 4: Implement lib/dates.js**

```js file=lib/dates.js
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
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test`
Expected: all `dates` tests PASS.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json lib/dates.js test/dates.test.js
git commit -m "feat: project scaffold and date logic"
```

---

### Task 2: Settings schema + window geometry

**Files:**
- Create: `lib/settingsSchema.js`, `lib/geometry.js`
- Test: `test/settingsSchema.test.js`, `test/geometry.test.js`

**Interfaces:**
- Produces (CommonJS, main process only):
  - `settingsSchema`: `DEFAULTS`, `DEFAULT_SIZE = {width: 340, height: 580}`, `normalizeSettings(raw): Settings`
  - `Settings = {bounds: {x,y,width,height}|null, locked, snap, opacity, blur, theme: 'system'|'light'|'dark', accent, radius, fontScale, layer: 'desktop'|'normal'|'top', hiddenCalendars: string[], agendaDays, refreshMinutes, startWithWindows, shortcut}`
  - `geometry`: `snapBounds(bounds, workArea, threshold): bounds`, `ensureVisible(bounds|null, workAreas[], defaultSize): bounds`

- [ ] **Step 1: Write the failing tests**

```js file=test/settingsSchema.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSettings, DEFAULTS } = require('../lib/settingsSchema');

test('empty input gives defaults', () => {
  assert.deepEqual(normalizeSettings({}), { ...DEFAULTS, hiddenCalendars: [] });
  assert.deepEqual(normalizeSettings(null), { ...DEFAULTS, hiddenCalendars: [] });
});

test('numbers are clamped and invalid values fall back', () => {
  assert.equal(normalizeSettings({ opacity: 150 }).opacity, 100);
  assert.equal(normalizeSettings({ opacity: -5 }).opacity, 0);
  assert.equal(normalizeSettings({ opacity: 'x' }).opacity, 55);
  assert.equal(normalizeSettings({ agendaDays: 99 }).agendaDays, 30);
  assert.equal(normalizeSettings({ fontScale: 10 }).fontScale, 80);
});

test('enums, colours, shortcut, calendars', () => {
  assert.equal(normalizeSettings({ layer: 'weird' }).layer, 'desktop');
  assert.equal(normalizeSettings({ theme: 'dark' }).theme, 'dark');
  assert.equal(normalizeSettings({ accent: 'red' }).accent, '#0a84ff');
  assert.equal(normalizeSettings({ accent: '#FF0000' }).accent, '#ff0000');
  assert.equal(normalizeSettings({ shortcut: '  ' }).shortcut, 'Ctrl+Alt+C');
  assert.deepEqual(normalizeSettings({ hiddenCalendars: ['a', 3, 'b'] }).hiddenCalendars, ['a', 'b']);
});

test('bounds validation', () => {
  assert.equal(normalizeSettings({ bounds: { x: 1, y: 2 } }).bounds, null);
  assert.deepEqual(normalizeSettings({ bounds: { x: 1.4, y: 2, width: 100, height: 900 } }).bounds, { x: 1, y: 2, width: 260, height: 900 });
});
```

```js file=test/geometry.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { snapBounds, ensureVisible } = require('../lib/geometry');

const WA = { x: 0, y: 0, width: 1920, height: 1040 };
const SIZE = { width: 340, height: 580 };

test('snapBounds snaps to near edges only', () => {
  assert.deepEqual(snapBounds({ x: 10, y: 470, width: 340, height: 580 }, WA, 16), { x: 0, y: 460, width: 340, height: 580 });
  assert.deepEqual(snapBounds({ x: 1570, y: 12, width: 340, height: 580 }, WA, 16), { x: 1580, y: 0, width: 340, height: 580 });
  assert.deepEqual(snapBounds({ x: 100, y: 100, width: 340, height: 580 }, WA, 16), { x: 100, y: 100, width: 340, height: 580 });
});

test('ensureVisible keeps visible bounds, including on a second monitor', () => {
  const b = { x: 100, y: 100, width: 340, height: 580 };
  assert.deepEqual(ensureVisible(b, [WA], SIZE), b);
  const second = { x: 1920, y: 0, width: 1920, height: 1040 };
  const b2 = { x: 2500, y: 50, width: 340, height: 580 };
  assert.deepEqual(ensureVisible(b2, [WA, second], SIZE), b2);
});

test('ensureVisible moves off-screen or missing bounds to the right side of the primary work area', () => {
  assert.deepEqual(ensureVisible({ x: 5000, y: 100, width: 340, height: 580 }, [WA], SIZE), { x: 1556, y: 24, width: 340, height: 580 });
  assert.deepEqual(ensureVisible(null, [WA], SIZE), { x: 1556, y: 24, width: 340, height: 580 });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL with "Cannot find module '../lib/settingsSchema'" and '../lib/geometry'.

- [ ] **Step 3: Implement**

```js file=lib/settingsSchema.js
'use strict';
const DEFAULT_SIZE = Object.freeze({ width: 340, height: 580 });
const DEFAULTS = Object.freeze({
  bounds: null,
  locked: false,
  snap: true,
  opacity: 55,
  blur: true,
  theme: 'system',
  accent: '#0a84ff',
  radius: 18,
  fontScale: 100,
  layer: 'desktop',
  hiddenCalendars: [],
  agendaDays: 7,
  refreshMinutes: 5,
  startWithWindows: false,
  shortcut: 'Ctrl+Alt+C',
});

const clamp = (v, min, max, def) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;
const bool = (v, def) => (typeof v === 'boolean' ? v : def);
const oneOf = (v, list, def) => (list.includes(v) ? v : def);

function normBounds(b) {
  if (!b || typeof b !== 'object') return null;
  if (!['x', 'y', 'width', 'height'].every((k) => typeof b[k] === 'number' && Number.isFinite(b[k]))) return null;
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.max(260, Math.round(b.width)), height: Math.max(300, Math.round(b.height)) };
}

function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULTS;
  return {
    bounds: normBounds(r.bounds),
    locked: bool(r.locked, d.locked),
    snap: bool(r.snap, d.snap),
    opacity: clamp(r.opacity, 0, 100, d.opacity),
    blur: bool(r.blur, d.blur),
    theme: oneOf(r.theme, ['system', 'light', 'dark'], d.theme),
    accent: typeof r.accent === 'string' && /^#[0-9a-f]{6}$/i.test(r.accent) ? r.accent.toLowerCase() : d.accent,
    radius: clamp(r.radius, 0, 32, d.radius),
    fontScale: clamp(r.fontScale, 80, 140, d.fontScale),
    layer: oneOf(r.layer, ['desktop', 'normal', 'top'], d.layer),
    hiddenCalendars: Array.isArray(r.hiddenCalendars) ? r.hiddenCalendars.filter((x) => typeof x === 'string') : [],
    agendaDays: clamp(r.agendaDays, 1, 30, d.agendaDays),
    refreshMinutes: clamp(r.refreshMinutes, 1, 60, d.refreshMinutes),
    startWithWindows: bool(r.startWithWindows, d.startWithWindows),
    shortcut: typeof r.shortcut === 'string' && r.shortcut.trim() && r.shortcut.length <= 40 ? r.shortcut.trim() : d.shortcut,
  };
}

module.exports = { DEFAULTS, DEFAULT_SIZE, normalizeSettings };
```

```js file=lib/geometry.js
'use strict';

function snapBounds(b, wa, threshold) {
  let { x, y } = b;
  const { width, height } = b;
  if (Math.abs(x - wa.x) <= threshold) x = wa.x;
  else if (Math.abs(x + width - (wa.x + wa.width)) <= threshold) x = wa.x + wa.width - width;
  if (Math.abs(y - wa.y) <= threshold) y = wa.y;
  else if (Math.abs(y + height - (wa.y + wa.height)) <= threshold) y = wa.y + wa.height - height;
  return { x, y, width, height };
}

// Visible = at least 80×20 px of the top 40 px (the drag header) is inside some work area.
function ensureVisible(b, workAreas, defaultSize) {
  if (b) {
    for (const wa of workAreas) {
      const w = Math.min(b.x + b.width, wa.x + wa.width) - Math.max(b.x, wa.x);
      const h = Math.min(b.y + 40, wa.y + wa.height) - Math.max(b.y, wa.y);
      if (w >= 80 && h >= 20) return b;
    }
  }
  const wa = workAreas[0];
  const width = Math.min(b ? b.width : defaultSize.width, wa.width);
  const height = Math.min(b ? b.height : defaultSize.height, wa.height);
  return { x: wa.x + wa.width - width - 24, y: wa.y + 24, width, height };
}

module.exports = { snapBounds, ensureVisible };
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/settingsSchema.js lib/geometry.js test/settingsSchema.test.js test/geometry.test.js
git commit -m "feat: settings schema and window geometry helpers"
```

---

### Task 3: Event form ↔ API payload

**Files:**
- Create: `lib/eventPayload.js`
- Test: `test/eventPayload.test.js`

**Interfaces:**
- Consumes: `Dates.addDays`, `Dates.keyToDate`, `Dates.dateKey`, `Dates.eventSpan`, `Dates.hm`.
- Produces (UMD: Node `require('./eventPayload')`, browser `window.EventPayload`):
  - `EventForm = {summary, allDay, date: key, startTime: 'HH:MM', durationMin}`
  - `formToEventBody(form, timeZone, {forPatch?}): {summary, start, end}`
  - `eventToForm(ev): EventForm`, `newEventForm(dateKey, now: Date): EventForm`

- [ ] **Step 1: Write the failing tests**

```js file=test/eventPayload.test.js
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test`
Expected: FAIL with "Cannot find module '../lib/eventPayload'".

- [ ] **Step 3: Implement**

```js file=lib/eventPayload.js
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
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/eventPayload.js test/eventPayload.test.js
git commit -m "feat: event form to Google API payload conversion"
```

---

### Task 4: App shell — widget window, tray, shortcut, widget UI

Builds a runnable app showing the month grid with no account yet ("needsSetup" call to action). Auth/sync modules are added in Task 6; this task includes a minimal `sync.js` that only reports `needsSetup` so the UI can be built and verified. Task 6 replaces `sync.js` fully.

**Files:**
- Create: `scripts/make-icon.js`, `assets/icon.png` (generated), `main/settings.js`, `main/tray.js`, `main/widgetWindow.js`, `main/sync.js` (stub), `main/main.js`, `preload.js`, `renderer/widget.html`, `renderer/widget.css`, `renderer/widget.js`, `renderer/components/monthGrid.js`, `renderer/components/agenda.js`

**Interfaces:**
- Consumes: `normalizeSettings`, `DEFAULT_SIZE`, `ensureVisible`, `snapBounds`, `Dates.*`.
- Produces:
  - `main/settings.js`: `load(): Settings`, `get(): Settings`, `update(patch): Settings`, `onChange(cb(next, prev))`
  - `main/sync.js` interface (stub now, real in Task 6): `init()`, `getState(): State`, `onState(cb)`, `sync(): Promise`, `setView(year, month0)`, `reset()`, `refreshView()`, `createEvent(calId, body)`, `updateEvent(calId, id, body)`, `deleteEvent(calId, id)` → `{ok, error?}`
  - `State = {status: 'loading'|'ok'|'offline'|'error'|'needsAuth'|'needsSetup', syncing: bool, calendars: Calendar[], events: Event[], range, lastSync: ms|null, error: string|null, view: {year, month}, hiddenCalendars: string[]}`
  - `Calendar = {id, name, color, canEdit, primary}`; `Event` = Google event fields `{id, summary, start, end, location, description, htmlLink, recurringEventId}` + `{calendarId, color, calendarName, canEdit}`
  - `window.widgetApi` (preload): `getState, onState, getSettings, setSettings(patch), onSettings, setView(y, m), refresh, login, logout, chooseCredentials, createEvent(calId, body), updateEvent(calId, id, body), deleteEvent(calId, id), openExternal(url), openSettings, openSetupGuide`
  - `widgetWindow.createWidgetWindow(): BrowserWindow` with `win.layer` (`apply(mode)`, `setHidden(bool)`, `dispose()`); Task 4 ships a no-op layer, Task 5 replaces it.
  - Renderer globals: `MonthGrid.render(daysEl, weekdaysEl, {year, month, todayKey, selectedKey, eventsByDay}, onSelect(key))`, `Agenda.render(el, {groups, todayKey, now, selectedKey}, onEventClick(ev))`

- [ ] **Step 1: Icon generator**

```js file=scripts/make-icon.js
// Generates assets/icon.png (256×256): rounded white tile, blue header band, grid of day dots.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 256;
const BLUE = [10, 132, 255];
function inRoundRect(x, y, rx, ry, w, h, r) {
  if (x < rx || y < ry || x >= rx + w || y >= ry + h) return false;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function colorAt(x, y) {
  if (!inRoundRect(x, y, 16, 16, 224, 224, 52)) return null;
  if (y < 86) return BLUE;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    if (inRoundRect(x, y, 48 + i * 44, 112 + j * 44, 24, 24, 6)) return i === 2 && j === 1 ? BLUE : [200, 200, 206];
  }
  return [255, 255, 255];
}
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  for (let x = 0; x < S; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      const c = colorAt(x + dx, y + dy);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
    }
    const o = y * (S * 4 + 1) + 1 + x * 4;
    if (a) { raw[o] = r / a; raw[o + 1] = g / a; raw[o + 2] = b / a; }
    raw[o + 3] = Math.round((a / 4) * 255);
  }
}
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]);
const out = path.join(__dirname, '..', 'assets', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('wrote', out);
```

Run: `npm run icon`
Expected: `wrote ...assets\icon.png`; open the PNG and check it looks like a calendar tile.

- [ ] **Step 2: Main-process modules**

```js file=main/settings.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { normalizeSettings } = require('../lib/settingsSchema');

const emitter = new EventEmitter();
let current = null;
const file = () => path.join(app.getPath('userData'), 'settings.json');

function load() {
  try {
    current = normalizeSettings(JSON.parse(fs.readFileSync(file(), 'utf8')));
  } catch {
    current = normalizeSettings({});
  }
  return current;
}
const get = () => current || load();

function update(patch) {
  const prev = get();
  current = normalizeSettings({ ...prev, ...patch });
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(current, null, 2));
  emitter.emit('change', current, prev);
  return current;
}
const onChange = (cb) => emitter.on('change', cb);

module.exports = { load, get, update, onChange };
```

```js file=main/tray.js
const { Tray, Menu, nativeImage } = require('electron');

function createTray({ iconPath, onToggle, onRefresh, onSettings, onQuit }) {
  const tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
  tray.setToolTip('ווידג\'ט יומן');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'הצג / הסתר', click: onToggle },
    { label: 'רענן עכשיו', click: onRefresh },
    { label: 'הגדרות', click: onSettings },
    { type: 'separator' },
    { label: 'יציאה', click: onQuit },
  ]));
  tray.on('click', onToggle);
  return tray;
}

module.exports = { createTray };
```

```js file=main/widgetWindow.js
const { BrowserWindow, screen, shell } = require('electron');
const path = require('path');
const settings = require('./settings');
const { snapBounds, ensureVisible } = require('../lib/geometry');
const { DEFAULT_SIZE } = require('../lib/settingsSchema');

// Replaced in Task 5 by the real implementation in ./windowLayer.
class NoopLayer {
  constructor(win) { this.win = win; }
  apply(mode) { this.win.setAlwaysOnTop(mode === 'top'); }
  setHidden() {}
  dispose() {}
}

function createWidgetWindow(LayerController = NoopLayer) {
  const s = settings.get();
  const bounds = ensureVisible(s.bounds, screen.getAllDisplays().map((d) => d.workArea), DEFAULT_SIZE);
  const win = new BrowserWindow({
    ...bounds,
    frame: false,
    show: false,
    skipTaskbar: true,
    resizable: !s.locked,
    movable: !s.locked,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    minWidth: 260,
    minHeight: 300,
    ...(s.blur ? { backgroundMaterial: 'acrylic', backgroundColor: '#00000000' } : { transparent: true, backgroundColor: '#00000000' }),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'widget.html'));
  const layer = new LayerController(win);
  win.layer = layer;
  win.once('ready-to-show', () => {
    win.showInactive();
    layer.apply(s.layer);
  });
  win.on('moved', () => {
    let nb = win.getBounds();
    if (settings.get().snap) {
      const sb = snapBounds(nb, screen.getDisplayMatching(nb).workArea, 16);
      if (sb.x !== nb.x || sb.y !== nb.y) { win.setBounds(sb); nb = sb; }
    }
    settings.update({ bounds: nb });
  });
  win.on('resized', () => settings.update({ bounds: win.getBounds() }));
  win.on('closed', () => layer.dispose());
  if (!s.bounds) settings.update({ bounds });
  return win;
}

module.exports = { createWidgetWindow };
```

```js file=main/sync.js
// Temporary stub (Task 4). Replaced entirely in Task 6.
const { EventEmitter } = require('events');
const settings = require('./settings');

const emitter = new EventEmitter();
const now = new Date();
let view = { year: now.getFullYear(), month: now.getMonth() };
const base = { status: 'needsSetup', syncing: false, calendars: [], events: [], range: null, lastSync: null, error: null };

const getState = () => ({ ...base, view, hiddenCalendars: settings.get().hiddenCalendars });
const emit = () => emitter.emit('state', getState());
const notReady = async () => ({ ok: false, error: 'not implemented' });

module.exports = {
  init() {},
  getState,
  onState: (cb) => emitter.on('state', cb),
  sync: async () => emit(),
  setView(year, month) { view = { year, month }; emit(); },
  reset: emit,
  refreshView: emit,
  createEvent: notReady,
  updateEvent: notReady,
  deleteEvent: notReady,
};
```

```js file=main/main.js
const { app, BrowserWindow, ipcMain, globalShortcut, nativeTheme, powerMonitor, shell, dialog, screen } = require('electron');
const path = require('path');
const settings = require('./settings');
const sync = require('./sync');
const { createWidgetWindow } = require('./widgetWindow');
const { createTray } = require('./tray');
const { ensureVisible } = require('../lib/geometry');
const { DEFAULT_SIZE } = require('../lib/settingsSchema');

let auth = null;
try { auth = require('./auth'); } catch { /* added in Task 6 */ }
let LayerController;
try { ({ LayerController } = require('./windowLayer')); } catch { /* added in Task 5 */ }

if (!app.requestSingleInstanceLock()) app.quit();

const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const PRELOAD = path.join(__dirname, '..', 'preload.js');
let widget = null;
let settingsWin = null;
let setupWin = null;
let tray = null;
let refreshTimer = null;

const makeWidget = () => createWidgetWindow(LayerController);

function broadcast(channel, payload) {
  for (const w of [widget, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

function toggleWidget() {
  if (!widget || widget.isDestroyed()) return;
  if (widget.isVisible()) {
    widget.layer.setHidden(true);
    widget.hide();
  } else {
    widget.layer.setHidden(false);
    if (settings.get().layer === 'desktop') widget.showInactive();
    else widget.show();
    widget.layer.apply(settings.get().layer);
  }
}

function recreateWidget() {
  const old = widget;
  widget = makeWidget();
  if (old && !old.isDestroyed()) old.destroy();
}

function childWindow(file, opts) {
  const win = new BrowserWindow({
    icon: ICON,
    autoHideMenuBar: true,
    ...opts,
    webPreferences: { preload: PRELOAD, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, '..', 'renderer', file));
  return win;
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.focus();
  settingsWin = childWindow('settings.html', { width: 480, height: 760, title: 'הגדרות ווידג\'ט יומן' });
  settingsWin.on('closed', () => { settingsWin = null; });
}

function openSetupGuide() {
  if (setupWin && !setupWin.isDestroyed()) return setupWin.focus();
  setupWin = childWindow('setup.html', { width: 620, height: 760, title: 'חיבור ליומן גוגל — מדריך' });
  setupWin.on('closed', () => { setupWin = null; });
}

function applyShortcut(s) {
  globalShortcut.unregisterAll();
  try {
    if (!globalShortcut.register(s.shortcut, toggleWidget)) console.warn('shortcut already taken:', s.shortcut);
  } catch (e) {
    console.warn('invalid shortcut:', s.shortcut, e.message);
  }
}
function applyRefreshTimer(s) {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => sync.sync(), s.refreshMinutes * 60000);
}
function applyLogin(s) {
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.startWithWindows });
}

function onSettingsChanged(s, prev) {
  nativeTheme.themeSource = s.theme;
  if (s.bounds === null) {
    const nb = ensureVisible(null, screen.getAllDisplays().map((d) => d.workArea), DEFAULT_SIZE);
    if (widget && !widget.isDestroyed()) widget.setBounds(nb);
    settings.update({ bounds: nb });
    return;
  }
  broadcast('settings', s);
  if (s.blur !== prev.blur) recreateWidget();
  else if (widget && !widget.isDestroyed()) {
    if (s.layer !== prev.layer) widget.layer.apply(s.layer);
    if (s.locked !== prev.locked) { widget.setMovable(!s.locked); widget.setResizable(!s.locked); }
    const cur = widget.getBounds();
    if (cur.width !== s.bounds.width || cur.height !== s.bounds.height) widget.setBounds({ ...cur, width: s.bounds.width, height: s.bounds.height });
  }
  if (s.shortcut !== prev.shortcut) applyShortcut(s);
  if (s.refreshMinutes !== prev.refreshMinutes) applyRefreshTimer(s);
  if (s.startWithWindows !== prev.startWithWindows) applyLogin(s);
  if (s.hiddenCalendars.join('\n') !== prev.hiddenCalendars.join('\n')) { sync.refreshView(); sync.sync(); }
  else if (s.agendaDays !== prev.agendaDays) sync.sync();
}

const result = async (fn) => {
  try { await fn(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
};

function registerIpc() {
  ipcMain.handle('state:get', () => sync.getState());
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:set', (_e, patch) => settings.update(patch));
  ipcMain.handle('view:set', (_e, { year, month }) => sync.setView(year, month));
  ipcMain.handle('sync:refresh', () => sync.sync());
  ipcMain.handle('auth:login', () => result(async () => {
    if (!auth) throw new Error('not available yet');
    await auth.login();
    await sync.sync();
  }));
  ipcMain.handle('auth:logout', () => result(async () => {
    if (auth) await auth.logout();
    sync.reset();
  }));
  ipcMain.handle('auth:chooseCredentials', async () => {
    if (!auth) return { ok: false, error: 'not available yet' };
    const r = await dialog.showOpenDialog({
      title: 'בחר את קובץ ה-JSON שהורדת מ-Google Cloud',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    return result(async () => { auth.importCredentials(r.filePaths[0]); await sync.sync(); });
  });
  ipcMain.handle('event:create', (_e, { calendarId, body }) => sync.createEvent(calendarId, body));
  ipcMain.handle('event:update', (_e, { calendarId, eventId, body }) => sync.updateEvent(calendarId, eventId, body));
  ipcMain.handle('event:delete', (_e, { calendarId, eventId }) => sync.deleteEvent(calendarId, eventId));
  ipcMain.handle('shell:open', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('settings:open', () => openSettings());
  ipcMain.handle('setup:open', () => openSetupGuide());
}

app.whenReady().then(() => {
  const s = settings.load();
  nativeTheme.themeSource = s.theme;
  sync.init();
  sync.onState((st) => broadcast('state', st));
  settings.onChange(onSettingsChanged);
  registerIpc();
  widget = makeWidget();
  tray = createTray({ iconPath: ICON, onToggle: toggleWidget, onRefresh: () => sync.sync(), onSettings: openSettings, onQuit: () => app.quit() });
  applyShortcut(s);
  applyRefreshTimer(s);
  applyLogin(s);
  powerMonitor.on('resume', () => setTimeout(() => sync.sync(), 5000));
  sync.sync();
});

app.on('second-instance', () => {
  if (widget && !widget.isDestroyed()) { widget.layer.setHidden(false); widget.show(); }
});
app.on('window-all-closed', () => { /* stay alive in the tray */ });
app.on('will-quit', () => globalShortcut.unregisterAll());
```

- [ ] **Step 3: Preload bridge**

```js file=preload.js
const { contextBridge, ipcRenderer } = require('electron');

const subscribe = (channel) => (cb) => {
  const handler = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('widgetApi', {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: subscribe('state'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  onSettings: subscribe('settings'),
  setView: (year, month) => ipcRenderer.invoke('view:set', { year, month }),
  refresh: () => ipcRenderer.invoke('sync:refresh'),
  login: () => ipcRenderer.invoke('auth:login'),
  logout: () => ipcRenderer.invoke('auth:logout'),
  chooseCredentials: () => ipcRenderer.invoke('auth:chooseCredentials'),
  createEvent: (calendarId, body) => ipcRenderer.invoke('event:create', { calendarId, body }),
  updateEvent: (calendarId, eventId, body) => ipcRenderer.invoke('event:update', { calendarId, eventId, body }),
  deleteEvent: (calendarId, eventId) => ipcRenderer.invoke('event:delete', { calendarId, eventId }),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  openSettings: () => ipcRenderer.invoke('settings:open'),
  openSetupGuide: () => ipcRenderer.invoke('setup:open'),
});
```

- [ ] **Step 4: Widget renderer**

```html file=renderer/widget.html
<!doctype html>
<html lang="he" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'">
  <title>יומן</title>
  <link rel="stylesheet" href="widget.css">
</head>
<body>
  <div id="root">
    <header id="header">
      <div class="month-title" id="monthTitle"></div>
      <div class="actions">
        <button class="icon-btn" id="prevBtn" title="חודש קודם"><svg viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="icon-btn today-btn" id="todayBtn" title="היום">היום</button>
        <button class="icon-btn" id="nextBtn" title="חודש הבא"><svg viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="icon-btn" id="addBtn" title="אירוע חדש"><svg viewBox="0 0 16 16"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        <button class="icon-btn" id="settingsBtn" title="הגדרות"><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
      </div>
    </header>
    <section id="calendar">
      <div class="weekdays" id="weekdays"></div>
      <div class="days" id="days"></div>
    </section>
    <div class="divider"></div>
    <section id="agenda"></section>
    <footer id="status"></footer>
    <div id="overlay" hidden></div>
  </div>
  <script src="../lib/dates.js"></script>
  <script src="../lib/eventPayload.js"></script>
  <script src="components/monthGrid.js"></script>
  <script src="components/agenda.js"></script>
  <script src="components/eventDialog.js"></script>
  <script src="widget.js"></script>
</body>
</html>
```

```css file=renderer/widget.css
:root {
  --accent: #0a84ff; --bg-opacity: .55; --radius: 18px; --font-scale: 1;
  --fg: #1d1d1f; --fg2: rgba(29, 29, 31, .62); --fg3: rgba(29, 29, 31, .36);
  --base: 255, 255, 255; --hover: rgba(0, 0, 0, .06); --line: rgba(0, 0, 0, .09); --panel: rgba(255, 255, 255, .96);
}
@media (prefers-color-scheme: dark) {
  :root {
    --fg: #f5f5f7; --fg2: rgba(245, 245, 247, .64); --fg3: rgba(245, 245, 247, .34);
    --base: 28, 28, 30; --hover: rgba(255, 255, 255, .08); --line: rgba(255, 255, 255, .1); --panel: rgba(44, 44, 46, .97);
  }
}
* { box-sizing: border-box; margin: 0; padding: 0; }
[hidden] { display: none !important; }
html, body { height: 100%; background: transparent; overflow: hidden; }
body {
  font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
  font-size: calc(13px * var(--font-scale)); color: var(--fg); user-select: none;
}
#root {
  height: 100%; display: flex; flex-direction: column; position: relative; overflow: hidden;
  background: rgba(var(--base), var(--bg-opacity)); border-radius: var(--radius); padding: 14px 14px 8px;
}
body.blur #root { border-radius: 0; }
#header { display: flex; align-items: center; justify-content: space-between; padding: 0 2px 10px; -webkit-app-region: drag; }
body.locked #header { -webkit-app-region: no-drag; }
.month-title { font-size: 1.35em; font-weight: 700; letter-spacing: -.01em; }
.month-title .year { color: var(--fg2); font-weight: 500; }
.actions { display: flex; gap: 2px; -webkit-app-region: no-drag; }
.icon-btn {
  width: 26px; height: 26px; border: none; background: transparent; color: var(--fg2); border-radius: 8px;
  display: grid; place-items: center; cursor: pointer; font: inherit;
}
.icon-btn:hover { background: var(--hover); color: var(--fg); }
.icon-btn svg { width: 15px; height: 15px; }
.today-btn { width: auto; padding: 0 8px; font-size: .85em; font-weight: 600; }
.weekdays, .days { display: grid; grid-template-columns: repeat(7, 1fr); text-align: center; }
.weekdays div { font-size: .72em; font-weight: 600; color: var(--fg3); padding-bottom: 4px; }
.day {
  position: relative; height: calc(30px * var(--font-scale)); display: flex; align-items: center; justify-content: center;
  border-radius: 9px; cursor: pointer; font-weight: 500; font-variant-numeric: tabular-nums;
}
.day:hover { background: var(--hover); }
.day.out { color: var(--fg3); }
.day .num { width: calc(24px * var(--font-scale)); height: calc(24px * var(--font-scale)); display: grid; place-items: center; border-radius: 50%; }
.day.today .num { background: var(--accent); color: #fff; font-weight: 700; }
.day.selected:not(.today) .num { box-shadow: inset 0 0 0 1.5px var(--accent); color: var(--accent); }
.dots { position: absolute; bottom: 1px; display: flex; gap: 2px; }
.dots i { width: 4px; height: 4px; border-radius: 50%; }
.divider { height: 1px; background: var(--line); margin: 10px 2px; }
#agenda { flex: 1; overflow-y: auto; padding: 0 2px; }
#agenda::-webkit-scrollbar { width: 6px; }
#agenda::-webkit-scrollbar-thumb { background: var(--line); border-radius: 3px; }
.agenda-day { margin-bottom: 10px; }
.agenda-day h3 { font-size: .75em; font-weight: 700; color: var(--fg2); margin-bottom: 4px; }
.agenda-day h3.is-today { color: var(--accent); }
.event { display: flex; gap: 8px; align-items: stretch; padding: 5px 6px; border-radius: 8px; cursor: pointer; }
.event:hover { background: var(--hover); }
.event .bar { width: 3px; border-radius: 2px; flex-shrink: 0; }
.event .body { min-width: 0; }
.event .title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.event .time { font-size: .82em; color: var(--fg2); font-variant-numeric: tabular-nums; }
.event.past { opacity: .5; }
.empty { color: var(--fg3); text-align: center; padding: 18px 0; font-size: .9em; }
#status { font-size: .72em; color: var(--fg3); padding-top: 4px; display: flex; justify-content: space-between; align-items: center; min-height: 18px; }
#status .link { color: var(--fg3); font-size: 1.2em; }
#status .link:hover { color: var(--fg); }
.cta { display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; padding: 18px 8px; color: var(--fg2); }
.btn { border: none; background: var(--accent); color: #fff; padding: 7px 14px; border-radius: 9px; font: inherit; font-weight: 600; cursor: pointer; }
.btn:disabled { opacity: .5; cursor: default; }
.btn.secondary { background: var(--hover); color: var(--fg); }
.btn.danger { background: #ff3b30; }
.link { background: none; border: none; color: var(--accent); cursor: pointer; font: inherit; }
#overlay { position: absolute; inset: 0; background: rgba(0, 0, 0, .18); display: flex; align-items: flex-end; padding: 10px; }
.dialog { width: 100%; max-height: 100%; overflow: auto; background: var(--panel); border-radius: 14px; padding: 14px; box-shadow: 0 8px 30px rgba(0, 0, 0, .25); }
.dialog h2 { font-size: 1.1em; margin-bottom: 6px; user-select: text; }
.dialog .meta { color: var(--fg2); font-size: .88em; margin-bottom: 4px; display: flex; gap: 6px; align-items: center; }
.dialog .desc { font-size: .88em; white-space: pre-wrap; margin: 8px 0; max-height: 120px; overflow: auto; user-select: text; }
.dialog .row { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; align-items: center; }
.cal-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.confirm-text { font-size: .9em; }
.field { display: flex; flex-direction: column; gap: 3px; margin-bottom: 8px; font-size: .85em; color: var(--fg2); }
.field input, .field select {
  font: inherit; color: var(--fg); background: var(--hover); border: 1px solid var(--line); border-radius: 8px; padding: 6px 8px; outline: none;
}
.field input:focus, .field select:focus { border-color: var(--accent); }
.inline { display: flex; gap: 8px; }
.inline .field { flex: 1; }
.check { display: flex; align-items: center; gap: 6px; font-size: .85em; margin-bottom: 8px; }
.error { color: #ff453a; font-size: .85em; margin-top: 6px; }
.error:empty { display: none; }
```

```js file=renderer/components/monthGrid.js
window.MonthGrid = {
  render(daysEl, weekdaysEl, { year, month, todayKey, selectedKey, eventsByDay }, onSelect) {
    if (!weekdaysEl.childElementCount) {
      for (const d of Dates.DAY_SHORT) {
        const el = document.createElement('div');
        el.textContent = d;
        weekdaysEl.appendChild(el);
      }
    }
    let cells = Dates.buildMonthGrid(year, month, todayKey);
    while (cells.slice(-7).every((c) => !c.inMonth)) cells = cells.slice(0, -7);
    daysEl.replaceChildren(...cells.map((c) => {
      const el = document.createElement('div');
      el.className = 'day' + (c.inMonth ? '' : ' out') + (c.isToday ? ' today' : '') + (c.key === selectedKey ? ' selected' : '');
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = c.day;
      el.appendChild(num);
      const evs = eventsByDay[c.key];
      if (evs && evs.length) {
        const dots = document.createElement('span');
        dots.className = 'dots';
        for (const color of [...new Set(evs.map((e) => e.color))].slice(0, 3)) {
          const dot = document.createElement('i');
          dot.style.background = color;
          dots.appendChild(dot);
        }
        el.appendChild(dots);
      }
      el.addEventListener('click', () => onSelect(c.key));
      return el;
    }));
  },
};
```

```js file=renderer/components/agenda.js
window.Agenda = {
  render(container, { groups, todayKey, now, selectedKey }, onEventClick) {
    container.replaceChildren();
    if (!groups.length) {
      if (selectedKey) {
        const h = document.createElement('h3');
        h.textContent = Dates.dayLabel(selectedKey, todayKey);
        const sec = document.createElement('div');
        sec.className = 'agenda-day';
        sec.appendChild(h);
        container.appendChild(sec);
      }
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = selectedKey ? 'אין אירועים ביום זה' : 'אין אירועים קרובים';
      container.appendChild(empty);
      return;
    }
    for (const g of groups) {
      const sec = document.createElement('div');
      sec.className = 'agenda-day';
      const h = document.createElement('h3');
      h.textContent = Dates.dayLabel(g.key, todayKey);
      if (g.key === todayKey) h.classList.add('is-today');
      sec.appendChild(h);
      for (const ev of g.events) {
        const row = document.createElement('div');
        row.className = 'event';
        const span = Dates.eventSpan(ev);
        if (!span.allDay && span.end < now) row.classList.add('past');
        const bar = document.createElement('span');
        bar.className = 'bar';
        bar.style.background = ev.color;
        const body = document.createElement('div');
        body.className = 'body';
        const title = document.createElement('div');
        title.className = 'title';
        title.textContent = ev.summary || '(ללא כותרת)';
        const time = document.createElement('div');
        time.className = 'time';
        time.textContent = Dates.formatEventTime(ev, g.key);
        body.append(title, time);
        row.append(bar, body);
        row.addEventListener('click', () => onEventClick(ev));
        sec.appendChild(row);
      }
      container.appendChild(sec);
    }
  },
};
```

```js file=renderer/widget.js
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
    MonthGrid.render(els.days, els.weekdays, { year: view.year, month: view.month, todayKey: tk, selectedKey, eventsByDay: Dates.eventsByDay(state.events) }, onSelectDay);
    renderAgenda(tk);
    renderStatus();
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
    Agenda.render(els.agenda, { groups, todayKey: tk, now: new Date(), selectedKey }, (ev) => EventDialog.showDetails(ev, ctx));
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
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') EventDialog.close(); });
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
```

`renderer/components/eventDialog.js` is created in Task 7. Until then, create this placeholder so the page loads:

```js file=renderer/components/eventDialog.js
// Replaced in Task 7.
window.EventDialog = { showDetails() {}, showForm() {}, close() {} };
```

- [ ] **Step 5: Run the app and verify**

Run (background): `npm start`
Expected (screenshot): a frosted, rounded widget near the top-right of the screen showing "דצמבר 2026", Hebrew weekday letters, today (20) highlighted in blue, and the "בחר קובץ הרשאות (JSON)" button. Dragging by the header moves it; dropping near an edge snaps; restarting keeps the position. Tray icon is present; `Ctrl+Alt+C` hides/shows. `npm test` still passes.

- [ ] **Step 6: Commit**

```bash
git add scripts assets main preload.js renderer
git commit -m "feat: widget window, tray, shortcut and month/agenda UI"
```

---

### Task 5: Window layer (desktop / normal / top)

**Files:**
- Create: `main/windowLayer.js`

**Interfaces:**
- Consumes: Electron `BrowserWindow` (`getNativeWindowHandle`, events `blur`, `minimize`).
- Produces: `class LayerController { constructor(win); apply(mode: 'desktop'|'normal'|'top'); setHidden(bool); dispose() }`. `main.js` already picks it up via `require('./windowLayer')`.

- [ ] **Step 1: Implement**

```js file=main/windowLayer.js
const koffi = require('koffi');

let user32 = null;
function lib() {
  if (!user32) {
    const u = koffi.load('user32.dll');
    user32 = {
      SetWindowPos: u.func('bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)'),
    };
  }
  return user32;
}

const HWND_BOTTOM = 1;
const SWP_FLAGS = 0x0001 | 0x0002 | 0x0010; // NOSIZE | NOMOVE | NOACTIVATE

function hwndOf(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigInt64LE(0)) : buf.readInt32LE(0);
}

function sendToBottom(win) {
  try {
    lib().SetWindowPos(hwndOf(win), HWND_BOTTOM, 0, 0, 0, 0, SWP_FLAGS);
  } catch (e) {
    console.error('sendToBottom failed:', e.message);
  }
}

class LayerController {
  constructor(win) {
    this.win = win;
    this.mode = 'normal';
    this.userHidden = false;
    this.timer = null;
    win.on('blur', () => { if (this.mode === 'desktop') sendToBottom(win); });
    win.on('minimize', () => {
      if (this.mode === 'desktop' && !this.userHidden) { win.restore(); sendToBottom(win); }
    });
  }

  apply(mode) {
    this.mode = mode;
    clearInterval(this.timer);
    this.timer = null;
    if (this.win.isDestroyed()) return;
    if (mode === 'top') {
      this.win.setAlwaysOnTop(true, 'floating');
      return;
    }
    this.win.setAlwaysOnTop(false);
    if (mode === 'desktop') {
      sendToBottom(this.win);
      this.timer = setInterval(() => this.tick(), 500);
    }
  }

  // Keeps the widget on the desktop after "Show desktop" (Win+D) hides or minimizes it.
  tick() {
    if (this.win.isDestroyed()) return this.dispose();
    if (this.userHidden || this.win.isFocused()) return;
    if (this.win.isMinimized() || !this.win.isVisible()) {
      this.win.showInactive();
      sendToBottom(this.win);
    }
  }

  setHidden(hidden) { this.userHidden = hidden; }

  dispose() { clearInterval(this.timer); this.timer = null; }
}

module.exports = { LayerController, sendToBottom };
```

- [ ] **Step 2: Run and verify each mode**

Run (background): `npm start`. In a separate step, set `layer` in `%APPDATA%\Calendar Widget\settings.json` or (after Task 8) via the settings window. Until Task 8, verify by editing settings.json and restarting.
Expected:
- `desktop`: opening another window (e.g. Explorer) over the widget covers it; clicking the widget brings it forward; clicking elsewhere sends it back behind. After `Win+D` the widget is still visible on the desktop. If `Win+D` still hides it, record the observed behaviour and adjust `tick()` (e.g. also check `GetForegroundWindow` class `WorkerW`/`Progman`) before moving on.
- `top`: widget stays above other windows.
- `normal`: behaves like a regular window.

- [ ] **Step 3: Commit**

```bash
git add main/windowLayer.js
git commit -m "feat: desktop/normal/top window layer"
```

---

### Task 6: Google auth, Calendar API, sync and cache

**Files:**
- Create: `main/auth.js`, `main/calendarApi.js`, `main/cache.js`, `renderer/setup.html`
- Modify: `main/sync.js` (replace stub entirely)

**Interfaces:**
- Consumes: `settings.get()`, `Dates.computeFetchRange`, `Dates.keyToDate`, `Dates.dateKey`.
- Produces:
  - `auth`: `AuthError (code: 'needsSetup'|'needsAuth')`, `hasCredentials()`, `importCredentials(path)`, `isLoggedIn()`, `login(): Promise`, `logout(): Promise`, `getAccessToken(force?): Promise<string>`
  - `calendarApi`: `ApiError (status)`, `listCalendars(): Calendar[]`, `listEvents(calId, timeMin, timeMax): Event[]`, `insertEvent(calId, body)`, `patchEvent(calId, id, body)`, `deleteEvent(calId, id)`
  - `cache`: `read(): object|null`, `write(obj)`, `clear()`
  - `sync`: same interface as the Task 4 stub (see Task 4).

- [ ] **Step 1: Implement auth, API and cache**

```js file=main/auth.js
const { app, shell, safeStorage } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCOPES = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.readonly'];
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

class AuthError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

const userFile = (name) => path.join(app.getPath('userData'), name);
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function parseClient(json) {
  const c = json && (json.installed || json.web);
  return c && c.client_id && c.client_secret ? c : null;
}
function readCredentials() {
  try { return parseClient(JSON.parse(fs.readFileSync(userFile('credentials.json'), 'utf8'))); } catch { return null; }
}
const hasCredentials = () => !!readCredentials();
function importCredentials(srcPath) {
  let json;
  try { json = JSON.parse(fs.readFileSync(srcPath, 'utf8')); } catch { throw new Error('לא הצלחתי לקרוא את הקובץ כ-JSON'); }
  if (!parseClient(json)) throw new Error('זה לא קובץ OAuth client של גוגל (צריך סוג "Desktop app")');
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(userFile('credentials.json'), JSON.stringify(json));
}

let token;
function loadToken() {
  if (token !== undefined) return token;
  try { token = JSON.parse(safeStorage.decryptString(fs.readFileSync(userFile('token.bin')))); } catch { token = null; }
  return token;
}
function saveToken(t) {
  token = t;
  fs.writeFileSync(userFile('token.bin'), safeStorage.encryptString(JSON.stringify(t)));
}
function clearToken() {
  token = null;
  try { fs.unlinkSync(userFile('token.bin')); } catch { /* already gone */ }
}
const isLoggedIn = () => !!(loadToken() && loadToken().refresh_token);

async function postToken(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error_description || data.error || `token HTTP ${res.status}`);
    err.oauthError = data.error;
    throw err;
  }
  return data;
}

const resultPage = (ok) => `<!doctype html><html dir="rtl" lang="he"><meta charset="utf-8"><body style="font-family:Segoe UI,sans-serif;text-align:center;padding:60px">
<h2>${ok ? 'ההתחברות הצליחה ✓' : 'ההתחברות נכשלה'}</h2><p>אפשר לסגור את החלון ולחזור לווידג'ט.</p></body></html>`;

function login() {
  const creds = readCredentials();
  if (!creds) return Promise.reject(new AuthError('חסר קובץ הרשאות', 'needsSetup'));
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  return new Promise((resolve, reject) => {
    let redirectUri;
    let timer;
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/') { res.writeHead(404); res.end(); return; }
      const code = url.searchParams.get('code');
      const ok = !!code && url.searchParams.get('state') === state;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(resultPage(ok));
      clearTimeout(timer);
      server.close();
      if (!ok) return reject(new Error(url.searchParams.get('error') || 'state mismatch'));
      try {
        const t = await postToken({
          code, client_id: creds.client_id, client_secret: creds.client_secret,
          code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri,
        });
        saveToken({ access_token: t.access_token, refresh_token: t.refresh_token, expiry: Date.now() + t.expires_in * 1000 });
        resolve();
      } catch (e) { reject(e); }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${server.address().port}`;
      const params = new URLSearchParams({
        client_id: creds.client_id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
        code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent',
      });
      shell.openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
      timer = setTimeout(() => { server.close(); reject(new Error('תם הזמן להתחברות')); }, 5 * 60 * 1000);
    });
  });
}

async function getAccessToken(force = false) {
  const creds = readCredentials();
  if (!creds) throw new AuthError('חסר קובץ הרשאות', 'needsSetup');
  const t = loadToken();
  if (!t || !t.refresh_token) throw new AuthError('לא מחובר', 'needsAuth');
  if (!force && t.access_token && t.expiry - 60000 > Date.now()) return t.access_token;
  try {
    const r = await postToken({ client_id: creds.client_id, client_secret: creds.client_secret, refresh_token: t.refresh_token, grant_type: 'refresh_token' });
    saveToken({ ...t, access_token: r.access_token, expiry: Date.now() + r.expires_in * 1000 });
    return r.access_token;
  } catch (e) {
    if (['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(e.oauthError)) {
      clearToken();
      throw new AuthError('ההתחברות פגה, צריך להתחבר מחדש', 'needsAuth');
    }
    throw e;
  }
}

async function logout() {
  const t = loadToken();
  clearToken();
  if (t && t.refresh_token) {
    fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: t.refresh_token }),
    }).catch(() => {});
  }
}

module.exports = { AuthError, hasCredentials, importCredentials, isLoggedIn, login, logout, getAccessToken };
```

```js file=main/calendarApi.js
const { getAccessToken } = require('./auth');

const BASE = 'https://www.googleapis.com/calendar/v3';

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function request(pathname, { method = 'GET', query, body } = {}, retried = false) {
  const token = await getAccessToken(retried);
  const url = new URL(BASE + pathname);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried) return request(pathname, { method, query, body }, true);
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, (data && data.error && data.error.message) || `HTTP ${res.status}`);
  return data;
}

async function paged(pathname, query) {
  const items = [];
  let pageToken;
  do {
    const data = await request(pathname, { query: { ...query, ...(pageToken ? { pageToken } : {}) } });
    items.push(...(data.items || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return items;
}

async function listCalendars() {
  const items = await paged('/users/me/calendarList', {});
  return items.map((c) => ({
    id: c.id,
    name: c.summaryOverride || c.summary,
    color: c.backgroundColor || '#4285f4',
    canEdit: c.accessRole === 'owner' || c.accessRole === 'writer',
    primary: !!c.primary,
  }));
}

async function listEvents(calendarId, timeMin, timeMax) {
  const items = await paged(`/calendars/${encodeURIComponent(calendarId)}/events`, {
    timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '2500',
  });
  return items
    .filter((e) => e.status !== 'cancelled' && e.start && e.end)
    .map((e) => ({
      id: e.id, summary: e.summary || '', start: e.start, end: e.end, location: e.location || '',
      description: e.description || '', htmlLink: e.htmlLink || '', recurringEventId: e.recurringEventId || null,
    }));
}

const calPath = (calendarId) => `/calendars/${encodeURIComponent(calendarId)}/events`;
const insertEvent = (calendarId, body) => request(calPath(calendarId), { method: 'POST', body });
const patchEvent = (calendarId, eventId, body) => request(`${calPath(calendarId)}/${encodeURIComponent(eventId)}`, { method: 'PATCH', body });
const deleteEvent = (calendarId, eventId) => request(`${calPath(calendarId)}/${encodeURIComponent(eventId)}`, { method: 'DELETE' });

module.exports = { ApiError, listCalendars, listEvents, insertEvent, patchEvent, deleteEvent };
```

```js file=main/cache.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const file = () => path.join(app.getPath('userData'), 'cache.json');

function read() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return null; }
}
function write(data) {
  try { fs.writeFileSync(file(), JSON.stringify(data)); } catch (e) { console.error('cache write failed:', e.message); }
}
function clear() {
  try { fs.unlinkSync(file()); } catch { /* nothing cached */ }
}

module.exports = { read, write, clear };
```

- [ ] **Step 2: Replace main/sync.js**

```js file=main/sync.js
const { EventEmitter } = require('events');
const auth = require('./auth');
const api = require('./calendarApi');
const cache = require('./cache');
const settings = require('./settings');
const Dates = require('../lib/dates');

const emitter = new EventEmitter();
const now = new Date();
let view = { year: now.getFullYear(), month: now.getMonth() };
let state = { status: 'loading', syncing: false, calendars: [], events: [], range: null, lastSync: null, error: null };
let running = null;
let again = false;

function getState() {
  const hidden = new Set(settings.get().hiddenCalendars);
  return { ...state, events: state.events.filter((e) => !hidden.has(e.calendarId)), view, hiddenCalendars: [...hidden] };
}
const emit = () => emitter.emit('state', getState());
function set(patch) { state = { ...state, ...patch }; emit(); }

function init() {
  const c = cache.read();
  if (c) state = { ...state, calendars: c.calendars || [], events: c.events || [], range: c.range || null, lastSync: c.lastSync || null };
  if (!auth.hasCredentials()) state.status = 'needsSetup';
  else if (!auth.isLoggedIn()) state.status = 'needsAuth';
}

function neededRange() {
  return Dates.computeFetchRange(view.year, view.month, Dates.dateKey(new Date()), settings.get().agendaDays);
}
const covers = (r, need) => !!r && r.startKey <= need.startKey && r.endKey >= need.endKey;

async function doSync() {
  if (!auth.hasCredentials()) return set({ status: 'needsSetup' });
  if (!auth.isLoggedIn()) return set({ status: 'needsAuth' });
  const need = neededRange();
  set({ syncing: true });
  try {
    const calendars = await api.listCalendars();
    const hidden = new Set(settings.get().hiddenCalendars);
    const timeMin = Dates.keyToDate(need.startKey).toISOString();
    const timeMax = Dates.keyToDate(need.endKey).toISOString();
    const lists = await Promise.all(calendars.filter((c) => !hidden.has(c.id)).map(async (c) =>
      (await api.listEvents(c.id, timeMin, timeMax)).map((e) => ({ ...e, calendarId: c.id, color: c.color, calendarName: c.name, canEdit: c.canEdit }))));
    const events = lists.flat();
    const lastSync = Date.now();
    cache.write({ calendars, events, range: need, lastSync });
    set({ status: 'ok', syncing: false, calendars, events, range: need, lastSync, error: null });
  } catch (e) {
    if (e instanceof auth.AuthError) return set({ status: e.code, syncing: false });
    if (e instanceof api.ApiError) return set({ status: 'error', syncing: false, error: e.message });
    console.error('sync failed:', e);
    set({ status: 'offline', syncing: false, error: e.message });
  }
}

function sync() {
  if (running) { again = true; return running; }
  running = doSync().finally(() => {
    running = null;
    if (again) { again = false; sync(); }
  });
  return running;
}

function setView(year, month) {
  view = { year, month };
  emit();
  if (!covers(state.range, neededRange())) sync();
}

function reset() {
  cache.clear();
  set({ status: auth.hasCredentials() ? 'needsAuth' : 'needsSetup', calendars: [], events: [], range: null, lastSync: null, error: null });
}

async function mutate(fn) {
  try {
    await fn();
    return { ok: true };
  } catch (e) {
    if (e instanceof auth.AuthError) set({ status: e.code });
    return { ok: false, error: e instanceof api.ApiError || e instanceof auth.AuthError ? e.message : 'אין חיבור לאינטרנט' };
  } finally {
    sync();
  }
}

module.exports = {
  init,
  getState,
  onState: (cb) => emitter.on('state', cb),
  sync,
  setView,
  reset,
  refreshView: emit,
  createEvent: (calendarId, body) => mutate(() => api.insertEvent(calendarId, body)),
  updateEvent: (calendarId, eventId, body) => mutate(() => api.patchEvent(calendarId, eventId, body)),
  deleteEvent: (calendarId, eventId) => mutate(() => api.deleteEvent(calendarId, eventId)),
};
```

- [ ] **Step 3: Setup guide page**

```html file=renderer/setup.html
<!doctype html>
<html lang="he" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'">
  <title>חיבור ליומן גוגל — מדריך</title>
  <style>
    :root { color-scheme: light dark; }
    body { font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; font-size: 14px; line-height: 1.6; max-width: 640px; margin: 0 auto; padding: 24px 28px 40px; }
    h1 { font-size: 22px; } h2 { font-size: 16px; margin-top: 22px; }
    code, b.ui { background: rgba(128,128,128,.15); padding: 1px 6px; border-radius: 5px; direction: ltr; unicode-bidi: isolate; }
    .note { background: rgba(255, 196, 0, .15); border-radius: 10px; padding: 10px 14px; }
    a { color: #0a84ff; }
  </style>
</head>
<body>
  <h1>חיבור הווידג'ט ליומן גוגל</h1>
  <p>עושים את זה פעם אחת בלבד (בערך 10 דקות). בסוף תקבלו קובץ JSON שהווידג'ט משתמש בו כדי לבקש מכם הרשאה ליומן.</p>

  <h2>1. יצירת פרויקט</h2>
  <p>היכנסו ל-<a href="https://console.cloud.google.com/projectcreate" target="_blank">Google Cloud Console</a> עם חשבון הגוגל שלכם, תנו לפרויקט שם (למשל <code>Calendar Widget</code>) ולחצו <b class="ui">Create</b>.</p>

  <h2>2. הפעלת Google Calendar API</h2>
  <p>פתחו את <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank">דף ה-API של Google Calendar</a>, ודאו שהפרויקט החדש נבחר למעלה, ולחצו <b class="ui">Enable</b>.</p>

  <h2>3. מסך ההסכמה (OAuth consent screen)</h2>
  <p>פתחו את <a href="https://console.cloud.google.com/auth/overview" target="_blank">Google Auth Platform</a> ולחצו <b class="ui">Get started</b>. מלאו שם לאפליקציה ואת המייל שלכם, ב-<b class="ui">Audience</b> בחרו <b class="ui">External</b>, ואשרו.</p>
  <p>אחר כך, בלשונית <b class="ui">Audience</b>, לחצו <b class="ui">Publish app</b> כדי להעביר את האפליקציה למצב <b class="ui">In production</b>.</p>
  <p class="note">חשוב: אם משאירים את האפליקציה במצב <b class="ui">Testing</b>, גוגל מנתקת את ההתחברות כל 7 ימים. במצב <b class="ui">In production</b> זה לא קורה. אין צורך לשלוח את האפליקציה לאימות של גוגל — זה לשימוש אישי שלכם.</p>

  <h2>4. יצירת מזהה (Client ID)</h2>
  <p>בלשונית <a href="https://console.cloud.google.com/auth/clients" target="_blank">Clients</a> לחצו <b class="ui">Create client</b>, בחרו <b class="ui">Application type: Desktop app</b>, תנו שם ולחצו <b class="ui">Create</b>. בחלון שנפתח לחצו <b class="ui">Download JSON</b> ושמרו את הקובץ.</p>

  <h2>5. חיבור בווידג'ט</h2>
  <p>בווידג'ט לחצו <b class="ui">בחר קובץ הרשאות (JSON)</b> ובחרו את הקובץ שהורדתם. אחר כך לחצו <b class="ui">התחבר עם גוגל</b>.</p>
  <p>בדפדפן תופיע הודעה <b class="ui">Google hasn't verified this app</b> — זה צפוי, כי זו אפליקציה שיצרתם בעצמכם. לחצו <b class="ui">Advanced</b> ואז <b class="ui">Go to … (unsafe)</b>, ואשרו את שתי ההרשאות (צפייה ברשימת היומנים, וצפייה ועריכה של אירועים).</p>
  <p>זהו. ההתחברות נשמרת מוצפנת במחשב שלכם, והמידע עובר רק ביניכם לבין גוגל.</p>
</body>
</html>
```

- [ ] **Step 4: Run and verify the full flow**

Run (background): `npm start`
Expected:
1. Widget shows "בחר קובץ הרשאות (JSON)"; "איך משיגים את הקובץ?" opens the guide window; links open in the default browser.
2. After the user creates the client per the guide and picks the JSON: widget switches to "התחבר עם גוגל".
3. Login opens the browser; after consent the browser shows "ההתחברות הצליחה"; widget shows month dots and agenda for the user's real events.
4. Disconnect Wi-Fi → refresh → "לא מקוון · עודכן HH:MM", events still shown. Reconnect → back to normal.
5. Restart the app → cached events appear immediately, then refresh.

- [ ] **Step 5: Commit**

```bash
git add main renderer/setup.html
git commit -m "feat: Google OAuth, Calendar API sync with offline cache, setup guide"
```

---

### Task 7: Event details, add, edit, delete

**Files:**
- Modify: `renderer/components/eventDialog.js` (replace placeholder)

**Interfaces:**
- Consumes: `ctx = {api, overlay, getState}`, `Dates.describeEventWhen`, `Dates.dateKey`, `EventPayload.*`, `widgetApi.createEvent/updateEvent/deleteEvent/openExternal` → `{ok, error?}`.
- Produces: `EventDialog.showDetails(ev, ctx)`, `EventDialog.showForm({mode: 'create'|'edit', event?, date?}, ctx)`, `EventDialog.close()`.

- [ ] **Step 1: Implement**

```js file=renderer/components/eventDialog.js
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
```

- [ ] **Step 2: Run and verify against the real calendar**

Run (background): `npm start`
Expected:
1. Click an event → details sheet with time, calendar name/colour, location/description; "פתח ביומן גוגל" opens the event in the browser.
2. `+` → "אירוע חדש" with date = selected day (or today) and next full hour; save "בדיקת ווידג'ט" → appears in agenda and in Google Calendar.
3. Edit it (change time, toggle all-day) → updates in both places.
4. Delete → confirm → gone from both. Escape closes any sheet.
5. Offline save → error "אין חיבור לאינטרנט" shown in the form; nothing lost.

- [ ] **Step 3: Commit**

```bash
git add renderer/components/eventDialog.js
git commit -m "feat: event details, quick add, edit and delete"
```

---

### Task 8: Settings window

**Files:**
- Create: `renderer/settings.html`, `renderer/settings.css`, `renderer/settings.js`

**Interfaces:**
- Consumes: `widgetApi.getSettings/setSettings/onSettings/getState/onState/login/logout/chooseCredentials/openSetupGuide`; `Settings` and `State` shapes from Tasks 2 and 4.
- Produces: the settings UI; every control writes through `setSettings(patch)`, and `main.js` `onSettingsChanged` applies it live.

- [ ] **Step 1: Implement**

```html file=renderer/settings.html
<!doctype html>
<html lang="he" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'">
  <title>הגדרות ווידג'ט יומן</title>
  <link rel="stylesheet" href="settings.css">
</head>
<body>
  <h1>הגדרות</h1>

  <section>
    <h2>חשבון גוגל</h2>
    <p id="accountStatus" class="muted"></p>
    <div class="buttons">
      <button id="loginBtn" class="btn">התחבר</button>
      <button id="logoutBtn" class="btn secondary">התנתק</button>
      <button id="credsBtn" class="btn secondary">בחר קובץ הרשאות</button>
      <button id="guideBtn" class="link">מדריך חיבור</button>
    </div>
    <p id="accountError" class="error"></p>
  </section>

  <section>
    <h2>יומנים מוצגים</h2>
    <div id="calendars" class="list"></div>
  </section>

  <section>
    <h2>מראה</h2>
    <label class="row">ערכת נושא
      <select data-key="theme"><option value="system">לפי Windows</option><option value="light">בהיר</option><option value="dark">כהה</option></select>
    </label>
    <label class="row">טשטוש רקע (אפקט זכוכית) <input type="checkbox" data-key="blur"></label>
    <label class="row">אטימות רקע
      <span class="range"><input type="range" min="0" max="100" data-key="opacity"><output data-out="opacity" data-suffix="%"></output></span>
    </label>
    <div class="row">צבע הדגשה <span class="swatches" id="swatches"></span><input type="color" data-key="accent"></div>
    <label class="row"><span>עיגול פינות <small>(כשהטשטוש כבוי)</small></span>
      <span class="range"><input type="range" min="0" max="32" data-key="radius"><output data-out="radius" data-suffix="px"></output></span>
    </label>
    <label class="row">גודל טקסט
      <span class="range"><input type="range" min="80" max="140" step="5" data-key="fontScale"><output data-out="fontScale" data-suffix="%"></output></span>
    </label>
  </section>

  <section>
    <h2>מיקום וגודל</h2>
    <label class="row">שכבה
      <select data-key="layer">
        <option value="desktop">על שולחן העבודה (מאחורי חלונות)</option>
        <option value="normal">רגיל</option>
        <option value="top">תמיד למעלה</option>
      </select>
    </label>
    <label class="row">נעילת מיקום וגודל <input type="checkbox" data-key="locked"></label>
    <label class="row">הצמדה לקצוות המסך <input type="checkbox" data-key="snap"></label>
    <label class="row">רוחב <span class="range"><input type="range" min="260" max="700" step="10" id="widthIn"><output id="widthOut"></output></span></label>
    <label class="row">גובה <span class="range"><input type="range" min="300" max="1100" step="10" id="heightIn"><output id="heightOut"></output></span></label>
    <div class="buttons"><button id="resetPosBtn" class="btn secondary">החזר למיקום ברירת המחדל</button></div>
  </section>

  <section>
    <h2>תוכן</h2>
    <label class="row">ימים קדימה ברשימה
      <span class="range"><input type="range" min="1" max="30" data-key="agendaDays"><output data-out="agendaDays"></output></span>
    </label>
    <label class="row">רענון כל
      <select data-key="refreshMinutes" data-type="number">
        <option value="1">דקה</option><option value="5">5 דקות</option><option value="15">15 דקות</option><option value="30">30 דקות</option><option value="60">שעה</option>
      </select>
    </label>
  </section>

  <section>
    <h2>מערכת</h2>
    <label class="row"><span>הפעלה עם Windows <small>(בגרסה המותקנת)</small></span><input type="checkbox" data-key="startWithWindows"></label>
    <label class="row">קיצור להצגה / הסתרה <input type="text" id="shortcutIn" readonly placeholder="לחץ צירוף מקשים"></label>
  </section>

  <script src="settings.js"></script>
</body>
</html>
```

```css file=renderer/settings.css
:root { color-scheme: light dark; --accent: #0a84ff; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body {
  font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; font-size: 13px;
  margin: 0; padding: 20px 22px 30px; background: #f2f2f7; color: #1d1d1f;
}
section { background: #fff; border-radius: 12px; padding: 12px 14px; margin-bottom: 12px; }
@media (prefers-color-scheme: dark) {
  body { background: #1c1c1e; color: #f5f5f7; }
  section { background: #2c2c2e; }
  .muted { color: #aaa; }
}
h1 { font-size: 22px; margin: 0 0 14px; }
h2 { font-size: 13px; margin: 0 0 8px; opacity: .6; font-weight: 600; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 0; border-bottom: 1px solid rgba(128, 128, 128, .15); }
.row:last-child { border-bottom: none; }
.range { display: flex; align-items: center; gap: 8px; }
.range input { width: 150px; accent-color: var(--accent); }
output { min-width: 42px; text-align: left; font-variant-numeric: tabular-nums; opacity: .7; }
select, input[type=text] { font: inherit; padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(128, 128, 128, .35); background: transparent; color: inherit; }
input[type=text] { width: 150px; text-align: center; direction: ltr; }
input[type=checkbox] { accent-color: var(--accent); width: 16px; height: 16px; }
.buttons { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; align-items: center; }
.btn { border: none; background: var(--accent); color: #fff; padding: 6px 12px; border-radius: 8px; font: inherit; font-weight: 600; cursor: pointer; }
.btn:disabled { opacity: .5; }
.btn.secondary { background: rgba(128, 128, 128, .18); color: inherit; }
.link { background: none; border: none; color: var(--accent); cursor: pointer; font: inherit; }
.error { color: #ff453a; margin: 6px 0 0; }
.error:empty { display: none; }
.muted { color: #666; margin: 0 0 6px; }
.swatches { display: flex; gap: 5px; margin-inline-start: auto; }
.swatch { width: 18px; height: 18px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.swatch.active { border-color: currentColor; }
input[type=color] { width: 28px; height: 22px; border: none; padding: 0; background: none; }
.list { display: flex; flex-direction: column; gap: 6px; }
.cal { display: flex; align-items: center; gap: 8px; }
.dot { width: 10px; height: 10px; border-radius: 50%; }
small { opacity: .6; }
```

```js file=renderer/settings.js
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

  api.onSettings((ns) => { s = ns; fill(); if (st) fillAccount(); });
  api.onState((ns) => { st = ns; if (s) fillAccount(); });
  Promise.all([api.getSettings(), api.getState()]).then(([a, b]) => { s = a; st = b; fill(); fillAccount(); });
})();
```

- [ ] **Step 2: Run and verify live-apply**

Run (background): `npm start`, click the gear.
Expected: each control changes the widget immediately — opacity slider, blur toggle (widget re-creates with/without glass), theme, accent swatches (today circle colour), radius (blur off), font size, layer select, lock (header no longer drags), snap, width/height sliders, reset position, hiding a calendar removes its events, agenda days, shortcut capture (new shortcut toggles the widget). Values persist after restart.

- [ ] **Step 3: Commit**

```bash
git add renderer/settings.html renderer/settings.css renderer/settings.js
git commit -m "feat: settings window with live customization"
```

---

### Task 9: Package the installer

**Files:**
- Modify: `package.json` (only if the build needs fixes)

- [ ] **Step 1: Build**

Run: `npm test && npm run dist`
Expected: tests pass; `dist/Calendar Widget Setup 1.0.0.exe` is created.

- [ ] **Step 2: Install and verify**

Run the installer. Expected: the app starts from the Start menu, keeps settings and login (dev and installed builds share `%APPDATA%\Calendar Widget`, because the folder name comes from `productName`), "הפעלה עם Windows" registers a login item (check in Task Manager → Startup apps).

- [ ] **Step 3: Commit**

```bash
git add package.json
git commit -m "build: Windows installer"
```
