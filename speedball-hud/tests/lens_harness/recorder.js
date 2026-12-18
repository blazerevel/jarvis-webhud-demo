// Notes every draw call the HUD makes on a canvas, so a check can ask what was drawn (shapes, colours, words) instead
// of guessing from pixels. Paths are kept as lists of points in lens pixels (the canvas transform applied; arcs and
// curves cut into short straight pieces). Used by fakedom.js with { record: true }, and in a browser by
// tests/test_lens_rules.py (section v06), which loads it as a plain script and wraps every canvas with rec.wrap.
//
// One op per call that puts ink down:
//   { op: 'stroke' | 'fill', style, lw, alpha, cap, blur, filter, dash, subs: [{ pts: [[x, y] ...], closed }] }
//   { op: 'strokeRect' | 'fillRect', style, lw, alpha, subs }        (a rect as one closed sub-path)
//   { op: 'text', t, style, font, alpha, x, y, box: [x0, y0, x1, y1] } (box: where the letters' ink is)
// A canvas's list starts again when it is cleared whole (fillRect of the whole canvas) or covered whole by drawImage;
// a drawImage of another canvas over the whole lens is remembered, so frame() can hand back that picture's ops too.
(function (root) {
function makeRecorder() {
  const logs = new Map(), src = new Map();
  const ARC_STEP = Math.PI / 24;
  function watch(canvas) {
    const get = canvas.getContext;
    canvas.getContext = function (...a) {
      const g = get.apply(canvas, a);
      if (!g || g.__rec) return g;
      wrap(canvas, g); return g;
    };
  }
  function log(canvas) { let l = logs.get(canvas); if (!l) logs.set(canvas, l = []); return l; }
  function wrap(canvas, g) {
    g.__rec = true;
    let subs = [], cur = null;
    const T = () => { const m = g.getTransform(); return m; };
    const tp = (x, y, m = T()) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    const scaleOf = m => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    const last = () => cur && cur.pts.length ? cur.pts[cur.pts.length - 1] : null;
    let lastUser = null;                                  // the current point in user space (for arcTo)
    const orig = {};
    const hook = (name, f) => { orig[name] = g[name]; g[name] = function (...a) { try { f(...a); } catch (_) {} return orig[name].apply(g, a); }; };
    hook('beginPath', () => { subs = []; cur = null; lastUser = null; });
    hook('moveTo', (x, y) => { cur = { pts: [tp(x, y)], closed: false }; subs.push(cur); lastUser = [x, y]; });
    hook('lineTo', (x, y) => { if (!cur) { cur = { pts: [], closed: false }; subs.push(cur); } cur.pts.push(tp(x, y)); lastUser = [x, y]; });
    hook('closePath', () => { if (cur && cur.pts.length) { cur.closed = true; const p0 = cur.pts[0]; cur = { pts: [p0.slice()], closed: false }; subs.push(cur); } });
    hook('rect', (x, y, w, h) => { const m = T(); subs.push({ pts: [tp(x, y, m), tp(x + w, y, m), tp(x + w, y + h, m), tp(x, y + h, m)], closed: true }); cur = { pts: [tp(x, y, m)], closed: false }; subs.push(cur); lastUser = [x, y]; });
    function arcPts(x, y, r, a0, a1, ccw) {
      const m = T(); let sweep = a1 - a0;
      if (!ccw && sweep < 0) sweep = sweep % (2 * Math.PI) + 2 * Math.PI; if (ccw && sweep > 0) sweep = sweep % (2 * Math.PI) - 2 * Math.PI;
      if (Math.abs(a1 - a0) >= 2 * Math.PI) sweep = ccw ? -2 * Math.PI : 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(sweep) / ARC_STEP)), out = [];
      for (let i = 0; i <= n; i++) { const a = a0 + sweep * i / n; out.push(tp(x + r * Math.cos(a), y + r * Math.sin(a), m)); }
      lastUser = [x + r * Math.cos(a0 + sweep), y + r * Math.sin(a0 + sweep)];
      return out;
    }
    hook('arc', (x, y, r, a0, a1, ccw) => { const p = arcPts(x, y, r, a0, a1, !!ccw); if (!cur) { cur = { pts: [], closed: false }; subs.push(cur); } cur.pts.push(...p); });
    hook('ellipse', (x, y, rx, ry, rot, a0, a1, ccw) => {
      const m = T(), out = []; const n = 48; let sweep = a1 - a0; if (Math.abs(sweep) > 2 * Math.PI) sweep = 2 * Math.PI * Math.sign(sweep);
      for (let i = 0; i <= n; i++) { const a = a0 + sweep * i / n, ex = rx * Math.cos(a), ey = ry * Math.sin(a); out.push(tp(x + ex * Math.cos(rot) - ey * Math.sin(rot), y + ex * Math.sin(rot) + ey * Math.cos(rot), m)); }
      if (!cur) { cur = { pts: [], closed: false }; subs.push(cur); } cur.pts.push(...out);
    });
    // arcTo: the line to where the circle of radius r touches the first line, the arc, and the current point at the
    // second touch point (as a canvas does)
    hook('arcTo', (x1, y1, x2, y2, r) => {
      const p0 = lastUser || [x1, y1];
      if (!cur) { cur = { pts: [tp(...p0)], closed: false }; subs.push(cur); }
      const v1 = [p0[0] - x1, p0[1] - y1], v2 = [x2 - x1, y2 - y1], l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
      const cross = v1[0] * v2[1] - v1[1] * v2[0];
      if (!l1 || !l2 || !r || Math.abs(cross) < 1e-9) { cur.pts.push(tp(x1, y1)); lastUser = [x1, y1]; return; }
      const u1 = [v1[0] / l1, v1[1] / l1], u2 = [v2[0] / l2, v2[1] / l2];
      const ang = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]))), d = r / Math.tan(ang / 2);
      const t1 = [x1 + u1[0] * d, y1 + u1[1] * d], t2 = [x1 + u2[0] * d, y1 + u2[1] * d];
      const bis = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(...bis), cd = r / Math.sin(ang / 2);
      const c = [x1 + bis[0] / bl * cd, y1 + bis[1] / bl * cd];
      const a0 = Math.atan2(t1[1] - c[1], t1[0] - c[0]), a1 = Math.atan2(t2[1] - c[1], t2[0] - c[0]);
      cur.pts.push(...arcPts(c[0], c[1], r, a0, a1, cross > 0));
      lastUser = t2;
    });
    const curve = (pts) => { if (!cur) { cur = { pts: [], closed: false }; subs.push(cur); } const m = T(); for (const p of pts) cur.pts.push(tp(p[0], p[1], m)); };
    hook('quadraticCurveTo', (cx, cy, x, y) => { const p0 = lastUser || [cx, cy], out = []; for (let i = 1; i <= 12; i++) { const t = i / 12, s = 1 - t; out.push([s * s * p0[0] + 2 * s * t * cx + t * t * x, s * s * p0[1] + 2 * s * t * cy + t * t * y]); } curve(out); lastUser = [x, y]; });
    hook('bezierCurveTo', (c1x, c1y, c2x, c2y, x, y) => { const p0 = lastUser || [c1x, c1y], out = []; for (let i = 1; i <= 16; i++) { const t = i / 16, s = 1 - t; out.push([s * s * s * p0[0] + 3 * s * s * t * c1x + 3 * s * t * t * c2x + t * t * t * x, s * s * s * p0[1] + 3 * s * s * t * c1y + 3 * s * t * t * c2y + t * t * t * y]); } curve(out); lastUser = [x, y]; });
    const copy = () => subs.filter(s => s.pts.length).map(s => ({ pts: s.pts.map(p => p.slice()), closed: s.closed }));
    const common = () => ({ alpha: g.globalAlpha, blur: g.shadowBlur, filter: g.filter });
    hook('stroke', () => { const m = T(); log(canvas).push(Object.assign({ op: 'stroke', style: g.strokeStyle, lw: g.lineWidth * scaleOf(m), cap: g.lineCap, join: g.lineJoin, miter: g.miterLimit, dash: g.getLineDash().length > 0, subs: copy() }, common())); });
    hook('fill', () => { log(canvas).push(Object.assign({ op: 'fill', style: g.fillStyle, subs: copy() }, common())); });
    hook('strokeRect', (x, y, w, h) => { const m = T(); log(canvas).push(Object.assign({ op: 'strokeRect', style: g.strokeStyle, lw: g.lineWidth * scaleOf(m), subs: [{ pts: [tp(x, y, m), tp(x + w, y, m), tp(x + w, y + h, m), tp(x, y + h, m)], closed: true }] }, common())); });
    hook('fillRect', (x, y, w, h) => {
      const m = T(), a = tp(x, y, m), b = tp(x + w, y + h, m);
      if (Math.min(a[0], b[0]) <= 0 && Math.min(a[1], b[1]) <= 0 && Math.max(a[0], b[0]) >= canvas.width && Math.max(a[1], b[1]) >= canvas.height && g.globalAlpha === 1) { logs.set(canvas, []); src.delete(canvas); }
      log(canvas).push(Object.assign({ op: 'fillRect', style: g.fillStyle, subs: [{ pts: [a, tp(x + w, y, m), b, tp(x, y + h, m)], closed: true }] }, common()));
    });
    hook('fillText', (t, x, y) => {
      const m = T(), mt = orig.measureText ? orig.measureText.call(g, t) : g.measureText(t), p = tp(x, y, m);
      log(canvas).push(Object.assign({ op: 'text', t: String(t), style: g.fillStyle, font: g.font, x: p[0], y: p[1],
        box: [p[0] - mt.actualBoundingBoxLeft, p[1] - mt.actualBoundingBoxAscent, p[0] + mt.actualBoundingBoxRight, p[1] + mt.actualBoundingBoxDescent] }, common()));
    });
    hook('drawImage', (img, ...a) => {
      const m = T(), full = a.length === 2 && a[0] === 0 && a[1] === 0 && m.a === 1 && m.d === 1 && m.e === 0 && m.f === 0 && img && img.width >= canvas.width && img.height >= canvas.height;
      if (full) { logs.set(canvas, []); src.set(canvas, img); }
      log(canvas).push({ op: 'image', full, alpha: g.globalAlpha });
    });
  }
  // what is on a canvas now: its own ops, and those of the picture last laid over the whole of it
  function frame(canvas) {
    const s = src.get(canvas);
    return { main: (logs.get(canvas) || []).slice(), layer: s ? (logs.get(s) || []).slice() : [], layerCanvas: s || null };
  }
  return { watch, wrap, frame, logs };
}
// in Node: require('./recorder')(); in a browser page (loaded as a plain script): window.LensRecorder()
if (typeof module !== 'undefined' && module.exports) module.exports = makeRecorder; else root.LensRecorder = makeRecorder;
})(typeof window !== 'undefined' ? window : this);
