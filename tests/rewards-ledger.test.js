'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const R=require('../tools/lib/rewards');

const order={code:'TEST01',created_at:'2027-01-01T06:00Z',delivered_at:'2027-01-02T06:00Z',
  subtotal:500,discount:0,total:555,paid_amount:555,refunds:0,rewards_allowed:true};
const state=(orders,windows=[],date='2027-01-03')=>R.reconcile('retail',orders,windows,date,q=>q);

test('Chicago cutoff, exact rolling anniversary, exclusions and net spend',()=>{
  assert.equal(R.day('2027-01-01T05:59Z'),'2026-12-31');
  assert.equal(state([order]).balance,1500);
  assert.equal(state([order]).tier.name,'Gold');
  assert.equal(state([order],[],'2028-01-02').spend,0);
  assert.equal(state([order],[],'2028-01-02').balance,1500);
  for(const override of [{delivered_at:null},{paid_amount:500},{cancelled_at:true},{disputed:true},
    {rewards_allowed:null},{rewards_allowed:false},{written_off:1},{created_at:'2026-12-31'}]) {
    assert.equal(state([{...order,...override}]).balance,0);
  }
});
test('double periods do not stack and refunds claw back credit',()=>{
  const w={starts:'2027-01-01',ends:'2027-01-01'};
  assert.equal(state([order],[w,w]).balance,3000);
  assert.equal(state([{...order,paid_amount:455,refunds:100}]).balance,1200);
  const pending={...order,code:'TEST02',delivered_at:null,paid_amount:0,benefit:'redeem',cents:1000};
  assert.equal(state([{...order,paid_amount:0,refunds:555},pending]).balance,-1000);
  assert.equal(state([order,{...pending,cancelled_at:true}]).balance,1500);
});
test('campaign dates reject impossible, retroactive and reversed periods',()=>{
  for(const [s,e] of [['2027-02-29','2027-03-02'],['2027-02-03','2027-02-02'],['2027-01-01','2027-02-01']])
    assert.throws(()=>R.campaign(s,e,'2027-01-01'));
  R.campaign('2028-02-29','2028-02-29','2027-01-01');
});
test('campaign preview separates consent, suppression and remaining capacity',()=>{
  const person=(name,listIds=[7])=>({email:name+'@example.test',emailBlacklisted:false,listIds});
  const contacts=[person('a'),person('A'),person('b'),person('c',[]),person('d'),
    {...person('D'),emailBlacklisted:true},person('e')];
  const suppressed=[{email:' E@example.test '}];
  assert.deepEqual(R.campaignPreview(contacts,suppressed,'7',9999,0,200),
    {configured:true,contacts:3,approved:2,batch:1});
  assert.equal(R.campaignPreview(contacts,suppressed,undefined,0,0,200).batch,0);
  assert.equal(R.campaignPreview(contacts,suppressed,'7',0,200,200).batch,0);
  assert.equal(R.campaignPreview(contacts,suppressed,'7',10000,0,200).batch,0);
});
