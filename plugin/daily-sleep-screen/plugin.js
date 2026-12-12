/* Daily sleep screen: settings card for the CrossPoint web page (File Transfer > Plugins).
 *
 * It writes config.json into this plugin's folder, and the address and key into the other installed plugins of
 * this project, so they are typed once. The reader itself reads that file
 * when it goes to sleep (see device.json) and downloads the picture from your Worker.
 */
CrossPoint.registerPlugin(function (container, api) {
  'use strict';

  var CONFIG_PATH = api.dir + '/config.json';
  var DEFAULTS = { server: '', key: '', city: 'Tangerang', lat: '-6.1783', lon: '106.6319', device: 'x3', size: '', screen: 'auto' };

  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'text') node.textContent = props[k];
      else if (k === 'style') node.style.cssText = props[k];
      else node[k] = props[k];
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }

  function utf8ToB64(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function safeDecode(v) {
    try { return decodeURIComponent(v); } catch (e) { return v; }
  }

  var input = 'width:100%;box-sizing:border-box;padding:8px;margin:2px 0 10px;font-size:16px;';
  var fields = {};

  function field(key, label, hint, extra) {
    var node = el('input', Object.assign({ type: 'text', id: 'dss-' + key, style: input }, extra || {}));
    fields[key] = node;
    return el('div', {}, [
      el('label', { text: label, htmlFor: 'dss-' + key, style: 'display:block;font-weight:600;' }),
      hint ? el('small', { text: hint, style: 'display:block;opacity:.7;' }) : null,
      node,
    ]);
  }

  function select(key, label, options) {
    var node = el('select', { id: 'dss-' + key, style: input });
    options.forEach(function (o) { node.appendChild(el('option', { value: o[0], text: o[1] })); });
    fields[key] = node;
    return el('div', {}, [el('label', { text: label, htmlFor: 'dss-' + key, style: 'display:block;font-weight:600;' }), node]);
  }

  var status = el('p', { role: 'status', style: 'margin:10px 0;' });
  var previewLink = el('a', { text: 'Open preview picture', target: '_blank', rel: 'noopener', style: 'display:none;margin-left:12px;' });
  var results = el('div', { style: 'margin:0 0 10px;' });
  var searchBtn = el('button', { type: 'button', text: 'Search city', style: 'padding:8px 12px;margin:0 0 10px;' });
  var saveBtn = el('button', { type: 'button', text: 'Save', style: 'padding:10px 20px;font-size:16px;' });

  function fail(msg) { status.style.color = '#c0392b'; status.textContent = msg; }
  function info(msg) { status.style.color = ''; status.textContent = msg; }

  searchBtn.onclick = function () {
    var q = fields.city.value.trim();
    if (!q) return;
    results.textContent = 'Searching...';
    fetch('https://geocoding-api.open-meteo.com/v1/search?count=5&format=json&language=en&name=' + encodeURIComponent(q))
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(function (data) {
        results.textContent = '';
        var list = (data && data.results) || [];
        if (!list.length) { results.textContent = 'No place found.'; return; }
        list.forEach(function (p) {
          var label = [p.name, p.admin1, p.country].filter(Boolean).join(', ');
          var pick = el('button', { type: 'button', text: label, style: 'display:block;width:100%;text-align:left;padding:8px;margin:2px 0;' });
          pick.onclick = function () {
            fields.city.value = String(p.name || '').slice(0, 24);
            fields.lat.value = String(Math.round(p.latitude * 10000) / 10000);
            fields.lon.value = String(Math.round(p.longitude * 10000) / 10000);
            results.textContent = '';
          };
          results.appendChild(pick);
        });
      })
      .catch(function () { results.textContent = 'Search not available. Enter latitude and longitude by hand.'; });
  };

  function coord(raw, limit) {
    var s = String(raw).trim().replace(',', '.');
    var v = Number(s);
    return s !== '' && isFinite(v) && Math.abs(v) <= limit ? v : null;
  }

  // Builds the flat, all-strings object the firmware expects ({cfg.KEY} only substitutes text).
  function collect() {
    var server = fields.server.value.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+(\/[^\s]*)?$/i.test(server)) throw new Error('Worker address must start with https://');
    var city = fields.city.value.trim().slice(0, 24);
    if (!city) throw new Error('Please enter a city name.');
    var lat = coord(fields.lat.value, 90);
    var lon = coord(fields.lon.value, 180);
    if (lat === null || lon === null) throw new Error('Latitude (-90 to 90) and longitude (-180 to 180) are required.');
    var size = fields.size.value.trim().toLowerCase();
    if (size && !/^\d{3,4}x\d{3,4}$/.test(size)) throw new Error('Screen size must look like 600x800.');
    var key = fields.key.value.trim();
    if (/[\s&?#%+]/.test(key)) throw new Error('Access key cannot contain spaces or & ? # % +');
    return {
      server: server,
      key: key || 'none',                    // the worker ignores the key unless you set a TOKEN secret
      city: encodeURIComponent(city),       // inserted into the URL as-is, so it is stored URL-encoded
      lat: String(lat),
      lon: String(lon),
      device: size || (fields.device.value === 'x4' ? 'x4' : 'x3'),
      screen: ['auto', 'cheat', 'daily', 'agenda', 'tasks', 'wallpaper'].indexOf(fields.screen.value) >= 0 ? fields.screen.value : 'auto',
    };
  }

  function previewUrl(c) {
    return c.server + '/?lat=' + c.lat + '&lon=' + c.lon + '&city=' + c.city +
      '&device=' + c.device + '&screen=' + c.screen + (c.key !== 'none' ? '&key=' + c.key : '') + '&fmt=png';
  }

  // The other reader plugins of this project need the same address and key.
  var SIBLINGS = [['im-busy', "I'm busy"], ['my-day', 'My day'], ['send-to-reader', 'Send to reader']];

  function setUpSiblings(cfg) {
    var done = [], failed = [];
    var read = function (name, file) {
      return fetch('/plugin?name=' + name + '&file=' + file, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; });
    };
    return SIBLINGS.reduce(function (chain, s) {
      return chain
        .then(function () { return read(s[0], 'device.json'); })
        .then(function (installed) {
          if (!installed) return;
          return read(s[0], 'config.json').catch(function () { return null; }).then(function (old) {
            var next = Object.assign({}, old || {}, { server: cfg.server, key: cfg.key });
            return api.writeFile(api.dir.replace(/[^/]+$/, s[0]) + '/config.json', utf8ToB64(JSON.stringify(next, null, 2) + '\n'))
              .then(function () { done.push(s[1]); });
          });
        })
        .catch(function () { failed.push(s[1]); });
    }, Promise.resolve()).then(function () { return { done: done, failed: failed }; });
  }

  saveBtn.onclick = function () {
    var cfg;
    try { cfg = collect(); } catch (e) { fail(e.message); return; }
    saveBtn.disabled = true;
    api.writeFile(CONFIG_PATH, utf8ToB64(JSON.stringify(cfg, null, 2) + '\n'))
      .then(function () { return setUpSiblings(cfg); })
      .then(function (other) {
        var msg = 'Saved. The next time the reader goes to sleep it uses these settings.';
        if (other.done.length) msg += ' Also set up: ' + other.done.join(', ') + '.';
        if (other.failed.length) fail(msg + ' But could not set up ' + other.failed.join(', ') + '.');
        else info(msg);
        previewLink.href = previewUrl(cfg);
        previewLink.style.display = 'inline';
      })
      .catch(function (e) { fail('Could not save: ' + ((e && e.message) || e)); })
      .then(function () { saveBtn.disabled = false; });
  };

  container.replaceChildren(
    el('h2', { text: 'Sleep screen + Today read' }),
    el('p', { text: 'When the reader goes to sleep it downloads a picture from your Cloudflare Worker. Enter the Worker address and your city, and pick which screen to show. The same address also feeds the Today read menu (Home > Plugins).' }),
    field('server', 'Worker address', 'e.g. https://crosspoint-daily.your-name.workers.dev (no slash at the end)', { type: 'url', inputMode: 'url', autocapitalize: 'off' }),
    field('key', 'Access key (optional)', 'Only needed if you set a TOKEN secret on the Worker', { type: 'password', autocomplete: 'off', autocapitalize: 'off' }),
    field('city', 'City', 'Shown above the weather (max 24 characters)', { maxLength: 24 }),
    searchBtn,
    results,
    field('lat', 'Latitude', null, { inputMode: 'decimal' }),
    field('lon', 'Longitude', null, { inputMode: 'decimal' }),
    select('screen', 'Screen', [
      ['auto', 'Auto (follows the Worker schedule)'],
      ['cheat', 'Cheat sheet (date, weather, calendar, tasks)'],
      ['daily', 'Daily (big date + weather)'],
      ['agenda', 'Agenda (calendar)'],
      ['tasks', 'Tasks'],
      ['wallpaper', 'Wallpaper (your own pictures)'],
    ]),
    select('device', 'Reader', [['x3', 'Xteink X3 (528 x 792)'], ['x4', 'Xteink X4 (480 x 800)']]),
    field('size', 'Other screen size (optional)', 'Only for another reader: width x height in pixels, e.g. 600x800. Replaces the choice above.', { autocapitalize: 'off' }),
    el('div', {}, [saveBtn, previewLink]),
    status
  );

  function setValues(v) {
    // A custom size is saved in "device"; show it in its own box.
    if (/^\d+x\d+$/.test(v.device || '')) v = Object.assign({}, v, { size: v.device, device: 'x3' });
    Object.keys(DEFAULTS).forEach(function (k) {
      var val = v[k] === undefined || v[k] === null ? DEFAULTS[k] : String(v[k]);
      if (k === 'city') val = safeDecode(val);
      if (k === 'key' && val === 'none') val = '';
      fields[k].value = val;
    });
  }

  setValues(DEFAULTS);
  fetch(api.pluginFile('config.json'), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : {}; })
    .then(function (v) { setValues(v || {}); })
    .catch(function () {});
});
