// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/* Reading invariants: what has to be true of every game, whatever its engine, read off the logs MeguLit writes anyway
   (hook-events.log, engine-draw.log, reader-host.log, reader-startup.log, reader-pointer.log). Pure and diagnostic only: nothing here touches a game, a
   mode, a file or the network. tools/reading-rules.cjs runs it over folders of logs, the cloud samples run it after each step.

   rule          what must hold                                                                     mechanism named in a finding
   blank         a line the engine left undrawn is on the reader's page within LIMITS.blankMs        scene | away | no-source | unseen
   original      a game met before hides its first line: the game does not draw it itself            late-hide
   forgotten     what was learned about a game is still there at its next start                      dropped
   joined        the reader's line is the engine's line, not that and the one before                 stream
   missing       the reader's line has every letter of the engine's                                  stream
   outside       the reader's line is text the engine set in its message window                      stream | no-line
   doubled       one line stands once in the reader's text                                           stream
   fallback      a line whose place the engine tells does not stay where the reader guessed          guessed | position
   Each finding: {rule, mechanism, engine, at, ms, line, chars, after, detail}; `after` is the step it follows (start | restart | reload).
   `text` is only there when asked for: it is the game's script and never belongs in a public place.

   A rule that had nothing to look at is not a rule that passed: `checked` counts what each one saw. */

/* Where the numbers come from: docs/reading-rules.md */
const LIMITS = Object.freeze({
  blankMs: 2000,
  settleMs: 700,
  topPx: 12,
  topGlyphs: .6,
  sizeShare: .1,
  anchorPx: 1,
  extraChars: 4,
  extraShare: .25,
  clearedMs: 1500,
  burstMs: 1000,
  lagMs: 5000,
  againMs: 3000,
  missingChars: 2,
  outsideMs: 2000,
  outsideChars: 4,
  outsideLines: 3,
});
const LOGS = Object.freeze(['hook-events', 'engine-draw', 'reader-host', 'reader-startup', 'reader-pointer']);
const RULES = Object.freeze(['blank', 'original', 'forgotten', 'joined', 'missing', 'outside', 'doubled', 'fallback']);

