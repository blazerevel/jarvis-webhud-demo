/* Speedball HUD v0.4: checks of public/callouts.js (what the player shouts -> game events).

   node tests/test_callouts.js                    prints PASS/FAIL lines and a TOTAL; exit code 1 on any failure
   node tests/test_callouts.js --write-fixtures   also (re)writes tests/fixtures/callouts.json from the tables below
   node tests/test_callouts.js --quiet            prints only the FAIL lines and the TOTAL
   CALLOUTS_FILE=path                             checks another copy of the module (tests/planted_callouts.js uses this)

   Plain Node, no test framework, no dependencies. Nothing here has heard a real microphone: every utterance is typed text. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.dirname(__dirname);
const FILE = process.env.CALLOUTS_FILE || path.join(ROOT, 'public', 'callouts.js');
const FIXTURES = path.join(__dirname, 'fixtures', 'callouts.json');
const QUIET = process.argv.includes('--quiet'), WRITE = process.argv.includes('--write-fixtures');
const C = require(FILE);

// public/field.js is a browser script (it sets window.FIELD). Run it in a sandbox: a fresh field model per call.
function loadField(layout) {
  const box = { window: {}, module: { exports: {} }, console };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'field.js'), 'utf8'), box);
  const F = box.module.exports && typeof box.module.exports.load === 'function' ? box.module.exports : box.window.FIELD;
  if (layout) F.load(layout);
  return F;
}
const F = loadField();
const NOW = 1000000;

let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { pass++; if (!QUIET) console.log('PASS  ' + name); return true; }
  fail++; failures.push(name);
  console.log('FAIL  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''));
  return false;
}
function section(t) { if (!QUIET) console.log('\n# ' + t); }
function same(a, b) {      // deep equality, key order ignored
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k], b[k]));
}
function freeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.keys(o).forEach((k) => freeze(o[k])); } return o; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function spot(Fx, name) { return Fx.SPOTS.filter((s) => s.name === name)[0] || null; }

// ---------- the short way expectations are written in the tables ----------
//   E their S50        enemy          E~ their S2     enemy, side-level guess (approx)     P their S50   enemy, pinned
//   SH their S50       shot           MT S1           teammate        ME D2    me          MV their S50 < their S1   moved (from)
//   O them their D2    out            O them          out, no spot    O us S1  O us        O me   I am out
//   C 2 3              count us 2 them 3      C - 3   them 3          C 2 -    us 2
//   Q who              question       K quiet         command         NONE     nothing
function expectOf(note, Fx) {
  Fx = Fx || F;
  if (note === 'NONE') return { kind: 'none' };
  let m;
  if ((m = /^Q (\w+)$/.exec(note))) return { kind: 'question', question: m[1] };
  if ((m = /^K (\w+)$/.exec(note))) return { kind: 'command', command: m[1] };
  const at = (e, name) => { const s = spot(Fx, name); if (!s) throw new Error('table names a bunker this field does not have: ' + name); e.spot = name; e.x = s.x; e.y = s.y; return e; };
  const events = note.split(';').map((s) => s.trim()).map((s) => {
    let e;
    if ((m = /^(E|P|SH|MT|ME)(~?) (.+)$/.exec(s))) {
      e = at({ t: { E: 'enemy', P: 'enemy', SH: 'shot', MT: 'mate', ME: 'me' }[m[1]] }, m[3]);
      if (m[1] === 'P') e.pinned = true;
      if (m[2]) e.approx = true;
      return e;
    }
    if ((m = /^MV(~?) (.+?)(?: < (.+))?$/.exec(s))) { e = at({ t: 'move' }, m[2]); if (m[1]) e.approx = true; if (m[3]) e.from = m[3]; return e; }
    if ((m = /^O (us|them|me)(?: (.+))?$/.exec(s))) {
      e = { t: 'out', team: m[1] === 'me' ? 'us' : m[1], spot: null };
      if (m[1] === 'me') e.me = true;
      return m[2] ? at(e, m[2]) : e;
    }
    if ((m = /^C (\d+|-) (\d+|-)$/.exec(s))) { e = { t: 'count' }; if (m[1] !== '-') e.us = Number(m[1]); if (m[2] !== '-') e.them = Number(m[2]); return e; }
    throw new Error('bad expectation: ' + s);
  });
  return { kind: 'event', events };
}
function got(r) {
  if (r.kind === 'event') return { kind: 'event', events: r.events.map((e) => { if (e.side === undefined) return e; const c = Object.assign({}, e); delete c.side; return c; }) };   // v0.7.6: side on a spotless out is checked in test_los_v076.js
  if (r.kind === 'question') return { kind: 'question', question: r.question };
  if (r.kind === 'command') return { kind: 'command', command: r.command };
  return { kind: 'none' };
}
function brief(r) { return r.kind === 'event' ? r.events.map((e) => e.t + (e.team ? ':' + e.team : '') + (e.spot ? '@' + e.spot : '') + (e.pinned ? '+pin' : '') + (e.from ? '<' + e.from : '') + (e.approx ? '~' : '') + (e.me ? '(me)' : '') + (e.us != null ? ' us=' + e.us : '') + (e.them != null ? ' them=' + e.them : '')).join(', ') : r.kind + (r.question ? ' ' + r.question : '') + (r.command ? ' ' + r.command : ''); }

// What every answer of parse() must look like, whatever was said.
const EVENT_KEYS = { enemy: ['t', 'spot', 'x', 'y', 'pinned', 'approx'], shot: ['t', 'spot', 'x', 'y', 'approx'], mate: ['t', 'spot', 'x', 'y', 'approx'],
  me: ['t', 'spot', 'x', 'y', 'approx'], move: ['t', 'spot', 'x', 'y', 'from', 'approx'], out: ['t', 'team', 'spot', 'x', 'y', 'me', 'side'], count: ['t', 'us', 'them'] };
function lane(name) { const m = /^(?:their )?([SD])\d+$/.exec(name || ''); return m ? m[1] : ''; }
function whereWords(Fx, e) {
  const theirs = e.spot.indexOf('their ') === 0, enemyKind = e.t === 'enemy' || e.t === 'shot' || e.t === 'move' || (e.t === 'out' && e.team === 'them');
  if (e.approx && e.t !== 'me' && lane(e.spot)) return (theirs ? 'their ' : 'our ') + (lane(e.spot) === 'S' ? 'snake side' : 'dorito side');
  return (enemyKind && !theirs ? 'our ' : '') + Fx.speakName(e.spot);
}
function shape(r, Fx) {
  const bad = [];
  ['kind', 'events', 'question', 'command', 'heard', 'say', 'show', 'confidence'].forEach((k) => { if (!(k in r)) bad.push('no ' + k); });
  if (['event', 'question', 'command', 'none'].indexOf(r.kind) < 0) bad.push('kind ' + r.kind);
  if (!Array.isArray(r.events)) return bad.concat('events is not a list');
  if (typeof r.show !== 'string' || r.show.length > 28 || r.show !== r.show.toUpperCase()) bad.push('show "' + r.show + '"');
  if (typeof r.say !== 'string') bad.push('say');
  if (typeof r.heard !== 'string' || /[^a-z0-9' ]/.test(r.heard)) bad.push('heard "' + r.heard + '"');
  if (typeof r.confidence !== 'number' || !(r.confidence >= 0 && r.confidence <= 1)) bad.push('confidence ' + r.confidence);
  if (r.kind === 'none') { if (r.events.length || r.say !== '' || r.show !== '' || r.confidence !== 0 || r.question || r.command) bad.push('none must be empty'); return bad; }
  if (!(r.confidence > 0)) bad.push('confidence 0');
  if (r.kind === 'question') { if (['who', 'open', 'go', 'count', 'time', 'repeat'].indexOf(r.question) < 0 || r.events.length || r.command) bad.push('question ' + r.question); return bad; }
  if (r.kind === 'command') {
    if (['quiet', 'tactical', 'full', 'ring', 'field', 'newpoint', 'undo', 'flip', 'laneson', 'lanesoff', 'guesseson', 'guessesoff', 'organized', 'rec', 'hearmates', 'hearmatesoff'].indexOf(r.command) < 0 || r.events.length || r.question) bad.push('command ' + r.command);
    if (!r.say || !r.show) bad.push('a command needs a confirmation');
    return bad;
  }
  if (!r.events.length || r.events.length > 8) bad.push(r.events.length + ' events');
  if (!r.say || r.say.length > 60 + 45 * r.events.length) bad.push('say "' + r.say + '"');
  if (!r.show) bad.push('no show');
  r.events.forEach((e) => {
    const keys = EVENT_KEYS[e.t];
    if (!keys) { bad.push('event type ' + e.t); return; }
    Object.keys(e).forEach((k) => { if (keys.indexOf(k) < 0) bad.push(e.t + ' has ' + k); });
    if (e.t === 'count') { if (!(Number.isInteger(e.us) || Number.isInteger(e.them))) bad.push('count without a number'); return; }
    if (e.t === 'out') { if (e.team !== 'us' && e.team !== 'them') bad.push('out team ' + e.team); if (e.side !== undefined && (e.spot != null || (e.side !== 'S' && e.side !== 'D'))) bad.push('out side ' + e.side + ' with spot ' + e.spot); if (e.spot == null) return; }   // v0.7.6
    const s = spot(Fx, e.spot);
    if (!s) { bad.push('not a bunker of this field: ' + e.spot); return; }
    if (e.x !== s.x || e.y !== s.y) bad.push('wrong position for ' + e.spot);
    if (e.from !== undefined && !spot(Fx, e.from)) bad.push('from is not a bunker: ' + e.from);
  });
  const first = r.events[0];
  if (first && first.spot && whereWords(Fx, first) && r.say.toLowerCase().indexOf(whereWords(Fx, first)) !== 0) bad.push('not "where first": "' + r.say + '"');
  return bad;
}
function run(table, title, ctx, Fx) {
  section(title);
  table.forEach((row) => {
    const u = row[0], want = expectOf(row[1], Fx || F);
    let r, err = null;
    try { r = C.parse(u, Object.assign({ F: Fx || F, state: null, now: NOW }, ctx || {})); } catch (e) { err = e; }
    if (err) { check('"' + u + '"', false, 'threw ' + err); return; }
    const bad = shape(r, Fx || F);
    check('"' + u + '"  ->  ' + row[1], same(got(r), want) && !bad.length, bad.length ? bad.join('; ') : 'got ' + brief(r));
  });
}

// ---------- 1. the tables: what was said -> what it must be taken as (template field, no game state) ----------
// Every row was read and agreed by hand before it went in here. They are also written out as fixtures (see the end).
const POS_ENEMY = [
  ["one in snake one", "E their S1"],
  ["one in snake two", "E their S2"],
  ["one in the snake fifty", "E their S50"],
  ["one at D1", "E their D1"],
  ["one at dorito three", "E their D3"],
  ["one in their home", "E their HOME"],
  ["one at their dorito corner", "E their DC"],
  ["one behind the cake", "E their CAKE"],
  ["one at the tree", "E their TREE"],
  ["one in the brick", "E their BRICK"],
  ["one at maya", "E their MAYA"],
  ["one in the center", "E their CENTER"],
  ["one in the middle", "E their CENTER"],
  ["one at home", "E their HOME"],
  ["one at their base", "E their BASE"],
  ["guy at D2", "E their D2"],
  ["guy in snake one", "E their S1"],
  ["a guy at D2", "E their D2"],
  ["there's a guy at D2", "E their D2"],
  ["there is one in snake one", "E their S1"],
  ["there's one at home", "E their HOME"],
  ["there's someone in the snake", "E~ their S2"],
  ["two in the snake", "E~ their S2; E~ their S2"],
  ["another one in snake two", "E their S2"],
  ["someone in D3", "E their D3"],
  ["player at dorito one", "E their D1"],
  ["enemy at snake fifty", "E their S50"],
  ["enemy in the snake", "E~ their S2"],
  ["contact snake fifty", "E their S50"],
  ["contact at D2", "E their D2"],
  ["eyes on snake fifty", "E their S50"],
  ["eyes on one at D2", "E their D2"],
  ["I see one in snake one", "E their S1"],
  ["I see a guy at D2", "E their D2"],
  ["I see snake fifty", "E their S50"],
  ["they have one at home", "E their HOME"],
  ["they got one in the snake", "E~ their S2"],
  ["spotted one at D1", "E their D1"],
  ["movement at D2", "E their D2"],
  ["he's on the fifty snake", "E their S50"],
  ["he's in snake one", "E their S1"],
  ["he's at D2", "E their D2"],
  ["he is behind the cake", "E their CAKE"],
  ["she's in snake two", "E their S2"],
  ["they're in the snake", "E~ their S2"],
  ["they're at D1", "E their D1"],
  ["he's still in snake one", "E their S1"],
  ["he's sitting in snake one", "E their S1"],
  ["he's posted at D2", "E their D2"],
  ["he's back at home", "E their HOME"],
  ["he's snake fifty", "E their S50"],
  ["that guy is at D2", "E their D2"],
  ["their guy is in snake one", "E their S1"],
  ["one guy in the snake", "E~ their S2"],
  ["snake fifty", "E their S50"],
  ["dorito two", "E their D2"],
  ["snake one", "E their S1"],
  ["D1", "E their D1"],
  ["S1", "E their S1"],
  ["S2", "E their S2"],
  ["D3", "E their D3"],
  ["D50", "E their D50"],
  ["dorito fifty", "E their D50"],
  ["snake corner", "E their SC"],
  ["dorito corner", "E their DC"],
  ["their home", "E their HOME"],
  ["their center", "E their CENTER"],
  ["their cake", "E their CAKE"],
  ["enemy home", "E their HOME"],
  ["snake fifty is hot", "E their S50"],
  ["snake fifty is live", "E their S50"],
  ["D2 is occupied", "E their D2"],
  ["snake fifty is still there", "E their S50"],
  ["snake fifty has one", "E their S50"],
  ["D2 has a guy", "E their D2"],
  ["snake fifty is shooting", "E their S50"],
  ["snake fifty dorito two", "E their S50 ; E their D2"],
  ["snake fifty and dorito two", "E their S50 ; E their D2"],
  ["snake one, dorito one", "E their S1 ; E their D1"],
  ["snake fifty, D2 and their home", "E their S50 ; E their D2 ; E their HOME"],
  ["snake fifty snake fifty", "E their S50"],
  ["D2 D2 D2", "E their D2"],
  ["watch out snake fifty", "E their S50"],
  ["heads up D2", "E their D2"],
  ["hey guys snake fifty", "E their S50"],
  ["snake fifty guys", "E their S50"],
  ["one in snake one now", "E their S1"],
  ["he's in snake one now", "E their S1"],
];
const POS_SHOT = [
  ["pinned from snake fifty", "SH their S50"],
  ["pinned down from snake fifty", "SH their S50"],
  ["I'm pinned from D2", "SH their D2"],
  ["I'm getting pinned from snake fifty", "SH their S50"],
  ["I'm getting pinned down from their home", "SH their HOME"],
  ["we're getting pinned from the snake side", "SH~ their S2"],
  ["getting shot from D2", "SH their D2"],
  ["getting shot at from snake fifty", "SH their S50"],
  ["I'm getting shot from the dorito side", "SH~ their D2"],
  ["getting lit up from snake fifty", "SH their S50"],
  ["getting lit up by their D1", "SH their D1"],
  ["getting laned from their home", "SH their HOME"],
  ["being laned by snake fifty", "SH their S50"],
  ["getting hammered from D3", "SH their D3"],
  ["I'm getting hit from snake fifty", "SH their S50"],
  ["shot from snake fifty", "SH their S50"],
  ["taking paint from snake fifty", "SH their S50"],
  ["I'm taking paint from D2", "SH their D2"],
  ["taking fire from their home", "SH their HOME"],
  ["taking shots from the snake", "SH~ their S2"],
  ["taking heat from dorito two", "SH their D2"],
  ["paint from snake fifty", "SH their S50"],
  ["incoming from D2", "SH their D2"],
  ["fire from the snake side", "SH~ their S2"],
  ["paint coming from snake fifty", "SH their S50"],
  ["paint is coming from D2", "SH their D2"],
  ["it's coming from their home", "SH their HOME"],
  ["shots coming from the dorito side", "SH~ their D2"],
  ["paint stream coming from snake fifty", "SH their S50"],
  ["I see their paint stream coming from snake fifty", "SH their S50"],
  ["balls flying from D2", "SH their D2"],
  ["lane from snake fifty", "SH their S50"],
  ["a lane from D2", "SH their D2"],
  ["there's a lane from snake fifty", "SH their S50"],
  ["he has a lane on me from D1", "SH their D1"],
  ["they have a lane from their home", "SH their HOME"],
  ["snake fifty is shooting at me", "SH their S50"],
  ["snake fifty is laning me", "SH their S50"],
  ["their D1 is on me", "SH their D1"],
  ["D2 is shooting at us", "SH their D2"],
  ["snake fifty has me pinned", "SH their S50"],
  ["their home has me pinned down", "SH their HOME"],
  ["D2's got me pinned", "SH their D2"],
  ["snake fifty has a lane on me", "SH their S50"],
  ["D1 has a shot on me", "SH their D1"],
  ["he's shooting at me from D2", "SH their D2"],
  ["they're shooting at me from the snake", "SH~ their S2"],
  ["someone is laning me from their home", "SH their HOME"],
  ["pinned from snake fifty and their D1", "SH their S50 ; SH their D1"],
  ["pinned from snake fifty, D1 and their home", "SH their S50 ; SH their D1 ; SH their HOME"],
  ["getting shot from snake fifty and dorito two", "SH their S50 ; SH their D2"],
  ["taking paint from the snake side and the dorito side", "SH~ their S2 ; SH~ their D2"],
  ["pinned from snake fifty I can't move", "SH their S50"],
  ["pinned from snake fifty help", "SH their S50"],,
  ["snake fifty has me", "SH their S50"],
  ["their D1 still has me", "SH their D1"]
];
const POS_OUT = [
  ["he's out", "O them"],      // v0.7.4: one more of theirs out, no bunker (was: nothing)
  ["he is down", "O them"],
  ["she's out", "O them"],
  ["snake fifty is out", "O them their S50"],
  ["snake fifty's out", "O them their S50"],
  ["D2 is out", "O them their D2"],
  ["D2's down", "O them their D2"],
  ["dorito two is down", "O them their D2"],
  ["snake one is dead", "O them their S1"],
  ["their home is gone", "O them their HOME"],
  ["snake fifty out", "O them their S50"],
  ["D2 down", "O them their D2"],
  ["snake fifty is eliminated", "O them their S50"],
  ["snake fifty got shot", "O them their S50"],
  ["their D1 got bunkered", "O them their D1"],
  ["the snake fifty guy is out", "O them their S50"],
  ["snake player is out", "O them"],
  ["their snake is out", "O them"],
  ["snake fifty and D2 are out", "O them their S50 ; O them their D2"],
  ["our snake one is out", "O us S1"],
  ["our D2 is down", "O us D2"],
  ["got him at D2", "O them their D2"],
  ["got him in snake fifty", "O them their S50"],
  ["got one at snake one", "O them their S1"],
  ["got one in the snake", "O them"],
  ["got him", "O them"],
  ["got one", "O them"],
  ["got em", "O them"],
  ["got 'em", "O them"],
  ["I got one", "O them"],
  ["we got one", "O them"],
  ["I got him", "O them"],
  ["got another one", "O them"],
  ["got another", "O them"],
  ["shot him", "O them"],
  ["I shot him", "O them"],
  ["I hit him", "O them"],
  ["killed him", "O them"],
  ["dropped him", "O them"],
  ["tagged him", "O them"],
  ["bunkered him", "O them"],
  ["I shot him at D2", "O them their D2"],
  ["I got the guy at D2", "O them their D2"],
  ["got the guy in snake one", "O them their S1"],
  ["got that guy at their home", "O them their HOME"],
  ["got their snake fifty", "O them their S50"],
  ["got the snake fifty guy", "O them their S50"],
  ["got their snake player", "O them"],
  ["took him out", "O them"],
  ["lit him up", "O them"],
  ["one down", "O them"],
  ["another one down", "O them"],
  ["that's one", "O them"],
  ["one down at snake fifty", "O them their S50"],
  ["one down in the snake", "O them"],
  ["two down", "O them"],
  ["three down", "O them"],
  ["got two", "O them ; O them"],
  ["enemy down", "O them"],
  ["got a kill", "O them"],
  ["G1", "O them"],
  ["G2", "O them"],
  ["G3", "O them"],
  ["g one", "O them"],
  ["gee two", "O them"],
  ["G won", "O them"],
  ["g1 g1", "O them"],
  ["I'm hit", "O me"],
  ["I'm out", "O me"],
  ["I'm dead", "O me"],
  ["I'm eliminated", "O me"],
  ["I got hit", "O me"],
  ["I got shot", "O me"],
  ["I just got hit", "O me"],
  ["I got bunkered", "O me"],
  ["they got me", "O me"],
  ["he got me", "O me"],
  ["I'm hit I'm hit", "O me"],
  ["I'm hit from snake fifty", "O me ; E their S50"],
  ["I got hit from D2", "O me ; E their D2"],
  ["snake fifty got me", "O me ; E their S50"],
  ["we lost snake one", "O us S1"],
  ["we lost our snake", "O us"],
  ["we lost D2", "O us D2"],
  ["we lost one", "O us"],
  ["we lost a guy", "O us"],
  ["we lost another one", "O us"],
  ["we lost one at D2", "O us D2"],
  ["lost our snake player", "O us"],
  ["man down", "O us"],
  ["teammate down", "O us"],
  ["teammate out", "O us"],
  ["one of ours is down", "O us"],
  ["our guy is out", "O us"],
  ["we're down one", "O us"],
  ["we're down a man", "O us"],
  ["man down at snake one", "O us S1"],
  ["man down at our dorito two", "O us D2"],
  ["player down at our snake one", "O us S1"],
  ["Tim down at our D2", "O us D2"],
  ["he's down at our snake", "O us"],
  ["got one, snake fifty", "O them their S50"],
  ["got him. D2.", "O them their D2"],
  ["one down, their home", "O them their HOME"],
  ["Tim went down at our D2", "O us D2"],
  ["snake fifty is gone", "O them their S50"],
  ["D2 is toast", "O them their D2"],
  ["home is out", "O them their HOME"],
  ["cake is down", "O them their CAKE"],
  ["their center is pinned", "P their CENTER"],
  ["we have center pinned", "P their CENTER"],
  ["their home is hot", "E their HOME"],
  ["got him snake fifty", "O them their S50"],
  ["got one D2", "O them their D2"],
  ["one down snake fifty", "O them their S50"],
  ["I shot him D2", "O them their D2"],
  ["I'm hit, they got me", "O me"],
  ["one down at our snake one", "O us S1"],
  ["that's two", "O them"]
];
const POS_REST = [
  ["they moved to snake fifty", "MV their S50"],
  ["he moved to D2", "MV their D2"],
  ["they moved up to snake two", "MV their S2"],
  ["he's moving to snake fifty", "MV their S50"],
  ["they're pushing to the fifty snake", "MV their S50"],
  ["he ran to D3", "MV their D3"],
  ["he just bumped to snake two", "MV their S2"],
  ["bumped to snake fifty", "MV their S50"],
  ["moved to D2", "MV their D2"],
  ["pushed up to D3", "MV their D3"],
  ["ran to their home", "MV their HOME"],
  ["he's moving up the snake", "MV~ their S2"],
  ["they're moving up the snake", "MV~ their S2"],
  ["he's crawling up the snake", "MV~ their S2"],
  ["he's pushing up the dorito side", "MV~ their D2"],
  ["he moved up the snake", "MV~ their S2"],
  ["snake one moved to snake two", "MV their S2 < their S1"],
  ["their D1 bumped to D2", "MV their D2 < their D1"],
  ["he moved from D1 to D2", "MV their D2 < their D1"],
  ["moved from snake one to snake fifty", "MV their S50 < their S1"],
  ["he went to D3 from D2", "MV their D3 < their D2"],
  ["he's pushing up the middle", "MV their CENTER"],
  ["Mike is in snake one", "MT S1"],
  ["Mike's in snake one", "MT S1"],
  ["Tyler is at D2", "MT D2"],
  ["Colby is on the fifty snake", "MT S50"],
  ["Will is in the snake", "MT~ S2"],
  ["Mike bumped to snake two", "MT S2"],
  ["Mike is moving to D2", "MT D2"],
  ["my guy is in snake one", "MT S1"],
  ["my buddy is at D2", "MT D2"],
  ["our guy is at home", "MT HOME"],
  ["our snake player is in snake two", "MT S2"],
  ["teammate at D2", "MT D2"],
  ["teammate in the snake", "MT~ S2"],
  ["we have a guy in snake one", "MT S1"],
  ["we have one in the snake", "MT~ S2"],
  ["we have someone at home", "MT HOME"],
  ["we have snake fifty pinned", "P their S50"],
  ["we got snake fifty pinned", "P their S50"],
  ["we've got D2 pinned down", "P their D2"],
  ["I have snake fifty pinned", "P their S50"],
  ["I've got him pinned at D2", "P their D2"],
  ["we have him pinned in snake fifty", "P their S50"],
  ["got snake fifty pinned", "P their S50"],
  ["Mike has snake fifty pinned", "P their S50"],
  ["my teammate has D2 pinned", "P their D2"],
  ["my teammate has them pinned down on snake fifty", "P their S50"],
  ["snake fifty is pinned", "P their S50"],
  ["D2 is pinned down", "P their D2"],
  ["their home is locked down", "P their HOME"],
  ["snake fifty is stuck", "P their S50"],
  ["snake fifty is still pinned", "P their S50"],
  ["he's pinned at D2", "P their D2"],
  ["he's pinned down in the snake", "P~ their S2"],
  ["I'm pinning snake fifty", "P their S50"],
  ["we're pinning D2", "P their D2"],
  ["I'm laning their home", "P their HOME"],
  ["our snake one is pinned", "MT S1"],
  ["I'm in D2", "ME D2"],
  ["I'm in snake one", "ME S1"],
  ["I'm at home", "ME HOME"],
  ["I'm home", "ME HOME"],
  ["I'm behind the cake", "ME CAKE"],
  ["I'm in the center", "ME CENTER"],
  ["I'm on the fifty snake", "ME S50"],
  ["I'm in the snake", "ME~ S1"],
  ["I'm D2", "ME D2"],
  ["I'm snake one", "ME S1"],
  ["I'm now in D3", "ME D3"],
  ["I'm still in D2", "ME D2"],
  ["I'm back at home", "ME HOME"],
  ["I'm pinned in snake one", "ME S1"],
  ["moving to snake one", "ME S1"],
  ["moving to D2", "ME D2"],
  ["moving up to D3", "ME D3"],
  ["I'm moving to snake two", "ME S2"],
  ["I'm going to D2", "ME D2"],
  ["going to snake one", "ME S1"],
  ["running to D2", "ME D2"],
  ["bumping to D3", "ME D3"],
  ["pushing to the fifty snake", "ME S50"],
  ["heading to snake corner", "ME SC"],
  ["falling back to home", "ME HOME"],
  ["I moved to D2", "ME D2"],
  ["I bumped to snake two", "ME S2"],
  ["I made it to snake one", "ME S1"],
  ["I got to D2", "ME D2"],
  ["moving up the snake", "ME~ S1"],
  ["I'm moving up the snake", "ME~ S1"],
  ["mark me at D2", "ME D2"],
  ["put me in snake one", "ME S1"],
  ["I'm in their snake fifty", "ME their S50"],
  ["three left", "C - 3"],
  ["two left", "C - 2"],
  ["one left", "C - 1"],
  ["four left", "C - 4"],
  ["there are two left", "C - 2"],
  ["only one left", "C - 1"],
  ["just two left", "C - 2"],
  ["three of them left", "C - 3"],
  ["they have two left", "C - 2"],
  ["they've got three left", "C - 3"],
  ["they're down to two", "C - 2"],
  ["two alive", "C - 2"],
  ["three remaining", "C - 3"],
  ["last one", "C - 1"],
  ["last guy", "C - 1"],
  ["it's two on three", "C 2 3"],
  ["two on three", "C 2 3"],
  ["three on two", "C 3 2"],
  ["it's three v two", "C 3 2"],
  ["3v2", "C 3 2"],
  ["2 on 1", "C 2 1"],
  ["three versus three", "C 3 3"],
  ["it's one on one", "C 1 1"],
  ["we have two left", "C 2 -"],
  ["we have three guys left", "C 3 -"],
  ["we're down to two", "C 2 -"],
  ["two of us left", "C 2 -"],
  ["it's just me", "C 1 -"],
  ["I'm the last one", "C 1 -"],
  ["just me", "C 1 -"],
  ["one on one", "C 1 1"],
  ["5 on 5", "C 5 5"],
  ["we're down a man", "O us"],
  ["he's got a lane on me from D1", "SH their D1"],
  ["D2's got me pinned", "SH their D2"],
  ["we lost the snake side", "O us"],
  ["going to the snake side", "ME~ S1"],
  ["one fifty snake", "E their S50"],
  ["I see their paint stream coming from the snake side", "SH~ their S2"],
  ["yeah that's because my teammate has them pinned down on snake fifty", "P their S50"],
  ["that's because we have D1 pinned", "P their D1"],
  ["they're pushing the snake", "E~ their S2"],
  ["got two", "O them ; O them"],
  ["got two and three left", "O them ; O them ; C - 3"],
  ["I'm in D2 and one in snake fifty", "ME D2 ; E their S50"],
  ["I'm in D2, snake fifty", "ME D2 ; E their S50"],
  ["snake fifty is out, three left", "O them their S50 ; C - 3"],
  ["one in snake one and one in dorito two", "E their S1 ; E their D2"],
  ["pinned from snake fifty and I'm in D2", "SH their S50 ; ME D2"],
  ["three left, snake fifty and D1", "C - 3 ; E their S50 ; E their D1"],,
  ["they moved to the middle", "MV their CENTER"],
  ["one their home", "E their HOME"],
  ["one at home", "E their HOME"],
  ["contact D2", "E their D2"],
  ["it's a three on two", "C 3 2"],
  ["he's making a move to D2", "MV their D2"],
  ["making a move to D2", "ME D2"],
  ["made it to snake one", "ME S1"],
  ["two dorito side", "E~ their D2; E~ their D2"],
  ["two snake fifty", "E their S50; E their S50"]
];
const MANGLED = [
  ["snake 50", "E their S50"],
  ["snake five zero", "E their S50"],
  ["snake five oh", "E their S50"],
  ["s fifty", "E their S50"],
  ["S50", "E their S50"],
  ["s 50", "E their S50"],
  ["S 50", "E their S50"],
  ["S-50", "E their S50"],
  ["es fifty", "E their S50"],
  ["ess fifty", "E their S50"],
  ["snake fifteen", "E their S50"],
  ["snack fifty", "E their S50"],
  ["sneak fifty", "E their S50"],
  ["snakes fifty", "E their S50"],
  ["fifty snake", "E their S50"],
  ["the fifty snake", "E their S50"],
  ["50 snake", "E their S50"],
  ["snake side fifty", "E their S50"],
  ["d two", "E their D2"],
  ["D2", "E their D2"],
  ["d 2", "E their D2"],
  ["D-2", "E their D2"],
  ["dee two", "E their D2"],
  ["dorito to", "E their D2"],
  ["dorito too", "E their D2"],
  ["dorito 2", "E their D2"],
  ["doritos two", "E their D2"],
  ["doritos 2", "E their D2"],
  ["dorita two", "E their D2"],
  ["burrito two", "E their D2"],
  ["torito one", "E their D1"],
  ["durito three", "E their D3"],
  ["d too", "E their D2"],
  ["d to", "E their D2"],
  ["snake to", "E their S2"],
  ["snake too", "E their S2"],
  ["s to", "E their S2"],
  ["snake won", "E their S1"],
  ["s won", "E their S1"],
  ["snake1", "E their S1"],
  ["dorito2", "E their D2"],
  ["dorito five oh", "E their D50"],
  ["dorito five zero", "E their D50"],
  ["the fifty dorito", "E their D50"],
  ["dorito fifteen", "E their D50"],
  ["d fifty", "E their D50"],
  ["D50", "E their D50"],
  ["one in snake 1", "E their S1"],
  ["one in S1", "E their S1"],
  ["guy at d two", "E their D2"],
  ["he's on the 50 snake", "E their S50"],
  ["pinned from s fifty", "SH their S50"],
  ["pinned from S50 and D1", "SH their S50 ; SH their D1"],
  ["snake fifty is out.", "O them their S50"],
  ["Snake fifty!", "E their S50"],
  ["SNAKE FIFTY", "E their S50"],
  ["snake-fifty", "E their S50"],
  ["Snake Fifty, Dorito Two!", "E their S50 ; E their D2"],
  ["one in snake one.", "E their S1"],
  ["D2!!", "E their D2"],
  ["snake corner", "E their SC"],
  ["dorito corner", "E their DC"],
  ["doritos corner", "E their DC"],
  ["burrito corner", "E their DC"],
  ["snake side corner", "E their SC"],
  ["d. c.", "E their DC"],
  ["d c", "E their DC"],
  ["s c", "E their SC"],
  ["dee see", "E their DC"],
  ["es see", "E their SC"],
  ["em tee", "E their MT"],
  ["M T", "E their MT"],
  ["m t", "E their MT"],
  ["one at MT", "E their MT"],
  ["one at the m t", "E their MT"],
  ["their MT", "E their MT"],
  ["one in the centre", "E their CENTER"],
  ["one in the middle", "E their CENTER"],
  ["their mid", "E their CENTER"],
  ["home base", "E their HOME"],
  ["one at home base", "E their HOME"],
  ["back center", "E their HOME"],
  ["one at the back center", "E their HOME"],
  ["their start", "E their BASE"],
  ["one at the start box", "E their BASE"],
  ["one at maya", "E their MAYA"],
  ["one at mya", "E their MAYA"],
  ["snake side", "E~ their S2"],
  ["dorito side", "E~ their D2"],
  ["doritos side", "E~ their D2"],
  ["their snake", "E~ their S2"],
  ["their snake side", "E~ their S2"],
  ["their dorito", "E~ their D2"],
  ["their dorito side", "E~ their D2"],
  ["enemy snake side", "E~ their S2"],
  ["snake snake", "E~ their S2"],
  ["snake snake snake", "E~ their S2"],
  ["dorito dorito", "E~ their D2"],
  ["doritos doritos", "E~ their D2"],
  ["snake player", "E~ their S2"],
  ["the snake guy", "E~ their S2"],
  ["dorito player", "E~ their D2"],
  ["one in the snake", "E~ their S2"],
  ["one in the dorito", "E~ their D2"],
  ["one in the doritos", "E~ their D2"],
  ["one on the snake side", "E~ their S2"],
  ["one on the dorito side", "E~ their D2"],
  ["one snake side", "E~ their S2"],
  ["there snake fifty", "E their S50"],
  ["there dorito two", "E their D2"],
  ["snake fifty on their side", "E their S50"],
  ["snake fifty their side", "E their S50"],
  ["their side snake fifty", "E their S50"],
  ["enemy snake fifty", "E their S50"],
  ["opposite snake fifty", "E their S50"],
  ["one near the cake", "E their CAKE"],
  ["one near snake one", "E their S1"],
  ["he's near their home", "E their HOME"],
  ["I'm near the cake", "ME CAKE"],
  ["one in our snake one", "E S1"],
  ["he's in our snake fifty", "E S50"],
  ["one at our home", "E HOME"],
  ["enemy at our D1", "E D1"],
  ["got him at our snake fifty", "O them S50"],,
  ["home home", "E their HOME"],
  ["cake cake cake", "E their CAKE"],
  ["maya maya", "E their MAYA"],
  ["Home! Home!", "E their HOME"]
];
const WAKE = [
  ["Jarvis who's left", "Q who"],
  ["Jarvis, who's left?", "Q who"],
  ["jarvis who is left", "Q who"],
  ["Jarvis whos left", "Q who"],
  ["Jarvis who's alive", "Q who"],
  ["Jarvis who's up", "Q who"],
  ["Jarvis where are they", "Q who"],
  ["Jarvis where they at", "Q who"],
  ["Jarvis where is everyone", "Q who"],
  ["Jarvis what do we know", "Q who"],
  ["Jarvis sitrep", "Q who"],
  ["Jarvis status", "Q who"],
  ["Jarvis status report", "Q who"],
  ["Jarvis give me a sitrep", "Q who"],
  ["Jarvis who do they have left", "Q who"],
  ["Jarvis what's left", "Q who"],
  ["Jarvis, where do I go", "Q go"],
  ["Jarvis where do I go?", "Q go"],
  ["Jarvis where should I go", "Q go"],
  ["Jarvis where to", "Q go"],
  ["Jarvis what do I do", "Q go"],
  ["Jarvis what should I do", "Q go"],
  ["Jarvis what now", "Q go"],
  ["Jarvis what's the move", "Q go"],
  ["Jarvis what's the play", "Q go"],
  ["Jarvis next move", "Q go"],
  ["Jarvis should I push", "Q go"],
  ["Jarvis can I move", "Q go"],
  ["Jarvis coach me", "Q go"],
  ["Jarvis am I open", "Q open"],
  ["Jarvis am I open?", "Q open"],
  ["Jarvis am I safe", "Q open"],
  ["Jarvis am I exposed", "Q open"],
  ["Jarvis am I clear", "Q open"],
  ["Jarvis who can see me", "Q open"],
  ["Jarvis who's on me", "Q open"],
  ["Jarvis is there a lane on me", "Q open"],
  ["Jarvis is anyone on me", "Q open"],
  ["Jarvis any lanes on me", "Q open"],
  ["Jarvis what's the count", "Q count"],
  ["Jarvis what is the count?", "Q count"],
  ["Jarvis count", "Q count"],
  ["Jarvis how many left", "Q count"],
  ["Jarvis how many are left", "Q count"],
  ["Jarvis how many do they have", "Q count"],
  ["Jarvis what's the score", "Q count"],
  ["Jarvis numbers", "Q count"],
  ["Jarvis head count", "Q count"],
  ["Jarvis how much time", "Q time"],
  ["Jarvis how much time left", "Q time"],
  ["Jarvis how much time do we have", "Q time"],
  ["Jarvis how long", "Q time"],
  ["Jarvis time", "Q time"],
  ["Jarvis time check", "Q time"],
  ["Jarvis what's the time", "Q time"],
  ["Jarvis clock", "Q time"],
  ["Jarvis repeat", "Q repeat"],
  ["Jarvis repeat that", "Q repeat"],
  ["Jarvis say again", "Q repeat"],
  ["Jarvis say that again", "Q repeat"],
  ["Jarvis again", "Q repeat"],
  ["Jarvis what", "Q repeat"],
  ["Jarvis what was that", "Q repeat"],
  ["Jarvis come again", "Q repeat"],
  ["Jarvis one more time", "Q repeat"],
  ["Jarvis can you repeat that please", "Q repeat"],
  ["Jarvis quiet", "K quiet"],
  ["Jarvis be quiet", "K quiet"],
  ["Jarvis shut up", "K quiet"],
  ["Jarvis silence", "K quiet"],
  ["Jarvis mute", "K quiet"],
  ["Jarvis stop talking", "K quiet"],
  ["Jarvis tactical", "K tactical"],
  ["Jarvis tactical mode", "K tactical"],
  ["Jarvis go tactical", "K tactical"],
  ["Jarvis no hype", "K tactical"],
  ["Jarvis just calls", "K tactical"],
  ["Jarvis full", "K full"],
  ["Jarvis full voice", "K full"],
  ["Jarvis full mode", "K full"],
  ["Jarvis hype me up", "K full"],
  ["Jarvis talk to me", "K full"],
  ["Jarvis unmute", "K full"],
  ["Jarvis ring view", "K ring"],
  ["Jarvis ring", "K ring"],
  ["Jarvis radar", "K ring"],
  ["Jarvis minimap", "K ring"],
  ["Jarvis zoom in", "K ring"],
  ["Jarvis full field", "K field"],
  ["Jarvis full field view", "K field"],
  ["Jarvis field view", "K field"],
  ["Jarvis full map", "K field"],
  ["Jarvis whole field", "K field"],
  ["Jarvis show the whole field", "K field"],
  ["Jarvis zoom out", "K field"],
  ["Jarvis new point", "K newpoint"],
  ["Jarvis next point", "K newpoint"],
  ["Jarvis new game", "K newpoint"],
  ["Jarvis reset", "K newpoint"],
  ["Jarvis start over", "K newpoint"],
  ["Jarvis start a new point", "K newpoint"],
  ["Jarvis scratch that", "K undo"],
  ["Jarvis undo", "K undo"],
  ["Jarvis undo that", "K undo"],
  ["Jarvis never mind", "K undo"],
  ["Jarvis nevermind", "K undo"],
  ["Jarvis cancel that", "K undo"],
  ["Jarvis take that back", "K undo"],
  ["Jarvis that's wrong", "K undo"],
  ["Jarvis my bad", "K undo"],
  ["Jarvis scratch the last one", "K undo"],
  // teams swap ends between points: he now starts from the other end of the field
  ["Jarvis switch sides", "K flip"],
  ["Jarvis, swap sides", "K flip"],
  ["Jarvis flip the map", "K flip"],
  ["Jarvis we're on the other side", "K flip"],
  ["Jarvis, we're on the other side now", "K flip"],
  ["Jarvis flip", "K flip"],
  ["Jarvis flip it around", "K flip"],
  ["Jarvis we switched sides", "K flip"],
  ["Jarvis we're switching sides", "K flip"],
  ["Jarvis switch ends", "K flip"],
  ["Jarvis change sides", "K flip"],
  ["Jarvis turn the map around", "K flip"],
  ["Jarvis switch to the other side", "K flip"],
  ["Jarvis we start from the other end", "K flip"],
  ["Jarvis other side", "K flip"],
  ["hey jarvis swap sides please", "K flip"],
  ["Jarvis, sides", "NONE"],
  ["Jarvis turn the map", "K ring"],
  ["hey Jarvis who's left", "Q who"],
  ["ok Jarvis quiet", "K quiet"],
  ["okay jarvis, time check", "Q time"],
  ["yo jarvis where do I go", "Q go"],
  ["service who's left", "NONE"],      // v0.7.4: "service" is no longer a wake word
  ["jar vis who's left", "Q who"],
  ["travis who's left", "Q who"],
  ["java's who's left", "Q who"],
  ["javas who's left", "Q who"],
  ["jarvus what's the count", "Q count"],
  ["jervis how much time", "Q time"],
  ["javis repeat", "Q repeat"],
  ["jarvas quiet", "K quiet"],
  ["JARVIS! QUIET!", "K quiet"],
  ["Jarvis. Who's left?", "Q who"],
  ["Jarvis, snake fifty", "E their S50"],
  ["Jarvis one in snake one", "E their S1"],
  ["Jarvis I'm in D2", "ME D2"],
  ["jarvis got one", "O them"],
  ["jarvis three left", "C - 3"],
  ["service pinned from snake fifty", "NONE"],      // v0.7.4: "service" is no longer a wake word (and is not a callout word)
];
// Whose side a bunker name means: an enemy callout means THEIR side, "I'm in" / a teammate / "we lost" mean OUR side,
// and a spoken "our" / "their" always wins. (Many of these are in the tables above too; here they stand side by side.)
const SIDES = [
  ["snake fifty", "E their S50"], ["one in snake one", "E their S1"], ["pinned from D2", "SH their D2"], ["D2 is out", "O them their D2"],
  ["bumped to D2", "MV their D2"], ["D2 is pinned", "P their D2"], ["got him at D2", "O them their D2"], ["one in the center", "E their CENTER"],
  ["I'm in D2", "ME D2"], ["moving to D2", "ME D2"], ["Mike is in D2", "MT D2"], ["we lost D2", "O us D2"], ["man down at D2", "O us D2"], ["I'm in the center", "ME CENTER"],
  ["one in our D2", "E D2"], ["pinned from our D2", "SH D2"], ["got him at our D2", "O them D2"], ["he moved to our D2", "MV D2"], ["one at our center", "E CENTER"],
  ["one in our snake", "E~ S2"], ["our D2 is out", "O us D2"], ["we lost our D2", "O us D2"], ["our D2 is pinned", "MT D2"],
  ["I'm in their D2", "ME their D2"], ["Mike is in their D2", "MT their D2"], ["I'm in their snake", "ME~ their S1"], ["their D2", "E their D2"], ["their D2 is out", "O them their D2"],
  ["our D2", "NONE"], ["our snake", "NONE"]
];
// A 5 v 5 game: up to five bunkers in one callout, and two or three players sharing one bunker ("two on D2" is two marks
// there, at most three a bunker). The same for our side ("two of us in snake fifty").
const COUNTED = [
  ["two on D2", "E their D2; E their D2"], ["2 in the snake fifty", "E their S50; E their S50"], ["three at home", "E their HOME; E their HOME; E their HOME"],
  ["two at their dorito one", "E their D1; E their D1"], ["a couple on D3", "E their D3; E their D3"], ["a pair on D3", "E their D3; E their D3"],
  ["one on D2", "E their D2"], ["there are two in D2", "E their D2; E their D2"], ["there's three on the snake fifty", "E their S50; E their S50; E their S50"],
  ["I see two guys on D2", "E their D2; E their D2"], ["I've got two at D2", "E their D2; E their D2"], ["they have two on D2", "E their D2; E their D2"],
  ["two of them on D2", "E their D2; E their D2"], ["spotted two players behind the cake", "E their CAKE; E their CAKE"],
  ["four on D2", "E their D2; E their D2; E their D2"], ["five on D2", "E their D2; E their D2; E their D2"],
  ["two in the dorito", "E~ their D2; E~ their D2"], ["two on our D2", "E D2; E D2"], ["two at our home", "E HOME; E HOME"],
  ["two on D2 and one at home", "E their D2; E their D2; E their HOME"], ["there's one on D2 and two at home", "E their D2; E their HOME; E their HOME"],
  ["two on D2, one on D3", "E their D2; E their D2; E their D3"], ["two on D2 and D3", "E their D2; E their D3"],
  ["three on D2, three on D3 and two at home", "E their D2; E their D2; E their D2; E their D3; E their D3; E their D3; E their HOME; E their HOME"],
  ["snake fifty, D2, D3, home and the cake", "E their S50; E their D2; E their D3; E their HOME; E their CAKE"],
  ["snake fifty D2 D3 home and cake", "E their S50; E their D2; E their D3; E their HOME; E their CAKE"],
  ["I see snake fifty, D2, D3, home and cake", "E their S50; E their D2; E their D3; E their HOME; E their CAKE"],
  ["their snake fifty, their D2, their D3, their home and their cake", "E their S50; E their D2; E their D3; E their HOME; E their CAKE"],
  ["snake fifty and home", "E their S50; E their HOME"], ["eyes on snake fifty and home", "E their S50; E their HOME"],
  ["one on D2, one on D3, one at home, one at the cake, one in snake fifty", "E their D2; E their D3; E their HOME; E their CAKE; E their S50"],
  ["snake fifty, D2, D3, home and the cake are out", "O them their S50; O them their D2; O them their D3; O them their HOME; O them their CAKE"],
  ["two of us in snake fifty", "MT S50; MT S50"], ["there are two of us in snake fifty", "MT S50; MT S50"], ["we have two in D2", "MT D2; MT D2"],
  ["we've got two in the snake", "MT~ S2; MT~ S2"], ["a couple of us at home", "MT HOME; MT HOME"], ["three teammates in snake fifty", "MT S50; MT S50; MT S50"],
  ["five left", "C - 5"], ["they have five left", "C - 5"], ["it's five on five", "C 5 5"], ["five of us left", "C 5 -"], ["four on five", "C 4 5"]
];
// Chatter, half sentences, shouting without a bunker, numbers alone, near-misses, plans, orders to teammates, doubt,
// denial, questions without the wake word. Every one of them must come back as kind 'none'.
const NEGATIVE = [
  "switch sides", "swap sides", "flip the map", "we're on the other side", "other side", "we switched sides", "flip",
  "go go go", "push push push", "move up", "move", "let's go", "come on", "nice shot", "good game", "good job guys", "that was close", "oh my god",
  "what the hell", "are you serious", "I need paint", "I'm out of paint", "I'm out of air", "I'm out of pods", "anybody got a pod", "throw me a pod",
  "my hopper is jammed", "my gun is down", "gun's down", "my marker's broken", "I'm reloading", "reloading", "loading", "cover me",
  "cover me I'm reloading", "on me", "help", "help me out here", "watch out", "heads up", "look out", "behind you", "on your left", "on your right",
  "left side", "right side", "to the left", "other side", "he's right there", "right there", "over there", "where is he", "where are they",
  "where did he go", "who's left", "how many left", "is anyone in the snake", "is there anyone at home", "who's in the snake",
  "who is playing snake", "are you playing dorito", "what about the snake", "snake fifty?", "is he in snake one?", "did you get him",
  "did you see that", "what's the count", "how much time", "quiet", "tactical", "repeat", "undo", "scratch that", "new point", "full field",
  "ring view", "reset", "time", "time check", "ten seconds", "ten second warning", "three two one go", "one two three", "one", "two", "three",
  "fifty", "five", "50", "fifty fifty", "1 2 3", "hit", "out", "down", "dead", "clear", "all clear", 
  "they're out", "home", "center", "middle", "corner", "base", "cake", "tree", "brick", "can", "temple", "mt", "the middle", "the corner",
  "snake three", "snake nine", "snake four", "dorito seven", "dorito nine", "S4", "D9", "D7", "snake 51", "snake five", "one in snake three",
  "guy at dorito nine", "snake is clear", "snake fifty is clear", "dorito side is clear", "clear snake", "nobody in the snake", "nobody at home",
  "no one in snake one", "nothing in the snake", "he's not in snake one", "they're not at home", "I'm not in D2", "not snake fifty",
  "no not snake fifty", "he was in snake one", "they were in the snake", "I think he's in the snake", "maybe snake fifty",
  "snake fifty or dorito one", "could be snake fifty", "if he's in the snake", "watch the snake", "watch snake fifty", "watch your dorito side",
  "shoot the snake", "shoot snake fifty", "lane the snake", "put paint on snake fifty", "hit the snake", "gun on D2", "go snake one",
  "go to snake one", "go dorito", "push the snake", "push dorito side", "take the snake", "take snake one", "you take dorito one",
  "I'll take the snake", "I got snake", "I got dorito", "I got D1", "we got the snake", "got the snake", "you go dorito I'll go snake",
  "Mike stays home", "I'm playing snake", "I'm going snake", "I'm playing dorito this point", "snake one go", "snake fifty go go go",
  "go go go snake fifty", "dorito two push", "bump snake two", "move to snake one", "move to the fifty", "run to D2", "get to the snake",
  "get in the snake", "stay home", "stay in the snake", "hold the snake", "hold home", "snake side push", "dorito side go", "our snake fifty",
  "our snake one", "our home", "my home", "the snake guy is good", "they have a good snake player", "I like the snake side", "snake side is better",
  "that snake is long", "nice snake", "snake", "dorito chips", "I want a burrito", "let's get a burrito after this", "I'm going home",
  "let's go home", "time to go home", "take me home", "I'm done", "we're done", "I'm good", "I'm set", "I'm ready", "I'm in", "I'm moving", "moving",
  "moving up", "moving to the left", "bumping", "pinned", "I'm pinned", "pinned from the left", "pinned from both sides", "pinned from over there",
  "taking paint", "paint check", "check", "paint", "they're pushing", "he's moving", "he's moving up", "they moved", "bumped", "got it", "got you",
  "I got you", "get him", "kill him", "shoot him", "hit him", "one more", "two more", "one more game", "last game", "down one", "dinner is at home",
  "my mom is at home", "the ref is in the snake", "ref is at snake one", "ball is in the snake", "the paint is in the car", "air is at the base",
  "everyone is at home", "mike is at home", "tim is in the middle", "he got him", "I lost him", "lost him", "lost the snake", "lost snake one",
  "we lost", "we lost the point", "we lost that one", "we won", "we got this", "got this", "they got this", "it's over", "game over", "point over",
  "service is slow here", "travis is late", "java's good", "G", "g g", "gee", "D", "S", "S S", "snake snake fifty fifty", "fifty snake fifty",
  "snake fifty dorito", "one in", "one at", "guy at", "he's in", "he's on the", "I'm in the", "pinned from", "getting shot from", "they moved to",
  "we have pinned", "is out", "is pinned", "snake fifty is", "snake fifty has", "snake fifty and", "and snake", "the the the", "uh", "um snake uh",
  "will is out", "will is home", "mike is out", "the snake fifty is out of paint", "snake fifty is out of the game", "I'm out of here",
  "I'm in trouble", "I'm on it", "I'm on my way", "on my way to snake one", "he's going home", "they're going to win", "moving on",
  "it's two on two tomorrow", "three left turns", "two left feet", "turn left", "left", "one left one right", "I have two left",
  "I have two pods left", "we have two pods left", "there's two left in the box", "last one I swear", "got one right here", "got him good",
  "shot him twice", "snake fifty is hot today", "it's hot", "he's hot", "home is where the heart is", "there is a snake",
  "there's a snake in the grass", "I saw a snake", "I see a snake", "seeing double", "contact lenses", "enemy team is good", "their home field",
  "their home bunker is big", "their snake is long", "one at a time", "one in a million", "one on one drill", "two on two drill", "snack time",
  "sneak attack", "burrito", "doritos", "steak fifty", "snake bite", "snake eyes", "dorito dust", "d day", "s curve", "d minus", "the d", "50 cal",
  "fifty bucks", "two fifty", "one fifty", "five oh", "1 50", "to do", "too much", "for real", "for sure", "door two", "the rito two", "snake city",
  "s for", "d for", "the two", "the one", "as fifty", "is fifty", "snake fit tea", "sixty", "fifteen", "snakes", "sneak", "dc", "sc", "see", "tea",
  "empty", "I'm hit question", "our snake", "our dorito side", "my snake", "snake fifty or D2", "snake fifty and the", "one in snake one or two",
  "he might be in snake one", "should be snake fifty", "would be D2", "snake fifty I think", "snake fifty maybe", "snake fifty never mind",
  "no snake fifty", "never mind snake fifty", "that was snake fifty", "snake fifty was hot", "if you see snake fifty", "check snake fifty",
  "check the snake", "look at snake fifty", "look snake side", "you watch snake fifty", "I'll watch the snake", "I'm watching snake fifty",
  "I got eyes on the snake side for you", "keep an eye on D2", "who has snake fifty", "who's got the snake", "does anyone see snake fifty",
  "can you see D2", "do you have a lane on snake fifty",
  // doubt and the past inside a "<anything> down at our ..." callout; head counts no team has; sentences cut short
  "he was down at our snake one", "maybe down at our snake", "probably down at our snake one", "should be down at our D2", "fifty left",
  "twenty left", "thirty on thirty", "it's twenty on twenty", "they have forty left", "we have fifty left", "a hundred left", "16 left",
  "snake fifty and then", "snake fifty plus", "he's shooting at me from", "got him at", "one in the", "moving to", "I'm", "they're in",
  // everyday words that happen to be bunker names, in everyday sentences
  "lost one", "sit down at our base", "come sit down at our home", "get down at our snake", "calm down at our base", "cake is gone", "the cake is done", "the tree is toast", "home is hot", "home has one", "the middle is live", "center is pinned", "the cake is stuck", "base is locked down", "home got one",
  // without "at", an everyday word is not a bunker: "one cake" is a cake
  "one mid", "one home", "one cake", "one tree", "one base", "one brick", "walked to the middle", "moved to home", "got one home", "got him home", "one down home", "far snake fifty", "near snake fifty",
  "made it", "that's", "it's a three", "making a move", "we lost will", "can can", "two two",
  // counts that are not players at a bunker: six at one bunker, an everyday word without "at", "got two" (eliminations?),
  // a list with no name that stands alone, or without "and" or a pause, or of six bunkers, or in the past
  "six on D2", "ten on D2", "two cake", "two home", "I got two at D2", "we got two at D2", "home and the cake", "snake fifty home", "snake fifty and dorito",
  "snake fifty, D2, D3, home, cake and tree", "there were two on D2", "maybe two on D2"
];

// ---------- 2. callouts that lean on what is already known ----------
function P(id, team, spotName, ageMs, extra) {
  const s = spot(F, spotName);
  return Object.assign({ id, team, x: s.x, y: s.y, spot: spotName, seenAt: NOW - ageMs }, extra || {});
}
function ST(players, more) { return Object.assign({ alive: { us: 5, them: 5 }, point: null, me: null, players, shot: null, uavUntil: 0 }, more || {}); }
const WITH_STATE = [
  // "the snake side" is whoever was last reported in their snake, if anyone was (within 30 s)
  ['pinned from the snake side', 'SH their S50', ST([P('e1', 'them', 'their S50', 5000)]), 'a known snake player is the one shooting'],
  ['one in the snake', 'E their S1', ST([P('e1', 'them', 'their S1', 20000)]), 'a known snake player is refreshed where he is'],
  ['one in the snake', 'E~ their S2', ST([P('e1', 'them', 'their S1', 31000)]), 'someone last reported 31 s ago is not "known" any more'],
  ['one in the snake', 'E~ their S2', ST([P('e1', 'them', 'their S1', 2000, { out: true, outAt: NOW - 2000 })]), 'an eliminated player is not the snake player'],
  ['one in the snake', 'E~ their S2', ST([P('t1', 'us', 'S1', 2000)]), 'a teammate in our snake is not their snake player'],
  ['one in the snake', 'E~ their S2', ST([P('e1', 'them', 'their MAYA', 2000)]), '"the snake" is the snake itself, not everything on that side'],
  ['one on the snake side', 'E their MAYA', ST([P('e1', 'them', 'their MAYA', 2000)]), '"snake side" is that whole side of the field'],
  ['one in the snake', 'E their S50', ST([P('e1', 'them', 'their S1', 9000), P('e2', 'them', 'their S50', 3000)]), 'two known: the latest report'],
  ['pinned from the snake side', 'SH~ their S2', ST([P('e1', 'them', 'their S2', 4000, { approx: true })]), 'a guess stays a guess'],
  ['one in our snake', 'E S50', ST([P('e1', 'them', 'S50', 4000)]), 'an enemy known in OUR snake'],
  ['one in the snake', 'E S50', ST([P('e1', 'them', 'S50', 4000)]), 'the snake player may have crossed the fifty'],
  ['one in their snake', 'E~ their S2', ST([P('e1', 'them', 'S50', 4000)]), '"their snake" does not mean the one known in ours'],
  ['one in the dorito side', 'E their D3', ST([P('e1', 'them', 'their D3', 4000)]), 'dorito side, known'],
  // an elimination on a side: the known player there, else no spot at all
  ['their snake is out', 'O them their S2', ST([P('e1', 'them', 'their S2', 8000)]), 'the known snake player is the one out'],
  ['got the snake player', 'O them their S2', ST([P('e1', 'them', 'their S2', 8000)]), 'got the snake player'],
  ['got one in the snake', 'O them their S50', ST([P('e1', 'them', 'their S50', 8000)]), 'got one in the snake'],
  ['their snake is out', 'O them', ST([]), 'nobody known there: the count changes, no spot is made up'],
  ['we lost our snake', 'O us S1', ST([P('t1', 'us', 'S1', 8000)]), 'our known snake player is the one out'],
  ['we lost our snake', 'O us', ST([P('e1', 'them', 'S1', 8000)]), 'an enemy in our snake is not our snake player'],
  // moving up a lane: one bunker on from where he was last reported
  ["he's moving up the snake", 'MV their S2 < their S1', ST([P('e1', 'them', 'their S1', 6000)]), 'from snake one to snake two'],
  ["he's moving up the snake", 'MV their S50 < their S2', ST([P('e1', 'them', 'their S2', 6000)]), 'from snake two to the fifty'],
  ["he's moving up the snake", 'MV their S50', ST([P('e1', 'them', 'their S50', 6000)]), 'already on the fifty: stays there'],
  ["he's moving up the dorito side", 'MV their D2 < their D1', ST([P('e1', 'them', 'their D1', 6000)]), 'dorito lane'],
  ["he's moving up the snake", 'MV~ their S2', ST([]), 'nobody known: a guess'],
  // "bumped to X": the one known enemy close by on that side is the mover
  ['he bumped to D2', 'MV their D2 < their D1', ST([P('e1', 'them', 'their D1', 6000)]), 'the known D1 player bumped'],
  ['bumped to snake fifty', 'MV their S50 < their S2', ST([P('e1', 'them', 'their S2', 6000), P('e2', 'them', 'their D1', 1000)]), 'the nearest on the same side'],
  ['he bumped to D2', 'MV their D2', ST([P('e1', 'them', 'their S1', 6000)]), 'an enemy across the field did not bump there'],
  ['he bumped to D2', 'MV their D2', ST([P('e1', 'them', 'their D1', 6000), P('e2', 'them', 'their D2', 2000)]), 'someone is already marked there: nobody is moved'],
  ['he bumped to D2', 'MV their D2', ST([P('e1', 'them', 'their D1', 40000)]), 'a 40 s old mark is not moved'],
  ['he moved from snake one to snake two', 'MV their S2 < their S1', ST([P('e1', 'them', 'their D1', 6000)]), 'a spoken "from" wins'],
  // me
  ['moving up the snake', 'ME S2', ST([], { me: { x: -51.4, y: 25, spot: 'S1' } }), 'I am in snake one: next is snake two'],
  ['moving up the snake', 'ME S50', ST([], { me: { x: -51.4, y: 15, spot: 'S2' } }), 'from snake two to the fifty'],
  ['moving up the snake', 'ME S50', ST([], { me: { x: -51.4, y: 5, spot: 'S50' } }), 'on the fifty already'],
  ['moving up the snake', 'ME~ S1', ST([], { me: { x: 46, y: 35.5, spot: 'D2' } }), 'I was not in the snake: its first bunker, as a guess'],
  ["I'm in the snake", 'ME S2', ST([], { me: { x: -51.4, y: 15, spot: 'S2' } }), 'already known in the snake: stays'],
  ["I'm in the snake", 'ME~ S1', ST([], { me: null }), 'not known: the first snake bunker, as a guess'],
  // teammates
  ['Will is in the snake', 'MT S2', ST([P('t1', 'us', 'S2', 8000)]), 'a known teammate in our snake'],
  ['Will is in the snake', 'MT~ S2', ST([]), 'no teammate known there: a guess'],
  // exact names never depend on the state
  ['snake fifty', 'E their S50', ST([P('e1', 'them', 'their S1', 1000)]), 'an exact bunker is taken as said']
];

// ---------- 3. custom layout: bunkers renamed, twins, no CENTER / HOME ----------
const CUSTOM = { name: 'Custom test field', width: 100, length: 140, pieces: [
  { type: 'snake', x: -40, y: 20, rot: 90 }, { type: 'snake', x: -40, y: 8, rot: 90 },
  { type: 'temple', x: 0, y: 0, rot: 0, mid: true, label: 'TOWER' },
  { type: 'can', x: -30, y: 45 }, { type: 'can', x: 28, y: 45 },
  { type: 'dorito', x: 36, y: 30, rot: 0 }, { type: 'dorito', x: 38, y: 12, rot: 0 },
  { type: 'brick', x: 0, y: 30, rot: 0, label: 'GOD' },
  { type: 'gbrick', x: 10, y: 55, rot: 0 }
] };
const FC = loadField(CUSTOM);
const CUSTOM_ROWS = [
  ['one at the tower', 'E their TOWER'], ['their tower', 'E their TOWER'], ["I'm at the tower", 'ME TOWER'], ['tower is out', 'O them their TOWER'],
  ['tower', 'NONE'],
  ['one in the middle', 'E their TOWER'], ['one in the center', 'E their TOWER'], ['their mid', 'E their TOWER'],
  ['one at home', 'E their BASE'], ["I'm home", 'ME BASE'], ['one at their base', 'E their BASE'],
  ['one at god', 'E their GOD'], ['their god', 'E their GOD'], ['pinned from their god', 'SH their GOD'],
  ['big brick', 'E their BIG BRICK'], ['one behind the big brick', 'E their BIG BRICK'], ["I'm behind the big brick", 'ME BIG BRICK'],
  ['can one', 'E their CAN 1'], ['one at can two', 'E their CAN 2'], ['can 2 is out', 'O them their CAN 2'],
  ['one at the snake can', 'E their CAN 1'], ['one at the snake side can', 'E their CAN 1'], ['one at the dorito can', 'E their CAN 2'],
  ['pinned from the dorito side can', 'SH their CAN 2'], ["I'm at the snake can", 'ME CAN 1'],
  ['one at the can', 'NONE'], ['can', 'NONE'],
  ['snake fifty', 'E their S50'], ['snake one', 'E their S1'], ['dorito two', 'E their D2'], ['D1', 'E their D1'],
  ['one on the fifty', 'E their S50'], ['fifty', 'NONE'],
  ['one in the snake', 'E~ their S1'], ['pinned from the dorito side', 'SH~ their D1'], ["I'm in the snake", 'ME~ S1'],
  // names this field does not have
  ['snake two', 'NONE'], ['dorito three', 'NONE'], ['dorito fifty', 'NONE'], ['one at the cake', 'NONE'], ['one at maya', 'NONE'],
  ['snake corner', 'NONE'], ['dorito corner', 'NONE'], ['one at MT', 'NONE'], ['one at the tree', 'NONE'], ['one at the temple', 'NONE'],
  ['one at the brick', 'NONE'], ['their snake two', 'NONE'],
  // general words stand in where this field leaves no doubt: "home" is the base, "center" the bunker on the middle
  ['their home bunker', 'E their BASE'], ['their center bunker', 'E their TOWER'],
  // things that need no bunker work on any field
  ['got one', 'O them'], ['three left', 'C - 3'], ["I'm hit", 'O me'], ['Jarvis who\'s left', 'Q who'], ['Jarvis quiet', 'K quiet']
];

// ---------- 4. the checks ----------
section('the module');
check('loads with require(): parse, apply, track, answer are functions', ['parse', 'apply', 'track', 'answer'].every((k) => typeof C[k] === 'function'));
(function () {
  const box = { window: {} };      // a browser has no module, no require: only window
  let err = null;
  try { vm.runInNewContext(fs.readFileSync(FILE, 'utf8'), box); } catch (e) { err = e; }
  const W = box.window.CALLOUTS;
  check('loads with <script src>: window.CALLOUTS has parse, apply, track, answer', !err && W && ['parse', 'apply', 'track', 'answer'].every((k) => typeof W[k] === 'function'), String(err));
  let r = null;
  try { r = W.parse('one in snake one', { F, state: null, now: NOW }); } catch (e) { err = e; }
  check('works with no DOM, no timers, no console in sight (pure functions)', !err && r && r.kind === 'event' && r.events[0].spot === 'their S1', String(err));
})();
check('the wake words are published (CALLOUTS.WAKE_WORDS), a small set', Array.isArray(C.WAKE_WORDS) && C.WAKE_WORDS.indexOf('jarvis') >= 0 && C.WAKE_WORDS.length <= 12, C.WAKE_WORDS);
(function () {
  const src = fs.readFileSync(FILE, 'utf8');
  check('code: no clock, no timers, no randomness, no DOM in the module', !/Date\.now|new Date|setTimeout|setInterval|Math\.random|document\.|localStorage|performance\./.test(src));
})();

run(POS_ENEMY, 'an enemy is at ... (a bare bunker name means THEIR side)');
run(POS_SHOT, 'I am being shot at from ...');
run(POS_OUT, 'eliminations: theirs, ours, mine');
run(POS_REST, 'moves, teammates, pinned, where I am, head counts, several callouts in one breath');
run(MANGLED, 'spoken forms and the usual speech-recogniser manglings');
run(SIDES, 'side defaults: enemy callouts mean THEIR side, "I\'m in" and teammates OUR side, a spoken "our" / "their" wins');
run(WAKE, 'questions and commands after the wake word');
run(COUNTED, 'a 5 v 5 game: up to five bunkers in one callout, two or three at one bunker, ours too');

section('the same words as different recognisers write them');
(function () {
  const rows = POS_ENEMY.concat(POS_SHOT, POS_OUT, POS_REST, MANGLED, SIDES, WAKE, COUNTED);
  const eq = (u, row) => { let r; try { r = C.parse(u, { F, state: null, now: NOW }); } catch (e) { return false; } return same(got(r), expectOf(row[1])); };
  const variants = [
    ['with a capital and a full stop ("Snake fifty.")', (u) => u.charAt(0).toUpperCase() + u.slice(1).replace(/[.!?]+$/, '') + '.'],
    ['shouted in capitals ("SNAKE FIFTY!")', (u) => u.toUpperCase().replace(/[.!?]+$/, '') + '!'],
    ['with spaces around and doubled inside', (u) => '  ' + u.replace(/ /g, '  ') + '  '],
    ['with numbers as digits ("snake 50", "1 in snake 1", "3 left")', (u) => u.replace(/\b(one|two|three|four|five|fifty)\b/gi, (w) => ({ one: '1', two: '2', three: '3', four: '4', five: '5', fifty: '50' })[w.toLowerCase()])],
    ['with digits as words ("d two", "s fifty")', (u) => u.replace(/\b(\d+)\b/g, (w) => ({ 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 50: 'fifty' })[w] || w).replace(/\b([sdg])(1|2|3|50)\b/gi, (m, l, n) => l + ' ' + ({ 1: 'one', 2: 'two', 3: 'three', 50: 'fifty' })[n])],
    ['with curly apostrophes ("I\u2019m in D2")', (u) => u.replace(/'/g, '\u2019')],
    ['with the apostrophes left out ("im in d2", "hes on the fifty snake")', (u) => u.replace(/\b(I'm|he's|she's|they're|who's|what's|there's|that's|it's)\b/gi, (w) => w.replace("'", ''))]
  ];
  variants.forEach((v) => {
    const off = rows.filter((row) => !/\?/.test(row[0]) && !eq(v[1](row[0]), row));
    check(rows.length + ' callouts, questions and commands ' + v[0] + ': each is taken exactly as before', off.length === 0, off.slice(0, 4).map((row) => v[1](row[0])));
  });
})();

section('what parse() hands back besides the events');
(function () {
  const P1 = (u) => C.parse(u, { F, state: null, now: NOW });
  check('heard: the words in one spelling ("Snake Fifty!" -> "snake 50", "I\'m in D2." -> "i am in d 2")', P1('Snake Fifty!').heard === 'snake 50' && P1("I'm in D2.").heard === 'i am in d 2', [P1('Snake Fifty!').heard, P1("I'm in D2.").heard]);
  check('heard: the wake word is written "jarvis" however it was heard', P1("jarvus, who's left?").heard === 'jarvis who is left' && P1('Jar vis quiet').heard === 'jarvis quiet', P1("jarvus, who's left?").heard);
  check('heard is filled in even when nothing was understood', P1('what a lovely day').heard === 'what a lovely day' && P1('what a lovely day').kind === 'none');
  const c = (u) => P1(u).confidence;
  check('confidence: a full callout (' + c('one in snake one') + ') above a bare name (' + c('snake one') + ') above an everyday word with a marker (' + c('one at home') + ') above a side-level guess (' + c('one in the snake') + ')',
    c('one in snake one') > c('snake one') && c('snake one') > c('one at home') && c('one at home') > c('one in the snake') && c('one in the snake') > 0);
  check('confidence: two callouts in one breath are a little less sure than one', c('one in snake one and one in dorito two') < c('one in snake one') && c('one in snake one and one in dorito two') > 0.8);
  const r = P1('pinned from snake fifty and their D1');
  check('say: short, where first: "' + r.say + '"; show: "' + r.show + '"', r.say === 'Their snake fifty and their dorito one, shooting at you.' && r.show === 'INCOMING \u00b7 THEIR S50 +1');
  const longest = F.SPOTS.map((sp2) => P1('pinned from ' + F.speakName(sp2.name).replace(/^their /, 'their ') + ' and their home')).filter((x) => x.kind === 'event').map((x) => x.show).sort((a, b) => b.length - a.length)[0];
  check('show never passes 28 characters, whatever the bunker (longest seen: "' + longest + '", ' + longest.length + ')', longest.length <= 28);
  const FL = loadField({ name: 'long names', width: 120, length: 150, pieces: [{ type: 'can', x: -30, y: 40, label: 'WWWWWWWWWW' }, { type: 'can', x: 30, y: 40, label: 'MMMMMMMMMM' }] });
  const rl = C.parse('pinned from their wwwwwwwwww and their mmmmmmmmmm', { F: FL, state: null, now: NOW });
  check('... also with the longest names a layout can hold (10 letters): "' + rl.show + '"', rl.kind === 'event' && rl.events.length === 2 && rl.show.length <= 28 && rl.show.indexOf('THEIR WWWWWWWWWW') > 0, rl);
})();

section('callouts that lean on what is already known');
WITH_STATE.forEach((row) => {
  const st = freeze(clone(row[2])), before = JSON.stringify(st);
  let r, err = null;
  try { r = C.parse(row[0], { F, state: st, now: NOW }); } catch (e) { err = e; }
  const bad = err ? ['threw ' + err] : shape(r, F);
  check('"' + row[0] + '"  ->  ' + row[1] + '   (' + row[3] + ')', !err && same(got(r), expectOf(row[1])) && !bad.length && JSON.stringify(st) === before, err ? String(err) : bad.length ? bad.join('; ') : 'got ' + brief(r));
});

section('the wake word gates questions and commands');
WAKE.filter((row) => /^[QK] /.test(row[1])).forEach((row) => {
  const bare = row[0].replace(/^(?:(?:hey|ok|okay|yo)\s+)?(?:jarvis|jarvus|jarvas|jervis|javis|service|travis|java's|javas|jar vis)[.,!]*\s*/i, '');
  const r = C.parse(bare, { F, state: null, now: NOW });
  check('without the wake word, "' + bare + '" is nothing', bare !== row[0] && r.kind === 'none' && !r.events.length && r.say === '', brief(r));
});
(function () {
  let r = C.parse('Jarvis', { F, state: null, now: NOW });
  check('"Jarvis" alone: nothing happens, and the result says the wake word was heard (wake: true)', r.kind === 'none' && r.wake === true && r.say === '');
  r = C.parse('snake fifty', { F, state: null, now: NOW });
  check('a callout does not claim the wake word (wake: false)', r.wake === false);
  r = C.parse("who's left", { F, state: null, now: NOW + 3000, wakeAt: NOW });
  check('"Jarvis" ... 3 s ... "who\'s left": the question counts (ctx.wakeAt)', r.kind === 'question' && r.question === 'who', brief(r));
  r = C.parse('quiet', { F, state: null, now: NOW + 5900, wakeAt: NOW });
  check('... a command 5.9 s after the wake word counts too', r.kind === 'command' && r.command === 'quiet', brief(r));
  r = C.parse("who's left", { F, state: null, now: NOW + 6100, wakeAt: NOW });
  check('... 6.1 s after the wake word it is too late', r.kind === 'none', brief(r));
  r = C.parse("who's left", { F, state: null, now: NOW - 10, wakeAt: NOW });
  check('... and a wake word "from the future" does not count', r.kind === 'none', brief(r));
  r = C.parse('snake fifty', { F, state: null, now: NOW + 1000, wakeAt: NOW });
  check('a callout right after the wake word is still a callout', r.kind === 'event' && r.events[0].spot === 'their S50', brief(r));
  ['who is left jarvis', 'what is the count jarvis', 'i told jarvis to be quiet', 'is jarvis quiet', 'tell jarvis to repeat'].forEach((u) => {
    check('the wake word must come first: "' + u + '" is nothing', C.parse(u, { F, state: null, now: NOW }).kind === 'none');
  });
  ['jarvis blah blah', 'jarvis is cool', 'service is slow here', 'travis is late', "java's good", 'jarvis the snake is long', 'jarvis quiet please be', 'jarvis who', 'jarvis where'].forEach((u) => {
    const x = C.parse(u, { F, state: null, now: NOW });
    check('the wake word followed by anything else is nothing: "' + u + '"', x.kind === 'none' && x.wake === false, brief(x));
  });
  ['jarvis quiet', 'jarvis tactical', 'jarvis full', 'jarvis ring view', 'jarvis full field', 'jarvis new point', 'jarvis undo', 'jarvis switch sides'].forEach((u) => {
    const x = C.parse(u, { F, state: null, now: NOW });
    check('"' + u + '" confirms in a few words: "' + x.say + '" / ' + x.show, x.kind === 'command' && x.say.length > 3 && x.say.length <= 24 && x.show.length <= 24);
  });
  const q = C.parse("jarvis who's left", { F, state: null, now: NOW });
  check('a question has no confirmation of its own (the answer is the reply)', q.say === '' && q.show === '');
})();

