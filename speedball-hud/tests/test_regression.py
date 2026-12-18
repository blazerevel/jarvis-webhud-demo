"""Speedball HUD v0.4 to v0.6: the pieces around the lens, end to end.
   Field model, compass calibration (ring view only), layout editor, spotter page, the two fields and their rooms,
   the landing page, the how-to page.
   python3 tests/test_regression.py     Starts its own team server on a test port (HUD_TEST_PORT, default 3124).

   v0.6 (18 Dec 2026): NOT RUN. Playwright is not installed on the build machine (and installing it needs the owner's
   yes), so this file was brought up to the v0.6 design by reading the code only; it has only been compiled
   (python3 -m py_compile). Without Playwright it prints "not run" and exits 1. What changed for v0.6:
     - section 7: a field with no spotter no longer says NO SPOTTER (he plays with randoms; v0.6 never shows it, and
       never draws LIVE either: dbg.statusNow still reads LIVE inside, which is what the Maui check reads);
     - section 8: the how-to page is checked against the v0.6 lens (his marker a green arrow with a white outline in a
       thin white ring, teammates green, enemies red, bunkers blue, no sight cone, no amber ring, no NO SPOTTER).
       public/guide.html still describes v0.5 (lines 96-128), so these checks are expected to FAIL until it is updated.
   The lens map itself (true-size bunkers, overlaps, strips, mirror) is checked by tests/test_lens_v06.js (Node, runs
   without a browser) and by the v06 section of tests/test_lens_rules.py."""
import asyncio, json, os, sys, urllib.parse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try: from playwright.async_api import async_playwright      # not installed on the build machine in v0.6: see the top
except ImportError: async_playwright = None
from hudlib import ROOT, BASE, SHOTS as OUT, CHROME, Server, lens_context, watch
ORI = """(beta) => { window.__alpha = 30; window.__beta = beta;
  if (!window.__oriTimer) window.__oriTimer = setInterval(function () {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha: window.__alpha, beta: window.__beta, gamma: 0}));
  }, 60); }"""
