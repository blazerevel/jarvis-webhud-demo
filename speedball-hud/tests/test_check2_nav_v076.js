// v0.7.6: check page 2 has a way out to the HUD (it used to trap the wearer). node tests/test_check2_nav_v076.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const PUB = path.join(__dirname, '..', 'public');
let pass = 0, fail = 0;
const check = (n, ok, info) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok || info === undefined ? '' : '  ' + JSON.stringify(info))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function load(search) {
  const html = fs.readFileSync(path.join(PUB, 'check2.html'), 'utf8'), els = {}, dl = {};
  const doc = { hidden: false, activeElement: null, addEventListener(t, f) { (dl[t] = dl[t] || []).push(f); }, removeEventListener() {},
    getElementById(id) { if (!els[id]) { const res = { textContent: '' }; els[id] = { id, className: '', res, _l: {}, innerHTML: '', lastChild: { textContent: '' },
      querySelector: (q) => (q === '.res' ? res : { textContent: '' }), addEventListener(t, f) { this._l[t] = f; }, focus() { doc.activeElement = this; } }; } return els[id]; } };
  const loc = { search, href: 'https://x/check2.html' + search };
  const win = { document: doc, location: loc, isSecureContext: true, URLSearchParams, Promise, Math, Number, String, JSON, Date, setTimeout, clearTimeout, setInterval, clearInterval, performance,
    addEventListener() {}, removeEventListener() {}, navigator: {},
    fetch: (u) => /^ears/.test(u) ? Promise.resolve({ json: () => Promise.resolve({ ok: true }) }) : Promise.resolve({ ok: true, status: 200 }) };
  win.window = win; win.self = win;
  const ctx = vm.createContext(win);
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m) => vm.runInContext(m[1], ctx, { filename: 'check2.html' }));
  return { win, doc, els, loc, key: (k) => (dl.keydown || []).forEach((f) => f({ key: k, preventDefault() {} })) };
}
(async () => {
  const html = fs.readFileSync(path.join(PUB, 'check2.html'), 'utf8');
  check('the page has an OPEN HUD row, always on', /id="hud"[^>]*>.*OPEN HUD/.test(html));
  check('the header says V0.7.6 UNREVIEWED', /V0\.7\.6 UNREVIEWED/.test(html));
  let P = load('?room=maui&sig=5');
  check('the HUD address keeps the room: hud?room=maui', P.win.__check2.hudUrl() === 'hud?room=maui', P.win.__check2.hudUrl());
  check('no room: plain hud (he picks the field there)', load('').win.__check2.hudUrl() === 'hud');
  check('a junk room is dropped', load('?room=%22%3E%3Cx').win.__check2.hudUrl() === 'hud');
  check('the band reaches it: Up from line 1 lands on OPEN HUD', (P.doc.activeElement = P.els.ear, P.key('ArrowUp'), P.doc.activeElement === P.els.hud));
  check('... and Down from OPEN HUD wraps to line 1', (P.key('ArrowDown'), P.doc.activeElement === P.els.ear));
  check('not lit before every line has run', !/ready/.test(P.els.hud.className));
  P.els.hud._l.click();
  check('a tap opens the HUD', P.loc.href === 'hud?room=maui', P.loc.href);
  // every line done -> lit, and focus moves to it
  P = load('?room=sunol&sig=5');
  ['ear', 'slp', 'cmp', 'gps', 'out'].forEach((id) => { P.win.__check.rows[id].state = 'ok'; });
  P.els.sig.focus(); P.els.sig._l.click();
  for (let i = 0; i < 100 && P.win.__check.rows.sig.state === 'run'; i++) await sleep(100);
  check('the last line ends: OPEN HUD is lit and focused', P.els.hud.className === 'row go ready' && P.doc.activeElement === P.els.hud, [P.els.hud.className, P.doc.activeElement && P.doc.activeElement.id]);
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
