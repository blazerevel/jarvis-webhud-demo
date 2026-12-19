// node tests/gpssim/sure_v075.js [--quick] [--seed=N] [--json]      (GPS_PUB=/path/to/public to run another checkout)
// v0.7.5: how often the lens can drop the "?" after his bunker (sure) and how often it is then wrong, with where the
// marker is at the end of each hold. Columns per field: holdEnd = right at the end of a hold, sure = share of held
// seconds marked sure, P(w|s) = of those, how many were wrong. --seed adds to every scenario's seed (a fresh run that
// the tuning never saw). Same scenarios and seeds as compare.js.
'use strict';
const { runScenario } = require('./sim.js');
const { SCEN } = require('./compare.js');
const ROWS = ['2m white + 3m offset, still 8s', '2m + drift 2.5m, still 8s', '3.5m + drift 2.5m, still 8s',
  '3.5m + drift, start box +-12ft, still 0s', '3.5m + drift, start box +-12ft, still 2s', '3.5m + drift, start box +-12ft, still 8s',
  '2m, no drift, start box +-12ft, still 8s', '3.5m + drift + jumps + drops, honest acc', '3.5m + drift + jumps + drops, lying acc',
  '2m, ends switched, HUD not told, still 8s', '2m, ends switched, HUD told'];
function run(N, seed) {
  const out = [];
  for (const name of ROWS) {
    const sc = SCEN.find(([n]) => n === name)[1], r = { name };
    for (const fid of ['maui', 'sunol']) r[fid] = runScenario(fid, sc, N, 1000 + name.length * 13 + (seed || 0));
    out.push(r);
  }
  return out;
}
module.exports = { ROWS, run };
if (require.main !== module) return;
const quick = process.argv.includes('--quick'), N = quick ? 20 : 60;
const sa = process.argv.find((a) => /^--seed=/.test(a)), seed = sa ? +sa.slice(7) : 0;
const rows = run(N, seed);
if (process.argv.includes('--json')) { console.log(JSON.stringify(rows)); return; }
const pc = (v) => isNaN(v) ? '    - ' : ((v * 100).toFixed(1) + '%').padStart(6);
console.log('scenario (' + N + ' sessions x 5 points, seed +' + seed + ')'.padEnd(10) + '\n' + ''.padEnd(44) + '| maui: holdEnd  sure P(w|s) | sunol: holdEnd  sure P(w|s)');
for (const r of rows) console.log(r.name.padEnd(44) + '|       ' + pc(r.maui.holdEnd) + pc(r.maui.sureShare) + pc(r.maui.wrongGivenSure) + ' |        ' + pc(r.sunol.holdEnd) + pc(r.sunol.sureShare) + pc(r.sunol.wrongGivenSure));
