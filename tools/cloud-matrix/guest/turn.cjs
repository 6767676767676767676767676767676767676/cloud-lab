// SPDX-License-Identifier: GPL-3.0-or-later
/* What a player sees between two lines. frames: [{ t, old: [bool], fresh: [bool] }], one per picture of the screen, or one per change of the page and of
   MeguLit's window: which letters of the line before, and which of the first letters of the line after, are to be seen from that moment on. */
'use strict';
const near = (a, b) => a[0] === b[0] && Math.abs(a[1] - b[1]) <= 3 && Math.abs(a[2] - b[2]) <= 3;
/* letters: [char, x, y, w, h]. The ones that stand in the same place before and after must never have left. Most of them did: the page goes on; few: it was turned */
function plan(before, after) {
  const stay = before.filter(a => after.some(b => near(a, b))), same = stay.length >= 2 && stay.length >= before.length * .6;
  return { same, old: same ? stay : before, fresh: after.filter(b => same ? !before.some(a => near(a, b)) : true).slice(0, 3) };
}
/* blinks: how often letters that stay were gone for a moment (two of them and a tenth of all, so that a cursor passing over one does not count) */
function blinks(frames) {
  const out = []; let open = null, up = false;
  for (const f of frames) {
    const gone = f.old.filter(v => !v).length, bad = gone >= 2 && gone >= f.old.length * .1;
    if (!bad) { if (open) { out.push({ ...open, ms: Math.round(f.t - open.t) }); open = null; } up = true; }
    else if (up) { open ||= { t: f.t, frames: 0, gone: 0, of: f.old.length }; open.frames++; open.gone = Math.max(open.gone, gone); }
  }
  return out; // gone until the end: not a blink, the letters did not stay
}
/* The page says itself how many letters it shows (n, from merge): a turn that empties it is over with the first letter after that, whichever it is. Most lines
   of a talk begin with the same bracket in the same place: it counted as a letter of the old line, and the box as empty until the third one came */
function swept(frames) {
  let up = false, from = null;
  for (const f of frames) { if (f.n === undefined) return null; if (f.n > 0) { if (from !== null) return { from, to: f.t }; up = true; } else if (up && from === null) from = f.t; }
  return null;
}
/* gap: from the first picture without the old line to the first one with a letter of the new line; null: one of the two was never seen */
function gap(frames) {
  const s = swept(frames); if (s) return Math.round(s.to - s.from);
  let last = -1; frames.forEach((f, i) => { if (f.old.length && f.old.filter(Boolean).length > f.old.length * .2) last = i; });
  if (last < 0 || last === frames.length - 1) return null; const from = frames[last + 1], i = frames.findIndex((f, k) => k > last && f.fresh.some(Boolean));
  return i < 0 ? null : Math.round(frames[i].t - from.t);
}
/* the moment the old line was gone */
function emptied(frames) { const s = swept(frames); if (s) return s.from; let last = -1; frames.forEach((f, i) => { if (f.old.filter(Boolean).length > f.old.length * .2) last = i; }); return frames[last + 1]?.t ?? 0; }
/* the moment the first letter of the new line stood there; 0: never seen */
function arrived(frames) { const s = swept(frames); if (s) return s.to; const from = emptied(frames); return frames.find(f => f.t >= from && f.fresh.some(Boolean))?.t ?? 0; }
/* the page's changes [{ t, g: letters }] and the window's [[t, shown, x, y, [l, t, r, b, ...] or null]] (region boxes, null: whole window) as frames */
function merge(states, windows, set) {
  const times = [...new Set([...states.map(s => s.t), ...windows.map(w => w[0])])].sort((a, b) => a - b), at = (list, t, of) => list.filter(x => of(x) <= t).pop() || list[0], from = states[0]?.t ?? 0;
  return times.filter(t => t >= from).map(t => {
    const s = at(states, t, x => x.t), w = at(windows, t, x => x[0]), open = a => { if (!w) return true; if (!w[1]) return false; const r = w[4]; if (!r) return true; const x = a[1] + a[3] / 2, y = a[2] + a[4] / 2; for (let k = 0; k < r.length; k += 4) if (x >= r[k] && y >= r[k + 1] && x < r[k + 2] && y < r[k + 3]) return true; return false; };
    const seen = a => open(a) && s.g.some(b => near(a, b)); return { t, n: s.g.filter(open).length, old: set.old.map(seen), fresh: [...set.fresh.map(seen), !set.same && s.g.some(b => open(b) && !set.old.some(a => near(a, b)))] }; // or any other new letter: a line may come and be followed by the next one while the script waits
  });
}
/* the part of a gap that is MeguLit's: by the logs where they tell; else all of it, and nobody knows whose: a pause the game makes before some lines only is not in the lines looked at with MeguLit closed */
const ours = t => t.clock?.given ? t.least ?? t.extra : t.gap === null || t.gap === undefined ? 0 : t.gap;
module.exports = { ours, plan, blinks, gap, emptied, arrived, merge };
