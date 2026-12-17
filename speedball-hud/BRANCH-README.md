# Speedball HUD v0.5 (candidate, unreviewed)

This branch holds the v0.5 web HUD in the `speedball-hud/` folder. **Do not merge it**: it is a candidate for review
by Blaze's Grok reviewer. The files at the top of the repository are the earlier static demo and are unchanged.
It builds on the `speedball-hud-v0.4` branch.

## What is new

Small UAV-style marks (red enemies, cyan teammates, a step smaller when doubled up), ghosts for enemies last known 10
to 30 s ago (never counted as live), a faint sight cone from your arrow, a rising tone when an enemy gets an open lane
on you, a map that dims when nothing changes, and doubled-up callouts ("two on D2"). Details:
`speedball-hud/docs/REVIEW-BRIEF-v0.5.md`. Results: `speedball-hud/docs/TEST-RESULTS-v0.5.md`.

## Run it

```
cd speedball-hud
node server.js            # PORT=3000 by default; open http://localhost:3000/
```

`/hud?auto=demo` runs the lens on a demo point (5 v 5, doubled-up bunkers, ghosts after 10 s).

## Status

Tested on a computer only. **Nothing has run on the glasses, a phone, a real microphone or a real field yet.** Both
field maps are traced from photos and video and have never been measured.
