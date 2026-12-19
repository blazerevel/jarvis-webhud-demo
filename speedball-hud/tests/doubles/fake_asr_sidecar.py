#!/usr/bin/env python3
"""A stand-in for asr/asr_sidecar.py (no model, no numpy) for the server's stress and failure tests.
Run by the server as: ASR_PYTHON=python3 ASR_SIDECAR=tests/doubles/fake_asr_sidecar.py
FAKE_ASR (comma list):
  ok          answer every request at once with text "snake two is out" (default)
  ready=MS    wait MS before saying ready (a model that loads slowly at a cold start)
  never       never say ready
  slow=MS     sleep MS before each answer
  hang=N      answer N requests, then never answer again (and never exit)
  crash=N     answer N requests, then exit at the next one
  once=PATH   with crash: only the first helper crashes (it leaves PATH); helpers started after it work
  garbage     print a junk line (and a line with no newline) before each answer
"""
import json, os, sys, time

opts = {}
for part in (os.environ.get("FAKE_ASR") or "ok").split(","):
    k, _, v = part.partition("=")
    opts[k.strip()] = v.strip()

def say(o):
    sys.stdout.write(json.dumps(o) + "\n"); sys.stdout.flush()

if "never" in opts:
    while True: time.sleep(60)
if "ready" in opts:
    time.sleep(int(opts["ready"] or 0) / 1000.0)
say({"ready": True, "model": "fake"})
n = 0
for line in sys.stdin:
    try:
        m = json.loads(line)
    except Exception:
        continue
    if "crash" in opts and n >= int(opts["crash"] or 0) and not ("once" in opts and os.path.exists(opts["once"])):
        if "once" in opts:
            open(opts["once"], "w").close()
        sys.exit(3)
    if "hang" in opts and n >= int(opts["hang"] or 0):
        while True: time.sleep(60)
    n += 1
    if "slow" in opts:
        time.sleep(int(opts["slow"] or 0) / 1000.0)
    if "garbage" in opts:
        sys.stdout.write("not json\n"); sys.stdout.flush()
    say({"id": str(m.get("id", ""))[:64], "text": "snake two is out", "ms": 1, "bytes": len(m.get("pcm", ""))})
