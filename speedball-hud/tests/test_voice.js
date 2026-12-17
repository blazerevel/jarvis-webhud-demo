/* Checks for Jarvis' voice (public/voice.js). Plain Node, no test framework.

     node tests/test_voice.js                 all checks: PASS/FAIL lines, a TOTAL, exit code 1 if anything failed
     node tests/test_voice.js queue demo      only these sections
     node tests/test_voice.js --write-lines   rewrite docs/LINES.md from the line library in voice.js
     node tests/test_voice.js --write-queue   rewrite tests/fixtures/voice-queue.json from tests/voice_queue_cases.js

   Other copies of the files it checks (all optional):
     VOICE_FILE=/some/voice.js        another copy of voice.js (tests/planted_voice.js does that)
     FIELD_FILE=/some/field.js        another field model (the merged one: /home/claude/swarm/merge/paintball-hud/public/field.js)
     CALLOUTS_FILE=/some/callouts.js  another callout parser, for the self-echo checks (section "echo")
   Nothing here speaks: the clock, the random numbers and the speech engine are fakes. The field is the real
   public/field.js with the real Maui and Sunol layouts of public/fields.js, and the "HUD" that feeds update() is a copy
   of the threat model in public/hud.html. */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.join(__dirname, '..');
var VOICE_FILE = path.resolve(process.env.VOICE_FILE || path.join(ROOT, 'public', 'voice.js'));
var FIELD_FILE = path.resolve(process.env.FIELD_FILE || path.join(ROOT, 'public', 'field.js'));
var CALLOUTS_FILE = path.resolve(process.env.CALLOUTS_FILE || path.join(ROOT, 'public', 'callouts.js'));
var FIELDS_FILE = path.join(ROOT, 'public', 'fields.js');
var LINES_MD = path.join(ROOT, 'docs', 'LINES.md');
var QUEUE_JSON = path.join(__dirname, 'fixtures', 'voice-queue.json');
var ARGS = process.argv.slice(2), ONLY = ARGS.filter(function (a) { return a.indexOf('--') !== 0; });

var passed = 0, failed = 0;
function show(v) { var s; try { s = typeof v === 'string' ? v : JSON.stringify(v); } catch (_) { s = String(v); } return process.env.VOICE_TEST_FULL ? String(s) : String(s).slice(0, 700); }
function check(name, ok, detail) {
  if (ok) { passed++; console.log('PASS  ' + name); }
  else { failed++; console.log('FAIL  ' + name + (detail === undefined ? '' : '  ' + show(detail))); }
}
function same(name, got, want) { check(name, JSON.stringify(got) === JSON.stringify(want), 'got ' + show(got) + '  wanted ' + show(want)); }
var SECTIONS = [];
function section(name, fn) {
  SECTIONS.push(name);
  if (ONLY.length && ONLY.indexOf(name) < 0) return;
  try { fn(); } catch (err) { check(name + ': the checks ran to the end', false, String(err && err.stack || err).split('\n').slice(0, 3).join(' | ')); }
}
function done() {
  ONLY.forEach(function (name) { if (VOICE && SECTIONS.indexOf(name) < 0) check('there is a section called "' + name + '" (the sections are: ' + SECTIONS.join(', ') + ')', false); });
  if (!passed && !failed) check('at least one check ran', false);
  console.log('TOTAL ' + passed + ' / ' + (passed + failed));
  process.exit(failed ? 1 : 0);
}

var VOICE = null;
try { VOICE = require(VOICE_FILE); } catch (err) { check('voice.js loads with require()', false, String(err).split('\n')[0]); done(); }

