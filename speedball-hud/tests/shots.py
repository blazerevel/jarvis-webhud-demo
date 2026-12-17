"""Pictures of the lens in its main states, for looking at (not a check).

   python3 tests/shots.py [folder] [--doubles] [--tree DIR] [--prefix NAME]
   folder: where the pictures go (default: HUD_TEST_SHOTS, or the system temp folder).
   --tree DIR: draw the pages of another copy of the app (for example the published v0.4, to make "before" pictures);
               by default this copy. Its own server.js is started on HUD_TEST_PORT.
   --prefix NAME: put NAME- in front of every file name (before-, after-).
   By default the page uses the modules in public/ (callouts.js, voice.js, fields.js), so Maui and Sunol are drawn as
   mapped. --doubles uses the stand-ins of tests/doubles instead.
   Every lens picture is the canvas itself, 600 x 600, exactly what the glasses get. The phone picture is the whole
   page at 390 x 844, at double density. Each scene is the same game the design review used (design/now/*.png), so a
   picture can be laid next to its mockup. A CAPTIONS.txt with one line for each picture is written next to them."""
import asyncio, base64, json, os, socket, subprocess, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import PORT, CHROME, lens_context, watch, ORI

args = sys.argv[1:]
def opt(name, default=None):
    if name in args:
        i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
    return default
