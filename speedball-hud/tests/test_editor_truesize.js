/* Field editor and true-size maps (v0.6): public/layoutedit.js, public/layout.html, and the guard in server.js that keeps
   an old-format layout from replacing a true-size one.

   node tests/test_editor_truesize.js       prints PASS/FAIL lines and a TOTAL; exit code 1 on any failure
   NODE_PATH=/home/user/hudtest/node_modules node tests/test_editor_truesize.js
                                            also drives the HUD page (needs @napi-rs/canvas for tests/lens_harness/fakedom.js);
                                            without it those checks are listed as SKIP.

   Starts its own server.js on a free port with its rooms in a temp file. Plain Node, no dependencies.
   1. layoutedit.js: load, move / turn / add / delete / name with and without the mirror, check() before saving.
   2. layout.html's own script, run in a small fake page (no real browser here) against the real server: it opens the
      room's true-size map, edits it, refuses an invalid edit, saves it as true-size; an old-format map is saved only
      after a yes, as a replacement.
   3. server.js over real HTTP: old-format over true-size is refused (409) unless marked as a replacement; true-size
      layouts must pass validateTS whole; the protection survives a restart; callouts use a saved true-size edit.
   4. (with @napi-rs/canvas) hud.html: an old-format room map or phone copy is ignored for a true-size field, a
      deliberately saved true-size edit and a marked replacement are used. */
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { spawn } = require('child_process');
const ROOT = path.dirname(__dirname), PUB = path.join(ROOT, 'public');

