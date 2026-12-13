// Admin page: login, session cookie, upload / list / download / delete against a fake KV.
import assert from 'node:assert/strict';
import { handleAdmin } from '../src/admin/handler.js';
import { makeSession, checkSession, SESSION_SECONDS } from '../src/admin/auth.js';
import { blobSize, splitBlob, listStored, loadStored } from '../src/store.js';
import { photoSize, DEVICES } from '../src/devices.js';
import { coverResample, toneMap, ditherToIndices, packIndices, unpackIndices, placeFit, shadowLift } from '../src/wallpaper-core.browser.js';
import { sanitizeSettings, loadSettings, SECTIONS } from '../src/store.js';
import { pickScreen } from '../src/schedule.js';
import { buildSvg } from '../src/render.js';
import { demoWeather } from '../src/weather.js';
import { demoAgenda } from '../src/data.js';

class FakeKV {
  constructor() { this.m = new Map(); }
  async get(key, opts) {
    const v = this.m.get(key);
    if (v === undefined) return null;
    const type = typeof opts === 'string' ? opts : (opts && opts.type) || 'text';
    if (type === 'json') return JSON.parse(v);
    if (type === 'arrayBuffer') return v.slice(0);
    return typeof v === 'string' ? v : new TextDecoder().decode(v);
  }
  async put(key, value) { this.m.set(key, typeof value === 'string' ? value : value.slice(0)); }
  async delete(key) { this.m.delete(key); }
}

const assets = { coreSource: 'export const core = 1;', appSource: 'console.log(1);' };
const PW = 'correct horse';
const env = { ADMIN_PASSWORD: PW, WP_STORE: new FakeKV() };
const call = (path, init = {}) => handleAdmin(new Request(`https://w.example${path}`, init), env, new URL(`https://w.example${path}`), assets);

// ---- sizes
assert.equal(blobSize(), 104544 + 96000, 'blob holds x3 then x4');
assert.deepEqual(Object.keys(DEVICES), ['x3', 'x4']);
assert.equal(splitBlob(new Uint8Array(5)), null, 'wrong size rejected');
const parts = splitBlob(new Uint8Array(blobSize()));
assert.equal(parts.x3.length, 104544);
assert.equal(parts.x4.length, 96000);

// ---- session cookie
const s = await makeSession(PW, 1_000_000_000_000);
assert.ok(await checkSession(PW, s, 1_000_000_000_000 + 1000), 'valid session');
assert.ok(!(await checkSession('other', s, 1_000_000_000_000 + 1000)), 'other password rejected');
assert.ok(!(await checkSession(PW, s, 1_000_000_000_000 + (SESSION_SECONDS + 5) * 1000)), 'expired session rejected');
assert.ok(!(await checkSession(PW, s.replace(/.$/, (c) => (c === '0' ? '1' : '0')), 1_000_000_000_000)), 'tampered signature rejected');
assert.ok(!(await checkSession(PW, '', 0)) && !(await checkSession(PW, 'junk', 0)), 'junk rejected');

// ---- not configured, public scripts
let r = await handleAdmin(new Request('https://w.example/admin'), {}, new URL('https://w.example/admin'), assets);
assert.equal(r.status, 503, 'no password set');
r = await call('/admin/core.js');
assert.equal(await r.text(), assets.coreSource);
assert.match(r.headers.get('Content-Type'), /javascript/);

// ---- login
r = await call('/admin');
assert.equal(r.status, 200);
assert.match(await r.text(), /Log in/);
const form = (pw) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `password=${encodeURIComponent(pw)}` });
r = await call('/admin/login', form('nope'));
assert.equal(r.status, 401, 'wrong password');
assert.ok(!r.headers.get('Set-Cookie'));
r = await call('/admin/login', form(PW));
assert.equal(r.status, 303);
const setCookie = r.headers.get('Set-Cookie');
assert.match(setCookie, /HttpOnly/);
assert.match(setCookie, /SameSite=Strict/);
assert.match(setCookie, /Secure/);
const cookie = setCookie.split(';')[0];
const authed = (extra = {}) => ({ headers: { Cookie: cookie, ...extra } });

r = await call('/admin', authed());
assert.match(await r.text(), /Add a picture/);
assert.match(r.headers.get('Content-Security-Policy'), /script-src 'self'/);

// ---- api needs the session
r = await call('/admin/api/list');
assert.equal(r.status, 401);

r = await call('/admin/api/list', authed());
let j = await r.json();
assert.deepEqual(j.items, []);
assert.equal(j.blobSize, blobSize());
assert.deepEqual(j.devices, { x3: [528, 792], x4: [480, 800] });

