// v0.7.5: the next point starts on a clean board even when he forgets "Jarvis, new point" (hud.html point watch).
// Fake page (tests/lens_harness, pixel-less canvas), fake clock, and a fake team server in this file that handles the
// glasses' posts the way server.js does (new point = reset, callouts applied with callouts.js, undo of the last callout).
//   NODE_PATH=/opt/node-tools/node_modules ASR=off node tests/test_point_v075.js [--quiet] [--points N] [--no-base]
// Sections: 1 the voice ("Jarvis point", wake word in the same breath) · 2 end of point, POINT OVER?, the clear between
// points · 3 never a clear inside a point (pinned silences, a false "I'm out") · 4 the quiet fallback and the stale count ·
// 5 "Jarvis, undo" puts the board back · 6 GPS (home player, back at the base, breakout) · 7 a whole session, 30 points,
// GPS off and on, he forgets "new point" half the time: v0.7.4 against this version.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const { make, PUB, ROOT } = require('./lens_harness/hlib074.js');
const L = require('./gpssim/lib.js');
const CALL = require(path.join(PUB, 'callouts.js'));
const FIELDS = require(path.join(PUB, 'fields.js'));
const QUIET = process.argv.includes('--quiet'), NO_BASE = process.argv.includes('--no-base');
const NPTS = Number((process.argv[process.argv.indexOf('--points') + 1]) || 0) || 30;
const BASE_REF = 'd3ef5b4';                                    // v0.7.4 (the branch's base)
let total = 0, fails = 0;
function check(name, ok, info) {
  total++; if (!ok) fails++;
  if (!ok || !QUIET) console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (info !== undefined ? '  ' + JSON.stringify(info) : ''));
}
function measure(name, v) { console.log('MEASURE  ' + name + ': ' + v); }
function section(s) { if (!QUIET) console.log('\n== ' + s); }
const FID = 'maui';
const F = L.loadField(FID);
const SP = (n) => F.SPOTS.find((s) => s.name === n);

// ---------- a fake team server: server.js's postState for the glasses' posts ----------
function fakeServer() {
  const srv = { state: null, ops: [], resets: [], aliveAt: 0, meAt: 0, posts: 0, page: null, setTimeout: null, clock: null };
  const spots = new Map(); F.SPOTS.forEach((s) => { if (!spots.has(s.name)) spots.set(s.name, s); });
  function clean(list) {
    const out = [];
    (Array.isArray(list) ? list.slice(0, 8) : []).forEach((e) => {
      if (!e || typeof e !== 'object') return;
      const s = typeof e.spot === 'string' ? spots.get(e.spot) || null : null;
      if (s && (e.x !== undefined || e.y !== undefined) && !(Number.isFinite(e.x) && Number.isFinite(e.y) && Math.hypot(e.x - s.x, e.y - s.y) <= 1)) return;
      if (['enemy', 'shot', 'mate', 'me', 'move'].includes(e.t)) { if (!s) return; const ev = { t: e.t, spot: s.name, x: s.x, y: s.y }; if (e.approx === true && e.t !== 'me') ev.approx = true; out.push(ev); }
      else if (e.t === 'out') { if (e.team !== 'us' && e.team !== 'them') return; const ev = { t: 'out', team: e.team, spot: null }; if (e.spot != null) { if (!s) return; ev.spot = s.name; ev.x = s.x; ev.y = s.y; } if (e.me === true && e.team === 'us') ev.me = true; out.push(ev); }
      else if (e.t === 'count') { const ev = { t: 'count' }; ['us', 'them'].forEach((k) => { if (typeof e[k] === 'number') ev[k] = e[k]; }); if (ev.us != null || ev.them != null) out.push(ev); }
    });
    return out;
  }
  function track(before, after, now) {
    if (JSON.stringify((before && before.alive) || null) !== JSON.stringify((after && after.alive) || null)) srv.aliveAt = now;
    const bm = before && before.me, am = after && after.me;
    if (am && (!bm || bm.x !== am.x || bm.y !== am.y)) srv.meAt = now;
  }
  srv.handle = function (body) {
    const now = srv.clock.t; let msg; srv.posts++;
    try { msg = JSON.parse(body); } catch (_) { return 400; }
    const st0 = srv.state || { players: [] };
    if (msg.call) {
      const c = msg.call;
      if (c.unconfirmed) return 204;
      if (c.undo === true) {
        let op = null; for (let i = srv.ops.length - 1; i >= 0 && !op; i--) if (srv.ops[i].kind === 'call' && !srv.ops[i].undone) op = srv.ops[i];
        if (!op || now - op.at > 60000) return { undone: false };
        op.undone = true; srv.state = CALL.undo(st0, op.before, op.after); track(st0, srv.state, now); return { undone: true };
      }
      const at = typeof c.at === 'number' ? Math.max(now - 10000, Math.min(now, Math.round(c.at))) : now, events = clean(c.events);
      if (c.newPoint === true) {
        srv.ops.forEach((o) => { if (o.kind === 'call') o.undone = true; });
        const b = SP('BASE'), next = Object.assign({}, st0, { players: [], shot: null, uavUntil: 0, point: null }); delete next.alive;
        if (st0.me) next.me = { x: b.x, y: b.y, spot: 'BASE' };
        track(st0, next, now); srv.state = next; srv.resets.push(now);
        if (!events.length) return 204;
      }
      if (!events.length) return 400;
      const before = srv.state || { players: [] }, after = CALL.apply(before, events, at);
      srv.ops.push({ kind: 'call', at, before, after, undone: false });
      track(before, after, now); srv.state = after;
      return 204;
    }
    if (msg.me) { const before = st0; srv.state = Object.assign({}, st0, { me: msg.me }); track(before, srv.state, now); return 204; }
    return 204;
  };
  srv.extend = (win, { setTimeout, clock }) => {
    srv.clock = clock; srv.setTimeout = setTimeout;
    win.fetch = (u, o) => {
      const method = (o && o.method) || 'GET';
      const res = (status, obj) => ({ ok: status < 300, status, json: () => Promise.resolve(obj || {}), text: () => Promise.resolve(obj ? JSON.stringify(obj) : ''), body: null });
      if (/^state/.test(u) && method === 'POST') {
        const r = srv.handle(o.body);
        setTimeout(() => srv.push(), 20);
        return Promise.resolve(typeof r === 'object' ? res(200, r) : res(r));
      }
      if (/^time/.test(u)) return Promise.resolve(res(200, { serverNow: clock.t }));
      return Promise.resolve(res(200, {}));
    };
  };
  srv.push = () => { if (srv.page && srv.page.ess.length) srv.page.ess[srv.page.ess.length - 1].emit('message', { serverNow: srv.clock.t, spotterAt: 0, leadId: null, leadMic: null, state: srv.state }); };
  return srv;
}

