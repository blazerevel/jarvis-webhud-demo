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
// Camera: POST /pings?room=X (phone -> lenses, SSE 'pings') · POST /glance?room=X (glasses -> phone, SSE 'glance'), v0.6
// Ears:   GET /ears {ok, model} · POST /ears?ear=ID&seq=N&end=0|1&enc=mulaw|s16&rate=R  (body: raw audio)  -> on end:
//         200 {text, ms}. Speech to text on this server (asr/asr_sidecar.py, free Moonshine model), v0.7
// Key (v0.7.4, opt-in): with HUD_KEY=secret (or a comma list) every write and every read of the game (POST anything,
//         GET /events /state /layout) needs the key: header X-HUD-Key, ?key=, or the hudkey cookie, which the server sets
//         the first time it sees a good ?key= (so /hud?key=secret once is enough for that browser). Without HUD_KEY anyone
//         who knows the address can change his room, and the server says so at start. Pages, /time and GET /ears stay open.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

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
const MAX_CLIENTS = Number(process.env.HUD_MAX_CLIENTS) || 1000;          // live SSE clients, all rooms (each costs a socket)
const MAX_ROOM_CLIENTS = Number(process.env.HUD_MAX_ROOM_CLIENTS) || 300; // in one room (his room has 1-3 in real use)
const DATA_DIR = path.dirname(path.resolve(DATA));     // never served over HTTP (rooms.json, callouts.jsonl)
const rooms = new Map();
let nClients = 0;

