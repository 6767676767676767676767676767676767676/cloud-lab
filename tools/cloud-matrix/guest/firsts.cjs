// SPDX-License-Identifier: GPL-3.0-or-later
/* From which line on MeguLit hid the original and drew in its place, for each time the story was begun: { first: [...], reopen: [...], restart: [...] },
   each a list of { text, good } in the order they were met. A line MeguLit never showed is missing from one list but may be in another: the one that knows most counts. */
'use strict';
const same = (a, b) => a.length > 1 && b.length > 1 && (a.startsWith(b) || b.startsWith(a));
const MENU = /タイトル|ＰＬＡＹ|はじめから|つづきから|最初から|続きから/; // the title's own labels read as a line are not the story's first
function starts(all) {
  const runs = Object.fromEntries(Object.entries(all).map(([k, list]) => [k, list.filter(l => l.good || !MENU.test(l.text))])), out = {};
  for (const [name, list] of Object.entries(runs)) {
    const i = list.findIndex(l => l.good); if (i < 0) { out[name] = 0; continue; } // 0: not one
    out[name] = Math.max(...Object.values(runs).map(other => other.findIndex(l => same(l.text, list[i].text))), i) + 1;
  }
  return out;
}
module.exports = { starts };
