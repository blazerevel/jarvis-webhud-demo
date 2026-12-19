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
     and standing at the base. */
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
    zeroTau: 120000,       // a gap learnt in an earlier point fades with this time constant (ms); it is not verified any more
    reachFtS: 25, reachFt: 15, reachAccK: 1.5,   // reach: a sprint since the last fix used, plus slack, plus the fix's own spread
    jumpFixes: 5,          // ...a jump is believed only when this many fixes in a row (5 s) agree with each other
    gapMs: 2500,           // no fix used for this long: a dropout (the wait starts again; nothing is sure until sureFixes fixes)
    claimFarM: 12, claimAccK: 2, claimMs: 5000,   // "I'm in X" holds until GPS is further than max(12 m, 2 x ±) from X for 5 s
    skewMs: 1000,          // a fix stamped more than this in the future: taken as when it came
    orderMs: 700,          // a fix stamped before the last one, coming this soon after it: out of order, dropped
    defAcc: 8,             // no ± figure (or 0): taken as ±8 m
    homeFt: 8,             // BASE and HOME closer than this are one place (see cluster())
    baseNearFt: 20, leaveFt: 30,   // seen at the base: within 20 ft; left it (the breakout): beyond 30 ft for holdMs
    recMs: 6000,           // the last fixes over this time show how much they scatter (for sure)
    sureK: 2.1,            // sure: the next bunker is at least this many sigmas further than his own
    sureBias: 11, sureBiasZ: 8,  // feet of drift GPS may still have per axis (along the field once re-zeroed: sureBiasZ; tuned on tests/gpssim)
    sureBiasMin: 3, sureDK: 2.5,   // ...and no more than 2.5 x the drift the stands have shown (at least 3 ft)
    sureAccK: 1.1,         // ...but never more than this x the phone's own figure (a ±1 m phone does not drift 11 ft)
    sureMean: true,        // ...measured on the mean of the last fixes (recMs) when there are 4 or more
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
      bias: null, zero: null, zeroed: false, claim: null, sure: false,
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
    function clearWin() { g.win = []; g.rec = []; g.far = 0; g.pos = null; g.good = null; g.pend = []; g.acq = 0; g.jumping = false; }
    // the frame turned (ends, mirror): nothing learnt in the old frame is kept
    function frameChanged() { clearWin(); g.bias = null; g.zeroed = false; if (g.zero) g.zero = newZero(); g.claim = null; }
    function newZero() { return { pts: [], alt: [], prev: null, calm: 0 }; }
    // BASE and HOME: on some maps HOME's spot is 3.5 ft in front of the base, closer than any GPS can tell apart. They
    // are one place: before he has been seen leaving the base this point it is BASE, after that it is HOME.
    function cluster() {
      var F = Fm(), B = spotByName(F, 'BASE'), H = spotByName(F, 'HOME');
      return B && H && Math.hypot(B.x - H.x, B.y - H.y) <= c.homeFt ? { B: B, H: H } : null;
    }
    function inCluster(name) { return name === 'BASE' || name === 'HOME'; }
    // the gap learnt at the base, as it stands at time t: full in the point it was learnt in; a gap from an earlier point
    // is not verified any more and fades out (zeroTau), it is never carried on at full size.
    function biasAt(t) {
      if (!g.bias) return null;
      if (g.zeroed) return g.bias;
      var k = Math.exp(-Math.max(0, t - g.bias.at) / c.zeroTau);
      if (k < 0.05) { g.bias = null; return null; }
      return { x: g.bias.x * k, y: g.bias.y * k };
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
      var keep = g.bias && g.zeroed && num(t) ? { x: g.bias.x, y: g.bias.y, at: t } : g.bias;
      clearWin(); g.bias = keep; g.zeroed = false; g.zero = c.zeroMax > 0 ? newZero() : null;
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
      if (g.useT !== null && t - g.useT > c.gapMs) { g.win = []; g.rec = []; g.acq = 0; g.pend = []; if (g.claim) g.claim.away = 0; if (g.zero) { g.zero.pts = []; g.zero.alt = []; g.zero.calm = 0; } }
      // v0.7 re-zero, on the raw position (before any gap is taken off)
      if (g.zero && b) zeroStep(p, t, accU / FT, b, num(f.speed) && f.speed >= 0 ? f.speed : NaN);
      bi = biasAt(t);
      q = bi ? { x: p.x - bi.x, y: p.y - bi.y } : { x: p.x, y: p.y };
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
          if (pd.length < c.jumpFixes) { g.jumping = true; g.sure = false; g.useAt = now; g.useT = t; return null; }
          pd.pop(); g.win = pd.slice(-(c.win - 1)); g.rec = pd.slice(); g.pend = []; g.acq = pd.length;   // they agree: he really is there
        } else g.pend = [];
      }
      g.useAt = now; g.useT = t; g.acq++;
      g.win.push({ x: q.x, y: q.y, t: t, acc: accU });
      kept = []; for (i = 0; i < g.win.length; i++) if (t - g.win[i].t <= c.winMs) kept.push(g.win[i]);
      g.win = kept.slice(-c.win);
      if (g.rec[g.rec.length - 1] !== g.win[g.win.length - 1]) g.rec.push(g.win[g.win.length - 1]);
      g.rec = g.rec.filter(function (r) { return t - r.t <= c.recMs; }).slice(-8);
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
        if (g.claim && cs) { m.cur = cs; m.cand = null; m.lastT = t; sureNow(cs, x, y, accFt, excl); return cs.name !== before.name ? cs : null; }
      }
      // "Clearly": the other bunker must be nearer by the magnet's margin AND by a share of the phone's own ± figure.
      mg = Math.max(c.margin, c.marginK * accFt);
      best = nearestEx(x, y, excl);
      here = Math.hypot(before.x - x, before.y - y);
      if (best && best.name !== before.name && best.d + mg > here) { x = before.x; y = before.y; }   // not clearly: the magnet's wait starts over
      s = m.feed(x, y, t, excl);
      s = curSpot();
      if (s.name !== before.name && g.phase !== 'live' && g.seenBase && !inCluster(s.name)) goLive();   // he broke out to a bunker
      sureNow(s, g.pos.x, g.pos.y, accFt, excl);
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
    // sure: GPS puts him at the bunker he is shown at, by a clear margin for how far off GPS may be now.
    // Never sure: right after a dropout or a GPS jump, while his callout and GPS disagree, without the phone's ± figure.
    function sureNow(s, x, y, accFt, excl) {
      var F = Fm(), d1, d2 = Infinity, sAx, sc, sP, n = g.win.length, i, mx = 0, my = 0, v = 0, R = g.rec, nr = R.length, k;
      sAx = accFt / 1.5;                                                            // the phone's figure, per axis
      k = n >= 3 ? 0.45 : n === 2 ? 0.5 : 1;                                       // what the median of the window leaves of it
      if (nr >= 4) {                                                                // what the fixes themselves show (a phone can claim better than it is)
        for (i = 0; i < nr; i++) { mx += R[i].x; my += R[i].y; } mx /= nr; my /= nr;
        for (i = 0; i < nr; i++) v += (R[i].x - mx) * (R[i].x - mx) + (R[i].y - my) * (R[i].y - my);
        sc = Math.sqrt(v / (2 * (nr - 1)));
        if (c.sureMean && sc <= Math.max(c.zeroStill, 1.6 * sAx)) { x = mx; y = my; k = 1 / nr; }   // standing still: their mean is sharper
        if (sc > sAx) sAx = sc;
      }
      // how far off GPS may still be, per axis: the fixes' own noise (what the window leaves of it) plus the drift. A
      // re-zero takes the drift out along the field; across it his place in the start box hides it, so it stays.
      var w2 = sAx * sAx * k, dB = Math.min(c.sureBias, c.sureAccK * accFt, Math.max(c.sureBiasMin, c.sureDK * Math.sqrt(driftVar()))), bx = dB, by = g.zeroed ? Math.min(dB, c.sureBiasZ) : dB, ok = true;
      d1 = Math.hypot(x - s.x, y - s.y);
      F.SPOTS.forEach(function (o) {
        if (!ok || o.side !== 'us' || o.name === s.name || o.name === excl || (inCluster(o.name) && inCluster(s.name))) return;
        var dd = Math.hypot(o.x - x, o.y - y), L = Math.hypot(o.x - s.x, o.y - s.y) || 1, ux = (o.x - s.x) / L, uy = (o.y - s.y) / L;
        if (dd - d1 < c.sureK * Math.sqrt(w2 + ux * ux * bx * bx + uy * uy * by * by)) ok = false;   // that bunker is not clearly further
        if (dd < d2) d2 = dd;
      });
      sP = Math.sqrt(w2 + Math.max(bx, by) * Math.max(bx, by));
      g.sure = !!(num(g.last.acc) && g.acq >= c.sureFixes && !g.jumping && ok && d1 <= Math.max(c.margin * 5, 2 * sP));
      if (g.claim && nearestEx(x, y, excl).name !== s.name) g.sure = false;        // his word and GPS disagree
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
      if (Math.hypot(gx, gy) > c.zeroMax) return;                                   // that far: he is not on the base, or the calibration is off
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
      gx *= D / (D + sx2 + nv); gy *= D / (D + nv);
      var mag = Math.hypot(gx, gy);
      if (mag > c.zeroCap) { gx *= c.zeroCap / mag; gy *= c.zeroCap / mag; }
      if (!z.prev) z.prev = { bias: g.bias, zeroed: g.zeroed };          // what to go back to if the stand turns out to be a jump
      g.bias = { x: gx, y: gy, at: t }; g.zeroed = true;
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
      if (z.prev) { g.bias = z.prev.bias; g.zeroed = z.prev.zeroed; }
      g.zero = newZero();
    }

    // What the lens shows. gps: none (no fix lately, or none yet) | poor (worse than ±15 m: not used) | weak (±8-15 m) | good
    g.status = function (now) {
      var acc = g.last ? g.last.acc : NaN, gps, bi;
      now = ms(now);
      if (!g.last || now - g.lastAt > c.lostMs) gps = 'none';
      else if (num(acc) && acc > c.maxAcc) gps = 'poor';
      else if (num(acc) && acc > c.warnAcc) gps = 'weak';
      else gps = 'good';
      bi = g.bias ? (g.zeroed ? g.bias : biasAt(num(now) ? now : g.bias.at)) : null;
      return { gps: gps, acc: num(acc) ? Math.round(acc) : null, ft: num(acc) ? Math.round(acc / FT) : null, calibrated: !!g.cal,
        step: g.step, swapped: g.swapped, mirror: !!(g.cal && g.cal.mirror), spot: curSpot().name, pos: g.pos,
        sure: gps === 'good' && !!g.sure && g.useAt !== null && now - g.useAt <= c.sureAgeMs,
        zeroed: g.zeroed, gapFt: bi ? Math.round(Math.hypot(bi.x, bi.y)) : null, claim: g.claim ? g.claim.name : null, phase: g.phase };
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
