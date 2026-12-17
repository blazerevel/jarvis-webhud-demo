# Walk the field: mapping a speedball layout with a phone (v0.4 candidate)

**Status: candidate, not reviewed. No phone, no GPS receiver and no field were used.** Every number below comes from
simulated walks (`tests/test_walkmap.js`) or from a desktop browser with a faked GPS (`tests/test_walk_page.py`).
Whether a real phone at Maui or Sunol behaves like any row of the tables is unknown until someone walks a field with it.

**The short answer.** Phone GPS gives a draft to fix by eye, not a map to play on. Only when the phone's
stop-to-stop error is about 1 m (3 ft) or better, with little wander, do two passes put every bunker within 5 ft in
about 8 walks out of 10; at 2 m it is none in 100, and at 3 to 5 m bunkers land 5 to 8 ft off and some come out
swapped. The app cannot make GPS better, but its grade tells these cases apart: of the 264 simulated walks it
graded GOOD, 97 % had every bunker within 6 ft. The real fix is the native iPhone app with ARKit (section 5).

Files: `public/walk.html` (the phone page), `public/walkmap.js` (the logic, no DOM), `tests/test_walkmap.js`,
`tests/test_walk_page.py`. The page is served at `/walk.html`; nothing links to it yet (section 9).

## 1. What he does

Once per field visit, before playing, hands free. About 6 minutes a pass on a 16-bunker half (simulated walker).

1. **Stand on your base** (middle of the start box), press **Mark this spot**, hold still about 4 s.
2. **Walk to their base**, mark it. Now the app knows where the field is, which way it points and how long it is.
3. **Step to the snake-side edge** of the field, anywhere along it, mark it. That gives the width and tells the map
   which side is the snake side.
4. **Bunkers on the 50**: stand an arm's length behind each one that sits on the centre line and tap what it is
   (or say it: "dorito", "can", "snake"…).
5. **Bunkers on your half**: the same for every bunker between the 50 and your base. The far half is drawn as the mirror.
6. **Walk back to your base** and mark it again. Then the report: GOOD / CHECK / POOR with one sentence why.

Then **Walk it again** (the page names each point in turn) and **Save to MAUI** / **Save to SUNOL**. One pass can
never be graded GOOD: the app has no way to know how steady GPS was until points have been visited twice.

Also on the page: live GPS quality in words and feet, a red warning across the map when GPS is too weak to trust,
Undo for the last thing done, tap any bunker to re-walk it, change its type, put it on the 50, turn it or delete it,
"Flip left and right", the screen is kept awake, the walk survives a reload, and saving over an existing map asks
first and can be undone ("Put the old map back"). Voice is off until he turns it on, because the browser's speech
recognition may send audio to Apple or Google (MDN: by default the Web Speech API uses a server-based recogniser).
Apart from that opt-in, nothing leaves the phone except the finished layout, in feet, to this server.

## 2. What the app does with the fixes

**Where he stands.** At the callout spot `field.js` already uses for each piece: 2.5 ft behind it (our-base side),
centred; for a snake beam, 2.3 ft off its middle on the sideline side. The piece is then placed from the spot using
its catalog size. So the HUD's "player at D2" spot lands exactly where he stood. Rotation is not measured: snake
beams default to lying along the sideline, doritos point at the centre line; he can turn a piece by a quarter.

**One hold, one stop.** GPS fixes arrive about once a second. The first second after the tap is ignored, fixes the
phone itself rates worse than ±30 m are dropped, a fix that sits far from the rest is thrown out, and the rest are
averaged with more weight on the ones the phone rates better (no single fix may dominate). If GPS jumps 5 m or more
between two fixes (further than anyone walks in a second), the fixes between the jump out and the jump back are not
used, and the hold waits up to 15 s for it to come back.

