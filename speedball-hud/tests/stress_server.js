// Stress and fuzz the team server (server.js) on this computer only. Starts its own copy on a random localhost port with
// its rooms in a temp dir, then: 200 live SSE clients, 50 posts/s for STRESS_SECS (default 120 s) with post -> SSE latency,
// a full day (150 points, ~5k callouts), malformed bodies and URLs on every route, 10 MB bodies, clients that drop
// mid-request, and the speech helper slow / hung / crashed (tests/doubles/fake_asr_sidecar.py). Prints numbers; exits 1
// if the server died. Usage:  node tests/stress_server.js [--secs 120] [--clients 200] [--server path/to/server.js]
//   HUD_KEY=... is passed through (the client side then sends it).
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SERVER = path.resolve(arg('server', path.join(ROOT, 'server.js')));
const SECS = Number(arg('secs', process.env.STRESS_SECS || 120)), NCLIENTS = Number(arg('clients', 200));
const KEY = process.env.HUD_KEY || '';
const FAKE = path.join(__dirname, 'doubles', 'fake_asr_sidecar.py');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hudstress-'));
const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });
let PORT = 0, proc = null;
const kq = () => (KEY ? '&key=' + encodeURIComponent(KEY) : '');

function freePort() { return new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
async function start(env) {
  if (proc) await stop();
  PORT = await freePort();
  // ASR_PYTHON points at a small shell wrapper that runs the fake helper whatever script it is given (works with any server.js)
  const wrap = path.join(tmp, 'py.sh');
  fs.writeFileSync(wrap, '#!/bin/sh\nexec python3 ' + JSON.stringify(FAKE) + '\n'); fs.chmodSync(wrap, 0o755);
  const e = Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: path.join(tmp, 'data', 'rooms.json'), ASR_PYTHON: wrap }, env);
  proc = spawn(process.execPath, [SERVER], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.out = ''; proc.stdout.on('data', (d) => (proc.out += d)); proc.stderr.on('data', (d) => (proc.out += d));
  proc.dead = null; proc.on('exit', (c, s) => { if (proc) proc.dead = c + '/' + s; });
  for (let i = 0; i < 100; i++) { try { await req('GET', '/time'); return; } catch (_) { await sleep(50); } }
  throw new Error('server did not start: ' + proc.out);
}
function stop() { return new Promise((res) => { const p = proc; proc = null; if (!p || p.exitCode !== null) return res(); p.once('exit', res); p.kill('SIGKILL'); }); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function rss() { try { return Math.round(Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + proc.pid + '/status', 'utf8'))[1]) / 1024); } catch (_) { return -1; } }
function req(method, p, body, headers, timeout) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, agent, headers: Object.assign({}, headers || {}, KEY ? { 'X-HUD-Key': KEY } : {}) }, (s) => {
      const parts = []; s.on('data', (c) => parts.push(c)); s.on('end', () => res({ status: s.statusCode, headers: s.headers, body: Buffer.concat(parts).toString() }));
    });
    r.setTimeout(timeout || 15000, () => r.destroy(new Error('timeout')));
    r.on('error', rej);
    if (body != null) r.end(body); else r.end();
  });
}
const postJ = (p, o) => req('POST', p, typeof o === 'string' ? o : JSON.stringify(o), { 'content-type': 'application/json' });
function pct(a, q) { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; }

// one SSE client: calls onMsg(eventName, data) for each event
function sseClient(room, onMsg) {
  const c = { open: false, n: 0 };
  c.req = http.get({ host: '127.0.0.1', port: PORT, path: '/events?room=' + room + kq(), agent: false }, (s) => {
    c.status = s.statusCode; c.open = s.statusCode === 200; let buf = ''; s.setEncoding('utf8');
    s.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const blk = buf.slice(0, i); buf = buf.slice(i + 2); let ev = 'message', data = '';
        blk.split('\n').forEach((l) => { if (l.startsWith('event: ')) ev = l.slice(7); else if (l.startsWith('data: ')) data += l.slice(6); });
        if (data) { c.n++; try { onMsg(ev, JSON.parse(data)); } catch (_) {} }
      }
    });
    s.on('end', () => (c.open = false));
  });
  c.req.on('error', () => (c.open = false));
  c.close = () => c.req.destroy();
  return c;
}

