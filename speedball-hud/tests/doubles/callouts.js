// TEST DOUBLE: a small stand-in for public/callouts.js with the shapes of SPEC.md. Used only by the HUD checks.
/* It understands a handful of exact phrases, enough to drive every path of the HUD:
     "snake fifty" · "enemy dorito two" · "snake fifty pinned"      -> an enemy on THEIR side
     "shot from snake two" · "snake two is shooting"                -> that enemy is shooting at me
     "snake fifty down" · "one down" · "mate down"                  -> eliminations
     "snake two moved to snake fifty" · "mate in dorito one"        -> a move, a teammate
     "i'm in dorito two" · "three on two"                           -> me, the head count
     "jarvis who's left / am i open / where do i go / count / time / repeat"
     "jarvis quiet / tactical / full / ring / field / new point / undo / switch sides" ("switch sides" also without "jarvis")
     "jarvis" alone (wake: true), then the question within 6 s if the HUD passes ctx.wakeAt back"
   Anything else is kind 'none'. The real module is far more tolerant; this one is only predictable. */
(function () {
  'use strict';
  var NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
  function norm(t) { return String(t == null ? '' : t).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function n(w) { return /^\d+$/.test(w) ? Number(w) : (Object.prototype.hasOwnProperty.call(NUM, w) ? NUM[w] : null); }
  function sp(F, name) { return F && F.speakName ? F.speakName(String(name)) : String(name).toLowerCase(); }

  // Every way a bunker of one side can be said: "snake fifty", "snake 50", "s50", "dorito two", "center", "home".
  function spots(F, side) {
    var out = [];
    ((F && F.SPOTS) || []).forEach(function (s) {
      if (s.side !== side) return;
      var bare = s.name.replace(/^their /, ''), said = norm(sp(F, bare));
      out.push({ key: said, s: s }); out.push({ key: norm(bare), s: s });
      out.push({ key: said.replace(/\bfifty\b/, '50').replace(/\bone\b/, '1').replace(/\btwo\b/, '2').replace(/\bthree\b/, '3'), s: s });
    });
    return out;
  }
  function find(text, F, side) {       // the bunker this text names exactly, or null
    var list = spots(F, side), i;
    text = String(text).replace(/^their /, '');
    for (i = 0; i < list.length; i++) if (list[i].key && list[i].key === text) return list[i].s;
    return null;
  }

  function none(h) { return { kind: 'none', events: [], heard: h, say: '', show: '', confidence: 0 }; }
  function ev(h, events, say, show) { return { kind: 'event', events: events, heard: h, say: say, show: String(show).toUpperCase().slice(0, 28), confidence: 0.9 }; }
  function q(h, question) { return { kind: 'question', question: question, heard: h, say: '', show: '', confidence: 0.9 }; }
  function c(h, command, say, show) { return { kind: 'command', command: command, heard: h, say: say, show: show, confidence: 0.9 }; }

  function parse(text, ctx) {
    var h = norm(text), F = ctx && ctx.F, m, r, s, s2, a, b;
    if (!h || !F) return none(h);
    if (h === 'jarvis') { r = none(h); r.wake = true; return r; }                      // the wake word alone: the question may follow
    if (ctx.wakeAt && ctx.now - ctx.wakeAt < 6000 && !/^(?:hey |ok |okay )?jarvis\b/.test(h)) h = 'jarvis ' + h;
    m = /^(?:hey |ok |okay )?jarvis\b ?(.*)$/.exec(h);
    if (m) {                                             // questions and commands need the wake word
      r = m[1];
      if (/\b(?:who'?s|who is|who) left\b|\bwhere are they\b/.test(r)) return q(h, 'who');
      if (/\bam i open\b/.test(r)) return q(h, 'open');
      if (/\bwhere (?:do|should) i go\b|\bwhat now\b/.test(r)) return q(h, 'go');
      if (/\bcount\b|\bhow many\b/.test(r)) return q(h, 'count');
      if (/\btime\b/.test(r)) return q(h, 'time');
      if (/\brepeat\b|\bsay again\b/.test(r)) return q(h, 'repeat');
      if (/\bquiet\b|\bsilence\b/.test(r)) return c(h, 'quiet', 'Going quiet.', 'QUIET');
      if (/\btactical\b/.test(r)) return c(h, 'tactical', 'Tactical.', 'TACTICAL');
      if (/\bfull\b/.test(r)) return c(h, 'full', 'Full voice.', 'FULL VOICE');
      if (/\bring\b/.test(r)) return c(h, 'ring', 'Ring view.', 'RING VIEW');
      if (/\bfield\b/.test(r)) return c(h, 'field', 'Field view.', 'FIELD VIEW');
      if (/\bnew point\b/.test(r)) return c(h, 'newpoint', 'New point.', 'NEW POINT');
      if (/\bundo\b|\bscratch that\b/.test(r)) return c(h, 'undo', 'Undone.', 'UNDONE');
      if (/\b(?:switch|swap|change) sides?\b|\bflip\b/.test(r)) return c(h, 'flip', 'Switching sides.', 'SWITCH SIDES');
      return none(h);
    }
    // "switch sides" without the wake word: also a command here (the real module may or may not do this). The HUD
    // takes it only between points; mid-point it needs "Jarvis".
    if (/^(?:switch|swap|change) sides?$/.test(h)) return c(h, 'flip', 'Switching sides.', 'SWITCH SIDES');
    m = /^(?:i'?m|i am) (?:in|at|on) (.+)$/.exec(h);
    if (m) { s = find(m[1], F, 'us'); return s ? ev(h, [{ t: 'me', spot: s.name, x: s.x, y: s.y }], 'You, ' + sp(F, s.name) + '.', 'YOU · ' + s.name) : none(h); }
    m = /^(\w+) (?:on|v|vs|versus) (\w+)$/.exec(h);
    if (m) { a = n(m[1]); b = n(m[2]); return a != null && b != null ? ev(h, [{ t: 'count', us: a, them: b }], a + ' on ' + b + '.', a + ' V ' + b) : none(h); }
    if (/^(?:mate|teammate) down$|^we lost one$/.test(h)) return ev(h, [{ t: 'out', team: 'us', spot: null }], 'Teammate down.', 'TEAMMATE DOWN');
    m = /^(?:mate|teammate) (?:in|at|on) (.+)$/.exec(h);
    if (m) { s = find(m[1], F, 'us'); return s ? ev(h, [{ t: 'mate', spot: s.name, x: s.x, y: s.y }], 'Teammate, ' + sp(F, s.name) + '.', 'MATE · ' + s.name) : none(h); }
    m = /^(?:i'?m )?(?:getting )?(?:shot|pinned|hit) from (.+)$/.exec(h) || /^(.+?) (?:is )?shooting(?: at me)?$/.exec(h);
    if (m) { s = find(m[1], F, 'them'); return s ? ev(h, [{ t: 'shot', spot: s.name, x: s.x, y: s.y }], sp(F, s.name) + '. Shooting at you.', 'SHOT FROM · ' + s.name) : none(h); }
    m = /^(.+?) (?:is )?(?:down|out)$/.exec(h);
    if (m) {
      if (/^(?:one|enemy)$/.test(m[1])) return ev(h, [{ t: 'out', team: 'them', spot: null }], 'Enemy down.', 'ENEMY DOWN');
      s = find(m[1], F, 'them');
      return s ? ev(h, [{ t: 'out', team: 'them', spot: s.name }], 'Enemy down, ' + sp(F, s.name) + '.', 'DOWN · ' + s.name) : none(h);
    }
    m = /^(?:(.+?) )?moved to (.+)$/.exec(h);
    if (m) {
      s = find(m[2], F, 'them'); s2 = m[1] ? find(m[1], F, 'them') : null;
      if (!s || (m[1] && !s2)) return none(h);
      return ev(h, [{ t: 'move', spot: s.name, x: s.x, y: s.y, from: s2 ? s2.name : undefined }], 'Moved, ' + sp(F, s.name) + '.', 'MOVED · ' + s.name);
    }
    m = /^(.+?) (?:is )?pinned$/.exec(h);
    if (m) { s = find(m[1], F, 'them'); return s ? ev(h, [{ t: 'enemy', spot: s.name, x: s.x, y: s.y, pinned: true }], 'Pinned, ' + sp(F, s.name) + '.', 'PINNED · ' + s.name) : none(h); }
    m = /^(?:enemy |one at |one in )?(.+)$/.exec(h);     // a bare bunker name means an enemy on THEIR side
    s = m ? find(m[1], F, 'them') : null;
    return s ? ev(h, [{ t: 'enemy', spot: s.name, x: s.x, y: s.y }], 'Enemy, ' + sp(F, s.name) + '.', 'ENEMY · ' + s.name) : none(h);
  }

  var seq = 0;
  function copy(o) { var r = {}, k; for (k in o) r[k] = o[k]; return r; }
  function liveAt(players, team, e, now) {               // where is the live mark of this team at this spot? -1 if none
    for (var i = 0; i < players.length; i++) {
      var p = players[i];
      if (!p || p.team !== team || p.out || !(now - (p.seenAt || 0) < 10000)) continue;
      if ((e.spot && p.spot === e.spot) || (typeof e.x === 'number' && Math.abs(p.x - e.x) < 1.5 && Math.abs(p.y - e.y) < 1.5)) return i;
    }
    return -1;
  }
  // Pure: never changes its input. New marks get src 'call' and an id that starts with 'c'.
  function apply(state, events, now) {
    var s = copy(state || {}), players = s.players = Array.isArray(s.players) ? s.players.slice() : [];
    function mark(team, e, extra) {
      var i = liveAt(players, team, e, now), p = i >= 0 ? copy(players[i]) : { id: 'c' + (++seq) + '-' + (Math.abs(Math.round(now)) % 100000), team: team }, k;
      p.x = e.x; p.y = e.y; p.spot = e.spot; p.seenAt = now; p.src = 'call';
      if (extra) for (k in extra) p[k] = extra[k];
      if (i >= 0) players[i] = p; else players.push(p);
      return p;
    }
    (events || []).forEach(function (e) {
      var i, p, team;
      if (!e) return;
      if (e.t === 'enemy') mark('them', e, e.pinned ? { pinnedAt: now } : null);
      else if (e.t === 'mate') mark('us', e);
      else if (e.t === 'shot') { p = mark('them', e); s.shot = { id: p.id, at: now }; }
      else if (e.t === 'move') {
        i = e.from ? liveAt(players, 'them', { spot: e.from }, now) : -1;
        if (i >= 0) { p = copy(players[i]); p.x = e.x; p.y = e.y; p.spot = e.spot; p.seenAt = now; p.src = 'call'; players[i] = p; }
        else mark('them', e);
      } else if (e.t === 'out') {
        team = e.team === 'us' ? 'us' : 'them';
        i = e.spot ? liveAt(players, team, { spot: e.spot }, now) : -1;
        if (i >= 0) { p = copy(players[i]); p.out = true; p.outAt = now; players[i] = p; }
        if (s.alive && typeof s.alive[team] === 'number') { s.alive = copy(s.alive); s.alive[team] = Math.max(0, s.alive[team] - 1); }
      } else if (e.t === 'me') s.me = { x: e.x, y: e.y, spot: e.spot };
      else if (e.t === 'count') {
        s.alive = copy(s.alive || {});
        if (typeof e.us === 'number') s.alive.us = e.us;
        if (typeof e.them === 'number') s.alive.them = e.them;
      }
    });
    return s;
  }

  // Takes one applied callout back out of a state that may have moved on since (the real module has this beyond SPEC.md;
  // set CALLOUTS.undo = null to stand in for a module without it). Marks the callout added go, marks it changed go back
  // to what they were, the count, your bunker and the shot go back if they are still as the callout left them.
  function undo(state, before, after) {
    var s = copy(state || {}), ps = Array.isArray(s.players) ? s.players.slice() : [], bi = {}, i, q, when = function (p) { return p.out ? p.outAt : p.seenAt; };
    before = before || {}; after = after || {};
    (before.players || []).forEach(function (p) { if (p) bi[p.id] = p; });
    (after.players || []).forEach(function (p) {
      if (!p || bi[p.id] === p) return;
      for (i = 0; i < ps.length; i++) {
        q = ps[i];
        if (q && (q.id === p.id || (q.team === p.team && Math.abs(q.x - p.x) < 1.5 && Math.abs(q.y - p.y) < 1.5 && Math.abs(when(q) - when(p)) < 4000))) { if (bi[p.id]) ps[i] = bi[p.id]; else ps.splice(i, 1); break; }
      }
    });
    s.players = ps;
    if (after.alive !== before.alive && s.alive) {
      if (!before.alive) delete s.alive;
      else { s.alive = copy(s.alive); ['us', 'them'].forEach(function (k) { if (typeof s.alive[k] === 'number' && after.alive && typeof after.alive[k] === 'number') s.alive[k] = Math.max(0, s.alive[k] - (after.alive[k] - before.alive[k])); }); }
    }
    if (after.me !== before.me && s.me && after.me && s.me.x === after.me.x && s.me.y === after.me.y) { if (before.me) s.me = before.me; else delete s.me; }
    if (after.shot !== before.shot && s.shot && after.shot && s.shot.at === after.shot.at) s.shot = before.shot || null;
    return s;
  }

  // Jarvis' memory of enemies: the last known spot of each, kept for two minutes. Pure.
  function track(tr, state, now) {
    var out = { enemies: {} }, k, e, ps = state && Array.isArray(state.players) ? state.players : [];
    if (tr && tr.enemies) for (k in tr.enemies) { e = tr.enemies[k]; if (now - e.lastAt < 120000) out.enemies[k] = e; }
    ps.forEach(function (p) {
      if (!p || p.team !== 'them' || p.id == null || typeof p.x !== 'number' || typeof p.seenAt !== 'number') return;
      var old = out.enemies[p.id];
      if (old && old.lastAt === p.seenAt && old.out === !!p.out) return;
      out.enemies[p.id] = { spot: p.spot || '', x: p.x, y: p.y, lastAt: p.seenAt, src: p.src || 'spot', pinnedUntil: p.pinnedAt ? p.pinnedAt + 20000 : 0, out: !!p.out };
    });
    return out;
  }

  function answer(question, c2) {
    var F = c2.F, st = c2.state || {}, now = c2.now, tr = (c2.track && c2.track.enemies) || {}, a = st.alive, parts = [], k, e, sec;
    var th = c2.threat || { lanes: [], alarm: null, cover: null }, known = a && typeof a.them === 'number';
    if (question === 'count') return known ? { say: a.us + ' on ' + a.them + '.', show: a.us + ' V ' + a.them } : { say: 'Count unknown.', show: 'COUNT UNKNOWN' };
    if (question === 'who') {
      for (k in tr) { e = tr[k]; if (!e.out) parts.push(sp(F, e.spot || 'open field') + ', ' + Math.max(0, Math.round((now - e.lastAt) / 1000)) + ' seconds ago'); }
      return { say: (known ? a.them + ' left. ' : '') + (parts.length ? parts.join('. ') + '.' : 'No one located.'), show: (known ? a.them + ' LEFT · ' : '') + parts.length + ' KNOWN' };
    }
    if (question === 'open') {
      return th.alarm ? { say: 'Yes. ' + sp(F, th.alarm) + ' has a lane on you.' + (th.cover ? ' Cover, ' + sp(F, th.cover) + '.' : ''), show: 'OPEN · ' + String(th.alarm).toUpperCase() }
        : { say: 'No known lane on you.', show: 'NO KNOWN LANE' };
    }
    if (question === 'go') {
      return th.cover ? { say: 'From what we know, move to ' + sp(F, th.cover) + '.', show: 'GO · ' + String(th.cover).toUpperCase() }
        : { say: 'From what we know, hold.', show: 'HOLD' };
    }
    if (question === 'time') {
      if (!st.point || !(st.point.startedAt > 0)) return { say: 'No clock running.', show: 'NO CLOCK' };
      sec = Math.max(0, Math.ceil((st.point.lengthSec * 1000 - (now - st.point.startedAt)) / 1000));
      return { say: sec + ' seconds left.', show: sec + ' S LEFT' };
    }
    return { say: '', show: '' };
  }

  // Phrases to prime a speech recogniser for this field: the wake word, this field's bunkers as they are said, a few commands.
  function vocabulary(F) {
    var out = ['jarvis'];
    ((F && F.SPOTS) || []).forEach(function (s) { var w = norm(sp(F, s.name)); if (s.side === 'us' && w && out.indexOf(w) < 0) out.push(w); });
    return out.concat(["who's left", 'am i open', 'switch sides', 'new point', 'undo']).slice(0, 100);
  }

  var CALLOUTS = { parse: parse, apply: apply, track: track, answer: answer, undo: undo, vocabulary: vocabulary, double: true };
  if (typeof module === 'object' && module && module.exports) module.exports = CALLOUTS;
  if (typeof window !== 'undefined') window.CALLOUTS = CALLOUTS;
})();