**The reference walk, and why this one.** The field frame has five unknowns: where the centre is (2), which way the
field points (1), its length (1) and its width (1), plus one yes/no: which side is the snake side. Your base and
their base give the first four exactly (they are the two points the field model is built on: both start boxes sit on
the long axis, the centre is half-way). One stop on the snake-side edge gives the width and the yes/no in one go.
That is the fewest stops that can work, and they are places he can find without a tape. The four corners were the
alternative: about 540 ft of extra walking round the outside, and the corners say nothing more exact about where the
start boxes are. Length is clamped to 90-200 ft and width to 50-140 ft (NXL fields are 150 x 120 ft according to a
secondary source; the rulebook itself was not read); a length outside that range is graded POOR and says so. If the
edge is skipped, the width is taken from the map the room already has, or 120 ft, and the grade cannot be GOOD.

**One solve.** Every stop is one measurement: where that point is, plus the GPS error at that moment. The error is
modelled as a slow wander shared by stops taken close together in time, plus a part that is separate for each stop.
The frame and every bunker position are solved together by weighted least squares, so both bases, the bunkers on the
50, the closing stop and every re-visit pull on one answer, and the leftovers (residuals) are what the report is
built from. A constant GPS offset cancels exactly: the frame is built from points he walked, not from the map of the
world (test: a 50 m offset changes nothing).

**The constraints, and what each is worth** (table 3 has the numbers):

| constraint | used? | honest verdict |
|---|---|---|
| mirror symmetry (walk one half) | yes | halves the walk; adds no accuracy |
| bunkers on the 50 have y = 0 | yes | exact for those bunkers, and steadies the centre line; 0.1 ft on the median |
| a bunker cannot overlap another, its own mirror image, or leave the field | yes | stops nonsense being drawn; 0.1 ft on the median |
| snake beams lie on one line (only when their positions agree within their error) | yes | makes the snake look right; 0.1 ft on the median |
| fixes close together in time share their error | yes | 0.1 ft on the median, 0.3 ft at the 90 % mark; mostly it makes the grade and the ± honest |
| walk back to your base | yes | the cheapest real gain when GPS wanders: 4.0 -> 3.2 ft median in the wander row of table 4 |
| the jump guard (wait for GPS to come back after a jump) | yes | cuts walks with a bunker 15 ft off from 26 % to 3 % at 1 m noise; cannot see a jump once noise reaches 2 m |
| outlier rejection inside a hold | yes | adds little once the jump guard is on (table 3) |
| re-walk one bunker | yes | walked once before: the new stop replaces the old. Walked twice: it is the tie-breaker (two out of three) |
| a second pass, averaged with the first | yes | the only large gain: a quarter to a third off every figure, and the only proof of steadiness |
| longer holds | offered (`?hold=8`) | helps against fix-to-fix noise only; little against smoothed error (table 4) |

None of the geometric constraints beats GPS noise. Averaging does, and it costs minutes.

**The quality report.** For each bunker a radius that should hold its real error 9 times in 10; pairs of different
bunkers that are closer together than twice the uncertainty of the gap between them (their order could be wrong);
how far GPS wandered between the first and the last stop on his base; how far apart two visits to the same bunker
landed once the estimated wander is taken out; and what was moved to stop overlaps.

**The grade.** GOOD needs proof, not a model: at least 8 bunkers in 10 walked twice, the two visits typically within
3 ft and never more than 8 ft apart, a typical radius of 3.5 ft or less and none over 6 ft, no pair that could be
swapped, sides known, width measured. POOR: bases not a speedball field apart, the phone rating itself worse than
±15 m, more than 20 ft of wander back at base, visits to one bunker typically more than 8 ft apart, or a typical
radius over 12 ft. CHECK is everything else, including a map that needed more than a quarter of its bunkers re-walked. The saved layout is named "MAUI · GPS draft Dec 17" so the HUD's start screen shows what it is.

## 3. The evidence

**Set-up.** A simulated walker (1.3 m/s, 1.5-2.5 s to look and tap, standing within 0.25 m of where he is told) walks
a known layout while a model of a phone's GPS error is added to where he really is, one fix a second. He drives the
same functions the page calls. 100 walks per row, fixed seeds, so `node tests/test_walkmap.js` prints these exact
tables again (about a minute). Error = distance in feet between a recovered bunker and the one that was walked.
"Swap" = two different kinds of bunker, at most 30 ft apart, that came out the other way round. "Names right" = the
callout name (S1, D2, HOME…) is on the bunker it would be on after a perfect walk. All errors are per axis in metres:
"1 m" means each fix is off by about 1 m east-west and 1 m north-south.

