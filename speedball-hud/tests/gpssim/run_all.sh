#!/bin/sh
# The v0.7 review's repro scripts and simulations (agentC), run against this checkout's public/ (or GPS_PUB=...).
# They print; tests/test_gps_v074.js and tests/test_flow_v074.js assert the same cases.
cd "$(dirname "$0")" || exit 1
for f in repro_home.js repro_startbox.js repro_rezero.js repro_ends.js repro_edge.js repro_reach.js repro_flow.js sim_claim.js; do echo "### $f"; node "$f"; done
echo "### sim.js"; node sim.js
echo "### compare.js (re-zero on vs off)"; node compare.js
echo "### sure_v075.js (sure share and P(wrong|sure), seed +0 and a fresh seed)"; node sure_v075.js; node sure_v075.js --seed=424242
