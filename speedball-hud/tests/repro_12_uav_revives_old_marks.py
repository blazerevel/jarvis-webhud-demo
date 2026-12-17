"""REPRO 12: one press of UAV puts every mark of the point back on the lens as "seen now", however old it is.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)
   This one is about the SPOTTER page (REVIEW item P4, spotter.html: not this agent's file). The lens cannot tell a re-stamped
   old mark from a new sighting; it is run here to show where the merged tree stands.

   python3 tests/repro_12_uav_revives_old_marks.py

   spotter.html line 95: the UAV button sets seenAt = now on EVERY enemy that is not out. The spotter page never removes
   old marks (they stay on its map, faded, until Clear / New point), so a press two minutes later re-stamps sightings
   that left the lens long ago. Rule: "gone at 10 s", "nothing old or guessed may look live".
   Here: three enemies are marked, nobody touches them for 12 s (the lens has dropped them), then UAV is pressed."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            hud = await hud_page(b, '/hud?room=rv12', errors); await start(hud, '#go-maui')
            ctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await ctx.new_page()
            await sp.goto(BASE + '/spotter?room=rv12'); await sp.wait_for_timeout(800)
            await sp.click('[data-tool="me"]'); await sp.mouse.click(*(await spot_xy(sp, 46, 35)))
            await sp.click('[data-tool="enemy"]')
            for xy in [(41, -54.5), (16, -44.5), (-51.5, -15)]:
                await sp.mouse.click(*(await spot_xy(sp, *xy))); await sp.wait_for_timeout(100)
            await hud.wait_for_timeout(12000)
            d0 = await hud.evaluate(DBG)
            check('(control) 12 s after the last tap the three sightings have left the lens', d0['e'] == [], d0['e'])
            await sp.click('#uav'); await hud.wait_for_timeout(700)
            d1 = await hud.evaluate(DBG)
            check('UAV pressed: sightings that are 12 s old are not drawn as "seen now"', not any(e[1] == 'now' for e in d1['e']), 'lens: %s, message: %s' % (d1['e'], d1['msg']))
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
