/* GPS magnet (public/gpsmagnet.js): his marker follows his phone's GPS from bunker to bunker.
   node tests/test_gpsmagnet.js

   NO PHONE, GLASSES OR FIELD WAS USED. Every walk below is simulated: a player stands at and runs between the spots of
   the Maui and Sunol true-size maps (public/fields.js), and a model of GPS error is added to where he really is:
     white   independent per axis, sigma 2 to 5 m, one fix a second; the phone claims +-1.5 sigma
     jumps   now and then a single fix lands 15 to 35 m off
     wander  (some rows) a slow drift of up to ~2 m on top
   The calibration is simulated the same way: he holds still on each base and the same noise is added.
   The last section drives the real hud.html in the lens harness's fake browser with a fake GPS, when @napi-rs/canvas
   can be found (NODE_PATH=/path/to/node_modules), and is skipped otherwise. */
'use strict';
var fs = require('fs'), path = require('path');
var PUB = path.join(__dirname, '..', 'public');
var W = require(path.join(PUB, 'walkmap.js'));
var G = require(path.join(PUB, 'gpsmagnet.js'));
var FIELDS = require(path.join(PUB, 'fields.js'));
var FT = W.FT;
function loadField() {
  var win = {}, mod = { exports: {} };
  new Function('window', 'module', fs.readFileSync(path.join(PUB, 'field.js'), 'utf8'))(win, mod);
  return win.FIELD || mod.exports;
}
var F = loadField();

var fails = 0, total = 0;
function check(name, ok, detail) {
  total++; if (!ok) fails++;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined && detail !== '' ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
}
function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(r) { var u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function spot(name) { return F.SPOTS.filter(function (s) { return s.name === name; })[0]; }
function usSpots() { return F.SPOTS.filter(function (s) { return s.side === 'us'; }); }
function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : NaN; }
function pct(a, p) { var b = a.slice().sort(function (x, y) { return x - y; }); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : NaN; }

// ---------- the world: a real field somewhere, pointing some way ----------
// flipReal: the snake really is on his right when he faces their base from the end called "A" (where he calibrates).
// lenK: the real field is this much longer than the map (1 = the map is right).
function world(seed, flipReal, lenK) {
  var r = rng(seed * 7919 + 13), o = { lat: 37.55 + r() * 0.01, lon: -121.95 + r() * 0.01 };
  return { origin: o, ox: (r() - 0.5) * 200, oy: (r() - 0.5) * 200, theta: r() * 2 * Math.PI, h: flipReal ? -1 : 1, lenK: lenK || 1, endB: false };
}
// field feet as seen from the end he plays at now -> lat, lon. endB: he plays from the other end (the teams switched):
// the field is a mirror image across the 50, so the dorito side is the same real side, and only y turns round.
function geo(w, x, y) {
  var X = x, Y = (w.endB ? -y : y) * w.lenK, xp = X * FT / w.h, yp = Y * FT, cs = Math.cos(w.theta), sn = Math.sin(w.theta);
  var e = w.ox + yp * cs - xp * sn, n = w.oy + yp * sn + xp * cs;
  return W.unproject(w.origin, e, n);
}
// A GPS model: next(x, y, t) -> a fix.
function gps(seed, sig, opt) {
  opt = opt || {};
  var r = rng(seed), we = 0, wn = 0, jump = opt.jump == null ? 0.03 : opt.jump, wander = opt.wander || 0;
  return function (w, x, y, t) {
    var p = geo(w, x, y), a = W.project(w.origin, p.lat, p.lon), de = gauss(r) * sig, dn = gauss(r) * sig, acc = 1.5 * sig;
    if (wander) { we = we * 0.98 + gauss(r) * wander * 0.2; wn = wn * 0.98 + gauss(r) * wander * 0.2; de += we; dn += wn; }
    if (opt.shift && t >= opt.shift.after) { de += opt.shift.e; dn += opt.shift.n; }      // v0.7: the whole fix moves after calibration
    if (r() < jump) { var ang = r() * 2 * Math.PI, d = 15 + r() * 20; de += Math.cos(ang) * d; dn += Math.sin(ang) * d; }
    var q = W.unproject(w.origin, a.e + de, a.n + dn);
    return { lat: q.lat, lon: q.lon, acc: opt.acc || acc, t: t };
  };
}
// Calibrate: stand on our base (spot BASE) then their base, holding still; taps 2 s after arriving.
function calibrate(g, w, noise, t0, opt) {
  opt = opt || {};
  var t = t0, res = null, which, b = G.bases(F), stand = { us: [b.us.x, b.us.y], them: [b.them.x, b.them.y] };
  ['us', 'them'].forEach(function (k) {
    if (res && res.done && res.ok === false && res.next === undefined) return;
    which = k;
    var at = (opt.stand && opt.stand[k]) || stand[k];
    g.calBegin(k, t);
    for (var i = 0; i < 40; i++) {
      t += 1000;
      g.fix(noise(w, at[0], at[1], t), t);
      res = g.calTick(t);
      if (res.done) break;
    }
    t += 20000;                                                   // the walk to the other base
  });
  return { res: res, t: t };
}
// Walk from spot to spot: [name, standMs] ... with a run in between at speed ft/s. Returns the marker's history.
function play(g, w, noise, t0, plan, speed) {
  var t = t0, hist = [], at = spot(plan[0][0]), arrivals = [], i, k, seg, n, ax, ay;
  function sample(x, y) { t += 1000; var s = g.fix(noise(w, x, y, t), t); var st = g.status(t); hist.push({ t: t, spot: st.spot, x: x, y: y, moved: !!s }); }
  for (i = 0; i < plan.length; i++) {
    var to = spot(plan[i][0]);
    if (i) {
      var d = Math.hypot(to.x - at.x, to.y - at.y), dur = d / (speed || 18) * 1000;
      n = Math.max(1, Math.round(dur / 1000));
      for (k = 1; k <= n; k++) { seg = k / n; ax = at.x + (to.x - at.x) * seg; ay = at.y + (to.y - at.y) * seg; sample(ax, ay); }
    }
    arrivals.push({ name: to.name, t: t, until: t + plan[i][1] });
    for (k = 0; k < plan[i][1] / 1000; k++) sample(to.x, to.y);
    at = to;
  }
  return { hist: hist, arrivals: arrivals, t: t };
}
function switches(hist) { var out = []; for (var i = 1; i < hist.length; i++) if (hist[i].spot !== hist[i - 1].spot) out.push(hist[i].t); return out; }

