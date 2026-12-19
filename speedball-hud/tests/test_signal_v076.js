// v0.7.6: check page 2, line 6 FIELD SIGNAL, against a fake link (no browser, no server).
//   node tests/test_signal_v076.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const PUB = path.join(__dirname, '..', 'public');
let pass = 0, fail = 0;
const check = (n, ok, info) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok || info === undefined ? '' : '  ' + JSON.stringify(info))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// link(i) -> {ms, drop, status} for the i-th /time; ears -> {ms, json} or null (network error)
function load(link, ears) {
  const html = fs.readFileSync(path.join(PUB, 'check2.html'), 'utf8'), els = {};
  const doc = { hidden: false, activeElement: null, addEventListener() {}, removeEventListener() {},
    getElementById(id) { if (!els[id]) { const res = { textContent: '' }; els[id] = { id, className: '', res, _l: {}, innerHTML: '', lastChild: { textContent: '' },
      querySelector: (q) => (q === '.res' ? res : { textContent: '' }), addEventListener(t, f) { this._l[t] = f; }, focus() { doc.activeElement = this; } }; } return els[id]; } };
  let n = 0;
  const win = { document: doc, location: { search: '?sig=10', href: 'https://x/check2.html?sig=10' }, isSecureContext: true, URLSearchParams, Promise, Math, Number, String, JSON, Date,
    setTimeout, clearTimeout, setInterval, clearInterval, performance, addEventListener() {}, removeEventListener() {}, navigator: {},
    fetch(u) {
      if (/^time/.test(u)) { const l = link(n++); return new Promise((res, rej) => { if (l.drop) return; setTimeout(() => (l.err ? rej(new Error('x')) : res({ ok: (l.status || 200) < 300, status: l.status || 200 })), l.ms); }); }
      if (/^ears/.test(u)) return new Promise((res, rej) => setTimeout(() => (ears.json ? res({ json: () => Promise.resolve(ears.json) }) : rej(new Error('x'))), ears.ms));
      return Promise.reject(new Error('?'));
    } };
  win.window = win; win.self = win;
  const ctx = vm.createContext(win);
  win.EARS = {};      // check2 reads EARS only in lines 1 and 5
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m) => vm.runInContext(m[1], ctx, { filename: 'check2.html' }));
  return { tap: () => els.sig._l.click(), row: () => win.__check.rows.sig, shown: () => els.sig.res.textContent, order: () => Object.keys(win.__check.rows) };
}
async function run(link, ears) {
  const P = load(link, ears); P.tap();
  for (let t = 0; t < 30000; t += 100) { const r = P.row(); if (r && (r.state === 'ok' || r.state === 'bad')) return { r, shown: P.shown(), P }; await sleep(100); }
  return { r: P.row(), shown: P.shown(), P };
}
const UP = { ms: 40, json: { ok: true, model: 'base' } };
(async () => {
  let x = await run(() => ({ ms: 60 }), UP);
  check('good link + speech up: PASS · GOOD', x.r.state === 'ok' && /^PASS · GOOD · 0 LOST/.test(x.shown), x.shown);
  check('line 6 is on the page and in the order', x.P.order().indexOf('sig') === 5);
  check('median and 90% reported', x.r.medianMs >= 50 && x.r.p90Ms >= 50 && x.r.lost === 0, x.r);
  x = await run(() => ({ ms: 1200 }), UP);
  check('slow link (1.2 s each): FAIL · WEAK', x.r.state === 'bad' && /WEAK/.test(x.shown), x.shown);
  x = await run((i) => (i % 3 === 0 ? { drop: true } : { ms: 60 }), UP);
  check('a third of requests never answer: FAIL · WEAK with the count', x.r.state === 'bad' && /WEAK · 4 LOST/.test(x.shown), x.shown);
  x = await run((i) => (i === 4 ? { err: true, ms: 10 } : { ms: 60 }), UP);
  check('one lost in 10: still PASS', x.r.state === 'ok' && x.r.lost === 1, x.shown);
  x = await run(() => ({ ms: 60 }), { ms: 50, json: { ok: false, starting: true } });
  check('speech server still starting: FAIL, says run again', x.r.state === 'bad' && /STILL STARTING/.test(x.shown), x.shown);
  x = await run(() => ({ ms: 60 }), { ms: 50, json: null });
  check('speech server unreachable: FAIL · NO SPEECH SERVER', x.r.state === 'bad' && /NO SPEECH SERVER/.test(x.shown), x.shown);
  x = await run(() => ({ status: 503, ms: 30 }), UP);
  check('server answering 503 every time: FAIL', x.r.state === 'bad' && x.r.lost === 10, x.shown);
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
