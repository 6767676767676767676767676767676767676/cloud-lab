// SPDX-License-Identifier: GPL-3.0-or-later
/* CLOUD_TURNS=script: how does a KiriKiri work write its options? The parts of its .ks / .tjs files around the word for them, into the sealed
   result only; the game is not started. Plain archives (XP3), no keys. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const MAGIC = Buffer.from([0x58, 0x50, 0x33, 0x0d, 0x0a, 0x20, 0x0a, 0x1a, 0x8b, 0x67, 0x01]), WORD = /選択肢/;
const num = (b, at) => Number(b.readBigUInt64LE(at));
function* members(file) {
  const all = fs.readFileSync(file), base = all.indexOf(MAGIC); if (base < 0) return;
  let at = base + num(all, base + 11), index = Buffer.alloc(0);
  for (;;) {
    const flag = all[at]; let data;
    if ((flag & 7) === 1) { const packed = num(all, at + 1); data = zlib.inflateSync(all.subarray(at + 17, at + 17 + packed)); at += 17 + packed; } else { const size = num(all, at + 1); data = all.subarray(at + 9, at + 9 + size); at += 9 + size; }
    index = Buffer.concat([index, data]); if (!(flag & 0x80)) break; at = base + num(all, at);
  }
  for (let p = 0; p + 12 <= index.length;) {
    const tag = index.toString('latin1', p, p + 4), end = p + 12 + num(index, p + 4); if (tag === 'File') {
      let name = '', parts = [];
      for (let q = p + 12; q + 12 <= end;) { const t = index.toString('latin1', q, q + 4), e = q + 12 + num(index, q + 4); q += 12;
        if (t === 'info') name = index.toString('utf16le', q + 22, q + 22 + index.readUInt16LE(q + 20) * 2);
        if (t === 'segm') for (; q + 28 <= e; q += 28) parts.push([index.readUInt32LE(q), num(index, q + 4), num(index, q + 20)]); q = e; }
      yield { name, read: () => Buffer.concat(parts.map(([f, o, n]) => { const d = all.subarray(base + o, base + o + n); return f & 7 ? zlib.inflateSync(d) : d; })) };
    } p = end;
  }
}
function words(b) {
  if (b[0] === 0xfe && b[1] === 0xfe) { const mode = b[2]; let d = b.subarray(5);
    if (mode === 2) return zlib.inflateSync(d.subarray(16)).toString('utf16le');
    const out = Buffer.from(d); for (let i = 0; i + 1 < out.length; i += 2) { let c = out.readUInt16LE(i); c = mode === 1 ? ((c & 0xaaaa) >> 1) | ((c & 0x5555) << 1) : c >= 0x20 ? c ^ (((c & 0xfe) << 8) ^ 1) : c; out.writeUInt16LE(c & 0xffff, i); } return out.toString('utf16le'); }
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le', 2);
  return new TextDecoder('shift_jis').decode(b);
}
module.exports = function script(dir, out, log) {
  const text = []; const note = (name, b) => {
    const rows = words(b).split(/\r\n|\r|\n/), hits = rows.flatMap((r, i) => WORD.test(r) ? [i] : []); if (!hits.length) return;
    const keep = new Set(rows.length < 700 && /\.tjs$|macro/i.test(name) ? rows.keys() : hits.slice(0, 40).flatMap(i => Array.from({ length: 41 }, (_, k) => i - 15 + k)));
    text.push('##### ' + name + ' ' + rows.length, ...rows.flatMap((r, i) => keep.has(i) ? [i + 1 + ': ' + r.slice(0, 400)] : []));
  };
  for (const n of fs.readdirSync(dir, { recursive: true })) { const f = path.join(dir, String(n)); if (!fs.statSync(f).isFile()) continue;
    try { if (/\.(ks|tjs)$/i.test(f)) note(String(n), fs.readFileSync(f)); else if (/\.(xp3|exe)$/i.test(f)) { let k = 0; for (const m of members(f)) { k++; if (/\.(ks|tjs)$/i.test(m.name)) try { note(m.name, m.read()); } catch (e) { log('script', m.name, e.message); } } log('script', n, k); } } catch (e) { log('script', n, e.message); } }
  fs.writeFileSync(path.join(out, 'script.txt'), text.join('\n')); log('script rows', text.length);
};
