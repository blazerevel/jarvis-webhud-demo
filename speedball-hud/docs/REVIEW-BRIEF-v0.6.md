# Speedball HUD v0.6: review brief (candidate, unreviewed)

For Blaze's Grok reviewer. **Do not merge.** Branch `speedball-hud-v0.6b`, folder `speedball-hud/`, built on the
v0.5 branch (`speedball-hud-v0.5`, caf9c95, published 17 Dec 2026). Another session built the same spec on its own
and pushed it to `speedball-hud-v0.6` (its "0.6.1", 18 Dec 01:20 PT, with a GPS magnet and camera pings); that branch
was not touched. The two are separate candidates: they share no commit after v0.5. Everything here was checked on one computer
(desktop Chrome, fake microphone, fake compass, local server). **Nothing has run on the glasses, a phone, a real
microphone or a real field. Nothing is published.**

The source of this round is Blaze's lens spec of 17 Dec ("Jarvis Paintball lens map: UI spec (mockup, Dec 17)":
`SPEC.md`, `layout_final.json`, the mockup renderer `v15.py` and its pictures), plus his answers of 17 Dec 22:40 PT:
he always says the side ("our" / "their", "ours snake 1"), keep only the sight cone from the v0.5 extras, keep text at
20 px or more ("decide": decided so), and pictures before any publish.

## What changed since v0.5

### 1. The lens (the full-field view is the spec's lens; the parked ring view is untouched)

| Spec | Built |
|---|---|
| Field box y 40 to 560, true aspect | `v6Geo()`: scale = min(340 / width, 520 / length); Maui 2.95 px/ft (331 x 520), Sunol 2.74 px/ft (328 x 520) |
| Left strip score | us over them, 38 px green / 20 px grey "v" / 38 px red; hidden while the link is down |
| Right strip: clock, YOU, HEARD + age, field name | clock 30 px; YOU and your bunker in words ("DORITO 2", "THEIR SNAKE 2"); HEARD and the newest callout with its count and side ("2 THEIR DORITO 2"), red for theirs, green for ours, and its age ("3s ago", "1m ago"; off after 2 min); the field name at the bottom |
| No LIVE label; red NO LINK only if the link drops | one status line at most, the worst first: NO LINK (red) > NO MIC (amber) > a 1.6 s notice (ALIGNED) > MAP NOT CHECKED (amber, first 4 s) > SNAKE LEFT / RIGHT (green, between points). No LIVE, no NO SPOTTER |
| Bunkers all blue, true shape, size, rotation; tall brighter and thicker | from `layout_final.json` (see 3); three steps by height: under 4 ft #46879B 3 px, 4 to 6 ft #64BED7 3 px, 6 ft and up #7DD7F0 4 px; drawn once into a kept picture |
| Doritos and temples wide side down on both halves; snakes thin lines | triangles and trapezoids always tip up; snakes 6 px lines with round ends; low walls 3 px, trimmed, with end dots (as `v15.py`) |
| Dim 10 ft grid, faint "50", no chess letters | #071217 grid from the middle out, dashed 50 line, "50" (20 px, #467887) left of the field |
| His team at the bottom; map turns 180 degrees at the other end | as v0.5 (the mirror view plus `otherEnd()` for pieces with no twin), now also turned by the compass (see 4) |
| His marker: small solid green triangle just behind his bunker, never in the open | `place6()` with the triangle's own extent; at his bunker (by its callout name, or the nearest within 20 ft), else at his base |
| Other players: small dots just behind their bunker, never on a bunker or on him | 5 px dots: enemies above their bunker, teammates below, beside a snake on its sideline side; two at one bunker side by side, 12 px apart. `place6()` tries behind, a little to either side, further back, beside, in front, then the nearest free place round the bunker: never on a bunker, a base marker, another dot or him, always inside the field |
| Unknown players: faint outlines on usual breakout bunkers at point start | rings (6 px, 3 px stroke, 0.45) on each field's breakout list (Maui S1 D1 D2 HOME SC, Sunol S1 D1 D2 HOME KNUCKLE 1), only at the start of a point (between points, the first 20 s of the point clock, or without a clock the first 20 s after the point's first callout) |
| Called out = solid dot; fades as "last seen" until a new callout or an out | opacity by age in steps (1 under 10 s, 0.75 to 20 s, 0.55 to 40 s, then 0.4): no animation; the dot stays until a newer callout replaces it, an out, or a new point |
| (v0.5 rule) at most 5 enemies and 4 teammates | never more dots and rings than players left (head count, or 5 / 4), and never over 5 / 4; the newest news wins |

