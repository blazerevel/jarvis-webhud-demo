// the live run, with the overlap check on each picture
const make = require('./fakedom'); const fs = require('fs');
const chk = require('./checklib');
const pub = require('path').join(__dirname, '..', '..', 'public'), out = require('path').join(__dirname, 'live'); fs.mkdirSync(out, { recursive: true });
(async () => {
let bad = 0;
for (const room of ['maui','sunol']) {
const p = make(pub, '?room=' + room, { record: true });
await p.advance(300);
p.els.fields.children.find(b => b.dataset && b.dataset.field === room)._l.click({ preventDefault() {} });
await p.advance(500);
const es = p.ess[0], T = () => p.clock.t;
const F = p.win.FIELD, sp = n => { const s = F.SPOTS.find(x => x.name === n); return { x: s.x, y: s.y, spot: n }; };
function st(players, extra = {}) { return Object.assign({ alive: { us: 5, them: 5 }, point: { startedAt: T() - 20000, lengthSec: 180 }, me: sp('D2'), players }, extra); }
function send(state) { es.emit('message', { serverNow: T(), state, spotterAt: T() }); }
async function beat(ms, f) { for (let i = 0; i < ms; i += 1000) { send(f()); await p.advance(1000); } }
const mates = [['t1','S1'],['t2','HOME'],['t3','HOME'],['t4','D1']].map(([id,n]) => Object.assign({ id, team: 'us' }, sp(n)));
const five = [['e1','their S2'],['e2','their HOME'],['e3','their D1'],['e4','their S1'],['e5','their D3']].map(([id,n]) => Object.assign({ id, team: 'them' }, sp(n)));
// raw positions with no bunker name (a tap on the spotter page): they snap to the nearest bunker
const raw = [{ id: 'e6', team: 'them', x: 10, y: -20 }, { id: 't5', team: 'us', x: -20, y: 30 }];
const stamp = a => a.map(x => Object.assign({}, x, { seenAt: T() }));
await beat(3000, () => st(stamp([...mates, ...five, ...raw])));
bad += chk(p.win.__hud.paintAt({}), room + ' live', p.frame()); fs.writeFileSync(`${out}/${room}_live.png`, p.png());
await beat(1000, () => st(stamp([...mates, ...five]), { shot: { id: 'e1', at: T() } }));
bad += chk(p.win.__hud.paintAt({}), room + ' incoming', p.frame()); fs.writeFileSync(`${out}/${room}_incoming.png`, p.png());
await p.advance(5500); bad += chk(p.win.__hud.paintAt({}), room + ' nolink', p.frame()); fs.writeFileSync(`${out}/${room}_nolink.png`, p.png());
}
console.log('problems', bad); process.exitCode = bad ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
