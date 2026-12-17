"""Speedball HUD v0.4: checks of the lens rules, of the "never show old as live" rules, of the hands-free flow
   and of the voice path.

   python3 tests/test_lens_rules.py [section ...]
   sections: static start hands demo ring picker fonts phone bar caps marks called facing skew fuzz errorscreen
             spotter signal restart spotterpage compass voice mic fields modules anim perf flip lead late hidden review

   Starts its own team server on a test port (HUD_TEST_PORT, default 3124). Needs Node 18+, Python 3 and Playwright.
   HUD_PAGE=/some.html and HUD_FILE=path check another copy of the page (used by planted_bugs.py).
   The three v0.4 modules are replaced by the stand-ins in tests/doubles, so every check means the same whatever
   the real callouts.js, voice.js and fields.js say; the "modules" section also runs the repo's own modules."""
import asyncio, json, os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import *

PAGE = os.environ.get('HUD_PAGE', '/hud')
HUD = os.environ.get('HUD_FILE') or os.path.join(ROOT, 'public', 'hud.html')
SRV = Server()
ALL = ['static', 'start', 'hands', 'demo', 'ring', 'picker', 'fonts', 'phone', 'bar', 'caps', 'marks', 'called', 'facing', 'skew', 'fuzz',
       'errorscreen', 'spotter', 'signal', 'restart', 'spotterpage', 'compass', 'voice', 'mic', 'fields', 'modules', 'anim', 'perf',
       'flip', 'lead', 'late', 'hidden', 'review']
want = [a for a in sys.argv[1:] if not a.startswith('-')] or ALL
results = []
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

SWEEP = """(a) => {
  const cv = document.getElementById('hud'), c2 = cv.getContext('2d');
  const out = { paints: 0, marginLit: 0, minSize: 99, maxBig: 0, maxLit: 0, outside: [], overlaps: [], maxE: 0, maxM: 0, hidden: 0, msgs: {}, sizes: {}, errs: 0, me: {}, views: {} };
  const hit = (p, q) => p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
  const fixedRoles = ['count', 'time', 'status', 'you', 'msg', 'rim', 'nosignal'];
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
    if (d.hidden.length) out.hidden++;
    if (d.msg) out.msgs[d.msg.replace(/[0-9]/g, '#')] = 1;
    out.me[d.me] = 1; out.views[d.view] = 1;
  }
  out.msgs = Object.keys(out.msgs); out.sizes = Object.keys(out.sizes).map(Number).sort((x, y) => x - y); out.me = Object.keys(out.me); out.views = Object.keys(out.views);
  out.outside = out.outside.slice(0, 4); out.overlaps = out.overlaps.slice(0, 4);
  return out;
}"""
def rules(tag, o, big=20):
    check(tag + ': nothing lit in the 40 px margin (%d paints)' % o['paints'], o['marginLit'] == 0 and o['errs'] == 0, '' if o['marginLit'] == 0 and o['errs'] == 0 else (o['marginLit'], o['errs']))
    check(tag + ': every word 20 px or larger', o['minSize'] >= 20, 'sizes ' + str(o['sizes']))
    check(tag + ': words inside the margin', not o['outside'], o['outside'] or '')
    check(tag + ': no word on top of another', not o['overlaps'], o['overlaps'] or '')
    check(tag + ': no filled areas (largest solid block %d px, limit %d; %.1f%% of the lens lit)' % (o['maxBig'], big, o['maxLit'] * 100), o['maxBig'] <= big and o['maxLit'] < 0.12)
    check(tag + ': at most 4 enemies and 4 teammates', o['maxE'] <= 4 and o['maxM'] <= 4, (o['maxE'], o['maxM']))

# The lens rules for whatever is on the canvas right now (one paint): margin, sizes, no fills, 4 + 4.
ONE = """() => { const h = __hud(), d = h.dbg, cv = document.getElementById('hud'), px = cv.getContext('2d').getImageData(0, 0, 600, 600).data, sq = new Uint16Array(360000);
  let margin = 0, big = 0;
  for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) { const n = y * 600 + x; if (px[n * 4] + px[n * 4 + 1] + px[n * 4 + 2] <= 60) continue;
    if (x < 40 || x >= 560 || y < 40 || y >= 560) margin++; const v = (x && y) ? 1 + Math.min(sq[n - 1], sq[n - 600], sq[n - 601]) : 1; sq[n] = v; if (v > big) big = v; }
  const out = d.words.filter(w => w.box[0] < 40 || w.box[1] < 40 || w.box[2] > 560 || w.box[3] > 560).map(w => w.t);
  return { margin, big, min: Math.min(99, ...d.words.map(w => w.size)), out, e: d.enemies.length, m: d.mates.length, err: d.error || null, n: h.paintErrors }; }"""
def one_ok(o): return o['margin'] == 0 and o['big'] <= 20 and o['min'] >= 20 and not o['out'] and o['e'] <= 4 and o['m'] <= 4 and not o['err']

QUIET = "__hud.quiet()"            # Jarvis has finished speaking and his echo window is closed (the microphone is listened to again)
def server_stop(): SRV.stop()
def server_start(): SRV.start()

POST = "(a) => (window.__fetch || fetch)('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ sentAt: Date.now() }, a.body)) }).then(r => r.status)"
DBG = """() => { const h = __hud(), d = h.dbg || {}; return { noSignal: d.noSignal, count: d.count, status: d.status, statusNow: d.statusNow, msg: d.msg, you: d.you, e: d.enemies, m: d.mates, rim: d.rim, hidden: d.hidden,
  noCompass: d.noCompass, me: d.me, at: d.at, view: d.view, micDown: d.micDown, rowAlpha: d.rowAlpha, roles: (d.words || []).map(w => w.role), ages: (d.words || []).filter(w => w.role === 'age').map(w => w.t),
  marks: d.marks || [], lanes: d.lanes, cover: d.cover, err: d.error || null }; }"""