// ---------- the real field model, loaded the way a page loads it ----------
function loadField(layout) {
  var sb = { window: {}, module: { exports: {} } }, f;
  vm.runInNewContext(fs.readFileSync(FIELD_FILE, 'utf8'), sb);
  f = sb.window.FIELD || sb.module.exports;
  if (layout) f.load(layout);
  return f;
}
var F = loadField();
// The two real fields (public/fields.js), each in a field model of its own: { id, mapped, F }.
var REAL = (function () {
  var out = [], FS;
  try { FS = require(FIELDS_FILE); } catch (err) { return out; }
  (FS.list || []).forEach(function (id) { var e = FS[id]; if (e && e.layout) out.push({ id: id, mapped: e.mapped, F: loadField(JSON.parse(JSON.stringify(e.layout))) }); });
  return out;
})();
var T0 = 1000000;
function spot(name, f) { var s = (f || F).SPOTS.filter(function (x) { return x.name === name; })[0]; if (!s) throw new Error('no spot ' + name); return s; }
function E(id, where, seenAt, extra) { var s = spot(where), p = { id: id, team: 'them', x: s.x, y: s.y, spot: where, seenAt: seenAt }; return extra ? Object.assign(p, extra) : p; }
function M(id, where, seenAt, extra) { var s = spot(where), p = { id: id, team: 'us', x: s.x, y: s.y, spot: where, seenAt: seenAt }; return extra ? Object.assign(p, extra) : p; }
function at(where) { var s = spot(where); return { x: s.x, y: s.y, spot: where }; }
function state(o) { o = o || {}; return { alive: o.alive, point: o.point || null, me: o.me || null, players: o.players || [], shot: o.shot || null, uavUntil: o.uavUntil || 0 }; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function find(s, id) { return s.players.filter(function (p) { return p.id === id; })[0]; }
function out(s, id, t) { var p = find(s, id); p.out = true; p.outAt = t; }
function move(s, id, where, t) { var p = find(s, id), sp = spot(where); p.x = sp.x; p.y = sp.y; p.spot = where; p.seenAt = t; }
function zero() { return 0; }
function lcg(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ---------- stand-ins for what the HUD passes in ctx ----------
// The threat model of public/hud.html (function threats), returning the shape SPEC.md gives: spots, not players.
function threatOf(f, st, now) {
  var o = { lanes: [], alarm: null, cover: null }, me = st && st.me, ls = [], hot, best = null, bd = 1e9;
  if (!st || !me) return o;
  var known = (st.players || []).filter(function (p) { return p.team === 'them' && !p.out && now - (p.seenAt || 0) < 10000; });
  known.forEach(function (p) {
    if (!f.laneOpen(p.x, p.y, me.x, me.y)) return;
    var fresh = now - p.seenAt < 3000 || !!(st.shot && st.shot.id === p.id && now - st.shot.at < 3000);
    ls.push({ p: p, fresh: fresh, d: Math.hypot(p.x - me.x, p.y - me.y) });
  });
  ls.sort(function (a, b) { return (b.fresh - a.fresh) || (a.d - b.d); });
  ls = ls.slice(0, 3);
  hot = ls.filter(function (l) { return l.fresh; });
  if (hot.length) {
    o.alarm = hot[0].p.spot || (f.nearestSpot(hot[0].p.x, hot[0].p.y, 12) || {}).name || null;
    f.SPOTS.forEach(function (s) {
      var d = Math.hypot(s.x - me.x, s.y - me.y), i;
      if (s.y < -10 || d < 4 || d > 38 || d >= bd) return;
      for (i = 0; i < known.length; i++) if (f.laneOpen(known[i].x, known[i].y, s.x, s.y)) return;
      best = s; bd = d;
    });
    o.cover = best ? best.name : null;
  }
  o.lanes = ls.map(function (l) { return { spot: l.p.spot, fresh: l.fresh, ageSec: Math.round((now - l.p.seenAt) / 1000) }; });
  return o;
}
// ...and the way public/hud.html really runs it: worked out again only every 250 ms, so it lags the state a little.
function laggy(f, ms) {
  var at = -Infinity, val = null;
  return function (st, now) { if (now - at >= ms) { at = now; val = threatOf(f, st, now); } return val; };
}
// Jarvis' memory of enemies, in the shape SPEC.md gives for CALLOUTS.track (that module is another agent's).
function trackStep(track, st) {
  track = track || { enemies: {} };
  (st.players || []).forEach(function (p) {
    var e = track.enemies[p.id];
    if (p.team !== 'them') return;
    if (!e || (p.seenAt || 0) >= e.lastAt || p.out) {
      track.enemies[p.id] = { spot: p.spot, x: p.x, y: p.y, lastAt: p.seenAt || (e ? e.lastAt : 0), src: p.src || 'spot',
        pinnedUntil: p.pinnedAt ? p.pinnedAt + 20000 : 0, out: !!p.out };
    }
  });
  return track;
}
function lostOf(track, now) {
  var o = {}, id;
  for (id in track.enemies) if (!track.enemies[id].out && now - track.enemies[id].lastAt >= 20000) o[id] = true;
  return o;
}
// The 32-second demo of public/hud.html (function demoState), with the clock passed in.
function demoState(t, t0) {
  var k = (t - t0) % 32000, c0 = t - k;
  var moved = k >= 14000, uav = k >= 19000 && k < 27000, e2out = k >= 27000;
  var e1seen = k < 10000 ? c0 : k < 14000 ? c0 + 10000 : k < 19000 ? c0 + 14000 : c0 + 19000;
  return {
    alive: { us: 4, them: e2out ? 2 : 3 },
    point: { startedAt: c0 - 46000, lengthSec: 180 },
    me: { x: 46, y: 35, spot: 'D2' },
    players: [
      { id: 't1', team: 'us', x: -51.5, y: 27, seenAt: t },
      { id: 't2', team: 'us', x: -18, y: 39, seenAt: t },
      { id: 't3', team: 'us', x: 0, y: 62, seenAt: t },
      { id: 't4', team: 'us', x: 41, y: 55, out: true, outAt: c0 - 4000 },
      { id: 'e1', team: 'them', x: -51.5, y: moved ? -3 : -14, spot: moved ? 'their S50' : 'their S2', seenAt: e1seen },
      { id: 'e2', team: 'them', x: 16, y: -44.5, spot: 'their MT', seenAt: k < 19000 ? c0 - 6000 : c0 + 19000, out: e2out, outAt: e2out ? c0 + 27000 : 0 },
      { id: 'e3', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t },
      { id: 'e4', team: 'them', x: -18, y: -38.5, out: true, outAt: c0 - 4000 },
      { id: 'e5', team: 'them', x: 24, y: -4.5, out: true, outAt: c0 - 4000 }
    ],
    shot: k >= 10000 && k < 13000 ? { id: 'e1', at: c0 + 10000 } : null,
    uavUntil: uav ? c0 + 27000 : 0
  };
}

// ---------- every line update() ever returns in this run goes through here ----------
// Spoken text: letters, spaces and , . ' ! ? only. Lens text: A-Z 0-9 space - ? + · … : ' only, at most 28 characters.
var SPEECH_OK = /^[A-Za-z ,.'!?]+$/, SHOW_OK = /^[A-Z0-9 \-?+·…:']+$/;
var produced = {}, faults = [], mostPerUpdate = 0, unsorted = 0, updates = 0, lineCount = 0;
var RECORD = null;     // while set, every line update() returns is handed to it too (the sweep collects what Jarvis can say)
function showFault(s) {
  if (typeof s !== 'string' || !s) return 'no lens text';
  if (s.length > 28) return 'lens text over 28 characters';
  if (!SHOW_OK.test(s)) return 'lens text has a character other than A-Z 0-9 space - ? + · … : \'';
  return '';
}
// Lens words, the user's design rule: at most 3. A place ("THEIR S50", "THEIR KNUCKLE 2", "SNAKE SIDE") or a count ("3 V 2",
// "2 LEFT") is one word, so every slot of a lens template ({ENEMY}, {COUNT}, {N} ...) counts as one word; "·" and a trailing
// "+N" badge are not words.
function lensWords(tpl) { return String(tpl).replace(/·/g, ' ').replace(/\s\+\d+\s*$/, ' ').split(/\s+/).filter(Boolean).length; }
// Short and clear: at most 16 words a line, 12 a sentence, and 8 between two pauses (a comma or a stop).
function textFault(t) {
  var i, parts;
  if (typeof t !== 'string' || !t) return 'no text';
  if (/\d/.test(t)) return 'a digit in the spoken text';
  if (!SPEECH_OK.test(t)) return 'a character a speech engine reads badly';
  if (!/^[A-Z]/.test(t) || !/[.!?]$/.test(t)) return 'does not start with a capital and end with a stop';
  if (/ {2}| [,.!?]|[,.!?][A-Za-z]|[.!?,]{2}/.test(t)) return 'bad spacing or doubled punctuation';
  if (t.split(' ').length > 16) return 'more than 16 words';
  parts = t.split(/[.!?] ?/).filter(Boolean);
  for (i = 0; i < parts.length; i++) if (parts[i].split(' ').length > 12) return 'a sentence of more than 12 words';
  parts = t.split(/[,.!?] ?/).filter(Boolean);
  for (i = 0; i < parts.length; i++) if (parts[i].split(' ').length > 8) return 'more than 8 words without a pause';
  if (t.split(/[^A-Za-z']+/).some(function (w) { return w.length > 10; })) return 'a word of more than 10 letters';
  return '';
}
function lineFault(l) {
  var why;
  if (!l || typeof l !== 'object') return 'not an object';
  if ((why = textFault(l.text))) return why;
  if ((why = showFault(l.show))) return why;
  if ([0, 1, 2, 3].indexOf(l.pri) < 0) return 'no priority 0 to 3';
  if (typeof l.key !== 'string' || !l.key) return 'no dedupe key';
  if (!(l.ttlMs > 0)) return 'no ttlMs';
  return '';
}
function U(v, prev, cur, ctx) {
  var lines = v.update(prev, cur, ctx), i, why;
  updates++;
  if (!Array.isArray(lines)) { faults.push(['update() did not return a list', lines]); return []; }
  if (lines.length > mostPerUpdate) mostPerUpdate = lines.length;
  for (i = 0; i < lines.length; i++) {
    lineCount++;
    why = lineFault(lines[i]);
    if (why) faults.push([why, lines[i]]);
    if (i && lines[i - 1].pri > lines[i].pri) unsorted++;
    if (lines[i] && lines[i].id) { produced[lines[i].id] = produced[lines[i].id] || {}; produced[lines[i].id][lines[i].variant] = true; }
    if (RECORD && lines[i]) RECORD(lines[i], ctx);
  }
  return lines;
}
function ids(lines) { return lines.map(function (l) { return l.id; }); }
function texts(lines) { return lines.map(function (l) { return l.text; }); }

// ---------- a game driven frame by frame, the way the HUD will drive update() ----------
function Game(opt) {
  var g = this;
  opt = opt || {};
  this.t = T0; this.F = opt.F || F;
  this.v = VOICE.create({ now: function () { return g.t; }, random: opt.random || zero, speak: opt.speak, cancel: opt.cancel });
  if (opt.mode) this.v.mode = opt.mode;
  this.st = null; this.prev = null; this.offline = false; this.spotterOn = true;
  this.track = null; this.useTrack = opt.track !== false;      // false: no ctx.track and no ctx.lost (update() must work them out)
  this.threat = opt.threat || null;                            // 'real' = the HUD's threat model; a function = what the test says; null = none
  this.outLines = []; this.log = []; this.queue = !!opt.queue;
  this.truth = null; this.jitter = opt.jitter ? lcg(opt.jitter) : null; this.jitterMs = opt.jitterMs || 400;
  this.mapped = opt.mapped;                                    // ctx.mapped: false = a map never measured; left out when undefined
}
Game.prototype.frame = function () {
  if (this.st && !this.truth) this.truth = this.st;
  var cur = this.offline ? null : this.st, ctx = { F: this.F, now: this.t, spotterOn: this.spotterOn }, lines, i;
  if (this.mapped !== undefined) ctx.mapped = this.mapped;
  if (cur) {
    if (this.useTrack) { this.track = trackStep(this.track, cur); ctx.track = this.track; ctx.lost = lostOf(this.track, this.t); }
    if (this.threat === 'real') ctx.threat = threatOf(this.F, cur, this.t);
    else if (typeof this.threat === 'function') ctx.threat = this.threat(cur, this.t);
  }
  lines = U(this.v, this.prev, cur, ctx);
  this.prev = cur;
  for (i = 0; i < lines.length; i++) { this.outLines.push(lines[i]); this.log.push({ t: this.t - T0, id: lines[i].id, text: lines[i].text, variant: lines[i].variant }); if (this.queue) this.v.say(lines[i]); }
  return lines;
};
Game.prototype.run = function (ms) { var end = this.t + ms; while (this.t < end) { this.t += 100; this.frame(); } return this; };   // a frame every 100 ms
// A new state object, like a message from the server. With opt.jitter the message is re-timed the way server.js does it:
// every time in it is moved by the same amount, and that amount differs from message to message (network delay).
Game.prototype.set = function (fn) {
  var s = this.truth ? clone(this.truth) : state({}), d;
  fn(s, this.t);
  this.truth = s;
  if (!this.jitter) { this.st = s; return this; }
  d = Math.round((this.jitter() - 0.5) * 2 * this.jitterMs);
  s = clone(s);
  if (s.point && s.point.startedAt > 0) s.point.startedAt += d;
  if (s.shot && s.shot.at > 0) s.shot.at += d;
  if (s.uavUntil > 0) s.uavUntil += d;
  (s.players || []).forEach(function (p) { if (p.seenAt > 0) p.seenAt += d; if (p.outAt > 0) p.outAt += d; if (p.pinnedAt > 0) p.pinnedAt += d; });
  this.st = s;
  return this;
};
Game.prototype.take = function () { var o = this.outLines; this.outLines = []; return o; };
Game.prototype.texts = function () { return texts(this.take()); };
Game.prototype.ids = function () { return ids(this.take()); };
Game.prototype.step = function (fn, ms) { this.set(fn); return this.run(ms || 100).texts(); };

// ---------- a voice with a fake clock and a fake speaker (for the queue) ----------
function Rig(opt) {
  var r = this;
  opt = opt || {};
  this.t = 0; this.log = []; this.active = null; this.overlaps = 0; this.cancels = 0; this.failNext = 0;
  this.mute = !!opt.mute;                                       // mute: the speaker never tells the voice it has finished
  this.dur = opt.dur || function (text) { return VOICE.estMs(text, 0.95); };
  this.v = VOICE.create({ now: function () { return r.t; }, random: opt.random || zero,
    speak: function (text, o) {
      var u;
      if (r.failNext > 0) { r.failNext--; throw new Error('speak() failed'); }
      if (r.active) r.overlaps++;
      u = { text: text, o: o, start: r.t, end: null, cut: null, dur: r.dur(text) };
      r.active = u; r.log.push(u);
      return opt.returnsLength ? u.dur : undefined;
    },
    cancel: function () { r.cancels++; if (r.active) { r.active.cut = r.t; r.active = null; } } });
}
Rig.prototype.run = function (ms) {
  var end = this.t + ms, u;
  while (this.t < end) {
    this.t += 10;
    if (this.active && this.t >= this.active.start + this.active.dur) { u = this.active; this.active = null; u.end = this.t; if (!this.mute) u.o.onend(); }
    this.v.tick();
  }
  return this;
};
Rig.prototype.said = function () { return this.log.map(function (u) { return u.text; }); };
Rig.prototype.startOf = function (i) { return this.log[i] ? this.log[i].start : null; };
Rig.prototype.heard = function () { return this.log.filter(function (u) { return u.cut == null; }).map(function (u) { return u.text; }); };   // said to the end
Rig.prototype.minGap = function () {
  var g = Infinity, i, a;
  for (i = 1; i < this.log.length; i++) { a = this.log[i - 1]; g = Math.min(g, this.log[i].start - (a.end != null ? a.end : a.cut != null ? a.cut : a.start + a.dur)); }
  return g;
};
function L(text, pri, key, ttl, more) { var l = { text: text, pri: pri, key: key, ttlMs: ttl || 20000 }; return more ? Object.assign(l, more) : l; }

// ---------- a fake window.speechSynthesis ----------
function FakeSynth() { this.voices = []; this.listeners = {}; this.speaking = false; this.pending = false; this.paused = false;
  this.spoken = []; this.current = null; this.cancels = 0; this.resumes = 0; this.overlaps = 0; this.failNext = 0; this.errorOnCancel = false; }
FakeSynth.prototype.getVoices = function () { return this.voices; };
FakeSynth.prototype.addEventListener = function (n, f) { (this.listeners[n] = this.listeners[n] || []).push(f); };
FakeSynth.prototype.emit = function (n) { (this.listeners[n] || []).forEach(function (f) { f({ type: n }); }); if (typeof this['on' + n] === 'function') this['on' + n]({ type: n }); };
FakeSynth.prototype.speak = function (u) {
  if (this.failNext > 0) { this.failNext--; throw new Error('synth.speak failed'); }
  if (this.current) this.overlaps++;
  this.current = u; this.spoken.push(u); if (typeof this.speaking === 'boolean') this.speaking = true;
};
FakeSynth.prototype.cancel = function () {
  var u = this.current;
  this.cancels++; this.current = null; if (typeof this.speaking === 'boolean') this.speaking = false;
  if (u && this.errorOnCancel && u.onerror) u.onerror({ error: 'interrupted' });
};
FakeSynth.prototype.resume = function () { this.resumes++; this.paused = false; };
FakeSynth.prototype.finish = function (how) {       // 'end', 'error', or 'silent' (the engine stops and tells nobody)
  var u = this.current;
  this.current = null; if (typeof this.speaking === 'boolean') this.speaking = false;
  if (u && how === 'end' && u.onend) u.onend({});
  if (u && how === 'error' && u.onerror) u.onerror({ error: 'synthesis-failed' });
  return u;
};
function FakeUtterance(text) { this.text = text; }
function synthRig(setup) {
  var r = { t: 0, synth: new FakeSynth(), doc: { hidden: false, fns: [], addEventListener: function (n, f) { if (n === 'visibilitychange') this.fns.push(f); } } };
  if (setup) setup(r.synth);
  r.v = VOICE.create({ now: function () { return r.t; }, random: zero, synth: r.synth, Utterance: FakeUtterance, doc: r.doc });
  r.run = function (ms) { var end = r.t + ms; while (r.t < end) { r.t += 10; r.v.tick(); } return r; };
  r.visible = function (yes) { r.doc.hidden = !yes; r.doc.fns.forEach(function (f) { f({}); }); };
  r.said = function () { return r.synth.spoken.map(function (u) { return u.text; }); };
  return r;
}

// ---------- docs/LINES.md is written from the line library ----------
var TAIL_WHEN = {
  left: 'An enemy is out and the lead did not change hands',
  one: 'An enemy is out and one enemy is left',
  none: 'The last enemy is out',
  duel: 'One player is left on each team',
  up: 'You were level or behind, and now you are ahead',
  even: 'The teams are level again',
  down: 'You were level or ahead, and now you are behind',
  stillup: 'A teammate is out and you are still ahead',
  stilldown: 'A teammate is out and you were already behind',
  lastone: 'A teammate is out and only you are left',
  matchup: 'Anything else (two changes at once)'
};
// What goes in the slots for the "for example" column of the table.
var SAMPLE = { enemy: 'their snake two', ENEMY: 'THEIR S2', cover: 'dorito one', COVER: 'D1', where: 'on the snake side', open: '', count: 'That leaves two.', COUNT: '2 LEFT',
  matchup: 'three on two', us: 'three', them: 'two', n: 'two', N: '2', sides: 'one snake side, one dorito side', fifty: 'snake fifty', FIFTY: 'S50',
  age: 'Twenty seconds.', time: 'thirty seconds', TIME: '0:30' };
var SAMPLE_FOR = { mate_down: { count: 'Still up, three on two.', COUNT: '3 V 2' }, mates_down: { count: 'You are down, two on three.', COUNT: '2 V 3' },
  count_fix: { COUNT: '3 V 2' }, link_back: { COUNT: '3 V 2' }, point_start: { matchup: 'five on five', COUNT: '5 V 5' }, hype_run: { n: 'three', N: '3' } };
function sample(tpl, id) {
  return String(tpl).replace(/\{(\w+)\}/g, function (_, k) { var o = SAMPLE_FOR[id]; return o && o[k] != null ? o[k] : SAMPLE[k] != null ? SAMPLE[k] : ''; });
}
function linesDoc(V) {
  var Ls = V.LINES, R = V.RULES, o = [], id, k;
  var groups = [
    [0, 'Danger lines', 'Said before anything else. A danger line cuts into whatever Jarvis is saying. The first words are always the place, and they are the same every time, so you know the call from its first second.'],
    [1, 'IGL lines', 'What to do, or what to assume. They go before the announcer and cut into hype. Anything that rests on old or heard-only information says so.'],
    [2, 'Announcer: what just happened', 'Event calls. An elimination call always ends with the new count.'],
    [3, 'Announcer: hype', 'Full mode only, and only on these real events. One hype line per event at most. It is never said over a danger or IGL line, and it is dropped if one came in between.']
  ];
  function cell(s) { return String(s).replace(/\|/g, '/'); }
  o.push('# What Jarvis says: every line (web HUD v0.4)');
  o.push('');
  o.push('Jarvis is one voice with two jobs. As your **IGL** it tells you what to do, calmly and in few words. As the');
  o.push('**announcer** it tells you what just happened, and hypes you up when something real happened.');
  o.push('');
  o.push('This file lists every line Jarvis says by itself, each wording of it (it never uses the same wording twice in a');
  o.push('row), when it is said and how urgent it is. The answers to your questions ("Jarvis, who\'s left?") and the');
  o.push('confirmations of your own callouts are not here: the callouts module writes those.');
  o.push('');
  o.push('**Status: written and checked on a computer only. Nobody has heard these through the glasses yet.** The voice itself');
  o.push('is whichever voice the glasses have; this file is about the words.');
  o.push('');
  o.push('## How to change a line');
  o.push('');
  o.push('1. Mark up this file any way you like and hand it back, or just say what you want changed.');
  o.push('2. The words live in one block near the top of `public/voice.js` called `LINES`: one entry per row here, same');
  o.push('   names, same order. Change the text between the quotes there.');
  o.push('3. Run `node tests/test_voice.js --write-lines` to write this file again, then `node tests/test_voice.js`.');
  o.push('   The checks fail while this file and `voice.js` say different things.');
  o.push('');
  o.push('What the checks ask of any new wording: short common words; numbers as words ("two", never "2"); only letters,');
  o.push('spaces and `, . \' ! ?`; at most 16 words a line, 12 a sentence and 8 between two pauses; the place first, then');
  o.push('what is happening; for the lens at most 3 words (a place like THEIR S50 or a count like 3 V 2 is one word) and at most');
  o.push(R.SHOW_MAX + ' characters, only `A-Z 0-9 - ? + · … : \'` and spaces; nothing copied from a game;');
  o.push('and **no sentence that the callout parser would take as a callout** (next section).');
  o.push('');
  o.push('## Jarvis must never sound like a callout');
  o.push('');
  o.push('The glasses\' microphones hear Jarvis as well as you. Whatever they hear goes to the callout parser');
  o.push('(`public/callouts.js`), which turns anything a player would shout into a mark or a count on the map. If Jarvis said');
  o.push('"Enemy down." on its own, the parser would take one more enemy off the count. So no sentence Jarvis says is a callout:');
  o.push('');
  o.push('- a place never stands alone: "Their snake two, shooting at you." is one sentence, never "Their snake two." and then the rest;');
  o.push('- "Enemy down", "Two left", "Three on two", "Snake side" never stand alone either: they are joined to words a player would');
  o.push('  not shout ("You are up, three on two.") or said another way ("That leaves two.", "on the snake side");');
  o.push('- a bunker to take is "Move to dorito one.", never "Cover, dorito one." ("dorito one" alone would be an enemy there).');
  o.push('');
  o.push('`node tests/test_voice.js echo` runs every line, every sentence and every run of sentences Jarvis can say, with the bunker');
  o.push('names of the template field, an odd test field, Maui and Sunol, through the parser (as written and as a speech recogniser');
  o.push('writes it, and right after you said "Jarvis") and fails on anything that is not "none". It cannot stop a recogniser that');
  o.push('cuts a line in the middle of a sentence, so the HUD should also not act on its microphone while Jarvis is speaking.');
  o.push('');
  o.push('## Maps that were never measured');
  o.push('');
  o.push('Maui and Sunol are traced from a video and a drone photo (`mapped: false` in `public/fields.js`). An open lane, the');
  o.push('bunker to take and "lane closed" come from the shapes on that map, so on those fields they are said as what the map says');
  o.push('(the `_map` lines: "map shows a lane on you", "Map says try dorito one"), never as certain. What was seen, the counts');
  o.push('and your callouts are said the same on every field.');
  o.push('');
  o.push('## Priorities and modes');
  o.push('');
  o.push('| Priority | Name | What it means |');
  o.push('|---|---|---|');
  o.push('| 0 | DANGER | Said first. Cuts into anything. |');
  o.push('| 1 | IGL | What to do. Goes before the announcer; cuts into hype. |');
  o.push('| 2 | EVENT | The announcer: what just happened. |');
  o.push('| 3 | HYPE | Full mode only. Never over a danger or IGL line. |');
  o.push('');
  o.push('**full** = everything. **tactical** = no hype. **silent** = Jarvis says nothing by itself (it still answers you).');
  o.push('');
  o.push('## Words that are filled in');
  o.push('');
  o.push('| In the tables | What is said | Example |');
  o.push('|---|---|---|');
  o.push('| `{enemy}` | Where an enemy is: the bunker name from the field layout. An enemy at one of YOUR bunkers is "your ...". No bunker near: "open field, snake side". | "their snake fifty" |');
  o.push('| `{cover}` | The nearest bunker that no known enemy can see | "dorito one" |');
  o.push('| `{where}` | Where an elimination happened (table below) | "on the snake side" |');
  o.push('| `{open}` | Said instead of `{where}` when that was your last marked player on that side (table below) | "Your snake side is open." |');
  o.push('| `{count}` | One of the count endings (table below) | "That leaves two." |');
  o.push('| `{matchup}` | Your players on their players; left out if the count is not known | "three on two" |');
  o.push('| `{us}` `{them}` `{n}` | A number, as a word | "three" |');
  o.push('| `{sides}` | How many on each side | "one snake side, two dorito side" |');
  o.push('| `{fifty}` | The fifty bunker they hold | "snake fifty" |');
  o.push('| `{age}` | How long, rounded down to five seconds; left out if nobody knows | "Twenty seconds." |');
  o.push('| `{time}` | Time left on the point clock | "thirty seconds" |');
  o.push('');
  o.push('The "for example" column shows the first wording with the slots filled in, and the "on the lens" column the text the');
  o.push('lens shows while that line is spoken (THEIR S2 is the enemy bunker, 2 LEFT or 3 V 2 the count).');
  groups.forEach(function (g) {
    o.push('');
    o.push('## ' + g[1] + ' (priority ' + g[0] + ')');
    o.push('');
    o.push(g[2]);
    o.push('');
    o.push('| Line | When it is said | What Jarvis says (each wording) | For example | On the lens | Stays fresh |');
    o.push('|---|---|---|---|---|---|');
    for (id in Ls) {
      if (Ls[id].pri !== g[0]) continue;
      o.push('| `' + id + '` | ' + cell(Ls[id].when) + ' | ' + Ls[id].say.map(function (s, i) { return (i + 1) + '. "' + cell(s) + '"'; }).join('<br>') +
        ' | "' + cell(V.clean(sample(Ls[id].say[0], id))) + '" | ' + cell(V.fit(sample(Ls[id].show, id))) + ' | ' + (Ls[id].ttl / 1000) + ' s |');
    }
  });
  o.push('');
  o.push('## Count endings: `{count}`');
  o.push('');
  o.push('| Ending | Said when | Words |');
  o.push('|---|---|---|');
  for (k in V.TAILS) o.push('| `' + k + '` | ' + (TAIL_WHEN[k] || '') + ' | "' + cell(V.TAILS[k]) + '" |');
  o.push('');
  o.push('## Where it happened: `{where}` and `{open}`');
  o.push('');
  o.push('| Side of the field | `{where}` | `{open}`: that was your only marked player on that side |');
  o.push('|---|---|---|');
  for (k in V.SIDES) o.push('| ' + k + ' | "' + cell(V.SIDES[k].where) + '" | "' + cell(V.SIDES[k].open) + '" |');
  o.push('');
  o.push('## Rules every line follows');
  o.push('');
  o.push('- No sentence is a callout (see above), and on a map that was never measured lanes and cover are what the map says.');
  o.push('- Only changes are said. Jarvis does not describe what is still true.');
  o.push('- One change of the game gives at most ' + R.MAX_PER_UPDATE + ' lines, the most urgent first.');
  o.push('- When the HUD opens, when the link comes back and when a new point begins, nothing that is already on the map is');
  o.push('  announced as if it just happened. (An open lane on you at that moment is still called: that is now, not history.)');
  o.push('- Nothing is said about a mark older than ' + (R.MARK_MS / 1000) + ' seconds as if it were current. "No eyes" lines always say how old.');
  o.push('- "No eyes" is said once per enemy, at ' + (R.LOST_MS / 1000) + ' seconds, never while a danger line is waiting, and at most one every ' + (R.LOST_SPACING_MS / 1000) + ' seconds.');
  o.push('  A "no eyes" line that is still waiting when that enemy is seen again is taken back, not said late.');
  o.push('- Your own callouts are not told back to you as news ("enemy seen", "moved", "shooting at you"): the confirmation');
  o.push('  of the callout already said it. What follows from them is still said: the cover to take, the new count.');
  o.push('- When enemies are marked faster than they can be said, the ones that had to wait are said together, by side.');
  o.push('- News about a bunker waits ' + (R.SETTLE_MS / 1000) + ' s before it is said: if a danger line about that bunker arrives in that time, it replaces it.');
  o.push('- Streak hype needs two enemy eliminations within ' + (R.STREAK_MS / 1000) + ' seconds.');
  o.push('- A lane you were told about is not called again while it comes and goes within ' + (R.LANE_MEMORY_MS / 1000) + ' seconds.');
  o.push('- Speaking: rate ' + R.RATE + ' (a little slower than normal), one line at a time, ' + R.GAP_MS + ' ms of silence between lines, the same news');
  o.push('  not twice within ' + (R.SAME_KEY_MS / 1000) + ' seconds, and a line is dropped if it is older than its "stays fresh" time when its turn comes.');
  o.push('- "Jarvis, repeat" says the last line again.');
  return o.join('\n') + '\n';
}
if (ARGS.indexOf('--write-lines') >= 0) {
  fs.writeFileSync(LINES_MD, linesDoc(VOICE));
  console.log('wrote ' + LINES_MD);
  process.exit(0);
}

// ---------- tests/fixtures/voice-queue.json: the speaking queue, case by case, for this file and for a Swift port ----------
var QUEUE_ABOUT = {
  what: 'Cases for the speaking queue of public/voice.js (VOICE.create, say, update, tick, repeat, stop, mode). Each case starts a new voice, feeds it timed steps on a fake clock and lists what the speaker was asked to say and when, what was cut, what say() refused and what was accepted but never spoken. A port of voice.js passes when it gives every case\'s "expect" exactly.',
  made: 'node tests/test_voice.js --write-queue (inputs from tests/voice_queue_cases.js, outputs from public/voice.js). Checked by: node tests/test_voice.js fixture.',
  voice: 'VOICE.create({ now: () => clock, random: () => case.random, speak, cancel }); then v.mode = case.mode. Defaults: random 0, mode "full", start 0.',
  replay: [
    'clock = case.start. Run the steps whose "at" equals the clock, in their order.',
    'Then, until the clock reaches case.until: clock += 10; (1) if the speaker is talking and clock >= its line\'s start + duration, it stops talking (end = clock) and, if speaker.ends is "onend", calls the onend function it was given; (2) v.tick(); (3) run the steps whose "at" equals the clock, in their order.',
    'The speaker: speak(text, opts) throws if text is in speaker.throwsOn; otherwise it starts talking (it is an overlap if it was still talking), takes duration = text.length * speaker.msPerChar + speaker.msExtra, and returns that duration if speaker.ends is "returns" (else nothing). cancel() counts a cancel and, if it is talking, stops (end = clock, cut = true).',
    'speaker.ends: "onend" (calls opts.onend when done), "never" (just goes quiet), "returns" (goes quiet; speak() returned its length). Defaults: msPerChar 60, msExtra 300, ends "onend", throwsOn [].',
    'With "never", the voice gives up on a line at start + estMs * 2 + 1500 and cancels it; estMs(text, 0.95) = round((length * 65 + stops * 280 + commas * 140) / 0.95 + 250), stops = count of . ! ?, commas = count of ,.'
  ],
  steps: {
    say: 'v.say(step.say) or, when step.pri is given, v.say(step.say, step.pri). Its result goes to expect.accepted.',
    update: 'lines = v.update(prev, step.update.cur, ctx), prev = the cur of the update step before in this case (null for the first), ctx = step.update.ctx plus F (field.js with its template field) and now = clock. The lines go to expect.updates as "id: text"; then the first step.update.queue of them (all if not given) are passed to v.say(line), each result to expect.accepted.',
    mode: 'v.mode = step.mode', stop: 'v.stop()', reset: 'v.reset()', wake: 'v.wake()',
    repeat: 'v.repeat(); its result goes to expect.accepted.',
    probe: 'expect.probes gets { at, speaking: v.speaking, last: v.last ? v.last.text : null, show: v.last ? v.last.show : null }.'
  },
  expect: {
    spoken: 'Every speak() call, in order: { at, text, pri, end (when the speaker stopped; null if still talking at the end), cut (true if cancel() stopped it) }.',
    accepted: 'What every say() and repeat() returned, in order (update steps included).',
    dropped: 'The text of every accepted line that never started. Each start answers the latest line accepted at or before it, not answered yet, with the same key (a start with no key: the same text). So a newer wording that replaced an older one in the queue answers the start, and the older one is dropped; a line merged into another ("Two enemies seen, ...") counts as dropped.',
    cancels: 'How many times cancel() was called.', overlaps: 'How many times speak() was called while the speaker was still talking (always 0).',
    updates: 'The lines each update step returned, "id: text".', probes: 'See steps.probe.'
  }
};
function replayQueue(c, V) {
  var clock = c.start || 0, spk = c.speaker || {}, per = spk.msPerChar != null ? spk.msPerChar : 60, extra = spk.msExtra != null ? spk.msExtra : 300;
  var ends = spk.ends || 'onend', throwsOn = spk.throwsOn || [], talking = null, prev = null, Fq = null, i, si = 0;
  var out = { spoken: [], accepted: [], dropped: [], cancels: 0, overlaps: 0, updates: [], probes: [] }, calls = [], starts = [];
  var v = V.create({ now: function () { return clock; }, random: function () { return c.random || 0; },
    speak: function (text, o) {
      var rec, dur = text.length * per + extra;
      if (throwsOn.indexOf(text) >= 0) throw new Error('the fake speaker refuses this line');
      if (talking) out.overlaps++;
      rec = { at: clock, text: text, pri: o.pri, end: null, cut: false };
      out.spoken.push(rec);
      starts.push({ at: clock, key: o.line && o.line.key != null ? String(o.line.key) : null, text: text });
      talking = { rec: rec, until: clock + dur, onend: o.onend };
      return ends === 'returns' ? dur : undefined;
    },
    cancel: function () { out.cancels++; if (talking) { talking.rec.end = clock; talking.rec.cut = true; talking = null; } } });
  v.mode = c.mode || 'full';
  function keyOf(x) { return x && typeof x === 'object' && x.key != null && x.key !== '' ? String(x.key) : null; }
  function said(x, ok) { out.accepted.push(ok); if (ok) calls.push({ at: clock, key: keyOf(x), text: V.clean(x && typeof x === 'object' ? x.text : x) }); }
  function run(st) {
    var lines, ctx, k, n;
    if (st.say !== undefined) said(st.say, st.pri == null ? v.say(st.say) : v.say(st.say, st.pri));
    else if (st.update) {
      if (!Fq) Fq = loadField();
      ctx = {}; for (k in st.update.ctx || {}) ctx[k] = st.update.ctx[k];
      ctx.F = Fq; ctx.now = clock;
      lines = v.update(prev, st.update.cur, ctx); prev = st.update.cur;
      out.updates.push(lines.map(function (l) { return l.id + ': ' + l.text; }));
      n = st.update.queue != null ? st.update.queue : lines.length;
      lines.slice(0, n).forEach(function (l) { said(l, v.say(l)); });
    }
    else if (st.mode) v.mode = st.mode;
    else if (st.stop) v.stop();
    else if (st.reset) v.reset();
    else if (st.wake) v.wake();
    else if (st.repeat) said(v.last, v.repeat());
    else if (st.probe) out.probes.push({ at: clock, speaking: v.speaking, last: v.last ? v.last.text : null, show: v.last && v.last.show != null ? v.last.show : null });
  }
  function due() { while (si < c.steps.length && c.steps[si].at <= clock) run(c.steps[si++]); }
  due();
  while (clock < c.until) {
    clock += 10;
    if (talking && clock >= talking.until) { var t = talking; talking = null; t.rec.end = clock; if (ends === 'onend' && typeof t.onend === 'function') t.onend(); }
    v.tick();
    due();
  }
  (function () {      // accepted but never started
    var used = calls.map(function () { return false; });
    starts.forEach(function (s) {
      for (i = calls.length - 1; i >= 0; i--) {
        if (used[i] || calls[i].at > s.at) continue;
        if (s.key != null ? calls[i].key === s.key : calls[i].key == null && calls[i].text === s.text) { used[i] = true; break; }
      }
    });
    calls.forEach(function (x, j) { if (!used[j]) out.dropped.push(x.text); });
  })();
  return out;
}
function queueCases() { delete require.cache[path.join(__dirname, 'voice_queue_cases.js')]; return require(path.join(__dirname, 'voice_queue_cases.js'))(loadField()); }
if (ARGS.indexOf('--write-queue') >= 0) {
  (function () {
    var cases = queueCases().map(function (c) {
      var o = { name: c.name, why: c.why }, k;
      for (k in c) if (k !== 'name' && k !== 'why') o[k] = c[k];
      o.expect = replayQueue(c, VOICE);
      return o;
    });
    if (!fs.existsSync(path.dirname(QUEUE_JSON))) fs.mkdirSync(path.dirname(QUEUE_JSON));
    fs.writeFileSync(QUEUE_JSON, JSON.stringify({ about: QUEUE_ABOUT, rules: { RATE: VOICE.RULES.RATE, GAP_MS: VOICE.RULES.GAP_MS, SAME_KEY_MS: VOICE.RULES.SAME_KEY_MS, TTL_BY_PRIORITY: VOICE.TTL }, cases: cases }, null, 1) + '\n');
    console.log('wrote ' + QUEUE_JSON + ' (' + cases.length + ' cases)');
  })();
  process.exit(0);
}

// =====================================================================================================================
section('load', function () {
  var src = fs.readFileSync(VOICE_FILE, 'utf8'), sb = { window: {} }, code;
  check('load: require() gives VOICE.create and VOICE.pickVoice', typeof VOICE.create === 'function' && typeof VOICE.pickVoice === 'function');
  vm.runInNewContext(src, sb);
  check('load: as a <script> (a window, no module) it sets window.VOICE and nothing else', !!sb.window.VOICE && typeof sb.window.VOICE.create === 'function' &&
    Object.keys(sb.window).join() === 'VOICE' && Object.keys(sb).join() === 'window', [Object.keys(sb.window), Object.keys(sb)]);
  var v = VOICE.create({});
  same('load: a new voice has the methods and fields of SPEC.md', [typeof v.update, typeof v.say, typeof v.tick, v.mode, v.last], ['function', 'function', 'function', 'full', null]);
  same('load: with no engine and no arguments at all nothing throws', (function () {
    try { var w = VOICE.create(); w.say('Hello.'); w.tick(); return [w.last && w.last.text, w.update(null, null, null), w.update()]; } catch (err) { return String(err); }
  })(), ['Hello.', [], []]);
  code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");
  check('load: plain JavaScript in the style of the other files (var and function: no let, const, arrows, classes, backticks)',
    !/=>|\blet\s|\bconst\s|\bclass\s|`/.test(code), (code.match(/=>|\blet\s|\bconst\s|\bclass\s|`/g) || []).slice(0, 5));
  check('load: no timers of its own (everything runs inside update, say and tick)', !/setTimeout|setInterval|requestAnimationFrame/.test(code));
});

// =====================================================================================================================
section('library', function () {
  var Ls = VOICE.LINES, id, badMeta = [], few = [], notFirst = [], banned = [], digits = [], k;
  var BANNED = ['double kill', 'triple kill', 'killing spree', 'rampage', 'unstoppable', 'godlike', 'first blood', 'on fire', 'tango down', 'guardian',
    'fight forever', 'dominating', 'headshot', 'monster kill', 'finish him', 'flawless', 'this is amazing', 'taken the lead', 'lost the lead', 'u a v', 'uav'];
  var alone = [];
  for (id in Ls) {
    if ([0, 1, 2, 3].indexOf(Ls[id].pri) < 0 || !(Ls[id].ttl >= 3000) || !Ls[id].when || !Ls[id].show || !Array.isArray(Ls[id].say)) badMeta.push(id);
    if (Ls[id].say.length < (Ls[id].pri === 3 ? 4 : 2)) few.push(id + ':' + Ls[id].say.length);
    Ls[id].say.forEach(function (s) {
      // the place comes first; only a "no eyes" line names the enemy nobody can see after saying so (the echo of a bare
      // place would refresh that enemy's mark as if it had just been called)
      if (s.indexOf('{enemy}') > 0 && !/^(No eyes on|Nobody sees) \{enemy\}/.test(s)) notFirst.push(id + ': ' + s);
      if (/\d/.test(s)) digits.push(id + ': ' + s);
      BANNED.forEach(function (b) { if (s.toLowerCase().indexOf(b) >= 0) banned.push(id + ': ' + s); });
      if (new Set(Ls[id].say).size !== Ls[id].say.length) badMeta.push(id + ' (a wording twice)');
      // a place, a bunker or a fifty alone as a sentence ("Their snake two.") is a callout when the microphone hears it
      if (/(^|[.!?] )\{(enemy|cover|fifty)\}[.!?]/.test(s) || /(^|[.!?] )\{(enemy|cover|fifty)\}, \{/.test(s) || /, \{cover\}[.!?]/.test(s)) alone.push(id + ': ' + s);
    });
  }
  check('library: every line has a priority, a ttl, a "when" and a lens form', badMeta.length === 0, badMeta);
  check('library: every danger line can wait for one long line ahead of it (7 s); nothing lives longer than 8 s', Object.keys(Ls).every(function (k2) { return Ls[k2].ttl <= 8000 && (Ls[k2].pri !== 0 || Ls[k2].ttl >= 7000); }));
  check('library: at least 2 wordings per line, at least 4 per hype line', few.length === 0, few);
  check('library: where first, then what: a line that names an enemy position starts with it (a "no eyes" line says "No eyes on" first)', notFirst.length === 0, notFirst);
  check('library: no wording leaves a place or a bunker alone as a sentence or after a comma ("Their snake two.", "Cover, dorito one.")', alone.length === 0, alone);
  check('library: every lens text is at most 3 words (a place or a count is one word, "·" is not a word)',
    Object.keys(Ls).every(function (k2) { return lensWords(Ls[k2].show) <= 3; }), Object.keys(Ls).filter(function (k2) { return lensWords(Ls[k2].show) > 3; }).map(function (k2) { return k2 + ': ' + Ls[k2].show; }));
  check('library: every line on an unmeasured map (*_map) has a plain twin, the same priority and life, and hedges ("map", "try", "maybe", "possible", "check")',
    Object.keys(Ls).filter(function (k2) { return /_map$/.test(k2); }).every(function (k2) {
      var twin = Ls[k2.replace(/_map$/, '')];
      return twin && twin.pri === Ls[k2].pri && twin.ttl === Ls[k2].ttl && Ls[k2].say.every(function (s) { return /\b(map|try|maybe|possible|check)\b/i.test(s) && !/open lane|move to|get to|no known lane|lane closed|you are clear/i.test(s); });
    }) && Object.keys(Ls).filter(function (k2) { return /_map$/.test(k2); }).length === 6);
  check('library: no digits in any wording', digits.length === 0, digits);
  check('library: no well-known game catchphrases, and no "U A V" spelled out', banned.length === 0, banned);
  same('library: numbers are spoken as words', [0, 1, 2, 5, 10, 11, 15, 20, 21, 45, 50, 99, 100, 120].map(VOICE.words),
    ['zero', 'one', 'two', 'five', 'ten', 'eleven', 'fifteen', 'twenty', 'twenty one', 'forty five', 'fifty', 'ninety nine', 'one hundred', 'one hundred twenty']);
  same('library: text is made safe for the engine (digits, symbols, spacing, capitals)',
    [VOICE.clean('3 left'), VOICE.clean('their S50 · 2v3 & go'), VOICE.clean('enemy down.  two left'), VOICE.clean('it\u2019s 1-on-1'), VOICE.clean('')],
    ['Three left', 'Their S fifty two v three and go', 'Enemy down. Two left', "It's one on one", '']);
  same('library: lens text is upper case and at most 28 characters', [VOICE.fit('open lane · their s50'), VOICE.fit('OPEN LANE · THEIR BIG BRICK 12'), VOICE.fit('NO EYES · THEIR ABCDEFGHIJ 12 · 20 S'), VOICE.fit('LINK BACK · ')].map(function (s) { return s + '|' + s.length; }),
    ['OPEN LANE · THEIR S50|21', 'OPEN LANE · BIG BRICK 12|24', 'NO EYES · ABCDEFGHIJ 12 · 2…|28', 'LINK BACK|9']);
  k = fs.existsSync(LINES_MD) ? fs.readFileSync(LINES_MD, 'utf8') : '';
  check('library: docs/LINES.md says exactly what voice.js says (rewrite it with --write-lines)', k === linesDoc(VOICE),
    k ? 'docs/LINES.md is out of date' : 'docs/LINES.md is missing');
  check('library: every count ending is explained in docs/LINES.md', Object.keys(VOICE.TAILS).every(function (t) { return !!TAIL_WHEN[t]; }));
});

// =====================================================================================================================
// Every line, every wording, with every bunker name of four fields: the template field, one with awkward names, and the
// real Maui and Sunol layouts. The danger lines are made twice: on a measured map and on one that never was (ctx.mapped
// false). Every line made here is kept (SWEEP.fields) for the self-echo and lens checks further down.
var SWEEP = null;
var ODD_NAMES = { name: 'Awkward names', width: 100, length: 140, pieces: [
  { type: 'snake', x: -40, y: 30, rot: 90 }, { type: 'snake', x: -40, y: 20, rot: 90 }, { type: 'snake', x: -40, y: 10, rot: 90 }, { type: 'snake', x: -40, y: 4, rot: 90 },
  { type: 'gbrick', x: 0, y: 0, mid: true }, { type: 'gbrick', x: 10, y: 30 }, { type: 'gbrick', x: -10, y: 44 },
  { type: 'can', x: 30, y: 50, label: 'X2' }, { type: 'can', x: 20, y: 60, label: 'ABCDEFGHIJ' }, { type: 'temple', x: 0, y: 55, label: 'BUNKER 77' },
  { type: 'dorito', x: 36, y: 40 }, { type: 'dorito', x: 38, y: 26 }, { type: 'dorito', x: 36, y: 12 }, { type: 'dorito', x: 37, y: 5 }, { type: 'dorito', x: 39, y: 60 }, { type: 'dorito', x: 41, y: 66 },
  { type: 'mdorito', x: 40, y: 0, mid: true }, { type: 'cake', x: -5, y: 20, label: 'A' }, { type: 'tree', x: 15, y: 15, label: '50' } ] };
function sweepField(f, maps) {
  var theirs = f.SPOTS.filter(function (s) { return s.side === 'them'; }), ours = f.SPOTS.filter(function (s) { return s.side === 'us'; });
  var R = [0.01, 0.11, 0.21, 0.31, 0.41, 0.51, 0.61, 0.71, 0.81, 0.91];
  function enemyAt(idn, s, seenAt, extra) { var p = { id: idn, team: 'them', x: s.x, y: s.y, spot: s.name, seenAt: seenAt }; return extra ? Object.assign(p, extra) : p; }
  f.SPOTS.forEach(function (s, si) {
    var cover = ours[si % ours.length].name, other = theirs[(si + 3) % theirs.length], T = T0;
    R.forEach(function (r) {
      var rnd = function () { return r; }, mk = function () { return VOICE.create({ now: function () { return T; }, random: rnd }); };
      var empty = state({ alive: { us: 3, them: 3 }, me: { x: 0, y: f.LENGTH / 2 - 3 } }), a, b, v, th = { lanes: [{ spot: s.name, fresh: true, ageSec: 0 }], alarm: s.name, cover: cover };
      // seen
      a = clone(empty); b = clone(empty); b.players = [enemyAt('e1', s, T)];
      U(mk(), a, b, { F: f, now: T });
      // seen by a callout only: nothing
      b = clone(empty); b.players = [enemyAt('e1', s, T, { src: 'call' })];
      if (U(mk(), a, b, { F: f, now: T }).length) faults.push(['a callout mark was announced as seen', s.name]);
      maps.forEach(function (mapped) {
        // shot, with and without a safe bunker
        a = clone(empty); a.players = [enemyAt('e1', s, T - 5000)]; b = clone(a); b.players[0].seenAt = T; b.shot = { id: 'e1', at: T };
        U(mk(), a, b, { F: f, now: T, threat: th, mapped: mapped });
        U(mk(), a, b, { F: f, now: T, threat: { lanes: th.lanes, alarm: s.name, cover: null }, mapped: mapped });
        // the shooter was called out by himself: only the cover
        b = clone(b); b.players[0].src = 'call';
        U(mk(), a, b, { F: f, now: T, threat: th, mapped: mapped });
        // open lane: seen, heard, with and without cover
        a = clone(empty); a.players = [enemyAt('e1', s, T - 100)]; b = clone(a);
        U(mk(), a, b, { F: f, now: T, threat: th, mapped: mapped });
        U(mk(), a, b, { F: f, now: T, threat: { lanes: th.lanes, alarm: s.name, cover: null }, mapped: mapped });
        a.players[0].src = 'call'; b = clone(a);
        U(mk(), a, b, { F: f, now: T, threat: th, mapped: mapped });
        U(mk(), a, b, { F: f, now: T, threat: { lanes: th.lanes, alarm: s.name, cover: null }, mapped: mapped });
      });
      // moved here from another bunker
      a = clone(empty); a.players = [enemyAt('e1', other, T - 4000)]; b = clone(empty); b.players = [enemyAt('e1', s, T)];
      U(mk(), a, b, { F: f, now: T });
      // not seen for 20 s, then seen again
      v = mk(); a = clone(empty); a.players = [enemyAt('e1', s, T - 20050)];
      U(v, a, a, { F: f, now: T - 100 }); U(v, a, a, { F: f, now: T });
      b = clone(a); b.players[0].seenAt = T + 500; T += 600; U(v, a, b, { F: f, now: T }); T = T0;
      // the last enemy, seen here a moment ago (full, then tactical)
      a = clone(empty); a.alive = { us: 3, them: 2 }; a.players = [enemyAt('e1', s, T - 500), enemyAt('e2', other, T - 3000)];
      b = clone(a); b.alive = { us: 3, them: 1 }; b.players[1].out = true; b.players[1].outAt = T;
      U(mk(), a, b, { F: f, now: T });
      v = mk(); v.mode = 'tactical'; U(v, a, b, { F: f, now: T });
    });
  });
  // an enemy in the open (no bunker within 12 ft, the reach update() gives a name): "open field, snake side", on each side
  // of the field, in every kind of line that names where an enemy is
  (function () {
    var open = {}, x, y, cover = ours[0].name;
    for (y = -f.LENGTH / 2 + 8; y <= f.LENGTH / 2 - 8; y += 4) for (x = -f.WIDTH / 2 + 3; x <= f.WIDTH / 2 - 3; x += 4) {
      if (!open[f.sideOf(x)] && !f.nearestSpot(x, y, 12)) open[f.sideOf(x)] = { x: x, y: y };
    }
    Object.keys(open).forEach(function (side) {
      var o = open[side];
      [0.01, 0.51].forEach(function (r) {
        var T = T0, rnd = function () { return r; }, mk = function () { return VOICE.create({ now: function () { return T; }, random: rnd }); };
        var empty = state({ alive: { us: 3, them: 3 }, me: { x: 0, y: f.LENGTH / 2 - 3 } }), a, b, v;
        function inOpen(seenAt, extra) { var p = { id: 'e1', team: 'them', x: o.x, y: o.y, spot: '', seenAt: seenAt }; return extra ? Object.assign(p, extra) : p; }
        var th = { lanes: [{ spot: '', fresh: true, ageSec: 0 }], alarm: { x: o.x, y: o.y }, cover: cover };
        a = clone(empty); b = clone(empty); b.players = [inOpen(T)];
        U(mk(), a, b, { F: f, now: T });                                                          // seen
        a = clone(empty); a.players = [{ id: 'e1', team: 'them', x: theirs[0].x, y: theirs[0].y, spot: theirs[0].name, seenAt: T - 4000 }];
        U(mk(), a, b, { F: f, now: T });                                                          // moved there from a bunker
        [undefined, false].forEach(function (mapped) {
          a = clone(empty); a.players = [inOpen(T - 100)];
          U(mk(), a, a, { F: f, now: T, threat: th, mapped: mapped });                           // an open lane, with and without cover
          U(mk(), a, a, { F: f, now: T, threat: { lanes: th.lanes, alarm: th.alarm, cover: null }, mapped: mapped });
          a = clone(empty); a.players = [inOpen(T - 5000)]; b = clone(a); b.players[0].seenAt = T; b.shot = { id: 'e1', at: T };
          U(mk(), a, b, { F: f, now: T, threat: th, mapped: mapped });                           // a shot from there
        });
        v = mk(); a = clone(empty); a.players = [inOpen(T - 20050)];
        U(v, a, a, { F: f, now: T - 100 }); U(v, a, a, { F: f, now: T });                         // not seen for 20 s
        a = clone(empty); a.alive = { us: 3, them: 2 }; a.players = [inOpen(T - 500), { id: 'e2', team: 'them', x: theirs[1].x, y: theirs[1].y, spot: theirs[1].name, seenAt: T - 3000 }];
        b = clone(a); b.alive = { us: 3, them: 1 }; b.players[1].out = true; b.players[1].outAt = T;
        U(mk(), a, b, { F: f, now: T });                                                          // the last one, there (full, then tactical)
        v = mk(); v.mode = 'tactical'; U(v, a, b, { F: f, now: T });
      });
    });
  })();
  // eliminations with every head count from 0 to 10, on each side of the field
  [0.01, 0.21, 0.41, 0.61, 0.81].forEach(function (r) {
    var us, them, a, b, v, T = T0, rnd = function () { return r; }, sides = [theirs[0], theirs[theirs.length - 1], theirs[6 % theirs.length]];
    for (us = 0; us <= 10; us++) for (them = 0; them <= 10; them++) {
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ alive: { us: us, them: them + 1 }, players: [enemyAt('e1', sides[(us + them) % 3], T - 2000), { id: 't1', team: 'us', x: -30, y: 30, seenAt: T }, { id: 't2', team: 'us', x: 30, y: 30, seenAt: T }] });
      b = clone(a); b.alive.them = them; b.players[0].out = true; b.players[0].outAt = T;
      U(v, a, b, { F: f, now: T });
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ alive: { us: us + 1, them: them }, players: [{ id: 't1', team: 'us', x: -30, y: 30, seenAt: T }, { id: 't2', team: 'us', x: 30, y: 30, seenAt: T }, { id: 't3', team: 'us', x: 0, y: 30, seenAt: T }] });
      b = clone(a); b.alive.us = us; b.players[(us + them) % 3].out = true; b.players[(us + them) % 3].outAt = T;
      U(v, a, b, { F: f, now: T });
      // a teammate goes out where another one still is: the side is said
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ alive: { us: us + 1, them: them }, players: [{ id: 't1', team: 'us', x: -30, y: 30, seenAt: T }, { id: 't2', team: 'us', x: -32, y: 20, seenAt: T }] });
      b = clone(a); b.alive.us = us; b.players[0].out = true; b.players[0].outAt = T;
      U(v, a, b, { F: f, now: T });
      // two at once, then a correction
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ alive: { us: us + 2, them: them + 2 } }); b = state({ alive: { us: us + 2, them: them } });
      U(v, a, b, { F: f, now: T }); U(v, b, state({ alive: { us: us, them: them } }), { F: f, now: T + 100 });
      U(v, state({ alive: { us: us, them: them } }), state({ alive: { us: us + 1, them: them } }), { F: f, now: T + 200 });
      // a point starts with this count; the link drops and returns with it
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ alive: { us: us, them: them } }); b = clone(a); b.point = { startedAt: T, lengthSec: 180 };
      U(v, a, b, { F: f, now: T + 50 }); U(v, b, null, { F: f, now: T + 5000 }); U(v, null, b, { F: f, now: T + 9000 });
    }
  });
  // a streak, the clock, a sweep with 0 to 6 enemies, new enemies in a bunch, the spotter
  [0.01, 0.21, 0.31, 0.51, 0.61, 0.81].forEach(function (r) {
    var T = T0, rnd = function () { return r; }, v = VOICE.create({ now: function () { return T; }, random: rnd }), a, b, n, k;
    a = state({ alive: { us: 9, them: 9 } });
    for (n = 8; n >= 2; n--) { b = state({ alive: { us: 9, them: n } }); T += 3000; U(v, a, b, { F: f, now: T }); a = b; }
    v = VOICE.create({ now: function () { return T; }, random: rnd });
    a = state({ alive: { us: 3, them: 3 }, point: { startedAt: T - 115000, lengthSec: 180 } });
    U(v, null, a, { F: f, now: T });
    for (k = 0; k < 70; k++) { T += 1000; U(v, a, a, { F: f, now: T }); }
    for (n = 0; n <= 6; n++) {
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ alive: { us: 5, them: 7 }, players: theirs.slice(0, n).map(function (s, j) { return enemyAt('e' + j, s, T - 4000); }) });
      b = clone(a); b.players.forEach(function (p) { p.seenAt = T; }); b.uavUntil = T + 8000;
      U(v, a, b, { F: f, now: T });
      if (n >= 2) { v = VOICE.create({ now: function () { return T; }, random: rnd }); a = state({ alive: { us: 5, them: 7 } }); U(v, a, b, { F: f, now: T }); }
    }
    v = VOICE.create({ now: function () { return T; }, random: rnd });
    a = state({ alive: { us: 3, them: 3 }, shot: null }); b = clone(a); b.shot = { id: 'nobody', at: T };
    U(v, a, a, { F: f, now: T, spotterOn: true }); U(v, a, b, { F: f, now: T, spotterOn: true });
    U(v, b, b, { F: f, now: T + 100, spotterOn: false }); U(v, b, b, { F: f, now: T + 200, spotterOn: true });
    // two to four enemies reach 20 s unseen together: one line
    for (n = 2; n <= 4; n++) {
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ alive: { us: 5, them: 7 }, players: theirs.slice(0, n).map(function (s, j) { return enemyAt('e' + j, s, T - 19950); }) });
      U(v, a, a, { F: f, now: T }); U(v, a, a, { F: f, now: T + 100 });
    }
    // a lane that closes because the enemy is seen elsewhere
    maps.forEach(function (mapped) {
      v = VOICE.create({ now: function () { return T; }, random: rnd });
      a = state({ me: { x: 0, y: 60, spot: ours[0].name }, players: [enemyAt('e1', theirs[0], T)] });
      U(v, a, a, { F: f, now: T, threat: { lanes: [{ spot: theirs[0].name, fresh: true, ageSec: 0 }], alarm: theirs[0].name, cover: null }, mapped: mapped });
      b = clone(a); b.players = [enemyAt('e1', theirs[4], T + 1000, { src: 'call' })];
      U(v, a, b, { F: f, now: T + 1000, threat: { lanes: [], alarm: null, cover: null }, mapped: mapped });
    });
    // you are the last one; then they take the point
    v = VOICE.create({ now: function () { return T; }, random: rnd });
    a = state({ alive: { us: 2, them: 3 } }); b = state({ alive: { us: 1, them: 3 } });
    U(v, a, b, { F: f, now: T }); U(v, b, state({ alive: { us: 0, them: 3 } }), { F: f, now: T + 100 });
    v = VOICE.create({ now: function () { return T; }, random: rnd }); v.mode = 'tactical';
    U(v, state({ alive: { us: 2, them: 1 } }), state({ alive: { us: 2, them: 0 } }), { F: f, now: T });
  });
}
// Runs once; every section that needs what Jarvis can say asks for it here.
function sweep() {
  var list, before = faults.length, n0 = lineCount;
  if (SWEEP) return SWEEP;
  list = [{ name: 'the template field', F: F }, { name: 'a field with odd names', F: loadField(JSON.parse(JSON.stringify(ODD_NAMES))) }];
  REAL.forEach(function (r) { list.push({ name: r.id + ' (fields.js)', F: r.F, real: true }); });
  SWEEP = { fields: [], faults: null, lines: 0 };
  list.forEach(function (fd) {
    var bucket = { name: fd.name, F: fd.F, real: !!fd.real, lines: {}, unmapped: {} };   // text -> one line that said it
    SWEEP.fields.push(bucket);
    RECORD = function (l, ctx) { if (!bucket.lines[l.text]) bucket.lines[l.text] = l; if (ctx && ctx.mapped === false) bucket.unmapped[l.text] = l; };
    try { sweepField(fd.F, [undefined, false]); } finally { RECORD = null; }
  });
  SWEEP.faults = faults.slice(before);
  SWEEP.lines = lineCount - n0;
  return SWEEP;
}
section('sweep', function () {
  var S = sweep(), missing = [], id, i;
  for (id in VOICE.LINES) for (i = 0; i < VOICE.LINES[id].say.length; i++) if (!produced[id] || !produced[id][i]) missing.push(id + '#' + (i + 1));
  check('sweep: update() can reach every line and every wording of the library (' + Object.keys(VOICE.LINES).length + ' lines)', missing.length === 0, missing);
  check('sweep: the real fields are in the sweep (public/fields.js: ' + REAL.map(function (r) { return r.id; }).join(', ') + ')', REAL.length === 2, REAL.length);
  check('sweep: with every bunker name of ' + S.fields.length + ' fields (' + S.fields.map(function (b) { return b.name; }).join(', ') + '), measured or not, and every count 0 to 10, every line is sayable and fits the lens (' + S.lines + ' lines checked)',
    S.faults.length === 0, S.faults.slice(0, 4));
});

