# Speedball HUD v0.6: review brief (candidate, unreviewed)

For Blaze's Grok reviewer. **Do not merge.** v0.6 is a separate copy built from v0.5 (GitHub
`blazerevel/jarvis-webhud-demo`, branch `speedball-hud-v0.5`, commit `caf9c95`); v0.5 is untouched. Nothing has been
pushed to GitHub or published to Replit. Everything here was checked on one computer (a Node canvas harness, fake
microphone, local server). **Nothing has run on the glasses, a phone, a real microphone or a real field.**

## What v0.6 is

The lens map Blaze approved on 17 Dec (design: `v4-true-size/export/SPEC.md`, `layout_final.json`, `v15.py`), built
into the working HUD, keeping only the best of v0.5. Pictures: `docs/v0.6-lens.png` (both fields, both sides) and the
`review-v0.6/` folder next to the build (design vs build, heard callout, live, incoming, no link).

First build (17-18 Dec): `public/hud.html`, `public/field.js`, `public/fields.js`, `tests/test_callouts.js`,
`tests/test_fields.js`, `tests/fixtures/callouts.json` (regenerated), plus docs. The 18 Dec update (section 4) adds GPS,
camera pings and glances, the true-size field editor, overlap fixes and new lens tests, and so also changes `server.js`,
`public/layout.html`, `public/guide.html`, `public/walk.html` (1 line), `public/spotter.html` (1 line) and adds
`public/gpsmagnet.js`, `public/pings.js`, `public/layoutedit.js`, `scripts/fake_ping.js`. `public/callouts.js`,
`public/voice.js` and `public/walkmap.js` are still byte-for-byte v0.5. A copy of v0.6 as it stood before the 18 Dec
update is kept next to the build (`backups/speedball-hud-v0.6-before-dec18-integration`).

### 1. The two fields (`public/fields.js`, `public/field.js`)

- New layout format `truesize`: every piece of both halves is listed with its real shape, size and turn; tubes by their
  two ends. `field.js` gains `validateTS / loadTS / footprintTS / halfTS / nameTS` and loads either format (the v0.5
  template format and room maps saved by the editor still work).
- Maui 112 × 176 ft (56 pieces), Sunol 120 × 190 ft (55 pieces), from `layout_final.json`. Two Sunol fixes so the halves
  mirror and nothing overlaps: `snkCap9` moved onto the mirror of `snkCap0` (it was 9 ft off) with their heights
  averaged (6.05 / 6.29 → 6.17 ft); `snkTube4` shortened to run -7.5..7.5 (it ran 2.5 ft into its neighbours).
- `mapped` stays **false** on both: traced from photos and video, not measured on site (median 1.5–2 ft off against the
  photo models, worst 4.5 / 7 ft). Jarvis therefore still says lanes and cover as "Map says ...", as in v0.5.
- Callout names, the way players call (`nameTS`): S1, S2 ... / D1, D2 ... by depth from your base; S50 / D50 the
  outermost on the 50; middle lane HOME (nearest your base) then shape words numbered when repeated (MAYA 1, MAYA 2,
  TEMPLE 1 ...; a lone one is CAN, TEMPLE, BIG BRICK); on the 50 CENTER nearest the middle, others by shape (TEMPLE 50),
  repeated shapes told apart by side (CAN 50 S, CAN 50 D, TEMPLE 50 S / D). Full lists: `docs/FIELDS.md`.
  `callouts.js` needed no change: it already reads names from the field ("maya two", "can fifty dorito",
  "temple fifty snake", "big brick is out" all parse).

### 2. The lens (`public/hud.html`)

Per SPEC: the field fills the lens height at true aspect in a box 330 × 520 px (`FLD`), scale
`min(520 / L, 340 / W)`; each bunker drawn as its real shape (temples trapezoids, doritos triangles, tip up), blue, tall
ones brighter; faint 10 ft grid and a dashed 50 line; red base box at the top, green at the bottom (his team always at
the bottom, map flips 180° on "switch sides" / swipe). Side strips: score (us green, v, them red) left; clock, YOU + his
bunker in callout words, HEARD + last callout + "Ns ago" right; field name bottom right. Red **NO LINK** with seconds
only when the link drops (the map stays). His marker: green arrow with white outline in a thin white ring, always just
behind (below on screen) the bunker he is at. Teammates green dots, enemies red dots / rings, each just behind the
bunker it was called at; marks never sit on a bunker, a tube, the base boxes or each other.

Where to look: `drawLensMap()` (the field layer), the strip block in `paint()` (search "the strips (v0.6)"), `stripText()`,
`stripLines()`, `callText()` / `lastCall` (HEARD), `spotOf()`, `roomAt()`, `behind()` (mark placement, cached per
layout / flip / scale), `demoBuild()` (the demo now runs on the real Maui or Sunol, not the practice template).

### 3. Kept from v0.5 and dropped

Kept: the server and room link, Jarvis voice and every voice line, callout parsing (doubled-up callouts, "who's left"),
ghosts for enemies 10–30 s, the open-lane line and rising tone, shot ring and INCOMING, head count, the demo, flip by
voice or swipe, link handling, the tac (ring) view code path.

