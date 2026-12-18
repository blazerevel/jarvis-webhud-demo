// Checks for public/fields.js (the two fields: Maui and Sunol). Plain Node, no dependencies:
//     node tests/test_fields.js
// Prints one PASS/FAIL line per check and a TOTAL; exits 1 if anything failed.
// It checks the DATA (format, geometry, names, lines of sight, the notes) and that docs/FIELDS.md shows the same
// layouts and names. It cannot check that a map matches the real bunkers: nobody has measured either field.
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.join(__dirname, '..');
var FIELDS_JS = path.join(ROOT, 'public', 'fields.js'), DOC = path.join(ROOT, 'docs', 'FIELDS.md');

var passed = 0, total = 0;
function check(name, ok, detail) {
  total++; if (ok) passed++;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined && detail !== '' ? '  ' + String(detail).slice(0, 260) : ''));
}

// field.js publishes itself as window.FIELD (or as a module, if it ever gets an export).
if (typeof global.window === 'undefined') global.window = {};
var fieldMod = require(path.join(ROOT, 'public', 'field.js'));
var F = fieldMod && typeof fieldMod.load === 'function' ? fieldMod : global.window.FIELD;
var FIELDS = require(FIELDS_JS);
if (!F || typeof F.load !== 'function' || !FIELDS || !Array.isArray(FIELDS.list)) {
  check('public/field.js gives FIELD and public/fields.js exports FIELDS with a list', false, 'FIELD: ' + typeof F + ', FIELDS: ' + (FIELDS && typeof FIELDS.list));
  console.log('TOTAL ' + passed + ' / ' + total);
  process.exit(1);
}

// ---------- small geometry kit (independent of field.js) ----------
function bbox(b) {
  if (b.shape === 'circle') return [b.x - b.r, b.y - b.r, b.x + b.r, b.y + b.r];
  var r = [1e9, 1e9, -1e9, -1e9];
  b.pts.forEach(function (q) { r[0] = Math.min(r[0], q[0]); r[1] = Math.min(r[1], q[1]); r[2] = Math.max(r[2], q[0]); r[3] = Math.max(r[3], q[1]); });
  return r;
}
function edgeNormals(pts) {
  return pts.map(function (p, i) { var q = pts[(i + 1) % pts.length], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
}
function span(pts, ax) {
  var lo = 1e9, hi = -1e9;
  pts.forEach(function (p) { var d = p[0] * ax[0] + p[1] * ax[1]; lo = Math.min(lo, d); hi = Math.max(hi, d); });
  return [lo, hi];
}
// How far two footprints (convex polygons or circles) reach into each other, in feet. 0 or less: apart or just touching.
function overlap(a, b) {
  if (a.shape === 'circle' && b.shape === 'circle') return a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y);
  if (a.shape === 'circle') { var t = a; a = b; b = t; }
  var axes = edgeNormals(a.pts), best = 1e9;
  if (b.shape === 'circle') {
    a.pts.forEach(function (p) { var dx = b.x - p[0], dy = b.y - p[1], l = Math.hypot(dx, dy); if (l > 1e-9) axes.push([dx / l, dy / l]); });
    axes.forEach(function (ax) { var s = span(a.pts, ax), c = b.x * ax[0] + b.y * ax[1]; best = Math.min(best, Math.min(s[1], c + b.r) - Math.max(s[0], c - b.r)); });
    return best;
  }
  axes.concat(edgeNormals(b.pts)).forEach(function (ax) { var s = span(a.pts, ax), u = span(b.pts, ax); best = Math.min(best, Math.min(s[1], u[1]) - Math.max(s[0], u[0])); });
  return best;
}
// How deep a point sits inside a footprint, in feet. 0 or less: outside (then roughly minus the distance to it).
function depthIn(x, y, b) {
  if (b.shape === 'circle') return b.r - Math.hypot(x - b.x, y - b.y);
  var pts = b.pts, n = pts.length, area = 0, best = 1e9, i;
  for (i = 0; i < n; i++) area += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
  for (i = 0; i < n; i++) {
    var p = pts[i], q = pts[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
    best = Math.min(best, (area >= 0 ? 1 : -1) * (dx * (y - p[1]) - dy * (x - p[0])) / l);
  }
  return best;
}
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 0.011); }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function deepEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  var ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(function (k) { return Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]); });
}
function snapshot() {   // what field.js built from the layout it was last given
  return JSON.stringify({ n: F.NAME, w: F.WIDTH, l: F.LENGTH, b: F.BUNKERS, s: F.SPOTS });
}

