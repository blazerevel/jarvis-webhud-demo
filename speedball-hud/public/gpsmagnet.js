/* GPS magnet (v0.6, v0.7 additions below): the phone's or the glasses' GPS moves his marker from bunker to bunker. No DOM, no timers, no
   network: every call is given the time. Loads in a browser as window.GPSMAGNET (FIELD and WALKMAP are looked up
   when used, so the script order does not matter) and in Node via require() (pass opt.F and opt.W).

   His rules: the marker always sits behind the nearest bunker (never in open field); it moves only once GPS has
   clearly favoured another bunker for a couple of seconds; every point starts on the base ("like magnets"). A spoken
   "I'm in X" wins (v0.7.4: it holds until GPS shows him clearly and steadily far from X, a new callout or a new point).

   The field frame comes from two held stops: our base, then their base (walkmap.js averages each hold). The base-to-base
   line gives the centre, the direction and the measured length. Which side is the dorito side follows the HUD's own
   side setting (flip) at calibration: flip = false means the snake is on his left when he faces their base from his own,
   so field x+ (dorito) is on his right. A constant GPS offset cancels, because the frame is built from places he stood.
   Units: GPS in degrees, the local plane in metres (walkmap.project), the field in feet as in field.js.

   v0.7, because a phone's GPS error is mostly a slow drift (5-15 ft that wanders over minutes), not noise:
   - re-zero at every point: while he stands calmly on the base before the horn, the gap between where GPS puts him and
     the base tells the drift, and it is taken off every fix of that point.
   - reach limit, after "I'm in X", sure: see v0.7.4.

   v0.7.4 (review fixes; tests/test_gps_v074.js, numbers from tests/gpssim/compare.js):
   - ends: the end he plays from is one absolute state. setFlip() sets it from the HUD's side setting only when that
     setting changes, and never toggles it; an end switch GPS finds by itself mirrors the field across the 50 (base AND
     snake side), it no longer turns it round (snake and dorito were swapped).
   - re-zero: only a calm stand (5 s, no trend, no jump) at the base counts; his own place in the start box (±12 ft
     across, a few ft along) is not taken for drift; what is taken is shrunk by how big the drift has shown itself to be
     and capped; a stand that turns out to be a GPS jump is taken back; a gap from an earlier point fades, it is not
     carried on. Re-zero on is never worse than off in the simulations (start box ±12 ft and walking in included).
   - reach: a fix further than a sprint since the last fix USED (not since the marker moved) is a jump and is not used;
     only 5 fixes in a row that agree with each other move him that far.
   - a dropout: nothing from before it is mixed in, the magnet's wait starts again (one fix after it moves nothing).
   - sure: false for a fix older than 2 s, right after a dropout or a jump, while his callout and GPS disagree, without
     the phone's ± figure, and unless the next bunker is clearly further for how far off GPS may be (noise AND drift).
   - BASE and HOME (3.5 ft apart on some maps) are one place: BASE until he has left the base this point, then HOME.
   - bad input: a fix stamped in the future is taken as when it came; no ± figure is taken as ±8 m; times in seconds are
     turned into ms; a clock that steps back or is off is followed, fixes are not dropped for ever.
   - a new point (reset) is NEW POINT, not the horn: he may still be out on the field; the re-zero waits until he is back
     and standing at the base.

   v0.7.5 (tests/test_sure_v075.js; numbers from tests/gpssim/sure_v075.js): v0.7.4's sure was right when it said so, but
   said so in 0-4 % of the seconds, so the "?" after his bunker was on nearly all the time and told him nothing.
   - sure is a posterior over the bunkers: the mean of the fixes since he stopped (the stand) against each bunker, spread
     by the stand's own noise, what is not known of the drift and where he crouches; "none" (open field) has a share too.
     Sure when his bunker is on top with >= 75 % (isolated bunkers get there with a bigger error than a tight cluster),
     on after 2 s of it, off after 2 s without it or at once below 70 %, when the marker moves, when the newest fix sits
     well off the stand, after a dropout or a jump. Never with fixes noisier than about ±4.3 m (GPS cannot tell bunkers
     10-20 ft apart then: the "?" stays, as it should).
   - the drift is kept as a few weighted hypotheses (a Gaussian mixture), not one number: the base stand narrows them as
     the v0.7.4 re-zero did (same start-box rules), and so does every calm stand at a bunker during the point, weighted by
     which bunker it may have been (or none). The drift learnt this way is also taken off the fixes the marker follows, so
     placement is better too (2 m GPS + 3 m offset, right at the end of a hold: 68/76 % -> about 80/88 %).
   - a calm stand at the base further off than zeroMax is no longer ignored: a drift that big is not ruled out after it.
   - "I'm in X": sure at once and until GPS has clearly put him at another bunker for 2 s (then status.claimDoubt); the
     stand at X teaches the drift, unless GPS clearly says otherwise.
   - status: post (his bunker's share, the top one, "none"), claimDoubt, driftFt (how well the drift is known). */
