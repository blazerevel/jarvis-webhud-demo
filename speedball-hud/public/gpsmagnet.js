/* GPS magnet (v0.6, v0.7 additions below): the phone's or the glasses' GPS moves his marker from bunker to bunker. No DOM, no timers, no
   network: every call is given the time. Loads in a browser as window.GPSMAGNET (FIELD and WALKMAP are looked up
   when used, so the script order does not matter) and in Node via require() (pass opt.F and opt.W).

   His rules: the marker always sits behind the nearest bunker (never in open field); it moves only once GPS has
   clearly favoured another bunker for a couple of seconds; every point starts on the base ("like magnets"). A spoken
   "I'm in X" wins: GPS moves him off X only if it then clearly favours another bunker for the whole hold again.

   The field frame comes from two held stops: our base, then their base (walkmap.js averages each hold). The base-to-base
   line gives the centre, the direction and the measured length. Which side is the dorito side follows the HUD's own
   side setting (flip): flip = false means the snake is on his left when he faces their base from his own, so field
   x+ (dorito) is on his right. A constant GPS offset cancels, because the frame is built from places he stood.
   Units: GPS in degrees, the local plane in metres (walkmap.project), the field in feet as in field.js.

   v0.7, because a phone's GPS error is mostly a slow drift (5-15 ft that wanders over minutes), not noise:
   - re-zero at every point: while he stands still on the base before the horn, the gap between where GPS puts him and
     the base is learnt and taken off every fix of that point (at most 40 ft; never learnt while he moves).
   - reach limit: the marker never jumps to a bunker he could not have run to since it last moved (25 ft/s + 15 ft).
   - after "I'm in X" GPS must favour another bunker twice as clearly for 15 s.
   - sure: status().sure is false when the fix is weak, the point was not re-zeroed and the fix is not sharp, or he is
     between two bunkers; the lens then shows the spot with a "?". */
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
    zeroMs: 4000, zeroFixes: 5,   // v0.7 re-zero: still on the base this long, with this many fixes, before the gap is learnt
    zeroStill: 12,         // "still": half the fixes within this many feet of their middle
    zeroDead: 3,           // feet of gap ignored (soft: a 15 ft gap is taken as 12 ft)
    zeroPrior: 2,          // the gap counts fully only with many fixes: n / (n + 2) of it is taken
    zeroMax: 40,           // a gap bigger than this is not taken (he was not on the base, or the calibration is off)
    reachFtS: 25, reachFt: 15,   // reach limit: a sprint, plus slack
    claimMs: 15000         // after "I'm in X": GPS needs twice the margin this long
  };

  function num(v) { return typeof v === 'number' && isFinite(v); }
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
    var g = { cal: null, flip: !!opt.flip, swapped: false, mag: null, raw: [], win: [], last: null, lastAt: 0, step: null, hold: null,
      origin: null, stops: {}, far: 0, pos: null, events: [],
      bias: null, zero: null, zeroed: false, movedAt: 0, claimAt: 0, sure: false };

    function magnet() {
      if (!g.mag) g.mag = Fm().magnet({ holdMs: c.holdMs, margin: c.margin, side: 'us' });
      return g.mag;
    }
    // The spot the magnet is on, looked up again by name (a reloaded or flipped map has new spot objects).
    function curSpot() {
      var m = magnet(), s = m.cur ? spotByName(Fm(), m.cur.name) : null;
      if (!s) s = m.reset();
      m.cur = s;
      return s;
    }
    // The frame for the end he plays from now: our base is the calibration's "us" stop, or "them" once ends switched.
    function frame() {
      var cal = g.cal, U, T, h;
      if (!cal) return null;
      U = g.swapped ? cal.them : cal.us; T = g.swapped ? cal.us : cal.them;
      h = (g.flip ? -1 : 1) * (cal.mirror ? -1 : 1);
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
    function clearWin() { g.win = []; g.far = 0; g.bias = null; g.zero = null; g.zeroed = false; }

    g.toField = toField;
    g.spot = function () { return curSpot(); };
    // The HUD's side setting. A change means he now plays from the other end ("switch sides"): our base becomes the
    // other stop. If that was only a correction (same end), the base check below puts the ends back at the next point.
    g.setFlip = function (flip) {
      flip = !!flip;
      if (flip === g.flip) return false;
      g.flip = flip;
      if (g.cal) { g.swapped = !g.swapped; clearWin(); }
      return true;
    };
    // The fallback: GPS has his left and right the wrong way round (he runs up the snake, the marker goes up the doritos).
    g.setMirror = function (on) { if (!g.cal) return false; g.cal.mirror = !!on; clearWin(); return true; };
    // A kept calibration is used only if it still fits the map (the room's map may have been changed since).
    g.load = function (cal) {
      var b = bases(Fm());
      if (!validCal(cal) || !b) return false;
      if (Math.abs(Math.hypot(cal.us.e - cal.them.e, cal.us.n - cal.them.n) / FT / b.len - 1) > c.lenTol) return false;
      g.cal = { v: 1, origin: { lat: cal.origin.lat, lon: cal.origin.lon }, us: { e: cal.us.e, n: cal.us.n }, them: { e: cal.them.e, n: cal.them.n },
        flip: !!cal.flip, mirror: !!cal.mirror };
      g.swapped = g.flip !== g.cal.flip;                         // made from the other end: our base is the other stop
      clearWin();
      return true;
    };
    // What to keep (localStorage on the HUD side): always written as seen from the end it was made at.
    g.calibration = function () { return g.cal ? JSON.parse(JSON.stringify(g.cal)) : null; };
    g.forget = function () { g.cal = null; g.swapped = false; clearWin(); };

    // ---- calibration: two held stops ----
    // calStart(): the steps begin (the old calibration stays in use until a new one is made). Then for each stop
    // calBegin(step, t) when he taps, and calTick(t) until it is done.
    g.calStart = function () { g.step = 'us'; g.hold = null; g.stops = {}; g.origin = null; };
    g.calBegin = function (which, t) {
      if (which !== 'us' && which !== 'them') return false;
      g.step = which; g.hold = { start: t };
      return true;
    };
    g.calCancel = function () { g.step = null; g.hold = null; g.stops = {}; g.origin = null; };
    // Where the hold stands: {step, done, ok, progress, why}. When the second stop is done, the calibration is made
    // (result.cal) or refused (result.why); either way the steps are over.
    g.calTick = function (t) {
      var W = Wm(), hs, r, res, which = g.step;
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
      g.cal = made.cal; g.swapped = false; clearWin(); magnet().reset();
      return res;
    };

    // ---- the point ----
    // start of a point: on the base. The re-zero starts again (the last point's gap is kept as the first guess).
    g.reset = function (t) { var keep = g.bias; clearWin(); g.bias = keep; g.zero = { pts: [], anchor: null, away: 0 }; g.movedAt = num(t) ? t : 0; g.claimAt = 0; return magnet().reset(); };
    // A callout put him at this spot: the magnet is there now, and GPS has to favour another bunker for a whole hold again.
    g.override = function (name, t) {
      var s = spotByName(Fm(), name), m = magnet();
      if (!s) return null;
      m.cur = s; m.cand = null; m.since = 0; g.far = 0;
      if (num(t)) { g.claimAt = t; g.movedAt = t; }
      if (g.zero && s.name !== 'BASE') g.zero = null;          // he said he left the base: stop learning the gap
      return s;
    };

    // ---- one fix ----
    // f: {lat, lon, acc (m, the phone's ± figure), t (ms, when the fix was taken)}; now: the time now (ms).
    // Returns the spot when the marker moved, else null.
    g.fix = function (f, now) {
      var p, fr, m, before, s, best, here, accFt, mg, x, y, b, i, kept;
      if (!f || !num(f.lat) || !num(f.lon) || Math.abs(f.lat) > 90 || Math.abs(f.lon) > 180 || !num(f.t)) return null;
      now = num(now) ? now : f.t;
      if (now - f.t > c.staleMs) return null;                                    // old: a cached reading, or one that came late
      if (g.last && f.t <= g.last.t) return null;                                 // the same reading again, or out of order
      g.last = { lat: f.lat, lon: f.lon, acc: num(f.acc) && f.acc > 0 ? f.acc : NaN, t: f.t }; g.lastAt = now;
      g.raw.push(g.last);
      while (g.raw.length && (g.raw.length > 120 || f.t - g.raw[0].t > 30000)) g.raw.shift();
      if (g.step || !g.cal) return null;                                           // calibrating, or not yet calibrated: nothing moves
      if (!(g.last.acc <= c.maxAcc)) return null;                                  // too weak to trust (or no ± figure at all): he stays where he is
      p = toField(f.lat, f.lon);
      if (!p) return null;
      // v0.7 re-zero: on the base at the start of a point, standing still -> learn the gap; then take it off every fix.
      b = bases(Fm());
      if (g.zero && b && curSpot().name === 'BASE') {
        var z = g.zero, mx, my, dev, gap, k;
        function mid() { mx = median(z.pts.map(function (q) { return q.x; })); my = median(z.pts.map(function (q) { return q.y; }));
          dev = median(z.pts.map(function (q) { return Math.hypot(q.x - mx, q.y - my); })); }
        if (!z.anchor) {
          // not yet standing: wait for three fixes close together (he may still be walking to the base)
          z.pts.push({ x: p.x, y: p.y, t: f.t }); z.pts = z.pts.filter(function (q) { return f.t - q.t <= 12000; });
          mid();
          if (dev > c.zeroStill) z.pts = z.pts.slice(-1);
          else if (z.pts.length >= 3) z.anchor = { x: mx, y: my };
        } else if (Math.hypot(p.x - z.anchor.x, p.y - z.anchor.y) > 1.5 * c.zeroStill) {
          // a fix away from where he stands: one is a wild fix, two in a row mean he has gone. Nothing more is learnt.
          if (++z.away >= 2) g.zero = null;
        } else {
          z.away = 0; z.pts.push({ x: p.x, y: p.y, t: f.t }); z.pts = z.pts.slice(-15);
          mid(); z.anchor = { x: mx, y: my };
          if (z.pts.length >= c.zeroFixes && f.t - z.pts[0].t >= c.zeroMs) {
            // the gap, shrunk toward none while there are few fixes (one wild median must not move the whole point)
            // and a few feet are left alone (that much is the fixes' own scatter, not a drift)
            gap = Math.hypot(mx - b.us.x, my - b.us.y);
            k = z.pts.length / (z.pts.length + c.zeroPrior) * Math.max(0, 1 - c.zeroDead / Math.max(gap, 1e-6));
            if (gap <= c.zeroMax) { g.bias = { x: (mx - b.us.x) * k, y: (my - b.us.y) * k }; g.zeroed = true; }
          }
        }
      } else if (g.zero && curSpot().name !== 'BASE') g.zero = null;                       // he left the base: the gap is fixed now
      if (g.bias) p = { x: p.x - g.bias.x, y: p.y - g.bias.y };
      g.win.push({ x: p.x, y: p.y, t: f.t, acc: g.last.acc });
      kept = []; for (i = 0; i < g.win.length; i++) if (f.t - g.win[i].t <= c.winMs) kept.push(g.win[i]);
      g.win = kept.slice(-c.win);
      x = median(g.win.map(function (q) { return q.x; })); y = median(g.win.map(function (q) { return q.y; }));
      g.pos = { x: x, y: y, t: f.t };
      m = magnet(); before = curSpot();
      // Ends: on the base marker, yet clearly at THEIR base for a while: the teams switched ends (and the HUD was not told,
      // or was told after a side setting that was only a correction). Our base becomes the other stop.
      b = bases(Fm());
      if (b && before.name === 'BASE' && Math.hypot(x - b.them.x, y - b.them.y) <= c.baseZone &&
          Math.hypot(x - b.us.x, y - b.us.y) - Math.hypot(x - b.them.x, y - b.them.y) >= c.baseFar) {
        if (!g.far) g.far = f.t;
        if (f.t - g.far >= c.swapMs) { g.swapped = !g.swapped; clearWin(); g.events.push({ t: 'ends', at: f.t }); }
        return null;                                                                // he stays on the base meanwhile
      }
      g.far = 0;
      // "Clearly": the other bunker must be nearer by the magnet's margin AND by a share of the phone's own ± figure.
      accFt = (num(g.last.acc) ? median(g.win.map(function (q) { return q.acc; })) : 5) / FT;
      mg = Math.max(c.margin, c.marginK * accFt);
      if (g.claimAt && f.t - g.claimAt < c.claimMs) mg = Math.max(2 * mg, mg + 6);       // he said where he is
      best = Fm().nearestSpot(x, y, null, 'us');
      here = Math.hypot(before.x - x, before.y - y);
      if (best && best.name !== before.name && best.d + mg > here) { x = before.x; y = before.y; }   // not clearly: the magnet's wait starts over
      else if (best && best.name !== before.name && g.movedAt &&
          Math.hypot(best.x - before.x, best.y - before.y) > c.reachFtS * (f.t - g.movedAt) / 1000 + c.reachFt) { x = before.x; y = before.y; }   // too far to have run there yet
      s = m.feed(x, y, f.t);
      s = curSpot();
      if (s.name !== before.name) g.movedAt = f.t;
      else if (!g.movedAt) g.movedAt = f.t;
      // sure: a good fix, re-zeroed this point (or sharp, ±5 m or better), and near the bunker he is shown at
      g.sure = g.last.acc <= c.warnAcc && (g.zeroed || g.last.acc <= 5) && Math.hypot(g.pos.x - s.x, g.pos.y - s.y) <= Math.max(15, mg * 2) &&
        !(best && best.name !== s.name && best.d + c.margin > Math.hypot(g.pos.x - s.x, g.pos.y - s.y));
      return s.name !== before.name ? s : null;
    };

    // What the lens shows. gps: none (no fix lately, or none yet) | poor (worse than ±15 m: not used) | weak (±8-15 m) | good
    g.status = function (now) {
      var acc = g.last ? g.last.acc : NaN, gps;
      if (!g.last || now - g.lastAt > c.lostMs) gps = 'none';
      else if (!(acc <= c.maxAcc)) gps = 'poor';
      else if (acc > c.warnAcc) gps = 'weak';
      else gps = 'good';
      return { gps: gps, acc: num(acc) ? Math.round(acc) : null, ft: num(acc) ? Math.round(acc / FT) : null, calibrated: !!g.cal,
        step: g.step, swapped: g.swapped, mirror: !!(g.cal && g.cal.mirror), spot: curSpot().name, pos: g.pos,
        sure: gps === 'good' && !!g.sure, zeroed: g.zeroed, gapFt: g.bias ? Math.round(Math.hypot(g.bias.x, g.bias.y)) : null };
    };
    g.takeEvents = function () { var e = g.events; g.events = []; return e; };
    if (opt.cal) g.load(opt.cal);
    return g;
  }

  var G = { VERSION: '0.7', CFG: CFG, create: create, calibrate: calibrate, validCal: validCal, bases: bases };
  if (typeof module !== 'undefined' && module.exports) module.exports = G;
  if (typeof window !== 'undefined') window.GPSMAGNET = G;
})(typeof window !== 'undefined' ? window : this);
