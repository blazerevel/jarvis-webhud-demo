# What Jarvis says: every line (web HUD v0.4)

Jarvis is one voice with two jobs. As your **IGL** it tells you what to do, calmly and in few words. As the
**announcer** it tells you what just happened, and hypes you up when something real happened.

This file lists every line Jarvis says by itself, each wording of it (it never uses the same wording twice in a
row), when it is said and how urgent it is. The answers to your questions ("Jarvis, who's left?") and the
confirmations of your own callouts are not here: the callouts module writes those.

**Status: written and checked on a computer only. Nobody has heard these through the glasses yet.** The voice itself
is whichever voice the glasses have; this file is about the words.

## How to change a line

1. Mark up this file any way you like and hand it back, or just say what you want changed.
2. The words live in one block near the top of `public/voice.js` called `LINES`: one entry per row here, same
   names, same order. Change the text between the quotes there.
3. Run `node tests/test_voice.js --write-lines` to write this file again, then `node tests/test_voice.js`.
   The checks fail while this file and `voice.js` say different things.

What the checks ask of any new wording: short common words; numbers as words ("two", never "2"); only letters,
spaces and `, . ' ! ?`; at most 16 words a line, 12 a sentence and 8 between two pauses; the place first, then
what is happening; for the lens at most 3 words (a place like THEIR S50 or a count like 3 V 2 is one word) and at most
28 characters, only `A-Z 0-9 - ? + · … : '` and spaces; nothing copied from a game;
and **no sentence that the callout parser would take as a callout** (next section).

## Jarvis must never sound like a callout

The glasses' microphones hear Jarvis as well as you. Whatever they hear goes to the callout parser
(`public/callouts.js`), which turns anything a player would shout into a mark or a count on the map. If Jarvis said
"Enemy down." on its own, the parser would take one more enemy off the count. So no sentence Jarvis says is a callout:

- a place never stands alone: "Their snake two, shooting at you." is one sentence, never "Their snake two." and then the rest;
- "Enemy down", "Two left", "Three on two", "Snake side" never stand alone either: they are joined to words a player would
  not shout ("You are up, three on two.") or said another way ("That leaves two.", "on the snake side");
- a bunker to take is "Move to dorito one.", never "Cover, dorito one." ("dorito one" alone would be an enemy there).

`node tests/test_voice.js echo` runs every line, every sentence and every run of sentences Jarvis can say, with the bunker
names of the template field, an odd test field, Maui and Sunol, through the parser (as written and as a speech recogniser
writes it, and right after you said "Jarvis") and fails on anything that is not "none". It cannot stop a recogniser that
cuts a line in the middle of a sentence, so the HUD should also not act on its microphone while Jarvis is speaking.

## Maps that were never measured

Maui and Sunol are traced from a video and a drone photo (`mapped: false` in `public/fields.js`). An open lane, the
bunker to take and "lane closed" come from the shapes on that map, so on those fields they are said as what the map says
(the `_map` lines: "map shows a lane on you", "Map says try dorito one"), never as certain. What was seen, the counts
and your callouts are said the same on every field.

## Priorities and modes

| Priority | Name | What it means |
|---|---|---|
| 0 | DANGER | Said first. Cuts into anything. |
| 1 | IGL | What to do. Goes before the announcer; cuts into hype. |
| 2 | EVENT | The announcer: what just happened. |
| 3 | HYPE | Full mode only. Never over a danger or IGL line. |

**full** = everything. **tactical** = no hype. **silent** = Jarvis says nothing by itself (it still answers you).

## Words that are filled in

