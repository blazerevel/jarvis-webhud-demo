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
    maya:    { name: 'Maya',          shape: 'trap',   w: 8,  d: 5,   tall: true }
  };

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

  var F = { TYPES: TYPES, TEMPLATE: TEMPLATE, WIDTH: 120, LENGTH: 150, BASE: { w: 6.6, d: 3.9 },
    BUNKERS: [], SPOTS: [], NAME: '', layout: null };

  function num(v, lo, hi, dflt) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt; }

  // Clean up any layout (from a file, the editor or the server) before use.
  function validate(L) {
    L = L && typeof L === 'object' ? L : {};
    if (L.format === 'truesize') return validateTS(L);
    var W = num(L.width, 40, 300, 120), Ln = num(L.length, 60, 400, 150), out = [];
    (Array.isArray(L.pieces) ? L.pieces : []).slice(0, 80).forEach(function (p) {
      if (!p || !Object.prototype.hasOwnProperty.call(TYPES, p.type)) return;     // "__proto__", "constructor" … are not bunker types
      var q = { type: p.type, x: Math.round(num(p.x, -W / 2, W / 2, 0) * 10) / 10,
        y: Math.round(num(p.y, -Ln / 2, Ln / 2, 0) * 10) / 10, rot: Math.round(num(p.rot, -360, 360, 0)) };
      if (p.mid) q.mid = true; else if (p.solo) q.solo = true; else q.y = Math.max(0, q.y);
      if (p.label) q.label = String(p.label).toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 10);
      out.push(q);
    });
    return { name: String(L.name || 'Field layout').slice(0, 48), width: W, length: Ln, pieces: out };
  }


  // ---------- true-size layouts (v0.6) ----------
  // A true-size layout lists every piece where it stands, on both halves (nothing is mirrored for it), with its real
  // size in feet: kind (dorito, pyr, tower, box, node, cyl, tube), app (what it looks like: dorito, mdorito, temple, maya,
  // brick, gbrick, can, cake, snake), x and y (feet, field centre, y+ toward OUR base), rot (degrees), L and W (feet),
  // diam (cyl and tube), h (height, feet) and, for a tube, its two ends p1 and p2. It comes from the measured lens map
  // (v4-true-size/export/layout_final.json).
  var KINDS = { dorito: 1, pyr: 1, tower: 1, box: 1, node: 1, cyl: 1, tube: 1 };
  var APPS = /^(dorito|mdorito|temple|maya|brick|gbrick|can|cake|snake|tree)$/;
  function validateTS(L) {
    var W = num(L.width, 40, 300, 120), Ln = num(L.length, 60, 400, 150), out = [];
    function r1(v) { return Math.round(v * 100) / 100; }
    function end(e) { return Array.isArray(e) && e.length === 2 ? [r1(num(e[0], -W / 2, W / 2, 0)), r1(num(e[1], -Ln / 2, Ln / 2, 0))] : null; }
    (Array.isArray(L.pieces) ? L.pieces : []).slice(0, 160).forEach(function (p, i) {
      if (!p || typeof p !== 'object' || !Object.prototype.hasOwnProperty.call(KINDS, p.kind)) return;
      var q = { id: String(p.id || 'p' + i).replace(/[^\w-]/g, '').slice(0, 24) || 'p' + i, kind: p.kind,
        app: APPS.test(String(p.app)) ? String(p.app) : '',
        x: r1(num(p.x, -W / 2, W / 2, 0)), y: r1(num(p.y, -Ln / 2, Ln / 2, 0)), rot: r1(num(p.rot, -360, 360, 0)),
        L: r1(num(p.L, 0, 40, 4)), W: r1(num(p.W, 0, 40, 4)), diam: r1(num(p.diam, 0, 20, 0)), h: r1(num(p.h, 0, 20, 4)) };
      if (q.kind === 'tube') {
        q.p1 = end(p.p1); q.p2 = end(p.p2);
        if (!q.p1 || !q.p2) return;
        if (!q.diam) q.diam = 2;
      }
      if (q.kind === 'cyl' && !q.diam) q.diam = Math.max(q.L, q.W) || 3;
      if (p.label) q.label = String(p.label).toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 12);
      out.push(q);
    });
    return { format: 'truesize', name: String(L.name || 'Field layout').slice(0, 48), width: W, length: Ln, pieces: out };
  }
  // The real footprint of a true-size piece, in feet: a can is a circle, a tube a long thin box along its two ends, and
  // everything else its own rectangle, turned by rot. Used for line of sight and for "which bunker is he at".
  function footprintTS(p) {
    if (p.kind === 'cyl') return { shape: 'circle', x: p.x, y: p.y, r: Math.max(0.8, p.diam / 2) };
    var pts, i;
    if (p.kind === 'tube') {
      var dx = p.p2[0] - p.p1[0], dy = p.p2[1] - p.p1[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * p.diam / 2, ny = dx / l * p.diam / 2;
      pts = [[p.p1[0] + nx, p.p1[1] + ny], [p.p2[0] + nx, p.p2[1] + ny], [p.p2[0] - nx, p.p2[1] - ny], [p.p1[0] - nx, p.p1[1] - ny]];
    } else {
      var a = p.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), hl = Math.max(p.L, 1) / 2, hw = Math.max(p.W, 1) / 2;
      pts = [[hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].map(function (q) { return [p.x + q[0] * c - q[1] * s, p.y + q[0] * s + q[1] * c]; });
    }
    for (i = 0; i < pts.length; i++) pts[i] = [Math.round(pts[i][0] * 100) / 100, Math.round(pts[i][1] * 100) / 100];
    return { shape: 'poly', pts: pts };
  }
  // Which half a true-size piece is on: 'us' (y > 2), 'them' (y < -2) or 'mid' (on the 50).
  function halfTS(p) { return p.y > 2 ? 'us' : p.y < -2 ? 'them' : 'mid'; }
  // Callout names, the way players call them: side + depth from your own base. Snake side (x < -W/6): S1 nearest your
  // base, S2 the next one up the field... ; dorito side (x > W/6): D1, D2... ; the middle lane: HOME (the one nearest
  // your base), then MID 1, MID 2... On the 50: S50 and D50 (the one nearest each side line), CENTER (the middle one);
  // any other piece on the 50 is named for what it is (CAN 50, TEMPLE 50...). Tubes (the snake itself, low arms) are
  // cover for line of sight but no spot of their own. The same names serve both halves: theirs are "their S2" etc.
  var APPWORD = { dorito: 'DORITO', mdorito: 'DORITO', temple: 'TEMPLE', maya: 'MAYA', brick: 'BRICK', gbrick: 'BIG BRICK', can: 'CAN', cake: 'CAKE', tree: 'TREE' };
  function nameTS(pieces, W) {
    var names = new Array(pieces.length), lanes = { S: [], D: [], M: [] }, mids = { S: [], D: [], M: [] }, used = Object.create(null);
    function lane(p) { return p.x < -W / 6 ? 'S' : p.x > W / 6 ? 'D' : 'M'; }
    pieces.forEach(function (p, i) {
      if (p.kind === 'tube') return;
      var d = Math.abs(p.y);
      if (p.label) { names[i] = p.label; return; }
      (halfTS(p) === 'mid' ? mids : lanes)[lane(p)].push({ i: i, d: d, x: p.x });
    });
    ['S', 'D'].forEach(function (k) {
      lanes[k].sort(function (a, b) { return b.d - a.d || Math.abs(b.x) - Math.abs(a.x); });
      lanes[k].forEach(function (e, n) { names[e.i] = k + (n + 1); });
      mids[k].sort(function (a, b) { return Math.abs(b.x) - Math.abs(a.x); });
      if (mids[k].length) names[mids[k][0].i] = k + '50';
    });
    // The middle lane: the piece nearest our base is HOME; the rest go by their shape, numbered from our base when the
    // shape comes up more than once ("MAYA 1", "MAYA 2"; a lone one is just "CAN"). A dorito-shaped piece in the
    // middle is a PYRAMID, so that "dorito 2" always means the dorito lane.
    function word(p) { var w = APPWORD[p.app] || 'BUNKER'; return w === 'DORITO' ? 'PYRAMID' : w; }
    lanes.M.sort(function (a, b) { return b.d - a.d || Math.abs(a.x) - Math.abs(b.x); });
    var cnt = Object.create(null), k2 = Object.create(null);
    lanes.M.forEach(function (e, n) { if (n) cnt[word(pieces[e.i])] = (cnt[word(pieces[e.i])] || 0) + 1; });
    lanes.M.forEach(function (e, n) {
      if (!n) { names[e.i] = 'HOME'; return; }
      var w = word(pieces[e.i]); k2[w] = (k2[w] || 0) + 1;
      names[e.i] = cnt[w] > 1 ? w + ' ' + k2[w] : w;
    });
    // On the 50: S50 and D50 at the ends, CENTER nearest the middle, the rest by shape ("TEMPLE 50"). When a shape comes
    // up more than once there, the one clearly nearest the middle keeps "CAN 50" and the others are told apart by their
    // side ("CAN 50 S", "CAN 50 D"); two the same distance out are both told by side ("TEMPLE 50 S", "TEMPLE 50 D").
    // (A third one on one side would count on, "CAN 50 D 2"; neither field has one.)
    mids.M.sort(function (a, b) { return Math.abs(a.x) - Math.abs(b.x); });
    if (mids.M.length) names[mids.M[0].i] = 'CENTER';
    var rest = mids.S.concat(mids.M, mids.D).filter(function (e) { return !names[e.i]; }), byW = Object.create(null);
    rest.forEach(function (e) { var w = word(pieces[e.i]); (byW[w] = byW[w] || []).push(e); });
    Object.keys(byW).forEach(function (w) {
      var g = byW[w].sort(function (a, b) { return Math.abs(a.x) - Math.abs(b.x); }), sc = Object.create(null);
      if (g.length === 1 || Math.abs(g[1].x) - Math.abs(g[0].x) > 2) { names[g[0].i] = w + ' 50'; g = g.slice(1); }
      g.forEach(function (e) {
        var sd = e.x < 0 ? 'S' : 'D'; sc[sd] = (sc[sd] || 0) + 1;
        names[e.i] = w + ' 50 ' + sd + (sc[sd] > 1 ? ' ' + sc[sd] : '');
      });
    });
    used.BASE = 1;
    pieces.forEach(function (p, i) {                            // every name once ("CAN 50", "CAN 50 2")
      var n = names[i], k = 2;
      if (n === undefined) return;
      if (used[n]) { while (used[n + ' ' + k]) k++; n = names[i] = n + ' ' + k; }
      used[n] = 1;
    });
    return names;
  }
  function loadTS(L) {
    var W = L.width, B = [], S = [];
    // each half is named on its own, from its own base: their pieces as seen from their end (y turned round)
    var ours = [], theirs = [], oi = [], ti = [];
    L.pieces.forEach(function (p, i) {
      var h = halfTS(p);
      if (h !== 'them') { ours.push(p); oi.push(i); }
      if (h !== 'us') { theirs.push({ kind: p.kind, app: p.app, x: p.x, y: -p.y, label: p.label }); ti.push(i); }
    });
    var nUs = nameTS(ours, W), nThem = nameTS(theirs, W), nameUs = {}, nameThem = {};
    oi.forEach(function (i, k) { if (nUs[k]) nameUs[i] = nUs[k]; });
    ti.forEach(function (i, k) { if (nThem[k]) nameThem[i] = nThem[k]; });
    L.pieces.forEach(function (p, i) {
      var fp = footprintTS(p), h = halfTS(p), bb = bbox(fp), bi = B.length;
      fp.type = p.app || p.kind; fp.kind = p.kind; fp.tall = p.h >= 4.5; fp.fill = 0.16; fp.side = h; fp.index = i; fp.ts = p;
      fp.name = p.kind === 'tube' ? '' : h === 'them' ? 'their ' + nameThem[i] : nameUs[i];
      B.push(fp);
      if (p.kind === 'tube') return;
      if (h !== 'them') S.push({ name: nameUs[i], x: Math.round(p.x * 10) / 10, y: Math.round((bb[3] + 2.5) * 10) / 10, side: 'us', bi: bi });
      if (h !== 'us') S.push({ name: 'their ' + nameThem[i], x: Math.round(p.x * 10) / 10, y: Math.round((bb[1] - 2.5) * 10) / 10, side: 'them', bi: bi });
    });
    S.push({ name: 'BASE', x: 0, y: L.length / 2 - 3, side: 'us', bi: -1 });
    S.push({ name: 'their BASE', x: 0, y: -L.length / 2 + 3, side: 'them', bi: -1 });
    F.BUNKERS = B; F.SPOTS = S;
    return L;
  }

  // Footprint of a piece as a polygon (or circle) in field coordinates.
  function footprint(p, mirror) {
    var t = TYPES[p.type], my = mirror ? -1 : 1, cx = p.x, cy = p.y * my;
    if (t.shape === 'circle') return { shape: 'circle', x: cx, y: cy, r: t.r };
    var pts;
    if (t.shape === 'rect') pts = [[-t.w / 2, -t.h / 2], [t.w / 2, -t.h / 2], [t.w / 2, t.h / 2], [-t.w / 2, t.h / 2]];
    else if (t.shape === 'tri') pts = [[-t.d / 2, 0], [t.d / 2, -t.w / 2], [t.d / 2, t.w / 2]];
    else pts = [[-t.w / 2, -t.d / 2], [t.w / 2, -t.d / 2], [t.w / 2 - 1.5, t.d / 2], [-t.w / 2 + 1.5, t.d / 2]];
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
      if (p.type === 'snake') snakes.push(i);
      else if ((p.type === 'dorito' || p.type === 'mdorito') && p.x > W / 6) {
        if (p.mid) names[i] = 'D50'; else dors.push(i);
      }
    });
    snakes.sort(function (a, b) { return up(b) - up(a); });
    snakes.forEach(function (i, k) { names[i] = (k === snakes.length - 1 && up(i) <= 10 && snakes.length > 1) || pieces[i].mid ? 'S50' : 'S' + (k + 1); });
    dors.sort(function (a, b) { return up(b) - up(a); });
    dors.forEach(function (i, k) { names[i] = 'D' + (k + 1); });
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
    F.layout = L; F.NAME = L.name; F.WIDTH = L.width; F.LENGTH = L.length; F.TRUESIZE = L.format === 'truesize';
    if (F.TRUESIZE) return loadTS(L);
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
        fp.type = p.type; fp.tall = t.tall; fp.fill = t.fill || 0.16; fp.side = p.mid ? 'mid' : (them ? 'them' : 'us');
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
    return best ? { name: best.name, x: best.x, y: best.y, side: best.side, d: bd, bi: best.bi == null ? -1 : best.bi } : null;
  }

  // ---------- the magnet (v0.6): his marker always sits behind a bunker ----------
  // A position that is not a bunker's (GPS, or any rough x, y) is snapped to the nearest bunker's spot, never to open
  // field. It moves to another bunker only once that one has been clearly nearer (by MARGIN feet) for HOLD_MS without a
  // break: GPS that wanders a few feet does not make the marker jump. reset() puts it on the base (start of a point).
  // v0.7.4: "without a break" now also means without a gap in the fixes: a dropout longer than GAP_MS starts the wait
  // again, so one fix after a dropout never moves the marker. feed(x, y, t, exclude): exclude names a spot that is not a
  // choice right now (the GPS magnet keeps BASE and HOME, 3.5 ft apart, as one place).
  function magnet(opt) {
    opt = opt || {};
    var HOLD_MS = opt.holdMs || 2000, MARGIN = opt.margin == null ? 3 : opt.margin, side = opt.side || 'us', GAP_MS = opt.gapMs || 2500;
    var m = { cur: null, cand: null, since: 0, lastT: null };
    function spot(name) { for (var i = 0; i < F.SPOTS.length; i++) if (F.SPOTS[i].name === name) return F.SPOTS[i]; return null; }
    function nearest(x, y, exclude) {
      if (!exclude) return nearestSpot(x, y, null, side);
      var best = null, bd = Infinity;
      F.SPOTS.forEach(function (s) {
        if ((side && s.side !== side) || s.name === exclude) return;
        var d = Math.hypot(s.x - x, s.y - y);
        if (d < bd) { bd = d; best = s; }
      });
      return best ? { name: best.name, x: best.x, y: best.y, side: best.side, d: bd } : null;
    }
    m.reset = function () { m.cur = spot('BASE'); m.cand = null; m.since = 0; m.lastT = null; return m.cur; };
    m.feed = function (x, y, t, exclude) {
      if (!(isFinite(x) && isFinite(y))) return m.cur;
      if (m.cand && m.lastT != null && isFinite(t) && t - m.lastT > GAP_MS) m.cand = null;   // a dropout: the wait starts again
      if (isFinite(t)) m.lastT = t;
      var best = nearest(x, y, exclude), now;
      if (!best) return m.cur;
      if (!m.cur || !spot(m.cur.name)) { m.cur = spot(best.name); m.cand = null; return m.cur; }
      if (best.name === m.cur.name) { m.cand = null; return m.cur; }
      now = Math.hypot(m.cur.x - x, m.cur.y - y);
      if (best.d + MARGIN > now) { m.cand = null; return m.cur; }          // not clearly nearer: stay
      if (!m.cand || m.cand !== best.name) { m.cand = best.name; m.since = t; return m.cur; }
      if (t - m.since >= HOLD_MS) { m.cur = spot(best.name); m.cand = null; }
      return m.cur;
    };
    m.reset();
    return m;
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
  F.magnet = magnet; F.footprintTS = footprintTS;
  F.path = path; F.drawField = drawField; F.laneOpen = laneOpen; F.speakName = speakName;
  load(TEMPLATE);
  window.FIELD = F;
})();
