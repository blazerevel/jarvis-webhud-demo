// The v0.6 lens rules, checked on the real page (public/hud.html) drawn in Node: no browser, no glasses.
//     node tests/test_lens_v06.js            (needs @napi-rs/canvas: NODE_PATH, LENS_CANVAS_MODULES or /home/user/hudtest)
//     LENS_OUT=/tmp/v06 node tests/test_lens_v06.js   (also writes every picture it checked)
// Prints one PASS/FAIL line per rule per picture and a TOTAL; exits 1 if anything failed.
//
// Pictures: Maui and Sunol, his side left and right; the demo at 5 moments; a heard callout; live 5 v 5 from a fake
// server; incoming fire; the link lost; his marker on every bunker of his half. Each rule is checked from what the page
// itself drew (every draw call is noted by tests/lens_harness/recorder.js) and, where it is about colour, from pixels.
// Rules (SPEC.md of the Dec 17 export, docs/REVIEW-BRIEF-v0.6.md):
//   nothing overlaps (bunker ink, tubes, marks, his marker, base boxes, words; tests/lens_harness/checklib.js)
//   every word inside the 40 px margin and off the map (the faint 50 aside)
//   every bunker drawn blue (no white or near-white bunker ink or pixel); taller = brighter and not thinner
//   his marker: green arrow, white edge, thin white ring; just behind (below on screen) his bunker, centred on it
//   teammates green, enemies red, small round dots / rings (no diamonds, no cyan), each near a bunker, not in front of it
//   NO LINK only while the link is down; no LIVE word anywhere
//   HEARD + the callout (red for the enemy) + "Ns ago" in the right strip after a callout, none before
//   the field's name at the bottom right; score in the left strip; clock and YOU + spot words in the right strip
//   the map fills the lens height (40..560 within 3 px) at true aspect (within 2 %), centred
//   the drawn bunkers mirror across the centre line; his side right = his side left mirrored left to right
//   red base box at the top, green at the bottom (his team always at the bottom); a faint 50 and a dashed line at the centre
// The checks avoid exact pixel counts and exact word lists, so small additions (a GPS word in the right strip, camera
// "ping" dots and rings) do not break them.
'use strict';
const path = require('path'), fs = require('fs'), Module = require('module');
const ROOT = path.join(__dirname, '..'), PUB = process.env.LENS_PUB || path.join(ROOT, 'public'), H = path.join(__dirname, 'lens_harness');   // LENS_PUB: another copy of public/ (planted bugs)

let passed = 0, total = 0;
function check(name, ok, detail) {
  total++; if (ok) passed++;
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined && detail !== '' ? '  ' + String(detail).slice(0, 300) : ''));
}
function done() { console.log('TOTAL ' + passed + ' / ' + total); process.exit(passed === total && total > 0 ? 0 : 1); }

// ---------- the canvas package (not a dependency of the HUD: it lives in a scratch folder) ----------
(function findCanvas() {
  const tries = [process.env.LENS_CANVAS_MODULES, '/home/user/hudtest/node_modules', path.join(ROOT, 'node_modules')].filter(Boolean);
  try { require.resolve('@napi-rs/canvas'); return; } catch (_) {}
  for (const t of tries) if (fs.existsSync(path.join(t, '@napi-rs', 'canvas'))) {
    process.env.NODE_PATH = [t].concat(process.env.NODE_PATH ? [process.env.NODE_PATH] : []).join(path.delimiter);
    Module._initPaths(); return;
  }
})();
let make, lib;
try { make = require(path.join(H, 'fakedom')); lib = require(path.join(H, 'checklib')); require('@napi-rs/canvas'); }
catch (e) { check('the canvas harness loads (needs @napi-rs/canvas; set NODE_PATH or LENS_CANVAS_MODULES)', false, e.message); done(); }
const FIELDS = require(path.join(PUB, 'fields.js'));
const OUT = process.env.LENS_OUT || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const V = require(path.join(H, 'v06rules'))(lib);
const { rgb, isRed, isBlue, isGreen, pathOps, boxC, spotNamed } = V;
// what one page drew at this moment
function shot(p, d, tag, prev) {
  if (OUT) fs.writeFileSync(path.join(OUT, tag.replace(/[^a-z0-9_@]+/gi, '_') + '.png'), p.png());
  const f = p.frame();
  return V.snap({ d, f, img: p.els.hud.getContext('2d').getImageData(0, 0, 600, 600).data,
    lay: f.layerCanvas ? f.layerCanvas.getContext('2d').getImageData(0, 0, 600, 600).data : null, F: p.win.FIELD, tag, prev });
}
const rules = (S, o) => V.rules(S, Object.assign({ fieldName: (FIELDS[o.room] && FIELDS[o.room].name) || '' }, o), check);
const sideMirror = (tag, A, B) => V.sideMirror(tag, A, B, check);

