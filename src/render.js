// Builds one screen as an SVG string at exact device resolution.

import { WHITE, localParts, footerSvg, footerHeight, footerBox } from './common.js';
import { getStrings } from './i18n.js';
import { DEVICES } from './devices.js';
import { dailySvg } from './screens/daily.js';
import { agendaSvg } from './screens/agenda.js';
import { tasksSvg } from './screens/tasks.js';
import { wallpaperSvg } from './screens/wallpaper.js';
import { cheatSvg } from './screens/cheat.js';
import { busySvg } from './screens/busy.js';

export const SCREENS = {
  daily: dailySvg,
  agenda: agendaSvg,
  tasks: tasksSvg,
  wallpaper: wallpaperSvg,
  cheat: cheatSvg,
  busy: busySvg, // desk sign (never chosen by the schedule; see busy.js)
  available: busySvg,
};

export const MARGIN = 32;

/**
 * @param {object} o
 * @param {string} o.screen   daily | agenda | tasks | wallpaper | cheat
 * @param {number} o.width
 * @param {number} o.height
 * @param {Date} o.now
 * @param {string} o.tz
 * @param {string} o.lang
 * @param {string} o.city
 * @param {object|null} o.weather   result of fetchWeather(), or null
 * @param {object|null} o.agenda    result of loadAgenda()
 * @param {string[]} o.notes
 * @param {{en?:string,id?:string}} o.owner   lost-and-found text shown at the bottom of every screen
 * @param {number} o.wallpaperCount how many wallpapers exist (0 shows a hint on the wallpaper screen)
 * @param {{weather?:boolean,calendar?:boolean,tasks?:boolean,notes?:boolean}} o.show sections to draw (default all)
 */
export function buildSvg({ screen = 'daily', width: outW, height: outH, now, tz, lang, city, weather = null, agenda = null, notes = [], owner = {}, wallpaperCount = 0, show = {}, stale = '', sign = null }) {
  // The X3 and X4 are drawn pixel for pixel. Any other size gets a layout with at least the room of an X3, then scaled.
  const native = Object.values(DEVICES).some(([w, h]) => w === outW && h === outH);
  const scale = native ? 1 : Math.min(outW / 528, outH / 792);
  const W = Math.round(outW / scale), H = Math.round(outH / scale);
  const S = getStrings(lang);
  const d = localParts(now, tz);
  const innerW = W - MARGIN * 2;
  const ctx = {
    W, H, S, lang, tz, d, city, weather, notes, owner, wallpaperCount, innerW, stale, sign,
    show: { weather: true, calendar: true, tasks: true, notes: true, ...show }, // which sections to draw (cheat, daily)
    boxed: screen === 'wallpaper',
    agenda: agenda || { events: [], tasks: [], calendar: 'off', tasksStatus: 'off', todayStart: 0, tomorrowStart: 0, endStart: 0, todayYmd: '' },
    nowMs: now.getTime(),
    Y: (v) => Math.round((v * H) / 792), // daily layout is authored for 528x792
    bottom: H - footerHeight(owner) - 8,
  };
  const body = (SCREENS[screen] || dailySvg)(ctx);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" font-family="Inter">`,
    `<rect width="${W}" height="${H}" fill="${WHITE}"/>`,
    body,
    footerSvg(ctx),
    '</svg>',
  ].join('\n');
}

export { footerBox };
export { esc, textWidth, wrapLines, localParts } from './common.js';
