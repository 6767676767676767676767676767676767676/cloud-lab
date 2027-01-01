// SPDX-License-Identifier: GPL-3.0-or-later
/* From which line on MeguLit hid the original and drew in its place, for each time the story was begun: { first: [...], load, reopen, restart: [...] }, each a list of { text, good } in the
   order they were met; 0: not one; null: nothing seen that could tell. A line MeguLit never showed is missing from one list but may be in another: the one that knows most counts.
   A line that tells nothing is left out wherever it stands: one that went on by itself before it was looked at (moved), and an empty box under options (choice, nothing drawn either way). */
'use strict';
const same = (a, b) => a.length > 1 && b.length > 1 && (a.startsWith(b) || b.startsWith(a));
const MENU = /タイトル|ＰＬＡＹ|はじめから|つづきから|最初から|続きから|設定変更/; // the title's or the settings' own labels read as a line are not the story's first
const blank = l => l.on !== undefined && Math.max(l.on, l.bare || 0, l.part || 0) < .03;
const unknown = l => !l.good && (l.moved || l.choice && blank(l));
const judgeable = list => (list || []).filter(l => !unknown(l));
// the line on the screen is another one now: neither is the beginning of the other
const wentOn = (before, after) => !!before && !!after && !before.startsWith(after) && !after.startsWith(before);
// the saved line read back: the same, or one inside the other once it is longer than three letters
const onSaved = (saved, text) => text === saved || text.length > 3 && (saved.includes(text) || text.includes(saved));
// asks the reader again until the saved line is there or the time is up (a reader that did not answer reads as no line)
async function readBack(probe, saved, ms, sleep) { let p = await probe(); for (let i = 0; i < Math.ceil(ms / 400) && !onSaved(saved, p.text); i++) { await sleep(400); p = await probe(); } return p; }
function starts(all) {
  const old = [...(all.load || []), ...(all.reopen || []).slice(0, 1)].map(l => l.text);
  const gone = Object.fromEntries(Object.entries(all).map(([k, list]) => [k, new Set(list.filter(unknown).map(l => l.text))]));
  const runs = Object.fromEntries(Object.entries(all).map(([k, list]) => { let rest = judgeable(list).filter(l => l.good || !MENU.test(l.text));
    if (k === 'reopen') { let i = 0; while (i < rest.length && !rest[i].good && (blank(rest[i]) || old.includes(rest[i].text))) i++; rest = rest.slice(i); } // left over from before the title
    return [k, rest]; })), out = {};
  for (const [name, list] of Object.entries(runs)) {
    if (!list.length) { out[name] = null; continue; }
    const i = list.findIndex(l => l.good); if (i < 0) { out[name] = 0; continue; }
    out[name] = Math.max(...['first', 'restart', 'reopen'].includes(name) ? ['first', 'restart', 'reopen'].map(k => (runs[k] || []).filter(l => !gone[name].has(l.text)).findIndex(l => same(l.text, list[i].text))) : [i], i) + 1;
  }
  return out;
}
/* Did the game itself empty its message window, and has it set nothing in it since? `log` is MeguLit's engine-draw.log, `at` the moment. Only the
   engine's own word for it counts: a line it set and never took away, or an engine that says nothing, is no empty window */
function boxEmptied(log, at) {
  let last = null;
  for (const row of String(log || '').split(/\r?\n/)) { const m = /^(\S+Z) ToMe_CHARS engine=\S+ line=-?\d+ .*? n=(\d+) rects=\S*(.*?) text=/.exec(row); if (!m || /\brole=/.test(m[3])) continue; if (Date.parse(m[1]) > at) break; last = +m[2]; }
  return last === 0;
}
module.exports = { boxEmptied, starts, judgeable, wentOn, onSaved, readBack };
