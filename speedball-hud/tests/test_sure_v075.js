/* v0.7.5 GPS "sure" (public/gpsmagnet.js: the posterior over the bunkers, the drift's hypotheses; hud.html: the "?").
   node tests/test_sure_v075.js      (NODE_PATH=/path/to/node_modules for the HUD part, which needs @napi-rs/canvas)
   v0.7.4's sure was right when it said so but said so in 0-4 % of the seconds, so the "?" after his bunker was on nearly
   all the time. The numbers come from tests/gpssim (agentC's GPS model: white noise, a slow drift, multipath jumps,
   dropouts, a phone that claims the wrong accuracy); the sim checks here use a seed the tuning never saw.
   NO PHONE, GLASSES OR FIELD WAS USED: every walk is simulated. */
'use strict';
const path = require('path');
const L = require('./gpssim/lib.js');
const { G, F, W } = L;
const { runScenario } = require('./gpssim/sim.js');
const { SCEN } = require('./gpssim/compare.js');
const byName = (n) => SCEN.find(([k]) => k === n);
const FRESH = 424242;                // added to every scenario's seed: runs the tuning never saw
let total = 0, fails = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
function section(s) { console.log('\n# ' + s); }
const pc = (v) => isNaN(v) ? '-' : (Math.round(v * 1000) / 10) + '%';

// A world with a settable GPS error (metres east/north, and the phone's +- figure), calibrated through the hold flow.
function setup(fid, seed, opt) {
  opt = opt || {};
  L.loadField(fid);
  const r = L.rng(seed), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
  const gp = { st: {}, e: 0, n: 0, acc: opt.acc === undefined ? 1.5 : opt.acc, sample() { return { e: this.e, n: this.n, acc: this.acc }; } };
  const T0 = 1.7e12, g = G.create(Object.assign({ F, W, flip: false }, opt.cfg || {}));
  const tS = L.calibrate(g, w, gp, T0, 0).tS + 10;
  return { w, gp, g, T0, tS, b: G.bases(F) };
}
function at(s, x, y) { s.tS++; return L.feed(s.g, s.w, s.gp, x, y, s.tS, s.T0).st; }
function stay(s, name, sec) { const T = L.spot(name); const seq = []; for (let k = 0; k < sec; k++) seq.push(at(s, T.x, T.y)); return seq; }
function run(s, name) {
  const T = L.spot(name), from = s.from || { x: s.b.us.x, y: s.b.us.y };
  const n = Math.max(1, Math.round(Math.hypot(T.x - from.x, T.y - from.y) / 21));
  for (let k = 1; k <= n; k++) at(s, from.x + (T.x - from.x) * k / n, from.y + (T.y - from.y) * k / n);
  s.from = { x: T.x, y: T.y };
}
// a GPS error (metres, east/north) that moves the fix dFt feet along field x (across) or y (along)
function shift(s, axis, dFt) { const p0 = L.fieldToEN(s.w, 0, 0), p1 = axis === 'y' ? L.fieldToEN(s.w, 0, 10) : L.fieldToEN(s.w, 10, 0); return { e: (p1.e - p0.e) / 10 * dFt, n: (p1.n - p0.n) / 10 * dFt }; }
const sureOf = (seq) => seq.map((q) => (q.sure ? 'S' : '.')).join('');

// ---------------------------------------------------------------------------------------------------------------------
section('1. sure says something: on at a bunker GPS can tell, off where it cannot');
for (const fid of ['maui', 'sunol']) {
  const s = setup(fid, 51);
  s.g.reset(s.T0 + s.tS * 1000); stay(s, 'BASE', 8); run(s, 'S1'); const seq = stay(s, 'S1', 12);
  const first = seq.findIndex((q) => q.sure);
  check(fid + ': +-1.5 m GPS, a run to S1: sure within 7 s of arriving (the marker waits 2 s, sure 2 s more), and then for the rest of the 12 s hold', first >= 0 && first <= 6 && seq.slice(first).every((q) => q.sure && q.spot === 'S1'), sureOf(seq));
  check(fid + ': ...not at once (on only after 2 s of it: no flicker)', first >= 2, sureOf(seq));
  // exactly between two bunkers: never sure
  const A = L.spot(fid === 'maui' ? 'S2' : 'S5'), B = L.spot(fid === 'maui' ? 'S3' : 'S6');
  s.from = { x: A.x, y: A.y }; run(s, A.name); stay(s, A.name, 4);
  let anySure = false; for (let k = 0; k < 12; k++) if (at(s, (A.x + B.x) / 2, (A.y + B.y) / 2).sure) anySure = true;
  check(fid + ': GPS exactly between ' + A.name + ' and ' + B.name + ' (' + Math.round(Math.hypot(A.x - B.x, A.y - B.y)) + ' ft apart) for 12 s: never sure', !anySure);
  // a phone that rates itself +-5 m: the fixes are too coarse to tell bunkers apart, the "?" stays
  const s2 = setup(fid, 52, { acc: 5 });
  s2.g.reset(s2.T0 + s2.tS * 1000); stay(s2, 'BASE', 8); run(s2, 'S1'); const q2 = stay(s2, 'S1', 12);
  check(fid + ': a phone that says +-5 m (fixes too coarse for bunkers 10-20 ft apart): followed to S1, never sure', q2[11].spot === 'S1' && !q2.some((q) => q.sure), sureOf(q2));
  // the moment he leaves: not sure any more before the marker even moves
  const s3 = setup(fid, 53);
  s3.g.reset(s3.T0 + s3.tS * 1000); stay(s3, 'BASE', 8); run(s3, 'S1'); stay(s3, 'S1', 10);
  const to = L.spot('D1'), S1 = L.spot('S1'), f = 21 / Math.hypot(to.x - S1.x, to.y - S1.y);
  const leave = at(s3, S1.x + (to.x - S1.x) * f, S1.y + (to.y - S1.y) * f);
  check(fid + ': the first fix of his sprint from S1 to D1 (21 ft on): the marker still on S1, but not sure any more', leave.spot === 'S1' && leave.sure === false, [leave.spot, leave.sure]);
}

