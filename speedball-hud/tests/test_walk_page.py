"""Walk-the-field page (public/walk.html): the real page, driven through whole walks with a faked phone GPS.
   python3 tests/test_walk_page.py     Starts its own team server on the test port (HUD_TEST_PORT, default 3124).

   NO PHONE, GPS RECEIVER OR FIELD IS USED. Playwright's geolocation override plays the phone: the "walker" moves a few
   feet at a time between the template's bunkers, stands on each callout spot and the page does the rest. The GPS here
   is nearly clean (about 1 ft of scatter), so this checks the page, the flow and the save. How well real GPS would do
   is the business of tests/test_walkmap.js."""
import asyncio, json, math, os, sys, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import BASE, SHOTS as OUT, CHROME, Server

results = []
def check(name, ok, detail=''):
    results.append(('PASS' if ok else 'FAIL') + '  ' + name + ('  ' + str(detail) if detail != '' else ''))

LAT0, LON0, FT = 20.8105, -156.6205, 0.3048                  # somewhere near Olowalu; any place would do
MLAT, MLON = 110700.0, 111320.0 * math.cos(math.radians(LAT0))
BEARING = math.radians(200)                                   # the field does not point north
# A speech recogniser that hears whatever the test tells it to (the real one needs a microphone and a network service).
FAKE_SR = """
window.__sr = [];
window.SpeechRecognition = function () { window.__sr.push(this); };
window.SpeechRecognition.prototype.start = function () { this.on = true; };
window.SpeechRecognition.prototype.stop = function () { this.on = false; };
window.__hear = function (t) { var r = window.__sr[window.__sr.length - 1]; if (r && r.on && r.onresult) r.onresult({ results: [[{ transcript: t }]] }); };
window.__wake = 0;
try { navigator.wakeLock.request = function () { window.__wake++; return Promise.resolve({ addEventListener: function () {} }); }; } catch (e) {}
"""


class Walker:
    """Someone carrying the phone. Field feet -> latitude/longitude; our base lies 'south-ish' (bearing 200 deg), snake on his left."""
    def __init__(self, ctx, pg, snake_right=False):
        self.ctx, self.pg, self.x, self.y, self.k, self.acc, self.h = ctx, pg, 0.0, 75.0, 0, 4.5, (-1 if snake_right else 1)
    def ll(self, x, y, noise=0.0):
        self.k += 1
        nx, ny = noise * math.sin(self.k * 1.7), noise * math.cos(self.k * 2.3)
        ye, yn = math.sin(BEARING), math.cos(BEARING); xe, xn = self.h * -yn, self.h * ye
        e, n = FT * (x * xe + y * ye) + nx, FT * (x * xn + y * yn) + ny
        return {'latitude': LAT0 + n / MLAT, 'longitude': LON0 + e / MLON, 'accuracy': self.acc}
    async def here(self):
        await self.ctx.set_geolocation(self.ll(self.x, self.y))
    async def go(self, x, y):
        d = math.hypot(x - self.x, y - self.y); n = max(1, int(d / 8))          # 8 ft a step: nobody jumps
        for i in range(1, n + 1):
            await self.ctx.set_geolocation(self.ll(self.x + (x - self.x) * i / n, self.y + (y - self.y) * i / n)); await self.pg.wait_for_timeout(20)
        self.x, self.y = x, y
    async def hold(self, selector=None, say=None, limit=60):
        """Tap (or say) and stand still until the page has its fix."""
        if selector: await self.pg.click(selector)
        if say: await self.pg.evaluate('t => window.__hear(t)', say)
        started = False
        for _ in range(limit):
            await self.ctx.set_geolocation(self.ll(self.x, self.y, 0.3)); await self.pg.wait_for_timeout(110)
            holding = await self.pg.evaluate('__walk().holding')
            started = started or holding
            if started and not holding: return True
        return False