(function (root) {
  'use strict';

  var FT = 0.3048;
  var CFG = {
    holdMs: 2000,          // FIELD.magnet: another bunker must be clearly nearer this long without a break
    margin: 3,             // FIELD.magnet: "clearly" nearer = at least this many feet...
    marginK: 0.35,         // ...and at least this share of the phone's own ± figure (in feet): weaker GPS must favour more clearly
    maxAcc: 15,            // fixes the phone rates worse than ±15 m are not used (walkmap's poorAcc)
    warnAcc: 8,            // above ±8 m: GPS WEAK on the lens (walkmap's warnAcc)
    staleMs: 5000,         // a fix taken longer ago than this is not used
    lostMs: 6000,          // no fix for this long: NO GPS
    win: 3, winMs: 4000,   // light smoothing: the middle (median) of the last 3 fixes of the last 4 s; one wild fix cannot move it
    lenTol: 0.25,          // a calibration whose base-to-base length is off the map's by more than 25 % is refused
    calAcc: 15,            // a calibration stop the phone rates worse than this (m) is refused
    calHoldMs: 8000,       // hold still this long on each base (walkmap's hold, twice its usual 4 s: done once per field, worth it)
    baseZone: 30,          // ends: on the base marker but standing within 30 ft of THEIR base...
    baseFar: 60,           // ...and at least 60 ft further from ours...
    swapMs: 2500,          // ...for 2.5 s: the teams have switched ends
    // v0.7.4 re-zero: only while he stands CALMLY at the base (no trend in the fixes, spread within the phone's figure)
    // for zeroMs with zeroFixes fixes; only the part of the gap beyond his possible place in the start box is taken.
    zeroMs: 5000, zeroFixes: 5, zeroWinMs: 12000,
    zeroStill: 12,         // "calm": the fixes' spread (per axis) within this many feet, or 1.6 x the phone's figure
    zeroV: 1.5,            // ...and no walk: the fixes' trend under this many ft/s (or what their noise cannot tell apart)
    zeroVK: 2,             // ...(the noise part: this many sigmas of the trend the fixes can show)
    zeroSpeed: 0.8,        // m/s: the phone's own speed above this is walking, not standing (when the phone gives a speed)
    zeroCalmN: 3,          // ...and calm on this many fixes in a row before anything is learnt
    zeroGate: 45,          // only fixes within this many feet of the base spot count as "at the base"
    zeroJumpFt: 25,        // a fix this far (or 2.5 x the phone's figure) from the others: a jump, the stand starts over
    zeroDeadX: 9,          // the start box: this much of the gap across the field is taken as his own place in it...
    zeroDeadY: 3,          // ...and this much along it (he stands at the back line)
    zeroDeadAdapt: true,   // ...less of it once the stands show a drift bigger than zeroDrift
    zeroBoxX: 12,          // ...and beyond that, across the field he may still be anywhere ±12 ft (shrinks what is taken)
    zeroDrift: 8, zeroDriftN: 1,   // drift before any stand has shown it: about 8 ft per axis, worth one stand
    zeroMax: 40,           // a gap bigger than this is not taken (he was not on the base, or the calibration is off). <= 0: no re-zero
    zeroCap: 25,           // the most that is ever taken off
    zeroFarW: 1,           // v0.7.5: a calm stand further than zeroMax: a drift that big gets this weight (against all else) in the drift's hypotheses
    reachFtS: 25, reachFt: 15, reachAccK: 1.5,   // reach: a sprint since the last fix used, plus slack, plus the fix's own spread
    jumpFixes: 5,          // ...a jump is believed only when this many fixes in a row (5 s) agree with each other
    gapMs: 2500,           // no fix used for this long: a dropout (the wait starts again; nothing is sure until sureFixes fixes)
    claimFarM: 12, claimAccK: 2, claimMs: 5000,   // "I'm in X" holds until GPS is further than max(12 m, 2 x ±) from X for 5 s
    skewMs: 1000,          // a fix stamped more than this in the future: taken as when it came
    orderMs: 700,          // a fix stamped before the last one, coming this soon after it: out of order, dropped
    defAcc: 8,             // no ± figure (or 0): taken as ±8 m
    homeFt: 8,             // BASE and HOME closer than this are one place (see cluster())
    baseNearFt: 20, leaveFt: 30,   // seen at the base: within 20 ft; left it (the breakout): beyond 30 ft for holdMs
    // v0.7.5 sure (see sureNow): a posterior over the bunkers. Where he stands is the mean of the fixes since he stopped
    // (the "stand", seg*); how far off it may be is the fixes' own noise over the stand plus what is not known of the drift.
    // The drift is kept as a few weighted hypotheses (mix*), narrowed by the base stands and by every calm stand at a
    // bunker (weighted by which bunker it may have been, or his callout's). Tuned on tests/gpssim (sure_v075.js).
    segMax: 20, segMs: 20000,   // the stand: at most the last 20 fixes / 20 s
    segK: 3,               // ...a new stand starts when the latest 2-8 fixes sit this many sigmas off the ones before them
    segGate: 15, segGateK: 3,   // ...a fix further than this (feet; or 3 x the phone's figure per axis) from its middle is left out
    segKeep: 0,            // ...when the marker moves, the fixes that moved it (his run in) are not kept in the new stand
    driftTauP: 300000,     // what is known of the drift is lost with this time constant (ms; it wanders over minutes)
    driftTauM: 300000,     // ...and each estimate of it fades towards no drift with this one (ms): never carried on at full size
    driftMin: 0,           // feet per axis: the drift's size is taken as at least this (else as the stands show it: driftVar)
    mixMax: 40, mixMin: 0.001,   // the drift's hypotheses: at most this many, the least likely dropped
    mixBroad: 0.03,        // ...and a broad one (no drift learnt, its full size) always kept with this share: never ruled out
    mmOn: true, mmN: 5,    // a calm stand of mmN fixes at a bunker (live, not the base) teaches the drift
    mmKP: 1,               // ...weighing the bunkers with what is not known of the drift taken this many times (a stand may be the wrong bunker)
    openP: 0.05,           // prior share of "at none of the bunkers" (open field, on the move)
    tailW: 0.15, tailK: 4, // sure: each drift hypothesis also as a heavy tail, this share with this x its spread
    crouch: 2.5,           // feet: where behind the bunker he crouches (the spot is its middle)
    sureNeff: 8,           // the stand's noise falls as 1/sqrt(n) up to this many fixes (a phone's fixes are not independent)
    sureKP: 1.7, sureKR: 1,   // the spread used for sure: this x what is not known of the drift + this x the stand's own noise...
    sureNoise0: 6.6, sureNoiseExp: 3,   // ...the drift's part x (noise / 6.6 ft per axis)^3 above it: noisier fixes, more stands taken for the wrong bunker
    sureNoiseMax: 9.5,     // never sure with fixes noisier than this (feet per axis, a phone's ±4.3 m): GPS cannot tell bunkers 10-20 ft apart then
    sureAccK: 1.5,         // what is not known of the drift is taken as at most this x the phone's own figure (per axis)
    sureP: 0.75,           // sure: his bunker is on top with at least this share of the posterior...
    sureOffP: 0.7,         // ...once sure, it goes at once below this share (else after sureOffMs under sureP)
    sureOnMs: 2000, sureOffMs: 2000,   // no flicker: on after 2 s of it, off (short of a hard reason) after 2 s without it
    sureSegN: 2,           // ...with at least this many fixes in the stand
    leaveK: 3.2, leave2K: 2,   // ...and not while the newest fix sits this many sigmas off the stand, or the newest two this many (he may be leaving)
    claimW: 0.9,           // "I'm in X": X's prior share when the stand at X teaches the drift...
    claimLearnP: 0.3,      // ...which it does only when GPS alone gives X at least this share
    claimSureP: 0.15, claimClearP: 0.6,   // "I'm in X" is sure until X falls under this share of the posterior with another bunker (or none) on top with claimClearP, for 2 s
    sureFixes: 3, sureAgeMs: 2000   // ...and only with this many fixes since a dropout, the last at most 2 s old
  };

  function num(v) { return typeof v === 'number' && isFinite(v); }
  // a time in seconds since 1970 (1e9..1e11) is taken as seconds and turned into ms; small test clocks are left alone
  function ms(v) { return num(v) && v >= 1e9 && v < 1e11 ? v * 1000 : v; }
  function cfg(opt) { var c = {}, k; for (k in CFG) c[k] = opt && opt[k] !== undefined ? opt[k] : CFG[k]; return c; }
  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  function spotByName(F, name) {
    if (typeof name !== 'string') return null;
    var n = name.trim().toLowerCase(), i;
    for (i = 0; i < F.SPOTS.length; i++) if (String(F.SPOTS[i].name).toLowerCase() === n) return F.SPOTS[i];
    return null;
  }
  // The two base spots of the field model, and how far apart they are (feet).
  function bases(F) {
    var us = spotByName(F, 'BASE'), them = spotByName(F, 'their BASE');
    if (!us || !them) return null;
    return { us: us, them: them, len: Math.hypot(us.x - them.x, us.y - them.y), midY: (us.y + them.y) / 2 };
  }

  // Two reduced stops (walkmap.reduceStop / holdStatus .stop: {e, n, acc}, metres on the plane of origin) -> a calibration.
  // Refused (ok: false, why) when a stop is missing or too weak, the bases are the same spot, or the measured length is
  // off the map's by more than lenTol. flip: the HUD's side setting when it was made.
  function calibrate(us, them, origin, flip, opt) {
    var c = cfg(opt), F = (opt && opt.F) || root.FIELD, b = F && bases(F), lenM, ratio;
    if (!b) return { ok: false, why: 'NO MAP' };
    if (!origin || !num(origin.lat) || !num(origin.lon)) return { ok: false, why: 'NO GPS' };
    if (!us || !them || !num(us.e) || !num(us.n) || !num(them.e) || !num(them.n)) return { ok: false, why: 'NO GPS' };
    if ((num(us.acc) && us.acc > c.calAcc) || (num(them.acc) && them.acc > c.calAcc)) return { ok: false, why: 'GPS TOO WEAK' };
    lenM = Math.hypot(us.e - them.e, us.n - them.n);
    if (lenM < 6) return { ok: false, why: 'BASES TOO CLOSE', lenFt: Math.round(lenM / FT) };
    ratio = (lenM / FT) / b.len;
    if (Math.abs(ratio - 1) > c.lenTol) return { ok: false, why: 'LENGTH OFF ' + Math.round(Math.abs(ratio - 1) * 100) + '%', ratio: ratio, lenFt: Math.round(lenM / FT), mapFt: Math.round(b.len) };
    return { ok: true, ratio: ratio, lenFt: Math.round(lenM / FT), mapFt: Math.round(b.len),
      cal: { v: 1, origin: { lat: origin.lat, lon: origin.lon }, us: { e: us.e, n: us.n }, them: { e: them.e, n: them.n }, flip: !!flip, mirror: false } };
  }
  function validCal(cal) {
    return !!cal && typeof cal === 'object' && cal.v === 1 && cal.origin && num(cal.origin.lat) && num(cal.origin.lon) &&
      cal.us && num(cal.us.e) && num(cal.us.n) && cal.them && num(cal.them.e) && num(cal.them.n) &&
      Math.hypot(cal.us.e - cal.them.e, cal.us.n - cal.them.n) >= 6;
  }

  function create(opt) {
    opt = opt || {};
    var c = cfg(opt);
    function Fm() { return opt.F || root.FIELD; }
    function Wm() { return opt.W || root.WALKMAP; }
    var g = { cal: null, flip: !!opt.flip, swapped: false, mag: null, raw: [], win: [], rec: [], last: null, lastAt: 0, step: null, hold: null,
      origin: null, stops: {}, far: 0, pos: null, events: [],
      mix: null, mixT: 0, seg: null, sst: null, post: null, zero: null, zeroed: false, claim: null, sure: false,
      good: null, pend: [], useAt: null, useT: null, acq: 0, jumping: false, clk: 0, staleRun: null, phase: 'walk', seenBase: false, farSince: 0, dhist: [] };

    function magnet() {
      if (!g.mag) g.mag = Fm().magnet({ holdMs: c.holdMs, margin: c.margin, side: 'us', gapMs: c.gapMs });
      return g.mag;
    }
    // The spot the magnet is on, looked up again by name (a reloaded or flipped map has new spot objects).
    function curSpot() {
      var m = magnet(), s = m.cur ? spotByName(Fm(), m.cur.name) : null;
      if (!s) s = m.reset();
      m.cur = s;
      return s;
    }
    // v0.7.4: the end he plays from is ONE absolute state (g.swapped). The calibration's side setting (cal.flip) says how
    // the field lay from the end it was made at; from the other end the field is the mirror image across the 50: our
    // base is the other stop AND the snake is on his other hand, so both turn together. (v0.7 took the hand from the
    // HUD's flip, so an end switch found by GPS alone turned the field round instead of mirroring it: snake and dorito
    // swapped.)
    function frame() {
      var cal = g.cal, U, T, h;
      if (!cal) return null;
      U = g.swapped ? cal.them : cal.us; T = g.swapped ? cal.us : cal.them;
      h = (cal.flip ? -1 : 1) * (g.swapped ? -1 : 1) * (cal.mirror ? -1 : 1);
      return { ox: (U.e + T.e) / 2, oy: (U.n + T.n) / 2, theta: Math.atan2(U.n - T.n, U.e - T.e), h: h, lenM: Math.hypot(U.e - T.e, U.n - T.n) };
    }
    // A GPS fix -> field feet: across the field 1:1, along it stretched so that the two bases land on the map's base spots.
    function toField(lat, lon) {
      var fr = frame(), b = bases(Fm()), p, q;
      if (!fr || !b) return null;
      p = Wm().project(g.cal.origin, lat, lon);
      q = Wm().toField(fr, p.e, p.n);
      return { x: q.x, y: b.midY + q.y * b.len / (fr.lenM / FT) };
    }
    function clearWin() { g.win = []; g.seg = null; g.sst = null; g.sure = false; g.far = 0; g.pos = null; g.good = null; g.pend = []; g.acq = 0; g.jumping = false; }
    // the frame turned (ends, mirror): nothing learnt in the old frame is kept
    function frameChanged() { clearWin(); g.mix = null; g.zeroed = false; if (g.zero) g.zero = newZero(); g.claim = null; }
    function newZero() { return { pts: [], alt: [], prev: null, calm: 0 }; }
    // BASE and HOME: on some maps HOME's spot is 3.5 ft in front of the base, closer than any GPS can tell apart. They
    // are one place: before he has been seen leaving the base this point it is BASE, after that it is HOME.
    function cluster() {
      var F = Fm(), B = spotByName(F, 'BASE'), H = spotByName(F, 'HOME');
      return B && H && Math.hypot(B.x - H.x, B.y - H.y) <= c.homeFt ? { B: B, H: H } : null;
    }
    function inCluster(name) { return name === 'BASE' || name === 'HOME'; }
    // v0.7.5: the drift (field feet, per axis), kept as a few weighted hypotheses (a Gaussian mixture): the base stands
    // narrow it, and so does every stand at a bunker, weighted by which bunker it may have been (or none). Each hypothesis
    // is known less and less as time goes by (driftTauP) and fades towards no drift (driftTauM): nothing is carried on at
    // full size. Before anything was learnt: one hypothesis, no drift, known as well as the drift's own size (driftVar).
    function mixD() { return Math.max(driftVar(), c.driftMin * c.driftMin); }
    function mixAt(t) {
      var D = mixD(), dt, a, b;
      if (!g.mix) return [{ w: 1, x: 0, y: 0, Px: D, Py: D }];
      dt = num(t) ? Math.max(0, t - g.mixT) : 0; a = Math.exp(-dt / c.driftTauM); b = Math.exp(-2 * dt / c.driftTauP);
      return g.mix.map(function (k) { return { w: k.w, x: k.x * a, y: k.y * a, Px: D + (Math.min(k.Px, D) - D) * b, Py: D + (Math.min(k.Py, D) - D) * b }; });
    }
    // the mixture as one estimate: its mean, and its spread (each hypothesis's and theirs around the mean)
    function moments(mix) {
      var x = 0, y = 0, Px = 0, Py = 0, W = 0;
      mix.forEach(function (k) { W += k.w; x += k.w * k.x; y += k.w * k.y; }); x /= W; y /= W;
      mix.forEach(function (k) { Px += k.w * (k.Px + (k.x - x) * (k.x - x)); Py += k.w * (k.Py + (k.y - y) * (k.y - y)); });
      return { x: x, y: y, Px: Px / W, Py: Py / W };
    }
    function driftAt(t) { var m = moments(mixAt(t)); m.none = !g.mix; return m; }
    function pruneMix(mix) {
      var W = 0, D = mixD();
      mix.forEach(function (k) { W += k.w; });
      if (c.mixBroad > 0) mix.push({ w: W * c.mixBroad, x: 0, y: 0, Px: D, Py: D, broad: true });   // drift beyond what was learnt: never ruled out
      W = 0;
      mix.sort(function (a, b) { return b.w - a.w; }); mix = mix.slice(0, c.mixMax);
      mix.forEach(function (k) { W += k.w; }); mix = mix.filter(function (k) { return k.w / W >= c.mixMin; });
      W = 0; mix.forEach(function (k) { W += k.w; }); mix.forEach(function (k) { k.w /= W; });
      return mix;
    }
    // A stand with mean (zx, zy) (raw field feet) and noise R (per axis, feet squared) at one of the places cands
    // ({x, y, w: prior share}) or at none of them (open: prior share openP, spread over the whole field): which place, and
    // what the drift is under each. Returns the share of each place, of none, and the updated mixture.
    function assign(mix, zx, zy, R, cands, openP, postOnly, KP) {
      // for sure (postOnly): every hypothesis also with a heavy tail (its drift tailK x as uncertain, share tailW): a drift
      // far beyond what was learnt is rare, but it is what makes a sure bunker wrong
      if (postOnly && c.tailW > 0) mix = mix.reduce(function (a, m) { a.push({ w: m.w * (1 - c.tailW), x: m.x, y: m.y, Px: m.Px, Py: m.Py }, { w: m.w * c.tailW, x: m.x, y: m.y, Px: m.Px * c.tailK, Py: m.Py * c.tailK }); return a; }, []);
      var out = [], post = cands.map(function () { return 0; }), po = 0, S = 0, k, j, KR = c.sureKR, u = 1 / (Fm().WIDTH * Fm().LENGTH);
      for (k = 0; k < mix.length; k++) {
        var m = mix[k], vx = m.Px * KP + R * KR, vy = m.Py * KP + R * KR, nz = 1 / (2 * Math.PI * Math.sqrt(vx * vy)), kx = m.Px / (m.Px + R), ky = m.Py / (m.Py + R);
        for (j = 0; j < cands.length; j++) {
          var ex = zx - cands[j].x - m.x, ey = zy - cands[j].y - m.y, l = m.w * cands[j].w * nz * Math.exp(-0.5 * (ex * ex / vx + ey * ey / vy));
          post[j] += l; S += l;
          if (l > 0 && !postOnly) out.push({ w: l, x: m.x + kx * ex, y: m.y + ky * ey, Px: m.Px * (1 - kx), Py: m.Py * (1 - ky) });
        }
        if (openP > 0) { var lo = m.w * openP * u; po += lo; S += lo; if (!postOnly) out.push({ w: lo, x: m.x, y: m.y, Px: m.Px, Py: m.Py }); }
      }
      if (!(S > 0)) return null;
      return { post: post.map(function (v) { return v / S; }), open: po / S, mix: postOnly ? null : pruneMix(out) };
    }
    function accFtOf(list) { var a = median(list.map(function (q) { return q.acc; })); return (num(a) ? a : c.defAcc) / FT; }

    g.toField = toField;
    g.spot = function () { return curSpot(); };
    // The HUD's side setting, an ABSOLUTE state: flip equal to the calibration's = the end it was made at, else the other
    // end. Called with the same value again (the HUD calls it every tick) it changes nothing, so an end switch GPS found
    // by itself stays; only a change of the setting sets the end, and it sets it, it never toggles it.
    g.setFlip = function (flip) {
      flip = !!flip;
      if (flip === g.flip) return false;
      g.flip = flip;
      if (g.cal) { var sw = flip !== g.cal.flip; if (sw !== g.swapped) { g.swapped = sw; frameChanged(); } }
      return true;
    };
    // The fallback: GPS has his left and right the wrong way round (he runs up the snake, the marker goes up the doritos).
    g.setMirror = function (on) { if (!g.cal) return false; g.cal.mirror = !!on; frameChanged(); return true; };
    // A kept calibration is used only if it still fits the map (the room's map may have been changed since).
    g.load = function (cal) {
      var b = bases(Fm());
      if (!validCal(cal) || !b) return false;
      if (Math.abs(Math.hypot(cal.us.e - cal.them.e, cal.us.n - cal.them.n) / FT / b.len - 1) > c.lenTol) return false;
      g.cal = { v: 1, origin: { lat: cal.origin.lat, lon: cal.origin.lon }, us: { e: cal.us.e, n: cal.us.n }, them: { e: cal.them.e, n: cal.them.n },
        flip: !!cal.flip, mirror: !!cal.mirror };
      g.swapped = g.flip !== g.cal.flip;                         // made from the other end: our base is the other stop
      frameChanged();
      return true;
    };
    // What to keep (localStorage on the HUD side): always written as seen from the end it was made at.
    g.calibration = function () { return g.cal ? JSON.parse(JSON.stringify(g.cal)) : null; };
    g.forget = function () { g.cal = null; g.swapped = false; frameChanged(); };

    // ---- calibration: two held stops ----
    // calStart(): the steps begin (the old calibration stays in use until a new one is made). Then for each stop
    // calBegin(step, t) when he taps, and calTick(t) until it is done.
    g.calStart = function () { g.step = 'us'; g.hold = null; g.stops = {}; g.origin = null; };
    g.calBegin = function (which, t) {
      if (which !== 'us' && which !== 'them') return false;
      g.step = which; g.hold = { start: ms(t) };
      return true;
    };
    g.calCancel = function () { g.step = null; g.hold = null; g.stops = {}; g.origin = null; };
    // Where the hold stands: {step, done, ok, progress, why}. When the second stop is done, the calibration is made
    // (result.cal) or refused (result.why); either way the steps are over.
    g.calTick = function (t) {
      var W = Wm(), hs, r, res, which = g.step;
      t = ms(t);
      if (!which) return { step: null };
      if (!g.hold) return { step: which, done: false, waiting: true };            // waiting for his tap
      if (!g.origin) { var f0 = null; for (var i = 0; i < g.raw.length; i++) if (g.raw[i].t >= g.hold.start) { f0 = g.raw[i]; break; } if (f0) g.origin = { lat: f0.lat, lon: f0.lon }; }
      if (!g.origin) {
        // No fix at all since the tap (location refused, indoors, no signal): end the hold after the longest hold
        // instead of waiting for ever, so the lens says NO GPS FIX and asks for a new tap.
        if (t - g.hold.start >= Math.max(15000, 2 * c.calHoldMs)) { g.hold = null; return { step: which, done: true, ok: false, progress: 1, why: 'NO GPS FIX' }; }
        return { step: which, done: false, progress: Math.min(0.97, (t - g.hold.start) / c.calHoldMs), why: 'NO GPS FIX YET' };
      }
      hs = W.holdStatus(g.raw, g.hold.start, t, { origin: g.origin, holdMs: c.calHoldMs, maxHoldMs: Math.max(15000, 2 * c.calHoldMs) });
      res = { step: which, done: false, progress: hs.progress, why: hs.why ? String(hs.why).toUpperCase() : '' };
      if (!hs.done) return res;
      g.hold = null;
      r = hs.stop;
      if (!hs.ok || !r || !r.ok) { res.done = true; res.ok = false; res.why = 'NO GPS FIX'; return res; }
      if (r.split || r.acc > c.calAcc) { res.done = true; res.ok = false; res.why = r.split ? 'GPS JUMPED' : 'GPS TOO WEAK'; return res; }
      g.stops[which] = r;
      res.done = true; res.ok = true;
      if (which === 'us') { g.step = 'them'; res.next = 'them'; return res; }
      var made = calibrate(g.stops.us, g.stops.them, g.origin, g.flip, { F: Fm(), lenTol: c.lenTol, calAcc: c.calAcc });
      g.step = null; g.stops = {}; g.origin = null;
      res.next = null; res.cal = made.ok; res.ratio = made.ratio; res.lenFt = made.lenFt; res.mapFt = made.mapFt;
      if (!made.ok) { res.ok = false; res.why = made.why; return res; }
      g.cal = made.cal; g.swapped = false; frameChanged(); magnet().reset(); g.phase = 'walk'; g.seenBase = false; g.zero = newZero();
      return res;
    };

    // ---- the point ----
    // A new point: the marker is on the base. The HUD calls this at NEW POINT, not at the horn, so he may still be out on
    // the field walking back: the marker follows GPS as usual, and the re-zero waits until he is back and standing calmly
    // at the base. A gap learnt last point is not carried on as it was: it fades (biasAt).
    g.reset = function (t) {
      t = ms(t);
      if (g.seg) segEnd(g.seg, g.seg.pts);
      clearWin(); g.zeroed = false; g.zero = c.zeroMax > 0 ? newZero() : null;
      g.claim = null; g.phase = 'walk'; g.seenBase = false; g.farSince = 0;
      return magnet().reset();
    };
    // A callout put him at this spot ("I'm in X"). His word wins: the marker stays on X until GPS shows him clearly and
    // steadily away from it (further than claimFarM metres and claimAccK x the phone's figure, for claimMs without a gap),
    // or a new callout, or a new point.
    g.override = function (name, t) {
      var s = spotByName(Fm(), name), m = magnet();
      t = ms(t);
      if (!s) return null;
      m.cur = s; m.cand = null; m.since = 0; g.far = 0;
      g.claim = { name: s.name, at: num(t) ? t : null, away: 0 };
      if (g.seg) g.seg.pts = g.seg.pts.slice(-2);                     // the stand at X starts about now
      g.sst = { on: true, spot: s.name, condSince: 0, offSince: 0 };    // his word: sure until GPS clearly disagrees
      if (s.name !== 'BASE') { g.zero = null; g.phase = 'live'; g.seenBase = true; }   // he said he left the base: stop learning the gap
      return s;
    };

    // ---- one fix ----
    // f: {lat, lon, acc (m, the phone's ± figure), t (ms, when the fix was taken), speed (m/s, optional)}; now: the time now (ms).
    // Returns the spot when the marker moved, else null.
    g.fix = function (f, now) {
      var p, m, before, s, best, here, accFt, mg, x, y, b, i, kept, t, accRaw, accU, q, bi, dt, lim, d, excl, cl;
      if (!f || !num(f.lat) || !num(f.lon) || Math.abs(f.lat) > 90 || Math.abs(f.lon) > 180 || !num(f.t)) return null;
      t = ms(f.t) + g.clk;
      now = num(now) ? ms(now) : t;
      if (t > now + c.skewMs && g.clk) { g.clk = 0; t = ms(f.t); }               // the fix clock was put right again
      if (t > now + c.skewMs) t = now;                                            // stamped in the future (a clock ahead): when it came
      if (now - t > c.staleMs) {
        // old: a cached reading or one that came late... or a fix clock that is behind. Fixes that keep coming "old"
        // while their own times move on with ours are a clock that is off: its offset is taken out, they are not dropped for ever.
        var sr = g.staleRun;
        if (sr && t > sr.t && Math.abs((t - sr.t) - (now - sr.now)) <= 1500) sr.n++; else sr = g.staleRun = { n: 1 };
        sr.t = t; sr.now = now;
        if (sr.n < 3) return null;
        g.clk += now - t; t = now; g.staleRun = null;
      } else g.staleRun = null;
      if (g.last && t <= g.last.t) {
        if (f.lat === g.last.lat && f.lon === g.last.lon && ms(f.t) === g.last.ft) return null;   // the same reading again
        if (now - g.lastAt < c.orderMs) return null;                               // out of order, just behind a newer one
        t = g.last.t + Math.max(1, now - g.lastAt);                                // the fix clock stepped back: counted from when it came
      }
      accRaw = num(f.acc) && f.acc > 0 ? f.acc : NaN;
      accU = num(accRaw) ? accRaw : c.defAcc;                                      // no ± figure (some providers): taken as defAcc
      g.last = { lat: f.lat, lon: f.lon, acc: accRaw, t: t, ft: ms(f.t) }; g.lastAt = now;
      g.raw.push(g.last);
      while (g.raw.length && (g.raw.length > 120 || t - g.raw[0].t > 30000)) g.raw.shift();
      if (g.step || !g.cal) return null;                                           // calibrating, or not yet calibrated: nothing moves
      if (!(accU <= c.maxAcc)) { g.sure = false; return null; }                    // too weak to trust: he stays where he is
      p = toField(f.lat, f.lon);
      if (!p) return null;
      b = bases(Fm());
      // a gap in the fixes (dropout): a fresh start, nothing from before the gap is mixed in, and nothing is sure for a while
      if (g.useT !== null && t - g.useT > c.gapMs) { if (g.seg) segEnd(g.seg, g.seg.pts); g.win = []; g.seg = null; g.acq = 0; g.pend = []; if (g.claim) g.claim.away = 0; if (g.zero) { g.zero.pts = []; g.zero.alt = []; g.zero.calm = 0; } }
      // v0.7 re-zero, on the raw position (before any gap is taken off)
      if (g.zero && b) zeroStep(p, t, accU / FT, b, num(f.speed) && f.speed >= 0 ? f.speed : NaN);
      bi = driftAt(t);
      q = { x: p.x - bi.x, y: p.y - bi.y };
      // reach: a fix further from where he was than a sprint since the last fix that was used (plus the fixes' own
      // spread) is a GPS jump: it is not used. Only a run of fixes that agree with each other moves him that far.
      g.jumping = false;
      if (g.pos && g.good) {
        dt = Math.max(0, (t - g.good.t) / 1000);
        lim = c.reachFtS * dt + c.reachFt + c.reachAccK * accU / FT;
        d = Math.hypot(q.x - g.pos.x, q.y - g.pos.y);
        // while fixes are being thrown out as a jump, one that sits with them (nearer them than him) is the same jump, however
        // long it lasts: the reach does not grow while GPS is away
        if (g.pend.length && Math.hypot(q.x - g.pend[g.pend.length - 1].x, q.y - g.pend[g.pend.length - 1].y) < d) d = Infinity;
        if (d > lim) {
          var pd = g.pend, lp = pd[pd.length - 1];
          if (lp && Math.hypot(q.x - lp.x, q.y - lp.y) > c.reachFtS * Math.max(0, (t - lp.t) / 1000) + c.reachFt + c.reachAccK * accU / FT) pd.length = 0;
          pd.push({ x: q.x, y: q.y, t: t, acc: accU });
          if (pd.length < c.jumpFixes) { g.jumping = true; g.sure = false; g.sst = null; g.useAt = now; g.useT = t; return null; }
          pd.pop(); g.win = pd.slice(-(c.win - 1)); g.pend = []; g.acq = pd.length;   // they agree: he really is there
          if (g.seg) segEnd(g.seg, g.seg.pts);
          g.seg = { pts: pd.map(function (r) { return { x: r.x + bi.x, y: r.y + bi.y, t: r.t, acc: r.acc }; }), excl: null, claim: null };
        } else g.pend = [];
      }
      g.useAt = now; g.useT = t; g.acq++;
      g.win.push({ x: q.x, y: q.y, t: t, acc: accU });
      kept = []; for (i = 0; i < g.win.length; i++) if (t - g.win[i].t <= c.winMs) kept.push(g.win[i]);
      g.win = kept.slice(-c.win);
      segAdd({ x: p.x, y: p.y, t: t, acc: accU }, num(f.speed) && f.speed >= 0 ? f.speed : NaN);
      x = median(g.win.map(function (r) { return r.x; })); y = median(g.win.map(function (r) { return r.y; }));
      g.pos = { x: x, y: y, t: t }; g.good = { x: q.x, y: q.y, t: t };
      m = magnet(); before = curSpot();
      // Ends: on the base marker, yet clearly at THEIR base for a while: the teams switched ends (and the HUD was not told).
      // He now plays from the other end: the field is mirrored across the 50 (our base is the other stop, the snake on
      // his other hand). He stays on the base meanwhile.
      if (b && before.name === 'BASE' && !g.claim && Math.hypot(x - b.them.x, y - b.them.y) <= c.baseZone &&
          Math.hypot(x - b.us.x, y - b.us.y) - Math.hypot(x - b.them.x, y - b.them.y) >= c.baseFar) {
        if (!g.far) g.far = t;
        if (t - g.far >= c.swapMs) { g.swapped = !g.swapped; frameChanged(); g.events.push({ t: 'ends', at: t }); }
        g.sure = false;
        return null;
      }
      g.far = 0;
      accFt = accFtOf(g.win);
      // where in the point he is: seen back at the base after the new point, then gone from it (the breakout)
      if (b) {
        var dB = Math.hypot(x - b.us.x, y - b.us.y);
        if (dB <= c.baseNearFt) g.seenBase = true;
        if (g.phase !== 'live' && g.seenBase) {
          if (dB > c.leaveFt) { if (!g.farSince) g.farSince = t; if (t - g.farSince >= c.holdMs) goLive(); } else g.farSince = 0;
        }
      }
      cl = cluster();
      excl = cl ? (g.phase === 'live' ? 'BASE' : 'HOME') : null;
      // his callout holds until GPS shows him clearly and steadily away from it
      if (g.claim) {
        var cs = spotByName(Fm(), g.claim.name), farFt = Math.max(c.claimFarM / FT, c.claimAccK * accFt);
        if (cs && Math.hypot(x - cs.x, y - cs.y) > farFt) { if (!g.claim.away) g.claim.away = t; if (t - g.claim.away >= c.claimMs) g.claim = null; }
        else g.claim.away = 0;
        if (g.claim && cs) { m.cur = cs; m.cand = null; m.lastT = t; sureNow(cs, x, y, accFt, excl, t); return cs.name !== before.name ? cs : null; }
      }
      // "Clearly": the other bunker must be nearer by the magnet's margin AND by a share of the phone's own ± figure.
      mg = Math.max(c.margin, c.marginK * accFt);
      best = nearestEx(x, y, excl);
      here = Math.hypot(before.x - x, before.y - y);
      if (best && best.name !== before.name && best.d + mg > here) { x = before.x; y = before.y; }   // not clearly: the magnet's wait starts over
      s = m.feed(x, y, t, excl);
      s = curSpot();
      if (s.name !== before.name && g.phase !== 'live' && g.seenBase && !inCluster(s.name)) goLive();   // he broke out to a bunker
      if (s.name !== before.name && g.seg) { segEnd(g.seg, g.seg.pts.slice(0, -2)); g.seg.pts = c.segKeep ? g.seg.pts.slice(-c.segKeep) : []; }   // the marker moved: a new stand
      sureNow(s, g.pos.x, g.pos.y, accFt, excl, t);
      return s.name !== before.name ? s : null;
    };
    // how big the drift has shown itself to be (per axis, feet squared): the along-the-field gaps of the stands so far
    function driftVar() { var hs = 0, i; for (i = 0; i < g.dhist.length; i++) hs += g.dhist[i]; return (hs + c.zeroDriftN * c.zeroDrift * c.zeroDrift) / (g.dhist.length + c.zeroDriftN); }
    function goLive() { if (g.zero && g.zeroed && num(g.zero.dnow)) { g.dhist.push(g.zero.dnow); if (g.dhist.length > 8) g.dhist.shift(); } g.phase = 'live'; g.zero = null; g.farSince = 0; }
    function nearestEx(x, y, excl) {
      var F = Fm(), best = null, bd = Infinity;
      F.SPOTS.forEach(function (s) { if (s.side !== 'us' || s.name === excl) return; var d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = s; } });
      return best ? { name: best.name, x: best.x, y: best.y, d: bd } : null;
    }
    // ---- v0.7.5: the stand and sure ----
    // The stand: the fixes since he stopped moving (raw field feet, before the drift is taken off). It ends when the last
    // 3 fixes sit clearly off the rest (he moved on), when the phone's own speed says he walks, when the marker moves,
    // after a dropout or a jump, at a new point. A stand that ends after he stood calmly at a bunker (live, not the base)
    // teaches the drift (segEnd).
    function segAdd(p, speed) {
      var sg = g.seg, pts, n, i, ax = 0, ay = 0, bx = 0, by = 0, thr;
      if (sg && speed > c.zeroSpeed) { segEnd(sg, sg.pts); sg = null; g.sst = null; }
      if (!sg) sg = g.seg = { pts: [], excl: null, claim: null };
      pts = sg.pts; pts.push(p);
      while (pts.length > c.segMax || (pts.length && p.t - pts[0].t > c.segMs)) pts.shift();
      n = pts.length;
      // he moved on: the latest 2-8 fixes sit clearly off the ones before them (the clearest such split is taken)
      var best = 1, bj = -1, j, sw;
      for (j = Math.max(2, n - 8); j <= n - 2; j++) {
        ax = ay = bx = by = 0;
        for (i = 0; i < j; i++) { ax += pts[i].x; ay += pts[i].y; } ax /= j; ay /= j;
        for (i = j; i < n; i++) { bx += pts[i].x; by += pts[i].y; } bx /= n - j; by /= n - j;
        sw = segNoise(pts.slice(0, j));
        thr = c.segK * sw * Math.sqrt(1 / (n - j) + 1 / j) * 1.18;          // 1.18: a distance in 2-D
        if (Math.hypot(bx - ax, by - ay) / thr > best) { best = Math.hypot(bx - ax, by - ay) / thr; bj = j; }
      }
      if (bj > 0) { segEnd(sg, pts.slice(0, bj)); sg.pts = pts.slice(bj); g.sst = null; }   // a new stand: sure starts over
    }
    // a stand is over: if he stood calmly at a bunker, it teaches the drift (weighted by which bunker it may have been,
    // or none; his callout names it, unless GPS clearly says otherwise)
    function segEnd(sg, pts) {
      if (!sg || !g.cal || g.phase !== 'live' || !c.mmOn) return;
      pts = inliers(pts);
      var n = pts.length, cm, R, t, L, r, N, cl;
      if (n < c.mmN) return;
      cm = calmOf(pts, segNoise(pts) * 1.5); if (!cm) return;                         // he was moving
      R = segR(pts); t = pts[n - 1].t; L = places(sg.excl); N = L.length;
      cl = sg.claim && L.some(function (o) { return o.name === sg.claim; }) ? sg.claim : null;
      if (cl) {
        // his callout names the bunker only while GPS does not clearly say otherwise (then it teaches nothing)
        var q = assign(mixAt(t), cm.mx, cm.my, R, L.map(function (o) { return { x: o.x, y: o.y, w: (1 - c.openP) / N }; }), c.openP, true, c.mmKP), ci = -1, bi2 = 0, j2;
        for (j2 = 0; j2 < N; j2++) { if (L[j2].name === cl) ci = j2; if (q && q.post[j2] > q.post[bi2]) bi2 = j2; }
        if (!q || q.post[ci] < c.claimLearnP) return;
      }
      r = assign(mixAt(t), cm.mx, cm.my, R, L.map(function (o) {
        return { x: o.x, y: o.y, w: cl ? (o.name === cl ? c.claimW : (1 - c.claimW) / Math.max(1, N - 1)) : (1 - c.openP) / N };
      }), cl ? c.openP / 4 : c.openP, false, c.mmKP);
      if (r) { g.mix = r.mix; g.mixT = t; }
    }
    function segR(pts) { var sw = segNoise(pts); return sw * sw / Math.min(pts.length, c.sureNeff) + c.crouch * c.crouch; }
    // the fixes' own noise per axis (feet): the phone's figure, or what the fixes show when they scatter more
    function segNoise(pts) {
      var n = pts.length, mx = 0, my = 0, v = 0, i, a = median(pts.map(function (q) { return q.acc; })) / FT / 1.5;
      if (n < 4) return a;                                                         // (from 4 fixes on: a phone may claim better than it is)
      for (i = 0; i < n; i++) { mx += pts[i].x; my += pts[i].y; } mx /= n; my /= n;
      for (i = 0; i < n; i++) v += (pts[i].x - mx) * (pts[i].x - mx) + (pts[i].y - my) * (pts[i].y - my);
      return Math.max(a, Math.sqrt(v / (2 * (n - 1))));
    }
    // the stand's fixes without the wild ones (a GPS jump of a fix or two): those far from the stand's middle (median)
    function inliers(pts) {
      if (pts.length < 3) return pts;
      var a = median(pts.map(function (q) { return q.acc; })) / FT / 1.5, mx = median(pts.map(function (q) { return q.x; })), my = median(pts.map(function (q) { return q.y; })),
        gate = Math.max(c.segGate, c.segGateK * a);
      return pts.filter(function (q) { return Math.hypot(q.x - mx, q.y - my) <= gate; });
    }
    // the places he may stand at now: his side's spots, BASE and HOME as one (the one of this phase)
    function places(excl) { var L = []; Fm().SPOTS.forEach(function (o) { if (o.side === 'us' && o.name !== excl) L.push(o); }); return L; }
    // The posterior over the places he may be at, from the stand so far: its mean against each place under each drift
    // hypothesis, spread by the stand's noise, what is not known of the drift, and where he crouches; "none" (open field,
    // on the move) has a share too. Isolated bunkers come out sure with a bigger error than a tight cluster, by themselves.
    function posterior(t, excl) {
      var sg = g.seg, pts = sg ? inliers(sg.pts) : [], n = pts.length, mx = 0, my = 0, i, L, r, top = null, out = [];
      if (n < 1) return null;
      for (i = 0; i < n; i++) { mx += pts[i].x; my += pts[i].y; } mx /= n; my /= n;
      L = places(excl);
      // the noisier the fixes, the more often a stand was taken for the wrong bunker and the drift learnt wrong: what is not
      // known of the drift counts for more (sureNoiseExp; tuned on tests/gpssim so that sure is wrong under 10 %)
      var sw = segNoise(pts), kp = c.sureKP * Math.pow(Math.max(1, sw / c.sureNoise0), c.sureNoiseExp);
      // and a phone that rates its fixes +-1 m does not drift 10 ft: what is not known of the drift is at most sureAccK x its figure (v0.7.4's rule)
      var cap = c.sureAccK * median(pts.map(function (q) { return q.acc; })) / FT, cap2 = cap * cap,
        mix0 = mixAt(t).map(function (k) { return { w: k.w, x: k.x, y: k.y, Px: Math.min(k.Px, cap2), Py: Math.min(k.Py, cap2) }; });
      r = assign(mix0, mx, my, segR(pts), L.map(function (o) { return { x: o.x, y: o.y, w: (1 - c.openP) / L.length }; }), c.openP, true, kp);
      if (!r) return null;
      for (i = 0; i < L.length; i++) { out.push({ s: L[i], p: r.post[i] }); if (!top || r.post[i] > top.p) top = out[i]; }
      // he may be leaving: the newest fix well off the stand before it, or the newest two both clearly off it
      var A = sg.pts, na = A.length, away = false, base, bx = 0, by = 0, bs;
      if (na >= 3) {
        base = inliers(A.slice(0, na - 2)); if (base.length < 2) base = A.slice(0, na - 2);
        base.forEach(function (q) { bx += q.x; by += q.y; }); bx /= base.length; by /= base.length; bs = segNoise(base) * 1.18;
        var d1 = Math.hypot(A[na - 1].x - bx, A[na - 1].y - by), d2 = Math.hypot(A[na - 2].x - bx, A[na - 2].y - by);
        away = d1 > c.leaveK * bs || (d1 > c.leave2K * bs && d2 > c.leave2K * bs);
      }
      return { n: n, list: out, open: r.open, top: top, sw: sw, away: away,
        of: function (name) { for (var j = 0; j < out.length; j++) if (out[j].s.name === name || (inCluster(name) && inCluster(out[j].s.name))) return out[j]; return null; } };
    }
    // sure: GPS puts him at the bunker he is shown at with at least sureP of the posterior, for 2 s. Never sure: right
    // after a dropout or a GPS jump, without the phone's ± figure, with fewer than sureSegN fixes in the stand. Once sure it
    // stays (no flicker) until the share falls under sureOffP, or under sureP for 2 s, or the marker moves.
    // His callout: sure until GPS clearly disagrees (X under claimSureP of the posterior and another bunker on top, 2 s).
    function sureNow(s, x, y, accFt, excl, t) {
      var P, hard = !!(num(g.last.acc) && g.acq >= c.sureFixes && !g.jumping), st = g.sst, me, cond, ok;
      if (g.seg) { g.seg.excl = excl; g.seg.claim = g.claim ? g.claim.name : null; }
      P = posterior(t, excl);
      if (!st || st.spot !== s.name) st = g.sst = { on: false, spot: s.name, condSince: 0, offSince: 0 };
      me = P ? P.of(s.name) : null;
      var sec = null; if (P) P.list.forEach(function (q) { if (q !== P.top && (!sec || q.p > sec.p)) sec = q; });
      g.post = P ? { p: me ? me.p : 0, top: P.top ? P.top.s.name : null, topP: P.top ? P.top.p : 0, next: sec ? sec.s.name : null, nextP: sec ? sec.p : 0, open: P.open, n: P.n } : null;
      if (g.claim) {
        // "clearly": another bunker is well on top (claimClearP, X under claimSureP), with fixes fine enough to tell
        // bunkers apart at all
        // (or GPS puts him at none of the bunkers just as clearly)
        var strong = !!(P && P.n >= c.sureSegN && me && me.p < c.claimSureP && P.top !== me && !(P.sw > c.sureNoiseMax) && (P.top.p >= c.claimClearP || P.open >= c.claimClearP));
        ok = !g.claim.away && !strong;
        if (!ok) { st.condSince = 0; if (!st.offSince) st.offSince = t; if (t - st.offSince >= c.sureOffMs) { st.on = false; g.claim.doubt = true; } }
        else { st.offSince = 0; g.claim.doubt = false; if (!st.on) { if (!st.condSince) st.condSince = t; if (t - st.condSince >= c.sureOnMs) st.on = true; } }
        g.sure = hard && st.on;
        return g.sure;
      }
      // BASE (not HOME) is only ever shown before he has left the base this point: GPS cannot tell it from HOME, nor
      // whether he has left (the start box is as wide as the drift), so it is never called sure
      cond = !!(hard && P && P.n >= c.sureSegN && me && P.top === me && me.p >= c.sureP && !(s.name === 'BASE' && cluster()) && !P.away && !(P.sw > c.sureNoiseMax));
      if (!hard || !P || P.away || P.sw > c.sureNoiseMax) { st.on = false; st.condSince = 0; }
      else if (cond) { st.offSince = 0; if (!st.condSince) st.condSince = t; if (!st.on && t - st.condSince >= c.sureOnMs) { st.on = true; st.onSince = t; } }
      else {
        st.condSince = 0;
        if (st.on && t - st.onSince >= c.sureOffMs) {                 // (once on, it stays 2 s, short of a hard reason)
          if (!me || me.p < c.sureOffP || P.top !== me) st.on = false;
          else { if (!st.offSince) st.offSince = t; if (t - st.offSince >= c.sureOffMs) st.on = false; }
        }
      }
      g.sure = !!(hard && st.on);
      return g.sure;
    }
    // The re-zero: while he stands calmly at the base at the start of a point, what GPS says about where he stands tells
    // how far it has drifted since calibration. Only what cannot be his own place in the start box is taken (below). A fix
    // that jumps away from the others is left out; a stand that turns out to have been a jump is taken back; walking (a
    // trend in the fixes, or the phone's own speed) is not standing.
    function zeroStep(p, t, accFt, b, speed) {
      var z = g.zero, pts, n, mx, my, gx, gy, dev;
      if (g.claim && g.claim.name !== 'BASE') return;
      // the phone's own speed (Doppler, when it gives one) says he is walking: a stand starts again once he stops
      if (speed > c.zeroSpeed) { z.pts = []; z.alt = []; z.calm = 0; return; }
      if (Math.hypot(p.x - b.us.x, p.y - b.us.y) > c.zeroGate || !inCluster(curSpot().name)) {
        z.pts = []; z.alt = []; z.prev = null; z.calm = 0;                                    // he left the base area: what the stand taught stays
        return;
      }
      pts = z.pts;
      if (pts.length >= 3) {
        mx = median(pts.map(function (r) { return r.x; })); my = median(pts.map(function (r) { return r.y; }));
        if (Math.hypot(p.x - mx, p.y - my) > Math.max(c.zeroJumpFt, 2.5 * accFt)) {
          // away from where he stood: a GPS jump (fixes come back), the breakout (they leave the base area), or the stand
          // itself was a jump that has now ended (a new calm place, still at the base): then the stand is not trusted.
          z.alt.push({ x: p.x, y: p.y, t: t });
          var ax = median(z.alt.map(function (r) { return r.x; })), ay = median(z.alt.map(function (r) { return r.y; }));
          if (z.alt.length >= 3 && z.alt.every(function (r) { return Math.hypot(r.x - ax, r.y - ay) <= Math.max(c.zeroJumpFt, 2.5 * accFt) / 2; }) &&
              Math.hypot(ax - b.us.x, ay - b.us.y) < Math.hypot(mx - b.us.x, my - b.us.y)) {    // ...and nearer the base than the stand was
            var alt = z.alt; restart(); g.zero.pts = alt;
          }
          return;
        }
        z.alt = [];
      }
      pts.push({ x: p.x, y: p.y, t: t });
      z.pts = pts = pts.filter(function (r) { return t - r.t <= c.zeroWinMs; }).slice(-20);
      // calm: no drift of the fixes in time (he is not walking) and no more spread than the phone's own figure allows,
      // over the longest run of the latest fixes that is calm and lasts zeroMs (the walk up to the base is left out)
      var cm = null, j;
      for (j = 0; j + c.zeroFixes <= pts.length && t - pts[j].t >= c.zeroMs && !cm; j++) cm = calmOf(pts.slice(j), accFt);
      if (!cm) { z.calm = 0; return; }
      if (++z.calm < c.zeroCalmN) return;                                          // calm again and again, not once by chance
      n = cm.n; mx = cm.mx; my = cm.my; dev = cm.dev;
      g.seenBase = true;
      gx = mx - b.us.x; gy = my - b.us.y;
      if (Math.hypot(gx, gy) > c.zeroMax) {                                         // that far: he is not on the base, or the calibration is off...
        // v0.7.5: ...or GPS is that far off: not taken off the fixes, but a drift that big is no longer ruled out
        if (!z.far && c.zeroFarW > 0) {
          z.far = true;
          var mf = mixAt(t), Wf = 0; mf.forEach(function (k) { Wf += k.w; });
          mf.push({ w: Wf * c.zeroFarW, x: gx, y: gy, Px: c.zeroBoxX * c.zeroBoxX / 3 + dev * dev / n, Py: dev * dev / n + c.zeroDeadY * c.zeroDeadY });
          g.mix = pruneMix(mf); g.mixT = t;
        }
        return;
      }
      // What can be drift: first his own place in the start box is left alone (the part of the gap within zeroDeadX ft
      // across the field and zeroDeadY ft along it), then each axis is shrunk by how much of what is left can be drift:
      // across the field his place in the box (±zeroBoxX ft) hides most of it, along the field (he stands at the back
      // line) little does. How big the drift is comes from the along-the-field gaps of this and earlier stands, which show
      // it almost bare (a phone that does not drift soon stops being corrected at all).
      var nv = dev * dev / n, sx2 = c.zeroBoxX * c.zeroBoxX / 3, D, hs = 0, i2;
      z.dnow = Math.max(0, gy * gy - nv);
      for (i2 = 0; i2 < g.dhist.length; i2++) hs += g.dhist[i2];
      D = (hs + z.dnow + c.zeroDriftN * c.zeroDrift * c.zeroDrift) / (g.dhist.length + 1 + c.zeroDriftN);
      var dX = c.zeroDeadX * (c.zeroDeadAdapt ? sx2 / (sx2 + Math.max(0, D - c.zeroDrift * c.zeroDrift)) : 1);   // drift seen bigger than expected: less is left to the box
      gx = Math.sign(gx) * Math.max(0, Math.abs(gx) - dX); gy = Math.sign(gy) * Math.max(0, Math.abs(gy) - c.zeroDeadY);
      // v0.7.5: the stand is a measurement of the drift (gx, gy) with noise (across: his place in the box; along: the
      // fixes' own), taken into every drift hypothesis (Kalman) and weighing them. With nothing learnt before (one
      // hypothesis, no drift, spread D) it is exactly the v0.7.4 shrink: gx * D / (D + sx2 + nv), gy * D / (D + nv).
      if (!z.prev) z.prev = { mix: g.mix, mixT: g.mixT, zeroed: g.zeroed, carried: mixAt(t) };   // what to go back to if the stand turns out to be a jump
      // (how well it is known after: as if the start box's dead band dX had not been taken out, it may hide drift too)
      var Rx = sx2 + nv, Ry = nv, out = [], W = 0;
      z.prev.carried.forEach(function (k) {
        var Px = z.prev.mix ? k.Px : D, Py = z.prev.mix ? k.Py : D, vx = Px + Rx, vy = Py + Ry,
          ex = gx - k.x, ey = gy - k.y, l = k.w / Math.sqrt(vx * vy) * Math.exp(-0.5 * (ex * ex / vx + ey * ey / vy)),
          q = { w: l, x: k.x + Px / vx * ex, y: k.y + Py / vy * ey, Px: Px * (Rx + dX * dX) / (Px + Rx + dX * dX), Py: Py * Ry / vy + c.zeroDeadY * c.zeroDeadY / 3 }, mag = Math.hypot(q.x, q.y);
        if (mag > c.zeroCap) { q.x *= c.zeroCap / mag; q.y *= c.zeroCap / mag; }
        out.push(q); W += l;
      });
      if (W > 0) { g.mix = pruneMix(out); g.mixT = t; g.zeroed = true; }
    }
    function calmOf(pts, accFt) {
      var n = pts.length, mx = 0, my = 0, tm = 0, vx = 0, vy = 0, sxx = 0, dev = 0, i, st, sAx;
      for (i = 0; i < n; i++) { mx += pts[i].x; my += pts[i].y; tm += pts[i].t; } mx /= n; my /= n; tm /= n;
      for (i = 0; i < n; i++) { st = (pts[i].t - tm) / 1000; vx += st * (pts[i].x - mx); vy += st * (pts[i].y - my); sxx += st * st; dev += (pts[i].x - mx) * (pts[i].x - mx) + (pts[i].y - my) * (pts[i].y - my); }
      if (!(sxx > 0)) return null;
      vx /= sxx; vy /= sxx; dev = Math.sqrt(dev / (2 * (n - 1)));
      sAx = Math.max(accFt / 1.5, dev);
      if (dev > Math.max(c.zeroStill, 1.6 * accFt / 1.5) || Math.hypot(vx, vy) > Math.max(c.zeroV, c.zeroVK * sAx / Math.sqrt(sxx))) return null;
      return { n: n, mx: mx, my: my, dev: dev, span: pts[n - 1].t - pts[0].t };
    }
    // the stand was a jump: what it taught is taken back
    function restart() {
      var z = g.zero;
      if (z.prev) { g.mix = z.prev.mix; g.mixT = z.prev.mixT; g.zeroed = z.prev.zeroed; }
      g.zero = newZero();
    }

    // What the lens shows. gps: none (no fix lately, or none yet) | poor (worse than ±15 m: not used) | weak (±8-15 m) | good
    g.status = function (now) {
      var acc = g.last ? g.last.acc : NaN, gps, bi, dr;
      now = ms(now);
      if (!g.last || now - g.lastAt > c.lostMs) gps = 'none';
      else if (num(acc) && acc > c.maxAcc) gps = 'poor';
      else if (num(acc) && acc > c.warnAcc) gps = 'weak';
      else gps = 'good';
      bi = g.mix ? driftAt(num(now) && now > 0 ? now : g.mixT) : null;
      return { gps: gps, acc: num(acc) ? Math.round(acc) : null, ft: num(acc) ? Math.round(acc / FT) : null, calibrated: !!g.cal,
        step: g.step, swapped: g.swapped, mirror: !!(g.cal && g.cal.mirror), spot: curSpot().name, pos: g.pos,
        sure: gps === 'good' && !!g.sure && g.useAt !== null && now - g.useAt <= c.sureAgeMs,
        zeroed: g.zeroed, gapFt: bi ? Math.round(Math.hypot(bi.x, bi.y)) : null, claim: g.claim ? g.claim.name : null, phase: g.phase,
        // v0.7.5: his callout holds, but GPS has clearly put him at another bunker for 2 s (the lens may show a "?")
        claimDoubt: !!(g.claim && g.claim.doubt && gps === 'good' && g.useAt !== null && now - g.useAt <= c.sureAgeMs),
        driftFt: bi ? Math.round(Math.sqrt(bi.Px + bi.Py)) : null, post: g.post };
    };
    g.takeEvents = function () { var e = g.events; g.events = []; return e; };
    if (opt.cal) g.load(opt.cal);
    g.zero = c.zeroMax > 0 ? newZero() : null;
    return g;
  }

  var G = { VERSION: '0.7.4', CFG: CFG, create: create, calibrate: calibrate, validCal: validCal, bases: bases };
  if (typeof module !== 'undefined' && module.exports) module.exports = G;
  if (typeof window !== 'undefined') window.GPSMAGNET = G;
})(typeof window !== 'undefined' ? window : this);
