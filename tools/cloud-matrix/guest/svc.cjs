// SPDX-License-Identifier: GPL-3.0-or-later
/* This branch only, loaded first by MeguLit's service on the cloud machine: when each request came in and each answer went out, when the service stood
   still, and while a trace is taken (the file svc-on is there) what it was doing. Only actions and message types are written, never their contents */
'use strict';
const fs = require('fs'), path = require('path'), inspector = require('inspector');
module.exports = logs => {
  const flag = path.join(logs, 'svc-on'), session = new inspector.Session(); session.connect(); let on = false, out = [], n = 0, last = Date.now(), asked = 0; const t = () => performance.timeOrigin + performance.now();
  const say = (...a) => { if (on) out.push([+t().toFixed(1), ...a]); }, name = l => { const id = /^\{"id":(\d+)/.exec(l)?.[1], k = [...l.slice(0, 400).matchAll(/"(?:action|type|event|command)":"([\w:|-]+)"/g)].map(m => m[1]).slice(0, 3).join('/'); return [id || '', k, l.length]; };
  process.stdin.on('data', b => { if (on) for (const l of String(b).split('\n')) if (l) say('in', ...name(l)); });
  const write = process.stdout.write.bind(process.stdout); process.stdout.write = (s, ...r) => { if (on) say('out', ...name(String(s))); return write(s, ...r); };
  setInterval(() => { const now = Date.now(); if (now - last > 14) say('stood', now - last); last = now;
    if (now - asked < 40) return; asked = now; const want = fs.existsSync(flag);
    if (want && !on) { on = true; out = []; session.post('Profiler.enable'); session.post('Profiler.setSamplingInterval', { interval: 500 }); session.post('Profiler.start'); say('start', process.hrtime.bigint().toString()); }
    else if (!want && on) { say('end', process.hrtime.bigint().toString()); on = false; const k = ++n, rows = out; session.post('Profiler.stop', (e, r) => { fs.writeFileSync(path.join(logs, 'svc-' + k + '.json'), JSON.stringify({ rows, profile: r?.profile })); }); }
  }, 4).unref();
};
