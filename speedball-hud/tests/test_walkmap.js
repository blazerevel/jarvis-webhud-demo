/* Walk-the-field mapper (public/walkmap.js): logic checks, then the evidence.
   node tests/test_walkmap.js                  about a minute on 2 cores (100 simulated walks per table row)
   WALK_QUICK=1 node tests/test_walkmap.js     the logic checks only, a few seconds
   WALK_SEEDS=400 node tests/test_walkmap.js   tighter numbers, about four times as long

   NO PHONE, GPS RECEIVER OR FIELD WAS USED. Every "walk" below is simulated: a walker goes round a known layout, a model
   of a phone's GPS error is added to where he really stands, and the result is compared with the layout he walked.
   The walker drives the same functions the page calls (holdStatus, record, advance, startPass2, solve).

   The GPS error model (per axis, metres), any mix of:
     white      independent from one fix to the next (1 fix a second)
     corr       "receiver-smoothed": the same size of error, but it changes slowly (memory corrTau seconds), so the
                fixes inside one hold are NOT independent and a longer hold does not average it away
     drift      a slow wander (memory driftTau seconds), drawn from its steady state: it includes a constant offset
     jumps      a 10 m offset in a random direction that appears suddenly, lasts 2-6 s and goes away (jumpRate per second)
     offset     a constant offset; ramp: a steady drift in m/s (two logic checks only)
     acc        what the phone CLAIMS: honest (1.5 x its real per-axis error, tripled during half of the jumps),
                flat (always 4.7 m), lying (2-25 m at random), weak (18-24 m)
   The walker: 1.3 m/s +-15 %, 1.5-2.5 s to look at the phone and tap, stands within 0.25 m (each axis) of where the
   page tells him to stand. */
'use strict';
var fs = require('fs'), path = require('path');
var PUB = path.join(__dirname, '..', 'public');
var W = require(path.join(PUB, 'walkmap.js'));
var FT = W.FT, SEEDS = Math.max(100, Number(process.env.WALK_SEEDS) || 100), T0 = Date.now();      // under 100 walks a row the percentages are too noisy to check

// field.js is a browser script (it sets window.FIELD): run it against a stand-in window. Each call gives a fresh model.
function loadField() {
  var win = {}, mod = { exports: {} };
  new Function('window', 'module', fs.readFileSync(path.join(PUB, 'field.js'), 'utf8'))(win, mod);
  return win.FIELD || mod.exports;
}
var F = loadField();

