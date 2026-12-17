"""Speedball HUD v0.4: a spoken callout going through the team server, with REAL pages in a real browser.

   python3 tests/test_callouts_server.py
   One page is the real spotter page (taps, Undo, UAV, New point). The other is the real HUD page with public/callouts.js
   loaded into it: the callout is parsed there and posted the way the glasses will post it
   (POST /state {call: {at, events}}, at = when it was heard, on the server's clock). The HUD page does not listen to a
   microphone yet; the words are typed text.
   The last part puts the spotter page behind a slow link (150 ms each way, as on mobile data) and posts callouts at the
   same moment as its taps: what the glasses said must never be wiped by a spotter push drawn before it arrived.

   Starts its own team server on a test port (HUD_TEST_PORT, default 3124). Needs Node 18+, Python 3 and Playwright.
   HUD_SERVER_FILE=/some/dir/server.js runs another copy of the server, with its own public/ folder beside it
   (tests/planted_callouts.js uses this to serve a planted copy of the spotter page; nothing in this folder is touched).
   The HTTP-level checks (malformed events, clocks, leads, restart) are in tests/test_callouts_server.js."""
import asyncio, json, os, socket, subprocess, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from reprolib import BASE, CHROME, PORT, ROOT, Server, DelayProxy, hud_page, start, ring_view_default, spot_xy

SERVER_FILE = os.environ.get('HUD_SERVER_FILE') or os.path.join(ROOT, 'server.js')
results = []
def check(name, ok, detail=''):
    results.append(('PASS' if ok else 'FAIL') + '  ' + name + ('  ' + str(detail)[:300] if detail != '' and not ok else ''))

