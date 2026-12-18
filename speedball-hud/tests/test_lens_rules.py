"""Speedball HUD: checks of the lens rules, of the "never show old as live" rules, of the hands-free flow and of the voice
   path.

   *** v0.6 (18 Dec 2026): NOT RUN. Playwright is not installed on the machine that built v0.6, so nothing in this file
   *** that needs a browser has been run against v0.6. Updated for the v0.6 lens so it tests the right things once it
   *** can run: the new section "v06" checks the v0.6 lens in Chromium with the same rule set as tests/test_lens_v06.js
   *** (tests/lens_harness/v06rules.js, recorder.js, checklib.js, loaded into the page); the code checks ("static")
   *** were rewritten for v0.6 and run without a browser (python3 tests/test_lens_rules.py static works here); the
   *** sections in V05_LENS below check the v0.5 lens design (white bunkers on #6E9DAA, cyan teammates, red diamonds,
   *** the sight cone, the white chevron / amber ring marker, LIVE / NO SPOTTER / NO SIGNAL, the bottom row, the
   *** v0.5 field box) and are left out of a default run; name one to run it anyway (it will fail where v0.6 differs).

   python3 tests/test_lens_rules.py [section ...]
   sections: static v06 start hands demo ring picker phone bar caps facing skew fuzz errorscreen compass voice mic
             modules anim perf flip lead hidden review
             (v0.5 lens design, not run by default: fonts marks called signal restart spotter spotterpage fields late
              look shot you row layout crowd v05)

   Starts its own team server on a test port (HUD_TEST_PORT, default 3124). Needs Node 18+, Python 3 and Playwright.
   HUD_PAGE=/some.html and HUD_FILE=path check another copy of the page (used by planted_bugs.py).
   The three v0.4 modules are replaced by the stand-ins in tests/doubles, so every check means the same whatever
   the real callouts.js, voice.js and fields.js say; the "modules" and "v06" sections also run the repo's own modules."""
import asyncio, json, os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try: from playwright.async_api import async_playwright
except ImportError: async_playwright = None          # no Playwright: only the code checks ("static") can run
from hudlib import *

PAGE = os.environ.get('HUD_PAGE', '/hud')
HUD = os.environ.get('HUD_FILE') or os.path.join(ROOT, 'public', 'hud.html')
SRV = Server()
ALL = ['static', 'start', 'hands', 'demo', 'ring', 'picker', 'fonts', 'phone', 'bar', 'caps', 'marks', 'called', 'facing', 'skew', 'fuzz',
       'errorscreen', 'spotter', 'signal', 'restart', 'spotterpage', 'compass', 'voice', 'mic', 'fields', 'modules', 'anim', 'perf',
       'flip', 'lead', 'late', 'hidden', 'review', 'look', 'shot', 'you', 'row', 'layout', 'crowd', 'v05']
ALL.insert(1, 'v06')
# Sections that check the v0.5 lens design. v0.6 replaced it (SPEC.md of the Dec 17 export; docs/REVIEW-BRIEF-v0.6.md):
# they are left out of a default run, and say so; the v06 section checks the v0.6 lens instead.
V05_LENS = {
    'fonts': 'every word 20 px or larger: v0.6 draws HEARD, its age and the 50 at 13 px and strip words down to 14 px',
    'marks': 'v0.5 enemy marks 20-32 px red diamonds and SNAKE / DORITO side counts; v0.6: small red dots and rings, no side words',
    'called': 'v0.5 called marks (broken diamonds) and the bottom row; v0.6: HEARD in the right strip',
    'signal': 'v0.5 NO SIGNAL screen with no map; v0.6 keeps the map and his marker and shows a red NO LINK in the right strip',
    'restart': 'v0.5 NO SPOTTER status; v0.6 never shows NO SPOTTER (he plays with randoms)',
    'spotter': 'v0.5 NO SPOTTER / LIVE status; v0.6 shows neither',
    'spotterpage': 'v0.5 LIVE / NO SPOTTER status around the spotter page',
    'fields': 'v0.5 stand-in field box and MAP NOT MEASURED on the lens (dropped in v0.6)',
    'late': 'v0.5 NO SIGNAL · LINK TOO SLOW; v0.6 shows NO LINK with TOO SLOW under it',
    'look': 'v0.5 item 1: the map all #6E9DAA, red diamonds, cyan team',
    'shot': 'v0.5 item 2: the danger line on the bottom row, cover path and label (SHOW_COVER is off in v0.6)',
    'you': 'v0.5 item 3: white arrow 34 x 29 / amber dashed ring; v0.6: green arrow, white edge, thin white ring',
    'row': 'v0.5 item 4: the bottom row and its status corner; v0.6 has no bottom row',
    'layout': 'v0.5 item 5: the 345 x 432 field box, ENEMY / SNAKE / DORITO words; v0.6: true-size map 40..560 with side strips',
    'crowd': 'v0.5 crowd layout of diamonds, age tags and side words',
    'v05': 'v0.5 ghosts as dotted diamonds, stack step 0.8, sight cone, quiet-map dimming (QUIET_MS is out of reach in v0.6)',
}
ALL = [a for a in ALL if a not in V05_LENS] + list(V05_LENS)
named = [a for a in sys.argv[1:] if not a.startswith('-')]
want = named or [a for a in ALL if a not in V05_LENS]
results = []
if not named: results.extend('SKIP  %s: checks the v0.5 lens design (%s); run it by name to see where v0.6 differs' % (k, v) for k, v in V05_LENS.items())
results.extend('NOTE  %s: v0.5 lens design, expected to fail where v0.6 differs: %s' % (k, V05_LENS[k]) for k in named if k in V05_LENS)
def check(name, ok, detail=''):
    results.append(('PASS' if ok else 'FAIL') + '  ' + name + ('  ' + str(detail)[:230] if detail != '' else ''))
def url(room=None, ring=False, extra=None):
    q = [x for x in (('room=' + room) if room else None, 'view=ring' if ring else None, extra) if x]
    return PAGE + ('?' + '&'.join(q) if q else '')

def js_calls(src, name):
    """The argument lists of every call of a JavaScript function in the page (not its definition)."""
    out = []
    for m in re.finditer(r'(?<![\w.])' + name + r'\(', src):
        if src[max(0, m.start() - 9):m.start()] == 'function ': continue
        i, depth, args, q = m.end(), 1, [''], None
        while i < len(src) and depth:
            c = src[i]
            if q:
                args[-1] += c
                if c == '\\': args[-1] += src[i + 1]; i += 1
                elif c == q: q = None
            elif c in '\'"': q = c; args[-1] += c
            elif c in '([{': depth += 1; args[-1] += c
            elif c in ')]}':
                depth -= 1
                if depth: args[-1] += c
            elif c == ',' and depth == 1: args.append('')
            else: args[-1] += c
            i += 1
        out.append(args)
    return out

# Does any mark touch another (or you, or the shooter's ring)? Each mark's outline from the design's own numbers, not the
# page's: a diamond of size R drawn with a round pen, its colour reaching c and its black edge e beyond the diamond (the
# heard enemy's pointed corners: a bigger diamond, no pen); a teammate's dot or ring, the X, the shooter's ring and your
# own marker (20.4 px, drawn before every mark) as round shapes. Two marks are clear when neither one's black edge
# reaches the other's colour.
MARKHITS = """(d) => { const bad = [], S2 = Math.SQRT2;
  const shape = (m) => { const k = m.k || 1; return m.kind === 'x' ? [0, 7 * k * S2 + 1.5, 0, 7 * k * S2 + 3.75] : m.kind === 'ghost' ? [9, 1.5, 9, 1.5]
    : m.team === 'them' ? (m.firing ? [0, 22 + 2.5, 0, 22 + 5] : m.kind === 'call' ? [12 * k + 2 * S2, 0, 12 * k + 4.25 * S2, 0] : m.kind === 'now' ? [12 * k, 0, 12 * k, 3] : [11 * k, 2, 11 * k, 4.25])
    : m.kind === 'call' ? [0, 8 * k + 2, 0, 8 * k + 4.25] : m.kind === 'last' ? [0, 7 * k + 1.75, 0, 7 * k + 4] : [0, 7 * k, 0, 7 * k + 3]; };
  const toDia = (ax, ay, R) => { ax = Math.abs(ax); ay = Math.abs(ay); if (R <= 0) return Math.hypot(ax, ay); if (ax + ay <= R) return 0;
    const u = Math.max(0, Math.min(1, (R - ax + ay) / (2 * R))); return Math.hypot(ax - R * (1 - u), ay - R * u); };
  const air = (a, b, dx, dy) => Math.min(toDia(dx, dy, a[0] + b[2]) - a[1] - b[3], toDia(dx, dy, b[0] + a[2]) - b[1] - a[3]);
  const L = (d.marks || []).map(m => [m.id, shape(m), m.x, m.y]).concat((d.ghosts || []).map(g => ['ghost ' + g.id, shape({ kind: 'ghost' }), g.x, g.y]));
  if (d.meAt) L.unshift(['you', [0, 20.4, 0, 20.4], d.meAt[0], d.meAt[1]]);
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = air(L[i][1], L[j][1], L[j][2] - L[i][2], L[j][3] - L[i][3]); if (a < 0) bad.push(['mark on mark', L[i][0], L[j][0], Math.round(a * 10) / 10]); }
  return bad; }"""
SWEEP = """(a) => {
  const cv = document.getElementById('hud'), c2 = cv.getContext('2d'), MH = """ + MARKHITS + """;
  const out = { paints: 0, marginLit: 0, minSize: 99, maxBig: 0, maxLit: 0, outside: [], overlaps: [], markHits: [], maxE: 0, maxM: 0, hidden: 0, msgs: {}, sizes: {}, errs: 0, me: {}, views: {} };
  const hit = (p, q) => p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
  const fixedRoles = ['count', 'time', 'status', 'you', 'msg', 'hint', 'rim', 'nosignal', 'heard'];
  for (const k of a.ks) for (const h of a.headings) {
    if (a.pre) (0, eval)(a.pre);
    const d = __hud.paintAt({ demoAt: k, heading: h, anim: !!a.anim });
    out.paints++;
    if (d.error) { out.errs++; continue; }
    const strips = [c2.getImageData(0, 0, 600, 40).data, c2.getImageData(0, 560, 600, 40).data, c2.getImageData(0, 40, 40, 520).data, c2.getImageData(560, 40, 40, 520).data];
    for (const s of strips) for (let i = 0; i < s.length; i += 4) if (s[i] + s[i + 1] + s[i + 2] > 60) out.marginLit++;
    if (out.paints % a.fullEvery === 1) {
      const px = c2.getImageData(0, 0, 600, 600).data, sq = new Uint16Array(360000); let lit = 0;
      for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) {
        const n = y * 600 + x; if (px[n * 4] + px[n * 4 + 1] + px[n * 4 + 2] <= 60) continue;
        lit++; const v = (x && y) ? 1 + Math.min(sq[n - 1], sq[n - 600], sq[n - 601]) : 1; sq[n] = v; if (v > out.maxBig) out.maxBig = v;
      }
      if (lit / 360000 > out.maxLit) out.maxLit = lit / 360000;
    }
    for (const w of d.words) { if (w.size < out.minSize) out.minSize = w.size; out.sizes[w.size] = 1; }
    const fixed = d.words.filter(w => fixedRoles.includes(w.role));
    for (const w of fixed) if (w.box[0] < 40 || w.box[1] < 40 || w.box[2] > 560 || w.box[3] > 560) out.outside.push([k, h, w.t, w.box.map(Math.round)]);
    for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) if (hit(fixed[i].box, fixed[j].box)) out.overlaps.push([k, h, fixed[i].t, fixed[j].t]);
    out.maxE = Math.max(out.maxE, d.enemies.length); out.maxM = Math.max(out.maxM, d.mates.length);
    for (const x of MH(d)) out.markHits.push([k, h].concat(x));
    if (d.hidden.length) out.hidden++;
    if (d.msg) out.msgs[d.msg.replace(/[0-9]/g, '#')] = 1;
    out.me[d.me] = 1; out.views[d.view] = 1;
  }
  out.msgs = Object.keys(out.msgs); out.sizes = Object.keys(out.sizes).map(Number).sort((x, y) => x - y); out.me = Object.keys(out.me); out.views = Object.keys(out.views);
  out.outside = out.outside.slice(0, 4); out.overlaps = out.overlaps.slice(0, 4); out.markHits = out.markHits.slice(0, 4);
  return out;
}"""
def rules(tag, o, big=20):
    check(tag + ': nothing lit in the 40 px margin (%d paints)' % o['paints'], o['marginLit'] == 0 and o['errs'] == 0, '' if o['marginLit'] == 0 and o['errs'] == 0 else (o['marginLit'], o['errs']))
    check(tag + ': every word 13 px or larger (v0.6: HEARD, its age and the 50 are 13 px; strip words shrink to 14 px, never less)', o['minSize'] >= MIN_WORD, 'sizes ' + str(o['sizes']))
    check(tag + ': words inside the margin', not o['outside'], o['outside'] or '')
    check(tag + ': no word on top of another', not o['overlaps'], o['overlaps'] or '')
    check(tag + ': no filled areas (largest solid block %d px, limit %d; %.1f%% of the lens lit)' % (o['maxBig'], big, o['maxLit'] * 100), o['maxBig'] <= big and o['maxLit'] < 0.12)
    check(tag + ': at most 5 enemies and 4 teammates (5 v 5 with you)', o['maxE'] <= 5 and o['maxM'] <= 4, (o['maxE'], o['maxM']))
    check(tag + ': no mark on another mark, on you or on the shooter\'s ring (every outline whole)', not o['markHits'], o['markHits'] or '')

# The lens rules for whatever is on the canvas right now (one paint): margin, sizes, no fills, 5 + 4.
ONE = """() => { const h = __hud(), d = h.dbg, cv = document.getElementById('hud'), px = cv.getContext('2d').getImageData(0, 0, 600, 600).data, sq = new Uint16Array(360000);
  let margin = 0, big = 0;
  for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) { const n = y * 600 + x; if (px[n * 4] + px[n * 4 + 1] + px[n * 4 + 2] <= 60) continue;
    if (x < 40 || x >= 560 || y < 40 || y >= 560) margin++; const v = (x && y) ? 1 + Math.min(sq[n - 1], sq[n - 600], sq[n - 601]) : 1; sq[n] = v; if (v > big) big = v; }
  const out = d.words.filter(w => w.box[0] < 40 || w.box[1] < 40 || w.box[2] > 560 || w.box[3] > 560).map(w => w.t);
  return { margin, big, min: Math.min(99, ...d.words.map(w => w.size)), out, e: d.enemies.length, m: d.mates.length, err: d.error || null, n: h.paintErrors }; }"""
MIN_WORD = 13                      # v0.6 (v0.5: 20)
def one_ok(o): return o['margin'] == 0 and o['big'] <= 20 and o['min'] >= MIN_WORD and not o['out'] and o['e'] <= 5 and o['m'] <= 4 and not o['err']

QUIET = "__hud.quiet()"            # Jarvis has finished speaking and his echo window is closed (the microphone is listened to again)
def server_stop(): SRV.stop()
def server_start(): SRV.start()

POST = "(a) => (window.__fetch || fetch)('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ sentAt: Date.now() }, a.body)) }).then(r => r.status)"
DBG = """() => { const h = __hud(), d = h.dbg || {}; return { noSignal: d.noSignal, count: d.count, status: d.status, statusNow: d.statusNow, msg: d.msg, you: d.you, e: d.enemies, m: d.mates, rim: d.rim, hidden: d.hidden,
  noCompass: d.noCompass, me: d.me, at: d.at, view: d.view, micDown: d.micDown, rowAlpha: d.rowAlpha, roles: (d.words || []).map(w => w.role), ages: (d.words || []).filter(w => w.role === 'age').map(w => w.t),
  marks: d.marks || [], lanes: d.lanes, cover: d.cover, err: d.error || null }; }"""
CYAN = "() => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 70 && d[i + 2] > 150) n++; return n; }"
# Pixels of the map (v0.5: the field, its bunkers and the 50 line are all #6E9DAA; an edge pixel is a share of it).
MAPPX = "() => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0; for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; if (g > 50 && Math.abs(r - 0.7006 * g) <= 0.02 * g + 1.5 && Math.abs(b - 1.0828 * g) <= 0.02 * g + 1.5) n++; } return n; }"
# A game that does not change with time: no clock, every mark "seen now" for the next ten minutes.
STILL = """() => { const t = Date.now(); return { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [
  { id: 'e1', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t + 600000 }, { id: 'e2', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000 },
  { id: 't1', team: 'us', x: -18, y: 39, seenAt: t + 600000 }, { id: 't2', team: 'us', x: 0, y: 62, seenAt: t + 600000 } ], shot: null, uavUntil: 0 }; }"""
# How the outline of a mark is drawn: lit at the centre?  how many gaps along a diamond (enemy) or a ring (teammate)?
PROBE = """(a) => { const c2 = document.getElementById('hud').getContext('2d'), lit = (x, y) => { const d = c2.getImageData(Math.round(x), Math.round(y), 1, 1).data; return d[0] + d[1] + d[2] > 150; };
  let gaps = 0, on = 0, last = null, first = null; const N = 144;
  for (let i = 0; i < N; i++) {
    let x, y; const f = i / N;
    if (a.shape === 'diamond') { const s = Math.floor(f * 4), u = f * 4 - s, P = [[0, -1], [1, 0], [0, 1], [-1, 0], [0, -1]]; x = a.x + a.r * (P[s][0] + (P[s + 1][0] - P[s][0]) * u); y = a.y + a.r * (P[s][1] + (P[s + 1][1] - P[s][1]) * u); }
    else { x = a.x + a.r * Math.cos(f * Math.PI * 2); y = a.y + a.r * Math.sin(f * Math.PI * 2); }
    const v = lit(x, y); if (v) on++; if (first === null) first = v; if (last === true && v === false) gaps++; last = v;
  }
  if (last === true && first === false) gaps++;
  return { centre: lit(a.x, a.y), gaps, on: on / N }; }"""

# How big an enemy mark is as drawn (lit pixels of the enemy colour around it), next to the biggest bunker of the field
# (its outline included), at this field's scale.
SIZE = """() => { const t = __hud.now(), F = FIELD, out = {};
  let d = __hud.paintAt({ state: { players: [] } }); const s = d.scale; let bw = 0, bh = 0, bn = '';
  for (const b of F.BUNKERS) { let w, h; if (b.shape === 'circle') { w = h = 2 * b.r; } else { const xs = b.pts.map(q => q[0]), ys = b.pts.map(q => q[1]); w = Math.max(...xs) - Math.min(...xs); h = Math.max(...ys) - Math.min(...ys); }
    w = w * s + 3.5; h = h * s + 3.5; if (Math.max(w, h) > Math.max(bw, bh)) bn = b.name; bw = Math.max(bw, w); bh = Math.max(bh, h); }
  const box = (id) => { const m = d.marks.filter(k => k.id === id)[0], c2 = document.getElementById('hud').getContext('2d'), px = c2.getImageData(Math.round(m.x) - 40, Math.round(m.y) - 40, 81, 81).data; let x0 = 99, x1 = -1, y0 = 99, y1 = -1;
    for (let y = 0; y < 81; y++) for (let x = 0; x < 81; x++) { const i = (y * 81 + x) * 4; if (px[i] > 200 && px[i + 1] > 0.3 * px[i] && px[i + 1] < 0.46 * px[i] && px[i + 2] > 0.24 * px[i] && px[i + 2] < 0.4 * px[i]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    return [x1 - x0 + 1, y1 - y0 + 1]; };
  for (const kind of ['now', 'last', 'call']) {
    const p = { id: 'z', team: 'them', x: 0, y: -22, seenAt: kind === 'now' ? t + 600000 : t - 3000 }; if (kind === 'call') { p.src = 'call'; p.seenAt = t; }
    d = __hud.paintAt({ state: { me: { x: 10, y: -12, spot: '' }, players: [p] } }); out[kind] = box('z'); }      // you 10 ft across and back: under 50 px, so no lane
  return { bunker: [Math.round(bw), Math.round(bh), bn], marks: out, scale: s }; }"""
def marks_big(sz): return all(min(m) >= 1.2 * max(z['bunker'][:2]) for z in sz for m in z['marks'].values())     # v0.4/v0.5 design review; dropped in v0.5
# v0.5 (his call): small marks like a UAV dot, 20 to 32 px across as drawn (seen now, last seen, called), on every field's scale
def marks_small(sz): return all(20 <= v <= 32 for z in sz for m in z['marks'].values() for v in m)
# Is a live enemy mark drawn whole when other things are drawn next to it?  The mark is painted alone first (you at meA),
# then with the others (and you at me); every pixel of it that was lit in its own colour must still be.  Only the mark's
# own diamond is looked at (a.r out from its middle), not the start of a lane to it, and only pixels inside its strokes
# (lit with all four neighbours lit): the ring view zooms when a mark is added, so the mark lands a fraction of a pixel
# elsewhere and the soft edges of its strokes change; a cut into it does not.  (REVIEW finding 6 / repro 17: an
# age tag or an older mark painted over a live one; big marks make overlaps common.)
KEPT = """(a) => { const t = __hud.now(), P = (l) => l.map(p => Object.assign({ team: 'them' }, p, { seenAt: p.age == null ? t + 600000 : t - p.age }));
  const lit = (d, id) => { const m = d.marks.filter(k => k.id === id)[0]; if (!m) return null; const px = document.getElementById('hud').getContext('2d').getImageData(Math.round(m.x) - 24, Math.round(m.y) - 24, 49, 49).data, o = [];
    for (let i = 0; i < px.length; i += 4) { const q = i / 4, dx = q % 49 - 24, dy = Math.floor(q / 49) - 24; o.push(Math.abs(dx) + Math.abs(dy) <= a.r && px[i] > 200 && px[i + 1] > 0.3 * px[i] && px[i + 1] < 0.46 * px[i] && px[i + 2] > 0.24 * px[i] && px[i + 2] < 0.4 * px[i]); }
    return { o: o, x: m.x, y: m.y }; };
  const st = (me, pl) => ({ alive: { us: 3, them: 4 }, me: me, players: pl });
  const A = lit(__hud.paintAt({ heading: a.heading, state: st(a.meA || a.me, P([a.fresh])) }), a.fresh.id);
  const d = __hud.paintAt({ heading: a.heading, state: st(a.me, P([a.fresh].concat(a.others))) }), B = lit(d, a.fresh.id);
  if (!A || !B) return { kept: 0, lit: 0, e: d.enemies };
  let n = 0, k = 0; for (let i = 50; i < A.o.length - 50; i++) if (A.o[i] && A.o[i - 1] && A.o[i + 1] && A.o[i - 49] && A.o[i + 49]) { n++; if (B.o[i]) k++; }
  return { kept: Math.round(k / Math.max(1, n) * 1000) / 1000, lit: n, e: d.enemies, tags: d.marks.filter(m => m.tag).map(m => m.id + (m.bare ? ' bare' : '')) }; }"""

# ---- v0.5: measuring the drawn lens (the design review's items) ----
# Every stroke and fill the page asks a canvas for while window.__inkOn is true: its colour, its width and dash in
# pixels (the canvas's own scale included), and on which canvas (the lens, or the kept picture of the field).
INK = """(() => { const P = CanvasRenderingContext2D.prototype, s0 = P.stroke, f0 = P.fill; window.__ink = []; window.__inkOn = false;
  const rec = (c, kind) => { if (!window.__inkOn) return; const m = c.getTransform(), k = Math.hypot(m.a, m.b);
    window.__ink.push({ k: kind, c: String(kind === 'fill' ? c.fillStyle : c.strokeStyle).toLowerCase(), w: Math.round(c.lineWidth * k * 100) / 100,
      d: c.getLineDash().map(v => Math.round(v * k * 100) / 100), a: c.globalAlpha, on: c.canvas === document.getElementById('hud') ? 'lens' : 'layer' }); };
  P.stroke = function () { rec(this, 'stroke'); return s0.apply(this, arguments); };
  P.fill = function () { rec(this, 'fill'); return f0.apply(this, arguments); }; })();"""
# Paint one game state and hand back what was drawn and every stroke and fill it took.
INKED = """(a) => { window.__ink = []; window.__inkOn = true; let d; try { d = __hud.paintAt({ state: a.st, heading: a.heading == null ? null : a.heading }); } finally { window.__inkOn = false; }
  return { d: { marks: d.marks, words: d.words.map(w => ({ t: w.t, size: w.size, role: w.role, box: w.box })), meAt: d.meAt, me: d.me, shot: d.shot, msg: d.msg, cover: d.cover, lanes: d.lanes }, ink: window.__ink.slice() }; }"""
# How many pixels of each exact colour are in a box of the lens (a fully covered pixel has the colour exactly).
EXACT = """(a) => { const d = document.getElementById('hud').getContext('2d').getImageData(Math.round(a[0]), Math.round(a[1]), Math.round(a[2] - a[0]), Math.round(a[3] - a[1])).data, out = {};
  for (let i = 0; i < d.length; i += 4) { if (d[i] + d[i + 1] + d[i + 2] < 30) continue; const k = '#' + [d[i], d[i + 1], d[i + 2]].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase(); out[k] = (out[k] || 0) + 1; }
  return out; }"""
# How thick an outline is on the pixels: the light of one colour (any share of it) round a mark, divided by the length
# of the outline's middle line. a: {x, y, rgb: [r, g, b], perim, box}
THICK = """(a) => { const R = a.box, d = document.getElementById('hud').getContext('2d').getImageData(Math.round(a.x - R), Math.round(a.y - R), 2 * R + 1, 2 * R + 1).data, c = a.rgb, j = c.indexOf(Math.max(...c)); let sum = 0;
  for (let i = 0; i < d.length; i += 4) { const k = d[i + j] / c[j]; if (k < 0.03) continue; if (Math.abs(d[i] - c[0] * k) > 4 || Math.abs(d[i + 1] - c[1] * k) > 4 || Math.abs(d[i + 2] - c[2] * k) > 4) continue; sum += Math.min(1, k); }
  return Math.round(sum / a.perim * 100) / 100; }"""
# How much of a colour (any share of it) there is round a point: the area it covers, in square pixels. a: {x, y, rgb, box, l1}
AREA = """(a) => { const R = a.box, d = document.getElementById('hud').getContext('2d').getImageData(Math.round(a.x - R), Math.round(a.y - R), 2 * R + 1, 2 * R + 1).data, c = a.rgb, j = c.indexOf(Math.max(...c)), x0 = Math.round(a.x - R), y0 = Math.round(a.y - R); let sum = 0;
  for (let y = 0; y <= 2 * R; y++) for (let x = 0; x <= 2 * R; x++) { const i = (y * (2 * R + 1) + x) * 4, k = d[i + j] / c[j]; if (k < 0.03) continue;
    if (a.l1 && Math.abs(x0 + x + 0.5 - a.x) + Math.abs(y0 + y + 0.5 - a.y) > a.l1) continue;
    if (Math.abs(d[i] - c[0] * k) > 6 || Math.abs(d[i + 1] - c[1] * k) > 6 || Math.abs(d[i + 2] - c[2] * k) > 6) continue; sum += Math.min(1, k); }
  return Math.round(sum * 10) / 10; }"""
# The light round a point by distance (half-pixel rings) in one sector: [distance, mean share of the colour, mean of any light]
RADIAL = """(a) => { const R = 44, d = document.getElementById('hud').getContext('2d').getImageData(Math.round(a.x - R), Math.round(a.y - R), 2 * R + 1, 2 * R + 1).data, c = a.rgb, x0 = Math.round(a.x - R), y0 = Math.round(a.y - R), bins = {};
  for (let y = 0; y <= 2 * R; y++) for (let x = 0; x <= 2 * R; x++) { const px = x0 + x + 0.5, py = y0 + y + 0.5, dist = Math.hypot(px - a.x, py - a.y), ang = Math.atan2(py - a.y, px - a.x) * 180 / Math.PI;
    if (ang < a.a0 || ang > a.a1 || dist > R) continue; const i = (y * (2 * R + 1) + x) * 4, k = d[i] / c[0], ok = k >= 0.03 && Math.abs(d[i + 1] - c[1] * k) < 10 && Math.abs(d[i + 2] - c[2] * k) < 10, b = Math.floor(dist * 2) / 2;
    const e = bins[b] || (bins[b] = [0, 0, 0]); e[0]++; e[1] += ok ? Math.min(1, k) : 0; e[2] += Math.max(d[i], d[i + 1], d[i + 2]) / 255; }
  return Object.keys(bins).map(Number).sort((p, q) => p - q).map(b => [b, Math.round(bins[b][1] / bins[b][0] * 100) / 100, Math.round(bins[b][2] / bins[b][0] * 100) / 100]); }"""
# The light of a colour along a line, out from a point: [distance, share of the colour] every half pixel.
RAY = """(a) => { const c2 = document.getElementById('hud').getContext('2d'), out = []; for (let r = a.r0; r <= a.r1; r += 0.5) { const x = Math.round(a.x + r * a.dx), y = Math.round(a.y + r * a.dy), p = c2.getImageData(x, y, 1, 1).data; out.push([r, Math.round(p[0] / a.rgb[0] * 100) / 100, p[1], p[2]]); } return out; }"""
def light(rgb):
    """The share of full white a colour adds on the lens (relative luminance, sRGB)."""
    def lin(v):
        v = v / 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
def hexrgb(h): h = h.lstrip('#'); return [int(h[i:i + 2], 16) for i in (0, 2, 4)]
# Does any word sit on another word, or on a mark?  Marks by their own shape: an enemy's diamond to the edge of its
# outline, a teammate's dot or ring, an X, the shooter's ring, your own marker. (The age tag of a mark beside it is fine.)
OVERLAPS = """(d) => { const bad = [], W = d.words.filter(w => w.t && w.box), hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  for (let i = 0; i < W.length; i++) for (let j = i + 1; j < W.length; j++) {
    const a = W[i], b = W[j]; if (a.role === 'rim' && b.role === 'rim' && Math.abs((a.box[0] + a.box[2]) - (b.box[0] + b.box[2])) < 4) { if (hit(a.box, b.box)) bad.push(['word on word', a.t, b.t]); continue; }
    if (hit(a.box, b.box)) bad.push(['word on word', a.t, b.t]); }
  const inDiamond = (b, x, y, r) => { const cx = Math.max(b[0], Math.min(x, b[2])), cy = Math.max(b[1], Math.min(y, b[3])); if (Math.abs(cx - x) + Math.abs(cy - y) < r) return true;
    for (const [px, py] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]) if (Math.abs(px - x) + Math.abs(py - y) < r) return true;
    return (x > b[0] && x < b[2] && y > b[1] && y < b[3]); };
  const inCircle = (b, x, y, r) => { const cx = Math.max(b[0], Math.min(x, b[2])), cy = Math.max(b[1], Math.min(y, b[3])); return Math.hypot(cx - x, cy - y) < r; };
  for (const w of W) {
    const inMap = w.box[1] < 524 && w.box[3] > 84;                  // the marks are drawn only in the map's band (y 84 to 524): a word above or below it is clear of them
    for (const m of (inMap ? d.marks : [])) {
      const k = m.k || 1, r = m.kind === 'x' ? 0 : m.team === 'them' ? (m.kind === 'call' ? 12 * k + 2.83 : m.kind === 'now' ? 12 * k : 11 * k + 2) : (m.kind === 'call' ? 8 * k + 2 : 7 * k + 1.75);
      const on = m.kind === 'x' ? hit(w.box, [m.x - 9, m.y - 9, m.x + 9, m.y + 9]) : m.team === 'them' ? inDiamond(w.box, m.x, m.y, r * 1.0) : inCircle(w.box, m.x, m.y, r);
      if (on) bad.push(['word on mark', w.t, m.id]);
    }
    if (d.shot && d.shot.on && inCircle(w.box, d.shot.x, d.shot.y, d.shot.r + 2.5)) bad.push(['word on the shooter ring', w.t]);
    if (d.meAt && inCircle(w.box, d.meAt[0], d.meAt[1], 20.5)) bad.push(['word on you', w.t]);
  }
  return bad; }"""

# ---- v0.6: the lens rules of the true-size map, checked in a real browser with the same rule set as
# tests/test_lens_v06.js (tests/lens_harness: recorder.js notes every draw call, checklib.js the overlaps, v06rules.js
# the rules). The three files are loaded into the page before the HUD; every 2d canvas is wrapped by the recorder.
HARNESS = os.path.join(ROOT, 'tests', 'lens_harness')
V06HOOK = """;(function () { window.__rec = LensRecorder(); var g0 = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function () { var g = g0.apply(this, arguments); if (g && arguments[0] === '2d' && !g.__rec) window.__rec.wrap(this, g); return g; };
  window.__v06 = function (d, a) {
    var R = [], ck = function (n, ok, det) { R.push([n, !!ok, det === undefined || det === '' ? '' : String(det).slice(0, 300)]); };
    var V = LensV06(LensCheck), cv = document.getElementById('hud'), f = window.__rec.frame(cv), o = Object.assign({}, a.o || {});
    if (!o.fieldName && o.room && window.FIELDS && FIELDS[o.room]) o.fieldName = FIELDS[o.room].name;
    var S = V.snap({ d: d, f: f, img: cv.getContext('2d').getImageData(0, 0, 600, 600).data, lay: f.layerCanvas ? f.layerCanvas.getContext('2d').getImageData(0, 0, 600, 600).data : null,
      F: FIELD, tag: a.tag, prev: window.__v06prev });
    if (d.bunkers) window.__v06prev = { d: { bunkers: d.bunkers } };
    V.rules(S, o, ck);
    var boxes = (S.shapes || []).filter(function (x) { return x.ops.length; }).map(function (x) { return LensCheck.bboxOf([].concat.apply([], x.ops.map(function (op) { return op.subs; }))); });
    return { r: R, boxes: boxes, shot: d.shot || null };
  };
})();"""
def v06_init():
    return '\n'.join(open(os.path.join(HARNESS, f), encoding='utf-8').read() for f in ('recorder.js', 'checklib.js', 'v06rules.js')) + V06HOOK
# A live game on the loaded field: teammates and enemies on named bunkers, seen now for ten minutes; a.raw adds two taps
# with no bunker name (they snap to the nearest bunker); a.shot: who is shooting at him.
LIVE06 = """(a) => { const t = __hud.now(), S = FIELD.SPOTS, at = (n) => { const s = S.filter(q => q.name === n)[0]; return s ? { x: s.x, y: s.y, spot: s.name } : null; };
  const P = (l, team) => l.map(e => Object.assign({ id: e[0], team: team, seenAt: t + 600000 }, at(e[1]))).filter(p => p.spot);
  return { alive: { us: 5, them: 5 }, point: { startedAt: t - 20000, lengthSec: 180 }, me: at(a.me || 'D2'),
    players: P(a.us || [], 'us').concat(P(a.them || [], 'them')).concat(a.raw ? [{ id: 'e6', team: 'them', x: 10, y: -20, seenAt: t + 600000 }, { id: 't5', team: 'us', x: -20, y: 30, seenAt: t + 600000 }] : []),
    shot: a.shot ? { id: a.shot, at: t } : null }; }"""
# His marker on every bunker of his half: just behind (below) it, centred, touching nothing.
SCAN06 = """() => { const C = LensCheck, F = FIELD, cv = document.getElementById('hud'), bad = []; let n = 0;
  const mine = F.SPOTS.filter(s => !/^their\\b/i.test(s.name) && s.bi >= 0 && s.y >= 0);
  for (const s of mine) {
    const d = __hud.paintAt({ state: { alive: { us: 5, them: 5 }, point: { startedAt: __hud.now() - 20000, lengthSec: 180 }, me: { x: s.x, y: s.y, spot: s.name }, players: [] } });
    const f = window.__rec.frame(cv), sh = C.bunkerShapes(d, f);
    if (!d.meAt || !sh || !sh[s.bi] || !sh[s.bi].ops.length) { bad.push(s.name + ': not drawn'); continue; }
    n++; const mx = d.meAt[0], my = d.meAt[1], gap = my - C.ME_R - sh[s.bi].box[3];
    if (!(Math.abs(mx - d.bunkers[s.bi].x) <= 1.5 && gap >= -0.5 && gap <= 12)) bad.push(s.name + ': gap ' + gap.toFixed(1) + ' dx ' + (mx - d.bunkers[s.bi].x).toFixed(1));
    const on = sh.filter(x => x.ops.length && C.inkD(x, mx, my) < C.ME_R).map(x => x.n || 'tube'); if (on.length) bad.push(s.name + ': marker on ' + on.join(','));
  }
  return { n: n, total: mine.length, bad: bad }; }"""
def mirrored_lr(A, B):
    """The bunker boxes of his side right are those of his side left mirrored left to right (within 1.5 px)."""
    return [a for a in A if not any(abs(b[0] - (600 - a[2])) <= 1.5 and abs(b[2] - (600 - a[0])) <= 1.5 and abs(b[1] - a[1]) <= 1.5 and abs(b[3] - a[3]) <= 1.5 for b in B)]


