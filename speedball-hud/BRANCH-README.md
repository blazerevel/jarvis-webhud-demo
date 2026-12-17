# Speedball HUD v0.4 (candidate, unreviewed)

This branch holds the v0.4 web HUD in the `speedball-hud/` folder. **Do not merge it**: it is a candidate for review
by Blaze's Grok reviewer. The files at the top of the repository are the earlier static demo and are unchanged.

## What it is

A hands-free paintball minimap for Meta Ray-Ban Display glasses (600 × 600 right-eye lens), with Jarvis as a voice in
the ear, for two speedball fields only: Maui Paintball (Olowalu) and Sunol Paintball.

- `speedball-hud/server.js`: a small team server (no dependencies, Node 18+): rooms, live updates (SSE), the field map.
- `speedball-hud/public/`: the pages.
  - `hud.html`: the lens (glasses or phone). Pick MAUI, SUNOL or DEMO once; after that everything is by voice.
  - `spotter.html`: a sideline friend's phone marks enemies and teammates.
  - `layout.html` (served as `/editor`): fix the field map on site.
  - `walk.html`: map a field by walking it with a phone (GPS draft).
  - `check.html`: one-minute glasses check (voice out, microphone, voice in, camera, compass, GPS).
  - `guide.html`: how to use it and what to say.
  - `callouts.js`, `voice.js`, `field.js`, `fields.js`, `walkmap.js`: the logic, shared with the tests.
- `speedball-hud/tests/`: every test suite, the reviewer's repro scripts, fixtures.
- `speedball-hud/docs/`: field sources (`FIELDS.md`), Jarvis's lines (`LINES.md`), walk mapping (`WALK-MAPPING.md`),
  the review brief (`REVIEW-BRIEF-v0.4.md`).

## Run it

```
cd speedball-hud
node server.js            # PORT=3000 by default; open http://localhost:3000/
```

`/hud?auto=demo` runs the lens on a demo point. The test commands and their results are in
`docs/REVIEW-BRIEF-v0.4.md`.

## Status

Tested on a computer only (desktop Chrome, fake microphone, fake GPS, a local server). **Nothing has run on the
glasses, a phone, a real microphone or a real field yet.** Both field maps are traced from photos and video and have
never been measured.
