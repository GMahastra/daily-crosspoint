// A wrong access key used to show "Not signed in. Open the web Plugins page..." on the reader, which is not the cause.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wrongKeyResponse } from '../src/wrongkey.js';

const at = (p) => wrongKeyResponse(new URL('https://w.test' + p));

for (const base of ['busy', 'day', 'inbox', 'read']) {
  const lists = await (await at(`/${base}/lists?key=bad`)).json();
  assert.equal(lists.lists.length, 1);
  assert.match(lists.lists[0].title, /Wrong key/);
  // the reader opens a single list by itself, so that request must answer too
  const res = await at(`/${base}/list?list=${lists.lists[0].id}&key=bad`);
  assert.equal(res.status, 200);
  const { items } = await res.json();
  assert.equal(items.length, 1);
  assert.match(items[0].title, /Wrong key/);
  assert.match(items[0].author, /config\.json/);
}
// everything else stays a plain 401: pictures, downloads, books
for (const p of ['/', '/busy/file?id=free', '/inbox/file?id=a', '/read/article.epub?id=a', '/day/details?id=a', '/day/lists/x', '/status']) {
  assert.equal(at(p), null, p);
}

// every reader plugin maps the fields this answer uses
for (const name of ['daily-sleep-screen', 'im-busy', 'my-day', 'send-to-reader']) {
  const { browse } = JSON.parse(readFileSync(new URL(`../plugin/${name}/device.json`, import.meta.url), 'utf8'));
  assert.equal(browse.items, 'items', name);
  assert.equal(browse.lists_items, 'lists', name);
  assert.equal(browse.fields.title, 'title', name);
}

// the README tells the user where the settings card is, and what the two reader messages mean
const readme = readFileSync(new URL('../plugin/daily-sleep-screen/README.md', import.meta.url), 'utf8');
assert.doesNotMatch(readme, />\s*Settings > Sleep screen/);
assert.match(readme, /> Plugins/);
assert.match(readme, /Failed to fetch feed/);
assert.match(readme, /Wrong key/);
assert.ok(Buffer.byteLength(readme) < 16 * 1024);
assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(readme), 'plain ASCII for the reader screen');

console.log('wrongkey: all assertions passed');
