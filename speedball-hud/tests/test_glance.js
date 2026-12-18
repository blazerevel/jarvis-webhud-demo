/* Speedball HUD v0.6: the camera glance trigger. Plain Node; exit code 1 on any failure.

   node tests/test_glance.js            PASS/FAIL lines and a TOTAL
   node tests/test_glance.js --quiet    only the FAIL lines and the TOTAL

   1. The server route POST /glance?room= over real HTTP (camera-app/PING-FORMAT.md, "the glance trigger"): good and bad
      bodies, the clock fix (at moved from the sender's clock onto the server's, never into the future), the SSE event
      'glance' reaches everyone in the room and no other room, nothing is saved to disk, and every SSE client hears
      from the server far more often than every 15 s (the 1 s 'clock' event is the keep-alive).
   2. The glasses page in the lens harness fake DOM (tests/lens_harness/fakedom.js, needs @napi-rs/canvas: NODE_PATH,
      LENS_CANVAS_MODULES or /home/user/hudtest): a head turn with a live compass posts one glance; a slow turn, the demo,
      no compass and a side switch post none; from the other end the heading sent is the model's (turned round). */
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const { spawn } = require('child_process');
const ROOT = path.dirname(__dirname);
const QUIET = process.argv.includes('--quiet');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-glance-'));
const DATA = path.join(TMP, 'rooms.json');

let pass = 0, fail = 0, proc = null, PORT = 0;
function check(name, ok, detail) {
  if (ok) { pass++; if (!QUIET) console.log('PASS  ' + name); return true; }
  fail++; console.log('FAIL  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''));
  return false;
}
function section(t) { if (!QUIET) console.log('\n# ' + t); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 1. the server ----------
function freePort() { return new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
function request(method, url, body, raw) {
  return new Promise((resolve) => {
    const data = body === undefined ? null : raw ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: PORT, path: url, method, agent: false, headers: data == null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('error', (e) => resolve({ status: 0, text: String(e) }));
    if (data != null) req.write(data);
    req.end();
  });
}
// A raw SSE client: every block (events and ":" comments) with the time it arrived.
function listen(room) {
  const all = [], chunks = [];
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/events?room=' + room, agent: false }, (res) => {
    let buf = ''; res.setEncoding('utf8');
    res.on('data', (c) => {
      chunks.push(Date.now()); buf += c; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (/^event: (.*)$/m.exec(block) || [0, ''])[1], m = /^data: (.*)$/m.exec(block);
        let data = null; if (m) { try { data = JSON.parse(m[1]); } catch (_) {} }
        all.push({ event: ev, data, comment: /^:/.test(block), at: Date.now() });
      }
    });
  });
  req.on('error', () => {});
  return { all, chunks, glances: () => all.filter((x) => x.event === 'glance'), close: () => req.destroy() };
}
async function waitFor(fn, ms) { for (let t = 0; t < (ms || 2000); t += 20) { if (fn()) return true; await sleep(20); } return !!fn(); }
async function startServer() {
  PORT = await freePort();
  proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: DATA }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { const r = await request('GET', '/time'); if (r.status === 200) return; await sleep(50); }
  throw new Error('server.js did not start on port ' + PORT);
}
function stopServer() { return new Promise((res) => { const p = proc; proc = null; if (!p || p.exitCode !== null) return res(); p.once('exit', res); p.kill('SIGTERM'); }); }
const glance = (over) => { const now = Date.now(); return Object.assign({ v: 1, kind: 'turn', at: now - 60100, heading: 42.5, turned: 55, sentAt: now - 60000 }, over || {}); };

