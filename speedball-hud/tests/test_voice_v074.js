// v0.7.4: the fuzzy step after the recogniser (public/asrfix.js ASRFIX.better, run by hud.html heardBetter) and the
// exact parser (public/callouts.js) must never turn a mishearing into a WRONG mark. A missed callout is fine; a wrong
// bunker, a wrong side, a made-up elimination or a command nobody gave is not.
//     ASR=off node tests/test_voice_v074.js          (part B loads hud.html in the fake page; no speech helper needed)
// Part A runs the same steps hud.html hear() runs (exact parse, then ASRFIX.better, then the second reading) on the two
// real fields. Part B says the same sentences to the real page (hud.html in tests/lens_harness/fakedom.js).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), Module = require('module');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
const C = require(path.join(PUB, 'callouts.js')), X = require(path.join(PUB, 'asrfix.js')), FIELDS = require(path.join(PUB, 'fields.js'));
let fails = 0, total = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
function section(s) { console.log('\n# ' + s); }

// ---------- part A: the modules, as hud.html hear() uses them ----------
function loadField(layout) {
  const box = { window: {}, module: { exports: {} }, console };
  vm.runInNewContext(fs.readFileSync(path.join(PUB, 'field.js'), 'utf8'), box);
  const F = box.module.exports && typeof box.module.exports.load === 'function' ? box.module.exports : box.window.FIELD;
  F.load(layout);
  return F;
}
const FD = {};
function fd(id) { if (!FD[id]) { const F = loadField(FIELDS[id].layout), voc = C.vocabulary(F); FD[id] = { F, voc, words: X.words(voc) }; } return FD[id]; }
// hud.html hear() for the server path (via 'ears'), with the first and the second reading
function hear(field, text, alt, extra) {
  const f = fd(field), ctx = Object.assign({ F: f.F, state: { players: [] }, now: 1000000 }, extra || {});
  const parse = (u) => C.parse(u, ctx), better = (u, noMatch) => X.better(u, parse, { voc: f.voc, words: f.words, noMatch });
  text = String(text || '').trim(); alt = String(alt || '').trim();
  let altOnly = false;
  if (!text && alt) { text = alt; alt = ''; altOnly = true; }
  let res = parse(text);
  if (res.kind === 'none') {
    res = better(text, altOnly) || res;
    if (res.kind === 'none' && alt && alt.toLowerCase() !== text.toLowerCase() && !X.negated(text) && !X.isLens(text)) {
      let r2 = parse(alt);
      if (!/^(event|question|command)$/.test(r2.kind)) r2 = better(alt, true);
      if (r2 && /^(event|question|command)$/.test(r2.kind)) { r2.fixedFrom = text; r2.alt = true; res = r2; }
    }
  }
  // the command dispatch in hear(): new point / switch sides only from the exact words with the wake word in that breath
  if (res.kind === 'command' && (res.via === 'fix' || res.via === 'match' || res.matched ||
      ((res.command === 'newpoint' || res.command === 'flip') && !(res.wokeHere === true && !res.fixedFrom)))) return { kind: 'none', ignoredCommand: res.command };
  return res;
}
function sig(r) {
  if (!r || r.kind === 'none') return 'IGNORE';
  if (r.kind === 'command') return 'CMD:' + r.command;
  if (r.kind === 'question') return 'Q:' + r.question;
  return r.events.map((e) => (e.t === 'out' ? (e.me ? 'MEOUT' : e.team === 'us' ? 'XU' : 'XO') : e.t === 'enemy' ? 'E' : e.t === 'mate' ? 'M' : e.t === 'me' ? 'ME' : e.t)
    + '@' + (e.spot || '-') + (e.approx ? '~' : '')).join(',');
}
const theirs = (s) => /@their /.test(s);
const ours = (s) => /@(?!their )[A-Z]/.test(s) || /^(XU|ME|M|MEOUT)@/.test(s);
function is(field, text, want, alt) { const s = sig(hear(field, text, alt)); check(field + ': ' + JSON.stringify(text) + (alt ? ' / alt ' + JSON.stringify(alt) : '') + ' -> ' + want, s === want, s); }
function never(field, text, bad, why, alt) { const s = sig(hear(field, text, alt)); check(field + ': ' + JSON.stringify(text) + (alt ? ' / alt ' + JSON.stringify(alt) : '') + ' never ' + why, !bad(s), s); }

