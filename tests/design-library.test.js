'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cleanDesignCard,registerDesignLibrary}=require('../tools/lib/design-library');
const good={id:7,kind:'template',name:'Family [name]',image:'https://design.jtees.net/data/art.png',link:'https://design.jtees.net/editor.php?product_base=12&library=template-7',mockups:['https://design.jtees.net/data/shot.jpg'],settings:{note:'private'}};
test('public cards omit private review settings and require the exact selected design/product',()=>{
  const c=cleanDesignCard(good);assert.equal(c.settings,undefined);assert.equal(c.link,good.link);
  for(const link of ['https://evil.test/editor.php?product_base=12&library=template-7',good.link.replace('template-7','template-8'),good.link+'&cart=123','https://design.jtees.net/ready-made.php?id=7'])assert.equal(cleanDesignCard({...good,link}),null);
  assert.equal(cleanDesignCard({...good,image:'javascript:alert(1)'}),null);
  assert.deepEqual(cleanDesignCard({...good,mockups:['javascript:bad',...good.mockups]}).mockups,good.mockups);
});
function setup(owner=true){
  const routes=new Map(),app={get(p,...h){routes.set('GET '+p,h);},post(p,...h){routes.set('POST '+p,h);}};
  let calls=0;const admin=()=>{},key=()=>{};
  registerDesignLibrary(app,{requireAdmin:admin,requireInternalKey:key,rawBody:()=>()=>{},isOwner:()=>owner,studioFetch:async()=>{calls++;throw Error('offline');},adminPage:(_,body)=>body,pageHeader:()=>'',esc:String,getCatalog:async()=>({products:[]}),pool:{query:async()=>({rows:[]})},notifyAdd:async()=>{},sendEmail:async()=>{},NOTIFY_EMAIL:'owner@example.test',invalidate:()=>{}});
  return{routes,admin,key,calls:()=>calls};
}
function res(){return{code:200,body:null,status(c){this.code=c;return this;},send(b){this.body=b;return this;},json(b){this.body=b;return this;},set(){return this;}};}
test('management routes require authentication and reject non-owner writes before contacting studio',async()=>{
  const s=setup(false),h=s.routes.get('POST /admin/design-library');assert.equal(h[0],s.admin);const r=res();await h[1]({body:{kind:'readymade',id:'7',action:'save'}},r);assert.equal(r.code,403);assert.equal(s.calls(),0);
});
test('invalid prices and unexpected fields fail before any write',async()=>{
  const s=setup(),h=s.routes.get('POST /admin/design-library')[1];
  for(const body of [{kind:'readymade',id:'7',action:'save',price_12:'NaN'},{kind:'template',id:'7',action:'publish',owner:true},{kind:'bad',id:'7',action:'save'}]){const r=res();await h({body},r);assert.equal(r.code,400);}assert.equal(s.calls(),0);
});
test('approval webhook is internal-only and validates identities',async()=>{
  const s=setup(),h=s.routes.get('POST /api/library-submission');assert.equal(h[0],s.key);const r=res();await h[1]({body:{kind:'template',id:7,revision:-1,name:'bad'}},r);assert.equal(r.code,400);
});
test('a failed public fetch is reported as unavailable rather than an empty gallery',async()=>{
  const s=setup(),r=res();await s.routes.get('GET /api/design-library')[0]({},r);assert.equal(r.code,503);assert.match(r.body.error,/could not be loaded/);
});
test('Affinity master routes accept valid files and reject bad names before forwarding',async()=>{
  const s=setup(),h=s.routes.get('POST /admin/design-library/master');assert.equal(h[0],s.admin);
  const bad=res();await h[2]({query:{kind:'template',id:'7',name:'program.php'},body:Buffer.from('bytes')},bad);assert.equal(bad.code,400);assert.equal(s.calls(),0);
  const valid=res();await h[2]({query:{kind:'template',id:'7',name:'Family.afdesign'},body:Buffer.from('bytes')},valid);
  assert.equal(s.calls(),1,'valid file reaches the authenticated studio proxy');assert.equal(valid.code,503,'an upstream failure cannot report a successful upload');
});