CYAN = "() => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 70 && d[i + 2] > 150) n++; return n; }"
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
    for (let y = 0; y < 81; y++) for (let x = 0; x < 81; x++) { const i = (y * 81 + x) * 4; if (px[i] > 200 && px[i + 1] < 115 && px[i + 2] < 60) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    return [x1 - x0 + 1, y1 - y0 + 1]; };
  for (const kind of ['now', 'last', 'call']) {
    const p = { id: 'z', team: 'them', x: 0, y: -22, seenAt: kind === 'now' ? t + 600000 : t - 3000 }; if (kind === 'call') { p.src = 'call'; p.seenAt = t; }
    d = __hud.paintAt({ state: { me: { x: 10, y: -12, spot: '' }, players: [p] } }); out[kind] = box('z'); }      // you 10 ft across and back: under 50 px, so no lane
  return { bunker: [Math.round(bw), Math.round(bh), bn], marks: out, scale: s }; }"""
def marks_big(sz): return all(min(m) >= 1.2 * max(z['bunker'][:2]) for z in sz for m in z['marks'].values())
# Is a live enemy mark drawn whole when other things are drawn next to it?  The mark is painted alone first (you at meA),
# then with the others (and you at me); every pixel of it that was lit in its own colour must still be.  Only the mark's
# own diamond is looked at (a.r out from its middle), not the start of a lane to it, and only pixels inside its strokes
# (lit with all four neighbours lit): the ring view zooms when a mark is added, so the mark lands a fraction of a pixel
# elsewhere and the soft edges of its strokes change; a cut into it does not.  (REVIEW finding 6 / repro 17: an
# age tag or an older mark painted over a live one; big marks make overlaps common.)
KEPT = """(a) => { const t = __hud.now(), P = (l) => l.map(p => Object.assign({ team: 'them' }, p, { seenAt: p.age == null ? t + 600000 : t - p.age }));
  const lit = (d, id) => { const m = d.marks.filter(k => k.id === id)[0]; if (!m) return null; const px = document.getElementById('hud').getContext('2d').getImageData(Math.round(m.x) - 24, Math.round(m.y) - 24, 49, 49).data, o = [];
    for (let i = 0; i < px.length; i += 4) { const q = i / 4, dx = q % 49 - 24, dy = Math.floor(q / 49) - 24; o.push(Math.abs(dx) + Math.abs(dy) <= a.r && px[i] > 200 && px[i + 1] < 115 && px[i + 2] < 60); }
    return { o: o, x: m.x, y: m.y }; };
  const st = (me, pl) => ({ alive: { us: 3, them: 4 }, me: me, players: pl });
  const A = lit(__hud.paintAt({ heading: a.heading, state: st(a.meA || a.me, P([a.fresh])) }), a.fresh.id);
  const d = __hud.paintAt({ heading: a.heading, state: st(a.me, P([a.fresh].concat(a.others))) }), B = lit(d, a.fresh.id);
  if (!A || !B) return { kept: 0, lit: 0, e: d.enemies };
  let n = 0, k = 0; for (let i = 50; i < A.o.length - 50; i++) if (A.o[i] && A.o[i - 1] && A.o[i + 1] && A.o[i - 49] && A.o[i + 49]) { n++; if (B.o[i]) k++; }
  return { kept: Math.round(k / Math.max(1, n) * 1000) / 1000, lit: n, e: d.enemies, tags: d.marks.filter(m => m.tag).map(m => m.id + (m.bare ? ' bare' : '')) }; }"""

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
        if 'static' in want:
            scale = re.search(r"var TYPE = \{([^}]*)\}", src)
            sizes = sorted(int(x) for x in re.findall(r":\s*(\d+)", scale.group(1))) if scale else []
            check('code: the type scale has no size under 20', bool(sizes) and min(sizes) >= 20, sizes)
            calls = js_calls(src, 'txt')
            bad = [c for c in calls if len(c) < 4 or not c[3].strip().startswith('TYPE.')]
            check('code: every word is drawn in a size from the type scale (%d places)' % len(calls), len(calls) >= 12 and not bad, bad[:2] or '')
            fonts = re.findall(r"\.font = ([^;]+);", src)
            check('code: one place sets the font, always bold (700)', fonts == ['fontOf(size)'] and "(FS[size] = '700 ' + size + 'px ' + FONT)" in src, fonts)
            check('code: text reaches the canvas in two places only (words, and the clock digits)', len(re.findall(r"\.fillText\(", src)) == 2, len(re.findall(r"\.fillText\(", src)))
            chev = [l.strip() for l in src.split('\n') if 'chevron(' in l and 'function chevron' not in l]
            check('code: the only arrow on the lens is your own marker (the ring view\'s, and the full field\'s when a compass reads)', len(chev) == 2 and all('C.me' in c for c in chev), chev)
            check('code: no gradient, no glow, no facing field', all(x not in src for x in ('createRadialGradient', 'createLinearGradient', 'shadowBlur', 'p.h')))
            check('code: no touch or pointer gesture is wired to the lens', all(x not in src for x in ('pointerdown', 'pointerup', 'touchstart', 'touchend')))
            keys = sorted(set(re.findall(r"'(shud\.[\w.]*)'", src)))
            check('code: nothing is saved but the compass sign, the last field, the side of each field and the last map of each room (no saved view)', keys == ['shud.field', 'shud.layout.', 'shud.side.', 'shud.sign'], keys)
            sp_ = re.search(r"function safePaint\(t, wall\) \{(.*?)\n  \}\n", src, re.S)
            win = re.search(r"function windowed\(draw\) \{(.*?)\n  \}\n", src, re.S)
            check('code: every picture (the map, NO SIGNAL, HUD ERROR) is drawn through the 520 x 520 window inside the margin',
                  bool(sp_ and win) and 'ctx.rect(40, 40, 520, 520); ctx.clip();' in win.group(1) and sp_.group(1).count('windowed(') == 2 and 'paint(t, wall)' in sp_.group(1) and len(re.findall(r"\bsafePaint\(", src)) >= 3 and len(re.findall(r"(?<!function )(?<![\w.])paint\(t, wall\)", src)) == 1)
            lit_ = sorted(set(x for x in re.findall(r"'([A-Z][A-Z0-9 ·:/?!-]{2,})'", src) if x not in ('POST',)))
            def words_(t): return len([w for w in re.sub(r'\bTHEIR BASE\b', 'X', t.replace('·', ' ')).split() if w])
            long_ = [x for x in lit_ if words_(x) > 3 and x != 'NO MIC · NO SPOTTER']
            check('code: every lens message the page writes is three words or fewer (a bunker name is one word, "·" is none; the status NO MIC · NO SPOTTER is two states)', not long_ and len(lit_) >= 30, long_ or len(lit_))
            i_tag, i_mark = src.rfind('drawTag(MK[i])'), src.find('drawMark(MK[i], t)')
            i_me = [src.find('chevron(PX, PY - 2, 0, 18, C.me, C.team)'), src.find('chevron(mx, my, heading, 15, C.me, C.team)'), src.find("ctx.arc(mx, my, 17, 0, TAU); ctx.fillStyle = '#000'; ctx.fill();")]
            after = src[i_mark:src.find('ctx.restore(); fSize = 0; fLs = -1;', i_mark)] if i_mark > 0 else ''
            check('code: nothing is drawn over a player mark but a more important mark: the age tags (with their black boxes) and your own marker come first, then the marks',
                  0 < i_tag < i_mark and all(0 < i < i_mark for i in i_me) and src.count('drawMark(MK[i], t)') == 2 and not re.search(r"fill\(|fillRect|stroke\(|txt\(|drawTag|chevron", after.split('drawMark(MK[i], t);')[-1]), (i_tag, i_mark, i_me))
            check('code: the "no compass" check of a Start is cancelled by the next Start and by Back', src.count('clearTimeout(compassTimer)') >= 2 and 'compassTimer = setTimeout(' in src)

        # ------------------------------------------------------------------ start screen: the only setup
        if 'start' in want:
            pg = await hud_page(b, PAGE, errors); await pg.wait_for_timeout(500)
            els = await pg.evaluate("""() => [...document.querySelectorAll('#start h1, #start p, #start button, #start button span')].filter(e => (e.textContent.trim() || e.id === 'note') && e.getClientRects().length).map(e => {
              const c = getComputedStyle(e), r = e.getBoundingClientRect(); return { t: e.textContent.trim().slice(0, 24), px: parseFloat(c.fontSize), w: Number(c.fontWeight), box: [r.left, r.top, r.right, r.bottom].map(Math.round) }; })""")
            btn = await pg.evaluate("[...document.querySelectorAll('#root button')].filter(e => e.getClientRects().length).map(e => [e.id, e.textContent.trim().slice(0, 5), Math.round(e.getBoundingClientRect().height), Math.round(e.getBoundingClientRect().width)])")
            text = await pg.evaluate("document.getElementById('start').innerText")
            check('start screen: exactly MAUI, SUNOL and a smaller DEMO', [x[0] for x in btn] == ['go-maui', 'go-sunol', 'goDemo'] and btn[0][1].startswith('MAUI') and btn[1][1].startswith('SUNOL') and btn[2][1] == 'DEMO'
                  and btn[0][2] == btn[1][2] and btn[2][2] * 1.8 <= btn[0][2] and btn[2][3] < btn[0][3], btn)
            check('start screen: no voice or compass buttons, no key hints', not re.search(r'voice callouts|recalibrate|re-align|swipe|\btap\b', text, re.I), text[:120])
            check('start screen: every line bold and 20 px or larger', all(e['px'] >= 20 and e['w'] >= 700 for e in els), [(e['t'], e['px'], e['w']) for e in els if e['px'] < 20 or e['w'] < 700])
            check('start screen: inside the 40 px margin', all(e['box'][0] >= 40 and e['box'][1] >= 40 and e['box'][2] <= 560 and e['box'][3] <= 560 for e in els), [e for e in els if e['box'][0] < 40 or e['box'][1] < 40 or e['box'][2] > 560 or e['box'][3] > 560])
            px = await shot_pixels(pg)
            check('start screen, as drawn: nothing lit in the margin, no filled areas (largest solid block %d px)' % px['big'], px['margin'] == 0 and px['big'] <= 20 and px['total'] > 2000, px)
            FOCUS = "document.activeElement && document.activeElement.id"
            f = [await pg.evaluate(FOCUS)]
            for key in ('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowDown'):
                await pg.keyboard.press(key); f.append(await pg.evaluate(FOCUS))
            check('start screen: the first field is focused; up and down move the focus and stop at the ends', f == ['go-maui', 'go-sunol', 'goDemo', 'goDemo', 'go-sunol', 'go-maui', 'go-maui', 'go-sunol'], f)
            TAGS = "[...document.querySelectorAll('#fields button')].map(b => [b.id, b.querySelector('.sd.l').textContent, b.querySelector('.sd.r').textContent, localStorage.getItem('shud.side.' + b.dataset.field)])"
            t0 = await pg.evaluate(TAGS); await pg.keyboard.press('ArrowRight'); t1 = await pg.evaluate(TAGS); f1 = await pg.evaluate(FOCUS)
            await pg.keyboard.press('ArrowLeft'); t2 = await pg.evaluate(TAGS); f2 = await pg.evaluate(FOCUS)
            check('start screen: a swipe right on a field says the snake is on your right (SNAKE moves to the right of that field, remembered), a swipe left puts it back; the focus stays',
                  t0 == [['go-maui', 'SNAKE', 'DORITO', None], ['go-sunol', 'SNAKE', 'DORITO', None]] and t1 == [['go-maui', 'SNAKE', 'DORITO', None], ['go-sunol', 'DORITO', 'SNAKE', 'R']]
                  and t2 == [['go-maui', 'SNAKE', 'DORITO', None], ['go-sunol', 'SNAKE', 'DORITO', 'L']] and f1 == f2 == 'go-sunol', (t0, t1, t2, f1, f2))
            note = await pg.evaluate("[document.getElementById('note').textContent, document.getElementById('note').className]")
            await pg.keyboard.press('ArrowUp'); note2 = await pg.evaluate("[document.getElementById('note').textContent, document.getElementById('note').className]")
            check('start screen: a field that is not measured shows its note; a measured one shows none', 'estimates' in note[0] and 'warn' in note[1] and note2[0] == '', (note, note2))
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
            check('no team server on this link: the start screen says so (the field stays focused)', 'No team server' in n[0] and n[1] == 'go-maui', n)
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
            ring = await pg.evaluate(PROBE, dict(shape='ring', x=at[0], y=at[1], r=13)); white = await pg.evaluate("(a) => { const d = document.getElementById('hud').getContext('2d').getImageData(Math.round(a[0]), Math.round(a[1]), 1, 1).data; return d[0] > 240 && d[1] > 240 && d[2] > 240; }", at)
            amber = await pg.evaluate("(a) => { const c = document.getElementById('hud').getContext('2d'); let n = 0; for (let i = 0; i < 72; i++) { const d = c.getImageData(Math.round(a[0] + 13 * Math.cos(i * Math.PI / 36)), Math.round(a[1] + 13 * Math.sin(i * Math.PI / 36)), 1, 1).data; if (d[0] > 200 && d[1] > 150 && d[2] < 90) n++; } return n; }", at)
            gap = await pg.evaluate(PROBE, dict(shape='ring', x=at[0], y=at[1], r=9))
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
            check('phone: the bar sits right under the lens, as wide as it, inside the screen, at most 150 px tall', r[6] and abs(r[7] - r[0]) < 1 and abs(r[8] - (r[1] + r[3])) < 1 and abs(r[9] - r[2]) < 1 and r[10] <= 150 and r[8] + r[10] <= r[5], [round(v, 1) for v in r[6:]] if not r[6] else [round(v, 1) for v in r[7:]])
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
            check('the bar appears only when the screen is at least 150 px taller than the lens (10 screen sizes; never at 600 x 600)', not seen, seen)
            await pg.set_viewport_size({'width': 390, 'height': 844}); await pg.wait_for_timeout(150)
            dis = await pg.evaluate("[document.getElementById('say').disabled, document.getElementById('send').disabled, document.getElementById('micBtn').disabled, document.getElementById('say').placeholder]")
            check('bar on the start screen: nothing to type into yet; the box reads "Type a callout…"', dis[:3] == [True, True, True] and dis[3] == 'Type a callout…', dis)
            await pg.click('#goDemo'); await pg.wait_for_timeout(500)
            mic0 = await pg.evaluate("[document.getElementById('micBtn').textContent, document.getElementById('micBtn').getAttribute('aria-pressed')]")
            await pg.click('#say'); await pg.keyboard.type('snake fifty'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
            d = await pg.evaluate(DBG); bar = await pg.evaluate("[document.getElementById('heard').textContent, document.getElementById('said').textContent, document.getElementById('say').value, __hud().view]")
            check('bar: typing a callout and pressing Enter marks the enemy (same path as the microphone)', any(m['kind'] == 'call' for m in d['marks']) and d['msg'] == 'ENEMY · THEIR S50' and bar[0] == 'snake fifty' and bar[2] == '', (d['msg'], bar))
            await pg.wait_for_function("document.getElementById('said').textContent.includes('snake fifty')", timeout=6000)
            await pg.fill('#say', 'jarvis count'); await pg.click('#send'); await pg.wait_for_timeout(300)
            d2 = await pg.evaluate(DBG); bar2 = await pg.evaluate("[document.getElementById('heard').textContent, document.getElementById('say').value]")
            check('bar: the Send button does the same; "Heard" and "Jarvis" each show the last line', bar2 == ['jarvis count', ''] and (d2['msg'] or '').endswith(' V 3') or (d2['msg'] or '').endswith(' V 2'), (d2['msg'], bar2))
            await pg.wait_for_function("__tts.busy === true", timeout=6000); c0 = len(await pg.evaluate("__hud().dbg.marks.filter(m => m.kind === 'call')"))
            await pg.fill('#say', 'dorito two'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(250)
            d3 = await pg.evaluate(DBG); c1 = len([m for m in d3['marks'] if m['kind'] == 'call'])
            check('bar: typing works while Jarvis is speaking (only the microphone waits for him)', c1 == c0 + 1 and d3['msg'] == 'ENEMY · THEIR D2', (c0, c1, d3['msg']))
            await pg.wait_for_function(QUIET, timeout=12000)
            before = await pg.evaluate("[__hud().dbg.marks.length, __tts.spoken.length]")
            await pg.fill('#say', 'what a lovely day'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
            after = await pg.evaluate("[__hud().dbg.marks.length, __tts.spoken.length]"); bar3 = await pg.evaluate("document.getElementById('heard').textContent")
            check('bar: junk typed in does nothing on the lens; the bar shows it was heard and not acted on', before == after and 'what a lovely day' in bar3 and 'no action' in bar3, (before, after, bar3))
            await pg.click('#micBtn'); await pg.wait_for_timeout(200)
            mic1 = await pg.evaluate("[document.getElementById('micBtn').textContent, document.getElementById('micBtn').getAttribute('aria-pressed'), __hud().mic.want, __sr.live === null]"); d = await pg.evaluate(DBG)
            await pg.click('#micBtn'); await pg.wait_for_timeout(200)
            mic2 = await pg.evaluate("[document.getElementById('micBtn').textContent, document.getElementById('micBtn').getAttribute('aria-pressed'), __hud().mic.state]")
            check('bar: the mic button shows the listening state and turns it off and on (off: the lens says NO MIC)', mic0 == ['Mic on', 'true'] and mic1 == ['Mic off', 'false', False, True] and 'NO MIC' in d['statusNow'] and mic2 == ['Mic on', 'true', 'on'], (mic0, mic1, d['statusNow'], mic2))
            keys = await pg.evaluate("(() => { document.getElementById('say').focus(); const v0 = __hud().view; return [v0]; })()")
            await pg.keyboard.type('d2'); val = await pg.evaluate("document.getElementById('say').value")
            check('bar: keys typed in the box go to the box, not to the lens', val == 'd2', val)
            await pg.context.close()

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
            check('live, 7 enemies and 8 teammates sent: 4 and 4 drawn', len(e) == 4 and len(m) == 4, (e, m))
            check('live: the shooter is always one of the four, then the freshest', e[0] == 'e7' and e[1:] == ['e1', 'e2', 'e3'], e)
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
            check('enemy marks (seen now, last seen, called) are clearly bigger than any bunker: wider and taller by a fifth than the longest bunker is long, on both fields\' scales', marks_big(sz), sz)
            # big marks overlap: a live enemy is drawn whole whatever is drawn next to it
            far = {'x': -40, 'y': 50, 'spot': ''}; KR = E_RING + 1
            k1 = await pg.evaluate(KEPT, dict(r=KR, heading=0, me=far, fresh={'id': 'f', 'x': 10, 'y': -30}, others=[{'id': 'o', 'x': 17, 'y': -30, 'age': 4000}, {'id': 'c', 'x': 5, 'y': -25, 'age': 0, 'src': 'call'}]))
            k2 = await pg.evaluate(KEPT, dict(r=KR, heading=0, me=far, fresh={'id': 'f', 'x': 10, 'y': -30}, others=[{'id': 'o1', 'x': 16, 'y': -30, 'age': 3000}, {'id': 'o2', 'x': 4, 'y': -30, 'age': 5000}, {'id': 'o3', 'x': 10, 'y': -36, 'age': 7000}]))
            k3 = await pg.evaluate(KEPT, dict(r=KR, heading=0, meA=far, me={'x': 16, 'y': -24, 'spot': ''}, fresh={'id': 'f', 'x': 10, 'y': -30}, others=[]))
            check('overlapping marks: a live enemy is drawn whole and on top: beside an older and a called mark 5 to 7 ft away; in a cluster of three older ones and their age tags; with you 8 ft away (every lit pixel of it stays)',
                  all(k['kept'] >= 0.98 and k['lit'] > 250 for k in (k1, k2, k3)) and [x[0] for x in k1['e']] == ['f', 'c', 'o'], [(k['kept'], k['lit'], k['tags']) for k in (k1, k2, k3)])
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
            pe = await pg.evaluate(PROBE, dict(shape='diamond', x=mk['c1']['x'], y=mk['c1']['y'], r=E_CALL)); pm = await pg.evaluate(PROBE, dict(shape='ring', x=mk['c2']['x'], y=mk['c2']['y'], r=9))
            he = await pg.evaluate(PROBE, dict(shape='diamond', x=mk['s1']['x'], y=mk['s1']['y'], r=E_RING)); hm = await pg.evaluate(PROBE, dict(shape='ring', x=mk['s2']['x'], y=mk['s2']['y'], r=8))
            check('called marks, as drawn: a broken outline (4 gaps) around a dark centre; a last-seen mark has none',
                  pe['gaps'] == 4 and pm['gaps'] == 4 and not pe['centre'] and not pm['centre'] and he['gaps'] == 0 and hm['gaps'] == 0 and 0.3 < pe['on'] < 0.9 and 0.3 < pm['on'] < 0.9, (pe, pm, he, hm))
            st = await pg.evaluate(CALLED, dict(age=9500))
            d = await pg.evaluate("(st) => { const d = __hud.paintAt({ state: st }); return { e: d.enemies, marks: d.marks }; }", st); mk = {x['id']: x for x in d['marks']}
            st2 = await pg.evaluate(CALLED, dict(age=10200))
            d2 = await pg.evaluate("(st) => { const d = __hud.paintAt({ state: st }); return { e: d.enemies, m: d.mates }; }", st2)
            check('called marks follow the 10 s rule: fading at 9.5 s, gone at 10.2 s', mk['c1']['kind'] == 'call' and mk['c1']['tag'] in ('9s', '10s') and 0.2 < mk['c1']['a'] < 0.8 and 'c1' not in dict(d2['e']) and 'c2' not in dict(d2['m']), (mk['c1'], d2))
            many = await pg.evaluate("""() => { const t = Date.now(), P = []; for (let i = 0; i < 6; i++) { P.push({ id: 'ce' + i, team: 'them', x: -50 + i * 18, y: -40, seenAt: t - i * 500, src: 'call' }); P.push({ id: 'cm' + i, team: 'us', x: -50 + i * 18, y: 40, seenAt: t - i * 500, src: 'call' }); }
              const d = __hud.paintAt({ state: { players: P } }); return [d.enemies.length, d.mates.length, d.enemies.every(x => x[1] === 'call')]; }""")
            check('called marks follow the 4 + 4 rule: 6 and 6 called, 4 and 4 drawn', many == [4, 4, True], many)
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
                pulse = []
                for _ in range(3): pulse.append(await pg.evaluate("__hud().dbg.pulse")); await pg.wait_for_timeout(230)
                okp = all(len(p_) == 2 and all(E_RING + 4 - 0.01 <= r_ <= E_RING + 28.01 and 0 <= a_ <= 1.0001 for r_, a_ in p_) for p_ in pulse)
                check('glasses clock %+d s off the server: the shot draws, ages are right, nothing breaks; the pulse runs out from the shooter on the server\'s clock (its rings never inside the mark, never brighter than full)' % (off // 1000),
                      n == 0 and not perr and d['msg'] == 'INCOMING · THEIR S2' and e.get('e1') == 'now' and e.get('e2') == 'last' and d['ages'] and d['ages'][0] in ('4s', '5s') and okp, (n, perr[:1], d['msg'], d['e'], d['ages'], [[[round(r_), round(a_, 2)] for r_, a_ in p_] for p_ in pulse]))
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
                  const boxes = d.words.map(w => [w.box[0] - 3, w.box[1] - 3, w.box[2] + 3, w.box[3] + 3]);
                  for (const band of [[40, 78], [530, 560]]) { const px = c2.getImageData(40, band[0], 520, band[1] - band[0]).data;
                    for (let y = band[0]; y < band[1]; y++) for (let x = 40; x < 560; x++) { const k = ((y - band[0]) * 520 + (x - 40)) * 4; if (px[k] + px[k + 1] + px[k + 2] <= 60) continue;
                      if (!boxes.some(b => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])) { out.leak++; if (!out.leakAt) out.leakAt = [i, x, y]; } } }
                }
                out.maxE = Math.max(out.maxE, d.enemies.length); out.maxM = Math.max(out.maxM, d.mates.length);
                for (const w of d.words) { if (w.size < out.minSize) out.minSize = w.size; if (/NaN|undefined|null|Infinity|object|OBJECT|UNDEFINED|NAN/.test(w.t)) out.threw.push([i, 'bad text ' + w.t]); }
              }
              out.threw = out.threw.slice(0, 5); out.mod = __hud().modErrors; return out; }""", ring)
              check(fview + ', 600 random and malformed game states: every one paints, no junk text', r['n'] == 600 and not r['threw'], r['threw'] or '')
              check(fview + ', ...and still: nothing in the margin, words 20 px+, at most 4 and 4', r['margin'] == 0 and r['minSize'] >= 20 and r['maxE'] <= 4 and r['maxM'] <= 4, (r['margin'], r['minSize'], r['maxE'], r['maxM']))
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
            d = await pg.evaluate(ST); px = await pg.evaluate(PIXELS); cyan = await pg.evaluate(CYAN)
            check('a fault in the middle of a frame: the lens shows HUD ERROR alone, never a half-drawn map', bool(d['err']) and d['n'] > 5 and set(d['roles']) == {'error'} and cyan == 0 and px['margin'] == 0 and px['big'] <= 20, (d, cyan, px))
            await pg.evaluate("() => { CanvasRenderingContext2D.prototype.arc = window.__arc; }"); await pg.wait_for_timeout(400)
            d2 = await pg.evaluate(ST); cyan = await pg.evaluate(CYAN)
            check('fault gone: the whole map is back on the next frame', d2['err'] is None and 'count' in d2['roles'] and cyan > 1000 and d2['n'] >= d['n'], (d2['err'], cyan))
            await pg.context.close()

        # ------------------------------------------------------------------ nothing old shown as live
        if 'spotter' in want:
            pg = await live('t4spot')
            d = await pg.evaluate(DBG)
            check('no spotter yet: no head count; you are on your base until you or the spotter say otherwise', d['count'] is None and d['status'] == 'NO SPOTTER' and d['you'] == 'YOU · BASE' and d['msg'] is None, d)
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
            lit = await pg.evaluate(PIXELS); cyan = await pg.evaluate(CYAN)
            check('link cut: still the map at 2.0 s, NO SIGNAL by 4.2 s', d2['noSignal'] is False and d['noSignal'] is True, (d2['noSignal'], d['noSignal']))
            check('NO SIGNAL shows no map at all: only its sign and its two lines of words', set(d['roles']) == {'nosignal'} and cyan == 0 and lit['margin'] == 0 and lit['big'] <= 20 and not d['e'] and not d['m'], (d['roles'], cyan, lit))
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
            hh = (await pg.evaluate('__hud()')); cyan = await pg.evaluate(CYAN)
            check('ring view, junk from the compass sensor is ignored: heading unchanged, map still drawn', abs(hh['heading'] - 30) < 2 and hh['paintErrors'] == 0 and cyan > 1000, (hh['heading'], hh['paintErrors'], cyan))
            await pg.context.close()
            pg = await hud_page(b, url(ring=True), errors, sign=0); await start(pg, '#goDemo', compass=False)
            d = await pg.evaluate(DBG); st = await pg.evaluate('__hud()')
            check('ring view, no compass at all: amber dashed ring, swipes turn the map', d['noCompass'] is True and st['calStep'] is None, d)
            o = await pg.evaluate(SWEEP, dict(ks=[600, 5000, 10500, 19500], headings=list(range(0, 360, 15)), fullEvery=5)); rules('ring view, no compass, 4 moments x 24 headings', o)
            await pg.context.close()
            pg = await demo()
            await pg.evaluate(ORI); await pg.evaluate('window.__alpha = -40'); await pg.wait_for_timeout(700)
            st = await pg.evaluate('__hud()'); d = await pg.evaluate(DBG); amber = await pg.evaluate("() => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 150 && d[i + 2] < 80) n++; return n; }")
            MASKED = "() => { const d = __hud.paintAt({ demoAt: 5000 }), px = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data, m = d.meAt; let h = 0; for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) { if (Math.abs(x - m[0]) <= 22 && Math.abs(y - m[1]) <= 22) continue; const i = (y * 600 + x) * 4; h = (h * 31 + px[i] + px[i + 1] * 7 + px[i + 2] * 13) | 0; } return [h, JSON.stringify(d.marks.map(k => [k.id, Math.round(k.x), Math.round(k.y)])), d.meAngle]; }"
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
            check('full field: turning your head turns only your own marker: the field and every mark stay where they are', p0[0] == p1[0] and p0[1] == p1[1] and abs(((p1[2] - p0[2]) + 540) % 360 - 180 + 115) < 3, (p0[1:], p1[1:]))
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
            check('"snake fifty down": an X where the mark was, one enemy fewer', ['x'] == [m['kind'] for m in d['marks'] if abs(m['x'] - 163) < 3 and abs(m['y'] - 306) < 3] and d['count'] == '3v1', (r['said'], d['count'], d['e']))
            await hush(pg); r = await pg.evaluate("__hud.hear('jarvis undo')"); d = await pg.evaluate(DBG); await pg.wait_for_timeout(600)
            pp = await pg.evaluate("__posts.filter(p => p.body.call).slice(-2).map(p => [p.body.call, p.status])"); asked = [x for x in pp if x[0].get('undo') is True]
            check('undo of an elimination: the mark is alive again and the head count is back', ['call'] == [m['kind'] for m in d['marks'] if abs(m['x'] - 163) < 3 and abs(m['y'] - 306) < 3] and d['count'] == '3v2', (d['count'], d['e']))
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
            col = await pg.evaluate(AMBERAT, await pg.evaluate(STATUSBOX))
            gr = await pg.evaluate("(() => { const g = __sr.last && __sr.last.grammars; if (!g || !g.length) return null; const it = g[0] || g.item(0); let src = String(it && it.src || ''); try { src = decodeURIComponent(src); } catch (e) {} return [g.length, src.slice(0, 400)]; })()")
            check('where the browser takes a grammar, the recogniser is primed with this field\'s words (CALLOUTS.vocabulary: the wake word, the bunkers as said)', bool(gr) and gr[0] == 1 and 'jarvis' in gr[1] and 'snake fifty' in gr[1] and 'dorito two' in gr[1], gr)
            check('microphone on: listening continuously in English from the field tap; the lens shows nothing extra (LIVE, in cyan)', s == [1, [True, False, 'en-US'], 'on'] and d['status'] == 'LIVE' and d['micDown'] is False and col[1] > 30 and col[0] == 0, (s, d['status'], col))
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
            check('microphone denied: the lens says NO MIC (and NO SPOTTER) at once, and it is not asked for again and again', d['status'] == 'NO MIC · NO SPOTTER' and s == [1, 'denied'] and one_ok(o), (d['status'], s, o))
            await pg.evaluate(POST, dict(room='t4mic2', body=dict(ping=True))); await pg.wait_for_timeout(1300); d = await pg.evaluate(DBG)
            col = await pg.evaluate(AMBERAT, await pg.evaluate(STATUSBOX))
            check('microphone denied, spotter on: NO MIC instead of LIVE, in amber', d['status'] == 'NO MIC' and col[0] > 30 and col[1] == 0, (d['status'], col))
            await pg.context.close()
            pg = await hud_page(b, url('t4mic3'), errors, mic='none'); await pg.wait_for_timeout(300)
            note = await pg.evaluate("document.getElementById('note').textContent"); await start(pg, '#go-maui'); await pg.wait_for_timeout(300)
            d = await pg.evaluate(DBG); o = await pg.evaluate(ONE); await pg.wait_for_function("__tts.spoken.length >= 1", timeout=5000); said = await pg.evaluate("__tts.spoken[0]")
            check('no speech recognition in this browser: the start screen says so, the lens says NO MIC, Jarvis says he cannot hear', 'No microphone' in note and 'NO MIC' in d['status'] and one_ok(o) and 'cannot hear' in said, (note, d['status'], said))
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
            check('...for the first 4 seconds, then the row goes back to the link and your bunker', d['msg'] is None and d['status'] == 'NO SPOTTER' and d['you'] == 'YOU · BASE', (d['msg'], d['status'], d['you']))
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
                px = await shot_pixels(pg); note = await pg.evaluate("document.getElementById('note').textContent")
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
                      and sw['marginLit'] == 0 and sw['errs'] == 0 and sw['minSize'] >= 20 and sw['maxBig'] <= 20 and sw['maxE'] <= 4 and not sw['outside'] and not sw['overlaps'], (perr[:2], btn, px, o, h, sw['marginLit'], sw['errs']))
                if 'fields' in gone:
                    check(tag + ': both fields use the practice template, and the lens and the start screen say that it is not the real map', h['layout'].startswith('Template') and 'template' in note and first['msg'] == 'PRACTICE MAP ONLY', (h['layout'], note, first['msg']))
                if 'callouts' in gone:
                    check(tag + ': nothing can be said to Jarvis, so the lens says NO MIC; hearing something does nothing', 'NO MIC' in (d['status'] or '') and h['mic'] is False and r['parse'] is None and r['said'] == '' and len(d2['e']) == 2 and 'did not load' in note, (d['status'], r, note))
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
            check('the repo\'s own modules: on every field an enemy mark is clearly bigger than the biggest bunker (by a fifth, as drawn)', len(sizes) == len(ids) and marks_big(sizes), sizes)
            await pg.click('#goDemo'); await pg.wait_for_timeout(300)
            sw = await pg.evaluate(SWEEP, dict(ks=list(range(100, 32000, 1500)), headings=[0], fullEvery=3)); h = await pg.evaluate("(() => { const h = __hud(); return [h.paintErrors, h.modErrors, h.modLast]; })()")
            rules('the repo\'s own modules, demo', sw)
            check('the repo\'s own modules: no page error, no paint error, no module error', not perr and h[0] == 0 and h[1] == 0, (perr[:2], h))
            await pg.context.close()

        # ------------------------------------------------------------------ smooth: marks ease in and fade out, the row eases, nothing blinks
        if 'anim' in want:
            pg = await live('t4anim', init=CLOCK)
            st = await pg.evaluate(STILL); await pg.evaluate("(st) => { __hud.paintAt({ state: st }); }", st)
            NEW = """(a) => { const st = a.st; if (a.add) st.players.push({ id: 'new1', team: 'them', x: -18, y: -38.5, spot: 'their CAKE', seenAt: Date.now() + 600000 });
              const out = []; for (const dt of a.steps) { __clock.add += dt; const d = __hud.paintAt({ state: st, anim: true }); const m = d.marks.filter(m => m.id === 'new1')[0]; out.push(m ? [Math.round(m.a * 100) / 100, Math.round(m.s * 100) / 100] : null); } return out; }"""
            r = await pg.evaluate(NEW, dict(st=st, add=True, steps=[0, 60, 60, 60, 60, 200]))
            check('a new mark eases in over about a fifth of a second: it does not pop', r[0] is not None and r[0][0] < 0.15 and r[0][1] < 0.7 and r[0][0] < r[1][0] < r[2][0] < r[3][0] <= 1 and r[4] == [1, 1] and r[5] == [1, 1], r)
            ROW = """(a) => { const out = []; for (const dt of a.steps) { __clock.add += dt; const d = __hud.paintAt({ state: a.st, anim: true, voice: true }); const roles = d.words.map(w => w.role);
              out.push([roles.includes('msg'), roles.includes('status') || roles.includes('you'), Math.round(d.rowAlpha * 100) / 100, d.msg]); } return out; }"""
            calm = await pg.evaluate("() => { const t = Date.now(); return { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: t + 600000 }], shot: null, uavUntil: 0 }; }")
            st = calm; await pg.evaluate("(st) => { __hud.paintAt({ state: st }); }", st); await pg.wait_for_function("__hud.quiet()", timeout=12000)
            await pg.evaluate("(st) => { __hud.paintAt({ state: st }); __hud.hear('jarvis count'); }", st)
            r = await pg.evaluate(ROW, dict(st=st, steps=[0] + [20] * 16))
            both = [x for x in r if x[0] and x[1]]; alphas = [x[2] for x in r]
            check('the bottom row eases from the link line to a message: one fades out, then the other fades in, never both at once', not both and r[0][1] and r[-1][0] and r[-1][2] == 1 and min(alphas) < 0.2 and r[-1][3] == '3 V 3' and any(0 < a < 1 for a in alphas), r)
            r = await pg.evaluate(ROW, dict(st=st, steps=[3200] + [20] * 16)); both = [x for x in r if x[0] and x[1]]
            check('...and back the same way when the message is over', not both and r[0][0] and r[-1][1] and r[-1][2] == 1 and min(x[2] for x in r) < 0.2, r)
            # nothing blinks: an alarm with a lane and a cover suggestion, held still for three seconds
            alarm = await pg.evaluate("""() => { const t = Date.now(); return { alive: { us: 3, them: 3 }, point: null, me: { x: 46, y: 35, spot: 'D2' }, players: [
              { id: 'a1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t + 600000 }, { id: 'a2', team: 'us', x: -18, y: 39, seenAt: t + 600000 } ], shot: null, uavUntil: 0 }; }""")
            r = await pg.evaluate("""(st) => { const seen = new Set(); let d; __hud.paintAt({ state: st }); for (let i = 0; i < 30; i++) { __clock.add += 100; d = __hud.paintAt({ state: st, anim: true }); seen.add(document.getElementById('hud').toDataURL()); }
              return [seen.size, d.msg, d.cover, d.lanes, d.anim]; }""", alarm)
            check('nothing blinks: an open-lane alarm with its cover suggestion is the same picture for 3 s (30 frames)', r[0] == 1 and r[1] == 'OPEN LANE · THEIR S2' and r[2] and r[3] == 1 and r[4] is False, r)
            uav = await pg.evaluate("""() => { const t = __hud.now(); const st = { players: [{ id: 'u1', team: 'them', x: 41, y: -54.5, seenAt: t + 600000 }], uavUntil: t + 8000 }; const out = []; __hud.paintAt({ state: st });
              for (let i = 0; i < 24; i++) { __clock.add += 100; const d = __hud.paintAt({ state: st, anim: true }); out.push([d.msg, d.rowAlpha]); } return [new Set(out.map(x => x[0])).size, out.every(x => x[1] === 1), out[0][0]]; }""")
            check('a message whose words change (the UAV countdown) stays put: it does not ease in again every second', uav[0] >= 2 and uav[1] and uav[2].startswith('UAV 0:0'), uav)
            FADE = """(ages) => ages.map(age => { const t = __hud.now(); const d = __hud.paintAt({ state: { players: [{ id: 'f1', team: 'them', x: 0, y: -30, seenAt: t - age }, { id: 'f2', team: 'us', x: 0, y: 30, out: true, outAt: t - age }] }, anim: false });
              return [d.marks.filter(m => m.id === 'f1').map(m => Math.round(m.a * 100) / 100)[0], d.marks.filter(m => m.id === 'f2').map(m => Math.round(m.a * 100) / 100)[0]]; })"""
            r = await pg.evaluate(FADE, [5000, 8900, 9250, 9500, 9750, 9950, 10050])
            check('a mark fades out over its last second (and so does an X); at 10 s it is gone', r[0] == [1, 1] and r[1] == [1, 1] and all(0.6 < x < 0.9 for x in r[2]) and all(0.35 < x < 0.65 for x in r[3]) and all(0.1 < x < 0.4 for x in r[4]) and all(0 < x < 0.12 for x in r[5]) and r[6] == [None, None], r)
            await pg.context.close()

        # ------------------------------------------------------------------ fast: the cost of a frame
        if 'perf' in want:
            COUNT = """(() => { const P = CanvasRenderingContext2D.prototype, n = window.__n = { measureText: 0, fillText: 0, stroke: 0, fill: 0, drawImage: 0, createLinearGradient: 0, save: 0 };
              for (const k of Object.keys(n)) { const o = P[k]; P[k] = function () { n[k]++; return o.apply(this, arguments); }; } })();"""
            pg = await live('t4perf', init=COUNT)
            st = await pg.evaluate(STILL); await pg.evaluate(POST, dict(room='t4perf', body=dict(state=st))); await pg.wait_for_timeout(3600)
            a = await pg.evaluate("[Object.assign({}, __n), __hud.perf()]"); await pg.wait_for_timeout(2000); z = await pg.evaluate("[Object.assign({}, __n), __hud.perf()]")
            frames = z[1]['frames'] - a[1]['frames']; paints = z[1]['paints'] - a[1]['paints']; dm = z[0]['measureText'] - a[0]['measureText']
            check('the cost of a frame is measured and shown in __hud().perf (%.2f ms a paint, %.2f ms a step, %d frames/s, here)' % (z[1]['paintMs'], z[1]['stepMs'], z[1]['fps']),
                  0 < z[1]['paintMs'] < 8 and 0 <= z[1]['stepMs'] < 4 and z[1]['fps'] > 5 and (await pg.evaluate("__hud().perf.frames")) >= z[1]['frames'], z[1])
            check('a quiet map is not redrawn every frame: %d paints in %d frames over 2 s (about ten a second)' % (paints, frames), 12 <= paints <= 26 and frames > paints, (paints, frames))
            check('nothing is measured twice: no text is measured in a steady frame (%d calls in 2 s)' % dm, dm == 0 and z[0]['createLinearGradient'] == 0, (dm, z[0]))
            per = (z[0]['fillText'] - a[0]['fillText']) / max(1, paints), (z[0]['stroke'] - a[0]['stroke']) / max(1, paints), (z[0]['drawImage'] - a[0]['drawImage']) / max(1, paints)
            check('the field is not redrawn stroke by stroke: one picture, %.0f strokes and %.0f words a paint' % (per[1], per[0]), 0.9 <= per[2] <= 1.1 and per[1] <= 20 and per[0] <= 12, per)
            body = await pg.evaluate("""() => { const t = Date.now(); return { state: { alive: { us: 3, them: 3 }, me: { x: 46, y: 35, spot: 'D2' }, players: [{ id: 'e1', team: 'them', x: -51.5, y: -14, spot: 'their S2', seenAt: t }], shot: { id: 'e1', at: t } } }; }""")
            await pg.evaluate(POST, dict(room='t4perf', body=body)); await pg.wait_for_timeout(700)
            a = await pg.evaluate("__hud.perf()"); await pg.wait_for_timeout(1200); z = await pg.evaluate("__hud.perf()")
            frames = z['frames'] - a['frames']; paints = z['paints'] - a['paints']
            check('while something moves (an enemy firing) every frame is drawn: %d paints in %d frames' % (paints, frames), paints >= frames - 3 and frames > 8, (paints, frames))
            await pg.context.close()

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
            MASK0 = """(st) => { __hud.paintAt({ state: st }); const d = document.getElementById('hud').getContext('2d').getImageData(0, 125, 600, 390).data, m = new Uint8Array(600 * 390);
              for (let i = 0; i < m.length; i++) m[i] = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] > 150 ? 1 : 0; window.__m0 = m; let n = 0; for (const v of m) n += v; return n; }"""
            MASK1 = """(st) => { __hud.paintAt({ state: st }); const d = document.getElementById('hud').getContext('2d').getImageData(0, 125, 600, 390).data, m0 = window.__m0; let lit = 0, bad = 0;
              for (let y = 0; y < 390; y++) for (let x = 0; x < 600; x++) { const i = y * 600 + x, b = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2] > 150 ? 1 : 0, a = m0[y * 600 + 599 - x]; if (a || b) { lit++; if (a !== b) bad++; } } return [lit, bad]; }"""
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
            TAGS = "[...document.querySelectorAll('#fields button')].map(b => [b.id, b.querySelector('.sd.l').textContent, b.querySelector('.sd.r').textContent])"
            tg = await pg.evaluate(TAGS)
            await pg.click('#go-maui'); await pg.wait_for_timeout(600); m1 = await pg.evaluate(FLIP); await pg.go_back(); await pg.wait_for_timeout(300)
            await pg.click('#go-sunol'); await pg.wait_for_timeout(600); s1_ = await pg.evaluate(FLIP); await pg.go_back(); await pg.wait_for_timeout(200)
            check('remembered for each field: the start screen shows MAUI with the snake on the right, SUNOL as before; MAUI opens turned from the first frame, SUNOL does not',
                  tg == [['go-maui', 'DORITO', 'SNAKE'], ['go-sunol', 'SNAKE', 'DORITO']] and m1['side'] == 'right' and m1['rim'][0].split()[0] == 'DORITO' and s1_['side'] == 'left' and s1_['rim'][0].split()[0] == 'SNAKE', (tg, m1['side'], m1['rim'], s1_['side'], s1_['rim']))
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
            tg0 = await pg.evaluate(TAGS); geo = await pg.evaluate("""() => [...document.querySelectorAll('#fields button')].map(b => { const r = e => { const q = b.querySelector(e).getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom]; }; return [r('.sd.l'), r('.nm'), r('.sd.r'), r('.tt')]; })""")
            ov = [g for g in geo if not (g[0][2] < g[1][0] and g[1][2] < g[2][0] and (g[0][3] <= g[3][1] or g[0][2] < g[3][0]) and (g[2][3] <= g[3][1] or g[3][2] < g[2][0]))]
            await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowRight'); tg1 = await pg.evaluate(TAGS); fo = await pg.evaluate("document.activeElement.id")
            await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('ArrowLeft'); await pg.keyboard.press('ArrowRight'); tg2 = await pg.evaluate(TAGS); fo2 = await pg.evaluate("document.activeElement.id")
            await pg.keyboard.press('ArrowUp'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(600); h = await pg.evaluate(FLIP)
            check('start screen: each field shows SNAKE and DORITO where they are from his base, clear of the name; a swipe right on SUNOL moves SNAKE to the right; on DEMO a swipe does nothing; SUNOL then opens turned',
                  tg0 == [['go-maui', 'SNAKE', 'DORITO'], ['go-sunol', 'SNAKE', 'DORITO']] and not ov and tg1 == [['go-maui', 'SNAKE', 'DORITO'], ['go-sunol', 'DORITO', 'SNAKE']] and fo == 'go-sunol'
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
                async def lens_at(room, w=600, h=600, mic='ok', touch=False):
                    ctx = await lens_context(b, width=w, height=h, mic=mic, touch=touch)
                    pg = await ctx.new_page(); watch(pg, errors, 'lead-' + room)
                    await pg.goto(LS.base + PAGE + '?room=' + room); await pg.wait_for_selector('#goDemo'); await pg.click('#go-maui'); await pg.wait_for_timeout(300)
                    return pg
                LEAD = """(() => { const h = __hud(); return Object.assign({}, h.lead, { leadMic: h.lead.mic, status: h.dbg && h.dbg.statusNow, msg: h.dbg && h.dbg.msg, mic: h.mic.state, live: !!(window.__sr && __sr.live), spoken: __tts.spoken.slice(),
                  beats: __beats.length, bar: document.getElementById('micBtn').textContent }); })()"""
                SPOT = "(a) => (window.__fetch || fetch)('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sentAt: Date.now(), state: { alive: { us: 3, them: a.them }, me: { x: 46, y: 35, spot: 'D2' }, players: [] } }) }).then(r => r.status)"
                ga = await lens_at('t4lead'); await ga.wait_for_timeout(2500)
                ph = await lens_at('t4lead', 390, 844, touch=True); await until(ph, "__hud().lead.other === true", 4000); await ph.wait_for_timeout(350); pv = (await ph.evaluate(DBG))['msg']; await ph.wait_for_timeout(1700)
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
                      and P['status'] in ('NO SPOTTER', 'LIVE') and P['bar'] == 'Other HUD' and A['status'] in ('NO SPOTTER', 'LIVE'), (A, P))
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
                check('the talker goes away: within 6 s or so the other lens takes over, listens again and speaks again', P3['id'] == P3['me'] and not P3['deaf'] and P3['mic'] == 'on' and P3['bar'] == 'Mic on' and spoke, (P3, spoke))
                await ph.context.close()
                # a talker without a microphone (the glasses' browser may have no speech recognition) hands over to one with a microphone
                gn = await lens_at('t4lead2', mic='none'); await gn.wait_for_timeout(2500)
                G0 = await gn.evaluate(LEAD); gb = await gn.evaluate("__beats.map(b => b.body.lead.mic)")
                check('a lens with no microphone says so with a real false in every "I am here" (never missing, never a string)', bool(gb) and all(x is False for x in gb), gb)
                pm = await lens_at('t4lead2', 390, 844, touch=True); await pm.wait_for_timeout(300)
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
            check('repro 17, full field and ring view (head turned 90 degrees): a live enemy 10 ft from a 5 s old mark is drawn whole; the old one keeps its age tag', all(k['kept'] >= 0.98 and k['lit'] > 250 and len(k['e']) == 2 and len(k['tags']) == 1 for _, k in r17), r17)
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

        ignore = ('t4sig', 't4keep', 'ERR_CONNECTION_REFUSED', 'ERR_INCOMPLETE_CHUNKED_ENCODING', 'ERR_EMPTY_RESPONSE')
        real = [e for e in errors if 'PAGEERROR' in e or not any(x in e for x in ignore)]
        check('no page errors', not real, real[:3] or '')
        await b.close()
    print('\n'.join(results))
    ok = sum(r.startswith('PASS') for r in results)
    print('TOTAL %d / %d' % (ok, len(results)))
    return ok == len(results)

SRV.start()
try:
    try: passed = asyncio.run(main())
    except Exception as e:                       # a check that cannot go on is a failed check: say what was found up to there
        results.append('FAIL  the checks stopped early: ' + (type(e).__name__ + ': ' + str(e)).replace('\n', ' ')[:200])
        print('\n'.join(results)); print('TOTAL %d / %d' % (sum(r.startswith('PASS') for r in results), len(results))); passed = False
finally: SRV.stop()
sys.exit(0 if passed else 1)
