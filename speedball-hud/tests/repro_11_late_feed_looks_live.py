"""REPRO 11: a link that delivers everything late never trips NO SIGNAL, and every mark looks younger by the delay.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)

   python3 tests/repro_11_late_feed_looks_live.py

   hud.html take():  skew = m.serverNow - Date.now()  is measured when a message ARRIVES, so the lens' idea of "server time
   now" is behind by the delivery delay, and  lastMsgAt = Date.now()  only checks that messages keep arriving, not how old
   they are. With heartbeats arriving once a second but 4 s late, the lens says LIVE and draws a 4-5.5 s old sighting solid
   ("seen now"). The author's "skew" checks move the lens' clock, not the delivery time, so they cannot see this.
   Here the lens page talks to the server through a proxy that holds the download back 4 s (upload 50 ms)."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

async def main():
    srv = Server().start(); proxy = await DelayProxy(up=0.05, down=4.0).start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            ctx = await lens_context(b)
            hud = await ctx.new_page(); await hud.goto(proxy.base() + '/hud?room=rv11', timeout=60000); await hud.wait_for_timeout(9000)
            await hud.click('#go-maui'); await hud.wait_for_timeout(11000)
            # keep a spotter "still here", straight to the server
            now = get_state('rv11')['serverNow']
            post('rv11', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'},
                          'players': [{'id': 'e1', 'team': 'them', 'x': 41, 'y': -54.5, 'spot': 'their D1', 'seenAt': now}]}})
            seen = get_state('rv11')['state']['players'][0]['seenAt']
            samples = []
            for i in range(26):                       # watch the lens for 13 s
                await asyncio.sleep(0.5)
                if i % 3 == 0: post('rv11', {'sentAt': 0, 'ping': True})
                d = await hud.evaluate(DBG); real = (get_state('rv11')['serverNow'] - seen) / 1000.0
                samples.append((round(real, 1), d['noSignal'], d['status'] or d['msg'], (d['e'] or [[None, None]])[0][1], (d['ages'] or [''])[0]))
            solid = [s for s in samples if s[3] == 'now']
            late = [s for s in samples if s[3] is not None and s[0] >= 10]
            print('   real age of the sighting -> what the lens shows:', [(s[0], s[3], s[4]) for s in samples if s[3]])
            check('everything arrives 4 s late: the lens says so (NO SIGNAL / slow link) instead of LIVE', all(s[1] for s in samples if s[3] is None) and not any(s[2] == 'LIVE' for s in samples), 'status seen: %s' % sorted(set(str(s[2]) for s in samples)))
            check('a mark is drawn solid ("seen now") only while it is under 1.5 s old', all(s[0] < 1.6 for s in solid), 'solid at real ages %s s' % [s[0] for s in solid])
            check('a mark is gone when it is 10 s old', not late, 'still on the lens at real ages %s s' % [s[0] for s in late])
            await b.close()
    finally:
        await proxy.stop(); srv.stop()
    return done()
sys.exit(asyncio.run(main()))
