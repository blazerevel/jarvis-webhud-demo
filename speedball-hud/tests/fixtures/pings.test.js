'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../pings.js');

// A tiny field: him at our snake 1, a dorito up field on the right, a can straight ahead.
const SPOTS = [
  { name: 'BASE', x: 0, y: 72, side: 'us' },
  { name: 'S1', x: -48, y: 25, side: 'us' },
  { name: 'D2', x: 46, y: -30, side: 'them' },
  { name: 'CAN', x: -48, y: -15, side: 'them' },
  { name: 'HOME', x: 0, y: 58, side: 'us' }
];
const ME = { x: -48, y: 25 };

test('heading 0 points at their base, 90 at the dorito side', () => {
  const a = P.dirOf(0), b = P.dirOf(90);
  assert.ok(Math.abs(a.x) < 1e-9 && Math.abs(a.y + 1) < 1e-9);
  assert.ok(Math.abs(b.x - 1) < 1e-9 && Math.abs(b.y) < 1e-9);
});

test('a person straight ahead at about 40 ft snaps to the can on that line', () => {
  const at = P.place(ME, 0, { bearing: 0, rangeFt: 38 }, SPOTS);
  assert.strictEqual(at.spot, 'CAN');
  assert.strictEqual(at.snapped, true);
});

test('no bunker on the line: placed at the range guess, not snapped', () => {
  const at = P.place(ME, 0, { bearing: -30, rangeFt: 40 }, SPOTS);
  assert.strictEqual(at.snapped, false);
  assert.ok(at.x < ME.x && at.y < ME.y);
});

test('our own base is never a snap target', () => {
  const at = P.place({ x: 0, y: 40 }, 180, { bearing: 0, rangeFt: 32 }, SPOTS);
  assert.notStrictEqual(at.spot, 'BASE');
});

test('team rules apply in order', () => {
  const h = 0;
  // behind him, even if facing him
  assert.strictEqual(P.classify({ facing: 'toward', facingConf: 0.9 }, { x: -48, y: 40 }, ME, h).why, 'behind');
  // in front, back turned
  assert.deepStrictEqual(P.classify({ facing: 'away', facingConf: 0.8 }, { x: -48, y: 0 }, ME, h).team, 'us');
  // in front, facing him
  assert.deepStrictEqual(P.classify({ facing: 'toward', facingConf: 0.8 }, { x: -48, y: 0 }, ME, h).team, 'them');
  // weak facing falls to armband
  const arm = P.classify({ facing: 'toward', facingConf: 0.2, armHue: 215 }, { x: -48, y: -10 }, ME, h, { teamHue: 210, enemyHue: 0 });
  assert.strictEqual(arm.team, 'us'); assert.strictEqual(arm.why, 'armband');
  // nothing else: field half, marked as a guess
  const g = P.classify({}, { x: 0, y: -20 }, ME, h);
  assert.strictEqual(g.team, 'them'); assert.strictEqual(g.guess, true);
});

test('heading log uses the heading at capture time', () => {
  const L = P.makeHeadingLog();
  L.add(1000, 0); L.add(1100, 40); L.add(1200, 80);
  assert.strictEqual(L.at(1050), 20);
  assert.strictEqual(L.at(5000), 80);
  // wraps across +-180
  const W = P.makeHeadingLog(); W.add(0, 170); W.add(100, -170);
  assert.strictEqual(Math.abs(W.at(50)), 180);
});

test('store: new, merge, fade, drop; no compass or no bunker means no pings', () => {
  const S = P.make({ spots: () => SPOTS });
  const msg = (t, obs) => ({ v: 1, frame: { capturedAt: t, seq: 1 }, obs });
  const hd = () => 0;
  assert.strictEqual(S.ingest(msg(0, [{ bearing: 0, rangeFt: 38, facing: 'toward', facingConf: 0.9 }]), () => null, ME, 0), 0);
  assert.strictEqual(S.ingest(msg(0, [{ bearing: 0, rangeFt: 38, facing: 'toward', facingConf: 0.9 }]), hd, null, 0), 0);

  assert.strictEqual(S.ingest(msg(1000, [{ bearing: 0, rangeFt: 38, facing: 'toward', facingConf: 0.9 }]), hd, ME, 1000), 1);
  let v = S.view(1200);
  assert.strictEqual(v.length, 1); assert.strictEqual(v[0].team, 'them'); assert.strictEqual(v[0].state, 'new');
  // seen again at the same bunker: same id
  S.ingest(msg(3000, [{ bearing: 1, rangeFt: 45, facing: 'toward', facingConf: 0.9 }]), hd, ME, 3000);
  v = S.view(3100); assert.strictEqual(v.length, 1); assert.strictEqual(v[0].state, 'fresh');
  // a later weak guess does not downgrade the firm call
  S.ingest(msg(3500, [{ bearing: 0, rangeFt: 40 }]), hd, ME, 3500);
  assert.strictEqual(S.view(3600)[0].guess, false);
  // fades to a last-seen ring, then goes
  v = S.view(20000); assert.strictEqual(v[0].state, 'last'); assert.ok(v[0].alpha < 1 && v[0].alpha >= 0.25);
  assert.strictEqual(S.view(40000).length, 0);
});

