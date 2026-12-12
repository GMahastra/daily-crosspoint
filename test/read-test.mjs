// Today read: list parsing, article search, EPUB building and the /read routes, with a mock Wikipedia.
import { sanitizeSettings } from '../src/store.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { parseLists, termForDay, searchArticles, todaysPicks, pickForList, fileSafe, shuffle, readMinutes, parseExtract, toChapters, parseId } from '../src/read/wiki.js';
import { dayNumber } from '../src/wallpaper.js';
import { localParts } from '../src/common.js';
import { handleRead } from '../src/read/index.js';
import { buildEpub } from '../src/read/epub.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test-output');
fs.mkdirSync(outDir, { recursive: true });
const NOW = new Date('2026-12-12T07:00:00+07:00');

const LISTS = `
Logistics and supply chain | wikipedia | supply chain management; cold chain; freight transport
Ships and ports | wikipedia | container ship; seaport
broken line without sites
Travel guides | wikivoyage | Vietnam; Japan
Unknown site | wikidata | foo
Logistics and supply chain | wikipedia | duplicate title
`;

// ---- 1) list parsing
{
  const l = parseLists(LISTS);
  assert.deepEqual(l.map((x) => x.id), ['logistics-and-supply-chain', 'ships-and-ports', 'travel-guides', 'logistics-and-supply-chain-2']);
  assert.equal(l[0].terms.length, 3);
  assert.equal(l[2].site, 'wikivoyage');
  // every term is used once per round, in a shuffled order that is the same all day and differs between rounds
  const round = (list, r) => Array.from({ length: list.terms.length }, (_, i) => termForDay(list, r * list.terms.length + i));
  for (let r = 0; r < 6; r++) assert.deepEqual([...round(l[0], r)].sort(), [...l[0].terms].sort(), `round ${r} uses each term once`);
  assert.deepEqual(round(l[0], 3), round(l[0], 3), 'stable for a given day');
  const orders = new Set(Array.from({ length: 12 }, (_, r) => round(l[0], r).join('|')));
  assert.ok(orders.size > 1, 'the order is shuffled again for each round');
  for (let d = 0; d < 60; d++) assert.notEqual(termForDay(l[0], d), termForDay(l[0], d + 1), 'never the same term two days in a row');
  assert.ok(Number.isInteger(l[0].terms.indexOf(termForDay(l[0], -5))) && l[0].terms.includes(termForDay(l[0], -5)), 'negative day numbers also work');
  assert.equal(termForDay(parseLists('One | wikipedia | only')[0], 99), 'only');
  assert.deepEqual(shuffle([1, 2, 3, 4, 5], 'a'), shuffle([1, 2, 3, 4, 5], 'a'));
  assert.notDeepEqual(shuffle(Array.from({ length: 20 }, (_, i) => i), 'a'), shuffle(Array.from({ length: 20 }, (_, i) => i), 'b'));
  assert.deepEqual(parseLists(''), []);
}

// ---- 1b) monthly cycle (READ_CYCLE = "month"): a calendar month never shows a term twice
{
  const terms = Array.from({ length: 31 }, (_, i) => `t${i}`).join('; ');
  const [list] = parseLists(`Monthly | wikipedia | ${terms}`, { cycle: 'month' });
  const at = (y, m, d) => termForDay(list, Math.floor(Date.UTC(y, m - 1, d) / 86400000));
  for (const [y, m, len] of [[2026, 12, 31], [2027, 1, 31], [2027, 2, 28], [2027, 4, 30]]) {
    const seen = Array.from({ length: len }, (_, i) => at(y, m, i + 1));
    assert.equal(new Set(seen).size, len, `${y}-${m}: every day has its own term`);
  }
  assert.notDeepEqual([at(2027, 1, 1), at(2027, 1, 2), at(2027, 1, 3)], [at(2027, 3, 1), at(2027, 3, 2), at(2027, 3, 3)], 'each month has its own order');
}

