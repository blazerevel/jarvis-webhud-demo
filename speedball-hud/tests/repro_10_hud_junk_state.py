"""REPRO 10: four things one posted state can do to the lens (anyone who knows the room name can post; the default room is "main").
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)

   python3 tests/repro_10_hud_junk_state.py

   a) A mark with x/y = null (what JSON makes of NaN) is drawn as a live enemy at the centre of the field and raises OPEN LANE.
      hud.html line 429/430: isFinite(null) is true (so are '', [], true).  The brief says "players need finite positions".
   b) One long `spot` string freezes the lens: fitLine() (line 282) shortens one character at a time and measures the whole
      string each time. 4,000 characters = about half a second per frame, 16,000 = about ten seconds; the server takes 128 KB.
      While paint() is stuck the lens keeps showing the last frame: an old map, with no NO SIGNAL.
   c) A `spot` with characters that hang below the baseline lights pixels in the 40 px margin (bottom row, baseline y = 556).
   d) A mark that "moves" to x = 1e308: the trail code (line 618) hands Infinity to createLinearGradient, which throws,
      and the lens shows HUD ERROR for the 4 s the trail lives (again on every such move)."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

MARGIN = """() => { const d = document.getElementById('hud').getContext('2d').getImageData(0, 0, 600, 600).data; let n = 0, maxY = 0;
  for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) { const i = (y * 600 + x) * 4; if (d[i] + d[i + 1] + d[i + 2] > 60) { if (x < 40 || x >= 560 || y < 40 || y >= 560) n++; if (y > maxY) maxY = y; } }
  return { lit: n, lowestRow: maxY }; }"""
async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            hud = await hud_page(b, '/hud?room=rv10', errors); await start(hud, '#go-maui')
            now = await hud.evaluate('Date.now()')

            # a) through the real server
            st = post('rv10', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'},
                               'players': [{'id': 'ghost', 'team': 'them', 'x': None, 'y': None, 'seenAt': now}]}})
            await hud.wait_for_timeout(600); d = await hud.evaluate(DBG)
            check('a) a mark without a position (x: null, y: null) is not drawn and raises no alarm', d['e'] == [] and not (d['msg'] or '').startswith('OPEN LANE'), 'POST %s; lens: enemies %s, message %s' % (st, d['e'], d['msg']))

            # d) a mark that moves to a huge coordinate
            post('rv10', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'}, 'players': [{'id': 'far', 'team': 'them', 'x': 0, 'y': -40, 'seenAt': now}]}})
            await hud.wait_for_timeout(400)
            post('rv10', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'}, 'players': [{'id': 'far', 'team': 'them', 'x': 1e308, 'y': -40, 'seenAt': now}]}})
            await hud.wait_for_timeout(900); d = await hud.evaluate(DBG); n_err = (await hud.evaluate('__hud()'))['paintErrors']
            check('d) a mark that moves to x = 1e308: the lens keeps drawing the map', d['error'] is None and n_err == 0, 'lens words: %s; failed frames so far: %d' % ([w[1] for w in d['words']][:2], n_err))
            await hud.wait_for_timeout(4200)                                    # let the trail of (d) run out before the next checks

            # c) odd characters in a bunker name
            worst = {}
            for s in ['(Q)', '@HOME', 'Ç', 'ฏู']:
                post('rv10', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': s}, 'players': []}})
                await hud.wait_for_timeout(350); m = await hud.evaluate(MARGIN); worst[s] = (m['lit'], m['lowestRow'])
            check('c) bunker names with (, @, Ç or Thai letters: nothing lit in the 40 px margin (rows 560-599)', all(v[0] == 0 for v in worst.values()), 'lit margin pixels, lowest lit row: %s' % worst)

            # b) one long name, through the real server
            await hud.evaluate("(() => { window.__gap = 0; let last = performance.now(); (function f() { const t = performance.now(); if (t - last > window.__gap) window.__gap = t - last; last = t; requestAnimationFrame(f); })(); })()")
            st = post('rv10', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'A' * 16000}, 'players': []}})
            await asyncio.sleep(4.0)
            try: gap = await asyncio.wait_for(hud.evaluate('window.__gap'), timeout=60)
            except asyncio.TimeoutError: gap = 60000
            check('b) a 16,000-character bunker name in the state (POST %s): the lens never stops painting for 3 s or more' % st, gap < 3000, 'longest freeze %.1f s, with the old frame left on the lens and no NO SIGNAL' % (gap / 1000.0))
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
