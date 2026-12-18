// Camera pings on the lens (v0.6): Maui and Sunol, from both ends, a live game from a fake server with a fake compass
// and fake camera frames (the SSE event 'pings', as server.js sends it). Each picture is checked for overlaps with
// checklib.js, and the camera dots themselves are checked: the right team, behind the right bunker, a callout's bunker
// gets no camera dot, the flash, the fading ring, guesses, nothing without a compass, a new point and an "out" clear
// them, and a lens with no camera looks exactly as before (pixel for pixel against an untouched hud.html, if one is given).
//
//   NODE_PATH=<scratch>/node_modules node tests/lens_harness/checkpings.js [untouched public folder]
//
// Pictures go to tests/lens_harness/pings/. Exit code 1 on any problem.
'use strict';
const make = require('./fakedom'); const fs = require('fs'); const path = require('path');
const chk = require('./checklib');
const pub = path.join(__dirname, '..', '..', 'public'), out = path.join(__dirname, 'pings'); fs.mkdirSync(out, { recursive: true });
// The page as it looks with no camera code (v0.6 before camera pings, with the overlap fixes): demo and live without a camera
// must draw pixel for pixel the same. Pass another folder as the first argument to compare against it instead.
const basePub = process.argv[2] || (fs.existsSync(path.join(__dirname, '..', 'fixtures', 'nocam-public', 'hud.html')) ? path.join(__dirname, '..', 'fixtures', 'nocam-public') : '');

