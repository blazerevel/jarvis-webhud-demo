// Speedball HUD web demo: renderer + UI. Static: no network, no storage, no inputs that post anywhere.
(function () {
  'use strict';
  var C = window.HUDCORE;
  var FONT = 'Roboto, "Noto Sans", "DejaVu Sans", system-ui, sans-serif';
  var COL = { team: '#00E5FF', enemy: '#FF7A1A', me: '#FFFFFF', warn: '#FFC400', bunker: '#6FB9CC' };
  var SAFE = 40, W = 600, MAP_TOP = 78, MAP_BOT = 534, ME_X = 300, ME_Y = 512, MIN_GAP = 33;
  var cv = document.getElementById('hud'), ctx = cv.getContext('2d');
  var startEl = document.getElementById('start');
  var dbg = window.__hud = { frames: 0, errors: 0, lastError: '', mode: 'start', t: 0, markers: { enemy: 0, team: 0 }, ages: [], paused: false, noSignal: false, seen: {} };

  var tdemo = 0, paused = false, zoomFull = false, scale = 560, raf = 0, lastTs = 0, lastDraw = 0, lastGood = 0;
  var prev = null, voiceOn = ('speechSynthesis' in window), lastSpeak = 0, screen = 'start';

  // ---------- helpers ----------
  function txt(s, x, y, size, color, align) {      // bold text, clamped inside the safe margin, black halo
    ctx.font = '700 ' + size + 'px ' + FONT;
    var w = ctx.measureText(s).width;
    var left = align === 'center' ? x - w / 2 : (align === 'right' ? x - w : x);
    left = Math.max(SAFE, Math.min(W - SAFE - w, left));
    y = Math.max(SAFE + size * 0.8, Math.min(W - SAFE - size * 0.25, y));
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = '#000'; ctx.strokeText(s, left, y);
    ctx.fillStyle = color; ctx.fillText(s, left, y);
  }
  function poly(pts, lw, col) {
    ctx.beginPath(); pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
    ctx.closePath(); ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.lineJoin = 'round'; ctx.stroke();
  }
  function line(a, b, lw, col, dash, cap) {
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineWidth = lw; ctx.strokeStyle = col;
    ctx.setLineDash(dash || []); ctx.lineCap = cap || 'butt'; ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt';
  }
  function ring(p, r, lw, col) { ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.2832); ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.stroke(); }
  function dot(p, r, col) { ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.2832); ctx.fillStyle = col; ctx.fill(); }

  // ---------- one frame ----------
  function drawFrame(st) {
    var A = C.A, meW = C.W(st.me);
    // map scale: keep known enemies on screen (auto-zoom), or whole field on the full view
    var ax = ME_X, ay = ME_Y, ox = meW[0], oy = meW[1], target;
    if (zoomFull) { target = 380; ax = 300; ay = 318; ox = A * 0.5; oy = 0.5; }
    else {
      target = 620;
      st.enemies.forEach(function (e) {
        if (e.out) return; var w = C.W(e.pos), dx = Math.abs(w[1] - oy), dy = ox - w[0];
        if (dx > 0.01) target = Math.min(target, 245 / dx);
        if (dy > 0.01) target = Math.min(target, 400 / dy);
      });
      target = Math.max(380, target);
    }
    scale += (target - scale) * 0.2;
    function P(w) { return [ax + (w[1] - oy) * scale, ay + (w[0] - ox) * scale]; }
    function PU(u) { return P(C.W(u)); }

    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, W);
    ctx.save(); ctx.beginPath(); ctx.rect(SAFE, SAFE, W - 2 * SAFE, W - 2 * SAFE); ctx.clip();   // nothing is ever drawn in the margin
    ctx.save(); ctx.beginPath(); ctx.rect(SAFE, MAP_TOP, W - 2 * SAFE, MAP_BOT - MAP_TOP); ctx.clip();   // map stops above the bottom text line

    // bunkers: outlines only. tall 4 px, mid 3 px, low 3 px; unconfirmed = one small square
    C.bunkers.forEach(function (b) {
      if (b.conf === 'l') { var c = PU(b.c); ctx.fillStyle = COL.bunker; ctx.fillRect(c[0] - 3, c[1] - 3, 6, 6); return; }
      poly(b.p.map(PU), b.h === 'T' ? 4 : 3, COL.bunker);
    });
    // open lane (amber dashed) and cover path (cyan dotted)
    var meP = P(meW);
    if (st.lane) line(PU(st.lane.pos), meP, 4, COL.warn, [14, 10]);
    if (st.cover) {
      var cp = P(st.cover);
      line(meP, cp, 5, COL.team, [1, 11], 'round'); ring(cp, 15, 4, COL.team);
      txt('COVER', cp[0] + 22, cp[1] + 7, 20, COL.team, 'left');
    }
    // uav sweep rings from you
    if (st.uav > 0) { var ph = (Date.now() % 2000) / 2000; ring(meP, 30 + ph * 330, 3, COL.team); }
    // enemy trails
    var markers = { enemy: 0, team: 0 }, ages = [];
    var sn = dbg.seen; if (st.lane) sn.lane = 1; if (st.shot) sn.shot = 1; if (st.uav > 0) sn.uav = 1; if (st.cover) sn.cover = 1; if (st.alive === 1) sn.last = 1;
    st.enemies.forEach(function (e) { if (e.out) sn.out = 1; else if (!e.solid) sn.hollow = 1; if (e.trail.length > 1) sn.trail = 1; });
    st.enemies.forEach(function (e) {
      if (e.trail.length > 1) {
        var pts = e.trail.map(PU); ctx.beginPath(); pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
        ctx.setLineDash([3, 9]); ctx.lineCap = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = COL.enemy; ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'butt';
      }
    });
    // teammates (solid cyan, no arrows)
    st.team.forEach(function (t) { dot(PU(t), 9, COL.team); markers.team++; });
    // enemies
    st.enemies.forEach(function (e) {
      var p = PU(e.pos); markers.enemy++;
      if (e.out) { var r = 10; line([p[0] - r, p[1] - r], [p[0] + r, p[1] + r], 4, COL.me, null, 'round'); line([p[0] - r, p[1] + r], [p[0] + r, p[1] - r], 4, COL.me, null, 'round'); return; }
      if (e.solid) {
        dot(p, 12, COL.enemy);
        if (e.fresh < 0.8) ring(p, 12 + e.fresh / 0.8 * 16, 3, COL.enemy);
      } else {
        ring(p, 12, 4, COL.enemy);
        var a = Math.floor(e.age) + 1; ages.push(a);
        txt(a + 's', p[0] + 18, p[1] - 12, 20, COL.enemy, 'left');
      }
    });
    if (st.shot) { var sp = PU(st.shot.pos), k = st.shot.since % 1; ring(sp, 18 + k * 22, 4, COL.warn); }
    // you: white ring + centre dot (no facing arrow)
    ring(meP, 12 + 2 * Math.abs(Math.sin(Date.now() / 500)), 4, COL.me); dot(meP, 3.5, COL.me);   // slow pulse = proof the picture is live
    ctx.restore();   // map clip

    // top line: left warning, centre count, right event. one text line only.
    var warn = st.lane ? 'OPEN LANE' : '';
    txt(st.us + 'v' + st.alive, 300, 66, 30, '#FFFFFF', 'center');
    if (warn) txt(warn, 255, 66, 22, COL.warn, 'right');
    var rt = st.shot ? 'SHOT' : (st.uav > 0 ? 'UAV ' + Math.ceil(st.uav) : (st.alive === 0 ? 'POINT WON' : (st.alive === 1 ? 'LAST ONE' : '')));
    if (rt) txt(rt, 345, 66, 22, st.uav > 0 && !st.shot ? COL.team : COL.warn, 'left');
    // bottom line: honest mode + field name
    txt((paused ? 'PAUSED · ' : '') + 'DEMO · ' + C.label.toUpperCase(), 300, 553, 20, '#FFFFFF', 'center');
    ctx.restore();   // safe clip
    dbg.markers = markers; dbg.ages = ages;
  }

  function noSignal(msg) {
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.setLineDash([]);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, W);
      ctx.save(); ctx.beginPath(); ctx.rect(SAFE, SAFE, W - 2 * SAFE, W - 2 * SAFE); ctx.clip();
      txt('NO SIGNAL', 300, 300, 30, COL.warn, 'center');
      txt('DEMO · DISPLAY ERROR · RETRYING', 300, 553, 20, '#FFFFFF', 'center');
      ctx.restore();
    } catch (e2) { /* nothing more we can do; loop keeps going */ }
  }

  // ---------- voice (short, optional) ----------
  function say(s) {
    if (!voiceOn || !('speechSynthesis' in window)) return;
    var now = Date.now(); if (now - lastSpeak < 1800) return; lastSpeak = now;
    try { speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(s); u.rate = 1.15; speechSynthesis.speak(u); } catch (e) {}
  }
  function side(u) { return u[1] < 0.35 ? 'snake' : (u[1] > 0.65 ? 'dorito' : 'mid'); }
  function events(st, jumped) {
    if (prev && !jumped) {
      var ps = {}; prev.enemies.forEach(function (e) { ps[e.id] = e; });
      if (st.shot && !prev.shot) say('Shot, their ' + side(st.shot.pos));
      else if (st.uav > 0 && !(prev.uav > 0)) say('UAV, ' + st.enemies.filter(function (e) { return !e.out; }).length + ' spotted');
      else if (st.lane && !prev.lane) say('Open lane');
      else if (st.alive === 1 && prev.alive > 1) say('Last one');
      else if (st.alive < prev.alive) say('Down, ' + st.alive + ' left');
      else st.enemies.forEach(function (e) { var o = ps[e.id]; if (e.solid && !e.out && (!o || !o.solid) && !(st.uav > 0)) say('Contact, their ' + side(e.pos)); });
    }
    prev = st;
  }

  // ---------- loop (30 Hz max, one error can never stop it) ----------
  function frame(ts) {
    raf = requestAnimationFrame(frame);
    if (ts - lastDraw < MIN_GAP) return;
    var dt = lastDraw ? Math.min(0.1, (ts - lastDraw) / 1000) : 0; lastDraw = ts;
    try {
      if (!paused) tdemo = (tdemo + dt) % C.LOOP;
      var st = C.stateAt(tdemo);
      drawFrame(st);
      events(st, false);
      dbg.frames++; dbg.t = tdemo; dbg.noSignal = false; lastGood = Date.now();
    } catch (err) {
      dbg.errors++; dbg.lastError = String(err && err.message || err); dbg.noSignal = true;
      console.error('HUD frame error: ' + dbg.lastError);
      noSignal(dbg.lastError);
      dbg.frames++;
    }
  }
  function skip(d) { tdemo = ((tdemo + d) % C.LOOP + C.LOOP) % C.LOOP; prev = null; }

  // ---------- screens + input ----------
  function enter() {
    screen = 'hud'; dbg.mode = 'hud'; startEl.classList.add('hidden'); cv.classList.remove('hidden'); cv.focus();
    var q = /[?&]t=(\d+(\.\d+)?)/.exec(location.search); tdemo = q ? Number(q[1]) % C.LOOP : 0; prev = null; paused = false; dbg.paused = false;
    try { history.pushState({ s: 'hud' }, ''); } catch (e) {}
    lastDraw = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  }
  function leave() {
    screen = 'start'; dbg.mode = 'start'; cancelAnimationFrame(raf); raf = 0;
    try { speechSynthesis.cancel(); } catch (e) {}
    cv.classList.add('hidden'); startEl.classList.remove('hidden'); document.getElementById('goDemo').focus();
  }
  function togglePause() { paused = !paused; dbg.paused = paused; }
  document.getElementById('goDemo').addEventListener('click', enter);
  var vb = document.getElementById('voice');
  if (!('speechSynthesis' in window)) { vb.textContent = 'Voice: not available'; vb.disabled = true; }
  vb.addEventListener('click', function () { voiceOn = !voiceOn; vb.textContent = 'Voice: ' + (voiceOn ? 'on' : 'off'); vb.setAttribute('aria-pressed', String(voiceOn)); if (voiceOn) say('Voice on'); });
  document.addEventListener('keydown', function (e) {
    if (screen !== 'hud') return;
    var k = e.key;
    if (k === 'Enter' || k === ' ') togglePause();
    else if (k === 'ArrowLeft') skip(-5);
    else if (k === 'ArrowRight') skip(5);
    else if (k === 'ArrowUp') zoomFull = false;
    else if (k === 'ArrowDown') zoomFull = true;
    else if (k === 'Escape' || k === 'Backspace') { leave(); return; }
    else return;
    e.preventDefault();
  });
  cv.addEventListener('click', togglePause);
  window.addEventListener('popstate', function () { if (screen === 'hud') leave(); });
  document.addEventListener('visibilitychange', function () {
    if (screen !== 'hud') return;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else { lastDraw = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); }
  });
  // watchdog: if frames ever stop landing, say so instead of showing an old picture
  setInterval(function () {
    if (screen === 'hud' && !document.hidden && Date.now() - lastGood > 1500) { dbg.noSignal = true; noSignal('stalled'); }
  }, 1000);
  document.getElementById('goDemo').focus();
})();
