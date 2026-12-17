"""Glasses check page (public/check.html): seven one-tap tests that say what the browser really offers. Every finished line
   starts with PASS or FAIL in words (v0.5: before, only the green or red edge said it, and those differ by hue alone).
   python3 tests/test_check_page.py     Starts its own team server on a test port. Takes about two minutes
   (two of the cases wait out the page's own 20-second give-up limit on purpose)."""
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import BASE, PORT, SHOTS, CHROME, Server
URL = BASE + '/check.html?listen=6'
res = []
def check(name, ok, detail=''):
    res.append(('PASS' if ok else 'FAIL') + '  ' + name + ('  ' + str(detail) if detail != '' else ''))

FAKE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
SENSORS = ['accelerometer', 'gyroscope', 'magnetometer']     # what Chrome's motion-sensor permission is made of

# A speaking browser: start and end events arrive like a real voice would send them.
SPEAK_OK = """(() => {
  const fake = { spoken: [], cancelled: 0,
    getVoices() { return [{ name: 'Zed', lang: 'de-DE', localService: true }, { name: 'Ava', lang: 'en-US', localService: true }, { name: 'Net', lang: 'en-US', localService: false }]; },
    cancel() { this.cancelled++; },
    speak(u) { this.spoken.push({ text: u.text, rate: u.rate, voice: u.voice && u.voice.name });
               setTimeout(() => u.onstart && u.onstart({}), 120); setTimeout(() => u.onend && u.onend({}), 700); } };
  Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
})()"""
# A recogniser that hears "snake 50" after a moment, then ends.
HEAR_OK = """(() => {
  window.__recs = [];
  function Rec() { window.__recs.push(this); this.aborted = 0; }
  Rec.prototype.start = function () {
    setTimeout(() => this.onstart && this.onstart({}), 100);
    setTimeout(() => this.onresult && this.onresult({ results: [[{ transcript: 'snake' }]] }), 500);
    setTimeout(() => this.onresult && this.onresult({ results: [[{ transcript: 'snake 50' }]] }), 900);
    setTimeout(() => this.onend && this.onend({}), 1300);
  };
  Rec.prototype.stop = function () {}; Rec.prototype.abort = function () { this.aborted++; };
  window.SpeechRecognition = Rec; window.webkitSpeechRecognition = Rec;
})()"""
# A recogniser the browser refuses to run (what a browser without a speech service does).
HEAR_REFUSED = """(() => {
  function Rec() {}
  Rec.prototype.start = function () { setTimeout(() => this.onerror && this.onerror({ error: 'service-not-allowed' }), 150); setTimeout(() => this.onend && this.onend({}), 200); };
  Rec.prototype.stop = function () {}; Rec.prototype.abort = function () {};
  window.SpeechRecognition = Rec; window.webkitSpeechRecognition = Rec;
})()"""

# A recogniser that, like a phone's, ends by itself every 1.5 s and may be started again from code.
LONG_OK = """(() => {
  window.__lrecs = [];
  function Rec() { window.__lrecs.push(this); }
  Rec.prototype.start = function () {
    setTimeout(() => this.onstart && this.onstart({}), 40);
    setTimeout(() => { if (this.onresult) { const r = [{ transcript: 'snake 50' }]; r.isFinal = true; this.onresult({ resultIndex: 0, results: [r] }); } }, 700);
    setTimeout(() => this.onend && this.onend({}), 1500);
  };
  Rec.prototype.stop = function () {}; Rec.prototype.abort = function () { this.aborted = true; };
  window.SpeechRecognition = Rec; window.webkitSpeechRecognition = Rec;
})()"""
# A recogniser whose browser refuses a start that no tap asked for: the first start works, the second is refused.
LONG_BLOCKED = """(() => {
  let n = 0;
  function Rec() {}
  Rec.prototype.start = function () {
    n++;
    if (n === 1) { setTimeout(() => this.onstart && this.onstart({}), 40); setTimeout(() => this.onend && this.onend({}), 2000); return; }
    setTimeout(() => this.onerror && this.onerror({ error: 'not-allowed' }), 20); setTimeout(() => this.onend && this.onend({}), 40);
  };
  Rec.prototype.stop = function () {}; Rec.prototype.abort = function () {};
  window.SpeechRecognition = Rec; window.webkitSpeechRecognition = Rec;
})()"""
ORI = """() => { let a = 10; window.__ori = setInterval(() => { a += 2;
  window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: a, beta: 90, gamma: 0 })); }, 60); }"""