section('a team roster (ctx.mates) lets a first name stand for a teammate');
(function () {
  const ctx = { F, state: null, now: NOW, mates: ['Will', 'colby'] };
  const t = (u, note, c) => { const r = C.parse(u, c || ctx); check('"' + u + '"  ->  ' + note, same(got(r), expectOf(note)) && !shape(r, F).length, brief(r)); };
  t('Will is home', 'MT HOME'); t('will is at home', 'MT HOME'); t('Colby is in the middle', 'MT CENTER'); t('will is out', 'O us'); t('Colby got hit', 'O us');
  t('will is in snake one', 'MT S1'); t('colby has snake fifty pinned', 'P their S50'); t('we lost Will', 'O us'); t('we lost mike', 'NONE');
  t('mike is at home', 'NONE'); t('mike is out', 'NONE'); t('dinner is at home', 'NONE');
  t('will is home', 'NONE', { F, state: null, now: NOW }); t('will is out', 'NONE', { F, state: null, now: NOW });
  t('mike is in snake one', 'MT S1', { F, state: null, now: NOW });
})();

run(CUSTOM_ROWS, 'a custom layout: renamed bunkers, unnamed twins, no CENTER, no HOME', null, FC);
(function () {
  const al = C._aliases(FC), tl = C._aliases(F);
  check('the vocabulary is rebuilt for the field in use (template words are gone, custom words are in)', al.tower === 'TOWER' && al.god === 'GOD' && !al.cake && !al.maya && tl.cake === 'CAKE' && !tl.tower);
  const F2 = loadField(CUSTOM); F2.load(F2.TEMPLATE);
  check('... and again when the same field object loads another layout', C.parse('one at the cake', { F: F2, state: null, now: NOW }).kind === 'event' && C.parse('one at the tower', { F: F2, state: null, now: NOW }).kind === 'none');
})();

