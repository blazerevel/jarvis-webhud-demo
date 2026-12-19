// A pixel-less 2D canvas good enough for tests/lens_harness/recorder.js: real transform stack, save/restore, line dash,
// and measureText with approximate Roboto-bold metrics (advance ~0.6 em for capitals, 0.56 digits; caps ascent 0.71 em).
// Metrics are an approximation: overlap findings within ~2 px of a boundary are not trustworthy.
'use strict';
function adv(ch) {
  if (/[A-Z]/.test(ch)) return /[MW]/.test(ch) ? 0.86 : /[I]/.test(ch) ? 0.29 : 0.64;
  if (/[0-9]/.test(ch)) return 0.56;
  if (ch === ' ') return 0.25; if (/[.,:'!]/.test(ch)) return 0.27; if (/[a-z]/.test(ch)) return 0.55;
  if (ch === '–' || ch === '…') return 0.7; if (ch === '?') return 0.48; if (ch === '~') return 0.62; if (ch === '·') return 0.27;
  return 0.55;
}
function fontPx(font) { const m = /(\d+(?:\.\d+)?)px/.exec(String(font)); return m ? Number(m[1]) : 10; }
function makeCtx(canvas) {
  let M = [1, 0, 0, 1, 0, 0]; const stack = []; let dash = [];
  const st = { font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', letterSpacing: '0px', globalAlpha: 1, fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, shadowBlur: 0, shadowColor: 'transparent', filter: 'none', globalCompositeOperation: 'source-over', imageSmoothingEnabled: true };
  const g = Object.assign({}, st);
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  Object.assign(g, {
    canvas,
    save() { const s = {}; for (const k in st) s[k] = g[k]; stack.push({ s, M: M.slice(), dash: dash.slice() }); },
    restore() { const x = stack.pop(); if (!x) return; Object.assign(g, x.s); M = x.M; dash = x.dash; },
    setTransform(a, b, c, d, e, f) { if (typeof a === 'object' && a) M = [a.a, a.b, a.c, a.d, a.e, a.f]; else M = [a, b, c, d, e, f]; },
    resetTransform() { M = [1, 0, 0, 1, 0, 0]; },
    getTransform() { return { a: M[0], b: M[1], c: M[2], d: M[3], e: M[4], f: M[5] }; },
    transform(a, b, c, d, e, f) { M = mul(M, [a, b, c, d, e, f]); },
    translate(x, y) { M = mul(M, [1, 0, 0, 1, x, y]); },
    scale(x, y) { M = mul(M, [x, 0, 0, y, 0, 0]); },
    rotate(r) { const c = Math.cos(r), s = Math.sin(r); M = mul(M, [c, s, -s, c, 0, 0]); },
    setLineDash(d) { dash = Array.isArray(d) ? d.slice() : []; }, getLineDash() { return dash.slice(); },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, rect() {}, arc() {}, ellipse() {}, arcTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
    stroke() {}, fill() {}, clip() {}, strokeRect() {}, fillRect() {}, clearRect() {}, fillText() {}, strokeText() {}, drawImage() {}, reset() { M = [1, 0, 0, 1, 0, 0]; stack.length = 0; dash = []; Object.assign(g, st); },
    createLinearGradient() { return { addColorStop() {} }; }, createRadialGradient() { return { addColorStop() {} }; }, createPattern() { return null; },
    getImageData(x, y, w, h) { return { data: new Uint8ClampedArray(4 * w * h), width: w, height: h }; }, putImageData() {},
    isPointInPath() { return false; },
    measureText(t) {
      t = String(t); const px = fontPx(g.font), ls = parseFloat(g.letterSpacing) || 0;
      let w = 0; const SC = Number(process.env.STUB_W_SCALE || 1); for (const ch of t) w += adv(ch) * px * SC + ls;
      const hasDesc = /[QJ,;gjpqy]/.test(t), caps = /[A-Z0-9?!%#&]/.test(t);
      let asc = (caps ? 0.71 : 0.52) * px, desc = (hasDesc ? 0.2 : 0.01) * px;
      if (!/[A-Za-z0-9?!%#&~·–…]/.test(t)) { asc = 0.3 * px; desc = 0; }
      const bl = g.textBaseline; let shift = 0;   // baseline offset: the y given vs the alphabetic baseline
      if (bl === 'middle') shift = 0.345 * px; else if (bl === 'top' || bl === 'hanging') shift = 0.93 * px; else if (bl === 'bottom' || bl === 'ideographic') shift = -0.24 * px;
      const al = g.textAlign; let left = 0;
      if (al === 'center') left = w / 2; else if (al === 'right' || al === 'end') left = w;
      return { width: w, actualBoundingBoxLeft: left, actualBoundingBoxRight: w - left, actualBoundingBoxAscent: asc - shift, actualBoundingBoxDescent: desc + shift, fontBoundingBoxAscent: 0.93 * px, fontBoundingBoxDescent: 0.24 * px };
    },
  });
  return g;
}
function createCanvas(w, h) {
  const c = { width: w, height: h, style: {}, addEventListener() {}, toBuffer() { return Buffer.alloc(0); } };
  let ctx = null;
  c.getContext = function () { return ctx || (ctx = makeCtx(c)); };
  return c;
}
module.exports = { createCanvas, GlobalFonts: { registerFromPath() {} } };
