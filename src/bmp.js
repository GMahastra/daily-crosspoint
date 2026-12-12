// BMP encoding for CrossPoint sleep screens.
//
// The X3/X4 e-ink panel has 4 gray levels. CrossPoint's BMP reader treats a 1- or 2-bit BMP as
// "native" (direct mapping, no dithering), and an 8-bit BMP whose palette is exactly
// 0/85/170/255 the same way. So we snap every pixel to one of those 4 levels ourselves, which
// keeps text crisp and makes the file small (~105 KB at 528x792, well under the firmware's
// 1 MB event-download cap).

export const LEVELS = [0, 85, 170, 255];

// Luminance (0-255) -> level index 0..3 (nearest of 0/85/170/255).
export function levelIndex(lum) {
  if (lum < 43) return 0;
  if (lum < 128) return 1;
  if (lum < 213) return 2;
  return 3;
}

// RGBA pixels (opaque, white background) -> Uint8Array of level indices, top-down row-major.
export function rgbaToIndices(rgba, width, height) {
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const lum = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
    out[i] = levelIndex(lum);
  }
  return out;
}

function writeHeader(view, { fileSize, dataOffset, width, height, bpp, dataSize, colors }) {
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(6, 0, true);
  view.setUint32(10, dataOffset, true);
  view.setUint32(14, 40, true); // BITMAPINFOHEADER
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up (the common, universally supported layout)
  view.setUint16(26, 1, true);
  view.setUint16(28, bpp, true);
  view.setUint32(30, 0, true); // BI_RGB
  view.setUint32(34, dataSize, true);
  view.setInt32(38, 2835, true);
  view.setInt32(42, 2835, true);
  view.setUint32(46, colors, true);
  view.setUint32(50, colors, true);
}

// 2 bits per pixel, 4-colour palette (0, 85, 170, 255). Pixels are MSB-first within each byte.
export function encodeBmp2(width, height, indices) {
  const rowBytes = Math.ceil((width * 2) / 32) * 4;
  const dataSize = rowBytes * height;
  const dataOffset = 14 + 40 + 4 * 4;
  const out = new Uint8Array(dataOffset + dataSize);
  const view = new DataView(out.buffer);
  writeHeader(view, { fileSize: out.length, dataOffset, width, height, bpp: 2, dataSize, colors: 4 });
  for (let i = 0; i < 4; i++) {
    const o = 54 + i * 4;
    out[o] = out[o + 1] = out[o + 2] = LEVELS[i]; // B, G, R
    out[o + 3] = 0;
  }
  for (let fileRow = 0; fileRow < height; fileRow++) {
    const srcY = height - 1 - fileRow; // bottom-up storage
    const rowStart = dataOffset + fileRow * rowBytes;
    for (let x = 0; x < width; x++) {
      out[rowStart + (x >> 2)] |= (indices[srcY * width + x] & 3) << (6 - (x & 3) * 2);
    }
  }
  return out;
}

// 8 bits per pixel with the same 4 gray levels in a 256-entry palette (fallback, ~419 KB).
export function encodeBmp8(width, height, indices) {
  const rowBytes = Math.ceil(width / 4) * 4;
  const dataSize = rowBytes * height;
  const dataOffset = 14 + 40 + 256 * 4;
  const out = new Uint8Array(dataOffset + dataSize);
  const view = new DataView(out.buffer);
  writeHeader(view, { fileSize: out.length, dataOffset, width, height, bpp: 8, dataSize, colors: 256 });
  for (let i = 0; i < 256; i++) {
    const v = i < 4 ? LEVELS[i] : 255;
    const o = 54 + i * 4;
    out[o] = out[o + 1] = out[o + 2] = v;
    out[o + 3] = 0;
  }
  for (let fileRow = 0; fileRow < height; fileRow++) {
    const srcY = height - 1 - fileRow;
    const rowStart = dataOffset + fileRow * rowBytes;
    for (let x = 0; x < width; x++) out[rowStart + x] = indices[srcY * width + x] & 3;
  }
  return out;
}
