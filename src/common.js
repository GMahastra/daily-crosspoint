// Shared drawing helpers for every screen. Only four colours are used (the panel's four gray
// levels), so nothing is lost when the image is snapped to 2 bits later.

import { iconKind, fmt } from './i18n.js';

export const BLACK = '#000000';
export const DARK = '#555555';
export const LIGHT = '#aaaaaa';
export const WHITE = '#ffffff';
export const MARGIN = 32;

export function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Emoji and other pictographs have no glyph in Inter and would draw as empty boxes.
export function clean(s) {
  return String(s ?? '')
    .replace(/[\p{Extended_Pictographic}‍️\u{1F3FB}-\u{1F3FF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const NARROW = new Set("iIl.,:;'|!ftjr()[]-/ ".split(''));
const WIDE = new Set('mwMW@%'.split(''));

// Approximate text width in px for Inter. Good enough for wrapping and auto-shrinking.
export function textWidth(text, size, bold = false) {
  let w = 0;
  for (const ch of String(text)) {
    if (ch === ' ') w += 0.28;
    else if (NARROW.has(ch)) w += 0.32;
    else if (WIDE.has(ch)) w += 0.88;
    else if (/[A-Z0-9]/.test(ch)) w += 0.68;
    else w += 0.57;
  }
  return w * size * (bold ? 1.05 : 1);
}

export function fitSize(text, maxWidth, maxSize, bold, minSize = 8) {
  const w = textWidth(text, maxSize, bold);
  return w <= maxWidth ? maxSize : Math.max(minSize, Math.floor((maxSize * maxWidth) / w));
}

export function ellipsize(text, size, maxWidth, bold = true) {
  let t = String(text);
  if (textWidth(t, size, bold) <= maxWidth) return t;
  while (t.length > 1 && textWidth(`${t}…`, size, bold) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export function wrapLines(text, size, maxWidth, maxLines, bold = true) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const word of words) {
    const trial = cur ? `${cur} ${word}` : word;
    if (textWidth(trial, size, bold) <= maxWidth || !cur) cur = trial;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    // always mark that text was cut, and keep the line inside the width
    while (last.length > 1 && textWidth(`${last}…`, size, bold) > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  // a single very long word can still be too wide
  return lines.map((l) => (textWidth(l, size, bold) > maxWidth ? ellipsize(l, size, maxWidth, bold) : l));
}

// ---------- weather icons (unit space: centred at 0,0, roughly -0.5..0.5) ----------

function cloudPath() {
  // One closed outline so there are no internal strokes where bumps overlap.
  return 'M -0.30 0.20 L 0.28 0.20 A 0.13 0.13 0 0 0 0.28 -0.06 A 0.20 0.20 0 0 0 -0.10 -0.14 A 0.17 0.17 0 0 0 -0.30 0.20 Z';
}

function sunShape(sw, cx = 0, cy = 0, r = 0.17, rayIn = 0.26, rayOut = 0.38, skip = []) {
  let rays = '';
  for (let i = 0; i < 8; i++) {
    if (skip.includes(i)) continue;
    const a = (Math.PI / 4) * i;
    const x1 = cx + Math.cos(a) * rayIn, y1 = cy + Math.sin(a) * rayIn;
    const x2 = cx + Math.cos(a) * rayOut, y2 = cy + Math.sin(a) * rayOut;
    rays += `<line x1="${x1.toFixed(3)}" y1="${y1.toFixed(3)}" x2="${x2.toFixed(3)}" y2="${y2.toFixed(3)}"/>`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${LIGHT}"/>${rays}`;
}

export function iconSvg(kind, cx, cy, size) {
  const sw = (4 / size).toFixed(4); // ~4px stroke regardless of icon size
  const open = `<g transform="translate(${cx} ${cy}) scale(${size})" fill="none" stroke="${BLACK}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">`;
  const cloud = (dx = 0, dy = 0) =>
    `<path transform="translate(${dx} ${dy})" d="${cloudPath()}" fill="${WHITE}"/>`;
  let body = '';
  switch (kind) {
    case 'sun':
      body = sunShape(sw, 0, 0, 0.18, 0.28, 0.42);
      break;
    case 'moon':
      body = `<path d="M 0.12 -0.30 A 0.30 0.30 0 1 0 0.30 0.12 A 0.24 0.24 0 0 1 0.12 -0.30 Z" fill="${LIGHT}"/>`;
      break;
    case 'partly':
      body = sunShape(sw, -0.14, -0.16, 0.12, 0.19, 0.28, [0, 1, 2, 3]) + cloud(0.04, 0.10); // skip rays hidden behind the cloud
      break;
    case 'cloud':
      body = cloud(0, 0);
      break;
    case 'fog':
      body = `<path d="M -0.34 -0.18 H 0.34 M -0.26 -0.04 H 0.40 M -0.34 0.10 H 0.34 M -0.22 0.24 H 0.28"/>`;
      break;
    case 'drizzle':
      body = cloud(0, -0.08) + `<path d="M -0.14 0.22 L -0.18 0.32 M 0.02 0.22 L -0.02 0.32 M 0.18 0.22 L 0.14 0.32"/>`;
      break;
    case 'rain':
      body = cloud(0, -0.08) + `<path d="M -0.16 0.20 L -0.24 0.38 M 0.02 0.20 L -0.06 0.38 M 0.20 0.20 L 0.12 0.38"/>`;
      break;
    case 'snow':
      body = cloud(0, -0.08) + `<circle cx="-0.16" cy="0.28" r="0.02" fill="${BLACK}"/><circle cx="0.02" cy="0.34" r="0.02" fill="${BLACK}"/><circle cx="0.18" cy="0.28" r="0.02" fill="${BLACK}"/>`;
      break;
    case 'storm':
      body = cloud(0, -0.10) + `<path d="M 0.02 0.12 L -0.10 0.28 L 0.00 0.28 L -0.08 0.42 L 0.12 0.22 L 0.02 0.22 Z" fill="${BLACK}"/>`;
      break;
    default:
      body = cloud(0, 0);
  }
  return `${open}${body}</g>`;
}

// ---------- date / time helpers ----------

const TZ_ABBR = { 'Asia/Jakarta': 'WIB', 'Asia/Pontianak': 'WIB', 'Asia/Makassar': 'WITA', 'Asia/Jayapura': 'WIT' };

export function localParts(date, tz) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  const year = Number(p.year), month = Number(p.month), day = Number(p.day);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  let abbr = TZ_ABBR[tz];
  if (!abbr) {
    const z = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' })
      .formatToParts(date).find((x) => x.type === 'timeZoneName');
    abbr = z ? z.value : tz;
  }
  return { year, month, day, weekday, hour: p.hour, minute: p.minute, abbr };
}


// Day arithmetic on plain calendar dates.
export function addDays(y, m, d, n) {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: t.getUTCDay() };
}

export const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// ---------- page furniture shared by all screens ----------

// The owner message is up to 2 lines per language, separated by "|" in the setting.
const MAX_OWNER_LINES = 2;
export const ownerLines = (s) => String(s || '').split(/[|\n]/).map(clean).filter(Boolean).slice(0, MAX_OWNER_LINES);

// Height (px) of the owner message block, compact: bold English lines 12 px apart, smaller Indonesian 10 px.
// Without an owner message only a thin "updated" line is kept.
export function footerHeight(owner) {
  const en = ownerLines(owner && owner.en).length;
  const id = ownerLines(owner && owner.id).length;
  if (!en && !id) return 22;
  return 6 + en * 12 + id * 10;
}

const BOX_EDGE = 6; // gap between the boxed footer and the page edge (wallpaper screen)
const BOX_HALO = 3; // white ring around the box so its border stands out on a dark picture

/** Outer rectangle of the boxed footer used on the wallpaper screen (includes the white ring). */
export function footerBox(W, H, owner) {
  const h = footerHeight(owner) + 2;
  return { x: BOX_EDGE - BOX_HALO, y: H - BOX_EDGE - h - BOX_HALO, w: W - (BOX_EDGE - BOX_HALO) * 2, h: h + BOX_HALO * 2 };
}

export function footerSvg(ctx) {
  const { W, H, S, d, owner, boxed } = ctx;
  const updated = `${S.updated} ${d.hour}:${d.minute} ${d.abbr}${ctx.stale ? ` | ${ctx.stale}` : ''}`;
  const en = ownerLines(owner && owner.en);
  const id = ownerLines(owner && owner.id);
  const out = [];
  const hasOwner = en.length || id.length;
  let left = MARGIN, right = W - MARGIN, top, bottomY;
  if (boxed) {
    // Boxed: white fill and a black border, drawn over the picture so the text always reads.
    const b = footerBox(W, H, owner);
    const ix = b.x + BOX_HALO, iy = b.y + BOX_HALO, iw = b.w - BOX_HALO * 2, ih = b.h - BOX_HALO * 2;
    out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${WHITE}"/>`);
    out.push(`<rect x="${ix + 1}" y="${iy + 1}" width="${iw - 2}" height="${ih - 2}" fill="${WHITE}" stroke="${BLACK}" stroke-width="2"/>`);
    left = ix + 8; right = ix + iw - 8; top = iy + 3; bottomY = iy + ih - 4;
  } else {
    top = H - footerHeight(owner);
    bottomY = H - 3;
    if (hasOwner) out.push(`<rect x="${MARGIN}" y="${top}" width="${W - MARGIN * 2}" height="1" fill="${LIGHT}"/>`);
  }
  const innerW = right - left;
  if (hasOwner) {
    let pos = top + (boxed ? 0 : 4);
    for (const t of en) {
      out.push(`<text x="${left}" y="${pos + 10}" font-size="${fitSize(t, innerW, 11, true, 8)}" font-weight="700" fill="${BLACK}">${esc(t)}</text>`);
      pos += 12;
    }
    for (const t of id) {
      out.push(`<text x="${left}" y="${pos + 8}" font-size="${fitSize(t, innerW, 9, false, 7)}" font-weight="400" fill="${BLACK}">${esc(t)}</text>`);
      pos += 10;
    }
    out.push(`<text x="${right}" y="${bottomY}" font-size="9" font-weight="400" text-anchor="end" fill="${DARK}">${esc(updated)}</text>`);
  } else {
    out.push(`<text x="${right}" y="${boxed ? bottomY : H - 8}" font-size="11" font-weight="400" text-anchor="end" fill="${DARK}">${esc(updated)}</text>`);
  }
  return out.join('\n');
}

// A small section heading with a hairline: "CALENDAR ----------- +3"
export function sectionHeader(x, y, width, label, right = '') {
  const out = [];
  out.push(`<text x="${x}" y="${y}" font-size="13" font-weight="700" letter-spacing="2" fill="${DARK}">${esc(label)}</text>`);
  if (right) out.push(`<text x="${x + width}" y="${y}" font-size="13" font-weight="700" text-anchor="end" fill="${DARK}">${esc(right)}</text>`);
  out.push(`<rect x="${x}" y="${y + 7}" width="${width}" height="2" fill="${BLACK}"/>`);
  return out.join('\n');
}

export function fmtHm(date, tz) {
  const p = localParts(date, tz);
  return `${p.hour}:${p.minute}`;
}

export { fmt };
