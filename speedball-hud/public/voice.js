/* Jarvis' voice for the Speedball HUD (v0.4): what is said, and how it is spoken.
   One voice, two roles: an IGL (what to do) and a game announcer (what just happened, hype when earned).

     var v = VOICE.create({ speak, now, random });   // all optional; in a browser the voice is window.speechSynthesis
     v.mode = 'full' | 'tactical' | 'silent';        // full = IGL + announcer + hype; tactical = no hype; silent = nothing by itself
     var lines = v.update(prev, cur, ctx);           // what is worth saying about the change prev -> cur (it never speaks)
     v.say(lineOrText, pri);                         // queue a line (callout confirmations and answers too)
     v.tick();                                       // every frame: speaks the next due line, drops stale ones
     v.last                                          // the last line spoken
     VOICE.pickVoice(voices)                         // the clearest English voice in a speechSynthesis voice list, or null

   Also: v.repeat() ("Jarvis, repeat"), v.stop() (silence now), v.reset() (a new session of the HUD), v.wake() (the page
   is back), v.speaking (true while a line is spoken), v.rate / v.pitch / v.volume, v.voice, v.engine ('synth',
   'injected' or 'none'), v.errors / v.lastError (a speech engine that fails shows up here).

   update(prev, cur, ctx): prev is the state passed as cur on the frame before, or null when the HUD has just opened;
   cur is the state, or null while the lens shows NO SIGNAL. ctx = { F, now, track, threat, spotterOn, lost } as in
   SPEC.md, plus an optional offline: true/false when the HUD knows the link state better than "there is no state", and
   an optional mapped: the field's FIELDS[..].mapped. mapped === false (a map never measured: Maui and Sunol today) makes
   every open lane, bunker to take and "lane closed" a hedged "map says ..." line; true or not given: said plainly.
   It keeps a small memory of what he has been told (so that only changes are said) and returns at most two lines.

   The glasses' microphones hear Jarvis too. No sentence Jarvis says is a callout (tests/test_voice.js, section "echo",
   checks every one against public/callouts.js), but the HUD should still not act on what the microphone hears while
   v.speaking is true and for a moment after.

   The speaker: an injected speak(text, opts) is used if given (tests, or a player of recorded clips later); it may call
   opts.onend() when it has finished, or return how long it will take in ms; an injected cancel() stops it. Otherwise
   window.speechSynthesis. With neither, lines pass through silently at a speaking pace.

   Loads with <script src> (window.VOICE) and with require() (module.exports). No dependencies and no timers of its
   own: everything happens inside update(), say() and tick().

   THE WORDS ARE IN THE "LINES" BLOCK BELOW, one entry per row of docs/LINES.md. To change what Jarvis says, change
   the text between the quotes there (and run `node tests/test_voice.js --write-lines` to refresh the table). */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : null;

  // ---------- the rules, in one place (the tests check these numbers) ----------
  var RULES = {
    RATE: 0.95, PITCH: 1, VOLUME: 1,   // a little slower than normal speech
    GAP_MS: 350,                       // silence between two lines
    SAME_KEY_MS: 8000,                 // the same news is not said twice within this
    MAX_PER_UPDATE: 2,                 // one change of the game never produces more lines than this
    SHOW_MAX: 28,                      // lens text: at most this many characters
    MARK_MS: 10000,                    // a mark older than this is not "there" any more
    LOST_MS: 20000,                    // no eyes on an enemy for this long is worth a line (once)
    LOST_SPACING_MS: 15000,            // two "no eyes" lines are at least this far apart
    FOUND_MS: 10000,                   // "seen again" is only said this soon after the "no eyes" line it answers
    LOST_MAX_MS: 90000,                // older than this is not brought up at all
    STREAK_MS: 20000,                  // two enemy eliminations this close together are a streak
    SHOT_MS: 3000,                     // a shot report is current for this long
    LANE_MEMORY_MS: 20000,             // a lane he was told about is not repeated while it comes and goes within this
    POINT_FRESH_MS: 10000,             // "point is live" is only said about a point that started this recently
    SETTLE_MS: 400,                    // the HUD works the lanes out a moment after the state changes: wait this long for them
    PIN_MS: 20000,                     // an enemy called "pinned" is not reported as lost for this long
    WAKE_GRACE_MS: 3000,               // back from a hidden page, the link gets this long to return before "link lost" is said
    JITTER_MS: 1500,                   // the server re-times every message: the same moment can differ by this much between two messages
    SKEW_MS: 5000                      // clocks of two devices may differ by this much
  };
  var TTL = [7000, 6000, 6000, 8000];  // a line with no ttlMs of its own, by priority (a line must be able to wait for one long line ahead of it)
  var MAX_QUEUE = 16;

  // ---------- THE LINES ----------
  // pri: 0 danger · 1 IGL · 2 event · 3 hype.   ttl: milliseconds the line stays worth saying (a line takes 2 to 5 s to say,
  // so anything under about 6 s is dropped whenever another line is ahead of it).
  // say: the variants; one is picked, never the same one twice in a row.   show: the lens text (cut to 28 characters), at
  //   most 3 words: a place ("THEIR S50", "SNAKE SIDE") or a count ("3 V 2", "2 LEFT") is one word, and "·" is not a word.
  // Slots: {enemy} where an enemy is ("their snake fifty") · {cover} the bunker to take · {where} ("on the snake side")
  //        {open} · {count} · {age} · {n} · {us} {them} · {matchup} · {sides} · {fifty} · {time}. Slots in CAPITALS are the lens forms.
  //
  // THE GLASSES' MICROPHONES HEAR JARVIS. Everything Jarvis says goes past the callout parser too (public/callouts.js), which
  // turns anything a player would shout into a mark on the map. So no sentence here may be a callout on its own:
  //   - a place never stands alone as a sentence: "Their snake two, shooting at you." (one sentence), never "Their snake two."
  //   - "Enemy down.", "Two left.", "Three on two.", "Snake side." and the like never stand alone either: each is joined in
  //     one sentence to words a player would not shout ("You are up, three on two."), or said another way ("That leaves two.").
  //   - a bunker to take is "Move to dorito one.", never "Cover, dorito one." ("dorito one" alone would be an enemy there).
  // tests/test_voice.js (section "echo") runs every sentence Jarvis can say through the parser and fails on any callout.
  //
  // A field whose map was never measured (ctx.mapped === false, Maui and Sunol today): an open lane and the bunker to take
  // come from that map, so they are said as what the map says (the *_map lines), never as certain.
  var LINES = {
    // ---- DANGER: said first, cuts into anything else ----
    shot_cover: { pri: 0, ttl: 7000, show: 'INCOMING · {ENEMY}',
      when: 'A new shot at you (spotter "Shot from", or the camera), that enemy has the open lane on you, and a bunker no known enemy can see is known.',
      say: ['{enemy}, shooting at you. Move to {cover}.',
            '{enemy}, firing at you. Get to {cover}.'] },
    shot_cover_map: { pri: 0, ttl: 7000, show: 'INCOMING · {ENEMY}',
      when: 'The same on a field whose map was never measured: the shot is real, the bunker to take is only what the map says.',
      say: ['{enemy}, shooting at you. Map says try {cover}.',
            '{enemy}, firing at you. Map says try {cover}.'] },
    shot: { pri: 0, ttl: 7000, show: 'INCOMING · {ENEMY}',
      when: 'A new shot at you from a marked enemy, and no safe bunker is known. Not said for a shot you called out yourself.',
      say: ['{enemy}, shooting at you.',
            '{enemy}, firing at you.'] },
    shot_unknown: { pri: 0, ttl: 7000, show: 'INCOMING · SHOOTER UNKNOWN',
      when: 'A shot at you is reported but the shooter is not on the map.',
      say: ['Shots at you. Shooter not seen.',
            'Taking shots. Shooter not seen.'] },
    lane_cover: { pri: 0, ttl: 7000, show: 'OPEN LANE · {ENEMY}',
      when: 'An enemy seen in the last 3 seconds has an open lane on you, and a bunker no known enemy can see is known.',
      say: ['{enemy}, open lane on you. Move to {cover}.',
            '{enemy}, open lane on you. Get to {cover}.'] },
    lane_cover_map: { pri: 0, ttl: 7000, show: 'LANE? · {ENEMY}',
      when: 'The same on a field whose map was never measured: the lane and the bunker both come from that map.',
      say: ['{enemy}, map shows a lane on you. Try {cover}.',
            '{enemy}, map says lane on you. Try {cover}.'] },
    lane_open: { pri: 0, ttl: 7000, show: 'OPEN LANE · {ENEMY}',
      when: 'An enemy seen in the last 3 seconds has an open lane on you, and no safe bunker is known.',
      say: ['{enemy}, open lane on you. Stay tight.',
            '{enemy}, open lane on you. Hold tight.'] },
    lane_open_map: { pri: 0, ttl: 7000, show: 'LANE? · {ENEMY}',
      when: 'The same on a field whose map was never measured.',
      say: ['{enemy}, map shows a lane on you. Stay tight.',
            '{enemy}, map says lane on you. Hold tight.'] },
    lane_heard_cover: { pri: 0, ttl: 7000, show: 'LANE? · {ENEMY}',
      when: 'An open lane and a safe bunker, but the enemy is only known from a callout (heard, not seen), so it is said as a maybe.',
      say: ['{enemy}, by callout. Possible lane on you. Move to {cover}.',
            '{enemy}, by callout. Possible lane on you. Get to {cover}.'] },
    lane_heard_cover_map: { pri: 0, ttl: 7000, show: 'LANE? · {ENEMY}',
      when: 'The same on a field whose map was never measured (the lane is already a maybe; the bunker becomes a "try").',
      say: ['{enemy}, by callout. Possible lane on you. Try {cover}.',
            '{enemy}, by callout. Maybe a lane on you. Try {cover}.'] },
    lane_heard: { pri: 0, ttl: 7000, show: 'LANE? · {ENEMY}',
      when: 'A heard-only enemy that may have a lane on you, and no safe bunker is known (on any field: it is already a maybe).',
      say: ['{enemy}, by callout. Possible lane on you. Stay tight.',
            '{enemy}, by callout. Possible lane on you. Hold tight.'] },
    cover_go: { pri: 0, ttl: 7000, show: 'COVER · {COVER}',
      when: 'You were just told (or you called out yourself) who is shooting at you, and now a safe bunker is known.',
      say: ['Move to {cover}.',
            'Get to {cover}.'] },
    cover_go_map: { pri: 0, ttl: 7000, show: 'COVER? · {COVER}',
      when: 'The same on a field whose map was never measured.',
      say: ['Map says try {cover}.',
            'Try {cover}, check it.'] },

    // ---- IGL: what to do, what to assume ----
    link_lost: { pri: 1, ttl: 6000, show: 'NO SIGNAL',
      when: 'The link to the server is lost (the lens shows NO SIGNAL). Said once per loss.',
      say: ['Link lost. Map is off. Play what you see.',
            'No signal. Map is off. Play what you see.'] },
    link_back: { pri: 1, ttl: 6000, show: 'LINK BACK · {COUNT}',
      when: 'The link is back after a loss you were told about. Said once, with the head count if it is known.',
      say: ['Link is back, {matchup}.',
            'Signal is back, {matchup}.'] },
    lane_clear: { pri: 1, ttl: 5000, show: 'LANE CLOSED',
      when: 'After an open-lane warning: that enemy was seen at another bunker, or you changed bunker, and no known enemy has a lane on you now. Never said just because a mark got old.',
      say: ['Lane closed. No known lane on you.',
            'You are clear. No known lane on you.'] },
    lane_clear_map: { pri: 1, ttl: 5000, show: 'LANE CLOSED?',
      when: 'The same on a field whose map was never measured.',
      say: ['Map shows no lane on you now.',
            'No lane on you, by the map.'] },
    spotter_gone: { pri: 1, ttl: 6000, show: 'NO SPOTTER',
      when: 'The spotter page stopped answering. Said once.',
      say: ['Spotter is off. Call what you see.',
            'No spotter now. Call what you see.'] },
    enemy_lost: { pri: 1, ttl: 6000, show: 'NO EYES · {ENEMY}',
      when: 'A live enemy has not been seen or called for 20 seconds. Once per enemy until it is seen again; at most one such line every 15 seconds; never while a danger line is waiting; not for an enemy your team has pinned.',
      say: ['No eyes on {enemy}. {age} Assume still there.',
            'Nobody sees {enemy}. {age} Assume still there.'] },
    enemies_lost: { pri: 1, ttl: 6000, show: '{N} ENEMIES UNSEEN',
      when: 'Two or more live enemies reach 20 seconds unseen at the same moment: one line for all of them.',
      say: ['No eyes on {n} enemies. {age} Assume still there.',
            'Nobody sees {n} enemies. {age} Assume still there.'] },

    // ---- ANNOUNCER: what just happened ----
    enemy_down: { pri: 2, ttl: 8000, show: 'ENEMY DOWN · {COUNT}',
      when: 'A marked enemy goes out and we know where. {where} is that side of the field, {count} is one of the count endings below.',
      say: ['Enemy down {where}. {count}',
            'They lost one {where}. {count}',
            'Enemy eliminated {where}. {count}'] },
    enemy_counted: { pri: 2, ttl: 8000, show: 'ENEMY DOWN · {COUNT}',
      when: 'The enemy head count drops by one and nobody marked where.',
      say: ['They lost one. {count}',
            'One enemy down. {count}'] },
    enemies_down: { pri: 2, ttl: 8000, show: 'ENEMIES DOWN · {COUNT}',
      when: 'Two or more enemies go out in the same moment.',
      say: ['{n} enemies down. {count}',
            '{n} enemies out. {count}'] },
    mate_down: { pri: 2, ttl: 8000, show: 'TEAMMATE DOWN · {COUNT}',
      when: 'A teammate is marked out, or your head count drops by one. {where} is where, if known. If no marked teammate is left on that side, {open} says so instead.',
      say: ['One teammate down {where}. {open} {count}',
            'You lost a teammate {where}. {open} {count}'] },
    mates_down: { pri: 2, ttl: 8000, show: 'MATES DOWN · {COUNT}',
      when: 'Two or more teammates go out in the same moment.',
      say: ['{n} teammates down. {count}',
            '{n} teammates out. {count}'] },
    point_won: { pri: 2, ttl: 8000, show: 'POINT WON',
      when: 'The last enemy is out, in tactical mode (in full mode the hype line says it).',
      say: ['Point won. All enemies out.',
            'Point won. They are all out.'] },
    point_lost: { pri: 2, ttl: 8000, show: 'POINT LOST',
      when: 'Your head count reaches zero.',
      say: ['Point lost. Your team is out.',
            'Point lost. All of you are out.'] },
    count_fix: { pri: 2, ttl: 6000, show: 'CORRECTION · {COUNT}',
      when: 'A head count goes back up by one (the spotter took back an elimination).',
      say: ['Correction, it is {us} on {them}.',
            'Count fixed, it is {us} on {them}.'] },
    point_start: { pri: 2, ttl: 6000, show: 'POINT LIVE · {COUNT}',
      when: 'The spotter starts the point clock (only if that happened in the last 10 seconds).',
      say: ['Point is live, {matchup}.',
            'Game on, {matchup}.',
            'Here we go, {matchup}.',
            'Point started, {matchup}.'] },
    enemy_fifty: { pri: 2, ttl: 6000, show: 'THEY HAVE {FIFTY}',
      when: 'The spotter or the camera puts an enemy on a fifty bunker (new there, or moved there).',
      say: ['They took the {fifty}.',
            'They have the {fifty}.',
            '{fifty} is theirs now.'] },
    enemy_up: { pri: 2, ttl: 6000, show: 'MOVED UP · {ENEMY}',
      when: 'A marked enemy is seen at a bunker closer to your base.',
      say: ['{enemy}, enemy moved up.',
            '{enemy}, enemy pushed up.'] },
    enemy_back: { pri: 2, ttl: 6000, show: 'FELL BACK · {ENEMY}',
      when: 'A marked enemy is seen at a bunker farther from your base.',
      say: ['{enemy}, enemy fell back.',
            '{enemy}, enemy dropped back.'] },
    enemy_over: { pri: 2, ttl: 6000, show: 'MOVED · {ENEMY}',
      when: 'A marked enemy is seen at another bunker, mostly across the field.',
      say: ['{enemy}, enemy moved over.',
            '{enemy}, enemy shifted over.'] },
    enemy_seen: { pri: 2, ttl: 6000, show: 'ENEMY · {ENEMY}',
      when: 'The spotter or the camera marks an enemy at a bunker that was empty. Not said for your own callouts: those get their own confirmation.',
      say: ['{enemy}, enemy seen.',
            '{enemy}, enemy spotted.'] },
    enemies_seen: { pri: 2, ttl: 6000, show: '{N} ENEMIES SEEN',
      when: 'Two or more new enemies are marked in the same moment, or while the line about the first one was still waiting its turn.',
      say: ['{n} enemies seen, {sides}.',
            '{n} enemies spotted, {sides}.'] },
    uav: { pri: 2, ttl: 6000, show: 'SWEEP · {N} SEEN',
      when: 'The spotter runs a sweep (the UAV button): every live enemy is marked again at once.',
      say: ['Sweep. {n} seen, {sides}.',
            'Full sweep. {n} seen, {sides}.'] },
    uav_none: { pri: 2, ttl: 6000, show: 'SWEEP · NOTHING SEEN',
      when: 'A sweep with no live enemy on the map.',
      say: ['Sweep. Nothing seen.',
            'Full sweep. Nothing seen.'] },
    last_enemy: { pri: 2, ttl: 6000, show: 'LAST ONE · {ENEMY}',
      when: 'One enemy is left and it was seen in the last 10 seconds, in tactical mode (in full mode the hype line says it).',
      say: ['{enemy}, last one is there.',
            '{enemy}, that is their last one.'] },
    enemy_found: { pri: 2, ttl: 4000, show: 'SEEN AGAIN · {ENEMY}',
      when: 'An enemy that Jarvis named in a "no eyes" line less than 10 seconds ago is marked again at the same bunker by the spotter or the camera.',
      say: ['{enemy}, seen again.',
            '{enemy}, eyes on again.'] },
    spotter_back: { pri: 2, ttl: 5000, show: 'SPOTTER BACK',
      when: 'The spotter page answers again after "Spotter is off".',
      say: ['Spotter is back.',
            'Spotter is on again.'] },
    time_left: { pri: 2, ttl: 3000, show: '{TIME} LEFT',
      when: 'The point clock passes one minute, thirty seconds and ten seconds left. Once each.',
      say: ['{time} left.',
            '{time} on the clock.'] },
    point_time: { pri: 2, ttl: 6000, show: 'TIME · POINT OVER',
      when: 'The point clock reaches zero while the HUD is watching.',
      say: ['Time is up. Point over.',
            'Clock is out. Point over.'] },

    // ---- HYPE: full mode only, and only on these real events ----
    hype_point_won: { pri: 3, ttl: 8000, show: 'POINT WON',
      when: 'The last enemy is out.',
      say: ["That's the point! All of them down.",
            'Point is yours! Well played.',
            'Every one of them is out! Great point.',
            "Point won! That's how you close.",
            'They are all gone! Take the win.'] },
    hype_last_alive: { pri: 3, ttl: 8000, show: 'ALL ON YOU',
      when: 'A teammate goes out and you are the last one of your team.',
      say: ["It's all you now. Make them work for it.",
            'All on you. Pick your shots.',
            'Just you now. Play it smart.',
            'One player, one job. Stay alive.',
            'This is your point now. Take your time.'] },
    hype_last_enemy: { pri: 3, ttl: 8000, show: 'LAST ONE · {ENEMY}',
      when: 'One enemy is left, and it was seen in the last 10 seconds.',
      say: ['{enemy}, their last one. Close it out.',
            '{enemy}, last of them. End this point.',
            '{enemy}, final player. Go get them.',
            '{enemy}, last player standing. Stay smart.'] },
    hype_last_enemy_blind: { pri: 3, ttl: 8000, show: 'LAST ONE',
      when: 'One enemy is left, and nobody has seen it in the last 10 seconds.',
      say: ['Their last player. Close it out.',
            'Final player. End this point.',
            'Last of them. Go get them.',
            'Only one of them now. Stay smart.'] },
    hype_run: { pri: 3, ttl: 8000, show: '{N} STRAIGHT',
      when: 'A third (or later) enemy elimination, each within 20 seconds of the one before.',
      say: ['{n} in a row! Their line is thin.',
            '{n} straight! Nobody is stopping this.',
            "That's {n} in a row! What a run!",
            '{n} and counting! Keep it rolling.'] },
    hype_streak: { pri: 3, ttl: 8000, show: 'BACK TO BACK',
      when: 'Two enemy eliminations within 20 seconds.',
      say: ['Back to back! They are breaking.',
            'Two in a row! Keep it coming.',
            "Two quick ones! They can't hold.",
            'Another one! Keep it going.',
            'Two fast ones! Big swing.'] },
    hype_kill: { pri: 3, ttl: 8000, show: 'GOOD HIT',
      when: 'An enemy elimination that is none of the above.',
      say: ['Good hit. Keep the pressure on.',
            "That's how it's done. Stay on them.",
            'Clean work. Keep it going.',
            'Nice hit. They felt that one.',
            'One off the board. Keep rolling.'] }
  };

  // The endings of an elimination call ({count}). {us} and {them} are spoken as words. A count on its own ("Two left.",
  // "It is three on two.") is a callout, so every ending either says it another way or joins it to words a player would
  // not shout.
  var TAILS = {
    left: 'That leaves {them}.',                       // enemy out, the lead did not change hands
    one: 'That leaves one.',                           // enemy out, one enemy remains
    none: 'None left.',                                // enemy out, that was the last one
    duel: 'Even now, one on one.',                     // one player left on each team
    up: 'You are up, {us} on {them}.',                 // you were level or behind, now you are ahead
    even: 'Even now, {us} on {them}.',                 // the teams are level again
    down: 'You are down, {us} on {them}.',             // you were level or ahead, now you are behind
    stillup: 'Still up, {us} on {them}.',              // teammate out, you are still ahead
    stilldown: 'Still down, {us} on {them}.',          // teammate out, you were already behind
    lastone: 'You are the last one, one on {them}.',   // teammate out, only you remain
    matchup: 'The count is {us} on {them}.'            // anything else
  };
  // Where an elimination happened ({where}), and what is said instead when that leaves no marked teammate there ({open}).
  // "Snake side." alone would be a callout (an enemy on the snake side), so the side is always part of a longer phrase.
  var SIDES = {
    SNAKE: { say: 'snake side', show: 'SNAKE SIDE', where: 'on the snake side', open: 'Your snake side is open.' },
    MID: { say: 'center', show: 'CENTER', where: 'in the center', open: 'Your center is open.' },
    DORITO: { say: 'dorito side', show: 'DORITO SIDE', where: 'on the dorito side', open: 'Your dorito side is open.' }
  };
  var TIME_CALLS = [{ ms: 60000, say: 'one minute', show: '1:00' }, { ms: 30000, say: 'thirty seconds', show: '0:30' },
    { ms: 10000, say: 'ten seconds', show: '0:10' }, { ms: 0, say: '', show: '' }];

  // ---------- small helpers ----------
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function isObj(v) { return !!v && typeof v === 'object'; }
  function sign(n) { return n > 0 ? 1 : n < 0 ? -1 : 0; }
  function modeOf(m) { return m === 'silent' || m === 'tactical' ? m : 'full'; }
  function priOf(p) { p = Number(p); return p === 0 || p === 1 || p === 2 || p === 3 ? p : 1; }
  // A line may be spoken in this mode?  Hype needs full mode; in silent mode only what the HUD itself queues (answers).
  function allowed(line, mode) { return !(line.pri === 3 && mode !== 'full') && !(mode === 'silent' && line.auto); }
  // A waiting line of priority a may cut into a line of priority b that is being spoken?
  function cuts(a, b) { return (a === 0 && b > 0) || (a === 1 && b === 3); }

  // ---------- numbers and text that survive a speech engine ----------
  var ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
    'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function words(n) {
    n = Math.round(Number(n));
    if (!isFinite(n)) return 'some';
    if (n < 0) return 'minus ' + words(-n);
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
    if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + words(n % 100) : '');
    return String(n).split('').map(function (d) { return ONES[Number(d)] || ''; }).join(' ');
  }
  function digits(d) { return d.length > 3 ? d.split('').map(function (c) { return ONES[Number(c)]; }).join(' ') : words(parseInt(d, 10)); }
  // Only letters, spaces and , . ' ! ? reach the engine. Digits become words; anything else becomes a pause.
  function plain(s) {
    return String(s == null ? '' : s)
      .replace(/[\u2018\u2019\u02BC]/g, "'")
      .replace(/\d+/g, function (d) { return ' ' + digits(d) + ' '; })
      .replace(/&/g, ' and ')
      .replace(/[^A-Za-z ,.'!?]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/ ([,.!?])/g, '$1')
      .replace(/,+([.!?])/g, '$1')                 // an empty slot after a comma: "Link is back, ." -> "Link is back."
      .replace(/([.!?])[,.!?]+/g, '$1').replace(/,+/g, ',')
      .replace(/([,.!?])(?=[A-Za-z])/g, '$1 ')
      .replace(/^[ ,.!?']+/, '').replace(/[ ,]+$/, '');
  }
  function sentence(s) {
    return plain(s).replace(/(^|[.!?] )([a-z])/g, function (_, a, b) { return a + b.toUpperCase(); });
  }
  function fill(tpl, slots) {
    return String(tpl).replace(/\{(\w+)\}/g, function (_, k) { var v = slots ? slots[k] : null; return v == null ? '' : String(v); });
  }
  // Lens text: upper case, at most 28 characters, and only A-Z 0-9 space - ? + · … : ' (anything else becomes a space).
  // A long bunker name loses "THEIR" first, then is cut.
  function fit(s) {
    s = String(s == null ? '' : s).toUpperCase().replace(/[\u2018\u2019\u02BC]/g, "'").replace(/\.\.\./g, '…')
      .replace(/[^A-Z0-9 \-?+·…:']+/g, ' ')
      .replace(/\s+/g, ' ').replace(/· (· )+/g, '· ').replace(/· ·/g, '·').replace(/^[ ·]+/, '').replace(/[ ·]+$/, '');
    if (s.length > RULES.SHOW_MAX) s = s.replace(/\bTHEIR /g, '');
    if (s.length > RULES.SHOW_MAX) s = s.slice(0, RULES.SHOW_MAX - 1).replace(/[ ·]+$/, '') + '…';
    return s;
  }
  // How long a line takes to say, roughly. Only used when the engine does not tell us it has finished.
  function estMs(text, rate) {
    var t = String(text), stops = (t.match(/[.!?]/g) || []).length, commas = (t.match(/,/g) || []).length;
    return Math.round((t.length * 65 + stops * 280 + commas * 140) / (rate > 0.1 ? rate : 1) + 250);
  }

  // ---------- reading the game state ----------
  function headCount(v) { return num(v) && v >= 0 && v <= 99 ? Math.round(v) : null; }
  function counts(st) {
    var a = st && st.alive, u, t;
    if (!isObj(a)) return null;
    u = headCount(a.us); t = headCount(a.them);
    return u == null || t == null ? null : { us: u, them: t };
  }
  function pointId(st) { var p = st && st.point; return isObj(p) && num(p.startedAt) && p.startedAt > 0 ? p.startedAt : 0; }
  function remaining(st, now) {
    var p = st && st.point;
    return isObj(p) && num(p.startedAt) && p.startedAt > 0 && num(p.lengthSec) && p.lengthSec > 0 ? p.lengthSec * 1000 - (now - p.startedAt) : null;
  }
  function roster(st) {
    var list = st && Array.isArray(st.players) ? st.players : [], by = {}, all = [], i, p, k;
    for (i = 0; i < list.length && i < 64; i++) {
      p = list[i];
      if (isObj(p) && (p.team === 'us' || p.team === 'them') && p.id != null) by[String(p.id)] = p;
    }
    for (k in by) all.push(by[k]);
    return { by: by, all: all };
  }
  function hasPos(p) { return num(p.x) && num(p.y); }
  function live(p, now) { return !p.out && num(p.seenAt) && p.seenAt > 0 && now - p.seenAt < RULES.MARK_MS && now - p.seenAt > -RULES.SKEW_MS; }
  function meKey(st) {
    var me = st && st.me;
    if (!isObj(me) || !hasPos(me)) return '';
    return typeof me.spot === 'string' && me.spot ? me.spot : Math.round(me.x) + ',' + Math.round(me.y);
  }
  function sideOf(F, x) {
    var s;
    try { if (F && typeof F.sideOf === 'function') { s = F.sideOf(x); if (SIDES[s]) return s; } } catch (_) {}
    return x < -20 ? 'SNAKE' : x > 20 ? 'DORITO' : 'MID';
  }
  // A bunker name as it is spoken: through FIELD.speakName, then made safe (no digits; a lone letter is spelled).
  function spokenName(F, name) {
    var s;
    try { s = F && typeof F.speakName === 'function' ? F.speakName(String(name)) : String(name); } catch (_) { s = String(name); }
    return plain(s).toLowerCase().replace(/(^|[ ,.!?])([a-z])(?=$|[ ,.!?])/g, function (_, a, c) { return a + c.toUpperCase(); });
  }
  function spotOf(F, p) {
    var s;
    if (typeof p.spot === 'string' && p.spot.trim()) return p.spot.trim();
    try {
      if (F && typeof F.nearestSpot === 'function' && hasPos(p)) { s = F.nearestSpot(p.x, p.y, 12); if (s && s.name) return String(s.name); }
    } catch (_) {}
    return '';
  }
  function ourSpot(F, spot) {
    var list = F && Array.isArray(F.SPOTS) ? F.SPOTS : [], i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].name === spot) return list[i].side === 'us';
    return false;
  }
  // A place by name. An enemy at one of OUR bunkers is "your snake two", so it cannot be taken for theirs.
  function namedPlace(F, spot, enemy) {
    var say = spokenName(F, spot);
    if (enemy && ourSpot(F, spot)) say = 'your ' + say;
    return { key: spot, say: say, show: spot.toUpperCase(), bare: spokenName(F, spot.replace(/^their /i, '')) };
  }
  // Where a player is, as a name: { key, say, show }. No bunker within reach: "open field, snake side".
  function placeOf(F, p, enemy) {
    var spot = spotOf(F, p), side;
    if (spot) return namedPlace(F, spot, enemy);
    side = sideOf(F, num(p.x) ? p.x : 0);
    return { key: '@' + side, say: 'open field, ' + SIDES[side].say, show: SIDES[side].show, bare: SIDES[side].say };   // lens: one word, the side
  }
  // Only the key of that place (cheap: this runs for every enemy on every frame; the words are made when a line needs them).
  function keyOf(F, p) { return spotOf(F, p) || '@' + sideOf(F, num(p.x) ? p.x : 0); }
  // threat.alarm / threat.cover: a spot name (the SPEC), or the object the v0.3 HUD used ({spot|name, x, y}).
  function threatPlace(F, v, enemy) {
    var name;
    if (typeof v === 'string') return v.trim() ? namedPlace(F, v.trim(), enemy) : null;
    if (!isObj(v)) return null;
    name = typeof v.spot === 'string' && v.spot.trim() ? v.spot.trim() : typeof v.name === 'string' && v.name.trim() ? v.name.trim() : '';
    if (name) return namedPlace(F, name, enemy);
    return hasPos(v) ? placeOf(F, v, enemy) : null;
  }
  // Which way an enemy moved: toward your base, away from it, or mostly across the field.
  function wayOf(from, to) {
    var dy = num(from.y) ? to.y - from.y : 0, dx = num(from.x) ? Math.abs(to.x - from.x) : 0;
    return dy >= 3 && dy * 2 >= dx ? 'enemy_up' : dy <= -3 && -dy * 2 >= dx ? 'enemy_back' : 'enemy_over';
  }
  function isFifty(spot, y) {
    var n = String(spot).replace(/^their /i, '');
    return !!n && n.charAt(0) !== '@' && (/50$/.test(n) || n === 'CENTER' || (num(y) && Math.abs(y) <= 7));
  }
  function sidesOf(F, list) {
    var c = { SNAKE: 0, MID: 0, DORITO: 0 }, i;
    for (i = 0; i < list.length; i++) c[sideOf(F, list[i].x)]++;
    return c;
  }
  // "one snake side, two dorito side": the end of a sentence that starts with something else ("Two enemies seen, ...").
  function sidesPhrase(c) {
    var parts = [];
    if (c.SNAKE) parts.push(words(c.SNAKE) + ' snake side');
    if (c.MID) parts.push(words(c.MID) + ' center');
    if (c.DORITO) parts.push(words(c.DORITO) + ' dorito side');
    return parts.join(', ');
  }
  // "three on two": always after a comma in a sentence that says something else first ("Link is back, three on two.").
  function matchup(c) { return words(c.us) + ' on ' + words(c.them); }
  function numbers(c) { return { us: words(c.us), them: words(c.them) }; }
  function enemyTail(pc, cc) {
    var a, b;
    if (cc.them === 0) return TAILS.none;
    if (cc.them === 1) return cc.us === 1 ? TAILS.duel : TAILS.one;
    a = sign(pc.us - pc.them); b = sign(cc.us - cc.them);
    if (a !== b) return fill(b > 0 ? TAILS.up : b < 0 ? TAILS.down : TAILS.even, numbers(cc));
    return fill(TAILS.left, numbers(cc));
  }
  function mateTail(pc, cc) {
    var a, b;
    if (cc.us === 1) return cc.them === 1 ? TAILS.duel : fill(TAILS.lastone, numbers(cc));
    a = sign(pc.us - pc.them); b = sign(cc.us - cc.them);
    if (a !== b) return fill(b > 0 ? TAILS.up : b < 0 ? TAILS.down : TAILS.even, numbers(cc));
    return fill(b > 0 ? TAILS.stillup : b < 0 ? TAILS.stilldown : TAILS.matchup, numbers(cc));
  }
  // True when the teammate who went out was the only marked teammate on that side (and you are not there either).
  function lostSide(F, cur, C, mate) {
    var side = sideOf(F, mate.x), others = 0, i, p, me = cur.me;
    for (i = 0; i < C.all.length; i++) {
      p = C.all[i];
      if (p.team !== 'us' || p.out || p === mate || !num(p.x)) continue;
      others++;
      if (sideOf(F, p.x) === side) return false;
    }
    if (isObj(me) && num(me.x) && sideOf(F, me.x) === side) return false;
    return others > 0;
  }
  function trackOf(ctx) { return isObj(ctx.track) && isObj(ctx.track.enemies) ? ctx.track.enemies : null; }
  // The one enemy that is left, if exactly one live enemy was seen in the last 10 s. Otherwise we do not know.
  function lastEnemy(F, C, ctx, now) {
    var hit = null, n = 0, i, p, id, e, t = trackOf(ctx);
    for (i = 0; i < C.all.length; i++) { p = C.all[i]; if (p.team === 'them' && live(p, now) && hasPos(p)) { n++; hit = p; } }
    if (t) for (id in t) {
      e = t[id];
      if (isObj(e) && !e.out && !C.by[id] && num(e.lastAt) && now - e.lastAt < RULES.MARK_MS && now - e.lastAt > -RULES.SKEW_MS && hasPos(e)) { n++; hit = e; }
    }
    return n === 1 ? placeOf(F, hit, true) : null;
  }
  // Who has not been seen for 20 s: what the HUD says (ctx.lost), else Jarvis' memory (ctx.track), else the marks.
  function lostSet(cur, ctx, now) {
    var out = {}, k, e, t = trackOf(ctx), all, i;
    if (isObj(ctx.lost)) { for (k in ctx.lost) if (ctx.lost[k]) out[k] = true; return out; }
    if (t) { for (k in t) { e = t[k]; if (isObj(e) && !e.out && num(e.lastAt) && now - e.lastAt >= RULES.LOST_MS) out[k] = true; } return out; }
    all = roster(cur).all;
    for (i = 0; i < all.length; i++) {
      e = all[i];
      if (e.team === 'them' && !e.out && num(e.seenAt) && e.seenAt > 0 && now - e.seenAt >= RULES.LOST_MS) out[String(e.id)] = true;
    }
    return out;
  }
  // What is known about one enemy, from the marks and from Jarvis' memory together.
  function enemyInfo(F, C, ctx, id, now) {
    var t = trackOf(ctx), e = t && isObj(t[id]) ? t[id] : null, p = C.by[id], last = null, pos, pinned;
    if (p && p.team !== 'them') p = null;
    if (!e && !p) return null;
    if (e && num(e.lastAt)) last = e.lastAt;
    pos = e;
    if (p && num(p.seenAt) && p.seenAt > 0 && (last == null || p.seenAt >= last)) { last = p.seenAt; pos = p; }
    if (!pos) pos = p;
    pinned = !!((e && num(e.pinnedUntil) && e.pinnedUntil > now) || (p && num(p.pinnedAt) && Math.abs(now - p.pinnedAt) < RULES.PIN_MS));
    return { id: id, out: !!((e && e.out) || (p && p.out)), pinned: pinned, age: last == null ? null : now - last, pl: placeOf(F, pos, true) };
  }
  // "Twenty seconds.": the real age, rounded down to five seconds, as a sentence of its own. Old or guessed info always
  // carries its age; when nobody knows how old it is, the sentence is left out.
  function ageSentence(age) {
    var s;
    if (age == null) return '';
    s = Math.floor(age / 5000) * 5;
    return s >= 60 ? 'Over a minute.' : words(Math.max(s, 5)) + ' seconds.';
  }
  function enemySlots(pl, extra) {
    var s = { enemy: pl.say, ENEMY: pl.show }, k;
    if (extra) for (k in extra) s[k] = extra[k];
    return s;
  }

  // ---------- VOICE.pickVoice: the clearest English voice on this device ----------
  // It can only choose among the voices the device has. It cannot make a bad voice good.
  var VOICE_GOOD = [[/premium/, 40], [/enhanced/, 36], [/natural/, 34], [/neural/, 30], [/\bsiri\b/, 30],
    [/google us english/, 28], [/\bsamantha\b/, 26], [/\bdaniel\b/, 26], [/\balex\b/, 26], [/\baaron\b/, 24], [/\bevan\b/, 24],
    [/google uk english/, 22], [/\b(ava|allison|nathan|zoe|joelle|noelle|nicky|tom|susan)\b/, 14]];
  var VOICE_NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox)\b/;
  var VOICE_POOR = /\b(fred|junior|kathy|princess|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b|compact|e-?speak|robot/;
  function voiceScore(v) {
    var n, lang, s, i;
    if (!isObj(v)) return -Infinity;
    n = String(v.name || '').toLowerCase(); lang = String(v.lang || '').replace(/_/g, '-').toLowerCase();
    if (lang.indexOf('en-us') === 0) s = 100; else if (lang.indexOf('en-gb') === 0) s = 90;
    else if (lang === 'en') s = 70; else if (lang.indexOf('en-') === 0) s = 60;
    else if (!lang && /english/.test(n)) s = 50; else return -Infinity;                 // not English: never
    if (VOICE_NOVELTY.test(n)) return -Infinity;                                         // joke and whisper voices: never
    for (i = 0; i < VOICE_GOOD.length; i++) if (VOICE_GOOD[i][0].test(n)) s += VOICE_GOOD[i][1];
    if (VOICE_POOR.test(n)) s -= 30;
    if (v.localService === true) s += 6; else if (v.localService === false) s -= 2;     // a voice on the device does not need the network
    if (/network/.test(n)) s -= 8;
    if (v['default'] === true) s += 3;
    return s;
  }
  function pickVoice(voices) {
    var best = null, bs = -Infinity, i, s;
    if (!voices || !voices.length) return null;
    for (i = 0; i < voices.length; i++) { s = voiceScore(voices[i]); if (s > bs) { bs = s; best = voices[i]; } }
    return best;
  }

  // ---------- the engines: an injected speak(), the browser's speechSynthesis, or none ----------
  function engineFor(v, o) {
    var synth, Utt, eng, doc;
    if (typeof o.speak === 'function') {
      return { kind: 'injected', poll: null, wake: null,
        // speak(text, opts) may call opts.onend() when it has finished, or return how many milliseconds it will take
        speak: function (line, done) {
          return o.speak(line.text, { rate: v.rate, pitch: v.pitch, volume: v.volume, voice: v.voice, pri: line.pri, line: line, onend: done, onerror: done });
        },
        cancel: function () { if (typeof o.cancel === 'function') { try { o.cancel(); } catch (_) {} } } };
    }
    synth = o.synth || (root && root.speechSynthesis) || null;
    Utt = o.Utterance || (root && root.SpeechSynthesisUtterance) || null;
    if (!synth || !Utt) {   // nothing to speak with: the lines still pass through at a speaking pace, so the lens text keeps time
      return { kind: 'none', poll: null, wake: null, cancel: function () {}, speak: function (line) { return estMs(line.text, v.rate); } };
    }
    eng = { kind: 'synth', u: null, plain: false };
    function choose() {     // the voice list is often empty at first and arrives later
      var best = null;
      if (eng.plain) return;
      try { best = pickVoice(synth.getVoices ? synth.getVoices() : []); } catch (_) {}
      if (best) v.voice = best;
    }
    choose();
    try {
      if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', choose);
      else synth.onvoiceschanged = choose;
    } catch (_) {}
    eng.speak = function (line, done, cur) {
      var u;
      if (!v.voice) choose();
      u = new Utt(line.text);
      u.rate = Math.max(0.5, Math.min(1.5, Number(v.rate) || RULES.RATE));
      u.pitch = Math.max(0, Math.min(2, num(v.pitch) ? v.pitch : RULES.PITCH));
      u.volume = Math.max(0, Math.min(1, num(v.volume) ? v.volume : RULES.VOLUME));
      u.lang = 'en-US';
      if (v.voice) {
        try { u.voice = v.voice; u.lang = String(v.voice.lang || 'en-US').replace(/_/g, '-'); }
        catch (_) { v.voice = null; eng.plain = true; }      // this engine will not take the voice: stay with its own from now on
      }
      u.onend = done;
      u.onerror = function (ev) {
        if (ev && ev.error && ev.error !== 'interrupted' && ev.error !== 'canceled') { v.errors++; v.lastError = 'speech: ' + ev.error; }
        done();
      };
      eng.u = u;            // keep hold of it: some browsers drop an utterance nobody refers to, and its "end" never comes
      try { if (synth.paused && typeof synth.resume === 'function') synth.resume(); } catch (_) {}
      synth.speak(u);       // may throw: the caller catches it
    };
    eng.cancel = function () { try { synth.cancel(); } catch (_) {} eng.u = null; };
    // Some engines never send "end". If the engine was seen speaking this line and is idle now, the line is over.
    eng.poll = function (cur, now) {
      var sp;
      try { sp = synth.speaking; if (typeof sp !== 'boolean') return null; if (sp || synth.pending === true) { cur.busy = true; return null; } } catch (_) { return null; }
      return cur.busy && now - cur.startedAt > 400 ? 'done' : null;
    };
    eng.wake = function () { try { if (typeof synth.resume === 'function') synth.resume(); } catch (_) {} };
    doc = o.doc || (root && root.document) || null;
    try {   // the page was hidden and is back: a paused engine is resumed, a line that died in the dark is let go
      if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('visibilitychange', function () { if (!doc.hidden) v.wake(); });
    } catch (_) {}
    return eng;
  }

  // ---------- the voice ----------
  function Voice(o) {
    o = isObj(o) ? o : {};
    this.mode = 'full';
    this.last = null;                 // the last line spoken
    this.speaking = false;            // true while a line is being spoken (the HUD can ignore its own microphone then)
    this.rate = RULES.RATE; this.pitch = RULES.PITCH; this.volume = RULES.VOLUME;
    this.voice = null;                // the speechSynthesis voice in use (null = the device default)
    this.errors = 0; this.lastError = '';
    this._now = typeof o.now === 'function' ? o.now : function () { return Date.now(); };
    this._rnd = typeof o.random === 'function' ? o.random : Math.random;
    this._q = []; this._cur = null; this._endAt = -Infinity; this._tacAt = -Infinity;
    this._spoken = {}; this._heard = {}; this._seq = 0; this._tok = 0;
    this._mem = memory();
    this._eng = engineFor(this, o);
    this.engine = this._eng.kind;     // 'synth' (speechSynthesis), 'injected' (your speak()), or 'none': this device cannot speak
  }
  // What update() remembers between calls: what he has been told, so that only changes are said.
  function memory() {
    return { variant: {}, lostSaid: {}, lostAt: {}, lostAnyAt: -Infinity, held: {}, timeSaid: {}, lane: null, shotSaid: null,
      meAt: -Infinity, stirAt: -Infinity, streak: 0, killAt: -Infinity, rem: null, seq: 0, online: false, linkDown: false, linkSaid: false, woke: false, graceUntil: -Infinity,
      spotterOn: false, spotterSaid: true };
  }

  // Which variant of a line: at random, but never the one used last time.
  Voice.prototype._pick = function (id, n) {
    var last = this._mem.variant[id], i;
    if (n <= 1) i = 0;
    else if (last == null || last >= n) i = Math.floor(this._rnd() * n);
    else { i = Math.floor(this._rnd() * (n - 1)); if (i >= last) i++; }
    if (!(i >= 0 && i < n)) i = last == null ? 0 : (last + 1) % n;
    this._mem.variant[id] = i;
    return i;
  };
  // A Line: { text, show, pri, key, ttlMs } as in the SPEC, plus id and variant (which row and wording of LINES it is),
  // slots (what filled it in), auto (it came from update(), not from the HUD: silent mode drops it), and where it
  // applies: place (the bunker it is about), about (the enemy it is about), sides (how many enemies it reports, by
  // side), holdMs (do not start it before this long after it was queued).
  Voice.prototype._make = function (id, slots, key, more) {
    var L = LINES[id], i, text, line, k;
    if (!L || !L.say || !L.say.length) return null;
    i = this._pick(id, L.say.length);
    text = sentence(fill(L.say[i], slots));
    if (!text) return null;
    line = { id: id, variant: i, text: text, show: fit(fill(L.show || '', slots)), pri: L.pri, key: key || id, ttlMs: L.ttl, auto: true, slots: slots };
    if (more) for (k in more) line[k] = more[k];
    return line;
  };
  // A line of update() is about to be spoken. If the wording it was given is the one he heard last for this line (the
  // ones picked in between were dropped or merged, so he never heard them), it is given another wording now.
  Voice.prototype._reword = function (line) {
    var L = line.auto && line.id ? LINES[line.id] : null, i;
    if (!L || !isObj(line.slots)) return;
    if (L.say.length > 1 && this._heard[line.id] === line.variant) {
      this._mem.variant[line.id] = line.variant;
      i = this._pick(line.id, L.say.length);
      line.text = sentence(fill(L.say[i], line.slots)) || line.text;
      line.variant = i;
    }
    this._heard[line.id] = line.variant;
  };
  Voice.prototype._dangerWaiting = function () {
    var i;
    if (this._cur && this._cur.line.pri === 0) return true;
    for (i = 0; i < this._q.length; i++) if (this._q[i].line.pri === 0) return true;
    return false;
  };

  // What is worth saying about the change prev -> cur. Returns at most two lines, most urgent first; speaks nothing.
  // It never throws: a state it cannot read gives no lines.
  Voice.prototype.update = function (prev, cur, ctx) {
    try { return this._update(prev, cur, isObj(ctx) ? ctx : {}); }
    catch (err) { this.errors++; this.lastError = String(err && err.stack ? err.stack : err); return []; }
  };

  Voice.prototype._update = function (prev, cur, ctx) {
    var self = this, m = this._mem, mode = modeOf(this.mode);
    var now = num(ctx.now) ? ctx.now : this._now();
    var F = ctx.F || (root && root.FIELD) || null;
    var cands = [], order = 0;
    // Advice that rests on the map's shapes (an open lane, the bunker to take, "lane closed"). On a field whose map was never
    // measured (ctx.mapped === false) it is said as what the map says: the *_map line. mapped true or not given: as before.
    function geo(id) { return ctx.mapped === false && LINES[id + '_map'] ? id + '_map' : id; }
    // A candidate line. rank orders lines of the same priority; commit runs only if the line is really returned.
    function add(id, rank, slots, key, commit, more) {
      if (LINES[id]) cands.push({ id: id, pri: LINES[id].pri, rank: rank, n: order++, slots: slots || {}, key: key, commit: commit || null, more: more || null });
    }
    function finish() {
      var lines = [], k, c, line;
      if (mode === 'silent') return lines;
      cands.sort(function (a, b) { return (a.pri - b.pri) || (a.rank - b.rank) || (a.n - b.n); });
      for (k = 0; k < cands.length && lines.length < RULES.MAX_PER_UPDATE; k++) {
        c = cands[k];
        if (c.pri === 3 && mode !== 'full') continue;        // no hype outside full mode
        line = self._make(c.id, c.slots, c.key, c.more);
        if (!line) continue;
        lines.push(line);
        if (c.commit) c.commit();
      }
      return lines;
    }
    var okCur = isObj(cur), okPrev = isObj(prev);
    if (m.woke) { m.woke = false; m.graceUntil = now + RULES.WAKE_GRACE_MS; }   // the page was hidden: its last message is old, that is not a lost link yet

    // ---- the link. No state (or ctx.offline) means the lens shows NO SIGNAL. ----
    if (!okCur || ctx.offline === true) {
      if (ctx.offline === false) { m.online = false; return []; }        // linked, but this room has no game yet
      if (m.online || okPrev) m.linkDown = true;
      m.online = false;
      if (m.linkDown && !m.linkSaid && now >= m.graceUntil) add('link_lost', 0, {}, 'link:lost', function () { m.linkSaid = true; });
      return finish();
    }
    var cc = counts(cur), pc = okPrev ? counts(prev) : null;
    var resync = !okPrev || m.linkDown;      // HUD just opened, or back from NO SIGNAL: learn the state, announce none of it
    m.linkDown = false; m.online = true;
    if (m.linkSaid && this._retract(null, 'link_lost') > 0) m.linkSaid = false;   // "link lost" had not been said yet and the link is back: neither line is needed
    if (m.linkSaid) add('link_back', 0, { matchup: cc ? matchup(cc) : '', COUNT: cc ? cc.us + ' V ' + cc.them : '' }, 'link:back', function () { m.linkSaid = false; });
    var ep = pointId(cur), pp = okPrev ? pointId(prev) : 0;
    if (!resync && !(ep === pp || (ep > 0 && pp > 0 && Math.abs(ep - pp) < RULES.JITTER_MS))) {   // another point: nothing of the old one carries over
      resync = true;
      if (ep > 0 && now - ep < RULES.POINT_FRESH_MS && now - ep > -RULES.SKEW_MS) {
        add('point_start', 4, { matchup: cc ? matchup(cc) : '', COUNT: cc ? cc.us + ' V ' + cc.them : '' }, 'point:start');
      }
    }
    if (!resync && pc && cc && (cc.us - pc.us > 1 || cc.them - pc.them > 1 || (cc.us > pc.us && cc.them > pc.them))) resync = true;   // the counts were reset
    if (resync) {                            // what was still waiting to be said is about a game that is not this one any more
      this._retract(null, null);
      this._baseline(cur, ctx, now);
      return finish();
    }

    var P = roster(prev), C = roster(cur), th = isObj(ctx.threat) ? ctx.threat : null;
    var meK = meKey(cur), i, p, q, pl, key, slots, one, side;
    if (meK !== meKey(prev)) m.meAt = m.stirAt = now;

    // ---- 1. eliminations, with the new count ----
    var outThem = [], outUs = [];
    for (i = 0; i < C.all.length; i++) {
      p = C.all[i];
      if (!p.out) continue;
      q = P.by[p.id];
      if (q ? !q.out : (num(p.outAt) && Math.abs(now - p.outAt) < RULES.SHOT_MS)) {
        (p.team === 'them' ? outThem : outUs).push(p);
        if (p.team === 'them' && hasPos(p)) {                              // that bunker is empty now: nothing still waiting about it is true any more
          key = keyOf(F, p);
          delete m.held[key];
          this._retract(key, null);
        }
      }
    }
    var dThem = pc && cc ? pc.them - cc.them : 0, dUs = pc && cc ? pc.us - cc.us : 0;
    var nThem = Math.max(dThem, outThem.length), nUs = Math.max(dUs, outUs.length);
    if (nThem > 0) {
      one = nThem === 1 && outThem.length === 1 && num(outThem[0].x);      // one marked enemy: we know where
      slots = { where: one ? SIDES[sideOf(F, outThem[0].x)].where : '', count: cc && dThem > 0 ? enemyTail(pc, cc) : '',
        COUNT: cc && dThem > 0 ? cc.them + ' LEFT' : '', n: words(nThem), N: nThem };
      add(nThem > 1 ? 'enemies_down' : one ? 'enemy_down' : 'enemy_counted', 0, slots, 'down:them:' + (++m.seq));
      m.streak = now - m.killAt <= RULES.STREAK_MS ? m.streak + nThem : nThem;
      m.killAt = now;
      // the hype that goes with it: the biggest thing that is true, and only one
      if (cc && dThem > 0 && cc.them === 0) {
        add('hype_point_won', 0, {}, 'hype:won');
        if (mode !== 'full') add('point_won', 2, {}, 'point:won');
      } else if (cc && dThem > 0 && cc.them === 1) {
        pl = lastEnemy(F, C, ctx, now);
        if (pl) { add('hype_last_enemy', 0, enemySlots(pl), 'hype:last', null, { place: pl.key }); if (mode !== 'full') add('last_enemy', 8, enemySlots(pl), 'last:them', null, { place: pl.key }); }
        else add('hype_last_enemy_blind', 0, {}, 'hype:last');
      } else if (m.streak >= 3) add('hype_run', 0, { n: words(m.streak), N: m.streak }, 'hype:run');
      else if (m.streak === 2) add('hype_streak', 0, {}, 'hype:streak');
      else add('hype_kill', 0, {}, 'hype:kill');
    }
    if (nUs > 0) {
      if (cc && dUs > 0 && cc.us === 0) add('point_lost', 2, {}, 'point:lost');
      else {
        one = nUs === 1 && outUs.length === 1 && num(outUs[0].x);
        side = one ? SIDES[sideOf(F, outUs[0].x)] : null;
        one = !!side && (!cc || cc.us > 1) && lostSide(F, cur, C, outUs[0]);   // nobody of ours is left on that side
        slots = { where: side && !one ? side.where : '', open: one ? side.open : '',
          count: cc && dUs > 0 ? mateTail(pc, cc) : '', COUNT: cc && dUs > 0 ? cc.us + ' V ' + cc.them : '', n: words(nUs), N: nUs };
        add(nUs === 1 ? 'mate_down' : 'mates_down', 1, slots, 'down:us:' + (++m.seq));
        if (cc && dUs > 0 && cc.us === 1 && cc.them > 0) add('hype_last_alive', 0, {}, 'hype:alone');
      }
    }
    if (pc && cc && nThem === 0 && nUs === 0 && ((dThem === -1 && dUs === 0) || (dUs === -1 && dThem === 0))) {
      add('count_fix', 3, { us: words(cc.us), them: words(cc.them), COUNT: cc.us + ' V ' + cc.them }, 'fix:' + (++m.seq));
    }

    // ---- 2. danger: a shot at you, an open lane on you and the cover to take ----
    var alarm = th ? threatPlace(F, th.alarm, true) : null, cover = th ? threatPlace(F, th.cover, false) : null;
    var lanes = th && Array.isArray(th.lanes) ? th.lanes.length : 0;
    var hot = {}, sh = cur.shot, psh = prev.shot, mark, heard, L, set;
    var shotNow = isObj(sh) && num(sh.at) && Math.abs(now - sh.at) < RULES.SHOT_MS;
    function laneSet(spot, id) { return function () { m.lane = { spot: spot, me: meK, id: id, activeAt: now }; }; }
    function shotSet(spot, id, lane, covered) { return function () { m.shotSaid = { spot: spot, at: now, cover: covered }; if (lane) laneSet(spot, id)(); }; }
    function coverSet(then) { return function () { if (m.shotSaid) m.shotSaid.cover = true; if (then) then(); }; }
    if (shotNow && (!isObj(psh) || psh.id !== sh.id || !(Math.abs(sh.at - psh.at) < RULES.JITTER_MS))) {
      m.stirAt = now;
      p = sh.id != null ? C.by[sh.id] : null;
      if (!p) add('shot_unknown', 0, {}, 'shot:?');
      else if (p.team === 'them' && !p.out && p.src !== 'call') {       // a shot he called out himself is not told back to him
        pl = placeOf(F, p, true);
        hot[pl.key] = true;
        one = !!(alarm && alarm.key === pl.key);
        add(one && cover ? geo('shot_cover') : 'shot', 0, enemySlots(pl, cover ? { cover: cover.say, COVER: cover.show } : null),
          'shot:' + pl.key, shotSet(pl.key, p.id, one, one && !!cover), { place: pl.key });
      }
    }
    if (now - m.meAt >= RULES.SETTLE_MS) {
      L = m.lane;
      if (alarm) {
        slots = enemySlots(alarm, cover ? { cover: cover.say, COVER: cover.show } : null);
        if (L && L.spot === alarm.key && L.me === meK && now - L.activeAt <= RULES.LANE_MEMORY_MS) {
          L.activeAt = now;                                              // the lane he was told about, still there
          // ...but the shot call of a moment ago went out before the lanes were worked out: the instruction follows it
          if (cover && !hot[alarm.key] && m.shotSaid && m.shotSaid.spot === alarm.key && !m.shotSaid.cover && now - m.shotSaid.at <= RULES.SHOT_MS) {
            add(geo('cover_go'), 2, slots, 'cover:' + cover.key, coverSet(null), { place: alarm.key });
          }
        } else if (!hot[alarm.key]) {
          mark = alarmMark(F, C, th.alarm, alarm.key);
          heard = !!mark && mark.src === 'call';
          set = laneSet(alarm.key, mark ? mark.id : null);
          if ((m.shotSaid && m.shotSaid.spot === alarm.key && now - m.shotSaid.at <= RULES.SHOT_MS) ||
              (heard && shotNow && String(sh.id) === String(mark.id))) {
            // he already knows who is shooting at him: only the instruction is new
            if (cover) add(geo('cover_go'), 2, slots, 'cover:' + cover.key, coverSet(set), { place: alarm.key }); else set();
          } else {
            add(geo(heard ? (cover ? 'lane_heard_cover' : 'lane_heard') : (cover ? 'lane_cover' : 'lane_open')), 1, slots, 'lane:' + alarm.key, set, { place: alarm.key });
            hot[alarm.key] = true;
          }
        }
      } else if (L) {
        q = L.id != null ? C.by[L.id] : null;
        if (q && q.out) m.lane = null;                                   // the elimination call says it
        else if (th && lanes === 0 && (L.me !== meK || (q && live(q, now) && hasPos(q) && keyOf(F, q) !== L.spot))) {
          add(geo('lane_clear'), 1, {}, 'lane:clear', function () { m.lane = null; });
        } else if (now - L.activeAt > RULES.LANE_MEMORY_MS) m.lane = null;
      }
    }

    // ---- 3. enemies seen, moved, seen again (only fresh reports by the spotter or the camera) ----
    var sweep = num(cur.uavUntil) && cur.uavUntil > now && !(Math.abs(cur.uavUntil - prev.uavUntil) < RULES.JITTER_MS);
    var fresh = [], moved = null, found = null, wasLost, wasHeld, from, age, known = [];
    for (i = 0; i < C.all.length; i++) {
      p = C.all[i];
      if (p.team !== 'them' || !live(p, now) || !hasPos(p)) continue;    // nothing is said about a mark older than 10 s
      known.push(p);
      q = P.by[p.id];
      key = keyOf(F, p);
      wasHeld = now - m.held[key] < RULES.LOST_MAX_MS;                   // was an enemy already known at this place (under any id)?
      m.held[key] = now;
      if (q && q.out) continue;                                          // an "out" taken back: the count correction says it
      from = q ? keyOf(F, q) : key;
      age = q ? p.seenAt - (num(q.seenAt) ? q.seenAt : 0) : Infinity;    // how much later than the sighting we knew
      if (from === key && age < RULES.JITTER_MS) continue;               // no new report about this player (the same sighting, re-timed by the server)
      wasLost = unlose(m, p.id, key, now);                               // had Jarvis just asked about this player or this place by name?
      if (this._retract(key, 'enemy_lost') + this._retract(null, 'enemy_lost', String(p.id)) > 0) wasLost = false;   // that line was still waiting: it is taken back, he never heard it
      if (from !== key || age >= RULES.SHOT_MS) m.stirAt = now;          // the lanes have to be worked out again
      if (from !== key) delete m.held[from];                             // he left the old place: a mark there later is news
      if (p.src === 'call' || hot[key]) continue;                        // his own callout (the confirmation said it), or a danger line of this update names the place
      if (from !== key) { if (!moved) moved = { p: p, pl: placeOf(F, p, true), how: wayOf(q, p) }; }
      else if (wasLost) { if (!found) found = placeOf(F, p, true); }
      else if (!q && !wasHeld) fresh.push({ p: p, pl: placeOf(F, p, true) });
    }
    if (moved) {
      add(isFifty(moved.pl.key, moved.p.y) ? 'enemy_fifty' : moved.how, 5,
        enemySlots(moved.pl, { fifty: moved.pl.bare, FIFTY: moved.pl.show.replace(/^THEIR /, '') }), 'moved:' + moved.p.id + ':' + moved.pl.key, null, { place: moved.pl.key, holdMs: RULES.SETTLE_MS });
    }
    if (fresh.length === 1) {
      pl = fresh[0].pl;
      if (isFifty(pl.key, fresh[0].p.y)) add('enemy_fifty', 6, enemySlots(pl, { fifty: pl.bare, FIFTY: pl.show.replace(/^THEIR /, '') }), 'seen:' + pl.key, null, { place: pl.key, holdMs: RULES.SETTLE_MS });
      else add('enemy_seen', 6, enemySlots(pl), 'seen:' + pl.key, null, { place: pl.key, holdMs: RULES.SETTLE_MS, sides: sidesOf(F, [fresh[0].p]) });
    } else if (fresh.length > 1) {
      side = sidesOf(F, fresh.map(function (f) { return f.p; }));
      add('enemies_seen', 6, { n: words(fresh.length), N: fresh.length, sides: sidesPhrase(side) }, 'seen:many:' + (++m.seq), null, { holdMs: RULES.SETTLE_MS, sides: side });
    }
    if (sweep) {
      if (known.length) add('uav', 7, { n: words(known.length), N: known.length, sides: sidesPhrase(sidesOf(F, known)) }, 'uav');
      else add('uav_none', 7, {}, 'uav');
    } else if (found) add('enemy_found', 9, enemySlots(found), 'found:' + found.key, null, { place: found.key, holdMs: RULES.SETTLE_MS });

    // ---- 4. the clock ----
    var rem = remaining(cur, now), T;
    if (rem != null && m.rem != null && m.rem >= rem && m.rem - rem < 5000 && !(cc && (cc.them === 0 || cc.us === 0))) {
      for (i = 0; i < TIME_CALLS.length; i++) {
        T = TIME_CALLS[i];
        if (m.rem > T.ms && rem <= T.ms && !m.timeSaid[T.ms]) {
          m.timeSaid[T.ms] = true;
          add(T.ms ? 'time_left' : 'point_time', 11, { time: T.say, TIME: T.show }, 'time:' + T.ms);
        }
      }
    }
    m.rem = rem;

    // ---- 5. no eyes on an enemy for 20 s: once per enemy, one at a time, never while danger is waiting ----
    var lostNow = lostSet(cur, ctx, now), id, info, group = [], danger = false;
    age = null;
    for (id in m.lostSaid) if (!lostNow[id]) delete m.lostSaid[id];
    for (i = 0; i < cands.length; i++) if (cands[i].pri === 0) danger = true;
    if (!danger && !this._dangerWaiting() && now - m.stirAt >= RULES.SETTLE_MS && !(cc && cc.them === 0) && now - m.lostAnyAt >= RULES.LOST_SPACING_MS) {
      for (id in lostNow) {
        if (m.lostSaid[id] || now - m.lostAt[id] < RULES.LOST_MS) continue;
        info = enemyInfo(F, C, ctx, id, now);
        if (!info || info.out || info.pinned || (info.age != null && info.age > RULES.LOST_MAX_MS)) continue;
        if (now - m.lostAt['@' + info.pl.key] < RULES.LOST_MS || held(F, C, info.pl.key, id, now)) {
          m.lostSaid[id] = { told: false, key: info.pl.key };            // that place was just asked about, or a fresher mark holds it
          continue;
        }
        group.push(info);
        if (info.age != null && (age == null || info.age < age)) age = info.age;
      }
      function lostSet2(list) {
        return function () {
          var j;
          for (j = 0; j < list.length; j++) {
            m.lostSaid[list[j].id] = { told: list.length === 1, key: list[j].pl.key, at: now };
            m.lostAt[list[j].id] = m.lostAt['@' + list[j].pl.key] = now;
          }
          m.lostAnyAt = now;
        };
      }
      if (group.length === 1) {
        add('enemy_lost', 3, enemySlots(group[0].pl, { age: ageSentence(age) }), 'lost:' + group[0].id, lostSet2(group),
          { place: group[0].pl.key, about: String(group[0].id) });
      } else if (group.length > 1) {
        add('enemies_lost', 3, { n: words(group.length), N: group.length, age: ageSentence(age) }, 'lost:many:' + (++m.seq), lostSet2(group));
      }
    }

    // ---- 6. the spotter ----
    if (ctx.spotterOn === true) {
      m.spotterOn = true;
      if (m.spotterSaid === false) add('spotter_back', 10, {}, 'spotter:back', function () { m.spotterSaid = true; });
    } else if (ctx.spotterOn === false && m.spotterOn && m.spotterSaid !== false) {
      add('spotter_gone', 2, {}, 'spotter:gone', function () { m.spotterSaid = false; m.spotterOn = false; });
    }
    return finish();
  };

  // The state as it is when the HUD opens, the link returns or a new point begins: taken as known, not as news.
  Voice.prototype._baseline = function (cur, ctx, now) {
    var m = this._mem, lost = lostSet(cur, ctx, now), F = ctx.F || (root && root.FIELD) || null, C = roster(cur), k, info, p;
    m.lane = null; m.shotSaid = null; m.meAt = m.stirAt = -Infinity;
    m.streak = 0; m.killAt = -Infinity;
    m.timeSaid = {}; m.rem = remaining(cur, now);
    m.lostSaid = {}; m.lostAt = {}; m.held = {};
    for (k in lost) {                        // already unseen when we joined: not news
      info = enemyInfo(F, C, ctx, k, now);
      m.lostSaid[k] = { told: false, key: info ? info.pl.key : '' };
    }
    for (k = 0; k < C.all.length; k++) {     // the bunkers that hold an enemy as we join: known, not news
      p = C.all[k];
      if (p.team === 'them' && !p.out && hasPos(p) && num(p.seenAt)) m.held[keyOf(F, p)] = p.seenAt;
    }
    if (ctx.spotterOn === true) m.spotterOn = true;
  };

  // The mark behind an open-lane alarm (to know whether it was seen or only heard).
  function alarmMark(F, C, raw, key) {
    var best = null, i, p;
    if (isObj(raw) && raw.id != null && C.by[raw.id]) return C.by[raw.id];
    for (i = 0; i < C.all.length; i++) {
      p = C.all[i];
      if (p.team !== 'them' || p.out || !hasPos(p) || keyOf(F, p) !== key) continue;
      if (!best || (p.seenAt || 0) > (best.seenAt || 0)) best = p;
    }
    return best;
  }
  // Is another, fresher enemy mark at this place? Then nobody has lost sight of whoever is there.
  function held(F, C, key, self, now) {
    var i, p;
    for (i = 0; i < C.all.length; i++) {
      p = C.all[i];
      if (p.team === 'them' && String(p.id) !== String(self) && !p.out && hasPos(p) && num(p.seenAt) && now - p.seenAt < RULES.LOST_MS && keyOf(F, p) === key) return true;
    }
    return false;
  }
  // A player (or a place) is reported again: forget that it was lost. True if Jarvis asked about it by name a moment ago.
  function unlose(m, id, key, now) {
    var told = false, k;
    for (k in m.lostSaid) {
      if (k !== String(id) && m.lostSaid[k].key !== key) continue;
      if (m.lostSaid[k].told && now - m.lostSaid[k].at <= RULES.FOUND_MS) told = true;
      delete m.lostSaid[k];
    }
    return told;
  }

  // ---------- the speaking queue ----------
  Voice.prototype._push = function (e) {
    var q = this._q, i = q.length;
    while (i > 0 && (q[i - 1].line.pri > e.line.pri || (q[i - 1].line.pri === e.line.pri && q[i - 1].seq > e.seq))) i--;
    q.splice(i, 0, e);
  };
  // Take back lines of update() that are still waiting: those about a bunker, or of one kind, or about one enemy.
  // (A line is dropped when it is stale; it is also dropped when it has stopped being true.)
  Voice.prototype._retract = function (place, id, about) {
    var q = this._q, n = 0, i, l;
    for (i = q.length - 1; i >= 0; i--) {
      l = q[i].line;
      if (l.auto && (place == null || l.place === place) && (id == null || l.id === id) && (about == null || l.about === about)) { q.splice(i, 1); n++; }
    }
    return n;
  };
  // Queue a line: a Line from update(), or plain text (a callout confirmation, an answer). Returns false if it was dropped.
  Voice.prototype.say = function (x, pri) {
    var now = this._now(), again = x != null && x === this.last, q = this._q, seq = null, line, k, at;
    if (typeof x === 'string') line = { text: x };
    else if (isObj(x)) { line = {}; for (k in x) if (Object.prototype.hasOwnProperty.call(x, k)) line[k] = x[k]; }
    else return false;
    line.text = sentence(line.text);
    if (!line.text) return false;
    line.pri = priOf(pri != null ? pri : line.pri);
    line.ttlMs = num(line.ttlMs) && line.ttlMs > 0 ? line.ttlMs : TTL[line.pri];
    line.key = line.key == null || line.key === '' ? null : String(line.key);
    if (line.show != null) line.show = fit(line.show);
    if (!allowed(line, modeOf(this.mode))) return false;
    if (line.key && !again) {
      if (this._cur && this._cur.line.key === line.key) return false;                    // being said right now
      at = this._spoken[line.key];
      if (at != null && now - at < RULES.SAME_KEY_MS) return false;                      // said a moment ago
      for (k = 0; k < q.length; k++) if (q[k].line.key === line.key) { seq = q[k].seq; q.splice(k, 1); break; }   // the newer wording takes the place of the one still waiting
    }
    if (line.auto && isObj(line.sides)) {                      // "enemy seen" while another one still waits: one line for both, by side
      for (k = 0; k < q.length; k++) if (q[k].line.auto && isObj(q[k].line.sides)) {
        at = { SNAKE: (q[k].line.sides.SNAKE || 0) + (line.sides.SNAKE || 0), MID: (q[k].line.sides.MID || 0) + (line.sides.MID || 0), DORITO: (q[k].line.sides.DORITO || 0) + (line.sides.DORITO || 0) };
        seq = at.SNAKE + at.MID + at.DORITO;
        line = this._make('enemies_seen', { n: words(seq), N: seq, sides: sidesPhrase(at) }, 'seen:many:' + q[k].seq, { holdMs: line.holdMs, sides: at });
        if (!line) return false;
        q[k].line = line; q[k].at = now;
        return true;
      }
    }
    if (line.pri === 0 && line.place != null) {                // a danger line names the bunker: the news about the same bunker that still waits is in it
      for (k = q.length - 1; k >= 0; k--) if (q[k].line.auto && q[k].line.pri >= 2 && q[k].line.place === line.place) q.splice(k, 1);
    }
    this._push({ line: line, at: now, seq: seq == null ? this._seq++ : seq, force: again });
    if (q.length > MAX_QUEUE) q.length = MAX_QUEUE;
    return true;
  };
  // "Jarvis, repeat": the last line again, whatever the 8 s rule says.
  Voice.prototype.repeat = function () { return this.last ? this.say(this.last, Math.min(this.last.pri, 1)) : false; };

  Voice.prototype._end = function (tok, now) {
    if (this._cur && this._cur.tok === tok) { this._cur = null; this.speaking = false; this._endAt = now; }
  };
  Voice.prototype._start = function (e, now) {
    var self = this, line = e.line, tok = ++this._tok, k, ret;
    var c = { line: line, entry: e, tok: tok, startedAt: now, natural: false, busy: false, deadline: 0 };   // deadline: if the engine never says "done", the queue moves on then
    for (k in this._spoken) if (now - this._spoken[k] >= RULES.SAME_KEY_MS) delete this._spoken[k];
    this._reword(line);
    c.deadline = now + estMs(line.text, this.rate) * 2 + 1500;
    this._cur = c; this.speaking = true;
    if (line.key) this._spoken[line.key] = now;
    try { ret = this._eng.speak(line, function () { self._end(tok, self._now()); }, c); }
    catch (err) {                                                     // speak() can throw: drop the line, keep the queue alive
      this.errors++; this.lastError = String(err);
      if (this._cur === c) { this._cur = null; this.speaking = false; }
      this._endAt = now;
      if (line.key) delete this._spoken[line.key];
      return null;
    }
    if (num(ret) && ret >= 0 && this._cur === c) { c.deadline = now + ret; c.natural = true; }
    if (line.pri <= 1) this._tacAt = now;
    this.last = line;
    return line;
  };
  // Stop the line being spoken because something more urgent is waiting. Hype is gone; anything else comes back if still fresh.
  Voice.prototype._cut = function (now) {
    var c = this._cur, by = this._q[0].line;
    this._eng.cancel();
    this._cur = null; this.speaking = false; this._endAt = now;
    if (c.line.key) delete this._spoken[c.line.key];
    if (c.line.pri < 3 && !(c.line.auto && c.line.pri === 2 && by.place != null && by.place === c.line.place)) this._push(c.entry);   // (news about the bunker the danger line names is in the danger line)
  };
  // What tick() does before it speaks: let go of a line that is over or has stalled, drop what is stale or not allowed.
  Voice.prototype._settle = function (now) {
    var mode = modeOf(this.mode), q = this._q, c = this._cur, i;
    if (c) {
      if (this._eng.poll && this._eng.poll(c, now) === 'done') this._end(c.tok, now);
      else if (now >= c.deadline) { if (!c.natural) this._eng.cancel(); this._end(c.tok, now); }
      else if (!allowed(c.line, mode)) { this._eng.cancel(); this._end(c.tok, now); }
    }
    for (i = q.length - 1; i >= 0; i--) if (now - q[i].at > q[i].line.ttlMs || !allowed(q[i].line, mode)) q.splice(i, 1);
  };
  // Call every frame. Speaks the next due line (and returns it), or returns null.
  Voice.prototype.tick = function () {
    var now = this._now(), q = this._q, e, at, i = 0, started = null;
    this._settle(now);
    if (this._cur && q.length && cuts(q[0].line.pri, this._cur.line.pri)) this._cut(now);     // danger cuts into anything, an IGL line into hype
    if (this._cur || now - this._endAt < RULES.GAP_MS) return null;                           // one line at a time, with a clear gap
    while (i < q.length) {
      e = q[i];
      if (now - e.at < (e.line.holdMs > 0 ? e.line.holdMs : 0)) { i++; continue; }            // held a moment (a danger line about the same bunker may be on its way)
      q.splice(i, 1);
      at = e.line.key ? this._spoken[e.line.key] : null;
      if (at != null && !e.force && now - at < RULES.SAME_KEY_MS) continue;                   // the same news, said a moment ago
      if (e.line.pri === 3 && this._tacAt > e.at) continue;                                   // a tactical line came in between: the moment for hype has passed
      started = this._start(e, now);
      break;
    }
    return started;
  };
  // The page was hidden and is back (called by itself with speechSynthesis; call it from the HUD with an injected speak()).
  Voice.prototype.wake = function () {
    if (this._eng.wake) this._eng.wake();
    this._mem.woke = true;
    this._settle(this._now());
  };
  // Silence now: stop the line being spoken and forget what was waiting (leaving the HUD, a new game).
  Voice.prototype.stop = function () {
    this._q.length = 0;
    if (this._cur) { this._eng.cancel(); this._cur = null; this.speaking = false; this._endAt = this._now(); }
  };

  // A new session of the HUD: silence, and forget the game. The next update() is a first load again.
  Voice.prototype.reset = function () {
    var variant = this._mem.variant;
    this.stop();
    this._mem = memory(); this._mem.variant = variant;      // the wordings keep rotating across sessions
    this._spoken = {}; this._tacAt = -Infinity;
  };

  var VOICE = {
    version: '0.4.0',
    create: function (opts) { return new Voice(opts); },
    pickVoice: pickVoice,
    LINES: LINES, TAILS: TAILS, SIDES: SIDES, RULES: RULES, TTL: TTL,
    words: words, clean: sentence, fit: fit, estMs: estMs
  };
  if (typeof module === 'object' && module && module.exports) module.exports = VOICE;
  if (root) root.VOICE = VOICE;
})();