#### Table 1. White noise only (each fix independent). Template layout, 100 walks per row. Errors in feet.
| GPS noise per fix, walk | median | 90 % | worst | walks with every bunker within 5 ft | walks with a swap | names right | GOOD / CHECK / POOR |
|---|---|---|---|---|---|---|---|
| 1 m, one pass, plain averaging, nothing else | 3.0 | 5.7 | 11.4 | 16 % | 0 % | 100 % | 0 / 100 / 0 |
| 1 m, one pass + back to base, everything on | 2.5 | 5.1 | 9.7 | 21 % | 0 % | 100 % | 0 / 100 / 0 |
| 1 m, two passes, everything on | 2.0 | 3.6 | 6.2 | 80 % | 0 % | 100 % | 8 / 92 / 0 |
| 2 m, one pass, plain averaging, nothing else | 5.6 | 10.5 | 21.5 | 0 % | 0 % | 94 % | 0 / 68 / 32 |
| 2 m, one pass + back to base, everything on | 4.7 | 9.1 | 16.6 | 0 % | 0 % | 96 % | 0 / 89 / 11 |
| 2 m, two passes, everything on | 3.5 | 6.5 | 11.8 | 0 % | 0 % | 99 % | 0 / 98 / 2 |
| 3 m, one pass, plain averaging, nothing else | 8.2 | 15.2 | 31.8 | 0 % | 9 % | 87 % | 0 / 0 / 100 |
| 3 m, one pass + back to base, everything on | 6.8 | 13.2 | 26.1 | 0 % | 7 % | 90 % | 0 / 2 / 98 |
| 3 m, two passes, everything on | 5.0 | 9.5 | 20.0 | 0 % | 1 % | 94 % | 0 / 37 / 63 |
| 5 m, one pass, plain averaging, nothing else | 13.0 | 24.2 | 42.5 | 0 % | 65 % | 74 % | 0 / 0 / 100 |
| 5 m, one pass + back to base, everything on | 11.0 | 21.5 | 42.2 | 0 % | 60 % | 79 % | 0 / 0 / 100 |
| 5 m, two passes, everything on | 8.1 | 15.4 | 33.5 | 0 % | 22 % | 85 % | 0 / 0 / 100 |

#### Table 2. The same white noise plus: smoothed error 0.7 m (10 s memory), slow wander 2 m (10 min memory), a 10 m jump every 2 min on average.
| GPS noise per fix, walk | median | 90 % | worst | walks with every bunker within 5 ft | walks with a swap | names right | GOOD / CHECK / POOR |
|---|---|---|---|---|---|---|---|
| 1 m + extras, one pass, plain averaging, nothing else | 6.9 | 13.6 | 49.3 | 0 % | 13 % | 93 % | 0 / 100 / 0 |
| 1 m + extras, one pass + back to base, everything on | 4.9 | 9.6 | 30.5 | 0 % | 4 % | 97 % | 0 / 89 / 11 |
| 1 m + extras, two passes, everything on | 3.4 | 6.7 | 18.3 | 5 % | 0 % | 99 % | 0 / 95 / 5 |
| 2 m + extras, one pass, plain averaging, nothing else | 8.3 | 16.0 | 49.9 | 0 % | 16 % | 89 % | 0 / 3 / 97 |
| 2 m + extras, one pass + back to base, everything on | 6.8 | 13.5 | 51.3 | 0 % | 7 % | 92 % | 0 / 36 / 64 |
| 2 m + extras, two passes, everything on | 5.0 | 10.0 | 24.2 | 0 % | 1 % | 96 % | 0 / 57 / 43 |
| 3 m + extras, one pass, plain averaging, nothing else | 10.1 | 19.4 | 53.3 | 0 % | 30 % | 83 % | 0 / 0 / 100 |
| 3 m + extras, one pass + back to base, everything on | 8.5 | 16.5 | 53.3 | 0 % | 13 % | 88 % | 0 / 0 / 100 |
| 3 m + extras, two passes, everything on | 6.2 | 12.5 | 30.5 | 0 % | 4 % | 93 % | 0 / 6 / 94 |
| 5 m + extras, one pass, plain averaging, nothing else | 14.5 | 26.9 | 61.6 | 0 % | 68 % | 72 % | 0 / 0 / 100 |
| 5 m + extras, one pass + back to base, everything on | 12.7 | 24.7 | 61.5 | 0 % | 65 % | 77 % | 0 / 0 / 100 |
| 5 m + extras, two passes, everything on | 9.2 | 17.7 | 45.1 | 0 % | 28 % | 85 % | 0 / 0 / 100 |

