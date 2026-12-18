# Speedball HUD v0.6: test results (18 Dec 2026 update, one computer, Node 22)

| Suite | Result | Note |
|---|---|---|
| `tests/test_callouts.js` | 1940 / 1940 | Real-field tables rewritten for the v0.6 names (Maui MAYA / BIG BRICK / CAN 50 ..., Sunol TEMPLE 1-3 / TEMPLE 50 S, D); fixture regenerated with `--write-fixtures` |
| `tests/test_fields.js` | 77 / 77 | New true-size branch: pieces, mirror twins, overlaps (snake tubes may meet at a bend), spots, names (11 chars), mirrored spots, lens fit, name comments, docs |
| `tests/test_field_solo.js` | 16 / 16 | unchanged |
| `tests/test_voice.js` | 318 / 318 | voice.js unchanged |
| `tests/test_guide.js` | 45 / 45 | unchanged |
| `tests/test_callouts_server.js` | 137 / 137 | run on its own port (`HUD_TEST_PORT`) |
| `tests/test_gpsmagnet.js` (new) | 110 / 110 | GPS calibration, magnet holds, point reset, callout override, flip; simulated walks; HUD wiring in the harness |
| `tests/test_pings.js` (new) | 44 / 44 | camera app's own pings tests against our copy + `/pings` route + `scripts/fake_ping.js` |
| `tests/test_glance.js` (new) | 89 / 89 | `/glance` route, clock fix, SSE, HUD trigger on a head turn, not in demo, reset on side switch |
| `tests/test_editor_truesize.js` (new) | 99 / 99 | editor load / edit / mirror / validate / save, server refuses old format over true size, HUD ignores old copies |
| `tests/test_lens_v06.js` (new) | 1022 / 1022 | v0.6 lens rules on both fields, both sides, demo, heard, live, incoming, link lost |
| `tests/lens_harness/checkpings.js` (new) | 104 passed, 0 problems | camera dots on both fields; no-camera frames pixel-identical to the page without camera code |
| camera app `node --test hud-side/tests/*.test.js` (read only) | 12 / 12 | |
| end to end (`tests/lens_harness/e2e_glance.js` + camera app `tools/fake-cam.js`, real server) | pass | Maui and Sunol: 3 head turns -> 3 glances -> 6 camera frames -> up to 4 / 3 dots on the lens, 0 fetch failures; pictures `tests/lens_harness/e2e/` |
| `tests/test_walkmap.js` | 106 / 106 | unchanged |
| `tests/repro_01, 06, 07, 08, 09, 20` (.js) | 5, 1, 1, 3, 7, 2 all pass | unchanged |
| `tests/planted_callouts.js` (all groups) | 114 of 114 planted bugs caught (1 could not be planted) | log: `logs/planted_callouts-2026-12-18-v0.6.1.log` (first build: callouts 72 of 72, `logs/planted_callouts-2026-12-18-v0.6.log`) |
| `tests/lens_harness/check.js` (new) | 0 problems | demo, Maui and Sunol, his side left and right, 5 moments each + a heard callout: 22 pictures |
| `tests/lens_harness/checklive.js` (new) | 0 problems | live 5 v 5, incoming, link lost, both fields (harness now measures the drawn outline, so the old circle false positive is gone) |

Not run here (no Playwright on this machine): `test_lens_rules.py`, `test_regression.py`, `test_callouts_server.py`,
`test_camera_page.py`, `test_check_page.py`, `test_editor_fields.py`, `test_walk_page.py`, `repro_02..05, 10..19` (.py),
`planted_bugs.py`, `planted_voice.js` (voice.js is unchanged from v0.5, where it was run). `test_lens_rules.py` and
`test_regression.py` check the v0.5 lens design and will need updating to v0.6.


## 18 Dec, 0.6.2

- GPS calibration with no fix at all now ends after 15 s as NO GPS FIX and asks for a new tap (before, the lens said HOLD STILL for ever). Found walking through the published app in a browser with no location. `tests/test_gpsmagnet.js` 113/113 (3 new checks); test_pings 44/44, test_glance 89/89, test_editor_truesize 99/99, test_lens_v06 1022/1022, check.js 0 problems, checkpings 104 passed.
