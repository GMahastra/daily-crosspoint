// Replaces the "Today read" topics for one month and remembers them, so none comes back within a year.
//
//   node scripts/set-topics.mjs topics/2027-01.json             checks, then rewrites wrangler.toml and topics/history.json
//   node scripts/set-topics.mjs topics/2027-01.json --search    also asks Wikipedia that every term finds something
//
// The input is { "List title": ["term", ... 31 of them], ... } with the same list titles as READ_LISTS.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseLists, SITES } from '../src/read/wiki.js';

export const PER_LIST = 31; // one per day, also in a 31-day month
const MONTHS_KEPT_APART = 13; // 13, so that even the 31st and the 1st are a full year apart
const BLOCK = /READ_LISTS = """\r?\n([\s\S]*?)"""/;

const norm = (t) => String(t).toLowerCase().replace(/\s+/g, ' ').trim().replace(/s$/, '');
const index = (month) => { const [y, m] = month.split('-').map(Number); return y * 12 + m - 1; };

export function applyTopics({ toml, history, month, sets }) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('The month must look like 2027-01');
  const block = BLOCK.exec(toml);
  if (!block) throw new Error('READ_LISTS not found in wrangler.toml');
  const lists = parseLists(block[1]);
  const titles = lists.map((l) => l.title);
  if (Object.keys(sets).sort().join('|') !== [...titles].sort().join('|')) throw new Error(`The lists must be exactly: ${titles.join(', ')}`);

  const used = new Map();
  for (const [m, terms] of Object.entries(history)) {
    const age = index(month) - index(m);
    if (age >= 0 && age <= MONTHS_KEPT_APART) for (const t of terms) used.set(norm(t), m);
  }
  const fresh = new Set();
  const problems = [];
  for (const title of titles) {
    const terms = sets[title];
    if (!Array.isArray(terms) || terms.length !== PER_LIST) { problems.push(`${title} needs ${PER_LIST} terms, has ${terms?.length}`); continue; }
    for (const t of terms) {
      if (!String(t).trim() || /[;|"\\\n]/.test(t)) problems.push(`"${t}" has an empty value or a forbidden character`);
      else if (used.has(norm(t))) problems.push(`"${t}" was used in ${used.get(norm(t))}`);
      else if (fresh.has(norm(t))) problems.push(`"${t}" is listed twice`);
      fresh.add(norm(t));
    }
  }
  if (problems.length) throw new Error(problems.join('\n'));

  const nl = toml.includes('\r\n') ? '\r\n' : '\n';
  const lines = lists.map((l) => `${l.title} | ${l.site} | ${sets[l.title].map((t) => t.trim()).join('; ')}`);
  if (lines.join('\n').length > 4000) throw new Error('Too long for the /admin box (4000 characters): use shorter terms');
  return {
    toml: toml.replace(BLOCK, () => `READ_LISTS = """${nl}${lines.join(nl)}${nl}"""`),
    history: { ...history, [month]: [...(history[month] || []), ...titles.flatMap((t) => sets[t].map((x) => x.trim()))] },
  };
}

// One light request per term, one at a time. Wikipedia answers 429 when asked too fast and says how long to wait.
async function hasArticle(site, term) {
  const url = new URL(`https://${SITES[site].host}/w/api.php`);
  url.search = new URLSearchParams({ action: 'query', format: 'json', list: 'search', srsearch: term, srnamespace: '0', srlimit: '1' });
  const agent = 'crosspoint-daily-topics/1 (personal e-reader reading list; monthly term check)';
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': agent, 'Api-User-Agent': agent } });
    if (res.ok) return ((await res.json()).query?.search || []).length > 0;
    if (res.status !== 429 || attempt === 6) throw new Error(`${SITES[site].host} answered ${res.status}`);
    const wait = Number(res.headers.get('retry-after')) || attempt * 10;
    console.log(`  asked to wait ${wait}s`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}

async function checkSearch(lists) {
  const all = lists.flatMap((list) => list.terms.map((term) => ({ list, term })));
  const empty = [];
  for (const [i, { list, term }] of all.entries()) {
    if (!(await hasArticle(list.site, term))) empty.push(`${list.title}: "${term}"`);
    if ((i + 1) % 20 === 0 || i + 1 === all.length) console.log(`checked ${i + 1}/${all.length}, nothing found for ${empty.length}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (empty.length) throw new Error(`Nothing found for:\n${empty.join('\n')}`);
}

async function main([file, flag]) {
  const month = /(\d{4}-\d{2})\.json$/.exec(file || '')?.[1];
  if (!month) throw new Error('Usage: node scripts/set-topics.mjs topics/YYYY-MM.json [--search]');
  const sets = JSON.parse(readFileSync(file, 'utf8'));
  const toml = readFileSync('wrangler.toml', 'utf8');
  const history = JSON.parse(readFileSync('topics/history.json', 'utf8'));
  const out = applyTopics({ toml, history, month, sets });

  if (flag === '--search') await checkSearch(parseLists(BLOCK.exec(out.toml)[1]));

  writeFileSync('wrangler.toml', out.toml);
  writeFileSync('topics/history.json', `${JSON.stringify(out.history, null, 1)}\n`);
  console.log(`Topics for ${month} written (${out.history[month].length} terms on record for that month).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exit(1); });
}
