// "Cheat sheet": one page with date, weather, calendar and tasks.

import { BLACK, DARK, LIGHT, MARGIN, esc, fitSize, iconSvg, sectionHeader, fmt, wrapLines } from '../common.js';
import { iconKind } from '../i18n.js';
import { eventsOnDay } from '../data.js';
import { eventRows, taskRows } from './lists.js';

const ROW_H = 38;

export function cheatSvg(ctx) {
  const { W, S, d, weather, agenda, innerW, bottom, nowMs, show } = ctx;
  const notes = show.notes ? ctx.notes : [];
  const out = [];

  // --- date header ---
  const dayStr = String(d.day);
  const digitW = 0.62 * 92 - 3;
  out.push(`<text x="${MARGIN - 2}" y="92" font-size="92" font-weight="800" letter-spacing="-3" fill="${BLACK}">${dayStr}</text>`);
  const rx = Math.round(MARGIN + dayStr.length * digitW + 18);
  const rightW = W - MARGIN - rx;
  out.push(`<text x="${rx}" y="56" font-size="${fitSize(S.days[d.weekday], rightW, 34, true)}" font-weight="700" fill="${BLACK}">${esc(S.days[d.weekday])}</text>`);
  const my = `${S.months[d.month - 1]} ${d.year}`;
  out.push(`<text x="${rx}" y="86" font-size="${fitSize(my, rightW, 22, false)}" font-weight="400" fill="${DARK}">${esc(my)}</text>`);
  out.push(`<rect x="${MARGIN}" y="106" width="${innerW}" height="4" fill="${BLACK}"/>`);

  // --- weather band ---
  if (!show.weather) {
    // hidden: calendar and tasks start right under the date
  } else if (weather) {
    out.push(iconSvg(iconKind(weather.code, weather.isDay), MARGIN + 34, 166, 66));
    out.push(`<text x="${MARGIN + 84}" y="186" font-size="62" font-weight="800" letter-spacing="-2" fill="${BLACK}">${weather.temp === null ? '--' : weather.temp}°</text>`);
    const cond = S.wmo[weather.code] || '';
    const cx = MARGIN + 84;
    const condW = Math.max(120, W - MARGIN - 200 - cx);
    out.push(`<text x="${cx}" y="212" font-size="${fitSize(cond, condW, 20, true)}" font-weight="700" fill="${BLACK}">${esc(cond)}</text>`);
    const deg = (v) => (v === null ? '--' : `${v}°`);
    const rxx = W - MARGIN;
    out.push(`<text x="${rxx}" y="158" font-size="24" font-weight="800" text-anchor="end" fill="${BLACK}">${deg(weather.hi)} / ${deg(weather.lo)}</text>`);
    out.push(`<text x="${rxx}" y="184" font-size="18" font-weight="700" text-anchor="end" fill="${BLACK}">${esc(S.rain.charAt(0) + S.rain.slice(1).toLowerCase())} ${weather.popMax === null ? '--' : weather.popMax + '%'}</text>`);
    out.push(`<text x="${rxx}" y="208" font-size="15" font-weight="400" text-anchor="end" fill="${DARK}">${esc(S.sunShort)} ${weather.sunrise} - ${weather.sunset}</text>`);
  } else {
    out.push(`<text x="${MARGIN}" y="170" font-size="24" font-weight="700" fill="${DARK}">${esc(S.noWeather)}</text>`);
  }
  if (show.weather) out.push(`<rect x="${MARGIN}" y="230" width="${innerW}" height="2" fill="${LIGHT}"/>`);

  // --- calendar + tasks share the rest ---
  const noteLine = notes.length ? wrapLines(notes.join('   |   '), 18, innerW, 1)[0] : '';
  const areaBottom = bottom - (noteLine ? 30 : 0);
  let y = show.weather ? 256 : 134;
  const headersH = (show.calendar ? 30 : 0) + (show.tasks ? 30 : 0);
  const rows = Math.max(2, Math.floor((areaBottom - y - headersH) / ROW_H));

  const todayEvents = eventsOnDay(agenda, 'today', nowMs);
  let events = todayEvents, calLabel = S.calendar, dayStart = agenda.todayStart;
  if (!todayEvents.length && agenda.calendar !== 'off') {
    const tm = eventsOnDay(agenda, 'tomorrow');
    if (tm.length) { events = tm; calLabel = `${S.calendar} · ${S.tomorrow}`; dayStart = agenda.tomorrowStart; }
  }
  const tasks = agenda.tasks;

  const needCal = Math.max(1, agenda.calendar === 'off' ? 1 : events.length); // a failed link must not shrink the list
  const needTasks = Math.max(1, agenda.tasksStatus === 'ok' ? tasks.length : 1);
  let tRows = 0, cRows = 0;
  if (show.calendar && show.tasks) {
    tRows = Math.min(needTasks, Math.floor(rows / 2));
    cRows = Math.min(needCal, rows - tRows);
    tRows = Math.min(needTasks, rows - cRows);
  } else if (show.calendar) {
    cRows = Math.min(needCal, rows);
  } else if (show.tasks) {
    tRows = Math.min(needTasks, rows);
  }

  const msg = (yy, text) => `<text x="${MARGIN}" y="${yy + 24}" font-size="17" font-weight="400" fill="${DARK}">${esc(text)}</text>`;

  // calendar
  if (show.calendar) {
  const calRows = eventRows(ctx, { events, y: y + 14, bottom: y + 14 + cRows * ROW_H, compact: true, dayStart });
  // one link failed and another worked: without this the list looks complete
  if (agenda.calendar === 'error' && agenda.events.length) calLabel = `${calLabel} · ${S.linkFailed}`;
  out.push(sectionHeader(MARGIN, y, innerW, calLabel, calRows.hidden ? fmt(S.more, calRows.hidden) : ''));
  if (agenda.calendar === 'off') out.push(msg(y + 14, S.calOff));
  else if (agenda.calendar === 'error' && !agenda.events.length) out.push(msg(y + 14, S.calError));
  else if (!events.length) out.push(msg(y + 14, eventsOnDay(agenda, 'today').length ? S.noMoreToday : S.noEvents));
  else out.push(calRows.svg);
  y += 14 + cRows * ROW_H + 18;
  }

  // tasks
  if (show.tasks) {
  const tRowsOut = taskRows(ctx, { tasks, y: y + 14, bottom: y + 14 + tRows * ROW_H, compact: true, todayYmd: agenda.todayYmd });
  out.push(sectionHeader(MARGIN, y, innerW, S.tasks, tRowsOut.hidden ? fmt(S.more, tRowsOut.hidden) : ''));
  if (agenda.tasksStatus === 'off') out.push(msg(y + 14, S.tasksOff));
  else if (agenda.tasksStatus === 'error') out.push(msg(y + 14, S.tasksError));
  else if (!tasks.length) out.push(msg(y + 14, S.noTasks));
  else out.push(tRowsOut.svg);
  }

  if (noteLine) out.push(`<text x="${MARGIN}" y="${areaBottom + 22}" font-size="18" font-weight="700" fill="${BLACK}">${esc(noteLine)}</text>`);
  return out.join('\n');
}
