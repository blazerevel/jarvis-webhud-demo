// End to end with a real server (v0.6 camera glance): the glasses page, drawn in the lens harness fake DOM, talks to a
// REAL server.js over HTTP (its fetch calls go to the server; the server's /events stream is fed into the page's
// EventSource), with a fake compass. His head turns; the page posts a glance; whatever stands in for the phone (camera-app
// tools/fake-cam.js, run separately on the same server and room) answers with frames; the frames come back as 'pings'
// and are drawn as camera dots on the lens.
//
//   NODE_PATH=<scratch>/node_modules node tests/lens_harness/e2e_glance.js http://127.0.0.1:3931 maui [turns]
//
// Prints what it sent and what came back; exit 1 if no glance went out or no camera frame came back to the lens.
'use strict';
const http = require('http'), path = require('path'), fs = require('fs');
const make = require('./fakedom');
const BASE = (process.argv[2] || 'http://127.0.0.1:3931').replace(/\/+$/, ''), ROOM = process.argv[3] || 'maui', TURNS = Number(process.argv[4]) || 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const p = make(path.join(__dirname, '..', '..', 'public'), '?room=' + ROOM);
  const sent = [], got = { events: 0, pings: 0, clock: 0 };
  p.win.fetch = (u, o) => {                                     // the page's relative URLs, to the real server
    if (/^glance\?/.test(u)) sent.push(JSON.parse(o.body));
    return fetch(BASE + '/' + u, o);
  };
  // the real event stream, into whichever EventSource the page holds now
  const sse = http.get(BASE + '/events?room=' + encodeURIComponent(ROOM), (res) => {
    let buf = ''; res.setEncoding('utf8');
    res.on('data', (c) => {
      buf += c; let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const ev = (/^event: (.*)$/m.exec(block) || [0, 'message'])[1], m = /^data: (.*)$/m.exec(block);
        if (!m) continue;
        let data; try { data = JSON.parse(m[1]); } catch (_) { continue; }
        got.events++; if (ev === 'pings') got.pings++; if (ev === 'clock') got.clock++;
        const es = p.ess[p.ess.length - 1]; if (es) es.emit(ev, data);
      }
    });
  });
  sse.on('error', (e) => { console.error('event stream:', e.message); });

  const live = async (ms, head) => {                            // real time and the page's clock move together
    for (let i = 0; i < ms; i += 50) {
      const h = head(i);
      if (h != null) (p.lis.wdeviceorientationabsolute || []).forEach((f) => f({ alpha: ((200 - h) % 360 + 360) % 360, beta: 0, gamma: 0 }));
      await p.advance(50); await sleep(50);
    }
  };
  p.win.localStorage.setItem('shud.side.' + ROOM, 'L');
  await p.advance(300);
  p.els.fields.children.find((b) => b.dataset && b.dataset.field === ROOM)._l.click({ preventDefault() {} });
  await live(1500, () => 0);
  // his bunker: the camera dots are placed from it (the glasses' own "I'm at D2", as a callout would set it)
  const s = p.win.FIELD.SPOTS.find((x) => x.name === 'D2') || p.win.FIELD.SPOTS[0];
  const r = await fetch(BASE + '/state?room=' + ROOM, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ me: { x: s.x, y: s.y, spot: s.name } }) });
  console.log('his bunker', s.name, '-> POST /state', r.status, '| page mode', p.win.__hud().mode, 'room', p.win.__hud().room);
  await live(1500, () => 0);
  let maxDots = 0;
  for (let k = 0; k < TURNS; k++) {
    const from = k % 2 ? 40 : 0, to = k % 2 ? 0 : 40, before = got.pings;
    await live(400, (t) => from + (to - from) * Math.min(1, t / 300));            // a quick 40 degree turn, then held
    await live(1600, () => to);
    const d = p.win.__hud.paintAt({}), dots = (d.cams || []).length; maxDots = Math.max(maxDots, dots);
    console.log('turn ' + (k + 1) + ': glances sent ' + sent.length + (sent.length ? ' (last: ' + JSON.stringify(sent[sent.length - 1]) + ')' : '') +
      ' | camera frames back since the turn ' + (got.pings - before) + ' | camera dots on the lens now ' + dots);
  }
  console.log('total: glances sent ' + sent.length + ', SSE events into the page ' + got.events + ' (clock ' + got.clock + ', pings ' + got.pings + '), most camera dots ' + maxDots +
    ', page fetch failures ' + p.win.__hud().net.refused);
  const outDir = path.join(__dirname, 'e2e'); fs.mkdirSync(outDir, { recursive: true });
  p.win.__hud.paintAt({}); fs.writeFileSync(path.join(outDir, ROOM + '_camera.png'), p.png());   // the lens as it stands, for the record
  sse.destroy();
  process.exit(sent.length >= 1 && got.pings >= 1 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
