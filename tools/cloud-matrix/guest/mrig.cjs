// SPDX-License-Identifier: GPL-3.0-or-later
// Drives a MeguLit test copy from inside a test machine (local VM or hosted runner).
//   node mrig.cjs up <appDir>                start the test copy (side by side, offline, muted, CDP on 9341)
//   node mrig.cjs down <appDir>              stop it
//   node mrig.cjs addgame <appDir> <id> <exe> <engine> <title>   register a game in the copy's library
//   node mrig.cjs svc <action> '<json>'      call a MeguLit service action
//   node mrig.cjs js <pageMatch> '<expr>'    evaluate in a page (main | reader | url part)
//   node mrig.cjs pages                      list CDP pages
const fs = require('fs'), path = require('path'), cp = require('child_process');
const PORT = 9341;
const [cmd, ...a] = process.argv.slice(2);
async function pages() { return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()); }
async function cdp(match, expr, ms = 60000) {
  const list = await pages();
  const t = list.find(x => x.type === 'page' && (match === 'main' ? /^https?:\/\/tauri\.localhost\/(index\.html)?(\?.*)?(#.*)?$/.test(x.url) : x.url.includes(match)));
  if (!t) return 'NO PAGE ' + list.map(x => x.url).join(' | ');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  return await new Promise(r => {
    const to = setTimeout(() => { r('TIMEOUT'); ws.close(); }, ms);
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) { clearTimeout(to); const v = m.result?.result; r(v?.value !== undefined ? v.value : JSON.stringify(m.result || m.error)); ws.close(); } };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
  });
}
const svc = (action, p) => cdp('main', `(async()=>{try{return JSON.stringify(await window.__TAURI_INTERNALS__.invoke("service",{request:${JSON.stringify({ action, ...p })}}))}catch(e){return "ERR "+String(e?.message||e)}})()`, 180000);
module.exports = { cdp, svc, pages };
if (require.main === module) (async () => {
  if (cmd === 'up') {
    const app = path.resolve(a[0]); const sb = app + '-sandbox';
    const st = fs.statSync(path.join(app, 'MeguLit.exe'));
    fs.writeFileSync(path.join(app, 'data', 'hot-update.json'), JSON.stringify({ version: 'vm-test', from: '', exe: `${st.size}-${Math.floor(st.mtimeMs)}`, files: 0, at: new Date().toISOString() }));
    for (const d of ['WebView', 'Roaming', 'Local', 'Temp']) fs.mkdirSync(path.join(sb, d), { recursive: true });
    const env = { ...process.env, MEGULIT_ROOT: app, MEGULIT_SIDE_BY_SIDE: '1', MEGULIT_TEST_BUILD: 'vm-test', MEGULIT_RELAY_BASE: 'off', MEGULIT_OFFLINE: '1', MEGULIT_WEBVIEW_ARGS: `--mute-audio --remote-debugging-port=${PORT}`, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--mute-audio --remote-debugging-port=${PORT} --autoplay-policy=no-user-gesture-required`, WEBVIEW2_USER_DATA_FOLDER: path.join(sb, 'WebView'), APPDATA: path.join(sb, 'Roaming'), LOCALAPPDATA: path.join(sb, 'Local'), TEMP: path.join(sb, 'Temp'), TMP: path.join(sb, 'Temp') };
    const p = cp.spawn(path.join(app, 'MeguLit.exe'), ['--side-by-side', '--test-build=vm-test'], { cwd: app, env, detached: true, stdio: 'ignore' }); p.unref();
    fs.writeFileSync(path.join(sb, 'app.pid'), String(p.pid));
    for (let i = 0; i < 90; i++) { await new Promise(r => setTimeout(r, 1000)); try { const l = await pages(); if (l.length) { console.log('up', p.pid, i + 's', l.map(x => x.url).join(' | ')); return; } } catch { } }
    console.log('not up'); process.exitCode = 1;
  } else if (cmd === 'down') {
    try { cp.execSync(`taskkill /PID ${fs.readFileSync(path.join(path.resolve(a[0]) + '-sandbox', 'app.pid'), 'utf8').trim()} /T /F`, { stdio: 'ignore' }); } catch { }
    console.log('down');
  } else if (cmd === 'addgame') {
    const [app, id, exe, engine, title] = a; const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(app, 'data', 'megulit.sqlite'));
    const cols = db.prepare('pragma table_info(games)').all().map(c => c.name);
    const st = fs.statSync(exe);
    const original = { library: { source: 'folder', dir: path.dirname(exe).replace(/\\/g, '/'), exe, engine, title, names: [title], variants: [], localeJapanese: false, patchIssue: '' }, titleSource: 'folder' };
    const row = { id, legacy_id: null, title, executable: exe, cover: '', source: 'folder', status: 'active', last_launched_at: null, original: JSON.stringify(original), removed_at: null, hidden_at: null };
    const keys = cols.filter(c => c in row);
    db.prepare(`insert or replace into games (${keys.join(',')}) values (${keys.map(() => '?').join(',')})`).run(...keys.map(k => row[k]));
    console.log('added', id, exe, st.size);
  } else if (cmd === 'launch') {
    // launch <gameId> [mode]: what the library's start button does (prepare, then launch)
    const p = { id: a[0], mode: a[1] || 'learn' };
    console.log('prepare', String(await svc('launch_prepare', p)).slice(0, 300));
    console.log('launch', String(await svc('launch', p)).slice(0, 600));
  } else if (cmd === 'svc') console.log(String(await svc(a[0], a[1] ? JSON.parse(a[1].startsWith('@') ? fs.readFileSync(a[1].slice(1), 'utf8') : a[1].replace(/'/g, '"')) : {})).slice(0, Number(a[2] || 3000)));
  else if (cmd === 'js') console.log(String(await cdp(a[0], a[1].startsWith('@') ? fs.readFileSync(a[1].slice(1), 'utf8') : a[1])).slice(0, Number(a[2] || 5000)));
  else if (cmd === 'pages') console.log((await pages()).map(x => x.type + ' ' + x.url).join('\n'));
  else console.log('usage: see header');
})().catch(e => { console.error(e.message); process.exitCode = 1; });
