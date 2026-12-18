// v0.7 ears: microphone audio -> utterances -> POST /ears -> words -> the callout parser.
// Real speech-to-text when the server's helper is set up (asr/setup.sh, or ASR_PYTHON / ASR_MODEL_DIR); otherwise the
// server checks still run and the speech checks are skipped (said so). The speech is synthetic (Piper voice "ryan"),
// not a person, and the noise is made here: this proves the plumbing and gives a rough level, not field accuracy.
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PUB = path.join(ROOT, 'public');
const E = require(path.join(PUB, 'ears.js')), FIX = require(path.join(PUB, 'asrfix.js')), CALL = require(path.join(PUB, 'callouts.js'));
const FIELDS = require(path.join(PUB, 'fields.js'));
let fails = 0, total = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
function wav(file) {
  const b = fs.readFileSync(file); let o = 12, data = null, rate = 16000;
  while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'fmt ') rate = b.readUInt32LE(o + 12); if (id === 'data') data = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); }
  const x = new Float32Array(data.length / 2); for (let i = 0; i < x.length; i++) x[i] = data.readInt16LE(i * 2) / 32768; return { x, rate };
}
let seed = 9; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function noise(n, db) { const a = Math.pow(10, db / 20), y = new Float32Array(n); let b = 0; for (let i = 0; i < n; i++) { b = 0.97 * b + 0.03 * (rnd() * 2 - 1) * 6; y[i] = a * b; } return y; }
function mix(x, ndb) { const n = noise(x.length, ndb); return x.map((v, i) => v + n[i]); }
function up48(x) { const y = new Float32Array(x.length * 3); for (let i = 0; i < y.length; i++) { const p = i / 3, a = Math.floor(p), f = p - a; y[i] = (x[a] || 0) * (1 - f) + (x[a + 1] || 0) * f; } return y; }
function fm() { const box = { window: {}, module: { exports: {} }, console }; vm.runInNewContext(fs.readFileSync(path.join(PUB, 'field.js'), 'utf8'), box); return box.module.exports && box.module.exports.load ? box.module.exports : box.window.FIELD; }
const Fs = { maui: fm(), template: fm() }; Fs.maui.load(FIELDS.maui.layout); Fs.template.load(Fs.template.TEMPLATE);
function meaning(t, field) { const r = CALL.parse(t, { F: Fs[field], state: null, now: 1e6 }); if (!r || r.kind === 'none') return 'none'; return r.kind + ':' + (r.events || []).map((e) => e.t + '@' + (e.spot || e.team || '')).join(',') + (r.question || '') + (r.command || ''); }
function understand(raw, field) {   // the order hud.html uses (v0.7): as heard, then fixed word by word, then the closest field sentence
  const voc = CALL.vocabulary(Fs[field]); let m = meaning(raw, field); if (m !== 'none') return m;
  m = meaning(FIX.fix(raw, voc), field); if (m !== 'none') return m;
  const c = FIX.match(raw, voc, { min: 0.8 }); return c && c.margin >= 0.08 ? meaning(c.text, field) : 'none';
}

// ---- 1. the cutter, no server ----
const idx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ears', 'index.json'), 'utf8'));
const clips = idx.map((it) => Object.assign({}, it, wav(path.join(__dirname, 'fixtures', 'ears', it.file))));
function cutAll(x, muted, opt) { const c = E.makeCutter(opt), out = []; for (let i = 0; i < x.length; i += 1365) out.push(...c.push(x.subarray(i, i + 1365), muted)); return out; }
const line = []; const gap = new Float32Array(16000); clips.forEach((c) => { line.push(gap, c.x); }); line.push(gap);
const field = Float32Array.from([].concat(...line.map((a) => Array.from(a))));
const noisy = mix(field, -42);
const pieces = cutAll(noisy, false), ends = pieces.filter((p) => p.end);
check('the cutter finds each of the ' + clips.length + ' shouts once in light noise, nothing else', ends.length === clips.length, ends.length);
check('each shout goes out in pieces while he talks (more than one piece for a 1 s+ shout), numbered from 0', pieces.filter((p) => p.seq > 0).length >= 2 && pieces.every((p) => p.seq >= 0));
check('noise alone (6 s) is never sent', cutAll(noise(16000 * 6, -40), false).length === 0);
check('nothing is started while Jarvis speaks (muted)', cutAll(noisy, true).length === 0);
const long = mix(Float32Array.from([].concat(...Array(5).fill(Array.from(clips[2].x)))), -45);
const lp = cutAll(long, false).filter((p) => p.end);
check('a long ramble is cut at 6 s, never one endless upload', lp.length >= 1 && lp.every((p) => p.frames <= 301), lp.map((p) => p.frames));
const r48 = E.makeResampler(48000), x48 = up48(clips[0].x), back = []; for (let i = 0; i < x48.length; i += 4096) back.push(...r48(x48.subarray(i, i + 4096)));
check('48 kHz microphone audio comes back to 16 kHz at the right length', Math.abs(back.length - clips[0].x.length) <= 3, back.length + ' vs ' + clips[0].x.length);
check('μ-law sends 1 byte a sample (16 KB a second while he talks)', E.mulaw(new Float32Array(16000)).length === 16000);

