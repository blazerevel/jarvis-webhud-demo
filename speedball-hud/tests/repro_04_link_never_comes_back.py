"""REPRO 4: after a server restart behind a hosting proxy the lens stays on NO SIGNAL for good.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)
   The spotter page's own line is printed as INFO, not counted: spotter.html is not this agent's file.

   python3 tests/repro_04_link_never_comes_back.py

   hud.html connect() creates one EventSource and never looks at it again. A browser retries an EventSource by itself
   only after a NETWORK error. If a retry is ANSWERED with anything but "200 text/event-stream" (the 502/503 page a
   hosting proxy such as Replit's serves while the app restarts or wakes up), the EventSource is closed for good
   (readyState 2) and nothing in the page makes a new one. The author's "signal" check kills the server outright
   (connection refused = network error), which is the one case that does recover.
   Here: real server -> stop it -> the same port answers 502 for 6 s -> real server back -> wait 15 s."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

BAD = b'HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/html\r\nContent-Length: 38\r\nConnection: close\r\n\r\n<html><body>app is starting</body></html>'
async def bad_gateway(r, w):
    try: await r.read(4096); w.write(BAD); await w.drain()
    except Exception: pass
    w.close()

async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            hud = await hud_page(b, '/hud?room=rv4', errors); await start(hud, '#go-maui')
            sp_ctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await sp_ctx.new_page()
            await sp.goto(BASE + '/spotter?room=rv4'); await sp.wait_for_timeout(800)
            post('rv4', {'sentAt': 0, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'}, 'players': []}})
            await hud.wait_for_timeout(700)
            d0 = await hud.evaluate(DBG)
            check('link up: the map is on the lens', d0['noSignal'] is False, d0['status'])

            srv.stop()
            gw = await asyncio.start_server(bad_gateway, '127.0.0.1', PORT)      # the hosting proxy while the app restarts
            await hud.wait_for_timeout(6000)
            gw.close(); await gw.wait_closed()
            srv.start()                                                          # the app is back
            await hud.wait_for_timeout(15000)
            d1 = await hud.evaluate(DBG); ok_fetch = await hud.evaluate("fetch('state?room=rv4').then(r => r.status)")
            check('server back for 15 s (a plain fetch from the lens page gets %s): the map has returned by itself' % ok_fetch, d1['noSignal'] is False, 'lens words: %s' % [w[1] for w in d1['words']])
            link = await sp.evaluate("document.getElementById('link').textContent")
            post('rv4', {'sentAt': 0, 'me': {'x': -51.4, 'y': 15, 'spot': 'S2'}}); await sp.wait_for_timeout(1500)
            print('INFO  the spotter page (public/spotter.html, not the HUD agent\'s file; REVIEW item P3) says "%s"' % link)
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
