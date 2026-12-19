/* Speedball HUD v0.4: the team server (server.js) as the callouts use it, checked over real HTTP.

   node tests/test_callouts_server.js     prints PASS/FAIL lines and a TOTAL; exit code 1 on any failure
   node tests/test_callouts_server.js --quiet     prints only the FAIL lines and the TOTAL
   Starts its own server.js on HUD_TEST_PORT (default 3124) with its rooms in a temp file. Plain Node, no dependencies.
   HUD_SERVER_FILE=path runs another copy of the server (tests/planted_callouts.js uses this).
   The checks with real browser pages (spotter page + a lens page, and a slow network) are tests/test_callouts_server.py.

   What is checked here, besides the callouts themselves: one talker per room ({lead}), the time rules (a callout is
   dated by the page's own estimate of the server's clock, never by sums with the sender's clock), the spotter's pushed
   picture never wiping what the glasses said, and the REVIEW agent's server fixes (bad request lines, 32 KB bodies,
   200 rooms, the newest 40 marks, real positions only, GET /time, layouts saved at once with their date). */
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { spawn } = require('child_process');
const ROOT = path.dirname(__dirname);
const SERVER = process.env.HUD_SERVER_FILE || path.join(ROOT, 'server.js');
const PORT = Number(process.env.HUD_TEST_PORT) || 3124;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-callouts-'));
const DATA = path.join(TMP, 'rooms.json');
const QUIET = process.argv.includes('--quiet');

let pass = 0, fail = 0, proc = null;
function check(name, ok, detail) {
  if (ok) { pass++; if (!QUIET) console.log('PASS  ' + name); return true; }
  fail++; console.log('FAIL  ' + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''));
  return false;
}
function section(t) { if (!QUIET) console.log('\n# ' + t); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function same(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k], b[k]));
}
const clone = (o) => JSON.parse(JSON.stringify(o));

function request(method, url, body, raw) {
  return new Promise((resolve) => {
    const data = body === undefined ? null : raw ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: PORT, path: url, method, agent: false, headers: data == null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let text = ''; res.setEncoding('utf8'); res.on('data', (c) => { text += c; }); res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    req.on('error', (e) => resolve({ status: 0, text: String(e) }));
    if (data != null) req.write(data);
    req.end();
  });
}
// One raw exchange: the request line and headers go at once, the body only after `wait` ms (a slow upload).
function slowPost(url, body, wait) {
  return new Promise((resolve) => {
    const data = Buffer.from(JSON.stringify(body));
    let out = '';
    const s = net.connect(PORT, '127.0.0.1', () => {
      s.write('POST ' + url + ' HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ' + data.length + '\r\nConnection: close\r\n\r\n');
      setTimeout(() => s.write(data), wait);
    });
    s.on('data', (c) => { out += c; }); s.on('close', () => resolve(out)); s.on('error', () => resolve(out));
  });
}
function rawLine(target) {
  return new Promise((resolve) => {
    let out = ''; const s = net.connect(PORT, '127.0.0.1', () => s.write('GET ' + target + ' HTTP/1.1\r\nHost: x\r\n\r\n'));
    s.on('data', (c) => { out += c; }); s.on('error', () => resolve(out)); s.on('close', () => resolve(out));
    setTimeout(() => { s.destroy(); resolve(out); }, 500);
  });
}
const post = (room, body) => request('POST', '/state?room=' + room, body);
const call = (room, events, more) => post(room, { call: Object.assign({ events }, more || {}) });
const undo = (room) => post(room, { call: { undo: true } });
const lead = (room, id, mic) => post(room, { lead: { id, mic } });
async function get(room) { const r = await request('GET', '/state?room=' + room); return JSON.parse(r.text); }
async function state(room) { return (await get(room)).state; }
// The live link a page listens on: every message of a room, with its event name ('' for a game-state message).
function listen(room) {
  const got = [], all = [];
  const req = http.get({ host: '127.0.0.1', port: PORT, path: '/events?room=' + room, agent: false }, (res) => {
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (c) => {
      buf += c;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (/^event: (.*)$/m.exec(block) || [0, ''])[1], m = /^data: (.*)$/m.exec(block);
        if (!m) continue;
        let data = null; try { data = JSON.parse(m[1]); } catch (_) { continue; }
        all.push({ event: ev, data, at: Date.now() });
        if (!ev) got.push(data);
      }
    });
  });
  req.on('error', () => {});
  return { got, all, close: () => req.destroy() };
}
async function waitFor(fn, ms) { for (let t = 0; t < (ms || 2000); t += 20) { if (fn()) return true; await sleep(20); } return !!fn(); }
function startServer() {
  return new Promise((resolve, reject) => {
    proc = spawn('node', [SERVER], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), HUD_DATA: DATA }), stdio: 'ignore' });
    let tries = 0;
    (function ping() {
      request('GET', '/state?room=boot').then((r) => {
        if (r.status === 200) return resolve();
        if (++tries > 100) return reject(new Error('team server did not start on port ' + PORT + ' (is something else using it?)'));
        setTimeout(ping, 50);
      });
    })();
  });
}
// (A server that has already died, say of a bad request, is not waited for: its exit has come and gone.)
function stopServer(sig) { return new Promise((resolve) => { const p = proc; proc = null; if (!p || p.exitCode !== null || p.signalCode !== null) return resolve(); p.once('exit', resolve); p.kill(sig); }); }
function disk() { try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (_) { return null; } }

// the field, the way the server itself reads it (a browser script run in a sandbox)
function loadField(layout) {
  const box = { window: {}, module: { exports: {} }, console };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'field.js'), 'utf8'), box);
  const F = box.module.exports && typeof box.module.exports.load === 'function' ? box.module.exports : box.window.FIELD;
  if (layout) F.load(layout);
  return F;
}
const F = loadField();
const at = (name) => F.SPOTS.filter((s) => s.name === name)[0];
const E = (t, name, more) => Object.assign({ t, spot: name, x: at(name).x, y: at(name).y }, more || {});
const CUSTOM = { name: 'Custom', width: 100, length: 140, pieces: [{ type: 'snake', x: -40, y: 20, rot: 90 }, { type: 'temple', x: 0, y: 0, rot: 0, mid: true, label: 'TOWER' }, { type: 'dorito', x: 36, y: 30, rot: 0 }] };
const spotMark = (id, name, more) => Object.assign({ id, team: 'them', x: at(name).x, y: at(name).y, spot: name, h: 0, seenAt: Date.now(), src: 'spot' }, more || {});

