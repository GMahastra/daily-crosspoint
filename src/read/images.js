// Pictures for Today read articles, made for an e-ink panel:
//   1. find the pictures used in the article (Wikipedia / Wikivoyage, openly licensed only)
//   2. download a small version of each, decode it to gray
//   3. stretch the contrast, lift the shadows, dither to the panel's 4 gray levels
//   4. save as a small 8-bit gray PNG
// Everything is best effort: any picture that cannot be used is skipped, the article is still delivered.

import { decode as decodePng } from 'fast-png';
import jpeg from 'jpeg-js';
import { crc32 } from '../crc32.js';
import { SITES } from './wiki.js';

const UA = 'crosspoint-daily/2 (personal e-reader reading list; Cloudflare Worker)';
export const IMAGE_WIDTH = 440;           // fits the 480 and 528 px wide panels with a small margin
const MAX_BYTES = 1_500_000;              // do not even try to decode something bigger than this
const MAX_PIXELS = 1_200_000;
const SKIP_NAME = /(flag|icon|logo|symbol|commons-|wikimedia|wiktionary|wikiquote|wikisource|wikidata|edit-|ambox|question[_ ]book|padlock|pictogram|stub|portal|disambig|increase|decrease|steady|map[_ ]pin|location[_ ]dot|arrow|blank|\bpng_?crop|red_pog|cscr-|ooui|nuvola|crystal_clear|gnome-|emblem|coat[_ ]of[_ ]arms|seal[_ ]of|signature|autograph|sound|speaker|audio|loudspeaker|star[_ ]full|rating)/i;
const LEVELS = [0, 85, 170, 255];

const plain = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function wikiApi(siteKey, params, fetchImpl) {
  const url = new URL(`https://${SITES[siteKey].host}/w/api.php`);
  const p = { format: 'json', formatversion: '2', ...params };
  for (const [k, v] of Object.entries(p)) url.searchParams.set(k, String(v));
  const res = await fetchImpl(url.toString(), {
    headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json' },
    cf: { cacheTtl: 3600, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`${SITES[siteKey].host} answered ${res.status}`);
  return res.json();
}

/**
 * Pictures of an article, in the order they appear on the page, that are openly licensed and big enough to be worth showing.
 * @returns {Promise<Array<{file:string, url:string, width:number, height:number, credit:string}>>}
 */
export async function findImages(siteKey, title, { max = 3, fetchImpl = fetch } = {}) {
  if (!max) return [];
  const parsed = await wikiApi(siteKey, { action: 'parse', page: title, prop: 'images', redirects: '1' }, fetchImpl);
  const names = ((parsed && parsed.parse && parsed.parse.images) || [])
    .filter((n) => /\.(jpe?g|png|svg)$/i.test(n) && !SKIP_NAME.test(n))
    .slice(0, 14);
  if (!names.length) return [];
  const info = await wikiApi(siteKey, {
    action: 'query', titles: names.map((n) => `File:${n}`).join('|'), prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(IMAGE_WIDTH), iiextmetadatafilter: 'Artist|LicenseShortName|ImageDescription|NonFree',
  }, fetchImpl);
  const pages = (info && info.query && info.query.pages) || [];
  const byName = new Map(pages.map((p) => [String(p.title || '').replace(/^[^:]+:/, '').replace(/ /g, '_'), p]));
  const out = [];
  for (const n of names) {
    const page = byName.get(n.replace(/ /g, '_'));
    const ii = page && page.imageinfo && page.imageinfo[0];
    if (!ii || !ii.thumburl) continue;
    if (!/^image\/(jpeg|png|svg\+xml)$/.test(ii.mime || '')) continue;
    if ((ii.width || 0) < 250 || (ii.height || 0) < 120) continue;
    const aspect = ii.width / ii.height;
    if (aspect > 4 || aspect < 0.25) continue;
    const meta = ii.extmetadata || {};
    const license = plain(meta.LicenseShortName && meta.LicenseShortName.value);
    if (!license || /non-?free|fair use/i.test(license) || (meta.NonFree && meta.NonFree.value)) continue; // openly licensed only
    const artist = plain(meta.Artist && meta.Artist.value).slice(0, 80);
    out.push({
      file: n.replace(/_/g, ' '),
      url: ii.thumburl,
      width: ii.thumbwidth || IMAGE_WIDTH,
      height: ii.thumbheight || Math.round(IMAGE_WIDTH / aspect),
      credit: `${n.replace(/_/g, ' ')}${artist ? `, ${artist}` : ''}, ${license}`,
      alt: plain(meta.ImageDescription && meta.ImageDescription.value).slice(0, 140),
    });
    if (out.length >= max) break;
  }
  return out;
}

// ------------------------------------------------------------------ pixels

/** Raw file bytes -> { width, height, gray: Uint8Array } */
export function decodeToGray(bytes) {
  let width, height, rgba;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const img = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 96 });
    ({ width, height } = img); rgba = img.data;
  } else if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const img = decodePng(bytes);
    width = img.width; height = img.height;
    if (width * height > MAX_PIXELS) throw new Error('picture too large');
    const ch = img.channels, d = img.data, shift = img.depth === 16 ? 8 : 0;
    const scale = img.depth < 8 ? 255 / ((1 << img.depth) - 1) : 1;
    rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      let r, g, b, a = 255;
      if (img.palette) {
        const c = img.palette[d[i]] || [255, 255, 255]; r = c[0]; g = c[1]; b = c[2];
        if (img.transparency && img.transparency[d[i]] !== undefined) a = img.transparency[d[i]];
      } else if (ch === 1 || ch === 2) {
        r = g = b = (d[i * ch] >> shift) * scale; if (ch === 2) a = d[i * 2 + 1] >> shift;
      } else {
        r = d[i * ch] >> shift; g = d[i * ch + 1] >> shift; b = d[i * ch + 2] >> shift; if (ch === 4) a = d[i * 4 + 3] >> shift;
      }
      rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = b; rgba[i * 4 + 3] = a;
    }
  } else {
    throw new Error('unsupported picture type');
  }
  if (!width || !height || width * height > MAX_PIXELS) throw new Error('picture too large');
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const a = rgba[i * 4 + 3] / 255; // see-through parts become white paper
    const lum = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    gray[i] = Math.round(lum * a + 255 * (1 - a));
  }
  return { width, height, gray };
}