// ---- mock Wikipedia / Wikivoyage
const calls = [];
const ARTICLE = [
  'Cold chain is a supply chain that keeps products cold. It matters for fresh produce.',
  '',
  '',
  '== History ==',
  'Refrigerated ships began in the 1870s. Bananas & other fruit changed trade <a lot>.',
  '',
  '=== Early ships ===',
  'The first cargo went from Australia.',
  '',
  '== See also ==',
  'Something we should not keep.',
  '',
  '=== Sub of see also ===',
  'Also not kept.',
  '',
  '== Modern use ==',
  'Vaccines and fruit use cold chains today.',
  '',
  '== References ==',
  'Nobody wants these.',
].join('\n');

function mockFetch(opts = {}) {
  return async (url) => {
    const u = new URL(url);
    calls.push(url);
    if (opts.fail) return new Response('nope', { status: 503 });
    const q = Object.fromEntries(u.searchParams);
    assert.equal(q.action, 'query');
    assert.equal(q.format, 'json');
    if (q.list === 'search') {
      const term = q.srsearch;
      assert.equal(q.srprop, 'wordcount');
      return Response.json({ query: { search: [
        { title: `${term} stub`, wordcount: 2600 },
        { title: `${term} essay`, wordcount: 7000 },
        { title: `${term} guide`, wordcount: 3000 },
        { title: 'List of things', wordcount: 4000 },
        { title: `${term} tiny`, wordcount: 100 },
      ] } });
    }
    if (q.generator === 'search') {
      const term = q.gsrsearch;
      const pages = [
        { pageid: 1, title: `${term} (main)`, index: 2, extract: `Main article about ${term}. It has a good, long introduction that is more than sixty characters.`, description: 'Concept in trade' },
        { pageid: 2, title: 'List of things', index: 1, extract: 'This is a long list of things that should be skipped because it is a list page, ok?' },
        { pageid: 3, title: `${term} (disambiguation)`, index: 3, extract: `${term} may refer to:` },
        { pageid: 4, title: 'Tiny', index: 4, extract: 'Short.' },
        { pageid: 5, title: 'Other page', index: 5, extract: 'Another page with enough text so that it is valid for the list of articles shown.', description: '' },
        { pageid: 6, title: 'Missing page', index: 6, missing: true },
      ];
      return Response.json({ query: { pages } });
    }
    if (q.titles) {
      if (q.titles === 'Nowhere') return Response.json({ query: { pages: [{ title: 'Nowhere', missing: true }] } });
      let extract = opts.big ? bigText() : ARTICLE;
      if (/ stub$/.test(q.titles)) extract = words(300);
      else if (/ essay$/.test(q.titles)) extract = words(9000);
      else if (/ guide$/.test(q.titles)) extract = words(opts.shortOnly ? 300 : 1800);
      return Response.json({ query: { pages: [{ pageid: 9, title: q.titles, fullurl: `https://${u.hostname}/wiki/${q.titles.replace(/ /g, '_')}`, description: 'Refrigerated supply chain', extract }] } });
    }
    throw new Error('unexpected request ' + url);
  };
}
function words(n) {
  return `This is the opening sentence of the article. It sets the scene.\n\n== Body ==\n${'word '.repeat(n).trim()}\n`;
}
function bigText() {
  const para = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(40);
  let t = 'Intro paragraph about a very large topic.\n\n';
  for (let i = 1; i <= 40; i++) t += `== Section ${i} ==\n${(para + '\n').repeat(12)}\n`;
  return t;
}

