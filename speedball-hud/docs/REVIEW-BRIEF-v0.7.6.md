# Speedball HUD v0.7.6: review brief (candidate, unreviewed)

For Blaze's Grok reviewer. **Do not merge.** A separate copy of v0.7.5 (read `REVIEW-BRIEF-v0.7.5.md` first). Five changes (4 and 5 added later on Dec 19). Nothing
has run on the glasses. All Node suites pass, except the known ones:
`test_glance` 39/40 (same on v0.7.5), `test_check2` and `test_ears_hud` need the speech model, `test_lens_v06` needs
`@napi-rs/canvas` (not installed here, so the lens render check was NOT run for v0.7.6).

## 1. A retried callout is never counted twice (`public/hud.html` post(), `server.js` seenCid/postState)
- Before: on a weak link a post could reach the server while its answer was lost; the glasses retried and the server
  applied the callout twice (stress test open item).
- Now: `post()` stamps `body.call.cid = <session>.<n>` once; a retry resends the same body. The server keeps each room's
  ids for 10 min (at most 400) and answers a repeat 204 without changing or logging anything. A post with no id (older
  page) is taken as before; a malformed id is ignored. Ids are not saved to disk (a server restart forgets them).
- Test: `tests/test_dedupe_v076.js` (11).
- **Look hardest at:** the prune loop in `seenCid` (Map insertion order); undo posts (they don't go through post(),
  so they carry no id: unchanged).

## 2. Check page line 6, FIELD SIGNAL (`public/check2.html`)
- Run at the field before the first point. 20 GET /time, one every 0.5 s, each given up after 3 s; then GET /ears
  (wakes the speech server, timed). PASS = at most 1 lost, 90 % back within 800 ms, speech server up. Shows
  `LOST · median · 90%`; FAIL says WEAK, VOICE STILL STARTING (run again) or NO SPEECH SERVER.
- Test: `tests/test_signal_v076.js` (9), fake link.
- Thresholds are my choice, not measured on a field: 800 ms keeps a callout on the lens in about a second.

## 3. HEARD label and its age 13 px -> 16 px (`public/hud.html` strip)
- 13 px is about 0.3 degrees on a 42 pixels-per-degree display: small for a half-second glance in a moving mask.
- Moved 2 px down; checked by hand against the alphabetic baselines: no overlap with YOU above or the message line
  below (closest: 3 heard lines plus a message, about 3-4 px apart). **Not checked with the lens harness**: run
  `NODE_PATH=<dir with @napi-rs/canvas> node tests/test_lens_v06.js` before relying on it.

## 4. Walk-off count by side (`callouts.js` hOuts, `flow.js` side()/lowest(), `hud.html` flowSpotless/flowOuts)
- Blaze asked for it (Dec 19). "dorito out", "snake side out", "one out dorito side", "we lost our snake": the parser
  already read these as a spotless out and dropped the side; it now keeps `side: 'S' | 'D'` on that out (only when no
  bunker is known: if someone was called on that lane in the last 30 s, the out is still AT him, as before).
- The glasses pass the side with the spotless outs to FLOW.guess (`outs.zones`); that out takes the least likely guess IN
  that zone (anywhere if the zone has none). So the left strip's S/C/D count drops on the right side. A side-less out
  is exactly as v0.7.5. A called count still wins. The server never sees `side` (cleanEvents keeps only known keys).
- `test_callouts.js`: `side` added to the allowed keys of an out; the old tables are compared without it (19 rows had
  it). Every old row still reads the same.

## 5. Line of sight (`flow.js` sees/narrow/cueMove, `callouts.js` seenCue, `hud.html` flowNarrow/flowCue)
- `FLOW.sees(F, me)`: their bunkers with a 2D line to his bunker (same geometry as the lane hints: pieces 3 ft or taller
  block). `FLOW.narrow`: "shot from snake side" (a side guess, approx) goes on a bunker of that lane that can see him:
  a side guess already standing there, else the likeliest flow guess in the set, else the research's likeliest bunker
  in the set. Still approx: said and shown as the side, as before. No change at the base or with no line from that lane.
- "they called my spot" / "they see me" / "I'm spotted" (`CALLOUTS.seenCue`, exact words, no question, no "not", only
  when nothing else understood the words): a 30 s cue. If no called enemy and no guess is at a bunker that can see him,
  the least likely guess moves to the likeliest of those (still a dotted guess, never a mark). Jarvis: "Copy. They can
  see you." (holds "you", so it is never heard back as a callout).
- Nothing new is drawn: guesses, lanes and the strip show it. Lanes take the moved guess like any sure guess.
- Tests: `tests/test_los_v076.js` (185): words, chatter (22 phrases read the same as v0.7.5; 10 make no out), side
  outs on both fields, sees/narrow on every bunker of ours, cue moves, lanes. `tests/eval_narrow_v076.js`: on the
  research model only (it is also what narrow() picks by, so this is an upper bound, not field accuracy): right bunker
  middle 2-5 % -> 49-75 %, average miss 34-37 ft -> 5-13 ft.
- Limits: 2D map line of sight, no height or crouching; the sets are big (4.6 of 7 dorito/snake bunkers at Maui, 6.1
  of 8 at Sunol, on average), so it narrows, it doesn't pin. The see-cue moved nothing at any of our bunkers with the
  20 s guesses: some guess could always already see him. It only acts when the guesses are elsewhere.
- **Look hardest at:** `cueMove` (it rewrites a guess in place before carry()); the keep rule in flowNarrow.

## 6. Check page 2: a way out to the HUD (`public/check2.html`)
- Blaze's glasses test (Dec 19): the v0.7.4 check page passed 5/5 but trapped him: no way on to the HUD. Now a 7th row,
  OPEN HUD, is always on the page; band swipes reach it (it is in the arrow order); a tap goes to `hud` (with `?room=`
  when the check was opened with one). Once every line has run it lights up and takes the focus. The footer is cut to
  one line to make room (600 px lens). Test: `tests/test_check2_nav_v076.js` (10).