#### Table 3. One thing switched off at a time. GPS: 1 m white + the extras of table 2. Two passes unless the row says otherwise.
| what is different | median | 90 % | worst | walks with every bunker within 5 ft | walks with a swap | names right | GOOD / CHECK / POOR |
|---|---|---|---|---|---|---|---|
| everything on (two passes) | 3.4 | 6.7 | 18.3 | 5 % | 0 % | 99 % | 0 / 95 / 5 |
| outlier rejection inside a hold off | 3.5 | 6.7 | 17.8 | 4 % | 0 % | 99 % | 0 / 91 / 9 |
| jump guard off | 3.9 | 8.5 | 25.2 | 0 % | 1 % | 98 % | 0 / 81 / 19 |
| outlier rejection and jump guard both off | 3.9 | 8.1 | 26.0 | 0 % | 1 % | 98 % | 0 / 85 / 15 |
| "fixes close in time share their error" off | 3.5 | 7.0 | 17.4 | 3 % | 0 % | 99 % | 0 / 38 / 62 |
| centre-line bunkers not pinned to the 50 | 3.5 | 6.7 | 18.3 | 5 % | 0 % | 99 % | 0 / 95 / 5 |
| no-overlap / inside-the-field off | 3.5 | 6.7 | 18.3 | 6 % | 0 % | 99 % | 0 / 95 / 5 |
| snake beams not put on one line | 3.5 | 6.7 | 18.3 | 4 % | 0 % | 99 % | 0 / 95 / 5 |
| second pass in reverse order | 3.5 | 7.1 | 19.3 | 8 % | 0 % | 99 % | 0 / 91 / 9 |
| holds of 8 s instead of 4 s | 3.5 | 6.8 | 18.7 | 7 % | 0 % | 99 % | 0 / 95 / 5 |
| no second pass (one pass + back to base) | 4.9 | 9.6 | 30.5 | 0 % | 4 % | 97 % | 0 / 89 / 11 |
| one pass, never back to base | 5.9 | 11.9 | 28.5 | 0 % | 4 % | 95 % | 0 / 90 / 10 |
| one pass, never back to base, every constraint off | 6.9 | 13.6 | 49.3 | 0 % | 13 % | 93 % | 0 / 100 / 0 |

The second pass is walked in the same order as the first. The reverse order measures the same within the noise of
100 walks; the same order was kept because every point is then re-visited a full pass later and the instruction is
simpler.

