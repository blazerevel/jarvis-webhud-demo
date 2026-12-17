"""REPRO 14 (a symptom of repro 2): one shot is announced again on every later spotter tap.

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
            ctx = await b.new_context(viewport={'width': 600, 'height': 600})
            await ctx.add_init_script("try { localStorage.setItem('shud.sign', '1'); } catch (e) {}"); await ctx.add_init_script(SPEECH_SPY)
            hud = await ctx.new_page(); await hud.goto(BASE + '/hud?room=rv14'); await start(hud, '#goLive')
            sctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await sctx.new_page()
            await sp.goto(proxy.base() + '/spotter?room=rv14'); await sp.wait_for_timeout(1500)
            await sp.click('[data-tool="me"]'); await sp.mouse.click(*(await spot_xy(sp, 46, 35))); await sp.wait_for_timeout(600)
            await sp.click('[data-tool="shot"]'); await sp.mouse.click(*(await spot_xy(sp, -51.5, -15))); await sp.wait_for_timeout(600)
            for i in range(3):                                   # three unrelated taps while the shot is still on the lens
                await sp.click('[data-c="us"][data-d="%s"]' % ('-1' if i % 2 == 0 else '1')); await sp.wait_for_timeout(600)
            await hud.wait_for_timeout(2500)
            said = [t for _, t in await hud.evaluate('window.__said')]
            shots = [t for t in said if t.startswith('Shot')]
            check('one shot, three unrelated taps: "Shot" is said once', len(shots) == 1, 'said: %s' % said)
            await b.close()
    finally:
        await proxy.stop(); srv.stop()
    return done()
sys.exit(asyncio.run(main()))
