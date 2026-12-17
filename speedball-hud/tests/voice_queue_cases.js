/* The inputs of tests/fixtures/voice-queue.json: timed say / update / mode / stop / repeat / probe steps for Jarvis'
   speaking queue (public/voice.js). `node tests/test_voice.js --write-queue` replays each case against voice.js and
   writes the inputs and what came out into the fixture; `node tests/test_voice.js fixture` replays the fixture and
   checks that voice.js still does exactly that. A Swift port of voice.js is to pass the same fixture.

   module.exports(F) -> [case]. F is the field model (public/field.js) with the template field loaded: update steps
   name bunkers of that field, and their states are written out in full (x, y and spot of every player).
   Every case starts from a new voice. Times are milliseconds on the fake clock. */
'use strict';
module.exports = function (F) {
  var C = [];
  function sp(name) { var s = F.SPOTS.filter(function (x) { return x.name === name; })[0]; if (!s) throw new Error('no spot ' + name); return s; }
  function E(id, name, seenAt, extra) { var s = sp(name), p = { id: id, team: 'them', x: s.x, y: s.y, spot: name, seenAt: seenAt }; if (extra) Object.keys(extra).forEach(function (k) { p[k] = extra[k]; }); return p; }
  function M(id, name, seenAt, extra) { var p = E(id, name, seenAt, extra); p.team = 'us'; return p; }
  function at(name) { var s = sp(name); return { x: s.x, y: s.y, spot: name }; }
  function state(o) { o = o || {}; return { alive: o.alive, point: o.point || null, me: o.me || null, players: o.players || [], shot: o.shot || null, uavUntil: o.uavUntil || 0 }; }
  function L(text, pri, key, ttlMs, more) { var l = { text: text, pri: pri, key: key, ttlMs: ttlMs || 20000 }; if (more) Object.keys(more).forEach(function (k) { l[k] = more[k]; }); return l; }
  function add(name, why, steps, until, more) {
    var c = { name: name, why: why, steps: steps, until: until }, k;
    if (more) for (k in more) c[k] = more[k];
    C.push(c);
  }
  var DANGER = 'Their snake two, open lane on you. Move to dorito one.', EVENT = 'Enemy down on the snake side. That leaves two.';
  var HYPE = 'Good hit. Keep the pressure on.', IGL = 'Lane closed. No known lane on you.';

  // ---- one at a time, in order, with a gap ----
  add('five lines in a row', 'Lines queued at once are said one at a time, in the order they came, with at least 350 ms of silence between them. The first one does not wait.',
    [{ at: 0, say: 'One.' }, { at: 0, say: 'Two.' }, { at: 0, say: 'Three.' }, { at: 0, say: 'Four.' }, { at: 0, say: 'Five.' }], 8000);
  add('priority order', 'Danger first, then IGL, then events in the order they came, then hype. The hype line is dropped: an IGL line was said after it was queued.',
    [{ at: 0, say: L(HYPE, 3, 'h') }, { at: 0, say: L(EVENT, 2, 'e') }, { at: 0, say: L('Their home, enemy seen.', 2, 'e2') }, { at: 0, say: L(IGL, 1, 'i') }, { at: 0, say: L(DANGER, 0, 'd') }], 20000);

  // ---- what cuts into what ----
  add('danger cuts into an event', 'A danger line cuts into an event line being spoken; the event line is said again, whole, afterwards. The gap is kept on both sides of the cut.',
    [{ at: 0, say: L(EVENT, 2, 'e') }, { at: 600, say: L(DANGER, 0, 'd') }], 12000);
  add('danger cuts into hype', 'A danger line cuts into hype, and hype that was cut does not come back.',
    [{ at: 0, say: L(HYPE, 3, 'h') }, { at: 600, say: L('Move to dorito one.', 0, 'd') }], 8000);
  add('IGL cuts into hype', 'An IGL line cuts into hype too.',
    [{ at: 0, say: L(HYPE, 3, 'h') }, { at: 600, say: L(IGL, 1, 'i') }], 8000);
  add('IGL waits for an event', 'An IGL line does not cut into an event line: it waits its turn.',
    [{ at: 0, say: L(EVENT, 2, 'e') }, { at: 600, say: L(IGL, 1, 'i') }], 10000);
  add('danger waits for danger', 'A danger line does not cut into another danger line.',
    [{ at: 0, say: L('Their snake two, shooting at you.', 0, 'd1') }, { at: 600, say: L('Their dorito one, open lane on you. Stay tight.', 0, 'd2') }], 10000);

  // ---- what is dropped ----
  add('stale lines are dropped', 'A line that is older than its life (ttlMs) when its turn comes is dropped: 1 s of life behind a 3.5 s line. A line with 8 s is said.',
    [{ at: 0, say: L(DANGER, 0, 'd') }, { at: 0, say: L('Their home, enemy seen.', 2, 'e', 1000) }, { at: 0, say: L('They lost one. That leaves two.', 2, 'e2', 8000) }], 12000);
  add('default life by priority', 'Plain text, and a line without ttlMs, get the life of their priority (7, 6, 6, 8 s for priority 0 to 3; plain text is priority 1). A line with 0.5 s of life behind a long one is dropped.',
    [{ at: 0, say: DANGER }, { at: 0, say: { text: 'Old news.', pri: 2, ttlMs: 500 } }, { at: 0, say: { text: 'An answer.' } }], 10000);
  add('the same key within 8 s', 'A line whose key was said less than 8 s ago is refused; after 8 s it is taken again.',
    [{ at: 0, say: L('Their snake one, enemy seen.', 2, 'seen:x') }, { at: 3000, say: L('Their snake one, enemy seen.', 2, 'seen:x') },
      { at: 7900, say: L('Their snake one, enemy seen.', 2, 'seen:x') }, { at: 8100, say: L('Their snake one, enemy seen.', 2, 'seen:x') }], 14000);
  add('the same key waiting twice', 'Two lines with the same key waiting: the newer wording takes the place of the older one in the queue.',
    [{ at: 0, say: L('Long first line, said while the others wait.', 2, 'a') }, { at: 0, say: L('First wording.', 2, 'k') }, { at: 0, say: L('Other news.', 2, 'o') }, { at: 0, say: L('Second wording.', 2, 'k') }], 12000);
  add('the key being spoken', 'A line with the key of the line being spoken is refused.',
    [{ at: 0, say: L('Long line that is being spoken right now.', 2, 'k') }, { at: 300, say: L('Again.', 2, 'k') }], 9000);
  add('plain text has no key', 'Plain text has no key: a callout heard twice is confirmed twice.',
    [{ at: 0, say: 'Their snake one. Enemy.' }, { at: 0, say: 'Their snake one. Enemy.' }], 8000);
  add('text is made safe', 'Digits become words, other characters become pauses; lens text is upper case, cut to 28 characters, with only A-Z 0-9 space - ? + · … : \'. Empty input is refused.',
    [{ at: 0, say: '3 left' }, { at: 0, say: { text: 'their S50 · 2 v 3', show: 'this lens text is far too long to fit in!' } }, { at: 0, say: '' }, { at: 0, say: { text: ' · ' } }, { at: 4000, probe: true }], 9000);

  // ---- engines that misbehave ----
  add('an engine that never says it has finished', 'The speaker never calls onend. The voice gives each line estMs(text) * 2 + 1500 ms, then cancels it and says the next line.',
    [{ at: 0, say: L('This one never ends.', 2, 'a') }, { at: 0, say: L('Next line.', 2, 'b', 60000) }], 12000, { speaker: { ends: 'never' } });
  add('speak() throws', 'A line the speaker throws on is dropped and the queue goes on.',
    [{ at: 0, say: L('This one throws.', 2, 'a') }, { at: 0, say: L('This one is fine.', 2, 'b') }], 5000, { speaker: { throwsOn: ['This one throws.'] } });
  add('speak() returns its length', 'A speaker that returns how long the line takes and never calls onend is believed.',
    [{ at: 0, say: 'One.' }, { at: 0, say: 'Two.' }], 5000, { speaker: { ends: 'returns' } });

  // ---- commands ----
  add('Jarvis, repeat', 'v.repeat() says the last line again although 8 s have not passed.',
    [{ at: 0, say: L(DANGER, 0, 'lane:s2', 5000, { show: 'OPEN LANE · THEIR S2' }) }, { at: 5000, probe: true }, { at: 6000, repeat: true }, { at: 12000, repeat: true }], 18000);
  add('Jarvis, tactical', 'In tactical mode a waiting hype line is dropped and a new one is refused; an event line is still said.',
    [{ at: 0, say: L(EVENT, 2, 'e') }, { at: 0, say: L(HYPE, 3, 'h') }, { at: 500, mode: 'tactical' }, { at: 600, say: L(HYPE, 3, 'h2') }, { at: 600, say: L('They lost one. That leaves one.', 2, 'e2') }], 12000);
  add('Jarvis, tactical, during hype', 'Hype that is being spoken when tactical mode starts is cut.',
    [{ at: 0, say: L(HYPE, 3, 'h') }, { at: 500, mode: 'tactical' }], 5000);
  add('Jarvis, quiet', 'Silent mode: what Jarvis was saying by himself stops, what waited is dropped, but an answer to a question is still spoken.',
    [{ at: 0, say: L(EVENT, 2, 'e', 8000, { auto: true }) }, { at: 0, say: L('Their home, enemy seen.', 2, 'e2', 8000, { auto: true }) }, { at: 500, mode: 'silent' },
      { at: 500, say: 'Two of them. Their snake one, eight seconds ago.' }, { at: 600, say: L('One enemy down. That leaves one.', 2, 'x', 8000, { auto: true }) }], 9000);
  add('stop', 'v.stop() cuts the line being spoken and empties the queue.',
    [{ at: 0, say: 'One.' }, { at: 0, say: 'Two.' }, { at: 0, say: 'Three.' }, { at: 300, stop: true }, { at: 400, probe: true }], 6000);

  // ---- news about a bunker ----
  add('a held line does not hold up the next', 'News about a bunker waits 400 ms (a danger line about that bunker may be on its way); the line behind it is not held up.',
    [{ at: 0, say: L('Their snake one, enemy seen.', 2, 'a', 8000, { auto: true, place: 'their S1', holdMs: 400 }) }, { at: 0, say: L('Sweep. One seen, one snake side.', 2, 'b', 8000, { auto: true }) }], 9000);
  add('a held line on its own', 'On its own, a held line starts once its 400 ms are over.',
    [{ at: 0, say: L('Their snake one, enemy seen.', 2, 'a', 8000, { auto: true, place: 'their S1', holdMs: 400 }) }, { at: 390, probe: true }], 4000);
  add('danger replaces news about its bunker', 'A danger line that names a bunker replaces the news about that bunker that is still waiting; news about another bunker stays.',
    [{ at: 0, say: L('They took the snake fifty.', 2, 'm', 8000, { auto: true, place: 'their S50', holdMs: 400 }) },
      { at: 0, say: L('Their dorito one, enemy seen.', 2, 's', 8000, { auto: true, place: 'their D1', holdMs: 400 }) },
      { at: 250, say: L('Their snake fifty, open lane on you. Move to dorito one.', 0, 'lane', 5000, { auto: true, place: 'their S50' }) }], 12000);
  add('danger cuts the news about its bunker for good', 'News about a bunker that is being spoken when a danger line about the same bunker comes is cut and does not come back.',
    [{ at: 0, say: L('They took the snake fifty.', 2, 'm', 8000, { auto: true, place: 'their S50' }) }, { at: 300, say: L('Their snake fifty, open lane on you. Move to dorito one.', 0, 'lane', 5000, { auto: true, place: 'their S50' }) }], 10000);
  add('hype after a tactical line', 'Hype is dropped when a tactical line (here a callout confirmation, priority 1) was said between its event and its turn.',
    [{ at: 0, say: L(EVENT, 2, 'e') }, { at: 0, say: L(HYPE, 3, 'h', 8000) }, { at: 300, say: 'Their snake one. Enemy.' }], 12000);
  add('enemies seen while others wait', 'Two "enemy seen" lines waiting behind a long line are said together, by side.',
    [{ at: 0, say: L(DANGER, 0, 'd') }, { at: 100, say: L('Their snake one, enemy seen.', 2, 'seen:their S1', 6000, { auto: true, place: 'their S1', holdMs: 400, sides: { SNAKE: 1, MID: 0, DORITO: 0 } }) },
      { at: 200, say: L('Their dorito one, enemy spotted.', 2, 'seen:their D1', 6000, { auto: true, place: 'their D1', holdMs: 400, sides: { SNAKE: 0, MID: 0, DORITO: 1 } }) }], 10000);

  // ---- a storm ----
  (function () {
    var s = 11 >>> 0, steps = [], t = 0, i;
    function rnd() { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }
    for (i = 0; i < 60; i++) {
      steps.push({ at: t, say: L('Line number ' + ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][i % 10] + ' of the storm.', Math.floor(rnd() * 4), 'k' + Math.floor(rnd() * 12), 2000 + Math.floor(rnd() * 8000)) });
      t += Math.floor(rnd() * 150) * 10;
    }
    add('a storm', '60 lines with random priorities, keys and lives, at random moments: never two at once, the gap always kept, the same key never said to the end twice within 8 s.', steps, t + 20000);
  })();

  // ---- update() feeding the queue (the template field of public/field.js) ----
  (function () {
    var T = 100000, s0 = state({ alive: { us: 5, them: 5 }, players: [E('e1', 'their S1', T), E('e2', 'their D1', T)] }), s1, s2;
    s1 = JSON.parse(JSON.stringify(s0)); s1.alive.them = 4; s1.players[1].out = true; s1.players[1].outAt = T + 1000;
    s2 = JSON.parse(JSON.stringify(s1)); s2.players[0].x = sp('their S2').x; s2.players[0].y = sp('their S2').y; s2.players[0].spot = 'their S2'; s2.players[0].seenAt = T + 2500;
    add('update: an elimination, its hype, then a move', 'update() is called with each new state (prev is the state of the update step before). The elimination call carries the count; its hype follows; the move line waits its turn.',
      [{ at: T, update: { cur: s0, ctx: { spotterOn: true } } }, { at: T + 1000, update: { cur: s1, ctx: { spotterOn: true } } }, { at: T + 2500, update: { cur: s2, ctx: { spotterOn: true } } }],
      T + 15000, { start: T });
  })();
  (function () {
    var T = 100000, names = ['their S1', 'their D1', 'their D2', 'their HOME', 'their SC'], steps = [], st = state({ alive: { us: 5, them: 5 } }), i;
    steps.push({ at: T, update: { cur: JSON.parse(JSON.stringify(st)), ctx: { spotterOn: true } } });
    for (i = 0; i < 5; i++) { st.players.push(E('e' + i, names[i], T + 100 + i * 1000)); steps.push({ at: T + 100 + i * 1000, update: { cur: JSON.parse(JSON.stringify(st)), ctx: { spotterOn: true } } }); }
    add('update: five enemies marked a second apart', 'Faster than they can be said: the first is named, those that had to wait are said together by side, nobody is left out.', steps, T + 16000, { start: T });
  })();
  (function () {
    var T = 100000, s1 = state({ alive: { us: 4, them: 3 }, players: [E('e1', 'their S1', T - 19950)] }), s2 = JSON.parse(JSON.stringify(s1));
    s2.players[0].seenAt = T + 1300;
    add('update: a "no eyes" line taken back', 'A "no eyes" line still waiting (an answer is being spoken) when that enemy is seen again is taken back, not said late.',
      [{ at: T, update: { cur: s1, ctx: { spotterOn: true } } }, { at: T, say: L('A long answer that keeps the speaker busy for a few seconds.', 1, null, 9000) },
        { at: T + 300, update: { cur: s1, ctx: { spotterOn: true } } }, { at: T + 1300, update: { cur: s2, ctx: { spotterOn: true } } }], T + 12000, { start: T });
  })();
  (function () {
    var T = 100000, s = state({ alive: { us: 5, them: 5 }, me: at('D2'), players: [E('e1', 'their S2', T)] }), th = { lanes: [{ spot: 'their S2', fresh: true, ageSec: 0 }], alarm: 'their S2', cover: 'D1' };
    add('update: an open lane on a map never measured', 'ctx.mapped false: the open lane and the bunker to take are said as what the map says. The first update() after opening says nothing; the next one calls the lane.',
      [{ at: T, update: { cur: s, ctx: { spotterOn: true, threat: th, mapped: false } } }, { at: T + 100, update: { cur: s, ctx: { spotterOn: true, threat: th, mapped: false } } }], T + 8000, { start: T });
  })();
  (function () {
    var T = 100000, steps = [], n = 9, k;
    function st(them) { return state({ alive: { us: 9, them: them } }); }
    steps.push({ at: T, update: { cur: st(9) } });
    for (k = 1; k <= 3; k++) steps.push({ at: T + k * 30000, update: { cur: st(--n), queue: k === 2 ? 1 : undefined } });
    add('update: the wording follows what was heard', 'Three eliminations 30 s apart. The hype of the second is never queued (queue: 1 lines). The hype he hears third is not the wording he heard first, because the wording picked for the dropped one does not count.',
      steps, T + 120000, { start: T });
  })();
  return C;
};