# Lit text must sit inside the 40 px margin and be at least 20 px bold.
TEXT = """() => { const out = { small: [], outside: [], light: [] };
  const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement, cs = getComputedStyle(el), r = document.createRange(); r.selectNodeContents(n);
    const b = r.getBoundingClientRect(); if (!b.width) continue;
    if (parseFloat(cs.fontSize) < 20) out.small.push(n.textContent.trim().slice(0, 30));
    if (parseInt(cs.fontWeight, 10) < 700) out.light.push(n.textContent.trim().slice(0, 30));
    if (b.left < 40 || b.top < 40 || b.right > 560 || b.bottom > 560) out.outside.push([n.textContent.trim().slice(0, 30), Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)]);
  } return out; }"""

async def page(p, args=(), perms=(), init=(), geo=None):
    b = await p.chromium.launch(**dict(CHROME, args=CHROME['args'] + list(args)))
    kw = dict(viewport={'width': 600, 'height': 600}, permissions=list(perms))
    if geo: kw['geolocation'] = geo
    ctx = await b.new_context(**kw)
    for s in init: await ctx.add_init_script(s)
    pg = await ctx.new_page()
    errors, reqs = [], []
    pg.on('pageerror', lambda e: errors.append('PAGEERROR ' + str(e)))
    pg.on('console', lambda m: errors.append('console.' + m.type + ' ' + m.text) if m.type == 'error' else None)
    pg.on('response', lambda r: reqs.append(r.url))
    await pg.goto(URL); await pg.wait_for_timeout(300)
    return b, pg, errors, reqs

