// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/* The first lines of each start judged on made-up records, no game: node --test tools/cloud-matrix/test/*.test.cjs */
const test = require('node:test'), assert = require('node:assert');
const { boxEmptied, starts, judgeable, wentOn, readBack } = require('../guest/firsts.cjs');
const good = text => ({ text, on: .2, bare: .01, part: .2, good: true });
const bad = text => ({ text, on: .01, bare: .2, part: .01, good: false });

test('S02: a first line that turned by itself before it was looked at says nothing', () => {
  const first = [good('風が吹いていた。'), good('その日、僕は駅にいた。')];
  // begun again: the subtitle went on while it was looked at, the next line was MeguLit's at once
  const reopen = [{ text: '風が吹いていた。', moved: true }, good('その日、僕は駅にいた。')];
  assert.strictEqual(starts({ first, reopen }).reopen, 1);
  // the same picture, the line still standing: it was not learned
  assert.strictEqual(starts({ first, reopen: [bad('風が吹いていた。'), good('その日、僕は駅にいた。')] }).reopen, 2);
  assert.strictEqual(wentOn('風が吹いていた。', 'その日、僕は駅にいた。'), true);
  assert.strictEqual(wentOn('風が', '風が吹いていた。'), false); // still typing
  assert.strictEqual(wentOn('風が吹いていた。', ''), false);
});

test('S20: after a load the reader is read again, a reader that did not answer is not the line', async () => {
  const saved = '扉の向こうで誰かが呼んでいる。';
  const looks = [{ text: '' /* no reader */ }, { text: '' }, { text: saved }];
  let n = 0; const probe = async () => looks[Math.min(n++, looks.length - 1)];
  const p = await readBack(probe, saved, 6000, async () => {});
  assert.strictEqual(p.text, saved);
  const other = await readBack(async () => ({ text: '別の行だ。' }), saved, 1200, async () => {});
  assert.strictEqual(other.text, '別の行だ。'); // gives up after its time, the caller calls it unread
  assert.strictEqual(starts({ load: [good(saved)] }).load, 1);
});

test('S01: saved at options, the empty box under them is not a line missed', () => {
  const empty = { text: 'どうする？', on: 0, bare: 0, part: 0, good: false, choice: true };
  const load = [empty, good('駅へ向かうことにした。')];
  assert.strictEqual(starts({ load }).load, 1);
  assert.deepStrictEqual(judgeable(load).map(l => l.text), ['駅へ向かうことにした。']);
  assert.strictEqual(starts({ load: [empty] }).load, null); // nothing to judge: left to the caller as not judged
  // an empty box without options, or options over a line with the original still there, are judged as before
  assert.strictEqual(starts({ load: [{ ...empty, choice: false }, good('駅へ向かうことにした。')] }).load, 2);
  assert.strictEqual(starts({ load: [{ ...bad('どうする？'), choice: true }, good('駅へ向かうことにした。')] }).load, 2);
});

test('S01: an empty message window is the engine saying so, never its silence', () => {
  const row = (s, line, n, more = '') => `2027-01-01T00:00:${s}.000Z ToMe_CHARS engine=krkr line=${line} hidden=${n ? 1 : 0} sw=800 sh=600 vx=0 vy=0 vw=0 vh=0 n=${n} rects=${n ? '1,2,3,4' : ''}${more} text=${n ? '雨が降る' : ''}`;
  const at = s => Date.parse(`2027-01-01T00:00:${s}.500Z`), log = [row('10', 1, 4), row('20', 1, 0), row('21', 9, 2, ' role=name'), row('30', 2, 4)].join('\r\n');
  assert.deepStrictEqual(['05', '10', '25', '30'].map(s => boxEmptied(log, at(s))), [false, false, true, false]); // nothing said yet, a line, emptied (a name is no line), the next line
  assert.strictEqual(boxEmptied('', at('30')), false);
});
