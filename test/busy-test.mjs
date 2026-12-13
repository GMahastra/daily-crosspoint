import { timeLabel } from '../src/screens/lists.js';
import { getStrings } from '../src/i18n.js';
// Busy sign, desk mode and the "My day" reader menu.
import assert from 'node:assert/strict';
import { sanitizeBusy, loadBusyConfig, saveBusyConfig, loadBusyState, currentSign, DEFAULT_MESSAGES } from '../src/busy.js';
import { handleDay, dueText } from '../src/day.js';
import { handleBusy } from '../src/busymenu.js';
import { handleAdmin } from '../src/admin/handler.js';
import { makeSession, COOKIE } from '../src/admin/auth.js';
import { buildSvg } from '../src/render.js';

class FakeKV {
  constructor() { this.m = new Map(); }
  async get(k, o) { const v = this.m.get(k); return v === undefined ? null : (o && o.type === 'json' ? JSON.parse(v) : v); }
  async put(k, v) { this.m.set(k, v); }
  async delete(k) { this.m.delete(k); }
}
const env = { WP_STORE: new FakeKV(), DEFAULT_TZ: 'Asia/Jakarta', ADMIN_PASSWORD: 'pw' };
const now = new Date('2026-12-12T06:58:00Z'); // 13:58 in Jakarta
const noNet = async () => { throw new Error('no network in this test'); };
const day = (p, at = now) => handleDay(new Request('https://x.test' + p), env, new URL('https://x.test' + p), { now: at, fetchImpl: noNet });
const busy = (p, at = now, init) => handleBusy(new Request('https://x.test' + p, init), env, new URL('https://x.test' + p), { now: at });
const choices = async (list) => (await (await busy(`/busy/list?list=${list}`)).json()).items;
const items = async (list, at) => (await (await day(`/day/list?list=${list}`, at)).json()).items;

// validation
assert.throws(() => sanitizeBusy({ messages: [{ label: '', icon: 'coffee' }] }), /heading/);
assert.throws(() => sanitizeBusy({ messages: [{ label: 'X'.repeat(15), icon: 'coffee' }] }), /too long/);
assert.throws(() => sanitizeBusy({ messages: [{ label: 'A', icon: 'nope' }] }), /icon/);
assert.throws(() => sanitizeBusy({ messages: Array(9).fill({ label: 'A', icon: 'moon' }) }), /At most 8/);
const ids = sanitizeBusy({ messages: [{ id: 'm2', label: 'A', icon: 'moon' }, { id: '', label: 'B', icon: 'book' }, { id: 'm2', label: 'C', icon: 'book' }] }).messages.map((m) => m.id);
assert.equal(new Set(ids).size, 3);

// defaults, nothing on the desk
assert.equal((await loadBusyConfig(env)).messages.length, DEFAULT_MESSAGES.length);
assert.equal(await currentSign(env, now, 'Asia/Jakarta'), null);

// the My day menu
const lists = await (await day('/day/lists')).json();
assert.deepEqual(lists.lists.map((l) => l.title), ['Agenda', 'Cheat sheet', 'Daily', 'Sleep screen status']);
assert.equal((await day('/day/list?list=zzz')).status, 404);
assert.equal((await day('/day/list?list=busy')).status, 404);
const agenda = await items('agenda');
assert.deepEqual(agenda.map((i) => i.id), ['ag:today', 'ag:tomorrow']);
assert.match(agenda[0].description, /Calendar not set up/);
assert.match((await items('cheat'))[0].description, /Tasks not set up[\s\S]*Weather could not be loaded/);
assert.equal((await items('daily')).length, 1);

// the I'm busy menu: message first, then time
const menu = await (await busy('/busy/lists')).json();
assert.deepEqual(menu.lists.map((l) => l.title), ["I'm free", ...DEFAULT_MESSAGES.map((m) => m.label), 'Desk mode']);
const times = await choices('m3');
assert.deepEqual(times.map((i) => i.title), ['10 min', '20 min', '30 min', '40 min', '50 min', '1 hour', '2 hours', 'Until I turn it off']);
assert.equal(times[0].author, 'Back around 14:08');
assert.deepEqual((await choices('desk')).map((i) => i.title), ['On', 'Off']);
assert.equal((await busy('/busy/list?list=m99')).status, 404);

