"""Planted bugs for the v0.6 lens: does tests/test_lens_v06.py (and the callout suite) catch each one?

   python3 tests/planted_v06.py [number ...]

Each bug is one small change to a copy of this folder (never to this folder): the copy's checks must FAIL. A bug the
checks miss is printed as MISSED. The copies live in a temp folder; this folder is only read."""
import os, shutil, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H, CO = 'public/hud.html', 'public/callouts.js'

# (what the bug is, [(file, exact text, replacement)], which checks to run)
BUGS = [
    ('dots drawn on their bunker, not behind it', [(H, "var back = (dir > 0 ? o.down : o.up) + 3 + (dir > 0 ? e[1] : e[3]),", "var back = 0,")], ['lens:players']),
    ('enemies drawn on our side of their bunker (below it)', [(H, "var off = (i - (n - 1) / 2) * 12, out = [], dir = team === 'us' ? 1 : -1,", "var off = (i - (n - 1) / 2) * 12, out = [], dir = team === 'us' ? 1 : 1,")], ['lens:players']),
    ('no cap: more dots than players left', [(H, "cap = { us: Math.min(4, Math.max(0, nUs - 1)), them: Math.min(5, Math.max(0, nThem)) }", "cap = { us: 99, them: 99 }")], ['lens:players']),
    ('the first fade step at 60 s, not 10 s', [(H, "var AGE6 = [[10000, 1],", "var AGE6 = [[60000, 1],")], ['lens:players']),
    ('NO LINK keeps the players on the lens', [(H, "    if (!off) {\n      var live = [];", "    if (true) {\n      var live = [];")], ['lens:link']),
    ('the age under HEARD at 16 px', [(H, "txt(hdAge, V6.rc, yy + 26 + hdL.length * 24, TYPE.tag,", "txt(hdAge, V6.rc, yy + 26 + hdL.length * 24, 16,")], ['lens:layout']),
    ('the field taller than the lens allows (not 40 to 560)', [(H, "var s = Math.min(340 / F.WIDTH, 520 / F.LENGTH);", "var s = Math.min(380 / F.WIDTH, 560 / F.LENGTH);")], ['lens:layout']),
    ('a LIVE label', [(H, "    if (status) status.forEach(", "    txt('LIVE', V6.rc, 380, TYPE.tag, P6.team, 'center', 'live');\n    if (status) status.forEach(")], ['lens:layout']),
    ('their doritos drawn tip down', [(H, "      o.kind = 'tri'; o.pts = [[x, y - hh / 2], [x + wd / 2, y + hh / 2], [x - wd / 2, y + hh / 2]];",
                                      "      var u2 = q.mirror ? -1 : 1; o.kind = 'tri'; o.pts = [[x, y - u2 * hh / 2], [x + wd / 2, y + u2 * hh / 2], [x - wd / 2, y + u2 * hh / 2]];")], ['lens:layout']),
    ('the right strip drawn over the field', [(H, "V6.rc = (V6.X1 + 560) / 2;", "V6.rc = V6.X1 - 30;")], ['lens:layout']),
    ('the count still shown when the link is down', [(H, "    if (!off) {\n      txt(hasCount ?", "    if (true) {\n      txt(hasCount ?")], ['lens:link']),
    ('from the other end, a bunker with no twin stays where it was', [(H, "F.load(flip ? otherEnd(layoutRaw || F.TEMPLATE) : (layoutRaw || F.TEMPLATE));", "F.load(layoutRaw || F.TEMPLATE);")], ['lens:mirror']),
    ('"ours" and "theirs" not understood', [(CO, "    return mineTheirs(out);", "    return out;")], ['lens:callouts', 'callouts']),
    ('no rings for players nobody has called', [(H, "var brk = ringsOn && field && field.breakout ? field.breakout : []", "var brk = []")], ['lens:players']),
    ('every bunker the same brightness', [(H, "function lvOf(ht) { return ht < 4 ? 0 : ht < 6 ? 1 : 2; }", "function lvOf(ht) { return 1; }")], ['lens:layout']),
    ('your triangle drawn on your bunker', [(H, "if (meO) { var mp = place6(meO, 'us', 0, 1, EXT_ME);", "if (meO) { var mp = [meO.x, meO.y];")], ['lens:you']),
    ('a sight cone with no compass reading', [(H, "if (!off && !noCompass) cone6(", "if (!off) cone6("), (H, "D.cone = !off && !noCompass ?", "D.cone = !off ?")], ['lens:you']),
    ('no SNAKE LEFT between points', [(H, "    else if (between) { status = ['SNAKE', flip ? 'RIGHT' : 'LEFT']; sColor = P6.team; }", "")], ['lens:status']),
    ('HEARD without how many', [(H, "var nn = hd.n > 1 ? hd.n + ' ' : '';", "var nn = '';")], ['lens:heard']),
    ('two at one bunker not side by side', [(H, "var off = (i - (n - 1) / 2) * 12, out = []", "var off = 0, out = []")], ['lens:players']),
    ('the triangle left in the open field', [(H, "var o = p && p.spot ? V6.byName[p.spot] : null, i, d, bd = 20, b, m;", "var o = p && p.spot ? V6.byName[p.spot] : null, i, d, bd = 0, b, m;")], ['lens:you']),
    ('rings for the whole point, not only at its start', [(H, "ringsOn = between ||", "ringsOn = true ||")], ['lens:players']),
    ('the compass keeps turning the map after he set the side himself', [(H, "setFlip(!flip, true); autoOff = true;", "setFlip(!flip, true);")], ['lens:autoflip']),
    ('the compass turns the map during a point', [(H, "if (autoOff || view === 'tac' || compassQuiet() || !betweenPoints() ||", "if (autoOff || view === 'tac' || compassQuiet() ||")], ['lens:autoflip']),
    ('a player called at "their S50" (the one bunker on the 50) drawn at whatever bunker is nearest', [(H, "if (!o && p && typeof p.spot === 'string' && p.spot.indexOf('their ') === 0", "if (false && !o && p && typeof p.spot === 'string' && p.spot.indexOf('their ') === 0")], ['lens:players']),
    ('a snake drawn as a box', [(H, "    if (b.type === 'snake' || (q.shape === 'rect' && q.h <= 2.2 && q.ht < 3)) {", "    if (q.shape === 'rect' && q.h <= 2.2 && q.ht < 3 && b.type !== 'snake') {")], ['lens:layout']),
]


