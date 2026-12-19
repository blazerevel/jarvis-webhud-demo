# Voice callout stress test (v0.7.5)

Copied from the reviewer's kit; it now loads the modules of this checkout (`V07=<root>` scores another one).

    NODE_PATH=/opt/node-tools/node_modules ASR=off node gen.js 31337 > /tmp/ts31337.json   # 984 cases, hand-rule expectations
    NODE_PATH=/opt/node-tools/node_modules ASR=off node run.js /tmp/ts31337.json [--list CAT] [--bad]
    NODE_PATH=/opt/node-tools/node_modules ASR=off node probe.js maui "one on snake fife"

`ts4242.json` is the v0.7.4 reference set. `pipe.js` mirrors hud.html hear() + heardBetter(). `run.js` writes the
per-case rows to `$RESOUT` when that is set. Seeds 7 and 99 were used for tuning v0.7.5; quote other seeds as results.
Two `maui/truncated` cases ("can fifty" cut from "can fifty dorito/snake") are graded WRONG by the generator, but the
words left are a real bunker name (CAN 50): a generator artefact, not a wrong reading.
