// v0.7.2: the cutter with paintball fire around him. Synthetic marker pops (fixed seed: a few ms attack, ~30 ms decay,
// bursts at ~12 balls/s) and the fixture callouts. No server needed.   node tests/test_ears_gunfire.js
'use strict';
const fs = require('fs'), path = require('path');
const E = require(path.join(__dirname, '..', 'public', 'ears.js'));
let fails = 0, total = 0;
function check(name, ok, detail) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail !== undefined ? '  ' + JSON.stringify(detail) : '')); }
function wav(file) { const b = fs.readFileSync(file); let o = 12, d = null; while (o < b.length) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'data') d = b.subarray(o + 8, o + 8 + n); o += 8 + n + (n & 1); } const x = new Float32Array(d.length / 2); for (let i = 0; i < x.length; i++) x[i] = d.readInt16LE(i * 2) / 32768; return x; }
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
function fire(n, peak) {          // bursts of 2-10 shots at 10-15 balls/s with short gaps, about half the time
  const y = new Float32Array(n); let t = 0.1;
  while (t < n / 16000) {
    const k = 2 + Math.floor(rnd() * 9), bps = 10 + rnd() * 5;
    for (let j = 0; j < k; j++) {
      const s = Math.floor((t + j / bps) * 16000), ta = 0.0005 + rnd() * 0.0015, td = 0.006 + rnd() * 0.006, a = peak * (0.7 + rnd() * 0.6);
      let prev = 0;
      for (let i = 0; i < 1000 && s + i < n; i++) { const tt = i / 16000, w = rnd() * 2 - 1, v = w - 0.6 * prev; prev = w; y[s + i] += a * (1 - Math.exp(-tt / ta)) * Math.exp(-tt / td) * v; }
    }
    t += k / bps + 0.15 + rnd() * 0.85;
  }
  return y;
}
function run(x, opt) { const c = E.makeCutter(opt), segs = [], open = {}; let pos = 0;
  const take = (ps) => { for (const p of ps) { const o = open[p.id] || (open[p.id] = { n: 0 }); o.n += p.samples.length; if (p.end) { segs.push({ start: pos - o.n, end: pos, n: o.n }); delete open[p.id]; } } };
  for (let i = 0; i + 320 <= x.length; i += 320) { pos = i + 320; take(c.push(x.subarray(i, i + 320), false)); }
  take(c.flush()); return segs; }
const noiseFloor = (n) => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = (rnd() * 2 - 1) * 0.0015; return y; };

// 1. fire alone, 6 s: v0.7 sends it to the server as "speech"; v0.7.2 sends nothing
seed = 7; let x = noiseFloor(96000); const f1 = fire(96000, 0.5); for (let i = 0; i < x.length; i++) x[i] += f1[i];
check('own marker alone: v0.7 cutter takes pops for speech (the problem)', run(x, { voicing: false }).length >= 1, run(x, { voicing: false }).length);
check('own marker alone: v0.7.2 cutter sends nothing', run(x).length === 0, run(x).length);
seed = 11; x = noiseFloor(96000); const f2 = fire(96000, 0.05); for (let i = 0; i < x.length; i++) x[i] += f2[i];
check('distant fire alone: nothing sent', run(x).length === 0, run(x).length);

// 2. each fixture callout said with his marker going off (3 s of fire first, 1.5 s after): one utterance, all of it
const clips = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ears', 'index.json'), 'utf8'));
for (const c of clips) {
  const s = wav(path.join(__dirname, 'fixtures', 'ears', c.file)); let m = 0; for (const v of s) m = Math.max(m, Math.abs(v));
  const pre = 48000, n = pre + s.length + 24000; seed = 5 + c.file.length; x = noiseFloor(n); const f = fire(n, 0.5);
  for (let i = 0; i < n; i++) x[i] += f[i]; for (let i = 0; i < s.length; i++) x[pre + i] += s[i] / m * 0.5;
  for (let i = 0; i < n; i++) x[i] = Math.max(-1, Math.min(1, x[i]));
  const segs = run(x), sp = segs.filter((g) => g.end > pre && g.start < pre + s.length);
  let on = 0, off = s.length - 1; while (Math.abs(s[on]) < 0.05 * m) on++; while (Math.abs(s[off]) < 0.05 * m) off--;   // where the words are
  const cover = sp.some((g) => g.start <= pre + on && g.end >= pre + off);
  check('"' + c.said + '" with fire: one utterance covers it', sp.length === 1 && cover, segs.map((g) => [(g.start - pre) / 16 | 0, (g.end - pre - s.length) / 16 | 0]));
  check('"' + c.said + '" with fire: no pops-only utterances', segs.length === sp.length, segs.length - sp.length);
}
// 3. no fire: the same callouts are still cut as before (one utterance each, same as v0.7)
for (const c of clips) {
  const s = wav(path.join(__dirname, 'fixtures', 'ears', c.file)); x = noiseFloor(16000 + s.length + 16000); seed = 3;
  for (let i = 0; i < s.length; i++) x[16000 + i] += s[i];
  const a = run(x), b = run(x, { voicing: false });
  check('"' + c.said + '" quiet: one utterance, like v0.7', a.length === 1 && b.length === 1 && Math.abs(a[0].n - b[0].n) <= 16000 * 0.3, [a.map((g) => g.n), b.map((g) => g.n)]);
}
console.log(fails ? fails + ' of ' + total + ' FAILED' : 'all ' + total + ' passed');
process.exit(fails ? 1 : 0);
