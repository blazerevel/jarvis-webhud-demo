// v0.7.4 client fixes (hud.html + ears.js), checked on the fake page (tests/lens_harness, pixel-less canvas) with a
// fake clock, a fake event stream, a controllable fetch and a fake microphone. No network, no browser, no canvas module.
//   node tests/test_client_v074.js            PASS/FAIL lines with measurements, a TOTAL, exit code 1 if anything failed
//   node tests/test_client_v074.js --quiet    only the FAIL lines, the measurements and the TOTAL
// Sections: 1 lane-hint CPU per frame · 2 microphone recovery (ears.js + the lens) · 3 a slow probe is not NO LINK ·
// 4 callouts and "new point" sent again · 5 HEARD after "new point" and its age limit · 6 the point is on after
// "new point" · 7 HEARD shows the callout as marked, bunker never cut · 8 lane hints clear of red lines and the shooter's
// ring; guesses dotted; zone strip at 20 px.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const { livePage, make, PUB } = require('./lens_harness/hlib074.js');
const QUIET = process.argv.includes('--quiet');
let total = 0, fails = 0;
function check(name, ok, info) {
  total++; if (!ok) fails++;
  if (!ok || !QUIET) console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (info !== undefined ? '  ' + JSON.stringify(info) : ''));
}
function measure(name, v) { console.log('MEASURE  ' + name + ': ' + v); }
const tick = () => new Promise((r) => setImmediate(r));
function voiced(n, f0, amp, rate = 16000) {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / rate; let s = 0; for (let h = 1; h <= 5; h++) s += Math.sin(2 * Math.PI * f0 * h * t) / h; x[i] = amp * (0.6 * s + 0.2 * (Math.random() * 2 - 1)); }
  return x;
}
const hush = (n) => new Float32Array(n).map(() => (Math.random() * 2 - 1) * 0.0005);
const res = (status, obj) => ({ ok: status < 300, status, json: () => Promise.resolve(obj || {}), text: () => Promise.resolve(obj ? JSON.stringify(obj) : ''), body: null });
// a controllable fetch for the lens: /time (probe) delay, POST /state outcome, /ears GET and POST
function ctl(cfg) {
  return (win, { setTimeout, clock }) => {
    cfg.log = []; cfg.clock = clock;
    win.fetch = (u, o) => {
      const body = o && o.body; cfg.log.push({ u, body, at: clock.t, method: (o && o.method) || 'GET' });
      if (/^time/.test(u)) { const d = cfg.timeDelay ? cfg.timeDelay() : 20; if (d === Infinity) return new Promise(() => {}); return new Promise((r) => setTimeout(() => r(res(200, { serverNow: clock.t })), d)); }
      if (/^state/.test(u) && o && o.method === 'POST') {
        if (cfg.postFail && cfg.postFail(body)) return Promise.reject(new Error('net'));
        return Promise.resolve(res(204));
      }
      if (u === 'ears') return Promise.resolve(res(200, cfg.earsGet ? cfg.earsGet() : { ok: true }));
      if (/^ears\?/.test(u)) return cfg.earsPost ? cfg.earsPost(u, o, setTimeout) : Promise.resolve(res(/end=1/.test(u) ? 200 : 204, { ok: true, text: '' }));
      return Promise.resolve(res(200, {}));
    };
    if (cfg.mic) {                                               // a microphone the test pumps
      const mic = cfg.mic;
      win.navigator.mediaDevices = { getUserMedia: () => { mic.asked = (mic.asked || 0) + 1; return Promise.resolve({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{}] }); } };
      win.AudioContext = class { constructor() { this.sampleRate = 16000; this.state = 'running'; this.destination = {}; mic.ctx = this; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { const n = { connect() {}, disconnect() {}, onaudioprocess: null }; mic.node = n; return n; } resume() { mic.resumed = (mic.resumed || 0) + 1; this.state = 'running'; } close() {} };
      win.Float32Array = Float32Array; win.Uint8Array = Uint8Array;
      mic.pump = (x) => { if (mic.node && mic.node.onaudioprocess) mic.node.onaudioprocess({ inputBuffer: { getChannelData: () => x || hush(4096) } }); };
    }
  };
}
async function hb(p, ms, every = 1000, step = 50) { for (let t = 0; t < ms; t += every) { p.beat(); await p.advance(every, step); } }
const statusWords = (d) => (d.words || []).filter((w) => w.role === 'status').map((w) => w.t).join(' ');
// say it when Jarvis is quiet (the lens does not act on the microphone while Jarvis talks: his own voice)
async function sayQuiet(p, text, step = 100) {
  let r = null;
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < 200 && !p.H.quiet(); i++) { p.beat(); await p.advance(step, step); }
    r = p.H.hear(text);
    if (!(r && (r.held || r.echo))) return r;
    p.beat(); await p.advance(1000, step);
  }
  return r;
}
const heardWords = (d) => (d.words || []).filter((w) => w.role === 'heard' && w.t !== 'HEARD' && !/s ago$/.test(w.t)).map((w) => w.t);

