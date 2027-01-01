'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {renderGallery,registerPublicGallery}=require('../tools/lib/public-design-gallery');
const shell=fs.readFileSync(path.join(__dirname,'../public/shop-designs.html'),'utf8'),now=new Date('2026-11-18T05:00:00Z');
function item(id,name){return{id,kind:'template',name,collection:'Christmas',image:'https://design.jtees.net/data/'+id+'.png',link:'https://design.jtees.net/editor.php?product_base=12&library=template-'+id,mockups:[]};}
test('public design pages contain indexable artwork, structured data and exact editor links before JavaScript',()=>{const s=renderGallery(shell,[item(1,'Family Christmas')],'/shop-designs',{},now);assert.match(s,/<h2><a[^>]+>Family Christmas<\/a>/);assert.match(s,/library=template-1/);assert.match(s,/CollectionPage/);assert.match(s,/CreativeWork/);assert.match(s,/Featured for upcoming holidays/);assert.match(s,/href="\/clipart"/);assert.doesNotMatch(s,/Loading designs/);assert.match(s,/seasonal-designs\.js\?v=/);});
test('artwork text cannot break HTML or the structured-data script',()=>{const name='</script><img src=x onerror=alert(1)>',s=renderGallery(shell,[item(1,name)],'/shop-designs',{},now);assert.doesNotMatch(s,/<img src=x/);const raw=s.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1];assert.equal(JSON.parse(raw).mainEntity.itemListElement[0].item.name,name);});
test('clipart and seasonal landing pages filter content and provide unique SEO metadata',()=>{const clip={...item(2,'Christmas Tree'),kind:'clipart'},all=[item(1,'Family Christmas'),clip],a=renderGallery(shell,all,'/clipart',{},now);assert.match(a,/<title>Clipart/);assert.match(a,/canonical" href="https:\/\/www.jtees.net\/clipart/);assert.equal((a.match(/id="dg-grid"[^]*?<\/div><nav/)||[''])[0].includes('Family Christmas'),false);const b=renderGallery(shell,all,'/seasonal-designs',{},now);assert.match(b,/<title>Seasonal/);});
test('public pagination is crawlable and does not silently omit later records',()=>{const items=Array.from({length:55},(_,i)=>item(i+1,'Design '+(i+1))),s=renderGallery(shell,items,'/shop-designs',{},now);assert.match(s,/rel="next" href="\/shop-designs\?page=2"/);const next=renderGallery(shell,items,'/shop-designs',{page:'2'},now);assert.match(next,/rel="prev"/);assert.match(next,/canonical" href="https:\/\/www.jtees.net\/shop-designs\?page=2/);});
test('a failed public feed responds as unavailable rather than an empty successful catalog',async()=>{const routes=new Map();registerPublicGallery({get(p,f){routes.set(p,f);}},{read:async()=>{throw Error('offline');}});let status=200,body='';const res={status(n){status=n;return this;},set(){return this;},send(s){body=s;}};await routes.get('/shop-designs')({query:{}},res);assert.equal(status,503);assert.match(body,/temporarily unavailable/);});

test('a design in a kit has its button, the server card and the script card alike; others and a down kit have none',async()=>{
  const {registerDesignLibrary}=require('../tools/lib/design-library');
  const go=async kitLinks=>{const routes=new Map(),app={get(p,...f){routes.set(p,f.at(-1));},post(){},use(){}};
    const rows=[item(1,'Grad Crest'),item(2,'Plain'),{...item(3,'Clip'),kind:'clipart',link:'https://design.jtees.net/editor.php?product_base=12&library=clipart-3'}];
    registerDesignLibrary(app,{requireAdmin(){},requireInternalKey(){},isOwner:()=>true,rawBody:()=>()=>{},studioFetch:async()=>({ok:true,json:async()=>({ok:true,items:rows})}),kitLinks});
    let out;const res={set(){return res;},status(){return res;},json(b){out=b;}};await routes.get('/api/design-library')({},res);return out.items;};
  const items=await go(async()=>new Map([[1,'/kit?o=graduation&d=1'],[3,'/kit?o=graduation&d=3']]));
  assert.deepEqual(items.map(r=>r.kit),['/kit?o=graduation&d=1',undefined,undefined],'never on clipart, whose numbers are its own');
  assert.deepEqual((await go(async()=>{throw Error('down');})).map(r=>r.kit),[undefined,undefined,undefined]);
  const s=renderGallery(shell,items,'/shop-designs',{},now);
  assert.match(s,/<a class="dg-kit" data-from="design_kit" href="\/kit\?o=graduation&amp;d=1">Build a kit with this design<\/a>/);
  assert.doesNotMatch(s,/d=3"/);
});

test('the adult jokes are one section, opened only by choosing it: never in the full list, a search or a holiday',()=>{
  const adult={...item(1,"You Ain't Gettin' It — Rude Santa (Adult)"),collection:'Adult Jokes'},rest=item(2,'Family Christmas'),all=[adult,rest];
  for(const [route,q] of [['/shop-designs',{}],['/shop-designs',{q:'santa'}],['/seasonal-designs',{}],['/shop-designs',{collection:'Christmas'}]])
    assert.doesNotMatch(renderGallery(shell,all,route,q,now),/Rude Santa/,route+JSON.stringify(q));
  const s=renderGallery(shell,all,'/shop-designs',{collection:'Adult Jokes'},now);
  assert.match(s,/<h1>Adult jokes\.<\/h1>/);assert.match(s,/Rude Santa/);
  assert.doesNotMatch(s,/Family Christmas|dg-featured-grid/,'nothing else on that page');
  assert.match(s,/rel="canonical" href="https:\/\/www\.jtees\.net\/shop-designs\?collection=Adult%20Jokes"/);
  assert.match(renderGallery(shell,all,'/shop-designs',{collection:' adult jokes '},now),/Rude Santa/,'however the link is typed');
  const many=Array.from({length:55},(_,i)=>({...item(i+1,'Joke '+(i+1)),collection:'Adult Jokes'})),p2=renderGallery(shell,many,'/shop-designs',{collection:'Adult Jokes',page:'2'},now);
  assert.match(renderGallery(shell,many,'/shop-designs',{collection:'Adult Jokes'},now),/rel="next" href="\/shop-designs\?collection=Adult%20Jokes&amp;page=2"/,'the next page stays in the section');
  assert.match(p2,/rel="prev" href="\/shop-designs\?collection=Adult%20Jokes"/);assert.match(p2,/Joke 55</);
  const js=fs.readFileSync(path.join(__dirname,'../public/assets/js/design-gallery.js'),'utf8');
  assert.match(js,/\(c\?r\.collection===c:!window\.JteesSeasonal\.adult\(r\)\)/,'the browser lists them the same way');
  const nav=JSON.parse(fs.readFileSync(path.join(__dirname,'../public/assets/data/site-nav.json'),'utf8'));
  assert.ok(nav.menu.find(m=>m.label==='Designs').items.some(i=>i.label==='Adult Jokes'&&i.href==='/shop-designs?collection=Adult%20Jokes'));
});
