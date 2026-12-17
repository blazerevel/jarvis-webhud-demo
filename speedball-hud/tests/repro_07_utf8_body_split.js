// REPRO 7 (minor): a posted body is decoded chunk by chunk, so a non-ASCII character that straddles two TCP chunks is destroyed.
//   node tests/repro_07_utf8_body_split.js
// server.js line 60: body += c  (c is a Buffer: each chunk is decoded on its own). The template layout's own name contains "·".
'use strict';
const L = require('./reprolib');
const net = require('net');
(async () => {
  const srv = await L.startServer();
  const body = Buffer.from(JSON.stringify({ layout: { name: 'Maui · Olowalu', width: 120, length: 150, pieces: [] } }), 'utf8');
  const cut = body.indexOf(0xC2) + 1;                               // between the two bytes of "·"
  await new Promise((resolve) => {
    const s = net.connect(srv.port, '127.0.0.1', () => {
      s.write('POST /layout?room=r7 HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ' + body.length + '\r\nConnection: close\r\n\r\n');
      s.write(body.subarray(0, cut)); setTimeout(() => s.write(body.subarray(cut)), 150);
    });
    s.on('data', () => {}); s.on('close', resolve); s.on('error', resolve);
  });
  const name = ((await L.req(srv.port, 'GET', '/layout?room=r7')).json.layout || {}).name;
  L.check('a layout name sent in two TCP chunks is stored as sent', name === 'Maui · Olowalu', { stored: name });
  await L.stopServer(srv); L.done();
})();