// ---------- ears.js on its own, with a fake clock and timers ----------
const EARS_SRC = fs.readFileSync(path.join(PUB, 'ears.js'), 'utf8');
function earsEnv(server) {
  const clock = { t: 100000 }, timers = []; let tid = 1;
  const win = { navigator: {}, Float32Array, Uint8Array, Promise, Math, JSON, console, encodeURIComponent, Date: { now: () => clock.t } };
  win.setTimeout = (f, ms) => { const id = tid++; timers.push({ id, at: clock.t + (ms || 0), f }); return id; };
  win.clearTimeout = (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); };
  win.setInterval = (f, ms) => { const id = tid++; timers.push({ id, at: clock.t + ms, f, every: ms }); return id; };
  win.clearInterval = win.clearTimeout;
  win.window = win;
  const mic = {};
  win.navigator.mediaDevices = { getUserMedia: () => { mic.asked = (mic.asked || 0) + 1; return Promise.resolve({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{}] }); } };
  win.AudioContext = class { constructor() { this.sampleRate = 16000; this.state = 'running'; this.destination = {}; mic.ctx = this; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { const n = { connect() {}, disconnect() {}, onaudioprocess: null }; mic.node = n; return n; } resume() { mic.resumed = (mic.resumed || 0) + 1; this.state = 'running'; } close() {} };
  const log = [];
  win.fetch = (u, o) => { log.push({ u, at: clock.t }); return server(u, o, clock); };
  vm.runInContext(EARS_SRC, vm.createContext(win), { filename: 'ears.js' });
  async function run(ms) {                                     // time passes in 16 ms steps; timers fire; promises settle
    const end = clock.t + ms;
    while (clock.t < end) {
      clock.t += 16;
      let due; while ((due = timers.filter((x) => x.at <= clock.t).sort((a, b) => a.at - b.at)[0])) { if (due.every) due.at += due.every; else timers.splice(timers.indexOf(due), 1); try { due.f(); } catch (e) { console.error(e); } }
      for (let i = 0; i < 3; i++) await tick();
    }
  }
  async function feed(x) {                                     // audio in real time: 4096 samples = 256 ms at 16 kHz
    for (let i = 0; i + 4096 <= x.length; i += 4096) { if (mic.node && mic.node.onaudioprocess) mic.node.onaudioprocess({ inputBuffer: { getChannelData: () => x.subarray(i, i + 4096) } }); await run(256); }
  }
  return { E: win.EARS, clock, run, feed, mic, log };
}