// Fetch sets the status; a HEAD must not
assert.equal((await busy('/busy/file?id=m1:60', now, { method: 'HEAD' })).status, 405);
assert.equal(await loadBusyState(env, now), null);
let res = await busy('/busy/file?id=m1:60');
assert.equal(res.status, 200);
assert.equal(res.headers.get('Content-Type'), 'application/epub+zip');
let sign = await currentSign(env, now, 'Asia/Jakarta');
assert.equal(sign.screen, 'busy');
assert.equal(sign.sign.label, 'BUSY');
assert.equal(sign.sign.back, 'Back around 14:58');
assert.equal(sign.sign.set, 'set at 13:58');
assert.equal((await choices('free'))[0].author, 'Now: BUSY until 14:58');
for (const bad of ['m99:10', 'm1:7', 'm1', 'm1:', 'x']) assert.equal((await busy('/busy/file?id=' + bad)).status, 404, bad);
// it ends by itself
assert.equal(await currentSign(env, new Date(now.getTime() + 61 * 60000), 'Asia/Jakarta'), null);
await busy('/busy/file?id=m2:0');
assert.equal((await currentSign(env, new Date(now.getTime() + 9e8), 'Asia/Jakarta')).sign.label, 'FOCUS');

// desk mode: Available when no sign, never the normal screens
await busy('/busy/file?id=desk:on');
await busy('/busy/file?id=free');
assert.equal((await currentSign(env, now, 'Asia/Jakarta')).screen, 'available');
// off brings the schedule back, even with a sign on
await busy('/busy/file?id=m1:30');
await busy('/busy/file?id=desk:off');
assert.equal((await loadBusyConfig(env)).deskMode, false);
assert.equal((await loadBusyConfig(env)).messages.length, DEFAULT_MESSAGES.length);
assert.equal(await currentSign(env, now, 'Asia/Jakarta'), null);
await busy('/busy/file?id=m1:60');
sign = await currentSign(env, now, 'Asia/Jakarta');
await saveBusyConfig(env, { deskMode: true, messages: DEFAULT_MESSAGES });
// storage trouble must not reveal anything
const broken = { WP_STORE: { get: async () => { throw new Error('down'); } } };
assert.equal((await currentSign(broken, now, 'Asia/Jakarta')).screen, 'available');
assert.equal(await currentSign({}, now, 'Asia/Jakarta'), null);

// the picture
const svg = buildSvg({ screen: 'busy', width: 528, height: 792, now, tz: 'Asia/Jakarta', lang: 'en', sign: sign.sign, agenda: { events: [{ title: 'SECRET' }] } });
assert.match(svg, />BUSY</);
assert.match(svg, />Back around 14:58</);
assert.doesNotMatch(svg, /SECRET/);

// admin API
const cookie = `${COOKIE}=${await makeSession('pw')}`;
const admin = (path, init = {}) => handleAdmin(new Request('https://x.test' + path, { ...init, headers: { Cookie: cookie, ...(init.headers || {}) } }), env, new URL('https://x.test' + path), { coreSource: '', appSource: '' });
let j = await (await admin('/admin/api/busy')).json();
assert.equal(j.config.deskMode, true);
assert.ok(j.icons.includes('coffee'));
assert.equal((await admin('/admin/api/busy', { method: 'PUT', body: '{}' })).status, 403);
assert.equal((await admin('/admin/api/busy', { method: 'PUT', headers: { 'X-Admin': '1' }, body: '{}' })).status, 400);
j = await (await admin('/admin/api/busy', { method: 'PUT', headers: { 'X-Admin': '1' }, body: JSON.stringify({ deskMode: false, messages: [{ label: 'GONE', note: '', icon: 'book', }] }) })).json();
assert.equal(j.config.messages.length, 1);
await busy('/busy/file?id=m1:0');
j = await (await admin('/admin/api/busy')).json();
assert.equal(j.now.label, 'GONE');
assert.equal(j.now.back, '');
j = await (await admin('/admin/api/busy/state', { method: 'DELETE', headers: { 'X-Admin': '1' } })).json();
assert.equal(j.now, null);
assert.match(await (await admin('/admin')).text(), /id="savebusy"/);

