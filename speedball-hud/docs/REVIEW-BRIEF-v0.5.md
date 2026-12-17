# Speedball HUD v0.5: review brief (candidate, unreviewed)

For Blaze's Grok reviewer. **Do not merge.** Branch `speedball-hud-v0.5`, folder `speedball-hud/`. Built on the
published v0.4 (17 Dec 2026, 09:14 PT). Everything here was checked on one computer (desktop Chrome, fake microphone,
fake compass, local server). **Nothing has run on the glasses, a phone, a real microphone or a real field.**

## What changed since v0.4

### 1. The lens look (v0.5 design review and Claude Duet's notes)

Flat full field (no ring), the map one quiet grey-blue (#6E9DAA), SNAKE and DORITO counts in the strips beside the
field, one bottom message at a time, the shooter's ring blinking 3 times at 3 Hz then holding, a calmer start screen
(`‹ SNAKE LEFT ›`, TAP TO START), the lens repainted only when what it shows changes, five enemies and four
teammates (5 v 5 with him), doubled-up players drawn side by side.

### 2. Blaze's calls on 17 Dec (intended rule changes)

| Rule before | Rule now | Why (his words, short) |
|---|---|---|
| Enemy marks clearly bigger than any bunker (about 47 px) | Small marks like a UAV dot: enemy diamond about 24 px, teammate dot 14 px; two or more at one bunker a step smaller (× 0.8) | "they don't have to be huge … like Call of Duty UAV dots" |
| Enemy orange #FF8040 | Enemy red #FF6152 (its light share, 30.4 %, still above the map's 30.3 %); their words #FF8A7D | "clear, red, blue" |
| A mark is gone at 10 s | An enemy becomes a **ghost** from 10 to 30 s: a small dotted diamond at the last known bunker, a step fainter at 17 and 24 s (0.72 / 0.52 / 0.34), gone at 30 s. Teammates still go at 10 s | "if it fades out to nothing … I almost don't know where they are anymore" |
| (none) | His **sight cone**: two thin white rays 60° apart, 150 px, a step fainter each third (0.5 / 0.32 / 0.18), only with a compass. Lines only, never a fill | "my own site cones … different opaquenesses … not overly confusing" |

Ghost safety rules (so a ghost cannot get him hurt): a ghost is never live. It is left out of the open-lane alarm, the
cover advice, the SNAKE / DORITO counts and the zoom. There are never more enemy marks than players they have left
(head count, or five if unknown): live marks first, then the freshest ghosts. No ghost sits on a bunker a live mark
holds, and none is drawn between points. Jarvis still answers "who's left" with last-known places and ages.

### 3. From the "Enemy tracking on a HUD" research page

- One mark per player at a bunker: already true. A callout refreshes the mark at its bunker, and a spotter tap
  re-sees the nearest mark within 7 ft (`callouts.js report()/refresh()`, `spotter.html` pointerdown).
- New: **a rising two-note tone** (784 then 1175 Hz, 85 ms each) when an enemy first gets an open lane on him. It plays
  once per lane, from the talker only (one voice per room), never in quiet mode, and needs the Start tap to unlock the
  sound.
- New: **the quiet map**. During a point, when nothing on the lens has changed for 5 s (no new or moved mark, no change
  of kind, no lane, no message), the whole field picture dims to 60 %. Anything new brings it straight back.
- Not taken: Iron Man-style boxes, floating health bars, any filled cone or fan.

### 4. Doubled-up callouts (`callouts.js`)

"two on D2" makes two marks, "one on D2" refreshes one, "three at home" makes three, a list of up to five bunkers,
"five left", "two of us in snake fifty" makes two teammates. Unit suite 1938 / 1938.

## Where to look in the code

`public/hud.html`:

- The constants block near the top: `C` (colours), `W_*` (strokes), `E_RING, E_CORE, E_CALL, M_R, M_CALL, E_SHOT,
  E_GHOST, STACK_K`, `GHOST_MS, GHOST_STEPS`, `QUIET_MS, QUIET_A`, `CONE_*`.
- `ghosts()`, `stackK()`, `prepMark()`, `prepGhost()`, `spreadMarks(n, nMates, mx, my, nLive)`.
- `drawMark()`, `cone()`, `quietWatch()`, `placeTags()` (a third ring of places for age tags: small marks pack
  tighter), and `tone()` / `audioUnlock()` next to `say()`.

## Tests

See `docs/TEST-RESULTS-v0.5.md` for every suite and its result. The lens suite keeps its own model of each mark's
outline (`MARKHITS`, `OVERLAPS`, `WHOLE` in `tests/test_lens_rules.py`), not the page's numbers. Those models were
updated to the v0.5 sizes, and a new section `v05` checks ghosts, the stack step, the sight cone, the tone and the
quiet map. `tests/planted_bugs.py` plants 155 bugs, nine of them new for v0.5.

## Known limits

- Unproven on the glasses: the compass (DeviceOrientation) the sight cone needs, the sound the tone needs, display
  sleep and wake.
- The quiet map dims the whole kept picture, so the ENEMY label and the side counts dim with it.
- Ghost spacing is the same as any doubled-up pair; a ghost has no age written on it (its opacity step shows it).
- Both maps are traced (Maui from video, Sunol from Blaze's drone photo) and never measured.
- The published site runs on Replit Autoscale. It must stay at one machine (Max machines = 1), or two lenses can land
  on different machines and stop sharing a room. Only Blaze can set that, in Replit's Publishing settings.
