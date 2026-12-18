#!/usr/bin/env node
/* A fake camera frame for the HUD's POST /pings (v0.6), to see a dot land on the lens without the phone app.
   No dependencies (Node 18+).

     node scripts/fake_ping.js <base URL> <room> <bearing> <rangeFt> <facing> [times]

     base URL  the HUD server, e.g. http://localhost:3000
     room      the room the lens is in (maui, sunol, ...)
     bearing   degrees from where his head points, + = right (-90 to 90)
     rangeFt   about how far, in feet
     facing    toward (an enemy), away (a teammate) or unknown (the field half decides, drawn as a guess)
     times     send it this many times, 300 ms apart (default 1): keeps the dot solid while you look

   Example: node scripts/fake_ping.js http://localhost:3000 maui -10 45 toward 5
   The lens needs a compass heading and his bunker ("Jarvis, I'm at dorito two") before a dot can land. */
'use strict';
const [base, room, bearing, rangeFt, facing, times] = process.argv.slice(2);
function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: node scripts/fake_ping.js <base URL> <room> <bearing> <rangeFt> <toward|away|unknown> [times]');
  process.exit(2);
}
if (!base || !room || bearing === undefined || rangeFt === undefined || !facing) usage();
let url;
try { url = new URL('/pings?room=' + encodeURIComponent(room), base); } catch (_) { usage('bad base URL: ' + base); }
if (url.protocol !== 'http:' && url.protocol !== 'https:') usage('the base URL must be http or https');
const b = Number(bearing), r = Number(rangeFt), n = Math.max(1, Math.min(100, Math.round(Number(times) || 1)));
if (!isFinite(b) || Math.abs(b) > 90) usage('bearing must be a number from -90 to 90');
if (!isFinite(r) || r <= 0 || r > 1000) usage('rangeFt must be a number above 0');
if (!['toward', 'away', 'unknown'].includes(facing)) usage('facing must be toward, away or unknown');

let seq = 0;
async function once() {
  const now = Date.now();
  const msg = {
    v: 1, by: 'cam-fake', sentAt: now,
    frame: { capturedAt: now - 40, seq: ++seq, w: 504, h: 896, hfov: 70, detectMs: 30 },
    obs: [{ bearing: b, rangeFt: r, boxH: Math.round(5.7 * 896 / (2 * r * Math.tan(35 * Math.PI / 180))), conf: 0.9,
      facing, facingConf: facing === 'unknown' ? 0 : 0.9, armHue: null, partial: false }]
  };
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(msg) });
  const text = await res.text();
  console.log('frame ' + seq + ': HTTP ' + res.status + ' ' + text);
  if (!res.ok) process.exitCode = 1;
}
(async () => {
  for (let i = 0; i < n; i++) {
    try { await once(); } catch (e) { console.error('could not reach ' + url.origin + ': ' + e.message); process.exit(1); }
    if (i < n - 1) await new Promise((res) => setTimeout(res, 300));
  }
})();
