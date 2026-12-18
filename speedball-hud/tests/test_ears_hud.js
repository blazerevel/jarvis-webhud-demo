// v0.7: the glasses' case on the real page. hud.html loaded in Node (tests/lens_harness/fakedom.js) with NO
// SpeechRecognition, like the glasses' browser, a fake microphone (getUserMedia + AudioContext) that plays the test
// clips, and the real v0.7 server with its speech helper. Checks that the lens picks the server path by itself, that a
// spoken callout ends up marked on the lens, and that a server without
// the speech helper leaves the lens saying NO MICROPHONE instead of pretending to listen.
//     ASR_PYTHON=... ASR_MODEL_DIR=... node tests/test_ears_hud.js
// The canvas is a stand-in that draws nothing (this test is about the microphone, not the picture).
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), Module = require('module'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
const realLoad = Module._load;
Module._load = function (req, parent, isMain) {
  if (req === '@napi-rs/canvas') {
    const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : (k === 'measureText' ? (t) => ({ width: String(t).length * 8, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3 })
      : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} })
      : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : k === 'getLineDash' ? () => [] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
    return { createCanvas: (w, h) => ({ width: w, height: h, style: {}, getContext: () => ctx, toBuffer: () => Buffer.alloc(0), addEventListener() {} }), GlobalFonts: { registerFromPath() {} } };
  }
  return realLoad.apply(this, arguments);
};
const make = require('./lens_harness/fakedom.js');
let fails = 0, total = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
function wav(file) { const b = fs.readFileSync(file); let o = 12, d = null; while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'data') d = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); } const x = new Float32Array(d.length / 2); for (let i = 0; i < x.length; i++) x[i] = d.readInt16LE(i * 2) / 32768; return x; }
const clips = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ears', 'index.json'), 'utf8')).map((c) => Object.assign(c, { x: wav(path.join(__dirname, 'fixtures', 'ears', c.file)) }));
const PORT = Number(process.env.HUD_TEST_PORT || 3142);
function realFetch(u, o) {
  return new Promise((res) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method: (o && o.method) || 'GET', path: '/' + u }, (s) => { let b = ''; s.on('data', (c) => b += c); s.on('end', () => res({ ok: s.statusCode < 300, status: s.statusCode, json: () => Promise.resolve(JSON.parse(b || '{}')), text: () => Promise.resolve(b) })); });
    r.on('error', () => res({ ok: false, status: 0, json: () => Promise.resolve({}), text: () => Promise.resolve('') }));
    if (o && o.body) r.write(Buffer.from(o.body)); r.end();
  });
}
// a microphone the test plays into: 16 kHz, 4096-sample blocks, silence when nothing is queued
function fakeMic(win) {
  const mic = { node: null, queue: [], asked: 0, deny: false };
  win.navigator.mediaDevices = { getUserMedia: (c) => { mic.asked++; return mic.deny ? Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) : Promise.resolve({ getTracks: () => [{ stop() {} }], getAudioTracks: () => [{}] }); } };
  win.AudioContext = class { constructor() { this.sampleRate = 16000; this.state = 'running'; this.destination = {}; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { const n = { connect() {}, disconnect() {}, onaudioprocess: null }; mic.node = n; return n; } resume() {} close() {} };
  win.Float32Array = Float32Array; win.Uint8Array = Uint8Array;
  mic.pump = () => { if (!mic.node || !mic.node.onaudioprocess) return; const b = new Float32Array(4096); let i = 0; while (i < 4096 && mic.queue.length) { const q = mic.queue[0]; const k = Math.min(4096 - i, q.x.length - q.at); b.set(q.x.subarray(q.at, q.at + k), i); i += k; q.at += k; if (q.at >= q.x.length) mic.queue.shift(); }
    for (let j = i; j < 4096; j++) b[j] = (Math.random() * 2 - 1) * 0.0005; mic.node.onaudioprocess({ inputBuffer: { getChannelData: () => b } }); };
  mic.say = (x) => mic.queue.push({ x, at: 0 });
  return mic;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page(room, extraQ) {
  let mic;
  const p = make(PUB, '?room=' + room + (extraQ || ''), { extend: (win) => {
    mic = fakeMic(win); const stub = win.fetch;
    win.fetch = (u, o) => /^ears(\?|$)/.test(u) ? realFetch(u, o) : stub(u, o);
  } });
  await p.advance(300);
  const btn = p.els.fields && p.els.fields.children.find((b) => b.dataset && b.dataset.field === room);
  if (btn) btn._l.click({ preventDefault() {} });
  // let the real requests come back: advance the fake clock and give node real time too
  p.run = async (ms) => { for (let t = 0; t < ms; t += 256) { mic.pump(); await p.advance(256, 64); await sleep(5); } };
  await p.run(1500);
  return { p, mic, H: p.win.__hud };
}
async function serverUp(env) {
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: path.join(require('os').tmpdir(), 'earshud-' + process.pid + '.json') }, env), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { await sleep(150); const r = await realFetch('ears'); if (r.status === 200) { const j = await r.json(); if (j.ok || (j.error && j.error !== 'starting')) return { srv, ok: !!j.ok, j }; } }
  return { srv, ok: false };
}
(async () => {
  let S = await serverUp({});
  if (!S.ok) console.log('NOTE  the speech helper is not set up here; the speech checks below will fail (run asr/setup.sh or set ASR_PYTHON / ASR_MODEL_DIR)');
  {
    const { p, mic, H } = await page('maui');
    let h = H();
    check('glasses case: no browser recogniser, so the lens listens through the server', h.mic.engine === 'ears' && h.mic.can === true, h.mic);
    check('the microphone was asked for once, from the tap that picked the field', mic.asked === 1, mic.asked);
    check('the lens shows it is listening (MIC ON)', h.mic.state === 'on', h.mic.state);
    await p.run(1200);
    for (let i = 0; i < 60 && !H.quiet(); i++) await p.run(256);   // Jarvis's hello has finished
    const waitHeard = async (prev, ms) => { for (let t = 0; t < ms; t += 256) { await p.run(256); if (H().heard !== prev) break; } await p.run(800); return H(); };
    const saidN = H().said.length;
    const c = clips.find((x) => x.said === "I'm in big brick");
    mic.say(c.x); h = await waitHeard(H().heard, 8000);
    check('"I\'m in big brick" said into the glasses mic: heard and understood', /big brick/i.test(h.heard || ''), h.heard);
    check('... and Jarvis answers it (this fake has no team-server feed, so the answer is "no signal")', h.said.length > saidN, h.said.slice(saidN));
    for (let i = 0; i < 60 && !H.quiet(); i++) await p.run(256);
    const c2 = clips.find((x) => x.said === 'pinned from maya one');
    mic.say(c2.x); h = await waitHeard(H().heard, 8000);
    check('a second callout is heard too ("pinned from maya one"; the recogniser often hears "10 from my one")', /maya one|pinned|my one/i.test(h.heard || ''), h.heard);
    // (that nothing is recorded while Jarvis speaks is checked on the cutter in test_ears.js; here the page's
    //  voice engine has no hook to hold it speaking)
  }
  S.srv.kill(); await sleep(300);
  S = await serverUp({ ASR: 'off' });
  {
    const { p, H } = await page('maui');
    await p.run(2000);
    const h = H();
    check('a server without the speech helper: the lens stops trying and says it cannot hear (not MIC ON)', h.mic.earsGone === true && h.mic.state === 'none' && h.mic.can === false, h.mic);
  }
  {
    const { p, H } = await page('maui', '&ears=0');
    check('?ears=0 never uses the server path (no recogniser here: no microphone)', H().mic.engine !== 'ears' && H().mic.can === false, H().mic);
  }
  S.srv.kill();
  console.log('\n' + (total - fails) + '/' + total + ' passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
