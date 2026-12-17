"""REPRO 16: if the server loses its data file, the lens silently draws the built-in TEMPLATE field as if it were his field.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles.)

   python3 tests/repro_16_forgotten_layout_template.py

   hud.html line 172/176:  F.load(m.layout || F.TEMPLATE).  The HUD keeps no copy of the room's layout; only the spotter
   page and the editor do (localStorage), and only an OPEN spotter page puts it back. data/rooms.json lives on the app's
   own disk; a host that does not keep that disk across restarts (README: "If the server restarts and forgets a layout")
   leaves the lens on a made-up field with nothing on it saying so.
   Here: a two-bunker layout is saved, the HUD shows it, the server restarts with an empty data file, no spotter page open."""
import asyncio, os, sys
from playwright.async_api import async_playwright
from reprolib import *

async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            post('rv16', {'layout': {'name': 'Maui test', 'width': 100, 'length': 140, 'pieces': [{'type': 'can', 'x': 0, 'y': 50}, {'type': 'temple', 'x': 20, 'y': 30}]}}, path='layout')
            hud = await hud_page(b, '/hud?room=rv16', errors); await start(hud, '#go-maui')
            f0 = await hud.evaluate('[FIELD.NAME, FIELD.BUNKERS.length, FIELD.WIDTH]')
            check('(control) the lens has the saved field', f0 == ['Maui test', 4, 100], f0)
            srv.stop(); await asyncio.sleep(2.0)
            if os.path.exists(srv.data): os.remove(srv.data)                 # the host did not keep the disk
            srv.start(); await hud.wait_for_timeout(6000)
            f1 = await hud.evaluate('[FIELD.NAME, FIELD.BUNKERS.length, FIELD.WIDTH]'); d = await hud.evaluate(DBG)
            words = ' '.join(w[1] for w in d['words'])
            check('server back without its data file: the lens keeps his field, or says the field is not his', f1 == f0 or 'TEMPLATE' in words.upper() or 'FIELD' in words.upper(), 'field now: %s; lens words: %s' % (f1, words))
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
