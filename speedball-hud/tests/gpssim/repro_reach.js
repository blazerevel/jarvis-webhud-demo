// Reach limit: extra delay it adds after real fast moves, perfect GPS, vs the same run with the limit off. node repro_reach.js
'use strict';
const L = require('./lib.js'); const { G, F, W } = L;
L.loadField('maui');
function run(cfg, plan) {
  const r = L.rng(7), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
  const gp = { st: {}, sample: () => ({ e: 0, n: 0, acc: 3 }) };
  const T0 = 1.7e12, g = G.create(Object.assign({ F, W, flip: false }, cfg)); let tS = L.calibrate(g, w, gp, T0, 0).tS + 10;
  g.reset(T0 + tS * 1000);
  let at = G.bases(F).us; const lat = [];
  for (const [name, speed, hold] of plan) {
    const T = L.spot(name), n = Math.max(1, Math.round(Math.hypot(T.x - at.x, T.y - at.y) / speed));
    for (let k = 1; k <= n; k++) { tS++; L.feed(g, w, gp, at.x + (T.x - at.x) * k / n, at.y + (T.y - at.y) * k / n, tS, T0); }
    let got = -1; for (let k = 1; k <= hold; k++) { tS++; const st = L.feed(g, w, gp, T.x, T.y, tS, T0).st; if (got < 0 && st.spot === name) got = k; }
    lat.push(name + ':' + (got < 0 ? 'never' : got + 's')); at = T;
  }
  return lat.join(' ');
}
const plan = [['MAYA 2', 21, 4], ['D4', 23, 4], ['S3', 23, 12]];
console.log('reach on :', run({}, plan));
console.log('reach off:', run({ reachFtS: 1e9 }, plan));
// a 25 m jump (phone says +-4 m) for 3 s while he sits in S1, then clean
(function () {
  const r = L.rng(8), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
  const gp = { st: {}, e: 0, n: 0, sample() { return { e: this.e, n: this.n, acc: 4 }; } };
  const T0 = 1.7e12, g = G.create({ F, W, flip: false }); let tS = L.calibrate(g, w, gp, T0, 0).tS + 10; g.reset(T0 + tS * 1000);
  const S1 = L.spot('S1'); for (let k = 0; k < 15; k++) { tS++; L.feed(g, w, gp, S1.x, S1.y, tS, T0); }
  const p0 = L.fieldToEN(w, 0, 0), p1 = L.fieldToEN(w, 0, -10); gp.e = (p1.e - p0.e) / (10 * L.FT) * 25; gp.n = (p1.n - p0.n) / (10 * L.FT) * 25;
  const seq = []; for (let k = 0; k < 4; k++) { tS++; { const st = L.feed(g, w, gp, S1.x, S1.y, tS, T0).st; seq.push(st.spot + (st.sure ? '' : '?')); }; }
  gp.e = gp.n = 0; for (let k = 0; k < 8; k++) { tS++; { const st = L.feed(g, w, gp, S1.x, S1.y, tS, T0).st; seq.push(st.spot + (st.sure ? '' : '?')); }; }
  console.log('25 m jump up the field for 4 s at S1 (acc says 4 m), then clean:', seq.join(' '));
})();