// a page in live mode on Maui, its server, optional GPS
async function page(pub, q, gpsOn) {
  const srv = fakeServer();
  const p = make(pub, '?room=' + FID + (q || ''), { extend: srv.extend });
  srv.page = p;
  if (gpsOn) { p.gcb = null; p.win.navigator.geolocation = { watchPosition(ok) { p.gcb = ok; return 7; }, clearWatch() { p.gcb = null; }, getCurrentPosition() {} }; }
  await p.advance(300);
  p.els.fields.children.find((b) => b.dataset && b.dataset.field === FID)._l.click({ preventDefault() {} });
  await p.advance(200);
  p.srv = srv; p.H = p.win.__hud;
  p.beat = () => { if (p.ess.length) p.ess[p.ess.length - 1].emit('clock', { serverNow: p.clock.t, spotterAt: 0, leadId: null, leadMic: null }); };
  srv.state = { players: [], me: { x: SP('BASE').x, y: SP('BASE').y, spot: 'BASE' } }; srv.push();
  await run(p, 2000);
  return p;
}
async function run(p, ms, step = 500, each) {
  for (let t = 0; t < ms; t += 1000) { p.beat(); if (each) each(); await p.advance(Math.min(1000, ms - t), step); }
}
// say it once Jarvis is quiet (the lens does not take the microphone while Jarvis talks)
async function say(p, text) {
  let r = null;
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 40 && !p.H.quiet(); i++) { p.beat(); await p.advance(250, 250); }
    r = p.H.hear(text);
    if (!(r && (r.held || r.echo))) break;
    await p.advance(500, 250);
  }
  await p.advance(100, 100);
  return r;
}
const pt = (p) => p.H.point();
const words = (p) => (p.H.paintAt({ state: undefined, spotter: false }).words || []).map((w) => w.t).join(' | ');
const msgOf = (p) => { const d = p.H.paintAt({ state: undefined, spotter: false }); return d.msg || ''; };
const players = (p) => (p.srv.state && p.srv.state.players) || [];

