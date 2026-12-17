"""REPRO 5: the bunker he sets on the glasses is silently undone by the spotter page.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start (the room comes from
    the address), the full field by default, the stand-in modules of tests/doubles. On the full field he sets his bunker by voice ("I'm in dorito three"), not with the band's
    bunker picker (that is in the parked ring view only))

   python3 tests/repro_05_me_undone_by_spotter.py

   The glasses post {me}; the spotter posts its WHOLE state (which carries its own copy of me) on every tap, and the
   server (server.js line 90) replaces the room state with it. Whatever copy of `me` the spotter holds wins.
   Case A (no network delay needed): spotter marks an enemy, he then sets his bunker, the spotter presses Undo
           (to take back the enemy) -> Undo restores the whole old state, his bunker included.
   Case B (150 ms each way): he sets his bunker; the spotter taps an enemy within the same 150 ms, before the
           broadcast with the new bunker has reached the spotter's phone.
   Case C (hud.html line 189-193): the glasses' own post fails once (a blip on the link). It is never sent again; the
           lens shows the new bunker only until the next message from the server, then the old one is back.
   Case D (150 ms each way): as B, but in a room where nothing had been posted yet (the first point of the day)."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

async def set_bunker(hud, steps=None):
    await hud.wait_for_function("__hud.quiet()", timeout=12000)                 # Jarvis is not speaking (a heard line is not acted on then)
    r = await hud.evaluate('__hud.hear("I\'m in dorito three")')                   # he says where he is; the lens posts {me}
    return (r.get('shown') or '').replace('YOU · ', '') or '?'

async def case(b, room, spotter_base, undo):
    errors = []
    hud = await hud_page(b, '/hud?room=' + room, errors); await start(hud, '#go-maui')
    ctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await ctx.new_page()
    await sp.goto(spotter_base + '/spotter?room=' + room); await sp.wait_for_timeout(1500)
    await sp.click('[data-tool="me"]'); await sp.mouse.click(*(await spot_xy(sp, 46, 35))); await sp.wait_for_timeout(900)     # spotter puts him at D2
    await sp.click('[data-tool="enemy"]')
    e1 = await spot_xy(sp, 41, -54.5); e2 = await spot_xy(sp, -36, -52)
    if undo:
        await sp.mouse.click(*e1); await sp.wait_for_timeout(600)                 # an enemy mark (the spotter will take it back)
        picked = await set_bunker(hud, 3); await hud.wait_for_timeout(700)        # he moves and sets his bunker on the glasses
        await sp.click('#undo'); await hud.wait_for_timeout(900)
    else:
        picked = await set_bunker(hud, 3)                                         # he sets his bunker...
        await sp.mouse.click(*e2); await hud.wait_for_timeout(1800)               # ...and the spotter taps an enemy at the same moment
    at = await hud.evaluate("(() => __hud().dbg.at)()"); me = get_state(room)['state'].get('me') or {}      # the bunker the lens has for him (v0.4: the
    await hud.context.close(); await ctx.close()                                          # bottom row may be showing a message instead)
    return picked, at, me.get('spot')

async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            picked, you, on_server = await case(b, 'rv5a', BASE, undo=True)
            check('A: he set %s on the glasses, then the spotter pressed Undo for an enemy mark: the lens still says %s' % (picked, picked), on_server == picked and you == picked, 'lens: %s, server: %s' % (you, on_server))
            proxy = await DelayProxy(0.15, 0.15).start()
            picked, you, on_server = await case(b, 'rv5b', proxy.base(), undo=False)
            check('B: he set %s while the spotter tapped an enemy (150 ms link): the lens still says %s' % (picked, picked), on_server == picked and you == picked, 'lens: %s, server: %s' % (you, on_server))
            # D: a fresh room; the spotter page has never been sent a state
            errors = []
            hud = await hud_page(b, '/hud?room=rv5d', errors); await start(hud, '#go-maui')
            ctx = await b.new_context(viewport={'width': 420, 'height': 900}); sp = await ctx.new_page()
            await sp.goto(proxy.base() + '/spotter?room=rv5d'); await sp.wait_for_timeout(1500)
            await sp.click('[data-tool="enemy"]'); e2 = await spot_xy(sp, -36, -52)
            picked = await set_bunker(hud, 3); await sp.mouse.click(*e2); await hud.wait_for_timeout(1800)
            at = await hud.evaluate("(() => __hud().dbg.at)()"); on_server = (get_state('rv5d')['state'].get('me') or {}).get('spot')
            check('D: first post in the room: he set %s while the spotter tapped an enemy (150 ms link): the lens still says %s' % (picked, picked), on_server == picked and at == picked, 'lens: %s, server: %s' % (at, on_server))
            await hud.context.close(); await ctx.close()
            await proxy.stop()
            # C: the glasses' post is lost once
            errors = []
            hud = await hud_page(b, '/hud?room=rv5c', errors); await start(hud, '#go-maui')
            post('rv5c', {'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'}, 'players': []}}); await hud.wait_for_timeout(600)
            lost = []
            async def drop_first(route):                                        # his {me} post, not the "I am here" every 2 s of v0.4
                if route.request.method == 'POST' and not lost and '"me"' in (route.request.post_data or ''): lost.append(1); await route.abort()
                else: await route.continue_()
            await hud.route('**/state?room=rv5c', drop_first)
            picked = await set_bunker(hud, 3); await hud.wait_for_timeout(400)
            post('rv5c', {'ping': True}); now = get_state('rv5c')['serverNow']
            post('rv5c', {'state': {'alive': {'us': 2, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'}, 'meRev': get_state('rv5c')['state'].get('meRev'), 'players': []}})   # any later message from the server (the spotter lowers a count)
            await hud.wait_for_timeout(3000)
            at = await hud.evaluate("(() => __hud().dbg.at)()"); on_server = (get_state('rv5c')['state'].get('me') or {}).get('spot')
            check('C: his post was lost once (%d dropped): the lens still says %s and the server gets it' % (len(lost), picked), on_server == picked and at == picked, 'lens: %s, server: %s' % (at, on_server))
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
