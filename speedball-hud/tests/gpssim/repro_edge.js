// Edge cases for gpsmagnet.fix() (agentC's v0.7 review; prints, does not assert: tests/test_gps_v074.js section 9 does). node repro_edge.js
'use strict';
const L = require('./lib.js'); const { G, F, W } = L;
L.loadField('maui');
const b = G.bases(F);
function setup(seed, acc) {
  const r = L.rng(seed), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
  const gp = { st: {}, sample: () => ({ e: 0, n: 0, acc: 3 }) };
  const T0 = 1.7e12, g = G.create({ F, W, flip: false }); const tS = L.calibrate(g, w, gp, T0, 0).tS + 10;
  g.reset(T0 + tS * 1000);
  return { w, g, T0, tS };
}
function fixAt(s, name, tMs, nowMs, acc) {
  const T = L.spot(name), p = L.fieldToEN(s.w, T.x, T.y), q = L.enToGeo(s.w, p.e, p.n);
  return s.g.fix({ lat: q.lat, lon: q.lon, acc, t: tMs }, nowMs);
}
// 1. one fix stamped 50 s in the future (hud.html accepts up to 60 s off the wall clock): every later fix is dropped
(function () {
  const s = setup(1); let t = s.T0 + s.tS * 1000;
  fixAt(s, 'BASE', t + 50000, t, 3);
  let moved = null; for (let k = 1; k <= 45; k++) { t += 1000; moved = fixAt(s, 'D2', t, t, 3) || moved; }
  console.log('1. one fix stamped +50 s, then 45 s standing at D2: marker', s.g.status(t).spot, '| gps', s.g.status(t).gps, '(moved:', !!moved, ')');
})();
// 2. accuracy 0 / missing (some providers): every fix is thrown away
(function () {
  for (const acc of [0, undefined, null]) {
    const s = setup(2); let t = s.T0 + s.tS * 1000;
    for (let k = 1; k <= 20; k++) { t += 1000; fixAt(s, 'D2', t, t, acc); }
    console.log('2. acc', String(acc).padEnd(9), '20 s at D2: marker', s.g.status(t).spot, '| gps', s.g.status(t).gps);
  }
})();
// 3. timestamps in seconds (t and now both in s): the 2 s hold becomes 2000 s
(function () {
  const s = setup(3); let t = Math.round((s.T0 + s.tS * 1000) / 1000);
  for (let k = 1; k <= 120; k++) { t += 1; fixAt(s, 'D2', t, t, 3); }
  console.log('3. t in seconds, 120 s at D2: marker', s.g.status(t).spot);
})();
// 4. dropout: candidate timer runs across a 6 s gap, one fix after it moves the marker
(function () {
  const s = setup(4); let t = s.T0 + s.tS * 1000;
  // stands at D2, marker settles
  for (let k = 0; k < 10; k++) { t += 1000; fixAt(s, 'D2', t, t, 3); }
  // one fix that favours D3, then 6 s with nothing, then one more fix that favours D3 (e.g. first fix after re-acquire)
  t += 1000; fixAt(s, 'D3', t, t, 3); t += 1000; fixAt(s, 'D3', t, t, 3);
  const before = s.g.status(t).spot; t += 6000;
  const m = fixAt(s, 'D3', t, t, 3);
  console.log('4. D2, two fixes at D3, 6 s dropout, ONE fix at D3: before', before, 'after', s.g.status(t).spot, '(moved on a single post-gap fix:', !!m, ')');
})();
// 5. sure stays true through a dropout while he sprints away (status keeps the last sure for lostMs = 6 s)
(function () {
  const s = setup(5); let t = s.T0 + s.tS * 1000;
  for (let k = 0; k < 10; k++) { t += 1000; fixAt(s, 'S1', t, t, 3); }
  const t1 = t + 5500; const st = s.g.status(t1);
  console.log('5. last fix at S1, 5.5 s later with no fix (he may be 100 ft away): spot', st.spot, 'sure', st.sure, 'gps', st.gps);
})();
// 6. backwards timestamps: phone clock steps back 3 s -> fixes dropped until it catches up
(function () {
  const s = setup(6); let t = s.T0 + s.tS * 1000;
  for (let k = 0; k < 5; k++) { t += 1000; fixAt(s, 'BASE', t, t, 3); }
  let used = 0; const tb = t - 3000; for (let k = 1; k <= 3; k++) { const n0 = s.g.raw.length; fixAt(s, 'D2', tb + k * 1000, t + k * 1000, 3); if (s.g.raw.length > n0) used++; }
  console.log('6. clock steps back 3 s: of the next 3 fixes,', used, 'were used');
})();