// ---------- key (v0.7.4, opt-in) ----------
const KEYS = String(process.env.HUD_KEY || '').split(',').map((k) => k.trim()).filter(Boolean);
const hash = (k) => crypto.createHash('sha256').update(String(k)).digest();
const KEY_HASHES = KEYS.map(hash);
function keyOk(k) { if (!k || typeof k !== 'string' || k.length > 200) return false; const h = hash(k); return KEY_HASHES.some((x) => crypto.timingSafeEqual(x, h)); }
function cookieKey(req) {
  const m = /(?:^|;\s*)hudkey=([^;]*)/.exec(String(req.headers.cookie || ''));
  try { return m ? decodeURIComponent(m[1]) : ''; } catch (_) { return ''; }
}
// true when no key is set, or the request carries a good one. A good ?key= also leaves the cookie, so the page's own
// fetches and EventSource (same site) carry it from then on without knowing it.
function authed(req, res, url) {
  if (!KEYS.length) return true;
  const q = url.searchParams.get('key');
  if (q && keyOk(q)) {
    const https = req.socket.encrypted || /^https/i.test(String(req.headers['x-forwarded-proto'] || ''));
    res.setHeader('Set-Cookie', 'hudkey=' + encodeURIComponent(q) + '; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict' + (https ? '; Secure' : ''));
    return true;
  }
  return keyOk(req.headers['x-hud-key']) || keyOk(cookieKey(req));
}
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
    r = { name: id, state: null, layout: null, clients: new Set(), spotterAt: 0, usedAt: 0, rev: 0, ops: [], cut: 0, field: null, lead: null, pages: new Map() };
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
  const done = (err) => {
    writing = false;
    if (err && !write.warned) { write.warned = true; console.error('WARNING: cannot save rooms to ' + DATA + ': ' + err.message); }
    told.forEach((f) => { try { f(err || null); } catch (_) {} }); if (again) { again = false; write(); }
  };
  fs.mkdir(path.dirname(DATA), { recursive: true }, () => fs.writeFile(tmp, snapshot(), (err) => { if (err) done(err); else fs.rename(tmp, DATA, done); }));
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
// ---------- v0.6 true-size guard (field editor) ----------
// Maui and Sunol are true-size maps (public/fields.js). An old-format layout (the v0.5 editor, the walk page, an old
// phone's saved copy, an old page's "builtin" copy) must never silently replace one. A room counts as true-size when its
// layout is, or when it is named after a true-size field and holds no deliberate replacement. An old-format layout is
// taken there only when the post says so ({replace: true}, sent after a confirm) or is a copy of such a replacement
// (layout.over === 'truesize'); the server marks it over: 'truesize', and the HUD uses an old-format map only so marked.
// A true-size layout must come through field.js validateTS whole (no piece dropped, at most 160).
const TS_ROOMS = new Set();
try {
  const box = { window: {}, module: { exports: {} } };
  vm.runInNewContext(fs.readFileSync(path.join(PUB, 'fields.js'), 'utf8'), box, { timeout: 1000 });
  const G = box.module.exports && Array.isArray(box.module.exports.list) ? box.module.exports : box.window.FIELDS;
  (G && Array.isArray(G.list) ? G.list : []).forEach((id) => { if (G[id] && G[id].layout && G[id].layout.format === 'truesize') TS_ROOMS.add(roomId(id)); });
} catch (_) { /* no fields.js: no room is a true-size field room */ }
function layoutGuard(rm, name, msg) {
  const lay = msg.layout, cur = rm.layout, over = (L) => !!L && L.over === 'truesize';
  if (lay.format === 'truesize') {
    let n = -1;
    try { n = FM ? FM.validate(lay).pieces.length : lay.pieces.length; } catch (_) {}
    if (n !== lay.pieces.length) return [400, 'bad true-size layout: a piece is not valid, or more than 160'];
    delete lay.over; return null;
  }
  const curTS = !!cur && cur.format === 'truesize', marked = msg.replace === true || over(lay);
  if ((curTS || (TS_ROOMS.has(roomId(name)) && !over(cur))) && !marked) return [409, 'this room has a true-size map: an old-format layout replaces it only when saved as a replacement'];
  if (marked || (over(cur) && !curTS)) lay.over = 'truesize';
  return null;
}
// ---------- end of the v0.6 true-size guard ----------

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
// A body too big: answered 413 (not a bare reset), the rest is thrown away unread, and the socket is closed soon after.
function tooBig(req, res) {
  // The rest is read and thrown away first, and then answered: a sender still writing would not see an early answer. But
  // for 2 s at most: then it is answered anyway and cut off.
  let done = false;
  const answer = (cut) => {
    if (done) return; done = true; clearTimeout(t);
    if (!res.headersSent) { if (cut) res.setHeader('Connection', 'close'); send(res, 413, 'too big'); }
    if (cut) res.once('finish', () => req.destroy());
  };
  const t = setTimeout(() => answer(true), 2000); t.unref();
  req.removeAllListeners('data'); req.on('data', () => {}); req.once('end', () => answer(false)); req.once('close', () => answer(true));
  req.resume();
}
// Read a whole body of at most limit bytes: cb(Buffer). Content-Length over the limit is refused before a byte is read.
function readBody(req, res, limit, cb) {
  if (Number(req.headers['content-length']) > limit) return tooBig(req, res);
  const parts = []; let size = 0, over = false;
  req.on('data', (c) => { if (over) return; size += c.length; if (size > limit) { over = true; parts.length = 0; tooBig(req, res); return; } parts.push(c); });
  req.on('end', () => { if (!over) cb(Buffer.concat(parts)); });
  req.on('error', () => {});
}
function readJson(req, res, cb) {
  // decoded once, whole: a character split across two network chunks stays whole
  readBody(req, res, MAX_BODY, (buf) => {
    let msg = null;
    try { msg = JSON.parse(buf.toString('utf8')); } catch (_) {}
    try { cb(msg); } catch (_) { try { if (!res.headersSent) cb(null); } catch (_) {} }
  });
}

// ---------- callout log (flow v0.7): every callout with its point time, per field, kept on this server only ----------
// One JSON line per callout in callouts.jsonl beside HUD_DATA (data/callouts.jsonl by default), so the flow model can
// later learn from his own games. Never sent anywhere. CALLOG=off turns it off; CALLOG_MAX_MB caps the file (default 20).
const CALLOG = process.env.CALLOG === 'off' ? '' : path.join(path.dirname(DATA), 'callouts.jsonl');
const CALLOG_MAX = (Number(process.env.CALLOG_MAX_MB) || 20) * 1024 * 1024;
let callogSize = -1;
function logCall(rm, call, events, extra) {
  if (!CALLOG) return;
  try {
    if (callogSize < 0) { try { callogSize = fs.statSync(CALLOG).size; } catch (_) { callogSize = 0; } }
    if (callogSize > CALLOG_MAX) return;
    const line = JSON.stringify(Object.assign({ ts: Date.now(), at: fin(call.at) ? call.at : null, room: str(rm && rm.name, 32),
      field: str(call.field, 16) || (rm && rm.layout && str(rm.layout.name, 40)) || '', pointSec: fin(call.pointSec) && call.pointSec >= 0 && call.pointSec < 86400 ? Math.round(call.pointSec * 10) / 10 : null,
      said: str(call.said, 200), events: events || [] }, extra || {})) + '\n';
    if (!logCall.dir) { fs.mkdirSync(path.dirname(CALLOG), { recursive: true }); logCall.dir = true; }
    fs.appendFile(CALLOG, line, () => {});
    callogSize += Buffer.byteLength(line);
  } catch (_) {}
}

