/* True-size layout editing for the field editor (layout.html), v0.6. Pure functions, no page, no network: the editor
   and tests/test_editor_truesize.js both use this file.

   A true-size layout (format 'truesize', see field.js "true-size layouts") lists every piece where it stands, on both
   halves. The halves are mirror images across the 50 (y -> -y): a piece on our half has a TWIN on theirs at (x, -y),
   of the same kind and look, turned the other way (rot -> 180 - rot, the convention of public/fields.js). A piece on
   the 50 (|y| <= 2, field.js halfTS 'mid') is its own mirror and has no twin.

   Every edit takes a layout and returns { layout, sel } with a NEW layout (the one passed in is never changed) and the
   index of the edited piece in it. With opt.mirror (the editor's default) the twin gets the same edit:
     moving a piece onto the 50 merges it with its twin (one piece on the 50, y = 0);
     moving a piece off the 50 gives it a twin on the other half.
   check() says whether a layout can be saved, in plain words; it does not change anything.

   Shapes, names and drawing are field.js's (footprintTS, nameTS through FIELD.load, drawField): nothing here draws. */
(function () {
  'use strict';

  var MID = 2;          // |y| <= 2 ft: on the 50 (field.js halfTS)
  var TWIN_TOL = 1.5;   // a twin stands within 1.5 ft of the mirror spot
  var MAX = 160, LABEL_MAX = 12;

  // What can be added: one entry per look the true-size catalog knows (field.js KINDS x APPS), sized like the pieces of
  // public/fields.js. key = the palette button's id.
  var PRESETS = [
    { key: 'dorito',  name: 'Dorito',     kind: 'dorito', app: 'dorito',  L: 6,    W: 5.2,  h: 5 },
    { key: 'mdorito', name: 'Med. dorito', kind: 'pyr',   app: 'mdorito', L: 6.2,  W: 6.2,  h: 8 },
    { key: 'temple',  name: 'Temple',     kind: 'box',    app: 'temple',  L: 5.5,  W: 5.5,  h: 4.5 },
    { key: 'tower',   name: 'Tall temple', kind: 'tower', app: 'temple',  L: 4,    W: 6,    h: 6 },
    { key: 'maya',    name: 'Maya',       kind: 'tower',  app: 'maya',    L: 4.6,  W: 4.6,  h: 5 },
    { key: 'brick',   name: 'Brick',      kind: 'box',    app: 'brick',   L: 6,    W: 3,    h: 2.8 },
    { key: 'gbrick',  name: 'Big brick',  kind: 'box',    app: 'gbrick',  L: 8.5,  W: 5.4,  h: 3.4 },
    { key: 'cake',    name: 'Cake',       kind: 'tower',  app: 'cake',    L: 4.2,  W: 3,    h: 3.2 },
    { key: 'can',     name: 'Can',        kind: 'cyl',    app: 'can',     L: 3.5,  W: 3.5,  h: 4.5, diam: 3.5 },
    { key: 'tree',    name: 'Tree',       kind: 'cyl',    app: 'tree',    L: 3.3,  W: 3.3,  h: 8,   diam: 3.3 },
    { key: 'node',    name: 'Snake end',  kind: 'node',   app: 'temple',  L: 7,    W: 4.5,  h: 4 },
    { key: 'tube',    name: 'Snake 10 ft', kind: 'tube',  app: 'snake',   L: 10,   W: 2.3,  h: 2.3, diam: 2.3 }
  ];
  var BY_KEY = {};
  PRESETS.forEach(function (p) { BY_KEY[p.key] = p; });

  function r2(v) { return Math.round(v * 100) / 100; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isTS(L) { return !!L && typeof L === 'object' && L.format === 'truesize'; }
  function onMid(y) { return Math.abs(y) <= MID; }
  function normRot(a) { a = ((a % 360) + 360) % 360; return r2(a > 180 ? a - 360 : a); }

  // The mirror image of a piece on the other half (a new object; the id is left as it was).
  function mirrorOf(p) {
    var q = clone(p);
    q.y = r2(-p.y); q.rot = normRot(180 - (p.rot || 0));
    if (p.kind === 'tube' && p.p1 && p.p2) { q.p1 = [p.p1[0], r2(-p.p1[1])]; q.p2 = [p.p2[0], r2(-p.p2[1])]; }
    return q;
  }
  // The twin of piece i: the piece on the other half nearest its mirror spot, of the same kind and look. -1 = none
  // (a piece on the 50, or one that stands alone).
  function twinOf(L, i) {
    var p = L.pieces[i], best = -1, bd = TWIN_TOL;
    if (!p || onMid(p.y)) return -1;
    L.pieces.forEach(function (q, j) {
      if (j === i || q.kind !== p.kind || (q.app || '') !== (p.app || '') || onMid(q.y) || (q.y > 0) === (p.y > 0)) return;
      var d = Math.hypot(q.x - p.x, q.y + p.y);
      if (d < bd) { bd = d; best = j; }
    });
    return best;
  }
  // How many pieces have a twin, and which stand alone (off the 50 with no twin).
  function pairs(L) {
    var alone = [], n = 0;
    L.pieces.forEach(function (p, i) { if (onMid(p.y)) return; if (twinOf(L, i) >= 0) n++; else alone.push(i); });
    return { paired: n, alone: alone };
  }
  function newId(L, base) {
    var used = {}, k = 1, id;
    L.pieces.forEach(function (p) { used[p.id] = 1; });
    base = String(base || 'p').replace(/[^\w-]/g, '').slice(0, 18) || 'p';
    do { id = base + k++; } while (used[id]);
    return id;
  }
  function clampTo(L, x, y) {
    var W = L.width / 2, H = L.length / 2;
    return [r2(Math.max(-W, Math.min(W, x))), r2(Math.max(-H, Math.min(H, y)))];
  }
  // Put piece p at (x, y), keeping its shape and turn (a tube's two ends go with it).
  function setPos(p, x, y) {
    var dx = x - p.x, dy = y - p.y;
    if (p.kind === 'tube' && p.p1 && p.p2) { p.p1 = [r2(p.p1[0] + dx), r2(p.p1[1] + dy)]; p.p2 = [r2(p.p2[0] + dx), r2(p.p2[1] + dy)]; }
    p.x = r2(x); p.y = r2(y);
  }
  function remove(pieces, idx) { idx.filter(function (j) { return j >= 0; }).sort(function (a, b) { return b - a; }).forEach(function (j) { pieces.splice(j, 1); }); }
  function shifted(i, gone) { return gone >= 0 && gone < i ? i - 1 : i; }

  // ---------- edits ----------
  // Move piece i to (x, y), feet (snapped to opt.snap, default 0.5 ft).
  function move(L0, i, x, y, opt) {
    opt = opt || {};
    var L = clone(L0), p = L.pieces[i], s = opt.snap == null ? 0.5 : opt.snap, t, wasMid, c;
    if (!p) return { layout: L, sel: -1 };
    if (s) { x = Math.round(x / s) * s; y = Math.round(y / s) * s; }
    c = clampTo(L, x, y); x = c[0]; y = c[1];
    wasMid = onMid(p.y); t = opt.mirror ? twinOf(L0, i) : -1;
    if (opt.mirror && onMid(y)) y = 0;                   // onto the 50: one piece there
    setPos(p, x, y);
    if (!opt.mirror) return { layout: L, sel: i };
    if (onMid(y)) { remove(L.pieces, [t]); return { layout: L, sel: shifted(i, t) }; }
    if (t >= 0) { var m = mirrorOf(p); m.id = L.pieces[t].id; if (L.pieces[t].label) m.label = L.pieces[t].label; else delete m.label; L.pieces[t] = m; }
    else if (wasMid && L.pieces.length < MAX) { var n = mirrorOf(p); n.id = newId(L, p.id); L.pieces.push(n); }
    return { layout: L, sel: i };
  }
  // Turn piece i by deg degrees (15 for a step, 90 for a quarter turn; negative = the other way).
  function rotate(L0, i, deg, opt) {
    opt = opt || {};
    var L = clone(L0), p = L.pieces[i], t = opt.mirror ? twinOf(L0, i) : -1;
    if (!p) return { layout: L, sel: -1 };
    p.rot = normRot((p.rot || 0) + deg);
    if (p.kind === 'tube' && p.p1 && p.p2) {
      var a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      [p.p1, p.p2].forEach(function (e) { var dx = e[0] - p.x, dy = e[1] - p.y; e[0] = r2(p.x + dx * c - dy * s); e[1] = r2(p.y + dx * s + dy * c); });
    }
    if (t >= 0) { var m = mirrorOf(p); m.id = L.pieces[t].id; if (L.pieces[t].label) m.label = L.pieces[t].label; else delete m.label; L.pieces[t] = m; }
    return { layout: L, sel: i };
  }
  // Add a piece of preset `key` at (x, y); with opt.mirror its twin too (none on the 50).
  function add(L0, key, x, y, opt) {
    opt = opt || {};
    var P = BY_KEY[key], L = clone(L0), s = opt.snap == null ? 0.5 : opt.snap, c, p;
    if (!P) return { layout: L, sel: -1, error: 'unknown piece: ' + key };
    if (s) { x = Math.round(x / s) * s; y = Math.round(y / s) * s; }
    c = clampTo(L, x, y); x = c[0]; y = c[1];
    if (opt.mirror && onMid(y)) y = 0;
    var need = opt.mirror && !onMid(y) ? 2 : 1;
    if (L.pieces.length + need > MAX) return { layout: L, sel: -1, error: 'The map is full: at most ' + MAX + ' pieces.' };
    p = { id: newId(L, key), kind: P.kind, app: P.app, x: x, y: y, rot: 0, L: P.L, W: P.W, diam: P.diam || 0, h: P.h };
    if (P.kind === 'tube') { p.L = 4; p.W = 4; p.p1 = [x, r2(y - P.L / 2)]; p.p2 = [x, r2(y + P.L / 2)]; }
    L.pieces.push(p);
    if (need === 2) { var m = mirrorOf(p); m.id = newId(L, key); L.pieces.push(m); }
    return { layout: L, sel: L.pieces.length - need };
  }
  // Delete piece i (and its twin, with opt.mirror).
  function del(L0, i, opt) {
    opt = opt || {};
    var L = clone(L0), t = opt.mirror ? twinOf(L0, i) : -1;
    remove(L.pieces, [i, t]);
    return { layout: L, sel: -1 };
  }
  // Set (or, with '', clear) piece i's own callout name; its twin gets the same name ("their X" on their half).
  function label(L0, i, text, opt) {
    opt = opt || {};
    var L = clone(L0), t = opt.mirror ? twinOf(L0, i) : -1, v = String(text == null ? '' : text).trim().toUpperCase();
    [i, t].forEach(function (j) { if (j < 0 || !L.pieces[j]) return; if (v) L.pieces[j].label = v; else delete L.pieces[j].label; });
    return { layout: L, sel: i };
  }

  // ---------- names and checks (F = window.FIELD from field.js) ----------
  // Callout names by piece index, as the HUD will say them (field.js nameTS through FIELD.load). Tubes have none.
  // FIELD keeps one field at a time: this loads L into it.
  function names(F, L) {
    F.load(L);
    var out = new Array(L.pieces.length);
    F.BUNKERS.forEach(function (b) { if (b.index != null && b.name) out[b.index] = b.name; });
    return out;
  }
  // Can this layout be saved? { ok, problems: [plain sentences], layout: what would be sent (field.js validateTS) }.
  // validateTS cleans quietly (cuts a long name, drops an unknown piece, clamps a piece back onto the field); here
  // every such change is a problem instead, so what is saved is exactly what the editor shows.
  function check(F, L) {
    var probs = [];
    if (!isTS(L)) return { ok: false, problems: ['This is not a true-size map.'], layout: null };
    var pcs = Array.isArray(L.pieces) ? L.pieces : [];
    if (!pcs.length) probs.push('The map has no bunkers.');
    if (pcs.length > MAX) probs.push('Too many pieces: ' + pcs.length + ' (the most is ' + MAX + ').');
    var V = F.validate(L), W = V.width / 2, H = V.length / 2;
    if (V.width !== Number(L.width) || V.length !== Number(L.length)) probs.push('The field size must be 40 to 300 ft wide and 60 to 400 ft long.');
    var kept = {}; V.pieces.forEach(function (q) { kept[q.id] = 1; });
    pcs.slice(0, MAX).forEach(function (p, i) {
      var what = 'Piece ' + (i + 1) + (p && p.id ? ' (' + p.id + ')' : '');
      if (!p || typeof p !== 'object' || !/^(dorito|pyr|tower|box|node|cyl|tube)$/.test(String(p.kind))) { probs.push(what + ' is not a kind of bunker the map knows.'); return; }
      if (p.kind === 'tube' && !(Array.isArray(p.p1) && Array.isArray(p.p2))) probs.push(what + ': a snake tube needs its two ends.');
      if (!(isFinite(p.x) && isFinite(p.y)) || Math.abs(p.x) > W + 0.01 || Math.abs(p.y) > H + 0.01) probs.push(what + ' is off the field.');
      if (p.label != null && p.label !== '') {
        var lb = String(p.label);
        if (lb.length > LABEL_MAX) probs.push('The name "' + lb + '" is too long: at most ' + LABEL_MAX + ' letters.');
        else if (/[^A-Z0-9 ]/.test(lb)) probs.push('The name "' + lb + '" can only have capital letters, digits and spaces.');
        else if (/^THEIR\b|^BASE$/.test(lb)) probs.push('The name "' + lb + '" is taken by the app; choose another.');
      }
    });
    var ids = {}; pcs.forEach(function (p) { if (p && p.id) { if (ids[p.id]) probs.push('Two pieces share the id ' + p.id + '.'); ids[p.id] = 1; } });
    if (!probs.length && V.pieces.length !== pcs.length) probs.push((pcs.length - V.pieces.length) + ' piece(s) would be dropped when saved.');
    return { ok: !probs.length, problems: probs, layout: probs.length ? null : V };
  }

  // Which piece is at (x, y) feet? F must hold L (FIELD.load). Inside a piece (or within 1.5 ft of its edge); when
  // several are, the one whose centre is nearest. -1 = none.
  function hit(F, x, y) {
    var best = -1, bd = Infinity;
    F.BUNKERS.forEach(function (b) {
      if (b.index == null) return;
      var p = b.ts || {}, inside, d;
      if (b.shape === 'circle') inside = Math.hypot(x - b.x, y - b.y) <= b.r + 1.5;
      else inside = inPoly(x, y, b.pts) || edgeDist(x, y, b.pts) <= 1.5;
      if (!inside) return;
      d = Math.hypot(x - (b.shape === 'circle' ? b.x : p.x), y - (b.shape === 'circle' ? b.y : p.y));
      if (p.kind === 'tube') d += 2;                     // a bunker sitting on a snake wins over the snake
      if (d < bd) { bd = d; best = b.index; }
    });
    return best;
  }
  function inPoly(x, y, pts) {
    var c = false, i, j;
    for (i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      if ((pts[i][1] > y) !== (pts[j][1] > y) && x < (pts[j][0] - pts[i][0]) * (y - pts[i][1]) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
    }
    return c;
  }
  function edgeDist(x, y, pts) {
    var best = Infinity;
    pts.forEach(function (a, i) {
      var b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy, t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t)); best = Math.min(best, Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y));
    });
    return best;
  }

  var LE = { PRESETS: PRESETS, MAX: MAX, LABEL_MAX: LABEL_MAX, MID: MID, isTS: isTS, onMid: onMid, mirrorOf: mirrorOf, twinOf: twinOf,
    pairs: pairs, hit: hit, move: move, rotate: rotate, add: add, del: del, label: label, names: names, check: check };
  if (typeof module !== 'undefined' && module.exports) module.exports = LE;
  if (typeof window !== 'undefined') window.LAYOUTEDIT = LE;
})();
