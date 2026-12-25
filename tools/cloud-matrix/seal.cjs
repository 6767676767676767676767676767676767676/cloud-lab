// SPDX-License-Identifier: GPL-3.0-or-later
// Results leave a public repository's machines encrypted: node seal.cjs seal <folder> <file> | open <file> <folder>
// Passphrase in CLOUD_MATRIX_KEY. The files one after another, gzip, AES-256-GCM, key by scrypt. No tar: the Windows one died twice on hosted machines (access violation).
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), zlib = require('node:zlib');
const MAGIC = Buffer.from('MGLCLD2\0');
const key = salt => { const p = process.env.CLOUD_MATRIX_KEY; if (!p || p.length < 24) throw Error('CLOUD_MATRIX_KEY is not set'); return crypto.scryptSync(p, salt, 32); };
function seal(folder, file) {
  const names = fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(folder, path.join(e.parentPath, e.name)).replaceAll('\\', '/'));
  const parts = names.map(n => fs.readFileSync(path.join(folder, n))), list = Buffer.from(JSON.stringify(names.map((n, i) => [n, parts[i].length]))), head = Buffer.alloc(4); head.writeUInt32LE(list.length);
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(salt), iv), body = Buffer.concat([c.update(zlib.gzipSync(Buffer.concat([head, list, ...parts]))), c.final()]);
  fs.writeFileSync(file, Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]));
}
function open(file, folder) {
  const b = fs.readFileSync(file); if (!b.subarray(0, 8).equals(MAGIC)) throw Error('not a sealed result');
  const d = crypto.createDecipheriv('aes-256-gcm', key(b.subarray(8, 24)), b.subarray(24, 36)); d.setAuthTag(b.subarray(36, 52));
  const plain = zlib.gunzipSync(Buffer.concat([d.update(b.subarray(52)), d.final()])), n = plain.readUInt32LE(0); let at = 4 + n; fs.mkdirSync(folder, { recursive: true });
  for (const [name, size] of JSON.parse(plain.toString('utf8', 4, at))) {
    const to = path.resolve(folder, name); if (!to.startsWith(path.resolve(folder) + path.sep)) throw Error('a name leaves the folder');
    fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, plain.subarray(at, at += size));
  }
}
module.exports = { seal, open };
if (require.main === module) { const [cmd, a, b] = process.argv.slice(2); if (cmd === 'seal') seal(a, b); else if (cmd === 'open') open(a, b); else throw Error('seal | open'); }
