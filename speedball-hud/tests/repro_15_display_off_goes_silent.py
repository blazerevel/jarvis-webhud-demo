"""REPRO 15: when the page is hidden the HUD drops the link and Jarvis goes silent; when it is shown again it says "No signal".
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)
   The voice is the stand-in VOICE of tests/doubles; __tts.spoken records what was said.

   python3 tests/repro_15_display_off_goes_silent.py

   hud.html line 811-815: on visibilitychange -> hidden the page closes the EventSource and stops the frame loop. Every
   spoken line is decided inside paint() (lines 417, 453-466), which only runs from the frame loop, so nothing is spoken
   while hidden. On show, connect() starts a NEW link while lastMsgAt is still the old one, so after 3 s or more hidden
   the first frames are NO SIGNAL and the voice says "No signal" then "Link back".
   He turns the display off and on during a game ("other than turning the display on and off"). Whether display-off on
   the glasses hides the page is NOT known (never run on the glasses); in Chrome, hidden behaves as below.
   Also shown: "Link back" is spoken on every Start, when no link was ever lost (line 418)."""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

HIDE = "(h) => { Object.defineProperty(document, 'hidden', { get: () => h, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => h ? 'hidden' : 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }"
async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            ctx = await lens_context(b)
            hud = await ctx.new_page(); await hud.goto(BASE + '/hud?room=rv15'); await hud.wait_for_selector('#goDemo'); await start(hud, '#go-maui')
            now = get_state('rv15')['serverNow']
            post('rv15', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 3}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'}, 'players': []}})
            await hud.wait_for_timeout(2200)
            said0 = await hud.evaluate('__tts.spoken.slice()')
            check('Start in live mode, link never lost: "Link back" is not spoken', not any('Link back' in t for t in said0), 'said: %s' % said0)

            await hud.evaluate('__tts.spoken.length = 0'); await hud.evaluate(HIDE, True)             # display off
            await hud.wait_for_timeout(500)
            now = get_state('rv15')['serverNow']
            post('rv15', {'sentAt': now, 'state': {'alive': {'us': 3, 'them': 2}, 'me': {'x': 46, 'y': 35, 'spot': 'D2'},
                          'players': [{'id': 'e1', 'team': 'them', 'x': -51.4, 'y': -15, 'spot': 'their S2', 'seenAt': now}], 'shot': {'id': 'e1', 'at': now}}})
            post('rv15', {'sentAt': 0, 'ping': True})
            await hud.wait_for_timeout(4000)
            said1 = await hud.evaluate('__tts.spoken.slice()')
            check('display off: an enemy shoots at him and their count drops to 2 -> Jarvis says so', any(t.startswith('Shot') or 'Shooting at you' in t for t in said1) and any('2 left' in t for t in said1), 'said while hidden: %s' % said1)

            await hud.evaluate('__tts.spoken.length = 0'); await hud.evaluate(HIDE, False)            # display on again
            await hud.wait_for_timeout(120); d = await hud.evaluate(DBG)
            await hud.wait_for_timeout(4000)
            said2 = await hud.evaluate('__tts.spoken.slice()')
            check('display on again (server was up the whole time): no NO SIGNAL screen, no "No signal" in his ear', d['noSignal'] is False and not any('No signal' in t for t in said2), 'first frame: %s; said: %s' % ([w[1] for w in d['words']][:2], said2))
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
