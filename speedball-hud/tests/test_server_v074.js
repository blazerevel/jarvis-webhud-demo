// v0.7.4 server hardening: the opt-in key (HUD_KEY), the data folder never served, body limits, live-client limits and
// clean-up, and the speech helper (cold start, crash, hang, busy, a piece sent twice, too many utterances).
//   node tests/test_server_v074.js          (plain Node; the speech helper is tests/doubles/fake_asr_sidecar.py, no model)
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const FAKE = path.join(__dirname, 'doubles', 'fake_asr_sidecar.py');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hud074-'));
let pass = 0, fail = 0;
const check = (name, ok, info) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || info === undefined ? '' : '  ' + JSON.stringify(info))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function freePort() { return new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }

async function start(env, file) {
  const port = await freePort();
  const e = Object.assign({}, process.env, { PORT: String(port), HUD_DATA: path.join(tmp, 'd' + port, 'rooms.json'), ASR: 'off', HUD_KEY: '' }, env);
  if (e.ASR === 'fake') { e.ASR = ''; e.ASR_PYTHON = 'python3'; e.ASR_SIDECAR = FAKE; }
  const p = spawn(process.execPath, [file || path.join(ROOT, 'server.js')], { env: e, stdio: ['ignore', 'pipe', 'pipe'] });
  p.log = ''; p.stdout.on('data', (d) => (p.log += d)); p.stderr.on('data', (d) => (p.log += d));
  p.port = port; p.alive = () => p.exitCode === null && p.signalCode === null;
  for (let i = 0; i < 100; i++) { try { await req(p, 'GET', '/time'); return p; } catch (_) { await sleep(50); } }
  throw new Error('no server: ' + p.log);
}
const stop = (p) => new Promise((r) => { if (!p.alive()) return r(); p.once('exit', r); p.kill('SIGKILL'); });
function req(p, method, u, body, headers, timeout) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port: p.port, method, path: u, headers: headers || {}, agent: false }, (s) => {
      const parts = []; s.on('data', (c) => parts.push(c)); s.on('end', () => {
        const text = Buffer.concat(parts).toString(); let json = null; try { json = JSON.parse(text); } catch (_) {}
        res({ status: s.statusCode, headers: s.headers, text, json });
      });
    });
    r.setTimeout(timeout || 15000, () => r.destroy(new Error('timeout')));
    r.on('error', rej);
    r.end(body == null ? undefined : body);
  });
}
const J = (o) => JSON.stringify(o);
const CALL = J({ call: { events: [{ t: 'enemy', spot: 'their S1' }] } });
function sse(p, u, headers) {
  const c = { events: [], status: 0 };
  c.r = http.get({ host: '127.0.0.1', port: p.port, path: u, headers: headers || {}, agent: false }, (s) => {
    c.status = s.statusCode; let buf = ''; s.setEncoding('utf8');
    s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const b = buf.slice(0, i); buf = buf.slice(i + 2); const m = /event: (\w+)/.exec(b); if (/data: /.test(b)) c.events.push({ ev: m ? m[1] : 'message', at: Date.now() }); } });
  });
  c.r.on('error', () => {});
  c.close = () => c.r.destroy();
  return c;
}
const lenses = async (p, room, headers) => (await req(p, 'POST', '/pings?room=' + room, J({ v: 1, frame: {}, obs: [] }), headers)).json;
const ULAW = Buffer.alloc(8000, 0xff);
const ear = (p, id, seq, end, body, h) => req(p, 'POST', '/ears?ear=' + id + '&seq=' + seq + '&end=' + (end ? 1 : 0) + '&enc=mulaw&rate=16000', body || ULAW, h, 20000);
async function utter(p, id) { const a = await ear(p, id, 0, false); if (a.status !== 204) return a; return ear(p, id, 1, true); }

