// "Daily": big date, current weather, rain chances by hour, one line of your notes.

import {
  BLACK, DARK, LIGHT, MARGIN, esc, fitSize, wrapLines, iconSvg,
} from '../common.js';
import { iconKind } from '../i18n.js';

export function dailySvg(ctx) {
  const { W, H, S, d, city, weather, innerW, Y, show } = ctx;
  const notes = show.notes ? ctx.notes : [];
  const Yw = (v) => Y(v - 8); // weather block sits a little higher than the authored 528x792 grid (room for the owner message)
  const out = [];

  // --- Hero: big day number + weekday + month/year ---
  const dayStr = String(d.day);
  const dayFont = 188;
  const digitW = 0.62 * dayFont - 6; // letter-spacing -6
  const dayBlockW = dayStr.length * digitW;
  out.push(`<text x="${MARGIN - 4}" y="${Y(196)}" font-size="${dayFont}" font-weight="800" letter-spacing="-6" fill="${BLACK}">${dayStr}</text>`);
  const rx = Math.round(MARGIN + dayBlockW + 22);
  const rightW = W - MARGIN - rx;
  const weekday = S.days[d.weekday];
  out.push(`<text x="${rx}" y="${Y(112)}" font-size="${fitSize(weekday, rightW, 46, true)}" font-weight="700" fill="${BLACK}">${esc(weekday)}</text>`);
  const monthYear = `${S.months[d.month - 1]} ${d.year}`;
  out.push(`<text x="${rx}" y="${Y(150)}" font-size="${fitSize(monthYear, rightW, 26, false)}" font-weight="400" fill="${DARK}">${esc(monthYear)}</text>`);

  out.push(`<rect x="${MARGIN}" y="${Y(236)}" width="${innerW}" height="4" fill="${BLACK}"/>`);

  // --- Weather ---
  if (show.weather) {
  out.push(`<text x="${MARGIN}" y="${Yw(284)}" font-size="15" font-weight="700" letter-spacing="3" fill="${DARK}">${esc(String(city).toUpperCase())}</text>`);

  if (weather) {
    out.push(iconSvg(iconKind(weather.code, weather.isDay), MARGIN + 58, Yw(352), 118));
    out.push(`<text x="${MARGIN + 134}" y="${Yw(378)}" font-size="108" font-weight="800" letter-spacing="-3" fill="${BLACK}">${weather.temp === null ? '--' : weather.temp}°</text>`);
    const cond = S.wmo[weather.code] || '';
    out.push(`<text x="${MARGIN + 134}" y="${Yw(418)}" font-size="${fitSize(cond, innerW - 134, 28, true)}" font-weight="700" fill="${BLACK}">${esc(cond)}</text>`);

    const colW = Math.floor(innerW / 3);
    const stat = (col, row, label, value) => {
      const x = MARGIN + col * colW;
      out.push(`<text x="${x}" y="${Yw(462 + row * 62)}" font-size="12" font-weight="700" letter-spacing="1.5" fill="${DARK}">${esc(label)}</text>`);
      out.push(`<text x="${x}" y="${Yw(462 + row * 62 + 30)}" font-size="${fitSize(value, colW - 10, 28, true)}" font-weight="700" fill="${BLACK}">${esc(value)}</text>`);
    };
    const deg = (v) => (v === null ? '--' : `${v}°`);
    stat(0, 0, S.feels, deg(weather.feels));
    stat(1, 0, S.highLow, `${deg(weather.hi)} / ${deg(weather.lo)}`);
    stat(2, 0, S.rain, weather.popMax === null ? '--' : `${weather.popMax}%`);
    stat(0, 1, S.wind, weather.wind === null ? '--' : `${weather.wind} ${S.kmh}`);
    stat(1, 1, S.sunrise, weather.sunrise);
    stat(2, 1, S.sunset, weather.sunset);

    out.push(`<text x="${MARGIN}" y="${Yw(598)}" font-size="12" font-weight="700" letter-spacing="1.5" fill="${DARK}">${esc(S.rainStrip)}</text>`);
    const n = weather.hourly.length;
    const slotW = innerW / n;
    const barW = Math.min(46, slotW - 16);
    const baseY = Yw(676);
    weather.hourly.forEach((h, i) => {
      const cx = MARGIN + slotW * i + slotW / 2;
      const bh = Math.max(3, Math.round((h.pop / 100) * 40));
      out.push(`<text x="${cx}" y="${Yw(626)}" font-size="17" font-weight="700" text-anchor="middle" fill="${BLACK}">${h.pop}%</text>`);
      out.push(`<rect x="${cx - barW / 2}" y="${baseY - bh}" width="${barW}" height="${bh}" fill="${h.pop >= 50 ? BLACK : DARK}"/>`);
      out.push(`<text x="${cx}" y="${Yw(696)}" font-size="14" font-weight="400" text-anchor="middle" fill="${DARK}">${String(h.hour).padStart(2, '0')}</text>`);
    });
    out.push(`<rect x="${MARGIN}" y="${baseY}" width="${innerW}" height="2" fill="${LIGHT}"/>`);
  } else {
    out.push(`<text x="${MARGIN}" y="${Yw(380)}" font-size="34" font-weight="700" fill="${BLACK}">${esc(S.noWeather)}</text>`);
    out.push(`<text x="${MARGIN}" y="${Yw(414)}" font-size="18" font-weight="400" fill="${DARK}">${esc(S.noWeatherHint)}</text>`);
  }

  }

  // --- One line of your own notes ---
  if (notes.length) {
    const line = wrapLines(notes.join('   |   '), 20, innerW, 1)[0];
    out.push(`<text x="${MARGIN}" y="${Math.min(Y(718), ctx.bottom - 2)}" font-size="20" font-weight="700" fill="${BLACK}">${esc(line)}</text>`);
  }
  return out.join('\n');
}
