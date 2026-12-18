# The two fields: Maui and Sunol

The HUD offers exactly two fields, both in `public/fields.js`:

| | MAUI | SUNOL |
|---|---|---|
| Venue | Maui Paintball, Olowalu: the speedball field | Sunol Paintball, Sunol CA: the turf speedball field |
| Measured on site? | **No** | **No** |
| What the map is | The far half of the iPhone app's model (bunkers seen in an October 2026 video), copied onto both halves | Fitted in one frame of a drone video of the field that you sent (about a year old) |
| Size on the map | 100 × 130 ft, read off the satellite view, ±10 ft | 120 × 151 ft: the length is measured in the frame (±3 ft), the width is as drawn |
| Bunkers drawn | 60 (33 pieces: 27 mirrored, 6 on the 50) | 54 (29 pieces: 25 mirrored, 4 on the 50) |
| How far to trust it | Low. Every position is an estimate, and your half is a mirror copy | Medium **if** the layout has not changed since the frame (it has changed before). Positions good to about 2 ft |
| `mapped` | `false` | `false` |
| On the lens | `MAP NOT MEASURED` | `MAP NOT MEASURED` |

A map that does not match the real bunkers is worse than no map. Neither map has been checked against the
real field. Fix the map on site before you rely on it: "Fix it on site" below takes 10 to 15 minutes.

---

## Maui Paintball (Olowalu): speedball field

### What is known

| Fact | Where it comes from |
|---|---|
| The Olowalu site opened in January 2013 | Maui Now, 15 Jan 2013 [1] |
| It had no speedball field at first | A player review on PbNation lists the lack of speedball as a drawback [2]. I saw it only as a search-result excerpt, which shows no date for that review (another review on the page is from July 2013); the page itself would not open |
| By April 2015 there was a speedball field with several inflatable bunkers | A TripAdvisor review dated April 2015 [3] |
| In April 2018 the venue's summer-camp listing called the speedball field new | Maui Family Magazine, 15 Apr 2018 [4] |
| The venue publishes no size, no layout drawing and nothing on how often the layout changes | mauipaintball.com home, directions and FAQ pages, read 2026-12-16 [5] |
| The speedball field is a grass clearing in the trees. The grass that shows is about 97 ft wide. The two large bunkers at the ends are about 115 ft apart along the field, which puts the length near 130 ft | Google Maps satellite view at the venue's own map pin [6], measured against the map's scale bar. The date of the picture is not shown. Trees hide part of the east edge and the south end |
| That picture shows about 20 bunkers and a zig-zag chain of beams along the west side (the snake side). The two large end bunkers sit on opposite sides of the center line, the way a field laid out by turning one half around looks, not a mirrored one | Same picture [6] |
| The layout gets rearranged within months: the app's notes say its July 2026 footage and its October 2026 footage show different layouts | Header of the app's model source file [7] |

Nothing public says whether the layout follows a published NXL or PSP layout. It does not look like one.

### What the map is made from

The iPhone app (`jarvis-paintball-app`) carries a Maui model, "v4" [7]. It was built from an October 2026
video, by reading frames, and never surveyed. It holds 70 entries:

- 36 bunkers seen in the video, 23 of them in the far half and 13 in the near half
- 3 beam runs seen in the video
- 4 pieces of a "cube with wings" on the snake side, placed from ground-level frames (the app calls this its softest placement)
- 27 copies made by turning seen bunkers 180° around the center. The app's own check found the footage **contradicts 9** of them

Its positions are fractions of the field's length and width. It has no size in feet. The app draws it at a
"demo scale" of 150 × 120 ft, which its own code says is not Maui's real size.

### What is guessed

