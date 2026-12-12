// Runs the whole render pipeline in Node (no network, no Cloudflare) for every screen and writes
// sample files to ./test-output/. Then:  python3 test/verify_bmp.py test-output/*.bmp
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

import { buildSvg, SCREENS } from '../src/render.js';
import { rasterize } from '../src/raster.js';
import { encodeBmp2, encodeBmp8 } from '../src/bmp.js';
import { demoWeather } from '../src/weather.js';
import { demoAgenda } from '../src/data.js';
import { prepareImage } from '../scripts/wallpaper-lib.mjs';
import { overlayPhoto } from '../src/wallpaper.js';
import { footerBox } from '../src/common.js';
import { makePng, scene } from './synth.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test-output');
fs.mkdirSync(outDir, { recursive: true });

await initWasm(fs.readFileSync(path.join(root, 'node_modules/@resvg/resvg-wasm/index_bg.wasm')));
const fonts = ['Inter-Regular.ttf', 'Inter-Bold.ttf', 'Inter-ExtraBold.ttf'].map((f) => new Uint8Array(fs.readFileSync(path.join(root, 'fonts', f))));

const TZ = 'Asia/Jakarta';
const NOW = new Date('2026-12-12T06:49:00+07:00');
const OWNER = {
  en: 'This device belongs to Alex Example, if found call +00 000 000 0000|Reward for whoever returns it',
  id: 'Perangkat ini milik Alex Example, jika ditemukan hubungi +00 000 000 0000|Ada hadiah bagi yang mengembalikan',
};
const PHOTOS = prepareImage(Resvg, makePng(1200, 900, scene(1200, 900)), {});
const NOTES = ['Review the draft before 10:00', 'Call vendor about Friday pickup'];

function render(name, screen, o = {}) {
  const width = o.width || 528, height = o.height || 792;
  const now = o.now || NOW;
  const svg = buildSvg({
    screen, width, height, now, tz: TZ, lang: 'en', city: 'Tangerang',
    weather: 'weather' in o ? o.weather : demoWeather(),
    agenda: 'agenda' in o ? o.agenda : demoAgenda(now, TZ),
    notes: 'notes' in o ? o.notes : NOTES, owner: 'owner' in o ? o.owner : OWNER, wallpaperCount: 'wallpaperCount' in o ? o.wallpaperCount : 1,
  });
  fs.writeFileSync(path.join(outDir, `${name}.svg`), svg);
  const t0 = performance.now();
  const { indices, png } = rasterize({ Resvg, svg, fonts, width, height });
  if (screen === 'wallpaper' && (o.wallpaperCount ?? 1) > 0) overlayPhoto(indices, width, width === 480 ? 'x4' : 'x3', PHOTOS[width === 480 ? 'x4' : 'x3'].packed, footerBox(width, height, 'owner' in o ? o.owner : OWNER));
  const ms = Math.round(performance.now() - t0);
  const bmp2 = encodeBmp2(width, height, indices);
  fs.writeFileSync(path.join(outDir, `${name}.bmp`), bmp2);
  fs.writeFileSync(path.join(outDir, `${name}-raw.png`), png());
  if (o.bmp8) fs.writeFileSync(path.join(outDir, `${name}-8bit.bmp`), encodeBmp8(width, height, indices));
  if (bmp2.length > 1024 * 1024) throw new Error(`${name}: BMP over the 1 MB firmware cap`);
  console.log(`${name.padEnd(22)} ${width}x${height}  render ${String(ms).padStart(4)} ms  bmp2 ${bmp2.length} B`);
}

for (const screen of Object.keys(SCREENS)) render(`x3-${screen}`, screen, { bmp8: screen === 'cheat' });
for (const screen of Object.keys(SCREENS)) render(`x4-${screen}`, screen, { width: 480, height: 800 });

// empty and failure states
const empty = { ...demoAgenda(NOW, TZ), events: [], tasks: [] };
render('x3-agenda-empty', 'agenda', { agenda: empty });
render('x3-tasks-empty', 'tasks', { agenda: empty });
render('x3-cheat-empty', 'cheat', { agenda: empty, notes: [] });
const off = { events: [], tasks: [], calendar: 'off', tasksStatus: 'off', todayStart: 0, tomorrowStart: 0, endStart: 0, todayYmd: '2026-12-12' };
render('x3-agenda-off', 'agenda', { agenda: off });
render('x3-tasks-off', 'tasks', { agenda: off });
render('x3-cheat-off', 'cheat', { agenda: off, weather: null });
render('x3-cheat-err', 'cheat', { agenda: { ...off, calendar: 'error', tasksStatus: 'error' } });
render('x3-daily-noowner', 'daily', { owner: {} });
render('x3-daily-noweather', 'daily', { weather: null });

// stress: many long items, late in the day (ended events are hidden)
const many = demoAgenda(NOW, TZ);
const base = many.events[0];
many.events = Array.from({ length: 14 }, (_, i) => ({
  ...base, start: base.start + i * 3600000 / 2, end: base.start + i * 3600000 / 2 + 1800000,
  title: `Meeting number ${i + 1} with a rather long title that needs two lines to fit`, location: i % 3 === 0 ? 'Some long location name, Building C, 4th floor' : '',
}));
many.tasks = Array.from({ length: 16 }, (_, i) => ({ title: `Task ${i + 1}: follow up on the vendor invoice and the claim report`, due: i % 4 === 0 ? null : '2026-12-1' + (i % 6), list: '', pos: String(i) }));
render('x3-agenda-many', 'agenda', { agenda: many });
render('x3-tasks-many', 'tasks', { agenda: many });
render('x3-cheat-many', 'cheat', { agenda: many });
render('x3-wallpaper-none', 'wallpaper', { wallpaperCount: 0 });
render('x3-wallpaper-noowner', 'wallpaper', { owner: {} });
render('x3-owner-onelines', 'daily', { owner: { en: 'This Device belongs to Alex Example', id: 'Perangkat ini milik Alex Example' } });
