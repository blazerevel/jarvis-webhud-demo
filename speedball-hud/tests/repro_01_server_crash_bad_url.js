// REPRO 1: one malformed request line kills the team server (and with it every lens' link).
//   node tests/repro_01_server_crash_bad_url.js
// server.js line 65: new URL(req.url, 'http://localhost') throws "Invalid URL" for request targets such as
// "//", "//?x", "/\\", "//x:99999/" and nothing catches it, so the process exits.
'use strict';
const L = require('./reprolib');
(async () => {
  for (const target of ['//', '//?rsd', '/\\\\', '//x:99999/', '//a|b']) {
    const srv = await L.startServer();
    const before = await L.req(srv.port, 'GET', '/state?room=r1');
    const answer = await L.raw(srv.port, 'GET ' + target + ' HTTP/1.1\r\nHost: x\r\n\r\n', 500);
    await L.sleep(200);
    let after = null; try { after = (await L.req(srv.port, 'GET', '/state?room=r1')).status; } catch (e) { after = e.code; }
    L.check('GET ' + target + ' : the server answers it and is still up afterwards', before.status === 200 && after === 200 && !srv.exit,
      { answer: answer.split('\r\n')[0] || '(connection dropped)', after, exit: srv.exit, err: (srv.stderr.match(/TypeError[^\n]*/) || [''])[0] });
    await L.stopServer(srv);
  }
  L.done();
})();
