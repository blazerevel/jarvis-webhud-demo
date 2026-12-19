// node /home/user/work/agentC/sim.js [--quick]
// Independent Monte Carlo of the v0.7 GPS magnet: calibration through the module's own hold flow, then several points per
// session with a drifting bias, breakout sprints, mid-point moves, jumps, dropouts, and different pre-horn behaviour.
'use strict';
const L = require('./lib.js');
const { G, F, W } = L;

function runScenario(fid, sc, sessions, seed0) {
  L.loadField(fid);
  const b = G.bases(F), bunkers = L.usBunkers();
  const agg = { holdSec: 0, holdRight: 0, holds: 0, holdEndRight: 0, settle: [], never: 0, sureSec: 0, sureWrong: 0, pts: 0, ptRight: 0, calFail: 0, baseRight: 0, baseSec: 0 };
  for (let s = 0; s < sessions; s++) {
    const r = L.rng(seed0 + s * 7919);
    const w = L.makeWorld(r), flip = sc.flip === undefined ? r() < 0.5 : sc.flip;
    w.hand = L.resolveHand(w, flip);
    const g = G.create(Object.assign({ F, W, flip }, sc.cfg || {}));
    const gp = L.makeGps(seed0 * 31 + s, sc.gps);
    const T0 = 1.7e12;
    const cal = L.calibrate(g, w, gp, T0, 0);
    if (cal.attempts < 0) { agg.calFail++; continue; }
    let tS = cal.tS + 60;
    if (sc.endB) { w.endB = true; if (sc.told) g.setFlip(!flip); }
    if (sc.shiftAfterCal) { gp.st.shiftE = sc.shiftAfterCal * Math.cos(r() * 6.283); gp.st.shiftN = Math.sqrt(sc.shiftAfterCal ** 2 - gp.st.shiftE ** 2) * (r() < 0.5 ? -1 : 1); }
    let pos = { x: b.us.x, y: b.us.y };
    const P = sc.points || 5;
    for (let p = 0; p < P; p++) {
      tS += Math.round(60 + r() * 120);                     // time between points (bias drifts)
      // where he stands at the start
      let sx = b.us.x, sy = b.us.y;
      if (sc.startBox) { sx = b.us.x + (r() * 2 - 1) * sc.startBox; sy = b.us.y + r() * 3; }
      const msT = () => T0 + tS * 1000;
      const walkIn = sc.walkIn || 0;                        // seconds of walking in after the reset (1.3 m/s from the field)
      if (walkIn) {
        const ang = Math.PI * (0.2 + 0.6 * r()), d = walkIn * 4.3;
        const fx = sx + Math.cos(ang) * d * (r() < 0.5 ? -1 : 1), fy = sy - Math.sin(ang) * d;
        g.reset(msT());
        for (let k = 1; k <= walkIn; k++) { tS++; L.feed(g, w, gp, fx + (sx - fx) * k / walkIn, fy + (sy - fy) * k / walkIn, tS, T0); }
      } else g.reset(msT());
      const still = sc.still;
      for (let k = 0; k < still; k++) {
        tS++;
        let x = sx, y = sy;
        if (sc.fidget) { x += Math.sin(tS * 0.7) * sc.fidget; y += Math.cos(tS * 0.45) * sc.fidget * 0.5; }
        const o = L.feed(g, w, gp, x, y, tS, T0); agg.baseSec++; if (o.st.spot === 'BASE') agg.baseRight++;
      }
      // breakout: a bunker 2-4 s away at a sprint (21 ft/s)
      const cand = bunkers.filter((q) => { const d = Math.hypot(q.x - sx, q.y - sy); return d >= 42 && d <= 84; });
      const A = cand[Math.floor(r() * cand.length)];
      const nb = bunkers.filter((q) => q !== A && Math.hypot(q.x - A.x, q.y - A.y) >= 15 && Math.hypot(q.x - A.x, q.y - A.y) <= 60);
      const B = nb[Math.floor(r() * nb.length)];
      const legs = [[A, 21, 12 + Math.floor(r() * 14)], [B, 15, 12 + Math.floor(r() * 14)]];
      let fx = sx, fy = sy, ptOk = true;
      for (const [T, speed, hold] of legs) {
        const d = Math.hypot(T.x - fx, T.y - fy), n = Math.max(1, Math.round(d / speed));
        for (let k = 1; k <= n; k++) { tS++; L.feed(g, w, gp, fx + (T.x - fx) * k / n, fy + (T.y - fy) * k / n, tS, T0); }
        let settled = -1, last = null;
        for (let k = 0; k < hold; k++) {
          tS++;
          const o = L.feed(g, w, gp, T.x + (r() - 0.5) * 2, T.y + (r() - 0.5) * 2, tS, T0);
          const right = o.st.spot === T.name;
          agg.holdSec++; if (right) agg.holdRight++;
          if (right && settled < 0) settled = k + 1;
          if (o.st.sure) { agg.sureSec++; if (!right) agg.sureWrong++; }
          if (sc.onSec) sc.onSec({ g, st: o.st, T, k, hold, right, fid, gp, w, err: o.err });
          last = right;
        }
        agg.holds++; if (last) agg.holdEndRight++; else ptOk = false;
        if (settled < 0) agg.never++; else agg.settle.push(settled);
        fx = T.x; fy = T.y;
      }
      agg.pts++; if (ptOk) agg.ptRight++;
      // walk back to base (between points, fixes keep coming)
      const back = Math.round(Math.hypot(fx - b.us.x, fy - b.us.y) / 4.3);
      for (let k = 1; k <= back; k++) { tS++; L.feed(g, w, gp, fx + (b.us.x - fx) * k / back, fy + (b.us.y - fy) * k / back, tS, T0); }
    }
  }
  const med = (a) => { const q = a.slice().sort((x, y) => x - y); return q.length ? q[q.length >> 1] : NaN; };
  const p90 = (a) => { const q = a.slice().sort((x, y) => x - y); return q.length ? q[Math.floor(q.length * 0.9)] : NaN; };
  return {
    timeRight: agg.holdSec ? agg.holdRight / agg.holdSec : NaN,
    holdEnd: agg.holds ? agg.holdEndRight / agg.holds : NaN,
    pointBoth: agg.pts ? agg.ptRight / agg.pts : NaN,
    settleMed: med(agg.settle), settleP90: p90(agg.settle), neverPct: agg.holds ? agg.never / agg.holds : NaN,
    sureShare: agg.holdSec ? agg.sureSec / agg.holdSec : NaN,
    sureWrongOfAll: agg.holdSec ? agg.sureWrong / agg.holdSec : NaN,
    wrongGivenSure: agg.sureSec ? agg.sureWrong / agg.sureSec : NaN,
    baseHeld: agg.baseSec ? agg.baseRight / agg.baseSec : NaN,
    calFail: agg.calFail
  };
}

