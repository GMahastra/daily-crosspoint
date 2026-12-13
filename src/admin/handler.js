// /admin: log in with the ADMIN_PASSWORD secret, then upload and delete wallpapers.
// Pictures are converted in the browser (see app.browser.js); the Worker only stores the small result in KV.
// The two browser scripts are passed in (assets) because wrangler loads them as text but Node cannot.

import { loginPage, managerPage, notConfiguredPage } from './page.js';
import { COOKIE, safeEqual, makeSession, checkSession, readCookie, sessionCookie, clearCookie } from './auth.js';
import { NAME_RE, SECTIONS, blobSize, listStoredFresh, saveStored, deleteStored, loadSettingsFresh, saveSettings } from '../store.js';
import { SCREEN_NAMES, weekPlan, pickScreen } from '../schedule.js';
import { localParts } from '../common.js';
import { loadStatus, describeStatus } from '../status.js';
import { allowed } from '../limit.js';
import { checkCalendars } from '../calcheck.js';
import { ICONS, loadBusyConfig, saveBusyConfig, loadBusyState, clearBusy, signFor } from '../busy.js';
import { DEVICES, photoSize } from '../devices.js';
import { MAX_BYTES, listInbox, saveInbox, deleteInbox, daysLeft } from '../inbox.js';