#### Table 4. Other kinds of GPS error. Two passes, everything on, unless the row says one pass.
| GPS error | median | 90 % | worst | walks with every bunker within 5 ft | walks with a swap | names right | GOOD / CHECK / POOR |
|---|---|---|---|---|---|---|---|
| white 0.5 m (an optimistic best case) | 1.1 | 2.2 | 4.5 | 100 % | 0 % | 100 % | 100 / 0 / 0 |
| smoothed 1 m, 10 s memory, no white | 3.0 | 5.7 | 9.8 | 8 % | 0 % | 99 % | 0 / 100 / 0 |
| the same, holds of 8 s | 2.7 | 5.1 | 8.9 | 27 % | 0 % | 100 % | 0 / 100 / 0 |
| smoothed 2 m, 30 s memory | 6.0 | 11.0 | 20.3 | 0 % | 0 % | 95 % | 0 / 72 / 28 |
| wander 2 m, 30 min memory, white 0.3 m | 1.5 | 3.0 | 5.9 | 94 % | 0 % | 100 % | 95 / 5 / 0 |
| wander 2 m, 10 min memory, white 0.3 m | 2.5 | 4.5 | 8.5 | 67 % | 0 % | 100 % | 15 / 83 / 2 |
| the same, one pass + back to base | 3.2 | 6.3 | 12.3 | 17 % | 0 % | 99 % | 0 / 100 / 0 |
| the same, one pass, never back to base | 4.0 | 8.2 | 15.5 | 13 % | 0 % | 98 % | 0 / 100 / 0 |
| wander 3 m, 5 min memory, white 0.3 m | 4.6 | 8.5 | 16.0 | 4 % | 0 % | 98 % | 0 / 81 / 19 |
| "good phone": 0.5 m white, 0.4 m smoothed, 1.5 m wander (15 min), rare jumps | 2.1 | 4.0 | 7.1 | 80 % | 0 % | 100 % | 7 / 93 / 0 |
| the same, one pass + back to base | 3.0 | 5.5 | 10.1 | 21 % | 0 % | 100 % | 0 / 100 / 0 |
| the same, phone always claims ±4.7 m | 2.1 | 3.9 | 7.8 | 77 % | 0 % | 100 % | 2 / 98 / 0 |
| the same, phone claims a random ±2-25 m | 2.2 | 4.2 | 7.6 | 71 % | 0 % | 100 % | 0 / 91 / 9 |
| the same, he always stands 1 ft closer than asked | 2.1 | 4.0 | 6.7 | 73 % | 0 % | 100 % | 9 / 91 / 0 |

"Smoothed" error is the one to fear: a phone does not report raw fixes, it reports a filtered track, so the fixes
inside one hold may all be wrong in the same direction. Then the hold averages nothing, and only a visit minutes
later is a fresh look.

#### Table 5. The two other layouts. Two passes, everything on.
| layout, GPS error | median | 90 % | worst | walks with every bunker within 5 ft | walks with a swap | names right | GOOD / CHECK / POOR |
|---|---|---|---|---|---|---|---|
| tight (24 pieces, some 9 ft apart), "good phone" | 2.2 | 4.3 | 9.0 | 57 % | 0 % | 100 % | 9 / 91 / 0 |
| tight (24 pieces, some 9 ft apart), 1 m + extras | 3.6 | 6.8 | 29.5 | 0 % | 1 % | 99 % | 0 / 95 / 5 |
| tight (24 pieces, some 9 ft apart), 3 m white | 5.1 | 9.8 | 17.7 | 0 % | 12 % | 97 % | 0 / 23 / 77 |
| small (10 pieces, 100 x 70 ft), "good phone" | 2.1 | 3.6 | 6.8 | 85 % | 0 % | 99 % | 19 / 81 / 0 |
| small (10 pieces, 100 x 70 ft), 1 m + extras | 3.6 | 6.5 | 17.9 | 17 % | 1 % | 98 % | 0 / 99 / 1 |
| small (10 pieces, 100 x 70 ft), 3 m white | 5.5 | 10.1 | 18.6 | 0 % | 1 % | 95 % | 0 / 35 / 65 |

#### Table 6. What the grade is worth: all 2800 two-pass walks above, by the grade the app gave.
| grade | walks | every bunker within 5 ft | within 6 ft | within 8 ft | median bunker error |
|---|---|---|---|---|---|
| GOOD | 264 | 92 % | 97 % | 100 % | 1.5 ft |
| CHECK | 1904 | 32 % | 46 % | 73 % | 3.0 ft |
| POOR | 632 | 2 % | 3 % | 8 % | 6.3 ft |

The grade is strict on purpose. Many maps that are in fact fine get CHECK (80 % of the two-pass walks at 1 m white
noise have every bunker within 5 ft; 8 % are graded GOOD). A CHECK is a draft to look over, not a failure.

#### Table 7. Is the ± figure honest? Share of bunkers whose real error was inside the radius the app gave ("9 in 10").
| GPS error | one pass + back to base | two passes |
|---|---|---|
| white 1 m | 97 % | 92 % |
| white 3 m | 93 % | 93 % |
| 1 m + extras | 88 % | 90 % |
| 3 m + extras | 90 % | 91 % |
| wander 2 m, 10 min | 89 % | 83 % |
| "good phone" | 94 % | 89 % |
| smoothed 2 m, 30 s | - | 81 % |
| wander 3 m, 5 min | - | 79 % |
| phone claims a random ±2-25 m | - | 100 % |

