// "My day" menu on the reader (Home > Plugins > My day): read today's information without putting the reader to sleep,
// and see what the sleep screen last did.
//
//   GET /day/lists            Agenda, Cheat sheet, Daily, Sleep screen status
//   GET /day/list?list=<id>   the entries of one of them (the text is in each entry's description)
//   GET /day/file?id=<id>     the same as a tiny EPUB (today's agenda, cheat sheet and daily start with a picture page)

import { buildEpub, xml } from './read/epub.js';
import { loadAgenda, eventsOnDay } from './data.js';
import { fetchWeather } from './weather.js';
import { cached, WEATHER_SECONDS, AGENDA_SECONDS } from './cache.js';
import { loadSettings } from './store.js';
import { loadStatus, statusItem, whenText, STATUS_ID } from './status.js';
import { getStrings } from './i18n.js';
import { localParts, clean, fmtHm, ymd } from './common.js';
import { buildSvg } from './render.js';
import { panel } from './devices.js';

const LISTS = [
  { id: 'agenda', title: 'Agenda' },
  { id: 'cheat', title: 'Cheat sheet' },
  { id: 'daily', title: 'Daily' },
  { id: 'status', title: 'Sleep screen status' },
];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// What the reader shows. `sections` = [{ h?: heading, rows: [text | [bold, text]] }] becomes
//   - `details`: plain text for the Details screen (details_url), one line per row
//   - `html`: headings and line breaks, for the fetched book
//   - `description`: the same in one line, the reader's fallback (it draws a newline as a broken character)
// The Details screen does not get HTML: after a download the reader often lacks the memory to lay it out, and its
// fallback joins every line into one paragraph. Plain text is shown as it is (firmware 2.0.0): the first screen
// draws what is before the NUL, the full-text viewer turns the NUL into a line break, and \x01 makes a line bold.
const rowText = (r) => (Array.isArray(r) ? `${r[0]} ${r[1]}` : r);
const rowHtml = (r) => (Array.isArray(r) ? `<b>${xml(r[0])}</b> ${xml(r[1])}` : xml(r));

// The preview is the first item itself: the full-text viewer starts with whatever the first screen showed, so
// anything else there would be listed twice. A heading of the first section shares the preview's line.
function detailsText([first, ...others]) {
  const head = first.h ? `${first.h.toUpperCase()} · ` : '';
  const preview = head + rowText(first.rows[0]);
  const next = others.map((s) => [...(s.h ? [`\x01${s.h.toUpperCase()}`] : []), ...s.rows.map(rowText)].join('\n'));
  const rest = [first.rows.slice(1).map(rowText).join('\n'), ...next];
  if (!rest.some(Boolean)) return preview;
  return `${preview}\0${(rest[0] ? rest : ['', ...next]).join(rest[0] ? '\n\n' : '\n')}`;
}

function item(id, title, author, sections) {
  const used = sections.filter((s) => s.rows.length);
  const oneLine = used.flatMap((s) => [...(s.h ? [s.h.toUpperCase()] : []), ...s.rows.map(rowText)]).join(' \u00b7 ');
  return {
    id, title, author: String(author).slice(0, 70),
    description: oneLine,
    details_url: `{cfg.server}/day/details?id=${encodeURIComponent(id)}&key={cfg.key}`,
    details_format: 'text',
    details: detailsText(used),
    html: used.map((s) => `${s.h ? `<h3>${xml(s.h)}</h3>` : ''}<p>${s.rows.map(rowHtml).join('<br/>')}</p>`).join(''),
  };
}

const notesOf = (env, settings) => String(settings.notes ?? env.NOTES ?? '').split(/[|\n]/).map(clean).filter(Boolean).slice(0, 3);

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// A full address ("Some Clinic, Some Street 1, Some City") is too long for a small screen: keep the name.
const place = (s) => clean(s).split(',')[0].slice(0, 40);

function eventRows(data, which, nowMs, tz) {
  if (data.calendar === 'off') return ['Calendar not set up.'];
  const list = eventsOnDay(data, which, nowMs);
  // an event still running from the day before shows when it ends, so it does not look like a new one
  const from = which === 'today' ? data.todayStart : data.tomorrowStart;
  const time = (e) => {
    if (e.allDay) return 'All day';
    if (e.start >= from) return fmtHm(new Date(e.start), tz);
    return e.end < from + 24 * 3600000 ? `Until ${fmtHm(new Date(e.end), tz)}` : 'All day';
  };
  const out = list.slice(0, 10).map((e) => [time(e), `${clean(e.title)}${e.location ? ` (${place(e.location)})` : ''}`]);
  if (list.length > 10) out.push(`+${list.length - 10} more`);
  if (!out.length) out.push(which === 'today' ? 'No more events today.' : 'No events.');
  if (data.calendar === 'error') {
    if (!list.length) return ['(The calendar could not be loaded.)'];
    out.push('(Part of the calendar could not be loaded.)');
  }
  return out;
}