// =====================================================================================================================
section('firstload', function () {
  var g, busy, lines, v, a, b;
  busy = function (t) {
    return state({ alive: { us: 4, them: 3 }, point: { startedAt: t - 40000, lengthSec: 180 }, me: at('D2'), uavUntil: t + 5000, shot: { id: 'e1', at: t - 500 },
      players: [E('e1', 'their S2', t - 500), E('e2', 'their MT', t - 30000), E('e3', 'their D1', t), E('e4', 'their CAKE', t - 4000, { out: true, outAt: t - 1000 }),
        M('t1', 'S1', t), M('t4', 'DC', t - 3000, { out: true, outAt: t - 2000 })] });
  };
  g = new Game({ threat: 'real' });
  g.st = busy(g.t);
  same('first load: the HUD opens in the middle of a busy point (a shot, a sweep, an X, a lost enemy): update(null, state) says nothing', g.frame(), []);
  g = new Game({ threat: function () { return { lanes: [{ spot: 'their S2', fresh: true, ageSec: 0 }], alarm: 'their S2', cover: 'D1' }; } });
  g.st = busy(g.t);
  same('first load: ...also with an open lane on you at that moment: the first call says nothing', g.frame(), []);
  g.t += 33; lines = g.frame();
  same('first load: ...and the lane, which is open now, is called on the next frame', texts(lines), ['Their snake two, open lane on you. Move to dorito one.']);
  same('first load: ...once: the next 15 s of the same state add nothing', g.run(15000).take().slice(1), []);
  g = new Game({});
  same('first load: no state yet (waiting for the link): nothing', [g.frame(), g.run(1000).take()], [[], []]);
  g.st = busy(g.t);
  same('first load: the first state arrives after the wait: nothing', g.run(100).take(), []);
  g = new Game({}); g.spotterOn = false; g.st = busy(g.t);
  same('first load: a room with no spotter is not announced as "spotter gone"', g.run(3000).take(), []);
  // straight calls, no driver: the same state passed as prev and cur, with everything in ctx
  v = VOICE.create({ now: function () { return T0; }, random: zero }); a = busy(T0);
  same('first load: update(null, cur) then update(cur, cur) with no threat: nothing at all', [U(v, null, a, { F: F, now: T0, spotterOn: true }), U(v, a, a, { F: F, now: T0 + 33, spotterOn: true })], [[], []]);
  b = clone(a); b.alive.them = 2; out(b, 'e3', T0 + 50);
  same('first load: the first real change after loading is announced', texts(U(v, a, b, { F: F, now: T0 + 66, spotterOn: true })), ['Enemy down on the dorito side. That leaves two.', 'Good hit. Keep the pressure on.']);
  same('first load: nothing went wrong inside update()', v.errors, 0);
});

