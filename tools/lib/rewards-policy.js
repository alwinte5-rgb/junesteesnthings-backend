'use strict';

/* Draft rewards policy, isolated from live checkout and payments.
 * Money is integer cents. Callers must supply trusted, reconciled order
 * facts and the shop-local calendar date, never customer input.
 * No I/O, balances, automatic enrollment, or feature activation here.
 */
const START = '2027-01-01';
const TIERS = Object.freeze({
  retail: Object.freeze([Object.freeze({name:'Member', minimum:0, rate:3}), Object.freeze({name:'Gold', minimum:50000, rate:5}), Object.freeze({name:'Platinum', minimum:150000, rate:7})]),
  business: Object.freeze([Object.freeze({name:'Business Partner', minimum:0, rate:2}), Object.freeze({name:'Silver', minimum:250000, rate:3}), Object.freeze({name:'Gold', minimum:500000, rate:4}), Object.freeze({name:'Platinum', minimum:1000000, rate:5})])
});
const CHRISTMAS = Object.freeze({code:'JTEES25', kind:'amount', value:25, min_order:100, max_uses:1000, once_per_customer:true, starts_at:'2026-12-14', expires:'2027-01-31'});
function cents(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Expected nonnegative integer cents');
  return n;
}
function date(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new RangeError('Expected shop-local date');
  const d = new Date(s + 'T00:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== s) throw new RangeError('Invalid date');
  return s;
}
function tierFor(account, qualifyingCents) {
  cents(qualifyingCents);
  if (!Object.hasOwn(TIERS, account)) throw new RangeError('Unknown account type');
  return TIERS[account].filter(t => qualifyingCents >= t.minimum).at(-1);
}
function rewardCents({account, qualifyingCents, netEligibleCents, orderDate, paidInFull, completed, excluded, doubleRewards = false}) {
  const t = tierFor(account, qualifyingCents);
  cents(netEligibleCents);
  date(orderDate);
  if (orderDate < START || paidInFull !== true || completed !== true || excluded !== false) return 0;
  // Round down to a whole cent; no float multiplication of money.
  return Number(BigInt(netEligibleCents) * BigInt(t.rate * (doubleRewards === true ? 2 : 1)) / 100n);
}
function firstBusinessDiscountCents(subtotalCents) {
  cents(subtotalCents);
  if (subtotalCents < 15000) return 0;
  return Math.min(7500, Number(BigInt(subtotalCents) * 15n / 100n));
}
function redemptionLimitCents(subtotalCents, availableCents) {
  cents(subtotalCents);
  cents(availableCents);
  if (availableCents < 500) return 0;
  const limit = Math.min(availableCents, Math.floor(subtotalCents / 5));
  return limit >= 500 ? limit : 0;
}
module.exports = { START, TIERS, CHRISTMAS, tierFor, rewardCents, firstBusinessDiscountCents, redemptionLimitCents };
