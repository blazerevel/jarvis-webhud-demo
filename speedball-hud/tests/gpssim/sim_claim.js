// Voice claim "I'm in X" (X is true) then 60 s standing still at X with realistic GPS. How often and how soon does GPS
// move him off X? node sim_claim.js
'use strict';
const L = require('./lib.js'); const { G, F, W } = L;
const NOJ = { jumpP: 0, jumpM: [15, 30], jumpDur: [1, 1], dropP: 0, dropDur: [3, 10] };
const REALJ = { jumpP: 0.01, jumpM: [15, 30], jumpDur: [1, 5], dropP: 0.01, dropDur: [3, 10] };
const rows = [['2m + drift 2.5m', Object.assign({}, NOJ, { sig: 2, biasSig: 2.5 })], ['3.5m + drift 2.5m', Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 })],
  ['3.5m + drift + jumps/drops, lying acc', Object.assign({}, REALJ, { sig: 3.5, biasSig: 2.5, accMode: 'liar' })]];
for (const fid of ['maui', 'sunol']) {
  L.loadField(fid);
  const list = L.usBunkers().filter((s) => s.name !== 'HOME');
  for (const [label, go] of rows) {
    let n = 0, lost15 = 0, lost60 = 0, times = [], sureWrong = 0, sec = 0;
    for (let s = 0; s < 40; s++) {
      const r = L.rng(500 + s), w = L.makeWorld(r); w.hand = L.resolveHand(w, s % 2 === 1);
      const g = G.create({ F, W, flip: s % 2 === 1 }), gp = L.makeGps(900 + s, go), T0 = 1.7e12;
      let tS = L.calibrate(g, w, gp, T0, 0).tS + 120;
      for (let p = 0; p < 6; p++) {
        const X = list[Math.floor(r() * list.length)];
        tS += 90; g.reset(T0 + tS * 1000);
        for (let k = 0; k < 4; k++) { tS++; L.feed(g, w, gp, X.x, X.y, tS, T0); }    // already there (he ran in)
        g.override(X.name, T0 + tS * 1000); n++;
        let first = -1;
        for (let k = 1; k <= 60; k++) {
          tS++; const st = L.feed(g, w, gp, X.x, X.y, tS, T0).st; sec++;
          if (st.spot !== X.name) { if (first < 0) first = k; if (st.sure) sureWrong++; }
        }
        if (first >= 0) { if (first <= 15) lost15++; lost60++; times.push(first); }
      }
    }
    times.sort((a, b) => a - b);
    console.log(fid.padEnd(6), label.padEnd(40), 'claims', n, '| moved off within 15 s', (100 * lost15 / n).toFixed(0) + '%', '| within 60 s', (100 * lost60 / n).toFixed(0) + '%', '| median time', times.length ? times[times.length >> 1] + ' s' : '-', '| sure&wrong', (100 * sureWrong / sec).toFixed(1) + '% of s');
  }
}
