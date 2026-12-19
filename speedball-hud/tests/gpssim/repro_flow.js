// flow.js: do callouts override guesses, and edge inputs. Uses callouts.parse/apply for the callouts. node repro_flow.js
'use strict';
global.window = global.window || {};
const PUB = require('path').join(__dirname, '..', '..', 'public');
require(PUB + '/field.js');
const F = global.window.FIELD, FIELDS = require(PUB + '/fields.js'), FLOW = require(PUB + '/flow.js'), DATA = require(PUB + '/flowdata.js'), C = require(PUB + '/callouts.js');
const out = (...a) => console.log(...a);
for (const fid of ['maui', 'sunol']) {
  F.load(FIELDS[fid].layout);
  const base = F.SPOTS.find((s) => s.name === 'BASE');
  const g0 = (players, sec, alive, me) => FLOW.guess(DATA, F, { fieldId: fid, sec: sec == null ? 20 : sec, profile: 'rec', n: 5, players: players || [], me: me || base, alive });
  out('\n== ' + fid);
  // 1. "one out" / "one down" with no spot, no earlier count
  let st = { players: [] }, now = 1e6;
  for (const text of ['one out', 'they lost one', 'one down', 'one of them is out']) {
    const p = C.parse(text, { F, now, state: st });
    const st2 = C.apply(st, p.events, now);
    const r = g0(st2.players, 20, st2.alive);
    out('1. "' + text + '" ->', JSON.stringify(p.events), '| enemy guesses', r.them.length, '(5 before)');
  }
  // 2. an out at a called spot when no mark was there
  {
    const r0 = g0([], 20);
    const sp = r0.them[0].spot.replace('their ', '');
    const p = C.parse('their ' + sp.toLowerCase() + ' is out', { F, now, state: { players: [] } });
    const st2 = C.apply({ players: [] }, p.events, now);
    const r = g0(st2.players, 20, st2.alive);
    out('2. "their ' + sp.toLowerCase() + ' is out" events', JSON.stringify(p.events), '| guesses', r.them.length, '| still a guess on', r0.them[0].spot + '?', r.them.some((q) => q.spot === r0.them[0].spot));
  }
  // 3. a called enemy at a spot that has two guesses (rec cap 2): one guess stays on the same spot as the sighting
  {
    let found = null;
    for (let sec = 5; sec <= 60 && !found; sec++) {
      const r0 = g0([], sec), c = {}; r0.them.forEach((q) => { c[q.spot] = (c[q.spot] || 0) + 1; });
      const dbl = Object.keys(c).find((k) => c[k] >= 2);
      if (dbl) {
        const s = F.SPOTS.find((q) => q.name === dbl);
        const r = g0([{ id: 'a', team: 'them', x: s.x, y: s.y, spot: s.name }], sec);
        found = [sec, dbl, r.them.filter((q) => q.spot === dbl).length];
      }
    }
    out('3. enemy called on a spot with 2 guesses:', found ? 'sec ' + found[0] + ' ' + found[1] + ', guesses left on that very spot: ' + found[2] : 'no double-guess spot found');
  }
  // 4. a called enemy at a spot with no guess removes a guess elsewhere (nearest) - which zone?
  {
    const r0 = g0([], 20), have = new Set(r0.them.map((q) => q.spot));
    const s = F.SPOTS.filter((q) => q.side === 'them' && q.bi >= 0 && !have.has(q.name)).sort((a, b) => a.x - b.x)[0];
    const r = g0([{ id: 'a', team: 'them', x: s.x, y: s.y, spot: s.name }], 20);
    const gone = r0.them.filter((q) => !r.them.some((z) => z.spot === q.spot)).map((q) => q.spot + '(' + q.zone + ')');
    out('4. enemy called at', s.name, '(zone', FLOW.zoneOf(F, s.x) + ') removes guess', gone.join(','));
  }
  // 5. halves: guesses always on the right half (y<0 enemies, y>0 his team) for any sec / profile
  {
    let bad = 0;
    for (const prof of ['rec', 'team']) for (let sec = -30; sec <= 600; sec += 7) {
      const r = FLOW.guess(DATA, F, { fieldId: fid, sec, profile: prof, n: 5, players: [], me: base });
      r.them.forEach((q) => { if (!(q.y < 0)) bad++; }); r.us.forEach((q) => { if (!(q.y > 0)) bad++; });
    }
    out('5. guesses on the wrong half over sec -30..600, both profiles:', bad);
  }
  // 6. odd times and fields
  {
    const a = g0([], -20), b = g0([], 0), c = g0([], 5), d = g0([], 1e6), e = g0([], NaN);
    out('6. sec -20 -> same as sec 5:', JSON.stringify(a.them.map((q) => q.spot)) === JSON.stringify(c.them.map((q) => q.spot)), '| -20 enemy guesses', a.them.length, '(before the horn they are shown already in bunkers)');
    out('   sec 1e6 ->', d.them.length, 'guesses (clamped to the 60 s table); NaN ->', e.them.length, '; res.sec echoes', d.sec, e.sec);
    out('   unknown field ->', JSON.stringify(FLOW.guess(DATA, F, { fieldId: 'nope', sec: 20 }).them), '; n=0 ->', FLOW.guess(DATA, F, { fieldId: fid, sec: 20, n: 0 }).them.length, 'enemy guesses (n||5)');
    out('   alive.them = 0 called ->', g0([], 20, { them: 0 }).them.length, '; alive.us = 0 (called "we are all out"? ignored, needs >=1) ->', g0([], 20, { us: 0 }).us.length);
  }
  // 7. him at a spot: does a teammate guess stay on his own bunker?
  {
    let onMe = 0, tot = 0;
    for (const s of F.SPOTS.filter((q) => q.side === 'us' && q.bi >= 0)) for (let sec = 5; sec <= 60; sec += 5) {
      const r = g0([], sec, null, { x: s.x, y: s.y, spot: s.name }); tot++;
      if (r.us.some((q) => q.spot === s.name)) onMe++;
    }
    out('7. teammate guess drawn on his own bunker:', onMe, 'of', tot, 'cases');
  }
}
