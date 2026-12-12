// Other screen sizes: DEVICE (or &device=) may be "WIDTHxHEIGHT"; the X3 and X4 pictures stay as they were.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import { panel } from '../src/devices.js';
import { buildSvg } from '../src/render.js';
import { rasterize } from '../src/raster.js';

assert.deepEqual(panel('x3'), { name: 'x3', width: 528, height: 792 });
assert.deepEqual(panel('x4'), { name: 'x4', width: 480, height: 800 });
assert.deepEqual(panel('600x800'), { name: '600x800', width: 600, height: 800 });
for (const bad of ['', undefined, 'x9', '50x50', '9000x9000', '600*800', 'constructor']) assert.equal(panel(bad), null, String(bad));

await initWasm(readFileSync(new URL('../node_modules/@resvg/resvg-wasm/index_bg.wasm', import.meta.url)));
const fonts = ['Regular', 'Bold', 'ExtraBold'].map((w) => new Uint8Array(readFileSync(new URL(`../fonts/Inter-${w}.ttf`, import.meta.url))));
const draw = (width, height) => buildSvg({ screen: 'daily', width, height, now: new Date('2026-12-12T08:00:00+07:00'), tz: 'Asia/Jakarta', lang: 'en', city: 'Jakarta' });

for (const [w, h] of [[528, 792], [480, 800]]) assert.match(draw(w, h), new RegExp(`width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`), 'built-in sizes are drawn 1:1');
for (const [w, h] of [[600, 800], [1072, 1448], [400, 600]]) {
  const svg = draw(w, h);
  const [, lw, lh] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
  assert.ok(lw >= 528 && lh >= 792, `${w}x${h}: the layout gets at least the room of an X3 (${lw}x${lh})`);
  assert.ok(Math.abs(w / h - lw / lh) < 0.005, 'same shape, so nothing is stretched');
  assert.equal(rasterize({ Resvg, svg, fonts, width: w, height: h }).indices.length, w * h);
}
console.log('size: all assertions passed');