/**
 * Stretch the contrast, lift the shadows (e-ink crushes dark grays), then Floyd-Steinberg dither to 4 levels.
 * Returns pixel values from LEVELS (0, 85, 170, 255).
 */
export function prepareForEink(gray, width, height, { shadows = 0.5 } = {}) {
  const hist = new Uint32Array(256);
  for (const v of gray) hist[v]++;
  const cut = gray.length * 0.01;
  let lo = 0, hi = 255, acc = 0;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > cut) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > cut) { hi = i; break; } }
  if (hi - lo < 40) { lo = 0; hi = 255; }
  const vals = new Float32Array(gray.length);
  for (let i = 0; i < vals.length; i++) {
    const t = Math.min(1, Math.max(0, (gray[i] - lo) / (hi - lo)));
    vals[i] = (1 - Math.pow(1 - t, 1 + shadows)) * 255;
  }
  const out = new Uint8Array(vals.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = Math.min(255, Math.max(0, vals[i]));
      const lvl = Math.min(3, Math.max(0, Math.round(old / 85)));
      out[i] = LEVELS[lvl];
      const err = old - LEVELS[lvl];
      if (x + 1 < width) vals[i + 1] += (err * 7) / 16;
      if (y + 1 < height) {
        if (x > 0) vals[i + width - 1] += (err * 3) / 16;
        vals[i + width] += (err * 5) / 16;
        if (x + 1 < width) vals[i + width + 1] += err / 16;
      }
    }
  }
  return out;
}

async function zlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** 8-bit gray PNG (every decoder understands it; deflate keeps the 4 level picture small). */
export async function encodeGrayPng(pixels, width, height) {
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1); // filter byte 0
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width); v.setUint32(4, height); ihdr[8] = 8; ihdr[9] = 0; // 8-bit, grayscale
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}

/** Downloads and converts one picture. Returns null when it cannot be used. */
export async function makePicture(img, { fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(img.url, { headers: { 'User-Agent': UA }, cf: { cacheTtl: 86400, cacheEverything: true } });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return null;
    const { width, height, gray } = decodeToGray(bytes);
    const png = await encodeGrayPng(prepareForEink(gray, width, height), width, height);
    return { ...img, width, height, data: png };
  } catch (err) {
    console.error('picture skipped:', img.file, err && err.message ? err.message : err);
    return null;
  }
}

/** The pictures for an article, converted. Never throws. */
export async function articlePictures(siteKey, title, { max = 3, fetchImpl = fetch } = {}) {
  try {
    const found = await findImages(siteKey, title, { max, fetchImpl });
    const done = [];
    for (const f of found) { // one at a time: keeps memory and CPU low
      const p = await makePicture(f, { fetchImpl });
      if (p) done.push(p);
    }
    return done;
  } catch (err) {
    console.error('pictures failed:', err && err.message ? err.message : err);
    return [];
  }
}
