// Team link for the Speedball HUD (v0.4). No dependencies: Node 18+.
// Pages:  /  /hud  /spotter  /editor
// Live:   GET /events?room=X   server-sent events: first a 'layout' event {layout}, then a message
//                              {serverNow, spotterAt, leadId, leadMic, state}; after that a 'clock' event every second
//                              {serverNow, spotterAt, leadId, leadMic}, a message like the first after every change of the
//                              game, a 'layout' event after every saved layout, and a 'clock' event at once when the
//                              room's talker changes.
// Time:   GET /time            {serverNow}
// State:  GET /state?room=X    {serverNow, spotterAt, leadId, leadMic, state}
//         POST /state?room=X   one kind of message per post, looked for in this order:
//           {call: {at?, events}}                             a spoken callout from the glasses                -> 204
//           {call: {undo: true}}                              "Jarvis, scratch that"     -> 200 {undone: true|false}
//           {call: {at?, newPoint: true, lengthSec?, events?}}  "Jarvis, new point"                             -> 204
//              at = when the words were heard, on the SERVER's clock (the page's own estimate of it). Never sentAt.
//           {lead: {id, mic}}                                 this HUD asks to be the room's one talker (every 2 s) -> 204
//           {ping: true}                                      the spotter page: still here                     -> 204
//           {state}                                           the spotter page's whole picture of the game      -> 204
//           {me: {x, y, spot}}                                the glasses: I am here                           -> 204
//           sentAt (the sender's clock) is used only for a {state} whose times are on that clock (an older page).
// Layout: GET /layout?room=X {layout} · POST /layout?room=X {layout, restore?} -> 200 {savedAt} (409 when restore loses)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PORT = Number(process.env.PORT) || 3000;
const PUB = path.join(__dirname, 'public');
const CALLOUTS = require(path.join(PUB, 'callouts.js'));
const DATA = process.env.HUD_DATA || path.join(__dirname, 'data', 'rooms.json');     // HUD_DATA: the tests keep their rooms in a temp file
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const ROUTES = { '/': 'index.html', '/hud': 'hud.html', '/spotter': 'spotter.html', '/editor': 'layout.html' };
const MAX_ROOMS = 200;        // rooms are made by name: without a limit anyone can fill the memory and the saved file
const MAX_BODY = 32768;       // a full game state or an 80-piece layout is about 6 KB
const MAX_QUEUE = 1 << 20;    // bytes waiting for one live client that has stopped reading; past this the client is dropped
const rooms = new Map();
const NO_ROOM = { state: null, layout: null, spotterAt: 0, lead: null };

function roomId(name) { return (String(name || 'main').replace(/[^\w-]/g, '') || 'main').slice(0, 32); }
// room(name)         the room, made if it is new; null when the server is full of rooms that are in use
// room(name, false)  the room if it exists (reading a room never makes one)
function room(name, make) {
  const id = roomId(name);
  let r = rooms.get(id);
  if (!r) {
    if (make === false) return NO_ROOM;
    if (rooms.size >= MAX_ROOMS && !evict()) return null;
    // rev:   a number that only goes up, one per change of this room's state (sent to the pages as state.updatedAt).
    // ops:   what the glasses changed lately (callouts, undos, new points, "I'm here"), so a page that had not seen them
    //        cannot wipe them. cut: a page's picture older than this cannot be brought up to date from ops alone.
    // lead:  the HUD that talks for this room {id, mic, at}. pages: the newest post number taken from each spotter page.
    r = { state: null, layout: null, clients: new Set(), spotterAt: 0, usedAt: 0, rev: 0, ops: [], cut: 0, field: null, lead: null, pages: new Map() };
    rooms.set(id, r);
  }
  r.usedAt = Date.now();
  return r;
}
// Full: forget the room nobody is connected to that was used longest ago, one without a field layout if there is one.
function evict() {
  let pick = null, best = null;
  rooms.forEach((r, k) => {
    if (r.clients.size) return;
    const score = [r.layout ? 1 : 0, r.usedAt];
    if (!best || score[0] < best[0] || (score[0] === best[0] && score[1] < best[1])) { best = score; pick = k; }
  });
  if (pick !== null) rooms.delete(pick);
  return pick !== null;
}