// ---------- 1. the pure calibration ----------
['maui', 'sunol'].forEach(function (fid) {
  F.load(FIELDS[fid].layout);
  var b = G.bases(F), o = { lat: 37.5, lon: -122 }, L = b.len * FT;
  check(fid + ': the map has both base spots, ' + Math.round(b.len) + ' ft apart (F.LENGTH ' + F.LENGTH + ' minus 3 ft at each end)', Math.abs(b.len - (F.LENGTH - 6)) < 0.01);
  var ok = G.calibrate({ e: 0, n: L / 2, acc: 4 }, { e: 0, n: -L / 2, acc: 4 }, o, false, { F: F });
  check(fid + ': two good stops the right distance apart make a calibration', ok.ok && ok.cal && Math.abs(ok.ratio - 1) < 1e-9, ok.why);
  var short = G.calibrate({ e: 0, n: L * 0.35, acc: 4 }, { e: 0, n: -L * 0.35, acc: 4 }, o, false, { F: F });
  check(fid + ': bases measured 30 % short are refused', !short.ok && /LENGTH OFF 30%/.test(short.why), short.why);
  var long = G.calibrate({ e: 0, n: L * 0.65, acc: 4 }, { e: 0, n: -L * 0.65, acc: 4 }, o, false, { F: F });
  check(fid + ': bases measured 30 % long are refused', !long.ok && /LENGTH OFF/.test(long.why), long.why);
  var near = G.calibrate({ e: 0, n: L * 0.6, acc: 4 }, { e: 0, n: -L * 0.6, acc: 4 }, o, false, { F: F });
  check(fid + ': 20 % long is still taken (the map may be a little off)', near.ok, near.why);
  var weak = G.calibrate({ e: 0, n: L / 2, acc: 22 }, { e: 0, n: -L / 2, acc: 4 }, o, false, { F: F });
  check(fid + ': a stop the phone rates at +-22 m is refused', !weak.ok && weak.why === 'GPS TOO WEAK', weak.why);
  var same = G.calibrate({ e: 1, n: 1, acc: 4 }, { e: 2, n: 1, acc: 4 }, o, false, { F: F });
  check(fid + ': both bases on one spot is refused', !same.ok && same.why === 'BASES TOO CLOSE', same.why);
  check(fid + ': a stored calibration is checked before use (junk, a missing stop)', !G.validCal(null) && !G.validCal({ v: 1 }) && !G.validCal({ v: 1, origin: o, us: { e: 0, n: 0 }, them: { e: NaN, n: 0 } }) && G.validCal(ok.cal));
  var gl = G.create({ F: F, W: W }), stretched = JSON.parse(JSON.stringify(ok.cal)); stretched.them.n *= 1.8;
  check(fid + ': a kept calibration that no longer fits the map (40 % off) is not loaded', gl.load(ok.cal) === true && G.create({ F: F, W: W }).load(stretched) === false);
});

