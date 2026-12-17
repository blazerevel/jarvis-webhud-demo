"""Camera test page: runs with Chrome's fake camera, measures size and fps, sends nothing anywhere.
   python3 tests/test_camera_page.py     Starts its own team server on a test port."""
import asyncio, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import BASE, PORT, SHOTS, CHROME, Server
URL = BASE + '/camtest.html'
res = []
def check(name, ok, detail=''):
    res.append(('PASS' if ok else 'FAIL') + '  ' + name + ('  ' + str(detail) if detail != '' else ''))

async def run(p, args, grant, label):
    b = await p.chromium.launch(**dict(CHROME, args=CHROME['args'] + args))
    ctx = await b.new_context(viewport={'width': 600, 'height': 600}, permissions=(['camera'] if grant else []))
    pg = await ctx.new_page()
    errors, reqs = [], []
    pg.on('pageerror', lambda e: errors.append('PAGEERROR ' + str(e)))
    pg.on('console', lambda m: errors.append('console.' + m.type + ' ' + m.text) if m.type == 'error' else None)
    pg.on('response', lambda r: reqs.append(r.url))     # only requests that actually got an answer
    await pg.goto(URL); await pg.wait_for_timeout(300)
    return b, pg, errors, reqs

async def main():
    async with async_playwright() as p:
        # 1. camera present + permission granted (Chrome's built-in fake camera)
        b, pg, errors, reqs = await run(p, ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], True, 'ok')
        check('starts ready, Start 720 focused', await pg.evaluate("window.__camtest.state === 'ready' && document.activeElement.id === 'hi'"))
        over = await pg.evaluate("document.documentElement.scrollWidth <= 600 && document.documentElement.scrollHeight <= 600")
        check('fits 600 x 600 with no scrolling', over)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(4500)
        st = await pg.evaluate("window.__camtest")
        real = await pg.evaluate("[document.getElementById('v').videoWidth, document.getElementById('v').videoHeight]")
        check('camera runs', st['state'] == 'running' and st['frames'] > 20, st)
        check('reported size = real decoded size', [st['width'], st['height']] == real and real[0] > 0, real)
        check('fps measured (fake camera 5-60)', 5 < st['fpsAvg'] < 60 and 5 < st['fpsNow'] < 60, (round(st['fpsAvg'], 1), round(st['fpsNow'], 1)))
        head = await pg.inner_text('#head')
        check('headline says CAMERA WORKS with size and fps', head.startswith('CAMERA WORKS') and str(real[0]) in head, head)
        await pg.screenshot(path=SHOTS + '/cam-1-running.png')
        # independent fps count for the same window
        n0 = await pg.evaluate("document.getElementById('v').getVideoPlaybackQuality().totalVideoFrames")
        await pg.wait_for_timeout(3000)
        n1 = await pg.evaluate("document.getElementById('v').getVideoPlaybackQuality().totalVideoFrames")
        st2 = await pg.evaluate("window.__camtest")
        indep = (n1 - n0) / 3.0
        check('fps agrees with the browser frame counter (within 15%)', abs(st2['fpsNow'] - indep) <= 0.15 * indep, (round(st2['fpsNow'], 1), round(indep, 1)))
        check('no page errors (camera run)', not errors, errors)
        # network egress blocked by the page's own policy (these probes log policy errors on purpose)
        blocked = await pg.evaluate("fetch(location.href).then(() => 'sent', () => 'blocked')")
        check('page cannot make network requests (fetch blocked)', blocked == 'blocked', blocked)
        ws = await pg.evaluate("new Promise(r => { try { const w = new WebSocket('ws://localhost:%d/'); w.onopen = () => r('open'); w.onerror = () => r('blocked'); } catch (e) { r('blocked') } })" % PORT)
        check('WebSocket blocked', ws == 'blocked', ws)
        img = await pg.evaluate("new Promise(r => { const i = new Image(); i.onload = () => r('loaded'); i.onerror = () => r('blocked'); i.src = location.pathname + '?x=' + Date.now(); })")
        check('image beacon blocked', img == 'blocked', img)
        check('nothing but the page itself was ever fetched', [u for u in reqs if not u.startswith('data:')] == [URL], reqs)
        # second mode + fps toggle
        await pg.click('#fps'); await pg.click('#lo'); await pg.wait_for_timeout(2500)
        st3 = await pg.evaluate("window.__camtest")
        txt = await pg.inner_text('#stats')
        check('480 x 640 @ 15 request restarts and runs', st3['state'] == 'running' and '480 × 640 @ 15' in txt, txt.replace('\n', ' | '))
        # stop releases the camera
        await pg.click('#stop'); await pg.wait_for_timeout(300)
        live = await pg.evaluate("document.getElementById('v').srcObject === null && window.__camtest.state === 'stopped'")
        check('Stop releases the camera', live)
        # hidden page stops capture
        await pg.click('#hi'); await pg.wait_for_timeout(1500)
        await pg.evaluate("Object.defineProperty(document, 'hidden', {value: true, configurable: true}); document.dispatchEvent(new Event('visibilitychange'))")
        await pg.wait_for_timeout(200)
        check('hiding the page stops capture', await pg.evaluate("document.getElementById('v').srcObject === null && window.__camtest.state === 'stopped'"))
        check('no script errors at all', not [e for e in errors if e.startswith('PAGEERROR')], errors)
        await b.close()

        # 2. permission denied
        b, pg, errors, reqs = await run(p, ['--use-fake-device-for-media-stream', '--deny-permission-prompts'], False, 'denied')
        await pg.click('#hi'); await pg.wait_for_timeout(1500)
        st = await pg.evaluate("window.__camtest"); head = await pg.inner_text('#head'); why = await pg.inner_text('#why')
        check('denied -> CAMERA BLOCKED with what to check', st.get('error') == 'NotAllowedError' and head == 'CAMERA BLOCKED' and 'Developer Mode' in why, (st, head))
        await pg.screenshot(path=SHOTS + '/cam-2-denied.png')
        await b.close()

        # 3. no camera at all
        b, pg, errors, reqs = await run(p, ['--use-fake-ui-for-media-stream'], True, 'nocam')
        await pg.click('#hi'); await pg.wait_for_timeout(1500)
        st = await pg.evaluate("window.__camtest"); head = await pg.inner_text('#head')
        check('no camera -> NO CAMERA FOR THIS PAGE', st.get('error') == 'NotFoundError' and head == 'NO CAMERA FOR THIS PAGE', (st, head))
        await pg.screenshot(path=SHOTS + '/cam-3-nocamera.png')
        await b.close()

        # 4. no getUserMedia API
        b, pg, errors, reqs = await run(p, [], False, 'noapi')
        await pg.evaluate("Object.defineProperty(navigator, 'mediaDevices', {value: undefined, configurable: true})")
        await pg.click('#hi'); await pg.wait_for_timeout(300)
        check('no API -> NO CAMERA API', await pg.inner_text('#head') == 'NO CAMERA API')
        await b.close()
    print('\n'.join(res)); print('TOTAL', sum(r.startswith('PASS') for r in res), '/', len(res))
    return all(r.startswith('PASS') for r in res)

srv = Server().start()
try: passed = asyncio.run(main())
finally: srv.stop()
sys.exit(0 if passed else 1)
