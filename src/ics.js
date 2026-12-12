// Minimal iCalendar (.ics) reader for Outlook "published calendar" links and Google
// "secret address in iCal format" links.
//
// Supported: DTSTART/DTEND (UTC, TZID, floating, all-day), DURATION, SUMMARY, LOCATION, STATUS,
// RRULE (DAILY, WEEKLY, MONTHLY, YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH),
// EXDATE, and edited single occurrences (RECURRENCE-ID).
// Not supported: BYSETPOS, RDATE, BYWEEKNO, BYYEARDAY, and custom VTIMEZONE rules (a TZID is
// resolved by name through the standard time zone database).

const DAY = 86400000;

// Outlook writes Windows time zone names. Map the common ones to IANA names.
const WINDOWS_TZ = {
  UTC: 'UTC',
  'SE Asia Standard Time': 'Asia/Jakarta',
  'Singapore Standard Time': 'Asia/Singapore',
  'China Standard Time': 'Asia/Shanghai',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'Korea Standard Time': 'Asia/Seoul',
  'India Standard Time': 'Asia/Kolkata',
  'Taipei Standard Time': 'Asia/Taipei',
  'W. Australia Standard Time': 'Australia/Perth',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Romance Standard Time': 'Europe/Paris',
  'Central European Standard Time': 'Europe/Warsaw',
  'Russian Standard Time': 'Europe/Moscow',
  'Arab Standard Time': 'Asia/Riyadh',
  'Arabian Standard Time': 'Asia/Dubai',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
};

export function mapTz(name, fallback) {
  if (!name) return fallback;
  const n = String(name).replace(/^"|"$/g, '');
  if (WINDOWS_TZ[n]) return WINDOWS_TZ[n];
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: n });
    return n;
  } catch {
    return fallback;
  }
}

// ---------- time zone arithmetic ----------

const dtfCache = new Map();
function dtf(tz) {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    dtfCache.set(tz, f);
  }
  return f;
}

