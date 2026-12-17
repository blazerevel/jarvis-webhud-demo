"""Helpers for the reviewer's repro scripts (tests/repro_*.py), copied from the REVIEW agent's tests and brought to the v0.4
   page (field buttons instead of Start, the full field by default, ?view=ring for the parked ring view).
   Uses hudlib (HUD_TEST_PORT, default 3124).

   DelayProxy: a TCP proxy in front of the real server that holds every byte back for a fixed time in each direction.
   A page opened through it sees the server the way a phone on a mobile network does (latency), which localhost never shows."""
import asyncio, json, os, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hudlib import *          # ROOT, PORT, BASE, CHROME, Server, ORI, PIXELS, hud_page, start (its browser reaches localhost only)

results = []
def check(name, ok, detail=''):
    results.append(bool(ok))
    print(('PASS  ' if ok else 'FAIL  ') + name + ('  ' + str(detail)[:400] if detail != '' else ''), flush=True)
def done():
    bad = results.count(False)
    print('\n%d / %d passed%s' % (len(results) - bad, len(results), '   (a FAIL here is the bug this script demonstrates)' if bad else ''))
    return 1 if bad else 0


class DelayProxy:
    """127.0.0.1:<free port>  ->  127.0.0.1:PORT, delaying client->server by `up` seconds and server->client by `down`."""
    def __init__(self, up=0.15, down=0.15, upstream=PORT):
        self.up, self.down, self.upstream, self.server, self.port = up, down, upstream, None, None
    async def start(self):
        self.server = await asyncio.start_server(self._client, '127.0.0.1', 0)
        self.port = self.server.sockets[0].getsockname()[1]
        return self
    def base(self): return 'http://localhost:%d' % self.port
    async def stop(self):
        self.server.close()
    async def _client(self, r, w):
        try: ur, uw = await asyncio.open_connection('127.0.0.1', self.upstream)
        except OSError: w.close(); return
        async def pipe(src, dst, delay_of):
            q = asyncio.Queue()
            async def reader():
                try:
                    while True:
                        data = await src.read(65536)
                        await q.put((time.monotonic() + delay_of(), data))
                        if not data: break
                except Exception: await q.put((time.monotonic(), b''))
            async def writer():
                while True:
                    due, data = await q.get()
                    wait = due - time.monotonic()
                    if wait > 0: await asyncio.sleep(wait)
                    if not data: break
                    try: dst.write(data); await dst.drain()
                    except Exception: break
                try: dst.close()
                except Exception: pass
            await asyncio.gather(reader(), writer())
        await asyncio.gather(pipe(r, uw, lambda: self.up), pipe(ur, w, lambda: self.down), return_exceptions=True)


def get_state(room, base=BASE):
    with urllib.request.urlopen(base + '/state?room=' + room, timeout=5) as r: return json.loads(r.read().decode())
def post(room, body, path='state', base=BASE):
    rq = urllib.request.Request(base + '/' + path + '?room=' + room, data=json.dumps(body).encode(), headers={'content-type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(rq, timeout=5) as r: return r.status
    except urllib.error.HTTPError as e: return e.code

async def spot_xy(page, x, y):
    """Screen position of field point (x, y) feet on the spotter's (or the editor's) map."""
    g = await page.evaluate("(() => { const b = document.getElementById('map').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, W: FIELD.WIDTH, L: FIELD.LENGTH }; })()")
    sc = (g['w'] - 44) / g['W']
    return (g['l'] + 22 + (x + g['W'] / 2) * sc, g['t'] + 22 + (y + g['L'] / 2) * sc)

DBG = "() => { const d = __hud().dbg || {}; return { noSignal: d.noSignal, count: d.count, status: d.statusNow, msg: d.msg, you: d.you, time: d.time, e: d.enemies, m: d.mates, rim: d.rim, hidden: d.hidden, error: d.error || null, words: (d.words || []).map(w => [w.role, w.t]), ages: (d.words || []).filter(w => w.role === 'age').map(w => w.t), marks: (d.marks || []).map(m => [m.id, m.kind, m.x, m.y]) }; }"

# Records everything the page asks the speech engine to say (headless Chrome has the API but no voice).
SPEECH_SPY = """(() => { window.__said = [];
  try { const s = window.speechSynthesis, o = s.speak.bind(s); s.speak = function (u) { window.__said.push([Date.now(), u.text]); try { return o(u); } catch (e) {} }; } catch (e) {} })();"""
