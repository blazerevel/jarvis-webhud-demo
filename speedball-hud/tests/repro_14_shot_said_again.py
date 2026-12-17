"""REPRO 14 (a symptom of repro 2): one shot is announced again on every later spotter tap.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)
   Run with no voice.js, so the plain voice (where item H11 is) speaks; __tts.spoken records what it said.

   python3 tests/repro_14_shot_said_again.py

   hud.html line 453 treats a shot as new when shot.at differs from the last one it announced. Every spotter tap moves
   shot.at later by one round trip (repro 2), so each tap inside the 3 s shot window says "Shot. ..." again and restarts
   the INCOMING banner. Spotter page through a 150 ms-each-way proxy; the speech calls are recorded."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

async def main():
    srv = Server().start(); proxy = await DelayProxy(0.15, 0.15).start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            ctx = await lens_context(b, missing=('voice',))          # the plain voice: item H11 is in its shot line (with voice.js, VOICE decides)
            hud = await ctx.new_page(); await hud.goto(BASE + '/hud?room=rv14'); await hud.wait_for_selector('#goDemo'); await start(hud, '#go-maui')
            sctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await sctx.new_page()
            await sp.goto(proxy.base() + '/spotter?room=rv14'); await sp.wait_for_timeout(1500)
            await sp.click('[data-tool="me"]'); await sp.mouse.click(*(await spot_xy(sp, 46, 35))); await sp.wait_for_timeout(600)
            await sp.click('[data-tool="shot"]'); await sp.mouse.click(*(await spot_xy(sp, -51.5, -15))); await sp.wait_for_timeout(600)
            for i in range(3):                                   # three unrelated taps while the shot is still on the lens
                await sp.click('[data-c="us"][data-d="%s"]' % ('-1' if i % 2 == 0 else '1')); await sp.wait_for_timeout(600)
            await hud.wait_for_timeout(2500)
            said = await hud.evaluate('__tts.spoken')
            shots = [t for t in said if t.startswith('Shot')]
            check('one shot, three unrelated taps: "Shot" is said once', len(shots) == 1, 'said: %s' % said)
            await b.close()
    finally:
        await proxy.stop(); srv.stop()
    return done()
sys.exit(asyncio.run(main()))