The ± is about right when the error looks like the model, and too tight (8 in 10 instead of 9 in 10) when GPS
wanders fast or its error is strongly smoothed. That is one reason the grade leans on re-visits, not on the ±.

**Good enough to play on** (every bunker within about 5 ft, nothing swapped, names right, in at least 8 walks of 10):
0.5 m per fix; 1 m per fix with no wander; the "good phone" mix; a 2 m wander with a 30-minute memory and little
noise. Always with two passes: with one pass the 1 m row and the "good phone" row manage 21 %, and after one pass the
app cannot tell which kind of day it is.

**Not good enough:** 2 m per fix (0 % of walks, a typical bunker 3.5 ft off, 1 in 10 beyond 6.5 ft); 1 m per fix
plus realistic wander and jumps (5 %, a few bunkers 10-18 ft off); smoothed error of 1 m (8 %). At 3 m a typical
bunker is 5 ft off and 1 in 10 is beyond 9.5 ft; at 5 m it is 8 ft and 15 ft, and 22 % of walks have a swap.

**Where a real phone sits is not known.** GPS.gov puts phones within about 4.9 m (16 ft) under open sky. That is
the absolute error, most of which is a slowly changing offset that this method cancels; what matters here is how
much the error changes from stop to stop over 6 to 12 minutes, and I found no measurement of that for a phone carried
round an open field (unconfirmed). The "±" a phone reports is no help in telling: the W3C spec says the figure should
be a 95 % radius, Android documents a 68 % radius, and Apple's documentation gives no confidence level (an answer on
Apple's developer forum says roughly 63-68 %). The page therefore uses it only as a warning light (over 8 m: weak;
over 15 m: do not trust) and lets the second pass decide.

## 4. What is unproven

- **Everything about real hardware.** Update rate and smoothing of `navigator.geolocation` on his phone; whether
  readings freeze while he stands still; how the phone's own "±" relates to anything; whether the screen stays awake
  (the Screen Wake Lock API is in Safari from iOS 16.4, with gaps for home-screen web apps before 18.4); whether iOS
  speech recognition, the beeps and the spoken confirmations get along.
- **The error model.** White, smoothed, wander and jumps are my guesses at how a phone errs. The jump guard in
  particular is tuned to the jumps I invented (10 m, 2-6 s).
- **The stance.** "An arm's length behind, in the middle" is assumed good to 0.25 m. A steady 1 ft habit costs little
  in simulation (table 4); a sloppy one would cost more.
- **Rotation** of pieces is a default, not a measurement. **Names** beyond S/D numbers, HOME, CENTER, SC and DC are
  not guessed (the template's "MT" comes out as TEMPLE).
- **Sunlight legibility, one-handed use, touch targets**: designed for (white ground, black ink, 44 px+ targets,
  nothing said by colour alone) and checked in a 390 x 760 desktop browser only.

## 5. The better way: ARKit in the native iPhone app

**What it is.** ARKit world tracking follows the phone's own movement by combining the camera image with the motion
sensors (Apple calls it visual-inertial odometry). It gives position in metres relative to where the session started,
with no GPS at all.

**What accuracy to expect.** Kim et al. (Sensors, 2022) walked an iPhone 12 Pro Max running ARKit round closed
loops and measured how far the track ended from where it started: 2.01 m after a 514 m outdoor campus loop, 0.26 m
after a 446 m car-park loop, 0.14-0.79 m after 84-145 m indoors; about 0.02 m of drift per second. That is 0.06 % to
0.54 % of the distance walked (my arithmetic from their table). One pass of the template is about 250 m (810 ft) of
walking, so the raw track should close to within roughly 0.15-1.3 m (0.5-4.5 ft), and marking the base again at the
end (step 6 here) lets that be spread back along the walk. **My estimate, not a measurement: bunkers within 1-2 ft**, several
times better than phone GPS at its best and not dependent on the day's satellites. Not confirmed on turf, in full
sun, at either field.

**What can go wrong.** Apple's guidance: tracking gets worse when the camera cannot see detail (a blank wall, a dark
scene) and when the phone moves too fast or shakes. An inflatable bunker filling the view is a blank wall. So the
camera should look at the ground and the surroundings while he walks, and the app should show ARKit's own tracking
state ("slow down", "not enough detail"). Whether ARKit also corrects its drift when it sees a place again during one
session was not confirmed.

