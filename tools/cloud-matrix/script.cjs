// SPDX-License-Identifier: GPL-3.0-or-later
/* This branch only: the shape of a RealLive archive as MeguLit's reader sees it: counts, versions, lengths, whether a key was found. No text, no key */
'use strict';
const fs = require('node:fs'), path = require('node:path');
module.exports = function script(dir, out, log) {
  const APP = path.resolve(process.argv[3]), at = n => require(path.join(APP, 'services/original-engines', n)), R = at('reallive.cjs'), K = {};
  const say = (k, v) => { K[k] = v; log('shape', k, JSON.stringify(v)); }, safe = (k, f) => { try { say(k, f()); } catch (e) { say(k + '!', String(e.stack).split('\n').slice(0, 3).join(' | ').slice(0, 400)); } };
  const file = R.engine.sources(dir)[0]; if (!file) return say('no file', fs.readdirSync(dir).length);
  const b = fs.readFileSync(file), list = R.index(b), heads = {}, codes = [], up = k => heads[k] = (heads[k] || 0) + 1; say('file', [b.length, list.length, R.keyFor(dir)]);
  for (const e of list) { const raw = b.subarray(e.offset, e.offset + e.length), h = R.header(raw); up(h ? String(h.version) : 'none:' + [0, 4, 8, 12, 32, 36, 40].map(i => raw.length > i + 4 ? raw.readInt32LE(i) : '-').join(','));
    if (h) try { codes.push(R.decompress(raw.subarray(h.at, h.at + h.clen), h.dlen, null)); } catch (x) { up('bad ' + x.message); } }
  say('heads', Object.fromEntries(Object.entries(heads).slice(0, 12))); say('unpacked', [codes.length, codes.reduce((n, d) => n + d.length, 0), codes.filter(d => d.length > 512).length]);
  safe('ownKey', () => !!R.ownKey(codes.filter(d => d.length > 256)));
  /* how sure every byte of a second key is, in each part: a title may have several keys */
  safe('parts', () => { const all = new Float64Array(256).fill(.5); let n = 128; for (const d of codes) for (let i = 640; i < d.length; i++) { all[d[i]]++; n++; } const cost = all.map(v => Math.log(v / n));
    return [[0, 128], [128, 256], [256, 384], [384, 512], [512, 528], [528, 640]].map(([from, to]) => { const sure = []; let plain = 0; for (let p = 0; p < 16; p++) { const c = new Float64Array(256); for (const d of codes) for (let i = from + p; i < to && i < d.length; i += 16) c[d[i]]++; const l = Array.from({ length: 256 }, (_, k) => { let s = 0; for (let v = 0; v < 256; v++) if (c[v]) s += c[v] * cost[v ^ k]; return [s, k]; }).sort((x, y) => y[0] - x[0]); sure.push(Math.round(l[0][0] - l[1][0])); if (!l[0][1]) plain++; } return { from, sure, plain }; }); });
  let scenes = []; safe('scenes', () => { scenes = R.engine.scenes(dir); const t = scenes.map(s => s.read()), p = t.map(c => { try { return R.parse(c).lines.length; } catch { return -1; } }); return { n: scenes.length, empty: t.filter(c => !c.length).length, lines: p.reduce((a, v) => a + Math.max(0, v), 0), failed: p.filter(v => v < 0).length, top: [...p].sort((a, b) => b - a).slice(0, 6) }; });
  safe('model', () => { const m = R.semanticScenes(dir, APP); return { n: m.length, keys: Object.keys(m[0] || {}), sizes: m.slice(0, 5).map(s => JSON.stringify(s).length) }; });
  /* each scenario alone through the strict reader: which ones it gives up on, and what it says */
  const rust = at('rust-reader.cjs'), frame = at('write-frame.cjs'), ini = file.replace(/[^\\/]+$/, 'Gameexe.ini'), why = {};
  for (const s of scenes.slice(0, 80)) { let k; try { const m = rust.extract(APP, (w, o) => { const i = path.join(w, 'one.bin'), f = fs.openSync(i, 'w'); try { frame(f, fs.existsSync(ini) ? fs.readFileSync(ini) : Buffer.alloc(0)); frame(f, Buffer.from(s.name)); frame(f, s.read()); } finally { fs.closeSync(f); } return ['parse', 'reallive', i, o]; }); k = m.length ? 'ok' : 'nothing'; } catch (e) { k = String(e.message).replace(/[^\x20-\x7e]/g, '?').slice(0, 160); } why[k] = (why[k] || 0) + 1; }
  say('one by one', why); fs.writeFileSync(path.join(out, 'shape.json'), JSON.stringify(K, null, 1));
};
