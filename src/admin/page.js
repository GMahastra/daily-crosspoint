// HTML for the admin pages. The script lives in app.browser.js (served at /admin/app.js).
// Built to WCAG 2.2 AA: text contrast 4.5:1, control outlines 3:1, visible focus, labelled controls,
// one h1 with h2/h3/h4 below it, landmarks, a skip link, live status messages, 44 px targets,
// reflow down to 320 px, light and dark colours, and forced-colors support.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const STYLE = `
:root{color-scheme:light dark;--bg:#f4f4f1;--surface:#ffffff;--soft:#eceae5;--text:#171717;--muted:#555555;--line:#d4d2cc;--border:#767676;
--accent:#171717;--accent-fg:#ffffff;--danger:#b3001b;--focus:#0a4fc4;--ok:#0b6b2e}
@media (prefers-color-scheme:dark){:root{--bg:#111111;--surface:#1c1c1c;--soft:#262626;--text:#f2f2f2;--muted:#b8b8b8;--line:#3a3a3a;--border:#8e8e8e;
--accent:#f2f2f2;--accent-fg:#111111;--danger:#ffb3ab;--focus:#8ab4ff;--ok:#7fd69a}}
*,*::before,*::after{box-sizing:border-box}
html{font-size:100%;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:1rem/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:52rem;margin:0 auto;padding:1rem 1rem 4rem}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.skip{position:absolute;left:.5rem;top:-4rem;background:var(--accent);color:var(--accent-fg);padding:.75rem 1rem;border-radius:.5rem;z-index:10;text-decoration:none;font-weight:600}
.skip:focus{top:.5rem}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}

header.top{display:flex;flex-wrap:wrap;gap:.75rem 1rem;align-items:center;justify-content:space-between;padding:.5rem 0 1rem}
h1{font-size:1.5rem;line-height:1.25;margin:0;font-weight:750}
h1 small{display:block;font-size:.9375rem;font-weight:500;color:var(--muted)}
nav.jump ul{list-style:none;margin:0 0 1.5rem;padding:0;display:flex;flex-wrap:wrap;gap:.5rem}
nav.jump a{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 1rem;border:2px solid var(--border);border-radius:2rem;color:var(--text);text-decoration:none;font-weight:600;background:var(--surface)}
nav.jump a:hover{border-color:var(--text)}

h2{font-size:1.375rem;line-height:1.3;margin:2.5rem 0 .25rem;padding-top:1rem;border-top:4px solid var(--accent);font-weight:750}
h2 + .lead{margin:0 0 1.25rem;color:var(--muted)}
h3{font-size:1.125rem;line-height:1.35;margin:0 0 .75rem;font-weight:700}
h4{font-size:1rem;margin:1.25rem 0 .5rem;font-weight:700}
.card{background:var(--surface);border:1px solid var(--line);border-radius:.75rem;padding:1.25rem;margin:0 0 1.25rem}
.hint{color:var(--muted);font-size:.9375rem;margin:.25rem 0 .75rem}

label,legend{font-weight:600;display:block;margin:0 0 .375rem}
legend{padding:0;font-size:1rem}
fieldset{border:0;margin:0 0 1.25rem;padding:0;min-width:0}
fieldset.box{border:1px solid var(--line);border-radius:.625rem;padding:1rem;margin:0 0 1rem}
fieldset.box > legend{padding:0 .375rem;margin-left:-.375rem}
.help{display:block;font-weight:400;color:var(--muted);font-size:.9375rem}

input[type=text],input[type=password],input[type=number],select,textarea{width:100%;min-height:2.75rem;font:inherit;color:var(--text);background:var(--surface);
border:2px solid var(--border);border-radius:.5rem;padding:.5rem .75rem}
textarea{min-height:6rem;resize:vertical}
input[type=file]{width:100%;font:inherit;color:var(--text);padding:.75rem;border:2px dashed var(--border);border-radius:.625rem;background:var(--bg);min-height:2.75rem}
input[type=file]::file-selector-button{font:inherit;font-weight:600;min-height:2.5rem;margin-right:.75rem;padding:0 1rem;border:2px solid var(--border);border-radius:.5rem;background:var(--surface);color:var(--text);cursor:pointer}
input[type=range]{width:100%;min-height:2.75rem;accent-color:var(--accent);margin:0}
input[type=checkbox]{width:1.5rem;height:1.5rem;margin:0;accent-color:var(--accent);flex:none}
.check{display:flex;align-items:center;gap:.625rem;min-height:2.75rem;font-weight:500;margin:0}
.checks{display:flex;flex-wrap:wrap;gap:.25rem 1.5rem}

button,.btn{font:inherit;font-weight:650;min-height:2.75rem;padding:.5rem 1.25rem;border-radius:.5rem;border:2px solid var(--accent);background:var(--accent);color:var(--accent-fg);cursor:pointer}
button.secondary{background:var(--surface);color:var(--text);border-color:var(--border)}
button.secondary:hover{border-color:var(--text)}
button.danger{background:var(--surface);color:var(--danger);border-color:var(--danger)}
button:disabled{opacity:.6;cursor:not-allowed}
.actions{display:flex;flex-wrap:wrap;gap:.75rem;margin-top:1rem}

.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:1rem 1.25rem}
.grid2 > div{min-width:0}
.slider-head{display:flex;justify-content:space-between;gap:.5rem}
.slider-head output{font-variant-numeric:tabular-nums;color:var(--muted);font-weight:600}

.steps{counter-reset:s;list-style:none;margin:0;padding:0}
.steps.after{counter-reset:s 1}
.step{margin:0 0 1.5rem}
.step > h4{display:flex;align-items:center;gap:.625rem;margin:0 0 .75rem}
.step > h4::before{counter-increment:s;content:counter(s);display:inline-grid;place-items:center;min-width:1.75rem;height:1.75rem;border-radius:50%;background:var(--accent);color:var(--accent-fg);font-size:.9375rem}

.previews{display:flex;flex-wrap:wrap;gap:1rem 1.5rem;margin:.5rem 0 1rem}
.previews figure{margin:0}
.previews figcaption,.thumbs figcaption{color:var(--muted);font-size:.9375rem;margin-top:.375rem}
.previews canvas{display:block;width:min(100%,12.5rem);height:auto;border:2px solid var(--border);background:#fff}

.thumbs{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,9.5rem),1fr));gap:1rem}
.thumbs li{min-width:0}
.thumbs canvas{display:block;width:100%;height:auto;border:2px solid var(--border);background:#fff}
.thumbs .row{display:flex;flex-direction:column;gap:.5rem;margin-top:.5rem}
.thumbs .nm{font-weight:600;overflow-wrap:anywhere}
.empty{color:var(--muted);margin:0}
.books{list-style:none;margin:0;padding:0}
.books li{display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center;justify-content:space-between;border-top:1px solid var(--line);padding:.75rem 0}
.books .nm{font-weight:600;overflow-wrap:anywhere}
.books .meta{display:block;font-weight:400;color:var(--muted);font-size:.9375rem}

.order{margin:0 0 1rem;padding-left:1.25rem}
.tablewrap{overflow-x:auto}
.plan{border-collapse:collapse;width:100%;font-size:.9375rem}
.plan caption{text-align:left;color:var(--muted);margin-bottom:.375rem}
.plan th,.plan td{border:1px solid var(--line);padding:.5rem .625rem;text-align:left;vertical-align:top}
.plan th{background:var(--soft)}
.plan tbody th{white-space:nowrap;font-variant-numeric:tabular-nums}
.plan td span{display:block;color:var(--muted);font-size:.875rem}
.plan td.now{outline:3px solid var(--accent);outline-offset:-3px}
.plan.off{opacity:.55}

.rule{margin:0 0 1rem}
.rule .grid2{grid-template-columns:repeat(auto-fit,minmax(min(100%,8.5rem),1fr))}
.rule .actions{margin-top:.75rem}

.status{min-height:1.5rem;margin:1rem 0 0;font-weight:600}
.status.bad{color:var(--danger)}
.status.good{color:var(--ok)}
.err{color:var(--danger);font-weight:600}

form.login{max-width:24rem;margin:10vh auto 0}
code,pre{font-family:ui-monospace,Consolas,monospace;background:var(--soft);border-radius:.375rem;padding:.125rem .375rem}
pre{padding:.75rem;overflow:auto}

@media (forced-colors:active){button,.btn,input,select,textarea,nav.jump a{border:2px solid ButtonText}h2{border-top-color:CanvasText}.step > h4::before{border:2px solid CanvasText}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`;

function shell(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
}

export function loginPage(error = '') {
  return shell('Log in - CrossPoint Daily admin', `<main class="wrap">
<form class="card login" method="post" action="/admin/login">
<h1>Log in <small>CrossPoint Daily admin</small></h1>
<p class="hint">Enter the admin password.</p>
<label for="pw">Password</label>
<input id="pw" name="password" type="password" autocomplete="current-password" autofocus required maxlength="200"${error ? ' aria-invalid="true" aria-describedby="pwerr"' : ''}>
${error ? `<p class="err" id="pwerr" role="alert">Error: ${esc(error)}</p>` : ''}
<div class="actions"><button type="submit">Log in</button></div>
</form></main>`);
}

export function notConfiguredPage() {
  return shell('Admin not set up - CrossPoint Daily', `<main class="wrap"><div class="card">
<h1>Admin is not set up</h1>
<p>Set the <code>ADMIN_PASSWORD</code> secret on the Worker, then reload this page:</p>
<pre>npx wrangler secret put ADMIN_PASSWORD</pre></div></main>`);
}

const slider = (id, label, min, max, step, value, help = '') => `<div><div class="slider-head"><label for="${id}">${label}</label><output id="${id}-out" for="${id}">${value}</output></div>
<input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"${help ? ` aria-describedby="${id}-help"` : ''}>${help ? `<span class="help" id="${id}-help">${help}</span>` : ''}</div>`;

export function managerPage({ kvReady }) {
  const body = `<a class="skip" href="#main">Skip to main content</a>
<div class="wrap">
<header class="top"><h1>CrossPoint Daily <small>Admin</small></h1>
<form method="post" action="/admin/logout"><button class="secondary" type="submit">Log out</button></form></header>
<nav class="jump" aria-label="Page sections"><ul>
<li><a href="#last">Last update</a></li><li><a href="#calendar">Calendar</a></li><li><a href="#busy">Busy sign</a></li><li><a href="#wallpapers">Wallpapers</a></li><li><a href="#send">Send to reader</a></li><li><a href="#screens">Screens</a></li><li><a href="#read-h">Topics</a></li></ul></nav>
<main id="main" tabindex="-1">
${kvReady ? '' : '<p class="card err" role="alert">Error: the WP_STORE storage binding is missing, so uploads cannot be saved.</p>'}

<h2 id="last">Last update</h2>
<section class="card" aria-labelledby="last-h">
<h3 id="last-h">Last sleep screen the reader fetched <span class="hint" id="lastwhen"></span></h3>
<ul class="books" id="laststatus" aria-labelledby="last-h"><li class="empty">Loading...</li></ul>
<div class="actions"><button type="button" class="secondary" id="lastrefresh">Refresh</button></div>
<p id="laststate" class="status" role="status" aria-live="polite"></p>
</section>

<h2 id="calendar">Calendar</h2>
<p class="lead">Check whether your calendar links answer and which events they hold right now. The reader shows today and tomorrow; this list covers the next 7 days.</p>
<section class="card" aria-labelledby="cal-h">
<h3 id="cal-h">Calendar sync</h3>
<div class="actions"><button type="button" id="calcheck">Check calendar sync</button></div>
<p id="calstate" class="status" role="status" aria-live="polite"></p>
<div id="calresult"></div>
</section>

<h2 id="busy">Busy sign</h2>
<p class="lead">A sign for your desk. On the reader, open Home &gt; Plugins &gt; I'm busy, pick a message and then a time, and press the power button.</p>
<section class="card" aria-labelledby="busy-h">
<h3 id="busy-h">Messages</h3>
<p id="busynow" class="help">Loading...</p>
<div class="actions"><button type="button" class="secondary" id="clearbusy" hidden>Turn the sign off</button></div>
<label class="check"><input type="checkbox" id="deskmode"> Desk mode: the sleep screen shows only your sign or "Available"</label>
<div id="busylist"></div>
<div class="actions"><button type="button" class="secondary" id="addmsg">Add a message</button><button type="button" id="savebusy">Save busy sign</button></div>
<p id="busyst" class="status" role="status" aria-live="polite"></p>
</section>

<h2 id="wallpapers">Wallpapers</h2>
<p class="lead">Pictures for the wallpaper screen. They are converted to the reader's four gray levels in your browser.</p>

<section class="card" aria-labelledby="add-h">
<h3 id="add-h">Add a picture</h3>
<ol class="steps">
<li class="step"><h4>Choose a picture</h4>
<label for="file">JPG or PNG file <span class="help">You can also drop a file onto this box.</span></label>
<div id="drop"><input id="file" type="file" accept="image/jpeg,image/png,image/*"></div></li>
</ol>
<div id="editor" hidden>
<ol class="steps after">
<li class="step"><h4>Adjust and check the preview</h4>
<fieldset class="box"><legend>Crop</legend><div class="grid2">
<div><label for="fit">Crop mode</label><select id="fit"><option value="fill">Fill the screen (crop the edges)</option><option value="fit">Fit the whole picture (bars)</option></select></div>
<div id="bgbox" hidden><label for="bg">Bars colour</label><select id="bg"><option value="255">White</option><option value="0">Black</option></select></div>
${slider('fx', 'Position, left to right', 0, 100, 1, 50)}
${slider('fy', 'Position, top to bottom', 0, 100, 1, 50)}
</div></fieldset>
<fieldset class="box"><legend>Tone</legend><div class="grid2">
${slider('gamma', 'Brightness', 0.5, 2, 0.05, 1, 'Raise it for dark photos.')}
${slider('contrast', 'Contrast', 0.5, 2, 0.05, 1)}
${slider('shadows', 'Shadows', 0, 2, 0.1, 0, 'Lifts dark areas so faces do not turn black.')}
<div><label class="check" for="auto"><input id="auto" type="checkbox" checked> Auto levels</label><span class="help">Stretches the picture to use the full range.</span></div>
</div></fieldset>
<fieldset class="box"><legend>Dots</legend><div class="grid2">
<div><label for="dither">Dithering</label><select id="dither"><option value="fs">Floyd-Steinberg (smooth)</option><option value="atkinson">Atkinson (crisp)</option><option value="none">None (flat)</option></select></div>
</div></fieldset>
<label class="check" for="sim"><input id="sim" type="checkbox" checked> E-ink preview</label>
<span class="help">Draws the previews with a darker black, a grayer white and soft edges, like the real panel.</span>
<div class="previews" role="group" aria-label="Previews">
<figure><canvas id="prev-x3" role="img" aria-label="Preview for the X3"></canvas><figcaption>X3</figcaption></figure>
<figure><canvas id="prev-x4" role="img" aria-label="Preview for the X4"></canvas><figcaption>X4</figcaption></figure>
</div></li>
<li class="step"><h4>Name it and upload</h4>
<div class="grid2"><div><label for="name">Name <span class="help">Letters, digits, - and _. Pictures show in name order, for example 01-beach.</span></label><input id="name" type="text" maxlength="40" autocomplete="off"></div></div>
<div class="actions"><button id="upload" type="button">Upload picture</button></div></li>
</ol></div>
<p id="status" class="status" role="status" aria-live="polite"></p>
</section>

<section class="card" aria-labelledby="lib-h">
<h3 id="lib-h">Library <span id="count" class="hint"></span></h3>
<ul id="grid" class="thumbs"></ul>
<p class="hint">The reader shows one picture per day, in name order. Pictures built into the repo's wallpapers folder are used too. Changes appear within about 5 minutes.</p>
</section>

<h2 id="send">Send to reader</h2>
<p class="lead">Upload a book here and fetch it on the reader (Home &gt; Plugins &gt; Send to reader). It is saved in your Books folder. Books wait on the server for 7 days, then are deleted.</p>
<section class="card" aria-labelledby="inb-h">
<h3 id="inb-h">Add a book</h3>
<label for="book">EPUB file</label>
<input id="book" type="file" accept=".epub,application/epub+zip">
<span class="help">Up to 20 MB. Only .epub files for now.</span>
<div class="actions"><button id="sendbook" type="button">Upload book</button></div>
<p id="bstatus" class="status" role="status" aria-live="polite"></p>
<h3 id="wait-h">Waiting for the reader <span id="bcount" class="hint"></span></h3>
<ul id="books" class="books" aria-labelledby="wait-h"></ul>
</section>

<h2 id="screens">Screens</h2>
<p class="lead">What the reader shows, and when. Anything you do not save here keeps its value from wrangler.toml.</p>

<section class="card" aria-labelledby="mode-h">
<h3 id="mode-h">What the reader shows</h3>
<div class="grid2"><div><label for="mode">Mode</label><select id="mode"></select></div></div>
</section>

<section class="card" aria-labelledby="sch-h">
<h3 id="sch-h">Schedule</h3>
<p class="hint">Used when the mode is Auto. The first rule that matches wins. Hours use the 24 hour clock in your time zone; 21 to 5 runs past midnight. With no match, the daily page shows.</p>
<div id="rules"></div>
<div class="actions"><button id="addrule" class="secondary" type="button">Add a rule</button></div>
</section>

<section class="card" aria-labelledby="sum-h">
<h3 id="sum-h">Summary: what your reader shows</h3>
<p class="hint">The reader takes the first of these that applies:</p>
<ol class="order">
<li><strong>I'm busy</strong> sign or Desk mode, while it is on.</li>
<li>A screen chosen <strong>on the reader</strong> (its settings card). Leave it on Auto to use this page.</li>
<li><strong>Mode</strong> above: <span id="plan-mode"></span></li>
<li>The <strong>schedule</strong>, rules read from the top. No matching rule: daily page.</li>
</ol>
<p id="plan-now"></p>
<div class="tablewrap"><table id="plan" class="plan"></table></div>
<p id="plan-note" class="hint" role="status"></p>
<p class="hint">The table follows what you type. The reader changes only after you press Save settings.</p>
</section>

<section class="card" aria-labelledby="con-h">
<h3 id="con-h">What each screen shows</h3>
<div id="sections"></div>
<label for="notes">Your notes <span class="help">Up to 3 lines. Shown on the cheat sheet and the daily page.</span></label>
<textarea id="notes" maxlength="400"></textarea>
</section>

<section class="card" aria-labelledby="read-h">
<h3 id="read-h">Today read topics</h3>
<p class="hint">One list per line: <code>Title | wikipedia or wikivoyage | term; term; term</code>. Up to 12 lists. Each day the reader gets one article per list. Leave empty for the defaults. Topics saved here replace the built-in lists, also when those are refreshed; clear the box and save to go back.</p>
<label for="readlists">Topic lists</label>
<textarea id="readlists" maxlength="4000" rows="8" spellcheck="false"></textarea>
</section>

<section class="card" aria-labelledby="rot-h">
<h3 id="rot-h">Wallpaper rotation</h3>
<div class="grid2">
<div><label for="rotate">Change the picture</label><select id="rotate"><option value="day">Every day</option><option value="6h">Every 6 hours</option><option value="hour">Every hour</option><option value="none">Never (use the first one)</option></select></div>
<div><label for="pin">Show only this picture</label><select id="pin"></select></div>
</div></section>

<div class="actions"><button id="save" type="button">Save settings</button><button id="reset" class="secondary" type="button">Back to defaults</button></div>
<p id="sstatus" class="status" role="status" aria-live="polite"></p>
</main></div><script type="module" src="/admin/app.js"></script>`;
  return shell('CrossPoint Daily admin', body);
}