test('bad input is ignored', () => {
  const S = P.make({ spots: SPOTS });
  assert.strictEqual(S.ingest(null, () => 0, ME, 0), 0);
  assert.strictEqual(S.ingest({ frame: {}, obs: [{ bearing: 'x' }, { bearing: 120 }, { bearing: 0, conf: 0.1 }] }, () => 0, ME, 0), 0);
});

// ---------- glance trigger ----------
function sweep(D, t0, from, to, ms, step) {        // turn the head from -> to over ms, sampling every step ms
  const out = []; const n = Math.round(ms / step);
  for (let i = 1; i <= n; i++) { const g = D.add(t0 + i * step, from + (to - from) * i / n); if (g) out.push(g); }
  return out;
}
function hold(D, t0, h, ms, step) {
  const out = []; for (let t = step; t <= ms; t += step) { const g = D.add(t0 + t, h); if (g) out.push(g); } return out;
}

test('glance: a quick turn then a hold fires once, after the head settles', () => {
  const D = P.makeGlanceDetector();
  D.add(0, 0);
  assert.strictEqual(sweep(D, 0, 0, 60, 300, 20).length, 0);     // 200 deg/s, still turning
  const g = hold(D, 300, 60, 400, 20);
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].kind, 'turn');
  assert.ok(g[0].turned >= 55 && g[0].turned <= 60);
  assert.strictEqual(g[0].heading, 60);
  assert.ok(g[0].at - 300 >= 150 && g[0].at - 300 < 250);
});

test('glance: slow drift and small twitches do not fire; cooldown limits rapid glances', () => {
  const D = P.makeGlanceDetector();
  D.add(0, 0);
  assert.strictEqual(sweep(D, 0, 0, 40, 4000, 50).length + hold(D, 4000, 40, 500, 50).length, 0);   // 10 deg/s
  const E = P.makeGlanceDetector(); E.add(0, 0);
  assert.strictEqual(sweep(E, 0, 0, 10, 100, 20).length + hold(E, 100, 10, 400, 20).length, 0);     // only 10 deg
  const F = P.makeGlanceDetector(); F.add(0, 0);
  let n = sweep(F, 0, 0, 60, 200, 20).length + hold(F, 200, 60, 200, 20).length;                     // fires at ~360
  n += sweep(F, 400, 60, 0, 150, 10).length + hold(F, 550, 0, 200, 10).length;                         // 2nd turn inside 700 ms
  assert.strictEqual(n, 1);
});

test('glance: works across +-180 and resets after a gap in samples', () => {
  const D = P.makeGlanceDetector(); D.add(0, 160);
  const g = sweep(D, 0, 160, 220, 300, 20).map(x => x).concat(hold(D, 300, -140, 400, 20));
  assert.strictEqual(g.length, 1); assert.ok(g[0].turned >= 55);
  const E = P.makeGlanceDetector(); E.add(0, 0); E.add(20, 30);  // turning
  assert.strictEqual(E.add(2000, 30), null);                     // long gap: no glance from stale motion
  assert.strictEqual(hold(E, 2000, 30, 400, 20).length, 0);
});

test('glance: optional idle snap when the head stays still', () => {
  const D = P.makeGlanceDetector({ idleMs: 3000 }); D.add(0, 0);
  const g = hold(D, 0, 0, 7000, 100);
  assert.strictEqual(g.length, 2); assert.strictEqual(g[0].kind, 'idle');
  assert.strictEqual(P.makeGlanceDetector().add(0, 0), null);
});