| In the tables | What is said | Example |
|---|---|---|
| `{enemy}` | Where an enemy is: the bunker name from the field layout. An enemy at one of YOUR bunkers is "your ...". No bunker near: "open field, snake side". | "their snake fifty" |
| `{cover}` | The nearest bunker that no known enemy can see | "dorito one" |
| `{where}` | Where an elimination happened (table below) | "on the snake side" |
| `{open}` | Said instead of `{where}` when that was your last marked player on that side (table below) | "Your snake side is open." |
| `{count}` | One of the count endings (table below) | "That leaves two." |
| `{matchup}` | Your players on their players; left out if the count is not known | "three on two" |
| `{us}` `{them}` `{n}` | A number, as a word | "three" |
| `{sides}` | How many on each side | "one snake side, two dorito side" |
| `{fifty}` | The fifty bunker they hold | "snake fifty" |
| `{age}` | How long, rounded down to five seconds; left out if nobody knows | "Twenty seconds." |
| `{time}` | Time left on the point clock | "thirty seconds" |

The "for example" column shows the first wording with the slots filled in, and the "on the lens" column the text the
lens shows while that line is spoken (THEIR S2 is the enemy bunker, 2 LEFT or 3 V 2 the count).

## Danger lines (priority 0)

Said before anything else. A danger line cuts into whatever Jarvis is saying. The first words are always the place, and they are the same every time, so you know the call from its first second.

| Line | When it is said | What Jarvis says (each wording) | For example | On the lens | Stays fresh |
|---|---|---|---|---|---|
| `shot_cover` | A new shot at you (spotter "Shot from", or the camera), that enemy has the open lane on you, and a bunker no known enemy can see is known. | 1. "{enemy}, shooting at you. Move to {cover}."<br>2. "{enemy}, firing at you. Get to {cover}." | "Their snake two, shooting at you. Move to dorito one." | INCOMING · THEIR S2 | 7 s |
| `shot_cover_map` | The same on a field whose map was never measured: the shot is real, the bunker to take is only what the map says. | 1. "{enemy}, shooting at you. Map says try {cover}."<br>2. "{enemy}, firing at you. Map says try {cover}." | "Their snake two, shooting at you. Map says try dorito one." | INCOMING · THEIR S2 | 7 s |
| `shot` | A new shot at you from a marked enemy, and no safe bunker is known. Not said for a shot you called out yourself. | 1. "{enemy}, shooting at you."<br>2. "{enemy}, firing at you." | "Their snake two, shooting at you." | INCOMING · THEIR S2 | 7 s |
| `shot_unknown` | A shot at you is reported but the shooter is not on the map. | 1. "Shots at you. Shooter not seen."<br>2. "Taking shots. Shooter not seen." | "Shots at you. Shooter not seen." | INCOMING · SHOOTER UNKNOWN | 7 s |
| `lane_cover` | An enemy seen in the last 3 seconds has an open lane on you, and a bunker no known enemy can see is known. | 1. "{enemy}, open lane on you. Move to {cover}."<br>2. "{enemy}, open lane on you. Get to {cover}." | "Their snake two, open lane on you. Move to dorito one." | OPEN LANE · THEIR S2 | 7 s |
| `lane_cover_map` | The same on a field whose map was never measured: the lane and the bunker both come from that map. | 1. "{enemy}, map shows a lane on you. Try {cover}."<br>2. "{enemy}, map says lane on you. Try {cover}." | "Their snake two, map shows a lane on you. Try dorito one." | LANE? · THEIR S2 | 7 s |
| `lane_open` | An enemy seen in the last 3 seconds has an open lane on you, and no safe bunker is known. | 1. "{enemy}, open lane on you. Stay tight."<br>2. "{enemy}, open lane on you. Hold tight." | "Their snake two, open lane on you. Stay tight." | OPEN LANE · THEIR S2 | 7 s |
| `lane_open_map` | The same on a field whose map was never measured. | 1. "{enemy}, map shows a lane on you. Stay tight."<br>2. "{enemy}, map says lane on you. Hold tight." | "Their snake two, map shows a lane on you. Stay tight." | LANE? · THEIR S2 | 7 s |
| `lane_heard_cover` | An open lane and a safe bunker, but the enemy is only known from a callout (heard, not seen), so it is said as a maybe. | 1. "{enemy}, by callout. Possible lane on you. Move to {cover}."<br>2. "{enemy}, by callout. Possible lane on you. Get to {cover}." | "Their snake two, by callout. Possible lane on you. Move to dorito one." | LANE? · THEIR S2 | 7 s |
| `lane_heard_cover_map` | The same on a field whose map was never measured (the lane is already a maybe; the bunker becomes a "try"). | 1. "{enemy}, by callout. Possible lane on you. Try {cover}."<br>2. "{enemy}, by callout. Maybe a lane on you. Try {cover}." | "Their snake two, by callout. Possible lane on you. Try dorito one." | LANE? · THEIR S2 | 7 s |
| `lane_heard` | A heard-only enemy that may have a lane on you, and no safe bunker is known (on any field: it is already a maybe). | 1. "{enemy}, by callout. Possible lane on you. Stay tight."<br>2. "{enemy}, by callout. Possible lane on you. Hold tight." | "Their snake two, by callout. Possible lane on you. Stay tight." | LANE? · THEIR S2 | 7 s |
| `cover_go` | You were just told (or you called out yourself) who is shooting at you, and now a safe bunker is known. | 1. "Move to {cover}."<br>2. "Get to {cover}." | "Move to dorito one." | COVER · D1 | 7 s |
| `cover_go_map` | The same on a field whose map was never measured. | 1. "Map says try {cover}."<br>2. "Try {cover}, check it." | "Map says try dorito one." | COVER? · D1 | 7 s |

