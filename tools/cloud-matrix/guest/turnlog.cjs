// SPDX-License-Identifier: GPL-3.0-or-later
/* What the game itself did during one turn of the page, from MeguLit's own logs: when the old line was taken down, when the text of the new one came,
   when the game first drew a letter of it. The box MeguLit left empty beyond the game's own is then ours. */
'use strict';
const fs = require('fs'), path = require('path');
const stamp = l => { const m = /^(?:\{"at":")?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3})/.exec(l); return m ? Date.parse(m[1] + 'Z') : 0; };
function read(dir, most = 4 << 20) { // the end of a long log is enough right after the turn
  const out = [];
  for (const f of fs.readdirSync(dir).filter(f => /^(hook-(diagnostics|events).*|engine-draw)\.log$/.test(f))) { const p = path.join(dir, f), size = fs.statSync(p).size, n = Math.min(size, most), b = Buffer.alloc(n), fd = fs.openSync(p, 'r'); fs.readSync(fd, b, 0, n, size - n); fs.closeSync(fd);
    for (const l of b.toString('utf8').split('\n')) { const t = stamp(l); if (t) out.push([t, l]); } }
  return out.sort((a, b) => a[0] - b[0]);
}
/* line: the new sentence; from, to: where to look. 0: not in the logs. Names and readings may stand between its letters there, so any four in a row near its start will do */
function clock(rows, line, from, to) {
  const text = line.replace(/\s/g, ''), keys = [0, 1, 2, 3, 4, 6].map(i => text.slice(i, i + 4)).filter((k, i) => k.length === 4 || !i && k.length > 1), out = { cleared: 0, given: 0, drawn: 0, placed: 0 };
  const near = rows.filter(([t]) => t >= from && t <= to).map(([t, l]) => [t, l, l.replace(/[\s　]/g, '')]), key = keys.find(k => near.some(r => r[2].includes(k))); if (!key) return out;
  const typed = l => !/ par id=.* raw=(?:00(?:8140|0020|3000))+\s*$/.test(l) /* N2System sets an empty row (one wide space) before the line */ && /ToMe_DRAWRUN .*(ev=g |typing=| par id=\d+ | body=\d+ .*pen=\S+ text=.\s*$)/u.test(l); let first = 0; // engines that say so letter by letter
  for (const [t, l, flat] of near) { const has = flat.includes(key);
    if (!out.given && /cleared by the game|ev=gone| cleared=/.test(l)) { out.cleared = t; if (first < t - 5) first = 0; /* MeguLit notes the clear a moment after the engine did, and the next line may have begun by then */ } if (!out.placed && !first && typed(l) && t >= out.cleared) first = t;
    if (has && !out.given) out.given = t; if (!out.given) continue;
    if (!out.drawn && (has && /ToMe_(DRAWRUN|CHARS|UNITYLINE|NSCRIPTER_POS)/.test(l) && !/ev=msg/.test(l) || typed(l))) out.drawn = t;
    if (!out.placed && /placement placed/.test(l)) out.placed = t; }
  if (first && out.cleared && first < out.drawn) { out.drawn = first; out.given = Math.min(out.given, first); }
  return out;
}
/* gap: how long MeguLit's box was empty, from the moment `from`. game: how much of it the game had nothing either; extra: the rest. `least` counts from the
   first letter the game drew, `extra` from the moment its text was known: an engine may report a line only once it is all typed, so the truth lies between */
function share(gap, from, c) {
  if (!c.given) return null; const part = t => Math.max(0, Math.min(gap, Math.round(from + gap - t)));
  return { game: gap - part(c.given), extra: part(c.given), least: c.drawn ? part(c.drawn) : null };
}
/* the game took the line down in between: the next one is another line, whatever its first letters are */
const cleared = (rows, from, to) => rows.some(([t, l]) => t >= from && t <= to && /cleared by the game|ev=gone/.test(l));
module.exports = { cleared, read, clock, share };