// Keep layouts and the last game state across restarts (best effort). What the glasses did before the restart cannot be
// replayed into an older picture: the cut is the state's own number.
try {
  const saved = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  Object.keys(saved).slice(0, MAX_ROOMS).forEach((k) => {
    const v = saved[k]; if (!v || typeof v !== 'object') return;
    const r = room(k); r.layout = v.layout || null; r.state = v.state && typeof v.state === 'object' && !Array.isArray(v.state) ? v.state : null;
    r.rev = r.cut = (r.state && Number(r.state.updatedAt)) || 0;
  });
} catch (_) { /* first run */ }
let saveTimer = null, writing = false, again = false, waiting = [];
function snapshot() {
  const out = Object.create(null);
  rooms.forEach((r, k) => { if (r.layout || r.state) out[k] = { layout: r.layout, state: r.state }; });
  return JSON.stringify(out);
}
// Written to a temp file and renamed, one write at a time: a restart in the middle of a write never leaves half a file
// (half a file = every layout forgotten at the next start). Whoever is waiting for a change to be on disk is told after
// the write that holds it.
function write() {
  saveTimer = null;
  if (writing) { again = true; return; }
  writing = true;
  const tmp = DATA + '.tmp', told = waiting; waiting = [];
  const done = () => { writing = false; told.forEach((f) => { try { f(); } catch (_) {} }); if (again) { again = false; write(); } };
  fs.mkdir(path.dirname(DATA), { recursive: true }, () => fs.writeFile(tmp, snapshot(), (err) => { if (err) done(); else fs.rename(tmp, DATA, done); }));
}
// Game state: at most 1.5 s behind, also while taps keep coming. A field layout (now = true): at once, and the editor is
// answered only once the write is done: "saved" means saved.
function save(now, then) {
  if (then) waiting.push(then);
  if (now) { clearTimeout(saveTimer); write(); } else if (!saveTimer) saveTimer = setTimeout(write, 1500);
}
// A restart must not lose what changed in the last second and a half.
['SIGTERM', 'SIGINT'].forEach((sig) => process.on(sig, () => {
  if (saveTimer || writing) { try { fs.mkdirSync(path.dirname(DATA), { recursive: true }); fs.writeFileSync(DATA + '.end', snapshot()); fs.renameSync(DATA + '.end', DATA); } catch (_) {} }
  process.exit(0);
}));

const fin = (v) => typeof v === 'number' && isFinite(v);
const pos = (v) => typeof v === 'number' && Math.abs(v) <= 1000;      // field feet: a real number, on or near a field (NaN and Infinity fail)
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
// A posted picture, made safe to keep and to draw: a position is two real numbers on or near a field (JSON turns NaN into
// null, and null must not become "0, 0"; 1e308 makes a lens' drawing code throw), names are short, and of more than 40
// marks the NEWEST are kept (new ones are added at the end). d moves the times from the sender's clock to the server's
// (0 for a page that already keeps its times on the server's clock).
function clean(st, d) {
  const f = (v) => (typeof v === 'number' && v > 0 ? v + d : v);
  if (st.point) st.point.startedAt = f(st.point.startedAt);
  if (st.shot) st.shot.at = f(st.shot.at);
  st.uavUntil = f(st.uavUntil);
  st.players = (Array.isArray(st.players) ? st.players : []).filter((p) => p && typeof p === 'object' && pos(p.x) && pos(p.y)).slice(-40)
    .map((p) => Object.assign({}, p, { id: typeof p.id === 'string' ? p.id.slice(0, 40) : p.id, spot: str(p.spot, 24), seenAt: f(p.seenAt), outAt: f(p.outAt) },
      p.pinnedAt != null ? { pinnedAt: f(p.pinnedAt) } : null));
  if (st.me != null) st.me = st.me && typeof st.me === 'object' && pos(st.me.x) && pos(st.me.y) ? { x: st.me.x, y: st.me.y, spot: str(st.me.spot, 24) } : null;
  return st;
}

