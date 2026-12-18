// The v0.6 lens rules, as one set of checks for one picture of the lens. Shared by tests/test_lens_v06.js (Node, the
// canvas harness) and tests/test_lens_rules.py (section v06, a real browser), so both check exactly the same rules.
// A picture S = snap({ d, f, img, lay, F, tag, prev }): d is what __hud.paintAt() handed back, f what was drawn op by op
// (recorder.js frame()), img and lay the pixels (RGBA, 600 x 600) of the lens and of the kept field picture, F the page's
// FIELD, prev an earlier picture of the same field (a picture with the link down notes no bunkers).
// rules(S, o, check) calls check(name, ok, detail) once per rule. o: { fieldName, offline, heard: { age, enemy },
// heardNone, meSpot, spots: { id: spot name }, clock }.
(function (root) {
'use strict';
function makeRules(lib) {
  // ---------- colour and text helpers ----------
  function rgb(s) {
    s = String(s).trim(); let m;
    if ((m = /^#([0-9a-f]{6})$/i.exec(s))) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255, 1]; }
    if ((m = /^#([0-9a-f]{3})$/i.exec(s))) return [...m[1]].map(c => parseInt(c + c, 16)).concat(1);
    if ((m = /^rgba?\(([^)]+)\)$/i.exec(s))) { const v = m[1].split(',').map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1]; }
    return null;
  }
  const nearWhite = c => c && c[0] > 200 && c[1] > 200 && c[2] > 200;
  const isBlue = c => !!c && !nearWhite(c) && c[2] > c[0] + 30 && c[2] >= c[1] - 5;
  const isGreen = c => !!c && c[1] > 170 && c[0] < 160 && c[2] < 190 && c[1] > c[2] + 40;
  const isRed = c => !!c && c[0] > 190 && c[1] < 140 && c[2] < 140;
  const isBlack = c => !!c && c[0] < 8 && c[1] < 8 && c[2] < 8;
  const bright = c => c[0] + c[1] + c[2];
  const texts = f => f.main.concat(f.layer).filter(o => o.op === 'text' && String(o.t).trim());
  const pathOps = ops => ops.filter(o => (o.op === 'stroke' || o.op === 'fill') && o.subs.length);
  const boxC = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];


  const px = (data, x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x > 599 || y > 599) return [0, 0, 0]; const i = (y * 600 + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  function snap(a) {
    let d = a.d;
    if (!d.bunkers && a.prev && a.prev.d.bunkers) d = Object.assign({}, d, { bunkers: a.prev.d.bunkers });   // the same field picture
    return { d, f: a.f, fb: lib.fieldBox(a.f), shapes: lib.bunkerShapes(d, a.f), img: a.img, lay: a.lay, tag: a.tag, F: a.F };
  }
  // ---------- the rules, for one picture ----------
  function rules(S, o, check) {
    o = o || {};
    const { d, f, fb, shapes, img, lay, tag, F } = S;      // (a picture with the link down notes no bunkers: shot() takes them from the picture before)
    const T = texts(f);
    // the map: full lens height, true aspect, centred
    check(`${tag}: the field outline is drawn`, !!fb, fb ? fb.map(Math.round).join(',') : 'no outline');
    if (!fb) return;
    const w = fb[2] - fb[0], h = fb[3] - fb[1], cy = (fb[1] + fb[3]) / 2;
    check(`${tag}: the map spans the lens height (40..560 within 3 px)`, Math.abs(fb[1] - 40) <= 3 && Math.abs(fb[3] - 560) <= 3, `y ${fb[1].toFixed(1)}..${fb[3].toFixed(1)}`);
    const want = F.WIDTH / F.LENGTH, got = w / h;
    check(`${tag}: the map is at true aspect (w/h = WIDTH/LENGTH within 2 %)`, Math.abs(got / want - 1) <= 0.02, `drawn ${got.toFixed(4)} field ${want.toFixed(4)}`);
    check(`${tag}: the map is centred`, Math.abs((fb[0] + fb[2]) / 2 - 300) <= 2 && Math.abs(cy - 300) <= 2, `centre ${((fb[0] + fb[2]) / 2).toFixed(1)},${cy.toFixed(1)}`);

    // overlaps (and the words the page notes: margin, off the map, not on each other)
    const probs = []; const log = console.log; console.log = (t, pr) => { if (Array.isArray(pr)) probs.push(...pr); };
    let n; try { n = lib(d, tag, f); } finally { console.log = log; }
    check(`${tag}: nothing overlaps (bunkers, tubes, marks, his marker, base boxes, words)`, n === 0, probs.join('; '));

    // every word drawn (also those drawn straight onto the field picture): inside the margin, off the map
    const out = T.filter(t => t.box[0] < 40 || t.box[2] > 560 || t.box[1] < 40 || t.box[3] > 560);
    check(`${tag}: every drawn word is inside the 40 px margin`, !out.length, out.map(t => `"${t.t}" ${t.box.map(Math.round)}`).join('; '));
    const onMap = T.filter(t => t.t !== '50' && t.box[2] > fb[0] - 2 && t.box[0] < fb[2] + 2 && t.box[1] < fb[3]);
    check(`${tag}: no word on the map (the 50 aside)`, !onMap.length, onMap.map(t => `"${t.t}" ${t.box.map(Math.round)}`).join('; '));
    const live = T.filter(t => /\bLIVE\b/i.test(t.t));
    check(`${tag}: no LIVE word anywhere`, !live.length, live.map(t => t.t).join(', '));
    const words = T.filter(t => t.box[0] >= fb[2]).map(t => t.t).join(' ');
    const nolink = /\bNO\s+LINK\b/.test(words) || /\bNO\s+LINK\b/.test(T.map(t => t.t).join(' '));
    if (o.offline) {
      check(`${tag}: NO LINK shows while the link is down`, nolink, words);
      const nl = T.filter(t => t.t === 'NO' || t.t === 'LINK' || /NO LINK/.test(t.t));
      check(`${tag}: NO LINK is red, in the right strip`, nl.length && nl.every(t => isRed(rgb(t.style)) && t.box[0] >= fb[2]), nl.map(t => t.t + ' ' + t.style).join(', '));
    } else check(`${tag}: no NO LINK while the link is up`, !nolink, words);

    // strips: score left, clock + YOU + spot words right, field name bottom right
    const W = d.words || [];
    const cnt = W.filter(x => x.role === 'count');
    check(`${tag}: the score is in the left strip`, cnt.length >= 2 && cnt.every(x => x.box[2] <= fb[0]), cnt.map(x => x.t + '@' + x.box.map(Math.round)).join('; '));
    if (!o.offline && o.clock !== false) { const tm = W.filter(x => x.role === 'time'); check(`${tag}: the clock is in the right strip`, tm.length === 1 && tm[0].box[0] >= fb[2], tm.map(x => x.t).join(',')); }
    const you = W.filter(x => x.role === 'you');
    const youWord = you.find(x => x.t === 'YOU'), spotW = you.filter(x => x.t !== 'YOU');
    check(`${tag}: YOU and his spot are in the right strip, spot below YOU`, !!youWord && spotW.length >= 1 && you.every(x => x.box[0] >= fb[2]) && spotW.every(x => x.box[1] >= youWord.box[3]), you.map(x => x.t).join(' / '));
    check(`${tag}: his spot is in callout words (SNAKE 2, not S2)`, spotW.length && spotW.every(x => !/\b[SD]\d+\b/.test(x.t)), spotW.map(x => x.t).join(' '));
    const fname = o.fieldName || '';
    const nm = T.filter(t => fname && t.t.trim().toUpperCase() === fname.toUpperCase());
    check(`${tag}: the field name ${fname} is at the bottom right`, nm.length === 1 && nm[0].box[0] >= fb[2] && nm[0].box[3] >= 520 && nm[0].box[2] - nm[0].box[0] > nm[0].box[3] - nm[0].box[1]
      && T.filter(t => t.box[0] >= fb[2] && t !== nm[0]).every(t => t.box[1] < nm[0].box[1]), nm.map(t => t.t + '@' + t.box.map(Math.round)).join(';'));

    // HEARD
    const heard = W.filter(x => x.role === 'heard');
    if (o.heard) {
      const hw = heard.find(x => x.t === 'HEARD'), age = heard.find(x => /^\d+s ago$/.test(x.t)), body = heard.filter(x => x !== hw && x !== age);
      check(`${tag}: HEARD, the callout and its age are in the right strip`, !!hw && !!age && body.length >= 1 && heard.every(x => x.box[0] >= fb[2]) && hw.box[3] <= body[0].box[1] && body[body.length - 1].box[3] <= age.box[1], heard.map(x => x.t).join(' / '));
      if (age) { const s = parseInt(age.t, 10); check(`${tag}: the callout's age is about ${o.heard.age}s`, Math.abs(s - o.heard.age) <= 1, age.t); }
      const bt = T.filter(t => body.some(b => b.t === t.t && Math.abs(b.box[1] - t.box[1]) < 1));
      check(`${tag}: the heard callout is ${o.heard.enemy ? 'red (enemy)' : 'green (team)'}`, bt.length >= 1 && bt.every(t => (o.heard.enemy ? isRed : isGreen)(rgb(t.style))), bt.map(t => t.t + ' ' + t.style).join(', '));
    } else if (o.heardNone) check(`${tag}: no HEARD before any callout`, !heard.length, heard.map(x => x.t).join(' / '));

    // the field picture: base boxes, the 50, the dashed centre line
    const rects = f.layer.filter(x => x.op === 'strokeRect' && x !== undefined).map(x => ({ c: rgb(x.style), b: lib.bboxOf(x.subs) }));
    const top = rects.filter(r => Math.abs(boxC(r.b)[1] - fb[1]) <= 3 && Math.abs(boxC(r.b)[0] - 300) <= 3), bot = rects.filter(r => Math.abs(boxC(r.b)[1] - fb[3]) <= 3 && Math.abs(boxC(r.b)[0] - 300) <= 3);
    check(`${tag}: red base box at the top, green at the bottom (his team at the bottom)`, top.some(r => isRed(r.c)) && bot.some(r => isGreen(r.c)) && !top.some(r => isGreen(r.c)) && !bot.some(r => isRed(r.c)));
    const fifty = T.filter(t => t.t === '50' && t.box[0] < fb[2] && Math.abs(boxC(t.box)[1] - cy) <= 8);   // (a "50" in a message in the right strip is not it)
    check(`${tag}: a faint 50 at the centre line`, fifty.length === 1 && Math.abs(boxC(fifty[0].box)[1] - cy) <= 8 && bright(rgb(fifty[0].style)) < 400 && !nearWhite(rgb(fifty[0].style)), fifty.map(t => t.style + '@' + t.box.map(Math.round)).join(';'));
    const dash = f.layer.filter(x => x.op === 'stroke' && x.subs.length >= 6 && x.subs.every(s => s.pts.every(q => Math.abs(q[1] - cy) < 1.5)));
    const span = dash.length ? (b => b[2] - b[0])(lib.bboxOf(dash[0].subs)) : 0;
    check(`${tag}: a dashed line across the centre`, dash.length >= 1 && span >= 0.9 * w, `span ${span.toFixed(0)} of ${w.toFixed(0)}`);

    // bunkers: blue ink, no white; taller = brighter, not thinner
    const sh = (shapes || []).filter(s => s.ops.length);
    const notBlue = []; for (const s of sh) for (const op of s.ops) if (!isBlue(rgb(op.style))) notBlue.push(`${s.n || 'tube'} ${op.style}`);
    check(`${tag}: every bunker is drawn blue (no white)`, sh.length === (d.bunkers || []).length && !notBlue.length, notBlue.slice(0, 6).join('; ') || `${sh.length} of ${(d.bunkers || []).length} found`);
    if (lay) {
      const bad = []; let lit = 0;
      for (const s of sh) if (!s.tube) {
        const b = s.box;
        for (let y = Math.floor(b[1]); y <= Math.ceil(b[3]); y++) for (let x = Math.floor(b[0]); x <= Math.ceil(b[2]); x++) {
          if (Math.abs(x - 300) <= 13 && (Math.abs(y - fb[1]) <= 8 || Math.abs(y - fb[3]) <= 8)) continue;   // the base boxes
          const c = px(lay, x, y); if (bright(c) < 90) continue; lit++;
          if (nearWhite(c) || !(c[2] >= c[0] && c[2] + 25 >= c[1])) { bad.push(`${s.n}@${x},${y}=${c}`); if (bad.length > 5) break; }
        }
      }
      check(`${tag}: bunker pixels are blue (none white or near-white)`, lit > 0 && !bad.length, bad.slice(0, 5).join('; ') || `${lit} lit pixels`);
    }
    const B = F.BUNKERS, hs = sh.filter(s => B[s.i] && B[s.i].ts && typeof B[s.i].ts.h === 'number');
    const inv = [];
    for (const a of hs) for (const b of hs) if (B[a.i].ts.h > B[b.i].ts.h + 0.01) {
      const ca = rgb(a.ops[0].style), cb = rgb(b.ops[0].style);
      if (bright(ca) < bright(cb)) inv.push(`${a.n || 'tube'}(${B[a.i].ts.h}) dimmer than ${b.n || 'tube'}(${B[b.i].ts.h})`);
      if (!a.tube && !b.tube && B[a.i].ts.kind === B[b.i].ts.kind && B[b.i].ts.h >= 3 && a.ops[0].lw < b.ops[0].lw - 0.01) inv.push(`${a.n}(${B[a.i].ts.h}) thinner than ${b.n}(${B[b.i].ts.h})`);
      if (inv.length > 4) break;
    }
    check(`${tag}: taller bunkers are brighter blue and not thinner`, !inv.length, inv.join('; '));

    // mirror symmetry across the centre line (compare drawn footprints)
    // (the outline's own box, not its ink: doritos and temples are drawn tip up on both halves, so a mitred tip makes the
    // ink a little taller at the top than at the bottom; the shapes themselves are placed and sized as mirror images)
    const pb = s => lib.bboxOf([].concat(...s.ops.map(op => op.subs)));
    const miss = sh.filter(s => { const a = pb(s); return !sh.some(t => { const b = pb(t); return Math.abs(b[0] - a[0]) <= 1.5 && Math.abs(b[2] - a[2]) <= 1.5 && Math.abs(b[1] - (2 * cy - a[3])) <= 1.5 && Math.abs(b[3] - (2 * cy - a[1])) <= 1.5; }); });
    check(`${tag}: the drawn bunkers mirror across the centre line`, !miss.length, miss.slice(0, 6).map(s => `${s.n || 'tube'} ${s.box.map(Math.round)}`).join('; '));

    // his marker: green arrow with a white edge, in a thin white ring
    if (d.meAt) {
      const [mx, my] = d.meAt;
      let ring = 0, inner = 0, edge = 0; for (let a = 0; a < 72; a++) { const t = a * Math.PI / 36; if ([13.5, 14, 14.5].some(r => nearWhite(px(img, mx + r * Math.cos(t), my + r * Math.sin(t))))) ring++; }
      for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) { if (x * x + y * y > 121) continue; const c = px(img, mx + x, my + y); if (isGreen(c)) inner++; else if (nearWhite(c)) edge++; }
      check(`${tag}: his marker: thin white ring, green arrow, white edge`, ring >= 50 && inner >= 20 && edge >= 8, `ring ${ring}/72, green ${inner}, white ${edge}`);
      const ops = pathOps(f.main).filter(op => { const b = lib.bboxOf(op.subs), c = boxC(b); return Math.hypot(c[0] - mx, c[1] - my) < 4 && b[2] - b[0] < 34; });
      check(`${tag}: his marker is drawn as a white ring and a green fill`, ops.some(op => op.op === 'stroke' && nearWhite(rgb(op.style)) && (b => b[2] - b[0])(lib.bboxOf(op.subs)) > 24) && ops.some(op => op.op === 'fill' && isGreen(rgb(op.style))));
      const sp = mySpot(S, d.at || o.meSpot);
      if (sp && sp.bi >= 0 && shapes && shapes[sp.bi] && shapes[sp.bi].ops.length) {
        const bs = shapes[sp.bi], gap = my - lib.ME_R - bs.box[3];
        check(`${tag}: his marker sits just behind (below) his bunker ${sp.name}`, my > d.bunkers[sp.bi].y && Math.abs(mx - d.bunkers[sp.bi].x) <= 1.5 && gap >= -0.5 && gap <= 12, `marker ${mx.toFixed(1)},${my.toFixed(1)} bunker ${d.bunkers[sp.bi].x.toFixed(1)}..bottom ${bs.box[3].toFixed(1)} gap ${gap.toFixed(1)}`);
      } else if (o.meSpot) check(`${tag}: his bunker ${o.meSpot} is found on the map`, false, d.at);
    } else check(`${tag}: his marker is drawn`, false);

    // player marks: teammates green, enemies red, small round dots / rings, near a bunker and not in front of it
    const M = (d.marks || []).filter(m => m.kind !== 'x');
    const wrong = [], far = [], front = [];
    for (const m of M) {
      const enemy = m.team === 'them', mine = enemy ? isRed : isGreen, other = enemy ? isGreen : isRed;
      const near = pathOps(f.main).filter(op => { const b = lib.bboxOf(op.subs), c = boxC(b); return Math.hypot(c[0] - m.x, c[1] - m.y) < 2.5 && Math.max(b[2] - b[0], b[3] - b[1]) <= 22; });
      const col = near.filter(op => !isBlack(rgb(op.style)));
      if (!col.some(op => mine(rgb(op.style))) || col.some(op => other(rgb(op.style)))) wrong.push(`${m.id}:${m.kind} ${col.map(op => op.style).join('/')}`);
      else if (col.some(op => mine(rgb(op.style)) && op.subs.filter(s => s.pts.length > 1).every(s => s.closed && s.pts.length <= 5))) wrong.push(`${m.id}:${m.kind} drawn as a diamond / box`);
      let g = 1e9, gi = -1; for (const s of sh) { const k = lib.inkD(s, m.x, m.y); if (k < g) { g = k; gi = s.i; } }
      if (g - lib.MARK_R(m.kind) > 16) far.push(`${m.id} ${(g - lib.MARK_R(m.kind)).toFixed(1)}px from any bunker`);
      const at = o.spots && o.spots[m.id];
      if (at) { const s = spotNamed(F, at); if (s && s.bi >= 0) { const by = d.bunkers[s.bi].y; if (enemy ? m.y > by + 1 : m.y < by - 1) front.push(`${m.id} at ${at}: ${m.y.toFixed(1)} vs bunker ${by.toFixed(1)}`); } }
    }
    if (M.length) {
      check(`${tag}: teammates green, enemies red, round (${M.length} marks)`, !wrong.length, wrong.join('; '));
      check(`${tag}: every mark sits by a bunker (within 16 px of its ink)`, !far.length, far.join('; '));
      if (o.spots) check(`${tag}: every mark is behind or beside its bunker, never in front`, !front.length, front.join('; '));
    }
    check(`${tag}: no sight cone`, d.cone == null);
  }
  function spotNamed(F, name) { const n = String(name || '').trim().toUpperCase(); return (F.SPOTS || []).find(s => s.name.toUpperCase() === n) || null; }
  function mySpot(S, at) { return at ? spotNamed(S.F, at) : null; }

  // the drawn bunkers of his side right are those of his side left, mirrored left to right
  function sideMirror(tag, A, B, check) {
    const a = (A.shapes || []).filter(s => s.ops.length), b = (B.shapes || []).filter(s => s.ops.length);
    const miss = a.filter(s => !b.some(t => Math.abs(t.box[0] - (600 - s.box[2])) <= 1.5 && Math.abs(t.box[2] - (600 - s.box[0])) <= 1.5 && Math.abs(t.box[1] - s.box[1]) <= 1.5 && Math.abs(t.box[3] - s.box[3]) <= 1.5));
    check(`${tag}: his side right is his side left mirrored left to right (team still at the bottom)`, a.length === b.length && !miss.length, miss.slice(0, 6).map(s => s.n || 'tube').join(', ') || `${a.length} vs ${b.length}`);
  }


  return { snap, rules, sideMirror, spotNamed, rgb, nearWhite, isBlue, isGreen, isRed, isBlack, bright, texts, pathOps, boxC, px };
}
// in Node: require('./v06rules')(require('./checklib')); in a browser page (a plain script): window.LensV06(window.LensCheck)
if (typeof module !== 'undefined' && module.exports) module.exports = makeRules; else root.LensV06 = makeRules;
})(typeof window !== 'undefined' ? window : this);
