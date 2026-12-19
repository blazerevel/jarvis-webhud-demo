// Mirrors hud.html hear() + heardBetter() as of v0.7.4 (ASRFIX.better), for the server ("ears") path.
'use strict';
const L = require('./load.js');
const FIELDS = {};
function field(id) {
  if (!FIELDS[id]) { const F = L.loadField(L.FIELDS[id].layout); const voc = L.C.vocabulary(F); FIELDS[id] = { F, voc, words: L.X.words(voc) }; }
  return FIELDS[id];
}
function heardBetter(text, parse, noMatch, fd) { return L.X.better(text, parse, { voc: fd.voc, words: fd.words, noMatch }); }
function hear(fieldId, text, alt, ctxExtra) {
  const fd = field(fieldId);
  text = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 200);
  alt = String(alt == null ? '' : alt).replace(/\s+/g, ' ').trim().slice(0, 200);
  let altOnly = false;
  if (!text && alt) { text = alt; alt = ''; altOnly = true; }
  if (!text) return null;
  const ctx = Object.assign({ F: fd.F, state: { players: [] }, now: 1000000, mapped: true }, ctxExtra || {});
  const parse = (u) => L.C.parse(u, ctx);
  let res = parse(text); res.via = 'raw';
  if (res && res.kind === 'none') {
    res = heardBetter(text, parse, altOnly, fd) || res;
    if (res.kind === 'none' && alt && alt.toLowerCase() !== text.toLowerCase() && !L.X.negated(text) && !L.X.isLens(text) && !L.X.isLens(alt)) {
      let r2 = parse(alt); if (r2) r2.via = 'alt';
      if (!(r2 && /^(event|question|command)$/.test(r2.kind))) r2 = heardBetter(alt, parse, true, fd);
      if (r2 && r2.kind === 'command' && !r2.wokeHere) r2 = null;
      if (r2 && /^(event|question|command)$/.test(r2.kind)) { r2.alt = true; res = r2; }
    }
  }
  return res;
}
function summary(r) {
  if (!r) return 'NULL';
  if (r.kind === 'none') return 'IGNORE';
  if (r.kind === 'command') return 'CMD:' + r.command;
  if (r.kind === 'question') return 'Q:' + r.question;
  return r.events.map((e) => e.t + (e.team ? '/' + e.team : '') + (e.spot ? '@' + e.spot : '') + (e.approx ? '~' : '') + (e.pinned ? '!pin' : '') + (e.me ? '(me)' : '') + (e.t === 'count' ? '[' + e.us + 'v' + e.them + ']' : '')).join(',');
}
module.exports = { hear, summary, field, L };
if (require.main === module) {
  const f = process.argv[2]; for (const t of process.argv.slice(3)) { const r = hear(f, t); console.log(JSON.stringify(t), '->', summary(r), r && r.via, r && (r.matched || r.fixedTo || '')); }
}