var results = [], fails = 0;
function check(name, ok, detail) {
  results.push((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined && detail !== '' ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
  if (!ok) fails++;
}
function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(r) { var u = 1 - r(), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function pct(a, q) { if (!a.length) return NaN; var b = a.slice().sort(function (x, y) { return x - y; }); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; }

// ---------- the layouts walked ----------
var LAYOUTS = {
  template: F.TEMPLATE,                                   // 16 pieces on a 150 x 120 ft field, two on the 50
  // 24 pieces, three on the 50, bunkers as close as 9 ft, one snake beam 4 ft off the snake's line
  tight: { name: 'Synthetic · tight NXL-size', width: 120, length: 150, pieces: [
    { type: 'snake', x: -50, y: 6, rot: 90 }, { type: 'snake', x: -50, y: 18, rot: 90 }, { type: 'snake', x: -50, y: 30, rot: 90 }, { type: 'snake', x: -46, y: 42, rot: 90 },
    { type: 'maya', x: 0, y: 0, rot: 0, mid: true }, { type: 'temple', x: -22, y: 0, rot: 0, mid: true }, { type: 'mdorito', x: 50, y: 0, rot: 0, mid: true },
    { type: 'can', x: -52, y: 64 }, { type: 'cake', x: -34, y: 24 }, { type: 'temple', x: -30, y: 46 }, { type: 'brick', x: -38, y: 60, rot: 0 },
    { type: 'can', x: 0, y: 62 }, { type: 'tree', x: -10, y: 14 }, { type: 'cake', x: 8, y: 30 }, { type: 'temple', x: -12, y: 44 }, { type: 'brick', x: 14, y: 54, rot: 0 },
    { type: 'tree', x: 24, y: 16 }, { type: 'can', x: 26, y: 38 }, { type: 'brick', x: 19, y: 45.5, rot: 0 },
    { type: 'dorito', x: 44, y: 12, rot: 0 }, { type: 'dorito', x: 50, y: 26, rot: 0 }, { type: 'dorito', x: 44, y: 40, rot: 0 }, { type: 'mdorito', x: 50, y: 54, rot: 0 }, { type: 'can', x: 54, y: 66 } ] },
  // 10 pieces on a 100 x 70 ft field, nothing on the 50
  small: { name: 'Synthetic · small rec field', width: 70, length: 100, pieces: [
    { type: 'snake', x: -28, y: 8, rot: 90 }, { type: 'snake', x: -28, y: 20, rot: 90 }, { type: 'can', x: -30, y: 42 },
    { type: 'brick', x: 0, y: 40, rot: 0 }, { type: 'temple', x: -10, y: 24, rot: 0 }, { type: 'cake', x: 10, y: 13 }, { type: 'tree', x: -4, y: 8 },
    { type: 'dorito', x: 26, y: 10, rot: 0 }, { type: 'dorito', x: 29, y: 25, rot: 0 }, { type: 'can', x: 30, y: 42 } ] }
};

// ---------- a phone's GPS error ----------
function Gps(m, r) {
  var st = null, jumps = [], nextJ = m.jumpRate ? -Math.log(1 - r()) / m.jumpRate : Infinity;
  function step(x, dt, tau, sig) { if (!sig) return 0; var rho = Math.exp(-dt / tau); return rho * x + Math.sqrt(1 - rho * rho) * sig * gauss(r); }
  return function (t) {
    if (!st) st = { t: t, ce: (m.corr || 0) * gauss(r), cn: (m.corr || 0) * gauss(r), be: (m.drift || 0) * gauss(r) + (m.offsetE || 0), bn: (m.drift || 0) * gauss(r) + (m.offsetN || 0) };
    else {
      var dt = t - st.t; st.t = t;
      st.ce = step(st.ce, dt, m.corrTau || 10, m.corr); st.cn = step(st.cn, dt, m.corrTau || 10, m.corr);
      st.be = step(st.be - (m.offsetE || 0), dt, m.driftTau || 600, m.drift) + (m.offsetE || 0);
      st.bn = step(st.bn - (m.offsetN || 0), dt, m.driftTau || 600, m.drift) + (m.offsetN || 0);
    }
    while (nextJ < t + 30) {                                    // draw jumps a little ahead of the clock
      var ang = 2 * Math.PI * r();
      jumps.push({ t0: nextJ, t1: nextJ + 2 + 4 * r(), e: 10 * Math.cos(ang), n: 10 * Math.sin(ang), flagged: r() < 0.5 });
      nextJ += -Math.log(1 - r()) / m.jumpRate;
    }
    var e = (m.white || 0) * gauss(r) + st.ce + st.be + (m.ramp || 0) * t, n = (m.white || 0) * gauss(r) + st.cn + st.bn - (m.ramp || 0) * t / 2, inJump = null;      // ramp: a steady drift, m/s
    jumps.forEach(function (j) { if (t >= j.t0 && t < j.t1) { e += j.e; n += j.n; inJump = j; } });
    var honest = 1.51 * Math.sqrt((m.white || 0) * (m.white || 0) + (m.corr || 0) * (m.corr || 0) + (m.drift || 0) * (m.drift || 0)) || 1, acc;
    if (m.acc === 'flat') acc = 4.7;
    else if (m.acc === 'lying') acc = 2 + 23 * r();
    else if (m.acc === 'weak') acc = 18 + 6 * r();
    else if (m.acc === 'none') acc = 35 + 10 * r();
    else acc = Math.max(1, honest * (1 + 0.1 * gauss(r))) * (inJump && inJump.flagged ? 3 : 1);
    return { e: e, n: n, acc: acc };
  };
}

// ---------- one simulated walk ----------
// cf: gps {…}, pass2 'none'|'same'|'reverse', close (default true), side (default true), holdMs, place (m), stance (m he
// stands short of the spot), bearing (deg), snakeRight, solve {…options for W.solve and the holds}
function simulate(truthLayout, cf, seed) {
  var r = rng(seed), Ft = loadField(), L = Ft.load(truthLayout);
  var spots = Ft.SPOTS.slice(0, L.pieces.length * 2).filter(function (s, i) { return i % 2 === 0; });      // where field.js says a player at each piece is
  var beta = (cf.bearing !== undefined ? cf.bearing : 360 * r()) * Math.PI / 180, hT = (cf.snakeRight !== undefined ? cf.snakeRight : r() < 0.5) ? -1 : 1;
  var ye = Math.sin(beta), yn = Math.cos(beta), xe = hT * -yn, xn = hT * ye;
  var geo = { lat: cf.lat || 20.8105, lon: cf.lon || -156.6205 };          // field centre: only the latitude matters, and only a little
  function world(x, y) { return { e: FT * (x * xe + y * ye), n: FT * (x * xn + y * yn) }; }
  var mids = [], half = [];
  L.pieces.forEach(function (p, i) { (p.mid ? mids : half).push(i); });
  mids.sort(function (a, b) { return L.pieces[a].x - L.pieces[b].x; });
  var plan = [{ k: 'us', x: 0, y: L.length / 2 }, { k: 'them', x: 0, y: -L.length / 2 }];
  if (cf.side !== false) plan.push({ k: 'side', x: -L.width / 2, y: 6 * r() });
  mids.forEach(function (i) { plan.push({ k: 'mid', i: i, x: spots[i].x, y: spots[i].y }); });
  var cur = plan[plan.length - 1], left = half.slice();
  while (left.length) {                                                 // he walks to whichever bunker is nearest
    var bi = 0, bd = Infinity; left.forEach(function (i, k) { var d = Math.hypot(spots[i].x - cur.x, spots[i].y - cur.y); if (d < bd) { bd = d; bi = k; } });
    var ix = left.splice(bi, 1)[0]; cur = { k: 'half', i: ix, x: spots[ix].x, y: spots[ix].y }; plan.push(cur);
  }
  var order = plan.filter(function (p) { return p.k === 'mid' || p.k === 'half'; }).map(function (p) { return p.i; });
  if (cf.close !== false) plan.push({ k: 'close', x: 0, y: L.length / 2 });
  var p1 = plan.slice();
  if (cf.pass2 === 'same' || cf.pass2 === 'reverse') {
    plan.push({ k: 'startPass2' });
    p1.forEach(function (p) { if (p.k !== 'us' && p.k !== 'close') plan.push({ k: 'pass2' }); });
    plan.push({ k: 'close2', x: 0, y: L.length / 2 });
  }
  var gps = Gps(cf.gps || {}, r), walk = W.newWalk('SIM', 'sim', 0), t = 100 + 50 * r(), pos = world(0, L.length / 2), fixT = t + r(), buf = [];
  var so = cf.solve || {}, holdOpt = { holdMs: cf.holdMs || W.CFG.holdMs, robust: so.robust !== false, jumpGuard: so.jumpGuard !== false };
  var sim = { stops: 0, failed: 0 }, stance = cf.stance || 0, place = cf.place === undefined ? 0.25 : cf.place;
  // the receiver runs all the time: one fix a second wherever he is (walking a straight line between stops, or standing)
  function run(until, from, to, t0, t1) {
    while (fixT <= until) {
      var f = t1 > t0 ? Math.max(0, Math.min(1, (fixT - t0) / (t1 - t0))) : 1, g = gps(fixT);
      var ll = W.unproject(geo, from.e + (to.e - from.e) * f + g.e, from.n + (to.n - from.n) * f + g.n);
      buf.push({ lat: ll.lat, lon: ll.lon, acc: g.acc, t: fixT * 1000 }); if (buf.length > 60) buf.shift();
      if (!walk.origin) walk.origin = { lat: ll.lat, lon: ll.lon };
      fixT += 1 + 0.03 * gauss(r);
    }
  }
  function hold(target) {                                       // exactly what the page does: ask holdStatus four times a second
    var tap = t, st;
    do { t += 0.25; run(t, target, target, 0, 0); holdOpt.origin = walk.origin; st = W.holdStatus(buf, tap * 1000, t * 1000, holdOpt); } while (!st.done);
    sim.stops++;
    return st.stop;
  }
  function go(here) {                                           // walk there, look at the phone, tap
    var d = Math.hypot(here.e - pos.e, here.n - pos.n), t0 = t, t1 = t + d / (1.3 * (0.85 + 0.3 * r()));
    run(t1, pos, here, t0, t1); t = t1 + 1.5 + r(); run(t, here, here, 0, 0); pos = here;
  }
  for (var k = 0; k < plan.length; k++) {
    var p = plan[k], tgt = p;
    if (p.k === 'startPass2') { walk = W.startPass2(walk); if (cf.pass2 === 'reverse') walk.queue.reverse(); continue; }
    if (p.k === 'pass2') {                                       // go where the page says to go next
      var want = walk.queue[0];
      tgt = p1.filter(function (q) { return (q.k === want) || ((q.k === 'mid' || q.k === 'half') && want === 'b' + (order.indexOf(q.i) + 1)); })[0];
    }
    var isB = tgt.k === 'mid' || tgt.k === 'half', w0 = world(tgt.x, tgt.y - (isB ? stance / FT : 0) + (p.k === 'pass2' && tgt.k === 'side' ? 5 + 20 * r() : 0));      // second time at the edge: somewhere else along it
    var here = { e: w0.e + place * gauss(r), n: w0.n + place * gauss(r) };
    go(here);
    if (walk.stage === 'side' && p.k !== 'side') walk = W.advance(walk);
    if (walk.stage === 'mid' && p.k !== 'mid') walk = W.advance(walk);
    if (walk.stage === 'half' && p.k !== 'half') walk = W.advance(walk);
    var red = hold(here);
    if (!red.ok) { sim.failed++; continue; }
    walk = W.record(walk, red, (p.k === 'mid' || p.k === 'half') ? { type: L.pieces[p.i].type } : {});
  }
  ['side', 'mid', 'half', 'close'].forEach(function (s) { if (walk.stage === s) walk = W.advance(walk); });
  sim.minutes = (t - 100) / 60; sim.order = order; sim.h = hT;
  return { walk: walk, sim: sim, truth: L, F: Ft };
}

// ---------- compare a recovered layout with the layout that was walked ----------
function namesOf(Fm, layout) { Fm.load(layout); return Fm.SPOTS.slice(0, layout.pieces.length * 2).filter(function (s, i) { return i % 2 === 0; }).map(function (s) { return s.name; }); }
function score(run, res, refNames) {
  var L = run.truth, order = run.sim.order, out = { errs: [], cover: 0, swaps: 0, names: 0, n: order.length };
  if (!res.ok || res.layout.pieces.length !== order.length) { out.failed = true; return out; }
  var rec = res.layout.pieces;
  order.forEach(function (ti, k) {
    var e = Math.hypot(rec[k].x - L.pieces[ti].x, rec[k].y - L.pieces[ti].y);
    out.errs.push(e); if (e <= res.report.bunkers[k].r90) out.cover++;
  });
  // swapped: two different kinds of bunker, at most 30 ft apart, that came out the other way round
  for (var a = 0; a < order.length; a++) for (var b = a + 1; b < order.length; b++) {
    var ta = L.pieces[order[a]], tb = L.pieces[order[b]], dx = tb.x - ta.x, dy = tb.y - ta.y;
    if (ta.type !== tb.type && Math.hypot(dx, dy) <= 30 && (rec[b].x - rec[a].x) * dx + (rec[b].y - rec[a].y) * dy < 0) out.swaps++;
  }
  if (refNames) { var got = namesOf(run.F, res.layout); out.names = refNames.filter(function (nm, k) { return nm === got[k]; }).length; }
  out.max = Math.max.apply(null, out.errs);
  return out;
}
var POOL = [];                                              // every two-pass walk, for "what the grade is worth"
function batch(layoutName, cf, seeds, tag) {
  var truth = LAYOUTS[layoutName], all = [], within5 = 0, swapW = 0, names = 0, nn = 0, cover = 0, grades = { GOOD: 0, CHECK: 0, POOR: 0 }, mins = 0, ok = 0, far = 0;
  var opt = Object.assign({ F: F }, cf.solve || {});
  var perfect = simulate(truth, { gps: {}, place: 0, close: cf.close, side: cf.side, bearing: 10, snakeRight: false }, 1);
  var ref = namesOf(perfect.F, W.solve(perfect.walk, opt).layout);     // the names a perfect walk gives (S1, D2, HOME…)
  for (var s = 0; s < (seeds || SEEDS); s++) {
    var run = simulate(truth, cf, 1000 + s), res = W.solve(run.walk, opt), sc = score(run, res, ref);
    if (sc.failed) continue;
    ok++; all = all.concat(sc.errs); mins += run.sim.minutes; cover += sc.cover; nn += sc.n; names += sc.names;
    if (sc.max <= 5) within5++; if (sc.swaps) swapW++; if (sc.max > 15) far++;
    grades[res.report.grade]++;
    if (cf.pass2 && cf.pass2 !== 'none' && !cf.solve) POOL.push({ tag: tag || '', grade: res.report.grade, max: sc.max, med: pct(sc.errs, 0.5) });
  }
  return { n: ok, med: pct(all, 0.5), p90: pct(all, 0.9), worst: all.length ? Math.max.apply(null, all) : NaN, within5: within5 / ok, swapW: swapW / ok, far: far / ok,
    names: names / nn, cover: cover / nn, grades: grades, minutes: mins / ok };
}
var MD = [];
function md(line) { MD.push(line); }
function f1(v) { return isFinite(v) ? v.toFixed(1) : '-'; }
function p0(v) { return isFinite(v) ? Math.round(100 * v) + ' %' : '-'; }
function rowOf(label, r) { return '| ' + label + ' | ' + f1(r.med) + ' | ' + f1(r.p90) + ' | ' + f1(r.worst) + ' | ' + p0(r.within5) + ' | ' + p0(r.swapW) + ' | ' + p0(r.names) + ' | ' + r.grades.GOOD + ' / ' + r.grades.CHECK + ' / ' + r.grades.POOR + ' |'; }
var HEAD = ' | median | 90 % | worst | walks with every bunker within 5 ft | walks with a swap | names right | GOOD / CHECK / POOR |\n|---|---|---|---|---|---|---|---|';

// =====================================================================================================================
// 1. Logic checks
// =====================================================================================================================
(function units() {
  // geodesy
  var o = { lat: 20.8105, lon: -156.6205 }, p = W.project(o, 20.8109, -156.6201), q = W.unproject(o, p.e, p.n);
  check('degrees -> metres -> degrees round trip', Math.abs(q.lat - 20.8109) < 1e-10 && Math.abs(q.lon + 156.6201) < 1e-10);
  check('0.0004 deg north is about 44.3 m at Maui', Math.abs(p.n - 44.28) < 0.05 && Math.abs(p.e - 41.6) < 0.1, [p.e.toFixed(2), p.n.toFixed(2)]);

  // one hold
  function fx(e, n, acc, t) { var ll = W.unproject(o, e, n); return { lat: ll.lat, lon: ll.lon, acc: acc, t: t }; }
  var st = W.reduceStop([fx(1, 1, 4, 1000), fx(1.2, 0.8, 4, 2000), fx(0.8, 1.2, 4, 3000), fx(11, 1, 4, 4000)], { origin: o });
  check('a hold drops a fix 10 m from the rest', st.ok && st.nUsed === 3 && st.nRej === 1 && Math.hypot(st.e - 1, st.n - 1) < 0.05, st);
  st = W.reduceStop([fx(1, 1, 4, 1000), fx(1.2, 0.8, 4, 2000), fx(0.8, 1.2, 4, 3000), fx(11, 1, 4, 4000)], { origin: o, robust: false });
  check('…and keeps it when outlier rejection is off', st.nUsed === 4 && st.e > 3);
  st = W.reduceStop([fx(0, 0, 3, 1000), fx(2, 0, 6, 2000)], { origin: o });
  check('fixes are weighted by reported accuracy (3 m vs 6 m -> 4 to 1)', Math.abs(st.e - 0.4) < 0.01, st.e);
  st = W.reduceStop([fx(0, 0, 0.1, 1000), fx(2, 0, 20, 2000), fx(2, 0, 20, 3000)], { origin: o });
  check('…but one fix can never own the average', st.e > 0.2, st.e);
  st = W.reduceStop([fx(0, 0, 45, 1000), fx(2, 0, 60, 2000)], { origin: o });
  check('fixes the phone rates worse than 30 m are not used', !st.ok && st.why === 'poor');
  st = W.reduceStop([fx(1, 1, 5, 1000), fx(1, 1, 5, 2000), fx(1, 1, 5, 3000)], { origin: o });
  check('a frozen reading counts as one fix, with no scatter claimed', st.nUsed === 3 && st.nEff === 1 && st.scatter === null, st);
  st = W.reduceStop([{ lat: null, lon: 1, acc: 3, t: 1 }, { lat: NaN, lon: 2, t: 2 }, null], { origin: o });
  check('junk fixes are ignored', !st.ok && st.why === 'none');

  // is the hold finished?
  var fixes = [fx(0, 0, 4, 500), fx(0.1, 0, 4, 1500), fx(0, 0.1, 4, 2500), fx(0.1, 0.1, 4, 3500)];
  var hs = W.holdStatus(fixes, 0, 3900, { origin: o });
  check('a hold is not done before 4 s', !hs.done && hs.progress < 1);
  hs = W.holdStatus(fixes, 0, 4000, { origin: o });
  check('a hold is done at 4 s with 3 fixes (the first second is not used)', hs.done && hs.stop.nUsed === 3, hs.stop.nUsed);
  hs = W.holdStatus(fixes.slice(0, 2), 0, 6000, { origin: o });
  check('too few fixes: the hold waits', !hs.done && hs.extending && hs.why === 'Waiting for GPS', hs.why);
  hs = W.holdStatus(fixes.slice(0, 2), 0, 15000, { origin: o });
  check('…and gives up at 15 s, marking the stop as shaky', hs.done && hs.stop.ok && hs.stop.split === true);
  hs = W.holdStatus([], 0, 15000, { origin: o });
  check('no fixes at all: the hold fails', hs.done && !hs.ok && hs.why === 'No GPS fix yet', hs.why);
  // jump guard: walking in, then standing; GPS jumps 10 m at 2.5 s and comes back at 7.5 s
  var track = [], t;
  for (t = -9500; t <= 12500; t += 1000) track.push(fx((t < -500 ? (t + 500) / 1000 * 1.3 : 0) + (t >= 2500 && t < 7500 ? 10 : 0) + 0.2 * Math.sin(t), 0.2 * Math.cos(t), 4, t));
  hs = W.holdStatus(track.filter(function (f) { return f.t <= 4500; }), 0, 4500, { origin: o });
  check('GPS jumps mid-hold: the hold keeps waiting', !hs.done && hs.jumped && hs.why === 'GPS jumped', hs.why);
  var doneAt = null;
  for (t = 4500; t <= 15000 && doneAt === null; t += 250) { hs = W.holdStatus(track.filter(function (f) { return f.t <= t; }), 0, t, { origin: o }); if (hs.done) doneAt = t; }
  check('…until it is back, and only the fixes after the jump are averaged', doneAt !== null && doneAt <= 10500 && Math.hypot(hs.stop.e, hs.stop.n) < 0.5, [doneAt, f1(hs.stop.e)]);
  hs = W.holdStatus(track.filter(function (f) { return f.t <= 4500; }), 0, 4500, { origin: o, jumpGuard: false });
  check('with the jump guard off the same hold ends early', hs.done);

  // the phone's own accuracy figure
  check('accuracy words', W.accuracyWord(4, 0).level === 'good' && W.accuracyWord(10, 0).level === 'weak' && W.accuracyWord(20, 0).level === 'poor' && W.accuracyWord(4, 9000).level === 'none' && W.accuracyWord(null, 0).level === 'none');
  check('accuracy in feet', W.accuracyWord(4, 0).ft === 13);

  // voice
  var said = { 'dorito': 'dorito', 'Doritos.': 'dorito', 'the rito': 'dorito', 'big dorito': 'mdorito', 'medium dorito': 'mdorito', 'can': 'can', 'a can': 'can', 'cam': 'can',
    'snake': 'snake', 'snake beam': 'snake', 'temple': 'temple', 'brick': 'brick', 'giant brick': 'gbrick', 'big brick': 'gbrick', 'cake': 'cake', 'tree': 'tree', 'three': 'tree', 'maya': 'maya', 'Mayan': 'maya' };
  var bad = Object.keys(said).filter(function (k) { var v = W.parseVoice(k); return !v || v.type !== said[k]; });
  check('spoken bunker types (19 phrases)', bad.length === 0, bad);
  check('unsure speech gives nothing', W.parseVoice('can dorito') === null && W.parseVoice('') === null && W.parseVoice('what a nice day') === null && W.parseVoice('candy') === null);
  check('spoken commands', W.parseVoice('undo').cmd === 'undo' && W.parseVoice('mark').cmd === 'mark' && W.parseVoice('hold').cmd === 'mark');
  check('every spoken type exists in the catalog', ['gbrick', 'mdorito', 'dorito', 'snake', 'temple', 'brick', 'cake', 'tree', 'maya', 'can'].every(function (k) { return !!F.TYPES[k]; }));

  // where he stands = where field.js puts the callout spot, for every catalog type and both sides of the field
  var worst = 0;
  Object.keys(F.TYPES).forEach(function (type) {
    [-30, 30].forEach(function (x) {
      [0, 90].forEach(function (rot) {
        var Ft = loadField(); Ft.load({ width: 120, length: 150, pieces: [{ type: type, x: x, y: 30, rot: rot }] });
        var g = W.geom(Ft, type, rot, x < 0 ? -1 : 1), s = Ft.SPOTS[0];
        worst = Math.max(worst, Math.abs(x + g.sx - s.x), Math.abs(30 + g.sy - s.y));
      });
    });
  });
  check('stand spots match field.js callout spots (10 types, both sides, 2 rotations)', worst < 0.06, worst);

  // the walk as a state machine
  var red = function (e, n, tt) { return { ok: true, e: e, n: n, t: tt, nUsed: 3, nEff: 3, nRej: 0, scatter: 0.3, acc: 4, split: false }; };
  var w = W.newWalk('MAUI', 'maui', 1), w0 = JSON.stringify(w);
  var w1 = W.record(w, red(0, 0, 0));
  check('record does not change its input', JSON.stringify(w) === w0 && w1.stage === 'them');
  w = W.record(w1, red(0, 45, 60000)); w = W.record(w, red(-18, 22, 120000));
  check('us -> them -> side -> mid', w.stage === 'mid' && w.stops.length === 3);
  check('a bunker needs a type', W.record(w, red(0, 22, 1), {}) === w);
  w = W.record(w, red(0, 21, 150000), { type: 'gbrick' }); w = W.advance(w);
  w = W.record(w, red(10, 10, 200000), { type: 'can' }); w = W.record(w, red(-10, 8, 230000), { type: 'dorito' });
  check('bunkers on the 50 are marked mid, the rest are not', w.bunkers.length === 3 && w.bunkers[0].mid === true && w.bunkers[1].mid === false && w.stage === 'half');
  var u1 = W.undo(w);
  check('undo removes the last bunker', u1.bunkers.length === 2 && u1.stops.length === 5 && u1.stage === 'half' && W.lastAction(w) === 'dorito');
  w = W.advance(w); check('"that\'s all" -> back to your base', w.stage === 'close');
  check('undo of "that\'s all" returns to the bunkers', W.undo(w).stage === 'half');
  w = W.record(w, red(0.5, 0.2, 300000)); check('closing stop -> review', w.stage === 'review' && w.stops[w.stops.length - 1].pt === 'us');
  var rw = W.record(w, red(10.5, 10.5, 330000), { rewalk: 'b2' });
  check('re-walk of a bunker walked once replaces it', rw.stops.filter(function (s) { return s.pt === 'b2' && !s.dead; }).length === 1 && rw.stops.filter(function (s) { return s.pt === 'b2'; }).length === 2 && rw.stage === 'review');
  check('undo of a re-walk brings the old stop back', JSON.stringify(W.undo(rw).stops) === JSON.stringify(w.stops));
  var w2 = W.startPass2(w);
  check('second pass: same order, without your base', w2.stage === 'pass2' && w2.queue.join() === 'them,side,b1,b2,b3' && w2.pass === 2, w2.queue);
  check('undo of "walk it again"', W.undo(w2).stage === 'review' && W.undo(w2).pass === 1);
  var w3 = W.record(w2, red(0, 45.3, 400000)); check('second pass records the point the page asked for', w3.stops[w3.stops.length - 1].pt === 'them' && w3.queue[0] === 'side');
  var u3 = W.undo(w3);
  check('undo on the second pass puts the point back at the head of the queue', u3.stage === 'pass2' && u3.queue.join() === 'them,side,b1,b2,b3' && u3.stops.length === w2.stops.length, u3.queue);
  w3 = W.advance(w3); check('skip on the second pass', w3.queue[0] === 'b1');
  check('undo of a skip', W.undo(w3).queue[0] === 'side');
  w3 = W.removeBunker(w3, 'b1'); check('delete a bunker (also leaves the second-pass queue)', w3.queue.join() === 'b2,b3' && W.liveBunkers(w3).length === 2);
  check('undo of a delete', W.liveBunkers(W.undo(w3)).length === 3 && W.undo(w3).queue.join() === 'b1,b2,b3');
  w3 = W.record(w3, red(10.2, 9.9, 500000)); w3 = W.record(w3, red(-9.9, 8.2, 530000));
  check('second pass ends at your base', w3.stage === 'close2');
  w3 = W.record(w3, red(0.1, -0.2, 600000)); check('…then review', w3.stage === 'review');
  // two-out-of-three: b2 has stops at (10,10) and (10.2,9.9); a re-walk at (10.3,10) keeps the nearer one
  var w4 = W.record(w3, red(10.3, 10.0, 700000), { rewalk: 'b2' }), liveB2 = w4.stops.filter(function (s) { return s.pt === 'b2' && !s.dead; });
  check('re-walk of a bunker walked twice keeps the earlier stop nearest the new one', liveB2.length === 2 && liveB2[0].e === 10.2 && liveB2[1].e === 10.3, liveB2.map(function (s) { return s.e; }));
  var e1 = W.setType(w3, 'b3', 'tree'), e2 = W.setMid(w3, 'b3', true), e3 = W.turn(w3, 'b3');
  check('change type / on the 50 / turn, each undoable', W.bunkerOf(e1, 'b3').type === 'tree' && W.bunkerOf(W.undo(e1), 'b3').type === 'dorito' && W.bunkerOf(e2, 'b3').mid === true && W.bunkerOf(W.undo(e2), 'b3').mid === false && W.bunkerOf(e3, 'b3').turn === 90 && !W.bunkerOf(W.undo(e3), 'b3').turn);
  check('re-open to add a missed bunker, then close again', W.reopen(w3).stage === 'half' && W.advance(W.reopen(w3)).stage === 'close');
  check('40 bunkers at most', (function () { var x = W.advance(W.record(W.record(W.record(W.newWalk('A', 'a', 0), red(0, 0, 0)), red(0, 45, 1)), red(-18, 22, 2))); for (var i = 0; i < 45; i++) x = W.record(x, red(i, 5, 10 + i), { type: 'can' }); return W.liveBunkers(x).length; })() === 40);
  check('the walk survives JSON (the page keeps it in localStorage)', JSON.stringify(JSON.parse(JSON.stringify(w3))) === JSON.stringify(w3));

  // solving: what is needed, and gross errors
  check('no map before both bases are walked', W.solve(W.newWalk('A', 'a', 0), { F: F }).need === 'us' && W.solve(w1, { F: F }).need === 'them');
  var near = W.record(w1, red(0, 1, 60000));
  check('bases almost on top of each other -> no map', W.solve(near, { F: F }).ok === false);
  var shortF = W.record(W.record(W.record(w1, red(0, 10, 60000)), red(-18, 5, 90000)), red(3, 4, 100000), { type: 'can' });
  var rs = W.solve(W.advance(shortF), { F: F });
  check('bases 33 ft apart -> POOR, length clamped to a sane field', rs.ok && rs.report.grade === 'POOR' && rs.layout.length === 90 && /not a speedball field/.test(rs.report.reason), rs.report.reason);
  check('solve does not change the walk', (function () { var b = JSON.stringify(w3); W.solve(w3, { F: F }); return JSON.stringify(w3) === b; })());
  check('solve needs the field model', (function () { try { W.solve(w3, {}); return false; } catch (e) { return /field model/.test(e.message); } })());
})();

// noise-free walks: the layout must come back exactly, whichever way the field points and whichever side the snake is on
(function exact() {
  var worst = 0, bad = [], sizes = true, valid = true, mirror = true, labels = [];
  Object.keys(LAYOUTS).forEach(function (nm) {
    [[0, false], [73, true], [200, false], [311, true]].forEach(function (v) {
      ['none', 'same'].forEach(function (p2) {
        var run = simulate(LAYOUTS[nm], { gps: {}, place: 0, bearing: v[0], snakeRight: v[1], pass2: p2 }, 5), res = W.solve(run.walk, { F: F }), sc = score(run, res);
        worst = Math.max(worst, sc.max); if (sc.max > 0.01) bad.push(nm + '/' + v[0]);
        if (res.layout.length !== run.truth.length || res.layout.width !== run.truth.width) sizes = false;
        if (JSON.stringify(F.validate(res.layout)) !== JSON.stringify(res.layout)) valid = false;
        if ((res.report.snakeSide === 'right') !== v[1]) bad.push(nm + ' side');
        var Fm = loadField(); Fm.load(res.layout);
        var want = run.truth.pieces.reduce(function (a, pc) { return a + (pc.mid ? 1 : 2); }, 0);
        if (Fm.BUNKERS.length !== want || res.layout.pieces.filter(function (pc) { return pc.mid; }).length !== run.truth.pieces.filter(function (pc) { return pc.mid; }).length) mirror = false;
        if (nm === 'template' && p2 === 'none' && v[0] === 0) labels = res.layout.pieces.filter(function (pc) { return pc.label; }).map(function (pc) { return pc.label + ':' + pc.type; }).sort();
      });
    });
  });
  check('noise-free walk recovers 3 layouts exactly (4 bearings, snake left and right, 1 and 2 passes)', worst < 0.01 && !bad.length, { worstFt: worst, bad: bad });
  check('…with the right field size', sizes);
  check('…as a layout FIELD.validate() returns unchanged', valid);
  check('…with our half mirrored and centre-line bunkers kept single', mirror);
  check('…and the names every team uses (template)', labels.join() === 'CENTER:gbrick,DC:can,HOME:can,SC:temple', labels);
  var run = simulate(LAYOUTS.template, { gps: { offsetE: 30, offsetN: -40 }, place: 0 }, 9), r1p = W.solve(run.walk, { F: F }), sc = score(run, r1p);
  check('a constant GPS offset of 50 m changes nothing', sc.max < 0.01, sc.max);
  check('a perfect walk done once is still only CHECK: nothing was walked twice', r1p.report.grade === 'CHECK' && /^Walked once/.test(r1p.report.reason) && r1p.report.twice === 0, r1p.report.reason);
  run = simulate(LAYOUTS.template, { gps: { offsetE: 30, offsetN: -40 }, place: 0, pass2: 'same' }, 9); r1p = W.solve(run.walk, { F: F });
  check('the same walk done twice is GOOD', r1p.report.grade === 'GOOD' && r1p.report.twice === 1 && r1p.report.spreadFt < 0.5, r1p.report.reason);
  run = simulate(LAYOUTS.template, { gps: {}, place: 0, side: false }, 9); var res = W.solve(run.walk, { F: F });
  check('sideline skipped: width falls back to 120 ft, the snake beams still give left/right, grade is not GOOD', res.layout.width === 120 && score(run, res).max < 0.01 && res.report.grade === 'CHECK' && res.report.sideKnown, res.report.reason);
  run = simulate(LAYOUTS.template, { gps: {}, place: 0, bearing: 40, snakeRight: false }, 9);
  var flipped = W.setFlip(run.walk, true), rf = W.solve(flipped, { F: F });
  check('"flip sides" mirrors the map left to right', rf.report.snakeSide === 'right' && Math.abs(rf.layout.pieces[2].x + W.solve(run.walk, { F: F }).layout.pieces[2].x) < 1.2);
  // the sideline stop on the wrong side: the snake beams win, and the report says so
  var wrong = JSON.parse(JSON.stringify(run.walk)), sd = wrong.stops.filter(function (s) { return s.pt === 'side'; })[0], them = wrong.stops[1], us = wrong.stops[0];
  var mx = (us.e + them.e) / 2, my = (us.n + them.n) / 2, ax = us.e - them.e, ay = us.n - them.n, al = Math.hypot(ax, ay), dotp = ((sd.e - mx) * ax + (sd.n - my) * ay) / al;
  var px = mx + dotp * ax / al, py = my + dotp * ay / al; sd.e = 2 * px - sd.e; sd.n = 2 * py - sd.n;
  var rw = W.solve(wrong, { F: F });
  check('sideline marked on the wrong side: snake beams decide, report flags it', rw.report.sideConflict && rw.report.grade !== 'GOOD' && score(run, rw).max < 0.01, rw.report.reason);
  // overlap and inside-the-field constraints
  run = simulate(LAYOUTS.template, { gps: { white: 3 }, pass2: 'none' }, 77); res = W.solve(run.walk, { F: F });
  var Fm = loadField(); Fm.load(res.layout);
  var inside = Fm.BUNKERS.every(function (b) { var pts = b.shape === 'circle' ? [[b.x - b.r, b.y - b.r], [b.x + b.r, b.y + b.r]] : b.pts; return pts.every(function (q) { return Math.abs(q[0]) <= res.layout.width / 2 + 0.3 && Math.abs(q[1]) <= res.layout.length / 2 + 0.3; }); });
  check('at 3 m noise every bunker is still inside the field', inside);
  // boxes round each footprint on our half (the layout is rounded to half a foot, hence the 0.6 ft of slack)
  var boxes = Fm.BUNKERS.filter(function (b) { return b.side !== 'them'; }).map(function (b) {
    var pts = b.shape === 'circle' ? [[b.x - b.r, b.y - b.r], [b.x + b.r, b.y + b.r]] : b.pts, xs = pts.map(function (q) { return q[0]; }), ys = pts.map(function (q) { return q[1]; });
    return { x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs), y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys), mid: b.side === 'mid' };
  });
  check('…no bunker reaches over the 50 into its own mirror image', boxes.every(function (q) { return q.mid || q.y0 >= -0.3; }), boxes.filter(function (q) { return !q.mid && q.y0 < -0.3; }).length);
  var over = 0; boxes.forEach(function (a, i) { boxes.forEach(function (c2, j) { if (j > i && Math.min(a.x1, c2.x1) - Math.max(a.x0, c2.x0) > 0.6 && Math.min(a.y1, c2.y1) - Math.max(a.y0, c2.y0) > 0.6) over++; }); });
  check('…and no two bunkers overlap', over === 0, over);
  check('…while with the tidy-up off the same walk does break those rules', (function () {
    var rawL = W.solve(run.walk, { F: F, tidy: false }).layout, Fr = loadField(); Fr.load(rawL);
    return Fr.BUNKERS.some(function (b) { var pts = b.shape === 'circle' ? [[b.x - b.r, b.y - b.r], [b.x + b.r, b.y + b.r]] : b.pts; return pts.some(function (q) { return Math.abs(q[0]) > rawL.width / 2 + 0.3 || Math.abs(q[1]) > rawL.length / 2 + 0.3 || (b.side === 'us' && q[1] < -0.3); }); });
  })());
  check('…and the report says which ones were moved', (res.report.used.indexOf('overlap') >= 0 || res.report.used.indexOf('inside') >= 0) && /moved more than a foot/.test(res.report.notes.join(' ')) && res.report.bunkers.some(function (q) { return q.moved > 1; }), res.report.notes);
  var raw = W.solve(run.walk, { F: F, tidy: false, snakeLine: false, mid: false, relative: false, labels: false });
  check('with every constraint off it is still a valid layout', JSON.stringify(F.validate(raw.layout)) === JSON.stringify(raw.layout) && raw.report.used.join() === 'mirror', raw.report.used);
  // hand-made walks: our base to the north, so field (x, y) feet is (-x, y) on the ground, in metres
  function mk(list) {
    var wk = W.newWalk('T', 't', 0), tt = 0;
    list.forEach(function (q) {
      if (q[0] === 'next') { wk = W.advance(wk); return; }
      tt += 15000; wk = W.record(wk, { ok: true, e: -q[1] * FT, n: q[2] * FT, t: tt, nUsed: 3, nEff: 3, nRej: 0, scatter: 0.3, acc: 4, split: false }, q[0] ? { type: q[0] } : {});
    });
    return wk;
  }
  var hand = mk([['', 0, 75], ['', 0, -75], ['', -60, 0], ['next'], ['can', 59.5, 34.5], ['can', -59.5, 44.5], ['temple', 0, 79], ['next'], ['', 0, 75]]), rh = W.solve(hand, { F: F });
  check('a can marked 1.5 ft outside the sideline is pulled inside (either side)', rh.layout.pieces[0].x === 58 && rh.layout.pieces[1].x === -58, [rh.layout.pieces[0].x, rh.layout.pieces[1].x]);
  check('a temple marked behind the back line is pulled inside', rh.layout.pieces[2].y === 72.5, rh.layout.pieces[2].y);
  // a steady drift of 4 m over the walk: sharing error between stops close in time takes most of it out
  run = simulate(LAYOUTS.template, { gps: { ramp: 0.012 }, place: 0 }, 21);
  var eOn = score(run, W.solve(run.walk, { F: F })), eOff = score(run, W.solve(run.walk, { F: F, relative: false }));
  check('steady GPS drift: the time model removes most of it once he is back at his base', pct(eOn.errs, 0.5) < 0.6 * pct(eOff.errs, 0.5) && pct(eOff.errs, 0.5) > 2, [f1(pct(eOn.errs, 0.5)), f1(pct(eOff.errs, 0.5))]);
  // two clean passes, then one second-pass stop 10 ft off: not GOOD, and the report names the bunker
  run = simulate(LAYOUTS.template, { gps: {}, place: 0, pass2: 'same' }, 22);
  var bent = JSON.parse(JSON.stringify(run.walk)), tgt = bent.stops.filter(function (q) { return q.pt === 'b7' && q.pass === 2; })[0]; tgt.e += 3.05;
  var rb = W.solve(bent, { F: F });
  check('one bunker whose two visits are 10 ft apart: CHECK, and it says which one', W.solve(run.walk, { F: F }).report.grade === 'GOOD' && rb.report.grade === 'CHECK' && /bunker 7 landed \d+ ft apart: walk that one again/.test(rb.report.reason) && rb.report.spreadAt === 7, rb.report.reason);
  var fixed = W.record(bent, { ok: true, e: tgt.e - 3.05, n: tgt.n, t: tgt.t + 60000, nUsed: 3, nEff: 3, nRej: 0, scatter: 0.3, acc: 4, split: false }, { rewalk: 'b7' });
  check('…and walking it again settles it (two out of three agree)', W.solve(fixed, { F: F }).report.grade === 'GOOD' && fixed.stops.filter(function (q) { return q.pt === 'b7' && !q.dead; }).length === 2);

  // the phone says its GPS is poor
  run = simulate(LAYOUTS.small, { gps: { white: 6, acc: 'weak' }, pass2: 'same' }, 3); res = W.solve(run.walk, { F: F });
  check('phone reports ±60-80 ft -> POOR, in plain words', res.report.grade === 'POOR' && /too weak/.test(res.report.reason), res.report.reason);
  run = simulate(LAYOUTS.small, { gps: { white: 6, acc: 'none' }, pass2: 'none' }, 3);
  check('phone reports ±115 ft or worse -> no stop is recorded at all', run.walk.stops.length === 0 && run.sim.failed > 0 && W.solve(run.walk, { F: F }).need === 'us');
  // report shape
  run = simulate(LAYOUTS.tight, { gps: { white: 1.5 }, pass2: 'same' }, 12); res = W.solve(run.walk, { F: F });
  var rp = res.report;
  check('report: one entry per bunker with an uncertainty in feet', rp.bunkers.length === 24 && rp.bunkers.every(function (b) { return b.r90 > 0 && b.r90 < 40 && b.stops === 2 && typeof b.spread === 'number'; }));
  check('report: pairs closer than their combined uncertainty are listed', Array.isArray(rp.pairs) && rp.pairs.every(function (pp) { return pp.dist < 2 * pp.sigma + 0.11 && pp.a < pp.b; }), rp.pairs.length);
  check('report: grade and one sentence', ['GOOD', 'CHECK', 'POOR'].indexOf(rp.grade) >= 0 && rp.reason.length > 20 && rp.reason.length < 170 && /[.]$/.test(rp.reason), rp.reason);
  check('report: closure, passes, re-visits', rp.closureFt >= 0 && rp.passes === 2 && rp.revisits === 28 && rp.twice === 1, [rp.closureFt, rp.passes, rp.revisits]);
})();

if (process.env.WALK_QUICK) {                                // logic checks only (a few seconds), no tables
  console.log(results.join('\n')); console.log('\n' + (results.length - fails) + '/' + results.length + ' logic checks passed (WALK_QUICK: the simulated-walk tables were not run)');
  process.exit(fails ? 1 : 0);
}

// =====================================================================================================================
// 2. The evidence: simulated walks
// =====================================================================================================================
var R = {};
function cell(key, layout, cf, tag) { R[key] = batch(layout, cf, SEEDS, tag); return R[key]; }
var NONE = { relative: false, mid: false, tidy: false, snakeLine: false, robust: false, jumpGuard: false };
var EXTRA = { corr: 0.7, corrTau: 10, drift: 2, driftTau: 600, jumpRate: 1 / 120 };
function withExtra(w) { return Object.assign({ white: w }, EXTRA); }

md('#### Table 1. White noise only (each fix independent). Template layout, ' + SEEDS + ' walks per row. Errors in feet.');
md('| GPS noise per fix, walk' + HEAD);
[1, 2, 3, 5].forEach(function (w) {
  md(rowOf(w + ' m, one pass, plain averaging, nothing else', cell('w' + w + 'plain', 'template', { gps: { white: w }, close: false, solve: NONE })));
  md(rowOf(w + ' m, one pass + back to base, everything on', cell('w' + w + 'one', 'template', { gps: { white: w } })));
  md(rowOf(w + ' m, two passes, everything on', cell('w' + w + 'two', 'template', { gps: { white: w }, pass2: 'same' }, 'white ' + w)));
});
md('');
md('#### Table 2. The same white noise plus: smoothed error 0.7 m (10 s memory), slow wander 2 m (10 min memory), a 10 m jump every 2 min on average.');
md('| GPS noise per fix, walk' + HEAD);
[1, 2, 3, 5].forEach(function (w) {
  md(rowOf(w + ' m + extras, one pass, plain averaging, nothing else', cell('x' + w + 'plain', 'template', { gps: withExtra(w), close: false, solve: NONE })));
  md(rowOf(w + ' m + extras, one pass + back to base, everything on', cell('x' + w + 'one', 'template', { gps: withExtra(w) })));
  md(rowOf(w + ' m + extras, two passes, everything on', cell('x' + w + 'two', 'template', { gps: withExtra(w), pass2: 'same' }, 'mix ' + w)));
});
md('');
md('#### Table 3. One thing switched off at a time. GPS: 1 m white + the extras of table 2. Two passes unless the row says otherwise.');
md('| what is different' + HEAD);
var ABL = [
  ['everything on (two passes)', { pass2: 'same' }, 'a_all'],
  ['outlier rejection inside a hold off', { pass2: 'same', solve: { robust: false } }, 'a_robust'],
  ['jump guard off', { pass2: 'same', solve: { jumpGuard: false } }, 'a_jump'],
  ['outlier rejection and jump guard both off', { pass2: 'same', solve: { robust: false, jumpGuard: false } }, 'a_both'],
  ['"fixes close in time share their error" off', { pass2: 'same', solve: { relative: false } }, 'a_time'],
  ['centre-line bunkers not pinned to the 50', { pass2: 'same', solve: { mid: false } }, 'a_mid'],
  ['no-overlap / inside-the-field off', { pass2: 'same', solve: { tidy: false } }, 'a_tidy'],
  ['snake beams not put on one line', { pass2: 'same', solve: { snakeLine: false } }, 'a_snake'],
  ['second pass in reverse order', { pass2: 'reverse' }, 'a_rev'],
  ['holds of 8 s instead of 4 s', { pass2: 'same', holdMs: 8000 }, 'a_hold'],
  ['no second pass (one pass + back to base)', { pass2: 'none' }, 'a_one'],
  ['one pass, never back to base', { pass2: 'none', close: false }, 'a_noclose'],
  ['one pass, never back to base, every constraint off', { pass2: 'none', close: false, solve: NONE }, 'a_none']
];
ABL.forEach(function (a) { md(rowOf(a[0], cell(a[2], 'template', Object.assign({ gps: withExtra(1) }, a[1])))); });
md('');
md('#### Table 4. Other kinds of GPS error. Two passes, everything on, unless the row says one pass.');
md('| GPS error' + HEAD);
var GOODPHONE = { white: 0.5, corr: 0.4, corrTau: 15, drift: 1.5, driftTau: 900, jumpRate: 1 / 300 };
var OTH = [
  ['white 0.5 m (an optimistic best case)', { white: 0.5 }, 'o_w05', {}],
  ['smoothed 1 m, 10 s memory, no white', { corr: 1, corrTau: 10, white: 0.2 }, 'o_c1', {}],
  ['the same, holds of 8 s', { corr: 1, corrTau: 10, white: 0.2 }, 'o_c1h', { holdMs: 8000 }],
  ['smoothed 2 m, 30 s memory', { corr: 2, corrTau: 30, white: 0.2 }, 'o_c2', {}],
  ['wander 2 m, 30 min memory, white 0.3 m', { white: 0.3, drift: 2, driftTau: 1800 }, 'o_d1800', {}],
  ['wander 2 m, 10 min memory, white 0.3 m', { white: 0.3, drift: 2, driftTau: 600 }, 'o_d600', {}],
  ['the same, one pass + back to base', { white: 0.3, drift: 2, driftTau: 600 }, 'o_d600one', { pass2: 'none' }],
  ['the same, one pass, never back to base', { white: 0.3, drift: 2, driftTau: 600 }, 'o_d600nc', { pass2: 'none', close: false }],
  ['wander 3 m, 5 min memory, white 0.3 m', { white: 0.3, drift: 3, driftTau: 300 }, 'o_d300', {}],
  ['"good phone": 0.5 m white, 0.4 m smoothed, 1.5 m wander (15 min), rare jumps', GOODPHONE, 'o_gp', {}],
  ['the same, one pass + back to base', GOODPHONE, 'o_gpone', { pass2: 'none' }],
  ['the same, phone always claims ±4.7 m', Object.assign({ acc: 'flat' }, GOODPHONE), 'o_gpflat', {}],
  ['the same, phone claims a random ±2-25 m', Object.assign({ acc: 'lying' }, GOODPHONE), 'o_gplie', {}],
  ['the same, he always stands 1 ft closer than asked', GOODPHONE, 'o_gpstance', { stance: 0.3 }]
];
OTH.forEach(function (a) { md(rowOf(a[0], cell(a[2], 'template', Object.assign({ gps: a[1], pass2: 'same' }, a[3]), a[0]))); });
md('');
md('#### Table 5. The two other layouts. Two passes, everything on.');
md('| layout, GPS error' + HEAD);
[['tight', 'tight (24 pieces, some 9 ft apart)'], ['small', 'small (10 pieces, 100 x 70 ft)']].forEach(function (l) {
  md(rowOf(l[1] + ', "good phone"', cell('l_' + l[0] + '_gp', l[0], { gps: GOODPHONE, pass2: 'same' }, l[0] + ' goodphone')));
  md(rowOf(l[1] + ', 1 m + extras', cell('l_' + l[0] + '_x1', l[0], { gps: withExtra(1), pass2: 'same' }, l[0] + ' mix 1')));
  md(rowOf(l[1] + ', 3 m white', cell('l_' + l[0] + '_w3', l[0], { gps: { white: 3 }, pass2: 'same' }, l[0] + ' white 3')));
});
md('');

// what the grade is worth: every two-pass walk above, everything on
md('#### Table 6. What the grade is worth: all ' + POOL.length + ' two-pass walks above, by the grade the app gave.');
md('| grade | walks | every bunker within 5 ft | within 6 ft | within 8 ft | median bunker error |\n|---|---|---|---|---|---|');
var G = {};
['GOOD', 'CHECK', 'POOR'].forEach(function (g) {
  var a = POOL.filter(function (x) { return x.grade === g; });
  G[g] = { n: a.length, w5: a.filter(function (x) { return x.max <= 5; }).length / a.length, w6: a.filter(function (x) { return x.max <= 6; }).length / a.length,
    w8: a.filter(function (x) { return x.max <= 8; }).length / a.length, med: pct(a.map(function (x) { return x.med; }), 0.5) };
  md('| ' + g + ' | ' + G[g].n + ' | ' + p0(G[g].w5) + ' | ' + p0(G[g].w6) + ' | ' + p0(G[g].w8) + ' | ' + f1(G[g].med) + ' ft |');
});
md('');
md('#### Table 7. Is the ± figure honest? Share of bunkers whose real error was inside the radius the app gave ("9 in 10").');
md('| GPS error | one pass + back to base | two passes |\n|---|---|---|');
[['white 1 m', 'w1one', 'w1two'], ['white 3 m', 'w3one', 'w3two'], ['1 m + extras', 'x1one', 'x1two'], ['3 m + extras', 'x3one', 'x3two'], ['wander 2 m, 10 min', 'o_d600one', 'o_d600'], ['"good phone"', 'o_gpone', 'o_gp']]
  .forEach(function (c) { md('| ' + c[0] + ' | ' + p0(R[c[1]].cover) + ' | ' + p0(R[c[2]].cover) + ' |'); });
md('| smoothed 2 m, 30 s | - | ' + p0(R.o_c2.cover) + ' |');
md('| wander 3 m, 5 min | - | ' + p0(R.o_d300.cover) + ' |');
md('| phone claims a random ±2-25 m | - | ' + p0(R.o_gplie.cover) + ' |');

// ---------- what the numbers support (and nothing more) ----------
check('more GPS noise -> more error (one pass)', R.w1one.med < R.w2one.med && R.w2one.med < R.w3one.med && R.w3one.med < R.w5one.med, [R.w1one.med, R.w2one.med, R.w3one.med, R.w5one.med].map(f1));
check('more GPS noise -> more error (two passes)', R.w1two.med < R.w2two.med && R.w2two.med < R.w3two.med && R.w3two.med < R.w5two.med, [R.w1two.med, R.w2two.med, R.w3two.med, R.w5two.med].map(f1));
check('a second pass lowers the median error at every noise level', [1, 2, 3, 5].every(function (w) { return R['w' + w + 'two'].med < R['w' + w + 'one'].med && R['x' + w + 'two'].med < R['x' + w + 'one'].med; }));
check('1 m white, two passes: median under 2.5 ft, 90 % under 4.5 ft', R.w1two.med < 2.5 && R.w1two.p90 < 4.5, [f1(R.w1two.med), f1(R.w1two.p90)]);
check('0.5 m white, two passes: nearly every walk has every bunker within 5 ft', R.o_w05.within5 >= 0.95, p0(R.o_w05.within5));
check('2 m white: even with two passes most walks have a bunker more than 5 ft off', R.w2two.within5 < 0.25, p0(R.w2two.within5));
check('3 m white: a typical bunker is about 5 ft off even with two passes', R.w3two.med > 4 && R.w3two.p90 > 8, [f1(R.w3two.med), f1(R.w3two.p90)]);
check('5 m white: GPS cannot do it (median over 7 ft, never graded GOOD)', R.w5two.med > 7 && R.w5two.grades.GOOD === 0 && R.w5one.grades.GOOD === 0, [f1(R.w5two.med), R.w5two.grades]);
check('1 m + extras: not a map to play on either (under a quarter of walks all within 5 ft)', R.x1two.within5 < 0.25 && R.x1two.grades.GOOD <= SEEDS * 0.05, [p0(R.x1two.within5), R.x1two.grades]);
check('one pass is never graded GOOD, whatever the GPS', Object.keys(R).every(function (k) { return !/one$|plain$|noclose$|none$|nc$/.test(k) || R[k].grades.GOOD === 0; }));
check('the jump guard removes most 15 ft errors at 1 m noise', R.a_all.far < 0.5 * R.a_jump.far && R.a_jump.far > 0.1, [p0(R.a_all.far), p0(R.a_jump.far)]);
check('outlier rejection and the jump guard together cut the worst errors', R.a_all.p90 < R.a_both.p90, [f1(R.a_all.p90), f1(R.a_both.p90)]);
check('no geometric constraint moves the median by more than 0.3 ft (they tidy, they do not beat GPS)', ['a_mid', 'a_tidy', 'a_snake'].every(function (k) { return Math.abs(R[k].med - R.a_all.med) <= 0.3; }), ['a_mid', 'a_tidy', 'a_snake'].map(function (k) { return f1(R[k].med); }));
check('walking back to base helps when GPS wanders', R.o_d600one.med < R.o_d600nc.med, [f1(R.o_d600one.med), f1(R.o_d600nc.med)]);
check('everything on beats plain averaging in every row of tables 1 and 2 (one pass)', [1, 2, 3, 5].every(function (w) { return R['w' + w + 'one'].p90 <= R['w' + w + 'plain'].p90 + 0.2 && R['x' + w + 'one'].p90 <= R['x' + w + 'plain'].p90 + 0.2; }));
check('doubling the hold buys little against smoothed error (under 0.5 ft on the median)', R.o_c1.med - R.o_c1h.med < 0.5 && R.o_c1h.within5 < 0.5, [f1(R.o_c1.med), f1(R.o_c1h.med)]);
check('grade GOOD: at least 9 in 10 such walks have every bunker within 6 ft', G.GOOD.n >= 40 && G.GOOD.w6 >= 0.9, G.GOOD);
check('grade POOR is worse than CHECK is worse than GOOD', G.GOOD.med < G.CHECK.med && (G.POOR.n < 10 || G.CHECK.med < G.POOR.med), [G.GOOD.med, G.CHECK.med, G.POOR.med].map(f1));
check('the ± figure holds for 75-99 % of bunkers in every row of table 7', Object.keys(R).filter(function (k) { return /^(w[13]|x[13])(one|two)$|^o_(d600|d600one|gp|gpone|c2|d300)$/.test(k); }).every(function (k) { return R[k].cover >= 0.75 && R[k].cover <= 0.99; }),
  Object.keys(R).filter(function (k) { return /^(w[13]|x[13])(one|two)$|^o_(d600|d600one|gp|gpone|c2|d300)$/.test(k); }).map(function (k) { return k + ' ' + p0(R[k].cover); }).join(', '));
check('a phone that lies about its accuracy makes the app cautious, not confident', R.o_gplie.grades.GOOD <= R.o_gp.grades.GOOD && R.o_gplie.cover >= 0.85, [R.o_gplie.grades, p0(R.o_gplie.cover)]);
check('callout names: over 95 % right at 1 m, and they degrade with noise', R.w1two.names > 0.95 && R.w5one.names < R.w1one.names, [p0(R.w1two.names), p0(R.w5one.names)]);
check('a full two-pass walk of the template takes 10-16 minutes', R.w1two.minutes > 10 && R.w1two.minutes < 16, f1(R.w1two.minutes));
check('no simulated walk failed to produce a layout', Object.keys(R).every(function (k) { return R[k].n === SEEDS; }));

// The tables in docs/WALK-MAPPING.md must be the ones this run printed (they are the evidence the document rests on).
(function docCheck() {
  var file = path.join(__dirname, '..', 'docs', 'WALK-MAPPING.md');
  if (SEEDS !== 100 || !fs.existsSync(file)) { results.push('SKIP  docs/WALK-MAPPING.md tables (the document quotes the 100-walk run)'); return; }
  var doc = fs.readFileSync(file, 'utf8').split('\n'), rows = MD.join('\n').split('\n').filter(function (l) { return /^\| /.test(l); });
  var missing = rows.filter(function (l) { return doc.indexOf(l) < 0; });
  check('docs/WALK-MAPPING.md shows exactly these tables (' + rows.length + ' rows)', missing.length === 0, missing.slice(0, 2));
})();

console.log(MD.join('\n'));
console.log('\none pass + back to base: ' + f1(R.w1one.minutes) + ' min; two passes: ' + f1(R.w1two.minutes) + ' min (template, simulated walker)\n');
console.log(results.join('\n'));
var skipped = results.filter(function (r) { return /^SKIP/.test(r); }).length;
console.log('\n' + (results.length - fails - skipped) + '/' + (results.length - skipped) + ' passed   (' + SEEDS + ' walks per row, ' + ((Date.now() - T0) / 1000).toFixed(0) + ' s)');
if (process.env.WALK_MD) fs.writeFileSync(process.env.WALK_MD, MD.join('\n') + '\n');
process.exit(fails ? 1 : 0);
