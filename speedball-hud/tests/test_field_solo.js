/* field.js: one-off pieces (`solo: true`), the extension that lets a map hold a bunker with no mirror twin.
     node tests/test_field_solo.js
   The fixture is the exact Sunol trace (tests/fixtures/sunol-drone-exact.json): two small cans by the dorito-side 50
   that are not a mirror pair, one on each half. The product's Sunol entry does not use solo pieces yet. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'field.js'), 'utf8'), box);
const F = box.window.FIELD;
let pass = 0, total = 0;
function check(name, ok, detail) { total++; if (ok) pass++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  ' + String(detail).slice(0, 200) : '')); }
const exact = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'sunol-drone-exact.json'), 'utf8'));
const solos = exact.pieces.filter(p => p.solo);
check('fixture has two solo pieces, one on each half', solos.length === 2 && solos.some(p => p.y > 0) && solos.some(p => p.y < 0));
const v = F.validate(exact);
check('validate keeps solo and keeps a negative y for a solo piece', v.pieces.filter(p => p.solo).length === 2 && v.pieces.some(p => p.solo && p.y < 0));
check('validate still clamps an ordinary piece to our half', F.validate({ width: 120, length: 150, pieces: [{ type: 'can', x: 0, y: -20, rot: 0 }] }).pieces[0].y === 0);
F.load(exact);
const mirrored = exact.pieces.filter(p => !p.solo && !p.mid).length, mids = exact.pieces.filter(p => p.mid).length;
check('bunkers: 2 per mirrored piece, 1 per piece on the 50, 1 per solo piece', F.BUNKERS.length === 2 * mirrored + mids + solos.length, F.BUNKERS.length);
const us = F.SPOTS.filter(s => s.side === 'us'), them = F.SPOTS.filter(s => s.side === 'them');
const dup = a => a.map(s => s.name).filter((n, i, all) => all.indexOf(n) !== i);
check('spot names unique on each side', !dup(us).length && !dup(them).length, dup(us).concat(dup(them)).join(', '));
check('no spot has a missing or "undefined" name', F.SPOTS.every(s => typeof s.name === 'string' && s.name && !/undefined/.test(s.name)), F.SPOTS.map(s => s.name).filter(n => /undefined/.test(n)).join(', '));
check('no bunker has a missing or "undefined" name', F.BUNKERS.every(b => typeof b.name === 'string' && b.name && !/undefined/.test(b.name)));
const mineUs = us.filter(s => s.name === 'MINI CAN'), mineThem = them.filter(s => s.name === 'their MINI CAN');
check('our MINI CAN: one spot, on our half', mineUs.length === 1 && mineUs[0].y > 0, JSON.stringify(mineUs));
check('their MINI CAN: one spot, on their half', mineThem.length === 1 && mineThem[0].y < 0, JSON.stringify(mineThem));
check('each solo can is drawn once, on the half it stands on', F.BUNKERS.filter(b => /MINI CAN/.test(b.name)).length === 2 &&
  F.BUNKERS.filter(b => b.name === 'MINI CAN').every(b => b.side === 'us') && F.BUNKERS.filter(b => b.name === 'their MINI CAN').every(b => b.side === 'them'));
check('every spot and bunker number is finite', F.SPOTS.every(s => isFinite(s.x) && isFinite(s.y)) && F.BUNKERS.every(b => b.shape === 'circle' ? isFinite(b.x) && isFinite(b.y) && isFinite(b.r) : b.pts.every(q => isFinite(q[0]) && isFinite(q[1]))));
const near = F.nearestSpot(30, -6, 8);
check('nearestSpot by the their-side can finds their MINI CAN', near && near.name === 'their MINI CAN', near && near.name);
// Two solo pieces on their half and two on ours: every name stays real and unique on both halves.
F.load({ width: 120, length: 150, pieces: [
  { type: 'snake', x: -40, y: 20, rot: 90 }, { type: 'can', x: 10, y: -12, rot: 0, solo: true }, { type: 'can', x: -10, y: -30, rot: 0, solo: true },
  { type: 'can', x: 20, y: 25, rot: 0, solo: true }, { type: 'can', x: -20, y: 40, rot: 0, solo: true }, { type: 'temple', x: 0, y: 0, rot: 0, mid: true }] });
check('four solo pieces, two per half: no "undefined" anywhere', F.SPOTS.concat(F.BUNKERS).every(s => typeof s.name === 'string' && !/undefined/.test(s.name)),
  F.SPOTS.map(s => s.name).join(', '));
check('four solo pieces: names unique on each side', !dup(F.SPOTS.filter(s => s.side === 'us')).length && !dup(F.SPOTS.filter(s => s.side === 'them')).length);
check('four solo pieces: two spots of ours and two of theirs come from them', F.SPOTS.filter(s => /CAN/.test(s.name) && s.side === 'us').length === 2 && F.SPOTS.filter(s => /CAN/.test(s.name) && s.side === 'them').length === 2,
  F.SPOTS.map(s => s.name + ' ' + s.side).join(', '));
F.load(null);
check('loading the template afterwards still works (no solo leftovers)', F.BUNKERS.every(b => !/MINI CAN/.test(b.name)) && F.SPOTS.length > 4);
console.log('TOTAL ' + pass + ' / ' + total);
process.exit(pass === total ? 0 : 1);