// =====================================================================================================================
section('quiet', function () {
  var g = new Game({}), i, n = 0, lane = 0, v, st, prev;
  g.st = state({ alive: { us: 5, them: 4 }, point: { startedAt: g.t - 20000, lengthSec: 300 },
    players: [E('e1', 'their S1', g.t), E('e2', 'their D2', g.t), E('e3', 'their HOME', g.t), M('t1', 'S2', g.t), M('t2', 'D1', g.t)] });
  g.frame();
  same('only changes: 15 s of one unchanged state at 10 frames a second: nothing', g.run(15000).take(), []);
  // a spotter who keeps tapping the same three enemies where they are, a new state object every time, for a minute
  for (i = 0; i < 60; i++) {
    if (i % 4 === 1) g.set(function (s, t) { find(s, 'e1').seenAt = t; });
    if (i % 4 === 2) g.set(function (s, t) { find(s, 'e2').seenAt = t; });
    if (i % 4 === 3) g.set(function (s, t) { find(s, 'e3').seenAt = t; find(s, 't1').seenAt = t; });
    n += g.run(1000).take().length;
  }
  same('only changes: a minute of the spotter re-tapping the same enemies in the same bunkers: nothing', n, 0);
  // the demo way: a brand new state object every frame, nothing different in it
  v = VOICE.create({ now: function () { return T0; }, random: zero }); prev = null; n = 0;
  for (i = 0; i < 300; i++) {
    st = state({ alive: { us: 5, them: 4 }, me: at('D2'), players: [E('e1', 'their S1', T0 + i * 33), M('t1', 'S2', T0 + i * 33)] });
    n += U(v, prev, st, { F: F, now: T0 + i * 33, spotterOn: true, threat: { lanes: [], alarm: null, cover: null } }).length; prev = st;
  }
  same('only changes: 300 frames with a new but equal state object each frame: nothing', n, 0);
  // an enemy with a lane on you, re-tapped every 8 s: the alarm comes and goes (3 s fresh), the lane is one fact
  g = new Game({ threat: 'real' });
  g.st = state({ alive: { us: 5, them: 4 }, me: at('D2'), players: [E('e1', 'their S2', g.t)] });
  g.frame();
  for (i = 0; i < 9; i++) { lane += g.run(8000).take().length; g.set(function (s, t) { find(s, 'e1').seenAt = t; }); }
  same('only changes: an open lane that flickers as the spotter re-taps the enemy (72 s) is called once', [lane, g.log[0] && g.log[0].id], [1, 'lane_cover']);
});

// =====================================================================================================================
section('demo', function () {
  var t = T0, v = VOICE.create({ now: function () { return t; }, random: zero }), prev = null, got = [], k, st, mode;
  function loop(vv, into, upto) {
    var p = null, kk, s, ls;
    for (kk = 0; kk <= upto; kk += 100) {
      t = T0 + kk; s = demoState(t, T0);
      ls = U(vv, p, s, { F: F, now: t, track: null, threat: threatOf(F, s, t), spotterOn: true }); p = s;
      ls.forEach(function (l) { into.push((kk / 1000).toFixed(1) + ' ' + l.id + ': ' + l.text); });
    }
  }
  loop(v, got, 70000);
  same('demo: the 32 s demo of hud.html, two loops and a bit, frame by frame: exactly these lines, in this order', got, [
    '0.1 lane_cover: Their snake two, open lane on you. Move to dorito one.',
    '10.0 shot_cover: Their snake two, shooting at you. Move to dorito one.',
    '14.0 lane_cover: Their snake fifty, open lane on you. Get to dorito one.',
    '14.4 enemy_lost: No eyes on their M T. Twenty seconds. Assume still there.',      // 0.4 s after the move: the lanes are given time to settle
    '19.0 uav: Sweep. Three seen, one snake side, one center, one dorito side.',
    '27.0 enemy_down: Enemy down in the center. That leaves two.',
    '27.0 hype_kill: Good hit. Keep the pressure on.',
    '32.1 lane_cover: Their snake two, open lane on you. Move to dorito one.',
    '42.0 shot_cover: Their snake two, firing at you. Get to dorito one.',
    '46.0 lane_cover: Their snake fifty, open lane on you. Get to dorito one.',
    '46.4 enemy_lost: Nobody sees their M T. Twenty seconds. Assume still there.',
    '51.0 uav: Full sweep. Three seen, one snake side, one center, one dorito side.',
    '59.0 enemy_down: They lost one in the center. That leaves two.',
    "59.0 hype_kill: That's how it's done. Stay on them.",
    '64.1 lane_cover: Their snake two, open lane on you. Move to dorito one.']);
  same('demo: nothing went wrong inside update()', v.errors, 0);
  mode = VOICE.create({ now: function () { return t; }, random: zero }); mode.mode = 'tactical'; got = [];
  loop(mode, got, 32000);
  same('demo: in tactical mode the same loop has no hype line, and everything else', got.map(function (s) { return s.split(' ')[1]; }),
    ['lane_cover:', 'shot_cover:', 'lane_cover:', 'enemy_lost:', 'uav:', 'enemy_down:']);
  mode = VOICE.create({ now: function () { return t; }, random: zero }); mode.mode = 'silent'; got = [];
  loop(mode, got, 64000);
  same('demo: in silent mode update() returns nothing for the whole demo', got, []);
  // end to end: update -> say -> tick with a speaker that takes real time to say each line
  var r = new Rig({}), p = null, heard;
  for (k = 0; k <= 40000; k += 10) {
    r.t = T0 + k;
    if (k % 30 === 0) {
      st = demoState(r.t, T0);
      U(r.v, p, st, { F: F, now: r.t, track: null, threat: threatOf(F, st, r.t), spotterOn: true }).forEach(function (l) { r.v.say(l); });
      p = st;
    }
    if (r.active && r.t >= r.active.start + r.active.dur) { st = r.active; r.active = null; st.end = r.t; st.o.onend(); }
    r.v.tick();
  }
  heard = r.log.map(function (u) { return ((u.start - T0) / 1000).toFixed(1) + ' ' + u.text; });
  same('demo, spoken: what actually comes out of the speaker in the first 40 s, and when', heard, [
    '0.0 Their snake two, open lane on you. Move to dorito one.',
    '10.0 Their snake two, shooting at you. Move to dorito one.',
    '15.0 Their snake fifty, open lane on you. Get to dorito one.',      // waited for the shot call to finish: danger does not cut danger
    '20.1 Sweep. Three seen, one snake side, one center, one dorito side.',
    '27.0 Enemy down in the center. That leaves two.',
    '31.1 Good hit. Keep the pressure on.',
    '32.4 Their snake two, open lane on you. Move to dorito one.']);        // cuts into the hype line (the demo starts over at 32 s)
  same('demo, spoken: the "no eyes" line of 14 s is never said: a danger line was speaking until the sweep found that enemy again', heard.filter(function (h) { return /No eyes|Not seen/.test(h); }), []);
  check('demo, spoken: never two lines at once, and at least 350 ms between lines', r.overlaps === 0 && r.minGap() >= 350, [r.overlaps, r.minGap()]);

  // the same demo the way the real HUD feeds it: the lanes are worked out every 250 ms, so they arrive after the state
  var lag = laggy(F, 250), said2 = []; v = VOICE.create({ now: function () { return t; }, random: zero }); prev = null; got = [];
  for (k = 0; k <= 32000; k += 30) {
    t = T0 + k; st = demoState(t, T0);
    U(v, prev, st, { F: F, now: t, track: null, threat: lag(st, t), spotterOn: true }).forEach(function (l) { got.push(Math.floor(k / 1000) + ' ' + l.id + ': ' + l.text); });
    prev = st;
  }
  same('demo, lanes arriving up to 250 ms late: the shot is called at once and the cover follows; "no eyes" waits for the lanes', got, [
    '0 lane_cover: Their snake two, open lane on you. Move to dorito one.',
    '10 shot: Their snake two, shooting at you.',
    '10 cover_go: Move to dorito one.',
    '14 enemy_fifty: They took the snake fifty.',
    '14 lane_cover: Their snake fifty, open lane on you. Get to dorito one.',
    '14 enemy_lost: No eyes on their M T. Twenty seconds. Assume still there.',
    '19 uav: Sweep. Three seen, one snake side, one center, one dorito side.',
    '27 enemy_down: Enemy down in the center. That leaves two.',
    '27 hype_kill: Good hit. Keep the pressure on.']);
  r = new Rig({}); lag = laggy(F, 250); p = null;
  for (k = 0; k <= 31900; k += 10) {
    r.t = T0 + k;
    if (k % 30 === 0) {
      st = demoState(r.t, T0);
      U(r.v, p, st, { F: F, now: r.t, track: null, threat: lag(st, r.t), spotterOn: true }).forEach(function (l) { said2.push(l.id); r.v.say(l); });
      p = st;
    }
    if (r.active && r.t >= r.active.start + r.active.dur) { st = r.active; r.active = null; st.end = r.t; st.o.onend(); }
    r.v.tick();
  }
  same('demo, late lanes: what update() offered to the queue (the fifty line is offered, "no eyes" is held back)', said2,
    ['lane_cover', 'shot', 'cover_go', 'enemy_fifty', 'lane_cover', 'uav', 'enemy_down', 'hype_kill']);
  same('demo, late lanes, spoken: "they took the snake fifty" never starts (the danger line about that bunker replaces it), "no eyes" is never said, nothing is cut',
    [r.log.map(function (u) { return Math.floor((u.start - T0) / 1000) + ' ' + u.text; }), r.cancels], [[
      '0 Their snake two, open lane on you. Move to dorito one.',
      '10 Their snake two, shooting at you.',
      '13 Move to dorito one.',
      '15 Their snake fifty, open lane on you. Get to dorito one.',
      '20 Sweep. Three seen, one snake side, one center, one dorito side.',
      '27 Enemy down in the center. That leaves two.',
      '31 Good hit. Keep the pressure on.'], 0]);
});

