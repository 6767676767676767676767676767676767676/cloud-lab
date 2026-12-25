// SPDX-License-Identifier: GPL-3.0-or-later
// The sample list lives in the Actions secret CLOUD_MATRIX_SAMPLES (base64 of gzipped JSON), never in the repository or a log.
//   node samples.cjs plan "S01-S04,S09" | all     prints the job matrix: numbers only
'use strict';
const zlib = require('node:zlib');
function samples(env = process.env) { if (!env.CLOUD_MATRIX_SAMPLES) throw Error('CLOUD_MATRIX_SAMPLES is not set'); return JSON.parse(zlib.gunzipSync(Buffer.from(env.CLOUD_MATRIX_SAMPLES, 'base64'))); }
function plan(wanted, list) {
  const ids = list.map(s => s.id), out = new Set(), at = id => { const i = ids.indexOf(id.toUpperCase()); if (i < 0) throw Error('no sample ' + id); return i; };
  if (/^\s*(all)?\s*$/i.test(wanted)) return ids.filter((_, i) => !list[i].off);
  for (const part of wanted.split(/[\s,]+/).filter(Boolean)) {
    const m = /^(S\d+)(?:-(S\d+))?$/i.exec(part); if (!m) throw Error('sample range: S01-S04,S09 or all');
    const a = at(m[1]), b = m[2] ? at(m[2]) : a; for (let i = a; i <= b; i++) if (a === b || !list[i].off) out.add(ids[i]);
  }
  return [...out];
}
module.exports = { samples, plan };
if (require.main === module) { if (process.argv[2] !== 'plan') throw Error('plan <range>'); console.log(JSON.stringify(plan(process.argv[3] || '', samples()))); }
