# Test results, v0.4 (17 Dec 2026, PT)

Published to the Speedball HUD site on Replit at about 09:14 PT, after every suite below passed on exactly these
app files (sha256 in SHA256SUMS.v0.4; the 15 files on Replit were checked against the same list).

Run on a computer (Linux, Node 22, desktop Chromium through Playwright). Not on the glasses or a phone.

| Suite | Result |
|---|---|
| tests/test_lens_rules.py | 311 / 311 (run twice: by the lens agent and by the coordinator) |
| tests/test_regression.py | 39 / 39 |
| tests/test_camera_page.py | 19 / 19 |
| tests/planted_bugs.py | 93 of the first 94 plants caught on the 07:43 page; #16 then fixed and caught; #58, #100, #101 caught on the final page; #95–99 and #102–105 not re-run on the final page |
| Lens repros (02, 04, 05, 10–17) | all pass |
| tests/test_callouts.js | 1848 / 1848 |
| tests/test_callouts_server.js | 130 / 130 |
| tests/test_callouts_server.py (through run_with_v03_lens.sh) | 44 / 44 |
| tests/planted_callouts.js | 96 of 96 planted bugs caught |
| tests/test_voice.js | 318 / 318 |
| tests/planted_voice.js | 84 of 84 planted bugs caught |
| tests/test_fields.js | 77 / 77 |
| tests/test_field_solo.js | 16 / 16 |
| tests/test_guide.js | 42 / 42 |
| tests/test_walkmap.js | 106 / 106 |
| tests/test_walk_page.py | 77 / 77 |
| tests/test_check_page.py | 62 / 62 |
| tests/test_editor_fields.py | 15 / 15 |
| Server, spotter and field-model repros (01, 03, 06, 07, 08, 09, 18, 19, 20) | all pass |
| Two lenses + the real server (coordinator's smoke test) | 10 / 10 |
| The live site, checked in a browser at 600 × 600 and at phone size | start screen, demo point, home, glasses check, how-to: all load |
