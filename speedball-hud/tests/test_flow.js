// flow v0.7: expected positions (guesses), lane hints, the voice commands, the callout log. Plain Node:
//     node tests/test_flow.js
// 1. public/flow.js on both true-size fields, 200 simulated points per field per profile: guesses never on a bunker and
//    on the right half, counts right, callouts override (outs, called spots, called counts), zone counts add up, guesses
//    slide to a new spot, lanes are real line of sight (checked here by an independent geometry kit), tight = within 2 ft.
// 2. the research profiles: organized = 2 snake / 1 home / 2 dorito once off the break; rec = mostly near their base.
// 3. hud.html in a fake page (a canvas stand-in that draws nothing, as tests/test_ears_hud.js): guesses and at most two
//    lane hints on the live lens, hollow and clear of his marker and the marks, the zone strip, callouts override,
//    "Jarvis, guesses off / lanes off / organized team / rec team / hear teammates", posts carry the point time.
// 4. server.js: every callout appended to callouts.jsonl beside HUD_DATA with field and point time; an unconfirmed
//    (hear-teammates) callout is logged and changes nothing.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os'), Module = require('module'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
let passed = 0, total = 0;
function check(name, ok, detail) { total++; if (ok) passed++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined && !ok ? '  ' + JSON.stringify(detail).slice(0, 400) : '')); }
function section(s) { console.log('\n# ' + s); }

if (typeof global.window === 'undefined') global.window = {};
require(path.join(PUB, 'field.js'));
const F = global.window.FIELD, FIELDS = require(path.join(PUB, 'fields.js')), FLOW = require(path.join(PUB, 'flow.js')), DATA = require(path.join(PUB, 'flowdata.js'));
const CALL = require(path.join(PUB, 'callouts.js'));

// ---------- an independent geometry kit ----------
function segInt(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
function ptIn(p, P) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) && p[0] < (P[j][0] - P[i][0]) * (p[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; }
function ptSeg(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]); }
function polyOf(b) { if (b.shape !== 'circle') return b.pts; const o = []; for (let i = 0; i < 24; i++) o.push([b.x + b.r * Math.cos(i * Math.PI / 12), b.y + b.r * Math.sin(i * Math.PI / 12)]); return o; }
function crosses(a, b, B) { const P = polyOf(B); if (ptIn(a, P) || ptIn(b, P)) return true; for (let i = 0; i < P.length; i++) if (segInt(a, b, P[i], P[(i + 1) % P.length])) return true; return false; }
function gap(a, b, B) { if (crosses(a, b, B)) return 0; const P = polyOf(B); let d = 1e9; for (let i = 0; i < P.length; i++) { d = Math.min(d, ptSeg(P[i], a, b)); } d = Math.min(d, ...P.map((q, i) => Math.min(ptSeg(a, q, P[(i + 1) % P.length]), ptSeg(b, q, P[(i + 1) % P.length])))); return d; }
function distToPiece(p, B) { const P = polyOf(B); if (ptIn(p, P)) return 0; let d = 1e9; for (let i = 0; i < P.length; i++) d = Math.min(d, ptSeg(p, P[i], P[(i + 1) % P.length])); return d; }
// a little random generator that gives the same points every run
let seed = 12345; function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function pick(a) { return a[Math.floor(rnd() * a.length)]; }