async function serverTests() {
  section('POST /glance?room=');
  await startServer();
  try {
    const L = listen('yard'), O = listen('other');
    await waitFor(() => L.all.length >= 2 && O.all.length >= 2);
    let r = await request('POST', '/glance?room=yard', glance({ extra: 'dropped' }));
    let j = {}; try { j = JSON.parse(r.text); } catch (_) {}
    check('a good glance: 200 {ok: true}', r.status === 200 && j.ok === true, r);
    check('...and says how many in the room heard it (1)', j.listeners === 1, r.text);
    await waitFor(() => L.glances().length >= 1);
    const g = (L.glances()[0] || {}).data;
    check('the room gets the SSE event "glance"', !!g, L.all.map((x) => x.event));
    if (g) {
      check('at is moved onto the server\'s clock (100 ms before it was sent, not a minute ago)', Math.abs((g.serverNow - g.at) - 100) < 60, g);
      check('serverNow is the server\'s clock', Math.abs(g.serverNow - Date.now()) < 2000, g.serverNow);
      check('kind, heading and turned go through; v is 1', g.v === 1 && g.kind === 'turn' && g.heading === 42.5 && g.turned === 55, g);
      check('only the known fields go through (v, kind, at, heading, turned, serverNow)', Object.keys(g).sort().join() === 'at,heading,kind,serverNow,turned,v', Object.keys(g));
    }
    for (const kind of ['idle', 'manual']) {
      r = await request('POST', '/glance?room=yard', glance({ kind }));
      check('kind "' + kind + '" is taken (200)', r.status === 200, r);
    }
    await waitFor(() => L.glances().length >= 3);
    check('...and passed on', L.glances().length === 3 && L.glances()[2].data.kind === 'manual', L.glances().map((x) => x.data.kind));
    // the clock: "from the future" is now; no usable sentAt keeps at as given; no usable at is now
    r = await request('POST', '/glance?room=yard', glance({ sentAt: Date.now(), at: Date.now() + 5000 }));
    await waitFor(() => L.glances().length >= 4);
    let m = (L.glances()[3] || {}).data;
    check('an at after sentAt (the future) is the server\'s now, never later', r.status === 200 && m && m.at <= m.serverNow && m.serverNow - m.at < 50, m);
    const fixed = Date.now() - 2500;
    r = await request('POST', '/glance?room=yard', glance({ sentAt: 'x', at: fixed }));
    await waitFor(() => L.glances().length >= 5);
    m = (L.glances()[4] || {}).data;
    check('no usable sentAt: at is taken as it is', r.status === 200 && m && m.at === fixed, m);
    r = await request('POST', '/glance?room=yard', { kind: 'turn', at: 'soon', heading: 999, turned: -5 });
    await waitFor(() => L.glances().length >= 6);
    m = (L.glances()[5] || {}).data;
    check('no usable at: dated when it arrived; heading past 360 and a negative turn are null', r.status === 200 && m && m.at === m.serverNow && m.heading === null && m.turned === null, m);
    r = await request('POST', '/glance?room=yard', { kind: 'turn', heading: '42', turned: null });
    await waitFor(() => L.glances().length >= 7);
    m = (L.glances()[6] || {}).data;
    check('a heading given as text is null (numbers only)', r.status === 200 && m && m.heading === null && m.turned === null, m);

    section('bad requests');
    const n0 = L.glances().length;
    const bad = [['not JSON', '{nope', true], ['null', 'null', true], ['an array', '[{"kind":"turn"}]', true], ['{}', {}], ['no kind', { at: 1, heading: 2 }],
      ['kind "look"', { kind: 'look' }], ['kind "Turn"', { kind: 'Turn' }], ['kind as a number', { kind: 1 }], ['a number', '7', true], ['empty body', '', true]];
    for (const [name, body, raw] of bad) { r = await request('POST', '/glance?room=yard', body, raw); check('400 for ' + name, r.status === 400, r); }
    check('...none of them reached the room', L.glances().length === n0, L.glances().length);
    r = await request('GET', '/glance?room=yard'); check('GET /glance is 405', r.status === 405, r);
    r = await request('PUT', '/glance?room=yard', glance()); check('PUT /glance is 405', r.status === 405, r);
    r = await request('POST', '/glance?room=yard', JSON.stringify(glance({ pad: 'x'.repeat(40000) })), true); check('more than 32 KB is 413', r.status === 413, r);
    r = await request('GET', '/time'); check('...and the server still answers', r.status === 200, r);

    section('rooms, the disk, the keep-alive, the other routes');
    await sleep(150);
    check('a glance goes to its own room only', O.glances().length === 0, O.glances().length);
    r = await request('POST', '/glance?room=a%20b!c', glance());
    check('a new room (named like /state names it) is made: 200, nobody listening', r.status === 200 && JSON.parse(r.text).listeners === 0, r);
    r = await request('POST', '/glance', glance()); check('no room given: room "main"', r.status === 200, r);
    const st = JSON.parse((await request('GET', '/state?room=yard')).text);
    check('a glance never becomes game state (GET /state of that room: state null)', st.state === null, st);
    r = await request('POST', '/pings?room=yard', { v: 1, sentAt: Date.now(), frame: { capturedAt: Date.now(), seq: 1 }, obs: [] });
    check('POST /pings still works beside it (200, lenses: 1)', r.status === 200 && JSON.parse(r.text).lenses === 1, r);
    await waitFor(() => L.all.some((x) => x.event === 'pings'));
    check('...and its frame still arrives as "pings", not "glance"', L.all.filter((x) => x.event === 'pings').length === 1, L.all.map((x) => x.event));
    r = await request('POST', '/state?room=yard', { ping: true }); check('POST /state still works (204)', r.status === 204, r);
    // keep-alive: the phone listens on /events; the server must not stay silent for 15 s. Watch the stream for 3.5 s.
    const K = listen('keep'); const t0 = Date.now();
    await sleep(3500);
    const ts = [t0].concat(K.chunks), gap = Math.max.apply(null, ts.slice(1).map((t, i) => t - ts[i]));
    check('every SSE client hears from the server at least every 15 s (longest silence ' + gap + ' ms in 3.5 s)', K.chunks.length >= 3 && gap < 2000, { n: K.chunks.length, gap });
    check('...the keep-alive is the 1 s "clock" event (so no separate ": beat" comment is needed)', K.all.filter((x) => x.event === 'clock').length >= 2, K.all.map((x) => x.event));
    K.close();
    await sleep(1700);
    const disk = fs.existsSync(DATA) ? fs.readFileSync(DATA, 'utf8') : '';
    check('nothing from a glance is saved to disk (no room "abc", no "turned")', !/turned|"abc"/.test(disk), disk.slice(0, 300));
    L.close(); O.close();
  } finally { await stopServer(); }
}

