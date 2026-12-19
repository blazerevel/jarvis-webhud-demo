// Shared harness for tests/test_client_v074.js: hud.html in fakedom.js with a pixel-less canvas (stubcanvas.js), so the
// draw-call recorder works without @napi-rs/canvas. (From the v0.7.3 independent review's harness.)
'use strict';
const path = require('path'), Module = require('module');
const ROOT = path.join(__dirname, '..', '..'), PUB = path.join(ROOT, 'public');
const stub = require('./stubcanvas.js');
const realLoad = Module._load;
Module._load = function (req) { if (req === '@napi-rs/canvas') return stub; return realLoad.apply(this, arguments); };
const make = require('./fakedom.js');
if (typeof global.window === 'undefined') global.window = {};
require(path.join(PUB, 'field.js'));
const F = global.window.FIELD, FIELDS = require(path.join(PUB, 'fields.js'));

async function livePage(fid, extraQ, opts) {
  const p = make(PUB, '?room=' + fid + (extraQ || ''), Object.assign({ record: true }, opts || {}));
  await p.advance(300);
  const btn = p.els.fields && p.els.fields.children.find((b) => b.dataset && b.dataset.field === fid);
  if (!btn) throw new Error('no field button ' + fid);
  btn._l.click({ preventDefault() {} });
  await p.advance(100);
  p.es = () => p.ess[p.ess.length - 1];
  p.send = (state, extra) => p.es().emit('message', Object.assign({ serverNow: p.clock.t, spotterAt: 0, leadId: null, leadMic: null, state }, extra || {}));
  p.beat = () => p.es().emit('clock', { serverNow: p.clock.t, spotterAt: 0, leadId: null, leadMic: null });
  p.H = p.win.__hud; p.FL = p.win.__flow;
  F.load(FIELDS[fid].layout);
  p.F = F;
  p.spot = (n) => F.SPOTS.find((s) => s.name === n);
  return p;
}
module.exports = { make, livePage, F, FIELDS, PUB, ROOT };