section('a field with no bunkers (or no field at all)');
[['no spots', { SPOTS: [], WIDTH: 120, LENGTH: 150 }], ['no field', null], ['undefined field', undefined], ['a field of junk', { SPOTS: [null, 5, 'x', { name: 7, x: 1, y: 2 }, { name: 'D2', x: NaN, y: 3 }, { name: 'their S50' }] }]].forEach((f) => {
  const ctx = { F: f[1], state: null, now: NOW };
  let ok = true, why = '';
  try {
    ['snake fifty', 'one in snake one', 'pinned from D2', "I'm in D2", 'D2 is out', 'they moved to snake fifty', 'mike is in snake one', 'one in the snake', 'snake side'].forEach((u) => {
      const r = C.parse(u, ctx); if (r.kind !== 'none') { ok = false; why = u + ' -> ' + brief(r); }
    });
    [['got one', 'O them'], ['three left', 'C - 3'], ["I'm hit", 'O me'], ['man down', 'O us'], ["it's two on three", 'C 2 3'], ["jarvis who's left", 'Q who'], ['jarvis quiet', 'K quiet']].forEach((row) => {
      const r = C.parse(row[0], ctx); if (!same(got(r), expectOf(row[1]))) { ok = false; why = row[0] + ' -> ' + brief(r); }
    });
    ['who', 'open', 'go', 'count', 'time', 'repeat'].forEach((q) => { const a = C.answer(q, { F: f[1], state: null, now: NOW, track: null }); if (typeof a.say !== 'string' || a.show.length > 28) { ok = false; why = q; } });
  } catch (e) { ok = false; why = String(e); }
  check(f[0] + ': bunker callouts are nothing, the rest still works, nothing throws', ok, why);
});