let bad = 0, good = 0;
function ok(name, cond, detail) {
  if (cond) { good++; return; }
  bad++; console.log('FAIL  ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 300) : ''));
}
const wrap = (a) => ((a + 180) % 360 + 360) % 360 - 180;

// A live page on one field, from one end, with a compass that says "lens heading = h".
async function livePage(dir, room, right) {
  const p = make(dir, '?room=' + room, { record: true });   // recorded: the overlap check measures the ink actually drawn
  p.win.localStorage.setItem('shud.side.' + room, right ? 'R' : 'L');
  await p.advance(300);
  p.els.fields.children.find((b) => b.dataset && b.dataset.field === room)._l.click({ preventDefault() {} });
  await p.advance(500);
  return p;
}
function ctl(p) {
  const es = p.ess[p.ess.length - 1], T = () => p.clock.t, F = p.win.FIELD;
  const sp = (n) => { const s = F.SPOTS.find((x) => x.name === n); return { x: s.x, y: s.y, spot: n }; };
  let alpha0 = 200, head = 0, players = [], me = null, point = null;
  const ori = () => (p.lis.wdeviceorientationabsolute || []).forEach((f) => f({ alpha: ((alpha0 - head) % 360 + 360) % 360, beta: 0, gamma: 0 }));
  const send = () => es.emit('message', { serverNow: T(), state: { alive: { us: 5, them: 5 }, point, me, players }, spotterAt: T() });
  return {
    es, T, F, sp,
    set(o) { if (o.players) players = o.players; if (o.me !== undefined) me = o.me; if (o.point !== undefined) point = o.point; },
    compass(h) { head = h; },
    async run(ms, withCompass = true) { for (let i = 0; i < ms; i += 250) { if (withCompass) ori(); if (i % 1000 === 0) send(); await p.advance(250); } },
    frame(obs, lateMs = 0) { es.emit('pings', { v: 1, by: 'cam-test', frame: { capturedAt: T() - lateMs, seq: 1, hfov: 70 }, obs, serverNow: T() }); },
  };
}
// The camera's bearing and range to a bunker, from his spot, his head pointing at lens heading h. From the other end the
// lens (and the world he sees) is the model's mirror image: a bunker on the model's dorito side is on his left.
function aim(me, s, lensHead, FX) {
  const dx = s.x - me.x, dy = s.y - me.y, model = Math.atan2(dx, -dy) * 180 / Math.PI;
  return { bearing: wrap(FX * model - lensHead), rangeFt: Math.hypot(dx, dy) };
}

(async () => {
  for (const room of ['maui', 'sunol']) for (const right of [false, true]) {
    const tag = room + (right ? '_right' : '_left'), FX = right ? -1 : 1;
    const p = await livePage(pub, room, right); const H = p.win.__hud, c = ctl(p), P = p.win.PINGS, F = c.F;
    ok(tag + ' pings.js loaded on the page', !!P && typeof P.make === 'function');
    const me = c.sp('D2'); c.set({ me, point: null, players: [] });
    // Targets: bunkers ahead of him and inside the camera's 70 degrees, his head turned 12 to 30 degrees off their base
    // (on the lens), each found by pings.js on its own sight line.
    let head = 0, modelHead = 0, pick = [];
    for (const h of [20, -20, 30, -30, 12, -12]) {
      const mh = FX * h, spots = F.SPOTS.filter((s) => s.name !== 'BASE' && !/HOME/.test(s.name) && s.y < me.y - 15), got = [];
      for (const s of spots) {
        const a = aim(me, s, h, FX);
        if (Math.abs(a.bearing) > 35 || a.rangeFt > 110) continue;
        const at = P.place(me, mh, { bearing: FX * a.bearing, rangeFt: a.rangeFt }, F.SPOTS);
        if (at.spot === s.name && got.every((q) => Math.abs(q.a.bearing - a.bearing) > 4)) got.push({ s, a });
      }
      if (got.length >= 5) { head = h; modelHead = mh; pick = got; break; }
    }
    ok(tag + ' found five bunkers to aim at', pick.length >= 5, pick.map((q) => q.s.name));
    if (pick.length < 5) continue;
    const [kOld, kTeam, kEnemy, kGuess, kCall] = pick;
    const ob = (q, facing, fc) => ({ bearing: q.a.bearing, rangeFt: q.a.rangeFt, conf: 0.8, facing, facingConf: fc, armHue: null, partial: false });

    // no compass yet: a frame is ignored
    await c.run(1000, false);
    c.frame([ob(kEnemy, 'toward', 0.9)]);
    let d = H.paintAt({}); ok(tag + ' no compass: no camera dot', (d.cams || []).length === 0, d.cams);
    // compass on (the first reading is "their base is up"), then his head turns; an enemy seen 8 s ago
    // (a fading ring by now) and a callout at another bunker
    c.compass(0); await c.run(250); c.compass(head); await c.run(1250);
    ok(tag + ' compass heading on the page', Math.abs(wrap(H().heading - head)) < 1 && H().compass, H().heading);
    c.frame([ob(kOld, 'toward', 0.9)]);
    c.set({ players: [Object.assign({ id: 'k1', team: 'them', src: 'call', seenAt: c.T() }, c.sp(kCall.s.name))] });
    await c.run(8000);
    c.set({ players: [Object.assign({ id: 'k1', team: 'them', src: 'call', seenAt: c.T() }, c.sp(kCall.s.name))] });
    await c.run(500);
    // one frame: a teammate (back turned), an enemy (facing him), a guess (facing unknown, their half), and someone at the callout's bunker
    c.frame([ob(kTeam, 'away', 0.9), ob(kEnemy, 'toward', 0.9), ob(kGuess, 'unknown', 0), ob(kCall, 'toward', 0.9)]);
    d = H.paintAt({});
    const by = (n) => (d.cams || []).find((x) => x.spot === n);
    const B = (n) => d.bunkers.find((b) => b.n === n) || null;
    ok(tag + ' teammate: green, new, at ' + kTeam.s.name, by(kTeam.s.name) && by(kTeam.s.name).team === 'us' && by(kTeam.s.name).state === 'new' && !by(kTeam.s.name).guess, d.cams);
    ok(tag + ' enemy: red, new, at ' + kEnemy.s.name, by(kEnemy.s.name) && by(kEnemy.s.name).team === 'them' && by(kEnemy.s.name).state === 'new', d.cams);
    ok(tag + ' guess: outline only, at ' + kGuess.s.name, by(kGuess.s.name) && by(kGuess.s.name).guess === true, d.cams);
    ok(tag + ' 8 s old: a ring a step dimmer, at ' + kOld.s.name, by(kOld.s.name) && by(kOld.s.name).state === 'last' && by(kOld.s.name).a < 1 && by(kOld.s.name).a >= 0.25, d.cams);
    ok(tag + ' the callout wins: no camera dot at ' + kCall.s.name, !by(kCall.s.name) && d.marks.some((m) => m.id === 'k1'), d.cams);
    ok(tag + ' new dots flash (halo on at first)', by(kEnemy.s.name) && by(kEnemy.s.name).halo === true);
    for (const n of [kTeam.s.name, kEnemy.s.name]) {
      const cm = by(n), b = B(n);
      if (cm && b && !b.tube) ok(tag + ' ' + n + ': the dot is just behind its bunker (team under it, enemy over it, within 40 px)',
        (cm.team === 'us' ? cm.y >= b.y - 2 : cm.y <= b.y + 2) && Math.hypot(cm.x - b.x, cm.y - b.y) < b.e + 40, { cm, b });
    }
    bad += chk(d, tag + ' pings new', p.frame());
    fs.writeFileSync(`${out}/${tag}_new.png`, p.png());
    await c.run(250); d = H.paintAt({});
    ok(tag + ' the halo blinks (off a quarter second later)', (d.cams || []).some((x) => x.state === 'new' && x.halo === false), d.cams);
    await c.run(2000); d = H.paintAt({});
    ok(tag + ' after 2 s: solid dots, no halo', (d.cams || []).filter((x) => x.state === 'fresh').length >= 2 && (d.cams || []).every((x) => !x.halo), d.cams);
    bad += chk(d, tag + ' pings fresh', p.frame());
    fs.writeFileSync(`${out}/${tag}_fresh.png`, p.png());
    // someone in the open (no bunker on that line, inside the field): a dot where the range puts him, clear of everything;
    // someone the range puts outside the field (a ref at the net): nothing
    let open = null;
    for (let b = -35; b <= 35 && !open; b += 1) for (let rf = 20; rf <= 70 && !open; rf += 2) {
      const at = P.place(me, modelHead, { bearing: FX * b, rangeFt: rf }, F.SPOTS);
      if (!at.snapped && Math.abs(at.x) < F.WIDTH / 2 - 10 && Math.abs(at.y) < F.LENGTH / 2 - 10 && F.SPOTS.every((s) => Math.hypot(s.x - at.x, s.y - at.y) > 12) && pick.every((q) => Math.hypot(q.s.x - at.x, q.s.y - at.y) > 14)) open = { b, rf, at };
    }
    let off = null;
    for (let b = -35; b <= 35 && !off; b += 1) for (let rf = 30; rf <= 150 && !off; rf += 5) {
      const at = P.place(me, modelHead, { bearing: FX * b, rangeFt: rf }, F.SPOTS);
      if (!at.snapped && (Math.abs(at.x) > F.WIDTH / 2 + 10 || Math.abs(at.y) > F.LENGTH / 2 + 10)) off = { b, rf };
    }
    ok(tag + ' found a spot in the open, and one off the field, to aim at', !!open && !!off);
    const n0 = (d.cams || []).length;
    if (open && off) {
      c.frame([{ bearing: open.b, rangeFt: open.rf, conf: 0.8, facing: 'toward', facingConf: 0.9 }, { bearing: off.b, rangeFt: off.rf, conf: 0.8, facing: 'toward', facingConf: 0.9 }]);
      d = H.paintAt({});
      const oc = (d.cams || []).filter((x) => x.spot === '');
      ok(tag + ' in the open: one red dot, no bunker; the one off the field is not drawn', oc.length === 1 && oc[0].team === 'them' && (d.cams || []).length === n0 + 1, { n0, open, off, cams: (d.cams || []).map((x) => [x.spot, x.team, x.state]) });
      bad += chk(d, tag + ' pings open', p.frame());
      fs.writeFileSync(`${out}/${tag}_open.png`, p.png());
    }
    // the compass goes quiet for 10 s: nothing drawn (the dots are kept, but claim nothing)
    await c.run(10500, false); d = H.paintAt({});
    ok(tag + ' compass quiet: no camera dot', (d.cams || []).length === 0, d.cams);
    // a new point clears them
    await c.run(500); c.frame([ob(kEnemy, 'toward', 0.9)]); d = H.paintAt({});
    ok(tag + ' back with a compass: the dots again, the enemy seen anew', (d.cams || []).some((x) => x.spot === kEnemy.s.name && x.team === 'them' && x.state !== 'last'), d.cams);
    H.hear('jarvis new point'); await c.run(250); d = H.paintAt({});
    ok(tag + ' new point: no camera dots', (d.cams || []).length === 0, d.cams);
    // an "out" clears them
    c.set({ me, players: [] }); await c.run(9000);            // his own "new point" holds him on his base for up to 8 s
    c.frame([ob(kEnemy, 'toward', 0.9), ob(kTeam, 'away', 0.9)]); d = H.paintAt({});
    ok(tag + ' two dots again', (d.cams || []).length === 2, d.cams);
    const r = H.hear('one out'); await c.run(250); d = H.paintAt({});
    const isOut = r && r.parse && Array.isArray(r.parse.events) && r.parse.events.some((e) => e.t === 'out');
    ok(tag + ' "one out" is an out callout', isOut, r && r.parse);
    if (isOut) ok(tag + ' an out: no camera dots', (d.cams || []).length === 0, d.cams);
    // a frame more than 3 s late is dropped
    c.frame([ob(kEnemy, 'toward', 0.9)], 4000); d = H.paintAt({});
    ok(tag + ' a frame 4 s late is dropped', (d.cams || []).length === 0, d.cams);
    // no position (state.me unknown): nothing
    c.set({ me: null }); await c.run(1000); c.frame([ob(kEnemy, 'toward', 0.9)]); d = H.paintAt({});
    ok(tag + ' no bunker for him: no camera dot', (d.cams || []).length === 0, d.cams);
  }

  // A lens with no camera looks exactly as before: the demo, and a live game, pixel for pixel against an untouched copy.
  if (basePub) {
    const pix = (p) => p.els.hud._c.getContext('2d').getImageData(0, 0, 600, 600).data;
    for (const room of ['maui', 'sunol']) {
      const shots = [];
      for (const dir of [pub, basePub]) {
        const p = make(dir, '?auto=demo&room=' + room); await p.advance(1500);
        const a = []; for (const ph of [2000, 16000, 29000]) { p.win.__hud.paintAt({ demoAt: ph }); a.push(Buffer.from(pix(p))); }
        const q = await livePage(dir, room, false), c = ctl(q);
        c.set({ me: c.sp('D2'), players: [Object.assign({ id: 'e1', team: 'them', seenAt: c.T() }, c.sp('their S2')), Object.assign({ id: 't1', team: 'us', seenAt: c.T() }, c.sp('S1'))] });
        await c.run(2000); q.win.__hud.paintAt({}); a.push(Buffer.from(pix(q)));
        shots.push(a);
      }
      shots[0].forEach((b, i) => ok(room + ' no camera, picture ' + (i + 1) + ' is the same as the untouched hud.html', b.equals(shots[1][i])));
    }
  } else console.log('(no untouched public folder given: the pixel comparison is skipped)');
  console.log('camera ping checks: ' + good + ' passed, ' + bad + ' problems');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
