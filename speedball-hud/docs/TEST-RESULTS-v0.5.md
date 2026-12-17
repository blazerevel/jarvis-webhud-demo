# Speedball HUD v0.5: test results (17 Dec 2026)

All runs on one machine: desktop Chrome (headless), a fake microphone and compass, a local server. The logs are in
`logs/` (v0.5 files). **Nothing here was run on the glasses, a phone, a real microphone or a real field.**

| Suite | Command | Result |
|---|---|---|
| Lens rules (the glasses page; includes the new `v05` section) | `python3 tests/test_lens_rules.py` | **390 / 390** |
| Lens, v0.5 section alone (ghosts, stack step, sight cone, lane tone, quiet map) | `python3 tests/test_lens_rules.py v05` | 14 / 14 |
| Regression (fixed bugs stay fixed) | `python3 tests/test_regression.py` | 44 / 44 |
| Camera test page | `python3 tests/test_camera_page.py` | 19 / 19 |
| Callouts, unit | `node tests/test_callouts.js` | 1938 / 1938 |
| Callouts, server | `node tests/test_callouts_server.js` | 137 / 137 |
| Callouts, real browser + spotter page | `tests/run_with_v03_lens.sh tests/test_callouts_server.py` | 44 / 44 |
| Voice (Jarvis) | `node tests/test_voice.js` | 318 / 318 |
| Fields (Maui, Sunol) | `node tests/test_fields.js` | 77 / 77 |
| One-off pieces (`solo`) | `node tests/test_field_solo.js` | 16 / 16 |
| Field model repro | `node tests/repro_09_field_model.js` | 7 / 7 |
| How-to page (every listed phrase, and "two on D2" makes two marks) | `node tests/test_guide.js` | 45 / 45 |
| Glasses check page | `python3 tests/test_check_page.py` | 66 / 66 |
| Map editor with both fields | `python3 tests/test_editor_fields.py` | 15 / 15 |
| Walk-the-field page | `python3 tests/test_walk_page.py` | 77 / 77 |
| Walk mapper maths | `node tests/test_walkmap.js` | 106 / 106 |
| Server repros 01, 06, 07, 08, 20 | `node tests/repro_*.js` | 12 / 12 |
| Two lenses, one room, real server (smoke) | `coord/smoke/smoke_two_lenses.py` (outside this folder) | 10 / 10 |

## Do the checks catch broken code? (planted bugs)

| Group | Result |
|---|---|
| `public/callouts.js` and `server.js` (`node tests/planted_callouts.js`) | 114 / 114 caught |
| `public/spotter.html` (same script, `spotter`, run in a copy with the v0.3 lens its browser test needs) | 7 / 7 caught |
| `public/voice.js` (`node tests/planted_voice.js`) | 84 / 84 caught |
| Lens (`python3 tests/planted_bugs.py`): the 10 bugs whose code changed in v0.5 and the 9 new v0.5 bugs | 19 / 19 caught |

Not re-run for v0.5: the other 136 planted lens bugs (their code did not change), and the Python REVIEW repro scripts
that need the v0.3 lens.

## What the tests changed in v0.5 (so the reviewer can check none was weakened)

- The suite's own model of each mark (`MARKHITS`, `OVERLAPS`, `WHOLE`) now uses the v0.5 sizes and the stack step `k`
  the page records for each mark. Ghosts are added to the "no mark on another mark" model.
- "Enemy marks bigger than any bunker" became "enemy marks are small, 20 to 32 px across, in red" (Blaze's call).
- Colour checks use red #FF6152 and #FF8A7D. The red is found by its proportions (green and blue about 0.38 and 0.32
  of the red), so the lighter-red age words are never counted as a mark.
- The shooter's ring: 22 px out (was 32). Lanes start 15 px from a mark (was 25), 28 px from the shooter (was 38).
- Turning your head: the comparison leaves out 154 px round you (your marker and your sight cone turn); every mark
  must still stay where it is.
- Your arrow is measured inside its black disc only (the cone's rays begin 26 px out).
- Age tags: the page has a third ring of places, further out, because small marks pack tighter.
