/* Callouts for the Speedball HUD (v0.4): what the player shouts, turned into game events.
   Loads in the glasses' browser (window.CALLOUTS) and in Node (require) for the team server and the tests.
   Pure functions only: no DOM, no timers, no clock of its own, nothing remembered between calls.

     CALLOUTS.parse(text, ctx)            what was said -> events, a question, a command, or nothing
     CALLOUTS.apply(state, events, now)   events -> a NEW game state (the one passed in is never changed)
     CALLOUTS.track(track, state, now)    Jarvis' memory of enemies, kept longer than the lens shows
     CALLOUTS.answer(question, ctx2)      a spoken answer and a lens line
     CALLOUTS.undo(state, before, after)  takes one applied callout back out of a state ("Jarvis, scratch that")
     CALLOUTS.settle(state)               drops a side-level guess once an exact mark stands on the same lane
     CALLOUTS.vocabulary(F)               at most 100 phrases, most useful first, to prime a speech recogniser for this field

   The rule above all others: when unsure, say nothing. A wrong mark on the map is far worse than a missed one.
   So a callout is taken only when EVERY word of it is understood; anything else comes back as kind 'none'.

   What it understands (tests/test_callouts.js has every phrase; tests/fixtures/callouts.json the same, for other languages):
   - Whose side: a bunker named in an enemy callout is THEIR side ("snake fifty" -> their S50). "I'm in ...", a teammate
     and "we lost ..." are OUR side. A spoken "our" / "their" always wins.
   - Bunker names come from the field in use (FIELD.SPOTS), in spoken forms and the usual manglings: "snake fifty",
     "snake 50", "snake five zero", "snake fifteen", "s fifty", "S50", "the fifty snake", "d two", "dorito to/too/2",
     "doritos two", "burrito two", "snake corner", "d c", "m t", "center/centre/middle". A lane number the field does
     not have ("snake three") is nothing.
   - One word alone is not a callout: "home", "middle", "cake", "snake" said once are nothing. Say "their home",
     "one at home", "snake fifty" - or shout the word twice ("home! home!"). A number is never a bunker on its own.
   - "the snake", "snake side", "dorito side" name a side, not a bunker. If someone was reported there in the last 30 s
     it means him. If not, the mark is a GUESS on the middle bunker of that lane and the event carries approx: true;
     it is spoken and shown as the side ("Their snake side. Enemy."), never as a bunker.
   - Moves: "he moved to / bumped to ..." is an enemy; "moving to ...", "I moved to ..." is me.
   - "G1", "G2", "two down", "that's two": each call is ONE more of theirs out (a running tally cannot be checked
     from here). "got two" is two.
   - Teammates by name: "<name> is in <bunker>" works for any name when the bunker is named clearly. With a roster
     (ctx.mates = ['will', ...]) also "<name> is home", "<name> is out".
   - Questions and commands need the wake word FIRST. Accepted as "Jarvis": jarvis, jarvus, jarvas, jervis, javis,
     service, travis, java's / javas, jar vis. "Jarvis" alone returns wake: true; pass ctx.wakeAt = that moment and
     the question may follow within 6 s. Commands: quiet, tactical, full, ring, field, newpoint, undo, and flip ("Jarvis,
     switch sides" / "swap sides" / "flip the map" / "we're on the other side": he now starts from the other end).
   - Real field names: "CAN 3" is also "can three"; a number at the end as heard ("cake to", "temple won", "knuckle for");
     a side letter at the end as Jarvis says it or as a letter ("CENTER D": "center dorito", "center d", "center dee";
     "BEAM S": "beam snake", "beam s"); "50 CAN" is "fifty can"; "MID CAN" also "middle can"; "MINI CAN" also "minnie can".
   - Doubt, denial, the past, a question mark, an order to a teammate ("snake fifty, go go go") are never callouts.
   - Jarvis is never heard as a callout (the glasses' microphones hear him): every confirmation and answer this module
     writes holds one of his own words ("you", "ago", "unknown", "unaccounted", "copy that"), which a callout never needs,
     and none of them is a command even right after "Jarvis". Lens lines read back as nothing too: any text with "·" in it
     (which no recogniser writes) is lens text. tests/test_callouts.js reads every one of them back to prove it.

   Beyond the written interface (all optional): events may carry approx: true (a side-level guess) and out events
   me: true ("I'm hit") and x, y; v0.7.6: a spotless out may carry side: 'S' | 'D' ("dorito out": which side lost one); marks keep approx; parse() also returns wake; ctx may carry wakeAt and mates;
   answer('repeat') reads ctx2.last (the voice's last line); ctx2.mapped === false (a field never measured on site, as
   FIELDS says) makes 'open' and 'go' say what the MAP says ("Map says no lane on you.", "Map says try dorito two.") with
   "?" or "MAP" on the lens; mapped true or not given: as before. */
