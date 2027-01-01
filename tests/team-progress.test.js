'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const ui=require('../tools/lib/team-progress'),guide=require('../tools/lib/shift-guide');
const now=new Date('2026-12-15T01:00:00Z');
test('goals use Chicago Monday, keep missing data distinct from zero and separate roles',()=>{
 const html=ui.bars('sales',[{age:0,body:'New people added to Leads: 0\nLeads answered: 12'},{age:1,body:'New people added to Leads: 9\nLeads answered: 5'}],now,guide.totals);
 assert.match(html,/9 \/ 8–12/);
 assert.match(ui.bars('sales',[{age:0,body:'Leads answered: 12'}],now,guide.totals),/— \/ 8–12/,'no number is not a zero');
 assert.doesNotMatch(html,/Graphics finished/);
 const creative=ui.bars('creative',[{age:14,body:'Videos delivered: 1'},{age:0,body:'Graphics finished: 2'}],now,guide.totals);
 assert.match(creative,/— \/ 1 · 14 days/);assert.match(creative,/2 \/ 12–16/);
});
test('saved rows are scoped to user and priority, with independent unchanged items',async()=>{
 const db={query:async(sql,args)=>{
   assert.deepEqual(args,[[7],'2026-12-14:%']);
   return {rows:[{staff_id:7,subject_id:'2026-12-14:sales:0:0',version:'1',action:'Done'},
   {staff_id:7,subject_id:'2026-12-14:sales:8:3',version:'2',action:'Done'}]};
 }};
 const [row]=await ui.read(db,[{id:7,role:'sales',size:12}],'2026-12-14',4);
 assert.equal(row.items[0].status,'Done');assert.equal(row.items[8].status,'Unmarked');
});
test('stale device gets conflict without writing, valid write uses session identity',async()=>{
 const log=[];
 const db={release(){},query:async(sql,args)=>{log.push([sql,args]);return {rows:[{version:'9'}]};}};
 const save=input=>ui.write({connect:async()=>db},{id:3,role:'creative',size:5},'2026-12-14',0,input);
 assert.equal(await save({index:1,status:'Done',version:'8'}),409);
 assert.equal(log.at(-1)[0],'ROLLBACK');
 assert.equal(await save({index:1,status:'Done',version:'9',id:7}),200);
 assert.deepEqual(log.filter(x=>x[0].startsWith('INSERT')).map(x=>x[1]),[[3,'2026-12-14:creative:1:0','Done']]);
 assert.equal(await save({index:5,status:'Done',version:'9'}),400);
});
test('route restricts reads and rejects owner edits or stale days',async()=>{
 let handler,owner=false,me={kind:'staff',name:'Myra',id:7};
 handler=ui.handler({query:async()=>({rows:[]})},()=>me,()=>owner,async()=>[{id:7,name:'Myra'},{id:8,name:'Ely'}],guide);
 const res={set(){},json:x=>x,sendStatus:x=>x};
 const req={method:'GET',get:()=>'1',is:()=>true,body:{day:'1999-01-01'}};
 assert.deepEqual((await handler(req,res)).people.map(x=>x.id),[7]);
 assert.equal(await handler({...req,method:'POST'},res),409);
 owner=true;
 assert.equal((await handler(req,res)).people.length,2);
 assert.equal(await handler({...req,method:'POST'},res),403);
 owner=false;me=null;
 assert.equal(await handler(req,res),403);
});
test('automatic metrics count only tasks personally closed, with dated denominator',async()=>{
 const html=await ui.personal({query:async(sql,args)=>{
   assert.match(sql,/done_by=\$1/);assert.deepEqual(args,[9,'2026-12-14']);
   return {rows:[{closed:6,dated:4,timely:3}]};
 }},9,'2026-12-14');
 assert.match(html,/75% on time/);
});
test('checklist clients save a click, refresh another device and flag stale changes',async()=>{
 const vm=require('node:vm');
 let status='Unmarked',conflict=false;
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 function device(){
   const choice={},box={closest:()=>({nextElementSibling:choice})},msg={};
   const root={dataset:{person:'7',day:'2026-12-14',revision:'0'},querySelectorAll:s=>s==='[data-check]'?[box]:[]};
   const document={getElementById:()=>root,querySelector:()=>msg,querySelectorAll:()=>[]};
   let poll;
   const fetch=async(url,opts)=>{
     if(conflict)return {status:409};
     if(opts.body)status=JSON.parse(opts.body).status;
     return {ok:true,json:async()=>({day:root.dataset.day,revision:0,people:[{id:7,items:[{status,version:'1'}]}]})};
   };
   vm.runInNewContext('('+ui.watch.toString()+')()',{document,fetch,setInterval:f=>{poll=f;}});
   return {box,choice,msg,poll};
 }
 const a=device(),b=device();await tick();
 a.box.checked=true;a.box.onchange();await tick();
 b.poll();await tick();assert.equal(b.box.checked,true);assert.match(b.msg.textContent,/1 of 1/);
 conflict=true;b.box.checked=false;b.box.onchange();await tick();
 assert.equal(b.box.disabled,true);assert.match(b.msg.textContent,/Refresh/);
 assert.match(guide.staff({id:7,name:'Myra'},now),/data-sync-message/);
});
test('staff middleware admits the authenticated checklist routes only',()=>{
 const {mayUseRoute}=require('../tools/lib/staff');
 for(const m of ['GET','POST']){
   assert.equal(mayUseRoute({kind:'staff'},m,'/admin/my-day/checklist.json'),true);
   assert.equal(mayUseRoute(null,m,'/admin/my-day/checklist.json'),false);
 }
 assert.equal(mayUseRoute({kind:'staff'},'DELETE','/admin/my-day/checklist.json'),false);
});