async function units() {
  // ================= 1. the voice =================
  section('1. the voice: short end-of-point phrases, only with "Jarvis" in the same breath');
  {
    const short = ['jarvis point', 'jarvis next point', 'jarvis reset', 'jarvis we\'re up', 'jarvis new game', 'jarvis next', 'jarvis point over', 'jarvis that\'s the point', 'jarvis next one', 'jarvis clear board', 'jarvis game over', 'jarvis we\'re up next', 'jarvis another one'];
    const bad = short.filter((s) => { const r = CALL.parse(s, { F, now: 1 }); return !(r.kind === 'command' && r.command === 'newpoint' && r.wokeHere === true); });
    check('callouts.js: ' + short.length + ' short phrases with "Jarvis" are a new point', bad.length === 0, bad);
    const bare = short.map((s) => s.replace(/^jarvis /, ''));
    const took = bare.filter((s) => { const r = CALL.parse(s, { F, now: 1 }); return r.kind === 'command'; });
    check('...the same words without "Jarvis" are never a command', took.length === 0, took);
    const carry = bare.filter((s) => { const r = CALL.parse(s, { F, now: 6000, wakeAt: 2000 }); return r.kind === 'command' && r.command === 'newpoint'; });
    check('..."Jarvis" ... then the words within 6 s (carry-over): never a new point', carry.length === 0, carry);
    const p = await page(PUB);
    await say(p, 'i\'m in snake two'); await say(p, 'three left'); await say(p, 'one on their dorito two');
    const n0 = p.srv.resets.length;
    for (const s of ['point', 'we\'re up', 'next point', 'reset']) await say(p, s);
    check('page: "point", "we\'re up", "next point", "reset" alone: nothing cleared', p.srv.resets.length === n0 && players(p).length > 0, { resets: p.srv.resets.length - n0 });
    const r = await say(p, 'jarvis we\'re up');
    await run(p, 1000);
    check('page: "Jarvis we\'re up": new point (server reset, marks gone, back on BASE)', p.srv.resets.length === n0 + 1 && players(p).length === 0 && /BASE/.test(p.srv.state.me.spot), { said: r && r.said, me: p.srv.state.me });
    check('page: no paint errors', p.H().paintErrors === 0, p.H().paintErrors);
  }

  // ================= 2. end of point =================
  section('2. end of point: POINT OVER?, the clear between points, the next point starts at his first callout');
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000);
    await say(p, 'i\'m in snake two'); await run(p, 8000); await say(p, 'three left'); await run(p, 12000); await say(p, 'one on their dorito two');
    await run(p, 15000);
    await say(p, 'i\'m out');
    let m1 = '';                                                 // (Jarvis' own lines take the row first: it shows when they are done)
    for (let i = 0; i < 12 && m1 !== 'POINT OVER?'; i++) { await run(p, 1000); m1 = msgOf(p); }
    check('"I\'m out": the strip says POINT OVER? (nothing cleared)', m1 === 'POINT OVER?' && pt(p).endWhy === 'me out' && players(p).length > 0, { msg: m1, why: pt(p).endWhy });
    await run(p, 90000);
    check('...still not cleared 92 s after (the clear waits 100 s of quiet)', pt(p).log.length === 1 && p.srv.state.alive, pt(p).log);
    await run(p, 10000);
    const d = p.H(), log = pt(p).log;
    check('...100 s after: cleared between points (NEW POINT, Jarvis says "New point."), board empty, count gone', log.length === 2 && /quiet/.test(log[1].why) && players(p).length === 0 && !p.srv.state.alive && d.said.some((s) => /New point/.test(s)), { log, said: d.said.slice(-3) });
    check('...and it is between points (the side hint is back, no guesses, no flow clock)', d.between === true && pt(p).armed === true && !pt(p).pointLatched, { between: d.between, armed: pt(p).armed });
    await run(p, 40000);
    const tc = p.clock.t; await say(p, 'one on their snake two'); await run(p, 1000);
    const q = pt(p);
    check('his first callout starts the point there (latched, flow clock from that callout)', q.pointLatched && Math.abs(q.pointCmdAt - tc) < 2000 && Math.abs(q.flowT0 - q.pointCmdAt) < 1000 && p.H().between === false, { latched: q.pointLatched, cmdAt: q.pointCmdAt - tc, t0: q.flowT0 - tc });
    check('...and that callout cleared nothing more (the board was clean already)', q.log.length === 2 && players(p).length === 1, q.log);
  }
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000);
    await say(p, 'i\'m in dorito two'); await run(p, 10000); await say(p, 'three left'); await run(p, 10000); await say(p, 'one out'); await run(p, 5000);
    await say(p, 'zero left'); await run(p, 4000);
    check('"zero left" (their count 0): POINT OVER?', pt(p).endWhy === 'them 0' && msgOf(p) === 'POINT OVER?', pt(p).endWhy);
    await run(p, 62000);
    const tc = p.clock.t; const r = await say(p, 'two on their snake two'); await run(p, 1000);
    const st = p.srv.state, q = pt(p);
    check('first callout 62 s later: a new point first, then the callout on a clean board', q.log.length === 2 && /^end\+them 0$/.test(q.log[1].why) && players(p).length === 2 && players(p).every((x) => x.seenAt >= tc - 1000) && !st.alive && st.me.spot === 'BASE', { log: q.log, n: players(p).length, me: st.me });
    check('...Jarvis says "New point." with the callout, the lens shows NEW POINT', r && /^New point\. /.test(r.said) && /NEW POINT/.test(r.shown || ''), { said: r && r.said, shown: r && r.shown });
    check('...and the point is on from that callout', q.pointLatched && Math.abs(q.pointCmdAt - tc) < 2000, q.pointCmdAt - tc);
  }
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000); await say(p, 'one on their snake two'); await run(p, 10000);
    const r = await say(p, 'we got it'); await run(p, 3000);
    check('"we got it" (no callout): POINT OVER?, nothing cleared', r && r.pointEnd && pt(p).endWhy === 'said' && players(p).length === 1 && msgOf(p) === 'POINT OVER?', { why: pt(p).endWhy });
    const r2 = await say(p, 'last guy out');
    check('"last guy out": also an end', r2 && r2.pointEnd, r2);
  }

  // ================= 3. never inside a point =================
  section('3. never a clear inside a point');
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000);
    await say(p, 'i\'m in snake two'); await say(p, 'three left'); await say(p, 'one on their dorito two');
    let gaps = [89000, 85000, 60000, 89500, 30000], ok = true;
    for (const g of gaps) { await run(p, g); await say(p, 'one on their snake fifty'); if (pt(p).log.length !== 1) ok = false; }
    check('pinned silences of 60-89.5 s between callouts (no end heard): never cleared, count kept', ok && p.srv.resets.length === 1 && p.srv.state.alive && p.srv.state.alive.them === 3 && p.srv.state.me.spot === 'S2', { log: pt(p).log, alive: p.srv.state.alive });
    // a false "I'm out" (or a wrong "zero left") and then he sits pinned, then calls again: never cleared under 60 s
    await say(p, 'i\'m out');
    await run(p, 58000); await say(p, 'one on their snake two');
    check('a false "I\'m out", 58 s pinned, then a callout: not cleared, and POINT OVER? goes (the point goes on)', pt(p).log.length === 1 && !pt(p).endAt && msgOf(p) !== 'POINT OVER?', { log: pt(p).log, end: pt(p).endWhy });
    await say(p, 'zero left'); await run(p, 20000); await say(p, 'one more on their dorito two');
    check('a wrong "zero left", a callout 20 s later: not cleared, the end is forgotten', pt(p).log.length === 1 && !pt(p).endAt, pt(p).log);
    await say(p, 'i\'m out'); await run(p, 55000);
    await say(p, 'two on their dorito three'); await run(p, 50000);
    check('"I\'m out", callout 55 s later, quiet 50 s: not cleared (the quiet counts from his last callout)', pt(p).log.length === 1, pt(p).log);
    check('no paint errors', p.H().paintErrors === 0);
  }

  // ================= 4. the quiet fallback =================
  section('4. no end heard: the quiet fallback, and a stale count');
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000);
    await say(p, 'i\'m in snake two'); await say(p, 'three on three'); await say(p, 'one on their dorito two');
    await run(p, 120000);
    const c120 = p.H.paintAt({ state: undefined, spotter: false }).count;
    await run(p, 31000);
    const c151 = p.H.paintAt({ state: undefined, spotter: false }).count;
    check('the head count he called is shown at 120 s of quiet, not at 151 s (stale, not live)', c120 === '3v3', c120);
    check('...hidden at 151 s', c151 === null, c151);
    check('...but nothing is cleared by the quiet alone', pt(p).log.length === 1 && players(p).length === 1, pt(p).log);
    const tc = p.clock.t; const r = await say(p, 'one on their snake two'); await run(p, 1000);
    check('a callout after 151 s of quiet: a new point first ("quiet"), the callout on a clean board', pt(p).log.length === 2 && pt(p).log[1].why === 'quiet' && players(p).length === 1 && players(p)[0].spot === 'their S2' && !p.srv.state.alive && p.srv.state.me.spot === 'BASE' && /^New point\./.test(r.said), { log: pt(p).log, said: r.said });
    check('...and the flow clock starts at that callout', Math.abs(pt(p).flowT0 - tc) < 2000, pt(p).flowT0 - tc);
  }
  {
    const p = await page(PUB);
    await say(p, 'one on their snake two');                      // the first callout of the session: never a clear
    await run(p, 200000); await say(p, 'one on their dorito two');
    check('his first callout of the session never clears; after 200 s quiet the second does', pt(p).log.length === 1 && pt(p).log[0].why === 'quiet', pt(p).log);
    const p2 = await page(PUB);
    await run(p2, 200000); await say(p2, 'one on their dorito two');
    check('a session that starts quiet: the first callout clears nothing (the room is what the server had)', pt(p2).log.length === 0, pt(p2).log);
  }

  // ================= 5. undo =================
  section('5. "Jarvis, undo" puts the board back');
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000);
    await say(p, 'i\'m in snake two'); await say(p, 'three on three'); await say(p, 'two on their dorito two'); await say(p, 'one out');
    await run(p, 152000);
    const r = await say(p, 'one on their snake fifty'); await run(p, 1000);
    const cleared = players(p).length === 1 && !p.srv.state.alive;
    const ru = await say(p, 'jarvis undo'); await run(p, 2000);
    const st = p.srv.state, ps = players(p);
    check('auto clear with a callout, then "Jarvis undo": the count and his bunker are back, the callout stays', cleared && st.alive && st.alive.them === 2 && st.alive.us === 3 && st.me.spot === 'S2' && ps.some((x) => x.spot === 'their S50' && !x.out), { said: ru && ru.said, alive: st.alive, me: st.me, spots: ps.map((x) => x.spot + (x.out ? 'x' : '')) });
    check('...marks older than 10 s are not made live again', !ps.some((x) => x.spot === 'their D2' && !x.out), ps.map((x) => x.spot));
    check('...Jarvis says so', ru && /Back to the last board/.test(ru.said), ru && ru.said);
    const ru2 = await say(p, 'jarvis undo'); await run(p, 1000);
    check('...a second undo takes the callout back', !players(p).some((x) => x.spot === 'their S50' && !x.out) && p.srv.state.alive && p.srv.state.alive.them === 2, { said: ru2 && ru2.said, spots: players(p).map((x) => x.spot) });
  }
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000);
    await say(p, 'i\'m in dorito two'); await say(p, 'two left'); await say(p, 'one on their snake two'); await run(p, 3000);
    await say(p, 'jarvis next point'); await run(p, 1000);
    const c = players(p).length === 0;
    await say(p, 'jarvis undo'); await run(p, 1000);
    check('"Jarvis next point" said by mistake mid-point, then "Jarvis undo": the live mark, the count and his bunker are back', c && players(p).some((x) => x.spot === 'their S2' && !x.out) && p.srv.state.alive && p.srv.state.alive.them === 2 && p.srv.state.me.spot === 'D2', { me: p.srv.state.me, alive: p.srv.state.alive, spots: players(p).map((x) => x.spot) });
    check('...the flow clock is the old point\'s again', pt(p).flowT0 > 0 && pt(p).pointLatched, pt(p));
  }
  {
    const p = await page(PUB);
    await say(p, 'jarvis new point'); await run(p, 3000); await say(p, 'i\'m out'); await run(p, 101000);
    const a = pt(p).log.length === 2;
    await run(p, 125000);
    const r = await say(p, 'jarvis undo');
    check('an undo more than 2 min after the clear: nothing to undo', a && r && /Nothing to undo/.test(r.said), { log: pt(p).log, said: r && r.said });
  }
}