/* ── The one Live switch, many at once (plan PR 2, owner 2026-11-29) ── */
const {libraryPage}=require('../tools/lib/design-library');
function liveSetup(answer,owner=true){
  const routes=new Map(),app={get(p,...h){routes.set('GET '+p,h);},post(p,...h){routes.set('POST '+p,h);}};
  const sent=[],settledQ=[],inv={n:0};
  registerDesignLibrary(app,{requireAdmin:()=>{},requireInternalKey:()=>{},rawBody:()=>()=>{},isOwner:()=>owner,
    studioFetch:async(url,o)=>{sent.push({url,o});if(answer instanceof Error)throw answer;return{ok:answer.status===200,status:answer.status,json:async()=>{if(answer.body instanceof Error)throw answer.body;return answer.body;}};},
    adminPage:(_,body)=>body,pageHeader:()=>'',esc:String,getCatalog:async()=>({products:[]}),pool:{query:async(q,p)=>{settledQ.push(p);return{rows:[]};}},notifyAdd:async()=>{},invalidate:()=>{inv.n++;}});
  return{h:routes.get('POST /admin/design-library/live'),sent,settledQ,inv};
}
test('bulk Live: owner only, checked before the studio is asked',async()=>{
  const s=liveSetup({status:200,body:{ok:true,done:[],failed:[]}},false),r=res();
  await s.h[1]({body:{items:'["template-4"]',on:'1'}},r);assert.equal(r.code,403);assert.equal(s.sent.length,0);
});
test('bulk Live: 1 to 100 design keys, on or off, nothing else; refused before the studio',async()=>{
  const s=liveSetup({status:200,body:{ok:true,done:[],failed:[]}});
  const many=JSON.stringify(Array.from({length:101},(_,i)=>'template-'+(i+1)));
  for(const body of [{items:'["template-4"]'},{items:'["template-4"]',on:'yes'},{items:'[]',on:'1'},{items:many,on:'1'},{items:'["clipart-4"]',on:'1'},
    {items:'["template-04"]',on:'1'},{items:'["template-4","template-4"]',on:'1'},{items:'not json',on:'1'},{items:'["template-4"]',on:'1',price_12:'5'}]){
    const r=res();await s.h[1]({body},r);assert.equal(r.code,400,JSON.stringify(body));
  }
  assert.equal(s.sent.length,0);
});
test('bulk Live: forwards the batch and answers each design',async()=>{
  const s=liveSetup({status:200,body:{ok:true,done:['template-4','readymade-9'],failed:[{item:'template-5',error:'Generate the artwork preview first'},{item:'template-77',error:'not asked'}]}}),r=res();
  await s.h[1]({body:{items:'["template-4","readymade-9","template-5"]',on:'1'}},r);
  assert.equal(r.code,200);assert.deepEqual(r.body.done,['template-4','readymade-9']);
  assert.deepEqual(r.body.failed,[{item:'template-5',error:'Generate the artwork preview first'}],'only designs it asked about are reported');
  const sent=new URLSearchParams(s.sent[0].o.body);assert.equal(sent.get('action'),'live');assert.equal(sent.get('on'),'1');assert.deepEqual(JSON.parse(sent.get('items')),['template-4','readymade-9','template-5']);
  assert.ok(s.settledQ.some(p=>p&&p[0]==='template-4:%'),'switched on = decided: its approval alert is read');
});
test('bulk Live: every design failing is still one answer each; a broken answer is an error',async()=>{
  let s=liveSetup({status:400,body:{ok:false,done:[],failed:[{item:'template-5',error:'That design is withdrawn, so it cannot go live.'}],error:'x'}}),r=res();
  await s.h[1]({body:{items:'["template-5"]',on:'1'}},r);assert.equal(r.code,200);assert.equal(r.body.failed[0].error,'That design is withdrawn, so it cannot go live.');
  s=liveSetup({status:400,body:{error:'Unknown fields'}});r=res();await s.h[1]({body:{items:'["template-5"]',on:'0'}},r);assert.equal(r.code,400);assert.equal(r.body.error,'Unknown fields');
  s=liveSetup(new Error('offline'));r=res();await s.h[1]({body:{items:'["template-5"]',on:'0'}},r);assert.equal(r.code,503);assert.match(r.body.error,/Reload/);
});
test('Shown filter: live, hidden and new imports; select-all-that-match spans every page',()=>{
  const items=[];for(let i=1;i<=130;i++)items.push({id:i,kind:'template',name:'T'+i,status:'draft',settings:{}});
  items.push({id:500,kind:'template',name:'Live one',status:'live',settings:{status:'live',history:[{action:'publish'}]}});
  items.push({id:501,kind:'readymade',name:'Hidden before',status:'draft',settings:{status:'draft',history:[{action:'hide'}]}});
  items.push({id:502,kind:'template',name:'Withdrawn',status:'draft',withdrawn:true,settings:{}});
  items.push({id:503,kind:'clipart',name:'Clip',status:'draft',settings:{}});
  const neu=libraryPage(items,{shown:'new'});
  assert.equal(neu.total,130);assert.equal(neu.items.length,60);assert.equal(neu.switchable.length,130,'all 130 new imports, not just this page');
  assert.ok(!neu.switchable.includes('template-502')&&!neu.switchable.includes('readymade-501'));
  assert.deepEqual(libraryPage(items,{shown:'live'}).switchable,['template-500']);
  assert.equal(libraryPage(items,{shown:'hidden'}).total,132,'hidden: every switchable design that is not live');
  assert.ok(!libraryPage(items,{}).switchable.includes('clipart-503'),'clipart has no Live switch');
  assert.equal(libraryPage(items,{shown:'bogus'}).shown,'');
});
test('the save route takes no prices and no "sell": every design is the regular price',async()=>{
  const s=setup(),h=s.routes.get('POST /admin/design-library')[1];
  for(const body of [{kind:'template',id:'7',action:'sell'},{kind:'template',id:'7',action:'save',price_12:'5.00'}]){const r=res();await h({body},r);assert.equal(r.code,400);}
  assert.equal(s.calls(),0);
  const src=require('fs').readFileSync(require('path').join(__dirname,'..','tools','lib','design-library.js'),'utf8');
  assert.ok(!/name="price_/.test(src)&&!/value="sell"/.test(src),'no price inputs and no individual-pricing button on the page');
  assert.match(require('../tools/lib/staff').permForRoute('POST','/admin/design-library/live'),/^designs\.manage$/);
});

/* The page's own script, run on a small fake page: "Select all that match"
   sends 230 designs as 100 + 100 + 30, after a second press. */
function fakePage(keys, answer){
  const els={},listeners={doc:{}},posts=[];
  function el(id,extra){const e=Object.assign({id,textContent:'',style:{},dataset:{},disabled:false,checked:false,classList:{contains:c=>(e.className||'').split(' ').includes(c)},
    _l:{},addEventListener(t,f){(this._l[t]=this._l[t]||[]).push(f);},fire(t){(this._l[t]||[]).forEach(f=>f({target:this}));},querySelector:()=>null},extra||{});if(id)els[id]=e;return e;}
  ['lib-del-all','lib-all','lib-bulk-msg','lib-on','lib-off','lib-match','lib-chg','lib-chg-box','lib-chg-note','lib-chg-send','lib-chg-cancel'].forEach(id=>el(id));els['lib-chg-note'].focus=()=>{};
  el('lib-match-keys',{textContent:JSON.stringify(keys)});
  const picks=keys.slice(0,3).map(k=>el(null,{className:'lib-pick',value:k}));
  const card=el('template-1',{dataset:{status:'draft'}});const parts={'.lib-result':el(null),'.lib-status':el(null,{textContent:'draft'}),'h2':el(null,{textContent:'Grad stole 1'})};card.querySelector=s=>parts[s]||null;
  const document={getElementById:id=>els[id]||null,querySelectorAll:s=>s==='.lib-pick:checked'?picks.filter(p=>p.checked):s==='.lib-pick'?picks:[],
    addEventListener(t,f){(listeners.doc[t]=listeners.doc[t]||[]).push(f);}};
  const fetch=async(url,o)=>{const b=new URLSearchParams(o.body);posts.push({url,items:JSON.parse(b.get('items')),on:b.get('on'),note:b.get('note')});
    const r=answer(posts.length,JSON.parse(b.get('items')));return{ok:r.ok!==false,json:async()=>r.body};};
  const ctx={document,fetch,URLSearchParams,FormData:class{},setTimeout:()=>0,clearTimeout:()=>{},JSON,Array,Math};
  require('vm').runInNewContext('('+require('../tools/lib/design-library').libraryPageScript.toString()+')()',ctx);
  return{els,posts,parts,settle:()=>new Promise(r=>setImmediate(r))};
}
test('page script: select all that match, two presses, batches of 100, each card answered',async()=>{
  const keys=Array.from({length:230},(_,i)=>'template-'+(i+1));
  const p=fakePage(keys,(n,items)=>({body:{ok:true,done:items.filter(k=>k!=='template-150'),failed:items.includes('template-150')?[{item:'template-150',error:'Generate the artwork preview first'}]:[]}}));
  p.els['lib-match'].fire('click');
  assert.equal(p.els['lib-on'].disabled,false);assert.equal(p.els['lib-on'].textContent,'Switch on (230)');
  p.els['lib-on'].fire('click');assert.equal(p.posts.length,0,'the first press only asks');assert.match(p.els['lib-on'].textContent,/Press again to switch on 230/);
  p.els['lib-on'].fire('click');for(let i=0;i<10;i++)await p.settle();
  assert.deepEqual(p.posts.map(x=>x.items.length),[100,100,30]);assert.ok(p.posts.every(x=>x.on==='1'));
  assert.match(p.els['lib-bulk-msg'].textContent,/^Switched on 229\. 1 could not be: template-150: Generate the artwork preview first/);
  assert.equal(p.parts['.lib-status'].textContent,'live');assert.equal(p.parts['.lib-result'].textContent,'Switched on.');
});
test('page script: a batch that cannot be confirmed stops the rest and says so',async()=>{
  const keys=Array.from({length:150},(_,i)=>'template-'+(i+1));
  const p=fakePage(keys,n=>n===1?{body:{ok:true,done:keys.slice(0,100),failed:[]}}:{ok:false,body:{error:'Could not confirm this. Reload the library to check before trying again.'}});
  p.els['lib-match'].fire('click');p.els['lib-off'].fire('click');p.els['lib-off'].fire('click');for(let i=0;i<10;i++)await p.settle();
  assert.equal(p.posts.length,2);assert.equal(p.posts[0].on,'0');
  assert.match(p.els['lib-bulk-msg'].textContent,/^Switched off 100\. Stopped: Could not confirm this/);
});

test('bulk Live: a design the studio did not answer for is reported; an unreadable answer still drops the cached shop',async()=>{
  let s=liveSetup({status:200,body:{ok:true,done:['template-4'],failed:[]}}),r=res();
  await s.h[1]({body:{items:'["template-4","template-5"]',on:'1'}},r);
  assert.deepEqual(r.body.failed,[{item:'template-5',error:'No answer for this design. Reload to check it.'}]);
  s=liveSetup({status:502,body:new SyntaxError('Unexpected token <')});r=res();
  await s.h[1]({body:{items:'["template-4"]',on:'1'}},r);assert.equal(r.code,503);assert.equal(s.inv.n,1,'the studio was reached: the cache is dropped');
});
test('page script: while a switch runs, ticks and the other buttons do nothing',async()=>{
  const keys=Array.from({length:120},(_,i)=>'template-'+(i+1));let release;
  const gate=new Promise(r=>{release=r;});
  const p=fakePage(keys,(n,items)=>({body:{ok:true,done:items,failed:[]}}));
  const orig=p.els['lib-on'];p.els['lib-match'].fire('click');orig.fire('click');orig.fire('click');
  assert.equal(p.els['lib-off'].disabled,true,'Switch off is off while Switch on runs');assert.equal(p.els['lib-match'].disabled,true);
  for(let i=0;i<10;i++)await p.settle();
  assert.equal(p.els['lib-off'].disabled,false,'and back once it has finished');assert.match(p.els['lib-bulk-msg'].textContent,/^Switched on 120\.$/);
});

test('page script: Request changes on the ticked designs, one note, one press (owner 2026-12-13)',async()=>{
  const keys=['template-1','template-2','template-3'];
  const p=fakePage(keys,(n,items)=>({body:{ok:true,done:items.filter(k=>k!=='template-3'),failed:[{item:'template-3',error:'Design not found'}],message:'Sent 2 designs to Eli: one task on My Day and an email.',warn:true}}));
  p.els['lib-all'].checked=true;p.els['lib-all'].fire('change');
  assert.equal(p.els['lib-chg'].textContent,'Request changes (3)');
  p.els['lib-chg'].fire('click');assert.equal(p.els['lib-chg-box'].hidden,false,'the note box opens');
  p.els['lib-chg-send'].fire('click');assert.equal(p.posts.length,0,'no note: nothing sent');assert.match(p.els['lib-bulk-msg'].textContent,/Write what the designer should change/);
  p.els['lib-chg-note'].value='  The fake person goes  ';p.els['lib-chg-send'].fire('click');
  assert.equal(p.els['lib-on'].disabled,true,'the bar waits while it sends');
  for(let i=0;i<10;i++)await p.settle();
  assert.deepEqual(p.posts.map(x=>[x.url,x.items,x.note]),[['/admin/design-library/changes',keys,'The fake person goes']]);
  assert.match(p.els['lib-bulk-msg'].textContent,/^Sent 2 designs to Eli: one task on My Day and an email\. 1 could not be sent back: template-3: Design not found/);
  assert.equal(p.parts['.lib-status'].textContent,'changes');assert.equal(p.parts['.lib-result'].textContent,'Sent back for changes.');
  assert.equal(p.els['lib-chg-box'].hidden,true);assert.equal(p.els['lib-chg-note'].value,'');assert.equal(p.els['lib-on'].disabled,false);
});
test('page script: more than 100 at once is refused before anything is sent',async()=>{
  const keys=Array.from({length:150},(_,i)=>'template-'+(i+1));
  const p=fakePage(keys,()=>({body:{ok:true,done:[],failed:[]}}));
  p.els['lib-match'].fire('click');p.els['lib-chg'].fire('click');p.els['lib-chg-note'].value='x';p.els['lib-chg-send'].fire('click');
  for(let i=0;i<5;i++)await p.settle();
  assert.equal(p.posts.length,0);assert.match(p.els['lib-bulk-msg'].textContent,/up to 100 designs at a time: 150 are selected/);
});

/* jtees.net's design tiles take the designer's 560px copy (jt-feed-thumbs.php):
   the homepage's eight full previews were 7.9 MB (2026-12-14). */
test('a card carries the designer thumbnail only from data/thumbs on design.jtees.net, else the picture', () => {
  const t = 'https://design.jtees.net/data/thumbs/readymade-159-6e4104-3717a04f35.webp';
  assert.equal(cleanDesignCard({ ...good, thumb: t }).thumb, t);
  assert.equal(cleanDesignCard({ ...good, thumb: t }).image, good.image, 'the full picture stays for share cards');
  for (const thumb of [undefined, '', 'javascript:alert(1)', 'https://evil.test/data/thumbs/x.webp', 'http://design.jtees.net/data/thumbs/x.webp',
    'https://design.jtees.net/data/library-previews/x.png', 'https://design.jtees.net/data/thumbs/x.png', 'https://design.jtees.net/data/thumbs/../x.webp',
    'https://design.jtees.net/data/thumbs/x.webp?a=1', 'https://user:pw@design.jtees.net/data/thumbs/x.webp', 'https://design.jtees.net/data/thumbs/a/b.webp', { href: t }]) {
    assert.equal(cleanDesignCard({ ...good, thumb }).thumb, good.image, String(thumb));
  }
});
test('the homepage shelf and the design gallery show the thumbnail', () => {
  const fs = require('node:fs'), path = require('node:path'), read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const shelf = read('public/assets/js/shop-feed.js');
  assert.match(shelf, /var pic = r\.thumb \|\| r\.image;/);
  assert.match(shelf, /img\.src = pic;/);
  assert.match(shelf, /var shots = \[pic\]\.concat/, 'leaving the mockups returns to the thumbnail');
  assert.doesNotMatch(shelf, /img\.src = r\.image/);
  const gallery = read('public/assets/js/design-gallery.js');
  assert.match(gallery, /var pic=r\.thumb\|\|r\.image;/);
  assert.match(gallery, /im\.src=pic;/);
  assert.match(gallery, /var images=\[pic\]\.concat/);
  assert.match(read('tools/lib/public-design-gallery.js'), /<img src="\$\{esc\(r\.thumb\|\|r\.image\)\}"/);
  assert.match(read('public/index.html'), /shop-feed\.js\?v=20261214a/, 'browsers fetch the new script');
});