let pass = 0, total = 0;
function check(name, ok, detail) {
  total++; if (ok) pass++;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (!ok && detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300) : ''));
  return ok;
}
function skip(name, why) { console.log('SKIP  ' + name + '  (' + why + ')'); }
function section(t) { console.log('\n# ' + t); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (o) => JSON.parse(JSON.stringify(o));

if (typeof global.window === 'undefined') global.window = {};
require(path.join(PUB, 'field.js'));
const F = global.window.FIELD, FIELDS = require(path.join(PUB, 'fields.js')), LE = require(path.join(PUB, 'layoutedit.js'));
const near = (a, b, e) => Math.abs(a - b) <= (e || 0.011);
const rotEq = (a, b) => { const d = (((a - b) % 360) + 360) % 360; return d < 0.02 || d > 359.98; };
const byId = (L, id) => L.pieces.find((p) => p.id === id);
const idx = (L, id) => L.pieces.findIndex((p) => p.id === id);

// ======================================================================================================================
section('1. layoutedit.js: true-size edits');
const MAUI = F.validate(FIELDS.maui.layout), SUNOL = F.validate(FIELDS.sunol.layout);
[['maui', MAUI, 48], ['sunol', SUNOL, 50]].forEach(([id, L, n]) => {
  check(id + ': the built-in map is true-size and passes check()', LE.isTS(L) && LE.check(F, L).ok, LE.check(F, L).problems);
  const pr = LE.pairs(L);
  check(id + ': every piece off the 50 has its twin on the other half (' + n + ')', pr.paired === n && pr.alone.length === 0, pr);
  const nm = LE.names(F, L), want = FIELDS[id].layout.pieces.filter((p) => p.kind !== 'tube').length;
  check(id + ': names() gives every bunker its callout name (tubes none), HOME among them', nm.filter(Boolean).length === want && nm.includes('HOME') && nm.includes('their HOME'), nm.filter(Boolean).length);
  check(id + ': names() are the ones field.js gives the HUD (FIELD.BUNKERS)', (() => { F.load(L); return F.BUNKERS.every((b) => (b.name || undefined) === nm[b.index]); })());
});

{ // move, with the mirror
  const L0 = clone(MAUI), before = JSON.stringify(L0), i = idx(L0, 'doritoR4');
  const r = LE.move(L0, i, 38.2, 57.9, { mirror: true }), p = r.layout.pieces[r.sel], t = byId(r.layout, 'doritoL4');
  check('move: the layout passed in is not changed', JSON.stringify(L0) === before);
  check('move: D2 goes where it is dropped (snapped to 0.5 ft)', p.id === 'doritoR4' && p.x === 38 && p.y === 58, p);
  check('move + mirror: its twin (their D2) goes to the mirror spot, turned the mirror way', near(t.x, 38) && near(t.y, -58) && rotEq(t.rot, 180 - p.rot), t);
  check('move + mirror: nothing else moved, nothing added', r.layout.pieces.length === L0.pieces.length &&
    r.layout.pieces.every((q) => q.id === 'doritoR4' || q.id === 'doritoL4' || JSON.stringify(q) === JSON.stringify(byId(L0, q.id))));
  F.load(r.layout);
  check('move + mirror: after the move the names are still D2 and their D2', F.BUNKERS.some((b) => b.ts.id === 'doritoR4' && b.name === 'D2') && F.BUNKERS.some((b) => b.ts.id === 'doritoL4' && b.name === 'their D2'));
  const r2 = LE.move(L0, i, 38, 58, { mirror: false });
  check('move, mirror off: the twin stays where it was', JSON.stringify(byId(r2.layout, 'doritoL4')) === JSON.stringify(byId(L0, 'doritoL4')) && byId(r2.layout, 'doritoR4').x === 38);
  const r3 = LE.move(L0, i, 999, -999, { mirror: true });
  check('move: a piece dragged off the field stays on its edge', byId(r3.layout, 'doritoR4').x === 56 && byId(r3.layout, 'doritoR4').y === -88, byId(r3.layout, 'doritoR4'));
}
{ // onto the 50 and off it again
  const L0 = clone(MAUI), i = idx(L0, 'canSnR');
  const r = LE.move(L0, i, -27.5, 1.2, { mirror: true });
  check('move + mirror onto the 50: one piece there (y = 0), its twin is gone', r.layout.pieces.length === L0.pieces.length - 1 && byId(r.layout, 'canSnR').y === 0 && !byId(r.layout, 'canSnL') && r.layout.pieces[r.sel].id === 'canSnR');
  const r2 = LE.move(r.layout, r.sel, -27.5, 20, { mirror: true }), tw = r2.layout.pieces.filter((p) => p.kind === 'cyl' && near(p.x, -27.5) && near(p.y, -20));
  check('move + mirror off the 50: it gets a twin on the other half again', r2.layout.pieces.length === L0.pieces.length && tw.length === 1 && LE.twinOf(r2.layout, r2.sel) >= 0 && LE.check(F, r2.layout).ok, tw);
  const r3 = LE.move(L0, i, -27.5, 1.2, { mirror: false });
  check('move onto the 50 with the mirror off: the twin stays', r3.layout.pieces.length === L0.pieces.length && byId(r3.layout, 'canSnL'));
}
{ // turning
  const L0 = clone(SUNOL), i = idx(L0, 'towerR4'), r0 = byId(L0, 'towerR4').rot;
  const r = LE.rotate(L0, i, 15, { mirror: true }), p = byId(r.layout, 'towerR4'), t = byId(r.layout, 'towerL4') || r.layout.pieces[LE.twinOf(r.layout, i)];
  check('rotate +15: the piece turns 15 degrees', rotEq(p.rot, r0 + 15), [r0, p.rot]);
  check('rotate + mirror: the twin turns the mirror way (180 - rot)', !!t && rotEq(t.rot, 180 - p.rot), t && t.rot);
  let q = L0; for (let k = 0; k < 4; k++) q = LE.rotate(q, i, 90, { mirror: true }).layout;
  check('four quarter turns put it (and its twin) back as it was', rotEq(byId(q, 'towerR4').rot, r0) && JSON.stringify(q.pieces.map((x) => [x.id, Math.round(((x.rot % 360) + 360) % 360)])) === JSON.stringify(L0.pieces.map((x) => [x.id, Math.round(((x.rot % 360) + 360) % 360)])));
  const rm = LE.rotate(L0, i, -15, { mirror: false });
  check('rotate -15 with the mirror off: only the piece turns', rotEq(byId(rm.layout, 'towerR4').rot, r0 - 15) && JSON.stringify(rm.layout.pieces.filter((x) => x.id !== 'towerR4')) === JSON.stringify(L0.pieces.filter((x) => x.id !== 'towerR4')));
  const ti = idx(L0, 'snkTube8'), rt = LE.rotate(L0, ti, 90, { mirror: true }), tb = rt.layout.pieces[ti], tt = rt.layout.pieces[LE.twinOf(rt.layout, ti)];
  const ends = [tb.p1, tb.p2].map((e) => e.join()).sort().join(' ');
  check('a snake tube turns about its middle: its two ends go round (a quarter turn lays it across)', ends === '-37.5,55 -52.5,55', ends);
  check('... and its twin\'s ends are the mirror of them', !!tt && near(tt.p1[0], tb.p1[0]) && near(tt.p1[1], -tb.p1[1]) && near(tt.p2[1], -tb.p2[1]), tt);
  F.load(rt.layout); const fp = F.BUNKERS.find((b) => b.index === ti);
  check('... and field.js draws it across the field now (its footprint is 15 ft wide)', fp && Math.max(...fp.pts.map((q) => q[0])) - Math.min(...fp.pts.map((q) => q[0])) > 14);
}
{ // adding
  const L0 = clone(SUNOL);
  check('every piece the editor can add is a kind and look field.js knows', LE.PRESETS.every((P) => { const r = LE.add({ format: 'truesize', name: 'x', width: 120, length: 190, pieces: [] }, P.key, 10, 30, { mirror: false }); return r.layout.pieces.length === 1 && F.validate(r.layout).pieces.length === 1 && F.validate(r.layout).pieces[0].app === P.app; }));
  const r = LE.add(L0, 'can', 10.2, 40.1, { mirror: true }), a = r.layout.pieces[r.sel], b = r.layout.pieces[r.layout.pieces.length - 1];
  check('add + mirror: the piece and its twin', r.layout.pieces.length === L0.pieces.length + 2 && a.kind === 'cyl' && a.x === 10 && a.y === 40 && near(b.x, 10) && near(b.y, -40) && a.id !== b.id);
  const nm = LE.names(F, r.layout);
  check('add: the new piece is named like any other (and its twin "their ...")', !!nm[r.sel] && nm[r.layout.pieces.length - 1] === 'their ' + nm[r.sel], [nm[r.sel], nm[r.layout.pieces.length - 1]]);
  check('add: the map still passes check()', LE.check(F, r.layout).ok, LE.check(F, r.layout).problems);
  const r2 = LE.add(L0, 'temple', -20, 1, { mirror: true });
  check('add + mirror on the 50: one piece, at y = 0', r2.layout.pieces.length === L0.pieces.length + 1 && r2.layout.pieces[r2.sel].y === 0);
  const r3 = LE.add(L0, 'tube', 0, 30, { mirror: false }), tu = r3.layout.pieces[r3.sel];
  check('add a snake tube: 10 ft long, its ends along the field', tu.kind === 'tube' && near(Math.hypot(tu.p2[0] - tu.p1[0], tu.p2[1] - tu.p1[1]), 10) && LE.check(F, r3.layout).ok);
  const full = clone(L0); while (full.pieces.length < 159) full.pieces.push(Object.assign(clone(byId(L0, 'canR1')), { id: 'f' + full.pieces.length }));
  const r4 = LE.add(full, 'can', 0, 30, { mirror: true });
  check('add + mirror with room for one only: refused, with a plain message', r4.sel === -1 && /at most 160/.test(r4.error || '') && r4.layout.pieces.length === 159, r4.error);
}
{ // deleting, naming
  const L0 = clone(MAUI), i = idx(L0, 'barTombR');
  const r = LE.del(L0, i, { mirror: true });
  check('delete + mirror: the piece and its twin go', r.layout.pieces.length === L0.pieces.length - 2 && !byId(r.layout, 'barTombR') && !byId(r.layout, 'barTombL'));
  const r2 = LE.del(L0, i, { mirror: false });
  check('delete, mirror off: only that piece', r2.layout.pieces.length === L0.pieces.length - 1 && !!byId(r2.layout, 'barTombL'));
  const r3 = LE.label(L0, i, 'tomb', { mirror: true }), nm = LE.names(F, r3.layout);
  check('name a piece: both halves take it ("TOMB", "their TOMB")', nm[i] === 'TOMB' && nm[idx(L0, 'barTombL')] === 'their TOMB' && LE.check(F, r3.layout).ok, [nm[i], nm[idx(L0, 'barTombL')]]);
  const c1 = LE.check(F, LE.label(L0, i, 'a very long name', { mirror: true }).layout);
  check('a name over 12 letters is refused with a plain message', !c1.ok && /too long: at most 12/.test(c1.problems[0]), c1.problems);
  const c2 = LE.check(F, LE.label(L0, i, 'tomb!', { mirror: true }).layout);
  check('a name with other characters is refused', !c2.ok && /capital letters, digits and spaces/.test(c2.problems[0]), c2.problems);
  const c3 = LE.check(F, LE.label(L0, i, 'their d2', { mirror: false }).layout);
  check('a name the app uses ("THEIR ...", "BASE") is refused', !c3.ok && /taken by the app/.test(c3.problems[0]), c3.problems);
}
{ // check() before saving
  const ok = LE.check(F, LE.move(MAUI, idx(MAUI, 'doritoR4'), 38, 58, { mirror: true }).layout);
  check('check(): an edited map is ok, keeps format truesize, and is what validateTS gives', ok.ok && ok.layout.format === 'truesize' && JSON.stringify(ok.layout) === JSON.stringify(F.validate(ok.layout)));
  const off = clone(MAUI); off.pieces[0].x = 80;
  check('check(): a piece off the field is refused (validateTS would quietly pull it back)', !LE.check(F, off).ok && /off the field/.test(LE.check(F, off).problems.join()), LE.check(F, off).problems);
  const junk = clone(MAUI); junk.pieces.push({ id: 'x', kind: 'castle', x: 0, y: 10 });
  check('check(): a piece of an unknown kind is refused', !LE.check(F, junk).ok && /not a kind of bunker/.test(LE.check(F, junk).problems.join()));
  const tube = clone(MAUI); delete byId(tube, 'snkR3').p2;
  check('check(): a snake tube without its ends is refused', !LE.check(F, tube).ok && /two ends/.test(LE.check(F, tube).problems.join()));
  const many = clone(MAUI); while (many.pieces.length < 161) many.pieces.push(Object.assign(clone(byId(MAUI, 'canR')), { id: 'm' + many.pieces.length }));
  check('check(): more than 160 pieces is refused', !LE.check(F, many).ok && /Too many pieces: 161/.test(LE.check(F, many).problems.join()));
  check('check(): an empty map is refused', !LE.check(F, Object.assign(clone(MAUI), { pieces: [] })).ok);
  check('check(): an old-format map is not a true-size map', !LE.check(F, F.TEMPLATE).ok && /not a true-size/.test(LE.check(F, F.TEMPLATE).problems[0]));
  const dup = clone(MAUI); dup.pieces[1].id = dup.pieces[0].id;
  check('check(): two pieces with one id are refused', !LE.check(F, dup).ok);
  F.load(MAUI);
  const h = LE.hit(F, 0, 77.5), h2 = LE.hit(F, -40, 41), h3 = LE.hit(F, 10, -70);
  check('hit(): a tap on a bunker picks it, a tap on a snake picks the tube, open field picks nothing', MAUI.pieces[h].id === 'tallPinkR' && MAUI.pieces[h2].kind === 'tube' && h3 === -1, [h, h2, h3]);
  const hb = LE.hit(F, -44.86, 35);
  check('hit(): a bunker that sits on a snake wins over the snake', MAUI.pieces[hb].id === 'bagSnR', MAUI.pieces[hb] && MAUI.pieces[hb].id);
}

// ======================================================================================================================
// A server.js of our own, on a free port.
let PORT = 0, proc = null;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-editor-ts-')), DATA = path.join(TMP, 'rooms.json');
function freePort() { return new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }); }
function portOpen(port) { return new Promise((ok) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); }); }
async function startServer() {
  if (!PORT) PORT = await freePort();
  proc = spawn('node', [path.join(ROOT, 'server.js')], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: DATA }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { if (await portOpen(PORT)) return; await sleep(50); }
  throw new Error('server.js did not start on port ' + PORT);
}
async function stopServer() { if (proc) { const p = proc; proc = null; const gone = new Promise((r) => p.on('exit', r)); p.kill('SIGTERM'); await gone; } }
process.on('exit', () => { try { proc && proc.kill(); } catch (_) {} });
function request(method, url, body) {
  return new Promise((ok, no) => {
    const data = body == null ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: PORT, path: url, method, agent: false, headers: data == null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let t = ''; res.setEncoding('utf8'); res.on('data', (c) => { t += c; }); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (_) {} ok({ status: res.statusCode, text: t, json: j }); });
    });
    req.on('error', no); if (data != null) req.write(data); req.end();
  });
}
const getLayout = async (room) => (await request('GET', '/layout?room=' + room)).json.layout;
const OLD = (name) => ({ name: name || 'old v0.5 map', width: 120, length: 150, pieces: [{ type: 'can', x: 0, y: 50 }, { type: 'dorito', x: 40, y: 30, rot: 0 }] });

