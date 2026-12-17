"""Pictures of the lens in its main states, for looking at (not a check).

   python3 tests/shots.py [folder] [--doubles]
   default folder: HUD_TEST_SHOTS, or the system temp folder. The suite's own server on HUD_TEST_PORT.
   By default the page uses the modules in public/ (callouts.js, voice.js, fields.js): run it from a tree that holds
   the real ones to see Maui and Sunol as mapped. --doubles uses the stand-ins of tests/doubles instead.
   Lens pictures are 600 x 600, exactly what the glasses get; the phone picture is 390 x 844 at double density.
   A CAPTIONS.txt with one line for each picture is written next to them."""
import asyncio, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from hudlib import *

args = [a for a in sys.argv[1:] if not a.startswith('--')]
OUT = args[0] if args else SHOTS
MODS = 'doubles' if '--doubles' in sys.argv else 'repo'
os.makedirs(OUT, exist_ok=True)
POST = "(a) => (window.__fetch || fetch)('state?room=' + a.room, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ sentAt: Date.now() }, a.body)) }).then(r => r.status)"
# A point in progress on whatever field is loaded: you, two teammates (one seen now, one 3 s ago), two enemies (one seen
# now, one 4 s ago) and one out. Every place is a bunker of this field, picked by its name.
GAME = """(o) => { const t = __hud.now(), S = (n) => FIELD.SPOTS.filter(s => s.name === n)[0] || FIELD.SPOTS[0];
  const at = (n) => { const s = S(n); return { x: s.x, y: s.y, spot: s.name }; };
  const P = [Object.assign({ id: 't1', team: 'us', seenAt: t + 600000 }, at(o.mate1)), Object.assign({ id: 't2', team: 'us', seenAt: t - 3200 }, at(o.mate2)),
    Object.assign({ id: 'e1', team: 'them', seenAt: t + 600000 }, at(o.seen)), Object.assign({ id: 'e2', team: 'them', seenAt: t - 4300 }, at(o.last)),
    Object.assign({ id: 'e3', team: 'them', out: true, outAt: t - 2500 }, at(o.out))];
  return { alive: { us: 4, them: 3 }, point: { startedAt: t - 73000, lengthSec: 180 }, me: at(o.me), players: P, shot: null, uavUntil: 0 }; }"""
