# v0.6 lens harness (canvas, no browser)

Draws `public/hud.html` into a 600 × 600 canvas in Node (a small fake DOM, `fakedom.js`) and checks every picture.

Needs one package that the HUD itself does not: `@napi-rs/canvas` (install it in a scratch folder and point
`NODE_PATH` at its `node_modules`, so nothing is added to the HUD's own package.json). `test_lens_v06.js` also looks
in `LENS_CANVAS_MODULES`, `/home/user/hudtest/node_modules` and the repo's own `node_modules`.

```
node tests/test_lens_v06.js                                                    # the v0.6 lens rules (see below)
NODE_PATH=/path/to/scratch/node_modules node tests/lens_harness/check.js       # overlaps, demo: Maui and Sunol, both sides, 5 moments + a heard callout
NODE_PATH=/path/to/scratch/node_modules node tests/lens_harness/checklive.js   # overlaps, live: 5 v 5 from a fake server, incoming, link lost
node tests/lens_harness/parse.js . maui "two on maya one" "can fifty dorito"     # how a callout parses on a field
```

Each prints its findings and exits 1 if there is any (`problems N` for check/checklive, `TOTAL passed / checks`
for test_lens_v06.js). Pictures go to `tests/lens_harness/out/` and `live/`; test_lens_v06.js writes them only when
`LENS_OUT=<folder>` is set. `LENS_PUB=<folder>` points test_lens_v06.js at another copy of `public/` (a planted bug).

## The files

- `recorder.js` notes every draw call on every 2d canvas (paths in screen pixels after the transform, arcs and
  curves sampled, miter tips, line width, colour, alpha, blur, dash, text with its box). The cached field layer is
  kept separately: `frame(hud)` gives `{ main, layer, layerCanvas }`. Works in Node and in a browser (`LensRecorder`).
- `checklib.js` the overlap check. With a recorded frame it measures **the ink actually drawn**: each bunker is its
  sharp (unblurred, undashed, full-alpha) strokes and fills on the field layer, assigned to the nearest bunker
  centre; distances are point/segment to the stroked outline minus half the line width, inside a closed shape counts
  as touching, and miter tips are included. Margins: a "seen now" mark needs 6.5 px clear of any ink, an older mark
  8.5 px, his marker 15 px; bunker on bunker needs a gap > 0, bunker on a snake tube > −0.5 px (tubes on tubes are
  not checked: snakes join). Base boxes, mark on mark, words past the 40 px margin, words on the map (only the faint
  50 may be there) and words on words are checked too. It says how many bunkers it found no ink for.
  Without a frame it falls back to the old circumscribed-circle test (that over-reports: a corner of a square
  reaches only part of the way to its circle, which is how a mark 17.6 px from HOME's centre was reported as on it).
  Works in Node and in a browser (`LensCheck`).
- `v06rules.js` the v0.6 rule set, shared by `tests/test_lens_v06.js` (Node) and the `v06` section of
  `tests/test_lens_rules.py` (browser, needs Playwright). Works in Node and in a browser (`LensV06`).
- `check.js`, `checklive.js` the overlap runs, now with the recorder.
- `fakedom.js` the fake DOM and clock; `make(pub, query, { record: true })` watches every canvas.

The rules are written to stay true when the HUD gains words (GPS WEAK) or marks (camera pings, rings, outlines):
no exact pixel or word counts, colours by hue (blue/green/red/white), places by strip and order.
