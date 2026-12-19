// Re-zero learning things that are not drift. Perfect GPS except where stated (acc 3 m). node repro_rezero.js
'use strict';
const L = require('./lib.js'); const { G, F, W } = L;
L.loadField('maui');
const b = G.bases(F);
function setup(seed) {
  const r = L.rng(seed), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
  const gp = { st: {}, err: { e: 0, n: 0 }, sample() { return { e: this.err.e, n: this.err.n, acc: 3 }; } };
  const T0 = 1.7e12, g = G.create({ F, W, flip: false }); const tS = L.calibrate(g, w, gp, T0, 0).tS + 10;
  return { w, gp, T0, g, tS };
}
function goTo(s, T, sx, sy) {
  let { g, w, gp, T0 } = s; const n = Math.max(1, Math.round(Math.hypot(T.x - sx, T.y - sy) / 21));
  for (let k = 1; k <= n; k++) { s.tS++; L.feed(g, w, gp, sx + (T.x - sx) * k / n, sy + (T.y - sy) * k / n, s.tS, T0); }
  let st; for (let k = 0; k < 15; k++) { s.tS++; st = L.feed(g, w, gp, T.x, T.y, s.tS, T0).st; }
  return st;
}
// 1. a 10 m multipath jump (33 ft) that starts as he arrives at base and lasts 6 s, then clean GPS
(function () {
  const s = setup(21); s.g.reset(s.T0 + s.tS * 1000);
  s.gp.err = { e: 0, n: 0 };
  // direction of the jump: straight back off the field (behind his base, no bunker there), metres
  const p0 = L.fieldToEN(s.w, 0, 0), p1 = L.fieldToEN(s.w, 0, 10), ux = (p1.e - p0.e) / (10 * L.FT), uy = (p1.n - p0.n) / (10 * L.FT);
  s.gp.err = { e: ux * 10, n: uy * 10 };
  for (let k = 0; k < 6; k++) { s.tS++; L.feed(s.g, s.w, s.gp, b.us.x, b.us.y, s.tS, s.T0); }
  s.gp.err = { e: 0, n: 0 };
  for (let k = 0; k < 4; k++) { s.tS++; L.feed(s.g, s.w, s.gp, b.us.x, b.us.y, s.tS, s.T0); }
  const st0 = s.g.status(s.T0 + s.tS * 1000);
  const st = goTo(s, L.spot('S2'), b.us.x, b.us.y);
  console.log('1. 10 m jump for the first 6 s of a 10 s stand: learnt gap', st0.gapFt, 'ft (zeroed', st0.zeroed + '); then at S2 the marker says', st.spot, 'sure', st.sure);
  // next point, no stand at base: the bad gap is kept (reset keeps g.bias)
  s.tS += 60; s.g.reset(s.T0 + s.tS * 1000);
  const st2 = goTo(s, L.spot('S2'), b.us.x, b.us.y);
  console.log('   next point, horn on arrival (no stand): gap still', s.g.status(s.T0 + s.tS * 1000).gapFt, 'ft; at S2 the marker says', st2.spot);
})();
// 2. reset while he walks in from 60 ft away at 1.3 m/s, then 3 s still, horn
(function () {
  const s = setup(22); s.g.reset(s.T0 + s.tS * 1000);
  const fx = 35, fy = b.us.y - 50, n = 14;
  for (let k = 1; k <= n; k++) { s.tS++; L.feed(s.g, s.w, s.gp, fx + (b.us.x - fx) * k / n, fy + (b.us.y - fy) * k / n, s.tS, s.T0); }
  for (let k = 0; k < 3; k++) { s.tS++; L.feed(s.g, s.w, s.gp, b.us.x, b.us.y, s.tS, s.T0); }
  const st0 = s.g.status(s.T0 + s.tS * 1000);
  const st = goTo(s, L.spot('D2'), b.us.x, b.us.y);
  console.log('2. reset while walking in (4.3 ft/s), 3 s still: learnt gap', st0.gapFt, 'ft (zeroed', st0.zeroed + '); at D2 the marker says', st.spot, 'sure', st.sure);
})();
// 3. he paces slowly (2 ft/s back and forth over 12 ft) at the base for 10 s, perfect GPS
(function () {
  const s = setup(23); s.g.reset(s.T0 + s.tS * 1000);
  for (let k = 0; k < 10; k++) { s.tS++; const x = b.us.x + 12 * Math.abs(((k / 6) % 2) - 1) - 0; L.feed(s.g, s.w, s.gp, x, b.us.y, s.tS, s.T0); }
  const st0 = s.g.status(s.T0 + s.tS * 1000);
  console.log('3. pacing 0..12 ft along the back line for 10 s: zeroed', st0.zeroed, 'gap', st0.gapFt, 'ft (no drift at all)');
})();
