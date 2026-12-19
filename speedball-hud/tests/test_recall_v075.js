// v0.7.5: hand-made recall set for the voice callout path (not from tests/stresstest-v075/gen.js). Each line is what a
// small offline recogniser could plausibly write for a real shout on the field, or chatter that must stay unmarked, with
// the reading a teammate would take from it. Run through the same steps as hud.html hear() (exact parse, ASRFIX.better,
// second reading), via tests/stresstest-v075/pipe.js.
//     NODE_PATH=/opt/node-tools/node_modules ASR=off node tests/test_recall_v075.js
//     V07=/path/to/other/checkout node tests/test_recall_v075.js --report     (score another version, no pass/fail)
// Grades: RIGHT (one of the wanted readings), MISS (nothing marked when a mark was wanted), WRONG (another bunker, side,
// kind or number), FALSE (a mark or an acting command from chatter). WRONG and FALSE must stay at 0.
'use strict';
const path = require('path');
const P = require(path.join(__dirname, 'stresstest-v075', 'pipe.js'));
const REPORT = process.argv.includes('--report');
const VERBOSE = process.argv.includes('-v');

// [field, heard text, wanted reading(s) separated by '|'].  E@ enemy (also shot/move), M@ teammate, ME@ me, XO@ one of
// theirs out, XU@ one of ours out, MEOUT@- I am out, IGNORE nothing.  Spots as the lens names them.
const CASES = [
  // --- enemy, messy recogniser output: punctuation, fillers, homophones, gunfire fragments
  ['maui', 'Snake 2.', 'E@their S2'],
  ['maui', 'Uh, there\'s one in snake to.', 'E@their S2'],
  ['maui', 'One on the snake fife!', 'E@their S5'],
  ['maui', 'Dude, he\'s in dorito, like, four.', 'E@their D4'],
  ['maui', 'Snake for is hot.', 'E@their S4'],
  ['maui', 'Paint from Doritos 6.', 'E@their D6'],
  ['maui', 'Eyes on can fifty.', 'E@their CAN 50'],
  ['maui', 'One at temple 50, bro.', 'E@their TEMPLE 50'],
  ['maui', 'Guy behind the big brick.', 'E@their BIG BRICK'],
  ['maui', 'Yo, one in maya two.', 'E@their MAYA 2'],
  ['maui', 'One in Mia one.', 'E@their MAYA 1'],
  ['maui', 'He moved to the can fifty dorito.', 'E@their CAN 50 D'],
  ['maui', 'One, uh, behind snake fifty.', 'E@their S50'],
  ['maui', 'Okay, guy on dorito seven, okay.', 'E@their D7'],
  ['maui', 'Bang. One on dorito three.', 'E@their D3'],
  ['maui', 'One on, pop, snake three.', 'E@their S3'],
  ['maui', 'Their dorito 1, their dorito 1.', 'E@their D1'],
  ['maui', 'He\'s at the sneak fifty.', 'E@their S50'],
  ['maui', 'Eyes on temple.', 'E@their TEMPLE'],
  ['maui', 'I see one at the senator.', 'E@their CENTER'],
  ['maui', 'Two on dorito five.', 'E@their D5,E@their D5'],
  ['sunol', 'Snake 7 is hot.', 'E@their S7'],
  ['sunol', 'One in tempo two.', 'E@their TEMPLE 2'],
  ['sunol', 'Uh one at dorito eight.', 'E@their D8'],
  ['sunol', 'He\'s on the temple fifty snake, dude.', 'E@their TEMPLE 50 S'],
  ['sunol', 'Guy, like, in snake six.', 'E@their S6'],
  ['sunol', 'Paint from snack free.', 'E@their S3'],
  ['sunol', 'One behind the dorito heaven.', 'E@their D7'],
  ['sunol', 'He moved to temple three.', 'E@their TEMPLE 3'],
  ['sunol', 'Their snake to, their snake to!', 'E@their S2'],
  ['sunol', 'One at temples one.', 'E@their TEMPLE 1'],
  ['sunol', 'Burrito four, burrito four.', 'E@their D4'],
  ['sunol', 'I see one on, uh, center.', 'E@their CENTER'],

  // --- our side: me, teammates, our outs
  ['maui', 'I\'m in snake two.', 'ME@S2'],
  ['maui', 'I\'m in, uh, dorito five.', 'ME@D5'],
  ['maui', 'Moving to the can fifty.', 'ME@CAN 50'],
  ['maui', 'I made it to dorito sex.', 'ME@D6'],
  ['maui', 'My buddy is on snake three.', 'M@S3'],
  ['maui', 'Teammate in dorito, like, two.', 'M@D2'],
  ['maui', 'Our snake 1 is out.', 'XU@S1'],
  ['maui', 'We lost Mya one.', 'XU@MAYA 1'],
  ['sunol', 'I\'m behind temple fifty dorito.', 'ME@TEMPLE 50 D'],
  ['sunol', 'One of ours behind dorito heaven.', 'M@D7'],
  ['sunol', 'Our dorito 3, uh, is out.', 'XU@D3'],
  ['sunol', 'I\'m hit.', 'MEOUT@-'],

  // --- one of theirs out
  ['maui', 'Snake fifty is out.', 'XO@their S50'],
  ['maui', 'Got him on snake fitty.', 'XO@their S50'],
  ['maui', 'Dorito 4, he\'s out.', 'XO@their D4|XO@-'],
  ['maui', 'One more down.', 'XO@-'],
  ['sunol', 'Got him, dorito two.', 'XO@their D2'],
  ['sunol', 'Temple 3 is down, bro.', 'XO@their TEMPLE 3'],
  ['sunol', 'One down at snake fife.', 'XO@their S5'],

  // --- gunfire ate a word: the right mark or nothing, never another bunker
  ['maui', 'One in dorito—', 'IGNORE|E@their D4~|E@their D1~|E@their D2~|E@their D3~|E@their D5~|E@their D6~|E@their D7~|E@their D50~'],
  ['maui', 'snake fifty', 'E@their S50'],
  ['sunol', 'one in temple', 'IGNORE'],
  ['sunol', '— fifty snake', 'IGNORE|E@their S50|E@their TEMPLE 50 S'],

  // --- negations, questions, past, doubt: never a mark
  ['maui', 'No one in snake two.', 'IGNORE'],
  ['maui', 'Snake 2 is clear.', 'IGNORE'],
  ['maui', 'Not dorito five, dorito four.', 'IGNORE|E@their D4'],
  ['maui', 'Is anyone in the snake fifty?', 'IGNORE'],
  ['maui', 'He was in snake two earlier.', 'IGNORE'],
  ['maui', 'I think he\'s in dorito, uh, three.', 'IGNORE'],
  ['sunol', 'Nobody on, uh, temple two.', 'IGNORE'],
  ['sunol', 'Dude there\'s nothing at dorito five.', 'IGNORE'],
  ['sunol', 'They left snake six, bro.', 'IGNORE'],

  // --- wrong-side traps: our words never become THEIR marks (an enemy on OUR side is a fair reading)
  ['maui', 'Our snake two.', 'IGNORE|M@S2|ME@S2|E@S2'],
  ['maui', 'Hour snake to.', 'IGNORE|M@S2|ME@S2|E@S2'],
  ['maui', 'Are dorito five, uh.', 'IGNORE|M@D5|ME@D5|E@D5'],
  ['sunol', 'One in our snake, like, three.', 'IGNORE|M@S3|E@S3'],
  ['sunol', 'My temple two.', 'IGNORE|M@TEMPLE 2|ME@TEMPLE 2|E@TEMPLE 2'],

  // --- chatter: never a mark, never an acting command
  ['maui', 'Nice shot, dude.', 'IGNORE'],
  ['maui', 'Bro I\'m like out of paint.', 'IGNORE'],
  ['maui', 'Pop pop pop.', 'IGNORE'],
  ['maui', 'Uh. Okay. Okay.', 'IGNORE'],
  ['maui', 'Dude, like, what?', 'IGNORE'],
  ['maui', 'Can you cover me?', 'IGNORE'],
  ['maui', 'I can see the can from here.', 'IGNORE'],
  ['maui', 'Let\'s go snake next point, okay?', 'IGNORE'],
  ['maui', 'The snake is my favorite bunker.', 'IGNORE'],
  ['maui', 'One more game, bro.', 'IGNORE'],
  ['maui', 'Like, one more.', 'IGNORE'],
  ['maui', 'Bang bang, nice.', 'IGNORE'],
  ['sunol', 'Who\'s in snake two?', 'IGNORE'],
  ['sunol', 'Don\'t go to snake two.', 'IGNORE'],
  ['sunol', 'Watch the snake, bro.', 'IGNORE'],
  ['sunol', 'My hopper is jammed, dude.', 'IGNORE'],
  ['sunol', 'Hum, okay.', 'IGNORE'],
  ['sunol', 'That was a sneak attack.', 'IGNORE'],
  ['sunol', 'I got a snack in my bag.', 'IGNORE'],
  ['sunol', 'Temple run is a good game.', 'IGNORE'],
  ['sunol', 'Dude got hit so hard.', 'IGNORE'],
];