// v0.7.6: a callout's own id (cid), kept 10 min per room. A retry of a post that already got there (its answer lost on
// a weak link) is answered 204 and changes nothing, so a mark is never counted twice.
const CID_RE = /^[A-Za-z0-9_.-]{1,48}$/, CID_KEEP_MS = 10 * 60 * 1000, CID_MAX = 400;
function seenCid(rm, call) {
  if (!call || typeof call !== 'object' || typeof call.cid !== 'string' || !CID_RE.test(call.cid)) return false;
  const now = Date.now();
  if (!rm.cids) rm.cids = new Map();
  for (const [k, at] of rm.cids) { if (now - at > CID_KEEP_MS || rm.cids.size > CID_MAX) rm.cids.delete(k); else break; }
  if (rm.cids.has(call.cid)) return true;
  rm.cids.set(call.cid, now);
  return false;
}
function postState(rm, msg, res) {
  let reply = null;
  if (msg.call !== undefined && seenCid(rm, msg.call)) return send(res, 204, '');
  if (msg.call !== undefined && msg.call && typeof msg.call === 'object' && !Array.isArray(msg.call) && msg.call.unconfirmed === true) {
    // hear-teammates mode (off by default): a callout that sounded like someone else's. Logged only; the room is unchanged.
    logCall(rm, msg.call, Array.isArray(msg.call.events) ? cleanEvents(msg.call.events, fieldOf(rm)) : [], { unconfirmed: true });
    return send(res, 204, '');
  }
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
        logCall(rm, call, events, { newPoint: true });
        if (!events.length) { broadcast(rm, null, message(rm)); save(); return send(res, 204, ''); }
      }
      if (!events.length) return send(res, 400, 'no valid callout events');
      const op = { kind: 'call', at, events, before: rm.state, after: null, undone: false };
      if (call.newPoint !== true) logCall(rm, call, events);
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

