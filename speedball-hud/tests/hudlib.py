"""Shared helpers for the Speedball HUD checks (v0.4): a throw-away team server, a browser, stand-ins for the
   three v0.4 modules, a microphone and a voice the checks can drive, a fake compass."""
import base64, os, socket, subprocess, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('HUD_TEST_PORT', '3124'))
BASE = 'http://localhost:%d' % PORT
SHOTS = os.environ.get('HUD_TEST_SHOTS') or os.path.join(tempfile.gettempdir(), 'hud-test-shots')
os.makedirs(SHOTS, exist_ok=True)
DOUBLES = os.path.join(ROOT, 'tests', 'doubles')        # small stand-ins for callouts.js, voice.js and fields.js
MODULES = ('fields', 'callouts', 'voice')

# The checks never leave this machine: the browser may reach localhost and nothing else.
_args = ['--no-sandbox', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run',
         '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']
_exe = os.environ.get('HUD_CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
CHROME = dict(args=_args, **({'executable_path': _exe} if _exe else {}))       # no Chrome found: Playwright's own Chromium


class Server:
    """The real server.js on a test port, keeping its rooms in a temp file (never in data/rooms.json)."""
    def __init__(self):
        self.data = os.path.join(tempfile.mkdtemp(prefix='hud-test-'), 'rooms.json'); self.proc = None
    def start(self):
        self.proc = subprocess.Popen(['node', os.path.join(ROOT, 'server.js')], cwd=ROOT,
                                     env=dict(os.environ, PORT=str(PORT), HUD_DATA=self.data), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try: socket.create_connection(('127.0.0.1', PORT), timeout=0.2).close(); return self
            except OSError: time.sleep(0.05)
        raise RuntimeError('team server did not start on port %d (is something else using it?)' % PORT)
    def stop(self):
        if self.proc: self.proc.terminate(); self.proc.wait(timeout=5); self.proc = None


PORT2 = int(os.environ.get('HUD_TEST_PORT2', str(PORT + 1)))
class LeadServer:
    """tests/lead_server.js on a second port (HUD_TEST_PORT2, default HUD_TEST_PORT + 1): the v0.4 server's "one talker per
       room" in front of the real server.js, until the merged server arrives."""
    def __init__(self): self.proc = None; self.base = 'http://localhost:%d' % PORT2
    def start(self):
        self.proc = subprocess.Popen(['node', os.path.join(ROOT, 'tests', 'lead_server.js'), str(PORT2), str(PORT)], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try: socket.create_connection(('127.0.0.1', PORT2), timeout=0.2).close(); return self
            except OSError: time.sleep(0.05)
        raise RuntimeError('talker stand-in did not start on port %d' % PORT2)
    def stop(self):
        if self.proc: self.proc.terminate(); self.proc.wait(timeout=5); self.proc = None


# A fake compass: reports a steady orientation every 60 ms, like the glasses' sensor would.
ORI = """() => { window.__alpha = 0;
  if (!window.__oriTimer) window.__oriTimer = setInterval(function () {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha: window.__alpha, beta: 90, gamma: 0}));
  }, 60); }"""

# Lit pixels in the 40 px margin band, and the largest fully lit square anywhere (a filled area shows up as a big one).
PIXELS = """() => {
  const cv = document.getElementById('hud'), d = cv.getContext('2d').getImageData(0, 0, 600, 600).data;
  const lit = new Uint8Array(360000); let margin = 0, total = 0, worst = null;
  for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) {
    const i = (y * 600 + x) * 4, on = d[i] + d[i + 1] + d[i + 2] > 60;
    if (on) { lit[y * 600 + x] = 1; total++; if (x < 40 || x >= 560 || y < 40 || y >= 560) { margin++; worst = [x, y]; } }
  }
  const sq = new Uint16Array(360000); let big = 0;
  for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) {
    const k = y * 600 + x; if (!lit[k]) continue;
    const v = (x && y) ? 1 + Math.min(sq[k - 1], sq[k - 600], sq[k - 601]) : 1;
    sq[k] = v; if (v > big) big = v;
  }
  return { margin, worst, total, big };
}"""

# The same two measures for a picture of the whole page (the start screen is HTML, not the canvas).
_SHOT_PIXELS = """async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
  const c = document.createElement('canvas'); c.width = 600; c.height = 600;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, 600, 600);
  const d = g.getImageData(0, 0, 600, 600).data, lit = new Uint8Array(360000), sq = new Uint16Array(360000); let margin = 0, total = 0, big = 0;
  for (let y = 0; y < 600; y++) for (let x = 0; x < 600; x++) {
    const i = (y * 600 + x) * 4; if (d[i] + d[i + 1] + d[i + 2] <= 60) continue;
    const k = y * 600 + x; lit[k] = 1; total++; if (x < 40 || x >= 560 || y < 40 || y >= 560) margin++;
    const v = (x && y) ? 1 + Math.min(sq[k - 1], sq[k - 600], sq[k - 601]) : 1; sq[k] = v; if (v > big) big = v;
  }
  return { margin, total, big };
}"""
async def shot_pixels(pg):
    """Margin and largest solid block of what is on a 600 x 600 screen right now (canvas or HTML)."""
    png = await pg.screenshot(type='png')
    return await pg.evaluate(_SHOT_PIXELS, base64.b64encode(png).decode('ascii'))


# A microphone the checks can speak into. mode: ok = it listens; denied = the browser refuses it;
# broken = it fails every time it starts; none = this browser has no speech recognition at all.
#   __sr.say('snake fifty')   a final transcript        __sr.say('snake', false)   an interim one
#   __sr.drop('no-speech')    recognition ends by itself (as browsers do after a silence)
_FAKE_MIC = """(() => { const MODE = '%s';
  if (MODE === 'none') { try { delete window.SpeechRecognition; } catch (e) {} try { delete window.webkitSpeechRecognition; } catch (e) {}
    if (window.webkitSpeechRecognition || window.SpeechRecognition) { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; }
    window.__sr = null; return; }
  const S = { mode: MODE, starts: 0, stops: 0, live: null, made: 0, last: null };
  class FakeRecognition {
    constructor() { this.continuous = false; this.interimResults = true; this.lang = ''; this.maxAlternatives = 1; this._on = false; S.made++; S.last = this; }
    start() {
      if (this._on) throw new DOMException('recognition has already started', 'InvalidStateError');
      this._on = true; S.starts++;
      setTimeout(() => { if (!this._on) return;
        if (S.mode === 'denied' || S.mode === 'broken') { this._on = false; if (this.onerror) this.onerror({ error: S.mode === 'denied' ? 'not-allowed' : 'network' }); if (this.onend) this.onend({}); return; }
        S.live = this; if (this.onstart) this.onstart({}); }, 5);
    }
    stop() { this._end(); }
    abort() { this._end(); }
    _end() { if (!this._on) return; this._on = false; S.stops++; if (S.live === this) S.live = null; setTimeout(() => { if (this.onend) this.onend({}); }, 5); }
  }
  S.say = (text, final) => { const r = S.live; if (!r || !r.onresult) return false;
    const res = [{ transcript: text, confidence: 0.9 }]; res.isFinal = final !== false; r.onresult({ resultIndex: 0, results: [res] }); return true; };
  S.drop = (err) => { const r = S.live; if (!r) return false; r._on = false; S.live = null; if (err && r.onerror) r.onerror({ error: err }); if (r.onend) r.onend({}); return true; };
  window.SpeechRecognition = FakeRecognition; window.webkitSpeechRecognition = FakeRecognition; window.__sr = S;
})();"""

# A voice that makes no sound and writes down what it was asked to say (__tts.spoken). A line "lasts" 30 ms a letter.
# An empty line (the page unlocking speech inside a tap) is only counted (__tts.unlocks).
_FAKE_VOICE = """(() => { const synth = window.speechSynthesis; if (!synth) return;
  const T = { spoken: [], cancels: 0, busy: false, unlocks: 0 }; let timer = 0;
  synth.speak = function (u) { if (!String(u.text).trim()) { T.unlocks++; return; }      // an empty line: the page unlocking speech from a tap
    T.spoken.push(String(u.text)); T.busy = true; clearTimeout(timer);
    try { if (u.onstart) u.onstart({}); } catch (e) {}
    timer = setTimeout(() => { T.busy = false; try { if (u.onend) u.onend({}); } catch (e) {} }, 200 + 30 * String(u.text).length); };
  synth.cancel = function () { T.cancels++; T.busy = false; clearTimeout(timer); };
  try { Object.defineProperty(synth, 'speaking', { get: () => T.busy, configurable: true }); Object.defineProperty(synth, 'pending', { get: () => false, configurable: true }); } catch (e) {}
  window.__tts = T;
})();"""

# Everything the page POSTs is written down (__posts, with the server's answer code), so a check can see exactly what
# the HUD sent to the server. The talker's "I am here" every 2 s ({lead: ...} alone) goes to __beats instead.
_POSTS = """(() => { const f = window.fetch; window.__posts = []; window.__beats = []; window.__fetch = f.bind(window);
  window.fetch = function (url, o) { let rec = null; if (o && o.method === 'POST') { try { rec = { url: String(url), body: JSON.parse(o.body), status: 0, at: Date.now() };
      (rec.body && rec.body.lead && Object.keys(rec.body).length === 1 ? window.__beats : window.__posts).push(rec); } catch (e) {} }
    const p = f.apply(this, arguments); if (rec) p.then(r => { rec.status = r.status; }, () => { rec.status = -1; }); return p; };
})();"""

# A clock the checks can push forward: __clock.add += 100 moves the page's Date.now() by 100 ms at once.
CLOCK = "(() => { const real = Date.now.bind(Date); window.__clock = { add: 0 }; Date.now = () => real() + window.__clock.add; })();"

# Console noise that is not a fault of the page under test.
_NOISE = ('status of 400',)          # a team server from before v0.4 refuses {call: ...}; the lens has already applied the callout itself


async def lens_context(browser, width=600, height=600, mic='ok', modules='doubles', missing=(), sign=1, touch=False, init=None):
    """A browser context for the lens.
       modules: 'doubles' = the stand-ins in tests/doubles (the default: every check is the same whatever the real
                modules say), 'repo' = whatever public/ holds.   missing: module names that fail to load (404)."""
    kw = dict(viewport={'width': width, 'height': height})
    if touch: kw.update(has_touch=True, is_mobile=True, device_scale_factor=3)
    ctx = await browser.new_context(**kw)
    if sign: await ctx.add_init_script("try { localStorage.setItem('shud.sign', '%d'); } catch (e) {}" % sign)
    await ctx.add_init_script(_FAKE_MIC % mic)
    await ctx.add_init_script(_FAKE_VOICE)
    await ctx.add_init_script(_POSTS)
    for extra in ([init] if isinstance(init, str) else (init or [])): await ctx.add_init_script(extra)
    def serve(name):
        async def handler(route): await route.fulfill(path=os.path.join(DOUBLES, name + '.js'), content_type='text/javascript; charset=utf-8')
        return handler
    async def gone(route): await route.fulfill(status=404, content_type='text/plain', body='not found')
    for name in MODULES:
        if name in missing: await ctx.route('**/' + name + '.js', gone)
        elif modules == 'doubles': await ctx.route('**/' + name + '.js', serve(name))
    return ctx


def watch(pg, errors, tag, quiet=()):
    """Collect page errors and console errors. quiet: extra texts to ignore (a module made to fail on purpose)."""
    def on_console(m):
        if m.type != 'error': return
        where = (m.location or {}).get('url', '')
        text = m.text + ' @ ' + where
        if any(x in text for x in _NOISE + tuple(quiet)): return
        if 'status of 404' in m.text and where.split('?')[0].endswith('/time'): return     # a server before v0.4 has no /time: the lens times another request
        errors.append(tag + ' console.error ' + text)
    pg.on('pageerror', lambda e: errors.append(tag + ' PAGEERROR ' + str(e)))
    pg.on('console', on_console)


async def hud_page(browser, url, errors, quiet=(), **kw):
    """A page showing the HUD's start screen (600 x 600 unless told otherwise). Keyword arguments: see lens_context."""
    ctx = await lens_context(browser, **kw)
    pg = await ctx.new_page()
    watch(pg, errors, url, quiet)
    await pg.goto(BASE + url)
    await pg.wait_for_selector('#goDemo')
    return pg


async def start(pg, button='#goDemo', compass=True):
    """Tap a start-screen button. The full-field view needs nothing more. In the parked ring view (?view=ring) the
       map still has to be aligned: with a compass, the one-tap alignment (the saved calibration path)."""
    ring = '?view=ring' in pg.url or '&view=ring' in pg.url
    await pg.click(button)
    if not ring: await pg.wait_for_timeout(350); return
    if compass:
        await pg.evaluate(ORI); await pg.wait_for_timeout(350)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1800)      # let the HEADING ALIGNED message pass
    else:
        await pg.wait_for_timeout(2600 + 1700)                                  # the no-compass notice shows, then passes
