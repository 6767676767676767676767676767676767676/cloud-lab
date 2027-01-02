// SPDX-License-Identifier: GPL-3.0-or-later
/* This branch only: what every thread of MeguLit's browser did while a line came, and how much of it was processor time. stop(file) keeps it gzipped */
'use strict';
const fs = require('fs'), zlib = require('zlib'), os = require('os'), PORT = 9341;
const CATEGORIES = ['toplevel', 'cc', 'viz', 'gpu', 'blink', 'benchmark', 'devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'disabled-by-default-cpu_profiler.none', 'latencyInfo'];
async function start(logs) {
  const flag = require('path').join(logs, 'svc-on'); fs.writeFileSync(flag, ''); await new Promise(r => setTimeout(r, 120));
  const url = (await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl, ws = new WebSocket(url); let id = 0; const waits = new Map(), events = []; let complete; const done = new Promise(r => complete = r);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { waits.get(m.id)?.(m); return; } if (m.method === 'Tracing.dataCollected') events.push(...m.params.value); if (m.method === 'Tracing.tracingComplete') complete(); };
  const ask = (method, params = {}) => new Promise((r, j) => { const n = ++id; waits.set(n, m => m.error ? j(Error(m.error.message)) : r(m.result)); ws.send(JSON.stringify({ id: n, method, params })); });
  await ask('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: CATEGORIES } });
  const cpu = () => os.cpus().map(c => c.times), at = cpu(), t = Date.now();
  return async file => { const end = cpu(), T = Date.now(); fs.rmSync(flag, { force: true }); await ask('Tracing.end'); await Promise.race([done, new Promise(r => setTimeout(r, 20000))]); ws.close();
    const load = end.map((c, i) => { const d = k => c[k] - at[i][k], all = d('user') + d('sys') + d('idle') + d('irq'); return Math.round(100 * (1 - d('idle') / all)); });
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ from: t, to: T, cores: os.cpus().map(c => c.model), load, traceEvents: events }))); return { events: events.length, load }; };
}
module.exports = { start };
