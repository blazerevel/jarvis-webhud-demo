const make = require('./fakedom'); const fs = require('fs');
const pub = require('path').join(__dirname, '..', '..', 'public'), out = process.argv[2] || require('path').join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
const check = require('./checklib');
(async () => {
  let bad = 0;
  for (const room of ['maui', 'sunol']) for (const right of [false, true]) {
    const p = make(pub, '?auto=demo&room=' + room, { record: true }); const H = p.win.__hud;
    await p.advance(1500); H.side(right);
    const tag = room + (right ? '_right' : '_left');
    for (const ph of [2000, 11000, 16000, 22000, 29000]) {
      const d = H.paintAt({ demoAt: ph }); bad += check(d, tag + '@' + ph, p.frame());
      if (ph === 2000) fs.writeFileSync(`${out}/${tag}.png`, p.png());
    }
    for (let i = 0; i < 60 && !H.quiet(); i++) await p.advance(250);
    const r = H.hear('two snake'); await p.advance(3000);
    const d = H.paintAt({}); bad += check(d, tag + ' heard', p.frame());
    fs.writeFileSync(`${out}/${tag}_heard.png`, p.png());
  }
  console.log('problems', bad);
  process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