// ---------- 2. calibration and play, simulated ----------
var ROUTES = {
  maui: [['BASE', 3000], ['S1', 8000], ['S2', 10000], ['S3', 8000], ['S5', 8000], ['S3', 6000], ['TEMPLE', 8000], ['D5', 8000], ['D4', 8000], ['D3', 8000], ['D2', 8000]],
  sunol: [['BASE', 3000], ['S2', 8000], ['S3', 10000], ['S5', 8000], ['S6', 8000], ['S4', 8000], ['D5', 8000], ['D4', 8000], ['D3', 8000], ['D2', 8000], ['D1', 8000]]
};
var HOLD = G.CFG.holdMs;
['maui', 'sunol'].forEach(function (fid) {
  F.load(FIELDS[fid].layout);
  var names = {}; usSpots().forEach(function (s) { names[s.name] = 1; });
  [[2, 'white 2 m'], [3.5, 'white 3.5 m'], [5, 'white 5 m'], [3.5, 'white 3.5 m + wander', { wander: 1.5 }]].forEach(function (row) {
    var sig = row[0], label = fid + ', ' + row[1], seeds = 30, lat = [], miss = 0, offSpot = 0, fast = 0, falseStill = 0, stillSec = 0, calFail = 0, arrivedOk = 0, arrivedN = 0;
    for (var seed = 1; seed <= seeds; seed++) {
      var w = world(seed, seed % 2 === 0), noise = gps(seed * 31 + Math.round(sig * 10), sig, row[2]);
      var g = G.create({ F: F, W: W, flip: w.h === -1 });
      var c = calibrate(g, w, noise, 1e12);
      if (!c.res || !c.res.cal) { calFail++; continue; }
      g.reset();
      var p = play(g, w, noise, c.t, ROUTES[fid], 18);
      p.hist.forEach(function (h) { if (!names[h.spot]) offSpot++; });
      var sw = switches(p.hist), prev = c.t;
      sw.forEach(function (t) { if (t - prev < HOLD) fast++; prev = t; });
      // follows: how long after he arrives the marker is on the bunker he is at
      p.arrivals.slice(1).forEach(function (a) {
        arrivedN++;
        var on = p.hist.filter(function (h) { return h.t >= a.t - 3000 && h.t <= a.until && h.spot === a.name; })[0];
        if (!on) { miss++; return; }
        arrivedOk++; lat.push(Math.max(0, on.t - a.t) / 1000);
        // standing still after the marker reached him: any switch away is a false one
        var still = p.hist.filter(function (h) { return h.t > on.t && h.t <= a.until; });
        stillSec += still.length;
        for (var i = 1; i < still.length; i++) if (still[i].spot !== still[i - 1].spot) falseStill++;
      });
    }
    var info = { seeds: seeds, calFailed: calFail, arrivals: arrivedN, reached: arrivedOk, medianS: median(lat), p90S: pct(lat, 0.9), falseSwitchesPerMin: Math.round(falseStill / Math.max(1, stillSec) * 60 * 100) / 100 };
    console.log('      ' + label + ': ' + JSON.stringify(info));
    check(label + ': the marker is always on one of our bunkers or the base, never in open field', offSpot === 0, offSpot);
    check(label + ': it never moves twice within the hold (' + HOLD + ' ms)', fast === 0, fast);
    check(label + ': calibration was made in every walk', calFail === 0, calFail);
    var reach = arrivedOk / arrivedN;
    if (sig <= 2) {
      check(label + ': it follows a run to the next bunker, median 2 to 4 s after he gets there', info.medianS >= 1 && info.medianS <= 4, info.medianS);
      check(label + ': and is on the right bunker within his 8 s stay in at least 85 % of runs', reach >= 0.85, Math.round(reach * 100) + '%');
      check(label + ': standing still it jumps to a wrong bunker less than once a minute', info.falseSwitchesPerMin < 1, info.falseSwitchesPerMin);
    } else {
      // Not a goal, a floor: 3.5 to 5 m of error is as wide as the gap between most bunkers, so no filter gets these right.
      // The numbers are printed above; the floor only catches a change that makes them worse.
      var floor = sig >= 5 ? 0.3 : 0.5;
      check(label + ': (floor, not a goal) right bunker within his 8 s stay in at least ' + Math.round(floor * 100) + ' % of runs, median follow at most 4 s', reach >= floor && info.medianS <= 4, Math.round(reach * 100) + '%, ' + info.medianS + ' s');
    }
  });
});

