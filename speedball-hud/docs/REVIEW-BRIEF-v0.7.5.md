# Speedball HUD v0.7.5: review brief (candidate, unreviewed)

For Blaze's Grok reviewer. **Do not merge.** A separate copy of v0.7.4 (read `REVIEW-BRIEF-v0.7.4.md` first). Nothing
has run on the glasses. Three changes, each with its own tests; all suites pass except `test_check2` 14/19 and
`test_ears_hud` 3/8 (need the speech model; same on v0.7).

## 1. New point without remembering to say it (`hud.html` point logic, `callouts.js` command table)
- More wake phrases for a new point, always with "Jarvis" in the same utterance: point, point over, next (one),
  we're up, up next, go again, another one, new one, clear board, wipe it, reset board, game over.
- End of point from his own words ("I'm out", "zero left", "they're all out", "last guy out", "we got it", "good game",
  "point" alone): strip shows POINT OVER?; any other callout within 60 s cancels it.
- Automatic clear: after an end, the first callout after 60 s of quiet, or 100 s with no callout; with no end, a callout
  after 150 s of quiet; with GPS, back within 25 ft of base for 15 s after having been 50 ft up the field (plus quiet).
  First callout of a session never wipes. Every automatic clear shows NEW POINT and Jarvis says it; "Jarvis undo" within
  2 min restores (the server gets "new point" then the restore as callouts: server.js has no undo of new point).
- Test: `tests/test_point_v075.js` (59): 30-point sessions, he forgets new point half the time: clean board 36 % ->
  91 % (GPS off) / 95 % (GPS on), 0 mid-point wipes, pinned silences up to 89.5 s survive.
- **Look hardest at:** any path that wipes mid-point; the undo replay against the real server; thresholds vs real play.

## 2. Fewer missed callouts (`asrfix.js`, `callouts.js` patterns)
- `fix()` drops filler and gunfire words mid-phrase, a stray "a", pronoun stutter; context-only sound-alikes (a number
  word only right after a bunker word); number guard counts to/for the same in raw and fixed text; "lost", "got him",
  "dropped one" are out-words; "one more down"; "dorito four he's out" is one out; "eyes on <bunker>"; gunfire words are
  never a name; questions and orders ("keep eyes on", "cover", "watch") are never fuzzy-matched; "him"/"by" never HOME.
- Fixed two v0.7.4 side flips ("or the snake one is out" became THEIR).
- Fresh seeds (right / missed / wrong / false, Maui | Sunol): 31337 85.6/71/0/0 | 90.4/47/0/0 -> 98.8/6/0/0 | 98.8/6/0/0;
  8080 89.8/50/0/0 | 86.2/68/0/0 -> 99.6/2/0/0 | 99.2/4/0/0. Hand set (135): 80 % -> 100 %.
- Caution: the generator's noise is mostly dropped-in fillers, which the new step covers; real recall will be lower.
- **Look hardest at:** `fix()` dropping a word that carries meaning (a side word, "no", a number); the guards in `better()`.

## 3. GPS "?" (`gpsmagnet.js`, one line in `hud.html` gpsTick)
- Sure = posterior over his bunkers from the mean of fixes since he stopped, with "at no bunker" and a heavy tail; on at
  >= 75 % after 2 s, off after 2 s or at once below 70 %, on a jump, dropout or move; never with fixes noisier than about
  4.3 m. Drift kept as weighted guesses, updated at base and at calm bunker stands, and taken off the fixes.
- "I'm in X" stays sure until another bunker clearly wins for 2 s (`claimDoubt`).
- Results (sure share / wrong when sure): 2 m + offset 0.1-0.6 % -> 11-23 % at 0.3-0.5 %; 2 m + drift 9-21 % at 4.5-11 %;
  3.5 m: 0 % (unchanged, the best possible there is about 5-15 %). End-of-hold right with clean GPS 66/76 -> 79/89.
- **Look hardest at:** the drift weights learning from a wrong bunker; Maui 2 m + drift at about 11 % wrong when sure.
