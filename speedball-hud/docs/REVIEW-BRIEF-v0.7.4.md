# Speedball HUD v0.7.4: review brief (candidate, unreviewed)

For Blaze's Grok reviewer. **Do not merge.** v0.7.4 is a separate copy of v0.7 (0.7.3, branch `speedball-hud-v0.7`,
commit c0f977d) on branch `speedball-hud-v0.7.4`. v0.7 is untouched. It is live as its own test app
(lightgray-misguided-microscope.replit.app) only so it can be tried on the glasses. **Nothing has run on the glasses,
a phone, a real microphone through the mask, or a real field.**

## Why v0.7.4 exists

An independent stress test of v0.7.3 (reviewers that did not build it and did not use its test sets) found 22 problems
that would hurt on the field. The worst: the sound-alike matcher turned "our snake two" into an enemy at their S2; the
microphone switched off for the whole session after a server cold start or one 503; a crashing speech helper took the
whole server down; anyone with the link could wipe or fake his room. All 22 are fixed here. Full ranked list and
numbers: the "Paintball HUD v0.7 stress test" Claude Doc.

## The fixes, by file

| Area | File: function | Fix |
|---|---|---|
| Side swap | `asrfix.js`: `better`, `match`, `fix` | A fuzzy result can never take the opposite side to an explicit side word; our/hour/are forms added. |
| Negations | `asrfix.js`: `better`; `hud.html`: `hear`, `heardNo` | "no / not / clear / nobody ..." never becomes a mark; the alt reading never overrides such a first reading. |
| Chatter as outs | `asrfix.js`: `better` | No fuzzy `out` without an out-word; no YOU'RE OUT without "I". "he's out" = spotless enemy out. |
| Commands from chatter | `callouts.js` (`wokeHere`), `hud.html`: `hear` | No command from the fuzzy step or alt reading; new point / reset / switch sides need "Jarvis" in the same utterance; "service" is no longer a wake word. |
| Numbers | `asrfix.js` | free/tree=3, to/too=2, for/fore=4, ate=8, won=1; the fuzzy step never changes a number; "fifteen" no longer splits a bunker in two. |
| Names | `asrfix.js`, `callouts.js` | "my" no longer becomes MAYA; bro/yo/ok/dude... are not names and are stripped as lead-ins; table lookups have no prototype ("constructor" crash). |
| GPS end switch | `gpsmagnet.js`: `frame`, `setFlip` | Full mirror; `setFlip` is absolute, never a toggle. |
| GPS re-zero | `gpsmagnet.js`: `zeroStep`, `calmOf` | Learns only from a calm 5 s+ stand; leaves a start-box deadband (9 ft across, 3 ft along); rejects jumps; capped at 25 ft; fades between points. |
| GPS vs voice | `gpsmagnet.js` | "I'm in X" holds until GPS is > max(12 m, 2x accuracy) away for 5 s, a new callout, or new point. |
| "?" flag | `gpsmagnet.js`: `sureNow` | False on stale fixes (> 2 s), after dropouts/jumps, during claim conflicts, with no accuracy. |
| GPS input | `gpsmagnet.js`, `field.js`: `magnet`, `hud.html`: `gpsFix` | Future/backward/seconds timestamps, missing accuracy, dwell timer across gaps, BASE vs HOME, reach limit from last fix. |
| Guesses | `flow.js`: `guess`, `side`; `hud.html`: `flowPlayers`, `flowSpotless`, `flowOuts` | An out at a spot removes the guess there; "one out" removes one guess; no guesses before time 0; outs from old points ignored; explicit 0 respected. |
| Lens CPU | `hud.html`: `flowLanes`, `laneKey`, `flowLaneInk` | Lane hints cached: 10.3 -> 0.6 ms per frame. |
| Mic recovery | `ears.js`: `start` (live), `hud.html` | "starting"/503 -> MIC WAIT and retry (5, 5, 10, 15 s); 6 s request timeout; stale utterances (> 5 s) dropped; callouts dated by when said; AudioContext resume + 4 s audio watchdog. |
| Link | `hud.html`: `slowLink`, `post`, `obSend`, `obFlush` | One slow ping no longer means NO LINK (3 in a row does); ordered retry queue for callouts and new point. |
| Point state | `hud.html`: `newPoint`, `pointLatch`, `callText` | HEARD clears at new point and after 45 s, shows the callout as marked (bunker never cut); point is on 8 s after new point or at the first callout. |
| Lens look | `hud.html` | Lane hints avoid red lane lines and the shooter ring (0 overlaps in 1,440 frames); guess rings dotted; zone strip 20 px. |
| Server | `server.js` | Speech helper: stdin errors handled (no crash), restart on crash/hang with backoff, cold-start wait then 503 + Retry-After, 429 past 8 queued, duplicate chunk accepted, at most 24 open utterances. Opt-in `HUD_KEY` (header, `?key=` or cookie) on all writes and state reads; data folder, `*.jsonl`, dotfiles never served; 413 body limits; SSE caps and one heartbeat timer; layout save reports `onDisk:false`. |

## What to look at hardest

1. **`asrfix.js` `allowed()` / `better()`**: is any path left where the fuzzy step changes side, number or out-ness, or
   produces a command? A wrong mark is far worse than a miss.
2. **`gpsmagnet.js` re-zero**: can it still learn an offset while he walks, or carry a wrong one into the next point?
   Is the "?" flag ever confidently wrong?
3. **`hud.html` retry queue (`post`/`obSend`)**: ordering, duplicates, and the server's old room coming back after a
   drop. Known gap: if the server applied a callout but its answer was lost, the retry can apply it twice (the server
   has no dedupe by id).
4. **`ears.js` live mode**: timers and restarts never leaking or stacking; no path that leaves the lens saying MIC ON
   while nothing is heard.
5. **`server.js` key check**: every write route covered; nothing that reads his position without the key when it is set.

## How it was tested (one Linux machine, Node 22, no speech model, no browser, no canvas module)

`NODE_PATH=/opt/node-tools/node_modules ASR=off node tests/<name>.js`. All suites pass except `test_check2` 14/19 and
`test_ears_hud` 3/8, whose failures need the speech model and are identical on untouched v0.7. New: `test_voice_v074`
329, `test_gps_v074` 123, `test_flow_v074` 38, `test_client_v074` 45, `test_server_v074` 82, `test_merge_v074` 4,
plus `stress_server.js`, `gpssim/` and `stresstest-v074/` (fresh voice set, seed 4242).

Voice, on transcripts with simulated recognition errors (right / missed / wrong / false mark): v0.7.3 about
75 / 18 / 3 / 3 -> v0.7.4 about 87 / 12 / 0-1 / 0. GPS and lens numbers: the stress test doc.

## Known limits and choices to question

- Voice numbers are text-only; the real model hearing his voice through the mask with markers firing is untested.
- With GPS on, "?" shows most of the time (honest, but noisy). With perfect GPS and him standing exactly on the base
  spot, the new re-zero is worse than v0.7.3 (68 vs 84 % on Maui); in realistic start-box runs it is equal or better.
- A new point still starts only when he says "Jarvis, new point".
- "he's out" counts as an enemy out; "Travis" still wakes questions (not commands).
- `HUD_KEY` is off on the test app: the room is open to anyone with the link.
- Small: HEARD label and age text still 13 px; shooter ring can touch the top edge near their base; a phone clock jump
  gives about 1 s of NO LINK; the old EventSource's `onmessage` has no stale-stream check.