section('junk must not create marks: ' + NEGATIVE.length + ' utterances of chatter, half sentences, numbers alone and near-misses');
let leaked = 0;
NEGATIVE.forEach((u) => {
  let r, err = null;
  try { r = C.parse(u, { F, state: null, now: NOW }); } catch (e) { err = e; }
  const ok = !err && r.kind === 'none' && r.events.length === 0 && r.say === '' && r.show === '' && r.confidence === 0;
  if (!ok) leaked++;
  check('nothing: "' + u + '"', ok, err ? String(err) : brief(r));
});
check('ZERO events from the whole negative set (' + NEGATIVE.length + ' utterances, at least 150 required)', leaked === 0 && NEGATIVE.length >= 150, leaked + ' leaked');
(function () {
  // the same chatter with a known game going on must stay nothing too (state can only refine a callout, never create one)
  const st = ST([P('e1', 'them', 'their S50', 3000), P('e2', 'them', 'their D1', 8000), P('t1', 'us', 'S1', 1000)], { me: { x: 46, y: 35.5, spot: 'D2' } });
  const bad = NEGATIVE.filter((u) => C.parse(u, { F, state: st, now: NOW }).kind !== 'none');
  check('... and still nothing with a game in progress', bad.length === 0, bad.slice(0, 5));
  const badC = NEGATIVE.filter((u) => C.parse(u, { F: FC, state: null, now: NOW }).kind !== 'none');
  check('... and on the custom layout (where "home", "center" and "fifty" each stand for one bunker)', badC.length === 0, badC.slice(0, 5));
  // none of the positive callouts turns into something when a question mark is on it
  const asked = POS_ENEMY.concat(POS_SHOT, POS_OUT, COUNTED).filter((row) => C.parse(row[0].replace(/[.!]+$/, '') + '?', { F, state: null, now: NOW }).kind !== 'none');
  check('any callout said as a question ("snake fifty?") is nothing', asked.length === 0, asked.slice(0, 5));
  // every number on its own, and pairs of numbers
  const nums = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', '0', '1', '2', '3', '4', '5', '15', '50', '51', '100'];
  const lone = nums.filter((n) => C.parse(n, { F, state: null, now: NOW }).kind !== 'none');
  const pairs = []; nums.forEach((a) => nums.forEach((b) => { if (C.parse(a + ' ' + b, { F, state: null, now: NOW }).kind !== 'none') pairs.push(a + ' ' + b); }));
  check('a number alone is nothing (' + nums.length + ' numbers)', lone.length === 0, lone);
  check('two numbers are nothing (' + nums.length * nums.length + ' pairs)', pairs.length === 0, pairs.slice(0, 8));
  // a lane word with a number that is not a bunker of this field
  const ghosts = [];
  ['snake', 's', 'dorito', 'd', 'doritos', 'burrito'].forEach((w) => [3, 4, 5, 6, 7, 8, 9, 10, 20, 51].forEach((n) => {
    if ((w === 'dorito' || w === 'd' || w === 'doritos' || w === 'burrito') && n === 3) return;
    ['', 'one in ', 'pinned from ', "i'm in "].forEach((pre) => { const u = pre + w + ' ' + n; if (C.parse(u, { F, state: null, now: NOW }).kind !== 'none') ghosts.push(u); });
  }));
  check('a lane number this field does not have ("snake three", "dorito nine") is never bent to a real bunker', ghosts.length === 0, ghosts.slice(0, 8));
  // a single everyday bunker word, alone or repeated
  const words = ['home', 'center', 'middle', 'mid', 'corner', 'base', 'cake', 'tree', 'brick', 'maya', 'mt', 'start', 'snake', 'dorito', 'doritos', 'fifty'];
  const solo = words.filter((w) => C.parse(w, { F, state: null, now: NOW }).kind !== 'none');
  check('one bunker word alone ("home", "middle", "snake") is nothing', solo.length === 0, solo);
  // ... but shouted twice or more it is a callout ("Home! Home!"): nobody says a bunker's name twice by accident
  const twice = [['home home', 'their HOME'], ['Home! Home! Home!', 'their HOME'], ['center center', 'their CENTER'], ['cake, cake', 'their CAKE'], ['maya maya', 'their MAYA'], ['base base', 'their BASE']]
    .filter((row) => { const r = C.parse(row[0], { F, state: null, now: NOW }); return !(r.kind === 'event' && r.events.length === 1 && r.events[0].t === 'enemy' && r.events[0].spot === row[1]); });
  check('a bunker word shouted twice or more ("Home! Home!") is an enemy there, once', twice.length === 0, twice);
  const numTwice = ['fifty fifty', 'fifty fifty fifty', '50 50', 'one one', 'two two two', 'five five'].filter((w) => C.parse(w, { F, state: null, now: NOW }).kind !== 'none' || C.parse(w, { F: FC, state: null, now: NOW }).kind !== 'none');
  check('a number shouted twice is still nothing, also on a field with a single fifty', numTwice.length === 0, numTwice);
  const otherTwice = ['go go', 'out out', 'hit hit', 'down down', 'left left', 'clear clear', 'pinned pinned', 'their their', 'one in one in'].filter((w) => C.parse(w, { F, state: null, now: NOW }).kind !== 'none');
  check('any other word shouted twice is nothing', otherTwice.length === 0, otherTwice);
})();

section('a deterministic soup of words never throws and never makes a mark out of nothing');
(function () {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const CHATTER = 'go push move nice good game guys team lets come on wow damn paint pods hopper gun marker mask air tank loading reloading ready set what who where when why how yes yeah ok cool dude bro lunch water hot tired again later today next point ref time break stop wait hold up back front left right side over under behind around near far fast slow big small my your his her its'.split(' ');
  const ALL = CHATTER.concat('snake dorito doritos fifty one two three four five home center middle corner cake tree brick maya base s d g mt the a in at on from to is are am i he she they we got him out down hit pinned shot lane paint coming moved bumped moving left their our jarvis service and , ? . 50 2 1 d2 s50'.split(' '));
  let threw = 0, fromNothing = [], badShape = [], n1 = 4000, n2 = 4000;
  for (let i = 0; i < n1; i++) {
    const u = Array.from({ length: 1 + Math.floor(rnd() * 7) }, () => pick(CHATTER)).join(' ');
    let r; try { r = C.parse(u, { F, state: null, now: NOW }); } catch (e) { threw++; continue; }
    if (r.kind !== 'none') fromNothing.push(u);
  }
  check(n1 + ' random strings of chatter words (no bunker, no number, no callout verb): never anything', threw === 0 && fromNothing.length === 0, fromNothing.slice(0, 5));
  for (let i = 0; i < n2; i++) {
    const u = Array.from({ length: 1 + Math.floor(rnd() * 9) }, () => pick(ALL)).join(' ');
    let r; try { r = C.parse(u, { F, state: null, now: NOW }); } catch (e) { threw++; continue; }
    const bad = shape(r, F); if (bad.length) badShape.push(u + ' :: ' + bad[0]);
  }
  check(n2 + ' random strings of callout words: never a throw, every answer well formed (real bunkers, show at most 28, ...)', threw === 0 && badShape.length === 0, badShape.slice(0, 3));
  const odd = [null, undefined, '', '   ', 42, {}, [], '?', ',,,', '\u2026', 'a'.repeat(5000), 'snake '.repeat(400), '\u00a70 \u00a71', 'snake fifty \u00a7 0', "''''", '<script>', 'S50'.repeat(50), '\n\n', 'jarvis '.repeat(30)];
  let ok = true, why = '';
  odd.forEach((u) => { try { const r = C.parse(u, { F, state: null, now: NOW }); if (shape(r, F).length) { ok = false; why = String(u).slice(0, 30); } } catch (e) { ok = false; why = String(e); } });
  [undefined, null, {}, { F: 5 }, { F, state: 7, now: 'x' }, { F, state: { players: 'no' } }, { F, state: { players: [null, 5, {}, { team: 'them', x: 'a' }] }, now: NOW }].forEach((ctx) => {
    try { ['snake fifty', 'one in the snake', 'he bumped to D2', "jarvis who's left", 'their snake is out'].forEach((u) => C.parse(u, ctx)); } catch (e) { ok = false; why = String(e); }
  });
  check('odd input (null, numbers, 5000 letters, placeholder characters, junk ctx and junk state) never throws', ok, why);
})();

// ---------- apply ----------
section('apply(): events -> a new state');
const S50 = spot(F, 'their S50'), D1 = spot(F, 'their D1'), D2 = spot(F, 'their D2'), S1T = spot(F, 'their S1'), S2T = spot(F, 'their S2'), OURS1 = spot(F, 'S1');
const EV = (t, s, more) => Object.assign({ t, spot: s.name, x: s.x, y: s.y }, more || {});
function base() {
  return { alive: { us: 5, them: 5 }, point: { startedAt: NOW - 60000, lengthSec: 180 }, me: { x: 46, y: 35.5, spot: 'D2' }, shot: null, uavUntil: 0,
    players: [{ id: 'e1-1', team: 'them', x: S50.x, y: S50.y, spot: 'their S50', h: 0, seenAt: NOW - 4000, src: 'spot' },
      { id: 't1-2', team: 'us', x: OURS1.x, y: OURS1.y, spot: 'S1', h: 0, seenAt: NOW - 2000 }] };
}
(function () {
  let st = freeze(base()), ev = freeze([EV('enemy', D1), EV('shot', S50), { t: 'out', team: 'us', spot: null }, EV('me', spot(F, 'D3')), { t: 'count', them: 4 }]);
  const before = JSON.stringify(st), evBefore = JSON.stringify(ev);
  let out, err = null;
  try { out = C.apply(st, ev, NOW); } catch (e) { err = e; }      // a frozen input throws on any write (strict mode)
  check('pure: a deep-frozen state and event list go through without a write', !err && JSON.stringify(st) === before && JSON.stringify(ev) === evBefore, String(err));
  check('pure: the result shares nothing that changed with the input (new state, new list, new marks)', out !== st && out.players !== st.players && out.players.every((p) => st.players.indexOf(p) < 0) && out.alive !== st.alive && out.me !== st.me);
  check('pure: the same input gives the same output every time (ids included)', same(out, C.apply(st, ev, NOW)) && same(out, C.apply(clone(st), clone(ev), NOW)));

  out = C.apply(base(), [EV('enemy', D1)], NOW);
  let m = out.players.filter((p) => p.spot === 'their D1')[0];
  check('a new mark: team them, at the bunker, seenAt = now, src "call", id "c..."', out.players.length === 3 && m && m.team === 'them' && m.x === D1.x && m.y === D1.y && m.seenAt === NOW && m.src === 'call' && /^c/.test(m.id), m);
  out = C.apply(base(), [EV('enemy', S50)], NOW);
  m = out.players.filter((p) => p.spot === 'their S50');
  check('a callout about a bunker that already holds a live mark refreshes THAT mark: same id, seenAt = now, src becomes "call", no second mark',
    out.players.length === 2 && m.length === 1 && m[0].id === 'e1-1' && m[0].seenAt === NOW && m[0].src === 'call', m);
  check('... and everything else about the mark is kept', m[0].h === 0 && m[0].team === 'them');
  let s2 = base(); s2.players[0].spot = ''; s2.players[0].x += 2; s2.players[0].y -= 2;
  out = C.apply(s2, [EV('enemy', S50)], NOW);
  check('an unnamed mark within 4 ft of the bunker is that same player (refreshed, snapped to the bunker, named)', out.players.length === 2 && out.players[0].id === 'e1-1' && out.players[0].spot === 'their S50' && out.players[0].x === S50.x && out.players[0].src === 'call');
  s2 = base(); s2.players[0].spot = ''; s2.players[0].y -= 6;
  out = C.apply(s2, [EV('enemy', S50)], NOW);
  check('an unnamed mark 6 ft away is somebody else (a new mark is made)', out.players.length === 3 && out.players[0].seenAt === NOW - 4000);
  s2 = base(); s2.players[0].spot = 'their S2';
  out = C.apply(s2, [EV('enemy', S50)], NOW);
  check('a mark that carries another bunker\'s name is somebody else, however close', out.players.length === 3);
  out = C.apply(base(), [EV('enemy', OURS1)], NOW);
  check('a teammate at the bunker is not the enemy called there (teams never merge)', out.players.length === 3 && out.players[1].seenAt === NOW - 2000 && out.players[1].team === 'us' && out.players[2].team === 'them');
  s2 = base(); s2.players[0].out = true; s2.players[0].outAt = NOW - 3000;
  out = C.apply(s2, [EV('enemy', S50)], NOW);
  check('an X (eliminated) at the bunker is not brought back: the new enemy gets a new mark', out.players.length === 3 && out.players[0].out === true && out.players[2].out !== true && out.players[2].id !== 'e1-1');
  s2 = base(); s2.players[0].seenAt = NOW - 500000;
  out = C.apply(s2, [EV('enemy', S50)], NOW);
  check('a very old mark at the bunker is still the same player (id kept, no pile of duplicates)', out.players.length === 2 && out.players[0].id === 'e1-1' && out.players[0].seenAt === NOW);
  s2 = base(); s2.players[0].seenAt = NOW + 700;
  out = C.apply(s2, [EV('enemy', S50)], NOW);
  check('a mark already newer than the callout is not made older, and keeps its source', out.players[0].seenAt === NOW + 700 && out.players[0].src === 'spot');

  out = C.apply(base(), [EV('shot', S50)], NOW);
  check('shot: the shooter is refreshed and state.shot points at him, now', out.shot && out.shot.id === 'e1-1' && out.shot.at === NOW && out.players[0].seenAt === NOW);
  out = C.apply(base(), [EV('shot', D1), EV('shot', S50)], NOW);
  check('two shooters in one breath: both are marked; state.shot is the first one named', out.players.length === 3 && out.shot.id === out.players[2].id && out.players[0].seenAt === NOW);
  out = C.apply(base(), [EV('enemy', S50, { pinned: true })], NOW);
  check('pinned: the mark gets pinnedAt = now', out.players[0].pinnedAt === NOW && out.players[0].id === 'e1-1');
  out = C.apply(base(), [EV('enemy', S50)], NOW);
  check('a plain callout does not set pinnedAt', out.players[0].pinnedAt === undefined);

  out = C.apply(base(), [{ t: 'out', team: 'them', spot: 'their S50', x: S50.x, y: S50.y }], NOW);
  check('out, at a bunker with a live mark: out = true, outAt = now, id kept, their count 5 -> 4', out.players[0].id === 'e1-1' && out.players[0].out === true && out.players[0].outAt === NOW && out.alive.them === 4 && out.alive.us === 5 && out.players.length === 2);
  out = C.apply(base(), [{ t: 'out', team: 'them', spot: 'their S50' }], NOW);
  check('out, with only the bunker name (as the interface writes it): the mark there is found by name', out.players[0].out === true && out.alive.them === 4);
  out = C.apply(base(), [{ t: 'out', team: 'them', spot: 'their D1', x: D1.x, y: D1.y }], NOW);
  m = out.players[2];
  check('out, at a bunker nobody was marked at: an X is placed there (src "call", id "c..."), count lowered', out.players.length === 3 && m.out === true && m.outAt === NOW && m.src === 'call' && /^c/.test(m.id) && out.alive.them === 4);
  out = C.apply(out, [{ t: 'out', team: 'them', spot: 'their D1', x: D1.x, y: D1.y }], NOW + 5000);
  check('the same elimination called again 5 s later counts once', out.alive.them === 4 && out.players.length === 3);
  out = C.apply(out, [{ t: 'out', team: 'them', spot: 'their D1', x: D1.x, y: D1.y }], NOW + 40000);
  check('... 40 s later it is another player at that bunker', out.alive.them === 3);
  out = C.apply(base(), [{ t: 'out', team: 'them', spot: null }], NOW);
  check('out, no bunker: only the count changes (5 -> 4), no mark is made up', out.alive.them === 4 && out.players.length === 2 && !out.players.some((p) => p.out));
  out = C.apply(base(), [{ t: 'out', team: 'us', spot: null, me: true }], NOW);
  check('"I\'m hit": our count 5 -> 4, no mark', out.alive.us === 4 && out.alive.them === 5 && out.players.length === 2);
  out = C.apply(base(), [{ t: 'out', team: 'us', spot: 'S1', x: OURS1.x, y: OURS1.y }], NOW);
  check('a teammate out at his bunker: his mark gets the X, our count 5 -> 4, theirs untouched', out.players[1].out === true && out.players[1].outAt === NOW && out.alive.us === 4 && out.alive.them === 5 && !out.players[0].out);
  s2 = base(); s2.alive = { us: 1, them: 0 };
  out = C.apply(s2, [{ t: 'out', team: 'them', spot: null }, { t: 'out', team: 'them', spot: null }, { t: 'out', team: 'us', spot: null }, { t: 'out', team: 'us', spot: null }], NOW);
  check('a count never goes below 0', out.alive.them === 0 && out.alive.us === 0, out.alive);
  s2 = base(); delete s2.alive;
  out = C.apply(s2, [{ t: 'out', team: 'them', spot: null }], NOW);
  check('no count kept yet: an out does not invent one', out.alive === undefined);
  s2 = base(); s2.alive = { us: 'five', them: NaN };
  out = C.apply(s2, [{ t: 'out', team: 'them', spot: null }, { t: 'out', team: 'us', spot: null }], NOW);
  check('a junk count is left alone', out.alive.us === 'five' && Number.isNaN(out.alive.them));
  out = C.apply(base(), [{ t: 'out', team: 'nobody', spot: null }, { t: 'out', spot: null }], NOW);
  check('an out for no team changes nothing', out.alive.us === 5 && out.alive.them === 5);

  out = C.apply(base(), [EV('move', spot(F, 'their D1'), { from: 'their S50' })], NOW);
  check('move with "from": the SAME mark moves (id kept), at the new bunker, seenAt = now, src "call"', out.players.length === 2 && out.players[0].id === 'e1-1' && out.players[0].spot === 'their D1' && out.players[0].x === D1.x && out.players[0].seenAt === NOW && out.players[0].src === 'call');
  s2 = base(); s2.players[0].pinnedAt = NOW - 2000;
  out = C.apply(s2, [EV('move', D1, { from: 'their S50' })], NOW);
  check('... and a player who moved is no longer pinned', out.players[0].pinnedAt === undefined);
  s2 = base(); s2.players.push({ id: 'e9', team: 'them', x: D1.x, y: D1.y, spot: 'their D1', seenAt: NOW - 1000 });
  out = C.apply(s2, [EV('move', D1, { from: 'their S50' })], NOW);
  check('move to a bunker that already has a mark: one mark there (refreshed), the old one is gone - never two for one enemy', out.players.filter((p) => p.team === 'them').length === 1 && out.players.filter((p) => p.id === 'e9')[0].seenAt === NOW);
  out = C.apply(base(), [EV('move', D1)], NOW);
  check('move without "from": a mark at the new bunker; nobody else is touched', out.players.length === 3 && out.players[0].spot === 'their S50' && out.players[0].seenAt === NOW - 4000);
  out = C.apply(base(), [EV('move', D1, { from: 'their MT' })], NOW);
  check('move "from" a bunker with nobody on it: simply a mark at the new bunker', out.players.length === 3);

  out = C.apply(base(), [EV('mate', spot(F, 'D1'))], NOW);
  m = out.players[2];
  check('mate: a teammate mark (team us, src "call", id "c...")', m.team === 'us' && m.spot === 'D1' && m.src === 'call' && /^c/.test(m.id));
  out = C.apply(base(), [EV('mate', OURS1)], NOW);
  check('mate at a bunker a teammate is already marked at: refreshed, id kept', out.players.length === 2 && out.players[1].id === 't1-2' && out.players[1].seenAt === NOW && out.players[1].src === 'call');
  out = C.apply(base(), [EV('me', spot(F, 'D3'))], NOW);
  check('me: state.me is the bunker (x, y, spot), nothing else changes', same(out.me, { x: 42, y: 19.5, spot: 'D3' }) && same(out.players, base().players));
  out = C.apply(base(), [{ t: 'count', us: 2, them: 3 }], NOW);
  check('count: both sides set', same(out.alive, { us: 2, them: 3 }));
  out = C.apply(base(), [{ t: 'count', them: 1 }], NOW);
  check('count: one side set, the other kept', same(out.alive, { us: 5, them: 1 }));
  out = C.apply(base(), [{ t: 'count', us: 500, them: -3 }], NOW);
  check('count: clamped to 0..99', same(out.alive, { us: 99, them: 0 }));
  out = C.apply(base(), [{ t: 'count', us: 2.6, them: '3' }, { t: 'count', us: NaN }, { t: 'count' }], NOW);
  check('count: rounded; a text or NaN count is ignored', same(out.alive, { us: 3, them: 5 }));
  s2 = base(); delete s2.alive;
  out = C.apply(s2, [{ t: 'count', them: 3 }], NOW);
  check('count on a state with no count yet: only what was said is set', same(out.alive, { them: 3 }));

  // the 40-player limit
  const crowd = (n, age) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, team: i % 2 ? 'them' : 'us', x: -50 + i, y: i % 2 ? -30 : 30, spot: '', seenAt: NOW - age }));
  s2 = base(); s2.players = crowd(40, 1000);
  out = C.apply(s2, [EV('enemy', D1), EV('mate', OURS1)], NOW);
  check('40 live marks already: a new one is NOT added and nobody live is pushed out (limit 40)', out.players.length === 40 && same(out.players, s2.players));
  s2 = base(); s2.players = crowd(40, 1000); s2.players[7].out = true; s2.players[7].outAt = NOW - 60000; s2.players[9].seenAt = NOW - 90000;
  out = C.apply(s2, [EV('enemy', D1)], NOW);
  check('40 marks with an old X among them: the X makes room, the new mark is in (still 40)', out.players.length === 40 && !out.players.some((p) => p.id === 'p7') && out.players.some((p) => p.spot === 'their D1') && out.players.some((p) => p.id === 'p9'));
  out = C.apply(out, [EV('enemy', S50)], NOW);
  check('... then the stalest mark (90 s) makes room', out.players.length === 40 && !out.players.some((p) => p.id === 'p9') && out.players.some((p) => p.spot === 'their S50'));
  s2 = base(); s2.players = crowd(55, 1000);
  out = C.apply(s2, [EV('enemy', D1)], NOW);
  check('a state that came in over the limit (55) goes out at 40 or fewer', out.players.length <= 40, out.players.length);
  s2 = base(); s2.players = crowd(39, 1000);
  out = C.apply(s2, [EV('enemy', D1), EV('enemy', S50), EV('enemy', D2)], NOW);
  check('39 live marks + three callouts: one fits, the limit holds', out.players.length === 40);

  // ids
  out = C.apply(base(), [EV('enemy', D1), EV('enemy', D2), EV('mate', spot(F, 'D1')), { t: 'out', team: 'them', spot: 'their S1', x: S1T.x, y: S1T.y }], NOW);
  let ids = out.players.map((p) => p.id);
  check('several new marks in one call: every id is different and starts with "c"', new Set(ids).size === ids.length && ids.slice(2).every((id) => /^c/.test(id)), ids);
  s2 = base(); s2.players.push({ id: 'c' + NOW.toString(36), team: 'them', x: 0, y: -60, spot: 'their HOME', seenAt: NOW - 100 });
  out = C.apply(s2, [EV('enemy', D1)], NOW);
  ids = out.players.map((p) => p.id);
  check('an id already in use is never given out again', new Set(ids).size === ids.length, ids);
  out = C.apply(C.apply(base(), [EV('enemy', D1)], NOW), [EV('enemy', D2)], NOW);
  ids = out.players.map((p) => p.id);
  check('... also across two calls in the same millisecond', new Set(ids).size === 4, ids);

  // junk
  const junk = [null, undefined, 7, 'enemy', [], {}, { t: 'enemy' }, { t: 'enemy', spot: 'their D1' }, { t: 'enemy', spot: 'their D1', x: NaN, y: 1 }, { t: 'enemy', spot: '', x: 1, y: 1 },
    { t: 'enemy', spot: 5, x: 1, y: 1 }, { t: 'shot', spot: 'their D1', x: 'a', y: 'b' }, { t: 'mate', x: 1, y: 2 }, { t: 'me', spot: 'D2' }, { t: 'move', spot: 'their D1', x: Infinity, y: 0 },
    { t: 'fly', spot: 'their D1', x: 1, y: 1 }, { t: 'count', us: 'many' }, { t: 'out', team: 'them2' }];
  let err2 = null; try { out = C.apply(base(), junk, NOW); } catch (e) { err2 = e; }
  check('junk events (18 kinds: no type, no position, NaN, wrong team ...) are ignored: nothing changes, nothing throws', !err2 && same(out, base()), err2 ? String(err2) : '');
  [null, undefined, 'x', 5, {}].forEach((bad) => { try { out = C.apply(base(), bad, NOW); } catch (e) { err2 = e; } });
  check('an event list that is not a list changes nothing', !err2 && same(out, base()));
  ['x', NaN, undefined, null, Infinity].forEach((t) => { try { out = C.apply(base(), [EV('enemy', D1)], t); if (!same(out, base())) err2 = 'changed at now=' + t; } catch (e) { err2 = e; } });
  check('a clock that is not a number changes nothing', !err2, String(err2));
  [null, undefined, 5, 'x', [], { players: 'no' }, { players: [null, 3, 'p'] }].forEach((bad) => {
    try { out = C.apply(bad, [EV('enemy', D1), { t: 'out', team: 'them', spot: null }, { t: 'count', us: 2 }], NOW); if (!Array.isArray(out.players) || out.players.length !== 1 || out.players[0].spot !== 'their D1') err2 = 'state ' + JSON.stringify(bad); } catch (e) { err2 = e; }
  });
  check('no state yet (null), or a junk one: the callout still lands in a clean state', !err2, String(err2));
  out = C.apply(null, [], NOW);
  check('apply(null, []) gives an empty state with a players list', same(out, { players: [] }));
  out = C.apply({ alive: { us: 20, them: 20 }, players: [] }, Array.from({ length: 30 }, () => ({ t: 'out', team: 'us', spot: null })), NOW);
  check('at most 8 events are taken from one call (30 outs lower the count by 8)', out.alive.us === 12, out.alive);
  s2 = base(); s2.extra = { keep: 1 }; s2.uavUntil = 123; s2.point = { startedAt: 5, lengthSec: 9 };
  out = C.apply(s2, [EV('enemy', D1)], NOW);
  check('fields apply() does not know (uavUntil, point, anything else) come through untouched', out.uavUntil === 123 && same(out.point, s2.point) && same(out.extra, { keep: 1 }));

  // side-level guesses: one mark per lane, refined, never doubled
  out = C.apply(base(), [EV('enemy', S2T, { approx: true })], NOW);
  check('a side-level callout ("their snake side") with a mark already on that lane refreshes THAT mark where it is, and marks it as a guess', out.players.length === 2 && out.players[0].spot === 'their S50' && out.players[0].seenAt === NOW && out.players[0].approx === true && out.players[0].src === 'call');
  s2 = base(); s2.players = [];
  out = C.apply(s2, [EV('enemy', S2T, { approx: true })], NOW);
  check('... with nobody on that lane: a new mark, flagged approx', out.players.length === 1 && out.players[0].approx === true && out.players[0].spot === 'their S2');
  const guessId = out.players[0].id;
  out = C.apply(out, [EV('enemy', S50)], NOW + 3000);
  check('an exact callout on the same lane takes over the guess: same id, exact bunker, no longer a guess, still one mark', out.players.length === 1 && out.players[0].id === guessId && out.players[0].spot === 'their S50' && out.players[0].approx === undefined && out.players[0].seenAt === NOW + 3000);
  out = C.apply(C.apply(s2, [EV('enemy', S2T, { approx: true })], NOW), [EV('enemy', D1)], NOW + 1000);
  check('... an exact callout on the OTHER lane does not', out.players.length === 2 && out.players[0].approx === true);
  out = C.apply(C.apply(s2, [EV('enemy', S2T, { approx: true })], NOW), [EV('enemy', spot(F, 'S2'))], NOW + 1000);
  check('... nor one in OUR half of the same lane', out.players.length === 2 && out.players[0].approx === true);
  out = C.apply(C.apply(s2, [EV('enemy', S2T, { approx: true })], NOW), [EV('enemy', S2T)], NOW + 1000);
  check('an exact callout at the very bunker of the guess makes it exact', out.players.length === 1 && out.players[0].approx === undefined);
  out = C.apply(C.apply(Object.assign(base(), { players: [] }), [EV('enemy', S2T, { approx: true })], NOW), [{ t: 'out', team: 'them', spot: 'their S50', x: S50.x, y: S50.y }], NOW + 2000);
  check('"snake fifty is out" when all that was known was "someone in their snake": that someone is the one out (one X at their S50, no ghost left on the lane)',
    out.players.length === 1 && out.players[0].id === guessId && out.players[0].out === true && out.players[0].spot === 'their S50' && out.players[0].approx === undefined && out.alive.them === 4, out.players);
  out = C.apply(C.apply(Object.assign(base(), { players: [] }), [EV('enemy', S2T, { approx: true })], NOW), [{ t: 'out', team: 'them', spot: 'their D1', x: D1.x, y: D1.y }], NOW + 2000);
  check('... an elimination on the other lane leaves the guess alone', out.players.length === 2 && out.players[0].approx === true && !out.players[0].out && out.players[1].out === true);
})();

