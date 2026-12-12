// Google Calendar + Google Tasks through the official REST APIs, using an OAuth refresh token.
// Read-only scopes only:
//   https://www.googleapis.com/auth/calendar.readonly
//   https://www.googleapis.com/auth/tasks.readonly
//
// Secrets: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN

import { zonedToUtc } from './ics.js';

let tokenCache = { token: null, exp: 0, for: '' };

export function googleConfigured(env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);
}

export async function getAccessToken(env, fetchImpl = fetch) {
  const id = String(env.GOOGLE_REFRESH_TOKEN);
  if (tokenCache.token && tokenCache.for === id && Date.now() < tokenCache.exp - 60000) return tokenCache.token;
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: String(env.GOOGLE_CLIENT_ID),
      client_secret: String(env.GOOGLE_CLIENT_SECRET),
      refresh_token: id,
      grant_type: 'refresh_token',
    }).toString(),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Google token HTTP ${res.status}`);
  const j = await res.json();
  if (!j.access_token) throw new Error('Google token: no access_token');
  tokenCache = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3000) * 1000, for: id };
  return j.access_token;
}

async function api(url, token, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`Google API HTTP ${res.status}`);
  return res.json();
}

// ---------- Calendar ----------

function eventTimes(ev, tz) {
  const s = ev.start || {}, e = ev.end || {};
  if (s.date) {
    const [y, m, d] = s.date.split('-').map(Number);
    const start = zonedToUtc(y, m, d, 0, 0, 0, tz);
    let end;
    if (e.date) {
      const [y2, m2, d2] = e.date.split('-').map(Number);
      end = zonedToUtc(y2, m2, d2, 0, 0, 0, tz);
    } else end = zonedToUtc(y, m, d + 1, 0, 0, 0, tz);
    return { start, end, allDay: true };
  }
  const start = Date.parse(s.dateTime);
  const end = e.dateTime ? Date.parse(e.dateTime) : start;
  if (!Number.isFinite(start)) return null;
  return { start, end: Number.isFinite(end) ? end : start, allDay: false };
}

export async function fetchGoogleEvents({ env, calendarIds, tz, winStart, winEnd, fetchImpl = fetch }) {
  const token = await getAccessToken(env, fetchImpl);
  const out = [];
  for (const id of calendarIds.slice(0, 6)) {
    const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}/events`);
    url.search = new URLSearchParams({
      timeMin: new Date(winStart).toISOString(),
      timeMax: new Date(winEnd).toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '60',
      timeZone: tz,
    }).toString();
    const j = await api(url.toString(), token, fetchImpl);
    for (const ev of j.items || []) {
      if (ev.status === 'cancelled') continue;
      const t = eventTimes(ev, tz);
      if (!t) continue;
      out.push({ ...t, title: ev.summary || '', location: ev.location || '' });
    }
  }
  return out;
}

// ---------- Tasks ----------

export async function fetchGoogleTasks({ env, listIds, fetchImpl = fetch }) {
  const token = await getAccessToken(env, fetchImpl);
  let lists;
  if (listIds && listIds.length) {
    lists = listIds.map((id) => ({ id, title: '' }));
  } else {
    const j = await api('https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=10', token, fetchImpl);
    lists = (j.items || []).slice(0, 5);
  }
  const out = [];
  for (const list of lists) {
    const url = `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(list.id)}/tasks?showCompleted=false&showHidden=false&maxResults=100`;
    const j = await api(url, token, fetchImpl);
    for (const t of j.items || []) {
      if (t.status === 'completed' || !t.title || !String(t.title).trim()) continue;
      // The Tasks API stores a due DATE as midnight UTC; the first 10 characters are that date.
      const due = t.due && /^\d{4}-\d{2}-\d{2}/.test(t.due) ? t.due.slice(0, 10) : null;
      out.push({ title: String(t.title).trim(), due, list: list.title || '', pos: String(t.position || '') });
    }
  }
  return out;
}