**LiDAR (Pro phones).** Apple gives its range as up to 5 m, indoors and outdoors. That is no help for the frame of a
150 ft field, but it can measure the bunker itself from where he stands: how far its face is and how wide it is. That
would replace the "arm's length" assumption and could give the rotation. Performance in direct sun: unconfirmed.

**Not to count on:** ARKit geo-tracking (anchoring to map coordinates) works only where Apple has street-level
imagery and must be checked per location at run time. Not checked for Olowalu or Sunol.

**How the walk maps onto it.** The same six steps and the same screens. "Mark this spot" stores the phone's ARKit
position in place of a 4 s GPS average, so a mark is instant. The frame (two bases and the edge), the mirror, the
constraints, the report and the saved layout format are unchanged; the second pass becomes a quick check.

**What would need to be built.** (1) One screen in the iOS app running an `ARSession` with world tracking and a
Mark button or voice command. (2) A bridge that feeds marks to the solver: `walkmap.js` is plain JavaScript with no
DOM, so it can run as it is inside the app (JavaScriptCore) with stops given in ARKit metres, or be ported to Swift
against `tests/test_walkmap.js`. (3) The same `POST /layout?room=…`. (4) Optional: LiDAR measurement of each bunker.
(5) A field test against a tape measure, which is the evidence this document does not have.

## 6. Mapping from a walk-around video

**What it would take.** Structure-from-motion or SLAM software (COLMAP is the usual open tool) recovers the camera's
path and a cloud of 3D points from overlapping frames. Then three more things are needed: a true scale (a
single-camera reconstruction has none, so one known length such as base to base must be supplied; this is the
standard textbook result, not re-checked here), the field frame (bases and edge picked out by hand), and the
bunkers themselves found and typed in the images, which needs a detector trained on pictures of these bunkers. No
such pictures exist in this project.

**Why this scene is hard.** COLMAP's own capture advice is: good texture and no texture-less images, steady lighting
without shiny surfaces, high overlap, and viewpoints that move rather than only turn. A speedball field is nearly
the opposite: large single-colour glossy vinyl shapes that all look alike, turf that repeats, see-through netting,
hard sun and shadow, other people moving, and a hand-held or head-worn camera that shakes and mostly moves forward.
Apple says the same of its Object Capture: it works best with enough texture, and low-texture objects need LiDAR.

**Realistic chance of an automatic map today.** Low, and unmeasured: no video was available and no reconstruction was
run. My estimate is that the camera path can often be recovered if he films the surroundings (poles, trees,
buildings) rather than the bunkers, and that finding and typing the bunkers automatically is where it fails without
training data. I would put a usable fully automatic map from one casual clip well under even odds.

**A semi-automatic version that could work.** He walks his half recording, stops a second at each bunker and says
what it is. Offline: speech-to-text gives the type and the moment; the reconstruction gives where the camera was at
that moment; those are exactly the "stops" `walkmap.js` already takes, so the frame, mirror, constraints and report
come for free; he then confirms the draft in the editor over a top-down picture of the reconstruction. It needs: a
way to upload a large video, a machine to run the reconstruction (this project's server has no dependencies and no
compute), a known length for scale, care with footage of other people, and a review screen. If the phone records
with ARKit running, the camera path comes with the video and the reconstruction step disappears, which is why
section 5 is the better use of the effort.

## 7. The glasses instead of the phone

- **A web app on the Display glasses can read the phone's GPS.** Meta's developer blog (May 14, 2026) lists motion
  and orientation data, phone GPS, Neural Band input and local storage as available to Web Apps. So the walk could
  run on the lens with the phone in a pocket and the band as the Mark button. It is the same GPS, so the same limits
  as above, and a phone in a pocket sees less sky (effect unconfirmed). Not confirmed: that the glasses' browser
  delivers a fix every second, keeps the lens on for ten minutes, or supports a wake lock.