section('1. side: "our / hour / are / my" never becomes THEIR, "their / there" never OURS');
['maui', 'sunol'].forEach((f) => {
  ['our snake two', 'hour snake two', 'are snake 4', 'hour dorito five', 'are dorito 3', 'our dorito 2', 'hour temple 50', 'or snake one',
    'our snake two our snake two', 'one in our snake fifty', 'on our side snake one', 'snake four our side', 'back on our dorito 4', 'my dorito two',
    'hour snakes fifteen is out', 'are sneak fifteen is out', 'our dorito sicks is out', 'are home is out', 'or uh snack uh 1 is out', 'hour snake too down']
    .forEach((t) => never(f, t, theirs, 'marks THEIR side'));
  ['their snake two', 'there snake to', "they're dorito free", 'their dorito sicks is out', 'there snake fifty pinned']
    .forEach((t) => never(f, t, (s) => /^(XU|ME|M|MEOUT)@/.test(s) || /@(?!their )[A-Z]/.test(s), 'marks OUR side'));
});
is('sunol', 'hour snakes fifteen is out', 'XU@S50');
is('maui', 'are sneak fifteen is out', 'XU@S50');
is('sunol', 'or uh snack uh 1 is out', 'XU@S1');
never('maui', 'are can fifty dorito', theirs, 'marks THEIR side'); never('maui', 'are can 50 dorito', theirs, 'marks THEIR side');
is('maui', 'our maya 2', 'IGNORE');
is('sunol', 'hour dorito five', 'IGNORE');
is('sunol', "they're dorito free", 'E@their D3');
// the candidate list holds OUR forms now, and the match itself keeps to the side said
check('match: "hour dorito five" is never matched to a THEIR sentence', !/their/.test((X.match('hour dorito five', fd('sunol').voc, { min: 0.8 }) || { text: '' }).text), X.match('hour dorito five', fd('sunol').voc, { min: 0.8 }));
check('match: "are snake 4" is never matched to a THEIR sentence', !/their/.test((X.match('are snake 4', fd('sunol').voc, { min: 0.8 }) || { text: '' }).text), X.match('are snake 4', fd('sunol').voc, { min: 0.8 }));
check('candidates include OUR forms', X.candidates(fd('sunol').voc).some((c) => c.text === 'our snake two is out'));

section('2. negation: no mark from "no / not / nobody / clear / empty / gone from ..."; the second reading never overrides it');
['maui', 'sunol'].forEach((f) => {
  ['clear dorito one', 'no one on snake two', "I'm not in snake two", 'no one at snake fifty', 'nobody on snake 3 anymore', 'dorito 1 empty', 'snake to empty',
    "snake 2's clear", 'nothing on dorito one', 'nah not dorito 2', 'never mind snake four', "he's not behind dorito two", 'no dorito for okay',
    'he is gone from snake two', 'not snake five', "there's no one in snake 2", 'clear temple three', 'none on dorito two']
    .forEach((t) => never(f, t, (s) => s !== 'IGNORE', 'gives a mark'));
  never(f, 'no one on snake two', (s) => s !== 'IGNORE', 'is overridden by the second reading', 'one on snake two');
  never(f, 'clear dorito one', (s) => s !== 'IGNORE', 'is overridden by the second reading', 'their dorito one');
  never(f, "i'm not in snake two", (s) => s !== 'IGNORE', 'is overridden by the second reading', "i'm in snake two");
});
check('ASRFIX.better() gives nothing for a sentence with "not"', X.better('not snack too', (u) => C.parse(u, { F: fd('maui').F, state: null, now: 1 }), { voc: fd('maui').voc }) === null);

