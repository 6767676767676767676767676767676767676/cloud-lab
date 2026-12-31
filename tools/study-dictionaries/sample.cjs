// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/* node sample.cjs <MeguLit> <pack root>: what the word card shows for common words, for a person to read through. */
const path = require('node:path'); const [, , repo, root] = process.argv;
process.env.MEGULIT_ROOT = process.env.MEGULIT_WORK = path.resolve(root);
const { StudyLearning } = require(path.resolve(repo, 'services/study-learning.cjs')), s = new StudyLearning(path.resolve(root));
const words = {
  en: 'issue run running went get take set make time people way day man thing life hand part place case week company system question work government number night point home water room mother area money story fact month right study book eye job word business side kind head house service friend father power hour game line end member law car city community name president team minute idea body information back parent face others level office door health person art war history party result change morning reason research girl guy moment air teacher force education actually really maybe please sorry okay love hate want need think know feel light bright kill dead spring bank bear match kick fine mean like well just the of and to that can\'t would gonna'.split(' '),
  ko: '사랑 먹었어요 갔어요 학교 미안해요 하늘 괜찮아 진짜'.split(' '), zh: '银行 銀行 喜欢 不好意思 行 干'.split(' ')
};
for (const [lang, list] of Object.entries(words)) for (const w of list) {
  const r = s.request('lookup_exact', { text: w, start: 0, end: [...w].length }, lang, 'zh');
  console.log(`\n## ${lang} ${w} → ${r.morphology.base} [${r.reading}] ${r.entries.length} 条`);
  for (const e of r.entries.slice(0, 3)) console.log(`  ${e.source} ${e.pos.join('')}: ${e.definitions.slice(0, 4).join(' ‖ ').slice(0, 420)}`);
}
s.close();
