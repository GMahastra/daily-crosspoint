// Guessing is rate limited, logout ends the session, and the Worker's logs and preview addresses cannot leak the key.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allowed } from '../src/limit.js';
import { handleAdmin } from '../src/admin/handler.js';

// a limiter that allows `n` calls per key, like the Cloudflare binding
const limiter = (n) => { const seen = new Map(); return { seen, limit: async ({ key }) => { seen.set(key, (seen.get(key) || 0) + 1); return { success: seen.get(key) <= n }; } }; };
const from = (ip) => new Request('https://w.test/x', { headers: { 'CF-Connecting-IP': ip } });

const l = limiter(2);
assert.ok(await allowed(l, from('1.1.1.1')));
assert.ok(await allowed(l, from('1.1.1.1')));
assert.ok(!(await allowed(l, from('1.1.1.1'))), 'third call from one address is refused');
assert.ok(await allowed(l, from('2.2.2.2')), 'another address is not affected');
assert.ok(await allowed(undefined, from('1.1.1.1')), 'no binding (tests, old setups): not limited');
assert.ok(await allowed({ limit: async () => { throw new Error('down'); } }, from('1.1.1.1')), 'a broken limiter must not lock the reader out');

class FakeKV {
  constructor() { this.m = new Map(); }
  async get(k, o) { const v = this.m.get(k); return v === undefined ? null : (o && o.type === 'json' ? JSON.parse(v) : v); }
  async put(k, v) { this.m.set(k, v); }
  async delete(k) { this.m.delete(k); }
}
const env = { ADMIN_PASSWORD: 'pw', WP_STORE: new FakeKV(), LOGIN_LIMIT: limiter(3) };
const call = (path, init = {}) => handleAdmin(new Request('https://w.test' + path, init), env, new URL('https://w.test' + path), { coreSource: '', appSource: '' });
const login = (pw) => call('/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `password=${pw}` });
const list = (cookie) => call('/admin/api/list', { headers: { Cookie: cookie } });

const cookie = (await login('pw')).headers.get('Set-Cookie').split(';')[0];
assert.equal((await list(cookie)).status, 200);

// logout without a session changes nothing (otherwise anyone could sign the owner out)
await call('/admin/logout', { method: 'POST' });
assert.equal((await list(cookie)).status, 200);
// logout ends the session, also for a copy of the cookie
await call('/admin/logout', { method: 'POST', headers: { Cookie: cookie } });
assert.equal((await list(cookie)).status, 401);
const again = (await login('pw')).headers.get('Set-Cookie').split(';')[0];
assert.equal((await list(again)).status, 200, 'a new login works');

// the fourth attempt in the window is refused, even with the right password
assert.equal((await login('nope')).status, 401);
const limited = await login('pw');
assert.equal(limited.status, 429);
assert.ok(!limited.headers.get('Set-Cookie'));

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8').replace(/\r/g, '');
assert.match(toml, /^preview_urls = false$/m);
assert.match(toml, /^\[observability\.logs\]\n(?:.*\n)*?invocation_logs = false$/m, 'request lines hold ?key=, so they are not stored');
for (const name of ['KEY_LIMIT', 'LOGIN_LIMIT']) assert.match(toml, new RegExp(`^\\[\\[ratelimits\\]\\]\\nname = "${name}"$`, 'm'));
assert.match(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), /allowed\(env\.KEY_LIMIT, request\)/);

console.log('security: all assertions passed');
