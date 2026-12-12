// "Sleep screen status": the Worker notes every real sleep picture it makes (KV key status:last) and shows it in the
// plugin menu on the reader (Home > Plugins > Today read > Sleep screen status). Opening the list again shows the newest.

import { localParts } from './common.js';

export const KEY = 'status:last';
export const STATUS_ID = 's:status';

export async function recordStatus(env, info) {
  if (!env.WP_STORE) return;
  try {
    await env.WP_STORE.put(KEY, JSON.stringify(info));
  } catch (err) {
    console.warn('status not saved:', err && err.message);
  }
}

export async function loadStatus(env) {
  if (!env.WP_STORE) return null;
  try {
    const s = await env.WP_STORE.get(KEY, { type: 'json' });
    return s && s.at ? s : null;
  } catch {
    return null;
  }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

/** "Sat 12 Dec, 10:09" in the reader's time zone */
export function whenText(date, tz) {
  const p = localParts(date, tz);
  return `${DAYS[p.weekday]} ${p.day} ${MONTHS[p.month - 1]}, ${pad(p.hour)}:${pad(p.minute)}`;
}

export function agoText(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${m % 60} min ago`;
  return `${Math.floor(h / 24)} days ago`;
}

const SRC = { ok: 'fresh', old: 'could not refresh, the last good copy was used', error: 'could not be loaded, an older or empty version was used', off: 'not set up', none: 'not used on this screen' };

/** Lines of text for the reader (title, short line, details). */
export function describeStatus(status, now, tz) {
  if (!status) {
    return {
      title: 'Sleep screen status',
      author: 'No sleep screen fetched yet',
      lines: ['The reader has not fetched a sleep screen yet.', 'The next time it goes to sleep it will, and this page will show when.'],
    };
  }
  const at = new Date(status.at);
  const ago = agoText(now.getTime() - at.getTime());
  const lines = [
    `Last sleep screen: ${whenText(at, tz)} (${ago}).`,
    `Screen shown: ${status.screen}${status.wallpaper ? ` (${status.wallpaper})` : ''}.`,
    `Weather: ${SRC[status.weather] || status.weather}.`,
    `Calendar: ${SRC[status.calendar] || status.calendar}.`,
    `Tasks: ${SRC[status.tasks] || status.tasks}.`,
    'A new picture is fetched every time the reader goes to sleep. Open this list again to see the newest time.',
  ];
  return { title: 'Sleep screen status', author: `Updated ${whenText(at, tz)} | ${status.screen}`, lines };
}

export function statusItem(status, now, tz) {
  const d = describeStatus(status, now, tz);
  return { id: STATUS_ID, title: d.title, author: d.author.slice(0, 70), description: d.lines.join('\n') };
}
