'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {notices,holiday,quarters}=require('../tools/lib/rewards-messages');
const base={tier:'Member',balance:500,shared:false};
test('only draft the applicable notice and avoid repeats',()=>{
  assert.equal(notices('2026-12-31',base,null).length,0);
  assert.match(notices('2027-01-01',base,null)[0].text,/3%/);
  assert.equal(notices('2027-01-01',{...base,paused:true},null).length,0);
  assert.equal(notices('2027-02-01',base,{...base,lastReminder:'2027-02'}).length,0);
  assert.equal(notices('2027-02-01',{...base,balance:499},base).length,0);
  assert.equal(notices('2027-02-01',base,base).length,1);
  const upgrade=notices('2027-02-01',{...base,tier:'Gold'},base);
  assert.equal(upgrade.length,1);
  assert.match(upgrade[0].text,/5%/);
});
test('shared business rates and offer terms',()=>{
  assert.match(notices('2027-01-01',{shared:true,tier:'Gold'},null)[0].text,/4%/);
  assert.equal(quarters.length,4);
  assert.equal(new Set(holiday.map(m=>m.id)).size,3);
  for (const m of holiday) {
    assert.match(m.text,/JTEES25.*\$100.*January 31, 2027.*1,000/);
    assert.ok(m.date>='2026-12-14' && m.date<='2027-01-31');
  }
});