const SPOTS = ['S1', 'their S1', 'S2', 'their S2', 'S50', 'their S50', 'CENTER', 'their CENTER', 'D50', 'their D50', 'D1', 'their D1', 'D2', 'their D2', 'D3', 'their D3'];
const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const callout = () => ({ call: { at: Date.now(), said: 'stress', events: [{ t: rnd(['enemy', 'shot', 'mate']), spot: rnd(SPOTS) }] } });
const results = {};

async function phaseLoad() {
  await start({ ASR: 'off' });
  const before = rss();
  const lat = [], want = new Map(); let got = 0;
  const clients = [];
  for (let i = 0; i < NCLIENTS; i++) { let last = null; clients.push(sseClient('maui', (ev, d) => {
    if (ev !== 'message' || !d.state || !d.state.me || d.state.me.x === last) return;
    last = d.state.me.x; const t = want.get(last); if (t) { lat.push(Date.now() - t); got++; }
  })); }
  await sleep(1500);
  const open = clients.filter((c) => c.open).length;
  // 50 posts/s: 45 callouts + 5 latency probes ({me} with a unique x)
  let sent = 0, errs = 0, codes = {}, probe = 0; const t0 = Date.now();
  while (Date.now() - t0 < SECS * 1000) {
    const tick = Date.now();
    for (let k = 0; k < 50; k++) {
      let body;
      if (k % 10 === 0) { probe++; const x = 100 + (probe % 800) + (probe / 1e6); want.set(x, Date.now()); body = { me: { x, y: 30, spot: 'D1' } }; }
      else body = callout();
      sent++;
      postJ('/state?room=maui' + kq(), body).then((r) => { codes[r.status] = (codes[r.status] || 0) + 1; }, () => errs++);
      await sleep(Math.max(0, 20 - (Date.now() - tick) % 20));
    }
    await sleep(Math.max(0, 1000 - (Date.now() - tick)));
  }
  await sleep(1500);
  const mid = rss();
  results.load = { secs: SECS, clientsOpen: open + '/' + NCLIENTS, posts: sent, postErrors: errs, codes, deliveries: got, expected: probe * open,
    latencyP50: pct(lat, 0.5), latencyP99: pct(lat, 0.99), latencyMax: pct(lat, 1), rssBeforeMB: before, rssAfterMB: mid };
  clients.forEach((c) => c.close());
  await sleep(1500);
  // are the dropped clients forgotten? a ping reports how many lenses are listening
  const r = await postJ('/pings?room=maui' + kq(), { v: 1, frame: { capturedAt: Date.now() }, obs: [], sentAt: Date.now() });
  try { results.load.lensesAfterAllClosed = JSON.parse(r.body).lenses; } catch (_) { results.load.lensesAfterAllClosed = r.status; }
  results.load.alive = !proc.dead;
}

async function phaseDay() {
  await start({ ASR: 'off' });
  const before = rss(); let n = 0, bad = 0; const t0 = Date.now();
  const watchers = [sseClient('maui', () => {}), sseClient('maui', () => {})];
  for (let p = 0; p < 150; p++) {
    let r = await postJ('/state?room=maui' + kq(), { call: { newPoint: true, lengthSec: 300 } }); if (r.status !== 204) bad++;
    const batch = [];
    for (let c = 0; c < 33; c++) { n++; batch.push(postJ('/state?room=maui' + kq(), callout()).then((x) => { if (x.status !== 204) bad++; })); }
    batch.push(postJ('/state?room=maui' + kq(), { me: { x: 40, y: 30 } }));
    await Promise.all(batch);
    if (p % 10 === 0) await postJ('/state?room=maui' + kq(), { call: { undo: true } });
  }
  await sleep(2000);
  const st = JSON.parse((await req('GET', '/state?room=maui' + kq())).body);
  let logBytes = 0; try { logBytes = fs.statSync(path.join(tmp, 'data', 'callouts.jsonl')).size; } catch (_) {}
  results.day = { callouts: n, notAccepted: bad, secs: Math.round((Date.now() - t0) / 1000), rssBeforeMB: before, rssAfterMB: rss(),
    playersAtEnd: st.state && st.state.players ? st.state.players.length : null, calloutLogKB: Math.round(logBytes / 1024), alive: !proc.dead };
  watchers.forEach((c) => c.close());
}

