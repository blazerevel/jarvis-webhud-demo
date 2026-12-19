// v0.7.6: a callout sent twice (the post got there, its answer was lost on a weak link, the glasses retried) is taken once.
//   node tests/test_dedupe_v076.js
'use strict';
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hud076-'));
let pass = 0, fail = 0;
const check = (name, ok, info) => { if (ok) pass++; else fail++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || info === undefined ? '' : '  ' + JSON.stringify(info))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function freePort() { return new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
function req(port, method, u, body) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: u, agent: false, headers: { 'content-type': 'application/json' } }, (s) => {
      let t = ''; s.on('data', (c) => (t += c)); s.on('end', () => { let j = null; try { j = JSON.parse(t); } catch (_) {} res({ status: s.statusCode, text: t, json: j }); });
    });
    r.on('error', rej); r.end(body == null ? undefined : body);
  });
}
(async () => {
  const port = await freePort(), data = path.join(tmp, 'rooms.json');
  const p = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: Object.assign({}, process.env, { PORT: String(port), HUD_DATA: data, ASR: 'off', HUD_KEY: '' }), stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { await req(port, 'GET', '/time'); break; } catch (_) { await sleep(50); } }
  const rev = async () => (await req(port, 'GET', '/state?room=maui')).json.state;
  const lines = () => { try { return fs.readFileSync(path.join(tmp, 'callouts.jsonl'), 'utf8').split('\n').filter(Boolean).length; } catch (_) { return 0; } };
  const call = (cid, extra) => JSON.stringify({ sentAt: Date.now(), call: Object.assign({ at: Date.now(), events: [{ t: 'enemy', spot: 'their S1' }] }, cid ? { cid } : {}, extra || {}) });

  let a = await req(port, 'POST', '/state?room=maui', call('s1.1'));
  check('first post of a callout is taken', a.status === 204, a);
  const r1 = (await rev()).updatedAt, n1 = lines();
  a = await req(port, 'POST', '/state?room=maui', call('s1.1'));
  check('the same callout sent again is answered 204', a.status === 204, a);
  const r2 = (await rev()).updatedAt;
  check('... and changes nothing (state not stamped again)', r2 === r1, { r1, r2 });
  check('... and is not logged twice', n1 === 1 && lines() === n1, { n1, now: lines() });
  a = await req(port, 'POST', '/state?room=maui', call('s1.2'));
  check('a new callout (new id) is taken', a.status === 204 && (await rev()).updatedAt > r2);
  const r3 = (await rev()).updatedAt;
  a = await req(port, 'POST', '/state?room=maui', call(null));
  check('an older page with no id is taken as before', a.status === 204 && (await rev()).updatedAt > r3);
  const r4 = (await rev()).updatedAt;
  a = await req(port, 'POST', '/state?room=sunol', call('s1.2'));
  check('ids are per room (same id in another room is taken)', a.status === 204);
  a = await req(port, 'POST', '/state?room=maui', call('../../etc'));
  check('a junk id is ignored, the callout still taken', a.status === 204 && (await rev()).updatedAt > r4);
  const r5 = (await rev()).updatedAt;
  a = await req(port, 'POST', '/state?room=maui', JSON.stringify({ sentAt: Date.now(), call: { at: Date.now(), newPoint: true, events: [], cid: 'np.9' } }));
  const r6 = (await rev()).updatedAt;
  a = await req(port, 'POST', '/state?room=maui', JSON.stringify({ sentAt: Date.now(), call: { at: Date.now(), newPoint: true, events: [], cid: 'np.9' } }));
  check('a new point sent twice wipes once', r6 > r5 && (await rev()).updatedAt === r6);
  // the glasses side: hud.html puts a cid on every call and keeps it on a retry
  const hud = fs.readFileSync(path.join(ROOT, 'public', 'hud.html'), 'utf8');
  check('hud.html stamps a cid on each call in post()', /body\.call\.cid = CID_SID/.test(hud));
  check('hud.html retries resend the same body (cid kept)', /b = JSON\.stringify\(it\.body\)/.test(hud));
  p.kill('SIGKILL');
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