// ---------- 2. the glasses page ----------
function canvasPath() {
  try { require.resolve('@napi-rs/canvas'); return true; } catch (_) {}
  const tries = [process.env.LENS_CANVAS_MODULES, '/home/user/hudtest/node_modules', path.join(ROOT, 'node_modules')].filter(Boolean);
  for (const t of tries) if (fs.existsSync(path.join(t, '@napi-rs', 'canvas'))) {
    process.env.NODE_PATH = [t].concat(process.env.NODE_PATH ? [process.env.NODE_PATH] : []).join(path.delimiter);
    Module._initPaths(); return true;
  }
  return false;
}
const wrap = (a) => ((a + 180) % 360 + 360) % 360 - 180;
// A page on one field, live (or the demo), from one end. head(ms) gives the lens heading the compass reads at that time
// (null: no reading), ms counted from the start of each run(); the compass is read every 50 ms (each step of the fake clock).
async function page(make, room, right, demo) {
  const pub = path.join(ROOT, 'public');
  const p = make(pub, demo ? '?auto=demo&room=' + room : '?room=' + room);
  p.win.localStorage.setItem('shud.side.' + room, right ? 'R' : 'L');
  await p.advance(300);
  if (!demo) { p.els.fields.children.find((b) => b.dataset && b.dataset.field === room)._l.click({ preventDefault() {} }); await p.advance(500); }
  else await p.advance(1200);
  const es = p.ess[p.ess.length - 1];
  const glances = () => p.fetchLog.filter((x) => /^glance\?room=/.test(x[0])).map((x) => ({ url: x[0], body: JSON.parse(x[1]) }));
  return {
    p, glances,
    async run(ms, head) {
      for (let i = 0; i < ms; i += 50) {
        const h = head(i);
        if (h != null) (p.lis.wdeviceorientationabsolute || []).forEach((f) => f({ alpha: ((200 - h) % 360 + 360) % 360, beta: 0, gamma: 0 }));
        if (!demo && i % 1000 === 0 && es) es.emit('message', { serverNow: p.clock.t, state: { alive: { us: 5, them: 5 }, point: null, me: null, players: [] }, spotterAt: p.clock.t });
        await p.advance(50);
      }
    },
  };
}
// hold at a, then turn to b over ms, then hold
const turn = (a, b, startMs, ms) => (t) => (t < startMs ? a : t > startMs + ms ? b : a + (b - a) * (t - startMs) / ms);