// Offset (local minus UTC) in ms for an instant.
export function tzOffsetMs(utcMs, tz) {
  if (tz === 'UTC') return 0;
  const p = Object.fromEntries(dtf(tz).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

// Local wall clock time in `tz` -> UTC milliseconds.
export function zonedToUtc(y, m, d, h, mi, s, tz) {
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  if (tz === 'UTC') return guess;
  const t1 = guess - tzOffsetMs(guess, tz);
  return guess - tzOffsetMs(t1, tz);
}

// ---------- parsing ----------

function splitProp(line) {
  // NAME;PARAM=value;PARAM="quoted:value":VALUE
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ':' && !inQuote) { colon = i; break; }
  }
  if (colon < 0) return null;
  const left = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = [];
  let cur = '';
  inQuote = false;
  for (const c of left) {
    if (c === '"') inQuote = !inQuote;
    if (c === ';' && !inQuote) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  const name = parts.shift().toUpperCase();
  const params = {};
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

function unescapeText(v) {
  return String(v)
    .replace(/\\[nN]/g, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function parseDateValue(value) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(value).trim());
  if (!m) return null;
  return {
    y: +m[1], m: +m[2], d: +m[3],
    h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, s: m[6] ? +m[6] : 0,
    dateOnly: m[4] === undefined,
    utc: m[7] === 'Z',
  };
}

function toMs(dt, tzid, defaultTz) {
  if (dt.dateOnly) return zonedToUtc(dt.y, dt.m, dt.d, 0, 0, 0, defaultTz);
  if (dt.utc) return Date.UTC(dt.y, dt.m - 1, dt.d, dt.h, dt.mi, dt.s);
  return zonedToUtc(dt.y, dt.m, dt.d, dt.h, dt.mi, dt.s, mapTz(tzid, defaultTz));
}

function parseDuration(v) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(String(v).trim());
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const ms = (+(m[2] || 0) * 7 + +(m[3] || 0)) * DAY + +(m[4] || 0) * 3600000 + +(m[5] || 0) * 60000 + +(m[6] || 0) * 1000;
  return sign * ms;
}

function parseRrule(v) {
  const r = {};
  for (const part of String(v).split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) r[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  const byday = (r.BYDAY || '').split(',').filter(Boolean).map((s) => {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(s.trim().toUpperCase());
    return m ? { n: m[1] ? parseInt(m[1], 10) : 0, wd: WD[m[2]] } : null;
  }).filter(Boolean);
  const ints = (s) => (s || '').split(',').filter(Boolean).map((x) => parseInt(x, 10)).filter(Number.isFinite);
  return {
    freq: (r.FREQ || '').toUpperCase(),
    interval: Math.max(1, parseInt(r.INTERVAL || '1', 10) || 1),
    count: r.COUNT ? parseInt(r.COUNT, 10) : null,
    until: r.UNTIL || null,
    byday,
    bymonthday: ints(r.BYMONTHDAY),
    bymonth: ints(r.BYMONTH),
  };
}

function unfold(text) {
  return String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
}

export function parseVevents(text) {
  const events = [];
  let cur = null;
  let alarmDepth = 0;
  for (const raw of unfold(text)) {
    if (!raw) continue;
    const line = raw.trimEnd();
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; alarmDepth = 0; continue; }
    if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (line === 'BEGIN:VALARM') { alarmDepth++; continue; }
    if (line === 'END:VALARM') { alarmDepth = Math.max(0, alarmDepth - 1); continue; }
    if (alarmDepth) continue;
    const p = splitProp(line);
    if (!p) continue;
    switch (p.name) {
      case 'UID': cur.uid = p.value; break;
      case 'SUMMARY': cur.title = unescapeText(p.value); break;
      case 'LOCATION': cur.location = unescapeText(p.value); break;
      case 'STATUS': cur.status = p.value.toUpperCase(); break;
      case 'DTSTART': cur.dtstart = { dt: parseDateValue(p.value), tzid: p.params.TZID }; break;
      case 'DTEND': cur.dtend = { dt: parseDateValue(p.value), tzid: p.params.TZID }; break;
      case 'DURATION': cur.duration = parseDuration(p.value); break;
      case 'RRULE': cur.rrule = parseRrule(p.value); break;
      case 'EXDATE':
        for (const v of p.value.split(',')) {
          const dt = parseDateValue(v);
          if (dt) cur.exdates.push({ dt, tzid: p.params.TZID });
        }
        break;
      case 'RECURRENCE-ID': cur.recurrenceId = { dt: parseDateValue(p.value), tzid: p.params.TZID }; break;
      default: break;
    }
  }
  return events;
}

// ---------- expansion ----------

function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function makeMatcher(rule, sy, sm, sd) {
  const startDay = Date.UTC(sy, sm - 1, sd);
  const startWd = new Date(startDay).getUTCDay();
  const mondayOffset = (startWd + 6) % 7; // days from Monday to the start day

  const dayMatch = (y, m, d, wd) => {
    const dim = daysInMonth(y, m);
    if (rule.bymonthday.length) return rule.bymonthday.some((x) => (x > 0 ? x === d : dim + x + 1 === d));
    if (rule.byday.length) {
      return rule.byday.some(({ n, wd: w }) => {
        if (w !== wd) return false;
        if (n === 0) return true;
        if (n > 0) return Math.ceil(d / 7) === n;
        return Math.ceil((dim - d + 1) / 7) === -n;
      });
    }
    return d === sd;
  };

  return (dayMs) => {
    const t = new Date(dayMs);
    const y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, d = t.getUTCDate(), wd = t.getUTCDay();
    const diff = Math.round((dayMs - startDay) / DAY);
    if (diff < 0) return false;
    switch (rule.freq) {
      case 'DAILY':
        if (diff % rule.interval) return false;
        return rule.byday.length ? rule.byday.some((b) => b.wd === wd) : true;
      case 'WEEKLY': {
        const week = Math.floor((diff + mondayOffset) / 7);
        if (week % rule.interval) return false;
        const days = rule.byday.length ? rule.byday.map((b) => b.wd) : [startWd];
        return days.includes(wd);
      }
      case 'MONTHLY': {
        const months = (y - sy) * 12 + (m - sm);
        if (months < 0 || months % rule.interval) return false;
        return dayMatch(y, m, d, wd);
      }
      case 'YEARLY': {
        const years = y - sy;
        if (years < 0 || years % rule.interval) return false;
        const months = rule.bymonth.length ? rule.bymonth : [sm];
        return months.includes(m) && dayMatch(y, m, d, wd);
      }
      default:
        return false;
    }
  };
}

/**
 * Parse ICS text and return the events overlapping [winStart, winEnd).
 * @returns {{start:number,end:number,allDay:boolean,title:string,location:string}[]} times in UTC ms
 */
export function parseIcs(text, { tz, winStart, winEnd }) {
  const raw = parseVevents(text);

  // Edited occurrences replace the matching occurrence of their series.
  const overridden = new Map();
  for (const e of raw) {
    if (e.recurrenceId && e.recurrenceId.dt && e.uid) {
      const set = overridden.get(e.uid) || new Set();
      set.add(toMs(e.recurrenceId.dt, e.recurrenceId.tzid, tz));
      overridden.set(e.uid, set);
    }
  }

  const out = [];
  for (const e of raw) {
    if (!e.dtstart || !e.dtstart.dt) continue;
    if (e.status === 'CANCELLED') continue;
    const sdt = e.dtstart.dt;
    const allDay = sdt.dateOnly;
    const startMs = toMs(sdt, e.dtstart.tzid, tz);
    let endMs;
    if (e.dtend && e.dtend.dt) endMs = toMs(e.dtend.dt, e.dtend.tzid, tz);
    else if (e.duration !== undefined && e.duration !== null) endMs = startMs + e.duration;
    else endMs = allDay ? zonedToUtc(sdt.y, sdt.m, sdt.d + 1, 0, 0, 0, tz) : startMs;
    const title = e.title || '';
    const location = e.location || '';
    const push = (s, en) => out.push({ start: s, end: en, allDay, title, location });

    if (!e.rrule || !e.rrule.freq) {
      const effEnd = Math.max(endMs, startMs + 60000);
      if (startMs < winEnd && effEnd > winStart) push(startMs, endMs);
      continue;
    }

    // ---- recurring series: walk calendar days in the event's own zone ----
    const rule = e.rrule;
    const zone = allDay ? tz : (sdt.utc ? 'UTC' : mapTz(e.dtstart.tzid, tz));
    const spanDays = allDay ? Math.max(1, Math.round((endMs - startMs) / DAY)) : 0;
    const durMs = Math.max(0, endMs - startMs);
    const match = makeMatcher(rule, sdt.y, sdt.m, sdt.d);
    const exMs = new Set(e.exdates.map((x) => toMs(x.dt, x.tzid, tz)));
    const skip = overridden.get(e.uid) || new Set();

    let untilMs = Infinity;
    if (rule.until) {
      const u = parseDateValue(rule.until);
      if (u) untilMs = u.dateOnly ? zonedToUtc(u.y, u.m, u.d + 1, 0, 0, 0, zone) - 1 : toMs(u, e.dtstart.tzid, tz);
    }

    const startDay = Date.UTC(sdt.y, sdt.m - 1, sdt.d);
    const horizon = winEnd + 2 * DAY;
    let day = startDay;
    if (rule.count === null) {
      // No COUNT: matching depends only on the date, so jump close to the window.
      const nearWindow = Math.floor((winStart - 2 * DAY - (spanDays + 1) * DAY - durMs) / DAY) * DAY;
      day = Math.max(startDay, nearWindow);
    }
    let produced = 0;
    for (let guard = 0; day <= horizon && guard < 366 * 40; day += DAY, guard++) {
      if (!match(day)) continue;
      const t = new Date(day);
      const y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, d = t.getUTCDate();
      const occStart = allDay ? zonedToUtc(y, m, d, 0, 0, 0, tz) : zonedToUtc(y, m, d, sdt.h, sdt.mi, sdt.s, zone);
      if (occStart > untilMs) break;
      produced++;
      if (rule.count !== null && produced > rule.count) break;
      if (exMs.has(occStart) || skip.has(occStart)) continue;
      const occEnd = allDay ? zonedToUtc(y, m, d + spanDays, 0, 0, 0, tz) : occStart + durMs;
      const effEnd = Math.max(occEnd, occStart + 60000);
      if (occStart < winEnd && effEnd > winStart) push(occStart, occEnd);
    }
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  return out;
}