// ---------- spoken callouts (public/callouts.js does the work; the same code runs on the glasses) ----------
const OPS_KEEP_MS = 10 * 60 * 1000, OPS_MAX = 60, UNDO_MS = 60 * 1000, CALL_LATE_MS = 10 * 1000, CALL_MAX_EVENTS = 8;
// One copy of the field model for the whole server (public/field.js keeps one field at a time): each room's bunkers are
// read off it once per layout and kept with the room.
let FM = null;
try {
  const box = { window: {}, module: { exports: {} }, console };
  vm.runInNewContext(fs.readFileSync(path.join(PUB, 'field.js'), 'utf8'), box, { timeout: 1000 });
  FM = box.module.exports && typeof box.module.exports.load === 'function' ? box.module.exports : box.window.FIELD;
  if (!FM || typeof FM.load !== 'function') FM = null;
} catch (_) { FM = null; }     // no field model: callouts that name a bunker are refused
// The room's own field (its saved layout, or the template), to check bunker names against: { SPOTS: [{name, x, y}] }.
function fieldOf(rm) {
  if (rm.field && rm.field.layout === rm.layout) return rm.field.F;
  let F = null;
  try {
    FM.load(rm.layout || FM.TEMPLATE);
    F = { SPOTS: FM.SPOTS.filter((s) => s && typeof s.name === 'string' && fin(s.x) && fin(s.y)).map((s) => ({ name: s.name, x: s.x, y: s.y })) };
  } catch (_) { F = null; }
  rm.field = { layout: rm.layout, F };
  return F;
}

// Only well-formed events about real bunkers of this room's field get through. Positions always come from the server's
// own copy of the field, never from the sender. If the sender gives a position and it is not where this room's field has
// that bunker (more than 1 ft off), the sender is looking at another field: the event is dropped rather than put in the
// wrong place. Everything else that is not well formed is dropped too: no junk is ever stored.
function cleanEvents(list, F) {
  const spots = new Map();
  (F ? F.SPOTS : []).forEach((s) => { if (!spots.has(s.name)) spots.set(s.name, s); });
  const real = (n) => (typeof n === 'string' ? spots.get(n) || null : null);
  const out = [];
  (Array.isArray(list) ? list.slice(0, CALL_MAX_EVENTS) : []).forEach((e) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return;
    const s = real(e.spot);
    if (s && (e.x !== undefined || e.y !== undefined) && !(Number.isFinite(e.x) && Number.isFinite(e.y) && Math.hypot(e.x - s.x, e.y - s.y) <= 1)) return;
    if (e.t === 'enemy' || e.t === 'shot' || e.t === 'mate' || e.t === 'me' || e.t === 'move') {
      if (!s) return;
      const ev = { t: e.t, spot: s.name, x: s.x, y: s.y };
      if (e.t === 'enemy' && e.pinned === true) ev.pinned = true;
      if (e.t === 'move' && e.from != null) { const f = real(e.from); if (!f) return; ev.from = f.name; }
      if (e.approx === true && e.t !== 'me') ev.approx = true;
      out.push(ev);
    } else if (e.t === 'out') {
      if (e.team !== 'us' && e.team !== 'them') return;
      const ev = { t: 'out', team: e.team, spot: null };
      if (e.spot != null) { if (!s) return; ev.spot = s.name; ev.x = s.x; ev.y = s.y; }
      if (e.me === true && e.team === 'us') ev.me = true;
      out.push(ev);
    } else if (e.t === 'count') {
      const ev = { t: 'count' };
      ['us', 'them'].forEach((k) => { if (typeof e[k] === 'number' && Number.isFinite(e[k])) ev[k] = Math.max(0, Math.min(99, Math.round(e[k]))); });
      if (ev.us != null || ev.them != null) out.push(ev);
    }
  });
  return out;
}
// When the words were heard, on the server's clock: the page's own estimate of the server's time (it can only be a little
// behind, never ahead, so a heard mark can only look older, never fresher). Never in the future; at most 10 s back.
// Nothing is added up with the sender's own clock (sentAt): a post that took 2 s to arrive is not "heard now".
function heardAt(call) {
  const now = Date.now();
  return typeof call.at === 'number' && Number.isFinite(call.at) ? Math.max(now - CALL_LATE_MS, Math.min(now, Math.round(call.at))) : now;
}

