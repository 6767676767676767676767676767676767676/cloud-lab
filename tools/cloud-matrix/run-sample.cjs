// SPDX-License-Identifier: GPL-3.0-or-later
/* One work on one cloud machine, the way a player does it: add the program to the library, start it in learning mode, play to
   the dialogue, and look. Everything about the work stays in the result folder (sealed before upload); stdout carries only
   the sample number and step names.
     node run-sample.cjs <sample number> <MeguLit folder> <result folder>
   What decides: pictures. The numbers here (share of standing-out pixels where the reader says its characters are) only sort
   the results; every picture they were taken from is kept for a person to look at. */
'use strict';
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto'), readline = require('node:readline');
const { cdp, svc } = require('./guest/mrig.cjs');
const installshield = require('./installshield.cjs');
const [id, appArg, outArg] = process.argv.slice(2), APP = path.resolve(appArg), OUT = path.resolve(outArg), GAMES = path.resolve(APP, '..', 'games', id);
try { const at = path.join(APP, 'services'), f = path.join(at, 'server.cjs'), was = fs.readFileSync(f, 'utf8'); fs.copyFileSync(path.join(__dirname, 'guest', 'svc.cjs'), path.join(at, 'svc.cjs')); if (!was.startsWith('require')) fs.writeFileSync(f, "require('./svc.cjs')(require('path').join(__dirname, '..', 'logs'));\n" + was); } catch (e) { console.log('svc', e.message); } // this branch only
const S = require('./samples.cjs').samples().find(s => s.id === id);
S.marks = true; // this branch only: what the page did during every turn
for (const k of Object.keys(process.env)) if (/^CLOUD_MATRIX_/.test(k)) delete process.env[k]; // nothing started from here inherits them
fs.mkdirSync(OUT, { recursive: true });
const started = Date.now(), LIMIT = Math.max(S.minutes || 0, 26) * 60000; let clock = started; const left = () => LIMIT - (Date.now() - clock); // the download does not count
const logFile = fs.createWriteStream(path.join(OUT, 'run.log'));
const log = (...a) => logFile.write(((Date.now() - started) / 1000).toFixed(1) + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n');
let now = ''; const say = step => { ruled(); steps.push([step, Date.now()]); now = step; log('##', step); console.log(id, step); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* The same invariants for every engine (guest/reading-rules.cjs: core/reading-rules.cjs of MeguLit), read off MeguLit's own logs after every step, before the logs are
   rotated away. A finding belongs to the step it happened in; it carries no text */
const steps = [], rules = require('./guest/reading-rules.cjs'), told = new Set();
function ruled() {
  const at = path.join(APP, 'logs'); if (!fs.existsSync(path.join(at, 'hook-events.log'))) return;
  try {
    const logs = { cut: [] }; for (const f of rules.LOGS) { const parts = ['.log.previous', '.log'].map(e => path.join(at, f + e)).filter(p => fs.existsSync(p)).map(p => fs.readFileSync(p, 'utf8')); logs[f] = parts.join('\n'); if (parts.length > 1) logs.cut.push(f); }
    const { findings, checked } = rules.run(logs); R.rules ||= { findings: [], checked: {} };
    for (const [k, v] of Object.entries(checked)) R.rules.checked[k] = Math.max(v, R.rules.checked[k] || 0);
    for (const f of findings) { const key = f.at + f.rule + f.mechanism; if (told.has(key)) continue; told.add(key); const t = Date.parse(f.at), step = steps.filter(s => s[1] <= t).pop()?.[0] || ''; R.rules.findings.push({ step, ...f }); log('rule', step, f); }
  } catch (e) { log('rules', e.message); }
}
const R = { id, engine: S.engine, verdict: '', reasons: [], steps: {}, lines: [], choices: [], shots: [] };
const save = () => fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 1));
const why = (code, detail = '') => { if (!R.reasons.some(r => r.code === code)) R.reasons.push({ code, detail: String(detail).slice(0, 300) }); log('!!', code, detail); };
class Stop extends Error { constructor(code, detail) { super(code); this.code = code; this.detail = detail; } }

/* ---- the desktop ---- */
let deskProc, answers = [];
function deskStart() { deskProc = cp.spawn(path.join(__dirname, 'guest', 'desk.exe'), { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); readline.createInterface({ input: deskProc.stdout }).on('line', l => answers.shift()?.(JSON.parse(l))); }
const desk = (...a) => new Promise((r, j) => { const t = setTimeout(() => j(Error('desk ' + a[0] + ': no answer')), 60000); answers.push(v => { clearTimeout(t); v.error ? j(Error('desk ' + a[0] + ': ' + v.error)) : r(v.ok); }); deskProc.stdin.write(a.join('\t') + '\n'); if (tape && /^(click|key|hold|move|wheel)$/.test(a[0])) tape.push({ t: Date.now(), a, client }); });
let tape = null, client = null; // everything pressed in the game, to be pressed again in the same game without MeguLit
let n = 0;
async function shot(name, { box = null, max = 0, frame = 'now' } = {}) {
  if (frame === 'now') await desk('grab', 'now');
  const f = String(++n).padStart(3, '0') + '-' + name + '.jpg', b = box || [0, 0, 9999, 9999];
  await desk('save', frame, path.join(OUT, f), ...b, max); R.shots.push(f); return f;
}
const roots = [GAMES, path.join(path.parse(GAMES).root, 'MeguLit-Shadow')], // the second: where MeguLit starts a web game from
   inside = p => p && roots.some(r => p.toLowerCase().startsWith(r.toLowerCase() + path.sep)); // a setup program adds the folder it installed to
async function game() { const g = (await desk('wins')).filter(w => inside(w.path) && !w.min && w.client[2] >= 300 && w.client[3] >= 200 && w.cls !== '#32770').sort((a, b) => b.client[2] * b.client[3] - a.client[2] * a.client[3])[0] || null; if (g) client = g.client; return g; }
function alive() { try { return cp.execFileSync('powershell', ['-NoProfile', '-Command', "Get-Process | Where-Object Path | ForEach-Object Path"], { encoding: 'utf8' }).split(/\r?\n/).some(inside); } catch { return true; } }
async function front(g) { if (!g.fg) await desk('front', g.hwnd); }
async function at(g, fx, fy, button) { await front(g); await desk('click', Math.round(g.client[0] + g.client[2] * fx), Math.round(g.client[1] + g.client[3] * fy), button || 'left', S.press || 70); } // press: a game that looks at the mouse only a few times a second here
const turnOf = require('./guest/turn.cjs'), turnLog = require('./guest/turnlog.cjs'), { boxEmptied, starts, judgeable, wentOn, onSaved, readBack } = require('./guest/firsts.cjs');
const VK = { enter: 0x0D, esc: 0x1B, space: 0x20, ctrl: 0x11, down: 0x28, up: 0x26, left: 0x25, right: 0x27, z: 0x5A, x: 0x58, h: 0x48, f1: 0x70, f2: 0x71, f3: 0x72, f4: 0x73, f5: 0x74, f6: 0x75, f7: 0x76, f8: 0x77, f9: 0x78, f12: 0x7B, home: 0x24 }; for (const c of 'abcdefghijklmnopqrstuvwxyz') VK[c] = c.toUpperCase().charCodeAt(0);

const MENU = /Ren'Py|Unity/.test(S.engine); // a right click opens the save menu there: never sent, the log is left by turning the wheel back

/* ---- MeguLit ---- */
const [PROBE, STEADY, MARKS] = ['probe.js', 'steady.js', 'turn-marks.js'].map(f => fs.readFileSync(path.join(__dirname, 'guest', f), 'utf8'));
/* A game may come back to the start of the page it was saved on, or to the line before: a line of this story met before the load, and not the one that stood there when it was asked for, is the game's answer too */
const met = new Set(), earlier = (p, ahead) => p.up && body(p) && p.text !== ahead && met.has(p.text);
async function probe() { try { const v = await cdp('/reader/', PROBE, 8000); const p = JSON.parse(v); if (Array.isArray(p.rects)) { if (!/load|cold/.test(begun) && p.up && body(p)) met.add(p.text); return p; } } catch { } return { text: '', rects: [], extras: [], options: [], over: [], own: [], shut: [], cls: 'NO READER', popup: false }; }
/* MeguLit's own texts on top of each other: seen twice, so that a line just coming or going does not count */
async function overlaps(where) {
  if (!(await probe()).over.length) return; await sleep(700); const o = (await probe()).over; if (!o.length || (R.over ||= []).length > 5) return;
  R.over.push({ where, pairs: o }); log('texts overlap', where, o); const g = await game(); if (g) await shot('overlap', { box: g.client });
}
const read = new Set(); // the lines so far, so that one shown in a log is not taken for a new one
const body = p => p.rects.length >= 3 && /[ぁ-んァ-ヶ一-龠]/.test(p.text);
const isChoice = p => /choices-up/.test(p.cls) || p.extras.some(e => /choice/.test(e.c)) || p.options.length > 0;
/* the options to press: MeguLit's own, or the game's with something set beside them */
const optionsOf = p => { const c = p.extras.filter(e => /choice/.test(e.c) && e.r.length); return c.length ? c.map(e => ({ t: e.t, r: e.r })) : p.options.map(o => ({ t: o.t, r: [[o.r[0], o.r[1], o.r[2] - o.r[0], o.r[3] - o.r[1]]] })); };
async function origin() { const w = (await desk('wins')).find(x => x.title === 'MeguLit tools'); return w ? w.client : [0, 0, 0, 0]; }
const median = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
async function ink(frame, rects, o) { return rects.length ? desk('ink', frame, ...rects.flatMap(r => [r[0] + o[0], r[1] + o[1], r[2], r[3]])) : []; }
const readerVisible = on => cdp('/reader/', `(document.documentElement.style.opacity=${on ? "''" : "'0'"},1)`, 5000).catch(() => 0);
async function settle(prev, ms = 5000) { // the line on screen, once it stopped changing
  const end = Date.now() + ms; let a = await probe(), since = Date.now();
  while (Date.now() < end || a.text && a.text !== prev && Date.now() < Math.min(since + pause + 1200, end + 15000)) {
    await sleep(500); const b = await probe(); if (b.text !== a.text || b.waiting !== a.waiting) since = Date.now(); else if (b.text && b.text !== prev && !b.waiting && Date.now() - since >= pause) return b; a = b; }
  return a;
}
/* Some games type half a sentence, wait by themselves and go on. How long is learned from the game: a line that grew although nobody touched anything */
let pause = S.pause || 0; const regrown = {};
const grew = (p, q, at) => { if (!p.text || q.text.length <= p.text.length || !q.text.startsWith(p.text)) return false; pause = Math.max(pause, Math.min(6000, Date.now() - at)); log('the line went on by itself', q.text.length - p.text.length, 'waiting', pause); return true; };
/* MeguLit's own capsule, menu, log and notices: a point there is not the game's. The capsule opens downwards under the pointer, so it keeps a margin */
const onOwn = (p, o, x, y, m = 24) => p.own.some(r => x > r[0] + o[0] - m && x < r[0] + o[0] + r[2] + m && y > r[1] + o[1] - m && y < r[1] + o[1] + r[3] + m);
async function shutOwn() { // a menu or log of MeguLit's that came open: its close button, like a player
  for (let i = 0; i < 3; i++) { const p = await probe(), r = p.shut[0]; if (!r) return i; const o = await origin(); log('close MeguLit panel', r); await desk('click', r[0] + o[0] + (r[2] >> 1), r[1] + o[1] + (r[3] >> 1)); await sleep(900); }
  if ((await probe()).shut.length) why('megulit-panel-open'); return 3;
}
/* a point of the game's client that lies on none of MeguLit's characters: a click there is the game's */
function freePoint(g, p, o) {
  const hit = (x, y) => onOwn(p, o, x, y) || [...p.rects, ...(p.old || []) /* the lines before it on the same page open the word card too */, ...(p.cnRects || []), ...p.extras.flatMap(e => e.r)].some(r => x > r[0] + o[0] - 14 && x < r[0] + o[0] + r[2] + 14 && y > r[1] + o[1] - 14 && y < r[1] + o[1] + r[3] + 14);
  const all = [...(S.at ? [S.at] : []), [.5, .35], [.5, .2], [.8, .45], [.2, .45], [.93, .5], [.07, .5], [.5, .55], [.5, .08]].filter(([fx, fy]) => !hit(g.client[0] + g.client[2] * fx, g.client[1] + g.client[3] * fy));
  const inner = all.filter(q => q[0] > .1 && q[0] < .9 && q[1] > .1); const spare = []; if (!all.length) for (let y = .15; y < .86; y += .05) for (let x = .12; x < .9; x += .04) if (!hit(g.client[0] + g.client[2] * x, g.client[1] + g.client[3] * y)) spare.push([x, y]); // a page full of text: the first gap in it
  return (missed && inner.length ? inner[missed % inner.length] : all[0]) || spare[missed % spare.length] || [.5, .35]; // where the last click did nothing, a player tries somewhere else
}
/* RPG Maker: between two talks somebody has to walk. Straight on until something is in the way, speak to it, then another way */
const WALK = /RPG/.test(S.engine); let way = 'down', sameToo = false; // sameToo: after a load the same person may say the same sentence again
let pressTurn = 0, chosen = false; // the same thing is still in front: walk away from it first, or it asks again for ever
async function roam(prev) {
  const turn = () => { way = ['up', 'down', 'left', 'right'].filter(d => d !== way)[Math.floor(Math.random() * 3)]; }; let p = await probe(), blocked = false; log('walk'); const gone = sameToo && !p.up; if (chosen) { chosen = false; const g = await game(); if (g) { await front(g); for (let k = 0; k < 4; k++) { turn(); await desk('hold', VK[way], 900); await sleep(150); } } }
  for (let k = 0; k < 45 && left() > 3 * 60000; k++) {
    const g = await game(); if (!g) return p; await shutOwn(); await front(g); await desk('key', VK.enter); await sleep(900); p = await probe();
    if (isChoice(p) || body(p) && (p.text !== prev || gone && p.up)) return settle(prev, 2500); if (blocked || Math.random() < .2) turn();
    await desk('grab', 'w0'); await desk('hold', VK[way], 700); await sleep(150); await desk('grab', 'w1'); blocked = await desk('diff', 'w0', 'w1', ...g.client) < .005; if (k % 15 === 14) await shot('walk', { box: g.client, max: 800, frame: 'w1' });
  }
  R.lost = true; return p;
}
const nextLine = async (prev, ms) => { const p = await settle(prev, ms); return WALK && !isChoice(p) && (!body(p) || p.text === prev) ? roam(prev) : p; };
let missed = 0; const free = []; // the clicks meant for the game, to see at the end which of them MeguLit kept
let pressed = 0;
async function advance(p) { if (await shutOwn()) p = await probe(); if (p.card || p.popup) { await shutCard(); p = await probe(); } const g = await game(); if (!g) return false; if (S.advance && S.advance !== 'click') { await front(g); pressed = Date.now(); await desk('key', VK[S.advance]); } else { const f = freePoint(g, p, await origin()); pressed = Date.now() + 120; /* desk click: the pointer rests there first */ free.push([Date.now(), g.client[0] + g.client[2] * f[0], g.client[1] + g.client[3] * f[1], p.text.slice(0, 16)]); await at(g, ...f); } return true; }
const clicks = () => { try { return fs.readFileSync(path.join(APP, 'logs', 'reader-host.log'), 'utf8').split('\n').filter(l => /"pointer":"down"/.test(l)).map(l => { try { return JSON.parse(l); } catch { return {}; } }); } catch { return []; } };

/* ---- the work's files ---- */
const curl = (args, o = {}) => cp.execFileSync('curl.exe', ['-sSfL', '--retry', '2', '--retry-delay', '20', '--connect-timeout', '30', '--max-time', '2700', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', ...args], { maxBuffer: 1 << 26, windowsHide: true, ...o });
/* A big file from a server far away: one connection gives a third of a MB a second, four parts at once four times that. The same bytes in all; false: the plain way */
function inParts(url, file, parts = 4) {
  try {
    const h = curl(['-I', url]).toString('latin1').split(/\r?\n\r?\n/).filter(b => /^HTTP/.test(b)).pop() || '', size = +(/^content-length: *(\d+)/im.exec(h) || [])[1]; if (!/^accept-ranges: *bytes/im.test(h) || !(size > 3e8)) return false;
    const at = i => Math.floor(size * i / parts), names = Array.from({ length: parts }, (_, i) => file + '.' + i), args = ['--parallel', '--parallel-immediate', '--parallel-max', String(parts)];
    names.forEach((f, i) => args.push(...(i ? ['--next'] : []), '-sSfL', '--retry', '3', '--retry-delay', '20', '--connect-timeout', '30', '--max-time', '2700', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', '-e', S.from || url, '-r', `${at(i)}-${at(i + 1) - 1}`, '-o', f, url));
    cp.execFileSync('curl.exe', args, { windowsHide: true, maxBuffer: 1 << 26 }); names.forEach((f, i) => { if (fs.statSync(f).size !== at(i + 1) - at(i)) throw Error('part ' + i); });
    const out = fs.openSync(file, 'w'), b = Buffer.alloc(1 << 24); try { for (const f of names) { const fd = fs.openSync(f, 'r'); for (let n; (n = fs.readSync(fd, b, 0, b.length, null)) > 0;) fs.writeSync(out, b, 0, n); fs.closeSync(fd); fs.rmSync(f); } } finally { fs.closeSync(out); } return true;
  } catch (e) { log('in parts', String(e.stderr || e.message).trim().slice(0, 160)); return false; }
}
function fetchSample() {
  const dir = path.join(APP, '..', 'dl'); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, id + (S.ext || '.bin')), jar = path.join(dir, 'jar'); let url = S.url;
  const sum = f => { const h = crypto.createHash('sha256'), fd = fs.openSync(f, 'r'), b = Buffer.alloc(1 << 22); for (let k; (k = fs.readSync(fd, b, 0, b.length, null)) > 0;) h.update(b.subarray(0, k)); fs.closeSync(fd); return h.digest('hex'); };
  if (S.sha256 && fs.existsSync('kept.bin') && sum('kept.bin') === S.sha256) { fs.renameSync('kept.bin', file); R.file = { sha256: S.sha256, size: fs.statSync(file).size, kept: true }; log('file', R.file); return file; }
  const link = () => { const m = new RegExp(S.link).exec(curl(['-b', jar, '-c', jar, S.page]).toString('utf8')); if (!m) throw new Stop('download', 'no link on the page'); return new URL(m[1].replace(/&amp;/g, '&'), S.page).href; }; if (S.page) url = link();
  if (S.itch) { // the store page's own free download: its token, then a link that lives a minute
    const h = curl(['-b', jar, '-c', jar, S.itch.page]).toString('utf8'), un = t => t.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&#43;/g, '+');
    const tok = /csrf_token" value="([^"]*)"/.exec(h), up = [...h.matchAll(/data-upload_id="(\d+)"/g)].find(m => { const t = /title="([^"]+)"/.exec(h.slice(m.index, m.index + 900)); return t && un(t[1]) === S.itch.file; });
    if (!tok || !up) throw new Stop('download', 'the file is not on the page');
    url = JSON.parse(curl(['-b', jar, '-c', jar, '-e', S.itch.page, '--data-urlencode', 'csrf_token=' + un(tok[1]), `${S.itch.page}/file/${up[1]}?source=view_game&as_props=1`]).toString('utf8')).url;
  }
  if (!S.page && !S.itch && inParts(url, file)) { /* here already */ } else
  for (let i = 0; ; i++) try { curl(['-b', jar, '-c', jar, '-e', S.page || S.from || url, ...(i && !S.page ? ['-C', '-'] : []), '-o', file, url]); break; } catch (e) { // a broken connection goes on where it stopped
    log('curl', e.status, String(e.stderr || '').trim().slice(0, 160)); if (i > 4 || ![18, 28, 52, 55, 56, 92].includes(e.status)) throw new Stop('download', 'curl ' + e.status); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000); if (S.page) { fs.rmSync(file, { force: true }); url = link(); } } // the site may have closed meanwhile: its page tells, the old link may give a web page in place of the file
  R.file = { sha256: sum(file), size: fs.statSync(file).size }; log('file', R.file);
  if (S.sha256 && S.sha256 !== R.file.sha256) throw new Stop('download', 'the file is not the listed one any more');
  if (S.keep && S.sha256) fs.linkSync(file, 'fresh.bin'); // to be kept, see kept.cjs
  return file;
}
const seven = 'C:\\Program Files\\7-Zip\\7z.exe';
const extract = (file, to) => { const head = Buffer.alloc(2), d = fs.openSync(file, 'r'); fs.readSync(d, head, 0, 2, 0); fs.closeSync(d); const zip = head.toString() === 'PK'; // only a zip has names in a code page
  const r = cp.spawnSync(seven, ['x', '-y', '-bso0', '-bsp0', ...(zip ? ['-mcp=932'] : []), '-o' + to, file], { encoding: 'utf8', windowsHide: true }); log('7z', r.status, (r.stderr || '').slice(0, 400)); if (!zip) japanese(to); return r.status === 0 || r.status === 1; };
// An LZH (also inside a self-extractor) keeps its names in the author's code page, 7-Zip reads them in this machine's: "ƒeƒXƒg" is テスト
const western = new Map([...Array(256).keys()].map(i => [new TextDecoder('windows-1252').decode(Uint8Array.of(i)), i]));
function japanName(n) { const b = [...n].map(c => western.get(c)); if (!/[^\0-\x7f]/.test(n) || b.includes(undefined)) return n; try { return new TextDecoder('shift_jis', { fatal: true }).decode(Uint8Array.from(b)); } catch { return n; } }
function japanese(d) { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const f = path.join(d, e.name), n = japanName(e.name); if (e.isDirectory()) japanese(f); if (n !== e.name && !/[\\/]/.test(n)) fs.renameSync(f, path.join(d, n)); } }
function walk(d, out = [], depth = 0) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (depth < 8) walk(f, out, depth + 1); } else out.push({ f, size: fs.statSync(f).size, depth }); } return out; }
const wild = p => new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i');
// not fs.cpSync: Node 22 crashes in it on Japanese paths
function copy(a, b, max = Infinity) { const st = fs.statSync(a); if (st.isDirectory()) { fs.mkdirSync(b, { recursive: true }); for (const n of fs.readdirSync(a)) copy(path.join(a, n), path.join(b, n), max); } else if (st.size < max) { fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(a, b); } }
// The usual installer makers, told apart by their own marks, each with its own silent switches
function install(exe, dir) {
  const b = Buffer.alloc(3 << 20), d = fs.openSync(exe, 'r'), n = fs.readSync(d, b, 0, b.length, 0), s = b.toString('latin1', 0, n); fs.closeSync(d);
  const kind = /Inno Setup/.test(s) ? 'inno' : /NullsoftInst|Nullsoft Install/.test(s) ? 'nsis' : /InstallShield/.test(s) ? 'installshield' : '';
  const args = S.silent ? S.silent.map(a => a.replace('{dir}', dir)) : { inno: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', `/DIR="${dir}"`], nsis: ['/S', '/D=' + dir], installshield: ['/s', `/v"/qn INSTALLDIR=\\"${dir}\\""`] }[kind];
  log('installer', path.basename(exe), kind || 'unknown'); if (!args) return false; const old = new Set(programs());
  const r = cp.spawnSync(exe, args, { cwd: path.dirname(exe), timeout: 600000, windowsVerbatimArguments: true }); log('installer', r.status, String(r.error || '')); if (fs.existsSync(dir)) return true;
  // some keep to their own folder whatever they are told: brought here, where the rest looks for it
  const own = programs().filter(p => !old.has(p)).filter((p, _, all) => !all.some(q => p.startsWith(q + path.sep))); log('installer went to', own); own.forEach(p => copy(p, path.join(dir, path.basename(p)))); return own.length > 0;
}
const programs = () => { const dirs = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => path.join(d, e.name)); } catch { return []; } }; return ['C:\\Program Files (x86)', 'C:\\Program Files'].flatMap(dirs).flatMap(d => [d, ...dirs(d)]); };
const find = (files, p) => files.find(x => wild(p).test(path.relative(GAMES, x.f)) || wild(p).test(path.basename(x.f)));
function unpack(file) {
  fs.mkdirSync(GAMES, { recursive: true });
  if (S.install && !S.inner) { const x = file.replace(/\.\w+$/, '.exe'); fs.renameSync(file, x); if (!install(x, path.join(GAMES, 'installed'))) throw new Stop('unpack', 'installer'); fs.rmSync(x, { force: true }); }
  else if (!extract(file, GAMES)) throw new Stop('unpack');
  let files = walk(GAMES);
  if (S.inner) { // an archive or installer inside the archive
    const x = find(files, S.inner); if (!x) throw new Stop('unpack', 'inner ' + S.inner);
    if (installshield.installer(x.f)) log('installshield', installshield.unpack(x.f, path.join(GAMES, 'installed'))); // its files, without running it
    else if (S.install) { if (!install(x.f, path.join(GAMES, 'installed'))) throw new Stop('unpack', 'installer'); }
    else if (!extract(x.f, path.join(GAMES, 'installed'))) throw new Stop('unpack', 'inner');
    files = walk(GAMES).filter(y => y.f !== x.f);
  }
  (S.add || []).forEach((url, i) => { const f = path.join(APP, '..', 'dl', `${id}-${i}.bin`); curl(['-o', f, url]); if (!extract(f, GAMES)) throw new Stop('unpack', 'add ' + i); fs.rmSync(f); });
  if (S.copy) { // parts of an engine's package put where a game has them
    const all = fs.readdirSync(GAMES, { recursive: true }).map(String).sort((x, y) => x.length - y.length);
    for (const [from, to] of S.copy) { const x = all.find(p => wild(from).test(p.replace(/\\/g, '/'))); if (!x) throw new Stop('unpack', 'no ' + from); copy(path.join(GAMES, x), path.join(GAMES, to)); }
  }
  for (const w of S.files || []) { // an engine's own free package plus a short script written for the test
    const f = path.join(GAMES, w.path); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, w.base64 ? Buffer.from(w.base64, 'base64') : w.text);
  }
  if (S.files || S.copy) files = walk(GAMES);
  fs.writeFileSync(path.join(OUT, 'files.txt'), files.map(x => x.size + '\t' + path.relative(GAMES, x.f)).join('\n')); listed(GAMES, 'files-games.txt');
  const x = S.exe ? find(files, S.exe) : files.filter(x => /\.exe$/i.test(x.f) && !/unins|setup|install|config|conf\.|設定|update|crash|notification_helper|redist|patch|readme|dxweb|python|pythonw|zsync|oggdec|elevate|launcher|^Light(?:Tests|Editor)\.|^start\.exe|startmenu|tests?\.exe/i.test(path.basename(x.f)) && x.size > 4096 && !/__MACOSX/.test(x.f)).sort((a, b) => a.depth - b.depth || b.size - a.size)[0];
  if (!x) throw new Stop('no-program'); log('program', path.relative(GAMES, x.f)); return x.f;
}

