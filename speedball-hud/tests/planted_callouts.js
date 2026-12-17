/* Do the callout checks actually catch broken code?  Plant one bug at a time and see whether the suite fails.

   node tests/planted_callouts.js                 every planted bug (about 20 minutes: the spotter ones drive a real browser)
   node tests/planted_callouts.js callouts        only the bugs in public/callouts.js      (tests/test_callouts.js must fail)
   node tests/planted_callouts.js server          only the bugs in server.js               (tests/test_callouts_server.js must fail)
   node tests/planted_callouts.js spotter         only the bugs in public/spotter.html     (tests/test_callouts_server.py must fail)
   node tests/planted_callouts.js server 21 31    bugs 21 to 31 of that group
   HUD_TEST_PORT as for the suites.

   Each bug is planted in a COPY in a new temp folder: callouts.js on its own; server.js with a copy of public/ beside it;
   or the real server.js with a copy of public/ in which spotter.html is the planted one. Nothing in this folder is written.
   A bug is a list of [text that must be in the file exactly once, what it becomes]. Exit code 1 if any bug gets through.
   A bug only counts as caught when a check FAILS; the suite stopping on its own does not count. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { spawnSync } = require('child_process');
const HERE = __dirname, ROOT = path.dirname(HERE);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'planted-callouts-'));
const SITE = path.join(TMP, 'site'), SITE_PUB = path.join(SITE, 'public');

const BUGS = {
  callouts: { file: path.join(ROOT, 'public', 'callouts.js'), mutant: path.join(TMP, 'callouts_mutant.js'),
    run: (m) => ['node', [path.join(HERE, 'test_callouts.js'), '--quiet'], { CALLOUTS_FILE: m }], list: [
      ['the wake-word gate is dropped: questions and commands answer without "Jarvis"',
        "    if (woke || (fin(ctx.wakeAt) && now - ctx.wakeAt >= 0 && now - ctx.wakeAt <= WAKE_HOLD_MS)) {", "    if (true) {"],
      ['a bare bunker name about an enemy lands on OUR side',
        "      r = resolve(g, list[i], 'them', 'enemy');", "      r = resolve(g, list[i], 'us', 'enemy');"],
      ['one everyday word alone ("home", "middle") is taken as a callout',
        "sp.q !== 'us' && (sp.n >= 2 || sp.q === 'them'", "sp.q !== 'us' && (sp.n >= 1 || sp.q === 'them'"],
      ['a number is taken as a bunker: any fifty will do when the field has two ("one fifty")',
        "    if (fifties.length === 1) {", "    if (fifties.length >= 1) {"],
      ['apply() writes into the state it was given',
        ".filter(function (q) { return q && typeof q === 'object'; }).map(copy) : [];", ".filter(function (q) { return q && typeof q === 'object'; }) : [];"],
      ['a head count can go below zero',
        "st.alive[team] = Math.max(0, st.alive[team] - 1);", "st.alive[team] = st.alive[team] - 1;"],
      ['at the 40-player limit a live mark is pushed out to make room',
        "    if (st.players.length >= MAX_PLAYERS) {", "    if (false) {"],
      ['a refreshed mark keeps its old source (src does not become "call")',
        "    if (!(q.seenAt > now)) { q.seenAt = now; q.src = 'call'; }            // the newest report names the source", "    if (!(q.seenAt > now)) { q.seenAt = now; }"],
      ['a callout about a bunker that is already marked makes a second mark (the id is not kept)',
        "    var at = marksAt(st, team, ev).filter(free), lane, q;", "    var at = [], lane, q;"],
      ['a question to a teammate ("snake fifty?") is taken as a callout',
        "    if (nz.asked) return res('none');", "    if (false) return res('none');"],
      ['"I\'m in ..." lands on THEIR side',
        "r = resolve(g, sp, 'us', 'me');", "r = resolve(g, sp, 'them', 'me');"],
      ['the lens line may be longer than 28 characters',
        "MAX_SHOW = 28,", "MAX_SHOW = 40,"],
      ['an elimination lowers the OTHER team\'s count',
        "        team = ev.team;", "        team = ev.team === 'us' ? 'them' : ev.team === 'them' ? 'us' : ev.team;"],
      ['"dorito to" / "snake too" are no longer heard as "two"',
        "2: ['2', 'to', 'too', 'tu']", "2: ['2']"],
      ['doubt and the past are let through ("he was down at our snake one")',
        "    for (i = 0; i < words.length; i++) if (DOUBT[words[i]]) return null;\n", ""],
      ['of several callouts in one breath only the first is kept',
        "      evs = evs.concat(r.events); conf = Math.min(conf, r.conf);", "      if (!evs.length) evs = evs.concat(r.events); conf = Math.min(conf, r.conf);"],
      ['of several bunkers in one callout only the first is kept ("pinned from A and B")',
        "    for (i = 0; i < list.length; i++) {\n      if (need && !need(list[i], g)) return null;", "    for (i = 0; i < 1; i++) {\n      if (need && !need(list[i], g)) return null;"],
      ['Jarvis forgets an enemy after 10 s, like the lens (nothing is "kept longer")',
        "var TRACK_MS = 120000;", "var TRACK_MS = 10000;"],
      ['Jarvis keeps remembering a mark that was taken off the map',
        "    out.point = state.point && fin(state.point.startedAt) && state.point.startedAt > 0 ? state.point.startedAt : 0;\n",
        "    out.point = state.point && fin(state.point.startedAt) && state.point.startedAt > 0 ? state.point.startedAt : 0;\n    for (k in old) out.enemies[k] = copy(old[k]);\n"],
      ['with nobody in sight, "where do I go" still sends him to a bunker',
        "    if (!recent.length) return out('No eyes on anyone. Hold your lane and call what you see.', 'HOLD \\u00b7 NO EYES');\n", ""],
      ['old information is said as if it were fresh (no age)',
        "function whenSay(e) { return e.heard ? (e.sec < 2 ? 'called a moment ago' : 'called ' + ago(e.sec)) : (e.age < 3000 ? 'seen a moment ago' : ago(e.sec)); }",
        "function whenSay(e) { return e.heard ? 'called a moment ago' : 'seen a moment ago'; }"],
      ['a side-level guess is spoken as an exact bunker',
        "    if (e.approx && e.t !== 'me' && laneOf(e.spot)) return sideWords(e.spot);\n", ""],
      ['a side-level guess is not marked as a guess',
        "    return s ? { name: s.name, x: s.x, y: s.y, approx: true } : null;", "    return s ? { name: s.name, x: s.x, y: s.y } : null;"],
      ['a head count no team has ("fifty left") is taken',
        "return n >= 0 && n <= 15 ? n : null; }", "return n >= 0 && n <= 99 ? n : null; }"],
      ['"pinned" is lost: the mark is a plain enemy',
        "extra && extra.pinned ? { pinned: true } : null", "null"],
      ['"pinned from ..." marks the enemy but not the shot',
        "mk(extra && extra.shot ? 'shot' : 'enemy', r,", "mk('enemy', r,"],
      ['undo leaves the scratched mark on the map',
        "return !(A[q.id] && !B[q.id]); })", "return true; })"],
      ['"snake fifty, go go go" (an order to a teammate) is taken as an enemy',
        "      if (r) return r.bare && pushy ? null : r;", "      if (r) return r;"],
      ['the same elimination called twice counts twice',
        "Math.abs(now - q.outAt) <= DUP_OUT_MS) return;", "false) return;"],
      ['"<anything> down at ..." loses us a player even without "our"',
        "    if (sp.q !== 'us') return null;                                     // only with \"our\": \"<anything> down at our snake one\"\n", ""],
      ['a stranger\'s name puts a teammate on an everyday word ("mike is at home")',
        "    if (!isMate && (!okName(g, name) || !strong(sp))) return null;", "    if (!isMate && !okName(g, name)) return null;"],
      ['"near" is read as "our": "one near the cake" puts an enemy on OUR cake',
        "Q_US = bag('our my friendly');", "Q_US = bag('our my friendly near');"],
      ['a full stop at the end changes what a callout means ("Pinned from snake 50, and their D1.")',
        "    while (t[t.length - 1] === ',') t.pop();\n", ""],
      ['an everyday word is a bunker in any sentence ("cake is gone", "one cake")',
        "function strong(sp) { return sp.n >= 2 || !!sp.q || sp.person || sp.t.charAt(0) === '#'; }", "function strong(sp) { return true; }"],
      ['an elimination leaves the "someone on that lane" guess behind as a ghost',
        "          i = laneMark(st, team, ev.spot, true);\n          if (i >= 0) { q = st.players[i]; q.x = ev.x; q.y = ev.y; q.spot = ev.spot; delete q.approx; }\n", ""],
      // v0.4 additions
      ['"Jarvis, switch sides" is nothing (the flip command is gone)',
        "    ['command', 'flip', '(switch|swap|flip|change|trade|switching|swapping|flipping|changing) (sides|side|ends|end)'],\n", ""],
      ['Jarvis\' own words do not stop a callout ("you\'re down at our snake one" loses us a player)',
        "    if (jarvisSaid(words)) return res('none');                            // the microphones heard Jarvis, not him\n", ""],
      ['lens text is read as a callout ("ENEMY \u00b7 THEIR S50" heard back marks an enemy)',
        "    if (lens) return { raw: [], asked: asked, lens: true };\n", ""],
      ['a confirmation loses its "copy that": "Their snake fifty down." heard back counts one more out',
        "    text = cap(text) + (/\\byou('re)?\\b/.test(text) ? '.' : ', copy that.');", "    text = cap(text) + '.';"],
      ['"who\'s left" answers "Three left." again (heard back, a count callout)',
        "parts = [them == null ? 'Count unknown.' : them === 0 ? 'None left.' : 'They have ' + num(them) + '.'];", "parts = [them == null ? 'Count unknown.' : them === 0 ? 'None left.' : cap(num(them)) + ' left.'];"],
      ['a command\'s confirmation is the command again ("Tactical." right after "Jarvis")',
        "tactical: ['Tactical mode on.',", "tactical: ['Tactical.',"],
      ['real field names are only known as written ("cake to", "center dorito", "fifty can" are nothing)',
        "      nameForms(b).forEach(function (k) { add(k, b, 1); });\n", ""],
      ['a side letter at the end of a name is only a letter ("center dorito" is nothing)',
        "      else if (last && p === 'D') alts = DORITO_WORDS.concat(DORITO_LETTERS);", "      else if (false) alts = DORITO_WORDS.concat(DORITO_LETTERS);"],
      ['a number at the end of a name is not heard as a homophone ("cake to", "temple won")',
        "      if (/^\\d+$/.test(p)) alts = last ? (NUM_HEARD[n] || [String(n)]) : n === 50 ? ['50', '5 0'] : [String(n)];", "      if (/^\\d+$/.test(p)) alts = [String(n)];"],
      ['vocabulary() is not capped at 100 phrases',
        "if (p && !seen[p] && out.length < 100) { seen[p] = 1; out.push(p); }", "if (p && !seen[p] && out.length < 1000) { seen[p] = 1; out.push(p); }"],
      ['vocabulary() puts the lanes last',
        "    lane.concat(rest).forEach(function (b) { put(spokenBase(b)); });", "    rest.concat(lane).forEach(function (b) { put(spokenBase(b)); });"],
      ['on a map never measured, "am I open" and "where do I go" sound as sure as on a measured one',
        "    byMap = c.mapped === false;", "    byMap = false;"],
      // a 5 v 5 game: several at one bunker, lists of five
      ['two players at one bunker are merged into one mark (the second report takes the first one\'s mark)',
        "    function free(j) { return !taken || taken.indexOf(st.players[j]) < 0; }", "    function free(j) { return true; }"],
      ['two kinds of report about one player ("D2 is shooting at me, enemy D2") make two marks',
        "      if (q && !q.out && st.players.indexOf(q) >= 0) return", "      if (false) return"],
      ['a count before a bunker is one player ("two on D2" is one event)',
        "    for (i = 0; i < n; i++) out.push(mk(mode, i ? guess : r, i ? { dup: i } : null));", "    for (i = 0; i < 1; i++) out.push(mk(mode, i ? guess : r, i ? { dup: i } : null));"],
      ['no cap at one bunker ("five on D2" is five players there)',
        "    n = Math.min(n, MAX_AT_ONE);\n", ""],
      ['six or more at one bunker is taken',
        "    if (!(n >= 2 && n <= 5)) return null;", "    if (!(n >= 2)) return null;"],
      ['the second player at one bunker is dropped as "the same bunker twice"',
        " + (e.dup ? '|' + e.dup : '');", ";"],
      ['a callout may name only four bunkers (the fifth enemy of a 5 v 5 is lost)',
        "var MAX_LIST = 5;", "var MAX_LIST = 4;"],
      ['four bunkers out in one callout at most',
        "    var out = [], i, r, team, e;\n    if (!list.length || list.length > MAX_LIST) return null;", "    var out = [], i, r, team, e;\n    if (!list.length || list.length > 4) return null;"],
      ['four callouts in one breath at most',
        "    if (parts.length < 2 || parts.length > MAX_LIST) return null;", "    if (parts.length < 2 || parts.length > 4) return null;"],
      ['a callout of 17 words or more is not read (five bunkers with "one on ..." each)',
        "MAX_TOKENS = 24,", "MAX_TOKENS = 16,"],
      ['one callout holds at most six events ("three on D2, three on D3 and two at home" is nothing)',
        "    if (!out.length || out.length > MAX_EVENTS) return null;", "    if (!out.length || out.length > 6) return null;"],
      ['in a list, "home" and "cake" are refused ("snake fifty, D2, D3, home and the cake" is nothing)',
        "    return function (sp) { return need(sp, g) || (sp.q !== 'us' && sp.word && sp.t.charAt(0) !== '#'); };", "    return need;"],
      ['in a list, a lane word alone is a bunker ("snake fifty and dorito")',
        "(sp.q !== 'us' && sp.word && sp.t.charAt(0) !== '#')", "(sp.q !== 'us' && sp.word)"],
      ['a list needs no "and" or pause ("snake fifty home" is two enemies)',
        " || !/(^| )(and|plus|,)( |$)/.test(c)", ""],
      ['"two in the snake" with one known puts both on him',
        "    guess = sp.t.charAt(0) === '#' && !r.approx ? laneGuess(g, sp, team) : r;", "    guess = r;"],
      ['"two of us in snake fifty" is two enemies',
        "  function ours(m, g) { return several(g, Number(m[1]), m[2], 'us'); }", "  function ours(m, g) { return several(g, Number(m[1]), m[2], 'them'); }"],
      ['settle lets one exact mark take every guess on its lane',
        "            taken.push(g); gone[st.players.indexOf(g)] = 1; return;", "            taken.push(g); gone[st.players.indexOf(g)] = 1;"],
      ['settle takes a guess made in the same moment as the exact mark (one callout)',
        "(q.seenAt || 0) > (g.seenAt || 0) && !(Array", "(q.seenAt || 0) >= (g.seenAt || 0) && !(Array"],
      ['settle ignores "beside": a player seen again takes the guess made beside him',
        " && !(Array.isArray(g.beside) && g.beside.indexOf(q.id) >= 0)", ""],
      ['a guess made beside a marked player does not name him (no "beside")',
        "      if (lane.length) q.beside = lane.slice(0, MAX_AT_ONE + 2);\n", ""],
      ['Jarvis remembers one enemy per bunker again (two at D2 are one)',
        "    // Every live mark is one enemy: two marks at one bunker are two players there (\"two on D2\"), never one.\n",
        "    var oneEach = {}; for (k in out.enemies) { e = out.enemies[k]; if (e.out || !e.spot) continue; if (oneEach[e.spot]) delete out.enemies[k]; else oneEach[e.spot] = 1; }\n"],
      ['"who\'s left" names at most three, even with five left',
        "them == null ? MAX_LIST : Math.min(MAX_LIST, them)", "them == null ? 3 : Math.min(3, them)"],
      ['"who\'s left" says a shared bunker once per player ("their dorito two ... their dorito two")',
        "        if (hit) hit.n++; else byPlace.push({ w: w, e: e, n: 1 });", "        byPlace.push({ w: w, e: e, n: 1 });"],
      ['the confirmation says a shared bunker twice ("their dorito two and their dorito two, enemies")',
        "        if (hit) hit.n++; else places.push({ w: w, n: 1 });", "        places.push({ w: w, n: 1 });"],
      ['the lens hides how many share the bunker ("ENEMY \u00b7 THEIR D2" for two)',
        "      c = n0 > 1 && (k0 === 'enemy' || k0 === 'mate') ?", "      c = false ?"]
    ] },
  server: { file: path.join(ROOT, 'server.js'), mutant: path.join(SITE, 'server.js'),
    run: (m) => ['node', [path.join(HERE, 'test_callouts_server.js'), '--quiet'], { HUD_SERVER_FILE: m }], list: [
      ['a callout counts as a spotter heartbeat',
        "      rm.state = op.after = CALLOUTS.apply(rm.state, events, op.at); stamp(rm);", "      rm.state = op.after = CALLOUTS.apply(rm.state, events, op.at); stamp(rm); rm.spotterAt = Date.now();"],
      ['a bunker that is not on the room\'s field is stored anyway',
        "    const s = real(e.spot);", "    const s = real(e.spot) || (typeof e.spot === 'string' ? { name: e.spot, x: Number(e.x) || 0, y: Number(e.y) || 0 } : null);"],
      ['positions are taken from the sender',
        "      const ev = { t: e.t, spot: s.name, x: s.x, y: s.y };", "      const ev = { t: e.t, spot: s.name, x: typeof e.x === 'number' ? e.x : s.x, y: typeof e.y === 'number' ? e.y : s.y };"],
      ['a callout from a page that is looking at another field is placed anyway',
        "    if (s && (e.x !== undefined || e.y !== undefined) && !(Number.isFinite(e.x) && Number.isFinite(e.y) && Math.hypot(e.x - s.x, e.y - s.y) <= 1)) return;\n", ""],
      ['a page that had not seen the callout wipes it with its next push',
        "  rm.ops.forEach((op) => { if (op.rev > base) st = redo(st, op); });\n", ""],
      ['a scratched mark comes back with the next stale push',
        "      remember(rm, { kind: 'undo', call: op });\n", ""],
      ['an older page\'s pinnedAt is left on its own clock',
        ",\n      p.pinnedAt != null ? { pinnedAt: f(p.pinnedAt) } : null));", "));"],
      ['every room is checked against the template, whatever its own layout',
        "    FM.load(rm.layout || FM.TEMPLATE);", "    FM.load(FM.TEMPLATE);"],
      ['a broken callout falls through to the other handlers (a heartbeat, a whole state)',
        "  if (msg.call !== undefined) {", "  if (msg.call && typeof msg.call === 'object' && !Array.isArray(msg.call)) {"],
      ['the glasses\' own "I am here" is lost to a stale push',
        "    remember(rm, { kind: 'me', me });\n", ""],
      ['a side-level guess stays beside the spotter\'s exact mark (two marks for one enemy)',
        "    rm.state = CALLOUTS.settle(next); stamp(rm); rm.spotterAt = Date.now();", "    rm.state = next; stamp(rm); rm.spotterAt = Date.now();"],
      ['undo takes back nothing',
        "      rm.state = CALLOUTS.undo(rm.state, op.before, op.after); stamp(rm);", "      rm.state = Object.assign({}, rm.state); stamp(rm);"],
      ['a callout can be dated as far back as the sender likes',
        "Math.max(now - CALL_LATE_MS, Math.min(now, Math.round(call.at)))", "Math.min(now, Math.round(call.at))"],
      ['a callout can be dated in the future (it would look fresh for longer)',
        "Math.min(now, Math.round(call.at))", "Math.round(call.at)"],
      ['a callout is dated when its post arrived, not when it was heard (a slow post looks fresh)',
        "  return typeof call.at === 'number' && Number.isFinite(call.at) ? Math.max(now - CALL_LATE_MS, Math.min(now, Math.round(call.at))) : now;", "  return now;"],
      ['a new point from the glasses counts as a spotter heartbeat',
        "        rm.state = redo(rm.state, op); stamp(rm); remember(rm, op);", "        rm.state = redo(rm.state, op); stamp(rm); remember(rm, op); rm.spotterAt = Date.now();"],
      ['after a new point, "scratch that" reaches back into the last point',
        "        rm.ops.forEach((o) => { if (o.kind === 'call') o.undone = true; });      // last point's callouts cannot be scratched in this one\n", ""],
      ['a page that had not seen the new point brings the last point back',
        "        rm.state = redo(rm.state, op); stamp(rm); remember(rm, op);", "        rm.state = redo(rm.state, op); stamp(rm);"],
      ['a new point keeps the last point\'s head count',
        "    delete next.alive;\n", ""],
      ['the room\'s number can stand still, so a page cannot tell which state it started from',
        "function stamp(rm) { rm.rev = Math.max(Date.now(), rm.rev + 1); rm.state.updatedAt = rm.rev; return rm.rev; }",
        "function stamp(rm) { rm.rev = Math.floor(Date.now() / 1000) * 1000; rm.state.updatedAt = rm.rev; return rm.rev; }"],
      ['a refused talker is granted anyway: two HUDs both talk',
        "    if (!cur || cur.id === L.id || (L.mic && !cur.mic)) {", "    if (true) {"],
      ['a live microphone does not win the lead',
        "    if (!cur || cur.id === L.id || (L.mic && !cur.mic)) {", "    if (!cur || cur.id === L.id) {"],
      ['a silent talker keeps the lead for good',
        "const LEAD_SILENT_MS = 6000", "const LEAD_SILENT_MS = 600000"],
      ['a malformed talker id is taken',
        "LEAD_ID = /^[A-Za-z0-9_-]{1,32}$/", "LEAD_ID = /^[^]{0,64}$/"],
      ['a talker\'s "I am here" counts as a spotter heartbeat',
        "    const cur = leadOf(rm, now);", "    const cur = leadOf(rm, now); rm.spotterAt = now;"],
      ['a talker\'s "I am here" is sent and saved as a change of the game',
        "      if (was !== L.id + (L.mic ? '+' : '-')) broadcast(rm, 'clock', beat(rm));      // the room hears of its new talker at once",
        "      if (was !== L.id + (L.mic ? '+' : '-')) { broadcast(rm, null, message(rm)); save(); }"],
      ['a new talker is only told at the next 1 s beat',
        "      if (was !== L.id + (L.mic ? '+' : '-')) broadcast(rm, 'clock', beat(rm));      // the room hears of its new talker at once\n", ""],
      ['the clock beats and GET /state do not say who talks',
        "  return { serverNow: now, spotterAt: rm.spotterAt, leadId: l ? l.id : null, leadMic: l ? l.mic : null };", "  return { serverNow: now, spotterAt: rm.spotterAt };"],
      ['a spotter page\'s older post, overtaken on the way, overwrites its newer one',
        "  if (last !== undefined && st.seq <= last) return true;", "  if (false) return true;"],
      ['a picture older than the server\'s memory moves the glasses\' player back',
        "  if (base < rm.cut && rm.state && rm.state.me !== undefined) st.me = rm.state.me;\n", ""],
      ['the spotter\'s New point leaves the last point\'s callouts to be replayed into later pushes',
        "    else rm.ops = [];", "    else rm.ops = rm.ops;"],
      ['one malformed request line kills the server', [
        ["  try { url = new URL(req.url, 'http://localhost'); } catch (_) { return send(res, 400, 'bad request'); }", "  url = new URL(req.url, 'http://localhost');"],
        ["  try { handle(req, res); } catch (_) { try { send(res, 400, 'bad request'); } catch (_) { res.destroy(); } }", "  handle(req, res);"]]],
      ['bodies up to 128 KB are taken',
        "const MAX_BODY = 32768;", "const MAX_BODY = 131072;"],
      ['rooms are not bounded',
        "const MAX_ROOMS = 200;", "const MAX_ROOMS = 100000;"],
      ['of more than 40 marks the OLDEST are kept (new sightings are thrown away)',
        ".slice(-40)", ".slice(0, 40)"],
      ['a mark without a real position is kept (null becomes "0, 0" on a lens)',
        ".filter((p) => p && typeof p === 'object' && pos(p.x) && pos(p.y))", ".filter((p) => p && typeof p === 'object')"],
      ['a {me} without a real position is taken',
        "    if (!pos(msg.me.x) || !pos(msg.me.y)) return send(res, 400, 'bad position');      // junk must not put him at 0, 0\n", ""],
      ['GET /time is gone',
        "  if (url.pathname === '/time' && req.method === 'GET') {", "  if (url.pathname === '/time-gone' && req.method === 'GET') {"],
      ['a saved layout is answered 204 with no date',
        "      save(true, () => send(res, 200, JSON.stringify({ savedAt: lay.savedAt }), 'application/json'));     // on disk before \"saved\"", "      save(true, () => send(res, 204, ''));"],
      ['an older layout put back by a phone replaces the current one',
        "        if (rm.layout && fin(rm.layout.savedAt) && lay.savedAt < rm.layout.savedAt) return send(res, 409, 'a newer layout is saved');\n", ""],
      ['what changed in the last 1.5 s is lost when the server is told to stop',
        "['SIGTERM', 'SIGINT'].forEach((sig) => process.on(sig, () => {", "[].forEach((sig) => process.on(sig, () => {"],
      ['a posted body is decoded chunk by chunk (a character split between two chunks is destroyed)',
        "  req.setEncoding('utf8');      // decoded as one stream: a character split across two network chunks stays whole\n", ""]
    ] },
  spotter: { file: path.join(ROOT, 'public', 'spotter.html'), mutant: path.join(SITE_PUB, 'spotter.html'),
    run: () => ['python3', [path.join(HERE, 'test_callouts_server.py')], { HUD_SERVER_FILE: path.join(SITE, 'server.js') }], list: [
      ['a UAV sweep "confirms" a side-level guess',
        "if (p.team === 'them' && !p.out && !p.approx && t - p.seenAt < 10000) seen(p, t); });", "if (p.team === 'them' && !p.out && t - p.seenAt < 10000) seen(p, t); });"],
      ['a UAV sweep brings back sightings that already left the lens',
        "if (p.team === 'them' && !p.out && !p.approx && t - p.seenAt < 10000) seen(p, t); });", "if (p.team === 'them' && !p.out && !p.approx) seen(p, t); });"],
      ['a mark the spotter sees with his own eyes keeps saying it was only heard',
        "  function seen(p, t) { p.seenAt = t; p.src = 'spot'; delete p.approx; return p; }", "  function seen(p, t) { p.seenAt = t; return p; }"],
      ['the page says nothing about which state it drew from: its first push wipes what the glasses said',
        "    else if (typeof st.updatedAt !== 'number' || !isFinite(st.updatedAt)) st.updatedAt = 0;\n", ""],
      ['"New point" is not a fresh start: the last point\'s callouts can still be scratched',
        "    if (fresh) delete st.updatedAt;", "    if (false) delete st.updatedAt;"],
      ['the page adopts the echo of its own older post (taps made in between are lost)',
        "    if (s.by === ME ? s.seq < seq : inflight > 0) return;", "    if (false) return;"],
      ['the page dates its taps by the phone\'s own clock, not the server\'s',
        "  function now() { return Date.now() + skew; }", "  function now() { return Date.now(); }"]
    ] }
};

// Every inline <script> of a page compiles (a planted page whose script cannot run tests nothing).
function scriptsParse(html) {
  const re = /<script>([\s\S]*?)<\/script>/g; let m;
  while ((m = re.exec(html))) { try { new vm.Script(m[1]); } catch (e) { return false; } }
  return true;
}
function runSuite(cmd) {
  const r = spawnSync(cmd[0], cmd[1], { cwd: ROOT, env: Object.assign({}, process.env, cmd[2]), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const fails = (r.stdout || '').split('\n').filter((l) => l.indexOf('FAIL') === 0);
  return { code: r.status, fails, total: ((r.stdout || '').match(/TOTAL [^\n]*/) || [''])[0], err: (r.stderr || '').trim().split('\n').pop() };
}
// The site a planted server.js or spotter.html runs in: server.js and a copy of every file of public/.
function stageSite() {
  fs.mkdirSync(SITE_PUB, { recursive: true });
  fs.readdirSync(path.join(ROOT, 'public')).forEach((f) => { const src = path.join(ROOT, 'public', f); if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(SITE_PUB, f)); });
  fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(SITE, 'server.js'));
}
function cleanUp() {      // file by file: no folder is removed with what is in it
  const gone = (f) => { try { fs.unlinkSync(f); } catch (_) { /* not there */ } };
  if (fs.existsSync(SITE_PUB)) fs.readdirSync(SITE_PUB).forEach((f) => gone(path.join(SITE_PUB, f)));
  [path.join(SITE, 'server.js'), path.join(TMP, 'callouts_mutant.js')].forEach(gone);
  [SITE_PUB, SITE, TMP].forEach((d) => { try { fs.rmdirSync(d); } catch (_) { /* not empty or not there */ } });
}

