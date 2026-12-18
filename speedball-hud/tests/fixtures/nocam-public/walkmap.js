/* Walk-the-field mapper: the logic. No DOM, no timers, no network.
   He stands at each bunker with his phone; the GPS fixes become a field layout that FIELD.validate() accepts.
   Loads in a browser as window.WALKMAP (after field.js) and in Node via require() (pass the field model as opt.F).
   Units: GPS in degrees, the local plane in metres (east, north), the field in feet as in field.js
   (x+ = dorito side, x- = snake side, y+ = toward OUR base). See docs/WALK-MAPPING.md for the method and its limits. */
(function (root) {
  'use strict';

  var FT = 0.3048;                       // metres in a foot
  var CFG = {
    holdMs: 4000,                        // stand still this long at every stop…
    settleMs: 1000,                      // …after ignoring the first second (the receiver is still catching up with him)
    minFixes: 3, maxHoldMs: 15000,       // a hold stretches (to 15 s at most) until it has 3 fixes that agree
    maxAcc: 30,                          // fixes the phone itself rates worse than ±30 m are not used
    gateK: 3.5, gateMin: 2.5,            // a fix further than this (× the scatter, at least 2.5 m) from the rest is thrown out
    jumpGuard: true, jumpMin: 5, lookBackMs: 20000, calmMs: 8000,     // a jump of 5 m+ between two fixes: wait up to 8 s for GPS to come back
    minFixSigma: 0.3,                    // never believe single fixes are better than this (m): a frozen reading shows no scatter
    siteK: 0.2, placeM: 0.25,            // error that a longer hold cannot average away: part of the phone's own ± figure; where he stood
    driftK: 0.4, tau: 600,               // slow GPS wander: size as a share of the phone's ± figure, memory in seconds
    prior: 4, floorM: 0.35,              // the assumptions above count as 4 measurements against real re-visits; no stop is ever rated better than 0.35 m
    lenMin: 90, lenMax: 200, widMin: 50, widMax: 140, widDefault: 120,      // sane speedball sizes, feet
    standBack: 2.5, standSnake: 2.3,     // where he stands: the same spots field.js uses for callouts
    grid: 0.5,                           // layout positions are rounded to half a foot, like the editor
    warnAcc: 8, poorAcc: 15,             // the phone's ± figure (m): above 8 warn, above 15 do not trust
    relative: true, mid: true, tidy: true, snakeLine: true, labels: true, robust: true      // the constraints (tests switch them off)
  };
  var REFS = { us: 1, them: 1, side: 1 };

  // ---------- geodesy: degrees <-> metres on a local plane (exact to millimetres over a paintball field) ----------
  var RAD = Math.PI / 180, WGS_A = 6378137, WGS_E2 = 0.00669437999014;
  function radii(lat) { var s = Math.sin(lat * RAD), w = 1 - WGS_E2 * s * s; return { M: WGS_A * (1 - WGS_E2) / (w * Math.sqrt(w)), N: WGS_A / Math.sqrt(w) }; }
  function project(o, lat, lon) { var r = radii(o.lat); return { e: (lon - o.lon) * RAD * r.N * Math.cos(o.lat * RAD), n: (lat - o.lat) * RAD * r.M }; }
  function unproject(o, e, n) { var r = radii(o.lat); return { lat: o.lat + n / (r.M * RAD), lon: o.lon + e / (r.N * Math.cos(o.lat * RAD) * RAD) }; }

  // ---------- small helpers ----------
  function median(a) {
    var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1;
    return b.length ? (b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2) : NaN;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function cfg(opt) { var c = {}, k; for (k in CFG) c[k] = opt && opt[k] !== undefined ? opt[k] : CFG[k]; return c; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function num(v) { return typeof v === 'number' && isFinite(v); }

  // Cholesky factor (lower) of a symmetric positive-definite n×n matrix stored row by row; null if it is not one.
  function chol(A, n) {
    var L = new Float64Array(n * n), i, j, k, s, d;
    for (j = 0; j < n; j++) {
      s = A[j * n + j];
      for (k = 0; k < j; k++) s -= L[j * n + k] * L[j * n + k];
      if (!(s > 1e-12)) return null;
      d = Math.sqrt(s); L[j * n + j] = d;
      for (i = j + 1; i < n; i++) {
        s = A[i * n + j];
        for (k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
        L[i * n + j] = s / d;
      }
    }
    return L;
  }
  function lowerInverse(L, n) {          // inverse of a lower-triangular matrix (also lower-triangular)
    var X = new Float64Array(n * n), i, j, k, s;
    for (j = 0; j < n; j++) {
      X[j * n + j] = 1 / L[j * n + j];
      for (i = j + 1; i < n; i++) {
        s = 0;
        for (k = j; k < i; k++) s -= L[i * n + k] * X[k * n + j];
        X[i * n + j] = s / L[i * n + i];
      }
    }
    return X;
  }
  function spdInverse(A, n) {            // inverse of a symmetric positive-definite matrix; a ridge is added if it is nearly singular
    var L = chol(A, n), ridge = 1e-9, B, i, j, k, s;
    while (!L && ridge < 1) {
      B = new Float64Array(A); for (i = 0; i < n; i++) B[i * n + i] += ridge * (1 + Math.abs(A[i * n + i]));
      L = chol(B, n); ridge *= 100;
    }
    if (!L) return null;
    var X = lowerInverse(L, n), out = new Float64Array(n * n);
    for (i = 0; i < n; i++) for (j = 0; j <= i; j++) {
      s = 0;
      for (k = i; k < n; k++) s += X[k * n + i] * X[k * n + j];
      out[i * n + j] = s; out[j * n + i] = s;
    }
    return out;
  }

  // ---------- one hold -> one stop ----------
  // fixes: [{lat, lon, acc (metres, as the phone reports it), t (ms)}]. Averages them, weighting by the reported accuracy,
  // after throwing out fixes that sit far from the rest (GPS jumps). o: {origin: {lat, lon}, sigma: usual scatter so far (m)}
  function reduceStop(fixes, o) {
    o = o || {};
    var c = cfg(o), pts = [], poor = 0, seen = {}, i, f, p, acc, key;
    for (i = 0; i < (fixes || []).length; i++) {
      f = fixes[i];
      if (!f || !num(f.lat) || !num(f.lon)) continue;
      key = f.t + '|' + f.lat + '|' + f.lon; if (seen[key]) continue; seen[key] = 1;      // one reading delivered twice
      acc = num(f.acc) && f.acc > 0 ? f.acc : NaN;
      if (acc > c.maxAcc) { poor++; continue; }
      p = project(o.origin, f.lat, f.lon);
      pts.push({ e: p.e, n: p.n, acc: isFinite(acc) ? acc : 5, t: Number(f.t) || 0 });
    }
    if (!pts.length) return { ok: false, why: poor ? 'poor' : 'none', nPoor: poor, nUsed: 0, nRej: 0 };

    // The middle of the cloud (geometric median: up to half of the fixes can be wild without moving it far).
    var cx = median(pts.map(function (q) { return q.e; })), cy = median(pts.map(function (q) { return q.n; })), it, sw, sx, sy, d;
    for (it = 0; it < 25; it++) {
      sw = 0; sx = 0; sy = 0;
      for (i = 0; i < pts.length; i++) { d = Math.max(0.05, Math.hypot(pts[i].e - cx, pts[i].n - cy)); sw += 1 / d; sx += pts[i].e / d; sy += pts[i].n / d; }
      cx = sx / sw; cy = sy / sw;
    }
    var dist = pts.map(function (q) { return Math.hypot(q.e - cx, q.n - cy); });
    var sr = median(dist) / 1.1774;                                        // per-axis scatter if the cloud is Gaussian
    if (num(o.sigma)) sr = Math.max(sr, 0.7 * o.sigma);
    var gate = c.robust ? Math.max(c.gateK * sr, c.gateMin) : Infinity;
    var kept = pts.filter(function (q, k) { return dist[k] <= gate; });
    var aMed = median(kept.map(function (q) { return q.acc; })), W = 0, E = 0, N = 0, T = 0, uniq = {}, nEff = 0;
    kept.forEach(function (q) {
      var a = clamp(q.acc, aMed / 2, aMed * 2), w = 1 / (a * a);          // weight by reported accuracy, but never let one fix own the average
      q.w = w; W += w; E += w * q.e; N += w * q.n; T += q.t;
      key = Math.round(q.e * 100) + ',' + Math.round(q.n * 100); if (!uniq[key]) { uniq[key] = 1; nEff++; }
    });
    E /= W; N /= W;
    var v = 0; kept.forEach(function (q) { v += q.w * ((q.e - E) * (q.e - E) + (q.n - N) * (q.n - N)); });
    var scatter = nEff >= 2 ? Math.sqrt(v / (2 * W) * kept.length / (kept.length - 1)) : null;
    var nRej = pts.length - kept.length;
    return { ok: true, e: E, n: N, t: T / kept.length, nUsed: kept.length, nEff: nEff, nRej: nRej, nPoor: poor,
      scatter: scatter, acc: aMed, split: nRej > 0 && kept.length - nRej < 2 };
  }

  // Did GPS jump just before or during this hold? A jump = two fixes at most 2.5 s apart that are further apart than
  // anyone walks (5 m at least, and 3.5 × the usual step between fixes, so ordinary noise rarely counts).
  // The fixes between a jump out and the jump back are not used. If GPS has not come back after calmMs, the new
  // reading is taken as real. Returns {bad: [[from, to], …] in ms, jumped}.
  function jumpCheck(fixes, startMs, nowMs, o, c) {
    var seq = (fixes || []).filter(function (f) { return f && num(f.lat) && num(f.lon) && f.t >= startMs - c.lookBackMs; })
      .sort(function (a, b) { return a.t - b.t; }), steps = [], bad = [], i, a, b, dt, off = null;
    for (i = 1; i < seq.length; i++) {
      dt = (seq[i].t - seq[i - 1].t) / 1000; if (dt <= 0 || dt > 2.5) continue;
      a = project(o.origin, seq[i - 1].lat, seq[i - 1].lon); b = project(o.origin, seq[i].lat, seq[i].lon);
      steps.push({ t: seq[i].t, e: b.e - a.e, n: b.n - a.n, d: Math.hypot(b.e - a.e, b.n - a.n), slack: 2 * Math.max(0, dt - 1) });
    }
    if (steps.length < 3) return { bad: bad, jumped: false };
    var gate = Math.max(c.jumpMin, 3.5 * median(steps.map(function (q) { return q.d; }))), jumped = false;
    steps.forEach(function (q) {
      if (q.d <= gate + q.slack) return;                                      // slack: fixes further apart in time may be a brisk walk
      jumped = true;
      if (off && q.t - off.t >= c.calmMs) { bad.push([-Infinity, off.t]); off = null; }      // the last jump stayed: that is where GPS now says he is
      if (!off) { off = { t: q.t, e: q.e, n: q.n, d: q.d }; return; }                 // jumped out
      off.e += q.e; off.n += q.n;
      if (Math.hypot(off.e, off.n) < 0.5 * Math.max(off.d, q.d)) { bad.push([off.t, q.t]); off = null; }      // and straight back
    });
    if (off) {
      if (nowMs - off.t < c.calmMs) bad.push([off.t, Infinity]);          // still out: use what came before, or wait
      else bad.push([-Infinity, off.t]);                                   // it stayed
    }
    return { bad: bad, jumped: jumped };
  }

  // Is this hold finished? fixes: everything received lately (only those after startMs + settle are averaged).
  function holdStatus(fixes, startMs, nowMs, o) {
    var c = cfg(o), el = nowMs - startMs;
    var jc = c.jumpGuard && o && o.origin ? jumpCheck(fixes, startMs, nowMs, o, c) : { bad: [], jumped: false };
    var win = (fixes || []).filter(function (f) {
      return f.t >= startMs + c.settleMs && !jc.bad.some(function (iv) { return f.t >= iv[0] && f.t < iv[1]; });
    });
    var r = reduceStop(win, o), enough = r.ok && r.nUsed >= c.minFixes && !r.split;
    var done = (el >= c.holdMs && enough) || el >= c.maxHoldMs;
    if (done && !enough) {                                                   // out of time: take what there is, marked as shaky
      if (!r.ok) r = reduceStop((fixes || []).filter(function (f) { return f.t >= startMs + c.settleMs; }), o);
      if (r.ok) r.split = true;
    }
    return { done: done, ok: r.ok, stop: r, enough: enough, elapsed: el, jumped: jc.jumped,
      progress: done ? 1 : Math.min(0.97, el / c.holdMs), extending: el >= c.holdMs && !done,
      why: enough ? '' : (jc.jumped ? 'GPS jumped' : (!r.ok ? (r.why === 'poor' ? 'GPS too weak' : 'No GPS fix yet') : (r.split ? 'GPS jumped' : 'Waiting for GPS'))) };
  }

  // What the phone's own ± figure means for this job. level: none | good | weak | poor
  function accuracyWord(accM, ageMs) {
    if (!num(accM) || ageMs > 6000) return { level: 'none', text: 'No GPS', ft: null };
    var ft = Math.round(accM / FT);
    if (accM > CFG.poorAcc) return { level: 'poor', text: 'GPS too weak to trust', ft: ft };
    if (accM > CFG.warnAcc) return { level: 'weak', text: 'GPS weak', ft: ft };
    return { level: 'good', text: 'GPS ok', ft: ft };
  }

  // ---------- spoken bunker types ("dorito", "can", "snake", …). Unsure -> null: a wrong bunker is worse than a missed word. ----------
  var WORDS = [
    ['gbrick', /\b(giant|big|large|huge) ?bricks?\b|\bgiant\b/],
    ['mdorito', /\b(medium|med|big|large|tall) ?(dorito|doritos|burrito|dorita)\b/],
    ['dorito', /\b(dorito|doritos|dorita|darito|de rito|the rito|burrito)\b/],
    ['snake', /\b(snake|snakes|beam)\b/],
    ['temple', /\b(temple|temples|tempo)\b/],
    ['brick', /\b(brick|bricks)\b/],
    ['cake', /\b(cake|cakes)\b/],
    ['tree', /\b(tree|trees|three)\b/],
    ['maya', /\b(maya|mayan|maia|mya|my a|mayo)\b/],
    ['can', /\b(can|cans|cam|ken|kan)\b/]
  ];
  function parseVoice(text) {
    var t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ', hits = [], i;
    if (/\b(undo|scratch that|go back)\b/.test(t)) return { cmd: 'undo', heard: t.trim() };
    for (i = 0; i < WORDS.length; i++) if (WORDS[i][1].test(t)) hits.push(WORDS[i][0]);
    // "big dorito" also matches "dorito", "giant brick" also "brick": the longer name wins; two different bunkers in one breath -> unsure
    if (hits.indexOf('mdorito') >= 0) hits = hits.filter(function (h) { return h !== 'dorito'; });
    if (hits.indexOf('gbrick') >= 0) hits = hits.filter(function (h) { return h !== 'brick'; });
    if (hits.length === 1) return { type: hits[0], heard: t.trim() };
    if (!hits.length && /\b(mark|here|hold|got it)\b/.test(t)) return { cmd: 'mark', heard: t.trim() };
    return null;
  }

  // ---------- the walk: a plain object the page keeps (and saves on the phone) ----------
  // stage: us -> them -> side -> mid -> half -> close -> review  (-> pass2 -> close2 -> review)
  function newWalk(field, room, now) {
    return { v: 1, field: String(field || 'FIELD'), room: String(room || 'main'), createdAt: now || 0, origin: null,
      stage: 'us', pass: 1, seq: 0, flip: false, stops: [], bunkers: [], queue: [], log: [] };
  }
  function bunkerOf(w, id) { for (var i = 0; i < w.bunkers.length; i++) if (w.bunkers[i].id === id) return w.bunkers[i]; return null; }
  function liveBunkers(w) { return w.bunkers.filter(function (b) { return !b.gone; }); }

  // Add a finished hold. info: {type} at a bunker (stages mid, half) or {rewalk: pointId} to do one point again.
  function record(walk, red, info) {
    info = info || {};
    if (!red || !red.ok) return walk;
    var w = clone(walk), st = w.stage, i;
    var s = { pt: null, stage: st, pass: w.pass, e: red.e, n: red.n, t: red.t, nUsed: red.nUsed, nEff: red.nEff, nRej: red.nRej,
      scatter: red.scatter, acc: red.acc, split: !!red.split };
    if (info.rewalk) {
      // Doing one point again. Walked once before: the new stop replaces it. Walked twice or more: the new stop is the
      // tie-breaker, the earlier stop nearest to it stays and the others go ("two out of three agree").
      s.pt = info.rewalk; s.replaces = []; s.rewalk = true;
      var old = [], keep = -1, kd = Infinity, d;
      for (i = 0; i < w.stops.length; i++) if (w.stops[i].pt === s.pt && !w.stops[i].dead) old.push(i);
      if (!old.length) return walk;
      if (old.length > 1) old.forEach(function (k) { d = Math.hypot(w.stops[k].e - s.e, w.stops[k].n - s.n); if (d < kd) { kd = d; keep = k; } });
      old.forEach(function (k) { if (k !== keep) { w.stops[k].dead = true; s.replaces.push(k); } });
    } else if (st === 'us') { s.pt = 'us'; w.stage = 'them'; }
    else if (st === 'them') { s.pt = 'them'; w.stage = 'side'; }
    else if (st === 'side') { s.pt = 'side'; w.stage = 'mid'; }
    else if (st === 'mid' || st === 'half') {
      if (!info.type || liveBunkers(w).length >= 40) return walk;
      s.pt = 'b' + (++w.seq); s.made = true;
      w.bunkers.push({ id: s.pt, type: info.type, mid: st === 'mid' });
    } else if (st === 'close') { s.pt = 'us'; w.stage = 'review'; }
    else if (st === 'pass2') { s.pt = w.queue.shift(); if (!w.queue.length) w.stage = 'close2'; }
    else if (st === 'close2') { s.pt = 'us'; w.stage = 'review'; }
    else return walk;
    w.stops.push(s); w.log.push({ a: 'stop' });
    return w;
  }
  // Move on without a hold: skip the sideline, "that's all on the 50", "that's every bunker", skip one on the second pass, skip the way back.
  function advance(walk) {
    var w = clone(walk), st = w.stage, rec = { a: 'adv', from: st, queue: w.queue.slice() };
    if (st === 'side') w.stage = 'mid';
    else if (st === 'mid') w.stage = 'half';
    else if (st === 'half') w.stage = 'close';
    else if (st === 'close' || st === 'close2') w.stage = 'review';
    else if (st === 'pass2') { w.queue.shift(); if (!w.queue.length) w.stage = 'close2'; }
    else return walk;
    w.log.push(rec); return w;
  }
  function reopen(walk) {                                 // from the report: add bunkers that were missed
    if (walk.stage !== 'review') return walk;
    var w = clone(walk); w.log.push({ a: 'adv', from: 'review', queue: w.queue.slice() }); w.stage = 'half'; return w;
  }
  // Second pass: every point again, in the same order, so that each one is re-visited a full pass later, when the GPS
  // error has had time to change. (Simulated walks show no measurable difference from the reverse order: docs/WALK-MAPPING.md.)
  function startPass2(walk) {
    if (walk.stage !== 'review') return walk;
    var w = clone(walk), seen = {}, order = [];
    w.stops.forEach(function (s) { if (!s.dead && s.pt !== 'us' && !seen[s.pt] && !(bunkerOf(w, s.pt) || {}).gone) { seen[s.pt] = 1; order.push(s.pt); } });
    if (!order.length) return walk;
    w.log.push({ a: 'pass', from: 'review', queue: w.queue.slice(), pass: w.pass });
    w.queue = order; w.pass += 1; w.stage = 'pass2';
    return w;
  }
  function edit(walk, id, fn) {
    var w = clone(walk), b = bunkerOf(w, id); if (!b || b.gone) return walk;
    w.log.push({ a: 'edit', id: id, type: b.type, mid: b.mid, turn: b.turn || 0 }); fn(b); return w;
  }
  function setType(walk, id, type) { return type ? edit(walk, id, function (b) { b.type = type; }) : walk; }
  function setMid(walk, id, mid) { return edit(walk, id, function (b) { b.mid = !!mid; }); }
  function turn(walk, id) { return edit(walk, id, function (b) { b.turn = ((b.turn || 0) + 90) % 360; }); }      // snake beams, bricks: along or across
  function removeBunker(walk, id) {
    var w = clone(walk), b = bunkerOf(w, id); if (!b || b.gone) return walk;
    b.gone = true; w.log.push({ a: 'del', id: id, queue: w.queue.slice(), stage: w.stage });
    w.queue = w.queue.filter(function (q) { return q !== id; });
    if (w.stage === 'pass2' && !w.queue.length) w.stage = 'close2';
    return w;
  }
  function setFlip(walk, flip) { var w = clone(walk); w.flip = !!flip; return w; }
  // Undo the last thing he did (a stop, a "next", an edit, a delete).
  function undo(walk) {
    if (!walk.log.length) return walk;
    var w = clone(walk), a = w.log.pop(), s, b;
    if (a.a === 'stop') {
      s = w.stops.pop();
      (s.replaces || []).forEach(function (i) { if (w.stops[i]) delete w.stops[i].dead; });
      if (s.made) { w.bunkers = w.bunkers.filter(function (q) { return q.id !== s.pt; }); w.seq -= 1; }
      if (!s.replaces) { if (s.stage === 'pass2') w.queue.unshift(s.pt); w.stage = s.stage; }
    } else if (a.a === 'adv') { w.stage = a.from; w.queue = a.queue; }
    else if (a.a === 'pass') { w.stage = a.from; w.queue = a.queue; w.pass = a.pass; }
    else if (a.a === 'edit') { b = bunkerOf(w, a.id); if (b) { b.type = a.type; b.mid = a.mid; b.turn = a.turn; } }
    else if (a.a === 'del') { b = bunkerOf(w, a.id); if (b) delete b.gone; w.queue = a.queue; w.stage = a.stage; }
    return w;
  }
  function lastAction(walk) {                              // words for the Undo button
    var a = walk.log[walk.log.length - 1], s, b;
    if (!a) return '';
    if (a.a === 'stop') {
      s = walk.stops[walk.stops.length - 1]; b = bunkerOf(walk, s.pt);
      return s.pt === 'us' ? 'your base' : s.pt === 'them' ? 'their base' : s.pt === 'side' ? 'the edge' : (b ? b.type : 'stop');
    }
    return a.a === 'del' ? 'delete' : a.a === 'edit' ? 'change' : 'last step';
  }

  // ---------- geometry of a piece: how big it is and where he stands for it ----------
  function defaultRot(type, x) { return type === 'snake' ? 90 : ((type === 'dorito' || type === 'mdorito') && x < 0 ? 180 : 0); }
  function geom(F, type, rot, xSign, c) {
    c = c || CFG;
    var fp = F.footprint({ type: type, x: 0, y: 0, rot: rot }, false), b;
    if (fp.shape === 'circle') b = [-fp.r, -fp.r, fp.r, fp.r];
    else { b = [1e9, 1e9, -1e9, -1e9]; fp.pts.forEach(function (q) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); }); }
    var g = { hx: (b[2] - b[0]) / 2, hy: (b[3] - b[1]) / 2, bx: (b[0] + b[2]) / 2, by: (b[1] + b[3]) / 2 };
    // He stands where field.js puts the callout spot: an arm's length behind the piece (our-base side), centred;
    // for a snake beam, beside its middle on the sideline side.
    if (type === 'snake') { g.sx = xSign < 0 ? b[0] - c.standSnake : b[2] + c.standSnake; g.sy = g.by; }
    else { g.sx = g.bx; g.sy = b[3] + c.standBack; }
    return g;
  }
  // A point on the local plane (metres) -> field feet, with the frame solve() found.
  function toField(frame, e, n) {
    var dx = e - frame.ox, dn = n - frame.oy, cs = Math.cos(frame.theta), sn = Math.sin(frame.theta);
    return { x: frame.h * (-dx * sn + dn * cs) / FT, y: (dx * cs + dn * sn) / FT };
  }

  // ---------- the estimate ----------
  // Every stop is one measurement: z = (where that point really is) + (GPS error at that moment).
  // The GPS error is modelled as a slow wander shared by stops taken close together in time, plus an independent part per stop.
  // Unknowns: the field frame (centre, direction, length, width) and each bunker's position in field feet. Solved together by
  // weighted least squares (Gauss-Newton), so every re-visit, the centre-line bunkers (y = 0) and both bases pull on one answer.
  // A constant GPS offset cancels completely: the frame is built from points he walked, not from the map of the world.
  function solve(walk, opt) {
    var c = cfg(opt), F = (opt && opt.F) || root.FIELD, out = { ok: false, need: null };
    if (!F || !F.TYPES) throw new Error('WALKMAP.solve needs the field model (opt.F or window.FIELD)');
    var gone = {}, stops = [], i, j, k, s, b;
    walk.bunkers.forEach(function (q) { if (q.gone || !F.TYPES[q.type]) gone[q.id] = 1; });
    walk.stops.forEach(function (q) { if (!q.dead && !gone[q.pt] && (REFS[q.pt] || bunkerOf(walk, q.pt))) stops.push(q); });
    var n = stops.length, by = {};
    stops.forEach(function (q, idx) { (by[q.pt] = by[q.pt] || []).push(idx); });
    function meanOf(pt) { var e = 0, m = 0; by[pt].forEach(function (idx) { e += stops[idx].e; m += stops[idx].n; }); return { e: e / by[pt].length, n: m / by[pt].length }; }
    if (!by.us) { out.need = 'us'; return out; }
    if (!by.them) { out.need = 'them'; return out; }
    var U = meanOf('us'), T = meanOf('them'), Lm = Math.hypot(U.e - T.e, U.n - T.n);
    if (Lm < 6) { out.need = 'them'; out.why = 'The two bases are almost the same spot.'; return out; }
    var th = Math.atan2(U.n - T.n, U.e - T.e), ox = (U.e + T.e) / 2, oy = (U.n + T.n) / 2;

    // Which side is the snake on? x- must be the snake side. r = the right-hand side when he faces their base from his own.
    var rE = -Math.sin(th), rN = Math.cos(th), h = 1, sideRaw = null, snakeRaw = [], conflict = false, sideKnown = false;
    if (by.side) { var S0 = meanOf('side'); sideRaw = (S0.e - ox) * rE + (S0.n - oy) * rN; h = sideRaw < 0 ? 1 : -1; sideKnown = true; }
    var bl = walk.bunkers.filter(function (q) { return !gone[q.id] && by[q.id]; });
    bl.forEach(function (q) { if (q.type === 'snake') { var m = meanOf(q.id); snakeRaw.push((m.e - ox) * rE + (m.n - oy) * rN); } });
    if (snakeRaw.length >= 2) {
      var sm = median(snakeRaw), same = snakeRaw.every(function (v) { return v * sm > 0; });
      if (same && Math.abs(sm) > 3) { var hs = sm < 0 ? 1 : -1; if (sideKnown && hs !== h) conflict = true; h = hs; sideKnown = true; }
    }
    if (walk.flip) h = -h;
    var sideSign = sideRaw === null ? -1 : (sideRaw * h < 0 ? -1 : 1);      // the sideline he stood on, in field x (normally -1: the snake side)

    // Noise model.
    var sc = [], wsum = 0, vsum = 0, accs = [];
    stops.forEach(function (q) { if (q.nEff >= 2 && num(q.scatter)) sc.push(q.scatter * q.scatter); if (num(q.acc) && q.acc > 0) accs.push(q.acc); });
    var scMed = sc.length ? median(sc) : 0;
    stops.forEach(function (q) { if (q.nEff >= 2 && num(q.scatter)) { var wv = q.nEff - 1; wsum += wv; vsum += wv * Math.min(q.scatter * q.scatter, 9 * scMed + 1e-9); } });
    var accRaw = accs.length ? median(accs) : 5, accM = clamp(accRaw, 3, 30);
    var sigW = Math.max(c.minFixSigma, wsum ? Math.sqrt(vsum / wsum) : 0);      // readings that never move while he stands show no scatter: the receiver has smoothed them already
    var site = c.siteK * accM, sigB = c.relative ? c.driftK * accM : 0;
    var Sg = new Float64Array(n * n), si2, s2all = [];
    for (i = 0; i < n; i++) {
      si2 = sigW * sigW / Math.max(1, stops[i].nEff || stops[i].nUsed || 1) + site * site + c.placeM * c.placeM;
      s2all.push(si2);
      if (stops[i].split) si2 += 9;                                           // a hold where GPS jumped: trust it far less
      for (j = 0; j < n; j++) Sg[i * n + j] = (i === j ? si2 : 0) + sigB * sigB * Math.exp(-Math.abs(stops[i].t - stops[j].t) / 1000 / c.tau);
    }
    var Lc = chol(Sg, n); if (!Lc) { out.need = 'us'; out.why = 'bad timing data'; return out; }
    var Wt = lowerInverse(Lc, n);

    // Unknowns (metres, radians): 0 ox, 1 oy, 2 theta, 3 L, [W, and for each sideline stop how far along the line he stood],
    // then per bunker x (and y unless it is on the 50).
    var P = 4, iW = -1, ysOf = {}, u = [ox, oy, th, Lm], B = {}, list = [];
    function fieldM(m) { var dx = m.e - u[0], dn = m.n - u[1], cs = Math.cos(u[2]), sn = Math.sin(u[2]); return { x: h * (-dx * sn + dn * cs), y: dx * cs + dn * sn }; }
    if (by.side) {
      iW = P++; u[iW] = 2 * Math.abs(fieldM(meanOf('side')).x);
      by.side.forEach(function (idx) { ysOf[idx] = P++; u[ysOf[idx]] = fieldM(stops[idx]).y; });      // anywhere along the edge will do, each time
    }
    bl.forEach(function (q, idx) {
      var m = fieldM(meanOf(q.id)), rot = (defaultRot(q.type, m.x) + (q.turn || 0)) % 360, g = geom(F, q.type, rot, m.x < 0 ? -1 : 1, c);
      var it = { id: q.id, num: idx + 1, type: q.type, mid: !!q.mid, rot: rot, g: g, sx: g.sx * FT, sy: g.sy * FT, ix: P++, iy: -1, stops: by[q.id].length };
      u[it.ix] = m.x - it.sx;
      if (!(it.mid && c.mid)) { it.iy = P++; u[it.iy] = m.y - it.sy; }
      B[q.id] = it; list.push(it);
    });

    var Je = new Float64Array(n * P), Jn = new Float64Array(n * P), re = new Float64Array(n), rn = new Float64Array(n);
    var JeW = new Float64Array(n * P), JnW = new Float64Array(n * P), reW = new Float64Array(n), rnW = new Float64Array(n);
    var Nm = new Float64Array(P * P), g1 = new Float64Array(P), Ninv = null, chi2 = 0, iter, a, row;
    function build() {
      var cs = Math.cos(u[2]), sn = Math.sin(u[2]), xe = -h * sn, xn = h * cs, ye = cs, yn = sn, qx, qy, wv, se, s2, rk, ri, ja, jb;
      Je.fill(0); Jn.fill(0);
      for (i = 0; i < n; i++) {
        s = stops[i]; row = i * P; b = B[s.pt];
        if (s.pt === 'us') { qx = 0; qy = u[3] / 2; Je[row + 3] = ye / 2; Jn[row + 3] = yn / 2; }
        else if (s.pt === 'them') { qx = 0; qy = -u[3] / 2; Je[row + 3] = -ye / 2; Jn[row + 3] = -yn / 2; }
        else if (s.pt === 'side') { qx = sideSign * u[iW] / 2; qy = u[ysOf[i]]; Je[row + iW] = sideSign * xe / 2; Jn[row + iW] = sideSign * xn / 2; Je[row + ysOf[i]] = ye; Jn[row + ysOf[i]] = yn; }
        else {
          qx = u[b.ix] + b.sx; qy = (b.iy >= 0 ? u[b.iy] : 0) + b.sy;
          Je[row + b.ix] = xe; Jn[row + b.ix] = xn;
          if (b.iy >= 0) { Je[row + b.iy] = ye; Jn[row + b.iy] = yn; }
        }
        Je[row] = 1; Jn[row + 1] = 1;
        Je[row + 2] = qx * (-h * cs) + qy * (-sn); Jn[row + 2] = qx * (-h * sn) + qy * cs;
        re[i] = s.e - (u[0] + qx * xe + qy * ye); rn[i] = s.n - (u[1] + qx * xn + qy * yn);
      }
      // whiten with the noise model: stops close in time share their GPS error, so their difference counts for more
      JeW.fill(0); JnW.fill(0); chi2 = 0;
      for (i = 0; i < n; i++) {
        se = 0; s2 = 0; ri = i * P;
        for (k = 0; k <= i; k++) {
          wv = Wt[i * n + k]; if (wv === 0) continue;
          se += wv * re[k]; s2 += wv * rn[k]; rk = k * P;
          for (a = 0; a < P; a++) { if (Je[rk + a] !== 0) JeW[ri + a] += wv * Je[rk + a]; if (Jn[rk + a] !== 0) JnW[ri + a] += wv * Jn[rk + a]; }
        }
        reW[i] = se; rnW[i] = s2; chi2 += se * se + s2 * s2;
      }
      Nm.fill(0); g1.fill(0);
      for (i = 0; i < n; i++) {
        ri = i * P;
        for (a = 0; a < P; a++) {
          ja = JeW[ri + a]; jb = JnW[ri + a];
          if (ja === 0 && jb === 0) continue;
          g1[a] += ja * reW[i] + jb * rnW[i];
          for (k = a; k < P; k++) Nm[a * P + k] += ja * JeW[ri + k] + jb * JnW[ri + k];
        }
      }
      for (a = 0; a < P; a++) for (k = 0; k < a; k++) Nm[a * P + k] = Nm[k * P + a];
    }
    for (iter = 0; iter < 8; iter++) {
      build();
      Ninv = spdInverse(Nm, P);
      if (!Ninv) { out.need = 'them'; out.why = 'not enough stops to place the field'; return out; }
      var big = 0, dlt;
      for (a = 0; a < P; a++) { dlt = 0; for (k = 0; k < P; k++) dlt += Ninv[a * P + k] * g1[k]; u[a] += dlt; big = Math.max(big, Math.abs(dlt)); }
      if (big < 1e-5) break;
    }
    build(); Ninv = spdInverse(Nm, P) || Ninv;
    var dof = 2 * n - P;

    // How well did re-visits agree with the assumed noise? Scale every uncertainty by that, but never claim that one
    // stop is better than floorM: two visits can agree and still share an error (how he stands, what the GPS sees there).
    var factor = dof > 0 ? Math.max(Math.min(1, c.floorM * c.floorM / median(s2all)), (c.prior + chi2) / (c.prior + dof)) : 1;
    function cov(a1, a2) { return (a1 < 0 || a2 < 0) ? 0 : Ninv[a1 * P + a2] * factor / (FT * FT); }      // feet²

    // ---------- field size ----------
    var lenRaw = u[3] / FT, widRaw = by.side ? u[iW] / FT : null;
    var Ln = Math.round(clamp(lenRaw, c.lenMin, c.lenMax)), Wd = Math.round(clamp(widRaw === null ? (opt && opt.width) || c.widDefault : widRaw, c.widMin, c.widMax));
    var lenClamped = Math.abs(Ln - lenRaw) > 1, widClamped = widRaw !== null && Math.abs(Wd - widRaw) > 1;

    // ---------- bunkers in feet, then the constraints GPS cannot break ----------
    list.forEach(function (q) {
      q.x = u[q.ix] / FT; q.y = q.iy >= 0 ? u[q.iy] / FT : 0; q.x0 = q.x; q.y0 = q.y;
      q.vx = Math.max(1e-4, cov(q.ix, q.ix)); q.vy = cov(q.iy, q.iy);
      // radius that should hold 9 errors in 10: two free directions, or one for a bunker pinned to the 50
      q.r90 = q.iy >= 0 ? 2.146 * Math.sqrt((q.vx + q.vy) / 2) : 1.645 * Math.sqrt(q.vx);
      q.s2 = q.r90 * q.r90;
    });
    var used = ['mirror'], notes = [];
    if (c.relative && n > Object.keys(by).length) used.push('time');
    if (c.mid && list.some(function (q) { return q.mid; })) used.push('mid');
    if (c.snakeLine) {                                     // snake beams run in one line along the sideline: if their x agree within their error, share it
      var sl = list.filter(function (q) { return q.type === 'snake' && q.rot % 180 === 90; });
      var xm = median(sl.map(function (q) { return q.x; }));
      sl = sl.filter(function (q) { return Math.abs(q.x - xm) <= 1.5 * Math.sqrt(q.vx) + 0.5; });      // a beam that is clearly off the line stays where it was measured
      if (sl.length >= 2) {
        var wsx = 0, xs = 0; sl.forEach(function (q) { wsx += 1 / q.vx; xs += q.x / q.vx; }); xs /= wsx;
        sl.forEach(function (q) { q.x = xs; }); used.push('snakeLine');
      }
    }
    if (c.tidy) {
      var hit = tidy(list, Wd, Ln), far = list.filter(function (q) { return Math.hypot(q.x - q.x0, q.y - q.y0) > 1; });
      if (hit.inside) used.push('inside');
      if (hit.overlap) used.push('overlap');
      if (far.length) notes.push((far.length === 1 ? 'Bunker ' : 'Bunkers ') + far.map(function (q) { return q.num; }).join(', ') + (far.length === 1 ? ' was' : ' were') + ' moved more than a foot so that nothing overlaps or leaves the field.');
    } else list.forEach(function (q) { if (q.mid) q.y = 0; else q.y = Math.max(0, q.y); });

    // ---------- layout ----------
    var pieces = list.map(function (q) {
      var p = { type: q.type, x: Math.round(q.x / c.grid) * c.grid, y: Math.round(q.y / c.grid) * c.grid, rot: q.rot };
      if (q.mid) { p.mid = true; p.y = 0; }
      return p;
    });
    if (c.labels) autoLabels(pieces, Wd, Ln);
    var layout = F.validate({ name: (opt && opt.name) || (walk.field + ' · GPS draft'), width: Wd, length: Ln, pieces: pieces });

    // ---------- the quality report ----------
    // Re-visits of one bunker: how far apart did they land once the slow wander is taken out? The wander at each stop is
    // estimated from all stops together (the part of the misfit that neighbours in time share).
    var ae = new Float64Array(n), an = new Float64Array(n), de = new Float64Array(n), dn = new Float64Array(n), cb;
    for (i = 0; i < n; i++) for (k = i; k < n; k++) { ae[i] += Wt[k * n + i] * reW[k]; an[i] += Wt[k * n + i] * rnW[k]; }
    for (i = 0; i < n; i++) {
      de[i] = re[i]; dn[i] = rn[i];
      for (j = 0; j < n; j++) { cb = sigB * sigB * Math.exp(-Math.abs(stops[i].t - stops[j].t) / 1000 / c.tau); de[i] -= cb * ae[j]; dn[i] -= cb * an[j]; }
    }
    var spreadMax = 0, spreadAt = 0, spreads = [];
    list.forEach(function (q) {
      var idx = by[q.id], dmax = 0;
      for (i = 0; i < idx.length; i++) for (j = i + 1; j < idx.length; j++)
        dmax = Math.max(dmax, Math.hypot(de[idx[i]] - de[idx[j]], dn[idx[i]] - dn[idx[j]]) / FT);
      q.spread = idx.length > 1 ? dmax : null;
      if (idx.length > 1) { spreads.push(dmax); if (dmax > spreadMax) { spreadMax = dmax; spreadAt = q.num; } }
      q.moved = Math.hypot(q.x - q.x0, q.y - q.y0);
      q.shaky = idx.some(function (ii) { return stops[ii].split || stops[ii].nUsed < c.minFixes; });
      // filed under "your half" but measured nearer the 50 than to the nearest place a mirrored bunker could stand
      q.near50 = !q.mid && q.y0 < (q.g.hy - q.g.by) / 2;
      if (q.near50) notes.push('Bunker ' + q.num + ' came out right on the centre line: if it stands ON the 50, say so (tap it).');
    });
    var closure = null;
    if (by.us.length > 1) { var a0 = stops[by.us[0]], a1 = stops[by.us[by.us.length - 1]]; closure = Math.hypot(a0.e - a1.e, a0.n - a1.n) / FT; }
    var pairs = [];                                        // bunkers closer together than their combined uncertainty: their order could be wrong
    for (i = 0; i < list.length; i++) for (j = i + 1; j < list.length; j++) {
      var p = list[i], q = list[j], dx = q.x0 - p.x0, dy = q.y0 - p.y0, dd = Math.hypot(dx, dy);
      if (dd > 40) continue;
      var ux = dd > 0.01 ? dx / dd : 1, uy = dd > 0.01 ? dy / dd : 0;
      var vxx = p.vx + q.vx - 2 * cov(p.ix, q.ix), vyy = p.vy + q.vy - 2 * cov(p.iy, q.iy);
      var vxy = cov(p.ix, p.iy) + cov(q.ix, q.iy) - cov(p.ix, q.iy) - cov(q.ix, p.iy);
      var sr = Math.sqrt(Math.max(0.01, ux * ux * vxx + uy * uy * vyy + 2 * ux * uy * vxy));
      if (dd < 2 * sr) pairs.push({ a: p.num, b: q.num, ta: p.type, tb: q.type, dist: r1(dd), sigma: r1(sr), sameType: p.type === q.type });
    }
    var r90s = list.map(function (q) { return q.r90; });
    var rep = { length: Ln, width: Wd, lengthRaw: r1(lenRaw), widthRaw: widRaw === null ? null : r1(widRaw), lenClamped: lenClamped, widClamped: widClamped,
      snakeSide: h > 0 ? 'left' : 'right', sideKnown: sideKnown, sideConflict: conflict, closureFt: closure === null ? null : r1(closure),
      passes: walk.pass, stops: n, revisits: n - Object.keys(by).length, dof: Math.max(0, dof), factor: r1(Math.sqrt(factor)),
      fixScatterFt: r1(sigW / FT), accFt: Math.round(accRaw / FT), accM: r1(accRaw),
      medianFt: r90s.length ? r1(median(r90s)) : 0, worstFt: r90s.length ? r1(Math.max.apply(null, r90s)) : 0,
      spreadFt: r1(spreadMax), spreadAt: spreadAt, spreadMedFt: spreads.length ? r1(median(spreads)) : null, twice: list.length ? spreads.length / list.length : 0,
      rewalks: stops.filter(function (q) { return q.rewalk && !REFS[q.pt]; }).length,
      pairs: pairs, notes: notes, used: used,
      bunkers: list.map(function (q) { return { id: q.id, num: q.num, type: q.type, mid: q.mid, x: r1(q.x), y: r1(q.y), r90: r1(q.r90), moved: r1(q.moved), stops: q.stops, spread: q.spread === null ? null : r1(q.spread), shaky: q.shaky, near50: q.near50 }; }) };
    grade(rep, c, list.length, pairs.filter(function (q) { return !q.sameType; }).length);
    out.ok = true; out.layout = layout; out.report = rep;
    out.frame = { ox: u[0], oy: u[1], theta: u[2], h: h, lengthM: u[3], widthM: by.side ? u[iW] : null };
    return out;
  }

  // Constraints no amount of GPS error may break: on the 50 means y = 0; a bunker cannot overlap its own mirror image,
  // another bunker, or leave the field. Boxes around each footprint are pushed apart; the less certain one moves more.
  function tidy(items, Wd, Ln) {
    var it, i, j, hitIn = {}, hitOv = {}, any;
    function bounds(q) {
      var x0 = q.x, y0 = q.y, lo = q.g.hy - q.g.by, hi = Ln / 2 - q.g.hy - q.g.by;
      q.y = q.mid ? 0 : clamp(q.y, Math.min(lo, hi), Math.max(lo, hi));          // lo: its own mirror image starts at the 50
      q.x = clamp(q.x, Math.min(0, -Wd / 2 + q.g.hx - q.g.bx), Math.max(0, Wd / 2 - q.g.hx - q.g.bx));
      if (Math.hypot(q.x - x0, q.y - y0) > 0.75) hitIn[q.id] = 1;
    }
    function push(p, q, mirror) {                          // mirror: p against the far half's copy of q
      var qy = mirror ? -(q.y + q.g.by) : q.y + q.g.by;
      var dx = (q.x + q.g.bx) - (p.x + p.g.bx), dy = qy - (p.y + p.g.by);
      var ovx = p.g.hx + q.g.hx - Math.abs(dx), ovy = p.g.hy + q.g.hy - Math.abs(dy);
      if (ovx <= 0.01 || ovy <= 0.01) return false;
      var wp = p.s2 / (p.s2 + q.s2), wq = 1 - wp, sg = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1;
      if (mirror) {
        if (ovy <= ovx) { p.y += ovy / 2 + 0.01; q.y += ovy / 2 + 0.01; }          // both step back from the 50
        else { p.x -= sg * ovx * wp; q.x += sg * ovx * wq; }
      } else if (ovx < ovy || (p.mid && q.mid)) { p.x -= sg * ovx * wp; q.x += sg * ovx * wq; }
      else if (p.mid) q.y += sy * ovy; else if (q.mid) p.y -= sy * ovy;
      else { p.y -= sy * ovy * wp; q.y += sy * ovy * wq; }
      return true;
    }
    for (it = 0; it < 30; it++) {
      any = false;
      for (i = 0; i < items.length; i++) bounds(items[i]);
      for (i = 0; i < items.length; i++) for (j = i + 1; j < items.length; j++) {
        if (push(items[i], items[j], false)) { any = true; hitOv[items[i].num + '-' + items[j].num] = 1; }
        if (!items[i].mid && !items[j].mid && push(items[i], items[j], true)) { any = true; hitOv[items[i].num + '~' + items[j].num] = 1; }
      }
      if (!any) break;
    }
    for (i = 0; i < items.length; i++) bounds(items[i]);
    return { inside: Object.keys(hitIn).length, overlap: Object.keys(hitOv).length };
  }

  // Names every team uses, given only where a piece stands (the rest get S1, D2, CAN 2… from field.js).
  function autoLabels(pieces, Wd, Ln) {
    function nearest(list, x, y, maxD) {
      var best = null, bd = maxD;
      list.forEach(function (p) { var d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } });
      return best;
    }
    var line = { snake: 1, dorito: 1, mdorito: 1 };
    var centre = pieces.filter(function (p) { return p.mid && Math.abs(p.x) <= 8; });
    if (centre.length === 1) centre[0].label = 'CENTER';
    var free = pieces.filter(function (p) { return !p.mid && !line[p.type]; });
    var home = nearest(free.filter(function (p) { return Math.abs(p.x) <= 10; }), 0, Ln / 2, 25);
    if (home) home.label = 'HOME';
    var sc = nearest(free.filter(function (p) { return p !== home && p.x < -Wd / 6; }), -Wd / 2, Ln / 2, 40);
    if (sc) sc.label = 'SC';
    var dc = nearest(free.filter(function (p) { return p !== home && p.x > Wd / 6; }), Wd / 2, Ln / 2, 40);
    if (dc) dc.label = 'DC';
  }

  // GOOD / CHECK / POOR, with the reason in one plain sentence. GOOD needs proof, not a model: (nearly) every bunker walked
  // twice, the two visits typically within 3 ft of each other and never more than 8 ft apart (after the slow wander is
  // taken out). In simulated walks that is what separates the maps that came out right from the ones that did not
  // (docs/WALK-MAPPING.md, "What the grade is worth").
  function grade(rep, c, count, swapPairs) {
    var g = 'GOOD', why = '';
    function down(to, text) { if (to === 'POOR' ? g !== 'POOR' : g === 'GOOD') { g = to; why = text; } }
    if (rep.lenClamped) down('POOR', 'The bases came out ' + Math.round(rep.lengthRaw) + ' ft apart, which is not a speedball field: walk both bases again.');
    if (rep.accM > c.poorAcc) down('POOR', 'The phone rated its own GPS at about ±' + rep.accFt + ' ft, too weak to place bunkers.');
    if (rep.closureFt !== null && rep.closureFt > 20) down('POOR', 'GPS wandered ' + Math.round(rep.closureFt) + ' ft between leaving your base and coming back.');
    if (rep.spreadMedFt !== null && rep.spreadMedFt > 8) down('POOR', 'Two visits to the same bunker typically landed ' + Math.round(rep.spreadMedFt) + ' ft apart: GPS was not steady enough today.');
    if (rep.medianFt > 12) down('POOR', 'A typical bunker is only known to within ' + Math.round(rep.medianFt) + ' ft: bunkers that close together cannot be told apart.');
    if (!count) down('POOR', 'No bunkers walked yet.');
    if (rep.sideConflict) down('CHECK', 'The snake beams came out on the other side from the sideline you marked: check which side is which.');
    if (!rep.sideKnown) down('CHECK', 'The app cannot tell which side is the snake side: if the map is mirrored left to right, flip it.');
    if (rep.twice < 0.8) down('CHECK', rep.revisits > 1 ? 'Most bunkers were walked only once, so there is no proof of how steady GPS was: walk it again.' : 'Walked once, so there is no proof of how steady GPS was: walk it again before you trust it.');
    if (rep.spreadFt > 8) down('CHECK', 'Two visits to bunker ' + rep.spreadAt + ' landed ' + Math.round(rep.spreadFt) + ' ft apart: walk that one again.');
    if ((rep.spreadMedFt !== null && rep.spreadMedFt > 3) || rep.worstFt > 6 || rep.medianFt > 3.5) down('CHECK', 'Bunkers are placed to within about ' + Math.round(rep.medianFt) + ' ft (worst ' + Math.round(rep.worstFt) + ' ft): a draft to fix by eye, not yet a map to play on.');
    if (swapPairs) down('CHECK', swapPairs + (swapPairs === 1 ? ' pair of bunkers is' : ' pairs of bunkers are') + ' closer together than GPS can separate: their order could be wrong.');
    if (rep.rewalks > Math.max(2, count / 4)) down('CHECK', rep.rewalks + ' bunkers needed a second try, so GPS was not steady: check every bunker by eye.');
    if (rep.widthRaw === null) down('CHECK', 'The sideline was skipped, so the width is a guess (' + rep.width + ' ft).');
    if (rep.widClamped) down('CHECK', 'The width came out ' + Math.round(rep.widthRaw) + ' ft, which is not a speedball field: it was set to ' + rep.width + ' ft.');
    if (g === 'GOOD') why = 'Bunkers walked twice landed within about ' + Math.max(1, Math.round(rep.spreadMedFt)) + ' ft of themselves. Still a GPS draft: check it against the real field.';
    rep.grade = g; rep.reason = why;
  }

  var W = { VERSION: '0.4', FT: FT, CFG: CFG, project: project, unproject: unproject, reduceStop: reduceStop, holdStatus: holdStatus,
    accuracyWord: accuracyWord, parseVoice: parseVoice, newWalk: newWalk, record: record, advance: advance, reopen: reopen,
    startPass2: startPass2, setType: setType, setMid: setMid, turn: turn, removeBunker: removeBunker, setFlip: setFlip, undo: undo,
    lastAction: lastAction, liveBunkers: liveBunkers, bunkerOf: bunkerOf, defaultRot: defaultRot, geom: geom, toField: toField, solve: solve };
  if (typeof module !== 'undefined' && module.exports) module.exports = W;
  if (typeof window !== 'undefined') window.WALKMAP = W;
})(typeof window !== 'undefined' ? window : this);
