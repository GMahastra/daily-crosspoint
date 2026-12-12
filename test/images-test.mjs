// Today read pictures: find, decode (JPEG and PNG), e-ink conversion, PNG output, and the EPUB that carries them.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import jpeg from 'jpeg-js';
import { encode as encodePng, decode as decodePng } from 'fast-png';

import { findImages, decodeToGray, prepareForEink, encodeGrayPng, makePicture, articlePictures } from '../src/read/images.js';
import { handleRead } from '../src/read/index.js';

// a smooth gradient photo-like JPEG, and a PNG with transparency
function gradientRgba(w, h) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; const v = Math.round(((x + y) / (w + h)) * 255); d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255; }
  return d;
}
const JPG = jpeg.encode({ data: gradientRgba(300, 200), width: 300, height: 200 }, 90).data;
const pngRgba = gradientRgba(120, 80); for (let i = 3; i < pngRgba.length; i += 4) if ((i >> 2) % 120 < 20) pngRgba[i] = 0; // left strip see-through
const PNG = encodePng({ width: 120, height: 80, data: pngRgba, depth: 8, channels: 4 });

// ---- decode + convert
{
  const j = decodeToGray(JPG);
  assert.deepEqual([j.width, j.height], [300, 200]);
  assert.ok(j.gray[0] < 30 && j.gray[j.gray.length - 1] > 225, 'gradient survives decoding');
  const p = decodeToGray(PNG);
  assert.equal(p.gray[0], 255, 'see-through pixels become white');
  assert.ok(p.gray[60] > 0 && p.gray[60] < 200);
  assert.throws(() => decodeToGray(new Uint8Array([1, 2, 3, 4])), /unsupported/);

  const px = prepareForEink(j.gray, j.width, j.height);
  assert.deepEqual([...new Set(px)].sort((a, b) => a - b), [0, 85, 170, 255], 'only the 4 panel gray levels');
  const dark = new Uint8Array(100 * 100).fill(40);
  const lifted = prepareForEink(dark, 100, 100, { shadows: 0.8 });
  const mean = (a) => a.reduce((n, v) => n + v, 0) / a.length;
  assert.ok(mean(lifted) >= 0, 'flat picture does not crash');
  const ramp = new Uint8Array(100 * 100); for (let i = 0; i < ramp.length; i++) ramp[i] = Math.round(((i % 100) / 99) * 90 + 20); // dark-ish ramp
  assert.ok(mean(prepareForEink(ramp, 100, 100, { shadows: 0.8 })) > mean(prepareForEink(ramp, 100, 100, { shadows: 0 })), 'shadows option lifts dark pictures');

  const png = await encodeGrayPng(px, j.width, j.height);
  const back = decodePng(png);
  assert.deepEqual([back.width, back.height, back.depth, back.channels], [300, 200, 8, 1]);
  assert.deepEqual([...back.data], [...px], 'PNG round trip');
  assert.ok(png.length < 40_000, `small file (${png.length} B)`);
}

// ---- mock Wikipedia
const calls = [];
const FILES = {
  'Cold_chain_truck.jpg': { w: 1600, h: 1000, mime: 'image/jpeg', lic: 'CC BY-SA 4.0', artist: '<a href="x">Jane Doe</a>', bytes: JPG },
  'Flag_of_Nowhere.svg': { w: 900, h: 600, mime: 'image/svg+xml', lic: 'Public domain', bytes: PNG },
  'Warehouse_plan.png': { w: 800, h: 500, mime: 'image/png', lic: 'CC0', bytes: PNG },
  'Fair_use_cover.jpg': { w: 800, h: 800, mime: 'image/jpeg', lic: 'Non-free media', bytes: JPG },
  'Tiny_thing.jpg': { w: 80, h: 60, mime: 'image/jpeg', lic: 'CC0', bytes: JPG },
  'Broken.jpg': { w: 800, h: 600, mime: 'image/jpeg', lic: 'CC0', bytes: new Uint8Array([0xff, 0xd8, 0, 1, 2]) },
  'Very_wide_banner.jpg': { w: 2000, h: 200, mime: 'image/jpeg', lic: 'CC0', bytes: JPG },
};
const ORDER = Object.keys(FILES);
const ARTICLE = 'Cold chain keeps products cold. It matters for fresh produce.\n\n== History ==\nRefrigerated ships began in the 1870s.\n\n== Modern use ==\nVaccines use cold chains today.\n';
function mock(opts = {}) {
  return async (url) => {
    const u = new URL(url); calls.push(url);
    if (u.hostname === 'upload.wikimedia.org') {
      const f = FILES[decodeURIComponent(u.pathname.split('/').pop())];
      return new Response(f.bytes, { status: opts.imgFail ? 500 : 200 });
    }
    const q = Object.fromEntries(u.searchParams);
    if (q.action === 'parse') return opts.noImages ? Response.json({ parse: { images: [] } }) : Response.json({ parse: { title: q.page, images: ORDER } });
    if (q.prop === 'imageinfo') {
      const names = q.titles.split('|').map((t) => t.replace(/^File:/, ''));
      return Response.json({ query: { pages: names.map((n) => { const f = FILES[n]; return { title: `File:${n.replace(/_/g, ' ')}`, imageinfo: [{
        url: `https://upload.wikimedia.org/original/${n}`, thumburl: `https://upload.wikimedia.org/thumb/${n}`, thumbwidth: 440, thumbheight: Math.round(440 * f.h / f.w),
        width: f.w, height: f.h, mime: f.mime,
        extmetadata: { LicenseShortName: { value: f.lic }, ...(f.artist ? { Artist: { value: f.artist } } : {}), ImageDescription: { value: '<p>A refrigerated <b>truck</b></p>' } } }] }; }) } });
    }
    if (q.titles) return Response.json({ query: { pages: [{ pageid: 9, title: q.titles, fullurl: `https://${u.hostname}/wiki/${q.titles}`, description: 'Refrigerated supply chain', extract: ARTICLE }] } });
    throw new Error('unexpected ' + url);
  };
}

