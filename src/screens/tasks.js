// "Tasks": open Google Tasks, overdue first.

import { BLACK, DARK, MARGIN, esc, fmt } from '../common.js';
import { taskRows, messageBlock } from './lists.js';

export function tasksSvg(ctx) {
  const { S, d, agenda, innerW, bottom } = ctx;
  const out = [];
  out.push(`<text x="${MARGIN}" y="66" font-size="42" font-weight="700" fill="${BLACK}">${esc(S.tasks.charAt(0) + S.tasks.slice(1).toLowerCase())}</text>`);
  out.push(`<text x="${MARGIN}" y="98" font-size="22" font-weight="400" fill="${DARK}">${esc(S.days[d.weekday])}, ${d.day} ${esc(S.monthsShort[d.month - 1])}</text>`);
  if (agenda.tasksStatus === 'ok') {
    out.push(`<text x="${MARGIN + innerW}" y="98" font-size="22" font-weight="700" text-anchor="end" fill="${DARK}">${esc(fmt(S.open, agenda.tasks.length))}</text>`);
  }
  out.push(`<rect x="${MARGIN}" y="114" width="${innerW}" height="4" fill="${BLACK}"/>`);

  if (agenda.tasksStatus === 'off') { out.push(messageBlock(ctx, 170, S.tasksOff, 'GOOGLE_REFRESH_TOKEN')); return out.join('\n'); }
  if (agenda.tasksStatus === 'error') { out.push(messageBlock(ctx, 170, S.tasksError)); return out.join('\n'); }
  if (!agenda.tasks.length) { out.push(messageBlock(ctx, 170, S.noTasks)); return out.join('\n'); }

  const reserve = 30;
  const rows = taskRows(ctx, { tasks: agenda.tasks, y: 134, bottom: bottom - reserve, todayYmd: agenda.todayYmd });
  out.push(rows.svg);
  if (rows.hidden) {
    out.push(`<text x="${MARGIN + innerW}" y="${rows.y + 22}" font-size="15" font-weight="700" text-anchor="end" fill="${DARK}">${esc(fmt(S.more, rows.hidden))}</text>`);
  }
  return out.join('\n');
}