// ---- upload
const blob = new Uint8Array(blobSize()).map((_, i) => i % 251);
const put = (name, body, headers = { 'X-Admin': '1' }) => call(`/admin/api/wallpaper/${name}`, { method: 'PUT', headers: { Cookie: cookie, ...headers }, body });
assert.equal((await put('01-beach', blob, {})).status, 403, 'needs X-Admin header');
assert.equal((await put('01-beach', new Uint8Array(10))).status, 400, 'wrong size');
assert.equal((await put('Bad Name', blob)).status, 400, 'bad name');
assert.equal((await put('../x', blob)).status, 404, 'path trick does not match');
r = await put('02-city', blob);
assert.equal(r.status, 200);
r = await put('01-beach', blob);
assert.deepEqual((await r.json()).items.map((e) => e.name), ['01-beach', '02-city'], 'sorted by name');
r = await put('01-beach', blob);
assert.equal((await r.json()).items.length, 2, 'replace keeps one copy');

// ---- Worker side reads
assert.deepEqual((await listStored(env)).map((e) => e.name), ['01-beach', '02-city']);
const loaded = await loadStored(env, '01-beach');
assert.equal(loaded.x3.length, 104544);
assert.equal(loaded.x4[0], blob[104544]);
assert.equal(await loadStored(env, 'missing'), null);
assert.deepEqual(await listStored({}), [], 'no KV: empty list');

// ---- download
r = await call('/admin/api/data/02-city', authed());
assert.equal((await r.arrayBuffer()).byteLength, blobSize());
assert.equal((await call('/admin/api/data/none', authed())).status, 404);

// ---- delete
r = await call('/admin/api/wallpaper/01-beach', { method: 'DELETE', headers: { Cookie: cookie } });
assert.equal(r.status, 403, 'delete needs header');
r = await call('/admin/api/wallpaper/01-beach', { method: 'DELETE', headers: { Cookie: cookie, 'X-Admin': '1' } });
assert.deepEqual((await r.json()).items.map((e) => e.name), ['02-city']);
assert.equal(await loadStored(env, '01-beach'), null);

// ---- settings api
{
  r = await call('/admin/api/settings');
  assert.equal(r.status, 401, 'settings need a login');
  r = await call('/admin/api/settings', authed());
  j = await r.json();
  assert.deepEqual(j.settings, {});
  assert.deepEqual(j.sections, SECTIONS);
  assert.ok(j.screens.includes('wallpaper'));
  const put = (body, headers = { 'X-Admin': '1' }) => call('/admin/api/settings', { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await put({ mode: 'auto' }, {})).status, 403, 'needs X-Admin header');
  assert.equal((await put({ schedule: 'nonsense' })).status, 400, 'bad schedule');
  assert.equal((await put({ schedule: '5-11:cheat,bogus' })).status, 400, 'one bad rule');
  assert.equal((await put({ mode: 'nope' })).status, 400, 'bad screen');
  assert.equal((await put({ rotate: 'weekly' })).status, 400, 'bad rotation');
  assert.equal((await put({ pin: 'Bad Name' })).status, 400, 'bad pin');
  r = await put({
    mode: 'auto', rotate: '6h', pin: '02-city', notes: 'one\n\ntwo|three|four',
    schedule: ' weekend@0-24:wallpaper , 5-11:cheat ',
    sections: { cheat: { weather: false, tasks: true }, daily: { notes: false }, bogus: { x: 1 } },
  });
  assert.equal(r.status, 200);
  const saved = (await r.json()).settings;
  assert.equal(saved.schedule, 'weekend@0-24:wallpaper,5-11:cheat', 'schedule tidied');
  assert.equal(saved.notes, 'one\ntwo\nthree', 'three note lines at most');
  assert.deepEqual(saved.sections.cheat, { weather: false, calendar: true, tasks: true, notes: true });
  assert.deepEqual(saved.sections.daily, { weather: true, notes: false });
  assert.ok(!saved.sections.bogus);
  assert.deepEqual(await loadSettings(env), saved, 'worker reads what admin saved');
  assert.deepEqual(await loadSettings({}), {}, 'no KV: no settings');
  assert.deepEqual((await (await call('/admin/api/settings', authed())).json()).settings, saved);
  r = await put({});
  assert.deepEqual((await r.json()).settings, {}, 'empty save = back to defaults');
  assert.throws(() => sanitizeSettings(null));
  assert.equal(sanitizeSettings({ schedule: '' }).schedule, '', 'empty schedule allowed');
}

