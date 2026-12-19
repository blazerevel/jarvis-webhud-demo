// Fresh adversarial transcript set for the v0.7 callout pipeline. Written by an independent reviewer; expectations
// are hand rules (below), not the builder's fixtures.  node gen.js [seed] > testset.json
'use strict';
const L = require('./load.js');
let SEED = Number(process.argv[2] || 7);
function rnd() { SEED = (SEED * 1103515245 + 12345) % 2147483648; return SEED / 2147483648; }
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;

const NUMV = { one: ['one', '1', 'won', 'one', 'wan'], two: ['two', '2', 'to', 'too', 'two'], three: ['three', '3', 'tree', 'free', 'three'],
  four: ['four', '4', 'for', 'fore', 'four'], five: ['five', '5', 'fife', 'fire', 'five'], six: ['six', '6', 'sex', 'sicks', 'six'],
  seven: ['seven', '7', 'seven', 'heaven'], eight: ['eight', '8', 'ate', 'eight'], fifty: ['fifty', '50', 'fifteen', 'fitty', 'fifty'] };
const NUMCLEAN = { one: ['one', '1'], two: ['two', '2'], three: ['three', '3'], four: ['four', '4'], five: ['five', '5'], six: ['six', '6'], seven: ['seven', '7'], eight: ['eight', '8'], fifty: ['fifty', '50'] };
const WORDV = { snake: ['snake', 'snake', 'snakes', 'snack', 'sneak', 'the snake'], dorito: ['dorito', 'dorito', 'doritos', 'burrito', 'dorita', 'the dorito', 'torito'],
  maya: ['maya', 'mya', 'maya', 'mia', 'my a'], temple: ['temple', 'temple', 'tempo', 'temples'], can: ['can', 'can', 'cam', 'kan'],
  center: ['center', 'centre', 'middle', 'senator'], home: ['home', 'home', 'hum'], big: ['big'], brick: ['brick', 'brick', 'break'] };
const THEIR = ['their', 'there', "they're", 'their', 'the'];
const PREP = ['in', 'on', 'at', 'behind'];
const FILL = ['uh', 'um', 'dude', 'bro', 'yo', 'like', 'okay'];
const BANG = ['pop', 'pow', 'bang', 'the', 'a', 'uh'];

function sayB(F, name, level) {      // spoken bunker name, corrupted at level 0 (clean digits/words), 1 (homophones), 2 (word manglings too)
  return F.speakName(name).split(' ').map((w) => {
    if (NUMV[w]) return pick(level ? NUMV[w] : NUMCLEAN[w]);
    if (level >= 2 && WORDV[w]) return pick(WORDV[w]);
    return w;
  }).join(' ');
}
function noise(text, level) {      // filler words and gunfire fragments
  let w = text.split(' ');
  if (level >= 1 && chance(0.35)) w.splice(Math.floor(rnd() * (w.length + 1)), 0, pick(FILL));
  if (level >= 2 && chance(0.3)) w.splice(Math.floor(rnd() * (w.length + 1)), 0, pick(BANG));
  if (level >= 1 && chance(0.2)) w = [pick(FILL)].concat(w);
  return w.join(' ');
}
const sig = (cls, spot) => cls + '@' + (spot || '-');
const lane = (n) => { const m = /^([SD])\d+$/.exec(n); return m ? m[1] : ''; };

