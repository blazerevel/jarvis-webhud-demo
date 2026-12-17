"""Do the checks actually catch a broken HUD?  Plant one bug at a time and see whether the suite fails.

   python3 tests/planted_bugs.py [first [last]]
   Each bug is planted in a COPY of the page (public/hud_mutant.html, removed afterwards); public/hud.html is never touched.
   Every bug names the sections of test_lens_rules.py that must catch it; only those sections are run."""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, 'public', 'hud.html'); MUT = os.path.join(ROOT, 'public', 'hud_mutant.html')

BUGS = [
 # ---- the lens rules ----
 ('an age tag at 18 px', 'demo',
  "txt(m.tag, m.tx, m.ty, TYPE.tag, m.enemy ? C.enemyText : C.teamText, 'left', 'age');", "txt(m.tag, m.tx, m.ty, 18, m.enemy ? C.enemyText : C.teamText, 'left', 'age');"),
 ('the bottom row of words 30 px lower, into the margin', 'demo', "var ROW_T = 72, ROW_B = 554, EDGE_L = 44, EDGE_R = 556;", "var ROW_T = 72, ROW_B = 584, EDGE_L = 44, EDGE_R = 556;"),
 ('the head count 8 px further left, into the margin', 'demo', "var ROW_T = 72, ROW_B = 554, EDGE_L = 44, EDGE_R = 556;", "var ROW_T = 72, ROW_B = 554, EDGE_L = 36, EDGE_R = 556;"),
 ('the bottom row 2 px lower: a Q or a comma in a message reaches the margin', 'fuzz', "var ROW_T = 72, ROW_B = 554, EDGE_L = 44, EDGE_R = 556;", "var ROW_T = 72, ROW_B = 556, EDGE_L = 44, EDGE_R = 556;"),
 ('the ring (parked view) 22 px bigger, into the margin', 'ring', "var CX = 300, CY = 292, R = 240, PX = 300, PY = 356;", "var CX = 300, CY = 292, R = 262, PX = 300, PY = 356;"),
 ('six enemies allowed on the lens', 'caps', "var MAX_ENEMIES = 4, MAX_MATES = 4;", "var MAX_ENEMIES = 6, MAX_MATES = 4;"),
 ('five teammates allowed on the lens', 'caps', "var MAX_ENEMIES = 4, MAX_MATES = 4;", "var MAX_ENEMIES = 4, MAX_MATES = 5;"),
 ('a filled view cone is back', 'demo',
  "      ctx.drawImage(fieldLayer(sS, sD), 0, 0);                  // the kept picture: black, the field, the side labels\n",
  "      ctx.drawImage(fieldLayer(sS, sD), 0, 0);                  // the kept picture: black, the field, the side labels\n"
  "      ctx.fillStyle = 'rgba(0,216,255,0.35)'; ctx.beginPath(); ctx.moveTo(300, 356); ctx.arc(300, 356, 200, -2.1, -1.04); ctx.closePath(); ctx.fill();\n"),
 ('a dead link is tolerated for 60 s', 'signal', "var LINK_LOST_MS = 3000;", "var LINK_LOST_MS = 60000;"),
 ('NO SIGNAL is written over the old map', 'signal', "      blank();\n      glyphNoSignal(300, 196);\n", "      glyphNoSignal(300, 196);\n"),
 ('marks are kept for 20 s', 'marks', "var SEEN_NOW_MS = 1500, STALE_MS = 10000;", "var SEEN_NOW_MS = 1500, STALE_MS = 20000;"),
 ('an X never goes away', 'marks', "function hasX(p, t) { return !!p.out && p.outAt > 0 && t - p.outAt < STALE_MS; }", "function hasX(p, t) { return !!p.out; }"),
 ('a UAV makes every old sighting look live', 'spotterpage',
  "m.kind = p.src === 'call' ? 'call' : (age < SEEN_NOW_MS || m.firing) ? 'now' : 'last';", "m.kind = p.src === 'call' ? 'call' : (age < SEEN_NOW_MS || m.firing || cur.uav) ? 'now' : 'last';"),
 ('the head count shows with no spotter', 'spotter restart',
  "cur.spotterOn = mode === 'demo' || (spotterAt > 0 && t - spotterAt < SPOTTER_LOST_MS);", "cur.spotterOn = true;"),
 ('teammates are arrows again', 'facing',
  "if (kind === 'now') { g.beginPath(); g.arc(x, y, 8 * sc, 0, TAU); solidFill(col); }", "if (kind === 'now') { chevron(x, y, m.p.h || 0, 12, col, col); }"),
 ('the shot pulse uses the glasses\' own clock (behind the server: its rings shrink into the mark, too bright)', 'skew',
  "ph = (((t - cur.shot.at) % 1200) + 1200) % 1200 / 1200;", "ph = ((Date.now() - cur.shot.at) % 1200) / 1200;"),
 ('words are not bold', 'fonts', "(FS[size] = '700 ' + size + 'px ' + FONT)", "(FS[size] = '500 ' + size + 'px ' + FONT)"),
 ('junk head counts are drawn as they come', 'fuzz',
  "function headCount(v) { return typeof v === 'number' && v >= 0 && v <= 99 ? Math.round(v) : -1; }", "function headCount(v) { return v; }"),
 ('full-field marks may leave the map (onto the rows of words)', 'fuzz',
  "ctx.save(); ctx.beginPath(); ctx.rect(40, ROW_T + 8, 520, ROW_B - ROW_T - 34); ctx.clip();   // the map layer never reaches the margin",
  "ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 600, 600); ctx.clip();"),
 ('the 520 x 520 safety window lets everything through', 'static',
  "    ctx.beginPath(); ctx.rect(40, 40, 520, 520); ctx.clip();\n", "    ctx.beginPath(); ctx.rect(0, 0, 600, 600); ctx.clip();\n"),
 ('a fault in the middle of a frame is not caught (half-drawn map)', 'errorscreen',
  "    try { animating = windowed(function () { return paint(t, wall); }); errRun = 0; }\n", "    animating = windowed(function () { return paint(t, wall); }); errRun = 0; try { }\n"),
 ('the lens is not shrunk on a small screen', 'phone', "    if (k >= 1 && !barOn) { st.position = st.left", "    if (k >= 0 && !barOn) { st.position = st.left"),
 ('the start screen note at 16 px', 'start', ".note{margin:0;height:78px;overflow:hidden;font-size:20px;", ".note{margin:0;height:78px;overflow:hidden;font-size:16px;"),
 ('a start-screen button is filled in', 'start', ".btn{font:inherit;font-weight:700;color:#E8F7FA;background:#000;", ".btn{font:inherit;font-weight:700;color:#E8F7FA;background:#0B3A46;"),
 # ---- the parked ring view ----
 ('a quiet compass snaps the ring view back after 3 s', 'compass',
  "  function compassQuiet() { return !compass || performance.now() - lastOriAt > COMPASS_QUIET_MS; }",
  "  function compassQuiet() { if (compass && performance.now() - lastOriAt > 3000) compass = false; return !compass || performance.now() - lastOriAt > COMPASS_QUIET_MS; }"),
 ('the ring view comes back from a setting saved by an older version', 'demo',
  "var view = qs.get('view') === 'ring' ? 'tac' : 'full';", "var view = qs.get('view') === 'ring' || localStorage.getItem('shud.view') === 'tac' ? 'tac' : 'full';"),
 ('a voice command opens the ring view', 'voice',
  "} else { ok = false; said = ''; shown = ''; out.ignored = true; }", "} else if (cmd === 'ring') { view = 'tac'; } else { ok = false; said = ''; shown = ''; out.ignored = true; }"),
 ('your own marker claims a direction with no compass reading (full field)', 'demo',
  "      if (!noCompass) chevron(mx, my, heading, 15, C.me, C.team);", "      if (true) chevron(mx, my, heading, 15, C.me, C.team);"),
 ('the full field asks for a compass tap again', 'compass',
  "    if (view !== 'tac') startSensors();                         // full field: no step at all; the first reading is \"their base is up\"\n    else {\n      calStep = 'base'; startSensors();",
  "    if (false) startSensors();\n    else {\n      calStep = 'base'; startSensors();"),
 ('your arrow does not turn on the full field', 'compass',
  "    if (view === 'tac' || compass) {                            // full field: only your own marker turns", "    if (view === 'tac') {"),
 ('the full field turns with your head', 'compass',
  "T.s = Math.min(FULL_W / F.WIDTH, FULL_H / F.LENGTH); T.cos = 1; T.sin = 0;", "T.s = Math.min(FULL_W / F.WIDTH, FULL_H / F.LENGTH); T.cos = Math.cos(-heading * Math.PI / 180); T.sin = Math.sin(-heading * Math.PI / 180);"),
 ('after "switch sides" the arrow keeps the old end\'s "up"', 'compass', "(flip !== refFlip ? 180 : 0)", "0"),
 ('a tap between points does not re-align your arrow', 'compass',
  "      if ((key === 'Enter' || key === ' ') && !compassQuiet() && betweenPoints()) {", "      if (false) {"),
 ('a tap in the middle of a point re-aligns your arrow', 'compass',
  "      if ((key === 'Enter' || key === ' ') && !compassQuiet() && betweenPoints()) {", "      if ((key === 'Enter' || key === ' ') && !compassQuiet()) {"),
 # ---- hands-free ----
 ('a swipe of the band turns the map in the middle of a point', 'hands flip',
  "      if ((key === 'ArrowLeft' || key === 'ArrowRight') && FLIP_BY_SWIPE_ON_MAP && betweenPoints()) {", "      if ((key === 'ArrowLeft' || key === 'ArrowRight') && FLIP_BY_SWIPE_ON_MAP) {"),
 ('a tap of the band does something with the map up', 'hands',
  "    if (view !== 'tac') {\n", "    if (key === 'Enter') { hear('snake fifty', true); return true; }\n    if (view !== 'tac') {\n"),
 ('a touch on the lens is a gesture again', 'hands',
  "  // No touch gestures on the lens either: a phone gets its controls from the bar under the lens.\n",
  "  cv.addEventListener('pointerup', function (e) { if (e.pointerType === 'touch') hear('snake fifty', true); });\n"),
 ('the band\'s keys reach the browser with the map up', 'hands',
  "    if (press(e.key) || (screen === 'hud' && SWALLOW[e.key])) e.preventDefault();", "    if (press(e.key)) e.preventDefault();"),
 # ---- the start screen and the two fields ----
 ('the last field used is not remembered', 'start', "function pick(id) { try { localStorage.setItem('shud.field', id); } catch (_) {} enterHud('live', id); }", "function pick(id) { enterHud('live', id); }"),
 ('the field\'s own room is ignored (always "main")', 'start fields', "ROOM = ROOM_URL || (field ? cleanRoom(field.id) : 'main');", "ROOM = ROOM_URL || 'main';"),
 ('the field\'s own layout is ignored (always the template)', 'fields', "    var own = field && field.layout, live =", "    var own = null, live ="),
 ('the room\'s saved layout is ignored', 'fields', "    } else if (!isOwn) {\n      use = saved; from = 'room';", "    } else if (false) {\n      use = saved; from = 'room';"),
 ('a field that is not measured does not say so on the lens', 'fields',
  "if (layoutFrom !== 'room' && !field.mapped) { noteUntil = wall + NOTE_MS; dirty = true; }", "if (false) { noteUntil = wall + NOTE_MS; dirty = true; }"),
 # ---- voice in ----
 ('a called mark is drawn solid, as if it had been seen', 'called',
  "m.kind = p.src === 'call' ? 'call' : (age < SEEN_NOW_MS || m.firing) ? 'now' : 'last';", "m.kind = (age < SEEN_NOW_MS || m.firing) ? 'now' : 'last';"),
 ('a called mark has an unbroken outline (it looks like a last-seen mark)', 'called',
  "else { cornersPath(x, y, E_CALL * sc); brokenStroke(col); }", "else { diamondPath(x, y, E_CALL * sc); hollowStroke(col); }"),
 ('an older mark is drawn over a live one beside it', 'marks',
  "    for (i = nM - 1; i >= 0; i--) drawMark(MK[i], t);\n    for (i = nM + nE - 1; i >= nM; i--) drawMark(MK[i], t);", "    for (i = 0; i < nM + nE; i++) drawMark(MK[i], t);"),
 ('age tags are drawn after the marks again (repro 17)', 'static',
  "    for (i = nM + nE - 1; i >= nM; i--) drawMark(MK[i], t);\n    ctx.globalAlpha = 1;\n", "    for (i = nM + nE - 1; i >= nM; i--) drawMark(MK[i], t);\n    for (i = 0; i < nM + nE; i++) drawTag(MK[i]);\n    ctx.globalAlpha = 1;\n"),
 ('your own marker\'s black backing is drawn over the marks', 'marks',
  "    ctx.globalAlpha = 1;\n    if (D) { for (i = 0; i < nM + nE; i++) recMark(MK[i], D);", "    ctx.globalAlpha = 1;\n    if (!tac) { ctx.beginPath(); ctx.arc(mx, my, 17, 0, TAU); ctx.fillStyle = '#000'; ctx.fill(); }\n    if (D) { for (i = 0; i < nM + nE; i++) recMark(MK[i], D);"),
 ('enemy marks no bigger than a bunker', 'marks',
  "  var E_RING = 21, E_CORE = 13, E_CALL = 22, M_R = 8, M_CALL = 9;", "  var E_RING = 15, E_CORE = 10, E_CALL = 16, M_R = 8, M_CALL = 9;"),
 ('a lens message of four words', 'static', "flash('FACE DORITO SIDE', C.warn);", "flash('NOW FACE DORITO SIDE', C.warn);"),
 ('a called mark has no age', 'called', "if (m.kind !== 'now') m.tag = (p.approx", "if (m.kind === 'last') m.tag = (p.approx"),
 ('a callout is not sent to the server', 'voice', "      post({ call: { at: t, events: events } });", ""),
 ('a callout is sent without the time he said it', 'voice', "post({ call: { at: t, events: events } });", "post({ call: { events: events } });"),
 ('junk is answered ("Say again?")', 'voice',
  "    if (!ok) return out;\n", "    if (!ok) { out.said = 'Say again?'; out.shown = jarvisSay(out.said, 'SAY AGAIN', 1, 'junk' + heardN); return out; }\n"),
 ('undo does not hold when the server sends the mark again', 'voice', "        if (!(Math.abs(when - f.at) <= FIX_MS)) continue;\n", "        continue;\n"),
 ('"new point" leaves the called marks on the lens', 'voice', "      hideCallsBefore = t; fixVer++;\n", "      fixVer++;\n"),
 ('Jarvis hears himself (no echo guard)', 'voice', "    if (!typed && isEcho(text, wall)) { out.echo = true; return out; }", "    if (false) { out.echo = true; return out; }"),
 ('the lens\'s own copy of a callout stays in Jarvis\' memory next to the server\'s (two enemies for one)', 'voice',
  "      if (localIds.length) forgetLocal(st);\n", ""),
 ('the microphone acts on words that are not final yet', 'voice', "if (res && res.isFinal && res[0]) hear(res[0].transcript, false);", "if (res && res[0]) hear(res[0].transcript, false);"),
 # ---- voice out ----
 ('the voice engine is not asked on every frame', 'voice', "the tick says nothing)\n        V.tick();\n", "the tick says nothing)\n        if (paintNo % 30 === 0) V.tick();\n"),
 ('a spoken line\'s lens text is not shown', 'voice', "    if (show) showNotice(show, pri === 0 ? C.enemy : C.text, 'voice', speakMs(text), true);\n", ""),
 ('the threat summary is not passed on (always empty)', 'voice', "    c.sum = { lanes: lanes, alarm: c.alarm ? nameOf(c.alarm).raw : null,", "    c.sum = { lanes: [], alarm: null,"),
 ('a missing voice.js is not expected (the page counts an error)', 'modules', "    if (!VMOD || typeof VMOD.create !== 'function') return;\n", ""),
 ('a voice module that throws takes the frame down', 'modules', "    } catch (e2) { modFail('voice', e2); }\n    prevSt = st;", "    } catch (e2) { throw e2; }\n    prevSt = st;"),
 # ---- the microphone ----
 ('the lens never says NO MIC', 'mic', "  function micDown(wall) {\n", "  function micDown(wall) {\n    return false;\n"),
 ('a failing microphone is retried in a tight loop', 'mic', "wait = Math.min(8000, 250 * Math.pow(2, Math.min(mic.fails, 5)));", "wait = 20;"),
 ('the microphone keeps listening when the page is hidden', 'mic',
  "stopSensors(); if (!HIDDEN_MIC) micStop(true); blank();", "stopSensors(); blank();"),
 # ---- the phone bar ----
 ('the phone bar shows on the glasses too', 'bar', "lastW = W; barOn = H - lens >= 150;", "lastW = W; barOn = true;"),
 ('the phone bar\'s text box goes nowhere', 'bar', "    if (el.value.trim()) hear(el.value, true);\n", ""),
 ('keys typed in the phone bar reach the lens', 'bar start', "    if (e.target && e.target.closest && e.target.closest('#bar')) return;    // typing in the phone bar\n", ""),
 # ---- smooth and fast ----
 ('the cover ring pulses again (it blinks)', 'anim',
  "      ctx.lineWidth = W_REG; ctx.beginPath(); ctx.arc(c1x, c1y, 14, 0, TAU); ctx.stroke();\n",
  "      ctx.lineWidth = W_REG; ctx.globalAlpha = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(wall / 160)); ctx.beginPath(); ctx.arc(c1x, c1y, 14, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;\n"),
 ('new marks pop in (no ease-in)', 'anim', "    q = (wall - b.at) / EASE_IN_MS;\n    return q >= 1 || q < 0 ? 1 : 1 - (1 - q) * (1 - q) * (1 - q);", "    return 1;"),
 ('marks pop out at 10 s (no fade)', 'anim', "function fadeOf(left) { return left >= FADE_MS ? 1 : left <= 0 ? 0 : left / FADE_MS; }", "function fadeOf(left) { return left <= 0 ? 0 : 1; }"),
 ('the message and the link line are on the row at once', 'anim',
  "    if (row.key) txt(row.text, 300, ROW_B, TYPE.row, row.color, 'center', 'msg', row.ls);\n    else {\n",
  "    if (row.key) txt(row.text, 300, ROW_B, TYPE.row, row.color, 'center', 'msg', row.ls);\n    if (!row.key || row.phase) { you = you || 'YOU';\n"),
 ('the map is redrawn on every frame even when nothing moves', 'perf', "if (animating || dirty || tick !== lastTick || stVer !== paintedVer) {", "if (true) {"),
 ('every word is measured again on every frame', 'perf', "    if (w === undefined) { setFont(size, ls); w = g.measureText(t).width;", "    if (true) { setFont(size, ls); w = g.measureText(t).width;"),
 ('the field is drawn stroke by stroke on every frame (no kept picture)', 'perf', "    if (L.key === key && L.cv) return L.cv;\n", ""),
 # ---- which end he starts from (v0.4) ----
 ('from the other end the marks are not mirrored (only the field is)', 'flip',
  "function sx(x, y) { return T.ox + T.s * (T.cos * FX * (x - T.mx)", "function sx(x, y) { return T.ox + T.s * (T.cos * (x - T.mx)"),
 ('from the other end the field is not mirrored (only the marks are)', 'flip',
  "g.setTransform(T.s * T.cos * FX, T.s * T.sin * FX,", "g.setTransform(T.s * T.cos, T.s * T.sin,"),
 ('from the other end SNAKE and DORITO stay where they were', 'flip',
  "rimWord(flip ? 'DORITO' : 'SNAKE', flip ? sD : sS,", "rimWord('SNAKE', sS,"),
 ('"switch sides" without the wake word works in the middle of a point', 'flip',
  "} else if (cmd === 'flip' && (woke || !pointOn(st, t))) {", "} else if (cmd === 'flip') {"),
 ('the side is not remembered for each field', 'flip start',
  "function sideKeep(id, right) { try { localStorage.setItem(", "function sideKeep(id, right) { return; try { localStorage.setItem("),
 ('the compass calibration ignores which end he starts from', 'flip',
  "cal.sign = (d > 0) === !flip ? 1 : -1;", "cal.sign = d > 0 ? 1 : -1;"),
 ('the ring view\'s labels ignore which end he starts from', 'flip',
  "a = (lb[1] * FX - heading) * Math.PI / 180", "a = (lb[1] - heading) * Math.PI / 180"),
 ('on the start screen left and right move the focus (as before) instead of setting the side', 'start flip',
  "      else if (key === 'ArrowLeft' || key === 'ArrowRight') {\n        if (i < 0)", "      else if (false) {\n        if (i < 0)"),
 ('a piece on the 50 is not turned around from the other end', 'flip',
  "(!!p.mid || (soloOk && !!p.solo))", "(soloOk && !!p.solo)"),
 # ---- one talker per room (v0.4) ----
 ('the lens that is not the talker speaks too', 'lead',
  "      if (lead.other || speechGate(Date.now())) { if (lines && lines.length) showLines(lines); }      // the talker says it; this lens only shows it\n      else if (lines) for (i = 0; i < lines.length; i++) if (V.say(lines[i]) !== false) queuedAt = Date.now();\n      if (!lead.other) {",
  "      if (speechGate(Date.now())) { if (lines && lines.length) showLines(lines); }\n      else if (lines) for (i = 0; i < lines.length; i++) if (V.say(lines[i]) !== false) queuedAt = Date.now();\n      if (true) {"),
 ('both lenses speak before the talker is named (the start line twice)', 'lead',
  "  function speechGate(wall) { return mode === 'live' &&", "  function speechGate(wall) { return false &&"),
 ('the lens that is not the talker keeps listening while the talker has a microphone', 'lead',
  "var other = leadElse(wall), deaf = other && lead.mic;", "var other = leadElse(wall), deaf = false;"),
 ('the lens that is not the talker says NO MIC although the talker hears', 'lead',
  "    if (lead.deaf) return false;\n", ""),
 ('the lens that is not the talker never says who talks for it', 'lead',
  "if (other && lead.id !== lead.told) { lead.told = lead.id; showNotice('VOICE · ' + talkerName(lead.id), C.team, 'reply', 3000, false); }", "if (other && lead.id !== lead.told) { lead.told = lead.id; }"),
 ('no "I am here" is sent', 'lead',
  "lead.timer = setInterval(leadTick, LEAD_MS); leadBeat(); }", "}"),
 ('a lens with no microphone says it has one', 'lead',
  "    on = micLive() === true; lead.sentAt = Date.now();", "    on = true; lead.sentAt = Date.now();"),
 ('a stray transcript on the lens that is not the talker is acted on', 'lead',
  "    if (!typed && lead.deaf) { out.deaf = true; return out; }", ""),
 # ---- the review's items for this page ----
 ('H2: the link\'s speed is never measured', 'late',
  "    if (!probeTimer) probeStart();", ""),
 ('H2: a link still being opened is opened again every 4 s (on a slow network it never arrives)', 'late',
  "rs === 0 ? wall - lastConnectAt > CONNECT_WAIT_MS", "rs === 0 ? wall - lastConnectAt > RECONNECT_MS"),
 ('H8: the link is cut while the display is off', 'hidden',
  "      hiddenStepAt = Date.now(); hiddenTimer = setInterval(hiddenStep, HIDDEN_STEP_MS);", "      disconnect(); hiddenStepAt = Date.now(); hiddenTimer = setInterval(hiddenStep, HIDDEN_STEP_MS);"),
 ('H8: Jarvis stops following the game while the display is off', 'hidden',
  "    try { step(nowMs(), hiddenStepAt, true); } catch (_) {}", ""),
 ('H9: the lens forgets his field when the server does', 'review',
  "      try { kept = JSON.parse(localStorage.getItem(key)); } catch (_) {}", ""),
 ('H10: his own bunker is sent once only', 'review',
  "    if (mode !== 'live' || !me || !pos(me.x) || !pos(me.y)) { myMe = null; return; }", "    myMe = null; return;"),
 ('H11: the same shot sent again is called again (plain voice)', 'review',
  "if (sh && (sh.id !== mem.shotId || Math.abs(sh.at - mem.shotAt) > 1500)) {", "if (sh && sh.at !== mem.shotAt) {"),
 ('the microphone is acted on while Jarvis is speaking', 'voice',
  "    if (!typed && voiceHeld(wall)) { out.held = true; return out; }", ""),
 ('the recogniser is not primed with the field\'s words', 'mic',
  "    primeMic(r);\n", ""),
 ('VOICE is not told whether the map is measured', 'fields',
  "  function mapMeasured() { return field ? !!(field.mapped || layoutFrom === 'room') : undefined; }", "  function mapMeasured() { return field ? true : undefined; }"),
 ('H12: the "no compass" check of one Start fires into the next', 'review static',
  "      compassTimer = setTimeout(function () {\n        compassTimer = 0;\n", "      setTimeout(function () {\n"),
]

