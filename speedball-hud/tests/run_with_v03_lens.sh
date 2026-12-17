#!/bin/bash
# Some checks were written against the v0.3 lens page (its "Go live" start button and ring view): the CALLOUTS
# browser test (tests/test_callouts_server.py) and REVIEW's v0.3 repro scripts. They still prove the server, the
# spotter page and callouts.js, so they run here in a copy of this tree whose lens page is the v0.3 one.
#   tests/run_with_v03_lens.sh tests/test_callouts_server.py        (HUD_TEST_PORT as usual)
set -e
HERE="$(cd "$(dirname "$0")/.." && pwd)"; T="$(mktemp -d)/tree"; mkdir -p "$T"
cp -r "$HERE/." "$T/"
cp "$HERE/tests/fixtures/v03-lens/hud.html" "$T/public/hud.html"
cp "$HERE/tests/fixtures/v03-lens/hudlib.py" "$T/tests/hudlib.py"
cp "$HERE/tests/fixtures/v03-lens/reprolib.py" "$T/tests/reprolib.py"
[ -n "$2" ] && cp "$2" "$T/tests/$(basename "$1")"     # optional: a v0.3 copy of the test itself
cd "$T" && python3 "$1"
