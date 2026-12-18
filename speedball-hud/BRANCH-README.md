# Speedball HUD v0.7 (candidate, unreviewed)

A separate copy of v0.6 (0.6.2). **Do not merge** before Blaze's Grok reviewer has read it; v0.6 and v0.5 are untouched.
Nothing has been pushed or published.

New in v0.7: voice in through the HUD server (the glasses' browser has a microphone but, per Meta, no speech recogniser),
a GPS re-zero at base with a `?` on the lens when the fix is not sure, and `/check2.html` to test the glasses. Setup:
`bash asr/setup.sh` once where the server runs, then `node server.js`. Details: `docs/REVIEW-BRIEF-v0.7.md`,
`docs/TEST-RESULTS-v0.7.md`.

---

# Speedball HUD v0.6 (candidate, unreviewed)

A separate copy of v0.5 (branch `speedball-hud-v0.5`, commit `caf9c95`) with the lens map Blaze approved on 17 Dec
built in. **Do not merge**: it is a candidate for review by Blaze's Grok reviewer. v0.5 is untouched. Nothing has
been pushed or published.

## What is new

The true-size Maui and Sunol maps filling the lens, side strips (score; clock, YOU + bunker, HEARD + last callout),
his marker in a ring behind his bunker, green teammates and red enemies just behind their bunkers, NO LINK only when
the link drops, and callout names the way players call them. Details: `docs/REVIEW-BRIEF-v0.6.md`. Results:
`docs/TEST-RESULTS-v0.6.md`. Picture: `docs/v0.6-lens.png`.

18 Dec update (0.6.1): GPS magnet (opt-in `?gps=1`), camera pings and glances (`/pings`, `/glance`), true-size field
editor with old-format protection, overlap fixes, v0.6 lens tests. See section 4 of the review brief.

## Run it

```
node server.js            # PORT=3000 by default
```

Open `http://localhost:3000/hud?auto=demo&room=maui` (or `room=sunol`) for the demo point on the new map, or `/hud`
and pick MAUI / SUNOL with `/spotter?room=maui` in a second tab to drive it.

## Status

Tested on a computer only. **Nothing has run on the glasses, a phone, a real microphone or a real field yet.** Both
maps are traced from photos and video and have never been measured on site. GPS does not move his marker yet (he is
placed at the bunker he names).
