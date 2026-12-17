"""REPRO 19 (minor, needs a hostile or broken sender): one odd state on the server and the spotter page quietly stops working.

   python3 tests/repro_19_spotter_odd_state.py

   server.js line 90 stores any JSON object as the room's state (a list is an object), and it is saved to disk, so it
   survives restarts and reloads. spotter.html line 161-171 adopts it (st = s).
   a) {"state": []}: the page looks normal, but JSON.stringify of a list drops everything put on it, so every tap is posted
      as an empty list: no mark ever reaches the server or the lens, until someone presses New point.
   b) {"state": {"alive": "x", "players": []}}: the head-count buttons throw (strict mode) and the count shows "undefined"."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            st = post('rv19a', {'state': []})
            ctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await ctx.new_page()
            await sp.goto(BASE + '/spotter?room=rv19a'); await sp.wait_for_timeout(1200)
            await sp.mouse.click(*(await spot_xy(sp, 41, -54.5))); await sp.wait_for_timeout(700)
            s = get_state('rv19a')['state']; marks = len(s.get('players', [])) if isinstance(s, dict) and isinstance(s.get('players'), list) else 0
            check('a) the room holds a list as its state (POST %s): the spotter can still mark an enemy' % st, marks == 1, 'marks on the server after the tap: %d (state on the server: %s)' % (marks, json.dumps(s)[:60]))
            await ctx.close()
            st = post('rv19b', {'state': {'alive': 'x', 'players': []}})
            ctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await ctx.new_page(); errs = []
            sp.on('pageerror', lambda e: errs.append(str(e)[:90]))
            await sp.goto(BASE + '/spotter?room=rv19b'); await sp.wait_for_timeout(1200)
            await sp.click('[data-c="them"][data-d="-1"]'); await sp.wait_for_timeout(600)
            shown = await sp.evaluate("document.getElementById('them').textContent"); al = get_state('rv19b')['state'].get('alive')
            check('b) the room holds alive: "x" (POST %s): the head-count buttons still work' % st, not errs and isinstance(al, dict), 'count shown: %s; on the server: %s; page errors: %s' % (shown, json.dumps(al), errs[:1]))
            await ctx.close(); await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
