/* Do the checks in tests/test_voice.js actually catch a broken voice?  Plant one bug at a time and see whether they fail.

     node tests/planted_voice.js [first [last]]

   Each bug is planted in a COPY of public/voice.js in the system temp folder (removed afterwards); public/voice.js is
   never touched. The whole of test_voice.js is run against each copy. A bug counts as CAUGHT only if a check of the
   voice's behaviour fails: the check that docs/LINES.md matches voice.js is not counted, because it would "catch" any
   change of a number or a word without showing that the behaviour is tested. */
'use strict';
var fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
var HERE = __dirname, SRC = path.join(HERE, '..', 'public', 'voice.js');
var MUT = path.join(os.tmpdir(), 'voice_mutant_' + process.pid + '.js');

// [what is broken, [[text in voice.js, what it becomes], ...]]
var BUGS = [
  ['hype is allowed in tactical mode',
    [["        if (c.pri === 3 && mode !== 'full') continue;        // no hype outside full mode\n", '']]],
  ['silent mode still returns lines from update()',
    [["      if (mode === 'silent') return lines;\n", '']]],
  ['in silent or tactical mode the queue speaks whatever it is given',
    [["function allowed(line, mode) { return !(line.pri === 3 && mode !== 'full') && !(mode === 'silent' && line.auto); }", 'function allowed(line, mode) { return true; }']]],
  ['no gap between two lines',
    [['GAP_MS: 350,', 'GAP_MS: 0,']]],
  ['two lines at once: the next line starts while one is being spoken',
    [['    if (this._cur || now - this._endAt < RULES.GAP_MS) return null;', '    if (now - this._endAt < RULES.GAP_MS) return null;']]],
  ['a danger line does not cut in',
    [['function cuts(a, b) { return (a === 0 && b > 0) || (a === 1 && b === 3); }', 'function cuts(a, b) { return false; }']]],
  ['a line that was cut by danger never comes back',
    [['    if (c.line.pri < 3 && !(c.line.auto && c.line.pri === 2 && by.place != null && by.place === c.line.place)) this._push(c.entry);', '']]],
  ['the queue is first come, first served: danger and IGL lines wait behind the announcer',
    [['    while (i > 0 && (q[i - 1].line.pri > e.line.pri || (q[i - 1].line.pri === e.line.pri && q[i - 1].seq > e.seq))) i--;', '    while (i > 0 && q[i - 1].seq > e.seq) i--;']]],
  ['the same key is repeated at once',
    [['SAME_KEY_MS: 8000,', 'SAME_KEY_MS: 0,']]],
  ['stale lines are still spoken',
    [['    for (i = q.length - 1; i >= 0; i--) if (now - q[i].at > q[i].line.ttlMs || !allowed(q[i].line, mode)) q.splice(i, 1);',
      '    for (i = q.length - 1; i >= 0; i--) if (!allowed(q[i].line, mode)) q.splice(i, 1);']]],
  ['hype is spoken although a tactical line came in between',
    [['      if (e.line.pri === 3 && this._tacAt > e.at) continue;', '']]],
  ['an utterance that never ends blocks the queue for ever',
    [['      else if (now >= c.deadline) { if (!c.natural) this._eng.cancel(); this._end(c.tok, now); }\n', '']]],
  ['a stalled utterance is not cancelled before the next line (two voices at once)',
    [['      else if (now >= c.deadline) { if (!c.natural) this._eng.cancel(); this._end(c.tok, now); }', '      else if (now >= c.deadline) { this._end(c.tok, now); }']]],
  ['after speak() throws, the queue stalls',
    [['      if (this._cur === c) { this._cur = null; this.speaking = false; }\n      this._endAt = now;', '      this._endAt = now;']]],
  ['the late "end" of a line that was cut ends the line that replaced it',
    [['    if (this._cur && this._cur.tok === tok) { this._cur = null; this.speaking = false; this._endAt = now; }', '    if (this._cur) { this._cur = null; this.speaking = false; this._endAt = now; }']]],
  ['the voice is fast again (rate 1.15)',
    [['RATE: 0.95, PITCH: 1, VOLUME: 1,', 'RATE: 1.15, PITCH: 1, VOLUME: 1,']]],
  ['everything on the map is announced when the HUD opens',
    [['      this._baseline(cur, ctx, now);\n      return finish();\n    }', '      this._baseline(cur, ctx, now);\n      prev = {};\n    }']]],
  ['enemies already unseen when the HUD opens are reported as lost',
    [["      m.lostSaid[k] = { told: false, key: info ? info.pl.key : '' };\n    }\n    for (k = 0;", '    }\n    for (k = 0;']]],
  ['a room with no spotter is announced as "spotter gone" on opening',
    [['    } else if (ctx.spotterOn === false && m.spotterOn && m.spotterSaid !== false) {', '    } else if (ctx.spotterOn === false && m.spotterSaid !== false) {']]],
  ['numbers are spoken as digits',
    [["    n = Math.round(Number(n));\n    if (!isFinite(n)) return 'some';", '    return String(n);']]],
  ['lens text is not cut to 28 characters',
    [["    if (s.length > RULES.SHOW_MAX) s = s.slice(0, RULES.SHOW_MAX - 1).replace(/[ ·]+$/, '') + '…';\n", '']]],
  ['more than two lines for one update',
    [['MAX_PER_UPDATE: 2,', 'MAX_PER_UPDATE: 5,']]],
  ['the same wording can come twice in a row',
    [['    else { i = Math.floor(this._rnd() * (n - 1)); if (i >= last) i++; }', '    else i = Math.floor(this._rnd() * n);']]],
  ['an elimination call does not carry the new count',
    [["count: cc && dThem > 0 ? enemyTail(pc, cc) : '',", "count: '',"]]],
  ['a change of the lead is not said (always "N left")',
    [['    if (a !== b) return fill(b > 0 ? TAILS.up : b < 0 ? TAILS.down : TAILS.even, numbers(cc));\n    return fill(TAILS.left, numbers(cc));', '    return fill(TAILS.left, numbers(cc));']]],
  ['streak hype for any two eliminations, however far apart',
    [['STREAK_MS: 20000,', 'STREAK_MS: 2000000,']]],
  ['hype when a teammate goes out',
    [["        if (cc && dUs > 0 && cc.us === 1 && cc.them > 0) add('hype_last_alive', 0, {}, 'hype:alone');", "        add('hype_kill', 0, {}, 'hype:kill');"]]],
  ['"no eyes" is said again and again',
    [["            m.lostSaid[list[j].id] = { told: list.length === 1, key: list[j].pl.key, at: now };\n            m.lostAt[list[j].id] = m.lostAt['@' + list[j].pl.key] = now;\n", '']]],
  ['"no eyes" is said while a danger line is waiting',
    [['    if (!danger && !this._dangerWaiting() && now - m.stirAt', '    if (now - m.stirAt']]],
  ['an enemy your team has pinned is reported as lost',
    [['        if (!info || info.out || info.pinned || (info.age != null && info.age > RULES.LOST_MAX_MS)) continue;', '        if (!info || info.out || (info.age != null && info.age > RULES.LOST_MAX_MS)) continue;']]],
  ['"link lost" is said on every frame while the link is down',
    [["      if (m.linkDown && !m.linkSaid && now >= m.graceUntil) add('link_lost'", "      if (m.linkDown && now >= m.graceUntil) add('link_lost'"]]],
  ['what changed while the link was down is announced as if it just happened',
    [['    var resync = !okPrev || m.linkDown;', '    var resync = !okPrev;'], ['      if (m.online || okPrev) m.linkDown = true;\n      m.online = false;', '      if (m.online || okPrev) m.linkDown = true;\n      m.online = false; if (okPrev) m.stale = prev;'],
      ['    var cc = counts(cur), pc = okPrev ? counts(prev) : null;', '    if (!okPrev && m.stale) { prev = m.stale; okPrev = true; }\n    var cc = counts(cur), pc = okPrev ? counts(prev) : null;']]],
  ['a mark older than 10 s is announced as an enemy seen now',
    [['MARK_MS: 10000,', 'MARK_MS: 60000,']]],
  ['your own callout is told back to you as "enemy seen"',
    [["      if (p.src === 'call' || hot[key]) continue;", '      if (hot[key]) continue;']]],
  ['an open lane is called again every time the alarm flickers',
    [['        if (L && L.spot === alarm.key && L.me === meK && now - L.activeAt <= RULES.LANE_MEMORY_MS) {', '        if (false) {']]],
  ['"lane closed" is said when a mark just gets old',
    [['        else if (th && lanes === 0 && (L.me !== meK || (q && live(q, now) && hasPos(q) && keyOf(F, q) !== L.spot))) {', '        else if (th && lanes === 0) {']]],
  ['a shot and the lane of the same enemy give two danger lines',
    [['        } else if (!hot[alarm.key]) {', '        } else {'], ["          if ((m.shotSaid && m.shotSaid.spot === alarm.key && now - m.shotSaid.at <= RULES.SHOT_MS) ||\n              (heard && shotNow && String(sh.id) === String(mark.id))) {", '          if (false) {']]],
  ['a heard-only enemy is stated as a fact ("open lane on you")',
    [["            add(geo(heard ? (cover ? 'lane_heard_cover' : 'lane_heard') : (cover ? 'lane_cover' : 'lane_open')), 1,", "            add(geo(cover ? 'lane_cover' : 'lane_open'), 1,"]]],
  ['a new mark id at a bunker that already held an enemy is announced as a new enemy',
    [['      else if (!q && !wasHeld) fresh.push({ p: p, pl: placeOf(F, p, true) });', '      else if (!q) fresh.push({ p: p, pl: placeOf(F, p, true) });']]],
  ['pickVoice accepts joke and whisper voices',
    [['    if (VOICE_NOVELTY.test(n)) return -Infinity;', '']]],
  ['pickVoice ignores the known good voices',
    [['    for (i = 0; i < VOICE_GOOD.length; i++) if (VOICE_GOOD[i][0].test(n)) s += VOICE_GOOD[i][1];\n', '']]],
  ['pickVoice accepts voices that are not English',
    [["    else if (!lang && /english/.test(n)) s = 50; else return -Infinity;", "    else if (!lang && /english/.test(n)) s = 50; else s = 95;"]]],
  ['voices that arrive late are never used',
    [["      if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', choose);\n      else synth.onvoiceschanged = choose;", ''],
      ['      if (!v.voice) choose();\n', '']]],
  ['the voice is not woken when the page comes back',
    [["doc.addEventListener('visibilitychange', function () { if (!doc.hidden) v.wake(); });", "doc.addEventListener('visibilitychange', function () {});"]]],
  ['an engine that goes idle without saying "end" is waited for until the long time-out',
    [["      return cur.busy && now - cur.startedAt > 400 ? 'done' : null;", '      return null;']]],
  ['an enemy in YOUR half is named as if it were in theirs',
    [["    if (enemy && ourSpot(F, spot)) say = 'your ' + say;\n", '']]],
  ['"point is live" is said about a point that started long ago',
    [['POINT_FRESH_MS: 10000,', 'POINT_FRESH_MS: 10000000,']]],
  ['"you lost the side" is said without knowing where the other teammates are',
    [['    return others > 0;', '    return true;']]],
  ['"Jarvis, repeat" is blocked by the 8 s rule',
    [['    var now = this._now(), again = x != null && x === this.last,', '    var now = this._now(), again = false,']]],
  ['a danger line cuts into another danger line',
    [['function cuts(a, b) { return (a === 0 && b > 0) || (a === 1 && b === 3); }', 'function cuts(a, b) { return a === 0 || (a === 1 && b === 3); }']]],
  ['an IGL line cuts into an event line',
    [['function cuts(a, b) { return (a === 0 && b > 0) || (a === 1 && b === 3); }', 'function cuts(a, b) { return (a === 0 && b > 0) || (a === 1 && b >= 2); }']]],
  ['news about a bunker is not held for the lanes: it starts, and the danger line then has to cut it',
    [['      if (now - e.at < (e.line.holdMs > 0 ? e.line.holdMs : 0)) { i++; continue; }            // held a moment (a danger line about the same bunker may be on its way)\n', '']]],
  ['a danger line does not replace the waiting news about the same bunker (the bunker is named twice)',
    [['      for (k = q.length - 1; k >= 0; k--) if (q[k].line.auto && q[k].line.pri >= 2 && q[k].line.place === line.place) q.splice(k, 1);\n', '']]],
  ['a "no eyes" line that stopped being true while it waited is still spoken',
    [["      if (this._retract(key, 'enemy_lost') + this._retract(null, 'enemy_lost', String(p.id)) > 0) wasLost = false;", '']]],
  ['"no eyes" does not wait for the lanes after a move (it can go out just before the danger line)',
    [['now - m.stirAt >= RULES.SETTLE_MS && ', '']]],
  ['after an elimination, lines about that bunker that were still waiting are spoken anyway',
    [['          this._retract(key, null);\n', '']]],
  ['an engine that refuses the picked voice makes every line fail',
    [["        try { u.voice = v.voice; u.lang = String(v.voice.lang || 'en-US').replace(/_/g, '-'); }\n        catch (_) { v.voice = null; eng.plain = true; }      // this engine will not take the voice: stay with its own from now on",
      "        u.voice = v.voice; u.lang = String(v.voice.lang || 'en-US').replace(/_/g, '-');"]]],
  ['several enemies unseen at the same moment are not put in one line (the others are never asked about)',
    [['      if (group.length === 1) {', '      if (group.length >= 1) {']]],
  ['"seen again" is said long after the question',
    [['      if (m.lostSaid[k].told && now - m.lostSaid[k].at <= RULES.FOUND_MS) told = true;', '      if (m.lostSaid[k].told) told = true;']]],
  ['"enemy seen" lines that are waiting are not put together (the late ones go stale and are dropped)',
    [['    if (line.auto && isObj(line.sides)) {', '    if (false) {']]],
  ['"no eyes" lines come as fast as every 2 s',
    [['LOST_SPACING_MS: 15000,', 'LOST_SPACING_MS: 2000,']]],
  ['he can hear the same wording twice running when the one in between was dropped',
    [['    if (L.say.length > 1 && this._heard[line.id] === line.variant) {', '    if (false) {']]],
  ['every return from a hidden page says "link lost" and then "link is back"',
    [['      if (m.linkDown && !m.linkSaid && now >= m.graceUntil) add(', '      if (m.linkDown && !m.linkSaid) add(']]],
  ['a point start re-timed by the server (a few ms later in the next message) is taken for a new point: the news in that message is lost',
    [['    if (!resync && !(ep === pp || (ep > 0 && pp > 0 && Math.abs(ep - pp) < RULES.JITTER_MS))) {', '    if (!resync && ep !== pp) {']]],
  ['a shot re-timed by the server is called again with every message',
    [['    if (shotNow && (!isObj(psh) || psh.id !== sh.id || !(Math.abs(sh.at - psh.at) < RULES.JITTER_MS))) {', '    if (shotNow && (!isObj(psh) || psh.id !== sh.id || psh.at !== sh.at)) {']]],
  ['a sweep re-timed by the server is announced again with every message',
    [['    var sweep = num(cur.uavUntil) && cur.uavUntil > now && !(Math.abs(cur.uavUntil - prev.uavUntil) < RULES.JITTER_MS);', '    var sweep = num(cur.uavUntil) && cur.uavUntil > now && cur.uavUntil !== prev.uavUntil;']]],
  ['lines about the old point are still spoken after the board is cleared for a new point',
    [['      this._retract(null, null);\n      this._baseline(cur, ctx, now);', '      this._baseline(cur, ctx, now);']]],
  ['update() throws on a state it cannot read',
    [['    try { return this._update(prev, cur, isObj(ctx) ? ctx : {}); }\n    catch (err) { this.errors++; this.lastError = String(err && err.stack ? err.stack : err); return []; }', '    return this._update(prev, cur, ctx);']]],

  // ---- v0.4: what the microphone hears, maps never measured, the lens ----
  ['self-echo: the count after an elimination is said the way a player shouts it ("Two left.")',
    [["    left: 'That leaves {them}.',", "    left: '{them} left.',"]]],
  ['self-echo: the place stands alone as a sentence ("Their snake two. Shooting at you.")',
    [["      say: ['{enemy}, shooting at you.',\n            '{enemy}, firing at you.'] },", "      say: ['{enemy}. Shooting at you.',\n            '{enemy}. Firing at you.'] },"]]],
  ['self-echo: an elimination nobody marked uses the "where" wordings without a place ("Enemy down.")',
    [["      add(nThem > 1 ? 'enemies_down' : one ? 'enemy_down' : 'enemy_counted', 0,", "      add(nThem > 1 ? 'enemies_down' : 'enemy_down', 0,"]]],
  ['self-echo: the bunker to take is left alone after a comma ("Cover, dorito one.")',
    [["      say: ['Move to {cover}.',\n            'Get to {cover}.'] },", "      say: ['Cover, {cover}.',\n            'Get to {cover}.'] },"]]],
  ['self-echo: the head count of a new point is a sentence of its own ("Five on five.")',
    [["      say: ['Point is live, {matchup}.',", "      say: ['Point is live. {matchup}.',"]]],
  ['an empty slot after a comma leaves ",." in the text ("Link is back,.")',
    [["      .replace(/,+([.!?])/g, '$1')                 // an empty slot after a comma: \"Link is back, .\" -> \"Link is back.\"\n", '']]],
  ['a map never measured is spoken as if it were measured (mapped: false ignored)',
    [["    function geo(id) { return ctx.mapped === false && LINES[id + '_map'] ? id + '_map' : id; }", '    function geo(id) { return id; }']]],
  ['a map nobody said anything about is hedged as if never measured (mapped undefined)',
    [["    function geo(id) { return ctx.mapped === false && LINES[id + '_map'] ? id + '_map' : id; }", "    function geo(id) { return ctx.mapped !== true && LINES[id + '_map'] ? id + '_map' : id; }"]]],
  ['"lane closed" is said as certain on a map never measured',
    [["          add(geo('lane_clear'), 1, {}, 'lane:clear',", "          add('lane_clear', 1, {}, 'lane:clear',"]]],
  ['the bunker to take after a shot is said as certain on a map never measured',
    [["            add(geo('cover_go'), 2, slots, 'cover:' + cover.key, coverSet(null), { place: alarm.key });", "            add('cover_go', 2, slots, 'cover:' + cover.key, coverSet(null), { place: alarm.key });"],
      ["            if (cover) add(geo('cover_go'), 2, slots,", "            if (cover) add('cover_go', 2, slots,"]]],
  ['lens text keeps any character (".", ",", "!", lower-case accents)',
    [["      .replace(/[^A-Z0-9 \\-?+·…:']+/g, ' ')\n", '']]],
  ['a teammate down: the side is never said',
    [["        slots = { where: side && !one ? side.where : '', open: one ? side.open : '',", "        slots = { where: '', open: one ? side.open : '',"]]],
  ['"no eyes": the age is never said',
    [["    if (age == null) return '';\n    s = Math.floor(age / 5000) * 5;", "    return '';\n    s = Math.floor(age / 5000) * 5;"]]],
  ['lens: a streak shows 4 words ("3 IN A ROW"), over the user\'s 3-word rule',
    [["hype_run: { pri: 3, ttl: 8000, show: '{N} STRAIGHT',", "hype_run: { pri: 3, ttl: 8000, show: '{N} IN A ROW',"]]],
  ['lens: an enemy in the open shows as two chunks ("OPEN LANE · OPEN · SNAKE SIDE")',
    [["show: SIDES[side].show, bare: SIDES[side].say };   // lens: one word, the side", "show: 'OPEN · ' + SIDES[side].show, bare: SIDES[side].say };"]]],
  ['the same key waiting twice: the older wording keeps its place and the newer one is lost',
    [['      for (k = 0; k < q.length; k++) if (q[k].line.key === line.key) { seq = q[k].seq; q.splice(k, 1); break; }   // the newer wording takes the place of the one still waiting',
      '      for (k = 0; k < q.length; k++) if (q[k].line.key === line.key) return true;']]]
];

