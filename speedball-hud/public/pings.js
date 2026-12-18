/* Jarvis camera pings, HUD side (v1).
   Turns what the phone camera app saw ("a person 12 degrees right, about 40 ft out, facing me")
   into a dot on the lens map, using the HUD's own heading and the player's bunker.

   Pure logic: no DOM, no canvas, no network. The glasses page, a phone page and Node tests can all use it.
   Field frame (same as field.js v0.4c): feet, origin at field center, x+ = dorito side,
   y+ = toward OUR base, y- = toward THEIR base. Heading 0 = facing their base, +90 = facing the dorito side.

   Team rules (agreed with Blaze, Dec 17), checked in this order:
     1. Behind him (toward our base) = teammate, whichever way they face.
     2. In front of him: back turned = teammate; facing him = enemy.
     3. Armband color, if set and seen, decides when facing is unknown.
     4. Field half breaks what is left (their half = enemy, ours = teammate), marked as a guess.
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PINGS = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var K = {
    NEW_MS: 1500,         // flashing: just seen
    FRESH_MS: 4000,       // solid dot
    LAST_SEEN_MS: 30000,  // after that, a dimming "last seen" ring until 30 s, then gone
    MERGE_FT: 10,         // a new sighting this close to a known one (same team) refreshes it
    MAX_PER_TEAM: 6,
    BEHIND_FT: 5,         // this far behind him counts as "behind" (rule 1)
    RAY_TOL_FT: 8,        // a bunker this close to the sight line can be where the person is
    RANGE_LO: 0.55, RANGE_HI: 1.6,  // range from box height is rough: accept bunkers in this band
    MIN_RANGE_FT: 5, MAX_RANGE_FT: 200,
    FACING_MIN_CONF: 0.5,
    HUE_TOL_DEG: 30,
    HEADING_KEEP_MS: 4000
  };

  function finite(v) { return typeof v === 'number' && isFinite(v); }
  function wrap(a) { return ((a + 180) % 360 + 360) % 360 - 180; }
  function hueDist(a, b) { var d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Unit vector for a heading on the field.
  function dirOf(h) { var r = h * Math.PI / 180; return { x: Math.sin(r), y: -Math.cos(r) }; }

  // Heading history so a frame taken 300 ms ago uses the heading from 300 ms ago, not now.
  function makeHeadingLog() {
    var buf = [];
    return {
      add: function (t, h) { if (!finite(t) || !finite(h)) return; buf.push([t, h]); while (buf.length && t - buf[0][0] > K.HEADING_KEEP_MS) buf.shift(); },
      at: function (t) {
        if (!buf.length) return null;
        if (!finite(t) || t >= buf[buf.length - 1][0]) return buf[buf.length - 1][1];
        if (t <= buf[0][0]) return buf[0][1];
        for (var i = buf.length - 1; i > 0; i--) {
          var a = buf[i - 1], b = buf[i];
          if (t >= a[0] && t <= b[0]) { var f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]); return wrap(a[1] + wrap(b[1] - a[1]) * f); }
        }
        return buf[buf.length - 1][1];
      },
      size: function () { return buf.length; }
    };
  }

  // Where along the sight line is the person? Prefer a bunker on the line within the rough range band.
  // spots: [{name,x,y}] (F.SPOTS in v0.4c). Returns {x,y,spot,snapped}.
  function place(me, heading, ob, spots) {
    var d = dirOf(wrap(heading + ob.bearing));
    var r = clamp(finite(ob.rangeFt) ? ob.rangeFt : 40, K.MIN_RANGE_FT, K.MAX_RANGE_FT);
    var best = null, bs = Infinity;
    (spots || []).forEach(function (s) {
      if (!s || !finite(s.x) || !finite(s.y) || /BASE/.test(String(s.name || '')) && s.side === 'us') return;
      var vx = s.x - me.x, vy = s.y - me.y;
      var along = vx * d.x + vy * d.y;               // distance out along the sight line
      if (along < r * K.RANGE_LO || along > r * K.RANGE_HI) return;
      var off = Math.abs(vx * d.y - vy * d.x);        // distance off the line
      if (off > K.RAY_TOL_FT) return;
      var score = off * 2 + Math.abs(along - r) * 0.25; // being on the line matters more than the range guess
      if (score < bs) { bs = score; best = s; }
    });
    if (best) return { x: best.x, y: best.y, spot: String(best.name || ''), snapped: true };
    return { x: me.x + d.x * r, y: me.y + d.y * r, spot: '', snapped: false };
  }

  // opts: { teamHue, enemyHue } in degrees, both optional.
  function classify(ob, at, me, heading, opts) {
    opts = opts || {};
    // 1. behind him, toward our base
    if (at.y - me.y > K.BEHIND_FT) return { team: 'us', why: 'behind', guess: false };
    // 2. facing
    var fc = finite(ob.facingConf) ? ob.facingConf : 0;
    if (ob.facing === 'away' && fc >= K.FACING_MIN_CONF) return { team: 'us', why: 'back-turned', guess: false };
    if (ob.facing === 'toward' && fc >= K.FACING_MIN_CONF) return { team: 'them', why: 'facing-you', guess: false };
    // 3. armband color
    if (finite(ob.armHue)) {
      var dt = finite(opts.teamHue) ? hueDist(ob.armHue, opts.teamHue) : 999;
      var de = finite(opts.enemyHue) ? hueDist(ob.armHue, opts.enemyHue) : 999;
      if (dt <= K.HUE_TOL_DEG && dt < de) return { team: 'us', why: 'armband', guess: false };
      if (de <= K.HUE_TOL_DEG && de < dt) return { team: 'them', why: 'armband', guess: false };
    }
    // 4. field half, as a guess
    if (at.y < 0) return { team: 'them', why: 'their-half', guess: true };
    return { team: 'us', why: 'our-half', guess: true };
  }

  // A store of pings for the lens. opts: { spots: function () { return F.SPOTS }, teamHue, enemyHue }
  function make(opts) {
    opts = opts || {};
    var list = [], nextId = 1, frames = 0, lastFrameAt = 0;
    function spots() { return typeof opts.spots === 'function' ? opts.spots() : (opts.spots || []); }

    // msg: the phone's frame message (see PING-FORMAT.md), timestamps already on this device's clock.
    // headingAt: function (t) -> degrees or null. me: {x,y} or null. Returns how many were placed.
    function ingest(msg, headingAt, me, t) {
      if (!msg || !msg.frame || !Array.isArray(msg.obs)) return 0;
      var cap = finite(msg.frame.capturedAt) ? msg.frame.capturedAt : t;
      frames++; lastFrameAt = t;
      if (!me || !finite(me.x) || !finite(me.y)) return 0;      // no bunker for him yet: nothing to measure from
      var h = headingAt ? headingAt(cap) : null;
      if (!finite(h)) return 0;                                  // no compass: a bearing means nothing
      var n = 0;
      msg.obs.slice(0, 12).forEach(function (ob) {
        if (!ob || !finite(ob.bearing) || Math.abs(ob.bearing) > 90) return;
        if (finite(ob.conf) && ob.conf < 0.3) return;
        var at = place(me, h, ob, spots());
        var c = classify(ob, at, me, h, opts);
        var hit = null, hd = Infinity;
        list.forEach(function (p) {
          if (p.team !== c.team) return;
          var d = p.spot && at.spot ? (p.spot === at.spot ? 0 : Infinity) : Math.hypot(p.x - at.x, p.y - at.y);
          if (d > K.MERGE_FT) d = Infinity;
          if (d < hd) { hd = d; hit = p; }
        });
        if (hit) {
          hit.x = at.x; hit.y = at.y; hit.spot = at.spot; hit.snapped = at.snapped;
          // a firm call is never downgraded by a later guess
          if (!c.guess || hit.guess) { hit.why = c.why; hit.guess = c.guess; }
          hit.seenAt = cap; hit.firstAt = hit.firstAt || cap; hit.seen++;
        } else {
          list.push({ id: 'c' + (nextId++), team: c.team, why: c.why, guess: c.guess, x: at.x, y: at.y, spot: at.spot,
            snapped: at.snapped, seenAt: cap, firstAt: cap, seen: 1 });
        }
        n++;
      });
      prune(t);
      return n;
    }

    function prune(t) {
      list = list.filter(function (p) { return t - p.seenAt < K.LAST_SEEN_MS; });
      ['us', 'them'].forEach(function (team) {
        var mine = list.filter(function (p) { return p.team === team; }).sort(function (a, b) { return b.seenAt - a.seenAt; });
        mine.slice(K.MAX_PER_TEAM).forEach(function (p) { list.splice(list.indexOf(p), 1); });
      });
    }

    // What the lens should draw now. state: 'new' (flash), 'fresh' (solid), 'last' (ring, alpha fades 1 -> 0.25).
    function view(t) {
      prune(t);
      return list.map(function (p) {
        var age = t - p.seenAt, state = age < K.NEW_MS && p.seen === 1 ? 'new' : (age < K.FRESH_MS ? 'fresh' : 'last');
        var alpha = state === 'last' ? clamp(1 - (age - K.FRESH_MS) / (K.LAST_SEEN_MS - K.FRESH_MS) * 0.75, 0.25, 1) : 1;
        return { id: p.id, team: p.team, x: p.x, y: p.y, spot: p.spot, snapped: p.snapped, guess: p.guess, why: p.why,
          state: state, alpha: Math.round(alpha * 100) / 100, age: age };
      });
    }

    // Voice "out" or a new point: clear everything, or one id.
    function clear(id) { list = id ? list.filter(function (p) { return p.id !== id; }) : []; }
    function stats() { return { frames: frames, lastFrameAt: lastFrameAt, pings: list.length }; }

    return { ingest: ingest, view: view, clear: clear, stats: stats };
  }

  // Glance trigger: watches the HUD's heading and says when the head has turned and then held still,
  // which is when a snapshot is worth taking (the camera is only switched on for that moment).
  // Feed it every heading sample: add(t, heading) returns null, or a glance {kind,at,heading,turned}.
  // The glasses page then POSTs it to <server>/glance?room= (see PING-FORMAT.md) and the phone snaps.
  var G = {
    TURN_DPS: 60,      // faster than this = the head is turning
    SETTLE_DPS: 20,    // slower than this, for SETTLE_MS, after a turn = settled
    SETTLE_MS: 150,
    MIN_TURN_DEG: 20,  // smaller turns are not glances
    COOLDOWN_MS: 700,  // at most one glance per 0.7 s
    MAX_GAP_MS: 500    // a gap in samples longer than this resets the rate
  };
  function makeGlanceDetector(opts) {
    opts = opts || {};
    var c = {};
    Object.keys(G).forEach(function (k) { c[k] = finite(opts[k]) ? opts[k] : G[k]; });
    var idleMs = finite(opts.idleMs) && opts.idleMs > 0 ? opts.idleMs : 0;   // 0 = off: also snap when still this long
    var prevT = null, prevH = null, turning = false, turnFrom = null, settledAt = null, lastFire = -Infinity, lastSnap = null;
    function fire(kind, t, h, turned) {
      lastFire = t; lastSnap = t;
      return { v: 1, kind: kind, at: t, heading: Math.round(h * 10) / 10, turned: Math.round(turned) };
    }
    return {
      add: function (t, h) {
        if (!finite(t) || !finite(h)) return null;
        if (lastSnap == null) lastSnap = t;   // idle timer starts at the first sample
        var out = null;
        if (prevT != null && t > prevT && t - prevT <= c.MAX_GAP_MS) {
          var rate = Math.abs(wrap(h - prevH)) / (t - prevT) * 1000;
          if (rate >= c.TURN_DPS) {
            if (!turning) { turning = true; turnFrom = prevH; }
            settledAt = null;
          } else if (turning && rate <= c.SETTLE_DPS) {
            if (settledAt == null) settledAt = t;
            if (t - settledAt >= c.SETTLE_MS) {
              var turned = Math.abs(wrap(h - turnFrom));
              turning = false; turnFrom = null; settledAt = null;
              if (turned >= c.MIN_TURN_DEG && t - lastFire >= c.COOLDOWN_MS) out = fire('turn', t, h, turned);
            }
          } else if (turning) settledAt = null;
        } else if (prevT != null && t - prevT > c.MAX_GAP_MS) { turning = false; turnFrom = null; settledAt = null; }
        prevT = t; prevH = h;
        if (!out && idleMs && !turning && t - lastSnap >= idleMs) out = fire('idle', t, h, 0);
        return out;
      }
    };
  }

  return { K: K, G: G, make: make, place: place, classify: classify, makeHeadingLog: makeHeadingLog,
    makeGlanceDetector: makeGlanceDetector, dirOf: dirOf, wrap: wrap };
});