// ---- 2) searching
{
  const items = await searchArticles('wikipedia', 'cold chain', { fetchImpl: mockFetch() });
  assert.deepEqual(items.map((i) => i.title), ['cold chain (main)', 'Other page'], 'lists, disambiguation, tiny and missing pages are dropped, order follows search rank');
  assert.equal(items[0].id, 'w:cold chain (main)');
  assert.equal(items[0].author, 'Wikipedia | Concept in trade');
  assert.equal(items[1].author, 'Wikipedia');
  assert.ok(items[0].description.startsWith('Main article'));
  const v = await searchArticles('wikivoyage', 'Japan', { fetchImpl: mockFetch() });
  assert.equal(v[0].id, 'v:Japan (main)');
  assert.ok(calls.some((c) => c.startsWith('https://en.wikivoyage.org/w/api.php')));
  assert.ok(calls.every((c) => new URL(c).searchParams.get('redirects') === '1'));
  const picks = await todaysPicks(parseLists(LISTS), 0, { fetchImpl: mockFetch() });
  assert.equal(picks.length, 4, 'one pick per list');
  await assert.rejects(() => todaysPicks(parseLists(LISTS), 0, { fetchImpl: mockFetch({ fail: true }) }), /could not be reached/, 'when every list fails the reader gets an error, not an empty list');
}

// ---- 2b) one article per list per day, worth 5 to 10 minutes
{
  const list = parseLists(LISTS)[0];
  const before = calls.length;
  const pick = await pickForList(list, 100, { fetchImpl: mockFetch() });
  assert.ok(calls.length - before <= 4, `one search plus at most 3 checks (${calls.length - before} requests)`);
  assert.ok(pick.title.endsWith('guide'), 'the 300 word stub and the 9000 word essay are passed over');
  assert.equal(pick.author, 'Wikipedia | 7 min read');
  assert.equal(pick.minutes, 7);
  assert.ok(pick.description.startsWith('This is the opening sentence'), 'intro comes from the real text');
  assert.match(pick.description, /Press Fetch to download the full article \(about 7 min read\)\.$/);
  assert.ok(pick.id.startsWith('w:'));
  assert.deepEqual(await pickForList(list, 100, { fetchImpl: mockFetch() }), pick, 'the same day always gives the same article');
  const tomorrow = await pickForList(list, 101, { fetchImpl: mockFetch() });
  assert.notEqual(tomorrow.title, pick.title, 'another article the next day');
  const voyage = await pickForList(parseLists(LISTS)[2], 100, { fetchImpl: mockFetch() });
  assert.ok(voyage.id.startsWith('v:') && voyage.author.startsWith('Wikivoyage | '));
  const fallback = await pickForList(list, 100, { fetchImpl: mockFetch({ shortOnly: true }) });
  assert.ok(!fallback.title.endsWith('essay'), 'when nothing fits, the closest one wins');
  assert.equal(fileSafe('Kyoto/South'), 'Kyoto - South');
  assert.equal(fileSafe('What: a "test"?'), 'What - a - test');
  assert.equal(fileSafe('Plain title'), 'Plain title');
  assert.equal(readMinutes(1250), 5);
  assert.equal(readMinutes(2500), 10);
  assert.equal(readMinutes(10), 1);
}

// ---- 3) text -> sections -> chapters
{
  const s = parseExtract(ARTICLE);
  assert.deepEqual(s.map((x) => [x.level, x.title]), [[1, ''], [2, 'History'], [3, 'Early ships'], [2, 'Modern use']], 'See also / References and their subsections are removed');
  const ch = toChapters('Cold chain', s, { source: 'https://en.wikipedia.org/wiki/Cold_chain', rights: 'CC BY-SA', label: 'Wikipedia' });
  assert.deepEqual(ch.map((c) => c.title), ['Introduction', 'History', 'Modern use']);
  assert.ok(ch[0].body.startsWith('<h1>Cold chain</h1>'));
  assert.ok(ch[1].body.includes('<h3>Early ships</h3>'), 'a sub-heading stays inside its chapter');
  assert.ok(ch[1].body.includes('Bananas &amp; other fruit changed trade &lt;a lot&gt;.'), 'text is escaped');
  assert.ok(ch[2].body.includes('https://en.wikipedia.org/wiki/Cold_chain'), 'source link at the end');
  assert.ok(!ch.some((c) => c.body.includes('Nobody wants')));
  assert.deepEqual(parseId('w:Cold chain'), { siteKey: 'wikipedia', site: { host: 'en.wikipedia.org', prefix: 'w', label: 'Wikipedia' }, title: 'Cold chain' });
  assert.equal(parseId('x:Foo'), null);
  assert.equal(parseId(''), null);
  assert.equal(parseId('w:'), null);
}