// =====================================================================================================================
section('games', function () {
  var g, v, a, b, c, lines, th, last;

  // ---- a whole point, 5 on 5, won ----
  g = new Game({});
  g.set(function (s) { s.alive = { us: 5, them: 5 }; });
  same('game 1: the HUD opens before the point: nothing', g.run(1000).texts(), []);
  same('game 1: the spotter starts the clock', g.step(function (s, t) { s.point = { startedAt: t, lengthSec: 180 }; }), ['Point is live, five on five.']);
  same('game 1: first enemy marked', g.step(function (s, t) { s.players.push(E('e1', 'their S1', t)); }, 1000), ['Their snake one, enemy seen.']);
  same('game 1: second enemy marked (another wording)', g.step(function (s, t) { s.players.push(E('e2', 'their D2', t)); }, 1000), ['Their dorito two, enemy spotted.']);
  same('game 1: third enemy marked', g.step(function (s, t) { s.players.push(E('e3', 'their HOME', t)); }, 3000), ['Their home, enemy seen.']);
  same('game 1: the snake player moves up to the fifty', g.step(function (s, t) { move(s, 'e1', 'their S50', t); }, 2000), ['They took the snake fifty.']);
  same('game 1: enemy out, 5 on 4: the call carries the new numbers, then hype', g.step(function (s, t) { out(s, 'e2', t); s.alive.them = 4; }, 8000),
    ['Enemy down on the dorito side. You are up, five on four.', 'Good hit. Keep the pressure on.']);
  same('game 1: 8 s later another one, 5 on 3: "three left", and streak hype', g.step(function (s, t) { out(s, 'e1', t); s.alive.them = 3; }, 5000),
    ['They lost one on the snake side. That leaves three.', 'Back to back! They are breaking.']);
  same('game 1: the enemy nobody has re-marked is brought up at 20 s, once', g.run(25000).texts(), ['No eyes on their home. Twenty seconds. Assume still there.']);
  same('game 1: teammate out, 4 on 3: no hype for that', g.step(function (s, t) { s.players.push(M('t1', 'S2', t, { out: true, outAt: t })); s.alive.us = 4; }, 2000),
    ['One teammate down on the snake side. Still up, four on three.']);
  same('game 1: teammate out, 3 on 3', g.step(function (s) { s.alive.us = 3; }, 2000), ['You lost a teammate. Even now, three on three.']);
  same('game 1: teammate out, 2 on 3', g.step(function (s) { s.alive.us = 2; }, 2000), ['One teammate down. You are down, two on three.']);
  same('game 1: enemy out, 2 on 2 (40 s after the last one: no streak)', g.step(function (s) { s.alive.them = 2; }, 4000),
    ['They lost one. Even now, two on two.', "That's how it's done. Stay on them."]);
  same('game 1: enemy out, 2 on 1: nobody has seen the last one', g.step(function (s) { s.alive.them = 1; }, 4000),
    ['One enemy down. That leaves one.', 'Their last player. Close it out.']);
  same('game 1: the last enemy is marked', g.step(function (s, t) { s.players.push(E('e4', 'their DC', t)); }, 3000), ['Their dorito corner, enemy spotted.']);
  same('game 1: the last enemy goes out: point won', g.step(function (s, t) { out(s, 'e4', t); s.alive.them = 0; }, 3000),
    ['Enemy down on the dorito side. None left.', "That's the point! All of them down."]);
  same('game 1: the spotter clears the board for the next point: nothing', g.step(function (s) { s.alive = { us: 5, them: 5 }; s.players = []; s.point = null; }, 5000), []);
  same('game 1: the next point starts', g.step(function (s, t) { s.point = { startedAt: t, lengthSec: 180 }; }), ['Game on, five on five.']);
  same('game 1: nothing went wrong inside update()', g.v.errors, 0);

  // ---- last one standing, then lost ----
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 2, them: 3 }; s.players = [M('t1', 'D1', t), E('e1', 'their S1', t), E('e2', 'their D1', t)]; }); g.run(500).take();
  same('game 2: teammate out and you are alone', g.step(function (s, t) { out(s, 't1', t); s.alive.us = 1; }, 4000),
    ['One teammate down on the dorito side. You are the last one, one on three.', "It's all you now. Make them work for it."]);
  same('game 2: you get one, 1 on 2', g.step(function (s, t) { out(s, 'e1', t); s.alive.them = 2; }, 25000), ['Enemy down on the snake side. That leaves two.', 'Good hit. Keep the pressure on.', 'No eyes on their dorito one. Twenty seconds. Assume still there.']);
  same('game 2: the spotter sees the other one again', g.step(function (s, t) { find(s, 'e2').seenAt = t; }, 2000), ['Their dorito one, seen again.']);
  same('game 2: and another, 1 on 1: the last one was seen 2 s ago, so the hype says where', g.step(function (s) { s.alive.them = 1; }, 3000),
    ['They lost one. Even now, one on one.', 'Their dorito one, their last one. Close it out.']);
  same('game 2: you are out: the point is theirs, and no hype', g.step(function (s) { s.alive.us = 0; }, 3000), ['Point lost. Your team is out.']);

  // ---- streaks ----
  function kills(gaps, start) {
    var gg = new Game({}), n = start, res = [];
    gg.set(function (s) { s.alive = { us: 9, them: n }; }); gg.run(200).take();
    gaps.forEach(function (ms) { gg.run(ms - 100); n--; gg.set(function (s) { s.alive.them = n; }); res.push(gg.run(100).ids()[1]); });
    return res;
  }
  same('streak: two enemy eliminations 20 s apart are back to back; 20.1 s apart are not', [kills([1000, 20000], 9), kills([1000, 20100], 9)],
    [['hype_kill', 'hype_streak'], ['hype_kill', 'hype_kill']]);
  same('streak: each one within 20 s of the one before keeps it going: 2, then "three in a row", then four', kills([1000, 15000, 15000, 15000], 9),
    ['hype_kill', 'hype_streak', 'hype_run', 'hype_run']);
  g = new Game({}); g.set(function (s) { s.alive = { us: 9, them: 9 }; }); g.run(200);
  g.step(function (s) { s.alive.them = 8; }); g.step(function (s) { s.alive.them = 7; }, 3000); g.take();
  same('streak: the run is counted in words', [g.step(function (s) { s.alive.them = 6; }, 3000)[1], g.step(function (s) { s.alive.them = 5; })[1]],
    ['Three in a row! Their line is thin.', 'Four straight! Nobody is stopping this.']);
  g = new Game({}); g.set(function (s) { s.alive = { us: 9, them: 9 }; }); g.run(200);
  g.step(function (s) { s.alive.them = 8; }); g.step(function (s) { s.alive.us = 8; }, 5000);
  same('streak: a teammate going out in between does not break or make an enemy streak', g.step(function (s) { s.alive.them = 7; }).slice(1), ['Back to back! They are breaking.']);
  same('streak: two enemies in the very same moment', (function () { var q = new Game({}); q.set(function (s) { s.alive = { us: 5, them: 5 }; }); q.run(200); return q.step(function (s) { s.alive.them = 3; }); })(),
    ['Two enemies down. You are up, five on three.', 'Back to back! They are breaking.']);

  // ---- counts: corrections and resets ----
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 5, them: 5 }; s.players = [E('e1', 'their S1', t)]; }); g.run(200);
  g.step(function (s, t) { out(s, 'e1', t); s.alive.them = 4; });
  same('count: the spotter takes an elimination back', g.step(function (s) { find(s, 'e1').out = false; find(s, 'e1').outAt = 0; s.alive.them = 5; }), ['Correction, it is five on five.']);
  same('count: an enemy un-marked as out is not announced as a new enemy either', g.run(3000).texts(), []);
  g.step(function (s) { s.alive = { us: 3, them: 2 }; });
  same('count: counts that jump back up (the spotter sets up the next point) are not a correction and not news',
    [g.step(function (s) { s.alive = { us: 5, them: 5 }; }), g.step(function (s) { s.alive = { us: 5, them: 3 }; }).length, g.step(function (s) { s.alive = { us: 5, them: 5 }; })], [[], 2, []]);
  g = new Game({});
  g.set(function (s, t) { s.players = [E('e1', 'their S1', t), M('t1', 'D1', t)]; }); g.run(200);
  same('count: with no head count at all an elimination is still called, without numbers', g.step(function (s, t) { out(s, 'e1', t); }).concat(g.step(function (s, t) { out(s, 't1', t); })),
    ['Enemy down on the snake side.', 'Good hit. Keep the pressure on.', 'One teammate down on the dorito side.']);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 3, them: 3 }; s.players = [M('t1', 'S1', t), M('t2', 'D1', t), M('t3', 'D2', t)]; s.me = at('HOME'); }); g.run(200);
  same('count: the only marked teammate on a side goes out: "your snake side is open"', g.step(function (s, t) { out(s, 't1', t); s.alive.us = 2; }), ['One teammate down. Your snake side is open. You are down, two on three.']);
  same('count: a teammate goes out where another one still is: just the side', g.step(function (s, t) { out(s, 't2', t); s.alive.us = 1; }),
    ['You lost a teammate on the dorito side. You are the last one, one on three.', "It's all you now. Make them work for it."]);

  // ---- enemies seen and moving ----
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 5, them: 5 }; s.players = [E('e1', 'their S1', t), E('e2', 'their D1', t), E('e3', 'their HOME', t)]; }); g.run(200);
  same('moves: up the field', g.step(function (s, t) { move(s, 'e1', 'their S2', t); }), ['Their snake two, enemy moved up.']);
  same('moves: back', g.step(function (s, t) { move(s, 'e1', 'their S1', t); }), ['Their snake one, enemy fell back.']);
  same('moves: across at the same depth', g.step(function (s, t) { move(s, 'e3', 'their SC', t); }), ['Their snake corner, enemy moved over.']);
  same('moves: onto the fifty', g.step(function (s, t) { move(s, 'e2', 'their D50', t); }), ['They took the dorito fifty.']);
  same('moves: into YOUR half: the name says so', g.step(function (s, t) { move(s, 'e2', 'D3', t); }), ['Your dorito three, enemy pushed up.']);
  same('moves: a new enemy on the fifty', g.step(function (s, t) { s.players.push(E('e4', 'their CENTER', t)); }), ['They have the center.']);
  same('moves: two new enemies in one message are one line', g.step(function (s, t) { s.players.push(E('e5', 'their MT', t), E('e6', 'their DC', t)); }), ['Two enemies seen, one center, one dorito side.']);
  same('moves: the same enemy, same bunker, tapped again: nothing', g.step(function (s, t) { find(s, 'e5').seenAt = t; }), []);
  same('moves: a new id where an enemy already was (the camera lost and found him): nothing', g.step(function (s, t) { s.players = s.players.filter(function (p) { return p.id !== 'e6'; }); s.players.push(E('e9', 'their DC', t)); }), []);
  same('moves: an enemy in the open, between bunkers', g.step(function (s, t) { s.players.push({ id: 'e7', team: 'them', x: -30, y: -70, spot: '', seenAt: t }); }), ['Open field, snake side, enemy seen.']);
  same('moves: an enemy marked from a callout is not said back (the confirmation did that)', g.step(function (s, t) { s.players.push(E('c1', 'their CAKE', t, { src: 'call' })); }), []);
  same('moves: ...nor is a callout that moves a mark', g.step(function (s, t) { move(s, 'c1', 'their BRICK', t); }), []);
  same('moves: nothing went wrong inside update()', g.v.errors, 0);

  // ---- nothing about a mark older than 10 s as if it were current ----
  g = new Game({});
  g.set(function (s) { s.alive = { us: 3, them: 3 }; }); g.run(200);
  same('old marks: a mark that arrives already 12 s old is not announced as an enemy seen', g.step(function (s, t) { s.players.push(E('e1', 'their S1', t - 12000)); }), []);
  same('old marks: a 9 s old one still is', g.step(function (s, t) { s.players.push(E('e2', 'their D1', t - 9000)); }), ['Their dorito one, enemy seen.']);
  g.run(3000);
  same('old marks: a sweep counts only marks of the last 10 s... (the spotter re-stamps the live ones)', g.step(function (s, t) { find(s, 'e2').seenAt = t; s.uavUntil = t + 8000; }), ['Sweep. One seen, one dorito side.']);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 3, them: 2 }; s.players = [E('e1', 'their S1', t), E('e2', 'their D1', t - 11000)]; }); g.run(200);
  same('old marks: the last enemy was seen 11 s ago: the hype does not say where', g.step(function (s, t) { out(s, 'e1', t); s.alive.them = 1; }), ['Enemy down on the snake side. That leaves one.', 'Their last player. Close it out.']);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 3, them: 2 }; s.players = [E('e1', 'their S1', t), E('e2', 'their D1', t - 2000), E('e3', 'their HOME', t - 3000)]; }); g.run(200);
  same('old marks: one enemy left but two fresh marks on the map: we do not know which, so no place', g.step(function (s, t) { out(s, 'e1', t); s.alive.them = 1; }), ['Enemy down on the snake side. That leaves one.', 'Their last player. Close it out.']);

  // ---- danger: shots and lanes ----
  th = { on: null, cover: null, lanes: 0 };
  function threat() { var l = [], i; for (i = 0; i < th.lanes; i++) l.push({ spot: th.on || 'their S2', fresh: !!th.on, ageSec: 1 }); return { lanes: l, alarm: th.on, cover: th.cover }; }
  g = new Game({ threat: threat });
  g.set(function (s, t) { s.alive = { us: 5, them: 5 }; s.me = at('D2'); s.players = [E('e1', 'their S2', t), E('e2', 'their D1', t)]; }); g.run(200);
  th.on = 'their S2'; th.cover = 'D1'; th.lanes = 1;
  last = g.run(100).take()[0];
  same('danger: an open lane and a safe bunker: place, what, then one instruction', last && last.text, 'Their snake two, open lane on you. Move to dorito one.');
  same('danger: the line is priority 0 and carries its lens text, a key and a life of 7 s', (function () { var l = last; return [l.pri, l.show, l.key, l.ttlMs, l.id]; })(), [0, 'OPEN LANE · THEIR S2', 'lane:their S2', 7000, 'lane_cover']);
  th.on = null; th.cover = null;
  same('danger: the alarm ends because the sighting got old (the lane is still on the list): no "lane closed"', g.run(6000).texts(), []);
  th.on = 'their S2'; th.cover = 'D1';
  same('danger: the same enemy is tapped again 6 s later and the alarm returns: not called again', g.run(1000).texts(), []);
  th.on = null; th.lanes = 0;
  same('danger: the mark ages off the map: still no "lane closed" (old is not the same as safe)', g.run(8000).texts(), []);
  th.on = 'their S2'; th.cover = null; th.lanes = 1; g.run(15000).take();
  th.on = null; g.run(21000).take(); th.on = 'their S2';
  same('danger: 21 s without the alarm, then it is back: called again, and with no safe bunker "stay tight"', g.run(100).texts(), ['Their snake two, open lane on you. Stay tight.']);
  th.on = 'their D1'; th.cover = 'DC';
  same('danger: another enemy takes over the lane: a new call', g.run(100).texts(), ['Their dorito one, open lane on you. Get to dorito corner.']);
  th.on = null; th.lanes = 0;
  same('danger: that enemy is then seen at another bunker and no lane is left: "lane closed"', g.step(function (s, t) { move(s, 'e2', 'their D2', t); }), ['Lane closed. No known lane on you.', 'Their dorito two, enemy moved up.']);
  th.on = 'their S2'; th.cover = 'D1'; th.lanes = 1; g.run(100).take(); th.on = null; th.lanes = 0;
  same('danger: you change bunker and no lane is left: "lane closed" (after the lanes are worked out again)', g.step(function (s) { s.me = at('D1'); }, 500), ['You are clear. No known lane on you.']);
  th.on = 'their S2'; th.cover = 'DC'; th.lanes = 1; g.run(100).take(); th.on = null; th.lanes = 0;
  same('danger: the enemy with the lane goes out: the elimination call is enough', g.step(function (s, t) { out(s, 'e1', t); s.alive.them = 4; }), ['Enemy down on the snake side. You are up, five on four.', 'Good hit. Keep the pressure on.']);

  g = new Game({ threat: threat }); th.on = null; th.cover = null; th.lanes = 0;
  g.set(function (s, t) { s.alive = { us: 5, them: 5 }; s.me = at('D2'); s.players = [E('e1', 'their S2', t - 5000), E('e2', 'their D1', t - 5000), E('c1', 'their CAKE', t - 5000, { src: 'call' })]; }); g.run(200);
  th.on = 'their S2'; th.cover = 'D1'; th.lanes = 1;
  same('danger: a shot from the enemy that has the lane: one line, not two', g.step(function (s, t) { find(s, 'e1').seenAt = t; s.shot = { id: 'e1', at: t }; }), ['Their snake two, shooting at you. Move to dorito one.']);
  same('danger: ...and the lane on the same enemy is not called after it', g.run(2000).texts(), []);
  th.on = null; th.cover = null; th.lanes = 0;
  same('danger: a shot from an enemy with no lane on the map', g.step(function (s, t) { find(s, 'e2').seenAt = t; s.shot = { id: 'e2', at: t }; }), ['Their dorito one, shooting at you.']);
  th.on = 'their D1'; th.cover = 'DC'; th.lanes = 1;
  same('danger: the lanes catch up a moment later (the HUD works them out every 250 ms): only the instruction is added', g.run(200).texts(), ['Move to dorito corner.']);
  th.on = null; th.cover = null; th.lanes = 0; g.run(9000).take();
  same('danger: a shot from someone who is not on the map', g.step(function (s, t) { s.shot = { id: 'gone', at: t }; }), ['Shots at you. Shooter not seen.']);
  g.run(9000).take();
  same('danger: a shot report that arrives 4 s old is not called as happening now', g.step(function (s, t) { find(s, 'e1').seenAt = t; s.shot = { id: 'e1', at: t - 4000 }; }), []);
  g.run(9000).take(); th.on = 'their CAKE'; th.cover = 'DC'; th.lanes = 1;
  same('danger: a lane from an enemy only known from a callout is said as a maybe', g.step(function (s, t) { find(s, 'c1').seenAt = t; }), ['Their cake, by callout. Possible lane on you. Move to dorito corner.']);
  th.on = null; th.lanes = 0; g.run(25000).take();
  th.on = 'their CAKE'; th.cover = 'D1'; th.lanes = 1;
  same('danger: "I am pinned from the cake" (your own callout, a shot): only the cover is said back', g.step(function (s, t) { find(s, 'c1').seenAt = t; s.shot = { id: 'c1', at: t }; }), ['Get to dorito one.']);
  same('danger: nothing went wrong inside update()', g.v.errors, 0);

  // the v0.3 HUD passed objects (a player, a spot) where SPEC.md says spot names: both are understood
  v = VOICE.create({ now: function () { return T0; }, random: zero });
  a = state({ me: at('D2'), players: [E('e1', 'their S2', T0)] });
  U(v, null, a, { F: F, now: T0 });
  same('danger: threat.alarm and threat.cover as objects (the v0.3 HUD shape) work like spot names',
    texts(U(v, a, a, { F: F, now: T0 + 33, threat: { lanes: [{ p: a.players[0], fresh: true, d: 10 }], alarm: a.players[0], cover: { name: 'D1', x: 40, y: 55.5, d: 20 } } })),
    ['Their snake two, open lane on you. Move to dorito one.']);

  // ---- danger with other news: order and the two-line limit ----
  g = new Game({ threat: threat }); th.on = null; th.cover = null; th.lanes = 0;
  g.set(function (s, t) { s.alive = { us: 5, them: 5 }; s.me = at('D2'); s.players = [E('e1', 'their S2', t), E('e2', 'their D1', t), E('e3', 'their HOME', t)]; }); g.run(200);
  th.on = 'their S2'; th.cover = 'D1'; th.lanes = 1;
  lines = g.set(function (s, t) { out(s, 'e3', t); s.alive.them = 4; s.players.push(E('e4', 'their DC', t)); s.uavUntil = t + 8000; }).run(100).take();
  same('limit: an open lane, an elimination, a new enemy and a sweep in one message: two lines, danger first', [texts(lines), lines.map(function (l) { return l.pri; })],
    [['Their snake two, open lane on you. Move to dorito one.', 'Enemy down in the center. You are up, five on four.'], [0, 2]]);
  th.on = 'their D1'; th.cover = 'DC';
  lines = g.set(function (s, t) { find(s, 'e2').seenAt = t; move(s, 'e1', 'their S50', t); }).run(100).take();
  same('limit: a danger line that names a bunker replaces the "enemy moved" line about the same bunker, not about another', texts(lines),
    ['Their dorito one, open lane on you. Get to dorito corner.', 'They took the snake fifty.']);

  // ---- no eyes for 20 s ----
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('e1', 'their S1', t), E('e2', 'their D1', t - 4000)]; }); g.run(100);
  same('lost: nothing before 20 s', g.run(15800).texts(), []);
  same('lost: at 20 s, the place first, the age, and what to assume', g.run(200).texts(), ['No eyes on their dorito one. Twenty seconds. Assume still there.']);
  same('lost: the second enemy reaches 20 s 4 s later, but two such lines are at least 15 s apart', [g.run(14800).texts(), g.run(300).texts()],
    [[], ['Nobody sees their snake one. Thirty seconds. Assume still there.']]);
  g.run(4000);
  same('lost: the spotter marks that enemy again 4 s after the question: "seen again"', g.step(function (s, t) { find(s, 'e1').seenAt = t; }), ['Their snake one, seen again.']);
  same('lost: each is said once: in the next minute only the enemy that was seen and is lost again comes up', g.run(60000).texts(), ['No eyes on their snake one. Twenty seconds. Assume still there.']);
  same('lost: an enemy marked again long after the question is not announced (the map shows it)', g.step(function (s, t) { find(s, 'e2').seenAt = t; find(s, 'e1').seenAt = t; }), []);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 4 }; s.players = [E('e1', 'their S1', t), E('e2', 'their D1', t), E('e3', 'their HOME', t), E('e4', 'their CAKE', t - 5000)]; }); g.run(100);
  same('lost: several enemies reach 20 s together: one line for all of them, not one each',
    [g.run(14900).texts(), g.run(20000).texts(), g.run(30000).texts()],
    [['No eyes on their cake. Twenty seconds. Assume still there.'], ['No eyes on three enemies. Thirty seconds. Assume still there.'], []]);
  same('lost: after a line about several, one of them marked again is not announced', g.step(function (s, t) { find(s, 'e2').seenAt = t; }), []);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('e1', 'their S1', t - 30000), E('e2', 'their D1', t)]; }); g.run(100);
  same('lost: an enemy already unseen for 30 s when the HUD opens is not news', g.run(15000).texts(), []);
  same('lost: an enemy your team has pinned is not reported as lost (20 s), only after the pin', [g.step(function (s, t) { find(s, 'e2').pinnedAt = t; }, 19900), g.run(1000).texts()],
    [[], ['No eyes on their dorito one. Thirty five seconds. Assume still there.']]);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('e1', 'their S1', t), E('e2', 'their D1', t, { out: true, outAt: t })]; }); g.run(100);
  same('lost: an enemy who is out is never "lost"; when none are left nothing is asked', [g.run(19000).texts(), g.step(function (s) { s.alive.them = 0; }, 5000).slice(2)], [[], []]);
  g = new Game({ track: false });
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('e1', 'their S1', t)]; }); g.run(100);
  same('lost: with no ctx.lost and no ctx.track, update() works it out from the marks', g.run(20000).texts(), ['No eyes on their snake one. Twenty seconds. Assume still there.']);
  v = VOICE.create({ now: function () { return T0; }, random: zero });
  a = state({ alive: { us: 4, them: 3 }, players: [E('e1', 'their S1', T0)] });
  U(v, null, a, { F: F, now: T0 }); U(v, a, a, { F: F, now: T0 + 19000, track: { enemies: { e1: { spot: 'their S1', x: -51.4, y: -25, lastAt: T0, src: 'spot', pinnedUntil: 0, out: false } } } });
  same('lost: with ctx.track but no ctx.lost, Jarvis\' memory decides (and gives the age)',
    texts(U(v, a, a, { F: F, now: T0 + 31000, track: { enemies: { e1: { spot: 'their S2', x: -51.4, y: -15, lastAt: T0 + 5000, src: 'call', pinnedUntil: 0, out: false } } } })),
    ['No eyes on their snake two. Twenty five seconds. Assume still there.']);
  v = VOICE.create({ now: function () { return T0; }, random: zero });
  a = state({ alive: { us: 4, them: 3 }, players: [E('e1', 'their S1', T0), E('e2', 'their D1', T0, { out: true, outAt: T0 }), { id: 'e3', team: 'them', x: 0, y: -62, spot: 'their HOME' }] });
  U(v, null, a, { F: F, now: T0, lost: {} }); U(v, a, a, { F: F, now: T0 + 100, lost: {} });
  same('lost: ctx.lost naming an enemy who is out, or one nobody knows, gives nothing; a mark with no time is "for a while"',
    [texts(U(v, a, a, { F: F, now: T0 + 5000, lost: { e2: true, ghost: true } })), texts(U(v, a, a, { F: F, now: T0 + 6000, lost: { e3: true } }))],
    [[], ['No eyes on their home. Assume still there.']]);
  // the camera loses a player and finds him again under a new id: one enemy, one place, not two stories
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('c1', 'their S1', t, { src: 'cam' })]; }); g.run(12000);
  same('ids: a new id at a bunker whose old mark has gone stale is the same enemy: not announced as seen', g.step(function (s, t) { s.players.push(E('c2', 'their S1', t, { src: 'cam' })); }), []);
  same('ids: ...and the old id reaching 20 s is not "lost" while the new mark holds the bunker', g.run(12000).texts(), []);
  same('ids: when the new mark is 20 s old too, the bunker is asked about once, not once per id', g.run(9000).texts(), ['No eyes on their snake one. Twenty seconds. Assume still there.']);
  same('ids: a third id at that bunker is "seen again", by place', g.step(function (s, t) { s.players.push(E('c3', 'their S1', t, { src: 'cam' })); }), ['Their snake one, seen again.']);
  same('ids: an enemy that moved away leaves its old bunker empty: a new mark there is a new enemy',
    [g.step(function (s, t) { move(s, 'c3', 'their S2', t); }), g.step(function (s, t) { s.players = s.players.filter(function (p) { return p.id === 'c3'; }); s.players.push(E('c4', 'their S1', t, { src: 'cam' })); })],
    [['Their snake two, enemy moved up.'], ['Their snake one, enemy seen.']]);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('e1', 'their S1', t)]; }); g.run(500);
  same('ids: a mark that is removed and put back under a new id 5 s later is not a new enemy', [g.step(function (s) { s.players = []; }, 5000), g.step(function (s, t) { s.players = [E('e2', 'their S1', t)]; })], [[], []]);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('k1', 'their D2', t, { src: 'call' })]; }); g.run(500);
  same('ids: a bunker you called out yourself and the spotter then marks (a new id) is not announced as a new enemy', g.step(function (s, t) { s.players.push(E('e1', 'their D2', t)); }), []);
  same('ids: the bunker of an enemy who went out is empty: a new mark there is a new enemy',
    [g.step(function (s, t) { s.players = s.players.filter(function (p) { return p.id !== 'k1'; }); out(s, 'e1', t); s.alive.them = 2; }).length, g.step(function (s, t) { s.players.push(E('e2', 'their D2', t)); })], [2, ['Their dorito two, enemy seen.']]);

  // never while a danger line is waiting or being spoken
  var r = new Rig({});
  a = state({ alive: { us: 4, them: 3 }, players: [E('e1', 'their S1', T0 - 19950)] });
  r.t = T0 - 100; U(r.v, null, a, { F: F, now: r.t });
  r.v.say({ text: 'Their dorito one, open lane on you. Move to dorito corner.', pri: 0, key: 'lane:x', ttlMs: 5000 });
  r.t = T0 + 100; lines = U(r.v, a, a, { F: F, now: r.t });
  r.run(1000); b = U(r.v, a, a, { F: F, now: r.t });
  r.run(6000); c = U(r.v, a, a, { F: F, now: r.t });
  same('lost: held back while a danger line is waiting or being spoken, said when it is over', [texts(lines), texts(b), texts(c)],
    [[], [], ['No eyes on their snake one. Twenty five seconds. Assume still there.']]);

  // ---- link and spotter ----
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('e1', 'their S1', t)]; }); g.run(1000);
  g.offline = true;
  same('link: lost: said once', g.run(100).texts(), ['Link lost. Map is off. Play what you see.']);
  same('link: ...and not again while it stays down for 30 s', g.run(30000).texts(), []);
  g.offline = false;
  same('link: back: said once, with the count; what changed meanwhile (an elimination, a new enemy) is not announced as if it just happened',
    g.step(function (s, t) { s.alive.them = 2; out(s, 'e1', t - 20000); s.players.push(E('e2', 'their D1', t - 1000)); }, 5000), ['Link is back, four on two.']);
  same('link: after that, changes are news again', g.step(function (s) { s.alive.them = 1; }), ['They lost one. That leaves one.', 'Their dorito one, their last one. Close it out.']);
  g.offline = true; g.run(100).take(); g.offline = false;
  same('link: a second loss and return use the other wordings', g.run(100).texts(), ['Signal is back, four on one.']);
  v = VOICE.create({ now: function () { return T0; }, random: zero }); a = state({ alive: { us: 2, them: 2 } });
  same('link: ctx.offline says it even if a state is passed; no state while ctx.offline is false is just "no game yet"',
    [texts(U(v, null, a, { F: F, now: T0 })), texts(U(v, a, a, { F: F, now: T0 + 100, offline: true })), texts(U(v, a, a, { F: F, now: T0 + 200, offline: true })),
      texts(U(v, null, a, { F: F, now: T0 + 300, offline: false })), texts(U(v, a, null, { F: F, now: T0 + 400, offline: false })), texts(U(v, null, a, { F: F, now: T0 + 500, offline: false }))],
    [[], ['Link lost. Map is off. Play what you see.'], [], ['Link is back, two on two.'], [], []]);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 4, them: 3 }; s.players = [E('e1', 'their S1', t)]; }); g.run(1000);
  g.t += 60000; g.v.wake(); g.offline = true;        // the page was hidden for a minute: the HUD's last message is old, so it reports NO SIGNAL at first
  same('link: back from a hidden page the link gets 3 s to return: no "link lost" for the stale moment...', g.run(1000).texts(), []);
  g.offline = false;
  same('link: ...and when it returns, no "link is back" either, and what happened meanwhile is not announced', g.step(function (s) { s.alive.them = 1; }, 3000), []);
  g.t += 60000; g.v.wake(); g.offline = true;
  same('link: ...but if the link is really gone after those 3 s, it is said', [g.run(2900).texts(), g.run(200).texts()], [[], ['Link lost. Map is off. Play what you see.']]);
  g = new Game({});
  g.set(function (s) { s.alive = { us: 4, them: 3 }; }); g.run(1000);
  g.spotterOn = false;
  same('spotter: gone: said once', [g.run(100).texts(), g.run(30000).texts()], [['Spotter is off. Call what you see.'], []]);
  g.spotterOn = true;
  same('spotter: back: said once', [g.run(100).texts(), g.run(30000).texts()], [['Spotter is back.'], []]);
  g.spotterOn = false; g.run(100).take(); g.spotterOn = true;
  same('spotter: a second time, other wordings', [g.log[g.log.length - 1].text, g.run(100).texts()], ['No spotter now. Call what you see.', ['Spotter is on again.']]);

  // ---- the clock ----
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 3, them: 3 }; s.point = { startedAt: t - 115000, lengthSec: 180 }; }); g.run(100);
  same('clock: one minute, thirty seconds, ten seconds, time: once each, at the right moment', (g.run(70000), g.log.map(function (e) { return (e.t / 1000).toFixed(1) + ' ' + e.text; })),
    ['5.0 One minute left.', '35.0 Thirty seconds on the clock.', '55.0 Ten seconds left.', '65.0 Time is up. Point over.']);
  g = new Game({});
  g.set(function (s, t) { s.alive = { us: 3, them: 3 }; s.point = { startedAt: t - 170000, lengthSec: 180 }; }); g.run(100);
  same('clock: a HUD opened with 10 s left does not recite the calls it missed; a clock set long ago does not start talking', [g.run(5000).texts(), g.step(function (s, t) { s.point = { startedAt: t - 300000, lengthSec: 180 }; }, 5000)], [[], []]);
  g = new Game({});
  g.set(function (s) { s.alive = { us: 3, them: 3 }; }); g.run(100);
  same('clock: a point that was started 12 s ago (the message was late) is not announced as starting now', g.step(function (s, t) { s.point = { startedAt: t - 12000, lengthSec: 180 }; }, 1000), []);

  // ---- junk in, nothing out ----
  v = VOICE.create({ now: function () { return T0; }, random: zero });
  same('junk: update() with nonsense arguments returns an empty list and does not throw', (function () {
    try { return [v.update(5, 'x', 7), v.update(undefined, undefined, undefined), v.update({}, {}, {}), v.update({ players: 3 }, { players: [null, 4, {}], alive: 'no', shot: 9, point: 'x' }, { threat: 3, track: 4, lost: 5, F: 6 }), v.errors]; }
    catch (err) { return String(err); }
  })(), [[], [], [], [], 0]);
});

