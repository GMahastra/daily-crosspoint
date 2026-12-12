// Wallpapers uploaded from the admin page, kept in Workers KV.
//   wp:index        JSON list [{name, uploaded}] sorted by name
//   wp:data:<name>  one binary blob: the 2-bit picture for every device, in DEVICES order, back to back

import { parseLists } from './read/wiki.js';
import { DEVICES, photoSize } from './devices.js';
import { SCREEN_NAMES, parseSchedule } from './schedule.js';

export const MAX_WALLPAPERS = 100;
export const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;

const sizes = () => Object.keys(DEVICES).map((d) => { const [w, h] = photoSize(d); return Math.ceil(w / 4) * h; });
/** Exact byte length of one stored blob. */
export const blobSize = () => sizes().reduce((a, b) => a + b, 0);

/** Splits a blob into {x3: Uint8Array, x4: Uint8Array}. Returns null if the length is wrong. */
export function splitBlob(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.length !== blobSize()) return null;
  const out = {};
  let off = 0;
  Object.keys(DEVICES).forEach((d, i) => { out[d] = bytes.subarray(off, off + sizes()[i]); off += sizes()[i]; });
  return out;
}

export async function listStored(env) {
  if (!env.WP_STORE) return [];
  try {
    const idx = await env.WP_STORE.get('wp:index', { type: 'json', cacheTtl: 60 });
    return Array.isArray(idx) ? idx.filter((e) => e && NAME_RE.test(e.name)) : [];
  } catch (err) {
    console.warn('wallpaper list failed:', err && err.message);
    return [];
  }
}

export async function loadStored(env, name) {
  if (!env.WP_STORE || !NAME_RE.test(name)) return null;
  try {
    const buf = await env.WP_STORE.get(`wp:data:${name}`, { type: 'arrayBuffer', cacheTtl: 60 });
    return buf ? splitBlob(buf) : null;
  } catch (err) {
    console.warn('wallpaper load failed:', err && err.message);
    return null;
  }
}

export async function saveStored(env, name, bytes) {
  if (!NAME_RE.test(name)) throw new Error('Bad name');
  if (bytes.byteLength !== blobSize()) throw new Error(`Expected ${blobSize()} bytes`);
  const idx = await listStoredFresh(env);
  if (!idx.some((e) => e.name === name) && idx.length >= MAX_WALLPAPERS) throw new Error(`At most ${MAX_WALLPAPERS} wallpapers`);
  const uploaded = new Date().toISOString();
  await env.WP_STORE.put(`wp:data:${name}`, bytes);
  const next = idx.filter((e) => e.name !== name).concat({ name, uploaded }).sort((a, b) => (a.name < b.name ? -1 : 1));
  await env.WP_STORE.put('wp:index', JSON.stringify(next));
  return next;
}

export async function deleteStored(env, name) {
  if (!NAME_RE.test(name)) throw new Error('Bad name');
  const idx = await listStoredFresh(env);
  const next = idx.filter((e) => e.name !== name);
  await env.WP_STORE.put('wp:index', JSON.stringify(next));
  await env.WP_STORE.delete(`wp:data:${name}`);
  return next;
}

// The admin page always reads the index without the 60 s edge cache.
async function listStoredFresh(env) {
  const idx = await env.WP_STORE.get('wp:index', { type: 'json' });
  return Array.isArray(idx) ? idx.filter((e) => e && NAME_RE.test(e.name)) : [];
}
export { listStoredFresh };

// ---------------------------------------------------------------- settings (edited on /admin)
//   cfg:settings  JSON  { schedule, mode, rotate, pin, notes, sections:{cheat:{...}, daily:{...}} }
// Anything missing falls back to the wrangler.toml value, so an empty store changes nothing.

export const SECTIONS = { cheat: ['weather', 'calendar', 'tasks', 'notes'], daily: ['weather', 'notes'] };
const ROTATE = ['day', '6h', 'hour', 'none'];

