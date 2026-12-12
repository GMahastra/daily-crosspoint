// "Today read": the Worker side of the Today read menu on the reader (Home > Plugins > Today read).
//
//   GET /read/lists                 the lists shown first on the reader (JSON)
//   GET /read/list?list=<id>        today's ONE article for that list, 5 to 10 minutes of reading (JSON)
//   GET /read/article.epub?id=w:Title   the whole article as a small EPUB
//
// Texts come from Wikipedia and Wikivoyage (Creative Commons Attribution-ShareAlike).

import { buildEpub } from './epub.js';
import { articlePictures } from './images.js';
import { dayNumber } from '../wallpaper.js';
import { localParts } from '../common.js';
import { loadSettings } from '../store.js';
import { parseLists, pickForList, todaysPicks, fetchArticle, parseId, parseExtract, toChapters } from './wiki.js';

const TODAY = { id: 'today', title: "Today's picks" };
const RIGHTS = 'Text from the linked page is available under the Creative Commons Attribution-ShareAlike license. Authors are listed in the page history.';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export async function handleRead(request, env, url, { fetchImpl = fetch, now = new Date() } = {}) {
  // Topics saved in /admin win; wrangler.toml (READ_LISTS) is the default.
  const lists = parseLists((await loadSettings(env)).readLists || env.READ_LISTS, { cycle: env.READ_CYCLE });
  const tz = env.DEFAULT_TZ || 'Asia/Jakarta';
  const day = dayNumber(localParts(now, tz));
  const route = url.pathname.replace(/\/+$/, '');

  try {
    if (route === '/read/lists') {
      return json({ lists: [TODAY, ...lists.map((l) => ({ id: l.id, title: l.title }))] });
    }

    if (route === '/read/list') {
      const id = url.searchParams.get('list') || TODAY.id;
      if (id === TODAY.id) return json({ items: await todaysPicks(lists, day, { fetchImpl }) });
      const list = lists.find((l) => l.id === id);
      if (!list) return json({ items: [], error: 'Unknown list' }, 404);
      const pick = await pickForList(list, day, { fetchImpl });
      return json({ items: pick ? [pick] : [], term: pick ? pick.term : '' });
    }

    if (route === '/read/article.epub') {
      const ref = parseId(url.searchParams.get('id'));
      if (!ref) return json({ error: 'Unknown article id' }, 400);
      const article = await fetchArticle(ref.siteKey, ref.title, { fetchImpl });
      if (!article) return json({ error: 'Article not found' }, 404);
      const label = `${ref.site.label}${article.description ? `, ${article.description}` : ''}`;
      const maxPictures = Math.max(0, Math.min(6, parseInt(env.READ_IMAGES ?? '3', 10) || 0));
      const found = maxPictures ? await articlePictures(ref.siteKey, article.title, { max: maxPictures, fetchImpl }) : [];
      const pictures = found.map((p, n) => ({ ...p, name: `img${n + 1}.png` }));
      const chapters = toChapters(article.title, parseExtract(article.text), { source: article.url, rights: RIGHTS, label, pictures });
      const epub = await buildEpub({
        id: `${ref.site.prefix}:${article.title}`, title: article.title, author: ref.site.label, source: article.url,
        rights: RIGHTS, description: article.description, chapters, modified: now.toISOString().replace(/\.\d+Z$/, 'Z'),
        images: pictures.map((p) => ({ name: p.name, data: p.data })),
      });
      return new Response(epub, {
        headers: { 'Content-Type': 'application/epub+zip', 'Content-Length': String(epub.byteLength), 'Cache-Control': 'no-store, no-transform' },
      });
    }
  } catch (err) {
    console.error('read failed:', err && err.stack ? err.stack : err);
    return json({ error: 'Could not reach Wikipedia right now' }, 502);
  }
  return json({ error: 'Not found' }, 404);
}
