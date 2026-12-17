// REPRO 6: once a room holds 40 marks, every NEW sighting is thrown away and the 40 oldest are kept.
//   node tests/repro_06_newest_marks_dropped.js
// server.js line 48: st.players.slice(0, 40). The spotter page appends new marks at the END of st.players and never
// removes old ones (only "Clear markers" / "New point" do), so after 40 marks in a room the server drops each new one;
// the spotter sees the mark appear and vanish when the echo comes back, and the lens never gets it.
'use strict';
const L = require('./reprolib');
(async () => {
  const srv = await L.startServer();
  const now = Date.now(), players = [];
  for (let i = 1; i <= 40; i++) players.push({ id: 'old' + i, team: 'them', x: -50 + i, y: -40, seenAt: now - 120000 });   // two minutes old: long gone from the lens
  players.push({ id: 'NEW', team: 'them', x: 41, y: -54.5, spot: 'their D1', seenAt: now });                               // the sighting that matters
  const st = await L.req(srv.port, 'POST', '/state?room=r6', { sentAt: now, state: { alive: { us: 5, them: 5 }, players } });
  const got = (await L.req(srv.port, 'GET', '/state?room=r6')).json.state.players;
  L.check('41 marks posted (40 stale + 1 new): the new sighting is among the marks the server keeps', got.some((p) => p.id === 'NEW'),
    { status: st.status, kept: got.length, first: got[0].id, last: got[got.length - 1].id });
  await L.stopServer(srv); L.done();
})();