// ---------- track ----------
section('track(): what Jarvis remembers');
(function () {
  const st = freeze(base()), prev = freeze({ enemies: { gone: { spot: 'their D1', x: D1.x, y: D1.y, lastAt: NOW - 3000, src: 'spot', pinnedUntil: 0, out: false } }, point: 0 });
  let tr, err = null;
  try { tr = C.track(prev, st, NOW); } catch (e) { err = e; }
  check('pure: frozen memory and frozen state go through without a write; a new object comes back', !err && tr !== prev && tr.enemies !== prev.enemies, String(err));
  check('one entry per enemy mark, as the interface says: { spot, x, y, lastAt, src, pinnedUntil, out }',
    same(tr.enemies['e1-1'], { spot: 'their S50', x: S50.x, y: S50.y, lastAt: NOW - 4000, src: 'spot', pinnedUntil: 0, out: false }), tr.enemies);
  check('teammates are not in it', Object.keys(tr.enemies).length === 1);
  check('a mark taken off the map (erased, undone, new point) is forgotten at once', tr.enemies.gone === undefined);
  check('the same input gives the same memory', same(tr, C.track(prev, st, NOW)));
  check('it starts from nothing (track(null, ...))', same(C.track(null, st, NOW).enemies, tr.enemies));
  let t2 = C.track(tr, st, NOW + 60000);
  check('kept longer than the lens shows: 64 s after the sighting the enemy is still remembered, with the time he was last seen', t2.enemies['e1-1'] && t2.enemies['e1-1'].lastAt === NOW - 4000);
  t2 = C.track(tr, st, NOW + 117000);
  check('... and forgotten after two minutes', t2.enemies['e1-1'] === undefined, t2.enemies);
  t2 = C.track(tr, null, NOW + 20000);
  check('no state (link down): the memory is kept and simply ages', same(t2.enemies, tr.enemies) && t2 !== tr);
  t2 = C.track(tr, null, NOW + 130000);
  check('... and even then it runs out after two minutes', Object.keys(t2.enemies).length === 0);
  [undefined, 5, 'x', {}, { players: 'none' }].forEach((bad) => { try { t2 = C.track(tr, bad, NOW + 1000); if (!t2.enemies['e1-1']) err = 'lost on ' + JSON.stringify(bad); } catch (e) { err = e; } });
  check('a junk state is "no state": nothing is lost, nothing throws', !err, String(err));
  let s2 = base(); s2.players[0].out = true; s2.players[0].outAt = NOW - 1000;
  t2 = C.track(null, s2, NOW);
  check('an eliminated enemy is kept as out (lastAt = when he went out)', t2.enemies['e1-1'].out === true && t2.enemies['e1-1'].lastAt === NOW - 1000 && t2.enemies['e1-1'].pinnedUntil === 0);
  s2 = base(); s2.players[0].pinnedAt = NOW - 2000; s2.players[0].src = 'call'; s2.players[0].approx = true;
  t2 = C.track(null, s2, NOW);
  check('pinned: pinnedUntil = pinnedAt + 10 s; a spoken mark keeps src "call"; a guess stays flagged', t2.enemies['e1-1'].pinnedUntil === NOW + 8000 && t2.enemies['e1-1'].src === 'call' && t2.enemies['e1-1'].approx === true);
  let s3 = base(); s3.players[0].src = 'call';
  let t3 = C.track(t2, s3, NOW + 1000);
  check('pinned is remembered while he stays at that bunker, even when a later report does not repeat it', t3.enemies['e1-1'].pinnedUntil === NOW + 8000);
  s3 = base(); s3.players[0].spot = 'their S2'; s3.players[0].y = -15;
  t3 = C.track(t2, s3, NOW + 1000);
  check('... and dropped when he moves', t3.enemies['e1-1'].pinnedUntil === 0 && t3.enemies['e1-1'].spot === 'their S2');
  s2 = base(); s2.players.push({ id: 'c9', team: 'them', x: S50.x, y: S50.y, spot: 'their S50', seenAt: NOW - 1000, src: 'call' });
  t2 = C.track(null, s2, NOW);
  check('two marks at one bunker are two enemies ("two on D2"): both kept, each with its own report', Object.keys(t2.enemies).length === 2 && t2.enemies.c9 && t2.enemies.c9.src === 'call' && t2.enemies['e1-1'] && t2.enemies['e1-1'].src === 'spot');
  s2 = base(); s2.players.push(null, 7, { team: 'them' }, { id: 'n1', team: 'them', x: NaN, y: 2, seenAt: NOW }, { team: 'them', x: 1, y: 2, seenAt: NOW }, { id: 'ok', team: 'them', x: 1, y: 2, seenAt: NOW, src: 'laser' });
  t2 = C.track(null, s2, NOW);
  check('junk marks (no id, no position) are ignored; an unknown source counts as "spot"', Object.keys(t2.enemies).sort().join() === 'e1-1,ok' && t2.enemies.ok.src === 'spot' && t2.enemies.ok.spot === '');
  s2 = base(); s2.point = { startedAt: 777, lengthSec: 180 };
  check('it notes which point it belongs to (point.startedAt, 0 when no clock runs)', C.track(null, s2, NOW).point === 777 && C.track(null, Object.assign(base(), { point: null }), NOW).point === 0);
})();

// ---------- undo / settle ----------
section('undo() and settle()');
(function () {
  const b = freeze(base());
  let a = C.apply(b, [EV('enemy', D1), EV('shot', S50), { t: 'out', team: 'them', spot: null }, EV('me', spot(F, 'D3')), { t: 'count', us: 4 }], NOW);
  let u = C.undo(freeze(clone(a)), b, a);
  check('undo right after a callout gives back the state from before it (marks, refreshed marks, count, me, shot)', same(u, clone(b)), u);
  // the spotter adds a mark and bumps a count after the callout: only the callout is taken back
  let now2 = clone(a); now2.players.push({ id: 'e7', team: 'them', x: 0, y: -60, spot: 'their HOME', seenAt: NOW + 500 }); now2.alive.them -= 1;
  u = C.undo(now2, b, a);
  check('undo after somebody else changed the game: their mark and their count change stay, the callout goes',
    u.players.some((p) => p.id === 'e7') && !u.players.some((p) => p.spot === 'their D1') && u.alive.them === 4 && u.alive.us === 5 && same(u.me, b.me) && u.shot === null, u);
  now2 = clone(a); now2.players[0].seenAt = NOW + 900; now2.players[0].src = 'spot';
  u = C.undo(now2, b, a);
  check('a mark the callout refreshed and the spotter then re-spotted keeps the spotter\'s sighting', u.players[0].seenAt === NOW + 900 && u.players[0].src === 'spot');
  now2 = clone(a); now2.me = { x: 1, y: 2, spot: 'CAKE' };
  u = C.undo(now2, b, a);
  check('"me" set again since the callout is left alone', same(u.me, { x: 1, y: 2, spot: 'CAKE' }));
  a = C.apply(b, [{ t: 'out', team: 'them', spot: 'their S50', x: S50.x, y: S50.y }], NOW);
  u = C.undo(a, b, a);
  check('undo of an elimination: the X comes off and the count goes back up', u.players[0].out === undefined && u.alive.them === 5);
  const two = clone(b); two.players.push({ id: 'e9', team: 'them', x: D1.x, y: D1.y, spot: 'their D1', seenAt: NOW - 1000 });
  a = C.apply(two, [EV('move', D1, { from: 'their S50' })], NOW);
  u = C.undo(a, two, a);
  check('undo of a move that merged two marks puts both back', u.players.filter((p) => p.team === 'them').length === 2 && same(u.players.filter((p) => p.id === 'e9')[0], two.players[2]));
  a = C.apply(null, [EV('enemy', D1), { t: 'count', them: 3 }], NOW);
  u = C.undo(a, null, a);
  check('undo of the very first callout (no state before it) leaves an empty game', u.players.length === 0 && u.alive === undefined, u);
  let err = null;
  try { C.undo(null, null, null); C.undo(base(), undefined, 5); C.undo({ players: 'x' }, { players: [null] }, {}); } catch (e) { err = e; }
  check('undo never throws on junk', !err, String(err));
  const fz = freeze(clone(a)); try { C.undo(fz, freeze(null), freeze(clone(a))); } catch (e) { err = e; }
  check('undo is pure (frozen inputs)', !err, String(err));

  const g = { id: 'c1', team: 'them', x: S2T.x, y: S2T.y, spot: 'their S2', seenAt: NOW - 5000, src: 'call', approx: true };
  const exact = (name, at, team) => { const s = spot(F, name); return { id: 'e-' + name, team: team || 'them', x: s.x, y: s.y, spot: name, seenAt: at, src: 'spot' }; };
  let st = freeze({ players: [g, exact('their S50', NOW - 1000)], alive: { us: 5, them: 5 } });
  let o = C.settle(st);
  check('settle: a side-level guess gives way to a newer exact mark on the same lane and half', o.players.length === 1 && o.players[0].spot === 'their S50' && same(o.alive, st.alive) && o !== st);
  check('settle keeps the guess when the exact mark is OLDER than it', C.settle({ players: [g, exact('their S50', NOW - 9000)] }).players.length === 2);
  check('settle keeps the guess when the exact mark is on the other lane, in our half, a teammate, or eliminated',
    C.settle({ players: [g, exact('their D1', NOW)] }).players.length === 2 && C.settle({ players: [g, exact('S50', NOW)] }).players.length === 2 &&
    C.settle({ players: [g, exact('their S50', NOW, 'us')] }).players.length === 2 && C.settle({ players: [g, Object.assign(exact('their S50', NOW), { out: true })] }).players.length === 2);
  check('settle leaves a state without guesses exactly as it was', same(C.settle(base()), base()));
  try { C.settle(null); C.settle(5); C.settle({ players: [null, 4] }); } catch (e) { err = e; }
  check('settle never throws on junk', !err, String(err));
})();

