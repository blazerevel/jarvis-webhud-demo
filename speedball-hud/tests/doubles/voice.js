// TEST DOUBLE: a small stand-in for public/voice.js with the shapes of SPEC.md. Used only by the HUD checks.
/* It says a few fixed lines, keeps one line at a time with a gap, and writes down everything the HUD hands it
   (VOICE.__log), so the checks can see exactly what the HUD passed and what was spoken. The real module decides
   far more; this one is only predictable. Lines last as long as their length says (150 ms + 25 ms a letter), not as long as a real voice. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : null;
  var log = { creates: 0, updates: 0, ticks: 0, lastCtx: null, lastPrev: undefined, lastCur: undefined, queued: [], spoken: [] };
  var GAP_MS = 350, SAME_KEY_MS = 8000;
  function line(text, show, pri, key) { var l = { text: text, pri: pri, key: key, ttlMs: 5000, auto: true }; if (show) l.show = show; return l; }
  function placeName(F, p) {
    var name = typeof p.spot === 'string' && p.spot ? p.spot : ((F && F.nearestSpot && (F.nearestSpot(p.x, p.y, 12) || {}).name) || 'open field');
    return { say: F && F.speakName ? F.speakName(name) : name, show: String(name).toUpperCase() };
  }

  function Voice(o) {
    o = o || {}; log.creates++;
    this.mode = 'full'; this.last = null; this.speaking = false;
    this._speak = typeof o.speak === 'function' ? o.speak : null;
    this._now = typeof o.now === 'function' ? o.now : function () { return Date.now(); };
    this._q = []; this._endAt = -1e15; this._keys = {}; this._off = false; this._lost = {}; this._seen = false;
  }
  // What is worth saying about the change prev -> cur. It never speaks.
  Voice.prototype.update = function (prev, cur, ctx) {
    var out = [], F = ctx && ctx.F, a, b, sh, p, i, id, pl;
    log.updates++; log.lastCtx = ctx; log.lastPrev = prev; log.lastCur = cur;
    if (VOICE.failUpdate) throw new Error('voice double: planted failure');
    if (!cur || (ctx && ctx.offline === true)) {
      if (!this._off && this._seen) out.push(line('No signal.', 'LINK LOST', 0, 'link:lost'));
      this._off = true; return out;
    }
    if (this._off) { this._off = false; if (this._seen) out.push(line('Link back.', 'LINK BACK', 0, 'link:back')); }
    this._seen = true;
    if (!prev) return out;                                // the first look: taken as known, not as news
    sh = cur.shot;
    if (sh && typeof sh.at === 'number' && (!prev.shot || prev.shot.at !== sh.at)) {
      for (i = 0, p = null; i < (cur.players || []).length; i++) if (cur.players[i] && cur.players[i].id === sh.id) p = cur.players[i];
      if (p && p.src !== 'call') { pl = placeName(F, p); out.push(line(pl.say + '. Shooting at you.', 'INCOMING · ' + pl.show, 0, 'shot:' + sh.at)); }
    }
    a = prev.alive; b = cur.alive;
    if (a && b && b.them < a.them) out.push(line('Enemy down. ' + b.them + ' left.', 'ENEMY DOWN', 2, 'down:them:' + b.them));
    if (a && b && b.us < a.us) out.push(line('Teammate down.', '', 1, 'down:us:' + b.us));
    if (a && b && b.them < a.them && b.them === 1) out.push(line('One left. Finish it.', '', 3, 'hype:last'));
    if (ctx && ctx.lost) for (id in ctx.lost) if (ctx.lost[id] && !this._lost[id]) { this._lost[id] = 1; out.push(line('No eyes on one of them for twenty seconds.', 'NO EYES 20S', 1, 'lost:' + id)); }
    return out;
  };
  // Queue a line (a Line from update, or plain text for a confirmation or an answer).
  Voice.prototype.say = function (x, pri) {
    var l = {}, k, now = this._now(), at;
    if (typeof x === 'string') l.text = x; else if (x && typeof x === 'object') { for (k in x) l[k] = x[k]; } else return false;
    l.text = String(l.text || '').trim(); if (!l.text) return false;
    l.pri = pri != null ? pri : (l.pri != null ? l.pri : 1);
    if (!(l.ttlMs > 0)) l.ttlMs = 5000;
    if (this.mode === 'silent' && l.auto) return false;   // silent: nothing by itself, but it still answers
    if (l.pri === 3 && this.mode !== 'full') return false;  // hype only in full
    at = l.key != null ? this._keys[l.key] : null;
    if (at != null && now - at < SAME_KEY_MS && x !== this.last) return false;
    log.queued.push(l.text);
    this._q.push({ l: l, at: now });
    this._q.sort(function (m, n2) { return (m.l.pri - n2.l.pri) || (m.at - n2.at); });
    return true;
  };
  // Call every frame: speaks the next due line, drops stale ones.
  Voice.prototype.tick = function () {
    var now = this._now(), e, u, ms;
    log.ticks++;
    if (this.speaking && now >= this._endAt) this.speaking = false;
    if (this.speaking || now - this._endAt < GAP_MS) return null;
    while (this._q.length) {
      e = this._q.shift();
      if (now - e.at > e.l.ttlMs) continue;
      ms = 150 + 25 * e.l.text.length;
      if (e.l.key != null) this._keys[e.l.key] = now;
      if (this._speak) this._speak(e.l.text, { pri: e.l.pri, line: e.l });
      else if (root && root.speechSynthesis && root.SpeechSynthesisUtterance) {
        try { u = new root.SpeechSynthesisUtterance(e.l.text); u.rate = 0.95; root.speechSynthesis.speak(u); } catch (_) {}
      }
      this.last = e.l; this.speaking = true; this._endAt = now + ms;
      log.spoken.push(e.l.text);
      return e.l;
    }
    return null;
  };

  var VOICE = {
    create: function (o) { return new Voice(o); },
    pickVoice: function (voices) { var i; for (i = 0; voices && i < voices.length; i++) if (/^en/i.test(voices[i].lang || '')) return voices[i]; return (voices && voices[0]) || null; },
    double: true, failUpdate: false, __log: log
  };
  if (typeof module === 'object' && module && module.exports) module.exports = VOICE;
  if (root) root.VOICE = VOICE;
})();
