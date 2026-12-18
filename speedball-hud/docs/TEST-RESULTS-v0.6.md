# Speedball HUD v0.6: test results (17 to 18 Dec 2026)

All runs on one machine: desktop Chrome (headless), a fake microphone and compass, a local server. The logs are in
`logs/` (the 2026-12-18 files). **Nothing here was run on the glasses, a phone, a real microphone or a real field.**

| Suite | Command | Result |
|---|---|---|
| **The v0.6 lens** (the Dec 17 spec, on the page: layout, mirror, players, you, HEARD, spoken callouts, the phone bar, NO LINK, status, the compass's turn, fuzz, missing modules, repaint-on-change, speed) | `python3 tests/test_lens_v06.py` | **185 / 185** |
| The v0.5 lens suite, in the parked ring view (the machinery both views share) | `python3 tests/test_lens_rules.py` | 311 / 311 (42 skipped: see below) |
| Regression (fixed bugs stay fixed) | `python3 tests/test_regression.py` | 44 / 44 |
| Camera test page | `python3 tests/test_camera_page.py` | 19 / 19 |
| Callouts, unit (new: "ours" / "theirs"; Maui and Sunol tables in the v0.6 names) | `node tests/test_callouts.js` | 1939 / 1939 |
| Callouts, server | `node tests/test_callouts_server.js` | 137 / 137 |
| Callouts, real browser + spotter page | `tests/run_with_v03_lens.sh tests/test_callouts_server.py` | 44 / 44 |
| Voice (Jarvis) | `node tests/test_voice.js` | 318 / 318 |
| Fields (Maui, Sunol from `layout_final.json`) | `node tests/test_fields.js` | 77 / 77 |
| One-off pieces (`solo`) | `node tests/test_field_solo.js` | 16 / 16 |
| Field model repro | `node tests/repro_09_field_model.js` | 7 / 7 |
| How-to page (every listed phrase, on both fields) | `node tests/test_guide.js` | 49 / 49 |
| Glasses check page | `python3 tests/test_check_page.py` | 66 / 66 |
| Map editor with both fields | `python3 tests/test_editor_fields.py` | 15 / 15 |
| Walk-the-field page | `python3 tests/test_walk_page.py` | 77 / 77 |
| Walk mapper maths (its tables in `docs/WALK-MAPPING.md` re-run: the names column moved by 1 point on new field names) | `node tests/test_walkmap.js` | 106 / 106 |
| Server repros 01, 06, 07, 08, 20 | `node tests/repro_*.js` | 12 / 12 |
| Two lenses, one room, real server (smoke) | `coord/smoke/smoke_two_lenses.py` (outside this folder) | 10 / 10 |

## Do the checks catch broken code? (planted bugs)

| Group | Result |
|---|---|
| The v0.6 lens (`python3 tests/planted_v06.py`): 26 bugs, each planted in a copy of the folder, after an unchanged copy passes every check used | **26 / 26 caught** |
| `public/callouts.js` and `server.js` (`node tests/planted_callouts.js`) | 114 / 114 caught |

Not re-run for v0.6: `tests/planted_voice.js` (voice.js did not change) and the 155 planted v0.5 lens bugs
(`tests/planted_bugs.py`: they plant bugs in the v0.5 full-field picture, which v0.6 replaced; the ring view they can
still reach did not change). The spotter group of `planted_callouts.js` needs the v0.3 lens harness, as in v0.5.

## The v0.5 lens suite in v0.6

`tests/test_lens_rules.py` was written for the v0.5 full-field picture. The full field is now the spec's lens, so the
suite runs every section in the parked ring view (`HUD_V05_VIEW=ring`, the default), which still draws the v0.5
picture. To make sure that hides nothing:

- Both versions were run side by side, every section, in ring mode: the published v0.5 (branch
  `speedball-hud-v0.5`, caf9c95) and v0.6. **The same checks pass and the same checks fail in both** (log:
  `logs/test_lens_rules-ring-v0.5-vs-v0.6-2026-12-18.log`). The only differences were in the `lead` section, whose
  timing checks drift when two runs share two cores; run alone, both pass 13 / 13.
- The 42 checks that fail in ring mode on v0.5 too ask for the full field (its rows, marks, arrow, layout). They are
  listed in `tests/fixtures/v05-ring-mode-skips.txt` and reported as SKIP. The sections `crowd`, `v05` and `flip` are
  about the v0.5 full-field picture only (and name the v0.5 bunkers); they are not run in ring mode unless asked for.
- Pages a section opens by its own address stay in the full field (v0.6). In the `lead` and `late` sections five
  checks read the v0.5 message row there; they now also accept where v0.6 shows the same thing (the phone's VOICE chip,
  the new count, the heard dot and HEARD, NO LINK). Each such change says "v0.6 full field" in the check's name.

## What the tests changed in v0.6 (so the reviewer can check none was weakened)

- `test_fields.js`: solo pieces (one bunker, no twin) are counted once, mirrored by name, and left out of the
  lane-mirror check; two lengths of one snake may overlap at a bend by no more than the tube is thick (Maui S3 / S4
  0.79 ft, S4 / S50 0.80 ft; Sunol S2 / S3 0.10 ft).
- `test_callouts.js`: the Maui and Sunol tables use the v0.6 names, plus Blaze's way of calling ("ours snake one",
  "theirs snake two", "two theirs dorito two", "one of ours is out", "that is ours" is nothing); the fixtures were
  regenerated (`--write-fixtures`). The two v0.5 drone-photo Sunol layouts stay as extra test layouts.
- `test_regression.py`: no LIVE label (the spec), no NO SPOTTER label, a shot is said (not drawn), the how-to page's
  marker is the green triangle.
- `test_guide.js` is unchanged; the guide's phrases changed ("He moved to D3": Sunol has no D4 now; "Theirs snake
  two", "Ours snake one" added).
- `docs/WALK-MAPPING.md`: the tables are this run's numbers.
- The planted-bug harness once reported 8 bugs as missed: a run that stopped early had left its server on the shared
  port, and the next runs tested that other copy. Now every run gets its own port, `test_lens_v06.py` refuses a port
  that is already in use and always stops its server, and the harness first proves an unchanged copy passes.