/* These machines have no graphics card: a game on NW.js that needs WebGL draws with the software renderer it ships. Only this copy's own settings file */
function softwareDrawing(exe) {
  const d = path.dirname(exe), f = path.join(d, 'package.json'), has = p => fs.existsSync(path.join(d, p)); if (!has('nw.dll') || !has('package.json')) return;
  const args = has('vk_swiftshader.dll') ? '--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist' : has('swiftshader') ? '--use-gl=swiftshader --ignore-gpu-blacklist --ignore-gpu-blocklist' : ''; if (!args) return log('no software renderer in the package');
  const j = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); j['chromium-args'] = `${j['chromium-args'] || ''} ${args}`.trim(); fs.writeFileSync(f, JSON.stringify(j, null, 2)); log('software drawing', j['chromium-args']);
}
/* what a game's folder holds, and how its script archives begin: says why no script was read */
function listed(dir, name) {
  try {
    const all = walk(dir); fs.writeFileSync(path.join(OUT, name), all.map(x => x.size + '\t' + path.relative(dir, x.f)).join('\n'));
    const heads = all.filter(x => x.size && /\.rpa$|^seen\.txt$|^gameexe\.ini$|^data\d*\.dat$/i.test(path.basename(x.f))).slice(0, 12).map(x => { const fd = fs.openSync(x.f, 'r'), b = Buffer.alloc(64), n = fs.readSync(fd, b, 0, 64, 0); fs.closeSync(fd); return path.relative(dir, x.f) + '\t' + b.subarray(0, n).toString('hex'); });
    fs.writeFileSync(path.join(OUT, name.replace('files', 'heads')), heads.join('\n'));
  } catch (e) { log('list', String(e.message)); }
}
/* An official runtime the work asks for (RPG Maker's RTP), installed with its own silent switches */
function runtimes() {
  (S.before || []).forEach((b, i) => {
    const dir = path.join(APP, '..', 'dl', 'before' + i), f = dir + path.extname(new URL(b.url).pathname); fs.mkdirSync(dir, { recursive: true }); curl(['-o', f, b.url]);
    const x = /\.zip$/i.test(f) ? extract(f, dir) && walk(dir).find(x => wild(b.run).test(path.basename(x.f)))?.f : f; if (!x) throw new Stop('unpack', 'runtime ' + i);
    const p = cp.spawnSync(x, b.args || ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-'], { cwd: path.dirname(x), timeout: 300000, windowsVerbatimArguments: true }); log('runtime', p.status, String(p.error || ''));
  });
}
/* MeguLit's own copy of Locale Emulator, with a Japanese profile: [program, its first arguments] */
function localeHelper() {
  const dir = path.join(APP, '..', 'dl', 'le'); if (!extract(path.join(APP, 'cache', 'Locale.Emulator.2.5.0.1.zip'), dir)) throw new Stop('unpack', 'locale helper');
  const at = walk(dir).find(x => /^LEInstaller\.exe$/i.test(path.basename(x.f))).f; // two of its libraries are inside its installer
  cp.execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(APP, 'core', 'extract-locale.ps1'), '-Installer', at, '-OutputDirectory', path.dirname(at)], { windowsHide: true });
  const le = walk(dir).find(x => /^LEProc\.exe$/i.test(path.basename(x.f))).f, id = '6f2b0a52-7d11-4b7e-9d0a-1c5f0c7a9e21';
  fs.writeFileSync(path.join(path.dirname(le), 'LEConfig.xml'), `<?xml version="1.0" encoding="utf-8"?><LEConfig><Profiles><Profile Name="Japanese" Guid="${id}" MainMenu="false"><Parameter></Parameter><Location>ja-JP</Location><Timezone>Tokyo Standard Time</Timezone><RunAsAdmin>false</RunAsAdmin><RedirectRegistry>true</RedirectRegistry><IsAdvancedRedirection>false</IsAdvancedRedirection><RunWithSuspend>false</RunWithSuspend></Profile></Profiles></LEConfig>`);
  return [le, ['-runas', id]];
}
/* An old setup program that only works on a Japanese Windows, started from a path without Japanese in it */
function japaneseStart(file) { const [le, args] = localeHelper(), plain = path.join(GAMES, 'setup'); fs.renameSync(path.dirname(file), plain); return [le, [...args, path.join(plain, path.basename(file))], plain]; }
/* A setup program with its own pictures and no silent switch: its windows are answered like a player does, Enter first, then its buttons */
async function wizard(file) {
  const old = new Set((await desk('wins')).map(w => w.hwnd)), s = S.wizard === true ? { f: file } : find(walk(GAMES), S.wizard); if (!s) throw new Stop('unpack', 'no ' + S.wizard);
  const name = path.basename(S.exe), look = (d, depth) => { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isFile() && wild(name).test(e.name)) return path.join(d, e.name); if (e.isDirectory() && depth && !/^(Windows|\$.*|ProgramData|hostedtoolcache|Microsoft.*|a)$/i.test(e.name)) { const f = look(path.join(d, e.name), depth - 1); if (f) return f; } } } catch { } return null; };
  const [run, args, cwd] = S.wizardJapanese ? japaneseStart(s.f) : [s.f, [], path.dirname(s.f)]; cp.spawn(run, args, { cwd, stdio: 'ignore', detached: true }).on('exit', c => log('setup exit', c)).on('error', e => log('setup error', e.message)).unref(); let quiet = 0, seen = false, last = '';
  const ran = new Set(); // it may go on from a copy of itself in another folder
  for (let i = 0, k = 0; i < 100 && quiet < (seen ? 5 : 20); i++) {
    await sleep(3000); const w = (await desk('wins')).filter(w => !old.has(w.hwnd) && !w.min && w.client[2] > 120 && w.client[3] > 40 && !/\\(explorer|MeguLit|msedgewebview2)\.exe$/i.test(w.path)); if (!w.length) { if (!quiet++) log('setup: no window', (await desk('wins')).filter(w => !old.has(w.hwnd)).map(w => [w.title, w.cls, w.client, w.min, w.path])); continue; } quiet = 0; seen = true; for (const x of w) ran.add(x.path);
    const g = w.find(x => x.cls === '#32770') || w[0], key = g.hwnd + g.title; await desk('front', g.hwnd); await desk('grab', 'setup');
    const same = key === last && await desk('diff', 'setup', 'setup-old', ...g.client) < .003; await desk('grab', 'setup-old'); last = key; if (!same) { k = 0; if (i < 60) await shot('setup', { box: g.rect, max: 700, frame: 'setup' }); }
    const step = (S.wizardSteps || [])[0]; if (step) { S.wizardSteps.shift(); log('setup step', step); const [c, a, b] = step.split(' '); if (c === 'c') await desk('click', Math.round(g.client[0] + g.client[2] * a), Math.round(g.client[1] + g.client[3] * b)); else if (c === 'k') await desk('key', VK[a]); else if (c === 'w') await sleep(a * 1000); continue; }
    if (S.wizardSteps && i % 4 === 3 && !w.some(x => x.cls === '#32770') && ['C:\\', 'D:\\'].some(d => look(d, 5))) break; // back at a menu that stays open, the game is there
    if (++k % 3 === 2) await desk('key', VK.enter); else if (k % 9 === 0) { scans = 0; await pressButton(g); }
  }
  const x = ['C:\\', 'D:\\'].map(d => look(d, 5)).find(Boolean); log('installed', x || 'nothing'); if (!x) throw new Stop('unpack', 'setup'); roots.push(path.dirname(x)); listed(path.dirname(x), 'files-installed.txt');
  // some engines run once at a time and their setup program counts: it goes before the game starts
  cp.spawnSync('powershell', ['-NoProfile', '-Command', `Get-Process | Where-Object { $_.Path -and ($_.Path.StartsWith($env:SETUP_AT, 'OrdinalIgnoreCase') -or $env:SETUP_IS.Split('|') -contains $_.Path) } | Stop-Process -Force`], { env: { ...process.env, SETUP_AT: cwd + path.sep, SETUP_IS: [...ran].join('|') } }); return x;
}

const x86 = f => { const b = Buffer.alloc(4096), d = fs.openSync(f, 'r'); fs.readSync(d, b, 0, 4096, 0); fs.closeSync(d); const p = b.readUInt32LE(60); return p < 4090 && b.readUInt16LE(p + 4) === 0x14C; };