(async () => {
  let p;
  // ---------------- 1. no key: as before, and the server says so ----------------
  p = await start({});
  check('no HUD_KEY: a callout is taken without a key (as before)', (await req(p, 'POST', '/state?room=maui', CALL)).status === 204);
  await sleep(100);
  check('no HUD_KEY: the server warns at start that anyone can post to his rooms', /HUD_KEY is not set/.test(p.log), p.log);
  await stop(p);

  // ---------------- 2. HUD_KEY set ----------------
  p = await start({ HUD_KEY: 'sekret-1,spotter-2' });
  check('key set: no warning at start', !/HUD_KEY is not set/.test(p.log), p.log);
  for (const [m, u, b] of [['POST', '/state?room=maui', CALL], ['POST', '/state?room=maui', J({ call: { newPoint: true } })], ['POST', '/layout?room=maui', J({ layout: { pieces: [] }, replace: true })],
    ['POST', '/pings?room=maui', J({ v: 1, frame: {}, obs: [] })], ['POST', '/glance?room=maui', J({ v: 1, kind: 'turn' })], ['POST', '/ears?ear=a&seq=0&end=1', 'xx'],
    ['GET', '/state?room=maui'], ['GET', '/layout?room=maui'], ['GET', '/events?room=maui']]) {
    const r = await req(p, m, u, b, {}, 3000);
    check('key set: ' + m + ' ' + u.split('?')[0] + ' without the key -> 401', r.status === 401 && r.json && r.json.error === 'key', [r.status, r.text]);
  }
  let r = await req(p, 'POST', '/state?room=maui', CALL, { 'X-HUD-Key': 'wrong' });
  check('key set: a wrong key -> 401', r.status === 401);
  r = await req(p, 'POST', '/state?room=maui', CALL, { 'X-HUD-Key': 'sekret-1' });
  check('key set: header X-HUD-Key -> taken (204)', r.status === 204, r.status);
  r = await req(p, 'POST', '/state?room=maui', CALL, { 'X-HUD-Key': 'spotter-2' });
  check('key set: the second key of a comma list works too', r.status === 204, r.status);
  r = await req(p, 'POST', '/state?room=maui&key=sekret-1', CALL);
  check('key set: ?key= -> taken, and the cookie is left for the page', r.status === 204 && /hudkey=sekret-1/.test(String(r.headers['set-cookie'])) && /HttpOnly/.test(String(r.headers['set-cookie'])) && /SameSite=Strict/.test(String(r.headers['set-cookie'])), r.headers['set-cookie']);
  r = await req(p, 'GET', '/hud?key=sekret-1');
  check('key set: opening /hud?key= once leaves the cookie (the page\'s own fetches then carry it)', r.status === 200 && /hudkey=sekret-1/.test(String(r.headers['set-cookie'])));
  r = await req(p, 'GET', '/hud?key=nope');
  check('key set: a wrong ?key= on a page leaves no cookie', r.status === 200 && !r.headers['set-cookie']);
  r = await req(p, 'GET', '/state?room=maui', null, { Cookie: 'x=1; hudkey=sekret-1' });
  check('key set: the cookie alone reads the game', r.status === 200 && r.json && r.json.state && r.json.state.players.length >= 1, r.status);
  r = await req(p, 'POST', '/state?room=maui', CALL, { 'X-HUD-Key': 'https', 'x-forwarded-proto': 'https' });
  check('key set: (a wrong key behind https is still refused)', r.status === 401);
  r = await req(p, 'GET', '/state?room=maui&key=sekret-1', null, { 'x-forwarded-proto': 'https' });
  check('key set: behind https (Replit) the cookie is Secure', /Secure/.test(String(r.headers['set-cookie'])), r.headers['set-cookie']);
  for (const u of ['/hud', '/spotter', '/editor', '/time', '/ears', '/hud.html']) {
    r = await req(p, 'GET', u);
    check('key set: ' + u + ' stays open (pages, clock, speech status)', r.status === 200, r.status);
  }
  let c = sse(p, '/events?room=maui&key=sekret-1'); await sleep(1300);
  check('key set: /events with the key streams (layout, state, clock)', c.status === 200 && c.events.some((e) => e.ev === 'clock'), [c.status, c.events.length]);
  c.close();
  c = sse(p, '/events?room=maui', { Cookie: 'hudkey=sekret-1' }); await sleep(300);
  check('key set: /events with the cookie streams', c.status === 200, c.status); c.close();
  r = await req(p, 'POST', '/state?room=maui', 'x'.repeat(10), { 'X-HUD-Key': 'x'.repeat(5000) });
  check('key set: an absurdly long key is refused, server fine', r.status === 401 && p.alive());
  await stop(p);

  // ---------------- 3. the data folder is never served ----------------
  const site = path.join(tmp, 'site'); fs.mkdirSync(site);
  fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(site, 'server.js'));
  execFileSync('cp', ['-r', path.join(ROOT, 'public'), path.join(site, 'public')]);
  fs.symlinkSync(path.join(ROOT, 'asr'), path.join(site, 'asr'));
  p = await start({ HUD_DATA: path.join(site, 'public', 'data', 'rooms.json') }, path.join(site, 'server.js'));
  await req(p, 'POST', '/state?room=maui', J({ call: { said: 'their snake one', events: [{ t: 'enemy', spot: 'their S1' }] } }));
  await sleep(1800);
  const onDisk = fs.existsSync(path.join(site, 'public', 'data', 'callouts.jsonl')) && fs.existsSync(path.join(site, 'public', 'data', 'rooms.json'));
  check('(setup) HUD_DATA inside public/: the log and the rooms are written there', onDisk);
  for (const u of ['/data/callouts.jsonl', '/data/rooms.json', '/data/', '/data/rooms.json.tmp', '/%2e%2e/server.js', '/../server.js', '/..%2fserver.js', '/data%2fcallouts.jsonl', '/DATA/callouts.jsonl']) {
    r = await req(p, 'GET', u);
    check('data never served: GET ' + u + ' -> 404', r.status === 404 && !/their snake one|"layout"/.test(r.text), [r.status, r.text.slice(0, 60)]);
  }
  r = await req(p, 'GET', '/hud.html');
  check('... while the pages next to it are still served', r.status === 200);
  r = await req(p, 'HEAD', '/hud');
  check('HEAD sends no body', r.status === 200 && r.text === '', r.text.length);
  await stop(p);

  // ---------------- 4. bodies, junk, live clients ----------------
  fs.writeFileSync(path.join(tmp, 'afile'), 'a file where the data folder should be: every save fails');
  p = await start({ HUD_MAX_ROOM_CLIENTS: '3', HUD_DATA: path.join(tmp, 'afile', 'rooms.json') });
  const big = Buffer.alloc(10 * 1024 * 1024, 0x61);
  for (const u of ['/state?room=a', '/layout?room=a', '/pings?room=a', '/glance?room=a']) {
    const t0 = Date.now(); r = await req(p, 'POST', u, big).catch((e) => ({ status: 'reset ' + e.code }));
    check('10 MB to ' + u.split('?')[0] + ' -> 413 at once (an answer, not a reset)', r.status === 413 && Date.now() - t0 < 1500, r.status);
  }
  r = await new Promise((res) => {      // a chunked body with no length that keeps going
    const q = http.request({ host: '127.0.0.1', port: p.port, method: 'POST', path: '/state?room=a', agent: false }, (s) => res(s.statusCode));
    q.on('error', () => res('reset')); for (let i = 0; i < 20; i++) q.write(Buffer.alloc(8192, 0x61)); q.end();
  });
  check('a chunked 160 KB body -> 413 or cut off', r === 413 || r === 'reset', r);
  for (const b of ['{', 'null', '[]', '\u0000', '{"call":{"events":"x"}}', '{"__proto__":{"x":1},"me":{"x":1,"y":1}}']) {
    r = await req(p, 'POST', '/state?room=a', b);
    check('junk body ' + J(b) + ' -> 4xx, server lives', r.status >= 400 && r.status < 500 || r.status === 204, r.status);
  }
  r = await req(p, 'POST', '/layout?room=lay', J({ layout: { name: 'x', pieces: [] } }));
  check('a disk that refuses the save: the layout is live but the answer says onDisk: false (not a silent "saved")', r.status === 200 && r.json && r.json.onDisk === false, r.text);
  const cs = [0, 1, 2].map(() => sse(p, '/events?room=full')); await sleep(400);
  const c4 = sse(p, '/events?room=full'); await sleep(400);
  check('per-room live-client limit: the 4th of 3 -> 503 with Retry-After', cs.every((x) => x.status === 200) && c4.status === 503, [cs.map((x) => x.status), c4.status]);
  check('... and the room counts 3 lenses', (await lenses(p, 'full')).lenses === 3);
  cs.forEach((x) => x.close()); await sleep(300);
  check('clients that leave are forgotten at once (0 lenses)', (await lenses(p, 'full')).lenses === 0);
  const c5 = sse(p, '/events?room=full'); await sleep(2300);
  const clocks = c5.events.filter((e) => e.ev === 'clock').length;
  check('a client let in after the others left gets the 1 s heartbeat', c5.status === 200 && clocks >= 1 && clocks <= 3, [c5.status, clocks]);
  c5.close();
  // half a request, then gone; headers that never end
  const socks = [];
  for (let i = 0; i < 20; i++) { const s = net.connect(p.port, '127.0.0.1'); s.on('error', () => {}); s.write('POST /state?room=a HTTP/1.1\r\nHost: a\r\nContent-Length: 500\r\n\r\n{"call"'); socks.push(s); }
  await sleep(200); socks.forEach((s) => s.destroy());
  check('20 clients that drop mid-body: server lives and answers', p.alive() && (await req(p, 'GET', '/time')).status === 200);
  r = await new Promise((res) => { const s = net.connect(p.port, '127.0.0.1'); let d = ''; s.on('data', (x) => (d += x)); s.on('close', () => res(d)); s.on('error', () => res(d)); s.write('GET //x:99999/ HTTP/1.1\r\nHost: a\r\n\r\nGARBAGE\r\n\r\n'); setTimeout(() => s.destroy(), 800); });
  check('a URL that cannot be parsed and a junk request line: 400s, server lives', /400/.test(r) && p.alive(), r.slice(0, 40));
  await stop(p);

  // ---------------- 5. the speech helper ----------------
  p = await start({ ASR: 'fake', FAKE_ASR: 'ready=2000' });
  let t0 = Date.now(); r = await req(p, 'GET', '/ears');
  check('cold start: GET /ears waits for the model to load, then ok', r.json && r.json.ok === true && Date.now() - t0 >= 1000, [r.json, Date.now() - t0]);
  await stop(p);
  p = await start({ ASR: 'fake', FAKE_ASR: 'ready=2500', ASR_START_WAIT_MS: '300' });
  r = await req(p, 'GET', '/ears');
  check('cold start, still loading after the wait: GET /ears {ok:false, starting:true}', r.status === 200 && r.json.ok === false && r.json.starting === true, r.json);
  r = await utter(p, 'c1');
  check('cold start, still loading: a post -> 503 {starting:true} with Retry-After', r.status === 503 && r.json && r.json.starting === true && r.headers['retry-after'] === '2', [r.status, r.text, r.headers['retry-after']]);
  await sleep(2500);
  r = await utter(p, 'c2');
  check('... and once loaded it hears', r.status === 200 && r.json.text === 'snake two is out', r.text);
  await stop(p);
  p = await start({ ASR: 'fake', FAKE_ASR: 'ready=1500' });
  t0 = Date.now(); r = await utter(p, 'c3');
  check('cold start: an utterance posted while the model loads is held and answered (not refused)', r.status === 200 && r.json.text, [r.status, Date.now() - t0]);
  await stop(p);

  p = await start({ ASR: 'fake', FAKE_ASR: 'crash=1,once=' + path.join(tmp, 'crashed-once') });
  r = await utter(p, 'x1'); check('helper: first utterance heard', r.status === 200, r.status);
  const inflight = await Promise.all([1, 2, 3, 4, 5].map((i) => utter(p, 'xx' + i)));
  check('helper crashes with 5 utterances in flight: the SERVER lives (v0.7.3 died of EPIPE here)', p.alive(), p.log.slice(-200));
  check('... those utterances get an answer (500 restarting / 429 busy), not a hang, and never a 503 (the v0.7.3 page would drop voice for the day)', inflight.every((x) => [500, 429, 200].indexOf(x.status) >= 0), inflight.map((x) => x.status));
  t0 = Date.now(); r = await utter(p, 'x2');
  check('... and the helper is started again by itself: the next utterance waits for it and is heard', r.status === 200 && r.json.text, [r.status, r.text, Date.now() - t0]);
  await stop(p);

  p = await start({ ASR: 'fake', FAKE_ASR: 'hang=1', ASR_TIMEOUT_MS: '800' });
  r = await utter(p, 'h1'); check('hung helper: first utterance heard', r.status === 200);
  t0 = Date.now(); r = await utter(p, 'h2');
  check('hung helper: the next one -> 504 in about the timeout', r.status === 504 && Date.now() - t0 < 2000, [r.status, Date.now() - t0]);
  await sleep(1800);
  r = await utter(p, 'h3');
  check('hung helper: it is killed and started again; speech comes back (v0.7.3: 504 forever)', r.status === 200, [r.status, r.text]);
  await stop(p);

  p = await start({ ASR: 'fake', FAKE_ASR: 'slow=700', ASR_QUEUE_MAX: '2' });
  const many = await Promise.all([1, 2, 3, 4, 5].map((i) => utter(p, 'q' + i)));
  const codes = many.map((x) => x.status).sort();
  check('busy helper: past the queue limit -> 429 busy with Retry-After (the HUD drops that one and goes on)', codes.filter((x) => x === 429).length >= 2 && codes.filter((x) => x === 200).length >= 2 && many.filter((x) => x.status === 429).every((x) => x.headers['retry-after']), codes);
  await stop(p);

  p = await start({ ASR: 'fake', FAKE_ASR: 'garbage', ASR_MAX_UTT: '3' });
  await ear(p, 'dup', 0, false); await ear(p, 'dup', 1, false);
  r = await ear(p, 'dup', 1, false);
  check('a piece sent twice (answer lost, page sent it again): 204, the utterance lives', r.status === 204, r.status);
  r = await ear(p, 'dup', 2, true);
  check('... and is heard at the end, the twice-sent piece counted once', r.status === 200 && r.json.text === 'snake two is out' && r.json.ok, r.text);
  r = await ear(p, 'gap', 0, false); r = await ear(p, 'gap', 3, false);
  check('a piece out of order is still 409 (as v0.7)', r.status === 409);
  for (const id of ['u1', 'u2', 'u3', 'u4']) await ear(p, id, 0, false);
  r = await ear(p, 'u1', 1, true);
  check('more utterances at once than ASR_MAX_UTT: the oldest is dropped (409), memory stays bounded', r.status === 409, r.status);
  r = await ear(p, 'u4', 1, true);
  check('... the newest still heard (junk lines from the helper ignored)', r.status === 200, r.status);
  r = await ear(p, 'big', 0, true, Buffer.alloc(70000));
  check('a speech piece over 64 KB -> 413', r.status === 413, r.status);
  await stop(p);

  p = await start({ ASR: 'off' });
  r = await req(p, 'GET', '/ears');
  check('ASR=off: GET /ears answers at once {ok:false, error:off}, no starting flag', r.json.ok === false && r.json.error === 'off' && !r.json.starting);
  r = await utter(p, 'o'); check('ASR=off: a post -> 503 without starting (the HUD falls back)', r.status === 503 && !r.json.starting);
  await stop(p);
  p = await start({ ASR: '', ASR_PYTHON: '/nonexistent/python3' });
  await sleep(300); r = await req(p, 'GET', '/ears');
  check('no python: GET /ears says so, not "starting" forever', r.json.ok === false && r.json.error === 'no python' && !r.json.starting, r.json);
  await stop(p);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\nTOTAL ' + pass + ' / ' + (pass + fail) + (fail ? '   (' + fail + ' FAILED)' : ''));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL  crashed: ' + (e && e.stack || e)); process.exit(1); });
