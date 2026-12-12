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

/** @param {{weekday:number, hour:string|number}} local  weekday 0=Sunday */
export function pickScreen(scheduleText, local) {
  const hour = Number(local.hour);
  for (const r of parseSchedule(scheduleText)) {
    if (r.days && !r.days.has(local.weekday)) continue;
    const inside = r.from <= r.to ? hour >= r.from && hour < r.to : hour >= r.from || hour < r.to;
    if (inside) return r.screen;
  }
  return 'daily';
}
