// node tests/gpssim/compare.js [--quick] [--json]
// The scenarios of the v0.7.4 fix list, each run with the re-zero ON and OFF on this checkout (same seeds, same GPS).
// Columns: timeRt = share of hold seconds on the right bunker, holdEnd = right at the end of each hold,
// sureShr = share of hold seconds marked sure, P(wrong|sure) = of those, how many were wrong.
'use strict';
const { runScenario } = require('./sim.js');
const NOJ = { jumpP: 0, jumpM: [15, 30], jumpDur: [1, 1], dropP: 0, dropDur: [3, 10] };
const REALJ = { jumpP: 0.01, jumpM: [15, 30], jumpDur: [1, 5], dropP: 0.01, dropDur: [3, 10] };
const SCEN = [
  ['2m white + 3m offset, still 8s', { gps: Object.assign({}, NOJ, { sig: 2, jumpP: 0.03, jumpM: [15, 35] }), shiftAfterCal: 3, still: 8 }],
  ['2m + drift 2.5m, still 8s', { gps: Object.assign({}, NOJ, { sig: 2, biasSig: 2.5, biasTau: 300 }), still: 8 }],
  ['3.5m + drift 2.5m, still 8s', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5, biasTau: 300 }), still: 8 }],
  ['3.5m + drift, start box +-12ft, still 0s', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 0, startBox: 12 }],
  ['3.5m + drift, start box +-12ft, still 2s', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 2, startBox: 12 }],
  ['3.5m + drift, start box +-12ft, still 8s', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 8, startBox: 12 }],
  ['2m, no drift, start box +-12ft, still 8s', { gps: Object.assign({}, NOJ, { sig: 2 }), still: 8, startBox: 12 }],
  ['3.5m + drift, fidget 8ft for 8s', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 8, fidget: 8 }],
  ['3.5m + drift, walking in 15s, still 0', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5 }), still: 0, walkIn: 15 }],
  ['3.5m + drift, walking in 15s, still 0, phone speed', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5, doppler: 0.3 }), still: 0, walkIn: 15 }],
  ['3.5m + drift, still 8s, phone speed', { gps: Object.assign({}, NOJ, { sig: 3.5, biasSig: 2.5, doppler: 0.3 }), still: 8 }],
  ['3.5m + drift + jumps + drops, honest acc', { gps: Object.assign({}, REALJ, { sig: 3.5, biasSig: 2.5, accMode: 'honest' }), still: 8, startBox: 8 }],
  ['3.5m + drift + jumps + drops, lying acc', { gps: Object.assign({}, REALJ, { sig: 3.5, biasSig: 2.5, accMode: 'liar' }), still: 8, startBox: 8 }],
  ['5m + drift 3m + jumps + drops, lying acc', { gps: Object.assign({}, REALJ, { sig: 5, biasSig: 3, accMode: 'liar' }), still: 2, startBox: 8 }],
  ['2m, ends switched, HUD not told, still 2s', { gps: Object.assign({}, NOJ, { sig: 2 }), still: 2, endB: true }],
  ['2m, ends switched, HUD not told, still 8s', { gps: Object.assign({}, NOJ, { sig: 2 }), still: 8, endB: true }],
  ['2m, ends switched, HUD told', { gps: Object.assign({}, NOJ, { sig: 2 }), still: 8, endB: true, told: true }]
];
function run(N, cfg) {
  const rows = [];
  for (const [name, sc] of SCEN) for (const fid of ['maui', 'sunol']) {
    const on = runScenario(fid, Object.assign({}, sc, { cfg: Object.assign({}, cfg || {}) }), N, 1000 + name.length * 13);
    const off = runScenario(fid, Object.assign({}, sc, { cfg: Object.assign({}, cfg || {}, { zeroMax: -1 }) }), N, 1000 + name.length * 13);
    rows.push({ name, fid, on, off });
  }
  return rows;
}
module.exports = { SCEN, run };
if (require.main !== module) return;
const quick = process.argv.includes('--quick'), N = quick ? 20 : 60;
const rows = run(N);
if (process.argv.includes('--json')) { console.log(JSON.stringify(rows)); return; }
const pc = (v) => isNaN(v) ? '   -  ' : ((Math.round(v * 1000) / 10).toFixed(1) + '%').padStart(6);
console.log('scenario'.padEnd(44) + 'field  | re-zero ON: timeRt holdEnd sureShr P(w|s) | OFF: timeRt holdEnd sureShr P(w|s) | ON-OFF timeRt');
for (const r of rows) {
  console.log(r.name.padEnd(44) + r.fid.padEnd(6) + ' |            ' + pc(r.on.timeRight) + ' ' + pc(r.on.holdEnd) + '  ' + pc(r.on.sureShare) + ' ' + pc(r.on.wrongGivenSure) +
    ' |      ' + pc(r.off.timeRight) + ' ' + pc(r.off.holdEnd) + '  ' + pc(r.off.sureShare) + ' ' + pc(r.off.wrongGivenSure) + ' | ' + ((r.on.timeRight - r.off.timeRight) * 100).toFixed(1).padStart(5));
}