// ---------- 3. one walk, step by step ----------
F.load(FIELDS.maui.layout);
(function () {
  var w = world(5, false), noise = gps(77, 2.5, { jump: 0 }), g = G.create({ F: F, W: W, flip: false });
  check('before calibration nothing moves and the lens is told so', g.fix(noise(w, 40, 65, 1000), 1000) === null && g.status(1000).calibrated === false && g.status(1000).spot === 'BASE');
  var c = calibrate(g, w, noise, 1e12), t = c.t;
  check('calibrated from two held stops', !!(c.res && c.res.cal), c.res);
  var p = play(g, w, noise, t, [['BASE', 2000], ['D2', 12000]], 18); t = p.t;
  check('a run to D2 puts the marker on D2', g.status(t).spot === 'D2', g.status(t).spot);
  check('reset() at the start of a point puts it on the base', g.reset().name === 'BASE' && g.status(t).spot === 'BASE');
  // a callout: "I'm in S1" while GPS also says S1 (he is there): it stays on S1
  p = play(g, w, noise, t, [['BASE', 1000], ['S1', 4000]], 18); t = p.t;
  g.override('S1');
  p = play(g, w, noise, t, [['S1', 20000]], 18); t = p.t;
  check('a callout to the bunker he is at holds for 20 s of GPS at 2.5 m', p.hist.every(function (h) { return h.spot === 'S1'; }), switches(p.hist).length);
  // a callout to S2 while he really is at S1 (31 ft away): v0.7.4, his callout wins: GPS does not take him back while it
  // is not clearly and steadily far (12 m) from S2. (v0.7 asserted that GPS took him back after one hold.)
  var tc = t; g.override('S2');
  p = play(g, w, noise, t, [['S1', 10000]], 18); t = p.t;
  check('a callout to S2 while GPS says S1, 31 ft away: his callout holds, GPS does not move him back (v0.7.4)', p.hist.every(function (h) { return h.spot === 'S2'; }), switches(p.hist).length);
  // weak and stale fixes move nothing
  var before = g.status(t).spot, f = noise(w, 40, 65, t + 1000); f.acc = 25;
  check('a fix rated worse than +-15 m moves nothing and reads "poor"', g.fix(f, t + 1000) === null && g.status(t + 1000).gps === 'poor' && g.status(t + 1000).spot === before);
  var old = noise(w, 40, 65, t + 1500);
  check('a fix taken 6 s before it arrived is dropped', g.fix(old, t + 7500) === null && g.status(t + 7500).spot === before);
  var good = noise(w, 0, 85, t + 9000); g.fix(good, t + 9000);
  check('the same fix again, or one out of order, is dropped', g.fix(good, t + 9100) === null && g.fix(noise(w, 0, 85, t + 8000), t + 9200) === null);
  check('no fix for 6 s: "none"', g.status(t + 16000).gps === 'none');
  // a GPS jump of 30 m for one fix does not move him
  g.override('S1'); t += 20000;
  var jumpy = gps(99, 2, { jump: 0 }), hist = [];
  for (var i = 0; i < 12; i++) {
    t += 1000;
    var fx = jumpy(w, spot('S1').x, spot('S1').y, t);
    if (i === 5) { var q = W.project(w.origin, fx.lat, fx.lon), u = W.unproject(w.origin, q.e + 30, q.n); fx.lat = u.lat; fx.lon = u.lon; }
    g.fix(fx, t); hist.push(g.status(t).spot);
  }
  check('one fix 30 m off does not move the marker', hist.every(function (s) { return s === 'S1'; }), hist.join(','));
})();

// ---------- 4. sides: flip, switched ends, the mirror fallback ----------
['maui', 'sunol'].forEach(function (fid) {
  F.load(FIELDS[fid].layout);
  var snakeRun = fid === 'maui' ? [['BASE', 2000], ['S1', 8000], ['S2', 10000]] : [['BASE', 2000], ['S2', 8000], ['S3', 10000]];
  var doritoRun = fid === 'maui' ? [['BASE', 2000], ['D2', 10000]] : [['BASE', 2000], ['D2', 10000]];
  function endsOn(p) { return p.hist[p.hist.length - 1].spot; }
  function onSnake(n) { return /^S\d+$/.test(n); }      // which side, not which bunker: that is what these checks are about
  // snake on his right (flip true) at calibration
  var w = world(11, true), noise = gps(5, 2, { jump: 0 }), g = G.create({ F: F, W: W, flip: true }), c = calibrate(g, w, noise, 1e12), t = c.t, p;
  check(fid + ': snake on his right (flip): a run up the snake ends on the snake', (p = play(g, w, noise, t, snakeRun, 18), onSnake(endsOn(p))), endsOn(p)); t = p.t;
  // the teams switch ends; the HUD is told (flip changes); he walks to the other base (it is now his)
  g.reset(); w.endB = true; g.setFlip(false);
  p = play(g, w, noise, t + 30000, snakeRun, 18); t = p.t;
  check(fid + ': after "switch sides" a run up the snake from the other end ends on the snake', onSnake(endsOn(p)), endsOn(p));
  g.reset(); p = play(g, w, noise, t, doritoRun, 18); t = p.t;
  check(fid + ': ...and a run to the doritos ends on the doritos', /^D\d+$/.test(endsOn(p)), endsOn(p));
  // the teams switch back, but nobody tells the HUD: on the base marker at THEIR base for 2.5 s, the ends swap by themselves
  g.reset(); w.endB = false;
  var sw0 = g.status(t).swapped;
  p = play(g, w, noise, t + 30000, [['BASE', 6000]], 18); t = p.t;
  check(fid + ': ends switched without telling the HUD: standing on the base 6 s swaps them back, marker stays on BASE', g.status(t).swapped !== sw0 && p.hist.every(function (h) { return h.spot === 'BASE'; }), { swapped: g.status(t).swapped, events: g.takeEvents() });
  // (the HUD still has flip = false, so in its frame the snake is now on his left: the run is mirrored on the map, as the map is)
  // the mirror fallback: calibrated with the side setting the wrong way round
  var w2 = world(12, false), g2 = G.create({ F: F, W: W, flip: true }), c2 = calibrate(g2, w2, noise, 1e12), t2 = c2.t, p2;
  p2 = play(g2, w2, noise, t2, snakeRun, 18); t2 = p2.t;
  var wrong = endsOn(p2);
  g2.reset(); g2.setMirror(true);
  p2 = play(g2, w2, noise, t2, snakeRun, 18); t2 = p2.t;
  check(fid + ': side setting wrong at calibration: the run goes to the doritos (' + wrong + '); with the mirror fallback it ends on the snake', /^D/.test(wrong) && onSnake(endsOn(p2)), endsOn(p2));
  // a saved calibration, loaded from the other end, knows our base is the other stop
  var saved = g.calibration(), g3 = G.create({ F: F, W: W, flip: false, cal: saved });
  check(fid + ': a saved calibration is the same JSON back, and loads from the other end as switched', JSON.stringify(saved) === JSON.stringify(JSON.parse(JSON.stringify(saved))) && g3.status(0).calibrated && g3.status(0).swapped === true);
});

