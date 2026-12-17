// Helpers for the reviewer's Node repro scripts (tests/repro_*.js). No dependencies.
// Starts the real server.js on HUD_TEST_PORT (default 3144) with a throw-away data file.
'use strict';
const { spawn } = require('child_process');
const net = require('net');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.dirname(__dirname);
const PORT = Number(process.env.HUD_TEST_PORT) || 3144;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const live = new Set();
function portOpen(port) { return new Promise((ok) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); }); }
async function startServer(opts) {
  opts = opts || {};
  const port = opts.port || PORT;
  for (let i = 0; i < 60 && await portOpen(port); i++) await sleep(50);            // the last test server may still be closing
  if (await portOpen(port)) throw new Error('port ' + port + ' is already in use: another server is running there');
  const data = opts.data || path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hud-repro-')), 'rooms.json');
  const proc = spawn('node', [path.join(ROOT, 'server.js')], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(port), HUD_DATA: data }), stdio: ['ignore', 'pipe', 'pipe'] });
  const srv = { proc, data, port, stderr: '', exit: null };
  live.add(srv);
  proc.stderr.on('data', (c) => { srv.stderr += c; });
  proc.stdout.on('data', () => {});
  proc.on('exit', (code, sig) => { srv.exit = { code, sig }; live.delete(srv); });
  for (let i = 0; i < 100; i++) {
    if (srv.exit) throw new Error('server exited at start: ' + srv.stderr);
    if (await portOpen(port)) return srv;
    await sleep(50);
  }
  throw new Error('server did not start on port ' + port);
}
// Whatever happens to the script, no test server is left running.
process.on('exit', () => live.forEach((s) => { try { s.proc.kill(); } catch (_) {} }));
process.on('uncaughtException', (e) => { console.error(e); process.exit(2); });
process.on('unhandledRejection', (e) => { console.error(e); process.exit(2); });
async function stopServer(srv) { if (srv && !srv.exit) { srv.proc.kill(); for (let i = 0; i < 100 && !srv.exit; i++) await sleep(20); } }

// One raw HTTP exchange; resolves with whatever came back (may be '').
function raw(port, text, waitMs) {
  return new Promise((resolve) => {
    let out = ''; const s = net.connect(port, '127.0.0.1', () => s.write(text));
    s.on('data', (c) => { out += c; }); s.on('error', () => resolve(out)); s.on('close', () => resolve(out));
    setTimeout(() => { s.destroy(); resolve(out); }, waitMs || 400);
  });
}
function req(port, method, pathq, body, headers) {
  return new Promise((resolve) => {
    const data = body == null ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, method, path: pathq, agent: false, headers: Object.assign(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}, headers || {}) }, (res) => {
      let out = ''; res.on('data', (c) => { out += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(out); } catch (_) {} resolve({ status: res.statusCode, text: out, json, headers: res.headers }); });
    });
    r.on('error', (e) => resolve({ status: 0, error: e.code || String(e), text: '', json: null, headers: {} })); if (data) r.write(data); r.end();
  });
}
const results = [];
function check(name, ok, detail) { results.push(ok); console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail !== undefined && detail !== '' ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300) : '')); }
function done() { const bad = results.filter((r) => !r).length; console.log('\n' + (results.length - bad) + ' / ' + results.length + ' passed' + (bad ? '   (a FAIL here is the bug this script demonstrates)' : '')); process.exitCode = bad ? 1 : 0; }

module.exports = { ROOT, PORT, sleep, startServer, stopServer, raw, req, check, done };