def main():
    src = open(SRC, encoding='utf-8').read()
    first = int(sys.argv[1]) if len(sys.argv) > 1 else 1; last = int(sys.argv[2]) if len(sys.argv) > 2 else len(BUGS)
    caught = 0; ran = 0
    try:
        for i, (name, sections, old, new) in enumerate(BUGS, 1):
            if i < first or i > last: continue
            assert src.count(old) == 1, ('planted bug %d no longer matches the page' % i, name, src.count(old))
            open(MUT, 'w', encoding='utf-8').write(src.replace(old, new))
            r = subprocess.run([sys.executable, os.path.join(HERE, 'test_lens_rules.py')] + sections.split(),
                               env=dict(os.environ, HUD_PAGE='/hud_mutant.html', HUD_FILE=MUT), capture_output=True, text=True)
            fails = [l for l in r.stdout.split('\n') if l.startswith('FAIL')]
            ran += 1; ok = r.returncode != 0 and bool(fails); caught += ok
            print('%-7s %2d. %s  [%s]' % ('CAUGHT' if ok else 'MISSED', i, name, sections))
            print('          ' + (fails[0][6:150] if fails else 'no check failed' + (' (suite crashed: ' + r.stderr.strip().split('\n')[-1][:100] + ')' if r.returncode else '')))
            sys.stdout.flush()
    finally:
        if os.path.exists(MUT): os.remove(MUT)
    print('PLANTED BUGS CAUGHT: %d of %d' % (caught, ran))
    return caught == ran

sys.exit(0 if main() else 1)