// ---- "Save settings" sends every field; only what differs from wrangler.toml is stored, so later edits there still apply
{
  const e2 = { ...env, WP_STORE: new FakeKV(), SCHEDULE: 'weekend@0-24:wallpaper,5-11:cheat', WALLPAPER_ROTATE: 'day', NOTES: 'a|b', READ_LISTS: '\nShips | wikipedia | seaport; bulk carrier\n' };
  const save = async (body) => (await (await handleAdmin(new Request('https://w.example/admin/api/settings', { method: 'PUT', headers: { Cookie: cookie, 'X-Admin': '1' }, body: JSON.stringify(body) }), e2, new URL('https://w.example/admin/api/settings'), assets)).json()).settings;
  const untouched = { mode: 'auto', schedule: 'weekend@0-24:wallpaper,5-11:cheat', sections: { cheat: { weather: true, calendar: true, tasks: true, notes: true }, daily: { weather: true, notes: true } }, notes: 'a\nb', readLists: 'Ships | wikipedia | seaport; bulk carrier', rotate: 'day', pin: '' };
  assert.deepEqual(await save(untouched), {}, 'an unchanged form stores nothing');
  assert.deepEqual(await save({ ...untouched, rotate: '6h' }), { rotate: '6h' });
  assert.deepEqual(await save({ ...untouched, notes: '' }), { notes: '' }, 'clearing a default is a change');
}

// ---- the topics box can be reached from the top of the page
assert.match(await (await call('/admin', authed())).text(), /<a href="#read-h">Topics<\/a>/);

// ---- schedule from settings still works with pickScreen
assert.equal(pickScreen('weekend@0-24:wallpaper,5-11:cheat', { weekday: 3, hour: '7' }), 'cheat');
assert.equal(pickScreen('weekend@0-24:wallpaper,5-11:cheat', { weekday: 6, hour: '7' }), 'wallpaper');
assert.equal(pickScreen('', { weekday: 3, hour: '7' }), 'daily');

// ---- sections can be hidden
{
  const now = new Date('2026-12-12T06:49:00+07:00');
  const base = { width: 528, height: 792, now, tz: 'Asia/Jakarta', lang: 'en', city: 'Tangerang', weather: demoWeather(), agenda: demoAgenda(now, 'Asia/Jakarta'), notes: ['MY NOTE'], owner: { en: 'x' } };
  const all = buildSvg({ ...base, screen: 'cheat' });
  assert.ok(all.includes('MY NOTE'));
  const noNotes = buildSvg({ ...base, screen: 'cheat', show: { notes: false } });
  assert.ok(!noNotes.includes('MY NOTE'), 'notes hidden');
  const noWeather = buildSvg({ ...base, screen: 'cheat', show: { weather: false } });
  assert.ok(noWeather.length < all.length, 'weather hidden shrinks the page');
  const onlyCal = buildSvg({ ...base, screen: 'cheat', show: { tasks: false } });
  const onlyTasks = buildSvg({ ...base, screen: 'cheat', show: { calendar: false } });
  const none = buildSvg({ ...base, screen: 'cheat', show: { calendar: false, tasks: false, weather: false, notes: false } });
  assert.ok(onlyCal !== all && onlyTasks !== all && none.length < onlyCal.length, 'calendar/tasks toggles change the page');
  const dailyAll = buildSvg({ ...base, screen: 'daily' });
  const dailyNoW = buildSvg({ ...base, screen: 'daily', show: { weather: false } });
  assert.ok(dailyNoW.length < dailyAll.length / 2, 'daily without weather is much smaller');
  assert.ok(!buildSvg({ ...base, screen: 'daily', show: { notes: false } }).includes('MY NOTE'));
}

// ---- shadow lift
{
  const v = Float32Array.from([0, 64, 128, 255]);
  const same = shadowLift(Float32Array.from(v), 0);
  assert.deepEqual([...same], [...v], 'k = 0 changes nothing');
  const up = shadowLift(Float32Array.from(v), 1);
  assert.equal(up[0], 0, 'black stays black');
  assert.equal(up[3], 255, 'white stays white');
  assert.ok(up[1] > 64 + 20 && up[2] > 128, 'dark tones are lifted');
  assert.ok(up[1] < up[2], 'order is kept');
  const strong = shadowLift(Float32Array.from(v), 2);
  assert.ok(strong[1] > up[1], 'a bigger k lifts more');
}

// ---- fit placement
{
  const small = new Float32Array(4 * 2).fill(100);
  const page = placeFit(small, 4, 2, 10, 6, 255, [0.5, 0.5]);
  assert.equal(page.length, 60);
  assert.equal(page[0], 255, 'corner is the bar colour');
  assert.equal(page[2 * 10 + 3], 100, 'picture is centred');
  assert.equal([...page].filter((v) => v === 100).length, 8, 'picture pixels all placed');
  const black = placeFit(small, 4, 2, 10, 6, 0, [0, 0]);
  assert.equal(black[0], 100, 'top-left aligned');
  assert.equal(black[59], 0, 'black bars');
}

