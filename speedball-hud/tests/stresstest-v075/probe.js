const P=require('./pipe.js');
const [f,...ts]=process.argv.slice(2);
for(const t of ts){let r;try{r=P.hear(f,t)}catch(e){console.log(t,'CRASH',e.message);continue}console.log(JSON.stringify(t),'->',P.summary(r),r&&r.via,r&&(r.matched||r.fixedTo||''))}
