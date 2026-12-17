/* A stand-in for the v0.4 team server's "one talker per room", used by the checks until the merged server.js arrives.
   It is a small proxy in front of the real server.js: it answers the lenses' "I am here" posts ({lead: {id, mic}})
   itself and adds leadId and leadMic to the first live message, to every clock beat and to GET /state. Everything else
   goes to the real server unchanged.

     node tests/lead_server.js <port> <port of the real server>
     LEAD_PASS=1 node tests/lead_server.js ...   passes everything through untouched: the same checks then run against a
                                                 real server that keeps the talker itself (the merged v0.4 server.js)

   The rule, as the coordinator gave it for the merged server: one talker per room. A post makes its sender the talker
   when there is none, when it is the same id, when the talker has not said "I am here" for 6 s, or when the sender has
   a microphone running and the talker has none. Reply 204. leadId and leadMic are null when no talker is fresh. */
'use strict';
const http = require('http');
const PORT = Number(process.argv[2]) || 3164, UP = Number(process.argv[3]) || 3163, FRESH_MS = 6000, PASS = process.env.LEAD_PASS === '1';
const leads = new Map();                                          // room -> { id, mic, at }

function roomId(name) { return (String(name || 'main').replace(/[^\w-]/g, '') || 'main').slice(0, 32); }
function fresh(room) { const l = leads.get(room); return l && Date.now() - l.at < FRESH_MS ? l : null; }
function info(room) { const l = fresh(room); return { leadId: l ? l.id : null, leadMic: l ? l.mic : null }; }
function beat(room, id, mic) {
  const l = fresh(room);
  if (!l || l.id === id || (mic && !l.mic)) leads.set(room, { id, mic, at: Date.now() });
}
function withLead(json, room) {                                   // a message with serverNow (the first one, a clock beat) gets the talker
  if (PASS) return json;
  try { const m = JSON.parse(json); if (m && typeof m === 'object' && typeof m.serverNow === 'number') return JSON.stringify(Object.assign(m, info(room))); } catch (_) {}
  return json;
}
function upstream(req, body, onRes) {
  const u = http.request({ host: '127.0.0.1', port: UP, method: req.method, path: req.url, headers: Object.assign({}, req.headers, { host: '127.0.0.1:' + UP }) }, onRes);
  u.on('error', () => {});
  if (body != null) u.end(body); else u.end();
  return u;
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost'), room = roomId(url.searchParams.get('room'));
  if (url.pathname === '/__leads') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(Object.fromEntries(leads))); }
  if (url.pathname === '/events' && req.method === 'GET') {
    const u = upstream(req, null, (ur) => {
      res.writeHead(ur.statusCode, ur.headers);
      let buf = '';
      ur.setEncoding('utf8');
      ur.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const ev = buf.slice(0, i), lines = ev.split('\n');
          buf = buf.slice(i + 2);
          res.write(lines.map((l) => (l.startsWith('data: ') ? 'data: ' + withLead(l.slice(6), room) : l)).join('\n') + '\n\n');
        }
      });
      ur.on('end', () => res.end());
    });
    req.on('close', () => u.destroy());
    return;
  }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    if (url.pathname === '/state' && req.method === 'POST') {
      let m = null; try { m = JSON.parse(body.toString('utf8')); } catch (_) {}
      if (!PASS && m && m.lead && typeof m.lead === 'object') {
        beat(room, String(m.lead.id || '').slice(0, 64), m.lead.mic === true);
        res.writeHead(204, { 'cache-control': 'no-store' }); return res.end();
      }
    }
    upstream(req, req.method === 'GET' || req.method === 'HEAD' ? null : body, (ur) => {
      if (url.pathname === '/state' && req.method === 'GET' && ur.statusCode === 200) {
        let s = ''; ur.setEncoding('utf8'); ur.on('data', (c) => { s += c; });
        ur.on('end', () => { const out = withLead(s, room); res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(out); });
        return;
      }
      res.writeHead(ur.statusCode, ur.headers); ur.pipe(res);
    });
  });
}).listen(PORT, '127.0.0.1', () => console.log('talker stand-in on ' + PORT + ' in front of ' + UP));