// ---- logout clears the cookie
r = await call('/admin/logout', { method: 'POST' });
assert.equal(r.status, 303);
assert.match(r.headers.get('Set-Cookie'), /Max-Age=0/);

// ---- the shared picture maths round-trips (this is what the browser runs)
{
  const [tw, th] = photoSize('x3');
  const w = 300, h = 200, gray = new Uint8Array(w * h).map((_, i) => (i % w) * 255 / w);
  const vals = coverResample(gray, w, h, tw, th, [0.5, 0.5]);
  toneMap(vals, { autoLevels: true, gamma: 1, contrast: 1 });
  const idx = ditherToIndices(vals, tw, th, 'fs');
  const packed = packIndices(idx, tw, th);
  assert.equal(packed.length, Math.ceil(tw / 4) * th);
  assert.deepEqual(unpackIndices(packed, tw, th), idx, 'pack/unpack round trip');
}

// ---- Last update box (status API)
assert.equal((await call('/admin/api/status')).status, 401, 'status needs login');
r = await call('/admin/api/status', authed());
assert.equal(r.status, 200);
let st = await r.json();
assert.equal(st.found, false);
assert.match(st.lines.join(' '), /has not fetched a sleep screen yet/);
await env.WP_STORE.put('status:last', JSON.stringify({ at: new Date().toISOString(), screen: 'daily', wallpaper: '', device: 'x3', ms: 300, weather: 'old', calendar: 'none', tasks: 'none' }));
st = await (await call('/admin/api/status', authed())).json();
assert.equal(st.found, true);
assert.match(st.headline, /^Updated .* \| daily$/);
assert.match(st.lines.join('\n'), /Weather: could not refresh, the last good copy was used/);
assert.match((await (await call('/admin', authed())).text()), /id="lastrefresh"/);

// ---- old-data marker on the picture
const svgOld = buildSvg({ screen: 'daily', width: 528, height: 792, now: new Date('2026-12-12T03:12:00Z'), tz: 'Asia/Jakarta', lang: 'en', city: 'X', weather: demoWeather(), agenda: demoAgenda(new Date('2026-12-12T03:12:00Z'), 'Asia/Jakarta'), stale: 'Old: weather 09:50' });
assert.match(svgOld, /Old: weather 09:50/);
assert.doesNotMatch(buildSvg({ screen: 'daily', width: 528, height: 792, now: new Date('2026-12-12T03:12:00Z'), tz: 'Asia/Jakarta', lang: 'en', city: 'X', weather: demoWeather() }), /Old:/);

// ---- the summary table: what the schedule really does, day by day
{
  const { weekPlan } = await import('../src/schedule.js');
  const p = weekPlan('weekend@0-24:wallpaper,5-11:cheat,sat@5-11:agenda,21-5:tasks');
  assert.deepEqual(p.groups.map((g) => g.days), [[1, 2, 3, 4, 5], [6, 0]]);
  assert.deepEqual(p.rows.map((r) => [r.from, r.to]), [[0, 5], [5, 11], [11, 21], [21, 24]]);
  assert.deepEqual(p.rows[1].cells, [{ screen: 'cheat', rule: 2 }, { screen: 'wallpaper', rule: 1 }]);
  assert.deepEqual(p.rows[2].cells[0], { screen: 'daily', rule: 0 }, 'no rule: the daily page');
  assert.deepEqual(p.unused, [3], 'rule 3 is hidden behind rule 1');
  // the table says the same as the picture for every hour of the week
  const text = 'mon+wed@9-12:agenda,weekdays@22-6:tasks,7-20:cheat,weekend@3-3:daily';
  const q = weekPlan(text);
  for (let weekday = 0; weekday < 7; weekday++) {
    const g = q.groups.findIndex((x) => x.days.includes(weekday));
    for (let hour = 0; hour < 24; hour++) assert.equal(q.rows.find((r) => hour >= r.from && hour < r.to).cells[g].screen, pickScreen(text, { weekday, hour }));
  }
  assert.deepEqual(q.unused, [4]);
  assert.equal(weekPlan('').rows.length, 1);

  const plan = (path, init) => call(path, init);
  assert.equal((await plan('/admin/api/plan?schedule=0-24:cheat')).status, 401, 'signed in only');
  const j = await (await plan('/admin/api/plan?schedule=0-24:cheat', authed())).json();
  assert.deepEqual(j.rows, [{ from: 0, to: 24, cells: [{ screen: 'cheat', rule: 1 }] }]);
  assert.equal(j.now.screen, 'cheat');
}

console.log('admin: all assertions passed');