// ---------- GPS ----------
const GPSERR = { sig: 2.5, biasSig: 3.5, biasTau: 300, jumpP: 0.01, jumpM: [5, 12], jumpDur: [2, 6], accMode: 'honest' };
async function gpsPage(pub, seed) {
  const p = await page(pub, '&gps=1', true);
  const r = L.rng(seed), w = L.makeWorld(r); w.hand = L.resolveHand(w, false);
  const gp = L.makeGps(seed + 7, GPSERR), b = L.G.bases(F);
  p.here = { x: b.us.x, y: b.us.y }; p.noise = false;
  p.emit = () => {
    if (!p.gcb) return;
    const e = p.noise ? gp.sample(Math.round(p.clock.t / 1000)) : { e: 0, n: 0, acc: 2 };
    if (!e) return;
    const q = L.fieldToEN(w, p.here.x, p.here.y), g = L.enToGeo(w, q.e + e.e, q.n + e.n);
    p.gcb({ coords: { latitude: g.lat, longitude: g.lon, accuracy: e.acc }, timestamp: p.clock.t });
  };
  const go = (ms) => run(p, ms, 500, p.emit);
  await go(2000); p.key('Enter'); await go(10000);
  p.here = { x: b.us.x + (b.them.x - b.us.x) * 0.5, y: 0 }; await go(5000);
  p.here = { x: b.them.x, y: b.them.y }; await go(15000); p.key('Enter'); await go(10000);
  p.here = { x: b.us.x, y: b.us.y }; await go(15000);
  p.noise = true; p.go = go; p.b = b;
  p.calOk = !!(p.win.__gps().status && p.win.__gps().status.calibrated);
  return p;
}
// walk at v ft/s to (x, y), a fix a second
async function walk(p, x, y, v) {
  const x0 = p.here.x, y0 = p.here.y, n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / v));
  for (let i = 1; i <= n; i++) { p.here = { x: x0 + (x - x0) * i / n, y: y0 + (y - y0) * i / n }; await run(p, 1000, 500, p.emit); }
}
async function gpsUnits() {
  section('6. GPS: back at the base after the point, breakout, and the home player');
  {
    const p = await gpsPage(PUB, 11);
    check('GPS calibrated through the lens (two held stops)', p.calOk, p.win.__gps().status);
    await say(p, 'jarvis new point'); await p.go(5000);
    const S2 = SP('S2'), D3 = SP('D3');
    await walk(p, S2.x, S2.y, 15); await say(p, 'three left'); await p.go(20000); await say(p, 'one on their dorito two'); await p.go(15000);
    await walk(p, D3.x + 10, D3.y, 12); await say(p, 'i\'m out');
    await walk(p, F.WIDTH / 2 + 15, D3.y, 4); await p.go(20000);
    await walk(p, p.b.us.x + 6, p.b.us.y, 4);
    const tBack = p.clock.t;
    let clearedAt = 0;
    for (let i = 0; i < 40 && !clearedAt; i++) { await p.go(1000); if (pt(p).log.length === 2) clearedAt = p.clock.t; }
    const q = pt(p);
    check('"I\'m out", walked off and back to the base: cleared at the base (15 s stand, 45 s quiet), before the next point', clearedAt > 0 && /gps home/.test(q.log[1].why) && players(p).length === 0, { log: q.log, after: clearedAt ? (clearedAt - tBack) / 1000 : null });
    await p.go(30000);
    const z = p.win.__gps().status;
    const tb = p.clock.t; await walk(p, SP('S1').x, SP('S1').y, 15);

    await p.go(3000);
    const q2 = pt(p);
    check('breakout from the base (GPS): the point starts there, before any callout (flow clock from the breakout)', q2.pointLatched && q2.pointCmdAt >= tb - 2000 && q2.pointCmdAt <= tb + 8000 && q2.log.some((l) => l.why === 'gps breakout'), { cmdAt: (q2.pointCmdAt - tb) / 1000, log: q2.log, zeroed: z.zeroed });
    check('...the magnet re-zeroed at the base during the wait (the clear came before the breakout)', z.zeroed === true, z);
  }
  {
    const p = await gpsPage(PUB, 23);
    await say(p, 'jarvis new point'); await p.go(5000);
    const H = SP('HOME') || SP('S1');
    await walk(p, H.x, H.y, 10); await say(p, 'i\'m in home'); await say(p, 'three left'); await p.go(30000); await say(p, 'one on their snake two');
    let n = 0;
    for (let k = 0; k < 3; k++) { await p.go(85000); await say(p, 'one on their dorito two'); n++; }
    check('home player (never far from the base) quiet 85 s three times at the base: never cleared', pt(p).log.length === 1 && p.srv.state.alive && p.srv.state.alive.them === 3, pt(p).log);
  }
  {
    const p = await gpsPage(PUB, 31);
    await say(p, 'jarvis new point'); await p.go(5000);
    const S2 = SP('S2'); await walk(p, S2.x, S2.y, 15); await say(p, 'three left'); await p.go(10000);
    await walk(p, SP('HOME') ? SP('HOME').x : p.b.us.x, SP('HOME') ? SP('HOME').y : p.b.us.y + 8, 10);   // pushed back to the home bunker, pinned
    await p.go(80000); await say(p, 'one on their snake two');
    check('was up the snake, pushed back to the home bunker, pinned 80 s (no end heard): not cleared', pt(p).log.length === 1 && p.srv.state.alive, pt(p).log);
  }
}

