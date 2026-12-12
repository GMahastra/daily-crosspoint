// The settings card saves once for all four reader plugins. Runs plugin.js against a tiny stand-in for the page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../plugin/daily-sleep-screen/plugin.js', import.meta.url), 'utf8');

async function save({ installed = [], configs = {}, failOn = '', key = '12345678' }) {
  const all = [];
  const node = () => {
    const n = { style: {}, children: [], value: '', textContent: '', appendChild(c) { n.children.push(c); return c; }, replaceChildren(...c) { n.children = c; } };
    all.push(n);
    return n;
  };
  const document = { createElement: node };
  const writes = [];
  const api = {
    dir: '/.crosspoint/plugins/daily-sleep-screen',
    pluginFile: (f) => `/plugin?name=daily-sleep-screen&file=${f}`,
    writeFile: async (p, b64) => {
      if (failOn && p.includes(failOn)) throw new Error('sd write failed');
      writes.push({ path: p, json: JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) });
    },
  };
  const fetch = async (url) => {
    const q = new URL(url, 'http://crosspoint.local').searchParams;
    const name = q.get('name'), file = q.get('file');
    const body = file === 'config.json' ? configs[name] : installed.includes(name) ? {} : undefined;
    return { ok: !!body, json: async () => body };
  };
  let render;
  new Function('CrossPoint', 'document', 'fetch', 'TextEncoder', 'btoa', code)({ registerPlugin: (f) => { render = f; } }, document, fetch, TextEncoder, btoa);
  render(node(), api);
  await new Promise((r) => setTimeout(r, 10));
  const byId = (id) => all.find((n) => n.id === 'dss-' + id);
  byId('server').value = 'https://w.example.workers.dev';
  byId('key').value = key;
  byId('city').value = 'Jakarta';
  all.find((n) => n.textContent === 'Save').onclick();
  await new Promise((r) => setTimeout(r, 20));
  return { writes, status: all.find((n) => n.role === 'status').textContent };
}

const P = '/.crosspoint/plugins/';

// only the own config when nothing else is installed
let r = await save({});
assert.deepEqual(r.writes.map((w) => w.path), [P + 'daily-sleep-screen/config.json']);

// installed siblings get the address and key; other keys in their config are kept
r = await save({ installed: ['im-busy', 'send-to-reader'], configs: { 'send-to-reader': { server: 'https://old', key: 'old', extra: 'kept' } } });
assert.deepEqual(r.writes.map((w) => w.path), ['daily-sleep-screen', 'im-busy', 'send-to-reader'].map((n) => P + n + '/config.json'));
assert.deepEqual(r.writes[1].json, { server: 'https://w.example.workers.dev', key: '12345678' });
assert.deepEqual(r.writes[2].json, { server: 'https://w.example.workers.dev', key: '12345678', extra: 'kept' });
assert.match(r.status, /Also set up: I'm busy, Send to reader/);

// a sibling that cannot be written is named
r = await save({ installed: ['my-day'], failOn: 'my-day' });
assert.match(r.status, /could not set up My day/);

console.log('setup: all assertions passed');
