// Picks a screen for "auto" mode from the SCHEDULE setting.
//
//   SCHEDULE = "weekend@0-24:wallpaper,5-11:cheat,11-17:agenda,17-21:tasks,21-5:wallpaper"
//
// Each rule is  [days@]START-END:screen   (hours 0-24, local time; START inclusive, END exclusive;
// START greater than END wraps past midnight, e.g. 21-5).  days = mon..sun, weekdays, weekend,
// joined with +.  The first rule that matches wins; if none does, "daily" is used.

export const SCREEN_NAMES = ['daily', 'agenda', 'tasks', 'wallpaper', 'cheat'];

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function dayList(spec) {
  const out = new Set();
  for (const part of spec.toLowerCase().split('+')) {
    const p = part.trim();
    if (p === 'weekdays') [1, 2, 3, 4, 5].forEach((x) => out.add(x));
    else if (p === 'weekend') [0, 6].forEach((x) => out.add(x));
    else if (p === 'daily' || p === 'all') [0, 1, 2, 3, 4, 5, 6].forEach((x) => out.add(x));
    else if (DAYS.includes(p.slice(0, 3))) out.add(DAYS.indexOf(p.slice(0, 3)));
  }
  return out;
}

export function parseSchedule(text) {
  const rules = [];
  for (const raw of String(text || '').split(',')) {
    const m = /^\s*(?:([a-z+]+)@)?\s*(\d{1,2})\s*-\s*(\d{1,2})\s*:\s*([a-z]+)\s*$/i.exec(raw);
    if (!m) continue;
    const screen = m[4].toLowerCase();
    if (!SCREEN_NAMES.includes(screen)) continue;
    const from = Math.min(24, +m[2]), to = Math.min(24, +m[3]);
    rules.push({ days: m[1] ? dayList(m[1]) : null, from, to, screen });
  }
  return rules;
}

// which rule wins at this moment: its number from 1, or 0 when none matches
function match(rules, weekday, hour) {
  const i = rules.findIndex((r) => (!r.days || r.days.has(weekday))
    && (r.from <= r.to ? hour >= r.from && hour < r.to : hour >= r.from || hour < r.to));
  return i < 0 ? { screen: 'daily', rule: 0 } : { screen: rules[i].screen, rule: i + 1 };
}

/** @param {{weekday:number, hour:string|number}} local  weekday 0=Sunday */
export function pickScreen(scheduleText, local) {
  return match(parseSchedule(scheduleText), local.weekday, Number(local.hour)).screen;
}

/**
 * The whole week as a small table, for the summary on /admin. Days that behave the same share a column, and a new row
 * starts only where something changes. `unused` lists the rules that never win.
 */
export function weekPlan(scheduleText) {
  const rules = parseSchedule(scheduleText);
  const groups = [];
  for (const day of [1, 2, 3, 4, 5, 6, 0]) { // Monday first
    const hours = Array.from({ length: 24 }, (_, hour) => match(rules, day, hour));
    const key = JSON.stringify(hours);
    const same = groups.find((g) => g.key === key);
    if (same) same.days.push(day); else groups.push({ key, hours, days: [day] });
  }
  const rows = [];
  let last = '';
  for (let hour = 0; hour < 24; hour++) {
    const cells = groups.map((g) => g.hours[hour]);
    const key = JSON.stringify(cells);
    if (key === last) rows[rows.length - 1].to = hour + 1; else rows.push({ from: hour, to: hour + 1, cells });
    last = key;
  }
  const used = new Set(groups.flatMap((g) => g.hours.map((h) => h.rule)));
  return { groups: groups.map((g) => ({ days: g.days })), rows, unused: rules.map((_, i) => i + 1).filter((n) => !used.has(n)) };
}