// ---------- a small fake page for layout.html's own script ----------
function makeEditor(room, answers) {
  const els = {}, ls = answers.storage || {}, asked = [];
  function el(id, tag) {
    const cls = new Set(), attrs = {}, l = {};
    const e = { id, tagName: (tag || 'div').toUpperCase(), children: [], style: {}, dataset: {}, value: '', hidden: false, textContent: '', clientWidth: 520,
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); }, contains: (c) => cls.has(c) },
      setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: (k) => (k in attrs ? attrs[k] : null), appendChild(c) { this.children.push(c); return c; },
      addEventListener: (t, f) => { (l[t] = l[t] || []).push(f); }, fire: (t, ev) => (l[t] || []).forEach((f) => f.call(e, ev || {})),
      click() { e.fire('click', {}); }, focus() {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 520, height: 800 }),
      getContext: () => new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ width: 10 })), set: (o, k, v) => { o[k] = v; return true; } }) };
    Object.defineProperty(e, 'textContent', { get() { return e._t || ''; }, set(v) { e._t = String(v); if (v === '') e.children = []; } });
    return e;
  }
  const doc = { getElementById: (id) => els[id] || (els[id] = el(id, id === 'map' ? 'canvas' : 'div')), createElement: (t) => el('', t),
    querySelectorAll: (sel) => (sel === '#pal button' ? doc.getElementById('pal').children : []) };
  const base = 'http://127.0.0.1:' + PORT + '/';
  const win = { document: doc, location: { search: '?room=' + room }, URLSearchParams, JSON, Math, Promise, console, devicePixelRatio: 1, navigator: {},
    localStorage: { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } },
    addEventListener() {}, confirm: (q) => { asked.push(q); return answers.confirm ? answers.confirm(q) : true; }, prompt: (q, d) => (answers.prompt ? answers.prompt(q, d) : d),
    fetch: (u, o) => fetch(new URL(u, base), o), setTimeout, clearTimeout };
  win.window = win;
  const ctx = vm.createContext(win), html = fs.readFileSync(path.join(PUB, 'layout.html'), 'utf8');
  [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].forEach((m) => vm.runInContext(fs.readFileSync(path.join(PUB, m[1]), 'utf8'), ctx, { filename: m[1] }));
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => vm.runInContext(m[1], ctx, { filename: 'layout.html#' + i }));
  const FF = win.FIELD;
  // A finger on the field at (x, y) feet: the editor's own sizes (22 px margin, the canvas 520 px wide).
  function at(x, y) { const sc = (520 - 44) / FF.WIDTH; return { clientX: 22 + (x + FF.WIDTH / 2) * sc, clientY: 22 + (y + FF.LENGTH / 2) * sc, pointerId: 1 }; }
  const cv = doc.getElementById('map');
  return { win, els: (id) => doc.getElementById(id), ls, asked, F: FF, st: () => win.__editor(), status: () => doc.getElementById('status').textContent,
    tap: (x, y) => { cv.fire('pointerdown', at(x, y)); cv.fire('pointerup', at(x, y)); },
    dragTo: (x0, y0, x1, y1) => { cv.fire('pointerdown', at(x0, y0)); cv.fire('pointermove', at((x0 + x1) / 2, (y0 + y1) / 2)); cv.fire('pointermove', at(x1, y1)); cv.fire('pointerup', at(x1, y1)); },
    tool: (key) => { const b = doc.getElementById('pal').children.find((c) => c.dataset.t === key); if (b) b.click(); return !!b; },
    press: (id) => doc.getElementById(id).click(), L: () => win.FIELD.layout };
}
async function settle(ms) { await sleep(ms || 250); }

