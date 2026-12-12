'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../tools/lib/rewards-policy');

test('retail and business tiers use independent exact thresholds', () => {
  for (const [account, amounts, rates] of [
    ['retail', [0,49999,50000,149999,150000], [3,3,5,5,7]],
    ['business', [0,249999,250000,499999,500000,999999,1000000], [2,2,3,3,4,4,5]]
  ]) assert.deepEqual(amounts.map(n => R.tierFor(account,n).rate), rates);
  assert.throws(() => R.tierFor('__proto__',0), RangeError);
  assert.throws(() => R.tierFor('retail',-1), RangeError);
});
test('only completed paid eligible orders since launch earn, with at most double rate', () => {
  const order = {account:'retail', qualifyingCents:150000, netEligibleCents:100000, orderDate:'2027-01-01', paidInFull:true, completed:true, excluded:false};
  assert.equal(R.rewardCents(order),7000);
  assert.equal(R.rewardCents({...order,doubleRewards:true}),14000);
  assert.equal(R.rewardCents({...order,doubleRewards:3}),7000);
  for (const override of [{orderDate:'2026-12-31'},{paidInFull:false},{completed:false},{excluded:true},{excluded:undefined}]) assert.equal(R.rewardCents({...order,...override}),0);
  assert.throws(() => R.rewardCents({...order,orderDate:'2027-02-30'}),RangeError);
  assert.throws(() => R.rewardCents({...order,netEligibleCents:1.5}),RangeError);
  assert.equal(R.rewardCents({...order,netEligibleCents:99}),6);
});
test('business first-order calculation has a floor and hard cap', () => {
  assert.equal(R.firstBusinessDiscountCents(14999),0);
  assert.equal(R.firstBusinessDiscountCents(15000),2250);
  assert.equal(R.firstBusinessDiscountCents(50000),7500);
  assert.equal(R.firstBusinessDiscountCents(500000),7500);
});
test('redemption cannot exceed balance or 20 percent; minimum five dollars', () => {
  assert.equal(R.redemptionLimitCents(10000,499),0);
  assert.equal(R.redemptionLimitCents(2499,10000),0);
  assert.equal(R.redemptionLimitCents(2500,10000),500);
  assert.equal(R.redemptionLimitCents(10000,900),900);
  assert.equal(R.redemptionLimitCents(10000,10000),2000);
});
test('Christmas specification is a single fixed-dollar code, not an activation', () => {
  assert.equal(R.CHRISTMAS.code,'JTEES25');
  assert.equal(R.CHRISTMAS.value * R.CHRISTMAS.max_uses,25000);
  assert.equal(R.CHRISTMAS.min_order,100);
  assert.equal(R.CHRISTMAS.once_per_customer,true);
  assert.equal(R.CHRISTMAS.expires,'2027-01-31');
});