// ---------- camera pings (v0.6) ----------
// POST /pings?room=X  one analysed frame from the phone camera app (camera-app/PING-FORMAT.md, v1)  -> 200 {ok: true}
// Passed on at once to the room's lenses as the SSE event 'pings'. Nothing is kept, nothing is saved to disk. Only the
// known fields go through, each in a sane range (as camera-app/tools/ping-sink.js). The frame's time is moved from the
// phone's clock to the server's: capturedAt + (server now - sentAt). 400 bad body, 405 not a POST, 413 too big,
// 503 no room left (the room is made by name, as POST /state makes it).
const PING_MAX_OBS = 12;
function cleanPings(b, serverNow) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || !b.frame || typeof b.frame !== 'object' || !Array.isArray(b.obs)) return null;
  const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null);
  const sentAt = num(b.sentAt, 0, 1e14), cap = num(b.frame.capturedAt, 0, 1e14);
  const delta = sentAt != null ? serverNow - sentAt : 0;                     // phone clock -> server clock
  const frame = { capturedAt: cap != null ? Math.round(cap + delta) : serverNow, seq: num(b.frame.seq, 0, 1e12), w: num(b.frame.w, 1, 8192),
    h: num(b.frame.h, 1, 8192), hfov: num(b.frame.hfov, 10, 170), detectMs: num(b.frame.detectMs, 0, 60000) };
  if (frame.capturedAt > serverNow) frame.capturedAt = serverNow;            // never in the future
  const obs = b.obs.slice(0, PING_MAX_OBS).map((o) => (o && typeof o === 'object' && !Array.isArray(o) ? {
    bearing: num(o.bearing, -90, 90), rangeFt: num(o.rangeFt, 0, 1000), boxH: num(o.boxH, 0, 8192), conf: num(o.conf, 0, 1),
    facing: o.facing === 'toward' || o.facing === 'away' ? o.facing : 'unknown', facingConf: num(o.facingConf, 0, 1),
    armHue: num(o.armHue, 0, 360), partial: o.partial === true } : null)).filter((o) => o && o.bearing != null);
  return { v: 1, by: String(b.by == null ? '' : b.by).replace(/[^\w-]/g, '').slice(0, 40), frame, obs, serverNow };
}
// One POST from the camera link: read at most MAX_BODY, clean it with clean(body, serverNow), pass it on as the SSE event
// 'event' to everyone in the room. Shared by /pings and /glance (v0.6).
function camPost(req, res, name, clean, event, what, key) {
  if (req.method !== 'POST') return send(res, 405, 'method not allowed');
  readBody(req, res, MAX_BODY, (buf) => {
    let b = null;
    try { b = JSON.parse(buf.toString('utf8')); } catch (_) {}
    const msg = clean(b, Date.now());
    if (!msg) return send(res, 400, 'bad ' + what);
    const rm = room(name); if (!rm) return send(res, 503, 'too many rooms');
    broadcast(rm, event, msg);
    send(res, 200, JSON.stringify({ ok: true, [key]: rm.clients.size }), 'application/json');
  });
}
function postPings(req, res, name) { return camPost(req, res, name, cleanPings, 'pings', 'pings', 'lenses'); }

// ---------- camera glance (v0.6) ----------
// POST /glance?room=X  the glasses page saw his head turn and settle (PINGS.makeGlanceDetector), so the phone should snap
// a short burst now (camera-app/PING-FORMAT.md, "the glance trigger")              -> 200 {ok: true, listeners: n}
// {v, kind: turn|idle|manual, at, heading, turned, sentAt}: at and sentAt on the sender's clock; at is moved onto the
// server's clock (at + server now - sentAt) and never into the future. Passed on at once to everyone in the room (the
// phone listens on /events) as the SSE event 'glance' {v: 1, kind, at, heading, turned, serverNow}. Only these fields go
// through, each in range (as camera-app/tools/ping-sink.js); a bad number is null. Nothing is kept, nothing is saved.
// 400 bad body or kind, 405 not a POST, 413 too big, 503 no room left. Keep-alive for the phone: every SSE client already
// gets the 'clock' event every second (see /events), so no separate 15 s comment is sent.
const GLANCE_KINDS = ['turn', 'idle', 'manual'];
function cleanGlance(b, serverNow) {
  if (!b || typeof b !== 'object' || Array.isArray(b) || GLANCE_KINDS.indexOf(b.kind) < 0) return null;
  const num = (v, lo, hi) => (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null);
  const sentAt = num(b.sentAt, 0, 1e14), at = num(b.at, 0, 1e14), delta = sentAt != null ? serverNow - sentAt : 0;
  return { v: 1, kind: b.kind, at: at != null ? Math.min(serverNow, Math.round(at + delta)) : serverNow,
    heading: num(b.heading, -360, 360), turned: num(b.turned, 0, 360), serverNow };
}
function postGlance(req, res, name) { return camPost(req, res, name, cleanGlance, 'glance', 'glance', 'listeners'); }
// ---------- end of camera glance (v0.6) ----------

