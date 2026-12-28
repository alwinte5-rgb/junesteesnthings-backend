const test=require('node:test'),assert=require('node:assert/strict');
const {init,change,profile,render,spend,registerQuest}=require('./quest');
const owner={kind:'owner'},a={kind:'staff',id:2,name:'Anne'},b={kind:'staff',id:3,name:'Ben'};
const t={business:'jtees',id:34,assigned_to:2,done_by:2,done_at:'2027-12-01',title:'Sample'};
const date='2027-12-14';
function act(s,u,op,i=0,fields={},d=date,task=t){return change(s,u,{rev:String(s.rev),op,i,...fields},d,[task])}
function earned(){const s=init();s.grants.push({id:2,xp:750,date,title:'Sample',task:99});return s}
test('verified assigned work only, one grant, lifetime level',()=>{
 for(const patch of [{assigned_to:3},{business:'cos'},{done_at:null}])
 assert.throws(()=>act(init(),owner,'verify',34,{xp:500},date,{...t,...patch}));
 const s=act(init(),owner,'verify',34,{xp:500});
 assert.throws(()=>act(s,owner,'verify',34,{xp:1}));
 assert.deepEqual(profile(s,2),{available:3,lifetime:3,level:1,badges:['First win']});
 for(const op of ['verify','approve','limits','item','fulfill'])assert.throws(()=>act(s,a,op));
});
test('shop, personal wishes and suggestions, no cross-account data or HTML',()=>{
 let s=act(earned(),a,'suggest',0,{name:'<script>secret</script>'});
 s=act(s,a,'wish');s=act(s,a,'request');
 assert.match(render(s,a,date),/Remove from wishlist/);
 assert.doesNotMatch(render(s,b,date),/secret|Remove from wishlist|Sample|Pending/);
 assert.doesNotMatch(render(s,owner,date,[t]),/<script>/);
 assert.match(render(s,owner,date),/secret/);
 s=act(s,owner,'item',0,{name:'New',usd:10,xp:1,paused:'yes'});
 assert.throws(()=>act(s,a,'request'));assert.equal(s.requests[0].cents,200);
 assert.equal(profile(s,2).available,600);
 s=act(s,owner,'decline');assert.equal(profile(s,2).available,750)
});
test('locked revision, overspend, monthly and annual limits, rollover, fulfillment',()=>{
 let s=act(earned(),a,'request',1);
 s=act(s,owner,'limits',0,{month:0,year:0});
 assert.throws(()=>act(s,a,'request',2));
 assert.throws(()=>act(s,owner,'approve'));
 assert.throws(()=>act(s,a,'request',1,{rev:'1'}));
 s=act(s,owner,'limits',0,{month:5,year:6});
 s=act(s,owner,'approve');s=act(s,a,'request',1);
 assert.throws(()=>act(s,owner,'approve',1));
 assert.throws(()=>act(s,owner,'limits',0,{month:4.99,year:6}));
 s=act(s,owner,'fulfill');assert.throws(()=>act(s,owner,'decline'));
 assert.throws(()=>act(s,owner,'fulfill'));
 assert.equal(profile(s,2).lifetime,750);
 s=act(s,owner,'approve',1,{},'2028-01-01');
 assert.deepEqual(spend(s,'2028-01-01'),{month:500,year:500});
 s=act(s,owner,'fulfill',1,{},'2028-02-01');
 assert.deepEqual(spend(s,'2028-02-02'),{month:500,year:500});
 assert.equal(profile(s,2).available,0)
});
test('annual budget still applies across months',()=>{
 let s=act(earned(),owner,'limits',0,{month:10,year:6});
 s=act(s,a,'request',1);s=act(s,a,'request',0);
 s=act(s,owner,'approve',0,{},'2027-11-01');
 assert.throws(()=>act(s,owner,'approve',1));
});
test('signed-in routes and missing actor fail closed',async()=>{
 const routes=[];const auth=()=>{};
 registerQuest({get:(...args)=>routes.push(args),post:(...args)=>routes.push(args)},{requireAdmin:auth,currentActor:()=>null});
 assert.equal(routes.length,2);
 for(const [path,guard,handler] of routes){
 assert.equal(path,'/admin/quest');assert.equal(guard,auth);
 assert.equal(await handler({},{set(){},sendStatus:n=>n}),403)}
});

