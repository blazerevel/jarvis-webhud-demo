"""The v0.6 lens: the Dec 17 UI spec (SPEC.md of jarvis_lens_ui_export.zip), checked on the real page in a browser.

   python3 tests/test_lens_v06.py [section ...]      sections: layout mirror players you heard callouts bar link status autoflip fuzz modules repaint speed

What is checked comes from the spec and from the lens rules (right eye only, black is see-through, text at least 20 px
bold, 40 px safe margin, thick bright strokes, no fills, never a stale picture). Everything is measured on what the page
draws: its own record of each paint (__hud.paintAt) and the pixels of the canvas. The field model, the callout parser
and the voice are this folder's own modules (public/), not stand-ins."""
import asyncio, json, math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import Server, CHROME, BASE, PORT, PIXELS, lens_context, watch, start, ORI

ALL = ['layout', 'mirror', 'players', 'you', 'heard', 'callouts', 'bar', 'link', 'status', 'autoflip', 'fuzz', 'modules', 'repaint', 'speed']
want = [a for a in sys.argv[1:] if not a.startswith('-')] or ALL
QUIET = '--quiet' in sys.argv
passed = failed = 0
fails = []


def check(name, ok, detail=''):
    global passed, failed
    if ok: passed += 1
    else: failed += 1; fails.append(name)
    if not ok or not QUIET:
        print(('PASS  ' if ok else 'FAIL  ') + name + (('  ' + json.dumps(detail, default=str)[:400]) if (detail not in ('', None) and not ok) else ''))


# A game posted straight into the lens. o: {me, heading, clock (s left, null = no point), alive, p: [{id, team, at, age, out}],
# spotter (default true)}. Returns the lens's own record of the paint, plus its words in a short form.
SCENE = """(o) => { const t = __hud.now(), S = FIELD.SPOTS;
  const at = (n) => { const s = S.filter(q => q.name === n)[0]; if (!s) throw new Error('no spot ' + n); return { x: s.x, y: s.y, spot: s.name }; };
  const P = (o.p || []).map((q, i) => Object.assign({ id: q.id || ('p' + i), team: q.team, src: q.src || 'call' }, q.xy ? { x: q.xy[0], y: q.xy[1], spot: q.spot || '' } : at(q.at),
    q.out ? { out: true, outAt: t - (q.age || 0), seenAt: t - 20000 } : { seenAt: t - (q.age || 0) }));
  const me = o.meXY ? { x: o.meXY[0], y: o.meXY[1] } : at(o.me || 'BASE');
  const st = { players: P, me: me, alive: o.alive || { us: 5, them: 5 } };
  if (o.clock != null) st.point = { startedAt: t - (180 - o.clock) * 1000, lengthSec: 180 };
  const d = __hud.paintAt({ heading: o.heading == null ? 0 : o.heading, state: st, spotter: o.spotter !== false });
  return Object.assign({}, d, { W: (d.words || []).map(w => ({ t: w.t, size: w.size, role: w.role, box: w.box })) });
}"""
RECORD = "() => { const d = __hud.paintAt({}); return Object.assign({}, d, { W: (d.words || []).map(w => ({ t: w.t, size: w.size, role: w.role, box: w.box })) }); }"
FIELDINFO = "() => ({ W: FIELD.WIDTH, L: FIELD.LENGTH, bunkers: FIELD.BUNKERS.map(b => ({ name: b.name, type: b.type, geo: b.geo, solo: false })) })"
# the colour of the canvas at (x, y)
RGB = "(a) => Array.from(document.getElementById('hud').getContext('2d').getImageData(Math.round(a[0]), Math.round(a[1]), 1, 1).data).slice(0, 3)"
# The mean colour of the lit pixels inside a box (a word's colour, whatever its letters)
INK = """(b) => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0, r = 0, g = 0, bl = 0;
  for (let y = Math.max(0, Math.floor(b[1])); y < Math.min(600, Math.ceil(b[3])); y++) for (let x = Math.max(0, Math.floor(b[0])); x < Math.min(600, Math.ceil(b[2])); x++) {
    const i = (y * 600 + x) * 4; if (d[i] + d[i + 1] + d[i + 2] > 150) { n++; r += d[i]; g += d[i + 1]; bl += d[i + 2]; } }
  return n ? [Math.round(r / n), Math.round(g / n), Math.round(bl / n)] : null; }"""
# How many lit pixels inside a box (x0, y0, x1, y1)
LITIN = """(b) => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0;
  for (let y = Math.max(0, Math.floor(b[1])); y < Math.min(600, Math.ceil(b[3])); y++) for (let x = Math.max(0, Math.floor(b[0])); x < Math.min(600, Math.ceil(b[2])); x++) {
    const i = (y * 600 + x) * 4; if (d[i] + d[i + 1] + d[i + 2] > 60) n++; } return n; }"""

BREAKOUT = {'maui': ['S1', 'D1', 'D2', 'HOME', 'SC'], 'sunol': ['S1', 'D1', 'D2', 'HOME', 'KNUCKLE 1']}


def hit(a, b, pad=0):
    return a[0] - pad < b[2] and b[0] - pad < a[2] and a[1] - pad < b[3] and b[1] - pad < a[3]


def words(d, role=None):
    return [w for w in d.get('W', []) if role is None or w['role'] == role]


def text_of(d, role):
    return ' '.join(w['t'] for w in words(d, role))