async function pageTests() {
  section('the glasses page (lens harness)');
  if (!check('the lens harness can load (@napi-rs/canvas: NODE_PATH, LENS_CANVAS_MODULES or /home/user/hudtest)', canvasPath())) return;
  const make = require(path.join(__dirname, 'lens_harness', 'fakedom.js'));
  const html = fs.readFileSync(path.join(ROOT, 'public', 'hud.html'), 'utf8');
  check('hud.html makes a glance detector from pings.js and posts to glance?room=', /makeGlanceDetector\(\)/.test(html) && /'glance\?room=' \+ ROOM/.test(html));

  for (const room of ['maui', 'sunol']) for (const right of [false, true]) {
    const tag = room + (right ? ' right' : ' left'), FX = right ? -1 : 1;
    const P = await page(make, room, right, false);
    check(tag + ': the page is live on its field', P.p.win.__hud().mode === 'live' && P.p.win.__hud().room === room, P.p.win.__hud().mode);
    await P.run(2000, () => 0);
    check(tag + ': holding still with a live compass: no glance', P.glances().length === 0, P.glances());
    await P.run(1200, turn(0, 60, 0, 300));
    const g = P.glances();
    check(tag + ': a head turn of 60 degrees in 0.3 s, then held: one glance', g.length === 1, g);
    if (g[0]) {
      const b = g[0].body;
      check(tag + ': ...posted to glance?room=' + room + ' as kind "turn", about 60 degrees turned', g[0].url === 'glance?room=' + room && b.v === 1 && b.kind === 'turn' && Math.abs(b.turned - 60) <= 6, g[0]);
      check(tag + ': ...heading sent is the model\'s (' + (FX * 60) + ', FX times the lens heading)', Math.abs(wrap(b.heading - FX * 60)) <= 3, b);
      check(tag + ': ...at and sentAt are numbers on the same clock (the page\'s server clock)', typeof b.at === 'number' && typeof b.sentAt === 'number' && b.sentAt >= b.at && b.sentAt - b.at < 100, b);
    }
    await P.run(1500, () => 60);
    check(tag + ': held after the turn: still one glance', P.glances().length === 1, P.glances().length);
    await P.run(4000, turn(60, 0, 0, 4000));
    check(tag + ': a slow turn (60 degrees in 4 s): no glance', P.glances().length === 1, P.glances());
    await P.run(1000, turn(0, -45, 0, 250));
    check(tag + ': a second quick turn the other way: a second glance', P.glances().length === 2 && P.glances()[1].body.heading * FX < -35, P.glances().map((x) => x.body));
    // switch ends while holding still: the lens heading jumps 180 and FX flips; that is not his head turning
    P.p.win.__hud.side(!right);
    await P.run(2500, () => -45);
    check(tag + ': switching ends while holding still: no glance', P.glances().length === 2, P.glances().map((x) => x.body));
    const n = P.glances().length;
    await P.run(1200, turn(-45, 15, 0, 300));
    check(tag + ': ...and a real turn after the switch still posts one', P.glances().length === n + 1, P.glances().map((x) => x.body));
  }

  // no compass: the heading moves (a nudge), nothing is posted
  let P = await page(make, 'maui', false, false);
  for (let i = 0; i < 6; i++) { P.p.win.__hud.paintAt({ heading: i * 20 }); await P.run(400, () => null); }
  check('no compass, heading moved by hand: no glance', P.glances().length === 0, P.glances());
  // the compass goes quiet for good: nothing
  await P.run(300, () => 0); await P.run(12000, () => null);
  check('...and a compass that has gone quiet: no glance', P.glances().length === 0, P.glances());
  // the demo: the same head turn posts nothing
  P = await page(make, 'maui', false, true);
  check('the demo is running', P.p.win.__hud().mode === 'demo', P.p.win.__hud().mode);
  await P.run(2000, () => 0); await P.run(1200, turn(0, 60, 0, 300)); await P.run(1200, turn(60, -30, 0, 300));
  check('in the demo, head turns post no glance (and nothing at all to the server)', P.glances().length === 0 && P.p.fetchLog.filter((x) => /^(glance|state)\?/.test(x[0]) && x[1]).length === 0, P.p.fetchLog.map((x) => x[0]));
}

(async () => {
  try { await serverTests(); await pageTests(); }
  catch (e) { check('the tests ran to the end', false, e.stack); }
  finally { if (proc) await stopServer(); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {} }
  console.log('\nTOTAL ' + pass + ' / ' + (pass + fail));
  process.exit(fail ? 1 : 0);
})();
