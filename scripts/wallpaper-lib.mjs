// Turns your own pictures (JPEG or PNG) into ready-to-show 4-level images for the e-ink panel.
// Runs at build time in Node (see prepare-wallpapers.mjs), so the Worker itself never has to
// decode a photo.
//
// Pipeline per picture:  decode -> gray -> rotate by EXIF -> crop to the picture area ("cover",
// centered or at a focus point) -> area-average resize -> auto levels + gamma/contrast
// -> error-diffusion dithering to the 4 panel levels -> 2 bits per pixel.

import { DEVICES, photoSize } from '../src/devices.js';

// ---------------------------------------------------------------- file headers

/** @returns {{type:'png'|'jpeg', width:number, height:number, orientation:number}} */
export function imageInfo(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { type: 'png', width: v.getUint32(16), height: v.getUint32(20), orientation: 1 };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let orientation = 1, width = 0, height = 0;
    let p = 2;
    while (p + 4 <= b.length) {
      if (b[p] !== 0xff) { p++; continue; }
      const marker = b[p + 1];
      if (marker === 0xff) { p++; continue; }
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { p += 2; continue; }
      const len = v.getUint16(p + 2);
      if (marker === 0xe1 && len >= 14 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
        orientation = exifOrientation(v, p + 10, p + 2 + len) || orientation;
      }
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        height = v.getUint16(p + 5);
        width = v.getUint16(p + 7);
        break;
      }
      p += 2 + len;
    }
    if (!width || !height) throw new Error('Could not read the JPEG size');
    return { type: 'jpeg', width, height, orientation };
  }
  throw new Error('Unsupported image type (use .jpg, .jpeg or .png)');
}

function exifOrientation(v, tiff, end) {
  try {
    const little = v.getUint16(tiff) === 0x4949;
    const u16 = (o) => v.getUint16(o, little);
    const u32 = (o) => v.getUint32(o, little);
    const ifd = tiff + u32(tiff + 4);
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > end) break;
      if (u16(e) === 0x0112) {
        const o = u16(e + 8);
        return o >= 1 && o <= 8 ? o : 1;
      }
    }
  } catch { /* damaged EXIF: ignore */ }
  return 1;
}

// ---------------------------------------------------------------- decode

function toBase64(bytes) {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

/** Decodes with resvg (it reads JPEG and PNG) and returns 8-bit gray, top-down. Transparent areas become white. */
export function decodeGray(Resvg, buf, info) {
  const { width: w, height: h } = info;
  const mime = info.type === 'png' ? 'image/png' : 'image/jpeg';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<rect width="${w}" height="${h}" fill="#ffffff"/>` +
    `<image x="0" y="0" width="${w}" height="${h}" xlink:href="data:${mime};base64,${toBase64(buf)}"/></svg>`;
  const resvg = new Resvg(svg, { fitTo: { mode: 'original' }, background: '#ffffff' });
  const img = resvg.render();
  try {
    if (img.width !== w || img.height !== h) throw new Error(`Decoded ${img.width}x${img.height}, expected ${w}x${h}`);
    const px = img.pixels;
    const gray = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (77 * px[p] + 150 * px[p + 1] + 29 * px[p + 2]) >> 8;
    return gray;
  } finally {
    resvg.free();
  }
}

/** Applies an EXIF orientation (1..8). Returns a new {gray, w, h}. */
export function orient(gray, w, h, o) {
  if (!o || o === 1) return { gray, w, h };
  const swap = o >= 5;
  const nw = swap ? h : w, nh = swap ? w : h;
  const out = new Uint8Array(nw * nh);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      let sx, sy;
      switch (o) {
        case 2: sx = w - 1 - x; sy = y; break;
        case 3: sx = w - 1 - x; sy = h - 1 - y; break;
        case 4: sx = x; sy = h - 1 - y; break;
        case 5: sx = y; sy = x; break;
        case 6: sx = y; sy = h - 1 - x; break;
        case 7: sx = w - 1 - y; sy = h - 1 - x; break;
        default: sx = w - 1 - y; sy = x; break; // 8
      }
      out[y * nw + x] = gray[sy * w + sx];
    }
  }
  return { gray: out, w: nw, h: nh };
}

// ---------------------------------------------------------------- resize, tone, dither, pack
// These pure functions live in src/wallpaper-core.browser.js so the admin page can run them too.
import { coverResample, toneMap, ditherToIndices, packIndices } from '../src/wallpaper-core.browser.js';
export { coverResample, toneMap, ditherToIndices, packIndices };


// ---------------------------------------------------------------- whole picture

export const DEFAULT_OPTIONS = { dither: 'fs', autoLevels: true, gamma: 1, contrast: 1, focus: [0.5, 0.5] };

/**
 * @returns {{[device:string]: {packed:Uint8Array, width:number, height:number}}}
 */
export function prepareImage(Resvg, buf, options = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const info = imageInfo(buf);
  if (info.width * info.height > 64_000_000) throw new Error(`Picture is too large (${info.width}x${info.height}). Resize it to under 40 megapixels.`);
  let gray = decodeGray(Resvg, buf, info);
  const r = orient(gray, info.width, info.height, info.orientation);
  const out = {};
  for (const device of Object.keys(DEVICES)) {
    const [tw, th] = photoSize(device);
    const vals = coverResample(r.gray, r.w, r.h, tw, th, o.focus);
    toneMap(vals, o);
    const idx = ditherToIndices(vals, tw, th, o.dither);
    out[device] = { packed: packIndices(idx, tw, th), width: tw, height: th };
  }
  return out;
}

export function slugify(name) {
  const base = name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return base || 'wallpaper';
}