async def row(pg, rid): return await pg.evaluate("window.__check.rows['%s']" % rid)
async def wait_row(pg, rid, ms=30000):
    """Polls for a verdict (the page's policy forbids eval, so Playwright's wait_for_function cannot run here)."""
    for _ in range(ms // 100):
        r = await row(pg, rid)
        if r['state'] in ('ok', 'bad'): return r
        await pg.wait_for_timeout(100)
    return await row(pg, rid)

async def main():
    async with async_playwright() as p:
        # ---- 1. everything available: all seven pass, one tap each, selection walks down the list ----
        b, pg, errors, reqs = await page(p, FAKE, ['camera', 'microphone', 'geolocation'] + SENSORS, [SPEAK_OK, HEAR_OK],
                                         geo={'latitude': 20.8, 'longitude': -156.6, 'accuracy': 7})
        check('opens with line 1 lit and nothing run', await pg.evaluate("document.activeElement.id === 'spk' && !window.__check.done && Object.values(window.__check.rows).every(r => r.state === 'idle')"))
        check('fits 600 x 600 with no scrolling', await pg.evaluate("document.documentElement.scrollWidth <= 600 && document.documentElement.scrollHeight <= 600"))
        t = await pg.evaluate(TEXT)
        check('all text at least 20 px', not t['small'], t['small'])
        check('all text bold', not t['light'], t['light'])
        check('all text inside the 40 px margin', not t['outside'], t['outside'])
        await pg.screenshot(path=SHOTS + '/check-0-ready.png')

        await pg.keyboard.press('Enter'); r = await wait_row(pg, 'spk')
        spoken = await pg.evaluate("window.speechSynthesis.spoken")
        check('voice out: passes, names the voice', r['state'] == 'ok' and 'AVA' in r['text'].upper() and r['voices'] == 3, r)
        check('voice out: picked the on-device English voice, slow rate', spoken and spoken[0]['voice'] == 'Ava' and abs(spoken[0]['rate'] - 0.95) < 1e-6, spoken)
        check('selection moved to line 2', await pg.evaluate("document.activeElement.id") == 'mic')

        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
        live = await pg.inner_text('#mic .res')
        check('microphone: shows a live level while listening', 'LEVEL' in live and 'PEAK' in live, live)
        r = await wait_row(pg, 'mic')
        check('microphone: passes with a measured peak (fake mic beeps)', r['state'] == 'ok' and r['peak'] > 0.02, r)

        await pg.keyboard.press('Enter'); r = await wait_row(pg, 'stt')
        check('voice in: passes and shows what it heard', r['state'] == 'ok' and r['text'] == 'HEARD: SNAKE 50' and r['firstMs'] is not None, r)
        check('voice in: recogniser released afterwards', await pg.evaluate("window.__recs.length === 1 && window.__recs[0].aborted === 1 && window.__recs[0].onresult === null"))

        await pg.keyboard.press('Enter'); r = await wait_row(pg, 'cam')
        check('camera: passes with size and fps', r['state'] == 'ok' and r['width'] > 0 and 5 < r['fps'] < 61 and str(r['width']) in r['text'], r)
        check('camera: released afterwards', await pg.evaluate("document.getElementById('v').srcObject === null"))

        await pg.evaluate(ORI)
        await pg.keyboard.press('Enter'); r = await wait_row(pg, 'cmp')
        check('compass: passes and saw the head turn', r['state'] == 'ok' and r['events'] > 3 and r['moved'] >= 3 and 'TURNED' in r['text'], r)
        await pg.evaluate("clearInterval(window.__ori)")

        await pg.keyboard.press('Enter'); r = await wait_row(pg, 'gps')
        check('gps: passes and shows only the accuracy', r['state'] == 'ok' and r['text'] == 'FIX · EXACT TO 7 M' and '20.8' not in await pg.inner_text('main'), r)
        await b.close()

        # ---- long listen: keeps listening with restarts from code; and a browser that blocks the restart ----
        b, pg, errors, reqs = await page(p, FAKE, ['microphone'], [SPEAK_OK, LONG_OK])
        await pg.focus('#lis'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(3000)
        live = await pg.inner_text('#lis .res')
        check('long listen: shows the seconds and what it heard while running', 'LISTENING' in live and '/ 6 S' in live and 'HEARD' in live, live)
        r = await wait_row(pg, 'lis', 20000)
        check('long listen: passes when restarts from code work', r['state'] == 'ok' and r['restarts'] >= 2 and r['heard'] >= 2 and r['listening'] >= 0.8 and 'KEPT LISTENING' in r['text'], r)
        check('long listen: the last recogniser is let go', await pg.evaluate("window.__lrecs[window.__lrecs.length - 1].aborted === true"))
        t = await pg.evaluate(TEXT)
        check('long listen: result line inside the margin, 20 px bold', not t['small'] and not t['outside'] and not t['light'], t)
        check('no page errors (long listen)', not errors, errors)
        await b.close()
        b, pg, errors, reqs = await page(p, FAKE, ['microphone'], [SPEAK_OK, LONG_BLOCKED])
        await pg.focus('#lis'); await pg.keyboard.press('Enter')
        r = await wait_row(pg, 'lis', 20000)
        check('long listen: a blocked restart says when it stopped', r['state'] == 'bad' and 'RESTART BLOCKED' in r['text'] and 'STOPPED AT 2 S' in r['text'], r)
        check('no page errors (blocked listen)', not errors, errors)
        await b.close()
        b, pg, errors, reqs = await page(p, FAKE, ['camera', 'microphone', 'geolocation'] + SENSORS, [SPEAK_OK, HEAR_OK, LONG_OK],
                                         geo={'latitude': 20.8, 'longitude': -156.6, 'accuracy': 7})
        for rid in ('spk', 'mic', 'stt', 'cam', 'cmp', 'gps', 'lis'):
            if rid == 'cmp': await pg.evaluate(ORI)          # a compass that sends readings, so this run is all seven passing
            await pg.focus('#' + rid); await pg.keyboard.press('Enter'); await wait_row(pg, rid, 25000)
        check('all seven done', await pg.evaluate("window.__check.done && window.__check.busy === null"))
        await pg.screenshot(path=SHOTS + '/check-1-all-pass.png')
        RES = "[...document.querySelectorAll('.row')].map(r => { const e = r.querySelector('.res'); return [r.id, e.textContent, window.__check.rows[r.id].text, window.__check.rows[r.id].shown, e.scrollWidth <= e.clientWidth + 1]; })"
        res_ = await pg.evaluate(RES)
        check('every finished line starts with PASS in words (here all seven), then the result; the result itself is kept as it was', all(x[1] == 'PASS · ' + x[2] and x[3] == x[1] for x in res_), res_)
        check('every result line fits on the 600 px screen (nothing cut short)', all(x[4] for x in res_), [x[:2] for x in res_ if not x[4]])
        t = await pg.evaluate(TEXT)
        check('all seven results inside the margin, 20 px bold, no scrolling', not t['small'] and not t['outside'] and not t['light'] and await pg.evaluate("document.documentElement.scrollHeight <= 600"), t)
        check('no page errors (all-pass run)', not errors, errors)

        # the page cannot send anything (these probes log policy errors on purpose, after the error check above)
        blocked = await pg.evaluate("fetch(location.href).then(() => 'sent', () => 'blocked')")
        check('page cannot make network requests (fetch blocked)', blocked == 'blocked', blocked)
        img = await pg.evaluate("new Promise(r => { const i = new Image(); i.onload = () => r('loaded'); i.onerror = () => r('blocked'); i.src = location.pathname + '?x=' + Date.now(); })")
        check('image beacon blocked', img == 'blocked', img)
        bc = await pg.evaluate("navigator.sendBeacon ? (() => { try { return navigator.sendBeacon(location.href, 'x') ? 'queued' : 'refused'; } catch (e) { return 'refused'; } })() : 'none'")
        await pg.wait_for_timeout(400)
        check('nothing but the page itself was ever fetched', [u for u in reqs if not u.startswith('data:')] == [URL], (reqs, bc))

        # ---- keys: the band key shows, arrows move the lit line, a second tap re-runs a line ----
        await pg.focus('#spk'); await pg.keyboard.press('ArrowDown')
        check('ArrowDown moves the lit line and is shown', await pg.evaluate("document.activeElement.id") == 'mic' and 'ArrowDown' in await pg.inner_text('#key'))
        await pg.keyboard.press('ArrowUp'); await pg.keyboard.press('ArrowUp')
        check('ArrowUp wraps to the last line', await pg.evaluate("document.activeElement.id") == 'lis')
        await pg.focus('#spk'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(60)
        check('a finished line can be run again', (await row(pg, 'spk'))['state'] == 'run')
        await pg.focus('#gps'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(60)
        check('a tap on another line while one runs does nothing', (await row(pg, 'gps'))['state'] == 'ok' and await pg.evaluate("window.__check.busy") == 'spk')
        await wait_row(pg, 'spk')
        await b.close()

        # ---- 2. hidden page: a running camera test stops and lets go of the camera ----
        b, pg, errors, reqs = await page(p, FAKE, ['camera', 'microphone'])
        await pg.evaluate("""() => { const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices); window.__streams = [];
            navigator.mediaDevices.getUserMedia = c => real(c).then(s => { window.__streams.push(s); return s; }); }""")
        await pg.focus('#cam'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1500)
        await pg.evaluate("Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))")
        r = await row(pg, 'cam')
        ended = await pg.evaluate("window.__streams.length === 1 && window.__streams[0].getTracks().every(t => t.readyState === 'ended')")
        check('hidden page: the test stops with a clear line', r['state'] == 'bad' and 'HIDDEN' in r['text'], r)
        check('hidden page: camera track ended', ended)
        check('no page errors (hidden run)', not errors, errors)
        await b.close()

        # ---- 3. permissions refused: each line says BLOCKED, nothing hangs ----
        b, pg, errors, reqs = await page(p, ['--use-fake-device-for-media-stream', '--deny-permission-prompts'], [], [SPEAK_OK, HEAR_REFUSED])
        for rid in ('mic', 'cam', 'gps', 'stt'):
            await pg.focus('#' + rid); await pg.keyboard.press('Enter'); r = await wait_row(pg, rid)
            want = 'SERVICE-NOT-ALLOWED' if rid == 'stt' else 'BLOCKED'
            check('refused: %s says %s' % (rid, want), r['state'] == 'bad' and want in r['text'], r)
        await pg.focus('#cmp'); await pg.keyboard.press('Enter'); r = await wait_row(pg, 'cmp')
        check('refused: cmp says BLOCKED', r['state'] == 'bad' and 'COMPASS BLOCKED' in r['text'], r)
        await pg.screenshot(path=SHOTS + '/check-2-refused.png')
        res_ = await pg.evaluate("[...document.querySelectorAll('.row')].filter(r => r.classList.contains('bad')).map(r => [r.id, r.querySelector('.res').textContent])")
        check('every refused line starts with FAIL in words', len(res_) == 5 and all(x[1].startswith('FAIL · ') for x in res_), res_)
        t = await pg.evaluate(TEXT)
        check('refusal lines stay inside the margin, 20 px bold', not t['small'] and not t['outside'], t)
        check('fits 600 x 600 with no scrolling (refused)', await pg.evaluate("document.documentElement.scrollWidth <= 600 && document.documentElement.scrollHeight <= 600"))
        check('no page errors (refused run)', not errors, errors)
        await b.close()

        # ---- 4. a browser that offers none of it: each line names the missing piece ----
        GONE = """(() => { Object.defineProperty(window, 'speechSynthesis', { value: undefined, configurable: true });
            window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;
            Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
            Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true });
            window.DeviceOrientationEvent = undefined; })()"""
        b, pg, errors, reqs = await page(p, [], [], [GONE])
        want = {'spk': 'NO VOICE-OUT API', 'mic': 'NO MIC API', 'stt': 'NO VOICE-IN API', 'cam': 'NO CAMERA API', 'cmp': 'NO COMPASS API', 'gps': 'NO GPS API', 'lis': 'NO VOICE-IN API'}
        for rid in ('spk', 'mic', 'stt', 'cam', 'cmp', 'gps', 'lis'):
            await pg.focus('#' + rid); await pg.keyboard.press('Enter'); r = await wait_row(pg, rid, 3000)
            check('missing: %s says %s' % (rid, want[rid]), r['state'] == 'bad' and r['text'] == want[rid], r)
        shown = await pg.evaluate("[...document.querySelectorAll('.row .res')].map(e => e.textContent)")
        check('missing: each line reads FAIL · and the missing piece', shown == ['FAIL · ' + want[k] for k in ('spk', 'mic', 'stt', 'cam', 'cmp', 'gps', 'lis')], shown)
        check('no page errors (missing run)', not errors, errors)
        await b.close()

        # ---- 5. the real headless browser, nothing faked: voice lines must still reach a verdict ----
        b, pg, errors, reqs = await page(p, FAKE, ['microphone'] + SENSORS)
        await pg.focus('#cmp'); await pg.keyboard.press('Enter'); r0 = await wait_row(pg, 'cmp')
        check('real browser, allowed but no sensor: compass says NO READINGS', r0['state'] == 'bad' and r0['text'] == 'NO READINGS', r0)
        await pg.focus('#spk'); await pg.keyboard.press('Enter'); r = await wait_row(pg, 'spk', 20000)
        check('real browser: voice out reaches a verdict', r['state'] in ('ok', 'bad'), r)
        await pg.focus('#stt'); await pg.keyboard.press('Enter'); r2 = await wait_row(pg, 'stt', 25000)
        check('real browser: voice in reaches a verdict', r2['state'] in ('ok', 'bad'), r2)
        check('no page errors (real run)', not errors, errors)
        await b.close()

        # ---- 6. a permission card nobody answers: gives up after its limit, and a late stream is still closed ----
        LATE = """(() => { window.__late = { stopped: 0 };
            const track = { stop() { window.__late.stopped++; }, label: 'late', onended: null };
            const stream = { getTracks: () => [track], getAudioTracks: () => [track], getVideoTracks: () => [] };
            Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => new Promise(r => setTimeout(() => r(stream), 22000)) }, configurable: true }); })()"""
        b, pg, errors, reqs = await page(p, [], [], [LATE])
        await pg.focus('#mic'); await pg.keyboard.press('Enter')
        await pg.wait_for_timeout(18000)
        check('unanswered: still waiting at 18 s', (await row(pg, 'mic'))['state'] == 'run')
        r = await wait_row(pg, 'mic', 4000)
        check('unanswered: gives up at 20 s with a clear line (FAIL · NO ANSWER IN 20 S)', r['state'] == 'bad' and r['text'] == 'NO ANSWER IN 20 S' and r['shown'] == 'FAIL · NO ANSWER IN 20 S', r)
        check('unanswered: other lines can run again', await pg.evaluate("window.__check.busy === null"))
        await pg.wait_for_timeout(3500)
        check('unanswered: the stream that arrived late was closed', await pg.evaluate("window.__late.stopped") == 1)
        check('unanswered: the verdict did not change', (await row(pg, 'mic'))['text'] == 'NO ANSWER IN 20 S')
        check('no page errors (unanswered run)', not errors, errors)
        await b.close()

if __name__ == '__main__':
    srv = Server().start()
    try: asyncio.run(main())
    finally: srv.stop()
    print('\n'.join(res))
    bad = [r for r in res if r.startswith('FAIL')]
    print('\nTOTAL %d / %d' % (len(res) - len(bad), len(res)))
    sys.exit(1 if bad else 0)