class TeamServer(Server):
    """hudlib's throw-away server, but running SERVER_FILE (the real server.js unless told otherwise)."""
    def start(self):
        self.proc = subprocess.Popen(['node', SERVER_FILE], cwd=ROOT, env=dict(os.environ, PORT=str(PORT), HUD_DATA=self.data),
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try: socket.create_connection(('127.0.0.1', PORT), timeout=0.2).close(); return self
            except OSError: time.sleep(0.05)
        raise RuntimeError('team server did not start on port %d (is something else using it?)' % PORT)

def room_state(room):
    with urllib.request.urlopen(BASE + '/state?room=' + room) as r: return json.loads(r.read().decode())
def post(room, body):
    rq = urllib.request.Request(BASE + '/state?room=' + room, data=json.dumps(body).encode(), headers={'content-type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(rq, timeout=5) as r: return r.status, r.read().decode()
    except urllib.error.HTTPError as e: return e.code, ''

# What the glasses will do with a callout: parse it with the page's own field, post the events with the time it was heard.
SAY = """async (a) => {
  const got = (await fetch('state?room=' + a.room, { cache: 'no-store' }).then(r => r.json())).state;
  const heard = Date.now(), r = CALLOUTS.parse(a.text, { F: FIELD, state: got, now: heard });
  if (r.kind !== 'event') return { kind: r.kind, status: 0 };
  const res = await fetch('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ call: { at: heard, events: r.events } }) });
  return { kind: r.kind, status: res.status, say: r.say, show: r.show, events: r.events };
}"""
UNDO = "(room) => fetch('state?room=' + room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ call: { undo: true } }) }).then(r => r.json())"
DBG = "() => { const d = __hud().dbg || {}; return { e: d.enemies, m: d.mates, count: d.count, spotter: d.spotter, status: d.status, msg: d.msg, noSignal: d.noSignal }; }"
def F_at(name):
    """A bunker's position on the template field (what every room here plays)."""
    return FIELD_SPOTS[name]
FIELD_SPOTS = {}

async def spotter_page(browser, room, errors, init=None, base=None):
    ctx = await browser.new_context(viewport={'width': 420, 'height': 900})
    if init: await ctx.add_init_script(init)
    sp = await ctx.new_page()
    sp.on('pageerror', lambda e: errors.append('spotter PAGEERROR ' + str(e)))
    sp.on('console', lambda m: errors.append('spotter console.' + m.type + ' ' + m.text) if m.type == 'error' else None)
    await sp.goto((base or BASE) + '/spotter?room=' + room); await sp.wait_for_timeout(900)
    for _ in range(40):                                             # the page takes no tap until it has the server's clock
        if await sp.evaluate("!document.body.classList.contains('wait')"): break
        await sp.wait_for_timeout(100)
    return sp

async def tap(sp, x, y):
    """A real click on the spotter's map at field feet (x, y)."""
    await sp.mouse.click(*(await spot_xy(sp, x, y)))

async def after(action, room):
    """Do something that changes the room (a tap, a button), wait until the server has it, then give both pages a moment to get it."""
    before = (room_state(room)['state'] or {}).get('updatedAt')
    await action
    for _ in range(100):
        if (room_state(room)['state'] or {}).get('updatedAt') != before: break
        await asyncio.sleep(0.05)
    await asyncio.sleep(0.45)

def marks(st, **want):
    return [p for p in ((st or {}).get('players') or []) if all(p.get(k) == v for k, v in want.items())]
def call_events(*names, extra=None):
    out = [{'t': 'enemy', 'spot': n, 'x': F_at(n)[0], 'y': F_at(n)[1]} for n in names]
    return out + (extra or [])

async def main():
    async with async_playwright() as p:
        b = ring_view_default(await p.chromium.launch(**CHROME))
        errors = []

        # ---------- 1. the module in a real browser, beside the field model ----------
        hud = await hud_page(b, '/hud?room=cp1', errors)
        await hud.add_script_tag(url=BASE + '/callouts.js')
        shape = await hud.evaluate("() => ({ fns: ['parse', 'apply', 'track', 'answer', 'vocabulary'].map(k => typeof CALLOUTS[k]), field: !!FIELD.SPOTS.length })")
        check('public/callouts.js loads with <script src> beside field.js in a real browser (window.CALLOUTS)', shape['fns'] == ['function'] * 5 and shape['field'], shape)
        for s in await hud.evaluate("() => FIELD.SPOTS.map(s => [s.name, s.x, s.y])"): FIELD_SPOTS[s[0]] = (s[1], s[2])
        r = await hud.evaluate("() => CALLOUTS.parse('pinned from snake fifty and their D1', { F: FIELD, state: null, now: Date.now() })")
        check('... and parses with the page\'s own FIELD', r['kind'] == 'event' and [e['spot'] for e in r['events']] == ['their S50', 'their D1'] and r['say'] == 'Their snake fifty and their dorito one, shooting at you.', r)
        a = await hud.evaluate("() => { const st = { alive: { us: 5, them: 3 }, players: [{ id: 'e1', team: 'them', x: -51.4, y: -5, spot: 'their S50', seenAt: Date.now() - 4000 }] }; return CALLOUTS.answer('who', { F: FIELD, state: st, now: Date.now(), track: CALLOUTS.track(null, st, Date.now()) }); }")
        check('... and answers there: "' + a['say'] + '"', a['say'] == 'They have three. Their snake fifty, four seconds ago. No eyes on the other two.' and a['show'] == '3 LEFT \u00b7 THEIR S50', a)
        echo = await hud.evaluate("() => ['Their snake fifty down, copy that.', 'Their snake fifty and their dorito one, shooting at you.', 'They have three. Their snake fifty, four seconds ago.'].map(t => CALLOUTS.parse(t, { F: FIELD, state: null, now: Date.now() }).kind)")
        check('... and Jarvis\' own lines read back as nothing there too', echo == ['none', 'none', 'none'], echo)

        # ---------- 2. a callout with no spotter anywhere (he plays alone) ----------
        await start(hud, '#goLive')
        await hud.add_script_tag(url=BASE + '/callouts.js')       # (Start does not reload the page; this is a no-op guard)
        r = await hud.evaluate(SAY, dict(room='cp1', text='snake fifty'))
        check('the HUD page says "snake fifty": parsed in the page, posted, the server replies 204', r['kind'] == 'event' and r['status'] == 204 and r['show'] == 'ENEMY \u00b7 THEIR S50', r)
        await hud.wait_for_timeout(500)
        d = await hud.evaluate(DBG); g = room_state('cp1')
        check('the enemy is on the lens, pushed back over the live link', len(d['e']) == 1 and d['noSignal'] is False, d)
        check('the mark on the server is a spoken one (src "call", id "c...")', len(g['state']['players']) == 1 and g['state']['players'][0]['src'] == 'call' and g['state']['players'][0]['id'].startswith('c'), g['state'])
        check('a callout is not a spotter: spotterAt stays 0 and the lens does not claim a spotter', g['spotterAt'] == 0 and d['spotter'] is False and d['count'] is None, (g['spotterAt'], d))

        # ---------- 3. the spotter page joins: it adopts the callout, and its own taps keep it ----------
        sp = await spotter_page(b, 'cp1', errors)
        g0 = room_state('cp1'); call_id = g0['state']['players'][0]['id']
        await sp.click('[data-tool="enemy"]'); await after(tap(sp, 40, -55.5), 'cp1')
        g = room_state('cp1'); st = g['state']
        check('the spotter taps another enemy (it pushes its WHOLE state): the spoken mark is still there, same id, still "call"',
              len(st['players']) == 2 and marks(st, id=call_id, src='call', spot='their S50') != [], st['players'])
        check('the spotter\'s own mark says so (src "spot"), and now there is a spotter', marks(st, spot='their D1', src='spot') != [] and g['spotterAt'] > 0, st['players'])
        check('its push carries which state it was drawn from (updatedAt) and its page id and post number (by, seq)',
              isinstance(st.get('by'), str) and isinstance(st.get('seq'), int) and st['seq'] >= 1, {k: st.get(k) for k in ('by', 'seq')})
        d = await hud.evaluate(DBG)
        check('both enemies are on the lens', len(d['e']) == 2 and d['spotter'] is True, d)
        drawn = await sp.evaluate("""() => { const c = document.getElementById('map'); return !!c && c.width > 0; }""")
        check('the spotter page draws its map', drawn)
        await after(tap(sp, -51.4, -5), 'cp1')
        st = room_state('cp1')['state']
        check('the spotter re-spots the called enemy: the same mark (id kept), and its source is now the newest one, "spot"', len(st['players']) == 2 and marks(st, id=call_id, src='spot') != [], st['players'])
        r = await hud.evaluate(SAY, dict(room='cp1', text='snake fifty is pinned')); await hud.wait_for_timeout(400)
        st = room_state('cp1')['state']; m = marks(st, id=call_id)
        check('called again ("snake fifty is pinned"): the same mark, source back to "call", pinnedAt set', r['status'] == 204 and len(st['players']) == 2 and m and m[0]['src'] == 'call' and m[0].get('pinnedAt') == m[0]['seenAt'], st['players'])

        # ---------- 4. the race: the spotter's tap leaves the phone before the callout reaches it, and lands after ----------
        gate = asyncio.Event(); held = []
        async def hold_state_posts(route, request):
            if request.method == 'POST' and '"state"' in (request.post_data or ''):
                held.append(request.post_data); await gate.wait()
            await route.continue_()
        await sp.route('**/state?room=cp1', hold_state_posts)
        await tap(sp, 46, -35.5)                                   # the spotter's tap: its push is now on its way (held)
        for _ in range(40):
            if held: break
            await sp.wait_for_timeout(50)
        r = await hud.evaluate(SAY, dict(room='cp1', text='got one, their home is out and one at their cake'))
        await hud.wait_for_timeout(400)
        before_release = room_state('cp1')['state']
        gate.set(); await sp.wait_for_timeout(600)                 # the stale push lands
        await sp.unroute('**/state?room=cp1')
        st = room_state('cp1')['state']
        base_rev = json.loads(held[0])['state'].get('updatedAt') if held else None
        check('(setup) the spotter\'s push was drawn from an older state than the callout produced', bool(held) and base_rev is not None and base_rev < before_release['updatedAt'] and r['status'] == 204, (len(held), base_rev))
        check('the stale push does not wipe the callout: the called enemy at their cake is there, the X at their home is there',
              marks(st, spot='their CAKE', src='call') != [] and [q for q in marks(st, spot='their HOME') if q.get('out')] != [], [(q['spot'], q.get('src'), q.get('out')) for q in st['players']])
        check('... the count the callout lowered is still lowered (5 v 3)', st['alive'] == {'us': 5, 'them': 3}, st['alive'])
        check('... and the spotter\'s own tap is in too', marks(st, spot='their D2', src='spot') != [], [q['spot'] for q in st['players']])
        await hud.wait_for_timeout(300); d = await hud.evaluate(DBG)
        check('the lens shows the same picture (head count 5 v 3, the enemies drawn, never more than 4)', d['count'] == '5v3' and 3 <= len(d['e']) <= 4, d)

        # ---------- 5. the spotter's Undo button after a callout ----------
        await sp.wait_for_timeout(300)
        await after(tap(sp, 16, -45), 'cp1')                     # a mis-tap at their MT (the page keeps the picture from before it)
        r = await hud.evaluate(SAY, dict(room='cp1', text="I'm in D2 and one down")); await hud.wait_for_timeout(500)
        st1 = room_state('cp1')['state']
        await after(sp.click('#undo'), 'cp1')
        st = room_state('cp1')['state']
        check('(setup) the mis-tap and the callout both landed', marks(st1, spot='their MT') != [] and st1['alive']['them'] == 2 and (st1.get('me') or {}).get('spot') == 'D2', (st1['alive'], st1.get('me')))
        check('the spotter presses Undo: its mis-tap is gone', marks(st, spot='their MT') == [], [q['spot'] for q in st['players']])
        check('... but what was CALLED since that tap is not undone with it: still 5 v 2, still me at D2', st['alive'] == {'us': 5, 'them': 2} and (st.get('me') or {}).get('spot') == 'D2', (st['alive'], st.get('me')))

        # ---------- 6. "Jarvis, scratch that" with the spotter page open ----------
        r = await hud.evaluate(SAY, dict(room='cp1', text='one at their dorito corner')); await hud.wait_for_timeout(500)
        n1 = len(room_state('cp1')['state']['players'])
        u = await hud.evaluate(UNDO, 'cp1'); await hud.wait_for_timeout(500)
        st = room_state('cp1')['state']
        check('a callout, then undo from the glasses: the mark is gone again', u == {'undone': True} and marks(st, spot='their DC') == [] and len(st['players']) == n1 - 1, (u, [q['spot'] for q in st['players']]))
        await after(tap(sp, 0, -62.5 + 4), 'cp1')                 # the spotter taps on: its picture no longer has the scratched mark
        st = room_state('cp1')['state']
        check('... and it stays gone when the spotter page pushes next', marks(st, spot='their DC') == [], [q['spot'] for q in st['players']])

        # ---------- 7. side-level guesses, UAV and New point next to the spotter page ----------
        await after(tap(sp, 40, -55.5), 'cp1')                    # the spotter (re)spots their D1
        n0 = len(room_state('cp1')['state']['players'])
        r = await hud.evaluate(SAY, dict(room='cp1', text='one on the dorito side')); await hud.wait_for_timeout(500)
        st = room_state('cp1')['state']
        check('"one on the dorito side" while an enemy is marked on that side refreshes HIM: no extra mark, nothing guessed', r['status'] == 204 and len(st['players']) == n0 and marks(st, approx=True) == [], [(q['spot'], q.get('approx')) for q in st['players']])
        await after(sp.click('#reset'), 'cp1')
        st = room_state('cp1')['state']
        check('the spotter presses New point: everything is wiped, spoken marks included (as before)', st['players'] == [] and st['alive'] == {'us': 5, 'them': 5}, st)
        u = await hud.evaluate(UNDO, 'cp1')
        check('... and "Jarvis, scratch that" cannot reach back into the last point', u == {'undone': False}, u)
        for text in ['one in the snake', 'one on the dorito side', 'their home']:
            r = await hud.evaluate(SAY, dict(room='cp1', text=text)); await hud.wait_for_timeout(350)
        await hud.wait_for_timeout(300)
        st0 = room_state('cp1')['state']; guesses = sorted(marks(st0, approx=True), key=lambda q: q['spot']); exact = marks(st0, spot='their HOME')
        check('(setup) two side-level guesses (their dorito side, their snake side) and one exact spoken mark', [q['spot'] for q in guesses] == ['their D2', 'their S2'] and len(exact) == 1 and len(st0['players']) == 3, st0['players'])
        await sp.wait_for_timeout(1200); await after(sp.click('#uav'), 'cp1')
        st = room_state('cp1')['state']; e2 = marks(st, id=exact[0]['id']) if exact else []
        g2 = [marks(st, id=q['id']) for q in guesses]
        check('the spotter presses UAV: the exact mark is re-seen (newer, source "spot")', bool(e2) and e2[0]['seenAt'] > exact[0]['seenAt'] and e2[0]['src'] == 'spot', e2)
        check('... a guess is NOT confirmed by a sweep: both still guesses, still "call", no newer',
              len(g2) == 2 and all(x and x[0].get('approx') is True and x[0]['src'] == 'call' and abs(x[0]['seenAt'] - q['seenAt']) < 50 for x, q in zip(g2, guesses)), g2)
        await sp.click('[data-tool="enemy"]'); await after(tap(sp, -51.4, -15), 'cp1')
        st = room_state('cp1')['state']; m = marks(st, spot='their S2')
        check('the spotter taps the snake guess where it stands (their S2): the same mark, now seen there - exact, source "spot"',
              len(m) == 1 and len(guesses) == 2 and m[0]['id'] == guesses[1]['id'] and m[0]['src'] == 'spot' and 'approx' not in m[0] and len(st['players']) == 3, st['players'])
        await after(tap(sp, 42, -19.5), 'cp1')
        st = room_state('cp1')['state']
        check('the spotter marks the dorito player where he really is (their D3): the guess gives way, still one mark for that enemy',
              marks(st, approx=True) == [] and len(marks(st, spot='their D3')) == 1 and marks(st, spot='their D2') == [] and len(st['players']) == 3, [(q['spot'], q.get('approx')) for q in st['players']])
        # a sighting that has already left the lens (12 s old) is not brought back by a sweep
        now = room_state('cp1')['serverNow']; old = st['players'][0]
        post('cp1', {'state': {'alive': {'us': 5, 'them': 5}, 'players': [dict(old, seenAt=now - 12000, src='spot')]}})
        await sp.wait_for_timeout(700); await after(sp.click('#uav'), 'cp1')
        st = room_state('cp1')['state']; m = marks(st, id=old['id'])
        check('UAV does not bring back a sighting that is already off the lens (12 s old): its time is unchanged', len(m) == 1 and abs(m[0]['seenAt'] - (now - 12000)) < 5, m)
        await sp.context.close()

        # ---------- 8. a spotter phone whose clock is an hour off ----------
        hud2 = await hud_page(b, '/hud?room=cp2', errors); await hud2.add_script_tag(url=BASE + '/callouts.js')
        sp2 = await spotter_page(b, 'cp2', errors, init="(() => { const real = Date.now.bind(Date); Date.now = () => real() - 3600000; })();")
        r = await hud2.evaluate(SAY, dict(room='cp2', text='we have snake fifty pinned')); await hud2.wait_for_timeout(600)
        m0 = room_state('cp2')['state']['players'][0]
        await sp2.click('[data-tool="enemy"]'); await after(tap(sp2, 40, -55.5), 'cp2')
        g = room_state('cp2'); own = marks(g['state'], spot='their D1')
        check('its own tap is dated on the SERVER clock: seen now, not an hour ago', len(own) == 1 and abs(own[0]['seenAt'] - g['serverNow']) < 2500, (own, g['serverNow']))
        await after(tap(sp2, 46, -35.5), 'cp2')
        st = room_state('cp2')['state']; m1 = marks(st, id=m0['id'])
        check('(setup) a pinned spoken mark, then two pushes from a spotter page whose clock is one hour behind', r['status'] == 204 and len(st['players']) == 3 and m1, st['players'])
        check('seenAt of the spoken mark comes through both pushes unchanged', m1 and m1[0]['seenAt'] == m0['seenAt'], (m0['seenAt'], m1 and m1[0]['seenAt']))
        check('pinnedAt comes through unchanged too', m1 and m1[0]['pinnedAt'] == m0['pinnedAt'], (m0['pinnedAt'], m1 and m1[0].get('pinnedAt')))
        await sp2.context.close(); await hud2.context.close(); await hud.context.close()

        # ---------- 9. a slow link (150 ms each way): callouts and spotter taps at the same moment ----------
        proxy = await DelayProxy(0.15, 0.15).start()
        try:
            # D: a room where nothing was posted yet; the spotter page has never been sent a state when it taps
            spd = await spotter_page(b, 'cpD', errors, base=proxy.base()); await spd.click('[data-tool="enemy"]')
            post('cpD', {'call': {'events': call_events('their S50', extra=[{'t': 'me', 'spot': 'D2', 'x': F_at('D2')[0], 'y': F_at('D2')[1]}])}})
            await tap(spd, 40, -55.5); await spd.wait_for_timeout(1500)
            st = room_state('cpD')['state']
            check('slow link, empty room: the glasses call "snake fifty" and "I\'m in D2" while the spotter taps their D1 (it had no state yet): all three are kept',
                  marks(st, spot='their S50', src='call') != [] and marks(st, spot='their D1', src='spot') != [] and (st.get('me') or {}).get('spot') == 'D2', st)
            await spd.context.close()
            # B: a room in play; the callout and the tap cross on the way
            spb = await spotter_page(b, 'cpB', errors, base=proxy.base()); await spb.click('[data-tool="enemy"]')
            await tap(spb, 40, -55.5); await spb.wait_for_timeout(1200)
            post('cpB', {'call': {'events': call_events('their HOME', extra=[{'t': 'out', 'team': 'them', 'spot': None}])}})
            await tap(spb, 16, -45); await spb.wait_for_timeout(1500)
            st = room_state('cpB')['state']
            check('slow link, a room in play: "their home" and "one down" said while the spotter taps their MT: the spoken mark, the lower count and both taps are kept',
                  marks(st, spot='their HOME', src='call') != [] and marks(st, spot='their MT') != [] and marks(st, spot='their D1') != [] and (st.get('alive') or {}).get('them') == 4, st)
            # A: the spotter's Undo after a callout it HAS seen
            await tap(spb, -18, -38.7); await spb.wait_for_timeout(1200)                  # a tap at their CAKE, then the echo
            post('cpB', {'call': {'events': [{'t': 'out', 'team': 'them', 'spot': None}, {'t': 'me', 'spot': 'D1', 'x': F_at('D1')[0], 'y': F_at('D1')[1]}]}})
            await spb.wait_for_timeout(900)
            await spb.click('#undo'); await spb.wait_for_timeout(1500)
            st = room_state('cpB')['state']
            check('slow link: the spotter presses Undo (for its cake tap) after a callout: the cake goes, the callout\'s count and "I\'m in D1" stay',
                  marks(st, spot='their CAKE') == [] and (st.get('alive') or {}).get('them') == 3 and (st.get('me') or {}).get('spot') == 'D1', st)
            # "scratch that" while a spotter push drawn before the scratched callout is still on its way
            post('cpB', {'call': {'events': call_events('their DC')}})
            await tap(spb, 24, -13.1)                                                     # its push leaves now, drawn before DC is scratched
            st0, body = post('cpB', {'call': {'undo': True}})
            await spb.wait_for_timeout(1500)
            st = room_state('cpB')['state']
            check('slow link: "scratch that" while a spotter push from before it is on the way: the scratched mark stays scratched, the tap lands',
                  body and json.loads(body) == {'undone': True} and marks(st, spot='their DC') == [] and marks(st, spot='their TREE') != [], (body, [q['spot'] for q in st['players']]))
            await spb.context.close()
            # fast taps: five enemies tapped 200 ms apart on a 300 ms round trip
            spf = await spotter_page(b, 'cpF', errors, base=proxy.base()); await spf.click('[data-tool="enemy"]')
            for (x, y) in [(-51.5, -15), (16, -44.5), (41, -54.5), (-36, -52), (0, -58)]:
                await tap(spf, x, y); await spf.wait_for_timeout(200)
            await spf.wait_for_timeout(2000)
            st = room_state('cpF')['state']
            check('slow link: five enemies tapped 200 ms apart all reach the server (no echo of an older post wipes a newer tap)', len(st['players']) == 5, [q['spot'] for q in st['players']])
            await spf.context.close()
        finally:
            await proxy.stop()

        real = [e for e in errors if 'ERR_CONNECTION_REFUSED' not in e]
        check('no page errors on any page', not real, real[:3])
        await b.close()
    print('\n'.join(results))
    ok = sum(r.startswith('PASS') for r in results)
    print('\nTOTAL %d / %d' % (ok, len(results)))
    return ok == len(results)

srv = TeamServer().start()
try: passed = asyncio.run(main())
finally: srv.stop()
sys.exit(0 if passed else 1)