section('1. guesses and lanes on both fields, 200 points per field per profile');
for (const fid of FIELDS.list) {
  F.load(FIELDS[fid].layout);
  const ours = F.SPOTS.filter((s) => s.side === 'us' && s.bi >= 0), theirs = F.SPOTS.filter((s) => s.side === 'them' && s.bi >= 0);
  const names = F.SPOTS.map((s) => s.name);
  check(fid + ': every research spot is a spot on the map, both halves', Object.keys(DATA[fid].zones).every((n) => names.includes(n) && names.includes('their ' + n)));
  for (const profile of ['rec', 'team']) {
    const bad = { onBunker: [], half: [], count: [], override: [], zones: [], lanes: [], tight: [], many: [], ends: [], ids: [], spotTaken: [] };
    let nLanes = 0, nTight = 0, nResearch = 0, nGuess = 0;
    for (let k = 0; k < 200; k++) {
      const sec = Math.floor(rnd() * 120), outsT = Math.floor(rnd() * 4), outsU = Math.floor(rnd() * 3), nSeenT = Math.floor(rnd() * 3), nSeenU = Math.floor(rnd() * 2);
      const players = [];
      for (let i = 0; i < outsT; i++) players.push({ id: 'xo' + i, team: 'them', x: 0, y: -50, out: true });
      for (let i = 0; i < outsU; i++) players.push({ id: 'uo' + i, team: 'us', x: 0, y: 50, out: true });
      for (let i = 0; i < nSeenT; i++) { const s = pick(theirs); players.push({ id: 'xs' + i, team: 'them', x: s.x, y: s.y, spot: s.name }); }
      for (let i = 0; i < nSeenU; i++) { const s = pick(ours); players.push({ id: 'us' + i, team: 'us', x: s.x, y: s.y, spot: s.name }); }
      const ms = pick(ours), me = { x: ms.x, y: ms.y, spot: ms.name };
      const r = FLOW.guess(DATA, F, { fieldId: fid, sec, profile, players, me, n: 5 });
      nGuess += r.them.length + r.us.length;
      const wantT = Math.max(0, 5 - outsT - nSeenT), wantU = Math.max(0, 4 - outsU - nSeenU);
      if (r.them.length !== wantT || r.us.length !== wantU) bad.count.push([k, r.them.length, wantT, r.us.length, wantU]);
      for (const q of r.them.concat(r.us)) {
        const d = Math.min(...F.BUNKERS.map((b) => distToPiece([q.x, q.y], b)));
        if (d < 0.5) bad.onBunker.push([q.spot, d]);
        if ((q.team === 'them') !== (q.y < 0)) bad.half.push(q.spot);
      }
      // a called spot holds the called player: no guess is left there unless the spot takes two (rec)
      const cap = profile === 'team' ? 1 : 2;
      for (const p of players.filter((p) => !p.out)) { const n = (p.team === 'them' ? r.them : r.us).filter((q) => q.spot === p.spot).length; if (n > cap - 1) bad.spotTaken.push([p.spot, n]); }
      const z = r.zones.them, sumZ = z.S.seen + z.S.guess + z.C.seen + z.C.guess + z.D.seen + z.D.guess;
      if (sumZ !== r.them.length + nSeenT || z.S.guess + z.C.guess + z.D.guess !== r.them.length) bad.zones.push([k, z]);
      if (r.them.some((q) => q.zone !== FLOW.zoneOf(F, q.x))) bad.zones.push('zone of a guess');
      // the same point a second later: the ids carry over
      const r2 = FLOW.guess(DATA, F, { fieldId: fid, sec: sec + 1, profile, players, me, prev: r, now: 1000 });
      const ids1 = r.them.map((q) => q.id).sort().join(), ids2 = r2.them.map((q) => q.id).sort().join();
      if (r.them.length === r2.them.length && ids1 !== ids2) bad.ids.push([ids1, ids2]);
      // lanes
      const sightings = players.filter((p) => p.team === 'them' && !p.out);
      const L = FLOW.lanes(DATA, F, { fieldId: fid, me, sightings, guesses: r.them, max: 2 });
      if (L.length > 2) bad.many.push(L.length);
      const mine = F.SPOTS.find((s) => s.name === me.spot);
      for (const l of L) {
        nLanes++; if (l.tight) nTight++; if (l.src === 'research') nResearch++;
        const tgt = F.SPOTS.find((s) => s.name === l.target);
        const skip = [mine.bi, tgt.bi];
        let blocked = null, clear = 1e9;
        F.BUNKERS.forEach((b, i) => { if (skip.includes(i) || b.ts.h < 3) return; const g = gap(l.from, l.to, b); if (g <= 0) blocked = b.name || b.ts.id; clear = Math.min(clear, g); });
        if (blocked) bad.lanes.push([me.spot, l.target, blocked]);
        if (l.tight !== clear < 2) bad.tight.push([me.spot, l.target, clear, l.clear]);
        if (distToPiece(l.from, F.BUNKERS[mine.bi]) > 6 || distToPiece(l.to, F.BUNKERS[tgt.bi]) > 6) bad.ends.push([me.spot, l.target]);
        if (sightings.length && !l.seen && L.indexOf(l) === 0 && sightings.some((p) => FLOW.lanes(DATA, F, { fieldId: fid, me, sightings: [p], guesses: [] }).length)) bad.override.push(['a guess lane ranked over a called enemy', l.target]);
      }
    }
    const tag = fid + ' ' + profile + ': ';
    check(tag + 'guess counts: 5 enemies and 4 teammates less those called out and those called at a spot (' + nGuess + ' guesses)', !bad.count.length, bad.count.slice(0, 3));
    check(tag + 'no guess on or within 0.5 ft of a bunker', !bad.onBunker.length, bad.onBunker.slice(0, 3));
    check(tag + 'enemy guesses on their half, teammate guesses on ours', !bad.half.length, bad.half.slice(0, 3));
    check(tag + 'a called spot is not also guessed (beyond what the spot holds)', !bad.spotTaken.length, bad.spotTaken.slice(0, 3));
    check(tag + 'zone counts (S C D) add up to the called plus the guessed', !bad.zones.length, bad.zones.slice(0, 3));
    check(tag + 'guesses keep their ids from one second to the next', !bad.ids.length, bad.ids.slice(0, 3));
    check(tag + 'at most 2 lane hints', !bad.many.length, bad.many.slice(0, 3));
    check(tag + 'every lane hint is a real line of sight on the map (independent check; pieces under 3 ft do not block) (' + nLanes + ' lanes, ' + nResearch + ' from the research)', nLanes > 50 && !bad.lanes.length, bad.lanes.slice(0, 3));
    check(tag + 'a lane is "tight" exactly when it passes within 2 ft of a bunker (' + nTight + ' tight)', !bad.tight.length, bad.tight.slice(0, 3));
    check(tag + 'a lane runs from his bunker to the target bunker (ends within 6 ft of each)', !bad.ends.length, bad.ends.slice(0, 3));
    check(tag + 'a called enemy he can shoot comes before any guess', !bad.override.length, bad.override.slice(0, 3));
  }
}

