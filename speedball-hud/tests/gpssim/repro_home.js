// HOME sits 3.5 ft in front of BASE: with the phone's +-figure >= ~3.1 m the marker can never go BASE -> HOME.
// node repro_home.js   (perfect GPS, he stands exactly at HOME for 60 s after the reset)
'use strict';
const L = require('./lib.js'); const { G, F, W } = L;
for (const fid of ['maui', 'sunol']) {
  L.loadField(fid);
  for (const acc of [2, 3, 3.2, 4, 5]) {
    const r = L.rng(3), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
    const gp = { st: {}, sample: () => ({ e: 0, n: 0, acc }) };
    const T0 = 1.7e12, g = G.create({ F, W, flip: false }); let tS = L.calibrate(g, w, gp, T0, 0).tS + 10;
    g.reset(T0 + tS * 1000); const h = L.spot('HOME');
    let spots = {};
    for (let k = 0; k < 60; k++) { tS++; const o = L.feed(g, w, gp, h.x, h.y, tS, T0); spots[o.st.spot] = (spots[o.st.spot] || 0) + 1; }
    console.log(fid, 'acc', acc, 'm: marker over 60 s at HOME:', JSON.stringify(spots), 'BASE-HOME', Math.hypot(h.x - G.bases(F).us.x, h.y - G.bases(F).us.y).toFixed(1), 'ft');
  }
}