// ---------- ears: speech to text on the server (v0.7) ----------
// The glasses' browser has a microphone (getUserMedia) but no speech recognition, so the HUD sends what it hears here.
// A page cuts its microphone into utterances itself (voice on / off) and posts each one in a few chunks while he is still
// talking (μ-law 8 bit, or 16 bit), the last with end=1; that post is answered with the words. One Python helper
// (asr/asr_sidecar.py) is started once and does every room's speech, one utterance at a time (~70 ms each). No audio is
// kept: an utterance is forgotten as soon as it is answered, or after 10 s without a chunk. No helper (python3 or the
// model missing, see asr/setup.sh): GET /ears says ok:false and the HUD falls back to the browser's own recogniser.
const { spawn } = require('child_process');
const EAR_MAX_BYTES = 16000 * 2 * 8, EAR_CHUNK_MAX = 65536, EAR_IDLE_MS = 10000;
// v0.7.4: bounded and self-healing. At most EAR_MAX_UTT utterances being received at once (the oldest is dropped), at most
// EAR_QUEUE_MAX waiting for the helper (more: 429, try again), every answer within EAR_TIMEOUT_MS (504), and a helper that
// has said nothing for that long while it had work is killed and started again, as is one that died (1 s, 2 s, 4 s … 30 s).
// While the model loads (a cold start, a restart), a post waits for it up to EAR_START_WAIT_MS (15 s), then gets 503 {starting: true} with
// Retry-After; GET /ears waits the same and then says {ok: false, starting: true}.
const EAR_MAX_UTT = Number(process.env.ASR_MAX_UTT) || 24, EAR_QUEUE_MAX = Number(process.env.ASR_QUEUE_MAX) || 8;
const EAR_TIMEOUT_MS = Number(process.env.ASR_TIMEOUT_MS) || 6000, EAR_START_WAIT_MS = Number(process.env.ASR_START_WAIT_MS) || 15000;
const EAR_LOAD_MS = Number(process.env.ASR_LOAD_MS) || 180000;      // a helper not ready after this long is started again
const SIDECAR = process.env.ASR_SIDECAR || path.join(__dirname, 'asr', 'asr_sidecar.py');
const EARS = { proc: null, ready: false, model: '', error: 'starting', buf: '', wait: new Map(), n: 0, utt: new Map(),
  lastOut: 0, readyAt: 0, restarts: 0, final: false, retry: null, onReady: new Set() };