## IGL lines (priority 1)

What to do, or what to assume. They go before the announcer and cut into hype. Anything that rests on old or heard-only information says so.

| Line | When it is said | What Jarvis says (each wording) | For example | On the lens | Stays fresh |
|---|---|---|---|---|---|
| `link_lost` | The link to the server is lost (the lens shows NO SIGNAL). Said once per loss. | 1. "Link lost. Map is off. Play what you see."<br>2. "No signal. Map is off. Play what you see." | "Link lost. Map is off. Play what you see." | NO SIGNAL | 6 s |
| `link_back` | The link is back after a loss you were told about. Said once, with the head count if it is known. | 1. "Link is back, {matchup}."<br>2. "Signal is back, {matchup}." | "Link is back, three on two." | LINK BACK · 3 V 2 | 6 s |
| `lane_clear` | After an open-lane warning: that enemy was seen at another bunker, or you changed bunker, and no known enemy has a lane on you now. Never said just because a mark got old. | 1. "Lane closed. No known lane on you."<br>2. "You are clear. No known lane on you." | "Lane closed. No known lane on you." | LANE CLOSED | 5 s |
| `lane_clear_map` | The same on a field whose map was never measured. | 1. "Map shows no lane on you now."<br>2. "No lane on you, by the map." | "Map shows no lane on you now." | LANE CLOSED? | 5 s |
| `spotter_gone` | The spotter page stopped answering. Said once. | 1. "Spotter is off. Call what you see."<br>2. "No spotter now. Call what you see." | "Spotter is off. Call what you see." | NO SPOTTER | 6 s |
| `enemy_lost` | A live enemy has not been seen or called for 20 seconds. Once per enemy until it is seen again; at most one such line every 15 seconds; never while a danger line is waiting; not for an enemy your team has pinned. | 1. "No eyes on {enemy}. {age} Assume still there."<br>2. "Nobody sees {enemy}. {age} Assume still there." | "No eyes on their snake two. Twenty seconds. Assume still there." | NO EYES · THEIR S2 | 6 s |
| `enemies_lost` | Two or more live enemies reach 20 seconds unseen at the same moment: one line for all of them. | 1. "No eyes on {n} enemies. {age} Assume still there."<br>2. "Nobody sees {n} enemies. {age} Assume still there." | "No eyes on two enemies. Twenty seconds. Assume still there." | 2 ENEMIES UNSEEN | 6 s |