section('3. eliminations: only with an out-word said; "I\'m good" is never YOU\'RE OUT; "he is out" is a count, not a bunker');
['maui', 'sunol'].forEach((f) => {
  ["i'm good", "i'm okay", "i'm up", "i'm on", "i'm at", "i'm in", "i'm hurt", "i'm bro hurt", 'pop i\'m dude in', "i'm wiping", 'snake 50 is dude hot', 'snake fifty is dude hot',
    'dorito two is hot', 'snake two is dad', 'snake to is hat']
    .forEach((t) => never(f, t, (s) => /^(XO|XU|MEOUT)@/.test(s), 'makes someone out'));
  is(f, 'he is out', 'XO@-'); is(f, "he's down", 'XO@-'); is(f, "he's out", 'XO@-'); is(f, 'one out', 'XO@-'); is(f, 'he is down', 'XO@-');
  never(f, 'he is out', (s) => s.indexOf('HOME') >= 0, 'is a bunker');
  never(f, "he's out of paint", (s) => s !== 'IGNORE', 'is an elimination');
});
check('a fuzzy reading with an out event and no out-word in the raw words is refused',
  X.allowed('snake fifty is dude hot', 'snake fifty is dead', { kind: 'event', events: [{ t: 'out', team: 'them', spot: 'their S50' }] }, fd('sunol').words) === false);

section('4. commands: never from the fuzzy step; new point / switch sides / reset need the wake word in the same breath');
['maui', 'sunol'].forEach((f) => {
  ['nervous new point', 'harvest new point', 'starbucks new point', 'jar this undo', 'harvest switch sides', 'office switch sides', 'garbage undo',
    'service stop', 'service new point', 'travis stop', 'travis reset', 'travis new point', 'travis switch sides', 'nice job travis', 'scratch my back',
    'new point coming', 'their new point', 'start over', 'reset reset', 'jarva new point', 'jorvis switch sides', 'charvis reset', 'jarvy lanes off', 'jarva go quiet']
    .forEach((t) => never(f, t, (s) => /^CMD:/.test(s), 'gives a command'));
  is(f, 'jarvis new point', 'CMD:newpoint'); is(f, 'jarvis switch sides', 'CMD:flip'); is(f, 'jarvis reset', 'CMD:newpoint'); is(f, 'jarvus lanes off', 'CMD:lanesoff');
  is(f, "travis who's left", 'Q:who');
  // carry-over: "Jarvis" ... "new point" within 6 s: not taken; "who's left" and "scratch that" still are
  const W = { wakeAt: 1000000 - 2000 };
  is(f, "who's left", 'IGNORE');
  check(f + ': "Jarvis" ... "new point" (carry-over) is not a new point', sig(hear(f, 'new point', '', W)) === 'IGNORE', sig(hear(f, 'new point', '', W)));
  check(f + ': "Jarvis" ... "switch sides" (carry-over) is not a flip', sig(hear(f, 'switch sides', '', W)) === 'IGNORE', sig(hear(f, 'switch sides', '', W)));
  check(f + ': "Jarvis" ... "reset" (carry-over) is not a new point', sig(hear(f, 'reset', '', W)) === 'IGNORE', sig(hear(f, 'reset', '', W)));
  check(f + ': "Jarvis" ... "who\'s left" (carry-over) still a question', sig(hear(f, "who's left", '', W)) === 'Q:who', sig(hear(f, "who's left", '', W)));
  check(f + ': "Jarvis" ... "scratch that" (carry-over) still undoes', sig(hear(f, 'scratch that', '', W)) === 'CMD:undo', sig(hear(f, 'scratch that', '', W)));
});
check('"service" is no longer a wake word', C.WAKE_WORDS.indexOf('service') < 0, C.WAKE_WORDS);
check('parse: "travis new point" is not a command (travis wakes questions only)', C.parse('travis new point', { F: fd('maui').F, now: 1 }).kind !== 'command');
check('parse: "jarvis new point" says it heard the wake word here', C.parse('jarvis new point', { F: fd('maui').F, now: 1 }).wokeHere === true);
check('match: no candidate is a "jarvis ..." sentence', !X.candidates(fd('maui').voc).some((c) => /jarvis/.test(c.text)));
check('ASRFIX.allowed refuses a command', X.allowed('harvest new point', 'jarvis new point', { kind: 'command', command: 'newpoint' }, fd('maui').words) === false);