/* ---- MeguLit starts from a one-shot task: this desktop session, a clean environment, no secrets ---- */
function startTask(args) {
  const task = 'cloud-matrix-up', file = path.join(APP, '..', 'up.cmd'), out = path.join(APP, '..', 'up.txt');
  fs.writeFileSync(file, `@echo off\r\nset RENPY_PERFORMANCE_TEST=0\r\n"${process.execPath}" "${path.join(__dirname, 'guest', 'mrig.cjs')}" ${args.map(a => `"${a}"`).join(' ')} > "${out}" 2>&1\r\n`);
  const ps = `$ErrorActionPreference='Stop'; $a=New-ScheduledTaskAction -Execute cmd.exe -Argument '/c "${file}"'; $p=New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\\$env:USERNAME" -LogonType Interactive -RunLevel Limited; $s=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -Priority 4; Register-ScheduledTask -TaskName ${task} -Action $a -Principal $p -Settings $s -Force | Out-Null; Start-ScheduledTask -TaskName ${task}; Start-Sleep 1; $n=0; while ((Get-ScheduledTask -TaskName ${task}).State -eq 'Running' -and $n++ -lt 240) { Start-Sleep -Milliseconds 500 }`;
  cp.execFileSync('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true }); const t = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : ''; log('up:', t.trim()); return /^up /m.test(t);
}
const call = async (action, p) => { const v = String(await svc(action, p)); log('svc', action, v.slice(0, 1200)); if (/^(ERR|TIMEOUT|NO PAGE)/.test(v)) throw new Stop('megulit-' + action, v); try { return JSON.parse(v); } catch { return v; } };

/* Did not start: the same program without MeguLit tells the machine's fault from MeguLit's */
async function alone(exe) {
  if ((await desk('wins')).some(w => inside(w.path))) return; let code = 'running'; const p = cp.spawn(exe, [], { cwd: path.dirname(exe), stdio: 'ignore' }); p.on('exit', c => code = c); p.on('error', e => code = e.message);
  let seen = []; for (let i = 0; i < 24 && code === 'running'; i++) { await desk('grab', 'alone'); const w = (await desk('wins')).filter(w => inside(w.path)); if (w.length) seen = w.map(w => [w.title, w.cls, w.client]); await sleep(500); }
  R.alone = { exit: code, windows: seen }; log('alone', R.alone); await shot('alone', { max: 1280, frame: 'alone' }); p.kill();
}

/* ---- playing ---- */
async function step(line, page) { // the sample's own way to the dialogue: "c .5 .6" click, "r" right click, "k enter", "h ctrl 3" hold, "w 5" wait
  const [k, a, b] = line.trim().split(/\s+/), g = await game(); log('step', line, await desk('pointer'));
  if (k === 'w') await sleep(a * 1000); else if (!g) return;
  else if (k === 'm') { await front(g); await desk('move', Math.round(g.client[0] + g.client[2] * a), Math.round(g.client[1] + g.client[3] * b)); } else if (k === 'c') await at(g, +a, +b); else if (k === 'r') await at(g, +a || .5, +b || .5, 'right');
  else if (k === 'k' && a === 'enter' && (await desk('wins')).some(w => inside(w.path) && !w.min && w.cls === '#32770')) await dialogs(); // Windows' own question box: the key has to reach it, not the window behind it
  else if (k === 'k') { await front(g); await desk('key', VK[a]); } else if (k === 'h') { await front(g); await desk('hold', VK[a], b * 1000); }
  if (k !== 'w') { await sleep(1200); log('pointer', await desk('pointer')); }
  const at_ = page && await game(); await shot(page || 'step-' + k, at_ ? { box: at_.client, max: 1280 } : { max: 800 }); // page: one of the game's own (save, load, menu), looked at afterwards for MeguLit's letters on it
}
/* Opens a page of the game's over the line and leaves it again: when MeguLit's line went, in ms after the press, and whether it came back */
async function pageOver() {
  const { open = [], press, leave } = S.over; for (const s of open) await step(s, 'page-menu'); const g = await game(), was = await probe(); if (!g || !body(was)) return; const P = R.page = { text: was.text.slice(0, 20), up: was.up, seen: [] };
  await desk('grab', 'p0'); await at(g, ...press); const t0 = Date.now(); for (let i = 1; i <= 12; i++) { const t = Date.now() - t0, q = await probe(); await desk('grab', 'p' + i); P.seen.push({ t, grabbed: Date.now() - t0, up: q.up, page: await desk('diff', 'p0', 'p' + i, ...g.client) }); await sleep(60); }
  for (let i = 1; i <= 12; i++) await shot('page-t' + P.seen[i - 1].grabbed, { box: g.client, max: 800, frame: 'p' + i });
  await sleep(1500); P.over = (await probe()).up; await shot('page-over', { box: g.client, max: 1280 }); for (const s of leave) await step(s, 'page-left'); let b = await probe(); if (!b.up && S.over.more) { for (const s of S.over.more) await step(s, 'page-left'); b = await probe(); } /* one page back first */ P.back = b.up && b.text === was.text; await shot('page-back', { box: g.client, max: 1280 }); const next = await advance(b) ? await nextLine(was.text, 3500) : b; await sleep(800); P.next = { text: next.text.slice(0, 20), up: next.up, moved: next.text !== was.text }; await shot('page-next', { box: g.client, max: 1280 }); log('page over the line', P); save();
}
const asked = {}; // a question box, or a small window before the game's own (windowed or full screen): Enter, then its lowest button
async function dialogs() {
  if (S.dialog === 'none') return; // a window of the game's that only looks like a question
  for (const w of (await desk('wins')).filter(w => inside(w.path) && !w.min && (w.cls === '#32770' || w.client[2] > 120 && w.client[3] > 60 && w.client[3] < 200 && w.client[2] < 640))) {
    const n = asked[w.title] = (asked[w.title] || 0) + 1; if (n > 12) throw new Stop('dialog', w.title); log('dialog', w.title, w.cls); if (n < 4) await shot('dialog', { box: w.rect });
    await desk('front', w.hwnd); if (n > 1) { await desk('click', w.client[0] + 4, w.client[1] + 4); await sleep(300); } /* it never came to the front, and the key went elsewhere */ const to = Object.entries(S.dialogAt || {}).find(([t]) => w.title.includes(t))?.[1]; if (to) await desk('click', Math.round(w.rect[0] + w.rect[2] * to[0]), Math.round(w.rect[1] + w.rect[3] * to[1]), 'left', 70); else if (n % 2 || w.cls === '#32770') await desk('key', VK[S.dialog || 'enter']); else await desk('click', w.client[0] + (w.client[2] >> 1), w.client[1] + Math.round(w.client[3] * .86)); await sleep(800);
  }
}
/* A title screen that stands still: hover over the window, what lights up under the pointer is a button (not the top row: MeguLit's own capsule opens there). "Start" is the first
   one, top to bottom and left to right, so they are tried in that order; the ones tried before are left alone. */
const tried = []; let scans = 0, lit = [];
/* looks like options: at least two of them in line, away from the edges and the text box's own row of small buttons */
const asOptions = l => { const m = l.filter(q => q[0] > .12 && q[0] < .88 && q[1] > .1 && q[1] < .74); return m.some((a, i) => m.slice(i + 1).some(b => Math.abs(a[0] - b[0]) < .08 || Math.abs(a[1] - b[1]) < .04)); };
async function pressButton(g) {
  if (scans++ > 6) return false;
  await shutOwn(); await front(g); const o = await origin(), [X, Y, W, H] = g.client, cols = 14, rows = 14, hot = [];
  await desk('move', X + 3, Y + 3); await sleep(400); await desk('grab', 'still'); await sleep(300); await desk('grab', 'still2');
  const own = await probe(); // with the pointer away, so the capsule is as small as it gets
  const box = (fx, fy) => { const w = Math.round(W * .16), h = Math.round(H * .08); return [Math.max(X, Math.round(X + W * fx - w / 2)), Math.max(Y, Math.round(Y + H * fy - h / 2)), w, h]; };
  for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) {
    const fx = (c + .5) / cols, fy = (r + .5) / rows, b = box(fx, fy), x = Math.round(X + W * fx), y = Math.round(Y + H * fy); if (onOwn(own, o, x, y)) continue; await desk('move', x, y); await sleep(90); await desk('grab', 'hover');
    const d = await desk('diff', 'still', 'hover', ...b) - await desk('diff', 'still', 'still2', ...b); if (d > .02 && !hot.some(q => Math.abs(q[0] - fx) < .13 && Math.abs(q[1] - fy) < .05)) hot.push([fx, fy, d]);
  }
  log('buttons', hot); lit = hot; const next = hot.find(q => !tried.some(t => Math.abs(t[0] - q[0]) < .05 && Math.abs(t[1] - q[1]) < .04)); if (!next) return false;
  tried.push(next); await shot('button', { box: g.client, max: 800, frame: 'still' }); await at(g, next[0], next[1]); await sleep(2500); return true;
}
/* One of the first lines after the story began: is it MeguLit's, with the original hidden? By two pictures, with the reader page and without */
let begun = 'first';
/* MeguLit's own main window lying on the game's: a picture of that is not a picture of the line. The list comes from the top down */
async function covering(g) { for (const w of await desk('wins')) { if (w.hwnd === g.hwnd) return ''; if (/\\MeguLit\.exe$/i.test(w.path) && w.title !== 'MeguLit tools' && !w.min && w.client[2] > 600 && w.client[3] > 400 && w.rect[0] < g.client[0] + g.client[2] && w.rect[0] + w.rect[2] > g.client[0] && w.rect[1] < g.client[1] + g.client[3] && w.rect[1] + w.rect[3] > g.client[1]) return w.title || w.cls; } return ''; }
async function firstLine(p, again_) {
  const list = (R.firsts ||= {})[begun] ||= []; if (list.length > 11 || list.some(l => l.good)) return; await sleep(900); const q = await probe(); if (q.text.startsWith(p.text)) p = q; else if (body(q) && wentOn(p.text, q.text)) { list.push({ text: p.text.slice(0, 40), moved: true }); log('first lines', begun, 'went on by itself', p.text.slice(0, 20)); save(); return; } /* a line that turns by itself (a subtitle): gone before it could be looked at, it tells nothing */ let g = await game(); if (!g) return;
  const over = await covering(g); if (over) { (R.covered ||= []).push({ when: begun, text: p.text.slice(0, 20), by: over, shot: await shot('covered') }); log('game window behind', over); await desk('front', g.hwnd); await sleep(1200); g = await game() || g; } const o = await origin();
  await desk('grab', 'on'); await readerVisible(false); await sleep(350); await desk('grab', 'bare'); await readerVisible(true); const on = median(await ink('on', p.rects, o)), bare = median(await ink('bare', p.rects, o));
  const parts = []; for (const r of p.rects) parts.push(await desk('diff', 'on', 'bare', r[0] + o[0], r[1] + o[1], r[2], r[3])); const part = median(parts);
  if (!again_ && Math.max(on, bare, part) < .03) { await sleep(2500); const q = await probe(); if (body(q)) return firstLine(q, true); } // the text came before the picture: a scene still fading in
  const l = { text: p.text.slice(0, 40), on, bare, part, good: on >= .03 && bare <= on * .4 || part >= .03 && bare < .03 /* pale letters: too little contrast for ink */ }; if (!l.good) { const a = await probe(); if (body(a) && wentOn(p.text, a.text)) l.moved = true; if (isChoice(p) || isChoice(a)) l.choice = true; } /* looked at after it had gone, or the empty box under options */ list.push(l); l.shot = await shot(`${begun}-${list.length}-on`, { box: g.client, max: 1280, frame: 'on' }); l.under = await shot(`${begun}-${list.length}-under`, { box: g.client, max: 1280, frame: 'bare' }); if (!TRANSLATED(p.cn)) { // the first answer from the translator can take some seconds: the line stands there, look again when it has come, or after eight seconds without it
    const from = Date.now(); let q = p; while (!TRANSLATED(q.cn) && q.text.slice(0, 6) === p.text.slice(0, 6) && Date.now() - from < 8000) { await sleep(300); q = await probe(); }
    l.translated = TRANSLATED(q.cn) ? Date.now() - from : false; const g = await game(); if (g) { await desk('grab', 'on'); l.later = await shot(`${begun}-${list.length}-later`, { box: g.client, max: 1280, frame: 'on' }); }
  } log('first lines', begun, l); save();
}
/* What was learned has to be there at once the next time: back to the title and into the story again (only where the sample says how), then the game and MeguLit both started anew with the same data */
async function stopGame() {
  for (const w of (await desk('wins')).filter(w => inside(w.path))) cp.spawnSync('taskkill', ['/F', '/T', '/PID', String(w.pid)], { windowsHide: true }); // some games keep their path from Get-Process
  cp.spawnSync('powershell', ['-NoProfile', '-Command', "$at = $env:GAMES_AT.Split('|'); Get-Process | Where-Object { $p = $_.Path; $p -and ($at | Where-Object { $p.StartsWith($_ + '\\', 'OrdinalIgnoreCase') }) } | Stop-Process -Force"], { env: { ...process.env, GAMES_AT: roots.join('|') } });
  await sleep(4000); return !(await desk('wins')).some(w => inside(w.path));
}
async function again(exe, begin) {
  R.lastWindow = R.window; begun = 'restart'; say('start again'); clock = Date.now(); arm(LIMIT); if (!await stopGame()) return why('restart-unread', 'the game would not close');
  if (!startTask(['up', APP])) return why('restart-unread', 'MeguLit did not start'); await sleep(6000);
  try { await begin(); } catch (e) { why('restart-unread', `${e.code || ''} ${e.detail || e.message}`); await shot('restart-stopped').catch(() => 0); }
}
/* Saves here, goes on two lines and loads: the saved line has to be MeguLit's at once. Where it never came to MeguLit it counts as a line missed, and the ones after it are looked at */
/* RPG Maker saves on the map only: on to the end of the talk, save there, back to the title, load, and the first talk after it */
async function loadMap(p) {
  let empty = 0; for (let i = 0; i < 90 && empty < 2 && left() > 6 * 60000; i++) { const was = p.text; if (isChoice(p)) { await choice(p); chosen = true; } else if (!empty) await advance(p); /* Enter with nothing on the screen speaks to the same thing again, for ever (S08) */ p = await settle(was, 2500); const up = isChoice(p) || body(p) && p.up && await lineUp(p); empty = up ? 0 : empty + 1; }
  if (empty < 2) { log('load', 'the talk never ended'); return unjudged('load'); }
  for (const s of S.loadMap) await step(s, 'page-load'); begun = 'load'; sameToo = true; p = await probe(); for (let i = 0; i < 4 && left() > 6 * 60000 && !R.firsts?.load?.some(l => l.good); i++) { const was = p.text, up = p.up; R.lost = false; if (i && p.up) await advance(p); p = await nextLine(was, 5000); if (isChoice(p)) { await choice(p); chosen = true; continue; } if (body(p) && (p.text !== was || p.up && !up)) await firstLine(p); } sameToo = false;
  R.lost = false; if (!R.firsts?.load?.length) unjudged('load');
}
/* The save of this run, loaded in a program started anew: from the title where the sample says how, otherwise from the story just begun */
let kept = '';
async function loadCold() {
  if (!kept || !S.load) return; say('load after the restart');
  if (S.coldSteps) { if (!await stopGame()) return unjudged('load after the restart'); await call('launch_prepare', { id: R.gameId, mode: 'learn' }); await call('launch', { id: R.gameId, mode: 'learn' }); let g = null; for (let t = 0; t < 40 && !g; t++) { await sleep(1500); await dialogs(); g = await game(); } if (!g) return unjudged('load after the restart'); await sleep(3000); for (const s of S.coldSteps) await step(s); }
  const ahead = (await probe()).text; begun = 'cold'; for (const s of S.coldLoad || S.load) { if (s[0] === '!' && onSaved(kept, (await probe()).text)) continue; await step(s.replace('!', ''), 'page-cold-load'); }
  let p = await readBack(probe, kept, 5000, sleep); for (let i = 0; i < 3 && !onSaved(kept, p.text) && !earlier(p, ahead); i++) { await dialogs(); if (i === 1) await desk('key', VK.enter); p = await readBack(probe, kept, 5000, sleep); }
  await shot('cold-load', { max: 1280 }); log('cold load', { kept, now: p.text }); if (!onSaved(kept, p.text) && !earlier(p, ahead)) return unjudged('load after the restart'); await firstLine(p);
  for (let i = 0; i < 2 && !R.firsts.cold?.some(l => l.good); i++) { const was = p.text; if (isChoice(p)) break; await advance(p); p = await nextLine(was, 3500); if (p.text && p.text !== was) await firstLine(p); }
}
/* Saved under options, with the message window already empty: no line of that save can come back, and the next one is its first. Both the engine (it
   emptied the window and set nothing since) and the game's own picture, MeguLit switched off, have to say so: S24 had its line there, in the game's letters */
