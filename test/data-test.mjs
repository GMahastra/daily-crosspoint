// Tests for the data layer (calendar sources, Google Tasks, schedule) using mock fetch. No network.
import assert from 'node:assert/strict';
import { loadAgenda, sortTasks, eventsOnDay, demoAgenda } from '../src/data.js';
import { pickScreen, parseSchedule } from '../src/schedule.js';
import { zonedToUtc } from '../src/ics.js';

const TZ = 'Asia/Jakarta';
const NOW = new Date('2026-12-12T06:49:00+07:00'); // Saturday

const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
DTSTART;TZID=SE Asia Standard Time:20261212T090000
DTEND;TZID=SE Asia Standard Time:20261212T100000
SUMMARY:From Outlook
UID:a
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Asia/Jakarta:20261213T080000
DTEND;TZID=Asia/Jakarta:20261213T090000
SUMMARY:Tomorrow thing
UID:b
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Asia/Jakarta:20261215T080000
DTEND;TZID=Asia/Jakarta:20261215T090000
SUMMARY:Too far
UID:c
END:VEVENT
END:VCALENDAR`;

const calls = [];
function mockFetch(overrides = {}) {
  return async (url, init = {}) => {
    const u = String(url);
    calls.push(u);
    const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
    for (const [needle, handler] of Object.entries(overrides)) if (u.includes(needle)) return handler(u, init);
    if (u.startsWith('https://outlook.example/')) return new Response(ics, { status: 200 });
    if (u.startsWith('https://oauth2.googleapis.com/token')) return json({ access_token: 'tok', expires_in: 3600 });
    if (u.includes('/calendar/v3/calendars/')) {
      assert.equal(init.headers.Authorization, 'Bearer tok');
      return json({ items: [
        { status: 'confirmed', summary: 'Google event', start: { dateTime: '2026-12-12T13:00:00+07:00' }, end: { dateTime: '2026-12-12T14:00:00+07:00' }, location: 'Zoom' },
        { status: 'confirmed', summary: 'Holiday', start: { date: '2026-12-13' }, end: { date: '2026-12-14' } },
        { status: 'cancelled', summary: 'Gone', start: { dateTime: '2026-12-12T15:00:00+07:00' }, end: { dateTime: '2026-12-12T16:00:00+07:00' } },
      ] });
    }
    if (u.includes('/users/@me/lists')) return json({ items: [{ id: 'L1', title: 'My Tasks' }] });
    if (u.includes('/lists/L1/tasks')) {
      assert.ok(u.includes('showCompleted=false'));
      return json({ items: [
        { title: 'No due', status: 'needsAction', position: '2' },
        { title: 'Overdue', status: 'needsAction', due: '2026-12-10T00:00:00.000Z', position: '3' },
        { title: 'Today', status: 'needsAction', due: '2026-12-12T00:00:00.000Z', position: '4' },
        { title: 'Done', status: 'completed', due: '2026-12-11T00:00:00.000Z' },
        { title: '  ', status: 'needsAction' },
        { title: 'Later', status: 'needsAction', due: '2026-12-20T00:00:00.000Z', position: '5' },
      ] });
    }
    return new Response('nope', { status: 404 });
  };
}

const google = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'sec', GOOGLE_REFRESH_TOKEN: 'ref' };

// 1) Outlook ICS only, tasks not configured
{
  const a = await loadAgenda({ env: { CAL_ICS_URLS: 'webcal://outlook.example/cal.ics' }, tz: TZ, now: NOW, fetchImpl: mockFetch() });
  assert.equal(a.calendar, 'ok');
  assert.equal(a.tasksStatus, 'off');
  assert.deepEqual(a.events.map((e) => e.title), ['From Outlook', 'Tomorrow thing'], 'window is today + tomorrow only');
  assert.ok(calls.some((c) => c.startsWith('https://outlook.example/')), 'webcal:// rewritten to https://');
  assert.equal(eventsOnDay(a, 'today').length, 1);
  assert.equal(eventsOnDay(a, 'tomorrow').length, 1);
}

// 2) Google tasks + calendar API + ICS together
{
  const a = await loadAgenda({
    env: { ...google, CAL_ICS_URLS: 'https://outlook.example/cal.ics', GOOGLE_CALENDAR_IDS: 'primary' },
    tz: TZ, now: NOW, fetchImpl: mockFetch(),
  });
  assert.equal(a.calendar, 'ok');
  assert.equal(a.tasksStatus, 'ok');
  assert.deepEqual(a.events.map((e) => e.title), ['From Outlook', 'Google event', 'Holiday', 'Tomorrow thing']);
  assert.ok(a.events.find((e) => e.title === 'Holiday').allDay);
  assert.deepEqual(a.tasks.map((t) => t.title), ['Overdue', 'Today', 'Later', 'No due'], 'overdue, today, later, undated; completed and blank removed');
  assert.equal(a.tasks[0].due, '2026-12-10');
}

// 2b) the same event from two ICS links is shown once
{
  const a = await loadAgenda({
    env: { CAL_ICS_URLS: 'https://outlook.example/a.ics https://outlook.example/b.ics' },
    tz: TZ, now: NOW, fetchImpl: mockFetch(),
  });
  assert.deepEqual(a.events.map((e) => e.title), ['From Outlook', 'Tomorrow thing'], 'duplicates removed');
}

// 3) one source fails: the other still shows, status says error only when nothing loaded
{
  const a = await loadAgenda({
    env: { ...google, CAL_ICS_URLS: 'https://outlook.example/cal.ics' }, tz: TZ, now: NOW,
    fetchImpl: mockFetch({ 'outlook.example': () => new Response('x', { status: 500 }), '/users/@me/lists': () => new Response('x', { status: 403 }) }),
  });
  assert.equal(a.calendar, 'error');
  assert.equal(a.tasksStatus, 'error');
  assert.equal(a.events.length, 0);
}
{
  const a = await loadAgenda({
    env: { ...google, GOOGLE_REFRESH_TOKEN: 'revoked-token' }, tz: TZ, now: NOW,
    fetchImpl: mockFetch({ 'oauth2.googleapis.com': () => new Response('bad', { status: 400 }) }),
  });
  assert.equal(a.tasksStatus, 'error', 'bad refresh token is reported, not thrown');
}

// 3b) a link that answers with a web page (e.g. Outlook's HTML link instead of the ICS link) is a failed source,
//     not an empty calendar
{
  const a = await loadAgenda({
    env: { CAL_ICS_URLS: 'https://outlook.example/cal.ics https://outlook.example/page.html' }, tz: TZ, now: NOW,
    fetchImpl: mockFetch({ 'page.html': () => new Response('<!doctype html><html><body>Calendar</body></html>', { status: 200 }) }),
  });
  assert.equal(a.calendar, 'error', 'a non-calendar answer is reported');
  assert.deepEqual(a.events.map((e) => e.title), ['From Outlook', 'Tomorrow thing'], 'the good source still shows');
}

// 4) nothing configured
{
  const a = await loadAgenda({ env: {}, tz: TZ, now: NOW, fetchImpl: mockFetch() });
  assert.equal(a.calendar, 'off');
  assert.equal(a.tasksStatus, 'off');
}

// 5) events that already ended today are hidden from the "today" list
{
  const a = await loadAgenda({ env: { CAL_ICS_URLS: 'https://outlook.example/cal.ics' }, tz: TZ, now: NOW, fetchImpl: mockFetch() });
  const late = new Date('2026-12-12T11:00:00+07:00').getTime();
  assert.equal(eventsOnDay(a, 'today', late).length, 0, 'the 09-10 meeting is over at 11:00');
  assert.equal(eventsOnDay(a, 'today', NOW.getTime()).length, 1);
}

// 6) sortTasks keeps undated tasks in API order
{
  const s = sortTasks([{ title: 'b' }, { title: 'a' }, { title: 'x', due: '2026-12-01' }], '2026-12-12');
  assert.deepEqual(s.map((t) => t.title), ['x', 'b', 'a']);
}

// 7) schedule
{
  const sch = 'weekend@0-24:wallpaper,5-11:cheat,11-17:agenda,17-21:tasks,21-5:wallpaper';
  const at = (iso) => {
    const d = new Date(iso);
    const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.find((x) => x.type === 'weekday').value);
    return { weekday: wd, hour: p.find((x) => x.type === 'hour').value };
  };
  assert.equal(pickScreen(sch, at('2026-12-12T07:00:00+07:00')), 'wallpaper', 'Saturday = weekend rule first');
  assert.equal(pickScreen(sch, at('2026-12-14T07:00:00+07:00')), 'cheat', 'Monday 07:00');
  assert.equal(pickScreen(sch, at('2026-12-14T11:00:00+07:00')), 'agenda', 'end hour is exclusive');
  assert.equal(pickScreen(sch, at('2026-12-14T10:59:00+07:00')), 'cheat');
  assert.equal(pickScreen(sch, at('2026-12-14T19:00:00+07:00')), 'tasks');
  assert.equal(pickScreen(sch, at('2026-12-14T23:30:00+07:00')), 'wallpaper', '21-5 wraps midnight');
  assert.equal(pickScreen(sch, at('2026-12-15T02:00:00+07:00')), 'wallpaper');
  assert.equal(pickScreen('', at('2026-12-15T02:00:00+07:00')), 'daily', 'no rules falls back to daily');
  assert.equal(pickScreen('mon@9-10:agenda', at('2026-12-15T09:30:00+07:00')), 'daily', 'rule for another day does not match');
  assert.equal(parseSchedule('bad,5-11:nonsense,1-2:cheat').length, 1, 'invalid rules ignored');
}

// 9) demo agenda is anchored to "today" in the zone
{
  const a = demoAgenda(NOW, TZ);
  assert.equal(eventsOnDay(a, 'today', NOW.getTime()).length, 4);
  assert.equal(eventsOnDay(a, 'tomorrow').length, 2);
  assert.equal(a.tasks.length, 6);
  assert.ok(a.events[0].start >= zonedToUtc(2026, 12, 12, 0, 0, 0, TZ));
}

// 9) tonight's event that runs past midnight is not listed again under tomorrow; multi-day events are
{
  const h = 3600000;
  const data = { todayStart: 0, tomorrowStart: 24 * h, endStart: 48 * h, events: [
    { title: 'Sleep', start: 23 * h, end: 29 * h },
    { title: 'Trip', start: 10 * h, end: 40 * h },
    { title: 'Exercise', start: 29.75 * h, end: 30 * h },
    { title: 'Sleep', start: 47 * h, end: 53 * h },
  ] };
  assert.deepEqual(eventsOnDay(data, 'today', 15 * h).map((e) => e.title), ['Sleep', 'Trip']);
  assert.deepEqual(eventsOnDay(data, 'tomorrow').map((e) => [e.title, e.start / h]), [['Trip', 10], ['Exercise', 29.75], ['Sleep', 47]]);
}

console.log('data: all assertions passed');
