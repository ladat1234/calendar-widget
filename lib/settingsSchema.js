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
  showEventsInGrid: false,
  hebrewDates: false,
  compact: false,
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
    showEventsInGrid: bool(r.showEventsInGrid, d.showEventsInGrid),
    hebrewDates: bool(r.hebrewDates, d.hebrewDates),
    compact: bool(r.compact, d.compact),
    refreshMinutes: clamp(r.refreshMinutes, 1, 60, d.refreshMinutes),
    startWithWindows: bool(r.startWithWindows, d.startWithWindows),
    shortcut: typeof r.shortcut === 'string' && r.shortcut.trim() && r.shortcut.length <= 40 ? r.shortcut.trim() : d.shortcut,
  };
}

module.exports = { DEFAULTS, DEFAULT_SIZE, normalizeSettings };