TREE = os.path.abspath(opt('--tree', os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
PREFIX = opt('--prefix', '')
MODS = 'doubles' if '--doubles' in args else 'repo'
rest = [a for a in args if not a.startswith('--')]
OUT = rest[0] if rest else (os.environ.get('HUD_TEST_SHOTS') or os.path.join(tempfile.gettempdir(), 'hud-test-shots'))
os.makedirs(OUT, exist_ok=True)
BASE = 'http://localhost:%d' % PORT
def name(n): return (PREFIX + '-' if PREFIX else '') + n

POST = "(a) => (window.__fetch || fetch)('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ sentAt: Date.now() }, a.body)) }).then(r => r.status)"
# The point the design review drew (design/tools/render_now.py): you, two teammates (one seen now, one 3 s ago), four
# enemies (one seen now, one 4 s ago, one out, one just called out by voice). Every place is a bunker of this field.
GAME = """(o) => { const t = __hud.now(), S = (n) => FIELD.SPOTS.filter(s => s.name === n)[0] || FIELD.SPOTS[0];
  const at = (n) => { const s = S(n); return { x: s.x, y: s.y, spot: s.name }; };
  const P = o.empty ? [] : [Object.assign({ id: 't1', team: 'us', seenAt: t + 600000 }, at(o.mate1)), Object.assign({ id: 't2', team: 'us', seenAt: t - 3200 }, at(o.mate2)),
    Object.assign({ id: 'e1', team: 'them', seenAt: t + 600000 }, at(o.seen)), Object.assign({ id: 'e2', team: 'them', seenAt: t - 4300 }, at(o.last)),
    Object.assign({ id: 'e3', team: 'them', out: true, outAt: t - 2500 }, at(o.out)),
    Object.assign({ id: 'e4', team: 'them', src: 'call', seenAt: t - 1200 }, at(o.called))];
  return { alive: { us: 4, them: 3 }, point: o.empty ? null : { startedAt: t - 74000, lengthSec: 180 }, me: o.empty ? { x: 0, y: FIELD.LENGTH / 2 - 3, spot: 'BASE' } : at(o.me), players: P,
    shot: o.shot ? { id: 'e1', at: t - (o.shotAgo || 350) } : null, uavUntil: o.uav ? t + 5200 : 0 }; }"""
# Five a side (v0.5, the user's call): any players on any bunkers, two or three at one bunker allowed. o.e / o.m: lists of
# [bunker, kind, age in ms] for enemies / teammates; kind is now, last, call (heard) or x (out).
TEN = """(o) => { const t = __hud.now(), S = FIELD.SPOTS, at = (n) => { const s = S.filter(q => q.name === n)[0]; if (!s) throw new Error('no bunker ' + n); return { x: s.x, y: s.y, spot: s.name }; };
  const P = (e, i, team) => Object.assign({ id: (team === 'them' ? 'e' : 't') + i, team }, at(e[0]), e[1] === 'x' ? { out: true, outAt: t - (e[2] || 2000) } : { seenAt: e[1] === 'now' ? t + 600000 : t - (e[2] || 3000) }, e[1] === 'call' ? { src: 'call' } : {});
  return { alive: { us: 5, them: 5 }, point: { startedAt: t - 40000, lengthSec: 180 }, me: at(o.me), players: (o.e || []).map((e, i) => P(e, i + 1, 'them')).concat((o.m || []).map((e, i) => P(e, i + 1, 'us'))),
    shot: o.shot ? { id: 'e' + o.shot, at: t - 1200 } : null }; }"""
SNAP = """(st) => { const d = __hud.paintAt({ state: st, heading: (window.__head == null ? null : window.__head) });
  return { png: document.getElementById('hud').toDataURL('image/png'), dbg: d }; }"""
# A spotter that keeps saying "still here", so the head count stays up and no SPOTTER notice wanders into a picture.
PING = """(room) => { if (window.__ping) return; window.__ping = setInterval(() => (window.__fetch || fetch)('state?room=' + room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ping: true }) }).catch(() => {}), 800); }"""
MAUI = dict(me='D2', mate1='S1', mate2='CAN 4', seen='their D3', last='their TEMPLE 2', out='their CAKE 4', called='their S2')
SUNOL = dict(me='S3', mate1='D2', mate2='CAN', seen='their D2', last='their BRICK', out='their CENTER', called='their S50')
CAPS = []

def server(port):
    data = os.path.join(tempfile.mkdtemp(prefix='hud-shots-'), 'rooms.json')
    p = subprocess.Popen(['node', os.path.join(TREE, 'server.js')], cwd=TREE, env=dict(os.environ, PORT=str(port), HUD_DATA=data), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        try: socket.create_connection(('127.0.0.1', port), timeout=0.2).close(); return p
        except OSError: time.sleep(0.05)
    raise RuntimeError('no server on %d' % port)

async def main():
    srv = server(PORT)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            errors = []
            async def page(url, w=600, h=600, dsf=1, compass=False, **kw):
                make = b.new_context
                async def dense(**k): k['device_scale_factor'] = dsf; return await make(**k)
                b.new_context = dense
                try: ctx = await lens_context(b, width=w, height=h, modules=MODS, **kw)
                finally: b.new_context = make
                if compass: await ctx.add_init_script("window.__alpha = 0; setInterval(function () { window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha: window.__alpha, beta: 90, gamma: 0})); }, 60);")
                pg = await ctx.new_page(); watch(pg, errors, url); await pg.goto(BASE + url); await pg.wait_for_selector('#goDemo'); await pg.wait_for_timeout(600)
                return pg
            def save(n, cap, png=None):
                if png is not None: open(os.path.join(OUT, name(n) + '.png'), 'wb').write(base64.b64decode(png.split(',', 1)[1]))
                CAPS.append(name(n) + '.png  ' + cap); print('  ' + name(n) + '.png', flush=True)
            async def snap(pg, n, o, cap, build=GAME):
                st = await pg.evaluate(build, o); r = await pg.evaluate(SNAP, st)
                save(n, cap, r['png']); json.dump(r['dbg'], open(os.path.join(OUT, name(n) + '.json'), 'w'))
                return r['dbg']
            async def screen(pg, n, cap):
                await pg.screenshot(path=os.path.join(OUT, name(n) + '.png')); save(n, cap)

            # the start screen (HTML, not the canvas): MAUI focused, then SUNOL
            pg = await page('/hud?room=sh-start')
            await screen(pg, 'start', 'Start screen: MAUI focused (the last field used), SUNOL, DEMO.')
            await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(300)
            await screen(pg, 'start-sunol', 'Start screen with SUNOL focused (one swipe down).')
            await pg.context.close()

            # Maui with no compass: the steady point, a callout, a shot, UAV, between points, the other end
            pg = await page('/hud?room=sh-maui'); await pg.click('#go-maui'); await pg.evaluate(PING, 'sh-maui'); await pg.wait_for_timeout(4800)
            await snap(pg, 'maui-mid', dict(MAUI), 'Maui mid-point, no compass reading: 1:46 left, 4 v 3. You in D2. Enemies: seen now (their D3), 4 s ago (their TEMPLE 2), out (their CAKE 4), called by voice 1 s ago (their S2). Teammates: seen now (S1), 3 s ago (CAN 4).')
            await snap(pg, 'maui-uav', dict(MAUI, uav=True), 'The same point while the spotter\'s UAV is on (5 s left).')
            await pg.wait_for_timeout(6500)
            await snap(pg, 'maui-between', dict(MAUI, empty=True), 'Between points: on your base, nobody marked, no point clock.')
            await pg.evaluate("(t) => __hud.hear(t)", 'snake two'); await pg.wait_for_timeout(350)
            await snap(pg, 'maui-callout', dict(MAUI), 'Just after the callout "snake two": the bottom row confirms it.')
            await pg.wait_for_timeout(4500)
            await snap(pg, 'maui-shot', dict(MAUI, shot=True), 'The enemy at their D3 fires at you (0.35 s ago).')
            await snap(pg, 'maui-shot-steady', dict(MAUI, shot=True, shotAgo=1600), 'The same shot 1.6 s later (after the blinks: v0.5 holds the ring steady).')
            await pg.wait_for_timeout(5000)
            # mid-point the page takes "switch sides" only with the wake word (the GAME pictures above hold a point clock)
            await pg.evaluate("(t) => __hud.hear(t)", 'jarvis switch sides'); await pg.wait_for_timeout(3000)
            await snap(pg, 'maui-other-end', dict(MAUI), 'The same point from the other end ("Jarvis, switch sides"): the whole map is its mirror image, SNAKE and DORITO swap sides with their counts.')
            await pg.context.close()

            # Maui with a compass: his own arrow, head turned 35 degrees right of their base
            pg = await page('/hud?room=sh-mauic', compass=True); await pg.click('#go-maui'); await pg.evaluate(PING, 'sh-mauic'); await pg.wait_for_timeout(5200); await pg.evaluate("window.__head = 35")
            await snap(pg, 'maui-arrow', dict(MAUI), 'Maui with a compass reading: your marker is an arrow, your head 35 degrees right of their base.')
            await pg.context.close()

            # Sunol
            pg = await page('/hud?room=sh-sunol'); await pg.click('#go-sunol'); await pg.evaluate(PING, 'sh-sunol'); await pg.wait_for_timeout(4800)
            await snap(pg, 'sunol-mid', dict(SUNOL), 'Sunol mid-point, no compass reading: you in S3, the same kinds of marks.')
            await pg.context.close()
            pg = await page('/hud?room=sh-sunol10'); await pg.click('#go-sunol'); await pg.evaluate(PING, 'sh-sunol10'); await pg.wait_for_timeout(4800)   # a fresh page: no trail from the last picture's players
            await snap(pg, 'sunol-ten', dict(me='S3', e=[['their S3', 'now'], ['their S3', 'last', 3000], ['their D2', 'call', 1000], ['their TEMPLE', 'last', 5000], ['their CAN', 'now']],
                       m=[['S1', 'now'], ['S1', 'last', 2000], ['BRICK', 'now'], ['S3', 'last', 1500]]), 'Sunol, 5 v 5, ten dots: two enemies doubled up in their S3, two teammates in S1, one teammate in your own bunker (S3), drawn beside you.', TEN)
            await pg.context.close()

            # five a side (the user's call, Dec 17): two on one bunker, and ten dots on the lens
            pg = await page('/hud?room=sh-ten'); await pg.click('#go-maui'); await pg.evaluate(PING, 'sh-ten'); await pg.wait_for_timeout(4800)
            await snap(pg, 'maui-two', dict(me='D2', e=[['their D2', 'call', 1000], ['their D2', 'call', 1000]], m=[['D2', 'last', 2000]]),
                       'Maui: two enemies heard at their D2 (what "two on D2" should give once Jarvis counts them) side by side round the bunker; a teammate in your bunker beside you.', TEN)
            await pg.context.close()
            pg = await page('/hud?room=sh-ten2'); await pg.click('#go-maui'); await pg.evaluate(PING, 'sh-ten2'); await pg.wait_for_timeout(4800)
            await snap(pg, 'maui-ten', dict(me='D2', e=[['their D2', 'now'], ['their D2', 'last', 3000], ['their S2', 'call', 1000], ['their CAN 2', 'last', 5000], ['their TEMPLE 2', 'now']],
                       m=[['S1', 'now'], ['S1', 'last', 2000], ['CAN 4', 'now'], ['D2', 'last', 1500]]), 'Maui, 5 v 5, ten dots: five enemies (two doubled up in their D2), four teammates (two in S1, one in your bunker) and you.', TEN)
            await pg.context.close()
            pg = await page('/hud?room=sh-ten3'); await pg.click('#go-maui'); await pg.evaluate(PING, 'sh-ten3'); await pg.wait_for_timeout(4800)
            await snap(pg, 'maui-ten-shot', dict(me='D2', e=[['their D3', 'now'], ['their D3', 'call', 800], ['their S1', 'last', 4000], ['their S50', 'now'], ['their CAKE 1', 'last', 2000]],
                       m=[['S2', 'now'], ['WING', 'now'], ['CAKE 4', 'last', 3000], ['D2', 'now']], shot=1), 'Maui, 5 v 5: the enemy at their D3 shoots while a second enemy is heard in the same bunker; the ring goes round the shooter as drawn, the other beside it.', TEN)
            await pg.context.close()

            # the demo: a scripted point at 5 v 5 (3 s in)
            pg = await page('/hud?room=sh-demo'); await pg.click('#goDemo'); await pg.wait_for_timeout(600)
            png = await pg.evaluate("() => { __hud.paintAt({ demoAt: 3000 }); return document.getElementById('hud').toDataURL('image/png'); }")
            save('demo', 'The demo, 3 s in: a point at 5 v 5, two of their players doubled up in their D1 (side by side), four teammates and you.', png)
            await pg.context.close()

            # NO MIC: the microphone is refused
            pg = await page('/hud?room=sh-nomic', mic='denied'); await pg.click('#go-maui'); await pg.evaluate(PING, 'sh-nomic'); await pg.wait_for_timeout(4800)
            await snap(pg, 'maui-nomic', dict(MAUI), 'The microphone is refused: the lens says NO MIC.')
            await pg.context.close()

            # NO SIGNAL: a second server, stopped in the middle of a point
            port2 = int(os.environ.get('HUD_TEST_PORT2', str(PORT + 1)))
            s2 = server(port2)
            try:
                ctx = await lens_context(b, modules=MODS); pg = await ctx.new_page(); watch(pg, errors, 'nosignal')
                await pg.goto('http://localhost:%d/hud?room=sh-lost' % port2); await pg.wait_for_selector('#go-maui'); await pg.click('#go-maui'); await pg.wait_for_timeout(2500)
                st = await pg.evaluate(GAME, dict(MAUI)); await pg.evaluate(POST, dict(room='sh-lost', body=dict(state=st))); await pg.wait_for_timeout(1500)
            finally:
                s2.terminate(); s2.wait(timeout=5)
            await pg.wait_for_timeout(7200)
            png = await pg.evaluate("document.getElementById('hud').toDataURL('image/png')")
            save('nosignal', 'NO SIGNAL: the team link has been silent for 7 s. No map at all, never an old one.', png)
            await ctx.close()

            # the phone page (390 x 844 at double density): the lens on top, the phone's controls under it
            pg = await page('/hud?room=sh-phone', 390, 844, dsf=2, touch=True); await pg.click('#go-maui'); await pg.evaluate(PING, 'sh-phone'); await pg.wait_for_timeout(4800)
            st = await pg.evaluate(GAME, dict(MAUI)); await pg.evaluate(POST, dict(room='sh-phone', body=dict(state=st))); await pg.wait_for_timeout(600)
            await pg.wait_for_function("__hud.quiet()", timeout=15000)
            await pg.fill('#say', 'dorito one'); await pg.click('#send'); await pg.wait_for_timeout(900)
            await pg.evaluate("(st) => { __hud.paintAt({ state: st }); }", st)
            await screen(pg, 'phone', 'The page on a phone (390 x 844, double density): the lens shrunk to the width, the phone\'s controls under it. "dorito one" was typed and sent.')
            await pg.context.close()

            # the how-to page on a phone: the first screen of it
            ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2); pg = await ctx.new_page()
            await pg.goto(BASE + '/guide.html'); await pg.wait_for_timeout(400)
            await screen(pg, 'guide', 'The how-to page on a phone, its first screen.')
            await ctx.close()
            await b.close()

            # the glasses check, every line run (a browser that offers everything: a fake camera and microphone, a voice,
            # a recogniser, a compass and a GPS fix, as test_check_page.py fakes them)
            import test_check_page as TC
            b = await p.chromium.launch(**dict(CHROME, args=CHROME['args'] + TC.FAKE))
            ctx = await b.new_context(viewport={'width': 600, 'height': 600}, permissions=['camera', 'microphone', 'geolocation'] + TC.SENSORS, geolocation={'latitude': 20.8, 'longitude': -156.6, 'accuracy': 7})
            for sc in (TC.SPEAK_OK, TC.HEAR_OK, TC.LONG_OK): await ctx.add_init_script(sc)
            pg = await ctx.new_page(); await pg.goto(BASE + '/check.html?listen=6'); await pg.wait_for_timeout(300)
            for rid in ('spk', 'mic', 'stt', 'cam', 'cmp', 'gps', 'lis'):
                if rid == 'cmp': await pg.evaluate(TC.ORI)
                await pg.focus('#' + rid); await pg.keyboard.press('Enter'); await TC.wait_row(pg, rid, 25000)
            await screen(pg, 'check', 'The glasses check with all seven lines run (on a desktop browser that fakes the camera, microphone, voice, compass and GPS).')
            await b.close()
        open(os.path.join(OUT, name('CAPTIONS') + '.txt'), 'w').write('\n'.join(CAPS) + '\n')
        print('page errors:', [e for e in errors if 'ERR_' not in e] or 'none')
    finally:
        srv.terminate(); srv.wait(timeout=5)

asyncio.run(main())
