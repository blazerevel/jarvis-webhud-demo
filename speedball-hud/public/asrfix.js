/* ASR fix-up (v0.7): a general speech recogniser writes what it heard as everyday English ("They're snake, too.",
   "Two at my one.", "Temple 50 Dorito"). The callout parser wants the field's own words. This turns the first into the
   second, word by word, and never invents a word that was not heard: only sound-alikes of this field's vocabulary are
   swapped in. Pure; loads in a browser as window.ASRFIX and in Node via require().

   fix(text, vocab) -> text. vocab: CALLOUTS.vocabulary(F) (phrases) or any list of words; ASRFIX.words(vocab) is
   built once per field and may be passed instead. */
(function (root) {
  'use strict';
  var NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var TENS = { 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty' };
  // Everyday words the parser reads as they are. Never swapped for a field word.
  var KEEP = ('i im i\'m in at on is are was the a an and of to by from our their my me us we he she they it its that thats ' +
    'one two three four five six seven eight nine ten fifty out down up hit dead got him who whos left where do go am open ' +
    'what whats count how much time say again new point scratch switch sides side quiet full field ring view tactical voice ' +
    'pinned shooting paint moved bumped bunkered teammate man undo back take repeat stop talking please you can any anyone ' +
    'couple eyes left right behind both two just yes no none all everyone everybody nobody guys guy will them there').split(' ');
  // v0.7.5: where a misheard word may stand for a bunker word or a number (see CTX / PREV)
  var NUMNEXT = /^(\$|one|two|three|four|five|six|seven|eight|nine|fifty|fifteen|won|wan|to|too|for|fore|free|tree|fire|fife|sex|sics|sicks|ate|heaven|fitty|fiddy|side|is|out|down|\d{1,2})$/;
  // "sneak to dorito two" is a plan, not snake two: after "sneak" only a number that is no everyday word
  var SNEAKNEXT = /^(\$|one|two|three|four|five|six|seven|eight|nine|fifty|fifteen|too|free|tree|fire|fife|sex|sics|sicks|heaven|fitty|fiddy|side|\d{1,2})$/;
  var AFTERNUM = dict({ 'free': 1, 'fire': 1, 'sex': 1, 'sics': 1, 'sicks': 1, 'heaven': 1, 'fife': 1, 'fifteen': 1 });
  var AFTERB = /^(snake|dorito|temple|maya|can|s|d|snakes|sneak|snack|doritos|dorita|burrito|torito|tempo|temples|kan|cam)$/;
  var PLACEPREV = /^(\$|in|at|on|behind|from|their|our|the|to|by|of|eyes|guy|is|lost|hes|he|moved|moving|one|two|three|four|five|six|seven|eight|fifty|snake|dorito|temple|can|center|home|maya)$/;
  // Sound-alikes a recogniser writes for words a player says (both directions are safe: the parser reads the right one).
  // v0.7.4: tables without a prototype, so a heard "constructor" / "__proto__" / "toString" is a plain word, not a crash
  function dict(o) { var d = Object.create(null), k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) d[k] = o[k]; return d; }
  var SAME = dict({
    'too': 'two', 'to': 'two', 'won': 'one', 'wan': 'one', 'for': 'four', 'fore': 'four', 'ate': 'eight', 'tree': 'three',
    'theyre': 'their', 'there': 'their', 'theres': 'their', 'thier': 'their', 'thats': 'thats',
    'fitty': 'fifty', 'fiddy': 'fifty', 'fifties': 'fifty', 'pithi': 'fifty', 'fifthy': 'fifty',
    'dee': 'd', 'ess': 's', 'es': 's', 'snakes': 'snake', 'nake': 'snake', 'nakes': 'snake', 'doritos': 'dorito',
    'dorita': 'dorito', 'derito': 'dorito', 'rito': 'dorito', 'mya': 'maya', 'maia': 'maya', 'mia': 'maya', 'mayan': 'maya',
    'mayah': 'maya', 'myah': 'maya',
    'jarva': 'jarvis', 'jorvis': 'jarvis', 'jarvas': 'jarvis', 'jervis': 'jarvis', 'jarvus': 'jarvis',
    'charvis': 'jarvis', 'jarvy': 'jarvis', 'free': 'three', 'fire': 'five', 'sics': 'six', 'sex': 'six', 'indy': 'in d',
    'an': 'in', 'and': 'in', 'hour': 'our', 'are': 'our', 'or': 'our',
    // v0.7.5: more sound-alikes for bunker words and numbers, each only where it fits (CTX / PREV below)
    'heaven': 'seven', 'fife': 'five', 'sicks': 'six', 'senator': 'center', 'centre': 'center', 'tempo': 'temple', 'temples': 'temple',
    'kan': 'can', 'cam': 'can', 'hum': 'home', 'break': 'brick', 'burrito': 'dorito', 'torito': 'dorito', 'snack': 'snake', 'sneak': 'snake',
    'fifteen': 'fifty'
  });
  // v0.7.4: "my" is the player's own side ("my two" is OUR two, never MAYA 2): only maya / mya / mia / mayan ... are MAYA.
  // "travis" is no longer turned into "jarvis" here: only the exact parser takes it. "hour" / "are" / "or" before a
  // bunker word are OUR ("hour snake two", "are dorito five"); they never become THEIR.
  var CTX = dict({ 'to': /^(is|are|and|down|out|pinned|\.|$)$/,
    'too': /.*/, 'for': /^(is|are|and|down|out|pinned|$)$/, 'there': /^(snake|dorito|base|home|temple|can|maya|brick|tree|cake|d|s|\w+\d+)$/,
    'theres': /^(snake|dorito|base|home|temple|can|maya|brick|tree|cake)$/, 'theyre': /.*/,
    // v0.7.1: misheard numbers only where a number fits (after a bunker word, or before "of us", "left", "in" ...)
    'free': /^(of|left|in|on|at|down|out|is|guys|\$)$/, 'fire': /^(of|left|in|on|at|down|out|is|\$)$/, 'sics': /^(\$|is|out|down)$/,
    'sex': /^(\$|is|out|down)$/, 'indy': /.*/, 'an': /^([sd]\d+|snake|dorito|temple|can|maya|the|their|our|[sd]|\w+\d+)$/,
    'and': /^([sd]\d+|snake|dorito|temple|can|maya|their|our)$/,
    'hour': /^(snake|snakes|sneak|snack|dorito|doritos|burrito|torito|dorita|base|home|hum|temple|tempo|temples|can|kan|cam|maya|mya|mia|brick|big|tree|cake|center|centre|senator|middle|side|[sd]|[sd]\d+|\w+\d+)$/,
    'are': /^(snake|snakes|sneak|snack|dorito|doritos|burrito|torito|dorita|base|home|hum|temple|tempo|temples|can|kan|cam|maya|mya|mia|brick|big|tree|cake|center|centre|senator|middle|side|[sd]\d+)$/,
    'or': /^(snake|snakes|sneak|snack|dorito|doritos|burrito|torito|dorita|base|home|hum|temple|tempo|temples|can|kan|cam|maya|mya|mia|brick|big|tree|cake|center|centre|senator|middle|side|[sd]\d+)$/,
    // v0.7.5: an everyday word is a bunker word only beside a number or as the end of a callout ("snack free", "cam fifty", "at hum")
    'snack': NUMNEXT, 'sneak': SNEAKNEXT, 'cam': NUMNEXT, 'kan': /.*/, 'tempo': /.*/, 'temples': NUMNEXT, 'break': /^(\$|is|out|down)$/,
    'hum': /^(\$|is|out|down)$/, 'burrito': /.*/, 'torito': /.*/, 'heaven': /.*/, 'fife': /.*/, 'sicks': /.*/, 'senator': /.*/,
    'fifteen': /.*/ });
  // the word before: a number word only after a bunker name ("temple free", "snake fire"); "in" only after "im" / a count
  var PREV = dict({ 'free': /^(snake|dorito|temple|maya|can|their|s|d|\$)$/, 'fire': /^(snake|dorito|temple|maya|can|s|d)$/,
    'sics': /^(snake|dorito|temple|maya|s|d)$/, 'sex': /^(snake|dorito|temple|maya|s|d)$/, 'an': /^(im|one|two|three|four|mate|guy|him|us)$/,
    'and': /^(im|one|two|three|four|us)$/,
    'are': /^(\$|in|at|on|behind|of|one|two|three|from|by|lost)$/, 'or': /^(\$|in|at|on|behind|of|one|two|three|from|by|lost)$/,
    // v0.7.5: a misheard number only right after a bunker word; a misheard bunker word only after a place word, or before a number
    'heaven': AFTERB, 'fife': AFTERB, 'sicks': AFTERB, 'fifteen': /^(snake|dorito|temple|maya|can|s|d)$/, 'break': /^big$/,
    'hum': /^(in|at|on|behind|from|their|our|eyes|to|by)$/, 'senator': PLACEPREV,
    'tempo': PLACEPREV, 'temples': PLACEPREV, 'kan': PLACEPREV, 'cam': PLACEPREV, 'snack': PLACEPREV, 'sneak': PLACEPREV });

  function clean(w) { return String(w).toLowerCase().replace(/[^a-z0-9']/g, '').replace(/'/g, ''); }
  // A rough sound key: vowels dropped after the first letter, doubled letters and sound-alike consonants merged.
  function key(w) {
    w = clean(w).replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
      .replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/dg/g, 'j').replace(/th/g, '0').replace(/sh/g, 'x').replace(/wh/g, 'w');
    if (!w) return '';
    var head = w[0], rest = w.slice(1).replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');
    return (/[aeiouy]/.test(head) ? 'a' : head) + rest;
  }
  function lev(a, b) {
    var m = a.length, n = b.length, d = [], i, j;
    if (!m) return n; if (!n) return m;
    for (j = 0; j <= n; j++) d[j] = j;
    for (i = 1; i <= m; i++) { var p = d[0]; d[0] = i; for (j = 1; j <= n; j++) { var t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } }
    return d[n];
  }
  function words(vocab) {
    if (vocab && vocab.isWords) return vocab;
    var set = Object.create(null), list = [];
    (vocab || []).forEach(function (p) { String(p).toLowerCase().split(/\s+/).forEach(function (w) { w = clean(w); if (w && !set[w]) { set[w] = 1; list.push(w); } }); });
    ['snake', 'dorito', 'jarvis', 'fifty', 'base', 'home', 'corner'].forEach(function (w) { if (!set[w]) { set[w] = 1; list.push(w); } });
    return { isWords: true, set: set, list: list.filter(function (w) { return w.length >= 3 && KEEP.indexOf(w) < 0; }), keys: null };
  }
  // The field word this token most likely is, or null. Long enough words only; a near miss on spelling AND sound.
  function nearest(tok, W) {
    var best = null, bs = 1e9, k = key(tok), i, w, s, lim;
    if (tok.length < 4) return null;
    for (i = 0; i < W.list.length; i++) {
      w = W.list[i];
      lim = w.length >= 6 ? 2 : 1;
      s = lev(tok, w); if (s > lim + 1) continue;
      var ks = lev(k, key(w));
      if (s <= lim && ks <= 1 && s + ks < bs) { bs = s + ks; best = w; }
    }
    return best;
  }
  // v0.7.5: filler ("uh", "dude", "like", "okay") and gunfire heard as words ("pop", "bang") said in the middle of a callout
  // carry nothing: "one on, pop, snake three" is "one on snake three". A stray "a" before a place or a person word goes too
  // ("guy a behind dorito five", "a he moved to ..."); "a guy", "a couple" stay.
  var STUTTER = dict({ 'he': 1, 'hes': 1, 'she': 1, 'shes': 1, 'i': 1, 'im': 1, 'theres': 1, 'theyre': 1, 'guy': 1 });
  var NOISE_A = /^(in|at|on|behind|he|hes|she|they|one|two|three|our|their|there|theyre|i|im|is|from|eyes)$/;
  var NUMISH = /^(one|two|three|four|five|six|seven|eight|fifty|fifteen|won|wan|to|too|for|fore|free|tree|fire|fife|sex|sics|sicks|ate|heaven|fitty|fiddy|\d{1,2})$/;
  function dropNoise(t) {
    var a = [], out = [], i, w, nx, pv;
    for (i = 0; i < t.length; i++) {
      w = clean(t[i]);
      if (FILLER[w] || GUNFIRE[w]) continue;
      if (STUTTER[w] && a.length && clean(a[a.length - 1]) === w) continue;                 // "he's, he's in snake three"
      a.push(t[i]);
    }
    for (i = 0; i < a.length; i++) {
      w = clean(a[i]); nx = clean(a[i + 1] || ''); pv = out.length ? clean(out[out.length - 1]) : '';
      if (w === 'a' && pv !== 'my' && (NOISE_A.test(nx) ||                                   // "a he moved", "guy a behind"
        (BUNKERISH.test(nx) && NUMISH.test(clean(a[i + 2] || ''))) ||                       // "at the a dorita three"
        (BUNKERISH.test(pv) && NUMISH.test(nx)))) continue;                                 // "cam a fitty"
      out.push(a[i]);
    }
    return out;
  }
  function numWords(n) { n = Number(n); if (n < 20) return NUM[n]; if (TENS[n]) return TENS[n]; return null; }

  function fix(text, vocab) {
    var W = words(vocab), out = [], toks, i, t, nx, f, m, w, sp;
    text = String(text == null ? '' : text).replace(/[,.!?;:]+/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    toks = dropNoise(text.split(' '));
    for (i = 0; i < toks.length; i++) {
      t = clean(toks[i]); nx = i + 1 < toks.length ? clean(toks[i + 1]) : '';
      if (!t) continue;
      // "s5" "d50" "g2" (a misheard d) -> s 5 / d 50, the parser reads "s5" itself; digits as words
      m = /^([a-z])(\d{1,2})$/.exec(t);
      if (m) { w = m[1] === 'g' || m[1] === 't' || m[1] === 'b' ? 'd' : m[1] === 'f' ? 's' : m[1]; out.push(w + m[2]); continue; }
      if (/^\d+$/.test(t)) { if (t === '150') { out.push('one', 'fifty'); continue; }
        if (t === '1050' && W.set.can) { out.push('can', 'fifty'); continue; }          // "can fifty" written as a number
        out.push(numWords(t) || t); continue; }
      // v0.7.1: "50d" "50s" "50snake" -> fifty d / fifty s / fifty snake; "mya1" "ns2" -> maya one / in s2
      m = /^(\d{1,2})([a-z]+)$/.exec(t);
      if (m && numWords(m[1]) && (m[2] === 'd' || m[2] === 's' || W.set[m[2]] || SAME[m[2]] || m[2] === 'dee')) {
        out.push(numWords(m[1]), m[2] === 'dee' ? 'd' : W.set[m[2]] ? m[2] : SAME[m[2]] || m[2]); continue; }
      m = /^([a-z]{2,})(\d{1,2})$/.exec(t);
      if (m && numWords(m[2])) {
        if (m[1] === 'n' || m[1] === 'in') { out.push('in', 's' + m[2]); continue; }
        w = W.set[m[1]] ? m[1] : SAME[m[1]] && !CTX[m[1]] ? SAME[m[1]] : nearest(m[1], W);
        if (w) { out.push(w, numWords(m[2])); continue; }
      }
      m = /^n([sd])(\d{1,2})$/.exec(t);
      if (m) { out.push('in', m[1] + m[2]); continue; }
      if (t === 'my' && nx === 'a' && W.set.maya) { out.push('maya'); i++; continue; }     // "my a two": maya, split
      if (W.set[t] || KEEP.indexOf(t) >= 0 && !SAME[t]) { out.push(t); continue; }
      var pv = out.length ? out[out.length - 1] : '$';
      // v0.7.5: right after a bunker word a misheard number is the number, whatever follows ("dorito free the ...")
      if (SAME[t] && AFTERNUM[t] && AFTERB.test(pv) && out.length) { out.push(SAME[t]); continue; }
      if (SAME[t] && (!CTX[t] || CTX[t].test(nx || '$')) && (!PREV[t] || PREV[t].test(pv))) { out.push.apply(out, SAME[t].split(' ')); continue; }
      if (KEEP.indexOf(t) >= 0) { out.push(t); continue; }
      f = nearest(t, W);
      if (f) { out.push(f); continue; }
      // two words run together: "mayawan", "wholefield"
      for (sp = 3; sp <= t.length - 3; sp++) {
        var a = t.slice(0, sp), b = t.slice(sp), fa = W.set[a] ? a : SAME[a] || nearest(a, W), fb = W.set[b] || KEEP.indexOf(b) >= 0 ? b : SAME[b] || nearest(b, W);
        if (fa && fb) { out.push(fa, fb); f = 1; break; }
      }
      if (!f) out.push(t);
    }
    return out.join(' ');
  }

  // ---------- what the raw words say for sure (v0.7.4) ----------
  // The fuzzy steps (fix, match) may only fill in what a recogniser blurred. They may never add a meaning the player did
  // not say: a side, a number, an elimination, a command, or a "yes" where he said "no". These read the raw words.
  var NEG = dict({ 'no': 1, 'not': 1, 'nobody': 1, 'noone': 1, 'none': 1, 'nothing': 1, 'clear': 1, 'cleared': 1, 'empty': 1, 'nah': 1,
    'never': 1, 'nope': 1, 'isnt': 1, 'aint': 1, 'arent': 1, 'wasnt': 1, 'dont': 1, 'doesnt': 1, 'didnt': 1, 'cant': 1, 'cannot': 1,
    'wont': 1, 'anymore': 1, 'nevermind': 1, 'left': 0 });
  var OUTW = dict({ 'out': 1, 'hit': 1, 'down': 1, 'dead': 1, 'shot': 1, 'gone': 1, 'eliminated': 1, 'tagged': 1, 'bunkered': 1 });
  var US_W = dict({ 'our': 1, 'ours': 1, 'hour': 1, 'my': 1 }), THEM_W = dict({ 'their': 1, 'theirs': 1, 'there': 1, 'theyre': 1, 'thier': 1, 'theres': 1 });
  var KILLW = dict({ 'got': 1, 'killed': 1, 'dropped': 1, 'popped': 1, 'smoked': 1, 'nailed': 1, 'bagged': 1, 'took': 1 });
  var HIMW = dict({ 'him': 1, 'her': 1, 'em': 1, 'them': 1, 'one': 1, '1': 1, 'another': 1, 'that': 1 });
  var I_W = dict({ 'i': 1, 'im': 1, 'iam': 1, 'am': 1, 'ima': 1, 'imma': 1, 'me': 1 });
  // number words and what a recogniser writes for them. "fifteen" is fifty too (no field has a 15).
  var NUMS = dict({ 'zero': [0], 'one': [1], 'two': [2], 'three': [3], 'four': [4], 'five': [5], 'six': [6], 'seven': [7], 'eight': [8], 'nine': [9],
    'ten': [10], 'fifty': [50], 'fifteen': [15, 50], 'fitty': [50], 'fiddy': [50], 'fifties': [50], 'fifthy': [50], 'pithi': [50] });
  var NUM_LIKE = dict({ 'won': [1], 'wan': [1], 'to': [2], 'too': [2], 'tu': [2], 'for': [4], 'fore': [4], 'free': [3], 'tree': [3],
    'fire': [5], 'fife': [5], 'sex': [6], 'sics': [6], 'sicks': [6], 'ate': [8], 'heaven': [7] });
  var FILLER = dict({ 'uh': 1, 'um': 1, 'uhh': 1, 'umm': 1, 'er': 1, 'erm': 1, 'dude': 1, 'bro': 1, 'yo': 1, 'like': 1, 'okay': 1, 'ok': 1, 'so': 1 });
  var GUNFIRE = dict({ 'pop': 1, 'pow': 1, 'bang': 1, 'pew': 1, 'blam': 1 });
  function toks(text) {
    return String(text == null ? '' : text).toLowerCase().replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/[,.!?;:]+/g, ' ').replace(/-/g, ' ')
      .split(/\s+/).map(clean).filter(Boolean);
  }
  function isLens(text) { return String(text == null ? '' : text).indexOf('\u00b7') >= 0; }     // the lens' own words: never a callout
  // Any word of denial or doubt: the fuzzy steps leave the sentence alone ("no one on snake two", "clear dorito one").
  function negated(text) {
    var raw = String(text == null ? '' : text).toLowerCase(), t = toks(text), i;
    if (/n't\b|\bno one\b|\bgone from\b|\bnever mind\b|\bnot\b/.test(raw)) return true;
    for (i = 0; i < t.length; i++) if (NEG[t[i]]) return true;
    return false;
  }
  var BUNKERISH = /^(snake|snakes|sneak|snack|dorito|doritos|dorita|burrito|torito|base|home|hum|temple|tempo|can|cam|kan|maya|mya|mia|brick|big|tree|cake|center|centre|middle|side|[sd])$/;
  function fieldish(w, W) { return !!w && (BUNKERISH.test(w) || /^[sd]\d{1,2}$/.test(w) || /^[a-z]+\d{1,2}$/.test(w) ||
    (KEEP.indexOf(w) < 0 && W && (W.set[w] || (SAME[w] && W.set[SAME[w]]) || (w.length >= 4 && nearest(w, W))))); }
  // -> the numbers in the words, each { v: [values], sure: bool }. A sound-alike ("to", "for", "free") is only sure right after a
  // bunker word ("snake free", "dorito ate"); elsewhere it may be a plain word.
  function numbers(t, W) {
    var out = [], i, w, m, d;
    for (i = 0; i < t.length; i++) {
      w = t[i];
      if (/^\d+$/.test(w)) {
        d = Number(w);
        if (w.length <= 2) out.push({ v: [d], sure: true });
        else if (/50$/.test(w)) { out.push({ v: [Number(w.slice(0, -2))], sure: false }); out.push({ v: [50], sure: true }); }
        else out.push({ v: [d], sure: true });
        continue;
      }
      if ((m = /^[a-z]+(\d{1,2})$/.exec(w))) { out.push({ v: [Number(m[1])], sure: true }); continue; }
      if ((m = /^(\d{1,2})[a-z]+$/.exec(w))) { out.push({ v: [Number(m[1])], sure: true }); continue; }
      if (NUMS[w]) { out.push({ v: NUMS[w], sure: true }); continue; }
      // v0.7.5: "to" / "for" are in every field's phrases ("moved to"), yet still may be a number: counted (unsure) all the same,
      // so the raw words and the fixed words count them alike. A bunker word that sounds like a number ("tree") is not one.
      if (NUM_LIKE[w] && !(W && W.set[w] && !/^(to|too|for|fore|won|wan|ate)$/.test(w))) out.push({ v: NUM_LIKE[w], sure: i > 0 && fieldish(t[i - 1], W) && !I_W[t[i - 1]] });
    }
    return out;
  }
  // The candidate's numbers, in order, each taken from one of the raw numbers, in order; every sure raw number used.
  function sameNumbers(raw, cand) {
    function go(i, j) {
      if (j === cand.length) { for (; i < raw.length; i++) if (raw[i].sure) return false; return true; }
      if (i === raw.length) return false;
      if (raw[i].v.indexOf(cand[j]) >= 0 && go(i + 1, j + 1)) return true;
      return !raw[i].sure && go(i + 1, j);
    }
    return go(0, 0);
  }
  function plainNumbers(t) { return numbers(t, null).map(function (n) { return n.v[n.v.length > 1 && n.v.indexOf(50) >= 0 ? n.v.indexOf(50) : 0]; }); }
  // -> what the raw words say: side words, "I", an elimination word, the wake word, the numbers.
  function evidence(text, W) {
    var t = toks(text).filter(function (w) { return !FILLER[w] && !GUNFIRE[w]; }), e = { t: t, us: false, them: false, i: false, out: false, pin: false, shoot: false, eyes: false, mate: false, man: false,
      wake: false, neg: negated(text), lens: isLens(text), nums: null }, k, w, nx, pv;
    for (k = 0; k < t.length; k++) {
      w = t[k]; nx = t[k + 1] || ''; pv = k ? t[k - 1] : '$';
      if (w === 'my' && nx === 'a' && W && W.set.maya) { k++; continue; }     // "my a" is maya, split
      if (US_W[w]) e.us = true;
      if ((w === 'are' || w === 'or') && fieldish(nx, W) && /^(\$|in|at|on|behind|of|one|two|three|from|by|lost)$/.test(pv)) e.us = true;
      // v0.7.5: a stray "the" / "a" (a gunshot, a stumble) between does not hide a side word: "or the snake one is out" is OUR
      // snake one ("the" sounds like "their", so the closed-set match would otherwise flip it). This only ever adds caution.
      if ((w === 'are' || w === 'or') && /^(the|a)$/.test(nx) && fieldish(t[k + 2] || '', W) &&
        /^(\$|in|at|on|behind|of|one|two|three|from|by|lost|the|a)$/.test(pv)) e.us = true;
      if ((w === 'are' || w === 'or') && /^(the|a)$/.test(pv) && fieldish(nx, W) && (k < 2 || /^(\$|in|at|on|behind|of|one|two|three|from|by|lost)$/.test(t[k - 2]))) e.us = true;
      if (THEM_W[w]) e.them = true;
      if (w === 'the' && nx === 'ir') e.them = true;
      if (I_W[w]) e.i = true;
      if (OUTW[w]) e.out = true;
      // v0.7.5: "got him", "dropped one", "we lost ...": an elimination said in so many words
      if (w === 'lost') e.out = true;
      if (KILLW[w] && HIMW[nx]) e.out = true;
      if (/^(pin|pen)/.test(w)) e.pin = true;
      if (/^(shot|shoot)/.test(w)) e.shoot = true;
      if (/^(eyes|eye|ice|ayes|ize)$/.test(w)) e.eyes = true;
      if (/^(mate|mates|teammate|teammates|buddy|friendly)$/.test(w)) e.mate = true;
      if (/^(man|men|mate|teammate)$/.test(w)) e.man = true;
      if (/^(jarvis|jarvus|jarvas|jervis|javis)$/.test(w) || (w === 'jar' && nx === 'vis')) e.wake = true;
    }
    e.nums = numbers(t, W);
    return e;
  }
  // a word of the bunker's name, heard: the same word, a near spelling or sound, or two or three raw words run together
  function heardWord(w, t) {
    var i, j, p, lim = w.length >= 6 ? 2 : 1, kw = key(w);
    if (w.length < 3) return true;                                         // a side letter ("s", "d"): the numbers decide
    for (i = 0; i < t.length; i++) {
      for (j = i, p = ''; j < t.length && j < i + 3; j++) {
        p += t[j];
        if (p.length < 3 || NUMS[p]) continue;
        if (p === w || (SAME[p] && SAME[p] === w)) return true;
        if (j === i && KEEP.indexOf(p) >= 0) continue;                    // v0.7.5: an everyday word ("him", "by") is not a near bunker word
        if (lev(p, w) <= lim) return true;
        if (lev(key(p), kw) <= 1 && lev(p, w) <= Math.ceil(w.length / 2)) return true;
        if (j > i && Math.abs(p.length - w.length) <= 2 && lev(joinKey(key(p)), joinKey(kw)) <= 1 && lev(p, w) <= Math.ceil(w.length / 2) + 1) return true;
      }
    }
    return false;
  }

  // ---------- closed-set match (v0.7) ----------
  // A short shout is matched against the sentences a player actually says on this field (every bunker, alone and with
  // the usual words around it), by sound. Only a clear winner is taken; anything close to two different meanings is left
  // to fix() and the parser, so a mishearing rather goes unmarked than lands wrong.
  // v0.7.4: every candidate says what it means (side, numbers, elimination, ...), and a candidate is only in the running
  // when the raw words back each of those meanings. No commands ("Jarvis ...") are matched any more: they come from the
  // exact words only.
  var LEAD = [['', ''], ['one in ', 'count'], ['one at ', 'count'], ['one on ', 'count'], ['two in ', 'count'], ['two on ', 'count'], ['three in ', 'count'],
    ['their ', 'them'], ['one in their ', 'them'], ['our ', 'us'], ['one in our ', 'us'], ["i'm in ", 'i'], ['pinned from ', 'pin'], ['shot from ', 'shoot'],
    ['mate in ', 'mate'], ['eyes on ', 'eyes']];
  var TAIL = [['', ''], [' is out', 'out'], [' out', 'out'], [' down', 'out'], [' pinned', 'pin'], [' is dead', 'out']];
  var TALK = ["who's left", 'where do i go', 'am i open', "what's the count", 'how much time', 'scratch that', 'switch sides',
    'new point', 'say again', 'go quiet', 'tactical', 'full voice', 'full field', 'ring view', 'is anyone on me', 'repeat that',
    'head count', 'take that back', 'undo', 'stop talking', 'flip the map', 'change sides', 'what time is it', 'is there a lane on me',
    "who's on me", 'where should i go', 'sitrep', 'count', 'time'];
  var OTHER = [["i'm hit", 'i out'], ["i'm out", 'i out'], ["i'm dead", 'i out'], ['one down', 'out'], ['two down', 'out'],
    ['teammate down', 'man out'], ['man down', 'man out'], ['shooting at me', 'shoot']];
  // side words written one way for the sound key: "hour" / "are" / "my" are OUR, "there" / "they're" THEIR
  function sideWord(w, nx, pv) {
    if (US_W[w]) return 'our';
    if ((w === 'are' || w === 'or') && nx && KEEP.indexOf(nx) < 0 && !/^\d/.test(nx) && /^(\$|in|at|on|behind|of|one|two|three|from|by|lost)$/.test(pv)) return 'our';
    if (THEM_W[w]) return 'their';
    return w;
  }
  function sentKey(t) {
    var a = String(t).toLowerCase().replace(/[,.!?;:'-]/g, ' ').replace(/\bmy a\b/g, 'maya').split(/\s+/).filter(function (w) { return w && !FILLER[w]; }), out = [], i, w;
    for (i = 0; i < a.length; i++) {
      w = sideWord(a[i], a[i + 1] || '', i ? a[i - 1] : '$');
      if (w === 'my' || w === 'our' || w === 'their') { out.push(w === 'their' ? '0r' : 'ar'); continue; }
      if (/^\d+$/.test(w)) w = numWords(w) || w;
      out.push(key(w));
    }
    return out.join(' ');
  }
  // The same key with the word breaks taken out and t/d made one sound ("dorito" is said "doreedo";
  // a recogniser often splits it: "to read it"). Used next to the spaced key, never alone.
  function joinKey(k) { return k.replace(/ /g, '').replace(/t/g, 'd'); }
  var JOIN = !(typeof process !== 'undefined' && process.env && process.env.ASRFIX_NOJOIN);
  var CACHE = { vocab: null, list: null };
  function candidates(vocab) {
    if (CACHE.vocab === vocab && CACHE.list) return CACHE.list;
    var list = [], seen = Object.create(null), bunkers = [];
    function put(t, need, b) {
      if (seen[t]) return; seen[t] = 1;
      var k = sentKey(t);
      list.push({ text: t, k: k, j: joinKey(k), need: need, b: b || '', nums: plainNumbers(toks(t)) });
    }
    (vocab || []).forEach(function (p) {
      p = String(p).toLowerCase();
      if (p === 'jarvis' || TALK.indexOf(p) >= 0 || OTHER.some(function (o) { return o[0] === p; })) return;
      if (/^(pinned|pinned down|shooting at me|paint from|one down|i'm hit|i'm out|teammate down|man down|bunkered|moved to|bumped to|snake side|dorito side|their|our|i'm in|who's left|where do i go|am i open|what's the count|how much time|scratch that|switch sides|new point|say again|go quiet|tactical|full voice|full field|ring view)$/.test(p)) return;
      bunkers.push(p);
    });
    bunkers.forEach(function (b) { LEAD.forEach(function (l) { TAIL.forEach(function (t) {
      if (l[0] && t[0] && l[1] !== 'them' && l[1] !== 'us') return;
      put(l[0] + b + t[0], (l[1] + ' ' + t[1]).trim(), b);
    }); }); });
    OTHER.forEach(function (o) { put(o[0], o[1]); });
    CACHE.vocab = vocab; CACHE.list = list;
    return list;
  }
  // Is this candidate's every meaning backed by the raw words?
  function backed(c, e) {
    var need = c.need ? c.need.split(' ') : [], i, n, words;
    for (i = 0; i < need.length; i++) {
      n = need[i];
      if (n === 'us' && !e.us) return false;
      if (n === 'i' && !e.i) return false;
      if (n === 'out' && !e.out) return false;
      if (n === 'pin' && !e.pin) return false;
      if (n === 'shoot' && !e.shoot) return false;
      if (n === 'eyes' && !e.eyes) return false;
      if (n === 'mate' && !e.mate) return false;
      if (n === 'man' && !e.man) return false;
    }
    if (e.us && !e.them && need.indexOf('us') < 0 && need.indexOf('i') < 0) {
      if (c.b || need.indexOf('them') >= 0) return false;                  // "our snake two" is never THEIR snake two
    }
    if (e.them && !e.us && (need.indexOf('us') >= 0 || need.indexOf('i') >= 0 || need.indexOf('mate') >= 0)) return false;
    if (!e.us && !e.them && need.indexOf('us') >= 0) return false;
    if (!sameNumbers(e.nums, c.nums)) return false;                         // "dorito free" is three, never four
    if (c.b) { words = c.b.split(' ').filter(function (w) { return !NUMS[w] && !/^\d/.test(w); });
      for (i = 0; i < words.length; i++) if (!heardWord(words[i], e.t)) return false; }      // "he is out" is not "home is out"
    return true;
  }
  // -> {text, score, margin} for the best candidate, or null when nothing is close enough.
  function match(text, vocab, opt) {
    var W = opt && opt.words ? opt.words : words(vocab), e, k, j, L, i, s, s2, d, best = null, second = null, min = (opt && opt.min) || 0.72;
    e = evidence(text, W);
    if (e.neg || e.lens) return null;
    k = sentKey(text); j = joinKey(k); L = candidates(vocab);
    if (!k) return null;
    for (i = 0; i < L.length; i++) {
      if (!backed(L[i], e)) continue;
      d = lev(k, L[i].k); s = 1 - d / Math.max(k.length, L[i].k.length);
      if (JOIN) { d = lev(j, L[i].j); s2 = 1 - d / Math.max(j.length, L[i].j.length); if (s2 > s) s = s2; }
      if (!best || s > best.score) { second = best; best = { text: L[i].text, score: s }; }
      else if (!second || s > second.score) second = { text: L[i].text, score: s };
    }
    if (!best || best.score < min) return null;
    best.margin = second ? best.score - second.score : 1; best.second = second ? second.text : '';
    return best;
  }

  // ---------- the whole fuzzy step, as the lens runs it (v0.7.4) ----------
  function sideOf(ev) {
    if (!ev) return '';
    if (typeof ev.spot === 'string' && ev.spot) return ev.spot.indexOf('their ') === 0 ? 'them' : 'us';
    if (ev.t === 'me' || ev.t === 'mate' || (ev.t === 'out' && (ev.team === 'us' || ev.me))) return 'us';
    return '';
  }
  // May a reading the fuzzy step made stand, given the raw words? A wrong mark is far worse than a missed one.
  function allowed(text, said, r, W) {
    var e = evidence(text, W), evs, i, ev, sd, why = '';
    if (!r || !r.kind || r.kind === 'none') return false;
    if (e.neg || e.lens) return false;
    if (r.kind === 'command') return false;                                 // commands: exact words with the wake word only
    if (r.kind === 'question') return e.wake && !r.matched;                // a question: only with the wake word as said
    if (r.kind !== 'event') return false;
    evs = Array.isArray(r.events) ? r.events : [];
    for (i = 0; i < evs.length; i++) {
      ev = evs[i]; sd = sideOf(ev);
      if (sd === 'them' && e.us && !e.them) return false;
      if (sd === 'us' && e.them && !e.us) return false;
      if (ev.t === 'out' && !e.out) return false;                           // no out-word said: nobody is out
      if (ev.t === 'out' && ev.me && !e.i) return false;
    }
    if (!sameNumbers(e.nums, plainNumbers(toks(said)))) return false;
    return !why;
  }
  // text: the raw words; parse(u) -> the parser's reading of u. o: { words: words(vocab), voc: vocab, noMatch, min, margin }.
  // -> a reading ({kind, ...} with fixedFrom, via 'fix' or 'match', matched) or null.
  function better(text, parse, o) {
    o = o || {};
    var voc = o.voc, W = o.words || words(voc), alt, r, m, low = String(text == null ? '' : text).toLowerCase();
    if (isLens(text) || negated(text)) return null;
    if (/\?/.test(String(text))) return null;                              // v0.7.5: a question to a teammate stays one (as in the parser)
    alt = fix(text, W);
    if (alt && alt !== low) {
      r = parse(alt);
      if (r && r.kind && r.kind !== 'none' && allowed(text, alt, r, W)) { r.fixedFrom = text; r.via = 'fix'; r.fixedTo = alt; return r; }
    }
    if (o.noMatch) return null;
    // v0.7.5: an order to a teammate ("keep eyes on temple", "watch snake fifty") is not matched to the callout inside it
    if (/^(keep|watch|check|cover|look|take|go|push|lets|let|hold|guard|stay)$/.test(toks(text)[0] || '')) return null;
    m = match(text, voc, { min: o.min || 0.8, words: W });
    if (m && m.margin >= (o.margin || 0.08)) {
      r = parse(m.text);
      if (r && r.kind && r.kind !== 'none') { r.matched = m.text; if (allowed(text, m.text, r, W)) { r.fixedFrom = text; r.via = 'match'; return r; } }
    }
    return null;
  }
  var X = { VERSION: '0.7.5', fix: fix, match: match, words: words, key: key, sentKey: sentKey, candidates: candidates, _nearest: nearest,
    better: better, allowed: allowed, negated: negated, isLens: isLens, evidence: evidence };
  if (typeof module !== 'undefined' && module.exports) module.exports = X;
  if (typeof window !== 'undefined') window.ASRFIX = X;
})(typeof window !== 'undefined' ? window : this);