// ---------- answer ----------
section('answer(): IGL-style, hedged, never a position nobody reported');
function mentioned(text, Fx) {      // the bunkers an answer names, longest names first so "snake fifty" is not also "snake"
  let t = ' ' + text.toLowerCase().replace(/[.,]/g, ' ') + ' ';
  const out = [];
  Fx.SPOTS.map((s) => ({ name: s.name, say: Fx.speakName(s.name) })).sort((a, b) => b.say.length - a.say.length).forEach((s) => {
    if (t.indexOf(' ' + s.say + ' ') >= 0) { out.push(s.name); t = t.split(' ' + s.say + ' ').join(' _ '); }
  });
  return out;
}
(function () {
  const me = { x: 46, y: 35.5, spot: 'D2' };
  const mk = (id, name, age, src, more) => Object.assign(P(id, 'them', name, age), { src: src || 'spot' }, more || {});
  const ask = (q, st, extra) => { const tr = C.track(null, st, NOW); return C.answer(q, Object.assign({ F, state: st, now: NOW, track: tr }, extra || {})); };
  const fits = (a) => typeof a.say === 'string' && typeof a.show === 'string' && a.show.length <= 28 && a.show === a.show.toUpperCase();
  let st, a;

  // who
  st = ST([mk('e1', 'their S50', 4000), mk('e2', 'their D1', 12000, 'call')], { alive: { us: 4, them: 3 }, me });
  a = ask('who', st);
  check('who: the count, then each known enemy and how old that is: "' + a.say + '"', /^They have three\./.test(a.say) && /Their snake fifty, four seconds ago\./.test(a.say) && /Their dorito one, called twelve seconds ago\./.test(a.say) && fits(a));
  check('who: says what is NOT known ("No eyes on the other one.")', /No eyes on the other one\.$/.test(a.say), a.say);
  check('who: the freshest report first', a.say.indexOf('snake fifty') < a.say.indexOf('dorito one'));
  check('who: the lens line carries the count and the freshest position: ' + a.show, a.show === '3 LEFT \u00b7 THEIR S50 +1');
  check('who: a heard-only position is said as heard ("called ... ago"), a seen one is not', /called twelve/.test(a.say) && !/called four/.test(a.say));
  check('who: names only bunkers somebody reported', same(mentioned(a.say, F).sort(), ['their D1', 'their S50']), mentioned(a.say, F));
  a = ask('who', ST([mk('e1', 'their S50', 500)], { alive: { us: 4, them: 1 }, me }));
  check('who: seen in the last 3 s is "seen a moment ago" (never a bare "now", which heard back would be a callout): "' + a.say + '"', a.say === 'They have one. Their snake fifty, seen a moment ago.');
  a = ask('who', ST([], { alive: { us: 4, them: 3 }, me }));
  check('who: nothing known: "' + a.say + '"', a.say === 'They have three. No eyes on any of them.' && a.show === '3 LEFT \u00b7 UNSEEN' && mentioned(a.say, F).length === 0);
  a = ask('who', ST([], { alive: { us: 4, them: 1 }, me }));
  check('who: one left, not known: "' + a.say + '"', a.say === 'They have one. No eyes on him.');
  a = ask('who', ST([], { alive: { us: 4, them: 0 }, me }));
  check('who: none left: "' + a.say + '" / ' + a.show, a.say === 'None left.' && a.show === 'NONE LEFT');
  a = ask('who', ST([mk('e1', 'their S50', 4000)], { alive: undefined, me }));
  check('who: no count kept: says so, still gives what is known: "' + a.say + '"', /^Count unknown\. Their snake fifty, four seconds ago\.$/.test(a.say) && a.show === 'COUNT? \u00b7 THEIR S50');
  a = ask('who', ST([], { alive: undefined, me }));
  check('who: no count, nothing known: "' + a.say + '"', a.say === 'Count unknown. No eyes on anyone.');
  a = ask('open', ST([mk('e1', 'their D1', 1000)], { alive: undefined, me }));
  check('open, nobody keeps a count: says so, never "that is everyone": "' + a.say + '"', a.say === 'No lane on you from the one I can see. Their count is unknown.');
  a = ask('go', ST([mk('e1', 'their D1', 1000)], { alive: undefined, me }), { threat: { lanes: [], alarm: null, cover: null } });
  check('go, nobody keeps a count: the move is offered with that said: "' + a.say + '"', a.say === 'Dorito three is clear. Bump up. Their count is unknown.');
  a = ask('who', ST([mk('e1', 'their S50', 4000), mk('e2', 'their D1', 6000), mk('e3', 'their HOME', 8000), mk('e4', 'their CAKE', 9000)], { alive: { us: 5, them: 2 }, me }));
  check('who: never more positions than enemies left (2 left, 4 old marks: the 2 freshest)', same(mentioned(a.say, F).sort(), ['their D1', 'their S50']) && !/No eyes/.test(a.say), a.say);
  a = ask('who', ST([mk('e1', 'their S50', 4000), mk('e2', 'their D1', 6000), mk('e3', 'their HOME', 8000), mk('e4', 'their CAKE', 9000)], { alive: { us: 5, them: 5 }, me }));
  check('who: every known position, up to five (5 left, 4 known: all four, and the fifth unseen)', mentioned(a.say, F).length === 4 && /No eyes on the other one\.$/.test(a.say), a.say);
  a = ask('who', ST([mk('e1', 'their S50', 4000, 'spot', { out: true, outAt: NOW - 2000 })], { alive: { us: 5, them: 4 }, me }));
  check('who: an eliminated enemy is not listed', a.say === 'They have four. No eyes on any of them.', a.say);
  a = ask('who', ST([mk('e1', 'their S50', 70000), mk('e2', 'their D1', 100000, 'call')], { alive: { us: 5, them: 2 }, me }));
  check('who: old information says its age ("over a minute ago"): "' + a.say + '"', /Their snake fifty, over a minute ago\./.test(a.say) && /Their dorito one, called over a minute ago\./.test(a.say));
  a = ask('who', ST([mk('e1', 'their S50', 125000)], { alive: { us: 5, them: 2 }, me }));
  check('who: a sighting older than two minutes is not offered at all', a.say === 'They have two. No eyes on any of them.', a.say);
  a = ask('who', ST([mk('e1', 'their S50', 3000, 'call', { pinnedAt: NOW - 3000 })], { alive: { us: 5, them: 1 }, me }));
  check('who: a pinned enemy is said as pinned: "' + a.say + '"', a.say === 'They have one. Their snake fifty, pinned, called three seconds ago.');
  a = ask('who', ST([mk('e1', 'their S2', 5000, 'call', { approx: true })], { alive: { us: 5, them: 2 }, me }));
  check('who: a side-level guess is spoken as the side, never as a bunker: "' + a.say + '"', /Their snake side, called five seconds ago\./.test(a.say) && mentioned(a.say, F).length === 0 && a.show === '2 LEFT \u00b7 THEIR SNAKE SIDE');
  a = ask('who', ST([{ id: 'e1', team: 'them', x: -30, y: -30, spot: '', seenAt: NOW - 4000 }], { alive: { us: 5, them: 2 }, me }));
  check('who: a mark between bunkers is "the open", with its side: "' + a.say + '"', /The open, snake side, four seconds ago\./.test(a.say));
  a = ask('who', ST([mk('e1', 'S50', 4000)], { alive: { us: 5, them: 1 }, me }));
  check('who: an enemy in OUR half is "our ...": "' + a.say + '" / ' + a.show, a.say === 'They have one. Our snake fifty, four seconds ago.' && a.show === '1 LEFT \u00b7 OUR S50');
  a = ask('open', ST([mk('e1', 'S50', 1000)], { alive: { us: 5, them: 1 }, me }), { threat: { lanes: [{ spot: 'S50', fresh: true, ageSec: 1 }], alarm: 'S50', cover: 'D1' } });
  check('open: ... also as the one with the lane: "' + a.say + '"', a.say === 'Yes. Our snake fifty has a lane on you. Your cover, dorito one.' && a.show === 'OPEN \u00b7 OUR S50');
  a = C.answer('who', { F, state: ST([mk('e1', 'their S50', 4000)], { alive: { us: 4, them: 3 }, me }), now: NOW });
  check('who: works without a track (it is built from the state)', /Their snake fifty, four seconds ago/.test(a.say), a.say);

  // count
  a = ask('count', ST([], { alive: { us: 3, them: 2 } })); check('count: "' + a.say + '" / ' + a.show, a.say === "You're three on two, up one." && a.show === 'COUNT \u00b7 3 V 2');
  a = ask('count', ST([], { alive: { us: 2, them: 3 } })); check('count: "' + a.say + '"', a.say === "You're two on three, down one.");
  a = ask('count', ST([], { alive: { us: 2, them: 2 } })); check('count: "' + a.say + '"', a.say === "You're two on two, even.");
  a = ask('count', ST([], { alive: { them: 3 } })); check('count, only theirs known: "' + a.say + '"', a.say === 'They have three. Our count is unknown.' && a.show === 'THEM \u00b7 3 LEFT');
  a = ask('count', ST([], { alive: { us: 2 } })); check('count, only ours known: "' + a.say + '"', a.say === 'We have two. Their count is unknown.');
  a = ask('count', ST([], { alive: undefined })); check('count, none kept: "' + a.say + '"', a.say === 'No count yet.' && a.show === 'NO COUNT');
  a = ask('count', ST([], { alive: { us: 'x', them: -4 } })); check('count, junk numbers: a text count is unknown, a negative one is zero, nothing throws: "' + a.say + '"', a.say === 'None left. Our count is unknown.');

  // time
  const pt = (startAgo, len) => ST([], { point: { startedAt: NOW - startAgo, lengthSec: len } });
  a = ask('time', pt(80000, 180)); check('time: "' + a.say + '" / ' + a.show, a.say === 'One minute forty left.' && a.show === '1:40 LEFT');
  a = ask('time', pt(60000, 180)); check('time: "' + a.say + '"', a.say === 'Two minutes left.' && a.show === '2:00 LEFT');
  a = ask('time', pt(135500, 180)); check('time: "' + a.say + '"', a.say === 'Forty five seconds left.' && a.show === '0:45 LEFT');
  a = ask('time', pt(179000, 180)); check('time: "' + a.say + '"', a.say === 'One second left.' && a.show === '0:01 LEFT');
  a = ask('time', pt(181000, 180)); check('time over: "' + a.say + '"', a.say === "Time's up." && a.show === 'TIME UP');
  a = ask('time', ST([], { point: null })); check('time, no point running: "' + a.say + '"', a.say === 'No clock running.' && a.show === 'NO CLOCK');
  a = ask('time', pt(-5000, 180)); check('time, a clock that starts "in the future" never shows more than the point is long: ' + a.show, a.show === '3:00 LEFT');
  a = ask('time', ST([], { point: { startedAt: 'x', lengthSec: -1 } })); check('time, junk clock: no clock', a.say === 'No clock running.');

  // repeat
  a = C.answer('repeat', { F, state: null, now: NOW, last: { text: 'Snake fifty, shooting at you.', show: 'INCOMING \u00b7 THEIR S50' } });
  check('repeat: says the last line again (ctx2.last = VOICE\'s v.last)', a.say === 'Snake fifty, shooting at you.' && a.show === 'INCOMING \u00b7 THEIR S50');
  a = C.answer('repeat', { F, state: null, now: NOW, last: 'Last one.' }); check('repeat: a plain text works too', a.say === 'Last one.' && a.show === '');
  a = C.answer('repeat', { F, state: null, now: NOW }); check('repeat with nothing said yet: "' + a.say + '"', a.say === 'Nothing to repeat.' && fits(a));

  // open
  a = ask('open', ST([mk('e1', 'their S50', 1000)], { me: null }));
  check('open, without knowing where you are: asks for your bunker, names none: "' + a.say + '"', /I don't know where you are/.test(a.say) && mentioned(a.say, F).length === 0 && fits(a));
  st = ST([mk('e1', 'their S50', 1000)], { alive: { us: 5, them: 3 }, me });
  a = ask('open', st, { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } });
  check('open, a fresh lane on you: yes, who, and the cover: "' + a.say + '"', a.say === 'Yes. Their snake fifty has a lane on you. Your cover, dorito one.' && a.show === 'OPEN \u00b7 THEIR S50');
  a = ask('open', st, { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: null } });
  check('open, a lane and nowhere safe close by: "' + a.say + '"', a.say === 'Yes. Their snake fifty has a lane on you. No clean cover close.');
  a = ask('open', st, { threat: { lanes: [], alarm: 'their S50', cover: 'D1' } });
  check('open, the HUD raises its alarm without listing the lane: still a yes: "' + a.say + '"', a.say === 'Yes. Their snake fifty has a lane on you. Your cover, dorito one.');
  a = ask('open', st, { threat: { lanes: [{ spot: 'their S50', fresh: false, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } });
  check('open, the alarm names a lane the list calls old: the alarm wins', /^Yes\. Their snake fifty has a lane on you\./.test(a.say), a.say);
  a = ask('open', st, { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }, { spot: 'their D1', fresh: true, ageSec: 2 }], alarm: 'their S50', cover: 'D1' } });
  check('open, two lanes: "' + a.say + '"', a.say === 'Yes. Their snake fifty has a lane on you. Two lanes on you. Your cover, dorito one.');
  a = ask('open', st, { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 5 }], alarm: 'their S50', cover: 'D1' } });
  check('open, a lane resting on a 5 s old report says its age: "' + a.say + '"', /has a lane on you, five seconds old\./.test(a.say));
  a = ask('open', st, { threat: { lanes: [{ spot: 'their S50', fresh: false, ageSec: 8 }], alarm: null, cover: null } });
  check('open, only an old lane: a maybe, with its age: "' + a.say + '"', a.say === 'Maybe. Their snake fifty could see you. That is eight seconds old.' && a.show === 'MAYBE \u00b7 THEIR S50 8S');
  a = ask('open', st, { threat: { lanes: [], alarm: null, cover: null } });
  check('open, no lane from the one enemy in sight, two more unaccounted for: "' + a.say + '"', a.say === 'No lane on you from the one I can see. Two unaccounted for.' && a.show === 'NO KNOWN LANE');
  a = ask('open', ST([mk('e1', 'their S50', 6000, 'call')], { alive: { us: 5, them: 1 }, me }), { threat: { lanes: [], alarm: null, cover: null } });
  check('open, resting on a heard, 6 s old report: hedged, with the age: "' + a.say + '"', a.say === 'From what we know, no lane on you. Oldest read, six seconds.');
  a = ask('open', ST([], { alive: { us: 5, them: 3 }, me }), { threat: { lanes: [], alarm: null, cover: null } });
  check('open, nobody in sight: never "you are safe": "' + a.say + '"', a.say === "Can't tell. No eyes on anyone." && a.show === 'UNKNOWN \u00b7 NO EYES');
  a = ask('open', ST([mk('e1', 'their D1', 40000)], { alive: { us: 5, them: 3 }, me }), { threat: { lanes: [], alarm: null, cover: null } });
  check('open, only a 40 s old sighting: says so, with the age: "' + a.say + '"', a.say === "Can't tell. No eyes on anyone. Last known, their dorito one, forty seconds ago.");
  // the threat picture the HUD passes may be built on a guessed position: it must come out as a maybe, as a side
  st = ST([mk('e1', 'their S2', 1000, 'call', { approx: true })], { alive: { us: 5, them: 3 }, me });
  a = ask('open', st, { threat: { lanes: [{ spot: 'their S2', fresh: true, ageSec: 1 }], alarm: 'their S2', cover: 'D1' } });
  check('open, a "fresh lane" that rests on a side-level guess is only a maybe, and names the side: "' + a.say + '"', a.say === 'Maybe. Someone on their snake side could see you. That is one second old.' && mentioned(a.say, F).length === 0 && a.show === 'MAYBE \u00b7 THEIR SNAKE SIDE');
  a = ask('go', st, { threat: { lanes: [{ spot: 'their S2', fresh: true, ageSec: 1 }], alarm: 'their S2', cover: 'D1' } });
  check('go: a guess is no reason to run: "' + a.say + '"', !/Get to/.test(a.say), a.say);
  // without a threat from the HUD, the same picture is worked out from the field
  st = ST([mk('e1', 'their S2', 1000)], { alive: { us: 5, them: 3 }, me });      // their snake two sees D2 (test_regression: "their S2 -> D2 open")
  a = ask('open', st);
  check('open, no threat passed in: the lane is found from the field itself: "' + a.say + '"', /^Yes\. Their snake two has a lane on you\./.test(a.say), a.say);
  st = ST([mk('e1', 'their D1', 1000)], { alive: { us: 5, them: 3 }, me });      // their D1 does not see D2 ("their D1 -> D2 blocked")
  a = ask('open', st);
  check('... and a blocked one is not: "' + a.say + '"', a.say === 'No lane on you from the one I can see. Two unaccounted for.');

  // go
  a = ask('go', ST([mk('e1', 'their S50', 1000)], { me: null }));
  check('go, without knowing where you are: asks, names no bunker: "' + a.say + '"', /I don't know where you are/.test(a.say) && mentioned(a.say, F).length === 0);
  st = ST([mk('e1', 'their S50', 1000)], { alive: { us: 5, them: 3 }, me });
  a = ask('go', st, { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } });
  check('go, a lane on you and cover known: one move: "' + a.say + '"', a.say === 'Get to dorito one. Their snake fifty has a lane on you.' && a.show === 'GO \u00b7 D1');
  a = ask('go', st, { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: null } });
  check('go, a lane on you and no cover: stay: "' + a.say + '"', a.say === 'Stay tight. Their snake fifty has a lane on you. No clean cover close.' && a.show === 'HOLD \u00b7 NO COVER');
  a = ask('go', ST([], { alive: { us: 5, them: 3 }, me }), { threat: { lanes: [], alarm: null, cover: null } });
  check('go, nobody in sight: no bunker is made up: "' + a.say + '"', a.say === 'No eyes on anyone. Hold your lane and call what you see.' && mentioned(a.say, F).length === 0 && a.show === 'HOLD \u00b7 NO EYES');
  a = ask('go', ST([mk('e1', 'their D1', 30000)], { alive: { us: 5, them: 3 }, me }), { threat: { lanes: [], alarm: null, cover: null } });
  check('go, only a 30 s old sighting: that is not "eyes": hold', a.say === 'No eyes on anyone. Hold your lane and call what you see.', a.say);
  st = ST([mk('e1', 'their D1', 1000)], { alive: { us: 5, them: 1 }, me });
  a = ask('go', st, { threat: { lanes: [], alarm: null, cover: null } });
  check('go, the one enemy left is in sight and cannot see the next bunker: bump: "' + a.say + '"', a.say === 'Dorito three is clear. Bump up.' && a.show === 'GO \u00b7 D3');
  check('go: the bunker offered is a real one of OUR side, forward of you, that the known enemy has no lane on',
    (function () { const s = spot(F, a.show.replace('GO \u00b7 ', '')); return !!s && s.y < me.y && !F.laneOpen(D1.x, D1.y, s.x, s.y); })());
  st = ST([mk('e1', 'their D1', 8000, 'call')], { alive: { us: 5, them: 3 }, me });
  a = ask('go', st, { threat: { lanes: [], alarm: null, cover: null } });
  check('go, resting on a heard, 8 s old report: hedged ("From what we know"), with the age, and what is unaccounted for: "' + a.say + '"',
    a.say === 'From what we know, eight seconds old, dorito three is clear. Bump up. Two unaccounted for.');
  st = ST([mk('e1', 'their D1', 1000, 'call')], { alive: { us: 5, them: 1 }, me });
  a = ask('go', st, { threat: { lanes: [], alarm: null, cover: null } });
  check('go, heard this second: hedged without an age: "' + a.say + '"', a.say === 'From what we know, dorito three is clear. Bump up.');
  st = ST([mk('e1', 'their D1', 1000)], { alive: { us: 2, them: 4 }, me });
  a = ask('go', st, { threat: { lanes: [], alarm: null, cover: null } });
  check('go, down two players: hold: "' + a.say + '"', a.say === 'You are down two. Hold your bunker and make them come to you.' && a.show === 'HOLD \u00b7 DOWN 2');
  // every bunker ahead of D2 covered: enemies with open lanes everywhere
  st = ST([mk('e1', 'their S2', 1000), mk('e2', 'their D2', 1000), mk('e3', 'their D50', 1000), mk('e4', 'their CENTER', 1000), mk('e5', 'their S50', 1000)], { alive: { us: 5, them: 5 }, me });
  a = ask('go', st, { threat: { lanes: [], alarm: null, cover: null } });
  const fwd = F.SPOTS.filter((s) => s.side === 'us' && s.y < me.y - 3 && s.y >= -10 && Math.hypot(s.x - me.x, s.y - me.y) >= 4 && Math.hypot(s.x - me.x, s.y - me.y) <= 38);
  const clear = fwd.filter((s) => !st.players.some((p) => F.laneOpen(p.x, p.y, s.x, s.y)));
  check('go, with five enemies in sight: ' + (clear.length ? 'the bunker offered is one none of them can see' : 'every bunker ahead is covered: hold') + ': "' + a.say + '"',
    clear.length ? clear.some((s) => a.show === 'GO \u00b7 ' + s.name) : (a.say === 'Every bunker ahead is covered. Hold.' && a.show === 'HOLD'));
  st = ST([mk('e1', 'their D1', 1000), P('t9', 'us', 'D3', 2000)], { alive: { us: 5, them: 1 }, me });
  a = ask('go', st, { threat: { lanes: [], alarm: null, cover: null } });
  check('go: a bunker a teammate already holds is not offered: "' + a.say + '"', a.show !== 'GO \u00b7 D3', a.show);
  st = ST([mk('e1', 'their D1', 1000)], { alive: { us: 5, them: 1 }, me });
  a = C.answer('go', { F: { SPOTS: F.SPOTS, speakName: F.speakName }, state: st, now: NOW, track: C.track(null, st, NOW), threat: { lanes: [], alarm: null, cover: null } });
  check('go on a field model that cannot check lanes: hold, no bunker made up: "' + a.say + '"', a.say === 'Hold. I cannot read lanes on this field.' && mentioned(a.say, F).length === 0);
  // side-level guess: every bunker of that lane is taken as a possible shooter
  st = ST([mk('e1', 'their S2', 1000, 'call', { approx: true })], { alive: { us: 5, them: 1 }, me: { x: -18, y: 38.7, spot: 'CAKE' } });
  a = ask('go', st, { threat: { lanes: [], alarm: null, cover: null } });
  const offered = /^GO \u00b7 (.+)$/.exec(a.show);
  check('go, with an enemy "somewhere in their snake": a bunker is offered only if NO bunker of their snake has a lane on it: ' + a.show,
    !offered || !['their S1', 'their S2', 'their S50'].some((n) => { const e = spot(F, n), s = spot(F, offered[1]); return F.laneOpen(e.x, e.y, s.x, s.y); }));

  // a map that was never measured on site (ctx2.mapped === false): lanes and cover are what the MAP says, and it says so
  const laneOn = { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } }, noLane = { threat: { lanes: [], alarm: null, cover: null } };
  const st1 = ST([mk('e1', 'their S50', 1000)], { alive: { us: 5, them: 3 }, me }), st2 = ST([mk('e1', 'their D1', 1000)], { alive: { us: 5, them: 1 }, me });
  const unmapped = (q, s, extra) => ask(q, s, Object.assign({ mapped: false }, extra));
  a = unmapped('open', st1, laneOn);
  check('unmeasured map, open, a lane on him: "' + a.say + '" / ' + a.show, a.say === 'Map says yes. Their snake fifty has a lane on you. Your cover, dorito one.' && a.show === 'OPEN? \u00b7 THEIR S50');
  a = unmapped('open', ST([mk('e1', 'their S50', 4000)], { alive: { us: 5, them: 3 }, me }), { threat: { lanes: [{ spot: 'their S50', fresh: false, ageSec: 4 }], alarm: null, cover: 'D1' } });
  check('unmeasured map, open, an old lane: "' + a.say + '" / ' + a.show, a.say === 'Map says maybe. Their snake fifty could see you. That is four seconds old.' && a.show === 'MAYBE? \u00b7 THEIR S50 4S');
  a = unmapped('open', st2, noLane);
  check('unmeasured map, open, no lane: "' + a.say + '" / ' + a.show, a.say === 'Map says no lane on you.' && a.show === 'MAP \u00b7 NO LANE');
  a = unmapped('go', st1, laneOn);
  check('unmeasured map, go, a lane on him: "' + a.say + '" / ' + a.show, a.say === 'Map says get to dorito one. Their snake fifty has a lane on you.' && a.show === 'GO? \u00b7 D1');
  a = unmapped('go', st1, { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: null } });
  check('unmeasured map, go, a lane and no cover: "' + a.say + '" / ' + a.show, a.say === 'Map says stay tight. Their snake fifty has a lane on you. No clean cover close.' && a.show === 'HOLD? \u00b7 NO COVER');
  a = unmapped('go', st2, noLane);
  check('unmeasured map, go, a bunker forward: "' + a.say + '" / ' + a.show, a.say === 'Map says try dorito three.' && a.show === 'GO? \u00b7 D3');
  a = unmapped('go', ST([mk('e1', 'their D1', 5000)], { alive: { us: 5, them: 3 }, me }), noLane);
  check('unmeasured map, go, from old information: the age and the missing enemies are still said: "' + a.say + '"', a.say === 'Map says try dorito three. From what we know, five seconds old. Two unaccounted for.');
  a = unmapped('go', ST([], { alive: { us: 5, them: 3 }, me }), noLane);
  check('unmeasured map, go, nobody seen: nothing from the map to say, the same as a measured one: "' + a.say + '"', a.say === 'No eyes on anyone. Hold your lane and call what you see.');
  a = unmapped('who', st1);
  check('unmeasured map: "who" is about reports, not the map: unchanged', a.say === ask('who', st1).say);
  ['open', 'go'].forEach((qq) => [laneOn, noLane].forEach((x) => {
    const today = ask(qq, st2, x), t2 = ask(qq, st2, Object.assign({ mapped: true }, x));
    check('mapped true or not given: ' + qq + ' says what it said before ("' + today.say + '")', t2.say === today.say && t2.show === today.show && !/^Map says/.test(today.say) && !/\?/.test(today.show));
  }));

  // the rule for every answer in every state: never a bunker nobody reported, lens line at most 28, never a throw
  let seed = 99, bad = [];
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const names = F.SPOTS.map((s) => s.name);
  for (let i = 0; i < 600; i++) {
    const players = Array.from({ length: Math.floor(rnd() * 6) }, (_, k) => {
      const s = spot(F, names[Math.floor(rnd() * names.length)]);
      return { id: 'r' + k, team: rnd() < 0.7 ? 'them' : 'us', x: s.x, y: s.y, spot: rnd() < 0.85 ? s.name : '', seenAt: NOW - Math.floor(rnd() * 150000), src: ['spot', 'call', 'cam'][Math.floor(rnd() * 3)],
        out: rnd() < 0.15, outAt: NOW - 3000, approx: rnd() < 0.15, pinnedAt: rnd() < 0.2 ? NOW - 2000 : undefined };
    });
    const myS = spot(F, names.filter((n) => n.indexOf('their ') < 0)[Math.floor(rnd() * 17)]);
    const state = { alive: rnd() < 0.8 ? { us: Math.floor(rnd() * 6), them: Math.floor(rnd() * 6) } : undefined, me: rnd() < 0.85 ? { x: myS.x, y: myS.y, spot: myS.name } : null,
      point: rnd() < 0.5 ? { startedAt: NOW - Math.floor(rnd() * 200000), lengthSec: 180 } : null, players };
    const tr = C.track(null, state, NOW), reported = {};
    players.forEach((p) => { if (p.team === 'them' && !p.out) reported[p.spot || F.nearestSpot(p.x, p.y, 12).name] = 1; });
    ['who', 'open', 'go', 'count', 'time', 'repeat', 'bogus'].forEach((q) => {
      let ans; try { ans = C.answer(q, { F, state, now: NOW, track: tr }); } catch (e) { bad.push(q + ' threw ' + e); return; }
      if (!fits(ans)) bad.push(q + ' show ' + ans.show);
      mentioned(ans.say, F).forEach((n) => {
        const theirs = n.indexOf('their ') === 0;
        if (theirs && !reported[n]) bad.push(q + ' named ' + n + ' which nobody reported: ' + ans.say);      // an enemy position must have been reported
        if (!theirs && q === 'who' && !reported[n]) bad.push('who named ' + n);
        if (!theirs && q === 'who' && ans.say.toLowerCase().indexOf('our ' + F.speakName(n)) < 0) bad.push('an enemy in our half must be said as "our ...": ' + ans.say);
      });
    });
  }
  check('600 random games x 7 questions: no enemy position that nobody reported, lens line at most 28 characters, never a throw', bad.length === 0, bad.slice(0, 3));
  a = C.answer('bogus', { F, state: null, now: NOW });
  check('a question that does not exist gets an empty answer', a.say === '' && a.show === '');
  let err = null;
  try { [undefined, null, {}, { F: 3, state: 'x', now: 'y', track: 7, threat: 'z' }, { F, state: { players: [null], me: { x: 'a' } }, track: { enemies: { a: null, b: 5 } }, threat: { lanes: [null, 5, { spot: null }, { spot: { name: 'their S50' }, fresh: 1, ageSec: 'x' }], cover: {}, alarm: 9 } }]
    .forEach((c) => ['who', 'open', 'go', 'count', 'time', 'repeat'].forEach((q) => { const x = C.answer(q, c); if (!fits(x)) throw new Error('shape'); })); } catch (e) { err = e; }
  check('junk context never throws', !err, String(err));
  const frozen = freeze({ F: null, state: freeze(clone(ST([mk('e1', 'their S50', 1000)], { me }))), now: NOW, track: freeze(C.track(null, ST([mk('e1', 'their S50', 1000)], { me }), NOW)), threat: freeze({ lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' }) });
  try { ['who', 'open', 'go', 'count', 'time', 'repeat'].forEach((q) => C.answer(q, frozen)); } catch (e) { err = e; }
  check('answer() is pure (frozen context)', !err, String(err));
})();

// ---------- the whole loop ----------
// ---------- a 5 v 5 game: two or three players at one bunker ----------
section('a 5 v 5 game: two or three at one bunker are that many marks, never one');
(function () {
  const at = (name) => spot(F, name);
  const said = (text, st) => C.parse(text, { F, state: st || null, now: NOW });
  const marks = (st, name, team) => st.players.filter((q) => q.team === (team || 'them') && q.spot === name && !q.out);
  const ids = (list) => list.map((q) => q.id);
  const G = (id, name, age, more) => Object.assign({ id, team: 'them', x: at(name).x, y: at(name).y, spot: name, seenAt: NOW - age, src: 'spot' }, more || {});
  let r, st, a, u, m;

  r = said('two on D2');
  check('"two on D2": two events at their D2, said "Their dorito two, two enemies, copy that.", shown "2 ENEMIES \u00b7 THEIR D2"',
    r.events.length === 2 && r.events.every((e) => e.t === 'enemy' && e.spot === 'their D2') && r.say === 'Their dorito two, two enemies, copy that.' && r.show === '2 ENEMIES \u00b7 THEIR D2', [r.say, r.show]);
  r = said('two of us in snake fifty');
  check('"two of us in snake fifty": two teammate events, said "Snake fifty, two teammates, copy that.", shown "2 MATES \u00b7 S50"',
    r.events.length === 2 && r.events.every((e) => e.t === 'mate' && e.spot === 'S50') && r.say === 'Snake fifty, two teammates, copy that.' && r.show === '2 MATES \u00b7 S50', [r.say, r.show]);
  r = said('two on D2 and one at home');
  check('"two on D2 and one at home": "Their dorito two, two enemies, and their home, one enemy, copy that." / "2 ENEMIES \u00b7 THEIR D2 +1"',
    r.say === 'Their dorito two, two enemies, and their home, one enemy, copy that.' && r.show === '2 ENEMIES \u00b7 THEIR D2 +1', [r.say, r.show]);
  r = said('two in the dorito');
  check('a count too long for the lens drops the word: "2 \u00b7 THEIR DORITO SIDE"', r.show === '2 \u00b7 THEIR DORITO SIDE' && r.say === 'Their dorito side, two enemies, copy that.', [r.say, r.show]);
  r = said('four on D2');
  check('at most three at one bunker: "four on D2" is three ("Their dorito two, three enemies")', r.events.length === 3 && /three enemies/.test(r.say), r.say);
  r = said('snake fifty, D2, D3, home and the cake');
  check('five bunkers in one callout (a whole side): five events, "+4" on the lens', r.events.length === 5 && r.show === 'ENEMY \u00b7 THEIR S50 +4' &&
    r.say === 'Their snake fifty, their dorito two, their dorito three, their home and their cake, enemies, copy that.', [r.say, r.show]);
  check('... six bunkers is not one side: nothing', said('snake fifty, D2, D3, home, cake and tree').kind === 'none');

  // apply: N events at one bunker leave N live marks there
  a = C.apply(ST([]), said('two on D2').events, NOW);
  m = marks(a, 'their D2');
  check('apply "two on D2" on an empty game: two marks at their D2, distinct ids, the same spot, both heard (src "call")',
    m.length === 2 && m[0].id !== m[1].id && m.every((q) => q.x === at('their D2').x && q.y === at('their D2').y && q.src === 'call' && q.seenAt === NOW), ids(m));
  st = ST([G('e1', 'their D2', 3000)]);
  a = C.apply(st, said('two on D2', st).events, NOW);
  m = marks(a, 'their D2');
  check('... with one already there: he is refreshed (id kept) and ONE new mark is added - never merged into him',
    m.length === 2 && m.some((q) => q.id === 'e1' && q.seenAt === NOW && q.src === 'call') && m.some((q) => q.id !== 'e1'), ids(m));
  u = C.undo(a, st, a);
  check('... undo takes back exactly that: the new mark goes, his mark is as it was', same(u.players, st.players), u.players);
  st = ST([G('e1', 'their D2', 5000), G('e2', 'their D2', 3000)]);
  a = C.apply(st, said('one on D2', st).events, NOW);
  check('a later "one on D2" with two there refreshes the NEWEST only; the other is left to age',
    marks(a, 'their D2').length === 2 && a.players.filter((q) => q.id === 'e2')[0].seenAt === NOW && a.players.filter((q) => q.id === 'e1')[0].seenAt === NOW - 5000);
  a = C.apply(st, said('two on D2', st).events, NOW);
  check('"two on D2" with two there refreshes both, adds none', marks(a, 'their D2').length === 2 && marks(a, 'their D2').every((q) => q.seenAt === NOW));
  st = ST([G('e1', 'their D2', 5000), G('e2', 'their D2', 3000), G('e3', 'their D2', 4000)]);
  a = C.apply(st, said('two on D2', st).events, NOW);
  check('"two on D2" with three there: the two newest are refreshed, the oldest ages', a.players.filter((q) => q.seenAt === NOW).map((q) => q.id).sort().join() === 'e2,e3');
  st = ST([G('e1', 'their D2', 3000)]);
  a = C.apply(st, said('three on D2', st).events, NOW);
  u = C.undo(a, st, a);
  check('"three on D2" with one there: three marks; undo leaves exactly the one from before', marks(a, 'their D2').length === 3 && same(u.players, st.players));
  a = C.apply(ST([G('e1', 'their D2', 3000)]), [EV('shot', D2), EV('enemy', D2)], NOW);
  check('two KINDS of report at one bunker ("D2 is shooting at me, enemy D2") are still one player: one mark', marks(a, 'their D2').length === 1 && a.shot.id === 'e1');
  a = C.apply(ST([]), said('two of us in snake fifty').events, NOW);
  check('"two of us in snake fifty": two teammate marks at S50', marks(a, 'S50', 'us').length === 2);
  a = C.apply(ST([]), said('three on D2, three on D3 and two at home').events, NOW);
  check('eight events in one callout are all applied (3 + 3 + 2 marks)', marks(a, 'their D2').length === 3 && marks(a, 'their D3').length === 3 && marks(a, 'their HOME').length === 2);

  // a side-level count beside a known player
  st = ST([G('e1', 'their S50', 3000)]);
  r = said('two in the snake', st);
  a = C.apply(st, r.events, NOW);
  const guess = a.players.filter((q) => q.approx === true)[0];
  check('"two in the snake" with one marked at snake fifty: he is refreshed where he is (exact), the second is a guess on the snake side beside him',
    r.say === 'Their snake fifty and their snake side, enemies, copy that.' && a.players.filter((q) => q.id === 'e1')[0].seenAt === NOW && !a.players.filter((q) => q.id === 'e1')[0].approx &&
    guess && guess.spot === 'their S2' && same(guess.beside, ['e1']), [r.say, a.players]);
  check('... settle keeps both (made in the same moment)', C.settle(a).players.length === 2);
  let later = clone(a); later.players[0].seenAt = NOW + 2000; later.players[0].src = 'spot';
  check('... the spotter seeing HIM again does not take the guess away (he is another player)', C.settle(later).players.length === 2);
  later = clone(a); later.players.push(G('e7', 'their S1', -2000));
  check('... a NEW exact mark on the snake does: the guess was him', C.settle(later).players.map((q) => q.id).sort().join() === 'e1,e7');
  check('settle: two guesses and one newer exact mark leave one guess (the newer)', ids(C.settle(ST([G('g1', 'their S2', 6000, { approx: true }), G('g2', 'their S2', 5000, { approx: true }), G('e1', 'their S50', 1000)])).players).sort().join() === 'e1,g2');

  // remembered and answered
  st = C.apply(ST([G('e1', 'their S50', 4000), G('e4', 'their HOME', 8000), G('e5', 'their CAKE', 9000)]), said('two on D2').events, NOW - 2000);
  const tr = C.track(null, st, NOW);
  check('track: two marks at one bunker are two enemies', Object.keys(tr.enemies).filter((k) => tr.enemies[k].spot === 'their D2').length === 2);
  a = C.answer('who', { F, state: st, now: NOW, track: tr });
  check('"who\'s left" with five known: all five, the two at one bunker said once: "' + a.say + '" / ' + a.show,
    a.say === 'They have five. Their dorito two, two of them, called two seconds ago. Their snake fifty, four seconds ago. Their home, eight seconds ago. Their cake, nine seconds ago.' &&
    a.show === '5 LEFT \u00b7 THEIR D2 +4');
  a = C.answer('who', { F, state: Object.assign(clone(st), { alive: undefined }), now: NOW });
  check('... with no count kept, still all five', mentioned(a.say, F).length === 4 && /two of them/.test(a.say), a.say);
  a = C.answer('count', { F, state: ST([]), now: NOW });
  check('count: five on five', a.say === "You're five on five, even." && a.show === 'COUNT \u00b7 5 V 5', a.say);
  r = said('five left');
  check('"five left" sets their count to five', r.events.length === 1 && r.events[0].t === 'count' && r.events[0].them === 5);
})();

section('said -> parsed -> applied -> remembered -> answered');
(function () {
  let T = NOW, st = { alive: { us: 5, them: 5 }, point: { startedAt: NOW - 60000, lengthSec: 180 }, me: null, players: [], shot: null, uavUntil: 0 }, tr = null;
  const hear = (u, dt) => { T += dt; const r = C.parse(u, { F, state: st, now: T }); if (r.kind === 'event') st = C.apply(st, r.events, T); tr = C.track(tr, st, T); return r.kind === 'question' ? C.answer(r.question, { F, state: st, now: T, track: tr }) : r; };
  hear("I'm in D2", 0); hear('snake fifty', 1000);
  let a = hear("Jarvis who's left", 2000);
  check('"snake fifty" ... 2 s ... "Jarvis who\'s left": "' + a.say + '"', a.say === 'They have five. Their snake fifty, called two seconds ago. No eyes on the other four.');
  hear('pinned from the snake side', 3000);
  check('"pinned from the snake side" lands on the snake player already known (no second mark)', st.players.length === 1 && st.shot && st.shot.id === st.players[0].id && st.players[0].spot === 'their S50');
  hear('got him at snake fifty', 4000);
  a = hear("Jarvis what's the count", 500);
  check('"got him at snake fifty": the X, and the count: "' + a.say + '"', st.players[0].out === true && a.say === "You're five on four, up one.");
  hear('one in the dorito side', 2000);
  check('"one in the dorito side": one guessed mark', st.players.length === 2 && st.players[1].approx === true);
  hear('their D1', 3000);
  check('"their D1" then pins the guess down: still one mark for that enemy, now exact', st.players.length === 2 && st.players[1].spot === 'their D1' && st.players[1].approx === undefined);
  hear('he bumped to D2', 5000);
  check('"he bumped to D2": the same mark moved (id kept)', st.players.length === 2 && st.players[1].spot === 'their D2');
  a = hear("Jarvis who's left", 15000);
  check('15 s later: "' + a.say + '"', a.say === 'They have four. Their dorito two, called fifteen seconds ago. No eyes on the other three.');
})();

// ---------- the real fields: Maui and Sunol ----------
// v0.6: public/fields.js holds the true-size Maui and Sunol (the lens map, traced from photos, mirror-symmetric), named
// the way players call them: S1.. / D1.. by depth, HOME, shape words in the middle (MAYA 1, TEMPLE 2, CAN, BIG BRICK),
// and on the 50 S50, D50, CENTER, TEMPLE 50, CAN 50 S... The older drone-photo Sunol layouts in tests/fixtures are still
// loaded below to show that field.js names any layout so that every name can be called.
// Every layout is loaded with this folder's public/field.js AND with tests/fixtures/field-merged.js (a copy of the merged
// field.js of 17 Dec 2026: solo pieces, unique names, and speakName saying "knuckle two", "center dorito", "fifty can").
const FIELDS_JS = require(path.join(ROOT, 'public', 'fields.js'));
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
const SUNOL_MIRROR = readJson('sunol-mirror-only-layout.json'), SUNOL_DRONE = readJson('sunol-drone-layout.json');
const MERGED_FIELD_JS = path.join(__dirname, 'fixtures', 'field-merged.js');
function loadFieldFrom(file, layout) {
  const box = { window: {}, module: { exports: {} }, console };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), box);
  const Fx = box.module.exports && typeof box.module.exports.load === 'function' ? box.module.exports : box.window.FIELD;
  if (layout) Fx.load(clone(layout));
  return Fx;
}
const FM = loadField(clone(FIELDS_JS.maui.layout)), FS = loadField(clone(FIELDS_JS.sunol.layout));
const REAL_LAYOUTS = [['Maui (true size, fields.js)', FIELDS_JS.maui.layout], ['Sunol (true size, fields.js: the one in use)', FIELDS_JS.sunol.layout],
  ['Sunol (older drone-photo layout, mirror only)', SUNOL_MIRROR], ['Sunol (older drone-photo layout, with solo pieces)', SUNOL_DRONE]];