// ---- 2. the server ----
const PORT = Number(process.env.HUD_TEST_PORT || 3141);
function req(method, p, body) { return new Promise((res) => { const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: body ? { 'content-type': 'application/octet-stream' } : {} }, (s) => { let d = ''; s.on('data', (c) => d += c); s.on('end', () => res({ status: s.statusCode, text: d })); }); r.on('error', () => res({ status: 0, text: '' })); if (body) r.write(Buffer.from(body)); r.end(); }); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const env = Object.assign({}, process.env, { PORT: String(PORT), DATA_FILE: path.join(require('os').tmpdir(), 'ears-test-' + process.pid + '.json') });
  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env, stdio: 'ignore' });
  let st = null; for (let i = 0; i < 100; i++) { await sleep(150); const r = await req('GET', '/ears'); if (r.status === 200) { st = JSON.parse(r.text); if (st.ok || (st.error && st.error !== 'starting')) break; } }
  check('GET /ears answers whether the server can turn speech into words', st !== null, st);
  check('a bad ears request is refused (no ear id)', (await req('POST', '/ears?seq=0&end=1', new Uint8Array(10))).status === 400);
  if (!st || !st.ok) {
    check('without the speech helper a post is refused with 503 so the HUD falls back', (await req('POST', '/ears?ear=x&seq=0&end=1', new Uint8Array(100))).status === 503);
    console.log('SKIP  speech checks: the speech helper is not set up here (' + (st && st.error) + '). Run asr/setup.sh.');
  } else {
    check('a piece out of order is refused (409) and the utterance dropped', (await req('POST', '/ears?ear=o&seq=3&end=0', new Uint8Array(100))).status === 409);
    const results = [];
    for (const [label, ndb] of [['quiet', -60], ['noisy', -32]]) {
      for (const c of clips) {
        const x = Float32Array.from([...new Float32Array(8000), ...c.x, ...new Float32Array(12000)]);
        const ps = cutAll(mix(x, ndb), false); let text = '', ms = 0;
        for (const p of ps) { const r = await req('POST', '/ears?ear=t' + p.id + '&seq=' + p.seq + '&end=' + (p.end ? 1 : 0) + '&enc=mulaw&rate=16000', E.mulaw(p.samples)); if (p.end && r.status === 200) { const j = JSON.parse(r.text); text = j.text; ms = j.ms; } }
        const want = meaning(c.said, c.field), got = understand(text, c.field);
        results.push({ label, said: c.said, heard: text, ok: got === want, wrong: got !== want && got !== 'none', ms });
      }
    }
    results.forEach((r) => console.log('      ' + r.label + ': "' + r.said + '" -> "' + r.heard + '" ' + (r.ok ? 'understood' : r.wrong ? 'WRONG' : 'missed') + ' (' + r.ms + ' ms)'));
    const q = results.filter((r) => r.label === 'quiet');
    check('quiet: every test shout comes back as words, and some are understood as said (these 4 are hard ones; the 255-line set is the accuracy measure)', q.every((r) => r.heard) && q.filter((r) => r.ok).length >= 1);
    check('no test shout is understood as something else (a wrong mark is worse than none)', results.every((r) => !r.wrong));
    check('the answer comes back fast (under 1.5 s from the last piece, this machine)', results.every((r) => r.ms < 1500), results.map((r) => r.ms));
  }
  srv.kill();
  console.log('\n' + (total - fails) + '/' + total + ' passed');
  process.exit(fails ? 1 : 0);
})();
