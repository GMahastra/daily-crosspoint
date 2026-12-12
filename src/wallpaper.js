// Runtime side of the wallpaper screen: pick one of your pictures and lay it over the page.
// The pictures themselves were converted at build time (scripts/prepare-wallpapers.mjs).

import { photoSize } from './devices.js';

/** Unpacks 2-bit data (4 pixels per byte, MSB first, rows top-down) to one level index per pixel. */
export function unpackIndices(packed, w, h) {
  const bytes = packed instanceof Uint8Array ? packed : new Uint8Array(packed);
  const stride = Math.ceil(w / 4);
  if (bytes.length !== stride * h) throw new Error(`Wallpaper data is ${bytes.length} bytes, expected ${stride * h}`);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) out[y * w + x] = (bytes[y * stride + (x >> 2)] >> (6 - (x & 3) * 2)) & 3;
  }
  return out;
}

/** Days since 1970-01-01 of the local calendar date. */
export function dayNumber(d) {
  return Math.floor(Date.UTC(d.year, d.month - 1, d.day) / 86400000);
}

/**
 * Chooses a picture. A name (pin) wins; otherwise the picture rotates:
 *   rotate = "day"  one picture per day (default), "6h" four per day, "hour" every hour, "none" always the first
 * Pictures are ordered by file name, so name them 01-..., 02-... to control the order.
 */
export function pickWallpaper(list, { pin = '', rotate = 'day', local }) {
  if (!list.length) return null;
  const want = String(pin || '').trim().toLowerCase();
  if (want) {
    const hit = list.find((w) => w.name === want);
    if (hit) return hit;
  }
  const day = dayNumber(local), hour = Number(local.hour);
  let n = 0;
  switch (String(rotate).toLowerCase()) {
    case 'none': n = 0; break;
    case 'hour': n = day * 24 + hour; break;
    case '6h': n = day * 4 + Math.floor(hour / 6); break;
    default: n = day;
  }
  return list[((n % list.length) + list.length) % list.length];
}

/**
 * Copies the picture over the whole page (indices, W wide). The rectangle `box` ({x,y,w,h}, the owner
 * message) is left untouched so it stays on top of the picture. Returns the same array.
 */
export function overlayPhoto(pageIndices, W, device, photoPacked, box = null) {
  const [pw, ph] = photoSize(device);
  if (pw !== W) throw new Error('Picture width does not match the page');
  const photo = unpackIndices(photoPacked, pw, ph);
  if (!box) { pageIndices.set(photo, 0); return pageIndices; }
  for (let y = 0; y < ph; y++) {
    const inBand = y >= box.y && y < box.y + box.h;
    if (!inBand) { pageIndices.set(photo.subarray(y * pw, (y + 1) * pw), y * W); continue; }
    for (let x = 0; x < pw; x++) {
      if (x < box.x || x >= box.x + box.w) pageIndices[y * W + x] = photo[y * pw + x];
    }
  }
  return pageIndices;
}
