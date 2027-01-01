'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),seasonal=require('../public/assets/js/seasonal-designs');
const now=new Date('2026-11-18T05:00:00Z');
const item=(id,name,collection='')=>({id,kind:'template',name,collection,image:'https://design.jtees.net/data/'+id+'.png',link:'https://design.jtees.net/editor.php?product_base=12&library=template-'+id,mockups:[],featured:false});
test('upcoming holidays mix rather than one collection taking every first slot',()=>{const r=seasonal.mixed([item(1,'Thanksgiving Turkey'),item(2,'Thankful Family'),item(3,'Family Christmas'),item(4,'Santa’s Favorite'),item(5,'Happy New Year')],now);assert.deepEqual(r.slice(0,3).map(r=>/thank|turkey/i.test(r.name)?'thanksgiving':/christmas|santa/i.test(r.name)?'christmas':'new-year'),['thanksgiving','christmas','new-year']);assert.equal(new Set(r.map(r=>r.id)).size,5);assert.deepEqual(r,seasonal.mixed(r,now));});
test('Chicago date, expired holidays and year rollover are respected',()=>{assert.equal(seasonal.day(now),'2026-11-17');assert.equal(seasonal.mixed([item(1,'Halloween Pumpkin')],now).length,0);assert.equal(seasonal.groups([item(1,'Happy New Year')],new Date('2026-12-30T18:00:00Z'))[0].holiday.id,'new-year');});
test('month-long occasions remain featured during the month and ambiguous asset names stay out',()=>{assert.equal(seasonal.mixed([item(1,'Black History Month')],new Date('2027-02-20T18:00:00Z')).length,1);assert.equal(seasonal.mixed([item(2,'Asset 99','Christmas')],now).length,0);});
test('evergreen owner features remain available when no seasonal artwork matches',()=>{const a=item(1,'Business Logo'),b={...item(2,'Wedding Design'),featured:true};assert.deepEqual(seasonal.order([a,b],now).map(r=>r.id),[2,1]);});
test('once its day has passed a holiday design goes behind the year-round ones, until it is coming up again',()=>{
 const jan=new Date('2027-01-01T18:00:00Z'),ids=(items,when)=>seasonal.order(items,when).map(r=>r.id);
 const items=[{...item(1,'Oh Deer','Christmas'),featured:true},item(2,'Pray On It','Faith & Church'),item(3,'Spooky Season'),item(4,'Mom Life'),item(5,'Graduation Yard Sign')];
 assert.deepEqual(ids(items,jan).slice(0,3).sort(),[2,4,5],'designs that sell all year lead, Mom and graduation ones too');
 assert.deepEqual(ids(items,jan).slice(3).sort(),[1,3]);
 assert.equal(ids(items,new Date('2027-11-10T18:00:00Z'))[0],1,'Christmas leads again in November');
 const past=seasonal.past(jan);assert.equal(past(item(6,'Valentine Lips')),false,'coming up');assert.equal(past(item(7,'Santa')),true);
 for(const n of ['Switch It Up','Bewitched','Santana Family Reunion','Merry-Go-Round'])assert.equal(past(item(8,n)),false,n);
 for(const n of ['Santa12','Santas Helper','Merry and Bright','Witchy Vibes'])assert.equal(past(item(9,n)),true,n);
});
module.exports={item,now};
