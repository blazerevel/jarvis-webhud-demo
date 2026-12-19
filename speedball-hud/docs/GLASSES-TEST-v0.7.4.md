# Glasses and yard test, HUD v0.7.4 (do by about Dec 23)

App: https://lightgray-misguided-microscope.replit.app — check page `/check2.html`, HUD `/hud?room=maui`.
Wear the glasses under your mask for every step. Write down each PASS / FAIL and send them back.

**Safety first:** the mask must seal exactly as it does without the glasses. If it doesn't, stop: no glasses on the field.

## Before you start
- Charge glasses and phone. Write down both battery levels.
- Open the check page once on the phone and wait about 30 s, so the server is awake.

## 1. Check page (indoors, about 5 minutes)
| Line | What to do | PASS | If it fails |
|---|---|---|---|
| 1 SERVER VOICE IN | Tap, allow the mic, say "I'm in big brick" | HEARD "...", under about 1,500 ms | NO MIC API / MIC BLOCKED: the glasses can't hear; voice has to come from the phone |
| 2 DISPLAY SLEEP | Tap, let the lens go dark, wake it after 45 s | KEPT RUNNING | PAUSED: the HUD freezes between glances |
| 3 COMPASS | Tap, turn around once | NORTH or RELATIVE (note which) | info only |
| 4 GPS | Tap, stand outside | a fix with its accuracy (note the feet) | no fix: GPS stays off |
| 5 HEARS OUTSIDE THE MASK | A friend talks 2 m away | info only (note HEARD or NO WORDS) | |

## 2. Voice through the mask (yard, HUD open, room maui)
Say each line once, then read HEARD on the lens. Tally right / wrong (wrong bunker or side) / missed.

their snake two · two on their dorito one · I'm in snake one · their maya one · one out · their temple ·
three left · their can · nice shot (should be ignored) · Jarvis new point

- **Quiet: PASS** = 8 or more right and **0 wrong**.
- **With a marker firing nearby** (yours or a friend's): repeat. **PASS** = 6 or more right and **0 wrong**.
- Any wrong mark is a FAIL. Write down what you said and what the lens showed.

## 3. Sun (midday, outdoors)
Look with the sun behind you, then in your face.
- **PASS**: bunkers, your green arrow, red marks and the HEARD words are readable at a glance.
- Note whether the dotted guess rings and lane lines are visible. If they aren't, we turn them off.

## 4. Link drop
Put the phone in airplane mode for 10 s, then back.
- **PASS**: NO LINK shows during the drop, then clears, and your marks come back.

## 5. Battery and heat (60 minutes)
Keep the HUD open with voice on for an hour, glancing as you would in a game. Write down both battery levels again.
- **PASS**: glasses lose 25 % or less (about 4 hours of play); phone 20 % or less; nothing too hot to wear.

## Go / no-go for Maui
**Go** only if 1-1, 1-2, the quiet voice test, sun and battery all PASS, with zero wrong marks. A fail on line 1 or 2
means the HUD can't work on the glasses as built.
