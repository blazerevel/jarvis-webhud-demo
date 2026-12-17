// REPRO 8: nothing on the server is bounded: rooms, the saved file, or what is queued for a client that stopped reading.
//   node tests/repro_08_unbounded_growth.js          (about a minute)
//  a) any request with a new ?room= name makes a room that is never removed (server.js line 19-23), GET requests included
//  b) every room's last state (up to 128 KB each) is kept for good, and the whole file is rewritten after any change (line 32-38)
//  c) a client that stops reading is never dropped: every broadcast is queued for it in memory (line 53 ignores write()'s result)
'use strict';
const L = require('./reprolib');
const fs = require('fs');
const net = require('net');
const rss = (pid) => Number((fs.readFileSync('/proc/' + pid + '/status', 'utf8').match(/VmRSS:\s+(\d+)/) || [0, 0])[1]) / 1024;
async function gets(port, n, name) { for (let i = 0; i < n; i += 50) await Promise.all(Array.from({ length: 50 }, (_, k) => L.req(port, 'GET', '/state?room=' + name(i + k)))); }
(async () => {
  // a) the same number of GETs, to one room and to new rooms, each on a fresh server: the difference is what the rooms cost
  const N = 30000, grew = {};
  for (const kind of ['one room', 'new rooms']) {
    const s = await L.startServer(); const m0 = rss(s.proc.pid);
    await gets(s.port, N, kind === 'one room' ? () => 'same' : (i) => 'scan' + i);
    grew[kind] = rss(s.proc.pid) - m0; await L.stopServer(s);
  }
  L.check('a) ' + N + ' GET /state?room=<new name> cost no more memory than ' + N + ' GETs of one room', grew['new rooms'] - grew['one room'] < 5,
    { 'one room': '+' + grew['one room'].toFixed(0) + ' MB', 'new rooms': '+' + grew['new rooms'].toFixed(0) + ' MB' });

  // b) the saved file
  const srv = await L.startServer(); const pid = srv.proc.pid;
  for (let i = 0; i < 300; i++) await L.req(srv.port, 'POST', '/state?room=big' + i, { state: { players: [], note: 'x'.repeat(120000) } });
  for (let i = 0; i < 300; i++) await L.req(srv.port, 'POST', '/state?room=fill' + i, { state: { players: [], note: 'x'.repeat(30000) } });
  await L.sleep(3000);
  let size = 0, kept = 0;
  try { size = fs.statSync(srv.data).size / 1e6; kept = Object.keys(JSON.parse(fs.readFileSync(srv.data, 'utf8'))).length; } catch (_) {}
  L.check('b) 600 rooms each posted one large state: the server keeps a bounded number of rooms and a bounded file', kept <= 200 && size < 8, { roomsKept: kept, file: size.toFixed(1) + ' MB' });

  // c) a client that never reads, while 1,600 states of 30 KB are broadcast to its room (48 MB)
  let got = 0, closed = false;
  const stuck = net.connect(srv.port, '127.0.0.1', () => { stuck.write('GET /events?room=slow HTTP/1.1\r\nHost: x\r\n\r\n'); stuck.pause(); });
  stuck.on('data', (c) => { got += c.length; }); stuck.on('close', () => { closed = true; }); stuck.on('error', () => { closed = true; });
  await L.sleep(300); const m2 = rss(pid);
  for (let i = 0; i < 1600; i++) await L.req(srv.port, 'POST', '/state?room=slow', { state: { players: [], note: 'x'.repeat(30000) } });
  const m3 = rss(pid);
  stuck.resume(); await L.sleep(2500);
  L.check('c) a client that stopped reading is dropped, not queued for without end', closed && got < 8e6,
    { serverMemoryWhileItWasStuck: '+' + (m3 - m2).toFixed(0) + ' MB', queuedAndDeliveredWhenItReadAgain: (got / 1e6).toFixed(1) + ' MB', droppedByServer: closed });
  stuck.destroy(); await L.stopServer(srv); L.done();
})();
