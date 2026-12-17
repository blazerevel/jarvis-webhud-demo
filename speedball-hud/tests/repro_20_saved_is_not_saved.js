// REPRO 20: what the server calls saved is not on disk yet, and during a busy game it never gets there.
//   node tests/repro_20_saved_is_not_saved.js
// server.js line 32-38: every change restarts one 1.5 s timer and only then is the file written (and it is written in place).
//  a) the editor is told "saved" at once; a restart within 1.5 s (a deploy, the host putting the app to sleep) loses the layout
//  b) while changes keep coming less than 1.5 s apart (a spotter tapping through a point) the timer never fires: nothing is
//     written at all, neither the game nor a layout saved meanwhile, so a crash in a game goes back to before the game
'use strict';
const L = require('./reprolib');
const fs = require('fs');
(async () => {
  // a)
  let srv = await L.startServer(); const data = srv.data;
  const st = await L.req(srv.port, 'POST', '/layout?room=r20', { layout: { name: 'my field', width: 120, length: 150, pieces: [{ type: 'can', x: 0, y: 50 }] } });
  await L.sleep(300); await L.stopServer(srv);                                   // an ordinary restart (SIGTERM) 0.3 s after "saved"
  srv = await L.startServer({ data });
  const back = (await L.req(srv.port, 'GET', '/layout?room=r20')).json.layout;
  L.check('a) layout saved (POST ' + st.status + '), server restarted 0.3 s later: the layout is still there', !!back && back.name === 'my field', { layoutAfterRestart: back && back.name });

  // b) a spotter taps every 0.5 s for 6 s, and a layout is saved in the middle; then the process dies (kill -9)
  for (let i = 0; i < 12; i++) {
    await L.req(srv.port, 'POST', '/state?room=r20b', { state: { alive: { us: 5, them: 5 - (i % 3) }, players: [] } });
    if (i === 4) await L.req(srv.port, 'POST', '/layout?room=r20b', { layout: { name: 'saved in a game', pieces: [] } });
    await L.sleep(500);
  }
  srv.proc.kill('SIGKILL'); await L.sleep(300);
  let onDisk = {}; try { onDisk = JSON.parse(fs.readFileSync(data, 'utf8')); } catch (_) {}
  const r = onDisk.r20b || {};
  L.check('b) 6 s of taps 0.5 s apart with a layout saved in the middle, then a crash: both are on disk', !!r.state && !!r.layout, { gameOnDisk: !!r.state, layoutOnDisk: !!r.layout });
  L.done();
})();
