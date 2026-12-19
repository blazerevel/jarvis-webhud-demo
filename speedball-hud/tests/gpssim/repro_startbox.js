// The re-zero takes where he stands in the start box for GPS drift. Perfect GPS (no error at all, acc 3 m):
// he stands dx ft left/right of the base centre for 8 s, then goes to each of our bunkers in turn (a new point each).
// node repro_startbox.js
'use strict';
const L = require('./lib.js'); const { G, F, W } = L;
for (const fid of ['maui', 'sunol']) {
  L.loadField(fid);
  const b = G.bases(F), list = L.usBunkers().filter((s) => s.name !== 'HOME');
  for (const dx of [0, 6, 10, 15, -15]) {
    const r = L.rng(11), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
    const gp = { st: {}, sample: () => ({ e: 0, n: 0, acc: 3 }) };
    const T0 = 1.7e12, g = G.create({ F, W, flip: false }); let tS = L.calibrate(g, w, gp, T0, 0).tS + 10;
    let wrong = [], gap = null, sureWrong = 0;
    for (const T of list) {
      tS += 30; g.reset(T0 + tS * 1000);
      for (let k = 0; k < 8; k++) { tS++; L.feed(g, w, gp, b.us.x + dx, b.us.y, tS, T0); }
      gap = g.status(T0 + tS * 1000).gapFt;
      const n = Math.max(1, Math.round(Math.hypot(T.x - b.us.x - dx, T.y - b.us.y) / 21));
      for (let k = 1; k <= n; k++) { tS++; L.feed(g, w, gp, b.us.x + dx + (T.x - b.us.x - dx) * k / n, b.us.y + (T.y - b.us.y) * k / n, tS, T0); }
      let st; for (let k = 0; k < 15; k++) { tS++; st = L.feed(g, w, gp, T.x, T.y, tS, T0).st; }
      if (st.spot !== T.name) { wrong.push(T.name + '->' + st.spot); if (st.sure) sureWrong++; }
    }
    console.log(fid, 'start ' + dx + ' ft off centre: learnt gap', gap, 'ft; wrong after 15 s at', wrong.length + '/' + list.length, 'bunkers (sure=true on', sureWrong + ')', wrong.join(' '));
  }
}
