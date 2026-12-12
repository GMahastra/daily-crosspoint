// Tests for plugin/daily-sleep-screen. Runs plugin.js in a simulated browser (jsdom).
//
//   cd plugin/test && npm install && npm test
//
// Optional end-to-end check against a running Worker (npm run dev in ../worker):
//   WORKER_URL=http://127.0.0.1:8787 WORKER_KEY=testkey123 npm test

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.join(here, '..', 'daily-sleep-screen');
const read = (f) => fs.readFileSync(path.join(pluginDir, f), 'utf8');

// ---------- static checks against limits documented in the firmware ----------
const device = JSON.parse(read('device.json'));
const manifest = JSON.parse(read('manifest.json'));
JSON.parse(read('config.example.json'));
assert.ok(Buffer.byteLength(read('device.json')) < 8 * 1024, 'device.json must be < 8 KB');
const folder = 'daily-sleep-screen';
assert.ok(Buffer.byteLength(folder) <= 23, 'plugin folder name must be <= 23 bytes');
assert.ok(Buffer.byteLength('/.crosspoint/plugins/' + folder) <= 63, 'plugin path must be <= 63 bytes');
assert.equal(manifest.mount, 'settings');
assert.equal(device.events['sleep.enter'].download.dest, '/sleep.bmp');
assert.ok(Buffer.byteLength(read('README.md')) < 16 * 1024, 'README must be < 16 KB');
assert.ok(/^[\x09\x0a\x20-\x7e]*$/.test(read('README.md')), 'README should be plain ASCII for the reader screen');

// ---------- run plugin.js in a fake browser ----------
function boot({ existingConfig = null } = {}) {
  const dom = new JSDOM('<!doctype html><body><div id="c"></div></body>', { runScripts: 'outside-only', url: 'http://crosspoint.local/' });
  const w = dom.window;
  const writes = [];
  const api = {
    dir: '/.crosspoint/plugins/daily-sleep-screen',
    name: 'daily-sleep-screen',
    pluginFile: (f) => `/plugin-file/${f}`,
    writeFile: async (p, b64) => { writes.push({ path: p, json: JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) }); return { ok: true }; },
  };
  w.fetch = async (url) => {
    if (String(url).includes('plugin-file/config.json') && existingConfig) return { ok: true, json: async () => existingConfig };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  w.TextEncoder = TextEncoder;
  let cb = null;
  w.CrossPoint = { registerPlugin: (fn) => { cb = fn; } };
  w.eval(read('plugin.js'));
  assert.ok(cb, 'plugin.js must call CrossPoint.registerPlugin synchronously while loading');
  const container = w.document.getElementById('c');
  cb(container, api);
  const $ = (id) => w.document.getElementById('dss-' + id);
  const click = (btn) => btn.dispatchEvent(new w.Event('click'));
  const saveBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Save');
  const status = () => container.querySelector('[role=status]').textContent;
  const tick = () => new Promise((r) => setTimeout(r, 20));
  return { w, writes, $, click, saveBtn, status, tick, container };
}

const fill = (t, v) => Object.entries(v).forEach(([k, val]) => { t.$(k).value = val; });

// 1) a normal save
{
  const t = boot();
  fill(t, { server: 'https://crosspoint-daily.example.workers.dev/', key: '', city: 'Jakarta Barat', lat: '-6,1683', lon: '106.7', device: 'x3' });
  t.click(t.saveBtn); await t.tick();
  assert.equal(t.writes.length, 1, status(t));
  const { path: p, json } = t.writes[0];
  assert.equal(p, '/.crosspoint/plugins/daily-sleep-screen/config.json');
  assert.deepEqual(Object.keys(json).sort(), ['city', 'device', 'key', 'lat', 'lon', 'screen', 'server']);
  assert.ok(Object.values(json).every((v) => typeof v === 'string'), 'all config values must be strings');
  assert.equal(json.server, 'https://crosspoint-daily.example.workers.dev', 'trailing slash removed');
  assert.equal(json.city, 'Jakarta%20Barat', 'city stored URL-encoded');
  assert.equal(json.lat, '-6.1683', 'decimal comma accepted');
  assert.equal(json.key, 'none', 'blank key stored as "none"');
  assert.equal(json.screen, 'auto', 'screen defaults to auto');
  assert.ok(Buffer.byteLength(JSON.stringify(json)) < 2048, 'config must stay under the 2 KB cap');
  assert.match(t.container.querySelector('a').href, /fmt=png/);
  assert.doesNotMatch(t.container.querySelector('a').href, /key=/);
  function status() { return t.status(); }
}

