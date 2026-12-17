# Review brief: Speedball HUD v0.4 (for Blaze's Grok reviewer and Claude Duet)

**Status:** candidate, unreviewed. Tested on a computer only (desktop Chrome, fake microphone, fake GPS, a local
server, a delay proxy for slow links). Nothing has run on the glasses, a phone, a real microphone or a real field.
Both field maps are traced from photos and video and were never measured. Do not merge this branch.

## What changed since v0.3 (the version live on the site)

| Area | Files | What |
|---|---|---|
| Lens | `public/hud.html`, `public/index.html` | Hands-free: pick MAUI, SUNOL or DEMO once, then everything by voice. Full-field view by default (ring view only with `?view=ring`). His own marker is an arrow that turns with the compass, amber dashed when there is no compass. Enemy marks bigger than any bunker. Lens messages at most 3 words. Which end he starts from (swipe before a point, or "Jarvis, switch sides"). One talker per room (glasses + phone never both speak or both post a shout). NO SIGNAL / LINK TOO SLOW, NO MIC. REVIEW fixes H1–H12. |
| Callouts | `public/callouts.js` | What he shouts becomes events, questions or commands. Wake word "Jarvis" for questions and commands. Unsure → nothing ("a wrong mark is worse than a missed one"). Every Jarvis sentence and lens line parses as nothing (self-echo). `vocabulary(F)` for recognisers. |
| Voice | `public/voice.js` | Jarvis as IGL + announcer (original lines only), slower rate (0.95), a priority queue with time-to-live, "map says …" on unmeasured maps, lens text ≤ 3 words. |
| Team server | `server.js` | Callout posts (`call: {at, events}`), undo, new point, one talker per room (`lead`), `GET /time`, REVIEW fixes S1–S9 (crash on a bad request line, clock drift, lost taps, unbounded growth, body limits…). |
| Spotter page | `public/spotter.html` | REVIEW fixes P1–P7; heard marks drawn dashed. |
| Fields | `public/field.js`, `public/fields.js`, `docs/FIELDS.md` | Maui (from the app's v4 model, 100 × 130 ft) and Sunol (from Blaze's drone frame, 120 × 151 ft); `mapped: false` on both. REVIEW fixes F1–F3. Spoken names say numbers as words. One-off (`solo`) pieces supported, not used yet. |
| Editor | `public/layout.html` | A field room opens on that field's map; REVIEW fix L1. |
| Walk mapper | `public/walk.html`, `public/walkmap.js`, `docs/WALK-MAPPING.md` | Map a field by walking it with a phone (GPS draft, graded GOOD / CHECK / POOR). |
| Glasses check | `public/check.html` | Seven one-tap tests: voice out, microphone, voice in, camera, compass, GPS, a one-minute hands-free listen. Sends nothing itself. |
| How-to | `public/guide.html` | Setup, game day, every phrase (each checked against `callouts.js` by `tests/test_guide.js`), the lens legend. |

## Please look hardest at

1. Clocks and times: `server.js` (`call.at`, spotter `updatedAt`, ops log) and the lens's server-clock estimate. A
   mark must never look newer than it is.
2. Callout false positives in `callouts.js`: any sentence that should be nothing but becomes a mark.
3. The one-talker rule (`lead`): two devices must never both speak or both post one shout.
4. NO SIGNAL: the lens must never show an old map as live.
5. Lens rules in `hud.html`: nothing lit in the 40 px margin, text ≥ 20 px bold, ≤ 4 enemies / 4 teammates.
6. Input bounds on the server (sizes, rooms, positions).

## How to run the checks

From this folder (Node 18+, Python 3, Playwright with Chromium). Each prints PASS/FAIL lines and a total.

```
node tests/test_callouts.js --quiet
HUD_TEST_PORT=3161 node tests/test_callouts_server.js
HUD_TEST_PORT=3161 tests/run_with_v03_lens.sh tests/test_callouts_server.py
node tests/test_voice.js
node tests/test_fields.js && node tests/test_field_solo.js && node tests/test_guide.js
node tests/test_walkmap.js
HUD_TEST_PORT=3163 python3 tests/test_lens_rules.py
HUD_TEST_PORT=3163 python3 tests/test_regression.py
HUD_TEST_PORT=3163 python3 tests/test_walk_page.py
HUD_TEST_PORT=3163 python3 tests/test_check_page.py
HUD_TEST_PORT=3163 python3 tests/test_editor_fields.py
HUD_TEST_PORT=3163 python3 tests/test_camera_page.py
node tests/planted_callouts.js ; node tests/planted_voice.js ; python3 tests/planted_bugs.py   # each plants bugs in copies and must catch them all
```

The results of the last full run are in `docs/TEST-RESULTS-v0.4.md`.