// "7 days overdue", or the deadline: "due Mon 14 Dec". Both dates are plain YYYY-MM-DD days.
export function dueText(due, today) {
  if (!due) return 'no deadline';
  const at = Date.parse(`${due}T00:00:00Z`);
  const days = Math.round((at - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `due ${new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(at).replace(',', '')}`;
}

// Tasks grouped by when they are due, each with its deadline or how late it is.
function taskSections(data) {
  if (data.tasksStatus === 'off') return [{ h: 'Tasks', rows: ['Tasks not set up.'] }];
  const shown = data.tasks.slice(0, 8);
  const dash = (t) => `- ${clean(t.title)} (${dueText(t.due, data.todayYmd)})`;
  const out = [
    { h: 'Overdue', rows: shown.filter((t) => t.due && t.due < data.todayYmd).map(dash) },
    { h: 'Due today', rows: shown.filter((t) => t.due === data.todayYmd).map(dash) },
    { h: 'Next', rows: shown.filter((t) => !t.due || t.due > data.todayYmd).map(dash) },
  ];
  const tail = [];
  if (data.tasks.length > 8) tail.push(`+${data.tasks.length - 8} more`);
  if (!data.tasks.length && data.tasksStatus !== 'error') tail.push('All tasks done.');
  if (data.tasksStatus === 'error') tail.push('(Tasks could not be loaded.)');
  return [...out, { rows: tail }];
}

// The city and reader of the last sleep screen (chosen in the plugin's settings); wrangler.toml until there is one.
async function placeOf(env) {
  const s = (await loadStatus(env)) || {};
  return {
    lat: num(s.lat, num(env.DEFAULT_LAT, -6.1783)),
    lon: num(s.lon, num(env.DEFAULT_LON, 106.6319)),
    city: clean(s.city || env.DEFAULT_CITY || ''),
    device: panel(s.device) || panel(env.DEVICE) || panel('x3'),
  };
}

// A source that is down is answered with the last good copy; say so instead of showing it as current.
function freshness(now, tz, ...data) {
  const at = data.map((d) => d && d.staleAt).filter(Boolean);
  if (!at.length) return { author: `As of ${fmtHm(now, tz)}`, note: [] };
  const since = fmtHm(new Date(Math.min(...at)), tz);
  return { author: `Old data from ${since}`, note: [{ rows: [`Could not refresh: this is the copy from ${since}.`] }] };
}

async function load(env, { tz, now, fetchImpl, weather: wantWeather, events, tasks }) {
  const p = localParts(now, tz);
  const { lat, lon } = await placeOf(env);
  const [weather, agenda] = await Promise.all([
    wantWeather
      ? cached(env, `wx:${lat.toFixed(2)},${lon.toFixed(2)},${tz}`, WEATHER_SECONDS, () => fetchWeather({ lat, lon, tz, fetchImpl })).catch(() => null)
      : null,
    events || tasks
      ? cached(env, `ag:${events ? 'e' : ''}${tasks ? 't' : ''}:${tz}:${ymd(p.year, p.month, p.day)}`, AGENDA_SECONDS,
          () => loadAgenda({ env, tz, now, fetchImpl, needEvents: events, needTasks: tasks }),
          (v) => v.calendar !== 'error' && v.tasksStatus !== 'error')
      : null,
  ]);
  return { weather, agenda };
}

function weatherSections(city, w) {
  if (!w) return [{ rows: ['Weather could not be loaded.'] }];
  const S = getStrings('en');
  return [{
    h: `${city} ${w.temp}°C`.trim(),
    rows: [`${S.wmo[w.code] || ''}, feels like ${w.feels}°C`, ['High / low', `${w.hi}° / ${w.lo}°`], ['Rain', `${w.popMax}%`]],
  }];
}

async function entries(env, list, { tz, now, fetchImpl }) {
  const nowMs = now.getTime();
  const day = whenText(now, tz).split(',')[0]; // "Sat 12 Dec"
  const notes = notesOf(env, await loadSettings(env));

  if (list === 'agenda') {
    const { agenda } = await load(env, { tz, now, fetchImpl, events: true });
    const { author, note } = freshness(now, tz, agenda);
    return [
      item('ag:today', `Today, ${day}`, author, [{ rows: eventRows(agenda, 'today', nowMs, tz) }, ...note]),
      item('ag:tomorrow', 'Tomorrow', author, [{ rows: eventRows(agenda, 'tomorrow', undefined, tz) }, ...note]),
    ];
  }
  if (list === 'cheat') {
    const { weather, agenda } = await load(env, { tz, now, fetchImpl, weather: true, events: true, tasks: true });
    const { author, note } = freshness(now, tz, agenda, weather);
    const { city } = await placeOf(env);
    return [item('ch', `Cheat sheet, ${day}`, author, [ // what needs doing first, weather last
      { h: 'Today', rows: eventRows(agenda, 'today', nowMs, tz) },
      ...taskSections(agenda),
      ...weatherSections(city, weather),
      { h: 'Notes', rows: notes },
      ...note,
    ])];
  }
  if (list === 'daily') {
    const { weather } = await load(env, { tz, now, fetchImpl, weather: true });
    const { author, note } = freshness(now, tz, weather);
    const { city } = await placeOf(env);
    return [item('da', `Daily, ${day}`, author, [
      ...weatherSections(city, weather),
      { h: 'Sun', rows: weather ? [['Rise', weather.sunrise], ['Set', weather.sunset]] : [] },
      { h: 'Notes', rows: notes },
      ...note,
    ])];
  }
  if (list === 'status') {
    const s = statusItem(await loadStatus(env), now, tz);
    return [item(s.id, s.title, s.author, [{ rows: s.description.split('\n').filter(Boolean) }])];
  }
  return null;
}

// Entries that also get a picture page: the same drawing as the matching sleep screen.
const PICTURE_OF = { 'ag:today': 'agenda', ch: 'cheat', da: 'daily' };

async function picturePage(env, screen, { tz, now, fetchImpl, renderPng }) {
  const needs = { agenda: { events: true }, cheat: { weather: true, events: true, tasks: true }, daily: { weather: true } }[screen];
  const { weather, agenda } = await load(env, { tz, now, fetchImpl, ...needs });
  const settings = await loadSettings(env);
  const { city, device: { width, height } } = await placeOf(env);
  const oldAt = [weather, agenda].map((x) => x && x.staleAt).filter(Boolean);
  const svg = buildSvg({
    screen, width, height, now, tz, lang: 'en', city, weather, agenda,
    stale: oldAt.length ? `Old: ${fmtHm(new Date(Math.min(...oldAt)), tz)}` : '',
    notes: notesOf(env, settings), show: (settings.sections && settings.sections[screen]) || {},
  });
  return renderPng(svg, width, height);
}

// `body` is XHTML, or a list of plain lines (one paragraph each).
export async function textEpub(title, body, now, picture = null) {
  const html = Array.isArray(body) ? body.filter(Boolean).map((l) => `<p>${xml(l)}</p>`).join('') : body;
  const text = { title, body: `<h1>${xml(title)}</h1>${html}` };
  const epub = await buildEpub({
    id: 'my-day', title, author: 'CrossPoint Daily', source: 'about:my-day', rights: 'Generated by your own Worker.',
    chapters: picture ? [{ title: 'Picture', body: `<p><img src="page.png" alt="${xml(title)}"/></p>` }, { ...text, title: 'Text' }] : [text],
    images: picture ? [{ name: 'page.png', data: picture }] : [],
    modified: now.toISOString().replace(/\.\d+Z$/, 'Z'),
  });
  return new Response(epub, { headers: { 'Content-Type': 'application/epub+zip', 'Content-Length': String(epub.byteLength), 'Cache-Control': 'no-store, no-transform' } });
}

const LIST_OF = { ag: 'agenda', ch: 'cheat', da: 'daily' };

export async function handleDay(request, env, url, { fetchImpl = fetch, now = new Date(), renderPng = null } = {}) {
  const tz = env.DEFAULT_TZ || 'Asia/Jakarta';
  const route = url.pathname.replace(/\/+$/, '');
  try {
    if (route === '/day/lists') return json({ lists: LISTS });

    if (route === '/day/list') {
      const items = await entries(env, url.searchParams.get('list') || 'agenda', { tz, now, fetchImpl });
      return items ? json({ items: items.map(({ html, details, ...rest }) => rest) }) : json({ items: [], error: 'Unknown list' }, 404);
    }

    if (route === '/day/file' || route === '/day/details') {
      const id = url.searchParams.get('id') || '';
      const list = id === STATUS_ID ? 'status' : LIST_OF[id.split(':')[0]];
      const found = list && (await entries(env, list, { tz, now, fetchImpl })).find((x) => x.id === id);
      if (!found) return json({ error: 'Not found' }, 404);
      if (route === '/day/details') return new Response(found.details, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
      let picture = null;
      if (renderPng && PICTURE_OF[id]) {
        try {
          picture = await picturePage(env, PICTURE_OF[id], { tz, now, fetchImpl, renderPng });
        } catch (err) { // the text is still worth having
          console.warn('my day picture failed:', err && err.message);
        }
      }
      return textEpub(found.title, found.html, now, picture);
    }
  } catch (err) {
    console.error('my day failed:', err && err.stack ? err.stack : err);
    return json({ error: 'Could not load that right now' }, 502);
  }
  return json({ error: 'Not found' }, 404);
}
