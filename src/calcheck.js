// "Check calendar sync" on /admin: reads every link in CAL_ICS_URLS right now and says what each one holds, so a
// missing or wrong link can be told apart from a calendar that has not published a new event yet.
// Only the host name of a link is ever returned: the rest of it is a secret.

import { icsEntries, readIcs, dayStarts } from './data.js';

export const CHECK_DAYS = 7; // days after today
export const MAX_SHOWN = 40;

export async function checkCalendars({ env, tz, now, fetchImpl = fetch }) {
  const w = dayStarts(now, tz);
  const winStart = w.today;
  const winEnd = w.today + (CHECK_DAYS + 1) * 86400000;
  const when = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });

  const links = await Promise.all(icsEntries(env).map(async (url, i) => {
    let host = '?';
    try { host = new URL(url).host; } catch { /* not an address */ }
    const link = { n: i + 1, host, ok: false, problem: '', total: 0, events: [] };
    if (i >= 5) return { ...link, problem: 'Ignored: only the first 5 links are read.' };
    if (!/^https:\/\//i.test(url)) return { ...link, problem: 'Ignored: a link must start with https:// (or webcal://).' };
    try {
      const events = (await readIcs(url, { tz, winStart, winEnd, fetchImpl, fresh: true })).sort((a, b) => a.start - b.start);
      return {
        ...link, ok: true, total: events.length,
        events: events.slice(0, MAX_SHOWN).map((e) => ({ when: e.allDay ? `${day.format(e.start)}, all day` : when.format(e.start), title: e.title })),
      };
    } catch (err) {
      const msg = String((err && err.message) || '');
      const problem = /not return a calendar/.test(msg) ? 'The link answers, but it is not a calendar (not a calendar file). Use the ICS link, not the HTML one.'
        : /^ICS HTTP (\d+)/.test(msg) ? `The calendar server refused it (HTTP ${msg.match(/\d+/)[0]}).`
          : 'The link could not be opened.';
      return { ...link, problem };
    }
  }));
  return { checkedAt: when.format(now), days: CHECK_DAYS, links };
}
