/* Flow (v0.7-flow): expected positions ("guesses") and lane hints, from the flow research (public/flowdata.js).
   GUESSES ARE NOT SIGHTINGS. They come from research priors (written sources + a simulation on the true-size maps,
   mostly low / medium confidence) and are only there so the map is not empty when nobody calls. Real callouts always
   win: an "out" removes one guess of that side (v0.7.4: the guess at or nearest the spot called out; a spotless "one out"
   the least likely guess of that side), a called position pins one player there and removes the nearest guess.

   Pure: loads in a browser (window.FLOW) and in Node (require). Frame as public/fields.js: feet, origin at the field
   centre, x+ dorito side, y+ toward OUR base. F is the loaded field (window.FIELD: BUNKERS, SPOTS).

   FLOW.guess(DATA, F, o) -> { them: [guess], us: [guess], zones: {them: {S, C, D}, us: {...}}, sec }
     o: { fieldId, sec (seconds since the point started; below 0, before the horn: no guesses), profile 'rec' | 'team',
          n (players a side, 5; 0 is 0), players: [{id, team 'us'|'them', x, y, spot, out, seenAt}] (an out with no x, y is a
          spotless out), outs: {us, them} (optional: spotless outs this point, "one out", that no mark records),
          me: {x, y, spot}, alive: {us, them} (optional; a called count wins, 0 included),
          prev: the last result (keeps each guess's id and slides it to its new spot) , now (ms, for the slide) }
     guess: { id, team, spot, x, y, zone 'S'|'C'|'D', w (expected bodies there, 0..2), sure: w >= SHOW_W
              (a spot guess; else only a zone guess), conf 'low'|'medium', fx, fy, movedAt }
   FLOW.lanes(DATA, F, o) -> up to 2 lanes {from: [x, y], to: [x, y], target, tight, clear (ft), src 'research'|'los',
              seen (a called enemy) , w}
     o: { fieldId, me, sightings: [{x, y, spot}], guesses: [guess], max }
   FLOW.los(F, a, b, skip) -> { open, clear }: 2D line of sight between two points. As the research (geom.py): pieces
              3 ft or taller block, lower ones (snakes, short bricks) do not; clear = the least distance from the line to
              any blocking piece (ft). Under 2 ft (inside the map's error) the lane is "tight". */