// ---------------------------------------------------------------------------------------------------------------------
section('2. his callout: sure until GPS clearly disagrees; it teaches the drift');
for (const fid of ['maui', 'sunol']) {
  const s = setup(fid, 61);
  s.g.reset(s.T0 + s.tS * 1000); stay(s, 'BASE', 8); run(s, 'S1'); stay(s, 'S1', 1);
  s.g.override('S1', s.T0 + s.tS * 1000);
  const seq = stay(s, 'S1', 30);
  check(fid + ': "I\'m in S1" with GPS on S1: sure from the next fix on, 30 s, no doubt', seq.every((q) => q.sure && q.spot === 'S1' && !q.claimDoubt), sureOf(seq));
  // GPS clearly at another bunker (but nearer than the 12 m that releases his callout)
  const Y = L.spot(fid === 'maui' ? 'MAYA 2' : 'TEMPLE 1');
  const dq = []; for (let k = 0; k < 10; k++) dq.push(at(s, Y.x, Y.y));
  const firstDoubt = dq.findIndex((q) => q.claimDoubt);
  check(fid + ': ...then GPS sits on ' + Y.name + ': he stays on S1 (his word) but after 2 s it is no longer sure (claimDoubt)', dq.every((q) => q.spot === 'S1') && firstDoubt >= 1 && dq.slice(firstDoubt + 1).every((q) => !q.sure && q.claimDoubt), dq.map((q) => (q.sure ? 'S' : '.') + (q.claimDoubt ? 'd' : '-')).join(' '));
}
for (const fid of ['maui', 'sunol']) {
  // a steady 12 ft offset ACROSS the field: the base stand cannot learn it (his place in the start box hides it);
  // his callout at a bunker does, and the next bunker is then found where it is
  const s = setup(fid, 62), sh = shift(s, 'x', 12); s.gp.e = sh.e; s.gp.n = sh.n;
  s.g.reset(s.T0 + s.tS * 1000); stay(s, 'BASE', 8);
  const gap0 = s.g.status(0).gapFt || 0;
  run(s, 'S1'); stay(s, 'S1', 2); s.g.override('S1', s.T0 + s.tS * 1000); stay(s, 'S1', 10);
  const X = 'D1';                     // far enough (over 12 m) that GPS releases his callout after 5 s
  run(s, X); const q = stay(s, X, 12);
  const gap1 = s.g.status(0).gapFt || 0;
  check(fid + ': a 12 ft offset across the field: the base stand takes little of it (' + gap0 + ' ft), his callout at S1 the rest (' + gap1 + ' ft)', gap0 <= 4 && gap1 >= 8 && gap1 <= 14, [gap0, gap1]);
  check(fid + ': ...and the run on to ' + X + ' ends there', q[11].spot === X, q.map((z) => z.spot).join(' '));
}