const earsStarting = () => !EARS.ready && !EARS.final && process.env.ASR !== 'off';
function earsReadyNow() { EARS.onReady.forEach((f) => { try { f(); } catch (_) {} }); EARS.onReady.clear(); }
function earsStart() {
  EARS.retry = null;
  if (process.env.ASR === 'off') { EARS.error = 'off'; EARS.final = true; return; }
  EARS.ready = false; EARS.error = EARS.restarts ? 'restarting' : 'starting'; EARS.buf = '';
  let p;
  try {
    p = spawn(process.env.ASR_PYTHON || 'python3', [SIDECAR], { stdio: ['pipe', 'pipe', 'ignore'] });
  } catch (e) { EARS.error = 'no python'; EARS.final = true; earsReadyNow(); return; }
  EARS.proc = p;
  const load = setTimeout(() => { if (EARS.proc === p && !EARS.ready) { try { p.kill('SIGKILL'); } catch (_) {} } }, EAR_LOAD_MS);
  load.unref();
  let gone = false;
  const down = (why) => {
    if (gone) return; gone = true; clearTimeout(load);
    if (EARS.proc === p) EARS.proc = null;
    const was = EARS.ready; EARS.ready = false;
    EARS.wait.forEach((cb) => cb({ error: 'stopped' })); EARS.wait.clear();
    if (why === 'no python') { EARS.error = 'no python'; EARS.final = true; }
    if (EARS.final) { earsReadyNow(); return; }       // no model, no python: nothing to restart; the HUD falls back
    // died or was killed: start again, sooner if it had been running fine for a minute
    if (was && Date.now() - EARS.readyAt > 60000) EARS.restarts = 0;
    const ms = Math.min(30000, 1000 * Math.pow(2, EARS.restarts++));
    EARS.error = 'restarting';
    EARS.retry = setTimeout(earsStart, ms); EARS.retry.unref();
  };
  p.on('error', (e) => down(e && e.code === 'ENOENT' ? 'no python' : 'error'));
  p.on('exit', () => down('exit'));
  p.stdin.on('error', () => {});      // a write into a helper that just died: EPIPE, handled by 'exit', never a server crash
  p.stdout.on('error', () => {});
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    EARS.lastOut = Date.now();
    EARS.buf += d;
    if (EARS.buf.length > 1 << 20) EARS.buf = EARS.buf.slice(-65536);      // a helper printing junk without newlines
    let i;
    while ((i = EARS.buf.indexOf('\n')) >= 0) {
      const line = EARS.buf.slice(0, i); EARS.buf = EARS.buf.slice(i + 1);
      let m = null; try { m = JSON.parse(line); } catch (_) { continue; }
      if (m && m.ready !== undefined) {
        EARS.ready = !!m.ready; EARS.model = String(m.model || '').slice(0, 80); EARS.error = m.ready ? '' : String(m.error || 'no model').slice(0, 300);
        if (m.ready) EARS.readyAt = Date.now(); else EARS.final = true;       // no model: it will not get better by itself
        clearTimeout(load); earsReadyNow(); continue;
      }
      const cb = m && EARS.wait.get(m.id);
      if (cb) { EARS.wait.delete(m.id); cb(m); }
    }
  });
}
earsStart();
// 8-bit μ-law (G.711) -> 16-bit samples
const ULAW = new Int16Array(256);
for (let i = 0; i < 256; i++) { const u = ~i & 0xff, sign = u & 0x80, e = (u >> 4) & 7, m = u & 0x0f; let x = ((m << 3) + 0x84) << e; x -= 0x84; ULAW[i] = sign ? -x : x; }
function earsDecode(buf, enc) {
  if (enc === 'mulaw') { const out = Buffer.alloc(buf.length * 2); for (let i = 0; i < buf.length; i++) out.writeInt16LE(ULAW[buf[i]], i * 2); return out; }
  return buf.length % 2 ? buf.subarray(0, buf.length - 1) : buf;
}
setInterval(() => { const now = Date.now(); EARS.utt.forEach((u, k) => { if (now - u.at > EAR_IDLE_MS) EARS.utt.delete(k); }); }, 5000).unref();
const jsonOut = (res, code, o, retry) => { if (retry) res.setHeader('Retry-After', String(retry)); send(res, code, JSON.stringify(o), 'application/json'); };
// Wait (at most ms) for the helper to finish loading; then cb().
function whenReady(ms, cb) {
  if (!earsStarting() || EARS.onReady.size >= 64) return cb();
  let done = false; const go = () => { if (done) return; done = true; clearTimeout(t); EARS.onReady.delete(go); cb(); };
  const t = setTimeout(go, ms); EARS.onReady.add(go);
}
function earsNotReady(res) {
  if (earsStarting()) return jsonOut(res, 503, { ok: false, starting: true, error: EARS.error || 'starting' }, 2);
  return jsonOut(res, 503, { ok: false, error: EARS.error || 'not ready' });
}
function getEars(req, res) {
  whenReady(EAR_START_WAIT_MS, () => {
    if (res.destroyed) return;
    const o = { ok: EARS.ready, model: EARS.model, error: EARS.error };
    if (earsStarting()) { o.starting = true; res.setHeader('Retry-After', '2'); }
    send(res, 200, JSON.stringify(o), 'application/json');
  });
}
function postEars(req, res, url) {
  const ear = String(url.searchParams.get('ear') || '').replace(/[^\w-]/g, '').slice(0, 40);
  const seq = Number(url.searchParams.get('seq')), end = url.searchParams.get('end') === '1';
  const enc = url.searchParams.get('enc') === 's16' ? 's16' : 'mulaw', rate = Number(url.searchParams.get('rate')) || 16000;
  if (!ear || !Number.isInteger(seq) || seq < 0 || [8000, 16000].indexOf(rate) < 0) return send(res, 400, 'bad ears');
  if (EARS.final || process.env.ASR === 'off') return earsNotReady(res);
  readBody(req, res, EAR_CHUNK_MAX, (body) => whenReady(EAR_START_WAIT_MS, () => {
    if (res.destroyed) return;
    if (!EARS.ready) return earsNotReady(res);
    let u = EARS.utt.get(ear);
    if (seq === 0) {
      u = { parts: [], bytes: 0, next: 0, at: 0, lastLen: -1 };
      EARS.utt.delete(ear); EARS.utt.set(ear, u);
      while (EARS.utt.size > EAR_MAX_UTT) EARS.utt.delete(EARS.utt.keys().next().value);     // the oldest goes
    }
    // the same piece twice (a page that sent it again after a lost answer): taken once, answered as before
    if (u && seq === u.next - 1 && seq > 0 && !end && body.length === u.lastLen) { u.at = Date.now(); return send(res, 204, ''); }
    if (!u || seq !== u.next) { EARS.utt.delete(ear); return send(res, 409, 'out of order'); }
    const pcm = earsDecode(body, enc);
    u.next++; u.at = Date.now(); u.lastLen = body.length;
    if (u.bytes + pcm.length <= EAR_MAX_BYTES) { u.parts.push(pcm); u.bytes += pcm.length; }   // past 8 s: the rest is dropped
    if (!end) return send(res, 204, '');
    EARS.utt.delete(ear);
    if (!EARS.proc || !EARS.ready) return earsNotReady(res);
    if (EARS.wait.size >= EAR_QUEUE_MAX) return jsonOut(res, 429, { ok: false, busy: true, error: 'busy' }, 1);
    const id = ear + '.' + (++EARS.n), t0 = Date.now(), p = EARS.proc;
    const timer = setTimeout(() => {
      if (!EARS.wait.delete(id)) return;
      jsonOut(res, 504, { ok: false, error: 'slow' });
      // nothing at all from the helper since this went in: it is stuck, not busy. Kill it; it is started again.
      if (EARS.proc === p && EARS.lastOut < t0) { try { p.kill('SIGKILL'); } catch (_) {} }
    }, EAR_TIMEOUT_MS);
    EARS.wait.set(id, (m) => {
      clearTimeout(timer);
      // 500, not 503, also when the helper died under it: the v0.7.3 page takes any 503 as "no speech on this server" and
      // stops sending for the day, while the helper is back in a second or two (posts meanwhile wait for it).
      if (m.error) return jsonOut(res, 500, { ok: false, error: String(m.error).slice(0, 100), restarting: m.error === 'stopped' || undefined });
      send(res, 200, JSON.stringify({ ok: true, text: String(m.text || '').slice(0, 300), alt: typeof m.alt === 'string' ? m.alt.slice(0, 300) : undefined, ms: Date.now() - t0, asrMs: m.ms }), 'application/json');   // alt: v0.7.1 second reading
    });
    try { p.stdin.write(JSON.stringify({ id, rate, pcm: Buffer.concat(u.parts).toString('base64') }) + '\n'); }
    catch (_) { EARS.wait.delete(id); clearTimeout(timer); jsonOut(res, 500, { ok: false, error: 'stopped', restarting: true }); }
  }));
}
// ---------- end of ears (v0.7) ----------