// ---------- 7. a whole session ----------
const CALLS = ['one on their snake two', 'two on their dorito one', 'enemy their dorito three', 'one in their snake fifty', 'one on their dorito two', 'teammate in dorito two', 'one out', 'he\'s out'];
function plan(seed, n) {
  const r = L.rng(seed), pts = [];
  let t = 30000;
  for (let k = 0; k < n; k++) {
    const start = t, calls = [], out = r();
    let c = start + 5000 + r() * 15000;
    const dur = 60000 + r() * 180000;
    const pinned = r() < 0.35 ? start + 20000 + r() * (dur - 40000) : -1;
    calls.push({ at: c, text: r() < 0.5 ? 'i\'m in ' + (r() < 0.5 ? 'snake two' : 'dorito two') : 'three left' });
    if (r() < 0.6) calls.push({ at: c + 2500, text: 'three left' });
    c += 5000;
    while (c < start + dur) {
      calls.push({ at: c, text: CALLS[Math.floor(r() * CALLS.length)] });
      c += pinned > 0 && c < pinned && c + 40000 > pinned ? 60000 + r() * 20000 : 5000 + r() * 35000;
    }
    const last = calls[calls.length - 1].at;
    let end;
    if (out < 0.45) { calls.push({ at: last + 3000 + r() * 10000, text: 'i\'m out', end: true }); end = calls[calls.length - 1].at + r() * 60000; }
    else if (out < 0.70) { calls.push({ at: last + 3000 + r() * 10000, text: r() < 0.5 ? 'zero left' : 'they\'re all out', end: true }); end = calls[calls.length - 1].at + 2000 + r() * 8000; }
    else if (out < 0.80) { calls.push({ at: last + 3000 + r() * 10000, text: 'we got it', end: true }); end = calls[calls.length - 1].at + 1000; }
    else end = last + r() * 20000;
    const brk = 60000 + r() * 120000, next = end + brk;
    pts.push({ k, start, end, calls, np: r() < 0.5 ? next - 5000 - r() * 25000 : 0, pinned: pinned > 0, endKind: out < 0.45 ? 'me out' : out < 0.7 ? 'count 0' : out < 0.8 ? 'said' : 'none' });
    t = next;
  }
  return pts;
}
async function session(pub, gpsOn, seed, label) {
  const p = gpsOn ? await gpsPage(pub, seed) : await page(pub);
  const T0 = p.clock.t + 5000, P = plan(seed, NPTS).map((x) => Object.assign({}, x, { start: x.start + T0, end: x.end + T0, np: x.np ? x.np + T0 : 0, calls: x.calls.map((c) => Object.assign({}, c, { at: c.at + T0 })) }));
  const ev = [];                                               // everything he says, in time order
  P.forEach((x, i) => { if (i === 0) ev.push({ at: x.start - 4000, text: 'jarvis new point', k: 0, np: true }); x.calls.forEach((c, j) => ev.push({ at: c.at, text: c.text, k: i, first: j === 0 })); if (x.np && i + 1 < P.length) ev.push({ at: x.np, text: 'jarvis new point', k: i + 1, np: true }); });
  ev.sort((a, b) => a.at - b.at);
  const said = [], firstAt = [], dirty = [], walks = [];
  const tick = gpsOn ? p.emit : null;
  const S2 = SP('S2'), D2 = SP('D2');
  // GPS truth: at the base until the breakout, run to a bunker, out: walk off the side, after the point back to the base
  function placeAt(t) {
    if (!gpsOn) return;
    const b = p.b.us; let pos = { x: b.x, y: b.y };
    for (const x of P) {
      if (t < x.start) break;
      const outCall = x.calls.find((c) => c.text === 'i\'m out');
      const bun = x.k % 3 === 0 ? S2 : x.k % 3 === 1 ? D2 : SP('S1');
      const run = (t - x.start) / 1000, home = Math.hypot(bun.x - b.x, bun.y - b.y);
      if (t <= x.end) {
        if (outCall && t >= outCall.at) { const s = Math.min(1, (t - outCall.at) / 15000); pos = { x: bun.x + ((bun.x < 0 ? -1 : 1) * (F.WIDTH / 2 + 15) - bun.x) * s, y: bun.y }; }
        else pos = run * 15 >= home ? { x: bun.x, y: bun.y } : { x: b.x + (bun.x - b.x) * run * 15 / home, y: b.y + (bun.y - b.y) * run * 15 / home };
      } else {
        const from = outCall ? { x: (bun.x < 0 ? -1 : 1) * (F.WIDTH / 2 + 15), y: bun.y } : { x: bun.x, y: bun.y }, d = Math.hypot(from.x - b.x, from.y - b.y), s = Math.min(1, (t - x.end) / 1000 * 4 / d);
        pos = { x: from.x + (b.x - from.x) * s + (s >= 1 ? 5 : 0), y: from.y + (b.y - from.y) * s };
      }
    }
    p.here = pos;
  }
  const t0wall = Date.now();
  let i = 0;
  while (i < ev.length) {
    const e = ev[i];
    while (p.clock.t < e.at - 1000) { placeAt(p.clock.t); await run(p, 1000, 500, tick); }
    placeAt(p.clock.t);
    const r = await say(p, e.text); said.push({ at: p.clock.t, text: e.text, r });
    if (e.first) {
      await p.advance(400, 200);
      const x = P[e.k], st = p.srv.state || { players: [] }, f = p.win.__flow().t0;
      firstAt[e.k] = p.clock.t;
      const old = (st.players || []).filter((q) => (q.out ? q.outAt : q.seenAt) < x.start - 500).length;
      const d = { k: e.k, oldMarks: old, oldCount: !!st.alive && p.srv.aliveAt < x.start, oldMe: !!st.me && st.me.spot !== 'BASE' && p.srv.meAt < x.start && !gpsOn, oldClock: f > 0 && e.k > 0 && f < P[e.k - 1].end };
      d.clean = !d.oldMarks && !d.oldCount && !d.oldMe && !d.oldClock;
      dirty[e.k] = d;
    }
    i++;
  }
  await run(p, 5000, 500, tick);
  // false wipes: a reset that took anything of the point it fell in (a callout of that point before it)
  const resets = p.srv.resets.slice(), fw = [];
  resets.forEach((rt) => {
    const x = P.find((q) => rt >= q.start && rt <= q.end + 1000);
    if (!x) return;
    const before = said.filter((s) => s.at < rt - 600 && s.at >= x.start && !/jarvis/.test(s.text));
    if (before.length) fw.push({ k: x.k, at: (rt - x.start) / 1000, after: before.length });
  });
  let clean = 0, n = 0, delays = [], early = 0, late = 0; const lateD = [];
  for (let k = 1; k < P.length; k++) {
    const d = dirty[k]; if (!d) continue; n++;
    if (d.clean) {
      clean++;
      const rs = resets.filter((rt) => rt > P[k - 1].end - 1000 && rt <= firstAt[k] + 1000);
      const rt = rs.length ? rs[rs.length - 1] : null;
      if (rt !== null) { if (rt <= P[k].start) { early++; delays.push(0); } else { late++; delays.push((rt - P[k].start) / 1000); lateD.push((rt - P[k].start) / 1000); } }
    }
  }
  const forgot = P.slice(1).filter((x, k) => !P[k].np).length;
  const res = { label, gps: gpsOn, points: n, forgot, clean, cleanPct: Math.round(100 * clean / n), falseWipes: fw.length, fw, early, late,
    avgDelay: delays.length ? Math.round(10 * delays.reduce((a, b) => a + b, 0) / delays.length) / 10 : null, lateSum: lateD.reduce((a, b) => a + b, 0),
    dirtyKinds: { marks: dirty.filter((d) => d && d.oldMarks).length, count: dirty.filter((d) => d && d.oldCount).length, me: dirty.filter((d) => d && d.oldMe).length, clock: dirty.filter((d) => d && d.oldClock).length },
    paintErrors: p.H().paintErrors, simSec: Math.round((p.clock.t - T0) / 1000), wallSec: Math.round((Date.now() - t0wall) / 100) / 10 };
  if (p.H.point) res.why = p.H.point().log.reduce((o, l) => { const w = l.why.replace(/^end\+.*/, 'after end'); o[w] = (o[w] || 0) + 1; return o; }, {});
  return res;
}
function basePub() {
  if (NO_BASE) return null;
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hud074-'));
    for (const f of fs.readdirSync(PUB)) { const s = path.join(PUB, f); if (fs.statSync(s).isFile()) fs.copyFileSync(s, path.join(dir, f)); }
    for (const f of ['hud.html', 'callouts.js']) fs.writeFileSync(path.join(dir, f), cp.execSync('git -C ' + JSON.stringify(ROOT) + ' show ' + BASE_REF + ':public/' + f, { maxBuffer: 1 << 26 }));
    return dir;
  } catch (e) { console.log('SKIP  v0.7.4 comparison (' + String(e.message).split('\n')[0] + ')'); return null; }
}
async function sessions() {
  section('7. a whole session: ' + NPTS + ' points, he forgets "new point" half the time');
  const B = basePub(), out = [];
  for (const gpsOn of [false, true]) {
    for (const seed of [5, 17]) {
      const mine = await session(PUB, gpsOn, seed, 'v0.7.5');
      out.push(mine);
      measure('v0.7.5 ' + (gpsOn ? 'GPS on ' : 'GPS off') + ' seed ' + seed, JSON.stringify(mine));
      check('v0.7.5 ' + (gpsOn ? 'GPS on' : 'GPS off') + ' seed ' + seed + ': no false clear inside a point', mine.falseWipes === 0, mine.fw);
      check('v0.7.5 ' + (gpsOn ? 'GPS on' : 'GPS off') + ' seed ' + seed + ': at least 90 % of points start on a clean board', mine.cleanPct >= 90, mine.cleanPct);
      check('v0.7.5 ' + (gpsOn ? 'GPS on' : 'GPS off') + ' seed ' + seed + ': no paint errors', mine.paintErrors === 0, mine.paintErrors);
      if (B) {
        const base = await session(B, gpsOn, seed, 'v0.7.4');
        out.push(base);
        measure('v0.7.4 ' + (gpsOn ? 'GPS on ' : 'GPS off') + ' seed ' + seed, JSON.stringify(base));
        check('v0.7.5 starts more points clean than v0.7.4 (' + mine.cleanPct + ' % vs ' + base.cleanPct + ' %)', mine.cleanPct > base.cleanPct, { mine: mine.cleanPct, base: base.cleanPct });
      }
    }
  }
  const agg = (lab, g) => { const xs = out.filter((o) => o.label === lab && o.gps === g); if (!xs.length) return null; const pts = xs.reduce((a, o) => a + o.points, 0), cl = xs.reduce((a, o) => a + o.clean, 0), d = xs.filter((o) => o.avgDelay !== null); return { points: pts, cleanPct: Math.round(100 * cl / pts), falseWipes: xs.reduce((a, o) => a + o.falseWipes, 0), early: xs.reduce((a, o) => a + o.early, 0), late: xs.reduce((a, o) => a + o.late, 0), avgDelaySec: d.length ? Math.round(10 * d.reduce((a, o) => a + o.avgDelay * (o.early + o.late), 0) / d.reduce((a, o) => a + o.early + o.late, 0)) / 10 : null, avgLateSec: xs.reduce((a, o) => a + o.late, 0) ? Math.round(10 * xs.reduce((a, o) => a + o.lateSum, 0) / xs.reduce((a, o) => a + o.late, 0)) / 10 : null }; };
  for (const g of [false, true]) for (const lab of ['v0.7.4', 'v0.7.5']) { const a = agg(lab, g); if (a) measure('SUMMARY ' + lab + ' GPS ' + (g ? 'on ' : 'off'), JSON.stringify(a)); }
}

(async () => {
  try {
    await units();
    await gpsUnits();
    await sessions();
  } catch (e) { check('the test run itself', false, String(e && e.stack || e)); }
  console.log('\nTOTAL ' + (total - fails) + ' / ' + total + (fails ? '   (' + fails + ' FAILED)' : ''));
  process.exitCode = fails ? 1 : 0;
})();
