// Pure demo logic: scripted point + line-of-sight + cover. No DOM, no network. Works in browser and Node.
(function (root) {
  'use strict';
  var F = (root.MAUI_FIELD) || (typeof require === 'function' ? require('./field-maui.js') : null);
  var A = F.aspect;
  var LOOP = 40, STALE = 10;             // seconds; markers drop at 10 s
  var MAX_ENEMY = 4, MAX_TEAM = 4;

  function lerpPath(k, t) {               // k: [[t,u,v],...]
    if (t <= k[0][0]) return [k[0][1], k[0][2]];
    for (var i = 1; i < k.length; i++) if (t <= k[i][0]) {
      var a = k[i - 1], b = k[i], f = (t - a[0]) / (b[0] - a[0] || 1);
      return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
    var l = k[k.length - 1]; return [l[1], l[2]];
  }
  // ---- the scripted point (u,v field units) ----
  var ME = [[0, 0.95, 0.50], [5, 0.90, 0.52], [15, 0.90, 0.52], [19, 0.84, 0.62], [40, 0.84, 0.62]];
  var TEAM = [
    [[0, 0.88, 0.22], [12, 0.80, 0.26], [40, 0.80, 0.26]],
    [[0, 0.88, 0.80], [14, 0.78, 0.76], [40, 0.78, 0.76]],
    [[0, 0.92, 0.36], [10, 0.74, 0.46], [40, 0.74, 0.46]]
  ];
  var ENEMIES = [
    { id: 'e1', path: [[0, 0.51, 0.36], [17, 0.51, 0.36], [20, 0.42, 0.28], [40, 0.42, 0.28]], seen: [[3, 6], [18, 22], [33, 38]], out: 38 },
    { id: 'e2', path: [[0, 0.72, 0.21], [40, 0.72, 0.21]], seen: [[9, 12]], out: 28 },
    { id: 'e3', path: [[0, 0.66, 0.70], [40, 0.66, 0.70]], seen: [[17, 20]], out: 31 },
    { id: 'e4', path: [[0, 0.58, 0.57], [40, 0.58, 0.57]], seen: [], out: 34 }
  ];
  var UAV = [22, 30];
  var SHOTS = [{ e: 'e2', at: 9, dur: 2.5 }, { e: 'e3', at: 17.5, dur: 2.5 }];

  // ---- geometry ----
  function W(p) { return [p[0] * A, p[1]]; }
  var BLOCK = F.bunkers.filter(function (b) { return b.conf !== 'l' && b.h !== 'L'; }).map(function (b) {
    var poly = b.p.map(W), c = W(b.c), r = 0;
    poly.forEach(function (q) { r = Math.max(r, Math.hypot(q[0] - c[0], q[1] - c[1])); });
    return { id: b.id, poly: poly, c: c, r: r };
  });
  function inPoly(pt, poly) {
    var x = pt[0], y = pt[1], ins = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  function segX(a, b, c, d) {
    function o(p, q, r) { return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); }
    var d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  // clear line of sight between two world points (2D estimate; a bunker holding an endpoint is ignored)
  function los(a, b) {
    for (var i = 0; i < BLOCK.length; i++) {
      var k = BLOCK[i];
      if (inPoly(a, k.poly) || inPoly(b, k.poly)) continue;
      for (var m = 0, n = k.poly.length - 1; m < k.poly.length; n = m++) if (segX(a, b, k.poly[m], k.poly[n])) return false;
    }
    return true;
  }
  function inField(p) { return p[0] > 0.02 * A && p[0] < 0.98 * A && p[1] > 0.02 && p[1] < 0.98; }
  // nearest hidden spot: behind a bunker, away from every known enemy
  function cover(me, threats) {
    if (!threats.length) return null;
    var best = null, bd = 1e9;
    BLOCK.forEach(function (k) {
      var dd = Math.hypot(k.c[0] - me[0], k.c[1] - me[1]);
      if (dd > 0.42 || dd < 0.02) return;
      var vx = 0, vy = 0;
      threats.forEach(function (t) { var l = Math.hypot(k.c[0] - t[0], k.c[1] - t[1]) || 1; vx += (k.c[0] - t[0]) / l; vy += (k.c[1] - t[1]) / l; });
      var vl = Math.hypot(vx, vy) || 1, p = [k.c[0] + vx / vl * (k.r + 0.035), k.c[1] + vy / vl * (k.r + 0.035)];
      if (!inField(p)) return;
      for (var i = 0; i < threats.length; i++) if (los(threats[i], p)) return;
      var d2 = Math.hypot(p[0] - me[0], p[1] - me[1]);
      if (d2 < bd) { bd = d2; best = p; }
    });
    return best;
  }

  // ---- state at demo time t (pure) ----
  function inAny(iv, t) { for (var i = 0; i < iv.length; i++) if (t >= iv[i][0] && t < iv[i][1]) return iv[i]; return null; }
  function lastSeenEnd(iv, t) { var e = -1; iv.forEach(function (x) { if (x[1] <= t && x[1] > e) e = x[1]; }); return e; }
  function stateAt(t) {
    t = ((t % LOOP) + LOOP) % LOOP;
    var me = lerpPath(ME, t), meW = W(me);
    var uav = t >= UAV[0] && t < UAV[1];
    var enemies = [], alive = 0;
    ENEMIES.forEach(function (e) {
      var out = t >= e.out, seenAll = e.seen.concat([UAV]);
      if (!out) alive++;
      var seenIv = inAny(e.seen, t), solid = !out && (!!seenIv || uav), pos, age = 0, shown = false;
      if (out) { shown = t < e.out + 2; pos = lerpPath(e.path, e.out); }
      else if (solid) { shown = true; pos = lerpPath(e.path, t); }
      else {
        var end = lastSeenEnd(seenAll, t);
        if (end >= 0 && t - end < STALE) { shown = true; age = t - end; pos = lerpPath(e.path, end); }
      }
      if (!shown) return;
      var trail = [];
      if (solid && !out) for (var s = 0; s <= 3.0001; s += 0.3) {
        var ts = t - s; if (ts < 0 || !(inAny(e.seen, ts) || (ts >= UAV[0] && ts < UAV[1]))) break;
        trail.push(lerpPath(e.path, ts));
      }
      var moved = trail.length > 1 && Math.hypot(trail[0][0] - trail[trail.length - 1][0], trail[0][1] - trail[trail.length - 1][1]) > 0.02;
      var fresh = solid && seenIv ? t - seenIv[0] : 99;
      enemies.push({ id: e.id, pos: pos, solid: solid, age: age, out: out, trail: moved ? trail : [], fresh: fresh });
    });
    var team = TEAM.slice(0, MAX_TEAM - 1).map(function (k) { return lerpPath(k, t); });
    var shot = null;
    SHOTS.forEach(function (s) { if (t >= s.at && t < s.at + s.dur) { var en = enemies.filter(function (x) { return x.id === s.e; })[0]; if (en) shot = { e: s.e, since: t - s.at, pos: en.pos }; } });
    var known = enemies.filter(function (e) { return !e.out; });
    var lane = null;
    known.forEach(function (e) {
      if (!e.solid || lane) return;
      var ew = W(e.pos);
      if (Math.hypot(ew[0] - meW[0], ew[1] - meW[1]) < 0.62 && los(ew, meW)) lane = e;
    });
    var cv = (lane || shot) ? cover(meW, known.map(function (e) { return W(e.pos); })) : null;
    return { t: t, me: me, team: team, enemies: enemies, alive: alive, us: 1 + team.length, uav: uav ? UAV[1] - t : 0, shot: shot, lane: lane, cover: cv };
  }
  var api = { stateAt: stateAt, los: los, cover: cover, W: W, A: A, LOOP: LOOP, STALE: STALE, MAX_ENEMY: MAX_ENEMY, MAX_TEAM: MAX_TEAM, bunkers: F.bunkers, label: F.label };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.HUDCORE = api;
})(typeof window !== 'undefined' ? window : globalThis);