// Routes that read or change the game: with HUD_KEY set they need the key (v0.7.4).
const GUARDED_GET = new Set(['/events', '/state', '/layout']);
function guarded(req, url) {
  if (req.method === 'GET' || req.method === 'HEAD') return GUARDED_GET.has(url.pathname);
  return url.pathname === '/state' || url.pathname === '/layout' || url.pathname === '/pings' || url.pathname === '/glance' || url.pathname === '/ears';
}
// A heartbeat every second for every live client (one timer for the whole server, one message per room): the HUD shows
// NO SIGNAL after 3 s of silence. spotterAt = when a spotter last said "still here".
setInterval(() => rooms.forEach((r) => { if (r.clients.size) broadcast(r, 'clock', beat(r)); }), 1000).unref();

function handle(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch (_) { return send(res, 400, 'bad request'); }     // "//", "/\\", "//x:99999/" …
  const name = url.searchParams.get('room');
  const full = () => send(res, 503, 'too many rooms');
  const authOk = authed(req, res, url);     // also leaves the key cookie when ?key= is good (pages too)
  if (!authOk && guarded(req, url)) {
    res.setHeader('Connection', 'close');
    return send(res, 401, JSON.stringify({ ok: false, error: 'key' }), 'application/json');
  }

  if (url.pathname === '/events' && req.method === 'GET') {
    const rm = room(name); if (!rm) return full();
    if (nClients >= MAX_CLIENTS || rm.clients.size >= MAX_ROOM_CLIENTS) { res.setHeader('Retry-After', '5'); return send(res, 503, 'too many live clients'); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    if (req.socket.setNoDelay) req.socket.setNoDelay(true);
    res.write('retry: 2000\n\n');
    res.write(sse('layout', { layout: rm.layout }));
    res.write(sse(null, message(rm)));
    rm.clients.add(res); nClients++;
    let gone = false;
    const bye = () => { if (gone) return; gone = true; if (rm.clients.delete(res)) nClients--; };
    req.on('close', bye); res.on('close', bye); res.on('error', bye);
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
    return readJson(req, res, (msg) => {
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
    return readJson(req, res, (msg) => {
      if (!msg || !msg.layout || typeof msg.layout !== 'object' || !Array.isArray(msg.layout.pieces)) return send(res, 400, 'bad layout');
      const rm = room(name); if (!rm) return full();
      const lay = msg.layout, now = Date.now();
      const no = layoutGuard(rm, name, msg); if (no) return send(res, no[0], no[1]);     // v0.6: no old-format map over a true-size one
      // Every layout carries the time it was saved. A phone putting back a layout the server forgot ({restore: true}) keeps
      // the layout's own time and loses to a newer one: an outdated copy can never silently replace the current field.
      if (msg.restore === true) {
        lay.savedAt = fin(lay.savedAt) && lay.savedAt > 0 ? Math.min(lay.savedAt, now) : 1;
        if (rm.layout && fin(rm.layout.savedAt) && lay.savedAt < rm.layout.savedAt) return send(res, 409, 'a newer layout is saved');
      } else lay.savedAt = now;
      rm.layout = lay;
      broadcast(rm, 'layout', { layout: rm.layout });
      // on disk before "saved"; a disk that refuses the write is said (onDisk: false): the map is live, but not kept
      save(true, (err) => send(res, 200, JSON.stringify(err ? { savedAt: lay.savedAt, onDisk: false } : { savedAt: lay.savedAt }), 'application/json'));
    });
  }

  if (url.pathname === '/ears' && req.method === 'GET') return getEars(req, res);
  if (url.pathname === '/ears' && req.method === 'POST') return postEars(req, res, url);   // speech to text (v0.7)
  if (url.pathname === '/pings') return postPings(req, res, name);     // camera pings (v0.6)
  if (url.pathname === '/glance') return postGlance(req, res, name);   // camera glance (v0.6)
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
  const rel = ROUTES[url.pathname] || url.pathname.replace(/^\/+/, '');
  const file = path.normalize(path.join(PUB, rel));
  if (!file.startsWith(PUB + path.sep) || hidden(file)) return send(res, 404, 'not found');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'not found');
    // no-referrer: a page opened as /hud?key=… never hands its address (and the key) to another site
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}
// Never over HTTP, wherever HUD_DATA points (even inside public/): the saved rooms, the callout log, temp and dot files.
const DATA_UNDER_PUB = DATA_DIR !== PUB && DATA_DIR.startsWith(PUB + path.sep);   // a data folder inside public/: hidden whole
function hidden(file) {
  return (DATA_UNDER_PUB && file.startsWith(DATA_DIR + path.sep)) || /\.(jsonl|tmp|end)$/i.test(file) ||
    path.basename(file) === path.basename(DATA) || path.basename(file).startsWith('.');
}

// One bad request must never take the server (and every lens' link) down.
const server = http.createServer((req, res) => {
  try { handle(req, res); } catch (_) { try { send(res, 400, 'bad request'); } catch (_) { res.destroy(); } }
});
// A client that never finishes its headers or its body is cut off (an open SSE answer is not affected: these time the request).
server.headersTimeout = 15000;
server.requestTimeout = 30000;
server.on('clientError', (err, sock) => { try { if (sock.writable) sock.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n'); else sock.destroy(); } catch (_) {} });
// Last line of defence: an error nobody caught is logged and the link stays up (a crash = every lens dark for a cold start).
process.on('uncaughtException', (e) => { try { console.error('uncaught: ' + (e && e.stack || e)); } catch (_) {} });
if (!KEYS.length) console.warn('WARNING: HUD_KEY is not set: anyone who knows this address can post callouts, new points, layouts and pings to any room, and read them. Set HUD_KEY=<secret> and open /hud?key=<secret> once.');

server.listen(PORT, '0.0.0.0', () => console.log('Speedball HUD team link on port ' + PORT + '  (/hud  /spotter  /editor)'));
