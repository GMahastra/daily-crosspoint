// Wikipedia and Wikivoyage access for the "Today read" menu on the reader.
//   lists   edited in /admin, or configured in wrangler.toml (READ_LISTS); each list has search terms that are shuffled day by day
//   pick    ONE article per list per day, chosen so it is about 5 to 10 minutes of reading
//   article the full text, turned into chapters for an EPUB (only fetched when you pick it on the reader)

import { xml } from './epub.js';

export const SITES = {
  wikipedia: { host: 'en.wikipedia.org', prefix: 'w', label: 'Wikipedia' },
  wikivoyage: { host: 'en.wikivoyage.org', prefix: 'v', label: 'Wikivoyage' },
};
const BY_PREFIX = Object.fromEntries(Object.values(SITES).map((s) => [s.prefix, s]));

const UA = 'crosspoint-daily/2 (personal e-reader reading list; Cloudflare Worker)';
const SKIP_SECTIONS = new Set([
  'see also', 'references', 'external links', 'further reading', 'notes', 'footnotes', 'bibliography',
  'sources', 'citations', 'works cited', 'general references', 'gallery', 'cities', 'other destinations', 'go next',
]);
const MAX_CHAPTER_CHARS = 40_000;
const MAX_TOTAL_CHARS = 500_000;

export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'list';

/**
 * READ_LISTS: one list per line, "Title | site | term; term; term".  site = wikipedia | wikivoyage.
 * @returns {Array<{id:string,title:string,site:string,terms:string[]}>}
 */
export function parseLists(text, { cycle = '' } = {}) {
  const out = [];
  const seen = new Set();
  for (const raw of String(text || '').split('\n')) {
    const parts = raw.split('|').map((x) => x.trim());
    if (parts.length < 3) continue;
    const site = parts[1].toLowerCase();
    const terms = parts.slice(2).join('|').split(';').map((x) => x.trim()).filter(Boolean);
    if (!parts[0] || !SITES[site] || !terms.length) continue;
    let id = slug(parts[0]), n = 2;
    while (seen.has(id)) id = `${slug(parts[0])}-${n++}`;
    seen.add(id);
    out.push({ id, title: parts[0].slice(0, 40), site, terms, ...(cycle === 'month' && { cycle }) });
    if (out.length >= 12) break;
  }
  return out;
}

// ------------------------------------------------------------------ the daily pick

export const WORDS_PER_MIN = 250;
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 10;
const MIN_WORDS = MIN_MINUTES * WORDS_PER_MIN;
const MAX_WORDS = MAX_MINUTES * WORDS_PER_MIN;
// Search hits report the length of the wiki source, which is longer than the text you read.
// These ranges keep hits that are likely to be 5 to 10 minutes; each pick is then checked on its real text.
const PREFILTER = { wikipedia: [2200, 9000], wikivoyage: [900, 6000] };
const CHECK_AT_MOST = 3;

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = hash(String(seed));
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Same seed, same order. */
export function shuffle(items, seed) {
  const a = [...items];
  const r = rng(seed);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * The search term a list uses today. Every term is used once before any repeats, and the order is shuffled
 * again for each round, so it does not follow the order you wrote the terms in.
 */
export function termForDay(list, dayNumber) {
  const n = list.terms.length;
  if (n === 1) return list.terms[0];
  if (list.cycle === 'month') { // the list is replaced every month: day 1 to 31 each take their own term
    const date = new Date(dayNumber * 86400000);
    return shuffle(list.terms, `${list.id}:${date.getUTCFullYear()}-${date.getUTCMonth()}`)[(date.getUTCDate() - 1) % n];
  }
  const round = Math.floor(dayNumber / n);
  const order = shuffle(list.terms, `${list.id}:${round}`);
  const prevLast = shuffle(list.terms, `${list.id}:${round - 1}`)[n - 1];
  if (order[0] === prevLast) [order[0], order[1]] = [order[1], order[0]]; // no repeat across two rounds
  return order[((dayNumber % n) + n) % n];
}

async function api(site, params, fetchImpl) {
  const url = new URL(`https://${SITES[site].host}/w/api.php`);
  const p = { action: 'query', format: 'json', formatversion: '2', redirects: '1', ...params };
  for (const [k, v] of Object.entries(p)) url.searchParams.set(k, String(v));
  const go = () => fetchImpl(url.toString(), {
    headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json' },
    cf: { cacheTtl: 3600, cacheEverything: true },
  });
  let res = await go();
  if (res.status === 429) { // asked to slow down: wait what the site says (at most 3 s), then try once more
    const wait = Math.min(3000, Math.max(500, (Number(res.headers.get('retry-after')) || 1) * 1000));
    await new Promise((r) => setTimeout(r, wait));
    res = await go();
  }
  if (!res.ok) throw new Error(`${SITES[site].host} answered ${res.status}`);
  return res.json();
}

/** The title becomes part of a file name on the SD card (FAT), which cannot contain \ / : * ? " < > | */
export const fileSafe = (t) => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' - ').replace(/\s+/g, ' ').replace(/(?: - )+$/,'').trim();

