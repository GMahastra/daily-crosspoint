// Busy sign: a status the owner picks on the reader, shown as the sleep picture so colleagues can see it.
//   cfg:busy     { deskMode, messages: [{ id, label, note, icon }] }   edited on /admin
//   busy:state   { label, note, icon, setAt, until }                            set from the reader (until 0 = no end)
// Desk mode: without a status the sleep screen says "Available", so nothing private is ever on the desk.

import { fmtHm } from './common.js';

export const ICONS = ['coffee', 'headphones', 'meeting', 'moon', 'book', 'check'];
export const MINUTES = [10, 20, 30, 40, 50, 60, 120, 0]; // chosen on the reader after the message; 0 = no end
export const MAX_MESSAGES = 8;
export const MAX_LABEL = 14;
export const MAX_NOTE = 40;

export const DEFAULT_MESSAGES = [
  { id: 'm1', label: 'BUSY', note: 'Deep in something. Message me.', icon: 'coffee' },
  { id: 'm2', label: 'FOCUS', note: 'Headphones on. Ping me later.', icon: 'headphones' },
  { id: 'm3', label: 'IN A MEETING', note: "I'll be back soon.", icon: 'meeting' },
  { id: 'm4', label: 'ON A BREAK', note: 'Back in a little while.', icon: 'coffee' },
  { id: 'm5', label: 'DEEP WORK', note: 'Please only if it is urgent.', icon: 'moon' },
];

export const AVAILABLE_SIGN = { icon: 'check', label: 'AVAILABLE', note: 'Come say hi.', back: '', set: '' };

export const durationText = (m) => (!m ? 'until turned off' : m < 60 ? `${m} min` : m === 60 ? '1 hour' : `${m / 60} hours`);

const oneLine = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Checks the admin page's input and returns a clean config. Throws Error with a readable message. */
export function sanitizeBusy(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.messages)) throw new Error('Bad input');
  if (input.messages.length > MAX_MESSAGES) throw new Error(`At most ${MAX_MESSAGES} messages`);
  const used = new Set();
  const messages = input.messages.map((m, i) => {
    const label = oneLine(m && m.label, 200);
    const note = oneLine(m && m.note, 200);
    if (!label) throw new Error(`Message ${i + 1} needs a heading`);
    if (label.length > MAX_LABEL) throw new Error(`Heading ${i + 1} is too long (${MAX_LABEL} characters at most)`);
    if (note.length > MAX_NOTE) throw new Error(`Line ${i + 1} is too long (${MAX_NOTE} characters at most)`);
    if (!ICONS.includes(m.icon)) throw new Error(`Message ${i + 1}: unknown icon`);
    let id = /^m[0-9]{1,3}$/.test(m.id || '') && !used.has(m.id) ? m.id : '';
    for (let n = 1; !id; n++) if (!used.has(`m${n}`) && !input.messages.some((x) => x && x.id === `m${n}`)) id = `m${n}`;
    used.add(id);
    return { id, label, note, icon: m.icon };
  });
  return { deskMode: !!input.deskMode, messages };
}

export async function loadBusyConfig(env) {
  const c = env.WP_STORE ? await env.WP_STORE.get('cfg:busy', { type: 'json' }) : null;
  return c && Array.isArray(c.messages) ? { deskMode: !!c.deskMode, messages: c.messages } : { deskMode: false, messages: DEFAULT_MESSAGES };
}

export async function saveBusyConfig(env, input) {
  const clean = sanitizeBusy(input);
  await env.WP_STORE.put('cfg:busy', JSON.stringify(clean));
  return clean;
}

/** The status in force right now, or null (none, or its time is over). */
export async function loadBusyState(env, now = new Date()) {
  const s = env.WP_STORE ? await env.WP_STORE.get('busy:state', { type: 'json' }) : null;
  if (!s || !s.label) return null;
  return s.until && s.until <= now.getTime() ? null : s;
}

export async function setBusy(env, message, minutes, now = new Date()) {
  const state = {
    label: message.label, note: message.note, icon: message.icon,
    setAt: now.getTime(), until: minutes ? now.getTime() + minutes * 60000 : 0,
  };
  await env.WP_STORE.put('busy:state', JSON.stringify(state));
  return state;
}

export async function clearBusy(env) {
  await env.WP_STORE.delete('busy:state');
}

export const signFor = (state, tz) => ({
  icon: state.icon, label: state.label, note: state.note,
  back: state.until ? `Back around ${fmtHm(new Date(state.until), tz)}` : '',
  set: `set at ${fmtHm(new Date(state.setAt), tz)}`,
});

/**
 * What the sleep screen must show instead of the usual screens: a busy sign, the Available sign (desk mode), or null
 * (behave as usual). If storage cannot be read, the Available sign is shown so nothing private appears by accident.
 */
export async function currentSign(env, now, tz) {
  if (!env.WP_STORE) return null;
  try {
    const state = await loadBusyState(env, now);
    if (state) return { screen: 'busy', sign: signFor(state, tz) };
    return (await loadBusyConfig(env)).deskMode ? { screen: 'available', sign: AVAILABLE_SIGN } : null;
  } catch (err) {
    console.warn('busy state failed:', err && err.message);
    return { screen: 'available', sign: AVAILABLE_SIGN };
  }
}