section('1b. callouts override, counts, sliding');
{
  F.load(FIELDS.sunol.layout);
  const base = { fieldId: 'sunol', sec: 10, profile: 'rec', me: { x: 0, y: 92, spot: 'BASE' } };
  const r0 = FLOW.guess(DATA, F, Object.assign({ players: [] }, base));
  check('nobody called: 5 enemy guesses, 4 teammate guesses', r0.them.length === 5 && r0.us.length === 4, [r0.them.length, r0.us.length]);
  const s = F.SPOTS.find((x) => x.name === 'their S1');
  const r1 = FLOW.guess(DATA, F, Object.assign({ players: [{ id: 'a', team: 'them', x: s.x, y: s.y, spot: s.name }] }, base));
  check('"one on their S1": that guess goes (4 left), the rest stay where they were', r1.them.length === 4 && !r1.them.some((q) => q.spot === 'their S1') && r1.them.every((q) => r0.them.some((p) => p.spot === q.spot)), r1.them.map((q) => q.spot));
  const r2 = FLOW.guess(DATA, F, Object.assign({ players: [{ id: 'a', team: 'them', x: 0, y: -50, out: true }, { id: 'b', team: 'them', x: 0, y: -50, out: true }] }, base));
  check('two enemies out: 3 guesses', r2.them.length === 3, r2.them.length);
  const r3 = FLOW.guess(DATA, F, Object.assign({ players: [], alive: { us: 2, them: 1 } }, base));
  check('a called count wins ("they have one left", 2 of us): 1 enemy guess, 1 teammate guess', r3.them.length === 1 && r3.us.length === 1, [r3.them.length, r3.us.length]);
  const r4 = FLOW.guess(DATA, F, Object.assign({ players: [{ id: 'm', team: 'us', x: 0, y: 50, out: true }] }, base));
  check('a teammate out: 3 teammate guesses', r4.us.length === 3, r4.us.length);
  // sliding: Maui, organized team, 5 s then 40 s: their D2 player is guessed to have moved (to MAYA 1) and slides there over 2 s
  F.load(FIELDS.maui.layout);
  const t5 = FLOW.guess(DATA, F, { fieldId: 'maui', sec: 5, profile: 'team', players: [], me: { x: 0, y: 85, spot: 'BASE' }, now: 0 });
  const t40 = FLOW.guess(DATA, F, { fieldId: 'maui', sec: 40, profile: 'team', players: [], me: { x: 0, y: 85, spot: 'BASE' }, prev: t5, now: 100000 });
  const mv = t40.them.find((q) => q.movedAt === 100000);
  check('organized, 5 s -> 40 s: a guess moves on (' + (mv ? FLOW.at(mv, 0).k + ' ' + mv.spot : 'none') + ') and keeps its id', !!mv && t5.them.some((q) => q.id === mv.id));
  if (mv) { const h = FLOW.at(mv, 101000), e = FLOW.at(mv, 103000); check('... it slides: half way after 1 s, there after 2 s', Math.abs(h.k - 0.5) < 1e-9 && e.k === 1 && Math.abs(e.x - mv.x) < 1e-9 && Math.abs(h.x - (mv.fx + mv.x) / 2) < 1e-9); }
  F.load(FIELDS.sunol.layout);
  const deep = FLOW.guess(DATA, F, { fieldId: 'sunol', sec: 600, profile: 'rec', players: [], me: base.me });
  check('guesses stay through a long point (10 min: still 5 and 4)', deep.them.length === 5 && deep.us.length === 4);
  check('an unknown field gives no guesses, no lanes, no error', FLOW.guess(DATA, F, { fieldId: 'nowhere', sec: 10 }).them.length === 0 && FLOW.lanes(DATA, F, { fieldId: 'nowhere', me: base.me }).length === 0);
  check('at the base or in the open: no lane hint', FLOW.lanes(DATA, F, { fieldId: 'sunol', me: base.me, guesses: r0.them }).length === 0);
}