(async () => {
  await startServer();
  // ====================================================================================================================
  section('2. layout.html (its own script, in a fake page, against the real server)');
  {
    // the HUD gives a field's room the field's own map, marked builtin
    await request('POST', '/layout?room=maui', { layout: Object.assign(clone(FIELDS.maui.layout), { builtin: 'maui' }) });
    const E = makeEditor('maui', {}); await settle();
    let s = E.st();
    check('editor, room maui: opens the room\'s true-size map, in true-size mode', s.ts && s.pieces === 56 && E.F.TRUESIZE === true && E.F.NAME.startsWith('Maui speedball'), s);
    check('... the true-size palette is shown (doritos, temples, cans, snake tubes ...), mirror on', E.els('pal').children.length === LE.PRESETS.length + 1 && s.mirror && !E.els('mirror').classList.contains('hidden') && E.els('mid').classList.contains('hidden'));
    check('... the callout names are listed (nameTS): HOME, S1, D2, CENTER ...', /HOME · S1 · D1 · MAYA 1 · D2/.test(E.els('names').textContent) && /CENTER/.test(E.els('names').textContent), E.els('names').textContent.slice(0, 80));
    check('... and drawn at true size: field.js holds the true-size bunkers (56 footprints)', E.F.BUNKERS.length === 56 && E.F.BUNKERS.every((b) => b.ts));
    // drag D2 (doritoR4, 40, 60) to (37, 56)
    E.dragTo(40, 60, 37, 56); s = E.st();
    let p = E.L().pieces.find((q) => q.id === 'doritoR4'), t = E.L().pieces.find((q) => q.id === 'doritoL4');
    check('drag D2 3 ft left, 4 ft up: it moves, and its twin their D2 moves the mirror way', p.x === 37 && p.y === 56 && near(t.x, 37) && near(t.y, -56) && s.dirty, [p, t]);
    check('... the selected bunker shows its callout name and its twin\'s', /^D2 · Dorito at 37, 56 ft/.test(E.els('selName').textContent) && /twin: their D2/.test(E.els('selName').textContent), E.els('selName').textContent);
    E.press('rotR'); E.press('q90L');
    p = E.L().pieces.find((q) => q.id === 'doritoR4'); t = E.L().pieces.find((q) => q.id === 'doritoL4');
    check('turn +15 then a quarter turn back: -75 degrees, the twin the mirror way', rotEq(p.rot, -75) && rotEq(t.rot, 255), [p.rot, t.rot]);
    E.press('mirror');
    check('mirror can be turned off', E.st().mirror === false && /off/.test(E.els('mirror').textContent));
    E.dragTo(37, 56, 36, 56);
    check('... and then a drag moves only the piece', E.L().pieces.find((q) => q.id === 'doritoR4').x === 36 && near(E.L().pieces.find((q) => q.id === 'doritoL4').x, 37));
    E.press('mirror');
    E.tool('can'); E.tap(-10, 45);
    check('add a can at (-10, 45) with the mirror: two more pieces', E.st().pieces === 58 && E.L().pieces.some((q) => q.kind === 'cyl' && q.x === -10 && q.y === -45));
    E.tool('move'); E.tap(-10, 45); E.press('del');
    check('select it and Delete: both go again', E.st().pieces === 56 && E.st().sel === -1);
    E.tap(0, 77.5);
    E.win.prompt = () => 'my very long home name'; E.press('label');
    check('a name over 12 letters: refused at once, in plain words, and not cut short', E.els('status').classList.contains('bad') && /^Not changed: The name .* too long: at most 12/.test(E.status()) && !E.L().pieces.find((q) => q.id === 'tallPinkR').label, E.status());
    E.win.prompt = () => 'base'; E.press('label');
    check('a name the app uses (BASE): refused', /^Not changed: .*taken by the app/.test(E.status()) && !E.L().pieces.find((q) => q.id === 'tallPinkR').label, E.status());
    E.els('w').value = '60'; E.els('w').fire('change');
    check('a field narrower than its bunkers: refused (field.js would quietly pull them in)', /^Not changed: .*off the field/.test(E.status()) && E.L().width === 112 && E.els('w').value === 112, E.status());
    const keep = JSON.stringify(E.L());
    E.press('clear'); E.press('save'); await settle();
    check('an empty map: Save refuses it ("Not saved: ...") and sends nothing', /^Not saved: The map has no bunkers/.test(E.status()) && (await getLayout('maui')).builtin === 'maui', E.status());
    E.press('importBtn'); E.els('json').value = keep; E.press('loadJson');
    check('pasting the map back (true-size JSON) restores it', E.st().ts && E.st().pieces === 56);
    E.press('importBtn'); { const bad = JSON.parse(keep); bad.pieces[0].x = 500; E.els('json').value = JSON.stringify(bad); } E.press('loadJson');
    check('pasting a true-size map with a piece off the field: refused, nothing changes', /^Not loaded: .*off the field/.test(E.status()) && E.L().pieces[0].x === 0, E.status());
    E.asked.length = 0;
    E.tap(0, 77.5); E.win.prompt = () => 'pink'; E.press('label');
    E.press('save'); await settle();
    const srv = await getLayout('maui');
    check('a valid edit: Save sends it as format truesize, and the room has it', E.status() === 'saved to room maui' && LE.isTS(srv) && !srv.builtin && srv.pieces.find((q) => q.id === 'doritoR4').x === 36 && srv.pieces.find((q) => q.id === 'tallPinkR').label === 'PINK', E.status());
    check('... what was sent is exactly what field.js validateTS makes of it', JSON.stringify(F.validate(srv)) === JSON.stringify(Object.assign({}, srv, { savedAt: undefined, format: 'truesize' }, F.validate(srv))) && F.validate(srv).pieces.length === srv.pieces.length);
    check('... this phone keeps a copy with the time the server saved it', (() => { const c = JSON.parse(E.ls['shud.layout.maui']); return LE.isTS(c) && c.savedAt === srv.savedAt; })());
    check('no confirm was needed for a true-size save', E.asked.length === 0, E.asked);

    // the same editor: paste an old-format map and save it
    E.press('importBtn'); E.els('json').value = JSON.stringify(OLD('pasted v0.5')); E.press('loadJson');
    check('paste an old-format map: the editor goes to the old mode and warns that saving replaces the true-size map', !E.st().ts && /would replace this room.s true-size map/.test(E.status()), E.status());
    E.win.confirm = (q) => { E.asked.push(q); return false; };
    E.press('save'); await settle();
    check('Save, and No to "Replace the true-size map?": nothing is sent, the room keeps its true-size map', /Replace the true-size map\?/.test(E.asked[0] || '') && LE.isTS(await getLayout('maui')) && /keeps its true-size map/.test(E.status()), [E.asked, E.status()]);
    E.win.confirm = (q) => { E.asked.push(q); return true; };
    E.press('save'); await settle();
    const rep = await getLayout('maui');
    check('Save, and Yes: it is saved, marked as a replacement (over: truesize)', !LE.isTS(rep) && rep.over === 'truesize' && rep.name === 'pasted v0.5' && E.status() === 'saved to room maui', [rep && rep.over, E.status()]);
    // put the true-size map back for the next checks
    E.press('template'); E.press('save'); await settle();
    check('"Use MAUI map" (asked) + Save puts the true-size map back, Save asks nothing', LE.isTS(await getLayout('maui')) && E.asked.length === 3 && /MAUI map from the app/.test(E.asked[2]), E.asked);
  }
  {
    // an old-format map from v0.5 in the room's data file / on this phone
    await request('POST', '/layout?room=sunol', { layout: OLD('v0.5 sunol'), replace: true });       // pretend: the old map on disk...
    const d = await getLayout('sunol'); delete d.over;                                                // ...without the mark (as v0.5 left it)
    await stopServer(); const disk = JSON.parse(fs.readFileSync(DATA, 'utf8')); disk.sunol.layout = d; fs.writeFileSync(DATA, JSON.stringify(disk)); await startServer();
    const E = makeEditor('sunol', { storage: { 'shud.layout.sunol': JSON.stringify(Object.assign(OLD('phone copy'), { savedAt: Date.now() + 60000 })), 'shud.layout.sunol.draft': JSON.stringify(OLD('draft')) } });
    await settle();
    check('editor, room sunol with a v0.5 map on the server and on this phone: opens the true-size SUNOL map instead', E.st().ts && E.F.NAME.startsWith('Sunol speedball') && E.st().pieces === 55, E.st());
    check('... says why, and does not offer the old draft', /old-format \(v0\.5\) map.*true-size SUNOL map/.test(E.status()) && E.asked.length === 0, [E.status(), E.asked]);
    E.press('save'); await settle();
    check('... Save puts the true-size map in the room', LE.isTS(await getLayout('sunol')) && E.status() === 'saved to room sunol');
  }
  {
    // a room not named after a field, holding an old-format map: shown, with a note; saving it asks first
    await request('POST', '/layout?room=friday', { layout: OLD('friday old') });
    const E = makeEditor('friday', {}); await settle();
    check('editor, another room with an unmarked old-format map: opens it, says the HUD shows the true-size map instead', !E.st().ts && /HUD shows the field.s true-size map/.test(E.status()), E.status());
    E.press('save'); await settle();
    check('... Save asks first, and saves it as a replacement', E.asked.length === 1 && (await getLayout('friday')).over === 'truesize');
  }

  // ====================================================================================================================
  section('3. server.js: no old-format layout over a true-size one');
  {
    let r = await request('POST', '/layout?room=ts1', { layout: clone(FIELDS.maui.layout) });
    check('a true-size layout is saved (200)', r.status === 200);
    r = await request('POST', '/layout?room=ts1', { layout: OLD() });
    check('an old-format layout over it: refused, 409, with a plain reason', r.status === 409 && /true-size map/.test(r.text), [r.status, r.text]);
    check('... and the room still has the true-size map', LE.isTS(await getLayout('ts1')));
    r = await request('POST', '/layout?room=ts1', { layout: Object.assign(OLD(), { savedAt: Date.now() + 5000 }), restore: true });
    check('an old phone copy put back ({restore}) over it: refused too', r.status === 409 && LE.isTS(await getLayout('ts1')), r.status);
    r = await request('POST', '/layout?room=ts1', { layout: Object.assign(OLD(), { builtin: 'maui' }) });
    check('an old page\'s "builtin" copy of the v0.5 map over it: refused too', r.status === 409 && LE.isTS(await getLayout('ts1')), r.status);
    r = await request('POST', '/layout?room=ts1', { layout: OLD('on purpose'), replace: true });
    let m = await getLayout('ts1');
    check('an old-format layout saved as a replacement ({replace: true}): taken, marked over: truesize', r.status === 200 && m.name === 'on purpose' && m.over === 'truesize', m);
    r = await request('POST', '/layout?room=ts1', { layout: OLD('edit of it') });
    m = await getLayout('ts1');
    check('an old-format edit of that replacement: taken, and keeps the mark', r.status === 200 && m.name === 'edit of it' && m.over === 'truesize', m);
    r = await request('POST', '/layout?room=ts1', { layout: Object.assign(clone(FIELDS.maui.layout), { over: 'truesize' }) });
    m = await getLayout('ts1');
    check('a true-size layout over it: taken (true-size always is), without the mark', r.status === 200 && LE.isTS(m) && m.over === undefined);
    r = await request('POST', '/layout?room=ts1', { layout: Object.assign(OLD('stale replacement copy'), { over: 'truesize', savedAt: 5 }), restore: true });
    check('an older phone copy of a replacement put back over a newer true-size map: refused (the newer one wins)', r.status === 409 && LE.isTS(await getLayout('ts1')), r.status);

    r = await request('POST', '/layout?room=maui2', { layout: OLD() });
    check('a room with no map yet and not a field\'s: an old-format layout is taken as before', r.status === 200);
    for (const room of ['sunol', 'maui']) {
      await request('POST', '/layout?room=' + room, { layout: clone(FIELDS[room].layout) });
    }
    await stopServer(); { const disk = JSON.parse(fs.readFileSync(DATA, 'utf8')); delete disk.sunol; fs.writeFileSync(DATA, JSON.stringify(disk)); } await startServer();
    r = await request('POST', '/layout?room=sunol', { layout: OLD() });
    check('room sunol with no map at all (a field\'s room): an old-format layout is refused', r.status === 409 && (await getLayout('sunol')) === null, r.status);
    r = await request('POST', '/layout?room=sunol', { layout: OLD(), restore: true });
    check('... also when put back from a phone ({restore})', r.status === 409);
    r = await request('POST', '/layout?room=maui', { layout: OLD() });
    check('after a restart the saved true-size map is still protected', r.status === 409 && LE.isTS(await getLayout('maui')), r.status);

    const bad = clone(FIELDS.sunol.layout); bad.pieces.push({ id: 'x', kind: 'castle', x: 0, y: 10 });
    r = await request('POST', '/layout?room=ts2', { layout: bad });
    check('a true-size layout with a piece validateTS would drop: refused, 400', r.status === 400 && (await getLayout('ts2')) === null, [r.status, r.text]);
    const many = clone(FIELDS.sunol.layout); while (many.pieces.length < 161) many.pieces.push({ id: 'c' + many.pieces.length, kind: 'cyl', app: 'can', x: 0, y: 10, diam: 3 });
    r = await request('POST', '/layout?room=ts2', { layout: many });
    check('a true-size layout of 161 pieces: refused, 400', r.status === 400, r.status);

    // the server's callouts go by a saved true-size edit: move their D2 on maui and call it
    const ed = LE.move(F.validate(FIELDS.maui.layout), idx(MAUI, 'doritoR4'), 36, 56, { mirror: true }).layout;
    r = await request('POST', '/layout?room=calls', { layout: LE.check(F, ed).layout });
    r = await request('POST', '/state?room=calls', { call: { events: [{ t: 'enemy', spot: 'their D2' }] } });
    const st = (await request('GET', '/state?room=calls')).json.state, mk = st && st.players && st.players[0];
    F.load(ed); const sp = F.SPOTS.find((q) => q.name === 'their D2');
    check('a callout in a room with a saved true-size edit is placed where the EDIT has the bunker', r.status === 204 && mk && mk.x === sp.x && mk.y === sp.y && near(sp.x, 36), [r.status, mk, sp]);
  }

  // ====================================================================================================================
  section('4. hud.html: which map is on the lens');
  let make = null;
  try { require.resolve('@napi-rs/canvas'); make = require(path.join(__dirname, 'lens_harness', 'fakedom.js')); } catch (_) { make = null; }
  const HUD_CHECKS = ['an old-format room map is ignored for a true-size field', 'the field\'s map is given to the room in its place',
    'a deliberately saved true-size edit is used', 'an old-format map marked as a replacement is used', 'an old-format copy kept on the glasses is ignored, and removed'];
  if (!make) HUD_CHECKS.forEach((n) => skip('hud: ' + n, 'needs @napi-rs/canvas: run with NODE_PATH=/home/user/hudtest/node_modules'));
  else {
    async function hud(room, storage) {
      const p = make(PUB, '?room=' + room);
      if (storage) Object.assign(p.win.localStorage._s, storage);
      await p.advance(300); p.els.fields.children[0].click(); await p.advance(1200);
      return p;
    }
    const sent = (p) => p.fetchLog.filter((f) => /^layout/.test(f[0]) && f[1]).map((f) => JSON.parse(f[1]));
    let p = await hud('maui');
    p.ess[0].emit('layout', { layout: Object.assign(OLD('v0.5 room map'), { savedAt: 5 }) }); await p.advance(300);
    let h = p.win.__hud();
    check('hud: ' + HUD_CHECKS[0], h.field === 'maui' && h.layoutFrom === 'field' && /true-size/.test(h.layout), [h.layoutFrom, h.layout]);
    check('hud: ' + HUD_CHECKS[1], sent(p).some((m) => LE.isTS(m.layout) && m.layout.builtin === 'maui'), sent(p).map((m) => m.layout && m.layout.name));
    const ed = LE.check(F, LE.move(F.validate(FIELDS.maui.layout), idx(MAUI, 'doritoR4'), 36, 56, { mirror: true }).layout).layout;
    ed.name = 'Maui edited on site'; ed.savedAt = Date.now() + 1000;
    p.ess[0].emit('layout', { layout: ed }); await p.advance(300); h = p.win.__hud();
    const d2 = p.win.FIELD.SPOTS.find((q) => q.name === 'D2');
    check('hud: ' + HUD_CHECKS[2], h.layoutFrom === 'room' && h.layout === 'Maui edited on site' && d2 && near(d2.x, 36), [h.layoutFrom, h.layout, d2]);
    p.ess[0].emit('layout', { layout: Object.assign(OLD('replacement'), { over: 'truesize', savedAt: Date.now() + 2000 }) }); await p.advance(300); h = p.win.__hud();
    check('hud: ' + HUD_CHECKS[3], h.layoutFrom === 'room' && h.layout === 'replacement', [h.layoutFrom, h.layout]);
    p = await hud('maui', { 'shud.layout.maui': JSON.stringify(Object.assign(OLD('kept on the glasses'), { savedAt: Date.now() + 99999 })) });
    p.ess[0].emit('layout', { layout: Object.assign(clone(FIELDS.maui.layout), { builtin: 'maui', savedAt: 5 }) }); await p.advance(300); h = p.win.__hud();
    check('hud: ' + HUD_CHECKS[4], h.layoutFrom === 'field' && !('shud.layout.maui' in p.win.localStorage._s) && !sent(p).some((m) => !LE.isTS(m.layout)), [h.layoutFrom, Object.keys(p.win.localStorage._s)]);
  }

  await stopServer();
  console.log('\nTOTAL ' + pass + ' / ' + total);
  process.exit(pass === total ? 0 : 1);
})().catch((e) => { console.error(e); try { proc && proc.kill(); } catch (_) {} process.exit(1); });
