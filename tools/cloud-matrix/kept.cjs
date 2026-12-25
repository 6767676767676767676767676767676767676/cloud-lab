// SPDX-License-Identifier: GPL-3.0-or-later
// A sample taken once from its own site is kept in this repository's cache, so that a closed site does not stop a run and is not asked again.
// Always encrypted: pull requests of a fork can read the caches of a public repository. The cache's name has the number and a keyed hash, not the file's own.
//   node kept.cjs key S01            prints key=<name of the cache>, empty for a sample that is not kept (keep and sha256 in the list)
//   node kept.cjs seal <file> <to> | open <file> <to>      passphrase in CLOUD_MATRIX_KEY; a stream, the files are big
'use strict';
const fs = require('node:fs'), crypto = require('node:crypto'), { pipeline } = require('node:stream/promises');
const MAGIC = Buffer.from('MGLKEPT\0'), pass = () => { const p = process.env.CLOUD_MATRIX_KEY; if (!p || p.length < 24) throw Error('CLOUD_MATRIX_KEY is not set'); return p; };
function name(s) { return s.keep && s.sha256 ? `sample-${s.id}-${crypto.createHmac('sha256', pass()).update(s.sha256).digest('hex').slice(0, 20)}` : ''; }
async function seal(file, to) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', crypto.scryptSync(pass(), salt, 32), iv);
  fs.writeFileSync(to, Buffer.concat([MAGIC, salt, iv])); await pipeline(fs.createReadStream(file), c, fs.createWriteStream(to, { flags: 'a' })); fs.appendFileSync(to, c.getAuthTag());
}
async function open(file, to) {
  const size = fs.statSync(file).size, fd = fs.openSync(file, 'r'), head = Buffer.alloc(36), tag = Buffer.alloc(16); fs.readSync(fd, head, 0, 36, 0); fs.readSync(fd, tag, 0, 16, size - 16); fs.closeSync(fd);
  if (!head.subarray(0, 8).equals(MAGIC)) throw Error('not a kept sample');
  const d = crypto.createDecipheriv('aes-256-gcm', crypto.scryptSync(pass(), head.subarray(8, 24), 32), head.subarray(24, 36)); d.setAuthTag(tag);
  await pipeline(fs.createReadStream(file, { start: 36, end: size - 17 }), d, fs.createWriteStream(to));
}
module.exports = { name, seal, open };
if (require.main === module) (async () => {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === 'key') console.log('key=' + name(require('./samples.cjs').samples().find(s => s.id === a))); else if (cmd === 'seal') await seal(a, b); else if (cmd === 'open') await open(a, b); else throw Error('key | seal | open');
})().catch(e => { console.error(e.message); process.exit(1); });