// One more change to this room's state: it gets the next number.
function stamp(rm) { rm.rev = Math.max(Date.now(), rm.rev + 1); rm.state.updatedAt = rm.rev; return rm.rev; }
function remember(rm, op) {
  op.rev = rm.rev; rm.ops.push(op);
  const tooOld = Date.now() - OPS_KEEP_MS;
  while (rm.ops.length > OPS_MAX || (rm.ops.length && rm.ops[0].rev < tooOld)) rm.cut = Math.max(rm.cut, rm.ops.shift().rev);
}
function redo(st, op) {
  if (op.kind === 'call') { op.before = st; op.after = CALLOUTS.apply(st, op.events, op.at); return op.after; }
  if (op.kind === 'undo') return CALLOUTS.undo(st, op.call.before, op.call.after);
  if (op.kind === 'reset') {
    // A new point: no marks, no shot, no sweep, nobody counted yet. The clock starts only if a length was given.
    // If the glasses' player was placed, he is back on his base.
    const next = Object.assign({}, st || {}, { players: [], shot: null, uavUntil: 0, point: op.lengthSec ? { startedAt: op.at, lengthSec: op.lengthSec } : null });
    delete next.alive;
    if (st && st.me && op.base) next.me = { x: op.base.x, y: op.base.y, spot: op.base.name };
    return next;
  }
  return Object.assign({}, st, { me: op.me });
}
// A page pushes its whole picture of the game. If that picture was drawn before the glasses' latest changes reached the
// page (state.updatedAt says which state it started from; 0 = it had none), those changes are put back on top of it, in
// order. A picture older than the log can reach does not move the glasses' player: he stays where the server has him.
function rebase(rm, st, base) {
  if (base < rm.cut && rm.state && rm.state.me !== undefined) st.me = rm.state.me;
  rm.ops.forEach((op) => { if (op.rev > base) st = redo(st, op); });
  return st;
}
// The same spotter page's older post, overtaken by a newer one (posts can arrive out of order, and a page sends a failed
// post again): it is dropped. The page marks every post with its id (by) and a running number (seq).
function overtaken(rm, st) {
  if (typeof st.by !== 'string' || !/^[A-Za-z0-9_-]{1,16}$/.test(st.by) || !fin(st.seq)) return false;
  const last = rm.pages.get(st.by);
  if (last !== undefined && st.seq <= last) return true;
  rm.pages.delete(st.by); rm.pages.set(st.by, st.seq);
  if (rm.pages.size > 16) rm.pages.delete(rm.pages.keys().next().value);
  return false;
}

// ---------- one talker per room ----------
// Two HUDs can be open in one room (the glasses and the phone). Only one of them may speak and post what he shouts, or
// "one down" would be counted twice. Each HUD asks every 2 s; the server keeps one lead {id, mic, at} and grants it when
// there is none, to the same HUD again, when the lead has been silent 6 s, or to a HUD with a live microphone over one
// without. A refused ask changes nothing. Leads are not game state: nothing is saved, nothing counts as a spotter.
const LEAD_SILENT_MS = 6000, LEAD_ID = /^[A-Za-z0-9_-]{1,32}$/;
function leadOf(rm, now) { const l = rm.lead; return l && now - l.at < LEAD_SILENT_MS ? l : null; }
function beat(rm) {
  const now = Date.now(), l = leadOf(rm, now);
  return { serverNow: now, spotterAt: rm.spotterAt, leadId: l ? l.id : null, leadMic: l ? l.mic : null };
}
function message(rm) { return Object.assign(beat(rm), { state: rm.state }); }

const sse = (event, obj) => (event ? 'event: ' + event + '\n' : '') + 'data: ' + JSON.stringify(obj) + '\n\n';
// A client that has stopped reading is dropped (it reconnects by itself if it is still there) instead of queued for without end.
function push(res, msg) { if (res.writableLength > MAX_QUEUE) res.destroy(); else res.write(msg); }
function broadcast(r, event, obj) { const msg = sse(event, obj); r.clients.forEach((res) => push(res, msg)); }
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readJson(req, cb) {
  let body = '';
  req.setEncoding('utf8');      // decoded as one stream: a character split across two network chunks stays whole
  req.on('data', (c) => { body += c; if (body.length > MAX_BODY) req.destroy(); });
  req.on('end', () => {
    let msg = null;
    try { msg = JSON.parse(body); } catch (_) {}
    try { cb(msg); } catch (_) { try { cb(null); } catch (_) {} }
  });
}