// ---------- 5. a field longer than its map: refused when it is off by more than 25 % ----------
F.load(FIELDS.sunol.layout);
(function () {
  var w = world(21, false, 1.4), noise = gps(8, 2, { jump: 0 }), g = G.create({ F: F, W: W, flip: false });
  var c = calibrate(g, w, noise, 1e12);
  check('sunol: bases 40 % further apart than on the map: the calibration is refused and nothing is kept', c.res && c.res.done && c.res.ok === false && /LENGTH OFF/.test(c.res.why) && !g.status(c.t).calibrated, c.res && c.res.why);
  var w2 = world(22, false, 1.1), g2 = G.create({ F: F, W: W, flip: false }), c2 = calibrate(g2, w2, noise, 1e12);
  check('sunol: 10 % further apart: taken, and the bases still land on the base spots', c2.res && c2.res.cal && Math.abs(c2.res.ratio - 1.1) < 0.08, c2.res && c2.res.ratio);
  var weakNoise = gps(9, 2, { jump: 0, acc: 20 }), g3 = G.create({ F: F, W: W }), c3 = calibrate(g3, world(23, false), weakNoise, 1e12);
  check('a calibration hold where the phone claims +-20 m is refused', c3.res && c3.res.done && c3.res.ok === false && !g3.status(c3.t).calibrated, c3.res && c3.res.why);
})();

// ---------- 5b. no fix at all after the tap (location refused, no signal): the hold ends, it does not wait for ever ----------
(function () {
  var g = G.create({ F: F, W: W, flip: false }), t = 1e12, r = null, i;
  g.calStart(); g.calBegin('us', t);
  for (i = 0; i < 14; i++) { t += 1000; r = g.calTick(t); }
  check('no GPS fix for 14 s after the tap: still holding, the lens can say NO GPS FIX YET', r && !r.done && r.why === 'NO GPS FIX YET', r);
  for (i = 0; i < 2; i++) { t += 1000; r = g.calTick(t); }
  check('no GPS fix for 16 s: the hold ends as NO GPS FIX, the same step waits for a new tap', r && r.done === true && r.ok === false && r.why === 'NO GPS FIX' && g.step === 'us' && !g.hold, r);
  t += 1000; g.calBegin('us', t);
  for (i = 0; i < 10; i++) { t += 1000; g.fix({ lat: 37.5 + i * 1e-7, lon: -121.9, acc: 3, t: t }, t); r = g.calTick(t); if (r.done) break; }
  check('...and a new tap with GPS back finishes that step normally', r && r.done && r.ok === true && r.next === 'them', r);
})();

