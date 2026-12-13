// Admin page script (runs in the browser; served by the Worker as /admin/app.js).
// Converts a picture to the panel's 4 gray levels right here, then uploads the small 2-bit result.
import { coverResample, toneMap, ditherToIndices, packIndices, unpackIndices, placeFit, shadowLift } from '/admin/core.js';

const $ = (id) => document.getElementById(id);
const LEVELS = [0, 85, 170, 255];
const HEADERS = { 'X-Admin': '1' };
let cfg = null;   // { devices: {x3:[w,h], ...}, blobSize, items: [...] }
let src = null;   // { gray, w, h, file }
let timer = 0;

const say = (msg, bad = false) => { const s = $('status'); s.textContent = bad ? `Error: ${msg}` : msg; s.className = bad ? 'status bad' : 'status good'; };

function slugify(name) {
  const base = name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return (base || 'wallpaper').slice(0, 40);
}

// Rough look of the real panel: black is charcoal, white is light gray, and neighbouring pixels bleed into each other.
// (Estimated from a photo of an X3; it is a guide, not a measurement.)
const PANEL = [26, 88, 156, 214];
const simOn = () => $('sim').checked;

function draw(canvas, idx, w, h, sim = simOn()) {
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  let vals = Float32Array.from(idx, (q) => (sim ? PANEL[q] : LEVELS[q]));
  if (sim) {
    const out = new Float32Array(vals.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x, c = vals[i];
        const l = x > 0 ? vals[i - 1] : c, r = x < w - 1 ? vals[i + 1] : c;
        const u = y > 0 ? vals[i - w] : c, d = y < h - 1 ? vals[i + w] : c;
        out[i] = c * 0.52 + (l + r + u + d) * 0.12;
      }
    }
    vals = out;
  }
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function options() {
  return {
    autoLevels: $('auto').checked,
    gamma: Number($('gamma').value),
    contrast: Number($('contrast').value),
    dither: $('dither').value,
    focus: [Number($('fx').value) / 100, Number($('fy').value) / 100],
    shadows: Number($('shadows').value),
    fit: $('fit').value === 'fit',
    bg: Number($('bg').value),
  };
}

function convert(device) {
  const [tw, th] = cfg.devices[device];
  const o = options();
  if (o.fit) {
    // whole picture, nothing cropped, on a white or black page
    const scale = Math.min(tw / src.w, th / src.h);
    const fw = Math.max(1, Math.min(tw, Math.round(src.w * scale))), fh = Math.max(1, Math.min(th, Math.round(src.h * scale)));
    const small = coverResample(src.gray, src.w, src.h, fw, fh, [0.5, 0.5]);
    toneMap(small, o);
    shadowLift(small, o.shadows);
    return ditherToIndices(placeFit(small, fw, fh, tw, th, o.bg, o.focus), tw, th, o.dither);
  }
  const vals = coverResample(src.gray, src.w, src.h, tw, th, o.focus);
  toneMap(vals, o);
  shadowLift(vals, o.shadows);
  return ditherToIndices(vals, tw, th, o.dither);
}

function refresh() {
  if (!src) return;
  for (const device of Object.keys(cfg.devices)) {
    const [w, h] = cfg.devices[device];
    draw($(`prev-${device}`), convert(device), w, h);
  }
}
const refreshSoon = () => { clearTimeout(timer); timer = setTimeout(refresh, 120); };

async function pickFile(file) {
  if (!file) return;
  say('Reading the picture...');
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (77 * px[p] + 150 * px[p + 1] + 29 * px[p + 2]) >> 8;
    const srcW = bmp.width, srcH = bmp.height;
    bmp.close();
    src = { gray, w, h, file };
    $('name').value = slugify(file.name);
    $('editor').hidden = false;
    refresh();
    say(`${file.name}: ${srcW}x${srcH}. Adjust, then upload.`);
  } catch (err) {
    src = null;
    $('editor').hidden = true;
    say('Could not read this picture. Use a JPG or PNG.', true);
  }
}

