// Gathers calendar events and tasks for the agenda, tasks and cheat-sheet screens.
// Each source fails on its own: a broken calendar never hides the tasks, and vice versa.

import { parseIcs, zonedToUtc } from './ics.js';
import { googleConfigured, fetchGoogleEvents, fetchGoogleTasks } from './google.js';
import { localParts, addDays, ymd } from './common.js';

const list = (s) => String(s || '').split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

export function dayStarts(now, tz) {
  const p = localParts(now, tz);
  const at = (n) => {
    const t = addDays(p.year, p.month, p.day, n);
    return zonedToUtc(t.y, t.m, t.d, 0, 0, 0, tz);
  };
  return { today: at(0), tomorrow: at(1), end: at(2), todayYmd: ymd(p.year, p.month, p.day) };
}

/** Every entry of the CAL_ICS_URLS secret, webcal:// rewritten to https://. */
export const icsEntries = (env) => list(env.CAL_ICS_URLS).map((u) => u.replace(/^webcal:/i, 'https:'));

/** Downloads one calendar link and returns its events in the window. `fresh` skips Cloudflare's 5 minute copy. */
export async function readIcs(url, { tz, winStart, winEnd, fetchImpl = fetch, fresh = false }) {
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(7000),
    headers: { 'User-Agent': 'crosspoint-daily-sleep-screen' },
    cf: fresh ? { cacheTtl: 0 } : { cacheTtl: 300, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`ICS HTTP ${res.status}`);
  const text = await res.text();
  // a wrong link (a web page, a sign-in page) also answers 200; without this it looked like an empty calendar
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('ICS link did not return a calendar');
  return parseIcs(text, { tz, winStart, winEnd });
}

export async function loadAgenda({ env, tz, now, fetchImpl = fetch, needEvents = true, needTasks = true }) {
  const w = dayStarts(now, tz);
  const result = {
    events: [], tasks: [],
    calendar: 'off', tasksStatus: 'off', // 'off' (not set up) | 'ok' | 'error'
    todayStart: w.today, tomorrowStart: w.tomorrow, endStart: w.end, todayYmd: w.todayYmd,
  };

  const jobs = [];

  if (needEvents) {
    const icsUrls = icsEntries(env).filter((u) => /^https:\/\//i.test(u));
    const calIds = String(env.GOOGLE_CALENDAR_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
    const useApi = calIds.length > 0 && googleConfigured(env);
    if (icsUrls.length || useApi) {
      result.calendar = 'ok';
      for (const url of icsUrls.slice(0, 5)) {
        jobs.push(readIcs(url, { tz, winStart: w.today, winEnd: w.end, fetchImpl }).then((ev) => { result.events.push(...ev); }, (err) => { console.warn('calendar source failed:', String((err && err.message) || err).replace(/[a-z]+:\/\/\S+/gi, '[link]')); result.calendar = 'error'; }));
      }
      if (useApi) {
        jobs.push(fetchGoogleEvents({ env, calendarIds: calIds, tz, winStart: w.today, winEnd: w.end, fetchImpl })
          .then((ev) => { result.events.push(...ev); }, (err) => { console.warn('google calendar failed:', err && err.message); result.calendar = 'error'; }));
      }
    }
  }

  if (needTasks && googleConfigured(env)) {
    result.tasksStatus = 'ok';
    const listIds = String(env.GOOGLE_TASKLIST_IDS || '').split(',').map((x) => x.trim()).filter(Boolean);
    jobs.push(fetchGoogleTasks({ env, listIds, fetchImpl })
      .then((t) => { result.tasks = t; }, (err) => { console.warn('google tasks failed:', err && err.message); result.tasksStatus = 'error'; }));
  }

  await Promise.all(jobs);

  // A source that partly failed still shows what it got; only "all failed" counts as an error.
  // The same event often arrives from two sources (e.g. Outlook mirroring Google): keep one copy.
  const seen = new Set();
  result.events = result.events.filter((e) => {
    const key = `${e.start}|${e.end}|${e.allDay ? 1 : 0}|${String(e.title).trim().toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  result.events.sort((a, b) => a.start - b.start || a.end - b.end);
  result.tasks = sortTasks(result.tasks, w.todayYmd);
  return result;
}

// overdue first, then today, then later dates, then undated (kept in the order Google gives)
export function sortTasks(tasks, todayYmd) {
  const rank = (t) => (!t.due ? 3 : t.due < todayYmd ? 0 : t.due === todayYmd ? 1 : 2);
  return tasks
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || (a.t.due && b.t.due ? (a.t.due < b.t.due ? -1 : a.t.due > b.t.due ? 1 : 0) : 0) || a.i - b.i)
    .map((x) => x.t);
}

export function eventsOnDay(data, which, nowMs) {
  const [from, to] = which === 'today' ? [data.todayStart, data.tomorrowStart] : [data.tomorrowStart, data.endStart];
  return data.events.filter((e) => {
    const end = Math.max(e.end, e.start + 60000);
    if (!(e.start < to && end > from)) return false;
    // today: hide timed events that are already over
    if (which === 'today' && !e.allDay && nowMs !== undefined && end <= nowMs) return false;
    // tomorrow: tonight's event that runs past midnight (sleep, a night shift) belongs to today only
    if (which === 'tomorrow' && !e.allDay && e.start < from && end - e.start < 24 * 3600000) return false;
    return true;
  });
}

// Fixed sample data for ?demo=1 and tests (no network needed).
export function demoAgenda(now, tz) {
  const w = dayStarts(now, tz);
  const p = localParts(now, tz);
  const t0 = addDays(p.year, p.month, p.day, 0);
  const t1 = addDays(p.year, p.month, p.day, 1);
  const at = (t, h, mi) => zonedToUtc(t.y, t.m, t.d, h, mi, 0, tz);
  const due = (n) => { const t = addDays(p.year, p.month, p.day, n); return ymd(t.y, t.m, t.d); };
  return {
    events: [
      { start: at(t0, 9, 0), end: at(t0, 10, 30), allDay: false, title: 'Weekly delivery review', location: 'Meeting room B' },
      { start: at(t0, 13, 0), end: at(t0, 14, 0), allDay: false, title: 'Vendor alignment call', location: '' },
      { start: at(t0, 15, 30), end: at(t0, 16, 0), allDay: false, title: '1:1 with coach', location: 'Online' },
      { start: at(t0, 17, 0), end: at(t0, 17, 30), allDay: false, title: 'Send claim report to finance and sales team', location: '' },
      { start: at(t1, 8, 30), end: at(t1, 9, 0), allDay: false, title: 'Outbound briefing', location: '' },
      { start: at(t1, 11, 0), end: at(t1, 12, 0), allDay: false, title: 'Cost savings check-in', location: 'Zoom' },
    ],
    tasks: [
      { title: 'Revise claim flowchart', due: due(-2), list: '', pos: '1' },
      { title: 'Update KPI dashboard', due: due(0), list: '', pos: '2' },
      { title: 'Send vendor rates to Sales', due: due(0), list: '', pos: '3' },
      { title: 'Prepare agenda for alignment meeting', due: due(1), list: '', pos: '4' },
      { title: 'Review SOP draft', due: due(5), list: '', pos: '5' },
      { title: 'Buy a new charger cable', due: null, list: '', pos: '6' },
    ],
    calendar: 'ok', tasksStatus: 'ok',
    todayStart: w.today, tomorrowStart: w.tomorrow, endStart: w.end, todayYmd: w.todayYmd,
  };
}
