// Wallpaper pipeline: header parsing, EXIF rotation, resize, dithering, packing, selection, overlay.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

import {
  imageInfo, orient, coverResample, toneMap, ditherToIndices, packIndices, prepareImage, slugify,
} from '../scripts/wallpaper-lib.mjs';
import { unpackIndices, pickWallpaper, overlayPhoto, dayNumber } from '../src/wallpaper.js';
import { photoSize, DEVICES } from '../src/devices.js';
import { footerHeight, footerBox } from '../src/common.js';
import { encodePngGray } from '../src/png.js';
import { makePng, scene } from './synth.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
await initWasm(fs.readFileSync(path.join(root, 'node_modules/@resvg/resvg-wasm/index_bg.wasm')));

// 1) the owner box is compact, stays on the page, and the picture covers the whole panel
assert.ok(footerHeight({ en: 'a|b', id: 'c|d' }) <= 50, 'owner message is compact');
assert.equal(footerHeight({ en: 'a|b|c|d', id: 'x|y|z' }), footerHeight({ en: 'a|b', id: 'x|y' }), 'extra lines are ignored');
{
  const b = footerBox(528, 792, { en: 'a|b', id: 'c|d' });
  assert.ok(b.x >= 0 && b.y > 700 && b.x + b.w <= 528 && b.y + b.h <= 792, 'box inside the page');
}
assert.deepEqual(photoSize('x3'), [528, 792]);
assert.deepEqual(photoSize('x4'), [480, 800]);

// 2) image header parsing
{
  const png = makePng(40, 30, () => [10, 20, 30]);
  assert.deepEqual(imageInfo(png), { type: 'png', width: 40, height: 30, orientation: 1 });
  assert.throws(() => imageInfo(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), /Unsupported/);
}

// 3) EXIF orientation transforms on a 3x2 matrix [1 2 3 / 4 5 6]
{
  const g = Uint8Array.from([1, 2, 3, 4, 5, 6]);
  const expect = {
    1: [3, 2, [1, 2, 3, 4, 5, 6]],
    2: [3, 2, [3, 2, 1, 6, 5, 4]],
    3: [3, 2, [6, 5, 4, 3, 2, 1]],
    4: [3, 2, [4, 5, 6, 1, 2, 3]],
    5: [2, 3, [1, 4, 2, 5, 3, 6]],
    6: [2, 3, [4, 1, 5, 2, 6, 3]],
    7: [2, 3, [6, 3, 5, 2, 4, 1]],
    8: [2, 3, [3, 6, 2, 5, 1, 4]],
  };
  for (const [o, [w, h, data]] of Object.entries(expect)) {
    const r = orient(g, 3, 2, Number(o));
    assert.equal(r.w, w, `orientation ${o} width`);
    assert.equal(r.h, h, `orientation ${o} height`);
    assert.deepEqual(Array.from(r.gray), data, `orientation ${o} pixels`);
  }
}

// 4) resize: a flat image stays flat, cover crop keeps the target size, focus moves the crop
{
  const flat = new Uint8Array(200 * 100).fill(120);
  const out = coverResample(flat, 200, 100, 50, 80, [0.5, 0.5]);
  assert.equal(out.length, 50 * 80);
  assert.ok(out.every((v) => Math.abs(v - 120) < 0.01));
  // left half black, right half white; focusing left or right picks the matching side
  const half = new Uint8Array(200 * 100);
  for (let y = 0; y < 100; y++) for (let x = 100; x < 200; x++) half[y * 200 + x] = 255;
  const left = coverResample(half, 200, 100, 50, 80, [0, 0.5]);
  const right = coverResample(half, 200, 100, 50, 80, [1, 0.5]);
  assert.ok(left.every((v) => v < 1), 'focus [0,.5] shows the dark left part');
  assert.ok(right.every((v) => v > 254), 'focus [1,.5] shows the bright right part');
  // enlarging works too
  const small = coverResample(Uint8Array.from([0, 255, 255, 0]), 2, 2, 8, 8);
  assert.equal(small.length, 64);
}

