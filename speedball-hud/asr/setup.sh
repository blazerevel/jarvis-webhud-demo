#!/usr/bin/env bash
# One-time setup for server-side speech (v0.7): installs sherpa-onnx (free, Apache-2.0) and fetches the Moonshine base
# English model (MIT, ~275 MB) from sherpa-onnx's GitHub releases into asr/models/. No account or key needed.
set -euo pipefail
cd "$(dirname "$0")"
python3 -m pip install --user --quiet "sherpa-onnx==2.0.4" numpy
mkdir -p models
M=sherpa-onnx-moonshine-base-en-int8
if [ ! -f "models/$M/encode.int8.onnx" ]; then
  curl -fSL -o "models/$M.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$M.tar.bz2"
  tar -xjf "models/$M.tar.bz2" -C models && rm -f "models/$M.tar.bz2" && rm -rf "models/$M/test_wavs"
fi
# v0.7.1: a second, smaller reading (Moonshine tiny, MIT, ~103 MB download / ~120 MB on disk) the HUD tries only when the
# base model's words are not a callout. Optional: skip with ASR_ALT=off; the sidecar works without it.
T=sherpa-onnx-moonshine-tiny-en-int8
if [ "${ASR_ALT:-}" != "off" ] && [ ! -f "models/$T/encode.int8.onnx" ]; then
  curl -fSL -o "models/$T.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$T.tar.bz2"
  tar -xjf "models/$T.tar.bz2" -C models && rm -f "models/$T.tar.bz2" && rm -rf "models/$T/test_wavs"
fi
echo '{"id":"t","rate":16000,"pcm":""}' | python3 asr_sidecar.py | head -2
echo "Speech is ready. Start the server with: node server.js"