// ---- finding pictures
{
  const found = await findImages('wikipedia', 'Cold chain', { max: 5, fetchImpl: mock() });
  assert.deepEqual(found.map((f) => f.file), ['Cold chain truck.jpg', 'Warehouse plan.png', 'Broken.jpg'], 'keeps page order; drops flags, non-free, tiny and extreme shapes');
  assert.equal(found[0].credit, 'Cold chain truck.jpg, Jane Doe, CC BY-SA 4.0');
  assert.equal(found[0].alt, 'A refrigerated truck');
  assert.equal((await findImages('wikipedia', 'X', { max: 0, fetchImpl: mock() })).length, 0, '0 means off');
  assert.equal((await findImages('wikipedia', 'X', { max: 3, fetchImpl: mock({ noImages: true }) })).length, 0);
  const pics = await articlePictures('wikipedia', 'Cold chain', { max: 3, fetchImpl: mock() });
  assert.deepEqual(pics.map((p) => p.file), ['Cold chain truck.jpg', 'Warehouse plan.png'], 'a picture that cannot be decoded is skipped');
  assert.deepEqual(await articlePictures('wikipedia', 'Cold chain', { fetchImpl: mock({ imgFail: true }) }), [], 'download errors just mean no pictures');
  assert.deepEqual(await articlePictures('wikipedia', 'Cold chain', { fetchImpl: async () => { throw new Error('network'); } }), [], 'never throws');
}

// ---- the EPUB
function unzip(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22; const count = v.getUint16(end + 10, true); let p = v.getUint32(end + 16, true); const files = [];
  for (let i = 0; i < count; i++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = Buffer.from(buf.subarray(p + 46, p + 46 + nlen)).toString('utf8'); const lnlen = v.getUint16(off + 26, true);
    const data = buf.subarray(off + 30 + lnlen, off + 30 + lnlen + csize);
    files.push({ name, data: method === 8 ? zlib.inflateRawSync(Buffer.from(data)) : Buffer.from(data) }); p += 46 + nlen;
  }
  return files;
}
const get = (path, env = {}, o) => handleRead(new Request('https://x.test' + path), { READ_LISTS: '', ...env }, new URL('https://x.test' + path), { fetchImpl: mock(o), now: new Date('2026-12-12T07:00:00+07:00') });
{
  const res = await get('/read/article.epub?id=' + encodeURIComponent('w:Cold chain'));
  assert.equal(res.status, 200);
  const files = unzip(new Uint8Array(await res.arrayBuffer()));
  const names = files.map((f) => f.name);
  assert.ok(names.includes('OEBPS/img1.png') && names.includes('OEBPS/img2.png') && !names.includes('OEBPS/img3.png'));
  const opf = files.find((f) => f.name === 'OEBPS/content.opf').data.toString();
  assert.ok(opf.includes('<item id="i1" href="img1.png" media-type="image/png"/>'));
  const c1 = files.find((f) => f.name === 'OEBPS/c1.xhtml').data.toString();
  assert.ok(c1.includes('<img src="img1.png"') && c1.indexOf('<img') < c1.indexOf('Cold chain keeps'), 'main picture sits under the title, before the text');
  const c2 = files.find((f) => f.name === 'OEBPS/c2.xhtml').data.toString();
  assert.ok(c2.includes('<img src="img2.png"'));
  const last = files.filter((f) => /c\d+\.xhtml/.test(f.name)).pop().data.toString();
  assert.ok(last.includes('Cold chain truck.jpg, Jane Doe, CC BY-SA 4.0'), 'credits at the end');
  const png = decodePng(files.find((f) => f.name === 'OEBPS/img1.png').data);
  assert.ok([...new Set(png.data)].every((v) => [0, 85, 170, 255].includes(v)), 'stored picture is 4 gray levels');
  assert.equal(files.find((f) => f.name === 'mimetype').data.toString(), 'application/epub+zip');

  const textOnly = unzip(new Uint8Array(await (await get('/read/article.epub?id=' + encodeURIComponent('w:Cold chain'), { READ_IMAGES: '0' })).arrayBuffer()));
  assert.ok(!textOnly.some((f) => f.name.endsWith('.png')) && !textOnly.some((f) => f.data.toString().includes('<img')), 'READ_IMAGES=0 gives text only');
  const failing = await get('/read/article.epub?id=' + encodeURIComponent('w:Cold chain'), {}, { imgFail: true });
  assert.equal(failing.status, 200, 'pictures failing never breaks the article');
}

console.log('images: all assertions passed');