function main() {
  const args = process.argv.slice(2);
  const groups = args[0] && BUGS[args[0]] ? [args[0]] : ['callouts', 'server', 'spotter'];
  const first = Number(args[1]) || 1, last = Number(args[2]) || Infinity;
  let caught = 0, ran = 0, broken = 0;
  stageSite();
  try {
    groups.forEach((name) => {
      const G = BUGS[name], src = fs.readFileSync(G.file, 'utf8');
      console.log('\n# ' + path.relative(ROOT, G.file) + ': ' + G.list.length + ' planted bugs, each must make ' + path.basename(G.run('x')[1][0]) + ' fail');
      // the clean copy must pass, or "caught" would mean nothing
      fs.writeFileSync(G.mutant, src);
      const clean = runSuite(G.run(G.mutant));
      if (clean.code !== 0 || clean.fails.length) { console.log('STOP    the unchanged copy does not pass its own suite: ' + (clean.fails[0] || clean.err || clean.total)); broken++; return; }
      console.log('ok      the unchanged copy passes: ' + clean.total);
      G.list.forEach((bug, i) => {
        if (i + 1 < first || i + 1 > last) return;
        const edits = Array.isArray(bug[1]) ? bug[1] : [[bug[1], bug[2]]];
        let text = src, why = '';
        edits.forEach((e) => { const parts = text.split(e[0]); if (parts.length !== 2) why = why || 'the planted text is found ' + (parts.length - 1) + ' times, not once: ' + e[0].slice(0, 60); else text = parts.join(e[1]); });
        if (why) { console.log('BROKEN  ' + (i + 1) + '. ' + bug[0] + '  (' + why + ')'); broken++; return; }
        fs.writeFileSync(G.mutant, text);
        if (/\.js$/.test(G.mutant) && spawnSync('node', ['--check', G.mutant]).status !== 0) { console.log('BROKEN  ' + (i + 1) + '. ' + bug[0] + '  (the planted copy does not even parse)'); broken++; return; }
        if (/\.html$/.test(G.mutant) && !scriptsParse(text)) { console.log('BROKEN  ' + (i + 1) + '. ' + bug[0] + '  (a script in the planted page does not even parse)'); broken++; return; }
        const r = runSuite(G.run(G.mutant));
        const ok = r.code !== 0 && r.fails.length > 0 && !/the test run itself stopped/.test(r.fails[0]);
        ran++; if (ok) caught++;
        console.log((ok ? 'CAUGHT  ' : 'MISSED  ') + (i + 1) + '. ' + bug[0]);
        console.log('          ' + (r.fails.length ? r.fails.length + ' check(s) failed, first: ' + r.fails[0].slice(6, 170) : 'no check failed' + (r.code ? ' (the suite stopped: ' + String(r.err).slice(0, 120) + ')' : '')));
      });
      fs.writeFileSync(G.mutant, src);       // the next group runs on clean copies
    });
  } finally { cleanUp(); }
  console.log('\nPLANTED BUGS CAUGHT: ' + caught + ' of ' + ran + (broken ? '   (' + broken + ' could not be planted)' : ''));
  return caught === ran && !broken;
}
process.exit(main() ? 0 : 1);
