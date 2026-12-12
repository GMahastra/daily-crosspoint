// Sleep screen status: recorded by the Worker, shown in the reader's plugin menu.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { recordStatus, loadStatus, describeStatus, statusItem, whenText, agoText, STATUS_ID } from '../src/status.js';
import { handleRead } from '../src/read/index.js';

class FakeKV {
  constructor() { this.m = new Map(); }
  async get(k, o) { const v = this.m.get(k); return v === undefined ? null : (o && o.type === 'json' ? JSON.parse(v) : v); }
  async put(k, v) { this.m.set(k, v); }
}
const env = { WP_STORE: new FakeKV(), READ_LISTS: 'Travel | wikivoyage | Kyoto', DEFAULT_TZ: 'Asia/Jakarta' };
const now = new Date('2026-12-12T03:12:00Z'); // 10:12 in Jakarta
const get = (p) => handleRead(new Request('https://x.test' + p), env, new URL('https://x.test' + p), { now, fetchImpl: async () => { throw new Error('no network in this test'); } });

// formatting
assert.equal(whenText(new Date('2026-12-12T03:09:00Z'), 'Asia/Jakarta'), 'Sat 12 Dec, 10:09');
assert.equal(agoText(20_000), 'just now');
assert.equal(agoText(3 * 60_000), '3 min ago');
assert.equal(agoText(125 * 60_000), '2 h 5 min ago');
assert.equal(agoText(3 * 86400_000), '3 days ago');

// nothing recorded yet
assert.equal(await loadStatus(env), null);
let item = statusItem(null, now, 'Asia/Jakarta');
assert.equal(item.id, STATUS_ID);
assert.match(item.description, /has not fetched a sleep screen yet/);
let lists = await (await get('/read/lists')).json();
assert.equal(lists.lists.at(-1).id, 'status');
let list = await (await get('/read/list?list=status')).json();
assert.equal(list.items.length, 1);
assert.match(list.items[0].author, /No sleep screen fetched yet/);

// after a fetch
await recordStatus(env, { at: '2026-12-12T03:09:00.000Z', screen: 'agenda', wallpaper: '', device: 'x3', ms: 900, weather: 'none', calendar: 'ok', tasks: 'error' });
const st = await loadStatus(env);
assert.equal(st.screen, 'agenda');
list = await (await get('/read/list?list=status')).json();
const it = list.items[0];
assert.equal(it.author, 'Updated Sat 12 Dec, 10:09 | agenda');
assert.match(it.description, /Last sleep screen: Sat 12 Dec, 10:09 \(3 min ago\)\./);
assert.match(it.description, /Screen shown: agenda\./);
assert.match(it.description, /Weather: not used on this screen\./);
assert.match(it.description, /Calendar: fresh\./);
assert.match(it.description, /Tasks: could not be loaded/);
assert.ok(it.description.length < 700, 'fits the reader preview');
assert.ok(describeStatus({ ...st, screen: 'wallpaper', wallpaper: 'beach' }, now, 'Asia/Jakarta').lines[1].includes('wallpaper (beach)'));

// Fetch on the status entry gives a small EPUB with the same text
const res = await get('/read/article.epub?id=' + encodeURIComponent(STATUS_ID));
assert.equal(res.status, 200);
const buf = new Uint8Array(await res.arrayBuffer());
const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
const end = buf.length - 22; let p = v.getUint32(end + 16, true); let text = '';
for (let i = 0; i < v.getUint16(end + 10, true); i++) {
  const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
  const name = Buffer.from(buf.subarray(p + 46, p + 46 + nl)).toString(); const ln = v.getUint16(off + 26, true);
  const d = buf.subarray(off + 30 + ln, off + 30 + ln + cs);
  if (name === 'OEBPS/c1.xhtml') text = (m === 8 ? zlib.inflateRawSync(Buffer.from(d)) : Buffer.from(d)).toString();
  p += 46 + nl;
}
assert.ok(text.includes('Last sleep screen: Sat 12 Dec, 10:09') && text.includes('<h1>Sleep screen status</h1>'));

// no storage: still answers
const none = await handleRead(new Request('https://x.test/read/list?list=status'), { READ_LISTS: '' }, new URL('https://x.test/read/list?list=status'), { now });
assert.equal(none.status, 200);

console.log('status: all assertions passed');