const BORING = /^(list|lists|index|outline|timeline|glossary|portal|category|template|wikipedia|wikivoyage)\b[ :of]/i;

function cleanText(s) {
  return String(s || '').replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
}

/** Articles for one search term, with a short intro each. */
export async function searchArticles(site, term, { limit = 12, fetchImpl = fetch } = {}) {
  const data = await api(site, {
    generator: 'search', gsrsearch: term, gsrnamespace: '0', gsrlimit: String(Math.min(20, limit + 8)),
    prop: 'extracts|description', exintro: '1', explaintext: '1', exsentences: '3', exlimit: 'max',
  }, fetchImpl);
  const pages = (data && data.query && data.query.pages) || [];
  return pages
    .sort((a, b) => (a.index || 0) - (b.index || 0))
    .filter((p) => p.title && !p.missing && !BORING.test(p.title) && cleanText(p.extract).length >= 60 && !/may refer to:?$/i.test(cleanText(p.extract).slice(0, 400)) && !/\bmay refer to\b/i.test(cleanText(p.extract).slice(0, 200)))
    .slice(0, limit)
    .map((p) => ({
      id: `${SITES[site].prefix}:${p.title}`,
      title: p.title.slice(0, 80),
      author: `${SITES[site].label}${p.description ? ` | ${cleanText(p.description)}` : ''}`.slice(0, 70),
      description: cleanText(p.extract).slice(0, 700),
    }));
}

const countWords = (sections) => sections.reduce((n, s) => n + s.paras.reduce((m, p) => m + (p.split(/\s+/).filter(Boolean).length), 0), 0);
export const readMinutes = (words) => Math.max(1, Math.round(words / WORDS_PER_MIN));

async function searchHits(site, term, fetchImpl) {
  const data = await api(site, { list: 'search', srsearch: term, srnamespace: '0', srlimit: '40', srprop: 'wordcount' }, fetchImpl);
  const hits = (data && data.query && data.query.search) || [];
  return hits.filter((h) => h.title && !BORING.test(h.title)).map((h) => ({ title: h.title, wordcount: h.wordcount || 0 }));
}

/**
 * ONE article for this list today, worth about 5 to 10 minutes of reading. Nothing is stored: the same day always
 * gives the same article, tomorrow gives another one. Returns null when nothing suitable was found.
 */
export async function pickForList(list, dayNumber, { fetchImpl = fetch } = {}) {
  const term = termForDay(list, dayNumber);
  const hits = await searchHits(list.site, term, fetchImpl);
  const [lo, hi] = PREFILTER[list.site];
  let pool = hits.filter((h) => h.wordcount >= lo && h.wordcount <= hi);
  if (pool.length < 3) pool = pool.concat(hits.filter((h) => !pool.includes(h) && h.wordcount >= lo / 2));
  if (!pool.length) pool = hits;
  const order = shuffle(pool, `${list.id}:${dayNumber}:${term}`).slice(0, CHECK_AT_MOST);
  if (!order.length) return null;

  // One at a time, stop at the first article that really is 5 to 10 minutes: usually a single request.
  const fit = (c) => (c.words < MIN_WORDS ? MIN_WORDS - c.words : c.words > MAX_WORDS ? c.words - MAX_WORDS : 0);
  const checked = [];
  for (const h of order) {
    try {
      const a = await fetchArticle(list.site, h.title, { fetchImpl });
      if (!a) continue;
      const sections = parseExtract(a.text);
      const c = { a, sections, words: countWords(sections) };
      checked.push(c);
      if (fit(c) === 0) break;
    } catch { /* try the next candidate */ }
  }
  const best = checked.find((c) => fit(c) === 0) || [...checked].sort((x, y) => fit(x) - fit(y))[0];
  if (!best) return { id: `${SITES[list.site].prefix}:${order[0].title}`, title: fileSafe(order[0].title).slice(0, 80), author: SITES[list.site].label, description: '', term };

  // The intro alone can be a single sentence (common on Wikivoyage), so keep adding paragraphs until there is a real preview.
  let lead = '';
  for (const sec of best.sections) {
    for (const para of sec.paras) {
      if (lead.length >= 350) break;
      if (para.length < 40) continue;
      lead += (lead ? ' ' : '') + para;
    }
    if (lead.length >= 350) break;
  }
  if (lead.length > 650) { const cut = lead.slice(0, 650); lead = cut.slice(0, Math.max(cut.lastIndexOf('. ') + 1, 350)) || cut; }
  const minutes = readMinutes(best.words);
  return {
    id: `${SITES[list.site].prefix}:${best.a.title}`,
    title: fileSafe(best.a.title).slice(0, 80),
    author: `${SITES[list.site].label} | ${minutes} min read`,
    description: `${lead || cleanText(best.a.description)} | This is only a preview. Press Fetch to download the full article (about ${minutes} min read).`,
    minutes,
    term,
  };
}

