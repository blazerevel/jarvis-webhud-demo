// Loads the real v0.7 modules read-only from /home/user/work/v07 (no copies edited).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.V07 || path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'public', 'callouts.js'));
const X = require(path.join(ROOT, 'public', 'asrfix.js'));
const FIELDS = require(path.join(ROOT, 'public', 'fields.js'));
let FLOW = null; try { FLOW = require(path.join(ROOT, 'public', 'flow.js')); } catch (e) {}
function loadField(layout) {
  const box = { window: {}, module: { exports: {} }, console };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'field.js'), 'utf8'), box);
  const F = box.module.exports && typeof box.module.exports.load === 'function' ? box.module.exports : box.window.FIELD;
  if (layout) F.load(layout);
  return F;
}
module.exports = { C, X, FIELDS, FLOW, loadField, ROOT };