// 2) validation: nothing is written for bad input
for (const [label, patch, msg] of [
  ['http server', { server: 'http://example.com' }, /https/],
  ['bad latitude', { lat: '123' }, /Latitude/],
  ['non-numeric longitude', { lon: 'abc' }, /Latitude/],
  ['empty city', { city: '  ' }, /city/i],
  ['key with &', { key: 'ab&cd' }, /Access key/],
]) {
  const t = boot();
  fill(t, { server: 'https://x.workers.dev', key: '', city: 'Tangerang', lat: '-6.17', lon: '106.63', ...patch });
  t.click(t.saveBtn); await t.tick();
  assert.equal(t.writes.length, 0, `${label}: must not write`);
  assert.match(t.status(), msg, `${label}: shows an error`);
}

// 3) existing config is loaded back into the form
{
  const t = boot({ existingConfig: { server: 'https://a.workers.dev', key: 'none', city: 'Jakarta%20Barat', lat: '-6.1', lon: '106.7', device: 'x4', screen: 'cheat' } });
  await t.tick();
  assert.equal(t.$('city').value, 'Jakarta Barat');
  assert.equal(t.$('key').value, '', '"none" shown as blank');
  assert.equal(t.$('device').value, 'x4');
  assert.equal(t.$('screen').value, 'cheat');
}

// 4) every {cfg.X} in device.json is provided by the settings card
{
  const t = boot();
  fill(t, { server: 'https://x.workers.dev', key: 'k1', city: 'Tangerang', lat: '-6.17', lon: '106.63', screen: 'tasks' });
  t.click(t.saveBtn); await t.tick();
  const cfg = t.writes[0].json;
  assert.equal(cfg.screen, 'tasks');
  const wanted = [...device.events['sleep.enter'].download.url.matchAll(/\{cfg\.(\w+)\}/g)].map((m) => m[1]);
  for (const k of wanted) assert.ok(k in cfg, `device.json needs cfg.${k}`);
  console.log('device.json placeholders:', wanted.join(', '), '-> all present in config');

  // ---------- optional end-to-end: firmware-style substitution -> running Worker ----------
  if (process.env.WORKER_URL) {
    const key = process.env.WORKER_KEY || 'none';
    const withReal = { ...cfg, server: process.env.WORKER_URL, key };
    const url = device.events['sleep.enter'].download.url.replace(/\{cfg\.(\w+)\}/g, (_, k) => withReal[k]);
    const res = await fetch(url);
    const body = Buffer.from(await res.arrayBuffer());
    assert.equal(res.status, 200, `Worker returned ${res.status} for ${url}`);
    assert.equal(res.headers.get('content-type'), 'image/bmp');
    assert.equal(body.subarray(0, 2).toString(), 'BM');
    assert.ok(body.length < 1024 * 1024, 'under the 1 MB firmware cap');
    fs.mkdirSync(path.join(here, '..', '..', 'test-output'), { recursive: true });
    fs.writeFileSync(path.join(here, '..', '..', 'test-output', 'e2e-from-plugin-config.bmp'), body);
    assert.equal(res.headers.get('x-screen'), 'tasks', 'screen choice reaches the Worker');
    console.log(`end-to-end OK: ${url.replace(key, '***')} -> ${body.length} bytes`);
  }
}

console.log('plugin: all assertions passed');
