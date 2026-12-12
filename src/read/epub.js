// Builds a small EPUB (one XHTML file per chapter) from plain article text.

import { zip } from './zip.js';

const BAD_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
export const xml = (s) => String(s ?? '').replace(BAD_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const page = (title, body, lang) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}"><head><title>${xml(title)}</title></head><body>${body}</body></html>\n`;

/**
 * @param {object} b
 * @param {string} b.id         unique id, e.g. "w:Container ship"
 * @param {string} b.title
 * @param {string} b.author     shown as the author (e.g. "Wikipedia")
 * @param {string} b.source     page URL
 * @param {string} b.rights     license sentence
 * @param {string} b.description
 * @param {Array<{title:string, body:string}>} b.chapters   body = XHTML fragment (already escaped)
 * @param {string} b.modified   ISO time without milliseconds, e.g. 2026-12-12T00:00:00Z
 * @param {Array<{name:string, data:Uint8Array}>} [b.images]  PNG pictures, referenced from the chapters as "<name>"
 * @returns {Promise<Uint8Array>}
 */
export function buildEpub({ id, title, author, source, rights, description = '', lang = 'en', chapters, modified, images = [] }) {
  const uid = `urn:todayread:${id}`;
  const files = [
    ['mimetype', 'application/epub+zip'],
    ['META-INF/container.xml',
      '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
      '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n'],
    ['OEBPS/content.opf',
      `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">\n` +
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
      `<dc:identifier id="bookid">${xml(uid)}</dc:identifier>\n<dc:title>${xml(title)}</dc:title>\n<dc:creator>${xml(author)}</dc:creator>\n` +
      `<dc:language>${lang}</dc:language>\n<dc:source>${xml(source)}</dc:source>\n<dc:rights>${xml(rights)}</dc:rights>\n` +
      (description ? `<dc:description>${xml(description)}</dc:description>\n` : '') +
      `<meta property="dcterms:modified">${modified}</meta>\n</metadata>\n<manifest>\n` +
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n' +
      '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>\n' +
      chapters.map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>\n`).join('') +
      images.map((im, i) => `<item id="i${i + 1}" href="${im.name}" media-type="image/png"/>\n`).join('') +
      '</manifest>\n<spine toc="ncx">' + chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('') + '</spine>\n</package>\n'],
    ['OEBPS/nav.xhtml',
      page(title, '<nav epub:type="toc"><ol>' + chapters.map((c, i) => `<li><a href="c${i + 1}.xhtml">${xml(c.title)}</a></li>`).join('') + '</ol></nav>', lang)],
    ['OEBPS/toc.ncx',
      `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${xml(uid)}"/></head>` +
      `<docTitle><text>${xml(title)}</text></docTitle><navMap>` +
      chapters.map((c, i) => `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${xml(c.title)}</text></navLabel><content src="c${i + 1}.xhtml"/></navPoint>`).join('') +
      '</navMap></ncx>\n'],
    ...chapters.map((c, i) => [`OEBPS/c${i + 1}.xhtml`, page(c.title, c.body, lang)]),
    ...images.map((im) => [`OEBPS/${im.name}`, im.data]),
  ];
  return zip(files);
}