## Announcer: what just happened (priority 2)

Event calls. An elimination call always ends with the new count.

| Line | When it is said | What Jarvis says (each wording) | For example | On the lens | Stays fresh |
|---|---|---|---|---|---|
| `enemy_down` | A marked enemy goes out and we know where. {where} is that side of the field, {count} is one of the count endings below. | 1. "Enemy down {where}. {count}"<br>2. "They lost one {where}. {count}"<br>3. "Enemy eliminated {where}. {count}" | "Enemy down on the snake side. That leaves two." | ENEMY DOWN · 2 LEFT | 8 s |
| `enemy_counted` | The enemy head count drops by one and nobody marked where. | 1. "They lost one. {count}"<br>2. "One enemy down. {count}" | "They lost one. That leaves two." | ENEMY DOWN · 2 LEFT | 8 s |
| `enemies_down` | Two or more enemies go out in the same moment. | 1. "{n} enemies down. {count}"<br>2. "{n} enemies out. {count}" | "Two enemies down. That leaves two." | ENEMIES DOWN · 2 LEFT | 8 s |
| `mate_down` | A teammate is marked out, or your head count drops by one. {where} is where, if known. If no marked teammate is left on that side, {open} says so instead. | 1. "One teammate down {where}. {open} {count}"<br>2. "You lost a teammate {where}. {open} {count}" | "One teammate down on the snake side. Still up, three on two." | TEAMMATE DOWN · 3 V 2 | 8 s |
| `mates_down` | Two or more teammates go out in the same moment. | 1. "{n} teammates down. {count}"<br>2. "{n} teammates out. {count}" | "Two teammates down. You are down, two on three." | MATES DOWN · 2 V 3 | 8 s |
| `point_won` | The last enemy is out, in tactical mode (in full mode the hype line says it). | 1. "Point won. All enemies out."<br>2. "Point won. They are all out." | "Point won. All enemies out." | POINT WON | 8 s |
| `point_lost` | Your head count reaches zero. | 1. "Point lost. Your team is out."<br>2. "Point lost. All of you are out." | "Point lost. Your team is out." | POINT LOST | 8 s |
| `count_fix` | A head count goes back up by one (the spotter took back an elimination). | 1. "Correction, it is {us} on {them}."<br>2. "Count fixed, it is {us} on {them}." | "Correction, it is three on two." | CORRECTION · 3 V 2 | 6 s |
| `point_start` | The spotter starts the point clock (only if that happened in the last 10 seconds). | 1. "Point is live, {matchup}."<br>2. "Game on, {matchup}."<br>3. "Here we go, {matchup}."<br>4. "Point started, {matchup}." | "Point is live, five on five." | POINT LIVE · 5 V 5 | 6 s |
| `enemy_fifty` | The spotter or the camera puts an enemy on a fifty bunker (new there, or moved there). | 1. "They took the {fifty}."<br>2. "They have the {fifty}."<br>3. "{fifty} is theirs now." | "They took the snake fifty." | THEY HAVE S50 | 6 s |
| `enemy_up` | A marked enemy is seen at a bunker closer to your base. | 1. "{enemy}, enemy moved up."<br>2. "{enemy}, enemy pushed up." | "Their snake two, enemy moved up." | MOVED UP · THEIR S2 | 6 s |
| `enemy_back` | A marked enemy is seen at a bunker farther from your base. | 1. "{enemy}, enemy fell back."<br>2. "{enemy}, enemy dropped back." | "Their snake two, enemy fell back." | FELL BACK · THEIR S2 | 6 s |
| `enemy_over` | A marked enemy is seen at another bunker, mostly across the field. | 1. "{enemy}, enemy moved over."<br>2. "{enemy}, enemy shifted over." | "Their snake two, enemy moved over." | MOVED · THEIR S2 | 6 s |
| `enemy_seen` | The spotter or the camera marks an enemy at a bunker that was empty. Not said for your own callouts: those get their own confirmation. | 1. "{enemy}, enemy seen."<br>2. "{enemy}, enemy spotted." | "Their snake two, enemy seen." | ENEMY · THEIR S2 | 6 s |
| `enemies_seen` | Two or more new enemies are marked in the same moment, or while the line about the first one was still waiting its turn. | 1. "{n} enemies seen, {sides}."<br>2. "{n} enemies spotted, {sides}." | "Two enemies seen, one snake side, one dorito side." | 2 ENEMIES SEEN | 6 s |
| `uav` | The spotter runs a sweep (the UAV button): every live enemy is marked again at once. | 1. "Sweep. {n} seen, {sides}."<br>2. "Full sweep. {n} seen, {sides}." | "Sweep. Two seen, one snake side, one dorito side." | SWEEP · 2 SEEN | 6 s |
| `uav_none` | A sweep with no live enemy on the map. | 1. "Sweep. Nothing seen."<br>2. "Full sweep. Nothing seen." | "Sweep. Nothing seen." | SWEEP · NOTHING SEEN | 6 s |
| `last_enemy` | One enemy is left and it was seen in the last 10 seconds, in tactical mode (in full mode the hype line says it). | 1. "{enemy}, last one is there."<br>2. "{enemy}, that is their last one." | "Their snake two, last one is there." | LAST ONE · THEIR S2 | 6 s |
| `enemy_found` | An enemy that Jarvis named in a "no eyes" line less than 10 seconds ago is marked again at the same bunker by the spotter or the camera. | 1. "{enemy}, seen again."<br>2. "{enemy}, eyes on again." | "Their snake two, seen again." | SEEN AGAIN · THEIR S2 | 4 s |
| `spotter_back` | The spotter page answers again after "Spotter is off". | 1. "Spotter is back."<br>2. "Spotter is on again." | "Spotter is back." | SPOTTER BACK | 5 s |
| `time_left` | The point clock passes one minute, thirty seconds and ten seconds left. Once each. | 1. "{time} left."<br>2. "{time} on the clock." | "Thirty seconds left." | 0:30 LEFT | 3 s |
| `point_time` | The point clock reaches zero while the HUD is watching. | 1. "Time is up. Point over."<br>2. "Clock is out. Point over." | "Time is up. Point over." | TIME · POINT OVER | 6 s |