async def state(pg): return await pg.evaluate('__walk()')


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME)
        errors, requests, dialogs = [], [], []
        async def phone(url, accept=lambda m: 'ON the 50' not in m, snake_right=False):
            ctx = await b.new_context(viewport={'width': 390, 'height': 760}, device_scale_factor=2, has_touch=True, is_mobile=True, permissions=['geolocation'])
            await ctx.add_init_script(FAKE_SR)
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e: errors.append(url + ' PAGEERROR ' + str(e)))
            pg.on('console', lambda m: errors.append(url + ' console.' + m.type + ' ' + m.text) if m.type == 'error' else None)
            pg.on('request', lambda r: requests.append((r.method, r.url, r.post_data)))
            def on_dialog(d):
                dialogs.append(d.message); asyncio.ensure_future(d.accept() if accept(d.message) else d.dismiss())
            pg.on('dialog', on_dialog)
            w = Walker(ctx, pg, snake_right); await w.here()
            await pg.goto(BASE + url); await pg.wait_for_timeout(350)
            return ctx, pg, w

        # Where to stand: the callout spots field.js gives for the template.
        ctx0 = await b.new_context(); p0 = await ctx0.new_page(); await p0.goto(BASE + '/walk.html')
        truth = await p0.evaluate("""() => { const L = FIELD.load(FIELD.TEMPLATE);
          return L.pieces.map((q, i) => ({ type: q.type, x: q.x, y: q.y, mid: !!q.mid, sx: FIELD.SPOTS[2 * i].x, sy: FIELD.SPOTS[2 * i].y })); }""")
        await ctx0.close()
        mids = sorted([t for t in truth if t['mid']], key=lambda t: t['x'])
        half = [t for t in truth if not t['mid']]
        order = mids + half

        # ---------- 1. the first screen ----------
        ctx, pg, w = await phone('/walk.html?hold=0.6&settle=100')
        st = await state(pg)
        check('opens on the first screen with MAUI chosen', st['view'] == 'start' and st['field'] == 'MAUI' and st['room'] == 'maui', (st['view'], st['field'], st['room']))
        check('says plainly that this is a GPS draft to be checked against the real field', await pg.evaluate("/GPS draft/.test(document.querySelector('#start').innerText) && /check the map against the real field before you trust it/.test(document.querySelector('#start').innerText)"))
        check('says what leaves the phone', await pg.evaluate("/Your location stays on this phone/.test(document.querySelector('#start').innerText)"))
        await pg.click('#pick button[data-room="sunol"]')
        st = await state(pg); check('SUNOL -> room sunol', st['field'] == 'SUNOL' and st['room'] == 'sunol', (st['field'], st['room']))
        await pg.click('#pick button[data-room="maui"]')
        small = await pg.evaluate("""() => [...document.querySelectorAll('#start button, #walk button, #report button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.id || b.textContent)""")
        check('first screen: every button is at least 44 px tall', small == [], small)
        tiny = await pg.evaluate("""() => [...document.querySelectorAll('#start *')].filter(e => e.children.length === 0 && e.textContent.trim() && e.offsetParent && parseFloat(getComputedStyle(e).fontSize) < 15).map(e => e.textContent.slice(0, 20))""")
        check('first screen: no text under 15 px', tiny == [], tiny)
        check('nothing asked of the phone before he presses Start (no wake lock yet)', await pg.evaluate('window.__wake') == 0)
        await pg.screenshot(path=OUT + '/walk-01-start.png', full_page=True)

        # ---------- 2. GPS quality, in words ----------
        await pg.click('#begin'); await pg.wait_for_timeout(300); await w.here(); await pg.wait_for_timeout(250)
        st = await state(pg)
        check('Start walking -> step 1, GPS ok', st['view'] == 'walk' and st['stage'] == 'us' and st['gps'] == 'good', (st['view'], st['stage'], st['gps']))
        check('asks to keep the screen awake', await pg.evaluate('window.__wake') >= 1)
        check('the GPS badge gives the phone\'s own figure in feet', await pg.evaluate("document.getElementById('gpsFt').textContent") == '±15 ft', await pg.evaluate("document.getElementById('gpsFt').textContent"))
        check('the draft warning stays on screen while walking', await pg.evaluate("document.getElementById('draft').offsetParent !== null && /GPS draft. Check it against the real field/.test(document.getElementById('draft').textContent)"))
        w.acc = 11; await w.here(); await pg.wait_for_timeout(200)
        check('±36 ft -> "GPS weak"', (await state(pg))['gps'] == 'weak' and await pg.evaluate("document.getElementById('gpsWord').textContent") == 'GPS weak')
        w.acc = 22; await w.here(); await pg.wait_for_timeout(200)
        check('±72 ft -> "GPS too weak to trust"', (await state(pg))['gps'] == 'poor' and await pg.evaluate("document.getElementById('gpsWord').textContent") == 'GPS too weak to trust')
        check('…and a plain warning across the map', await pg.evaluate("!document.getElementById('warn').hidden && /too weak to trust right now \\(±72 ft\\)/.test(document.getElementById('warn').textContent)"), await pg.evaluate("document.getElementById('warn').textContent"))
        await pg.screenshot(path=OUT + '/walk-02-gps-weak.png')
        w.acc = 60; await w.here(); await pg.wait_for_timeout(200)
        await pg.click('#mark'); await pg.wait_for_timeout(300)
        check('marking shows the hold screen', (await state(pg))['holding'] and await pg.evaluate("!document.getElementById('hold').hidden"))
        await pg.click('#holdCancel'); await pg.wait_for_timeout(150)
        check('a hold can be cancelled, nothing recorded', (await state(pg))['stops'] == 0 and (await state(pg))['view'] == 'walk')
        w.acc = 60; await w.here(); await pg.wait_for_timeout(150)
        await pg.click('#mark'); await pg.wait_for_timeout(1200)                       # ±200 ft: the phone itself says it has no idea
        for _ in range(22): await w.here(); await pg.wait_for_timeout(700)
        check('GPS rated ±200 ft: the hold gives up after 15 s and records nothing', (await state(pg))['stops'] == 0 and not (await state(pg))['holding'] and await pg.evaluate("/GPS is too weak here/.test(document.getElementById('toast').textContent)"), await pg.evaluate("document.getElementById('toast').textContent"))
        w.acc = 4.5; await w.here(); await pg.wait_for_timeout(200)
        check('good GPS again: the warning goes away', await pg.evaluate("document.getElementById('warn').hidden"))

        # ---------- 3. a whole walk ----------
        check('step 1: your base', await w.hold('#mark') and (await state(pg))['stage'] == 'them')
        check('no map until both bases are marked', (await state(pg))['layout'] is None)
        await w.go(0, -75); check('step 2: their base', await w.hold('#mark') and (await state(pg))['stage'] == 'side')
        st = await state(pg); check('the field length comes from the walk (150 ft, give or take the test\'s own 1 ft of GPS scatter)', st['layout'] and abs(st['layout']['length'] - 150) <= 1, st['layout'] and st['layout']['length'])
        await w.go(-60, 4); check('step 3: snake-side edge', await w.hold('#mark') and (await state(pg))['stage'] == 'mid')
        st = await state(pg); check('…and the width (120 ft, give or take 1), snake on his left', abs(st['layout']['width'] - 120) <= 1 and st['report']['snakeSide'] == 'left', (st['layout']['width'], st['report']['snakeSide']))
        for t in mids:
            await w.go(t['sx'], t['sy']); await w.hold('#types [data-type="%s"]' % t['type'])
        st = await state(pg); check('step 4: two bunkers on the 50', st['bunkers'] == 2 and all(q.get('mid') for q in st['layout']['pieces']), st['bunkers'])
        await pg.click('#next')
        check('"No more on the 50" -> step 5', (await state(pg))['stage'] == 'half')
        # the first bunker of the half by voice, with undo in between
        t = half[0]; await w.go(t['sx'], t['sy'])
        await pg.click('#voiceBtn'); await pg.wait_for_timeout(150)
        check('voice is off until he turns it on, and says where the sound may go', any('Apple or Google' in m for m in dialogs) and (await state(pg))['voice'] is True)
        await pg.evaluate("window.__hear('what a lovely day')"); await pg.wait_for_timeout(150)
        check('words that are not a bunker add nothing', (await state(pg))['bunkers'] == 2 and not (await state(pg))['holding'])
        check('saying "snake" marks a snake beam', await w.hold(say='snake') and (await state(pg))['bunkers'] == 3 and (await state(pg))['layout']['pieces'][2]['type'] == 'snake')
        await pg.click('#undo'); await pg.wait_for_timeout(150)
        check('Undo takes the last bunker away', (await state(pg))['bunkers'] == 2)
        await w.hold('#types [data-type="%s"]' % t['type'])
        check('…and tapping the type puts it back', (await state(pg))['bunkers'] == 3)
        await pg.click('#voiceBtn')
        for t in half[1:]:
            await w.go(t['sx'], t['sy']); await w.hold('#types [data-type="%s"]' % t['type'])
        st = await state(pg)
        check('step 5: all 16 bunkers of the template walked', st['bunkers'] == 16 and st['stops'] == 19, (st['bunkers'], st['stops']))
        lit = await pg.evaluate("""() => { const c = document.getElementById('map'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let y = 0, n = 0;
          for (let i = 0; i < d.length; i += 4) { if (d[i] > 240 && d[i + 1] > 190 && d[i + 1] < 225 && d[i + 2] < 40) y++; if (d[i] < 40 && d[i + 1] < 40 && d[i + 2] < 40) n++; } return [y, n]; }""")
        check('the live preview draws his half (yellow) and the mirror (outlines)', lit[0] > 300 and lit[1] > 1500, lit)
        await pg.screenshot(path=OUT + '/walk-03-half.png')
        await pg.click('#next'); check('"That\'s every bunker" -> back to your base', (await state(pg))['stage'] == 'close')
        await w.go(0, 75); await w.hold('#mark'); await pg.wait_for_timeout(200)
        st = await state(pg)
        check('step 6 -> the report', st['view'] == 'report' and st['stage'] == 'review', (st['view'], st['stage']))
        check('one pass is graded CHECK, with the reason in one sentence', st['grade'] == 'CHECK' and 'Walked once' in st['report']['reason'], st['report']['reason'])
        check('the report repeats the draft warning', await pg.evaluate("/GPS draft. Check it against the real field before you trust it/.test(document.getElementById('report').innerText)"))
        err1 = max(math.hypot(q['x'] - t['x'], q['y'] - t['y']) for q, t in zip(st['layout']['pieces'], order))
        check('one pass, clean GPS: every bunker within 2 ft of the template', err1 < 2, round(err1, 2))
        await pg.screenshot(path=OUT + '/walk-04-report-one-pass.png')

        # ---------- 4. re-walk one bunker, change one, undo ----------
        await pg.click('#list button >> nth=8'); await pg.wait_for_timeout(150)                     # 3 field marks, then bunkers: this is bunker 6
        check('tapping a bunker opens its sheet', await pg.evaluate("!document.getElementById('sheet').hidden && /Bunker 6/.test(document.getElementById('sheetTitle').textContent)"), await pg.evaluate("document.getElementById('sheetTitle').textContent"))
        await pg.screenshot(path=OUT + '/walk-05-sheet.png')
        await pg.click('#shRewalk'); await pg.wait_for_timeout(150)
        st = await state(pg); check('"mark it again" sends him to that bunker', st['view'] == 'walk' and st['rewalk'] == 'b6' and 'bunker 6' in await pg.evaluate("document.getElementById('stepTitle').textContent"))
        t6 = order[5]; await w.go(t6['sx'] + 1.0, t6['sy']); await w.hold('#mark'); await pg.wait_for_timeout(150)
        st = await state(pg)
        check('re-walk replaces that bunker\'s fix (still 16 bunkers, 20 stops) and returns to the report', st['bunkers'] == 16 and st['stops'] == 20 and st['view'] == 'report' and abs(st['layout']['pieces'][5]['x'] - t6['x'] - 1.0) < 0.8, (st['bunkers'], st['stops'], st['layout']['pieces'][5]['x']))
        await pg.click('#undo2'); await pg.wait_for_timeout(150)
        st = await state(pg); check('Undo brings the first fix back', abs(st['layout']['pieces'][5]['x'] - t6['x']) < 0.8, st['layout']['pieces'][5]['x'])
        await pg.click('#list button >> nth=8'); await pg.click('#sheetTypes [data-type="tree"]'); await pg.wait_for_timeout(150)
        check('change what a bunker is', (await state(pg))['layout']['pieces'][5]['type'] == 'tree')
        await pg.click('#undo2'); await pg.wait_for_timeout(150)
        check('…and undo it', (await state(pg))['layout']['pieces'][5]['type'] == t6['type'])

        # ---------- 5. reload mid-walk ----------
        await pg.reload(); await pg.wait_for_timeout(400)
        check('after a reload the walk is still on the phone', await pg.evaluate("!document.getElementById('resume').hidden && /20 stops/.test(document.getElementById('resume').textContent)"), await pg.evaluate("document.getElementById('resume').textContent"))
        await pg.click('#resume'); await pg.wait_for_timeout(300); await w.here()
        st = await state(pg); check('"Carry on" returns to the report with everything in place', st['view'] == 'report' and st['bunkers'] == 16 and st['stops'] == 20, (st['view'], st['bunkers'], st['stops']))

        # ---------- 6. the second pass, guided ----------
        await pg.click('#again'); await pg.wait_for_timeout(200)
        st = await state(pg); check('"Walk it again" starts the second pass at their base', st['stage'] == 'pass2' and 'their base' in await pg.evaluate("document.getElementById('stepTitle').textContent"))
        await pg.screenshot(path=OUT + '/walk-06-second-pass.png')
        await w.go(0, -75); await w.hold('#mark')
        await w.go(-60, 2); await w.hold('#mark')
        title = await pg.evaluate("document.getElementById('stepTitle').textContent")
        check('…then names each bunker in turn', 'bunker 1' in title and 'big brick' in title, title)
        for t in order:
            await w.go(t['sx'], t['sy']); await w.hold('#mark')
        check('…and ends at your base', (await state(pg))['stage'] == 'close2')
        await w.go(0, 75); await w.hold('#mark'); await pg.wait_for_timeout(200)
        st = await state(pg); rep = st['report']
        check('two passes of clean GPS are graded GOOD', st['view'] == 'report' and st['grade'] == 'GOOD', (st['grade'], rep['reason']))
        check('the report has an uncertainty in feet for every bunker', len(rep['bunkers']) == 16 and all(0 < q['r90'] < 6 for q in rep['bunkers']), [q['r90'] for q in rep['bunkers']][:4])
        check('…and how far apart the two visits landed', rep['twice'] == 1 and rep['spreadFt'] < 5 and rep['closureFt'] < 3, (rep['spreadFt'], rep['closureFt']))
        shown = await pg.evaluate("document.getElementById('report').innerText")
        check('the report shows the grade, the field size and the phone\'s own GPS figure', 'GOOD' in shown and ('%d × %d ft' % (st['layout']['length'], st['layout']['width'])) in shown and '±15 ft' in shown)
        await pg.screenshot(path=OUT + '/walk-07-report-good.png')
        await pg.evaluate("document.getElementById('report').scrollTo(0, 420)"); await pg.wait_for_timeout(100)
        await pg.screenshot(path=OUT + '/walk-08-report-map.png')

        # ---------- 7. save, and the HUD loads it ----------
        n_post = len([r for r in requests if r[0] != 'GET'])
        await pg.click('#save'); await pg.wait_for_timeout(700)
        posts = [r for r in requests if r[0] != 'GET']
        check('Save asks first', any('Save this GPS draft as the MAUI map?' in m for m in dialogs), dialogs[-1][:60] if dialogs else '')
        check('Save sends one POST, to /layout?room=maui', n_post == 0 and len(posts) == 1 and posts[0][0] == 'POST' and posts[0][1] == BASE + '/layout?room=maui', [(r[0], r[1]) for r in posts])
        body = json.loads(posts[0][2])
        check('what is sent is the layout and nothing else (no coordinates of the place)', list(body.keys()) == ['layout'] and sorted(body['layout'].keys()) == ['length', 'name', 'pieces', 'width'] and '20.81' not in posts[0][2] and '156.6' not in posts[0][2])
        check('everything the page loaded came from this server', all(r[1].startswith(BASE + '/') for r in requests), [r[1] for r in requests if not r[1].startswith(BASE + '/')][:3])
        saved = json.loads(urllib.request.urlopen(BASE + '/layout?room=maui').read())['layout']
        check('the server now holds the layout, named as a GPS draft', saved and saved['name'].startswith('MAUI · GPS draft') and len(saved['pieces']) == 16, saved and saved['name'])
        err2 = max(math.hypot(q['x'] - t['x'], q['y'] - t['y']) for q, t in zip(saved['pieces'], order))
        check('every bunker within 2 ft of the template, right type, centre-line ones marked', err2 < 2 and all(q['type'] == t['type'] and bool(q.get('mid')) == t['mid'] for q, t in zip(saved['pieces'], order)), round(err2, 2))
        check('the page says it is saved and offers the editor and the HUD', (await state(pg))['saved'] and await pg.evaluate("!document.getElementById('afterSave').hidden && document.getElementById('toEditor').getAttribute('href') === 'editor?room=maui' && document.getElementById('toHud').getAttribute('href') === 'hud?room=maui'"))
        check('the same phone keeps a copy where the editor and spotter look for it', await pg.evaluate("JSON.parse(localStorage.getItem('shud.layout.maui')).pieces.length") == 16)
        hctx = await b.new_context(viewport={'width': 600, 'height': 600}); hud = await hctx.new_page()
        hud.on('pageerror', lambda e: errors.append('hud PAGEERROR ' + str(e)))
        await hud.goto(BASE + '/hud?room=maui'); await hud.wait_for_timeout(700)
        # The v0.4 lens opens on its start screen and loads the room's map when a field is picked: one tap (Enter) on MAUI.
        await hud.keyboard.press('Enter'); await hud.wait_for_timeout(1500)
        names = await hud.evaluate("FIELD.SPOTS.filter(s => s.side === 'us').map(s => s.name)")
        want = ['S1', 'S2', 'S50', 'CENTER', 'D50', 'D1', 'D2', 'D3', 'DC', 'HOME', 'SC', 'TEMPLE', 'CAKE', 'BRICK', 'TREE', 'MAYA', 'BASE']
        check('the HUD loads it: 30 bunkers, mirrored', await hud.evaluate('FIELD.BUNKERS.length') == 30 and await hud.evaluate("FIELD.BUNKERS.filter(b => b.side === 'them').length") == 14, await hud.evaluate('FIELD.BUNKERS.length'))
        check('…with the callout names of the template (MT is the one name it cannot guess)', sorted(names) == sorted(want), names)
        check('…and shows it is a GPS draft', 'GPS draft' in await hud.evaluate('FIELD.NAME'), await hud.evaluate('FIELD.NAME'))
        d2 = await hud.evaluate('FIELD.nearestSpot(46, 35, 6)')
        check('…and snaps a player at D2 to D2', d2 and d2['name'] == 'D2', d2)
        ed = await hctx.new_page(); await ed.goto(BASE + '/editor?room=maui'); await ed.wait_for_timeout(600)
        check('the editor opens the saved draft', await ed.evaluate("document.getElementById('status').textContent") == 'saved to room maui' and await ed.evaluate('FIELD.BUNKERS.length') == 30)
        await hctx.close(); await ctx.close()

        # ---------- 8. a field that already has a map; snake on his right; ?room= ----------
        old = {'name': 'Hand-made map', 'width': 100, 'length': 140, 'pieces': [{'type': 'can', 'x': 0, 'y': 50, 'rot': 0}]}
        urllib.request.urlopen(urllib.request.Request(BASE + '/layout?room=t9', data=json.dumps({'layout': old}).encode(), headers={'content-type': 'application/json'}))
        ctx, pg, w = await phone('/walk.html?room=t9&hold=0.6&settle=100', snake_right=True)
        st = await state(pg); check('?room= overrides the field', st['room'] == 't9' and st['field'] == 'T9' and await pg.evaluate("document.querySelectorAll('#pick button').length") == 1, (st['room'], st['field']))
        await pg.click('#begin'); await pg.wait_for_timeout(250); await w.here()
        await w.hold('#mark'); await w.go(0, -75); await w.hold('#mark'); await w.go(-60, 0); await w.hold('#mark')
        st = await state(pg); check('snake on his right from this base: the map still has the snake side at x < 0', st['report']['snakeSide'] == 'right' and abs(st['layout']['width'] - 120) <= 1, st['report']['snakeSide'])
        await pg.click('#next')                                                # nothing on the 50
        for (ty, x, y) in [('snake', -50.3, 20), ('can', 30, 62.5)]:
            await w.go(x, y); await w.hold('#types [data-type="%s"]' % ty)
        st = await state(pg); check('the beam he walked on his right-hand side is drawn on the snake side', st['layout']['pieces'][0]['type'] == 'snake' and st['layout']['pieces'][0]['x'] < -40, st['layout']['pieces'][0])
        await pg.click('#next'); await pg.click('#next')                         # that's every bunker; skip the way back
        st = await state(pg); check('skipping the way back still gives a report (CHECK)', st['view'] == 'report' and st['grade'] == 'CHECK', (st['view'], st['grade']))
        await pg.click('#flip'); await pg.wait_for_timeout(150)
        check('"Flip left and right" mirrors the map', (await state(pg))['layout']['pieces'][0]['x'] > 40)
        await pg.click('#flip'); await pg.wait_for_timeout(150)
        dialogs.clear(); await pg.click('#save'); await pg.wait_for_timeout(600)
        check('saving over an existing map names it and asks', any('already has a map' in m and 'Hand-made map' in m and 'CHECK' in m for m in dialogs), dialogs[:1])
        now = json.loads(urllib.request.urlopen(BASE + '/layout?room=t9').read())['layout']
        check('…then replaces it', now['name'].startswith('T9 · GPS draft') and len(now['pieces']) == 2, now['name'])
        await pg.evaluate("document.getElementById('restore').scrollIntoView()"); await pg.click('#restore'); await pg.wait_for_timeout(600)
        back = json.loads(urllib.request.urlopen(BASE + '/layout?room=t9').read())['layout']
        check('"Put the old map back" puts the old map back', back['name'] == 'Hand-made map' and back['length'] == 140, back['name'])
        await ctx.close()

        # ---------- 9. he says no to replacing; GPS that never arrives ----------
        ctx, pg, w = await phone('/walk.html?room=t9&hold=0.4&settle=0', accept=lambda m: 'already has a map' not in m and 'ON the 50' not in m)
        await pg.click('#begin'); await pg.wait_for_timeout(250); await w.here()
        await w.hold('#mark'); await w.go(0, -75); await w.hold('#mark'); await pg.click('#next'); await pg.click('#next')
        await w.go(10, 40); await w.hold('#types [data-type="can"]'); await pg.click('#next'); await pg.click('#next')
        n_before = len([r for r in requests if r[0] != 'GET'])
        await pg.click('#save'); await pg.wait_for_timeout(400)
        check('answering no to "replace it?" sends nothing', len([r for r in requests if r[0] != 'GET']) == n_before and not (await state(pg))['saved'])
        check('with the edge skipped the report says the width is not measured', 'width not measured' in await pg.evaluate("document.getElementById('facts').innerText"))
        await ctx.close()
        ctx = await b.new_context(viewport={'width': 390, 'height': 760}, has_touch=True, is_mobile=True)       # location not allowed
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errors.append('nogps PAGEERROR ' + str(e)))
        await pg.goto(BASE + '/walk.html'); await pg.click('#begin'); await pg.wait_for_timeout(600)
        st = await state(pg)
        await pg.wait_for_timeout(1100)
        check('location blocked: the page says so and marking is not offered', st['gps'] == 'none' and await pg.evaluate("document.getElementById('gpsWord').textContent") == 'Location is blocked' and await pg.evaluate("document.getElementById('mark').disabled") and await pg.evaluate("/not allowed to use your location/.test(document.getElementById('warn').textContent)"), await pg.evaluate("document.getElementById('warn').textContent"))
        await pg.screenshot(path=OUT + '/walk-09-blocked.png')
        await ctx.close()
        await b.close()
    print('\n'.join(results))
    bad = [r for r in results if r.startswith('FAIL')]
    print(f'\n{len(results) - len(bad)}/{len(results)} passed')
    print('errors:', errors if errors else 'none')
    return not bad and not errors

srv = Server().start()
try: passed = asyncio.run(main())
finally: srv.stop()
sys.exit(0 if passed else 1)
