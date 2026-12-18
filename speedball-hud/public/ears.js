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
  // opt: {base: '' (server path prefix), ear: id, muted(), onText(text, meta), onState(state, detail)}
  // state: starting | on | denied | none (no microphone API) | noserver (the server has no speech) | error | off
  function start(opt) {
    var h = { state: 'starting', stop: stop, finish: finish, stream: null, ctx: null, node: null, src: null, sending: Promise.resolve(), lastMs: 0, talking: function () { return cut.talking(); } };
    var cut = makeCutter(opt.cutter), rs = null, dead = false, base = opt.base || '';
    function set(s, d) { if (dead && s !== 'off') return; h.state = s; try { opt.onState && opt.onState(s, d); } catch (_) {} }
    function stop() {
      dead = true;
      try { h.node && h.node.disconnect(); } catch (_) {} try { h.src && h.src.disconnect(); } catch (_) {}
      try { h.stream && h.stream.getTracks().forEach(function (t) { t.stop(); }); } catch (_) {}
      try { h.ctx && h.ctx.close(); } catch (_) {}
      set('off');
    }
    // stop listening, but send what he was saying first (push to talk let go)
    function finish() {
      var pieces = cut.flush(), i;
      for (i = 0; i < pieces.length; i++) post(pieces[i]);
      h.sending.then(stop, stop);
    }
    function post(p) {
      var url = base + 'ears?ear=' + encodeURIComponent(opt.ear + '-' + p.id) + '&seq=' + p.seq + '&end=' + (p.end ? 1 : 0) + '&enc=mulaw&rate=16000';
      var body = mulaw(p.samples), t0 = Date.now();
      h.sending = h.sending.then(function () {
        if (dead) return;
        return fetch(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: body })
          .then(function (r) {
            if (r.status === 503) { set('noserver'); return null; }
            if (!p.end || !r.ok) return null;
            return r.json();
          })
          .then(function (j) {
            if (!j || dead) return;
            h.lastMs = Date.now() - t0;
            if (j.text || j.alt) try { opt.onText && opt.onText(j.text || '', { ms: h.lastMs, asrMs: j.asrMs, alt: j.alt || '', db: p.db }); } catch (_) {}   // alt: v0.7.1; db: flow v0.7 (how loud, dBFS)
          })
          .catch(function () {});
      });
    }
    function feed(x) {
      if (dead) return;
      var y = rs(x), pieces = cut.push(y, !!(opt.muted && opt.muted())), i, e2 = 0;
      if (opt.onLevel) { for (i = 0; i < y.length; i++) e2 += y[i] * y[i]; try { opt.onLevel(10 * Math.log10(e2 / Math.max(1, y.length) + 1e-12)); } catch (_) {} }   // flow v0.7: check2's level meter
      for (i = 0; i < pieces.length; i++) post(pieces[i]);
    }
    if (!root.navigator || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { set('none'); return h; }
    fetch(base + 'ears').then(function (r) { return r.json(); }).then(function (j) { if (!j || !j.ok) set('noserver', j && j.error); }).catch(function () {});
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then(function (stream) {
        if (dead) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
        var A = root.AudioContext || root.webkitAudioContext, ctx, src, node;
        h.stream = stream; ctx = h.ctx = new A(); rs = makeResampler(ctx.sampleRate);
        src = h.src = ctx.createMediaStreamSource(stream);
        node = h.node = ctx.createScriptProcessor(4096, 1, 1);     // widest support; 4096 samples = 85 ms at 48 kHz
        node.onaudioprocess = function (e) { feed(new Float32Array(e.inputBuffer.getChannelData(0))); };
        src.connect(node); node.connect(ctx.destination);           // (outputs silence; needed for the callback to run)
        if (ctx.state === 'suspended') ctx.resume();
        if (h.state === 'starting') set('on');
        stream.getAudioTracks().forEach(function (t) { t.onended = function () { if (!dead) set('error', 'mic ended'); }; });
      })
      .catch(function (e) { set(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'error', e && e.name); });
    return h;
  }

  var E = { VERSION: '0.7.2', RATE: RATE, makeCutter: makeCutter, mulaw: mulaw, makeResampler: makeResampler, start: start };
  if (typeof module !== 'undefined' && module.exports) module.exports = E;
  if (typeof window !== 'undefined') window.EARS = E;
})(typeof window !== 'undefined' ? window : this);
