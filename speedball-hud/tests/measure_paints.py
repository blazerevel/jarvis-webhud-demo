"""How often the lens is redrawn: paints per second when nothing moves, in play (ages ticking), and during a shot.
   A measurement, not a check (the checks are in test_lens_rules.py, section "perf").

   python3 tests/measure_paints.py [--tree DIR] [--doubles]
   --tree DIR: measure another copy of the app (for example the published v0.4, for a "before" number).
   Its own server.js runs on HUD_TEST_PORT. Uses __hud.perf() (frames the display asked for, paints that were made)."""
import asyncio, json, os, socket, subprocess, sys, tempfile, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import PORT, CHROME, lens_context, watch

args = sys.argv[1:]
TREE = os.path.abspath(args[args.index('--tree') + 1]) if '--tree' in args else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODS = 'doubles' if '--doubles' in args else 'repo'
BASE = 'http://localhost:%d' % PORT
POST = "(a) => (window.__fetch || fetch)('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ sentAt: Date.now() }, a.body)) }).then(r => r.status)"
PING = """(room) => { if (window.__ping) return; window.__ping = setInterval(() => (window.__fetch || fetch)('state?room=' + room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ping: true }) }).catch(() => {}), 800); }"""
# Nothing on it changes: no point clock, every mark "seen now" for the next ten minutes, no ages.
STILL = """() => { const t = __hud.now(), S = (n) => FIELD.SPOTS.filter(s => s.name === n)[0] || FIELD.SPOTS[0], at = (n) => { const s = S(n); return { x: s.x, y: s.y, spot: s.name }; };
  return { alive: { us: 3, them: 3 }, point: null, me: at('D2'), players: [Object.assign({ id: 'e1', team: 'them', seenAt: t + 600000 }, at('their D3')),
    Object.assign({ id: 't1', team: 'us', seenAt: t + 600000 }, at('S1'))], shot: null, uavUntil: 0 }; }"""
# A point in play: a clock running, marks 1 to 4 s old whose ages tick, one seen now.
PLAY = """(o) => { const t = __hud.now(), S = (n) => FIELD.SPOTS.filter(s => s.name === n)[0] || FIELD.SPOTS[0], at = (n) => { const s = S(n); return { x: s.x, y: s.y, spot: s.name }; };
  return { alive: { us: 4, them: 3 }, point: { startedAt: t - 74000, lengthSec: 180 }, me: at('D2'), players: [
    Object.assign({ id: 't1', team: 'us', seenAt: t + 600000 }, at('S1')), Object.assign({ id: 't2', team: 'us', seenAt: t - 3200 }, at('CAN 4')),
    Object.assign({ id: 'e1', team: 'them', seenAt: t + 600000 }, at('their D3')), Object.assign({ id: 'e2', team: 'them', seenAt: t - 1300 }, at('their TEMPLE 2')),
    Object.assign({ id: 'e4', team: 'them', src: 'call', seenAt: t - 1200 }, at('their S2'))], shot: o.shot ? { id: 'e1', at: t } : null, uavUntil: 0 }; }"""

def server(port):
    data = os.path.join(tempfile.mkdtemp(prefix='hud-paints-'), 'rooms.json')
    p = subprocess.Popen(['node', os.path.join(TREE, 'server.js')], cwd=TREE, env=dict(os.environ, PORT=str(port), HUD_DATA=data), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        try: socket.create_connection(('127.0.0.1', port), timeout=0.2).close(); return p
        except OSError: time.sleep(0.05)
    raise RuntimeError('no server on %d' % port)

async def window(pg, ms):
    a = await pg.evaluate("__hud.perf()"); await pg.wait_for_timeout(ms); z = await pg.evaluate("__hud.perf()")
    f, n = z['frames'] - a['frames'], z['paints'] - a['paints']
    return dict(seconds=ms / 1000.0, frames=f, paints=n, paints_per_s=round(n * 1000.0 / ms, 1), frames_per_s=round(f * 1000.0 / ms, 1), paint_ms=z['paintMs'])

async def main():
    srv = server(PORT); out = {}
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            ctx = await lens_context(b, modules=MODS); pg = await ctx.new_page(); watch(pg, errors, 'paints')
            await pg.goto(BASE + '/hud?room=paints'); await pg.wait_for_selector('#go-maui'); await pg.click('#go-maui'); await pg.evaluate(PING, 'paints')
            await pg.wait_for_timeout(5000)                                            # the "map not measured" note has had its 4 s
            st = await pg.evaluate(STILL); await pg.evaluate(POST, dict(room='paints', body=dict(state=st))); await pg.wait_for_timeout(1500)
            out['idle (nothing on the lens changes)'] = await window(pg, 4000)
            st = await pg.evaluate(PLAY, dict(shot=False)); await pg.evaluate(POST, dict(room='paints', body=dict(state=st))); await pg.wait_for_timeout(500)
            out['in play (clock and ages ticking)'] = await window(pg, 4000)
            await pg.wait_for_timeout(5000)
            st = await pg.evaluate(PLAY, dict(shot=True)); await pg.evaluate(POST, dict(room='paints', body=dict(state=st)))
            out['during a shot (its 3 s)'] = await window(pg, 3000)
            await b.close()
            if errors: out['page errors'] = errors[:3]
    finally:
        srv.terminate(); srv.wait(timeout=5)
    print(json.dumps(dict(tree=TREE, modules=MODS, **out), indent=1))

asyncio.run(main())