async function main() {
  await startServer();
  let r, st, g, t0, t1, m;

  section('a callout reaches the room');
  g = await get('a');
  check('a new room has no state, no spotter and no talker', g.state === null && g.spotterAt === 0 && g.leadId === null && g.leadMic === null, g);
  const ears = listen('a'); await sleep(150);
  t0 = Date.now(); r = await call('a', [E('enemy', 'their S50')]); t1 = Date.now();
  check('POST /state {call: {events}} replies 204', r.status === 204, r);
  g = await get('a'); st = g.state; m = st && st.players && st.players[0];
  check('the callout is applied to the room (a room with no state gets one): one mark at their S50', !!m && st.players.length === 1 && m.spot === 'their S50' && m.team === 'them', st);
  check('the mark is a spoken one: src "call", id "c...", heard on the SERVER clock (no "at": when it arrived)', !!m && m.src === 'call' && /^c/.test(m.id) && m.seenAt >= t0 - 5 && m.seenAt <= t1 + 5, m);
  check('this is NOT a spotter heartbeat: spotterAt stays 0', g.spotterAt === 0, g.spotterAt);
  await sleep(150);
  const heard = ears.got.filter((x) => x.state && x.state.players && x.state.players.length === 1)[0];
  check('it is broadcast like any state change (a listening page gets the new state, with serverNow, spotterAt, leadId, leadMic)',
    !!heard && heard.state.players[0].spot === 'their S50' && heard.spotterAt === 0 && typeof heard.serverNow === 'number' && heard.leadId === null && heard.leadMic === null, ears.got.length);
  r = await call('a', [E('enemy', 'their S50')]);
  st = await state('a');
  check('the same bunker called again refreshes the same mark (id kept), no second mark', st.players.length === 1 && st.players[0].id === m.id && st.players[0].seenAt >= m.seenAt);
  r = await call('a', [E('shot', 'their D1'), { t: 'count', us: 4, them: 3 }, E('me', 'D2'), { t: 'out', team: 'them', spot: null }]);
  st = await state('a');
  check('several events in one post: shot, count, me, out', r.status === 204 && st.players.length === 2 && st.shot && st.shot.id === st.players[1].id && same(st.alive, { us: 4, them: 2 }) && same(st.me, { x: 46, y: 35.5, spot: 'D2' }), st);

  section('the heartbeat is the spotter\'s alone');
  r = await post('a', { ping: true }); g = await get('a');
  const beat = g.spotterAt;
  check('a spotter "still here" sets spotterAt', r.status === 204 && beat > 0);
  await sleep(30);
  await call('a', [E('enemy', 'their D2')]); g = await get('a');
  check('a callout after it leaves spotterAt exactly as it was', g.spotterAt === beat, [beat, g.spotterAt]);
  await post('a', { call: { events: [E('enemy', 'their D3')] }, ping: true, state: { players: [], alive: { us: 9, them: 9 } } }); g = await get('a');
  check('a message that carries a callout is a callout and nothing else: no heartbeat, the "state" beside it is not taken', g.spotterAt === beat && g.state.alive.us === 4 && g.state.players.some((p) => p.spot === 'their D3'), g);
  await undo('a'); g = await get('a');
  check('an undo is not a heartbeat either', g.spotterAt === beat);
  await post('a', { call: null, ping: true }); await post('a', { call: 5, state: { players: [] } }); g = await get('a');
  check('a broken callout is refused whole (no heartbeat, no state taken)', g.spotterAt === beat && g.state.players.length > 0);
  await post('a', { me: { x: 1, y: 2, spot: 'CAKE' } }); g = await get('a');
  check('(as before) the glasses\' own "I am here" is not a heartbeat', g.spotterAt === beat && g.state.me.spot === 'CAKE');
  const rev0 = g.state.updatedAt;
  await lead('a', 'hudA', true); await post('a', { lead: { id: 'hudA', mic: true }, ping: true, state: { players: [] } }); g = await get('a');
  check('a talker\'s "I am here" ({lead}) is not a heartbeat and not a change of the game, even with a ping or a state beside it', g.spotterAt === beat && g.state.updatedAt === rev0 && g.state.players.length > 0 && g.leadId === 'hudA', g);

  section('nothing a sender writes is trusted');
  r = await call('b', [{ t: 'enemy', spot: 'their S50' }]); st = await state('b');
  check('an event that names only the bunker gets its position from the server\'s own field', r.status === 204 && st.players[0].x === at('their S50').x && st.players[0].y === at('their S50').y, st.players[0]);
  r = await call('b', [{ t: 'enemy', spot: 'their S50', x: at('their S50').x + 0.4, y: at('their S50').y - 0.4 }]); st = await state('b');
  check('a position the sender gives is never stored: the mark sits exactly where the server\'s field has the bunker', r.status === 204 && st.players.length === 1 && st.players[0].x === at('their S50').x && st.players[0].y === at('their S50').y, st.players[0]);
  const wrongPlace = [];
  for (const ev of [{ t: 'enemy', spot: 'their S50', x: 999, y: -999 }, { t: 'enemy', spot: 'their S50', x: at('their S50').x, y: at('their S50').y + 3 }, { t: 'shot', spot: 'their D1', x: 0, y: 0 },
    { t: 'enemy', spot: 'their S50', x: 'left', y: 'up' }, { t: 'enemy', spot: 'their S50', x: at('their S50').x }, { t: 'me', spot: 'D2', x: null, y: null }, { t: 'out', team: 'them', spot: 'their D1', x: 0, y: 0 }]) {
    r = await call('b', [ev]); if (r.status !== 400) wrongPlace.push(JSON.stringify(ev) + ' -> ' + r.status);
  }
  check('a sender whose position for a bunker is not where this room\'s field has it (it is looking at another field) is refused: 7 events, each 400', wrongPlace.length === 0, wrongPlace);
  r = await call('b', [E('enemy', 'their S50', { id: 'e1', team: 'us', seenAt: 5, out: true, src: 'cam', evil: '<script>', pinned: 'yes', approx: 1 })]); st = await state('b');
  check('extra fields on an event are dropped (no id, team, seenAt, out, src or anything else from the sender)', st.players.length === 1 && same(Object.keys(st.players[0]).sort(), ['id', 'seenAt', 'spot', 'src', 'team', 'x', 'y']) && st.players[0].team === 'them' && st.players[0].src === 'call' && !st.players[0].out, st.players[0]);
  const before = JSON.stringify(await state('b'));
  const refused = [];
  for (const ev of [{ t: 'enemy', spot: 'their S99', x: 1, y: 2 }, { t: 'enemy', spot: 'nowhere' }, { t: 'enemy' }, { t: 'enemy', spot: 5 }, { t: 'enemy', spot: null }, { t: 'enemy', spot: ['their S50'] },
    { t: 'enemy', spot: { name: 'their S50' } }, { t: 'enemy', spot: '__proto__' }, { t: 'enemy', spot: 'constructor' }, { t: 'enemy', spot: 'toString' }, { t: 'enemy', spot: 'THEIR S50' }, { t: 'enemy', spot: 'their s50' },
    { t: 'enemy', spot: ' their S50' }, { t: 'shot', spot: 'their D9' }, { t: 'mate', spot: 'S7' }, { t: 'me', spot: 'the moon' }, { t: 'move', spot: 'their S99', from: 'their S1' },
    { t: 'move', spot: 'their S50', from: 'their S99' }, { t: 'move', spot: 'their S50', from: 7 }, { t: 'out', team: 'them', spot: 'their S99' }, { t: 'out', team: 'everyone', spot: null },
    { t: 'out', spot: null }, { t: 'out', team: 7 }, { t: 'count' }, { t: 'count', us: 'three' }, { t: 'count', us: null, them: [2] }, { t: 'fly', spot: 'their S50' }, { t: 5 }, { spot: 'their S50' },
    null, 5, 'enemy', [], [[E('enemy', 'their D1')]], true]) {
    r = await call('b', [ev]);
    if (r.status !== 400) refused.push(JSON.stringify(ev) + ' -> ' + r.status);
  }
  check('35 malformed events, one at a time, are each refused with 400 (a bunker that is not on this field, wrong types, no team ...)', refused.length === 0, refused);
  check('... and the room is exactly as it was: nothing stored', JSON.stringify(await state('b')) === before);
  const bad = [];
  for (const c of [null, 5, 'x', true, [], [E('enemy', 'their D1')], {}, { events: null }, { events: 'their S50' }, { events: 5 }, { events: {} }, { events: [] }, { events: [null, 5, 'x', [], {}] }, { undo: 'yes' }, { undo: 1 },
    { newPoint: 'yes' }, { newPoint: 1 }, { newpoint: true }]) {
    r = await post('b', { call: c });
    if (r.status !== 400) bad.push(JSON.stringify(c) + ' -> ' + r.status);
  }
  check('18 malformed callout bodies (not an object, no events, events not a list ...) are each refused with 400', bad.length === 0, bad);
  check('... and the room is still exactly as it was', JSON.stringify(await state('b')) === before);
  r = await call('b', [{ t: 'enemy', spot: 'their S99' }, E('enemy', 'their D1'), { t: 'enemy', spot: 'nowhere' }, null]); st = await state('b');
  check('a post with one real event among bad ones: 204, only the real one is applied', r.status === 204 && st.players.length === 2 && st.players[1].spot === 'their D1');
  r = await call('b', [{ t: 'count', us: 500, them: -3 }]); st = await state('b');
  check('counts are clamped to 0..99', same(st.alive, { us: 99, them: 0 }), st.alive);
  r = await request('POST', '/state?room=b', '{"call":{"events":[{"t":"count","us":1e999,"them":2.4}]}}', true); st = await state('b');
  check('a count that is not a real number (1e999) is ignored; a fraction is rounded', r.status === 204 && same(st.alive, { us: 99, them: 2 }), st.alive);
  await call('b', [{ t: 'count', us: 1, them: 1 }]);
  await call('b', [{ t: 'out', team: 'them', spot: null }, { t: 'out', team: 'them', spot: null }, { t: 'out', team: 'us', spot: null }, { t: 'out', team: 'us', spot: null }]); st = await state('b');
  check('a count never goes below 0', same(st.alive, { us: 0, them: 0 }), st.alive);
  await call('b', [{ t: 'count', us: 50, them: 50 }]);
  await call('b', Array.from({ length: 40 }, () => ({ t: 'out', team: 'us', spot: null }))); st = await state('b');
  check('at most 8 events are taken from one post', st.alive.us === 42, st.alive);
  await call('b', [{ t: 'enemy', spot: 'their HOME', pinned: true, approx: true }, { t: 'me', spot: 'D1', approx: true }]); st = await state('b');
  m = st.players.filter((p) => p.spot === 'their HOME')[0];
  check('the flags the interface names do get through: pinned (as pinnedAt on the server clock) and approx', !!m && m.pinnedAt === m.seenAt && m.approx === true && same(st.me, { x: 40, y: 55.5, spot: 'D1' }), m);

  section('bad requests never take the server down');
  r = await request('POST', '/state?room=b', '{"call":{"events":[', true);
  check('broken JSON: 400', r.status === 400);
  for (const raw of ['null', '5', '"call"', '[]', '[{"call":{}}]', 'true']) { r = await request('POST', '/state?room=b', raw, true); if (r.status !== 400) bad.push(raw); }
  check('JSON that is not an object: 400', bad.length === 0, bad);
  r = await request('POST', '/state?room=b40', JSON.stringify({ state: { players: [], note: 'x'.repeat(40000) } }), true);
  check('a body over 32 KB (a good state padded to 40 KB) is cut off, not stored', (r.status === 0 || r.status === 400 || r.status === 413) && (await state('b40')) === null, r.status);
  r = await request('POST', '/state?room=b32', JSON.stringify({ state: { players: [], note: 'x'.repeat(30000) } }), true);
  check('... a 30 KB body is still taken', r.status === 204, r.status);
  r = await call('b', Array.from({ length: 5000 }, () => ({ t: 'enemy', spot: 'their S99' })));
  check('5000 junk events in one post: refused', r.status === 400 || r.status === 413 || r.status === 0, r.status);
  const lines = [];
  for (const target of ['//', '//?rsd', '/\\\\', '//x:99999/', '//a|b']) lines.push(target + ' -> ' + ((await rawLine(target)).split('\r\n')[0] || '(nothing)'));
  check('a malformed request line ("//", "/\\\\", "//x:99999/" ...) gets 400 and the server stays up', lines.every((l) => / 400 /.test(l)) && (await request('GET', '/time')).status === 200, lines);
  r = await call('b', [E('enemy', 'their MT')]); st = await state('b');
  check('the server is still up and still takes a good callout', r.status === 204 && st.players.some((p) => p.spot === 'their MT'));
  check('no junk anywhere in the stored state: every mark is a real bunker with numbers for a position', st.players.every((p) => at(p.spot) && p.x === at(p.spot).x && p.y === at(p.spot).y && typeof p.seenAt === 'number' && typeof p.id === 'string'), st.players);
  r = await request('PUT', '/state?room=b', { ping: true });
  check('PUT is not a method here: 405', r.status === 405, r.status);
  const body = Buffer.from(JSON.stringify({ layout: { name: 'Maui \u00b7 Olowalu', width: 120, length: 150, pieces: [] } }), 'utf8'), cut = body.indexOf(0xC2) + 1;
  await new Promise((resolve) => {
    const sock = net.connect(PORT, '127.0.0.1', () => {
      sock.write('POST /layout?room=utf HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ' + body.length + '\r\nConnection: close\r\n\r\n');
      sock.write(body.subarray(0, cut)); setTimeout(() => sock.write(body.subarray(cut)), 150);
    });
    sock.on('data', () => {}); sock.on('close', resolve); sock.on('error', resolve);
  });
  m = JSON.parse((await request('GET', '/layout?room=utf')).text).layout || {};
  check('a body sent in two pieces with a character split between them is stored as sent ("Maui \u00b7 Olowalu")', m.name === 'Maui \u00b7 Olowalu', m.name);

  section('each room is checked against its own field');
  r = await request('POST', '/layout?room=c', { layout: CUSTOM });
  const FC = loadField(CUSTOM), tower = FC.SPOTS.filter((s) => s.name === 'their TOWER')[0];
  r = await call('c', [{ t: 'enemy', spot: 'their TOWER' }]); st = await state('c');
  check('a bunker of the room\'s own layout is taken, at that layout\'s position', r.status === 204 && st.players[0].spot === 'their TOWER' && st.players[0].x === tower.x && st.players[0].y === tower.y, st);
  r = await call('c', [E('enemy', 'their CAKE')]);
  check('a bunker of the template that this room\'s field does not have is refused', r.status === 400);
  r = await call('c', [E('enemy', 'their S1')]); st = await state('c');
  check('a bunker both fields have, sent by a page that is looking at the template (its position is the template\'s): refused, not put in the wrong place', r.status === 400 && st.players.length === 1, st.players);
  r = await call('a', [{ t: 'enemy', spot: 'their TOWER' }]);
  check('... and the custom name is refused in a room that plays the template', r.status === 400);
  await request('POST', '/layout?room=c', { layout: F.TEMPLATE });
  r = await call('c', [E('enemy', 'their CAKE')]); const r2 = await call('c', [{ t: 'enemy', spot: 'their TOWER' }]);
  check('when the room\'s layout changes, the names change with it', r.status === 204 && r2.status === 400);
  await request('POST', '/layout?room=junk', { layout: { pieces: [null, 5, { type: 'nope' }, { type: 'can', x: 'a', y: {}, label: 7 }], width: 'wide' } });
  r = await call('junk', [{ t: 'enemy', spot: 'their BASE' }]); const r3 = await call('junk', [E('enemy', 'their S50')]);
  check('a junk layout does no harm: the field it cleans up to is what counts', r.status === 204 && r3.status === 400);
  await request('POST', '/layout?room=c2', { layout: CUSTOM });
  r = await call('c2', [{ t: 'enemy', spot: 'their TOWER' }]); const r4 = await call('c', [E('enemy', 'their CAKE')]); const r5 = await call('c2', [E('enemy', 'their CAKE')]);
  check('two rooms with two fields at once: each takes only its own names (the server\'s one field model serves both)', r.status === 204 && r4.status === 204 && r5.status === 400, [r.status, r4.status, r5.status]);

  section('times: the server clock, as the page estimates it; never sums with the sender\'s clock');
  t0 = Date.now(); r = await post('t', { call: { at: t0 - 3000, events: [E('enemy', 'their S50')] } }); st = await state('t');
  check('"at" is when the words were heard, on the server clock: said 3 s ago, the mark is 3 s old', r.status === 204 && st.players[0].seenAt === t0 - 3000, [st.players[0].seenAt - t0]);
  t0 = Date.now(); r = await post('t', { sentAt: t0 + 999999, call: { events: [E('enemy', 'their D1')] } }); t1 = Date.now(); st = await state('t');
  m = st.players.filter((p) => p.spot === 'their D1')[0];
  check('sentAt is never used for a callout: a sender whose clock is far off, with no "at", is dated when its post arrived', m.seenAt >= t0 - 5 && m.seenAt <= t1 + 5, m.seenAt - t0);
  t0 = Date.now(); const slow = await slowPost('/state?room=t', { call: { at: t0, events: [E('enemy', 'their D2')] } }, 2000); st = await state('t');
  m = st.players.filter((p) => p.spot === 'their D2')[0];
  check('a callout whose post takes 2 s to arrive is dated when it was HEARD, not when it arrived (no round trip added)', / 204 /.test(slow.split('\r\n')[0]) && m && m.seenAt === t0, m && m.seenAt - t0);
  t0 = Date.now(); r = await post('t', { sentAt: 5000000, call: { at: 5000000 - 3000, events: [E('enemy', 'their D3')] } }); t1 = Date.now(); st = await state('t');
  m = st.players.filter((p) => p.spot === 'their D3')[0];
  check('an "at" on the sender\'s own clock (far off) is not trusted: the callout is at most 10 s old', m.seenAt >= t0 - 10005 && m.seenAt <= t1 - 9995, m.seenAt - t0);
  t0 = Date.now(); r = await post('t', { call: { at: Date.now() - 9999999, events: [E('enemy', 'their SC')] } }); t1 = Date.now(); st = await state('t');
  m = st.players.filter((p) => p.spot === 'their SC')[0];
  check('a callout cannot be back-dated by more than 10 s', m.seenAt >= t0 - 10005 && m.seenAt <= t1 - 9995, m.seenAt - t0);
  t0 = Date.now(); r = await post('t', { call: { at: Date.now() + 60000, events: [E('enemy', 'their HOME')] } }); t1 = Date.now(); st = await state('t');
  m = st.players.filter((p) => p.spot === 'their HOME')[0];
  check('... nor dated into the future', m.seenAt >= t0 - 5 && m.seenAt <= t1 + 5);
  r = await post('t', { sentAt: 'now', call: { at: 'then', events: [E('enemy', 'their CAKE')] } });
  check('junk times are simply "when it arrived"', r.status === 204);
  t0 = Date.now(); r = await post('t2', { call: { at: t0 - 4000, newPoint: true, lengthSec: 180 } }); st = await state('t2');
  check('"Jarvis, new point" with a length: the clock starts when he said it', r.status === 204 && st.point && st.point.startedAt === t0 - 4000, st.point);
  const sent = Date.now() - 7200000;      // an older page on a phone two hours behind: its times are on its own clock
  await post('p', { sentAt: sent, state: { alive: { us: 5, them: 5 }, players: [{ id: 'e1', team: 'them', x: -51.4, y: -5, spot: 'their S50', seenAt: sent - 1000, pinnedAt: sent - 500, src: 'call' }] } });
  st = await state('p');
  check('an older page that sends sentAt: its seenAt and pinnedAt are moved to the server clock', Math.abs(st.players[0].seenAt - (Date.now() - 1000)) < 300 && Math.abs(st.players[0].pinnedAt - (Date.now() - 500)) < 300, st.players[0]);
  t0 = Date.now() - 4000;
  await post('p', { state: { alive: { us: 5, them: 5 }, point: { startedAt: t0, lengthSec: 180 }, players: [{ id: 'e1', team: 'them', x: -51.4, y: -5, spot: 'their S50', seenAt: t0, pinnedAt: t0 + 1, src: 'spot' }], shot: { id: 'e1', at: t0 + 2 }, uavUntil: t0 + 3 } });
  st = await state('p');
  check('a page that keeps its times on the server clock (no sentAt, the spotter page now) has them kept exactly', st.players[0].seenAt === t0 && st.players[0].pinnedAt === t0 + 1 && st.shot.at === t0 + 2 && st.uavUntil === t0 + 3 && st.point.startedAt === t0, st);

  section('one talker per room: POST {lead: {id, mic}}');
  const L = listen('L'); await sleep(200);
  const first = L.got[0] || {};
  check('the first message of the live link says who talks: nobody yet (leadId null, leadMic null)', first.leadId === null && first.leadMic === null && 'state' in first, first);
  r = await lead('L', 'phone_1', false); g = await get('L');
  check('the first HUD to ask (mic off) gets it: 204, GET /state says leadId "phone_1", leadMic false', r.status === 204 && g.leadId === 'phone_1' && g.leadMic === false, g);
  r = await lead('L', 'glasses-2', false); g = await get('L');
  check('a second HUD, mic off, while the first is fresh: refused (still 204), nothing changes', r.status === 204 && g.leadId === 'phone_1' && g.leadMic === false, g);
  r = await lead('L', 'glasses-2', true); g = await get('L');
  check('a HUD with a live microphone over a lead without one: it takes over', r.status === 204 && g.leadId === 'glasses-2' && g.leadMic === true, g);
  r = await lead('L', 'phone_1', true); g = await get('L');
  check('the first HUD now with its mic on, while the lead\'s mic is on too: refused', g.leadId === 'glasses-2' && g.leadMic === true, g);
  r = await lead('L', 'glasses-2', false); g = await get('L');
  check('the lead asking again keeps it, and its mic may change (now off)', g.leadId === 'glasses-2' && g.leadMic === false, g);
  r = await lead('L', 'phone_1', true); g = await get('L');
  check('... and then a HUD with its mic on takes over from it', g.leadId === 'phone_1' && g.leadMic === true, g);
  await sleep(1300);
  const beats = L.all.filter((x) => x.event === 'clock');
  const lastBeat = beats[beats.length - 1];
  check('every 1 s clock beat carries leadId and leadMic', beats.length >= 1 && beats.every((x) => 'leadId' in x.data && 'leadMic' in x.data) && lastBeat.data.leadId === 'phone_1' && lastBeat.data.leadMic === true, beats.map((x) => x.data));
  // a change of talker is told at once (just after a beat, so the next regular beat is a second away)
  await waitFor(() => L.all.length && L.all[L.all.length - 1].event === 'clock' && Date.now() - L.all[L.all.length - 1].at < 100, 1500);
  const n0 = L.all.length, tAsk = Date.now();
  await lead('L', 'phone_1', false); await lead('L', 'glasses-2', true);
  await sleep(250);
  const told = L.all.slice(n0).filter((x) => x.event === 'clock' && x.data.leadId === 'glasses-2' && x.data.leadMic === true)[0];
  check('a new talker is told to the room at once (a clock event within 250 ms, not at the next beat)', !!told && told.at - tAsk < 250, L.all.slice(n0).map((x) => [x.event, x.data.leadId, x.at - tAsk]));
  check('no game-state message is sent for any of this', L.got.length === 1, L.got.length);
  const silentFrom = Date.now();
  await sleep(6100);
  g = await get('L');
  check('a lead silent for 6 s is no lead: GET says null, null', g.leadId === null && g.leadMic === null, [g, Date.now() - silentFrom]);
  const stale = L.all.filter((x) => x.event === 'clock' && x.at - silentFrom > 6200)[0];
  check('... and so do the clock beats', !stale || (stale.data.leadId === null && stale.data.leadMic === null), stale && stale.data);
  r = await lead('L', 'phone_1', false); g = await get('L');
  check('... and then anyone gets it, mic or not', r.status === 204 && g.leadId === 'phone_1' && g.leadMic === false, g);
  const junk = [];
  for (const b of [{ lead: null }, { lead: true }, { lead: 5 }, { lead: 'phone_1' }, { lead: [] }, { lead: {} }, { lead: { id: 'phone_1' } }, { lead: { id: 'phone_1', mic: 'yes' } },
    { lead: { id: 'phone_1', mic: 1 } }, { lead: { id: 'phone_1', mic: null } }, { lead: { mic: true } }, { lead: { id: '', mic: true } }, { lead: { id: 'x'.repeat(33), mic: true } },
    { lead: { id: 'a b', mic: true } }, { lead: { id: 'glas.ses', mic: true } }, { lead: { id: 'gläser', mic: true } }, { lead: { id: 7, mic: true } }, { lead: { id: ['x'], mic: true } },
    { lead: { id: '__proto__!', mic: true } }, { lead: { id: '<b>', mic: true } }]) {
    r = await post('L', b); if (r.status !== 400) junk.push(JSON.stringify(b) + ' -> ' + r.status);
  }
  g = await get('L');
  check('20 malformed leads (id empty, over 32 characters, not [A-Za-z0-9_-]; mic not true/false; not an object) are each 400 and change nothing', junk.length === 0 && g.leadId === 'phone_1' && g.leadMic === false, junk.concat([JSON.stringify(g)]));
  r = await lead('L', 'x'.repeat(32), true); g = await get('L');
  check('an id of exactly 32 characters is fine', r.status === 204 && g.leadId === 'x'.repeat(32), g);
  L.close();
  await post('Ls', { state: { alive: { us: 5, them: 5 }, players: [] } });
  await sleep(1700);                                                    // the server writes its rooms 1.5 s after a change
  const fileBefore = fs.readFileSync(DATA, 'utf8'); g = await get('Ls');
  for (let i = 0; i < 5; i++) await lead('Ls', 'h' + i, i % 2 === 0);
  await lead('Lonly', 'hud9', true);
  await sleep(1700);
  const g2 = await get('Ls');
  check('leads are not game state: the room\'s state and spotterAt are untouched, and nothing is written to disk', fs.readFileSync(DATA, 'utf8') === fileBefore && same(g2.state, g.state) && g2.spotterAt === g.spotterAt && !(disk() || {}).Lonly, Object.keys(disk() || {}));

  section('the spotter page pushes its whole state: a callout must survive it');
  // what the spotter page does: it adopts every state the server sends (with its updatedAt) and pushes all of it back on a tap
  await post('s', { state: { alive: { us: 5, them: 5 }, point: null, me: null, players: [spotMark('e1-1', 'their D1')], shot: null, uavUntil: 0 } });
  const adopted0 = await state('s');                                   // the spotter page now holds this
  await call('s', [E('enemy', 'their S50'), { t: 'out', team: 'them', spot: null }, E('me', 'D2')]);
  const adopted1 = await state('s');                                   // ... and, once the broadcast arrives, this
  const callMark = adopted1.players.filter((p) => p.spot === 'their S50')[0];
  check('(setup) the room holds the spotter\'s mark, the spoken mark, 5 v 4, me at D2', adopted1.players.length === 2 && !!callMark && adopted1.alive.them === 4 && adopted1.me.spot === 'D2');
  // (a) the page has adopted the callout and then taps: its push carries the mark
  let push = clone(adopted1); push.players.push(spotMark('e2-2', 'their D2'));
  r = await post('s', { state: push }); g = await get('s'); st = g.state;
  check('a push from a page that had the callout keeps it (3 marks, 5 v 4, me at D2); this push IS a heartbeat', r.status === 204 && st.players.length === 3 && st.players.some((p) => p.id === callMark.id) && st.alive.them === 4 && st.me.spot === 'D2' && g.spotterAt > 0, st);
  // (b) the race: the tap happened before the callout reached the page, the push arrives after it
  await call('s', [E('enemy', 'their HOME'), { t: 'out', team: 'them', spot: 'their D1' }]);
  const afterCall = await state('s');
  const stalePic = clone(st); stalePic.players.push(spotMark('e3-3', 'their MT'));
  r = await post('s', { state: stalePic }); st = await state('s');
  const home = st.players.filter((p) => p.spot === 'their HOME')[0], d1 = st.players.filter((p) => p.spot === 'their D1')[0];
  check('a push drawn BEFORE the callout arrived (older updatedAt) does not wipe it: the spoken mark is put back, with the same id', !!home && home.id === afterCall.players.filter((p) => p.spot === 'their HOME')[0].id && home.src === 'call', st.players.map((p) => p.spot));
  check('... the elimination is put back too (X on their D1, 5 v 3), and the spotter\'s own new mark is kept', !!d1 && d1.out === true && st.alive.them === 3 && st.players.some((p) => p.id === 'e3-3') && st.players.length === 5, st);
  // (c) the spotter's Undo button: it restores a picture from before its last tap, and that picture is older than the callouts
  r = await post('s', { state: clone(adopted0) }); st = await state('s');
  check('the spotter\'s Undo (an old picture pushed again) takes back the spotter\'s taps, not what was called out since: 5 v 3, me at D2, the spoken marks and the X are there',
    st.alive.them === 3 && st.me && st.me.spot === 'D2' && st.players.some((p) => p.spot === 'their S50' && p.src === 'call') && st.players.some((p) => p.spot === 'their HOME') &&
    st.players.filter((p) => p.spot === 'their D1')[0].out === true && !st.players.some((p) => p.id === 'e2-2' || p.id === 'e3-3'), st);
  // (d) "New point" on the spotter page builds a fresh state (no updatedAt): everything goes, as before
  r = await post('s', { state: { alive: { us: 5, them: 5 }, point: null, me: null, players: [], shot: null, uavUntil: 0 } }); st = await state('s');
  check('a fresh state with no updatedAt ("New point", or an older page) replaces everything, as in v0.3', st.players.length === 0 && same(st.alive, { us: 5, them: 5 }) && st.me === null);
  r = await undo('s');
  check('... and what was called before it cannot be scratched any more ({"undone": false})', same(JSON.parse(r.text), { undone: false }));
  r = await post('s', { state: { alive: { us: 5, them: 5 }, players: [spotMark('e4-4', 'their S1')], updatedAt: 0 } }); st = await state('s');
  check('... nor brought back by a later push that says "drawn from nothing" (updatedAt 0)', st.players.length === 1 && st.players[0].id === 'e4-4' && st.alive.them === 5, st.players.map((p) => p.spot));
  // (e) updatedAt only ever goes up, so a page can always tell which state it started from
  const revs = [];
  for (let i = 0; i < 6; i++) { await call('s', [E('enemy', 'their S1')]); revs.push((await state('s')).updatedAt); }
  await post('s', { me: { x: 0, y: 0, spot: 'HOME' } }); revs.push((await state('s')).updatedAt);
  await post('s', { state: await state('s') }); revs.push((await state('s')).updatedAt);
  check('state.updatedAt goes up with every change, even several in one millisecond', revs.every((v, i) => i === 0 || v > revs[i - 1]), revs);
  // (f) the glasses' own "I am here" is kept against a stale push as well
  await post('m', { state: { alive: { us: 5, them: 5 }, me: { x: 0, y: 72, spot: 'BASE' }, players: [] } });
  const old = await state('m');
  await post('m', { me: { x: 46, y: 35.5, spot: 'D2' } });
  await post('m', { state: Object.assign(clone(old), { alive: { us: 5, them: 4 } }) }); st = await state('m');
  check('a stale push does not move me back to where the page last saw me', st.me.spot === 'D2' && st.alive.them === 4, st);
  // (g) a side-level guess and an exact spotter mark on the same lane: one enemy, one mark
  await post('g', { state: { alive: { us: 5, them: 5 }, players: [] } });
  await call('g', [E('enemy', 'their S2', { approx: true })]);
  st = await state('g');
  push = clone(st); push.players.push(spotMark('e1-1', 'their S50', { seenAt: Date.now() + 50 }));
  await post('g', { state: push }); st = await state('g');
  check('the spotter marks the enemy exactly where a callout only knew the side: the guess is dropped, one mark stays', st.players.length === 1 && st.players[0].id === 'e1-1', st.players);
  // (h) a room where nothing was posted yet: the glasses go first, the spotter page has never been sent a state (REVIEW's case D)
  await post('d0', { me: { x: 46, y: 35.5, spot: 'D2' } });
  await call('d0', [E('enemy', 'their S50'), { t: 'out', team: 'them', spot: null }]);
  r = await post('d0', { state: { alive: { us: 5, them: 5 }, point: null, me: null, players: [spotMark('e1-1', 'their D1')], shot: null, uavUntil: 0, updatedAt: 0, by: 'pageD', seq: 1 } }); st = await state('d0');
  check('the spotter\'s first push in a room it had no state for (updatedAt 0): me, the spoken mark and the X count are all kept, with its own mark',
    r.status === 204 && st.me && st.me.spot === 'D2' && st.players.some((p) => p.spot === 'their S50' && p.src === 'call') && st.players.some((p) => p.id === 'e1-1') && st.alive.them === 4, st);
  // (i) posts from one page that arrive out of order: the older one is dropped
  st = await state('d0');
  push = clone(st); push.by = 'pageD'; push.seq = 3; push.players.push(spotMark('e3-3', 'their MT'));
  r = await post('d0', { state: push });
  const older = clone(st); older.by = 'pageD'; older.seq = 2; older.players.push(spotMark('e2-2', 'their CAKE'));
  const r6 = await post('d0', { state: older }); st = await state('d0');
  check('the same page\'s post #3 then its post #2 (overtaken on the way): #2 is dropped (204), #3 stands', r.status === 204 && r6.status === 204 && st.players.some((p) => p.id === 'e3-3') && !st.players.some((p) => p.id === 'e2-2'), st.players.map((p) => p.id));
  const again2 = clone(st); again2.by = 'pageD'; again2.seq = 3;
  await post('d0', { state: Object.assign(again2, { alive: { us: 1, them: 1 } }) }); st = await state('d0');
  check('... the same number twice (a post sent again): taken once', st.alive.them === 4, st.alive);
  const other = clone(st); other.by = 'pageE'; other.seq = 1; other.players.push(spotMark('e9-9', 'their CAKE'));
  await post('d0', { state: other }); st = await state('d0');
  check('... another page\'s post #1 is its own business: taken', st.players.some((p) => p.id === 'e9-9'), st.players.map((p) => p.id));
  // (j) "New point" on the spotter page, then its next tap before the echo came back (it says "drawn at the moment I pressed")
  await post('np', { state: { alive: { us: 5, them: 5 }, me: { x: 46, y: 35.5, spot: 'D2' }, players: [spotMark('e1-1', 'their D1')], by: 'pageN', seq: 1 } });
  await call('np', [E('enemy', 'their S50'), { t: 'out', team: 'them', spot: null }]);
  const pressedAt = Date.now();
  await post('np', { state: { alive: { us: 5, them: 5 }, point: null, me: { x: 0, y: 72, spot: 'BASE' }, players: [], shot: null, uavUntil: 0, by: 'pageN', seq: 2 } });
  await call('np', [E('enemy', 'their HOME')]);
  r = await post('np', { state: { alive: { us: 5, them: 5 }, point: null, me: { x: 0, y: 72, spot: 'BASE' }, players: [spotMark('e2-2', 'their D2')], shot: null, uavUntil: 0, updatedAt: pressedAt, by: 'pageN', seq: 3 } });
  st = await state('np');
  check('the spotter\'s New point, then its next tap before the echo: the last point\'s callout does not come back, the one said after the new point is kept',
    !st.players.some((p) => p.spot === 'their S50') && st.players.some((p) => p.spot === 'their HOME' && p.src === 'call') && st.players.some((p) => p.id === 'e2-2') && st.alive.them === 5, st);
  const late = { state: { alive: { us: 5, them: 5 }, me: { x: 46, y: 35.5, spot: 'D2' }, players: [spotMark('e1-1', 'their D1')], by: 'pageN', seq: 2 } };
  await post('np', late); st = await state('np');
  check('... and if the New point post itself arrives late (after that tap), it is dropped as overtaken', st.players.some((p) => p.id === 'e2-2') && st.players.some((p) => p.spot === 'their HOME'), st.players.map((p) => p.spot));
  // (k) a picture older than anything the server can replay does not move the glasses' player
  await post('k', { state: { alive: { us: 5, them: 5 }, me: { x: 0, y: 72, spot: 'BASE' }, players: [] } });
  const oldK = await state('k');
  await post('k', { me: { x: 46, y: 35.5, spot: 'D2' } });
  await post('k', { state: { alive: { us: 5, them: 5 }, me: { x: 0, y: 72, spot: 'BASE' }, players: [] } });    // a hard reset: the log is emptied
  await post('k', { me: { x: 40, y: 55.5, spot: 'D1' } });
  await post('k', { state: Object.assign(clone(oldK), { me: { x: 0, y: 72, spot: 'BASE' } }) }); st = await state('k');
  check('a push older than the server\'s memory keeps the glasses\' last "I am here" (D1), not the page\'s copy', st.me && st.me.spot === 'D1', st.me);

  section('"Jarvis, scratch that" (POST {call: {undo: true}})');
  r = await undo('u');
  check('nothing to undo: 200 {"undone": false}, the room untouched', r.status === 200 && same(JSON.parse(r.text), { undone: false }) && (await state('u')) === null);
  await post('u', { state: { alive: { us: 5, them: 5 }, me: null, players: [spotMark('e1-1', 'their D1', { seenAt: Date.now() - 4000 })], shot: null } });
  const u0 = await state('u');
  await call('u', [E('shot', 'their D1'), E('enemy', 'their S50'), { t: 'out', team: 'them', spot: null }, E('me', 'D2')]);
  const u1 = await state('u');
  r = await undo('u'); st = await state('u');
  check('undo right after a callout: 200 {"undone": true}', r.status === 200 && same(JSON.parse(r.text), { undone: true }));
  check('... everything it did is taken back: the new mark, the refreshed mark, the shot, the count, me', st.players.length === 1 && st.players[0].seenAt === u0.players[0].seenAt && st.players[0].src === 'spot' && same(st.alive, { us: 5, them: 5 }) && st.me === null && st.shot === null, st);
  check('... and the room\'s number still went up (it is a change like any other)', st.updatedAt > u1.updatedAt);
  r = await undo('u');
  check('a second undo has nothing left: {"undone": false}', same(JSON.parse(r.text), { undone: false }));
  await call('u', [E('enemy', 'their S50')]); await call('u', [E('enemy', 'their HOME')]); await call('u', [{ t: 'out', team: 'us', spot: null }]);
  r = await undo('u'); st = await state('u');
  check('three callouts, one undo: only the last is taken back', st.players.length === 3 && st.alive.us === 5);
  await undo('u'); st = await state('u');
  check('... a second undo takes back the one before', st.players.length === 2 && st.players.some((p) => p.spot === 'their S50'));
  // a page that still holds the mark pushes after the undo: the mark must not come back
  await call('u', [E('enemy', 'their MT')]);
  const held = await state('u');
  await undo('u');
  await post('u', { state: Object.assign(clone(held), { alive: { us: 4, them: 5 } }) }); st = await state('u');
  check('a page that had not yet seen the undo pushes its picture: the scratched mark stays scratched', !st.players.some((p) => p.spot === 'their MT') && st.alive.us === 4, st.players.map((p) => p.spot));
  // a page drawn before BOTH the callout and its undo: the callout is replayed and taken back again
  const beforeBoth = await state('u');
  await call('u', [E('enemy', 'their DC')]); await undo('u');
  await post('u', { state: Object.assign(clone(beforeBoth), { alive: { us: 3, them: 5 } }) }); st = await state('u');
  check('a page drawn before a callout AND its undo pushes: the callout stays scratched', !st.players.some((p) => p.spot === 'their DC') && st.alive.us === 3, st.players.map((p) => p.spot));
  // undo after the spotter changed things
  await call('u', [E('enemy', 'their CAKE'), { t: 'out', team: 'them', spot: null }]);
  push = await state('u'); push.players.push(spotMark('e9-9', 'their TREE')); push.alive.us = 3;
  await post('u', { state: push });
  r = await undo('u'); st = await state('u');
  check('undo after the spotter has tapped since: the spotter\'s mark and count stay, the callout goes', same(JSON.parse(r.text), { undone: true }) && st.players.some((p) => p.id === 'e9-9') && !st.players.some((p) => p.spot === 'their CAKE') && same(st.alive, { us: 3, them: 5 }), st);

  section('"Jarvis, new point" (POST {call: {newPoint: true, lengthSec?, events?}})');
  await post('n', { state: { alive: { us: 5, them: 3 }, point: { startedAt: Date.now() - 90000, lengthSec: 180 }, me: { x: 46, y: 35.5, spot: 'D2' }, uavUntil: Date.now() + 5000,
    players: [spotMark('e1-1', 'their D1'), { id: 't1-2', team: 'us', x: -51.4, y: 25, spot: 'S1', seenAt: Date.now() }], shot: { id: 'e1-1', at: Date.now() } } });
  await call('n', [E('enemy', 'their S50')]);
  const oldPoint = await state('n'); g = await get('n'); const nBeat = g.spotterAt;
  await sleep(20);
  r = await post('n', { call: { newPoint: true } }); g = await get('n'); st = g.state;
  check('new point: 204; no marks, no shot, no sweep, no count, no clock', r.status === 204 && st.players.length === 0 && st.shot === null && st.uavUntil === 0 && st.alive === undefined && st.point === null, st);
  check('... the glasses\' player, who had been placed, is back on his base', same(st.me, { x: 0, y: 72, spot: 'BASE' }), st.me);
  check('... and it is not a spotter heartbeat', g.spotterAt === nBeat && nBeat > 0, [nBeat, g.spotterAt]);
  r = await undo('n');
  check('"scratch that" after a new point does not reach back into the last point', same(JSON.parse(r.text), { undone: false }) && (await state('n')).players.length === 0);
  r = await post('n', { state: Object.assign(clone(oldPoint), { alive: { us: 5, them: 2 } }) }); st = await state('n');
  check('a page that had not yet seen the new point pushes last point\'s picture: the room stays wiped', st.players.length === 0 && st.alive === undefined && st.shot === null, st);
  push = await state('n'); push.players.push(spotMark('e5-5', 'their HOME')); push.alive = { us: 5, them: 5 };
  await post('n', { state: push }); st = await state('n');
  check('a page that HAS seen it carries on as usual', st.players.length === 1 && same(st.alive, { us: 5, them: 5 }));
  t0 = Date.now(); r = await post('n', { call: { newPoint: true, lengthSec: 180, events: [{ t: 'count', us: 4, them: 4 }, E('me', 'D1')] } }); t1 = Date.now(); st = await state('n');
  check('new point with a length and a count: the clock starts now on the server clock, the count is set after the wipe',
    r.status === 204 && st.players.length === 0 && st.point && st.point.lengthSec === 180 && st.point.startedAt >= t0 - 5 && st.point.startedAt <= t1 + 5 && same(st.alive, { us: 4, them: 4 }) && st.me.spot === 'D1', st);
  r = await undo('n'); st = await state('n');
  check('... the count that came with it can be scratched; the new point itself stays', same(JSON.parse(r.text), { undone: true }) && st.alive === undefined && st.point && st.players.length === 0, st);
  for (const len of ['x', 5, 99999, -180, null]) { await post('n', { call: { newPoint: true, lengthSec: len } }); if ((await state('n')).point !== null) bad.push('lengthSec ' + len); }
  check('a junk length starts no clock', bad.length === 0, bad);
  r = await post('n2', { call: { newPoint: true } }); st = await state('n2');
  check('new point in a room nobody has used: an empty game, nobody placed', r.status === 204 && st.players.length === 0 && st.me === undefined, st);
  await request('POST', '/layout?room=n3', { layout: CUSTOM });
  await post('n3', { me: { x: 1, y: 2, spot: 'TOWER' } }); await post('n3', { call: { newPoint: true } }); st = await state('n3');
  check('the base is the base of the room\'s own field', same(st.me, { x: 0, y: 67, spot: 'BASE' }), st.me);

  section('a 5 v 5 game: two at one bunker are two marks (server.js unchanged: callouts.js does it)');
  r = await call('dd', [E('enemy', 'their D2'), E('enemy', 'their D2')]);
  st = await state('dd');
  const dd = st ? st.players.filter((p) => p.spot === 'their D2') : [];
  check('"two on D2" (the same event twice in one post): two marks at their D2, two ids', r.status === 204 && dd.length === 2 && dd[0].id !== dd[1].id, st);
  await sleep(5);
  await call('dd', [E('enemy', 'their D2')]);
  st = await state('dd');
  const dd2 = st.players.filter((p) => p.spot === 'their D2').sort((a, b) => b.seenAt - a.seenAt);
  check('a later "one on D2" refreshes one of them, the other is left to age (still two marks)', dd2.length === 2 && dd2[0].seenAt > dd2[1].seenAt, dd2);
  push = clone(st); push.players.push(spotMark('e5-5', 'their HOME'));
  r = await post('dd', { state: push }); st = await state('dd');
  check('a spotter push keeps both (settle never merges two marks at one bunker)', st.players.filter((p) => p.spot === 'their D2').length === 2 && st.players.length === 3, st.players);
  await call('dd', [E('enemy', 'their D3'), E('enemy', 'their D3'), E('enemy', 'their D3')]);
  r = await undo('dd'); st = await state('dd');
  check('"three on D3", then "scratch that": all three come off, nothing else changes', st.players.length === 3 && !st.players.some((p) => p.spot === 'their D3'), st.players);
  await post('ds', { state: { alive: { us: 5, them: 5 }, me: null, players: [spotMark('e1-1', 'their S50', { seenAt: Date.now() - 3000 })], shot: null } });
  await call('ds', [E('enemy', 'their S50'), E('enemy', 'their S2', { approx: true })]);
  st = await state('ds');
  const beside = st.players.filter((p) => p.approx === true)[0];
  check('"two in the snake" beside a marked player: he is refreshed, the second is a guess that names him (beside)', st.players.length === 2 && !!beside && same(beside.beside, ['e1-1']), st.players);
  push = clone(st); push.players.forEach((p) => { if (p.id === 'e1-1') { p.seenAt = Date.now() + 50; p.src = 'spot'; } });
  await post('ds', { state: push }); st = await state('ds');
  check('... the spotter seeing him again (a newer exact mark) does NOT take the guess away', st.players.length === 2 && st.players.some((p) => p.approx === true), st.players);
  push = clone(st); push.players.push(spotMark('e2-2', 'their S1', { seenAt: Date.now() + 100 }));
  await post('ds', { state: push }); st = await state('ds');
  check('... a new exact mark on the snake does (the guess was that player)', st.players.length === 2 && !st.players.some((p) => p.approx === true), st.players);

  section('REVIEW\'s server fixes, kept');
  r = await request('GET', '/time'); m = JSON.parse(r.text || '{}');
  check('GET /time answers {serverNow} on the server clock', r.status === 200 && Math.abs(m.serverNow - Date.now()) < 100 && Object.keys(m).length === 1, r.text);
  const now40 = Date.now(), many = [];
  for (let i = 1; i <= 40; i++) many.push({ id: 'old' + i, team: 'them', x: -50 + i, y: -40, seenAt: now40 - 120000 });
  many.push(spotMark('NEW', 'their D1'));
  await post('r40', { state: { alive: { us: 5, them: 5 }, players: many } }); st = await state('r40');
  check('of more than 40 marks the newest 40 are kept (the new sighting is among them)', st.players.length === 40 && st.players.some((p) => p.id === 'NEW') && !st.players.some((p) => p.id === 'old1'), st.players.length);
  await post('pos', { state: { alive: { us: 5, them: 5 }, players: [{ id: 'nul', team: 'them', x: null, y: null, seenAt: Date.now() }, { id: 'big', team: 'them', x: 1e308, y: 0, seenAt: Date.now() },
    { id: 'str', team: 'them', x: '5', y: '6', seenAt: Date.now() }, { id: 'far', team: 'them', x: 1001, y: 0, seenAt: Date.now() }, null, 5, { id: 'ok', team: 'them', x: 40, y: -55.5, spot: 'their D1 ' + 'x'.repeat(40), seenAt: Date.now() }] } });
  st = await state('pos');
  check('marks without a real position within 1000 ft are dropped; a long name is cut to 24 characters', st.players.length === 1 && st.players[0].id === 'ok' && st.players[0].spot.length === 24, st.players);
  r = await post('pos', { me: { x: null, y: 3 } }); const r7 = await post('pos', { me: { x: 1e308, y: 3 } }); const r8 = await post('pos', { me: { x: '1', y: '2' } });
  check('a {me} without a real position is refused (400), never "0, 0"', r.status === 400 && r7.status === 400 && r8.status === 400 && (await state('pos')).me === undefined, [r.status, r7.status, r8.status]);
  r = await post('pos', { state: [] }); const r9 = await post('pos', { state: { players: [], point: 5 } }); const r10 = await post('pos', { state: { players: [], shot: 'x' } });
  check('a state that is a list, or has a point or shot that is not an object: 400', r.status === 400 && r9.status === 400 && r10.status === 400, [r.status, r9.status, r10.status]);
  r = await request('POST', '/layout?room=lay', { layout: { name: 'my field', pieces: [{ type: 'can', x: 0, y: 50 }] } }); m = JSON.parse(r.text || '{}');
  const onDisk = (disk() || {}).lay;
  check('POST /layout answers 200 {savedAt}, and the layout is on disk at once', r.status === 200 && typeof m.savedAt === 'number' && Math.abs(m.savedAt - Date.now()) < 500 && !!onDisk && onDisk.layout && onDisk.layout.savedAt === m.savedAt, [r.status, r.text, !!onDisk]);
  const savedAt = m.savedAt;
  r = await request('POST', '/layout?room=lay', { layout: { name: 'old copy', pieces: [], savedAt: savedAt - 60000 }, restore: true });
  const lay1 = JSON.parse((await request('GET', '/layout?room=lay')).text).layout;
  check('a phone putting back an OLDER copy ({restore: true}) is refused with 409; the current field stays', r.status === 409 && lay1.name === 'my field', [r.status, lay1.name]);
  r = await request('POST', '/layout?room=lay2', { layout: { name: 'kept copy', pieces: [], savedAt: 12345 }, restore: true }); m = JSON.parse(r.text || '{}');
  check('a phone putting back a field the server forgot: taken, and it keeps its own date', r.status === 200 && m.savedAt === 12345, r.text);
  r = await request('POST', '/layout?room=lay', { layout: { name: 'no pieces' } }); const r11 = await request('POST', '/layout?room=lay', { layout: 5 });
  check('a layout without a list of pieces: 400', r.status === 400 && r11.status === 400);
  r = await request('GET', '/state?room=nobody-here'); m = JSON.parse(r.text);
  check('reading a room that does not exist answers like an empty room', r.status === 200 && m.state === null && m.spotterAt === 0 && m.leadId === null && m.leadMic === null, m);

  section('what is stored survives a restart');
  await call('keep', [E('enemy', 'their S50', { pinned: true }), { t: 'count', us: 3, them: 2 }]);
  await post('keep', { me: { x: 46, y: 35.5, spot: 'D2' } });
  const kept = await state('keep');
  await stopServer();                                                   // SIGTERM: what is pending is written before it exits
  const d = disk() || {};
  check('the room, with the spoken mark, is on disk at once when the server is told to stop (no 1.5 s wait)', d.keep && same(d.keep.state, kept), Object.keys(d));
  await startServer();
  st = await state('keep');
  check('after a restart the room is as it was', same(st, kept));
  r = await call('keep', [E('enemy', 'their D1')]); st = await state('keep');
  check('... and callouts carry on (the number keeps going up)', r.status === 204 && st.players.length === 2 && st.updatedAt > kept.updatedAt);
  r = await undo('keep'); st = await state('keep');
  check('... undo works again after the restart', same(JSON.parse(r.text), { undone: true }) && st.players.length === 1);
  await post('keep', { state: Object.assign(clone(kept), { updatedAt: kept.updatedAt - 1, me: { x: 0, y: 72, spot: 'BASE' } }) }); st = await state('keep');
  check('... a picture drawn before the restart cannot move the glasses\' player (the server cannot replay what it forgot)', st.me && st.me.spot === 'D2', st.me);
  check('... and the room has no talker after a restart (leads are not saved)', (await get('keep')).leadId === null);

  section('a full server: at most 200 rooms');
  const open = [];
  for (let i = 0; i < 200; i++) open.push(listen('full' + i));
  await waitFor(() => open.every((o) => o.got.length > 0), 8000);
  r = await post('full-new', { state: { players: [] } });
  const r12 = await request('GET', '/state?room=full-new2');
  const ev = await new Promise((resolve) => { const q = http.get({ host: '127.0.0.1', port: PORT, path: '/events?room=full-new3', agent: false }, (res) => { resolve(res.statusCode); res.destroy(); }); q.on('error', () => resolve(0)); });
  const r13 = await lead('full-new4', 'hud1', true);
  check('200 rooms in use (each with a live page): a new room is refused with 503 (state, live link, lead); reading still works (200)', r.status === 503 && ev === 503 && r13.status === 503 && r12.status === 200, [r.status, ev, r13.status, r12.status]);
  r = await post('full7', { state: { players: [] } });
  check('... a room that is in use still works', r.status === 204, r.status);
  open.forEach((o) => o.close());
  await sleep(300);
  r = await post('full-new', { state: { players: [] } });
  check('... and once pages leave, room is made again (the least recently used room is forgotten)', r.status === 204, r.status);

  ears.close();
  await stopServer();
}

main().catch((e) => { fail++; console.log('FAIL  the test run itself stopped: ' + (e && e.stack || e)); return stopServer(); }).then(() => {
  for (const f of ['rooms.json', 'rooms.json.tmp', 'rooms.json.end']) { try { fs.unlinkSync(path.join(TMP, f)); } catch (_) { /* not there */ } }
  try { fs.rmdirSync(TMP); } catch (_) { /* a temp folder */ }
  console.log('\nTOTAL ' + pass + ' / ' + (pass + fail) + (fail ? '   (' + fail + ' FAILED)' : ''));
  process.exit(fail ? 1 : 0);
});
