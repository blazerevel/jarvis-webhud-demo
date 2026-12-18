/* Speedball HUD v0.6: camera pings. Plain Node, no dependencies; exit code 1 on any failure.

   node tests/test_pings.js            PASS/FAIL lines and a TOTAL
   node tests/test_pings.js --quiet    only the FAIL lines and the TOTAL

   1. The camera owner's own tests for pings.js (a copy kept in tests/fixtures/pings.test.js) run against OUR copy,
      public/pings.js (both copied to a temp folder; node --test runs them there). camera-app's current test file, if
      it is on this machine, is run too and its counts printed as notes.
   2. The server route POST /pings?room=, over real HTTP: a good frame reaches the room's lenses as the SSE event
      'pings' with its time moved onto the server's clock; bad bodies are 400, a GET is 405, more than 32 KB is 413;
      a room is made by name as POST /state makes one; nothing is saved to disk; /state still works.
   3. The page loads pings.js after field.js. scripts/fake_ping.js makes a frame the server takes. */
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const ROOT = path.dirname(__dirname);
const QUIET = process.argv.includes('--quiet');
const CAMERA_TEST = process.env.PINGS_TEST_FILE || '/mnt/project-files/jarvis-paintball/camera-app/hud-side/tests/pings.test.js';
const KEPT_TEST = path.join(__dirname, 'fixtures', 'pings.test.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-pings-'));
const DATA = path.join(TMP, 'rooms.json');

