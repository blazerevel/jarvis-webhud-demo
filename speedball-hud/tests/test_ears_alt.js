// v0.7.1: the server's second reading ("alt", Moonshine tiny) on the real page, with a canned server answer.
// Based on test_ears_hud.js. v0.7: the glasses' case on the real page. hud.html loaded in Node (tests/lens_harness/fakedom.js) with NO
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
    win.fetch = (u, o) => /^ears(\?|$)/.test(u) ? fakeEars(u, o) : stub(u, o);
  } });
  await p.advance(300);
  const btn = p.els.fields && p.els.fields.children.find((b) => b.dataset && b.dataset.field === room);
  if (btn) btn._l.click({ preventDefault() {} });
  // let the real requests come back: advance the fake clock and give node real time too
  p.run = async (ms) => { for (let t = 0; t < ms; t += 256) { mic.pump(); await p.advance(256, 64); await sleep(5); } };
  await p.run(1500);
  return { p, mic, H: p.win.__hud };
}

let ANSWER = { ok: true, text: '', alt: '' };
function fakeEars(u, o) {
  const j = /^ears\?/.test(u) ? (/end=1/.test(u) ? ANSWER : null) : { ok: true, model: 'fake' };
  return Promise.resolve({ ok: true, status: j ? 200 : 204, json: () => Promise.resolve(j || {}), text: () => Promise.resolve(JSON.stringify(j || {})) });
}
(async () => {
  const { p, mic, H } = await page('maui');
  check('server path picked', H().mic.engine === 'ears', H().mic);
  await p.run(1200);
  for (let i = 0; i < 60 && !H.quiet(); i++) await p.run(256);
  const c = clips[0];
  async function say(ans) {
    ANSWER = ans; const prev = H().heard; mic.say(c.x);
    for (let t = 0; t < 8000; t += 256) { await p.run(256); if (H().heard !== prev) break; }
    await p.run(800); for (let i = 0; i < 60 && !H.quiet(); i++) await p.run(256); return H();
  }
  let h = await say({ ok: true, text: 'They are competing', alt: 'their maya two' });
  check('first reading not a callout, second is: the second is used', /maya two/i.test(h.heard || ''), h.heard);
  h = await say({ ok: true, text: 'I\'m in big brick', alt: 'their maya one' });
  check('first reading is a callout: the second is not looked at', /big brick/i.test(h.heard || ''), h.heard);
  h = await say({ ok: true, text: '', alt: 'snake two is out' });
  check('first reading empty, second a callout: used', /snake two/i.test(h.heard || ''), h.heard);
  h = await say({ ok: true, text: 'hello there', alt: 'hello world' });
  check('neither a callout: nothing marked, the first is shown as heard', /hello there/i.test(h.heard || ''), h.heard);
  console.log('\n' + (total - fails) + '/' + total + ' passed');
  process.exit(fails ? 1 : 0);
})();
