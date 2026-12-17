"""REPRO 17: the age tag of one mark paints over the mark next to it; a live enemy can vanish from the lens.
   (Copied from the REVIEW agent's tests and brought to the v0.4 page: a field button instead of Start, the full field
    by default, ?view=ring for the parked ring view, the stand-in modules of tests/doubles. The orange is counted around
    where the lens says it drew the live mark, not where v0.3 would have drawn it.)

   python3 tests/repro_17_age_tag_hides_mark.py

   hud.html line 651-673: each mark is drawn and then its age tag, and the tag clears a black box behind itself
   (txt(..., knock: true)). Marks are drawn freshest first, so the tag of an OLDER mark is painted after, and over, a
   fresher mark that sits on its inner side (3 to 18 ft away, about the same depth). __hud().dbg.enemies still lists both,
   which is why the suites cannot see it. The code's own rule (line 551): "a mark is never hidden by a word".
   a) full-field view: an enemy seen 5 s ago at their D2, and one seen NOW in the open 10 ft inside of him
   b) ring view, head turned 90 degrees: enemies at their S2 (5 s ago) and their S50 (now), two template bunkers 10 ft apart"""
import asyncio, sys
from playwright.async_api import async_playwright
from reprolib import *

ORANGE = """(a) => { const t = __hud.now();
  const count = (d, id) => { const m = d.marks.filter(m => m.id === id)[0]; if (!m) return -1; const px = document.getElementById('hud').getContext('2d').getImageData(Math.round(m.x) - 12, Math.round(m.y) - 12, 25, 25).data; let c = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 230 && px[i + 1] > 105 && px[i + 1] < 150 && px[i + 2] < 95) c++;     // the enemy orange of v0.5, #FF8040 return c; };
  const old = Object.assign({ team: 'them', seenAt: t - 5000 }, a.old), fresh = Object.assign({ team: 'them', seenAt: t + 5000 }, a.fresh);
  const st = (players) => ({ alive: { us: 3, them: 3 }, me: a.me, players });
  let d = __hud.paintAt({ heading: a.heading, state: st([fresh]) }); const alone = count(d, fresh.id);
  d = __hud.paintAt({ heading: a.heading, state: st([old, fresh]) }); const both = count(d, fresh.id);
  return { alone, both, listed: d.enemies }; }"""
async def main():
    srv = Server().start()
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(**CHROME); errors = []
            for tag, view, args in [
                ('a) full field: live enemy in the open, 10 ft inside of a 5 s old mark at their D2', 'full',
                 dict(heading=0, me={'x': -51.4, 'y': 25, 'spot': 'S1'}, old={'id': 'o1', 'x': 46, 'y': -32.5, 'spot': 'their D2'}, fresh={'id': 'f1', 'x': 36, 'y': -32})),
                ('b) ring view, head turned 90 degrees: live enemy at their S50, 5 s old mark at their S2', 'tac',
                 dict(heading=90, me={'x': 0, 'y': 62.5, 'spot': 'HOME'}, old={'id': 'o2', 'x': -51.4, 'y': -15, 'spot': 'their S2'}, fresh={'id': 'f2', 'x': -51.4, 'y': -5, 'spot': 'their S50'}))]:
                hud = await hud_page(b, '/hud?room=rv17' + view + ('&view=ring' if view == 'tac' else ''), errors); await start(hud, '#go-maui')
                r = await hud.evaluate(ORANGE, args)
                check(tag + ': the live mark is still on the lens', r['both'] >= 0.9 * r['alone'], 'its orange pixels: %d alone, %d with the old mark beside it (%.0f%% erased); debug list says %s' % (r['alone'], r['both'], 100 - 100.0 * r['both'] / max(1, r['alone']), r['listed']))
                await hud.context.close()
            await b.close()
    finally:
        srv.stop()
    return done()
sys.exit(asyncio.run(main()))
