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
  // Sound-alikes a recogniser writes for words a player says (both directions are safe: the parser reads the right one).
  var SAME = {
    'too': 'two', 'to': 'two', 'won': 'one', 'wan': 'one', 'for': 'four', 'fore': 'four', 'ate': 'eight', 'tree': 'three',
    'theyre': 'their', 'there': 'their', 'theres': 'their', 'thier': 'their', 'thats': 'thats',
    'fitty': 'fifty', 'fiddy': 'fifty', 'fifties': 'fifty', 'pithi': 'fifty', 'fifthy': 'fifty',
    'dee': 'd', 'ess': 's', 'es': 's', 'snakes': 'snake', 'nake': 'snake', 'nakes': 'snake', 'doritos': 'dorito',
    'dorita': 'dorito', 'derito': 'dorito', 'rito': 'dorito', 'my': 'maya', 'mya': 'maya', 'maia': 'maya', 'mia': 'maya',
    'jarva': 'jarvis', 'jorvis': 'jarvis', 'jarvas': 'jarvis', 'jervis': 'jarvis', 'travis': 'jarvis', 'jarvus': 'jarvis',
    'charvis': 'jarvis', 'jarvy': 'jarvis', 'free': 'three', 'fire': 'five', 'sics': 'six', 'sex': 'six', 'indy': 'in d',
    'an': 'in', 'and': 'in'
  };
  // "my" is a real word: only read as MAYA when a number or "is" follows ("my one", "my two is out").
  var CTX = { 'my': /^(one|two|three|four|five|six|seven|eight|nine|ten|\d+|is)$/, 'to': /^(is|are|and|down|out|pinned|\.|$)$/,
    'too': /.*/, 'for': /^(is|are|and|down|out|pinned|$)$/, 'there': /^(snake|dorito|base|home|temple|can|maya|brick|tree|cake|d|s|\w+\d+)$/,
    'theres': /^(snake|dorito|base|home|temple|can|maya|brick|tree|cake)$/, 'theyre': /.*/,
    // v0.7.1: misheard numbers only where a number fits (after a bunker word, or before "of us", "left", "in" ...)
    'free': /^(of|left|in|on|at|down|out|is|guys|\$)$/, 'fire': /^(of|left|in|on|at|down|out|is|\$)$/, 'sics': /^(\$|is|out|down)$/,
    'sex': /^(\$|is|out|down)$/, 'indy': /.*/, 'an': /^([sd]\d+|snake|dorito|temple|can|maya|the|their|our|[sd]|\w+\d+)$/,
    'and': /^([sd]\d+|snake|dorito|temple|can|maya|their|our)$/ };
  // the word before: a number word only after a bunker name ("temple free", "snake fire"); "in" only after "im" / a count
  var PREV = { 'free': /^(snake|dorito|temple|maya|can|their|s|d|\$)$/, 'fire': /^(snake|dorito|temple|maya|can|s|d)$/,
    'sics': /^(snake|dorito|temple|maya|s|d)$/, 'sex': /^(snake|dorito|temple|maya|s|d)$/, 'an': /^(im|one|two|three|four|mate|guy|him|us)$/,
    'and': /^(im|one|two|three|four|us)$/ };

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
  function numWords(n) { n = Number(n); if (n < 20) return NUM[n]; if (TENS[n]) return TENS[n]; return null; }

  function fix(text, vocab) {
    var W = words(vocab), out = [], toks, i, t, nx, f, m, w, sp;
    text = String(text == null ? '' : text).replace(/[,.!?;:]+/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    toks = text.split(' ');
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
      if (W.set[t] || KEEP.indexOf(t) >= 0 && !SAME[t]) { out.push(t); continue; }
      var pv = out.length ? out[out.length - 1] : '$';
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

  // ---------- closed-set match (v0.7) ----------
  // A short shout is matched against the sentences a player actually says on this field (every bunker, alone and with
  // the usual words around it, and every "Jarvis ..." command), by sound. Only a clear winner is taken; anything close
  // to two different meanings is left to fix() and the parser, so a mishearing rather goes unmarked than lands wrong.
  var LEAD = ['', 'one in ', 'one at ', 'one on ', 'two in ', 'two on ', 'three in ', 'their ', 'one in their ', "i'm in ", 'pinned from ',
    'shot from ', 'mate in ', 'eyes on '];
  var TAIL = ['', ' is out', ' out', ' down', ' pinned', ' is dead'];
  var TALK = ["who's left", 'where do i go', 'am i open', "what's the count", 'how much time', 'scratch that', 'switch sides',
    'new point', 'say again', 'go quiet', 'tactical', 'full voice', 'full field', 'ring view', 'is anyone on me', 'repeat that',
    'head count', 'take that back', 'undo', 'stop talking', 'flip the map', 'change sides', 'what time is it', 'is there a lane on me',
    "who's on me", 'where should i go', 'sitrep', 'count', 'time'];
  var OTHER = ["i'm hit", "i'm out", "i'm dead", 'got him', 'one down', 'two down', 'teammate down', 'man down', 'shooting at me', 'new point'];
  function sentKey(t) {
    return String(t).toLowerCase().replace(/[,.!?;:'-]/g, ' ').split(/\s+/).filter(Boolean).map(function (w) {
      if (/^\d+$/.test(w)) w = numWords(w) || w; return key(w); }).join(' ');
  }
  // The same key with the word breaks taken out and t/d made one sound ("dorito" is said "doreedo";
  // a recogniser often splits it: "to read it"). Used next to the spaced key, never alone.
  function joinKey(k) { return k.replace(/ /g, '').replace(/t/g, 'd'); }
  var JOIN = !(typeof process !== 'undefined' && process.env && process.env.ASRFIX_NOJOIN);
  var CACHE = { vocab: null, list: null };
  function candidates(vocab) {
    if (CACHE.vocab === vocab && CACHE.list) return CACHE.list;
    var list = [], seen = Object.create(null), bunkers = [];
    function put(t) { if (!seen[t]) { seen[t] = 1; var k = sentKey(t); list.push({ text: t, k: k, j: joinKey(k) }); } }
    (vocab || []).forEach(function (p) {
      p = String(p).toLowerCase();
      if (p === 'jarvis' || TALK.indexOf(p) >= 0 || OTHER.indexOf(p) >= 0) return;
      if (/^(pinned|pinned down|shooting at me|paint from|one down|i'm hit|i'm out|teammate down|man down|bunkered|moved to|bumped to|snake side|dorito side|their|our|i'm in|who's left|where do i go|am i open|what's the count|how much time|scratch that|switch sides|new point|say again|go quiet|tactical|full voice|full field|ring view)$/.test(p)) return;
      bunkers.push(p);
    });
    bunkers.forEach(function (b) { LEAD.forEach(function (l) { TAIL.forEach(function (t) { if (l && t && l !== 'their ') return; put(l + b + t); }); }); });
    TALK.forEach(function (t) { put('jarvis ' + t); });
    OTHER.forEach(put);
    CACHE.vocab = vocab; CACHE.list = list;
    return list;
  }
  // -> {text, score, margin} for the best candidate, or null when nothing is close enough.
  function match(text, vocab, opt) {
    var k = sentKey(text), j = joinKey(k), L = candidates(vocab), i, s, s2, d, best = null, second = null, min = (opt && opt.min) || 0.72;
    if (!k) return null;
    for (i = 0; i < L.length; i++) {
      d = lev(k, L[i].k); s = 1 - d / Math.max(k.length, L[i].k.length);
      if (JOIN) { d = lev(j, L[i].j); s2 = 1 - d / Math.max(j.length, L[i].j.length); if (s2 > s) s = s2; }
      if (!best || s > best.score) { second = best; best = { text: L[i].text, score: s }; }
      else if (!second || s > second.score) second = { text: L[i].text, score: s };
    }
    if (!best || best.score < min) return null;
    best.margin = second ? best.score - second.score : 1; best.second = second ? second.text : '';
    return best;
  }
  var X = { VERSION: '0.7.1', fix: fix, match: match, words: words, key: key, sentKey: sentKey, candidates: candidates, _nearest: nearest };
  if (typeof module !== 'undefined' && module.exports) module.exports = X;
  if (typeof window !== 'undefined') window.ASRFIX = X;
})(typeof window !== 'undefined' ? window : this);