// 5) tone map and dithering
{
  const ramp = Float32Array.from({ length: 1000 }, (_, i) => 60 + (i / 999) * 100); // dull 60..160
  toneMap(ramp);
  assert.ok(ramp[0] <= 3 && ramp[999] >= 252, 'auto levels stretch a dull picture to full range');
  const flat = new Float32Array(1000).fill(128);
  toneMap(flat);
  assert.ok(Math.abs(flat[0] - 128) < 1, 'a flat picture is left alone');

  const w = 64, h = 64;
  for (const mode of ['fs', 'atkinson']) {
    for (const v of [0, 40, 85, 128, 200, 255]) {
      const idx = ditherToIndices(new Float32Array(w * h).fill(v), w, h, mode);
      const mean = idx.reduce((n, x) => n + x * 85, 0) / idx.length;
      const tol = mode === 'atkinson' ? 40 : 4; // Atkinson drops part of the error on purpose
      assert.ok(Math.abs(mean - v) <= tol, `${mode}: flat ${v} averages ${mean.toFixed(1)}`);
    }
  }
  assert.ok(ditherToIndices(new Float32Array(100).fill(0), 10, 10).every((x) => x === 0));
  assert.ok(ditherToIndices(new Float32Array(100).fill(255), 10, 10).every((x) => x === 3));
  const none = ditherToIndices(Float32Array.from([0, 42, 43, 127, 128, 212, 213, 255]), 8, 1, 'none');
  assert.deepEqual(Array.from(none), [0, 0, 1, 1, 2, 2, 3, 3], 'thresholds match the BMP encoder');
}

// 6) packing round trip, including a width that is not a multiple of 4
{
  const w = 7, h = 5;
  const idx = Uint8Array.from({ length: w * h }, (_, i) => (i * 5 + 1) % 4);
  const packed = packIndices(idx, w, h);
  assert.equal(packed.length, 2 * 5);
  assert.deepEqual(Array.from(unpackIndices(packed, w, h)), Array.from(idx));
  assert.throws(() => unpackIndices(packed.subarray(1), w, h), /expected/);
}

// 7) the whole pipeline, from a PNG
let photoX3, photoX4;
{
  const png = makePng(1200, 900, scene(1200, 900));
  const t0 = performance.now();
  const r = prepareImage(Resvg, png, {});
  const ms = Math.round(performance.now() - t0);
  for (const device of Object.keys(DEVICES)) {
    const [w, h] = photoSize(device);
    assert.equal(r[device].width, w);
    assert.equal(r[device].packed.length, Math.ceil(w / 4) * h);
  }
  photoX3 = r.x3.packed; photoX4 = r.x4.packed;
  const idx = unpackIndices(photoX3, 528, 792);
  const counts = [0, 0, 0, 0];
  for (const v of idx) counts[v]++;
  assert.ok(counts.every((c) => c > 2000), `all four gray levels are used: ${counts}`);
  // the sun (bright) is in the upper left, the mountains (dark) in the lower half
  const mean = (x0, y0, x1, y1) => { let n = 0, t = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { t += idx[y * 528 + x]; n++; } return t / n; };
  assert.ok(mean(100, 100, 200, 200) > 2.4, 'sun area is bright');
  assert.ok(mean(100, 600, 400, 700) < 1.5, 'mountain area is dark');
  console.log(`prepareImage 1200x900 PNG: ${ms} ms, ${photoX3.length + photoX4.length} bytes for both devices`);
}

// 8) a huge picture and one with transparency
{
  const big = makePng(3000, 2000, scene(3000, 2000));
  const t0 = performance.now();
  prepareImage(Resvg, big, {});
  console.log(`prepareImage 3000x2000 PNG: ${Math.round(performance.now() - t0)} ms`);
  const clear = makePng(60, 90, () => [0, 0, 0, 0]);
  const r = prepareImage(Resvg, clear, {});
  assert.ok(unpackIndices(r.x3.packed, 528, 792).every((v) => v === 3), 'transparent pixels become white');
}