- **Every bunker position.** They come from video frames. The app flags several as "identity tangled" or "type contested".
- **The size.** 100 × 130 ft is my reading of the satellite view, ±10 ft either way. Pace it.
- **Your half.** The web map can only mirror one half onto the other. The app's model is *not* a mirror
  image: it treats the field as turned 180°, and what the video saw fits neither rule cleanly (the doritos sit on the
  same side in both halves, while several cans and bricks in the middle match when turned around). So this map
  shows the far half as the video saw it, on **both** halves. Seen from the south end (the app's home end), the
  top half of the lens is what the video saw and **the bottom half, yours, is a copy**.
- **Bunker shapes and heights.** The app's cube is drawn as a temple, its wings as bricks, its beams as
  10 ft snake beams. The app assumes bricks are tall and doritos mid-height; the web catalog treats bricks as low
  and doritos as tall.
- **The names.** They are the HUD's automatic names (numbered from your base toward the 50), not what locals
  say. The app recorded four local names from a video: "the hundred" (here D1), "God" (here TEMPLE 2) and "home
  can" (a near-half can that is not on this map), each marked as a guess at which bunker is meant, and "snake
  one" (here TEMPLE 3), marked as a strong match.
- **Which side is the snake side.** The app's notes settle it from landmarks: the snake side is the rock
  embankment, the dorito side is the pole netting. The satellite view agrees that the beam chain is on one long
  side (west).
- **The long beam on the dorito side (BEAM 1, BEAM 2, between TEMPLE 2 and TEMPLE 3).** The app marks it
  "contested", and gives its two end bunkers the local names of the snake's ends ("God", "snake one"). In the
  satellite picture the only long beam with a bunker at its end is on the *snake* side, at the same distance along
  the field. The app may have this beam on the wrong side, or twice. Check it first on site.

**The satellite picture does not confirm the model.** The beam chain on the snake side is in both, in the same
place. Beyond that they do not match: laid over the picture as modelled, flipped left-right, flipped end-for-end
or turned around, 9 to 12 of the app's 36 seen bunkers land within 5 ft of something in the picture, and 36
bunkers scattered at random score 10. The picture also shows roughly 20 bunkers where the model has 36. Either
the field was re-set between the picture and the video, or the model is off. Only a walk on site settles it.

### Bunkers and their names (your half; theirs are "their …")

`x` is feet from the center line toward the dorito side (minus = snake side). `y` is feet from the 50 toward your base.

| # | Callout | Spoken | Piece | x, y (ft) | App id | App type · confidence | App's own callout name | What changed |
|---|---|---|---|---|---|---|---|---|
| 1 | CAN 1 | can 1 | Can | 19.2, 60.5 | E401 | can · high | Dorito can five | moved 1.0 ft toward the 50 so the player spot behind it is not outside the end line |
| 2 | HOME | home | Brick | -0.4, 56.6 | E406 | brick · medium | Center brick six | |
| 3 | TEMPLE 1 | temple 1 | Temple | -1.1, 48.5 | E407 | temple · medium | Center temple | |
| 4 | D1 | dorito one | Small dorito | 33, 47.7 | E402 | dorito · high | The hundred | |
| 5 | D2 | dorito two | Small dorito | 38.1, 41.5 | E403 | dorito · high | Dorito six | |
| 6 | CAN 2 | can 2 | Can | -13.9, 41.2 | E408 | can · high | Center can ten | |
| 7 | CAN 3 | can 3 | Can | -30.4, 39.5 | E431 | can · high | Snake can five | |
| 8 | CAN 4 | can 4 | Can | 6.7, 36.8 | E409 | can · high | Center can nine | |
| 9 | D3 | dorito three | Small dorito | 41, 34.3 | E404 | dorito · high | Dorito five | |
| 10 | CAKE 1 | cake 1 | Cake | -4.5, 33.8 | E410 | cake · medium | Center cake ten | |
| 11 | TEMPLE 2 | temple 2 | Temple | 28.5, 28.6 | E412 | temple · medium | God bunker | |
| 12 | CAKE 2 | cake 2 | Cake | 37.7, 24.1 | E414 | cake · high | Dorito cake three | |
| 13 | CAN 5 | can 5 | Can | -16.1, 23.3 | E426 | can · high | Center can eight | |
| 14 | BEAM 1 | beam 1 | Snake beam | 27.9, 20.7 | E4B1 | beam · medium | Dorito beam | the app has one 31.7 ft beam between TEMPLE 2 and TEMPLE 3; drawn as two 10 ft beams |
| 15 | CAKE 3 | cake 3 | Cake | 42.5, 20.2 | E405 | cake · high | Dorito cake two | |
| 16 | S1 | snake one | Snake beam | -41.7, 20 | E4B2 | beam · high | Snake beam two | the app has one 16.1 ft beam; drawn as two 10 ft beams (3.9 ft longer in total) |
| 17 | CAKE 4 | cake 4 | Cake | 10.4, 19.9 | E417 | cake · high | Center cake eight | |
| 18 | CAKE 5 | cake 5 | Cake | -2.2, 18.2 | E418 | cake · medium | Center cake seven | moved 2.5 ft toward the snake side: in the app it overlaps BRICK 1 (the app flags its place as ±5 ft) |
| 19 | BRICK 1 | brick 1 | Brick | 3.4, 17.2 | E411 | brick · high | Center brick five | |
| 20 | CAN 6 | can 6 | Can | -12.9, 17 | E427 | can · high | Center can seven | |
| 21 | CAN 7 | can 7 | Can | 30.8, 16.6 | E416 | can · medium | Dorito can four | |
| 22 | CAKE 6 | cake 6 | Cake | 39.1, 16.5 | E415 | cake · high | Dorito cake one | |
| 23 | BRICK 2 | brick 2 | Brick | -5.5, 10.9 | E419 | brick · high | Center brick four | |
| 24 | BEAM 2 | beam 2 | Snake beam | 27.1, 10.7 | E4B1 | beam · medium | Dorito beam | second half of the same beam |
| 25 | S2 | snake two | Snake beam | -41.7, 10 | E4B2 | beam · high | Snake beam two | second half of the same beam |
| 26 | WING | wing | Brick | -46.5, 8.3 | E438 + E439 | wing · low | Snake wing three / Snake wing one | two wings, 8.1 ft either side of the cube: drawn as one mirrored pair; moved 1.5 ft outward, 0.2 ft along |
| 27 | D4 | dorito four | Small dorito | 40.8, 3.8 | E422 | dorito · high | Dorito four | its partner across the 50 in the app, E423, is 1.2 ft from this piece's mirror image |
| 28 | CUBE | cube | Temple, on the 50 | -47.4, 0 | E437 | cube · low | Snake cube | moved 4.0 ft onto the 50 and 1.0 ft outward (the app: its softest placement, ±8 ft) |
| 29 | S50 | snake fifty | Snake beam, on the 50 | -41.3, 0 | E4B3 | beam · high | Snake beam one | the app has a 9.0 ft beam crossing the 50 at a 7° angle; drawn as one straight 10 ft beam on the 50 |
| 30 | WING 50 | wing 50 | Brick, on the 50 | -38.6, 0 | E440 | wing · low | Snake wing two | moved 4.0 ft onto the 50 and 0.8 ft inward (in the app it overlaps the beam) |
| 31 | CAN 8 | can 8 | Can, on the 50 | -14, 0 | E436 | can · high | Center can five | moved 1.2 ft onto the 50 |
| 32 | CENTER | center | Cake, on the 50 | 2.7, 0 | E428 | cake · medium | Center cake six | moved 3.4 ft onto the 50 (the app flags its place as ±6.5 ft) |
| 33 | TEMPLE 3 | temple 3 | Temple, on the 50 | 26.3, 0 | E413 | temple · medium | Snake one | moved 3.0 ft onto the 50 |

Plus `BASE` and `their BASE`, 3 ft inside each end line.

<!-- names:maui -->
```
CAN 1 · HOME · TEMPLE 1 · D1 · D2 · CAN 2 · CAN 3 · CAN 4 · D3 · CAKE 1 · TEMPLE 2 · CAKE 2 · CAN 5 · BEAM 1 · CAKE 3 · S1
CAKE 4 · CAKE 5 · BRICK 1 · CAN 6 · CAN 7 · CAKE 6 · BRICK 2 · BEAM 2 · S2 · WING · D4 · CUBE · S50 · WING 50 · CAN 8
CENTER · TEMPLE 3 · BASE
```

### What from the app's model is NOT on this map

- **The 27 turned-around copies.** 9 are contradicted by the footage. 8 are "consistent" only in the sense that
  a filmed bunker stands within about 12 ft, so drawing them would draw one bunker twice. 9 could not be checked,
  and 1 (a second cube) has an unproven position.
- **8 bunkers the video saw in the near half** that the mirror copy does not reproduce. If you start from the
  south end these are on YOUR half, and the map does not show them:

| App id | Type | Where it would be on your half (x, y ft) | App's name | Nearest piece on this map |
|---|---|---|---|---|
| E420 | brick | 7.2, 9.9 | Center brick three | BRICK 1, 8.2 ft away |
| E421 | can | 13.6, 16.4 | Center can four | CAKE 4, 4.7 ft away |
| E424 | dorito | 35.4, 27.7 | Dorito one | CAKE 2, 4.3 ft away |
| E425 | can | 22.2, 38.7 | Dorito can two | TEMPLE 2, 11.9 ft away |
| E430 | can | -35.7, 6.5 | Home can | S2, 6.9 ft away |
| E432 | cake | -10.9, 26 | Center cake two | CAN 5, 5.9 ft away |
| E433 | can | -28.9, 20.3 | Snake can two | S1, 12.8 ft away |
| E435 | dorito | 43.8, 11.8 | Dorito two | CAKE 6, 6.6 ft away |

  Three more near-half bunkers happen to sit where the mirror copy puts something: E423 (dorito, 1.2 ft from D4),
  E429 (brick, 0.4 ft from TEMPLE 1, so the type differs) and E434 (type unknown, 4.9 ft from HOME).

---

## Sunol Paintball: turf speedball field

### What is known

| Fact | Where it comes from |
|---|---|
| The venue is at 7900 Vallecitos Rd, Sunol CA | sunolpaintball.com [8] |
| It had no airball field for years: player reviews from 2012 and 2014 say so, and so does a forum thread the search engine dates to about early 2020 | PbNation [9][10] (search-result excerpts; the pages would not open) |
| An airball field for advanced speedball players was added later; the venue then had 4 fields | A visitor review quoted by paintballfields.org [11]. Google's page for the venue also lists "airball field" as a topic in 4 reviews [13] |
| The venue runs an airball club called "The Arena" | The Instagram profile @thearenapaintball, as shown in search results [12] |
| The venue's site says nothing about the field's size, surface or layout | sunolpaintball.com home, self-equipped and walk-on policy pages, read 2026-12-16 [8] |
| The field is old football turf (the yard numbers and hash marks still show) inside netting on all four sides, next to the buildings | The drone frame Blaze sent; the Google Maps aerial view [13] |
| The layout is mirrored across the 50: snake along the side by the buildings, doritos along the far side, a diamond of beams and big bricks in the middle | The drone frame Blaze sent |
| A public aerial picture of the same field shows a **different** layout (an X on each 50, a V of beams in the middle). A trace of that picture laid over the drone frame matches only along the snake (25 of 54 bunkers within 5 ft). So this field gets re-set: the map is right only while the bunkers stay where the frame shows them | Google Maps aerial view [13], date not shown; checked by laying one trace over the other |
| A regulation NXL field is 150 × 120 ft, and league layouts change often | propaintball.com, Feb 2024 [14] |

### How the map was made

1. **Source:** one frame of a drone video of the field that Blaze sent (it looks like the "SUNOL Paintball - 1st
   Anniversary Battles" video, about a year old). The date of the frame is not known.
2. **Scale and angle** come from the football markings on the turf (hash marks 1 yard apart, numerals 6 ft tall):
   a camera model was fitted to them, good to about 1.5 %.
3. **Each bunker** was fitted in the frame (outline on the ground and height), then each pair across the 50 was
   averaged. 24 pairs agree to 2.1 ft (median), 3.5 ft at worst. Bunkers sit within about 2 ft of where
   the frame shows them, up to 4 ft at the back corners.
4. **Size:** 151 ft between the two start bricks (measured, ±3 ft); 120 ft wide as drawn (the bunkers span 95 ft;
   the nets stand further out, the painted boundary cannot be seen).

### What is guessed

- **That the field still looks like the frame.** See the aerial picture above: it has been re-set at least once.
  Walk it with the walk-the-field page, or fix it in the editor on site.
- **MINI CAN.** The two small cans by the dorito-side 50 are not a mirror pair: ours stands 14 ft from the 50,
  theirs 5 ft. This format mirrors every piece, so both are drawn 9.5 ft from the 50: each about 4.5 ft off.
  (field.js can now hold one-off pieces with `solo: true`; the exact trace with both cans where they stand is
  sunol/SUNOL-LAYOUT.json in the build folder. The editor and the walk page do not handle `solo` yet.)
- **Shapes the catalog lacks.** KNUCKLE 3 and 4 are boxes about 3.7 ft square, drawn as small round cans (3.3 ft).
  KNUCKLE 1 is a low three-sided block, drawn as a small dorito, which is bigger than the real block.
- **Five small moves** so that no two bunkers overlap on the map: KNUCKLE 1 by 2 ft, the others by less than half a
  foot (listed in the table).
- **The names** are made up for the map, not your team's. Rename them in the editor.

### Bunkers and their names (your half; theirs are "their …")

| # | Callout | Spoken | Piece | x, y (ft) | In the frame |
|---|---|---|---|---|---|
| 1 | SC | snake corner | Brick | -37.5, 57.7 | brick across the end of the snake; moved 0.2 ft toward our base so it does not overlap its neighbour on the map |
| 2 | S1 | snake one | Snake beam | -39.5, 51 | snake beam 1 |
| 3 | KNUCKLE 1 | knuckle one | Small dorito | -44, 43.9 | low three-sided block on the outside of the snake; moved 2 ft outward and 0.6 ft toward the 50 so it does not overlap its neighbour on the map |
| 4 | S2 | snake two | Snake beam | -39.5, 39 | snake beam 2 |
| 5 | KNUCKLE 2 | knuckle two | Brick | -42.5, 32 | brick across the snake, sticking out toward the net |
| 6 | S3 | snake three | Snake beam | -39.5, 25.5 | snake beam 3 |
| 7 | KNUCKLE 3 | knuckle three | Small can | -42.5, 20.5 | tall box about 3.7 ft square on the outside of the snake (catalog has no small box: the 3.3 ft round Tree is the nearest size) |
| 8 | S4 | snake four | Snake beam | -39.5, 15.5 | snake beam 4 |
| 9 | KNUCKLE 4 | knuckle four | Small can | -42.5, 7 | tall box about 3.7 ft square on the outside of the snake, the last cover before the 50 |
| 10 | S50 | snake fifty | Snake beam | -39.5, 5 | snake beam 5, ends on the 50 |
| 11 | TOWER | tower | Temple | -20.5, 63 | tall temple (about 7.5 ft high) |
| 12 | HOME | home | Temple | 0, 63.5 | temple 12 ft in front of the start brick |
| 13 | BACK CAN | back can | Can | 20, 64 |  |
| 14 | BRICK | brick | Brick | -7, 46 | two-tone brick, long side across the field |
| 15 | TEMPLE | temple | Temple | -28, 34.5 |  |
| 16 | CAN | can | Can | 21, 26.5 | auto name CAN |
| 17 | D1 | dorito one | Medium dorito | 35.5, 60 | medium dorito |
| 18 | D2 | dorito two | Small dorito | 45.5, 46.5 | small dorito |
| 19 | D3 | dorito three | Medium dorito | 34, 34 | medium dorito |
| 20 | BOX | box | Temple | 42, 25 | upright box about 5 x 3 ft and 6.5 ft tall |
| 21 | D4 | dorito four | Medium dorito | 44.5, 6.5 | medium dorito next to the 50 |
| 22 | CENTER D | center dorito | Giant brick, on the 50 | 10.4, 0 | big brick on the 50, dorito side of the centre; moved 0.4 ft outward so it does not overlap its neighbour on the map |
| 23 | CENTER S | center snake | Giant brick, on the 50 | -11.8, 0 | big brick on the 50, snake side of the centre; moved 0.3 ft outward so it does not overlap its neighbour on the map |
| 24 | CENTER | center | Temple | 0, 13.9 | temple at the point of the centre diamond that faces each base; moved 0.4 ft toward our base so it does not overlap its neighbour on the map |
| 25 | BEAM D | beam dorito | Snake beam | 3.5, 6.5 | beam of the centre diamond, dorito side |
| 26 | BEAM S | beam snake | Snake beam | -4, 6 | beam of the centre diamond, snake side |
| 27 | MID CAN | mid can | Small can, on the 50 | 0.5, 0 | small can in the middle of the diamond |
| 28 | 50 CAN | fifty can | Small can, on the 50 | -29, 0 | small can on the 50, 10 ft inside the snake |
| 29 | MINI CAN | mini can | Small can | 30, 9.5 | small can by the dorito-side 50; ours stands 14 ft from the 50, theirs 5 ft |

Plus `BASE` and `their BASE`, 3 ft inside each end line.

<!-- names:sunol -->
```
SC · S1 · KNUCKLE 1 · S2 · KNUCKLE 2 · S3 · KNUCKLE 3 · S4 · KNUCKLE 4 · S50 · TOWER · HOME · BACK CAN · BRICK · TEMPLE · CAN · D1 · D2
D3 · BOX · D4 · CENTER D · CENTER S · CENTER · BEAM D · BEAM S · MID CAN · 50 CAN · MINI CAN · BASE
```

The aerial-picture trace that this replaces, kept for comparison (not used by the HUD):

<!-- old-aerial:sunol -->
```json
{"name":"Sunol airball \u00b7 aerial estimate, not measured","width":120,"length":150,"pieces":[{"type":"can","x":-36.6,"y":61.5,"rot":0,"label":"SC"},{"type":"can","x":40.7,"y":61.3,"rot":0,"label":"DC"},{"type":"can","x":0.3,"y":60.8,"rot":0,"label":"HOME"},{"type":"can","x":-17.2,"y":56.2,"rot":0},{"type":"mdorito","x":22.5,"y":55.9,"rot":0},{"type":"dorito","x":45.2,"y":47.5,"rot":0},{"type":"snake","x":-41.2,"y":45,"rot":90},{"type":"brick","x":29.6,"y":42.4,"rot":0},{"type":"can","x":-44.4,"y":40.3,"rot":0},{"type":"snake","x":-41.2,"y":35,"rot":90},{"type":"can","x":-8.5,"y":33.8,"rot":0},{"type":"dorito","x":44.8,"y":33,"rot":0},{"type":"temple","x":-46.5,"y":28.3,"rot":0},{"type":"snake","x":-41.2,"y":25,"rot":90},{"type":"can","x":20.3,"y":24.9,"rot":0},{"type":"temple","x":-24.7,"y":18.1,"rot":0},{"type":"dorito","x":44.9,"y":16.9,"rot":0},{"type":"temple","x":4.1,"y":16.1,"rot":0},{"type":"can","x":-47.1,"y":15.9,"rot":0},{"type":"snake","x":-41.2,"y":15,"rot":90},{"type":"can","x":27.7,"y":13.3,"rot":0},{"type":"snake","x":11.2,"y":12.6,"rot":128,"label":"V 1"},{"type":"can","x":-9.8,"y":7.3,"rot":0},{"type":"snake","x":-41.2,"y":5,"rot":90},{"type":"snake","x":17.4,"y":4.7,"rot":128,"label":"V 2"},{"type":"can","x":-28.9,"y":0,"rot":0,"mid":true},{"type":"can","x":12,"y":0,"rot":0,"mid":true},{"type":"brick","x":25.8,"y":0,"rot":0,"mid":true},{"type":"mdorito","x":42.2,"y":0,"rot":0,"mid":true}]}
```

---

## Fix it on site (10 to 15 minutes, on your phone)

You need the editor page: `https://YOUR-SITE/editor?room=YOUR-ROOM`, with the same room name as on your glasses.
Do this before the first game of the day, standing on the field.

**0. Get the right field into the editor.** The name box at the top should say "Maui speedball …" or
"Sunol speedball …". If it says "Template", the editor has not been given the field yet: tap **Paste JSON**, paste
the block for your field from the end of this page, tap **Load this JSON**. (Once the HUD's field picker is in
place it should put the map there for you. That is a job for Claude, see "For whoever wires this into the HUD".)

**1. Stand at the right end.** The map shows YOUR half at the bottom and the snake side on the LEFT.
Stand on your base and face their base.
- Snake side on your left: this is the end the map is drawn from. Carry on.
- Snake side on your right: at this end the map is a left-right mirror image of what you see. The editor cannot
  flip it. Walk to the other end and do the check from there. (Maui: the snake side is the rock embankment with
  the long beam chain. Sunol: the snake runs along the side next to the buildings.)

**2. Set the size.** Pace the short side and the long side (one long step is about 3 ft; a snake beam is about
10 ft). Type the numbers into **W** and **L**. The dots on the map are 10 ft apart. Changing W and L moves the
edge of the field only. It does not move the bunkers. If your numbers are more than about 10 ft away from the
map's, expect every bunker to be off by the same proportion.

**3. Walk your half, bunker by bunker, from your base to the 50.** (Maui: first look for the long beam on the
dorito side, BEAM 1 and BEAM 2. If there is no beam there, delete both.) For each real bunker, find it on the
bottom half of the map:
- In the wrong place: tap **Select**, then drag it. It moves in half-foot steps.
- The wrong shape: tap it, **Delete**, then tap the right shape in the row of buttons and tap the spot.
- Missing from the map: tap its shape in the row of buttons, then tap where it stands.
- On the map but not on the field: tap it, **Delete**.
- Standing on the center line: tap it, then **On the 50: on**.
- Turned the wrong way: **Rotate** turns it 15° at a time.

**4. Name what your team names.** Tap a bunker, **Name…**, type what you call it (10 letters at most). Leave it
blank and the HUD names it itself: S1, S2 … up the snake, D1, D2 … up the dorito side, CAN 3, CAKE 2 and so on,
counted from your base. Jarvis says and hears the names shown here.

**5. Look at the top half.** It is the mirror image of yours.
- **Sunol:** the real field is mirrored, so the top half should now be right too. Walk to the 50 and check two or three of their bunkers.
- **Maui:** the two ends are *not* mirror images of each other, so the top half will be wrong in places even
  after you fix yours, and the editor cannot fix that. Decide which half matters more to you today. Fixing YOUR
  half makes "I'm in …" and the cover advice right. To make THEIR half right instead: for each of their bunkers,
  note how far past the 50 it stands and how far left or right, and put it on the bottom half at that same
  distance from the 50 and the same left or right.

**6. Tap Save to room.** The glasses pick it up at once.

**7. Check on the lens.** Put the glasses on, stand on your base, and compare the map with the field. If
something is off, go back to step 3.

If the map is so far off that fixing takes longer than starting over: **Clear all**, then do step 3 for every bunker on your half.

### What the editor cannot fix (tell Claude)

1. **Starting from the other end.** The map is always drawn with the snake side on the left. From the end where
   the snake is on your right, the lens map is left-right mirrored. The HUD needs a "snake on my left / right" choice.
2. **A field that is not a mirror image of itself (Maui).** The map format holds one half and mirrors it. It
   needs a way to place a bunker on one half only.

---

## For whoever wires this into the HUD

`public/fields.js` gives `window.FIELDS` in a page and `module.exports` in Node:

```
FIELDS = { list: ['maui', 'sunol'],
           maui:  { id, name: 'MAUI',  title, layout, mapped: false, note, lensNote },
           sunol: { id, name: 'SUNOL', title, layout, mapped: false, note, lensNote } }
```

- `layout` is what `FIELD.load()` accepts, and `FIELD.validate(layout)` returns it unchanged, key for key. So
  `JSON.stringify(FIELD.validate(roomLayout)) === JSON.stringify(FIELDS[id].layout)` tells you a room is still on
  the untouched estimate, and the lens should keep showing `lensNote` (`mapped` is false for both).
- `note` is one sentence for the phone or the start screen (at most 90 characters). `lensNote` is at most 28
  characters, upper case.
- The data is frozen. Work on what `FIELD.load()` or `FIELD.validate()` returns.
- Checks: `node tests/test_fields.js`. It checks the data, the geometry, the names, the lines of sight, and that
  this page carries the same layouts and names. It cannot check a map against the real field.

A two-button field choice in `hud.html`. `F`, `ROOM` and `losCache` are names that page already has. I dropped
exactly this into a throw-away copy of `hud.html` and drove it in Chrome (8 checks passed); it is not in the real page.

```js
// after <script src="field.js"></script> add <script src="fields.js"></script>
var FS = window.FIELDS, BASE_ROOM = ROOM, fieldId = FS.list[0], mapNote = '';
try { var kept = localStorage.getItem('shud.field'); if (FS.list.indexOf(kept) >= 0) fieldId = kept; } catch (_) {}
ROOM = BASE_ROOM + '-' + fieldId;              // one room per field: a room keeps one layout

function pickField(id) {                       // the MAUI and SUNOL buttons: pickField('maui'); loadLayout();
  if (FS.list.indexOf(id) < 0) return;
  fieldId = id; try { localStorage.setItem('shud.field', id); } catch (_) {}
  ROOM = BASE_ROOM + '-' + id;
}
function useLayout(roomLayout) {               // in place of both  F.load(m.layout || F.TEMPLATE); losCache.at = 0;
  var f = FS[fieldId], L = roomLayout || f.layout;
  F.load(L); losCache.at = 0;
  var untouched = JSON.stringify(F.validate(L)) === JSON.stringify(f.layout);
  mapNote = untouched && !f.mapped ? f.lensNote : '';   // draw mapNote on the lens; show f.note on the start screen
  if (!roomLayout) fetch('layout?room=' + ROOM, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ layout: f.layout }) }).catch(function () {});   // so /editor and /spotter open on this field
}
```

- The choice is remembered in `localStorage` under `shud.field`, next to `shud.view`. A HUD that is already live
  must reconnect after `pickField` (the room changed); the spotter and editor links need the same room name.
- Without a room per field, a map fixed at Maui would load at Sunol.
- Once someone saves a changed layout from the editor, `mapNote` goes empty: the note is about the untouched estimate.
- The demo's marks sit at template coordinates; on these fields they should come from `FIELD.SPOTS`.

How the conversion was done (Maui): `x = (v − 0.5) × 100`, `y = (0.5 − u) × 130` for the far half (`u < 0.5`),
rounded to 0.1 ft; bunkers within about 4 ft of the 50 are put on the 50; every other change is in the "What
changed" column above. Sunol: see "How the map was made".

---

## Sources

1. Maui Now, "Paintball Business Opens in Olowalu", 15 Jan 2013: https://mauinow.com/2013/01/15/paintball-business-opens-in-olowalu/ (the opening; no speedball field mentioned)
2. PbNation field page for Maui Paintball: https://www.pbnation.com/reviews/fields/5043/maui_paintball/ (July 2013 review, as excerpted by the search engine; the page did not open for me)
3. TripAdvisor, Maui Paintball reviews: https://www.tripadvisor.com/Attraction_Review-g60634-d4013985-Reviews-or30-Maui_Paintball-Lahaina_Maui_Hawaii.html (April 2015 review: speedball field with inflatable bunkers)
4. Maui Family Magazine, "Maui Paintball Summer Camps", 15 Apr 2018: https://mauifamilymagazine.com/maui-paintball-summer-camps/ (lists a new speedball field)
5. Maui Paintball: https://www.mauipaintball.com/ , https://mauipaintball.com/directions/ , https://mauipaintball.com/faq/ (no field size, layout or change schedule)
6. Google Maps, satellite view at the pin the venue's directions page links to: https://maps.google.com/?cid=10656182081306983793 (the clearing, its size against the scale bar, the bunkers in it; viewed 2026-12-16, picture date not shown)
7. The iPhone app's Maui model, not public: `jarvis-paintball-app/Packages/JarvisCore/Sources/FieldModel/Resources/maui_field_model_v4.json`, its source `Packages/JarvisCore/reference/model_v4/maui_field_model_v4.py`, the names in `Packages/HUDKit/Sources/HUDCore/Resources/maui_callouts_v4.json`, the demo scale in `Packages/HUDKit/Sources/HUDCore/HUDFrame.swift`. The model file names YouTube videos as its footage; I did not open them.
8. Sunol Paintball: https://www.sunolpaintball.com/ , https://sunolpaintball.com/self-equipped/ , https://sunolpaintball.com/new-walk-on-self-equipped-player-policy/ (address; no field size or layout)
9. PbNation field page for Sunol Paintball: https://www.pbnation.com/reviews/fields/385/sunol_paintball/ (2012 and 2014 reviews note there is no airball field; search-result excerpt)
10. PbNation forum thread "Bay Area": https://www.pbnation.com/showthread.php?t=6006433 (about early 2020: no airball at Sunol, three fields; search-result excerpt)
11. paintballfields.org, California: https://paintballfields.org/state/california (quotes a visitor review: an airball field was added, 4 fields)
12. Instagram, @thearenapaintball: https://www.instagram.com/thearenapaintball/ (profile text as shown in search results: the venue's airball club; the page did not open for me)
13. Google Maps, aerial view of the venue at 37.5947, -121.8494: https://www.google.com/maps/place/Sunol+Paintball/@37.595022,-121.8490933,117m/data=!3m1!1e3 (the turf field, the netting, the layout, all the measurements; viewed 2026-12-16, picture date not shown; the place page lists "airball field" as a review topic)
14. ProPaintball, "Intro to Pro Paintball Fields", 8 Feb 2024: https://propaintball.com/nxl-field-size/ (NXL field 150 × 120 ft; layouts change often)

No picture from any of these is stored in this project. The two maps are positions read from them.

---

## The two layouts as JSON (for the editor's Paste JSON button)

Maui:

<!-- layout:maui -->
```json
{"name":"Maui speedball · video estimate, not measured","width":100,"length":130,"pieces":[{"type":"can","x":19.2,"y":60.5,"rot":0},{"type":"brick","x":-0.4,"y":56.6,"rot":0,"label":"HOME"},{"type":"temple","x":-1.1,"y":48.5,"rot":0},{"type":"dorito","x":33,"y":47.7,"rot":0},{"type":"dorito","x":38.1,"y":41.5,"rot":0},{"type":"can","x":-13.9,"y":41.2,"rot":0},{"type":"can","x":-30.4,"y":39.5,"rot":0},{"type":"can","x":6.7,"y":36.8,"rot":0},{"type":"dorito","x":41,"y":34.3,"rot":0},{"type":"cake","x":-4.5,"y":33.8,"rot":0},{"type":"temple","x":28.5,"y":28.6,"rot":0},{"type":"cake","x":37.7,"y":24.1,"rot":0},{"type":"can","x":-16.1,"y":23.3,"rot":0},{"type":"snake","x":27.9,"y":20.7,"rot":86,"label":"BEAM 1"},{"type":"cake","x":42.5,"y":20.2,"rot":0},{"type":"snake","x":-41.7,"y":20,"rot":90},{"type":"cake","x":10.4,"y":19.9,"rot":0},{"type":"cake","x":-2.2,"y":18.2,"rot":0},{"type":"brick","x":3.4,"y":17.2,"rot":0},{"type":"can","x":-12.9,"y":17,"rot":0},{"type":"can","x":30.8,"y":16.6,"rot":0},{"type":"cake","x":39.1,"y":16.5,"rot":0},{"type":"brick","x":-5.5,"y":10.9,"rot":0},{"type":"snake","x":27.1,"y":10.7,"rot":86,"label":"BEAM 2"},{"type":"snake","x":-41.7,"y":10,"rot":90},{"type":"brick","x":-46.5,"y":8.3,"rot":90,"label":"WING"},{"type":"dorito","x":40.8,"y":3.8,"rot":0},{"type":"temple","x":-47.4,"y":0,"rot":0,"mid":true,"label":"CUBE"},{"type":"snake","x":-41.3,"y":0,"rot":90,"mid":true},{"type":"brick","x":-38.6,"y":0,"rot":90,"mid":true,"label":"WING 50"},{"type":"can","x":-14,"y":0,"rot":0,"mid":true},{"type":"cake","x":2.7,"y":0,"rot":0,"mid":true,"label":"CENTER"},{"type":"temple","x":26.3,"y":0,"rot":0,"mid":true}]}
```

Sunol:

<!-- layout:sunol -->
```json
{"name":"Sunol speedball · drone photo, not measured","width":120,"length":151,"pieces":[{"type":"brick","x":-37.5,"y":57.7,"rot":8,"label":"SC"},{"type":"snake","x":-39.5,"y":51,"rot":90},{"type":"dorito","x":-44.0,"y":43.9,"rot":-17,"label":"KNUCKLE 1"},{"type":"snake","x":-39.5,"y":39,"rot":90},{"type":"brick","x":-42.5,"y":32,"rot":3,"label":"KNUCKLE 2"},{"type":"snake","x":-39.5,"y":25.5,"rot":90},{"type":"tree","x":-42.5,"y":20.5,"rot":0,"label":"KNUCKLE 3"},{"type":"snake","x":-39.5,"y":15.5,"rot":90},{"type":"tree","x":-42.5,"y":7,"rot":0,"label":"KNUCKLE 4"},{"type":"snake","x":-39.5,"y":5,"rot":90},{"type":"temple","x":-20.5,"y":63,"rot":0,"label":"TOWER"},{"type":"temple","x":0,"y":63.5,"rot":0,"label":"HOME"},{"type":"can","x":20,"y":64,"rot":0,"label":"BACK CAN"},{"type":"brick","x":-7,"y":46,"rot":-1},{"type":"temple","x":-28,"y":34.5,"rot":0,"label":"TEMPLE"},{"type":"can","x":21,"y":26.5,"rot":0},{"type":"mdorito","x":35.5,"y":60,"rot":-43},{"type":"dorito","x":45.5,"y":46.5,"rot":35},{"type":"mdorito","x":34,"y":34,"rot":55},{"type":"temple","x":42,"y":25,"rot":0,"label":"BOX"},{"type":"mdorito","x":44.5,"y":6.5,"rot":43},{"type":"gbrick","x":10.4,"y":0,"rot":0,"mid":true,"label":"CENTER D"},{"type":"gbrick","x":-11.8,"y":0,"rot":0,"mid":true,"label":"CENTER S"},{"type":"temple","x":0,"y":13.9,"rot":0,"label":"CENTER"},{"type":"snake","x":3.5,"y":6.5,"rot":-58,"label":"BEAM D"},{"type":"snake","x":-4,"y":6,"rot":54,"label":"BEAM S"},{"type":"tree","x":0.5,"y":0,"rot":0,"mid":true,"label":"MID CAN"},{"type":"tree","x":-29,"y":0,"rot":0,"mid":true,"label":"50 CAN"},{"type":"tree","x":30,"y":9.5,"rot":0,"label":"MINI CAN"}]}
```
