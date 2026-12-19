// v0.7.6: how much "shot from snake side" gains from line of sight, on the research model only (no real games).
// The shooter is drawn from the research table (5v5 rec) over the bunkers of that lane that can see him (FLOW.sees).
// Compared: v0.7.5 (always the lane's middle bunker) and v0.7.6 (FLOW.narrow). node tests/eval_narrow_v076.js
'use strict';
const path = require('path'), PUB = path.join(__dirname, '..', 'public');
global.window = global.window || {}; require(path.join(PUB, 'field.js'));
const F = global.window.FIELD, FIELDS = require(path.join(PUB, 'fields.js')), FLOW = require(path.join(PUB, 'flow.js')), DATA = require(path.join(PUB, 'flowdata.js'));
for (const fid of ['maui', 'sunol']) for (const sec of [5, 10, 20, 40]) {
  F.load(FIELDS[fid].layout);
  const tab = FLOW.table(DATA[fid], 'rec', 5, sec), by = {}; F.SPOTS.forEach((s) => (by[s.name] = s));
  let n = 0, hitOld = 0, hitNew = 0, dOld = 0, dNew = 0;
  F.SPOTS.filter((s) => s.side === 'us' && s.bi >= 0).forEach((m) => {
    const me = { spot: m.name, x: m.x, y: m.y }, seen = FLOW.sees(F, me);
    ['S', 'D'].forEach((lane) => {
      const laneSpots = F.SPOTS.filter((s) => new RegExp('^their ' + lane + '\\d+$').test(s.name)).map((s) => s.name);
      const mid = laneSpots[Math.floor((laneSpots.length - 1) / 2)], set = seen.filter((q) => laneSpots.indexOf(q) >= 0);
      if (!set.length) return;
      let ws = set.map((q) => tab[q.replace(/^their /, '')] || 0), tot = ws.reduce((a, b) => a + b, 0);
      if (tot <= 0) { ws = set.map(() => 1); tot = set.length; }
      const r = FLOW.narrow(DATA, F, { fieldId: fid, me, lane, near: mid, sec, profile: 'rec', n: 5 });
      const pick = r ? r.spot : mid;
      set.forEach((q, i) => {
        const p = ws[i] / tot;
        hitOld += q === mid ? p : 0; hitNew += q === pick ? p : 0;
        dOld += p * Math.hypot(by[q].x - by[mid].x, by[q].y - by[mid].y); dNew += p * Math.hypot(by[q].x - by[pick].x, by[q].y - by[pick].y);
      });
      n++;
    });
  });
  console.log(fid + ' ' + String(sec).padStart(2) + ' s: ' + n + ' cases | right bunker: middle ' + (100 * hitOld / n).toFixed(0) + '% -> line of sight ' + (100 * hitNew / n).toFixed(0) +
    '% | average miss: ' + (dOld / n).toFixed(1) + ' ft -> ' + (dNew / n).toFixed(1) + ' ft');
}