SERVERS = []
async def main():
    srv = Server().start(); SERVERS.append(srv)
    errors = []
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME)

        rooms = [0]
        async def live(field='maui', side='A', compass=True, mic='ok', wait=4600, quiet=()):
            """The lens on a room of its own, on the field, started; side B = the snake on his right (swiped between points)."""
            ctx = await lens_context(b, modules='repo', mic=mic)
            pg = await ctx.new_page(); watch(pg, errors, field + side, quiet)
            rooms[0] += 1
            await pg.goto(BASE + '/hud.html?room=t6-%s-%d' % (field, rooms[0])); await pg.wait_for_selector('#goDemo')
            if compass: await pg.evaluate(ORI)
            await start(pg, '#go-' + field)
            await pg.wait_for_timeout(500)
            if side == 'B': await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(200)
            if wait: await pg.wait_for_timeout(wait)                 # the map note (4 s) has gone
            return pg

        # ------------------------------------------------------------------ layout: the spec's lens, both fields, both ends
        if 'layout' in want or 'mirror' in want:
            shots = {}
            for fid in ('maui', 'sunol'):
                for side in ('A', 'B'):
                    pg = await live(fid, side)
                    info = await pg.evaluate(FIELDINFO)
                    game = dict(me='D2', heading=(0 if side == 'A' else -180), clock=159, alive={'us': 5, 'them': 5}, p=[
                        dict(id='e1', team='them', at='their D2', age=3000), dict(id='e2', team='them', at='their D2', age=3000),
                        dict(id='e3', team='them', at='their S2', age=12000), dict(id='t1', team='us', at='S1', age=5000)])
                    d = await pg.evaluate(SCENE, game); px = await pg.evaluate(PIXELS)
                    shots[(fid, side)] = (d, info)
                    T = '%s side %s: ' % (fid.upper(), side)
                    if 'layout' not in want: await pg.context.close(); continue
                    f = d['field']; W, L = info['W'], info['L']
                    check(T + 'the field box runs from y 40 to 560 (the full lens height), at the true aspect of the field (%g x %g ft)' % (W, L),
                          abs(f['y0'] - 40) < 0.01 and abs(f['y1'] - 560) < 0.01 and abs((f['x1'] - f['x0']) / (f['y1'] - f['y0']) - W / L) < 0.002 and abs((f['x0'] + f['x1']) / 2 - 300) < 0.01, f)
                    check(T + 'nothing is lit outside the 40 px safe margin', px['margin'] == 0, px)
                    check(T + 'no filled areas: the largest solid block is at most 20 px (dots and your triangle are small)', px['big'] <= 20, px)
                    ws = words(d)
                    check(T + 'every word is at least 20 px (bold: the page has one font, 700)', ws and all(w['size'] >= 20 for w in ws), [(w['t'], w['size']) for w in ws if w['size'] < 20])
                    side_ok = [w['t'] for w in ws if not (w['box'][2] <= f['x0'] - 1 or w['box'][0] >= f['x1'] + 1)]
                    check(T + 'every word is in a strip beside the field, never on it', not side_ok, side_ok)
                    over = [(a['t'], c['t']) for i, a in enumerate(ws) for c in ws[i + 1:] if hit(a['box'], c['box'])]
                    check(T + 'no word sits on another', not over, over)
                    check(T + 'no word says LIVE (the spec: no LIVE label)', not any('LIVE' in w['t'] for w in ws), [w['t'] for w in ws])
                    lc = [w for w in ws if w['role'] == 'count']
                    check(T + 'left strip: the count, us over them (5 / v / 5), green over red', [w['t'] for w in lc] == ['5', 'v', '5'] and all(w['box'][2] <= f['x0'] for w in lc), [w['t'] for w in lc])
                    rs = [w for w in ws if w['role'] in ('time', 'youLabel', 'you', 'heardLabel', 'heard', 'heardAge', 'field')]
                    check(T + 'right strip, top to bottom: clock, YOU and your bunker, HEARD and the last callout and its age, the field name at the bottom',
                          [w['role'] for w in sorted(rs, key=lambda w: w['box'][1])] == ['time', 'youLabel', 'you', 'heardLabel', 'heard', 'heard', 'heardAge', 'field']
                          and text_of(d, 'time') == '2:39' and text_of(d, 'you') == 'DORITO 2' and text_of(d, 'heard') == '2 THEIR DORITO 2' and text_of(d, 'heardAge') == '3s ago'
                          and text_of(d, 'field') == fid.upper() and all(w['box'][0] >= f['x1'] for w in rs), [(w['role'], w['t']) for w in sorted(rs, key=lambda w: w['box'][1])])
                    fifty = words(d, 'fifty')
                    check(T + 'a faint "50" beside the center line, left of the field', len(fifty) == 1 and fifty[0]['box'][2] < f['x0'] and fifty[0]['box'][1] < 300 < fifty[0]['box'][3] + 6, fifty)
                    bk = d['bunkers']
                    check(T + 'every bunker of the field model is drawn, once', len(bk) == len(info['bunkers']) and sorted(x['name'] for x in bk) == sorted(x['name'] for x in info['bunkers']), (len(bk), len(info['bunkers'])))
                    geo = {x['name']: x for x in info['bunkers']}
                    def kind_ok(x):
                        g = geo[x['name']]['geo']; t = geo[x['name']]['type']
                        if t == 'snake': return x['kind'] == 'snake'
                        if g['shape'] == 'tri': return x['kind'] == 'tri'
                        if g['shape'] == 'trap': return x['kind'] == 'trap'
                        if g['shape'] == 'circle': return x['kind'] == 'circle'
                        if g['shape'] == 'round': return x['kind'] == 'round'
                        return x['kind'] in ('rect', 'wall')
                    badk = [x['name'] + ':' + x['kind'] for x in bk if not kind_ok(x)]
                    check(T + 'each bunker at its own shape: snakes are lines, doritos triangles, temples and mayas trapezoids, cans circles, knuckles rounded boxes, the rest boxes', not badk, badk[:6])
                    badlv = [x['name'] for x in bk if x['lv'] != (0 if geo[x['name']]['geo']['ht'] < 4 else 1 if geo[x['name']]['geo']['ht'] < 6 else 2)]
                    check(T + 'taller bunkers are brighter and thicker (three steps: under 4 ft, 4 to 6 ft, 6 ft and up)', not badlv, badlv[:6])
                    tips = [x['name'] for x in bk if x['kind'] in ('tri', 'trap') and not (x['pts'][0][1] < x['pts'][-1][1] - 1)]
                    check(T + 'doritos and trapezoids wide side down (tip up), on both halves', not tips and any(x['kind'] == 'tri' and x['name'].startswith('their ') for x in bk), tips[:6])
                    colors = {}
                    for x in bk:                                     # on the kept field picture (no player, no cone over it), mid-edge
                        if x['kind'] == 'circle': pt = [x['x'] + x['r'], x['y']]
                        else: pt = [(x['pts'][0][0] + x['pts'][1][0]) / 2, (x['pts'][0][1] + x['pts'][1][1]) / 2]
                        colors[x['name']] = await pg.evaluate("(a) => __hud.layerAt(a[0], a[1])", pt)
                    blue = [n for n, c in colors.items() if not (c[2] > c[0] + 40 and c[2] >= c[1] - 10)]
                    check(T + 'every bunker is blue (sampled on its outline, halfway along an edge)', not blue, [(n, colors[n]) for n in blue[:5]])
                    inside = [x['name'] for x in bk if not (x['box'][0] >= f['x0'] - 0.5 and x['box'][2] <= f['x1'] + 0.5 and x['box'][1] >= f['y0'] - 0.5 and x['box'][3] <= f['y1'] + 0.5)]
                    check(T + 'every bunker is inside the field box', not inside, inside[:6])
                    await pg.context.close()

            # ------------------------------------------------------------ mirror: from the other end the map is turned round
            if 'mirror' in want:
                for fid in ('maui', 'sunol'):
                    (dA, info), (dB, _) = shots[(fid, 'A')], shots[(fid, 'B')]
                    A = {x['name']: x for x in dA['bunkers']}; B_ = {x['name']: x for x in dB['bunkers']}
                    solo = {'SC', 'their SC'} if fid == 'sunol' else set()
                    off = [n for n in A if n not in solo and not (n in B_ and abs(A[n]['x'] + B_[n]['x'] - 600) < 0.6 and abs(A[n]['y'] - B_[n]['y']) < 0.6)]
                    check(fid.upper() + ': from the other end every bunker is where the map turned round puts it (left and right swapped, your base still at the bottom)', not off and dB['field']['flip'] and not dA['field']['flip'], off[:6])
                    if solo:
                        sa, sb = A['SC'], B_['SC']
                        check(fid.upper() + ': a bunker with no twin (the snake caps) moves to the other half from the other end, as the real field does', abs(sa['y'] - sb['y']) > 1 or abs(sa['x'] + sb['x'] - 600) > 1, (sa['x'], sa['y'], sb['x'], sb['y']))
                    ea = sorted((round(x['x']), round(x['y'])) for x in dA['dots'] if x['team'] == 'them' and not x['ring'])
                    eb = sorted((round(600 - x['x']), round(x['y'])) for x in dB['dots'] if x['team'] == 'them' and not x['ring'])
                    check(fid.upper() + ': the players turn round with the map', ea == eb, (ea, eb))
                    check(fid.upper() + ': your triangle too', abs(dA['me']['x'] + dB['me']['x'] - 600) < 0.6 and abs(dA['me']['y'] - dB['me']['y']) < 0.6, (dA['me'], dB['me']))

        # ------------------------------------------------------------------ players: dots just behind their bunker, never on anything
        if 'players' in want:
            for fid in ('maui', 'sunol'):
                pg = await live(fid)
                T = fid.upper() + ': '
                info = await pg.evaluate(FIELDINFO); bks = None
                # a crowded game: 5 enemies, 4 teammates, doubles, snakes, the 50
                crowd = dict(me='D2', clock=120, alive={'us': 5, 'them': 5}, p=[
                    dict(id='e1', team='them', at='their D2', age=1000), dict(id='e2', team='them', at='their D2', age=1000),
                    dict(id='e3', team='them', at='their S2', age=5000), dict(id='e4', team='them', at='their S50', age=8000),
                    dict(id='e5', team='them', at='their HOME', age=15000),
                    dict(id='t1', team='us', at='S1', age=1000), dict(id='t2', team='us', at='S1', age=1000), dict(id='t3', team='us', at='HOME', age=2000),
                    dict(id='t4', team='us', at='D1', age=4000)])
                d = await pg.evaluate(SCENE, crowd); bks = {x['name']: x for x in d['bunkers']}; f = d['field']
                dots = [x for x in d['dots'] if not x['ring']]
                on_b = [(x['id'], n) for x in d['dots'] for n, bb in bks.items() if hit([x['x'] - 5, x['y'] - 5, x['x'] + 5, x['y'] + 5], bb['box'])]
                check(T + 'no dot is on a bunker', not on_b, on_b[:6])
                dd = [(a['id'], c['id']) for i, a in enumerate(d['dots']) for c in d['dots'][i + 1:] if math.hypot(a['x'] - c['x'], a['y'] - c['y']) < 11]
                check(T + 'no dot is on another dot', not dd, dd)
                me = d['me']; on_me = [x['id'] for x in d['dots'] if hit([x['x'] - 6, x['y'] - 6, x['x'] + 6, x['y'] + 6], [me['x'] - 7.5, me['y'] - 9, me['x'] + 7.5, me['y'] + 6])]
                check(T + 'no dot is on your triangle', not on_me, on_me)
                out = [x['id'] for x in d['dots'] if not (f['x0'] + 3 <= x['x'] - 5 and x['x'] + 5 <= f['x1'] - 3 and f['y0'] + 3 <= x['y'] - 5 and x['y'] + 5 <= f['y1'] - 3)]
                check(T + 'every dot is inside the field', not out, out)
                beh = []
                for x in dots:
                    bb = bks.get(x['at']);
                    if not bb or bb['kind'] in ('snake', 'wall'): continue
                    if x['team'] == 'them' and not x['y'] < bb['y']: beh.append(x['id'])
                    if x['team'] == 'us' and not x['y'] > bb['y']: beh.append(x['id'])
                check(T + 'an enemy dot sits just behind its bunker from their side (above it), a teammate below it', not beh, beh)
                near_ = [x['id'] for x in dots if x['at'] and math.hypot(x['x'] - bks[x['at']]['x'], x['y'] - bks[x['at']]['y']) > 40]
                check(T + '...and close to it (within 40 px of its middle)', not near_, near_)
                e12 = [x for x in dots if x['id'] in ('e1', 'e2')]
                check(T + 'two at one bunker: side by side, 12 px apart, level', len(e12) == 2 and abs(e12[0]['y'] - e12[1]['y']) < 0.5 and abs(abs(e12[0]['x'] - e12[1]['x']) - 12) < 0.5, [(x['x'], x['y']) for x in e12])
                sn = [x for x in dots if x['id'] in ('t1', 't2')]
                check(T + 'two in a snake: beside the snake, on its sideline side', len(sn) == 2 and all((x['x'] < bks['S1']['x']) == (not f['flip']) for x in sn), [(x['x'], x['y']) for x in sn])
                cols = {}
                for x in dots: cols[x['id']] = await pg.evaluate(RGB, [x['x'], x['y']])
                badc = [i for i, c in cols.items() if (i[0] == 'e' and not (c[0] > 150 and c[1] < 90 and c[2] < 90)) or (i[0] == 't' and not (c[1] > 150 and c[0] < 120 and c[2] < 150))]
                check(T + 'enemy dots are red, teammate dots green (sampled on the lens)', not badc, cols)
                al = {x['id']: x['a'] for x in dots}
                check(T + 'a dot fades by the age of the news, in steps: 1 under 10 s, 0.75 to 20 s, 0.55 to 40 s', al.get('e1') == 1 and al.get('e3') == 1 and al.get('e4') == 1 and al.get('e5') == 0.75, al)
                d2 = await pg.evaluate(SCENE, dict(crowd, p=[dict(id='a', team='them', at='their D2', age=45000), dict(id='b', team='them', at='their D1', age=300000)]))
                a2 = {x['id']: x['a'] for x in d2['dots'] if not x['ring']}
                check(T + '...and stays, at 0.4, until a new callout, an out or a new point (45 s and 5 min old: still there)', a2 == {'a': 0.4, 'b': 0.4}, a2)
                # never more dots and rings than players left
                many = dict(me='D2', clock=100, alive={'us': 3, 'them': 2}, p=[dict(id='e%d' % i, team='them', at=n, age=1000 * i) for i, n in enumerate(['their D1', 'their D2', 'their S1', 'their S2', 'their HOME'])] +
                            [dict(id='t%d' % i, team='us', at=n, age=1000 * i) for i, n in enumerate(['S1', 'D1', 'HOME', 'SC' if fid == 'maui' else 'KNUCKLE 1'])])
                d3 = await pg.evaluate(SCENE, many)
                nE = len([x for x in d3['dots'] if x['team'] == 'them']); nU = len([x for x in d3['dots'] if x['team'] == 'us'])
                newest = sorted([x['id'] for x in d3['dots'] if x['team'] == 'them' and not x['ring']])
                check(T + 'never more dots and rings than players left (2 of theirs, 2 of ours besides you): the newest news wins', nE == 2 and nU == 2 and newest == ['e0', 'e1'], (nE, nU, newest))
                # an out: a grey X for 10 s, then gone; not counted as a player left
                d4 = await pg.evaluate(SCENE, dict(me='D2', clock=100, alive={'us': 5, 'them': 4}, p=[dict(id='x1', team='them', at='their D2', out=True, age=3000)]))
                xs = [x for x in d4['dots'] if x['out']]
                c4 = await pg.evaluate(RGB, [xs[0]['x'], xs[0]['y']]) if xs else None
                d5 = await pg.evaluate(SCENE, dict(me='D2', clock=100, alive={'us': 5, 'them': 4}, p=[dict(id='x1', team='them', at='their D2', out=True, age=11000)]))
                check(T + 'an out: a quiet grey-blue X (the colour of quiet words, #8FB7C2) behind the bunker for 10 s, then gone',
                      len(xs) == 1 and c4 and all(abs(c4[k] - (143, 183, 194)[k]) < 30 for k in range(3)) and not [x for x in d5['dots'] if x['out']], (xs, c4))
                # rings: players nobody has called, on the usual breakout bunkers
                d6 = await pg.evaluate(SCENE, dict(me='BASE', clock=180, alive={'us': 5, 'them': 5}, p=[]))
                rt = sorted(x['at'] for x in d6['dots'] if x['ring'] and x['team'] == 'them'); ru = sorted(x['at'] for x in d6['dots'] if x['ring'] and x['team'] == 'us')
                bo = BREAKOUT[fid]
                check(T + 'point start, nobody called: a faint ring on each usual breakout bunker, 5 red on theirs and 4 green on ours (you are the fifth)',
                      rt == sorted('their ' + n for n in bo) and ru == sorted(bo[:4]) and all(x['a'] == 0.45 for x in d6['dots']), (rt, ru))
                ringpx = await pg.evaluate(RGB, [d6['dots'][0]['x'] + 6, d6['dots'][0]['y']])
                check(T + 'a ring is an outline, not a dot (its middle is dark)', sum(await pg.evaluate(RGB, [d6['dots'][0]['x'], d6['dots'][0]['y']])) < 60 and sum(ringpx) > 60, ringpx)
                d7 = await pg.evaluate(SCENE, dict(me='BASE', clock=170, alive={'us': 5, 'them': 5}, p=[dict(id='e1', team='them', at='their ' + bo[0], age=500), dict(id='e2', team='them', at='their D3', age=500)]))
                r7 = [x['at'] for x in d7['dots'] if x['ring'] and x['team'] == 'them']; s7 = [x['at'] for x in d7['dots'] if not x['ring'] and x['team'] == 'them']
                check(T + 'a callout takes a ring\'s place: called at a breakout bunker, the ring there goes; called elsewhere, one ring fewer', ('their ' + bo[0]) not in r7 and len(r7) == 3 and len(s7) == 2, (r7, s7))
                rings = lambda d: len([x for x in d['dots'] if x['ring']])
                d8 = await pg.evaluate(SCENE, dict(me='D2', clock=155, alive={'us': 5, 'them': 5}, p=[dict(id='e1', team='them', at='their D3', age=500)]))
                d9 = await pg.evaluate(SCENE, dict(me='D2', clock=None, alive={'us': 5, 'them': 5}, p=[dict(id='e1', team='them', at='their D3', age=25000), dict(id='e2', team='them', at='their D1', age=500)]))
                d10 = await pg.evaluate(SCENE, dict(me='D2', clock=None, alive={'us': 5, 'them': 5}, p=[dict(id='e1', team='them', at='their D3', age=5000)]))
                mid = await pg.evaluate("() => { const b = FIELD.BUNKERS.filter(q => q.side === 'mid' && q.type === 'snake')[0], o = FIELD.BUNKERS.filter(q => q.side === 'mid' && q.type !== 'snake').sort((a, c) => Math.abs(a.geo.x - b.geo.x) - Math.abs(c.geo.x - b.geo.x))[0]; return [b.name, o.name, o.geo.x, o.geo.y]; }")
                d11 = await pg.evaluate(SCENE, dict(me='D2', clock=150, p=[dict(id='m1', team='them', xy=[mid[2], mid[3] - 3], spot='their ' + mid[0], age=500)]))
                m11 = [x['at'] for x in d11['dots'] if not x['ring']]
                check(T + 'a player called at "their %s" (the one bunker on the 50, named from their side) is drawn at %s, by its name, even nearer to %s' % (mid[0], mid[0], mid[1]), m11 == [mid[0]], (m11, mid))
                check(T + 'rings only at the start of a point: gone 25 s into the point clock; with no clock, gone 20 s after the point\'s first callout, there before',
                      rings(d8) == 0 and rings(d9) == 0 and rings(d10) > 0, (rings(d8), rings(d9), rings(d10)))
                await pg.context.close()

        # ------------------------------------------------------------------ you: the green triangle, never in the open field
        if 'you' in want:
            for fid in ('maui', 'sunol'):
                pg = await live(fid)
                T = fid.upper() + ': '
                d = await pg.evaluate(SCENE, dict(me='BASE', clock=180, p=[])); bk = {x['name']: x for x in d['bunkers']}; me = d['me']
                tri = [me['x'] - 7.5, me['y'] - 9, me['x'] + 7.5, me['y'] + 6]
                onb = [n for n, x in bk.items() if hit(tri, x['box'])]
                check(T + 'a point starts with you at base: the triangle by your base marker, on no bunker, YOU says BASE', me['base'] and me['y'] > 520 and not onb and text_of(d, 'you') == 'BASE', (me, onb))
                for spot in ('D2', 'S1', 'HOME', 'CENTER', 'their D1'):
                    d = await pg.evaluate(SCENE, dict(me=spot, clock=150, p=[])); me = d['me']; x = {q['name']: q for q in d['bunkers']}[spot]
                    tri = [me['x'] - 7.5, me['y'] - 9, me['x'] + 7.5, me['y'] + 6]
                    onb = [q['name'] for q in d['bunkers'] if hit(tri, q['box'])]
                    want_you = {'D2': 'DORITO 2', 'S1': 'SNAKE 1', 'HOME': 'HOME', 'CENTER': 'CENTER', 'their D1': 'THEIR DORITO 1'}[spot]
                    check(T + 'you at %s: the triangle just behind it (below it or level beside it, within 40 px: the center of Sunol is crowded), on no bunker; YOU says %s' % (spot, want_you),
                          me['at'] == spot and not onb and me['y'] > x['y'] - 2 and math.hypot(me['x'] - x['x'], me['y'] - x['y']) < 40 and text_of(d, 'you') == want_you, (me, onb, text_of(d, 'you')))
                info = await pg.evaluate(FIELDINFO)
                d2 = await pg.evaluate("() => { const s = FIELD.SPOTS.filter(q => q.name === 'D2')[0]; return [s.x, s.y]; }")
                d = await pg.evaluate(SCENE, dict(meXY=[d2[0] + 3, d2[1] - 2], clock=150, p=[]))
                check(T + 'a position near a bunker (no name) snaps to that bunker', d['me']['at'] == 'D2', d['me'])
                far = await pg.evaluate("""() => { let best = null, bd = 0;
                  for (let x = -FIELD.WIDTH / 2 + 2; x <= FIELD.WIDTH / 2 - 2; x += 1) for (let y = -FIELD.LENGTH / 2 + 8; y <= FIELD.LENGTH / 2 - 8; y += 1) {
                    let m = 1e9; for (const b of FIELD.BUNKERS) m = Math.min(m, Math.hypot(b.geo.x - x, b.geo.y - y)); if (m > bd) { bd = m; best = [x, y]; } }
                  return [best, bd]; }""")
                if far[1] > 20.5:
                    d = await pg.evaluate(SCENE, dict(meXY=far[0], clock=150, p=[]))
                    check(T + 'a position in the open, over 20 ft from every bunker (%.0f ft at %s): never drawn there, you are shown at your base' % (far[1], far[0]), d['me']['base'] and text_of(d, 'you') == 'BASE', d['me'])
                d = await pg.evaluate(SCENE, dict(meXY=[info['W'] / 2 - 2, 2], clock=150, p=[]))
                check(T + 'a position by the sideline near the 50: shown behind the nearest bunker (within 20 ft), never in the open', not d['me']['base'] and d['me']['at'] in bk, d['me'])
                d = await pg.evaluate(SCENE, dict(me='D2', clock=150, heading=0, p=[dict(team='them', at='their D2', age=500)]))
                check(T + 'with the compass reading: your sight cone, from your triangle', d['cone'] is not None and abs(d['cone']['x'] - d['me']['x']) < 0.1, d['cone'])
                d30 = await pg.evaluate(SCENE, dict(me='D2', clock=150, heading=30, p=[dict(team='them', at='their D2', age=500)]))
                same_rest = [x['x'] for x in d['dots']] == [x['x'] for x in d30['dots']] and [x['x'] for x in d['bunkers']] == [x['x'] for x in d30['bunkers']] and d['me'] == d30['me']
                check(T + 'turning your head turns only your sight cone (30 degrees right: +30); the field, the dots and your triangle stay put', d30['cone'] and d30['cone']['deg'] - d['cone']['deg'] == 30 and same_rest, (d['cone'], d30['cone']))
                await pg.context.close()
                pg = await live(fid, compass=False)
                d = await pg.evaluate(SCENE, dict(me='D2', clock=150, p=[]))
                check(T + 'without a compass reading: no cone (the triangle claims no direction)', d['cone'] is None and d['me'] is not None, d['cone'])
                await pg.context.close()

        # ------------------------------------------------------------------ heard: the last callout, its side, its age
        if 'heard' in want:
            pg = await live('sunol')
            for p_, want_t, want_team, age_t in [
                    ([dict(team='them', at='their KNUCKLE 2', age=2000)], 'THEIR KNUCKLE 2', 'them', '2s ago'),
                    ([dict(team='them', at='their D2', age=3000), dict(team='them', at='their D2', age=3000)], '2 THEIR DORITO 2', 'them', '3s ago'),
                    ([dict(team='us', at='S1', age=4000)], 'SNAKE 1', 'us', '4s ago'),
                    ([dict(team='them', at='D2', age=65000)], 'DORITO 2', 'them', '1m ago'),
                    ([dict(team='them', at='their S2', age=9000), dict(team='them', at='their D1', age=1000)], 'THEIR DORITO 1', 'them', '1s ago')]:
                d = await pg.evaluate(SCENE, dict(me='D2', clock=120, p=p_))
                h = d['heard'] or {}
                lines = words(d, 'heard')
                col = await pg.evaluate(INK, lines[0]['box']) if lines else None
                check('HEARD "%s" (%s), %s: the newest callout, with how many and whose side, its age, red for theirs and green for ours; it fits the strip' % (want_t, want_team, age_t),
                      h.get('text') == want_t and h.get('age') == age_t and h.get('team') == want_team and all(w['box'][2] <= 560 and w['box'][0] >= d['field']['x1'] for w in lines) and col and
                      ((col[0] > 150 and col[1] < 110) if want_team == 'them' else (col[1] > 150 and col[0] < 140)), (h, [w['t'] for w in lines], col))
            d = await pg.evaluate(SCENE, dict(me='D2', clock=120, p=[dict(team='them', at='their D2', age=130000)]))
            check('HEARD stays off once the newest callout is over 2 minutes old', d['heard'] is None, d['heard'])
            d = await pg.evaluate(SCENE, dict(me='D2', clock=120, p=[dict(team='them', at='their D2', age=3000, src='spot')]))
            check('a spotter\'s mark is not something heard', d['heard'] is None, d['heard'])
            await pg.context.close()

        # ------------------------------------------------------------------ callouts, spoken: through the real parser into the lens
        if 'callouts' in want:
            for fid in ('maui', 'sunol'):
                pg = await live(fid)
                T = fid.upper() + ': '
                await pg.evaluate(SCENE, dict(me='D2', clock=150, p=[]))
                await pg.wait_for_function("__hud.quiet()", timeout=20000); r = await pg.evaluate("__hud.hear('theirs snake two')"); await pg.wait_for_timeout(250); d = await pg.evaluate(RECORD)
                e = [x for x in d['dots'] if x['team'] == 'them' and not x['ring']]
                bk = {x['name']: x for x in d['bunkers']}
                check(T + '"theirs snake two": one red dot behind their snake 2; HEARD says THEIR SNAKE 2', len(e) == 1 and e[0]['at'] == 'their S2' and (d['heard'] or {}).get('text') == 'THEIR SNAKE 2', (r.get('said'), e, d['heard']))
                await pg.wait_for_function("__hud.quiet()", timeout=20000); r = await pg.evaluate("__hud.hear('ours snake one')"); await pg.wait_for_timeout(250); d = await pg.evaluate(RECORD)
                m = [x for x in d['dots'] if x['team'] == 'us' and not x['ring'] and x['at'] == 'S1']
                check(T + '"ours snake one": a green dot at your snake 1; HEARD says SNAKE 1 in green', len(m) == 1 and (d['heard'] or {}).get('team') == 'us' and (d['heard'] or {}).get('text') == 'SNAKE 1', (m, d['heard']))
                await pg.wait_for_function("__hud.quiet()", timeout=20000); r = await pg.evaluate("__hud.hear('two theirs dorito two')"); await pg.wait_for_timeout(250); d = await pg.evaluate(RECORD)
                e2 = [x for x in d['dots'] if x['team'] == 'them' and not x['ring'] and x['at'] == 'their D2']
                check(T + '"two theirs dorito two": two red dots side by side behind their dorito 2; HEARD 2 THEIR DORITO 2', len(e2) == 2 and abs(e2[0]['y'] - e2[1]['y']) < 0.5 and (d['heard'] or {}).get('text') == '2 THEIR DORITO 2', (e2, d['heard']))
                await pg.wait_for_function("__hud.quiet()", timeout=20000); r = await pg.evaluate("__hud.hear('their snake two is out')"); await pg.wait_for_timeout(250); d = await pg.evaluate(RECORD)
                xs = [x for x in d['dots'] if x['out'] and x['at'] == 'their S2']
                check(T + '"their snake two is out": that dot becomes a grey X', len(xs) == 1 and not [x for x in d['dots'] if not x['out'] and not x['ring'] and x['at'] == 'their S2'], d['dots'])
                await pg.wait_for_function("__hud.quiet()", timeout=20000); r = await pg.evaluate("__hud.hear(\"I'm in snake one\")"); await pg.wait_for_timeout(250); d = await pg.evaluate(RECORD)
                check(T + '"I\'m in snake one": your triangle moves behind your snake 1; YOU says SNAKE 1', d['me'] and d['me']['at'] == 'S1' and text_of(d, 'you') == 'SNAKE 1', (d['me'], text_of(d, 'you')))
                await pg.context.close()
            # between points: "Jarvis, switch sides" turns the map round
            pg = await live('maui')
            d0 = await pg.evaluate(SCENE, dict(me='BASE', clock=None, p=[]))
            await pg.wait_for_function("__hud.quiet()", timeout=20000); r = await pg.evaluate("__hud.hear('Jarvis, switch sides')"); await pg.wait_for_timeout(300); d1 = await pg.evaluate(RECORD)
            check('between points, "Jarvis, switch sides": the map turns round (SNAKE LEFT becomes SNAKE RIGHT)', not d0['field']['flip'] and d1['field']['flip'] and d0['status'] == 'SNAKE LEFT' and d1['status'] == 'SNAKE RIGHT', (d0['status'], d1['status']))
            await pg.context.close()

        # ------------------------------------------------------------------ bar: the phone's controls drive the same lens
        if 'bar' in want:
            ctx = await lens_context(b, width=390, height=844, modules='repo'); pg = await ctx.new_page(); watch(pg, errors, 'bar')
            rooms[0] += 1
            await pg.goto(BASE + '/hud.html?room=t6-bar-%d' % rooms[0]); await pg.wait_for_selector('#goDemo'); await pg.click('#go-maui'); await pg.wait_for_timeout(4600)
            dot_at = lambda d, n: [x for x in d['dots'] if not x['ring'] and not x['out'] and x['at'] in (n, n.replace('their ', '')) and x['called']]   # a bunker on the 50 has one name
            tb = await pg.evaluate("(() => { const r = document.getElementById('talk').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
            await pg.wait_for_function("__hud.quiet()", timeout=20000)
            await pg.mouse.move(tb[0], tb[1]); await pg.mouse.down(); await pg.wait_for_timeout(200)
            held = await pg.evaluate("[__sr.live !== null, __hud().mic.state, __hud().ptt.held, document.getElementById('talkT').textContent]")
            said = await pg.evaluate("__sr.say('theirs dorito two')"); await pg.wait_for_timeout(300); d = await pg.evaluate(RECORD)
            await pg.mouse.up(); await pg.wait_for_timeout(250)
            let_go = await pg.evaluate("[__sr.live === null, __hud().mic.state, __hud().ptt.held, document.getElementById('talkT').textContent]")
            check('phone, hold to talk: held, it listens (LISTENING); "theirs dorito two" puts a red dot behind their dorito 2 and HEARD says so; let go, it stops (HOLD TO TALK)',
                  held == [True, 'on', True, 'LISTENING'] and said is True and len(dot_at(d, 'their D2')) == 1 and (d['heard'] or {}).get('text') == 'THEIR DORITO 2' and let_go == [True, 'off', False, 'HOLD TO TALK'], (held, said, d['heard'], let_go))
            await pg.wait_for_function("__hud.quiet()", timeout=20000)
            await pg.click('#say'); await pg.keyboard.type('snake fifty'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); d = await pg.evaluate(RECORD)
            bar = await pg.evaluate("[document.getElementById('heard').textContent, document.getElementById('say').value]")
            check('phone, typing a callout and Enter: the same as saying it (a dot behind their snake 50, HEARD THEIR S50: the long words do not fit the strip in two lines)', len(dot_at(d, 'their S50')) == 1 and (d['heard'] or {}).get('text') in ('THEIR SNAKE 50', 'THEIR S50') and bar == ['snake fifty', ''], (d['heard'], bar))
            await pg.wait_for_function("document.getElementById('said').textContent.includes('snake fifty')", timeout=8000)
            n0 = len([x for x in d['dots'] if not x['ring']])
            await pg.fill('#say', 'jarvis count'); await pg.click('#send'); await pg.wait_for_timeout(300); d2 = await pg.evaluate(RECORD)
            bar2 = await pg.evaluate("[document.getElementById('heard').textContent, document.getElementById('say').value]")
            check('phone, Send: a question ("jarvis count") is asked, nothing is marked', bar2 == ['jarvis count', ''] and len([x for x in d2['dots'] if not x['ring']]) == n0, (bar2, n0))
            await pg.wait_for_function("__tts.busy === true", timeout=8000)
            await pg.fill('#say', 'dorito three'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); d3 = await pg.evaluate(RECORD)
            check('phone, typing while Jarvis speaks works (only the microphone waits for him): a dot behind their dorito 3', len(dot_at(d3, 'their D3')) == 1, d3['heard'])
            await pg.wait_for_function("__hud.quiet()", timeout=20000)
            n1 = len([x for x in d3['dots'] if not x['ring']])
            await pg.fill('#say', 'what a lovely day'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); d4 = await pg.evaluate(RECORD)
            bar3 = await pg.evaluate("document.getElementById('heard').textContent")
            check('phone, junk typed in changes nothing on the lens, and the phone says it was not acted on', len([x for x in d4['dots'] if not x['ring']]) == n1 and 'no action' in bar3, (n1, bar3))
            pb = await pg.evaluate("[document.getElementById('sideBtn').disabled, document.getElementById('pointBtn').disabled]")
            await pg.wait_for_function("__hud.quiet()", timeout=20000); await pg.click('#pointBtn'); await pg.wait_for_timeout(400); d5 = await pg.evaluate(RECORD)
            check('phone, during a point SWITCH SIDES is off; NEW POINT works: the dots are cleared and you are back on your base', pb == [True, False] and d5['me']['base'] and not [x for x in d5['dots'] if not x['ring'] and not x['out']], (pb, d5['me'], len(d5['dots'])))
            await pg.wait_for_timeout(300); await pg.evaluate(SCENE, dict(me='BASE', clock=None, p=[])); await pg.wait_for_timeout(300)
            lv = await pg.evaluate("[document.getElementById('sideBtn').disabled, __hud().between]")
            await pg.wait_for_function("__hud.quiet()", timeout=20000); await pg.click('#sideBtn'); await pg.wait_for_timeout(300); d6 = await pg.evaluate(RECORD)
            kept = await pg.evaluate("localStorage.getItem('shud.side.maui')")
            check('phone, between points: SWITCH SIDES turns the map like a swipe (SNAKE RIGHT, kept for the field)', lv == [False, True] and d6['field']['flip'] and d6['status'] == 'SNAKE RIGHT' and kept == 'R', (lv, d6['status'], kept))
            await ctx.close()

        # ------------------------------------------------------------------ link: never a stale picture
        if 'link' in want:
            pg = await live('maui', quiet=('ERR_CONNECTION_REFUSED', 'ERR_INCOMPLETE_CHUNKED_ENCODING', 'ERR_EMPTY_RESPONSE', 'Failed to fetch'))
            room = await pg.evaluate("new URLSearchParams(location.search).get('room')")
            body = {'alive': {'us': 5, 'them': 4}, 'me': {'x': 0, 'y': 0, 'spot': 'CENTER'}, 'players': [{'id': 'e1', 'team': 'them', 'x': 20, 'y': -40, 'spot': 'their D2', 'seenAt': 0}],
                    'point': {'startedAt': 0, 'lengthSec': 180}}
            await pg.evaluate("""(b) => { const t = __hud.now(); b.players[0].seenAt = t; b.point.startedAt = t - 10000;
                return fetch('state?room=' + new URLSearchParams(location.search).get('room'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: b }) }).then(r => r.status); }""", body)
            await pg.wait_for_timeout(800); d = await pg.evaluate(RECORD)
            check('link up: the game on the lens (one enemy, you, the count, the clock)', not d['noSignal'] and len([x for x in d['dots'] if not x['ring']]) == 1 and d['me'] and words(d, 'count') and words(d, 'time'), (d['dots'], d['me']))
            srv.stop(); await pg.wait_for_timeout(2000); d2 = await pg.evaluate(RECORD); await pg.wait_for_timeout(2600); d3 = await pg.evaluate(RECORD)
            px = await pg.evaluate(PIXELS)
            bunker_px = await pg.evaluate(LITIN, [d3['field']['x0'], d3['field']['y0'], d3['field']['x1'], d3['field']['y1']])
            red = words(d3, 'status')
            rc = await pg.evaluate(INK, red[0]['box']) if red else None
            check('link cut: still the game at 2 s, NO LINK by 4.6 s', not d2['noSignal'] and d3['noSignal'], (d2['noSignal'], d3['noSignal']))
            check('NO LINK: in red, and nothing that could be out of date: no dot, no triangle, no count, no clock, no YOU, no HEARD',
                  d3['status'] == 'NO LINK' and rc and rc[0] > 150 and rc[1] < 100 and not d3['dots'] and d3['me'] is None and not words(d3, 'count') and not words(d3, 'time') and not words(d3, 'you') and not words(d3, 'heard'),
                  (d3['status'], rc, [w['t'] for w in words(d3)]))
            check('NO LINK: the field itself stays (it is not live news), inside the margin', bunker_px > 2000 and px['margin'] == 0, (bunker_px, px))
            srv.start(); await pg.wait_for_timeout(5000); d4 = await pg.evaluate(RECORD)
            check('link back: the lens comes back by itself', not d4['noSignal'] and d4['me'] is not None, (d4['noSignal'], d4['status']))
            await pg.context.close()

        # ------------------------------------------------------------------ status: one line at most, the worst first
        if 'status' in want:
            pg = await live('sunol', wait=0)
            d = await pg.evaluate(SCENE, dict(me='BASE', clock=180, p=[]))
            col = await pg.evaluate(INK, words(d, 'status')[0]['box']) if words(d, 'status') else None
            check('a point starts: MAP NOT CHECKED in amber (the map is from photo models)', d['status'] == 'MAP NOT CHECKED' and col and col[0] > 150 and col[1] > 100 and col[2] < 80, (d['status'], col))
            await pg.wait_for_timeout(4600); d = await pg.evaluate(SCENE, dict(me='BASE', clock=170, p=[]))
            check('...gone after 4 s', d['status'] is None, d['status'])
            d = await pg.evaluate(SCENE, dict(me='BASE', clock=None, p=[]))
            check('between points: SNAKE LEFT, in green', d['status'] == 'SNAKE LEFT', d['status'])
            await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(300); d = await pg.evaluate(RECORD)
            check('a swipe right between points: SNAKE RIGHT, and the map turns round', d['status'] == 'SNAKE RIGHT' and d['field']['flip'], (d['status'], d['field']))
            await pg.evaluate(ORI); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200); da = await pg.evaluate(RECORD)
            await pg.wait_for_timeout(1800); db = await pg.evaluate(RECORD)
            check('a tap between points, with the compass reading: "their base is up now", and the lens says ALIGNED for a moment', da['status'] == 'ALIGNED' and db['status'] == 'SNAKE RIGHT', (da['status'], db['status']))
            d = await pg.evaluate(SCENE, dict(me='D2', clock=120, p=[dict(team='them', at='their D2', age=1000)]))
            await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(300); d2 = await pg.evaluate(RECORD)
            check('during a point a swipe does nothing (hands-free: nothing on the band changes the map mid-point)', d2['field']['flip'] and d['status'] is None, (d2['field'], d['status']))
            await pg.context.close()
            pg = await live('maui', mic='denied', wait=4600)
            d = await pg.evaluate(SCENE, dict(me='D2', clock=120, p=[]))
            check('no microphone: NO MIC (callouts cannot work), and the map still does', d['status'] == 'NO MIC' and d['me'] is not None, d['status'])
            await pg.context.close()

        # ------------------------------------------------------------------ autoflip: the compass finds the other end, at base, between points
        if 'autoflip' in want:
            pg = await live('maui')
            d = await pg.evaluate(SCENE, dict(me='BASE', clock=None, p=[]))
            await pg.evaluate("window.__alpha = 180"); await pg.wait_for_timeout(1800); d1 = await pg.evaluate(RECORD)
            await pg.wait_for_timeout(2200); d2 = await pg.evaluate(RECORD)
            check('at base between points, facing your own base: nothing for the first 1.8 s, then (3 s) the map turns round: SNAKE RIGHT', not d['field']['flip'] and not d1['field']['flip'] and d2['field']['flip'] and d2['status'] == 'SNAKE RIGHT', (d1['field']['flip'], d2['field']['flip'], d2['status']))
            await pg.wait_for_timeout(4000); d3 = await pg.evaluate(RECORD)
            check('...and facing the field from there (the same way, now "up") it stays turned round', d3['field']['flip'], d3['field'])
            await pg.evaluate(SCENE, dict(me='D2', clock=150, p=[dict(team='them', at='their D2', age=500)]))
            await pg.evaluate("window.__alpha = 0"); await pg.wait_for_timeout(4500); d4 = await pg.evaluate(RECORD)
            check('during a point, turned round for 4.5 s: the map never turns', d4['field']['flip'], d4['field'])
            await pg.evaluate(SCENE, dict(me='BASE', clock=None, p=[])); await pg.evaluate("window.__alpha = 90"); await pg.wait_for_timeout(4500); d5 = await pg.evaluate(RECORD)
            check('between points, facing the side (90 degrees): no turn', d5['field']['flip'], d5['field'])
            await pg.wait_for_function("__hud.quiet()", timeout=20000); await pg.evaluate("__hud.hear('Jarvis, switch sides')"); await pg.wait_for_timeout(400); d7 = await pg.evaluate(RECORD)
            await pg.evaluate("window.__alpha = 180"); await pg.wait_for_timeout(4500); d8 = await pg.evaluate(RECORD)
            check('once he sets the side himself ("Jarvis, switch sides"), the compass never turns the map again (it must never fight him)', not d7['field']['flip'] and not d8['field']['flip'], (d7['field']['flip'], d8['field']['flip']))
            await pg.context.close()
            pg = await live('maui', compass=False)
            await pg.evaluate(SCENE, dict(me='BASE', clock=None, p=[])); await pg.wait_for_timeout(4000); d6 = await pg.evaluate(RECORD)
            check('no compass: the map never turns by itself', not d6['field']['flip'], d6['field'])
            await pg.context.close()

        # ------------------------------------------------------------------ fuzz: odd and broken game states never break the lens
        if 'fuzz' in want:
            for fid in ('maui', 'sunol'):
                pg = await live(fid, side=('A' if fid == 'maui' else 'B'))
                r = await pg.evaluate("""() => { const t = __hud.now(), S = FIELD.SPOTS, out = []; let seed = 7;
                  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, pick = (a) => a[Math.floor(rnd() * a.length)];
                  const odd = [null, '', [], {}, true, NaN, Infinity, -1e308, 1e308, 'D2', -0, 0, 999, -999, 1001];
                  const names = S.map(s => s.name).concat(['', 'their ', 'gjpqy@{}', 'W'.repeat(300), 'their their D2', null, 5]);
                  const C = document.getElementById('hud').getContext('2d');
                  for (let k = 0; k < 300; k++) {
                    const n = Math.floor(rnd() * 14), P = [];
                    for (let i = 0; i < n; i++) { const s = pick(S), weird = rnd() < 0.25;
                      P.push(rnd() < 0.05 ? pick([null, 7, 'x', []]) : { id: rnd() < 0.1 ? pick([null, 3, '']) : 'f' + i, team: rnd() < 0.1 ? pick(['', 'them ', 'US', null]) : pick(['us', 'them']),
                        x: weird ? pick(odd) : s.x + (rnd() - 0.5) * 30, y: weird ? pick(odd) : s.y + (rnd() - 0.5) * 30, spot: rnd() < 0.5 ? pick(names) : '',
                        seenAt: rnd() < 0.1 ? pick(odd) : t - rnd() * 200000, src: pick(['call', 'spot', 'cam', undefined]), out: rnd() < 0.15, outAt: t - rnd() * 15000 }); }
                    const me = rnd() < 0.2 ? pick([null, 3, {}, { x: NaN, y: 1 }, { x: 1e308, y: 0, spot: 'W'.repeat(400) }]) : { x: pick(S).x, y: pick(S).y, spot: rnd() < 0.5 ? pick(names) : undefined };
                    const alive = rnd() < 0.2 ? pick([null, 'x', { us: -3, them: 99 }, { us: 'a', them: null }, { us: 1e9, them: NaN }]) : { us: Math.floor(rnd() * 6), them: Math.floor(rnd() * 6) };
                    const point = rnd() < 0.5 ? { startedAt: t - rnd() * 400000, lengthSec: pick([180, 0, -5, NaN, 1e9]) } : pick([null, undefined, 'x']);
                    const d = __hud.paintAt({ heading: rnd() * 720 - 360, state: { players: P, me: me, alive: alive, point: point } });
                    const img = C.getImageData(0, 0, 600, 600).data; let margin = 0;
                    for (let y = 0; y < 600; y += 2) for (let x = 0; x < 600; x += (y < 40 || y >= 560) ? 2 : 559) { const i = (y * 600 + x) * 4; if (img[i] + img[i + 1] + img[i + 2] > 60) margin++; }
                    const small = (d.words || []).filter(w => w.size < 20).length, far = (d.words || []).filter(w => w.box[0] < 40 || w.box[2] > 560 || w.box[1] < 40 || w.box[3] > 560).length;
                    const nE = (d.dots || []).filter(q => q.team === 'them' && !q.out).length, nU = (d.dots || []).filter(q => q.team === 'us' && !q.out).length;
                    if (d.error || margin || small || far || nE > 5 || nU > 4) out.push([k, d.error || null, margin, small, far, nE, nU]);
                  }
                  return out; }""")
                check(fid.upper() + ': 300 odd and broken game states (no position, NaN, 1e308, strange names, 14 players, odd counts and clocks): each one paints, nothing in the margin, no word under 20 px or out of bounds, never over 5 and 4 dots', not r, r[:4])
                await pg.context.close()

        # ------------------------------------------------------------------ modules: the lens without a module still draws the field
        if 'modules' in want:
            for gone in (('fields',), ('callouts',), ('voice',), ('fields', 'callouts', 'voice')):
                ctx = await lens_context(b, modules='repo', missing=gone); pg = await ctx.new_page(); errs = []
                watch(pg, errs, 'missing ' + '+'.join(gone), quiet=('status of 404',))
                rooms[0] += 1
                await pg.goto(BASE + '/hud.html?room=t6-mod-%d' % rooms[0]); await pg.wait_for_selector('#goDemo'); await pg.evaluate(ORI)
                btn = '#go-maui' if 'fields' not in gone else '#goDemo'
                await start(pg, btn); await pg.wait_for_timeout(1500)
                d = await pg.evaluate(RECORD); px = await pg.evaluate(PIXELS)
                check('without %s.js: the lens still draws a field (the practice field if there are no maps), no HUD ERROR, nothing in the margin' % '.js, '.join(gone),
                      not d.get('error') and d.get('bunkers') and px['margin'] == 0 and not [e for e in errs if 'PAGEERROR' in e], (d.get('error'), len(d.get('bunkers') or []), errs[:2]))
                await ctx.close()

        # ------------------------------------------------------------------ repaint: drawn only when what it shows changes, and then exactly
        if 'repaint' in want:
            pg = await live('maui')
            n = []
            for k, g in enumerate([dict(me='D2', clock=150, p=[dict(team='them', at='their D2', age=500)]), dict(me='S1', clock=140, p=[dict(team='them', at='their D2', age=12000), dict(team='us', at='HOME', age=100)]),
                                   dict(me='BASE', clock=None, p=[])]):
                await pg.evaluate(SCENE, g)
                await pg.evaluate("""(k) => { const t = __hud.now(), s = FIELD.SPOTS[(k * 11) % FIELD.SPOTS.length];        // the next picture from the team server
                  return fetch('state?room=' + new URLSearchParams(location.search).get('room'), { method: 'POST', headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ state: { alive: { us: 5, them: 4 - k }, me: { x: s.x, y: s.y, spot: s.name }, players: [{ id: 'r' + k, team: 'them', x: s.x, y: -s.y, spot: '', seenAt: t - 500 }] } }) }); }""", k)
                await pg.wait_for_timeout(600)
                n.append(await pg.evaluate("__hud.matches()"))
            check('what is on the lens is always exactly what a full paint would draw (repaint-on-change misses nothing)', all(x == 0 for x in n), n)
            await pg.context.close()
            # the demo, sampled every 150 ms for 8 s (a scripted point: callouts, moves, outs): never a stale picture
            ctx = await lens_context(b, modules='repo'); pg = await ctx.new_page(); watch(pg, errors, 'demo-repaint')
            await pg.goto(BASE + '/hud.html'); await pg.wait_for_selector('#goDemo'); await pg.evaluate(ORI); await start(pg, '#goDemo'); await pg.wait_for_timeout(800)
            bad = []
            for k in range(54):
                m = await pg.evaluate("__hud.matches()")
                if m: bad.append((k, m))
                await pg.wait_for_timeout(150)
            check('the demo, sampled every 150 ms for 8 s: the lens always shows exactly what a full paint draws', not bad, bad[:5])
            cnt = await pg.evaluate("""() => { const P = CanvasRenderingContext2D.prototype, n = { stroke: 0, fill: 0, text: 0, image: 0 }, keep = {};
              [['stroke', 'stroke'], ['fill', 'fill'], ['fillText', 'text'], ['drawImage', 'image']].forEach(([f, k]) => { keep[f] = P[f]; P[f] = function () { n[k]++; return keep[f].apply(this, arguments); }; });
              try { __hud.paintAt({}); } finally { Object.keys(keep).forEach(f => { P[f] = keep[f]; }); }
              return n; }""")
            check('a paint draws the kept field picture in one go (one image), then only the players, the cone and the words (under 40 strokes and fills, under 20 words)',
                  cnt['image'] == 1 and cnt['stroke'] + cnt['fill'] < 40 and cnt['text'] < 20, cnt)
            await ctx.close()

        # ------------------------------------------------------------------ speed: a full paint is cheap
        if 'speed' in want:
            pg = await live('sunol')
            ms = await pg.evaluate("""() => { const t0 = performance.now(), S = FIELD.SPOTS, t = __hud.now(); let n = 0;
              for (let i = 0; i < 40; i++) { const P = [0, 1, 2, 3, 4].map(k => { const s = S[(i * 7 + k * 5) % S.length]; return { id: 'e' + k, team: k < 3 ? 'them' : 'us', x: s.x, y: s.y, spot: s.name, seenAt: t - k * 4000, src: 'call' }; });
                __hud.paintAt({ state: { players: P, me: { x: S[i % S.length].x, y: S[i % S.length].y, spot: S[i % S.length].name }, alive: { us: 5, them: 5 }, point: { startedAt: t - 9000, lengthSec: 180 } } }); n++; }
              return (performance.now() - t0) / n; }""")
            check('a full paint of a busy game (5 players, a new spot each time) takes under 12 ms on this machine (%.1f ms)' % ms, ms < 12, ms)
            await pg.context.close()

        await b.close()
    srv.stop()
    check('no page error and no console error anywhere', not errors, errors[:5])
    print('\nTOTAL %d / %d' % (passed, passed + failed) + ('   (%d FAILED)' % failed if failed else ''))
    sys.exit(1 if failed else 0)

# Never against a server these checks did not start (a server left over on the port would serve another folder).
import socket
try: socket.create_connection(('127.0.0.1', PORT), timeout=0.3).close(); _busy = True
except OSError: _busy = False
if _busy:
    print('STOP  port %d is in use: these checks only run against a server they start themselves (set HUD_TEST_PORT)' % PORT); sys.exit(2)
try:
    asyncio.run(main())
except SystemExit:
    raise
except BaseException as e:                       # a check that cannot go on is a failed check, and says so
    print('FAIL  the checks stopped early: ' + (type(e).__name__ + ': ' + str(e)).replace('\n', ' ')[:300])
    print('\nTOTAL %d / %d   (stopped early)' % (passed, passed + failed + 1)); sys.exit(1)
finally:
    for s_ in SERVERS: s_.stop()                 # never leave a server behind