const WORDNUM = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve', 50: 'fifty' };
const HEARD_AS = { 1: ['won'], 2: ['to', 'too'], 4: ['for'] };
// Every way a bunker name is said, worked out here from the name alone (not by the code under test).
function formsOf(n, Fx) {
  const out = new Set([n.toLowerCase(), Fx.speakName(n).toLowerCase()]), w = n.split(' '), last = w[w.length - 1], m = /^([SD])(\d+)$/.exec(n);
  out.add(w.map((x) => (/^\d+$/.test(x) ? WORDNUM[x] || x : x.toLowerCase())).join(' '));
  const stem = w.slice(0, -1).join(' ').toLowerCase();
  if (w.length > 1 && /^\d+$/.test(last)) (HEARD_AS[last] || []).forEach((h) => out.add(stem + ' ' + h));
  if (w.length > 1 && last === 'D') ['dorito', 'd', 'dee'].forEach((h) => out.add(stem + ' ' + h));
  if (w.length > 1 && last === 'S') ['snake', 's', 'es'].forEach((h) => out.add(stem + ' ' + h));
  if (m) [WORDNUM[m[2]] || m[2], m[2]].concat(HEARD_AS[m[2]] || []).forEach((x) => { out.add((m[1] === 'S' ? 'snake ' : 'dorito ') + x); out.add(m[1].toLowerCase() + ' ' + x); });
  return Array.from(out);
}
section('the real fields: every bunker name, as written, as Jarvis says it, and as recognisers write it');
[['field.js', path.join(ROOT, 'public', 'field.js')], ['merged field.js', MERGED_FIELD_JS]].forEach((ff) => {
  REAL_LAYOUTS.forEach((rl) => {
    const Fx = loadFieldFrom(ff[1], rl[1]);
    const names = []; Fx.SPOTS.forEach((s) => { if (s.side === 'us' && s.name !== 'BASE' && names.indexOf(s.name) < 0) names.push(s.name); });
    const bad = [], alone = [], echo = []; let forms = 0;
    names.forEach((n) => {
      formsOf(n, Fx).forEach((f) => {
        forms++;
        const r1 = C.parse('one at ' + f, { F: Fx, state: null, now: NOW }), r2 = C.parse("I'm in " + f, { F: Fx, state: null, now: NOW });
        if (!(r1.kind === 'event' && r1.events.length === 1 && r1.events[0].t === 'enemy' && r1.events[0].spot === 'their ' + n)) bad.push('one at ' + f + ' -> ' + brief(r1));
        if (!(r2.kind === 'event' && r2.events.length === 1 && r2.events[0].t === 'me' && r2.events[0].spot === n)) bad.push("I'm in " + f + ' -> ' + brief(r2));
        const r3 = C.parse(f, { F: Fx, state: null, now: NOW }), several = f.split(' ').length > 1 || /\d/.test(f);
        if (several ? !(r3.kind === 'event' && r3.events.length === 1 && r3.events[0].spot === 'their ' + n) : r3.kind !== 'none') alone.push(f + ' -> ' + brief(r3));
      });
      const said = Fx.speakName('their ' + n), r4 = C.parse(said, { F: Fx, state: null, now: NOW });
      if (!(r4.kind === 'event' && r4.events.length === 1 && r4.events[0].t === 'enemy' && r4.events[0].spot === 'their ' + n)) echo.push(said + ' -> ' + brief(r4));
    });
    check(rl[0] + ' with ' + ff[0] + ': all ' + names.length + ' bunker names, ' + forms + ' ways of saying them, each found as exactly that bunker ("one at ...": theirs; "I\'m in ...": ours)', bad.length === 0, bad.slice(0, 6));
    check(rl[0] + ' with ' + ff[0] + ': a name of two words or a number stands alone as an enemy callout; a single everyday word ("box", "tower") does not', alone.length === 0, alone.slice(0, 6));
    check(rl[0] + ' with ' + ff[0] + ': every name as Jarvis says it ("their knuckle two"), said back by the player, is that bunker', echo.length === 0, echo.slice(0, 6));
  });
});
const REAL_ROWS = {
  maui: [
    ['maya one', 'E their MAYA 1'], ['maya won', 'E their MAYA 1'], ['one at maya two', 'E their MAYA 2'], ['maya to', 'E their MAYA 2'], ['maya two is out', 'O them their MAYA 2'],
    ['pinned from maya one', 'SH their MAYA 1'], ['big brick', 'E their BIG BRICK'], ['one at the big brick', 'E their BIG BRICK'], ['big brick is out', 'O them their BIG BRICK'],
    ['can fifty', 'E their CAN 50'], ['the fifty can', 'E their CAN 50'], ['can fifty snake', 'E their CAN 50 S'], ['can fifty s', 'E their CAN 50 S'], ['can fifty dorito', 'E their CAN 50 D'], ['can fifty d', 'E their CAN 50 D'],
    ['temple fifty', 'E their TEMPLE 50'], ['one at the temple', 'E their TEMPLE'], ['temple', 'NONE'], ['can', 'NONE'], ['one at the can', 'E their CAN'],
    ['s fifty', 'E their S50'], ['snake fifty', 'E their S50'], ['d four', 'E their D4'], ['d for', 'E their D4'], ['dorito seven', 'E their D7'], ["I'm in dorito two", 'ME D2'], ['we lost snake three', 'O us S3'],
    ['one at center', 'E their CENTER'], ['he bumped to maya two', 'MV their MAYA 2'], ['he bumped to d fifty', 'MV their D50'], ['our maya one', 'NONE'], ['one in our maya one', 'E MAYA 1'],
    ['one at their home', 'E their HOME'], ['two at maya one', 'E their MAYA 1; E their MAYA 1'], ['a couple on the big brick', 'E their BIG BRICK; E their BIG BRICK'], ['two of us in maya two', 'MT MAYA 2; MT MAYA 2'],
    ['snake fifty, maya two, the big brick and can fifty', 'E their S50; E their MAYA 2; E their BIG BRICK; E their CAN 50']
  ],
  sunol: [
    ['temple two', 'E their TEMPLE 2'], ['temple to', 'E their TEMPLE 2'], ['their temple two', 'E their TEMPLE 2'], ['pinned from temple three', 'SH their TEMPLE 3'], ['temple one is out', 'O them their TEMPLE 1'],
    ['s fifty', 'E their S50'], ['d four', 'E their D4'], ['dorito eight', 'E their D8'], ['snake seven', 'E their S7'],
    ['temple fifty snake', 'E their TEMPLE 50 S'], ['temple fifty s', 'E their TEMPLE 50 S'], ['temple fifty dorito', 'E their TEMPLE 50 D'], ['temple fifty d', 'E their TEMPLE 50 D'], ['temple fifty dee', 'E their TEMPLE 50 D'],
    ['their temple fifty snake', 'E their TEMPLE 50 S'], ['temple fifty dorito is out', 'O them their TEMPLE 50 D'],
    ['one at center', 'E their CENTER'], ['one at their home', 'E their HOME'], ['temple', 'NONE'], ["I'm in temple one", 'ME TEMPLE 1'], ["I'm in dorito two", 'ME D2'],
    ['he bumped to temple fifty snake', 'MV their TEMPLE 50 S'], ['our temple two', 'NONE'], ['one in our temple two', 'E TEMPLE 2'], ['we lost snake one', 'O us S1'],
    ['two on temple two', 'E their TEMPLE 2; E their TEMPLE 2'], ['a couple at center', 'E their CENTER; E their CENTER'], ['three of us in temple one', 'MT TEMPLE 1; MT TEMPLE 1; MT TEMPLE 1'],
    ['snake fifty, temple two, center, dorito four and their home', 'E their S50; E their TEMPLE 2; E their CENTER; E their D4; E their HOME']
  ]
};
run(REAL_ROWS.maui, 'Maui: names as they are called', null, FM);
run(REAL_ROWS.sunol, 'Sunol: names as they are called', null, FS);