(async () => {
  // ---------- the demo: both fields, both sides, 5 moments, then a heard callout ----------
  for (const room of ['maui', 'sunol']) {
    const firsts = {};
    for (const right of [false, true]) {
      const p = make(PUB, '?auto=demo&room=' + room, { record: true }), Hd = p.win.__hud;
      await p.advance(1500); Hd.side(right);
      const tag = room + (right ? ' right' : ' left');
      check(`${tag}: the side hook puts him at the ${right ? 'right' : 'left'}`, Hd().side === (right ? 'right' : 'left'), Hd().side);
      for (const ph of [2000, 11000, 16000, 22000, 29000]) {
        const S = shot(p, Hd.paintAt({ demoAt: ph }), `${tag} demo@${ph}`);
        if (ph === 2000) firsts[right] = S;
        rules(S, { room, heardNone: true, meSpot: 'D2' });
      }
      for (let i = 0; i < 60 && !Hd.quiet(); i++) await p.advance(250);
      Hd.hear('two snake'); await p.advance(3000);
      rules(shot(p, Hd.paintAt({}), `${tag} heard "two snake"`), { room, heard: { age: 3, enemy: true }, meSpot: 'D2' });
    }
    sideMirror(room, firsts[false], firsts[true]);
  }

  // ---------- live: 5 v 5 from a fake server, incoming, the link lost; his marker on every bunker of his half ----------
  for (const room of ['maui', 'sunol']) for (const right of [false, true]) {
    const p = make(PUB, '?room=' + room, { record: true });
    await p.advance(300);
    const btn = p.els.fields && p.els.fields.children.find(b => b.dataset && b.dataset.field === room);
    check(`${room}: the start page offers the field`, !!btn); if (!btn) continue;
    btn._l.click({ preventDefault() {} });
    await p.advance(500);
    p.win.__hud.side(right);
    const es = p.ess[0], T = () => p.clock.t, F = p.win.FIELD, tag = room + (right ? ' right' : ' left');
    const sp = n => { const s = F.SPOTS.find(x => x.name === n); return s ? { x: s.x, y: s.y, spot: n } : null; };
    const st = (players, extra = {}) => Object.assign({ alive: { us: 5, them: 5 }, point: { startedAt: T() - 20000, lengthSec: 180 }, me: sp('D2'), players }, extra);
    const send = state => es.emit('message', { serverNow: T(), state, spotterAt: T() });
    const beat = async (ms, f) => { for (let i = 0; i < ms; i += 1000) { send(f()); await p.advance(1000); } };
    const mates = [['t1', 'S1'], ['t2', 'HOME'], ['t3', 'HOME'], ['t4', 'D1']].map(([id, n]) => Object.assign({ id, team: 'us' }, sp(n)));
    const five = [['e1', 'their S2'], ['e2', 'their HOME'], ['e3', 'their D1'], ['e4', 'their S1'], ['e5', 'their D3']].map(([id, n]) => Object.assign({ id, team: 'them' }, sp(n)));
    const spots = {}; for (const m of mates.concat(five)) spots[m.id] = m.spot;
    const raw = [{ id: 'e6', team: 'them', x: 10, y: -20 }, { id: 't5', team: 'us', x: -20, y: 30 }];
    const stamp = a => a.map(x => Object.assign({}, x, { seenAt: T() }));
    await beat(3000, () => st(stamp([...mates, ...five, ...raw])));
    rules(shot(p, p.win.__hud.paintAt({}), `${tag} live 5v5`), { room, spots, meSpot: 'D2' });
    await beat(1000, () => st(stamp([...mates, ...five]), { shot: { id: 'e1', at: T() } }));
    let di = p.win.__hud.paintAt({});
    for (let k = 0; k < 20 && di.shot && !di.shot.on; k++) { await p.advance(100); di = p.win.__hud.paintAt({}); }   // the ring blinks: catch it lit
    const inc = shot(p, di, `${tag} incoming`);
    rules(inc, { room, spots, meSpot: 'D2' });
    const incWords = (inc.d.words || []).map(w => w.t).join(' ');
    check(`${tag} incoming: INCOMING shows and the shooter's ring is red`, /INCOMING/.test(incWords) && !!inc.d.shot && inc.d.shot.on && (pathOps(inc.f.main).some(op => op.op === 'stroke' && isRed(rgb(op.style)) && (b => Math.abs((b[2] - b[0]) / 2 - inc.d.shot.r) <= 4 && Math.hypot(boxC(b)[0] - inc.d.shot.x, boxC(b)[1] - inc.d.shot.y) < 2)(lib.bboxOf(op.subs)))), incWords + (inc.d.shot ? ' (ring ' + (inc.d.shot.on ? 'lit' : 'in a blink gap') + ')' : ''));
    // his marker follows him from bunker to bunker: just behind each one of his half. Straight under it, centred, where
    // there is room for it there: a spot 1 to 12 px under the bunker's ink with at least 1 px of air to every other
    // bunker, snake and base box, inside the field (this test looks for one itself). The true-size fields are tight:
    // under many bunkers the next bunker, a snake or the end line is closer than the marker is wide (30 px). There it
    // must still touch nothing, stay inside the field, not sit in front of his bunker, and stay close to it (its edge
    // within 24 px of the bunker's ink). The list of such bunkers is printed.
    const mine = F.SPOTS.filter(s => !/^their\b/i.test(s.name) && s.bi >= 0 && s.y >= 0).map(s => s.name);
    const bad = [], tight = []; let seen = 0;
    const fbOf = f => lib.fieldBox(f) || [132, 40, 468, 560];
    const baseD = (fb, x, y) => Math.min(...[fb[1], fb[3]].map(by => Math.hypot(Math.max(0, Math.abs(x - (fb[0] + fb[2]) / 2) - 10), Math.max(0, Math.abs(y - by) - 5))));
    const clearAt = (shapes, fb, x, y, own, air) => x - lib.ME_R - fb[0] >= air && fb[2] - x - lib.ME_R >= air && y - lib.ME_R - fb[1] >= air && fb[3] - y - lib.ME_R >= air
      && baseD(fb, x, y) >= lib.ME_R + air && shapes.every(z => !z.ops.length || lib.inkD(z, x, y) >= lib.ME_R + (z === own ? 0 : air));
    for (const n of mine) {
      send(st([], { me: sp(n) })); await p.advance(60);
      const d = p.win.__hud.paintAt({}), f = p.frame(), shapes = lib.bunkerShapes(d, f), s = spotNamed(F, n), fb = fbOf(f);
      if (!d.meAt || !s || !shapes || !shapes[s.bi] || !shapes[s.bi].ops.length) { bad.push(`${n}: not drawn`); continue; }
      seen++;
      const [mx, my] = d.meAt, b = shapes[s.bi], bx = d.bunkers[s.bi].x, gap = my - lib.ME_R - b.box[3];
      let room = false; for (let g = 1; g <= 12 && !room; g += 0.5) room = clearAt(shapes, fb, bx, b.box[3] + lib.ME_R + g, b, 1);
      if (room) { if (!(Math.abs(mx - bx) <= 1.5 && gap >= -0.5 && gap <= 12)) bad.push(`${n}: gap ${gap.toFixed(1)} dx ${(mx - bx).toFixed(1)}`); }
      else {
        const off = lib.inkD(b, mx, my) - lib.ME_R;
        tight.push(`${n} (${off.toFixed(1)} px off it${my < d.bunkers[s.bi].y + 0.5 && Math.abs(mx - bx) > 1.5 ? ', beside' : ''})`);
        if (my < d.bunkers[s.bi].y - 0.5 || off > 24 || off < 0) bad.push(`${n}: no room straight under it, and the marker is ${my < d.bunkers[s.bi].y - 0.5 ? 'in front of it' : off.toFixed(1) + ' px off it'}`);
      }
      if (!clearAt(shapes, fb, mx, my, b, 0)) bad.push(`${n}: marker on ${shapes.filter(x => x.ops.length && lib.inkD(x, mx, my) < lib.ME_R).map(x => x.n || 'tube').join(',') || 'the base box or the field edge'}`);
    }
    check(`${tag}: his marker sits just behind each of his ${mine.length} bunkers, touching none`, seen === mine.length && !bad.length, bad.slice(0, 8).join('; '));
    console.log(`      (${tag}: no room straight under ${tight.length} of them: ${tight.join(', ')})`);
    // the link drops: NO LINK, the map and his marker stay
    send(st([], { me: sp('D2') })); await p.advance(60);
    const before = shot(p, p.win.__hud.paintAt({}), `${tag} before the link drops`);
    await p.advance(5500);
    rules(shot(p, p.win.__hud.paintAt({}), `${tag} link lost`, before), { room, offline: true, meSpot: 'D2' });
  }
  done();
})().catch(e => { check('the run finished', false, e && e.stack); done(); });