async function upload() {
  if (!src) return;
  const name = $('name').value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(name)) return say('Name: 1-40 letters, digits, - or _ (start with a letter or digit).', true);
  if (cfg.items.some((e) => e.name === name) && !confirm(`"${name}" already exists. Replace it?`)) return;
  $('upload').disabled = true;
  say('Converting and uploading...');
  try {
    const parts = Object.keys(cfg.devices).map((d) => { const [w, h] = cfg.devices[d]; return packIndices(convert(d), w, h); });
    const blob = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let off = 0;
    for (const p of parts) { blob.set(p, off); off += p.length; }
    if (blob.length !== cfg.blobSize) throw new Error('Size mismatch');
    const res = await fetch(`/admin/api/wallpaper/${name}`, { method: 'PUT', headers: { ...HEADERS, 'Content-Type': 'application/octet-stream' }, body: blob });
    if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
    say(`Uploaded "${name}". It shows on the reader after its next refresh.`);
    await loadList();
  } catch (err) {
    say(`Upload failed: ${err.message}`, true);
  } finally {
    $('upload').disabled = false;
  }
}

async function remove(name) {
  if (!confirm(`Delete "${name}"?`)) return;
  const res = await fetch(`/admin/api/wallpaper/${name}`, { method: 'DELETE', headers: HEADERS });
  if (!res.ok) return say(`Delete failed: ${(await res.text()) || res.status}`, true);
  say(`Deleted "${name}".`);
  await loadList();
}