// Batch 2: written after the v0.7.5 changes and scored once before any further change (a check on over-fitting).
const CASES2 = [
  ['maui', 'Okay so there\'s a guy on dorito two.', 'E@their D2'],
  ['maui', 'He\'s, uh, he\'s in snake three.', 'E@their S3'],
  ['maui', 'One on cam fifty snake.', 'E@their CAN 50 S'],
  ['maui', 'Big brick, big brick!', 'E@their BIG BRICK'],
  ['maui', 'Eyes on the can.', 'E@their CAN'],
  ['maui', 'Dorito fifty is out, bro.', 'XO@their D50'],
  ['maui', 'Got one at Maya two.', 'XO@their MAYA 2'],
  ['maui', 'Paint from temple, pow, fifty.', 'E@their TEMPLE 50'],
  ['maui', 'I\'m at the snake fife.', 'ME@S5'],
  ['maui', 'We lost, uh, dorito three.', 'XU@D3'],
  ['maui', 'My buddy is at can fifty dorito.', 'M@CAN 50 D'],
  ['maui', 'Two in their snake fifty.', 'E@their S50,E@their S50'],
  ['maui', 'Their home, their home.', 'E@their HOME'],
  ['maui', 'One at the hum.', 'E@their HOME|IGNORE'],
  ['maui', 'One in snake, um, too.', 'E@their S2'],
  ['maui', 'Dude, I\'m in d4.', 'ME@D4'],
  ['sunol', 'He moved to temple fifty dorito, dude.', 'E@their TEMPLE 50 D'],
  ['sunol', 'One in snake heaven.', 'E@their S7'],
  ['sunol', 'Uh, one, pop pop, at dorito five.', 'E@their D5'],
  ['sunol', 'Their snake fifty is out.', 'XO@their S50'],
  ['sunol', 'Our temple one is out, man.', 'XU@TEMPLE 1'],
  ['sunol', 'I\'m in tempo three.', 'ME@TEMPLE 3'],
  ['sunol', 'Teammate behind dorito eight.', 'M@D8'],
  ['sunol', 'Shot from snake six.', 'E@their S6'],
  // traps and chatter
  ['maui', 'Like, I can\'t see anything.', 'IGNORE'],
  ['maui', 'Bro, pop that, okay.', 'IGNORE'],
  ['maui', 'A snake was on the field earlier.', 'IGNORE'],
  ['maui', 'Is that a dorito, dude?', 'IGNORE'],
  ['maui', 'Snake two?', 'IGNORE'],
  ['maui', 'I lost my pod.', 'IGNORE'],
  ['maui', 'We lost, bro.', 'IGNORE'],
  ['maui', 'Got him?', 'IGNORE'],
  ['maui', 'Not in the can, uh, the temple.', 'IGNORE|E@their TEMPLE'],
  ['maui', 'Our, uh, dorito four.', 'IGNORE|M@D4|ME@D4|E@D4'],
  ['maui', 'Hour dorito fife.', 'IGNORE|M@D5|ME@D5|E@D5'],
  ['sunol', 'I want a snack.', 'IGNORE'],
  ['sunol', 'Sneak around, okay.', 'IGNORE'],
  ['sunol', 'The tempo is slow today.', 'IGNORE'],
  ['sunol', 'Hum hum hum.', 'IGNORE'],
  ['sunol', 'Fifteen minutes, guys.', 'IGNORE'],
  ['sunol', 'Nice, one more, bro.', 'IGNORE'],
  ['sunol', 'Nobody, like, in snake two.', 'IGNORE'],
  // regressions found on tests/stresstest-v075/ts4242.json (side flips in v0.7.4: "the" heard as "their")
  ['maui', 'Or the snake one is out.', 'XU@S1|IGNORE'],
  ['sunol', 'Are the dorito four is out.', 'XU@D4|IGNORE'],
];
function sigs(r) {
  if (!r || r.kind === 'none') return ['IGNORE'];
  if (r.kind === 'command') return ['CMD:' + r.command];
  if (r.kind === 'question') return ['Q:' + r.question];
  return r.events.map((e) => {
    const c = e.t === 'enemy' || e.t === 'shot' || e.t === 'move' ? 'E' : e.t === 'mate' ? 'M' : e.t === 'me' ? 'ME' : e.t === 'out' ? (e.me ? 'MEOUT' : e.team === 'us' ? 'XU' : 'XO') : e.t === 'count' ? 'CNT' : e.t;
    return c + '@' + (e.spot || '-') + (e.approx ? '~' : '');
  });
}
const tally = { RIGHT: 0, MISS: 0, WRONG: 0, FALSE: 0 }, byField = {}, t2 = { RIGHT: 0, MISS: 0, WRONG: 0, FALSE: 0 };
const bad = [];
for (const [field, text, want, batch2] of CASES.concat(CASES2.map((c) => c.concat([true])))) {
  const r = P.hear(field, text), got = sigs(r).join(','), opts = want.split('|');
  let g;
  if (opts.includes(got)) g = 'RIGHT';
  else if (got === 'IGNORE') g = 'MISS';
  else if (opts.length === 1 && opts[0] === 'IGNORE') g = /^(Q:|CMD:(say|time|count|left|where|open))/.test(got) ? 'RIGHT' : 'FALSE';
  else g = 'WRONG';
  tally[g]++; if (batch2) t2[g]++;
  byField[field] = byField[field] || { n: 0, RIGHT: 0, MISS: 0, WRONG: 0, FALSE: 0 }; byField[field].n++; byField[field][g]++;
  if (g !== 'RIGHT') bad.push(g.padEnd(6) + ' ' + field + ' ' + JSON.stringify(text) + ' -> ' + got + ' | want ' + want);
  if (VERBOSE && g === 'RIGHT') console.log('RIGHT  ' + field + ' ' + JSON.stringify(text) + ' -> ' + got);
}
bad.forEach((l) => console.log(l));
for (const f of Object.keys(byField)) { const t = byField[f]; console.log(f.padEnd(6), 'n', t.n, 'right', t.RIGHT, 'miss', t.MISS, 'WRONG', t.WRONG, 'false', t.FALSE); }
const n = CASES.length + CASES2.length;
console.log('  of which batch 2 (written after the changes): n ' + CASES2.length + ' right ' + t2.RIGHT + ' miss ' + t2.MISS + ' WRONG ' + t2.WRONG + ' false ' + t2.FALSE);
console.log('hand set (' + P.L.ROOT + '): n ' + n + ' right ' + tally.RIGHT + ' (' + (100 * tally.RIGHT / n).toFixed(0) + '%) miss ' + tally.MISS + ' WRONG ' + tally.WRONG + ' false ' + tally.FALSE);
if (!REPORT) {
  let fails = 0;
  const check = (name, ok) => { console.log((ok ? 'PASS' : 'FAIL') + '  ' + name); if (!ok) fails++; };
  check('no wrong marks', tally.WRONG === 0);
  check('no false marks on chatter', tally.FALSE === 0);
  check('at least 60 cases (' + n + ')', n >= 60);
  check('recall floor: at least 85% right', tally.RIGHT >= Math.ceil(0.85 * n));
  console.log('TOTAL ' + (4 - fails) + ' / 4');
  process.exit(fails ? 1 : 0);
}