// ---- 4) routes
const env = { READ_LISTS: LISTS, DEFAULT_TZ: 'Asia/Jakarta' };
const get = (p, o) => handleRead(new Request('https://x.test' + p), env, new URL('https://x.test' + p), { fetchImpl: mockFetch(o), now: NOW });
{
  const lists = await (await get('/read/lists')).json();
  assert.equal(lists.lists[0].id, 'today');
  assert.equal(lists.lists.length, 5); // today + 4 topics (the status entry moved to "My day")
  assert.ok(JSON.stringify(lists).length < 16 * 1024, 'lists answer is under the firmware 16 KB cap');

  const today = await (await get('/read/list?list=today')).json();
  assert.equal(today.items.length, 4);

  const one = await (await get('/read/list?list=ships-and-ports')).json();
  assert.ok(one.term === 'container ship' || one.term === 'seaport');
  assert.equal(one.items.length, 1, 'exactly one article per list per day');
  assert.match(one.items[0].author, /min read$/);
  const nextAt = (n) => handleRead(new Request('https://x.test/'), env, new URL('https://x.test/read/list?list=logistics-and-supply-chain'), { fetchImpl: mockFetch(), now: new Date(NOW.getTime() + n * 86400000) });
  const titles = new Set([(await (await nextAt(0)).json()).items[0].title]);
  for (let n = 1; n <= 4; n++) titles.add((await (await nextAt(n)).json()).items[0].title);
  assert.ok(titles.size >= 3, `a different article on different days (${titles.size} distinct in 5 days)`);

  const unknown = await get('/read/list?list=nope');
  assert.equal(unknown.status, 404);
  assert.equal((await get('/read/nothing')).status, 404);
  const down = await get('/read/list?list=ships-and-ports', { fail: true });
  assert.equal(down.status, 502, 'upstream failure is a clean error');
  assert.equal((await get('/read/list?list=today', { fail: true })).status, 502, "today's picks also report the failure");
  assert.equal((await get('/read/article.epub?id=bad')).status, 400);
  assert.equal((await get('/read/article.epub?id=w:Nowhere')).status, 404);
}

// ---- 5) topics saved in /admin replace the ones in wrangler.toml
{
  const withSettings = (s) => ({ ...env, WP_STORE: { get: async (k) => (k === 'cfg:settings' ? s : null) } });
  const titlesFor = async (s) => {
    const u = new URL('https://x.test/read/lists');
    const res = await handleRead(new Request(u), withSettings(s), u, { fetchImpl: mockFetch(), now: NOW });
    return (await res.json()).lists.map((l) => l.title);
  };
  assert.deepEqual(await titlesFor({ readLists: 'Coffee | wikipedia | espresso; coffee bean' }), ["Today's picks", 'Coffee']);
  assert.equal((await titlesFor({ readLists: '' })).length, 5, 'empty means the wrangler.toml lists');
  assert.equal((await titlesFor(null)).length, 5);

  assert.equal(sanitizeSettings({ readLists: ' Coffee | Wikipedia | espresso \r\n\r\n' }).readLists, 'Coffee | Wikipedia | espresso');
  assert.throws(() => sanitizeSettings({ readLists: 'Coffee | blog | espresso' }), /Topic line 1/);
  assert.throws(() => sanitizeSettings({ readLists: 'A | wikipedia | a\nonly a title' }), /Topic line 2/);
  assert.throws(() => sanitizeSettings({ readLists: Array.from({ length: 13 }, (_, i) => `T${i} | wikipedia | x`).join('\n') }), /12/);
}

