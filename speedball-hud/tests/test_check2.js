// v0.7: Glasses check 2 (public/check2.html), run in Node against the real server. A small stand-in page (no browser
// here), a fake microphone that plays a test clip, and the real ears.js. Checks:
//   1 SERVER VOICE IN: says what the server heard; says plainly when the server has no speech model or the mic is refused
//   2 DISPLAY SLEEP: a page that kept running passes; a page whose timers stopped while the lens was dark fails, with
//     how long it was hidden and how long it paused
//   3 COMPASS NORTH: says NORTH for a true heading and RELATIVE for one that only turns with him
//     ASR_PYTHON=... ASR_MODEL_DIR=... node tests/test_check2.js      (speech checks need the helper: asr/setup.sh)
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public'), PORT = Number(process.env.HUD_TEST_PORT || 3143);
let fails = 0, total = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail) : '')); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function wav(file) { const b = fs.readFileSync(file); let o = 12, d = null; while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'data') d = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); } const x = new Float32Array(d.length / 2); for (let i = 0; i < x.length; i++) x[i] = d.readInt16LE(i * 2) / 32768; return x; }
const clips = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ears', 'index.json'), 'utf8'));
const brick = wav(path.join(__dirname, 'fixtures', 'ears', clips.find((c) => c.said === "I'm in big brick").file));
function realFetch(u, o) {
  return new Promise((res) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method: (o && o.method) || 'GET', path: '/' + u }, (s) => { let b = ''; s.on('data', (c) => b += c); s.on('end', () => res({ ok: s.statusCode < 300, status: s.statusCode, json: () => Promise.resolve(JSON.parse(b || '{}')) })); });
    r.on('error', () => res({ ok: false, status: 0, json: () => Promise.resolve({}) }));
    if (o && o.body) r.write(Buffer.from(o.body)); r.end();
  });
}
// the page: buttons with a name and a .res line that keep their text; real timers; a clock that a test can jump
function load(query, setup) {
  const html = fs.readFileSync(path.join(PUB, 'check2.html'), 'utf8');
  const els = {}, dl = {}, wl = {}, jump = { ms: 0 };
  const doc = { hidden: false, activeElement: null,
    getElementById(id) {
      if (!els[id]) { const res = { textContent: '' }; els[id] = { id, className: '', res, _l: {}, innerHTML: '', lastChild: { textContent: '' },
        querySelector: (q) => q === '.res' ? res : { textContent: '' }, addEventListener(t, f) { this._l[t] = f; }, focus() { doc.activeElement = this; } }; }
      return els[id];
    },
    addEventListener(t, f) { (dl[t] = dl[t] || []).push(f); }, removeEventListener(t, f) { dl[t] = (dl[t] || []).filter((g) => g !== f); } };
  const mic = { node: null, queue: [], deny: false };
  const win = { document: doc, location: { search: query, href: 'https://x/check2.html' + query }, isSecureContext: true,
    URLSearchParams, Promise, Math, Number, String, JSON, Date, Float32Array, Int16Array, Uint8Array, Error,
    setTimeout, clearTimeout, setInterval, clearInterval, performance: { now: () => performance.now() + jump.ms },
    addEventListener(t, f) { (wl[t] = wl[t] || []).push(f); }, removeEventListener(t, f) { wl[t] = (wl[t] || []).filter((g) => g !== f); },
    navigator: { mediaDevices: { getUserMedia: () => mic.deny ? Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) : Promise.resolve({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{}] }) } },
    fetch: (u, o) => realFetch(u, o),
    AudioContext: class { constructor() { this.sampleRate = 16000; this.destination = {}; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      createScriptProcessor() { const n = { connect() {}, disconnect() {}, onaudioprocess: null }; mic.node = n; return n; } resume() {} close() {} } };
  win.window = win; win.self = win;
  if (setup) setup(win);
  const ctx = vm.createContext(win);
  vm.runInContext(fs.readFileSync(path.join(PUB, 'ears.js'), 'utf8'), ctx, { filename: 'ears.js' });
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m) => vm.runInContext(m[1], ctx, { filename: 'check2.html' }));
  // the microphone plays in real time: 4096 samples every 256 ms
  const pumpT = setInterval(() => { if (!mic.node || !mic.node.onaudioprocess) return; const b = new Float32Array(4096); let i = 0;
    while (i < 4096 && mic.queue.length) { const q = mic.queue[0], k = Math.min(4096 - i, q.x.length - q.at); b.set(q.x.subarray(q.at, q.at + k), i); i += k; q.at += k; if (q.at >= q.x.length) mic.queue.shift(); }
    for (let j = i; j < 4096; j++) b[j] = (Math.random() * 2 - 1) * 0.0005; mic.node.onaudioprocess({ inputBuffer: { getChannelData: () => b } }); }, 256);
  const P = { win, doc, els, mic, jump, close: () => clearInterval(pumpT),
    tap: (id) => els[id]._l.click(),
    row: (id) => win.__check.rows[id],
    shown: (id) => els[id].res.textContent,
    hide: (on) => { doc.hidden = on; (dl.visibilitychange || []).slice().forEach((f) => f({})); },
    async wait(id, ms) { for (let t = 0; t < ms; t += 100) { const r = P.row(id); if (r && (r.state === 'ok' || r.state === 'bad')) return r; await sleep(100); } return P.row(id); } };
  return P;
}
async function serverUp(env) {
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: path.join(require('os').tmpdir(), 'check2-' + process.pid + '.json') }, env), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { await sleep(150); const r = await realFetch('ears'); if (r.status === 200) { const j = await r.json(); if (j.ok || (j.error && j.error !== 'starting')) return { srv, ok: !!j.ok }; } }
  return { srv, ok: false };
}
(async () => {
  const html = fs.readFileSync(path.join(PUB, 'check2.html'), 'utf8');
  check('policy: talks only to its own server (connect-src self), loads only its own scripts', /connect-src 'self'/.test(html) && /script-src 'self' 'unsafe-inline'/.test(html) && !/connect-src [^;]*(https?:|\*)/.test(html));
  check('check.html (the v0.6 page) still sends nothing', /connect-src 'none'/.test(fs.readFileSync(path.join(PUB, 'check.html'), 'utf8')));
  let S = await serverUp({});
  if (!S.ok) console.log('NOTE  no speech helper here: the "heard" check below will fail (run asr/setup.sh)');
  {
    const P = load('');
    check('four lines, in order', JSON.stringify(Object.keys(P.els).filter((k) => ['ear', 'slp', 'cmp', 'gps'].includes(k))) === '["ear","slp","cmp","gps"]');
    P.tap('ear'); await sleep(1200);
    check('server voice in: asks him to say a callout', /SAY/.test(P.shown('ear')), P.shown('ear'));
    P.mic.queue.push({ x: brick, at: 0 });
    const r = await P.wait('ear', 15000);
    check('server voice in: passes and shows what the server heard', r.state === 'ok' && /BIG BRICK/.test(r.text) && /^PASS · /.test(P.shown('ear')), r);
    check('... and lets go of the microphone', P.mic.node && P.win.__check.busy === null, P.win.__check.busy);
    P.close();
  }
  {
    const P = load('');
    P.mic.deny = true; P.tap('ear');
    const r = await P.wait('ear', 5000);
    check('server voice in: a refused mic says BLOCKED', r.state === 'bad' && /BLOCKED/.test(r.text), r);
    P.close();
  }
  {   // flow v0.7: line 5, HEARS OUTSIDE THE MASK (a friend 2 m away: here the test clip, at a fifth of its level)
    const html2 = fs.readFileSync(path.join(PUB, 'check2.html'), 'utf8');
    check('line 5 is HEARS OUTSIDE THE MASK, after the first four', /id="out"[^>]*><span class="name">5 HEARS OUTSIDE THE MASK/.test(html2) && html2.indexOf('id="gps"') < html2.indexOf('id="out"'));
    let P = load('?rec=3');
    P.tap('out'); await sleep(1200);
    check('outside the mask: tells him a friend should talk from 2 m, with a countdown', /FRIEND: TALK FROM 2 M · \d S/.test(P.shown('out')), P.shown('out'));
    P.mic.queue.push({ x: brick.map((v) => v * 0.2), at: 0 });
    let r = await P.wait('out', 15000);
    check('outside the mask: a voice the server understands -> PASS with the words and the peak level', r.state === 'ok' && /^HEARD ".*" · PEAK -\d+ DB$/.test(r.text) && typeof r.peakDb === 'number' && r.peakDb > -40, r);
    P.close();
    P = load('?rec=3');
    P.tap('out');
    r = await P.wait('out', 15000);
    check('outside the mask: only room noise -> FAIL, NO WORDS, with the peak and floor levels', r.state === 'bad' && /^NO WORDS · PEAK -\d+ DB · FLOOR -\d+$/.test(r.text) && r.peakDb < -40, r);
    P.close();
    P = load('?rec=3'); P.mic.deny = true; P.tap('out');
    r = await P.wait('out', 5000);
    check('outside the mask: microphone refused -> says so', r.state === 'bad' && /NOT ALLOWED/.test(r.text), r);
    P.close();
  }
  S.srv.kill(); await sleep(300);
  S = await serverUp({ ASR: 'off' });
  {
    const P = load('');
    P.tap('ear'); const r = await P.wait('ear', 6000);
    check('server voice in: a server without the speech model says so (no false PASS)', r.state === 'bad' && r.text === 'SERVER HAS NO SPEECH MODEL', r);
    P.close();
  }
  S.srv.kill();
  {
    const P = load('?sleep=10');
    P.tap('slp'); await sleep(2000);
    check('display sleep: tells him what to do, with a countdown', /LET THE DISPLAY SLEEP/.test(P.shown('slp')), P.shown('slp'));
    P.hide(true); await sleep(1500); P.hide(false);           // dark 1.5 s, timers kept running
    let r = await P.wait('slp', 12000);
    check('display sleep: hidden but timers kept running -> PASS with how long it hid', r.state === 'ok' && /HID \d+ S · KEPT RUNNING/.test(r.text) && r.hides === 1, r);
    check('display sleep: being hidden does not stop this test (it stops the others)', r.state === 'ok');
    P.tap('slp'); await sleep(1500);
    P.hide(true); P.jump.ms += 6000; await sleep(400); P.hide(false);   // dark, and the page's clock jumps: timers were stopped
    r = await P.wait('slp', 12000);
    check('display sleep: timers stopped while dark -> FAIL naming the pause', r.state === 'bad' && /PAUSED [5-7] S/.test(r.text), r);
    P.close();
  }
  for (const [absolute, want] of [[true, 'NORTH'], [false, 'RELATIVE']]) {
    let lst = {};
    const P = load('', (w) => { w.DeviceOrientationEvent = function () {}; const add = w.addEventListener; w.addEventListener = (t, f) => { (lst[t] = lst[t] || []).push(f); add(t, f); }; });
    P.tap('cmp');
    for (let i = 0; i < 8; i++) { await sleep(150); (lst[absolute ? 'deviceorientationabsolute' : 'deviceorientation'] || []).forEach((f) => f({ alpha: 10 + i * 5, absolute })); }
    const r = await P.wait('cmp', 6000);
    check('compass: ' + (absolute ? 'a true heading' : 'a heading that only turns with him') + ' says ' + want, r.state === 'ok' && r.text.indexOf(want) >= 0, r);
    P.close();
  }
  console.log('\n' + (total - fails) + '/' + total + ' passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