const engineLog = () => { try { return fs.readFileSync(path.join(APP, 'logs', 'engine-draw.log'), 'utf8'); } catch { return ''; } };
async function nothingThere(places) {
  if (!places.length || !boxEmptied(engineLog(), Date.now())) return false;
  const g = await game(), o = await origin(); if (!g) return false; await front(g); await desk('key', VK.h, 'alt'); await sleep(1500); await desk('grab', 'bare-load'); const left = await ink('bare-load', places, o); await shot('load-bare', { box: g.client, frame: 'bare-load' });
  await desk('key', VK.h, 'alt'); await sleep(1800); const most = Math.max(...left); log('load', 'the game\'s own picture where the line was', most); return most < .03;
}
async function loadAgain(p) {
  if (S.loadMap) return loadMap(p);
  if (R.backlog?.back === false && !MENU && S.menuAfterLog) { await at(await game(), .5, .5, 'right'); await sleep(2000); } // the last right click for the log opened the game's menu
  if (S.over) { await pageOver(); p = await probe(); }
  if (S.saveAt) for (let i = 0; i < 40 && !p.text.includes(S.saveAt); i++) { const was = p.text; if (isChoice(p)) await choice(p); else await advance(p); p = await nextLine(was, 3500); } // one line in particular, wherever the story has it
  p = await settle('', 2500); let saved = p.text; if (!body(p)) return unjudged('load'); const look = async name => { const g = await game(); await readerVisible(false); await sleep(350); await desk('grab', name); await readerVisible(true); return g; }; await look('saved'); const places = p.rects, emptied = boxEmptied(engineLog(), Date.now()); for (const s of S.save || []) await step(s, 'page-save'); { const q = await probe(); if (q.up && body(q) && q.text !== saved) { log('saved a line later', q.text); saved = q.text; p = q; await look('saved'); } } // the press on the save button turned the page too
  for (let i = 0, on = 0; i < 6 && on < 2; i++) { const was = p.text || saved; await advance(p); p = await nextLine(was, 3500); if (p.text && p.text !== was) on++; } /* a press may only close the game's note that it saved, and a new scene takes its time */ if (p.text === saved || !p.text) return unjudged('load');
  await look('ahead'); const ahead = p.text; begun = 'load'; const there = () => onSaved(saved, p.text), back = async () => { for (const until = Date.now() + 6000; !there() && Date.now() < until;) { await sleep(400); p = await probe(); } }; for (const s of S.load) { if (s[0] === '!') { p = await probe(); if (there()) continue; } /* another way, for when the one before did nothing */ await step(s.replace('!', ''), 'page-load'); } p = await probe(); await back();
  /* the game's own picture says whether the saved line is back, whatever MeguLit makes of it */
  const reached = async () => { const g = await look('back'); if (!g) return false; const a = await desk('diff', 'back', 'saved', ...g.client), b = await desk('diff', 'back', 'ahead', ...g.client); log('load picture', { saved: a, ahead: b }); return a < .06 && a < b * .7; };
  let got = there() || await reached(); if (!got) { /* perhaps it asks first */ await shot('load-asks', { max: 1280 }); await dialogs(); await back(); got = there() || await reached(); } if (!got) { await front(await game()); await desk('key', VK.enter); await back(); got = there() || await reached(); }
  if (got && !there()) { const from = Date.now(); p = await readBack(probe, saved, 6000, sleep); if (there()) log('load', 'the saved line came', Date.now() - from, 'ms after the picture'); } /* the reader as it is now, not as it was before the picture was looked at */
  log('load', { saved, now: p.text, got }); let unread = false; if (got && !there() && !earlier(p, ahead) && emptied && await nothingThere(places)) { log('load', 'no line stands here, the game emptied its window before the save: the next one is the first'); kept = saved; unread = true; await shot('load-no-line', { max: 1280 }); } else if (got) kept = there() || !earlier(p, ahead) ? saved : p.text; if (unread) { /* judged from the next line on */ } else if (there() || got && earlier(p, ahead)) await firstLine(p); else { unread = true; await shot(got ? 'load-unread' : 'load-lost', { max: 1280 }); if (!got) return unjudged('load'); ((R.firsts ||= {}).load ||= []).push({ text: saved.slice(0, 40), good: false, unread: true }); }
  for (let i = 0; i < 4 && !R.firsts.load?.some(l => l.good) && (unread || !judgeable(R.firsts.load).length); i++) { const was = p.text; if (isChoice(p)) await choice(p); else await advance(p); p = await nextLine(was, 3500); if (p.text && p.text !== was) await firstLine(p); } /* a first line that told nothing: the next ones */
}
/* A game that opens on its first line, or was left on one: untouched for ten seconds, that line has to be MeguLit's */
async function standing() {
  { const g = await game(); if (g && !g.fg) { log('behind another window', g.title); R.behind = true; await front(g); } } await sleep(10000); await dialogs(); const g = await game(); if (!g) return; await shot(begun + '-standing', { box: g.client }); const p = await probe(); log('standing', begun, p.text, p.rects.length); const list = (R.firsts ||= {})[begun] ||= [];
  if (body(p)) await firstLine(p); else list.push({ text: '(the line that stood there)', good: false, unread: true });
}
let oldLine = '';
async function reachText() {
  if (begun !== 'first') { const g = await game(); if (g) await front(g); } // MeguLit's own window can be in front after a restart
  if (S.standing || begun === 'rejoin') await standing(); if (begun === 'rejoin') { let p = await probe(); for (let i = 0; i < 4 && !R.firsts.rejoin.some(l => l.good); i++) { const was = p.text; await advance(p); p = await nextLine(was, 3500); if (p.text && p.text !== was) await firstLine(p); } return p; }
  for (const s of begun === 'restart' && S.stepsAgain || S.steps || []) await step(s);
  scans = 0; tried.length = 0; let last = '', seen = 0, gone = 0, still = 0, changed = 0;
  for (let i = 0; i < (S.tries || 70) && left() > 6 * 60000; i++) {
    await dialogs(); await shutOwn(); const g = await game();
    if (!g) { if (!alive() && ++gone >= 3) throw new Stop('game-exited'); await sleep(1500); continue; } gone = 0;
    const p = await probe();
    if (begun === 'reopen' && p.text === oldLine && !p.up) p.rects = []; // still the line from before the title, and not on the screen
    if (body(p) && p.text !== last) { log('text', p.text); last = p.text; await firstLine(p); const list = R.firsts?.[begun] || []; if (++seen >= 2 && (begun === 'first' || list.some(l => l.good) || seen > 11)) return p; }
    await desk('grab', 'now'); still = i && await desk('diff', 'now', 'before', ...g.client) < .004 ? still + 1 : 0; if (!still) changed++; await desk('grab', 'before');
    if (still < 2 || i % 6 === 0) await shot('way', { box: g.client, max: 800, frame: 'now' });
    if (still >= 3) { // also when a title's own labels were read as a line
      seen = 0; still = 0; for (const s of S.whenStill || []) await step(s); if (await pressButton(g)) continue; if (!MENU) { await at(g, .5, .5, 'right'); await sleep(1500); } }
    if (seen) await advance(p); else if (i % 3 === 2) { await front(g); await desk('key', VK.enter); } else await at(g, ...(p.rects.length ? freePoint(g, p, await origin()) : S.at || [.5, .5]));
    await sleep(2000);
  }
  if (seen) return probe();
  busy(); throw new Stop('no-text', `the picture changed ${changed} times`);
}
const TRANSLATED = s => !!s && !/翻译暂不可用|暂时无法翻译|翻译中/.test(s);
async function inspect(i, prev, again = 0) {
  let p = await settle(prev); for (let t = 0; t < 3 && p.cls === 'NO READER'; t++) { log('the page did not answer, asked again'); await sleep(1500); p = await settle(prev); } /* S29, S40: the line stood there with its readings */
  const at = Date.now(), g = await game(), o = await origin(), L = { i, text: p.text, n: p.rects.length, cls: p.cls }; R.lines.push(L); read.add(p.text);
  if (!g) throw new Stop('game-exited');
  if (!p.text) { L.bad = 'no line'; await shot(`line${i}-none`, { box: g.client }); return p; }
  await desk('move', g.client[0] + g.client[2] - 6, g.client[1] + 6); await sleep(250);
  for (let t = 0, q = p; ; t++) { L.cn = q.cn; if (TRANSLATED(q.cn) || t > 9) break; await sleep(600); q = await probe(); if (q.text !== p.text) break; } // the translation comes from the network
  await overlaps('line' + i); await desk('grab', 'on'); await readerVisible(false); await sleep(350); await desk('grab', 'bare'); await readerVisible(true);
  await shot(`line${i}-on`, { box: g.client, frame: 'on' }); await shot(`line${i}-reader-hidden`, { box: g.client, frame: 'bare' });
  const [on, bare] = [await ink('on', p.rects, o), await ink('bare', p.rects, o)]; L.on = median(on); L.bare = median(bare);
  L.outside = p.rects.filter(r => r[2] <= 0 || r[0] + o[0] < g.client[0] - 4 || r[1] + o[1] < g.client[1] - 4 || r[0] + r[2] + o[0] > g.client[0] + g.client[2] + 4 || r[1] + r[3] + o[1] > g.client[1] + g.client[3] + 4).length;
  L.stale = p.extras.filter(e => /place-line/.test(e.c)).map(e => e.t.slice(0, 20)); L.box = p.rects[0]; L.ruby = p.ruby;
  if (again < 2 && grew(p, await probe(), at)) { R.lines.pop(); return inspect(i, prev, again + 1); } return p;
}
async function learningOff(p) { // Alt+H: the game's own picture, then MeguLit's again
  const g = await game(), o = await origin(); await front(g); await desk('key', VK.h, 'alt'); await sleep(1500); await desk('grab', 'off'); await shot('learning-off', { box: g.client, frame: 'off' });
  const q = await probe(); R.off = { ink: median(await ink('off', p.rects, o)), on: median(await ink('on', p.rects, o)), diff: await desk('diff', 'on', 'off', ...g.client), cls: q.cls, showed: p.ruby > 0 || TRANSLATED(p.cn) }; // without either, the two pictures are meant to be the same
  await desk('key', VK.h, 'alt'); await sleep(1800); await desk('grab', 'again'); R.off.diff = Math.max(R.off.diff, await desk('diff', 'off', 'again', ...g.client)); await shot('learning-on-again', { box: g.client, frame: 'again' }); /* the translation may have come only after the first picture */ const b = await probe(); R.off.back = b.text === p.text;
  if (!R.off.back && !regrown.off && b.text.startsWith(p.text)) { regrown.off = 1; R.off = null; log('the line grew meanwhile: once more on the next one'); }
  else if (!R.off.back && b.text && (regrown.offNext || 0) < 3) { regrown.offNext = (regrown.offNext || 0) + 1; R.off = null; log('the game went on by itself meanwhile: once more on the next line'); }
}
/* The word card goes by its own ×, never by a key: where the game takes Esc as "open the settings", everything after it was judged on that screen */
async function shutCard() {
  for (let i = 0; i < 4; i++) {
    const p = await probe(); if (!p.card && !p.popup) return; const o = await origin(); log('close card', p.cardX);
    if (p.cardX) await desk('click', p.cardX[0] + o[0] + (p.cardX[2] >> 1), p.cardX[1] + o[1] + (p.cardX[3] >> 1)); await sleep(900);
  }
  const p = await probe(); if (p.card || p.popup) { why('card-open'); await shot('card-open'); }
}
async function clickWord(p) {
  const chars = [...p.text], k = chars.findIndex((c, i) => /[一-龠]/.test(c) && p.rects[i]), i = k < 0 ? 0 : k, g = await game(), o = await origin(), r = p.rects[i]; if (!r) return;
  await front(g); await desk('click', r[0] + o[0] + (r[2] >> 1), r[1] + o[1] + (r[3] >> 1)); let q; for (let t = 0; t < 8; t++) { await sleep(600); q = await probe(); if (q.popup) break; }
  await sleep(1200); await shot('word'); R.word = { at: i, char: chars[i], popup: !!q.popup, sameLine: q.text === p.text };
  await shutCard(); if (!q.popup && (regrown.wordNext || 0) < 3 && !await lineUp(q)) { regrown.wordNext = (regrown.wordNext || 0) + 1; R.word = null; log('the line had left the screen by itself: once more on the next one'); return; }
  if (!R.word.sameLine && !regrown.word && q.text.startsWith(p.text)) { regrown.word = 1; R.word = null; log('the line grew meanwhile: once more on the next one'); }
}
/* The log opened while options are up: out of it again, the line above them and the options both have to be back */
async function logAtChoice(p) {
  const g = await game(), look = q => ({ text: q.text, cn: TRANSLATED(q.cn), items: optionsOf(q).map(e => e.t) }), rest = () => desk('move', g.client[0] + g.client[2] - 6, g.client[1] + g.client[3] - 6), same = (m, n) => desk('diff', m, n, ...g.client);
  for (let k = 0; k < 8 && !TRANSLATED(p.cn); k++) { await sleep(700); p = await probe(); } await rest(); await sleep(600); await desk('grab', 'c0'); const C = R.choiceLog = { before: look(p) }; await shot('choice-before-log', { box: g.client, frame: 'c0' });
  for (let k = 0; k < 3; k++) { await desk('wheel', 1); await sleep(300); } for (let k = 0; k < 8; k++) { await sleep(900); await desk('grab', 'c1'); C.opened = await same('c0', 'c1'); if (C.opened > .004) break; } if (C.opened <= .004) return;
  await sleep(3000); await shot('choice-log', { box: g.client }); const near = Math.max(.002, C.opened * .15), back = async () => { await rest(); await sleep(1300); await desk('grab', 'c1'); C.left = await same('c0', 'c1'); return C.left <= near; }; let ok = false;
  for (let k = 0; k < 6 && !ok; k++) { await desk('grab', 'c2'); await desk('wheel', -1); ok = await back(); if (!ok && await same('c2', 'c1') < .001) break; }
  if (!ok) { await at(g, .5, .9, 'right'); for (let k = 0; k < 3 && !ok; k++) ok = await back(); }
  const t0 = Date.now(); C.since = []; for (let t = 0; t < 12000; t = Date.now() - t0) { await desk('grab', 'c1'); C.since.push([t, await same('c0', 'c1')]); if (C.since.length % 6 === 2) await shot('choice-back', { box: g.client, frame: 'c1' }); await sleep(400); } // how far from the picture before the log, moment by moment: MeguLit's letters come back on their own
  await shot('choice-after-log', { box: g.client }); C.after = look(await probe()); log('choice log', C);
  /* the box hidden by a right click and put back by another: MeguLit's letters go and come with it */
  await at(g, .5, .35, 'right'); log('box hide', new Date().toISOString()); await rest(); await sleep(700); await shot('box-hidden', { box: g.client }); await sleep(1800); await shot('box-hidden', { box: g.client });
  await at(g, .5, .35, 'right'); log('box show', new Date().toISOString()); await rest(); const t1 = Date.now(); C.shown = []; for (let t = 0; t < 8000; t = Date.now() - t1) { await desk('grab', 'c1'); C.shown.push([t, await same('c0', 'c1')]); if (C.shown.length % 5 === 2) await shot('box-back', { box: g.client, frame: 'c1' }); await sleep(400); } log('box shown', C.shown);
}
/* options left to the game as pictures, with only a reading and a translation set beside them: the press goes to MeguLit's own translation, which has to pick the option too */
const besideOptions = async () => { try { return JSON.parse(await cdp('/reader/', "JSON.stringify([...document.querySelectorAll('.megulit-choice-layer .megulit-choice')].filter(e=>e.checkVisibility()).map(e=>{const j=e.querySelector('.megulit-choice-jp'),n=e.querySelector('.megulit-choice-cn'),q=n&&n.textContent.trim()?n:j,b=q.getBoundingClientRect(),box=x=>{const a=x&&x.getBoundingClientRect();return a&&a.width?[a.left,a.top,a.width,a.height].map(Math.round):null};const w=j&&document.createTreeWalker(j,4),l=[];for(let x;w&&(x=w.nextNode())&&l.length<2;)if(!x.parentElement.closest('rt'))for(let i=0;i<x.length&&l.length<2;i++){const a=document.createRange();a.setStart(x,i);a.setEnd(x,i+1);const z=a.getBoundingClientRect();if(z.width)l.push(z)}const gap=l.length>1?[l[1].left-3,l[1].top,4,l[1].height].map(Math.round):null;return{parts:{gap,letters:box(j),reading:box(j?.querySelector('rt')),translation:box(n)},t:j?.textContent||'',beside:true,r:b.width?[[b.left,b.top,b.width,b.height]]:[]}}).filter(e=>e.r.length))", 5000)); } catch (e) { log('beside', e.message); return []; } };
async function choice(p) {
  if (S.choiceLog && !R.choiceLog) { await logAtChoice(p); p = await probe(); }
  const g = await game(), o = await origin(); let s = await probe(); for (let k = 0; k < 10 && !(s.options.length && s.options.every(q => TRANSLATED(q.cn))); k++) { await sleep(600); s = await probe(); } /* the options' translations come later */ if (isChoice(s)) p = s;
  if (!R.choices.length && isChoice(s)) { // the player thinks for a while: what was drawn has to stay
    const H = []; for (let k = 0; k < 20; k++) { await sleep(500); s = await probe(); H.push([s.options.length, s.options.filter(q => TRANSLATED(q.cn)).length, s.options.filter(q => q.ruby).length]); } R.choiceHold = H; log('options over ten seconds [there, translated, with readings]', H); if (isChoice(s)) p = s; }
  let c = optionsOf(p); if (!c.length) c = await besideOptions(); await overlaps('choice'); await shot('choice', { box: g.client });
  await readerVisible(false); await sleep(350); await shot('choice-reader-hidden', { box: g.client }); await readerVisible(true);
  const C = { items: c.map(e => e.t), options: p.options, cls: p.cls, cn: p.cn }; log('options', p.options); R.choices.push(C); if (!c.length) return;
  const part = S.pressPart?.[pressTurn++ % S.pressPart.length], own = c[0].parts?.[part]; if (own && part === 'reading') own.splice(1, 1, own[1] + (own[3] >> 2)); /* its lower part: the upper one can stand above the button */ const r = own || c[0].r[c[0].r.length >> 1]; if (c[0].parts) log('press', part, 'at', [r[0] + (r[2] >> 1), r[1] + (r[3] >> 1)], c.map(e => e.parts), 'game', g.client, 'page', o);
  await desk('click', r[0] + o[0] + (r[2] >> 1), r[1] + o[1] + (r[3] >> 1)); await sleep(1800); const q = await probe(); C.taken = !isChoice(q); C.pressed = own ? part : c[0].beside ? 'translation' : 'letters'; log('picked', C.pressed, C.taken); chosen = true; await shot('choice-after', { box: g.client });
}
/* Ten lines in a row turned like a player does, with every frame of the reader page watched */
/* One turn of the page, looked at 60 times a second: letters that stay must not leave for even one picture, and between two pages the box may not stand empty
   for more than two frames. By pictures of the screen where the machine takes them fast enough; elsewhere by the page's own frames and the shape of MeguLit's window. */
const watcher = () => S.marks ? STEADY + ';\n' + MARKS : STEADY, marks = async (what = 'take') => { if (!S.marks) return; try { return JSON.parse(await cdp('/reader/', `window.__turnMarks.${what}()`, 5000) || 'null'); } catch (e) { log('marks', e.message); } };
/* CLOUD_TURNS=looks: MeguLit lets the game's own text through for a moment to see how it is painted (the log says "look: "). A player must not see it:
   all pictures of the screen around each such moment, on the first lines of a first start */