- **No microphone or camera for web apps.** Meta's documentation says only the Device Access Toolkit (the native
  iOS/Android SDK) can use the glasses' camera or capture microphone audio. So "say dorito" would not work in a
  glasses web app the way it does on the phone page; the band would pick the type from a short list.
- **This page must not be put on the lens.** It is white, filled and small-typed: every lens rule broken. A lens
  version would be a separate 600 x 600 page (black, outlines, 20 px bold or larger, one instruction at a time)
  on top of the same `walkmap.js`. Not built.
- **The glasses' camera for the video route** is reachable only from a native app through the toolkit, or by recording
  a clip in the Meta AI app. Meta describes a 12 MP camera with up to 3K video; a review lists 1440 x 1920 at 30 fps
  for the Display model (unconfirmed which applies). There is no depth sensor.
- **For now:** phone in hand at chest height, glasses optional.

## 8. Sources (read 2026-12-17; some from cached copies a few weeks old)

- GPS.gov, GPS Accuracy: https://www.gps.gov/systems/gps/performance/accuracy/
- W3C Geolocation, accuracy should be a 95 % figure: https://www.w3.org/2008/geolocation/track/issues/49 and
  https://developer.mozilla.org/en-US/docs/Web/API/GeolocationCoordinates/accuracy
- Android `Location.getAccuracy()`, 68th percentile: https://developer.android.com/reference/android/location/Location
- Apple `CLLocation.horizontalAccuracy`: https://developer.apple.com/documentation/corelocation/cllocation/horizontalaccuracy
  and forum answer https://developer.apple.com/forums/thread/699996
- Apple, Understanding World Tracking: https://developer.apple.com/documentation/arkit/understanding-world-tracking
- Kim, Kim, Song, Lee, Jung, Kim, "A Benchmark Comparison of Four Off-the-Shelf Proprietary Visual-Inertial Odometry
  Systems", Sensors 22(24):9873, 2022: https://pmc.ncbi.nlm.nih.gov/articles/PMC9785098
- Apple newsroom, iPad Pro with LiDAR Scanner (2020): https://www.apple.com/newsroom/2020/03/apple-unveils-new-ipad-pro-with-lidar-scanner-and-trackpad-support-in-ipados
- Apple `ARGeoTrackingConfiguration`: https://developer.apple.com/documentation/arkit/argeotrackingconfiguration
- COLMAP tutorial, capture advice: https://colmap.github.io/tutorial.html
- Apple WWDC23, Meet Object Capture for iOS: https://developer.apple.com/videos/play/wwdc2023/10191/
- Meta, "The wait is over: Build for display glasses starting today": https://developers.meta.com/blog/build-for-display-glasses/
- Meta Wearables developer documentation: https://wearables.developer.meta.com/docs/develop/dat
- Meta, glasses technology page (camera): https://www.meta.com/ai-glasses/glasses-technology-101/
- MDN, Screen Wake Lock API: https://developer.mozilla.org/docs/Web/API/Screen_Wake_Lock_API ; support table https://caniuse.com/wake-lock
- MDN, Using the Web Speech API: https://developer.mozilla.org/docs/Web/API/Web_Speech_API/Using_the_Web_Speech_API
- NXL field size (secondary source, rulebook not read): https://propaintball.com/nxl-field-size/

## 9. For the owners of other files

- `public/index.html`: a button under "Edit the field layout": `<a class="btn" id="walk" href="walk.html">Walk the field (GPS draft)</a>`
  and in `apply()`: `document.getElementById('walk').href = 'walk.html?room=' + encodeURIComponent(room);`
  (with `?room=maui` or `?room=sunol` the page opens on that field; without it, it offers MAUI and SUNOL).
- `public/hud.html`: a layout whose name contains "GPS draft" is an estimate. Treat it like `mapped:false` in
  SPEC.md and say so on the start screen.
- `server.js` (optional): `'/walk': 'walk.html'` in `ROUTES`.
- `README.md`: list `node tests/test_walkmap.js` and `python3 tests/test_walk_page.py` under Checks.
