const vm=require('vm'),fs=require('fs'),path=require('path');
const dir=process.argv[2], room=process.argv[3];
const box={window:{},module:{exports:{}},console};vm.runInNewContext(fs.readFileSync(path.join(dir,'public/field.js'),'utf8'),box);const F=box.window.FIELD||box.module.exports;
const FL=require(path.join(dir,'public/fields.js'));F.load(JSON.parse(JSON.stringify(FL[room].layout)));
const C=require(path.join(dir,'public/callouts.js'));
for(const u of process.argv.slice(4)){const r=C.parse(u,{F,state:null,now:Date.now()});console.log(JSON.stringify(u),'->',r.kind,(r.events||[]).map(e=>e.t+' '+e.spot).join('; '))}
