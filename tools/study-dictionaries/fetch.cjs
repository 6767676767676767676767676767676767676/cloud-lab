// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/* node fetch.cjs <study-dictionary-sources.json> <folder> [kept]: takes every source from an earlier run's
   files or downloads it, prints what arrived beside its pin and
   fails when any differs. The build verifies the pins again; nothing here can loosen them. */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), zlib = require('node:zlib');
const { spawnSync } = require('node:child_process');
const [, , list, folder, kept] = process.argv, pins = JSON.parse(fs.readFileSync(list, 'utf8'));
fs.mkdirSync(folder, { recursive: true });
(async () => {
  const report = {}; let differ = 0;
  for (const [name, pin] of Object.entries(pins).sort((a, b) => a[1].size - b[1].size)) {
    const file = path.join(folder, name);
    const old = kept && fs.existsSync(kept) ? fs.readdirSync(kept).map(d => path.join(kept, d, name)).find(f => fs.existsSync(f) &&
      fs.statSync(f).size === pin.size && crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === pin.sha256) : '';
    if (old) { fs.copyFileSync(old, file); report[name] = { ...pin, same: true, kept: true }; console.log('kept  ', name); continue; }
    // These two are taken by hand only: MDBG does not allow scripts, and both change every few days.
    if (name === 'cedict.gz' || name === 'en-zh.jsonl') { console.error('no kept copy of ' + name + ' matches its pin; it is not downloaded by script'); process.exit(1); }
    const r = spawnSync('curl', ['-fsSL', '--compressed', '--retry', '4', '--retry-delay', '5', '--retry-all-errors', '--connect-timeout', '30', '--speed-limit', '1000', '--speed-time', '60', '-A', 'dictionary-build', '-o', file, pin.url], { stdio: 'inherit' });
    if (r.status) { console.error(name + ' did not arrive (curl ' + r.status + '); start the run again'); process.exit(1); }
    const hash = crypto.createHash('sha256'); for await (const c of fs.createReadStream(file)) hash.update(c);
    const got = { size: fs.statSync(file).size, sha256: hash.digest('hex') }, same = got.size === pin.size && got.sha256 === pin.sha256;
    if (!same) differ++;
    report[name] = { ...got, same }; console.log(same ? 'same  ' : 'DIFFER', name, got.size, got.sha256);
  }
  fs.writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 1));
  if (fs.existsSync(path.join(folder, 'cedict.gz'))) {
    const rows = zlib.gunzipSync(fs.readFileSync(path.join(folder, 'cedict.gz'))).toString('utf8').split(/\r?\n/);
    console.log(rows.filter(r => r.startsWith('#')).join('\n'));
    console.log('entries', rows.filter(r => r && r[0] !== '#').length, 'unreadable', rows.filter(r => r && r[0] !== '#' && !/^(\S+) (\S+) \[([^\]]+)\] \/(.+)\/\s*$/.test(r)).length);
  }
  if (differ) { console.error(differ + ' source(s) differ from the pins: review licence, format and senses, then update the list in MeguLit'); process.exit(1); }
})();