for (const list of ['free', 'm1', 'desk']) for (const i of await choices(list)) assert.doesNotMatch(i.description, /[\r\n]/);
// the reader shows a newline as a broken character, so descriptions are one line
for (const list of ['agenda', 'cheat', 'daily', 'status']) {
  for (const i of await items(list)) {
    assert.doesNotMatch(i.description, /[\r\n]/);
    assert.equal(i.html, undefined);
    // The Details screen gets plain text, not HTML: the reader often lacks the memory to lay out HTML,
    // and its fallback joins every line into one paragraph.
    assert.equal(i.details_format, 'text');
    assert.equal(i.details, undefined);
    const res = await day(i.details_url.replace('{cfg.server}', '').replace('{cfg.key}', 'k'));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Type'), /text\/plain/);
    const parts = (await res.text()).split('\0');
    assert.ok(parts.length <= 2);
    assert.doesNotMatch(parts.at(-1), /<\w/);
    // before the NUL: the first screen, which cannot draw a newline
    if (parts.length === 2) assert.doesNotMatch(parts[0], /[\n\x01]/);
  }
}
// one line per row, sections apart, headings bold (\x01)
{
  const text = await (await day('/day/details?id=ch')).text();
  // the first screen shows what is before the NUL, the viewer shows all of it: the preview is the first item itself,
  // so nothing appears twice
  const [preview, rest] = text.split('\0');
  assert.equal(preview, 'TODAY · Calendar not set up.');
  assert.match(rest, /^\n\x01TASKS\nTasks not set up\./);
  assert.equal(text.split('Calendar not set up').length, 2);
}

// an event that began yesterday is marked with its end, on the reader and on the sleep screen
{
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:n', 'DTSTART:20261212T160000Z', 'DTEND:20261212T223000Z', 'SUMMARY:Night shift', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const at = new Date('2026-12-13T01:00:00+07:00');
  const url = new URL('https://x.test/day/list?list=agenda');
  const res = await handleDay(new Request(url), { CAL_ICS_URLS: 'https://cal.example/a.ics', DEFAULT_TZ: 'Asia/Jakarta' }, url, { now: at, fetchImpl: async () => new Response(ics) });
  assert.equal((await res.json()).items[0].description, 'Until 05:30 Night shift');
  const day0 = Date.parse('2026-12-13T00:00:00+07:00');
  const ctx = { S: getStrings('en'), tz: 'Asia/Jakarta' };
  const h = 3600000;
  assert.equal(timeLabel({ start: day0 - h, end: day0 + 5.5 * h }, ctx, day0).main, 'until 05:30');
  assert.equal(timeLabel({ start: day0 - h, end: day0 + 30 * h }, ctx, day0).main, 'All day');
}

