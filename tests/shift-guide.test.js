'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const guide = require('../tools/lib/shift-guide');
const people = [{name:'Myra',id:1,active:true},{name:'Ely',id:2,active:true}];
test('shift plans, 11 AM meeting and handoff in Chicago',()=>{
  const now = new Date('2026-12-15T01:00:00Z');
  const [a,b] = people.map(p=>guide.staff(p,now));
  for(const html of [a,b]){
    assert.match(html,/11–11:30/);
    assert.match(html,/Request from June/);
    assert.match(html,/2026-12-14/);
    assert.match(html,/12:40–1/);
  }
  assert.match(a,/Before a quote/);
  assert.match(b,/Protected creative time/);
  assert.doesNotMatch(b,/Before a quote/);
});
test('owner separates task records, report counts and escaped requests',async()=>{
 const pool={query:async sql=>({rows:sql.includes('Team help')?
   [{id:8,created_by:'staff:2',body:'Clip <script>\nNeeded by: Friday'}]:
   sql.includes('DISTINCT')?[{id:9,subject:'Shift results',created_by:'staff:1',age:0,body:'Decisions reviewed with June: 4\nCorrect first decisions: 3\nNotes: x'}]:
   [{done_by:2,age:10,dated:true,timely:true}]})};
 const html=await guide.owner(pool,people);
 assert.match(html,/75%/);
 assert.match(html,/100%/);
 assert.match(html,/Clip &lt;script&gt;/);
 assert.doesNotMatch(html,/Clip <script>/);
 assert.match(await guide.owner({query:async()=>{throw Error()}},people),/Could not load requests/);
});
test('zero differs from no report and note text cannot add counts',()=>{
 assert.deepEqual(guide.totals([{body:'A: 0\nNotes: example\nB: 4'}],['A','B']),[0,'—']);
});

test('one read for staff clock totals and no payroll write',async()=>{
 const clock={shiftMinutes:()=>120,dayOf:()=> '2026-12-14'};
 let reads=0;
 const html=await guide.hours({query:async sql=>{reads++;assert.match(sql,/^SELECT/);return {rows:[{staff_id:1,started_at:new Date()}]}}}, people,'2026-12-14','2026-12-14',clock);
 assert.equal(reads,1);
 assert.match(html,/2h 00m/);
 assert.match(html,/0h 00m/);
 assert.match(html,/Clocked in/);
 assert.match(html,/Off clock/);
});

const monday=new Date('2026-12-14T17:00:00Z');
const myra={kind:'staff',id:1,name:'Myra'};
test('saved shifts take precedence, unscheduled days have no routine',async()=>{
 const db={query:async()=>({rows:[]})};
 const schedule=[{weekday:1,start_min:600,end_min:900,zone:'America/Chicago'}];
 assert.match(await guide.daily(db,myra,schedule,[],monday),/data-check/);
 assert.doesNotMatch(await guide.daily(db,myra,schedule,[],new Date('2026-12-15T17:00:00Z')),/<input type="checkbox"/);
 assert.match(await guide.daily(db,myra,[],[],monday),/Blog drafts reported/);
 assert.equal(guide.role('Eleazr Daniel'),'creative');
});
test('history scopes by authenticated id, owner gets both, report text escaped',async()=>{
 const db={query:async(sql,params)=>({rows:people.map(p=>({staff_id:p.id,subject:'Shift results',day:'2026-12-14',body:p.name+' <script>alert(1)</script>'}))})};
 const mine=await guide.history(db,myra,people,monday);
 assert.match(mine,/Myra &lt;script&gt;/);assert.doesNotMatch(mine,/Ely/);
 assert.match(await guide.history(db,{kind:'owner'},people,monday),/Ely/);
});
test('duplicate report does not trigger delivery, stale date and wrong user rejected',async()=>{
 let seen=0;
 const pool={connect:async()=>({query:async sql=>{assert.doesNotMatch(sql,/mail_threads|mail_messages/);return {rowCount:sql.includes('INSERT INTO')?Number(!seen++):0}},release(){}})};
 const input={day:'2026-12-14',subject:'Shift results',body:'notes'};
 assert.ok(await guide.saveReport(pool,myra,input,monday));
 assert.equal(await guide.saveReport(pool,myra,input,monday),null);
 await assert.rejects(guide.saveReport(pool,myra,{...input,day:'2026-12-10'},monday));
 await assert.rejects(guide.saveReport(pool,{...myra,kind:'owner'},input,monday));
});
test('email only to configured recipient with escaped report',async()=>{
 let message;
 await guide.deliver(x=>{message=x},'owner@example.test','Myra','Shift plan','<script>bad</script>');
 assert.equal(message.to,'owner@example.test');assert.doesNotMatch(message.html,/<script>/);
 assert.equal(message.promo,false);
});
