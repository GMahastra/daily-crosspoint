// Row renderers shared by the agenda, tasks and cheat-sheet screens.

import { BLACK, DARK, LIGHT, MARGIN, esc, wrapLines, ellipsize, clean, fmtHm, fmt, ymd, localParts } from '../common.js';

export function timeLabel(ev, ctx, dayStart) {
  // still running from the day before: show when it ends
  if (!ev.allDay && ev.start < dayStart && ev.end < dayStart + 24 * 3600000) {
    return { main: `${ctx.S.until} ${fmtHm(new Date(ev.end), ctx.tz)}`, sub: '', small: true };
  }
  if (ev.allDay || ev.start < dayStart) return { main: ctx.S.allDay, sub: '', small: true };
  return { main: fmtHm(new Date(ev.start), ctx.tz), sub: ev.end > ev.start ? fmtHm(new Date(ev.end), ctx.tz) : '', small: false };
}

/**
 * Draws as many event rows as fit between y and bottom.
 * @returns {{svg:string, y:number, shown:number, hidden:number}}
 */
export function eventRows(ctx, { events, y, bottom, compact = false, dayStart }) {
  const { S, innerW } = ctx;
  const out = [];
  const timeW = compact ? 78 : 92;
  const tx = MARGIN + timeW;
  const titleW = innerW - timeW;
  let shown = 0;
  let cy = y;
  for (const ev of events) {
    const title = clean(ev.title) || '(no title)';
    const loc = compact ? '' : clean(ev.location);
    const tl = timeLabel(ev, ctx, dayStart);
    let rowH, lines;
    if (compact) {
      lines = [ellipsize(title, 19, titleW, true)];
      rowH = 38;
    } else {
      lines = wrapLines(title, 22, titleW, 2, true);
      rowH = Math.max(54, 8 + lines.length * 26 + (loc ? 20 : 0) + 10);
    }
    if (cy + rowH > bottom) break;
    if (compact) {
      out.push(`<text x="${MARGIN}" y="${cy + 24}" font-size="${tl.small ? 13 : 19}" font-weight="700" fill="${BLACK}">${esc(tl.main)}</text>`);
      out.push(`<text x="${tx}" y="${cy + 24}" font-size="19" font-weight="700" fill="${BLACK}">${esc(lines[0])}</text>`);
    } else {
      out.push(`<text x="${MARGIN}" y="${cy + 26}" font-size="${tl.small ? 15 : 24}" font-weight="700" fill="${BLACK}">${esc(tl.main)}</text>`);
      if (tl.sub) out.push(`<text x="${MARGIN}" y="${cy + 44}" font-size="13" font-weight="400" fill="${DARK}">${esc(tl.sub)}</text>`);
      lines.forEach((l, i) => out.push(`<text x="${tx}" y="${cy + 26 + i * 26}" font-size="22" font-weight="700" fill="${BLACK}">${esc(l)}</text>`));
      if (loc) out.push(`<text x="${tx}" y="${cy + 26 + (lines.length - 1) * 26 + 20}" font-size="14" font-weight="400" fill="${DARK}">${esc(ellipsize(loc, 14, titleW, false))}</text>`);
    }
    out.push(`<rect x="${MARGIN}" y="${cy + rowH - 2}" width="${innerW}" height="1" fill="${LIGHT}"/>`);
    cy += rowH;
    shown++;
  }
  return { svg: out.join('\n'), y: cy, shown, hidden: events.length - shown };
}

export function dueLabel(S, due, todayYmd) {
  if (!due) return { text: '', strong: false };
  if (due === todayYmd) return { text: S.dueToday, strong: true };
  const a = due.split('-').map(Number), b = todayYmd.split('-').map(Number);
  const diff = Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
  if (diff < 0) return { text: fmt(S.overdue, -diff), strong: true };
  if (diff === 1) return { text: S.dueTomorrow, strong: false };
  return { text: `${a[2]} ${S.monthsShort[a[1] - 1]}`, strong: false };
}

export function taskRows(ctx, { tasks, y, bottom, compact = false, todayYmd }) {
  const { S, innerW } = ctx;
  const out = [];
  const box = compact ? 16 : 20;
  const dueW = compact ? 84 : 104;
  const tx = MARGIN + box + 14;
  const titleW = innerW - (tx - MARGIN) - dueW;
  let shown = 0;
  let cy = y;
  for (const t of tasks) {
    const title = clean(t.title) || '(no title)';
    const due = dueLabel(S, t.due, todayYmd);
    let rowH, lines;
    if (compact) {
      lines = [ellipsize(title, 19, titleW, true)];
      rowH = 38;
    } else {
      lines = wrapLines(title, 22, titleW, 2, true);
      rowH = Math.max(50, 8 + lines.length * 26 + 10);
    }
    if (cy + rowH > bottom) break;
    const base = compact ? 24 : 26;
    out.push(`<rect x="${MARGIN + 1.5}" y="${cy + base - box + 1.5}" width="${box - 3}" height="${box - 3}" fill="none" stroke="${BLACK}" stroke-width="3"/>`);
    lines.forEach((l, i) => out.push(`<text x="${tx}" y="${cy + base + i * 26}" font-size="${compact ? 19 : 22}" font-weight="700" fill="${BLACK}">${esc(l)}</text>`));
    if (due.text) out.push(`<text x="${MARGIN + innerW}" y="${cy + base}" font-size="${compact ? 13 : 15}" font-weight="700" text-anchor="end" fill="${due.strong ? BLACK : DARK}">${esc(due.text)}</text>`);
    out.push(`<rect x="${MARGIN}" y="${cy + rowH - 2}" width="${innerW}" height="1" fill="${LIGHT}"/>`);
    cy += rowH;
    shown++;
  }
  return { svg: out.join('\n'), y: cy, shown, hidden: tasks.length - shown };
}

export function messageBlock(ctx, y, title, hint = '') {
  const out = [`<text x="${MARGIN}" y="${y}" font-size="22" font-weight="700" fill="${DARK}">${esc(title)}</text>`];
  if (hint) out.push(`<text x="${MARGIN}" y="${y + 24}" font-size="15" font-weight="400" fill="${DARK}">${esc(hint)}</text>`);
  return out.join('\n');
}

export { ymd, localParts };
