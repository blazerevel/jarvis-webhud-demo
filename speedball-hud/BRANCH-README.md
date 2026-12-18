# Speedball HUD v0.6b (candidate, unreviewed)

This branch (`speedball-hud-v0.6b`) holds a v0.6 web HUD in the `speedball-hud/` folder. **Do not merge it**: it is a
candidate for review by Blaze's Grok reviewer. The files at the top of the repository are the earlier static demo and
are unchanged. It builds on the `speedball-hud-v0.5` branch. Another session's build of the same spec is on
`speedball-hud-v0.6` (untouched); the two are separate candidates.

## What is new

The lens of Blaze's Dec 17 spec: the whole field top to bottom at its true shape (from `layout_final.json`), the
score on the left, the clock, YOU, HEARD and the field's name on the right, players as small dots just behind their
bunker that fade with age, faint rings for players nobody has called at the start of a point, a green triangle and
sight cone for him, NO LINK in red when the link drops (players hidden, field kept). Callouts "ours snake one" and
"theirs snake two". The compass turns the map round at the other end, between points. Details:
`speedball-hud/docs/REVIEW-BRIEF-v0.6.md`. Results: `speedball-hud/docs/TEST-RESULTS-v0.6.md`.

## Run it

```
cd speedball-hud
node server.js            # PORT=3000 by default; open http://localhost:3000/
```

`/hud?auto=demo` runs the lens on a demo point.

## Status

Tested on a computer only. **Nothing has run on the glasses, a phone, a real microphone or a real field yet.** Both
field maps come from photo models and have never been measured. Not published.
