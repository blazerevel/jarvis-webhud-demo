"""Shared helpers for the Speedball HUD checks: a throw-away team server, a browser, a fake compass."""
import os, socket, subprocess, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('HUD_TEST_PORT', '3124'))
BASE = 'http://localhost:%d' % PORT
SHOTS = os.environ.get('HUD_TEST_SHOTS') or os.path.join(tempfile.gettempdir(), 'hud-test-shots')
os.makedirs(SHOTS, exist_ok=True)

_args = ['--no-sandbox', '--disable-background-networking', '--disable-sync', '--no-first-run']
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


async def hud_page(browser, url, errors, sign=1):
    """A 600 x 600 page (the lens). sign=1 pre-loads a saved compass calibration, so one tap aligns it."""
    ctx = await browser.new_context(viewport={'width': 600, 'height': 600})
    if sign: await ctx.add_init_script("try { localStorage.setItem('shud.sign', '%d'); } catch (e) {}" % sign)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(url + ' PAGEERROR ' + str(e)))
    pg.on('console', lambda m: errors.append(url + ' console.' + m.type + ' ' + m.text) if m.type == 'error' else None)
    await pg.goto(BASE + url)
    return pg


async def start(pg, button, compass=True):
    """Press Start or Demo; with a compass, do the one-tap alignment (the saved calibration path)."""
    await pg.click(button)
    if compass:
        await pg.evaluate(ORI); await pg.wait_for_timeout(350)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1800)      # let the HEADING ALIGNED message pass
    else:
        await pg.wait_for_timeout(2600 + 1700)                                  # the no-compass notice shows, then passes


def ring_view_default(browser):
    """The suites were written for the ring view: make every new page start there (the HUD itself opens on the full field)."""
    make = browser.new_context
    async def new_context(*a, **k):
        ctx = await make(*a, **k)
        await ctx.add_init_script("try { if (!sessionStorage.getItem('t.keep')) localStorage.setItem('shud.view', 'tac'); } catch (e) {}")
        return ctx
    browser.new_context = new_context
    return browser
