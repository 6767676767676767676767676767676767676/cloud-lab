// SPDX-License-Identifier: GPL-3.0-or-later
/* When the page got the places and the text of a line, how long it worked on each, and every frame that came late. Times are the clock's own
   (Date.now), like the logs. window.__turnMarks.take() -> [[what, at ms, took ms, about], ...] since the last take; stop() puts all back */
(()=>{window.__turnMarks?.stop();const b=window.__megulitChinese,undo=[];let marks=[],run=true,last=0;
const clock=t=>Math.round((Date.now()-performance.now()+t)*10)/10,mark=(k,t,took,s)=>{if(marks.length<3000)marks.push([k,clock(t),Math.round(took*10)/10,s])};
const about={textPlacePage:m=>Array.isArray(m?.lines)?m.lines.length+' '+(m.lines.at(-1)?.text||'').trim().slice(0,8):'none',textPlace:m=>m?.clear?'clear':m?.gone?'gone':(m?.text||'').trim().slice(0,8),
 galStatus:m=>typeof m?.hookSource==='string'?'source '+m.hookSource.trim().slice(0,8):typeof m?.dialogVisible==='boolean'?'dialog '+m.dialogVisible:m?.type==='readerInput'?'press':m?.type==='regionShown'?'region':''};
for(const k of Object.keys(about)){const was=b[k];if(typeof was!=='function')continue;const now=function(m){const t=performance.now(),r=was.apply(this,arguments),s=about[k](m);if(s)mark(k,t,performance.now()-t,s);return r};b[k]=now;undo.push(()=>{if(b[k]===now)b[k]=was})}
const shown=()=>[...document.querySelectorAll('.sentence-window .char-token')].filter(e=>e.textContent.trim()&&e.getBoundingClientRect().width&&e.checkVisibility({opacityProperty:true,visibilityProperty:true}));
let was='';/* the page's own work of a frame (scripts, style, layout, paint records), from the frame's start until the thread is free again. A late frame with
   little of it was waiting for the picture to be drawn and shown, not for the page */
const free=new MessageChannel();let begun=0;free.port1.onmessage=()=>{const d=performance.now()-begun;if(run&&d>8)mark('frame work',begun,d,'')};undo.push(()=>free.port1.close());
const frame=at=>{if(!run)return;requestAnimationFrame(frame);begun=at;free.port2.postMessage(0);if(last&&at-last>25)mark('late frame',last,at-last,'');last=at;const s=shown().map(e=>e.textContent).join('');if(s!==was){was=s;mark('letters',performance.now(),0,[...s].length+' '+s.slice(-8))}};requestAnimationFrame(frame);
window.__turnMarks={take(){const m=marks;marks=[];return JSON.stringify(m)},stop(){run=false;for(const u of undo)u()}};return 1})()
