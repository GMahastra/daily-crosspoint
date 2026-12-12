// Test helpers: a synthetic "photo" (sky, sun, mountains, noise) written as a PNG, no image library needed.
import zlib from 'node:zlib';
import { crc32 } from '../src/crc32.js';

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** @param {(x:number,y:number)=>[number,number,number,number?]} px */
export function makePng(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = px(x, y);
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = c[3] ?? 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
}

// A little landscape: gradient sky, a bright sun on the upper left, dark mountains, grain.
export function scene(w, h) {
  return (x, y) => {
    const u = x / w, v = y / h;
    let g = 235 - 120 * v; // sky gets darker towards the horizon
    const dx = u - 0.25, dy = v - 0.22;
    if (dx * dx + dy * dy < 0.012) g = 255;
    const ridge = 0.62 + 0.12 * Math.sin(u * 9) + 0.06 * Math.sin(u * 31);
    if (v > ridge) g = 40 + 60 * (v - ridge) * 3;
    g += ((x * 7 + y * 13) % 11) - 5;
    g = Math.max(0, Math.min(255, g));
    return [g, g * 0.95, g * 0.9];
  };
}