module.exports = { runScenario };
if (require.main !== module) return;
const quick = process.argv.includes('--quick');
const N = quick ? 20 : 60;
const NOJ = { jumpP: 0, jumpM: [15, 30], jumpDur: [1, 1], dropP: 0, dropDur: [3, 10] };
const REALJ = { jumpP: 0.01, jumpM: [15, 30], jumpDur: [1, 5], dropP: 0.01, dropDur: [3, 10] };
const S = [];
// Builder-like replica: white + single-fix jumps 3 %, constant shift after calibration, exactly on BASE 8 s.
S.push(['REPL 2m white, 3m shift, still 8s', { gps: Object.assign({}, NOJ, { sig: 2, jumpP: 0.03, jumpM: [15, 35] }), shiftAfterCal: 3, still: 8 }]);
S.push(['REPL 2m white, 5m shift, still 8s', { gps: Object.assign({}, NOJ, { sig: 2, jumpP: 0.03, jumpM: [15, 35] }), shiftAfterCal: 5, still: 8 }]);
S.push(['REPL 3.5m white, 4m shift, still 8s', { gps: Object.assign({}, NOJ, { sig: 3.5, jumpP: 0.03, jumpM: [15, 35] }), shiftAfterCal: 4, still: 8 }]);
S.push(['REPL 2m, 3m shift, re-zero OFF', { gps: Object.assign({}, NOJ, { sig: 2, jumpP: 0.03, jumpM: [15, 35] }), shiftAfterCal: 3, still: 8, cfg: { zeroMax: -1 } }]);
// Realistic
for (const sig of [2, 3.5, 5]) {
  S.push([`white ${sig}m + drift 2.5m, still 8s`, { gps: Object.assign({}, NOJ, { sig, biasSig: 2.5, biasTau: 300 }), still: 8 }]);
}
S.push(['3.5m + drift, still 8s, re-zero OFF', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 8, cfg: { zeroMax: -1 } }]);
for (const st of [0, 2, 8]) S.push([`3.5m + drift, still ${st}s, start-box +-12ft`, { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: st, startBox: 12 }]);
S.push(['3.5m + drift, still 8s, start-box +-12ft, re-zero OFF', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 8, startBox: 12, cfg: { zeroMax: -1 } }]);
S.push(['2m, no drift, still 8s, start-box +-12ft', { gps: Object.assign({}, NOJ, { sig: 2 }), still: 8, startBox: 12 }]);
S.push(['2m, no drift, still 8s, start-box, re-zero OFF', { gps: Object.assign({}, NOJ, { sig: 2 }), still: 8, startBox: 12, cfg: { zeroMax: -1 } }]);
S.push(['3.5m + drift, fidget 8ft for 8s', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 8, fidget: 8 }]);
S.push(['3.5m + drift, reset while walking in 15s, still 0', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 0, walkIn: 15 }]);
for (const st of [2, 8]) S.push([`2m, ends switched, HUD NOT told, still ${st}s`, { gps: Object.assign({}, NOJ, { sig: 2 }), still: st, endB: true }]);
S.push(['2m, ends switched, HUD told', { gps: Object.assign({}, NOJ, { sig: 2 }), still: 8, endB: true, told: true }]);
S.push(['3.5m + drift + jumps + drops, honest acc', { gps: Object.assign({}, REALJ, { sig: 3.5, biasSig: 2.5, accMode: 'honest' }), still: 8, startBox: 8 }]);
S.push(['3.5m + drift + jumps + drops, LYING acc 3-6m', { gps: Object.assign({}, REALJ, { sig: 3.5, biasSig: 2.5, accMode: 'liar' }), still: 8, startBox: 8 }]);
S.push(['5m + drift 3m + jumps + drops, lying acc', { gps: Object.assign({}, REALJ, { sig: 5, biasSig: 3, accMode: 'liar' }), still: 2, startBox: 8 }]);

const pc = (v) => isNaN(v) ? '  -  ' : (Math.round(v * 1000) / 10).toFixed(1).padStart(5) + '%';
console.log('scenario'.padEnd(52) + 'field  timeRt holdEnd ptBoth  settle(med/p90) never  sureShr sureWrg P(wrong|sure) calFail');
for (const [name, sc] of S) for (const fid of ['maui', 'sunol']) {
  const m = runScenario(fid, sc, N, 1000 + name.length * 13);
  console.log(name.padEnd(52) + fid.padEnd(6) + ' ' + pc(m.timeRight) + ' ' + pc(m.holdEnd) + ' ' + pc(m.pointBoth) + '   ' + String(m.settleMed).padStart(3) + 's/' + String(m.settleP90).padStart(3) + 's    ' + pc(m.neverPct) + ' ' + pc(m.sureShare) + ' ' + pc(m.sureWrongOfAll) + ' ' + pc(m.wrongGivenSure) + '  ' + m.calFail);
}