const LOOKS = { times: new Set(), list: [], on: false };
async function looksBegin() { LOOKS.on = await desk('roll', 0, 0, 9999, 9999); LOOKS.from = Date.now(); (async () => { while (LOOKS.on) { await sleep(200); await looksTake().catch(e => log('look', e.message)); } })(); }
async function looksTake() {
  let text = ''; try { text = fs.readFileSync(path.join(APP, 'logs', 'hook-events.log'), 'utf8'); } catch { return; }
  for (const [, at, what] of text.matchAll(/^(\S+Z) (look: .*)$/gm)) { const t = Date.parse(at), id = at + what; if (t < LOOKS.from || LOOKS.times.has(id)) continue; LOOKS.times.add(id); const l = { at: t, what: what.slice(0, 300) }; (R.looks ||= []).push(l); if (/waits|not begun/.test(what) || LOOKS.list.length > 5) continue;
    LOOKS.list.push(l); const k = LOOKS.list.length; while (Date.now() < t + 900) await sleep(50); const q = await probe().catch(() => null), o = await origin().catch(() => [0, 0]); l.line = q?.text.slice(0, 30); l.rects = q?.rects.map(r => [r[0] + o[0], r[1] + o[1], r[2], r[3]].map(Math.round)); l.game = (await game())?.client;
    l.frames = await desk('rolled', t - 1300, t + 900, path.join(OUT, 'look-' + k), 1280, ...(l.game || [0, 0, 9999, 9999])); log('look', k, l.what, l.frames.filter(f => f[1]).length); save(); }
}
const PAGE = { take: async (which = 'done') => { try { return JSON.parse(await cdp('/reader/', `window.__cloudSteady.take('${which}')`, 5000)); } catch { return []; } } }, WATCH = 2600, EMPTY = 34; // two frames
async function watch(g, letters, o, hwnd) { // letters in page coordinates; false: nothing to look at
  if (!letters.length) return false; const top = Math.min(...letters.map(a => a[2])) + o[1], end = Math.max(...letters.map(a => a[2] + a[4])) + o[1], h = median(letters.map(a => a[4])), y = Math.max(g.client[1], Math.round(top - h * 2)), Y = Math.min(g.client[1] + g.client[3], Math.round(end + h * 5));
  return desk('watch', g.client[0], y, g.client[2], Y - y, WATCH, hwnd);
}
const cells = (list, o) => list.flatMap(a => [a[1] + o[0], a[2] + o[1], a[3], a[4]].map(Math.round));
async function pictures(set, o, times) { // what the screen showed, as frames; letters too flat to tell are left out, and those not there at the start or, if they stay, at the end
  const old = set.old.length ? await desk('seen', 'first', ...cells(set.old, o)) : [], fresh = set.fresh.length ? await desk('seen', 'last', ...cells(set.fresh, o)) : [], end = old.length - 1;
  const keep = set.old.map((_, i) => i).filter(i => old[0][i] === '1' && (!set.same || old[end][i] === '1')), kept = set.fresh.map((_, i) => i).filter(i => fresh[0][i] !== '-');
  return times.map((t, k) => ({ t, old: keep.map(i => old[k][i] === '1'), fresh: kept.map(i => fresh[k][i] === '1') }));
}
async function turn(p, go) {
  const g = await game(), w = (await desk('wins')).find(x => x.title === 'MeguLit tools'), o = w ? w.client : [0, 0, 0, 0], was = (await PAGE.take()).pop()?.g || []; let on = false; try { on = !!g && await watch(g, was, o, w ? w.hwnd : 0); } catch (e) { log('watch', e.message); }
  await marks(); await PAGE.take('early'); let traced = null; turn.n = (turn.n || 0) + 1; if (on && turn.n >= 2 && turn.n <= 5) try { traced = await require('./guest/trace.cjs').start(path.join(APP, 'logs')); } catch (e) { log('trace', e.message); } if (on) await sleep(150); const q = await go(); if (traced) { await sleep(700); try { log('trace', turn.n, JSON.stringify(await traced(path.join(OUT, 'trace-' + turn.n + '.json.gz')))); } catch (e) { log('trace', e.message); } } if (!on) return q;
  try {
    const { times, windows } = await desk('watched'), end = times[times.length - 1], states = (await PAGE.take()).filter(s => s.t <= end), early = (await PAGE.take('early')).filter(s => s.t <= end), now = states[states.length - 1]?.g || []; if (times.length < 2 || !now.length) return q;
    const set = turnOf.plan(was, now), steps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b), step = steps[steps.length >> 1], fast = step <= 17.5 && steps[Math.floor(steps.length * .9)] <= 25;
    let B = turnOf.merge(states, windows, set); const A = await pictures(set, o, times), T = { line: q.text.slice(0, 16), same: set.same, press: Math.round(pressed), by: fast ? 'screen' : 'page', ...S.marks && { t0: Math.round(times[0]), marks: await marks() }, step: Math.round(step * 10) / 10 }, of = f => set.same ? { blinks: turnOf.blinks(f).map(({ t, ...b }) => ({ at: Math.round(t - times[0]), ...b })) } : { gap: turnOf.gap(f) };
    T.screen = of(A); T.page = of(B); if (early.length) T.early = of(turnOf.merge(early, windows, set)); const s = T[T.by]; if (set.same) T.blinks = s.blinks.length ? s.blinks : T.screen.blinks; /* a slow camera may miss one, but what it saw was there */ else T.gap = s.gap ?? T.page.gap; if (!set.same && T.page.gap !== null && T.page.gap < T.gap - 50) { T.by = 'page'; T.gap = T.page.gap; } // the pictures only look for the last line's letters
    if (T.blinks?.length) { await sleep(600); const at = times[0] + T.blinks[0].at; if (turnLog.cleared(turnLog.read(path.join(APP, 'logs')), at - 400, at + T.blinks[0].ms + 100)) { set.old = was; set.fresh = now.slice(0, 3); set.same = false; B = turnOf.merge(states, windows, set); T.gap = turnOf.gap(B) ?? 0; /* never empty: the next line took its place at once */ T.by = 'page'; T.alike = T.blinks; T.same = set.same = false; delete T.blinks; } } // two lines that begin alike
    if (S.marks) { await sleep(600); const c = turnLog.clock(turnLog.read(path.join(APP, 'logs')), (set.fresh.length ? now.slice(now.indexOf(set.fresh[0])) : now).map(a => a[0]).join(''), times[0] - 200, end); T.at = { press: Math.round(pressed), ...c, seen: Math.round(turnOf.arrived(A) || 0) }; } // every turn, by the clock: when the game gave the line, when a letter of it was on the screen
    if (T.gap > EMPTY) { const f = T.by === 'screen' && T.screen.gap !== null ? A : B, from = turnOf.emptied(f); T.from = Math.round(from); await sleep(600); const c = turnLog.clock(turnLog.read(path.join(APP, 'logs')), set.fresh.length ? now.slice(now.indexOf(set.fresh[0])).map(a => a[0]).join('') : '', from - 1500, from + T.gap + 2500); T.clock = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v && Math.round(v - from)])); Object.assign(T, turnLog.share(T.gap, from, c));
      /* what MeguLit's page held at each moment around it, beside pictures of the same moments: letters on the screen that the page does not have are the game's own */
      T.page_ = states.filter(s => s.t > from - 300 && s.t < from + T.gap + 300).map(s => [Math.round(s.t - from), s.g.length, s.g.slice(0, 6).map(a => a[0]).join('')]); { /* the first picture with a letter of the new line, and the one before it: was it there before the page was seen to have it? */ const at = turnOf.arrived(A), k = times.findIndex(t => t === at); if (S.marks && k > 0) { T.came = []; for (const i of [k - 1, k]) { await desk('pick', i, 'turn-now'); T.came.push([Math.round(times[i] - from), await shot('came', { frame: 'turn-now' })]); } } }
      T.shape = windows.filter(w => w[0] > from - 300 && w[0] < from + T.gap + 300).map(w => [Math.round(w[0] - from), w[1], w[4] ? w[4].length / 4 : -1]);
      if (R.turns?.filter(x => x.strip).length > 3) { /* enough */ } else { T.strip = []; for (const d of [-40, 0, 35, 70, 105, 140, 210, T.gap + 60]) { const k = times.findIndex(t => t - from >= d); if (k < 0) continue; await desk('pick', k, 'turn-now'); T.strip.push([Math.round(times[k] - from), await shot('strip', { frame: 'turn-now' })]); } } }
    else if (S.strips && !set.same) { const from = turnOf.emptied(A) || turnOf.emptied(B); T.strip = []; for (let d = -70; d <= 330; d += 35) { const k = times.findIndex(t => t - from >= d); if (k < 0 || T.strip.some(x => x[2] === k)) continue; await desk('pick', k, 'turn-now'); T.strip.push([Math.round(times[k] - from), await shot('strip', { frame: 'turn-now' }), k]); } } // to be looked at although nothing was measured: the game's own letters may show between two lines
    (R.turns ||= []).push(T); if (T.blinks?.length || T.gap > EMPTY) { log('turn', T); if (R.turns.filter(x => x.shot).length < 6) { const at_ = T.blinks?.length ? T.blinks[0].at : A.find((f, i) => i && !f.old.some(Boolean))?.t - times[0]; if (at_ >= 0) { const k = times.findIndex(t => t - times[0] >= at_ - 1); await desk('pick', Math.max(0, k), 'turn-now'); T.shot = await shot(T.blinks?.length ? 'blink' : 'empty', { frame: 'turn-now' }); } } }
  } catch (e) { log('turn', e.message); } return q;
}
/* The same pages turned once with MeguLit's picture and, on another machine, once with the game's own (learning mode off for the length of the turn):
   both judged by the same pictures of the screen, so that the two can be paired line by line */
async function compareTurns(p, off) {
  await cdp('/reader/', watcher(), 5000).catch(e => log('steady', e.message)); R.pairs = []; let prev = p.text, still = 0, known = p.rects.map(r => ['', ...r]);
  for (let i = 0; i < 45 && R.pairs.filter(t => !t.same && t.gap !== null).length < 14 && still < 4 && left() > 3 * 60000; i++) {
    if (isChoice(p)) { await choice(p); p = await nextLine(prev, 3500); prev = p.text; continue; }
    const g = await game(); if (!g) throw new Stop('game-exited', 'while turning pages'); const o = await origin(); let was = (await PAGE.take()).pop()?.g || []; const placed = was.length > 0; if (placed) known = was; else if (off) was = known; // a line that came while MeguLit was off may have no letters on its page: a new page begins where the last one did
    if (off) { await front(g); await desk('key', VK.h, 'alt'); await sleep(1300); }
    await marks(); const on = await watch(g, was, o, 0).catch(() => false); if (on) await sleep(150); await advance(p); let times = []; if (on) times = (await desk('watched')).times; else await sleep(WATCH);
    if (off) { await front(await game()); await desk('key', VK.h, 'alt'); await sleep(1300); }
    p = await nextLine(prev, 3500); if (!p.text || p.text === prev) { still++; continue; } still = 0; prev = p.text;
    const now = (await PAGE.take()).pop()?.g || []; if (times.length < 2 || !now.length && !(off && was.length)) { log('not measured', p.text, on, times.length, was.length, now.length); continue; } const set = placed && now.length ? turnOf.plan(was, now) : { same: false, old: was.slice(0, 12), fresh: (now.length ? now : was).slice(0, 3) }, f = await pictures(set, o, times), gap = set.same ? null : turnOf.gap(f), gone = set.same ? 0 : turnOf.emptied(f), T = { line: p.text.slice(0, 24), same: set.same, gap, blinks: set.same ? turnOf.blinks(f).map(x => x.ms) : undefined, /* with MeguLit off too: then the game fades its own page */ gone: gone && Math.round(gone - times[0]), step: Math.round((times[times.length - 1] - times[0]) / (times.length - 1) * 10) / 10 };
    if (!set.same && set.fresh.length) { /* how long after its text was known a letter of the new line was to be seen: with MeguLit off that is the game's own time, a fade included, and no gap of MeguLit's */
      await sleep(600); const c = turnLog.clock(turnLog.read(path.join(APP, 'logs')), now.length ? now.slice(now.indexOf(set.fresh[0])).map(a => a[0]).join('') : p.text, times[0] - 200, times[times.length - 1]), seen = turnOf.arrived(f); T.at = { press: Math.round(pressed), ...c, seen: Math.round(seen) }; if (seen && c.given) { T.after = Math.round(seen - c.given); if (R.pairs.filter(x => x.near).length < 3) { T.near = []; for (const t of [seen - 60, seen, seen + 40, c.given - 20, c.given + 40]) { const k = times.findIndex(x => x >= t - 1); if (k < 0) continue; await desk('pick', k, 'turn-now'); T.near.push([Math.round(times[k] - c.given), await shot('near', { frame: 'turn-now' })]); } } } } // pictures around both moments: is it really there before its text is known?
    if (gap !== null && R.pairs.filter(x => x.shot).length < 14) { const k = times.findIndex(t => t >= gone + gap / 2); await desk('pick', Math.max(0, k), 'turn-now'); T.shot = await shot('pair', { frame: 'turn-now' }); }
    if (S.marks) T.marks = await marks();
    R.pairs.push(T); log('pair', T); save(); }
}
/* The same lines twice on one machine: turned with MeguLit, then the game started without it, and every press made again at the same moments after its window came.
   Each turn is judged by the same places on the screen: what both show is the game's own */
async function look(m, times, at_, who, press) {
  const f = await pictures(m.set, [m.o[0] + at_[0] - m.client[0], m.o[1] + at_[1] - m.client[1]], times), gap = m.set.same ? null : turnOf.gap(f), blinks = m.set.same ? turnOf.blinks(f).map(x => x.ms) : [], bad = gap > EMPTY || blinks.length > 0; if (bad) m.strip = true;
  const from = !m.set.same && turnOf.emptied(f) || times[0] + 300, V = { gap, blinks, press, gone: Math.round(from - press), given: turnOf.arrived(f) && Math.round(turnOf.arrived(f) - press), step: Math.round((times[times.length - 1] - times[0]) / (times.length - 1) * 10) / 10, strip: [] };
  for (const d of m.strip ? [-70, 0, 35, 70, 105, 140, 210, 350, 700, 1200] : []) { const k = times.findIndex(t => t - from >= d); if (k < 0) break; await desk('pick', k, 'turn-now'); V.strip.push([Math.round(times[k] - from), await shot('both-' + who, { frame: 'turn-now' })]); }
  await desk('pick', times.length - 1, 'turn-now'); V.end = await shot('end-' + who, { frame: 'turn-now', max: 640 }); return V;
}
async function sideBySide(p, exe) {
  await cdp('/reader/', watcher(), 5000).catch(e => log('steady', e.message)); R.both = []; let prev = p.text, still = 0;
  for (let i = 0; i < 30 && R.both.length < 24 && still < 4 && left() > 4 * 60000; i++) {
    if (isChoice(p)) { await choice(p); p = await nextLine(prev, 3500); prev = p.text; continue; }
    const g = await game(); if (!g) throw new Stop('game-exited', 'while turning pages'); const o = await origin(), was = (await PAGE.take()).pop()?.g || p.rects.map(r => ['', ...r]), m = { t: Date.now(), turn: true, was, o, client: g.client }; tape.push(m);
    const on = await watch(g, was, o, 0).catch(() => false); if (on) await sleep(150); await advance(p); const press = pressed; const times = on ? (await desk('watched')).times : []; if (!on) await sleep(WATCH);
    p = await nextLine(prev, 3500); if (!p.text || p.text === prev) { still++; continue; } still = 0; prev = p.text; const now = (await PAGE.take()).pop()?.g || []; if (times.length < 2 || !now.length) continue;
    m.set = turnOf.plan(was, now); m.pair = { line: p.text.slice(0, 24), same: m.set.same, megulit: await look(m, times, g.client, 'megulit', press) }; R.both.push(m.pair); log('with', m.pair); save();
  }
  const T = tape; tape = null; say('without MeguLit'); begun = 'alone'; clock = Date.now(); arm(LIMIT);
  cp.spawnSync('taskkill', ['/F', '/T', '/IM', 'MeguLit.exe'], { windowsHide: true }); if (!await stopGame()) throw new Stop('restart-unread', 'the game would not close');
  const [run, args] = S.locale !== false && x86(exe) ? localeHelper() : [exe, null]; stages.push([begun, Date.now()]); cp.spawn(run, args ? [...args, exe] : [], { cwd: path.dirname(exe), stdio: 'ignore', detached: true }).on('error', e => log('alone', e.message)).unref();
  let g = null; for (let t = 0; t < 40 && !g; t++) { await sleep(1500); await dialogs(); g = await game(); } if (!g) throw new Stop('no-window', 'without MeguLit'); await shot('window-alone', { max: 1280 }); log('alone window', g.client);
  /* The same press is not the same line: a press that is lost, or one more, and all after it are one off. So the letters on the screen say which line the game is at */
  const turns = T.filter(e => e.turn && e.set), key = b => b.slice(1, 3).map(v => Math.round(v / 6)).join(), put = (e, g) => [e.o[0] + g.client[0] - e.client[0], e.o[1] + g.client[1] - e.client[1]];
  const lineAt = async (g, k) => { // of all the lines, the one whose letters are there and nothing beside them; -1: none
    const near = turns.map((e, j) => [e, j]), found = []; const all = new Map(); for (const [e] of near) for (const b of e.was) if (!/[\s、。・…「」―ー]/.test(b[0])) all.set(key(b), [b, e]);
    await desk('grab', 'line'); const lit = new Map(); for (const [q, [b, e]] of all) { const o = put(e, g); lit.set(q, (await desk('ink', 'line', Math.round(b[1] + o[0]), Math.round(b[2] + o[1]), b[3], b[4]))[0] >= .04); }
    const on = [...lit.values()].filter(Boolean).length; let best = [-1, 0]; for (const [e, j] of near) { const q = [...new Set(e.was.map(key))].filter(q => lit.has(q)), hit = q.filter(q => lit.get(q)).length, over = b => e.was.some(a => a[1] < b[1] + b[3] && b[1] < a[1] + a[3] && a[2] < b[2] + b[4] && b[2] < a[2] + a[4]), beside = [...all].filter(([q, [b]]) => lit.get(q) && !over(b)).length /* letters of different widths: another line has its own places, on top of this one's */, score = q.length ? hit / q.length - beside / Math.max(on, 1) : beside < 2 ? .7 : 0; if (Math.abs(j - k) <= 4) found.push([j, score]); } /* a press lost or one too many is a few lines at most; of those that fit about as well, the nearest */ const top = Math.max(...found.map(x => x[1])); best = found.filter(x => x[1] >= top - .1).sort((a, b) => Math.abs(a[0] - k) - Math.abs(b[0] - k) || b[1] - a[1])[0] || best; log('line on the screen', k, best[0], Math.round(best[1] * 100) / 100, on, lit.size); return best[1] >= .7 ? best[0] : -1; };
  let last = Date.now(), m = null, skip = null;
  for (const [i, e] of T.entries()) {
    if (skip) { if (e !== skip) continue; skip = null; last = Date.now(); m = null; }
    await sleep(Math.max(0, (i ? e.t - T[i - 1].t : e.t - T.from) - (Date.now() - last))); last = Date.now(); if (e.a?.[2] === 'alt') continue; g = await game(); if (!g) { await dialogs(); if (!alive()) throw new Stop('game-exited', 'without MeguLit'); continue; }
    if (e.turn) { m = null; if (!e.set) continue;
      const k = turns.indexOf(e); let j = await lineAt(g, k); for (let n = 0; n < 4 && j >= 0 && j < k; n++) { if (S.advance && S.advance !== 'click') { await front(g); await desk('key', VK[S.advance]); } else await at(g, ...(S.at || [.5, .35])); await sleep(WATCH); j = await lineAt(g, k); }
      if (j !== k) { log('without: another line', k, j); await shot('alone-other', { box: g.client, max: 800, frame: 'line' }); e.pair.game = null; if (j > k) { skip = turns[j]; continue; } continue; } // no line of the game's own to set beside it: unknown, not 0
      if (await watch(g, e.was, [e.o[0] + g.client[0] - e.client[0], e.o[1] + g.client[1] - e.client[1]], 0).catch(() => false)) m = e; continue; }
    const a = [...e.a]; if (/click|move/.test(a[0]) && e.client) { a[1] = Math.round(g.client[0] + (a[1] - e.client[0]) * g.client[2] / e.client[2]); a[2] = Math.round(g.client[1] + (a[2] - e.client[1]) * g.client[3] / e.client[3]); }
    await front(g); const press = Date.now() + (a[0] === 'click' ? 120 : 0); await desk(...a); if (!m || a[0] === 'move') continue;
    const { times } = await desk('watched'); if (times.length > 1) { m.pair.game = await look(m, times, g.client, 'game', press); log('without', m.pair); save(); } m = null;
  }
}
/* CLOUD_TURNS=black: does the game's picture go black for a moment while nobody touches it? Its right quarter, where no text is, 60 times a second:
   first with MeguLit, then the game started without it */