HUD = "(() => { const h = __hud(); return { heading: h.heading, sign: h.sign, calStep: h.calStep, compass: h.compass, view: h.view, screen: h.screen, room: h.room, field: h.field, layout: h.layout, from: h.layoutFrom, msg: h.dbg && h.dbg.msg, status: h.dbg && h.dbg.statusNow, at: h.dbg && h.dbg.at, e: h.dbg && h.dbg.enemies, count: h.dbg && h.dbg.count }; })()"
results = []
def check(name, ok, detail=''):
    results.append(('PASS' if ok else 'FAIL') + '  ' + name + ('  ' + str(detail)[:260] if detail else ''))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME)
        errors = []

        # ---------- 1. field model ----------
        ctx = await lens_context(b, sign=0)
        pg = await ctx.new_page(); watch(pg, errors, 'hud')
        await pg.goto(BASE + '/hud?room=t2&view=ring'); await pg.wait_for_timeout(600)
        names = await pg.evaluate("FIELD.SPOTS.filter(s => s.side === 'us').map(s => s.name)")
        want = ['S1', 'S2', 'S50', 'CENTER', 'D50', 'D1', 'D2', 'D3', 'DC', 'HOME', 'SC', 'MT', 'CAKE', 'BRICK', 'TREE', 'MAYA', 'BASE']
        check('callout names', sorted(names) == sorted(want), names)
        check('bunker count (template)', await pg.evaluate('FIELD.BUNKERS.length') == 30, await pg.evaluate('FIELD.BUNKERS.length'))
        los = await pg.evaluate("[FIELD.laneOpen(41,-54.5,46,35), FIELD.laneOpen(-51.5,-14,46,35), FIELD.laneOpen(16,-44.5,46,35), FIELD.laneOpen(0,-60,0,60)]")
        check('LOS: their D1 -> D2 blocked', los[0] is False, los); check('LOS: their S2 -> D2 open', los[1] is True)
        check('LOS: their MT -> D2 blocked', los[2] is False); check('LOS: base to base blocked by center/home', los[3] is False)
        d2 = await pg.evaluate("FIELD.nearestSpot(46, 35, 6)")
        check('snap to D2', d2 and d2['name'] == 'D2', d2)

        # ---------- 2. calibration, normal sensor (the ring view, ?view=ring, is the only place with a compass) ----------
        await pg.click('#goDemo'); await pg.evaluate(ORI, 90); await pg.wait_for_timeout(500)
        st = await pg.evaluate(HUD); check('ring view: asks to face their base', st['calStep'] == 'base' and st['view'] == 'tac' and st['msg'] == 'FACE THEIR BASE · TAP', st)
        await pg.screenshot(path=OUT + '/01-cal-base.png')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        st = await pg.evaluate(HUD); check('ring view: then asks for dorito side', st['calStep'] == 'side', st)
        await pg.evaluate('window.__alpha = -60'); await pg.wait_for_timeout(400)   # turned right 90
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        st = await pg.evaluate(HUD); check('ring view: normal sensor -> sign +1', st['sign'] == 1 and st['calStep'] is None, st)
        await pg.evaluate('window.__alpha = 0'); await pg.wait_for_timeout(900)     # 30 right of their base
        st = await pg.evaluate(HUD); check('ring view: heading +30 after turning right 30', abs(st['heading'] - 30) < 2, round(st['heading'], 1))
        await pg.screenshot(path=OUT + '/02-cal-done-right30.png')
        await pg.keyboard.press('ArrowLeft'); await pg.wait_for_timeout(700)
        st = await pg.evaluate(HUD); check('ring view: nudge left 15', abs(st['heading'] - 15) < 2, round(st['heading'], 1))
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(700)
        st = await pg.evaluate(HUD); check('ring view: tap re-aligns to 0', abs(st['heading']) < 2, round(st['heading'], 1))
        await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(200)
        st = await pg.evaluate(HUD); check('ring view: no gesture leaves it (swipe up does nothing now)', st['view'] == 'tac', st['view'])

        # ---------- 3. calibration, flipped sensor (fresh storage) ----------
        ctx2 = await lens_context(b, sign=0)
        pf = await ctx2.new_page(); watch(pf, errors, 'hud-flipped')
        await pf.goto(BASE + '/hud?view=ring'); await pf.wait_for_timeout(400)
        await pf.click('#goDemo'); await pf.evaluate(ORI, 90); await pf.wait_for_timeout(400)
        await pf.keyboard.press('Enter'); await pf.wait_for_timeout(200)
        await pf.evaluate('window.__alpha = 120'); await pf.wait_for_timeout(400)   # this device reports a right turn backwards
        await pf.keyboard.press('Enter'); await pf.wait_for_timeout(300)
        st = await pf.evaluate(HUD); check('ring view: flipped sensor -> sign -1', st['sign'] == -1, st)
        await pf.evaluate('window.__alpha = 60'); await pf.wait_for_timeout(900)
        st = await pf.evaluate(HUD); check('ring view: flipped: right 30 still reads +30', abs(st['heading'] - 30) < 2, round(st['heading'], 1))
        await pf.reload(); await pf.wait_for_timeout(400); await pf.click('#goDemo'); await pf.evaluate(ORI, 90); await pf.wait_for_timeout(300)
        await pf.keyboard.press('Enter'); await pf.wait_for_timeout(200)
        st = await pf.evaluate(HUD); check('ring view: saved calibration: one tap is enough next time', st['calStep'] is None and st['sign'] == -1, st)

        # ---------- 4. no compass ----------
        ctx3 = await lens_context(b, sign=0)
        pn = await ctx3.new_page(); watch(pn, errors, 'hud-nocompass')
        await pn.goto(BASE + '/hud?view=ring'); await pn.wait_for_timeout(300); await pn.click('#goDemo'); await pn.wait_for_timeout(3000)
        st = await pn.evaluate(HUD); check('ring view, no compass: skips calibration', st['calStep'] is None and not st['compass'], st)
        await pn.keyboard.press('ArrowRight'); await pn.wait_for_timeout(700)
        st = await pn.evaluate(HUD); check('ring view, no compass: swipe turns 15', abs(st['heading'] - 15) < 2, round(st['heading'], 1))
        await pn.screenshot(path=OUT + '/03-nocompass.png')
        # the same glasses without ?view=ring: the full field, and none of the above exists
        await pn.goto(BASE + '/hud'); await pn.wait_for_timeout(300); await pn.click('#goDemo'); await pn.evaluate(ORI, 90); await pn.wait_for_timeout(700)
        st = await pn.evaluate(HUD)
        await pn.keyboard.press('Enter'); await pn.keyboard.press('ArrowRight'); await pn.keyboard.press('ArrowUp'); await pn.wait_for_timeout(500)
        st2 = await pn.evaluate(HUD)
        check('full field (the default): no calibration step; the compass only turns your own marker; during a point the band does nothing', st['view'] == 'full' and st['calStep'] is None and abs(st2['heading']) < 2 and st2['view'] == 'full' and st2['calStep'] is None and st2['msg'] not in ('HEADING ALIGNED', 'FACE THEIR BASE · TAP'), (st['calStep'], st2['heading'], st2['msg']))

        # ---------- 5. layout editor -> live HUD ----------
        ph = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
        ed = await ph.new_page(); watch(ed, errors, 'layout')
        ed.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await ed.goto(BASE + '/editor?room=t2'); await ed.wait_for_timeout(700)
        live = await ctx.new_page(); watch(live, errors, 'hud-live')
        await live.goto(BASE + '/hud?room=t2'); await live.wait_for_timeout(500); await live.click('#go-maui'); await live.wait_for_timeout(600)
        st = await live.evaluate(HUD); check('live HUD: MAUI picked, the room from the address, the field\'s own layout until one is saved', st['room'] == 't2' and st['field'] == 'maui' and st['from'] == 'field' and st['view'] == 'full', st)
        async def tapw(page, x, y, sel='map'):
            r = await page.evaluate(f"() => {{ const b = document.getElementById('{sel}').getBoundingClientRect(); return {{l: b.left, t: b.top, w: b.width}}; }}")
            W = await page.evaluate('FIELD.WIDTH'); Lh = await page.evaluate('FIELD.LENGTH')
            sc = (r['w'] - 44) / W
            return (r['l'] + 22 + (x + W / 2) * sc, r['t'] + 22 + (y + Lh / 2) * sc)
        await ed.click('#pal button[data-t="can"]')
        x, y = await tapw(ed, -20, 44); await ed.mouse.click(x, y); await ed.wait_for_timeout(200)
        n_ed = await ed.evaluate('FIELD.BUNKERS.length'); check('editor: placed a can (mirrored)', n_ed == 32, n_ed)
        await ed.click('#pal button[data-t="move"]')
        x0, y0 = await tapw(ed, -20, 44); x1, y1 = await tapw(ed, -26, 46)
        await ed.mouse.move(x0, y0); await ed.mouse.down(); await ed.mouse.move(x1, y1, steps=6); await ed.mouse.up(); await ed.wait_for_timeout(200)
        moved = await ed.evaluate("(() => { const p = FIELD.layout.pieces[FIELD.layout.pieces.length - 1]; return [p.x, p.y]; })()")
        check('editor: drag moves it', moved == [-26, 46], moved)
        await ed.click('#rotR'); await ed.click('#done')
        await ed.click('#save'); await ed.wait_for_timeout(900)
        n_live = await live.evaluate('FIELD.BUNKERS.length'); st = await live.evaluate(HUD)
        check('HUD got the new layout live (the room\'s saved layout wins)', n_live == 32 and st['from'] == 'room', (n_live, st['from']))
        await ed.screenshot(path=OUT + '/04-layout-editor.png', full_page=True)

        # ---------- 6. spotter + undo ----------
        sp = await ph.new_page(); watch(sp, errors, 'spotter')
        await sp.goto(BASE + '/spotter?room=t2'); await sp.wait_for_timeout(700)
        await sp.click('[data-tool="me"]'); x, y = await tapw(sp, 46, 35); await sp.mouse.click(x, y)
        await sp.click('[data-tool="enemy"]')
        for (ex, ey) in [(41, -55), (16, -44.5), (-51.5, -15)]:
            x, y = await tapw(sp, ex, ey); await sp.mouse.click(x, y); await sp.wait_for_timeout(80)
        x, y = await tapw(sp, 0, -20); await sp.mouse.click(x, y); await sp.wait_for_timeout(150)
        before = await sp.evaluate("fetch('state?room=t2').then(r => r.json()).then(j => j.state.players.length)")
        await sp.click('#undo'); await sp.wait_for_timeout(400)
        after = await sp.evaluate("fetch('state?room=t2').then(r => r.json()).then(j => j.state.players.length)")
        check('spotter undo removes last mark', before == 4 and after == 3, (before, after))
        await sp.click('[data-tool="shot"]'); x, y = await tapw(sp, -51.5, -15); await sp.mouse.click(x, y)
        await sp.click('#point'); await sp.wait_for_timeout(800)
        await live.screenshot(path=OUT + '/05-live-shot.png')
        hs = await live.evaluate(HUD); check('live HUD running on the full field: the spotter\'s shot is on the lens, you are where the spotter put you', hs['view'] == 'full' and hs['msg'] == 'INCOMING · THEIR S2' and hs['at'] == 'D2' and len(hs['e']) == 3, hs)
        await sp.screenshot(path=OUT + '/06-spotter.png', full_page=True)
        await live.wait_for_timeout(1500)

        # ---------- 7. the two fields: each has its own room; a spotter in one is not seen in the other ----------
        lp = await (await lens_context(b, width=420, height=900)).new_page(); watch(lp, errors, 'landing')
        GET = "(room) => fetch('layout?room=' + room).then(r => r.json()).then(m => m.layout ? [m.layout.name, m.layout.width, m.layout.builtin || null] : null)"
        await lp.goto(BASE + '/spotter?room=elsewhere'); none = [await lp.evaluate(GET, 'maui'), await lp.evaluate(GET, 'sunol')]
        await lp.goto(BASE + '/'); await lp.wait_for_timeout(600)
        seeded = [await lp.evaluate(GET, 'maui'), await lp.evaluate(GET, 'sunol')]
        check('landing page: each field\'s room is given that field\'s own map, so the spotter and the editor open on the right field', none == [None, None] and seeded == [['Maui (stand-in)', 120, 'maui'], ['Sunol (stand-in)', 100, 'sunol']], (none, seeded))
        e2 = await ph.new_page(); watch(e2, errors, 'layout-sunol'); await e2.goto(BASE + '/editor?room=sunol'); await e2.wait_for_timeout(700)
        check('the editor for SUNOL opens on Sunol\'s map, not on the template', await e2.evaluate('[FIELD.WIDTH, FIELD.LENGTH]') == [100, 130], await e2.evaluate('[FIELD.NAME, FIELD.WIDTH]'))
        await e2.close()
        cm = await lens_context(b); maui = await cm.new_page(); watch(maui, errors, 'hud-maui')
        await maui.goto(BASE + '/hud'); await maui.wait_for_selector('#goDemo'); await maui.click('#go-maui')
        cs = await lens_context(b); sunol = await cs.new_page(); watch(sunol, errors, 'hud-sunol')
        await sunol.goto(BASE + '/hud'); await sunol.wait_for_selector('#goDemo'); await sunol.click('#go-sunol')
        sp2 = await ph.new_page(); watch(sp2, errors, 'spotter-maui')
        await sp2.goto(BASE + '/spotter?room=maui'); await sp2.wait_for_timeout(900)
        await sp2.click('[data-tool="enemy"]'); x, y = await tapw(sp2, 41, -55); await sp2.mouse.click(x, y); await sp2.wait_for_timeout(700)
        a = await maui.evaluate(HUD); c = await sunol.evaluate(HUD)
        check('MAUI on the glasses + the spotter page in room "maui": linked (LIVE, the enemy is on the lens)', a['room'] == 'maui' and a['status'] == 'LIVE' and len(a['e']) == 1 and a['count'] == '5v5', a)
        check('SUNOL on other glasses at the same time: its own room, nothing of Maui\'s game (v0.6: no NO SPOTTER, he plays with randoms)', c['room'] == 'sunol' and c['status'] in ('LIVE', 'NO MIC') and c['status'] != 'NO SPOTTER' and c['e'] == [] and c['count'] is None, c)
        await maui.wait_for_function("__hud.quiet()", timeout=12000)                 # the microphone is not listened to while Jarvis speaks
        r = await maui.evaluate("__hud.hear('snake fifty')"); await maui.wait_for_timeout(400); a = await maui.evaluate(HUD)
        check('a callout on the MAUI glasses is on that lens at once, next to the spotter\'s mark', r['parse']['kind'] == 'event' and len(a['e']) == 2 and ['call'] == [k for (i, k) in a['e'] if k == 'call'], a['e'])
        await maui.go_back(); await maui.wait_for_timeout(200)
        st = await maui.evaluate(HUD); check('Back on the glasses: the start screen, MAUI ready for the next tap', st['screen'] == 'start' and (await maui.evaluate("document.activeElement.id")) == 'go-maui', st['screen'])

        # ---------- 8. the landing page: every link goes to the right field ----------
        await lp.goto(BASE + '/'); await lp.wait_for_timeout(300)
        L = await lp.evaluate("""() => ({ add: document.getElementById('add').href, tryit: document.getElementById('try').getAttribute('href'), url: document.getElementById('url').textContent,
          spot: [...document.querySelectorAll('#spot a')].map(a => [a.textContent, a.getAttribute('href')]), edit: [...document.querySelectorAll('#edit a')].map(a => [a.firstChild.textContent, a.getAttribute('href')]),
          maps: document.getElementById('maps').hidden ? '' : document.getElementById('maps').textContent })""")
        check('landing page: the glasses link is the HUD without a room (the field picked there names the room)', L['tryit'] == 'hud' and L['url'] == BASE + '/hud' and L['add'].startswith('fb-viewapp://web_app_deep_link?appName=Speedball%20HUD&appUrl=') and L['add'].endswith('&appUrl=' + urllib.parse.quote(BASE + '/hud', safe='')), L['add'])
        check('landing page: a spotter link and a map link for each field, each to that field\'s room', L['spot'] == [['Spotter · Maui', 'spotter?room=maui'], ['Spotter · Sunol', 'spotter?room=sunol']] and L['edit'] == [['Map · Maui', 'editor?room=maui'], ['Map · Sunol', 'editor?room=sunol']], (L['spot'], L['edit']))
        check('landing page: a field that is not measured yet is named as such', 'Sunol' in L['maps'] and 'Maui' not in L['maps'], L['maps'])
        G = await lp.evaluate("""() => { const a = (id) => document.getElementById(id); return { guide: [a('guide').getAttribute('href'), a('guide').textContent], chk: [a('chk').href, a('chk').textContent],
          here: [a('chkHere').getAttribute('href'), a('chkHere').textContent], walk: [a('walk').getAttribute('href'), a('walk').textContent], order: [...document.querySelectorAll('a.btn')].map(e => e.id).filter(Boolean) }; }""")
        o = G['order']
        check('landing page: "How to use it · what to say" near the top; "Add the glasses check to my glasses" (a deep link like the camera test\'s) and a plain "Glasses check" link, above the camera test; "Walk the field"',
              G['guide'] == ['guide.html', 'How to use it · what to say'] and G['chk'] == ['fb-viewapp://web_app_deep_link?appName=Glasses%20Check&appUrl=' + urllib.parse.quote(BASE + '/check.html', safe=''), 'Add the glasses check to my glasses']
              and G['here'] == ['check.html', 'Glasses check'] and G['walk'] == ['walk.html', 'Walk the field'] and o.index('guide') < o.index('add') and o.index('chk') < o.index('chkHere') < o.index('cam'), G)
        para = await lp.evaluate("[...document.querySelectorAll('p')].map(p => p.textContent).filter(t => t.startsWith('Run this first'))[0] || ''")
        seven = ['1 the voice', '2 the microphone', '3 voice commands', '4 the camera', '5 the compass', '6 GPS', '7 a one-minute hands-free listen']
        check('landing page (v0.5): the glasses-check paragraph names all seven lines, the one-minute hands-free listen included, and says each starts with PASS or FAIL', all(x in para for x in seven) and 'PASS or FAIL' in para, para)
        hf = await lp.evaluate("[document.getElementById('hf').getAttribute('href'), document.getElementById('hf').textContent]")
        check('landing page (v0.5): a link opens the HUD on a phone that listens hands-free (for when the glasses cannot hear him)', hf[0] == 'hud?handsfree=1' and hf[1].startswith('Phone listens hands-free'), hf)
        # the how-to page: what he needs on game day first, the one-time setup last, and what v0.4 changed
        gd = await lp.context.new_page(); watch(gd, errors, 'guide'); await gd.goto(BASE + '/guide.html'); await gd.wait_for_timeout(300)
        GU = await gd.evaluate("""() => { const h2 = [...document.querySelectorAll('h2')].map(h => h.id), dts = [...document.querySelectorAll('dt')], dd = (t) => { const d = dts.filter(x => x.textContent.trim() === t)[0]; return d ? d.nextElementSibling.textContent.trim() : null; };
          const lens = document.getElementById('lens').nextElementSibling.nextElementSibling.textContent.replace(/\\s+/g, ' '); return { h2, compass: dd('5 COMPASS fails'), lens, all: document.body.innerText }; }""")
        check('how-to page (v0.5): it opens on What to say and ends with Once, before your first game', GU['h2'][0] == 'say' and GU['h2'][-1] == 'once' and GU['h2'] == ['say', 'day', 'lens', 'map', 'once'], GU['h2'])
        L6 = GU['lens'].lower(); A6 = GU['all']
        check('how-to page (v0.6): his own marker is a green arrow with a white outline inside a thin white ring, just behind his bunker',
              'green arrow' in L6 and 'white ring' in L6 and 'behind' in L6, GU['lens'][:300])
        check('how-to page (v0.6): teammates green, enemies red, bunkers blue (taller = brighter)', 'green' in L6 and 'red' in L6 and 'blue' in L6 and 'cyan' not in L6, GU['lens'][:300])
        check('how-to page (v0.6): nothing of the v0.5 lens is left: no white arrow, no amber ring, no sight cone, no diamonds, no NO SPOTTER',
              not any(x in A6 for x in ('White arrow', 'Amber dashed ring', 'sight cone', 'Cyan dots', 'diamond', 'NO SPOTTER')), [x for x in ('White arrow', 'Amber dashed ring', 'sight cone', 'Cyan dots', 'diamond', 'NO SPOTTER') if x in A6])
        check('how-to page (v0.5): "5 COMPASS fails" means your arrow cannot show where you face; the full-field map works anyway', GU['compass'] == 'Your arrow cannot show where you face; the full-field map works anyway.' and 'ring view' not in GU['all'], GU['compass'])
        await gd.close()
        await lp.goto(BASE + '/?room=friday'); await lp.wait_for_timeout(300)
        wk = await lp.evaluate("[document.getElementById('walk').getAttribute('href'), document.getElementById('hf').getAttribute('href')]")
        check('landing page with ?room=: walking the field and the hands-free phone go to that room too', wk == ['walk.html?room=friday', 'hud?handsfree=1&room=friday'], wk)
        L2 = await lp.evaluate("() => [document.getElementById('try').getAttribute('href'), [...document.querySelectorAll('#spot a, #edit a')].map(a => a.getAttribute('href')), document.getElementById('room').hidden]")
        check('landing page with ?room=: every link uses that room, and the page says so', L2 == ['hud?room=friday', ['spotter?room=friday', 'spotter?room=friday', 'editor?room=friday', 'editor?room=friday'], False], L2)
        await lp.click('#spot a'); await lp.wait_for_timeout(500)
        check('landing page: the spotter link opens the spotter in that room', '/spotter?room=friday' in lp.url and (await lp.evaluate("document.getElementById('room').value")) == 'friday', lp.url)

        await b.close()
    print('\n'.join(results))
    bad = [r for r in results if r.startswith('FAIL')]
    print(f'\n{len(results) - len(bad)}/{len(results)} passed')
    print('errors:', errors if errors else 'none')
    return not bad and not errors

if async_playwright is None:
    print('FAIL  not run, Playwright is not installed (see the top of this file)')
    print('\n0/1 passed'); sys.exit(1)
srv = Server().start()
try: passed = asyncio.run(main())
finally: srv.stop()
sys.exit(0 if passed else 1)
