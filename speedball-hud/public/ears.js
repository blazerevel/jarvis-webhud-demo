/* Ears (v0.7): the HUD's own microphone -> the team server's speech-to-text -> words for the callout parser.
   For the glasses: their browser gives a microphone (getUserMedia) but no speech recognition. Works the same on a phone.

   Two parts:
   - makeCutter(opt): pure. Fed 16 kHz samples, it finds where he talks (a level well above the noise it has learnt),
     keeps 0.3 s from before he started, and hands out the utterance in pieces while he is still talking, so most of
     it is uploaded before he stops. Ends 0.45 s after he stops, or at 6 s. Too short (< 0.25 s) is dropped.
   - start(opt): the browser glue. Microphone -> 16 kHz -> cutter -> POST /ears (μ-law, 16 KB/s while he talks, nothing
     while he does not) -> opt.onText(words). opt.muted() true while Jarvis speaks: nothing new is started then.
   Loads in a browser as window.EARS and in Node via require() (the cutter and the μ-law encoder only). */
(function (root) {
  'use strict';
  var RATE = 16000, FRAME = 320;                       // 20 ms frames

  function makeCutter(opt) {
    opt = opt || {};
    var c = { onDb: opt.onDb || 10, offDb: opt.offDb || 6, floorDb: opt.floorDb || -50, startFrames: opt.startFrames || 3,
      preMs: opt.preMs || 300, hangMs: opt.hangMs || 450, maxMs: opt.maxMs || 6000, minMs: opt.minMs || 250, pieceMs: opt.pieceMs || 300 };
    var floor = -60, pend = new Float32Array(0), pre = [], preMax = Math.round(c.preMs / 20), cur = null, quiet = 0, loud = 0, out = [];
    var hangF = Math.round(c.hangMs / 20), maxF = Math.round(c.maxMs / 20), minF = Math.round(c.minMs / 20), pieceF = Math.round(c.pieceMs / 20);
    // v0.7.2: gunfire. A shot is loud but has no pitch; his voice does. Frames are only counted as him when they are
    // loud AND pitched (or within 0.2 s of a pitched frame: "s", "t"), so pops neither start an utterance nor keep one
    // running. opt.voicing === false gives the v0.7 cutter back. voiceMin: 0.7 (pitch strength 0..1).
    var useV = opt.voicing !== false, vMin = opt.voiceMin || 0.7, vHold = opt.voiceHold || 10, prevF = new Float32Array(FRAME), lastV = -999, fN = 0, recent = [];
    function pitched(f) {          // normalised autocorrelation over 40 ms at lags 2.5..12.5 ms (80..400 Hz)
      var x = new Float32Array(2 * FRAME), i, L, a, b, ab, best = 0, m = 0;
      x.set(prevF); x.set(f, FRAME); for (i = 0; i < x.length; i++) m += x[i]; m /= x.length;
      for (i = 0; i < x.length; i++) x[i] -= m;
      for (L = 40; L < 200; L += 2) {
        a = 0; b = 0; ab = 0;
        for (i = 0; i + L < x.length; i += 2) { a += x[i] * x[i]; b += x[i + L] * x[i + L]; ab += x[i] * x[i + L]; }
        if (ab > 0 && a > 0 && b > 0) { ab = ab / Math.sqrt(a * b); if (ab > best) best = ab; }
      }
      return best;
    }
    function dbOf(f) { var s = 0, i; for (i = 0; i < f.length; i++) s += f[i] * f[i]; return 10 * Math.log10(s / f.length + 1e-12); }
    function emit(end) {
      if (!cur) return;
      var n = 0, i, buf; for (i = 0; i < cur.buf.length; i++) n += cur.buf[i].length;
      buf = new Float32Array(n); n = 0; for (i = 0; i < cur.buf.length; i++) { buf.set(cur.buf[i], n); n += cur.buf[i].length; }
      out.push({ seq: cur.seq++, end: !!end, samples: buf, id: cur.id, frames: cur.frames, db: cur.pk == null ? null : Math.round(cur.pk * 10) / 10 });   // db (flow v0.7): the loudest 20 ms of the utterance so far
      cur.buf = []; cur.since = 0;
    }
    var nId = 0;
    var learn = [], learnF = Math.round((opt.learnMs || 500) / 20), dbs = [];
    function frame(f, muted) {
      var db = dbOf(f), speech, v = false;
      fN++; if (useV) { v = pitched(f); v = v >= vMin; if (v) lastV = fN; prevF = new Float32Array(f); }
      // first 0.5 s: only learn the noise level (the median), start nothing
      if (learn) { learn.push(db); pre.push(f); if (pre.length > preMax) pre.shift();
        if (learn.length >= learnF) { floor = learn.slice().sort(function (a, b) { return a - b; })[learn.length >> 1]; learn = null; } return; }
      // then: follows quiet stretches down fast and up slowly (4 dB a second), never learnt from speech
      if (!cur) floor = db < floor ? floor + (db - floor) * 0.3 : Math.min(db, floor + 0.08);
      speech = db > Math.max(floor + (cur ? c.offDb : c.onDb), c.floorDb);
      if (useV) { recent.push(speech && v); if (recent.length > 4) recent.shift(); speech = speech && fN - lastV <= vHold; }
      if (cur) dbs.push(db);
      if (!cur) {
        pre.push(f); if (pre.length > preMax) pre.shift();
        loud = speech && !muted ? loud + 1 : 0;
        if (loud >= c.startFrames && (!useV || recent.filter(Boolean).length >= 2)) { cur = { id: ++nId, seq: 0, buf: pre.slice(), frames: pre.length, since: pre.length, voiced: loud }; pre = []; quiet = 0; }
        return;
      }
      cur.buf.push(f); cur.frames++; cur.since++;
      if (speech) { quiet = 0; cur.voiced++; if (cur.pk == null || db > cur.pk) cur.pk = db; } else quiet++;
      if (quiet >= hangF || cur.frames >= maxF) {
        // ran the full 6 s: the noise itself probably got louder (a crowd, wind). Re-learn from the quieter half.
        if (cur.frames >= maxF) floor = Math.max(floor, dbs.slice().sort(function (a, b) { return a - b; })[dbs.length >> 2]);
        dbs = [];
        if (cur.voiced < minF && cur.seq === 0) { cur = null; loud = 0; return; }       // a click or a cough: dropped unsent
        emit(true); cur = null; loud = 0; return;
      }
      if (cur.since >= pieceF && cur.voiced >= minF) emit(false);
    }
    return {
      push: function (samples, muted) {
        var all = new Float32Array(pend.length + samples.length), i;
        all.set(pend); all.set(samples, pend.length);
        for (i = 0; i + FRAME <= all.length; i += FRAME) frame(all.subarray(i, i + FRAME), muted);
        pend = all.slice(i);
        var o = out; out = []; return o;
      },
      cancel: function () { cur = null; loud = 0; pre = []; dbs = []; recent = []; },
      // push to talk let go: what he said so far goes out now as the end of the utterance (if it was speech at all)
      flush: function () { var o; if (cur && (cur.voiced >= minF || cur.seq > 0)) emit(true); cur = null; loud = 0; dbs = []; o = out; out = []; return o; },
      talking: function () { return !!cur; },
      floor: function () { return floor; }
    };
  }

  // 16-bit linear -> 8-bit μ-law (G.711), from floats in -1..1
  function mulaw(samples) {
    var out = new Uint8Array(samples.length), i, x, sign, e, m;
    for (i = 0; i < samples.length; i++) {
      x = Math.max(-1, Math.min(1, samples[i])) * 32767 | 0;
      sign = x < 0 ? 0x80 : 0; if (x < 0) x = -x; if (x > 32635) x = 32635; x += 0x84;
      e = 7; while (e > 0 && !(x & (1 << (e + 7)))) e--;
      m = (x >> (e + 3)) & 0x0f;
      out[i] = ~(sign | (e << 4) | m) & 0xff;
    }
    return out;
  }
  // Any rate -> 16 kHz: average over each output sample's span (a cheap low-pass) .
  function makeResampler(inRate) {
    var step = inRate / RATE, pos = 0, carry = new Float32Array(0);
    return function (x) {
      var all = new Float32Array(carry.length + x.length), out = [], a, b, s, j;
      all.set(carry); all.set(x, carry.length);
      if (step === 1) { carry = new Float32Array(0); return all; }
      while (pos + step <= all.length) {
        a = Math.floor(pos); b = Math.floor(pos + step); s = 0;
        for (j = a; j < b; j++) s += all[j];
        out.push(b > a ? s / (b - a) : all[a]); pos += step;
      }
      a = Math.floor(pos); carry = all.slice(a); pos -= a;
      return Float32Array.from(out);
    };
  }

  // ---------- browser glue ----------
  // opt: {base: '' (server path prefix), ear: id, muted(), onText(text, meta), onState(state, detail), live}
  // state: starting | on | wait (v0.7.4, live only: the server's speech is not ready yet, or the audio stopped; it is
  //        tried again by itself) | denied | none (no microphone API) | noserver (the server has no speech) | error | off
  // opt.live (v0.7.4, the HUD): a server that is still starting, a 503, or audio that stops coming is waited out and
  // tried again (5 s, then up to 15 s apart) instead of giving up for good; an utterance whose words come back more than
  // 5 s after he stopped saying it is dropped (an old callout must not be marked as fresh); every request gives up
  // after 6 s. meta.saidAt is when he started saying it (Date.now() clock).
  var PERM = { off: 1, 'no python': 1, 'no model': 1 };                // what GET /ears says when it will never have speech
  var REQ_MS = 6000, STALE_MS = 5000, AUDIO_GAP_MS = 4000, WAITS = [5000, 5000, 10000, 15000];
  function start(opt) {
    var h = { state: 'starting', stop: stop, finish: finish, stream: null, ctx: null, node: null, src: null, sending: Promise.resolve(), lastMs: 0,
      talking: function () { return cut.talking(); }, dropped: 0, timeouts: 0, restarts: 0, checks: 0, ready: null };
    var cut = makeCutter(opt.cutter), rs = null, dead = false, base = opt.base || '', live = !!opt.live, utt = {};
    var ST = typeof root.setTimeout === 'function' ? function (f, ms) { return root.setTimeout(f, ms); } : null;
    var CT = typeof root.clearTimeout === 'function' ? function (k) { root.clearTimeout(k); } : function () {};
    var readyTimer = 0, readyN = 0, dogTimer = 0, audioAt = 0, audioOn = false, flowing = false, capturing = false, capTimer = 0, capN = 0, checking = false;
    function now() { return Date.now(); }
    function set(s, d) { if (dead && s !== 'off') return; if (h.state === s && s === 'wait' && h.detail === d) return; h.state = s; h.detail = d; try { opt.onState && opt.onState(s, d); } catch (_) {} }
    function clearTimers() { CT(readyTimer); readyTimer = 0; CT(capTimer); capTimer = 0; if (dogTimer && typeof root.clearInterval === 'function') root.clearInterval(dogTimer); dogTimer = 0; }
    function release() {
      var n = h.node, s = h.src, st = h.stream, c = h.ctx;
      h.node = h.src = h.stream = h.ctx = null; audioOn = false; flowing = false;
      for (var k in utt) if (!utt[k].endAt) { utt[k].dead = true; delete utt[k]; }   // cut off mid-word: never finished
      try { n && (n.onaudioprocess = null); } catch (_) {}
      try { n && n.disconnect(); } catch (_) {} try { s && s.disconnect(); } catch (_) {}
      try { st && st.getTracks().forEach(function (t) { t.onended = null; t.stop(); }); } catch (_) {}
      try { c && (c.onstatechange = null); c && c.close(); } catch (_) {}
    }
    function stop() { dead = true; clearTimers(); release(); set('off'); }
    // stop listening, but send what he was saying first (push to talk let go)
    function finish() {
      var pieces = cut.flush(), i;
      for (i = 0; i < pieces.length; i++) post(pieces[i]);
      h.sending.then(stop, stop);
    }
    // ready again (or for the first time): back to 'on' once the audio runs too
    function markReady() {
      h.ready = true; readyN = 0; CT(readyTimer); readyTimer = 0;
      if ((h.state === 'starting' && audioOn) || (h.state === 'wait' && flowing)) set('on');   // the audio is running too
    }
    function notReady(why) {
      h.ready = false;
      if (!live) { set('noserver', why); return; }
      set('wait', why || 'not ready');
      if (!readyTimer && ST && !dead) { readyTimer = ST(function () { readyTimer = 0; checkReady(); }, WAITS[Math.min(readyN, WAITS.length - 1)]); readyN++; }
    }
    function poke() { if (live && !dead && !checking && !readyTimer) checkReady(); }   // something failed: is the server's speech still there?
    function checkReady() {
      if (dead) return;
      h.checks++; checking = true;
      var f = timed(base + 'ears', null);
      f.then(function (r) { return r.json(); }).then(function (j) {
        checking = false;
        if (dead) return;
        if (j && j.ok) { markReady(); return; }
        var e = j && j.error ? String(j.error) : 'not ready';
        if (PERM[e]) { h.ready = false; set('noserver', e); return; }      // never: the lens falls back or says NO MIC
        notReady(e);
      }).catch(function () { checking = false; if (!dead && live) notReady('no answer'); });
    }
    // a request that gives up after 6 s (so one stalled upload cannot hold every later one back)
    function timed(url, init) {
      var ctl = null, k = 0, p;
      try { ctl = typeof root.AbortController === 'function' ? new root.AbortController() : null; } catch (_) { ctl = null; }
      if (ctl) { init = init || {}; init.signal = ctl.signal; }
      p = init ? fetch(url, init) : fetch(url);
      if (!ST) return p;
      return new Promise(function (res, rej) {
        k = ST(function () { h.timeouts++; try { ctl && ctl.abort(); } catch (_) {} rej(new Error('timeout')); }, REQ_MS);
        p.then(function (r) { CT(k); res(r); }, function (e) { CT(k); rej(e); });
      });
    }
    function post(p) {
      var url = base + 'ears?ear=' + encodeURIComponent(opt.ear + '-' + p.id) + '&seq=' + p.seq + '&end=' + (p.end ? 1 : 0) + '&enc=mulaw&rate=16000';
      var body = mulaw(p.samples), t0 = now(), u = utt[p.id];
      if (!u) {                                                   // the first piece: when he started talking (the 0.3 s kept from before it aside)
        u = utt[p.id] = { saidAt: t0 - Math.max(0, p.frames * 20 - 300), endAt: 0, dead: live && h.ready === false };
        if (u.dead) h.dropped++;
      }
      if (p.end) u.endAt = t0;
      p.capAt = t0;
      h.sending = h.sending.then(function () {
        if (dead) return;
        if (u.dead || (live && now() - p.capAt > STALE_MS)) { if (!u.dead) h.dropped++; u.dead = true; if (p.end) delete utt[p.id]; return; }   // too old to matter by now
        return timed(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: body })
          .then(function (r) {
            if (r.status === 503) { u.dead = true; notReady('not ready'); return null; }
            if (!r.ok) { u.dead = true; return null; }            // 409 out of order, 504 slow, ...: this utterance is lost
            if (live && h.ready === null) markReady();
            if (!p.end) return null;
            return r.json();
          })
          .then(function (j) {
            if (p.end) delete utt[p.id];
            if (!j || dead || u.dead) return;
            h.lastMs = now() - t0;
            if (live && now() - u.endAt > STALE_MS) { h.dropped++; return; }   // the words came back too late: not a fresh callout
            if (j.text || j.alt) try { opt.onText && opt.onText(j.text || '', { ms: h.lastMs, asrMs: j.asrMs, alt: j.alt || '', db: p.db, saidAt: u.saidAt }); } catch (_) {}   // alt: v0.7.1; db: flow v0.7 (how loud, dBFS)
          })
          .catch(function () { u.dead = true; if (p.end) delete utt[p.id]; poke(); });
      });
    }
    function feed(x) {
      if (dead) return;
      audioAt = now();
      if (!flowing) { flowing = true; capN = 0; if ((h.state === 'starting' || h.state === 'wait') && h.ready !== false) set('on'); }
      var y = rs(x), pieces = cut.push(y, !!(opt.muted && opt.muted())), i, e2 = 0;
      if (opt.onLevel) { for (i = 0; i < y.length; i++) e2 += y[i] * y[i]; try { opt.onLevel(10 * Math.log10(e2 / Math.max(1, y.length) + 1e-12)); } catch (_) {} }   // flow v0.7: check2's level meter
      for (i = 0; i < pieces.length; i++) post(pieces[i]);
    }
    // live: the audio has stopped coming (the context was suspended, the microphone stalled with no 'ended'): open it again
    function watchdog() {
      if (dead || !audioOn || capturing) return;
      if (now() - audioAt <= AUDIO_GAP_MS) return;
      try { if (h.ctx && h.ctx.state !== 'running' && h.ctx.state !== 'closed') h.ctx.resume(); } catch (_) {}
      h.restarts++; cut.cancel(); release(); set('wait', 'audio');
      capture();
    }
    function capture() {
      capturing = true;
      navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        .then(function (stream) {
          capturing = false;
          if (dead) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
          var A = root.AudioContext || root.webkitAudioContext, ctx, src, node;
          h.stream = stream; ctx = h.ctx = new A(); rs = makeResampler(ctx.sampleRate);
          src = h.src = ctx.createMediaStreamSource(stream);
          node = h.node = ctx.createScriptProcessor(4096, 1, 1);     // widest support; 4096 samples = 85 ms at 48 kHz
          node.onaudioprocess = function (e) { if (h.node === node) feed(new Float32Array(e.inputBuffer.getChannelData(0))); };
          src.connect(node); node.connect(ctx.destination);           // (outputs silence; needed for the callback to run)
          if (ctx.state === 'suspended') try { ctx.resume(); } catch (_) {}
          if (live) {
            ctx.onstatechange = function () { if (h.ctx === ctx && !dead && (ctx.state === 'suspended' || ctx.state === 'interrupted')) try { ctx.resume(); } catch (_) {} };
            audioOn = true; capN++; audioAt = now() + Math.min(capN - 1, 3) * 3000;   // the watchdog counts from now (a little longer after each restart)
          }
          if (h.state === 'starting' && (!live || h.ready !== false)) set('on');
          stream.getAudioTracks().forEach(function (t) { t.onended = function () { if (!dead && h.stream === stream) set('error', 'mic ended'); }; });
        })
        .catch(function (e) {
          capturing = false;
          var denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
          if (live && !denied && h.restarts > 0 && ST && !dead) { set('wait', 'audio'); capTimer = ST(function () { capTimer = 0; if (!dead) capture(); }, WAITS[Math.min(capN++, WAITS.length - 1)]); return; }
          set(denied ? 'denied' : 'error', e && e.name);
        });
    }
    if (!root.navigator || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { set('none'); return h; }
    checkReady();
    capture();
    if (live && typeof root.setInterval === 'function') dogTimer = root.setInterval(watchdog, 1000);
    return h;
  }

  var E = { VERSION: '0.7.4', RATE: RATE, makeCutter: makeCutter, mulaw: mulaw, makeResampler: makeResampler, start: start };
  if (typeof module !== 'undefined' && module.exports) module.exports = E;
  if (typeof window !== 'undefined') window.EARS = E;
})(typeof window !== 'undefined' ? window : this);
