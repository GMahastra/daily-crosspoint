// The desk sign: a large drawn icon, one big word, one short line and "Back around". Readable from a step away.

import { BLACK, DARK, WHITE, esc, clean, fitSize, wrapLines } from '../common.js';

// Unit space, centred at 0,0, roughly -0.5..0.5
const ICON = {
  coffee: '<path d="M -0.28 -0.06 H 0.18 V 0.18 A 0.14 0.14 0 0 1 0.04 0.32 H -0.14 A 0.14 0.14 0 0 1 -0.28 0.18 Z"/><path d="M 0.18 0.00 H 0.23 A 0.08 0.08 0 0 1 0.23 0.16 H 0.18"/><path d="M -0.36 0.43 H 0.28"/><path d="M -0.15 -0.18 q 0.07 -0.09 0 -0.18 M 0.05 -0.18 q 0.07 -0.09 0 -0.18"/>',
  headphones: '<path d="M -0.34 0.14 V 0.02 A 0.34 0.34 0 0 1 0.34 0.02 V 0.14"/><rect x="-0.42" y="0.08" width="0.18" height="0.30" rx="0.06"/><rect x="0.24" y="0.08" width="0.18" height="0.30" rx="0.06"/>',
  meeting: '<circle cx="0" cy="-0.17" r="0.12"/><path d="M -0.19 0.28 A 0.19 0.19 0 0 1 0.19 0.28 Z"/><circle cx="-0.32" cy="-0.04" r="0.085"/><circle cx="0.32" cy="-0.04" r="0.085"/><path d="M -0.46 0.28 A 0.14 0.14 0 0 1 -0.27 0.15 M 0.46 0.28 A 0.14 0.14 0 0 0 0.27 0.15"/>',
  moon: '<path d="M 0.14 -0.38 A 0.38 0.38 0 1 0 0.38 0.15 A 0.30 0.30 0 0 1 0.14 -0.38 Z"/>',
  book: '<path d="M 0 -0.22 C -0.10 -0.31 -0.28 -0.31 -0.42 -0.25 V 0.29 C -0.28 0.23 -0.10 0.23 0 0.32 C 0.10 0.23 0.28 0.23 0.42 0.29 V -0.25 C 0.28 -0.31 0.10 -0.31 0 -0.22 V 0.32"/>',
  check: '<circle cx="0" cy="0" r="0.40"/><path d="M -0.19 0.02 L -0.05 0.16 L 0.21 -0.13"/>',
};

export function signIcon(kind, cx, cy, size) {
  return `<g transform="translate(${cx} ${cy}) scale(${size})" fill="none" stroke="${BLACK}" stroke-width="${(11 / size).toFixed(4)}" stroke-linecap="round" stroke-linejoin="round">${ICON[kind] || ICON.coffee}</g>`;
}

export function busySvg(ctx) {
  const { W, H, sign, innerW } = ctx;
  const mid = W / 2;
  const s = sign || { icon: 'coffee', label: 'BUSY', note: '', back: '', set: '' };
  const label = clean(s.label).toUpperCase();
  const text = (y, size, str, weight = 700, fill = BLACK) =>
    `<text x="${mid}" y="${Math.round(y)}" font-size="${size}" font-weight="${weight}" text-anchor="middle" fill="${fill}">${esc(str)}</text>`;
  const out = [`<rect x="0" y="0" width="${W}" height="14" fill="${BLACK}"/>`, `<rect x="0" y="14" width="${W}" height="1" fill="${WHITE}"/>`];
  out.push(signIcon(s.icon, mid, Math.round(H * 0.22), Math.round(W * 0.44)));
  out.push(text(H * 0.51, fitSize(label, innerW - 8, 92, true, 30), label, 800));
  const note = wrapLines(clean(s.note), 30, innerW, 3, false);
  note.forEach((line, i) => out.push(text(H * 0.60 + i * 40, 30, line, 400)));
  if (s.back) out.push(text(H * 0.80, fitSize(s.back, innerW, 36, true), s.back));
  if (s.set) out.push(text(H * 0.80 + (s.back ? 32 : 0), 20, s.set, 400, DARK));
  return out.join('\n');
}
