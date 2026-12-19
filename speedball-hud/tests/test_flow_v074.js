/* v0.7.4 flow fixes (public/flow.js, and the outs line of hud.html's flowPlayers). node tests/test_flow_v074.js
   Review items 11-14 (agentC's repro_flow.js, kept as tests/gpssim/repro_flow.js, printed them; these check them):
   11. a spotless "one out" / "one down" takes the least likely enemy guess of this point
   12. "their home is out" takes the guess AT their home (v0.7 took the least likely one, the home guess stayed)
   13. before the horn (negative point time) no guesses; n = 0 and a called count of 0 are respected
   14. the lens counts only the outs of this point (v0.7 kept outs of every point) */
'use strict';
const path = require('path'), Module = require('module');
const PUB = path.join(__dirname, '..', 'public');
global.window = global.window || {};
require(path.join(PUB, 'field.js'));
const F = global.window.FIELD, FIELDS = require(path.join(PUB, 'fields.js')), FLOW = require(path.join(PUB, 'flow.js'));
const DATA = require(path.join(PUB, 'flowdata.js')), C = require(path.join(PUB, 'callouts.js'));
let total = 0, fails = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }

for (const fid of ['maui', 'sunol']) {
  F.load(FIELDS[fid].layout);
  const base = F.SPOTS.find((s) => s.name === 'BASE');
  const g0 = (o) => FLOW.guess(DATA, F, Object.assign({ fieldId: fid, sec: 20, profile: 'rec', n: 5, players: [], me: base }, o || {}));
  const r0 = g0(), low = r0.them.slice().sort((a, b) => a.w - b.w || (a.spot < b.spot ? 1 : -1))[0];
  // 11. spotless outs
  const r1 = g0({ outs: { them: 1 } });
  check(fid + ': 11. a spotless enemy out ("one out", outs.them = 1): 4 enemy guesses, the least likely (' + low.spot + ') is the one gone',
    r1.them.length === 4 && !r1.them.some((q) => q.spot === low.spot) && r0.them.filter((q) => q.spot !== low.spot).every((q) => r1.them.some((z) => z.spot === q.spot)), r1.them.map((q) => q.spot));
  const r1b = g0({ players: [{ id: 'x', team: 'them', out: true }] });
  check(fid + ': 11. ...the same for an out mark with no spot', JSON.stringify(r1b.them.map((q) => q.spot)) === JSON.stringify(r1.them.map((q) => q.spot)), r1b.them.map((q) => q.spot));
  check(fid + ': 11. two spotless outs: 3 enemy guesses; a spotless teammate out: 3 teammate guesses', g0({ outs: { them: 2 } }).them.length === 3 && g0({ outs: { us: 1 } }).us.length === 3);
  check(fid + ': 11. a called count wins over the spotless outs (count 4 after "one out": 4, not 3)', g0({ outs: { them: 1 }, alive: { them: 4 } }).them.length === 4);
  // what the callouts give for "one out" today: a spotless out event, and no trace in the state unless a count was called
  const st0 = { players: [] }, ev = C.parse('one out', { F, now: 1e6, state: st0 }).events, st1 = C.apply(st0, ev, 1e6);
  check(fid + ': 11. (callouts) "one out" is a spotless enemy out event', ev.length === 1 && ev[0].t === 'out' && ev[0].team === 'them' && !ev[0].spot, ev);
  console.log('      note: callouts.apply leaves no trace of a spotless out when no count was called (state ' + JSON.stringify(st1) + '): the HUD must pass outs to FLOW.guess');
  // 12. an out at a spot
  for (const sp of [r0.them[0].spot, low.spot]) {
    const words = sp.replace(/^their /, '').toLowerCase();
    const ev2 = C.parse('their ' + words + ' is out', { F, now: 1e6, state: { players: [] } }).events, st2 = C.apply({ players: [] }, ev2, 1e6);
    const r2 = g0({ players: st2.players, alive: st2.alive });
    check(fid + ': 12. "their ' + words + ' is out": 4 enemy guesses and none left on ' + sp + ' (the guess at the spot called goes)',
      r2.them.length === 4 && !r2.them.some((q) => q.spot === sp), r2.them.map((q) => q.spot));
  }
  {
    const s = F.SPOTS.find((q) => q.name === r0.them[1].spot);
    const r3 = g0({ players: [{ id: 'o', team: 'them', x: s.x + 3, y: s.y - 2, spot: null, out: true }] });
    check(fid + ': 12. an out a few feet from ' + s.name + ' takes the guess nearest it', r3.them.length === 4 && !r3.them.some((q) => q.spot === s.name), r3.them.map((q) => q.spot));
    const us1 = r0.us.length ? F.SPOTS.find((q) => q.name === r0.us[0].spot) : null;
    if (us1) { const r4 = g0({ players: [{ id: 'm', team: 'us', x: us1.x, y: us1.y, spot: us1.name, out: true }] }); check(fid + ': 12. a teammate out at ' + us1.name + ' takes the teammate guess there', r4.us.length === r0.us.length - 1 && !r4.us.some((q) => q.spot === us1.name), r4.us.map((q) => q.spot)); }
  }
  // 13. time and counts
  check(fid + ': 13. before the horn (sec -20, -0.5): no guesses at all', g0({ sec: -20 }).them.length === 0 && g0({ sec: -20 }).us.length === 0 && g0({ sec: -0.5 }).them.length === 0);
  check(fid + ': 13. at the horn (sec 0) and after: guesses', g0({ sec: 0 }).them.length === 5 && g0({ sec: 30 }).them.length === 5);
  check(fid + ': 13. n = 0: no guesses (v0.7 took it as 5)', g0({ n: 0 }).them.length === 0 && g0({ n: 0 }).us.length === 0);
  check(fid + ': 13. called count us = 0 ("we are all out"): no teammate guesses (v0.7 ignored 0)', g0({ alive: { us: 0 } }).us.length === 0, g0({ alive: { us: 0 } }).us.length);
  check(fid + ': 13. called count them = 0: no enemy guesses', g0({ alive: { them: 0 } }).them.length === 0);
  check(fid + ': 13. a missing n or sec still works as before (5 a side, the 5 s table)', FLOW.guess(DATA, F, { fieldId: fid, players: [], me: base }).them.length === 5);
}