function postState(rm, msg, res) {
  let reply = null;
  if (msg.call !== undefined) {
    // A spoken callout from the glasses. Never a spotter heartbeat, whatever else the message carries: spotterAt stays as it was.
    const call = msg.call;
    if (!call || typeof call !== 'object' || Array.isArray(call)) return send(res, 400, 'bad callout');
    if (call.undo === true) {
      let op = null;
      for (let i = rm.ops.length - 1; i >= 0 && !op; i--) if (rm.ops[i].kind === 'call' && !rm.ops[i].undone) op = rm.ops[i];
      if (!op || Date.now() - op.at > UNDO_MS) return send(res, 200, JSON.stringify({ undone: false }), 'application/json');
      op.undone = true;
      rm.state = CALLOUTS.undo(rm.state, op.before, op.after); stamp(rm);
      remember(rm, { kind: 'undo', call: op });
      reply = JSON.stringify({ undone: true });
    } else {
      const F = fieldOf(rm), events = cleanEvents(call.events, F), at = heardAt(call);
      if (call.newPoint === true) {
        // "Jarvis, new point" from the glasses: the room is wiped for a new point without anyone posing as the spotter.
        const len = typeof call.lengthSec === 'number' && call.lengthSec >= 10 && call.lengthSec <= 3600 ? Math.round(call.lengthSec) : 0;
        const home = F ? F.SPOTS.filter((sp) => sp.name === 'BASE')[0] : null;
        const op = { kind: 'reset', at, lengthSec: len, base: home ? { name: home.name, x: home.x, y: home.y } : null };
        rm.ops.forEach((o) => { if (o.kind === 'call') o.undone = true; });      // last point's callouts cannot be scratched in this one
        rm.state = redo(rm.state, op); stamp(rm); remember(rm, op);
        if (!events.length) { broadcast(rm, null, message(rm)); save(); return send(res, 204, ''); }
      }
      if (!events.length) return send(res, 400, 'no valid callout events');
      const op = { kind: 'call', at, events, before: rm.state, after: null, undone: false };
      rm.state = op.after = CALLOUTS.apply(rm.state, events, op.at); stamp(rm);
      remember(rm, op);
    }
  } else if (msg.lead !== undefined) {
    const L = msg.lead, now = Date.now();
    if (!L || typeof L !== 'object' || Array.isArray(L) || typeof L.id !== 'string' || !LEAD_ID.test(L.id) || typeof L.mic !== 'boolean') return send(res, 400, 'bad lead');
    const cur = leadOf(rm, now);
    if (!cur || cur.id === L.id || (L.mic && !cur.mic)) {
      const was = cur ? cur.id + (cur.mic ? '+' : '-') : '';
      rm.lead = { id: L.id, mic: L.mic, at: now };
      if (was !== L.id + (L.mic ? '+' : '-')) broadcast(rm, 'clock', beat(rm));      // the room hears of its new talker at once
    }
    return send(res, 204, '');
  } else if (msg.ping === true) {
    rm.spotterAt = Date.now(); return send(res, 204, '');
  } else if (msg.state !== undefined) {
    const s = msg.state;
    if (!s || typeof s !== 'object' || Array.isArray(s) || (s.point != null && typeof s.point !== 'object') || (s.shot != null && typeof s.shot !== 'object')) return send(res, 400, 'bad state');
    if (overtaken(rm, s)) return send(res, 204, '');
    const base = s.updatedAt, d = fin(msg.sentAt) ? Date.now() - msg.sentAt : 0;
    let next = clean(s, d);
    if (fin(base)) next = rebase(rm, next, base);
    else rm.ops = [];       // a picture with no number ("New point" on the spotter page, or an older page): taken as it is,
                            // and nothing from before it is ever replayed into anything again
    rm.state = CALLOUTS.settle(next); stamp(rm); rm.spotterAt = Date.now();
    if (!fin(base)) rm.cut = rm.rev;
  } else if (msg.me && typeof msg.me === 'object') {
    if (!pos(msg.me.x) || !pos(msg.me.y)) return send(res, 400, 'bad position');      // junk must not put him at 0, 0
    const me = { x: msg.me.x, y: msg.me.y, spot: str(msg.me.spot, 24) };
    rm.state = Object.assign({}, rm.state || { players: [] }, { me }); stamp(rm);
    remember(rm, { kind: 'me', me });
  } else return send(res, 400, 'nothing to update');
  broadcast(rm, null, message(rm)); save();
  if (reply) send(res, 200, reply, 'application/json'); else send(res, 204, '');
}

