// Runs testset.json through the real v0.7 asrfix + callouts pipeline as hud.html hear() does, and scores it.
//   node run.js [testset.json] [--list CAT] [--worst N]
'use strict';
const P = require('./pipe.js');
const file = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : __dirname + '/testset.json';
const T = require(require('path').resolve(file));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
function sigs(r) {
  if (!r || r.kind === 'none') return ['IGNORE'];
  if (r.kind === 'command') return ['CMD:' + r.command];
  if (r.kind === 'question') return ['Q:' + r.question];
  return r.events.map((e) => {
    let c = e.t === 'enemy' || e.t === 'shot' || e.t === 'move' ? 'E' : e.t === 'mate' ? 'M' : e.t === 'me' ? 'ME' : e.t === 'out' ? (e.me ? 'MEOUT' : e.team === 'us' ? 'XU' : 'XO') : e.t === 'count' ? 'CNT' : e.t;
    return c + '@' + (e.spot || '-') + (e.approx ? '~' : '');
  });
}
const SEV = (s) => /^(E|XO|XU|M|ME|MEOUT)@/.test(s);
function grade(c, got) {
  const ex = c.expect, ign = got.length === 1 && got[0] === 'IGNORE';
  if (ign) return ex.includes('IGNORE') ? 'RIGHT' : 'MISS';
  if (ex.length === 1 && ex[0] === 'IGNORE') return got.some((g) => SEV(g) || /^CMD:(newpoint|undo|flip|quiet|lanesoff|guessesoff|rec|organized|hearmates)/.test(g)) ? 'FALSE' : 'FALSE_SOFT';
  const strip = (s) => s.replace(/~$/, '');
  const okSet = new Set(ex.concat(ex.map(strip)));
  const allOk = got.every((g) => okSet.has(g) || okSet.has(strip(g)) && !ex.some((e) => e.endsWith('~') && false));
  // a lane-level guess on the intended bunker's lane counts only when expect lists it with ~
  const allOk2 = got.every((g) => ex.includes(g) || (!g.endsWith('~') && okSet.has(g)) || (g.endsWith('~') && ex.includes(g)));
  return allOk2 ? 'RIGHT' : 'WRONG';
}
const rows = [], tally = {};
for (const c of T) {
  let r, err = null;
  try { r = P.hear(c.field, c.text, c.alt); } catch (e) { err = e; }
  const got = err ? ['CRASH:' + err.message] : sigs(r);
  const g = err ? 'CRASH' : grade(c, got);
  rows.push(Object.assign({}, c, { got, grade: g, via: r && r.via, matched: r && (r.matched || r.fixedTo) || '' }));
  const k = c.field + '/' + c.cat; tally[k] = tally[k] || { n: 0, RIGHT: 0, MISS: 0, WRONG: 0, FALSE: 0, FALSE_SOFT: 0, CRASH: 0 }; tally[k].n++; tally[k][g]++;
}
const pct = (a, n) => (100 * a / n).toFixed(0) + '%';
console.log('field/category'.padEnd(26), 'n'.padStart(4), 'right'.padStart(6), 'miss'.padStart(6), 'WRONG'.padStart(6), 'FALSE'.padStart(6), 'crash'.padStart(6));
const tot = {};
for (const k of Object.keys(tally).sort()) {
  const t = tally[k];
  console.log(k.padEnd(26), String(t.n).padStart(4), pct(t.RIGHT, t.n).padStart(6), pct(t.MISS, t.n).padStart(6), pct(t.WRONG, t.n).padStart(6), pct(t.FALSE + t.FALSE_SOFT, t.n).padStart(6), String(t.CRASH).padStart(6));
  const f = k.split('/')[0]; tot[f] = tot[f] || { n: 0, RIGHT: 0, MISS: 0, WRONG: 0, FALSE: 0, CRASH: 0 }; for (const x of ['n', 'RIGHT', 'MISS', 'WRONG', 'CRASH']) tot[f][x] += t[x]; tot[f].FALSE += t.FALSE + t.FALSE_SOFT;
}
for (const f of Object.keys(tot)) { const t = tot[f]; console.log(('ALL ' + f).padEnd(26), String(t.n).padStart(4), pct(t.RIGHT, t.n).padStart(6), pct(t.MISS, t.n).padStart(6), pct(t.WRONG, t.n).padStart(6), pct(t.FALSE, t.n).padStart(6), String(t.CRASH).padStart(6)); }
const via = {}; rows.filter((r) => r.grade === 'WRONG' || r.grade.startsWith('FALSE')).forEach((r) => via[r.via] = (via[r.via] || 0) + 1);
console.log('bad results by pipeline stage:', JSON.stringify(via));
const L = arg('--list');
if (L) rows.filter((r) => (r.field + '/' + r.cat).includes(L) && r.grade !== 'RIGHT').forEach((r) => console.log(r.grade.padEnd(6), r.field, JSON.stringify(r.text), '->', r.got.join(','), '| want', r.expect.join(' or '), '|', r.via, r.matched));
if (process.argv.includes('--bad')) rows.filter((r) => r.grade === 'WRONG' || r.grade.startsWith('FALSE') || r.grade === 'CRASH').forEach((r) => console.log(r.grade.padEnd(6), r.field, r.cat, JSON.stringify(r.text), '->', r.got.join(','), '| want', r.expect.join(' or '), '|', r.via, r.matched));
if (process.env.RESOUT) require('fs').writeFileSync(process.env.RESOUT, JSON.stringify(rows, null, 1));
