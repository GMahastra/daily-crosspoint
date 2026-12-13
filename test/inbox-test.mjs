// Send to reader: upload on /admin, list and fetch from the reader side, 7 day expiry, limits.
import assert from 'node:assert/strict';
import { handleAdmin } from '../src/admin/handler.js';
import { makeSession } from '../src/admin/auth.js';
import { handleInbox, listInbox, saveInbox, titleFromFile, MAX_BYTES, MAX_ITEMS } from '../src/inbox.js';

// KV that really forgets values after expirationTtl (using a clock we control)
let clock = Date.now(); // uploads stamp the real time, so the fake clock starts there
class FakeKV {
  constructor() { this.m = new Map(); }
  async get(key, opts) {
    const e = this.m.get(key);
    if (!e || (e.exp && clock >= e.exp)) return null;
    const type = typeof opts === 'string' ? opts : (opts && opts.type) || 'text';
    if (type === 'json') return JSON.parse(e.v);
    if (type === 'arrayBuffer') return e.v.slice(0);
    return typeof e.v === 'string' ? e.v : new TextDecoder().decode(e.v);
  }
  async put(key, value, o = {}) { this.m.set(key, { v: typeof value === 'string' ? value : value.slice(0), exp: o.expirationTtl ? clock + o.expirationTtl * 1000 : 0 }); }
  async delete(key) { this.m.delete(key); }
}
const epub = (n = 5000) => { const b = new Uint8Array(Math.max(n, 200)); b[0] = 0x50; b[1] = 0x4b; b.set(new TextEncoder().encode('mimetypeapplication/epub+zip'), 30); return b; };

const env = { ADMIN_PASSWORD: 'pw', WP_STORE: new FakeKV(), TOKEN: '12345678' };
const assets = { coreSource: '', appSource: '' };
const cookie = 'cp_admin=' + (await makeSession('pw', clock));
const admin = (path, init = {}) => handleAdmin(new Request('https://w.test' + path, { ...init, headers: { Cookie: cookie, ...(init.headers || {}) } }), env, new URL('https://w.test' + path), assets);
const upload = (name, body, headers = {}) => admin('/admin/api/inbox/upload', { method: 'PUT', body, headers: { 'X-Admin': '1', 'X-Filename': encodeURIComponent(name), ...headers } });
const reader = (path) => handleInbox(new Request('https://w.test' + path), env, new URL('https://w.test' + path), { now: clock });

// names
assert.equal(titleFromFile('The Pragmatic Programmer.epub'), 'The Pragmatic Programmer');
assert.equal(titleFromFile('C:\\books\\A/B: C?.EPUB'), 'B - C');
assert.equal(titleFromFile('Kyoto/South.epub'), 'South');
assert.equal(titleFromFile('..epub'), 'Book');

// login required, header required
assert.equal((await handleAdmin(new Request('https://w.test/admin/api/inbox'), env, new URL('https://w.test/admin/api/inbox'), assets)).status, 401);
assert.equal((await admin('/admin/api/inbox/upload', { method: 'PUT', body: epub(), headers: { 'X-Filename': 'a.epub' } })).status, 403, 'needs the X-Admin header');

// validation
let r = await upload('notes.txt', epub());
assert.equal(r.status, 400); assert.match(await r.text(), /Only \.epub/);
r = await upload('fake.epub', new Uint8Array(500).fill(7));
assert.equal(r.status, 400); assert.match(await r.text(), /does not look like an EPUB/);
r = await upload('big.epub', epub(200), { 'Content-Length': String(MAX_BYTES + 1) });
assert.equal(r.status, 413);

// upload, list
r = await upload('My Book.epub', epub(5000));
assert.equal(r.status, 200);
let list = (await r.json()).items;
assert.equal(list.length, 1);
assert.deepEqual([list[0].id, list[0].title, list[0].size, list[0].sent, list[0].daysLeft], ['my-book', 'My Book', 5000, false, 7]);
r = await upload('My Book.epub', epub(6000)); // same name: kept separately
assert.deepEqual((await r.json()).items.map((i) => i.id), ['my-book', 'my-book-2']);