section('5. "fifteen" is fifty inside a name of several words; one bunker never splits in two');
is('maui', 'can fifteen dorito', 'E@their CAN 50 D');
is('maui', 'paint from can fifteen dorito', 'shot@their CAN 50 D');
is('maui', 'can fifteen snake out', 'XO@their CAN 50 S');
is('sunol', 'temple fifteen snake', 'E@their TEMPLE 50 S');
is('maui', 'snake fifteen', 'E@their S50');
never('sunol', 'one in the fifty snake', (s) => s.indexOf('S50') >= 0, 'reads "fifty snake" as S50 where TEMPLE 50 S exists');
never('maui', 'can fifteen dorito', (s) => s.split(',').length > 1, 'gives two marks');

section('6. numbers: sound-alikes are compared as numbers; the fuzzy step never changes a number; no nearest bunker for a missing one');
['sunol', 'maui'].forEach((f) => {
  is(f, 'dorito free', 'E@their D3'); is(f, 'snake fire', 'E@their S5'); is(f, 'dorito for', 'E@their D4'); is(f, 'dorito fore', 'E@their D4');
  is(f, 'snake to', 'E@their S2'); is(f, 'dorito won', 'E@their D1');
  never(f, 'eyes on snack dude free', (s) => s !== 'IGNORE' && s !== 'E@their S3', 'changes the number 3');
  never(f, 'sneak free', (s) => s !== 'IGNORE' && s !== 'E@their S3', 'changes the number 3');
  never(f, 'snack fore', (s) => s !== 'IGNORE' && s !== 'E@their S4', 'changes the number 4');
});
is('sunol', 'dorito ate', 'E@their D8');
is('maui', 'dorito ate', 'IGNORE');
is('maui', 'dorito eight', 'IGNORE');
is('maui', 'snake seven', 'IGNORE');
never('maui', 'burrito ate', (s) => s !== 'IGNORE', 'marks a bunker Maui does not have');
check('match: "dorito ate" on Maui has no candidate (no D8 there)', X.match('dorito ate', fd('maui').voc, { min: 0.8 }) === null, X.match('dorito ate', fd('maui').voc, { min: 0.8 }));
check('sound key: four / for / free / fire collide, so numbers are compared as numbers', X.key('four') === X.key('free'));

section('7. "my" is our side, never MAYA');
is('maui', 'my two', 'IGNORE');
never('maui', 'my two is out', (s) => /MAYA/.test(s), 'is MAYA');
never('maui', 'my one', (s) => /MAYA/.test(s), 'is MAYA');
check('fix: "my two" stays "my two"', X.fix('my two', fd('maui').words) === 'my two', X.fix('my two', fd('maui').words));
is('maui', 'mya two', 'E@their MAYA 2'); is('maui', 'mia one', 'E@their MAYA 1'); is('maui', 'mayan two', 'E@their MAYA 2'); is('maui', 'one in my a two', 'E@their MAYA 2');

section('8. filler is not a teammate\'s name, and is taken off the front');
['maui', 'sunol'].forEach((f) => {
  is(f, 'dude their snake two', 'E@their S2'); is(f, 'bro their dorito three', 'E@their D3'); is(f, 'like their snake one', 'E@their S1');
  is(f, 'yo their snake two', 'E@their S2'); is(f, 'okay their dorito two', 'E@their D2'); is(f, 'so their snake two', 'E@their S2');
  ['okay moving to snake two', 'bro moving to snake two', 'yo moving to snake two', 'dude moving to snake two', 'man moving to snake two', 'like moving to snake two']
    .forEach((t) => never(f, t, (s) => /^M@/.test(s), 'is a teammate named by the filler'));
});
is('maui', 'okay moving to maya too', 'ME@MAYA 2');

