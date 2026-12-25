// SPDX-License-Identifier: GPL-3.0-or-later
/* From which line on MeguLit hid the original and drew in its place, for each time the story was begun: { first: [...], load, reopen, restart: [...] }, each a list of { text, good } in the
   order they were met; 0: not one; null: nothing seen that could tell. A line MeguLit never showed is missing from one list but may be in another: the one that knows most counts. */
'use strict';
const same = (a, b) => a.length > 1 && b.length > 1 && (a.startsWith(b) || b.startsWith(a));
const MENU = /タイトル|ＰＬＡＹ|はじめから|つづきから|最初から|続きから|設定変更/; // the title's or the settings' own labels read as a line are not the story's first
const blank = l => l.on !== undefined && Math.max(l.on, l.bare || 0, l.part || 0) < .03;
function starts(all) {
  const old = [...(all.load || []), ...(all.reopen || []).slice(0, 1)].map(l => l.text);
  const runs = Object.fromEntries(Object.entries(all).map(([k, list]) => { let rest = list.filter(l => l.good || !MENU.test(l.text));
    if (k === 'reopen') { let i = 0; while (i < rest.length && !rest[i].good && (blank(rest[i]) || old.includes(rest[i].text))) i++; rest = rest.slice(i); } // left over from before the title
    return [k, rest]; })), out = {};
  for (const [name, list] of Object.entries(runs)) {
    if (!list.length) { out[name] = null; continue; }
    const i = list.findIndex(l => l.good); if (i < 0) { out[name] = 0; continue; }
    out[name] = Math.max(...['first', 'restart', 'reopen'].includes(name) ? ['first', 'restart', 'reopen'].map(k => (runs[k] || []).findIndex(l => same(l.text, list[i].text))) : [i], i) + 1;
  }
  return out;
}
module.exports = { starts };
