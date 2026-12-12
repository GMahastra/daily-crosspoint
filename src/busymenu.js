// "I'm busy" menu on the reader (Home > Plugins > I'm busy): pick a message, then how long.
//
//   GET /busy/lists           I'm free, one list per message, Desk mode
//   GET /busy/list?list=<id>  free: one entry; a message: the times; desk: On and Off
//   GET /busy/file?id=<id>    SETS the choice and answers with a tiny EPUB (the reader's plugin system can only
//                             download, so its "Fetch" button is the "apply" button)

import { MINUTES, durationText, loadBusyConfig, saveBusyConfig, loadBusyState, setBusy, clearBusy } from './busy.js';
import { textEpub } from './day.js';
import { fmtHm } from './common.js';

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

const item = (id, title, author, description) => ({ id, title, author, description });

const APPLY = 'Press Fetch, then the power button: the reader turns Wi-Fi on by itself.';

async function entries(env, list, { tz, now }) {
  const [cfg, state] = await Promise.all([loadBusyConfig(env), loadBusyState(env, now)]);
  const current = state ? `Now: ${state.label}${state.until ? ` until ${fmtHm(new Date(state.until), tz)}` : ''}` : 'No sign is on';
  if (list === 'free') return [item('free', "I'm free", current, `Turns the busy sign off. ${APPLY}`)];
  if (list === 'desk') {
    const is = `Desk mode is ${cfg.deskMode ? 'ON' : 'OFF'}`;
    return [
      item('desk:on', 'On', is, `The sleep screen shows only your busy sign or "Available". ${APPLY}`),
      item('desk:off', 'Off', is, `Turns off desk mode and any busy sign, so your schedule comes back. ${APPLY}`),
    ];
  }
  const m = cfg.messages.find((x) => x.id === list);
  return m ? MINUTES.map((n) => item(`${m.id}:${n}`,
    n ? durationText(n) : 'Until I turn it off',
    n ? `Back around ${fmtHm(new Date(now.getTime() + n * 60000), tz)}` : 'No end time',
    `${m.label}: ${m.note} ${APPLY}`)) : null;
}

/** Applies a choice. Returns [title, line] for the book, or null if the choice does not exist. */
async function apply(env, id, { tz, now }) {
  if (id === 'free') {
    await clearBusy(env);
    return ["You're free", 'The busy sign is off.'];
  }
  if (id === 'desk:on' || id === 'desk:off') {
    const on = id === 'desk:on';
    await saveBusyConfig(env, { ...(await loadBusyConfig(env)), deskMode: on });
    if (!on) await clearBusy(env); // "off" means the normal schedule is back, not a left-over sign
    return on ? ['Desk mode is on', 'Only your sign or "Available" is shown.'] : ['Desk mode is off', 'Your schedule is back.'];
  }
  const [messageId, minutes] = id.split(':');
  const m = (await loadBusyConfig(env)).messages.find((x) => x.id === messageId);
  if (!m || !minutes || !MINUTES.includes(Number(minutes))) return null;
  const state = await setBusy(env, m, Number(minutes), now);
  return [m.label, state.until ? `Until about ${fmtHm(new Date(state.until), tz)}.` : 'Until you turn it off.'];
}

export async function handleBusy(request, env, url, { now = new Date() } = {}) {
  const tz = env.DEFAULT_TZ || 'Asia/Jakarta';
  const route = url.pathname.replace(/\/+$/, '');
  try {
    if (route === '/busy/lists') {
      const { messages } = await loadBusyConfig(env);
      return json({ lists: [{ id: 'free', title: "I'm free" }, ...messages.map((m) => ({ id: m.id, title: m.label })), { id: 'desk', title: 'Desk mode' }] });
    }
    if (route === '/busy/list') {
      const items = await entries(env, url.searchParams.get('list') || 'free', { tz, now });
      return items ? json({ items }) : json({ items: [], error: 'Unknown list' }, 404);
    }
    if (route === '/busy/file') {
      if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405); // a HEAD must not change the status
      if (!env.WP_STORE) return json({ error: 'Storage is not configured' }, 500);
      const done = await apply(env, url.searchParams.get('id') || '', { tz, now });
      if (!done) return json({ error: 'That choice no longer exists. Reopen the list.' }, 404);
      return textEpub(done[0], [done[1], 'Press the power button: the reader turns Wi-Fi on by itself and updates the sign.'], now);
    }
  } catch (err) {
    console.error('busy menu failed:', err && err.stack ? err.stack : err);
    return json({ error: 'Could not do that right now' }, 502);
  }
  return json({ error: 'Not found' }, 404);
}
