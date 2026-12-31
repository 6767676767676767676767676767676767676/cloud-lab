// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/* node sample.cjs <MeguLit> <pack root>: what the word card shows for common words, for a person to read through. */
const path = require('node:path'); const [, , repo, root] = process.argv;
process.env.MEGULIT_ROOT = process.env.MEGULIT_WORK = path.resolve(root);
const { StudyLearning } = require(path.resolve(repo, 'services/study-learning.cjs')), s = new StudyLearning(path.resolve(root));
const words = {
  en: 'interesting building issue run running went get take set make time people way day man thing life hand part place case week company system question work government number night point home water room mother area money story fact month right study book eye job word business side kind head house service friend father power hour game line point believe live stand name end member law car city community name president team minute idea body information back parent face others level office door health person art war history party result change morning reason research girl guy moment air teacher force education actually really maybe please sorry okay love hate want need think know feel light bright kill dead spring bank bear match kick fine mean like well just the of and to that can\'t would gonna'.split(' '),
  ko: '사랑 먹었어요 갔어요 학교 미안해요 하늘 괜찮아 진짜'.split(' '), zh: '银行 銀行 喜欢 不好意思 行 干 得 着 的 重 长 地'.split(' ')
};
for (const [lang, list] of Object.entries(words)) for (const w of list) {
  const r = s.request('lookup_exact', { text: w, start: 0, end: [...w].length }, lang, 'zh');
  console.log(`\n## ${lang} ${w} → ${r.morphology.base} [${r.reading}] ${r.entries.length} 条`);
  for (const e of r.entries.slice(0, 3)) console.log(`  ${e.source} ${e.pos.join('')}: ${e.definitions.slice(0, 4).join(' ‖ ').slice(0, 420)}`);
}
// What the packs hold: no traditional characters left in Chinese glosses, and no reading order surprises.
s.close();
(async () => {
  const { DatabaseSync } = require('node:sqlite'), { hans } = require(path.resolve(repo, 'services/chinese-script.cjs'));
  const db = new DatabaseSync(path.join(root, 'runtime/dictionaries/study/en/study.sqlite'), { readOnly: true }), left = []; let n = 0;
  const see = async t => { n++; if (await hans(t) !== t || / \/\S/.test(t)) left.push(t); };
  for (const r of db.prepare("SELECT source,data FROM entries WHERE source IN ('enwiktionary','zhwiktionary','common')").iterate()) for (const d of JSON.parse(r.data).definitions) for (const t of r.source === 'zhwiktionary' ? [d] : [].concat(d.zh || [])) await see(t);
  for (const r of db.prepare('SELECT words FROM equivalents').iterate()) for (const t of JSON.parse(r.words)) await see(t);
  console.log(`\n## Chinese glosses ${n}, still traditional ${left.length}`, left.slice(0, 40).join(' | '));
})();
