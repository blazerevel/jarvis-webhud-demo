/* v0.7.6: line of sight and walk-off counts, built into the flow guesses (public/flow.js, public/callouts.js; hud.html
   wires them). node tests/test_los_v076.js
   A. words: "dorito out" keeps its side; "they called my spot" is a see-cue; chatter is neither, and nothing the old
      parser took or ignored changes (compared phrase by phrase with v0.7.5's callouts.js when it is beside this copy)
   B. walk-off count: a side out takes the guess off THAT side, so the side's count drops and the other side's stays
   C. line of sight: FLOW.sees / FLOW.narrow on every our-side bunker of both fields
   D. see-cue: a guess moves to a bunker that can see him only when nothing is there; a called enemy is never moved
   E. lanes use the narrowed set */
'use strict';
const path = require('path'), fs = require('fs');
const PUB = path.join(__dirname, '..', 'public');
global.window = global.window || {};
require(path.join(PUB, 'field.js'));
const F = global.window.FIELD, FIELDS = require(path.join(PUB, 'fields.js')), FLOW = require(path.join(PUB, 'flow.js'));
const DATA = require(path.join(PUB, 'flowdata.js')), C = require(path.join(PUB, 'callouts.js'));
const OLD_DIR = path.join(__dirname, '..', '..', 'speedball-hud-v0.7.5', 'public');
const OLD = fs.existsSync(path.join(OLD_DIR, 'callouts.js')) ? require(path.join(OLD_DIR, 'callouts.js')) : null;
let total = 0, fails = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (!ok && detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
const brief = (r) => !r ? 'null' : r.kind === 'event' ? r.events.map((e) => e.t + ':' + (e.team || '') + '@' + (e.spot || '-') + (e.approx ? '~' : '') + (e.side ? '/' + e.side : '')).join(',') : r.kind + (r.command ? ':' + r.command : '') + (r.question ? ':' + r.question : '');
const strip = (s) => s.replace(/\/[SD]/g, '');

for (const fid of ['maui', 'sunol']) {
  F.load(FIELDS[fid].layout);
  const P = (t, st) => C.parse(t, { F, now: 1e6, state: st || { players: [] } });
  // ---------- A. words ----------
  const SIDE = [['dorito out', 'them', 'D'], ['snake side out', 'them', 'S'], ['one out dorito side', 'them', 'D'], ['one out on the dorito side', 'them', 'D'],
    ['dorito side is out', 'them', 'D'], ['snake player is out', 'them', 'S'], ['one down in the snake', 'them', 'S'], ['we lost dorito', 'us', 'D'], ['we lost our snake', 'us', 'S']];
  SIDE.forEach(([t, team, side]) => { const r = P(t); check(fid + ': A. "' + t + '" -> ' + team + ' out, side ' + side, r.kind === 'event' && r.events.length === 1 && r.events[0].t === 'out' && r.events[0].team === team && !r.events[0].spot && r.events[0].side === side, brief(r)); });
  ['one out', 'got one', 'two down'].forEach((t) => { const r = P(t); check(fid + ': A. "' + t + '": an out with no side (as before)', r.kind === 'event' && r.events[0].t === 'out' && r.events[0].side === undefined, brief(r)); });
  ['dorito one out', 'their snake 2 is out'].forEach((t) => { const r = P(t); check(fid + ': A. "' + t + '": an out AT a bunker, no side key', r.kind === 'event' && r.events[0].spot && r.events[0].side === undefined, brief(r)); });
  { // someone already called on the dorito lane: "dorito out" is HIM (at his spot), not a side
    const d = F.SPOTS.find((s) => /^their D\d+$/.test(s.name));
    const st = { players: [{ id: 'e1', team: 'them', x: d.x, y: d.y, spot: d.name, seenAt: 1e6 - 3000 }] };
    const r = P('dorito out', st);
    check(fid + ': A. "dorito out" with ' + d.name + ' called 3 s ago: that player is out (spot, no side)', r.kind === 'event' && r.events[0].spot === d.name && r.events[0].side === undefined, brief(r));
  }
  const CUE_YES = ['they called my tower', 'They see me!', 'someone has eyes on me', 'he saw me', "I'm spotted", 'they know where I am', 'they called my spot', 'they called me'];
  const CUE_NO = ['they called me out', 'they got me', 'do they see me?', "they don't see me", 'can you see me', 'I see them', 'see you', 'Copy. They can see you.', 'THEY CAN SEE YOU',
    'they see', 'they called it', 'they called time', 'I called my snake', 'he saw me get hit, I\u2019m out', 'see me after the game', 'they see us'];
  CUE_YES.forEach((t) => check(fid + ': A. cue "' + t + '"', C.seenCue(t) === true));
  CUE_NO.forEach((t) => check(fid + ': A. not a cue: "' + t + '"', C.seenCue(t) === false));
  // chatter: no new mark, and every phrase reads as it did in v0.7.5 (side aside)
  const CHAT = ['I am out of paint', 'out of air', 'dorito side is open', 'get out of the dorito', 'watch the dorito side', 'dorito side clear', 'snake side clear',
    "who's on dorito side", 'go dorito side', 'push snake side', 'they called my tower', 'they see me', 'nice shot', 'is dorito out?', 'dorito out?', 'not dorito out',
    'no, dorito is not out', 'they called me out', 'shot from snake side', 'hit from dorito', 'taking paint from dorito side', 'shooting from snake side'];
  CHAT.forEach((t) => {
    const r = P(t), was = OLD ? OLD.parse(t, { F, now: 1e6, state: { players: [] } }) : null;
    if (was) check(fid + ': A. "' + t + '" reads as in v0.7.5: ' + brief(was), strip(brief(r)) === brief(was), brief(r));
  });
  ['dorito side is open', 'get out of the dorito', 'watch the dorito side', 'is dorito out?', 'dorito out?', 'not dorito out', 'no, dorito is not out', 'they called me out', 'they see me', 'they called my tower']
    .forEach((t) => { const r = P(t); check(fid + ': A. chatter "' + t + '" makes no out', !(r.kind === 'event' && r.events.some((e) => e.t === 'out' && !e.me)), brief(r)); });

  // ---------- B. walk-off count ----------
  const base = F.SPOTS.find((s) => s.name === 'BASE');
  const g = (o) => FLOW.guess(DATA, F, Object.assign({ fieldId: fid, sec: 20, profile: 'rec', n: 5, players: [], me: base }, o || {}));
  const cnt = (r, z) => r.them.filter((q) => q.zone === z).length;
  const r0 = g();
  ['S', 'D'].forEach((z) => {
    if (!cnt(r0, z)) { check(fid + ': B. (no ' + z + ' guess at 20 s: skipped)', true); return; }
    const other = z === 'S' ? 'D' : 'S';
    const r1 = g({ outs: { them: 1, zones: { them: { S: z === 'S' ? 1 : 0, D: z === 'D' ? 1 : 0 } } } });
    check(fid + ': B. "' + (z === 'S' ? 'snake' : 'dorito') + ' out": ' + z + ' guesses ' + cnt(r0, z) + ' -> ' + (cnt(r0, z) - 1) + ', ' + other + ' and C unchanged, 4 left',
      r1.them.length === 4 && cnt(r1, z) === cnt(r0, z) - 1 && cnt(r1, other) === cnt(r0, other) && cnt(r1, 'C') === cnt(r0, 'C'), [cnt(r0, 'S'), cnt(r0, 'C'), cnt(r0, 'D'), '->', cnt(r1, 'S'), cnt(r1, 'C'), cnt(r1, 'D')]);
    check(fid + ': B. ... the strip count (zones) drops on ' + z, r1.zones.them[z].guess === r0.zones.them[z].guess - 1);
  });
  { const r2 = g({ outs: { them: 1 } }), r3 = g({ outs: { them: 1, zones: { them: { S: 0, D: 0 } } } });
    check(fid + ': B. a side-less out is exactly as v0.7.5 (least likely guess anywhere)', JSON.stringify(r2.them.map((q) => q.spot)) === JSON.stringify(r3.them.map((q) => q.spot))); }
  { const zl = cnt(r0, 'D'), n = zl + 1, r4 = g({ outs: { them: n, zones: { them: { S: 0, D: n } } } });
    check(fid + ': B. more dorito outs than dorito guesses: the extra ones come off elsewhere, never below 0', r4.them.length === 5 - n && cnt(r4, 'D') === 0, r4.them.map((q) => q.spot)); }
  { const r5 = g({ outs: { us: 1, zones: { us: { S: 1, D: 0 } } } }), r6 = g();
    const us = (r, z) => r.us.filter((q) => q.zone === z).length;
    if (us(r6, 'S')) check(fid + ': B. "we lost our snake": one teammate guess fewer on S', us(r5, 'S') === us(r6, 'S') - 1 && r5.us.length === r6.us.length - 1); }
  { const r7 = g({ outs: { them: 1, zones: { them: { S: 1, D: 0 } } }, alive: { them: 3 } });
    check(fid + ': B. a called count still wins (3 left after "snake out")', r7.them.length === 3); }

  // ---------- C. line of sight ----------
  const ours = F.SPOTS.filter((s) => s.side === 'us' && s.bi != null && s.bi >= 0);
  let narrowed = 0, kept = 0, none = 0, setSum = 0, laneN = 0, laneSum = 0, bad = [];
  ours.forEach((m) => {
    const me = { x: m.x, y: m.y, spot: m.name }, seen = FLOW.sees(F, me);
    seen.forEach((n) => { const s = F.SPOTS.find((q) => q.name === n); if (!s || s.side !== 'them') bad.push(m.name + '>' + n); });
    ['S', 'D'].forEach((lane) => {
      const laneSpots = F.SPOTS.filter((s) => new RegExp('^their ' + lane + '\\d+$').test(s.name)).map((s) => s.name);
      const mid = laneSpots[Math.floor((laneSpots.length - 1) / 2)];
      const r = FLOW.narrow(DATA, F, { fieldId: fid, me, lane, near: mid, guesses: [], sec: 10, profile: 'rec', n: 5 });
      laneN++; laneSum += laneSpots.length;
      if (!r) { none++; if (seen.some((n) => laneSpots.indexOf(n) >= 0)) bad.push('null with a line: ' + m.name + ' ' + lane); return; }
      setSum += r.set.length;
      if (r.set.some((n) => laneSpots.indexOf(n) < 0) || r.set.indexOf(r.spot) < 0 || r.set.some((n) => seen.indexOf(n) < 0)) bad.push(m.name + ' ' + lane + ' ' + JSON.stringify(r));
      if (r.spot === mid) kept++; else narrowed++;
    });
  });
  check(fid + ': C. sees() only names their bunkers; narrow() picks inside its own set, the set is on that lane and every one has a line', !bad.length, bad.slice(0, 5));
  console.log('      ' + fid + ': ' + ours.length + ' of our bunkers x 2 lanes: the side guess moved off the middle bunker ' + narrowed + ', stayed ' + kept + ', no line from that lane ' + none +
    ' (kept as before). Average bunkers left: ' + (setSum / Math.max(1, laneN - none)).toFixed(1) + ' of ' + (laneSum / laneN).toFixed(1));
  check(fid + ': C. at the base (no bunker of ours) or no position: no narrowing', FLOW.narrow(DATA, F, { fieldId: fid, me: base, lane: 'S' }) === null && FLOW.narrow(DATA, F, { fieldId: fid, me: null, lane: 'S' }) === null && FLOW.sees(F, null).length === 0);
  { const m = ours.find((q) => FLOW.sees(F, { spot: q.name, x: q.x, y: q.y }).some((n) => /^their D/.test(n))), me = { spot: m.name, x: m.x, y: m.y };
    const set = FLOW.sees(F, me).filter((n) => /^their D\d+$/.test(n));
    check(fid + ': C. a side guess already standing in the set stays (keep)', FLOW.narrow(DATA, F, { fieldId: fid, me, lane: 'D', keep: set[0] }).spot === set[0]);
    const off = F.SPOTS.find((q) => /^their D\d+$/.test(q.name) && set.indexOf(q.name) < 0);
    if (off) check(fid + ': C. a standing guess OUTSIDE the set (no line to him) is not kept', FLOW.narrow(DATA, F, { fieldId: fid, me, lane: 'D', keep: off.name }).spot !== off.name);
    const q = { spot: set[set.length - 1], w: 0.9 };
    check(fid + ': C. a flow guess inside the set is picked first', FLOW.narrow(DATA, F, { fieldId: fid, me, lane: 'D', guesses: [q, { spot: 'their HOME', w: 2 }] }).spot === q.spot); }

  // ---------- D. see-cue ----------
  { let moved = 0, already = 0, okAll = true, why = [];
    ours.forEach((m) => {
      const me = { spot: m.name, x: m.x, y: m.y }, set = FLOW.sees(F, me);
      if (!set.length) return;
      const a = g({ me }), b = g({ me, cues: [{ spots: set }] });
      const inA = a.them.filter((q) => set.indexOf(q.spot) >= 0).length, inB = b.them.filter((q) => set.indexOf(q.spot) >= 0).length;
      if (b.them.length !== a.them.length) { okAll = false; why.push(m.name + ' count'); }
      if (inA) { already++; if (JSON.stringify(a.them.map((q) => q.spot)) !== JSON.stringify(b.them.map((q) => q.spot))) { okAll = false; why.push(m.name + ' changed with one already there'); } }
      else { moved++; if (inB !== 1 || !b.them.some((q) => q.cue && q.sure)) { okAll = false; why.push(m.name + ' not moved'); } }
    });
    check(fid + ': D. a cue moves exactly one guess into the set only when none is there; the count never changes', okAll, why.slice(0, 4));
    console.log('      ' + fid + ': cue at each of our bunkers: a guess already could see him at ' + already + ', one was moved at ' + moved); }
  { const m = ours.find((q) => FLOW.sees(F, { spot: q.name, x: q.x, y: q.y }).length >= 2), me = { spot: m.name, x: m.x, y: m.y }, set = FLOW.sees(F, me);
    const s = F.SPOTS.find((q) => q.name === set[0]);
    const pl = [{ id: 'e', team: 'them', x: s.x, y: s.y, spot: s.name, seenAt: 1 }];
    const a = g({ me, players: pl }), b = g({ me, players: pl, cues: [{ spots: set }] });
    check(fid + ': D. a called enemy in the set: the cue changes nothing', JSON.stringify(a.them.map((q) => q.spot)) === JSON.stringify(b.them.map((q) => q.spot)));
    check(fid + ': D. a cue with everyone out does nothing', g({ me, alive: { them: 0 }, cues: [{ spots: set }] }).them.length === 0);
    { const tgt = F.SPOTS.find((q) => q.side === 'them' && q.bi >= 0 && !g({ me }).them.some((z) => z.spot === q.name));
      const c = g({ me, cues: [{ spots: [tgt.name] }] }), a0 = g({ me });
      const movedOne = c.them.filter((q) => q.spot === tgt.name && q.cue && q.sure).length === 1, others = c.them.filter((q) => !q.cue).map((q) => q.spot);
      const lowA = a0.them.slice().sort((x, y) => x.w - y.w || (x.spot < y.spot ? 1 : -1))[0];
      check(fid + ': D. cue on a bunker with no guess (' + tgt.name + '): the least likely guess (' + lowA.spot + ') moves there, the others stay', movedOne && c.them.length === 5 && !others.some((n) => n === tgt.name) && a0.them.filter((q) => q !== lowA).every((q) => others.indexOf(q.spot) >= 0), c.them.map((q) => q.spot + (q.cue ? '*' : ''))); }
    check(fid + ': D. junk cues are ignored', g({ me, cues: [{ spots: ['nope'] }, {}, null].filter(Boolean) }).them.length === 5); }

  // ---------- E. lanes use the narrowed set ----------
  { let tried = 0, hits = 0;
    ours.forEach((m) => {
      const me = { spot: m.name, x: m.x, y: m.y }, set = FLOW.sees(F, me);
      if (!set.length) return;
      const a = g({ me }); if (a.them.some((q) => set.indexOf(q.spot) >= 0)) return;
      const b = g({ me, cues: [{ spots: set }] }); tried++;
      const L = FLOW.lanes(DATA, F, { fieldId: fid, me, sightings: [], guesses: b.them, max: 2 });
      if (L.some((l) => set.indexOf(l.target) >= 0)) hits++;
    });
    check(fid + ': E. after a cue, a lane hint points at a bunker that can see him (' + hits + ' of ' + tried + ')', tried === 0 || hits === tried, { hits, tried }); }
}

// ---------- hud.html wiring (static: the lens render check needs a canvas package not installed here) ----------
const hud = fs.readFileSync(path.join(PUB, 'hud.html'), 'utf8');
check('hud: a side shot is narrowed before it is applied', /res\.events = flowNarrow\(res\.events, st\);[^\n]*\n\s*if \(applyCall\(res\.events, t\)\)/.test(hud));
check('hud: spotless outs keep their side for the guesses', /FSO\.push\(\{ team: evs\[i\]\.team, at: t, side:/.test(hud) && /outs: fo, cues: cues/.test(hud));
check('hud: the cue is checked only for words nothing else took (kind none), with a link', /kind === 'none' && !cur\.offline && typeof CALL\.seenCue === 'function' && CALL\.seenCue\(text\) && flowCue\(st, t\)/.test(hud));
check('hud: cues end with the point (flowReset) and after 30 s', /if \(CUES\) CUES\.length = 0/.test(hud) && /CUE_MS = 30000/.test(hud));
check('hud: Jarvis\' cue reply is not itself a cue or a callout', C.seenCue('Copy. They can see you.') === false && C.parse('Copy. They can see you.', { F, now: 1e6, state: { players: [] } }).kind === 'none');
console.log('\nTOTAL ' + (total - fails) + ' / ' + total + (fails ? '   (' + fails + ' FAILED)' : ''));
process.exit(fails ? 1 : 0);
