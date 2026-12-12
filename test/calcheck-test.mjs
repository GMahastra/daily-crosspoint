// "Check calendar sync" on /admin: which links answer, and which events they hold. The links themselves stay secret.
import assert from 'node:assert/strict';
import { checkCalendars } from '../src/calcheck.js';
import { handleAdmin } from '../src/admin/handler.js';
import { makeSession, COOKIE } from '../src/admin/auth.js';

const TZ = 'Asia/Jakarta';
const NOW = new Date('2026-12-13T02:00:00+07:00'); // Sunday
const ev = (uid, start, title) => `BEGIN:VEVENT\nUID:${uid}\nDTSTART;TZID=Asia/Jakarta:${start}\nDTEND;TZID=Asia/Jakarta:${start.slice(0, 9)}235900\nSUMMARY:${title}\nEND:VEVENT`;
const ics = `BEGIN:VCALENDAR\n${ev('b', '20261216T090000', 'Later this week')}\n${ev('a', '20261213T150000', 'Added today')}\n${ev('c', '20261225T090000', 'Too far')}\nEND:VCALENDAR`;

const asked = [];
const fetchImpl = async (url, init) => {
  asked.push([url, init]);
  if (url.includes('good')) return new Response(ics);
  if (url.includes('page')) return new Response('<html>sign in</html>');
  if (url.includes('gone')) return new Response('no', { status: 404 });
  throw new TypeError(`fetch failed for ${url}`);
};
const env = { CAL_ICS_URLS: 'webcal://good.example/SECRET1.ics https://page.example/SECRET2 https://gone.example/SECRET3 https://down.example/SECRET4 http://plain.example/SECRET5' };

const r = await checkCalendars({ env, tz: TZ, now: NOW, fetchImpl });
assert.equal(r.links.length, 5, 'every entry in the secret is listed, so a missing link is visible');
assert.deepEqual(r.links.map((l) => [l.n, l.host, l.ok]), [[1, 'good.example', true], [2, 'page.example', false], [3, 'gone.example', false], [4, 'down.example', false], [5, 'plain.example', false]]);
assert.deepEqual(r.links[0].events.map((e) => e.title), ['Added today', 'Later this week'], 'today and the next 7 days, in order');
assert.match(r.links[0].events[0].when, /Sun.*13 Dec.*15:00/);
assert.match(r.links[1].problem, /not a calendar/);
assert.match(r.links[2].problem, /404/);
assert.match(r.links[3].problem, /could not be opened/);
assert.match(r.links[4].problem, /https/);
assert.doesNotMatch(JSON.stringify(r), /SECRET/, 'links are secrets and never sent to the page');
assert.equal(asked[0][1].cf.cacheTtl, 0, 'asks for a fresh copy, not the 5 minute old one');
assert.deepEqual((await checkCalendars({ env: {}, tz: TZ, now: NOW, fetchImpl })).links, []);

// admin: needs the login
const admin = { ADMIN_PASSWORD: 'pw', DEFAULT_TZ: TZ, WP_STORE: { get: async () => null, put: async () => {} } };
const call = (path, cookie = '') => handleAdmin(new Request('https://w.test' + path, { headers: { Cookie: cookie } }), admin, new URL('https://w.test' + path), { coreSource: '', appSource: '' });
assert.equal((await call('/admin/api/calendar')).status, 401);
const cookie = `${COOKIE}=${await makeSession('pw')}`;
assert.deepEqual((await (await call('/admin/api/calendar', cookie)).json()).links, []);
const page = await (await call('/admin', cookie)).text();
assert.ok(page.includes('href="#calendar"') && page.includes('id="calcheck"') && page.includes('id="calresult"'));

console.log('calcheck: all assertions passed');
