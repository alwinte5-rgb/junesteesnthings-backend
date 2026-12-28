import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
const tmp=fs.mkdtempSync(os.tmpdir()+'/games-test-');
globalThis.Bun={env:{HOST_KEY:randomBytes(32).toString('hex'),DATA_DIR:tmp},serve(){}};
try{
const src=fs.readFileSync('game.ts','utf8')+`\nexport {create,view,action,total,editions,save}`;
const {create,view,action,total,editions,save}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
let blocked=0,stolen=0
for(const theme of editions)for(const cap of [0,1,23,25,2499,50000])for(let k=0;k<10;k++){
 const g=create(['A','B'],cap,theme);
 assert.equal(g.alloc.reduce((a,b)=>a+b)+g.boxes.reduce((a,b)=>a+(b.value||0),0),cap);
 const act=(r,op,v,t=1)=>action(g,r,op,v,t);
 for(const q of g.deck){
 assert.equal(view(g,0).choices,null);
 assert.throws(()=>act(0,'start'));
 act('host','start');
 if(q[0]==='vault'){
 for(let i=0;i<4;i++){
 assert.throws(()=>act(1-i%2,'gift',i));act(i%2,'gift',i);
 }
 }else{
 if(q[6]==='memory'){assert.equal(view(g,0,1).choices,null);assert.equal(view(g,0,12001).art,null)}
 const t=q[6]==='memory'?12001:1;
 assert.equal(view(g,1,t).deadline,view(g,'host',t).deadline);
 assert.throws(()=>act('host','answer',0,t));
 if(k===0){assert.throws(()=>act(1,'answer',q[4],50001));act('host','reveal',null,50001)}
 else{act(0,'answer',q[4],t);assert.throws(()=>act(0,'answer',q[4],t));act(1,'answer',k%2?q[4]:(q[4]+1)%4,t);act('host','reveal',null,t)}
 }
 if(g.eligible!==null){
 const who=g.eligible,before=total(g);assert.throws(()=>act(1-who,'steal'));act(who,'steal');assert.equal(before,total(g));
 if(g.result.includes('blocked'))blocked++;else if(g.result.includes('steals')&&cap>100)stolen++;
 }
 assert(total(g)<=cap&&g.players.every(p=>p.bank>=0));act('host','next');
 }
 assert.equal(total(g),k===0?g.boxes.reduce((a,b)=>a+(b.value||0),0):cap);save(g)
}
assert(blocked&&stolen);console.log('360 shows passed',blocked,stolen)
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
