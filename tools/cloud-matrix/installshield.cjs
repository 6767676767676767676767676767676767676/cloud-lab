// SPDX-License-Identifier: GPL-3.0-or-later
/* An old InstallShield installer (one exe with its Disk1 files appended, cabinets of version 6 to 9) taken apart without running
   it: a trial that asks to be installed then starts like any other unpacked game. Every file is checked against the MD5 the
   installer carries for it.
     installer(file)      -> null | [{ name, at, size }]     the files appended to the exe
     unpack(file, dir)    -> names written, or null when it is not such an installer */
'use strict';
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), crypto = require('node:crypto');
const read = (fd, at, n) => { const b = Buffer.alloc(n); return b.subarray(0, fs.readSync(fd, b, 0, n, at)); };
function parts(fd) {
  const head = read(fd, 0, 4096); if (head.length < 1024 || head.toString('latin1', 0, 2) !== 'MZ') return null;
  const pe = head.readUInt32LE(60); if (pe > 2048 || head.readUInt32LE(pe) !== 0x4550) return null;
  let at = 0; for (let i = 0, o = pe + 24 + head.readUInt16LE(pe + 20); i < head.readUInt16LE(pe + 6); i++, o += 40) at = Math.max(at, head.readUInt32LE(o + 16) + head.readUInt32LE(o + 20));
  const end = fs.fstatSync(fd).size, out = [];
  while (at < end) { // name, Disk1\name, version, size: four strings, then the bytes
    const b = read(fd, at, 1024), f = []; let o = 0;
    for (let e; f.length < 4 && (e = b.indexOf(0, o)) >= 0; o = e + 1) f.push(b.toString('latin1', o, e));
    if (f.length < 4 || !/^disk\d+\\/i.test(f[1]) || !/^\d+$/.test(f[3])) break;
    out.push({ name: f[0].toLowerCase(), at: at + o, size: +f[3] }); at += o + +f[3];
  }
  return out.some(p => p.name === 'data1.hdr') ? out : null;
}
function installer(file) { const fd = fs.openSync(file, 'r'); try { return parts(fd); } finally { fs.closeSync(fd); } }
function unpack(file, dir) {
  const fd = fs.openSync(file, 'r'), names = [];
  try {
    const list = parts(fd); if (!list) return null;
    const get = n => list.find(p => p.name === n), hdr = get('data1.hdr'), h = read(fd, hdr.at, hdr.size), jp = new TextDecoder('shift_jis');
    if (h.readUInt32LE(0) !== 0x28635349) throw Error('cabinet header'); const major = h.readUInt32LE(4) >>> 12 & 15; if (major < 6 || major > 9) throw Error('cabinet version ' + major);
    const co = h.readUInt32LE(12), table = co + h.readUInt32LE(co + 0xc), files = table + h.readUInt32LE(co + 0x2c), str = o => jp.decode(h.subarray(table + o, h.indexOf(0, table + o)));
    for (let i = 0; i < h.readUInt32LE(co + 0x28); i++) {
      const o = files + i * 0x57, flags = h.readUInt16LE(o), size = Number(h.readBigUInt64LE(o + 2)), packed = Number(h.readBigUInt64LE(o + 10)), off = Number(h.readBigUInt64LE(o + 18));
      const volume = h.readUInt16LE(o + 85), cab = get(`data${volume}.cab`); if (flags & 8 || volume < 2 || !packed || !cab) continue; // volume 1 is the installer's own
      if (flags & 3) throw Error('split or scrambled file'); // not seen in a single exe
      const name = path.join(str(h.readUInt32LE(table + 4 * h.readUInt16LE(o + 62))), str(h.readUInt32LE(o + 58))), to = path.resolve(dir, name);
      if (!to.startsWith(path.resolve(dir) + path.sep)) throw Error('file outside the folder');
      fs.mkdirSync(path.dirname(to), { recursive: true }); const w = fs.openSync(to, 'w'), md5 = crypto.createHash('md5'); let p = cab.at + off, done = 0;
      const put = b => { md5.update(b); fs.writeSync(w, b); done += b.length; };
      try {
        if (!(flags & 4)) while (done < size) { const b = read(fd, p, Math.min(1 << 22, size - done)); if (!b.length) throw Error('cut'); p += b.length; put(b); }
        else for (const end = p + packed; p < end;) { const n = read(fd, p, 2).readUInt16LE(0); put(zlib.inflateRawSync(read(fd, p + 2, n), { finishFlush: zlib.constants.Z_SYNC_FLUSH })); p += 2 + n; }
      } finally { fs.closeSync(w); }
      if (done !== size || md5.digest('hex') !== h.toString('hex', o + 26, o + 42)) throw Error('damaged: ' + name); names.push(name);
    }
    return names;
  } finally { fs.closeSync(fd); }
}
module.exports = { installer, unpack };
if (require.main === module) console.log(unpack(process.argv[2], process.argv[3]));