section('9. a word that is a name inside JavaScript never crashes the fix-up');
['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'constructor snake two', 'prototype', '__defineGetter__'].forEach((t) => {
  let err = null, r;
  try { X.fix(t, fd('maui').words); r = hear('maui', t); X.match(t, fd('maui').voc, { min: 0.8 }); } catch (e) { err = e.message; }
  check('no crash: ' + JSON.stringify(t), !err, err || sig(r));
});

section('10. the lens\' own words ("·") are never a callout, fixed or not');
['maui', 'sunol'].forEach((f) => {
  is(f, 'snake two \u00b7 out', 'IGNORE'); is(f, 'ENEMY \u00b7 THEIR S2', 'IGNORE'); is(f, 'DOWN \u00b7 THEIR D2', 'IGNORE');
  never(f, 'snake two \u00b7 out', (s) => s !== 'IGNORE', 'is overridden by the second reading', 'snake two out');
});
check('ASRFIX.better() on lens text: nothing', X.better('snake two \u00b7 out', (u) => C.parse(u, { F: fd('maui').F, now: 1 }), { voc: fd('maui').voc }) === null);

section('still heard (the fixes do not cost the callouts they should not)');
is('sunol', "they're dorito free", 'E@their D3'); is('maui', 'sneak fitty', 'E@their S50'); is('maui', 'one at hum', 'E@their HOME');
is('sunol', 'tempo too', 'E@their TEMPLE 2'); is('maui', 'their snake too', 'E@their S2'); is('maui', 'im in snack too', 'ME@S2');
is('maui', 'snake two is out', 'XO@their S2'); is('maui', 'our snake two is out', 'XU@S2');