// A second opinion on a line of sight: walk the lane in 0.05 ft steps (field.js does it with segment maths).
// Same rules as field.js: the shooter leans 3.5 ft out; low cover only counts within 5 ft of the target.
function walkLane(B, sx, sy, tx, ty) {
  var len = Math.hypot(tx - sx, ty - sy);
  if (len < 4) return { open: true, clear: 9 };
  var k = 3.5 / len, ax = sx + (tx - sx) * k, ay = sy + (ty - sy) * k, n = Math.ceil((len - 3.5) / 0.05), clear = 9;
  B.forEach(function (b) {
    if (!b.tall) {
      var bb = bbox(b), d = b.shape === 'circle' ? Math.max(0, Math.hypot(tx - b.x, ty - b.y) - b.r)
        : Math.hypot(Math.max(bb[0] - tx, 0, tx - bb[2]), Math.max(bb[1] - ty, 0, ty - bb[3]));
      if (d > 5) return;
    }
    for (var i = 0; i <= n; i++) clear = Math.min(clear, -depthIn(ax + (tx - ax) * i / n, ay + (ty - ay) * i / n, b));
  });
  return { open: clear > 0, clear: clear };   // clear: closest the lane comes to cover (negative: it goes through)
}

// ---------- the module ----------
var src = fs.readFileSync(FIELDS_JS, 'utf8');
check('FIELDS.list is exactly [\'maui\', \'sunol\']', same(FIELDS.list, ['maui', 'sunol']), JSON.stringify(FIELDS.list));
check('FIELDS holds list, maui and sunol and nothing else (SPEC.md)', same(Object.keys(FIELDS).sort(), ['list', 'maui', 'sunol']), Object.keys(FIELDS).join(' '));
(function () {
  var w = {}, err = '';
  try { vm.runInNewContext(src, { window: w }); } catch (e) { err = String(e); }   // a browser: window, no module
  check('fields.js also loads as a plain <script> (window.FIELDS, no module)', !err && !!w.FIELDS && same(w.FIELDS, FIELDS), err);
  var bare = '';
  try { vm.runInNewContext(src, {}); } catch (e) { bare = String(e); }
  check('fields.js loads with neither window nor module without throwing', !bare, bare);
})();
(function () {
  var before = JSON.stringify(FIELDS), threw = 0;
  [function () { FIELDS.maui.note = 'x'; }, function () { FIELDS.sunol.layout.pieces.push({ type: 'can', x: 0, y: 9, rot: 0 }); },
    function () { FIELDS.maui.layout.pieces[0].x = 0; }, function () { FIELDS.list.push('other'); }, function () { FIELDS.sunol.mapped = true; }]
    .forEach(function (f) { try { f(); } catch (e) { threw++; } });
  check('the data is frozen: 5 attempts to change it in place all fail', threw === 5 && JSON.stringify(FIELDS) === before, threw + ' of 5 threw');
})();
check('both layouts are different fields (not one copied)', !same(FIELDS.maui.layout.pieces, FIELDS.sunol.layout.pieces) && FIELDS.maui.layout.name !== FIELDS.sunol.layout.name);

// The view the HUD draws the whole field in: a box read from hud.html (v0.3: 320 x 400 px on the 600 px lens).
var box = [320, 400], boxFrom = 'v0.3 default';
try {
  var hsrc = fs.readFileSync(path.join(ROOT, 'public', 'hud.html'), 'utf8');
  var hm = hsrc.match(/Math\.min\(\s*(\d+)\s*\/\s*F\.WIDTH\s*,\s*(\d+)\s*\/\s*F\.LENGTH\s*\)/);
  var hm2 = hsrc.match(/Math\.min\(\s*(\d+)\s*\/\s*F\.LENGTH\s*,\s*(\d+)\s*\/\s*F\.WIDTH\s*\)/);   // v0.6: length first
  if (hm) { box = [Number(hm[1]), Number(hm[2])]; boxFrom = 'hud.html'; }
  else if (hm2) { box = [Number(hm2[2]), Number(hm2[1])]; boxFrom = 'hud.html'; }
} catch (e) { /* keep the default */ }