export async function loadSettings(env) {
  if (!env.WP_STORE) return {};
  try {
    const s = await env.WP_STORE.get('cfg:settings', { type: 'json', cacheTtl: 60 });
    return s && typeof s === 'object' ? s : {};
  } catch (err) {
    console.warn('settings load failed:', err && err.message);
    return {};
  }
}

export async function loadSettingsFresh(env) {
  const s = await env.WP_STORE.get('cfg:settings', { type: 'json' });
  return s && typeof s === 'object' ? s : {};
}

/** Checks the input from the admin page and returns a clean object. Throws Error with a readable message. */
export function sanitizeSettings(input) {
  if (!input || typeof input !== 'object') throw new Error('Bad settings');
  const out = {};
  if (input.schedule !== undefined) {
    const text = String(input.schedule).trim();
    if (text.length > 600) throw new Error('Schedule is too long');
    const pieces = text.split(',').filter((p) => p.trim());
    if (pieces.length > 24) throw new Error('At most 24 schedule rules');
    if (parseSchedule(text).length !== pieces.length) throw new Error('A schedule rule is not valid');
    out.schedule = pieces.map((p) => p.trim()).join(',');
  }
  if (input.mode !== undefined) {
    if (input.mode !== 'auto' && !SCREEN_NAMES.includes(input.mode)) throw new Error('Unknown screen');
    out.mode = input.mode;
  }
  if (input.rotate !== undefined) {
    if (!ROTATE.includes(input.rotate)) throw new Error('Unknown rotation');
    out.rotate = input.rotate;
  }
  if (input.pin !== undefined) {
    const pin = String(input.pin);
    if (pin && !NAME_RE.test(pin)) throw new Error('Bad picture name');
    out.pin = pin;
  }
  if (input.notes !== undefined) {
    const lines = String(input.notes).split(/[|\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 3);
    if (lines.some((l) => l.length > 120)) throw new Error('A note line is too long (120 characters at most)');
    out.notes = lines.join('\n');
  }
  if (input.readLists !== undefined) {
    const lines = String(input.readLists).split('\n').map((x) => x.trim()).filter(Boolean);
    if (lines.length > 12) throw new Error('At most 12 topic lists');
    if (lines.join('\n').length > 4000) throw new Error('The topic lists are too long');
    const bad = lines.findIndex((l) => !parseLists(l).length);
    if (bad >= 0) throw new Error(`Topic line ${bad + 1} must be: Title | wikipedia or wikivoyage | term; term`);
    out.readLists = lines.join('\n');
  }
  if (input.sections !== undefined) {
    out.sections = {};
    for (const [screen, flags] of Object.entries(SECTIONS)) {
      const given = (input.sections && input.sections[screen]) || {};
      out.sections[screen] = {};
      for (const f of flags) out.sections[screen][f] = given[f] === undefined ? true : !!given[f];
    }
  }
  return out;
}

// The admin form sends every field. Storing a value equal to the wrangler.toml default would freeze it, so that a
// later edit there had no effect; such values are left out.
function dropDefaults(clean, env) {
  const same = (key, value) => {
    if (value === undefined) return false;
    try { return sanitizeSettings({ [key]: value })[key] === clean[key]; } catch { return false; }
  };
  const rules = (text) => JSON.stringify(parseSchedule(String(text || '')));
  const out = { ...clean };
  if (out.mode === 'auto') delete out.mode;
  if (out.schedule !== undefined && rules(out.schedule) === rules(env.SCHEDULE)) delete out.schedule;
  if (same('rotate', env.WALLPAPER_ROTATE || 'day')) delete out.rotate;
  if (same('pin', env.WALLPAPER || '')) delete out.pin;
  if (same('notes', env.NOTES || '')) delete out.notes;
  if (same('readLists', env.READ_LISTS || '')) delete out.readLists;
  if (out.sections && Object.values(out.sections).every((flags) => Object.values(flags).every(Boolean))) delete out.sections;
  return out;
}

export async function saveSettings(env, input) {
  const clean = dropDefaults(sanitizeSettings(input), env);
  await env.WP_STORE.put('cfg:settings', JSON.stringify(clean));
  return clean;
}