(function () {
  'use strict';

  var STALE_MS = 10000;      // a mark leaves the lens at 10 s (lens rule)
  var KNOWN_MS = 30000;      // "the snake player" can be someone reported up to 30 s ago
  var TRACK_MS = 120000;     // Jarvis remembers an enemy's last spot for 2 minutes
  var PIN_MS = 10000;        // "pinned" holds for 10 s unless it is called again
  var WAKE_HOLD_MS = 6000;   // "Jarvis" ... pause ... "who's left": the question may follow within 6 s
  var DUP_OUT_MS = 20000;    // the same elimination reported twice within 20 s counts once
  var MAX_PLAYERS = 40, MAX_EVENTS = 8, MAX_SHOW = 28, MAX_TOKENS = 24, MAX_SEGS = 48;
  var MAX_LIST = 5;          // a side is five players: one callout may name up to five bunkers
  var MAX_AT_ONE = 3;        // at most three players fit one bunker ("four on D2" is taken as three)

  function bag(words) { var o = Object.create(null); words.split(' ').forEach(function (w) { if (w) o[w] = 1; }); return o; }
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function cap(s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  function copy(o) { var c = {}, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; return c; }

  // ---------- 1. speech -> words ----------
  var NUMWORD = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
    twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
  var CONTRACT = { "i'm": 'i am', im: 'i am', "he's": 'he is', hes: 'he is', "she's": 'she is', shes: 'she is', "it's": 'it is', its: 'it is',
    "that's": 'that is', thats: 'that is', "there's": 'there is', theres: 'there is', "they're": 'they are', theyre: 'they are',
    "we're": 'we are', "you're": 'you are', "who's": 'who is', whos: 'who is', "what's": 'what is', whats: 'what is',
    "where's": 'where is', wheres: 'where is', "i've": 'i have', ive: 'i have', "we've": 'we have', "they've": 'they have',
    "i'll": 'i will', "we'll": 'we will', "can't": 'cannot', cant: 'cannot', "don't": 'do not', dont: 'do not', "didn't": 'did not',
    "isn't": 'is not', isnt: 'is not', "aren't": 'are not', "wasn't": 'was not', "won't": 'will not', "ain't": 'is not',
    "doesn't": 'does not', "let's": 'let us', lets: 'let us', gonna: 'going to', gotta: 'got to', wanna: 'want to', nevermind: 'never mind' };
  var SPELL = { an: 'a', okay: 'ok', alright: 'ok', yea: 'yeah', yep: 'yeah', yup: 'yeah', ya: 'yeah', cuz: 'because', cause: 'because',
    coz: 'because', versus: 'vs', centre: 'center', dammit: 'damn' };
  var DROP = bag('the uh um er erm ah uhh umm hmm mm');

  function normalise(text) {
    var s = String(text == null ? '' : text).toLowerCase().replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'");
    var asked = s.indexOf('?') >= 0, lens = s.indexOf('\u00b7') >= 0;      // "·" is only ever on the lens: no recogniser writes it
    if (lens) return { raw: [], asked: asked, lens: true };
    s = s.replace(/\b([a-z])\.(?=\s|$|[a-z]\.)/g, '$1 ')            // "d.c." -> "d c"
      .replace(/[,;:!.\u2026\n\r]+/g, ' , ').replace(/&/g, ' and ').replace(/\+/g, ' plus ')
      .replace(/[^a-z0-9', ]+/g, ' ');
    return { raw: s.split(/\s+/).filter(Boolean), asked: asked };
  }
  // Words in one spelling: "I'm" -> i am, "S50" -> s 50, "fifty" -> 50, "D2's" -> d 2 is. "the" carries nothing and is dropped.
  function expand(raw) {
    var out = [];
    function push(w) {
      var m;
      if (!w) return;
      if ((m = /^(\d+)(v|vs|on)(\d+)$/.exec(w))) { out.push(String(Number(m[1])), m[2], String(Number(m[3]))); return; }
      if ((m = /^([a-z]+)(\d+)$/.exec(w))) { push(m[1]); out.push(String(Number(m[2]))); return; }
      if ((m = /^(\d+)(st|nd|rd|th|s)?$/.exec(w))) { out.push(String(Number(m[1]))); return; }
      if (Object.prototype.hasOwnProperty.call(NUMWORD, w)) { out.push(String(NUMWORD[w])); return; }
      if (DROP[w]) return;
      out.push(Object.prototype.hasOwnProperty.call(SPELL, w) ? SPELL[w] : w);
    }
    raw.forEach(function (w) {
      var m;
      if (w === ',') { out.push(','); return; }
      w = w.replace(/^'+|'+$/g, '');
      if (Object.prototype.hasOwnProperty.call(CONTRACT, w)) { CONTRACT[w].split(' ').forEach(push); return; }
      if ((m = /^(.+)'(s|re|ve|ll|d|m)$/.exec(w))) {
        push(m[1].replace(/'/g, ''));
        push({ s: 'is', re: 'are', ve: 'have', ll: 'will', d: '', m: 'am' }[m[2]]);
        return;
      }
      push(w.replace(/'/g, ''));
    });
    return out;
  }

  // The wake word, first thing in the utterance. Recognisers hear "Jarvis" in several ways; these few are accepted.
  // v0.7.4: "service" is no longer a wake word (it is an everyday word). "travis" is a teammate's name as often as a
  // mishearing: it wakes Jarvis for a QUESTION only, never for a command (WEAK).
  var WAKE = bag("jarvis jarvus jarvas jervis javis travis java's javas");
  var WEAK = bag('travis');
  var WAKE2 = { 'jar vis': 1 };
  var HAIL = bag('hey ok okay yo hi hello oh alright so and um uh');
  function wakeEnd(raw) {   // -> index of the first word after the wake word, or -1
    var i = 0, n = 0, w;
    wakeEnd.weak = false;
    while (raw[i] === ',') i++;
    while (HAIL[raw[i]] && n < 2) { i++; n++; while (raw[i] === ',') i++; }
    w = (raw[i] || '').replace(/^'+|'+$/g, '');
    if (WAKE[w] || WAKE[w.replace(/'s$/, '')]) { i++; wakeEnd.weak = !!WEAK[w]; }
    else if (WAKE2[w + ' ' + (raw[i + 1] || '')]) i += 2;
    else return -1;
    while (raw[i] === ',') i++;
    return i;
  }

  // ---------- 2. tiny pattern language ----------
  // Words are matched whole and in order. [a|b c] may be there; (a|b c) must be there.
  // S = one bunker, SS = one or more bunkers ("and" allowed between), N = a number, X = one name, XX = one to three words.
  function rx(dsl) {
    var out = '^', i = 0, n = dsl.length, ch, end, body;
    function alt(a) { return a.trim().replace(/\s+/g, ' '); }
    while (i < n) {
      ch = dsl.charAt(i);
      if (ch === ' ') { i++; continue; }
      if (ch === '[' || ch === '(') {
        end = dsl.indexOf(ch === '[' ? ']' : ')', i); body = dsl.slice(i + 1, end); i = end + 1;
        out += '(?:(?:' + body.split('|').map(alt).join('|') + ') )' + (ch === '[' ? '?' : '');
      } else {
        end = dsl.indexOf(' ', i); if (end < 0) end = n;
        body = dsl.slice(i, end); i = end;
        out += body === 'S' ? '(\u00a7\\d+) ' : body === 'SS' ? '((?:\u00a7\\d+ (?:(?:(?:and|plus|,) )+(?=\u00a7))?)+)' : body === 'N' ? '(\\d+) '
          : body === 'X' ? '([a-z]+) ' : body === 'XX' ? '((?:[a-z0-9]+ ){1,3})' : body + ' ';
      }
    }
    return new RegExp(out + '$');
  }

  // ---------- 3. questions and commands (only after the wake word) ----------
  var ASK = [
    ['question', 'who', 'who is (left|alive|up|still up|still alive|still in|where|out there|still out there|remaining)'],
    ['question', 'who', 'who (do|did) they have [left|alive|up]'],
    ['question', 'who', 'who have they got [left]'],
    ['question', 'who', '(where are they|where they at|where are they at|where is everyone|where is everybody|where are enemies|where is enemy|where are their guys|where are their players|where are they all)'],
    ['question', 'who', '(what do we know|what do you know|what have we got|what do we have|what is left|what is out there|what are we looking at)'],
    ['question', 'who', '[give me|give me a|give us|give us a] (sitrep|sit rep|status|status report|report|situation|situation report|update|rundown|picture)'],
    ['question', 'go', 'where (do|should|can|would|shall) i (go|move|push|run|bump|play|be) [now|next|from here]'],
    ['question', 'go', 'where to [now|next]'],
    ['question', 'go', 'what (do|should|can|shall) i do [now|next|here]'],
    ['question', 'go', '(what now|now what)'],
    ['question', 'go', 'what is (move|play|call|plan|next move|my move|my play|our move|our play|best move|your call)'],
    ['question', 'go', '(next move|my move|your call|call it|make call|coach me|give me a move|give me move|give me a play|give me play|give me a call|give me call|advice)'],
    ['question', 'go', '(should|can|do|shall) i (move|push|go|bump|run|stay|hold|advance) [up|now|forward|here]'],
    ['question', 'go', '(tell me what to do|tell me where to go|i need a move|where should i be)'],
    ['question', 'open', 'am i (open|safe|covered|exposed|clear|good|ok|hidden|visible|in a lane|in lane|being watched|pinned|in open) [here|right now|now]'],
    ['question', 'open', 'is (it|this|my spot|my bunker) (safe|clear|open|covered) [here|now]'],
    ['question', 'open', 'who (can see|sees|has eyes on|is on|has a lane on|has lane on|is shooting at|is looking at|is watching) me'],
    ['question', 'open', '(can|do|does) (they|anyone|anybody|someone|he) (see|have a lane on|have lane on|have eyes on|have a shot on|got a lane on) me'],
    ['question', 'open', 'is there (a lane|lane|a shot|shot|a angle|angle|anyone|anybody|someone) on me'],
    ['question', 'open', 'is (anyone|anybody|someone|somebody) (on|shooting at|looking at|watching|laning) me'],
    ['question', 'open', '(any lane|any lanes|any shots|lanes|lane) on me'],
    ['question', 'open', '(what|which) (lane|lanes) [are|is] on me'],
    ['question', 'open', 'am i (getting|being) (watched|laned|shot at)'],
    ['question', 'count', 'what is (count|score|head count|headcount|body count)'],
    ['question', 'count', '(count|head count|headcount|score|numbers|body count|count check)'],
    ['question', 'count', 'what are numbers'],
    ['question', 'count', '(give me|tell me) (count|score|numbers|head count)'],
    ['question', 'count', 'how many [are|is|we got|they got] [left|alive|up|remaining]'],
    ['question', 'count', 'how many (of them|of us|do they have|do we have|are there|guys|players|enemies) [left|alive|are left|remaining|up]'],
    ['question', 'time', 'how much time [is|do we have|do i have|we got|have we got|is there] [left|remaining]'],
    ['question', 'time', 'how long [is|do we have|do i have|have we got|we got] [left|remaining]'],
    ['question', 'time', '(time|time check|time left|clock|time remaining|how much longer|clock check)'],
    ['question', 'time', 'what is (time|clock)'],
    ['question', 'time', 'what is on clock'],
    ['question', 'time', '(give me|tell me) (time|clock)'],
    ['question', 'repeat', '(repeat|repeat that|repeat it|say again|say that again|say it again|again|come again|what|what was that|what did you say|1 more time|pardon|sorry|huh|tell me again|run that back|repeat last|say what)'],
    ['question', 'repeat', 'i did not (hear|catch|get) (that|you|it)'],
    ['question', 'repeat', '(can|could|would) you (repeat|repeat that|say that again|say it again)'],
    ['command', 'quiet', '[be|go|stay|keep|keep it] (quiet|silent)'],
    ['command', 'quiet', '(quiet mode|silent mode|silence|shut up|mute|mute yourself|stop talking|stop|hush|shh|shush|zip it|enough|no talking|voice off|go dark|radio silence)'],
    ['command', 'tactical', '[go|switch to|stay] (tactical|tactical mode|tac|tac mode)'],
    ['command', 'tactical', '(just tactics|tactics only|no hype|less hype|cut hype|calls only|just calls|essentials|essentials only|keep it tactical|business only|less talk|talk less|tone it down|calm down)'],
    ['command', 'field', '[go|switch to|show|show me|give me] (full field|full field view|field|field view|full map|whole field|whole map|entire field|map|map view|big map|full view|overview|top down|top down view)'],
    ['command', 'field', 'zoom out'],
    ['command', 'full', '[go|switch to|stay] (full|full mode|full voice|full hype|full volume)'],
    ['command', 'full', '(hype|hype mode|hype me|hype me up|bring hype|talk to me|talk|unmute|voice on|speak|speak up|everything|all of it|announcer|announcer on|more hype)'],
    ['command', 'ring', '[go|switch to|show|show me|give me] (ring|ring view|ring mode|ring map|circle|circle view|compass|compass view|heading up|heading up view|radar|radar view|minimap|mini map|close view|local view)'],
    ['command', 'ring', '(zoom in|rotate map|rotating map|turn map)'],
    // teams swap ends between points: he now starts from the other end of the field
    ['command', 'flip', '(switch|swap|flip|change|trade|switching|swapping|flipping|changing) (sides|side|ends|end)'],
    ['command', 'flip', '(switch|swap) to (other|opposite) (side|end)'],
    ['command', 'flip', '(we|we just|we have|we have just) (switched|swapped|flipped|changed|traded) (sides|ends)'],
    ['command', 'flip', '(we are|we are now) (switching|swapping|changing|flipping) (sides|ends)'],
    ['command', 'flip', 'flip [map|field|view|it] [around|over]'],
    ['command', 'flip', '(turn|spin) (map|it|field|view) around'],
    ['command', 'flip', '(we are|we are now|now we are|we will be|we start|we are starting|starting|start) (on|at|from) (other|opposite) (side|end)'],
    ['command', 'flip', '(other side|other end|opposite side|opposite end)'],
    ['command', 'newpoint', '[start|start a|begin|begin a] (new point|next point|new game|next game|new round|next round|fresh point)'],
    ['command', 'newpoint', '(reset|reset point|reset game|reset it|reset everything|start over|restart|start point|start game)'],
    // v0.7.5: short ways to say it at the end of a point or at the base (still only with "Jarvis" in that same breath)
    ['command', 'newpoint', '(point|point over|that is point|that is the point|game over|we are up|we are up next|up next|next|next 1|next up|another point|another 1|new 1|go again|clear board|clear map|clear it|wipe it|wipe board|wipe map|fresh board|clean board|reset board|reset map)'],
    // flow v0.7: the faint guesses and the lane hint on the lens, which kind of team he is up against, hear teammates
    ['command', 'laneson', '(lanes|lane|lane hints|lane hint|shot lanes|shooting lanes) (on|back on|back)'],
    ['command', 'laneson', '(show|show me|turn on|give me) (lanes|lane hints|shot lanes|shooting lanes)'],
    ['command', 'lanesoff', '(lanes|lane|lane hints|lane hint|shot lanes|shooting lanes) off'],
    ['command', 'lanesoff', '(hide|no|turn off|kill|lose) (lanes|lane hints|shot lanes|shooting lanes)'],
    ['command', 'guesseson', '(guesses|guess|guess is|guessing|predictions|expected|expected positions) (on|back on|back)'],
    ['command', 'guesseson', '(show|show me|turn on|give me) (guesses|predictions|expected positions)'],
    ['command', 'guessesoff', '(guesses|guess|guess is|guessing|predictions|expected|expected positions) off'],
    ['command', 'guessesoff', '(hide|no|turn off|kill|lose) (guesses|predictions|expected positions)'],
    ['command', 'organized', '[play|playing|versus|vs|against] (organized|organised|real|pro|tournament|good) (team|teams|squad|mode)'],
    ['command', 'rec', '[play|playing|versus|vs|against] (rec|wreck|reck|rack|random|randoms|walk on|walk ons|walkon|walkons) [team|teams|mode|ball|players]'],
    ['command', 'hearmates', '(hear|listen to|listen for) (teammates|my team|team|mates|my teammates|others|everyone)'],
    ['command', 'hearmatesoff', '(stop hearing|stop listening to|ignore|do not hear) (teammates|my team|team|mates|my teammates|others|everyone)'],
    ['command', 'hearmatesoff', '(hear|listen to) (only me|just me|me only)'],
    ['command', 'undo', '[no|oops|wait] (scratch that|scratch|scratch it|scratch last|scratch last 1|undo|undo that|undo it|undo last|undo last 1|cancel|cancel that|cancel last|never mind|delete that|delete last|remove that|remove last|take that back|take it back|that was wrong|that is wrong|wrong|my bad|mistake|my mistake|strike that|belay that|disregard|disregard that|ignore that|forget that|forget it|erase that)']
  ].map(function (a) { return { kind: a[0], what: a[1], re: rx(a[2]) }; });
  // What Jarvis says back to a command. None of these is itself a command, even right after "Jarvis" (the wake hold): heard
  // back by the glasses' microphones they must change nothing ("Tactical." would be the tactical command again).
  var ORDER_SAY = { quiet: ['Going quiet.', 'VOICE \u00b7 QUIET'], tactical: ['Tactical mode on.', 'VOICE \u00b7 TACTICAL'], full: ['Full voice on.', 'VOICE \u00b7 FULL'],
    ring: ['Ring view on.', 'VIEW \u00b7 RING'], field: ['Showing the full field.', 'VIEW \u00b7 FULL FIELD'], newpoint: ['New point started.', 'NEW POINT \u00b7 CLEARED'],
    undo: ['Scratched.', 'SCRATCHED'], flip: ['Sides switched.', 'SIDES SWITCHED'],
    laneson: ['Lane hints shown.', 'LANES \u00b7 ON'], lanesoff: ['Lane hints hidden.', 'LANES \u00b7 OFF'],
    guesseson: ['Showing guesses.', 'GUESSES \u00b7 ON'], guessesoff: ['Guesses hidden.', 'GUESSES \u00b7 OFF'],
    organized: ['Organized team set.', 'FLOW \u00b7 ORGANIZED'], rec: ['Rec players set.', 'FLOW \u00b7 REC'],
    hearmates: ['Listening for teammates.', 'TEAMMATES \u00b7 ON'], hearmatesoff: ['Only your voice now.', 'TEAMMATES \u00b7 OFF'] };
  var POLITE_LEAD = [['can', 'you'], ['could', 'you'], ['would', 'you'], ['will', 'you'], ['please'], ['hey'], ['ok'], ['so'], ['and']];
  var POLITE_TRAIL = [['for', 'me'], ['thank', 'you'], ['right', 'now'], ['please'], ['now'], ['thanks'], ['man'], ['bro'], ['buddy'], ['dude']];

  function startsWith(t, p) { for (var i = 0; i < p.length; i++) if (t[i] !== p[i]) return false; return t.length >= p.length; }
  function endsWith(t, p) { for (var i = 0; i < p.length; i++) if (t[t.length - p.length + i] !== p[i]) return false; return t.length >= p.length; }
  function askOrOrder(words) {
    var t = words.slice(), again = true, hit = null;
    function match() {
      var s = t.join(' ') + ' ', i;
      if (hit || !t.length || t.length > 9) return;
      for (i = 0; i < ASK.length; i++) if (ASK[i].re.test(s)) { hit = ASK[i]; return; }
    }
    function lead(p) { if (!hit && t.length > p.length && startsWith(t, p)) { t = t.slice(p.length); again = true; match(); } }
    function trail(p) { if (!hit && t.length > p.length && endsWith(t, p)) { t = t.slice(0, t.length - p.length); again = true; match(); } }
    match();      // the words as they came ("what now"), then with the politeness taken off, one piece at a time
    while (again && !hit) { again = false; POLITE_LEAD.forEach(lead); POLITE_TRAIL.forEach(trail); }
    return hit;
  }

  // ---------- 4. the field's vocabulary (built from the loaded field: custom layouts rename bunkers) ----------
  var SNAKE_WORDS = ['snake', 'snakes', 'sneak', 'snack'], SNAKE_LETTERS = ['s', 'es', 'ess'];
  var DORITO_WORDS = ['dorito', 'doritos', 'dorita', 'doritto', 'dorido', 'durito', 'torito', 'burrito'], DORITO_LETTERS = ['d', 'dee'];
  var NUM_HEARD = { 1: ['1', 'won', 'wan'], 2: ['2', 'to', 'too', 'tu'], 4: ['4', 'for', 'fore'], 50: ['50', '5 0', '5 oh', '5 o'] };
  var LETTER = { b: ['b', 'bee'], c: ['c', 'see', 'sea'], d: ['d', 'dee'], f: ['f', 'ef'], g: ['g', 'gee'], h: ['h'], j: ['j', 'jay'],
    k: ['k', 'kay'], l: ['l', 'el'], m: ['m', 'em'], n: ['n', 'en'], p: ['p', 'pee'], q: ['q', 'cue'], r: ['r'], s: ['s', 'es', 'ess'],
    t: ['t', 'tee', 'tea'], v: ['v', 'vee'], w: ['w'], x: ['x', 'ex'], z: ['z', 'zee'] };
  var NAME_SYN = { CENTER: ['middle', 'mid'], HOME: ['home base', 'back center', 'back middle'], BASE: ['start', 'start box', 'start gate'],
    MAYA: ['mya', 'maia', 'mayan'] };
  // Words inside a name of several words, as people and recognisers say them.
  var WORD_SYN = { MID: ['mid', 'middle'], CENTER: ['center', 'middle', 'mid'], MINI: ['mini', 'minnie'] };
  // A name of several words ("CAN 3", "KNUCKLE 2", "CENTER D", "50 CAN", "V 1") in every way it is said: a number as a
  // word or as heard at the end ("cake to", "temple won"; "three" and "fifty" are numbers to expand()), a side letter at
  // the end spelled out the way Jarvis says it ("center dorito", "beam snake") or as a letter ("center d", "center dee"),
  // a letter on its own as heard ("vee one"), and "the fifty wing" for "WING 50".
  // no15: the field has a bunker numbered 15, so "fifteen" is not "fifty" there (v0.7.4: "can fifteen dorito" is CAN 50 D)
  function nameForms(b, no15) {
    var parts = b.split(' '), keys = [''], m;
    if (parts.length < 2) return [];
    parts.forEach(function (p, i) {
      var last = i === parts.length - 1, n = Number(p), alts, nx = [];
      if (/^\d+$/.test(p)) alts = (last ? (NUM_HEARD[n] || [String(n)]) : n === 50 ? ['50', '5 0'] : [String(n)]).concat(n === 50 && !no15 ? ['15'] : []);
      else if (last && p === 'D') alts = DORITO_WORDS.concat(DORITO_LETTERS);
      else if (last && p === 'S') alts = SNAKE_WORDS.concat(SNAKE_LETTERS);
      else if (/^[A-Z]$/.test(p)) alts = LETTER[p.toLowerCase()] || [p.toLowerCase()];
      else alts = Object.prototype.hasOwnProperty.call(WORD_SYN, p) ? WORD_SYN[p] : [p.toLowerCase()];
      keys.forEach(function (k) { alts.forEach(function (a) { nx.push(k ? k + ' ' + a : a); }); });
      keys = nx;
    });
    if ((m = /^([A-Z]+) 50$/.exec(b))) keys.push('50 ' + m[1].toLowerCase());
    return keys;
  }

  var vcache = null;
  function vocab(F) {
    var spots = F && Array.isArray(F.SPOTS) ? F.SPOTS : [];
    if (vcache && vcache.src === spots && vcache.len === spots.length) return vcache;
    var V = { src: spots, len: spots.length, bases: Object.create(null), order: [], byName: Object.create(null), list: [],
      al: Object.create(null), maxLen: 1, lanes: { S: { names: [], sign: -1 }, D: { names: [], sign: 1 } },
      width: F && F.WIDTH > 0 ? Number(F.WIDTH) : 120 };
    spots.forEach(function (s) {
      if (!s || typeof s.name !== 'string' || !fin(s.x) || !fin(s.y) || V.byName[s.name]) return;
      var their = s.name.indexOf('their ') === 0, b = their ? s.name.slice(6) : s.name, rec = { name: s.name, x: s.x, y: s.y };
      if (!b) return;
      V.byName[s.name] = rec; V.list.push(rec);
      if (!V.bases[b]) { V.bases[b] = { us: null, them: null }; V.order.push(b); }
      V.bases[b][their ? 'them' : 'us'] = rec;
    });
    // pri 0 = the name as written, 1 = spoken forms, 2 = a general word standing in. Two bunkers answering to one phrase: neither.
    function add(key, target, pri) {
      key = expand(key.toLowerCase().split(' ')).join(' ');
      if (!key) return;
      var cur = V.al[key];
      if (!cur || pri < cur.pri) V.al[key] = { t: target, pri: pri, clash: false };
      else if (pri === cur.pri && cur.t !== target) cur.clash = true;
    }
    var has15 = V.order.some(function (b) { return /(^|\D)15$/.test(b) || / 15( |$)/.test(b); });
    // "fifty snake" is ambiguous where a name of several words ends in "50 S" ("TEMPLE 50 S" with the first word lost)
    var tail50 = { S: V.order.some(function (b) { return / 50 S$/.test(b); }), D: V.order.some(function (b) { return / 50 D$/.test(b); }) };
    function ux(b) { var e = V.bases[b]; return (e.us || e.them).x; }
    function uy(b) { var e = V.bases[b]; return e.us ? e.us.y : -e.them.y; }
    V.order.forEach(function (b) {
      var m = /^([SD])(\d+)$/.exec(b);
      if (m) {   // a lane bunker: "snake fifty", "snake 50", "s fifty", "the fifty snake", "dorito to"
        var words = m[1] === 'S' ? SNAKE_WORDS : DORITO_WORDS, letters = m[1] === 'S' ? SNAKE_LETTERS : DORITO_LETTERS;
        var n = Number(m[2]), forms = (NUM_HEARD[n] || [String(n)]).slice();
        if (n === 50 && !has15) forms.push('15');     // "fifty" heard as "fifteen"
        forms.forEach(function (f) {
          words.concat(letters).forEach(function (w) { add(w + ' ' + f, b, 1); });
          words.forEach(function (w) { add(w + ' side ' + f, b, 1); if (n === 50 && !tail50[m[1]]) { add(f + ' ' + w, b, 1); add(f + ' ' + w + ' side', b, 1); } });
        });
        return;
      }
      add(b, b, 0);
      nameForms(b, has15).forEach(function (k) { add(k, b, 1); });
      (Object.prototype.hasOwnProperty.call(NAME_SYN, b) ? NAME_SYN[b] : []).forEach(function (k) { add(k, b, 1); });
      if (b === 'SC') SNAKE_WORDS.forEach(function (w) { add(w + ' corner', b, 1); add(w + ' side corner', b, 1); });
      if (b === 'DC') DORITO_WORDS.forEach(function (w) { add(w + ' corner', b, 1); add(w + ' side corner', b, 1); });
      if (/^[B-DF-HJ-NP-TV-XZ]{2,3}$/.test(b)) {   // an initialism ("MT"): spelled out, the way a recogniser writes letters
        var keys = [''];
        b.toLowerCase().split('').forEach(function (ch) {
          var nx = []; keys.forEach(function (p) { (LETTER[ch] || [ch]).forEach(function (a) { nx.push(p ? p + ' ' + a : a); }); }); keys = nx;
        });
        keys.forEach(function (k) { add(k, b, 1); });
      }
    });
    ['S', 'D'].forEach(function (k) {
      var names = V.order.filter(function (b) { return b.charAt(0) === k && /^[SD]\d+$/.test(b); }), sum = 0;
      names.sort(function (a, b) { return Number(a.slice(1)) - Number(b.slice(1)); });      // 1, 2, 3 ... then the 50
      names.forEach(function (b) { sum += ux(b); });
      V.lanes[k].names = names;
      if (sum) V.lanes[k].sign = sum < 0 ? -1 : 1;
    });
    // "the snake", "snake side", "dorito", "doritos", "dorito side": a side of the field, not one bunker
    add('snake', '#S', 1); add('snake side', '#SW', 1); add('s side', '#SW', 1);
    add('dorito', '#D', 1); add('doritos', '#D', 1); add('dorito side', '#DW', 1); add('doritos side', '#DW', 1); add('d side', '#DW', 1);
    // general words, only where the field leaves no doubt
    if (!V.bases.CENTER) {
      var mid = null, md = 15;
      V.order.forEach(function (b) { var d = Math.hypot(ux(b), uy(b)); if (b !== 'BASE' && d < md) { md = d; mid = b; } });
      if (mid) ['center', 'middle', 'mid'].forEach(function (k) { add(k, mid, 2); });
    }
    if (!V.bases.HOME && V.bases.BASE) ['home', 'home base'].forEach(function (k) { add(k, 'BASE', 2); });
    var corners = V.order.filter(function (b) { return b === 'SC' || b === 'DC' || /\bCORNER\b/.test(b); });
    if (corners.length === 1) add('corner', corners[0], 2);
    var fifties = V.order.filter(function (b) { return /(^| )?50( |$)/.test(b); });      // v0.7.4: "TEMPLE 50 S" counts too
    if (fifties.length === 1) { add('50', fifties[0], 2); add('5 0', fifties[0], 2); }
    // unnamed twins ("CAN 1", "CAN 2"): "snake can", "dorito side can", "middle can" when only one sits on that side
    var stems = Object.create(null);
    V.order.forEach(function (b) {
      var m = /^(.+) (\d+)$/.exec(b); if (!m) return;
      var side = ux(b) < -V.width / 6 ? 'S' : ux(b) > V.width / 6 ? 'D' : 'M', key = m[1] + '|' + side;
      (stems[key] = stems[key] || []).push(b);
    });
    Object.keys(stems).forEach(function (key) {
      if (stems[key].length !== 1) return;
      var stem = key.split('|')[0], side = key.split('|')[1];
      (side === 'S' ? ['snake', 'snake side'] : side === 'D' ? ['dorito', 'dorito side'] : ['middle', 'center', 'mid']).forEach(function (w) {
        add(w + ' ' + stem, stems[key][0], 2);
      });
    });
    Object.keys(V.al).forEach(function (k) {
      if (V.al[k].clash) { delete V.al[k]; return; }
      V.maxLen = Math.max(V.maxLen, k.split(' ').length);
    });
    vcache = V;
    return V;
  }

  // ---------- 5. finding bunkers in the words ----------
  // "their snake fifty", "our D2". Not "near" / "far": "one near the cake" says where, not whose.
  var Q_THEM = bag('their enemy enemies opposing opposite other'), Q_US = bag('our my friendly');
  var PERSON = bag('guy player dude kid shooter');
  // Every way a bunker name could start at word i, best (longest) first.
  function spotsAt(tok, i, V) {
    var out = [], j = i, q = null, L, a, k, k2, q2, person;
    if (Q_THEM[tok[j]] || tok[j] === 'there') { q = 'them'; j++; }      // "there snake fifty": their, as heard
    else if (Q_US[tok[j]]) { q = 'us'; j++; }
    if (q && tok[j] === 'side') j++;
    for (L = Math.min(V.maxLen, tok.length - j); L >= 1; L--) {
      a = V.al[tok.slice(j, j + L).join(' ')];
      if (!a) continue;
      k = j + L; q2 = q; person = false;
      k2 = tok[k] === 'on' ? k + 1 : k;                                   // "snake fifty on their side"
      if ((Q_THEM[tok[k2]] || Q_US[tok[k2]]) && tok[k2 + 1] === 'side') { if (!q2) q2 = Q_THEM[tok[k2]] ? 'them' : 'us'; k = k2 + 2; }
      if (tok[k] === 'bunker') k++;
      if (PERSON[tok[k]]) { person = true; k++; }                         // "the snake fifty guy"
      out.push({ len: k - i, t: a.t, q: q2, n: L, person: person, word: !/^\d/.test(tok[j]) });
      if (k > j + L) out.push({ len: j + L - i, t: a.t, q: q, n: L, person: false, word: !/^\d/.test(tok[j]) });
    }
    return out;
  }
  // Every way to read the words as bunkers and plain words, the greediest reading first.
  function segment(tok, V) {
    var res = [];
    (function walk(i, items) {
      var c, k;
      if (res.length >= MAX_SEGS) return;
      if (i >= tok.length) { res.push(items); return; }
      c = tok[i] === ',' ? [] : spotsAt(tok, i, V);
      for (k = 0; k < c.length; k++) walk(i + c[k].len, items.concat([c[k]]));
      walk(i + 1, items.concat([tok[i]]));
    })(0, []);
    return res;
  }

  function sideOfX(g, x) { return x < -g.V.width / 6 ? 'SNAKE' : x > g.V.width / 6 ? 'DORITO' : 'MID'; }
  function laneOf(name) { var m = /^(?:their )?([SD])\d+$/.exec(name || ''); return m ? m[1] : ''; }
  // The real bunker a mark sits at (its own name if it is one, else the nearest within 8 ft).
  function realSpot(g, p) {
    var best = null, bd = 8;
    if (typeof p.spot === 'string' && g.V.byName[p.spot]) return g.V.byName[p.spot];
    g.V.list.forEach(function (s) { var d = Math.hypot(s.x - p.x, s.y - p.y); if (d < bd) { bd = d; best = s; } });
    return best;
  }
  function livePlayers(g, team) {
    var st = g.state;
    if (!st || !Array.isArray(st.players)) return [];
    return st.players.filter(function (p) {
      return p && p.team === team && !p.out && fin(p.x) && fin(p.y) && fin(p.seenAt) && g.now - p.seenAt <= KNOWN_MS;
    });
  }
  // Someone already reported on that lane ("the snake player"): the latest one. half = 'us' | 'them' | null (either).
  function knownOnLane(g, team, lane, wide, half) {
    var best = null, bestAt = -Infinity, sign = g.V.lanes[lane].sign;
    livePlayers(g, team).forEach(function (p) {
      var s = realSpot(g, p);
      if (!s) return;
      if (half && (half === 'them') !== (s.y < 0)) return;
      if (wide ? !(p.x * sign > g.V.width / 6) : laneOf(s.name) !== lane) return;
      if (p.seenAt > bestAt) { bestAt = p.seenAt; best = { name: s.name, x: s.x, y: s.y, guess: p.approx === true && !!laneOf(s.name) }; }
    });
    return best;
  }
  // mode: enemy | out | outus | mate | me. Returns {name, x, y[, approx]}, {name: null} (an out with no known spot), or null.
  function resolve(g, sp, defSide, mode) {
    var side = sp.q || defSide, V = g.V, b, s, lane, wide, known, names, me;
    if (sp.t.charAt(0) !== '#') {
      b = V.bases[sp.t]; s = b && b[side];
      return s ? { name: s.name, x: s.x, y: s.y } : null;
    }
    lane = sp.t.charAt(1); wide = sp.t.length > 2;
    if (mode === 'me') {
      me = g.state && g.state.me;
      if (me && typeof me.spot === 'string' && V.byName[me.spot] && laneOf(me.spot) === lane && (!sp.q || (me.spot.indexOf('their ') === 0) === (side === 'them'))) {
        s = V.byName[me.spot]; return { name: s.name, x: s.x, y: s.y };
      }
    } else {
      known = knownOnLane(g, mode === 'mate' || mode === 'outus' ? 'us' : 'them', lane, wide, sp.q ? side : null);
      if (known) return known.guess ? { name: known.name, x: known.x, y: known.y, approx: true } : { name: known.name, x: known.x, y: known.y };
      if (mode === 'out' || mode === 'outus') return { name: null };
    }
    // Nobody known there: a guess, and marked as one. An enemy or a teammate goes on the middle bunker of that lane (the
    // smallest possible error); "I'm in the snake" goes on its first bunker, which is where a player gets into it.
    names = V.lanes[lane].names;
    s = names.length ? V.bases[names[mode === 'me' ? 0 : Math.floor((names.length - 1) / 2)]][side] : null;
    return s ? { name: s.name, x: s.x, y: s.y, approx: true } : null;
  }
  // "moving up the snake": the next bunker up that lane from where he was last reported.
  function laneStep(g, sp, who) {
    var V = g.V, lane, names, side, cur = null, idx, nx, s, me;
    if (sp.t.charAt(0) !== '#') return null;
    lane = sp.t.charAt(1); names = V.lanes[lane].names; side = sp.q || (who === 'me' ? 'us' : 'them');
    if (!names.length) return null;
    if (who === 'me') { me = g.state && g.state.me; if (me && typeof me.spot === 'string' && laneOf(me.spot) === lane && V.byName[me.spot]) cur = V.byName[me.spot]; }
    else cur = knownOnLane(g, 'them', lane, false, sp.q ? side : null);
    if (cur) side = cur.name.indexOf('their ') === 0 ? 'them' : 'us';
    idx = cur ? names.indexOf(cur.name.replace(/^their /, '')) : -1;
    nx = idx < 0 ? (who === 'me' ? 0 : Math.min(1, names.length - 1)) : Math.min(idx + 1, names.length - 1);
    s = V.bases[names[nx]][side];
    if (!s) return null;
    return { name: s.name, x: s.x, y: s.y, approx: idx < 0 || (who !== 'me' && cur.guess), from: cur && cur.name !== s.name ? cur.name : null };
  }
  // "bumped to snake fifty" with nobody named: the one known enemy close by on that side is the likely mover.
  function inferFrom(g, dest) {
    var c = [], at = false;
    livePlayers(g, 'them').forEach(function (p) {
      var s = realSpot(g, p), d;
      if (!s) return;
      if (s.name === dest.name) { at = true; return; }
      d = Math.hypot(s.x - dest.x, s.y - dest.y);
      if (d <= 30 && sideOfX(g, s.x) === sideOfX(g, dest.x)) c.push({ name: s.name, d: d });
    });
    if (at || !c.length) return null;
    c.sort(function (a, b) { return a.d - b.d; });
    return c.length > 1 && c[1].d - c[0].d < 3 ? null : c[0].name;
  }

  // ---------- 6. the callouts ----------
  var IN = '(in|at|on|behind|by|near|inside)';
  var ADV = '[now|still|just|sitting|posted|hiding|tucked|laying|lying|crawling|camping|living|standing|set|back|up|right|over|somewhere|sat]';
  var ESUBJ = '(he|she|they|someone|somebody|enemy|player|guy|dude|kid|shooter|that guy|this guy|their guy|a guy|a player|a enemy|another|another 1|another guy|1 guy|1 of them|1 player|contact|hostile|bad guy)';
  var PINW = '(pinned|pinned down|pinned in|locked|locked down|locked up|locked in|suppressed|stuck|tucked|tucked in|trapped|contained|boxed in|held down|sat down|on lock|bottled up|shut down)';
  var HITW = '(pinned|pinned down|shot|shot at|shot up|lit up|hammered|laned|suppressed|sprayed|hosed|blasted|hit|pressured|pinched|worked|pounded|peppered|rained on)';
  var KILLED = '(got|shot|killed|dropped|tagged|bunkered|eliminated|popped|smoked|nailed|bagged|took out)';
  var HIM = '(him|her|them|em|1|another|another 1|a guy|that guy|their guy|1 of them|someone|guy|1 guy)';
  var OUTW = '(out|down|dead|eliminated|hit)', OUTW_MORE = '(gone|done|toast|walking|shot out|bunkered|shot|tagged|killed|dropped|taken out)';
  var AT = '(in|at|on|behind|by|near|inside|from|out of|off)';
  var MOVED = 'moved|bumped|pushed|ran|went|slid|crawled|advanced|rotated|shifted|wrapped|dove|dived|jumped|filled|swung|crossed|snuck|rolled|sprinted|relocated|walked|fell back|dropped back|backed up|retreated';
  var MOVING = 'moving|bumping|pushing|running|going|sliding|crawling|advancing|rotating|shifting|wrapping|diving|heading|coming|creeping|sneaking|filling|crossing|falling back|dropping back|backing up|retreating|sprinting|walking|rolling|making a move|making his move|making my move';
  var MV = '(' + MOVED + '|' + MOVING + ')', DIR = '[up|over|back|in|down|across|out|forward]', TO = '(to|into|toward|towards|onto)';
  var CREEP = '(moving|pushing|crawling|working|coming|going|running|sliding|advancing|creeping|sneaking|bumping|making his way|moved|pushed|crawled|came|went|ran|slid|advanced|crept|snuck|bumped)';
  // Words that cannot be a teammate's name.
  var NOT_A_NAME = bag('i you he she it we they me him her them us my your his their our this that these those there here who what where when why how which ' +
    'a and or but if so not no yes yeah nobody noone none nothing anybody anyone anything everybody everyone everything somebody someone something ' +
    'guy guys dude man men player players enemy enemies shooter kid kids paint ball balls air tank hopper pod pods gun marker mask goggles flag ref referee ' +
    'game point time lunch dinner food water car truck phone field bunker bunkers is are was were be been am do does did has have had can could would should ' +
    'may might must get got go going went come coming look see watch shoot shooting move moving push pushing run running stay staying hold holding keep let put ' +
    'take make need want think know say said tell told mom dad one two all both some any each every other another enemy team teammate friendly mate buddy contact ' +
    'bro yo ok okay dude man like uh um so hey oh hi then just well now ' +      // v0.7.4: filler is not a teammate's name
    'pop pow bang pew blam boom');      // v0.7.5: nor gunfire heard as a word ("bang moving to snake four" is not a mate named Bang)
  // Any of these anywhere means doubt, denial, the past or a question: not a callout.
  var DOUBT = bag('not no nobody never nothing none clear empty maybe if think guess probably might was were should would could or unless whether');
  // Jarvis' own words. Every line this module has Jarvis say holds one of them (or "copy that"), and the player never needs
  // them in a callout ("you" is how he talks to a teammate, never about himself; "map" only in a command, after "Jarvis"),
  // so the glasses' microphones hearing Jarvis
  // can never turn his words into a callout: "Their snake fifty down, copy that." is not "snake fifty down".
  var JARVIS = bag('you your yours yourself ago unknown unaccounted map');
  // "<anything> down at our ...": not with doubt in it, and not "sit down / get down / calm down at our base"
  var XX_NO = bag('not no nobody never anyone anybody who what where if any why how nothing ' +
    'sit sat get got stay lie lay come calm slow settle put back bend kneel crouch duck keep hold shut write look stand step let us go going');

  function done(events, conf, bare) { return { events: events, conf: conf, bare: !!bare }; }
  function spotAt(g, tok) { return g.sp[Number(String(tok).slice(1))]; }
  function listOf(g, c) { return (String(c).match(/\u00a7\d+/g) || []).map(function (t) { return spotAt(g, t); }); }
  // Not an everyday single word ("home", "middle", "can"): two words, a lane word, "their"/"our", or "... guy".
  function strong(sp) { return sp.n >= 2 || !!sp.q || sp.person || sp.t.charAt(0) === '#'; }
  // Clear enough to be a callout with nothing else said: "snake fifty", "D2", "their home", "snake side", "the snake guy".
  // One word alone ("snake", "home") counts only when it was shouted more than once ("home! home!"); a number never does.
  // "our ..." alone could be a teammate: no.
  function standsAlone(sp, g) { return sp.q !== 'us' && (sp.n >= 2 || sp.q === 'them' || sp.person || (g.repeated && sp.word)); }
  function mk(t, r, extra) {
    var e = { t: t, spot: r.name, x: r.x, y: r.y }, k;
    if (r.approx) e.approx = true;
    if (extra) for (k in extra) e[k] = extra[k];
    return e;
  }
  function grade(base, list, evs) {
    list.forEach(function (sp) { if (!strong(sp)) base = Math.min(base, 0.7); });
    evs.forEach(function (e) { if (e.approx) base = Math.min(base, 0.55); });
    return base;
  }
  function okCount(v) { var n = Number(v); return n >= 0 && n <= 15 ? n : null; }
  function okName(g, w) { return !NOT_A_NAME[w] && !g.V.al[w] && !WAKE[w]; }

  // enemies at each bunker in a list (default: THEIR side). Every bunker must be real, or nothing is taken.
  function hEnemies(g, c, base, extra, need) {
    var list = listOf(g, c), out = [], i, r;
    if (!list.length || list.length > MAX_LIST) return null;
    for (i = 0; i < list.length; i++) {
      if (need && !need(list[i], g)) return null;
      r = resolve(g, list[i], 'them', 'enemy');
      if (!r || !r.name) return null;
      out.push(mk(extra && extra.shot ? 'shot' : 'enemy', r, extra && extra.pinned ? { pinned: true } : null));
    }
    return done(out, grade(base, list, out));
  }
  function hOuts(g, list, base, fixedTeam) {
    var out = [], i, r, team, e;
    if (!list.length || list.length > MAX_LIST) return null;
    for (i = 0; i < list.length; i++) {
      team = fixedTeam || (list[i].q === 'us' ? 'us' : 'them');
      if (fixedTeam === 'us' && list[i].q === 'them') return null;
      r = resolve(g, list[i], team, team === 'us' ? 'outus' : 'out');
      if (!r) return null;
      e = { t: 'out', team: team, spot: r.name };
      if (r.name) { e.x = r.x; e.y = r.y; }
      else if (list[i].t.charAt(0) === '#' && /^[SD]$/.test(list[i].t.charAt(1))) e.side = list[i].t.charAt(1);   // v0.7.6: "dorito out": which side lost one
      out.push(e);
    }
    return done(out, grade(base, list, out));
  }
  function hMeOut(g, c) {
    var evs = [{ t: 'out', team: 'us', spot: null, me: true }], r;
    if (c) { r = hEnemies(g, c, 0.85); if (!r) return null; evs = evs.concat(r.events); }
    return done(evs, c ? r.conf : 0.9);
  }
  function hMove(g, toTok, fromTok) {
    var to = spotAt(g, toTok), r = resolve(g, to, 'them', 'enemy'), f, from = null, e;
    if (!r || !r.name) return null;
    if (fromTok) { f = resolve(g, spotAt(g, fromTok), 'them', 'enemy'); if (!f || !f.name || f.approx || f.name === r.name) return null; from = f.name; }
    else if (!r.approx) from = inferFrom(g, r);
    e = mk('move', r); if (from) e.from = from;
    return done([e], grade(0.85, [to], [e]));
  }
  function hLane(g, tok, who, fromTok) {
    var sp = spotAt(g, tok), r, e, f;
    if (sp.t.charAt(0) !== '#') {      // "pushing up the middle": a named bunker, so simply there
      r = resolve(g, sp, who === 'me' ? 'us' : 'them', who === 'me' ? 'me' : 'enemy');
      if (!r || !r.name) return null;
      return done([mk(who === 'me' ? 'me' : 'move', r)], grade(0.75, [sp], []));
    }
    r = laneStep(g, sp, who);
    if (!r) return null;
    e = mk(who === 'me' ? 'me' : 'move', r);
    if (who !== 'me') {
      if (fromTok) { f = resolve(g, spotAt(g, fromTok), 'them', 'enemy'); if (!f || !f.name) return null; if (f.name !== r.name) e.from = f.name; }
      else if (r.from) e.from = r.from;
    }
    return done([e], r.approx ? 0.55 : 0.75);
  }
  function hMe(g, tok) {
    var sp = spotAt(g, tok), r = resolve(g, sp, 'us', 'me');
    if (!r || !r.name) return null;
    return done([mk('me', r)], grade(0.9, [], [r]));
  }
  function hMate(g, tok, base) {
    var sp = spotAt(g, tok), r = resolve(g, sp, 'us', 'mate');
    if (!r || !r.name) return null;
    return done([mk('mate', r)], grade(base, [], [r]));
  }
  function hNamedMate(g, name, tok) {
    var sp = spotAt(g, tok), isMate = !!g.mates[name];
    if (!isMate && (!okName(g, name) || !strong(sp))) return null;      // a stranger's name needs a bunker that leaves no doubt
    return hMate(g, tok, isMate ? 0.9 : 0.7);
  }
  // Several players at one bunker ("two on D2", "two of us in snake fifty"): that many events at that bunker, each its own
  // player (dup 1, 2 ... keeps them apart until parse() hands them out). At most three fit a bunker; six or more at one
  // bunker is not a count anyone means. Said about a side ("two in the snake"), the first is whoever is known there, the
  // others are side-level guesses.
  function several(g, n, tok, team) {
    var sp = spotAt(g, tok), mode = team === 'us' ? 'mate' : 'enemy', r, guess, out = [], i;
    if (!(n >= 2 && n <= 5)) return null;
    n = Math.min(n, MAX_AT_ONE);
    r = resolve(g, sp, team, mode);
    if (!r || !r.name) return null;
    guess = sp.t.charAt(0) === '#' && !r.approx ? laneGuess(g, sp, team) : r;
    if (!guess) return null;
    for (i = 0; i < n; i++) out.push(mk(mode, i ? guess : r, i ? { dup: i } : null));
    return done(out, grade(team === 'us' ? 0.8 : 0.85, [sp], out));
  }
  function laneGuess(g, sp, side) {      // the middle bunker of that lane, as a guess
    var V = g.V, names = V.lanes[sp.t.charAt(1)].names, s = names.length ? V.bases[names[Math.floor((names.length - 1) / 2)]][sp.q || side] : null;
    if (!s) return null;
    return { name: s.name, x: s.x, y: s.y, approx: true };
  }
  // "snake fifty, D2, D3, home and the cake": in a list said with "and" or a pause, beside a name that stands alone (need),
  // an everyday word ("home", "cake") is a bunker too; a lane word alone ("dorito") or a number alone still is not.
  function listed(g, c, need) {
    var list = listOf(g, c);
    if (list.length < 2 || !/(^| )(and|plus|,)( |$)/.test(c) || !list.some(function (sp) { return need(sp, g); })) return need;
    return function (sp) { return need(sp, g) || (sp.q !== 'us' && sp.word && sp.t.charAt(0) !== '#'); };
  }
  function outs(n, team) { var a = []; while (n-- > 0) a.push({ t: 'out', team: team, spot: null }); return a; }
  // "G2", "two down": a running tally of their eliminations. How many were counted before is not known here, so each such
  // call is ONE more of theirs out, whatever its number, and the confirmation says so ("One more down.").
  function tally(n, conf) { var r = done(outs(1, 'them'), conf); r.more = n > 1; return r; }

  var PATTERNS = [];
  function p(dsl, fn) { PATTERNS.push({ re: rx(dsl), fn: fn }); }

  // -- head counts: "three left", "it's two on three"
  p('[it is|so it is|now it is|that makes it|makes it|we are at|it is now|now] [a] N (on|v|vs|against|verse) N', function (m) {
    var a = okCount(m[1]), b = okCount(m[2]); return a == null || b == null ? null : done([{ t: 'count', us: a, them: b }], 0.9);
  });
  function cThem(m) { var n = okCount(m[1]); return n == null ? null : done([{ t: 'count', them: n }], 0.85); }
  function cUs(m) { var n = okCount(m[1]); return n == null ? null : done([{ t: 'count', us: n }], 0.85); }
  p('[there is|there are|it is|only|just|there is only|there are only] N [of them|guys|players|bodies|more|enemies|dudes] (left|alive|remaining|to go|still up|still alive|still in)', cThem);
  p('(they have|they got|they have got|they still have|they only have|they have only) N [guys|players|bodies|dudes|more] (left|alive|remaining|up)', cThem);
  p('(they are down to|they are at) N [guys|players|bodies]', cThem);
  p('(we have|we got|we have got|we still have|we only have|we have only) N [guys|players|bodies|of us] (left|alive|remaining|up)', cUs);
  p('(we are down to|we are at) N [guys|players|bodies]', cUs);
  p('[there are|only|just|it is] N of us [left|alive|remaining|still up]', cUs);
  p('(just me|it is just me|i am alone|i am last 1|i am last|i am last 1 left|i am last alive|i am only 1 left|only me left|just me left|last man standing|i am last man standing)',
    function () { return done([{ t: 'count', us: 1 }], 0.85); });
  p('(last 1|last guy|last player|last 1 left|1 to go|he is last 1|she is last 1|that is last 1)', function () { return done([{ t: 'count', them: 1 }], 0.8); });

  // -- I am out
  p('i am (hit|out|dead|eliminated|tagged|shot|bunkered)', function (m, g) { return hMeOut(g); });
  p('(i got|i just got|i have been|i been) (hit|shot|tagged|bunkered|eliminated|popped|shot out|taken out)', function (m, g) { return hMeOut(g); });
  p('(they|he|she|someone|somebody|that guy) (got|hit|shot|tagged|bunkered) me', function (m, g) { return hMeOut(g); });
  p('(i am|i got|i just got) (hit|out|dead|shot|eliminated|tagged|bunkered) (from|by) SS', function (m, g) { return hMeOut(g, m[1]); });
  p('SS (got|hit|shot|tagged|bunkered|just got|just hit|just shot) me', function (m, g) { return hMeOut(g, m[1]); });

  // -- a teammate is out: "we lost snake one", "man down", "<anything> down at our ..."
  function usOut() { return done(outs(1, 'us'), 0.85); }
  function usOutAt(m, g) { return hOuts(g, [spotAt(g, m[1])], 0.85, 'us'); }
  p('(we|we just|we have) lost (1|a guy|a player|a man|another|another 1|another guy|someone|somebody|a body|a teammate|our guy)', usOut);
  p('(we|we just) lost [1|a guy|a player|our guy|our player] [in|at|on|behind] S', usOutAt);
  p('lost S', function (m, g) { return spotAt(g, m[1]).q === 'us' ? usOutAt(m, g) : null; });
  p('(man|teammate|friendly|mate|buddy) (down|out|hit|dead|gone|eliminated)', usOut);
  p('(1 of ours|1 of us|our guy|our player|our man|my guy|my buddy|my teammate|my partner) [is|got|just got|has been] (down|out|hit|dead|gone|eliminated|shot|tagged|bunkered)', usOut);
  p('we are down (1|a man|a player|a guy|a body|another|another 1)', usOut);
  p('X [is|got|just got] (out|down|hit|dead|gone|eliminated|shot|tagged|bunkered)', function (m, g) { return g.mates[m[1]] ? usOut() : null; });      // "Will is out": only for a name on the roster
  p('(we|we just) lost X', function (m, g) { return g.mates[m[1]] ? usOut() : null; });
  p('(man|teammate|friendly|mate|buddy) (down|out|hit|dead) ' + IN + ' S', usOutAt);
  p('XX (down|out|hit|dead|gone|eliminated) ' + IN + ' S', function (m, g) {
    var sp = spotAt(g, m[2]), w = m[1].trim().split(' '), i;
    if (sp.q !== 'us') return null;                                     // only with "our": "<anything> down at our snake one"
    for (i = 0; i < w.length; i++) if (XX_NO[w[i]]) return null;
    return hOuts(g, [sp], 0.8, 'us');
  });

  // -- one of theirs is out: "snake fifty is out", "got him at ...", "got one", "one down", G1
  p('SS [is|are|got|just got|has been|been|is now|are now|just] ' + OUTW, function (m, g) { return hOuts(g, listOf(g, m[1]), 0.9); });
  p('SS [is|are|got|just got|has been|been|is now|are now|just] ' + OUTW_MORE, function (m, g) {      // "cake is gone" could be about cake
    var list = listOf(g, m[1]);
    return list.every(strong) ? hOuts(g, list, 0.9) : null;
  });
  function gotOne() { return done(outs(1, 'them'), 0.85); }
  function gotAt(m, g) { return hOuts(g, [spotAt(g, m[1])], 0.9, spotAt(g, m[1]).q === 'us' ? 'them' : null); }
  p('[i|we|i just|we just|just] ' + KILLED + ' ' + HIM, gotOne);
  p('[i|we|i just|we just|just] ' + KILLED + ' 2 [of them|guys|players]', function () { return done(outs(2, 'them'), 0.8); });
  p('[i|we|just] (lit|took|shot|picked) ' + HIM + ' (up|out|off)', gotOne);
  p('(i|we|i just|we just) hit ' + HIM, gotOne);
  p('[i|we|i just|we just|just] ' + KILLED + ' ' + HIM + ' [out] ' + AT + ' S', gotAt);
  p('(i|we|i just|we just) hit ' + HIM + ' ' + AT + ' S', gotAt);
  // "got him snake fifty", "one down D2": a recogniser writes no comma. Without "at", only a bunker name that leaves no doubt.
  function gotAtBare(m, g) { return strong(spotAt(g, m[1])) ? gotAt(m, g) : null; }
  p('[i|we|i just|we just|just] ' + KILLED + ' ' + HIM + ' S', gotAtBare);
  p('(1|another|another 1) (down|gone|out|dead|eliminated) S', gotAtBare);
  p('[i|we|i just|we just|just] ' + KILLED + ' [that] S', function (m, g) {
    var sp = spotAt(g, m[1]);
    return sp.person || sp.q === 'them' ? hOuts(g, [sp], 0.85, 'them') : null;      // "got their snake", "got the snake fifty guy"; "I got snake" is a plan
  });
  p('(1|another|another 1) (down|gone|out|dead|eliminated|less|fewer)', gotOne);
  // v0.7.5: "one more down", "another one more out" ("one more" alone is chatter: "one more game")
  p('(1|another|another 1) more (down|gone|out|dead|eliminated)', gotOne);
  p('(1|another|another 1) more (down|gone|out|dead|eliminated) (in|at|on|behind|by|near|inside|from) S', function (m, g) { return hOuts(g, [spotAt(g, m[1])], 0.9); });
  // v0.7.5: "dorito four he's out" (no comma written): the bunker named, then who is out there
  p('S (he is|she is|he just got|he got|she got|that guy is|guy is|he is now) (out|down|dead|eliminated|hit)', function (m, g) { return hOuts(g, [spotAt(g, m[1])], 0.85); });
  // v0.7.4: "he's out", "he is down", "that guy is out": one more of theirs, no bunker (a count), never a guessed bunker
  p('(he|she|that guy|their guy|that 1|this guy) [is|just|is now|just got|got] (out|down|dead|eliminated|hit|gone)', gotOne);
  p('that is (1|another|another 1) [down|gone|out|dead]', gotOne);
  p('[that is] N [down]', function (m, g, str) { var n = Number(m[1]); return n >= 2 && n <= 9 && /that|down/.test(str) ? tally(n, 0.7) : null; });      // "two down", "that's two"; never a number alone
  p('(1|another|another 1) (down|gone|out|dead|eliminated) (in|at|on|behind|by|near|inside|from) S', function (m, g) { return hOuts(g, [spotAt(g, m[1])], 0.9); });
  p('(enemy|kill|elimination) (down|out|eliminated|dead|confirmed)', gotOne);
  p('[i|we] (got|have|had) (a|another|1) (kill|elimination|elim|tag)', gotOne);

  // -- our team has an enemy pinned: "we have snake fifty pinned", "... is pinned"
  function pinned(m, g) { return hEnemies(g, m[1], 0.9, { pinned: true }); }
  p('(we have|we got|we have got|i have|i got|i have got|got|he has|she has) [that] SS ' + PINW, pinned);
  p('(my teammate|my guy|my buddy|my boy|my partner|our guy|my man|teammate) (has|got|has got) [that] SS ' + PINW, pinned);
  p('X (has|got|has got) [that] SS ' + PINW, function (m, g) { return g.mates[m[1]] || okName(g, m[1]) ? hEnemies(g, m[2], 0.8, { pinned: true }) : null; });
  p('SS [is|are|got|stays|is still|are still|is getting|are getting|is now|still] ' + PINW, function (m, g) {
    var list = listOf(g, m[1]);
    if (list.length === 1 && list[0].q === 'us') return hMate(g, m[1].trim(), 0.8);      // "our snake one is pinned": a teammate, there
    return hEnemies(g, m[1], 0.9, { pinned: true }, strong);                             // "the can is stuck" could be about a can
  });
  p('(i am|we are) (pinning|pinning down|suppressing|containing|locking down|laning|holding down) SS [down|in|there|pinned|tucked|locked|locked down|tucked in]', pinned);
  p('(my teammate|my guy|my buddy|my boy|my partner|our guy|teammate|we|i|he|she) (has|have|got|has got|have got) (him|them|her|that guy|their guy|em|1|guy) ' + PINW + ' ' + IN + ' SS', pinned);
  p('(he|she|they|that guy|their guy|guy|1) (is|are) ' + PINW + ' ' + IN + ' SS', pinned);

  // -- I am being shot at from ...: "pinned from", "getting shot from", "taking paint from", "paint coming from", "lane from"
  function shot(m, g) { return hEnemies(g, m[1], 0.9, { shot: true }); }
  p('[i am|we are|i keep|i am still|i am just|still|i am totally|we keep] [getting|being|taking] ' + HITW + ' [down|in|bad|hard] (from|by|off|off of|out of) SS', shot);
  p('[i am|we are|i keep|still|i am still] (getting|taking|catching|eating|receiving) (paint|fire|shots|heat|balls|rounds|pressure|incoming|a lot of paint|lot of paint) (from|off|off of|out of) SS', shot);
  p('(paint|fire|shots|incoming|heat|balls|rounds|pressure) (from|out of|off) SS', shot);
  p('[i see|i can see|seeing|there is|i got] [a|his|their|that|some] (paint|fire|shots|balls|rounds|stream|paint stream|heat|it|that) [is|are|keeps] (coming|incoming|flying|pouring|raining) [in|down] (from|off|out of) SS', shot);
  p('[there is|they have|he has|they got|he got|got|i have|taking|she has|it is|he has got|they have got|she has got] [a|his|their|that|1|another] (lane|lanes|laner|shooter|stream) [on me|on us|open|coming|shooting] (from|out of|off) SS', shot);
  p('SS (is|are|keeps|keep|is still|are still|still) (shooting|laning|pinning|lighting|gunning|pressuring|hammering|spraying|working|firing|shooting at|laning at|gunning for|lighting up|pinning down|firing at|firing on|hitting|peppering|pounding|on|all over) [at|down|up] (me|us|my bunker|my side|my position|my spot)', shot);
  p('SS (has|have|got|has got|have got|still has) (me|us) ' + PINW, shot);
  p('SS (has|have|still has) (me|us)', shot);
  p('SS (has|have|got|has got|have got) (a lane|lane|a bead|a line|eyes|a shot|shots|a angle|angle) (on|at) (me|us)', shot);
  p('(he|they|she|that guy|this guy|guy|someone|somebody|1|shooter|enemy) (is|are) (shooting|laning|pinning|gunning|lighting|firing|shooting at|laning at|firing at|pinning down|lighting up) (me|us|at me|at us|me up|us up|me down|us down) (from|out of|in|at|behind|off) SS', shot);

  // -- an enemy moved: "they moved to ...", "bumped to ...", "he's moving up the snake"
  p('(he|she|they|enemy|their guy|that guy|this guy|guy|player|1|1 of them|someone|somebody|another|another 1|1 guy) [is|are|has|have|just|has just|have just] ' + MV + ' ' + DIR + ' ' + TO + ' S', function (m, g) { return hMove(g, m[1]); });
  p('[just] (' + MOVED + ') ' + DIR + ' ' + TO + ' S', function (m, g) { return strong(spotAt(g, m[1])) ? hMove(g, m[1]) : null; });      // nobody named: "walked to the middle" could be anyone
  p('S [is|has|just|has just|is now] ' + MV + ' ' + DIR + ' ' + TO + ' S', function (m, g) { return hMove(g, m[2], m[1]); });
  p('[he|she|they|their guy|that guy|guy|1|someone] [is|are|has|just] ' + MV + ' ' + DIR + ' from S ' + TO + ' S', function (m, g) { return hMove(g, m[2], m[1]); });
  p('[he|she|they|their guy|that guy|guy|1|someone] [is|are|has|just] ' + MV + ' ' + DIR + ' ' + TO + ' S from S', function (m, g) { return hMove(g, m[1], m[2]); });
  p('(he|she|they|enemy|their guy|that guy|guy|player|1|someone|somebody) [is|are|keeps|just] ' + CREEP + ' (up|down|along|through) S', function (m, g) { return hLane(g, m[1], 'them'); });
  p('S [is|keeps|just] ' + CREEP + ' (up|along) S', function (m, g) { return hLane(g, m[2], 'them', m[1]); });

  // -- where I am: "I'm in ...", "moving to ..."
  p('i am [now|still|sitting|posted|set|tucked|back|up|over|pinned|pinned down|stuck|laying|lying|crawling|hiding|here|good|alive|living|camping|standing|safe] [in|at|on|behind|by|near|inside] S', function (m, g) { return hMe(g, m[1]); });
  p('[i am|i will be|i am now|i am just] (' + MOVING + ') ' + DIR + ' ' + TO + ' S', function (m, g) { return hMe(g, m[1]); });
  p('i [just|have|have just] (' + MOVED + '|made it|got) ' + DIR + ' ' + TO + ' S', function (m, g) { return hMe(g, m[1]); });
  p('made it ' + DIR + ' ' + TO + ' S', function (m, g) { return hMe(g, m[1]); });      // nobody says this about an enemy
  p('[i am] (' + MOVING + ') (up|along) S', function (m, g) { return hLane(g, m[1], 'me'); });
  p('(put me|mark me|i am set|set me) [in|at|on|behind] S', function (m, g) { return hMe(g, m[1]); });

  // -- where a teammate is: "<mate> is in ..."
  p('(my|our) [snake|dorito|back|mid|front|other|home] (guy|buddy|boy|partner|teammate|man|friend|player|dude) [is|are] ' + ADV + ' ' + IN + ' S', function (m, g) { return hMate(g, m[1], 0.85); });
  p('(teammate|friendly|mate|1 of ours|1 of us|buddy) [is|are] ' + ADV + ' ' + IN + ' S', function (m, g) { return hMate(g, m[1], 0.85); });
  p('(we have|we have got) (a guy|1|someone|a player|a man|a teammate|a body|somebody|a friendly) ' + ADV + ' ' + IN + ' S', function (m, g) { return hMate(g, m[1], 0.8); });
  // several of ours at one bunker: "two of us in snake fifty", "we have two in D2", "a couple of us at home"
  // ("we got two at D2" could be two of theirs eliminated: not taken. "two guys on D2" is theirs.)
  function ours(m, g) { return several(g, Number(m[1]), m[2], 'us'); }
  p('[there are] N (of us|of ours|teammates|friendlies|mates) [is|are] ' + ADV + ' ' + IN + ' S', ours);
  p('(we have|we have got) N [of us|of ours|guys|players|teammates|friendlies|mates] ' + ADV + ' ' + IN + ' S', ours);
  p('[there are] (a couple of us|couple of us|a couple of ours|a pair of us) [is|are] ' + ADV + ' ' + IN + ' S', function (m, g) { return several(g, 2, m[1], 'us'); });
  p('X (is|are) ' + ADV + ' ' + IN + ' S', function (m, g) { return hNamedMate(g, m[1], m[2]); });
  p('X (is|are) ' + ADV + ' S', function (m, g) { return g.mates[m[1]] ? hMate(g, m[2], 0.85) : null; });      // "Will is home": only for a name on the roster
  p('X [is|has|just|has just] ' + MV + ' ' + DIR + ' ' + TO + ' S', function (m, g) { return hNamedMate(g, m[1], m[2]); });

  // -- several of theirs at one bunker: "two on D2", "there are three at home", "I see two guys in the snake fifty", "a couple on D3"
  // ("I got two at D2" and "they got two at D2" can mean two eliminated: not read as a count here.)
  var SEE = '[there is|there are|i see|i can see|i have|i have got|i got eyes on|i have eyes on|i spot|i spotted|i saw|we see|seeing|spotted|eyes on|they have]';
  var MANY = '[guys|players|of them|dudes|enemies|bodies|people]';
  p(SEE + ' N ' + MANY + ' [is|are] ' + ADV + ' ' + IN + ' S', function (m, g) { return several(g, Number(m[1]), m[2], 'them'); });
  p(SEE + ' (a couple|couple|a couple of|couple of|a pair of|pair of|a pair) ' + MANY + ' [is|are] ' + ADV + ' ' + IN + ' S', function (m, g) { return several(g, 2, m[1], 'them'); });
  p(SEE + ' N ' + MANY + ' S', function (m, g) { return strong(spotAt(g, m[2])) ? several(g, Number(m[1]), m[2], 'them') : null; });      // "two snake fifty": no "at", so only a name that leaves no doubt

  // -- an enemy is at ...: "one in snake one", "guy at D2", "he's on the fifty snake"
  function enemy(m, g) { return hEnemies(g, m[1], 0.9); }
  p('[there is|there are] (a|1|2|3|another|another 1|some) [guy|guys|player|players|dude|enemy|man|kid|shooter|body|gun|of them] [is|are] ' + ADV + ' ' + IN + ' SS', enemy);
  p('[there is|there are] (guy|player|dude|enemy|shooter|someone|somebody|contact|movement|hostile|bad guy|kid|people|guys|players|enemies) [is|are] ' + ADV + ' ' + IN + ' SS', enemy);
  p('(i see|i have|i got eyes on|they have|they got|seeing|spotted|eyes on|i spot|i spotted|i saw|saw|we see|i have got) (a|1|2|3|another|some|a guy|1 guy|guy|someone|somebody|a player|player|him|them|a shooter|shooter|movement) ' + ADV + ' ' + IN + ' SS', enemy);
  p('(i see|seeing|spotted|eyes on|contact|enemy|enemies|hostile|shooter|movement|1|2|3|another|another 1|guy|player|someone|i spot|we see|there is|there are|i have eyes on) (at|in|on) SS', enemy);
  // v0.7.5: "eyes on temple": "eyes on" first thing is a callout, so a one-word bunker ("home", "can", "center") is enough
  p('(eyes on|i have eyes on|i got eyes on|got eyes on) S', function (m, g) { var sp = spotAt(g, m[1]); return strong(sp) ? null : hEnemies(g, m[1], 0.8); });
  p('(i see|seeing|spotted|eyes on|contact|enemy|enemies|hostile|shooter|movement|1|2|3|another|another 1|guy|player|someone|i spot|we see|there is|there are|i have eyes on) SS',
    function (m, g) { return hEnemies(g, m[1], 0.9, null, listed(g, m[1], strong)); });      // no "at": "one snake fifty" yes, "one cake" no
  p(ESUBJ + ' [is|are] ' + ADV + ' ' + IN + ' SS', enemy);
  p('(he|she|they) (is|are) SS', function (m, g) { return hEnemies(g, m[1], 0.8, null, strong); });
  p('(he|she|they|someone|1|1 guy|guy) (is|are) (pushing|running|taking|working|crawling) S', function (m, g) { return spotAt(g, m[1]).t.charAt(0) === '#' ? hEnemies(g, m[1], 0.7) : null; });
  function enemyStrong(m, g) { return hEnemies(g, m[1], 0.9, null, strong); }      // "home is hot" could be about home
  p('SS [is|are|still] (hot|live|occupied|active|still there|still in|still alive|still live|still hot|still up|shooting|laning|gunning|alive)', enemyStrong);
  p('SS (has|have|got|has got|have got) (1|a guy|a player|someone|a shooter|2|a gun|somebody|another)', enemyStrong);
  // -- a bare bunker name: an enemy, on THEIR side. A single everyday word ("home", "middle", "can") is not enough on its own.
  p('SS', function (m, g) { var r = hEnemies(g, m[1], 0.8, null, listed(g, m[1], standsAlone)); if (r) r.bare = true; return r; });

  var G_CODE = /^(?:(?:g|gee) (\d+) )+$/;
  // One stretch of words, read as bunkers + plain words: the first callout it is, or null.
  function clause(items, g) {
    var sp = [], str = '', i, m, r;
    items.forEach(function (it) { if (typeof it === 'string') str += it + ' '; else { str += '\u00a7' + sp.length + ' '; sp.push(it); } });
    g.sp = sp;
    if ((m = G_CODE.exec(str))) return Number(m[1]) >= 1 && Number(m[1]) <= 9 ? tally(Number(m[1]), 0.8) : null;      // "G2": one more of theirs is out
    for (i = 0; i < PATTERNS.length; i++) {
      m = PATTERNS[i].re.exec(str);
      if (m && (r = PATTERNS[i].fn(m, g, str))) return r;
    }
    return null;
  }

  var LEAD = [['heads', 'up'], ['watch', 'out'], ['look', 'out'], ['watch', 'it'], ['oh', 'shit'], ['holy', 'shit'], ['come', 'on'], ['hey'], ['yo'], ['oh'],
    ['ok'], ['yeah'], ['guys'], ['team'], ['boys'], ['careful'], ['damn'], ['shit'], ['fuck'], ['copy'], [','],
    ['dude'], ['bro'], ['like'], ['and'], ['uh'], ['um'], ['so'], ['okay']];      // v0.7.4: filler first ("dude their snake two")
  var TRAIL = [['i', 'cannot', 'move'], ['cannot', 'move'], ['right', 'now'], ['over', 'there'], ['come', 'on'], ['help', 'me'], ['watch', 'out'], ['heads', 'up'],
    ['guys'], ['team'], ['boys'], ['man'], ['bro'], ['dude'], ['please'], ['copy'], ['over'], ['damn'], ['shit'], ['ok'], ['yeah'], ['now'], ['again'], ['help'],
    ['careful'], [',']];
  // Taken off the ends too, but then a bare bunker name is NOT taken: "snake fifty, go go go" and "look, snake side" may be
  // orders to a teammate, and "that's because snake fifty ..." hangs on something else. A full callout is fine with them
  // ("that's because my teammate has them pinned down on snake fifty", "D2 is out, go go go").
  var PUSHY = [['yeah', 'that', 'is', 'because'], ['that', 'is', 'because'], ['let', 'us', 'go'], ['because'], ['go'], ['push'], ['move'], ['hurry'], ['look'], ['listen']];
  var SEP = bag(', and plus also then');

  function callout(tokens, g) {
    var t = tokens.slice(), again = true, pushy = false, r;
    function lead(ph) { if (t.length > ph.length && startsWith(t, ph)) { t = t.slice(ph.length); again = true; return true; } return false; }
    function trail(ph) { if (t.length > ph.length && endsWith(t, ph)) { t = t.slice(0, t.length - ph.length); again = true; return true; } return false; }
    while (t[0] === ',') t.shift();             // a full stop or comma at either end says nothing
    while (t[t.length - 1] === ',') t.pop();
    tokens = t.slice();
    r = reading(t.slice(), g, false);           // the words as they came ...
    if (r) return r;
    while (again) {                             // ... then with interjections taken off both ends ("heads up", "guys", "go go go")
      again = false;
      LEAD.forEach(lead); TRAIL.forEach(trail);
      PUSHY.forEach(function (ph) { if (lead(ph) || trail(ph)) pushy = true; });
    }
    return t.length < tokens.length ? reading(t, g, pushy) : null;
  }
  function reading(t, g, pushy) {
    var i, L, segs, r, words = t.filter(function (w) { return w !== ','; });
    g.repeated = false;
    if (!words.length || words.length > MAX_TOKENS) return null;
    for (i = 0; i < words.length; i++) if (DOUBT[words[i]]) return null;
    // the same thing shouted two or three times is said once
    for (L = 1; L <= words.length / 2; L++) {
      if (words.length % L) continue;
      for (i = L; i < words.length && words[i] === words[i % L]; i++) { /* same */ }
      if (i === words.length) { t = words.slice(0, L); g.repeated = true; break; }
    }
    // "D2's got me pinned": 's is "has" there. "G won", "gee too": a number, as heard.
    for (i = 0; i + 1 < t.length; i++) {
      if (t[i] === 'is' && t[i + 1] === 'got') t[i] = 'has';
      if (t[i] !== 'g' && t[i] !== 'gee') continue;
      if (t[i + 1] === 'won' || t[i + 1] === 'wan') t[i + 1] = '1';
      else if (t[i + 1] === 'to' || t[i + 1] === 'too' || t[i + 1] === 'tu') t[i + 1] = '2';
      else if (t[i + 1] === 'for' || t[i + 1] === 'fore') t[i + 1] = '4';
    }
    segs = segment(t, g.V);
    for (i = 0; i < segs.length; i++) {
      r = whole(segs[i], g);
      if (r) return r.bare && pushy ? null : r;
    }
    return null;
  }
  // The whole utterance as one callout; failing that, as two to four callouts in one breath, every one of them understood.
  function whole(items, g) {
    var r = clause(items, g), parts = [[]], evs = [], conf = 1, bare = false, more = false, i, last, at, lastBare = false;
    if (r) return finish(r.events, r.conf, r.bare, r.more);
    items.forEach(function (it) { if (typeof it === 'string' && SEP[it]) parts.push([]); else parts[parts.length - 1].push(it); });
    parts = parts.filter(function (pt) { return pt.length; });
    if (parts.length < 2 || parts.length > MAX_LIST) return null;
    for (i = 0; i < parts.length; i++) {
      r = clause(parts[i], g);
      if (!r) return null;
      last = evs[evs.length - 1];
      // v0.7.5: "dorito four, he's out": the bunker just named is where that one is out (not an enemy there AND one out)
      if (r.events.length === 1 && r.events[0].t === 'out' && r.events[0].team === 'them' && !r.events[0].spot && !r.more &&
        lastBare && evs.length === 1 && last && last.t === 'enemy' && !last.approx && !last.pinned) {
        evs[0] = { t: 'out', team: 'them', spot: last.spot, x: last.x, y: last.y }; bare = false; lastBare = false; conf = Math.min(conf, r.conf);
        continue;
      }
      lastBare = !!(r.bare && r.events.length === 1);
      if (r.bare && r.events.length === 1 && i > 0 && last && last.t === 'out' && last.team === 'them' && !last.spot) {
        at = resolve(g, g.sp[0], 'them', 'out');                           // "got him ... snake fifty": that is where
        if (at && at.name) { last.spot = at.name; last.x = at.x; last.y = at.y; }
        continue;
      }
      if (r.bare) bare = true;
      if (r.more) more = true;
      evs = evs.concat(r.events); conf = Math.min(conf, r.conf);
    }
    return finish(evs, conf * 0.95, bare, more);
  }
  function finish(evs, conf, bare, more) {
    var seen = Object.create(null), out = [];
    evs.forEach(function (e) {
      var key = e.t + '|' + (e.spot || '') + '|' + (e.team || '') + '|' + (e.pinned ? 1 : 0) + (e.me ? '|me' : '') + (e.dup ? '|' + e.dup : '');
      if ((e.spot || e.me) && seen[key]) return;                          // the same bunker twice in one breath: once (but "two on D2" is two). I am out only once.
      seen[key] = 1; out.push(e);
    });
    if (!out.length || out.length > MAX_EVENTS) return null;
    return { events: out, conf: conf, bare: bare, more: !!more };
  }

  // ---------- 7. the words Jarvis answers with ----------
  var ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
    'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function num(n) {
    n = Math.round(n);
    if (!(n >= 0 && n < 100)) return String(n);
    return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  }
  function fit(s) { s = String(s || '').toUpperCase(); return s.length > MAX_SHOW ? s.slice(0, MAX_SHOW - 1).replace(/[\s\u00b7]+$/, '') + '\u2026' : s; }
  function spoken(F, name) {
    try { if (F && typeof F.speakName === 'function') return String(F.speakName(name)); } catch (_) { /* fall through */ }
    return String(name).toLowerCase();
  }
  function isTheirs(name) { return String(name).indexOf('their ') === 0; }
  // A side-level guess is spoken and shown as the side, never as a bunker: "their snake side", not "their snake one".
  function sideWords(name) { var l = laneOf(name); return (isTheirs(name) ? 'their ' : 'our ') + (l === 'S' ? 'snake side' : 'dorito side'); }
  function sayWhere(F, e, enemyKind) {
    if (e.approx && e.t !== 'me' && laneOf(e.spot)) return sideWords(e.spot);
    return (enemyKind && !isTheirs(e.spot) ? 'our ' : '') + spoken(F, e.spot);
  }
  function showWhere(e, enemyKind) {
    if (e.approx && e.t !== 'me' && laneOf(e.spot)) return sideWords(e.spot).toUpperCase();
    return (enemyKind && !isTheirs(e.spot) ? 'OUR ' : '') + String(e.spot).toUpperCase();
  }
  function joinAnd(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function kindOf(e) {
    return e.t === 'enemy' ? (e.pinned ? 'pinned' : 'enemy') : e.t === 'out' ? (e.me ? 'meout' : e.team === 'us' ? 'usout' : 'themout') : e.t;
  }
  var SHOW_PRE = { enemy: ['ENEMY \u00b7 '], pinned: ['PINNED \u00b7 ', 'PIN \u00b7 '], shot: ['INCOMING \u00b7 ', 'SHOT \u00b7 '], themout: ['DOWN \u00b7 '],
    usout: ['MATE DOWN \u00b7 ', 'DOWN \u00b7 '], move: ['MOVED \u00b7 '], mate: ['MATE \u00b7 '], me: ['YOU \u00b7 '] };
  // The confirmation: "where first, then what", in ONE sentence that ends with "copy that" (or holds "you"): "Their snake
  // fifty down, copy that." Heard back by the glasses' microphones, with or without its commas, it is never a callout
  // (see JARVIS): "their snake fifty down" on its own would count one more of theirs out.
  function wordEvents(evs, F, tallied) {
    var groups = [], say = [], show = '', first = evs[0], k0 = kindOf(first), more = evs.length - 1, i, c, text, n0;
    evs.forEach(function (e) {
      var k = kindOf(e), g = groups[groups.length - 1];
      if (g && g.k === k && k !== 'move' && k !== 'me' && k !== 'count') g.list.push(e); else groups.push({ k: k, list: [e] });
    });
    groups.forEach(function (g) {
      var enemyKind = g.k === 'enemy' || g.k === 'pinned' || g.k === 'shot' || g.k === 'themout' || g.k === 'move';
      var withSpot = g.list.filter(function (e) { return e.spot; }), bare = g.list.length - withSpot.length, e = g.list[0], places = [], where;
      withSpot.forEach(function (x) {      // a bunker named twice is said once, with how many are there
        var w = sayWhere(F, x, enemyKind), hit = places.filter(function (pl) { return pl.w === w; })[0];
        if (hit) hit.n++; else places.push({ w: w, n: 1 });
      });
      where = joinAnd(places.map(function (pl) { return pl.w; }));
      if ((g.k === 'enemy' || g.k === 'mate') && places.some(function (pl) { return pl.n > 1; })) {
        // "Their dorito two, two enemies, copy that." / "Their dorito two, two enemies, and their home, one enemy, copy that."
        say.push(places.map(function (pl, j) {
          return (j && j === places.length - 1 ? 'and ' : '') + pl.w + ', ' + (places.length > 1 || pl.n > 1 ? num(pl.n) + ' ' : '') +
            (g.k === 'enemy' ? (pl.n > 1 ? 'enemies' : 'enemy') : (pl.n > 1 ? 'teammates' : 'teammate'));
        }).join(', '));
      }
      else if (g.k === 'enemy') say.push(where + (places.length > 1 ? ', enemies' : ', enemy'));
      else if (g.k === 'pinned') say.push(where + ' pinned');
      else if (g.k === 'shot') say.push(where + ', shooting at you');
      else if (g.k === 'themout') { if (where) say.push(where + ' down'); if (bare) say.push(num(bare) + (tallied ? ' more down' : ' down')); }
      else if (g.k === 'usout') { if (where) say.push(where + ', teammate down'); if (bare) say.push(bare > 1 ? num(bare) + ' teammates down' : 'teammate down'); }
      else if (g.k === 'meout') say.push("you're out");
      else if (g.k === 'move') say.push(where + ', enemy moved');
      else if (g.k === 'mate') say.push(where + (places.length > 1 ? ', teammates' : ', teammate'));
      else if (g.k === 'me') say.push(where + ", that's you");
      else if (g.k === 'count') {
        if (fin(e.us) && fin(e.them)) say.push(num(e.us) + ' on ' + num(e.them));
        else if (fin(e.them)) say.push(e.them === 0 ? 'none left' : e.them === 1 ? 'one left' : num(e.them) + ' left');
        else say.push(e.us === 1 ? 'you are the last one' : num(e.us) + ' of us left');
      }
    });
    text = say.join(', ');
    text = cap(text) + (/\byou('re)?\b/.test(text) ? '.' : ', copy that.');
    // The lens line holds "·", which no recogniser writes, so it can never be read back as a callout either; and it is at
    // most 3 words (a place such as THEIR KNUCKLE 2, or a count such as 3 V 2, is one word; "·" and a "+N" are none).
    if (k0 === 'count') show = fin(first.us) && fin(first.them) ? 'COUNT \u00b7 ' + first.us + ' V ' + first.them : fin(first.them) ? 'THEM \u00b7 ' + first.them + ' LEFT' : 'US \u00b7 ' + first.us + ' LEFT';
    else if (k0 === 'meout') show = 'YOU ARE OUT';
    else if (!first.spot) {
      for (i = 1; i < evs.length && kindOf(evs[i]) === k0 && !evs[i].spot; i++) { /* count them */ }
      show = (k0 === 'usout' ? 'US \u00b7 ' + (i > 1 ? num(i).toUpperCase() : 'MATE') : 'THEM \u00b7 ' + num(i).toUpperCase()) + ' DOWN';      // "one MORE down" is said, not shown
      more -= i - 1;
    }
    else {
      // several at the first bunker: "2 ENEMIES · THEIR D2", "2 MATES · S50" (or "2 · THEIR D2" when that is too long)
      for (i = 1, n0 = 1; i < evs.length; i++) if (kindOf(evs[i]) === k0 && evs[i].spot === first.spot && !evs[i].approx === !first.approx) n0++;
      c = n0 > 1 && (k0 === 'enemy' || k0 === 'mate') ? [n0 + (k0 === 'enemy' ? ' ENEMIES' : ' MATES') + ' \u00b7 ', n0 + ' \u00b7 '] : SHOW_PRE[k0] || [''];
      more -= n0 - 1;
      for (i = 0; i < c.length; i++) {
        show = c[i] + showWhere(first, k0 !== 'usout' && k0 !== 'mate' && k0 !== 'me') + (more ? ' +' + more : '');
        if (show.length <= MAX_SHOW) break;
      }
      more = 0;
    }
    if (more) show += ' +' + more;
    return { say: text, show: fit(show) };
  }

  // ---------- 8. parse ----------
  function publicEvent(e) {   // only what the interface names (plus approx / me, both optional)
    var o = { t: e.t }, keys = ['spot', 'x', 'y', 'pinned', 'team', 'from', 'us', 'them', 'approx', 'me', 'side'], i;
    for (i = 0; i < keys.length; i++) if (e[keys[i]] !== undefined) o[keys[i]] = e[keys[i]];
    return o;
  }
  function jarvisSaid(words) {
    for (var i = 0; i < words.length; i++) if (JARVIS[words[i]] || (words[i] === 'copy' && words[i + 1] === 'that')) return true;
    return false;
  }
  function parse(text, ctx) {
    ctx = ctx || {};
    var nz = normalise(text), now = Number(ctx.now) || 0, w = wakeEnd(nz.raw), woke = w >= 0, weak = woke && wakeEnd.weak;
    var tokens = expand(woke ? nz.raw.slice(w) : nz.raw), words = tokens.filter(function (t) { return t !== ','; });
    var heard = (woke ? 'jarvis ' : '') + words.join(' '), mates = Object.create(null), qc, c, wd;
    function res(kind, o) {
      o = o || {};
      return { kind: kind, events: o.events || [], question: o.question || null, command: o.command || null, heard: heard.trim(),
        say: o.say || '', show: fit(o.show || ''), confidence: kind === 'none' ? 0 : Math.round((o.confidence || 0) * 100) / 100, wake: !!o.wake,
        wokeHere: woke && !weak };
    }
    if (woke && !words.length) return res('none', { wake: true });       // "Jarvis" alone: the question may follow (ctx.wakeAt)
    if (woke || (fin(ctx.wakeAt) && now - ctx.wakeAt >= 0 && now - ctx.wakeAt <= WAKE_HOLD_MS)) {
      qc = askOrOrder(words);
      if (qc && qc.kind === 'question') return res('question', { question: qc.what, confidence: 0.95 });
      // v0.7.4: a command needs a full wake word ("travis" wakes questions only), and switching sides or a new point / reset
      // needs it in the SAME breath: the 6 s carry-over after a lone "Jarvis" never wipes or flips the map.
      if (qc && !weak && (woke || (qc.what !== 'newpoint' && qc.what !== 'flip')))
        return res('command', { command: qc.what, say: ORDER_SAY[qc.what][0], show: ORDER_SAY[qc.what][1], confidence: 0.95 });
    }
    if (nz.asked) return res('none');                                     // a question to a teammate is never a callout
    if (jarvisSaid(words)) return res('none');                            // the microphones heard Jarvis, not him
    if (Array.isArray(ctx.mates)) ctx.mates.forEach(function (n) { if (typeof n === 'string' && n) mates[n.toLowerCase()] = 1; });
    c = callout(tokens, { V: vocab(ctx.F), F: ctx.F, state: ctx.state || null, now: now, mates: mates, sp: [], repeated: false });
    if (!c) return res('none');
    c.events = c.events.map(publicEvent);
    wd = wordEvents(c.events, ctx.F, c.more);
    return res('event', { events: c.events, say: wd.say, show: wd.show, confidence: c.conf });
  }

  // ---------- 9. apply: events -> a new state ----------
  function copyState(state) {
    var st = state && typeof state === 'object' ? copy(state) : {};
    st.players = Array.isArray(st.players) ? st.players.filter(function (q) { return q && typeof q === 'object'; }).map(copy) : [];
    if (st.alive && typeof st.alive === 'object') st.alive = copy(st.alive);
    if (st.me && typeof st.me === 'object') st.me = copy(st.me);
    if (st.shot && typeof st.shot === 'object') st.shot = copy(st.shot);
    if (st.point && typeof st.point === 'object') st.point = copy(st.point);
    return st;
  }
  function placed(ev) { return typeof ev.spot === 'string' && ev.spot !== '' && fin(ev.x) && fin(ev.y); }
  // The live marks of that team at that bunker (same name, or unnamed within 4 ft), newest first; of two seen at the same
  // moment, the one added last first.
  function marksAt(st, team, ev) {
    var out = [];
    st.players.forEach(function (q, i) {
      if (q.team !== team || q.out) return;
      if (q.spot === ev.spot || (!q.spot && fin(q.x) && fin(q.y) && Math.hypot(q.x - ev.x, q.y - ev.y) <= 4)) out.push(i);
    });
    return out.sort(function (a, b) { return ((st.players[b].seenAt || 0) - (st.players[a].seenAt || 0)) || (b - a); });
  }
  function findMark(st, team, ev) { var all = marksAt(st, team, ev); return all.length ? all[0] : -1; }
  function newId(st, now) {
    var base = 'c' + Math.max(0, Math.floor(now)).toString(36), id = base, k = 0, used = Object.create(null);
    st.players.forEach(function (q) { used[q.id] = 1; });
    while (used[id]) id = base + '-' + (++k);
    return id;
  }
  // Room for one more: an old X goes first, then the stalest mark nobody has confirmed for 10 s. Live marks are never pushed out.
  function evictable(st, now) {
    var best = -1, score = Infinity;
    st.players.forEach(function (q, i) {
      var t = q.out ? (q.outAt || 0) : (q.seenAt || 0), s;
      if (now - t < STALE_MS) return;
      s = (q.out ? 0 : 1e15) + t;
      if (s < score) { score = s; best = i; }
    });
    return best;
  }
  function addMark(st, mark, now) {
    var i;
    if (st.players.length >= MAX_PLAYERS) {
      i = evictable(st, now);
      if (i < 0) return null;
      st.players.splice(i, 1);
    }
    st.players.push(mark);
    return mark;
  }
  function refresh(q, ev, now) {
    q.x = ev.x; q.y = ev.y; q.spot = ev.spot;
    if (!(q.seenAt > now)) { q.seenAt = now; q.src = 'call'; }            // the newest report names the source
    if (ev.approx === true) q.approx = true; else delete q.approx;
    return q;
  }
  // The live marks of that team on the same lane and half as this bunker ("somewhere in their snake"), newest first.
  function laneMarks(st, team, spot, onlyGuess) {
    var lane = laneOf(spot), out = [];
    if (!lane) return out;
    st.players.forEach(function (q, i) {
      if (q.team !== team || q.out || typeof q.spot !== 'string' || laneOf(q.spot) !== lane || isTheirs(q.spot) !== isTheirs(spot)) return;
      if (onlyGuess && q.approx !== true) return;
      out.push(i);
    });
    return out.sort(function (a, b) { return ((st.players[b].seenAt || 0) - (st.players[a].seenAt || 0)) || (b - a); });
  }
  function laneMark(st, team, spot, onlyGuess) { var all = laneMarks(st, team, spot, onlyGuess); return all.length ? all[0] : -1; }
  // A side-level report ("somewhere in their snake") refreshes the mark it is about and leaves it where it is.
  function sideRefresh(q, now) {
    if (!(q.seenAt > now)) { q.seenAt = now; q.src = 'call'; }
    q.approx = true;
    return q;
  }
  // One report of one player at one bunker. 'taken' holds the marks that OTHER players of the same callout already took
  // ("two on D2" is two players: the second may not take the first one's mark). The report takes the newest live mark at
  // that bunker nobody else took; else on that lane a side-level guess (an exact report) or anyone (a side-level report);
  // else it is a new mark. Two players reported at one bunker are two marks, never one.
  function report(st, team, ev, now, taken) {
    function free(j) { return !taken || taken.indexOf(st.players[j]) < 0; }
    var at = marksAt(st, team, ev).filter(free), lane, q;
    if (at.length) return refresh(st.players[at[0]], ev, now);
    lane = laneMarks(st, team, ev.spot, ev.approx !== true).filter(free);
    if (lane.length) return ev.approx === true ? sideRefresh(st.players[lane[0]], now) : refresh(st.players[lane[0]], ev, now);
    q = { id: newId(st, now), team: team, x: ev.x, y: ev.y, spot: ev.spot, seenAt: now, src: 'call' };
    if (ev.approx === true) {
      q.approx = true;
      // a guess made BESIDE players already marked exactly on that lane ("two in the snake" with one known at snake
      // fifty): those marks are other players, so a later refresh of one of them does not take this guess away (settle)
      lane = laneMarks(st, team, ev.spot, false).map(function (j) { return st.players[j]; })
        .filter(function (o) { return o.approx !== true && (typeof o.id === 'string' || fin(o.id)); }).map(function (o) { return o.id; });
      if (lane.length) q.beside = lane.slice(0, MAX_AT_ONE + 2);
    }
    return addMark(st, q, now);
  }
  function lower(st, team) {
    if (st.alive && fin(st.alive[team])) st.alive[team] = Math.max(0, st.alive[team] - 1);
  }
  function headCount(v) { return fin(v) ? Math.max(0, Math.min(99, Math.round(v))) : null; }

  function apply(state, events, now) {
    var st = copyState(state), shotSet = false, over, said = Object.create(null), who = Object.create(null), taken = { them: [], us: [] };
    if (!Array.isArray(events) || !fin(now)) return st;
    // Which player of this callout a report is about. The same report twice ("two on D2": enemy at D2, enemy at D2) is two
    // players, the 1st and the 2nd at D2; two kinds of report at one bunker ("D2 is shooting at me, enemy D2") are one.
    function player(team, ev) {
      var where = team + '|' + ev.spot + '|' + (ev.approx === true ? 1 : 0), kind = where + '|' + ev.t, slot, q;
      said[kind] = (said[kind] || 0) + 1;
      slot = where + '#' + said[kind];
      q = who[slot];
      if (q && !q.out && st.players.indexOf(q) >= 0) return ev.approx === true && q.spot !== ev.spot ? sideRefresh(q, now) : refresh(q, ev, now);
      q = report(st, team, ev, now, taken[team]);
      if (q) { who[slot] = q; taken[team].push(q); }
      return q;
    }
    events.slice(0, MAX_EVENTS).forEach(function (ev) {
      var q, i, j, team, n;
      if (!ev || typeof ev !== 'object') return;
      if (ev.t === 'enemy' || ev.t === 'shot') {
        if (!placed(ev)) return;
        q = player('them', ev);
        if (!q) return;
        if (ev.pinned === true) q.pinnedAt = now;
        if (ev.t === 'shot' && !shotSet) { st.shot = { id: q.id, at: now }; shotSet = true; }
      } else if (ev.t === 'mate') {
        if (placed(ev)) player('us', ev);
      } else if (ev.t === 'me') {
        if (placed(ev)) st.me = { x: ev.x, y: ev.y, spot: ev.spot };
      } else if (ev.t === 'move') {
        if (!placed(ev)) return;
        i = -1;
        if (typeof ev.from === 'string' && ev.from && ev.from !== ev.spot) {
          st.players.forEach(function (o, k) { if (i < 0 && o.team === 'them' && !o.out && o.spot === ev.from) i = k; });
        }
        j = findMark(st, 'them', ev);
        if (i >= 0 && j >= 0) { refresh(st.players[j], ev, now); st.players.splice(i, 1); }      // he is already marked there: one mark, not two
        else if (i >= 0) { q = refresh(st.players[i], ev, now); delete q.pinnedAt; }             // the same mark moves and keeps its id
        else report(st, 'them', ev, now);
      } else if (ev.t === 'out') {
        team = ev.team;
        if (team !== 'us' && team !== 'them') return;
        if (ev.me === true || typeof ev.spot !== 'string' || !ev.spot) { lower(st, team); return; }
        i = fin(ev.x) && fin(ev.y) ? findMark(st, team, ev) : -1;
        if (i < 0) st.players.forEach(function (o, k) { if (i < 0 && o.team === team && !o.out && o.spot === ev.spot) i = k; });
        if (i < 0 && fin(ev.x) && fin(ev.y)) {      // nobody marked exactly there, but "someone on that lane" was: that is him
          i = laneMark(st, team, ev.spot, true);
          if (i >= 0) { q = st.players[i]; q.x = ev.x; q.y = ev.y; q.spot = ev.spot; delete q.approx; }
        }
        if (i >= 0) { q = st.players[i]; q.out = true; q.outAt = now; q.src = 'call'; lower(st, team); return; }
        for (j = 0; j < st.players.length; j++) {
          q = st.players[j];                                                 // the same elimination, reported a second time: once
          if (q.team === team && q.out && q.spot === ev.spot && fin(q.outAt) && Math.abs(now - q.outAt) <= DUP_OUT_MS) return;
        }
        if (fin(ev.x) && fin(ev.y)) addMark(st, { id: newId(st, now), team: team, x: ev.x, y: ev.y, spot: ev.spot, seenAt: now, out: true, outAt: now, src: 'call' }, now);
        lower(st, team);
      } else if (ev.t === 'count') {
        ['us', 'them'].forEach(function (k) {
          n = headCount(ev[k]);
          if (n == null) return;
          st.alive = st.alive && typeof st.alive === 'object' ? st.alive : {};
          st.alive[k] = n;
        });
      }
    });
    while (st.players.length > MAX_PLAYERS) {      // a state that came in over the limit: old X first, then the stalest
      over = evictable(st, now);
      if (over < 0) { over = 0; st.players.forEach(function (o, k) { if ((o.seenAt || 0) < (st.players[over].seenAt || 0)) over = k; }); }
      st.players.splice(over, 1);
    }
    return st;
  }

  // One enemy, one mark: a mark that is only a side-level guess ("somewhere in their snake") gives way to a newer exact mark
  // of the same team on the same lane and half - whoever placed it (the spotter page, the camera). Each exact mark stands for
  // ONE guess (the oldest it is newer than): two guesses ("two in the snake") and one enemy seen exactly leave one guess.
  // A guess made beside a player already marked there (its 'beside' list) never gives way to that player's mark.
  function settle(state) {
    var st = copyState(state), gone = Object.create(null), taken = [];
    function lane(q) { return q.team + '|' + laneOf(q.spot) + '|' + (isTheirs(q.spot) ? 1 : 0); }
    function live(q) { return q && !q.out && typeof q.spot === 'string' && laneOf(q.spot); }
    var guesses = st.players.filter(function (q) { return live(q) && q.approx === true; });
    guesses.sort(function (a, b) { return (a.seenAt || 0) - (b.seenAt || 0); });       // the oldest guess gives way first
    st.players.filter(function (q) { return live(q) && q.approx !== true; })
      .sort(function (a, b) { return (a.seenAt || 0) - (b.seenAt || 0); })
      .forEach(function (q) {
        for (var i = 0; i < guesses.length; i++) {
          var g = guesses[i];
          if (taken.indexOf(g) < 0 && lane(g) === lane(q) && (q.seenAt || 0) > (g.seenAt || 0) && !(Array.isArray(g.beside) && g.beside.indexOf(q.id) >= 0)) {
            taken.push(g); gone[st.players.indexOf(g)] = 1; return;
          }
        }
      });
    st.players = st.players.filter(function (q, i) { return !gone[i]; });
    return st;
  }

  // ---------- 10. undo: take one applied callout back out ("Jarvis, scratch that") ----------
  function same(a, b) {
    var k;
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    for (k in a) if (Object.prototype.hasOwnProperty.call(a, k) && a[k] !== b[k]) return false;
    for (k in b) if (Object.prototype.hasOwnProperty.call(b, k) && a[k] !== b[k]) return false;
    return true;
  }
  function byId(state) {
    var m = Object.create(null);
    ((state && Array.isArray(state.players) && state.players) || []).forEach(function (q) { if (q && typeof q === 'object') m[q.id] = q; });
    return m;
  }
  // state: the game now. before/after: the state just before and just after the callout was applied.
  // Whatever the callout did and nobody has touched since is taken back; anything changed since then is left alone.
  function undo(state, before, after) {
    var st = copyState(state), B = byId(before), A = byId(after), have = Object.create(null), k;
    st.players = st.players.filter(function (q) { return !(A[q.id] && !B[q.id]); })      // marks the callout made
      .map(function (q) { var a = A[q.id], b = B[q.id]; return a && b && !same(a, b) && same(q, a) ? copy(b) : q; });      // marks it changed
    st.players.forEach(function (q) { have[q.id] = 1; });
    for (k in B) if (!A[k] && !have[k] && st.players.length < MAX_PLAYERS) st.players.push(copy(B[k]));      // marks it merged away
    ['us', 'them'].forEach(function (t) {
      var b = before && before.alive ? before.alive[t] : undefined, a = after && after.alive ? after.alive[t] : undefined;
      if (!fin(a) || !st.alive || !fin(st.alive[t])) return;
      if (fin(b)) st.alive[t] = Math.max(0, Math.min(99, st.alive[t] + (b - a)));
      else if (st.alive[t] === a) delete st.alive[t];
    });
    if (st.alive && !(before && before.alive) && !Object.keys(st.alive).length) delete st.alive;
    ['me', 'shot'].forEach(function (f) {
      var b = before ? before[f] : undefined, a = after ? after[f] : undefined;
      if (!same(a, b) && same(st[f], a)) st[f] = b && typeof b === 'object' ? copy(b) : null;
    });
    return st;
  }

  // ---------- 11. track: what Jarvis remembers about enemies ----------
  // track = { enemies: { id: { spot, x, y, lastAt, src, pinnedUntil, out[, approx] } }, point }
  // A mark that is taken off the map (erased, undone, a new point) is forgotten at once. A mark that simply gets old stays
  // here for two minutes, long after the lens stopped showing it, and every answer built on it says how old it is.
  function track(prev, state, now) {
    var old = (prev && prev.enemies) || {}, out = { enemies: {}, point: prev && fin(prev.point) ? prev.point : 0 }, k, e;
    now = Number(now);
    if (!state || typeof state !== 'object' || !Array.isArray(state.players)) {      // no state (link down): keep what we knew, let it age
      for (k in old) if (Object.prototype.hasOwnProperty.call(old, k) && now - old[k].lastAt <= TRACK_MS) out.enemies[k] = copy(old[k]);
      return out;
    }
    out.point = state.point && fin(state.point.startedAt) && state.point.startedAt > 0 ? state.point.startedAt : 0;
    state.players.forEach(function (q) {
      var id, was, last, pin;
      if (!q || typeof q !== 'object' || q.team !== 'them' || !fin(q.x) || !fin(q.y) || q.id == null) return;
      id = String(q.id);
      if (id === '__proto__') return;
      was = Object.prototype.hasOwnProperty.call(old, id) ? old[id] : null;
      last = q.out ? (fin(q.outAt) && q.outAt > 0 ? q.outAt : (q.seenAt || 0)) : (fin(q.seenAt) ? q.seenAt : 0);
      if (!(now - last <= TRACK_MS)) return;
      pin = fin(q.pinnedAt) && q.pinnedAt > 0 ? q.pinnedAt + PIN_MS : 0;
      if (was && was.spot === (q.spot || '') && fin(was.pinnedUntil)) pin = Math.max(pin, was.pinnedUntil);
      e = { spot: typeof q.spot === 'string' ? q.spot : '', x: q.x, y: q.y, lastAt: last, src: q.src === 'call' || q.src === 'cam' ? q.src : 'spot',
        pinnedUntil: q.out ? 0 : pin, out: !!q.out };
      if (q.approx === true) e.approx = true;
      out.enemies[id] = e;
    });
    // Every live mark is one enemy: two marks at one bunker are two players there ("two on D2"), never one.
    return out;
  }

  // ---------- 12. answer: IGL-style, one idea, never a position nobody reported ----------
  function ago(sec) {
    if (sec < 60) return num(sec) + (sec === 1 ? ' second ago' : ' seconds ago');
    return sec < 120 ? 'over a minute ago' : num(Math.floor(sec / 60)) + ' minutes ago';
  }
  function known(tr, now) {
    var a = [], k, e;
    for (k in tr.enemies) {
      if (!Object.prototype.hasOwnProperty.call(tr.enemies, k)) continue;
      e = tr.enemies[k];
      if (!e || e.out || !fin(e.lastAt) || !(now - e.lastAt <= TRACK_MS)) continue;
      a.push({ id: k, spot: e.spot, x: e.x, y: e.y, age: Math.max(0, now - e.lastAt), sec: Math.max(0, Math.round((now - e.lastAt) / 1000)),
        heard: e.src === 'call', pinned: e.pinnedUntil > now, approx: e.approx === true });
    }
    a.sort(function (p1, p2) { return p1.age - p2.age; });
    return a;
  }
  function nameOf(F, e) {
    var s;
    if (e.spot) return e.spot;
    try { s = F && typeof F.nearestSpot === 'function' ? F.nearestSpot(e.x, e.y, 12) : null; } catch (_) { s = null; }
    return s && s.name ? s.name : '';
  }
  function enemyAt(F, n) { return (isTheirs(n) ? '' : 'our ') + spoken(F, n); }      // an enemy in OUR half: "our snake fifty"
  function whereSay(F, e) {
    var n = nameOf(F, e), side;
    if (n) return e.approx && laneOf(n) ? sideWords(n) : enemyAt(F, n);
    try { side = F && typeof F.sideOf === 'function' ? String(F.sideOf(e.x)).toLowerCase() : ''; } catch (_) { side = ''; }
    return 'the open' + (side === 'snake' || side === 'dorito' ? ', ' + side + ' side' : '');
  }
  function whereShow(F, e) { var n = nameOf(F, e); return n ? (e.approx && laneOf(n) ? sideWords(n) : (isTheirs(n) ? '' : 'our ') + n).toUpperCase() : 'OPEN FIELD'; }
  // Every age is said with "ago", one of Jarvis' own words: "Their snake fifty, now." heard back would be a callout.
  function whenSay(e) { return e.heard ? (e.sec < 2 ? 'called a moment ago' : 'called ' + ago(e.sec)) : (e.age < 3000 ? 'seen a moment ago' : ago(e.sec)); }
  function spotName(s) { return typeof s === 'string' ? s : s && typeof s === 'object' ? String(s.name || s.spot || '') : ''; }
  // Could this enemy shoot at (x, y)? One reported only as "somewhere on that side" is tried from every bunker of that lane.
  function sees(F, e, x, y) {
    var n = nameOf(F, e), lane = laneOf(n), i, s;
    if (!(e.approx && lane)) return !!F.laneOpen(e.x, e.y, x, y);
    for (i = 0; i < F.SPOTS.length; i++) {
      s = F.SPOTS[i];
      if (s && laneOf(s.name) === lane && isTheirs(s.name) === isTheirs(n) && F.laneOpen(s.x, s.y, x, y)) return true;
    }
    return false;
  }
  // The threat picture as the HUD computes it; if the HUD did not pass one, the same thing worked out from what is known.
  function threatOf(c, me, list) {
    var th = c.threat, F = c.F, lanes = [], cover = null, bd = Infinity, guess = Object.create(null), alarm, hit;
    list.forEach(function (e) { if (e.approx && e.spot) guess[e.spot] = 1; });
    if (th && typeof th === 'object') {
      (Array.isArray(th.lanes) ? th.lanes : []).forEach(function (l) {
        var n = l && spotName(l.spot);      // a lane drawn from a guessed position is a maybe, whatever the HUD made of it
        if (n) lanes.push({ spot: n, fresh: !!l.fresh && !guess[n], sec: fin(l.ageSec) ? Math.max(0, Math.round(l.ageSec)) : 0, approx: !!guess[n] });
      });
      alarm = spotName(th.alarm);      // the HUD's alarm is a fresh lane, listed or not
      if (alarm && !guess[alarm]) {
        hit = lanes.filter(function (x) { return x.spot === alarm; })[0];
        if (hit) hit.fresh = true; else lanes.unshift({ spot: alarm, fresh: true, sec: 0, approx: false });
      }
      return { lanes: lanes, cover: spotName(th.cover) || null };
    }
    if (!me || !F || typeof F.laneOpen !== 'function' || !Array.isArray(F.SPOTS)) return { lanes: [], cover: null };
    list.forEach(function (e) {
      var n = nameOf(F, e);
      if (e.age < STALE_MS && n && sees(F, e, me.x, me.y)) lanes.push({ spot: n, fresh: e.age < 3000 && !e.approx, sec: e.sec, approx: e.approx });
    });
    lanes.sort(function (a, b) { return (b.fresh - a.fresh) || (a.sec - b.sec); });
    if (lanes.length && lanes[0].fresh) {
      F.SPOTS.forEach(function (s) {
        var d = Math.hypot(s.x - me.x, s.y - me.y), i;
        if (!s || isTheirs(s.name) || s.y < -10 || d < 4 || d > 38 || d >= bd) return;      // cover is one of OUR bunkers, one run away
        for (i = 0; i < list.length; i++) if (list[i].age < STALE_MS && sees(F, list[i], s.x, s.y)) return;
        cover = s.name; bd = d;
      });
    }
    return { lanes: lanes, cover: cover };
  }
  function answer(question, c) {
    c = c || {};
    var F = c.F, st = c.state && typeof c.state === 'object' ? c.state : null, now = Number(c.now) || 0;
    var tr = c.track && typeof c.track === 'object' && c.track.enemies ? c.track : track(null, st, now);
    var list = known(tr, now), alive = st && st.alive && typeof st.alive === 'object' ? st.alive : {};
    var us = headCount(alive.us), them = headCount(alive.them);
    var me = st && st.me && fin(st.me.x) && fin(st.me.y) ? st.me : null;
    var say = '', show = '', parts, shown, byPlace, missing, th, fresh, l, cov, recent, hedged, oldest, pick, pd, rem, sec, last, p0, text, byMap;
    function out(s, w) { return { say: s, show: fit(w) }; }
    function sp(n) { return spoken(F, n); }

    if (question === 'who') {
      // "They have three.", not "Three left.": heard back, "three left" would be a callout setting their count.
      parts = [them == null ? 'Count unknown.' : them === 0 ? 'None left.' : 'They have ' + num(them) + '.'];
      shown = them === 0 ? [] : list.slice(0, them == null ? MAX_LIST : Math.min(MAX_LIST, them));
      // two or three at one bunker are said once: "Their dorito two, two of them, called four seconds ago." (the freshest age)
      byPlace = [];
      shown.forEach(function (e) {
        var w = whereSay(F, e), hit = byPlace.filter(function (b) { return b.w === w && b.e.pinned === e.pinned; })[0];
        if (hit) hit.n++; else byPlace.push({ w: w, e: e, n: 1 });
      });
      byPlace.forEach(function (b) { parts.push(cap(b.w) + ', ' + (b.n > 1 ? num(b.n) + ' of them, ' : '') + (b.e.pinned ? 'pinned, ' : '') + whenSay(b.e) + '.'); });
      missing = them == null ? 0 : them - shown.length;
      if (them == null && !shown.length) parts.push('No eyes on anyone.');
      else if (missing > 0 && !shown.length) parts.push(them === 1 ? 'No eyes on him.' : 'No eyes on any of them.');
      else if (missing > 0 && list.length <= shown.length) parts.push('No eyes on the other ' + (missing === 1 ? 'one' : num(missing)) + '.');
      // the lens: the count and the freshest position (its age is said, not shown); "+N" for the others said
      show = them == null ? 'COUNT?' : them === 0 ? 'NONE LEFT' : them + ' LEFT';
      if (shown.length) {
        p0 = show + ' \u00b7 ' + whereShow(F, shown[0]);
        if (p0.length <= MAX_SHOW) { show = p0; if (shown.length > 1 && (show + ' +' + (shown.length - 1)).length <= MAX_SHOW) show += ' +' + (shown.length - 1); }
        else show += ' \u00b7 +' + shown.length;                      // a name too long for the lens: only how many are said
      } else if (them !== 0) show += ' \u00b7 UNSEEN';
      return out(parts.join(' '), show);
    }
    if (question === 'count') {
      if (us != null && them != null) return out("You're " + num(us) + ' on ' + num(them) + (us > them ? ', up ' + num(us - them) : us < them ? ', down ' + num(them - us) : ', even') + '.', 'COUNT \u00b7 ' + us + ' V ' + them);
      if (them != null) return out((them === 0 ? 'None left.' : 'They have ' + num(them) + '.') + ' Our count is unknown.', 'THEM \u00b7 ' + them + ' LEFT');
      if (us != null) return out((us === 1 ? "You're the last one." : 'We have ' + num(us) + '.') + ' Their count is unknown.', 'US \u00b7 ' + us + ' LEFT');
      return out('No count yet.', 'NO COUNT');
    }
    if (question === 'time') {
      if (!st || !st.point || !(st.point.startedAt > 0) || !(st.point.lengthSec > 0)) return out('No clock running.', 'NO CLOCK');
      rem = Math.min(st.point.lengthSec * 1000, st.point.lengthSec * 1000 - (now - st.point.startedAt));
      if (rem <= 0) return out("Time's up.", 'TIME UP');
      sec = Math.ceil(rem / 1000);
      say = sec < 60 ? cap(num(sec)) + (sec === 1 ? ' second left.' : ' seconds left.')
        : (sec < 120 ? 'One minute' : cap(num(Math.floor(sec / 60))) + ' minutes') + (sec % 60 ? ' ' + num(sec % 60) : '') + ' left.';
      return out(say, Math.floor(sec / 60) + ':' + ('0' + sec % 60).slice(-2) + ' LEFT');
    }
    if (question === 'repeat') {
      last = c.last; text = typeof last === 'string' ? last : last && typeof last.text === 'string' ? last.text : '';
      return text ? out(text, last && typeof last.show === 'string' ? last.show : '') : out('Nothing to repeat.', 'NOTHING TO REPEAT');
    }
    if (question !== 'open' && question !== 'go') return out('', '');
    if (!me) return out("I don't know where you are. Say: I'm in, then your bunker.", 'WHERE ARE YOU?');

    // A lane and a cover are worked out from the map. When the map has not been measured on site (ctx2.mapped === false)
    // they are said as what the map says ("Map says no lane on you.", "Map says try dorito two."), with "?" on the lens.
    byMap = c.mapped === false;
    function mapSays(s) { return byMap ? 'Map says ' + s.charAt(0).toLowerCase() + s.slice(1) : s; }
    function q(tag) { return byMap ? tag + '?' : tag; }
    th = threatOf(c, me, list);
    fresh = th.lanes.filter(function (x) { return x.fresh; });
    l = fresh[0] || th.lanes[0] || null;
    cov = th.cover;
    recent = list.filter(function (e) { return e.age <= STALE_MS; });
    if (question === 'open') {
      if (fresh.length) {
        say = mapSays('Yes. ') + cap(enemyAt(F, l.spot)) + ' has a lane on you' + (l.sec >= 3 ? ', ' + num(l.sec) + ' seconds old' : '') + '.' +
          (fresh.length > 1 ? ' ' + cap(num(fresh.length)) + ' lanes on you.' : '') + (cov ? ' Your cover, ' + sp(cov) + '.' : ' No clean cover close.');
        return out(say, q('OPEN') + ' \u00b7 ' + (isTheirs(l.spot) ? '' : 'OUR ') + l.spot);
      }
      if (l) {
        return out(mapSays('Maybe. ') + (l.approx && laneOf(l.spot) ? 'Someone on ' + sideWords(l.spot) : cap(enemyAt(F, l.spot))) + ' could see you. That is ' + num(l.sec) + (l.sec === 1 ? ' second old.' : ' seconds old.'),
          q('MAYBE') + ' \u00b7 ' + (l.approx && laneOf(l.spot) ? sideWords(l.spot) : (isTheirs(l.spot) ? '' : 'OUR ') + l.spot + ' ' + l.sec + 'S'));
      }
      if (!recent.length) {
        return out("Can't tell. No eyes on anyone." + (list.length ? ' Last known, ' + whereSay(F, list[0]) + ', ' + whenSay(list[0]) + '.' : ''), 'UNKNOWN \u00b7 NO EYES');
      }
      hedged = recent.some(function (e) { return e.heard || e.age >= 3000; });
      oldest = Math.max.apply(null, recent.map(function (e) { return e.sec; }));
      say = (byMap ? 'Map says no lane on you.' + (hedged && oldest >= 3 ? ' Oldest read, ' + num(oldest) + ' seconds.' : '')
        : hedged ? 'From what we know, no lane on you.' + (oldest >= 3 ? ' Oldest read, ' + num(oldest) + ' seconds.' : '') : 'No lane on you from the ' + num(recent.length) + ' I can see.') +
        (them == null ? ' Their count is unknown.' : them > recent.length ? ' ' + cap(num(them - recent.length)) + ' unaccounted for.' : '');
      return out(say, byMap ? 'MAP \u00b7 NO LANE' : 'NO KNOWN LANE');
    }
    // 'go': one move
    if (fresh.length) {
      if (cov) return out(mapSays('Get to ' + sp(cov) + '. ') + cap(enemyAt(F, l.spot)) + ' has a lane on you.', q('GO') + ' \u00b7 ' + cov);
      return out(mapSays('Stay tight. ') + cap(enemyAt(F, l.spot)) + ' has a lane on you. No clean cover close.', q('HOLD') + ' \u00b7 NO COVER');
    }
    recent = list.filter(function (e) { return e.age <= 2 * STALE_MS; });
    if (!recent.length) return out('No eyes on anyone. Hold your lane and call what you see.', 'HOLD \u00b7 NO EYES');
    if (!F || typeof F.laneOpen !== 'function' || !Array.isArray(F.SPOTS)) return out('Hold. I cannot read lanes on this field.', 'HOLD');
    hedged = recent.some(function (e) { return e.heard || e.age >= 3000; });
    oldest = Math.max.apply(null, recent.map(function (e) { return e.sec; }));
    function hedge(s) { return hedged ? 'From what we know, ' + (oldest >= 3 ? num(oldest) + ' seconds old, ' : '') + s : cap(s); }
    if (us != null && them != null && us < them) return out(hedge('you are down ' + num(them - us) + '. Hold your bunker and make them come to you.'), 'HOLD \u00b7 DOWN ' + (them - us));
    pick = null; pd = Infinity;
    F.SPOTS.forEach(function (s) {
      var d, i, mates;
      if (!s || isTheirs(s.name) || !fin(s.x) || !fin(s.y)) return;
      d = Math.hypot(s.x - me.x, s.y - me.y);
      if (s.y > me.y - 3 || s.y < -10 || d < 4 || d > 38 || d >= pd) return;      // forward of you, within one run
      mates = (st.players || []).filter(function (q2) { return q2 && q2.team === 'us' && !q2.out && q2.spot === s.name && now - (q2.seenAt || 0) <= KNOWN_MS; });
      if (mates.length) return;                                                     // a teammate is already there
      for (i = 0; i < recent.length; i++) if (!recent[i].pinned && sees(F, recent[i], s.x, s.y)) return;
      pick = s; pd = d;
    });
    missing = them == null ? ' Their count is unknown.' : them > recent.length ? ' ' + cap(num(them - recent.length)) + ' unaccounted for.' : '';
    if (byMap) {
      if (pick) return out('Map says try ' + sp(pick.name) + '.' + (hedged ? ' From what we know' + (oldest >= 3 ? ', ' + num(oldest) + ' seconds old' : '') + '.' : '') + missing, 'GO? \u00b7 ' + pick.name);
      return out('Map says hold: every bunker ahead is covered.' + missing, 'HOLD?');
    }
    if (pick) return out(hedge(sp(pick.name) + ' is clear. Bump up.') + missing, 'GO \u00b7 ' + pick.name);
    return out(hedge('every bunker ahead is covered. Hold.') + missing, 'HOLD');
  }

  // ---------- 13. vocabulary: phrases that prime a speech recogniser for this field ----------
  // At most 100 phrases, lower case, the most useful first: the wake word; this field's bunkers as they are said (the snake
  // lane, the dorito lane, then every other bunker from the 50 back to the bases); then the questions and commands; then
  // the words of a callout. Pure: the same field always gives the same list.
  var VOCAB_TALK = ["who's left", 'where do i go', 'am i open', "what's the count", 'how much time', 'scratch that', 'switch sides',
    'new point', 'say again', 'go quiet', 'tactical', 'full voice', 'full field', 'ring view',
    'pinned', 'pinned down', 'shooting at me', 'paint from', 'one down', "i'm hit", "i'm out", "i'm in", 'teammate down', 'man down',
    'bunkered', 'moved to', 'bumped to', 'snake side', 'dorito side', 'their', 'our'];
  // A number as a word where expand() reads that word back (up to nineteen, and the tens to fifty), else as digits.
  function sayNum(n) { return n < 20 || n === 20 || n === 30 || n === 40 || n === 50 ? num(n) : String(n); }
  function spokenBase(b) {
    var m = /^([SD])(\d+)$/.exec(b);
    if (m) return (m[1] === 'S' ? 'snake ' : 'dorito ') + sayNum(Number(m[2]));
    if (b === 'SC') return 'snake corner';
    if (b === 'DC') return 'dorito corner';
    if (/^[B-DF-HJ-NP-TV-XZ]{2,3}$/.test(b)) return b.toLowerCase().split('').join(' ');
    return b.split(' ').map(function (p, i, all) {
      if (/^\d+$/.test(p)) return sayNum(Number(p));
      if (i === all.length - 1 && i > 0 && p === 'D') return 'dorito';
      if (i === all.length - 1 && i > 0 && p === 'S') return 'snake';
      return p.toLowerCase();
    }).join(' ');
  }
  function vocabulary(F) {
    var V = vocab(F), out = [], seen = Object.create(null), lane = [], rest = [];
    function put(p) { p = String(p).toLowerCase().replace(/\s+/g, ' ').trim(); if (p && !seen[p] && out.length < 100) { seen[p] = 1; out.push(p); } }
    function y(b) { var e = V.bases[b]; return Math.abs(e.us ? e.us.y : e.them.y); }
    put('jarvis');
    V.lanes.S.names.concat(V.lanes.D.names).forEach(function (b) { lane.push(b); });
    V.order.forEach(function (b) { if (b !== 'BASE' && lane.indexOf(b) < 0) rest.push(b); });
    rest.sort(function (a, b) { return (y(a) - y(b)) || (a < b ? -1 : a > b ? 1 : 0); });
    lane.concat(rest).forEach(function (b) { put(spokenBase(b)); });
    VOCAB_TALK.forEach(put);
    return out;
  }

  // v0.7.6: "they called my spot", "they see me", "I'm spotted": someone of theirs can see him. Not a mark (it says no
  // bunker); the glasses use it to move a flow guess to a bunker that can see him. Exact words only, as a callout: no
  // question, no lens text, no "not", nothing after the object ("they called me out" is not this). -> true | false
  var CUE_RE = new RegExp('^(?:(?:yo|hey|uh|um|ok|dude|bro|man|guys) )*' +
    '(?:(?:they|he|she|someone|somebody|1|that guy)(?: just| totally| already| can| could| definitely)? ' +
    '(?:called|call|calling|see|sees|saw|seen|spotted|spot|spotting|have eyes on|has eyes on|got eyes on|has got eyes on|have got eyes on) ' +
    '(?:me|my (?:spot|bunker|position|move|tower|[a-z]+(?: [0-9]+)?))' +
    '|(?:they|he|she) (?:know|knows) where i am|i am (?:spotted|seen|called|made)|i got (?:spotted|seen|called))' +
    '(?: (?:bro|dude|man|guys))*$');
  function seenCue(text) {
    var nz = normalise(text), words;
    if (nz.lens || nz.asked) return false;
    words = expand(nz.raw).filter(function (t) { return t !== ','; });
    if (!words.length || words.length > 9) return false;
    return CUE_RE.test(words.join(' '));
  }

  var C = { parse: parse, apply: apply, seenCue: seenCue, track: track, answer: answer, undo: undo, settle: settle, vocabulary: vocabulary,
    WAKE_WORDS: Object.keys(WAKE).concat(Object.keys(WAKE2)), WAKE_HOLD_MS: WAKE_HOLD_MS,
    _aliases: function (F) { var V = vocab(F), o = {}; Object.keys(V.al).forEach(function (k) { o[k] = V.al[k].t; }); return o; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
  if (typeof window !== 'undefined') window.CALLOUTS = C;
})();
