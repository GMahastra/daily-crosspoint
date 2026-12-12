// Pure picture maths shared by the build script (Node) and the admin page (browser):
// area-average "cover" resize, auto levels + gamma/contrast, error-diffusion dithering, 2-bit packing.
// No imports and no Node/Worker APIs, so it runs anywhere. NOTE: wrangler loads this file as TEXT
// (see [[rules]] in wrangler.toml) so the Worker can serve it to the browser at /admin/core.js.
// Do not import it from Worker code.

// ---------------------------------------------------------------- resize

// For each output index, the source taps and weights along one axis.
// Shrinking averages the covered source area, enlarging interpolates linearly.
function axisTaps(start, size, n, srcLen) {
  const taps = [];
  const s = size / n;
  for (let i = 0; i < n; i++) {
    if (s >= 1) {
      const a = start + i * s, b = a + s;
      const i0 = Math.max(0, Math.floor(a)), i1 = Math.min(srcLen - 1, Math.ceil(b) - 1);
      const idx = [], wt = [];
      let sum = 0;
      for (let k = i0; k <= i1; k++) {
        const wgt = Math.min(b, k + 1) - Math.max(a, k);
        if (wgt > 0) { idx.push(k); wt.push(wgt); sum += wgt; }
      }
      taps.push({ idx, wt: wt.map((x) => x / sum) });
    } else {
      const c = start + (i + 0.5) * s - 0.5;
      const k0 = Math.floor(c), f = c - k0;
      const a = Math.min(srcLen - 1, Math.max(0, k0)), b = Math.min(srcLen - 1, Math.max(0, k0 + 1));
      taps.push({ idx: [a, b], wt: [1 - f, f] });
    }
  }
  return taps;
}

/**
 * Crops the source to the target's aspect ratio ("cover") around a focus point, then resizes.
 * @param {[number,number]} focus  where to center the crop, 0..1 each ([0.5,0.5] = middle)
 * @returns {Float32Array} tw*th gray values 0..255
 */
export function coverResample(gray, w, h, tw, th, focus = [0.5, 0.5]) {
  const scale = Math.max(tw / w, th / h);
  const cw = Math.min(w, tw / scale), ch = Math.min(h, th / scale);
  const fx = Math.min(1, Math.max(0, focus[0])), fy = Math.min(1, Math.max(0, focus[1]));
  const x0 = (w - cw) * fx, y0 = (h - ch) * fy;
  const xt = axisTaps(x0, cw, tw, w);
  const yt = axisTaps(y0, ch, th, h);

  // rows needed by the vertical pass
  let rMin = h, rMax = 0;
  for (const t of yt) for (const k of t.idx) { if (k < rMin) rMin = k; if (k > rMax) rMax = k; }
  const rows = rMax - rMin + 1;
  const tmp = new Float32Array(rows * tw);
  for (let r = 0; r < rows; r++) {
    const rowOff = (rMin + r) * w;
    for (let x = 0; x < tw; x++) {
      const { idx, wt } = xt[x];
      let acc = 0;
      for (let j = 0; j < idx.length; j++) acc += gray[rowOff + idx[j]] * wt[j];
      tmp[r * tw + x] = acc;
    }
  }
  const out = new Float32Array(tw * th);
  for (let y = 0; y < th; y++) {
    const { idx, wt } = yt[y];
    for (let x = 0; x < tw; x++) {
      let acc = 0;
      for (let j = 0; j < idx.length; j++) acc += tmp[(idx[j] - rMin) * tw + x] * wt[j];
      out[y * tw + x] = acc;
    }
  }
  return out;
}

// ---------------------------------------------------------------- tone + dither

/**
 * Auto levels (stretch the 1st..99th percentile to black..white), then gamma and contrast. In place.
 * gamma > 1 brightens the mid tones, contrast > 1 steepens them.
 */
