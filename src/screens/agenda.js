// "Agenda": what is left today, then tomorrow.

import { BLACK, DARK, WHITE, MARGIN, esc, sectionHeader, fmt, fitSize } from '../common.js';
import { eventsOnDay } from '../data.js';
import { eventRows, messageBlock } from './lists.js';

export function agendaSvg(ctx) {
  const { S, d, agenda, innerW, bottom, nowMs } = ctx;
  const out = [];
  out.push(`<text x="${MARGIN}" y="66" font-size="42" font-weight="700" fill="${BLACK}">${esc(S.days[d.weekday])}</text>`);
  out.push(`<text x="${MARGIN}" y="98" font-size="22" font-weight="400" fill="${DARK}">${d.day} ${esc(S.months[d.month - 1])} ${d.year}</text>`);
  out.push(`<rect x="${MARGIN}" y="114" width="${innerW}" height="4" fill="${BLACK}"/>`);

  if (agenda.calendar === 'off') { out.push(messageBlock(ctx, 170, S.calOff, 'CAL_ICS_URLS')); return out.join('\n'); }
  if (agenda.calendar === 'error' && !agenda.events.length) { out.push(messageBlock(ctx, 170, S.calError)); return out.join('\n'); }

  const todayAll = eventsOnDay({ ...agenda }, 'today');
  const today = eventsOnDay(agenda, 'today', nowMs);
  const tomorrow = eventsOnDay(agenda, 'tomorrow');

  let y = 150;
  // one link failed and another worked: without this the list looks complete
  if (agenda.calendar === 'error') {
    out.push(`<rect x="${MARGIN}" y="124" width="${innerW}" height="26" fill="${BLACK}"/>`);
    out.push(`<text x="${MARGIN + 8}" y="142" font-size="${fitSize(S.calPartial, innerW - 16, 15, true)}" font-weight="700" fill="${WHITE}">${esc(S.calPartial)}</text>`);
    y += 26;
  }
  const head = (label, hidden) => sectionHeader(MARGIN, y, innerW, label, hidden ? fmt(S.more, hidden) : '');

  // Reserve the header, then rows; the "+N more" counter goes into the header after we know it.
  const todayRows = eventRows(ctx, { events: today, y: y + 20, bottom, dayStart: agenda.todayStart });
  out.push(head(S.today, todayRows.hidden));
  if (today.length) out.push(todayRows.svg);
  else out.push(messageBlock(ctx, y + 44, todayAll.length ? S.noMoreToday : S.noEvents));
  y = today.length ? todayRows.y : y + 70;

  if (!todayRows.hidden && bottom - y > 110) {
    y += 26;
    const rows = eventRows(ctx, { events: tomorrow, y: y + 20, bottom, dayStart: agenda.tomorrowStart });
    out.push(sectionHeader(MARGIN, y, innerW, S.tomorrow, rows.hidden ? fmt(S.more, rows.hidden) : ''));
    if (tomorrow.length) out.push(rows.svg);
    else out.push(messageBlock(ctx, y + 44, S.noEvents));
  }
  return out.join('\n');
}