const SECURITY = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: { ...SECURITY, 'Content-Type': 'text/html; charset=utf-8', ...extra } });
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...SECURITY, 'Content-Type': 'application/json' } });
const plain = (msg, status) => new Response(msg, { status, headers: { ...SECURITY, 'Content-Type': 'text/plain; charset=utf-8' } });
const js = (code) => new Response(code, { headers: { ...SECURITY, 'Content-Type': 'text/javascript; charset=utf-8' } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function handleAdmin(request, env, url, assets) {
  const { coreSource, appSource } = assets;
  const path = url.pathname.replace(/\/+$/, '') || '/admin';
  const method = request.method;

  if (path === '/admin/core.js' && method === 'GET') return js(coreSource);
  if (path === '/admin/app.js' && method === 'GET') return js(appSource);
  if (!env.ADMIN_PASSWORD) return html(notConfiguredPage(), 503);
  const password = String(env.ADMIN_PASSWORD);

  const version = env.WP_STORE ? String((await env.WP_STORE.get('admin:session')) || '') : '';
  const signedIn = () => checkSession(password, readCookie(request, COOKIE), Date.now(), version);

  if (path === '/admin/login' && method === 'POST') {
    if (!(await allowed(env.LOGIN_LIMIT, request))) return html(loginPage('Too many attempts. Wait a minute.'), 429);
    let given = '';
    try { given = String((await request.formData()).get('password') || '').slice(0, 200); } catch { /* bad form */ }
    if (given && safeEqual(given, password)) {
      return new Response(null, { status: 303, headers: { ...SECURITY, Location: '/admin', 'Set-Cookie': sessionCookie(await makeSession(password, Date.now(), version)) } });
    }
    await sleep(1000); // slows down password guessing
    return html(loginPage('Wrong password.'), 401);
  }
  if (path === '/admin/logout' && method === 'POST') {
    // only a signed-in request ends the sessions, so a stranger cannot sign the owner out
    if (env.WP_STORE && (await signedIn())) await env.WP_STORE.put('admin:session', crypto.randomUUID());
    return new Response(null, { status: 303, headers: { ...SECURITY, Location: '/admin', 'Set-Cookie': clearCookie() } });
  }

  const authed = await signedIn();
  if (path === '/admin' && method === 'GET') return authed ? html(managerPage({ kvReady: !!env.WP_STORE })) : html(loginPage());
  if (!authed) return plain('Not logged in', 401);

  if (!path.startsWith('/admin/api/')) return plain('Not found', 404);
  if (!env.WP_STORE) return plain('Storage (WP_STORE) is not configured', 500);
  const parts = path.slice('/admin/api/'.length).split('/');

  if (parts[0] === 'list' && method === 'GET') {
    const devices = {};
    for (const d of Object.keys(DEVICES)) devices[d] = photoSize(d);
    return json({ items: await listStoredFresh(env), devices, blobSize: blobSize() });
  }

  if (parts[0] === 'settings' && method === 'GET') {
    return json({
      settings: await loadSettingsFresh(env),
      defaults: { schedule: String(env.SCHEDULE || ''), rotate: String(env.WALLPAPER_ROTATE || 'day'), pin: String(env.WALLPAPER || ''), notes: String(env.NOTES || ''), readLists: String(env.READ_LISTS || '').trim() },
      screens: SCREEN_NAMES,
      sections: SECTIONS,
    });
  }
  if (parts[0] === 'settings' && method === 'PUT') {
    if (request.headers.get('X-Admin') !== '1') return plain('Missing header', 403);
    if (Number(request.headers.get('Content-Length') || 0) > 20000) return plain('Too large', 413);
    try {
      return json({ settings: await saveSettings(env, JSON.parse(await request.text())) });
    } catch (err) {
      return plain(err && err.message ? err.message : 'Failed', 400);
    }
  }

  // the summary table: the schedule as typed (saved or not), worked out by the same code that picks the picture
  if (parts[0] === 'plan' && method === 'GET') {
    const tz = String(env.DEFAULT_TZ || 'Asia/Jakarta');
    const typed = url.searchParams.get('schedule');
    const text = String(typed ?? (await loadSettingsFresh(env)).schedule ?? env.SCHEDULE ?? '').slice(0, 2000);
    const local = localParts(new Date(), tz);
    return json({ ...weekPlan(text), tz, now: { weekday: local.weekday, hour: Number(local.hour), screen: pickScreen(text, local) } });
  }

  if (parts[0] === 'status' && method === 'GET') {
    const status = await loadStatus(env);
    const d = describeStatus(status, new Date(), String(env.DEFAULT_TZ || 'Asia/Jakarta'));
    return json({ found: !!status, headline: d.author, lines: d.lines });
  }

  if (parts[0] === 'calendar' && method === 'GET') {
    return json(await checkCalendars({ env, tz: String(env.DEFAULT_TZ || 'Asia/Jakarta'), now: new Date() }));
  }

  if (parts[0] === 'busy') {
    const view = async () => {
      const tz = String(env.DEFAULT_TZ || 'Asia/Jakarta');
      const state = await loadBusyState(env);
      return json({ config: await loadBusyConfig(env), now: state ? signFor(state, tz) : null, icons: ICONS });
    };
    if (!parts[1] && method === 'GET') return view();
    if (request.headers.get('X-Admin') !== '1') return plain('Missing header', 403);
    if (!parts[1] && method === 'PUT') {
      if (Number(request.headers.get('Content-Length') || 0) > 20000) return plain('Too large', 413);
      try { await saveBusyConfig(env, JSON.parse(await request.text())); return view(); } catch (err) { return plain(err && err.message ? err.message : 'Failed', 400); }
    }
    if (parts[1] === 'state' && method === 'DELETE') { await clearBusy(env); return view(); }
    return plain('Not found', 404);
  }

  if (parts[0] === 'inbox') {
    const view = async () => (await listInbox(env)).map((e) => ({ ...e, daysLeft: daysLeft(e, env) }));
    if (!parts[1] && method === 'GET') return json({ items: await view(), maxBytes: MAX_BYTES });
    if (parts[1] === 'upload' && method === 'PUT') {
      if (request.headers.get('X-Admin') !== '1') return plain('Missing header', 403);
      if (Number(request.headers.get('Content-Length') || 0) > MAX_BYTES) return plain(`Too large (the limit is ${MAX_BYTES / 1048576} MB)`, 413);
      let name = '';
      try { name = decodeURIComponent(request.headers.get('X-Filename') || ''); } catch { /* bad header */ }
      try {
        await saveInbox(env, name, await request.arrayBuffer());
        return json({ items: await view(), maxBytes: MAX_BYTES });
      } catch (err) {
        return plain(err && err.message ? err.message : 'Failed', 400);
      }
    }
    if (parts[1] && method === 'DELETE') {
      if (request.headers.get('X-Admin') !== '1') return plain('Missing header', 403);
      try { await deleteInbox(env, parts[1]); return json({ items: await view(), maxBytes: MAX_BYTES }); } catch (err) { return plain(err && err.message ? err.message : 'Failed', 400); }
    }
    return plain('Not found', 404);
  }

  if (parts[0] === 'data' && method === 'GET' && parts[1]) {
    if (!NAME_RE.test(parts[1])) return plain('Bad name', 400);
    const buf = await env.WP_STORE.get(`wp:data:${parts[1]}`, { type: 'arrayBuffer' });
    return buf ? new Response(buf, { headers: { ...SECURITY, 'Content-Type': 'application/octet-stream' } }) : plain('Not found', 404);
  }

  if (parts[0] === 'wallpaper' && parts[1] && (method === 'PUT' || method === 'DELETE')) {
    // A custom header cannot be sent cross-site without a CORS preflight, which we never allow.
    if (request.headers.get('X-Admin') !== '1') return plain('Missing header', 403);
    const name = parts[1];
    if (!NAME_RE.test(name)) return plain('Bad name', 400);
    try {
      if (method === 'DELETE') return json({ items: await deleteStored(env, name) });
      const declared = Number(request.headers.get('Content-Length') || 0);
      if (declared > blobSize()) return plain('Too large', 413);
      const body = await request.arrayBuffer();
      if (body.byteLength !== blobSize()) return plain(`Expected ${blobSize()} bytes`, 400);
      return json({ items: await saveStored(env, name, body) });
    } catch (err) {
      return plain(err && err.message ? err.message : 'Failed', 400);
    }
  }
  return plain('Not found', 404);
}
