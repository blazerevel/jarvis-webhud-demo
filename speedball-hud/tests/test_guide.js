/* The how-to page (public/guide.html) promises that every phrase it lists works. This proves it with the real modules.
     node tests/test_guide.js
   Each <dt data-say="..." data-want="kind:what"> is parsed by public/callouts.js on both real fields (public/fields.js),
   at the start of a point, and must come back as that kind of event, question or command. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const box = { window: {}, console };
for (const f of ['field.js', 'fields.js', 'callouts.js']) vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), box, { filename: f });
const F = box.window.FIELD, FIELDS = box.window.FIELDS, C = box.window.CALLOUTS;
let pass = 0, total = 0;
function check(name, ok, detail) { total++; if (ok) pass++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  ' + String(detail).slice(0, 220) : '')); }
const html = fs.readFileSync(path.join(ROOT, 'public', 'guide.html'), 'utf8');
const items = [...html.matchAll(/<dt data-say="([^"]+)" data-want="([^"]+)">"([^<]+)"<\/dt>/g)].map(m => ({ say: m[1], want: m[2], shown: m[3] }));
check('the page lists phrases to check', items.length >= 15, items.length);
check('what the page shows is exactly what is checked', items.every(i => i.say.toLowerCase() === i.shown.toLowerCase()), items.filter(i => i.say.toLowerCase() !== i.shown.toLowerCase()).map(i => i.say).join(', '));
function keyOf(r) {
  if (!r) return 'null';
  if (r.kind === 'event') return 'event:' + [...new Set((r.events || []).map(e => e.t))].sort().join('+');
  if (r.kind === 'question') return 'question:' + (r.question || r.q || r.name);
  if (r.kind === 'command') return 'command:' + (r.command || r.name);
  return r.kind;
}
const now = 1000000;
const state = { point: { startedAt: now - 5000, lengthSec: 180 }, players: [], me: null };
for (const id of FIELDS.list) {
  F.load(FIELDS[id].layout);
  for (const it of items) {
    let r = null, err = '';
    try { r = C.parse(it.say, { F, state, now, mates: ['tyler'] }); } catch (e) { err = String(e); }
    check(id + ': "' + it.say + '" -> ' + it.want, keyOf(r) === it.want, err || keyOf(r));
  }
}
// v0.5: a doubled-up callout makes one mark per player, and the page says so
for (const id of FIELDS.list) {
  F.load(FIELDS[id].layout);
  const r = C.parse('two on D2', { F, state, now, mates: ['tyler'] }), ev = (r && r.events) || [];
  check(id + ': "two on D2" is two enemies at their D2 (one mark each)', ev.length === 2 && ev.every(e => e.t === 'enemy' && /D2$/.test(e.spot || '')), JSON.stringify(ev.map(e => [e.t, e.spot])));
}
check('the page says a doubled-up callout makes two marks (not "one, not two")', /two enemies doubled up at their dorito two/.test(html) && !/marks one, not two/.test(html));
console.log('TOTAL ' + pass + ' / ' + total);
process.exit(pass === total ? 0 : 1);