Dropped from the lens: the estimate maps and the MAP NOT MEASURED lens note (the start page still says PHOTO MAP NOT
MEASURED), SNAKE / DORITO gutter words, the ENEMY label over their base, LIVE and NO SPOTTER, the bottom-row YOU line,
the white chevron / amber ring marker, the sight cone, cyan teammates (now green), red diamonds (now red dots and
rings), age words beside marks, the cover suggestion on the map (`SHOW_COVER = false`), the quiet-map dimming (`QUIET_MS` set out of reach; he must always see the bunkers), the blank
NO SIGNAL screen, the MID-number names.

### 4. 18 Dec update (what to review first)

Built as four parallel pieces, each in its own copy, then merged (all merges clean) and re-tested together.

- **GPS through the magnet** (`public/gpsmagnet.js`, block "GPS magnet (v0.6)" in `hud.html`). Off unless the page is
  opened with `?gps=1`; without it the page never asks for location. Calibration: stand on your base, tap, hold 8 s;
  stand on their base, tap, hold 8 s. Refused if the measured length is more than 25 % off the map or GPS is weak; kept
  per room and field (`?gps=recal` redoes it, `?gpsmirror=1` swaps left and right). In play the marker is only ever on
  a spot of our half, moves after another bunker is clearly nearer (3 ft margin) for 2 s, goes to BASE at each new
  point or server reset, and "I'm in X" wins until GPS clearly favours another bunker for 2 s. GPS WEAK / NO GPS show in
  the status line. Reuses `walkmap.js` geodesy and hold averaging. Simulated walks (`tests/test_gpsmagnet.js`): with
  2 m GPS the right bunker in 87-94 % of runs about 3 s after arrival; at 3.5 m 57-68 %; at 5 m 40-52 % (GPS error then
  as wide as the gaps between bunkers).
- **Camera pings** (`public/pings.js` is an unchanged copy of the camera app's frozen `camera-app/hud-side/pings.js`;
  block "camera pings (v0.6)" in `hud.html`; `POST /pings` in `server.js`). A person the phone camera sees becomes a
  small green / red dot just behind the bunker on his sight line: flash when new, solid, then a ring that fades over
  30 s; guesses (field half only) as an outline. If the lens already has a mark at that bunker (callout, spotter,
  ghost), the camera dot is left out, so a callout wins and there is never a double dot. From the far end (sides
  switched) both heading and camera bearing are turned round before `pings.js` sees them. Frames over 3 s late and
  people outside the field are dropped; cleared on a new point, an "out" and a side switch. Nothing drawn in the demo.
- **Glance trigger** (block "camera glance (v0.6)" in `hud.html`; `POST /glance` in `server.js`). A quick head turn
  (camera app's `makeGlanceDetector`) posts a glance so the phone takes a burst; live only, only with a real compass
  heading; side switch, calibration or a nudge starts a fresh detector so they never fire one. Sends `wrap(FX * heading)`
  (model frame). The server already sends a `clock` event every second, so no extra heartbeat was added.
- **Field editor** (`public/layout.html` + new pure `public/layoutedit.js`). Opens, edits and saves true-size maps: move,
  turn (15° and quarter turns), add (12 piece types), delete, mirror to the twin by default, callout names shown,
  `validateTS` before saving. Five ways an old-format map could replace a true-size one are closed: the server refuses
  (409) an old-format POST over a true-size room or maui / sunol unless sent as a deliberate replacement after a
  confirm; the HUD ignores unmarked old room maps and old stored copies on the glasses; the editor ignores old phone
  copies and drafts; the spotter page ignores an old stored copy; the walk page now sends `replace` after its own
  "Replace it?" question.
- **Overlap fixes found by the new lens test**: dots, his marker and camera dots are placed against each bunker's
  drawn outline (was a too-small circle); Maui S2 / Sunol S5 and twins nudged 2 px off the snake (data unchanged); his
  marker sits straight behind his bunker where there is room and otherwise at the nearest clear spot behind or beside
  (8-11 tight bunkers per field); base boxes now 20 × 5 px just inside each end line (the 40 px margin cut the old
  centred ones in half); called-out marks are solid dots per SPEC (were broken arcs), fading at 3 and 6 s;
  `guide.html` section 3 rewritten for v0.6.
- **Lens tests to the v0.6 design**: `tests/test_lens_v06.js` (Node canvas harness, both fields, both sides, demo,
  heard callout, live, incoming, link lost), harness now measures drawn ink not circles, `test_lens_rules.py` and
  `test_regression.py` updated to v0.6 (not run: no Playwright).

## Known gaps (please check these)

1. **Nothing has run on real hardware.** GPS was only simulated; whether the glasses' browser has geolocation at all is
   unknown (the phone page should). GPS asks for a fix every second while on (battery). Real phone error is mostly slow
   drift, which no filter removes.
2. The Python browser suites (`test_lens_rules.py`, `test_regression.py`, `repro_*.py`, `planted_bugs.py`,
   `test_editor_fields.py`) were **not run**: no Playwright on this machine. The two lens suites are updated to v0.6 and
   compile; the editor's touch dragging was only run in a fake page against the real server.
3. Camera pings and glances were tested end to end with the camera app's `tools/fake-cam.js`, not a real phone camera.
4. On 8-11 tight bunkers per field his marker sits beside, not straight behind, its bunker (no room). A smaller marker
   there is the alternative; that is Blaze's call.
5. Words on the lens are 13 px (v0.5 had a 20 px floor); legibility on the glasses is unchecked.
6. Maps traced from photos: a field that was re-set since will differ.
## Tests

`docs/TEST-RESULTS-v0.6.md`.
