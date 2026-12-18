# Speedball HUD v0.7: test results (18 Dec 2026)

One Linux machine, Node 22, Python 3 with sherpa-onnx 2.0.4 and the Moonshine base int8 model. No glasses, phone or
browser. Run from the build folder with `ASR_PYTHON` / `ASR_MODEL_DIR` pointing at the speech helper.

| Test | Result | Notes |
|---|---|---|
| test_callouts | 1940 / 1940 | unchanged code |
| test_fields | 77 / 77 | |
| test_gpsmagnet | 96 / 96 | adds v0.7 section 5c: drift 0 / 3 / 5 m, re-zero on vs off, walking, leaving base, reach limit, voice claim, sure flag |
| test_pings | 44 / 44 | |
| test_glance | 39 / 40 | the 1 fail is the lens harness needing `@napi-rs/canvas`, not installed here (same in v0.6) |
| test_voice | 318 / 318 | |
| test_walkmap | 106 / 106 | |
| test_field_solo | 16 / 16 | |
| test_guide | 45 / 45 | |
| test_editor_truesize | 94 / 94 | |
| test_callouts_server | 137 / 137 | |
| test_ears (new) | 13 / 13 | cutter, resampler, μ-law, `/ears` errors (400 / 409 / 503), real transcripts, callout matching. With `ASR=off`: 10 / 10 (speech checks skipped) |
| test_ears_hud (new) | 8 / 8 | hud.html with no browser recogniser and a fake mic: picks the server path, mic asked once, "I'm in big brick" understood, Jarvis answers, server without model -> NO MICROPHONE, `?ears=0` |
| test_check2 (new) | 19 / 19 | found and fixed two bugs in the new page (a field name clash that turned PASS into "off" and replaced the shown text) |

Not run here: canvas lens tests (`test_lens_v06`, `check.js`), Python/Playwright tests (`test_check_page.py` and the
browser suites), anything on hardware.

## Speech numbers (synthetic)

Callouts spoken by 3 synthetic voices (Piper), then made worse. "Right" = the HUD marks the callout that was said;
"wrong" = it marks a different one (the costly mistake); the rest it ignores.

| Audio | Right | Wrong |
|---|---|---|
| clean | 81 % | 1.4 % |
| wideband + crowd noise 20 dB | 70 % | 4.1 % |
| wideband + noise 10 dB | 63 % | 1.2 % |
| phone-call quality (8 kHz) + noise 10 dB | 44 % | 2.7 % |
| phone-call quality + noise 5 dB | 18 % | 2.2 % |

The phone-call rows matter for the camera app's Bluetooth mic path (HFP is 8 kHz), not for the glasses page, which gets
the microphone at full rate if Meta's page is right. Server time per utterance: 60-104 ms here.

## GPS numbers (simulated, 8 s at base before the start, 40 runs each)

Share of points where the marker ends behind the right bunker, v0.6 -> v0.7:

| Field, GPS noise, steady offset | v0.6 | v0.7 |
|---|---|---|
| Maui, 2 m, none | 89 % | 89 % |
| Maui, 2 m, 3 m | 65 % | 82 % |
| Maui, 2 m, 5 m | 36 % | 65 % |
| Maui, 3.5 m, none | 64 % | 64 % |
| Maui, 3.5 m, 4 m | 45 % | 51 % |
| Sunol, 2 m, none | 95 % | 94 % |
| Sunol, 2 m, 3 m | 69 % | 85 % |
| Sunol, 2 m, 5 m | 45 % | 75 % |

The re-zero only helps when he stands still at base for a few seconds before the start. With noisy GPS (3.5 m) it barely
helps; voice ("I'm in snake 1") remains the reliable way to place himself.

## 0.7.3 (all folded in, same machine)

test_flow 107/107, test_ears_alt 5/5, test_ears_gunfire 15/15, test_check2 19/19; everything above re-run and unchanged
(test_glance 39/40, canvas missing). Voice numbers for 0.7.1 and 0.7.2 are in the review brief.