// ---------- 5c. v0.7: a phone whose GPS has drifted since calibration; the re-zero at the base ----------
// A phone's error is mostly a slow drift. Here the whole fix moves 3 or 5 m (10 or 16 ft) some way after calibration,
// he waits 8 s on the base at the start of the point (a ref's count), then plays the route. Same runs with the
// re-zero turned off (zeroMax 0) for comparison.
(function () {
  ['maui', 'sunol'].forEach(function (fid) {
    F.load(FIELDS[fid].layout);
    var route = [['BASE', 8000]].concat(ROUTES[fid].slice(1));
    [[2, 0], [2, 3], [2, 5]].forEach(function (row) {
      var res = {};
      [['on', {}], ['off', { zeroMax: 0 }]].forEach(function (mode) {
        var ok = 0, n = 0;
        for (var seed = 1; seed <= 30; seed++) {
          var w = world(seed, seed % 2 === 0), r = rng(seed * 99), ang = r() * 2 * Math.PI;
          var shift = { after: Infinity, e: Math.cos(ang) * row[1], n: Math.sin(ang) * row[1] }, noise = gps(seed * 31 + 20, row[0], { shift: shift });
          var g = G.create(Object.assign({ F: F, W: W, flip: w.h === -1 }, mode[1])), c = calibrate(g, w, noise, 1e12);
          if (!c.res || !c.res.cal) continue;
          shift.after = c.t; g.reset(c.t);
          var pl = play(g, w, noise, c.t, route, 18);
          pl.arrivals.slice(1).forEach(function (a) { n++; if (pl.hist.some(function (h) { return h.t >= a.t - 3000 && h.t <= a.until && h.spot === a.name; })) ok++; });
        }
        res[mode[0]] = Math.round(100 * ok / n);
      });
      var label = fid + ', 2 m noise, drift ' + row[1] + ' m';
      console.log('      ' + label + ': right bunker within 8 s, re-zero on ' + res.on + '%, off ' + res.off + '%');
      // v0.7.4: the re-zero no longer takes a gap across the field for drift as long as it could be his own place in the
      // start box (±12 ft), so a drift that happens to lie across the field is only partly taken in the first point.
      // (v0.7 asserted +10 points for any 3 or 5 m drift; it got them by also taking his place in the start box for drift.)
      if (row[1] === 0) check(label + ': the re-zero costs at most 3 points when there is no drift', res.on >= res.off - 3, res);
      else if (row[1] === 3) check(label + ': the re-zero is never worse', res.on >= res.off, res);
      else check(label + ': the re-zero wins back at least 4 points', res.on >= res.off + 4, res);
    });
  });
})();
// re-zero details, the reach limit, the claim, sure
F.load(FIELDS.maui.layout);
(function () {
  // the drift lies along the field (v0.7.4: along the field the start box is only a few feet deep, so nearly all of it is taken)
  var b = G.bases(F), w = world(21, false), shift = { after: Infinity, e: 4 * Math.cos(w.theta), n: 4 * Math.sin(w.theta) }, noise = gps(3, 1.5, { jump: 0, shift: shift }), g = G.create({ F: F, W: W, flip: false });
  var c = calibrate(g, w, noise, 1e12), t = c.t, i;
  shift.after = t; g.reset(t);
  for (i = 0; i < 3; i++) { t += 1000; g.fix(noise(w, b.us.x, b.us.y + 60 - i * 20, t), t); }      // walking up to the base
  check('walking to the base: no gap is learnt', g.status(t).zeroed === false);
  for (i = 0; i < 8; i++) { t += 1000; g.fix(noise(w, b.us.x, b.us.y, t), t); }
  var st = g.status(t);
  check('standing on the base 8 s: the gap is learnt, about the 4 m (13 ft) drift less the start box\'s few feet', st.zeroed && st.gapFt >= 7 && st.gapFt <= 15, st.gapFt);
  var gap1 = st.gapFt, s1 = spot('S1');
  for (i = 0; i < 2; i++) { t += 1000; g.fix(noise(w, s1.x, s1.y, t), t); }
  for (i = 0; i < 10; i++) { t += 1000; g.fix(noise(w, s1.x, s1.y, t), t); }
  check('after he leaves the base the gap stays as it was (nothing is learnt off the base)', g.status(t).gapFt === gap1, g.status(t).gapFt);
  // reach: one fix far up the field 1 s after the point starts never moves him there
  var g2 = G.create({ F: F, W: W, flip: false }), n2 = gps(4, 1, { jump: 0 }), c2 = calibrate(g2, w, n2, 1e12), t2 = c2.t, far = spot('D5') || spot('S5');
  g2.reset(t2);
  t2 += 500; g2.fix(n2(w, b.us.x, b.us.y, t2), t2);
  for (i = 0; i < 3; i++) { t2 += 400; g2.fix(n2(w, far.x, far.y, t2), t2); }
  check('reach limit: GPS that puts him ' + Math.round(Math.hypot(far.x - b.us.x, far.y - b.us.y)) + ' ft up the field 1.7 s into the point does not move him there', g2.status(t2).spot !== far.name, g2.status(t2).spot);
  // the claim: after "I'm in S1" a fix 1 m nearer S2 than S1 does not move him for 15 s
  var g3 = G.create({ F: F, W: W, flip: false }), n3 = gps(6, 0.3, { jump: 0 }), c3 = calibrate(g3, w, n3, 1e12), t3 = c3.t, a = spot('S1'), bb = spot('S2');
  g3.reset(t3); g3.override('S1', t3);
  var mx = a.x + (bb.x - a.x) * 0.62, my = a.y + (bb.y - a.y) * 0.62;
  for (i = 0; i < 10; i++) { t3 += 1000; g3.fix(n3(w, mx, my, t3), t3); }
  check('"I\'m in S1", then GPS a little nearer S2: he stays on S1 while the claim holds', g3.status(t3).spot === 'S1', g3.status(t3).spot);
  // (v0.7.5: a +-0.3 m phone does not drift 19 ft, so GPS clearly disagrees here; with a weaker phone it would not)
  check('... and the lens is told it is not sure (between two bunkers)', g3.status(t3).sure === false);
  for (i = 0; i < 8; i++) { t3 += 1000; g3.fix(n3(w, bb.x, bb.y, t3), t3); }
  check('... GPS clearly ON S2 for 8 s: he stays on S1 (his word), but the lens is told it is not sure (claimDoubt)', g3.status(t3).spot === 'S1' && g3.status(t3).sure === false && g3.status(t3).claimDoubt === true, g3.status(t3));
  for (i = 0; i < 8; i++) { t3 += 1000; g3.fix(n3(w, a.x, a.y, t3), t3); }
  check('standing on S1 with a sharp fix: sure', g3.status(t3).sure === true, g3.status(t3));
})();