// ---------- Jarvis heard by his own microphones ----------
// The glasses' microphones hear Jarvis. Every sentence this module writes for Jarvis to say (confirmations, answers) must
// read back as nothing: exactly as written, without its punctuation (a recogniser writes none), one sentence at a time (a
// recogniser may cut at each full stop), and all of that also right after "Jarvis" (the 6 s wake hold), where a line like
// "Tactical." would be the command again. Every lens line must read back as nothing too.
section('Jarvis is never heard as a callout: every line this module writes reads back as nothing');
const ECHO = { say: new Map(), show: new Map() };
function heardBack(r, from) { if (r.say) ECHO.say.set(r.say, ECHO.say.get(r.say) || from); if (r.show) ECHO.show.set(r.show, ECHO.show.get(r.show) || from); }
(function () {
  const fields = [['template', F], ['custom', FC], ['maui', FM], ['sunol', FS]];
  [POS_ENEMY, POS_SHOT, POS_OUT, POS_REST, MANGLED, SIDES, WAKE, COUNTED].forEach((t) => t.forEach((row) => heardBack(C.parse(row[0], { F, state: null, now: NOW }), row[0])));
  WITH_STATE.forEach((row) => heardBack(C.parse(row[0], { F, state: row[2], now: NOW }), row[0]));
  CUSTOM_ROWS.forEach((row) => heardBack(C.parse(row[0], { F: FC, state: null, now: NOW }), row[0]));
  REAL_ROWS.maui.forEach((row) => heardBack(C.parse(row[0], { F: FM, state: null, now: NOW }), row[0]));
  REAL_ROWS.sunol.forEach((row) => heardBack(C.parse(row[0], { F: FS, state: null, now: NOW }), row[0]));
  fields.forEach((fx) => {
    const Fx = fx[1], names = Fx.SPOTS.filter((s) => s.name !== 'BASE' && s.name !== 'their BASE').map((s) => s.name);
    names.forEach((n) => ['one at ', 'pinned from ', '', 'got him at ', 'we lost ', "I'm in ", 'he moved to ', 'Mike is in '].forEach((pre) => {
      const said = Fx.speakName(n);
      heardBack(C.parse(pre + said, { F: Fx, state: null, now: NOW }), fx[0] + ': ' + pre + said);
    }));
    ['one at ' + Fx.speakName(names[0]) + ' and one down', "I'm hit", 'got two', 'three left', 'it is two on three', "it's just me", 'we have two left', 'man down', 'one down'].forEach((u) => heardBack(C.parse(u, { F: Fx, state: null, now: NOW }), fx[0] + ': ' + u));
    // answers: every question over a spread of games, on every field
    const sp = (n) => Fx.SPOTS.filter((s) => s.name === n)[0] || Fx.SPOTS[0];
    const mark = (id, n, age, more) => { const s = sp(n); return Object.assign({ id, team: 'them', x: s.x, y: s.y, spot: s.name, seenAt: NOW - age }, more || {}); };
    const theirs = names.filter((n) => n.indexOf('their ') === 0), ours = names.filter((n) => n.indexOf('their ') !== 0);
    const meAt = sp(ours[Math.min(3, ours.length - 1)]), me = { x: meAt.x, y: meAt.y, spot: meAt.name };
    const games = [ST([], { me }), ST([mark('e1', theirs[0], 500)], { me }), ST([mark('e1', theirs[0], 4000), mark('e2', theirs[1], 12000, { src: 'call' })], { alive: { us: 3, them: 3 }, me }),
      ST([mark('e1', theirs[2], 4000)], { alive: { them: 1 }, me }), ST([], { alive: { us: 2 }, me }), ST([], { alive: undefined, me }), ST([], { alive: { us: 0, them: 0 }, me }),
      ST([], { alive: { us: 1, them: 4 }, me }), ST([mark('e1', theirs[3], 3000, { pinnedAt: NOW - 3000, src: 'call' })], { alive: { us: 4, them: 1 }, me }),
      ST([mark('e1', theirs[4], 5000, { approx: true, src: 'call' })], { alive: { us: 4, them: 2 }, me }), ST([mark('e1', ours[0], 4000)], { alive: { us: 2, them: 1 }, me }),
      ST([mark('e1', theirs[5], 90000), mark('e2', theirs[6], 1000), mark('e3', theirs[7], 2000), mark('e4', theirs[8], 9000)], { alive: { us: 2, them: 5 }, me }),
      ST([], { point: { startedAt: NOW - 80000, lengthSec: 180 }, me }), ST([], { point: { startedAt: NOW - 181000, lengthSec: 180 }, me }), ST([], { point: { startedAt: NOW - 135500, lengthSec: 180 }, me }),
      ST([mark('e1', theirs[0], 1000)], { me: null }), ST([{ id: 'e1', team: 'them', x: -30, y: -30, spot: '', seenAt: NOW - 4000 }], { alive: { us: 5, them: 2 }, me })];
    games.forEach((st, i) => ['who', 'open', 'go', 'count', 'time', 'repeat'].forEach((q) => {
      heardBack(C.answer(q, { F: Fx, state: st, now: NOW, track: C.track(null, st, NOW) }), fx[0] + ': ' + q + ' #' + i);
      heardBack(C.answer(q, { F: Fx, state: st, now: NOW, track: C.track(null, st, NOW), threat: { lanes: [{ spot: theirs[0], fresh: true, ageSec: 1 }, { spot: theirs[1], fresh: false, ageSec: 6 }], alarm: theirs[0], cover: ours[1] } }), fx[0] + ': ' + q + ' (lane) #' + i);
      heardBack(C.answer(q, { F: Fx, state: st, now: NOW, mapped: false }), fx[0] + ': ' + q + ' (unmeasured map) #' + i);
      heardBack(C.answer(q, { F: Fx, state: st, now: NOW, mapped: false, threat: { lanes: [{ spot: theirs[0], fresh: true, ageSec: 1 }], alarm: theirs[0], cover: ours[1] } }), fx[0] + ': ' + q + ' (unmeasured map, lane) #' + i);
    }));
  });
  const strip = (t) => t.replace(/[^A-Za-z0-9' ]+/g, ' ').trim();
  const sentences = (t) => t.split(/(?<=[.!?])\s+/).filter(Boolean);
  const plain = { F, state: null, now: NOW }, woke = { F, state: null, now: NOW, wakeAt: NOW - 1000 };
  const heardAsSomething = [], wokeAsSomething = []; let n = 0;
  ECHO.say.forEach((from, text) => {
    const variants = [text, strip(text)]; sentences(text).forEach((s) => { variants.push(s); variants.push(strip(s)); });
    variants.forEach((v) => {
      n++;
      const r = C.parse(v, plain), w = C.parse(v, woke);
      if (r.kind !== 'none') heardAsSomething.push('"' + v + '" -> ' + brief(r) + '   (said for: ' + from + ')');
      if (w.kind !== 'none') wokeAsSomething.push('"' + v + '" -> ' + brief(w) + '   (said for: ' + from + ')');
    });
  });
  check('every confirmation and answer (' + ECHO.say.size + ' different lines, ' + n + ' readings: as written, without punctuation, sentence by sentence) reads back as nothing', heardAsSomething.length === 0, heardAsSomething.slice(0, 5));
  check('... and as nothing right after "Jarvis" too (no answer or confirmation is itself a question or a command)', wokeAsSomething.length === 0, wokeAsSomething.slice(0, 5));
  const lensBack = [];
  ECHO.show.forEach((from, text) => { [C.parse(text, plain), C.parse(text, woke)].forEach((r) => { if (r.kind !== 'none') lensBack.push('"' + text + '" -> ' + brief(r)); }); });
  check('every lens line (' + ECHO.show.size + ') reads back as nothing, also right after "Jarvis"', lensBack.length === 0, lensBack.slice(0, 5));
  const noMark = [];
  ECHO.say.forEach((from, text) => { if (!/copy that\.$/.test(text) && !/\byou('re)?\b/i.test(text) && !/\bago\b|unknown|unaccounted|\bmap\b/i.test(text) && C.parse(strip(text).replace(/\b(copy that|you|ago)\b/g, ''), plain).kind !== 'none') noMark.push(text); });
  check('every line that would be a callout without them carries one of Jarvis\' own words ("copy that", "you", "ago", "unknown", "unaccounted", "map")', noMark.length === 0, noMark.slice(0, 5));
  ['you', 'your', 'ago', 'unknown', 'unaccounted', 'map'].forEach((wd) => {
    const r = C.parse('snake fifty ' + wd, plain);
    check('"' + wd + '" is one of Jarvis\' words: "snake fifty ' + wd + '" is nothing', r.kind === 'none', brief(r));
  });
  const yd = C.parse("you're down at our snake one", plain);
  check('"you\'re down at our snake one" (to a teammate, or Jarvis) is nothing: without "you" it would lose us a player', yd.kind === 'none' && C.parse('he is down at our snake one', plain).kind === 'event', brief(yd));
  check('"copy that" too: "snake fifty down copy that" is nothing, while "copy, snake fifty" (a relayed callout) still counts', C.parse('snake fifty down copy that', plain).kind === 'none' && C.parse('copy, snake fifty', plain).kind === 'event');
  check('a line with "·" in it is lens text, never a callout ("ENEMY · THEIR S50")', C.parse('ENEMY \u00b7 THEIR S50', plain).kind === 'none' && C.parse('enemy their S50', plain).kind === 'event');
})();

// ---------- report: what the VOICE agent's lines read back as ----------
// voice.js belongs to the VOICE agent, who is rewording its lines in parallel: this lists every line that reads back as
// something (a clash), it does not fail. VOICE_FILE=path reads another copy.
section('report: the VOICE agent\'s lines, read back the same way (listed, not failed)');
(function () {
  const file = process.env.VOICE_FILE || '/home/claude/swarm/voice/paintball-hud/public/voice.js';
  let V = null;
  try { V = require(file); } catch (e) { V = null; }
  if (!V || !V.LINES) { console.log('REPORT  voice.js not found at ' + file + ': nothing to read back'); check('(report) voice.js is not here, so there is nothing to read back', true); return; }
  // The slots filled the way voice.js fills them (its own count endings and sides where it has them).
  const T = V.TAILS || {}, SD = (V.SIDES && V.SIDES.SNAKE) || {};
  const fill = { enemy: 'their snake two', cover: 'dorito one', n: 'two', us: 'three', them: 'two', fifty: 'snake fifty', for: 'for twenty seconds', time: 'thirty seconds',
    sides: 'One snake side, one dorito side.', side: SD.sentence || 'Snake side.', where: SD.where || 'on the snake side', open: SD.open || 'Your snake side is open.',
    ENEMY: 'THEIR S2', COVER: 'D1', SIDE: 'SNAKE SIDE', COUNT: '2 LEFT', N: '2', US: '3', THEM: '2', MATCHUP: '3 V 2', FIFTY: 'S50', TIME: '0:30' };
  const fillIn = (t) => String(t).replace(/\{(\w+)\}/g, (m, k) => (fill[k] !== undefined ? fill[k] : m));
  fill.count = fillIn(typeof T.left === 'string' ? T.left : '{them} left.'); fill.matchup = fillIn(typeof T.matchup === 'string' ? T.matchup : 'It is {us} on {them}.');
  const lines = [];
  Object.keys(V.LINES).forEach((id) => {
    const L = V.LINES[id];
    if (typeof L === 'string') { lines.push([id, fillIn(L)]); return; }
    if (!L || typeof L !== 'object') return;
    (Array.isArray(L.say) ? L.say : [L.say]).forEach((t, i) => { if (typeof t === 'string') lines.push([id + '#' + (i + 1), fillIn(t)]); });
    if (typeof L.show === 'string') lines.push([id + ' (lens)', fillIn(L.show)]);
  });
  Object.keys(T).forEach((k) => { if (typeof T[k] === 'string') lines.push(['ending ' + k, fillIn(T[k])]); });
  Object.keys(V.SIDES || {}).forEach((k) => Object.keys(V.SIDES[k] || {}).forEach((f) => { const t = V.SIDES[k][f]; if (typeof t === 'string' && /[.!?]$/.test(t)) lines.push(['side ' + k + ' ' + f, t]); }));
  const strip = (t) => t.replace(/[^A-Za-z0-9' ]+/g, ' ').trim();
  const clashes = [];
  lines.forEach((l) => {
    const variants = l[0].indexOf('(lens)') > 0 ? [l[1]] : [l[1], strip(l[1])].concat(l[1].split(/(?<=[.!?])\s+/));
    const seen = {};
    variants.forEach((v) => [false, true].forEach((w) => {
      const r = C.parse(v, Object.assign({ F, state: null, now: NOW }, w ? { wakeAt: NOW - 1000 } : {}));
      const k = v + '|' + brief(r);
      if (r.kind !== 'none' && !seen[k]) { seen[k] = 1; clashes.push(l[0] + ': "' + v + '" -> ' + brief(r) + (w ? '  (only right after "Jarvis")' : '')); }
    }));
  });
  if (!QUIET) clashes.forEach((c) => console.log('REPORT  ' + c));
  console.log('REPORT  voice.js: ' + lines.length + ' lines read back; ' + clashes.length + ' readings come back as something' + (QUIET && clashes.length ? ' (run without --quiet to list them)' : ''));
  check('(report) every line of voice.js was read back (' + lines.length + ' lines)', lines.length > 0);
})();

// ---------- vocabulary ----------
section('vocabulary(F): at most 100 phrases, most useful first, to prime a speech recogniser');
(function () {
  const big = { name: 'eighty pieces', width: 300, length: 400, pieces: Array.from({ length: 80 }, (_, i) => ({ type: 'can', x: -140 + (i % 20) * 14, y: 10 + Math.floor(i / 20) * 40, label: 'POST ' + (i + 1) })) };
  [['template', F], ['custom', FC], ['maui', FM], ['sunol', FS], ['eighty pieces', loadField(big)]].forEach((fx) => {
    const Fx = fx[1], v = C.vocabulary(Fx);
    const names = []; Fx.SPOTS.forEach((s) => { const b = s.name.replace(/^their /, ''); if (b !== 'BASE' && names.indexOf(b) < 0) names.push(b); });
    const bunkerPhrases = v.slice(1, 1 + Math.min(names.length, 99));
    check(fx[0] + ': a list of 1 to 100 different lower-case phrases, "jarvis" first (' + v.length + ')', Array.isArray(v) && v.length >= 1 && v.length <= 100 && v[0] === 'jarvis' &&
      v.every((p) => typeof p === 'string' && p === p.toLowerCase() && p.trim() === p && p.length > 0) && new Set(v).size === v.length, v.slice(0, 5));
    const back = [];
    bunkerPhrases.forEach((p) => { const r = C.parse('one at ' + p, { F: Fx, state: null, now: NOW }); if (!(r.kind === 'event' && r.events.length === 1 && /^their /.test(r.events[0].spot))) back.push(p + ' -> ' + brief(r)); });
    check(fx[0] + ': the bunkers come next, and each phrase is read back as one bunker of this field', back.length === 0, back.slice(0, 5));
    if (names.length < 60) {
      const found = names.filter((b) => bunkerPhrases.some((p) => { const r = C.parse('one at ' + p, { F: Fx, state: null, now: NOW }); return r.kind === 'event' && r.events[0].spot === 'their ' + b; }));
      check(fx[0] + ': every bunker of the field is in it (' + found.length + ' of ' + names.length + ')', found.length === names.length, names.filter((b) => found.indexOf(b) < 0));
      const lanes = v.filter((p) => /^(snake|dorito) (one|two|three|four|five|fifty)$/.test(p)), firstOther = v.findIndex((p, i) => i > 0 && !/^(snake|dorito) /.test(p));
      check(fx[0] + ': the lanes first (snake, then dorito), then the other bunkers, then the questions and commands', lanes.length && v.indexOf(lanes[lanes.length - 1]) < firstOther && v.indexOf("who's left") > v.indexOf(bunkerPhrases[bunkerPhrases.length - 1]), v.slice(0, 12));
    } else check(fx[0] + ': a field with ' + names.length + ' names is cut to 100 phrases, all of them bunkers after "jarvis"', v.length === 100 && back.length === 0);
    check(fx[0] + ': the same field always gives the same list', JSON.stringify(C.vocabulary(Fx)) === JSON.stringify(v));
  });
  const none = C.vocabulary(null);
  check('no field at all: the wake word and the words of commands and callouts', none[0] === 'jarvis' && none.indexOf("who's left") > 0 && none.indexOf('switch sides') > 0 && none.length <= 100, none);
})();

// ---------- fixtures: the same vectors, language-neutral, for a later Swift port ----------
section('fixtures (tests/fixtures/callouts.json)');
const WAKE_WORDS = ['jarvis', 'jarvus', 'jarvas', 'jervis', 'javis', 'travis', "java's", 'javas', 'jar vis'];      // v0.7.4: not "service"
check('the accepted wake words are exactly: ' + WAKE_WORDS.join(', '), same(C.WAKE_WORDS.slice().sort(), WAKE_WORDS.slice().sort()), C.WAKE_WORDS);
const FIX_FIELDS = { template: F, custom: FC, maui: FM, sunol: FS };
const FIX_LAYOUTS = { template: F.TEMPLATE, custom: CUSTOM, maui: FIELDS_JS.maui.layout, sunol: SUNOL_MIRROR };
// What parse() hands back, in full: what a port must give word for word (say, show, heard, confidence too).
function full(r) { return Object.assign(got(r), { say: r.say, show: r.show, heard: r.heard, confidence: r.confidence }); }
function vectors() {
  const v = [], seen = {};
  const add = (field, row, extra) => {
    const key = field + '|' + row[0] + '|' + (extra ? JSON.stringify(extra.state) : '');
    if (seen[key]) { if (seen[key] !== row[1]) throw new Error('two tables disagree about "' + row[0] + '"'); return; }      // the same utterance in two tables: once
    seen[key] = row[1];
    const want = expectOf(row[1], FIX_FIELDS[field]), r = C.parse(row[0], { F: FIX_FIELDS[field], state: extra ? extra.state : null, now: NOW });
    v.push(Object.assign({ field, utterance: row[0], expect: Object.assign(want, { say: r.say, show: r.show, heard: r.heard, confidence: r.confidence }) }, extra || {}));
  };
  [POS_ENEMY, POS_SHOT, POS_OUT, POS_REST, MANGLED, SIDES, WAKE, COUNTED].forEach((t) => t.forEach((row) => add('template', row)));
  NEGATIVE.forEach((u) => add('template', [u, 'NONE']));
  WITH_STATE.forEach((row) => add('template', row, { state: row[2], note: row[3] }));
  CUSTOM_ROWS.forEach((row) => add('custom', row));
  REAL_ROWS.maui.forEach((row) => add('maui', row));
  REAL_ROWS.sunol.forEach((row) => add('sunol', row));
  // every bunker of the two real fields, as Jarvis says it ("their knuckle two") and in "I'm in <name>"
  ['maui', 'sunol'].forEach((fk) => {
    const Fx = FIX_FIELDS[fk];
    Fx.SPOTS.forEach((sp) => {
      if (sp.side !== 'us' || sp.name === 'BASE') return;
      add(fk, [Fx.speakName('their ' + sp.name), 'E their ' + sp.name]);
      add(fk, ["I'm in " + sp.name.toLowerCase(), 'ME ' + sp.name]);
    });
  });
  return v;
}
// apply(state, events, now): cases a port must reproduce exactly (ids included).
const FE = (t, name, more) => { if (name == null) return Object.assign({ t }, more || {}); const s = spot(F, name); return Object.assign({ t, spot: name, x: s.x, y: s.y }, more || {}); };
const live40 = Array.from({ length: 40 }, (_, i) => ({ id: 'e' + i, team: 'them', x: -50 + i * 2.5, y: -30, spot: '', seenAt: NOW - 1000 }));
const APPLY_CASES = [
  ['a new enemy on an empty game: one mark, source "call", id "c..."', null, [FE('enemy', 'their S50')]],
  ['the same bunker called again: the same mark (id kept), seen again', ST([P('c1', 'them', 'their S50', 5000, { src: 'call' })]), [FE('enemy', 'their S50')]],
  ['a spotter mark at that bunker: refreshed, its source becomes "call"', ST([P('e1', 'them', 'their D1', 4000, { src: 'spot' })]), [FE('enemy', 'their D1')]],
  ['pinned: pinnedAt is now', ST([]), [FE('enemy', 'their S50', { pinned: true })]],
  ['shooting at me: the mark, and the shot on it', ST([]), [FE('shot', 'their D2')]],
  ['out at a marked bunker: an X there, their count down one', ST([P('e1', 'them', 'their D1', 4000)]), [FE('out', 'their D1', { team: 'them' })]],
  ['out with no bunker: only the count', ST([]), [{ t: 'out', team: 'them', spot: null }]],
  ['the same elimination reported again within 20 s: counted once', ST([P('e1', 'them', 'their D1', 12000, { out: true, outAt: NOW - 10000 })], { alive: { us: 5, them: 4 } }), [FE('out', 'their D1', { team: 'them' })]],
  ['a head count for both teams', ST([]), [{ t: 'count', us: 3, them: 2 }]],
  ['a count never goes below 0', ST([], { alive: { us: 0, them: 0 } }), [{ t: 'out', team: 'us', spot: null }, { t: 'out', team: 'them', spot: null }]],
  ['moved, with where from: the same mark moves (id kept), its pin is dropped', ST([P('e1', 'them', 'their D1', 4000, { pinnedAt: NOW - 4000 })]), [FE('move', 'their D2', { from: 'their D1' })]],
  ['moved onto a bunker already marked: one mark', ST([P('e1', 'them', 'their D1', 4000), P('e2', 'them', 'their D2', 3000)]), [FE('move', 'their D2', { from: 'their D1' })]],
  ['a teammate', ST([]), [FE('mate', 'S1')]],
  ['where I am', ST([]), [FE('me', 'D2')]],
  ['a side-level guess, then the exact bunker on that lane: one mark, now exact', ST([P('c1', 'them', 'their S2', 3000, { src: 'call', approx: true })]), [FE('enemy', 'their S1')]],
  ['a side-level guess where someone is marked on that lane: he is refreshed where he is, as a guess', ST([P('e1', 'them', 'their S50', 6000)]), [FE('enemy', 'their S2', { approx: true })]],
  ['I am out: our count down one, no mark', ST([]), [{ t: 'out', team: 'us', spot: null, me: true }]],
  ['several at once: shot, count, me, out', ST([]), [FE('shot', 'their D1'), { t: 'count', us: 4, them: 3 }, FE('me', 'D2'), { t: 'out', team: 'them', spot: null }]],
  ['junk events are skipped, the state is still a fresh copy', ST([P('e1', 'them', 'their D1', 4000)]), [null, 5, { t: 'fly' }, { t: 'enemy' }, { t: 'out', team: 'everyone' }]],
  ['40 live marks: a new one waits (a live mark is never pushed out)', ST(clone(live40)), [FE('enemy', 'their S50')]],
  ['40 marks, one an old X: the X makes room', ST(clone(live40).map((q, i) => (i === 7 ? Object.assign(q, { out: true, outAt: NOW - 15000, seenAt: NOW - 20000 }) : q))), [FE('enemy', 'their S50')]],
  // several at one bunker ("two on D2"): the same event twice in one callout is two players, never one mark
  ['"two on D2" on an empty game: two marks there, ids c... and c...-1', ST([]), [FE('enemy', 'their D2'), FE('enemy', 'their D2')]],
  ['"two on D2" with one marked there: he is refreshed (id kept), one new mark', ST([P('e1', 'them', 'their D2', 3000, { src: 'spot' })]), [FE('enemy', 'their D2'), FE('enemy', 'their D2')]],
  ['"one on D2" with two marked there: only the newest is refreshed, the other ages', ST([P('e1', 'them', 'their D2', 5000, { src: 'spot' }), P('e2', 'them', 'their D2', 3000, { src: 'spot' })]), [FE('enemy', 'their D2')]],
  ['"two on D2" with three marked there: the two newest are refreshed, the oldest ages', ST([P('e1', 'them', 'their D2', 5000), P('e2', 'them', 'their D2', 3000), P('e3', 'them', 'their D2', 4000)]), [FE('enemy', 'their D2'), FE('enemy', 'their D2')]],
  ['"three at home" with a side guess elsewhere: three marks at home, the guess untouched', ST([P('g1', 'them', 'their S2', 2000, { src: 'call', approx: true })]), [FE('enemy', 'their HOME'), FE('enemy', 'their HOME'), FE('enemy', 'their HOME')]],
  ['"two in the snake" with one marked at snake fifty: he is refreshed, the second is a guess beside him', ST([P('e1', 'them', 'their S50', 3000, { src: 'spot' })]), [FE('enemy', 'their S50'), FE('enemy', 'their S2', { approx: true })]],
  ['"two in the snake" with nobody there: two guesses', ST([]), [FE('enemy', 'their S2', { approx: true }), FE('enemy', 'their S2', { approx: true })]],
  ['"D2 is shooting at me, enemy D2": two kinds of report, one player', ST([P('e1', 'them', 'their D2', 3000)]), [FE('shot', 'their D2'), FE('enemy', 'their D2')]],
  ['"two of us in snake fifty": two teammate marks', ST([]), [FE('mate', 'S50'), FE('mate', 'S50')]],
  ['eight events in one callout: all eight applied', ST([]), [FE('enemy', 'their D2'), FE('enemy', 'their D2'), FE('enemy', 'their D2'), FE('enemy', 'their D3'), FE('enemy', 'their D3'), FE('enemy', 'their D3'), FE('enemy', 'their HOME'), FE('enemy', 'their HOME')]]
].map((c) => ({ name: c[0], state: c[1], events: c[2], now: NOW, expect: C.apply(c[1], c[2], NOW) }));
// track(prev, state, now)
const tr1 = C.track(null, ST([P('e1', 'them', 'their S50', 4000), P('t1', 'us', 'S1', 1000), P('e2', 'them', 'their D1', 9000, { src: 'call' })]), NOW);
const TRACK_CASES = [
  ['from nothing: the enemies only, with when and how they were last reported', null, ST([P('e1', 'them', 'their S50', 4000), P('t1', 'us', 'S1', 1000), P('e2', 'them', 'their D1', 9000, { src: 'call' })]), NOW],
  ['no state (link down): what was known is kept, and ages', tr1, null, NOW + 5000],
  ['a mark taken off the map is forgotten at once', tr1, ST([P('e1', 'them', 'their S50', 4000)]), NOW + 1000],
  ['older than 2 minutes: forgotten', null, ST([P('e1', 'them', 'their S50', 125000)]), NOW],
  ['pinned: held for 10 s after the pin', null, ST([P('e1', 'them', 'their S50', 2000, { pinnedAt: NOW - 2000 })]), NOW],
  ['two marks at one bunker: two enemies there ("two on D2"), each with its own age', null, ST([P('e1', 'them', 'their S50', 8000), P('e2', 'them', 'their S50', 2000)]), NOW],
  ['an eliminated enemy is kept, as out', null, ST([P('e1', 'them', 'their S50', 3000, { out: true, outAt: NOW - 1000 })]), NOW]
].map((c) => ({ name: c[0], prev: c[1], state: c[2], now: c[3], expect: C.track(c[1], c[2], c[3]) }));
// answer(question, {F, state, now, threat?, last?}): no track given, so answer() builds it from the state
const ME_D2 = { x: 46, y: 35.5, spot: 'D2' }, A = (id, name, age, more) => Object.assign(P(id, 'them', name, age), { src: 'spot' }, more || {});
const ANSWER_CASES = [
  ['who: the count, then each known enemy and how old', 'template', 'who', ST([A('e1', 'their S50', 4000), A('e2', 'their D1', 12000, { src: 'call' })], { alive: { us: 4, them: 3 }, me: ME_D2 })],
  ['who: seen in the last 3 s', 'template', 'who', ST([A('e1', 'their S50', 500)], { alive: { us: 4, them: 1 }, me: ME_D2 })],
  ['who: nothing known', 'template', 'who', ST([], { alive: { us: 4, them: 3 }, me: ME_D2 })],
  ['who: none left', 'template', 'who', ST([], { alive: { us: 4, them: 0 }, me: ME_D2 })],
  ['who: no count kept', 'template', 'who', ST([A('e1', 'their S50', 4000)], { alive: undefined, me: ME_D2 })],
  ['who: a side-level guess is said as the side', 'template', 'who', ST([A('e1', 'their S2', 5000, { src: 'call', approx: true })], { alive: { us: 5, them: 2 }, me: ME_D2 })],
  ['who: an enemy in our half', 'template', 'who', ST([A('e1', 'S50', 4000)], { alive: { us: 5, them: 1 }, me: ME_D2 })],
  ['who on Sunol: real names', 'sunol', 'who', ST([], { alive: { us: 4, them: 2 } })],
  ['who: five left, all five known, two of them at one bunker (said once)', 'template', 'who', ST([A('e1', 'their S50', 4000), A('e2', 'their D2', 2000, { src: 'call' }), A('e3', 'their D2', 2000, { src: 'call' }), A('e4', 'their HOME', 8000), A('e5', 'their CAKE', 9000)], { alive: { us: 5, them: 5 }, me: ME_D2 })],
  ['who: five left, six marks: the five freshest', 'template', 'who', ST([A('e1', 'their S50', 4000), A('e2', 'their D1', 6000), A('e3', 'their HOME', 8000), A('e4', 'their CAKE', 9000), A('e5', 'their D2', 3000), A('e6', 'their S2', 7000)], { alive: { us: 5, them: 5 }, me: ME_D2 })],
  ['who: two side guesses ("two in the snake")', 'template', 'who', ST([A('e1', 'their S2', 4000, { src: 'call', approx: true }), A('e2', 'their S2', 4000, { src: 'call', approx: true })], { alive: { us: 5, them: 5 }, me: ME_D2 })],
  ['count: five on five', 'template', 'count', ST([], { alive: { us: 5, them: 5 } })],
  ['count: both known, up one', 'template', 'count', ST([], { alive: { us: 3, them: 2 } })],
  ['count: both known, down one', 'template', 'count', ST([], { alive: { us: 2, them: 3 } })],
  ['count: only theirs', 'template', 'count', ST([], { alive: { them: 3 } })],
  ['count: only ours, and only him left', 'template', 'count', ST([], { alive: { us: 1 } })],
  ['count: none kept', 'template', 'count', ST([], { alive: undefined })],
  ['time: a minute and forty left', 'template', 'time', ST([], { point: { startedAt: NOW - 80000, lengthSec: 180 } })],
  ['time: up', 'template', 'time', ST([], { point: { startedAt: NOW - 181000, lengthSec: 180 } })],
  ['time: no clock', 'template', 'time', ST([])],
  ['repeat: the last line', 'template', 'repeat', null, { last: { text: 'Their snake fifty, shooting at you.', show: 'INCOMING \u00b7 THEIR S50' } }],
  ['repeat: nothing said yet', 'template', 'repeat', null],
  ['open: without knowing where he is', 'template', 'open', ST([A('e1', 'their S50', 1000)], { me: null })],
  ['open: a fresh lane on him, and the cover', 'template', 'open', ST([A('e1', 'their S50', 1000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } }],
  ['open: a lane drawn from old information is a maybe', 'template', 'open', ST([A('e1', 'their S50', 4000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { threat: { lanes: [{ spot: 'their S50', fresh: false, ageSec: 4 }], alarm: null, cover: 'D1' } }],
  ['open: no lane from what is known', 'template', 'open', ST([A('e1', 'their D1', 1000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { threat: { lanes: [], alarm: null, cover: null } }],
  ['go: a lane on him: get to the cover', 'template', 'go', ST([A('e1', 'their S50', 1000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } }],
  ['go: nobody seen', 'template', 'go', ST([], { alive: { us: 5, them: 3 }, me: ME_D2 })],
  ['go: one bunker forward that no known enemy can see', 'template', 'go', ST([A('e1', 'their D1', 1000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { threat: { lanes: [], alarm: null, cover: null } }],
  ['go: down on numbers: hold', 'template', 'go', ST([A('e1', 'their D1', 1000)], { alive: { us: 2, them: 4 }, me: ME_D2 }), { threat: { lanes: [], alarm: null, cover: null } }],
  // a map never measured on site (mapped: false): lanes and cover are what the map says
  ['unmeasured map, open: a lane on him', 'template', 'open', ST([A('e1', 'their S50', 1000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { mapped: false, threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } }],
  ['unmeasured map, open: an old lane', 'template', 'open', ST([A('e1', 'their S50', 4000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { mapped: false, threat: { lanes: [{ spot: 'their S50', fresh: false, ageSec: 4 }], alarm: null, cover: 'D1' } }],
  ['unmeasured map, open: no lane', 'template', 'open', ST([A('e1', 'their D1', 1000)], { alive: { us: 5, them: 1 }, me: ME_D2 }), { mapped: false, threat: { lanes: [], alarm: null, cover: null } }],
  ['unmeasured map, go: a lane on him', 'template', 'go', ST([A('e1', 'their S50', 1000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { mapped: false, threat: { lanes: [{ spot: 'their S50', fresh: true, ageSec: 1 }], alarm: 'their S50', cover: 'D1' } }],
  ['unmeasured map, go: a bunker forward', 'template', 'go', ST([A('e1', 'their D1', 1000)], { alive: { us: 5, them: 1 }, me: ME_D2 }), { mapped: false, threat: { lanes: [], alarm: null, cover: null } }],
  ['unmeasured map, go: from old information', 'template', 'go', ST([A('e1', 'their D1', 5000)], { alive: { us: 5, them: 3 }, me: ME_D2 }), { mapped: false, threat: { lanes: [], alarm: null, cover: null } }],
  ['unmeasured map, go on Sunol: a bunker forward', 'sunol', 'go', ST([], { alive: { us: 5, them: 2 }, me: { x: -50.4, y: 39.6, spot: 'S5' }, players: [{ id: 'e1', team: 'them', x: 34, y: -38.5, spot: 'their D3', seenAt: NOW - 1000, src: 'spot' }] }), { mapped: false, threat: { lanes: [], alarm: null, cover: null } }],
  ['measured map (mapped: true): open and go as always', 'template', 'go', ST([A('e1', 'their D1', 1000)], { alive: { us: 5, them: 1 }, me: ME_D2 }), { mapped: true, threat: { lanes: [], alarm: null, cover: null } }]
].map((c) => ({ name: c[0], field: c[1], question: c[2], state: c[3], now: NOW, ctx: c[4] || {}, expect: C.answer(c[2], Object.assign({ F: FIX_FIELDS[c[1]], state: c[3], now: NOW }, c[4] || {})) }));
// undo(state, before, after)
const ub = ST([P('e1', 'them', 'their D1', 4000, { src: 'spot' })]), ua = C.apply(ub, [FE('enemy', 'their D1'), FE('enemy', 'their S50'), { t: 'out', team: 'them', spot: null }, FE('me', 'D2')], NOW);
const uSince = clone(ua); uSince.players.push(P('e9', 'them', 'their TREE', 0, { src: 'spot' })); uSince.alive.us = 3;
const uTouched = clone(ua); uTouched.players[0].seenAt = NOW + 500; uTouched.players[0].src = 'spot';
const ub2 = ST([P('e1', 'them', 'their D2', 3000, { src: 'spot' })]), ua2 = C.apply(ub2, [FE('enemy', 'their D2'), FE('enemy', 'their D2'), FE('enemy', 'their D2')], NOW);
const UNDO_CASES = [
  ['taken back right away: the new mark, the refreshed mark, the count, me', ua, ub, ua],
  ['"three on D2" with one there, taken back: the two new marks go, the refreshed one is as it was', ua2, ub2, ua2],
  ['the spotter tapped since: his mark and his count stay, the callout goes', uSince, ub, ua],
  ['a mark seen again since the callout is left as it is now', uTouched, ub, ua]
].map((c) => ({ name: c[0], state: c[1], before: c[2], after: c[3], expect: C.undo(c[1], c[2], c[3]) }));
// settle(state): what the server does with every state the spotter page sends
const SG = (id, name, age, more) => P(id, 'them', name, age, Object.assign({ src: 'call', approx: true }, more || {}));
const SETTLE_CASES = [
  ['a guess, then a newer exact mark on that lane: the guess goes', ST([SG('g1', 'their S2', 5000), P('e1', 'them', 'their S50', 1000, { src: 'spot' })])],
  ['a guess and an older exact mark: both stay', ST([SG('g1', 'their S2', 5000), P('e1', 'them', 'their S50', 9000, { src: 'spot' })])],
  ['two guesses ("two in the snake"), one newer exact mark: one guess goes (the oldest), one stays', ST([SG('g1', 'their S2', 6000), SG('g2', 'their S2', 5000), P('e1', 'them', 'their S50', 1000, { src: 'spot' })])],
  ['two guesses, two newer exact marks: both go', ST([SG('g1', 'their S2', 6000), SG('g2', 'their S2', 5000), P('e1', 'them', 'their S50', 1000, { src: 'spot' }), P('e2', 'them', 'their S1', 1000, { src: 'spot' })])],
  ['a guess made beside a marked player: his newer mark does not take it; another newer exact mark does', ST([SG('g1', 'their S2', 5000, { beside: ['e1'] }), P('e1', 'them', 'their S50', 1000, { src: 'spot' })])],
  ['... and a new exact mark on that lane takes it', ST([SG('g1', 'their S2', 5000, { beside: ['e1'] }), P('e1', 'them', 'their S50', 1000, { src: 'spot' }), P('e2', 'them', 'their S1', 500, { src: 'spot' })])],
  ['a guess and an exact mark made in the same moment (one callout): both stay', ST([SG('g1', 'their S2', 0), P('e1', 'them', 'their S50', 0, { src: 'call' })])]
].map((c) => ({ name: c[0], state: c[1], expect: C.settle(c[1]) }));
const spotsOf = (Fx) => Fx.SPOTS.map((s) => ({ name: s.name, x: s.x, y: s.y, side: s.side }));
const doc = {
  about: ['Speedball HUD v0.4: what public/callouts.js must do, as data. Generated by tests/test_callouts.js --write-fixtures; do not edit by hand.',
    'vectors: CALLOUTS.parse(utterance, {F: fields[field], state: state or null, now}) must give expect: kind, events | question | command, and the words: say, show, heard, confidence.',
    'fields: each field\'s layout and its spots (name, x, y, side), so a port needs no field model to check positions. maui = public/fields.js; sunol = the drone-photo layout, mirror only.',
    'vocabulary: CALLOUTS.vocabulary(F) for each field. apply / track / answer / undo / settle: inputs and the exact result (answer() gets no track: it builds one from the state).',
    'Two players at one bunker are two marks: the same event twice in one callout ("two on D2") is two players. A guess may carry beside: [ids], the marks it was made next to, which settle() never lets take it.',
    'Field feet: x < 0 is the snake side, y < 0 is their half. "their X" is the mirror of our bunker X. approx: true marks a side-level guess. "now" is the clock for everything, in milliseconds.',
    'Events: enemy {spot,x,y,pinned?,approx?} | shot {spot,x,y,approx?} | out {team,spot|null,x?,y?,me?} | move {spot,x,y,from?,approx?} | mate {spot,x,y,approx?} | me {spot,x,y,approx?} | count {us?,them?}.'],
  now: NOW,
  wake_words: WAKE_WORDS,
  fields: Object.keys(FIX_FIELDS).reduce((o, k) => { o[k] = { layout: FIX_LAYOUTS[k], spots: spotsOf(FIX_FIELDS[k]) }; return o; }, {}),
  vectors: vectors(),
  vocabulary: Object.keys(FIX_FIELDS).reduce((o, k) => { o[k] = C.vocabulary(FIX_FIELDS[k]); return o; }, {}),
  apply: APPLY_CASES,
  track: TRACK_CASES,
  answer: ANSWER_CASES,
  undo: UNDO_CASES,
  settle: SETTLE_CASES
};
if (WRITE) {
  fs.mkdirSync(path.dirname(FIXTURES), { recursive: true });
  fs.writeFileSync(FIXTURES, JSON.stringify(doc, null, 1).replace(/\n {3,}/g, ' ').replace(/\n {2}([}\]])/g, ' $1') + '\n');
  console.log('wrote ' + FIXTURES + ' (' + doc.vectors.length + ' vectors, ' + doc.apply.length + ' apply, ' + doc.track.length + ' track, ' + doc.answer.length + ' answer, ' + doc.undo.length + ' undo, ' + doc.settle.length + ' settle cases)');
}
(function () {
  let file = null;
  try { file = JSON.parse(fs.readFileSync(FIXTURES, 'utf8')); } catch (e) { file = null; }
  check('the fixture file is there and is JSON', !!file);
  if (!file) return;
  const tmpl = file.vectors.filter((v) => v.field === 'template');
  check('at least 200 vectors on the template field, positive and negative (' + tmpl.length + ': ' + tmpl.filter((v) => v.expect.kind !== 'none').length + ' positive, ' + tmpl.filter((v) => v.expect.kind === 'none').length + ' negative)',
    tmpl.length >= 200 && tmpl.some((v) => v.expect.kind === 'none') && tmpl.some((v) => v.expect.kind === 'event'));
  check('the real fields are in it: Maui and Sunol vectors (' + file.vectors.filter((v) => v.field === 'maui').length + ', ' + file.vectors.filter((v) => v.field === 'sunol').length + ')',
    file.vectors.filter((v) => v.field === 'maui').length >= 60 && file.vectors.filter((v) => v.field === 'sunol').length >= 60);
  check('the file is exactly what the tables above generate (run with --write-fixtures after changing a table)', same(file, JSON.parse(JSON.stringify(doc))));
  // Each section read back from plain JSON (no undefined, no shared objects) gives what the file says.
  const wrong = file.vectors.filter((v) => {
    let r; try { r = C.parse(v.utterance, { F: FIX_FIELDS[v.field], state: v.state || null, now: file.now }); } catch (e) { return true; }
    return !same(JSON.parse(JSON.stringify(full(r))), v.expect);
  });
  check('every vector, read back and parsed, gives what the file says, word for word (' + file.vectors.length + ' vectors)', wrong.length === 0, wrong.slice(0, 3).map((v) => v.utterance));
  check('every vector has field, utterance and expect with kind, say, show, heard, confidence', file.vectors.every((v) => typeof v.field === 'string' && typeof v.utterance === 'string' && v.expect &&
    typeof v.expect.kind === 'string' && typeof v.expect.say === 'string' && typeof v.expect.show === 'string' && typeof v.expect.heard === 'string' && typeof v.expect.confidence === 'number'));
  check('the spots of each field are in the file', Object.keys(FIX_FIELDS).every((k) => file.fields && file.fields[k] && file.fields[k].spots.length === FIX_FIELDS[k].SPOTS.length));
  const sec = (name, list, run1) => {
    const bad = list.filter((c) => { try { return !same(JSON.parse(JSON.stringify(run1(c))), c.expect); } catch (e) { return true; } });
    check(name + ': every case in the file gives what the file says (' + list.length + ' cases)', list.length > 0 && bad.length === 0, bad.map((c) => c.name).slice(0, 3));
  };
  sec('vocabulary', Object.keys(file.vocabulary || {}).map((k) => ({ name: k, expect: file.vocabulary[k] })), (c) => C.vocabulary(FIX_FIELDS[c.name]));
  sec('apply', file.apply || [], (c) => C.apply(c.state, c.events, c.now));
  sec('track', file.track || [], (c) => C.track(c.prev, c.state, c.now));
  sec('answer', file.answer || [], (c) => C.answer(c.question, Object.assign({ F: FIX_FIELDS[c.field], state: c.state, now: c.now }, c.ctx)));
  sec('undo', file.undo || [], (c) => C.undo(c.state, c.before, c.after));
  sec('settle', file.settle || [], (c) => C.settle(c.state));
  check('apply never changed its input: each case\'s state in the file is what went in', (file.apply || []).length > 0 && file.apply.every((c) => c.state === null || same(c.state, JSON.parse(JSON.stringify(APPLY_CASES.filter((a) => a.name === c.name)[0].state)))));
})();

// ---------- the lens: at most 3 words a line (the user's design rule) ----------
// The count: a place (THEIR S50, THEIR KNUCKLE 2, OUR SNAKE SIDE, OPEN FIELD) is one word, a count like 3 V 2 is one word,
// "·" and a trailing "+N" badge are not words. Every lens line this module can write is walked: every confirmation
// (every table, every bunker of four fields, every command), every answer (four fields, a spread of games, measured and
// unmeasured maps), and every line in the fixture file.
section('the lens: every line this module writes is at most 3 words');
(function () {
  const places = new Set(['OPEN FIELD']);
  [F, FC, FM, FS, loadFieldFrom(MERGED_FIELD_JS, SUNOL_DRONE), loadFieldFrom(MERGED_FIELD_JS, FIELDS_JS.sunol.layout)].forEach((Fx) => Fx.SPOTS.forEach((s) => {
    const b = s.name.replace(/^their /, '').toUpperCase();
    [b, 'THEIR ' + b, 'OUR ' + b].forEach((p) => places.add(p));
  }));
  ['SNAKE SIDE', 'DORITO SIDE'].forEach((sd) => ['THEIR ', 'OUR '].forEach((w) => places.add(w + sd)));
  const byLength = Array.from(places).sort((a, b) => b.length - a.length);
  const lensWords = (line) => {
    let t = ' ' + String(line).replace(/\u00b7/g, ' ').replace(/\s\+\d+\s*$/, ' ') + ' ';
    t = t.replace(/ \d+ V \d+ /g, ' #COUNT# ');
    byLength.forEach((p) => { t = t.split(' ' + p + ' ').join(' #PLACE# '); });
    return t.split(/\s+/).filter(Boolean).length;
  };
  check('the count itself: "3 LEFT \u00b7 THEIR S50 +1" is 3, "COUNT \u00b7 3 V 2" is 2, "ENEMY \u00b7 THEIR KNUCKLE 2 +2" is 2, "NEW POINT \u00b7 MAP CLEARED" is 4, "3 LEFT \u00b7 THEIR S50 4S +1" is 4',
    lensWords('3 LEFT \u00b7 THEIR S50 +1') === 3 && lensWords('COUNT \u00b7 3 V 2') === 2 && lensWords('ENEMY \u00b7 THEIR KNUCKLE 2 +2') === 2 &&
    lensWords('NEW POINT \u00b7 MAP CLEARED') === 4 && lensWords('3 LEFT \u00b7 THEIR S50 4S +1') === 4);
  const lines = new Map(ECHO.show);
  let file = null; try { file = JSON.parse(fs.readFileSync(FIXTURES, 'utf8')); } catch (e) { file = null; }
  if (file) {
    (file.vectors || []).forEach((v) => { if (v.expect && v.expect.show) lines.set(v.expect.show, lines.get(v.expect.show) || 'fixture: ' + v.utterance); });
    (file.answer || []).forEach((a) => { if (a.expect && a.expect.show) lines.set(a.expect.show, lines.get(a.expect.show) || 'fixture: ' + a.name); });
  }
  // a name as long as the server lets through (24 characters): the "who" line must still fit, in 3 words
  const long = { id: 'e1', team: 'them', x: 0, y: -30, spot: 'their ' + 'W'.repeat(18), seenAt: NOW - 2000 };
  const al = C.answer('who', { F, state: ST([long], { alive: { us: 5, them: 3 } }), now: NOW });
  lines.set(al.show, 'who, with a 24-character bunker name');
  const over = [];
  lines.forEach((from, line) => { if (lensWords(line) > 3 || line.length > 28) over.push('"' + line + '" (' + lensWords(line) + ' words)  <- ' + from); });
  check('every lens line (' + lines.size + ' different ones, fixtures included) is at most 3 words and 28 characters', file && lines.size > 150 && over.length === 0, over.slice(0, 8));
  check('... and the one for a 24-character name stays a count ("3 LEFT \u00b7 +1"), never a cut name', al.show === '3 LEFT \u00b7 +1', al.show);
})();

console.log('\nTOTAL ' + pass + ' / ' + (pass + fail) + (fail ? '   (' + fail + ' FAILED)' : ''));
process.exit(fail ? 1 : 0);