## Announcer: hype (priority 3)

Full mode only, and only on these real events. One hype line per event at most. It is never said over a danger or IGL line, and it is dropped if one came in between.

| Line | When it is said | What Jarvis says (each wording) | For example | On the lens | Stays fresh |
|---|---|---|---|---|---|
| `hype_point_won` | The last enemy is out. | 1. "That's the point! All of them down."<br>2. "Point is yours! Well played."<br>3. "Every one of them is out! Great point."<br>4. "Point won! That's how you close."<br>5. "They are all gone! Take the win." | "That's the point! All of them down." | POINT WON | 8 s |
| `hype_last_alive` | A teammate goes out and you are the last one of your team. | 1. "It's all you now. Make them work for it."<br>2. "All on you. Pick your shots."<br>3. "Just you now. Play it smart."<br>4. "One player, one job. Stay alive."<br>5. "This is your point now. Take your time." | "It's all you now. Make them work for it." | ALL ON YOU | 8 s |
| `hype_last_enemy` | One enemy is left, and it was seen in the last 10 seconds. | 1. "{enemy}, their last one. Close it out."<br>2. "{enemy}, last of them. End this point."<br>3. "{enemy}, final player. Go get them."<br>4. "{enemy}, last player standing. Stay smart." | "Their snake two, their last one. Close it out." | LAST ONE · THEIR S2 | 8 s |
| `hype_last_enemy_blind` | One enemy is left, and nobody has seen it in the last 10 seconds. | 1. "Their last player. Close it out."<br>2. "Final player. End this point."<br>3. "Last of them. Go get them."<br>4. "Only one of them now. Stay smart." | "Their last player. Close it out." | LAST ONE | 8 s |
| `hype_run` | A third (or later) enemy elimination, each within 20 seconds of the one before. | 1. "{n} in a row! Their line is thin."<br>2. "{n} straight! Nobody is stopping this."<br>3. "That's {n} in a row! What a run!"<br>4. "{n} and counting! Keep it rolling." | "Three in a row! Their line is thin." | 3 STRAIGHT | 8 s |
| `hype_streak` | Two enemy eliminations within 20 seconds. | 1. "Back to back! They are breaking."<br>2. "Two in a row! Keep it coming."<br>3. "Two quick ones! They can't hold."<br>4. "Another one! Keep it going."<br>5. "Two fast ones! Big swing." | "Back to back! They are breaking." | BACK TO BACK | 8 s |
| `hype_kill` | An enemy elimination that is none of the above. | 1. "Good hit. Keep the pressure on."<br>2. "That's how it's done. Stay on them."<br>3. "Clean work. Keep it going."<br>4. "Nice hit. They felt that one."<br>5. "One off the board. Keep rolling." | "Good hit. Keep the pressure on." | GOOD HIT | 8 s |