const drawsWith = pid => [...new Set(['System32', 'SysWOW64'].flatMap(d => (cp.spawnSync('C:/Windows/' + d + '/tasklist.exe', ['/m', '/fi', 'PID eq ' + pid], { encoding: 'utf8', windowsHide: true, timeout: 20000 }).stdout || '').toLowerCase().match(/\b(d3d\d+|ddraw|opengl32|vulkan-1|dxgi)\.dll/g) || []))].sort();
async function still(who, i = 0, ms = 6000, hwnd = 0) { // nobody touches the game: pictures much darker than the others, a few in a row at the most, are blinks. A longer run is the game's own fade
  const g = await game(); if (!g) throw new Stop('game-exited', who); const [x, y, w, h] = g.client, T = { who, i, shot: await shot('black-' + who, { box: g.client, max: 800 }) };
  if (await desk('watch', Math.round(x + w * .75), Math.round(y + h * .03), Math.round(w * .23), Math.round(h * .6), ms, hwnd)) {
    const { times, windows } = await desk('watched'), v = await desk('levels'), usual = median(v), dark = v.map((n, k) => n < usual * .3 ? k : -1).filter(k => k >= 0), runs = []; for (const k of dark) { const l = runs[runs.length - 1]; if (l && l[l.length - 1] === k - 1) l.push(k); else runs.push([k]); }
    const blinks = runs.filter(l => l.length <= 4 && l[0] > 0 && l[l.length - 1] < v.length - 1); Object.assign(T, { frames: v.length, usual, low: Math.min(...v), at: blinks.map(l => Math.round(times[l[0]] - times[0])), long: runs.map(l => l.length).filter(n => n > 4), tooDark: usual < 8 || undefined, layer: hwnd ? windows.slice(0, 40).map(w => [Math.round(w[0] - times[0]), w[1], w[2]]) : undefined });
    if (blinks.length) { await desk('pick', blinks[0][0], 'dark'); T.dark = await shot('dark-' + who, { frame: 'dark' }); } }
  if (!i) T.draws = drawsWith(g.pid); (R.black ||= []).push(T); log('black', T); save(); return T;
}
async function blackFrames(p, exe) {
  const look = async who => { for (let i = 0; i < 4; i++) { await sleep(3000); const g = await game(); if (!i) await profile(who); await still(who, i); if (who === 'megulit') { await advance(p); p = await nextLine(p.text, 3500); } else await at(g, .5, .35); } };
  await look('megulit'); say('without MeguLit'); begun = 'alone'; clock = Date.now(); arm(LIMIT);
  cp.spawnSync('taskkill', ['/F', '/T', '/IM', 'MeguLit.exe'], { windowsHide: true }); if (!await stopGame()) throw new Stop('restart-unread', 'the game would not close');
  const [run, args] = S.locale !== false && x86(exe) ? localeHelper() : [exe, null]; stages.push([begun, Date.now()]); cp.spawn(run, args ? [...args, exe] : [], { cwd: path.dirname(exe), stdio: 'ignore', detached: true }).on('error', e => log('alone', e.message)).unref();
  let g = null; for (let t = 0; t < 40 && !g; t++) { await sleep(1500); await dialogs(); g = await game(); } if (!g) throw new Stop('no-window', 'without MeguLit'); await sleep(6000); for (const s of S.steps || []) await step(s); await look('game');
}
/* CLOUD_TURNS=black-fixed: with MeguLit, then the game by itself, both led by the sample's own steps alone, so that a MeguLit that cannot read the game will do.
   CLOUD_TURNS=black-join: the game by itself first, then MeguLit joins that same process */