// ---- 5) the EPUB
function unzip(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let end = buf.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50, 'end of central directory');
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const files = [];
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = Buffer.from(buf.subarray(p + 46, p + 46 + nlen)).toString('utf8');
    const lnlen = v.getUint16(off + 26, true);
    const data = buf.subarray(off + 30 + lnlen, off + 30 + lnlen + csize);
    const raw = method === 8 ? zlib.inflateRawSync(Buffer.from(data)) : Buffer.from(data);
    assert.equal(raw.length, size, name + ' size');
    files.push({ name, method, text: raw.toString('utf8') });
    p += 46 + nlen;
  }
  return files;
}
{
  const res = await get('/read/article.epub?id=' + encodeURIComponent('w:Cold chain'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'application/epub+zip');
  const buf = new Uint8Array(await res.arrayBuffer());
  fs.writeFileSync(path.join(outDir, 'sample-article.epub'), buf);
  assert.ok(buf.length < 20_000, `small article is small (${buf.length} B)`);
  const files = unzip(buf);
  assert.equal(files[0].name, 'mimetype');
  assert.equal(files[0].method, 0, 'mimetype is stored');
  assert.equal(files[0].text, 'application/epub+zip');
  const names = files.map((f) => f.name);
  for (const n of ['META-INF/container.xml', 'OEBPS/content.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx', 'OEBPS/c1.xhtml', 'OEBPS/c2.xhtml', 'OEBPS/c3.xhtml']) assert.ok(names.includes(n), n);
  const opf = files.find((f) => f.name === 'OEBPS/content.opf').text;
  assert.ok(opf.includes('<dc:title>Cold chain</dc:title>'));
  assert.ok(opf.includes('<dc:creator>Wikipedia</dc:creator>'));
  assert.ok(opf.includes('<itemref idref="c3"/>'));
  assert.ok(opf.includes('2026-12-12T00:00:00Z'), 'modified time is UTC');
  const c1 = files.find((f) => f.name === 'OEBPS/c1.xhtml').text;
  assert.ok(c1.includes('Cold chain is a supply chain'));
  assert.ok(!files.some((f) => f.text.includes('Nobody wants')));
}

// ---- 6) a very large article is cut and split into chapters under the size limit
{
  const res = await get('/read/article.epub?id=' + encodeURIComponent('w:Big'), { big: true });
  const buf = new Uint8Array(await res.arrayBuffer());
  fs.writeFileSync(path.join(outDir, 'sample-big.epub'), buf);
  const files = unzip(buf);
  const chapters = files.filter((f) => /OEBPS\/c\d+\.xhtml/.test(f.name));
  assert.ok(chapters.length > 5 && chapters.length < 45, `chapters: ${chapters.length}`);
  assert.ok(Math.max(...chapters.map((c) => c.text.length)) < 60_000, 'no single chapter file is huge (the reader has little memory)');
  assert.ok(files.find((f) => f.name === 'OEBPS/c' + chapters.length + '.xhtml').text.includes('shortened'), 'says so when shortened');
  assert.ok(buf.length < 1_000_000, `epub ${buf.length} B stays under 1 MB`);
  console.log(`big article: ${chapters.length} chapters, ${buf.length} bytes`);
}

// ---- 7) direct builder: titles with markup characters stay valid XML
{
  const buf = await buildEpub({ id: 'w:A&B', title: 'A & B <c>', author: 'Wikipedia', source: 'https://x/?a=1&b=2', rights: 'r', chapters: [{ title: 'T "1"', body: '<p>x</p>' }], modified: '2026-12-12T00:00:00Z' });
  const opf = unzip(buf).find((f) => f.name === 'OEBPS/content.opf').text;
  assert.ok(opf.includes('A &amp; B &lt;c&gt;') && opf.includes('a=1&amp;b=2'));
}

console.log('read: all assertions passed');
