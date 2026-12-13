// Cloudflare Worker: renders a sleep screen as a BMP for a CrossPoint (Xteink) reader.
//
//   GET /?screen=auto&lat=-6.18&lon=106.63&city=Tangerang&key=SECRET
//
// Query parameters (all optional; defaults come from wrangler.toml [vars]):
//   screen       auto | cheat | daily | agenda | tasks | wallpaper   (auto follows SCHEDULE)
//   wallpaper    name of one picture in ./wallpapers (file name without extension); default rotates
//   lat, lon     weather location
//   city         label shown above the weather
//   tz           IANA time zone (default Asia/Jakarta)
//   device       x3 (528x792) | x4 (480x800) | WIDTHxHEIGHT for another reader
//   key          access key, required only if you set the TOKEN secret
//   bpp          2 (default, ~105 KB) or 8 (fallback, ~419 KB)
//   fmt          bmp (default) | png (preview in a browser) | svg
//   demo=1       fixed sample weather, calendar and tasks, no network calls (for previews)
//   now          with demo=1: pretend it is this time, e.g. 2026-12-12T06:49:00+07:00

import { initWasm, Resvg } from '@resvg/resvg-wasm';
import resvgWasm from '../node_modules/@resvg/resvg-wasm/index_bg.wasm';
import interRegular from '../fonts/Inter-Regular.ttf';
import interBold from '../fonts/Inter-Bold.ttf';
import interExtraBold from '../fonts/Inter-ExtraBold.ttf';

import { buildSvg } from './render.js';
import { rasterize } from './raster.js';
import { encodeBmp2, encodeBmp8 } from './bmp.js';
import { fetchWeather, demoWeather } from './weather.js';
import { loadAgenda, demoAgenda } from './data.js';
import { localParts, footerBox, ymd, fmtHm } from './common.js';
import { cached, getPicture, putPicture, hashKey, WEATHER_SECONDS, AGENDA_SECONDS } from './cache.js';
import { DEVICES, panel } from './devices.js';
import { WALLPAPERS } from '../generated/wallpapers.js';
import { pickWallpaper, overlayPhoto } from './wallpaper.js';
import { encodePngGray } from './png.js';
import { handleRead } from './read/index.js';
import { handleDay } from './day.js';
import { handleBusy } from './busymenu.js';
import { wrongKeyResponse } from './wrongkey.js';
import { allowed } from './limit.js';
import { currentSign, signFor, AVAILABLE_SIGN } from './busy.js';
import { handleInbox } from './inbox.js';
import { recordStatus } from './status.js';
import { handleAdmin } from './admin/index.js';
import privacyHtml from './privacy.html';
import { listStored, loadStored, loadSettings } from './store.js';
import { pickScreen, SCREEN_NAMES } from './schedule.js';

const CACHE_SECONDS = 300; // keeps CPU use tiny and a switch of screen at most 5 min late
const NEEDS_WEATHER = new Set(['daily', 'cheat']);
const NEEDS_AGENDA = new Set(['agenda', 'tasks', 'cheat']);

let wasmReady;
const ensureWasm = () => (wasmReady ??= initWasm(resvgWasm));
const fonts = () => [interRegular, interBold, interExtraBold].map((b) => new Uint8Array(b));

// The picture page of a "My day" book.
async function renderPng(svg, width, height) {
  await ensureWasm();
  const { indices } = rasterize({ Resvg, svg, fonts: fonts(), width, height });
  return encodePngGray(width, height, indices);
}

function text(status, body) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function num(value, fallback, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

function validTz(tz, fallback) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return fallback;
  }
}

// Constant-time-ish string compare (avoids early exit on the first differing character).
function safeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(a), y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

