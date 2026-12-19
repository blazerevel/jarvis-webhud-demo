# Speedball HUD v0.7.6 (UNREVIEWED test build)

A separate copy of v0.7.5 (19 Dec 2026), published as its own test app on Blaze's yes, BEFORE the Grok review. **Do not
merge.** v0.7.4 (branch and app) is untouched and stays the fallback. Nothing has run on the glasses. Brief:
`docs/REVIEW-BRIEF-v0.7.6.md`; game day: `docs/GAMEDAY-v0.7.6.md`.

- A callout retried on a weak link is counted once (callout ids, server dedupe).
- Check page line 6 FIELD SIGNAL: 20 timed requests + wakes the voice server.
- HEARD label 13 -> 16 px.
- Walk-off count by side: "dorito out" takes the guess off that side.
- Line of sight: "shot from snake side" lands on a bunker of that lane that can see him; "they see me" moves a guess.
- Labels: the start screen and check page 2 say V0.7.6 UNREVIEWED.

---

# Speedball HUD v0.7.5 (candidate, unreviewed)

A separate copy of v0.7.4 (19 Dec 2026). **Do not merge** before Blaze's Grok reviewer has read it; v0.7 and v0.7.4
are untouched. Not pushed or published. Nothing has run on the glasses. Brief: `docs/REVIEW-BRIEF-v0.7.5.md`.

- **New point without remembering:** more "Jarvis ..." phrases (point, next, we're up, go again ...); his own end-of-point
  words show POINT OVER? and the board clears at the next point's first callout or after 100 s; a callout after 150 s of
  quiet starts a clean board; with GPS, back at base then breaking out. Never wipes mid-point in tests; "Jarvis undo"
  restores. Clean-board points in a simulated session: 36 % -> 91-95 %.
- **Fewer missed callouts:** filler and gunfire words mid-phrase, more misheard bunker names and numbers, "got him",
  "lost", "one more down". Fresh test sets: right 86-90 % -> 98-99 %, still 0 wrong.
- **GPS "?":** sure is a probability over his bunkers with learned drift; "?" now drops in 9-49 % of held seconds with
  good GPS at about 7 % wrong (11 % on Maui with drift); with 3.5 m error it stays on, as before.

---

# Speedball HUD v0.7.4 (candidate, unreviewed)

A separate copy of v0.7 (0.7.3) with the fixes from an independent stress test (19 Dec 2026). **Do not merge** before
Blaze's Grok reviewer has read it; v0.7 is untouched. Nothing has been pushed or published. Nothing has run on the glasses.

What changed, in short:
- **Voice:** the sound-alike step can no longer swap our/their, mark a "no one on ..." or "clear ...", turn "I'm good" into
  YOU'RE OUT, or fire a command. New point / switch sides need "Jarvis" in the same breath. Fresh test sets: wrong marks
  3-4 % -> 0-1 %, false marks 3-4 % -> 0 %, right 75 % -> 87-89 %.
- **GPS (opt-in ?gps=1):** end switch is a full mirror and "switch sides" is absolute; re-zero no longer takes his
  start-box spot for drift or learns a GPS jump; "I'm in X" holds until GPS clearly disagrees for 5 s; "?" whenever unsure.
- **Lens:** lane hints cached (10 ms -> 0.6 ms per frame); mic recovers after a cold start or a 503 (MIC WAIT) instead of
  NO MIC for the session; one slow ping no longer blanks the map; callouts and new point are retried; HEARD shows the
  callout as marked, never cut, and clears at new point; guesses start 8 s after new point; dotted guess rings; no overlaps.
- **Server:** a crashing speech helper no longer kills the server; helper restarts on crash or hang; opt-in HUD_KEY locks
  the room (unset = open, with a warning); callout log never served; 413 body limits; SSE caps.

Tests: `tests/test_voice_v074.js`, `test_gps_v074.js`, `test_flow_v074.js`, `test_client_v074.js`, `test_server_v074.js`,
`test_merge_v074.js`, plus `tests/stress_server.js` and `tests/gpssim/`. Run with `NODE_PATH=/opt/node-tools/node_modules
ASR=off` on a machine without the speech model.

---

# Speedball HUD v0.7 (candidate, unreviewed)

A separate copy of v0.6 (0.6.2). **Do not merge** before Blaze's Grok reviewer has read it; v0.6 and v0.5 are untouched.
Nothing has been pushed or published.

New in v0.7: voice in through the HUD server (the glasses' browser has a microphone but, per Meta, no speech recogniser),
a GPS re-zero at base with a `?` on the lens when the fix is not sure, and `/check2.html` to test the glasses. Setup:
`bash asr/setup.sh` once where the server runs, then `node server.js`. Details: `docs/REVIEW-BRIEF-v0.7.md`,
`docs/TEST-RESULTS-v0.7.md`.

---

# Speedball HUD v0.6 (candidate, unreviewed)

A separate copy of v0.5 (branch `speedball-hud-v0.5`, commit `caf9c95`) with the lens map Blaze approved on 17 Dec
built in. **Do not merge**: it is a candidate for review by Blaze's Grok reviewer. v0.5 is untouched. Nothing has
been pushed or published.

## What is new

The true-size Maui and Sunol maps filling the lens, side strips (score; clock, YOU + bunker, HEARD + last callout),
his marker in a ring behind his bunker, green teammates and red enemies just behind their bunkers, NO LINK only when
the link drops, and callout names the way players call them. Details: `docs/REVIEW-BRIEF-v0.6.md`. Results:
`docs/TEST-RESULTS-v0.6.md`. Picture: `docs/v0.6-lens.png`.

18 Dec update (0.6.1): GPS magnet (opt-in `?gps=1`), camera pings and glances (`/pings`, `/glance`), true-size field
editor with old-format protection, overlap fixes, v0.6 lens tests. See section 4 of the review brief.

## Run it

```
node server.js            # PORT=3000 by default
```

Open `http://localhost:3000/hud?auto=demo&room=maui` (or `room=sunol`) for the demo point on the new map, or `/hud`
and pick MAUI / SUNOL with `/spotter?room=maui` in a second tab to drive it.

## Status

Tested on a computer only. **Nothing has run on the glasses, a phone, a real microphone or a real field yet.** Both
maps are traced from photos and video and have never been measured on site. GPS does not move his marker yet (he is
placed at the bunker he names).