## Count endings: `{count}`

| Ending | Said when | Words |
|---|---|---|
| `left` | An enemy is out and the lead did not change hands | "That leaves {them}." |
| `one` | An enemy is out and one enemy is left | "That leaves one." |
| `none` | The last enemy is out | "None left." |
| `duel` | One player is left on each team | "Even now, one on one." |
| `up` | You were level or behind, and now you are ahead | "You are up, {us} on {them}." |
| `even` | The teams are level again | "Even now, {us} on {them}." |
| `down` | You were level or ahead, and now you are behind | "You are down, {us} on {them}." |
| `stillup` | A teammate is out and you are still ahead | "Still up, {us} on {them}." |
| `stilldown` | A teammate is out and you were already behind | "Still down, {us} on {them}." |
| `lastone` | A teammate is out and only you are left | "You are the last one, one on {them}." |
| `matchup` | Anything else (two changes at once) | "The count is {us} on {them}." |

## Where it happened: `{where}` and `{open}`

| Side of the field | `{where}` | `{open}`: that was your only marked player on that side |
|---|---|---|
| SNAKE | "on the snake side" | "Your snake side is open." |
| MID | "in the center" | "Your center is open." |
| DORITO | "on the dorito side" | "Your dorito side is open." |

## Rules every line follows

- No sentence is a callout (see above), and on a map that was never measured lanes and cover are what the map says.
- Only changes are said. Jarvis does not describe what is still true.
- One change of the game gives at most 2 lines, the most urgent first.
- When the HUD opens, when the link comes back and when a new point begins, nothing that is already on the map is
  announced as if it just happened. (An open lane on you at that moment is still called: that is now, not history.)
- Nothing is said about a mark older than 10 seconds as if it were current. "No eyes" lines always say how old.
- "No eyes" is said once per enemy, at 20 seconds, never while a danger line is waiting, and at most one every 15 seconds.
  A "no eyes" line that is still waiting when that enemy is seen again is taken back, not said late.
- Your own callouts are not told back to you as news ("enemy seen", "moved", "shooting at you"): the confirmation
  of the callout already said it. What follows from them is still said: the cover to take, the new count.
- When enemies are marked faster than they can be said, the ones that had to wait are said together, by side.
- News about a bunker waits 0.4 s before it is said: if a danger line about that bunker arrives in that time, it replaces it.
- Streak hype needs two enemy eliminations within 20 seconds.
- A lane you were told about is not called again while it comes and goes within 20 seconds.
- Speaking: rate 0.95 (a little slower than normal), one line at a time, 350 ms of silence between lines, the same news
  not twice within 8 seconds, and a line is dropped if it is older than its "stays fresh" time when its turn comes.
- "Jarvis, repeat" says the last line again.
