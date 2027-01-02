// SPDX-License-Identifier: GPL-3.0-or-later
/* This branch only: where MeguLit's strict RealLive reader (engine/src/reallive/mod.rs, the same steps here) gives a scenario up: the command, and the bytes there */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const lead = b => (b >= 0x81 && b <= 0x9f) || (b >= 0xe0 && b <= 0xfc);
function walk(B) {
  let at = 0, last = '', step = ''; const stop = why => { throw Object.assign(Error(why), { at, last, step }); };
  const peek = () => B[at], take = n => { if (at + n > B.length) stop('end'); const s = B.subarray(at, at + n); at += n; return s; }, eat = c => { if (peek() !== c) stop('want ' + String.fromCharCode(c)); at++; };
  const variable = () => { eat(0x24); const t = take(1)[0]; if (t === 0xff) take(4); else if (t !== 0xc8) group(0x5b, 0x5d); };
  const expression = () => { for (;;) { while (peek() === 0x5c) take(2); if (peek() === 0x24) variable(); else if (peek() === 0x28) group(0x28, 0x29); else stop('expression'); if (peek() !== 0x5c) return; } };
  const quoted = () => { eat(0x22); while (peek() !== 0x22) { if (at >= B.length) stop('quote'); if (peek() === 0x5c && B[at + 1] === 0x22) take(2); else take(lead(peek()) ? 2 : 1); } at++; };
  const group = (o, c) => { eat(o); while (peek() !== c) { const b = peek(); if (b === undefined) stop('group'); if (b === 0x24) variable(); else if (b === 0x28) group(0x28, 0x29); else if (b === 0x22) quoted(); else if (b === 0x0a) take(3); else if (b === 0x5c || (b === 0x61 && B[at + 1] < 32) || lead(b)) take(2); else take(1); } at++; };
  const text = () => { const from = at; for (;;) { const b = peek(); if (b === undefined || b === 0 || b === 0x23 || b === 0x24 || b === 0x0a || b === 0x40 || b === 0x21) break; if (b === 0x22) quoted(); else if (b < 32) stop('control in text'); else take(lead(b) ? 2 : 1); }
    try { new TextDecoder('shift_jis', { fatal: true }).decode(B.subarray(from, at)); } catch { stop('not shift-jis'); } };
  const args = () => { if (peek() === 0x28) group(0x28, 0x29); };
  while (at < B.length) { const b = peek(); step = at;
    if (b === 0 || b === 0x2c) at++; else if (b === 0x0a || b === 0x40 || b === 0x21) take(3); else if (b === 0x24) expression(); else if (b === 0x23) {
      const h = take(8), kind = h[1], m = h[2], op = h.readUInt16LE(3), n = h.readUInt16LE(5); last = [kind, m, op, n, h[7]].join(',');
      if (kind === 0 && (m === 1 || m === 5 || m === 6)) { const k = m + ':' + op;
        if (/^(1:[05]|[56]:[15])$/.test(k)) take(4); else if (/^(1:(1|2|6|7|16)|5:[267]|6:(0|2|6|7|16))$/.test(k)) { args(); take(4); } else if ([3, 4, 8, 9].includes(op)) { expression(); eat(0x7b); for (let i = 0; i < n; i++) { if (op === 4 || op === 9) group(0x28, 0x29); take(4); } eat(0x7d); } else args(); }
      else if (kind === 0 && m === 2 && (op < 4 || op === 16)) { args(); eat(0x7b); if (peek() === 0x0a) take(3); for (let i = 0; i < n; i++) { while (peek() === 0x2c) at++; if (peek() === 0x28) group(0x28, 0x29); text(); eat(0x0a); take(2); } while (peek() === 0x0a) take(3); eat(0x7d); }
      else args(); }
    else text(); }
}
module.exports = function script(dir, out, log) {
  const R = require(path.join(path.resolve(process.argv[3]), 'services/original-engines/reallive.cjs')), rows = [];
  for (const s of R.engine.scenes(dir)) { let c = s.read(); const end = Buffer.concat([Buffer.from([0x82, 0x72, 0x82, 0x85, 0x82, 0x85, 0x82, 0x8e, 0x82, 0x64, 0x82, 0x8e, 0x82, 0x84]), Buffer.alloc(32, 0xff), Buffer.from([0])]); if (c.length > 47 && c.subarray(-47).equals(end)) c = c.subarray(0, -47);
    try { walk(c); } catch (e) { rows.push({ scene: s.name, size: c.length, at: e.at, why: e.message, last: e.last, step: c.subarray(e.step, Math.min(e.at, e.step + 24)).toString('hex'), before: c.subarray(Math.max(0, e.at - 24), e.at).toString('hex'), here: c.subarray(e.at, e.at + 24).toString('hex') }); } }
  log('gave up', rows.length); fs.writeFileSync(path.join(out, 'shape.json'), JSON.stringify(rows, null, 1));
};
