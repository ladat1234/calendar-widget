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
    defaultReminders: c.defaultReminders || [],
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
      reminders: e.reminders || null,
    }));
}

const calPath = (calendarId) => `/calendars/${encodeURIComponent(calendarId)}/events`;
const insertEvent = (calendarId, body) => request(calPath(calendarId), { method: 'POST', body });
const patchEvent = (calendarId, eventId, body) => request(`${calPath(calendarId)}/${encodeURIComponent(eventId)}`, { method: 'PATCH', body });
// The series an occurrence belongs to, for its recurrence rule.
const getEvent = (calendarId, eventId) => request(`${calPath(calendarId)}/${encodeURIComponent(eventId)}`);
const deleteEvent = (calendarId, eventId) => request(`${calPath(calendarId)}/${encodeURIComponent(eventId)}`, { method: 'DELETE' });

module.exports = { ApiError, listCalendars, listEvents, getEvent, insertEvent, patchEvent, deleteEvent };
