// Simulator for the GPS magnet (from the v0.7 review, agentC). Uses this checkout's public/ (or GPS_PUB).
'use strict';
const path = require('path');
const PUB = process.env.GPS_PUB || path.join(__dirname, '..', '..', 'public');
global.window = global.window || {};
require(path.join(PUB, 'field.js'));
const F = global.window.FIELD;
const W = require(path.join(PUB, 'walkmap.js'));
const G = require(path.join(PUB, 'gpsmagnet.js'));
const FIELDS = require(path.join(PUB, 'fields.js'));
const FT = 0.3048;

function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function gauss(r) { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

// A world: the field lies somewhere, rotated; my own mapping field feet -> metres east/north -> lat/lon.
// hand = +1/-1 is which way field x+ points; resolved by probing so flip=false is consistent with the module.
function makeWorld(r) {
  const origin = { lat: 20.8 + r() * 0.2, lon: -156.4 + r() * 0.2 };
  return { origin, ox: (r() - 0.5) * 300, oy: (r() - 0.5) * 300, th: r() * 2 * Math.PI, hand: 1, endB: false };
}
function fieldToEN(w, x, y) {
  // endB: the teams switched ends. The dorito side stays the same real side, so a spot (x, y) as seen from the new end
  // is the real ground point (x, -y) of the old end's frame (a mirror across the 50, as the builder's own test assumes).
  if (w.endB) { y = -y; }
  const a = x * FT * w.hand, b = y * FT, c = Math.cos(w.th), s = Math.sin(w.th);
  return { e: w.ox + a * c - b * s, n: w.oy + a * s + b * c };
}
function enToGeo(w, e, n) { return W.unproject(w.origin, e, n); }

// GPS error process, metres. opts: sig (white, per axis), biasSig (steady-state per axis of a Gauss-Markov drift),
// biasTau (s), jumpP (per s, start of a multipath episode), jumpM [lo,hi], jumpDur [lo,hi] s, dropP (per s), dropDur [lo,hi],
// accMode: 'honest' (1.5 sig, x3 during a jump) | 'liar' (always 3-6 m) | 'mixed'
function makeGps(seed, o) {
  const r = rng(seed);
  const st = { be: o.biasSig ? gauss(r) * o.biasSig : 0, bn: o.biasSig ? gauss(r) * o.biasSig : 0, jumpUntil: -1, je: 0, jn: 0, dropUntil: -1, lastT: null, shiftE: 0, shiftN: 0 };
  return {
    st, doppler: o.doppler || 0, rnd: r,
    // advance to time t (s, integer steps) and return the error or null (dropout)
    sample(tS, noDrop) {
      if (st.lastT !== null && o.biasSig) {
        const dt = tS - st.lastT, a = Math.exp(-dt / (o.biasTau || 300)), q = o.biasSig * Math.sqrt(1 - a * a);
        st.be = st.be * a + gauss(r) * q; st.bn = st.bn * a + gauss(r) * q;
      }
      st.lastT = tS;
      if (!noDrop && tS >= st.dropUntil && o.dropP && r() < o.dropP) st.dropUntil = tS + (o.dropDur[0] + r() * (o.dropDur[1] - o.dropDur[0]));
      if (!noDrop && tS < st.dropUntil) return null;
      if (tS >= st.jumpUntil && o.jumpP && r() < o.jumpP) {
        const ang = r() * 2 * Math.PI, d = o.jumpM[0] + r() * (o.jumpM[1] - o.jumpM[0]);
        st.je = Math.cos(ang) * d; st.jn = Math.sin(ang) * d; st.jumpUntil = tS + Math.round(o.jumpDur[0] + r() * (o.jumpDur[1] - o.jumpDur[0]));
      }
      const jumping = tS < st.jumpUntil;
      let e = gauss(r) * o.sig + st.be + st.shiftE, n = gauss(r) * o.sig + st.bn + st.shiftN;
      if (jumping) { e += st.je; n += st.jn; }
      let acc;
      const mode = o.accMode || 'honest';
      if (mode === 'liar' || (mode === 'mixed' && r() < 0.5)) acc = 3 + r() * 3;
      else acc = Math.max(2, 1.5 * o.sig * (0.8 + 0.4 * r())) * (jumping ? 3 : 1);
      return { e, n, acc, jumping };
    }
  };
}

function loadField(fid) { F.load(FIELDS[fid].layout); return F; }
function spot(name) { return F.SPOTS.find((s) => s.name === name); }
function usBunkers() { return F.SPOTS.filter((s) => s.side === 'us' && s.name !== 'BASE'); }

// feed one fix at true field position (x,y) feet, time tS seconds; returns status
function feed(g, w, gp, x, y, tS, T0, extra) {
  const err = gp.sample(tS, extra && extra.noDrop);
  const tMs = T0 + tS * 1000;
  // gps option doppler (m/s): the phone also reports its speed, the true speed plus this much noise (v0.7.4 addition)
  let speed;
  if (gp.doppler && gp.rnd) { const s0 = gp.st; speed = s0.px === undefined || tS <= s0.pt ? 0 : Math.hypot(x - s0.px, y - s0.py) * FT / (tS - s0.pt); speed = Math.abs(speed + gauss(gp.rnd) * gp.doppler); s0.px = x; s0.py = y; s0.pt = tS; }
  if (err) {
    const p = fieldToEN(w, x, y), q = enToGeo(w, p.e + err.e, p.n + err.n), f = { lat: q.lat, lon: q.lon, acc: err.acc, t: tMs };
    if (speed !== undefined) f.speed = speed;
    g.fix(f, tMs);
  }
  return { st: g.status(tMs), err };
}

// Resolve handedness: calibrate with no noise and check a test point maps back to the right x sign.
function resolveHand(w, flip) {
  for (const hand of [1, -1]) {
    w.hand = hand;
    const g = G.create({ F, W, flip });
    const b = G.bases(F);
    const o = w.origin;
    const pu = fieldToEN(w, b.us.x, b.us.y), pt = fieldToEN(w, b.them.x, b.them.y);
    // calibrate() is pure: stops are in metres on the plane of origin
    const gu = enToGeo(w, pu.e, pu.n), gt = enToGeo(w, pt.e, pt.n);
    const origin = gu, A = W.project(origin, gu.lat, gu.lon), B = W.project(origin, gt.lat, gt.lon);
    const c = G.calibrate({ e: A.e, n: A.n, acc: 3 }, { e: B.e, n: B.n, acc: 3 }, origin, flip, { F });
    g.load(c.cal);
    const q = fieldToEN(w, 40, 20), qq = enToGeo(w, q.e, q.n), f = g.toField(qq.lat, qq.lon);
    if (Math.abs(f.x - 40) < 0.5 && Math.abs(f.y - 20) < 0.5) return hand;
  }
  throw new Error('no handedness fits');
}

// Calibrate through the module's own hold flow with the noise process (stands exactly on each base for 12 s).
function calibrate(g, w, gp, T0, tS) {
  const b = G.bases(F);
  for (let attempt = 0; attempt < 4; attempt++) {
    g.calStart();
    let ok = true;
    for (const which of ['us', 'them']) {
      const at = which === 'us' ? b.us : b.them;
      for (let k = 0; k < 3; k++) { tS++; feed(g, w, gp, at.x, at.y, tS, T0, { noDrop: true }); g.calTick(T0 + tS * 1000); }
      g.calBegin(which, T0 + tS * 1000);
      let res = null;
      for (let k = 0; k < 40; k++) { tS++; feed(g, w, gp, at.x, at.y, tS, T0, { noDrop: true }); res = g.calTick(T0 + tS * 1000); if (res.done) break; }
      if (!res || !res.ok) { ok = false; break; }
      if (which === 'us') tS += 30;               // walk to the other end
    }
    if (ok && g.cal) return { tS, attempts: attempt + 1 };
    tS += 10;
  }
  return { tS, attempts: -1 };
}

module.exports = { F, W, G, FIELDS, FT, rng, gauss, makeWorld, fieldToEN, enToGeo, makeGps, loadField, spot, usBunkers, feed, resolveHand, calibrate };