CAPS = []

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**CHROME)
        errors = []
        async def page(url, w=600, h=600, dsf=1, **kw):
            make = b.new_context
            async def dense(**k): k['device_scale_factor'] = dsf; return await make(**k)
            b.new_context = dense
            try: ctx = await lens_context(b, width=w, height=h, modules=MODS, **kw)
            finally: b.new_context = make
            pg = await ctx.new_page(); watch(pg, errors, url); await pg.goto(BASE + url); await pg.wait_for_selector('#goDemo'); await pg.wait_for_timeout(500)
            return pg
        async def shot(pg, name, caption, wait=300):
            await pg.wait_for_timeout(wait); await pg.screenshot(path=os.path.join(OUT, name + '.png')); CAPS.append(name + '.png  ' + caption); print('  ' + name + '.png')
        async def game(pg, room, **o):
            st = await pg.evaluate(GAME, o); await pg.evaluate(POST, dict(room=room, body=dict(state=st))); await pg.wait_for_timeout(500)
            return st
        quiet = "__hud.quiet()"
        MAUI = dict(me='D2', mate1='S1', mate2='CAN 4', seen='their D3', last='their TEMPLE 2', out='their CAKE 4')
        SUNOL = dict(me='S3', mate1='D2', mate2='CAN', seen='their D2', last='their BRICK', out='their CENTER')

        pg = await page('/hud')
        await shot(pg, '01-start', 'Start screen on the glasses: MAUI or SUNOL (the last one used is focused, one tap starts it), DEMO. SNAKE / DORITO on each field show where the snake is from your base; swipe left or right to change it.')
        await pg.context.close()

        for i, (fid, o, call, caption) in enumerate((('maui', MAUI, 'snake two', 'Maui mid-point (the merged Maui map, never measured): 1:46 left, 4 v 3; SNAKE 1 and DORITO 2 = enemies known on each side. You in D2: the white arrow points where your head points (here 35 degrees right of their base); the field itself never turns. Enemies, orange, bigger than any bunker: solid diamond = seen now (their D3); hollow diamond + seconds = last seen; broken diamond + seconds = their S2, just called out by voice (heard, never "seen"); X = out. Teammates, cyan: solid dot = seen now, hollow ring + seconds = last seen. Bottom row: the callout confirmed.'),
                                                       ('sunol', SUNOL, 'snake fifty', 'Sunol mid-point (the merged drone-photo map, never measured): you in S3, your arrow 35 degrees right of their base. The same marks: solid = seen now, hollow + seconds = last seen, broken outline + seconds = called out by voice (their S50), X = out.'))):
            pg = await page('/hud?room=final' + fid); await pg.click('#go-' + fid)
            await pg.evaluate(ORI); await pg.wait_for_timeout(400); await pg.evaluate('window.__alpha = -35')      # a compass: the first reading is "their base", then 35 degrees right
            await pg.wait_for_timeout(4800)                                                                          # the "map not measured" note has had its 4 s
            await game(pg, 'final' + fid, **o); await pg.wait_for_function(quiet, timeout=15000)
            r = await pg.evaluate("(t) => __hud.hear(t)", call); await pg.wait_for_timeout(900)
            await shot(pg, '%02d-%s-mid-point' % (i + 2, fid), caption + '  (Heard: "%s" -> %s)' % (call, r['shown']), wait=0)
            if fid == 'maui':
                await pg.wait_for_function(quiet, timeout=15000); await game(pg, 'finalmaui', **o); await pg.evaluate("(t) => __hud.hear(t)", call)
                await pg.wait_for_function(quiet, timeout=15000)
                r = await pg.evaluate("__hud.hear('Jarvis, switch sides')"); await pg.evaluate('window.__alpha = 145'); await pg.wait_for_timeout(900)   # he turns round
                await shot(pg, '06-maui-other-end', 'The same Maui point seen from the other end ("Jarvis, switch sides"; between points also a swipe right): the map is its mirror image, DORITO on the left and SNAKE on the right with their counts, every mark and your own position mirrored with it. He has turned round with the team, so his arrow reads as before: 35 degrees right of their base. Jarvis says "%s"' % r['said'], wait=0)
            await pg.context.close()

        pg = await page('/hud?room=finalsig'); await pg.click('#go-maui'); await pg.wait_for_timeout(5200); await game(pg, 'finalsig', **MAUI)
        SRV.stop(); await pg.wait_for_timeout(6200)
        await shot(pg, '04-no-signal', 'NO SIGNAL: the team link has been silent for more than 3 s (here the server was stopped). No map at all, never an old one; it comes back by itself. A link that answers but more than 3 s late says LINK TOO SLOW instead.')
        SRV.start(); await pg.context.close()

        pg = await page('/hud?room=finalmic', mic='denied'); await pg.click('#go-maui'); await pg.wait_for_timeout(5200)
        await game(pg, 'finalmic', **MAUI); await pg.wait_for_function(quiet, timeout=15000)
        await shot(pg, '05-no-mic', 'NO MIC (amber, bottom left): the microphone is blocked or broken, so Jarvis cannot hear callouts or commands. The map still works. (With a second HUD in the room that listens, this one does not say NO MIC.) Here the glasses give no compass reading either: your marker is a white dot in an amber dashed ring, which claims no direction.')
        await pg.context.close()

        pg = await page('/hud?room=finalphone', 390, 844, dsf=2, touch=True); await pg.click('#go-maui'); await pg.wait_for_timeout(5200)
        await game(pg, 'finalphone', **MAUI); await pg.wait_for_function(quiet, timeout=15000)
        await pg.fill('#say', 'dorito one'); await pg.click('#send'); await pg.wait_for_timeout(1200)
        await shot(pg, '07-phone-with-bar', 'The same page on a phone (390 x 844, shown at double density): the lens shrunk to the width, and under it the bar: the microphone button, a box to type a callout (here "dorito one"), what was heard and what Jarvis said.', wait=0)
        await pg.context.close()
        await b.close()
        open(os.path.join(OUT, 'CAPTIONS.txt'), 'w').write('\n'.join(sorted(CAPS)) + '\n')
        print('page errors:', [e for e in errors if 'ERR_' not in e] or 'none')

SRV = Server().start()
try: asyncio.run(main())
finally: SRV.stop()