/** The "today" list: one article from each list. Throws if every list failed. */
export async function todaysPicks(lists, dayNumber, { fetchImpl = fetch } = {}) {
  let failures = 0;
  const results = await Promise.all(lists.slice(0, 8).map((l) =>
    pickForList(l, dayNumber, { fetchImpl }).catch(() => { failures++; return null; })));
  if (lists.length && failures === Math.min(lists.length, 8)) throw new Error('Wikipedia could not be reached');
  return results.filter(Boolean);
}

// ------------------------------------------------------------------ full article

/** Splits wiki-style plain text ("== Heading ==") into sections. Level 1 = the lead. */
export function parseExtract(text) {
  const sections = [{ level: 1, title: '', paras: [] }];
  let skipLevel = 0; // inside a skipped section: skip until a heading of the same or higher rank
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const h = /^(={2,6})\s*(.+?)\s*\1$/.exec(t);
    if (h) {
      const level = h[1].length;
      if (skipLevel && level > skipLevel) continue;
      skipLevel = 0;
      if (SKIP_SECTIONS.has(h[2].toLowerCase())) { skipLevel = level; continue; }
      sections.push({ level, title: cleanText(h[2]), paras: [] });
    } else if (!skipLevel) {
      sections[sections.length - 1].paras.push(cleanText(t));
    }
  }
  return sections.filter((s) => s.level === 1 || s.paras.length);
}

function chunkParas(paras, max) {
  const out = [];
  let cur = [], n = 0;
  for (const p of paras) {
    if (n + p.length > max && cur.length) { out.push(cur); cur = []; n = 0; }
    cur.push(p); n += p.length;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Sections -> EPUB chapters. A chapter starts at every top-level (==) heading; deeper headings stay inside it. */
export function toChapters(title, sections, { source, rights, label, pictures = [] }) {
  const raw = [{ title: 'Introduction', head: `<h1>${xml(title)}</h1><p><i>${xml(label)}</i></p>`, paras: sections[0] ? sections[0].paras : [] }];
  for (const s of sections.slice(1)) {
    const last = raw[raw.length - 1];
    if (s.level === 2 || raw.length === 1) {
      raw.push({ title: s.title, head: `<h2>${xml(s.title)}</h2>`, paras: [...s.paras] });
    } else {
      last.paras.push(`\u0001h${Math.min(6, s.level)}\u0001${s.title}`, ...s.paras);
    }
  }
  // one picture at the top of each of the first chapters (the first one is the article's main picture)
  pictures.forEach((p, i) => {
    const c = raw[Math.min(i, raw.length - 1)];
    c.head += `<div style="text-align:center;margin:0.8em 0"><img src="${xml(p.name)}" alt="${xml(p.alt || p.file)}" width="${p.width}" height="${p.height}" style="max-width:100%;height:auto"/></div>`;
  });
  const out = [];
  let total = 0, truncated = false;
  for (const c of raw) {
    const parts = chunkParas(c.paras, MAX_CHAPTER_CHARS);
    if (!parts.length) parts.push([]);
    for (let i = 0; i < parts.length && !truncated; i++) {
      const size = parts[i].reduce((n, p) => n + p.length, 0);
      if (total + size > MAX_TOTAL_CHARS) { truncated = true; break; }
      total += size;
      const body = parts[i].map((p) => {
        const m = /^\u0001h(\d)\u0001(.*)$/.exec(p);
        return m ? `<h${m[1]}>${xml(m[2])}</h${m[1]}>` : `<p>${xml(p)}</p>`;
      }).join('');
      const name = parts.length > 1 ? `${c.title} (${i + 1})` : c.title;
      out.push({ title: name, body: (i === 0 ? c.head : `<h2>${xml(name)}</h2>`) + body });
    }
    if (truncated) break;
  }
  const credits = pictures.length
    ? `<p><small>Pictures (converted to gray for e-ink): ${pictures.map((p) => xml(p.credit)).join('; ')}.</small></p>` : '';
  const closing =
    `<hr/>${credits}<p><small>Source: <a href="${xml(source)}">${xml(source)}</a></small></p><p><small>${xml(rights)}</small></p>` +
    (truncated ? '<p><small>This article was shortened to fit the reader. The full text is at the address above.</small></p>' : '');
  out[out.length - 1].body += closing;
  return out;
}

export function parseId(id) {
  const m = /^([a-z]):(.{1,200})$/s.exec(String(id || ''));
  const site = m && BY_PREFIX[m[1]];
  if (!site) return null;
  return { siteKey: Object.keys(SITES).find((k) => SITES[k] === site), site, title: m[2] };
}

export async function fetchArticle(siteKey, title, { fetchImpl = fetch } = {}) {
  const data = await api(siteKey, {
    titles: title, prop: 'extracts|info|description', explaintext: '1', exsectionformat: 'wiki', inprop: 'url',
  }, fetchImpl);
  const page = data && data.query && data.query.pages && data.query.pages[0];
  if (!page || page.missing || !page.extract) return null;
  return { title: page.title, url: page.fullurl || `https://${SITES[siteKey].host}/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`, description: cleanText(page.description), text: page.extract };
}