const lines = (s, max) => String(s || '').split(/[|\n]/).map((x) => x.trim()).filter(Boolean).slice(0, max);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const q = url.searchParams;

    // Admin page (password login, upload wallpapers). Has its own login, so it comes before the access key check.
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return handleAdmin(request, env, url);

    if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Method not allowed');

    // Public privacy policy (Google's consent screen must be able to read it), so it comes before the access key check.
    if (url.pathname === '/privacy' || url.pathname === '/privacy/') {
      return new Response(request.method === 'HEAD' ? null : privacyHtml, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
      });
    }

    // Optional access key. Set it with:  npx wrangler secret put TOKEN
    // Every keyed request counts, right key or not: counting only wrong ones would still let a guesser through.
    if (env.TOKEN && !(await allowed(env.KEY_LIMIT, request))) return text(429, 'Too many requests. Wait a minute.');
    if (env.TOKEN && !safeEqual(q.get('key') || '', String(env.TOKEN))) return wrongKeyResponse(url) || text(401, 'Unauthorized');

    // Today read menu (Wikipedia / Wikivoyage articles for the reader's Plugins menu)
    if (url.pathname.startsWith('/read/')) return handleRead(request, env, url);
    if (url.pathname.startsWith('/inbox/')) return handleInbox(request, env, url);
    if (url.pathname.startsWith('/day/')) return handleDay(request, env, url, { renderPng });
    if (url.pathname.startsWith('/busy/')) return handleBusy(request, env, url);

    const demo = q.get('demo') === '1';
    const fmt = ['bmp', 'png', 'svg'].includes(q.get('fmt')) ? q.get('fmt') : 'bmp';
    const bpp = q.get('bpp') === '8' ? 8 : 2;

    // Edge cache for real BMP requests (keyed by the full URL, so per-location, per-screen, per-key).
    // (Cloudflare does not cache on *.workers.dev hostnames; there this is simply a harmless miss.)
    // Desk sign (busy status or desk mode): checked before any cache, so a change is never hidden by an older picture.
    const signTz = validTz(q.get('tz') || env.DEFAULT_TZ || 'Asia/Jakarta', 'Asia/Jakarta');
    let desk = !demo && fmt === 'bmp' ? await currentSign(env, new Date(), signTz) : null;
    if (demo && (q.get('screen') === 'busy' || q.get('screen') === 'available')) { // sample preview
      const t = Date.now();
      desk = { screen: q.get('screen'), sign: q.get('screen') === 'available' ? AVAILABLE_SIGN : signFor({ label: 'BUSY', note: 'Deep in something. Message me.', icon: q.get('icon') || 'coffee', setAt: t, until: t + 3600000 }, signTz) };
    }

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    if (!desk && !demo && fmt === 'bmp') {
      try {
        const hit = await cache.match(cacheKey);
        if (hit) return hit;
      } catch { /* cache unavailable: render normally */ }
    }

    try {
      const { name: device, width, height } = panel(q.get('device')) || panel(env.DEVICE) || panel('x3');
      const lat = num(q.get('lat') ?? env.DEFAULT_LAT, -6.1783, -90, 90);
      const lon = num(q.get('lon') ?? env.DEFAULT_LON, 106.6319, -180, 180);
      const tz = validTz(q.get('tz') || env.DEFAULT_TZ || 'Asia/Jakarta', 'Asia/Jakarta');
      const lang = 'en'; // all on-screen text is English
      let city = (q.get('city') || env.DEFAULT_CITY || '').trim().slice(0, 24);
      if (!city) city = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;

      // where this reader is, so "My day" shows the weather for the same city
      const where = q.get('lat') !== null && q.get('lon') !== null ? { lat, lon, city } : {};

      const started = Date.now();
      let now = new Date();
      if (demo && q.get('now')) {
        const t = new Date(q.get('now'));
        if (!Number.isNaN(t.getTime())) now = t;
      }

      if (desk) {
        const svg = buildSvg({ screen: desk.screen, width, height, now, tz, lang, sign: desk.sign, owner: { en: String(env.OWNER_EN || ''), id: String(env.OWNER_ID || '') } });
        const headers = { 'X-Screen': desk.screen, 'Cache-Control': 'no-store, no-transform' };
        if (fmt === 'svg') return new Response(svg, { headers: { ...headers, 'Content-Type': 'image/svg+xml' } });
        await ensureWasm();
        const { indices, png } = rasterize({ Resvg, svg, fonts: fonts(), width, height });
        const body = fmt === 'png' ? png() : bpp === 8 ? encodeBmp8(width, height, indices) : encodeBmp2(width, height, indices);
        if (!demo && fmt === 'bmp') {
          ctx.waitUntil(recordStatus(env, { at: new Date().toISOString(), screen: desk.screen, wallpaper: '', device, ...where, ms: Date.now() - started, weather: 'none', calendar: 'none', tasks: 'none' }));
        }
        return new Response(body, { headers: { ...headers, 'Content-Type': fmt === 'png' ? 'image/png' : 'image/bmp', 'Content-Length': String(body.byteLength) } });
      }

      // Settings saved on /admin win over wrangler.toml (anything not saved there falls back to it).
      const settings = await loadSettings(env);
      const schedule = settings.schedule ?? env.SCHEDULE;
      const rotate = settings.rotate ?? env.WALLPAPER_ROTATE;
      const pinned = settings.pin !== undefined ? settings.pin : env.WALLPAPER;
      const noteText = settings.notes ?? env.NOTES;

      // Which screen? "auto" (also used when the value is unknown) follows the schedule, unless the admin page pins one screen.
      let screen = String(q.get('screen') || env.DEFAULT_SCREEN || 'auto').toLowerCase();
      if (!SCREEN_NAMES.includes(screen)) {
        screen = SCREEN_NAMES.includes(settings.mode) ? settings.mode : pickScreen(schedule, localParts(now, tz));
      }

      // Wallpapers are prepared for the X3 and X4 only; other sizes show the daily page instead.
      if (screen === 'wallpaper' && !Object.hasOwn(DEVICES, device)) screen = 'daily';

      // Wallpaper screen: choose today's picture (it is laid over the page after drawing).
      // Pictures come from two places: built in at deploy time (./wallpapers) and uploaded on /admin (KV).
      let pick = null, wallpaperCount = WALLPAPERS.length;
      if (screen === 'wallpaper') {
        const stored = await listStored(env);
        const all = WALLPAPERS.filter((w) => !stored.some((s) => s.name === w.name))
          .concat(stored.map((s) => ({ name: s.name, stored: true })))
          .sort((a, b) => (a.name < b.name ? -1 : 1));
        wallpaperCount = all.length;
        pick = pickWallpaper(all, { pin: q.get('wallpaper') || pinned, rotate, local: localParts(now, tz) });
      }
      const photoName = pick ? pick.name : '';

      // Finished picture cache (KV): a repeat request within a few minutes gets the same picture without any rendering.
      // The key covers everything that changes the picture: the request, today's wallpaper and all saved settings.
      const useKv = !demo && fmt === 'bmp';
      const sources = {
        weather: NEEDS_WEATHER.has(screen) ? 'ok' : 'none',
        calendar: NEEDS_AGENDA.has(screen) && screen !== 'tasks' ? 'ok' : 'none',
        tasks: NEEDS_AGENDA.has(screen) && screen !== 'agenda' ? 'ok' : 'none',
      };
      const q2 = new URLSearchParams(q); q2.delete('key');
      const picKey = hashKey(JSON.stringify([q2.toString(), screen, photoName, settings, device, bpp]));
      if (useKv) {
        const hit = await getPicture(env, picKey);
        if (hit) {
          const m = hit.meta || {};
          ctx.waitUntil(recordStatus(env, {
            at: new Date().toISOString(), screen, wallpaper: photoName, device, ...where, ms: Date.now() - started,
            weather: m.weather || sources.weather, calendar: m.calendar || sources.calendar, tasks: m.tasks || sources.tasks,
          }));
          return new Response(hit.body, {
            headers: {
              'X-Screen': screen, ...(photoName ? { 'X-Wallpaper': photoName } : {}), 'X-Cache': 'kv',
              'Content-Type': 'image/bmp', 'Content-Length': String(hit.body.byteLength),
              'Cache-Control': 'no-store, no-transform',
            },
          });
        }
      }

      let weather = null, agenda = null, dataOk = true, stale = '';
      if (demo) {
        weather = demoWeather();
        agenda = demoAgenda(now, tz);
      } else {
        const lp = localParts(now, tz);
        const day = ymd(lp.year, lp.month, lp.day);
        const [w, a] = await Promise.all([
          NEEDS_WEATHER.has(screen)
            ? cached(env, `wx:${lat.toFixed(2)},${lon.toFixed(2)},${tz}`, WEATHER_SECONDS, () => fetchWeather({ lat, lon, tz }))
                .catch((err) => { console.warn('weather failed:', err && err.message); dataOk = false; return null; })
            : null,
          NEEDS_AGENDA.has(screen)
            ? cached(
                env, `ag:${screen !== 'tasks' ? 'e' : ''}${screen !== 'agenda' ? 't' : ''}:${tz}:${day}`, AGENDA_SECONDS,
                () => loadAgenda({ env, tz, now, needEvents: screen !== 'tasks', needTasks: screen !== 'agenda' }),
                (v) => v.calendar !== 'error' && v.tasksStatus !== 'error', // never keep a result with a failed source
              )
            : null,
        ]);
        weather = w;
        agenda = a;
        if (agenda && (agenda.calendar === 'error' || agenda.tasksStatus === 'error')) dataOk = false;
        if ((weather && weather.staleAt) || (agenda && agenda.staleAt)) dataOk = false; // old copy in use: try again next time
        const old = [];
        if (weather && weather.staleAt) old.push(`weather ${fmtHm(new Date(weather.staleAt), tz)}`);
        if (agenda && agenda.staleAt) old.push(`${screen === 'tasks' ? 'tasks' : screen === 'agenda' ? 'calendar' : 'cal+tasks'} ${fmtHm(new Date(agenda.staleAt), tz)}`);
        if (old.length) stale = `Old: ${old.join(', ')}`;
      }

      const svg = buildSvg({
        screen, width, height, now, tz, lang, city, weather, agenda,
        notes: lines(noteText, 3),
        show: (settings.sections && settings.sections[screen]) || {},
        owner: { en: String(env.OWNER_EN || ''), id: String(env.OWNER_ID || '') },
        wallpaperCount, stale,
      });

      const common = { 'X-Screen': screen };
      if (photoName) common['X-Wallpaper'] = photoName;
      if (fmt === 'svg') {
        return new Response(svg, { headers: { ...common, 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' } });
      }

      let photo = null;
      if (pick) photo = pick.stored ? ((await loadStored(env, pick.name)) || {})[device] || null : pick[device];

      await ensureWasm();
      const { indices, png } = rasterize({ Resvg, svg, fonts: fonts(), width, height });
      if (photo) overlayPhoto(indices, width, device, photo, footerBox(width, height, { en: env.OWNER_EN, id: env.OWNER_ID }));

      let body, type;
      if (fmt === 'png') {
        body = photo ? await encodePngGray(width, height, indices) : png();
        type = 'image/png';
      } else {
        body = bpp === 8 ? encodeBmp8(width, height, indices) : encodeBmp2(width, height, indices);
        type = 'image/bmp';
      }

      const cacheable = fmt === 'bmp' && !demo && dataOk;
      const response = new Response(body, {
        headers: {
          ...common,
          'Content-Type': type,
          'Content-Length': String(body.byteLength),
          // no-transform stops the edge from re-compressing the image, so the device gets exact bytes
          'Cache-Control': cacheable ? `public, max-age=${CACHE_SECONDS}, no-transform` : 'no-store, no-transform',
        },
      });
      if (cacheable) ctx.waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
      if (!demo && fmt === 'bmp') { // note it for the status entry in the reader's plugin menu
        const used = (set, v) => (set ? v : 'none');
        const seen = {
          weather: used(NEEDS_WEATHER.has(screen), weather ? (weather.staleAt ? 'old' : 'ok') : 'error'),
          calendar: used(NEEDS_AGENDA.has(screen) && screen !== 'tasks', agenda ? (agenda.staleAt ? 'old' : agenda.calendar) : 'error'),
          tasks: used(NEEDS_AGENDA.has(screen) && screen !== 'agenda', agenda ? (agenda.staleAt ? 'old' : agenda.tasksStatus) : 'error'),
        };
        ctx.waitUntil(recordStatus(env, {
          at: new Date().toISOString(), screen, wallpaper: photoName || '', device, ...where, ms: Date.now() - started, ...seen,
        }));
        if (dataOk) ctx.waitUntil(putPicture(env, picKey, body, seen)); // only good pictures are kept
      }
      return response;
    } catch (err) {
      console.error('render failed:', err && err.stack ? err.stack : err);
      return text(500, 'Render failed');
    }
  },
};
