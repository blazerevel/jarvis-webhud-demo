# Speedball HUD v0.7: review brief (candidate, unreviewed)

For Blaze's Grok reviewer. **Do not merge.** v0.7 is a separate copy of v0.6 (0.6.2, the copy pushed to branch
`speedball-hud-v0.6`); v0.6 and v0.5 are untouched. Nothing has been pushed to GitHub or published to Replit. Checked on
one Linux computer with Node 22, a fake microphone playing recorded clips, and the real server. **Nothing has run on the
glasses, a phone, a real microphone or a real field.**

## Why v0.7 exists

An audit of v0.6 against Meta's own pages for Ray-Ban Display web apps found two things that would stop it working:

1. **Voice in.** Meta lists `getUserMedia` (microphone) as supported for web apps but does **not** list the
   `SpeechRecognition` API. v0.6 hears callouts only through `SpeechRecognition`, so on the glasses it would most likely
   hear nothing. (One third-party table says web apps get no microphone at all; that conflict can only be settled on the
   glasses: `/check2.html` line 1.)
2. **GPS snap.** Position comes from the paired phone, typically 3-5 m (10-16 ft) off in open sky and often off by a
   steady amount for minutes. Bunkers are 10-20 ft apart, so the marker regularly lands behind the wrong bunker.

## What changed (files)

| File | Change |
|---|---|
| `server.js` | `GET /ears` (is speech ready) and `POST /ears` (audio pieces in, text out). Starts `asr/asr_sidecar.py` once; `ASR=off` disables it; `ASR_PYTHON`, `ASR_MODEL_DIR` override. |
| `asr/asr_sidecar.py`, `asr/setup.sh` | Speech to text on the server: sherpa-onnx (Apache-2.0) + Moonshine base English int8 (MIT). Free, offline, no account or key. ~275 MB model. |
| `public/ears.js` (new) | Browser side: microphone through `getUserMedia`, 16 kHz resample, a level-based cutter that learns the noise floor first, μ-law, posts each utterance to `/ears`. Nothing recorded while Jarvis speaks. |
| `public/asrfix.js` (new) | Turns what the recogniser heard into a callout: word fixes (e.g. "maya" variants), then a closed-set sound-alike match against every callout the field allows, only taken when clearly better than the next best (min 0.8, margin 0.08). |
| `public/hud.html` | Picks the server path by itself when the browser has no `SpeechRecognition` (or with `?ears=1`; `?ears=0` turns it off). Falls back to the browser recogniser, then to "NO MICROPHONE" if the server has no model. GPS: passes the time into the magnet, shows a `?` after his bunker name when the fix is not sure. |
| `public/gpsmagnet.js` | v0.7: per-point re-zero at base (learns the phone's steady offset while he stands still at base before the start), a reach limit (he cannot cross the field faster than a sprint), a voice claim ("I'm in snake 1") holds against GPS for 15 s, and a `sure` flag. |
| `public/check2.html` (new) | Glasses check 2: server voice in, display sleep (does the page keep running when the lens goes dark), true-north vs relative compass, GPS. Talks only to its own server. |
| `public/check.html` | Compass line now says NORTH or RELATIVE. Footer points to `/check2.html`. Still sends nothing. |
| `tests/test_ears.js`, `tests/test_ears_hud.js`, `tests/test_check2.js` (new), `tests/test_gpsmagnet.js`, `tests/lens_harness/fakedom.js` | See TEST-RESULTS-v0.7.md. |
| `package.json` | 0.7.0 |

Not changed: `callouts.js`, `voice.js`, `field.js`, `fields.js`, `pings.js`, the editor, spotter and walk pages, the
camera app (`camera-app-v0.3` is another task; recommendations for it are in the audit doc, not edits).

## How to run

```
bash asr/setup.sh          # once, where the server runs: pip install sherpa-onnx + numpy, download the model
node server.js             # then /hud on the glasses; /check2.html to test the glasses
```
Without `asr/setup.sh` the server still runs; `/ears` says not ready and the HUD falls back as above.

## What to look at hardest

- `server.js` `/ears`: body size limits, piece order (`seq`), abandoned utterances, one sidecar for all rooms
  (it answers in ~0.1 s per utterance on this machine; many players at once are untested).
- `ears.js` cutter: false starts in wind and crowd noise; it re-learns the floor after a 6 s run-on.
- `asrfix.js` match thresholds: on synthetic tests wrong callouts are 1-4 %; a wrong callout marks the wrong bunker.
- `gpsmagnet.js` re-zero: it must not learn an offset while he walks (tests cover walking, leaving base, no drift).
- `check2.html` sends microphone sound to its own server; the page says so in its header.

## Known limits

- Recognition numbers are from synthetic voices plus mixed-in noise, not his voice through a mask.
- `@napi-rs/canvas` is not installed here, so the canvas lens tests (`test_lens_v06`, the lens part of `test_glance`)
  did not run; the lens drawing is unchanged except the `?` after his bunker name.
- Python/Playwright browser tests did not run (no browser here); `test_check_page.py` is unaffected by the check.html
  change except the compass text.

## Later the same day (0.7.1 to 0.7.3)

- **0.7.1 voice in noise** (`asrfix.js` word fixes, `asr_sidecar.py` optional second reading with Moonshine tiny, 120 MB, MIT; `server.js` passes `alt`; `hud.html` uses the second reading only when the first gives no callout, word fixes only, never the sound-alike match). Right / wrong: clean 81/1.2 -> 87/0.8; crowd 20 dB 76/1.4 -> 88/0.6; 10 dB 70/2.9 -> 80/2.4. Test: `tests/test_ears_alt.js`.
- **0.7.2 marker fire** (`ears.js` cutter): a frame counts as speech only if loud and pitched (or within 0.2 s of a pitched frame), so shots no longer start or extend an utterance. With his own marker firing: 41-50 % right -> 70-82 %; distant fire 34 % -> 74 %. Wrongs rose slightly in some cases (up to 2.2 %); a stricter match (0.85 / 0.12) would pull them back at ~1 point of right, left for review. `voicing:false` restores the v0.7 cutter. Test: `tests/test_ears_gunfire.js`.
- **0.7.3 guesses and lanes** (`public/flow.js`, `public/flowdata.js` from `flow-research/flow_*.json`, `scripts/build_flowdata.py`, `hud.html`, `callouts.js`, `server.js`, `check2.html`): faint hollow rings for likely enemy (red) and teammate (green) positions by point time, rec or organized profile; callouts always override; zone counts with "~" in the strip; 1-2 faint lane lines from his bunker to the most likely enemy he can see (dashed when tight). Voice: "Jarvis, lanes off/on", "guesses off/on", "organized team", "rec team", "hear teammates". Optional hear-teammates (off by default): quieter voices become grey unconfirmed rings. Every callout is logged with point time to `callouts.jsonl` next to `HUD_DATA` on the server (`CALLOG=off`). check2 line 5: does the mic hear someone outside the mask. Guesses are research priors, low-medium confidence: `docs/FLOW.md`. `?guesses=0&lanes=0` gives the earlier lens. Test: `tests/test_flow.js`.
