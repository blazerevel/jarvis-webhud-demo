"""Field editor (public/layout.html) with the two fields: a room named maui or sunol opens on that field's map.
   python3 tests/test_editor_fields.py      Starts its own team server on a test port (HUD_TEST_PORT, default 3124)."""
import asyncio, json, os, sys, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import BASE, CHROME, Server
res = []
def check(name, ok, detail=''):
    res.append(('PASS' if ok else 'FAIL') + '  ' + name + ('  ' + str(detail)[:200] if detail != '' else ''))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME)
        for room, want in (('sunol', 'Sunol speedball'), ('maui', 'Maui speedball'), ('main', None)):
            ctx = await b.new_context(viewport={'width': 420, 'height': 860})
            pg = await ctx.new_page(); errors = []
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
            await pg.goto(BASE + '/editor?room=' + room); await pg.wait_for_timeout(700)
            name = await pg.input_value('#name'); status = await pg.inner_text('#status'); btn = await pg.inner_text('#template')
            if want:
                check(room + ': opens on that field\'s map', name.startswith(want), name)
                check(room + ': says the map is not measured and must be saved', 'not measured' in status and 'Save' in status, status)
                check(room + ': the reset button names the field', btn == 'Use ' + room.upper() + ' map', btn)
                await pg.click('#save'); await pg.wait_for_timeout(500)
                saved = json.loads(urllib.request.urlopen(BASE + '/layout?room=' + room).read())
                check(room + ': Save puts that map in the room', (saved.get('layout') or {}).get('name', '').startswith(want), (saved.get('layout') or {}).get('name'))
                await pg.click('#clear'); await pg.wait_for_timeout(200)
                await pg.click('#template'); await pg.wait_for_timeout(300)
                n = await pg.evaluate("FIELD.layout.pieces.length")
                check(room + ': the reset button puts the field\'s map back', n == await pg.evaluate("FIELDS['%s'].layout.pieces.length" % room), n)
            else:
                check('main: a room that is not a field still opens on the template', name == await pg.evaluate("FIELD.TEMPLATE.name"), name)
                check('main: the reset button still says template', btn == 'Use template', btn)
            check(room + ': no page errors', not errors, errors)
            await ctx.close()
        await b.close()

if __name__ == '__main__':
    srv = Server().start()
    try: asyncio.run(main())
    finally: srv.stop()
    print('\n'.join(res)); bad = [r for r in res if r.startswith('FAIL')]
    print('\nTOTAL %d / %d' % (len(res) - len(bad), len(res))); sys.exit(1 if bad else 0)