test('January cutoff, USD cents, employee goal and preview restrictions',()=>{
 const old='2026-12-31';
 assert.throws(()=>act(init(),owner,'verify',34,{xp:50},old));
 assert.throws(()=>act(init(),owner,'verify',34,{xp:50},date,{...t,done_at:'2027-01-01T05:59:59Z'}));
 let s=act(init(),owner,'verify',34,{xp:100},'2027-01-01',{...t,done_at:'2027-01-01T06:00:00Z'});
 assert.throws(()=>act(s,a,'request',0,{},old));
 s=act(s,owner,'item',0,{name:'New',usd:'2.25',xp:100});
 s=act(s,a,'goal',0);
 assert.match(render(s,a,date),/New · \$2.25/);
 assert.throws(()=>act(s,owner,'limits',0,{month:'2.001',year:50}));
 s=act(s,owner,'limits',0,{month:'2.24',year:50});
 assert.throws(()=>act(s,a,'request'));
 assert.throws(()=>act(s,owner,'approve'));
 assert.doesNotMatch(render(s,owner,date),/₱/);
});
test('launch migration retains history, custom products and later changes',()=>{
 const {upgrade}=require('./quest');
 const s=earned();delete s.ratePlan;s.month=0;s.year=0;s.shop[0].xp=100;
 s.shop.push({name:'Custom',xp:11,cents:200});
 upgrade(s);
 assert.deepEqual(s.shop.map(r=>r.xp),[150,375,750,225,1125,1875,11]);
 assert.deepEqual([s.month,s.year],[2000,24000]);
 assert.equal(profile(s,2).available,750);
 s.month=900;upgrade(s);assert.equal(s.month,900);
 assert.doesNotMatch(render(s,a,date),/Home office credit/);
});
test('period awards require owner verification, current staff and one per period',()=>{
 const award=(s,type,day,id=2,u=owner)=>change(s,u,{op:'milestone',rev:String(s.rev),type,day,i:id,xp:1000},date,[],{2:'Anne',3:'Ben'});
 let s=init();
 for(const type of ['daily','weekly','monthly','perfect','checklist']){
 s=award(s,type,'2027-12-06');
 assert.throws(()=>award(s,type,'2027-12-06'));
 }
 assert.equal(profile(s,2).available,72);
 assert.throws(()=>award(s,'weekly','2027-12-12'));
 assert.throws(()=>award(s,'monthly','2027-12-14'));
 assert.throws(()=>award(s,'daily','2027-02-30'));
 assert.throws(()=>award(s,'daily',date,2,a));
 assert.throws(()=>award(s,'daily',date,4));
 s=award(s,'weekly','2027-12-13');
 s=award(s,'weekly','2027-12-13',3);
 assert.equal(profile(s,3).available,20);
 for(const [type,xp] of [['exceptional',10],['improvement',50]])assert.equal(profile(act(init(),owner,'verify',34,{type}),2).available,xp);
});
test('shared cap, no automatic purchases, and oversize items',()=>{
 let s=earned();s.grants.push({id:3,xp:3000,date});s.grants.push({id:2,xp:3000,date});
 assert.throws(()=>act(s,a,'request',5));
 for(const u of [a,b])s=act(s,u,'request',2);
 s=act(s,owner,'approve',0);s=act(s,owner,'approve',1);
 assert.equal(spend(s,date).month,2000);
 s=act(s,a,'request',0);assert.throws(()=>act(s,owner,'approve',2));
 assert.equal(s.requests[2].status,'Pending');
});