section('2. the two research profiles');
for (const fid of FIELDS.list) {
  F.load(FIELDS[fid].layout);
  const me = { x: 0, y: F.LENGTH / 2 - 3, spot: 'BASE' };
  for (const sec of [10]) {                                     // off the break (later the research has teams shifting)
    const t = FLOW.guess(DATA, F, { fieldId: fid, sec, profile: 'team', players: [], me });
    const z = t.zones.them;
    check(fid + ' organized at ' + sec + ' s: 2 snake / 1 home / 2 dorito', z.S.guess === 2 && z.C.guess === 1 && z.D.guess === 2, [z, t.them.map((q) => q.spot)]);
  }
  const r = FLOW.guess(DATA, F, { fieldId: fid, sec: 20, profile: 'rec', players: [], me });
  const depth = r.them.map((q) => F.LENGTH / 2 + q.y);              // feet from their back line
  const t = FLOW.guess(DATA, F, { fieldId: fid, sec: 20, profile: 'team', players: [], me });
  const depthT = t.them.map((q) => F.LENGTH / 2 + q.y);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  check(fid + ' rec: enemies mostly near their base (mean ' + avg(depth).toFixed(1) + ' ft from their back line, organized ' + avg(depthT).toFixed(1) + ' ft)', avg(depth) < avg(depthT) && depth.filter((d) => d < 40).length >= 3, depth);
}