// ---------- part B: the real page ----------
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
let make = null;
try { make = require('./lens_harness/fakedom.js'); } catch (e) { make = null; }
function wav(file) { const b = fs.readFileSync(file); let o = 12, d = null; while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'data') d = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); } const x = new Float32Array(d.length / 2); for (let i = 0; i < x.length; i++) x[i] = d.readInt16LE(i * 2) / 32768; return x; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ANSWER = { ok: true, text: '', alt: '' };
function fakeEars(u) {
  const j = /^ears\?/.test(u) ? (/end=1/.test(u) ? ANSWER : null) : { ok: true, model: 'fake' };
  return Promise.resolve({ ok: true, status: j ? 200 : 204, json: () => Promise.resolve(j || {}), text: () => Promise.resolve(JSON.stringify(j || {})) });
}
function fakeMic(win) {
  const mic = { node: null, queue: [] };
  win.navigator.mediaDevices = { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{}] }) };
  win.AudioContext = class { constructor() { this.sampleRate = 16000; this.state = 'running'; this.destination = {}; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { const n = { connect() {}, disconnect() {}, onaudioprocess: null }; mic.node = n; return n; } resume() {} close() {} };
  win.Float32Array = Float32Array; win.Uint8Array = Uint8Array;
  mic.pump = () => { if (!mic.node || !mic.node.onaudioprocess) return; const b = new Float32Array(4096); let i = 0; while (i < 4096 && mic.queue.length) { const q = mic.queue[0]; const k = Math.min(4096 - i, q.x.length - q.at); b.set(q.x.subarray(q.at, q.at + k), i); i += k; q.at += k; if (q.at >= q.x.length) mic.queue.shift(); }
    for (let j = i; j < 4096; j++) b[j] = (Math.random() * 2 - 1) * 0.0005; mic.node.onaudioprocess({ inputBuffer: { getChannelData: () => b } }); };
  mic.say = (x) => mic.queue.push({ x, at: 0 });
  return mic;
}
(async () => {
  section('B. the real page (hud.html in the fake page)');
  if (!make) { console.log('SKIP  tests/lens_harness/fakedom.js not loadable'); return done(); }
  let mic;
  const p = make(PUB, '?room=maui', { extend: (win) => { mic = fakeMic(win); const stub = win.fetch; win.fetch = (u, o) => /^ears(\?|$)/.test(u) ? fakeEars(u, o) : stub(u, o); } });
  await p.advance(300);
  const btn = p.els.fields && p.els.fields.children.find((b) => b.dataset && b.dataset.field === 'maui');
  if (btn) btn._l.click({ preventDefault() {} });
  const run = async (ms) => { for (let t = 0; t < ms; t += 256) { mic.pump(); await p.advance(256, 64); await sleep(5); } };
  await run(1500);
  const H = p.win.__hud;
  const quiet = async () => { for (let i = 0; i < 80 && !H.quiet(); i++) await run(256); };
  const said = async (t) => { await quiet(); const o = H.hear(t); await run(300); return o; };
  let o;
  o = await said('hour dorito five'); check('page: "hour dorito five" marks nothing', !(o.parse && o.parse.kind === 'event'), o.parse && sig(o.parse));
  o = await said('are snake 4'); check('page: "are snake 4" marks nothing on their side', !(o.parse && o.parse.kind === 'event' && theirs(sig(o.parse))), o.parse && sig(o.parse));
  o = await said('no one at snake fifty'); check('page: "no one at snake fifty" marks nothing', !(o.parse && o.parse.kind === 'event'), o.parse && sig(o.parse));
  o = await said("i'm good"); check('page: "I\'m good" is not YOU\'RE OUT', !(o.parse && o.parse.kind === 'event'), o.parse && sig(o.parse));
  o = await said('he is out'); check('page: "he is out" is a count, never HOME', o.parse && sig(o.parse) === 'XO@-', o.parse && sig(o.parse));
  const side0 = H().side;
  o = await said('harvest switch sides'); check('page: "harvest switch sides" does not flip', H().side === side0 && !(o.parse && o.parse.kind === 'command'), { side: H().side, parse: o.parse && sig(o.parse) });
  o = await said('harvest new point'); check('page: "harvest new point" is no command', !(o.parse && o.parse.kind === 'command') && !o.said, o.parse && sig(o.parse));
  o = await said('jarvis'); o = H.hear('switch sides'); await run(300);
  check('page: "Jarvis" ... "switch sides" (carry-over) does not flip', H().side === side0, { side: H().side, parse: o.parse && sig(o.parse), said: o.said });
  o = await said('jarvis'); o = H.hear('new point'); await run(300);
  check('page: "Jarvis" ... "new point" (carry-over) is not a new point', !/new point/i.test(o.said || ''), o.said);
  o = await said('jarvis switch sides'); check('page: "Jarvis, switch sides" in one breath still flips', H().side !== side0, { side: H().side, said: o.said });
  o = await said('snake two \u00b7 out'); check('page: lens words are never a callout', !(o.parse && o.parse.kind === 'event'), o.parse && sig(o.parse));
  o = await said('constructor'); check('page: "constructor" does not break the fix-up', !(H().modErrors && H().modErrors.asrfix), H().modErrors);

  // the second reading on the server path: it never overrides a "no" in the first
  const clips = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ears', 'index.json'), 'utf8'));
  const clip = wav(path.join(__dirname, 'fixtures', 'ears', clips[0].file));
  async function ear(ans) {
    ANSWER = ans; const prev = H().heard; mic.say(clip);
    for (let t = 0; t < 8000; t += 256) { await run(256); if (H().heard !== prev) break; }
    await run(800); await quiet(); return H();
  }
  let h = await ear({ ok: true, text: 'no one on snake two', alt: 'one on snake two' });
  check('page/ears: first reading "no one on snake two", second "one on snake two": the second is not used', !/^one on snake two$/i.test(h.heard || ''), h.heard);
  h = await ear({ ok: true, text: 'clear dorito one', alt: 'their dorito one' });
  check('page/ears: first reading "clear dorito one", second "their dorito one": the second is not used', !/^their dorito one$/i.test(h.heard || ''), h.heard);
  h = await ear({ ok: true, text: 'They are competing', alt: 'their maya two' });
  check('page/ears: a second reading still works where the first says nothing', /maya two/i.test(h.heard || ''), h.heard);
  done();
})().catch((e) => { check('part B ran', false, String(e && e.stack || e)); done(); });
function done() { console.log('\nTOTAL ' + (total - fails) + ' / ' + total + (fails ? '   (' + fails + ' FAILED)' : '')); process.exit(fails ? 1 : 0); }