// 14. the lens: an out of an earlier point does not take a guess in this one
(async () => {
  const realLoad = Module._load;
  Module._load = function (req) {
    if (req === '@napi-rs/canvas') {
      const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : (k === 'measureText' ? (t) => ({ width: String(t).length * 8, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3 })
        : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} })
        : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : k === 'getLineDash' ? () => [] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
      return { createCanvas: (w, h) => ({ width: w, height: h, style: {}, getContext: () => ctx, toBuffer: () => Buffer.alloc(0), addEventListener() {} }), GlobalFonts: { registerFromPath() {} } };
    }
    return realLoad.apply(this, arguments);
  };
  const make = require('./lens_harness/fakedom.js');
  for (const fid of ['maui', 'sunol']) {
    const p = make(PUB, '?room=' + fid);
    await p.advance(300);
    const btn = p.els.fields && p.els.fields.children.find((b) => b.dataset && b.dataset.field === fid);
    if (btn) btn._l.click({ preventDefault() {} });
    await p.advance(500);
    const H = p.win.__hud, now = p.clock.t;
    F.load(FIELDS[fid].layout);
    const s1 = F.SPOTS.find((s) => s.name === 'S1');
    const st = (players) => ({ players, me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: now - 12000, lengthSec: 600 }, updatedAt: 1 });
    let d = H.paintAt({ state: st([{ id: 'old', team: 'them', x: 0, y: -40, out: true, outAt: now - 300000, seenAt: now - 300000 }]) });
    check(fid + ' lens: 14. an enemy out from 5 minutes ago (an earlier point) takes no guess: 5 enemy guesses', d.flow && d.flow.them.length === 5, d.flow && d.flow.them.length);
    d = H.paintAt({ state: st([{ id: 'new', team: 'them', x: 0, y: -40, out: true, outAt: now - 2000, seenAt: now - 2000 }]) });
    check(fid + ' lens: 14. an enemy out of this point still takes one: 4 enemy guesses', d.flow && d.flow.them.length === 4, d.flow && d.flow.them.length);
    d = H.paintAt({ state: st([{ id: 'pre', team: 'them', x: 0, y: -40, out: true, outAt: now - 15000, seenAt: now - 15000 }]) });
    check(fid + ' lens: 14. an out called 3 s before the point clock started (within the 5 s slack) still counts', d.flow && d.flow.them.length === 4, d.flow && d.flow.them.length);
    check(fid + ' lens: no paint or module errors', H().paintErrors === 0 && H().modErrors === 0, [H().paintErrors, H().modLast]);
  }
  console.log('\nTOTAL ' + (total - fails) + ' / ' + total + (fails ? '   (' + fails + ' FAILED)' : ''));
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.log('FAIL  the lens checks ran', e && e.stack); process.exitCode = 1; });