# ---- the code itself (v0.6): checked on the page's source, no browser needed ----
def static_checks(src):
    scale = re.search(r"var TYPE = \{([^}]*)\}", src)
    sizes = sorted(int(x) for x in re.findall(r":\s*(\d+)", scale.group(1))) if scale else []
    check('code: the type scale has no size under 20', bool(sizes) and min(sizes) >= 20, sizes)
    # v0.6: strip words are sized from the strip (FLD.fs is 20 or 24; fsz is FLD.fs): every size written as a number or
    # as FLD.fs / fsz minus at most 7 is 13 px or more, and the strip shrinks a word to 14 px at the least
    calls = js_calls(src, 'txt')
    def size_ok(a):
        a = a.strip()
        if a.startswith('TYPE.') or a in ('size', 'sz', 'fsz', 'FLD.fs'): return True
        if re.fullmatch(r'\d+', a): return int(a) >= MIN_WORD
        m = re.fullmatch(r'(?:FLD\.fs|fsz) *([+-]) *(\d+)', a)
        if m: return m.group(1) == '+' or 20 - int(m.group(2)) >= MIN_WORD
        m = re.fullmatch(r"row\.size === TYPE\.danger \? (\d+) : (\d+)", a)
        return bool(m) and min(int(m.group(1)), int(m.group(2))) >= MIN_WORD
    bad = [c for c in calls if len(c) < 4 or not size_ok(c[3])]
    check('code (v0.6): every word is drawn at 13 px or more (%d places)' % len(calls), len(calls) >= 12 and not bad, bad[:2] or '')
    st = re.search(r"function stripText\((.*?)\n  \}", src, re.S)
    check('code (v0.6): a strip word too wide for the strip shrinks to 14 px at the least, never smaller', bool(st) and 'while (sz > 14 &&' in st.group(1), st and st.group(1)[:200])
    fonts = re.findall(r"\.font = ([^;]+);", src)
    check('code: every font is set through fontOf, always bold (700)', bool(fonts) and all(f.startswith('fontOf(') for f in fonts) and "(FS[size] = '700 ' + size + 'px ' + FONT)" in src, fonts)
    lm = re.search(r"function drawLensMap\(gg\) \{(.*?)\n  \}\n", src, re.S)
    lmb = lm.group(1) if lm else ''
    check('code (v0.6): text reaches the canvas in four places only (words, the clock digits, and in the field picture the faint 50 and the field name)',
          len(re.findall(r"\.fillText\(", src)) == 4 and lmb.count('fillText(') == 2 and "fillText('50'" in lmb, len(re.findall(r"\.fillText\(", src)))
    chev = [l.strip() for l in src.split('\n') if 'chevron(' in l and 'function chevron' not in l]
    dm = [l.strip() for l in src.split('\n') if re.search(r'(?<![\w.])drawMe\(', l) and 'function drawMe' not in l]
    check('code (v0.6): the ring view\'s arrow is the only chevron; on the full field his marker is drawMe (green arrow, white edge, thin white ring), also with the link down',
          len(chev) == 1 and 'C.me' in chev[0] and len(dm) == 2, (chev, dm))
    me = re.search(r"function drawMe\(x, y, deg\) \{(.*?)\n  \}", src, re.S)
    meb = me.group(1) if me else ''
    check('code (v0.6): his marker: a thin white ring (2 px, 14 out), a green arrow (TH.team) with a white edge',
          'g.arc(0, 0, 14, 0, TAU); g.lineWidth = 2;' in meb and 'g.fillStyle = TH.team; g.fill();' in meb and "g.strokeStyle = '#FFFFFF'" in meb, meb[:200])
    glow = [m.start() for m in re.finditer(r"shadowBlur = [1-9]|filter = 'blur", src)]
    check('code (v0.6): no gradient and no facing field; the soft glow is under the bunkers only (in the field picture)',
          all(x not in src for x in ('createRadialGradient', 'createLinearGradient', 'p.h')) and bool(glow) and lm and all(lm.start() <= g_ <= lm.end() for g_ in glow), glow)
    ptr = re.findall(r"(\w+)\.addEventListener\('(pointer\w+|touch\w+|lostpointercapture)'", src)
    check('code: no touch or pointer gesture is wired to the lens: the only pointer handlers are on the phone\'s HOLD TO TALK button (no touch handlers at all)',
          bool(ptr) and all(o == 'talk' and not e.startswith('touch') for o, e in ptr) and 'touchstart' not in src and 'touchend' not in src and "var talk = $('talk');" in src, ptr)
    keys = sorted(set(re.findall(r"'(shud\.[\w.]*)'", src)))
    check('code: nothing is saved but the compass sign, the last field, the side of each field and the last map of each room (no saved view)', keys == ['shud.field', 'shud.layout.', 'shud.side.', 'shud.sign'], keys)
    sp_ = re.search(r"function safePaint\(t, wall\) \{(.*?)\n  \}\n", src, re.S)
    win = re.search(r"function windowed\(draw\) \{(.*?)\n  \}\n", src, re.S)
    draws = re.findall(r"(?<!function )(?<![\w.])paint\(([^)]*)\)", src)
    check('code: every picture (the map, NO LINK, HUD ERROR) is drawn through the 520 x 520 window inside the margin; the one call that only settles the picture (a key, no ink) draws nothing',
          bool(sp_ and win) and 'ctx.rect(40, 40, 520, 520); ctx.clip();' in win.group(1) and sp_.group(1).count('windowed(') == 2 and 'windowed(function () { return paint(t, wall, false); })' in sp_.group(1)
          and len(re.findall(r"\bsafePaint\(", src)) >= 3 and sorted(draws) == ['lastT, lastWall, false', 't, wall, false', 't, wall, true']
          and src.count('windowed(function () { return paint(') == 2 and 'try { return paint(t, wall, true); }' in src, draws)
    lit_ = sorted(set(x for x in re.findall(r"'([A-Z][A-Z0-9 ·:/?!-]{2,})'", src) if x not in ('POST',)))
    def words_(t): return len([w for w in re.sub(r'\bTHEIR BASE\b', 'X', t.replace('·', ' ')).split() if w])
    long_ = [x for x in lit_ if words_(x) > 3]
    check('code: every lens message the page writes is three words or fewer (a bunker name is one word, "·" is none), the status included: one problem at a time', not long_ and len(lit_) >= 30 and 'NO MIC · NO SPOTTER' not in src, long_ or len(lit_))
    i_tag, i_mark = src.rfind('drawTag(MK[i])'), src.find('drawMark(MK[i])')
    i_me = [src.find('chevron(PX, PY - 2, 0, 18, C.me, C.team)'), src.find('drawMe(mx, my, noCompass ? 0 : headQ)')]
    i_ring = src.find('ctx.lineWidth = W_BOLD * 2; ctx.strokeStyle = \'#000\'; ctx.stroke();')
    after = src[i_mark:src.find('ctx.restore(); fSize = 0; fLs = -1;', i_mark)] if i_mark > 0 else ''
    check('code: nothing is drawn over a player mark but a more important mark: the shooter\'s ring, the age tags (with their black boxes) and his own marker come first, then the marks',
          0 < i_ring < i_tag < i_mark and all(0 < i < i_mark for i in i_me) and src.count('drawMark(MK[i])') == 3 and not re.search(r"fill\(|fillRect|stroke\(|txt\(|drawTag|chevron|drawMe", after.split('drawMark(MK[i]);')[-1]), (i_ring, i_tag, i_mark, i_me))
    def rgbs(t):
        m = re.fullmatch(r"rgb\((\d+), ?(\d+), ?(\d+)\)", t) or None
        if m: return [int(v) for v in m.groups()]
        m = re.fullmatch(r"#([0-9A-Fa-f]{6})", t)
        return [int(m.group(1)[i:i + 2], 16) for i in (0, 2, 4)] if m else None
    th = re.search(r"var TH = \{(.*?)\};", src, re.S); pal = re.search(r"var C = \{(.*?)\};", src, re.S)
    TH = {k: rgbs(v) for k, v in re.findall(r"(\w+): '([^']+)'", th.group(1))} if th else {}
    CC = {k: rgbs(v) for k, v in re.findall(r"(\w+): '([^']+)'", pal.group(1))} if pal else {}
    blue = lambda c: bool(c) and c[2] > c[0] + 30 and c[2] >= c[1] - 5 and not min(c) > 200
    green = lambda c: bool(c) and c[1] > 170 and c[0] < 160 and c[1] > c[2] + 40
    red = lambda c: bool(c) and c[0] > 190 and c[1] < 140 and c[2] < 140
    check('code (v0.6 palette): bunkers blue in three steps, brighter for taller (b1 < b2 < b3), none white; the map lines blue; his team green, the enemy red, in the map and the words',
          all(blue(TH.get(k)) for k in ('b1', 'b2', 'b3', 'line')) and sum(TH['b1']) < sum(TH['b2']) < sum(TH['b3']) and green(TH.get('team')) and red(TH.get('enemy'))
          and green(CC.get('team')) and red(CC.get('enemy')) and not any(k in CC and blue(CC[k]) and CC[k][0] < 70 and CC[k][2] > 200 for k in ('team', 'teamText')), (TH, CC))
    bc = re.search(r"function bColor\(h\) \{(.*?)\}", src)
    check('code (v0.6): a bunker\'s colour and line come from its height (bColor: TH.b1 / b2 / b3; 3 px under 6 ft, 4 px from 6 ft)',
          bool(bc) and 'TH.b1' in bc.group(1) and 'TH.b3' in bc.group(1) and 'w = q.h < 6 ? 3 : 4; col = bColor(q.h);' in src, bc and bc.group(1))
    check('code (v0.6): no LIVE word, no sight cone, no cyan: LIVE is never drawn, cone() is never called, D.cone is null',
          not re.search(r"txt\('LIVE'", src) and not re.search(r"(?<![\w.])cone\((?!x, y, angDeg)", src.replace('function cone(', '')) and 'D.cone = null;' in src)
    check('code (item 9): nothing eases, fades or cross-fades any more, and nothing is redrawn on a timer: the lens is drawn when the key of what it shows changes',
          all(x not in src for x in ('EASE_IN_MS', 'FADE_MS', 'ROW_OUT_MS', 'ROW_IN_MS', 'IDLE_PAINT_MS', 'easeIn(', 'fadeOf(')) and 'k = dirty || errRun ? null : planKey(t, wall);' in src and 'if (k === null || k !== paintedKey) {' in src)
    check('code: the "no compass" check of a Start is cancelled by the next Start and by Back', src.count('clearTimeout(compassTimer)') >= 2 and 'compassTimer = setTimeout(' in src)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME)
        errors = []
        src = open(HUD, encoding='utf-8').read()
        E_ = re.search(r"var E_RING = (\d+), E_CORE = (\d+), E_CALL = (\d+)", src); E_RING, E_CALL = (int(E_.group(1)), int(E_.group(3))) if E_ else (21, 22)   # the enemy marks' sizes, to probe their outlines

        async def demo(ring=False, **kw):
            pg = await hud_page(b, url(ring=ring), errors, **kw); await start(pg, '#goDemo')
            return pg
        async def live(room, field='maui', ring=False, compass=True, **kw):
            pg = await hud_page(b, url(room, ring), errors, **kw); await start(pg, '#go-' + field, compass)
            return pg

        # ------------------------------------------------------------------ the code itself
        if 'static' in want: static_checks(src)

        # ------------------------------------------------------------------ v0.6: the true-size lens map
        if 'v06' in want:
            V06 = v06_init()
            async def v06(pg, tag, o, at=None):
                r = await pg.evaluate("(a) => window.__v06(__hud.paintAt(a.at), a)", dict(tag=tag, o=o, at=at or {}))
                for n_, ok_, det_ in r['r']: check('v06 ' + n_, ok_, det_)
                return r
            async def page06(u):
                ctx = await lens_context(b, modules='repo', init=V06)
                pg = await ctx.new_page(); watch(pg, errors, 'v06 ' + u); await pg.goto(BASE + u)
                return pg
            for room in ('maui', 'sunol'):
                first = {}
                for right in (False, True):
                    side = 'right' if right else 'left'; tag = '%s %s' % (room, side)
                    pg = await page06(url(room, extra='auto=demo'))
                    await pg.wait_for_function("window.__hud && __hud().screen === 'hud'", timeout=8000)
                    await pg.evaluate("(r) => __hud.side(r)", right); await pg.wait_for_timeout(300)
                    check('v06 %s: the side hook puts him at the %s' % (tag, side), (await pg.evaluate("__hud().side")) == side)
                    for ph in (2000, 11000, 16000, 22000, 29000):
                        r = await v06(pg, '%s demo@%d' % (tag, ph), dict(room=room, heardNone=True, meSpot='D2'), dict(demoAt=ph))
                        if ph == 2000: first[right] = r['boxes']
                    await pg.wait_for_function(QUIET, timeout=12000)
                    await pg.evaluate("__hud.hear('two snake')"); await pg.wait_for_timeout(3000)
                    await v06(pg, '%s heard "two snake"' % tag, dict(room=room, heard=dict(age=3, enemy=True), meSpot='D2'))
                    await pg.context.close()
                miss = mirrored_lr(first[False], first[True])
                check('v06 %s: his side right is his side left mirrored left to right (team still at the bottom)' % room, len(first[False]) == len(first[True]) and not miss, miss[:4] or (len(first[False]), len(first[True])))
            for room in ('maui', 'sunol'):
                for right in (False, True):
                    side = 'right' if right else 'left'; tag = '%s %s' % (room, side)
                    pg = await page06(url('t6' + room + side)); await start(pg, '#go-' + room); await pg.wait_for_timeout(400)
                    await pg.evaluate("(r) => __hud.side(r)", right)
                    us_ = [['t1', 'S1'], ['t2', 'HOME'], ['t3', 'HOME'], ['t4', 'D1']]; them_ = [['e1', 'their S2'], ['e2', 'their HOME'], ['e3', 'their D1'], ['e4', 'their S1'], ['e5', 'their D3']]
                    spots = dict((k, v) for k, v in us_ + them_)
                    st = await pg.evaluate(LIVE06, dict(us=us_, them=them_, raw=True))
                    await v06(pg, '%s live 5v5' % tag, dict(room=room, spots=spots, meSpot='D2'), dict(state=st))
                    st = await pg.evaluate(LIVE06, dict(us=us_, them=them_, shot='e1'))
                    for _ in range(20):                                   # the shooter's ring blinks: check it lit
                        lit_ = await pg.evaluate("(st) => { const d = __hud.paintAt({ state: st }); return !!(d.shot && d.shot.on); }", st)
                        if lit_: break
                        await pg.wait_for_timeout(100)
                    r = await v06(pg, '%s incoming' % tag, dict(room=room, spots=spots, meSpot='D2'))   # the state as set, the ring lit
                    words = await pg.evaluate("__hud.paintAt({}).words.map(w => w.t).join(' ')")
                    check('v06 %s incoming: INCOMING shows and the shooter has his ring' % tag, 'INCOMING' in words and bool(r['shot']) and r['shot'].get('on') is True, (words, r['shot']))
                    sc = await pg.evaluate(SCAN06)
                    check('v06 %s: his marker sits just behind each of his %d bunkers, touching none' % (tag, sc['total']), sc['n'] == sc['total'] and not sc['bad'], sc['bad'][:8])
                    await v06(pg, '%s before the link drops' % tag, dict(room=room, meSpot='D2'), dict(state=await pg.evaluate(LIVE06, dict())))
                    server_stop(); await pg.wait_for_timeout(5500)
                    await v06(pg, '%s link lost' % tag, dict(room=room, offline=True, meSpot='D2'))
                    server_start(); await pg.wait_for_timeout(1500)
                    await pg.context.close()

        # ------------------------------------------------------------------ start screen: the only setup
        if 'start' in want:
            pg = await hud_page(b, PAGE, errors); await pg.wait_for_timeout(500)
            els = await pg.evaluate("""() => [...document.querySelectorAll('#start h1, #start p, #start button, #start button span')].filter(e => (e.textContent.trim() || e.id === 'note') && e.getClientRects().length).map(e => {
              const c = getComputedStyle(e), r = e.getBoundingClientRect(); return { t: e.textContent.trim().slice(0, 24), px: parseFloat(c.fontSize), w: Number(c.fontWeight), box: [r.left, r.top, r.right, r.bottom].map(Math.round) }; })""")
            btn = await pg.evaluate("[...document.querySelectorAll('#root button')].filter(e => e.getClientRects().length).map(e => [e.id, e.textContent.trim().slice(0, 5), Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)])")
            text = await pg.evaluate("document.getElementById('start').innerText")
            check('start screen: exactly MAUI, SUNOL and a smaller DEMO; the focused field is the big card (130 px), the other 84 px, DEMO 54 px and narrower',
                  [x[0] for x in btn] == ['go-maui', 'go-sunol', 'goDemo'] and btn[0][1].startswith('MAUI') and btn[1][1].startswith('SUNOL') and btn[2][1] == 'DEMO'
                  and btn[0][2] == 130 and btn[1][2] == 84 and btn[2][2] == 54 and btn[0][3] == btn[1][3] == 476 and btn[2][3] == 230, btn)
            check('start screen: no voice or compass buttons, no key hints but the one TAP TO START line', not re.search(r'voice callouts|recalibrate|re-align|swipe|\btap\b', text.replace('TAP TO START', ''), re.I) and text.count('TAP TO START') == 1, text[:160])
            check('start screen: every line bold and 20 px or larger', all(e['px'] >= 20 and e['w'] >= 700 for e in els), [(e['t'], e['px'], e['w']) for e in els if e['px'] < 20 or e['w'] < 700])
            check('start screen: inside the 40 px margin', all(e['box'][0] >= 40 and e['box'][1] >= 40 and e['box'][2] <= 560 and e['box'][3] <= 560 for e in els), [e for e in els if e['box'][0] < 40 or e['box'][1] < 40 or e['box'][2] > 560 or e['box'][3] > 560])
            px = await shot_pixels(pg)
            check('start screen, as drawn: nothing lit in the margin, no filled areas (largest solid block %d px)' % px['big'], px['margin'] == 0 and px['big'] <= 20 and px['total'] > 2000, px)
            # item 7: three words a line at most, every option visible in sun, the side on the focused card, the note, the hint
            lines = [l.strip() for l in text.split('\n') if l.strip()]
            STY = """() => { const q = (s) => document.querySelector(s), cs = (e) => getComputedStyle(e), m = q('#go-maui'), su = q('#go-sunol'), dm = q('#goDemo'), side = m.querySelector('.side');
              return { maui: [cs(m).borderTopColor, cs(m).borderTopWidth, cs(m.querySelector('.nm')).fontSize, cs(m.querySelector('.nm')).color],
                sunol: [cs(su).borderTopColor, cs(su).borderTopWidth, cs(su.querySelector('.nm')).fontSize, cs(su.querySelector('.nm')).color], demo: [cs(dm).borderTopColor, cs(dm).borderTopWidth, cs(dm).color, cs(dm).fontSize],
                side: [side.innerText.replace(/\\s+/g, ' ').trim(), cs(side).fontSize, cs(side).color, [...side.querySelectorAll('path')].map(p => p.getAttribute('stroke-width')), side.getClientRects().length > 0],
                sunolSide: su.querySelector('.side').getClientRects().length, brand: [q('.brand').textContent, cs(q('.brand')).fontSize], note: [q('#note').textContent, cs(q('#note')).color, cs(q('#note')).fontSize],
                hint: [q('#tapHint').textContent, cs(q('#tapHint')).color, cs(q('#tapHint')).fontSize] }; }"""
            sty = await pg.evaluate(STY)
            check('start screen (item 7): every line three words or fewer (%d lines), JARVIS 30 px and no "SPEEDBALL HUD", no subtitles, no corner words' % len(lines),
                  all(len(l.replace('·', ' ').split()) <= 3 for l in lines) and sty['brand'] == ['JARVIS', '30px'] and 'SPEEDBALL HUD' not in text and 'Olowalu' not in text, lines)
            check('start screen (item 7): the focused field: a 4 px #00D8FF edge, its name 46 px white, and one line ‹ SNAKE LEFT › (20 px #7FE7FF, the two chevrons drawn 4 px); the other field: a 3 px #6E9DAA edge, its name 36 px #B9D3DA, no side line; DEMO the same quiet edge',
                  sty['maui'] == ['rgb(0, 216, 255)', '4px', '46px', 'rgb(255, 255, 255)'] and sty['sunol'] == ['rgb(110, 157, 170)', '3px', '36px', 'rgb(185, 211, 218)']
                  and sty['side'] == ['SNAKE LEFT', '20px', 'rgb(127, 231, 255)', ['4', '4'], True] and sty['sunolSide'] == 0 and sty['demo'][:2] == ['rgb(110, 157, 170)', '3px'], sty)
            check('start screen (item 7): at the bottom one line TAP TO START (20 px #8FB7C2); a measured field (MAUI here) has no note', sty['hint'] == ['TAP TO START', 'rgb(143, 183, 194)', '20px'] and sty['note'][0] == '', (sty['note'], sty['hint']))
            # in sun: the light every option adds, measured on the drawn screen (hard sun: the lens white is about 1.5 x the turf)
            SUN = """async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = 600; c.height = 600; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
              const box = (e) => { const r = e.getBoundingClientRect(); return g.getImageData(Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)).data; };
              const lum = (d) => { let best = [0, 0, 0], bl = -1; for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; if (l > bl) { bl = l; best = [d[i], d[i + 1], d[i + 2]]; } } return best; };
              const edgeOf = (e) => { const r = e.getBoundingClientRect(); return [...g.getImageData(Math.round(r.left + r.width / 2), Math.round(r.top) + 1, 1, 1).data].slice(0, 3); };
              return { sunolEdge: edgeOf(document.getElementById('go-sunol')), demoEdge: edgeOf(document.getElementById('goDemo')), sunolName: lum(box(document.querySelector('#go-sunol .nm'))), demoName: lum(box(document.getElementById('goDemo'))) }; }"""
            png = await pg.screenshot(type='png'); import base64 as _b64
            sun = await pg.evaluate(SUN, _b64.b64encode(png).decode('ascii'))
            shares = {k: round(light(v) * 100) for k, v in sun.items()}
            check('start screen in sun (item 7): every option still shows: the quiet card edges add %d%% and %d%% of full white (v0.4: 8%%), the option names %d%% and %d%%' % (shares['sunolEdge'], shares['demoEdge'], shares['sunolName'], shares['demoName']),
                  shares['sunolEdge'] >= 25 and shares['demoEdge'] >= 25 and shares['sunolName'] >= 45 and shares['demoName'] >= 45, sun)
            FOCUS = "document.activeElement && document.activeElement.id"
            f = [await pg.evaluate(FOCUS)]
            for key in ('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown'):
                await pg.keyboard.press(key); f.append(await pg.evaluate(FOCUS))
            check('start screen: the first field is focused; up and down move the focus and stop at the ends', f == ['go-maui', 'go-sunol', 'goDemo', 'goDemo', 'go-sunol', 'go-maui', 'go-maui', 'go-sunol'], f)
            TAGS = "[...document.querySelectorAll('#fields button')].map(b => [b.id, b.querySelector('.side .lbl').textContent, localStorage.getItem('shud.side.' + b.dataset.field)])"
            t0 = await pg.evaluate(TAGS); await pg.keyboard.press('ArrowRight'); t1 = await pg.evaluate(TAGS); f1 = await pg.evaluate(FOCUS)
            await pg.keyboard.press('ArrowLeft'); t2 = await pg.evaluate(TAGS); f2 = await pg.evaluate(FOCUS)
            check('start screen: a swipe right on a field says the snake is on your right (‹ SNAKE RIGHT ›, remembered), a swipe left puts it back; the focus stays',
                  t0 == [['go-maui', 'SNAKE LEFT', None], ['go-sunol', 'SNAKE LEFT', None]] and t1 == [['go-maui', 'SNAKE LEFT', None], ['go-sunol', 'SNAKE RIGHT', 'R']]
                  and t2 == [['go-maui', 'SNAKE LEFT', None], ['go-sunol', 'SNAKE LEFT', 'L']] and f1 == f2 == 'go-sunol', (t0, t1, t2, f1, f2))
            note = await pg.evaluate("[document.getElementById('note').textContent, document.getElementById('note').className, getComputedStyle(document.getElementById('note')).color]")
            await pg.keyboard.press('ArrowUp'); note2 = await pg.evaluate("[document.getElementById('note').textContent, document.getElementById('note').className]")
            check('start screen: a field that is not measured says MAP NOT MEASURED in amber under DEMO; a measured one says nothing', note == ['MAP NOT MEASURED', 'note warn', 'rgb(255, 196, 0)'] and note2[0] == '', (note, note2))
            # focus on DEMO: nothing moves (the field card stays big), so a finger or a mouse on DEMO starts the demo
            before = await pg.evaluate("JSON.stringify(document.getElementById('goDemo').getBoundingClientRect())")
            await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowDown')
            onDemo = await pg.evaluate("[document.activeElement.id, JSON.stringify(document.getElementById('goDemo').getBoundingClientRect()), document.getElementById('go-maui').getBoundingClientRect().height, document.getElementById('note').textContent]")
            check('start screen: the focus on DEMO moves nothing (the field last focused stays the big card) and the note says A SCRIPTED GAME', onDemo[0] == 'goDemo' and onDemo[1] == before and onDemo[2] == 84 and onDemo[3] == 'A SCRIPTED GAME', (before, onDemo))
            await pg.keyboard.press('ArrowUp'); await pg.keyboard.press('ArrowUp')
            await pg.mouse.click(300, 385); await pg.wait_for_timeout(400)
            mclick = await pg.evaluate("(() => { const h = __hud(); return [h.screen, h.mode]; })()")
            check('start screen: a mouse click on DEMO while MAUI is focused starts the demo (the focus moving to DEMO does not move it from under the pointer)', mclick == ['hud', 'demo'], mclick)
            await pg.go_back(); await pg.wait_for_timeout(300)
            await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
            h = await pg.evaluate("(() => { const h = __hud(); return [h.screen, h.mode, h.field, h.room, h.view, h.layout]; })()")
            check('Enter picks the focused field: live map, room named after the field, the field\'s own layout', h == ['hud', 'live', 'sunol', 'sunol', 'full', 'Sunol (stand-in)'], h)
            await pg.go_back(); await pg.wait_for_timeout(300)
            h2 = await pg.evaluate("(() => [__hud().screen, document.activeElement.id, getComputedStyle(document.getElementById('hud')).display])()")
            check('the system Back action returns to the start screen, the field just used focused', h2 == ['start', 'go-sunol', 'none'], h2)
            await pg.reload(); await pg.wait_for_selector('#goDemo'); await pg.wait_for_timeout(300)
            f3 = await pg.evaluate(FOCUS); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
            h3 = await pg.evaluate("(() => { const h = __hud(); return [h.screen, h.field]; })()")
            check('next visit: the last field used is focused, so one tap starts it', f3 == 'go-sunol' and h3 == ['hud', 'sunol'], (f3, h3))
            await pg.go_back(); await pg.wait_for_timeout(200)
            await pg.evaluate("document.activeElement.blur()"); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
            h4 = await pg.evaluate("(() => { const h = __hud(); return [h.screen, h.field]; })()")
            check('focus lost: a tap still starts the last field used', h4 == ['hud', 'sunol'], h4)
            await pg.context.close()
            pg = await hud_page(b, url('t4own'), errors); await start(pg, '#go-maui')
            h = await pg.evaluate("(() => { const h = __hud(); return [h.room, h.field]; })()")
            check('?room= in the address wins over the field\'s own room', h == ['t4own', 'maui'], h)
            await pg.context.close()
            ctx = await lens_context(b); await ctx.route('**/layout?room=*', lambda r: r.abort())
            pg = await ctx.new_page(); await pg.goto(BASE + PAGE); await pg.wait_for_selector('#goDemo'); await pg.wait_for_timeout(400)
            n = await pg.evaluate("[document.getElementById('note').textContent, document.activeElement.id]")
            check('no team server on this link: the start screen says NO TEAM SERVER (the field stays focused)', n == ['NO TEAM SERVER', 'go-maui'], n)
            await ctx.close()

        # ------------------------------------------------------------------ hands-free: with the map up nothing reacts to the band or a finger
        if 'hands' in want:
            pg = await live('t4hands')
            st = await pg.evaluate(STILL)
            SAME = """(st) => { const d = __hud.paintAt({ state: st }), u = document.getElementById('hud').toDataURL(), h = __hud();
              const sig = JSON.stringify([h.view, h.calStep, Math.round(h.heading), h.screen, d.you, d.msg, d.status, d.enemies, d.mates]);
              if (!window.__ref) { window.__ref = u; window.__sig = sig; return [true, true, sig]; }
              return [u === window.__ref, sig === window.__sig, sig]; }"""
            first = await pg.evaluate(SAME, st)
            GEST = """(a) => { const cv = document.getElementById('hud'), o = (x, y) => ({ pointerType: a.type, clientX: x, clientY: y, bubbles: true, pointerId: 7, isPrimary: true });
              cv.dispatchEvent(new PointerEvent('pointerdown', o(300, 300))); cv.dispatchEvent(new PointerEvent('pointermove', o(300 + a.dx / 2, 300 + a.dy / 2)));
              cv.dispatchEvent(new PointerEvent('pointerup', o(300 + a.dx, 300 + a.dy))); cv.dispatchEvent(new MouseEvent('click', { clientX: 300 + a.dx, clientY: 300 + a.dy, bubbles: true })); }"""
            bad = []
            for key in ('ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Space', 'Escape', 'Tab', 'a', '1', 'Backspace'):
                await pg.keyboard.press(key); r = await pg.evaluate(SAME, st)
                if not (r[0] and r[1]): bad.append((key, r[2]))
            check('map up: no key of the band changes anything (11 keys; the picture stays the same to the pixel)', not bad and 'full' in first[2], bad or first[2])
            bad = []
            for typ in ('touch', 'mouse', 'pen'):
                for dx, dy in ((0, 0), (0, -120), (0, 120), (-120, 0), (120, 0)):
                    await pg.evaluate(GEST, dict(type=typ, dx=dx, dy=dy)); r = await pg.evaluate(SAME, st)
                    if not (r[0] and r[1]): bad.append((typ, dx, dy, r[2]))
            await pg.mouse.click(300, 300); await pg.mouse.wheel(0, 300); await pg.mouse.dblclick(200, 400)
            r = await pg.evaluate(SAME, st)
            check('map up: no tap, swipe, click or wheel on the lens changes anything (touch, mouse and pen)', not bad and r[0] and r[1], bad or r[2])
            eaten = await pg.evaluate("['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].map(k => !document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })))")
            check('map up: the band\'s keys are swallowed, so the browser does nothing with them either', all(eaten), eaten)
            await pg.go_back(); await pg.wait_for_timeout(300)
            check('map up: the system Back action is the way out', await pg.evaluate("__hud().screen") == 'start')
            await pg.context.close()
            ctx = await lens_context(b, width=390, height=844, touch=True)
            pg = await ctx.new_page(); watch(pg, errors, 'hands-phone'); await pg.goto(BASE + PAGE); await pg.wait_for_selector('#goDemo')
            await pg.tap('#goDemo'); await pg.wait_for_timeout(500)
            mid = await pg.evaluate("(() => { const r = document.getElementById('hud').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
            s0 = await pg.evaluate("(() => { const h = __hud(); return [h.view, h.calStep, h.heading, h.screen, h.dbg.you]; })()")
            await pg.touchscreen.tap(mid[0], mid[1]); await pg.touchscreen.tap(mid[0] - 60, mid[1] + 90)
            for dx, dy in ((0, -90), (0, 90), (90, 5), (-90, 0)): await pg.evaluate(GEST, dict(type='touch', dx=dx, dy=dy))
            await pg.wait_for_timeout(250)
            s1 = await pg.evaluate("(() => { const h = __hud(); return [h.view, h.calStep, h.heading, h.screen, h.dbg.you]; })()"); d = await pg.evaluate(DBG)
            check('phone: taps and swipes on the lens do nothing (its controls are in the bar under the lens)', s0 == s1 and s1[0] == 'full' and 'TAP TO SET' not in (d['msg'] or '') and d['msg'] != 'HEADING ALIGNED', (s0, s1, d['msg']))
            await ctx.close()

        # ------------------------------------------------------------------ the map: the full field, their base up
        if 'demo' in want:
            pg = await demo()
            o = await pg.evaluate(SWEEP, dict(ks=list(range(100, 32000, 250)), headings=[0], fullEvery=7))
            rules('demo, full field, 128 moments', o)
            check('demo: every kind of message came up', all(any(m.startswith(x) for m in o['msgs']) for x in ['INCOMING', 'OPEN LANE', 'UAV', '# LEFT']), o['msgs'])
            names = await pg.evaluate("FIELD.SPOTS.map(s => s.name.toUpperCase().replace(/[0-9]/g, '#')).sort((a, b) => b.length - a.length)")     # as the sweep writes them
            def count_(t):
                for n_ in names: t = t.replace(n_, 'X')
                return len(t.replace('·', ' ').split())
            check('demo: every message on the lens is three words or fewer (a bunker name is one word)', all(count_(m) <= 3 for m in o['msgs']), [m for m in o['msgs'] if count_(m) > 3] or o['msgs'])
            check('the map is the full field; with no compass reading your own marker claims no direction', o['views'] == ['full'] and o['me'] == ['nocompass'], (o['views'], o['me']))
            at = await pg.evaluate("__hud.paintAt({ demoAt: 5000 }).meAt")
            ring = await pg.evaluate(PROBE, dict(shape='ring', x=at[0], y=at[1], r=16)); white = await pg.evaluate("(a) => { const d = document.getElementById('hud').getContext('2d').getImageData(Math.round(a[0]), Math.round(a[1]), 1, 1).data; return d[0] > 240 && d[1] > 240 && d[2] > 240; }", at)
            amber = await pg.evaluate("(a) => { const c = document.getElementById('hud').getContext('2d'); let n = 0; for (let i = 0; i < 72; i++) { const d = c.getImageData(Math.round(a[0] + 16 * Math.cos(i * Math.PI / 36)), Math.round(a[1] + 16 * Math.sin(i * Math.PI / 36)), 1, 1).data; if (d[0] > 200 && d[1] > 150 && d[2] < 90) n++; } return n; }", at)
            gap = await pg.evaluate(PROBE, dict(shape='ring', x=at[0], y=at[1], r=11))
            check('your marker with no compass, as drawn: a white dot inside an amber dashed ring (the same from every side: it claims no direction)', white and ring['gaps'] >= 6 and 0.3 < ring['on'] < 0.8 and amber >= 15 and gap['on'] < 0.1, (white, ring, amber, gap))
            o = await pg.evaluate(SWEEP, dict(ks=[600, 10100, 10500, 13100, 14100, 19100, 27100, 31900], headings=[0, 0, 0], fullEvery=2, anim=True))
            rules('demo, frames caught in the middle of an animation', o)
            await pg.evaluate("() => { try { localStorage.setItem('shud.view', 'tac'); } catch (e) {} }"); await pg.reload(); await pg.wait_for_selector('#goDemo'); await start(pg, '#goDemo')
            v = await pg.evaluate("(() => { const h = __hud(); return [h.view, h.dbg.me, h.calStep, h.compass]; })()")
            check('a ring view saved by an older version is ignored: full field, no compass step', v == ['full', 'nocompass', None, False], v)
            await pg.context.close()

        # ------------------------------------------------------------------ the parked ring view: only with ?view=ring
        if 'ring' in want:
            pg = await demo(ring=True)
            v = await pg.evaluate("(() => { const h = __hud(); return [h.view, h.dbg.me]; })()")
            check('?view=ring in the address opens the ring view (your marker is the arrow there)', v == ['tac', 'arrow'], v)
            ks = [600, 2500, 5000, 8000, 10500, 12500, 14500, 17000, 19500, 21500, 25000, 27500, 30500]
            o = await pg.evaluate(SWEEP, dict(ks=ks, headings=list(range(0, 360, 3)), fullEvery=7))
            rules('ring view, demo, 13 moments x 120 headings', o)
            check('ring view, demo: every kind of message came up', all(any(m.startswith(x) for m in o['msgs']) for x in ['INCOMING', 'OPEN LANE', 'UAV', '# LEFT']), o['msgs'])
            await pg.context.close(); pg = await demo(ring=True)                                          # fresh page: no message left over
            idle = await pg.evaluate(SWEEP, dict(ks=[5000], headings=list(range(0, 360)), fullEvery=50))
            check('ring view, quiet moment: all four side labels are on the ring at %d of 360 headings (a label gives way only to another word)' % (360 - idle['hidden']), idle['hidden'] <= 40)
            await pg.context.close()

        if 'picker' in want:
            pg = await demo(ring=True)
            await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(200)
            names = set()
            for i in range(18):
                o = await pg.evaluate(SWEEP, dict(ks=[5000], headings=[0, 120, 250], fullEvery=2))
                names.update(o['msgs']); await pg.keyboard.press('ArrowRight')
                if o['marginLit'] or o['outside'] or o['overlaps'] or o['minSize'] < 20: break
            rules('bunker picker (ring view)', o)
            check('bunker picker (ring view): names the bunker and how to set it', len(names) >= 10 and all(n.endswith(' · TAP') for n in names), len(names))
            await pg.keyboard.press('Enter'); await pg.wait_for_timeout(150)
            d = await pg.evaluate(DBG); check('bunker picker (ring view): confirms with YOU · name', (d['msg'] or '').startswith('YOU · '), d['msg'])
            await pg.context.close()

        if 'fonts' in want:
            HOOK = """(() => { const o = CanvasRenderingContext2D.prototype.fillText; window.__fonts = {};
              CanvasRenderingContext2D.prototype.fillText = function () { window.__fonts[this.font] = 1; return o.apply(this, arguments); }; })();"""
            fonts = set()
            for ring in (False, True):
                pg = await hud_page(b, url('t4font', ring), errors, init=HOOK); await start(pg, '#goDemo')
                await pg.evaluate(SWEEP, dict(ks=[600, 5000, 10500, 14500, 19500, 25000, 27500], headings=[0, 90, 200], fullEvery=99))
                await pg.evaluate("__hud.hear('snake fifty')"); await pg.evaluate("__hud.hear('jarvis who is left')"); await pg.wait_for_timeout(300)
                if ring: await pg.keyboard.press('ArrowDown'); await pg.evaluate(SWEEP, dict(ks=[5000], headings=[0], fullEvery=99))
                fonts.update(await pg.evaluate('Object.keys(window.__fonts)')); await pg.context.close()
            pg = await hud_page(b, url('t4font2'), errors, init=HOOK); await start(pg, '#go-sunol'); await pg.wait_for_timeout(600)       # the lens note, then NO SIGNAL
            await pg.evaluate("__hud.paintAt({})"); fonts.update(await pg.evaluate('Object.keys(window.__fonts)')); await pg.context.close()
            parsed = [(int(re.search(r'(\d+)px', f).group(1)), f.split(' ')[0]) for f in fonts]
            check('drawn text as the browser saw it: all bold, all 20 px or larger', bool(parsed) and all(px >= 20 and w in ('700', 'bold') for px, w in parsed), sorted(set(parsed)))

        # ------------------------------------------------------------------ a phone: the lens shrinks, the bar goes under it
        if 'phone' in want:
            BOX = "(() => { const r = document.getElementById('root').getBoundingClientRect(), b = document.getElementById('bar'), q = b.getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight, getComputedStyle(b).display !== 'none', q.left, q.top, q.width, q.height]; })()"
            ctx = await lens_context(b, width=390, height=844, touch=True)
            pg = await ctx.new_page(); watch(pg, errors, 'phone')
            await pg.goto(BASE + PAGE); await pg.wait_for_selector('#goDemo'); await pg.wait_for_timeout(300)
            r = await pg.evaluate(BOX)
            check('phone (390 x 844): the whole lens is shrunk to the width of the screen, at the top', abs(r[2] - r[4]) < 1 and abs(r[3] - r[4]) < 1 and abs(r[0]) < 0.5 and abs(r[1]) < 0.5, [round(v, 1) for v in r[:6]])
            sc = await pg.evaluate("(() => { const b = document.getElementById('bar'); return [b.scrollHeight, b.clientHeight]; })()")
            check('phone (item 10): the controls sit right under the lens, as wide as it, filling the screen below it; on 390 x 844 all of them fit without scrolling',
                  r[6] and abs(r[7] - r[0]) < 1 and abs(r[8] - (r[1] + r[3])) < 1 and abs(r[9] - r[2]) < 1 and abs(r[8] + r[10] - r[5]) < 1 and sc[0] <= sc[1] + 1, ([round(v, 1) for v in r[7:]], sc))
            await pg.set_viewport_size({'width': 844, 'height': 390}); await pg.wait_for_timeout(200)
            r2 = await pg.evaluate(BOX)
            check('phone turned sideways: still the whole lens, centred, and no bar', abs(r2[3] - r2[5]) < 1 and abs(r2[1]) < 0.5 and abs(r2[0] - (r2[4] - r2[2]) / 2) < 0.5 and not r2[6], [round(v, 1) for v in r2[:6]] + [r2[6]])
            await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(200)
            await pg.tap('#goDemo'); await pg.wait_for_timeout(400)
            o = await pg.evaluate(SWEEP, dict(ks=[600, 5000, 10500, 19500], headings=[0, 100, 215], fullEvery=3)); rules('phone, lens drawn at full size inside', o)
            await ctx.close()
            pg = await demo()
            tr = await pg.evaluate("[document.getElementById('root').style.transform, getComputedStyle(document.getElementById('bar')).display]")
            check('lens-size screen (600 x 600): nothing is scaled and there is no bar', tr == ['', 'none'], tr)
            await pg.context.close()

        if 'bar' in want:
            seen = []
            pg = await hud_page(b, PAGE, errors)
            for w, h, exp in ((600, 600, False), (600, 749, False), (600, 750, True), (390, 844, True), (844, 390, False), (360, 640, True), (412, 915, True), (1280, 800, True), (1280, 720, False), (500, 500, False)):
                await pg.set_viewport_size({'width': w, 'height': h}); await pg.wait_for_timeout(120)
                got = await pg.evaluate("getComputedStyle(document.getElementById('bar')).display !== 'none'")
                if got != exp: seen.append((w, h, got))
            check('the phone controls appear only when the screen is at least 150 px taller than the lens (10 screen sizes; never at 600 x 600)', not seen, seen)
            await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(150)
            dis = await pg.evaluate("[document.getElementById('say').disabled, document.getElementById('send').disabled, document.getElementById('talk').disabled, document.getElementById('say').placeholder, document.getElementById('talkS').textContent]")
            check('controls on the start screen: nothing to type into or hold yet (HOLD TO TALK says pick a field first); the box reads "Type a callout…"', dis[:3] == [True, True, True] and dis[3] == 'Type a callout…' and dis[4] == 'pick a field first', dis)
            await pg.click('#goDemo'); await pg.wait_for_timeout(500)
            st0 = await pg.evaluate("[__sr.starts, __hud().mic.want, __hud().ptt, __hud().dbg.statusNow, __hud().dbg.micDown]")
            UI = """() => { const q = (s) => document.querySelector(s), cs = (e) => getComputedStyle(e), r = (e) => e.getBoundingClientRect();
              const chips = [...document.querySelectorAll('#chips .chip')].map(c => [c.lastChild.textContent, cs(c).fontSize, cs(c).fontWeight, Math.round(r(c).height), cs(c).borderTopWidth, c.className]);
              const t = q('#talk'), bar = q('#bar');
              return { chips, talk: [q('#talkT').textContent, q('#talkS').textContent, cs(q('#talkT')).fontSize, cs(q('#talkT')).fontWeight, Math.round(r(t).height), Math.round(r(t).width), Math.round(bar.clientWidth - 32), cs(t).borderTopWidth, cs(t).borderTopColor, t.disabled],
                lines: [...document.querySelectorAll('#bar .ln')].map(l => cs(l).fontSize), sub: cs(q('#talkS')).fontSize,
                pair: [...document.querySelectorAll('.pair2 button')].map(b => [b.textContent, Math.round(r(b).height), b.disabled, cs(b).fontSize, cs(b).fontWeight]),
                type: [Math.round(r(q('#say')).height), Math.round(r(q('#send')).height)], order: [...bar.children].map(e => e.id || e.className) }; }"""
            ui = await pg.evaluate(UI)
            check('phone controls (item 10): a strip of chips at 16 px bold, 36 px tall, 2 px edges: who has Jarvis\'s voice (VOICE · PHONE), the link (DEMO: no link) and the microphone (MIC OK)',
                  [c[0] for c in ui['chips']] == ['VOICE · PHONE', 'DEMO', 'MIC OK'] and all(c[1] == '16px' and c[2] == '700' and c[3] == 36 and c[4] == '2px' for c in ui['chips']), ui['chips'])
            check('phone controls (item 10): one HOLD TO TALK button, full width x 116 px, 26 px bold, a 3 px #00D8FF edge (every word on it 16 px or more); Heard and Jarvis at 16 px; SWITCH SIDES and NEW POINT 56 px; the type box and Send last, 52 px',
                  ui['talk'][:4] == ['HOLD TO TALK', 'let go to send', '26px', '700'] and ui['talk'][4] == 116 and ui['talk'][5] == ui['talk'][6] and ui['talk'][7:] == ['3px', 'rgb(0, 216, 255)', False] and ui['sub'] == '16px'
                  and ui['lines'] == ['16px', '16px'] and [x[1] for x in ui['pair']] == [56, 56] and all(x[3] == '16px' and x[4] == '700' for x in ui['pair']) and ui['type'] == [52, 52]
                  and ui['order'] == ['chips', 'ln', 'ln', 'talk', 'pair2', 'sayForm'], ui)
            check('push to talk (item 10): on the phone the microphone is not listening until the button is held, and the lens does not call that NO MIC', st0[0] == 0 and st0[1] is False and st0[2] == {'on': True, 'held': False} and st0[3] == 'DEMO' and st0[4] is False, st0)
            tb = await pg.evaluate("(() => { const r = document.getElementById('talk').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
            await pg.wait_for_function(QUIET, timeout=12000)
            c0 = len(await pg.evaluate("__hud().dbg.marks.filter(m => m.kind === 'call')"))
            await pg.mouse.move(tb[0], tb[1]); await pg.mouse.down(); await pg.wait_for_timeout(200)
            held = await pg.evaluate("[__sr.live !== null, __hud().mic.state, __hud().ptt.held, document.getElementById('talkT').textContent, document.getElementById('cMic').lastChild.textContent, document.getElementById('talk').className]")
            said = await pg.evaluate("__sr.say('dorito two')"); await pg.wait_for_timeout(250); d = await pg.evaluate(DBG)
            c1 = len([m for m in d['marks'] if m['kind'] == 'call'])
            await pg.mouse.up(); await pg.wait_for_timeout(250)
            let_go = await pg.evaluate("[__sr.live === null, __hud().mic.state, __hud().mic.want, __hud().ptt.held, document.getElementById('talkT').textContent, document.getElementById('cMic').lastChild.textContent]")
            check('hold to talk: held, the phone listens (LISTENING, MIC ON); what is said is acted on at once; let go, it stops listening (HOLD TO TALK, MIC OK)',
                  held == [True, 'on', True, 'LISTENING', 'MIC ON', 'on'] and said is True and c1 == c0 + 1 and d['msg'] == 'ENEMY · THEIR D2' and let_go == [True, 'off', False, False, 'HOLD TO TALK', 'MIC OK'], (held, said, c0, c1, d['msg'], let_go))
            await pg.wait_for_function(QUIET, timeout=12000)
            await pg.click('#say'); await pg.keyboard.type('snake fifty'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
            d = await pg.evaluate(DBG); bar = await pg.evaluate("[document.getElementById('heard').textContent, document.getElementById('said').textContent, document.getElementById('say').value, __hud().view]")
            check('typing a callout and pressing Enter marks the enemy (same path as the microphone)', any(m['kind'] == 'call' for m in d['marks']) and d['msg'] == 'ENEMY · THEIR S50' and bar[0] == 'snake fifty' and bar[2] == '', (d['msg'], bar))
            await pg.wait_for_function("document.getElementById('said').textContent.includes('snake fifty')", timeout=6000)
            await pg.fill('#say', 'jarvis count'); await pg.click('#send'); await pg.wait_for_timeout(300)
            d2 = await pg.evaluate(DBG); bar2 = await pg.evaluate("[document.getElementById('heard').textContent, document.getElementById('say').value]")
            check('the Send button does the same; "Heard" and "Jarvis" each show the last line', bar2 == ['jarvis count', ''] and bool(d2['count']) and (d2['msg'] or '').replace(' ', '').endswith(d2['count'].upper()), (d2['msg'], d2['count'], bar2))
            await pg.wait_for_function("__tts.busy === true", timeout=6000); c0 = len(await pg.evaluate("__hud().dbg.marks.filter(m => m.kind === 'call')"))
            await pg.fill('#say', 'dorito three'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(250)
            d3 = await pg.evaluate(DBG); tr3 = await pg.evaluate("Object.values(__hud().track.enemies).filter(e => e.spot === 'their D3').map(e => e.src)")
            check('typing works while Jarvis is speaking (only the microphone waits for him): marked (Jarvis keeps it) and confirmed', tr3 == ['call'] and d3['msg'] == 'ENEMY · THEIR D3', (c0, tr3, d3['msg']))
            await pg.wait_for_function(QUIET, timeout=12000)
            before = await pg.evaluate("[__hud().dbg.marks.length, __tts.spoken.length]")
            await pg.fill('#say', 'what a lovely day'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
            after = await pg.evaluate("[__hud().dbg.marks.length, __tts.spoken.length]"); bar3 = await pg.evaluate("document.getElementById('heard').textContent")
            check('junk typed in does nothing on the lens; the controls show it was heard and not acted on', before == after and 'what a lovely day' in bar3 and 'no action' in bar3, (before, after, bar3))
            # the between-points buttons: in the middle of the demo's point SWITCH SIDES does nothing; NEW POINT works at any time
            pb = await pg.evaluate("[document.getElementById('sideBtn').disabled, document.getElementById('pointBtn').disabled, __hud().side]")
            await pg.wait_for_function(QUIET, timeout=12000); await pg.click('#pointBtn'); await pg.wait_for_timeout(250); d = await pg.evaluate(DBG)
            check('SWITCH SIDES is off during a point (a point is on in the demo); NEW POINT works at any time: the lens says NEW POINT and you are back on your base',
                  pb == [True, False, 'left'] and d['msg'] == 'NEW POINT' and d['at'] == 'BASE', (pb, d['msg'], d['at']))
            keys = await pg.evaluate("(() => { document.getElementById('say').focus(); const v0 = __hud().view; return [v0]; })()")
            await pg.keyboard.type('d2'); val = await pg.evaluate("document.getElementById('say').value")
            check('keys typed in the box go to the box, not to the lens', val == 'd2', val)
            await pg.context.close()
            # live, between points: SWITCH SIDES turns the map like a swipe; the strip says the link is up
            ctx = await lens_context(b, width=390, height=844, touch=True); pg = await ctx.new_page(); watch(pg, errors, 'bar-live')
            await pg.goto(BASE + url('t4barlive')); await pg.wait_for_selector('#goDemo'); await pg.tap('#go-maui'); await pg.wait_for_timeout(3200)
            lv = await pg.evaluate("[document.getElementById('cLink').lastChild.textContent, document.getElementById('sideBtn').disabled, __hud().between]")
            await pg.wait_for_function(QUIET, timeout=12000); await pg.tap('#sideBtn'); await pg.wait_for_timeout(300)
            fl = await pg.evaluate("[__hud().side, __hud().dbg.msg, localStorage.getItem('shud.side.maui')]")
            await pg.wait_for_function("__tts.spoken.includes('Snake on your right.')", timeout=8000)
            check('live, between points: the strip says LINK OK; SWITCH SIDES turns the map as a swipe would (SNAKE ON RIGHT, said, kept for the field)',
                  lv == ['LINK OK', False, True] and fl == ['right', 'SNAKE ON RIGHT', 'R'], (lv, fl))
            await ctx.close()

        # ------------------------------------------------------------------ the lens budget and the marks
        if 'caps' in want:
            pg = await live('t4caps')
            body = await pg.evaluate("""() => { const t = Date.now(), P = [];
              for (let i = 1; i <= 7; i++) P.push({ id: 'e' + i, team: 'them', x: -50 + i * 13, y: -50 + (i % 3) * 9, seenAt: t + 60000 - i * 1000 });
              for (let i = 1; i <= 7; i++) P.push({ id: 't' + i, team: 'us', x: -50 + i * 13, y: 30 + (i % 3) * 9, seenAt: t + 60000 });
              P.push({ id: 't8', team: 'us', x: 0, y: 55, out: true, outAt: t + 60000 });
              P[6].seenAt = t - 6000;
              const spots = FIELD.SPOTS.filter(s => s.side === 'us' && !P.slice(0, 7).some(e => FIELD.laneOpen(e.x, e.y, s.x, s.y)));     // a bunker no enemy has a lane on
              return { state: { alive: { us: 7, them: 7 }, me: { x: spots[0].x, y: spots[0].y, spot: spots[0].name }, players: P, shot: { id: 'e7', at: t + 60000 } } }; }""")
            await pg.evaluate(POST, dict(room='t4caps', body=body)); await pg.wait_for_timeout(500)
            d = await pg.evaluate(DBG); e = [x[0] for x in d['e']]; m = [x[0] for x in d['m']]
            check('live, 7 enemies and 8 teammates sent: 5 and 4 drawn (a team is five: with you, five blue)', len(e) == 5 and len(m) == 4, (e, m))
            check('live: the shooter is always one of the five, then the freshest', e[0] == 'e7' and e[1:] == ['e1', 'e2', 'e3', 'e4'], e)
            check('live: a teammate who is out never pushes out one who is in', 't8' not in m, m)
            o = await pg.evaluate(SWEEP, dict(ks=[0], headings=[0, 0, 0, 0], fullEvery=2, pre=None)); rules('live, crowded field', o)
            await pg.context.close()
            pg = await live('t4capsr', ring=True)
            await pg.evaluate(POST, dict(room='t4capsr', body=body)); await pg.wait_for_timeout(500)
            o = await pg.evaluate(SWEEP, dict(ks=[0], headings=list(range(0, 360, 5)), fullEvery=9, pre=None)); rules('ring view, live, crowded field, 72 headings', o)
            await pg.context.close()

        if 'marks' in want:
            pg = await live('t4marks')
            body = await pg.evaluate("""() => { const t = Date.now(); return { state: { alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'now', team: 'them', x: 41, y: -54.5, seenAt: t + 60000 },
              { id: 'last', team: 'them', x: 16, y: -44.5, seenAt: t - 3000 },
              { id: 'old', team: 'them', x: -18, y: -38.5, seenAt: t - 11000 },
              { id: 'xnew', team: 'them', x: -40, y: -20, out: true, outAt: t - 2000 },
              { id: 'xold', team: 'them', x: -40, y: -40, out: true, outAt: t - 12000 },
              { id: 'xnotime', team: 'them', x: -20, y: -55, out: true },
              { id: 'mnow', team: 'us', x: -18, y: 39, seenAt: t + 60000 },
              { id: 'mlast', team: 'us', x: 0, y: 62, seenAt: t - 4000 },
              { id: 'mold', team: 'us', x: -51.5, y: 27, seenAt: t - 13000 } ] } }; }""")
            await pg.evaluate(POST, dict(room='t4marks', body=body)); await pg.wait_for_timeout(400)
            d = await pg.evaluate(DBG); e = dict(d['e']); m = dict(d['m']); mk = {x['id']: x for x in d['marks']}
            check('marks: seen now = solid, last seen = hollow with its age', e.get('now') == 'now' and e.get('last') == 'last' and '3s' in d['ages'], (d['e'], d['ages']))
            pn = await pg.evaluate(PROBE, dict(shape='diamond', x=mk['now']['x'], y=mk['now']['y'], r=7)); pl = await pg.evaluate(PROBE, dict(shape='diamond', x=mk['last']['x'], y=mk['last']['y'], r=E_RING))
            check('marks, as drawn: the solid one is lit through; the hollow one is an unbroken outline around a dark centre', pn['centre'] and pn['on'] > 0.95 and not pl['centre'] and pl['gaps'] == 0 and pl['on'] > 0.95, (pn, pl))
            check('marks: older than 10 s is not drawn', 'old' not in e and 'mold' not in m, (d['e'], d['m']))
            check('marks: an X shows for 10 s after the elimination, and never without a time', e.get('xnew') == 'x' and 'xold' not in e and 'xnotime' not in e, d['e'])
            check('marks: teammates follow the same rule', m.get('mnow') == 'now' and m.get('mlast') == 'last' and '4s' in d['ages'], (d['m'], d['ages']))
            check('marks: the side label counts only enemies known now (DORITO 1; the 11 s old one on the snake side is not counted)', 'DORITO 1' in d['rim'] + d['hidden'] and 'SNAKE' in d['rim'] + d['hidden'], (d['rim'], d['hidden']))
            sz = [await pg.evaluate(SIZE)]
            await pg.context.close(); pg = await live('t4marks2', field='sunol'); sz.append(await pg.evaluate(SIZE))
            check('enemy marks (seen now, last seen, called) are small and clear, like a UAV dot: 20 to 32 px across in red, on both fields\' scales (colour, not size, tells them from the grey-blue bunkers)', marks_small(sz), sz)
            # big marks overlap: a live enemy is drawn whole whatever is drawn next to it
            far = {'x': -40, 'y': 50, 'spot': ''}; KR = 13            # a seen-now mark: solid, 12 out
            k1 = await pg.evaluate(KEPT, dict(r=KR, heading=0, me=far, fresh={'id': 'f', 'x': 10, 'y': -30}, others=[{'id': 'o', 'x': 17, 'y': -30, 'age': 4000}, {'id': 'c', 'x': 5, 'y': -25, 'age': 0, 'src': 'call'}]))
            k2 = await pg.evaluate(KEPT, dict(r=KR, heading=0, me=far, fresh={'id': 'f', 'x': 10, 'y': -30}, others=[{'id': 'o1', 'x': 16, 'y': -30, 'age': 3000}, {'id': 'o2', 'x': 4, 'y': -30, 'age': 5000}, {'id': 'o3', 'x': 10, 'y': -36, 'age': 7000}]))
            k3 = await pg.evaluate(KEPT, dict(r=KR, heading=0, meA=far, me={'x': 16, 'y': -24, 'spot': ''}, fresh={'id': 'f', 'x': 10, 'y': -30}, others=[]))
            check('overlapping marks: a live enemy is drawn whole and on top: beside an older and a called mark 5 to 7 ft away; in a cluster of three older ones and their age tags; with you 8 ft away (every lit pixel of it stays)',
                  all(k['kept'] >= 0.98 and k['lit'] > 180 for k in (k1, k2, k3)) and [x[0] for x in k1['e']] == ['f', 'c', 'o'], [(k['kept'], k['lit'], k['tags']) for k in (k1, k2, k3)])
            await pg.context.close(); pg = await live('t4marks3')
            await pg.evaluate(POST, dict(room='t4marks3', body=body)); await pg.wait_for_timeout(8600 + 400)
            d = await pg.evaluate(DBG); e = dict(d['e'])
            check('marks: 9 s later the 3 s old sighting and the X have both gone', 'last' not in e and 'xnew' not in e and e.get('now') == 'now', d['e'])
            # marks as close as bunkers get (10 ft): a column of three up the snake with one beside the middle one, and a row of three
            CROWD = """(P) => { const d = __hud.paintAt({ state: { me: { x: 46, y: 35, spot: 'D2' }, players: P } }), c2 = document.getElementById('hud').getContext('2d');
              const tags = d.words.filter(w => w.role === 'age').map(w => w.box), hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], bad = [];
              for (const m of d.marks) for (const b of tags) if (hit([m.x - 9, m.y - 9, m.x + 9, m.y + 9], b)) bad.push(['age on mark', m.id]);
              for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) if (hit(tags[i], tags[j])) bad.push(['age on age', i, j]);
              const ink = d.marks.map(m => { const px = c2.getImageData(Math.round(m.x) - 12, Math.round(m.y) - 12, 25, 25).data; let n = 0; for (let k = 0; k < px.length; k += 4) if (px[k] + px[k + 1] + px[k + 2] > 150) n++; return n; });
              return { n: d.marks.length, tags: tags.length, bad, ink, bare: d.marks.filter(m => m.bare).length }; }"""
            near = await pg.evaluate("""() => { const t = __hud.now(), P = [];
              [[-51.5, -24], [-51.5, -14], [-51.5, -4], [-41.5, -14]].forEach((q, i) => P.push({ id: 'e' + i, team: 'them', x: q[0], y: q[1], seenAt: i === 3 ? t + 600000 : t - 2000 - i * 1000, src: i === 0 ? 'call' : 'spot' }));
              [[-10, 40], [0, 40], [10, 40]].forEach((q, i) => P.push({ id: 'm' + i, team: 'us', x: q[0], y: q[1], seenAt: t - 3000 - i * 1000 }));
              return P; }""")
            c1 = await pg.evaluate(CROWD, near)
            check('marks 10 ft apart, with ages: every age is beside its own mark, none sits on a mark or on another age', c1['n'] == 7 and c1['tags'] == 6 and not c1['bad'] and c1['bare'] == 0 and min(c1['ink']) >= 40, c1)
            bunch = await pg.evaluate("""() => { const t = __hud.now(), P = [];
              [[-6, -30], [2, -30], [10, -30], [-2, -24]].forEach((q, i) => P.push({ id: 'e' + i, team: 'them', x: q[0], y: q[1], seenAt: i === 1 ? t + 600000 : t - 2000 - i * 1000, src: i === 3 ? 'call' : 'spot' }));
              [[-6, -18], [2, -18], [10, -18], [6, -24]].forEach((q, i) => P.push({ id: 'm' + i, team: 'us', x: q[0], y: q[1], seenAt: i === 1 ? t + 600000 : t - 3000 - i * 1000 }));
              return P; }""")
            c2 = await pg.evaluate(CROWD, bunch)
            check('eight marks in one bunch 8 ft apart (closer than players get): every age is still there and no mark is wiped by one', c2['n'] == 8 and c2['tags'] == 6 and min(c2['ink']) >= 40, c2)
            await pg.context.close()

        # Marks reported by voice: a broken outline and an age from the first frame. Heard, never "seen".
        if 'called' in want:
            pg = await live('t4called')
            CALLED = """(o) => { const t = Date.now() + (o.skew || 0); return { alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'c1', team: 'them', x: -30, y: -30, spot: '', seenAt: t - (o.age || 0), src: 'call' },
              { id: 's1', team: 'them', x: -8, y: -30, spot: '', seenAt: t - 3000, src: 'spot' },
              { id: 'k1', team: 'them', x: 14, y: -30, spot: '', seenAt: t + 600000, src: 'cam' },
              { id: 'c2', team: 'us', x: -30, y: -8, seenAt: t - (o.age || 0), src: 'call' },
              { id: 's2', team: 'us', x: -8, y: -8, seenAt: t - 3000 } ] }; }"""
            st = await pg.evaluate(CALLED, dict(age=0))
            d = await pg.evaluate("(st) => { const d = __hud.paintAt({ state: st }); return { e: d.enemies, m: d.mates, marks: d.marks, ages: d.words.filter(w => w.role === 'age').map(w => w.t) }; }", st)
            e = dict(d['e']); m = dict(d['m']); mk = {x['id']: x for x in d['marks']}
            check('called marks: both teams are drawn as "call", with an age from the first frame (0s)', e == {'c1': 'call', 's1': 'last', 'k1': 'now'} and m == {'c2': 'call', 's2': 'last'} and mk['c1']['tag'] == '0s' and mk['c2']['tag'] == '0s' and d['ages'].count('0s') == 2, (d['e'], d['m'], d['ages']))
            pe = await pg.evaluate(PROBE, dict(shape='diamond', x=mk['c1']['x'], y=mk['c1']['y'], r=E_CALL)); pm = await pg.evaluate(PROBE, dict(shape='ring', x=mk['c2']['x'], y=mk['c2']['y'], r=8))
            he = await pg.evaluate(PROBE, dict(shape='diamond', x=mk['s1']['x'], y=mk['s1']['y'], r=E_RING)); hm = await pg.evaluate(PROBE, dict(shape='ring', x=mk['s2']['x'], y=mk['s2']['y'], r=7))
            check('called marks, as drawn: a broken outline (4 gaps) around a dark centre; a last-seen mark has none',
                  pe['gaps'] == 4 and pm['gaps'] == 4 and not pe['centre'] and not pm['centre'] and he['gaps'] == 0 and hm['gaps'] == 0 and 0.3 < pe['on'] < 0.9 and 0.3 < pm['on'] < 0.9, (pe, pm, he, hm))
            st = await pg.evaluate(CALLED, dict(age=9500))
            d = await pg.evaluate("(st) => { const d = __hud.paintAt({ state: st }); return { e: d.enemies, marks: d.marks }; }", st); mk = {x['id']: x for x in d['marks']}
            st2 = await pg.evaluate(CALLED, dict(age=10200))
            d2 = await pg.evaluate("(st) => { const d = __hud.paintAt({ state: st }); return { e: d.enemies, m: d.mates }; }", st2)
            check('called marks follow the 10 s rule: still whole at 9.5 s (nothing fades out), gone at 10.2 s', mk['c1']['kind'] == 'call' and mk['c1']['tag'] in ('9s', '10s') and mk['c1']['a'] == 1 and 'c1' not in dict(d2['e']) and 'c2' not in dict(d2['m']), (mk['c1'], d2))
            many = await pg.evaluate("""() => { const t = Date.now(), P = []; for (let i = 0; i < 6; i++) { P.push({ id: 'ce' + i, team: 'them', x: -50 + i * 18, y: -40, seenAt: t - i * 500, src: 'call' }); P.push({ id: 'cm' + i, team: 'us', x: -50 + i * 18, y: 40, seenAt: t - i * 500, src: 'call' }); }
              const d = __hud.paintAt({ state: { players: P } }); return [d.enemies.length, d.mates.length, d.enemies.every(x => x[1] === 'call')]; }""")
            check('called marks follow the 5 + 4 rule: 6 and 6 called, 5 and 4 drawn', many == [5, 4, True], many)
            fire = await pg.evaluate("""() => { const t = Date.now() + 5; const d = __hud.paintAt({ state: { me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'c9', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t, src: 'call' }], shot: { id: 'c9', at: t } } });
              return [d.enemies, d.msg, d.marks[0].tag, d.lanes]; }""")
            check('a called shooter is still only heard: broken outline with its age, INCOMING on the row, a lane to you', fire[0] == [['c9', 'call']] and fire[1] == 'INCOMING · THEIR S2' and fire[2] == '0s' and fire[3] == 1, fire)
            guess = await pg.evaluate("""() => { const t = Date.now() + 5; const d = __hud.paintAt({ state: { me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'g1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t - 2000, src: 'call', approx: true }], shot: { id: 'g1', at: t } } });
              return [d.enemies, d.marks[0].tag, d.msg]; }""")
            check('a called mark that is only a guess at a side (approx) says so: a question mark on its age, and it is named as the side, not as a bunker', guess == [[['g1', 'call']], '2s?', 'INCOMING · THEIR SNAKE SIDE'], guess)
            seen = await pg.evaluate("""() => { const t = Date.now() + 5; const d = __hud.paintAt({ state: { players: [{ id: 'c9', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000, src: 'spot' }] } }); return d.enemies; }""")
            check('the same mark seen by the spotter afterwards is solid again (the newest source wins)', seen == [['c9', 'now']], seen)
            await pg.context.close()

        if 'facing' in want:
            shots = []
            for room, h in (('t4faceA', 0), ('t4faceB', 135)):
                pg = await live(room)
                body = await pg.evaluate("""(h) => { const t = Date.now(); return { state: { alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [
                  { id: 't1', team: 'us', x: -18, y: 39, h: h, seenAt: t + 600000 }, { id: 't2', team: 'us', x: 0, y: 62, h: -h, seenAt: t + 600000 } ] } }; }""", h)
                await pg.evaluate(POST, dict(room=room, body=body)); await pg.wait_for_timeout(400)
                shots.append(await pg.evaluate("() => { __hud.paintAt({ heading: 20 }); return document.getElementById('hud').toDataURL(); }"))
                d = await pg.evaluate(DBG); await pg.context.close()
            check('teammates carry no facing: two games that differ only in which way teammates face draw the same picture', shots[0] == shots[1] and len(d['m']) == 2, len(shots[0]))

        if 'skew' in want:
            for off in (-7000, 7000):
                room = 't4skew' + ('a' if off < 0 else 'b')
                perr = []
                pg = await hud_page(b, url(room), perr, init="(() => { const o = Date.now.bind(Date); Date.now = () => o() + (%d); })();" % off); await start(pg, '#go-maui')
                poster = await hud_page(b, url(room), errors)                       # a second device with a correct clock
                body = await poster.evaluate("""() => { const t = Date.now(); return { state: { alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' },
                  players: [{ id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t }, { id: 'e2', team: 'them', x: 16, y: -44.5, seenAt: t - 4000 }], shot: { id: 'e1', at: t } } }; }""")
                await poster.evaluate(POST, dict(room=room, body=body)); await pg.wait_for_timeout(900)
                d = await pg.evaluate(DBG); e = dict(d['e']); n = (await pg.evaluate('__hud()'))['paintErrors']
                # the shooter's ring, a shot x ms ago (a new shooter each time, so each is a new shot): on, off, on, off, on, off, then on until 3 s
                BL = """(xs) => { const out = []; xs.forEach((x, i) => { const t = __hud.now(), id = 'b' + i + 'r' + Math.floor(Math.random() * 1e6);
                  const d = __hud.paintAt({ state: { alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id, team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t - x }], shot: { id, at: t - x } } });
                  out.push(d.shot ? (d.shot.on ? 1 : 0) : -1); }); return out; }"""
                bl = await pg.evaluate(BL, [60, 250, 420, 580, 750, 920, 1100, 1600, 2900, 3150])
                check('glasses clock %+d s off the server: the shot draws, ages are right, nothing breaks; the shooter\'s ring blinks on the server\'s clock (on 0-167 ms, off, on, off, on, off, then on until the shot is over at 3 s)' % (off // 1000),
                      n == 0 and not perr and d['msg'] == 'INCOMING · THEIR S2' and e.get('e1') == 'now' and e.get('e2') == 'last' and d['ages'] and d['ages'][0] in ('4s', '5s') and bl == [1, 0, 1, 0, 1, 0, 1, 1, 1, -1], (n, perr[:1], d['msg'], d['e'], d['ages'], bl))
                await pg.context.close(); await poster.context.close()

        if 'fuzz' in want:
            for fview, ring in (('full field', False), ('ring view', True)):
              pg = await live('t4fuzz' + ('r' if ring else ''), ring=ring)
              r = await pg.evaluate("""(ring) => {
              let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
              const pick = (a) => a[Math.floor(rnd() * a.length)];
              const junk = [undefined, null, NaN, Infinity, -1, 0, 1e15, '', 'x', {}, [], true, '5', -Infinity];
              const num = (lo, hi) => rnd() < 0.12 ? pick(junk) : lo + rnd() * (hi - lo);
              const c2 = document.getElementById('hud').getContext('2d');
              const out = { n: 0, threw: [], margin: 0, maxE: 0, maxM: 0, minSize: 99, big: 0, leak: 0, leakAt: null };
              for (let i = 0; i < 600; i++) {
                const t = Date.now(), P = [], n = Math.floor(rnd() * 16);
                for (let j = 0; j < n; j++) {
                  const p = { id: rnd() < 0.1 ? pick(junk) : 'p' + j, team: pick(['us', 'them', 'them', 'x', undefined]), x: num(-90, 90), y: num(-110, 110), seenAt: rnd() < 0.5 ? t - rnd() * 14000 : num(t - 20000, t + 20000) };
                  if (rnd() < 0.3) p.spot = rnd() < 0.3 ? pick(junk) : pick(['their S50', 'D2', 'a very long bunker name that goes on']);
                  if (rnd() < 0.25) { p.out = rnd() < 0.8 ? true : pick(junk); p.outAt = num(t - 15000, t + 5000); }
                  if (rnd() < 0.3) p.src = pick(['call', 'spot', 'cam', 'call', 7, null]);
                  if (rnd() < 0.1) p.pinnedAt = num(t - 5000, t);
                  P.push(rnd() < 0.03 ? pick(junk) : p);
                }
                const st = rnd() < 0.04 ? pick(junk) : {
                  alive: rnd() < 0.15 ? pick(junk) : { us: num(0, 10), them: num(0, 10) },
                  point: rnd() < 0.3 ? pick(junk) : { startedAt: num(t - 300000, t + 5000), lengthSec: num(0, 300) },
                  me: rnd() < 0.2 ? pick(junk) : { x: num(-70, 70), y: num(-90, 90), spot: rnd() < 0.2 ? pick(junk) : 'D2' },
                  players: rnd() < 0.05 ? pick(junk) : P,
                  shot: rnd() < 0.3 ? { id: rnd() < 0.2 ? pick(junk) : 'p' + Math.floor(rnd() * 4), at: num(t - 4000, t + 4000) } : pick([null, undefined, {}]),
                  uavUntil: rnd() < 0.3 ? num(t - 5000, t + 9000) : 0 };
                let d;
                try { d = __hud.paintAt({ state: st, heading: Math.floor(rnd() * 360), spotter: rnd() < 0.8, voice: i % 5 === 0 }); }
                catch (err) { out.threw.push([i, String(err).slice(0, 90)]); continue; }
                if (d.error) { out.threw.push([i, 'HUD ERROR ' + d.error.slice(0, 80)]); continue; }
                out.n++;
                const strips = [c2.getImageData(0, 0, 600, 40).data, c2.getImageData(0, 560, 600, 40).data, c2.getImageData(0, 40, 40, 520).data, c2.getImageData(560, 40, 40, 520).data];
                for (const s of strips) for (let k = 0; k < s.length; k += 4) if (s[k] + s[k + 1] + s[k + 2] > 60) out.margin++;
                if (!ring && !d.noSignal) {                              // full field: the map keeps off the two rows of words (only the words are lit there)
                  const boxes = d.words.map(w => [w.box[0] - 3, w.box[1] - 3, w.box[2] + 3, w.box[3] + 3]).concat(d.hintArrows || []);
                  for (const band of [[40, 78], [530, 560]]) { const px = c2.getImageData(40, band[0], 520, band[1] - band[0]).data;
                    for (let y = band[0]; y < band[1]; y++) for (let x = 40; x < 560; x++) { const k = ((y - band[0]) * 520 + (x - 40)) * 4; if (px[k] + px[k + 1] + px[k + 2] <= 60) continue;
                      if (!boxes.some(b => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) { out.leak++; if (!out.leakAt) out.leakAt = [i, x, y]; } } }
                }
                out.maxE = Math.max(out.maxE, d.enemies.length); out.maxM = Math.max(out.maxM, d.mates.length);
                for (const w of d.words) { if (w.size < out.minSize) out.minSize = w.size; if (/NaN|undefined|null|Infinity|object|OBJECT|UNDEFINED|NAN/.test(w.t)) out.threw.push([i, 'bad text ' + w.t]); }
              }
              out.threw = out.threw.slice(0, 5); out.mod = __hud().modErrors; return out; }""", ring)
              check(fview + ', 600 random and malformed game states: every one paints, no junk text', r['n'] == 600 and not r['threw'], r['threw'] or '')
              check(fview + ', ...and still: nothing in the margin, words 20 px+, at most 5 and 4', r['margin'] == 0 and r['minSize'] >= 20 and r['maxE'] <= 5 and r['maxM'] <= 4, (r['margin'], r['minSize'], r['maxE'], r['maxM']))
              if not ring: check(fview + ', ...and the map never runs onto the rows of words above and below it (only the words are lit there)', r['leak'] == 0, (r['leak'], r['leakAt']))
              await pg.context.close()

        if 'fuzz' in want:
            pg = await live('t4junk')
            r = await pg.evaluate("""() => { const t = __hud.now(), c2 = document.getElementById('hud').getContext('2d'), out = {};
              const margin = () => { const d = c2.getImageData(0, 0, 600, 600).data; let n = 0; for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) { if (x >= 40 && x < 560 && y >= 40 && y < 560) continue; const i = (y * 600 + x) * 4; if (d[i] + d[i + 1] + d[i + 2] > 60) n++; } return n; };
              const me = { x: 46, y: 35, spot: 'D2' };
              let d = __hud.paintAt({ state: { me, players: [null, '', [], true].map((v, i) => ({ id: 'n' + i, team: 'them', x: v, y: v, seenAt: t })) } });
              out.nopos = [d.enemies.length, d.msg, d.error || null];
              const hang = 'gjpqy,;_()|Q@{}[]$' + String.fromCharCode(0x0E19, 0x1EC7, 0x00C5, 0x0416);
              d = __hud.paintAt({ state: { me: { x: 46, y: 35, spot: hang }, players: [{ id: 'h1', team: 'them', x: -51.5, y: -14, spot: hang, seenAt: t }], shot: { id: 'h1', at: t } } });
              const outside = (d) => d.words.filter(w => w.box[0] < 40 || w.box[1] < 40 || w.box[2] > 560 || w.box[3] > 560).map(w => w.t);
              out.hang = [margin(), d.msg, d.error || null]; out.hangOut = outside(d); d = __hud.paintAt({ state: { me: { x: 46, y: 35, spot: hang }, players: [] } }); out.hang.push(margin(), d.you); out.hangOut = out.hangOut.concat(outside(d));
              const long = 'W'.repeat(16000), t0 = performance.now();
              d = __hud.paintAt({ state: { me: { x: 46, y: 35, spot: long }, players: [{ id: 'l1', team: 'them', x: -51.5, y: -14, spot: long, seenAt: t }], shot: { id: 'l1', at: t } } });
              out.long = [Math.round(performance.now() - t0), margin(), (d.msg || '').length, d.error || null];
              __hud.paintAt({ state: { me, players: [{ id: 'far', team: 'them', x: 0, y: -30, seenAt: t }] } });
              d = __hud.paintAt({ state: { me, players: [{ id: 'far', team: 'them', x: 1e308, y: -1e308, seenAt: t }] }, anim: true }); out.far = [margin(), d.error || null, __hud().paintErrors];
              return out; }""")
            check('a mark with no position (null, "", [], true) is not drawn and raises nothing', r['nopos'] == [0, None, None], r['nopos'])
            check('a bunker name with letters that hang below the line (and any other odd character) lights nothing in the margin, and no word reaches into it', r['hang'][0] == 0 and r['hang'][3] == 0 and not r['hang'][2] and (r['hang'][1] or '').startswith('INCOMING · ') and not r['hangOut'], (r['hang'], r['hangOut']))
            check('a 16,000-letter bunker name does not hold the lens up (%d ms for the frame) and stays on the line' % r['long'][0], r['long'][0] < 250 and r['long'][1] == 0 and r['long'][2] <= 40 and not r['long'][3], r['long'])
            check('a mark that jumps to the end of the number line: no HUD ERROR, nothing in the margin', r['far'] == [0, None, 0], r['far'])
            await pg.context.close()

        if 'errorscreen' in want:
            pg = await demo()
            ST = "() => { try { const h = __hud(); return { err: h.dbg.error || null, roles: h.dbg.words.map(w => w.role), n: h.paintErrors }; } catch (e) { return { err: null, roles: [], n: -1, threw: String(e).slice(0, 120) }; } }"
            await pg.evaluate("() => { const P = CanvasRenderingContext2D.prototype; window.__arc = P.arc; let n = 0; P.arc = function () { if (++n % 3 === 0) throw new Error('planted fault'); return window.__arc.apply(this, arguments); }; }")
            await pg.wait_for_timeout(600)
            d = await pg.evaluate(ST); px = await pg.evaluate(PIXELS); cyan = await pg.evaluate(CYAN); mp = await pg.evaluate(MAPPX)
            check('a fault in the middle of a frame: the lens shows HUD ERROR alone, never a half-drawn map', bool(d['err']) and d['n'] > 5 and set(d['roles']) == {'error'} and cyan == 0 and mp == 0 and px['margin'] == 0 and px['big'] <= 20, (d, cyan, mp, px))
            await pg.evaluate("() => { CanvasRenderingContext2D.prototype.arc = window.__arc; }"); await pg.wait_for_timeout(400)
            d2 = await pg.evaluate(ST); mp = await pg.evaluate(MAPPX)
            check('fault gone: the whole map is back on the next frame', d2['err'] is None and 'count' in d2['roles'] and mp > 1500 and d2['n'] >= d['n'], (d2['err'], mp))
            await pg.context.close()

        # ------------------------------------------------------------------ nothing old shown as live
        if 'spotter' in want:
            pg = await live('t4spot')
            d = await pg.evaluate(DBG); hd = await pg.evaluate("__hud().dbg.hint")
            check('no spotter yet: no head count; you are on your base (between points: the row says which side the snake is on, the status NO SPOTTER is kept, not drawn)', d['count'] is None and d['status'] == 'NO SPOTTER' and d['you'] is None and hd == 'SNAKE LEFT' and d['msg'] is None and d['at'] == 'BASE', (d, hd))
            body = await pg.evaluate("() => ({ state: { alive: { us: 3, them: 2 }, me: { x: 46, y: 35, spot: 'D2' }, players: [] } })")
            await pg.evaluate(POST, dict(room='t4spot', body=body)); await pg.wait_for_timeout(1300)
            d = await pg.evaluate(DBG); check('spotter sends the game: LIVE, head count 3v2', d['status'] == 'LIVE' and d['count'] == '3v2' and d['you'] == 'YOU · D2', d)
            await pg.wait_for_timeout(6500)
            d = await pg.evaluate(DBG); check('spotter silent for 7 s: NO SPOTTER, head count hidden (the map stays)', d['status'] == 'NO SPOTTER' and d['count'] is None and d['noSignal'] is False, d)
            await pg.evaluate(POST, dict(room='t4spot', body=dict(ping=True))); await pg.wait_for_timeout(1500)
            d = await pg.evaluate(DBG); check('one "still here" from the spotter: LIVE and the head count are back', d['status'] == 'LIVE' and d['count'] == '3v2', d)
            await pg.context.close()

        if 'signal' in want:
            pg = await live('t4sig')
            body = await pg.evaluate("() => ({ state: { alive: { us: 3, them: 2 }, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: 41, y: -54.5, seenAt: Date.now() + 600000 }] } })")
            await pg.evaluate(POST, dict(room='t4sig', body=body)); await pg.wait_for_timeout(600)
            d = await pg.evaluate(DBG); check('link up: map with the enemy on it', d['noSignal'] is False and len(d['e']) == 1, d)
            server_stop(); t0 = time.time()
            await pg.wait_for_timeout(2000); d2 = await pg.evaluate(DBG)
            await pg.wait_for_timeout(2200); d = await pg.evaluate(DBG)
            lit = await pg.evaluate(PIXELS); cyan = await pg.evaluate(CYAN); mp = await pg.evaluate(MAPPX)
            check('link cut: still the map at 2.0 s, NO SIGNAL by 4.2 s', d2['noSignal'] is False and d['noSignal'] is True, (d2['noSignal'], d['noSignal']))
            check('NO SIGNAL shows no map at all: only its sign and its two lines of words', set(d['roles']) == {'nosignal'} and cyan == 0 and mp == 0 and lit['margin'] == 0 and lit['big'] <= 20 and not d['e'] and not d['m'], (d['roles'], cyan, mp, lit))
            await pg.wait_for_function(QUIET, timeout=12000); r = await pg.evaluate("__hud.hear('snake fifty')"); await pg.wait_for_timeout(200); d3 = await pg.evaluate(DBG)
            check('NO SIGNAL: a callout is not marked (and he is told so); still no map', r['parse']['kind'] == 'event' and 'No signal' in r['said'] and d3['noSignal'] is True and not d3['e'] and set(d3['roles']) == {'nosignal'}, (r['said'], d3['e'], d3['roles']))
            server_start(); await pg.wait_for_timeout(4200)
            d = await pg.evaluate(DBG); check('link back: the map returns by itself', d['noSignal'] is False, d)
            # a host that answers with an error page while the app restarts: the browser gives that link up for good
            gate = {'bad': True}
            async def error_page(route):
                if gate['bad']: await route.fulfill(status=502, content_type='text/html', body='<html><body>app is starting</body></html>')
                else: await route.continue_()
            await pg.context.route('**/events?room=*', error_page)
            server_stop(); await pg.wait_for_timeout(1500); server_start(); await pg.wait_for_timeout(6500)
            d1 = await pg.evaluate(DBG); gate['bad'] = False; await pg.wait_for_timeout(6000); d2 = await pg.evaluate(DBG)
            check('the link answered with an error page for a while (a host restarting): NO SIGNAL meanwhile, and the map still comes back afterwards', d1['noSignal'] is True and d2['noSignal'] is False, (d1['noSignal'], d2['noSignal']))
            await pg.context.close()

        if 'restart' in want:
            pg = await live('t4old')
            body = await pg.evaluate("() => ({ state: { alive: { us: 5, them: 1 }, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: 41, y: -54.5, seenAt: Date.now() }] } })")
            await pg.evaluate(POST, dict(room='t4old', body=body)); await pg.wait_for_timeout(2200); await pg.context.close()
            server_stop(); saved = json.load(open(SRV.data)).get('t4old', {})
            time.sleep(9.5); server_start()
            pg = await live('t4old'); d = await pg.evaluate(DBG)
            check('yesterday\'s game is still on the server (5v1 saved to disk)', (saved.get('state') or {}).get('alive') == {'us': 5, 'them': 1})
            check('...but a fresh HUD does not show it as live: no head count, no old enemy, NO SPOTTER', d['count'] is None and d['e'] == [] and d['status'] == 'NO SPOTTER' and d['you'] == 'YOU · D2', d)
            await pg.context.close()

        if 'spotterpage' in want:
            pg = await live('t4page')
            ctx = await b.new_context(viewport={'width': 420, 'height': 900})
            sp = await ctx.new_page()
            sp.on('pageerror', lambda e: errors.append('spotter PAGEERROR ' + str(e)))
            await sp.goto(BASE + '/spotter?room=t4page'); await sp.wait_for_timeout(1200)
            d = await pg.evaluate(DBG); check('spotter page open: the HUD says LIVE', d['status'] == 'LIVE', d)
            async def tap(x, y):
                box = await sp.eval_on_selector('#map', "(cv) => { const r = cv.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
                geo = await sp.evaluate("[FIELD.WIDTH, FIELD.LENGTH]")
                sc = await sp.evaluate("(() => { const cv = document.getElementById('map'); return (cv.clientWidth - 2 * 22) / FIELD.WIDTH; })()")
                await sp.mouse.click(box[0] + 22 + (x + geo[0] / 2) * sc, box[1] + 22 + (y + geo[1] / 2) * sc)
            await sp.click('[data-tool="me"]'); await tap(46, 35)
            await sp.click('[data-tool="enemy"]'); await tap(41, -54.5); await pg.wait_for_timeout(500)
            d = await pg.evaluate(DBG); check('spotter taps an enemy: solid on the HUD', len(d['e']) == 1 and d['e'][0][1] == 'now' and d['status'] == 'LIVE' and d['you'] == 'YOU · D2', d)
            await pg.wait_for_timeout(3000)
            d = await pg.evaluate(DBG); check('3 s later: hollow with its age', d['e'][0][1] == 'last' and d['ages'] and d['ages'][0] in ('3s', '4s'), d)
            await sp.click('#uav'); await pg.wait_for_timeout(500)
            d = await pg.evaluate(DBG); check('spotter presses UAV: solid again, UAV countdown on the lens', d['e'][0][1] == 'now' and (d['msg'] or '').startswith('UAV 0:0'), d)
            await pg.wait_for_timeout(2300)
            d = await pg.evaluate(DBG); check('2.8 s into the UAV: hollow again (a UAV does not make an old sighting look live)', d['e'][0][1] == 'last' and (d['msg'] or '').startswith('UAV 0:0'), d)
            await sp.click('[data-tool="out"]'); await tap(41, -54.5); await pg.wait_for_timeout(500)
            d = await pg.evaluate(DBG); check('spotter marks him out: X on the HUD', len(d['e']) == 1 and d['e'][0][1] == 'x', d)
            await pg.wait_for_timeout(6000)
            d = await pg.evaluate(DBG); check('spotter page still open 13 s on: still LIVE (it says "still here" every 2 s)', d['status'] == 'LIVE' or d['msg'] is not None, d)
            await pg.wait_for_timeout(4200)
            d = await pg.evaluate(DBG); check('10 s after the elimination the X has gone', d['e'] == [], d)
            await ctx.close(); await pg.wait_for_timeout(7500)
            d = await pg.evaluate(DBG); check('spotter page closed: NO SPOTTER within 7.5 s', d['status'] == 'NO SPOTTER' and d['count'] is None, d)
            await pg.context.close()

        # ------------------------------------------------------------------ the compass (ring view only)
        if 'compass' in want:
            AMBER = "() => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0; for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) { const r = Math.hypot(x - 300, y - 292), i = (y * 600 + x) * 4; if (Math.abs(r - 240) < 2 && d[i] > 200 && d[i + 1] > 150 && d[i + 2] < 80) n++; } return n; }"
            pg = await demo(ring=True)
            d = await pg.evaluate(DBG); check('ring view, compass working: normal ring', d['noCompass'] is False)
            await pg.evaluate('window.__alpha = -30'); await pg.wait_for_timeout(900)
            h0 = (await pg.evaluate('__hud()'))['heading']
            await pg.evaluate('clearInterval(window.__oriTimer); window.__oriTimer = 0'); await pg.wait_for_timeout(4000)
            h1 = (await pg.evaluate('__hud()'))['heading']; d1 = await pg.evaluate(DBG)
            await pg.wait_for_timeout(6800)
            h2 = (await pg.evaluate('__hud()'))['heading']; d2 = await pg.evaluate(DBG)
            amber = await pg.evaluate(AMBER)
            check('ring view, compass goes quiet (head held still): the map holds its heading, it does not snap back', abs(h0 - 30) < 2 and abs(h1 - 30) < 2 and abs(h2 - 30) < 2 and d1['noCompass'] is False, (round(h0, 1), round(h1, 1), round(h2, 1)))
            check('ring view, quiet for more than 10 s: the ring turns amber and dashed', d2['noCompass'] is True and amber > 300, amber)
            await pg.evaluate(ORI); await pg.evaluate('window.__alpha = -30'); await pg.wait_for_timeout(500)
            d = await pg.evaluate(DBG); check('ring view, compass back: normal ring again', d['noCompass'] is False)
            await pg.evaluate("() => { clearInterval(window.__oriTimer); window.__oriTimer = 0; for (const v of [NaN, Infinity, 'x']) window.dispatchEvent(Object.assign(new Event('deviceorientation'), { alpha: v, beta: 90, gamma: 0 })); }")
            await pg.wait_for_timeout(300)
            hh = (await pg.evaluate('__hud()')); mp = await pg.evaluate(MAPPX)
            check('ring view, junk from the compass sensor is ignored: heading unchanged, map still drawn', abs(hh['heading'] - 30) < 2 and hh['paintErrors'] == 0 and mp > 1500, (hh['heading'], hh['paintErrors'], mp))
            await pg.context.close()
            pg = await hud_page(b, url(ring=True), errors, sign=0); await start(pg, '#goDemo', compass=False)
            d = await pg.evaluate(DBG); st = await pg.evaluate('__hud()')
            check('ring view, no compass at all: amber dashed ring, swipes turn the map', d['noCompass'] is True and st['calStep'] is None, d)
            o = await pg.evaluate(SWEEP, dict(ks=[600, 5000, 10500, 19500], headings=list(range(0, 360, 15)), fullEvery=5)); rules('ring view, no compass, 4 moments x 24 headings', o)
            await pg.context.close()
            pg = await demo()
            await pg.evaluate(ORI); await pg.evaluate('window.__alpha = -40'); await pg.wait_for_timeout(700)
            st = await pg.evaluate('__hud()'); d = await pg.evaluate(DBG); amber = await pg.evaluate("() => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 150 && d[i + 2] < 80) n++; return n; }")
            # your own marker's place (its black disc is 24 px: v0.5) is left out; everything else must not change
            MASKED = "() => { const d = __hud.paintAt({ demoAt: 5000 }), px = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data, m = d.meAt; let h = 0; for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) { if (Math.hypot(x - m[0], y - m[1]) <= 154) continue; const i = (y * 600 + x) * 4; h = (h * 31 + px[i] + px[i + 1] * 7 + px[i + 2] * 13) | 0; } return [h, JSON.stringify(d.marks.map(k => [k.id, Math.round(k.x), Math.round(k.y)])), d.meAngle]; }"
            p0 = await pg.evaluate(MASKED)
            await pg.evaluate('window.__alpha = 75'); await pg.wait_for_timeout(500)
            p1 = await pg.evaluate(MASKED)
            check('full field: no compass step (no prompt, nothing to tap); the sensor is read for your own marker only', st['calStep'] is None and st['compass'] is True and d['noCompass'] is False and d['me'] == 'arrow' and d['msg'] not in ('FACE THEIR BASE · TAP', 'FACE DORITO · TAP'), (st['calStep'], st['compass'], d['me'], d['msg']))
            ANG = "() => __hud().dbg.meAngle"
            idle = await pg.evaluate("() => ({ alive: { us: 5, them: 5 }, point: null, me: null, players: [] })")
            pl = await live('t4head')
            await pl.evaluate("() => { window.__alpha = 30; window.__oriTimer = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: window.__alpha, beta: 90, gamma: 0 })), 60); }")
            await pl.wait_for_timeout(600)
            await pl.evaluate("(st) => { __hud.paintAt({ state: st }); }", idle)
            a0 = await pl.evaluate(ANG); await pl.evaluate('window.__alpha = 0'); await pl.wait_for_timeout(700); a1 = await pl.evaluate(ANG)
            await pl.wait_for_function(QUIET, timeout=12000); await pl.evaluate("__hud.hear('switch sides')"); await pl.wait_for_timeout(300); a2 = await pl.evaluate(ANG); side = await pl.evaluate("__hud().side")
            await pl.evaluate('window.__alpha = 210'); await pl.wait_for_timeout(900); a3 = await pl.evaluate(ANG)      # he turns round: their base is behind where it was
            await pl.evaluate('window.__alpha = 180'); await pl.wait_for_timeout(700); a3b = await pl.evaluate(ANG)
            def off_(a, b): return abs((a - b + 540) % 360 - 180)
            check('full field: your arrow turns the way your head turns, from either end (30 degrees right reads +30; after "switch sides" their base is the other way: facing it from the new end reads 0, and 30 degrees right +30 again)',
                  off_(a0, 0) < 2 and off_(a1, 30) < 3 and side == 'right' and off_(a2, -150) < 3 and off_(a3, 0) < 3 and off_(a3b, 30) < 3, (a0, a1, side, a2, a3, a3b))
            await pl.keyboard.press('Enter'); await pl.wait_for_timeout(500); a4 = await pl.evaluate(ANG); msg4 = (await pl.evaluate(DBG))['msg']
            game = await pl.evaluate(STILL); await pl.evaluate("(st) => { __hud.paintAt({ state: st }); }", game)
            await pl.evaluate('window.__alpha = 150'); await pl.wait_for_timeout(700); a5 = await pl.evaluate(ANG); await pl.keyboard.press('Enter'); await pl.wait_for_timeout(500); a6 = await pl.evaluate(ANG)
            check('full field: between points a tap of the band says "I face their base now" (the arrow points up, HEADING ALIGNED); during a point a tap does nothing', abs(a4) < 3 and msg4 == 'HEADING ALIGNED' and abs(a5 - 30) < 3 and abs(a6 - a5) < 2, (a4, msg4, a5, a6))
            await pl.context.close()
            check('full field: turning your head turns only your own marker and your sight cone: the field and every mark stay where they are', p0[0] == p1[0] and p0[1] == p1[1] and abs(((p1[2] - p0[2]) + 540) % 360 - 180 + 115) < 3, (p0[1:], p1[1:]))
            await pg.context.close()

        # ------------------------------------------------------------------ voice in, voice out
        if 'voice' in want:
            async def hush(pg): await pg.wait_for_function("__hud.quiet()", timeout=12000)      # Jarvis has finished, and so has his echo
            CALLS = "__hud().dbg.marks.filter(m => m.kind === 'call')"
            pg = await live('t4voice')
            st = await pg.evaluate(STILL); await pg.evaluate(POST, dict(room='t4voice', body=dict(state=st))); await pg.wait_for_timeout(700)
            await pg.wait_for_function("__tts.spoken.length >= 1", timeout=5000)                      # the greeting
            hello = await pg.evaluate("[__tts.spoken[0], __tts.unlocks]")
            check('picking the field starts Jarvis: the tap unlocks speech, and the greeting follows once the talker is known (this server names none: after 2.5 s)', 'Jarvis online' in hello[0] and 'Maui' in hello[0] and hello[1] >= 1, hello)
            # an event
            await hush(pg)
            heardAt = await pg.evaluate("__hud.now()"); r = await pg.evaluate("__hud.hear('snake fifty')"); c = await pg.evaluate(CALLS); d0 = await pg.evaluate(DBG)
            await pg.wait_for_timeout(350); d = await pg.evaluate(DBG)
            posts = await pg.evaluate("__posts.filter(p => p.body.call)")
            check('hear, an event: understood, and on the lens at once as a called mark with its age',
                  r['parse']['kind'] == 'event' and r['said'] == 'Enemy, their snake fifty.' and r['shown'] == 'ENEMY · THEIR S50' and len(c) == 1 and c[0]['tag'] == '0s' and len(d0['e']) == 3, (r, c, d0['e']))
            check('hear, an event: confirmed on the bottom row', d['msg'] == 'ENEMY · THEIR S50' and d['rowAlpha'] == 1, (d['msg'], d['rowAlpha']))
            check('hear, an event: sent to the server as {sentAt, call: {at, events}} for the room, "at" being when he said it on the server\'s clock', len(posts) == 1 and posts[0]['url'] == 'state?room=t4voice' and isinstance(posts[0]['body'].get('sentAt'), (int, float))
                  and posts[0]['body']['call']['events'][0]['t'] == 'enemy' and posts[0]['body']['call']['events'][0]['spot'] == 'their S50' and set(posts[0]['body'].keys()) == {'sentAt', 'call'}
                  and set(posts[0]['body']['call'].keys()) == {'at', 'events'} and isinstance(posts[0]['body']['call']['at'], (int, float)) and 0 <= posts[0]['body']['call']['at'] - heardAt < 300, (posts, heardAt))
            await pg.wait_for_function("__tts.spoken.includes('Enemy, their snake fifty.')", timeout=6000)
            check('hear, an event: the confirmation is spoken', True)
            # the server marks the callout itself and sends its copy back under its own id: still one mark, one enemy in Jarvis' memory
            local_id = c[0]['id'] if c else None; sid = None; echo = None
            for _ in range(40):
                echo = await pg.evaluate("(window.__fetch || fetch)('state?room=t4voice').then(r => r.json()).then(j => j.state)")
                ids = [p_['id'] for p_ in ((echo or {}).get('players') or []) if p_.get('spot') == 'their S50']
                if ids: sid = ids[0]; break
                await pg.wait_for_timeout(100)
            await pg.wait_for_timeout(500)
            d = await pg.evaluate(DBG); c = [m for m in d['marks'] if m['kind'] == 'call']
            check('the server\'s copy of the callout arrives under its own id: the lens\'s own mark gives way to it, still one mark, and it does not ease in again',
                  sid is not None and sid != local_id and len(c) == 1 and c[0]['id'] == sid and c[0]['a'] == 1 and len(d['e']) == 3, (local_id, sid, c))
            # a question
            await hush(pg)
            n0 = await pg.evaluate("[__posts.length, __hud().dbg.marks.length]")
            r = await pg.evaluate("__hud.hear('Jarvis, who is left?')"); await pg.wait_for_timeout(350); d = await pg.evaluate(DBG); n1 = await pg.evaluate("[__posts.length, __hud().dbg.marks.length]")
            check('hear, a question: answered on the row and by voice, nothing marked, nothing sent', r['parse']['kind'] == 'question' and r['said'].startswith('3 left.') and r['said'].count('their snake fifty') == 1 and r['shown'] == '3 LEFT · 3 KNOWN' and d['msg'] == '3 LEFT · 3 KNOWN' and n0 == n1, (r['said'], r['shown'], d['msg'], n0, n1))
            await pg.wait_for_function("__tts.spoken.some(s => s.startsWith('3 left.'))", timeout=8000)
            tr = await pg.evaluate("Object.values(__hud().track.enemies).map(e => [e.spot, e.src, typeof e.lastAt])")
            check('Jarvis keeps his own memory of the enemies (CALLOUTS.track every frame): one entry for each, also for the called one', sorted(x[0] for x in tr) == ['their D1', 'their S2', 'their S50'] and all(x[2] == 'number' for x in tr), tr)
            # "open" uses the threat summary built from the lens's own threat model
            await hush(pg)
            r = await pg.evaluate("__hud.hear('jarvis am i open')")
            check('the threat summary reaches CALLOUTS.answer: the open lane on you and the cover to take', 'their snake' in r['said'] and 'lane on you' in r['said'] and 'Cover' in r['said'] and r['shown'].startswith('OPEN · THEIR S'), (r['said'], r['shown']))
            # junk
            await hush(pg); await pg.wait_for_timeout(2800)
            ref = await pg.evaluate("(st) => { __hud.paintAt({ state: st }); window.__ref2 = document.getElementById('hud').toDataURL(); return [__posts.length, __tts.spoken.length, __hud().said.length]; }", st)
            r = await pg.evaluate("__hud.hear('nice shot dude what a lovely day')"); await pg.wait_for_timeout(600)
            aft = await pg.evaluate("(st) => { __hud.paintAt({ state: st }); return [__posts.length, __tts.spoken.length, __hud().said.length, document.getElementById('hud').toDataURL() === window.__ref2]; }", st)
            check('hear, junk: nothing at all. Not understood, nothing said, nothing shown, nothing sent, the picture unchanged', r['parse']['kind'] == 'none' and r['said'] == '' and r['shown'] == '' and aft[:3] == ref and aft[3], (r, ref, aft))
            await pg.evaluate("(st) => { __hud.paintAt({ state: st }); }", echo)
            # a command
            r1 = await pg.evaluate("__hud.hear('jarvis quiet')"); m1 = await pg.evaluate("__hud().voice.mode")
            await hush(pg); r2 = await pg.evaluate("__hud.hear('jarvis tactical')"); m2 = await pg.evaluate("__hud().voice.mode")
            await hush(pg); r3 = await pg.evaluate("__hud.hear('jarvis full')"); m3 = await pg.evaluate("__hud().voice.mode")
            check('hear, a command: quiet, tactical and full set the voice mode', (r1['parse']['command'], m1, r2['parse']['command'], m2, r3['parse']['command'], m3) == ('quiet', 'silent', 'tactical', 'tactical', 'full', 'full') and r1['shown'] == 'QUIET', (m1, m2, m3, r1['shown']))
            await hush(pg)
            v0 = await pg.evaluate("[__hud().view, __tts.spoken.length]"); r = await pg.evaluate("__hud.hear('jarvis ring')"); r2 = await pg.evaluate("__hud.hear('jarvis field')"); await pg.wait_for_timeout(300)
            v1 = await pg.evaluate("[__hud().view, __tts.spoken.length]")
            check('no voice command opens the ring view: "ring" and "field" are ignored (nothing said, nothing shown)', v0 == v1 and v1[0] == 'full' and r['said'] == '' and r['shown'] == '' and r2['said'] == '' and r.get('ignored') is True, (v0, v1, r))
            # undo, with the server's copy still there
            r = await pg.evaluate("__hud.hear('jarvis undo')"); c = await pg.evaluate(CALLS); d = await pg.evaluate(DBG)
            check('undo: the last callout\'s mark is gone from the lens at once', r['parse']['command'] == 'undo' and r['shown'] == 'UNDONE' and not c and len(d['e']) == 2, (r['shown'], d['e']))
            await pg.evaluate(POST, dict(room='t4voice', body=dict(state=echo))); await pg.wait_for_timeout(500); d = await pg.evaluate(DBG)
            tr = await pg.evaluate("Object.values(__hud().track.enemies).map(e => e.spot)")
            check('undo holds when the server sends its copy of that mark again, and Jarvis has forgotten it too', len(d['e']) == 2 and not [m for m in d['marks'] if m['kind'] == 'call'] and 'their S50' not in tr, (d['e'], tr))
            await hush(pg); r = await pg.evaluate("__hud.hear('jarvis undo')")
            check('undo with nothing left to undo says so', r['shown'] == 'NOTHING TO UNDO' and r['said'] == 'Nothing to undo.', r)
            await hush(pg); r = await pg.evaluate("__hud.hear('snake fifty')"); c = await pg.evaluate(CALLS)
            check('calling the same bunker again after an undo marks it again', r['parse'] and r['parse']['kind'] == 'event' and len(c) == 1, (r, c))
            # I'm in ..., head count, out, undo of an out
            await hush(pg); r = await pg.evaluate("__hud.hear(\"I'm in dorito three\")"); d = await pg.evaluate(DBG); p = await pg.evaluate("__posts.filter(p => p.body.call).pop().body.call.events[0]")
            check('"I\'m in dorito three": your marker moves there and the server is told', r['shown'] == 'YOU · D3' and d['at'] == 'D3' and p['t'] == 'me' and p['spot'] == 'D3', (r['shown'], d['at'], p))
            await pg.wait_for_timeout(6200)                                                             # the spotter has gone quiet: the head count hides
            c0 = (await pg.evaluate(DBG))['count']
            await hush(pg); r = await pg.evaluate("__hud.hear('three on two')"); c1 = (await pg.evaluate(DBG))['count']
            check('no spotter: the head count is hidden until he calls it himself ("three on two")', c0 is None and c1 == '3v2', (c0, c1))
            await hush(pg); await pg.evaluate("__hud.hear('snake fifty')"); await hush(pg)
            r = await pg.evaluate("__hud.hear('snake fifty down')"); d = await pg.evaluate(DBG)
            s50 = await pg.evaluate("(() => { const s = FIELD.SPOTS.filter(q => q.name === 'their S50')[0], k = __hud().dbg.scale; return [300 + k * s.x, 304 + k * s.y]; })()")
            check('"snake fifty down": an X where the mark was, one enemy fewer', ['x'] == [m['kind'] for m in d['marks'] if abs(m['x0'] - s50[0]) < 3 and abs(m['y0'] - s50[1]) < 3] and d['count'] == '3v1', (r['said'], d['count'], d['e'], s50))
            await hush(pg); r = await pg.evaluate("__hud.hear('jarvis undo')"); d = await pg.evaluate(DBG); await pg.wait_for_timeout(600)
            pp = await pg.evaluate("__posts.filter(p => p.body.call).slice(-2).map(p => [p.body.call, p.status])"); asked = [x for x in pp if x[0].get('undo') is True]
            check('undo of an elimination: the mark is alive again and the head count is back', ['call'] == [m['kind'] for m in d['marks'] if abs(m['x0'] - s50[0]) < 3 and abs(m['y0'] - s50[1]) < 3] and d['count'] == '3v2', (d['count'], d['e']))
            check('undo: the server is asked to take the callout back ({call: {at, undo: true}}); a server that cannot is told the head count as it was (with "at" too)', bool(asked) and isinstance(asked[-1][0].get('at'), (int, float))
                  and (asked[-1][1] == 200 or (pp[-1][0].get('events') == [{'t': 'count', 'them': 2}] and isinstance(pp[-1][0].get('at'), (int, float)))), pp)
            # the same with a callouts module that has no undo() of its own (SPEC.md does not ask for one)
            await hush(pg); await pg.evaluate("CALLOUTS.undo = null"); await pg.evaluate("__hud.hear('snake fifty down')"); c1 = (await pg.evaluate(DBG))['count']
            await hush(pg); await pg.evaluate("__hud.hear('jarvis undo')"); d = await pg.evaluate(DBG)
            check('undo with a callouts module that has no undo() of its own: the X is gone and the count is back all the same', c1 == '3v1' and d['count'] == '3v2' and 'x' not in [m['kind'] for m in d['marks']], (c1, d['count'], d['e']))
            # new point
            await hush(pg); r = await pg.evaluate("__hud.hear('jarvis new point')"); d = await pg.evaluate(DBG); p = await pg.evaluate("__posts.filter(p => p.body.call).pop().body.call")
            tr = await pg.evaluate("Object.values((__hud().track || { enemies: {} }).enemies).map(e => e.src)")
            check('new point: called marks are cleared, you are back on your base, the count and Jarvis\' memory start over', r['shown'] == 'NEW POINT' and not [m for m in d['marks'] if m['kind'] == 'call'] and d['at'] == 'BASE' and d['count'] is None and 'call' not in tr, (r['shown'], d['e'], d['at'], tr))
            check('new point: the server is told ({call: {at, newPoint: true, events: [you on your base]}})', p.get('newPoint') is True and isinstance(p.get('at'), (int, float)) and p['events'][0]['t'] == 'me' and p['events'][0]['spot'] == 'BASE', p)
            # the wake word alone, then the question
            await hush(pg); r0 = await pg.evaluate("__hud.hear('who is left')"); r1 = await pg.evaluate("__hud.hear('Jarvis')"); await pg.wait_for_timeout(150); r2 = await pg.evaluate("__hud.hear('who is left')")
            check('"Jarvis" ... then the question: without the name it is nothing; after the name alone it is answered', r0['parse']['kind'] == 'none' and r1['parse'].get('wake') is True and r1['said'] == '' and r1['shown'] == '' and r2['parse']['kind'] == 'question' and r2['said'] != '', (r0['parse']['kind'], r1, r2['said']))
            # repeat
            await hush(pg); last = await pg.evaluate("__tts.spoken[__tts.spoken.length - 1]"); r = await pg.evaluate("__hud.hear('jarvis repeat')")
            check('"Jarvis, repeat" says the last line again', r['said'] == last and len(last) > 3, (r['said'], last))
            await pg.context.close()

            # the microphone: a final transcript takes the same path; an interim one and Jarvis' own voice do nothing
            pg = await demo()
            await pg.evaluate("__hud.paintAt({ demoAt: 5000 })"); await hush(pg)
            n0 = len(await pg.evaluate(CALLS))
            await pg.evaluate("__sr.say('dorito two', false)"); n1 = len(await pg.evaluate(CALLS))
            await pg.evaluate("__sr.say('dorito two')"); n2 = len(await pg.evaluate(CALLS)); await pg.wait_for_timeout(350); d = await pg.evaluate(DBG)
            check('microphone: a final transcript is acted on; an interim one is not (demo mode keeps the callout itself)', (n0, n1, n2) == (0, 0, 1) and d['msg'] == 'ENEMY · THEIR D2' and (await pg.evaluate("__posts.length")) == 0, (n0, n1, n2, d['msg']))
            ids = [await pg.evaluate("__hud().dbg.marks.filter(m => m.kind === 'call')[0].id")]
            await pg.evaluate("__hud.paintAt({ demoAt: 5600 })"); ids.append(await pg.evaluate("__hud().dbg.marks.filter(m => m.kind === 'call')[0].id"))
            check('demo mode: the called mark keeps its id from frame to frame (one enemy in Jarvis\' memory, not a new one each time)', ids[0] == ids[1] and len(await pg.evaluate("Object.values(__hud().track.enemies).filter(e => e.src === 'call')")) == 1, ids)
            await pg.wait_for_function("__tts.spoken.includes('Enemy, their dorito two.')", timeout=6000)
            n0 = len(await pg.evaluate(CALLS))
            r = await pg.evaluate("__hud.hear('enemy their dorito two')"); r2 = await pg.evaluate("__hud.hear('their snake fifty')"); sp = await pg.evaluate("__tts.busy")
            check('microphone: Jarvis\' own words coming back through the microphone are not a callout', r.get('echo') is True and r['parse'] is None, r)
            check('microphone: nothing it hands back while Jarvis is speaking is acted on (a recogniser can cut his line at a comma and hand back "their snake fifty")',
                  sp is True and r2.get('held') is True and r2['parse'] is None and len(await pg.evaluate(CALLS)) == n0, (sp, r2))
            await pg.wait_for_function("!__tts.busy", timeout=8000); await pg.wait_for_timeout(500); r3 = await pg.evaluate("__hud.hear('their snake fifty')")
            await pg.wait_for_timeout(700); r4 = await pg.evaluate("__hud.hear('their snake fifty')")
            check('...nor for a second after he stops (0.5 s: held; 1.2 s: acted on)', r3.get('held') is True and r4.get('held') is None and (r4['parse'] or {}).get('kind') == 'event', (r3, r4.get('held'), (r4['parse'] or {}).get('kind')))
            await hush(pg); r = await pg.evaluate("__hud.hear('dorito two')")
            check('...and once he has finished, the same words are a callout again', r.get('echo') is None and r['parse']['kind'] == 'event', r)
            # undo, one callout at a time: typed (the phone bar's path), so nothing waits for Jarvis in between (an undo puts a
            # mark back with its old time, and waiting for him three times would let the first one pass 10 s)
            TYPED = "(t) => { const i = document.getElementById('say'); i.value = t; document.getElementById('sayForm').requestSubmit(); return null; }"
            await hush(pg)
            for t_ in ('jarvis new point', 'dorito two', 'snake fifty', 'dorito two'): await pg.evaluate(TYPED, t_); await pg.wait_for_timeout(80)
            n0 = len(await pg.evaluate(CALLS)); ns_ = []
            for k in range(3): await pg.evaluate(TYPED, 'jarvis undo'); await pg.wait_for_timeout(80); ns_.append(len(await pg.evaluate(CALLS)))
            check('demo mode: undo takes its callouts back one at a time', [n0] + ns_ == [2, 2, 1, 0], [n0] + ns_)
            await hush(pg); r = await pg.evaluate("__hud.hear(\"i'm in snake two\")"); d = await pg.evaluate(DBG); await hush(pg); r = await pg.evaluate("__hud.hear('jarvis new point')"); d2 = await pg.evaluate(DBG)
            check('demo mode: "I\'m in snake two" moves you, "new point" puts you back on your base', d['at'] == 'S2' and d2['at'] == 'BASE', (d['at'], d2['at']))
            await pg.context.close()

            # the VOICE engine: made once, asked every frame, given what SPEC.md says
            pg = await live('t4eng')
            body = await pg.evaluate("""() => { const t = Date.now(); return { state: { alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t }, { id: 'e2', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t } ], shot: null } }; }""")
            await pg.evaluate(POST, dict(room='t4eng', body=body)); await pg.wait_for_timeout(1000)
            L = await pg.evaluate("""() => { const h = __hud(), l = VOICE.__log, c = l.lastCtx || {}; return { creates: l.creates, updates: l.updates, ticks: l.ticks, frames: h.perf.frames, keys: Object.keys(c).sort(),
              F: c.F === FIELD, now: typeof c.now, track: c.track && typeof c.track.enemies, threat: c.threat && [Array.isArray(c.threat.lanes), c.threat.alarm, c.threat.cover, c.threat.lanes.map(x => [x.spot, x.fresh, typeof x.ageSec])],
              spotterOn: c.spotterOn, lost: c.lost && typeof c.lost, prev: l.lastPrev && Array.isArray(l.lastPrev.players), cur: l.lastCur && Array.isArray(l.lastCur.players) }; }""")
            check('VOICE: tick() is called every frame, and update() on every frame once the link is up', L['creates'] == 1 and L['frames'] - 12 <= L['updates'] <= L['ticks'] and L['ticks'] >= L['frames'] and L['frames'] > 10, (L['creates'], L['updates'], L['ticks'], L['frames']))
            check('VOICE: update() gets the state before and after, and ctx {F, now, track, threat, spotterOn, lost}',
                  L['F'] and L['now'] == 'number' and L['track'] == 'object' and L['spotterOn'] is True and L['lost'] == 'object' and L['prev'] and L['cur'] and all(k in L['keys'] for k in ('F', 'now', 'track', 'threat', 'spotterOn', 'lost')), L)
            check('VOICE: the threat summary has the shape of SPEC.md (lanes [{spot, fresh, ageSec}], alarm and cover as bunker names)',
                  L['threat'] and L['threat'][0] is True and L['threat'][1] == 'their S2' and isinstance(L['threat'][2], str) and L['threat'][3] and L['threat'][3][0][0] == 'their S2' and L['threat'][3][0][1] is True and L['threat'][3][0][2] == 'number', L['threat'])
            # a line with lens text takes the bottom row while it is spoken
            await hush(pg); await pg.wait_for_timeout(2200)
            body2 = await pg.evaluate("""() => { const t = Date.now(); return { state: { alive: { us: 3, them: 2 }, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t - 9000 }, { id: 'e2', team: 'them', x: 41, y: -54.5, spot: 'their D1', out: true, outAt: t } ], shot: null } }; }""")
            await pg.evaluate(POST, dict(room='t4eng', body=body2))
            await pg.wait_for_function("__tts.spoken.includes('Enemy down. 2 left.')", timeout=6000); await pg.wait_for_timeout(350)
            d = await pg.evaluate(DBG); await pg.wait_for_timeout(4500); d2 = await pg.evaluate(DBG)
            check('a spoken line with lens text takes the bottom row while it is spoken, then the row goes back', d['msg'] == 'ENEMY DOWN' and d2['msg'] is None and d2['status'] == 'LIVE', (d['msg'], d2['msg'], d2['status']))
            # lost for 20 s: the HUD tells VOICE who (ctx.lost), from Jarvis' memory
            lost = await pg.evaluate("""() => { const t = Date.now(); __hud.paintAt({ state: { alive: { us: 3, them: 2 }, players: [{ id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t - 21000 }, { id: 'e9', team: 'them', x: 0, y: -40, seenAt: t - 2000 }] }, voice: true });
              return new Promise(r => setTimeout(() => { __hud.paintAt({ voice: true }); r(Object.keys(VOICE.__log.lastCtx.lost || {})); }, 700)); }""")
            check('an enemy nobody has seen for 20 s is handed to VOICE as lost (and only that one)', lost == ['e1'], lost)
            await pg.go_back(); await pg.wait_for_timeout(200); await pg.click('#go-maui'); await pg.wait_for_timeout(500)
            c2 = await pg.evaluate("VOICE.__log.creates")
            check('VOICE: the engine is made once, also when the map is opened again', c2 == 1, c2)
            await pg.context.close()

        # ------------------------------------------------------------------ the microphone, and being honest about it
        if 'mic' in want:
            AMBERAT = "(b) => { const d = document.getElementById('hud').getContext('2d').getImageData(b[0], b[1], b[2] - b[0], b[3] - b[1]).data; let amber = 0, cyan = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 200 && d[i + 1] > 150 && d[i + 2] < 90) amber++; if (d[i] < 70 && d[i + 2] > 180) cyan++; } return [amber, cyan]; }"
            STATUSBOX = "() => { const w = __hud().dbg.words.filter(w => w.role === 'status')[0]; return w ? [Math.floor(w.box[0]), Math.floor(w.box[1]), Math.ceil(w.box[2]), Math.ceil(w.box[3])] : null; }"
            pg = await live('t4mic'); await pg.evaluate(POST, dict(room='t4mic', body=dict(ping=True))); await pg.wait_for_timeout(1300)
            s = await pg.evaluate("[__sr.starts, __sr.live && [__sr.live.continuous, __sr.live.interimResults, __sr.live.lang], __hud().mic.state]"); d = await pg.evaluate(DBG)
            sb_ = await pg.evaluate(STATUSBOX); col = await pg.evaluate(AMBERAT, sb_) if sb_ else None
            gr = await pg.evaluate("(() => { const g = __sr.last && __sr.last.grammars; if (!g || !g.length) return null; const it = g[0] || g.item(0); let src = String(it && it.src || ''); try { src = decodeURIComponent(src); } catch (e) {} return [g.length, src.slice(0, 400)]; })()")
            check('where the browser takes a grammar, the recogniser is primed with this field\'s words (CALLOUTS.vocabulary: the wake word, the bunkers as said)', bool(gr) and gr[0] == 1 and 'jarvis' in gr[1] and 'snake fifty' in gr[1] and 'dorito two' in gr[1], gr)
            lit_s = await pg.evaluate("(() => { const d = document.getElementById('hud').getContext('2d').getImageData(44, 528, 146, 32).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; })()")
            check('microphone on: listening continuously in English from the field tap; the lens shows nothing extra (item 4: LIVE is kept in the debug data but not drawn: the status corner is dark)',
                  s == [1, [True, False, 'en-US'], 'on'] and d['status'] == 'LIVE' and d['micDown'] is False and col is None and lit_s == 0 and 'status' not in d['roles'], (s, d['status'], col, lit_s))
            await pg.evaluate("__sr.drop('no-speech')"); await pg.wait_for_timeout(120); d1 = await pg.evaluate(DBG); await pg.wait_for_timeout(700)
            s = await pg.evaluate("[__sr.starts, __hud().mic.state]"); d2 = await pg.evaluate(DBG)
            check('recognition ends by itself (silence): it is started again, and the lens never said NO MIC', s == [2, 'on'] and d1['status'] == 'LIVE' and d2['status'] == 'LIVE', (s, d1['status'], d2['status']))
            await pg.evaluate("() => { __sr.mode = 'broken'; __sr.drop('network'); }"); await pg.wait_for_timeout(2500)
            s1 = await pg.evaluate("__sr.starts"); d1 = await pg.evaluate(DBG); await pg.wait_for_timeout(1700); s2 = await pg.evaluate("__sr.starts"); d2 = await pg.evaluate(DBG)
            col = await pg.evaluate(AMBERAT, await pg.evaluate(STATUSBOX))
            check('recognition keeps failing: retried more and more slowly (not in a tight loop), and after 3 s the lens says NO MIC in amber', 4 <= s1 <= 6 and s2 - s1 <= 2 and d1['status'] == 'LIVE' and d2['status'].startswith('NO MIC') and col[0] > 30 and col[1] == 0, (s1, s2, d1['status'], d2['status'], col))
            await pg.evaluate("() => { __sr.mode = 'ok'; }"); await pg.wait_for_timeout(8500)
            s = await pg.evaluate("__hud().mic.state"); d = await pg.evaluate(DBG)
            check('recognition works again: listening, and the NO MIC goes away by itself', s == 'on' and d['status'] in ('LIVE', 'NO SPOTTER') and 'NO MIC' not in d['statusNow'], (s, d['statusNow']))
            HIDE = "(v) => { Object.defineProperty(document, 'hidden', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }"
            await pg.evaluate(HIDE, True); await pg.wait_for_timeout(200)
            s1 = await pg.evaluate("[__sr.live === null, __hud().mic.state]"); lit = await pg.evaluate(PIXELS)
            await pg.wait_for_timeout(3600)                                                              # hidden for longer than the link limit
            await pg.evaluate(HIDE, False); await pg.wait_for_timeout(900); s2 = await pg.evaluate("[__sr.live !== null, __hud().mic.state]"); d = await pg.evaluate(DBG)
            said = await pg.evaluate("__tts.spoken.join(' | ')")
            check('page hidden: the microphone stops and the lens is wiped; page back: it listens again', s1 == [True, 'off'] and lit['total'] == 0 and s2 == [True, 'on'], (s1, lit['total'], s2))
            check('page back after 4 s: the map is there again, and Jarvis does not announce a lost link that was only the page being hidden', d['noSignal'] is False and 'No signal' not in said and 'Link back' not in said, (d['noSignal'], said))
            await pg.go_back(); await pg.wait_for_timeout(200)
            s = await pg.evaluate("[__sr.live === null, __hud().mic.state, __hud().mic.want]")
            check('Back: the microphone stops', s == [True, 'off', False], s)
            await pg.context.close()
            pg = await live('t4micg', init="try { delete window.webkitSpeechGrammarList; delete window.SpeechGrammarList; } catch (e) {} window.webkitSpeechGrammarList = undefined; window.SpeechGrammarList = undefined;"); await pg.wait_for_timeout(700)
            s = await pg.evaluate("[__sr.starts, __hud().mic.state, !!(__sr.last && __sr.last.grammars)]")
            check('a browser with no grammars: nothing is primed and the microphone works as before', s == [1, 'on', False], s)
            await pg.context.close()
            pg = await live('t4mic2', mic='denied'); await pg.wait_for_timeout(700)
            d = await pg.evaluate(DBG); s = await pg.evaluate("[__sr.starts, __hud().mic.state]"); o = await pg.evaluate(ONE)
            said = await pg.evaluate("__tts.spoken.join(' | ')")
            check('microphone denied: the lens says NO MIC at once (one problem at a time: NO MIC before NO SPOTTER), and it is not asked for again and again', d['status'] == 'NO MIC' and d['statusNow'] == 'NO MIC' and s == [1, 'denied'] and one_ok(o), (d['status'], s, o))
            await pg.evaluate(POST, dict(room='t4mic2', body=dict(ping=True))); await pg.wait_for_timeout(1300); d = await pg.evaluate(DBG)
            col = await pg.evaluate(AMBERAT, await pg.evaluate(STATUSBOX))
            check('microphone denied, spotter on: NO MIC instead of LIVE, in amber', d['status'] == 'NO MIC' and col[0] > 30 and col[1] == 0, (d['status'], col))
            await pg.context.close()
            pg = await hud_page(b, url('t4mic3'), errors, mic='none'); await pg.wait_for_timeout(300)
            note = await pg.evaluate("document.getElementById('note').textContent"); await start(pg, '#go-maui'); await pg.wait_for_timeout(300)
            d = await pg.evaluate(DBG); o = await pg.evaluate(ONE); await pg.wait_for_function("__tts.spoken.length >= 1", timeout=5000); said = await pg.evaluate("__tts.spoken[0]")
            check('no speech recognition in this browser: the start screen says so (NO MICROPHONE), the lens says NO MIC, Jarvis says he cannot hear', 'NO MICROPHONE' in note and 'NO MIC' in d['status'] and one_ok(o) and 'cannot hear' in said, (note, d['status'], said))
            await pg.context.close()
            pg = await demo(mic='denied'); await pg.wait_for_timeout(300)
            d = await pg.evaluate(DBG); o = await pg.evaluate(SWEEP, dict(ks=[600, 5000, 10500, 19500, 27500], headings=[0], fullEvery=2))
            check('demo with no microphone: DEMO · NO MIC', d['statusNow'] == 'DEMO · NO MIC', d['statusNow']); rules('demo with no microphone', o)
            await pg.context.close()

        # ------------------------------------------------------------------ the two fields
        if 'fields' in want:
            pg = await hud_page(b, PAGE, errors); await start(pg, '#go-sunol'); await pg.wait_for_timeout(900)
            h = await pg.evaluate("(() => { const h = __hud(); return [h.room, h.field, h.layoutFrom, h.layout, FIELD.WIDTH, FIELD.LENGTH]; })()"); d = await pg.evaluate(DBG); o = await pg.evaluate(ONE)
            check('SUNOL with no layout saved on the server: its own room, the field\'s own layout', h == ['sunol', 'sunol', 'field', 'Sunol (stand-in)', 100, 130], h)
            check('a field that is not measured: the lens says so on the bottom row at first (MAP NOT MEASURED)', d['msg'] == 'MAP NOT MEASURED' and one_ok(o), (d['msg'], o))
            MAPPED = "(() => { __hud.paintAt({ voice: true }); const c = VOICE.__log.lastCtx || {}; return 'mapped' in c ? (c.mapped === undefined ? 'undefined' : c.mapped) : 'missing'; })()"
            ANSWER = """async () => { const a = CALLOUTS.answer; let got = 'not asked'; CALLOUTS.answer = function (q, c) { got = 'mapped' in c ? c.mapped : 'missing'; return a.apply(this, arguments); };
              const t0 = Date.now(); while (!__hud.quiet() && Date.now() - t0 < 12000) await new Promise(r => setTimeout(r, 100));
              __hud.hear('Jarvis, am I open'); CALLOUTS.answer = a; return got; }"""
            an_sunol = await pg.evaluate(ANSWER)
            mp_sunol = await pg.evaluate(MAPPED)
            await pg.wait_for_timeout(3700); d = await pg.evaluate(DBG)
            hd = await pg.evaluate("__hud().dbg.hint")
            check('...for the first 4 seconds, then the row goes back (here between points: ‹ SNAKE LEFT ›; the status NO SPOTTER is kept, not drawn)', d['msg'] is None and d['status'] == 'NO SPOTTER' and d['you'] is None and hd == 'SNAKE LEFT', (d['msg'], d['status'], d['you'], hd))
            body = await pg.evaluate("""() => { const t = Date.now(), P = []; for (let i = 0; i < 4; i++) { P.push({ id: 'e' + i, team: 'them', x: -48 + i * 32, y: -62 + i * 3, seenAt: t - i * 2500, src: i % 2 ? 'call' : 'spot' }); P.push({ id: 't' + i, team: 'us', x: -48 + i * 32, y: 62 - i * 3, seenAt: t - i * 2500 }); }
              return { state: { alive: { us: 4, them: 4 }, point: { startedAt: t - 5000, lengthSec: 180 }, me: { x: 49, y: 64, spot: '' }, players: P, shot: { id: 'e0', at: t } } }; }""")
            await pg.evaluate(POST, dict(room='sunol', body=body)); await pg.wait_for_timeout(500); o = await pg.evaluate(ONE); d = await pg.evaluate(DBG)
            check('a smaller field with marks in every corner: the lens rules hold', one_ok(o) and len(d['e']) == 4 and len(d['m']) == 4, o)
            got = await pg.evaluate("(window.__fetch || fetch)('layout?room=sunol').then(r => r.json()).then(m => m.layout && [m.layout.name, m.layout.width, m.layout.builtin])")
            sp = await (await b.new_context(viewport={'width': 420, 'height': 900})).new_page(); await sp.goto(BASE + '/spotter?room=sunol'); await sp.wait_for_timeout(900)
            same = await sp.evaluate("[FIELD.NAME, FIELD.WIDTH, FIELD.LENGTH, FIELD.BUNKERS.length]"); mine = await pg.evaluate("[FIELD.NAME, FIELD.WIDTH, FIELD.LENGTH, FIELD.BUNKERS.length]")
            check('the room is given the field\'s own map (marked as built in), so the spotter page of that room shows the same field as the lens', got == ['Sunol (stand-in)', 100, 'sunol'] and same == mine and same[1] == 100, (got, same, mine))
            await sp.context.close(); await pg.context.close()
            old = await (await hud_page(b, PAGE, errors)).evaluate("""() => (window.__fetch || fetch)('layout?room=t4seed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout: { name: 'An older built-in map', width: 90, length: 120, builtin: 'sunol',
              pieces: [{ type: 'can', x: 0, y: 40, label: 'HOME' }] } }) }).then(r => r.status)""")
            pg = await hud_page(b, url('t4seed'), errors); await start(pg, '#go-sunol'); await pg.wait_for_timeout(900)
            h = await pg.evaluate("(() => { const h = __hud(); return [h.layoutFrom, h.layout, FIELD.WIDTH]; })()"); d = await pg.evaluate(DBG)
            got = await pg.evaluate("(window.__fetch || fetch)('layout?room=t4seed').then(r => r.json()).then(m => [m.layout.name, m.layout.width, m.layout.builtin])")
            check('a room that only holds an older built-in map gets the current one (it still counts as the field\'s own, estimate note and all)', old in (200, 204) and h == ['field', 'Sunol (stand-in)', 100] and got == ['Sunol (stand-in)', 100, 'sunol'] and d['msg'] == 'MAP NOT MEASURED', (old, h, got, d['msg']))
            await pg.context.close()
            pg = await hud_page(b, PAGE, errors); await start(pg, '#go-maui'); await pg.wait_for_timeout(700)
            h = await pg.evaluate("(() => { const h = __hud(); return [h.room, h.field, h.layoutFrom, h.layout]; })()"); d = await pg.evaluate(DBG)
            check('MAUI (measured): its own room and layout, no note on the lens', h == ['maui', 'maui', 'field', 'Maui (stand-in)'] and d['msg'] is None, (h, d['msg']))
            mp_maui = await pg.evaluate(MAPPED); an_maui = await pg.evaluate(ANSWER)
            # a layout saved in the room (the editor) wins over the field's own
            lay = await pg.evaluate("""() => (window.__fetch || fetch)('layout?room=t4lay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout: { name: 'Fixed on site', width: 110, length: 140,
              pieces: [{ type: 'can', x: 0, y: 50, label: 'HOME' }, { type: 'snake', x: -44, y: 20, rot: 90 }, { type: 'dorito', x: 40, y: 30, rot: 0 }] } }) }).then(r => r.status)""")
            await pg.context.close()
            pg = await hud_page(b, url('t4lay'), errors); await pg.wait_for_timeout(400)
            note = await pg.evaluate("(() => { document.getElementById('go-sunol').focus(); return document.getElementById('note').textContent; })()")
            await start(pg, '#go-sunol'); await pg.wait_for_timeout(800)
            h = await pg.evaluate("(() => { const h = __hud(); return [h.room, h.field, h.layoutFrom, h.layout, FIELD.WIDTH]; })()"); d = await pg.evaluate(DBG)
            check('a layout saved in the room wins over the field\'s own, and the "estimate" note is not shown for it', lay in (200, 204) and h == ['t4lay', 'sunol', 'room', 'Fixed on site', 110] and d['msg'] is None and note == '', (lay, h, d['msg'], note))
            mp_room = await pg.evaluate(MAPPED); await pg.go_back(); await pg.wait_for_timeout(200); await pg.click('#goDemo'); await pg.wait_for_timeout(400); mp_demo = await pg.evaluate(MAPPED)
            check('VOICE is told whether the map is measured (ctx.mapped): SUNOL false, MAUI true, a map saved in the room true, the demo not known (undefined)',
                  [mp_sunol, mp_maui, mp_room, mp_demo] == [False, True, True, 'undefined'], [mp_sunol, mp_maui, mp_room, mp_demo])
            check('CALLOUTS.answer is told too ("am I open" on SUNOL: mapped false; on MAUI: true)', [an_sunol, an_maui] == [False, True], [an_sunol, an_maui])
            await pg.context.close()

        # ------------------------------------------------------------------ modules: each one missing, one that throws, and the repo's own
        if 'modules' in want:
            for gone in (('fields',), ('callouts',), ('voice',), ('fields', 'callouts', 'voice')):
                tag = 'no ' + ', '.join(x + '.js' for x in gone)
                perr = []
                pg = await hud_page(b, url('t4mod' + ''.join(x[0] for x in gone)), perr, quiet=('404',), missing=gone); await pg.wait_for_timeout(400)
                btn = await pg.evaluate("[...document.querySelectorAll('#root button')].filter(e => e.getClientRects().length).map(e => e.id)")
                px = await shot_pixels(pg); note = await pg.evaluate("[...document.querySelectorAll('#note span')].map(s => s.textContent)")   # one entry per line
                await start(pg, '#go-maui'); await pg.wait_for_timeout(500); first = await pg.evaluate(DBG)
                st = await pg.evaluate(STILL); await pg.evaluate(POST, dict(room='t4mod' + ''.join(x[0] for x in gone), body=dict(state=st))); await pg.wait_for_timeout(500)   # the game is on the server
                d = await pg.evaluate("(st) => { const d = __hud.paintAt({ state: st }); return { status: d.statusNow, msg: d.msg, e: d.enemies.length, you: d.you }; }", st); o = await pg.evaluate(ONE)
                h = await pg.evaluate("(() => { const h = __hud(); return { layout: h.layout, voice: h.voice.engine, mod: h.modErrors, mic: h.mic.can }; })()")
                await pg.wait_for_function(QUIET, timeout=12000); r = await pg.evaluate("__hud.hear('snake fifty')"); await pg.wait_for_timeout(300); d2 = await pg.evaluate(DBG)
                if 'callouts' not in gone: await pg.wait_for_function("__tts.spoken.includes('Enemy, their snake fifty.')", timeout=8000)
                await pg.go_back(); await pg.wait_for_timeout(200); await pg.click('#goDemo'); await pg.wait_for_timeout(300)
                sw = await pg.evaluate(SWEEP, dict(ks=[600, 5000, 10500, 14500, 19500, 27500], headings=[0], fullEvery=2))
                await pg.wait_for_timeout(300); said = await pg.evaluate("__tts.spoken.join(' | ')")
                check(tag + ': the page loads, MAUI / SUNOL / DEMO are there, the map and the demo draw, the lens rules hold',
                      not perr and btn == ['go-maui', 'go-sunol', 'goDemo'] and px['margin'] == 0 and px['big'] <= 20 and one_ok(o) and d['e'] == 2 and h['mod'] == 0
                      and sw['marginLit'] == 0 and sw['errs'] == 0 and sw['minSize'] >= 20 and sw['maxBig'] <= 20 and sw['maxE'] <= 5 and not sw['outside'] and not sw['overlaps'] and not sw['markHits'], (perr[:2], btn, px, o, h, sw['marginLit'], sw['errs'], sw['markHits'][:2]))
                if 'fields' in gone:
                    check(tag + ': both fields use the practice template, and the lens and the start screen say that it is not the real map', h['layout'].startswith('Template') and note == (['NO VOICE COMMANDS'] if 'callouts' in gone else []) + ['PRACTICE MAP ONLY'] and first['msg'] == 'PRACTICE MAP ONLY', (h['layout'], note, first['msg']))
                if 'callouts' in gone:
                    check(tag + ': nothing can be said to Jarvis, so the lens says NO MIC; hearing something does nothing', 'NO MIC' in (d['status'] or '') and h['mic'] is False and r['parse'] is None and r['said'] == '' and len(d2['e']) == 2 and 'NO VOICE COMMANDS' in note, (d['status'], r, note))
                else:
                    check(tag + ': a callout is still understood, marked and confirmed', r['parse']['kind'] == 'event' and len(d2['e']) == 3 and (d2['msg'] == 'ENEMY · THEIR S50'), (r['said'], d2['msg']))
                if 'voice' in gone:
                    check(tag + ': the plain voice takes over (it greets, and confirms callouts when callouts.js is there)', h['voice'] is False and 'Jarvis online' in said and ('callouts' in gone or 'Enemy, their snake fifty.' in said), said)
                    await pg.evaluate("__hud.paintAt({ demoAt: 9000, voice: true })"); await pg.wait_for_timeout(1900); await pg.evaluate("__hud.paintAt({ demoAt: 10100, voice: true })")
                    try: await pg.wait_for_function("__tts.spoken.includes('Shot. their snake two')", timeout=6000)
                    except Exception: pass
                    said = await pg.evaluate("__tts.spoken.join(' | ')")
                    check(tag + ': the plain voice still calls a shot', 'Shot. their snake two' in said, said[-200:])
                await pg.context.close()
            # a module that throws must not take the lens down
            pg = await demo(); await pg.evaluate("VOICE.failUpdate = true"); await pg.wait_for_timeout(1500)
            h = await pg.evaluate("(() => { const h = __hud(); return [h.paintErrors, h.modErrors > 20, h.voice.engine, h.dbg.error || null]; })()"); o = await pg.evaluate(ONE)
            await pg.wait_for_function(QUIET, timeout=12000); r = await pg.evaluate("__hud.hear('snake fifty')"); await pg.wait_for_function("__tts.spoken.includes('Enemy, their snake fifty.')", timeout=6000)
            check('a voice module that throws on every frame: the lens keeps drawing, the plain voice takes over', h == [0, True, False, None] and one_ok(o) and r['parse']['kind'] == 'event', (h, o))
            await pg.context.close()
            # whatever callouts.js, voice.js and fields.js the repo holds right now
            perr = []
            pg = await hud_page(b, PAGE, perr, modules='repo'); await pg.wait_for_timeout(500)
            ids = await pg.evaluate("[...document.querySelectorAll('#fields button')].map(e => e.id)"); px = await shot_pixels(pg)
            els = await pg.evaluate("""() => [...document.querySelectorAll('#start h1, #start p, #start button, #start button span')].filter(e => e.textContent.trim() && e.getClientRects().length).map(e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return [parseFloat(c.fontSize), Number(c.fontWeight), r.left, r.top, r.right, r.bottom]; })""")
            check('the repo\'s own modules: the start screen shows the fields of FIELDS.list and keeps the lens rules', 1 <= len(ids) <= 2 and px['margin'] == 0 and px['big'] <= 20 and all(e[0] >= 20 and e[1] >= 700 and e[2] >= 40 and e[3] >= 40 and e[4] <= 560 and e[5] <= 560 for e in els), (ids, px))
            okf = []; sizes = []
            for i in ids:
                await pg.click('#' + i); await pg.wait_for_timeout(700); o1 = await pg.evaluate(ONE)
                st = await pg.evaluate("""() => { const t = Date.now(), F = FIELD, P = [], S = F.SPOTS; for (let i = 0; i < 6; i++) { const s = S[(i * 7) % S.length]; P.push({ id: 'p' + i, team: s.side === 'us' ? 'us' : 'them', x: s.x, y: s.y, spot: s.name, seenAt: t - i * 1800, src: i % 3 === 0 ? 'call' : 'spot' }); }
                  P.push({ id: 'c1', team: 'them', x: -F.WIDTH / 2 + 2, y: -F.LENGTH / 2 + 2, seenAt: t, src: 'call' }); P.push({ id: 'c2', team: 'us', x: F.WIDTH / 2 - 2, y: F.LENGTH / 2 - 2, seenAt: t - 2000 });
                  return { alive: { us: 5, them: 5 }, point: { startedAt: t - 20000, lengthSec: 180 }, players: P, shot: { id: 'p1', at: t } }; }""")
                await pg.evaluate("(st) => { __hud.paintAt({ state: st, voice: true }); }", st); o2 = await pg.evaluate(ONE)
                r = await pg.evaluate("__hud.hear('zzzz qqqq xxxx')"); r2 = await pg.evaluate("__hud.hear('Jarvis, who is left?')"); await pg.wait_for_timeout(200); o3 = await pg.evaluate(ONE)
                okf.append((i, one_ok(o1) and one_ok(o2) and one_ok(o3) and (r['parse'] is None or r['said'] == ''), o1['err'] or o2['err'] or o3['err'], o2['margin'], o3['big']))
                sizes.append(dict(await pg.evaluate(SIZE), field=i))
                await pg.go_back(); await pg.wait_for_timeout(200)
            check('the repo\'s own modules: every field opens and the lens rules hold with marks, a callout and a question on it', bool(okf) and all(x[1] for x in okf), okf)
            check('the repo\'s own modules: on every field an enemy mark is a small red mark, 20 to 32 px across as drawn', len(sizes) == len(ids) and marks_small(sizes), sizes)
            await pg.click('#goDemo'); await pg.wait_for_timeout(300)
            sw = await pg.evaluate(SWEEP, dict(ks=list(range(100, 32000, 1500)), headings=[0], fullEvery=3)); h = await pg.evaluate("(() => { const h = __hud(); return [h.paintErrors, h.modErrors, h.modLast]; })()")
            rules('the repo\'s own modules, demo', sw)
            check('the repo\'s own modules: no page error, no paint error, no module error', not perr and h[0] == 0 and h[1] == 0, (perr[:2], h))
            await pg.context.close()

        # ------------------------------------------------------------------ calm (item 9): nothing eases, fades or cross-fades; only a new shot blinks
        if 'anim' in want:
            pg = await live('t4anim', init=CLOCK)
            st = await pg.evaluate(STILL); await pg.evaluate("(st) => { __hud.paintAt({ state: st }); }", st)
            NEW = """(a) => { const st = a.st; if (a.add) st.players.push({ id: 'new1', team: 'them', x: -18, y: -38.5, spot: 'their CAKE', seenAt: Date.now() + 600000 });
              const out = []; for (const dt of a.steps) { __clock.add += dt; const d = __hud.paintAt({ state: st, anim: true }); const m = d.marks.filter(m => m.id === 'new1')[0]; out.push(m ? [Math.round(m.a * 100) / 100, Math.round(m.s * 100) / 100] : null); } return out; }"""
            r = await pg.evaluate(NEW, dict(st=st, add=True, steps=[0, 60, 60, 200]))
            check('a new mark is there at once, whole (no ease-in: nothing on the lens moves that he could take for motion)', r == [[1, 1], [1, 1], [1, 1], [1, 1]], r)
            ROW = """(a) => { const out = []; for (const dt of a.steps) { __clock.add += dt; const d = __hud.paintAt({ state: a.st, anim: true, voice: true }); const roles = d.words.map(w => w.role);
              out.push([roles.includes('msg'), roles.includes('status') || roles.includes('you'), Math.round(d.rowAlpha * 100) / 100, d.msg]); } return out; }"""
            calm = await pg.evaluate("() => { const t = Date.now(); return { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t + 600000 }], shot: null, uavUntil: 0 }; }")
            st = calm; await pg.evaluate("(st) => { __hud.paintAt({ state: st }); }", st); await pg.wait_for_function("__hud.quiet()", timeout=12000)
            await pg.evaluate("(st) => { __hud.paintAt({ state: st }); __hud.hear('jarvis count'); }", st)
            r = await pg.evaluate(ROW, dict(st=st, steps=[0] + [20] * 6))
            check('the bottom row switches from your bunker to a message at once, whole, and never shows both', all(x[0] and not x[1] and x[2] == 1 and x[3] == '3 V 3' for x in r), r)
            r = await pg.evaluate(ROW, dict(st=st, steps=[3200] + [20] * 6))
            check('...and back the same way when the message is over', all(not x[0] and x[1] and x[2] == 1 for x in r), r)
            # nothing blinks: an alarm with a lane and a cover suggestion, held still for three seconds
            alarm = await pg.evaluate("""() => { const t = Date.now(); return { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'a1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000 }, { id: 'a2', team: 'us', x: -18, y: 39, seenAt: t + 600000 } ], shot: null, uavUntil: 0 }; }""")
            r = await pg.evaluate("""(st) => { const seen = new Set(); let d; __hud.paintAt({ state: st }); for (let i = 0; i < 30; i++) { __clock.add += 100; d = __hud.paintAt({ state: st, anim: true }); seen.add(document.getElementById('hud').toDataURL()); }
              return [seen.size, d.msg, d.cover, d.lanes, d.anim]; }""", alarm)
            check('nothing blinks: an open-lane alarm with its cover suggestion is the same picture for 3 s (30 frames)', r[0] == 1 and r[1] == 'OPEN LANE · THEIR S2' and r[2] and r[3] == 1 and r[4] is False, r)
            uav = await pg.evaluate("""() => { const t = __hud.now(); const st = { players: [{ id: 'u1', team: 'them', x: 41, y: -54.5, seenAt: t + 600000 }], uavUntil: t + 8000 }; const out = []; __hud.paintAt({ state: st });
              for (let i = 0; i < 24; i++) { __clock.add += 100; const d = __hud.paintAt({ state: st, anim: true }); out.push([d.msg, d.rowAlpha]); } return [new Set(out.map(x => x[0])).size, out.every(x => x[1] === 1), out[0][0]]; }""")
            check('a message whose words change (the UAV countdown) stays put: only its digits change', uav[0] >= 2 and uav[1] and uav[2].startswith('UAV 0:0'), uav)
            FADE = """(ages) => ages.map(age => { const t = __hud.now(); const d = __hud.paintAt({ state: { players: [{ id: 'f1', team: 'them', x: 0, y: -30, seenAt: t - age }, { id: 'f2', team: 'us', x: 0, y: 30, out: true, outAt: t - age }] }, anim: false });
              return [d.marks.filter(m => m.id === 'f1').map(m => Math.round(m.a * 100) / 100)[0], d.marks.filter(m => m.id === 'f2').map(m => Math.round(m.a * 100) / 100)[0]]; })"""
            r = await pg.evaluate(FADE, [5000, 8900, 9500, 9950, 10050])
            check('a mark stays whole until 10 s and is then gone at once (and so is an X): no last-second fade', r[:4] == [[1, 1]] * 4 and r[4] == [None, None], r)
            # a trail (where an enemy moved from): drawn as it is for 2.5 s, then gone, with no fade in between
            TR = """(a) => { const t = __hud.now(), mk = (y) => ({ me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'm1', team: 'them', x: -30, y: y, seenAt: t + 600000 }] });
              __hud.paintAt({ state: mk(-40) }); const out = []; __hud.paintAt({ state: mk(-20) });
              for (const dt of a) { __clock.add += dt; const d = __hud.paintAt({ state: mk(-20), anim: true }); out.push([d.key.indexOf('trm1') >= 0, document.getElementById('hud').toDataURL()]); }
              return out.map((x, i) => [x[0], i ? x[1] === out[i - 1][1] : null]); }"""
            tr = await pg.evaluate(TR, [0, 800, 800, 800, 300])
            check('an enemy that moved leaves a tail where it came from: the same picture for 2.5 s, then gone at once (no fade)', tr == [[True, None], [True, True], [True, True], [True, True], [False, False]], tr)
            await pg.context.close()

        # ------------------------------------------------------------------ fast (item 9): drawn only when what it shows changes
        if 'perf' in want:
            COUNT = """(() => { const P = CanvasRenderingContext2D.prototype, n = window.__n = { measureText: 0, fillText: 0, stroke: 0, fill: 0, drawImage: 0, createLinearGradient: 0, save: 0 };
              for (const k of Object.keys(n)) { const o = P[k]; P[k] = function () { n[k]++; return o.apply(this, arguments); }; } })();"""
            pg = await live('t4perf', init=COUNT)
            st = await pg.evaluate(STILL); await pg.evaluate(POST, dict(room='t4perf', body=dict(state=st))); await pg.wait_for_timeout(2600)
            a = await pg.evaluate("[Object.assign({}, __n), __hud.perf()]"); await pg.wait_for_timeout(2000); z = await pg.evaluate("[Object.assign({}, __n), __hud.perf()]")
            frames = z[1]['frames'] - a[1]['frames']; paints = z[1]['paints'] - a[1]['paints']; dm = z[0]['measureText'] - a[0]['measureText']
            check('the cost of a frame is measured and shown in __hud().perf (%.2f ms a paint, %.2f ms a step, %d frames/s, here)' % (z[1]['paintMs'], z[1]['stepMs'], z[1]['fps']),
                  0 < z[1]['paintMs'] < 8 and 0 <= z[1]['stepMs'] < 4 and z[1]['fps'] > 5 and (await pg.evaluate("__hud().perf.frames")) >= z[1]['frames'], z[1])
            check('a lens on which nothing changes is not drawn again: %d paints in %d frames over 2 s (v0.4: about 20)' % (paints, frames), paints == 0 and frames > 60, (paints, frames))
            check('nothing is measured twice: no text is measured in a steady frame (%d calls in 2 s)' % dm, dm == 0 and z[0]['createLinearGradient'] == 0, (dm, z[0]))
            # in play: ages tick once a second each, and the lens is drawn for each tick, and for nothing else
            AGED = """() => { const t = __hud.now(); return { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'e1', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t - 1200 }, { id: 't1', team: 'us', x: -18, y: 39, seenAt: t + 600000 } ], shot: null, uavUntil: 0 }; }"""
            st = await pg.evaluate(AGED); await pg.evaluate(POST, dict(room='t4perf', body=dict(state=st))); await pg.wait_for_timeout(600)
            a = await pg.evaluate("[Object.assign({}, __n), __hud.perf()]"); await pg.wait_for_timeout(3000); z = await pg.evaluate("[Object.assign({}, __n), __hud.perf()]")
            frames = z[1]['frames'] - a[1]['frames']; paints = z[1]['paints'] - a[1]['paints']
            per = (z[0]['fillText'] - a[0]['fillText']) / max(1, paints), (z[0]['stroke'] - a[0]['stroke']) / max(1, paints), (z[0]['drawImage'] - a[0]['drawImage']) / max(1, paints)
            check('in play, one age on the lens: drawn once a second, when the age ticks: %d paints in %d frames over 3 s' % (paints, frames), 2 <= paints <= 4 and frames > 100, (paints, frames))
            check('the field is not redrawn stroke by stroke: one picture, %.0f strokes and %.0f words a paint' % (per[1], per[0]), 0.9 <= per[2] <= 1.1 and per[1] <= 20 and per[0] <= 12, per)
            # a shot: the ring blinks three times (6 changes), then holds; the lens is not drawn every frame
            body = await pg.evaluate("""() => { const t = Date.now(); return { state: { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000 }], shot: { id: 'e1', at: t } } }; }""")
            a = await pg.evaluate("__hud.perf()"); await pg.evaluate(POST, dict(room='t4perf', body=body)); await pg.wait_for_timeout(3400); z = await pg.evaluate("__hud.perf()")
            frames = z['frames'] - a['frames']; paints = z['paints'] - a['paints']
            check('a shot, from start to end (3.4 s): the ring\'s blinks and the start and end of the shot are drawn, nothing else: %d paints in %d frames (v0.4: every frame, about 200)' % (paints, frames), 7 <= paints <= 11 and frames > 120, (paints, frames))
            await pg.context.close()
            # the lens never shows a stale picture: at every frame of 12 s of the demo (marks moving, ages, a shot, UAV) and of a
            # live point, what is on the lens is exactly what a full paint at that frame's time draws
            STALE = """(ms) => new Promise(res => { const out = []; const t0 = performance.now(), p0 = __hud.perf();
              function probe() { out.push(__hud.matches()); if (performance.now() - t0 < ms) requestAnimationFrame(probe); else { const p1 = __hud.perf(); res({ n: out.length, bad: out.filter(x => x !== 0).length, worst: Math.max(...out.map(x => x || 0)), paints: p1.paints - p0.paints, frames: p1.frames - p0.frames }); } }
              requestAnimationFrame(probe); })"""
            pg = await demo(); await pg.evaluate("__hud.paintAt({ demoAt: 6000 })"); r1 = await pg.evaluate(STALE, 12000); await pg.context.close()
            pg = await live('t4stale')
            body = await pg.evaluate("""() => { const t = Date.now(); return { state: { alive: { us: 3, them: 2 }, point: { startedAt: t - 30000, lengthSec: 180 }, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t }, { id: 'e2', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t - 2500 },
              { id: 'c1', team: 'them', x: 16, y: -44.5, spot: 'their MT', seenAt: t - 800, src: 'call' }, { id: 't1', team: 'us', x: -18, y: 39, seenAt: t - 1000 } ], shot: { id: 'e1', at: t } } }; }""")
            await pg.evaluate(POST, dict(room='t4stale', body=body)); r2 = await pg.evaluate(STALE, 5000); await pg.context.close()
            check('never a stale picture: at every frame of 12 s of the demo (%d frames, %d paints) and 5 s of a live point with a shot (%d frames, %d paints) the lens showed exactly what a full paint draws' % (r1['n'], r1['paints'], r2['n'], r2['paints']),
                  r1['bad'] == 0 and r2['bad'] == 0 and r1['n'] > 300 and r2['n'] > 120 and r1['paints'] < r1['frames'] / 4, (r1, r2))

        # ------------------------------------------------------------------ which end he starts from: the map is its mirror image
        if 'flip' in want:
            FLIP = """() => { const h = __hud(), d = h.dbg || {}; return { side: h.side, between: h.between, rim: d.rim || [], msg: d.msg,
              rimAt: (d.words || []).filter(w => w.role === 'rim' && /[A-Z]/.test(w.t)).map(w => [w.t, Math.round((w.box[0] + w.box[2]) / 2)]),
              marks: (d.marks || []).map(m => [m.id, Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10]), me: (d.meAt || [0, 0]).map(v => Math.round(v * 10) / 10),
              keep: localStorage.getItem('shud.side.' + (h.field || 'demo')) }; }"""
            GAMEF = """(o) => { const t = __hud.now(); return { alive: { us: 3, them: 3 }, point: o.point ? { startedAt: t - 20000, lengthSec: 180 } : null, me: o.me || { x: 0, y: 72, spot: 'BASE' },
              players: o.marks ? [{ id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000 }, { id: 'e2', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t - 3000 },
                { id: 't1', team: 'us', x: 40, y: 50, seenAt: t + 600000 }] : [] }; }"""
            PIC = "(st) => { __hud.paintAt({ state: st }); return document.getElementById('hud').toDataURL(); }"
            SAID = "__tts.spoken.slice(-1)[0] || ''"
            pg = await live('t4flip'); await pg.wait_for_function("__hud.quiet()", timeout=12000)
            idle = await pg.evaluate(GAMEF, {})
            await pg.evaluate(PIC, idle); f0 = await pg.evaluate(FLIP)
            await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(250); f1 = await pg.evaluate(FLIP)
            await pg.wait_for_function("__tts.spoken.length > 1", timeout=8000); s1 = await pg.evaluate(SAID)
            await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(250); f2 = await pg.evaluate(FLIP)
            await pg.wait_for_function("__tts.spoken.includes('Snake on your left.')", timeout=8000)
            check('between points (no point clock, nobody marked, you on your base) a swipe right says the snake is on your right: the map turns, the lens and Jarvis say so, it is remembered for the field; a swipe left puts it back',
                  f0['between'] is True and f0['side'] == 'left' and f1['side'] == 'right' and f1['msg'] == 'SNAKE ON RIGHT' and s1 == 'Snake on your right.' and f1['keep'] == 'R' and f1['rim'] == ['DORITO', 'ENEMY', 'SNAKE']
                  and f2['side'] == 'left' and f2['msg'] == 'SNAKE ON LEFT' and f2['keep'] == 'L' and f2['rim'] == ['SNAKE', 'ENEMY', 'DORITO'], (f0['between'], f1, s1, f2['side'], f2['keep']))
            bad = []
            for tag, o in (('a point clock running', dict(point=True)), ('enemies and a teammate marked', dict(marks=True)), ('you off your base (D2)', dict(me={'x': 46, 'y': 35, 'spot': 'D2'}))):
                st = await pg.evaluate(GAMEF, o); ref = await pg.evaluate(PIC, st); n0 = await pg.evaluate("__tts.spoken.length")
                for key in ('ArrowRight', 'ArrowLeft', 'ArrowRight'): await pg.keyboard.press(key)
                await pg.wait_for_timeout(200); after = await pg.evaluate(PIC, st); h = await pg.evaluate(FLIP); n1 = await pg.evaluate("__tts.spoken.length")
                if not (after == ref and h['side'] == 'left' and h['between'] is False and n1 == n0): bad.append((tag, h['side'], h['between'], after == ref, n1 - n0))
            check('during a point (a point clock, a mark on the lens, or you off your base) a swipe left or right changes nothing: same picture to the pixel, nothing said', not bad, bad)
            # by voice
            await pg.evaluate(PIC, idle); await pg.wait_for_function(QUIET, timeout=12000); r1 = await pg.evaluate("__hud.hear('switch sides')"); f3 = await pg.evaluate(FLIP)
            await pg.wait_for_function("__hud.quiet()", timeout=12000); r1b = await pg.evaluate("__hud.hear('switch sides')"); f3b = await pg.evaluate(FLIP)
            check('between points "switch sides" works without the wake word, both ways', r1['said'] == 'Switched. Snake on your right.' and r1['shown'] == 'SNAKE ON RIGHT' and f3['side'] == 'right'
                  and r1b['said'] == 'Switched. Snake on your left.' and f3b['side'] == 'left', (r1['said'], f3['side'], r1b['said'], f3b['side']))
            game = await pg.evaluate(GAMEF, dict(marks=True, point=True, me={'x': 46, 'y': 35, 'spot': 'D2'}))
            await pg.wait_for_function("__hud.quiet()", timeout=12000)
            ref = await pg.evaluate(PIC, game); a = await pg.evaluate(FLIP); n0 = await pg.evaluate("__tts.spoken.length")
            r2 = await pg.evaluate("__hud.hear('switch sides')"); await pg.wait_for_timeout(300); after = await pg.evaluate(PIC, game); n1 = await pg.evaluate("__tts.spoken.length")
            check('mid-point "switch sides" without "Jarvis" is ignored: nothing changes, nothing is said', r2.get('ignored') is True and r2['said'] == '' and after == ref and n1 == n0 and (await pg.evaluate(FLIP))['side'] == 'left', (r2, after == ref, n1 - n0))
            r3 = await pg.evaluate("__hud.hear('Jarvis, switch sides')"); await pg.evaluate(PIC, game); b_ = await pg.evaluate(FLIP)
            check('mid-point "Jarvis, switch sides" turns the map, says so and is remembered', r3['parse']['command'] == 'flip' and r3['said'] == 'Switched. Snake on your right.' and b_['side'] == 'right' and b_['keep'] == 'R', (r3['said'], b_['side'], b_['keep']))
            am, bm = dict((m[0], m[1:]) for m in a['marks']), dict((m[0], m[1:]) for m in b_['marks'])
            mirrored = sorted(am) == sorted(bm) == ['e1', 'e2', 't1'] and all(abs(bm[k][0] - (600 - am[k][0])) <= 0.6 and abs(bm[k][1] - am[k][1]) <= 0.6 for k in am)
            check('everything follows: every mark and your own marker are drawn at their mirror image (x -> 600 - x), at the same height', mirrored and abs(b_['me'][0] - (600 - a['me'][0])) <= 0.6 and b_['me'][1] == a['me'][1], (a['marks'], b_['marks'], a['me'], b_['me']))
            ra, rb = dict(a['rimAt']), dict(b_['rimAt'])
            check('...the side labels swap places and keep their own counts (the enemy on the snake side is counted on SNAKE, now on the right)', a['rim'] == ['SNAKE 1', 'ENEMY', 'DORITO 1'] and b_['rim'] == ['DORITO 1', 'ENEMY', 'SNAKE 1']
                  and ra.get('SNAKE', 999) < 300 < ra.get('DORITO', 0) and rb.get('DORITO', 999) < 300 < rb.get('SNAKE', 0), (a['rim'], b_['rim'], ra, rb))
            # the field between its two side strips (x 128 to 472: the strips hold the words SNAKE and DORITO, which trade places)
            MASK0 = """(st) => { __hud.paintAt({ state: st }); const d = document.getElementById('hud').getContext('2d').getImageData(128, 125, 344, 390).data, m = new Uint8Array(344 * 390);
              for (let i = 0; i < m.length; i++) m[i] = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] > 150 ? 1 : 0; window.__m0 = m; let n = 0; for (const v of m) n += v; return n; }"""
            MASK1 = """(st) => { __hud.paintAt({ state: st }); const d = document.getElementById('hud').getContext('2d').getImageData(128, 125, 344, 390).data, m0 = window.__m0; let lit = 0, bad = 0;
              for (let y = 0; y < 390; y++) for (let x = 0; x < 344; x++) { const i = y * 344 + x, b = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] > 150 ? 1 : 0, a = m0[y * 344 + 343 - x]; if (a || b) { lit++; if (a !== b) bad++; } } return [lit, bad]; }"""
            await pg.wait_for_function(QUIET, timeout=12000); n_right = await pg.evaluate(MASK0, idle); r = await pg.evaluate("__hud.hear('Jarvis, switch sides')"); mm = await pg.evaluate(MASK1, idle)
            check('...the field itself is drawn as its mirror image (%d lit pixels, %d differ from the mirror)' % (mm[0], mm[1]), n_right > 3000 and mm[0] > 3000 and mm[1] <= 0.03 * mm[0], (n_right, mm))
            # the modules are told, so any left / right in what Jarvis says can follow
            await pg.wait_for_function(QUIET, timeout=12000); await pg.evaluate("__hud.hear('Jarvis, switch sides')")
            await pg.evaluate("(() => { const p = CALLOUTS.parse; window.__pctx = null; CALLOUTS.parse = function (t, c) { window.__pctx = c; return p.apply(this, arguments); }; })()")
            await pg.wait_for_function(QUIET, timeout=12000); await pg.evaluate("__hud.hear('snake fifty')"); await pg.evaluate("(st) => { __hud.paintAt({ state: st, voice: true }); }", game)
            cx = await pg.evaluate("[window.__pctx && window.__pctx.snake, window.__pctx && window.__pctx.flip, VOICE.__log.lastCtx && VOICE.__log.lastCtx.snake, __hud().side]")
            check('CALLOUTS.parse and VOICE.update are told which side the snake is on (ctx.snake, ctx.flip)', cx == ['right', True, 'right', 'right'], cx)
            # remembered for each field
            await pg.go_back(); await pg.wait_for_timeout(300)
            TAGS = "[...document.querySelectorAll('#fields button')].map(b => [b.id, b.querySelector('.side .lbl').textContent])"
            tg = await pg.evaluate(TAGS)
            await pg.click('#go-maui'); await pg.wait_for_timeout(600); m1 = await pg.evaluate(FLIP); await pg.go_back(); await pg.wait_for_timeout(300)
            await pg.click('#go-sunol'); await pg.wait_for_timeout(600); s1_ = await pg.evaluate(FLIP); await pg.go_back(); await pg.wait_for_timeout(200)
            check('remembered for each field: the start screen shows MAUI with the snake on the right, SUNOL as before; MAUI opens turned from the first frame, SUNOL does not',
                  tg == [['go-maui', 'SNAKE RIGHT'], ['go-sunol', 'SNAKE LEFT']] and m1['side'] == 'right' and m1['rim'][0].split()[0] == 'DORITO' and s1_['side'] == 'left' and s1_['rim'][0].split()[0] == 'SNAKE', (tg, m1['side'], m1['rim'], s1_['side'], s1_['rim']))
            await pg.context.close()
            # a field map with pieces on the 50 that are not on the line: from the other end they are turned around
            lay = await (await hud_page(b, PAGE, errors)).evaluate("""() => (window.__fetch || fetch)('layout?room=t4flipmid', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout: { name: 'Odd middle', width: 120, length: 150,
              pieces: [{ type: 'can', x: 0, y: 50, label: 'HOME' }, { type: 'temple', x: 20, y: 8, rot: 20, mid: true }, { type: 'maya', x: -20, y: 4, rot: 10, mid: true }, { type: 'dorito', x: 40, y: 30, rot: 0 }] } }) }).then(r => r.status)""")
            PIECES = "FIELD.layout.pieces.map(p => [p.type, p.x, p.y, p.rot, !!p.mid])"
            pg = await hud_page(b, url('t4flipmid'), errors, init="try { localStorage.setItem('shud.side.maui', 'R'); } catch (e) {}"); await start(pg, '#go-maui'); await pg.wait_for_timeout(700)
            pc = await pg.evaluate(PIECES); await pg.wait_for_function(QUIET, timeout=12000); await pg.evaluate("__hud.hear('Jarvis, switch sides')"); pc2 = await pg.evaluate(PIECES)
            check('from the other end a piece on the 50 that is not on the line is on the other side of it and turned around; the pieces the model mirrors stay as they are',
                  lay in (200, 204) and ['temple', 20, -8, -20, True] in pc and ['maya', -20, -4, 170, True] in pc and ['dorito', 40, 30, 0, False] in pc and ['temple', 20, 8, 20, True] in pc2 and ['maya', -20, 4, 10, True] in pc2, (lay, pc, pc2))
            await pg.context.close()
            # the start screen
            pg = await hud_page(b, PAGE, errors); await pg.wait_for_timeout(300)
            tg0 = await pg.evaluate(TAGS); geo = await pg.evaluate("""() => { const b = document.activeElement, r = e => { const q = e.getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; }; return [r(b), r(b.querySelector('.nm')), r(b.querySelector('.side'))]; }""")
            ov = [] if geo[1][3] <= geo[2][1] and geo[0][0] < geo[2][0] and geo[2][2] < geo[0][2] and geo[2][3] < geo[0][3] else [geo]
            await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowRight'); tg1 = await pg.evaluate(TAGS); fo = await pg.evaluate("document.activeElement.id")
            await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowLeft'); await pg.keyboard.press('ArrowRight'); tg2 = await pg.evaluate(TAGS); fo2 = await pg.evaluate("document.activeElement.id")
            await pg.keyboard.press('ArrowUp'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(600); h = await pg.evaluate(FLIP)
            check('start screen: the focused field says ‹ SNAKE LEFT › under its name, inside its card; a swipe right on SUNOL makes it ‹ SNAKE RIGHT ›; on DEMO a swipe does nothing; SUNOL then opens turned',
                  tg0 == [['go-maui', 'SNAKE LEFT'], ['go-sunol', 'SNAKE LEFT']] and not ov and tg1 == [['go-maui', 'SNAKE LEFT'], ['go-sunol', 'SNAKE RIGHT']] and fo == 'go-sunol'
                  and tg2 == tg1 and fo2 == 'goDemo' and h['side'] == 'right' and h['rim'][:1] == ['DORITO'], (tg0, ov, tg1, fo, tg2, fo2, h['side'], h['rim']))
            await pg.context.close()
            # the parked ring view: the labels ride the ring the other way round, and the map turns with his head the same way
            pg = await hud_page(b, url(ring=True), errors, init="try { localStorage.setItem('shud.side.demo', 'R'); } catch (e) {}"); await start(pg, '#goDemo')
            RING = "(h) => { const d = __hud.paintAt({ demoAt: 5000, heading: h }); return { side: __hud().side, marks: d.marks.map(m => [m.id, Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10]), rim: d.words.filter(w => w.role === 'rim' && /[A-Z]/.test(w.t)).map(w => [w.t, Math.round((w.box[0] + w.box[2]) / 2)]) }; }"
            await pg.wait_for_function(QUIET, timeout=12000); q1 = await pg.evaluate(RING, 0); q2 = await pg.evaluate(RING, 40); await pg.evaluate("__hud.hear('Jarvis, switch sides')")
            await pg.evaluate('window.__alpha = 180'); await pg.wait_for_timeout(300); q3 = await pg.evaluate(RING, -40)      # he turns round: from the new end their base is the other way
            r1, m2, m3 = dict(q1['rim']), dict((m[0], m[1:]) for m in q2['marks']), dict((m[0], m[1:]) for m in q3['marks'])
            same = sorted(m2) == sorted(m3) and len(m2) >= 4 and all(abs(m2[k][0] - (600 - m3[k][0])) <= 0.8 and abs(m2[k][1] - m3[k][1]) <= 0.8 for k in m2)
            check('ring view from the other end: DORITO on the left of the ring and SNAKE on the right; turned 40 degrees one way it is the exact mirror image of the near end turned 40 degrees the other way (each from facing their base)',
                  q1['side'] == 'right' and r1.get('DORITO', 999) < 300 < r1.get('SNAKE', 0) and same and q3['side'] == 'left', (q1['rim'], same, len(m2)))
            await pg.context.close()
            pg = await hud_page(b, url(ring=True), errors, sign=0, init="try { localStorage.setItem('shud.side.demo', 'R'); } catch (e) {}")
            await pg.click('#goDemo'); await pg.evaluate(ORI); await pg.evaluate('window.__alpha = 30'); await pg.wait_for_timeout(500)
            await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200); c1 = await pg.evaluate("__hud().calStep")
            await pg.evaluate('window.__alpha = 120'); await pg.wait_for_timeout(400)                    # from the other end the dorito side is on his LEFT
            await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); c2 = await pg.evaluate("(() => { const h = __hud(); return [h.sign, h.calStep]; })()")
            await pg.evaluate('window.__alpha = 0'); await pg.wait_for_timeout(900); hd = await pg.evaluate("__hud().heading")
            check('ring view, compass calibrated from the other end (dorito side on his left): this sensor is read as normal, and a turn to the right still reads as a turn to the right',
                  c1 == 'side' and c2 == [1, None] and abs(hd - 30) < 2, (c1, c2, round(hd, 1)))
            await pg.context.close()

        # ------------------------------------------------------------------ one talker per room: the glasses and a phone in one room
        # The v0.4 server's rule is stood in for by tests/lead_server.js (a proxy in front of the real server.js).
        if 'lead' in want:
            LS = LeadServer().start()
            async def until(pg_, js, ms):
                try: await pg_.wait_for_function(js, timeout=ms); return True
                except Exception: return False
            try:
                async def lens_at(room, w=600, h=600, mic='ok', touch=False, extra=''):
                    ctx = await lens_context(b, width=w, height=h, mic=mic, touch=touch)
                    pg = await ctx.new_page(); watch(pg, errors, 'lead-' + room)
                    await pg.goto(LS.base + PAGE + '?room=' + room + extra); await pg.wait_for_selector('#goDemo'); await pg.click('#go-maui'); await pg.wait_for_timeout(300)
                    return pg
                HF = '&handsfree=1'                                 # a phone that listens hands-free as the glasses do (the v0.4 way; here to test the talker rule)
                LEAD = """(() => { const h = __hud(); return Object.assign({}, h.lead, { leadMic: h.lead.mic, status: h.dbg && h.dbg.statusNow, msg: h.dbg && h.dbg.msg, mic: h.mic.state, live: !!(window.__sr && __sr.live), spoken: __tts.spoken.slice(),
                  beats: __beats.length, bar: document.getElementById('cMic').lastChild.textContent, talk: [document.getElementById('talkT').textContent, document.getElementById('talk').disabled],
                  voiceChip: document.getElementById('cVoice').lastChild.textContent, starts: window.__sr ? __sr.starts : -1 }); })()"""
                SPOT = "(a) => (window.__fetch || fetch)('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: Date.now(), state: { alive: { us: 3, them: a.them }, me: { x: 46, y: 35, spot: 'D2' }, players: [] } }) }).then(r => r.status)"
                ga = await lens_at('t4lead'); await ga.wait_for_timeout(2500)
                ph = await lens_at('t4lead', 390, 844, touch=True, extra=HF); await until(ph, "__hud().lead.other === true", 4000); await ph.wait_for_timeout(350); pv = (await ph.evaluate(DBG))['msg']; await ph.wait_for_timeout(1700)
                A = await ga.evaluate(LEAD); P = await ph.evaluate(LEAD)
                check('two lenses started in one room: only the talker says the start line ("Jarvis online"); the other one has not said a word (both taps unlocked speech)',
                      [x for x in A['spoken'] if 'Jarvis online' in x] == ['Jarvis online. Maui.'] and P['spoken'] == [] and (await ga.evaluate("__tts.unlocks")) >= 1 and (await ph.evaluate("__tts.unlocks")) >= 1, (A['spoken'], P['spoken']))
                bt = await ga.evaluate("__beats.map(b => [b.url, JSON.stringify(b.body), b.status, b.at])")
                gaps = [round((bt[i + 1][3] - bt[i][3]) / 1000.0, 1) for i in range(len(bt) - 1)]
                check('each lens says "I am here" every 2 s, as {lead: {id, mic}} with mic = its recogniser is running (answered 204)',
                      len(bt) >= 3 and all(x[0] == 'state?room=t4lead' and x[2] == 204 and isinstance(json.loads(x[1])['lead']['mic'], bool) for x in bt) and json.loads(bt[-1][1]) == {'lead': {'id': A['me'], 'mic': True}} and all(1.5 <= g_ <= 2.6 for g_ in gaps[1:]), (bt[-1][:3] if bt else 'no "I am here" sent', gaps))
                check('the lens that is not the talker says for a few seconds who talks for it (VOICE · GLASSES, in words of 20 px or more)', pv == 'VOICE · GLASSES', pv)
                check('two lenses in one room: the first is the talker; the second (the phone) is a lens only, its recogniser stopped, and its status row does not say NO MIC (the talker hears)',
                      A['id'] == A['me'] and not A['other'] and A['live'] and P['id'] == A['me'] and P['other'] and P['deaf'] and not P['live'] and P['mic'] == 'off'
                      and P['status'] in ('NO SPOTTER', 'LIVE') and P['bar'] == 'MIC · GLASSES' and P['voiceChip'] == 'VOICE · GLASSES' and A['status'] in ('NO SPOTTER', 'LIVE'), (A, P))
                n_a, n_p = len(A['spoken']), len(P['spoken'])
                await ga.evaluate(SPOT, dict(room='t4lead', them=3)); await ga.wait_for_timeout(900); await ga.evaluate(SPOT, dict(room='t4lead', them=2))
                await until(ga, "__tts.spoken.includes('Enemy down. 2 left.')", 8000); await ph.wait_for_timeout(200)
                P2 = await ph.evaluate(LEAD); A2 = await ga.evaluate(LEAD)
                check('the talker says what happened; the other lens says nothing but shows the line\'s words on its own lens', 'Enemy down. 2 left.' in A2['spoken'][n_a:] and P2['spoken'][n_p:] == [] and P2['msg'] == 'ENEMY DOWN', (A2['spoken'][n_a:], P2['spoken'][n_p:], P2['msg']))
                r = await ph.evaluate("__hud.hear('snake fifty')"); s_ = await ph.evaluate("__sr.say('snake fifty')"); n0 = await ph.evaluate("__posts.filter(p => p.body.call).length")
                check('the lens only does not act on what its microphone would hear (it is not listening, and a stray result is dropped): the same shout is never posted twice', r.get('deaf') is True and r['parse'] is None and s_ is False and n0 == 0, (r, s_, n0))
                await ph.fill('#say', 'snake fifty'); await ph.keyboard.press('Enter'); await ph.wait_for_timeout(400)
                d = await ph.evaluate(DBG); n1 = await ph.evaluate("__posts.filter(p => p.body.call).length")
                check('typing in the phone bar still works on the lens only: marked, shown, and sent', any(m['kind'] == 'call' for m in d['marks']) and d['msg'] == 'ENEMY · THEIR S50' and n1 == 1, (d['msg'], n1))
                await ga.context.close()
                await until(ph, "(() => { const l = __hud().lead; return l.id === l.me && !!__sr.live; })()", 14000); await ph.wait_for_timeout(200); P3 = await ph.evaluate(LEAD)
                await until(ph, "__hud.quiet()", 12000); n_p = len(await ph.evaluate("__tts.spoken"))
                await ph.evaluate(SPOT, dict(room='t4lead', them=1)); spoke = await until(ph, "__tts.spoken.includes('Enemy down. 1 left.')", 8000)
                check('the talker goes away: within 6 s or so the other lens takes over, listens again and speaks again', P3['id'] == P3['me'] and not P3['deaf'] and P3['mic'] == 'on' and P3['bar'] == 'MIC ON' and P3['voiceChip'] == 'VOICE · PHONE' and spoke, (P3, spoke))
                await ph.context.close()
                # a talker without a microphone (the glasses' browser may have no speech recognition) hands over to one with a microphone
                gn = await lens_at('t4lead2', mic='none'); await gn.wait_for_timeout(2500)
                G0 = await gn.evaluate(LEAD); gb = await gn.evaluate("__beats.map(b => b.body.lead.mic)")
                check('a lens with no microphone says so with a real false in every "I am here" (never missing, never a string)', bool(gb) and all(x is False for x in gb), gb)
                pm = await lens_at('t4lead2', 390, 844, touch=True, extra=HF); await pm.wait_for_timeout(300)
                M0 = await pm.evaluate(LEAD)
                await until(gn, "__hud().lead.other === true", 9000); await gn.wait_for_timeout(300)
                G1 = await gn.evaluate(LEAD); M1 = await pm.evaluate(LEAD)
                await until(gn, "__hud.quiet()", 12000); n_g = len(await gn.evaluate("__tts.spoken"))
                await pm.evaluate(SPOT, dict(room='t4lead2', them=3)); await pm.wait_for_timeout(900); await pm.evaluate(SPOT, dict(room='t4lead2', them=2))
                await until(pm, "__tts.spoken.includes('Enemy down. 2 left.')", 8000); g2 = (await gn.evaluate("__tts.spoken"))[n_g:]
                check('...and the glasses, no longer the talker, say VOICE · PHONE', G1['msg'] == 'VOICE · PHONE', G1['msg'])
                check('a talker with no microphone (mic: false) is replaced by a lens that has one: that one listens and talks; the glasses show the map, stay quiet and do not say NO MIC',
                      G0['id'] == G0['me'] and 'NO MIC' in G0['status'] and M0['live'] and not M0['deaf'] and G1['other'] and G1['deaf'] and 'NO MIC' not in G1['status'] and M1['id'] == M1['me'] and M1['live'] and g2 == [],
                      (G0['status'], M0['live'], G1['other'], G1['status'], M1['id'] == M1['me'], g2))
                await gn.context.close(); await pm.context.close()
                # item 10: the phone as it comes (push to talk) next to glasses that listen: it never listens by itself, and its
                # HOLD TO TALK says the glasses hear him (one listener per room)
                gq = await lens_at('t4lead3'); await gq.wait_for_timeout(2500)
                pq = await lens_at('t4lead3', 390, 844, touch=True); await until(pq, "__hud().lead.deaf === true", 5000); await pq.wait_for_timeout(300)
                Q = await pq.evaluate(LEAD); G = await gq.evaluate(LEAD)
                await pq.evaluate("(() => { const t = document.getElementById('talk'), r = t.getBoundingClientRect(); t.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 3, bubbles: true, clientX: r.left + 9, clientY: r.top + 9 })); })()"); await pq.wait_for_timeout(200)
                Q2 = await pq.evaluate(LEAD)
                check('the phone (push to talk) beside glasses that listen: it never starts its own microphone, its HOLD TO TALK is off and says GLASSES HEAR YOU, its strip says VOICE · GLASSES and MIC · GLASSES; the glasses talk and listen',
                      Q['starts'] == 0 and Q['deaf'] and Q['talk'] == ['GLASSES HEAR YOU', True] and Q['voiceChip'] == 'VOICE · GLASSES' and Q['bar'] == 'MIC · GLASSES' and Q2['starts'] == 0
                      and G['id'] == G['me'] and G['live'], (Q, Q2['starts'], G['live']))
                await gq.context.close(); await pq.context.close()
            finally:
                LS.stop()

        # ------------------------------------------------------------------ a feed that arrives late is not "live" (REVIEW finding 7, item H2)
        if 'late' in want:
            from reprolib import DelayProxy
            proxy = await DelayProxy(up=0.05, down=4.0).start()
            try:
                ctx = await lens_context(b); pg = await ctx.new_page(); watch(pg, errors, 'late')
                await pg.goto(proxy.base() + PAGE + '?room=t4late', timeout=60000); await pg.wait_for_selector('#goDemo', timeout=60000); await pg.wait_for_timeout(5000)
                await pg.click('#go-maui'); await pg.wait_for_timeout(9000)
                now = await (await hud_page(b, PAGE, errors)).evaluate("(window.__fetch || fetch)('state?room=t4late').then(r => r.json()).then(j => j.serverNow)")
                st = dict(alive={'us': 3, 'them': 3}, me={'x': 46, 'y': 35, 'spot': 'D2'}, players=[{'id': 'e1', 'team': 'them', 'x': 41, 'y': -54.5, 'spot': 'their D1', 'seenAt': now}])
                poster = await hud_page(b, PAGE, errors)
                await poster.evaluate(POST, dict(room='t4late', body=dict(state=st))); seen = now
                samples = []
                for i in range(26):
                    await asyncio.sleep(0.5)
                    if i % 3 == 0: await poster.evaluate(POST, dict(room='t4late', body=dict(ping=True)))
                    d = await pg.evaluate(DBG); real = ((await poster.evaluate("(window.__fetch || fetch)('state?room=t4late').then(r => r.json()).then(j => j.serverNow)")) - seen) / 1000.0
                    h = await pg.evaluate("(() => { const h = __hud(); return [h.rtt, h.slow]; })()")
                    words = [w for w in (await pg.evaluate("__hud().dbg.words.map(w => w.t)"))]
                    samples.append((round(real, 1), d['noSignal'], d['statusNow'], (d['e'] or [[None, None]])[0][1], words, h))
                solid = [s for s in samples if s[3] == 'now']; late = [s for s in samples if s[3] is not None and s[0] >= 10]
                check('everything arrives 4 s late: the lens says NO SIGNAL · LINK TOO SLOW, never LIVE, and draws nothing as "seen now" or past 10 s',
                      all(s[1] for s in samples) and not any(s[2] == 'LIVE' for s in samples) and any('LINK TOO SLOW' in s[4] for s in samples) and not solid and not late,
                      [(s[0], s[1], s[2], s[3], s[5]) for s in samples[::5]])
                await pg.context.close(); await poster.context.close()
            finally:
                await proxy.stop()
            # a host waking up: the first answer of the live link takes 5 s. It is waited for, not opened again and again
            ctx = await lens_context(b); slow = {'n': 0}
            async def late_open(route):
                slow['n'] += 1; await asyncio.sleep(5.0)
                try: await route.continue_()
                except Exception: pass
            await ctx.route('**/events?room=t4wake', late_open)
            pg = await ctx.new_page(); watch(pg, errors, 'wake', quiet=('ERR_',)); await pg.goto(BASE + url('t4wake')); await pg.wait_for_selector('#goDemo'); await start(pg, '#go-maui')
            await pg.wait_for_timeout(7500); d = await pg.evaluate(DBG)
            check('a live link whose first answer takes 5 s (a host waking up) is waited for: the map is up by itself after 7.5 s, the link opened once', d['noSignal'] is False and slow['n'] == 1, (d['noSignal'], slow['n']))
            await ctx.close()
            # the clock: the reading that travelled fastest is the clock; a message that is late by more than 3 s is no sign of life
            pg = await live('t4late2')
            r = await pg.evaluate("""() => new Promise(res => { const out = []; let n = 0; const T = setInterval(() => { const h = __hud(); out.push([h.dbg.noSignal, h.slow]); if (++n === 12) { clearInterval(T); res(out); } }, 250); })""")
            check('a link with no delay is never called slow (12 looks over 3 s)', not any(x[0] or x[1] for x in r), r)
            await pg.context.close()

        # ------------------------------------------------------------------ the display off (the page hidden): Jarvis keeps following the game (REVIEW finding 9, item H8)
        if 'hidden' in want:
            HIDE = "(h) => { Object.defineProperty(document, 'hidden', { get: () => h, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => h ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }"
            pg = await live('t4hide')
            st = await pg.evaluate("() => ({ alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [] })")
            await pg.evaluate(POST, dict(room='t4hide', body=dict(state=st))); await pg.wait_for_timeout(2200)
            said0 = await pg.evaluate("__tts.spoken.slice()")
            check('Start in live mode, the link never lost: "Link back" is not said', not any('Link back' in s_ for s_ in said0) and not any('No signal' in s_ for s_ in said0), said0)
            await pg.wait_for_function("__hud.quiet()", timeout=12000); n0 = len(said0)
            await pg.evaluate(HIDE, True); await pg.wait_for_timeout(500)
            lit = await pg.evaluate(PIXELS)
            st2 = await pg.evaluate("() => { const t = __hud.now(); return { alive: { us: 3, them: 2 }, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t }], shot: { id: 'e1', at: t } }; }")
            await pg.evaluate(POST, dict(room='t4hide', body=dict(state=st2))); await pg.evaluate(POST, dict(room='t4hide', body=dict(ping=True)))
            await pg.wait_for_timeout(4000)
            said1 = (await pg.evaluate("__tts.spoken.slice()"))[n0:]; h1 = await pg.evaluate("(() => { const h = __hud(); return [h.hidden, h.mic.state]; })()")
            check('display off (page hidden): the lens is black, the microphone is off, and Jarvis still says what happens: the shot and the count (the link stays open)',
                  lit['total'] == 0 and any('Shooting at you' in s_ for s_ in said1) and 'Enemy down. 2 left.' in said1 and h1 == [True, 'off'], (lit['total'], said1, h1))
            n1 = len(await pg.evaluate("__tts.spoken"))
            await pg.evaluate(HIDE, False); await pg.wait_for_timeout(120); d = await pg.evaluate(DBG)
            await pg.wait_for_timeout(3500); said2 = (await pg.evaluate("__tts.spoken.slice()"))[n1:]; h2 = await pg.evaluate("(() => { const h = __hud(); return [h.hidden, h.mic.state]; })()")
            check('display on again (the server up the whole time): the map at once, no NO SIGNAL, no "No signal" or "Link back", the microphone back on',
                  d['noSignal'] is False and len(d['e']) == 1 and not any('No signal' in s_ or 'Link back' in s_ for s_ in said2) and h2 == [False, 'on'], (d['noSignal'], d['e'], said2, h2))
            await pg.context.close()

        # ------------------------------------------------------------------ the rest of the review's list for this page
        if 'review' in want:
            # H9: the server forgot his field (a host that does not keep its disk): the lens keeps it, and gives it back
            lay = await (await hud_page(b, PAGE, errors)).evaluate("""() => (window.__fetch || fetch)('layout?room=t4keep', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ layout: { name: 'Kept map', width: 110, length: 140, savedAt: Date.now(),
              pieces: [{ type: 'can', x: 0, y: 50, label: 'HOME' }, { type: 'temple', x: 20, y: 30, rot: 0 }] } }) }).then(r => r.status)""")
            pg = await live('t4keep'); await pg.wait_for_timeout(500)
            f0 = await pg.evaluate("[FIELD.NAME, FIELD.WIDTH, __hud().layoutFrom]")
            server_stop(); await asyncio.sleep(1.0)
            if os.path.exists(SRV.data): os.remove(SRV.data)
            server_start(); await pg.wait_for_timeout(6500)
            f1 = await pg.evaluate("[FIELD.NAME, FIELD.WIDTH, __hud().layoutFrom]"); d = await pg.evaluate(DBG)
            back = await pg.evaluate("(window.__fetch || fetch)('layout?room=t4keep').then(r => r.json()).then(m => m.layout && [m.layout.name, m.layout.width])")
            check('the server restarts without its data file: the lens keeps his field (not the template, not the stand-in), and the server is given it back',
                  lay in (200, 204) and f0 == ['Kept map', 110, 'room'] and f1 == f0 and d['noSignal'] is False and back == ['Kept map', 110], (lay, f0, f1, back))
            await pg.context.close()
            # H10: his own bunker, set by voice: one lost request, or the spotter's older copy, does not move him back
            ctx = await lens_context(b); gate = {'n': 0}
            async def drop_first_me(route):
                rq = route.request
                try: body = json.loads(rq.post_data or '{}')
                except Exception: body = {}
                mine = isinstance(body, dict) and (('me' in body and set(body.keys()) <= {'me', 'sentAt'}) or any(isinstance(e_, dict) and e_.get('t') == 'me' for e_ in ((body.get('call') or {}).get('events') or [])))
                if rq.method == 'POST' and mine:                                    # his bunker: the callout itself, or the {me} sent again
                    gate['n'] += 1
                    if gate['n'] == 1: await route.abort(); return
                await route.continue_()
            await ctx.route('**/state?room=t4me', drop_first_me)
            pg = await ctx.new_page(); watch(pg, errors, 't4me', quiet=('ERR_FAILED',)); await pg.goto(BASE + url('t4me')); await pg.wait_for_selector('#goDemo'); await start(pg, '#go-maui')
            st = await pg.evaluate("() => ({ alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [] })")
            await pg.evaluate(POST, dict(room='t4me', body=dict(state=st))); await pg.wait_for_timeout(500)
            rev = await pg.evaluate("(window.__fetch || fetch)('state?room=t4me').then(r => r.json()).then(j => j.state && j.state.updatedAt)")
            await pg.wait_for_function(QUIET, timeout=12000); r = await pg.evaluate("__hud.hear(\"I'm in dorito three\")"); await pg.wait_for_timeout(200)
            older = dict(st, updatedAt=rev) if rev else st                                                     # a v0.4 spotter page says which state it drew from
            await pg.evaluate(POST, dict(room='t4me', body=dict(state=older))); await pg.wait_for_timeout(500)    # the spotter's phone still had him in D2
            d1 = await pg.evaluate(DBG)
            await pg.wait_for_timeout(3000); d2 = await pg.evaluate(DBG)
            sv = await pg.evaluate("(window.__fetch || fetch)('state?room=t4me').then(r => r.json()).then(j => j.state.me && j.state.me.spot)")
            check('"I\'m in dorito three", his own post lost once and the spotter\'s older copy (D2) arriving after it: the lens stays on D3, and the server has D3 a moment later',
                  r['shown'] == 'YOU · D3' and d1['at'] == 'D3' and d2['at'] == 'D3' and sv == 'D3' and gate['n'] >= 2, (r['shown'], d1['at'], d2['at'], sv, gate['n']))
            await ctx.close()
            # H3 / repro 17 (REVIEW finding 6): an age tag or an older mark never paints over a live mark, in either view
            r17 = []
            for view, a in (('full', dict(heading=0, me={'x': -51.4, 'y': 25, 'spot': 'S1'}, fresh={'id': 'f1', 'x': 36, 'y': -32}, others=[{'id': 'o1', 'x': 46, 'y': -32.5, 'spot': 'their D2', 'age': 5000}])),
                            ('ring', dict(heading=90, me={'x': 0, 'y': 62.5, 'spot': 'HOME'}, fresh={'id': 'f2', 'x': -51.4, 'y': -5, 'spot': 'their S50'}, others=[{'id': 'o2', 'x': -51.4, 'y': -15, 'spot': 'their S2', 'age': 5000}]))):
                pg = await hud_page(b, url('t4r17' + view, ring=(view == 'ring')), errors); await start(pg, '#go-maui')
                r17.append((view, await pg.evaluate(KEPT, dict(a, r=E_RING + 1)))); await pg.context.close()
            check('repro 17, full field and ring view (head turned 90 degrees): a live enemy 10 ft from a 5 s old mark is drawn whole; the old one keeps its age tag', all(k['kept'] >= 0.98 and k['lit'] > 180 and len(k['e']) == 2 and len(k['tags']) == 1 for _, k in r17), r17)
            # H11: the plain voice (no voice.js) calls one shot once, however often the spotter's phone sends it again slightly moved
            pg = await hud_page(b, url('t4shot'), errors, quiet=('404',), missing=('voice',)); await start(pg, '#go-maui'); await pg.wait_for_timeout(2500)
            await pg.wait_for_function(QUIET, timeout=12000); await pg.wait_for_timeout(1000)       # the greeting is over, and so is the plain voice's 1.8 s gap after it
            SHOT = "(at) => ({ alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: at }], shot: { id: 'e1', at: at } })"
            t0 = await pg.evaluate("__hud.now()")
            for k in range(4):                                                                       # the same shot, each copy 0.3 s later than the one before, coming in
                await pg.evaluate(POST, dict(room='t4shot', body=dict(state=await pg.evaluate(SHOT, t0 + 300 * k)))); await pg.wait_for_timeout(800)   # over 2.4 s (more than the 1.8 s gap)
            await pg.wait_for_timeout(2200); s1 = [x for x in await pg.evaluate("__tts.spoken") if x.startswith('Shot')]
            await pg.evaluate(POST, dict(room='t4shot', body=dict(state=await pg.evaluate(SHOT, await pg.evaluate("__hud.now()")))))
            await pg.wait_for_timeout(2600); s2 = [x for x in await pg.evaluate("__tts.spoken") if x.startswith('Shot')]
            check('the plain voice: one shot sent four times, its time moved a little each time, is called once; a shot 4 s later is called again', len(s1) == 1 and len(s2) == 2, (s1, s2))
            await pg.context.close()
            # H12: the "no compass" check of one Start does not fire into the next (parked ring view)
            pg = await hud_page(b, url(ring=True), errors, sign=0)
            await pg.click('#goDemo'); await pg.wait_for_timeout(1000); await pg.go_back(); await pg.wait_for_timeout(200)
            await pg.click('#goDemo'); await pg.wait_for_timeout(1500)
            c1 = await pg.evaluate("(() => { const h = __hud(); return [h.calStep, h.dbg.msg]; })()")
            await pg.wait_for_timeout(1300); c2 = await pg.evaluate("(() => { const h = __hud(); return [h.calStep, h.dbg.msg]; })()")
            check('ring view, Start, Back and Start again within 2.5 s: the first Start\'s "no compass" check does not cut the second one short', c1[0] == 'base' and c1[1] == 'FACE THEIR BASE · TAP' and c2[0] is None, (c1, c2))
            await pg.context.close()
            # H7 (already gone in this version: no touch gestures on the lens at all): two fingers on a phone change nothing, in either view
            TWO = """(a) => { const cv = document.getElementById('hud'), ev = (type, id, x, y, primary) => cv.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, isPrimary: primary, clientX: x, clientY: y, bubbles: true }));
              ev('pointerdown', 1, a.x1, a.y1, true); ev('pointerdown', 2, a.x2, a.y2, false); ev('pointerup', 1, a.x1, a.y1, true); ev('pointerup', 2, a.x2, a.y2, false); }"""
            same = []
            for ring in (False, True):
                pg = await hud_page(b, url(ring=ring), errors, width=390, height=844, touch=True); await start(pg, '#goDemo')
                h0 = await pg.evaluate("(() => { const h = __hud(); return [h.view, Math.round(h.heading), h.calStep, h.dbg.msg]; })()")
                await pg.evaluate(TWO, dict(x1=100, y1=200, x2=300, y2=200)); await pg.evaluate(TWO, dict(x1=200, y1=100, x2=200, y2=300)); await pg.wait_for_timeout(500)
                h1 = await pg.evaluate("(() => { const h = __hud(); return [h.view, Math.round(h.heading), h.calStep, h.dbg.msg]; })()")
                same.append(h0 == h1 and '· TAP' not in str(h1[3])); await pg.context.close()
            check('two fingers on a phone\'s lens (a pinch, a thumb resting on it): nothing turns, flips or opens, in the full field or the ring view', all(same), same)

        # ------------------------------------------------------------------ v0.5 item 1 and item 6: what each thing looks like, measured on the lens
        if 'look' in want:
            pg = await live('t4look', init=INK)
            ME_FAR = {'x': 46, 'y': 35, 'spot': 'D2'}
            ONE_MARK = """(a) => { const t = __hud.now(), p = Object.assign({ id: 'k' + a.team + a.kind, team: a.team, x: a.x, y: a.y }, a.kind === 'x' ? { out: true, outAt: t - 2000 } : { seenAt: a.kind === 'now' ? t + 600000 : t - a.age }, a.kind === 'call' ? { src: 'call' } : {});
              return { alive: { us: 3, them: 3 }, point: null, me: a.me, players: [p] }; }"""
            async def one(team, kind, x=-24, y=-30, age=4000):
                st = await pg.evaluate(ONE_MARK, dict(team=team, kind=kind, x=x, y=y, age=age, me=ME_FAR))
                r_ = await pg.evaluate(INKED, dict(st=st)); r_['k'] = [m for m in r_['d']['marks'] if m['id'].startswith('k')][0]
                return r_
            def widths(rec, colour, dashed=False):
                return sorted(set(i['w'] for i in rec['ink'] if i['on'] == 'lens' and i['k'] == 'stroke' and i['c'] == colour and bool(i['d']) == dashed))
            # (1) the field picture, drawn again while it is watched (a side count changes, so the kept picture is redrawn)
            r0 = await one('them', 'last', x=-40, y=-30)
            lay = [i for i in r0['ink'] if i['on'] == 'layer']
            mapw = sorted(set((i['w'], tuple(i['d'])) for i in lay if i['k'] == 'stroke' and i['c'] == '#6e9daa'))
            others = sorted(set(i['c'] for i in lay if i['k'] == 'stroke' and i['c'] not in ('#6e9daa', '#000000', '#ff6152', '#00d8ff')))
            bars = sorted(set((i['c'], i['w']) for i in lay if i['k'] == 'stroke' and i['c'] in ('#ff6152', '#00d8ff')))
            tall = await pg.evaluate("[FIELD.BUNKERS.filter(b => b.tall).length, FIELD.BUNKERS.filter(b => !b.tall).length]")
            n3 = len([i for i in lay if i['k'] == 'stroke' and i['c'] == '#6e9daa' and i['w'] == 3])
            check('item 1, the map as drawn: all of it in one quiet colour (#6E9DAA): the outline and low bunkers 2.5 px, tall bunkers 3 px (one stroke each: %d), the 50 line 2 px in dashes of 10 px and gaps of 7 px; the base bars 5 px, theirs red, ours cyan' % n3,
                  mapw == [(2.0, (10.0, 7.0)), (2.5, ()), (3.0, ())] and not others and n3 == tall[0] and bars == [('#00d8ff', 5.0), ('#ff6152', 5.0)], (mapw, others, n3, tall, bars))
            fb = await pg.evaluate("(() => { const d = __hud().dbg, s = d.scale; return [300 - FIELD.WIDTH * s / 2, 88, 300 + FIELD.WIDTH * s / 2, 520]; })()")
            ex = await pg.evaluate(EXACT, fb)
            mapc = {k: v for k, v in ex.items() if k in ('#6E9DAA', '#1FA9C4', '#96CDDC')}
            check('item 1, the map on the pixels: its brightest pixels are #6E9DAA (%d of them), none in v0.4\'s cyan or pale blue' % mapc.get('#6E9DAA', 0), mapc.get('#6E9DAA', 0) > 400 and len(mapc) == 1, mapc)
            # (2) enemy marks: last seen, seen now, heard
            k = r0['k']
            th = await pg.evaluate(THICK, dict(x=k['x'], y=k['y'], rgb=[255, 97, 82], perim=4 * 11 * 2 ** 0.5, box=17))
            exk = await pg.evaluate(EXACT, [k['x'] - 17, k['y'] - 17, k['x'] + 17, k['y'] + 17])
            tag = [w for w in r0['d']['words'] if w['role'] == 'age'][0]['box']; ext = await pg.evaluate(EXACT, [tag[0], tag[1], tag[2] + 1, tag[3] + 1])
            check('item 1 (v0.5: small red marks), an enemy last seen: a hollow diamond 11 out in #FF6152, its outline 4 px (%.2f px measured on the pixels), its black edge 8.5 px; its age in #FF8A7D' % th,
                  widths(r0, '#ff6152') == [4.0] and 8.5 in widths(r0, '#000000') and 3.6 <= th <= 4.7 and exk.get('#FF6152', 0) > 60 and ext.get('#FF8A7D', 0) > 15, (widths(r0, '#ff6152'), widths(r0, '#000000'), th, exk.get('#FF6152'), ext.get('#FF8A7D')))
            r1 = await one('them', 'now')
            k = r1['k']
            a_core = await pg.evaluate(AREA, dict(x=k['x'], y=k['y'], rgb=[255, 97, 82], box=18, l1=15)); core = (a_core / 2) ** 0.5
            a_gap = await pg.evaluate(AREA, dict(x=k['x'], y=k['y'], rgb=[255, 97, 82], box=18, l1=16.4)) - await pg.evaluate(AREA, dict(x=k['x'], y=k['y'], rgb=[255, 97, 82], box=18, l1=13.4))
            fills = [i for i in r1['ink'] if i['on'] == 'lens' and i['k'] == 'fill' and i['c'] == '#ff6152']
            check('item 1 (v0.5), an enemy seen now: a solid red diamond 12 out (%.2f on the pixels, from its area), nothing of it past its edge (%.1f px² beyond 13.4), no outline round it; the only solid red' % (core, a_gap),
                  widths(r1, '#ff6152') == [] and len(fills) == 1 and 11.4 <= core <= 12.6 and a_gap < 6, (core, a_core, a_gap, len(fills), widths(r1, '#ff6152')))
            r2 = await one('them', 'call', age=1000)
            k = r2['k']
            th2 = await pg.evaluate(THICK, dict(x=k['x'], y=k['y'], rgb=[255, 97, 82], perim=8 * 12 * 0.34 * 2 ** 0.5, box=19))
            check('item 6 (v0.5), an enemy heard (called out): the broken outline 4 px (%.2f px on the pixels), black edge 8.5 px, the gaps kept' % th2,
                  widths(r2, '#ff6152') == [4.0] and 8.5 in widths(r2, '#000000') and 3.4 <= th2 <= 5.0, (widths(r2, '#ff6152'), widths(r2, '#000000'), th2))
            # (3) teammates keep 3.5 px; a heard teammate 4 px; out: a grey X, 3 px
            r3 = await one('us', 'last', x=-10, y=40); r4 = await one('us', 'call', x=-10, y=40, age=1000)
            k = r4['k']
            th4 = await pg.evaluate(THICK, dict(x=k['x'], y=k['y'], rgb=[0, 216, 255], perim=4 * 1.0 * 8, box=15))
            check('item 6, teammates: last seen 3.5 px (black edge 8), heard 4 px (%.2f px on the pixels, black edge 8.5)' % th4,
                  widths(r3, '#00d8ff') == [3.5] and 8.0 in widths(r3, '#000000') and widths(r4, '#00d8ff') == [4.0] and 8.5 in widths(r4, '#000000') and 3.4 <= th4 <= 4.8, (widths(r3, '#00d8ff'), widths(r4, '#00d8ff'), th4))
            r5 = await one('them', 'x', x=-10, y=-30)
            k5 = r5['k']; ex5 = await pg.evaluate(EXACT, [k5['x'] - 11, k5['y'] - 11, k5['x'] + 12, k5['y'] + 12])
            th5 = await pg.evaluate(THICK, dict(x=k5['x'], y=k5['y'], rgb=[143, 183, 194], perim=4 * 7 * 2 ** 0.5, box=11))
            r6 = await one('us', 'x', x=-10, y=40)
            check('item 6, out: an X in the quiet grey #8FB7C2 (not the enemy red, not cyan), 3 px (%.2f px on the pixels), 14 px across, for either team' % th5,
                  widths(r5, '#8fb7c2') == [3.0] and widths(r6, '#8fb7c2') == [3.0] and not widths(r5, '#ff6152') and not widths(r6, '#00d8ff') and ex5.get('#8FB7C2', 0) > 4 and not ex5.get('#FF6152') and 2.6 <= th5 <= 4.0, (widths(r5, '#8fb7c2'), th5, ex5))
            sh = {c: light(hexrgb(c)) * 100 for c in ('#6E9DAA', '#FF6152', '#FF8A7D', '#FF5A1F')}
            check('item 1 (v0.5: red), light (the share of full white each adds over the turf): enemy marks %.1f%%, more than the map\'s %.1f%%; their words %.1f%% (v0.4: enemies %.1f%%)' % (sh['#FF6152'], sh['#6E9DAA'], sh['#FF8A7D'], sh['#FF5A1F']),
                  sh['#FF6152'] > sh['#6E9DAA'] and sh['#FF6152'] >= 30 and sh['#FF8A7D'] >= 40, sh)
            await pg.context.close()

        # ------------------------------------------------------------------ v0.5 item 2: incoming fire is one signal
        if 'shot' in want:
            pg = await live('t4shot2', init=INK)
            SHOTST = """(o) => { const t = __hud.now(); return { alive: { us: 3, them: 3 }, point: { startedAt: t - 20000, lengthSec: 180 }, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000 }, { id: 'e2', team: 'them', x: 16, y: -44.5, spot: 'their MT', seenAt: t - 4000 },
              { id: 't1', team: 'us', x: -18, y: 39, seenAt: t + 600000 } ], shot: o.shot ? { id: 'e1', at: t - o.ago } : null }; }"""
            before = await pg.evaluate(INKED, dict(st=await pg.evaluate(SHOTST, dict(shot=False))))
            during = await pg.evaluate(INKED, dict(st=await pg.evaluate(SHOTST, dict(shot=True, ago=60))))
            dd, db = during['d'], before['d']
            msg = [w for w in dd['words'] if w['role'] == 'msg']
            mb = msg[0]['box'] if msg else [0, 0, 1, 1]; exm = await pg.evaluate(EXACT, [mb[0], mb[1], mb[2] + 1, mb[3] + 1])
            plain = await pg.evaluate("(t) => { const c = document.createElement('canvas').getContext('2d'); c.font = '700 28px Roboto, \"Noto Sans\", system-ui, sans-serif'; return c.measureText(t).width; }", dd['msg'] or '')
            check('item 2, before the shot: an open lane and a cover suggestion (dotted path, ring, COVER label) are on the lens', bool(db['cover']) and db['lanes'] >= 1 and any(w['role'] == 'cover' for w in db['words']), (db['cover'], db['lanes']))
            check('item 2, a shot: one message, INCOMING · THEIR S2, the danger line at 28 px in #FF8A7D, letter-spaced (it fits 512 px); the lane to you stays; the cover path, ring and label are gone',
                  dd['msg'] == 'INCOMING · THEIR S2' and len(msg) == 1 and msg[0]['size'] == 28 and exm.get('#FF8A7D', 0) > 60 and (mb[2] - mb[0]) > plain + 10 and (mb[2] - mb[0]) <= 512
                  and dd['lanes'] >= 1 and dd['cover'] is None and not any(w['role'] == 'cover' for w in dd['words']) and not any(i['c'] == '#00d8ff' and i['d'] == [2.0, 8.0] for i in during['ink']),
                  (dd['msg'], msg[:1], exm.get('#FF8A7D'), mb[2] - mb[0], plain, dd['lanes'], dd['cover']))
            s_ = dd['shot']
            prof = await pg.evaluate(RADIAL, dict(x=s_['x'], y=s_['y'], rgb=[255, 97, 82], a0=-150, a1=-30))
            lit_r = [b_ for b_, o_, l_ in prof if o_ >= 0.5 and b_ >= 17]
            dark_in = [l_ for b_, o_, l_ in prof if 17.0 <= b_ < 18.5]; dark_out = [l_ for b_, o_, l_ in prof if 25.5 <= b_ < 27.0]
            far = [o_ for b_, o_, l_ in prof if b_ >= 28]
            rings = [i for i in during['ink'] if i['on'] == 'lens' and i['k'] == 'stroke' and i['c'] == '#ff6152' and i['w'] == 5.0 and not i['d']]
            check('item 2 (v0.5), the shooter: one ring 22 px out, 5 px (%.1f to %.1f on the pixels), on a 10 px black edge (dark at 18 and 26 px), nothing further out (no running pulse rings)' % (min(lit_r or [0]), max(lit_r or [0])),
                  s_['r'] == 22 and s_['on'] is True and lit_r and 19 <= min(lit_r) <= 20 and 23.5 <= max(lit_r) <= 24.5 and 4.5 <= max(lit_r) - min(lit_r) + 0.5 <= 5.5 and max(dark_in) < 0.12 and max(dark_out) < 0.12 and max(far or [0]) < 0.05
                  and 10.0 in [i['w'] for i in during['ink'] if i['on'] == 'lens' and i['c'] == '#000000'], (s_, lit_r, dark_in, dark_out, far))
            # the blink as it happens on the lens: a shot posted to the server; every frame the ring's pixels are read with the time since the shot
            await pg.evaluate("(st) => { __hud.paintAt({ state: st }); }", await pg.evaluate(SHOTST, dict(shot=False))); await pg.wait_for_timeout(300)
            RT = """(a) => new Promise(res => { const out = [], c2 = document.getElementById('hud').getContext('2d'); let t0 = a.at;
              function probe() { const t = __hud.now(), d = c2.getImageData(Math.round(a.x + 15), Math.round(a.y - 15), 3, 3).data; let o = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 2] < 120) o++;
                if (o && t0 === a.at) { const s = __hud().dbg.shot; if (s && s.id === a.id) t0 = s.at0; }        // when the lens says this shot began
                out.push([Math.round(t - t0), o > 0 ? 1 : 0]); if (t - t0 < 3400) requestAnimationFrame(probe); else res(out); }
              requestAnimationFrame(probe); })"""
            body = await pg.evaluate("""() => { const t = __hud.now(); return { state: { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'e7', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000 }, { id: 't1', team: 'us', x: -18, y: 39, seenAt: t + 600000 } ], shot: { id: 'e7', at: t + 150 } } }; }""")
            at = body['state']['shot']['at']
            a0 = await pg.evaluate("__hud.perf()")
            await pg.evaluate(POST, dict(room='t4shot2', body=body))
            seq = await pg.evaluate(RT, dict(x=s_['x'], y=s_['y'], at=at, id='e7'))
            a1 = await pg.evaluate("__hud.perf()")
            flips = [seq[i][0] for i in range(1, len(seq)) if seq[i][1] != seq[i - 1][1] and seq[i][0] > 60]       # (the shot's arrival from the server comes first)
            want_ = [167, 333, 500, 667, 833, 1000, 3000]
            okb = len(flips) == len(want_) and all(abs(f - w) <= 60 for f, w in zip(flips, want_))
            check('item 2, the ring as the lens shows it, frame by frame: on, then three flashes at 3 Hz (167 ms on, 167 ms off), then on until the shot is over at 3 s: changes at %s ms (wanted %s, each within 60 ms); %d paints in those %d frames' % (flips, want_, a1['paints'] - a0['paints'], a1['frames'] - a0['frames']),
                  okb and a1['paints'] - a0['paints'] <= 14, (flips, len(seq)))
            await pg.context.close()

        # ------------------------------------------------------------------ v0.5 item 3: his own marker
        if 'you' in want:
            pg = await live('t4you', init=INK)
            await pg.evaluate(ORI); await pg.wait_for_timeout(500)
            st = await pg.evaluate(STILL)
            r = await pg.evaluate(INKED, dict(st=st, heading=0))
            me = r['d']['meAt']
            box = await pg.evaluate("""(m) => { const d = document.getElementById('hud').getContext('2d').getImageData(Math.round(m[0]) - 30, Math.round(m[1]) - 30, 61, 61).data; let x0 = 99, x1 = -1, y0 = 99, y1 = -1, cyan = 0, other = 0;
              for (let y = 0; y < 61; y++) for (let x = 0; x < 61; x++) { const i = (y * 61 + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2]; if (R > 100 && Math.abs(R - G) < 12 && Math.abs(G - B) < 12 && Math.hypot(x - 30, y - 30) <= 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
                const rr = Math.hypot(x - 30, y - 30); if (rr <= 23 && R < 70 && B > 150) cyan++; if (rr <= 23 && R + G + B > 60 && (Math.abs(R - G) > 12 || Math.abs(G - B) > 12)) other++; }
              return { w: x1 - x0 + 1, h: y1 - y0 + 1, cyan, other }; }""", me)
            area = await pg.evaluate(AREA, dict(x=me[0], y=me[1], rgb=[255, 255, 255], box=26, l1=34))      # (v0.5: your sight cone's rays begin 26 px out; they are not your marker)
            edges = sorted(set(i['w'] for i in r['ink'] if i['on'] == 'lens' and i['k'] == 'stroke' and i['c'] == '#000000'))
            check('item 3, with a compass: your marker is a solid white arrow %d px tall and %d px wide (34 x 29 wanted; %d px² of white, v0.4 about 214), no cyan rim, a 6 px black edge, and nothing else lit within 23 px of it (the black disc clears the map)' % (box['h'], box['w'], area),
                  r['d']['me'] == 'arrow' and 33 <= box['h'] <= 36 and 28 <= box['w'] <= 31 and 345 <= area <= 415 and box['cyan'] == 0 and box['other'] == 0 and 6.0 in edges, (box, area, edges))
            await pg.context.close()
            pg = await live('t4you2')
            st = await pg.evaluate(STILL); d = await pg.evaluate("(st) => __hud.paintAt({ state: st })", st); me = d['meAt']
            ringp = await pg.evaluate(PROBE, dict(shape='ring', x=me[0], y=me[1], r=16))
            ray = await pg.evaluate(RAY, dict(x=me[0], y=me[1], dx=1, dy=0, r0=0, r1=26, rgb=[255, 196, 0]))
            amb = []
            for ang in range(0, 360, 15):
                import math
                rr = await pg.evaluate(RAY, dict(x=me[0], y=me[1], dx=math.cos(math.radians(ang)), dy=math.sin(math.radians(ang)), r0=12, r1=21, rgb=[255, 196, 0]))
                run = [r_ for r_, c_, g_, b_ in rr if c_ >= 0.5 and abs(g_ - 196 * c_) < 12]
                if run: amb.append(max(run) - min(run) + 0.5)
            white = (await pg.evaluate(AREA, dict(x=me[0], y=me[1], rgb=[255, 255, 255], box=10)) / 3.14159) ** 0.5
            clear = await pg.evaluate("""(m) => { const d = document.getElementById('hud').getContext('2d').getImageData(Math.round(m[0]) - 25, Math.round(m[1]) - 25, 51, 51).data; let n = 0; for (let y = 0; y < 51; y++) for (let x = 0; x < 51; x++) { const r = Math.hypot(x - 25, y - 25), i = (y * 51 + x) * 4; if (r >= 19.5 && r <= 23 && d[i] + d[i + 1] + d[i + 2] > 60) n++; } return n; }""", me)
            check('item 3, no compass: an amber dashed ring 16 px out, 4 px (%.1f px on the pixels), in dashes of 7 and gaps of 5 (%d gaps round it), a white dot 6 px out (%.1f), and the map cleared to 24 px' % ((sum(amb) / max(1, len(amb))), ringp['gaps'], white),
                  d['me'] == 'nocompass' and 7 <= ringp['gaps'] <= 10 and 0.45 < ringp['on'] < 0.75 and amb and 3.3 <= sum(amb) / len(amb) <= 4.8 and 5.5 <= white <= 7 and clear == 0, (ringp, amb[:6], white, clear))
            await pg.context.close()

        # ------------------------------------------------------------------ v0.5 items 4 and 8: a quiet bottom row; between points, what a swipe does
        if 'row' in want:
            pg = await live('t4row', init=INK)
            d2 = await pg.evaluate("() => __hud.paintAt({ state: { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: 41, y: -54.5, seenAt: Date.now() + 600000 }] }, spotter: false })")
            CALM = """() => { const t = Date.now(); return { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'e1', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t + 600000 }, { id: 't1', team: 'us', x: -18, y: 39, seenAt: t + 600000 } ], shot: null, uavUntil: 0 }; }"""
            st = await pg.evaluate(CALM)
            d = await pg.evaluate("(st) => __hud.paintAt({ state: st })", st)
            you = [w for w in d['words'] if w['role'] == 'you']; yb = you[0]['box'] if you else [0, 0, 1, 1]; exy = await pg.evaluate(EXACT, [yb[0], yb[1], yb[2] + 1, yb[3] + 1])
            lit_s = await pg.evaluate("(() => { const d = document.getElementById('hud').getContext('2d').getImageData(44, 528, 200, 32).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; })()")
            check('item 4, steady play: LIVE is not drawn (the status corner is dark) but kept in the debug data; YOU · D2 in the quiet #8FB7C2, not the bright #E8F7FA',
                  d['status'] == 'LIVE' and d['statusDrawn'] is None and not [w for w in d['words'] if w['role'] == 'status'] and lit_s == 0 and d['you'] == 'YOU · D2' and exy.get('#8FB7C2', 0) > 20 and not exy.get('#E8F7FA'), (d['status'], d['statusDrawn'], lit_s, exy))
            check('item 4, one problem at a time: with no spotter (and the microphone fine) the corner says NO SPOTTER', d2['statusDrawn'] == 'NO SPOTTER' and d2['status'] == 'NO SPOTTER', (d2['status'], d2['statusDrawn']))
            # between points: no point clock, nobody marked, you on your base
            idle = await pg.evaluate("() => ({ alive: { us: 5, them: 5 }, point: null, me: { x: 0, y: FIELD.LENGTH / 2 - 3, spot: 'BASE' }, players: [] })")
            r = await pg.evaluate(INKED, dict(st=idle)); d = r['d']
            dh = await pg.evaluate("__hud().dbg")
            hw = [w for w in d['words'] if w['role'] == 'hint']; hb = hw[0]['box'] if hw else [0, 0, 1, 1]
            exh = await pg.evaluate(EXACT, [hb[0], hb[1], hb[2] + 1, hb[3] + 1]); exl = await pg.evaluate(EXACT, [hb[0] - 40, 530, hb[0] - 4, 560]); exr = await pg.evaluate(EXACT, [hb[2] + 4, 530, hb[2] + 40, 560])
            clock = await pg.evaluate("(() => { const d = document.getElementById('hud').getContext('2d').getImageData(430, 40, 126, 40).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; })()")
            chev = [i for i in r['ink'] if i['on'] == 'lens' and i['k'] == 'stroke' and i['c'] == '#7fe7ff']
            check('item 8, between points: the bottom row is ‹ SNAKE LEFT › (24 px #7FE7FF, centred, the chevrons drawn 4 px), instead of the status and YOU; the clock\'s place is empty, not --:--',
                  dh['hint'] == 'SNAKE LEFT' and len(hw) == 1 and hw[0]['size'] == 24 and abs((hb[0] + hb[2]) / 2 - 300) <= 3 and exh.get('#7FE7FF', 0) > 20 and exl.get('#7FE7FF', 0) > 4 and exr.get('#7FE7FF', 0) > 4
                  and [i['w'] for i in chev] == [4.0] and dh['time'] == '' and clock == 0 and not [w for w in d['words'] if w['role'] in ('status', 'you', 'time')], (dh['hint'], hw[:1], exh.get('#7FE7FF'), exl.get('#7FE7FF'), exr.get('#7FE7FF'), chev, dh['time'], clock))
            await pg.wait_for_function(QUIET, timeout=12000)
            await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(150); d3 = await pg.evaluate(DBG)
            await pg.wait_for_timeout(2900); d4 = await pg.evaluate("__hud().dbg.hint")
            check('item 8, a swipe right between points: SNAKE ON RIGHT, then the row says ‹ SNAKE RIGHT ›', d3['msg'] == 'SNAKE ON RIGHT' and d4 == 'SNAKE RIGHT', (d3['msg'], d4))
            game = await pg.evaluate(CALM); d5 = await pg.evaluate("(st) => __hud.paintAt({ state: st })", game)
            check('item 8, during a point there is no hint: the row is back to YOU · D2', d5['hint'] is None and d5['you'] == 'YOU · D2', (d5['hint'], d5['you']))
            await pg.context.close()
            pg = await live('t4row2', mic='denied'); await pg.wait_for_timeout(600)
            idle = await pg.evaluate("() => ({ alive: { us: 5, them: 5 }, point: null, me: { x: 0, y: FIELD.LENGTH / 2 - 3, spot: 'BASE' }, players: [] })")
            d = await pg.evaluate("(st) => __hud.paintAt({ state: st, spotter: false })", idle); ov = await pg.evaluate(OVERLAPS, d)
            check('item 4 and 8: no microphone and no spotter: one problem, NO MIC (the worse); between points it stays beside ‹ SNAKE LEFT ›, the two clear of each other',
                  d['statusNow'] == 'NO MIC' and d['statusDrawn'] == 'NO MIC' and d['hint'] == 'SNAKE LEFT' and not ov, (d['statusNow'], d['statusDrawn'], d['hint'], ov))
            await pg.context.close()

        # ------------------------------------------------------------------ v0.5 item 5: the empty sides used, the map 8 % bigger
        if 'layout' in want:
            STATES = """() => { const t = __hud.now(), F = FIELD, S = F.SPOTS, them = S.filter(s => s.side !== 'us'), us = S.filter(s => s.side === 'us'), byEdge = (a) => a.slice().sort((p, q) => Math.abs(q.x) - Math.abs(p.x));
              const P = (s, id, team, kind, age) => Object.assign({ id: id, team: team, x: s.x, y: s.y, spot: s.name }, kind === 'x' ? { out: true, outAt: t - (age || 1000) } : { seenAt: kind === 'now' ? t + 600000 : t - (age || 3000) }, kind === 'call' ? { src: 'call' } : {});
              const me = us.filter(s => /^(D2|S3)$/.test(s.name))[0] || us[0], ME = { x: me.x, y: me.y, spot: me.name }, out = [], point = { startedAt: t - 60000, lengthSec: 180 };
              for (let i = 0; i < them.length; i += 4) out.push({ me: ME, point, alive: { us: 4, them: 4 }, players: them.slice(i, i + 4).map((s, k) => P(s, 'e' + i + '_' + k, 'them', ['last', 'call', 'now', 'last'][k], 2200 + 1500 * k)) });
              for (let i = 0; i < us.length; i += 4) out.push({ me: ME, point, alive: { us: 4, them: 4 }, players: us.slice(i, i + 4).filter(s => s !== me).map((s, k) => P(s, 'u' + i + '_' + k, 'us', ['last', 'call', 'now', 'x'][k], 2600 + 1300 * k)) });
              const ee = byEdge(them).slice(0, 4), ue = byEdge(us).slice(0, 5).filter(s => s !== me).slice(0, 4);
              out.push({ me: ME, point, alive: { us: 4, them: 4 }, players: ee.map((s, k) => P(s, 'x' + k, 'them', ['now', 'last', 'call', 'last'][k], 1800 + 1000 * k)).concat(ue.map((s, k) => P(s, 'y' + k, 'us', ['now', 'last', 'call', 'x'][k], 2500))), shot: { id: 'x0', at: t - 400 } });
              for (const s of byEdge(them).slice(0, 6)) out.push({ me: ME, point, alive: { us: 4, them: 4 }, players: [P(s, 'sh', 'them', 'now'), P(ee[3], 'o', 'them', 'last', 4200)], shot: { id: 'sh', at: t - 1200 } });
              out.push({ me: { x: 0, y: F.LENGTH / 2 - 3, spot: 'BASE' }, point: null, alive: { us: 4, them: 4 }, players: [] });
              out.push({ me: ME, point, alive: { us: 4, them: 4 }, players: [P(ee[0], 'u1', 'them', 'last', 3000)], uavUntil: t + 5000 });
              return out; }"""
            SW = """(a) => { const out = { n: 0, margin: 0, outside: [], bad: [], gut: [] }, c2 = document.getElementById('hud').getContext('2d');
              for (const st of a.states) {
                const d = __hud.paintAt({ state: st, heading: a.heading }); out.n++;
                if (d.error) { out.bad.push(['HUD ERROR', d.error]); continue; }
                const strips = [c2.getImageData(0, 0, 600, 40).data, c2.getImageData(0, 560, 600, 40).data, c2.getImageData(0, 40, 40, 520).data, c2.getImageData(560, 40, 40, 520).data];
                for (const s of strips) for (let i = 0; i < s.length; i += 4) if (s[i] + s[i + 1] + s[i + 2] > 60) out.margin++;
                for (const w of d.words) if (w.box[0] < 40 || w.box[1] < 40 || w.box[2] > 560 || w.box[3] > 560) out.outside.push(w.t);
                for (const b of (0, eval)(a.ov)(d)) out.bad.push(b.concat([out.n]));
                if (a.mh) for (const b of (0, eval)(a.mh)(d)) out.bad.push(b.concat([out.n]));
                if (a.mh && d.crowded) out.bad.push(['no clear place for a mark', d.crowded, out.n]);
                if (d.gutters) out.gut.push(d.gutters.map(g => g.dy).join(','));
              }
              out.bad = out.bad.slice(0, 6); out.gut = [...new Set(out.gut)]; return out; }"""
            summary = []
            for mods in ('repo', 'doubles'):
                for fid in ('maui', 'sunol'):
                    for side in ('L', 'R'):
                        init = "try { localStorage.setItem('shud.side.%s', '%s'); } catch (e) {}" % (fid, side)
                        pg = await hud_page(b, url('t4lay' + mods[0] + fid + side), errors, modules=mods, init=init); await start(pg, '#go-' + fid)
                        states = await pg.evaluate(STATES)
                        o = await pg.evaluate(SW, dict(states=states, heading=None, ov=OVERLAPS, mh=MARKHITS))
                        if side == 'L':
                            geo = await pg.evaluate("""() => { const d = __hud.paintAt({ state: { alive: { us: 4, them: 4 }, point: null, me: { x: 0, y: FIELD.LENGTH / 2 - 3, spot: 'BASE' }, players: [
                                { id: 's1', team: 'them', x: -FIELD.WIDTH / 3, y: -FIELD.LENGTH / 4, seenAt: __hud.now() + 600000 } ] } }), px = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data;
                              const mapRow = (y) => { let n = 0; for (let x = 100; x < 500; x++) { const i = (y * 600 + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2]; if (g > 50 && Math.abs(r - 0.7006 * g) <= 0.02 * g + 1.5 && Math.abs(b - 1.0828 * g) <= 0.02 * g + 1.5) n++; } return n; };
                              let top = -1, bot = -1; for (let y = 70; y < 540; y++) if (mapRow(y) > 60) { if (top < 0) top = y; bot = y; }
                              const w = (t) => d.words.filter(x => x.t === t)[0];
                              return { scale: d.scale, W: FIELD.WIDTH, L: FIELD.LENGTH, top, bot, enemy: w('ENEMY'), snake: w('SNAKE'), dorito: w('DORITO'), count1: d.words.filter(x => x.t === '1' && x.role === 'rim')[0], gut: d.gutters,
                                countRow: d.words.filter(x => x.role === 'count').map(x => x.box[3]), timeRow: d.words.filter(x => x.role === 'time').map(x => x.box[3]) }; }""")
                            want_s = min(345.0 / geo['W'], 432.0 / geo['L']); half = geo['W'] * want_s / 2
                            gl, gr = (40 + 300 - half) / 2, (300 + half + 560) / 2
                            sk, dr, en, c1 = geo['snake'], geo['dorito'], geo['enemy'], geo['count1']
                            cx = lambda w: (w['box'][0] + w['box'][2]) / 2
                            ex1 = await pg.evaluate(EXACT, c1['box']) if c1 else {}
                            exs = await pg.evaluate(EXACT, sk['box']) if sk else {}
                            check('item 5, %s %s (%s): the field box 345 x 432, top 88, bottom 520: scale %.3f (wanted %.3f), the map drawn from y %d to %d' % (fid.upper(), 'real map' if mods == 'repo' else 'stand-in', geo['W'], geo['scale'], want_s, geo['top'], geo['bot']),
                                  abs(geo['scale'] - want_s) < 0.002 and 86 <= geo['top'] <= 90 and 518 <= geo['bot'] <= 522, geo)
                            check('item 5, %s (%s): one top row (count, ENEMY 20 px in #FF8A7D in the middle, clock, all on baseline 72); SNAKE and DORITO (20 px #8FB7C2) centred in the strips beside the field, the count of the side (30 px #FF8A7D) above its word, none at 0' % (fid.upper(), mods),
                                  en and en['size'] == 20 and abs(cx(en) - 300) <= 2 and abs(en['box'][3] - 72) <= 1 and all(abs(v - 72) <= 1 for v in geo['countRow']) and sk and dr and sk['size'] == dr['size'] == 20
                                  and abs(cx(sk) - gl) <= 2 and abs(cx(dr) - gr) <= 2 and c1 and c1['size'] == 30 and abs(cx(c1) - gl) <= 2 and abs(c1['box'][3] - 196) <= 1.5 and abs(sk['box'][3] - 222) <= 1.5
                                  and ex1.get('#FF8A7D', 0) > 5 and exs.get('#8FB7C2', 0) > 15 and len([x for x in [geo['dorito']] if x]) == 1 and not any(g['n'] for g in geo['gut'] if g['name'] == 'DORITO'),
                                  (en, sk, dr, c1, round(gl, 1), round(gr, 1), geo['countRow'], ex1.get('#FF8A7D'), exs.get('#8FB7C2')))
                        summary.append((mods, fid, side, o['n'], o['margin'], len(o['outside']), len(o['bad']), o['gut']))
                        if o['margin'] or o['outside'] or o['bad']: summary.append(('FAULT', o['outside'][:3], o['bad'][:4]))
                        await pg.context.close()
            faults = [x for x in summary if x[0] == 'FAULT']
            check('item 5, both fields (the real maps and the stand-ins), both ends, %d states (every enemy and team bunker, the edges, shots from the edge, between points, UAV): nothing lit in the 40 px margin, no word outside it, no word on another word or on a mark, no mark on another mark' % sum(x[3] for x in summary if x[0] != 'FAULT'),
                  not faults and all(x[4] == 0 and x[5] == 0 and x[6] == 0 for x in summary), summary if faults else [x[:4] + (x[7],) for x in summary])

        # ------------------------------------------------------------------ five a side, and two on one bunker (the user's call, Dec 17 11:12)
        # "Typically there are 10 dots on the board: 5 enemies and 5 blue dots, including me. Sometimes 2 are doubled up on
        # 1 bunker." Up to five enemies, four teammates and you; players at one bunker side by side round it, every mark
        # whole: checked on the pixels (each mark's outline sampled in its own colour), on both real maps, from both ends.
        if 'crowd' in want:
            CROWD = """(o) => { const t = __hud.now(), S = FIELD.SPOTS, at = (n) => { const s = S.filter(q => q.name === n)[0]; if (!s) throw new Error('no bunker ' + n); return { x: s.x, y: s.y, spot: s.name }; };
              const P = (e, i, team) => Object.assign({ id: (team === 'them' ? 'e' : 't') + i, team }, at(e[0]), e[1] === 'x' ? { out: true, outAt: t - (e[2] || 2000) } : { seenAt: e[1] === 'now' ? t + 600000 : t - (e[2] || 3000) }, e[1] === 'call' ? { src: 'call' } : {});
              return { alive: { us: 5, them: 5 }, point: { startedAt: t - 40000, lengthSec: 180 }, me: at(o.me), players: (o.e || []).map((e, i) => P(e, i + 1, 'them')).concat((o.m || []).map((e, i) => P(e, i + 1, 'us'))),
                shot: o.shot ? { id: 'e' + o.shot, at: t - 1200 } : null }; }"""
            # each mark's outline sampled on the pixels, in its own colour: [id, kind, samples in colour, samples]
            WHOLE = """(d) => { const c2 = document.getElementById('hud').getContext('2d'), px = c2.getImageData(0, 0, 600, 600).data, out = [];
              const at = (x, y) => { const i = (Math.floor(y) * 600 + Math.floor(x)) * 4; return [px[i], px[i + 1], px[i + 2]]; };
              const orange = (p) => p[0] > 200 && p[1] > 0.3 * p[0] && p[1] < 0.46 * p[0] && p[2] > 0.24 * p[0] && p[2] < 0.4 * p[0], cyan = (p) => p[0] < 90 && p[1] > 160 && p[2] > 200,
                grey = (p) => Math.abs(p[0] - 143) < 35 && Math.abs(p[1] - 183) < 35 && Math.abs(p[2] - 194) < 35, amber = (p) => p[0] > 200 && p[1] > 150 && p[2] < 90, white = (p) => p[0] > 235 && p[1] > 235 && p[2] > 235;
              const inMap = (p) => p[0] >= 44 && p[0] < 556 && p[1] >= 86 && p[1] < 522;
              for (const m of d.marks) {
                const pts = [], E = m.team === 'them';
                const s = m.k || 1;                                              // two or more at one bunker: a step smaller
                if (m.kind === 'x') { for (const u of [2.5, 4, 5.5]) for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) pts.push([m.x + a * u * s, m.y + b * u * s]); }
                else if (E && m.kind === 'call') { for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) pts.push([m.x + a * 12 * s, m.y + b * 12 * s]); }
                else if (E) { const R = m.kind === 'now' ? 8 * s : 11 * s, V = [[0, -R], [R, 0], [0, R], [-R, 0]]; for (let k = 0; k < 48; k++) { const sd = Math.floor(k / 12), f = (k % 12) / 12, a = V[sd], b = V[(sd + 1) % 4]; pts.push([m.x + a[0] + (b[0] - a[0]) * f, m.y + a[1] + (b[1] - a[1]) * f]); } }
                else if (m.kind === 'now') { pts.push([m.x, m.y]); for (let k = 0; k < 8; k++) pts.push([m.x + 4 * Math.cos(k * Math.PI / 4), m.y + 4 * Math.sin(k * Math.PI / 4)]); }
                else if (m.kind === 'last') { for (let k = 0; k < 24; k++) pts.push([m.x + 7 * s * Math.cos(k * Math.PI / 12), m.y + 7 * s * Math.sin(k * Math.PI / 12)]); }
                else { for (const k of [1, 3, 5, 7]) pts.push([m.x + 8 * s * Math.cos(k * Math.PI / 4), m.y + 8 * s * Math.sin(k * Math.PI / 4)]); }
                const want = m.kind === 'x' ? grey : E ? orange : cyan, use = pts.filter(inMap);
                out.push([m.id, m.kind, use.filter(p => want(at(p[0], p[1]))).length, use.length]);
              }
              if (d.shot && d.shot.on) { const use = []; for (let k = 0; k < 48; k++) { const p = [d.shot.x + 22 * Math.cos(k * Math.PI / 24), d.shot.y + 22 * Math.sin(k * Math.PI / 24)]; if (inMap(p)) use.push(p); }
                out.push(['ring', 'shot', use.filter(p => orange(at(p[0], p[1]))).length, use.length]); }
              if (d.meAt) { const [x, y] = d.meAt;
                if (d.me === 'arrow') out.push(['you', 'arrow', [[x, y], [x, y - 8], [x, y + 4]].filter(p => white(at(p[0], p[1]))).length, 3]);
                else { let n = 0; for (let k = 0; k < 48; k++) if (amber(at(x + 16 * Math.cos(k * Math.PI / 24), y + 16 * Math.sin(k * Math.PI / 24)))) n++;
                  out.push(['you', 'ring', (white(at(x, y)) ? 1 : 0) + (n >= 20 ? 1 : 0), 2]); } }
              return out; }"""
            PAINTC = """(a) => { const st = (0, eval)(a.mk)(a.o), d = __hud.paintAt({ state: st }), c2 = document.getElementById('hud').getContext('2d');
              const strips = [c2.getImageData(0, 0, 600, 40).data, c2.getImageData(0, 560, 600, 40).data, c2.getImageData(0, 40, 40, 520).data, c2.getImageData(560, 40, 40, 520).data]; let margin = 0;
              for (const s of strips) for (let i = 0; i < s.length; i += 4) if (s[i] + s[i + 1] + s[i + 2] > 60) margin++;
              return { marks: d.marks.map(m => ({ id: m.id, team: m.team, kind: m.kind, x: m.x, y: m.y, x0: m.x0, y0: m.y0, k: m.k })), ghosts: d.ghosts || [], meAt: d.meAt, me: d.me, shot: d.shot, crowded: d.crowded, e: d.enemies.length, m: d.mates.length,
                margin, outside: d.words.filter(w => w.box[0] < 40 || w.box[1] < 40 || w.box[2] > 560 || w.box[3] > 560).map(w => w.t), over: (0, eval)(a.ov)(d), hits: (0, eval)(a.mh)(d), whole: (0, eval)(a.wh)(d),
                count: d.count, field: [FIELD.WIDTH, d.scale], laneAt: d.laneAt || [] }; }"""
            def broken(r): return [w for w in r['whole'] if w[2] < w[3]]
            def clean(r): return r['margin'] == 0 and not r['outside'] and not r['over'] and not r['hits'] and not r['crowded'] and not broken(r)
            def faults(r): return dict(margin=r['margin'], outside=r['outside'][:2], over=r['over'][:2], hits=r['hits'][:2], crowded=r['crowded'], broken=broken(r)[:3])
            FIELDS_C = {'maui': dict(me='D2', two='their D2', three='their D3',
                                     ten=[dict(e=[['their D2', 'now'], ['their D2', 'last', 3000], ['their S2', 'call', 1000], ['their CAN 2', 'last', 5000], ['their TEMPLE 2', 'now']], m=[['S1', 'now'], ['S1', 'last', 2000], ['CAN 4', 'now'], ['D2', 'last', 1500]]),
                                          dict(e=[['their D3', 'now'], ['their D3', 'call', 800], ['their S1', 'last', 4000], ['their S50', 'now'], ['their CAKE 1', 'last', 2000]], m=[['S2', 'now'], ['WING', 'now'], ['CAKE 4', 'last', 3000], ['D2', 'now']], shot=1),
                                          dict(e=[['their S2', 'now'], ['their S2', 'now'], ['their WING', 'last', 2000], ['their CUBE', 'call', 1500], ['their HOME', 'last', 6000]], m=[['D3', 'now'], ['D3', 'last', 2500], ['TEMPLE 1', 'now'], ['CAN 1', 'now']]),
                                          dict(e=[['their D1', 'now'], ['their D1', 'last', 2000], ['their D1', 'call', 1000], ['their CAN 3', 'now'], ['their BEAM 1', 'x', 2000]], m=[['D2', 'now'], ['D2', 'last', 1000], ['D1', 'now'], ['HOME', 'call', 1200]]),
                                          dict(e=[['their CAKE 2', 'now'], ['their CAKE 3', 'now'], ['their CAKE 6', 'last', 2000], ['their BEAM 1', 'now'], ['their CAN 7', 'call', 900]], m=[['CAKE 2', 'now'], ['CAKE 3', 'last', 2000], ['CAKE 6', 'now'], ['BEAM 1', 'now']], shot=2),
                                          dict(e=[['their CENTER', 'now'], ['their CAN 8', 'now'], ['their TEMPLE 3', 'last', 2000], ['their S50', 'call', 1000], ['their BRICK 2', 'now']], m=[['CENTER', 'now'], ['CAN 8', 'last', 2500], ['TEMPLE 3', 'now'], ['S50', 'now']])]),
                        'sunol': dict(me='S3', two='their D2', three='their D3',
                                      ten=[dict(e=[['their S3', 'now'], ['their S3', 'last', 3000], ['their D2', 'call', 1000], ['their TEMPLE', 'last', 5000], ['their CAN', 'now']], m=[['S1', 'now'], ['S1', 'last', 2000], ['BRICK', 'now'], ['S3', 'last', 1500]]),
                                           dict(e=[['their KNUCKLE 3', 'now'], ['their S3', 'now'], ['their S4', 'call', 800], ['their D3', 'last', 4000], ['their D3', 'now']], m=[['KNUCKLE 3', 'now'], ['S4', 'now'], ['TEMPLE', 'last', 3000], ['S3', 'now']], shot=1),
                                           dict(e=[['their D2', 'now'], ['their D2', 'now'], ['their D2', 'call', 1200], ['their BOX', 'last', 2500], ['their MINI CAN', 'now']], m=[['D2', 'now'], ['D2', 'last', 2000], ['BOX', 'now'], ['CAN', 'now']]),
                                           dict(e=[['their CENTER D', 'now'], ['their CENTER S', 'now'], ['their MID CAN', 'last', 2000], ['their BEAM D', 'call', 1000], ['their BEAM S', 'now']], m=[['CENTER D', 'now'], ['CENTER S', 'last', 2000], ['MID CAN', 'now'], ['BEAM D', 'now']], shot=5)])}
            pairs = {}; tens = []; mates = []; trios = []; mixed = []
            for fid, FC in FIELDS_C.items():
                for side in ('L', 'R'):
                    init = "try { localStorage.setItem('shud.side.%s', '%s'); } catch (e) {}" % (fid, side)
                    pg = await hud_page(b, url('t5crowd' + fid + side), errors, modules='repo', init=init); await start(pg, '#go-' + fid)
                    run = lambda o: pg.evaluate(PAINTC, dict(mk=CROWD, o=o, ov=OVERLAPS, mh=MARKHITS, wh=WHOLE))
                    # "two on D2": two heard enemies at one bunker; then the same two seen (one now, one 3 s ago)
                    r1 = await run(dict(me=FC['me'], e=[[FC['two'], 'call', 1000], [FC['two'], 'call', 1000]]))
                    r2 = await run(dict(me=FC['me'], e=[[FC['two'], 'now'], [FC['two'], 'last', 3000]]))
                    pairs[(fid, side)] = (r1, r2)
                    trios.append((fid, side, await run(dict(me=FC['me'], e=[[FC['three'], 'now'], [FC['three'], 'last', 2000], [FC['three'], 'call', 1000]]))))
                    # a teammate in your bunker; two of them; and an X with a live enemy at one bunker (an eliminated player's bunker taken again)
                    mates.append((fid, side, await run(dict(me=FC['me'], m=[[FC['me'], 'last', 2000]])), await run(dict(me=FC['me'], m=[[FC['me'], 'now'], [FC['me'], 'call', 1000]]))))
                    mixed.append((fid, side, await run(dict(me=FC['me'], e=[[FC['two'], 'x', 2000], [FC['two'], 'now']]))))
                    for k, o in enumerate(FC['ten']): tens.append((fid, side, k, await run(dict(o, me=FC['me']))))
                    await pg.context.close()
            # two at one bunker: side by side across the field, centred on it (unless the field's edge is in the way), both whole
            def side_by_side(r):
                a, b_ = r['marks'][0], r['marks'][1]
                return abs(a['y'] - b_['y']) < 0.6 and abs((a['x'] + b_['x']) / 2 - a['x0']) < 1 and abs(a['y'] + b_['y'] - 2 * a['y0']) < 1.2 and a['x0'] == b_['x0']
            res = [(k, side_by_side(v[0]), side_by_side(v[1]), clean(v[0]), clean(v[1]), round(abs(v[0]['marks'][0]['x'] - v[0]['marks'][1]['x']), 1)) for k, v in pairs.items()]
            check('crowd: "two on D2" (two heard enemies at one bunker), and two seen at one bunker: two marks side by side across the field, centred on the bunker, both outlines whole on the pixels, nothing touching, on both maps from both ends',
                  all(x[1] and x[2] and x[3] and x[4] for x in res), [x if not all(x[1:5]) else x[0] + (x[5],) for x in res] if not all(all(x[1:5]) for x in res) else [x[0] + (x[5],) for x in res])
            mir = []
            for fid in FIELDS_C:
                for i in (0, 1):
                    L_, R_ = pairs[(fid, 'L')][i]['marks'], pairs[(fid, 'R')][i]['marks']
                    mir.append(all(abs((600 - l['x']) - r_['x']) < 0.6 and abs(l['y'] - r_['y']) < 0.6 for l, r_ in zip(sorted(L_, key=lambda m: m['id']), sorted(R_, key=lambda m: m['id']))))
            check('crowd: from the other end the pair is the mirror image (the same player keeps their side of the bunker as the field turns over)', all(mir), mir)
            check('crowd: three at one bunker (seen now, 2 s ago, heard): three whole marks round it, none on another', all(clean(r) and r['e'] == 3 for _, _, r in trios), [(f, s_, faults(r)) for f, s_, r in trios if not clean(r)] or [(f, s_, [(m['id'], round(m['x'] - m['x0'], 1), round(m['y'] - m['y0'], 1)) for m in r['marks']]) for f, s_, r in trios[:1]])
            def beside(r, n):
                ms = [m for m in r['marks'] if m['team'] == 'us']
                reach = lambda m: {'now': 7 * (m.get('k') or 1) + 3, 'last': 7 * (m.get('k') or 1) + 4, 'call': 8 * (m.get('k') or 1) + 4.25}.get(m['kind'], 13.7)
                return len(ms) == n and all(((m['x'] - r['meAt'][0]) ** 2 + (m['y'] - r['meAt'][1]) ** 2) ** 0.5 >= 20.4 + reach(m) for m in ms) and clean(r)
            check('crowd: a teammate in your own bunker is drawn beside you, clear of your marker (both whole on the pixels); two of them go one each side',
                  all(beside(r1, 1) and beside(r2, 2) for _, _, r1, r2 in mates), [(f, s_, faults(r1), faults(r2), [(round(m['x'] - r1['meAt'][0], 1)) for m in r1['marks']]) for f, s_, r1, r2 in mates if not (beside(r1, 1) and beside(r2, 2))] or [(f, s_, [round(m['x'] - r2['meAt'][0], 1) for m in r2['marks']]) for f, s_, r1, r2 in mates[:2]])
            check('crowd: an X and a live enemy at one bunker (the bunker taken again after an elimination): both whole, side by side', all(clean(r) and side_by_side(r) for _, _, r in mixed), [(f, s_, faults(r), [(m['id'], m['kind'], round(m['x'], 1), round(m['y'], 1), round(m['x0'], 1), round(m['y0'], 1)) for m in r['marks']]) for f, s_, r in mixed if not (clean(r) and side_by_side(r))])
            bad10 = [(f, s_, k, faults(r)) for f, s_, k, r in tens if not (clean(r) and r['e'] == 5 and r['m'] == 4)]
            lanes = []
            for f, s_, k, r in tens:
                for lid, lx, ly in r['laneAt']:
                    m = [m for m in r['marks'] if m['id'] == lid][0]; want_r = 28 if (r['shot'] and r['shot']['id'] == lid) else 15
                    lanes.append((f, s_, k, lid, round(((lx - m['x']) ** 2 + (ly - m['y']) ** 2) ** 0.5, 1), want_r, round(((m['x'] - m['x0']) ** 2 + (m['y'] - m['y0']) ** 2) ** 0.5, 1)))
            badl = [x for x in lanes if abs(x[4] - x[5]) > 0.6]
            check('crowd: an open lane runs from the enemy\'s mark as drawn (also when it was moved aside), %d lanes, %d from a moved mark' % (len(lanes), len([x for x in lanes if x[6] > 0.5])),
                  len(lanes) >= 3 and any(x[6] > 0.5 for x in lanes) and not badl, badl[:4] or lanes[:3])
            check('crowd: ten dots (5 enemies, 4 teammates and you) with players doubled and tripled up, shots, heard marks and an X, %d states on both maps from both ends: nothing in the margin, no word outside it or on a mark, no mark on another mark, every outline whole on the pixels' % len(tens),
                  not bad10, bad10[:4] or [(f, s_, k, r['count']) for f, s_, k, r in tens[:2]])
            # the spotter's page (not changed in v0.5): an enemy tapped twice on one bunker is one enemy "seen again"; after an
            # elimination the same bunker tapped again is a new enemy beside the X; a teammate tapped in your bunker is beside you
            pg = await hud_page(b, url('t5crowdsp'), errors, modules='repo'); await start(pg, '#go-maui')
            ctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await ctx.new_page()
            sp.on('pageerror', lambda e: errors.append('spotter PAGEERROR ' + str(e)))
            await sp.goto(BASE + '/spotter?room=t5crowdsp'); await sp.wait_for_timeout(1500)
            async def tap(name):
                xy = await sp.evaluate("(n) => { const s = FIELD.SPOTS.filter(q => q.name === n)[0]; return [s.x, s.y]; }", name)
                box = await sp.eval_on_selector('#map', "(cv) => { const r = cv.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
                geo = await sp.evaluate("[FIELD.WIDTH, FIELD.LENGTH, (document.getElementById('map').clientWidth - 2 * 22) / FIELD.WIDTH]")
                await sp.mouse.click(box[0] + 22 + (xy[0] + geo[0] / 2) * geo[2], box[1] + 22 + (xy[1] + geo[1] / 2) * geo[2]); await sp.wait_for_timeout(250)
            await sp.click('[data-tool="me"]'); await tap('D2')
            await sp.click('[data-tool="enemy"]'); await tap('their D2'); await tap('their D2'); await pg.wait_for_timeout(600)
            d1 = await pg.evaluate(DBG)
            await sp.click('[data-tool="out"]'); await tap('their D2'); await sp.click('[data-tool="enemy"]'); await tap('their D2')
            await sp.click('[data-tool="team"]'); await tap('D2'); await pg.wait_for_timeout(600)
            d2 = await pg.evaluate(DBG); hd = await pg.evaluate("() => { const d = __hud().dbg; return { hits: (0, eval)(" + json.dumps(MARKHITS) + ")(d), meAt: d.meAt }; }")
            wh = await pg.evaluate("() => (0, eval)(" + json.dumps(WHOLE) + ")(__hud().dbg)")
            mk2 = {m['id'][:1] + m['kind']: m for m in d2['marks']}
            check('crowd, the spotter\'s page: an enemy tapped twice on one bunker stays one mark (its page counts a second tap as "seen again": two live enemies on one bunker need a change there)',
                  [x[1] for x in d1['e']] == ['now'], d1['e'])
            check('crowd, the spotter\'s page: the bunker of an eliminated enemy tapped again is a new enemy beside the X, and a teammate tapped in your bunker is drawn beside you; every mark whole, none touching',
                  sorted(x[1] for x in d2['e']) == ['now', 'x'] and len(d2['m']) == 1 and not hd['hits'] and not [w for w in wh if w[2] < w[3]] and abs(mk2['enow']['y'] - mk2['ex']['y']) < 0.6,
                  (d2['e'], d2['m'], hd['hits'], [w for w in wh if w[2] < w[3]]))
            await ctx.close(); await pg.context.close()
            # the demo: a point at 5 v 5, five enemies (two doubled up in their D1) and four teammates round you
            pg = await demo()
            dd = await pg.evaluate("() => { const d = __hud.paintAt({ demoAt: 5000 }); return { count: d.count, e: d.enemies, m: d.mates, marks: d.marks.map(m => ({ id: m.id, team: m.team, kind: m.kind, x: m.x, y: m.y, x0: m.x0, y0: m.y0, k: m.k })), meAt: d.meAt }; }")
            wd = await pg.evaluate("() => (0, eval)(" + json.dumps(WHOLE) + ")(__hud().dbg)"); hd = await pg.evaluate("() => (0, eval)(" + json.dumps(MARKHITS) + ")(__hud().dbg)")
            late = await pg.evaluate("() => { const d = __hud.paintAt({ demoAt: 28500 }); return { count: d.count, e: d.enemies }; }")
            e34 = [m for m in dd['marks'] if m['id'] in ('e3', 'e4')]
            check('crowd, the demo: a point at 5 v 5 with ten dots (five enemies, two of them doubled up in their D1, drawn side by side a step smaller; four teammates and you), every mark whole; at 28 s one enemy is out: 5 v 4',
                  dd['count'] == '5v5' and sorted(x[0] for x in dd['e']) == ['e1', 'e2', 'e3', 'e4', 'e5'] and sorted(x[0] for x in dd['m']) == ['t1', 't2', 't3', 't4'] and len(e34) == 2
                  and abs(e34[0]['y'] - e34[1]['y']) < 0.6 and abs(e34[0]['x'] - e34[1]['x']) > 20 and all(m['k'] == 0.8 for m in e34) and not hd and not [w for w in wd if w[2] < w[3]] and late['count'] == '5v4' and ['e2', 'x'] in late['e'],
                  (dd['count'], dd['e'], dd['m'], e34, hd[:2], [w for w in wd if w[2] < w[3]], late))
            await pg.context.close()

        # ------------------------------------------------------------------ v0.5: ghosts, the stack step, the sight cone, the lane tone, the quiet map
        if 'v05' in want:
            pg = await live('t5ghost', init=INK, modules='repo')
            # a game: o.p = [[bunker, age ms, team, id, out]], o.alive = their head count, o.base = no clock and you at your base
            GH = """(o) => { const t = __hud.now(), S = FIELD.SPOTS, at = (n) => { const s = S.filter(q => q.name === n)[0]; if (!s) throw new Error('no bunker ' + n); return { x: s.x, y: s.y, spot: s.name }; };
              const st = { players: o.p.map((q, i) => Object.assign({ id: q[3] || ('p' + i), team: q[2] || 'them' }, at(q[0]), q[4] ? { out: true, outAt: t - q[1] } : { seenAt: t - q[1] })) };
              if (o.alive) st.alive = { us: 5, them: o.alive }; if (!o.base) { st.point = { startedAt: t - 40000, lengthSec: 180 }; st.me = at('D2'); }
              return st; }"""
            PAINTG = """(st) => { window.__ink = []; window.__inkOn = true; let d; try { d = __hud.paintAt({ state: st }); } finally { window.__inkOn = false; }
              return { e: d.enemies, m: d.mates, ghosts: d.ghosts, marks: d.marks.map(m => ({ id: m.id, team: m.team, kind: m.kind, k: m.k, x: m.x, y: m.y })), rim: d.rim, hidden: d.hidden, lanes: d.lanes, laneAt: d.laneAt || [], msg: d.msg,
                cone: d.cone, quiet: d.quiet, ink: window.__ink.filter(i => i.on === 'lens').slice() }; }"""
            async def game(**o): return await pg.evaluate(PAINTG, await pg.evaluate(GH, o))
            g1 = await game(alive=5, p=[['their D1', 500, 'them', 'e1'], ['their S2', 4000, 'them', 'e2'], ['their CAN 2', 12000, 'them', 'g1'], ['their CAKE 1', 20000, 'them', 'g2'],
                                        ['their TEMPLE 2', 26000, 'them', 'g3'], ['their HOME', 31000, 'them', 'g4'], ['S1', 12000, 'us', 't1']])
            gink = sorted(set((i['c'], i['w'], tuple(i['d']), round(i['a'], 2)) for i in g1['ink'] if i['k'] == 'stroke' and i['d'] == [4.0, 4.0]))
            check('v0.5 ghosts: an enemy last known 10 to 30 s ago is a ghost, not a live mark: 12 s, 20 s and 26 s old give three ghosts a step fainter each (0.72, 0.52, 0.34); 31 s old is gone; a teammate older than 10 s is simply gone',
                  sorted(x[0] for x in g1['e']) == ['e1', 'e2'] and [(g['id'], g['a']) for g in g1['ghosts']] == [('g1', 0.72), ('g2', 0.52), ('g3', 0.34)] and not g1['m'], (g1['e'], g1['ghosts'], g1['m']))
            check('v0.5 ghosts, as drawn: a small dotted diamond (3 px in dashes of 4, the enemy red, no black edge, no age written), at its own opacity',
                  gink == [('#ff6152', 3.0, (4.0, 4.0), 0.34), ('#ff6152', 3.0, (4.0, 4.0), 0.52), ('#ff6152', 3.0, (4.0, 4.0), 0.72)], gink)
            check('v0.5 ghosts are never counted: SNAKE and DORITO count the live enemies only (DORITO 1, SNAKE 1; the ghost in their TEMPLE 2 is not counted)',
                  'DORITO 1' in g1['rim'] + g1['hidden'] and 'SNAKE 1' in g1['rim'] + g1['hidden'], (g1['rim'], g1['hidden']))
            g6 = await game(alive=5, p=[['their CAN 2', 29000, 'them', 'h1'], ['their CAKE 1', 31000, 'them', 'h2'], ['their D1', 45000, 'them', 'h3']])
            check('v0.5 ghosts end at 30 s: with room for every ghost, 29 s old is still a ghost (the faintest step); 31 s and 45 s old are gone', [(g['id'], g['a']) for g in g6['ghosts']] == [('h1', 0.34)], g6['ghosts'])
            # a lane: the first of their bunkers where one live enemy has an open lane on you in D2; the same player as a ghost gives none
            spots = await pg.evaluate("FIELD.SPOTS.filter(s => s.side === 'them').map(s => s.name)")
            lane_spot, live1 = None, None
            for sp in spots:
                r_ = await game(alive=5, p=[[sp, 500, 'them', 'x1']])
                if r_['lanes'] >= 1 and r_['msg']: lane_spot, live1 = sp, r_; break
            gh1 = await game(alive=5, p=[[lane_spot or 'their D1', 12000, 'them', 'x1']])
            check('v0.5 ghosts are never live: an enemy in %s with an open lane on you raises the lane (%s); the same player 12 s old is only a ghost, no lane, no message, no cover' % (lane_spot, live1 and live1['msg']),
                  lane_spot is not None and gh1['lanes'] == 0 and not gh1['laneAt'] and gh1['msg'] in (None, '', 'MAP NOT MEASURED') and [g['id'] for g in gh1['ghosts']] == ['x1'], (lane_spot, gh1['lanes'], gh1['msg'], gh1['ghosts']))
            g2 = await game(alive=3, p=[['their D1', 500, 'them', 'e1'], ['their S2', 3000, 'them', 'e2'], ['their CAN 2', 12000, 'them', 'g1'], ['their CAKE 1', 15000, 'them', 'g2'], ['their D1', 11000, 'them', 'g3']])
            check('v0.5 ghosts: never more enemy marks than players they have left (3 left, 2 live: one ghost, the freshest); none on a bunker a live mark holds',
                  [g['id'] for g in g2['ghosts']] == ['g1'] and len(g2['e']) == 2, (g2['e'], g2['ghosts']))
            g3 = await game(base=True, p=[['their CAN 2', 12000, 'them', 'g1'], ['their CAKE 1', 15000, 'them', 'g2']])
            check('v0.5 ghosts: none between points', not g3['ghosts'], g3['ghosts'])
            g5 = await game(alive=5, p=[['their CAN 2', 12000, 'them', 'g1'], ['their CAN 2', 13000, 'them', 'g2'], ['their D1', 800, 'them', 'e1']])
            check('v0.5 ghosts: two ghosts at one bunker are laid side by side like any doubled-up pair, never on each other or on a live mark', len(g5['ghosts']) == 2 and abs(g5['ghosts'][0]['x'] - g5['ghosts'][1]['x']) > 15 and not await pg.evaluate("(d) => (0, eval)(" + json.dumps(MARKHITS) + ")(d)", dict(marks=g5['marks'], ghosts=g5['ghosts'])), g5['ghosts'])
            # the stack step
            s1 = await game(alive=5, p=[['their D1', 500, 'them', 'e1'], ['their D1', 3000, 'them', 'e2'], ['their S2', 800, 'them', 'e3'], ['D2', 500, 'us', 't1'], ['S1', 500, 'us', 't2']])
            ks = {m['id']: m['k'] for m in s1['marks']}
            check('v0.5: two or more at one bunker are drawn a step smaller (0.8): the pair in their D1 and the teammate in your own bunker; a player alone is full size',
                  ks == {'e1': 0.8, 'e2': 0.8, 'e3': 1, 't1': 0.8, 't2': 1}, ks)
            # the sight cone: two thin rays, only with a compass, never a fill
            nc = await game(alive=5, p=[['their D1', 500, 'them', 'e1']])
            await pg.evaluate(ORI); await pg.evaluate('window.__alpha = 20'); await pg.wait_for_timeout(700)
            cn = await game(alive=5, p=[['their D1', 500, 'them', 'e1']])
            rays = [i for i in cn['ink'] if i['c'].startswith('rgba(255, 255, 255')]
            check('v0.5 sight cone: with the compass, two thin white rays from your arrow where you look (2 px, fainter in three steps, 150 px, 60 degrees apart), lines only; without a compass none',
                  nc['cone'] is None and cn['cone'] is not None and cn['cone']['len'] == 150 and cn['cone']['half'] == 30 and len(rays) == 3 and all(i['k'] == 'stroke' and i['w'] == 2.0 for i in rays)
                  and sorted(round(float(i['c'].split(',')[3].strip(' )')), 2) for i in rays) == [0.18, 0.32, 0.5], (nc['cone'], cn['cone'], rays))
            o1 = await pg.evaluate(ONE)
            check('v0.5 sight cone: the lens rules still hold with it (no filled area, nothing in the margin)', one_ok(o1), o1)
            await pg.context.close()
            # the lane tone: once when a lane opens, not while it stays, again when a new one opens; the talker only
            pg = await live('t5tone', modules='repo')
            await pg.wait_for_timeout(2800)                                   # the server names the talker
            st_lane = await pg.evaluate(GH, dict(alive=5, p=[[lane_spot or 'their D1', -600000, 'them', 'x1']]))
            st_none = await pg.evaluate(GH, dict(alive=5, p=[['their HOME', -600000, 'them', 'x2']]))
            t0 = (await pg.evaluate('__hud()'))['tones']
            await pg.evaluate(POST, dict(room='t5tone', body=dict(state=st_lane))); await pg.wait_for_timeout(900); t1 = (await pg.evaluate('__hud()'))['tones']
            await pg.wait_for_timeout(900); t2 = (await pg.evaluate('__hud()'))['tones']
            await pg.evaluate(POST, dict(room='t5tone', body=dict(state=st_none))); await pg.wait_for_timeout(700)
            await pg.evaluate(POST, dict(room='t5tone', body=dict(state=st_lane))); await pg.wait_for_timeout(900); t3 = (await pg.evaluate('__hud()'))['tones']
            check('v0.5 lane tone: a rising beep once when an enemy gets an open lane on you, not again while it stays, again for a new one', (t0, t1, t2, t3) == (0, 1, 1, 2), (t0, t1, t2, t3))
            # the quiet map: nothing new for 5 s during a point dims the field; anything new brings it back
            await pg.evaluate(POST, dict(room='t5tone', body=dict(ping=True)))
            await pg.evaluate(POST, dict(room='t5tone', body=dict(state=await pg.evaluate(GH, dict(alive=5, p=[['their HOME', -600000, 'them', 'q1']])))))
            async def spotter_for(ms):                                         # a spotter is on (its page says "still here" every 1.5 s)
                for _ in range(int(ms / 1500)): await pg.evaluate(POST, dict(room='t5tone', body=dict(ping=True))); await pg.wait_for_timeout(1500)
            await spotter_for(3000); q1 = await pg.evaluate("() => __hud().dbg.quiet")
            await spotter_for(7500); q2 = await pg.evaluate("() => __hud().dbg.quiet")
            await pg.evaluate(POST, dict(room='t5tone', body=dict(state=await pg.evaluate(GH, dict(alive=5, p=[['their HOME', -600000, 'them', 'q1'], ['their CAN 2', 200, 'them', 'q2']])))))
            await pg.wait_for_timeout(500); q3 = await pg.evaluate("() => __hud().dbg.quiet")
            check('v0.5 quiet map: during a point, nothing new for 5 s dims the field a step; a new mark brings it straight back', (q1, q2, q3) == (False, True, False), (q1, q2, q3))
            await pg.context.close()

        ignore = ('t4sig', 't4keep', 't6maui', 't6sunol', 'ERR_CONNECTION_REFUSED', 'ERR_INCOMPLETE_CHUNKED_ENCODING', 'ERR_EMPTY_RESPONSE')
        real = [e for e in errors if 'PAGEERROR' in e or not any(x in e for x in ignore)]
        check('no page errors', not real, real[:3] or '')
        await b.close()
    return summary()

def summary():
    """Print every line and the TOTAL (PASS and FAIL lines only: SKIP and NOTE lines are not checks)."""
    print('\n'.join(results))
    ok, bad = sum(r.startswith('PASS') for r in results), sum(r.startswith('FAIL') for r in results)
    print('TOTAL %d / %d' % (ok, ok + bad))
    return bad == 0 and ok > 0

if async_playwright is None:                     # this machine has no Playwright: the code checks only, and say what was not run
    static_checks(open(HUD, encoding='utf-8').read()) if 'static' in want else None
    rest_ = [w for w in want if w != 'static']
    if rest_: results.append('FAIL  not run, Playwright is not installed: ' + ' '.join(rest_))
    sys.exit(0 if summary() else 1)
SRV.start()
try:
    try: passed = asyncio.run(main())
    except Exception as e:                       # a check that cannot go on is a failed check: say what was found up to there
        results.append('FAIL  the checks stopped early: ' + (type(e).__name__ + ': ' + str(e)).replace('\n', ' ')[:200])
        summary(); passed = False
finally: SRV.stop()
sys.exit(0 if passed else 1)
