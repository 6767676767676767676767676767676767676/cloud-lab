(async () => {
  const w = window, s = w.__stuck ||= (() => { const s = { sent: null, sentAt: 0, shown: 0, shownAt: 0, n: 0, frames: 0, last: 0, longest: 0 }, f = w.__megulitTranslateRequest;
    if (f) w.__megulitTranslateRequest = m => { try { const v = JSON.parse(m); if (v.type === 'galHitRegions') { s.sent = v; s.sentAt = performance.now(); s.n++; } } catch { } return f(m); };
    addEventListener('megulit-region-shown', e => { s.shown = e.detail?.seq; s.shownAt = performance.now(); }, true); return s; })();
  const t = performance.now(), wait = (f, ms) => new Promise(r => { let done = v => { done = () => 0; r(v); }; f(() => done(Math.round(performance.now() - t))); w.setTimeout(() => done(-1), ms); });
  const timer = await wait(f => setTimeout(f, 0), 1500), raf = await wait(f => requestAnimationFrame(() => requestAnimationFrame(f)), 1500);
  const el = document.querySelector('.sentence-window .sentence-text'), g = [...el?.querySelectorAll('.char-token') || []], op = n => { let v = 1; for (; n; n = n.parentElement) v *= +getComputedStyle(n).opacity; return v; };
  const box = n => { const r = n.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10) / 10); };
  return JSON.stringify({ timer, raf, vis: document.visibilityState, focus: document.hasFocus(), n: g.length, pending: g.filter(x => x.classList.contains('megulit-typewriter-pending')).length, faint: g.filter(x => op(x) < .5).length, typing: el?.dataset.megulitTyping, css: el && getComputedStyle(el).visibility, box: el && box(el), first: g[0] && box(g[0]), last: g.length && box(g.at(-1)), sent: s.sent, sentAgo: Math.round(performance.now() - s.sentAt), shown: s.shown, shownAgo: Math.round(performance.now() - s.shownAt), reports: s.n, dpr: devicePixelRatio, size: [innerWidth, innerHeight] });
})()