_ports = [int(os.environ.get('PLANT_PORT', '3170'))]
def run(tree, what):
    _ports[0] += 1                                   # a new port for every run: nothing of one run can answer the next
    env = dict(os.environ, HUD_TEST_PORT=str(_ports[0]))
    if what == 'callouts':
        r = subprocess.run(['node', 'tests/test_callouts.js', '--quiet'], cwd=tree, env=env, capture_output=True, text=True, timeout=600)
    else:
        r = subprocess.run([sys.executable, 'tests/test_lens_v06.py', '--quiet', what.split(':')[1]], cwd=tree, env=env, capture_output=True, text=True, timeout=900)
    return r.returncode != 0, (r.stdout + r.stderr).strip().split('\n')[-1][:160]


def main():
    pick = [int(a) for a in sys.argv[1:] if a.isdigit()]
    base = tempfile.mkdtemp(prefix='planted-v06-')
    caught = missed = 0
    # first the unchanged copy: every check used below must pass on it, or a "caught" would mean nothing
    clean = os.path.join(base, 'unchanged')
    shutil.copytree(ROOT, clean, ignore=shutil.ignore_patterns('.git', 'data', '__pycache__', 'node_modules'))
    need = sorted(set(c for n, (_, _, cs) in enumerate(BUGS, 1) if not pick or n in pick for c in cs))
    for c in need:
        failed, last = run(clean, c)
        print('BASELINE %-16s %s   (%s)' % (c, 'FAILS: STOP' if failed else 'passes', last), flush=True)
        if failed: sys.exit(2)
    for n, (what, changes, checks) in enumerate(BUGS, 1):
        if pick and n not in pick: continue
        tree = os.path.join(base, str(n))
        shutil.copytree(ROOT, tree, ignore=shutil.ignore_patterns('.git', 'data', '__pycache__', 'node_modules'))
        ok = True
        for f, old, new in changes:
            p = os.path.join(tree, f); s = open(p, encoding='utf-8').read()
            if s.count(old) != 1: ok = False; print('BUG %2d CANNOT PLANT (the text is not there exactly once): %s' % (n, what)); break
            open(p, 'w', encoding='utf-8').write(s.replace(old, new))
        if not ok: missed += 1; continue
        t0 = time.time(); got = []
        for c in checks:
            failed, last = run(tree, c); got.append((c, failed, last))
        hit = any(g[1] for g in got)
        caught += hit; missed += not hit
        print('BUG %2d %s  %s   (%s; %.0f s)' % (n, 'CAUGHT' if hit else 'MISSED', what, ', '.join('%s: %s' % (g[0], 'failed' if g[1] else 'passed') for g in got), time.time() - t0), flush=True)
    print('\n%d of %d planted bugs caught' % (caught, caught + missed))
    sys.exit(0 if not missed else 1)


main()