// 9) JPEG with EXIF rotation (needs python3 with Pillow; skipped otherwise)
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wp-'));
  const file = path.join(dir, 'rot.jpg');
  const py = `
from PIL import Image
im = Image.new('L', (300, 200), 30)          # intended view: dark, with a bright marker top-left
for y in range(0, 70):
    for x in range(0, 100):
        im.putpixel((x, y), 250)
stored = im.rotate(90, expand=True)           # stored sideways; orientation 6 = rotate 90 clockwise to view
ex = Image.Exif(); ex[0x0112] = 6
stored.convert('RGB').save(${JSON.stringify(file)}, 'JPEG', quality=95, exif=ex)
`;
  let ok = true;
  try { execFileSync('python3', ['-c', py], { stdio: 'pipe' }); } catch { ok = false; }
  if (!ok) {
    console.log('JPEG/EXIF test skipped (python3 with Pillow not available)');
  } else {
    const data = new Uint8Array(fs.readFileSync(file));
    const info = imageInfo(data);
    assert.equal(info.type, 'jpeg');
    assert.equal(info.orientation, 6);
    assert.deepEqual([info.width, info.height], [200, 300], 'stored size is the sideways one');
    const r = prepareImage(Resvg, data, { dither: 'none' });
    // After rotation the view is 300x200 (landscape), cropped to the portrait photo area. The marker
    // covers the top-left third of the width and 35% of the height of the original.
    const [w, h] = photoSize('x3');
    const idx = unpackIndices(r.x3.packed, w, h);
    assert.equal(idx[5 * w + 5], 3, 'bright marker ends up top-left');
    assert.equal(idx[(h - 5) * w + (w - 5)], 0, 'bottom-right is dark');
    console.log('JPEG with EXIF orientation 6: rotated correctly');
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

// 10) choosing a picture
{
  const list = ['a', 'b', 'c'].map((name) => ({ name }));
  const local = (iso) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
    return { year: +p.year, month: +p.month, day: +p.day, hour: p.hour };
  };
  const d1 = local('2026-12-12T07:00:00+07:00'), d2 = local('2026-12-13T07:00:00+07:00');
  assert.equal(dayNumber(d2) - dayNumber(d1), 1);
  const a = pickWallpaper(list, { local: d1 }), b = pickWallpaper(list, { local: d2 });
  assert.notEqual(a.name, b.name, 'a new picture the next day');
  assert.equal(pickWallpaper(list, { local: d1 }).name, a.name, 'stable within the day');
  assert.equal(pickWallpaper(list, { pin: 'C', local: d1 }).name, 'c', 'pinned by name, case-insensitive');
  assert.equal(pickWallpaper(list, { pin: 'nope', local: d1 }).name, a.name, 'unknown pin falls back to rotation');
  assert.equal(pickWallpaper(list, { rotate: 'none', local: d2 }).name, 'a');
  const h1 = pickWallpaper(list, { rotate: 'hour', local: { ...d1, hour: '07' } }), h2 = pickWallpaper(list, { rotate: 'hour', local: { ...d1, hour: '08' } });
  assert.notEqual(h1.name, h2.name, 'hourly rotation');
  assert.equal(pickWallpaper([], { local: d1 }), null);
  assert.equal(slugify('My Photo (1).JPG'), 'my-photo-1');
}

// 11) overlay: the picture covers the page, the owner box area is left untouched
{
  const W = 528, H = 792;
  const page = new Uint8Array(W * H).fill(3);
  overlayPhoto(page, W, 'x3', photoX3);
  assert.ok(page.some((v) => v !== 3), 'picture is drawn');
  assert.ok(page.subarray((H - 3) * W).some((v) => v !== 3), 'picture reaches the bottom edge');
  const box = { x: 3, y: 720, w: 522, h: 60 };
  const page2 = new Uint8Array(W * H).fill(2);
  overlayPhoto(page2, W, 'x3', photoX3, box);
  let inside = true;
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) if (page2[y * W + x] !== 2) inside = false;
  assert.ok(inside, 'box area stays untouched');
  assert.notEqual(page2[10 * W + 10], 2, 'outside the box the picture shows');
  assert.notEqual(page2[(box.y + 5) * W + 1], 2, 'left of the box the picture shows');
  assert.throws(() => overlayPhoto(new Uint8Array(480 * 800), 480, 'x3', photoX3), /width/);
}

// 12) the browser-preview PNG is a valid grayscale PNG with the right pixels
{
  const w = 6, h = 3;
  const idx = Uint8Array.from({ length: w * h }, (_, i) => i % 4);
  const png = await encodePngGray(w, h, idx);
  assert.deepEqual(Array.from(png.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dv = new DataView(png.buffer, png.byteOffset);
  assert.equal(dv.getUint32(16), w);
  assert.equal(dv.getUint32(20), h);
  // find IDAT and inflate
  let p = 8, idat = null;
  while (p < png.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(...png.subarray(p + 4, p + 8));
    if (type === 'IDAT') idat = png.subarray(p + 8, p + 8 + len);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.from(idat));
  assert.equal(raw.length, (w + 1) * h);
  assert.deepEqual(Array.from(raw.subarray(1, 1 + w)), [0, 85, 170, 255, 0, 85]);
}

console.log('wallpaper: all assertions passed');