(function (root) {
  'use strict';
  var SHOW_W = 0.35, TIGHT_FT = 2, BLOCK_H = 3, SLIDE_MS = 2000, KEYS = [5, 10, 20, 40, 60];

  function zoneOf(F, x) { var w = (F && F.WIDTH) || 120; return x < -w / 6 ? 'S' : x > w / 6 ? 'D' : 'C'; }
  function spotIndex(F) {
    var by = {}, i, s, S = (F && F.SPOTS) || [];
    for (i = 0; i < S.length; i++) { s = S[i]; by[s.name] = s; }
    return by;
  }
  // The research table for this point second: 5 s (where they are heading off the break) up to 60 s, straight between.
  function table(fd, profile, n, sec) {
    var sizes = [3, 5, 7], best = 5, i, k, a, b, ta, tb, f, out = {}, name;
    for (i = 0; i < sizes.length; i++) if (Math.abs(sizes[i] - n) < Math.abs(best - n)) best = sizes[i];
    var occ = fd.occ[(profile === 'team' ? 'team' : 'rec') + '_' + best + 'v' + best];
    if (!occ) return out;
    sec = Math.max(KEYS[0], Math.min(KEYS[KEYS.length - 1], sec || 0));
    for (k = 0; k < KEYS.length - 1 && sec > KEYS[k + 1]; k++);
    a = KEYS[k]; b = KEYS[Math.min(k + 1, KEYS.length - 1)]; ta = occ[a + 's'] || {}; tb = occ[b + 's'] || {};
    f = b > a ? (sec - a) / (b - a) : 0;
    for (name in ta) out[name] = (ta[name] || 0) * (1 - f);
    for (name in tb) out[name] = (out[name] || 0) + tb[name] * f;
    delete out['BASE/RUNNING']; delete out.MOVING;            // bodies in the open: not a spot to show
    // scale to n bodies (the table is for best-a-side)
    for (name in out) out[name] *= n / best;
    return out;
  }
  // n bodies onto spots: greedy on the expected count, at most cap a spot. Ties go by name (the same every time).
  function allocate(tab, n, cap) {
    var left = {}, used = {}, out = [], name, i, bestN, bestW;
    for (name in tab) { left[name] = tab[name]; used[name] = 0; }
    for (i = 0; i < n; i++) {
      bestN = null; bestW = -1;
      for (name in left) if (used[name] < cap && (left[name] > bestW + 1e-9 || (Math.abs(left[name] - bestW) <= 1e-9 && name < bestN))) { bestN = name; bestW = left[name]; }
      if (bestN === null) break;
      out.push({ spot: bestN, w: Math.max(0, tab[bestN] - used[bestN]) });
      used[bestN]++; left[bestN] -= 1;
    }
    return out;
  }
  function nearestIdx(list, x, y) {
    var i, d, bd = 1e18, bi = -1;
    for (i = 0; i < list.length; i++) { d = (list[i].x - x) * (list[i].x - x) + (list[i].y - y) * (list[i].y - y); if (d < bd) { bd = d; bi = i; } }
    return bi;
  }
  function confOf(fd, spot, profile) { var c = fd.conf[spot]; return (c && c[profile === 'team' ? 'team' : 'rec']) || 'low'; }

  // nAlive bodies of this side, minus the guesses at the spots called out (outsAt: one guess each, the one at or nearest
  // the spot), minus spotless outs (the least likely guesses), minus the guesses nearest drop (him) and pins (sightings).
  // v0.7.6: spotlessZ {S, D}: of the spotless outs, how many were said with a side ("dorito out"): those take the least
  // likely guess IN that zone (any zone if it has none), the rest the least likely guess anywhere, as before.
  function side(fd, F, idx, o, team, nAlive, pins, drop, outsAt, spotless, spotlessZ) {
    var tab = table(fd, o.profile, o.n, o.sec), cap = (fd.cap || {})[o.profile === 'team' ? 'team' : 'rec'] || 2;
    var al = allocate(tab, Math.max(0, nAlive + outsAt.length), cap), g = [], i, s, a, k;
    for (i = 0; i < al.length; i++) {
      a = al[i]; s = idx[team === 'them' ? 'their ' + a.spot : a.spot];
      if (!s) continue;                                        // a spot the loaded map does not have (an edited map)
      g.push({ team: team, spot: s.name, x: s.x, y: s.y, w: Math.round(Math.min(2, a.w) * 100) / 100, sure: a.w >= SHOW_W, zone: zoneOf(F, s.x), conf: confOf(fd, a.spot, o.profile) });
    }
    for (i = 0; i < outsAt.length; i++) { k = nearestIdx(g, outsAt[i].x, outsAt[i].y); if (k >= 0) g.splice(k, 1); }
    var zl = [], zk;
    if (spotlessZ) for (zk in { S: 1, D: 1 }) for (i = 0; i < (spotlessZ[zk] || 0); i++) zl.push(zk);
    for (i = 0; i < spotless && g.length; i++) { k = lowest(g, i < zl.length ? zl[i] : null); g.splice(k, 1); }
    for (i = 0; i < drop.length; i++) { k = nearestIdx(g, drop[i].x, drop[i].y); if (k >= 0) g.splice(k, 1); }
    for (i = 0; i < pins.length; i++) { k = nearestIdx(g, pins[i].x, pins[i].y); if (k >= 0) g.splice(k, 1); }
    return g;
  }
  function lowest(g, zone) {
    var i, k = -1;
    for (i = 0; i < g.length; i++) if ((!zone || g[i].zone === zone) && (k < 0 || g[i].w < g[k].w || (g[i].w === g[k].w && g[i].spot > g[k].spot))) k = i;
    return k < 0 ? lowest(g, null) : k;
  }
  // keep ids from the last result: the same spot keeps its guess; the rest move to the nearest new spot and slide there
  function carry(g, prev, team, now) {
    var old = (prev && prev[team]) || [], used = [], i, j, d, bd, bj, n = 0, id = 1;
    old.forEach(function (q) { if (q.id >= id) id = q.id + 1; });
    for (i = 0; i < g.length; i++) for (j = 0; j < old.length; j++) if (!used[j] && old[j].spot === g[i].spot) { used[j] = 1; g[i].id = old[j].id; g[i].fx = old[j].fx; g[i].fy = old[j].fy; g[i].movedAt = old[j].movedAt; break; }
    for (i = 0; i < g.length; i++) {
      if (g[i].id) continue;
      bd = 1e18; bj = -1;
      for (j = 0; j < old.length; j++) if (!used[j]) { d = Math.hypot(old[j].x - g[i].x, old[j].y - g[i].y); if (d < bd) { bd = d; bj = j; } }
      if (bj >= 0) { used[bj] = 1; g[i].id = old[bj].id; g[i].fx = old[bj].x; g[i].fy = old[bj].y; g[i].movedAt = now; n++; }
      else { g[i].id = id++; g[i].fx = g[i].x; g[i].fy = g[i].y; g[i].movedAt = -1e15; }
    }
    return n;
  }
  function zoneCount(F, guesses, seen) {
    var z = { S: { seen: 0, guess: 0 }, C: { seen: 0, guess: 0 }, D: { seen: 0, guess: 0 } };
    guesses.forEach(function (q) { z[q.zone].guess++; });
    seen.forEach(function (p) { z[zoneOf(F, p.x)].seen++; });
    return z;
  }
  function finite(v) { return typeof v === 'number' && isFinite(v); }

  function guess(DATA, F, o) {
    o = o || {};
    var fd = DATA && DATA[o.fieldId], idx = spotIndex(F), n = finite(o.n) && o.n >= 0 ? Math.round(o.n) : 5, ps = Array.isArray(o.players) ? o.players : [];
    var res = { them: [], us: [], zones: null, sec: o.sec || 0, profile: o.profile === 'team' ? 'team' : 'rec' };
    // nothing to guess: no research for this field, nobody a side, or the point has not started (before the horn)
    if (!fd || !n || (finite(o.sec) && o.sec < 0)) { res.zones = { them: zoneCount(F, [], []), us: zoneCount(F, [], []) }; return res; }
    o = { fieldId: o.fieldId, sec: o.sec, profile: res.profile, n: n, me: o.me, alive: o.alive, prev: o.prev, now: o.now || 0, players: ps, outs: o.outs, cues: o.cues };
    var outT = [], outU = [], seenT = [], seenU = [], blindT = 0, blindU = 0, i, p, aliveT, aliveU;
    for (i = 0; i < ps.length; i++) {
      p = ps[i]; if (!p || (p.team !== 'them' && p.team !== 'us') || (p.team === 'us' && p.me)) continue;
      if (!finite(p.x) || !finite(p.y)) { if (p.out) { if (p.team === 'them') blindT++; else blindU++; } continue; }   // a spotless out
      if (p.team === 'them') { if (p.out) outT.push(p); else seenT.push(p); }
      else { if (p.out) outU.push(p); else seenU.push(p); }
    }
    if (o.outs && finite(o.outs.them) && o.outs.them > 0) blindT += Math.round(o.outs.them);
    if (o.outs && finite(o.outs.us) && o.outs.us > 0) blindU += Math.round(o.outs.us);
    aliveT = n - outT.length - blindT; aliveU = n - outU.length - blindU;     // his team: n with him
    // a called count wins (0 too): it already counts every out, so the outs only say WHICH guesses go
    if (o.alive && finite(o.alive.them) && o.alive.them >= 0) { aliveT = Math.min(n, Math.round(o.alive.them)); blindT = 0; }
    if (o.alive && finite(o.alive.us) && o.alive.us >= 0) { aliveU = Math.min(n, Math.round(o.alive.us)); blindU = 0; }
    aliveT = Math.max(0, aliveT); aliveU = Math.max(0, aliveU);
    // the outs at a spot take the guess there: so many more are drawn first, and those go (never more than there are)
    outT = outT.slice(0, Math.max(0, n - aliveT)); outU = outU.slice(0, Math.max(0, n - aliveU));
    seenT = seenT.slice(0, aliveT); seenU = seenU.slice(0, Math.max(0, aliveU - 1));
    var oz = o.outs && o.outs.zones ? o.outs.zones : null;
    res.them = side(fd, F, idx, o, 'them', aliveT + blindT, seenT, [], outT, blindT, oz && oz.them);
    cueMove(fd, F, idx, o, res.them, seenT);
    var me = o.me && finite(o.me.x) && finite(o.me.y) ? o.me : (idx.BASE || { x: 0, y: 80 });
    res.us = aliveU > 0 ? side(fd, F, idx, o, 'us', aliveU + blindU, seenU, [me], outU, blindU, oz && oz.us) : [];   // the guess nearest him is him
    carry(res.them, o.prev, 'them', o.now); carry(res.us, o.prev, 'us', o.now);
    res.zones = { them: zoneCount(F, res.them, seenT), us: zoneCount(F, res.us, seenU) };
    return res;
  }
  // Where a guess is drawn now (feet): on its way from its last spot for SLIDE_MS, then at its spot.
  function at(q, now) {
    var k = q.movedAt > -1e14 ? Math.max(0, Math.min(1, (now - q.movedAt) / SLIDE_MS)) : 1;
    return { x: q.fx + (q.x - q.fx) * k, y: q.fy + (q.y - q.fy) * k, k: k };
  }

  // ---------- line of sight (2D) ----------
  function segSeg(ax, ay, bx, by, cx, cy, dx, dy) {           // least distance between two segments
    function o(px, py, qx, qy, rx, ry) { return (qx - px) * (ry - py) - (qy - py) * (rx - px); }
    var d1 = o(ax, ay, bx, by, cx, cy), d2 = o(ax, ay, bx, by, dx, dy), d3 = o(cx, cy, dx, dy, ax, ay), d4 = o(cx, cy, dx, dy, bx, by);
    if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
    return Math.min(ptSeg(cx, cy, ax, ay, bx, by), ptSeg(dx, dy, ax, ay, bx, by), ptSeg(ax, ay, cx, cy, dx, dy), ptSeg(bx, by, cx, cy, dx, dy));
  }
  function ptSeg(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
    return Math.hypot(ax + t * dx - px, ay + t * dy - py);
  }
  function inside(px, py, pts) {
    var i, j, c = false;
    for (i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i][1] > py) !== (pts[j][1] > py) && px < (pts[j][0] - pts[i][0]) * (py - pts[i][1]) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
    return c;
  }
  function segPiece(ax, ay, bx, by, b) {                      // least distance from a lane to a piece (0: it crosses it)
    if (b.shape === 'circle') return Math.max(0, ptSeg(b.x, b.y, ax, ay, bx, by) - b.r);
    var P = b.pts, i, d = 1e9;
    if (!P || !P.length) return 1e9;
    if (inside(ax, ay, P) || inside(bx, by, P)) return 0;
    for (i = 0; i < P.length; i++) d = Math.min(d, segSeg(ax, ay, bx, by, P[i][0], P[i][1], P[(i + 1) % P.length][0], P[(i + 1) % P.length][1]));
    return d;
  }
  // skip: the pieces (BUNKERS indexes) the shooter and the target are at: their own cover does not block the lane.
  function heightOf(b) { return b && b.ts && typeof b.ts.h === 'number' ? b.ts.h : (b && b.tall ? 5 : 4); }
  function los(F, a, b, skip) {
    var B = (F && F.BUNKERS) || [], i, d, clear = 1e9;
    for (i = 0; i < B.length; i++) {
      if (skip && skip.indexOf(i) >= 0) continue;
      if (heightOf(B[i]) < BLOCK_H) continue;                 // snakes and short bricks: a standing shot goes over (as the research)
      d = segPiece(a[0], a[1], b[0], b[1], B[i]);
      if (d < clear) clear = d;
      if (d <= 0) return { open: false, clear: 0 };
    }
    return { open: true, clear: Math.round(clear * 100) / 100 };
  }
  function bbox(b) {
    if (b.shape === 'circle') return [b.x - b.r, b.y - b.r, b.x + b.r, b.y + b.r];
    var r = [1e9, 1e9, -1e9, -1e9];
    b.pts.forEach(function (q) { r[0] = Math.min(r[0], q[0]); r[1] = Math.min(r[1], q[1]); r[2] = Math.max(r[2], q[0]); r[3] = Math.max(r[3], q[1]); });
    return r;
  }
  // Where a player peeks out of a piece: beside it on each side, level with its middle (1.5 ft out).
  function peeks(b) { var r = bbox(b), cy = (r[1] + r[3]) / 2; return [[r[0] - 1.5, cy], [r[2] + 1.5, cy]]; }
  function bestLos(F, sb, tb, skip) {
    var A = peeks(F.BUNKERS[sb]), Bp = peeks(F.BUNKERS[tb]), i, j, l, best = null;
    for (i = 0; i < A.length; i++) for (j = 0; j < Bp.length; j++) {
      l = los(F, A[i], Bp[j], skip);
      if (l.open && (!best || l.clear > best.clear)) best = { from: A[i], to: Bp[j], clear: l.clear };
    }
    return best;
  }

  // ---------- v0.7.6: line of sight from his bunker ----------
  // His own bunker (an OUR-side spot with a piece), from me.spot, or the nearest our-side spot within 6 ft of me.x, y.
  function mineOf(F, idx, me) {
    var mine = null, r;
    if (!me || !F || !F.BUNKERS) return null;
    if (typeof me.spot === 'string') mine = idx[me.spot] || null;
    else if (finite(me.x) && finite(me.y) && F.nearestSpot) { r = F.nearestSpot(me.x, me.y, 6, 'us'); mine = r ? idx[r.name] || null : null; }
    return mine && mine.side === 'us' && mine.bi != null && mine.bi >= 0 ? mine : null;
  }
  // FLOW.sees(F, me) -> the THEIR-side spots (names) a player at one of them could shoot him from: a 2D line from beside
  // their bunker to beside his, clear of every piece 3 ft or taller (as lanes()). [] when he is not at one of our bunkers.
  function sees(F, me) {
    var idx = spotIndex(F), mine = mineOf(F, idx, me), out = [], S = (F && F.SPOTS) || [], i, s;
    if (!mine) return out;
    for (i = 0; i < S.length; i++) {
      s = S[i];
      if (!s || s.side !== 'them' || s.bi == null || s.bi < 0) continue;
      if (bestLos(F, mine.bi, s.bi, [mine.bi, s.bi])) out.push(s.name);
    }
    return out;
  }
  function laneLetter(name) { var m = /^(?:their )?([SD])\d+$/.exec(name || ''); return m ? m[1] : ''; }
  function prior(fd, o, name) {
    if (!fd) return 0;
    var t = table(fd, o.profile, finite(o.n) ? o.n : 5, finite(o.sec) ? o.sec : 10);
    return t[String(name).replace(/^their /, '')] || 0;
  }
  // FLOW.narrow(DATA, F, o) -> { spot, set } or null. "Shot from snake side" (a side, no bunker): of their bunkers on that
  // lane, only those with a line to him could have shot. Picks, in order: o.keep (a side guess already standing there this
  // point, so it does not jump), the likeliest flow guess in the set, the research's likeliest bunker in the set (ties: the
  // one nearest o.near, the parser's middle bunker). null (keep the side guess as it was) when he is not at one of our
  // bunkers, or no bunker on that lane can see him on this map.
  //   o: { fieldId, me, lane 'S'|'D', keep, near, guesses: [guess], sec, profile, n }
  function narrow(DATA, F, o) {
    o = o || {};
    var fd = DATA && DATA[o.fieldId], idx = spotIndex(F), set, i, best = null, bw = -1, w, nr = o.near && idx[o.near] ? idx[o.near] : null;
    function dist(n) { return nr && idx[n] ? Math.hypot(idx[n].x - nr.x, idx[n].y - nr.y) : 0; }
    set = sees(F, o.me).filter(function (n) { return laneLetter(n) === o.lane; });
    if (!set.length) return null;
    if (o.keep && set.indexOf(o.keep) >= 0) return { spot: o.keep, set: set };
    (o.guesses || []).forEach(function (q) { if (q && set.indexOf(q.spot) >= 0 && q.w > bw) { bw = q.w; best = q.spot; } });
    if (best) return { spot: best, set: set };
    for (i = 0; i < set.length; i++) {
      w = prior(fd, o, set[i]);
      if (w > bw + 1e-9 || (Math.abs(w - bw) <= 1e-9 && dist(set[i]) < dist(best))) { bw = w; best = set[i]; }
    }
    return best ? { spot: best, set: set } : null;
  }
  // "They called my spot" / "they see me": someone of theirs is at a bunker that can see him (o.cues: [{spots}], from
  // FLOW.sees). If no called enemy and no guess is at one of those, the least likely guess moves to the likeliest of them
  // (a guess still: never a mark). A called position always wins: it is a sighting, and sightings are never moved.
  function cueMove(fd, F, idx, o, g, seen) {
    var cues = Array.isArray(o.cues) ? o.cues : [], c, i, j, set, hit, k, best, bw, w, s, q;
    for (c = 0; c < cues.length && g.length; c++) {
      set = Array.isArray(cues[c].spots) ? cues[c].spots.filter(function (n) { return !!idx[n]; }) : [];
      if (!set.length) continue;
      hit = false;
      for (i = 0; i < seen.length && !hit; i++) if (set.indexOf(seen[i].spot) >= 0 || (F.nearestSpot && finite(seen[i].x) && (s = F.nearestSpot(seen[i].x, seen[i].y, 4, 'them')) && set.indexOf(s.name) >= 0)) hit = true;
      for (i = 0; i < g.length && !hit; i++) if (set.indexOf(g[i].spot) >= 0) hit = true;
      if (hit) continue;
      best = null; bw = -1;
      for (j = 0; j < set.length; j++) { w = prior(fd, o, set[j]); if (w > bw + 1e-9 || (Math.abs(w - bw) <= 1e-9 && set[j] < best)) { bw = w; best = set[j]; } }
      k = lowest(g, null); q = g[k]; s = idx[best];
      q.spot = s.name; q.x = s.x; q.y = s.y; q.zone = zoneOf(F, s.x); q.w = Math.max(q.w, SHOW_W); q.sure = true; q.conf = 'low'; q.cue = true;
    }
  }

  function lanes(DATA, F, o) {
    o = o || {};
    var fd = DATA && DATA[o.fieldId], idx = spotIndex(F), me = o.me, max = o.max || 2, cand = [], out = [], i, s, t, r, own, mine, l, key, seenAt = {};
    if (!me || !F || !F.BUNKERS) return out;
    mine = typeof me.spot === 'string' ? idx[me.spot] : null;
    if (!mine && typeof me.spot !== 'string' && finite(me.x) && finite(me.y) && F.nearestSpot) { r = F.nearestSpot(me.x, me.y, 6, 'us'); mine = r ? idx[r.name] : null; }
    if (!mine || mine.side !== 'us' || mine.bi == null || mine.bi < 0) return out;     // at the base or in the open: no hint
    (o.sightings || []).forEach(function (p) {
      var sp = typeof p.spot === 'string' && idx[p.spot] ? idx[p.spot] : (F.nearestSpot ? F.nearestSpot(p.x, p.y, 20, 'them') : null);
      if (sp && sp.side === 'them' && sp.bi >= 0 && !seenAt[sp.name]) { seenAt[sp.name] = 1; cand.push({ spot: sp, w: 2, seen: true }); }
    });
    (o.guesses || []).forEach(function (q) { var sp = idx[q.spot]; if (sp && sp.bi >= 0 && q.sure && !seenAt[sp.name]) cand.push({ spot: sp, w: q.w, seen: false }); });
    own = (fd && fd.lanes && fd.lanes[mine.name]) || [];
    for (i = 0; i < cand.length; i++) {
      s = cand[i].spot; r = null;
      for (key = 0; key < own.length; key++) if (own[key].target === s.name) { r = own[key]; break; }
      t = null;
      if (r) {                                                // the research lane, checked on this map
        l = los(F, r.from, r.to, [mine.bi, s.bi]);
        if (l.open) t = { from: r.from, to: r.to, clear: l.clear, src: 'research', value: r.value };
      }
      if (!t) { l = bestLos(F, mine.bi, s.bi, [mine.bi, s.bi]); if (l) t = { from: l.from, to: l.to, clear: l.clear, src: 'los', value: 0 }; }
      if (!t) continue;                                       // no lane from here: no hint for that one
      t.target = s.name; t.tight = t.clear < TIGHT_FT; t.seen = cand[i].seen; t.w = cand[i].w;
      t.score = (t.seen ? 10 : 0) + t.w * (t.tight ? 0.6 : 1) + 0.3 * (t.value || 0);
      out.push(t);
    }
    out.sort(function (a, b) { return b.score - a.score || (a.target < b.target ? -1 : 1); });
    if (out.length > 1 && out[1].score < out[0].score * 0.6) out.length = 1;   // a second line only when nearly as good
    out.length = Math.min(out.length, max);
    return out;
  }

  var FLOW = { guess: guess, at: at, lanes: lanes, los: los, zoneOf: zoneOf, table: table, allocate: allocate, sees: sees, narrow: narrow,
    SHOW_W: SHOW_W, TIGHT_FT: TIGHT_FT, SLIDE_MS: SLIDE_MS, VERSION: '0.2.0' };
  if (typeof module !== 'undefined' && module.exports) module.exports = FLOW;
  if (typeof window !== 'undefined') window.FLOW = FLOW;
})(this);
