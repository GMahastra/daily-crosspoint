// "Send to reader": books you upload on /admin wait here (Workers KV) until the reader fetches them.
//   inbox:index       JSON list [{id, title, size, added, sent}]
//   inbox:data:<id>   the EPUB file; KV deletes it by itself after INBOX_DAYS (default 7)
// A book the reader has asked for is marked "sent". It stays in the list, marked and after the new ones, until it
// expires: the Worker cannot know whether the download finished.

import { fileSafe } from './read/wiki.js';

export const MAX_BYTES = 20 * 1024 * 1024; // KV allows 25 MiB per value
export const MAX_ITEMS = 30;
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
const DAY = 86400;

export const keepSeconds = (env) => Math.max(1, Math.min(30, parseInt(env.INBOX_DAYS ?? '7', 10) || 7)) * DAY;

function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'book'; }

/** "My Book.EPUB" -> "My Book" (also used as the file name on the reader). */
export function titleFromFile(name) {
  const base = String(name || '').replace(/^.*[\\/]/, '').replace(/\.epub$/i, '');
  return fileSafe(base).replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80) || 'Book'; // FAT does not allow a name that starts or ends with a dot
}

const isEpub = (bytes) => bytes.length > 100 && bytes[0] === 0x50 && bytes[1] === 0x4b;

async function readIndex(env) {
  const idx = await env.WP_STORE.get('inbox:index', { type: 'json' });
  return Array.isArray(idx) ? idx.filter((e) => e && ID_RE.test(e.id)) : [];
}

/** The list without books that have already expired (KV removed their data). Writes the cleaned list back. */
export async function listInbox(env, now = Date.now()) {
  if (!env.WP_STORE) return [];
  const idx = await readIndex(env);
  const live = idx.filter((e) => now - Date.parse(e.added) < keepSeconds(env) * 1000);
  if (live.length !== idx.length) await env.WP_STORE.put('inbox:index', JSON.stringify(live));
  return live;
}

export async function saveInbox(env, filename, bytes, now = Date.now()) {
  if (!/\.epub$/i.test(String(filename || ''))) throw new Error('Only .epub files for now');
  if (bytes.byteLength > MAX_BYTES) throw new Error(`Too large (the limit is ${MAX_BYTES / 1048576} MB)`);
  if (!isEpub(new Uint8Array(bytes))) throw new Error('This does not look like an EPUB file');
  const idx = await listInbox(env, now);
  if (idx.length >= MAX_ITEMS) throw new Error(`At most ${MAX_ITEMS} books at a time. Delete one first.`);
  // the reader saves a book under its title, so a second one with the same name needs a different title (FAT ignores case)
  const name = titleFromFile(filename);
  let title = name;
  for (let k = 2; idx.some((e) => e.title.toLowerCase() === title.toLowerCase()); k++) title = `${name} (${k})`;
  let id = slug(title), n = 2;
  while (idx.some((e) => e.id === id)) id = `${slug(title).slice(0, 55)}-${n++}`;
  await env.WP_STORE.put(`inbox:data:${id}`, bytes, { expirationTtl: keepSeconds(env) });
  const next = idx.concat({ id, title, size: bytes.byteLength, added: new Date(now).toISOString(), sent: false });
  await env.WP_STORE.put('inbox:index', JSON.stringify(next));
  return next;
}

export async function deleteInbox(env, id) {
  if (!ID_RE.test(id)) throw new Error('Bad id');
  const idx = (await listInbox(env)).filter((e) => e.id !== id);
  await env.WP_STORE.delete(`inbox:data:${id}`);
  await env.WP_STORE.put('inbox:index', JSON.stringify(idx));
  return idx;
}

/** The file for the reader. Marks the book as sent. Returns null when it is gone. */
export async function takeForReader(env, id, now = Date.now()) {
  if (!env.WP_STORE || !ID_RE.test(id)) return null;
  const idx = await listInbox(env, now);
  const item = idx.find((e) => e.id === id);
  if (!item) return null;
  const data = await env.WP_STORE.get(`inbox:data:${id}`, { type: 'arrayBuffer' });
  if (!data) return null;
  if (!item.sent) await env.WP_STORE.put('inbox:index', JSON.stringify(idx.map((e) => (e.id === id ? { ...e, sent: true } : e))));
  return { item, data };
}

const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const daysLeft = (item, env, now = Date.now()) => Math.max(0, Math.ceil((Date.parse(item.added) + keepSeconds(env) * 1000 - now) / (DAY * 1000)));

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

/** /inbox/lists, /inbox/list, /inbox/file. The access key was already checked by the caller. */
export async function handleInbox(request, env, url, { now = Date.now() } = {}) {
  const route = url.pathname.replace(/\/+$/, '');
  if (route === '/inbox/lists') return json({ lists: [{ id: 'inbox', title: 'Books waiting' }] });
  if (route === '/inbox/list') {
    const books = await listInbox(env, now);
    const items = [...books.filter((e) => !e.sent), ...books.filter((e) => e.sent)].map((e) => ({
      id: e.id, title: e.title,
      author: `${e.sent ? 'Already fetched | ' : ''}${mb(e.size)} | ${daysLeft(e, env, now)} days left`,
      description: `Sent from your computer or phone. Press Fetch to save it to your Books folder${e.sent ? ' again if it did not arrive' : ''}. It is removed from the server ${daysLeft(e, env, now)} days from now at the latest.`,
    }));
    return json({ items });
  }
  if (route === '/inbox/file') {
    const got = await takeForReader(env, url.searchParams.get('id') || '', now);
    if (!got) return json({ error: 'Not found (it may have expired)' }, 404);
    return new Response(got.data, { headers: { 'Content-Type': 'application/epub+zip', 'Content-Length': String(got.data.byteLength), 'Cache-Control': 'no-store, no-transform' } });
  }
  return json({ error: 'Not found' }, 404);
}