async function phaseFuzz() {
  await start({ ASR: 'off' });
  const routes = ['/state', '/layout', '/pings', '/glance', '/ears', '/events', '/time', '/hud', '/'];
  const bodies = ['', '{', 'null', '[]', '"x"', '5', 'true', '{"call":null}', '{"call":[]}', '{"call":{"events":"x"}}', '{"call":{"events":[null,1,"a",{"t":"enemy"}]}}',
    '{"state":{"players":"x"}}', '{"state":{"players":[{"x":1e308,"y":"a"}]}}', '{"state":{"point":5}}', '{"state":[]}', '{"me":{"x":"1","y":2}}', '{"me":{"x":1e999,"y":2}}',
    '{"lead":{"id":"' + 'a'.repeat(99) + '","mic":true}}', '{"layout":{"pieces":"x"}}', '{"layout":{"pieces":[null,1,{"x":"a"}],"format":"truesize"}}', '{"layout":{"pieces":[]},"replace":true}',
    '{"__proto__":{"polluted":1},"call":{"events":[]}}', '{"constructor":{"prototype":{"polluted":1}}}', '\u0000\u0001\u0002', '\ud800', '{"frame":{},"obs":[{"bearing":"x"}]}',
    '{"kind":"turn","at":-1,"sentAt":1e20}', JSON.stringify({ call: { events: Array(1000).fill({ t: 'enemy', spot: 'S1' }) } }),
    JSON.stringify({ state: { players: Array(500).fill({ x: 1, y: 1, id: 'x'.repeat(100) }) } })];
  const queries = ['', '?room=', '?room=' + encodeURIComponent('../../etc'), '?room=' + 'z'.repeat(5000), '?room=maui&room=sunol', '?room=%ZZ', '?ear=a&seq=-1', '?ear=a&seq=1e9&end=1',
    '?ear=' + '%00'.repeat(10) + '&seq=0&end=1', '?ear=a&seq=0&rate=44100', '?ear=a&seq=0&enc=zz&end=1'];
  let n = 0, codes = {}, errs = 0;
  for (const r of routes) for (const q of queries) for (const b of bodies) for (const m of ['POST', 'PUT', 'GET']) {
    if (m === 'GET' && r === '/events') continue;
    n++;
    try { const x = await req(m, r + q + (q ? '' : '?') + kq().replace(/^&/, q ? '&' : ''), m === 'GET' ? null : b, { 'content-type': 'application/json' }, 3000); codes[x.status] = (codes[x.status] || 0) + 1; } catch (_) { errs++; }
  }
  // raw junk on the socket: bad request lines, bad URLs, a header flood
  const raws = ['GET //x:99999/ HTTP/1.1\r\nHost: a\r\n\r\n', 'GET /\\\\evil HTTP/1.1\r\nHost: a\r\n\r\n', 'GARBAGE\r\n\r\n', 'GET /../../etc/passwd HTTP/1.1\r\nHost: a\r\n\r\n',
    'GET /%2e%2e/%2e%2e/etc/passwd HTTP/1.1\r\nHost: a\r\n\r\n', 'GET /..%2f..%2fserver.js HTTP/1.1\r\nHost: a\r\n\r\n', 'GET /../data/callouts.jsonl HTTP/1.1\r\nHost: a\r\n\r\n',
    'GET /%2e%2e/data/rooms.json HTTP/1.1\r\nHost: a\r\n\r\n', 'GET /../server.js HTTP/1.1\r\nHost: a\r\n\r\n', 'POST /state?room=a HTTP/1.1\r\nHost: a\r\nContent-Length: 99999999999\r\n\r\n{',
    'POST /state?room=a HTTP/1.1\r\nHost: a\r\nTransfer-Encoding: chunked\r\n\r\nzz\r\n'];
  const leaks = [];
  for (const raw of raws) {
    const out = await new Promise((res) => { const s = net.connect(PORT, '127.0.0.1'); let d = ''; s.on('data', (c) => (d += c)); s.on('close', () => res(d)); s.on('error', () => res(d)); s.write(raw); setTimeout(() => s.destroy(), 1000); });
    if (/root:|require\(|"pieces"|"said"/.test(out.split('\r\n\r\n').slice(1).join(''))) leaks.push(raw.split('\r\n')[0]);
  }
  results.fuzz = { requests: n, codes, clientErrors: errs, rawLeaks: leaks, alive: !proc.dead, aliveAfter: (await req('GET', '/time')).status === 200 };
}

async function phaseBig() {
  await start({ ASR: 'off' });
  const big = Buffer.alloc(10 * 1024 * 1024, 0x61), out = {};
  for (const r of ['/state?room=a', '/layout?room=a', '/pings?room=a', '/glance?room=a', '/ears?ear=a&seq=0&end=1']) {
    const t0 = Date.now(); let st;
    try { st = (await req('POST', r + kq(), big, { 'content-type': 'application/json' }, 10000)).status; } catch (e) { st = 'reset:' + e.code; }
    out[r.split('?')[0]] = st + ' in ' + (Date.now() - t0) + 'ms';
  }
  // 50 clients that drop mid-body, and 50 that never finish their headers
  const socks = [];
  for (let i = 0; i < 50; i++) { const s = net.connect(PORT, '127.0.0.1'); s.on('error', () => {}); s.write('POST /state?room=a' + kq().replace('&', '&') + ' HTTP/1.1\r\nHost: a\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"call":'); socks.push(s); }
  for (let i = 0; i < 50; i++) { const s = net.connect(PORT, '127.0.0.1'); s.on('error', () => {}); s.write('GET /hud HTTP/1.1\r\nHost: a\r\n'); socks.push(s); }
  await sleep(500); socks.slice(0, 50).forEach((s) => s.destroy());
  out.memMB = rss();
  out.aliveAfter = (await req('GET', '/time')).status === 200 && !proc.dead;
  socks.forEach((s) => s.destroy());
  results.big = out;
}

const ULAW_CHUNK = Buffer.alloc(16000, 0xff);   // 1 s of μ-law silence-ish
async function utter(ear) {
  const t0 = Date.now();
  try {
    let r = await req('POST', '/ears?ear=' + ear + '&seq=0&end=0&enc=mulaw&rate=16000' + kq(), ULAW_CHUNK, { 'content-type': 'application/octet-stream' }, 20000);
    if (r.status !== 204) return { status: r.status, ms: Date.now() - t0, body: r.body.slice(0, 80) };
    r = await req('POST', '/ears?ear=' + ear + '&seq=1&end=1&enc=mulaw&rate=16000' + kq(), ULAW_CHUNK, { 'content-type': 'application/octet-stream' }, 20000);
    return { status: r.status, ms: Date.now() - t0, body: r.body.slice(0, 80), retry: r.headers['retry-after'] };
  } catch (e) { return { status: 'err ' + e.message, ms: Date.now() - t0 }; }
}
async function phaseEars() {
  const out = {};
  // cold start: the model takes 3 s to load
  await start({ FAKE_ASR: 'ready=3000' });
  out.coldStart = await utter('c1'); out.coldStartGet = (await req('GET', '/ears' + kq().replace('&', '?'))).body;
  await sleep(3500); out.afterLoad = await utter('c2');
  // 20 utterances at once, 300 ms each
  await start({ FAKE_ASR: 'slow=300' });
  let rs = await Promise.all(Array.from({ length: 20 }, (_, i) => utter('s' + i)));
  out.slow20 = { codes: count(rs.map((r) => r.status)), p50: pct(rs.map((r) => r.ms), 0.5), max: pct(rs.map((r) => r.ms), 1) };
  // a helper that hangs after 2 answers: does speech come back?
  await start({ FAKE_ASR: 'hang=2' });
  rs = []; for (let i = 0; i < 6; i++) rs.push(await utter('h' + i));
  out.hang = rs.map((r) => r.status + '/' + r.ms + 'ms').join(' ');
  await sleep(1000); rs = []; for (let i = 0; i < 3; i++) rs.push(await utter('h2' + i));
  out.hangLater = rs.map((r) => r.status + '/' + r.ms + 'ms').join(' ');
  out.hangAlive = !proc.dead;
  // a helper that crashes on its 3rd request: does the server survive, does speech come back?
  await start({ FAKE_ASR: 'crash=2' });
  rs = []; for (let i = 0; i < 4; i++) rs.push(await utter('x' + i));
  await sleep(3000);
  for (let i = 0; i < 3; i++) rs.push(await utter('y' + i));
  out.crash = rs.map((r) => r.status).join(' '); out.crashAlive = !proc.dead; out.crashGet = proc.dead ? 'dead: ' + proc.out.slice(-300) : (await req('GET', '/ears' + kq().replace('&', '?'))).body;
  // crash with requests in flight (write into a dead pipe)
  await start({ FAKE_ASR: 'crash=0' });
  rs = await Promise.all(Array.from({ length: 10 }, (_, i) => utter('z' + i)));
  await sleep(500);
  out.crashInFlight = count(rs.map((r) => r.status)); out.crashInFlightAlive = !proc.dead; if (proc.dead) out.crashInFlightLog = proc.out.slice(-400);
  // memory: 500 abandoned utterances of 1 s each (never ended)
  await start({ FAKE_ASR: 'ok' });
  const m0 = rss();
  await Promise.all(Array.from({ length: 500 }, (_, i) => req('POST', '/ears?ear=ab' + i + '&seq=0&end=0' + kq(), Buffer.alloc(60000, 0x7f), {}, 20000).catch(() => null)));
  out.abandoned500 = { rssBeforeMB: m0, rssAfterMB: rss() };
  // a retried chunk (same seq twice) must not kill the utterance
  await req('POST', '/ears?ear=dup&seq=0&end=0' + kq(), ULAW_CHUNK); await req('POST', '/ears?ear=dup&seq=0&end=0' + kq(), ULAW_CHUNK).catch(() => null);
  let r = await req('POST', '/ears?ear=dup&seq=1&end=0' + kq(), ULAW_CHUNK); const r2 = await req('POST', '/ears?ear=dup&seq=1&end=0' + kq(), ULAW_CHUNK);
  const r3 = await req('POST', '/ears?ear=dup&seq=2&end=1' + kq(), ULAW_CHUNK);
  out.duplicateChunk = [r.status, r2.status, r3.status].join(' ');
  results.ears = out;
}
const count = (a) => a.reduce((o, k) => ((o[k] = (o[k] || 0) + 1), o), {});

(async () => {
  const only = arg('only', 'load,day,fuzz,big,ears').split(',');
  try {
    for (const ph of only) { const t = Date.now(); await ({ load: phaseLoad, day: phaseDay, fuzz: phaseFuzz, big: phaseBig, ears: phaseEars })[ph](); console.error('phase ' + ph + ' ' + Math.round((Date.now() - t) / 1000) + ' s'); }
  } catch (e) { results.error = String(e && e.stack || e); }
  if (proc && proc.dead) results.serverLog = proc.out.slice(-500);
  console.log(JSON.stringify(results, null, 1));
  await stop(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(results.error ? 1 : 0);
})();