// =====================================================================================================================
// server.js moves every time in a message by (its clock - the sender's clock at sending), so the same moment arrives
// a little different in every message. A whole game must sound the same with and without that.
section('jitter', function () {
  function play(opt) {
    var g = new Game(opt), i;
    g.threat = function (st, t) { return threatOf(F, st, t); };
    g.set(function (s) { s.alive = { us: 5, them: 5 }; s.me = at('D2'); }); g.run(1000);
    g.step(function (s, t) { s.point = { startedAt: t, lengthSec: 180 }; }, 1000);
    g.step(function (s, t) { s.players.push(E('e1', 'their S1', t)); }, 1000);
    g.step(function (s, t) { s.players.push(E('e2', 'their D1', t)); }, 1000);
    g.step(function (s, t) { s.players.push(M('t1', 'S2', t)); }, 2000);                      // a message that changes nothing about the enemies
    g.step(function (s, t) { find(s, 'e1').seenAt = t; s.shot = { id: 'e1', at: t }; }, 500);
    for (i = 0; i < 6; i++) g.step(function (s, t) { find(s, 't1').seenAt = t; }, 500);       // six more messages while the shot is still current
    g.step(function (s, t) { s.uavUntil = t + 8000; find(s, 'e1').seenAt = t; find(s, 'e2').seenAt = t; }, 1000);
    for (i = 0; i < 5; i++) g.step(function (s, t) { find(s, 't1').seenAt = t; }, 1000);      // ...and five during the sweep
    g.step(function (s, t) { move(s, 'e1', 'their S2', t); }, 3000);
    g.step(function (s, t) { out(s, 'e2', t); s.alive.them = 4; }, 4000);
    for (i = 0; i < 12; i++) g.step(function (s, t) { find(s, 't1').seenAt = t; }, 2500);     // e1 is not marked again: 30 s of other messages
    g.step(function (s, t) { find(s, 'e1').seenAt = t; }, 3000);
    g.step(function (s, t) { out(s, 'e1', t); s.alive.them = 3; }, 3000);
    return g.log.map(function (e) { return e.text; });
  }
  var plain = play({}), a = play({ jitter: 11 }), b = play({ jitter: 12, jitterMs: 900 });
  same('jitter: the game with exact times says this', plain, [
    'Point is live, five on five.',
    'Their snake one, enemy seen.',
    'Their dorito one, enemy spotted.',
    'Their snake one, shooting at you.',
    'Sweep. Two seen, one snake side, one dorito side.',
    'Their snake two, open lane on you. Move to dorito one.',                       // he moved up into a lane on you: the danger line says where he is
    'Enemy down on the dorito side. You are up, five on four.', 'Good hit. Keep the pressure on.',
    'No eyes on their snake two. Twenty seconds. Assume still there.',
    'Their snake two, open lane on you. Get to dorito one.',                      // marked again 30 s later: the lane is news again
    'They lost one on the snake side. That leaves three.', "That's how it's done. Stay on them."]);
  same('jitter: every message re-timed by up to 0.4 s, as the server does: the same lines (no second "point is live", shot or sweep; no false "seen again")', a, plain);
  same('jitter: ...and by up to 0.9 s (a poor link): still the same lines', b, plain);
});

// =====================================================================================================================
section('modes', function () {
  var hype = 0, n = 0, g, script;
  script = function (mode) {
    var q = new Game({ mode: mode }), all;
    q.set(function (s, t) { s.alive = { us: 3, them: 3 }; s.players = [E('e1', 'their S1', t), E('e2', 'their D1', t), E('e3', 'their HOME', t), M('t1', 'S2', t)]; }); q.run(200);
    q.step(function (s, t) { out(s, 'e1', t); s.alive.them = 2; }, 2000);
    q.step(function (s, t) { find(s, 'e3').seenAt = t; out(s, 'e2', t); s.alive.them = 1; }, 2000);
    q.step(function (s, t) { out(s, 't1', t); s.alive.us = 2; }, 2000);
    q.step(function (s) { s.alive.us = 1; }, 2000);
    q.step(function (s, t) { out(s, 'e3', t); s.alive.them = 0; }, 2000);
    all = q.log.map(function (e) { return e.text; });
    return all;
  };
  same('modes: full: the announcer hypes each real event', script('full'), [
    'Enemy down on the snake side. You are up, three on two.', 'Good hit. Keep the pressure on.',
    'They lost one on the dorito side. That leaves one.', 'Their home, their last one. Close it out.',
    'One teammate down on the snake side. Still up, two on one.',
    'You lost a teammate. Even now, one on one.', "It's all you now. Make them work for it.",
    'Enemy down in the center. None left.', "That's the point! All of them down."]);
  same('modes: tactical: the same game with no hype; the place of the last enemy and "point over" are said plainly instead', script('tactical'), [
    'Enemy down on the snake side. You are up, three on two.',
    'They lost one on the dorito side. That leaves one.', 'Their home, last one is there.',
    'One teammate down on the snake side. Still up, two on one.',
    'You lost a teammate. Even now, one on one.',
    'Enemy down in the center. None left.', 'Point won. All enemies out.']);
  same('modes: silent: update() returns nothing at all', script('silent'), []);
  same('modes: an unknown mode behaves as full', script('loud').length, 9);
  // tactical: no priority-3 line ever, over a long random game
  g = new Game({ mode: 'tactical', random: lcg(7) });
  g.set(function (s) { s.alive = { us: 9, them: 9 }; }); g.run(200);
  for (n = 8; n >= 0; n--) g.step((function (k) { return function (s) { s.alive.them = k; }; })(n), 3000);
  hype = g.log.filter(function (e) { return /^hype/.test(e.id); }).length;
  same('modes: tactical: nine eliminations in a row and not one hype line', [hype, g.log.length], [0, 10]);
  // silent is not deaf: what happened while silent is not replayed, what is still true is said when the voice returns
  g = new Game({ mode: 'silent' });
  g.set(function (s) { s.alive = { us: 3, them: 3 }; }); g.run(200);
  g.step(function (s) { s.alive.them = 2; }, 1000); g.offline = true; g.run(5000);
  g.v.mode = 'full';
  same('modes: back from silent while the link is down: the elimination is not replayed, the lost link is said', g.run(200).texts(), ['Link lost. Map is off. Play what you see.']);
});

// =====================================================================================================================
section('variants', function () {
  var g = new Game({ random: lcg(42) }), n, i, by = {}, rep = [], unused = [], id, k, v, texts2 = [];
  g.set(function (s) { s.alive = { us: 50, them: 50 }; }); g.run(200);
  for (i = 0; i < 400; i++) {
    n = 50 - (i % 40);
    if (i % 40 === 0) { g.set(function (s) { s.alive = { us: 50, them: 50 }; s.point = null; }); g.run(100); g.step(function (s, t) { s.point = { startedAt: t, lengthSec: 600 }; }, 100); }
    g.step((function (k2) { return function (s) { s.alive.them = k2 - 1; }; })(n), 21000 * (i % 3 === 0 ? 1 : 0) + 100);
  }
  g.log.forEach(function (e) { (by[e.id] = by[e.id] || []).push(e.variant); });
  ['enemy_counted', 'hype_kill', 'hype_streak', 'hype_run', 'point_start'].forEach(function (lid) {
    var list = by[lid] || [], used = {};
    for (k = 1; k < list.length; k++) if (list[k] === list[k - 1]) rep.push(lid + ' wording ' + list[k] + ' twice running, at ' + k);
    list.forEach(function (t) { used[t] = true; });
    if (Object.keys(used).length !== VOICE.LINES[lid].say.length) unused.push(lid + ' used ' + Object.keys(used).length + ' of ' + VOICE.LINES[lid].say.length);
  });
  check('variants: over 400 eliminations no line uses the same wording twice in a row', rep.length === 0, rep.slice(0, 3));
  check('variants: ...and every wording of those lines gets used', unused.length === 0, unused);
  // a direct check of the picker for every line of the library, with three different random sources
  [lcg(1), function () { return 0.999999; }, function () { return 1; }, function () { return NaN; }, zero].forEach(function (rnd, ri) {
    v = VOICE.create({ now: function () { return T0; }, random: rnd });
    for (id in VOICE.LINES) {
      var last = -1, seen2 = {};
      for (i = 0; i < 60; i++) {
        k = v._pick(id, VOICE.LINES[id].say.length);
        if (k === last || !(k >= 0 && k < VOICE.LINES[id].say.length)) texts2.push(ri + ' ' + id + ' ' + k);
        last = k; seen2[k] = true;
      }
      if (ri === 0 && Object.keys(seen2).length !== VOICE.LINES[id].say.length) texts2.push('unused wording of ' + id);
    }
  });
  check('variants: the picker never repeats the previous wording, for every line, even with a broken random()', texts2.length === 0, texts2.slice(0, 4));
  // a line that update() offered but that lost its place to more urgent ones does not use up a wording
  g = new Game({ threat: function () { return { lanes: [{ spot: 'their S2', fresh: true, ageSec: 0 }], alarm: g.alarm, cover: 'D1' }; } });
  g.set(function (s, t) { s.alive = { us: 5, them: 5 }; s.me = at('D2'); s.players = [E('e1', 'their S2', t), E('e2', 'their D1', t)]; }); g.run(200);
  g.step(function (s) { s.alive.them = 4; });
  g.alarm = 'their S2';
  g.set(function (s, t) { s.alive.them = 3; s.shot = { id: 'e2', at: t }; find(s, 'e2').seenAt = t; }); g.run(100);
  g.run(30000); g.take();
  same('variants: a line cut by the two-line limit does not count as "the previous wording"', g.step(function (s) { s.alive.them = 2; }), ['One enemy down. That leaves two.', "That's how it's done. Stay on them."]);
});

// =====================================================================================================================
section('queue', function () {
  var r, v, ok, x;

  r = new Rig({});
  ['One.', 'Two.', 'Three.', 'Four.', 'Five.'].forEach(function (t) { r.v.say(t); });
  r.run(20000);
  same('queue: five lines queued at once are all said, in order', r.said(), ['One.', 'Two.', 'Three.', 'Four.', 'Five.']);
  check('queue: never two lines at once', r.overlaps === 0, r.overlaps);
  check('queue: at least 350 ms of silence between two lines (measured: ' + r.minGap() + ' ms)', r.minGap() >= 350, r.minGap());
  same('queue: the first line does not wait', r.log[0].start, 10);
  same('queue: the voice is asked for rate 0.95, pitch 1, volume 1 (and the rules are a 350 ms gap and 8 s for the same key)', [r.log[0].o.rate, r.log[0].o.pitch, r.log[0].o.volume, VOICE.RULES.GAP_MS, VOICE.RULES.SAME_KEY_MS], [0.95, 1, 1, 350, 8000]);

  r = new Rig({});
  r.v.say(L('Hype line.', 3, 'h')); r.v.say(L('Event line.', 2, 'e')); r.v.say(L('Second event.', 2, 'e2')); r.v.say(L('I G L line.', 1, 'i')); r.v.say(L('Danger line.', 0, 'd'));
  r.run(20000);
  same('queue: danger, then IGL, then events in the order they came, then hype', r.said(), ['Danger line.', 'I G L line.', 'Event line.', 'Second event.']);
  same('queue: ...and the hype line is dropped, because an IGL line was said after it was queued (hype never follows a tactical line it did not belong to)', r.said().indexOf('Hype line.'), -1);

  r = new Rig({});
  r.v.say(L('Enemy down on the snake side. That leaves two.', 2, 'e')); r.run(600);
  r.v.say(L('Their snake two, open lane on you. Move to dorito one.', 0, 'd')); r.run(20000);
  same('queue: a danger line cuts into an event line that is being spoken...', [r.log[0].cut, r.cancels, r.log[1].text, r.log[1].start - r.log[0].cut],
    [610, 1, 'Their snake two, open lane on you. Move to dorito one.', 350]);
  same('queue: ...and the event line is said again, whole, afterwards', r.heard(), ['Their snake two, open lane on you. Move to dorito one.', 'Enemy down on the snake side. That leaves two.']);
  check('queue: ...with no overlap and the gap kept on both sides of the cut', r.overlaps === 0 && r.minGap() >= 350, [r.overlaps, r.minGap()]);

  r = new Rig({});
  r.v.say(L('Good hit. Keep the pressure on.', 3, 'h')); r.run(600);
  r.v.say(L('Move to dorito one.', 0, 'd')); r.run(20000);
  same('queue: a danger line cuts into hype, and cut hype does not come back', [r.heard(), r.said().length], [['Move to dorito one.'], 2]);

  r = new Rig({});
  r.v.say(L('Good hit. Keep the pressure on.', 3, 'h')); r.run(600);
  r.v.say(L('Lane closed. No known lane on you.', 1, 'i')); r.run(20000);
  same('queue: an IGL line cuts into hype', [r.heard(), r.cancels], [['Lane closed. No known lane on you.'], 1]);

  r = new Rig({});
  r.v.say(L('Enemy down on the snake side. That leaves two.', 2, 'e')); r.run(600);
  r.v.say(L('Lane closed. No known lane on you.', 1, 'i')); r.run(20000);
  same('queue: an IGL line does not cut into an event line: it waits its turn', [r.heard(), r.cancels], [['Enemy down on the snake side. That leaves two.', 'Lane closed. No known lane on you.'], 0]);

  r = new Rig({});
  r.v.say(L('Their snake two, shooting at you.', 0, 'd1')); r.run(600);
  r.v.say(L('Their dorito one, open lane on you. Stay tight.', 0, 'd2')); r.run(20000);
  same('queue: a danger line does not cut into another danger line', [r.heard(), r.cancels], [['Their snake two, shooting at you.', 'Their dorito one, open lane on you. Stay tight.'], 0]);

  r = new Rig({});
  r.v.say(L('Their snake two, open lane on you. Move to dorito one.', 0, 'd')); r.v.say(L('Their home, enemy seen.', 2, 'e', 1000)); r.v.say(L('Enemy down. Two left.', 2, 'e2', 8000));
  r.run(20000);
  same('queue: a line that is stale when its turn comes is dropped (1 s of life behind a 4 s line); a line with 8 s is said', r.said(),
    ['Their snake two, open lane on you. Move to dorito one.', 'Enemy down. Two left.']);
  r = new Rig({});
  r.v.say('Their snake two, open lane on you. Move to dorito one.'); r.v.say({ text: 'Old news.', pri: 2, ttlMs: 500 }); r.v.say({ text: 'An answer.' });
  r.run(20000);
  same('queue: plain text and lines without a ttl get a default life by priority', r.said(), ['Their snake two, open lane on you. Move to dorito one.', 'An answer.']);

  r = new Rig({});
  same('queue: the same key is not queued twice within 8 s of being said', [r.v.say(L('Enemy, their snake one.', 2, 'seen:x')), (r.run(3000), r.v.say(L('Enemy, their snake one.', 2, 'seen:x'))), (r.run(4900), r.v.say(L('Enemy, their snake one.', 2, 'seen:x'))),
    (r.run(200), r.v.say(L('Enemy, their snake one.', 2, 'seen:x'))), (r.run(5000), r.said().length)], [true, false, false, true, 2]);
  r = new Rig({});
  r.v.say(L('First wording.', 2, 'k')); r.v.say(L('Other news.', 2, 'o')); r.v.say(L('Second wording.', 2, 'k')); r.run(20000);
  same('queue: the same key waiting twice is said once, in its newer wording, and keeps its place in the line', r.said(), ['Second wording.', 'Other news.']);
  r = new Rig({});
  r.v.say(L('Long line that is being spoken right now.', 2, 'k')); r.run(300);
  same('queue: the key of the line being spoken is refused', [r.v.say(L('Again.', 2, 'k')), (r.run(9000), r.said().length)], [false, 1]);
  r = new Rig({});
  r.v.say('Enemy, their snake one.'); r.v.say('Enemy, their snake one.'); r.run(9000);
  same('queue: plain text has no key: you called it twice, it is confirmed twice', r.said().length, 2);

  r = new Rig({ mute: true, dur: function () { return Infinity; } });
  r.v.say(L('This one never ends.', 2, 'a')); r.v.say(L('Next line.', 2, 'b', 60000)); r.run(30000);
  same('queue: an utterance that never ends (no "end" from the engine) is cancelled after a time worked out from its length, and the next line is said',
    [r.said(), r.cancels, r.overlaps, r.startOf(1) > 2000 && r.startOf(1) < 9000], [['This one never ends.', 'Next line.'], 2, 0, true]);
  r = new Rig({ mute: true });
  r.v.say(L('Short.', 2, 'a')); r.v.say(L('Next line.', 2, 'b', 60000)); r.run(30000);
  x = new Rig({ mute: true });
  x.v.say(L('A much longer line that takes its time. It has three sentences. Here is the third.', 2, 'a')); x.v.say(L('Next line.', 2, 'b', 60000)); x.run(60000);
  check('queue: the wait for a silent engine grows with the length of the line (short line: ' + r.startOf(1) + ' ms, long line: ' + x.startOf(1) + ' ms)',
    r.startOf(1) === 10 + VOICE.estMs('Short.', 0.95) * 2 + 1500 + 350 && x.startOf(1) > r.startOf(1) + 5000, [r.startOf(1), x.startOf(1)]);
  check('queue: ...and is never shorter than the line takes to say (no overlap with a slow engine)',
    r.overlaps === 0 && x.overlaps === 0 && x.startOf(1) >= x.log[0].start + x.log[0].dur + 350, [r.overlaps, x.overlaps, x.startOf(1)]);

  r = new Rig({}); r.failNext = 1;
  r.v.say(L('This one throws.', 2, 'a')); r.v.say(L('This one is fine.', 2, 'b')); r.run(5000);
  same('queue: speak() throws: that line is dropped, the queue goes on, the error is counted', [r.said(), r.v.errors, r.v.last && r.v.last.text], [['This one is fine.'], 1, 'This one is fine.']);

  r = new Rig({ returnsLength: true, mute: true });
  r.v.say('One.'); r.v.say('Two.'); r.run(5000);
  same('queue: a speak() that returns its length in ms and never calls back is believed', [r.said(), r.cancels, r.minGap(), r.overlaps], [['One.', 'Two.'], 0, 350, 0]);

  r = new Rig({});
  same('queue: v.last is null before anything is said', r.v.last, null);
  r.v.say(L('Their snake two, open lane on you. Move to dorito one.', 0, 'lane:s2', 5000, { show: 'OPEN LANE · THEIR S2' })); r.run(6000);
  same('queue: v.last is the last line spoken, with its lens text', [r.v.last.text, r.v.last.show, r.v.last.pri], ['Their snake two, open lane on you. Move to dorito one.', 'OPEN LANE · THEIR S2', 0]);
  same('queue: "Jarvis, repeat": v.repeat() says it again although 8 s have not passed (v.say(v.last) does the same)', [r.v.repeat(), (r.run(6000), r.said().length), r.v.say(r.v.last), (r.run(6000), r.said().length)], [true, 2, true, 3]);
  same('queue: tick() returns the line it starts, and null otherwise', (function () { var q = new Rig({}), a, b; q.v.say('Hello there.'); q.t = 10; a = q.v.tick(); b = q.v.tick(); return [a && a.text, b]; })(), ['Hello there.', null]);
  same('queue: v.speaking is true while a line is being spoken', (function () { var q = new Rig({}), a, b; q.v.say('Hello there.'); q.run(100); a = q.v.speaking; q.run(3000); b = q.v.speaking; return [a, b]; })(), [true, false]);

  r = new Rig({});
  r.v.say('3 left'); r.v.say({ text: 'their S50 · 2 v 3', show: 'this lens text is far too long to fit in' }); r.run(9000);
  same('queue: anything said through say() is made safe too: digits become words, lens text is cut to 28', [r.said(), r.v.last.show, r.v.last.show.length],
    [['Three left', 'Their S fifty two v three'], 'THIS LENS TEXT IS FAR TOO L…', 28]);
  same('queue: empty or meaningless input is refused', [r.v.say(''), r.v.say(null), r.v.say(undefined), r.v.say(42), r.v.say({}), r.v.say({ text: ' · ' })], [false, false, false, false, false, false]);

  r = new Rig({}); r.v.mode = 'tactical';
  same('queue: tactical mode refuses a hype line even if it is handed to say()', [r.v.say(L('Good hit.', 3, 'h')), r.v.say('Good hit.', 3), r.v.say(L('Enemy down.', 2, 'e'))], [false, false, true]);
  r = new Rig({});
  r.v.say(L('Enemy down. Two left.', 2, 'e')); r.v.say(L('Good hit. Keep the pressure on.', 3, 'h')); r.run(500); r.v.mode = 'tactical'; r.run(9000);
  same('queue: "Jarvis, tactical" while hype is waiting: the hype is dropped', r.said(), ['Enemy down. Two left.']);
  r = new Rig({});
  r.v.say(L('Good hit. Keep the pressure on.', 3, 'h')); r.run(500); r.v.mode = 'tactical'; r.run(9000);
  same('queue: ...and hype that is being spoken is cut', [r.log[0].cut != null, r.cancels], [true, 1]);
  r = new Rig({});
  r.v.say(L('Enemy down. Two left.', 2, 'e', 8000, { auto: true })); r.v.say(L('Their home, enemy seen.', 2, 'e2', 8000, { auto: true })); r.run(500);
  r.v.mode = 'silent'; r.v.say('Two left. Their snake one, eight seconds ago.'); r.run(9000);
  same('queue: "Jarvis, quiet": what Jarvis was saying by itself stops and what waited is dropped, but an answer to a question is still spoken',
    [r.log[0].cut != null, r.heard()], [true, ['Two left. Their snake one, eight seconds ago.']]);
  same('queue: in silent mode lines from update() are refused, direct text is not', [r.v.say(L('Enemy down.', 2, 'x', 8000, { auto: true })), r.v.say('Yes.')], [false, true]);

  r = new Rig({});
  r.v.say('One.'); r.v.say('Two.'); r.v.say('Three.'); r.run(300); r.v.stop(); r.run(9000);
  same('queue: stop() cuts the line and empties the queue', [r.said(), r.cancels, r.v.speaking], [['One.'], 1, false]);
  (function () {
    var q = new Rig({}), s1 = state({ alive: { us: 3, them: 3 } }), s2 = state({ alive: { us: 3, them: 2 } }), res = [];
    res.push(texts(U(q.v, null, s1, { F: F, now: 0 })), texts(U(q.v, s1, s2, { F: F, now: 100 })).length);
    q.v.say('Something.'); q.run(100); q.v.reset();
    res.push(q.v.speaking, texts(U(q.v, null, null, { F: F, now: 200 })), texts(U(q.v, null, s2, { F: F, now: 300 })), texts(U(q.v, s2, state({ alive: { us: 3, them: 1 } }), { F: F, now: 400 }))[0]);
    same('queue: reset() (the HUD is opened again): silence, no "link lost" for the wait, the next state is a first load, and the wordings keep rotating', res,
      [[], 2, false, [], [], 'One enemy down. That leaves one.']);
  })();

  r = new Rig({});
  r.v.say(L('Enemy down. Two left.', 2, 'e')); r.v.say(L('Good hit. Keep the pressure on.', 3, 'h', 8000)); r.run(20000);
  same('queue: hype right after its own event line is said', r.said(), ['Enemy down. Two left.', 'Good hit. Keep the pressure on.']);
  r = new Rig({});
  r.v.say(L('Enemy down. Two left.', 2, 'e')); r.v.say(L('Good hit. Keep the pressure on.', 3, 'h', 8000)); r.run(300);
  r.v.say('Enemy, their snake one.'); r.run(20000);
  same('queue: hype is dropped when a tactical line (here a callout confirmation) was said in between', r.said(), ['Enemy down. Two left.', 'Enemy, their snake one.']);

  r = new Rig({});
  r.v.say(L('Their snake one, enemy seen.', 2, 'a', 8000, { auto: true, place: 'their S1', holdMs: 400 })); r.v.say(L('Sweep. One seen.', 2, 'b', 8000, { auto: true }));
  r.run(9000);
  same('queue: a line that is held (news about a bunker waits 400 ms for the lanes) does not hold up the line behind it', [r.said(), r.startOf(0), r.startOf(1) >= 400], [['Sweep. One seen.', 'Their snake one, enemy seen.'], 10, true]);
  r = new Rig({});
  r.v.say(L('Their snake one, enemy seen.', 2, 'a', 8000, { auto: true, place: 'their S1', holdMs: 400 })); r.run(390);
  same('queue: ...and on its own it starts after its 400 ms', [r.said(), (r.run(30), r.said())], [[], ['Their snake one, enemy seen.']]);
  r = new Rig({});
  r.v.say(L('They took the snake fifty.', 2, 'm', 8000, { auto: true, place: 'their S50', holdMs: 400 })); r.v.say(L('Their dorito one, enemy seen.', 2, 's', 8000, { auto: true, place: 'their D1', holdMs: 400 }));
  r.run(250); r.v.say(L('Their snake fifty, open lane on you. Move to dorito one.', 0, 'lane', 5000, { auto: true, place: 'their S50' })); r.run(15000);
  same('queue: a danger line that names a bunker replaces the news about that bunker that was still waiting; news about another bunker stays', r.said(),
    ['Their snake fifty, open lane on you. Move to dorito one.', 'Their dorito one, enemy seen.']);
  r = new Rig({});
  r.v.say(L('They took the snake fifty.', 2, 'm', 8000, { auto: true, place: 'their S50' })); r.run(300);
  r.v.say(L('Their snake fifty, open lane on you. Move to dorito one.', 0, 'lane', 5000, { auto: true, place: 'their S50' })); r.run(15000);
  same('queue: ...and if that news was already being spoken it is cut and does not come back', [r.heard(), r.said().length], [['Their snake fifty, open lane on you. Move to dorito one.'], 2]);
  // the breakout: the spotter marks five enemies one second apart, faster than they can be said
  (function () {
    var q = new Rig({}), names = ['their S1', 'their D1', 'their D2', 'their HOME', 'their SC'], st0 = state({ alive: { us: 5, them: 5 } }), prev0 = null, k, i2 = 0;
    for (k = 0; k <= 16000; k += 10) {
      q.t = T0 + k;
      if (k % 30 === 0) {
        if (k >= 100 && i2 < 5 && k >= 100 + i2 * 1000) { st0 = clone(st0); st0.players.push(E('e' + i2, names[i2], q.t)); i2++; }
        U(q.v, prev0, st0, { F: F, now: q.t }).forEach(function (l) { q.v.say(l); });
        prev0 = st0;
      }
      if (q.active && q.t >= q.active.start + q.active.dur) { var u2 = q.active; q.active = null; u2.end = q.t; u2.o.onend(); }
      q.v.tick();
    }
    same('queue: five enemies marked a second apart: the first is named, those that had to wait are said together by side, nobody is left out',
      q.said(), ['Their snake one, enemy seen.', 'Three enemies spotted, one center, two dorito side.', 'Their snake corner, enemy spotted.']);
    same('queue: ...and the wording follows what was HEARD: "enemy seen" is not heard twice running although the wordings in between were merged away',
      [q.log[0].o.line.variant, q.log[2].o.line.variant], [0, 1]);
  })();
  (function () {
    var q = new Rig({}), s1 = state({ alive: { us: 4, them: 3 }, point: { startedAt: T0 - 60000, lengthSec: 180 }, players: [E('e1', 'their S1', T0 - 20050)] }), s2, res = [];
    q.t = T0 - 100; U(q.v, null, s1, { F: F, now: q.t });
    q.v.say(L('An answer that is being spoken while the spotter clears the board.', 1, null, 9000)); q.run(100);
    q.t = T0 + 500; U(q.v, s1, s1, { F: F, now: q.t }).forEach(function (l) { res.push(l.id); q.v.say(l); });
    s2 = state({ alive: { us: 5, them: 5 } }); q.run(500);
    U(q.v, s1, s2, { F: F, now: q.t }).forEach(function (l) { res.push(l.id); q.v.say(l); });      // "New point" on the spotter page
    q.run(15000);
    same('queue: lines of the old point still waiting when a new point is set up are taken back', [res, q.said().length], [['enemy_lost'], 1]);
    q = new Rig({}); s1 = state({ alive: { us: 4, them: 3 } }); res = [];
    q.t = T0; U(q.v, null, s1, { F: F, now: q.t });
    q.v.say(L('An answer that takes a few seconds to say, about four of them.', 1, null, 9000)); q.run(100);
    U(q.v, s1, null, { F: F, now: q.t }).forEach(function (l) { res.push(l.id); q.v.say(l); });
    q.run(1000);
    U(q.v, null, s1, { F: F, now: q.t }).forEach(function (l) { res.push(l.id); q.v.say(l); });
    q.run(15000);
    same('queue: the link is back before "link lost" could be said: neither "lost" nor "back" is said', [res, q.said().length], [['link_lost'], 1]);
  })();
  // update() takes back a waiting line that has stopped being true
  (function () {
    var q = new Rig({}), s1 = state({ alive: { us: 4, them: 3 }, players: [E('e1', 'their S1', T0 - 19950)] }), s2, res = [];
    q.t = T0 - 100; U(q.v, null, s1, { F: F, now: q.t });
    q.v.say(L('A long answer that keeps the speaker busy for a few seconds, about four of them.', 1, null, 9000)); q.run(100);
    q.t = T0 + 200; U(q.v, s1, s1, { F: F, now: q.t }).forEach(function (l) { res.push(l.id); q.v.say(l); });
    s2 = clone(s1); s2.players[0].seenAt = q.t + 500; q.run(1000);
    U(q.v, s1, s2, { F: F, now: q.t }).forEach(function (l) { res.push(l.id); q.v.say(l); });
    q.run(15000);
    same('queue: a "no eyes" line still waiting when that enemy is seen again is taken back, not spoken late', [res, q.said().length, q.said().join(' ').indexOf('No eyes')], [['enemy_lost'], 1, -1]);
    q = new Rig({}); s1 = state({ alive: { us: 4, them: 3 }, players: [] }); res = [];
    q.t = T0; U(q.v, null, s1, { F: F, now: q.t });
    s2 = clone(s1); s2.players = [E('e1', 'their S1', T0 + 50)]; q.t = T0 + 100;
    U(q.v, s1, s2, { F: F, now: q.t }).forEach(function (l) { res.push(l.id + ' held ' + l.holdMs); q.v.say(l); });
    s1 = s2; s2 = clone(s2); out(s2, 'e1', T0 + 200); s2.alive.them = 2; q.run(200);
    U(q.v, s1, s2, { F: F, now: q.t }).forEach(function (l) { res.push(l.id); q.v.say(l); });
    q.run(15000);
    same('queue: news about a bunker still waiting when the enemy there goes out is taken back', [res, q.said()],
      [['enemy_seen held 400', 'enemy_down', 'hype_kill'], ['Enemy down on the snake side. That leaves two.', 'Good hit. Keep the pressure on.']]);
  })();

  (function () {
    var q = new Rig({}), s3 = state({ alive: { us: 9, them: 9 } }), n = 9, heard2;
    function kill() { var nx = state({ alive: { us: 9, them: --n } }), ls = U(q.v, s3, nx, { F: F, now: q.t }); s3 = nx; return ls; }
    q.t = 1000; U(q.v, null, s3, { F: F, now: q.t });
    kill().forEach(function (l) { q.v.say(l); }); q.run(30000);                     // heard: the first wording of the hype line
    kill().slice(0, 1).forEach(function (l) { q.v.say(l); }); q.run(30000);         // its hype (second wording) never reaches the speaker
    kill().forEach(function (l) { q.v.say(l); }); q.run(30000);                     // update() picks the first wording again...
    heard2 = q.said().filter(function (t2) { return !/^Enemy|^One enemy|^They lost/.test(t2); });
    same('queue: a wording that was picked but never heard does not count: the hype he hears next is not the one he heard last', heard2,
      ['Good hit. Keep the pressure on.', "That's how it's done. Stay on them."]);
  })();

  // many lines, random priorities and timing: the rules hold throughout
  r = new Rig({ random: lcg(5) }); x = lcg(11); ok = true;
  for (var i = 0; i < 400; i++) {
    r.v.say(L('Line number ' + i + ' of the storm.', Math.floor(x() * 4), 'k' + Math.floor(x() * 40), 2000 + Math.floor(x() * 8000)));
    r.run(Math.floor(x() * 150) * 10);
  }
  r.run(20000);
  check('queue: a storm of 400 lines with random priorities: never two at once, the gap always kept, nothing left over (' + r.log.length + ' spoken, shortest gap ' + r.minGap() + ' ms)',
    r.overlaps === 0 && r.minGap() >= 350 && r.v._q.length === 0 && !r.v.speaking && r.log.length > 50, [r.overlaps, r.minGap(), r.v._q.length, r.log.length]);
  (function () {
    var lastByKey = {}, bad = [], j, u, key;
    for (j = 0; j < r.log.length; j++) {
      u = r.log[j]; key = u.o.line.key;
      if (u.cut == null) { if (lastByKey[key] != null && u.start - lastByKey[key] < 8000) bad.push([key, u.start - lastByKey[key]]); lastByKey[key] = u.start; }
    }
    check('queue: ...and no key was said to the end twice within 8 s', bad.length === 0, bad.slice(0, 3));
  })();
});