function asPlayer(exe) { // with a player's rights, like MeguLit: not the runner's
  const [run, args] = S.locale !== false && x86(exe) ? localeHelper() : [exe, null], file = path.join(APP, '..', 'alone.cmd'); fs.writeFileSync(file, `@echo off\r\nchcp 65001 >nul\r\nstart "" /d "${path.dirname(exe)}" "${run}" ${args ? [...args, exe].map(a => `"${a}"`).join(' ') : ''}\r\n`); R.aloneBy = [path.basename(run), ...(args || [])];
  const ps = `$ErrorActionPreference='Stop'; $a=New-ScheduledTaskAction -Execute cmd.exe -Argument '/c "${file}"'; $p=New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\\$env:USERNAME" -LogonType Interactive -RunLevel Limited; $s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -Priority 4; Register-ScheduledTask -TaskName cloud-matrix-alone -Action $a -Principal $p -Settings $s -Force | Out-Null; Start-ScheduledTask -TaskName cloud-matrix-alone`;
  const q = cp.spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 60000 }); if (q.status) throw new Stop('alone', q.stderr);
}
async function profile(who) {
  const g = await game(); if (!g) return; const all = await desk('wins'), above = []; for (const w of all) { if (w.hwnd === g.hwnd) break; if (!w.min && w.rect[0] < g.client[0] + g.client[2] && w.rect[0] + w.rect[2] > g.client[0] && w.rect[1] < g.client[1] + g.client[3] && w.rect[1] + w.rect[3] > g.client[1]) above.push([w.title, w.cls, path.basename(w.path), w.rect]); }
  const q = await desk('proc', g.pid, g.hwnd), env = Object.fromEntries((q.env || []).filter(e => e.indexOf('=') > 0).map(e => [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)])), layers = ['HKCU', 'HKLM'].map(k => (cp.spawnSync('reg', ['query', k + '\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers'], { encoding: 'utf8', windowsHide: true }).stdout || '').trim());
  (R.profiles ||= {})[who] = { ...q, env, layers, rect: g.rect, client: g.client, front: g.fg, above }; log('profile', who, q.admin, g.rect, g.client, g.fg, above.length, (q.dlls || []).length); save();
}
async function fourTimes(who) { for (let i = 0; i < 4; i++) { const g = await game(); if (g) await front(g); await sleep(3000); if (!i) await profile(who); await still(who, i); const h = await game(); R.black[R.black.length - 1].front = h?.fg; if (h) await at(h, .5, .35); } }
async function windowCome() { let g = null; for (let t = 0; t < 40 && !g; t++) { await sleep(1500); await dialogs(); g = await game(); } if (!g) throw new Stop(alive() ? 'no-window' : 'game-exited'); await sleep(6000); return g; }
async function blackFixed(exe, id, join) {
  const launch = () => call('launch_prepare', { id, mode: 'learn' }).then(() => call('launch', { id, mode: 'learn' })).then(v => { R.launch = v; }, e => { R.launchFailed = String(e.detail || e.message).slice(0, 300); log('launch', R.launchFailed); });
  const alone = async () => { asPlayer(exe); await windowCome(); for (const s of S.steps || []) await step(s); };
  if (join) { say('alone first'); await alone(); await fourTimes('before'); say('join'); await launch(); await sleep(12000); await fourTimes('joined'); return; }
  say('launch'); await launch(); await windowCome(); for (const s of S.steps || []) await step(s); await fourTimes('megulit'); const was = (await game())?.rect;
  say('without MeguLit'); clock = Date.now(); arm(LIMIT); cp.spawnSync('taskkill', ['/F', '/T', '/IM', 'MeguLit.exe'], { windowsHide: true }); if (!await stopGame()) throw new Stop('restart-unread', 'the game would not close');
  await alone(); await fourTimes('game'); const g = await game(); if (g && was && g.rect.some((v, i) => Math.abs(v - was[i]) > 2)) { R.moved = [g.rect, was]; await desk('put', g.hwnd, ...was); await sleep(1500); await fourTimes('game-same-place'); }
}
/* CLOUD_TURNS=black-states: the same line all the time, one thing of MeguLit's less at a time */
async function blackStates() {
  const count = async (who, hwnd) => { for (let i = 0; i < 3; i++) { await sleep(1500); await still(who, i, 6000, hwnd); } }, altH = async () => { await front(await game()); await desk('key', VK.h, 'alt'); await sleep(2500); };
  const layer = async () => (await desk('wins')).find(x => x.title === 'MeguLit tools'), running = () => (cp.spawnSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).stdout.match(/^"[^"]+","\d+"/gm) || []).filter(l => /megulit|galwindow|hookbridge|node\.exe|webview|wgc/i.test(l)), note = (who, v) => { (R.states ||= []).push([who, v]); log('state', who, v); };
  await count('normal'); await altH(); await count('alt-h'); await altH(); await count('normal-again');
  const w = await layer(); if (w) { await desk('away', w.hwnd, -20000, w.rect[1], 'keep'); await sleep(1000); await count('layer-away', w.hwnd); await desk('away', w.hwnd, w.rect[0], w.rect[1]); } else note('layer-away', 'no layer window');
  note('before kill', running()); cp.spawnSync('taskkill', ['/F', '/IM', 'MeguLit.exe'], { windowsHide: true }); await sleep(2500); note('MeguLit.exe ended', running()); if (await game()) await count('ended');
  for (const n of [...new Set(running().map(l => l.match(/^"([^"]+)"/)[1]))]) if (/^(galwindow|hookbridge|megulit)/i.test(n)) cp.spawnSync('taskkill', ['/F', '/IM', n], { windowsHide: true }); await sleep(2500); note('its helpers ended', running()); if (await game()) await count('all-ended');
}
/* Opened again and again, with MeguLit or without it: how often does the game stop answering? The sample's first steps up to its first click, then twenty seconds */
async function opens(exe, times, start) {
  const cpu = require('node:os').cpus(); R.opens = { cpu: cpu[0]?.model.trim(), cores: cpu.length, runs: [] }; let kept = false; fs.mkdirSync(path.join(OUT, 'hang'), { recursive: true });
  const look = (pid, file) => { const r = cp.spawnSync(path.join(__dirname, 'guest', 'hang.exe'), ['now', String(pid), ...(file ? [path.join(OUT, 'hang', file)] : [])], { encoding: 'utf8', windowsHide: true, timeout: 60000 }); try { return JSON.parse(r.stdout); } catch { return { error: String(r.stderr || r.stdout || r.error).slice(0, 200) }; } };
  for (let i = 1; i <= times; i++) {
    say('open ' + i); const T = { i }; R.opens.runs.push(T); start().catch(e => { T.start = String(e.detail || e.message).slice(0, 200); });
    let g = null; for (let t = 0; t < 120 && !g; t++) { await sleep(500); if (t % 4 === 3) await dialogs(); g = await game(); } if (!g) { T.state = 'no window'; await stopGame(); continue; }
    for (const s of S.steps || []) { await step(s); if (s[0] === 'c') break; } await sleep(20000); g = await game() || (await desk('wins')).find(w => inside(w.path)); if (!g) { T.state = 'gone'; T.crash = crashes(); await stopGame(); continue; }
    Object.assign(T, look(g.pid)); T.state = T.hung ? 'hung' : 'answers'; if (T.hung) { look(g.pid, `open-${i}-hung-1.dmp`); await sleep(5000); T.still = look(g.pid, `open-${i}-hung-2.dmp`).hung; } else if (!kept) { kept = true; look(g.pid, `open-${i}-fine.dmp`); }
    await shot('open-' + i, { max: 800 }); log('open', T); save(); await stopGame();
  }
}
async function steady(p) {
  await cdp('/reader/', watcher(), 5000).catch(e => log('steady', e.message)); let prev = p.text, turned = 0;
  for (let i = 0; i < 14 && turned < 10 && left() > 4 * 60000; i++) { if (isChoice(p)) break; let went = false; const q = await turn(p, async () => (went = await advance(p)) ? nextLine(prev, 3500) : p); if (!went) break; p = q; read.add(p.text); if (p.text && p.text !== prev) { turned++; prev = p.text; missed = 0; } else missed++; }
  await marks('stop'); try { R.steady = { turned, ...JSON.parse(await cdp('/reader/', 'window.__cloudSteady.stop()', 5000)) }; } catch (e) { log('steady', e.message); } log('steady', R.steady); return p;
}
/* The game's own buttons under a full text box (the sample says where): the click has to reach the game. MeguLit's own note of each click says whether it kept it, the pictures what the game did */
async function pressOwn(p) {
  const b = S.buttons.shift(), g = await game(); if (!g) return; await front(g); const x = Math.round(g.client[0] + g.client[2] * b.at[0]), y = Math.round(g.client[1] + g.client[3] * b.at[1]);
  await desk('move', x, y); await sleep(500); await shot('button-' + b.name, { box: g.client }); await desk('grab', 'before'); await desk('click', x, y); await sleep(1200); await desk('grab', 'after');
  const said = clicks().reverse().find(l => Math.abs(l.x - x) < 3 && Math.abs(l.y - y) < 3);
  const B = { name: b.name, rows: rows(p), kept: said ? !!said.isolated : null, changed: await desk('diff', 'before', 'after', ...g.client) }; (R.buttons ||= []).push(B); log('button', B); await shot('button-' + b.name + '-after', { box: g.client, frame: 'after' });
  if (b.toggle) { await desk('click', x, y); await sleep(900); }
  if (b.leave) for (let k = 0; k < 3 && !B.kept; k++) { // it opened a page of the game's: out of it again with a right click, or everything after is judged on that page
    if (await desk('diff', 'before', 'after', ...g.client) < .02) break; await at(g, .5, .35, 'right'); await sleep(1500); await desk('grab', 'after'); B.left = await desk('diff', 'before', 'after', ...g.client); }
}
const rows = p => { const ys = []; for (const r of p.rects) if (!ys.some(y => Math.abs(y - r[1]) < r[3] * .6)) ys.push(r[1]); return ys.length; };
/* Is a line on the screen now, drawn by MeguLit? After a title comes back or a film starts the reader still knows the last sentence, but nothing of it shows: there is nothing to judge then */
async function lineUp(p) {
  const g = await game(); if (!g || !body(p)) return false; const o = await origin(), x = Math.min(...p.rects.map(r => r[0])), y = Math.min(...p.rects.map(r => r[1])), box = [x + o[0], y + o[1], Math.max(...p.rects.map(r => r[0] + r[2])) - x, Math.max(...p.rects.map(r => r[1] + r[3])) - y];
  await desk('move', g.client[0] + g.client[2] - 6, g.client[1] + 6); await sleep(300); await desk('grab', 'up1'); await readerVisible(false); await sleep(350); await desk('grab', 'up2'); await sleep(350); await desk('grab', 'up3'); await readerVisible(true); await sleep(350);
  const d = await desk('diff', 'up1', 'up2', ...box), calm = await desk('diff', 'up2', 'up3', ...box), up = d > calm * 1.5 + .01; log('line on the screen', up, d, calm); return up;
}
let hung; const arm = ms => { clearTimeout(hung); hung = setTimeout(() => { why('hung', now); R.early = !R.lines.length; finish(); }, ms + 3 * 60000); hung.unref(); };
const unjudged = what => { (R.notJudged ||= []).push(what); log('not judged, no line on the screen:', what); };
/* a way out along the edges of a page (BACK, もどる, ×): whatever lights up under the pointer there */
async function edgeButtons(g) {
  const [X, Y, W, H] = g.client, own = await probe(), o = await origin(), hot = [], n = 16; await desk('move', X + (W >> 1), Y + (H >> 1)); await sleep(500); await desk('grab', 'edge0'); await sleep(200); await desk('grab', 'edge1');
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const fx = (c + .5) / n, fy = (r + .5) / n; if (fx > .16 && fx < .84 && fy > .12 && fy < .88) continue; const x = Math.round(X + W * fx), y = Math.round(Y + H * fy); if (onOwn(own, o, x, y)) continue;
    await desk('move', x, y); await sleep(90); await desk('grab', 'edge'); const w = Math.round(W * .14), h = Math.round(H * .08), b = [Math.max(X, x - (w >> 1)), Math.max(Y, y - (h >> 1)), w, h], d = await desk('diff', 'edge0', 'edge', ...b) - await desk('diff', 'edge0', 'edge1', ...b);
    if (d > .02) { const near = hot.find(q => Math.abs(q[0] - fx) < .13 && Math.abs(q[1] - fy) < .1); if (!near) hot.push([fx, fy, d]); else if (d > near[2]) near.splice(0, 3, fx, fy, d); }
  }
  log('edge buttons', hot); return hot.sort((a, b) => b[2] - a[2]).slice(0, 5);
}
/* The game's own log: wheel up over the window, then back. "Back" is decided by the picture of the line taken before (nothing is switched off for it: some engines take a line up again only from the next one on) */
async function backlog(p) {
  const g = await game(); if (!g) return; await front(g); const o = await origin(), [X, Y, W, H] = g.client, middle = [X + (W >> 1), Y + (H >> 1)], ys = p.rects.map(r => r[1] + o[1]);
  const y0 = Math.max(Y, (ys.length ? Math.min(...ys) : Y) - 60), y1 = Math.min(Y + H, ys.length ? Math.max(...p.rects.map(r => r[1] + r[3] + o[1])) + 90 : Y + H), band = [X, y0, W, Math.max(1, y1 - y0)], top = [X, Y, W, H >> 1];
  const rest = () => desk('move', ...middle), differ = (m, n, box = band) => desk('diff', m, n, ...box);
  let calm, calmTop; await rest(); await sleep(300); await desk('grab', 'nolog0');
  for (let k = 0; k < 6; k++) { await sleep(1800); await desk('grab', 'nolog'); calm = await differ('nolog0', 'nolog'); calmTop = await differ('nolog0', 'nolog', top); if (calm < .2 && calmTop < .2) break; await desk('grab', 'nolog0'); } // how much the scene moves by itself, once a change of scene is over
  await shot('before-log', { box: g.client, frame: 'nolog' }); await readerVisible(false); await sleep(350); await desk('grab', 'nologbare'); await readerVisible(true); await sleep(350);
  log('log press', 'wheel up', new Date().toISOString()); for (let k = 0; k < 3; k++) { await desk('wheel', 1); await sleep(300); } let d, dTop; for (let k = 0; k < 14; k++) { await sleep(900); await desk('grab', 'log'); d = await differ('nolog', 'log'); dTop = await differ('nolog', 'log', top); if (d >= calm * 1.5 + .003 || dTop >= calmTop * 1.5 + .01) { await sleep(900); await desk('grab', 'log'); d = await differ('nolog', 'log'); dTop = await differ('nolog', 'log', top); break; } } const q = await probe(); // some fade in, some load for seconds
  await shot('backlog', { box: g.client, frame: 'log' });
  const L = R.backlog = { changed: d, changedTop: dTop, calm, calmTop, text: q.text.slice(0, 40), chars: q.rects.length }; if (d < calm * 1.5 + .003 && dTop < calmTop * 1.5 + .01) return; /* no log on the wheel: nothing to leave, and a right click would open the menu */
  await overlaps('backlog');
  if (q.rects.length) { // MeguLit's line still drawn although the log's own text now stands in the same place
    await readerVisible(false); await sleep(350); await desk('grab', 'logbare'); await sleep(350); await desk('grab', 'logbare2'); await readerVisible(true); await sleep(350);
    const [b0, b1] = [await ink('nologbare', q.rects, o), await ink('logbare', q.rects, o)], [xs, ye] = [q.rects.map(r => r[0] + o[0]), q.rects.map(r => r[1] + o[1])], all = [Math.min(...xs), Math.min(...ye), Math.max(...q.rects.map(r => r[0] + r[2] + o[0])) - Math.min(...xs), Math.max(...q.rects.map(r => r[1] + r[3] + o[1])) - Math.min(...ye)];
    L.over = { moves: await differ('logbare', 'logbare2', all) /* a lit row of the game's own that pulses */, drawn: await differ('log', 'logbare', all), share: b1.filter((v, i) => v >= b0[i] + .03).length / b1.length, same: q.text === p.text };
  }
  await shutOwn(); // MeguLit's own log may be the one that came
  L.way = []; const page = dTop > calmTop * 1.5 + .03, near = Math.min(calm * 1.5 + .004, Math.max(d * .5, .002)); // page: the log covers the scene; else it goes back inside the text box
  /* 'reader' MeguLit's line is back as it was | 'next' already turned to the line after it | '' still in the log */
  const where = async () => {
    await rest(); await desk('grab', 'after'); L.left = await differ('nolog', 'after'); if (L.left <= near && await differ('nolog', 'after', top) <= calmTop * 1.5 + .01) return 'reader';
    const n = await probe(); if (body(n) && n.text !== p.text && n.text !== q.text && !read.has(n.text) && !(p.text.length > 5 && n.text.includes(p.text)) /* the log page read as one line: still open */) { const s = await settle('', 2500); if (s.text !== p.text && !read.has(s.text)) { L.next = s.text.slice(0, 40); await rest(); await desk('grab', 'after'); return 'next'; } }
    return '';
  };
  const act = async (name, f) => { await desk('grab', 'turn'); log('log press', name, new Date().toISOString()); await f(); await sleep(1100); let w = await where(); if (name !== 'wheel') for (let k = 0; k < 4 && !w; k++) { await sleep(1800); w = await where(); } /* a slow fade, or a line that is typed again */ if (!w && name === 'right' && await differ('nolog', 'after', top) <= Math.max(calmTop * 1.5 + .01, dTop * .15)) w = 'own'; /* the scene is back, the text box is not as it was: another right click would only hide it */ L.way.push(name + (w ? ':' + w : '')); if (!w && name !== 'wheel') await shot('log-after-' + name, { box: g.client, frame: 'after' }); log('log', name, w || 'still open', L.left); return w; };
  let at_ = await where();
  let still = 0; for (let k = 0; k < 16 && !at_ && still < 3; k++) { at_ = await act('wheel', () => desk('wheel', -1)); if (!at_) { still = await differ('turn', 'after') < calm * 1.5 + .001 ? still + 1 : 0; if (still) log('log wheel without effect', still); } } // nothing left to turn: three in a row, a busy game drops a single one
  if (!at_) await shot('log-end', { box: g.client, frame: 'after' });
  for (let k = 0; k < 2 && !at_ && page && !MENU; k++) at_ = await act('right', () => at(g, .5, .35, 'right'));
  if (!at_ && page) for (const b of await edgeButtons(g)) { at_ = await act('edge', () => at(g, b[0], b[1])); if (at_) break; }
  if (!at_ && S.logClose) at_ = await act('button', () => at(g, ...S.logClose));
  await desk('grab', 'last'); // the log's last page: the line itself, in the log's colours
  for (let k = 0; k < 3 && !at_ && !page; k++) { // inside the text box a click ends it, on the same line; the next click would turn the page
    at_ = await act('click', async () => at(g, ...freePoint(g, p, o)));
    if (at_ || await differ('turn', 'after') <= calm * 1.5 + .0003) continue; // the sign to go on is all that may come up
    await sleep(2500); at_ = await where(); L.moved = await differ('last', 'after'); // out, and given time, and still nothing of MeguLit's: on the same line, or already on the one after it
    at_ = at_ || (L.moved > calm * 1.5 + .006 ? 'next' : 'own');
  }
  if (at_ === 'reader') { let s = await probe(); for (let k = 0; k < 6 && !(TRANSLATED(s.cn) && s.ruby >= p.ruby); k++) { await sleep(600); s = await probe(); } if (s.text === p.text) L.line = { ruby: [p.ruby, s.ruby], cn: [TRANSLATED(p.cn), TRANSLATED(s.cn)] }; }
  L.back = !!at_; L.where = at_; await shot('after-log', { box: g.client, frame: 'after' });
  // a click from the log's last page may have ended it and turned the page at once: then nothing is known about that line, only about the one after it
  L.reader = at_ === 'reader' ? true : at_ === 'own' ? false : null; const drawn = async () => { const s = await settle('', 2500); if (!s.rects.length) return false; await rest(); await desk('grab', 'with'); await readerVisible(false); await sleep(350); await desk('grab', 'without'); await readerVisible(true); await sleep(350); const on = median(await ink('with', s.rects, o)), bare = median(await ink('without', s.rects, o)); return on >= .03 && bare < on * .4; };
  if (at_ === 'own' || at_ === 'next') { // how closing is judged needs a line of MeguLit's: up to two lines on
    L.after = [await drawn()]; for (let k = 0; k < 2 && !L.after.includes(true); k++) { await at(g, ...freePoint(g, await probe(), o)); await sleep(2500); L.after.push(await drawn()); } await shot('after-log-next', { box: g.client });
  }
}
/* What is left of a game after MeguLit went: its processes and windows, and what Windows wrote down about a crash */
/* how busy the game and the machine are, over five seconds: a page too slow to answer, or one that never will */
function busy() { try { log('cpu', cp.execFileSync('powershell', ['-NoProfile', '-Command', "$a = @{}; Get-Process | ForEach-Object { $a[$_.Id] = $_.CPU }; Start-Sleep 5; Get-Process | Where-Object { $a.ContainsKey($_.Id) } | ForEach-Object { [pscustomobject]@{ n = $_.ProcessName; p = $_.Id; c = [math]::Round(($_.CPU - $a[$_.Id]) / 5 * 100) } } | Sort-Object c -Descending | Select-Object -First 8 | ForEach-Object { \"$($_.n)/$($_.p)=$($_.c)%\" }"], { encoding: 'utf8', timeout: 60000 }).trim().replace(/\s+/g, ' '), 'cores', require('node:os').cpus().length); } catch (e) { log('cpu', e.message); } }
function processes() { try { return cp.execFileSync('powershell', ['-NoProfile', '-Command', "Get-Process | Where-Object Path | ForEach-Object { \"$($_.Id)|$($_.Path)\" }"], { encoding: 'utf8' }).split(/\r?\n/).filter(x => inside(x.split('|')[1])).map(x => x.split('|')[0] + ' ' + path.basename(x)); } catch { return ['?']; } }
function crashes() { try { return cp.execFileSync('powershell', ['-NoProfile', '-Command', "Get-WinEvent -FilterHashtable @{LogName='Application';ProviderName='Application Error','Windows Error Reporting','Application Hang';StartTime=(Get-Date).AddMinutes(-3)} -ErrorAction SilentlyContinue | Select-Object -First 4 | ForEach-Object { ($_.TimeCreated.ToString('HH:mm:ss') + ' ' + $_.Message) -replace '\\s+',' ' }"], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).map(x => x.slice(0, 500)); } catch { return []; } }
/* Closed on the line on screen. "Came back" is judged by two pictures of that very line: the game's own after Alt+H, and the one with the original hidden */
async function leaveMeguLit(p) {
  const g = await game(), o = await origin(); if (!g) throw new Stop('game-exited', 'before closing MeguLit'); await front(g);
  await readerVisible(false); await sleep(350); await desk('grab', 'hidden'); await readerVisible(true); await desk('key', VK.h, 'alt'); await sleep(1500); await desk('grab', 'own'); await shot('before-close-alt-h', { box: g.client, frame: 'own' }); await desk('key', VK.h, 'alt'); await sleep(1500); await shot('before-close', { box: g.client });
  const X = R.exit = { altH: await desk('diff', 'own', 'hidden', ...g.client), noLine: !(await lineUp(p)), before: processes(), trace: [] }, t0 = Date.now(); await cdp('main', 'window.__TAURI_INTERNALS__.invoke("window_action",{action:"exit"})', 5000).catch(() => 0);
  let up = true, seen = ''; for (let t = 0; t < 40 && (up || t < 8); t++) { const w = await desk('wins'); up = w.some(w => /\\MeguLit\.exe$/i.test(w.path)); const s = JSON.stringify([up ? 'MeguLit' : '', w.filter(w => inside(w.path)).map(w => [w.title, w.cls, w.min])]); if (s !== seen) { X.trace.push([Date.now() - t0, s]); seen = s; } await sleep(500); }
  await sleep(1500); const h = await game(); X.megulitGone = !up; X.gameAlive = !!h; X.after = processes(); if (!h) { X.crash = crashes(); await shot('megulit-closed-no-game'); log('exit', X); return; }
  await desk('grab', 'left'); await shot('megulit-closed', { box: h.client, frame: 'left' }); /* where the line stands: a person or a sky that moves behind it says nothing */ const q = p.rects.filter(r => r[2] > 0 && r[3] > 0), l = Math.min(...q.map(r => r[0])), t = Math.min(...q.map(r => r[1])); let at_ = q.length ? [l + o[0], t + o[1], Math.max(...q.map(r => r[0] + r[2])) - l, Math.max(...q.map(r => r[1] + r[3])) - t].map(Math.round) : h.client; if (q.length && await desk('diff', 'own', 'hidden', ...at_) < .002) at_ = h.client; /* the line stood somewhere else: nothing to tell from there */ X.toOwn = await desk('diff', 'left', 'own', ...at_); X.toHidden = await desk('diff', 'left', 'hidden', ...at_);
  const letters = q.map(r => ['', ...r]); // how long the game itself leaves the box empty: the new line begins where the old one did
  for (let i = 0; i < 4; i++) { const on = i < 3 && await watch(h, letters, o, 0).catch(() => false); if (on) await sleep(150); if (S.advance && S.advance !== 'click') { await front(h); await desk('key', VK[S.advance]); } else await at(h, ...(S.at || [.5, .35])); await sleep(2200);
    if (on) try { const { times } = await desk('watched'), f = await pictures({ same: false, old: letters, fresh: letters.slice(0, 3) }, o, times); (R.ownGaps ||= []).push(turnOf.gap(f)); R.ownGap = median(R.ownGaps.filter(v => v !== null)) ?? null; log('own gap', R.ownGaps); } catch (e) { log('own gap', e.message); } await shot('megulit-closed-next', { box: h.client }); }
  for (const s of S.afterClose || []) await step(s); // the same clicks without MeguLit: whose fault it was that nothing happened
}
function judge() {
  const L = R.lines.filter(l => l.text), part = (f, k) => L.filter(f).length > L.length * k;
  if (!L.length) return why('no-text'); if (R.lines.length > L.length) why('lost-line', R.lines.length - L.length);
  if (part(l => l.on < .03, .3)) why('not-drawn'); else { const gone = L.filter(l => l.on < .005 && TRANSLATED(l.cn)); if (gone.length > 1) why('line-blank', gone.map(l => l.i).join(' ')); } if (part(l => l.on >= .03 && l.bare > l.on * .4, .3)) why('original-visible');
  if (part(l => !TRANSLATED(l.cn), .3)) why('no-translation', L.filter(l => !TRANSLATED(l.cn)).length + '/' + L.length);
  if (part(l => l.outside, 0)) why('outside'); if (part(l => l.stale.length, 0)) why('ghost', L.find(l => l.stale.length).stale[0]);
  if (R.off) { if (R.off.diff < .001 && R.off.showed) why('hotkey-dead'); else if (R.off.ink < .03 || R.off.ink < (R.off.on >= .03 ? R.off.on : median(L.map(l => l.on))) * .3) why('offset', R.off.ink); /* against the same line: one of dots has little ink */ if (!R.off.back) why('not-back-after-off'); }
  if (R.backlog && R.backlog.back === false) why('log-open', R.backlog.left); if (R.backlog && (R.backlog.after ? R.backlog.after[0] !== true : R.backlog.reader === false)) /* drawn on the line the log was opened from, before any click: it came back */ why('lost-after-log', R.backlog.after?.includes(true) ? 'back on a later line' : 'nor on the next lines');
  { const all = R.choices.flatMap(c => c.options || []), bare = all.filter(q => !TRANSLATED(q.cn) || /[一-龠々]/.test(q.t) && !q.ruby), press = all.filter(q => q.press > 2);
    if (bare.length) why('option-bare', bare.slice(0, 3).map(q => `${q.t.slice(0, 10)}: ${[TRANSLATED(q.cn) ? '' : 'no translation', /[一-龠々]/.test(q.t) && !q.ruby ? 'no reading' : ''].filter(Boolean).join(', ')}`).join('; ')); if (press.length) why('option-press', press.slice(0, 3).map(q => `${q.t.slice(0, 10)} ${q.press} px`).join('; ')); }
  if (R.over) why('text-overlap', R.over.map(o => `${o.where}: ${o.pairs[0][0]} / ${o.pairs[0][2]}`).join('; '));
  if (R.backlog?.over && R.backlog.over.drawn > .01 + R.backlog.over.moves * 1.5 && R.backlog.over.share >= .3) why('log-overlap', JSON.stringify(R.backlog.over));
  if (R.backlog?.line) { const b = R.backlog.line; if (b.ruby[0] && !b.ruby[1] || b.cn[0] && !b.cn[1]) why('log-line-bare', JSON.stringify(b)); }
  if (R.steady) { const s = R.steady; if (s.retyped.length) why('twitch-retyped', `${s.retyped.length} in ${s.lines} lines, ${s.retyped[0].gap} ms`); if (!s.sizes.length && s.across?.length) why('twitch-size', `${s.across.length}: ${s.across[0].from} > ${s.across[0].to} (readings of like lines)`); if (s.sizes.length) why('twitch-size', `${s.sizes.length}: ${s.sizes[0].c} ${s.sizes[0].from} > ${s.sizes[0].to}${s.sizes[0].reading ? ' (reading)' : ''}`); }
  if (R.turns) { const b = R.turns.filter(t => t.blinks?.length), all = R.turns.filter(t => turnOf.ours(t) > 50), e = all.filter(t => t.clock?.given), dim = all.filter(t => !t.clock?.given), by = [...new Set(R.turns.map(t => t.by))].join('+'); if (b.length) why('turn-blink', `${b.length}/${R.turns.filter(t => t.same).length} turns, ${Math.max(...b.flatMap(t => t.blinks.map(x => x.ms)))} ms, by ${by}`);
    if (dim.length) why('turn-unclear', `${dim.length} turns, ${Math.max(...dim.map(t => t.gap))} ms, no telling whose`);
    if (e.length) why('turn-empty', `${e.length}/${R.turns.filter(t => !t.same).length} turns, ${median(e.map(t => t.gap))} ms, of it ours ${median(e.map(t => turnOf.ours(t)))}, by ${by}`); }
  if (R.buttons?.some(b => b.kept)) why('button-dead', R.buttons.filter(b => b.kept).map(b => b.name).join(' '));
  if (R.word && !R.word.popup) why('word-dead'); if (R.word && !R.word.sameLine) why('word-click-advanced'); if (R.stuck) why('stuck'); if (R.lost && L.length < 4) why('walk-lost');
  if (R.choices.some(c => c.items.length && !c.taken)) why('choice-dead');
  if (R.choiceLog?.after) { const { before: b, after: a } = R.choiceLog; if (a.text !== b.text || a.items.length < b.items.length || b.cn && !a.cn) why('choice-after-log', `${a.text === b.text ? '' : 'line '}${a.items.length}/${b.items.length} options`); }
  if (R.exit && (!R.exit.megulitGone || !R.exit.gameAlive)) why('exit', JSON.stringify({ megulitGone: R.exit.megulitGone, gameAlive: R.exit.gameAlive, after: R.exit.after }));
  else if (R.exit?.noLine) unjudged('Alt+H and closing'); else if (R.exit && !R.reasons.some(r => r.code === 'original-visible' || r.code === 'log-open') && !(R.backlog && R.backlog.after && !R.backlog.after.includes(true))) { /* with the log still up, or MeguLit gone since the log (said above), neither picture shows what is asked */ if (R.exit.altH < .0008) why('not-back-alt-h', R.exit.altH); else if (R.exit.toOwn > R.exit.toHidden) why('not-restored', R.exit.toOwn + ' > ' + R.exit.toHidden); }
}
const EARLY = new Set(['dialog', 'hung', 'download', 'unpack', 'no-program', 'no-window', 'game-exited']);

const stages = []; // every start of the game: [which, when]
/* CLOUD_TURNS=coldsave: saved while the original is hidden, then the game by itself, no MeguLit, loads that save: are the line, the save page and the log the game's own whole text? Led by the presses of the first start */
async function coldSave(p, exe) {
  const T = tape, C = R.cold = {}; tape = null; say('save');
  for (let i = 0; i < 60 && (i < 5 || S.saveAt && !p.text.includes(S.saveAt) || isChoice(p) || !body(p) || [...p.text].length < 8) && left() > 4 * 60000; i++) { const was = p.text; if (isChoice(p)) await choice(p); else await advance(p); p = await nextLine(was, 3500); }
  p = await settle('', 2500); C.line = p.text; let g = await game(); await sleep(1500); await shot('cold-line', { box: g.client }); await readerVisible(false); await sleep(400); await shot('cold-line-bare', { box: g.client }); await readerVisible(true);
  for (const s of S.save) await step(s, 'page-save'); C.after = (await probe()).text; await shot('cold-saved', { box: g.client }); log('cold saved', C); save();
  say('close both'); cp.spawnSync('powershell', ['-NoProfile', '-Command', 'Get-Process -Id ' + g.pid + ' | ForEach-Object { $_.CloseMainWindow() }'], { windowsHide: true }); await sleep(3000); if (await game()) { await shot('cold-closing', { max: 1280 }); await desk('key', VK.enter); await sleep(4000); } C.closedItself = !(await game());
  cp.spawnSync('taskkill', ['/F', '/T', '/IM', 'MeguLit.exe'], { windowsHide: true }); const closed = await stopGame();
  C.running = cp.spawnSync('powershell', ['-NoProfile', '-Command', 'Get-Process | ForEach-Object { $_.ProcessName }'], { encoding: 'utf8', windowsHide: true }).stdout.split(/\r?\n/).filter(n => /^(megulit|galwindow|hookbridge)/i.test(n)); C.game = processes(); log('cold closed', closed, C.running, C.game); if (!closed || C.running.length || C.game.length) throw new Stop('cold-close', JSON.stringify([C.running, C.game]));
  say('without MeguLit'); begun = 'alone'; clock = Date.now(); arm(LIMIT); const [run, args] = S.locale !== false && x86(exe) ? localeHelper() : [exe, null]; cp.spawn(run, args ? [...args, exe] : [], { cwd: path.dirname(exe), stdio: 'ignore', detached: true }).on('error', e => log('alone', e.message)).unref();
  g = null; for (let t = 0; t < 40 && !g; t++) { await sleep(1500); await dialogs(); g = await game(); } if (!g) throw new Stop('no-window', 'without MeguLit');
  if (S.coldSteps) for (const s of S.coldSteps) await step(s); /* another way than the first start's */ const from = Date.now(); for (const e of S.coldSteps ? [] : T) { await sleep(e.t - T.from - (Date.now() - from)); if (e.a[2] === 'alt') continue; await dialogs(); g = await game(); if (!g) continue; const a = [...e.a]; if (/click|move/.test(a[0]) && e.client) { a[1] = Math.round(g.client[0] + (a[1] - e.client[0]) * g.client[2] / e.client[2]); a[2] = Math.round(g.client[1] + (a[2] - e.client[1]) * g.client[3] / e.client[3]); } await front(g); await desk(...a); }
  await sleep(3000); g = await game(); if (!g) throw new Stop('game-exited', 'without MeguLit'); await shot('cold-before-load', { box: g.client });
  const look = async n => { const h = await game(); if (h) await shot(n, { box: h.client }); };
  for (const s of S.coldLoad || S.load) await step(s.replace('!', ''), 'page-load'); await sleep(3000); await look('cold-loaded'); await sleep(3000); await look('cold-loaded');
  for (let i = 0; i < 2; i++) { g = await game(); if (S.advance && S.advance !== 'click') { await front(g); await desk('key', VK[S.advance]); } else await at(g, ...(S.at || [.5, .35])); await sleep(4000); await look('cold-next'); }
  for (let i = 0; i < 4; i++) { await desk('wheel', 1); await sleep(400); } await sleep(2000); await look('cold-log');
  if (S.list) { await at(await game(), .5, .35, 'right'); await sleep(2000); await look('cold-log-left'); for (const s of S.list) await step(s, 'cold-list'); }
}
/* CLOUD_TURNS=presses: does every press do what it does in the game: one line on for one press, none for a press on MeguLit's letters, the game's own menu for the right button, and an option taken wherever it is pressed */
async function presses(p) {
  const K = R.presses = { seen: [], picks: [] };
  if (S.loadFirst) for (const s of S.save) await step(s, 'page-save');
  if (!S.pressPart) {
    for (let i = 0; i < 5; i++) { if (isChoice(p)) { await choice(p); p = await probe(); continue; } const was = p.text, seen = [], t0 = Date.now(); await advance(p); while (Date.now() - t0 < 5000) { p = await probe(); if (p.text && p.text !== (seen.length ? seen[seen.length - 1][1] : was)) seen.push([Date.now() - t0, p.text]); await sleep(120); } K.seen.push([was, seen]); log('one press', was, seen); await shot('press-line'); }
    p = await settle('', 2500); const was = p.text; await clickWord(p); await sleep(2500); p = await probe(); K.word = [was, p.text, R.word]; log('word press', K.word); await shot('word-after');
    let g = await game(); await at(g, .5, .35, 'right'); await sleep(2500); await shot('right-press', { max: 1280 }); await at(await game(), .5, .35, 'right'); await sleep(2500); await shot('right-again', { max: 1280 }); K.alive = !!(await game()); save(); return;
  }
  for (const [n, part] of S.pressPart.entries()) {
    if (n) { for (const s of S.load) await step(s, 'page-load'); await sleep(2000); p = await probe(); }
    for (let i = 0; i < 80 && !isChoice(p) && left() > 2 * 60000; i++) { const was = p.text; await advance(p); p = await nextLine(was, 3500); }
    if (!isChoice(p)) { K.picks.push([part, 'no options came']); log('pick', part, 'no options came'); continue; }
    pressTurn = n; await choice(p); p = await probe(); const at_ = p.text; if (!isChoice(p)) { await advance(p); p = await nextLine(at_, 3500); } K.picks.push([part, R.choices[R.choices.length - 1]?.taken, at_, p.text]); log('pick', ...K.picks[K.picks.length - 1]); await shot('pick-after'); save();
  }
}
function finish() {
  ruled();
  try { const H = fs.readFileSync(path.join(OUT, 'hang', 'hang.txt'), 'utf8').split(/\r?\n/).filter(Boolean).map(l => [Date.parse(l.split(' ')[0]), l.split(' ').slice(3).join(' ')]); for (const [t, d] of H) { const s = stages.filter(s => s[1] < t).pop(); if (s) (s[2] ||= []).push(d); } } catch { } R.hangs = Object.fromEntries(stages.map(s => [s[0], s[2] || []])); for (const s of stages) if (s[2]) why('hang', s[0]); // each start, and the dumps of one that stopped answering for 20 seconds
  if (R.firsts) { R.starts = starts(R.firsts); if (R.firsts.restart?.length && !judgeable(R.firsts.restart).length) unjudged('restart'); else if (R.firsts.restart?.length && R.starts.restart !== 1) why('not-learned', `after a restart from line ${R.starts.restart || 'none'}`); if (R.starts.reopen === null) unjudged('begun again'); else if (R.firsts.reopen?.length && R.starts.reopen !== 1) why('not-learned', `begun again from line ${R.starts.reopen || 'none'}`); if (R.firsts.load?.length && !judgeable(R.firsts.load).length) unjudged('load'); else if (R.firsts.load?.length && R.starts.load !== 1) why('not-learned', `after loading from line ${R.starts.load || 'none'}`); if (R.firsts.rejoin?.length && R.starts.rejoin !== 1) why('not-learned', `joined again from line ${R.starts.rejoin || 'none'}`); }
  if (R.firsts?.cold?.length) { if (!judgeable(R.firsts.cold).length) unjudged('load after the restart'); else if (R.starts.cold !== 1) why('not-learned', `loaded after a restart from line ${R.starts.cold || 'none'}`); }
  for (const f of R.rules?.findings || []) why('rule:' + f.rule, `${f.mechanism}, ${f.step}, ${f.at}, ${f.detail || ''}`);
  if (R.lines.length) judge();
  const down = clicks().filter(c => c.isolated).map(c => [Date.parse(c.at), c.x, c.y]); R.kept = free.filter(f => down.some(d => Math.abs(d[0] - f[0]) < 1500 && Math.abs(d[1] - f[1]) < 3 && Math.abs(d[2] - f[2]) < 3)).map(f => f.slice(1));
  R.verdict = !R.reasons.length ? 'pass' : R.reasons.every(r => r.code === 'log-open') ? 'unjudged' : R.lines.some(l => l.text) ? 'partial' : R.early ? 'not-run' : 'fail'; R.seconds = Math.round((Date.now() - started) / 1000); save();
  for (const [from, to] of [['logs', 'logs'], ['data/config', 'config'], ['data/text-paths', 'text-paths']]) try { copy(path.join(APP, from), path.join(OUT, to), 3e7); } catch (e) { log('copy', from, e.message); }
  try { for (const { f } of walk(path.join(APP, 'cache', 'runtime-dump'))) if (/\.log$/i.test(f)) copy(f, path.join(OUT, 'runtime-dump', path.basename(path.dirname(f)), path.basename(f)), 5e6); } catch (e) { log('copy', 'runtime-dump', e.message); } // its notes, never what it took from the game
  console.log(id, 'verdict', R.verdict, R.reasons.map(r => r.code).join(' ')); logFile.end(() => process.exit(0));
}
(async () => {
  let exe; deskStart(); await desk('minimize');
  try {
    say('download'); const file = fetchSample(); if (process.env.CLOUD_TURNS === 'fetch') return finish(); // only to be kept for later runs
    say('unpack'); runtimes(); let setup = file; if (S.wizard === true) { setup = path.join(GAMES, 'setup.exe'); fs.mkdirSync(GAMES, { recursive: true }); fs.renameSync(file, setup); } else { exe = unpack(file); fs.rmSync(file, { force: true }); }
    if (S.wizard) { say('setup'); exe = await wizard(setup); } softwareDrawing(exe);
    if (process.env.CLOUD_TURNS === 'script') { require('./script.cjs')(path.dirname(exe), OUT, log); return finish(); }
    clock = Date.now(); arm(LIMIT);
    const many = /^opens-(\d+)(-bare)?$/.exec(process.env.CLOUD_TURNS || ''); if (many) arm(50 * 60000);
    if (many?.[2]) { const [run, args] = S.locale !== false && x86(exe) ? localeHelper() : [exe, null]; await opens(exe, +many[1], async () => { cp.spawn(run, args ? [...args, exe] : [], { cwd: path.dirname(exe), stdio: 'ignore', detached: true }).on('error', e => log('open', e.message)).unref(); }); return finish(); }
    say('megulit'); if (!startTask(['up', APP])) throw new Stop('megulit-start', 'no debugging port'); await sleep(5000);
    const title = path.basename(path.dirname(exe)); const saved = await call('save_game', { title, executable: exe, titleAuto: true }); await sleep(4000);
    R.gameId = saved.id; const home = JSON.parse(String(await svc('home', {}))); const rec = home.games?.find(g => g.id === saved.id); R.found = rec && { engine: rec.engine, title: rec.title }; log('library', rec || 'not listed'); await shot('library', { max: 1280 });
    await call('launch_display_save', { id: saved.id, display: 'embed' }).catch(e => log('display', e.detail));
    // The machine's code page is Western: a 32-bit game starts through the Japanese locale helper, the switch a player has in the library
    if (S.locale !== false && x86(exe)) await call('game_locale_mode', { id: saved.id, japanese: true });
    if (/^black-(fixed|join)$/.test(process.env.CLOUD_TURNS || '')) { await blackFixed(exe, saved.id, process.env.CLOUD_TURNS === 'black-join'); return finish(); }
    if (many) { await opens(exe, +many[1], async () => { await call('launch_prepare', { id: saved.id, mode: 'learn' }); await call('launch', { id: saved.id, mode: 'learn' }); }); return finish(); }
    const watch = cp.spawn(path.join(__dirname, 'guest', 'hang.exe'), [path.join(OUT, 'hang'), ...roots], { stdio: 'ignore', windowsHide: true }); watch.on('error', e => log('hang', e.message)); watch.unref(); // a game that stops answering leaves a dump
    const begin = async () => {
      if (process.env.CLOUD_TURNS === 'looks') await looksBegin(); // some games open on the first line
      stages.push([begun, Date.now()]); say('launch'); await call('launch_prepare', { id: saved.id, mode: 'learn' }); 
      R.launch = await call('launch', { id: saved.id, mode: 'learn' }).catch(async e => { // a slow start: MeguLit gave up, the game goes on. A player would press the button again once it is there
        if (!/GAME_WINDOW_NOT_READY/.test(e.detail)) throw e; let g; for (let t = 0; t < 40 && !g; t++) { await sleep(1500); await dialogs(); g = await game(); } R.slowStart = !!g; log('slow start', !!g); if (!g) throw e;
        await sleep(5000); return call('launch', { id: saved.id, mode: 'learn' }); });
      let g = null; for (let t = 0; t < 40 && !g; t++) { await sleep(1500); await dialogs(); g = await game(); } await shot('window', { max: 1280 });
      if (g) { await sleep(3000); const over = await covering(await game() || g); if (over) { (R.covered ||= []).push({ when: begun + ' window', by: over, shot: await shot('covered', { max: 1280 }) }); log('game window behind', over); } } // before anything was pressed: where the player finds the game
      if (!g) throw new Stop(alive() ? 'no-window' : 'game-exited', JSON.stringify((await desk('wins')).filter(w => w.client[2] > 60).map(w => [w.title, w.cls, w.client]))); R.window = g.client; save(); if (/^(alone|coldsave)$/.test(process.env.CLOUD_TURNS || '')) { tape = []; tape.from = Date.now(); }
      say('to the dialogue'); await sleep(3000); const p = await reachText(); R.steps.text = Math.round((Date.now() - started) / 1000); save(); return p;
    };
    // some games end by themselves the first time they start on a new machine, with or without MeguLit: judged by the second start, both are in the result
    let p = await begin().catch(async e => {
      if (!(e instanceof Stop) || !['no-window', 'game-exited', 'megulit-launch'].includes(e.code) || alive() || left() < 8 * 60000) throw e;
      R.firstStart = { code: e.code, detail: String(e.detail || '').slice(0, 300), crash: crashes() }; log('first start', R.firstStart); await shot('first-start', { max: 1280 }); await sleep(8000); return begin();
    });
    if (process.env.CLOUD_TURNS === 'looks') { say('looks'); let was = p.text; for (let i = 0; i < 7; i++) { await sleep(3500); if (isChoice(p)) { await choice(p); p = await probe(); } was = p.text; await advance(p); p = await nextLine(was, 5000); } await sleep(3500); LOOKS.on = false; return finish(); }
    if (process.env.CLOUD_TURNS === 'survey') { say('survey'); await advance(p); await sleep(3000); for (const s of S.survey || []) await step(s); return finish(); }
    if (process.env.CLOUD_TURNS === 'black-states') { say('states'); await blackStates(); return finish(); }
    if (process.env.CLOUD_TURNS === 'black') { say('black'); await blackFrames(p, exe); return finish(); }
    if (process.env.CLOUD_TURNS === 'presses') { say('presses'); await presses(p); return finish(); }
    if (process.env.CLOUD_TURNS === 'coldsave') { await coldSave(p, exe); return finish(); }
    if (process.env.CLOUD_TURNS === 'alone') { say('both'); await sideBySide(p, exe); return finish(); }
    if (S.loadFirst && S.load) try { say('load'); const b = begun; await loadAgain(p); begun = b; p = await probe(); } catch (e) { log('load', e.code || e.message); unjudged('load'); p = await probe(); } // options or a fight come soon: saved on the first lines
    say('lines'); let prev = '', back = 0, idle = 0; const met = new Map();
    const round = () => { if (p.text === prev) return false; const n = (met.get(p.text) || 0) + 1; met.set(p.text, n); return p.text && n > 2 && met.size < 5; }; // the same few sentences again and again: a settings screen's sample text, not the story
    const leaveSettings = async () => { why('settings-screen', p.text.slice(0, 30)); if (back++ > 1) throw new Stop('settings-stuck'); await shot('settings'); R.lines.length = 0; met.clear(); const g = await game(); if (MENU) { await front(g); await desk('key', VK.esc); } else await at(g, .5, .5, 'right'); await sleep(2500); p = await reachText(); prev = ''; };
    for (let i = 0; i < 8 && left() > 4 * 60000; i++) {
      if (isChoice(p)) await choice(p); if (WALK) p = await nextLine(prev, 5000); if (R.lost) break; if (WALK && isChoice(p)) await choice(p); if (WALK && !body(await probe()) && idle++ < 10) { i--; continue; } /* options, or the walk goes on: no line that was lost */ p = await inspect(i, prev); save();
      if (i >= 2 && !R.off && p.text && !/dialog-hidden/.test(p.cls)) await learningOff(p); /* a title card has no line to give back */ if (i >= 3 && !R.word && p.text) { await clickWord(p); p = await probe(); }
      if (!WALK && round()) { await leaveSettings(); i = -1; continue; }
      prev = p.text; await advance(p); await sleep(900);
    }
    if (process.env.CLOUD_TURNS) { say('turns ' + process.env.CLOUD_TURNS); await compareTurns(await settle(prev, 3500), process.env.CLOUD_TURNS === 'off'); return finish(); }
    if (!process.env.CLOUD_TURNS) { await settle(prev, 3500); await sleep(1500); const T = [await still('megulit'), await still('megulit', 1)], n = T.flatMap(t => t.at || []).length; if (n > 1) why('game-black', `${n} times in 12 seconds`); else if (T.every(t => !t.at || t.tooDark)) unjudged('black pictures'); }
    say('steady'); p = await steady(await settle(prev, 3500)); prev = p.text; if (!isChoice(p)) await advance(p);
    say('pages'); let stuck = 0, turning = 0;
    for (let i = 0; i < (S.pages || 40) && left() > 2.5 * 60000; i++) {
      p = await nextLine(prev, 3500); if (R.lost) break; read.add(p.text); if (isChoice(p)) { await choice(p); if (R.choices.length >= 3) break; prev = ''; stuck = 0; continue; }
      if (p.text === prev || !p.text) { missed++; if (++stuck === 2) { const g = await game(); if (g) { await front(g); if (S.whenStuck) for (const s of S.whenStuck) await step(s); else await desk('key', VK.enter); } } if (stuck === 3) { // maybe options MeguLit did not see as options: the player's way, point at one and click
        await shot('stuck'); scans = 0; tried.length = 0; const g = await game(), was = p.text; if (g && S.options) { const q = await probe(); log('options', q.cls, q.cn, q.extras.map(e => [e.c, e.t])); if (!optionsOf(q).length) why('choice-unread'); await shot('options', { box: g.client }); await at(g, ...S.options); p = await settle(was, 4000); R.choices.push({ items: [], unread: true, taken: p.text !== was }); stuck = 0; prev = ''; delete S.options; continue; } if (g && await pressButton(g)) { p = await settle(was, 4000); const taken = !!p.text && p.text !== was; const options = asOptions(lit); R.choices.push({ items: [], unread: options, taken, lit }); await shot('stuck-clicked', { box: g.client }); if (taken) { if (options) why('choice-unread'); stuck = 0; prev = ''; continue; } }
      } if (stuck > 5) { R.stuck = true; break; } } else stuck = missed = 0;
      if (S.buttons?.length && rows(p) >= 3) { await pressOwn(p); p = await probe(); }
      if (i % 10 === 5) p = await inspect(100 + i, prev); prev = p.text; let went = true; const few = (R.turns?.length || 0) < 8 && turning++ < 14; // a film or a menu took the turns meant for this
      if (few) { if (turning === 1) await cdp('/reader/', watcher(), 5000).catch(() => 0); p = await turn(p, async () => (went = await advance(p)) ? nextLine(prev, 3500) : p); } else went = await advance(p); if (!went) throw new Stop('game-exited', 'while turning pages'); await sleep(500);
    }
    p = await settle('', 2500); for (let i = 0; i < 4 && [...p.text].filter(c => /[ぁ-んァ-ヶ一-龠]/.test(c)).length < 8 && !isChoice(p); i++) { const was = p.text; await advance(p); p = await nextLine(was, 3500); } // 「……」 is too little to see come and go
    if (R.stuck && body(p) && p.text !== prev) R.stuck = false; /* a film, over by now */ say('log'); const up = await lineUp(p); if (!up && R.stuck) { R.stuck = false; log('stuck without a line: a title or a film'); } if (!WALK) { if (up) await backlog(p); else unjudged('log'); } /* RPG Maker has none */ p = await probe(); if (S.loadMap || S.load && !S.loadFirst) try { say('load'); await loadAgain(p); p = await probe(); } catch (e) { log('load', e.code || e.message); unjudged('load'); p = await probe(); } if (S.again) try { say('begin again'); begun = 'reopen'; oldLine = (await probe()).text; for (const s of S.again) await step(s); p = await reachText(); } catch (e) { log('begin again', e.code || e.message); unjudged('begin again'); p = await probe(); } if (S.pressPart) try { for (let i = 0; i < 60 && pressTurn < S.pressPart.length && left() > 5 * 60000; i++) { const was = p.text; if (isChoice(p)) await choice(p); else await advance(p); p = await settle(was, 2500); } } catch (e) { log('press again', e.message); } say('close MeguLit'); await leaveMeguLit(p);
    if (S.rejoin) { // MeguLit alone comes back to the game it left
      say('rejoin'); begun = 'rejoin'; clock = Date.now(); arm(LIMIT); if (startTask(['up', APP])) { await sleep(6000); try { await begin(); } catch (e) { why('rejoin-unread', `${e.code || ''} ${e.detail || e.message}`); } }
      cp.spawnSync('taskkill', ['/F', '/T', '/IM', 'MeguLit.exe'], { windowsHide: true }); await sleep(2000); }
    await again(exe, begin); try { if (R.firsts?.restart?.length) await loadCold(); } catch (e) { log('load after the restart', e.code || e.message); unjudged('load after the restart'); }
    if (S.survey && left() > 60000) { say('survey'); try { for (const s of S.survey) await step(s); } catch (e) { log('survey', e.message); } } // pictures of the pages a sample's save and title steps are written from
  } catch (e) { if (!(e instanceof Stop)) log(e.stack); why(e.code && e instanceof Stop ? e.code : 'harness', e.detail || e.message); await shot('stopped').catch(() => 0); R.early = EARLY.has(e.code) || /^megulit/.test(e.code) || !(e instanceof Stop);
    if (exe && ['no-window', 'game-exited', 'megulit-launch'].includes(e.code) && !R.lines.length) await alone(exe).catch(x => log('alone', x.message)); }
  finish();
})();