(async () => {
  // ================= 1. lane hints: CPU per frame =================
  {
    async function cpu(q) {
      const p = await livePage('sunol', q, { record: false });
      const s = p.spot('D3'), now = p.clock.t, theirs = p.F.SPOTS.filter((x) => x.side === 'them' && x.bi >= 0);
      const players = [0, 3, 6, 9, 12].map((k, i) => ({ id: 'e' + i, team: 'them', x: theirs[k].x, y: theirs[k].y, spot: theirs[k].name, seenAt: now - 1000 * i, src: 'call' }));
      p.send({ players, me: { x: s.x, y: s.y, spot: s.name }, point: { startedAt: now - 20000, lengthSec: 600 } });
      for (let i = 0; i < 3; i++) { p.beat(); await p.advance(1000, 16); }
      const f0 = p.H().perf, c0 = process.cpuUsage();
      for (let i = 0; i < 12; i++) { p.beat(); await p.advance(1000, 16); }
      const c = process.cpuUsage(c0), fr = p.H().perf.frames - f0.frames;
      return { ms: (c.user + c.system) / 1000 / fr, lanes: (p.FL().L || []).length };
    }
    const on = await cpu(''), off = await cpu('&lanes=0'), none = await cpu('&guesses=0&lanes=0');
    measure('CPU ms/frame, flow on (lanes + guesses)', on.ms.toFixed(3) + ' (v0.7.3: ~10.3)');
    measure('CPU ms/frame, lanes off', off.ms.toFixed(3) + '; flow off: ' + none.ms.toFixed(3));
    check('1 lane hints are drawn (2 lanes in this scene)', on.lanes >= 1, on.lanes);
    check('1 lane hints cost little per frame: flow on under 1.5 ms/frame (v0.7.3 ~10 ms)', on.ms < 1.5, on.ms.toFixed(3));
    check('1 ...and under 1 ms/frame more than lanes off', on.ms - off.ms < 1.0, (on.ms - off.ms).toFixed(3));
  }

  // ================= 2. the microphone comes back by itself =================
  {
    // 2a ears.js: the server's speech is still starting, then ready
    let ready = false;
    const env = earsEnv((u) => u === 'ears' ? Promise.resolve(res(200, ready ? { ok: true } : { ok: false, error: 'starting' })) : Promise.resolve(res(/end=1/.test(u) ? 200 : 204, { ok: true, text: '' })));
    const states = [];
    const h = env.E.start({ ear: 'g', live: true, onState: (s, d) => states.push(s + (d ? ':' + d : '')), onText() {} });
    await env.feed(hush(4096 * 4));
    check('2a server "starting": the lens waits (state wait), never gives up', h.state === 'wait' && !states.some((s) => /^noserver/.test(s)), states);
    ready = true; await env.feed(hush(4096 * 24));            // ~6 s
    check('2a ...and is on by itself once the server is ready (asked again 5 s later)', h.state === 'on' && h.checks >= 2, { state: h.state, checks: h.checks, states });
    measure('mic recovery after the server is ready', 'checks=' + h.checks + ', states ' + states.join(' > '));
  }
  {
    // 2b ears.js: one POST answers 503 mid-game
    let n503 = 0;
    const env = earsEnv((u) => {
      if (u === 'ears') return Promise.resolve(res(200, { ok: true }));
      if (n503++ === 0) return Promise.resolve(res(503, { ok: false }));
      return Promise.resolve(res(/end=1/.test(u) ? 200 : 204, { ok: true, text: 'one on their snake two' }));
    });
    const states = [], texts = [];
    const h = env.E.start({ ear: 'g', live: true, onState: (s) => states.push(s), onText: (t) => texts.push(t) });
    await env.feed(hush(4096 * 3)); await env.feed(voiced(16000, 140, 0.3)); await env.feed(hush(4096 * 4));
    check('2b a single 503: waits, not noserver', states.includes('wait') && !states.includes('noserver'), states);
    await env.feed(hush(4096 * 24));
    await env.feed(voiced(16000, 140, 0.3)); await env.feed(hush(4096 * 4));
    check('2b ...back on by itself, and the next callout is heard', h.state === 'on' && texts.length >= 1, { state: h.state, texts, states });
  }
  {
    // 2c ears.js: uploads stall 30 s (each request gives up at 6 s); stale utterances are dropped, the fresh one is dated
    let stallUntil = 0, saidMeta = [];
    const env = earsEnv((u, o, clock) => {
      if (u === 'ears') return Promise.resolve(res(200, { ok: true }));
      if (clock.t < stallUntil) return new Promise(() => {});  // never answers
      return Promise.resolve(res(/end=1/.test(u) ? 200 : 204, { ok: true, text: 'utterance' }));
    });
    const h = env.E.start({ ear: 'g', live: true, onState() {}, onText: (t, m) => saidMeta.push({ at: env.clock.t, m }) });
    await env.feed(hush(4096 * 3));
    stallUntil = env.clock.t + 30000;
    for (let k = 0; k < 10; k++) { await env.feed(voiced(16000 * 1.2, 140, 0.3)); await env.feed(hush(4096 * 7)); }
    const t0 = env.clock.t; await env.feed(voiced(16000 * 1.2, 140, 0.3)); const tEnd = env.clock.t; await env.feed(hush(4096 * 30));
    const late = saidMeta.map((x) => x.at - (x.m.saidAt || 0));
    check('2c stalled uploads give up after 6 s each (timeouts counted)', h.timeouts >= 1, h.timeouts);
    check('2c no words reach the lens more than 5 s after he stopped saying them (1.2 s phrase + 0.45 s end), and stale ones were dropped', late.every((x) => x < 5000 + 1700) && h.dropped >= 3, { late, dropped: h.dropped });
    check('2c the callout said after the stall is delivered, dated when he said it (saidAt), under 5 s late', saidMeta.length >= 1 && Math.abs(saidMeta[saidMeta.length - 1].m.saidAt - t0) < 1500 && late[late.length - 1] < 5000, { n: saidMeta.length, saidAt: saidMeta.length ? saidMeta[saidMeta.length - 1].m.saidAt - t0 : null, late });
    measure('stalled uploads', 'timeouts=' + h.timeouts + ' dropped=' + h.dropped + ' delivered=' + saidMeta.length + ' lag(ms)=' + JSON.stringify(late.map((x) => x - (tEnd - t0))));
  }
  {
    // 2d ears.js: the audio stops (suspended / stalled with no 'ended'), then comes back
    const env = earsEnv((u) => u === 'ears' ? Promise.resolve(res(200, { ok: true })) : Promise.resolve(res(204)));
    const states = [];
    const h = env.E.start({ ear: 'g', live: true, onState: (s, d) => states.push(s + (d ? ':' + d : '')), onText() {} });
    await env.feed(hush(4096 * 8));
    env.mic.ctx.state = 'suspended'; env.mic.ctx.onstatechange && env.mic.ctx.onstatechange();
    check('2d AudioContext suspended: resume() is asked for at once', env.mic.resumed >= 1, env.mic.resumed);
    await env.run(6000);                                       // no audio for 6 s
    check('2d no audio for 4 s: the capture is restarted, state wait (MIC WAIT on the lens)', h.restarts >= 1 && h.state === 'wait' && env.mic.asked >= 2, { restarts: h.restarts, state: h.state, asked: env.mic.asked });
    await env.feed(hush(4096 * 4));
    check('2d audio again: on by itself', h.state === 'on', states);
  }
  {
    // 2e the lens: GET /ears says "starting" for 5 s; then one 503; then the audio stalls 8 s
    const cfg = { mic: {} }; let ready = false, n503 = 0;
    cfg.earsGet = () => ready ? { ok: true } : { ok: false, error: 'starting' };
    cfg.earsPost = (u) => { if (cfg.fail503 && n503++ === 0) return Promise.resolve(res(503, { ok: false })); return Promise.resolve(res(/end=1/.test(u) ? 200 : 204, { ok: true, text: '' })); };
    const p = await livePage('maui', '', { record: false, extend: ctl(cfg) });
    const s1 = p.spot('S1');
    p.send({ players: [], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: null });
    for (let i = 0; i < 20; i++) { p.beat(); cfg.mic.pump(); await p.advance(250, 50); }
    let d = p.H.paintAt({ state: undefined });
    check('2e server still starting: lens says MIC WAIT (not NO MIC), and does not give up', p.H().mic.state === 'wait' && p.H().mic.earsGone === false && /MIC WAIT/.test(statusWords(d)), { mic: p.H().mic, status: statusWords(d) });
    ready = true; const tR = p.clock.t; let back = -1;
    for (let i = 0; i < 80 && back < 0; i++) { p.beat(); cfg.mic.pump(); await p.advance(250, 50); if (p.H().mic.state === 'on') back = p.clock.t - tR; }
    check('2e ...the microphone is on by itself after the server is ready', back >= 0 && back <= 16000, back);
    measure('lens mic recovery after the server got ready', back + ' ms');
    cfg.fail503 = true;
    for (let k = 0; k < 6; k++) { p.beat(); cfg.mic.pump(k < 4 ? voiced(4096, 140, 0.3) : null); await p.advance(250, 50); }
    for (let i = 0; i < 8; i++) { p.beat(); cfg.mic.pump(); await p.advance(250, 50); }
    const afterOne = p.H().mic.state;
    let back2 = -1; const t5 = p.clock.t;
    for (let i = 0; i < 100 && back2 < 0; i++) { p.beat(); cfg.mic.pump(); await p.advance(250, 50); if (p.H().mic.state === 'on') back2 = p.clock.t - t5; }
    check('2e one 503 mid-game: MIC WAIT, then on again by itself (no earsGone)', afterOne === 'wait' && back2 >= 0 && !p.H().mic.earsGone, { afterOne, back2, mic: p.H().mic });
    measure('lens mic recovery after one 503', back2 + ' ms');
    for (let i = 0; i < 32; i++) { p.beat(); await p.advance(250, 50); }   // 8 s with no audio frames
    d = p.H.paintAt({ state: undefined });
    const ears = p.H().mic.ears || {};
    check('2e audio stalls 8 s: capture restarted, lens says MIC WAIT', ears.restarts >= 1 && /MIC WAIT/.test(statusWords(d)), { ears, status: statusWords(d) });
    let back3 = -1; const t6 = p.clock.t;
    for (let i = 0; i < 40 && back3 < 0; i++) { p.beat(); cfg.mic.pump(); await p.advance(250, 50); if (p.H().mic.state === 'on') back3 = p.clock.t - t6; }
    check('2e ...audio back: on by itself', back3 >= 0, back3);
  }
  {
    // 2f the lens dates a callout by when he said it (meta.saidAt), not by when the words came back
    const cfg = { mic: {} };
    cfg.earsPost = (u, o, setT) => /end=1/.test(u) ? new Promise((r) => setT(() => r(res(200, { ok: true, text: 'one on their snake two' })), 2500)) : Promise.resolve(res(204));
    const p = await livePage('maui', '', { record: false, extend: ctl(cfg) });
    const s1 = p.spot('S1');
    p.send({ players: [], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: p.clock.t - 5000, lengthSec: 600 } });
    for (let i = 0; i < 12; i++) { p.beat(); cfg.mic.pump(); await p.advance(256, 64); }
    for (let i = 0; i < 80 && !p.H.quiet(); i++) { p.beat(); cfg.mic.pump(); await p.advance(256, 64); }
    const tSaid = p.clock.t;
    for (let k = 0; k < 5; k++) { cfg.mic.pump(voiced(4096, 140, 0.3)); await p.advance(256, 64); }
    for (let i = 0; i < 30; i++) { p.beat(); cfg.mic.pump(); await p.advance(256, 64); }
    const calls = cfg.log.filter((x) => x.method === 'POST' && /^state/.test(x.u) && /"call"/.test(x.body || '')).map((x) => ({ at: JSON.parse(x.body).call.at, sent: x.at }));
    const c = calls[calls.length - 1];
    check('2f a callout heard 2.5 s after it was said is dated when it was said (call.at), not when the words came back', !!c && c.sent - c.at >= 2000 && Math.abs(c.at - tSaid) < 1200, c ? { atMinusSaid: c.at - tSaid, sentMinusAt: c.sent - c.at } : calls);
  }

  // ================= 3. a slow probe is not a lost link =================
  {
    const cfg = { mic: {} }; let slow = 0;
    cfg.timeDelay = () => (slow > 0 ? (slow--, 3500) : 20);
    const p = await livePage('maui', '', { extend: ctl(cfg) });
    const s1 = p.spot('S1'), te = p.spot('their S2'), now = p.clock.t;
    p.send({ players: [{ id: 'e1', team: 'them', x: te.x, y: te.y, spot: te.name, seenAt: now, src: 'call' }], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: now - 5000, lengthSec: 600 } });
    for (let i = 0; i < 30; i++) { if (i % 10 === 0) p.beat(); cfg.mic.pump(); await p.advance(100, 50); }
    slow = 1; let off = 0, slowWord = false;
    for (let i = 0; i < 100; i++) { if (i % 10 === 0) p.beat(); if (i % 2 === 0) cfg.mic.pump(); await p.advance(100, 50); const d = p.H().dbg; if (d && d.noSignal) off += 100; if (d && /LINK SLOW/.test(statusWords(d))) slowWord = true; }
    check('3 one 3.5 s probe while heartbeats arrive: NO LINK for 0 ms, marks stay (v0.7.3: ~2000 ms)', off === 0, off);
    check('3 ...the lens says LINK SLOW meanwhile (status word, the map stays up)', slowWord);
    measure('NO LINK time on one slow probe', off + ' ms');
    const r = await sayQuiet(p, 'one on their dorito two');
    check('3 ...and a callout is taken (not refused as "no signal")', r && r.parse && r.parse.kind === 'event' && !/No signal/i.test(r.said || ''), r && r.said);
    slow = 1000; let offAt = -1; const t0 = p.clock.t;  // every probe slow from now on: messages all late
    for (let i = 0; i < 400 && offAt < 0; i++) { if (i % 10 === 0) p.beat(); await p.advance(100, 50); if (p.H().dbg && p.H().dbg.noSignal) offAt = p.clock.t - t0; }
    check('3 probes slow 3 times in a row: then NO LINK (a link every message of which is late is still caught)', offAt > 0 && offAt < 20000, offAt);
    measure('NO LINK after sustained slowness', offAt + ' ms');
  }

  // ================= 4. callouts and "new point" sent again =================
  {
    const cfg = {}; let failN = 2;
    cfg.postFail = (b) => /"call"/.test(b || '') && failN-- > 0;
    const p = await livePage('maui', '', { extend: ctl(cfg) });
    const s1 = p.spot('S1'), now = p.clock.t, base = { players: [], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: now - 5000, lengthSec: 600 } };
    p.send(base); await hb(p, 2000);
    p.H.hear('one on their snake two'); await p.advance(200);
    const b1 = (p.H().dbg.enemies || []).length;
    p.send(Object.assign({}, base, { players: [{ id: 'm9', team: 'us', x: s1.x, y: s1.y + 5, seenAt: p.clock.t, src: 'call' }] })); await p.advance(100);
    const b2 = (p.H().dbg.enemies || []).length;
    await hb(p, 6000);
    const sent = cfg.log.filter((x) => x.method === 'POST' && /"call"/.test(x.body || '')).length;
    check('4 a callout whose POST failed stays on the lens over the server\'s next state', b1 === 1 && b2 === 1, { b1, b2 });
    check('4 ...and is sent again until the server has it', sent === 3 && p.H().net.acked >= 1 && p.H().net.queued === 0, { sent, net: p.H().net });
  }
  {
    const cfg = {};
    const p = await livePage('maui', '', { extend: ctl(cfg) });
    const s2 = p.spot('S2'), now = p.clock.t, te = p.spot('their D2');
    const old = { players: [{ id: 'x1', team: 'them', x: te.x, y: te.y, out: true, outAt: now - 1000, seenAt: now - 1000, src: 'call' }], me: { x: s2.x, y: s2.y, spot: 'S2' }, alive: { us: 3, them: 0 }, point: null };
    p.send(old); await hb(p, 2000);
    cfg.postFail = () => true;                                 // uplink dead, and no heartbeat: NO LINK
    await p.advance(4000);
    const off = !!(p.H().dbg && p.H().dbg.noSignal);
    for (let i = 0; i < 80 && !p.H.quiet(); i++) await p.advance(250, 50);
    const r = p.H.hear('jarvis new point');
    await p.advance(15000);                                    // still down 15 s (longer than the 8 s "me" hold)
    const n0 = cfg.log.length;
    cfg.postFail = null;
    p.send(Object.assign({}, old)); await p.advance(300);      // link back: the server still has the old room
    const sentNp = cfg.log.slice(n0).filter((x) => x.method === 'POST' && /"newPoint":true/.test(x.body || '')).length;
    const dOld = p.H().dbg;
    // the server now has it: its next state is the new point's
    p.send({ players: [], me: { x: p.F.SPOTS.find((s) => s.name === 'BASE').x, y: p.F.SPOTS.find((s) => s.name === 'BASE').y, spot: 'BASE' }, point: null }); await hb(p, 2000);
    check('4 "new point" said during a drop (offline): queued and sent when the link is back', off && r && sentNp >= 1, { off, said: r && r.said, sentNp });
    check('4 ...the server\'s old room does not pull the lens back (you stay on BASE)', /BASE/.test(String(dOld.you || dOld.at || '')), { you: dOld.you, at: dOld.at });
    check('4 ...and the queue is empty afterwards', p.H().net.queued === 0, p.H().net);
  }

  // ================= 5. HEARD after "new point", and its age limit =================
  {
    const p = await livePage('maui');
    const s1 = p.spot('S1');
    p.send({ players: [], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: p.clock.t - 5000, lengthSec: 600 } });
    await sayQuiet(p, 'one on their snake two'); await hb(p, 2000, 1000, 100);
    let d = p.H.paintAt({ state: undefined });
    const before = heardWords(d);
    await sayQuiet(p, 'jarvis new point'); await hb(p, 1000, 1000, 100);
    d = p.H.paintAt({ state: undefined });
    check('5 "new point" clears HEARD', before.length > 0 && heardWords(d).length === 0 && (d.words || []).every((w) => w.t !== 'HEARD'), { before, after: heardWords(d) });
    await sayQuiet(p, 'one on their dorito two'); await hb(p, 40000, 1000, 200);
    d = p.H.paintAt({ state: undefined }); const at40 = heardWords(d);
    await hb(p, 6000, 1000, 200);
    d = p.H.paintAt({ state: undefined }); const at46 = heardWords(d);
    check('5 HEARD still shown at 40 s, gone at 46 s (no more "99s ago")', at40.length > 0 && at46.length === 0 && !(d.words || []).some((w) => /99s ago/.test(w.t)), { at40, at46 });
  }

  // ================= 6. the point is on after "new point" (GPS off, nothing called) =================
  {
    const p = await livePage('maui');
    const BASE = p.spot('BASE');
    const atBase = { players: [], me: { x: BASE.x, y: BASE.y, spot: 'BASE' }, point: null };
    p.send(atBase); await hb(p, 2000);
    await sayQuiet(p, 'jarvis new point'); await hb(p, 3000, 1000, 100);
    const b3 = p.H().between;
    await hb(p, 7000, 1000, 100);
    const d10 = p.H.paintAt({ state: undefined, spotter: false }), b10 = p.H().between;
    await hb(p, 60000, 1000, 200);
    const d70 = p.H.paintAt({ state: undefined, spotter: false }), b70 = p.H().between;
    check('6 3 s after "new point": still between points (the swipe and the side hint work)', b3 === true, b3);
    check('6 10 s after "new point", no callout, GPS off: the point is on (guesses shown)', b10 === false && (d10.guesses || []).length > 0, { b10, guesses: (d10.guesses || []).length });
    check('6 70 s in, still at BASE with nothing called: still on (not between points)', b70 === false, { b70, hint: d70.hint });
    // first callout before the 8 s: on at once
    await sayQuiet(p, 'jarvis new point'); await hb(p, 1000, 1000, 100);
    const bA = p.H().between;
    await sayQuiet(p, 'three left', 50); await p.advance(300, 100);
    check('6 the first callout after "new point" starts the point at once', bA === true && p.H().between === false, { bA, after: p.H().between });
  }

  // ================= 7. HEARD shows the callout as marked; the bunker is never cut =================
  {
    const p = await livePage('maui');
    const s1 = p.spot('S1'); p.send({ players: [], me: { x: s1.x, y: s1.y, spot: 'S1' }, point: { startedAt: p.clock.t - 5000, lengthSec: 600 } });
    const strip = async (said) => { await sayQuiet(p, said); return heardWords(p.H.paintAt({ state: undefined })); };
    const a = await strip('too on there dorito for'), b = await strip('i\'m in snake two'), c = await strip('i am out');
    check('7 "too on there dorito for" (marked: 2 at their D4) shows 2 THEIR D4, not the raw words', a.join(' ') === '2 THEIR D4', a);
    check('7 "i\'m in snake two" shows ME S2; "i am out" shows YOU OUT', b.join(' ') === 'ME S2' && c.join(' ') === 'YOU OUT', [b, c]);
    for (const scale of ['1', '1.1']) {
      process.env.STUB_W_SCALE = scale;
      let cut = 0, n = 0, small = 0; const ex = [];
      for (const fid of ['maui', 'sunol']) {
        const q = await livePage(fid);
        const q1 = q.spot('S1'); q.send({ players: [], me: { x: q1.x, y: q1.y, spot: 'S1' }, point: { startedAt: q.clock.t - 5000, lengthSec: 600 } });
        const spoken = (name) => name.replace(/^their /, '').toLowerCase().replace(/\bs(\d+)\b/, 'snake $1').replace(/\bd(\d+)\b/, 'dorito $1').replace(/\b50\b/, 'fifty');
        for (const s of q.F.SPOTS.filter((x) => x.side === 'them' && x.bi >= 0)) for (const pre of ['one on their ', 'two in their ']) {
          const said = pre + spoken(s.name), r = await sayQuiet(q, said);
          if (!r.parse || r.parse.kind !== 'event') continue;
          const d = q.H.paintAt({ state: undefined });
          const words = (d.words || []).filter((w) => w.role === 'heard' && w.t !== 'HEARD' && !/s ago$/.test(w.t));
          const lines = words.map((w) => w.t), last = s.name.replace(/^their /, '').toUpperCase().split(' ').pop();
          n++; if (!lines.join(' ').includes(last) || words.some((w) => w.box[2] - w.box[0] > 94 * 1.0 + 1)) { cut++; if (ex.length < 6) ex.push(fid + ' "' + said + '" -> ' + JSON.stringify(lines)); }
          if (words.some((w) => w.size < 14)) small++;
        }
      }
      check('7 text width x' + scale + ': the bunker is never cut from HEARD, no line wider than the strip, no word under 14 px', cut === 0 && small === 0 && n > 30, { cut, n, small, ex });
      measure('HEARD bunker cut at width x' + scale, cut + '/' + n + ' (v0.7.3: 18/38 at x1, 33/38 at x1.1)');
    }
    delete process.env.STUB_W_SCALE;
  }

  // ================= 8. lane hints, guesses and the zone strip =================
  {
    const N = 4; let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = (a) => a[Math.floor(rnd() * a.length)];
    const ptSeg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0; return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]); };
    const tally = { LL: 0, LS: 0, LM: 0, ZS: 0, GD: 0, B: 0 }, ex = {}; let frames = 0, laneSegs = 0, guessesSeen = 0;
    const bad = (k, m) => { tally[k]++; (ex[k] = ex[k] || []).length < 3 && ex[k].push(m); };
    for (const fid of ['maui', 'sunol']) for (const right of [false, true]) {
      const p = await livePage(fid); p.H.side(right);
      const ours = p.F.SPOTS.filter((s) => s.side === 'us' && s.bi >= 0), theirs = p.F.SPOTS.filter((s) => s.side === 'them' && s.bi >= 0);
      for (const me of ours) for (let k = 0; k < N; k++) {
        const now = p.clock.t, players = [];
        for (let i = 0; i < 5; i++) { const s = pick(theirs), kd = pick(['now', 'last', 'call', 'call', 'ghost', 'out']); const pl = { id: 'e' + i, team: 'them', x: s.x, y: s.y, spot: s.name, seenAt: now - (kd === 'now' ? 200 : kd === 'last' ? 5000 : kd === 'call' ? 2000 : kd === 'ghost' ? 15000 : 4000) }; if (kd === 'call') pl.src = 'call'; if (kd === 'out') { pl.out = true; pl.outAt = now - 2000; } players.push(pl); }
        const st = { players, me: { x: me.x, y: me.y, spot: me.name }, point: { startedAt: now - 1000 * (5 + Math.floor(rnd() * 80)), lengthSec: 600 }, alive: { us: 4, them: 5 }, shot: rnd() < 0.4 ? { id: 'e0', at: now - 500 } : null };
        const d = p.H.paintAt({ state: st }), f = p.frame(); frames++;
        if (!d || d.noSignal) continue;
        const ME = [d.meAt[0], d.meAt[1]];
        const red = (d.laneAt || []).map((l) => [[l[1], l[2]], ME]);
        const marks = (d.marks || []).map((m) => ({ x: m.x, y: m.y, r: m.kind === 'now' ? 6.5 : 8.5 }));
        for (const l of d.laneHints || []) for (const s of l.segs) {
          laneSegs++;
          const a = [s[0], s[1]], b = [s[2], s[3]];
          for (const r of red) { let close = 0; for (let i = 0; i <= 10; i++) { const q = [a[0] + (b[0] - a[0]) * i / 10, a[1] + (b[1] - a[1]) * i / 10]; if (ptSeg(q, r[0], r[1]) < 3) close++; } if (close >= 1 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 4) bad('LL', fid + ' ' + me.name + ' lane→' + l.target + ' within 3 px of a red line'); }
          if (d.shot) for (let i = 0; i <= 40; i++) { const q = [a[0] + (b[0] - a[0]) * i / 40, a[1] + (b[1] - a[1]) * i / 40]; if (Math.hypot(q[0] - d.shot.x, q[1] - d.shot.y) < d.shot.r + 3) { bad('LS', fid + ' ' + me.name + ' lane→' + l.target + ' inside the shooter ring + 3 px'); break; } }
          for (const m of marks) if (ptSeg([m.x, m.y], a, b) < m.r + 1) bad('LM', fid + ' ' + me.name + ' lane through a mark');
        }
        for (const w of d.words || []) if (w.role === 'zones' && w.size < 20) bad('ZS', w.t + ' at ' + w.size + ' px');
        for (const g of d.guesses || []) {
          if (g.kind !== 'dot') continue; guessesSeen++;
          const op = f.main.find((o) => o.op === 'stroke' && o.alpha < 1 && o.subs.length === 1 && o.subs[0].pts.length > 10 && Math.hypot(o.subs[0].pts[0][0] - g.x, o.subs[0].pts[0][1] - g.y) < 8 && Math.abs(Math.hypot(o.subs[0].pts[0][0] - g.x, o.subs[0].pts[0][1] - g.y) - 5) < 1.5);
          if (!op || !op.dash) bad('GD', fid + ' guess ' + (g.spot || g.zone) + ' not dotted');
        }
        for (const o of f.main) if (o.op === 'image' && o.full && o.alpha !== 1) bad('B', 'field layer at alpha ' + o.alpha);
      }
    }
    check('8 lane hints never on a red open-lane line (within 3 px)', tally.LL === 0, ex.LL || 0);
    check('8 lane hints keep 3 px clear of the shooter\'s ring', tally.LS === 0, ex.LS || 0);
    check('8 lane hints never through a mark', tally.LM === 0, ex.LM || 0);
    check('8 lane hints still drawn (some stretches left)', laneSegs > 50, laneSegs);
    check('9 guess rings are dotted (unlike "last seen" rings)', tally.GD === 0 && guessesSeen > 0, { bad: ex.GD || 0, guessesSeen });
    check('9 zone strip words at 20 px or more', tally.ZS === 0, ex.ZS || 0);
    check('9 bunkers (the field layer) always drawn at full brightness', tally.B === 0, ex.B || 0);
    measure('overlap scan', frames + ' frames, ' + laneSegs + ' lane stretches: LL ' + tally.LL + ', LS ' + tally.LS + ', LM ' + tally.LM + ' (v0.7.3 overlap.js: LL 64, LS 14 at N=6)');
  }
  console.log('\nTOTAL ' + (total - fails) + ' / ' + total);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