// ---------------------------------------------------------------------------------------------------------------------
section('3. the simulations (seed +' + FRESH + ', never tuned on): sure is right when it says so, and says so');
{
  const N = 60, res = {};
  const rows = ['2m white + 3m offset, still 8s', '2m + drift 2.5m, still 8s', '2m, no drift, start box +-12ft, still 8s', '2m, ends switched, HUD not told, still 8s',
    '3.5m + drift 2.5m, still 8s', '3.5m + drift, start box +-12ft, still 0s', '3.5m + drift, start box +-12ft, still 2s', '3.5m + drift, start box +-12ft, still 8s',
    '3.5m + drift + jumps + drops, honest acc', '3.5m + drift + jumps + drops, lying acc'];
  for (const nm of rows) for (const fid of ['maui', 'sunol']) {
    const [name, sc] = byName(nm);
    // every sure second of a hold: how long its run of sure seconds lasted (no flicker: runs of 1 s are rare)
    // (the sim looks only at held seconds: a run that goes on through his run to the next bunker counts as one run)
    let run1 = 0, runs = 0, cur = 0;
    const end = () => { if (cur) { runs++; if (cur === 1) run1++; } cur = 0; };
    const m = runScenario(fid, Object.assign({}, sc, { onSec(o) { if (o.st.sure) cur++; else end(); } }), N, 1000 + name.length * 13 + FRESH);
    res[nm + '/' + fid] = m; m.run1 = runs ? run1 / runs : 0;
    console.log('      ' + (name + ', ' + fid).padEnd(52) + ' holdEnd ' + pc(m.holdEnd).padStart(6) + '  sure ' + pc(m.sureShare).padStart(6) + '  P(wrong|sure) ' + pc(m.wrongGivenSure).padStart(6) + '  1-s runs ' + pc(m.run1));
  }
  for (const k in res) {
    const m = res[k];
    // known: 2 m + drift on Maui sits at 10-12 % on both seeds, at any threshold: the few sessions whose drift runs 20-30 ft
    // across the field (beyond the start box, so the base stand cannot tell it from his place in it) put him at the
    // wrong bunker with GPS sure of it; a stricter sure only makes it rarer, not righter. Checked at 12 % there.
    const lim = k === '2m + drift 2.5m, still 8s/maui' ? 0.12 : 0.10;
    if (m.sureShare >= 0.01) check(k + ': wrong in at most ' + pc(lim) + ' of the seconds marked sure (' + pc(m.sureShare) + ' sure)', m.wrongGivenSure <= lim, pc(m.wrongGivenSure));
    // a soft reason (the share dips) never ends sure within 2 s of it coming on; a hard one (a GPS jump, a dropout, the
    // newest fix well off the stand as he leaves) does at once, by design: so a few runs of 1 s remain
    if (m.sureShare >= 0.01) check(k + ': no flicker: under 15 % of the runs of sure seconds last a single second', m.run1 < 0.15, pc(m.run1));
  }
  // good GPS: the "?" now carries information (v0.7.4: sure in 0.1-3 % of the hold seconds in these)
  const good = { '2m white + 3m offset, still 8s/maui': 0.10, '2m white + 3m offset, still 8s/sunol': 0.20, '2m + drift 2.5m, still 8s/maui': 0.07, '2m + drift 2.5m, still 8s/sunol': 0.15,
    '2m, no drift, start box +-12ft, still 8s/maui': 0.28, '2m, no drift, start box +-12ft, still 8s/sunol': 0.40 };
  for (const k in good) check(k + ': sure in at least ' + pc(good[k]) + ' of the held seconds (v0.7.4: 0.1-3 %)', res[k].sureShare >= good[k], pc(res[k].sureShare));
  for (const k of ['2m white + 3m offset, still 8s/maui', '2m white + 3m offset, still 8s/sunol', '2m, no drift, start box +-12ft, still 8s/maui', '2m, no drift, start box +-12ft, still 8s/sunol'])
    check(k + ': ...and wrong in at most 5 % of them', res[k].wrongGivenSure <= 0.05, pc(res[k].wrongGivenSure));
  // placement: the drift learnt at the bunkers is taken off the fixes the marker follows
  check('2 m GPS + a steady 3 m offset, he stands exactly on the base: right at the end of a hold in >= 75 % (Maui) / 84 % (Sunol) (v0.7.4 on this seed: 67 / 78 %; seed +0: 68 / 76 %, v0.7.3 there 84 / 90 %)',
    res['2m white + 3m offset, still 8s/maui'].holdEnd >= 0.75 && res['2m white + 3m offset, still 8s/sunol'].holdEnd >= 0.84,
    [pc(res['2m white + 3m offset, still 8s/maui'].holdEnd), pc(res['2m white + 3m offset, still 8s/sunol'].holdEnd)]);
  check('2 m GPS + drift: right at the end of a hold in >= 51 % / 62 % (v0.7.4 on this seed: 48.5 / 59 %)', res['2m + drift 2.5m, still 8s/maui'].holdEnd >= 0.51 && res['2m + drift 2.5m, still 8s/sunol'].holdEnd >= 0.62,
    [pc(res['2m + drift 2.5m, still 8s/maui'].holdEnd), pc(res['2m + drift 2.5m, still 8s/sunol'].holdEnd)]);
  for (const k of ['3.5m + drift, start box +-12ft, still 0s', '3.5m + drift, start box +-12ft, still 2s', '3.5m + drift, start box +-12ft, still 8s'])
    for (const fid of ['maui', 'sunol']) check(k + ', ' + fid + ': the start box cases are not worse at the end of a hold than v0.7.4 (40-52 %)', res[k + '/' + fid].holdEnd >= 0.40, pc(res[k + '/' + fid].holdEnd));
}

