// A small ZIP writer, just enough for EPUB: the first entry ("mimetype") is stored, text files are
// deflated when that makes them smaller.

import { crc32 } from '../crc32.js';

const enc = new TextEncoder();

async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** @param {Array<[string, string|Uint8Array]>} files  [path, text or bytes] in order. Bytes are stored without compression. */
export async function zip(files) {
  const entries = [];
  for (const [name, content] of files) {
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const packed = name === 'mimetype' || typeof content !== 'string' ? null : await deflateRaw(data);
    const deflate = packed && packed.length < data.length;
    entries.push({
      name: enc.encode(name),
      size: data.length,
      body: deflate ? packed : data,
      method: deflate ? 8 : 0,
      crc: crc32(data),
      offset: 0,
    });
  }
  const localSize = entries.reduce((n, e) => n + 30 + e.name.length + e.body.length, 0);
  const centralSize = entries.reduce((n, e) => n + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const v = new DataView(out.buffer);
  const DOS_DATE = (1 << 5) | 1; // 1980-01-01
  let pos = 0;
  for (const e of entries) {
    e.offset = pos;
    v.setUint32(pos, 0x04034b50, true);
    v.setUint16(pos + 4, 20, true);
    v.setUint16(pos + 6, 0x0800, true); // UTF-8 names
    v.setUint16(pos + 8, e.method, true);
    v.setUint16(pos + 12, DOS_DATE, true);
    v.setUint32(pos + 14, e.crc, true);
    v.setUint32(pos + 18, e.body.length, true);
    v.setUint32(pos + 22, e.size, true);
    v.setUint16(pos + 26, e.name.length, true);
    out.set(e.name, pos + 30);
    out.set(e.body, pos + 30 + e.name.length);
    pos += 30 + e.name.length + e.body.length;
  }
  const centralStart = pos;
  for (const e of entries) {
    v.setUint32(pos, 0x02014b50, true);
    v.setUint16(pos + 4, 20, true);
    v.setUint16(pos + 6, 20, true);
    v.setUint16(pos + 8, 0x0800, true);
    v.setUint16(pos + 10, e.method, true);
    v.setUint16(pos + 14, DOS_DATE, true);
    v.setUint32(pos + 16, e.crc, true);
    v.setUint32(pos + 20, e.body.length, true);
    v.setUint32(pos + 24, e.size, true);
    v.setUint16(pos + 28, e.name.length, true);
    v.setUint32(pos + 42, e.offset, true);
    out.set(e.name, pos + 46);
    pos += 46 + e.name.length;
  }
  v.setUint32(pos, 0x06054b50, true);
  v.setUint16(pos + 8, entries.length, true);
  v.setUint16(pos + 10, entries.length, true);
  v.setUint32(pos + 12, pos - centralStart, true);
  v.setUint32(pos + 16, centralStart, true);
  return out;
}