// =====================================================================================================================
// tests/fixtures/voice-queue.json: the speaking queue case by case (inputs and what came out), the same cases a Swift port
// of voice.js is checked against. Each case is replayed here exactly as its "about.replay" says.
section('fixture', function () {
  var J, inputs;
  function inputsOf(c) { var o = {}, k; for (k in c) if (k !== 'expect') o[k] = c[k]; return JSON.parse(JSON.stringify(o)); }
  try { J = JSON.parse(fs.readFileSync(QUEUE_JSON, 'utf8')); }
  catch (err) { check('fixture: tests/fixtures/voice-queue.json is there and is JSON (write it with --write-queue)', false, String(err).split('\n')[0]); return; }
  check('fixture: the file says how to replay it (about: what, voice, replay, steps, expect) and has cases', !!(J.about && J.about.what && J.about.voice && J.about.replay && J.about.steps && J.about.expect && Array.isArray(J.cases) && J.cases.length >= 25),
    [Object.keys(J), J.cases && J.cases.length]);
  J.cases.forEach(function (c) { same('fixture: ' + c.name, replayQueue(c, VOICE), c.expect); });
  inputs = queueCases().map(function (c) { return JSON.parse(JSON.stringify(c)); });
  same('fixture: its cases are those of tests/voice_queue_cases.js (rewrite it with --write-queue)', J.cases.map(inputsOf), inputs);
  (function () {
    var bad = [];
    J.cases.forEach(function (c) {
      var s = c.expect.spoken, i;
      if (c.expect.overlaps !== 0) bad.push(c.name + ': two lines at once');
      for (i = 1; i < s.length; i++) if (s[i - 1].end == null || s[i].at - s[i - 1].end < VOICE.RULES.GAP_MS) bad.push(c.name + ': ' + (s[i].at - s[i - 1].end) + ' ms between "' + s[i - 1].text + '" and "' + s[i].text + '"');
    });
    check('fixture: in every case one line at a time, with at least 350 ms of silence between two lines', bad.length === 0, bad.slice(0, 3));
  })();
});

// =====================================================================================================================
section('engine', function () {
  var r, u, good = { name: 'Samantha', lang: 'en-US', localService: true }, other = { name: 'Zarvox', lang: 'en-US', localService: true };

  r = synthRig(function (s) { s.voices = [other, good]; });
  r.v.say('Their snake two, shooting at you.'); r.run(100); u = r.synth.spoken[0];
  same('engine: with speechSynthesis, an utterance is made with rate 0.95, pitch 1, volume 1 and the picked voice',
    [u.text, u.rate, u.pitch, u.volume, u.voice && u.voice.name, u.lang, r.v.voice && r.v.voice.name], ['Their snake two, shooting at you.', 0.95, 1, 1, 'Samantha', 'en-US', 'Samantha']);
  r.synth.finish('end'); r.v.say('Next.'); r.run(1000);
  same('engine: when the engine says "end", the next line follows after the gap', r.said(), ['Their snake two, shooting at you.', 'Next.']);

  r = synthRig();
  r.v.say('Before the voices arrive.'); r.run(100); u = r.synth.spoken[0];
  same('engine: the voice list is empty at first: the line is spoken anyway, in English, with the default voice', [u.voice === undefined, u.lang], [true, 'en-US']);
  r.synth.voices = [other, good]; r.synth.emit('voiceschanged'); r.synth.finish('end');
  r.v.say('After.'); r.run(1000);
  same('engine: the voices arrive later (voiceschanged): the next line uses the picked voice', r.synth.spoken[1] && r.synth.spoken[1].voice && r.synth.spoken[1].voice.name, 'Samantha');
  r = synthRig(function (s) { s.addEventListener = undefined; });
  r.synth.voices = [good]; r.synth.onvoiceschanged({});
  same('engine: an engine with only onvoiceschanged is handled too', r.v.voice && r.v.voice.name, 'Samantha');
  r = synthRig(function (s) { s.addEventListener = undefined; s.onvoiceschanged = null; });
  r.synth.onvoiceschanged = null; r.synth.voices = [good];
  r.v.say('No event ever comes.'); r.run(100);
  same('engine: an engine that never announces its voices: the list is read again at the next line', r.synth.spoken[0] && r.synth.spoken[0].voice && r.synth.spoken[0].voice.name, 'Samantha');

  (function () {
    function Picky(text) { this.text = text; }
    Object.defineProperty(Picky.prototype, 'voice', { set: function () { throw new TypeError('not a SpeechSynthesisVoice'); }, get: function () { return undefined; } });
    var q = { t: 0, synth: new FakeSynth() };
    q.synth.voices = [good];
    q.v = VOICE.create({ now: function () { return q.t; }, synth: q.synth, Utterance: Picky });
    q.v.say('First.'); q.v.say('Second.');
    for (q.t = 10; q.t < 600; q.t += 10) { q.v.tick(); if (q.t === 100) q.synth.finish('end'); }
    same('engine: an utterance that will not take the picked voice: the line is spoken with the engine\'s own voice, and so are the next ones',
      [q.synth.spoken.map(function (x) { return x.text + ' ' + x.lang; }), q.v.voice, q.v.errors], [['First. en-US', 'Second. en-US'], null, 0]);
  })();

  r = synthRig(); r.synth.failNext = 1;
  r.v.say('This throws.'); r.v.say('This is fine.'); r.run(2000);
  same('engine: synth.speak() throws: the queue goes on', [r.said(), r.v.errors], [['This is fine.'], 1]);

  r = synthRig();
  r.v.say('The end never comes.'); r.v.say({ text: 'Next.', ttlMs: 60000 }); r.run(1000);
  r.synth.finish('silent'); r.run(1000);
  same('engine: "end" never fires but the engine has gone idle: the line is taken as over and the next one is said', [r.said(), r.synth.cancels], [['The end never comes.', 'Next.'], 0]);
  r = synthRig(function (s) { s.speaking = undefined; s.pending = undefined; });
  r.v.say('Stuck and silent about it.'); r.v.say({ text: 'Next.', ttlMs: 60000 }); r.run(30000);
  same('engine: no "end" and no usable flags: after the time worked out from the text the engine is cancelled and the next line is said', [r.said(), r.synth.cancels >= 1, r.synth.overlaps], [['Stuck and silent about it.', 'Next.'], true, 0]);
  r = synthRig();
  r.v.say('Stuck speaking.'); r.v.say({ text: 'Next.', ttlMs: 60000 }); r.run(30000);
  same('engine: an engine stuck "speaking" for ever: cancelled after the same time, and the next line is said', [r.said().slice(0, 2), r.synth.cancels >= 1, r.synth.overlaps], [['Stuck speaking.', 'Next.'], true, 0]);

  r = synthRig();
  r.v.say('This fails.'); r.v.say('Next.'); r.run(100); r.synth.finish('error'); r.run(1000);
  same('engine: the engine reports an error: counted, and the next line is said', [r.said(), r.v.errors, r.v.lastError], [['This fails.', 'Next.'], 1, 'speech: synthesis-failed']);

  r = synthRig(function (s) { s.errorOnCancel = true; });
  r.v.say({ text: 'Enemy down on the snake side. That leaves two.', pri: 2, key: 'e', ttlMs: 8000 }); r.run(300);
  u = r.synth.spoken[0];
  r.v.say({ text: 'Move to dorito one.', pri: 0, key: 'd', ttlMs: 5000 }); r.run(500);
  u.onend({}); r.run(100);
  same('engine: a line that was cut sends its "error" and "end" late: they do not end the danger line that replaced it', [r.v.speaking, r.v.last.text, r.v.errors], [true, 'Move to dorito one.', 0]);
  r.synth.finish('end'); r.run(4000);
  same('engine: ...and the cut line comes back after it', r.said(), ['Enemy down on the snake side. That leaves two.', 'Move to dorito one.', 'Enemy down on the snake side. That leaves two.']);
  check('engine: the engine was never given two utterances at once', r.synth.overlaps === 0, r.synth.overlaps);

  r = synthRig();
  r.v.say({ text: 'Said while the page goes dark.', pri: 2, ttlMs: 4000 }); r.v.say({ text: 'Stale by the time the page is back.', pri: 2, ttlMs: 4000 }); r.v.say({ text: 'Still fresh.', pri: 2, ttlMs: 60000 });
  r.run(200); r.visible(false);
  r.synth.finish('silent'); r.synth.paused = true; r.t += 20000;      // 20 s in the dark: no frames, the engine dropped the line and paused
  r.visible(true);
  same('engine: the page was hidden and is back: the engine is resumed and the dead line is let go at once', [r.synth.resumes >= 1, r.v.speaking, r.v._q.length], [true, false, 1]);
  r.run(1000);
  same('engine: ...the line that went stale in the dark is dropped, the fresh one is said', r.said(), ['Said while the page goes dark.', 'Still fresh.']);

  r = { t: 0 }; r.v = VOICE.create({ now: function () { return r.t; } });
  r.v.say('Nobody can hear this.'); r.v.say('Or this.'); r.v.tick(); u = r.v.last && r.v.last.text;
  for (r.t = 0; r.t < 10000; r.t += 10) r.v.tick();
  same('engine: no speechSynthesis and no speak(): lines still pass through at a speaking pace (the lens text keeps time)', [u, r.v.last.text, r.v.speaking], ['Nobody can hear this.', 'Or this.', false]);
  same('engine: v.engine says what the voice speaks with, so the HUD can tell him when this device cannot speak',
    [r.v.engine, synthRig().v.engine, new Rig({}).v.engine], ['none', 'synth', 'injected']);
  (function () {       // an injected speak() wins over a speechSynthesis that is also there (a test in a real browser, a clip player later)
    var syn = new FakeSynth(), got = [], w = VOICE.create({ now: function () { return 0; }, synth: syn, Utterance: FakeUtterance, speak: function (t2) { got.push(t2); } });
    w.say('Hello.'); w.tick();
    same('engine: an injected speak() is used even when speechSynthesis exists', [got, syn.spoken.length, w.engine], [['Hello.'], 0, 'injected']);
  })();
});

// =====================================================================================================================
section('pickvoice', function () {
  function V(name, lang, extra) { var o = { name: name, lang: lang }; return extra ? Object.assign(o, extra) : o; }
  function pick(list) { var p = VOICE.pickVoice(list); return p ? p.name : null; }
  var plain = V('Plain Voice', 'en-US', { localService: true });
  same('pickVoice: an empty list, or none, gives null', [VOICE.pickVoice([]), VOICE.pickVoice(null), VOICE.pickVoice(undefined)], [null, null, null]);
  same('pickVoice: only voices that are not English: null (the engine then picks its own English default)', pick([V('Google Deutsch', 'de-DE'), V('Thomas', 'fr-FR'), V('Kyoko', 'ja-JP')]), null);
  same('pickVoice: only joke and whisper voices: null', pick([V('Whisper', 'en-US'), V('Zarvox', 'en-US'), V('Bad News', 'en-US'), V('Bells', 'en-US'), V('Trinoids', 'en-US')]), null);
  same('pickVoice: a joke voice is never chosen over an ordinary one, wherever it is in the list', [pick([V('Whisper', 'en-US', { default: true }), V('Microsoft Zira - English (United States)', 'en-US')]), pick([V('Microsoft Zira - English (United States)', 'en-US'), V('Zarvox', 'en-US')])],
    ['Microsoft Zira - English (United States)', 'Microsoft Zira - English (United States)']);
  same('pickVoice: every voice named in the brief ranks above a plain en-US voice',
    ['Ava (Premium)', 'Tom (Enhanced)', 'Microsoft Aria Online (Natural) - English (United States)', 'Google US English', 'Samantha', 'Daniel', 'Alex', 'Aaron', 'Evan'].map(function (n) {
      return pick([plain, V(n, n === 'Daniel' ? 'en-GB' : 'en-US'), V('Fred', 'en-US')]);
    }), ['Ava (Premium)', 'Tom (Enhanced)', 'Microsoft Aria Online (Natural) - English (United States)', 'Google US English', 'Samantha', 'Daniel', 'Alex', 'Aaron', 'Evan']);
  same('pickVoice: a better build of a voice beats the plain one', [pick([V('Samantha', 'en-US'), V('Samantha (Enhanced)', 'en-US')]), pick([V('Zoe (Premium)', 'en-US'), V('Zoe (Enhanced)', 'en-US'), V('Zoe', 'en-US')])], ['Samantha (Enhanced)', 'Zoe (Premium)']);
  same('pickVoice: en-US before en-GB before other English, when nothing else tells them apart', [pick([V('B', 'en-GB'), V('C', 'en-AU'), V('A', 'en-US')]), pick([V('C', 'en-AU'), V('B', 'en-GB')]), pick([V('D', 'en'), V('C', 'en-IN')])], ['A', 'B', 'D']);
  same('pickVoice: a clear British voice beats an unknown American one', pick([plain, V('Daniel', 'en-GB', { localService: true })]), 'Daniel');
  same('pickVoice: old robot voices rank below a plain one', pick([V('Fred', 'en-US', { localService: true }), V('Ralph', 'en-US'), V('eSpeak English', 'en-US'), plain]), 'Plain Voice');
  same('pickVoice: Android writes en_US and gives the same voice on the device and over the network: the one on the device wins',
    [pick([V('English United States', 'en_US', { localService: true })]), pick([V('en-us-x-sfg-network', 'en_US', { localService: false }), V('en-us-x-sfg-local', 'en_US', { localService: true })])],
    ['English United States', 'en-us-x-sfg-local']);
  same('pickVoice: of two equal voices the device default wins, otherwise the first', [pick([V('One', 'en-US'), V('Two', 'en-US', { default: true })]), pick([V('One', 'en-US'), V('Two', 'en-US')])], ['Two', 'One']);
  same('pickVoice: junk in the list does not break it', pick([null, 5, {}, V('', ''), V('Samantha', 'en-US')]), 'Samantha');
  same('pickVoice: the real object from the list is returned, not a copy', (function () { var a = V('Alex', 'en-US'); return VOICE.pickVoice([plain, a]) === a; })(), true);
});