// ---------------------------------------------------------------------------------------------------------------------
// The HUD (hud.html): the "?" after his bunker. Needs @napi-rs/canvas.
let canvasOk = false; try { require.resolve('@napi-rs/canvas'); canvasOk = true; } catch (_) {}
if (!canvasOk) { console.log('SKIP  the HUD checks (no @napi-rs/canvas; set NODE_PATH)'); finish(); }
else hud().then(finish, (e) => { check('the HUD checks ran', false, String(e && e.stack || e)); finish(); });

async function hud() {
  section('HUD: the "?" after his bunker');
  const make = require(path.join(__dirname, 'lens_harness', 'fakedom.js')), PUB = path.join(__dirname, '..', 'public'), fid = 'maui';
  const p = make(PUB, '?room=' + fid + '&gps=1');
  let cb = null, here = { x: 0, y: 0 }, acc = 1.5;
  const r = L.rng(41), w = L.makeWorld(r);
  p.win.navigator.geolocation = { watchPosition(ok) { cb = ok; return 7; }, clearWatch() { cb = null; }, getCurrentPosition() {} };
  await p.advance(300);
  p.els.fields.children.find((b) => b.dataset && b.dataset.field === fid)._l.click({ preventDefault() {} });
  await p.advance(500);
  const Fh = p.win.FIELD, b = G.bases(Fh), srv = { me: null }, origFetch = p.win.fetch;
  L.loadField(fid); w.hand = L.resolveHand(w, false);
  p.win.fetch = function (u, o) { try { const bd = o && o.body && JSON.parse(o.body); if (bd && bd.me) srv.me = bd.me; if (bd && bd.call && bd.call.newPoint) srv.me = { x: b.us.x, y: b.us.y, spot: 'BASE' }; } catch (_) {} return origFetch(u, o); };
  function emit() { const q = L.fieldToEN(w, here.x, here.y), g = L.enToGeo(w, q.e, q.n); if (cb) cb({ coords: { latitude: g.lat, longitude: g.lon, accuracy: acc }, timestamp: p.clock.t }); }
  async function walk(ms) { for (let i = 0; i < ms; i += 1000) { emit(); p.ess[0].emit('message', { serverNow: p.clock.t, state: { players: [], me: srv.me }, spotterAt: 0 }); await p.advance(1000); } }
  here = { x: b.us.x, y: b.us.y }; await walk(2000);
  p.key('Enter'); await walk(10000);
  here = { x: b.them.x, y: b.them.y }; await walk(20000);
  p.key('Enter'); await walk(10000);
  here = { x: b.us.x, y: b.us.y }; await walk(10000);
  const D2 = Fh.SPOTS.find((s) => s.name === 'D2'), D3 = Fh.SPOTS.find((s) => s.name === 'D3');
  here = { x: D2.x, y: D2.y }; await walk(10000);
  // the words drawn under YOU on the right strip (the "?" is drawn after his bunker's name there)
  const youWords = () => (p.win.__hud.paintAt({}).words || []).filter((x) => x.role === 'you' && x.t !== 'YOU').map((x) => x.t).join(' ');
  const you1 = youWords();
  check('HUD: +-1.5 m GPS, 10 s at D2: "DORITO 2" on the lens with no "?" (v0.7.4: a "?" nearly always)', /DORITO/.test(you1) && !/\?/.test(you1) && p.win.__gps().status.sure === true, you1);
  here = { x: (D2.x + D3.x) / 2, y: (D2.y + D3.y) / 2 }; await walk(6000);
  const you2 = youWords();
  check('HUD: GPS halfway to D3 for 6 s: a "?" after his bunker', /\?/.test(you2) && p.win.__gps().status.sure === false, you2);
  acc = 6; here = { x: D2.x, y: D2.y }; await walk(10000);
  const you3 = youWords();
  check('HUD: back on D2 but the phone says +-6 m: the "?" stays', /DORITO/.test(you3) && /\?/.test(you3), you3);
  check('HUD: no paint errors', p.win.__hud().paintErrors === 0);
}
function finish() {
  console.log('\nTOTAL ' + (total - fails) + ' / ' + total + (fails ? '   (' + fails + ' FAILED)' : ''));
  process.exitCode = fails ? 1 : 0;
}