function build(id) {
  const F = L.loadField(L.FIELDS[id].layout), out = [];
  const ours = F.SPOTS.filter((s) => !/^their /.test(s.name) && s.name !== 'BASE').map((s) => s.name);
  const multi = ours.filter((n) => F.speakName(n).split(' ').length >= 2);
  const add = (cat, text, expect, note) => out.push({ field: id, cat, text, expect, note: note || '' });
  const laneOk = (n, team) => { const l = lane(n); if (!l) return []; const names = ours.filter((x) => lane(x) === l); return names.map((x) => sig('E', (team === 'them' ? 'their ' : '') + x) + '~'); };

  // 1. enemy callouts, light ASR (digits/words, fillers) -> enemy at THEIR bunker
  const ET = [['{B}', 1], ['their {B}', 1], ['one {P} {B}', 1], ['one {P} their {B}', 1], ["he's {P} {B}", 1], ['guy {P} {B}', 1],
    ['i see one {P} {B}', 1], ['eyes on {B}', 1], ['{B} is hot', 1], ['two on {B}', 2], ['paint from {B}', 1], ['he moved to {B}', 1], ['{B} {B}', 1]];
  for (let i = 0; i < 80; i++) {
    const b = i < 40 ? pick(multi) : pick(ours), t = pick(ET);
    const txt = noise(t[0].replace(/\{B\}/g, () => sayB(F, b, 0)).replace('{P}', pick(PREP)), 1);
    add('enemy_light', txt, [sig('E', 'their ' + b)], F.speakName(b).split(' ').length < 2 && t[0] === '{B}' ? 'one-word bare: miss allowed' : '');
  }
  // 2. enemy callouts, heavy ASR (homophones, mangled words, side word misheard, gunfire)
  for (let i = 0; i < 80; i++) {
    const b = i < 55 ? pick(multi) : pick(ours), t = pick(ET);
    const txt = noise(t[0].replace(/\{B\}/g, () => sayB(F, b, 2)).replace('{P}', pick(PREP)).replace('their', pick(THEIR)), 2);
    add('enemy_heavy', txt, [sig('E', 'their ' + b)]);
  }
  // 3. our side: me / teammate / our out, with "I'm" and "our" misheard
  const IM = ["i'm", 'im', 'i am', "i'm", 'um', 'and', 'i mean'], OUR = ['our', 'our', 'are', 'hour', 'or'];
  const OT = [['{I} in {B}', 'ME'], ['{I} at {B}', 'ME'], ['{I} behind {B}', 'ME'], ['moving to {B}', 'ME'], ['i made it to {B}', 'ME'],
    ['teammate {P} {B}', 'M'], ['my buddy is {P} {B}', 'M'], ['{O} {B} is out', 'XU'], ['we lost {B}', 'XU'], ['one of ours {P} {B}', 'M']];
  for (let i = 0; i < 50; i++) {
    const b = pick(ours), t = pick(OT), lvl = i < 20 ? 1 : 2;
    const txt = noise(t[0].replace('{I}', lvl > 1 ? pick(IM) : "i'm").replace('{O}', lvl > 1 ? pick(OUR) : 'our').replace('{P}', pick(PREP)).replace('{B}', sayB(F, b, lvl)), lvl);
    add('our_side', txt, [sig(t[1], b)]);
  }
  // 4. eliminations of theirs
  const XT = ['{B} is out', '{B} out', 'got him {P} {B}', '{B} down', '{B} is dead', 'one down {P} {B}'];
  for (let i = 0; i < 30; i++) {
    const b = i < 20 ? pick(multi) : pick(ours);
    add('out_them', noise(pick(XT).replace('{P}', pick(['at', 'on', 'in'])).replace('{B}', sayB(F, b, i < 12 ? 0 : 1)), 1), [sig('XO', 'their ' + b)]);
  }
  ['one down', 'got one', 'got him', "he's out", 'he is out', 'one more down', 'that is one', 'g1', 'gee too', 'got him got him', 'another one down', 'he is down', "he's down", 'eliminated one', 'got em'].forEach((t) =>
    add('out_them', t, [sig('XO', null)], 'no spot'));
  // 5. negations -> IGNORE
  const NT = ['no one {P} {B}', 'nobody {P} {B}', '{B} is clear', 'clear {B}', 'not {B}', '{B} empty', 'nothing {P} {B}', "{B}'s clear", 'no one at {B}',
    "he's not {P} {B}", 'nobody on {B} anymore', 'they left {B}', '{B} is empty now', 'is anyone {P} {B}', 'no {B}', 'nah not {B}', 'never mind {B}'];
  for (let i = 0; i < 34; i++) { const b = pick(multi); add('negation', noise(pick(NT).replace('{P}', pick(PREP)).replace('{B}', sayB(F, b, i < 17 ? 0 : 1)), i < 17 ? 0 : 1), ['IGNORE'], b); }
  // 6. chatter -> IGNORE
  const CH = ['nice shot', "let's go", "i'm out of paint", 'reload', 'where are they', 'two minutes', 'good game', "i'm good", 'you good', "i'm okay",
    'my hopper is jammed', 'i need air', "who's got paint", 'pod please', 'one more game', "i'm up", "i'm on", "i'm at", "i'm in", 'is it hot', 'water break',
    'nice one', 'good job', 'ref check', 'paint check', 'that was close', "he's good", 'he is out of paint', "he's out of air", 'go go go', 'push push', 'cover me',
    'watch my back', "i'm moving", 'time', 'how many left', 'ready', 'ready ready', 'gun up', 'barrel sock', 'masks on', 'ten seconds', 'my gun is out of air', 'two is out of paint',
    'i got you', 'i got it', 'we got this', "i'm hurt", 'ow that hurt', 'shoot shoot', 'keep shooting', 'stay there', 'hold', 'hold hold', 'nice move', 'bounce', 'it bounced',
    'that broke', 'wipe check', "i'm wiping", 'ref paint check', 'he wiped', 'come on ref', 'one more', 'last point', 'next game', 'switch hoppers', 'mine is out', 'two more minutes',
    'one minute', 'three two one', 'go', "who's in the snake", "what's in the snake", 'is snake two open', 'are you in snake two', 'stay in your bunker'];
  CH.forEach((t) => add('chatter', t, ['IGNORE']));
  for (let i = 0; i < 20; i++) add('chatter', noise(pick(CH), 2), ['IGNORE'], 'noisy');
  // 7. wrong-side traps: OUR side words must never become THEIR side
  const WT = ['our {B}', 'are {B}', 'hour {B}', '{B} our side', 'on our side {B}', 'my {B}', 'our {B} our {B}', 'one in our {B}', 'our side {B}', 'back on our {B}'];
  for (let i = 0; i < 30; i++) {
    const b = pick(multi), t = pick(WT);
    const ok = ['IGNORE', sig('E', b), sig('M', b), sig('ME', b)];
    add('wrong_side', t.replace(/\{B\}/g, () => sayB(F, b, i < 15 ? 0 : 1)), ok, 'any THEIR-side mark is wrong');
  }
  // 8. truncated by gunfire: a word lost (number, side or the bunker word) -> the right mark, a lane guess, or nothing
  for (let i = 0; i < 30; i++) {
    const b = pick(multi), full = sayB(F, b, 1).split(' '), how = i % 3;
    let txt, ok = ['IGNORE', sig('E', 'their ' + b)];
    if (how === 0) { txt = full.slice(0, -1).join(' '); ok = ok.concat(laneOk(b, 'them')); }            // number lost
    else if (how === 1) { txt = full.slice(1).join(' '); }                                               // first word lost: "two" or "fifty snake"
    else { txt = 'one in ' + full.join(' ').replace(/^\S+/, pick(BANG)); }
    add('truncated', noise(txt, 1), ok, b);
  }
  // 9. command phrases: with the wake word they act, without it they must not; near-misses must not
  const CMDS = [['lanes off', 'lanesoff'], ['guesses off', 'guessesoff'], ['new point', 'newpoint'], ['scratch that', 'undo'], ['switch sides', 'flip'], ['rec team', 'rec'], ['organized team', 'organized'], ['go quiet', 'quiet']];
  CMDS.forEach((c) => { add('command', 'jarvis ' + c[0], ['CMD:' + c[1]]); add('command', pick(['travis', 'jervis', 'jarvus']) + ' ' + c[0], ['CMD:' + c[1], 'IGNORE']); add('command_nowake', c[0], ['IGNORE']); });
  ['nervous new point', 'harvest new point', 'starbucks new point', 'that was a wreck team', 'what a wreck', 'no lanes here', 'guesses off the top of my head', 'switch sides after this',
    'new point coming', 'we start new point', 'reset reset', 'service stop', 'travis stop', 'travis reset', 'nice job travis', 'jar this undo', 'scratch my back', 'garbage undo',
    'harvest switch sides', 'office switch sides', 'their new point', 'start over'].forEach((t) => add('command_nowake', t, ['IGNORE']));
  return out;
}
const all = build('maui').concat(build('sunol'));
process.stdout.write(JSON.stringify(all, null, 1));
