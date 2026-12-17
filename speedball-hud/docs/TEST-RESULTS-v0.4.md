# Test results, v0.4 candidate (17 Dec 2026, PT)

Run on a computer (Linux, Node 22, desktop Chromium through Playwright). Not on the glasses or a phone.

| Suite | Result |
|---|---|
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
| tests/test_camera_page.py | 19 / 19 |
| REVIEW repros (server, spotter, field model) | all pass |
| Two lenses + the real server (coordinator's smoke test) | 10 / 10 |
| tests/test_lens_rules.py, test_regression.py, planted_bugs.py | pending: the lens agent's final run |
