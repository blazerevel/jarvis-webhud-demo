"""REPRO 3: the spotter marks three enemies in quick succession and one of them silently disappears.

   python3 tests/repro_03_spotter_fast_taps_lost.py

   spotter.html adopts every broadcast from the server wholesale (fromServer: st = s), including the echo of its OWN
   earlier post. When that echo arrives it replaces the local state, dropping whatever was tapped after that post was
   sent; the next tap then posts the truncated state and the dropped mark is gone on the server and on the lens too.
   Needs taps closer together than the network round trip, i.e. any real mobile link at the break-out.
   Case A: a slow link (0.5 s each way), taps at 0 / 0.4 / 1.2 s (wide windows, deterministic).
   Case B: an ordinary mobile link (150 ms each way), five taps 200 ms apart, repeated 5 times."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

SPOTS = [(-51.5, -15), (16, -44.5), (41, -54.5), (-36, -52), (0, -58)]     # five of their bunkers, far apart
async def run(b, proxy, room, gaps, n):
    ctx = await b.new_context(viewport={'width': 420, 'height': 900})
    sp = await ctx.new_page(); await sp.goto(proxy.base() + '/spotter?room=' + room); await sp.wait_for_timeout(2500)
    pts = [await spot_xy(sp, *SPOTS[i]) for i in range(n)]
    for i in range(n):
        await sp.mouse.click(*pts[i])
        if i < n - 1: await sp.wait_for_timeout(gaps[i])
    await sp.wait_for_timeout(3000)
    on_server = len(get_state(room)['state']['players'])
    on_page = await sp.evaluate("fetch('state?room=%s').then(r => r.json()).then(j => j.state.players.length)" % room)
    await ctx.close()
    return on_server

async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            slow = await DelayProxy(0.5, 0.5).start()
            got = await run(b, slow, 'rv3a', [400, 800], 3)
            check('A: 3 enemies tapped at 0 / 0.4 / 1.2 s on a 1 s round trip: 3 marks on the server', got == 3, '%d marks' % got)
            await slow.stop()
            mob = await DelayProxy(0.15, 0.15).start(); outs = []
            for k in range(5):
                outs.append(await run(b, mob, 'rv3b%d' % k, [200, 200, 200, 200], 5))
            check('B: 5 enemies tapped 200 ms apart on a 300 ms round trip, 5 runs: 5 marks every time', all(o == 5 for o in outs), 'marks per run: %s' % outs)
            await mob.stop(); await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