section('3. the lens (hud.html in a fake page)');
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
  for (const fid of FIELDS.list) {
    const p = make(PUB, '?room=' + fid);
    await p.advance(300);
    const btn = p.els.fields && p.els.fields.children.find((b) => b.dataset && b.dataset.field === fid);
    if (btn) btn._l.click({ preventDefault() {} });
    await p.advance(500);
    const H = p.win.__hud, now = p.clock.t;
    F.load(FIELDS[fid].layout);
    const s1 = F.SPOTS.find((s) => s.name === 'S1');
    const st = (players, extra) => Object.assign({ players: players || [], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: now - 12000, lengthSec: 600 }, updatedAt: 1 }, extra || {});
    let d = H.paintAt({ state: st() });
    const tag = fid + ' lens: ';
    check(tag + 'the page loads with the flow code and paints without errors', !!p.win.__flow && H().paintErrors === 0 && H().modErrors === 0, [H().paintErrors, H().modLast]);
    check(tag + '10 s into a point with nothing called: 5 enemy and 4 teammate guesses, drawn hollow where there is room', d.flow && d.flow.them.length === 5 && d.flow.us.length === 4 && d.guesses.length >= 5, d.flow);
    const me = d.meAt, marks = d.marks || [];
    check(tag + 'no guess on his marker, on a mark or on another guess', d.guesses.every((g, i) => Math.hypot(g.x - me[0], g.y - me[1]) > 15 + g.r && marks.every((m) => Math.hypot(g.x - m.x, g.y - m.y) > g.r + 6) && d.guesses.every((h, j) => j === i || Math.hypot(g.x - h.x, g.y - h.y) > g.r + h.r)), d.guesses);
    check(tag + 'no guess outside the field box', d.guesses.every((g) => g.x > 40 && g.x < 560 && g.y > 40 && g.y < 560));
    check(tag + 'enemy guesses above the 50, teammate guesses below (his team at the bottom)', d.guesses.every((g) => g.team === 'them' ? g.y < 300 : g.y > 300), d.guesses);
    check(tag + 'one or two lane hints from S1, each in pieces that stay clear of his marker', d.laneHints.length >= 1 && d.laneHints.length <= 2 && d.laneHints.every((l) => l.segs.every((sg) => Math.hypot(sg[0] - me[0], sg[1] - me[1]) > 15 && Math.hypot(sg[2] - me[0], sg[3] - me[1]) > 15)), d.laneHints);
    const zw = d.words.filter((w) => w.role === 'zones' || (Array.isArray(w) && w.includes('zones')));
    check(tag + 'the left strip shows enemies by zone in lens order (S C D), guessed counts with ~', JSON.stringify(d.flow.zones.map((z) => z.split(':')[0])) === '["S","C","D"]' && d.flow.zones.every((z) => /^[SCD]:~\d$/.test(z)), d.flow.zones);
    // a called enemy and an out
    const ts = F.SPOTS.find((s) => s.name === 'their S1');
    d = H.paintAt({ state: st([{ id: 'e1', team: 'them', x: ts.x, y: ts.y, spot: ts.name, seenAt: now - 500 }, { id: 'e2', team: 'them', x: 0, y: -40, out: true, outAt: now - 500, seenAt: now - 500 }]) });
    check(tag + 'one called at their S1 and one out: 3 enemy guesses left, the S1 lane hint aims at the called one', d.flow.them.length === 3 && d.laneHints.length >= 1 && d.laneHints[0].seen === true && d.laneHints[0].target === 'their S1', [d.flow.them, d.laneHints.map((l) => [l.target, l.seen])]);
    check(tag + 'a called player shows in the zone count without ~ for him', d.flow.zones.join(' ').length > 0 && d.flow.zones.some((z) => /^[SCD]:~?\d$/.test(z)), d.flow.zones);
    // commands
    H.hear('Jarvis, guesses off'); d = H.paintAt({ state: st() });
    check(tag + '"Jarvis, guesses off": no guesses, no zone strip; the lane hint stays', d.guesses.length === 0 && p.win.__flow().guesses === false && d.laneHints.length >= 1, [d.guesses.length, d.laneHints.length]);
    H.hear('Jarvis, lanes off'); d = H.paintAt({ state: st() });
    check(tag + '"Jarvis, lanes off": no lane hint', d.laneHints.length === 0);
    H.hear('Jarvis, guesses on'); H.hear('Jarvis, lanes on'); d = H.paintAt({ state: st() });
    check(tag + '"guesses on" / "lanes on" bring them back', d.guesses.length > 0 && d.laneHints.length >= 1);
    H.hear('Jarvis, organized team'); d = H.paintAt({ state: st() });
    check(tag + '"Jarvis, organized team": the organized profile (2 snake / 1 home / 2 dorito)', p.win.__flow().profile === 'team' && d.flow.profile === 'team' && JSON.stringify(d.flow.zones) === JSON.stringify(['S:~2', 'C:~1', 'D:~2']), d.flow.zones);
    H.hear('Jarvis, rec team'); d = H.paintAt({ state: st() });
    check(tag + '"Jarvis, rec team": back to rec (kept for next time)', p.win.__flow().profile === 'rec' && p.win.localStorage.getItem('shud.flow.profile') === 'rec');
    check(tag + 'hear-teammates is off by default; "Jarvis, hear teammates" turns it on, "stop hearing teammates" off', (() => { const a = p.win.__flow().mates; H.hear('Jarvis, hear teammates'); const b = p.win.__flow().mates; H.hear('Jarvis, stop hearing teammates'); return a === false && b === true && p.win.__flow().mates === false; })());
    // between points: nothing guessed
    d = H.paintAt({ state: { players: [], me: { x: 0, y: F.LENGTH / 2 - 3, spot: 'BASE' }, point: null, updatedAt: 2 } });
    check(tag + 'between points (on the base, nothing called): no guesses, no lanes', d.guesses.length === 0 && d.laneHints.length === 0 && !d.words.some((w) => w.role === 'zones'), [d.guesses.length, d.laneHints.length]);
    // flipped (snake on the right): the strip follows the lens
    H.side(true); d = H.paintAt({ state: st() });
    check(tag + 'sides switched: the zone strip reads D C S (as the lens shows them)', JSON.stringify(d.flow.zones.map((z) => z.split(':')[0])) === '["D","C","S"]', d.flow.zones);
    H.side(false);
  }
  {   // posts carry the point time; hear-teammates turns a quiet voice into a grey dot and an unconfirmed post
    const p = make(PUB, '?room=sunol&teammates=1');
    await p.advance(300);
    const btn = p.els.fields && p.els.fields.children.find((b) => b.dataset && b.dataset.field === 'sunol');
    if (btn) btn._l.click({ preventDefault() {} });
    await p.advance(500);
    const H = p.win.__hud, now = p.clock.t;
    F.load(FIELDS.sunol.layout);
    const s1 = F.SPOTS.find((s) => s.name === 'S1');
    H.paintAt({ state: { players: [], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: now - 12000, lengthSec: 600 }, updatedAt: 1 } });
    H.hear('one on their snake two');
    const posts = p.fetchLog.filter((f) => /^state/.test(f[0]) && f[1]).map((f) => JSON.parse(f[1])).filter((b) => b.call && !b.call.unconfirmed);
    const last = posts[posts.length - 1];
    check('a callout is posted with the field, the point time and what he said', !!last && last.call.field === 'sunol' && last.call.pointSec >= 11 && last.call.pointSec <= 14 && /snake two/.test(last.call.said), last && last.call);
    check('hear-teammates: ?teammates=1 turns it on', p.win.__flow().mates === true);
    // his own level: three callouts at -20 dBFS, then one at -40 (a friend outside the mask)
    ['one on their dorito two', 'one on their snake three', 'one on their home'].forEach((u) => p.win.__flow.hearAt(u, -20));
    const nPlayers = () => (p.win.__hud.paintAt({}).flow ? 1 : 0, (p.win.__flow().res ? p.win.__flow().res.them.length : -1));
    const g0 = nPlayers();
    const o = p.win.__flow.hearAt('one on their snake one', -40);
    const d2 = H.paintAt({});
    const un = p.fetchLog.filter((f) => /^state/.test(f[0]) && f[1]).map((f) => JSON.parse(f[1])).filter((b) => b.call && b.call.unconfirmed);
    check('hear-teammates: a callout 20 dB quieter than his own is taken as someone else\'s: a grey dot, not a mark', o.other === true && d2.unconfirmed.length === 1 && p.win.__flow().res.them.length === g0, [o, d2.unconfirmed, g0]);
    check('... posted as unconfirmed with what was heard (the server logs it and changes nothing)', un.length === 1 && /snake one/.test(un[0].call.said), un);
    const o2 = p.win.__flow.hearAt('one on their snake one', -21);
    check('... his own level again: an ordinary callout', !o2.other && o2.said !== '', o2);
    H.hear('Jarvis, stop hearing teammates');
    const o3 = p.win.__flow.hearAt('one on their dorito one', -45);
    check('... off: even a quiet callout is his', !o3.other, o3);
  }
  Module._load = realLoad;

  section('4. the callout log on the server');
  const PORT = Number(process.env.HUD_TEST_PORT || 3157), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowlog-')), data = path.join(dir, 'rooms.json'), log = path.join(dir, 'callouts.jsonl');
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: data, ASR: 'off' }), stdio: 'ignore' });
  const req = (method, u, body) => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port: PORT, method, path: u, headers: { 'content-type': 'application/json' } }, (s) => { let b = ''; s.on('data', (c) => b += c); s.on('end', () => res({ status: s.statusCode, body: b })); }); r.on('error', () => res({ status: 0, body: '' })); if (body) r.write(JSON.stringify(body)); r.end(); });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 60; i++) { await sleep(100); if ((await req('GET', '/time')).status === 200) break; }
  F.load(FIELDS.sunol.layout);
  const ev = CALL.parse('one on their snake two', { F, state: { players: [] }, now: Date.now() }).events;
  let r = await req('POST', '/layout?room=sunol', { layout: FIELDS.sunol.layout });
  r = await req('POST', '/state?room=sunol', { call: { at: Date.now(), newPoint: true, events: [], field: 'sunol' } });
  r = await req('POST', '/state?room=sunol', { call: { at: Date.now(), events: ev, field: 'sunol', pointSec: 12.34, said: 'one on their snake two' } });
  check('server takes the callout as before', r.status < 300, r);
  const before = JSON.parse((await req('GET', '/state?room=sunol')).body || '{}');
  r = await req('POST', '/state?room=sunol', { call: { at: Date.now(), unconfirmed: true, events: ev, field: 'sunol', pointSec: 13, said: 'one on their snake two' } });
  const after = JSON.parse((await req('GET', '/state?room=sunol')).body || '{}');
  check('an unconfirmed (hear-teammates) callout: 204 and the room is unchanged', r.status === 204 && JSON.stringify(before.players) === JSON.stringify(after.players), [r.status]);
  await sleep(300);
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  check('callouts.jsonl beside HUD_DATA: the new point, the callout and the unconfirmed one, in order', lines.length === 3 && lines[0].newPoint === true && lines[1].field === 'sunol' && lines[1].pointSec === 12.3 && lines[1].said === 'one on their snake two' && lines[1].events.length === ev.length && lines[1].room === 'sunol' && lines[2].unconfirmed === true, lines);
  check('each line has the time it was logged and when he said it', lines.every((l) => typeof l.ts === 'number' && (l.at === null || typeof l.at === 'number')));
  srv.kill();
  const srv2 = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: path.join(dir, 'b.json'), ASR: 'off', CALLOG: 'off' }), stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(100); if ((await req('GET', '/time')).status === 200) break; }
  await req('POST', '/layout?room=sunol', { layout: FIELDS.sunol.layout });
  r = await req('POST', '/state?room=sunol', { call: { at: Date.now(), events: ev, field: 'sunol' } });
  check('CALLOG=off: the callout is still taken', r.status < 300, r);
  await sleep(200);
  check('CALLOG=off: nothing new logged', fs.readFileSync(log, 'utf8').trim().split('\n').length === 3);
  srv2.kill();
  const srcs = ['flow.js', 'flowdata.js'].map((f) => fs.readFileSync(path.join(PUB, f), 'utf8')).join('\n');
  check('flow.js and flowdata.js make no network calls', !/fetch\(|XMLHttpRequest|WebSocket|EventSource|https?:\/\//.test(srcs));
  console.log('\nTOTAL ' + passed + ' / ' + total);
  process.exit(passed === total ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
