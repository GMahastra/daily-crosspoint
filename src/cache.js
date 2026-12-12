// Short-lived server-side cache in Workers KV (binding WP_STORE), so a sleep screen does not call Open-Meteo, Google or
// the calendar feeds every time. Cloudflare's edge cache does not work on *.workers.dev, so KV is used instead.
//   cache:<name>   JSON value, expires by itself (KV expirationTtl; the minimum KV allows is 60 s)
//   pic:<hash>     finished picture bytes, with the data-source status as metadata
// Every function is safe to call without KV and never throws: a cache problem just means "no cache".

export const WEATHER_SECONDS = 1800; // weather changes slowly
export const AGENDA_SECONDS = 300;   // calendar and tasks: new entries show up within 5 minutes
export const PICTURE_SECONDS = 300;  // finished picture

/** Small stable string hash (FNV-1a, 32 bit) as hex. Used to build cache keys, not for security. */
export function hashKey(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export const KEEP_OLD_SECONDS = 86400; // an old copy is kept this long, as the fallback when a source is down

const asOld = (rec) => (rec.value && typeof rec.value === 'object' ? { ...rec.value, staleAt: rec.at } : rec.value);

/**
 * Returns the cached value for `key` while it is younger than `seconds`, otherwise calls `load()` and stores the result.
 * The record is kept for a day. If `load()` fails (or gives a result `worthKeeping` refuses, e.g. one with a failed
 * source) and an older good copy exists, that copy is returned with `staleAt` (ms) set, so the screen can say so.
 * With no older copy, a refused result is returned as it is and a thrown error is passed on.
 */
export async function cached(env, key, seconds, load, worthKeeping = () => true, nowMs = Date.now) {
  const kv = env && env.WP_STORE;
  let rec = null;
  if (kv) {
    try {
      const r = await kv.get(`cache:${key}`, { type: 'json' });
      if (r && typeof r === 'object' && typeof r.at === 'number' && 'value' in r) rec = r;
    } catch (err) {
      console.warn('cache read failed:', err && err.message);
    }
  }
  if (rec && nowMs() - rec.at < seconds * 1000) return rec.value;

  let value;
  try {
    value = await load();
  } catch (err) {
    if (rec) return asOld(rec);
    throw err;
  }
  if (value === null || value === undefined) return rec ? asOld(rec) : value;
  if (!worthKeeping(value)) return rec ? asOld(rec) : value;
  if (kv) {
    try {
      await kv.put(`cache:${key}`, JSON.stringify({ at: nowMs(), value }), { expirationTtl: KEEP_OLD_SECONDS });
    } catch (err) {
      console.warn('cache write failed:', err && err.message);
    }
  }
  return value;
}

export async function getPicture(env, key) {
  if (!env || !env.WP_STORE) return null;
  try {
    const r = await env.WP_STORE.getWithMetadata(`pic:${key}`, { type: 'arrayBuffer' });
    return r && r.value ? { body: r.value, meta: r.metadata || {} } : null;
  } catch (err) {
    console.warn('picture cache read failed:', err && err.message);
    return null;
  }
}

export async function putPicture(env, key, body, meta, seconds = PICTURE_SECONDS) {
  if (!env || !env.WP_STORE) return;
  try {
    await env.WP_STORE.put(`pic:${key}`, body, { expirationTtl: Math.max(60, seconds), metadata: meta });
  } catch (err) {
    console.warn('picture cache write failed:', err && err.message);
  }
}
