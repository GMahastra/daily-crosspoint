// "Wallpaper": your own picture fills the whole page, with the owner message in a small box on top. The picture itself is
// laid over the page after drawing (see index.js), so this only draws what is NOT the picture:
// a hint when no pictures have been added yet.

import { BLACK, DARK, MARGIN, esc, wrapLines } from '../common.js';

export function wallpaperSvg(ctx) {
  if (ctx.wallpaperCount > 0) return '';
  const { S, W, H, innerW } = ctx;
  const cy = Math.round(H * 0.38);
  const out = [];
  out.push(`<text x="${W / 2}" y="${cy}" font-size="30" font-weight="700" text-anchor="middle" fill="${BLACK}">${esc(S.noWallpaper)}</text>`);
  wrapLines(S.noWallpaperHint, 16, innerW - 20, 5, false).forEach((line, i) => {
    out.push(`<text x="${W / 2}" y="${cy + 38 + i * 24}" font-size="16" text-anchor="middle" fill="${DARK}">${esc(line)}</text>`);
  });
  return out.join('\n');
}
