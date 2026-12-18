/* Speedball field model shared by the HUD (glasses), the Spotter and the Layout editor.
   Units: feet. Origin: field center. x+ = dorito side, x- = snake side,
   y+ = toward OUR base, y- = toward THEIR base. Our half is mirrored to theirs.
   A piece is normally stored once, on our half (y >= 0), and drawn on both halves. Two kinds of piece are not mirrored:
   mid: true  = one bunker on the 50, shared: it gives a spot on each side of it.
   solo: true = one bunker that stands where it is and has no twin (a real field is never a perfect mirror). Its y may be
                negative: then it stands on THEIR half, is named 'their ...' and gives their side one spot. */
(function () {
  'use strict';

  // Piece catalog. tall = blocks a lane for anyone; low = only covers someone tucked right behind it.
  var TYPES = {
    snake:   { name: 'Snake beam',    shape: 'rect',   w: 10, h: 2.2, tall: false },
    dorito:  { name: 'Small dorito',  shape: 'tri',    w: 6,  d: 5,   tall: true },
    mdorito: { name: 'Medium dorito', shape: 'tri',    w: 8,  d: 7,   tall: true },
    cake:    { name: 'Cake',          shape: 'circle', r: 2.2,        tall: false },
    can:     { name: 'Can',           shape: 'circle', r: 2,          tall: true, fill: 0.45 },
    tree:    { name: 'Tree',          shape: 'circle', r: 1.65,       tall: true, fill: 0.6 },
    temple:  { name: 'Temple',        shape: 'rect',   w: 5,  h: 5,   tall: true },
    brick:   { name: 'Brick',         shape: 'rect',   w: 6,  h: 2.5, tall: false },
    gbrick:  { name: 'Giant brick',   shape: 'rect',   w: 10, h: 3.5, tall: true },
    maya:    { name: 'Maya',          shape: 'trap',   w: 8,  d: 5,   tall: true },
    node:    { name: 'Knuckle',       shape: 'round',  w: 7,  h: 4.5, tall: false }
  };
  // v0.6: a piece may carry its own measured size, overriding its type's: shape (one of SHAPES), w and h (a rect's
  // length and width; a snake's length and thickness), w and d (a triangle's or trapezoid's width and depth), r (a
  // circle's radius), ht (height above the turf). A piece with a height is tall (blocks a lane) from TALL_FT up.
  var SHAPES = { rect: 1, tri: 1, trap: 1, circle: 1, round: 1 }, TALL_FT = 4.5;

  var TEMPLATE = {
    name: 'Template · NXL-size field', width: 120, length: 150,
    pieces: [
      { type: 'snake', x: -48, y: 25, rot: 90 }, { type: 'snake', x: -48, y: 15, rot: 90 }, { type: 'snake', x: -48, y: 5, rot: 90 },
      { type: 'gbrick', x: 0, y: 0, rot: 0, mid: true, label: 'CENTER' },
      { type: 'mdorito', x: 48, y: 0, rot: 0, mid: true },
      { type: 'dorito', x: 40, y: 50, rot: 0 }, { type: 'dorito', x: 46, y: 30, rot: 0 }, { type: 'dorito', x: 42, y: 14, rot: 0 },
      { type: 'can', x: 52, y: 62, label: 'DC' }, { type: 'can', x: 0, y: 58, label: 'HOME' },
      { type: 'temple', x: -36, y: 52, rot: 0, label: 'SC' }, { type: 'temple', x: 16, y: 40, rot: 0, label: 'MT' },
      { type: 'cake', x: -18, y: 34 }, { type: 'brick', x: -8, y: 18, rot: 0 }, { type: 'tree', x: 24, y: 9 },
      { type: 'maya', x: -28, y: 12, rot: 0 }
    ]
  };

  var F = { TYPES: TYPES, SHAPES: SHAPES, TEMPLATE: TEMPLATE, WIDTH: 120, LENGTH: 150, BASE: { w: 6.6, d: 3.9 },
    BUNKERS: [], SPOTS: [], NAME: '', layout: null };

  function num(v, lo, hi, dflt) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt; }

  // Clean up any layout (from a file, the editor or the server) before use.
  function validate(L) {
    L = L && typeof L === 'object' ? L : {};
    var W = num(L.width, 40, 300, 120), Ln = num(L.length, 60, 400, 150), out = [];
    (Array.isArray(L.pieces) ? L.pieces : []).slice(0, 80).forEach(function (p) {
      if (!p || !Object.prototype.hasOwnProperty.call(TYPES, p.type)) return;     // "__proto__", "constructor" … are not bunker types
      var q = { type: p.type, x: Math.round(num(p.x, -W / 2, W / 2, 0) * 10) / 10,
        y: Math.round(num(p.y, -Ln / 2, Ln / 2, 0) * 10) / 10, rot: Math.round(num(p.rot, -360, 360, 0)) };
      if (typeof p.shape === 'string' && Object.prototype.hasOwnProperty.call(SHAPES, p.shape)) q.shape = p.shape;
      ['w', 'h', 'd'].forEach(function (k) { if (p[k] != null && isFinite(Number(p[k]))) q[k] = Math.round(num(p[k], 0.5, 60, 1) * 10) / 10; });
      if (p.r != null && isFinite(Number(p.r))) q.r = Math.round(num(p.r, 0.3, 10, 1) * 100) / 100;
      if (p.ht != null && isFinite(Number(p.ht))) q.ht = Math.round(num(p.ht, 0.5, 15, 4) * 10) / 10;
      if (p.mid) q.mid = true; else if (p.solo) q.solo = true; else q.y = Math.max(0, q.y);
      if (p.label) q.label = String(p.label).toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 10);
      out.push(q);
    });
    return { name: String(L.name || 'Field layout').slice(0, 48), width: W, length: Ln, pieces: out };
  }

  // Footprint of a piece as a polygon (or circle) in field coordinates.
  // A piece's own size where it has one (v0.6 measured layouts), else its type's.
  function dims(p) {
    var t = TYPES[p.type], sh = p.shape || t.shape;
    return { shape: sh, w: p.w || t.w || (t.r || 2) * 2, h: p.h || t.h || p.d || t.d || (t.r || 2) * 2, d: p.d || t.d || p.h || t.h || 4,
      r: p.r || t.r || Math.max(p.w || 0, p.h || 0, 4) / 2 };
  }
  function footprint(p, mirror) {
    var t = dims(p), my = mirror ? -1 : 1, cx = p.x, cy = p.y * my;
    if (t.shape === 'circle') return { shape: 'circle', x: cx, y: cy, r: t.r };
    var pts;
    if (t.shape === 'rect' || t.shape === 'round') pts = [[-t.w / 2, -t.h / 2], [t.w / 2, -t.h / 2], [t.w / 2, t.h / 2], [-t.w / 2, t.h / 2]];
    else if (t.shape === 'tri') pts = [[-t.d / 2, 0], [t.d / 2, -t.w / 2], [t.d / 2, t.w / 2]];
    else { var ins = Math.min(1.5, t.w / 4); pts = [[-t.w / 2, -t.d / 2], [t.w / 2, -t.d / 2], [t.w / 2 - ins, t.d / 2], [-t.w / 2 + ins, t.d / 2]]; }   // a thin trapezoid never turns inside out
    var a = (p.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return { shape: 'poly', pts: pts.map(function (q) {
      var x = q[0] * c - q[1] * s, y = q[0] * s + q[1] * c;
      return [Math.round((cx + x) * 100) / 100, Math.round((cy + y * my) * 100) / 100];
    }) };
  }
  function bbox(fp) {
    if (fp.shape === 'circle') return [fp.x - fp.r, fp.y - fp.r, fp.x + fp.r, fp.y + fp.r];
    var b = [1e9, 1e9, -1e9, -1e9];
    fp.pts.forEach(function (q) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); });
    return b;
  }

  // Callout names for one half: S1, S2… up the snake; D1, D2… up the dorito side; labels or type names otherwise.
  // Each half is named from the bunkers that stand on it: every mirrored and mid piece, plus that half's own solo pieces.
  // Without solo pieces both halves get the same names, exactly as before.
  function nameAll(pieces, W, theirHalf) {
    var names = new Array(pieces.length);
    var snakes = [], dors = [];
    function away(p) { return !!p.solo && (p.y < 0) !== !!theirHalf; }   // a solo piece standing on the other half
    function up(i) { var p = pieces[i]; return p.solo && p.y < 0 ? -p.y : p.y; }   // feet up the field from the 50
    pieces.forEach(function (p, i) {
      if (away(p)) return;
      if (p.label) { names[i] = p.label; return; }
      if (p.type === 'snake' && p.x < -W / 6) snakes.push(i);
      else if ((p.type === 'dorito' || p.type === 'mdorito') && p.x > W / 6) {
        if (p.mid) names[i] = 'D50'; else dors.push(i);
      }
    });
    snakes.sort(function (a, b) { return up(b) - up(a); });
    snakes.forEach(function (i, k) { names[i] = (k === snakes.length - 1 && up(i) <= 10 && snakes.length > 1) || pieces[i].mid ? 'S50' : 'S' + (k + 1); });
    dors.sort(function (a, b) { return up(b) - up(a); });
    dors.forEach(function (i, k) { names[i] = k === dors.length - 1 && dors.length > 1 && up(i) <= 10 ? 'D50' : 'D' + (k + 1); });
    var counts = {};
    pieces.forEach(function (p, i) { if (!names[i] && !away(p)) { var n = TYPES[p.type].name.toUpperCase().replace('GIANT ', 'BIG ').replace('SMALL ', '').replace('MEDIUM ', ''); names[i] = n; counts[n] = (counts[n] || 0) + 1; } });
    var seen = {};
    pieces.forEach(function (p, i) { var n = names[i]; if (counts[n] > 1) { seen[n] = (seen[n] || 0) + 1; names[i] = n + ' ' + seen[n]; } });
    // Every callout name is used once (the picker, state.me.spot and spoken callouts all go by name): a second "HOME",
    // a label equal to an automatic name, a second piece on the 50 or a label "BASE" gets a number.
    var used = Object.create(null); used.BASE = 1;
    pieces.forEach(function (p, i) {
      var n = names[i], k = 2;
      if (n === undefined) return;                            // a solo piece on the other half is named with that half
      if (used[n]) { while (used[n + ' ' + k]) k++; n = names[i] = n + ' ' + k; }
      used[n] = 1;
    });
    return names;
  }

  function load(layout) {
    var L = validate(layout || TEMPLATE);
    F.layout = L; F.NAME = L.name; F.WIDTH = L.width; F.LENGTH = L.length;
    var names = nameAll(L.pieces, L.width), theirNames = nameAll(L.pieces, L.width, true), B = [], S = [];
    function spotFor(fp, p, mirror) {
      var b = bbox(fp), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, sgn = mirror ? -1 : 1;
      if (p.type === 'snake') {
        var toward = cx < 0 ? -1 : 1;
        return [Math.round((toward < 0 ? b[0] - 2.3 : b[2] + 2.3) * 10) / 10, cy];
      }
      return [cx, Math.round((sgn > 0 ? b[3] + 2.5 : b[1] - 2.5) * 10) / 10];
    }
    L.pieces.forEach(function (p, i) {
      var t = TYPES[p.type], theirSolo = !!p.solo && p.y < 0;   // a solo piece is one bunker, on the half it stands on
      [false, true].forEach(function (mirror) {
        if (mirror && (p.mid || p.solo)) return;
        var fp = footprint(p, mirror), them = mirror || theirSolo;
        fp.type = p.type; fp.tall = p.ht != null ? p.ht >= TALL_FT : t.tall; fp.fill = t.fill || 0.16; fp.side = p.mid ? 'mid' : (them ? 'them' : 'us');
        var dm = dims(p); fp.geo = { shape: dm.shape, w: dm.w, h: dm.h, d: dm.d, r: dm.r, rot: p.rot || 0, x: p.x, y: mirror ? -p.y : p.y, ht: p.ht != null ? p.ht : (t.tall ? 5 : 3), mirror: mirror };
        fp.name = them ? 'their ' + theirNames[i] : names[i]; fp.index = i;
        B.push(fp);
      });
      if (!theirSolo) {
        var a = spotFor(footprint(p, false), p, false);
        S.push({ name: names[i], x: a[0], y: a[1], side: 'us' });
      }
      if (!p.solo || theirSolo) {
        var m = (p.mid || p.solo) ? spotFor(footprint(p, false), p, true) : spotFor(footprint(p, true), p, true);
        S.push({ name: 'their ' + theirNames[i], x: m[0], y: m[1], side: 'them' });
      }
    });
    S.push({ name: 'BASE', x: 0, y: L.length / 2 - 3, side: 'us' });
    S.push({ name: 'their BASE', x: 0, y: -L.length / 2 + 3, side: 'them' });
    F.BUNKERS = B; F.SPOTS = S;
    return L;
  }

  function nearestSpot(x, y, maxDist, side) {
    var best = null, bd = Infinity;
    F.SPOTS.forEach(function (s) {
      if (side && s.side !== side) return;
      var d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) { bd = d; best = s; }
    });
    if (maxDist != null && bd > maxDist) return null;
    return best ? { name: best.name, x: best.x, y: best.y, side: best.side, d: bd } : null;
  }
  function sideOf(x) { return x < -F.WIDTH / 6 ? 'SNAKE' : (x > F.WIDTH / 6 ? 'DORITO' : 'MID'); }

  // ---------- drawing (context already transformed into feet) ----------
  function path(ctx, b) {
    ctx.beginPath();
    if (b.shape === 'circle') { ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); return; }
    b.pts.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
    ctx.closePath();
  }
  // opt: lineColor, bunkerColor, fillRGB 'r,g,b', dotColor + dotSize (feet), teamColor, enemyColor, highlight(index)
  function drawField(ctx, lw, opt) {
    opt = opt || {};
    var W = F.WIDTH, L = F.LENGTH;
    ctx.lineJoin = 'round';
    if (opt.dotColor) {
      var ds = opt.dotSize || lw; ctx.fillStyle = opt.dotColor;
      for (var gx = -Math.floor(W / 20) * 10; gx <= W / 2; gx += 10)
        for (var gy = -Math.floor(L / 20) * 10; gy <= L / 2; gy += 10) ctx.fillRect(gx - ds / 2, gy - ds / 2, ds, ds);
    }
    ctx.lineWidth = lw; ctx.strokeStyle = opt.lineColor || '#4A5A60';
    ctx.strokeRect(-W / 2, -L / 2, W, L);
    ctx.setLineDash([3, 2.5]); ctx.beginPath(); ctx.moveTo(-W / 2, 0); ctx.lineTo(W / 2, 0); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineWidth = lw * 1.2;
    ctx.strokeStyle = opt.teamColor || '#3EC9FF'; ctx.strokeRect(-F.BASE.w / 2, L / 2 - F.BASE.d / 2, F.BASE.w, F.BASE.d);
    ctx.strokeStyle = opt.enemyColor || '#FF5236'; ctx.strokeRect(-F.BASE.w / 2, -L / 2 - F.BASE.d / 2, F.BASE.w, F.BASE.d);
    ctx.lineWidth = lw;
    var rgb = opt.fillRGB || '143,166,174';
    F.BUNKERS.forEach(function (b) {
      path(ctx, b);
      ctx.fillStyle = 'rgba(' + rgb + ',' + b.fill + ')'; ctx.fill();
      ctx.strokeStyle = opt.highlight === b.index ? (opt.highlightColor || '#FFFFFF') : (opt.bunkerColor || '#A3B8BF');
      ctx.stroke();
    });
  }

  // ---------- line of sight (2D estimate) ----------
  function segCircle(ax, ay, bx, by, cx, cy, r) {
    var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    var t = L2 ? ((cx - ax) * dx + (cy - ay) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    var px = ax + t * dx - cx, py = ay + t * dy - cy;
    return px * px + py * py < r * r;
  }
  // Does the lane a-b run through the inside of a bunker footprint? Every footprint (rectangle, triangle, trapezoid) is
  // convex, so the lane is clipped against each wall in turn; what is left is the stretch inside. Touching a corner or
  // sliding along a wall does not count; a lane through two opposite corners does.
  function segPoly(ax, ay, bx, by, pts) {
    var n = pts.length, i, p, q, area = 0, dx = bx - ax, dy = by - ay, t0 = 0, t1 = 1;
    for (i = 0; i < n; i++) { p = pts[i]; q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
    var w = area < 0 ? -1 : 1;   // which way round the corners are listed (the mirrored half is listed the other way)
    for (i = 0; i < n; i++) {
      p = pts[i]; q = pts[(i + 1) % n];
      var ex = q[0] - p[0], ey = q[1] - p[1];
      var side = w * (ex * (ay - p[1]) - ey * (ax - p[0])), slope = w * (ex * dy - ey * dx);   // > 0 = on the inside of this wall
      if (Math.abs(slope) < 1e-9) { if (side < 1e-9) return false; continue; }             // parallel to the wall: outside it, or on it
      var t = -side / slope;
      if (slope > 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
      if (t1 - t0 < 1e-9) return false;
    }
    return true;
  }
  function distTo(x, y, b) {
    if (b.shape === 'circle') return Math.max(0, Math.hypot(x - b.x, y - b.y) - b.r);
    var bb = bbox(b);
    return Math.hypot(Math.max(bb[0] - x, 0, x - bb[2]), Math.max(bb[1] - y, 0, y - bb[3]));
  }
  // Open lane from shooter (sx,sy) to target (tx,ty)? The shooter can lean ~3.5 ft out of their own cover.
  function laneOpen(sx, sy, tx, ty) {
    var len = Math.hypot(tx - sx, ty - sy);
    if (len < 4) return true;
    var k = 3.5 / len, ax = sx + (tx - sx) * k, ay = sy + (ty - sy) * k;
    for (var i = 0; i < F.BUNKERS.length; i++) {
      var b = F.BUNKERS[i];
      if (!b.tall && distTo(tx, ty, b) > 5) continue;
      if (b.shape === 'circle' ? segCircle(ax, ay, tx, ty, b.x, b.y, b.r) : segPoly(ax, ay, tx, ty, b.pts)) return false;
    }
    return true;
  }

  // Words for text-to-speech: "their S2" -> "their snake two"
  var NUM = { '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine',
              '10': 'ten', '11': 'eleven', '12': 'twelve', '50': 'fifty' };
  function speakName(name) {
    var their = /^their /.test(name), n = name.replace(/^their /, '');
    var words = n
      .replace(/^S(\d+)$/, function (_, d) { return 'snake ' + (NUM[d] || d); })
      .replace(/^D(\d+)$/, function (_, d) { return 'dorito ' + (NUM[d] || d); })
      .replace(/^SC$/, 'snake corner').replace(/^DC$/, 'dorito corner').replace(/^MT$/, 'M T')
      .replace(/ D$/, ' dorito').replace(/ S$/, ' snake')                        // CENTER D -> center dorito, BEAM S -> beam snake
      .replace(/\b(\d+)\b/g, function (_, d) { return NUM[d] || d; })            // KNUCKLE 2 -> knuckle two, 50 CAN -> fifty can
      .toLowerCase();
    return (their ? 'their ' : '') + words;
  }

  F.validate = validate; F.load = load; F.footprint = footprint; F.nearestSpot = nearestSpot; F.sideOf = sideOf;
  F.path = path; F.drawField = drawField; F.laneOpen = laneOpen; F.speakName = speakName;
  load(TEMPLATE);
  window.FIELD = F;
})();
