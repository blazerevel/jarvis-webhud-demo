#!/usr/bin/env python3
"""Speech to text for the Speedball HUD (v0.7). Free and local: Moonshine (MIT) run by sherpa-onnx (Apache-2.0).

The Node server starts this once and talks to it over stdin / stdout, one JSON object per line:
  in : {"id": "...", "rate": 16000, "pcm": "<base64 of 16-bit little-endian mono samples>"}
  out: {"id": "...", "text": "...", "alt": "...", "ms": 71}   or {"id": "...", "error": "..."}
  "alt" (v0.7.1) is a second reading by Moonshine tiny (MIT, ~120 MB), only when that model is installed: the HUD tries it
  only when the base model's words are not a callout (fix-ups only, no sound-alike match), so it adds hits, not guesses.
  out at start: {"ready": true, "model": "moonshine-base"} or {"ready": false, "error": "..."}
Nothing is written to disk; audio lives only for the call.
"""
import base64, json, os, sys, time

def say(o):
    sys.stdout.write(json.dumps(o) + "\n"); sys.stdout.flush()

def main():
    here = os.path.dirname(os.path.abspath(__file__))
    mdir = os.environ.get("ASR_MODEL_DIR") or os.path.join(here, "models", "sherpa-onnx-moonshine-base-en-int8")
    try:
        import numpy as np
        import sherpa_onnx
        p = lambda f: os.path.join(mdir, f)
        rec = sherpa_onnx.OfflineRecognizer.from_moonshine(
            preprocessor=p("preprocess.onnx"), encoder=p("encode.int8.onnx"),
            uncached_decoder=p("uncached_decode.int8.onnx"), cached_decoder=p("cached_decode.int8.onnx"),
            tokens=p("tokens.txt"), num_threads=int(os.environ.get("ASR_THREADS", "2")))
        alt = None
        adir = os.environ.get("ASR_ALT_DIR") or os.path.join(here, "models", "sherpa-onnx-moonshine-tiny-en-int8")
        if os.environ.get("ASR_ALT") != "off" and os.path.isfile(os.path.join(adir, "encode.int8.onnx")):
            try:
                q = lambda f: os.path.join(adir, f)
                alt = sherpa_onnx.OfflineRecognizer.from_moonshine(
                    preprocessor=q("preprocess.onnx"), encoder=q("encode.int8.onnx"),
                    uncached_decoder=q("uncached_decode.int8.onnx"), cached_decoder=q("cached_decode.int8.onnx"),
                    tokens=q("tokens.txt"), num_threads=int(os.environ.get("ASR_THREADS", "2")))
            except Exception:
                alt = None  # the second reading is optional: base alone still works
    except Exception as e:  # no model, no sherpa-onnx: the server says so and the HUD falls back
        say({"ready": False, "error": str(e)[:300]}); return
    say({"ready": True, "model": os.path.basename(mdir) + ("+tiny" if alt else "")})
    for line in sys.stdin:
        try:
            m = json.loads(line)
        except Exception:
            continue
        rid = str(m.get("id", ""))[:64]
        try:
            rate = int(m.get("rate", 16000))
            raw = base64.b64decode(m.get("pcm", ""))
            x = np.frombuffer(raw[: len(raw) // 2 * 2], dtype="<i2").astype(np.float32) / 32768.0
            if x.size < rate * 0.15:
                say({"id": rid, "text": "", "ms": 0}); continue
            # a little silence each side: Moonshine drops the first word of a clip that starts mid-sound
            pad = np.zeros(int(rate * 0.25), dtype=np.float32)
            t0 = time.time()
            y = np.concatenate([pad, x, pad])
            s = rec.create_stream(); s.accept_waveform(rate, y); rec.decode_stream(s)
            o = {"id": rid, "text": s.result.text.strip()}
            if alt is not None:
                a = alt.create_stream(); a.accept_waveform(rate, y); alt.decode_stream(a)
                o["alt"] = a.result.text.strip()
            o["ms"] = int((time.time() - t0) * 1000)
            say(o)
        except Exception as e:
            say({"id": rid, "error": str(e)[:200]})

if __name__ == "__main__":
    main()