async function loadList() {
  const res = await fetch('/admin/api/list');
  if (res.status === 401) { location.reload(); return; }
  cfg = await res.json();
  const grid = $('grid');
  grid.textContent = '';
  $('count').textContent = cfg.items.length ? `(${cfg.items.length} uploaded)` : '(none uploaded yet)';
  if (!cfg.items.length) grid.append(el('li', { className: 'empty', textContent: 'No uploaded pictures yet. Add one above.' }));
  const first = Object.keys(cfg.devices)[0];
  const [w, h] = cfg.devices[first];
  const firstBytes = Math.ceil(w / 4) * h;
  for (const item of cfg.items) {
    const canvas = el('canvas', {});
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Preview of ${item.name}`);
    const del = el('button', { type: 'button', className: 'danger', textContent: 'Delete' });
    del.setAttribute('aria-label', `Delete ${item.name}`);
    del.onclick = () => remove(item.name);
    grid.append(el('li', {}, [canvas, el('div', { className: 'row' }, [el('span', { className: 'nm', textContent: item.name }), del])]));
    fetch(`/admin/api/data/${item.name}`).then((r) => r.arrayBuffer()).then((buf) => {
      draw(canvas, unpackIndices(new Uint8Array(buf, 0, firstBytes), w, h), w, h);
    }).catch(() => { canvas.replaceWith(document.createTextNode('(could not load)')); });
  }
  if (meta) fillPin(currentPin());
}

const OUT = { gamma: (v) => Number(v).toFixed(2), contrast: (v) => Number(v).toFixed(2), shadows: (v) => Number(v).toFixed(1), fx: (v) => `${v}%`, fy: (v) => `${v}%` };
function bindOutputs() {
  for (const [id, fmt] of Object.entries(OUT)) {
    const input = $(id), out = $(`${id}-out`);
    const show = () => { out.textContent = fmt(input.value); };
    input.addEventListener('input', show);
    show();
  }
}

function wire() {
  bindOutputs();
  $('file').onchange = (e) => pickFile(e.target.files[0]);
  for (const id of ['auto', 'gamma', 'contrast', 'shadows', 'dither', 'fx', 'fy', 'fit', 'bg']) $(id).oninput = refreshSoon;
  $('sim').checked = localStorage.getItem('eink-sim') !== '0';
  $('sim').onchange = () => { localStorage.setItem('eink-sim', $('sim').checked ? '1' : '0'); refresh(); if (cfg) loadList(); };
  $('fit').addEventListener('input', () => { $('bgbox').hidden = $('fit').value !== 'fit'; });
  $('upload').onclick = upload;
  const drop = $('drop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); pickFile(e.dataTransfer.files[0]); };
}

// ---------------------------------------------------------------- screens settings

const DAY_OPTIONS = [['', 'Every day'], ['weekdays', 'Weekdays'], ['weekend', 'Weekend'], ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];
const SECTION_LABELS = { weather: 'Weather', calendar: 'Calendar', tasks: 'Tasks', notes: 'Your notes' };
const SCREEN_LABELS = { cheat: 'Cheat sheet', daily: 'Daily page', agenda: 'Agenda', tasks: 'Tasks', wallpaper: 'Wallpaper' };
let meta = null; // { screens, sections, defaults }

const sstatus = (msg, bad = false) => { const s = $('sstatus'); s.textContent = bad ? `Error: ${msg}` : msg; s.className = bad ? 'status bad' : 'status good'; };
const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const opt = (value, label) => el('option', { value, textContent: label });

function parseRules(text) {
  const rules = [];
  for (const piece of String(text || '').split(',')) {
    const m = /^\s*(?:([a-z+]+)@)?\s*(\d{1,2})\s*-\s*(\d{1,2})\s*:\s*([a-z]+)\s*$/i.exec(piece);
    if (m) rules.push({ days: (m[1] || '').toLowerCase(), from: +m[2], to: +m[3], screen: m[4].toLowerCase() });
  }
  return rules;
}

function renumberRules() {
  const rows = [...$('rules').children];
  rows.forEach((row, i) => {
    row._legend.textContent = `Rule ${i + 1}`;
    row._up.setAttribute('aria-label', `Move rule ${i + 1} up`);
    row._down.setAttribute('aria-label', `Move rule ${i + 1} down`);
    row._del.setAttribute('aria-label', `Remove rule ${i + 1}`);
    row._up.disabled = i === 0;
    row._down.disabled = i === rows.length - 1;
  });
  planSoon();
}

// ---- summary table: the Worker works it out, so it cannot disagree with the reader
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let planTimer = 0, planAsked = 0;
const planSoon = () => { clearTimeout(planTimer); planTimer = setTimeout(showPlan, 250); };

// "Mon-Fri" for a run of days, "Mon, Wed" otherwise
function dayLabel(days) {
  if (days.length === 7) return 'Every day';
  const pos = days.map((d) => (d + 6) % 7);
  const run = days.length > 2 && pos.every((p, i) => !i || p === pos[i - 1] + 1);
  return run ? `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days[days.length - 1]]}` : days.map((d) => DAY_NAMES[d]).join(', ');
}

async function showPlan() {
  const asked = ++planAsked;
  const res = await fetch(`/admin/api/plan?schedule=${encodeURIComponent(collectSettings().schedule)}`);
  if (asked !== planAsked) return; // a newer answer is on its way
  if (!res.ok) { $('plan-note').textContent = 'The summary could not be loaded.'; return; }
  const plan = await res.json();
  const mode = $('mode').value;
  const auto = mode === 'auto';
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  $('plan-mode').textContent = auto ? 'Auto, so the schedule decides.' : `always the ${SCREEN_LABELS[mode] || mode}. The schedule is not used.`;
  $('plan-now').textContent = `Right now: ${SCREEN_LABELS[auto ? plan.now.screen : mode] || mode}.`;
  const head = el('tr', {}, [el('th', { scope: 'col', textContent: 'Time' }), ...plan.groups.map((g) => el('th', { scope: 'col', textContent: dayLabel(g.days) }))]);
  const rows = plan.rows.map((row) => el('tr', {}, [
    el('th', { scope: 'row', textContent: `${hh(row.from)} to ${hh(row.to)}` }),
    ...row.cells.map((cell, i) => {
      const td = el('td', {}, [SCREEN_LABELS[cell.screen] || cell.screen, el('span', { textContent: cell.rule ? `rule ${cell.rule}` : 'no rule' })]);
      if (auto && plan.groups[i].days.includes(plan.now.weekday) && plan.now.hour >= row.from && plan.now.hour < row.to) { td.className = 'now'; td.setAttribute('aria-current', 'time'); }
      return td;
    }),
  ]));
  $('plan').className = auto ? 'plan' : 'plan off';
  $('plan').replaceChildren(el('caption', { textContent: `Schedule by hour (${plan.tz})` }), el('thead', {}, [head]), el('tbody', {}, rows));
  $('plan-note').textContent = plan.unused.length
    ? `Never used: rule ${plan.unused.join(', ')}. The rules above it already cover its hours, or it has no hours. Move it up if it should win.`
    : '';
}

let ruleId = 0;
function addRule(rule) {
  const n = ++ruleId;
  const field = (label, input) => { input.id = `r${n}-${label.replace(/\W/g, '')}`; return el('div', {}, [el('label', { htmlFor: input.id, textContent: label }), input]); };
  const days = el('select');
  const known = DAY_OPTIONS.map((d) => d[0]);
  for (const [v, l] of DAY_OPTIONS) days.append(opt(v, l));
  if (!known.includes(rule.days)) days.append(opt(rule.days, rule.days));
  days.value = rule.days;
  const from = el('input', { type: 'number', min: 0, max: 24, value: rule.from });
  const to = el('input', { type: 'number', min: 0, max: 24, value: rule.to });
  const screen = el('select');
  for (const s of meta.screens) screen.append(opt(s, SCREEN_LABELS[s] || s));
  screen.value = rule.screen;
  const legend = el('legend', {});
  const up = el('button', { type: 'button', className: 'secondary', textContent: 'Move up' });
  const down = el('button', { type: 'button', className: 'secondary', textContent: 'Move down' });
  const del = el('button', { type: 'button', className: 'danger', textContent: 'Remove' });
  const row = el('fieldset', { className: 'box rule' }, [
    legend,
    el('div', { className: 'grid2' }, [field('Days', days), field('From hour', from), field('Until hour', to), field('Show', screen)]),
    el('div', { className: 'actions' }, [up, down, del]),
  ]);
  Object.assign(row, { _legend: legend, _up: up, _down: down, _del: del });
  up.onclick = () => { if (row.previousElementSibling) { row.parentNode.insertBefore(row, row.previousElementSibling); renumberRules(); (up.disabled ? down : up).focus(); } };
  down.onclick = () => { if (row.nextElementSibling) { row.parentNode.insertBefore(row.nextElementSibling, row); renumberRules(); (down.disabled ? up : down).focus(); } };
  del.onclick = () => { const next = row.nextElementSibling || row.previousElementSibling; row.remove(); renumberRules(); (next ? next._del : $('addrule')).focus(); };
  row._get = () => `${days.value ? days.value + '@' : ''}${Math.max(0, Math.min(24, Math.round(+from.value || 0)))}-${Math.max(0, Math.min(24, Math.round(+to.value || 0)))}:${screen.value}`;
  $('rules').append(row);
  renumberRules();
}

function fillSettings(settings) {
  const d = meta.defaults;
  const pick = (k) => (settings[k] !== undefined ? settings[k] : d[k]);
  $('mode').textContent = '';
  $('mode').append(opt('auto', 'Auto (follow the schedule)'));
  for (const s of meta.screens) $('mode').append(opt(s, `Always the ${SCREEN_LABELS[s] || s}`));
  $('mode').value = settings.mode || 'auto';
  $('rules').textContent = '';
  parseRules(pick('schedule')).forEach(addRule);
  $('sections').textContent = '';
  for (const [screen, flags] of Object.entries(meta.sections)) {
    const checks = el('div', { className: 'checks' });
    for (const f of flags) {
      const on = !(settings.sections && settings.sections[screen] && settings.sections[screen][f] === false);
      const cb = el('input', { type: 'checkbox', checked: on, id: `sec-${screen}-${f}` });
      cb.dataset.screen = screen; cb.dataset.flag = f;
      checks.append(el('label', { className: 'check', htmlFor: cb.id }, [cb, document.createTextNode(SECTION_LABELS[f] || f)]));
    }
    $('sections').append(el('fieldset', { className: 'box' }, [el('legend', { textContent: `${SCREEN_LABELS[screen]} shows` }), checks]));
  }
  $('notes').value = String(pick('notes')).split(/[|\n]/).map((x) => x.trim()).filter(Boolean).join('\n');
  $('readlists').value = String(pick('readLists')).trim();
  $('rotate').value = pick('rotate') || 'day';
  fillPin(pick('pin') || '');
  planSoon();
}

const currentPin = () => $('pin').value;
function fillPin(want) {
  const pin = $('pin');
  pin.textContent = '';
  pin.append(opt('', 'None (rotate through all)'));
  for (const item of (cfg && cfg.items) || []) pin.append(opt(item.name, item.name));
  if (want && ![...pin.options].some((o) => o.value === want)) pin.append(opt(want, `${want} (built in)`));
  pin.value = want;
}

function collectSettings() {
  const sections = {};
  for (const cb of document.querySelectorAll('#sections input[type=checkbox]')) {
    (sections[cb.dataset.screen] ||= {})[cb.dataset.flag] = cb.checked;
  }
  return {
    mode: $('mode').value,
    schedule: [...$('rules').children].map((r) => r._get()).join(','),
    sections,
    notes: $('notes').value,
    readLists: $('readlists').value,
    rotate: $('rotate').value,
    pin: $('pin').value,
  };
}

async function loadSettings() {
  const res = await fetch('/admin/api/settings');
  if (res.status === 401) { location.reload(); return; }
  const j = await res.json();
  meta = j;
  fillSettings(j.settings);
}

async function saveSettings(body, doneMsg) {
  const res = await fetch('/admin/api/settings', { method: 'PUT', headers: { ...HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) return sstatus(`Not saved: ${(await res.text()) || res.status}`, true);
  fillSettings((await res.json()).settings);
  sstatus(doneMsg);
}

function wireSettings() {
  $('rules').addEventListener('input', planSoon);
  $('rules').addEventListener('change', planSoon);
  $('mode').addEventListener('change', planSoon);
  $('addrule').onclick = () => addRule({ days: '', from: 9, to: 17, screen: meta.screens[0] });
  $('save').onclick = () => saveSettings(collectSettings(), 'Saved. The reader picks it up at its next refresh (within about 5 minutes).');
  $('reset').onclick = () => { if (confirm('Go back to the defaults from wrangler.toml?')) saveSettings({}, 'Back to defaults.'); };
}

// ---- Send to reader
const bstatus = (msg, bad = false) => { const s = $('bstatus'); s.textContent = bad ? `Error: ${msg}` : msg; s.className = bad ? 'status bad' : 'status good'; };
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function showBooks(items) {
  const list = $('books');
  list.textContent = '';
  $('bcount').textContent = items.length ? `(${items.length})` : '';
  if (!items.length) list.append(el('li', { className: 'empty', textContent: 'Nothing waiting.' }));
  for (const b of items) {
    const del = el('button', { type: 'button', className: 'danger', textContent: 'Delete' });
    del.setAttribute('aria-label', `Delete ${b.title}`);
    del.onclick = () => removeBook(b);
    const state = b.sent ? 'fetched by the reader' : 'waiting';
    list.append(el('li', {}, [
      el('span', { className: 'nm' }, [document.createTextNode(b.title), el('span', { className: 'meta', textContent: `${sizeText(b.size)}, ${state}, deleted in ${b.daysLeft} ${b.daysLeft === 1 ? 'day' : 'days'}` })]),
      del,
    ]));
  }
}

async function loadBooks() {
  const res = await fetch('/admin/api/inbox');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  showBooks((await res.json()).items);
}

async function sendBook() {
  const file = $('book').files[0];
  if (!file) { bstatus('Choose an EPUB file first.', true); return; }
  if (!/\.epub$/i.test(file.name)) { bstatus('Only .epub files for now.', true); return; }
  $('sendbook').disabled = true;
  bstatus(`Uploading ${file.name} (${sizeText(file.size)})...`);
  try {
    const res = await fetch('/admin/api/inbox/upload', { method: 'PUT', headers: { ...HEADERS, 'X-Filename': encodeURIComponent(file.name), 'Content-Type': 'application/epub+zip' }, body: file });
    if (res.status === 401) { location.reload(); return; }
    if (!res.ok) throw new Error(await res.text());
    showBooks((await res.json()).items);
    $('book').value = '';
    bstatus(`Uploaded ${file.name}. Open Send to reader on the reader and press Fetch.`);
  } catch (err) {
    bstatus(err.message, true);
  } finally {
    $('sendbook').disabled = false;
  }
}

async function removeBook(b) {
  if (!confirm(`Delete "${b.title}" from the server?`)) return;
  const res = await fetch(`/admin/api/inbox/${b.id}`, { method: 'DELETE', headers: HEADERS });
  if (!res.ok) { bstatus(await res.text(), true); return; }
  showBooks((await res.json()).items);
  bstatus(`Deleted ${b.title}.`);
}
$('sendbook').onclick = sendBook;

// ---- Last update (what the reader fetched most recently)
async function loadLast() {
  const res = await fetch('/admin/api/status');
  if (res.status === 401) { location.reload(); return; }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const s = await res.json();
  const list = $('laststatus');
  list.textContent = '';
  $('lastwhen').textContent = s.found ? `(${s.headline.replace(/^Updated /, '')})` : '';
  for (const line of s.lines) list.append(el('li', {}, [document.createTextNode(line)]));
  $('laststate').textContent = `Checked ${new Date().toLocaleTimeString()}`;
}
$('lastrefresh').onclick = () => loadLast().catch((err) => { $('laststate').textContent = `Error: ${err.message}`; });

// ---- Calendar sync check
$('calcheck').onclick = async () => {
  const button = $('calcheck');
  const say2 = (msg, bad = false) => { $('calstate').textContent = msg; $('calstate').className = bad ? 'status bad' : 'status good'; };
  button.disabled = true;
  say2('Checking...');
  $('calresult').textContent = '';
  try {
    const res = await fetch('/admin/api/calendar');
    if (res.status === 401) { location.reload(); return; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    for (const link of d.links) {
      const rows = link.events.map((e) => el('li', {}, [el('span', { className: 'nm', textContent: e.title }), el('span', { className: 'meta', textContent: e.when })]));
      const note = link.ok
        ? (link.total ? `OK: ${link.total} event${link.total === 1 ? '' : 's'} from today to ${d.days} days ahead.` : `OK, but no events from today to ${d.days} days ahead.`)
        : link.problem;
      $('calresult').append(
        el('h4', { textContent: `Link ${link.n}: ${link.host}` }),
        el('p', { className: link.ok ? 'help' : 'status bad', textContent: note }),
        el('ul', { className: 'books' }, rows),
      );
    }
    if (!d.links.length) say2('No calendar links are set (secret CAL_ICS_URLS).', true);
    else say2(`Checked ${d.checkedAt}. ${d.links.length} link${d.links.length === 1 ? '' : 's'} found. An event you just added can take a few hours to appear in a published calendar.`);
  } catch (err) {
    say2(`Error: ${err.message}`, true);
  }
  button.disabled = false;
};

// ---- Busy sign
let busyOptions = { icons: [] };
const busySay = (msg, bad = false) => { const s = $('busyst'); s.textContent = bad ? `Error: ${msg}` : msg; s.className = bad ? 'status bad' : 'status good'; };
const select = (label, cls, options, value) => {
  const sel = el('select', { className: cls }, options.map(([v, text]) => el('option', { value: String(v), textContent: text })));
  sel.value = String(value);
  return el('label', {}, [document.createTextNode(label), sel]);
};

function messageRow(m) {
  const box = el('fieldset', { className: 'box rule msg' });
  box.dataset.id = m.id || '';
  const remove = el('button', { type: 'button', className: 'danger', textContent: 'Remove' });
  remove.onclick = () => { box.remove(); numberRows(); };
  box.append(
    el('legend', {}),
    el('label', {}, [document.createTextNode('Heading (14 characters)'), el('input', { type: 'text', className: 'b-label', maxLength: 14, value: m.label })]),
    el('label', {}, [document.createTextNode('Line (40 characters)'), el('input', { type: 'text', className: 'b-note', maxLength: 40, value: m.note })]),
    select('Icon', 'b-icon', busyOptions.icons.map((i) => [i, i]), m.icon),
    el('div', { className: 'actions' }, [remove]),
  );
  return box;
}

function numberRows() {
  const rows = [...$('busylist').children];
  rows.forEach((r, i) => { r.querySelector('legend').textContent = `Message ${i + 1}`; });
  $('addmsg').disabled = rows.length >= 8;
}

function showBusy(d) {
  busyOptions = d;
  $('deskmode').checked = d.config.deskMode;
  $('busynow').textContent = d.now ? `On now: ${d.now.label}. ${d.now.back || 'No end time'} (${d.now.set}).` : 'No sign is on.';
  $('clearbusy').hidden = !d.now;
  $('busylist').textContent = '';
  for (const m of d.config.messages) $('busylist').append(messageRow(m));
  numberRows();
}

async function busyCall(method, path = '', body) {
  const res = await fetch(`/admin/api/busy${path}`, { method, headers: method === 'GET' ? {} : HEADERS, body });
  if (res.status === 401) { location.reload(); throw new Error('Logged out'); }
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
const loadBusy = async () => showBusy(await busyCall('GET'));
$('addmsg').onclick = () => { $('busylist').append(messageRow({ label: '', note: '', icon: 'coffee' })); numberRows(); };
$('savebusy').onclick = async () => {
  const messages = [...$('busylist').children].map((r) => ({
    id: r.dataset.id, label: r.querySelector('.b-label').value, note: r.querySelector('.b-note').value,
    icon: r.querySelector('.b-icon').value,
  }));
  try { showBusy(await busyCall('PUT', '', JSON.stringify({ deskMode: $('deskmode').checked, messages }))); busySay('Saved.'); } catch (err) { busySay(err.message, true); }
};
$('clearbusy').onclick = async () => {
  try { showBusy(await busyCall('DELETE', '/state')); busySay('The sign is off.'); } catch (err) { busySay(err.message, true); }
};

wire();
wireSettings();
loadList()
  .then(loadSettings)
  .then(loadBooks)
  .then(loadLast)
  .then(loadBusy)
  .catch((err) => say(`Could not load: ${err.message}`, true));