var doc = '';
try { doc = fs.readFileSync(DOC, 'utf8'); } catch (e) { doc = ''; }
check('docs/FIELDS.md exists', doc.length > 0);
function docBlock(tag) {   // the fenced block that follows <!-- tag --> in docs/FIELDS.md
  var m = doc.match(new RegExp('<!--\\s*' + tag + '\\s*-->\\s*```[a-z]*\\n([\\s\\S]*?)\\n```'));
  return m ? m[1] : null;
}

// ---------- each field ----------
FIELDS.list.forEach(function (id) {
  var f = FIELDS[id] || {}, L = f.layout || {}, T = id.toUpperCase() + ': ';
  var pieces = Array.isArray(L.pieces) ? L.pieces : [];
  // v0.6: Maui and Sunol are true-size layouts (format 'truesize'): every piece of both halves is listed with its real
  // size and turn, tubes by their two ends. The template format's rules (40 pieces, mirror copies made by field.js) do
  // not apply; the same things are checked on the data instead: the halves mirror, nothing overlaps, every spot of ours
  // has its twin on their side.
  var TS = L.format === 'truesize';
  var solid = pieces.filter(function (p) { return p.kind !== 'tube'; });

  check(T + 'id, name, title, layout, mapped are all there', f.id === id && f.name === id.toUpperCase() && typeof f.title === 'string' && f.title.length > 3 && !!f.layout && typeof f.mapped === 'boolean',
    JSON.stringify({ id: f.id, name: f.name, title: f.title, mapped: f.mapped }));
  check(T + 'mapped is false (nobody has measured this field on site; change this check only when someone has)', f.mapped === false);
  check(T + 'note is one short sentence, at most 90 characters', typeof f.note === 'string' && f.note.length > 10 && f.note.length <= 90 && !/[\r\n]/.test(f.note) && /[.!]$/.test(f.note) && !/[.!?]\s/.test(f.note),
    (f.note || '').length + ' chars: ' + f.note);
  check(T + 'lensNote is upper case, at most 28 characters', typeof f.lensNote === 'string' && f.lensNote.length >= 3 && f.lensNote.length <= 28 && f.lensNote === f.lensNote.toUpperCase() && /^[A-Z0-9 :·-]+$/.test(f.lensNote),
    (f.lensNote || '').length + ' chars: ' + f.lensNote);
  check(T + 'an unmapped field says so in both notes', f.mapped || (/not measured|never measured|estimate/i.test(f.note) && /NOT MEASURED|ESTIMATE|UNCHECKED/.test(f.lensNote)));

  // format
  var v = F.validate(L);
  check(T + 'FIELD.validate returns the layout unchanged', deepEqual(v, L) && same(v, L), same(v, L) ? '' : 'first difference: ' + firstDiff(v, L));
  check(T + 'name fits (48), size is inside the limits validate allows', typeof L.name === 'string' && L.name.length > 0 && L.name.length <= 48 && L.width >= 40 && L.width <= 300 && L.length >= 60 && L.length <= 400,
    L.name + ' · ' + L.width + ' x ' + L.length + ' ft');
  if (TS) check(T + 'every piece has an id, a kind (box, can, tube...), a shape word, x, y, rot and its size; a tube has two ends', pieces.length > 0 && pieces.every(function (p) {
    return typeof p.id === 'string' && p.id && typeof p.kind === 'string' && typeof p.app === 'string' && p.app && ['x', 'y', 'rot', 'L', 'W', 'diam', 'h'].every(function (k) { return typeof p[k] === 'number' && isFinite(p[k]); }) &&
      (p.kind !== 'tube' || (Array.isArray(p.p1) && Array.isArray(p.p2) && p.p1.length === 2 && p.p2.length === 2));
  }) && same(pieces.map(function (p) { return p.id; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).length, pieces.length), pieces.length + ' pieces, ' + solid.length + ' of them bunkers (the rest snake tubes)');
  else check(T + 'every piece is a catalog type with x, y, rot; labels are at most 10 of A-Z 0-9 space', pieces.length > 0 && pieces.every(function (p) {
    return F.TYPES[p.type] && typeof p.x === 'number' && typeof p.y === 'number' && Number.isInteger(p.rot) && !Object.is(p.x, -0) && !Object.is(p.y, -0) &&
      (p.label === undefined || (/^[A-Z0-9]+( [A-Z0-9]+)*$/.test(p.label) && p.label.length <= 10)) && (p.mid === undefined || p.mid === true);
  }), pieces.length + ' pieces');
  if (TS) check(T + 'at most 160 pieces (what validate keeps for a true-size layout)', pieces.length <= 160, pieces.length);
  else check(T + 'at most 40 pieces (the editor stops adding at 40; validate keeps 80)', pieces.length <= 40, pieces.length);

  var before = JSON.stringify(f), ret = F.load(L), first = snapshot();
  check(T + 'FIELD.load takes it: name, width and length arrive, and FIELDS is left untouched', same(ret, L) && F.NAME === L.name && F.WIDTH === L.width && F.LENGTH === L.length && JSON.stringify(f) === before);
  F.load(F.TEMPLATE); F.load(JSON.parse(JSON.stringify({ layout: L })).layout);
  check(T + 'round trip: sent as JSON the way the server stores it, it loads to the same field', snapshot() === first);
  F.load(F.TEMPLATE); F.load(F.load(L));
  check(T + 'round trip: loading what load returned gives the same field again', snapshot() === first);
  F.load(L);

  var B = F.BUNKERS, S = F.SPOTS, W = F.WIDTH, Ln = F.LENGTH;
  var mids = pieces.filter(function (p) { return p.mid; }).length;
  if (TS) check(T + 'one footprint drawn for each piece, in the same order', B.length === pieces.length && B.every(function (b, k) { return b.index === k; }), B.length + ' footprints from ' + pieces.length + ' pieces');
  else check(T + 'bunkers drawn = 2 for each piece of our half + 1 for each piece on the 50', B.length === 2 * (pieces.length - mids) + mids, B.length + ' bunkers from ' + pieces.length + ' pieces (' + mids + ' on the 50)');

  // the two halves
  var mirrorBad = [];
  if (TS) pieces.forEach(function (p, i) {          // its twin: same kind, shape word, x and size, y turned over
    function ends(q) { return [q.p1, q.p2].map(function (e) { return e[0].toFixed(2) + ',' + (e[1] === 0 ? 0 : e[1]).toFixed(2); }).sort().join(' '); }
    function flipEnds(q) { return [q.p1, q.p2].map(function (e) { return e[0].toFixed(2) + ',' + (e[1] === 0 ? 0 : -e[1]).toFixed(2); }).sort().join(' '); }
    var twin = pieces.filter(function (q) {
      return q.kind === p.kind && q.app === p.app && near(q.x, p.x) && near(q.y, -p.y) && near(q.L, p.L) && near(q.W, p.W) && near(q.diam, p.diam) && near(q.h, p.h) &&
        (p.kind !== 'tube' || ends(q) === flipEnds(p));
    });
    if (twin.length !== 1) mirrorBad.push(p.id + ': ' + twin.length + ' twins');
    else if (Math.abs(p.y) <= 2 && twin[0] !== p) mirrorBad.push(p.id + ' on the 50 is not its own mirror');
  });
  else pieces.forEach(function (p, i) {
    var mine = B.filter(function (b) { return b.index === i; });
    if (p.mid) {
      if (!(mine.length === 1 && mine[0].side === 'mid' && p.y === 0)) mirrorBad.push('#' + i + ' on the 50: ' + mine.length + ' copies, y ' + p.y);
      return;
    }
    var us = mine.filter(function (b) { return b.side === 'us'; })[0], th = mine.filter(function (b) { return b.side === 'them'; })[0];
    if (mine.length !== 2 || !us || !th || !(p.y > 0)) { mirrorBad.push('#' + i + ' ' + mine.length + ' copies, y ' + p.y); return; }
    var ok = us.shape === th.shape && us.tall === th.tall && th.name === 'their ' + us.name && bbox(us)[1] >= -0.011;
    if (ok && us.shape === 'circle') ok = near(us.x, th.x) && near(us.y, -th.y) && near(us.r, th.r);
    else if (ok) ok = us.pts.length === th.pts.length && us.pts.every(function (q) { return th.pts.some(function (r) { return near(q[0], r[0]) && near(q[1], -r[1]); }); });
    if (!ok) mirrorBad.push('#' + i + ' ' + us.name);
  });
  if (TS) check(T + 'the halves mirror: every piece has exactly one twin turned over the 50 (a piece on the 50 is its own)', !mirrorBad.length, mirrorBad.join('; '));
  else check(T + 'the halves mirror as the format expects: our half stays on our side, theirs is its mirror image, pieces on the 50 sit at y = 0 once', !mirrorBad.length, mirrorBad.join('; '));

  var hits = [], tight = 9;
  for (var i = 0; i < B.length; i++) for (var j = i + 1; j < B.length; j++) {
    var o = overlap(B[i], B[j]);
    if (TS && chained(pieces[B[i].index], pieces[B[j].index])) continue;   // two tubes of one snake meeting at a bend
    tight = Math.min(tight, -o);
    if (o > 0.05) hits.push(B[i].name + ' / ' + B[j].name + ' by ' + o.toFixed(2) + ' ft');
  }
  check(T + 'no two bunkers overlap (touching end to end is allowed; ' + (TS ? 'two snake tubes may meet end to end at a bend)' : ')'), !hits.length, hits.join('; '));

  var outside = B.filter(function (b) { var q = bbox(b); return q[0] < -W / 2 - 1e-6 || q[2] > W / 2 + 1e-6 || q[1] < -Ln / 2 - 1e-6 || q[3] > Ln / 2 + 1e-6; });
  check(T + 'every bunker is inside the field', !outside.length, outside.map(function (b) { return b.name; }).join(', '));

  // spots and names
  var us = S.filter(function (s) { return s.side === 'us'; }), them = S.filter(function (s) { return s.side === 'them'; });
  var names = us.map(function (s) { return s.name; });
  var perSide = TS ? solid.filter(function (p) { return p.y >= -2; }).length : pieces.length;   // true size: a tube is cover, not a spot
  check(T + 'one spot per side for every ' + (TS ? 'bunker of that half and every bunker on the 50' : 'piece') + ', plus the two bases', us.length === perSide + 1 && them.length === perSide + 1 && S.length === us.length + them.length, us.length + ' + ' + them.length);
  function dups(list) { var seen = {}, d = []; list.forEach(function (s) { if (seen[s.name]) d.push(s.name); seen[s.name] = 1; }); return d; }
  check(T + 'spot names are unique on our side and on theirs', !dups(us).length && !dups(them).length, dups(us).concat(dups(them)).join(', '));
  var maxN = TS ? 11 : 10;   // v0.6: a name sits on its own in the side strip ("TEMPLE 50 S"), not after "ENEMY ·"
  check(T + 'names are callouts a lens line can hold: A-Z, 0-9, at most ' + maxN + ' characters; theirs are "their " + ours',
    names.every(function (n) { return /^[A-Z0-9]+( [A-Z0-9]+)*$/.test(n) && n.length <= maxN; }) &&
    same(them.map(function (s) { return s.name; }).sort(), names.map(function (n) { return 'their ' + n; }).sort()), names.join(' · '));
  var spotOut = S.filter(function (s) { return Math.abs(s.x) > W / 2 + 1e-6 || Math.abs(s.y) > Ln / 2 + 1e-6; });
  check(T + 'every spot (where a player stands) is on the field', !spotOut.length, spotOut.map(function (s) { return s.name + ' ' + s.x + ',' + s.y; }).join('; '));
  var buried = [];
  S.forEach(function (s) { B.forEach(function (b) { if (depthIn(s.x, s.y, b) > 0.02) buried.push(s.name + ' in ' + b.name); }); });
  check(T + 'no spot is inside a bunker (a player there could never be seen)', !buried.length, buried.join('; '));
  var lop = us.filter(function (s, k) { var t = TS ? them.filter(function (q) { return q.name === 'their ' + s.name; })[0] : them[k]; return !t || !(near(s.x, t.x, 1e-6) && near(s.y, -t.y, 0.1001)); });   // field.js rounds a spot to 0.1 ft, and -20.95 does not round like 20.95
  check(T + 'every spot of ours has its mirror on their side (to the 0.1 ft field.js rounds to)', !lop.length, lop.map(function (s) { return s.name; }).join(', '));

  var base = us.filter(function (s) { return s.name === 'BASE'; })[0], tbase = them.filter(function (s) { return s.name === 'their BASE'; })[0];
  var home = us.filter(function (s) { return s.name === 'HOME'; })[0];
  check(T + 'it has a home base and their base, 3 ft inside each end line', !!base && !!tbase && base.x === 0 && tbase.x === 0 && near(base.y, Ln / 2 - 3) && near(tbase.y, -(Ln / 2 - 3)),
    base && tbase ? 'BASE ' + base.x + ',' + base.y + ' · their BASE ' + tbase.x + ',' + tbase.y : 'missing');
  check(T + 'a HOME bunker stands in front of each base (within 5 ft of the center line, within 25 ft of the end line)', !!home && Math.abs(home.x) <= 5 && home.y > Ln / 2 - 25 &&
    them.some(function (s) { return s.name === 'their HOME'; }), home ? 'HOME spot ' + home.x.toFixed(1) + ',' + home.y.toFixed(1) : 'missing');

  var spoken = S.map(function (s) { return [s.name, F.speakName(s.name)]; });
  var mute = spoken.filter(function (q) { return typeof q[1] !== 'string' || !/[a-z]/.test(q[1]) || (/^their /.test(q[0]) !== /^their /.test(q[1])); });
  check(T + 'every name has a spoken form (FIELD.speakName)', !mute.length, mute.length ? mute.map(function (q) { return q[0]; }).join(', ') : spoken.filter(function (q) { return !/^their /.test(q[0]); }).slice(0, 6).map(function (q) { return q[0] + ' = "' + q[1] + '"'; }).join(', '));
  check(T + 'snake and dorito callouts are spoken in words', F.speakName('S50') === 'snake fifty' && F.speakName('their D1') === 'their dorito one' && names.indexOf('S50') >= 0 && names.indexOf('D1') >= 0);
  var wrongSide = us.filter(function (s) { return (/^S\d+$/.test(s.name) && F.sideOf(s.x) !== 'SNAKE') || (/^D\d+$/.test(s.name) && F.sideOf(s.x) !== 'DORITO'); });
  check(T + 'S spots are on the snake side and D spots on the dorito side (FIELD.sideOf)', !wrongSide.length, wrongSide.map(function (s) { return s.name; }).join(', '));

  // lines of sight
  var lanes = 0, open = 0, differ = [], grazing = 0, lopsided = 0;
  them.forEach(function (a) { us.forEach(function (b) {
    var got = F.laneOpen(a.x, a.y, b.x, b.y), w = walkLane(B, a.x, a.y, b.x, b.y);
    lanes++; if (got) open++;
    if (Math.abs(w.clear) < 0.1) grazing++;                       // too close to call by walking: not compared
    else if (got !== w.open) differ.push(a.name + ' > ' + b.name);
    if (got !== F.laneOpen(a.x, -a.y, b.x, -b.y)) lopsided++;     // the same lane on the other half
  }); });
  check(T + 'line of sight: FIELD.laneOpen agrees with walking the lane, on every lane from their spots to ours', !differ.length && lanes - grazing > lanes * 0.9,
    differ.length ? differ.slice(0, 5).join('; ') : (lanes - grazing) + ' lanes compared, ' + grazing + ' grazing ones skipped');
  check(T + 'line of sight: some lanes are open and some are closed', open > lanes * 0.03 && open < lanes * 0.97, open + ' of ' + lanes + ' open (' + Math.round(100 * open / lanes) + '%)');
  check(T + 'line of sight: a lane and its mirror image always agree', lopsided === 0, lopsided + ' differ');
  var tall = B.filter(function (b) { return b.tall; }), leaky = tall.filter(function (b) {
    var q = bbox(b), cx = (q[0] + q[2]) / 2, cy = (q[1] + q[3]) / 2;
    return F.laneOpen(cx, cy - 20, cx, cy + 20) || F.laneOpen(cx - 20, cy, cx + 20, cy);
  });
  check(T + 'line of sight: every tall bunker stops a lane through its middle; a lane outside the field is open',
    tall.length > 0 && !leaky.length && F.laneOpen(W / 2 + 10, -30, W / 2 + 10, 30), tall.length + ' tall bunkers' + (leaky.length ? ', leaky: ' + leaky.map(function (b) { return b.name; }).join(', ') : ''));

  // the HUD's full-field view
  var sc = Math.min(box[0] / W, box[1] / Ln), small = 1e9;
  B.forEach(function (b) { var q = bbox(b); small = Math.min(small, (q[2] - q[0]) * sc, (q[3] - q[1]) * sc); });
  check(T + 'fits the HUD\'s full-field view (' + box[0] + ' x ' + box[1] + ' px box, ' + boxFrom + '): fills it, and the smallest bunker is still 5 px across',
    W * sc <= box[0] + 1e-6 && Ln * sc <= box[1] + 1e-6 && W * sc >= 0.75 * box[0] && Ln * sc >= 0.75 * box[1] && sc >= 2.4 && small >= 5,
    Math.round(W * sc) + ' x ' + Math.round(Ln * sc) + ' px at ' + sc.toFixed(2) + ' px per ft, smallest bunker ' + small.toFixed(1) + ' px');

  // the comments in fields.js and the two blocks in docs/FIELDS.md must say what the code builds
  var body = src.split('var ' + id.toUpperCase() + ' = {')[1] || '', cm = [];
  body.split('\n').some(function (line) { if (/^\s*\];?\s*$/.test(line)) return true; var m = line.match(TS ? /\{id: .*\/\/ ([A-Za-z0-9 ]+?)(?: ·|\s*$)/ : /\{ type: .*\/\/ ([A-Z0-9 ]+?)(?: ·|\s*$)/); if (m) cm.push(m[1]); return false; });
  var want = TS ? B.filter(function (b) { return pieces[b.index].kind !== 'tube'; }).map(function (b) { return b.name; }) : names.slice(0, pieces.length);
  check(T + 'the comment beside each ' + (TS ? 'bunker' : 'piece') + ' in fields.js gives its real callout name', same(cm, want), same(cm, want) ? '' : cm.join(' ') + ' vs ' + want.join(' '));
  var jb = docBlock('layout:' + id), parsed = null;
  try { parsed = JSON.parse(jb); } catch (e) { parsed = null; }
  check(T + 'docs/FIELDS.md carries this exact layout as JSON (for the editor\'s Paste JSON)', !!parsed && same(parsed, L));
  var nb = docBlock('names:' + id);
  check(T + 'docs/FIELDS.md lists exactly these callout names', !!nb && same(nb.split(/\s*·\s*|\n/).filter(Boolean), names), nb ? '' : 'names block missing');

  console.log('      ' + id + ': ' + W + ' x ' + Ln + ' ft, ' + pieces.length + ' pieces, ' + B.length + ' bunkers drawn (' + tall.length + ' tall), closest pair ' + Math.max(0, tight).toFixed(2) + ' ft apart');
  console.log('      names: ' + names.join(' · '));
});

// Two tubes of one snake that meet end to end (a bend in the snake): their corners cross a little at the bend.
function chained(a, b) {
  if (!a || !b || a.kind !== 'tube' || b.kind !== 'tube') return false;
  return [a.p1, a.p2].some(function (e) { return [b.p1, b.p2].some(function (g) { return Math.hypot(e[0] - g[0], e[1] - g[1]) < 0.05; }); });
}
function firstDiff(a, b) {
  var x = JSON.stringify(a), y = JSON.stringify(b), i = 0;
  while (i < x.length && x[i] === y[i]) i++;
  return x.slice(Math.max(0, i - 30), i + 30) + ' <> ' + y.slice(Math.max(0, i - 30), i + 30);
}

console.log('TOTAL ' + passed + ' / ' + total);
process.exit(passed === total ? 0 : 1);
