// REPRO 9: field.js with layouts the suites did not try.
//   node tests/repro_09_field_model.js
//  a) validate() accepts piece types that are inherited object properties ("__proto__", "constructor"): F.load() then throws
//     or makes a bunker with NaN geometry.          field.js line 45:  if (!p || !TYPES[p.type]) return;
//  b) spot names are not unique: two pieces with the same label, a label equal to an automatic name (S1, D2, BASE),
//     two snake beams on the 50. The picker, state.me.spot and (v0.4) spoken callouts all go by name.   field.js nameAll()
//  c) line of sight straight through a tall bunker, corner to corner, is reported OPEN.                 field.js segSeg()
'use strict';
const path = require('path');
const L = require('./reprolib');
if (typeof window === 'undefined') global.window = {};
require(path.join(L.ROOT, 'public', 'field.js'));
const F = global.window.FIELD || module.exports;

// a)
let threw = null;
try { F.load({ name: 'x', width: 120, length: 150, pieces: [{ type: '__proto__', x: 0, y: 20 }] }); } catch (e) { threw = String(e); }
L.check('a) a layout with piece type "__proto__" loads (the piece is ignored)', threw === null && F.SPOTS.length === 2, threw || F.SPOTS.map((s) => s.name));
F.load(F.TEMPLATE);
threw = null;
try { F.load({ pieces: [{ type: 'constructor', x: 10, y: 20 }] }); } catch (e) { threw = String(e); }
const bad = F.SPOTS.filter((s) => !isFinite(s.x) || !isFinite(s.y)).map((s) => s.name);
L.check('a) a layout with piece type "constructor": no bunker with NaN geometry, no made-up spot', threw === null && !bad.length && F.BUNKERS.length === 0, { threw, spotsWithNaN: bad, bunkers: F.BUNKERS.length });

// b)
function dups(layout) { F.load(layout); const seen = {}, d = {}; F.SPOTS.forEach((s) => { if (seen[s.name]) d[s.name] = 1; seen[s.name] = 1; }); return Object.keys(d); }
const d1 = dups({ pieces: [{ type: 'can', x: -20, y: 40, label: 'HOME' }, { type: 'can', x: 20, y: 40, label: 'HOME' }] });
L.check('b) two bunkers both labelled HOME get different callout names', d1.length === 0, { duplicates: d1 });
const d2 = dups({ pieces: [{ type: 'snake', x: -48, y: 25, rot: 90 }, { type: 'snake', x: -48, y: 12, rot: 90 }, { type: 'can', x: 10, y: 40, label: 'S1' }, { type: 'temple', x: 0, y: 50, label: 'BASE' }] });
L.check('b) a label equal to an automatic name (S1, BASE) does not make two spots with one name', d2.length === 0, { duplicates: d2 });
const d3 = dups({ pieces: [{ type: 'snake', x: -48, y: 0, rot: 90, mid: true }, { type: 'snake', x: -40, y: 0, rot: 90, mid: true }] });
L.check('b) two snake beams on the 50 get different names', d3.length === 0, { duplicates: d3 });

// c) a 5 x 5 ft temple (tall) at the centre; shooter and target on its diagonal, well outside it
F.load({ pieces: [{ type: 'temple', x: 0, y: 0, rot: 0, mid: true }] });
const diag = F.laneOpen(-20, -20, 20, 20), off = F.laneOpen(-20, -20, 20, 20.5), vert = F.laneOpen(0, -20, 0, 20);
L.check('c) a lane corner-to-corner through a tall temple is blocked (like the lanes right next to it)', diag === false, { 'through both corners': diag ? 'OPEN' : 'blocked', 'half a foot off': off ? 'OPEN' : 'blocked', 'through the middle': vert ? 'OPEN' : 'blocked' });
F.load({ pieces: [{ type: 'can', x: 0, y: 0, mid: true }] });
L.check('c) (control) the same lane through a round can is blocked', F.laneOpen(-20, -20, 20, 20) === false);
L.done();
