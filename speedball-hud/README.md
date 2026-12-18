# Speedball HUD — v0.6

**New in v0.6** (details: `docs/REVIEW-BRIEF-v0.6.md`, results: `docs/TEST-RESULTS-v0.6.md`): the lens of Blaze's
Dec 17 spec. The whole field fills the lens top to bottom at its true shape, built from his `layout_final.json`
(photo models), every bunker blue at its own shape and size, taller ones brighter. The score on the left; the clock,
YOU (your bunker), HEARD (the last callout and how old it is) and the field's name on the right. Players are small
dots just behind their bunker (red them, green us) that fade as the news gets older; faint rings mark players nobody
has called yet at the start of a point; you are a green triangle with your sight cone. "ours snake one" and "theirs
snake two" are understood. At the other end the compass turns the map round between points. Not built yet: GPS
snapping of your triangle.

**v0.5** (details: `docs/REVIEW-BRIEF-v0.5.md`): small UAV-style marks (red enemies, cyan teammates, a step
smaller when doubled up), ghosts for enemies last known 10 to 30 s ago (never counted as live), a faint sight cone
from your arrow, a rising tone when an enemy gets an open lane on you, and a map that dims when nothing is changing.

A hands-free, full-field minimap and a voice coach ("Jarvis") for **Meta Ray-Ban Display** glasses, for speedball at
**Maui Paintball (Olowalu)** and **Sunol Paintball**. Around it: a **spotter page** for a friend on the sideline, a
**field map editor**, a **walk-the-field** page, a **glasses check**, a **camera test**, and a tiny team server that links
them. No dependencies.

**Nothing here has run on the real glasses yet.** Everything below was checked in desktop Chrome at 600 × 600 and at
phone sizes, on one machine.

```
server.js             team link: serves the pages, live updates, saved field maps (Node 18+)
public/index.html     landing page: add the HUD and the glasses check to the glasses, spotter and map links
public/hud.html       the glasses app (600 × 600, runs in the glasses' browser; on a phone it adds a bar)   → /hud
public/callouts.js    what he shouts → marks, answers, commands (CALLOUTS)
public/voice.js       what Jarvis says and how (VOICE)
public/fields.js      the two fields: Maui and Sunol (FIELDS)
public/field.js       shared field model: bunker catalog, callout names, line of sight
public/spotter.html   phone page: mark enemies, shots, eliminations, UAV, undo                         → /spotter
public/layout.html    field map editor                                                                 → /editor
public/walk.html      walk the field with a phone to fix the map            (in the merged tree)       → /walk.html
public/check.html     glasses check: voice, microphone, voice commands, camera, compass, GPS, band keys  → /check.html
public/guide.html     how to use it, every phrase                           (in the merged tree)       → /guide.html
tests/                the checks (see "Checks")
```

## 1. Try it on a computer (2 minutes)

```
node server.js            # then open http://localhost:3000
```
Open `/hud` and press **DEMO** for a scripted game, or pick **MAUI** / **SUNOL** and open `/spotter?room=maui` in a
second tab to drive it. Keys stand in for the band: arrows = swipes, Enter = tap. Make the window tall (at least 750 px)
and a bar appears under the lens where you can type callouts ("snake fifty", "jarvis who's left").

## 2. Host it (the glasses need a public HTTPS link)

Any Node host works. On Replit an always-on **Reserved VM** is the dependable choice: the live link stays open and every
device talks to the same server. Autoscale can sleep and could split devices across machines. A static host runs the
**Demo** only.

## 3. Put it on the glasses

1. Meta Wearables Developer Center account, verified, with the glasses' Meta account added as a test account.
2. Developer Mode: Meta AI app → Settings → App Info → tap **App version** five times → **Enable**.
3. On the phone paired with the glasses open your hosted link and tap **Add the HUD to my glasses**, then
   **Add the glasses check to my glasses**. Pin both on the glasses.
4. **Run the glasses check first.** It shows, line by line, what the glasses' browser lets the HUD use.

## 4. Play

**Start screen (before the point, the band works here).** MAUI and SUNOL. The field you used last is already selected, so
it is one tap. Up / down moves between them. Each field shows **SNAKE** and **DORITO** where they are from your base:
if you start from the end where the snake is on your **right**, swipe **right** on the field (swipe left to put it back).
It is remembered for each field.

