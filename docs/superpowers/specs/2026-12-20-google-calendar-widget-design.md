# Google Calendar Desktop Widget for Windows — Design

Date: 2026-12-20
Status: Approved by user

## Goal

A beautiful, Apple-widget-style Google Calendar widget for Windows 11 that sits on the
desktop, shows a month grid plus upcoming events, lets the user add/edit/delete events,
and is fully customizable (position, size, transparency, blur, theme, window layer).

## Technology

- **Electron** (latest stable) with plain HTML/CSS/JavaScript in the renderer (no UI framework).
- Windows 11 native blur via `BrowserWindow.setBackgroundMaterial('acrylic')`, frameless,
  transparent window with rounded corners.
- Google Calendar REST API v3 called with `fetch` from the main process.
- OAuth 2.0 "Desktop app" client, loopback redirect (`http://127.0.0.1:<random port>`) + PKCE.
- `koffi` (prebuilt FFI, no compiler needed) for the Win32 calls that pin the window to
  the desktop layer.
- `node:test` for unit tests. `electron-builder` for the NSIS installer.

## User-facing behaviour

### Layout (single window, RTL Hebrew, week starts Sunday)

1. **Header**: month + year, prev/next month arrows, "today" button, `+` (add event),
   gear (settings).
2. **Month grid**: 6×7 days. Today highlighted with the accent colour. Up to 3 coloured
   dots per day (colour of each calendar that has events that day). Days outside the
   month are dimmed. Clicking a day selects it.
3. **Agenda**: by default, events from today through N days ahead (default 7), grouped
   under headings "היום", "מחר", then weekday + date. Each event row has a coloured bar
   (calendar colour), time range (or "כל היום") and title. When a day is selected in the grid,
   the agenda shows only that day. Clicking the selected day again (or "today") resets it.
4. **Event details popover**: title, time, calendar, location, description (plain text),
   buttons: edit, delete (with confirm), "פתח ביומן גוגל" (opens `htmlLink` in the browser).
5. **Quick add / edit form**: title, date, all-day toggle, start time, duration (or end time),
   calendar picker (writable calendars only). Save → API insert/patch → refresh.

### Customization (separate Settings window)

| Group | Settings |
|---|---|
| Position & size | Drag anywhere by the header; snap to screen edges (within 16 px); lock position (disables drag/resize); resizable; remembers position per display and restores to a visible area if that display is gone |
| Appearance | Background opacity 0–100%; blur on/off; theme light/dark/system; accent colour; corner radius; font scale (80–140%) |
| Window layer | `desktop` (pinned behind all windows, survives Win+D), `normal`, `top` (always on top) |
| Content | Which calendars are shown; agenda days ahead (1–30); refresh interval (1–60 min, default 5) |
| System | Start with Windows; global show/hide shortcut (default `Ctrl+Alt+C`); account connect/disconnect |

Changes apply live (the widget listens for settings updates). Settings are stored as JSON in
`app.getPath('userData')/settings.json`.

### Tray icon

Menu: show/hide widget, refresh now, settings, quit.

## Architecture

```
main/
  main.js          app lifecycle, creates windows, wires modules, IPC handlers
  auth.js          OAuth flow (loopback + PKCE), token refresh, encrypted token storage (safeStorage)
  calendarApi.js   list calendars, list events (time range), insert/patch/delete event
  settings.js      load/save/validate settings with defaults, emits change events
  windowLayer.js   apply layer mode (desktop via WorkerW parenting with koffi / normal / top)
  tray.js          tray icon + menu
  cache.js         persist last fetched calendars/events for offline display
preload.js         contextBridge API: getState, onUpdate, createEvent, updateEvent,
                   deleteEvent, getSettings, setSettings, openSettings, openExternal ...
renderer/
  widget.html / widget.css / widget.js
  settings.html / settings.css / settings.js
  components/monthGrid.js, agenda.js, eventDialog.js
lib/
  dates.js         pure functions: month grid matrix, event-to-days expansion (multi-day,
                   all-day with exclusive end date), agenda grouping, Hebrew labels
test/
  dates.test.js
```

Renderer has `contextIsolation: true`, `nodeIntegration: false`; all network and token work
happens in the main process.

## Data flow

1. On start: load settings and cache → show cached data immediately.
2. If no token → widget shows a "התחבר ליומן גוגל" button. If no OAuth client file → it
   shows setup instructions pointing to `SETUP.md`.
3. Sync: list calendars (`calendarList`), then events for each selected calendar over the
   window [start of displayed month − 7 days, max(end of displayed month, today + agenda days) + 7 days],
   `singleEvents=true`, `orderBy=startTime`. Results are merged, cached and pushed to the renderer.
4. Sync triggers: timer (refresh interval), month navigation outside the fetched range,
   `powerMonitor` resume, network coming back online, after any create/update/delete.

## OAuth setup

The user creates a Google Cloud project once, enables the Google Calendar API, configures
the OAuth consent screen (External), creates an OAuth client ID of type **Desktop app**, and
puts the downloaded JSON at `userData/credentials.json` (the widget offers a "choose file"
button that copies it there). Scope: `https://www.googleapis.com/auth/calendar.events` +
`https://www.googleapis.com/auth/calendar.readonly` (for the calendar list and colours).
`SETUP.md` explains it step by step in Hebrew, including moving the app to "In production"
so refresh tokens don't expire after 7 days (the unverified-app warning is expected for
personal use).

### Distribution (decided 2026-12-20, after the first build)

The app is shared with other people, so the distributor's Desktop-app OAuth client ships inside
the installer as `assets/google-client.json` (gitignored; `npm run dist` refuses to build without it).
End users only click "התחבר עם גוגל" and approve in the browser. A file picked in the widget
(`userData/credentials.json`) still overrides the bundled one. While Google has not verified the
app: at most 100 users, and each sees the "unverified app" screen once at login.

## Error handling

- Offline / network error: keep showing cached data, small "לא מקוון" indicator, retry on next trigger.
- `invalid_grant` / 401 after refresh: clear the token, show "התחבר מחדש".
- API error on create/update/delete: inline error message in the form, nothing is lost.
- Desktop-layer pinning fails (WorkerW not found): fall back to `normal` and log it.

## Testing

- Unit tests (`node --test`) for `lib/dates.js`: grid for months starting on each weekday,
  leap February, multi-day and all-day events, agenda grouping and labels, DST-crossing dates.
- Manual verification: run the app, check blur/opacity/layer modes, drag/snap/lock,
  settings live-apply, OAuth login, add/edit/delete an event, offline mode.

## Out of scope (YAGNI)

Multiple Google accounts, recurring-event editing beyond "this occurrence", reminders/notifications,
week/day timeline views, languages other than Hebrew.