// ---------- 6. the HUD, in the lens harness's fake browser ----------
var canvasOk = false; try { require.resolve('@napi-rs/canvas'); canvasOk = true; } catch (_) {}
if (!canvasOk) { console.log('SKIP  the HUD checks (no @napi-rs/canvas; set NODE_PATH)'); finish(); }
else hudChecks().then(finish, function (e) { check('the HUD checks ran', false, String(e && e.stack || e)); finish(); });

function finish() {
  console.log('\nTOTAL ' + (total - fails) + ' / ' + total + (fails ? '   (' + fails + ' FAILED)' : ''));
  process.exitCode = fails ? 1 : 0;
}

async function hudChecks() {
  var make = require(path.join(__dirname, 'lens_harness', 'fakedom.js'));
  for (var fid of ['maui', 'sunol']) {
    // GPS not asked for: no location is asked, nothing is different
    var p0 = make(PUB, '?room=' + fid), asked0 = 0;
    p0.win.navigator.geolocation = { watchPosition: function () { asked0++; return 1; }, getCurrentPosition: function () { asked0++; }, clearWatch: function () {} };
    await p0.advance(300);
    p0.els.fields.children.find(function (b) { return b.dataset && b.dataset.field === fid; })._l.click({ preventDefault: function () {} });
    await p0.advance(3000);
    check(fid + ' HUD without ?gps=1: the page never asks for location', asked0 === 0, asked0);
    // no geolocation in the browser at all: ?gps=1 says so on the lens and nothing breaks
    var pn = make(PUB, '?room=' + fid + '&gps=1');
    await pn.advance(300);
    pn.els.fields.children.find(function (b) { return b.dataset && b.dataset.field === fid; })._l.click({ preventDefault: function () {} });
    await pn.advance(2000);
    pn.ess[0].emit('message', { serverNow: pn.clock.t, state: { players: [] }, spotterAt: 0 });
    await pn.advance(500);
    var dn = pn.win.__hud.paintAt({});
    // (the fake browser has no speech recognition, so the status line says NO MIC: the worse problem is shown first)
    check(fid + ' HUD ?gps=1 in a browser with no GPS: the page runs, no step is asked, GPS says NO GPS (NO MIC, the worse problem, is drawn first)',
      !!dn && pn.win.__gps().word === 'NO GPS' && !pn.win.__gps().msg && dn.statusDrawn === 'NO MIC' && pn.win.__hud().paintErrors === 0, { gps: pn.win.__gps().word, drawn: dn && dn.statusDrawn });

    // with GPS: calibrate by taps, walk, and his marker goes where he goes. (This checks the wiring, so the GPS here is
    // good, 1 m: how well the marker does with worse GPS is section 2.)
    var p = make(PUB, '?room=' + fid + '&gps=1', { record: true }), cb = null, pollCb = null;   // recorded: the overlap check measures the ink drawn
    var w = world(41, false), noise = gps(43, 1, { jump: 0 }), here = { x: 0, y: 0 };
    p.win.navigator.geolocation = {
      watchPosition: function (ok) { cb = ok; return 7; }, clearWatch: function () { cb = null; },
      getCurrentPosition: function (ok) { pollCb = ok; }
    };
    function emitFix() { var f = noise(w, here.x, here.y, p.clock.t); if (cb) cb({ coords: { latitude: f.lat, longitude: f.lon, accuracy: f.acc }, timestamp: p.clock.t }); }
    async function walk(ms) { for (var i = 0; i < ms; i += 1000) { emitFix(); p.ess[0].emit('message', { serverNow: p.clock.t, state: p.win.__gpsState(), spotterAt: 0 }); await p.advance(1000); } }
    await p.advance(300);
    p.els.fields.children.find(function (b) { return b.dataset && b.dataset.field === fid; })._l.click({ preventDefault: function () {} });
    await p.advance(500);
    var Fh = p.win.FIELD, b = G.bases(Fh), srv = { me: null };
    p.win.__gpsState = function () { return { players: [], me: srv.me }; };
    // the fake server keeps what the glasses post as "me"
    var origFetch = p.win.fetch;
    // (as the real server: NEW POINT puts "me" back on the base)
    p.win.fetch = function (u, o) { try { var bd = o && o.body && JSON.parse(o.body); if (bd && bd.me) srv.me = bd.me; if (bd && bd.call && bd.call.newPoint) { var hb = Fh.SPOTS.filter(function (q) { return q.name === 'BASE'; })[0]; srv.me = { x: hb.x, y: hb.y, spot: 'BASE' }; } } catch (_) {} return origFetch(u, o); };
    here = { x: b.us.x, y: b.us.y };
    await walk(2000);
    var d1 = p.win.__hud.paintAt({});
    check(fid + ' HUD ?gps=1: the page asks for location and the lens says STAND ON YOUR BASE', !!cb && /STAND ON YOUR BASE/.test(d1.msg || ''), d1.msg);
    p.key('Enter'); await walk(10000);
    var d2 = p.win.__hud.paintAt({});
    check(fid + ' HUD: after the first hold it says so and asks for their base', /YOUR BASE SET|STAND ON THEIR BASE/.test(d2.msg || '') && p.win.__gps().msg === 'STAND ON THEIR BASE · TAP', { lens: d2.msg, step: p.win.__gps().msg });
    here = { x: b.them.x, y: b.them.y }; await walk(25000);
    p.key('Enter'); await walk(10000);
    var saved = p.win.localStorage.getItem('shud.gps.' + fid + '.' + fid);
    check(fid + ' HUD: the second hold calibrates and keeps it for this room and field', !!saved && G.validCal(JSON.parse(saved)), saved && saved.slice(0, 60));
    here = { x: b.us.x, y: b.us.y }; await walk(25000);
    var target = fid === 'maui' ? 'D2' : 'D2', ts = Fh.SPOTS.filter(function (s) { return s.name === target; })[0];
    here = { x: ts.x, y: ts.y }; await walk(8000);
    var d3 = p.win.__hud.paintAt({});
    check(fid + ' HUD: he walks to ' + target + ': the lens shows him there and the server was told', /DORITO 2/.test(d3.you || '') && srv.me && srv.me.spot === target, { you: d3.you, server: srv.me });
    check(fid + ' HUD: the picture with GPS on has no overlaps', require(path.join(__dirname, 'lens_harness', 'checklib.js'))(d3, fid + ' gps', p.frame()) === 0);
    // a callout overrides GPS
    p.win.__hud.hear("I'm in snake one", true);
    await walk(1000);
    var d4 = p.win.__hud.paintAt({});
    check(fid + ' HUD: "I\'m in snake one" moves him to S1 at once, though GPS says ' + target, /SNAKE 1/.test(d4.you || ''), d4.you);
    await walk(3000);
    check(fid + ' HUD: ...and stays there while GPS has been away from S1 only 3 s (v0.7.4: his callout holds)', /SNAKE 1/.test(p.win.__hud.paintAt({}).you || ''), p.win.__hud.paintAt({}).you);
    await walk(6000);
    var d5 = p.win.__hud.paintAt({});
    check(fid + ' HUD: ...and GPS, clearly and steadily far from S1 at ' + target + ' (5 s, then the hold), takes him back', /DORITO 2/.test(d5.you || ''), d5.you);
    // GPS goes weak: the lens says so in the status line
    noise = gps(44, 1, { jump: 0, acc: 12 }); await walk(2000);
    var d6 = p.win.__hud.paintAt({});
    check(fid + ' HUD: GPS rated +-12 m: the status line is told GPS WEAK, his marker stays on a bunker', p.win.__gps().word === 'GPS WEAK' && /DORITO 2/.test(d6.you || ''), { word: p.win.__gps().word, you: d6.you });
    check(fid + ' HUD: no paint errors with GPS on', p.win.__hud().paintErrors === 0);
    // a new point: he is back on his base, and so is the marker; a run from there is followed again
    noise = gps(45, 1, { jump: 0 });
    here = { x: b.us.x, y: b.us.y }; await walk(3000);
    p.els.pointBtn._l.click({ preventDefault: function () {} });
    await walk(3000);
    var d7 = p.win.__hud.paintAt({});
    check(fid + ' HUD: NEW POINT puts the marker and the GPS magnet on the base', d7.you === 'BASE' && p.win.__gps().status.spot === 'BASE', { you: d7.you, gps: p.win.__gps().status.spot });
    var s1 = Fh.SPOTS.filter(function (q) { return q.name === 'S1'; })[0];
    here = { x: s1.x, y: s1.y }; await walk(6000);
    check(fid + ' HUD: ...and a run to S1 from there is followed', /SNAKE 1/.test(p.win.__hud.paintAt({}).you || ''), p.win.__hud.paintAt({}).you);
    // switch sides: the magnet's frame turns round with the HUD's side setting
    var sw = p.win.__gps().status.swapped;
    p.win.__hud.side(true); await p.advance(500);
    check(fid + ' HUD: "switch sides" turns the GPS frame round (our base is now the other end)', p.win.__gps().status.swapped === !sw);
    p.win.__hud.side(false); await p.advance(500);
    // leaving the map stops the GPS
    p.win.history.back = function () {}; (p.lis.wpopstate || []).forEach(function (f) { f({}); });
    await p.advance(500);
    check(fid + ' HUD: leaving the map stops watching the GPS', cb === null);
  }
}
