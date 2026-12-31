// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/* node zip.cjs <study folder> <out> <version>: one zip per language, its files at the top, and packs.json with the sizes. */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const [, , from, out, version] = process.argv; fs.mkdirSync(out, { recursive: true }); const to = path.resolve(out), packs = {};
console.log('| pack | zip | unpacked | words |\n|---|---|---|---|');
for (const lang of fs.readdirSync(from).sort()) {
  const dir = path.join(from, lang), files = fs.readdirSync(dir).sort(), name = `MeguLit-study-${lang}-v${version}.zip`, zip = path.join(to, name);
  for (const f of files) fs.utimesSync(path.join(dir, f), new Date(946684800000), new Date(946684800000));
  execFileSync('zip', ['-9', '-X', '-q', zip, ...files], { cwd: dir, env: { ...process.env, TZ: 'UTC' } });
  const data = fs.readFileSync(zip), unpacked = files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0), pack = JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'));
  packs['study-' + lang] = { file: name, version, contract: pack.contract, size: data.length, unpacked, sha256: crypto.createHash('sha256').update(data).digest('hex').toUpperCase(), files };
  console.log(`| ${lang} | ${(data.length / 1e6).toFixed(1)} MB | ${(unpacked / 1e6).toFixed(1)} MB | ${JSON.stringify(pack.words)} |`);
  const db = new DatabaseSync(path.join(dir, 'study.sqlite'), { readOnly: true });
  try { for (const r of db.prepare('SELECT name,sum(pgsize) AS n FROM dbstat GROUP BY name ORDER BY n DESC').all()) console.log(`<!-- ${lang} table ${r.name} ${(r.n / 1e6).toFixed(1)} MB -->`); } catch { /* no dbstat in this build */ }
  for (const r of db.prepare('SELECT source,count(*) AS n,sum(length(CAST(data AS BLOB))) AS b FROM entries GROUP BY source').all()) console.log(`<!-- ${lang} ${r.source} ${r.n} rows ${(r.b / 1e6).toFixed(1)} MB -->`);
  db.close();
}
fs.writeFileSync(path.join(to, 'packs.json'), JSON.stringify(packs, null, 1) + '\n');
