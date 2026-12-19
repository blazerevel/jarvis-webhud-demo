// Ends switch: auto "ends" detection vs the HUD's side setting. node repro_ends.js
'use strict';
const L = require('./lib.js'); const { G, F, W } = L;
L.loadField('maui');
const r = L.rng(5), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
const gp = L.makeGps(9, { sig: 0.01, jumpP: 0, dropP: 0, jumpM: [0, 0], jumpDur: [0, 0], dropDur: [0, 0], accMode: 'honest' });
gp.sample = () => ({ e: 0, n: 0, acc: 3 });
const T0 = 1.7e12; let g = G.create({ F, W, flip: false }); let c = L.calibrate(g, w, gp, T0, 0), tS = c.tS + 10;
function where(name) { const s = L.spot(name), p = L.fieldToEN(w, s.x, s.y), q = L.enToGeo(w, p.e, p.n), f = g.toField(q.lat, q.lon); return name + ' -> (' + f.x.toFixed(0) + ',' + f.y.toFixed(0) + ')'; }
console.log('calibrated at end A, flip=false. Physically at end A:', where('S2'), where('D4'));
w.endB = true;
// Case 1: HUD told ("switch sides"): setFlip(true)
g.setFlip(true); console.log('end B, HUD told (setFlip true):', where('S2'), where('D4'), ' <- correct if S2 x<0, D4 x>0');
g.setFlip(false);
// Case 2: not told; he stands 8 s on his base at end B with the marker on BASE -> auto ends
g.reset(T0 + tS * 1000); const b = G.bases(F);
for (let k = 0; k < 8; k++) { tS++; L.feed(g, w, gp, b.us.x, b.us.y, tS, T0); }
console.log('auto ends events:', JSON.stringify(g.takeEvents()), 'swapped', g.swapped);
console.log('end B, not told, after auto ends:', where('S2'), where('D4'), ' <- S2 should be x<0');
g.setFlip(true);
console.log('then he tells the HUD "switch sides" (setFlip true):', where('S2'), where('D4'), ' <- y>0 expected; y<0 = wrong end');