// a source that is down must not read as "all done" or as fresh data, and weather follows the city last used for sleep
{
  const kv = new Map();
  const WP_STORE = {
    async get(k, o) { const v = kv.get(k); return v === undefined ? null : o && o.type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { kv.set(k, v); }, async delete(k) { kv.delete(k); },
  };
  const ask = async (env, list, at, fetchImpl) => {
    const url = new URL('https://x.test/day/list?list=' + list);
    return (await (await handleDay(new Request(url), env, url, { now: at, fetchImpl })).json()).items[0];
  };
  const down = async () => new Response('no', { status: 500 });
  const google = { GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GOOGLE_REFRESH_TOKEN: 'c', DEFAULT_TZ: 'Asia/Jakarta' };
  const tasksDown = await ask(google, 'cheat', new Date('2026-12-13T10:00:00+07:00'), down);
  assert.match(tasksDown.description, /Tasks could not be loaded/);
  assert.doesNotMatch(tasksDown.description, /All tasks done/);

  const env = { CAL_ICS_URLS: 'https://cal.example/a.ics', DEFAULT_TZ: 'Asia/Jakarta', WP_STORE };
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1', 'DTSTART:20261213T100000Z', 'DTEND:20261213T110000Z', 'SUMMARY:Review', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const realNow = Date.now;
  let t = Date.parse('2026-12-13T08:00:00+07:00');
  Date.now = () => t;
  try {
    await ask(env, 'agenda', new Date(t), async () => new Response(ics));
    t += 6 * 3600000;
    const old = await ask(env, 'agenda', new Date(t), down);
    assert.equal(old.author, 'Old data from 08:00');
    assert.match(old.description, /17:00 Review · Could not refresh: this is the copy from 08:00\./);
  } finally {
    Date.now = realNow;
  }

  const asked = [];
  const spy = async (u) => { asked.push(String(u)); return new Response('no', { status: 500 }); };
  await WP_STORE.put('status:last', JSON.stringify({ at: '2026-12-13T00:00:00Z', screen: 'cheat', lat: -7.25, lon: 112.75, city: 'Surabaya' }));
  await ask({ DEFAULT_TZ: 'Asia/Jakarta', DEFAULT_CITY: 'Jakarta', WP_STORE }, 'daily', new Date('2026-12-13T10:00:00+07:00'), spy);
  assert.ok(asked.some((u) => u.includes('latitude=-7.25') && u.includes('longitude=112.75')), asked.join(' '));
}

// cheat sheet, today's agenda and daily start with a picture page; a drawing failure still gives the text
const fetched = async (id, renderPng) => Buffer.from(await (await handleDay(new Request('https://x.test/day/file?id=' + id), env, new URL('https://x.test/day/file?id=' + id), { now, fetchImpl: noNet, renderPng })).arrayBuffer());
for (const id of ['ch', 'da', 'ag:today']) assert.ok((await fetched(id, async (s, w) => { assert.match(s, /<svg/); assert.equal(w, 528); return new Uint8Array([1, 2, 3]); })).includes('OEBPS/page.png'), id);
assert.ok(!(await fetched('ag:tomorrow', async () => new Uint8Array([1]))).includes('page.png'));
assert.ok(!(await fetched('ch', async () => { throw new Error('boom'); })).includes('page.png'));

assert.equal(dueText('2026-12-05', '2026-12-12'), '7 days overdue');
assert.equal(dueText('2026-12-11', '2026-12-12'), '1 day overdue');
assert.equal(dueText('2026-12-12', '2026-12-12'), 'due today');
assert.equal(dueText('2026-12-13', '2026-12-12'), 'due tomorrow');
assert.equal(dueText('2027-01-04', '2026-12-12'), 'due Mon 4 Jan');
assert.equal(dueText('', '2026-12-12'), 'no deadline');

// the reader opens an extra Details screen whenever "description" is mapped, so this menu does not map it
{
  const { readFileSync } = await import('node:fs');
  const device = JSON.parse(readFileSync(new URL('../plugin/im-busy/device.json', import.meta.url), 'utf8'));
  assert.equal(device.browse.fields.description, undefined);
  assert.equal(device.version, JSON.parse(readFileSync(new URL('../plugin/im-busy/manifest.json', import.meta.url), 'utf8')).version);
  // the reader turns Wi-Fi on by itself when it sleeps; the wording must not ask the user to be on Wi-Fi first
  const texts = [readFileSync(new URL('../plugin/im-busy/README.md', import.meta.url), 'utf8')];
  for (const list of ['free', 'm1', 'desk']) for (const i of await choices(list)) texts.push(i.description);
  texts.push(Buffer.from(await (await busy('/busy/file?id=free')).arrayBuffer()).toString('utf8'));
  for (const t of texts) assert.doesNotMatch(t, /while on Wi-Fi/);
  assert.match(texts[1], /turns Wi-Fi on by itself/);
}

// one of two calendar links failing must show on the sleep screen, not look like a short day
{
  const { demoAgenda } = await import('../src/data.js');
  const base = { width: 528, height: 792, now, tz: 'Asia/Jakarta', lang: 'en', city: 'Jakarta', weather: null };
  const full = demoAgenda(now, 'Asia/Jakarta');
  for (const screen of ['agenda', 'cheat']) {
    const svg = (agenda) => buildSvg({ ...base, screen, agenda });
    assert.doesNotMatch(svg(full), /link failed/i);
    for (const [events, listed] of [[full.events, /coach/], [full.events.slice(-1), /Cost savings/]]) { // a full day, and only tomorrow left
      const part = svg({ ...full, events, calendar: 'error' });
      assert.match(part, /link failed/i);
      assert.match(part, listed); // what did load is still shown
    }
  }
}

console.log('busy: all assertions passed');