let pass = 0, fail = 0, proc = null, PORT = 0;
function check(name, ok, detail) {
  if (ok) { pass++; if (!QUIET) console.log('PASS  ' + name); return true; }
  fail++; console.log('FAIL  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''));
  return false;
}
function section(t) { if (!QUIET) console.log('\n# ' + t); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 1. the camera owner's tests, against public/pings.js ----------
// The hard check runs the copy of the owner's test file kept here (taken with public/pings.js, 18 Dec 06:49: 8 ping
// tests and 4 glance-trigger tests). camera-app/ is still being worked on by its owner: its current test file is also run
// against our copy and against its own pings.js, and the counts are printed as notes, never as failures.
function runOwner(pingsFile, testFile) {
  const dir = fs.mkdtempSync(path.join(TMP, 'hud-side-'));
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.copyFileSync(pingsFile, path.join(dir, 'pings.js'));
  fs.copyFileSync(testFile, path.join(dir, 'tests', 'pings.test.js'));
  const r = spawnSync(process.execPath, ['--test', path.join(dir, 'tests', 'pings.test.js')], { encoding: 'utf8', timeout: 60000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const n = (k) => { const m = new RegExp('^# ' + k + ' (\\d+)', 'm').exec(out); return m ? Number(m[1]) : -1; };
  return { status: r.status, pass: n('pass'), fail: n('fail'), out };
}
function ownerTests() {
  section('the camera owner\'s pings tests, run against public/pings.js');
  const ours = path.join(ROOT, 'public', 'pings.js');
  if (!check('the kept copy of the owner\'s test file is here (tests/fixtures/pings.test.js)', fs.existsSync(KEPT_TEST))) return;
  const r = runOwner(ours, KEPT_TEST);
  check('node --test: all ' + r.pass + ' of the owner\'s tests pass against public/pings.js (' + r.fail + ' failed)', r.status === 0 && r.pass >= 8 && r.fail === 0, r.out.slice(-1500));
  if (fs.existsSync(CAMERA_TEST)) {
    const live = runOwner(ours, CAMERA_TEST);
    console.log('NOTE  camera-app\'s current test file against public/pings.js: ' + live.pass + ' passed, ' + live.fail + ' failed (not counted here)');
    const cam = path.join(path.dirname(path.dirname(CAMERA_TEST)), 'pings.js');
    if (fs.existsSync(cam)) {
      const same = fs.readFileSync(cam).equals(fs.readFileSync(ours));
      const own = runOwner(cam, CAMERA_TEST);
      console.log('NOTE  camera-app/hud-side/pings.js is ' + (same ? 'the same as' : 'NEWER than / different from') + ' public/pings.js; its own tests: ' + own.pass + ' passed, ' + own.fail + ' failed (not counted here)');
    }
  }
}

// ---------- 2. the server ----------
function freePort() { return new Promise((res) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
function request(method, url, body, raw) {
  return new Promise((resolve) => {
    const data = body === undefined ? null : raw ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: PORT, path: url, method, agent: false, headers: data == null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    req.on('error', (e) => resolve({ status: 0, text: String(e) }));
    if (data != null) req.write(data);
    req.end();
  });
}
function listen(room) {
  const all = [];
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/events?room=' + room, agent: false }, (res) => {
    let buf = ''; res.setEncoding('utf8');
    res.on('data', (c) => {
      buf += c; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (/^event: (.*)$/m.exec(block) || [0, ''])[1], m = /^data: (.*)$/m.exec(block);
        if (!m) continue;
        let data = null; try { data = JSON.parse(m[1]); } catch (_) { continue; }
        all.push({ event: ev, data, at: Date.now() });
      }
    });
  });
  req.on('error', () => {});
  return { all, pings: () => all.filter((x) => x.event === 'pings'), close: () => req.destroy() };
}
async function waitFor(fn, ms) { for (let t = 0; t < (ms || 2000); t += 20) { if (fn()) return true; await sleep(20); } return !!fn(); }
async function startServer() {
  PORT = await freePort();
  proc = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: DATA }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { const r = await request('GET', '/time'); if (r.status === 200) return; await sleep(50); }
  throw new Error('server.js did not start on port ' + PORT);
}
function stopServer() { return new Promise((res) => { const p = proc; proc = null; if (!p || p.exitCode !== null) return res(); p.once('exit', res); p.kill('SIGTERM'); }); }
const frame = (over) => {
  const now = Date.now();
  return Object.assign({ v: 1, by: 'cam-3f9a2c', sentAt: now - 60000, frame: { capturedAt: now - 60300, seq: 41, w: 504, h: 896, hfov: 70, detectMs: 38 },
    obs: [{ bearing: -12.5, rangeFt: 41.0, boxH: 50, conf: 0.82, facing: 'toward', facingConf: 0.7, armHue: null, partial: false }] }, over || {});
};

async function serverTests() {
  section('POST /pings?room=');
  await startServer();
  try {
    const L = listen('yard');
    await waitFor(() => L.all.length >= 2);
    let r = await request('POST', '/pings?room=yard', frame({ obs: [
      { bearing: -12.5, rangeFt: 41, boxH: 50, conf: 0.82, facing: 'toward', facingConf: 0.7, armHue: null, partial: false, extra: 'dropped' },
      { bearing: 400 }, { bearing: '5' }, null, [1, 2], { bearing: 10, facing: 'sideways', armHue: 999, conf: 7, partial: 'yes' }] }));
    check('a good frame: 200 {ok: true}', r.status === 200 && JSON.parse(r.text).ok === true, r);
    check('...and says how many lenses got it (1)', JSON.parse(r.text).lenses === 1, r.text);
    await waitFor(() => L.pings().length >= 1);
    const got = L.pings()[0];
    check('the room\'s lens gets the SSE event "pings"', !!got, L.all.map((x) => x.event));
    if (got) {
      const m = got.data;
      check('capturedAt is moved onto the server\'s clock (300 ms before it was sent, not a minute ago)', Math.abs((m.serverNow - m.frame.capturedAt) - 300) < 60, m);
      check('serverNow is the server\'s clock', Math.abs(m.serverNow - Date.now()) < 2000, m.serverNow);
      check('only known fields go through (no "extra")', m.obs[0] && m.obs[0].extra === undefined && m.obs[0].bearing === -12.5 && m.obs[0].rangeFt === 41 && m.obs[0].facing === 'toward', m.obs[0]);
      check('an observation with no real bearing (400, "5", null, an array) is dropped', m.obs.length === 2, m.obs);
      const o = m.obs[1] || {};
      check('out-of-range fields become null or their default (facing unknown, armHue null, conf null, partial false)', o.bearing === 10 && o.facing === 'unknown' && o.armHue === null && o.conf === null && o.partial === false, o);
      check('the frame keeps seq, w, h, hfov, detectMs', m.frame.seq === 41 && m.frame.w === 504 && m.frame.h === 896 && m.frame.hfov === 70 && m.frame.detectMs === 38, m.frame);
      check('by keeps only letters, digits, _ and -', m.by === 'cam-3f9a2c' && m.v === 1, m);
    }
    // the clock: a frame "from the future" is now, a frame with no sentAt keeps its own time
    r = await request('POST', '/pings?room=yard', frame({ sentAt: Date.now(), frame: { capturedAt: Date.now() + 5000, seq: 2 } }));
    await waitFor(() => L.pings().length >= 2);
    let m = (L.pings()[1] || {}).data;
    check('a capturedAt after sentAt (the future) is the server\'s now, never later', r.status === 200 && m && m.frame.capturedAt <= m.serverNow && m.serverNow - m.frame.capturedAt < 50, m && m.frame);
    r = await request('POST', '/pings?room=yard', frame({ sentAt: 'x', by: '<script>bad</script>', frame: { capturedAt: 'soon', seq: -4 }, obs: new Array(20).fill({ bearing: 1 }) }));
    await waitFor(() => L.pings().length >= 3);
    m = (L.pings()[2] || {}).data;
    check('no usable sentAt or capturedAt: dated when it arrived; at most 12 people; junk "by" cleaned', r.status === 200 && m && m.frame.capturedAt === m.serverNow && m.obs.length === 12 && m.by === 'scriptbadscript' && m.frame.seq === null, m && { f: m.frame, n: m.obs.length, by: m.by });
    r = await request('POST', '/pings?room=yard', frame({ obs: [] }));
    await waitFor(() => L.pings().length >= 4);
    check('a frame with nobody in it is passed on too (the HUD counts frames)', r.status === 200 && L.pings().length === 4 && L.pings()[3].data.obs.length === 0, r);

    section('bad requests');
    const bad = [['not JSON', '{nope', true], ['null', 'null', true], ['an array', '[1]', true], ['{}', {}], ['no frame', { obs: [] }], ['frame not an object', { frame: 3, obs: [] }],
      ['obs not a list', { frame: {}, obs: {} }], ['a number', '7', true], ['empty body', '', true]];
    for (const [name, body, raw] of bad) { r = await request('POST', '/pings?room=yard', body, raw); check('400 for ' + name, r.status === 400, r); }
    check('...none of them reached the lens', L.pings().length === 4, L.pings().length);
    r = await request('GET', '/pings?room=yard'); check('GET /pings is 405', r.status === 405, r);
    r = await request('PUT', '/pings?room=yard', frame()); check('PUT /pings is 405', r.status === 405, r);
    const big = JSON.stringify(frame({ pad: 'x'.repeat(40000) }));
    r = await request('POST', '/pings?room=yard', big, true); check('more than 32 KB is 413 (and the server lives on)', r.status === 413, r);
    r = await request('GET', '/time'); check('...the server still answers', r.status === 200, r);
    check('...and the lens got nothing from it', L.pings().length === 4, L.pings().length);

    section('rooms, the disk, the other routes');
    const L2 = listen('other'); await waitFor(() => L2.all.length >= 2);
    r = await request('POST', '/pings?room=yard', frame()); await waitFor(() => L.pings().length >= 5); await sleep(150);
    check('a frame goes to its own room only', L.pings().length === 5 && L2.pings().length === 0, [L.pings().length, L2.pings().length]);
    r = await request('POST', '/pings?room=a%20b!c', frame());
    check('a new room (named like /state names it: "a b!c" -> "abc") is made, as POST /state makes one: 200, nobody listening', r.status === 200 && JSON.parse(r.text).lenses === 0, r);
    r = await request('POST', '/pings', frame()); check('no room given: room "main"', r.status === 200, r);
    const st = JSON.parse((await request('GET', '/state?room=abc')).text);
    check('pings never become game state (GET /state of that room: state null)', st.state === null, st);
    r = await request('POST', '/state?room=yard', { ping: true }); check('POST /state still works (204)', r.status === 204, r);
    r = await request('POST', '/state?room=yard', { me: { x: 1, y: 2, spot: 'X' } }); check('POST /state {me} still works (204)', r.status === 204, r);
    await sleep(1800);
    const disk = fs.existsSync(DATA) ? fs.readFileSync(DATA, 'utf8') : '';
    check('nothing from the camera is saved to disk (the room file has no frame, no "cam-")', !/cam-|capturedAt|"obs"/.test(disk) && !/"abc"/.test(disk), disk.slice(0, 300));
    check('...the room file is still written for game state', /"yard"/.test(disk), disk.slice(0, 200));
    L.close(); L2.close();

    section('scripts/fake_ping.js');
    const L3 = listen('fake'); await waitFor(() => L3.all.length >= 2);
    const f = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'fake_ping.js'), 'http://127.0.0.1:' + PORT, 'fake', '-10', '45', 'toward'], { encoding: 'utf8', timeout: 15000 });
    check('fake_ping.js posts a frame the server takes (exit 0, HTTP 200)', f.status === 0 && /HTTP 200/.test(f.stdout), f.stdout + f.stderr);
    await waitFor(() => L3.pings().length >= 1);
    const fm = (L3.pings()[0] || {}).data;
    check('...and the lens gets it: one person 10 degrees left, 45 ft, facing him', fm && fm.obs.length === 1 && fm.obs[0].bearing === -10 && fm.obs[0].rangeFt === 45 && fm.obs[0].facing === 'toward', fm);
    const fb = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'fake_ping.js'), 'http://127.0.0.1:' + PORT, 'fake', '200', '45', 'toward'], { encoding: 'utf8', timeout: 15000 });
    check('fake_ping.js refuses a bearing past 90 (exit 2)', fb.status === 2, fb.stderr);
    L3.close();
  } finally { await stopServer(); }
}

function pageTests() {
  section('the glasses page');
  const html = fs.readFileSync(path.join(ROOT, 'public', 'hud.html'), 'utf8');
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  check('hud.html loads pings.js after field.js', srcs.indexOf('pings.js') > srcs.indexOf('field.js') && srcs.indexOf('field.js') >= 0, srcs);
  check('hud.html listens for the SSE event "pings"', /addEventListener\('pings'/.test(html));
  const P = require(path.join(ROOT, 'public', 'pings.js'));
  check('public/pings.js loads in Node and has make, makeHeadingLog, place, classify', ['make', 'makeHeadingLog', 'place', 'classify'].every((k) => typeof P[k] === 'function'));
}

(async () => {
  try { ownerTests(); pageTests(); await serverTests(); }
  catch (e) { check('the run itself', false, e.stack); }
  finally { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {} }
  console.log('\nTOTAL ' + pass + ' / ' + (pass + fail) + (fail ? '   (' + fail + ' FAILED)' : ''));
  process.exit(fail ? 1 : 0);
})();