**Map up (hands-free).** The whole field, flat and upright, their base at the top. The field never turns: only your own
marker does. It is an arrow pointing where your head points (the glasses' compass). The first reading after you pick
the field counts as "facing their base"; **between points a tap of the band** says "I face their base now" (the arrow
points up, the lens says HEADING ALIGNED). With no compass reading yet, or none for 10 s, you are a white dot in an
**amber dashed ring**: it claims no direction. Teammates and enemies never get arrows. During a point no band gesture
does anything at all (the band can misfire while you shoot). **Between points** (no point clock running, nobody marked
on the lens, you on your base) a swipe left or right says which side the snake is on; Jarvis says it back. The system
Back gesture takes you out.

**Talk.** Callouts need no wake word: "snake fifty", "dorito two pinned", "snake two moved to snake fifty",
"I'm in dorito three", "three on two", "snake fifty down". Questions and commands start with "Jarvis": who's left,
am I open, where do I go, count, time, repeat, quiet / tactical / full, new point, undo, and **"Jarvis, switch sides"**
(you start from the other end). The lens takes "switch sides" without "Jarvis" only between points, and callouts.js asks
for "Jarvis" on every command anyway.

**Teams swap ends between points.** Everything follows the side together: the field is drawn as its mirror image, and so
are the marks and your own position; SNAKE and DORITO swap places with their counts; the parked ring view turns the
same way; the compass calibration knows the dorito side is now on your left. A bunker on the 50 that is not on the line,
or one with no twin, is turned around too. Your arrow knows their base is now the other way round: facing it from the
new end, the arrow points up again. (If you switched sides by mistake without moving, the arrow is half a turn off:
switch back, or tap between points while facing their base.)

**Glasses and phone together.** Open the HUD on both in the same room and one of them is the talker: it listens and
speaks. The other draws everything and shows Jarvis' words on its lens, but says nothing, and does not listen while the
talker has a microphone (so a shout is never marked twice). If the talker has no microphone (the glasses' browser may
have no speech recognition), the one that has one takes over by itself. Typing in the phone's bar always works. The
phone's mic button then reads **Other HUD**. Each time the talker changes, the other lens shows who talks for it for
3 s: **VOICE · PHONE** or **VOICE · GLASSES**. At Start nothing is said until the server has named the talker (at most
2.5 s), so not even "Jarvis online" is said twice. (This needs the v0.4 server; with an older one each HUD talks for
itself.)

**While Jarvis speaks** (and for a second after) nothing the microphone hands back is acted on: a recogniser that cuts
one of his lines at a comma could otherwise hand back "their snake two" as a callout. Typing is not affected.

**Display off.** If turning the display off hides the page (not known for the glasses), the link stays open and Jarvis
keeps following the game and speaking; the lens is wiped and the microphone stops (`HIDDEN_MIC` in hud.html turns that
on). When the display comes back the map is there at once.

### What the lens can say about itself

| Words | Where | Meaning |
|---|---|---|
| **NO SIGNAL** + `LINK LOST nS` | whole lens | nothing from the team server for 3 s; no map at all, never an old one; it comes back by itself |
| **NO SIGNAL** + `CONNECTING` | whole lens | the link is still being opened |
| **NO SIGNAL** + `LINK TOO SLOW` | whole lens | messages come, but a round trip takes over 3 s: every mark would be seconds old |
| **NO MIC** | bottom left, amber | Jarvis cannot hear you (blocked, broken, or no speech recognition) |
| **NO SPOTTER** | bottom left, amber | the spotter page has not said "still here" for 6 s; the head count is hidden |
| **LIVE** | bottom left, cyan | linked, spotter on, microphone on |
| **DEMO** / **DEMO · NO MIC** | bottom left | the scripted game |
| the field's note, e.g. **MAP NOT MEASURED** | bottom row, first 4 s | the map is an estimate (the note comes from fields.js; if a field has none: MAP NOT MEASURED; without fields.js: PRACTICE MAP ONLY) |
| **SNAKE ON LEFT** / **SNAKE ON RIGHT** | bottom row | the side you just set (swipe between points, or "Jarvis, switch sides") |
| **HEADING ALIGNED** | bottom row | a tap between points: your arrow now points up |
| **VOICE · PHONE** / **VOICE · GLASSES** | bottom row, 3 s | another lens in the room is now the talker |
| **HUD ERROR** + `WAIT OR RESTART` | whole lens | a drawing fault; the map comes back by itself when it stops |

Every message the page writes is three words or fewer (a bunker name such as THEIR KNUCKLE 2 is one word; "·" is
none). Some lines from callouts.js and voice.js are longer; see "Known limits".

## Lens rules (his; checked on every picture)

| Rule | How the HUD follows it |
|---|---|
| Right eye, 600 × 600, black is see-through | Only lit lines exist; black around a word or a mark is a clear gap |
| 40 px safe margin | Every picture is drawn through a 520 × 520 window, and every word is placed inside it |
| Words 20 px bold or larger | Sizes 20, 24, 38, 44 only, all bold; on the start screen too |
| Thick bright strokes, no fills | Field and bunkers are outlines; only small player marks are solid |
| Enemies stand out from bunkers | An enemy mark is about 45 px across, at least a fifth more than the longest bunker on either field |
| Nothing hides a player mark | Age tags (with their black boxes) and your own marker are drawn first, then the marks, the most important last: a live enemy is never cut by an older mark, a tag or you |
| At most 4 enemies and 4 teammates | Shooter first, then open lanes to you, then seen now, then the freshest |
| Solid = seen in the last 1.5 s; hollow + seconds after; gone at 10 s | Same for both teams; an X (out) also stays 10 s |
| A heard callout is never "seen" | Broken outline with its age from the first frame; a guess at a side shows `?` on its age |
| NO SIGNAL instead of a stale map | 3 s of silence, or a link too slow to trust (see above) |
| No facing arrows | Teammates and enemies have none; only your own marker is an arrow, and only while the compass reads |
| Full field by default | The ring view ("blocks it for no reason") is parked: only with `?view=ring` in the address |

## What the page needs from the server (beyond SPEC.md)

- `GET /events?room=R` (server-sent events): a `layout` event `{layout}`, a first message `{serverNow, spotterAt, state}`,
  a `clock` event `{serverNow, spotterAt}` every second. With the v0.4 server the first message and every clock beat
  also carry `leadId` and `leadMic` (null when no talker is fresh).
- `GET /state?room=R` → `{serverNow, spotterAt, state}` (+ `leadId`, `leadMic`): the polling path, and the link probe on a
  server without `/time`.
- `GET /time`: timed every 2.5 s (the body is not read). A 404 is fine: the page then times `GET /state` instead.
- `POST /state?room=R {lead: {id, mic}}` every 2 s while a field map is up (id: letters and digits, 13 long; mic: always
  true or false) → 204. One talker per room: the sender becomes
  the talker when there is none, when it is the same id, when the talker has been silent 6 s, or when the sender has a
  microphone and the talker has none. It must not count as a spotter's "still here".
- `POST /state?room=R {sentAt, me}`: sent again every 1.2 s (up to 8 s) until the room's `state.me` matches.
- `POST /state?room=R {sentAt, call: {at, events}}` (SPEC, plus `at`: when he said it, on the server's clock as the lens
  knows it), `{sentAt, call: {at, undo: true}}` (a reply `{undone: true}` means the server took the last callout back;
  otherwise the page sends the head count and your bunker as they were) and `{sentAt, call: {at, newPoint: true,
  events: [you on BASE]}}`.
- `GET /layout?room=R` → `{layout}`; `POST /layout?room=R {layout}` (the field's own map, marked `builtin: '<field>'`) and
  `{layout, restore: true}` (the map kept on the glasses, when the server has none or an older one; newest by
  `layout.savedAt`). The v0.4 server answers 200 `{savedAt}` (409 when a restore loses); the page reads only the status.
- The v0.4 server marks a callout itself (its own callouts.js) and sends it back under its own id: the lens's own
  mark gives way to it and is forgotten (one enemy, not two). A spotter page's picture carries `updatedAt` (the state it
  was drawn from); the server puts the glasses' later changes (callouts, "I'm in …") back on top of it.

## Checks

Needs Node 18+, Python 3 and Playwright (`pip install playwright`; Chrome at /usr/bin/google-chrome, or
`playwright install chromium`). Each suite starts its own server on `HUD_TEST_PORT` (default 3124) with a temp data file;
the talker checks start `tests/lead_server.js` (a stand-in for the v0.4 server's talker rule) on `HUD_TEST_PORT2`
(default: the next port). The browser can reach localhost only.

```
python3 tests/test_lens_v06.py [section ...]     # v0.6: the spec's lens on the page itself (layout, mirror, players, you,
                                                 #   HEARD, callouts, the phone bar, NO LINK, status, the compass's turn, fuzz,
                                                 #   missing modules, repaint-on-change, speed)
python3 tests/planted_v06.py                     # v0.6: bugs planted in a copy of the folder; each must be caught
python3 tests/test_lens_rules.py [section ...]   # the v0.5 suite, now run in the parked ring view (which still draws the
                                                 #   v0.5 picture): hands-free, voice in and out, which end, one talker, a
                                                 #   late link, display off, modules; full-field checks are skipped there
python3 tests/test_regression.py                 # field model, compass, editor, spotter, the two fields, the landing page
python3 tests/test_camera_page.py                # the camera test page
python3 tests/planted_bugs.py                    # plants each of 102 bugs in a copy of the page; the suite must catch each
python3 tests/repro_04_link_never_comes_back.py  # ... repro_02, 05, 10 to 17: the REVIEW's scripts, brought to this page
python3 tests/shots.py <folder>                  # pictures of the lens in its main states, with CAPTIONS.txt
```
The lens suite runs the three v0.4 modules as stand-ins (`tests/doubles`), so every check means the same whatever the
real callouts.js, voice.js and fields.js say; its `modules` section also runs whatever modules `public/` holds. The
server, field.js and spotter page are the real v0.4 ones in this folder.

## Known limits

- **Not run on the glasses.** Unknown until then: whether display-off hides the page, whether the browser has
  EventSource, speech recognition, speech output and a wake lock, what the band sends, how the colours and strokes look
  through the lens, the font's real measurements (the 520 × 520 window keeps the margin dark whatever they are).
- **Between points** is a guess from what the lens knows: no point clock, nobody marked, you on your base. Without a
  spotter and without callouts the first seconds of a point look the same, so a band misfire on your base at the horn
  could switch sides (it is said and shown). `FLIP_BY_SWIPE_ON_MAP = false` in hud.html turns the map swipe off; the
  start screen and "Jarvis, switch sides" stay.
- **Your sight cone, and the map turning round by itself,** are only as right as the compass's "up": the first reading
  after picking the field counts as facing their base. A tap between points while facing their base sets it again.
  The turn at the other end stops for the day once he sets the side himself. A compass that drifts, or none (no
  cone, no turn), are not known for the glasses.
- **The maps (v0.6)** come from photo models (Maui about 1.5 ft off, Sunol about 2 ft); nobody has measured them.
  The lens says MAP NOT CHECKED at the start of a point until a map is saved from the editor.
- **Your triangle** moves when you say where you are or the spotter puts you there. GPS snapping (the spec's magnet)
  is not built: the fields are not pinned to the ground and the lens has no GPS feed.
- **Longer lens lines from the modules.** The page's own messages keep to three words, but some lines of voice.js and
  callouts.js do not, e.g. ENEMY DOWN · 3 V 2, POINT LIVE · 3 V 2, LINK BACK · 3 V 2, COUNT · 3 V 2 (four or five words
  if the score counts as three), ENEMY · THEIR SNAKE SIDE, 4 LEFT · THEIR S1 +2. They belong to those modules.
- **The clock** takes the fastest of the last 12 messages, so a delay that is the same on every message still makes marks
  look that much younger; the round-trip check caps it (over 3 s = NO SIGNAL).
- **The spotter page** does not know which end the team plays from; on Maui and Sunol as mapped (every middle bunker on
  the 50) that changes nothing.
- **Hosting:** the room name is the only lock on a room.
- **Rules & safety:** the glasses are not safety eyewear: wear them under an ASTM F1776 goggle. NXL rules ban electronic
  devices during points, so this is for practice and rec play with the field's OK.