// =====================================================================================================================
// The glasses' microphones hear Jarvis, and what they hear goes to the callout parser (public/callouts.js, or the file in
// CALLOUTS_FILE). So no sentence Jarvis says may be a callout. The units checked: every line the sweep made (four fields,
// measured or not) and every wording of every line filled with every slot value the sweep saw for it; each cut into the
// whole line, each sentence and each run of sentences (a recogniser may hand over any of them), as written and as a
// recogniser writes it (lower case, no punctuation). Each is parsed with a game going on and right after he said "Jarvis"
// (the parser then also hears questions and commands without the wake word); each sentence also with no game at all.
// Anything but kind 'none' fails.
var ECHO = null;
function loadCallouts() {
  try { delete require.cache[CALLOUTS_FILE]; return { C: require(CALLOUTS_FILE) }; }
  catch (err) { return { error: String(err).split('\n')[0] }; }
}
function fillSlots(tpl, slots) { return String(tpl).replace(/\{(\w+)\}/g, function (_, k) { return slots && slots[k] != null ? String(slots[k]) : ''; }); }
// Every line of the sweep for one field, plus every wording filled with every slot value seen for that line: [{ id, text, show }].
function everyLine(bucket) {
  var out = [], seen = {}, byId = {}, t, l, id, k, i, L;
  function add(idn, text, showText) { if (!seen[text + '|' + showText]) { seen[text + '|' + showText] = 1; out.push({ id: idn, text: text, show: showText }); } }
  for (t in bucket.lines) {
    l = bucket.lines[t];
    add(l.id + '#' + (l.variant + 1), l.text, l.show);
    if (!l.id || !l.slots || !VOICE.LINES[l.id]) continue;
    byId[l.id] = byId[l.id] || { base: l.slots, values: {} };
    for (k in l.slots) { byId[l.id].values[k] = byId[l.id].values[k] || {}; byId[l.id].values[k][String(l.slots[k])] = l.slots[k]; }
  }
  for (id in byId) {
    L = VOICE.LINES[id];
    for (i = 0; i < L.say.length; i++) {
      for (k in byId[id].values) {
        Object.keys(byId[id].values[k]).forEach(function (vk) {
          var slots = Object.assign({}, byId[id].base); slots[k] = byId[id].values[k][vk];
          add(id + '#' + (i + 1), VOICE.clean(fillSlots(L.say[i], slots)), VOICE.fit(fillSlots(L.show, slots)));
        });
      }
    }
  }
  return out;
}
function sentencesOf(text) { return (String(text).match(/[^.!?]+[.!?]+/g) || [String(text)]).map(function (x) { return x.trim(); }).filter(Boolean); }
function heardAs(u) { return u.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
// A game going on, on that field: enemies on both lanes and in the middle, a teammate, and me at one of our bunkers.
function busyState(f, now) {
  var th = f.SPOTS.filter(function (s) { return s.side === 'them'; }), us = f.SPOTS.filter(function (s) { return s.side === 'us'; });
  var pick = [th.filter(function (s) { return /^their S\d/.test(s.name); })[0], th.filter(function (s) { return /^their D\d/.test(s.name); })[0], th[0], th[th.length - 2]].filter(Boolean);
  return { alive: { us: 4, them: 4 }, point: { startedAt: now - 30000, lengthSec: 180 }, me: { x: us[1].x, y: us[1].y, spot: us[1].name }, shot: null, uavUntil: 0,
    players: pick.map(function (s, i) { return { id: 'b' + i, team: 'them', x: s.x, y: s.y, spot: s.name, seenAt: now - 1000 * (i + 1), src: 'spot' }; })
      .concat([{ id: 'm1', team: 'us', x: us[2].x, y: us[2].y, spot: us[2].name, seenAt: now, src: 'spot' }]) };
}
function echoRun() {
  var P, S, res = { error: '', units: 0, parses: 0, lines: 0, clashes: [], fields: [] };
  if (ECHO) return ECHO;
  ECHO = res;
  P = loadCallouts();
  if (P.error || !P.C || typeof P.C.parse !== 'function') { res.error = P.error || 'no CALLOUTS.parse in ' + CALLOUTS_FILE; return res; }
  S = sweep();
  S.fields.forEach(function (b) {
    var lines = everyLine(b), done = {}, busy = busyState(b.F, T0), n0 = res.clashes.length;
    res.lines += lines.length;
    function parse(u, st, what) {
      var key = (st ? 'B' : 'N') + '|' + u, r;
      if (done[key]) return;
      done[key] = 1; res.parses++;
      try { r = P.C.parse(u, { F: b.F, state: st, now: T0, wakeAt: T0 - 1000 }); } catch (err) { r = { kind: 'threw: ' + String(err).split('\n')[0] }; }
      if (!r || r.kind !== 'none') res.clashes.push(b.name + ' | ' + what + ' | "' + u + '" -> ' + (r ? r.kind : 'nothing') + ' ' + JSON.stringify(r && (r.events && r.events.length ? r.events : r.question || r.command) || null));
    }
    lines.forEach(function (l) {
      var ss = sentencesOf(l.text), a, z, u;
      for (a = 0; a < ss.length; a++) {
        for (z = a; z < ss.length; z++) {
          u = ss.slice(a, z + 1).join(' ');
          [u, heardAs(u)].forEach(function (x) {
            if (!done['U|' + x]) { done['U|' + x] = 1; res.units++; }
            parse(x, busy, l.id);
            if (z === a) parse(x, null, l.id);
          });
        }
      }
    });
    res.fields.push(b.name + ': ' + (res.clashes.length - n0));
  });
  return res;
}
section('echo', function () {
  var R = echoRun();
  check('echo: the callout parser loads (' + path.relative(ROOT, CALLOUTS_FILE) + ')', !R.error, R.error);
  if (R.error) return;
  console.log('INFO  echo: ' + R.lines + ' lines, ' + R.units + ' units of speech, ' + R.parses + ' parses (clashes by field: ' + R.fields.join(', ') + ')');
  check('echo: no sentence Jarvis can say is a callout: every line, sentence and run of sentences of ' + R.lines + ' lines (4 fields, every wording, every slot value), as written and as heard, during a game and right after "Jarvis", parses as kind "none" (' + R.parses + ' parses)',
    R.clashes.length === 0 && R.parses > 1000, R.clashes.slice(0, 8));
  // the very lines that echoed with the old wordings, said in the new ones
  (function () {
    var P = loadCallouts().C, old = ['Enemy down.', 'Their snake two.', 'Two left.', 'It is three on two.', 'Snake side.', 'Teammate down.', 'One to go.', 'Dorito one.'];
    same('echo: the old sentences, and a bunker left alone after "Cover,", are callouts to this parser (so the check above can tell)', old.map(function (u) { return P.parse(u, { F: F, state: null, now: T0 }).kind; }),
      ['event', 'event', 'event', 'event', 'event', 'event', 'event', 'event']);
  })();
});

// =====================================================================================================================
// Lens text: every show string Jarvis can put up uses only A-Z 0-9 space - ? + · … : ' and is at most 28 characters.
section('lens', function () {
  var S = sweep(), bad = [], n = 0;
  S.fields.forEach(function (b) {
    everyLine(b).forEach(function (l) { var why = showFault(l.show); n++; if (why) bad.push([b.name, l.id, l.show, why]); });
  });
  check('lens: every lens text of every line (' + n + ', every wording and slot value of 4 fields) is at most 28 characters of A-Z 0-9 space - ? + · … : \'', bad.length === 0 && n > 1000, bad.slice(0, 5));
  // the user's rule: at most 3 words on the lens, a place or a count being one word. Counted on the lens template of each
  // line the sweep made (each slot one word), and no slot may hold a "·" (that would show as more words than it counts).
  (function () {
    var over = [], m = 0;
    S.fields.forEach(function (b) {
      Object.keys(b.lines).forEach(function (t) {
        var l = b.lines[t], L = VOICE.LINES[l.id];
        if (!L) { over.push([b.name, l.id, l.show, 'not a line of the library']); return; }
        m++;
        if (lensWords(L.show) > 3) over.push([b.name, l.id, l.show, lensWords(L.show) + ' words']);
        (L.show.match(/\{[A-Z]+\}/g) || []).forEach(function (slot) {
          var val = l.slots ? l.slots[slot.slice(1, -1)] : null;
          if (val != null && String(val).indexOf('·') >= 0) over.push([b.name, l.id, l.show, slot + ' holds "' + val + '"']);
        });
      });
    });
    check('lens: every lens text of every line the sweep made (' + m + ') is at most 3 words: a place or a count is one word, "·" is not a word', over.length === 0 && m > 1000, over.slice(0, 5));
  })();
  same('lens: the 3-word count rule itself, on lens templates (a slot is one word; "·" and a trailing +N are not words)',
    ['ENEMY DOWN · {COUNT}', 'OPEN LANE · {ENEMY}', '{N} IN A ROW', 'ENEMY · {ENEMY} +2', 'NO EYES · {ENEMY} · {AGE}'].map(lensWords), [3, 3, 4, 2, 4]);
  same('lens: text handed to say() is made fit for the lens: upper case, other characters become spaces, at most 28',
    ['Enemy! their s50, (dorito) 2/3 ok.', 'incoming · their s50 +1', 'it\u2019s 3:00 — go...', 'NO EYES · THEIR ABCDEFGHIJ 12 · 20 S', '  ·  ', 'caf\u00e9 \u00fcber'].map(function (x) { var f = VOICE.fit(x); return f + '|' + f.length; }),
    ['ENEMY S50 DORITO 2 3 OK|23', 'INCOMING · THEIR S50 +1|23', "IT'S 3:00 GO…|13", 'NO EYES · ABCDEFGHIJ 12 · 2…|28', '|0', 'CAF BER|7']);
  (function () {
    var r = new Rig({});
    r.v.say({ text: 'Their snake fifty. Enemy.', show: 'Enemy · their s50!' }); r.run(3000);
    same('lens: a callout confirmation handed to say() with its own lens text comes out clean', [r.v.last && r.v.last.show, showFault(r.v.last && r.v.last.show)], ['ENEMY · THEIR S50', '']);
  })();
});

// =====================================================================================================================
// A map that was never measured (both real fields today): an open lane, the bunker to take and "lane closed" rest on the
// map's shapes, so they are said as what the map says. What was seen, the counts and the callouts are not affected.
section('mapped', function () {
  var th = { on: null, cover: null, lanes: 0 };
  function threat() { var l = [], i; for (i = 0; i < th.lanes; i++) l.push({ spot: th.on || 'their S2', fresh: !!th.on, ageSec: 1 }); return { lanes: l, alarm: th.on, cover: th.cover }; }
  // the danger script of section "games", on a map that is measured (true), never measured (false), or not said (undefined)
  function danger(mapped) {
    var g = new Game({ threat: threat, mapped: mapped }), out = [];
    th.on = null; th.cover = null; th.lanes = 0;
    g.set(function (s, t) { s.alive = { us: 5, them: 5 }; s.me = at('D2'); s.players = [E('e1', 'their S2', t), E('e2', 'their D1', t), E('c1', 'their CAKE', t - 5000, { src: 'call' })]; }); g.run(200);
    th.on = 'their S2'; th.cover = 'D1'; th.lanes = 1; out.push(g.run(100).take());                                   // a seen enemy with a lane, a safe bunker
    th.on = null; th.lanes = 0; g.run(25000).take();
    th.on = 'their S2'; th.cover = null; th.lanes = 1; out.push(g.run(100).take());                                   // ...no safe bunker
    th.on = 'their D1'; th.cover = 'DC'; out.push(g.run(100).take());                                                  // another enemy takes the lane
    th.on = null; th.lanes = 0; out.push(g.step(function (s, t) { move(s, 'e2', 'their D2', t); }) && g.log.slice(-2).map(function (e) { return e; }));   // it moves: lane closed
    g.run(25000).take(); th.on = 'their S2'; th.cover = 'D1'; th.lanes = 1;
    out.push(g.step(function (s, t) { find(s, 'e1').seenAt = t; s.shot = { id: 'e1', at: t }; }));                    // a shot from the enemy with the lane
    th.on = null; th.cover = null; th.lanes = 0; g.run(25000).take();
    out.push(g.step(function (s, t) { find(s, 'e2').seenAt = t; s.shot = { id: 'e2', at: t }; }));                    // a shot, lanes not worked out yet...
    th.on = 'their D2'; th.cover = 'DC'; th.lanes = 1; out.push(g.run(200).texts());                                   // ...then they are: the bunker to take
    th.on = null; th.lanes = 0; g.run(25000).take(); th.on = 'their CAKE'; th.cover = 'DC'; th.lanes = 1;
    out.push(g.step(function (s, t) { find(s, 'c1').seenAt = t; }));                                                   // a heard enemy with a lane, a safe bunker
    th.on = null; th.lanes = 0; g.run(25000).take(); th.on = 'their CAKE'; th.cover = null; th.lanes = 1;
    out.push(g.step(function (s, t) { find(s, 'c1').seenAt = t; }));                                                   // ...no safe bunker
    // the long waits let the other enemies go 20 s unseen: those "no eyes" lines are the same on any map (checked below)
    return { log: g.log.filter(function (e) { return !/lost$/.test(e.id); }).map(function (e) { return e.id + ': ' + e.text; }), errors: g.v.errors };
  }
  var no = danger(false), yes = danger(true), dunno = danger(undefined);
  same('mapped: on a map never measured the lanes, the bunkers to take and "lane closed" are what the map says (the shot itself is said as fact)', no.log, [
    'lane_cover_map: Their snake two, map shows a lane on you. Try dorito one.',
    'lane_open_map: Their snake two, map shows a lane on you. Stay tight.',
    'lane_cover_map: Their dorito one, map says lane on you. Try dorito corner.',
    'lane_clear_map: Map shows no lane on you now.',
    'enemy_up: Their dorito two, enemy moved up.',
    'shot_cover_map: Their snake two, shooting at you. Map says try dorito one.',
    'shot: Their dorito two, shooting at you.',
    'cover_go_map: Map says try dorito corner.',
    'lane_heard_cover_map: Their cake, by callout. Possible lane on you. Try dorito corner.',
    'lane_heard: Their cake, by callout. Possible lane on you. Stay tight.']);
  same('mapped: the same game on a measured map says it plainly', yes.log, [
    'lane_cover: Their snake two, open lane on you. Move to dorito one.',
    'lane_open: Their snake two, open lane on you. Stay tight.',
    'lane_cover: Their dorito one, open lane on you. Get to dorito corner.',
    'lane_clear: Lane closed. No known lane on you.',
    'enemy_up: Their dorito two, enemy moved up.',
    'shot_cover: Their snake two, shooting at you. Move to dorito one.',
    'shot: Their dorito two, shooting at you.',
    'cover_go: Move to dorito corner.',
    'lane_heard_cover: Their cake, by callout. Possible lane on you. Move to dorito corner.',
    'lane_heard: Their cake, by callout. Possible lane on you. Stay tight.']);
  same('mapped: when the HUD does not say (mapped undefined), Jarvis speaks exactly as on a measured map', dunno.log, yes.log);
  same('mapped: ...the same lines at the same moments, only the map-based ones hedged', no.log.map(function (x) { return x.split(':')[0].replace(/_map$/, ''); }), yes.log.map(function (x) { return x.split(':')[0]; }));
  same('mapped: nothing went wrong inside update()', [no.errors, yes.errors, dunno.errors], [0, 0, 0]);
  // what was seen, the counts and the callouts: word for word the same on any map
  function plainGame(mapped) {
    var g = new Game({ mapped: mapped });
    g.set(function (s) { s.alive = { us: 5, them: 5 }; }); g.run(1000);
    g.step(function (s, t) { s.point = { startedAt: t, lengthSec: 180 }; });
    g.step(function (s, t) { s.players.push(E('e1', 'their S1', t), E('e2', 'their D2', t)); }, 1000);
    g.step(function (s, t) { move(s, 'e1', 'their S50', t); s.players.push(E('e3', 'their HOME', t)); }, 2000);
    g.step(function (s, t) { out(s, 'e2', t); s.alive.them = 4; }, 3000);
    g.step(function (s, t) { s.players.push(M('t1', 'S2', t, { out: true, outAt: t })); s.alive.us = 4; }, 3000);
    g.step(function (s, t) { s.uavUntil = t + 8000; find(s, 'e1').seenAt = t; find(s, 'e3').seenAt = t; }, 25000);
    g.step(function (s) { s.alive.them = 1; }, 30000);
    g.offline = true; g.run(1000); g.offline = false; g.run(1000);
    return g.log.map(function (e) { return e.text; });
  }
  var plainNo = plainGame(false);
  same('mapped: sightings, moves, eliminations, counts, sweeps, "no eyes" and the link are said word for word the same on a map never measured', [plainNo.length > 8, plainNo], [true, plainGame(true)]);
  // over the whole sweep: on a map never measured no line says a lane or a bunker as certain
  (function () {
    var S = sweep(), bad = [], n = 0;
    S.fields.forEach(function (b) {
      Object.keys(b.unmapped).forEach(function (t) {
        var l = b.unmapped[t];
        n++;
        if (/open lane|move to|get to|no known lane|lane closed|you are clear/i.test(t) || /^(lane_cover|lane_open|lane_heard_cover|shot_cover|cover_go|lane_clear)$/.test(l.id)) bad.push([b.name, l.id, t]);
        if (/_map$/.test(l.id) && l.id !== 'shot_cover_map' && l.show.indexOf('?') < 0) bad.push([b.name, l.id, l.show, 'lens text without a "?"']);
      });
    });
    check('mapped: over the sweep (' + n + ' lines made on maps never measured) no line says a lane, a bunker to take or a closed lane as certain, and the lens marks them with "?"', bad.length === 0 && n > 100, bad.slice(0, 4));
  })();
});

// =====================================================================================================================
section('fuzz', function () {
  var rnd = lcg(2026), v, prev = null, i, st, t = T0, threw = 0, before = faults.length, names = F.SPOTS.map(function (s) { return s.name; }).concat(['', 'nowhere', 'their X9', 42, null]);
  function pickOf(a) { return a[Math.floor(rnd() * a.length)]; }
  function junk() { return pickOf([undefined, null, NaN, Infinity, -1, 0, 1e15, 'x', {}, [], true, 3.7, T0]); }
  function maybe(vv) { return rnd() < 0.12 ? junk() : vv; }
  function player(n) {
    if (rnd() < 0.04) return junk();
    return { id: maybe(pickOf(['e', 't', 'c']) + Math.floor(rnd() * n)), team: maybe(pickOf(['us', 'them', 'them'])), x: maybe(rnd() * 120 - 60), y: maybe(rnd() * 150 - 75),
      spot: maybe(pickOf(names)), seenAt: maybe(t - Math.floor(rnd() * 30000)), out: maybe(rnd() < 0.2), outAt: maybe(t - Math.floor(rnd() * 4000)), src: maybe(pickOf(['spot', 'call', 'cam', undefined])), pinnedAt: maybe(rnd() < 0.1 ? t : 0) };
  }
  v = VOICE.create({ now: function () { return t; }, random: rnd });
  for (i = 0; i < 3000; i++) {
    t += Math.floor(rnd() * 3000);
    st = rnd() < 0.05 ? junk() : { alive: maybe({ us: maybe(Math.floor(rnd() * 6)), them: maybe(Math.floor(rnd() * 6)) }), point: maybe(rnd() < 0.5 ? { startedAt: maybe(t - Math.floor(rnd() * 200000)), lengthSec: maybe(180) } : null),
      me: maybe(rnd() < 0.7 ? { x: maybe(40), y: maybe(30), spot: maybe(pickOf(names)) } : null), players: maybe(Array.apply(null, Array(Math.floor(rnd() * 9))).map(function () { return player(9); })),
      shot: maybe(rnd() < 0.2 ? { id: maybe('e' + Math.floor(rnd() * 9)), at: maybe(t - Math.floor(rnd() * 5000)) } : null), uavUntil: maybe(rnd() < 0.1 ? t + 8000 : 0) };
    try {
      U(v, rnd() < 0.05 ? junk() : prev, st, maybe({ F: maybe(F), now: maybe(t), spotterOn: maybe(rnd() < 0.8), offline: rnd() < 0.03 ? true : undefined,
        track: maybe(rnd() < 0.3 ? { enemies: maybe({ e1: maybe({ spot: maybe(pickOf(names)), x: maybe(10), y: maybe(-20), lastAt: maybe(t - 25000), out: maybe(false), pinnedUntil: maybe(0) }) }) } : undefined),
        lost: maybe(rnd() < 0.3 ? { e1: true, e2: maybe(true), zz: true } : undefined),
        threat: maybe(rnd() < 0.5 ? { lanes: maybe([{ spot: maybe(pickOf(names)), fresh: true, ageSec: 1 }]), alarm: maybe(rnd() < 0.5 ? pickOf(names) : null), cover: maybe(rnd() < 0.5 ? pickOf(names) : null) } : undefined) }));
    } catch (err) { threw++; }
    prev = st;
  }
  same('fuzz: 3000 random and malformed game states: update() never throws, inside or out', [threw, v.errors, v.lastError.slice(0, 200)], [0, 0, '']);
  check('fuzz: ...and every line it returned was well formed', faults.length === before, faults.slice(before, before + 3));
});

// =====================================================================================================================
section('rules', function () {
  check('rules: over the whole run (' + updates + ' calls of update(), ' + lineCount + ' lines) no call returned more than 2 lines', mostPerUpdate <= 2 && updates > 0, mostPerUpdate);
  check('rules: ...every list was in priority order (danger, IGL, event, hype)', unsorted === 0, unsorted);
  check('rules: ...and every line had sayable text (no digits, plain characters), lens text of at most 28 capitals, a priority, a key and a ttl', faults.length === 0,
    faults.slice(0, 4).map(function (f) { return [f[0], f[1] && f[1].id, f[1] && f[1].text, f[1] && f[1].show]; }));
});

done();
