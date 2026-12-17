"""REPRO 2: every spotter tap moves ALL timestamps later by one network round trip.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start (the room comes from
    the address), the full field by default, the stand-in modules of tests/doubles. The bug is in the spotter page and the server; the lens only shows what they send)

   python3 tests/repro_02_spotter_clock_drift.py

   The spotter page converts server times to its own clock with  skew = serverNow - Date.now()  measured when a message
   ARRIVES (so it includes the download delay), and the server converts them back with  d = Date.now() - sentAt  measured
   when the post ARRIVES (so it includes the upload delay). The spotter adopts every broadcast (st = s) and posts its whole
   state on every tap, so each tap adds one round trip to the point clock and to every mark's "last seen" time.
   On localhost the round trip is ~1 ms and nothing shows. Here the spotter page talks through a proxy that adds
   150 ms each way (a normal mobile link).
   Last check: the same sum stamps a post with the time it ARRIVED. A tap that spends 3 s on the way up (a stall, a
   retry) lands on the lens as "seen now"."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

ROOM = 'rv2'
async def main():
    srv = Server().start(); proxy = await DelayProxy(0.15, 0.15).start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            hud = await hud_page(b, '/hud?room=' + ROOM, errors); await start(hud, '#go-maui')
            ctx = await b.new_context(viewport={'width': 420, 'height': 900})
            sp = await ctx.new_page(); await sp.goto(proxy.base() + '/spotter?room=' + ROOM); await sp.wait_for_timeout(1200)

            await sp.click('[data-tool="me"]'); x, y = await spot_xy(sp, 46, 35); await sp.mouse.click(x, y); await sp.wait_for_timeout(700)
            await sp.click('#point'); await sp.wait_for_timeout(700)
            await sp.click('[data-tool="enemy"]'); x, y = await spot_xy(sp, 41, -54.5); await sp.mouse.click(x, y)
            await sp.wait_for_timeout(700)
            s0 = get_state(ROOM); t0 = s0['serverNow']
            start0 = s0['state']['point']['startedAt']; seen0 = s0['state']['players'][0]['seenAt']

            # the spotter now does 20 ordinary things that have nothing to do with that enemy or the clock: head count down and up
            for i in range(10):
                await sp.click('[data-c="us"][data-d="-1"]'); await sp.wait_for_timeout(500)
                await sp.click('[data-c="us"][data-d="1"]'); await sp.wait_for_timeout(500)
            s1 = get_state(ROOM); t1 = s1['serverNow']
            start1 = s1['state']['point']['startedAt']; seen1 = s1['state']['players'][0]['seenAt']
            d = await hud.evaluate(DBG)
            real_age = (t1 - seen0) / 1000.0

            check('20 head-count taps later the point still started when it started (moved %+.2f s)' % ((start1 - start0) / 1000.0), abs(start1 - start0) < 150, 'startedAt %d -> %d' % (start0, start1))
            check('...and the enemy was still last seen when he was last seen (moved %+.2f s)' % ((seen1 - seen0) / 1000.0), abs(seen1 - seen0) < 150, 'seenAt %d -> %d' % (seen0, seen1))
            check('the lens: a sighting that is really %.1f s old is not drawn (rule: gone at 10 s)' % real_age, real_age < 10 or d['e'] == [], 'lens shows %s with age tag %s' % (d['e'], d['ages']))

            # a post that is slow to arrive: 3 s on the way up, the way down as good as instant
            slow = await DelayProxy(up=3.0, down=0.05).start()
            hud2 = await hud_page(b, '/hud?room=rv2b', errors); await start(hud2, '#go-maui')
            ctx2 = await b.new_context(viewport={'width': 420, 'height': 900})
            sp2 = await ctx2.new_page(); await sp2.goto(slow.base() + '/spotter?room=rv2b', timeout=60000); await sp2.wait_for_timeout(9000)
            await sp2.mouse.click(*(await spot_xy(sp2, 41, -54.5))); first = None
            for _ in range(40):
                await asyncio.sleep(0.2); d2 = await hud2.evaluate(DBG)
                if d2['e']: first = (d2['e'][0][1], (d2['ages'] or [''])[0]); break
            check('a tap that took 3 s to reach the server is not drawn as "seen now" when it lands', first is not None and first[0] != 'now', 'first drawn as %s' % (first,))
            await slow.stop(); await b.close()
    finally:
        await proxy.stop(); srv.stop()
    return done()
sys.exit(asyncio.run(main()))