His own lens rules still hold and are checked: black is see-through, nothing lit in the 40 px margin (the whole
picture is drawn through the 520 x 520 window), every word 20 px or more and bold, no fills but the 5 px dots and the
15 px triangle (largest solid block at most 20 px), no gradient and **no glow**. The mockup renderer adds a soft
glow; the spec text does not ask for it, and his rules say no fills and no glow, so it is left out.

Kept from the v0.5 extras (his call): the sight cone, now green and starting just past the triangle. Removed (his
call): the lane beep, the quiet map, the open-lane line and the cover tip. Gone with the v0.5 picture: the bottom
message row, ghosts and diamonds, the SNAKE / DORITO counts, the ENEMY label. Jarvis still says what he said before
(shots, lanes, cover, confirmations); only the lens changed.

When the link drops: the field stays (it is not live news), and every player, your triangle, the count, the clock,
YOU and HEARD disappear, with NO LINK in red. Never a stale picture. (v0.5 hid the whole map instead.)

### 2. Callouts (`callouts.js`, `mineTheirs()`)

"ours snake 1" is a teammate at your snake 1, "two ours D2" two of them; "theirs snake 2" is one of theirs at their
snake 2, "two theirs dorito 2" two of them. "one of ours is out" and "that's ours" are left as they were. Bare names
still mean their side. Unit suite and fixtures regenerated (`tests/fixtures/callouts.json`).

### 3. The fields (`fields.js`, `field.js`, `docs/FIELDS.md`)

Both fields are rebuilt from `layout_final.json` (photo models; the spec gives Maui a median of 1.5 ft off, Sunol 2
ft): Maui 112 x 176 ft, 31 pieces, 54 bunkers drawn; Sunol 120 x 190 ft, 31 pieces, 55 bunkers. The converter and the
generator are in the build workspace (`convert_layout_final.py`, `gen_fields_v06.js`), not in the app. `field.js`
learned per-piece shape, size and height (`shape, w, h, d, r, ht`), the knuckle (`node`) type, and solo pieces (one
bunker with no twin: Sunol's two snake caps). Every name changed; the full lists are in `docs/FIELDS.md`. Corners:
each field has a snake corner (SC); the layout has no separate dorito-corner piece, so "dorito corner" names nothing.

### 4. The other end, found by the compass (`autoFlip()`)

Between points, at his base, the compass reading that he faces his own base (130 degrees or more off "up") for 3 s
straight turns the map round and Jarvis says "Other end. Snake on your right." Before a point every player faces the
field, so after the teams swap ends that is the other end. Full-field view only; never during a point; never
without a compass. **Once he sets the side himself (swipe, button or voice) it stops for the session**: the compass's
"up" is set when it first reads, and if that was wrong it must never fight him. A tap between points with the compass
reading re-sets "up" and shows ALIGNED.

### 5. Bugs found on the way (by the v0.5 suite run against v0.6)

- A new helper `boxOf(pts)` had the same name as the text-box helper `boxOf(text, …)`: the later one won, and the
  ring view's age tags threw ("pts.forEach is not a function"). Renamed `ptsBox`.
- A spotter sending 7 enemies and 8 teammates got 7 and 8 dots: now never over 5 and 4.
- A player with no position but a bunker name was drawn at that bunker; the server keeps no such player, so the lens
  draws none either.

## Not built yet (spec items)

- **GPS magnet** ("snaps like a magnet: moves only after GPS clearly favors another bunker for ~2 s"). The lens has
  no GPS source and the fields are not pinned to the ground. The triangle moves when he says where he is ("I'm in
  D2") or the spotter puts him there.
- **Camera** (later, per the spec).

## Where to look in the code

`public/hud.html`, the block that starts `// ======================= v0.6`:

- `paintV6()` (one paint: status, strips, players, the key for repaint-on-change, the ink, the test record),
  `fieldLayer6()` (the kept field picture), `shape6()` / `drawShape6()` (bunker shapes), `place6()` / `freeAt()`
  (where a player goes), `heard6()`, `stripLines()` / `placeWords()` (strip words), `cone6()`.
- `paint()` sends the full view to `paintV6()`; the ring view still draws through the v0.5 code.
- `autoFlip()` next to `sideSwipe()`; `otherEnd()` now honours a piece's own shape.

## Tests

See `docs/TEST-RESULTS-v0.6.md`. New: `tests/test_lens_v06.py` (the spec's lens, measured on the page's own record
of each paint and on the canvas pixels) and `tests/planted_v06.py` (bugs planted in a copy; each must be caught).
`tests/test_lens_rules.py` (the v0.5 lens suite) now runs in the parked ring view (`HUD_V05_VIEW=ring`), which still
draws the v0.5 picture, to check what both views share.