// the reader's side (a few seconds later)
clock += 5000;
let l = await (await reader('/inbox/lists')).json();
assert.deepEqual(l.lists, [{ id: 'inbox', title: 'Books waiting' }]);
l = await (await reader('/inbox/list?list=inbox')).json();
assert.equal(l.items.length, 2);
assert.equal(l.items[0].title, 'My Book');
assert.match(l.items[0].author, /^5 KB \| 7 days left$/);
assert.match(l.items[0].description, /Books folder/);

const file = await reader('/inbox/file?id=my-book');
assert.equal(file.status, 200);
assert.equal(file.headers.get('Content-Type'), 'application/epub+zip');
assert.equal((await file.arrayBuffer()).byteLength, 5000);
// the reader may have lost the download halfway, so the book stays offered (last, marked) until it expires
l = await (await reader('/inbox/list')).json();
assert.deepEqual(l.items.map((i) => i.id), ['my-book-2', 'my-book'], 'a fetched book is still offered, after the new ones');
assert.match(l.items[1].author, /^Already fetched \| 5 KB \| 7 days left$/);
assert.doesNotMatch(l.items[1].description, /disappears/);
assert.equal((await reader('/inbox/file?id=my-book')).status, 200, 'but a retry of the same download still works until it expires');
assert.equal((await reader('/inbox/file?id=nope')).status, 404);
assert.equal((await reader('/inbox/file?id=../x')).status, 404);
list = (await (await admin('/admin/api/inbox')).json()).items;
assert.equal(list.find((i) => i.id === 'my-book').sent, true, 'admin sees it as fetched');

// delete
r = await admin('/admin/api/inbox/my-book-2', { method: 'DELETE' });
assert.equal(r.status, 403, 'delete needs the X-Admin header');
r = await admin('/admin/api/inbox/my-book-2', { method: 'DELETE', headers: { 'X-Admin': '1' } });
assert.deepEqual((await r.json()).items.map((i) => i.id), ['my-book']);
assert.equal((await reader('/inbox/file?id=my-book-2')).status, 404);

// expiry: after 7 days the data is gone and the list is cleaned
await upload('Fresh.epub', epub());
clock += 6 * 86400 * 1000;
assert.equal((await listInbox(env, clock)).length, 2, 'still there on day 6');
assert.equal((await (await reader('/inbox/list')).json()).items[0].author.endsWith('1 days left'), true);
clock += 2 * 86400 * 1000;
assert.deepEqual(await listInbox(env, clock), [], 'everything gone on day 8');
assert.equal((await reader('/inbox/file?id=fresh')).status, 404);
assert.ok(![...env.WP_STORE.m.keys()].some((k) => k.startsWith('inbox:data:') && env.WP_STORE.m.get(k).exp > clock), 'no live data left');

// INBOX_DAYS changes the time
const env2 = { WP_STORE: new FakeKV(), INBOX_DAYS: '2' };
await saveInbox(env2, 'x.epub', epub(), clock);
// two books with the same file name must not overwrite each other on the reader
{
  const env4 = { WP_STORE: new FakeKV() };
  await saveInbox(env4, 'x.epub', epub(), clock);
  const books = await saveInbox(env4, 'x.epub', epub(), clock);
  assert.deepEqual(books.map((b) => b.title), ['x', 'x (2)']);
}
assert.equal((await listInbox(env2, clock + 86400 * 1000)).length, 1);
assert.equal((await listInbox(env2, clock + 3 * 86400 * 1000)).length, 0);

// limit on how many wait at once
const env3 = { WP_STORE: new FakeKV() };
for (let i = 0; i < MAX_ITEMS; i++) await saveInbox(env3, `b${i}.epub`, epub(), clock);
await assert.rejects(() => saveInbox(env3, 'one-more.epub', epub(), clock), /At most 30/);

// the admin page has the section
const page = await (await admin('/admin')).text();
assert.ok(page.includes('Send to reader') && page.includes('id="book"') && page.includes('id="books"'));

console.log('inbox: all assertions passed');