function handle(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (_) { return send(res, 400, 'bad request'); }     // "//", "/\\", "//x:99999/" …
  const name = url.searchParams.get('room');
  const full = () => send(res, 503, 'too many rooms');

  if (url.pathname === '/events' && req.method === 'GET') {
    const rm = room(name); if (!rm) return full();
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    res.write(sse('layout', { layout: rm.layout }));
    res.write(sse(null, message(rm)));
    rm.clients.add(res);
    // A heartbeat every second: the HUD shows NO SIGNAL after 3 s of silence. spotterAt = when a spotter last said "still here".
    const tick = setInterval(() => push(res, sse('clock', beat(rm))), 1000);
    req.on('close', () => { clearInterval(tick); rm.clients.delete(res); });
    return;
  }
  if (url.pathname === '/state' && req.method === 'GET') {
    const rm = room(name, false);
    return send(res, 200, JSON.stringify(rm === NO_ROOM ? { serverNow: Date.now(), spotterAt: 0, leadId: null, leadMic: null, state: null } : message(rm)), 'application/json');
  }
  if (url.pathname === '/time' && req.method === 'GET') {       // a lens times one of these every few seconds: how slow is the link?
    return send(res, 200, JSON.stringify({ serverNow: Date.now() }), 'application/json');
  }
  if (url.pathname === '/state' && req.method === 'POST') {
    return readJson(req, (msg) => {
      if (!msg) return send(res, 400, 'bad json');
      if (typeof msg !== 'object' || Array.isArray(msg)) return send(res, 400, 'bad message');
      const rm = room(name); if (!rm) return full();
      postState(rm, msg, res);
    });
  }
  if (url.pathname === '/layout' && req.method === 'GET') {
    return send(res, 200, JSON.stringify({ layout: room(name, false).layout }), 'application/json');
  }
  if (url.pathname === '/layout' && req.method === 'POST') {
    return readJson(req, (msg) => {
      if (!msg || !msg.layout || typeof msg.layout !== 'object' || !Array.isArray(msg.layout.pieces)) return send(res, 400, 'bad layout');
      const rm = room(name); if (!rm) return full();
      const lay = msg.layout, now = Date.now();
      // Every layout carries the time it was saved. A phone putting back a layout the server forgot ({restore: true}) keeps
      // the layout's own time and loses to a newer one: an outdated copy can never silently replace the current field.
      if (msg.restore === true) {
        lay.savedAt = fin(lay.savedAt) && lay.savedAt > 0 ? Math.min(lay.savedAt, now) : 1;
        if (rm.layout && fin(rm.layout.savedAt) && lay.savedAt < rm.layout.savedAt) return send(res, 409, 'a newer layout is saved');
      } else lay.savedAt = now;
      rm.layout = lay;
      broadcast(rm, 'layout', { layout: rm.layout });
      save(true, () => send(res, 200, JSON.stringify({ savedAt: lay.savedAt }), 'application/json'));     // on disk before "saved"
    });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
  const rel = ROUTES[url.pathname] || url.pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUB, rel));
  if (!file.startsWith(PUB + path.sep)) return send(res, 404, 'not found');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

// One bad request must never take the server (and every lens' link) down.
const server = http.createServer((req, res) => {
  try { handle(req, res); } catch (_) { try { send(res, 400, 'bad request'); } catch (_) { res.destroy(); } }
});

server.listen(PORT, '0.0.0.0', () => console.log('Speedball HUD team link on port ' + PORT + '  (/hud  /spotter  /editor)'));