export function toneMap(vals, { autoLevels = true, gamma = 1, contrast = 1, lowPercent = 1, highPercent = 99 } = {}) {
  let lo = 0, hi = 255;
  if (autoLevels) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < vals.length; i++) hist[Math.min(255, Math.max(0, Math.round(vals[i])))]++;
    const total = vals.length;
    let acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= (total * lowPercent) / 100) { lo = v; break; } }
    acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= (total * highPercent) / 100) { hi = v; break; } }
    if (hi - lo < 16) { lo = 0; hi = 255; } // nearly flat picture: do not blow it up
  }
  const span = hi - lo;
  const invGamma = 1 / (gamma > 0 ? gamma : 1);
  for (let i = 0; i < vals.length; i++) {
    let t = (vals[i] - lo) / span;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    if (gamma !== 1) t = Math.pow(t, invGamma);
    if (contrast !== 1) { t = (t - 0.5) * contrast + 0.5; t = t < 0 ? 0 : t > 1 ? 1 : t; }
    vals[i] = t * 255;
  }
  return vals;
}

/**
 * Lifts dark tones, keeps pure black and pure white where they are. k = 0 does nothing; 1 is strong.
 * Dark photos lose their shadow detail on e-ink, where "black" and "dark gray" look almost the same.
 */
export function shadowLift(vals, k = 0) {
  if (!(k > 0)) return vals;
  for (let i = 0; i < vals.length; i++) {
    const t = Math.min(1, Math.max(0, vals[i] / 255));
    vals[i] = (1 - Math.pow(1 - t, 1 + k)) * 255;
  }
  return vals;
}

/** Quantizes 0..255 values to level indices 0..3 (levels 0/85/170/255). mode: fs | atkinson | none */
export function ditherToIndices(vals, w, h, mode = 'fs') {
  const out = new Uint8Array(w * h);
  const q = (v) => (v <= 0 ? 0 : v >= 255 ? 3 : Math.round(v / 85));
  if (mode === 'none') {
    for (let i = 0; i < out.length; i++) out[i] = q(vals[i]);
    return out;
  }
  const buf = Float32Array.from(vals);
  const add = (x, y, e) => { if (x >= 0 && x < w && y < h) buf[y * w + x] += e; };
  for (let y = 0; y < h; y++) {
    const ltr = mode === 'atkinson' ? true : y % 2 === 0; // serpentine for Floyd-Steinberg
    for (let n = 0; n < w; n++) {
      const x = ltr ? n : w - 1 - n;
      const old = buf[y * w + x];
      const qi = q(old);
      out[y * w + x] = qi;
      const err = old - qi * 85;
      const d = ltr ? 1 : -1;
      if (mode === 'atkinson') {
        const e = err / 8;
        add(x + 1, y, e); add(x + 2, y, e);
        add(x - 1, y + 1, e); add(x, y + 1, e); add(x + 1, y + 1, e);
        add(x, y + 2, e);
      } else {
        add(x + d, y, (err * 7) / 16);
        add(x - d, y + 1, (err * 3) / 16);
        add(x, y + 1, (err * 5) / 16);
        add(x + d, y + 1, err / 16);
      }
    }
  }
  return out;
}

/** 2 bits per pixel, 4 pixels per byte, most significant pair first, rows top-down, no row padding. */
export function packIndices(idx, w, h) {
  const stride = Math.ceil(w / 4);
  const out = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) out[y * stride + (x >> 2)] |= (idx[y * w + x] & 3) << (6 - (x & 3) * 2);
  }
  return out;
}


/**
 * "Fit": puts a picture that was resized to fw x fh (same shape as the original, nothing cropped) onto a
 * tw x th page filled with `bg` (255 white, 0 black). focus = where the picture sits inside the free space.
 */
export function placeFit(vals, fw, fh, tw, th, bg = 255, focus = [0.5, 0.5]) {
  const out = new Float32Array(tw * th).fill(bg);
  const c = (v) => Math.min(1, Math.max(0, v));
  const ox = Math.round((tw - fw) * c(focus[0])), oy = Math.round((th - fh) * c(focus[1]));
  for (let y = 0; y < fh; y++) {
    const ty = y + oy;
    if (ty < 0 || ty >= th) continue;
    for (let x = 0; x < fw; x++) {
      const tx = x + ox;
      if (tx >= 0 && tx < tw) out[ty * tw + tx] = vals[y * fw + x];
    }
  }
  return out;
}

/** Inverse of packIndices: 2-bit data to one level index (0..3) per pixel. */
export function unpackIndices(packed, w, h) {
  const stride = Math.ceil(w / 4);
  if (packed.length !== stride * h) throw new Error(`Picture data is ${packed.length} bytes, expected ${stride * h}`);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) out[y * w + x] = (packed[y * stride + (x >> 2)] >> (6 - (x & 3) * 2)) & 3;
  }
  return out;
}
