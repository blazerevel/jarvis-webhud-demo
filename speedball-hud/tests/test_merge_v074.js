// v0.7.4 merge check: a spotless out ("one out", "he's out") said this point removes one enemy guess on the lens,
// and the count goes away with the next "new point". Fake page, no canvas, no network.
'use strict';
const { livePage } = require('./lens_harness/hlib074.js');
let total = 0, fails = 0;
function check(name, ok, info) { total++; if (!ok) fails++; console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (info !== undefined ? '  ' + JSON.stringify(info) : '')); }
async function hb(p, ms, every = 1000, step = 100) { for (let t = 0; t < ms; t += every) { p.beat(); await p.advance(every, step); } }
async function sayQuiet(p, text) {
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < 200 && !p.H.quiet(); i++) { p.beat(); await p.advance(100, 100); }
    const r = p.H.hear(text); if (!(r && (r.held || r.echo))) return r;
    p.beat(); await p.advance(1000, 100);
  }
}
const enemies = (d) => (d.guesses || []).filter((g) => /them|enemy|red/i.test(JSON.stringify(g))).length;
(async () => {
  for (const fid of ['maui', 'sunol']) {
    const p = await livePage(fid);
    const BASE = p.spot('BASE');
    p.send({ players: [], me: { x: BASE.x, y: BASE.y, spot: 'BASE' }, point: null }); await hb(p, 2000);
    await sayQuiet(p, 'jarvis new point'); await hb(p, 12000);
    const d0 = p.H.paintAt({ state: undefined, spotter: false }), e0 = enemies(d0), a0 = (d0.guesses || []).length;
    await sayQuiet(p, 'one out'); await hb(p, 2000);
    const d1 = p.H.paintAt({ state: undefined, spotter: false }), e1 = enemies(d1), a1 = (d1.guesses || []).length;
    check(fid + ': "one out" with no spot removes one guess this point', (e0 > 0 ? e1 === e0 - 1 : a1 === a0 - 1), { e0, e1, a0, a1 });
    await sayQuiet(p, 'jarvis new point'); await hb(p, 12000);
    const d2 = p.H.paintAt({ state: undefined, spotter: false }), a2 = (d2.guesses || []).length;
    check(fid + ': the next "new point" forgets it (guesses back)', a2 === a0, { a0, a2 });
  }
  console.log('TOTAL ' + (total - fails) + ' / ' + total); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