function main() {
  var src = fs.readFileSync(SRC, 'utf8'), first = Number(process.argv[2]) || 1, last = Number(process.argv[3]) || BUGS.length;
  var caught = 0, ran = 0, stale = [], clean;
  BUGS.forEach(function (bug, i) {
    var text = src;
    bug[1].forEach(function (e) {
      if (text.split(e[0]).length !== 2) stale.push((i + 1) + '. ' + bug[0] + '  [' + e[0].slice(0, 70).replace(/\n/g, ' ') + '...]');
      text = text.replace(e[0], function () { return e[1]; });
    });
  });
  if (stale.length) { console.log('These planted bugs no longer match the text of voice.js (update them here):\n  ' + stale.join('\n  ')); return false; }
  clean = cp.spawnSync(process.execPath, [path.join(HERE, 'test_voice.js')], { encoding: 'utf8' });
  if (clean.status !== 0) { console.log('The checks do not pass on the real voice.js: fix that first.'); return false; }
  try {
    BUGS.forEach(function (bug, i) {
      var text = src, r, fails, ok;
      if (i + 1 < first || i + 1 > last) return;
      bug[1].forEach(function (e) { text = text.replace(e[0], function () { return e[1]; }); });
      fs.writeFileSync(MUT, text);
      r = cp.spawnSync(process.execPath, [path.join(HERE, 'test_voice.js')], { encoding: 'utf8', env: Object.assign({}, process.env, { VOICE_FILE: MUT }) });
      fails = String(r.stdout).split('\n').filter(function (l) { return l.indexOf('FAIL') === 0 && l.indexOf('docs/LINES.md') < 0; });
      ran++; ok = r.status !== 0 && fails.length > 0; if (ok) caught++;
      console.log((ok ? 'CAUGHT ' : 'MISSED ') + (i + 1 < 10 ? ' ' : '') + (i + 1) + '. ' + bug[0] + '  (' + fails.length + ' check' + (fails.length === 1 ? '' : 's') + ' failed)');
      console.log('           ' + (fails.length ? fails[0].slice(6, 190) : 'no check failed' + (r.status ? ' (the suite crashed: ' + String(r.stderr).trim().split('\n').pop().slice(0, 100) + ')' : '')));
    });
  } finally {
    if (fs.existsSync(MUT)) fs.unlinkSync(MUT);
  }
  console.log('PLANTED BUGS CAUGHT: ' + caught + ' of ' + ran);
  return caught === ran;
}
process.exit(main() ? 0 : 1);
