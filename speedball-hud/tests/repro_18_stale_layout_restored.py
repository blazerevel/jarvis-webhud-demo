"""REPRO 18 (minor): after the server forgets a room, an OUTDATED field layout comes back and the current one is thrown away.

   python3 tests/repro_18_stale_layout_restored.py

   spotter.html line 180-186: when the server reports no layout, the spotter page posts whatever copy is in its own
   localStorage, with no date on it; and any page that then loads overwrites its own (newer) copy with what the server
   now has. So the first phone to reconnect decides the field for everyone, even if its copy is the old one.
   Here: phone A has seen layout v1 and closed. On device B the editor adds a bunker and saves (v2). The server restarts
   without its data file. Phone A opens the spotter (puts v1 back). Then device B opens the spotter."""
import asyncio, os, sys
from playwright.async_api import async_playwright
from reprolib import *

V1 = {'name': 'my field', 'width': 120, 'length': 150, 'pieces': [{'type': 'can', 'x': 0, 'y': 50}]}
def room_layout():
    with urllib.request.urlopen(BASE + '/layout?room=rv18') as r: return json.loads(r.read().decode()).get('layout') or {}
async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME)
            A = await b.new_context(viewport={'width': 420, 'height': 900}); B = await b.new_context(viewport={'width': 420, 'height': 900})
            post('rv18', {'layout': V1}, path='layout')
            sp = await A.new_page(); await sp.goto(BASE + '/spotter?room=rv18'); await sp.wait_for_timeout(800); await sp.close()       # phone A has v1
            ed = await B.new_page(); await ed.goto(BASE + '/editor?room=rv18'); await ed.wait_for_timeout(800)                         # device B: the editor
            await ed.click('#pal button[data-t="temple"]'); await ed.mouse.click(*(await spot_xy(ed, 20, 30))); await ed.wait_for_timeout(200)
            await ed.click('#save'); await ed.wait_for_timeout(800); await ed.close()                                                  # v2 = v1 + a temple, saved to the room
            v2 = len(room_layout().get('pieces', []))
            await asyncio.sleep(2.2); srv.stop()
            if os.path.exists(srv.data): os.remove(srv.data)                                                                           # the host did not keep the disk
            srv.start()
            sp = await A.new_page(); await sp.goto(BASE + '/spotter?room=rv18'); await sp.wait_for_timeout(1200)                       # phone A is first back: v1 returns
            after_a = len(room_layout().get('pieces', []))
            sp2 = await B.new_page(); await sp2.goto(BASE + '/spotter?room=rv18'); await sp2.wait_for_timeout(1500)                     # device B, which holds v2, opens the spotter
            after_b = len(room_layout().get('pieces', []))
            kept = await sp2.evaluate("(JSON.parse(localStorage.getItem('shud.layout.rv18')) || {pieces: []}).pieces.length")
            check('once the device that saved the current field (2 bunkers) is back, the room has the current field again', v2 == 2 and after_b == 2,
                  'bunkers in the room: %d saved, %d after phone A returned, %d after device B returned; device B\'s own copy now has %d' % (v2, after_a, after_b, kept))
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
