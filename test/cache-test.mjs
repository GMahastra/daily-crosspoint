// KV cache helpers: data is reused until it is old, the last good copy is the fallback, a broken KV never breaks a request.
import assert from 'node:assert/strict';
import { cached, getPicture, putPicture, hashKey, KEEP_OLD_SECONDS } from '../src/cache.js';

class FakeKV {
  constructor() { this.m = new Map(); this.puts = []; }
  async get(k, o) { const v = this.m.get(k); return v === undefined ? null : (o && o.type === 'json' ? JSON.parse(v.value) : v.value); }
  async getWithMetadata(k) { const v = this.m.get(k); return v ? { value: v.value, metadata: v.metadata } : { value: null, metadata: null }; }
  async put(k, value, opts = {}) { this.puts.push({ k, opts }); this.m.set(k, { value, metadata: opts.metadata }); }
}
const env = { WP_STORE: new FakeKV() };
let clock = 1_000_000;
const now = () => clock;

// stored once, reused while young
let calls = 0;
const load = async () => { calls++; return { temp: 29, n: calls }; };
assert.deepEqual(await cached(env, 'wx:a', 1800, load, undefined, now), { temp: 29, n: 1 });
clock += 10 * 60_000;
assert.deepEqual(await cached(env, 'wx:a', 1800, load, undefined, now), { temp: 29, n: 1 });
assert.equal(calls, 1);
assert.equal(env.WP_STORE.puts[0].opts.expirationTtl, KEEP_OLD_SECONDS, 'kept for a day so it can be the fallback');
// old: loads again
clock += 25 * 60_000;
assert.deepEqual(await cached(env, 'wx:a', 1800, load, undefined, now), { temp: 29, n: 2 });
await cached(env, 'wx:b', 1800, load, undefined, now);
assert.equal(calls, 3);

// the source is down: the last good copy comes back, marked with when it was made
const goodAt = clock;
clock += 40 * 60_000;
const down = async () => { throw new Error('Open-Meteo HTTP 503'); };
const old = await cached(env, 'wx:a', 1800, down, undefined, now);
assert.equal(old.n, 2);
assert.equal(old.staleAt, goodAt);
// and it is still the stale one next time (the fallback is not re-saved as fresh)
assert.equal((await cached(env, 'wx:a', 1800, down, undefined, now)).staleAt, goodAt);

// a result with a failed source is not kept; the last good copy wins over it
const keep = (v) => v.calendar !== 'error';
assert.deepEqual(await cached(env, 'ag:x', 300, async () => ({ calendar: 'ok', n: 1 }), keep, now), { calendar: 'ok', n: 1 });
clock += 6 * 60_000;
const fb = await cached(env, 'ag:x', 300, async () => ({ calendar: 'error' }), keep, now);
assert.equal(fb.calendar, 'ok');
assert.ok(fb.staleAt);
// with no older copy the refused result is returned as it is, and an error is passed on
assert.deepEqual(await cached(env, 'ag:none', 300, async () => ({ calendar: 'error' }), keep, now), { calendar: 'error' });
assert.equal(await env.WP_STORE.get('cache:ag:none'), null);
await assert.rejects(cached(env, 'boom', 300, async () => { throw new Error('down'); }, undefined, now), /down/);

// no KV at all: works, just without a cache
let n = 0;
await cached({}, 'k', 300, async () => ++n);
await cached({}, 'k', 300, async () => ++n);
assert.equal(n, 2);

// a KV that throws never breaks the request
const broken = { WP_STORE: { get: async () => { throw new Error('kv down'); }, put: async () => { throw new Error('kv down'); }, getWithMetadata: async () => { throw new Error('kv down'); } } };
assert.deepEqual(await cached(broken, 'k', 300, async () => ({ v: 1 })), { v: 1 });
assert.equal(await getPicture(broken, 'p'), null);
await putPicture(broken, 'p', new Uint8Array(3), {});

// pictures keep their bytes and their data-source status
const bytes = new Uint8Array([66, 77, 1, 2, 3]);
assert.equal(await getPicture(env, 'abc'), null);
await putPicture(env, 'abc', bytes, { weather: 'ok', calendar: 'none', tasks: 'none' });
const hit = await getPicture(env, 'abc');
assert.deepEqual(new Uint8Array(hit.body), bytes);
assert.deepEqual(hit.meta, { weather: 'ok', calendar: 'none', tasks: 'none' });
assert.equal(env.WP_STORE.puts.at(-1).opts.expirationTtl, 300);

// keys differ when anything differs, and are stable
assert.equal(hashKey('a'), hashKey('a'));
assert.notEqual(hashKey('a'), hashKey('b'));
assert.match(hashKey('x'), /^[0-9a-f]{8}$/);

console.log('cache-test: all assertions passed');
