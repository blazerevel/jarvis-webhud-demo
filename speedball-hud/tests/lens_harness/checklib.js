// The overlap check for one picture of the lens. d is what __hud.paintAt() hands back; frame (optional, from a page made
// with { record: true }) is what was drawn, op by op (see recorder.js).
//
// With a frame, each bunker is its drawn ink: the path the HUD stroked for it (triangles, trapezoids, turned boxes,
// rounded boxes, circles), widened by half the line width; tubes are capsules (a stroked line with round ends); a point
// inside a closed outline counts as on it. Without a frame it falls back to the old, cruder test: a bunker as the circle
// that holds it (bExt), which errs on the side of reporting a touch.
//
// Margins (lens pixels): a player mark is a disc of 6.5 (seen now) or 8.5 (any other kind); his marker a disc of 15.
// A mark touches a bunker when its disc reaches the bunker's ink; touches a tube likewise; touches a base box (20 x 10
// at the middle of each end line) when its disc reaches the box; touches another mark when the discs meet. Two bunkers
// touch when their inks meet (tubes of one snake may meet each other at a bend; a bunker may hug a tube to within
// 0.5 px). Words: inside the 40 px margin, not on the map (the "50" beside the centre line is allowed), not on each other.
(function (root) {
const MARK_R = kind => kind === 'now' ? 6.5 : 8.5, ME_R = 15;
function segD(px, py, a, b) { const ex = b[0]-a[0], ey = b[1]-a[1], l2 = ex*ex+ey*ey || 1; const s = Math.max(0, Math.min(1, ((px-a[0])*ex+(py-a[1])*ey)/l2)); return Math.hypot(px-a[0]-s*ex, py-a[1]-s*ey); }
function inter(a, b) { return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; }
function segSeg(a, b, c, d) {
  const o = (p, q, r) => Math.sign((q[0]-p[0])*(r[1]-p[1]) - (q[1]-p[1])*(r[0]-p[0]));
  if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return 0;
  return Math.min(segD(a[0], a[1], c, d), segD(b[0], b[1], c, d), segD(c[0], c[1], a, b), segD(d[0], d[1], a, b));
}
function inPoly(px, py, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > py) !== (b[1] > py) && px < (b[0]-a[0]) * (py-a[1]) / (b[1]-a[1]) + a[0]) c = !c;
  }
  return c;
}
const isBlack = s => /^#0{6}$/i.test(String(s)) || /^rgba?\(0, ?0, ?0/.test(String(s));
function bboxOf(subs, pad = 0) {
  const b = [1e9, 1e9, -1e9, -1e9];
  for (const s of subs) for (const p of s.pts) { b[0] = Math.min(b[0], p[0]-pad); b[1] = Math.min(b[1], p[1]-pad); b[2] = Math.max(b[2], p[0]+pad); b[3] = Math.max(b[3], p[1]+pad); }
  return b;
}
// The field's outline: the biggest rectangle stroked in the kept field picture.
function fieldBox(frame) {
  let best = null, area = 0;
  for (const o of (frame && frame.layer) || []) if (o.op === 'strokeRect') { const b = bboxOf(o.subs); const a = (b[2]-b[0]) * (b[3]-b[1]); if (a > area) { area = a; best = b; } }
  return best;
}
// The ink of each bunker, from the kept field picture: every sharp (full alpha, no blur), non-black, undashed stroke
// smaller than half the field, given to the bunker whose middle is nearest the middle of what was drawn.
function bunkerShapes(d, frame) {
  const B = d.bunkers || [], fb = fieldBox(frame), out = B.map(() => []);
  if (!frame || !fb || !B.length) return null;
  const fw = fb[2] - fb[0], fh = fb[3] - fb[1];
  for (const o of frame.layer) {
    if (o.op !== 'stroke' || o.alpha !== 1 || o.blur || (o.filter && o.filter !== 'none') || o.dash || isBlack(o.style)) continue;
    const bb = bboxOf(o.subs); if (bb[2] - bb[0] > fw / 2 || bb[3] - bb[1] > fh / 2) continue;
    const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
    let bi = -1, bd = 1e9;
    for (let i = 0; i < B.length; i++) { const dd = Math.hypot(B[i].x - cx, B[i].y - cy); if (dd < bd) { bd = dd; bi = i; } }
    if (bi >= 0) out[bi].push(o);
  }
  return out.map((ops, i) => {
    const tips = [].concat(...ops.map(miterTips)), box = ops.length ? bboxOf([].concat(...ops.map(o => o.subs)), Math.max(...ops.map(o => o.lw)) / 2) : null;
    for (const t of tips) { box[0] = Math.min(box[0], t[0]); box[1] = Math.min(box[1], t[1]); box[2] = Math.max(box[2], t[0]); box[3] = Math.max(box[3], t[1]); }
    return { i, n: B[i].n, tube: B[i].tube, x: B[i].x, y: B[i].y, ops, tips, box };
  });
}
// A mitred corner of a closed outline reaches past half the line width: the tip of each such corner, as a point of ink.
function miterTips(o) {
  const out = [];
  if (o.join !== 'miter') return out;
  for (const s of o.subs) {
    const P = s.pts.filter((p, k, a) => !k || Math.hypot(p[0]-a[k-1][0], p[1]-a[k-1][1]) > 1e-6), n = P.length;
    if (!s.closed || n < 3) continue;
    for (let k = 0; k < n; k++) {
      const a = P[(k+n-1) % n], b = P[k], c = P[(k+1) % n];
      const u = [a[0]-b[0], a[1]-b[1]], v = [c[0]-b[0], c[1]-b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v);
      if (!lu || !lv) continue;
      const cos = Math.max(-1, Math.min(1, (u[0]*v[0] + u[1]*v[1]) / lu / lv)), th = Math.acos(cos), r = 1 / Math.sin(th / 2);
      if (!isFinite(r) || r > (o.miter || 10) || th > Math.PI - 1e-3) continue;
      const bis = [-(u[0]/lu + v[0]/lv), -(u[1]/lu + v[1]/lv)], bl = Math.hypot(...bis) || 1;
      out.push([b[0] + bis[0] / bl * o.lw / 2 * r, b[1] + bis[1] / bl * o.lw / 2 * r]);
    }
  }
  return out;
}
// Distance from a point to a bunker's ink (negative or 0: on it).
function inkD(sh, px, py) {
  let best = 1e9;
  for (const o of sh.ops) for (const s of o.subs) {
    const P = s.pts, n = P.length;
    if (s.closed && n > 2 && inPoly(px, py, P)) return -1;
    for (let k = 0; k + 1 < n; k++) best = Math.min(best, segD(px, py, P[k], P[k+1]) - o.lw / 2);
    if (s.closed && n > 2) best = Math.min(best, segD(px, py, P[n-1], P[0]) - o.lw / 2);
    if (n === 1) best = Math.min(best, Math.hypot(px - P[0][0], py - P[0][1]) - o.lw / 2);
  }
  for (const t of sh.tips || []) best = Math.min(best, Math.hypot(px - t[0], py - t[1]));
  return best;
}
const segsOf = sh => { const S = []; for (const o of sh.ops) for (const s of o.subs) { const P = s.pts; for (let k = 0; k + 1 < P.length; k++) S.push([P[k], P[k+1], o.lw]); if (s.closed && P.length > 2) S.push([P[P.length-1], P[0], o.lw]); } return S; };
// Gap between two bunkers' inks (negative or 0: they touch).
function inkGap(a, b) {
  let best = 1e9; const SA = segsOf(a), SB = segsOf(b);
  for (const p of SA) for (const q of SB) best = Math.min(best, segSeg(p[0], p[1], q[0], q[1]) - p[2] / 2 - q[2] / 2);
  for (const t of a.tips || []) for (const q of SB) best = Math.min(best, segD(t[0], t[1], q[0], q[1]) - q[2] / 2);
  for (const t of b.tips || []) for (const p of SA) best = Math.min(best, segD(t[0], t[1], p[0], p[1]) - p[2] / 2);
  for (const o of a.ops) for (const s of o.subs) if (s.closed && s.pts.length > 2) for (const q of SB) if (inPoly(q[0][0], q[0][1], s.pts)) return -1;
  for (const o of b.ops) for (const s of o.subs) if (s.closed && s.pts.length > 2) for (const p of SA) if (inPoly(p[0][0], p[0][1], s.pts)) return -1;
  return best;
}
function check(d, tag, frame, opts = {}) {
  const probs = [], B = d.bunkers || [], S = B.filter(b => !b.tube), T = B.filter(b => b.tube);
  const shapes = bunkerShapes(d, frame), fb = fieldBox(frame) || [132, 40, 468, 560];
  const M = (d.marks || []).map(m => ({ n: m.id + ':' + m.kind, x: m.x, y: m.y, r: MARK_R(m.kind) }));
  if (d.meAt) M.push({ n: 'ME', x: d.meAt[0], y: d.meAt[1], r: ME_R });
  if (shapes) {
    const SS = shapes.filter(s => s.ops.length && !s.tube), TT = shapes.filter(s => s.ops.length && s.tube);
    const near = (a, b, m) => a.box && b.box && a.box[0] - m < b.box[2] && b.box[0] - m < a.box[2] && a.box[1] - m < b.box[3] && b.box[1] - m < a.box[3];
    for (let i = 0; i < SS.length; i++) {
      for (let j = i+1; j < SS.length; j++) if (near(SS[i], SS[j], 1)) { const g = inkGap(SS[i], SS[j]); if (g < 0) probs.push(`bunker ${SS[i].n}~${SS[j].n} gap=${g.toFixed(1)}`); }
      for (const t of TT) if (near(SS[i], t, 1)) { const g = inkGap(SS[i], t); if (g < -0.5) probs.push(`bunker ${SS[i].n} on tube ${t.n} gap=${g.toFixed(1)}`); }
    }
    for (const m of M) for (const s of SS.concat(TT)) {
      if (!s.box || m.x + m.r < s.box[0] || m.x - m.r > s.box[2] || m.y + m.r < s.box[1] || m.y - m.r > s.box[3]) continue;
      const g = inkD(s, m.x, m.y);
      if (g < m.r) probs.push(`mark ${m.n} on ${s.tube ? 'tube ' : ''}${s.n} ink=${g.toFixed(1)} need ${m.r}`);
    }
    const unmatched = shapes.filter(s => !s.ops.length).length;
    if (unmatched) probs.push(`${unmatched} bunkers with no drawn ink found`);
  } else {
    for (let i = 0; i < S.length; i++) {
      for (let j = i+1; j < S.length; j++) if (Math.hypot(S[i].x-S[j].x, S[i].y-S[j].y) < S[i].e + S[j].e) probs.push(`bunker ${S[i].n}~${S[j].n}`);
      for (const t of T) if (segD(S[i].x, S[i].y, t.p1, t.p2) < S[i].e + t.w/2 - 0.5) probs.push(`bunker ${S[i].n} on tube`);
    }
    for (const m of M) {
      for (const b of S) if (Math.hypot(m.x-b.x, m.y-b.y) < m.r + b.e) probs.push(`mark ${m.n} on ${b.n} d=${Math.hypot(m.x-b.x, m.y-b.y).toFixed(1)} need ${(m.r+b.e).toFixed(1)}`);
      for (const t of T) if (segD(m.x, m.y, t.p1, t.p2) < m.r + t.w/2) probs.push(`mark ${m.n} on tube`);
    }
  }
  const cx = (fb[0] + fb[2]) / 2;
  for (let i = 0; i < M.length; i++) {
    for (const by of [fb[1], fb[3]]) { const dx = Math.max(0, Math.abs(M[i].x - cx) - 10), dy = Math.max(0, Math.abs(M[i].y - by) - 5); if (Math.hypot(dx, dy) < M[i].r) probs.push(`mark ${M[i].n} on the base box at y ${Math.round(by)}`); }
    for (let j = i+1; j < M.length; j++) if (Math.hypot(M[i].x-M[j].x, M[i].y-M[j].y) < M[i].r + M[j].r) probs.push(`mark ${M[i].n}~${M[j].n} d=${Math.hypot(M[i].x-M[j].x, M[i].y-M[j].y).toFixed(1)}`);
  }
  const W = (d.words || []).filter(w => w.t && w.t.trim());
  for (const w of W) {
    const b = w.box; if (b[0] < 40 || b[2] > 560 || b[1] < 40 || b[3] > 560) probs.push(`word "${w.t}" past the 40px margin ${b.map(Math.round)}`);
    if (w.t !== '50' && b[2] > fb[0] - 2 && b[0] < fb[2] + 2 && !(b[1] > fb[3])) probs.push(`word "${w.t}" on the map ${b.map(Math.round)}`);
  }
  for (let i = 0; i < W.length; i++) for (let j = i+1; j < W.length; j++) if (inter(W[i].box, W[j].box)) probs.push(`words "${W[i].t}"~"${W[j].t}"`);
  if (!opts.quiet) console.log(tag, probs.length ? probs : 'clean');
  return probs.length;
}
Object.assign(check, { check, bunkerShapes, miterTips, fieldBox, inkD, inkGap, bboxOf, segD, inPoly, MARK_R, ME_R, isBlack });
// in Node: require('./checklib'); in a browser page (loaded as a plain script): window.LensCheck
if (typeof module !== 'undefined' && module.exports) module.exports = check; else root.LensCheck = check;
})(typeof window !== 'undefined' ? window : this);
