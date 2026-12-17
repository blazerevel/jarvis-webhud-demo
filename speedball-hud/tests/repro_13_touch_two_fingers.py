"""REPRO 13 (phone only, minor): a second finger on the lens turns a tap into a swipe.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)
   Item H7 is gone in v0.4: the lens has no touch gestures at all. This shows that two fingers still change nothing.

   python3 tests/repro_13_touch_two_fingers.py

   hud.html line 770: every pointerdown overwrites touchAt, and pointerup measures from it without checking which finger
   it belongs to. Two fingers down (a pinch, or a thumb resting on the screen) and the first one lifting = a "swipe" from
   the second finger's start to the first finger's end: the map turns 15 degrees, or the view flips, or the bunker
   picker opens."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

TWO = """(a) => { const cv = document.getElementById('hud'), ev = (type, id, x, y, primary) => cv.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, isPrimary: primary, clientX: x, clientY: y, bubbles: true }));
  ev('pointerdown', 1, a.x1, a.y1, true); ev('pointerdown', 2, a.x2, a.y2, false);      // two fingers down, neither moves
  ev('pointerup', 1, a.x1, a.y1, true); ev('pointerup', 2, a.x2, a.y2, false); }"""
async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            hud = await hud_page(b, '/hud?view=ring', errors, width=390, height=844, touch=True); await start(hud, '#goDemo')
            h0 = await hud.evaluate('__hud()')
            await hud.evaluate(TWO, dict(x1=150, y1=300, x2=420, y2=300)); await hud.wait_for_timeout(900)
            h1 = await hud.evaluate('__hud()')
            check('two fingers side by side, neither moves: the map does not turn', abs(h1['heading'] - h0['heading']) < 1, 'heading %.0f -> %.0f degrees' % (h0['heading'], h1['heading']))
            await hud.evaluate(TWO, dict(x1=300, y1=150, x2=300, y2=420)); await hud.wait_for_timeout(300)
            h2 = await hud.evaluate('__hud()'); d = await hud.evaluate(DBG)
            check('two fingers one above the other: the view does not flip and the bunker picker does not open', h2['view'] == h1['view'] and 'TAP TO SET' not in (d['msg'] or ''), 'view %s -> %s, message %s' % (h1['view'], h2['view'], d['msg']))
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