const JAPANESE = /[\u3041-\u30fa\u3400-\u9fff]/g;
const japanese = s => (String(s || '').match(JAPANESE) || []).length;
/* the same letters whatever the font made of them: widths, spaces, line breaks, dots and dashes do not count */
const bare = s => String(s || '').normalize('NFKC').replace(/[\x00-\x1f\s\u3000.…‥・·\-―─—ー~〜～|「」『』()【】〈〉《》[\]"'“”]/g, '');

/* one line of a log -> an event, or null */
function parse(log, raw) {
  if (log === 'reader-host' || log === 'reader-pointer') {
    if (raw[0] !== '{') return null;
    let v; try { v = JSON.parse(raw); } catch { return null; }
    const at = Date.parse(v.at || ''); if (!Number.isFinite(at)) return null;
    /* pages measure in CSS pixels, the engines in the window's own */
    if (v.dpr > 0) return { at, kind: 'scale', by: +v.dpr };
    switch (v.type) {
      case 'dialogScene': return v.visible === true && /^(page put back|text window back)/.test(v.reason) ? { at, kind: 'back' } : null;
      case 'gameBound': return { at, kind: 'game', key: v.pid + ':' + v.started };
      case 'dialogVisibility': return { at, kind: 'visible', on: v.visible === true, why: String(v.reason || '') };
      case 'layoutDiagnostic':
        if (!v.kind && typeof v.text === 'string') return { at, kind: 'drawn', text: v.text, clientY: +v.clientY, top: +v.firstGlyphTop, guessed: +v.textTop > 0, size: +v.fontSize || 0, laid: +v.firstGlyphLeft >= 0 };
        if (v.kind === 'cardinalPair' && v.observed === true) return { at, kind: 'seen' };
    }
    return null;
  }
  const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s+(.*)$/.exec(raw); if (!m) return null;
  const at = Date.parse(m[1]), s = m[2]; if (!Number.isFinite(at)) return null; let x;
  if (log === 'engine-draw') {
    if (!(x = /^ToMe_CHARS engine=(\S+) line=(-?\d+) hidden=([01]) sw=(\d+) sh=(\d+).*? n=(\d+) rects=(\S*)(.*?) text=(.*)$/.exec(s))) return null;
    if (/\brole=/.test(x[8])) return null; // a name, a button: not the message
    const rects = x[7] ? x[7].split(';').map(r => r.split(',').map(Number)) : [];
    return { at, kind: 'engine', engine: x[1], line: +x[2], hidden: x[3] === '1', canvas: [+x[4], +x[5]], n: +x[6], rects, color: /\bcolor=([0-9a-f]{6})/i.exec(x[8])?.[1] || '', text: x[9] };
  }
  if (log === 'reader-startup') return /^(document-created|standby)/.test(s) ? { at, kind: 'page', idle: s.startsWith('standby') } : null;
  if (log !== 'hook-events') return null;
  if ((x = /^source chars=(\d+)/.exec(s))) return { at, kind: 'source', chars: +x[1] };
  if ((x = /^placement line without a source line, delivered from the placement chars=(\d+)/.exec(s))) return { at, kind: 'source', chars: +x[1] };
  if (/^placement game draws the current line itself/.test(s)) return { at, kind: 'original' };
  if ((x = /^placement placed: line (-?\d+), (\d+) characters, first box (-?\d+),(-?\d+),(\d+),(\d+) in client (\d+)x(\d+)/.exec(s))) return { at, kind: 'placed', line: +x[1], box: [+x[3], +x[4], +x[5], +x[6]], client: [+x[7], +x[8]] };
  if ((x = /^placement fallback: (.*)/.exec(s))) return { at, kind: 'unplaced', why: x[1] };
  if ((x = /^render mode switched in place \S+ -> (\S+)/.exec(s))) return { at, kind: 'mode', to: x[1] };
  if ((x = /^skip burst(: holding| settled)/.exec(s))) return { at, kind: 'skip', on: x[1] === ': holding' };
  if (/^(sentence (piece joined|continues)|drawn pieces: the quotation goes on)/.test(s)) return { at, kind: 'pieces' };
  if ((x = /^replacement (paused|resumed)/.exec(s))) return { at, kind: 'mode', to: x[1] === 'paused' ? 'read' : '' };
  if ((x = /^layer learned (\w+)(: dropped.*)?/.exec(s))) return { at, kind: 'learned', layer: x[1], dropped: !!x[2] };
  if ((x = /^profile (\S+) match=(\S+) exe=(\S+) (?:layers=(\S+) )?.*?\bengine=(\S+)/.exec(s))) return { at, kind: 'profile', game: x[3], match: x[2], unknown: /\bengine-uncalibrated\b/.test(x[4] || ''), engine: x[5] };
  return null;
}

/* logs = { 'hook-events': text, ... } -> the events all of them cover. Each log is rotated by its own size, so the first hours of one may
   already be gone from another: before the last of them begins there is nothing to compare */
function events(logs) {
  const all = [], begins = [];
  for (const log of LOGS) {
    let first = 0;
    for (const raw of String(logs[log] || '').split(/\r?\n/)) { if (!raw) continue; const e = parse(log, raw); if (e) { all.push(e); if (!first || e.at < first) first = e.at; } }
    if (first && log !== 'reader-pointer' && logs.cut?.includes(log)) begins.push(first);
  }
  const from = Math.max(0, ...begins);
  return all.map((e, i) => [e, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(([e]) => e).filter(e => e.at >= from || e.kind === 'game' || e.kind === 'profile' || e.kind === 'learned' || e.kind === 'scale');
}

/* the letters of `text` that are not in `page`, in order (longest common subsequence) */
function left(text, page) {
  const a = [...text], b = [...page], w = b.length + 1, t = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  let out = ''; for (let i = 0, j = 0; i < a.length;) { if (j < b.length && a[i] === b[j]) { i++; j++; } else if (j < b.length && t[i * w + j + 1] >= t[(i + 1) * w + j]) j++; else out += a[i++]; }
  return out;
}

/* a line set where another one begins: that one is off the screen, whether the engine said so or not */
const samePlace = (a, b) => { const p = a.rects[0], q = b.rects[0]; return !!p && !!q && Math.abs(p[0] - q[0]) < p[2] && Math.abs(p[1] - q[1]) < p[3] / 2; };

/* how far the engine goes on from one character to the next: a box can be wider than that */
function step(rects) {
  const d = rects.slice(1).map((q, i) => q[1] === rects[i][1] ? q[0] - rects[i][0] : 0).filter(x => x > 0).sort((a, b) => a - b);
  return d.length ? d[d.length * 3 >> 2] : Math.max(...rects.map(q => q[2]));
}

function check(list, { limits = {}, text = false } = {}) {
  const L = { ...LIMITS, ...limits }, findings = [], checked = Object.fromEntries(RULES.map(r => [r, 0])), delays = [];
  let run = null, game = '', engine = '', engineOf = '', scale = 1, unknown = false; const known = new Map(); // game -> what an earlier run of it had
  const fresh = (key, at) => ({ key, at, lines: new Map(), gone: [], visible: null, why: '', source: [], seen: [], mode: '', hid: false, first: null, unplaced: 0, page: at, reloaded: 0, skip: 0, count: 0, waiting: [], skipping: false, pieces: 0, back: 0, placed: new Map(), modeAt: 0, plain: { at: 0, n: 0 }, text1: '', told: new Set() });
  const after = (r, at) => r.reloaded && at > r.reloaded ? 'reload' : known.get(game)?.runs > 0 ? 'restart' : 'start';
  const add = (rule, mechanism, e, more = {}) => {
    const { said, ...rest } = more;
    findings.push({ rule, mechanism, engine: e.engine || engine || engineOf, at: new Date(e.at).toISOString(), after: after(run, e.at), ...rest, ...(text && said && { text: said }) });
  };
  /* a line is over: cleared, followed by another one, or the mode was changed. Was it on the reader's page while the game left it out? */
  const close = (r, l, at) => {
    if (l.over) return; l.over = true; l.end = at; if (!l.hidden || japanese(l.text) < 2 && !/[…‥]{2}/.test(l.text) || r.skip && l.at - r.skip < L.burstMs || l.at < r.skip) return;
    const due = l.grown + L.blankMs; if (at < due) return;
    checked.blank++;
    const shown = l.shown || 0;
    if (shown || l.source) r.text1 = l.text;
    if (shown && shown <= due) { delays.push(Math.max(0, shown - l.grown)); return; }
    if (l.awayByGame) return;
    const mechanism = !l.source ? 'no-source' : r.visible === false || l.hiddenWhy ? /^scene/.test(l.hiddenWhy || r.why) ? 'scene' : 'away' : 'unseen';
    add('blank', mechanism, l, { ms: (shown || at) - l.grown, line: l.line, chars: [...l.text].length, detail: mechanism === 'no-source' ? 'the line never came from the text stream' : l.hiddenWhy || r.why || 'nobody saw it on the page', said: l.text });
  };
  /* the game put its text window away, or a page of its own (menu, log, save page) over the line: nothing is missing from the screen */
  const byGame = why => /^(engine|window|menu)\b/.test(why);
  const live = r => [...r.lines.values()].filter(l => !l.over);
  const look = (r, l, at) => { if (!l.shown && (l.source || l.again) && r.visible !== false) l.shown = Math.max(at, l.grown); };
  const finish = at => { if (!run) return; for (const l of live(run)) close(run, l, at); if (game) { const k = known.get(game) || { runs: 0, hid: false }; k.lines = (k.lines || 0) + run.count; if (run.hid) { k.runs++; k.hid = true; } known.set(game, k); } run = null; };
  for (const e of list) {
    if (e.kind === 'game') { if (run?.key === e.key) continue; finish(run?.last || e.at); run = fresh(e.key, e.at); continue; }
    if (!run) run = fresh('', e.at);
    const r = run; if (e.kind !== 'page') r.last = e.at;
    /* a line of the reader's with none of the engine's, before or after it */
    while (r.waiting.length && e.at - r.waiting[0].at > L.outsideMs) {
      const s = r.waiting.shift(); if (r.count + (known.get(game)?.lines || 0) < L.outsideLines || s.at - r.skip < 0 || r.skipping || r.mode === 'read' || s.at - r.skip < L.burstMs) continue; checked.outside++;
      if (r.count === s.began && !(r.named && Math.abs(r.named - s.at) < L.outsideMs) && Math.abs(r.back - s.at) > L.outsideMs && !live(r).length && !r.gone.some(l => s.at - l.end < L.settleMs) && !(Math.abs(r.plain.at - s.at) < L.outsideMs && r.plain.n >= s.chars)) add('outside', 'no-line', s, { chars: s.chars, detail: 'the engine set no line in its message window for it' });
    }
    switch (e.kind) {
      case 'profile': if (e.game !== '-' && e.game !== game) { const keep = run; if (game && r.hid) { finish(e.at); run = { ...fresh(keep.key, e.at), visible: keep.visible, why: keep.why }; } game = e.game; } unknown = e.unknown; if (e.engine !== 'unknown') engineOf = e.engine; break;
      case 'page': if (e.idle) { r.page = e.at; r.idle = true; break; } if (r.idle) r.idle = false; else if (r.key && e.at - r.page > 1000) { r.reloaded = e.at; r.told.clear(); r.visible = null; } break;
      case 'scale': scale = e.by; break;
      case 'skip': r.skip = e.at; r.skipping = e.on; break;
      case 'pieces': r.pieces = e.at; break;
      /* the page the reader had is on the screen again */
      case 'back': r.back = e.at; for (const l of live(r)) if (e.at - l.at < L.settleMs) { l.again = true; look(r, l, e.at); } break;
      case 'mode': r.mode = e.to; r.modeAt = e.at; if (e.to === 'read') for (const l of live(r)) { l.over = true; } break;
      case 'learned':
        if (!e.dropped) { const k = known.get(game) || { runs: 0, hid: false }; k.layer = e.layer; known.set(game, k); checked.forgotten++; }
        else if (known.get(game)?.layer || known.get(game)?.runs) add('forgotten', 'dropped', e, { detail: e.layer });
        break;
      case 'visible':
        r.visible = e.on; r.why = e.why;
        for (const l of live(r)) if (e.on) look(r, l, e.at); else if (!l.shown) { l.hiddenWhy = e.why; l.awayByGame = byGame(e.why); }
        break;
      case 'source':
        r.source.push(e); if (r.source.length > 50) r.source.shift(); if (e.chars >= L.outsideChars && r.mode !== 'read') r.waiting.push({ ...e, began: r.count });
        for (const l of live(r)) { l.source = l.source || e.at; look(r, l, e.at); }
        break;
      case 'seen': for (const l of live(r)) l.shown = l.shown || e.at; break;
      case 'unplaced': r.unplaced = e.at; break;
      case 'original':
        if (!r.first) { r.first = e; if (known.get(game)?.hid) { checked.original++; add('original', 'late-hide', e, { detail: 'the hide was not on when the first line came' }); } }
        break;
      case 'placed': { const l = live(r).find(l => l.line === e.line); if (l) { l.box = e.box; l.client = e.client; l.placedAt = e.at; } else { r.placed.set(e.line, e); r.named = e.at; } break; }
      case 'engine': {
        const id = e.engine + ':' + e.line, was = r.lines.get(id); engine = e.engine;
        /* a clear ends the page, every row of it (core/overlay-placement.cjs) */
        if (!e.n) { for (const o of live(r)) { close(r, o, e.at); r.gone.push(o); } r.gone.splice(0, r.gone.length - 12); break; }
        if (!e.hidden) { r.plain = e; /* set, and the game draws it itself: MeguLit came back to a running game and nothing is hidden yet */ if (was && !was.over) { was.hidden = false; was.over = true; } break; }
        if (!r.hid) { r.hid = true; if (!r.first) { r.first = e; if (known.get(game)?.hid) checked.original++; } }
        if (was && !was.over && (e.text.startsWith(was.text) || was.text.startsWith(e.text))) { if (e.text.length > was.text.length) { was.text = e.text; was.grown = e.at; was.rects = e.rects; if (was.shown) was.shown = e.at; } break; }
        if (was && !was.over) { close(r, was, e.at); r.gone.push(was); }
        const l = { ...e, grown: e.at, id, source: r.source.filter(s => e.at - s.at <= L.settleMs).at(-1)?.at || 0, hiddenWhy: r.visible === false ? r.why : '', awayByGame: r.visible === false && byGame(r.why), /* the line the reader already has, put back after Alt+H or a menu */ again: e.at - Math.max(r.modeAt, r.back) < L.againMs || !!r.text1 && bare(r.text1) === bare(e.text) };
        const p = r.placed.get(e.line); if (p && e.at - p.at < 50) { l.box = p.box; l.client = p.client; l.placedAt = p.at; r.named = 0; } r.placed.delete(e.line);
        for (const o of live(r)) if (samePlace(o, e)) { close(r, o, e.at); r.gone.push(o); }
        for (const [k, o] of r.lines) if (o.over) r.lines.delete(k); r.lines.set(id, l); r.count++; look(r, l, e.at); break; }
      case 'drawn': {
        const page = live(r).filter(l => l.hidden), said = bare(e.text); if (!page.length || japanese(said) < 2 || !e.laid || r.skipping || r.named > page.at(-1).at) break;
        const now = page.at(-1); now.shown = now.shown || e.at;
        /* the same letters twice over */
        checked.doubled++; const half = said.length >> 1;
        if (said.length >= 12 && said.length % 2 === 0 && said.slice(0, half) === said.slice(half) && !bare(page.map(l => l.text).join('')).includes(said)) add('doubled', 'stream', { ...e, engine: now.engine }, { line: now.line, chars: said.length, said: e.text });
        if (e.at - now.grown < L.settleMs || e.at - r.skip < L.lagMs || !r.source.some(s => s.at >= now.at - L.settleMs)) break;
        const near = r.gone.filter(l => e.at - l.end < L.clearedMs && l.end > now.at), on = bare([...page, ...near].map(l => l.text).join('')), extra = left(said, on);
        checked.joined++; checked.outside++;
        if (Math.abs(r.pieces - (r.source.at(-1)?.at || 0)) < 50) break; // put together on purpose: one sentence the game drew in pieces
        if (e.at - now.grown < L.blankMs && r.gone.some(l => bare(l.text) === said)) break; // the page's note on the line before, written late
        if (extra.length >= L.extraChars && extra.length >= said.length * L.extraShare && !r.told.has(said)) {
          r.told.add(said); const before = r.gone.find(l => bare(l.text).length >= 2 && !near.includes(l) && said.includes(bare(l.text))), has = said.length - extra.length >= Math.min(4, on.length);
          add(has ? 'joined' : 'outside', 'stream', { ...e, engine: now.engine }, { line: now.line, chars: said.length, detail: `${extra.length} of ${said.length} letters are not in the message window` + (before ? ', they are the line before' : ''), said: e.text });
          break;
        }
        /* letters of the line that are not in the reader's (a reading set over a word takes the word out of some text streams). The first
           ones may be the name; the log cuts a long line at its end */
        const whole = bare(now.text), lost = whole.at(-1) === said.at(-1) && !extra.length ? left(whole, said) : '';
        checked.missing++;
        if (lost.length >= L.missingChars && !whole.endsWith(said) && !r.told.has(whole)) { r.told.add(whole); add('missing', 'stream', { ...e, engine: now.engine }, { line: now.line, chars: said.length, detail: `${lost.length} of ${whole.length} letters of the line are not in the reader's`, said: now.text + ' / ' + e.text }); }
        /* the place: where the engine has the line, where the reader has it */
        const boxes = page.filter(l => l.box && e.at - l.placedAt >= L.settleMs); if (!boxes.length || !(e.top > 0) || extra.length) break;
        checked.fallback++;
        const rows = boxes.flatMap(l => [l.box[1], ...l.rects.map(q => q[1] * l.client[1] / l.canvas[1])]), off = Math.min(...rows.map(y => Math.abs((e.top - e.clientY) * scale - y))), b = boxes.at(-1);
        const em = step(b.rects) * b.client[0] / b.canvas[0], big = e.guessed && em > 0 ? e.size * scale / em : 1;
        const far = off > Math.max(L.topPx, b.box[3] * L.topGlyphs), key = !far && (off <= L.anchorPx && !unknown || Math.abs(big - 1) <= L.sizeShare) ? '' : e.guessed ? 'guessed' : 'position';
        /* in a calibrated game the line may be anchored on the engine's place: it begins right on it, in the size the player chose */
        if (key && !r.told.has(key)) { r.told.add(key); add('fallback', key, { ...e, engine: b.engine }, { line: b.line, chars: said.length, detail: `${Math.round(off)} px from where the engine has it` + (key === 'guessed' ? `, still in the default box at ${Math.round(big * 100)} % of its size` : ''), said: e.text }); }
        break; }
    }
  }
  finish(run?.last || 0);
  return { findings, checked, delays };
}
const run = (logs, options) => check(events(logs), options);
module.exports = { LIMITS, LOGS, RULES, parse, events, check, run, bare, left };
