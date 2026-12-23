'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../tools/lib/gooten');
const P = require('../tools/lib/gooten-prices');
const O = require('../tools/lib/gooten-orders');

const ENV = { GOOTEN_RECIPE_ID: 'recipe', GOOTEN_PARTNER_BILLING_KEY: 'sec/ret+key=' };
/* Gooten's price answer: what it bills us is each line's PartnerPrice; its
   suggested retail (CustomerPrice, ItemsTotalPrice) is set the same here,
   since only the catalog comparison reads it. The SKU is the one asked for
   (fakeGooten fills in the one each request names). */
const est = (items, shipping, sku = 'MUG-11') => ({
  ItemsPrice: { Items: [{ SKU: sku, PartnerPrice: { Price: items }, CustomerPrice: { Price: items } }], ItemsTotalPrice: { Price: items } },
  ShippingPrice: { ShippingTotal: { Price: shipping } } });
const NOW = { pauseMs: 0 };   // no pause between batches in tests

test('price = 2 x item + standard shipping at cost; faster adds its difference at cost (owner, 2026-11-28)', () => {
  /* The velveteen blanket the owner test-ordered: $51.87 item, $13.49 standard. */
  assert.deepStrictEqual(P.firmPrice({ item: 51.87, std: 13.49, fast: 17.49 }), { price: 117.23, fastAdds: 4, overAdds: null });
  assert.deepStrictEqual(P.firmPrice({ item: 7.9, std: 5.49, fast: null }), { price: 21.29, fastAdds: null, overAdds: null });
  /* Overnight (owner, 2026-12-07: every Gooten speed) adds its own difference from standard. */
  assert.deepStrictEqual(P.firmPrice({ item: 51.87, std: 13.49, fast: 17.49, over: 39.991 }), { price: 117.23, fastAdds: 4, overAdds: 26.51 });
  assert.strictEqual(P.firmPrice({ item: 10, std: 5, over: 5 }).overAdds, null, 'overnight for no more than standard is no paid upgrade');
  assert.strictEqual(P.firmPrice({ item: 0, std: 5 }), null, 'no item cost is never a free item');
  assert.strictEqual(P.firmPrice({ item: 5, std: null }), null, 'no shipping figure is never free shipping');
  assert.strictEqual(P.firmPrice({ item: 10, std: 5, fast: 4 }).fastAdds, null, "a faster speed that costs less is no paid upgrade");
  assert.strictEqual(P.firmPrice({ item: 10, std: 5, fast: 5 }).fastAdds, null, "nor one that costs the same: +\$0.00 is never offered as faster");
  assert.strictEqual(P.firmPrice({ item: 10, std: 5, fast: 5.01 }).fastAdds, 0.01);
  assert.strictEqual(P.upCent(0.1 + 0.2), 0.3, 'float noise does not add a cent');
  assert.strictEqual(P.upCent(1.001), 1.01, 'a part cent rounds up, never down');
});

test('Gooten products ship to the lower 48 only', () => {
  for (const s of ['IL', 'ca', 'DC', 'ME ']) assert.ok(P.shipsTo(s), s);
  for (const s of ['AK', 'HI', 'PR', 'GU', '', null]) assert.ok(!P.shipsTo(s), String(s));
  assert.ok(P.PROBES.every((p) => P.shipsTo(p.state)), 'every probe is in the lower 48');
});

test('a SKU is priced from the dearest address, and every standard answer is required', async () => {
  /* A remote town (the Keys) can cost more than any capitol in its state. */
  const ship = { Olympia: 9, Sacramento: 8, Helena: 11.5, Austin: 7, Miami: 10, Augusta: 12.25, Bismarck: 9.5, 'Key West': 13.1, Ely: 12.9, 'Fort Kent': 11 };
  const asked = [];
  const api = { price: async (items, to, speed) => {
    asked.push(`${to.state}:${speed}`);
    assert.deepStrictEqual(items, [{ sku: 'MUG-11', qty: 1 }]);
    return est(7.9, speed === 'standard' ? ship[to.city] : ship[to.city] + 6);
  } };
  assert.deepStrictEqual(P.PROBES.map((p) => p.city).sort(), Object.keys(ship).sort(), 'every probe is priced, the remote towns too');
  const q = await P.quoteSku(api, 'MUG-11', NOW);
  assert.deepStrictEqual(q, { item: 7.9, retail: 7.9, std: 13.1, fast: 19.1, dearest: "Key West, FL", itemVaries: false, fastMixed: false, fastFirmNo: false, fastUnsure: false, skipped: [], fastOff: [],
    over: 19.1, overMixed: false, overFirmNo: false, overUnsure: false, overOff: [] });
  await assert.rejects(P.quoteSku(api, "MUG-11", { ...NOW, probes: [] }), /no addresses/, "an empty address list is a clear refusal, not a crash");
  assert.strictEqual(asked.length, P.PROBES.length * 3, 'standard, expedited and overnight to every address');
  assert.deepStrictEqual([...new Set(asked.map((a) => a.split(':')[1]))], ['standard', 'expedited', 'overnight']);

  const oneDown = { price: async (items, to, speed) => {
    if (to.state === 'MT' && speed === 'standard') throw new G.GootenError('Gooten answered 500.', 'refused');
    return est(7.9, 5);
  } };
  await assert.rejects(P.quoteSku(oneDown, 'MUG-11', NOW), /500/, 'a missing address could be the dearest one');

  const noFast = { price: async (items, to, speed) => {
    if (speed === 'expedited' && to.state === 'TX') throw new G.GootenError('No expedited.', 'refused', 200, true);
    return est(7.9, 5);
  } };
  assert.strictEqual((await P.quoteSku(noFast, 'MUG-11', NOW)).fast, null, 'faster is offered only when every address has it');
  const noOver = { price: async (items, to, speed) => {
    if (speed === 'overnight' && to.state === 'TX') throw new G.GootenError('Overnight not available.', 'refused', 200, true);
    return est(7.9, speed === 'standard' ? 5 : 9);
  } };
  const qo = await P.quoteSku(noOver, 'MUG-11', NOW);
  assert.deepStrictEqual([qo.fast, qo.over, qo.overFirmNo, qo.overMixed], [9, null, true, true], 'each speed stands on its own: overnight refused at one address takes only overnight away');
  /* Overnight Gooten did not answer (a server error, a throttle) never fails the size (code review 2026-12-07). */
  for (const down of [new G.GootenError('Gooten answered 503.', 'refused', 503), new G.GootenError('Gooten answered 429.', 'refused', 429)]) {
    const overDown = { price: async (items, to, speed) => {
      if (speed === 'overnight' && to.state === 'WA') throw down;
      return est(7.9, speed === 'standard' ? 5 : 9);
    } };
    const qd = await P.quoteSku(overDown, 'MUG-11', NOW);
    assert.deepStrictEqual([qd.std, qd.fast, qd.over, qd.overUnsure, qd.overFirmNo], [5, 9, null, true, false], `overnight ${down.status}: standard and expedited still priced, overnight unsure`);
  }
  const fastDown = { price: async (items, to, speed) => {
    if (speed === 'expedited' && to.state === 'WA') throw new G.GootenError('Gooten answered 503.', 'refused', 503);
    return est(7.9, 5);
  } };
  await assert.rejects(P.quoteSku(fastDown, 'MUG-11', NOW), /503/, 'expedited keeps its rule: no answer fails the size');

  const empty = { price: async () => ({}) };
  await assert.rejects(P.quoteSku(empty, 'MUG-11', NOW), /no standard price/);
});

test('a size is priced from its dearest colour, so one price covers every colour', () => {
  const GD = require('../tools/lib/gooten-designer');
  const rows = [
    { sku: 'TEE-M-White', cost: 9.5, options: 'Size: M, Color: White' },
    { sku: 'TEE-M-Heather', cost: 11.25, options: 'Size: M, Color: Heather' },
    { sku: 'TEE-M-Black', cost: 10, options: 'Size: M, Color: Black' },
    { sku: 'TEE-L-White', cost: 9.5, options: 'Size: L, Color: White' },
    { sku: 'TEE-L-Black', cost: 9.5, options: 'Size: L, Color: Black' },
    { sku: 'TEE-XL-White', cost: 9.5, options: 'Size: XL, Color: White' },
    { sku: 'TEE-XL-Red', cost: null, options: 'Size: XL, Color: Red' },
  ];
  const [m, l, xl] = GD.pickSkus(rows).picked;
  assert.strictEqual(m.sku, 'TEE-M-White', 'the designer still shows white');
  const C = ['Color'];
  assert.deepStrictEqual(P.dearestSku(m), { sku: 'TEE-M-Heather', varies: true, unknown: false, noCost: [], differs: C, left: [] });
  assert.deepStrictEqual(P.dearestSku(l), { sku: 'TEE-L-White', varies: false, unknown: false, noCost: [], differs: C, left: [] }, 'a tie keeps white');
  assert.deepStrictEqual(P.dearestSku(xl), { sku: 'TEE-XL-White', varies: false, unknown: true, noCost: ['TEE-XL-Red'], differs: C, left: [] });
  assert.deepStrictEqual(P.dearestSku({ sku: 'ONLY' }), { sku: 'ONLY', varies: false, unknown: false, noCost: [], differs: [], left: [] });

  /* A colour whose SKU the shop cannot take cannot be ordered here, so it must
     not be the one a size is priced from (and so stop the size being priced). */
  const [s] = GD.pickSkus([
    { sku: 'TEE#S-Heather', cost: 11.25, options: 'Size: S, Color: Heather' },
    { sku: 'TEE-S-White', cost: 9.5, options: 'Size: S, Color: White' },
    { sku: 'TEE-S-Black', cost: 10, options: 'Size: S, Color: Black' },
  ]).picked;
  assert.deepStrictEqual(P.dearestSku(s), { sku: 'TEE-S-Black', varies: true, unknown: false, noCost: [], differs: C, left: ['TEE#S-Heather'] });
  const [bad] = GD.pickSkus([{ sku: 'TEE#S', cost: 9, options: 'Size: S, Color: White' }]).picked;
  assert.strictEqual(P.dearestSku(bad).sku, 'TEE#S', 'with no colour the shop can take, the size still fails by name');

  /* A tie never follows Gooten's row order (a reorder would move an approval):
     the stored SKU first, then pickSkus's white, then the lowest SKU. */
  const tie = [
    { sku: 'TEE-W', cost: null, options: 'Size: M, Color: White' },
    { sku: 'TEE-N', cost: 10, options: 'Size: M, Color: Navy' },
    { sku: 'TEE-K', cost: 10, options: 'Size: M, Color: Black' },
  ];
  const [t1] = GD.pickSkus(tie).picked, [t2] = GD.pickSkus([tie[0], tie[2], tie[1]]).picked;
  assert.strictEqual(P.dearestSku(t1).sku, 'TEE-K');
  assert.strictEqual(P.dearestSku(t2).sku, 'TEE-K', 'the same pick whatever order Gooten lists them in');
  assert.strictEqual(P.dearestSku(t1, ['TEE-N']).sku, 'TEE-N', 'the SKU the size is stored under keeps it');
  assert.strictEqual(P.dearestSku(t2, ['TEE-N']).sku, 'TEE-N');
  assert.strictEqual(P.dearestSku(t1, ['TEE-W']).sku, 'TEE-K', 'a stored SKU with no cost is not picked over a known dearest (the run asks about it)');

  /* What varies within a size, beyond colour, is named. */
  const [tech] = GD.pickSkus([
    { sku: 'CAP-DTG', cost: 9, options: 'Size: One, Color: Black, Decoration Technique: DTG' },
    { sku: 'CAP-EMB', cost: 14, options: 'Size: One, Color: Black, Decoration Technique: Embroidery' },
  ]).picked;
  assert.deepStrictEqual(P.dearestSku(tech).differs, ['Decoration Technique']);
});


test('a throttle or a timeout on faster shipping fails the size; only Gooten saying no means "none"', async () => {
  const failing = (err) => ({ price: async (items, to, speed) => {
    if (speed === 'expedited' && to.state === 'FL') throw err;
    return est(7.9, 5);
  } });
  for (const [why, err] of [
    ['a 429 throttle', new G.GootenError('Gooten answered 429.', 'refused', 429)],
    ['a 500', new G.GootenError('Gooten answered 500.', 'refused', 500)],
    ['a 500 that says HadError', new G.GootenError('Gooten refused that.', 'refused', 500, true)],
    ['a key refusal', new G.GootenError('Bad key.', 'refused', 401, true)],
    ['a 200 that is not JSON (a proxy page)', new G.GootenError('Gooten answered 200.', 'refused', 200)],
    ['a 400 with no words of Gooten’s', new G.GootenError('Gooten answered 400.', 'refused', 400)],
    ['a timeout', new G.GootenError('Gooten did not answer in time.', 'unknown')],
    ['a bug', new TypeError('boom')],
  ]) await assert.rejects(P.quoteSku(failing(err), 'MUG-11', NOW), undefined, `${why} is no answer, so the stored faster figure must stay`);
  await assert.rejects(P.quoteSku(failing(new G.GootenError('Gooten answered 429.', 'refused', 429)), 'MUG-11', NOW), /expedited to Miami, FL: Gooten answered 429/,
    'the failure says which speed and address');
  for (const err of [new G.GootenError('ShipType not available.', 'refused', 200, true), new G.GootenError('No such ship type.', 'refused', 400, true)]) {
    assert.strictEqual((await P.quoteSku(failing(err), 'MUG-11', NOW)).fast, null, `Gooten’s own answer: ${err.message}`);
  }
  /* Through the real client: a well-formed answer with no faster figure is Gooten saying no. */
  const client = (fast) => G.client({ env: ENV, fetcher: async (u, o) => {
    const speed = JSON.parse(o.body).Items[0].ShipType;
    return speed === 'Standard' ? { status: 200, json: async () => est(7.9, 5) } : fast();
  } });
  assert.strictEqual((await P.quoteSku(client(() => ({ status: 200, json: async () => ({}) })), 'MUG-11', NOW)).fast, null);
  await assert.rejects(P.quoteSku(client(() => ({ status: 200, json: async () => { throw new SyntaxError('html'); } })), 'MUG-11', NOW), /Gooten answered 200/);
  await assert.rejects(P.quoteSku(client(() => ({ status: 429, json: async () => ({ HadError: true }) })), 'MUG-11', NOW), /429|refused/);
});

test('an approval stands only while it still covers what Gooten sells and charges', () => {
  const ok = { price: '21.29', approved_price: '21.29', fast_adds: '6.00', approved_fast: '6.00' };
  assert.strictEqual(P.standing({ price: '21.29', approved_price: null }), 'new');
  assert.strictEqual(P.standing(ok), 'ok');
  assert.strictEqual(P.standing({ ...ok, fast_adds: null, approved_fast: null }), 'ok');
  assert.strictEqual(P.standing({ ...ok, price: '20.00' }), 'ok', 'a cheaper Gooten keeps the approved price');
  assert.strictEqual(P.standing({ ...ok, fast_adds: '5.00' }), 'ok', 'cheaper faster shipping keeps it too');
  assert.deepStrictEqual(P.changes({ ...ok, price: '22.00' }), { price: true, fast: null, over: null });
  assert.deepStrictEqual(P.changes({ ...ok, fast_adds: '7.00' }), { price: false, fast: 'risen', over: null });
  /* Gooten's days, proving faster (3 < 6) and overnight (1 < 3) sooner. */
  const days = { std_days: 6, fast_days: 3, over_days: 1 };
  assert.deepStrictEqual(P.changes({ ...ok, ...days, approved_fast: null }), { price: false, fast: 'new', over: null }, 'a faster speed never approved is not approved');
  assert.deepStrictEqual(P.changes({ ...ok, approved_fast: null }), { price: false, fast: null, over: null }, 'one the days do not prove sooner is never asked for (code review 2026-12-07)');
  assert.deepStrictEqual(P.changes({ ...ok, ...days, over_days: 3, over_adds: '20.00' }), { price: false, fast: null, over: null }, 'overnight no sooner than the expedited sold: not asked for');
  assert.deepStrictEqual(P.changes({ ...ok, ...days, over_days: 4, over_adds: '20.00', approved_fast: '5.00' }), { price: false, fast: 'risen', over: null },
    'judged as it would sell once approved: expedited sells again, and overnight (4 days) is not sooner than it');
  assert.deepStrictEqual(P.changes({ ...ok, std_days: 6, fast_days: 3, over_days: 3, approved_fast: null, over_adds: '20.00' }), { price: false, fast: 'new', over: null },
    'expedited and overnight both new, overnight no sooner than expedited: only expedited is asked for (it alone would sell)');
  assert.deepStrictEqual(P.changes({ ...ok, ...days, fast_adds: '6.00', approved_fast: null, over_adds: '4.00' }), { price: false, fast: null, over: 'new' },
    'overnight cheaper and sooner: only overnight is asked for, as only it would sell');
  assert.deepStrictEqual(P.changes({ ...ok, fast_adds: null }), { price: false, fast: 'gone', over: null }, 'an approved faster speed Gooten no longer sells');
  const night = { ...ok, over_adds: '20.00', approved_over: '20.00' };
  assert.strictEqual(P.standing(night), 'ok');
  assert.deepStrictEqual(P.changes({ ...night, over_adds: '21.00' }), { price: false, fast: null, over: 'risen' });
  assert.deepStrictEqual(P.changes({ ...ok, ...days, over_adds: '20.00' }), { price: false, fast: null, over: 'new' }, 'overnight Gooten now sells was never approved');
  assert.deepStrictEqual(P.changes({ ...night, over_adds: null }), { price: false, fast: null, over: 'gone' });
  assert.strictEqual(P.standing({ ...ok, over_adds: '20.00' }), 'ok', 'overnight with no days: the approval stands');
  for (const r of [{ ...ok, price: '22.00' }, { ...ok, fast_adds: '7.00' }, { ...ok, ...days, approved_fast: null }, { ...ok, fast_adds: null },
    { ...night, over_adds: '21.00' }, { ...ok, ...days, over_adds: '20.00' }, { ...night, over_adds: null }]) {
    assert.strictEqual(P.standing(r), 'changed', JSON.stringify(r));
  }
});

test('delivery days: the most days each speed and the making take; anything unclear is no figure', () => {
  const opt = (m, max, est) => ({ MethodType: m, MaxDays: max, EstBusinessDaysTilDelivery: est });
  assert.deepStrictEqual(G.shipDays({ Result: [{ ShipOptions: [opt('Standard', 8, 5), opt('Expedited', 3, 3), opt('Overnight', 2, 2)],
    ProductionTimesOptions: [{ MinDays: 2, MaxDays: 4 }] }] }), { std: 8, fast: 3, over: 2, make: 4 }, 'MaxDays, not the average');
  assert.deepStrictEqual(G.shipDays({ Result: [{ ShipOptions: [opt('Standard', null, 6)] }] }), { std: 6, fast: null, over: null, make: null }, 'the estimate when no maximum is given');
  assert.deepStrictEqual(G.shipDays({ Result: [
    { ShipOptions: [opt('Standard', 5), opt('Expedited', 2)], ProductionTimesOptions: [{ MaxDays: 3 }] },
    { ShipOptions: [opt('Standard', 7)], ProductionTimesOptions: [{ MaxDays: 5 }] }] }), { std: 7, fast: null, over: null, make: 5 },
  'items made in two places: the slowest decides, and faster only if every parcel has it');
  for (const bad of [null, {}, { Result: [] }, { Result: 'x' }]) assert.deepStrictEqual(G.shipDays(bad), { std: null, fast: null, over: null, make: null });
  for (const v of [0, -1, 61, 2.5, '7x', null, true, [5], '', ' ']) assert.strictEqual(G.shipDays({ Result: [{ ShipOptions: [opt('Standard', v)] }] }).std, null, `${JSON.stringify(v)} days`);
  assert.strictEqual(G.shipDays({ Result: [{ ShipOptions: [opt('Standard', ' 6 ')] }] }).std, 6, 'a plain number as text');
  assert.strictEqual(G.shipDays({ Result: [{ ShipOptions: [opt('Standard', 0, 4)] }] }).std, 4, 'a MaxDays that is no figure falls back to the estimate');
  /* Gooten's own documented example answer, as its page shows it. */
  const doc = { Result: [{ SKUs: ['Apparel-DTG-TShirt-Bella-6400-M-BlackHeather-Womens-CFCB'], ShipOptions: [
    { CarrierName: 'Standard', MethodType: 'Standard', Name: 'Standard', Price: { Price: 0, CurrencyCode: 'USD' }, Id: 1, EstBusinessDaysTilDelivery: 5, MethodId: 3, MinDays: 5, MaxDays: 8 },
    { CarrierName: 'Expedited', MethodType: 'Expedited', Name: 'Expedited', Price: { Price: 0, CurrencyCode: 'USD' }, Id: 2, EstBusinessDaysTilDelivery: 3, MethodId: 5, MinDays: 2, MaxDays: 3 },
    { CarrierName: 'Overnight', MethodType: 'Overnight', Name: 'Overnight', Price: { Price: 0, CurrencyCode: 'USD' }, Id: 3, EstBusinessDaysTilDelivery: 2, MethodId: 7, MinDays: 1, MaxDays: 2 }],
  ProductionTimesOptions: [{ MinDays: 4, MaxDays: 4, AverageDays: 4, TopRangePercent: 0 }] }], StandardSurcharge: 0, ExpeditedSurcharge: 0, OvernightSurcharge: 0 };
  assert.deepStrictEqual(G.shipDays(doc), { std: 8, fast: 3, over: 2, make: 4 }, 'Gooten’s documented answer reads as it should');
});

test('/api/pricing-rules publishes Gooten’s approved sizes from a synchronous route', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /app\.get\('\/api\/pricing-rules', requireInternalKey, gootenForSale, \(req, res\) => \{/,
    'behind the internal key, and not async: Express 4 answers a throw in a plain handler with a 500');
  assert.match(src, /gooten: req\.gootenForSale,/);
  assert.match(src, /const gootenForSale = \(req, _res, next\) => \{\s*require\('\.\/tools\/lib\/gooten-prices'\)\.saleTable\(pool\)/);
});

test('delivery days are read through the client, and no answer is null, never a failed size', async () => {
  const seen = [];
  const api = G.client({ env: ENV, fetcher: async (u, o) => { seen.push([String(u), JSON.parse(o.body)]); return { status: 200, json: async () => shipOpts({ std: 7, fast: 2, make: 3 }) }; } });
  assert.deepStrictEqual(await P.shipDaysFor(api, 'MUG-11', { probe: P.PROBES[4] }), { std: 7, fast: 2, over: 2, make: 3 });
  assert.match(seen[0][0], /\/api\/v\/5\/source\/api\/shippingprices\/\?recipeid=/);
  assert.deepStrictEqual(seen[0][1], { ShipToPostalCode: '33133', ShipToCountry: 'US', ShipToState: 'FL', CurrencyCode: 'USD', Items: [{ SKU: 'MUG-11', Quantity: 1 }] });
  for (const reply of [{ status: 429, json: async () => ({}) }, { status: 200, json: async () => ({ HadError: true }) }, { status: 200, json: async () => ({}) }]) {
    const a = G.client({ env: ENV, fetcher: async () => reply });
    assert.strictEqual(await P.shipDaysFor(a, 'MUG-11'), null);
  }
  await assert.rejects(P.shipDaysFor(api, 'MUG-11', { stopped: () => true }), /replaced/);
  await assert.rejects(P.shipDaysFor({ shipOptions: async () => { throw new TypeError('bug'); } }, 'MUG-11'), TypeError, 'a bug is not hidden');
});

test('what the designer may sell: approved, Gooten no dearer, still listed; faster only approved, no dearer and proven sooner', () => {
  const ok = { price: '21.29', approved_price: '21.29', fast_adds: '6.00', approved_fast: '6.00', std_days: 6, fast_days: 3, missing_since: null };
  assert.deepStrictEqual(P.forSale(ok), { price: 21.29, fast: 6, over: null });
  assert.deepStrictEqual(P.forSale({ ...ok, price: '19.00' }), { price: 21.29, fast: 6, over: null }, 'a cheaper Gooten keeps the approved price');
  assert.strictEqual(P.forSale({ ...ok, price: '22.00' }), null, 'a dearer Gooten stops the size until approved again');
  assert.strictEqual(P.forSale({ ...ok, approved_price: null }), null);
  assert.strictEqual(P.forSale({ ...ok, missing_since: new Date() }), null, 'a SKU Gooten’s last list left out');
  assert.strictEqual(P.forSale({ ...ok, approved_price: '0' }), null);
  assert.strictEqual(P.forSale({ ...ok, price: null }), null, 'no price from Gooten on the row: not sold');
  for (const [why, row] of [['never approved', { approved_fast: null }], ['Gooten no longer sells it', { fast_adds: null }], ['dearer now', { fast_adds: '6.50' }],
    ['no days', { std_days: null }], ['no faster days', { fast_days: null }], ['not sooner', { fast_days: 6 }], ['slower', { fast_days: 7 }]]) {
    assert.deepStrictEqual(P.forSale({ ...ok, ...row }), { price: 21.29, fast: null, over: null }, why);
  }
  assert.strictEqual(P.fasterProven({ std_days: '6', fast_days: '3' }), true);
  /* Overnight the same way, and sooner than the speed below it a customer is offered. */
  const night = { ...ok, over_adds: '20.00', approved_over: '20.00', over_days: 1 };
  assert.deepStrictEqual(P.forSale(night), { price: 21.29, fast: 6, over: 20 });
  for (const [why, row] of [['never approved', { approved_over: null }], ['Gooten no longer sells it', { over_adds: null }], ['dearer now', { over_adds: '20.50' }],
    ['no overnight days', { over_days: null }], ['not sooner than expedited', { over_days: 3 }], ['slower than expedited', { over_days: 4 }], ['no standard days', { std_days: null }]]) {
    assert.strictEqual(P.forSale({ ...night, ...row }).over, null, why);
  }
  assert.deepStrictEqual(P.forSale({ ...night, approved_fast: null, over_days: 4 }), { price: 21.29, fast: null, over: 20 },
    'with no expedited offered, overnight need only beat standard');
  /* Overnight no dearer than expedited and sooner (code review 2026-12-07): never Fastest for less than Faster. */
  const cheap = { ...night, over_adds: '4.00', approved_over: '4.00' };
  assert.deepStrictEqual(P.forSale(cheap), { price: 21.29, fast: null, over: 4 }, 'expedited that costs more than overnight is no upgrade: overnight alone');
  assert.deepStrictEqual(P.forSale({ ...cheap, over_adds: '6.00', approved_over: '6.00' }), { price: 21.29, fast: null, over: 6 }, 'the same price too');
  assert.deepStrictEqual(P.forSale({ ...cheap, over_days: 3 }), { price: 21.29, fast: 6, over: null }, 'overnight not sooner: expedited stays, overnight goes');
  assert.strictEqual(P.forSale({ ...night, fast_days: 6, over_days: 6 }).over, null, 'nor when it is no sooner than standard');
});

test('the designer’s table: approved sizes by product and size key, the dearest of a size’s rows, never a guessed one', async () => {
  const row = (o) => ({ product_id: 186, size_key: 'K11', price: '21.29', approved_price: '21.29', fast_adds: '6.00', approved_fast: '6.00',
    missing_since: null, std_days: 6, fast_days: 3, make_days: 4, ...o });
  let q = '';
  const pool = (rows) => ({ query: async (sql) => { q = sql; return { rows }; } });
  const t = await P.saleTable(pool([row(), row({ size_key: 'K15', approved_price: '24.00', price: '23.00', fast_adds: null, approved_fast: null }),
    row({ sku: 'other', approved_price: '22.50', price: '22.50', fast_days: 2, make_days: null }),
    row({ product_id: 7, size_key: 'K', price: '30.00', approved_price: '25.00' }),
    /* A size with one colour fine and another dearer at Gooten than approved, or never approved. */
    row({ size_key: 'K20', approved_price: '20.00', price: '20.00' }), row({ sku: 'dark', size_key: 'K20', approved_price: '22.00', price: '25.00' }),
    row({ size_key: 'K30', approved_price: '20.00', price: '20.00' }), row({ sku: 'new', size_key: 'K30', approved_price: null, price: '21.00' }),
    /* A colour Gooten's last list left out neither sells nor stops its size. */
    row({ size_key: 'K40', approved_price: '30.00', price: '30.00' }), row({ sku: 'gone', size_key: 'K40', approved_price: null, price: '35.00', missing_since: new Date() })]));
  assert.match(q, /WHERE size_key <> ''/, 'a row from before sizes were keyed cannot be matched, so it is not sold');
  assert.match(q, /over_adds, approved_over,[\s\S]*over_days/, 'overnight is read with the rest');
  /* Overnight: a size sells it only if every row of it does, at the dearest, with the slowest days. */
  const n = (o) => row({ size_key: 'N', over_adds: '20.00', approved_over: '20.00', over_days: 1, ...o });
  const night = (await P.saleTable(pool([n(), n({ sku: 'b', over_adds: '21.00', approved_over: '21.00', over_days: 2 })]))).products[186].N;
  assert.deepStrictEqual([night.over, night.over_days], [21, 2]);
  const part = (await P.saleTable(pool([n(), n({ sku: 'b', over_adds: null, approved_over: null })]))).products[186].N;
  assert.deepStrictEqual([part.over, part.fast], [null, 6], 'one colour without overnight takes it off the size, not faster shipping');
  await P.saleTable(pool([row()]));
  assert.doesNotMatch(q, /approved_price IS NOT NULL/, 'every row of a size is read, approved or not');
  assert.deepStrictEqual(t.products, {
    186: {
      K11: { price: 22.5, fast: 6, over: null, std_days: 6, fast_days: 3, over_days: null, make_days: null },
      K15: { price: 24, fast: null, over: null, std_days: 6, fast_days: 3, over_days: null, make_days: 4 },
      K40: { price: 30, fast: 6, over: null, std_days: 6, fast_days: 3, over_days: null, make_days: 4 },
    },
  }, 'two rows of one size: the higher price, faster only if both offer it, the slowest days (unknown if any is); a dearer Gooten is not sold; '
    + 'one colour dearer than approved or not approved stops its whole size, never leaving it at the cheaper colour’s price');
  assert.ok(t.lower48.includes('IL') && !t.lower48.includes('AK') && !t.lower48.includes('HI') && !t.lower48.includes('PR'));
  await assert.rejects(P.saleTable({ query: async () => { throw new Error('down'); } }), /down/, 'the route leaves Gooten out on an error');
});

test('helpers can never work out or approve prices, even with Send to Gooten on', () => {
  const STAFF = require('../tools/lib/staff');
  const helper = (perms) => ({ kind: 'staff', id: 1, perms });
  for (const p of ['/admin/gooten/prices', '/admin/gooten/prices/approve']) {
    assert.ok(!STAFF.mayUseRoute(helper({ 'gooten.send': 'on', 'quotes.view': 'on', 'production.stage': 'on' }), 'POST', p), p);
  }
});

/* ── The routes and the card ──────────────────────────────────────────── */

const catalog = { 'product-catalog': [{ name: 'Drinkware', items: [{ type: 'product', product_id: 186, name: 'Accent Mugs' }] }] };
const answer = (json, status = 200) => ({ status, ok: status < 300, json: async () => json });
/** Gooten's shipping options answer (gooten.js shipOptions): standard up to
 *  `std` business days, expedited up to `fast`, overnight up to `over`, made in up to `make`. */
const shipOpts = ({ std = 6, fast = 3, over = 2, make = 4 } = {}) => ({ Result: [{ SKUs: ['X'],
  ShipOptions: [{ MethodType: 'Standard', MinDays: std - 1, MaxDays: std, EstBusinessDaysTilDelivery: std, Price: { Price: 5 } },
    ...(fast == null ? [] : [{ MethodType: 'Expedited', MinDays: fast - 1, MaxDays: fast, EstBusinessDaysTilDelivery: fast, Price: { Price: 9 } }]),
    ...(over == null ? [] : [{ MethodType: 'Overnight', MinDays: over, MaxDays: over, EstBusinessDaysTilDelivery: over, Price: { Price: 20 } }])],
  ProductionTimesOptions: [{ MinDays: make, MaxDays: make }] }] });
/** A fake Gooten: the catalog, these variants, `price(sku, to, speed)` for each
 *  price call, and `days(sku, body)` for each shipping options call. */
const fakeGooten = (variants, price = () => ({}), days = () => answer(shipOpts())) => async (u, opts) => {
  const url = String(u);
  if (url.includes('catalog.json')) return answer(catalog);
  if (url.includes('productvariants')) return answer({ ProductVariants: variants });
  if (url.includes('shippingprices')) { const b = JSON.parse(opts.body); return days(b.Items[0].SKU, b); }
  const body = JSON.parse(opts.body);
  const r = await price(body.Items[0].SKU, body.ShipToAddress, body.Items[0].ShipType);
  /* Each answer line names the SKU its request line asked for, as Gooten's does. */
  if (!r || typeof r.json !== 'function') return r;
  const read = r.json;
  return { ...r, json: async () => {
    const j = await read();
    const lines = j && j.ItemsPrice && Array.isArray(j.ItemsPrice.Items) ? j.ItemsPrice.Items : null;
    if (lines) lines.forEach((l, i) => { if (body.Items[i]) l.SKU = body.Items[i].SKU; });
    return j;
  } };
};
const MUG = [{ Sku: 'MUG-11', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }] }];

/* superseded: rows a size's own clean-up removes (other colours of it);
   deleted: the rows the end-of-run clean-up removes (SKUs Gooten no longer lists);
   lookup: the row an approve or withdraw that changed nothing finds;
   stored: the rows already stored for the product ({ sku, checked_at, ship_fast, fast_adds, fast_checked_at, ship_over, over_adds, over_checked_at,
     approved_price, notes, std_days, fast_days, over_days, make_days });
   marked: the rows the two-check clean-up marks as left out of Gooten's list this time;
   cleanupFails: the size's own clean-up hits a database error. */
function harness({ rows = [], may = true, updateCount = 1, deleted = [], superseded = [], marked = [], lookup = null, stored = [],
  cleanupFails = false, fetcher = fakeGooten(MUG), beforeQuery = async () => {} } = {}) {
  const routes = {}, sql = [];
  const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
  const pool = { query: async (q, params) => {
    await beforeQuery(q);
    sql.push({ q, params });
    if (/^\s*SELECT \* FROM gooten_prices/.test(q)) return { rows };
    if (/^\s*SELECT price, fast_adds, over_adds, approved_price FROM gooten_prices/.test(q)) return { rows: lookup ? [lookup] : [] };
    if (/^\s*SELECT sku, checked_at, ship_fast, fast_adds, fast_checked_at, ship_over, over_adds, over_checked_at, approved_price, notes,\s+std_days, fast_days, over_days, make_days FROM gooten_prices/.test(q)) return { rows: stored };
    if (/^\s*UPDATE gooten_prices SET missing_since = NOW\(\)/.test(q)) return { rows: marked, rowCount: marked.length };
    if (/^\s*UPDATE gooten_prices/.test(q)) return { rows: [], rowCount: updateCount };
    if (/^\s*DELETE FROM gooten_prices WHERE product_id = \$1 AND sku <> \$2/.test(q)) {
      if (cleanupFails) throw new Error('connection reset');
      return { rows: superseded, rowCount: superseded.length };
    }
    if (/^\s*DELETE FROM gooten_prices/.test(q)) return { rows: deleted, rowCount: deleted.length };
    return { rows: [], rowCount: 0 };
  } };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const back = (res, path, key, msg) => res.redirect(`${path} ${key}=${msg}`);
  O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc, money: (n) => `$${Number(n).toFixed(2)}`,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, back, staffId: () => 1,
    mayUse: () => may, env: ENV, fetcher, pricePauseMs: 0 });
  const post = async (path, body) => {
    const out = {};
    await routes['POST ' + path]({ body }, { redirect: (u) => { out.to = u; } });
    return out;
  };
  const page = (query) => new Promise((resolve) => {
    const res = { set() {}, status() { return res; }, json: resolve, send: resolve };
    routes['GET /admin/gooten']({ query }, res);
  });
  /** The product page once the run in the background has finished. */
  const settled = async (product = '186') => {
    for (let i = 0; i < 300; i++) {
      const html = await page({ product });
      if (!/Working out the sizes/.test(html)) return html;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the price run never finished');
  };
  return { routes, sql, post, page, settled };
}
const ran = (h, re) => h.sql.filter((s) => re.test(s.q));

test('approving takes exactly the price shown, Withdraw never approves, and a refusal names its real reason', async () => {
  const h = harness();
  let r = await h.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '' });
  assert.match(r.to, /prices_ok=Approved/);
  const upd = h.sql.find((s) => /SET approved_price = price/.test(s.q));
  assert.deepStrictEqual(upd.params, ['MUG-11', 186, '21.29', null, null, 'Check: an approval was removed: ']);
  assert.match(upd.q, /left\(t\.l, length\(\$6::text\)\) <> \$6::text/, 'approving clears the line saying an approval was removed');
  assert.match(upd.q, /price = \$3::numeric AND fast_adds IS NOT DISTINCT FROM \$4::numeric\s+AND over_adds IS NOT DISTINCT FROM \$5::numeric/, 'a price checked again since is refused');
  assert.match(upd.q, /approved_over = over_adds/, 'overnight is approved with the price it was shown with');
  const [sib] = ran(h, /^\s*UPDATE gooten_prices SET notes = CASE WHEN strpos/);
  assert.ok(sib && h.sql.indexOf(sib) > h.sql.indexOf(upd), 'and from the size’s other rows, once the approval is in');
  assert.deepStrictEqual(sib.params, [186, 'MUG-11', 'Check: an approval was removed: ']);
  assert.match(sib.q, /size_key <> '' AND strpos\(notes, \$3::text\) > 0\s+AND size_key = \(SELECT size_key FROM gooten_prices WHERE product_id = \$1 AND sku = \$2::text\)/,
    'found by the size key, never a guess, and only rows holding the line are written');
  assert.match(upd.q, /CASE WHEN strpos\(notes, \$6::text\) > 0\s+THEN[\s\S]*ELSE notes END/, 'notes without the line are left as they are');
  const none = harness({ updateCount: 0, lookup: { price: '22.29', fast_adds: null, approved_price: null } });
  await none.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '' });
  assert.strictEqual(ran(none, /SET notes = CASE WHEN strpos/).length, 0, 'an approve that changed nothing clears nothing');

  const post = (opts, body) => harness({ updateCount: 0, ...opts }).post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', ...body });
  r = await post({ lookup: { price: '22.29', fast_adds: '4.00', approved_price: null } }, { price: '21.29', fast: '4.00' });
  assert.match(r.to, /prices_err=That price changed since the page loaded/);
  r = await post({ lookup: { price: '21.29', fast_adds: '6.00', approved_price: null } }, { price: '21.29', fast: '4.00' });
  assert.match(r.to, /prices_err=That price changed since the page loaded/, 'a faster figure that changed counts too');
  r = await post({ lookup: { price: '21.29', fast_adds: null, over_adds: '20.00', approved_price: null } }, { price: '21.29', fast: '' });
  assert.match(r.to, /prices_err=That price changed since the page loaded/, 'a page from before overnight never approves an overnight price unseen');
  const o = harness();
  await o.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '', over: '20.00' });
  assert.deepStrictEqual(ran(o, /SET approved_price = price/)[0].params.slice(0, 5), ['MUG-11', 186, '21.29', null, '20.00'], 'the overnight figure shown is the one matched');
  r = await post({ lookup: null }, { price: '21.29', fast: '' });
  assert.match(r.to, /prices_err=That size is no longer on the list/, 'a row a newer check removed is said to be gone, not changed');
  r = await post({ lookup: { price: '21.29', fast_adds: null, approved_price: null } }, { price: '21.29', fast: '' });
  assert.match(r.to, /prices_err=That could not be done/, 'an unknown reason gets the generic message');

  const w = harness();
  r = await w.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '', withdraw: '1' });
  assert.match(r.to, /prices_ok=Approval withdrawn/);
  assert.match(ran(w, /SET approved_price = NULL/)[0].q, /approved_over = NULL/, 'withdrawing takes overnight off too');
  assert.ok(ran(w, /SET approved_price = NULL/).length && !ran(w, /SET approved_price = price/).length);
  r = await post({ lookup: { price: '21.29', fast_adds: null, approved_price: null } }, { withdraw: '1' });
  assert.match(r.to, /prices_err=There was no approval to withdraw/, 'a withdraw that changed nothing never says it did');
  r = await post({ lookup: null }, { withdraw: '1' });
  assert.match(r.to, /prices_err=That size is no longer on the list/);

  for (const bad of [{ price: 'free' }, { price: '1e3' }, { price: '21.29', fast: 'x' }, { price: '21.29', over: 'x' }, { price: '21.29', over: ['1', '2'] }]) {
    const b = harness();
    r = await b.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', fast: '', ...bad });
    assert.match(r.to, /could not be read/, JSON.stringify(bad));
    assert.ok(!ran(b, /UPDATE/).length);
  }
  const b = harness();
  r = await b.post('/admin/gooten/prices/approve', { product: '186', sku: 'bad#sku', price: '1' });
  assert.match(r.to, /product=186#prices prices_err=That size could not be read/, 'a refused SKU says so on the product page');
  assert.ok(!ran(b, /UPDATE/).length);
  assert.strictEqual((await harness().post('/admin/gooten/prices/approve', { product: 'x', sku: 'MUG-11' })).to, '/admin/gooten');
});

test('the product page shows the math for each size, and Withdraw posts its own hidden field', async () => {
  const row = { sku: 'MUG-11', label: '11oz <b>', item_cost: '7.90', ship_std: '5.49', ship_fast: '11.49', price: '21.29', fast_adds: '6.00',
    dearest: 'Augusta, ME', checked_at: new Date('2026-11-29T01:30:00Z'), approved_price: '21.29', approved_fast: '6.00' };
  const withdraw = /<input type="hidden" name="withdraw" value="1">\s*<button type="submit" class="btn-ghost">Withdraw<\/button>/;
  let html = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(html, /2 × \$7\.90 \+ \$5\.49 = <b>\$21\.29<\/b>/);
  assert.match(html, /\+\$6\.00<div class="muted" style="font-size:12px">\$11\.49 − \$5\.49/);
  assert.match(html, /<b>Approved \$21\.29<\/b>/);
  assert.match(html, /11oz &lt;b&gt;/, 'Gooten text is escaped');
  assert.match(html, /checked Nov 28, 2026/, 'dates are the shop’s day: 7:30pm in Chicago is not tomorrow');
  /* A disabled submit button posts no name or value, so Withdraw must not ride on it. */
  assert.match(html, withdraw);
  assert.doesNotMatch(html, /<button[^>]*name="withdraw"/);
  assert.match(html, /The prices cover the lower 48 only/);
  assert.doesNotMatch(html, /ship to the lower 48 only/, 'no promise that nothing enforces');

  html = await harness({ rows: [{ ...row, price: '23.00' }] }).page({ product: '186' });
  assert.match(html, /Changed since you approved it: the price now needs \$23\.00 \(approved \$21\.29\)\./);
  assert.match(html, /Approve the new price/);
  assert.match(html, withdraw, 'an approval Gooten has overtaken can still be withdrawn');
  html = await harness({ rows: [{ ...row, fast_adds: '7.00' }] }).page({ product: '186' });
  assert.match(html, /faster shipping now needs \+\$7\.00 \(approved \+\$6\.00\)/, 'a faster rise is named, not shown as the same price');
  html = await harness({ rows: [{ ...row, price: '20.00', fast_adds: '7.00' }] }).page({ product: '186' });
  assert.match(html, /approving also lowers the price to \$20\.00 \(approved \$21\.29\)/, 'a lower price is said before it is approved');
  html = await harness({ rows: [{ ...row, fast_adds: null, ship_fast: null }] }).page({ product: '186' });
  assert.match(html, /Gooten no longer offers faster shipping to every address \(approved \+\$6\.00\)/);
  assert.doesNotMatch(html, /<b>Approved/, 'faster shipping that is gone is never shown as approved');

  /* Gooten's delivery days, and what the designer sells now (P.forSale). */
  const dated = { ...row, size_key: 'K11', std_days: 6, fast_days: 3, make_days: 4, missing_since: null };
  html = await harness({ rows: [dated] }).page({ product: '186' });
  assert.match(html, /Made in up to 4 business days; standard shipping up to 6 business days; faster up to 3 business days; overnight not given\./);
  assert.match(html, /On sale in the designer at \$21\.29, faster \+\$6\.00\./);
  /* Overnight: its own column, approval and sale line. */
  const night = { ...dated, ship_over: '25.49', over_adds: '20.00', approved_over: '20.00', over_days: 1 };
  html = await harness({ rows: [night] }).page({ product: '186' });
  assert.match(html, /\+\$20\.00<div class="muted" style="font-size:12px">\$25\.49 − \$5\.49/);
  assert.match(html, /<b>Approved \$21\.29<\/b> <span class="muted">\(faster \+\$6\.00, overnight \+\$20\.00\)<\/span>/);
  assert.match(html, /On sale in the designer at \$21\.29, faster \+\$6\.00, overnight \+\$20\.00\./);
  assert.match(html, /<input type="hidden" name="over" value="20\.00">/, 'Approve posts the overnight figure shown');
  html = await harness({ rows: [{ ...night, over_days: 3 }] }).page({ product: '186' });
  assert.match(html, /; overnight not offered \(Gooten’s days do not show it arrives sooner than the speed below it, or its cost rose\)/);
  html = await harness({ rows: [{ ...night, over_adds: '21.00' }] }).page({ product: '186' });
  assert.match(html, /overnight shipping now needs \+\$21\.00 \(approved \+\$20\.00\)/);
  html = await harness({ rows: [{ ...dated, ship_over: '25.49', over_adds: '20.00', over_days: 1 }] }).page({ product: '186' });
  assert.match(html, /Gooten now offers overnight shipping, \+\$20\.00, which was not approved/);
  html = await harness({ rows: [{ ...dated, ship_over: '25.49', over_adds: '20.00' }] }).page({ product: '186' });
  assert.doesNotMatch(html, /which was not approved/, 'overnight its days do not prove sooner: no approval asked for');
  html = await harness({ rows: [{ ...dated, fast_days: 6 }] }).page({ product: '186' });
  assert.match(html, /On sale in the designer at \$21\.29; faster shipping not offered/, 'faster that is not sooner is not sold');
  html = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(html, /Delivery days: Gooten gave none\./);
  html = await harness({ rows: [{ ...dated, price: '23.00' }] }).page({ product: '186' });
  assert.match(html, /Not on sale in the designer: approve the new price to sell it again\./, 'a dearer Gooten stops the size, and the card says so');
  html = await harness({ rows: [{ ...dated, missing_since: new Date('2026-11-29T01:30:00Z') }] }).page({ product: '186' });
  assert.match(html, /Not on sale in the designer: Gooten’s last list left this SKU out\./);
  html = await harness({ rows: [{ ...dated, approved_price: null, approved_fast: null }] }).page({ product: '186' });
  assert.doesNotMatch(html, /On sale in the designer at|Not on sale in the designer/, 'nothing is said about a size’s sale before an approval');
  /* The card says what the designer sells, by size: an approved colour beside one that is not stops its size. */
  html = await harness({ rows: [dated, { ...dated, sku: 'MUG-11-R', approved_price: null, approved_fast: null }] }).page({ product: '186' });
  assert.match(html, /Not on sale in the designer: another color of this size needs its price approved first\./);
  assert.doesNotMatch(html, /On sale in the designer at/);
  html = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(html, /Not on sale in the designer: it was priced before sizes were told apart; check the prices again\./);

  html = await harness({ rows: [row] }).page({ product: '186', prices_started: '1' });
  assert.doesNotMatch(html, /class="ok"/, 'the start of a run is no message once it is over');

  html = await harness({ rows: [row], may: false }).page({ product: '186' });
  assert.doesNotMatch(html, /Firm prices for customers/, 'only the owner sees and sets prices');
});

const gated = () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  return { release, fetcher: fakeGooten(MUG, async (sku, to, speed) => { await gate; return answer(est(7.9, speed === 'Standard' ? 5.49 : 9.49)); }) };
};
const waitFor = async (h, re) => {
  let html = '';
  for (let i = 0; i < 200 && !re.test(html); i++) { html = await h.page({ product: '186' }); await new Promise((x) => setTimeout(x, 5)); }
  return html;
};

test('working out prices answers at once, refuses a second press while it runs, and fills the table after', async () => {
  const g = gated();
  const h = harness({ fetcher: g.fetcher });
  let r = await h.post('/admin/gooten/prices', { product: '186' });
  assert.match(r.to, /product=186#prices prices_started=1$/, 'the start carries no message to outlive the run');
  r = await h.post('/admin/gooten/prices', { product: '186' });
  assert.match(r.to, /prices_err=These prices are already being worked out/);
  r = await h.post('/admin/gooten/prices', { product: '187' });
  assert.match(r.to, /product=187#prices prices_err=Another product’s prices are being worked out/, 'one product at a time');
  const busy = await waitFor(h, /0 of 1 done/);
  assert.match(busy, /Working out the sizes: 0 of 1 done/, 'progress counts the sizes tried');
  assert.doesNotMatch(busy, /<button type="submit">(Work out firm prices|Check the prices again)/, 'no second press while it runs');
  g.release();
  const html = await h.settled();
  assert.match(html, /Last check: /);
  const ins = ran(h, /INSERT INTO gooten_prices/);
  assert.strictEqual(ins.length, 1);
  assert.deepStrictEqual(ins[0].params.slice(0, 2), [186, 'MUG-11']);
  assert.match(ins[0].q, /ON CONFLICT \(product_id, sku\)/, 'a SKU is priced per product');
  assert.deepStrictEqual(ins[0].params.slice(4, 10), [7.9, 5.49, 9.49, 21.29, 4, 'Olympia, WA']);
  r = await h.post('/admin/gooten/prices', { product: '187' });
  assert.match(r.to, /prices_started=1/, 'once it is done another product can start');
  await h.settled('187');
});

const sizeCleanup = (h) => ran(h, /DELETE FROM gooten_prices WHERE product_id = \$1 AND sku <> \$2/);
const listCleanup = (h) => ran(h, /DELETE FROM gooten_prices WHERE product_id = \$1 AND NOT/);

test('a run stops starting sizes after 20 minutes; a hung one stops locking after an hour and never writes once replaced', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-28T18:00:00Z') });
  const sizes = ['11oz', '15oz'].map((v, i) => ({ Sku: `MUG-${i}`, PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: v }] }));
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = harness({ fetcher: fakeGooten(sizes, async () => { await gate; return answer(est(7.9, 5.49)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await waitFor(h, /0 of 2 done/);
  t.mock.timers.tick(21 * 60 * 1000);
  release();
  const html = await h.settled();
  assert.match(html, /Stopped after 20 minutes: 1 size was not checked\. Press again to finish\./);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 1);
  assert.strictEqual(listCleanup(h).length, 1, 'a stopped run still clears SKUs Gooten’s full options list no longer has');

  let unstick;
  const stuck = new Promise((r) => { unstick = r; });
  let calls = 0;
  const hung = harness({ fetcher: fakeGooten(MUG, async () => { if (++calls <= 4) await stuck; return answer(est(7.9, 5.49)); }) });
  await hung.post('/admin/gooten/prices', { product: '186' });                      // run A: its first batch hangs
  for (let i = 0; i < 200 && calls < 4; i++) await new Promise((x) => setTimeout(x, 5));
  assert.strictEqual(calls, 4, 'run A is stuck on its first four calls');
  assert.match((await hung.post('/admin/gooten/prices', { product: '186' })).to, /already being worked out/);
  t.mock.timers.tick(61 * 60 * 1000);
  assert.match(await hung.page({ product: '186' }), /never finished\. Press the button to start a new one/);
  assert.match((await hung.post('/admin/gooten/prices', { product: '186' })).to, /prices_started=1/, 'a hung run no longer locks the product');
  await hung.settled();                                                              // run B finishes
  unstick();                                                                         // run A wakes up
  for (let i = 0; i < 20; i++) await new Promise((x) => setTimeout(x, 5));
  assert.strictEqual(ran(hung, /INSERT INTO gooten_prices/).length, 1, 'only run B writes: the replaced run stops');
  assert.strictEqual(listCleanup(hung).length, 1);
});

test('a run stores Gooten’s delivery days with the price, and a size is priced without them', async () => {
  const at = [];
  let h = harness({ fetcher: fakeGooten(MUG, (sku, to, speed) => answer(est(7.9, speed === 'Standard' ? 5.49 : 9.49)),
    (sku, b) => { at.push(b.ShipToPostalCode); return answer(shipOpts({ std: 7, fast: 2, over: 1, make: 3 })); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  let [ins] = ran(h, /INSERT INTO gooten_prices/);
  assert.match(ins.q, /std_days = EXCLUDED\.std_days, fast_days = EXCLUDED\.fast_days, make_days = EXCLUDED\.make_days/);
  assert.match(ins.q, /ship_over = EXCLUDED\.ship_over, over_adds = EXCLUDED\.over_adds, over_checked_at = EXCLUDED\.over_checked_at, over_days = EXCLUDED\.over_days/);
  assert.deepStrictEqual(ins.params.slice(14, 17), [7, 2, 3]);
  assert.deepStrictEqual(ins.params.slice(17), [9.49, 4, null, 1], 'overnight: Gooten’s cost, the add-on, no kept date, its days');
  assert.strictEqual(at.length, 1, 'asked once per size');
  assert.strictEqual(ins.params[10], '', 'no note when the days prove faster shipping arrives sooner');
  for (const [why, days, note] of [
    ['no answer', () => answer({}, 503), /Check: Gooten gave no delivery days, so the designer offers standard shipping only/],
    ['not sooner', () => answer(shipOpts({ std: 5, fast: 5 })), /Gooten does not say its faster shipping arrives sooner \(5 business days, standard 5\), so the designer offers standard only\./],
    ['no expedited days', () => answer(shipOpts({ std: 5, fast: null })), /\(no expedited days given\)/],
    ['overnight no sooner than expedited', () => answer(shipOpts({ std: 6, fast: 2, over: 2 })),
      /Gooten’s overnight shipping \(2 business days\) is not sooner than expedited \(2\), so the designer offers it only while expedited is not offered\./],
    ['no overnight days', () => answer(shipOpts({ std: 6, fast: 2, over: null })), /overnight shipping arrives sooner than standard \(no overnight days given\)/],
    ['overnight against standard when expedited is not sooner', () => answer(shipOpts({ std: 5, fast: 5, over: 5 })),
      /overnight shipping arrives sooner than standard \(5 business days, standard 5\)/]]) {
    h = harness({ fetcher: fakeGooten(MUG, (sku, to, speed) => answer(est(7.9, speed === 'Standard' ? 5.49 : 9.49)), days) });
    await h.post('/admin/gooten/prices', { product: '186' });
    await h.settled();
    [ins] = ran(h, /INSERT INTO gooten_prices/);
    assert.ok(ins, `${why}: the size is still priced`);
    assert.match(ins.params[10], note, why);
  }
  /* Overnight cheaper than expedited: priced, and the card warns before approval. */
  h = harness({ fetcher: fakeGooten(MUG, (sku, to, speed) => answer(est(7.9, speed === 'Standard' ? 5.49 : speed === 'Expedited' ? 12.49 : 9.49)),
    () => answer(shipOpts({ std: 6, fast: 3, over: 1 }))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  [ins] = ran(h, /INSERT INTO gooten_prices/);
  assert.match(ins.params[10], /Check: Gooten charges less for overnight shipping \(\+\$4\.00\) than for expedited \(\+\$7\.00\), so where overnight arrives sooner the designer offers overnight and not expedited\./);
  /* A hiccup on a size that has days already: they are kept, and said. */
  h = harness({ stored: [{ sku: 'MUG-11', checked_at: new Date(), ship_fast: '9.49', fast_adds: '4.00', fast_checked_at: new Date(), approved_price: '21.29',
    notes: '', std_days: 7, fast_days: 2, over_days: 1, make_days: 3 }],
  fetcher: fakeGooten(MUG, (sku, to, speed) => answer(est(7.9, speed === 'Standard' ? 5.49 : 9.49)), () => answer({}, 503)) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  [ins] = ran(h, /INSERT INTO gooten_prices/);
  assert.deepStrictEqual(ins.params.slice(14, 17), [7, 2, 3], 'one bad answer never takes the days, and so faster shipping, off the designer');
  assert.strictEqual(ins.params[20], 1, 'nor overnight’s');
  assert.match(ins.params[10], /Check: Gooten gave no delivery days this time, so the ones read before are kept/);
  assert.doesNotMatch(ins.params[10], /offers standard shipping only/);
});

test('no price is stored from a missing answer, and an empty product says so', async () => {
  const h = harness({ fetcher: fakeGooten(MUG, () => answer({})) });
  await h.post('/admin/gooten/prices', { product: '186' });
  let html = await h.settled();
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.match(html, /Not priced:.*Size: 11oz \(MUG-11\): Gooten gave no standard price/s);

  const none = harness({ fetcher: fakeGooten([]) });
  await none.post('/admin/gooten/prices', { product: '186' });
  html = await none.settled();
  assert.match(html, /Gooten lists no sizes for this product/);
  assert.strictEqual(ran(none, /DELETE/).length, 0, 'an empty answer from Gooten never wipes the product’s prices');
});

const TWO = [
  { Sku: 'MUG-11-W', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }, { Name: 'Accent Color', Value: 'White' }] },
  { Sku: 'MUG-11-K', PriceInfo: { Price: 8.4 }, Options: [{ Name: 'Size', Value: '11oz' }, { Name: 'Accent Color', Value: 'Black' }] },
  { Sku: 'MUG-15-W', PriceInfo: { Price: 9.9 }, Options: [{ Name: 'Size', Value: '15oz' }, { Name: 'Accent Color', Value: 'White' }] },
];
const LISTED = TWO.map((v) => v.Sku);
const notesOf = (h, sku) => (ran(h, /INSERT INTO gooten_prices/).find((s) => s.params[1] === sku) || { params: [] }).params[10];

test('a full run prices each size from its dearest colour and clears rows for SKUs no longer used', async () => {
  const asked = new Set();
  const h = harness({ deleted: [{ sku: 'MUG-9-W', label: '9oz', approved_price: null }], superseded: [{ sku: 'MUG-11-W', approved_price: '21.29' }],
    fetcher: fakeGooten(TWO, (sku) => { asked.add(sku); return answer(est(sku === 'MUG-11-K' ? 8.4 : 9.9, 5.49)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.deepStrictEqual([...asked].sort(), ['MUG-11-K', 'MUG-15-W'], 'only the dearest colour of each size is asked about');
  const ins = ran(h, /INSERT INTO gooten_prices/);
  assert.deepStrictEqual(ins[0].params.slice(0, 5), [186, 'MUG-11-K', 'Accent Mugs', '11oz', 8.4]);
  assert.strictEqual(ins[0].params[7], 22.29, '2 x 8.40 + 5.49');
  assert.deepStrictEqual(sizeCleanup(h)[0].params, [186, 'MUG-11-K', ['MUG-11-W']], 'the size’s other colours, once its new price is in');
  assert.ok(h.sql.indexOf(sizeCleanup(h)[0]) > h.sql.indexOf(ins[0]), 'never before the new row is written');
  assert.deepStrictEqual(listCleanup(h)[0].params.slice(0, 2), [186, LISTED], 'measured against Gooten’s whole list');
  assert.strictEqual(notesOf(h, 'MUG-11-K'), 'The colors cost Gooten different amounts; this is the dearest (Accent Color: Black).', 'kept on the row, so a restart keeps it');
  assert.strictEqual(notesOf(h, 'MUG-15-W'), '');
  assert.match(html, /11oz: now priced from MUG-11-K; the older price from MUG-11-W was removed with its approval, so approve the new one/);
  assert.match(html, /1 older price was removed: Gooten no longer lists that SKU for this product/);
});

test('a size never keeps two prices, even while another size fails', async () => {
  const h = harness({ superseded: [{ sku: 'MUG-11-W', approved_price: '21.29' }],
    fetcher: fakeGooten(TWO, (sku) => (sku === 'MUG-15-W' ? answer({}, 429) : answer(est(8.4, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.deepStrictEqual(sizeCleanup(h).map((s) => s.params.slice(0, 3)), [[186, 'MUG-11-K', ['MUG-11-W']]], '11oz drops its old colour although 15oz failed');
  assert.doesNotMatch(sizeCleanup(h)[0].q, /label|NOT/, 'a colour missing from this one answer is never removed mid-run: it could cost an approval');
  assert.deepStrictEqual(listCleanup(h)[0].params.slice(0, 2), [186, LISTED], 'a failed size does not shorten Gooten’s options list, so dropped SKUs are still cleared');
  assert.match(html, /Not priced:.*15oz \(MUG-15-W\): standard to Olympia, WA: Gooten answered 429/s);
});

test('a size whose new SKU failed keeps its old row and approval', async () => {
  const h = harness({ fetcher: fakeGooten(TWO, (sku) => (sku === 'MUG-11-K' ? answer({ HadError: true }, 500) : answer(est(9.9, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.strictEqual(sizeCleanup(h).length, 0, 'no clean-up for 11oz: its new SKU did not price, so its old colour’s row stays (15oz has no other colour)');
  assert.ok(listCleanup(h)[0].params[1].includes('MUG-11-W'), 'the old colour is still listed, so its row stays');
  assert.match(html, /Not priced:.*11oz \(MUG-11-K\)/s);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 1, 'the sizes that did price are still stored');
});

test('a colour with no cost in Gooten’s answer never moves an approval to a cheaper colour, nor leaves the size two prices', async () => {
  const TEES = [
    { Sku: 'TEE-M-W', PriceInfo: { Price: 9.5 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'White' }] },
    { Sku: 'TEE-M-H', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Heather' }] },
    { Sku: 'TEE-M-K', PriceInfo: { Price: 10 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Black' }] },
  ];
  /* Heather was priced and approved; this time Gooten lists it with no cost.
     It is asked about directly, and its real price is the dearest. */
  const stored = [{ sku: 'TEE-M-H', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null }];
  const asked = new Map();
  let h = harness({ stored, fetcher: fakeGooten(TEES, (sku) => { asked.set(sku, (asked.get(sku) || 0) + 1); return answer(est(sku === 'TEE-M-H' ? 11.25 : 10, 5.49)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  let html = await h.settled();
  assert.deepStrictEqual(Object.fromEntries(asked), { 'TEE-M-H': 1 + 3 * P.PROBES.length, 'TEE-M-K': 1 },
    'the colour with no cost and the catalog’s dearest are each asked their item cost; only the dearer is priced in full');
  let ins = ran(h, /INSERT INTO gooten_prices/);
  assert.deepStrictEqual(ins.map((x) => x.params[1]), ['TEE-M-H'], 'the stored row is updated in place, never a second row beside it');
  assert.strictEqual(ins[0].params[7], 27.99, '2 x 11.25 + 5.49');
  assert.deepStrictEqual(sizeCleanup(h)[0].params, [186, 'TEE-M-H', ['TEE-M-W', 'TEE-M-K']]);
  assert.match(notesOf(h, 'TEE-M-H'), /Priced from TEE-M-H: Gooten’s catalog gives it no cost, and asked directly it costs the most/);
  assert.doesNotMatch(notesOf(h, 'TEE-M-H'), /Check: Gooten lists no cost/, 'every colour with no cost was asked about');
  assert.doesNotMatch(html, /Not priced/);

  /* Cheaper when asked: the size moves to the known dearest, and the old row goes. */
  h = harness({ stored, superseded: [{ sku: 'TEE-M-H', approved_price: '27.99' }], fetcher: fakeGooten(TEES, (sku) => answer(est(sku === 'TEE-M-H' ? 9 : 10, 5.49))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-K']);
  assert.deepStrictEqual(sizeCleanup(h)[0].params, [186, 'TEE-M-K', ['TEE-M-W', 'TEE-M-H']]);
  assert.match(html, /M: now priced from TEE-M-K; the older price from TEE-M-H was removed with its approval/);

  /* Asking about it fails: the size fails, and nothing is written or removed. */
  h = harness({ stored, fetcher: fakeGooten(TEES, (sku) => (sku === 'TEE-M-H' ? answer({}, 503) : answer(est(10, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.strictEqual(sizeCleanup(h).length, 0);
  assert.match(html, /Not priced:.*M \(TEE-M-H\): standard to Olympia, WA: Gooten answered 503/s, 'the failure names the SKU that failed');

  /* Never priced before: the missing colour is asked too, so a dearer one is
     never missed (the size was stored under the catalog's dearest). */
  h = harness({ fetcher: fakeGooten(TEES, (sku) => answer(est(sku === 'TEE-M-H' ? 14 : 10, 5.49))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-H'], 'priced from the dearer colour the catalog gives no cost');
  h = harness({ fetcher: fakeGooten(TEES, () => answer(est(10, 5.49))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  ins = ran(h, /INSERT INTO gooten_prices/);
  assert.strictEqual(ins[0].params[1], 'TEE-M-K', 'a tie with a colour never stored keeps the catalog’s pick');
  assert.doesNotMatch(notesOf(h, 'TEE-M-K'), /Check: Gooten lists no cost/, 'it was asked, so nothing is left uncovered');

  /* A colour never stored that gives no clear answer: flagged, and never removed. */
  h = harness({ fetcher: fakeGooten(TEES, (sku) => (sku === 'TEE-M-H' ? answer({ HadError: true }) : answer(est(10, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const vague = await h.settled();
  assert.doesNotMatch(vague, /Not priced/);
  assert.deepStrictEqual(sizeCleanup(h)[0].params[2], ['TEE-M-W'], 'a colour with no clear cost is never removed');
  assert.match(notesOf(h, 'TEE-M-K'), /^Check: Gooten lists no cost for TEE-M-H and gave no clear answer when asked, so this price may not cover it\.$/m);
});

test('when no colour has a catalog cost, the stored colour is asked too, and the dearest real cost wins', async () => {
  const BARE = [
    { Sku: 'TEE-M-W', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'White' }] },
    { Sku: 'TEE-M-K', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Black' }] },
  ];
  const stored = [{ sku: 'TEE-M-K', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null, approved_price: '30.00', notes: '' }];
  const asked = new Map();
  let h = harness({ stored, fetcher: fakeGooten(BARE, (sku) => { asked.set(sku, (asked.get(sku) || 0) + 1); return answer(est(sku === 'TEE-M-K' ? 12 : 10, 5)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  let html = await h.settled();
  assert.deepStrictEqual(Object.fromEntries(asked), { 'TEE-M-K': 1 + 3 * P.PROBES.length, 'TEE-M-W': 1 }, 'both asked their item cost; only the dearer priced in full');
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => [x.params[1], x.params[7]]), [['TEE-M-K', 29]], '2 x 12 + 5, on the stored row: never a second row');
  assert.deepStrictEqual(sizeCleanup(h)[0].params, [186, 'TEE-M-K', ['TEE-M-W']]);
  assert.match(notesOf(h, 'TEE-M-K'), /^Priced from TEE-M-K: Gooten’s catalog gives it no cost, and asked directly it costs the most\.$/m);
  assert.doesNotMatch(html, /Not priced/);

  /* A tie keeps the stored colour. */
  h = harness({ stored, fetcher: fakeGooten(BARE, () => answer(est(12, 5))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-K']);
  assert.match(notesOf(h, 'TEE-M-K'), /asked directly it costs the most, the same as TEE-M-W\./);

  /* No colour gives a clear answer and none is stored: the size says why, and nothing is written. */
  h = harness({ fetcher: fakeGooten(BARE, () => answer({ HadError: true })) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.match(html, /Not priced:.*M \(TEE-M-W\): Gooten priced none of this size’s colors \(TEE-M-W: no clear answer; TEE-M-K: no clear answer\)\./s);
});

test('a colour with no catalog cost is compared with the catalog’s dearest by the same source, never catalog against price call', async () => {
  const TEES = [
    { Sku: 'TEE-M-W', PriceInfo: { Price: 10 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'White' }] },
    { Sku: 'TEE-M-H', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Heather' }] },
  ];
  /* The catalog says White costs 10, but Gooten prices it at 12; Heather, with no catalog cost, at 11. */
  let h = harness({ fetcher: fakeGooten(TEES, (sku) => answer(est(sku === 'TEE-M-W' ? 12 : 11, 5))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => [x.params[1], x.params[7]]), [['TEE-M-W', 29]], '2 x 12 + 5: White is really the dearest');

  /* The catalog's dearest gives no item cost directly: compared by its catalog cost, and said. */
  h = harness({ fetcher: fakeGooten(TEES, (sku, to) => (sku === 'TEE-M-W' && to.City === 'Olympia' ? answer({}, 503) : answer(est(sku === 'TEE-M-W' ? 10 : 11, 5)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-H']);
  assert.match(notesOf(h, 'TEE-M-H'), /^Check: Gooten would not give TEE-M-W’s item cost directly \(standard to Olympia, WA: Gooten answered 503\.?\), so it was compared with the colors its catalog gives no cost by its catalog cost, \$10\.00\.$/m);

  /* Two colours with no catalog cost tie above it: the lowest SKU, never the order Gooten lists them in. */
  const TIE = [TEES[0], { Sku: 'TEE-M-Z', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Zinc' }] },
    { Sku: 'TEE-M-A', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Ash' }] }];
  h = harness({ fetcher: fakeGooten(TIE, (sku) => answer(est(sku === 'TEE-M-W' ? 10 : 12, 5))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-A']);

  /* The catalog gives Gooten's retail, not what it bills us (2026-12-21). With
     the dearest listed colour compared by its catalog figure, every colour is
     ranked by retail: Heather bills 8 but retails 10.40, above White's 10, so
     Heather is the dearer one. Ranked by bill against catalog, White's 10
     would have beaten Heather's 8. */
  const split = (sku, partner, retail) => ({ ItemsPrice: { Items: [{ SKU: sku, PartnerPrice: { Price: partner }, CustomerPrice: { Price: retail } }],
    ItemsTotalPrice: { Price: retail } }, ShippingPrice: { ShippingTotal: { Price: 5 } } });
  h = harness({ fetcher: fakeGooten(TEES, (sku, to) => (sku === 'TEE-M-W' && to.City === 'Olympia' ? answer({}, 503)
    : answer(sku === 'TEE-M-W' ? split(sku, 7.7, 10) : split(sku, 8, 10.4)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => [x.params[1], x.params[4], x.params[7]]), [['TEE-M-H', 8, 21]],
    'Heather, priced on what Gooten bills (2 x 8 + 5), never on its retail');

  /* Heather's answer carries no retail: nothing to rank White's catalog figure
     against, so the size is not priced, never ranked on a mix (code review). */
  const noRetail = (sku) => { const a = split(sku, 8, 10.4); delete a.ItemsPrice.ItemsTotalPrice; return a; };
  h = harness({ fetcher: fakeGooten(TEES, (sku, to) => (sku === 'TEE-M-W' && to.City === 'Olympia' ? answer({}, 503)
    : answer(sku === 'TEE-M-W' ? split(sku, 7.7, 10) : noRetail(sku)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.match(html, /TEE-M-H came back without a retail figure to compare it with/);
});

test('an answer without what Gooten bills us says so, apart from no price at all', async () => {
  const at = { price: async () => ({ ItemsPrice: { ItemsTotalPrice: { Price: 44.07 } }, ShippingPrice: { ShippingTotal: { Price: 13.49 } } }) };
  await assert.rejects(P.quoteSku(at, 'MUG-11', NOW), /no standard price to .*\(its answer listed no items, only a retail total\)/);
  const left = { price: async () => est(7.9, 5, 'OTHER-SKU') };
  await assert.rejects(P.quoteSku(left, 'MUG-11', NOW), /\(its answer left out MUG-11\)/, 'a line for another SKU is not this one’s price');
  await assert.rejects(P.itemCost(at, 'MUG-11'), /no item price to .*\(its answer listed no items/);
  for (const words of ['its answer listed no items, only a retail total', 'its answer had no item prices', 'its answer had no billed price (PartnerPrice) on a line',
    'its answer had no freight figure', 'its answer priced the items at $0', 'its answer left out MUG-11']) {
    assert.ok(!P.PLACE_NO.test(words) && !P.SPEED_NO.test(words) && !P.itemGone(words), `${words}: must not read as a place, speed or item refusal`);
  }
});

test('a dearer colour with no catalog cost that cannot be priced to every address gives way to the next, and never fails its size on every press', async () => {
  const TEES = [
    { Sku: 'TEE-M-W', PriceInfo: { Price: 10 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'White' }] },
    { Sku: 'TEE-M-H', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Heather' }] },
  ];
  const white = [{ sku: 'TEE-M-W', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null, approved_price: '25.00', notes: '' }];
  const at = (reply) => fakeGooten(TEES, (sku, to) => (sku === 'TEE-M-H' && to.City === 'Miami' ? reply : answer(est(sku === 'TEE-M-H' ? 11 : 10, 5))));

  /* "Out of stock" at one address, after its item cost answered: no proof it cannot be had, so priced around, flagged, and its row kept. */
  let h = harness({ stored: white, fetcher: at(answer({ HadError: true, Errors: [{ ErrorMessage: 'Out of stock' }] })) });
  await h.post('/admin/gooten/prices', { product: '186' });
  let html = await h.settled();
  assert.doesNotMatch(html, /Not priced/);
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => [x.params[1], x.params[7]]), [['TEE-M-W', 25]]);
  assert.match(notesOf(h, 'TEE-M-W'), /^Check: Gooten could not price TEE-M-H to every address \(standard to Miami, FL: Out of stock\); asked directly it costs \$11\.00, at least as much as this color, so this price may not cover it\. Press again later\.$/m);
  assert.doesNotMatch(notesOf(h, 'TEE-M-W'), /cannot supply/);
  assert.strictEqual(sizeCleanup(h).length, 0, 'Heather’s row is never removed on one address’s answer');

  /* Gooten refuses it there in vague words, never stored: priced around, flagged, and its row (if any) never removed. */
  const vague = answer({ HadError: true, Errors: [{ ErrorMessage: 'Something went wrong' }] });
  h = harness({ stored: white, fetcher: at(vague) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.doesNotMatch(html, /Not priced/);
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-W']);
  assert.match(notesOf(h, 'TEE-M-W'), /^Check: Gooten could not price TEE-M-H to every address \(standard to Miami, FL: Something went wrong\); asked directly it costs \$11\.00, at least as much as this color, so this price may not cover it\. Press again later\.$/m);
  assert.strictEqual(sizeCleanup(h).length, 0, 'nothing else to remove: Heather is kept');

  /* No answer at all (a throttle): the size stops there, since the next colour would meet the same fault. */
  const asked = new Map();
  h = harness({ stored: white, fetcher: fakeGooten(TEES, (sku, to) => {
    asked.set(sku, (asked.get(sku) || 0) + 1);
    return sku === 'TEE-M-H' && to.City === 'Miami' ? answer({}, 429) : answer(est(sku === 'TEE-M-H' ? 11 : 10, 5));
  }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.match(html, /Not priced:.*M \(TEE-M-H\): standard to Miami, FL: Gooten answered 429/s);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.strictEqual(asked.get('TEE-M-W'), 1, 'White was asked its item cost, never quoted in full');

  /* Stored, with no clear answer, or "Out of stock" at one address: the size fails, so its row and approval stay. */
  const heather = [{ sku: 'TEE-M-H', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null, approved_price: '27.00', notes: '' }];
  for (const [reply, said] of [[answer({}, 429), /Gooten answered 429/], [answer({ HadError: true, Errors: [{ ErrorMessage: 'Out of stock' }] }), /Out of stock/]]) {
    h = harness({ stored: heather, fetcher: at(reply) });
    await h.post('/admin/gooten/prices', { product: '186' });
    html = await h.settled();
    assert.match(html, /Not priced:.*M \(TEE-M-H\): standard to Miami, FL: /s);
    assert.match(html, said);
    assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
    assert.strictEqual(sizeCleanup(h).length, 0);
  }

  /* Several dearer colours that each fail at one address: each gives way, and the size ends on the catalog's dearest, priced. */
  const MANY = [TEES[0], ...['A', 'B', 'C', 'D'].map((c) => ({ Sku: `TEE-M-${c}`, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: c }] }))];
  h = harness({ stored: white, fetcher: fakeGooten(MANY, (sku, to) => (sku !== 'TEE-M-W' && to.City === 'Miami' ? vague : answer(est(sku === 'TEE-M-W' ? 10 : 11, 5)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.doesNotMatch(html, /Not priced/);
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => [x.params[1], x.params[7]]), [['TEE-M-W', 25]]);
  assert.strictEqual(notesOf(h, 'TEE-M-W').split('\n').filter((x) => x.startsWith('Check: Gooten could not price TEE-M-')).length, 4);
  assert.strictEqual(sizeCleanup(h).length, 0, 'every one of them keeps its row');

  /* The catalog's dearest compared by its catalog cost (no direct answer): the row says what it was compared with. */
  let wFirst = true;   // White's first call is its item cost
  h = harness({ fetcher: fakeGooten(TEES, (sku, to) => {
    if (sku === 'TEE-M-W' && wFirst) { wFirst = false; return answer({}, 503); }
    return sku === 'TEE-M-H' && to.City === 'Miami' ? vague : answer(est(sku === 'TEE-M-W' ? 10 : 11, 5));
  }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.doesNotMatch(html, /Not priced/);
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-W']);
  assert.match(notesOf(h, 'TEE-M-W'), /^Check: Gooten could not price TEE-M-H to every address \(standard to Miami, FL: Something went wrong\); asked directly its suggested retail is \$11\.00, at least this color’s catalog cost, so this price may not cover it\. Press again later\.$/m);

  /* The last colour left fails too: the size's error names the dearer ones tried first. */
  const BARE = [{ Sku: 'TEE-M-A', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Ash' }] },
    { Sku: 'TEE-M-B', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Bone' }] }];
  h = harness({ fetcher: fakeGooten(BARE, (sku, to) => (to.City !== 'Miami' ? answer(est(sku === 'TEE-M-A' ? 12 : 11, 5))
    : sku === 'TEE-M-A' ? vague : answer({}, 429))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.match(html, /Not priced:.*M \(TEE-M-B\): standard to Miami, FL: Gooten answered 429\.? \(dearer colors tried first: TEE-M-A: standard to Miami, FL: Something went wrong\)/s);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
});

test('a size whose one colour has no catalog cost is priced straight away, with no comparison said', async () => {
  const ONE = [{ Sku: 'BLANKET-50', Options: [{ Name: 'Size', Value: '50x60' }] }];
  const asked = new Map();
  const h = harness({ fetcher: fakeGooten(ONE, (sku) => { asked.set(sku, (asked.get(sku) || 0) + 1); return answer(est(20, 9)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.doesNotMatch(html, /Not priced/);
  assert.deepStrictEqual(Object.fromEntries(asked), { 'BLANKET-50': 3 * P.PROBES.length }, 'no separate item-cost call');
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => [x.params[1], x.params[7]]), [['BLANKET-50', 49]]);
  assert.doesNotMatch(notesOf(h, 'BLANKET-50'), /Priced from|asked directly/);
});

test('a database error after a size is stored is not reported as "could not be priced", and counts once', async () => {
  const h = harness({ cleanupFails: true, fetcher: fakeGooten(TWO, () => answer(est(8.4, 5.49))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.match(html, /11oz \(MUG-11-K\): priced, but its older color price could not be removed\. Press again to tidy it\./);
  assert.doesNotMatch(html, /11oz \(MUG-11-K\): could not be priced/);
  assert.strictEqual(listCleanup(h).length, 1);

  /* While 15oz waits on Gooten, 11oz (stored, then its tidy-up failed) is one size done, not two. */
  let release;
  const gate = new Promise((r) => { release = r; });
  const held = harness({ cleanupFails: true, fetcher: fakeGooten(TWO, async (sku) => { if (sku === 'MUG-15-W') await gate; return answer(est(8.4, 5.49)); }) });
  await held.post('/admin/gooten/prices', { product: '186' });
  const busy = await waitFor(held, /1 of 2 done/);
  assert.match(busy, /Working out the sizes: 1 of 2 done/);
  release();
  await held.settled();
});

test('overnight Gooten did not clearly price or refuse is kept on its own; its firm no takes only overnight away', async () => {
  const refuse = (text) => answer({ HadError: true, Errors: [{ ErrorMessage: text }] });
  const fetch = (over) => fakeGooten(MUG, (sku, to, speed) => (speed === 'Overnight' ? over(to)
    : answer(est(7.9, speed === 'Standard' ? 6 : 9))), () => answer(shipOpts({ std: 6, fast: 3, over: 1 })));
  const stored = [{ sku: 'MUG-11', checked_at: new Date('2026-11-20T18:00:00Z'), ship_fast: '8.00', fast_adds: '3.00',
    ship_over: '25.00', over_adds: '20.00', over_checked_at: new Date('2026-11-19T18:00:00Z') }];
  const run = async (opts) => {
    const h = harness(opts);
    await h.post('/admin/gooten/prices', { product: '186' });
    await h.settled();
    const [ins] = ran(h, /INSERT INTO gooten_prices/);
    assert.ok(ins, 'the size is written');
    return ins.params;
  };
  let p = await run({ stored, fetcher: fetch((to) => (to.State === 'FL' ? refuse('Not available') : answer(est(7.9, 26)))) });
  assert.deepStrictEqual([p[6], p[8]], [9, 3], 'expedited is read afresh');
  assert.deepStrictEqual([p[17], p[18]], ['25.00', '20.00'], 'the stored overnight figures stay');
  assert.strictEqual(p[19].toISOString(), '2026-11-19T18:00:00.000Z', 'with the date they were really read');
  assert.match(p[10], /^Check: overnight shipping was not checked again \(Gooten gave no clear answer for some addresses\), so its figures are from the check on Nov 19, 2026\. Press again later\.$/m);
  p = await run({ stored, fetcher: fetch(() => refuse('Overnight shipping not available for this item')) });
  assert.deepStrictEqual([p[17], p[18], p[6], p[8]], [null, null, 9, 3], 'Gooten’s own no naming overnight takes only overnight away');
  assert.doesNotMatch(p[10], /overnight shipping was not checked again/);
  p = await run({ fetcher: fetch(() => answer(est(7.9, 26))) });
  assert.deepStrictEqual([p[17], p[18], p[19], p[20]], [26, 20, null, 1], 'a clear answer: Gooten’s cost, the add-on at cost, its days');
});

test('faster shipping Gooten did not clearly price or refuse is kept, and a higher standard price still reaches the row', async () => {
  /* Standard shipping went up from $5 to $6 since the faster figures were stored. */
  const fetch = (fast) => fakeGooten(MUG, (sku, to, speed) => (speed === 'Expedited' ? fast(to) : answer(est(7.9, 6))));
  const refuse = (text) => answer({ HadError: true, Errors: [{ ErrorMessage: text }] });
  const stored = [{ sku: 'MUG-11', checked_at: new Date('2026-11-20T18:00:00Z'), ship_fast: '9.00', fast_adds: '4.00' }];
  const run = async (opts) => {
    const h = harness(opts);
    await h.post('/admin/gooten/prices', { product: '186' });
    const html = await h.settled();
    const ins = ran(h, /INSERT INTO gooten_prices/);
    assert.strictEqual(ins.length, 1, 'the size is always written: its standard figures are new');
    return { html, p: ins[0].params };
  };

  /* Priced to some addresses, refused for others. */
  const mixed = (to) => (to.State === 'FL' ? refuse('Not available') : answer(est(7.9, 9.5)));
  let r = await run({ stored, fetcher: fetch(mixed) });
  assert.deepStrictEqual([r.p[5], r.p[7]], [6, 21.8], 'the higher standard price is stored, so an approval below it shows as changed');
  assert.deepStrictEqual([r.p[6], r.p[8]], ['9.00', '4.00'], 'the stored faster figures stay');
  assert.match(r.p[10], /^Check: faster shipping was not checked again \(Gooten gave no clear answer for some addresses\), so its figures are from the check on Nov 20, 2026\. Press again later\.$/m);
  assert.doesNotMatch(r.html, /Not priced/);

  /* Gooten refuses everywhere, but in words that do not name the speed: no firm no. */
  r = await run({ stored, fetcher: fetch(() => refuse('Something went wrong')) });
  assert.deepStrictEqual([r.p[6], r.p[8]], ['9.00', '4.00'], 'a vague refusal never wipes a stored faster price');
  assert.match(r.p[10], /faster shipping was not checked again \(Gooten gave no clear answer for some addresses\)/);
  r = await run({ stored, fetcher: fetch(() => answer({})) });
  assert.deepStrictEqual([r.p[6], r.p[8]], ['9.00', '4.00'], 'nor does an answer without the figure');

  /* Gooten’s own words naming the speed: a firm no, so faster shipping goes. */
  r = await run({ stored, fetcher: fetch(() => refuse('ShipType Expedited not available for this item')) });
  assert.deepStrictEqual([r.p[6], r.p[8]], [null, null]);
  assert.doesNotMatch(r.p[10], /faster shipping/i);

  /* Nothing stored: no faster price, and the row says why. */
  r = await run({ fetcher: fetch(mixed) });
  assert.deepStrictEqual([r.p[6], r.p[8]], [null, null]);
  assert.strictEqual(r.p[10], 'Gooten gave no clear faster answer for some addresses, so none is offered for now.', '"Not available" does not name the speed: no claim that Gooten does not sell it');
  r = await run({ fetcher: fetch(() => refuse('Something went wrong')) });
  assert.strictEqual(r.p[10], 'Gooten gave no clear faster answer for some addresses, so none is offered for now.');

  /* On the card: the approval shows as changed, and the kept faster math is not shown as if it still added up. */
  const row = { sku: 'MUG-11', label: '11oz', item_cost: '7.90', ship_std: '6.00', ship_fast: '9.00', price: '21.80', fast_adds: '4.00',
    dearest: 'Key West, FL', checked_at: new Date(), approved_price: '20.80', approved_fast: '4.00', notes: '' };
  const html = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(html, /Changed since you approved it: the price now needs \$21\.80 \(approved \$20\.80\)/);
  assert.match(html, /\+\$4\.00<div class="muted" style="font-size:12px">from an earlier check<\/div>/);
  const fresh = await harness({ rows: [{ ...row, ship_std: '5.00', price: '20.80' }] }).page({ product: '186' });
  assert.match(fresh, /\$9\.00 − \$5\.00/, 'figures that add up are shown as the sum');
});

test('Gooten’s firm no names the speed; its other refusals are not firm', () => {
  for (const t of ['ShipType not available.', 'No such ship type.', 'Shipping method unavailable', 'Expedited is not offered']) assert.match(t, P.SPEED_NO, t);
  for (const t of ['Gooten refused that.', 'Something went wrong', 'Not available', 'Invalid address']) assert.doesNotMatch(t, P.SPEED_NO, t);
});

test('a catalog price that is not Gooten’s price is flagged on the row; a catalog outage keeps the product’s name', async () => {
  const h = harness({ fetcher: fakeGooten(MUG, () => answer(est(8.25, 5))) });     // catalog says 7.90
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.match(notesOf(h, 'MUG-11'), /^Check: Gooten’s catalog lists \$7\.90 for this color but its price answer says \$8\.25 \(both Gooten’s suggested retail\)/m);

  const down = (u, o) => (String(u).includes('catalog.json') ? answer({}, 503) : fakeGooten(MUG, () => answer(est(7.9, 5)))(u, o));
  const out = harness({ fetcher: down });
  await out.post('/admin/gooten/prices', { product: '186' });
  const html = await out.settled();
  const ins = ran(out, /INSERT INTO gooten_prices/)[0];
  assert.strictEqual(ins.params[2], null, 'no name is sent, so the stored one stays');
  assert.match(ins.q, /product_name = COALESCE\(\$3::text, gooten_prices\.product_name\)/);
  assert.strictEqual(ins.params[11], 'Gooten product 186', 'a new row is named from its own parameter, never from $1 (an INT)');
  assert.match(html, /Firm prices for customers/, 'the product page and its price card still open while the catalog is down');
});

/* Postgres reads each $n as ONE type: "$1" for an INT column and "$1::text"
   in the same statement refuses the whole query ("inconsistent types deduced
   for parameter $1"). A mocked pool accepts it, so every query this page runs
   is checked here; the SQL itself was also run against a real Postgres. */
test('no query uses one parameter as two types', async () => {
  const h = harness({ stored: [{ sku: 'MUG-11-K', checked_at: new Date(), ship_fast: '9.49', fast_adds: '4.00' }],
    fetcher: fakeGooten(TWO, (sku, to, speed) => (speed === 'Expedited' && to.State === 'FL' ? answer({ HadError: true }) : answer(est(8.4, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  await h.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11-K', price: '22.29', fast: '' });
  await h.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11-K', price: '22.29', fast: '', withdraw: '1' });
  const seen = new Set();
  for (const { q } of h.sql) {
    const casts = new Map();
    for (const [, n, type = ''] of q.matchAll(/\$(\d+)(?:::([a-z]+(?:\[\])?))?/g)) casts.set(n, (casts.get(n) || new Set()).add(type));
    for (const [n, types] of casts) assert.strictEqual(types.size, 1, `$${n} is read as ${[...types].map((t) => t || 'bare').join(' and ')} in: ${q}`);
    seen.add(q.trim().split(/\s+/)[0]);
  }
  assert.deepStrictEqual([...seen].sort(), ['DELETE', 'INSERT', 'SELECT', 'UPDATE'], 'every kind of query was checked');
});

test('the product page and its price card still open while Gooten’s options list is down', async () => {
  const down = (u, o) => (String(u).includes('productvariants') ? answer({}, 503) : fakeGooten(MUG)(u, o));
  const row = { sku: 'MUG-11', label: '11oz', item_cost: '7.90', ship_std: '5.49', ship_fast: null, price: '21.29', fast_adds: null,
    dearest: 'Augusta, ME', checked_at: new Date(), approved_price: '21.29', approved_fast: null, notes: '' };
  const html = await harness({ rows: [row], fetcher: down }).page({ product: '186', prices_ok: 'Approved.' });
  assert.match(html, /Gooten’s list of options for this product could not be loaded just now/);
  assert.match(html, /<div class="ok">Approved\.<\/div>/, 'an approval’s own message still shows');
  assert.match(html, /<b>Approved \$21\.29<\/b>/);
});

test('a clean run that removes an approved price for a SKU Gooten dropped says the approval went', async () => {
  const h = harness({ deleted: [{ sku: 'MUG-9-W', label: '9oz', approved_price: '19.99' }, { sku: 'MUG-9-K', label: '9oz', approved_price: null }],
    fetcher: fakeGooten(MUG, () => answer(est(7.9, 5))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.match(html, /2 older prices were removed: Gooten no longer lists those SKUs for this product\. 1 of them had been approved \(9oz, MUG-9-W\): that approval is gone/);
});

test('sizes last checked well before the others are flagged, so a run lost to a restart shows', async () => {
  const at = (h) => new Date(Date.now() - h * 3600 * 1000);
  const row = (sku, checked) => ({ sku, label: sku, item_cost: '7.90', ship_std: '5.49', ship_fast: null, price: '21.29', fast_adds: null,
    dearest: 'Augusta, ME', checked_at: checked, approved_price: null, approved_fast: null, notes: '' });
  let html = await harness({ rows: [row('A', at(0)), row('B', at(0.3)), row('C', at(30))] }).page({ product: '186' });
  assert.match(html, /1 size was last checked well before the others/);
  html = await harness({ rows: [row('A', at(0)), row('B', at(0.3))] }).page({ product: '186' });
  assert.doesNotMatch(html, /last checked well before/, 'one run’s own spread is not flagged');
});

test('stored notes show on the row, warnings as warnings, escaped', async () => {
  const row = { sku: 'MUG-11', label: '11oz', item_cost: '7.90', ship_std: '5.49', ship_fast: null, price: '21.29', fast_adds: null,
    dearest: 'Augusta, ME', checked_at: new Date(), approved_price: null, approved_fast: null,
    notes: 'The colors cost Gooten different amounts; this is the dearest.\nCheck: Gooten lists no cost for some colors <b>' };
  const html = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(html, /<div class="muted" style="font-size:12px">The colors cost Gooten different amounts; this is the dearest\.<\/div>/);
  assert.match(html, /<div class="warn" style="font-size:12px;margin-top:4px">Check: Gooten lists no cost for some colors &lt;b&gt;<\/div>/);
});

test('sizes past the 40-size cap keep their rows when Gooten reorders its list', async () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ Sku: `BAG-${i}`, PriceInfo: { Price: 5 }, Options: [{ Name: 'Size', Value: `${i + 1} in` }] }));
  const h = harness({ fetcher: fakeGooten(many, () => answer(est(5, 4))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 40);
  assert.match(html, /40 of 45 sizes were checked this time \(those never checked, then those checked longest ago, go first\)\. Press again to check the rest\./);
  assert.deepStrictEqual(listCleanup(h)[0].params[1], many.map((v) => v.Sku), 'all 45 listed SKUs are kept, not just the 40 priced');
});

test('pressing again works through every size: never checked first, then the longest ago, whatever order Gooten lists them in', async () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ Sku: `BAG-${i}`, PriceInfo: { Price: 5 }, Options: [{ Name: 'Size', Value: `${i + 1} in` }] }));
  /* BAG-0..39 were priced by the last press (BAG-39 the earliest); 40..44 never were. */
  const stored = many.slice(0, 40).map((v, i) => ({ sku: v.Sku, checked_at: new Date(Date.now() - (i + 1) * 60000), ship_fast: null, fast_adds: null }));
  const asked = new Set();
  const h = harness({ stored, fetcher: fakeGooten([...many].reverse(), (sku) => { asked.add(sku); return answer(est(5, 4)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  const want = ['BAG-40', 'BAG-41', 'BAG-42', 'BAG-43', 'BAG-44', ...Array.from({ length: 35 }, (_, i) => `BAG-${39 - i}`)];
  assert.deepStrictEqual([...asked].sort(), want.sort(), 'the 5 never checked, then the 35 checked longest ago');
  assert.ok(!asked.has('BAG-0') && !asked.has('BAG-4'), 'the 5 checked most recently wait for the next press');
});

test('a colour whose SKU the shop cannot take is left out, and the size is still priced', async () => {
  const asked = [];
  const h = harness({ fetcher: fakeGooten([
    { Sku: 'MUG#11-K', PriceInfo: { Price: 9 }, Options: [{ Name: 'Size', Value: '11oz' }, { Name: 'Accent Color', Value: 'Black' }] },
    { Sku: 'MUG-11-W', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }, { Name: 'Accent Color', Value: 'White' }] },
  ], (sku) => { asked.push(sku); return answer(est(7.9, 5)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.deepStrictEqual([...new Set(asked)], ['MUG-11-W']);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 1);
  assert.strictEqual(notesOf(h, 'MUG-11-W'), '1 color has a SKU the shop cannot take (MUG#11-K), so it was left out; it cannot be ordered here either.');

  const only = harness({ fetcher: fakeGooten([{ Sku: 'MUG#11', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }] }],
    (sku) => { asked.push(sku); return answer(est(7.9, 5)); }) });
  asked.length = 0;
  await only.post('/admin/gooten/prices', { product: '186' });
  assert.match(await only.settled(), /its SKU has characters the shop cannot take/);
  assert.strictEqual(asked.length, 0, 'Gooten is not even asked');
});

test('a size whose decoration techniques cost different amounts says so as a warning, naming the dearest', async () => {
  const h = harness({ fetcher: fakeGooten([
    { Sku: 'CAP-DTG', PriceInfo: { Price: 9 }, Options: [{ Name: 'Size', Value: 'One' }, { Name: 'Color', Value: 'Black' }, { Name: 'Decoration Technique', Value: 'DTG' }] },
    { Sku: 'CAP-EMB', PriceInfo: { Price: 14 }, Options: [{ Name: 'Size', Value: 'One' }, { Name: 'Color', Value: 'Black' }, { Name: 'Decoration Technique', Value: 'Embroidery' }] },
  ], () => answer(est(14, 5))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.strictEqual(notesOf(h, 'CAP-EMB'), 'Check: this size’s Decoration Technique options cost Gooten different amounts, and one price covers the dearest (Color: Black, Decoration Technique: Embroidery): a cheaper Decoration Technique pays the same.');
});

const notesAdded = (h) => ran(h, /^\s*UPDATE gooten_prices SET notes = CONCAT_WS/);

test('a stored colour with no catalog cost that Gooten firmly will not price never fails its size on every press', async () => {
  const TEES = [
    { Sku: 'TEE-M-K', PriceInfo: { Price: 10 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Black' }] },
    { Sku: 'TEE-M-H', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Heather' }] },
  ];
  const stored = [{ sku: 'TEE-M-H', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null, approved_price: '27.99', notes: '' }];
  let h = harness({ stored, superseded: [{ sku: 'TEE-M-H', approved_price: '27.99' }],
    fetcher: fakeGooten(TEES, (sku) => (sku === 'TEE-M-H' ? answer({ HadError: true, Errors: [{ ErrorMessage: 'Out of stock' }] }) : answer(est(10, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  let html = await h.settled();
  assert.doesNotMatch(html, /Not priced/);
  assert.deepStrictEqual(ran(h, /INSERT INTO gooten_prices/).map((x) => x.params[1]), ['TEE-M-K'], 'priced from the colour that answered');
  assert.match(notesOf(h, 'TEE-M-K'), /^Check: Gooten says it cannot supply TEE-M-H \(standard to Olympia, WA: Out of stock\), a color its catalog gives no cost, so this price is from the other colors\.$/m);
  assert.deepStrictEqual(sizeCleanup(h)[0].params, [186, 'TEE-M-K', ['TEE-M-H']], 'the colour that cannot be priced loses its row');
  assert.deepStrictEqual(notesAdded(h).map((x) => x.params), [[186, 'TEE-M-K', 'Check: an approval was removed: $27.99 for TEE-M-H, when this size moved to TEE-M-K. Approve this price if it is right.']],
    'the lost approval is written on the new row, so a restart keeps it');

  /* No answer at all about it (a throttle) still fails the size, and removes nothing. */
  h = harness({ stored, fetcher: fakeGooten(TEES, (sku) => (sku === 'TEE-M-H' ? answer({}, 429) : answer(est(10, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  html = await h.settled();
  assert.match(html, /Not priced:.*\(TEE-M-H\): standard to Olympia, WA: Gooten answered 429/s);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.strictEqual(sizeCleanup(h).length, 0);
});

test('an approval a run removed stays said on the size until it is approved again', async () => {
  const line = 'Check: an approval was removed: $27.99 for TEE-M-H, when this size moved to TEE-M-K. Approve this price if it is right.';
  const run = async (approved) => {
    const h = harness({ stored: [{ sku: 'MUG-11', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null, approved_price: approved, notes: `Older note\n${line}` }],
      fetcher: fakeGooten(MUG, () => answer(est(7.9, 5))) });
    await h.post('/admin/gooten/prices', { product: '186' });
    await h.settled();
    return notesOf(h, 'MUG-11');
  };
  assert.strictEqual(await run(null), line, 'carried while the size is not approved; other old notes are worked out afresh');
  assert.strictEqual(await run('21.29'), '', 'dropped once it is approved again');

  /* A SKU Gooten dropped: said on the size’s remaining row, found by its size key; never by a label, which can be shared. */
  const h = harness({ deleted: [{ sku: 'MUG-11-OLD', label: '11oz', size_key: 'K', approved_price: '19.99' }, { sku: 'MUG-X', label: '11oz', size_key: '', approved_price: '9.99' }],
    fetcher: fakeGooten(MUG, () => answer(est(7.9, 5))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  const add = notesAdded(h);
  assert.strictEqual(add.length, 1, 'a row with no size key gets no guessed note');
  assert.match(add[0].q, /AND size_key = \$2::text/);
  assert.deepStrictEqual(add[0].params, [186, 'K', 'Check: an approval was removed: $19.99 for MUG-11-OLD, which Gooten no longer lists. Approve this price if it is right.']);
});

test('a size that moves colour keeps the faster figures its old colour held when the faster answer is unclear', async () => {
  const TEES = [
    { Sku: 'TEE-M-W', PriceInfo: { Price: 9.5 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'White' }] },
    { Sku: 'TEE-M-K', PriceInfo: { Price: 11 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Black' }] },
  ];
  const stored = [{ sku: 'TEE-M-W', checked_at: new Date('2026-11-20T18:00:00Z'), ship_fast: '10.00', fast_adds: '5.00', approved_price: null, notes: '' }];
  const h = harness({ stored, fetcher: fakeGooten(TEES, (sku, to, speed) => (speed === 'Expedited' && to.State === 'FL'
    ? answer({ HadError: true, Errors: [{ ErrorMessage: 'Not available' }] }) : answer(est(11, speed === 'Standard' ? 5 : 10)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  const [ins] = ran(h, /INSERT INTO gooten_prices/);
  assert.strictEqual(ins.params[1], 'TEE-M-K');
  assert.deepStrictEqual([ins.params[6], ins.params[8]], ['10.00', '5.00'], 'not wiped by the move');
  assert.match(ins.params[10], /so its figures are from the check on Nov 20, 2026 of TEE-M-W\. Press again later\./);
});

test('a remote town Gooten firmly will not ship to is left out and said; a core address never is', async () => {
  const refuseAt = (city, words = 'Cannot ship to this postal code') => ({ price: async (items, to, speed) => {
    if (to.city === city) throw new G.GootenError(words, 'refused', 200, true);
    return est(7.9, speed === 'standard' ? (to.city === 'Augusta' ? 12 : 8) : 15);
  } });
  const q = await P.quoteSku(refuseAt('Key West'), 'MUG-11', NOW);
  assert.deepStrictEqual(q.skipped, ['Key West, FL: Cannot ship to this postal code']);
  assert.strictEqual(q.std, 12);
  assert.strictEqual(q.fast, 15, 'the town is left out of faster shipping too');
  await assert.rejects(P.quoteSku(refuseAt('Augusta'), 'MUG-11', NOW), /standard to Augusta, ME: Cannot ship/, 'a core address must answer');
  await assert.rejects(P.quoteSku({ price: async (items, to) => { if (to.city === 'Ely') throw new G.GootenError('Gooten answered 429.', 'refused', 429); return est(7.9, 8); } }, 'MUG-11', NOW),
    /Ely, NV: Gooten answered 429/, 'a throttle at a remote town is no answer, not a no');
  assert.ok(P.PROBES.filter((p) => p.remote).every((p) => ['Key West', 'Ely', 'Fort Kent'].includes(p.city)));

  const h = harness({ fetcher: fakeGooten(MUG, (sku, to) => (to.City === 'Fort Kent' ? answer({ HadError: true, Errors: [{ ErrorMessage: 'No carrier serves this ZIP' }] }) : answer(est(7.9, 5)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.match(notesOf(h, 'MUG-11'), /^Check: Gooten would not price shipping to Fort Kent, ME: No carrier serves this ZIP, so this price leaves that town out\. A customer there may not be shippable\.$/m);
});

test('past 40 sizes, older rows are expected and are not blamed on a failure', async () => {
  const at = (h) => new Date(Date.now() - h * 3600 * 1000);
  const row = (sku, checked) => ({ sku, label: sku, item_cost: '7.90', ship_std: '5.49', ship_fast: null, price: '21.29', fast_adds: null,
    dearest: 'Augusta, ME', checked_at: checked, approved_price: null, approved_fast: null, notes: '' });
  const rows = Array.from({ length: 45 }, (_, i) => row(`S-${i}`, at(i < 40 ? 0 : 30)));
  const html = await harness({ rows }).page({ product: '186' });
  assert.match(html, /5 sizes were last checked well before the others: this product has more sizes than one press checks \(40\)/);
  assert.doesNotMatch(html, /a check stopped part-way/);
});

test('a remote town’s firm no never takes faster shipping from everyone, and a skipped town’s faster call does not matter', async () => {
  const api = (fast) => ({ price: async (items, to, speed) => (speed === 'standard' ? est(7.9, 8) : fast(to)) });
  const refuse = (words) => { throw new G.GootenError(words, 'refused', 200, true); };
  /* Gooten sells faster to every core address but says no for Fort Kent. */
  let q = await P.quoteSku(api((to) => (to.city === 'Fort Kent' ? refuse('ShipType Expedited not available') : est(7.9, to.city === 'Ely' ? 16 : 12))), 'MUG-11', NOW);
  assert.strictEqual(q.fast, 16, 'faster still offered, priced to cover a remote town it is sold to');
  assert.deepStrictEqual(q.fastOff, ['Fort Kent, ME']);
  /* A core address saying no still means none. */
  q = await P.quoteSku(api((to) => (to.city === 'Helena' ? refuse('ShipType Expedited not available') : est(7.9, 12))), 'MUG-11', NOW);
  assert.strictEqual(q.fast, null);
  /* A remote town with no faster answer (a throttle) fails the SKU only while the town is in the price. */
  const throttled = (to) => { if (to.city === 'Key West') throw new G.GootenError('Gooten answered 429.', 'refused', 429); return est(7.9, 12); };
  await assert.rejects(P.quoteSku(api(throttled), 'MUG-11', NOW), /expedited to Key West, FL: Gooten answered 429/);
  q = await P.quoteSku({ price: async (items, to, speed) => {
    if (to.city === 'Key West') { if (speed === 'standard') refuse('Cannot ship to this postal code'); throw new G.GootenError('Gooten answered 429.', 'refused', 429); }
    return est(7.9, speed === 'standard' ? 8 : 12);
  } }, 'MUG-11', NOW);
  assert.deepStrictEqual(q.skipped, ['Key West, FL: Cannot ship to this postal code']);
  assert.strictEqual(q.fast, 12, 'the skipped town’s throttled faster call is ignored');

  const h = harness({ fetcher: fakeGooten(MUG, (sku, to, speed) => (speed === 'Expedited' && to.City === 'Fort Kent'
    ? answer({ HadError: true, Errors: [{ ErrorMessage: 'ShipType not available' }] }) : answer(est(7.9, speed === 'Standard' ? 5 : 9)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.match(notesOf(h, 'MUG-11'), /^Faster shipping is not sold to Fort Kent, ME, so a customer there can have standard only\.$/m);
});

test('a replaced run asks Gooten nothing more', async () => {
  let calls = 0, stop = false;
  const api = { price: async () => { calls++; stop = true; return est(7.9, 5); } };
  await assert.rejects(P.quoteSku(api, 'MUG-11', { ...NOW, stopped: () => stop }), /replaced by a newer one/);
  assert.strictEqual(calls, 4, 'the batch in flight finishes; no new batch starts');
});

test('kept faster figures carry the date they were really read', async () => {
  const read = new Date('2026-11-01T18:00:00Z');
  const h = harness({ stored: [{ sku: 'MUG-11', checked_at: new Date('2026-11-20T18:00:00Z'), fast_checked_at: read, ship_fast: '9.00', fast_adds: '4.00', approved_price: null, notes: '' }],
    fetcher: fakeGooten(MUG, (sku, to, speed) => (speed === 'Expedited' && to.State === 'FL' ? answer({ HadError: true }) : answer(est(7.9, 5)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  const [ins] = ran(h, /INSERT INTO gooten_prices/);
  assert.match(ins.params[10], /so its figures are from the check on Nov 1, 2026\./, 'not the Nov 20 check that also kept them');
  assert.strictEqual(ins.params[12], read, 'and the date stays stored with them');
  assert.match(ins.q, /fast_checked_at = EXCLUDED\.fast_checked_at/);
  assert.match(ins.q, /COALESCE\(\$13::timestamptz, NOW\(\)\)/, 'figures read now are dated now');
  const fresh = harness({ fetcher: fakeGooten(MUG, () => answer(est(7.9, 5))) });
  await fresh.post('/admin/gooten/prices', { product: '186' });
  await fresh.settled();
  assert.strictEqual(ran(fresh, /INSERT INTO gooten_prices/)[0].params[12], null);
});

test('a SKU Gooten’s list leaves out once is marked, not removed; the card says so on its row', async () => {
  const h = harness({ marked: [{ sku: 'MUG-9-W', label: '9oz' }], fetcher: fakeGooten(MUG, () => answer(est(7.9, 5))) });
  const before = Date.now();
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  const [del] = listCleanup(h);
  assert.match(del.q, /missing_since IS NOT NULL AND missing_since < \$3::timestamptz/, 'only rows marked by an earlier check');
  assert.ok(del.params[2] instanceof Date && del.params[2].getTime() <= before - 3600 * 1000 + 50, 'at least an hour earlier');
  const mark = ran(h, /UPDATE gooten_prices SET missing_since = NOW\(\)/);
  assert.strictEqual(mark.length, 1);
  assert.ok(h.sql.indexOf(mark[0]) > h.sql.indexOf(del), 'marked after the removal, so a row is never marked and removed in one check');
  assert.deepStrictEqual(ran(h, /SET missing_since = NULL WHERE/)[0].params, [186, ['MUG-11']], 'a SKU back in the list is unmarked');
  assert.match(html, /1 price is for a SKU Gooten’s list left out this time \(9oz, MUG-9-W\): kept for now/);
  assert.match(ran(h, /INSERT INTO gooten_prices/)[0].q, /missing_since = NULL/, 'a row priced again is unmarked');

  const row = { sku: 'MUG-9-W', label: '9oz', item_cost: '7.90', ship_std: '5.49', ship_fast: null, price: '21.29', fast_adds: null,
    dearest: 'Augusta, ME', checked_at: new Date(), approved_price: '21.29', approved_fast: null, notes: '', missing_since: new Date('2026-11-29T15:00:00Z') };
  const card = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(card, /Gooten’s list left this SKU out on Nov 29, 2026\. It is removed if a check an hour or more after that still leaves it out\./);
});

test('an approval removed with a dropped SKU is noted on its size by key, and a tie keeps honest words', async () => {
  let h = harness({ deleted: [{ sku: 'MUG-11-OLD', label: '11oz', size_key: '[["Size","11oz"]]', approved_price: '19.99' }], fetcher: fakeGooten(MUG, () => answer(est(7.9, 5))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  const [add] = notesAdded(h);
  assert.match(add.q, /AND size_key = \$2::text/);
  assert.strictEqual(add.params[1], '[["Size","11oz"]]');
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/)[0].params[13], '[["Size","11oz"]]', 'each row stores its size key');

  const TEES = [
    { Sku: 'TEE-M-K', PriceInfo: { Price: 10 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Black' }] },
    { Sku: 'TEE-M-H', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Heather' }] },
  ];
  h = harness({ stored: [{ sku: 'TEE-M-H', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null, approved_price: '25.49', notes: '' }],
    fetcher: fakeGooten(TEES, () => answer(est(10, 5.49))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.match(notesOf(h, 'TEE-M-H'), /asked directly it costs the same as TEE-M-K, the dearest listed, so the size stays on it\./);
});

test('only Gooten’s own words that a colour cannot be had, or that it cannot ship to a town, let it be priced around', async () => {
  const TEES = [
    { Sku: 'TEE-M-K', PriceInfo: { Price: 10 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Black' }] },
    { Sku: 'TEE-M-H', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Heather' }] },
  ];
  const stored = [{ sku: 'TEE-M-H', checked_at: new Date(Date.now() - 864e5), ship_fast: null, fast_adds: null, approved_price: '27.99', notes: '' }];
  for (const reply of [answer({ HadError: true }), answer({ HadError: true, Errors: [{ ErrorMessage: 'Something went wrong' }] }),
    answer(est(0, 5))]) {
    const h = harness({ stored, fetcher: fakeGooten(TEES, (sku) => (sku === 'TEE-M-H' ? reply : answer(est(10, 5.49)))) });
    await h.post('/admin/gooten/prices', { product: '186' });
    const html = await h.settled();
    assert.match(html, /Not priced:.*\(TEE-M-H\)/s, 'a vague answer about the stored colour fails the size');
    assert.strictEqual(sizeCleanup(h).length, 0, 'and its approved row stays');
  }
  for (const words of ['Out of stock', 'This SKU is discontinued', 'Product 123 not found', 'Product not available',
    'This item is currently unavailable', 'This SKU is inactive', 'Inactive SKU: TEE-M-H', 'Inactive product',
    'Cannot price item: SKU discontinued', 'No pricing available: SKU discontinued']) assert.ok(P.itemGone(words), words);
  for (const words of ['Gooten refused that.', 'Something went wrong', 'Gooten’s figures could not make a safe price.', 'Not available', 'Unavailable',
    'ShipToAddress: Shipping not available for this address', 'Item out of stock for expedited shipping', 'Product not available in this region',
    'Product pricing is temporarily unavailable', 'Product pricing is unavailable', 'Item quote service unavailable',
    'Pricing service error: SKU discontinued', 'Request limit reached: item out of stock', 'Order limit exceeded, SKU discontinued',
    'Internal error: product not found', 'An error occurred: item out of stock', 'Product service unavailable, try again later', 'Item lookup unavailable', 'Recipe inactive',
    'Inactive', 'Item temporarily out of stock', 'SKU not found: rate limit exceeded']) assert.ok(!P.itemGone(words), words);

  /* A remote town: a vague no is no answer, not a reason to leave the town out. */
  await assert.rejects(P.quoteSku({ price: async (items, to) => { if (to.city === 'Key West') throw new G.GootenError('Gooten refused that.', 'refused', 200, true); return est(7.9, 8); } }, 'MUG-11', NOW),
    /standard to Key West, FL: Gooten refused that/);
});

test('firm faster refusals from a core address mean faster shipping is gone, even when others priced it', async () => {
  const stored = [{ sku: 'MUG-11', checked_at: new Date(), ship_fast: '11.00', fast_adds: '6.00', approved_price: '20.80', notes: '' }];
  const h = harness({ stored, fetcher: fakeGooten(MUG, (sku, to, speed) => (speed === 'Expedited' && to.City === 'Bismarck'
    ? answer({ HadError: true, Errors: [{ ErrorMessage: 'ShipType not available' }] }) : answer(est(7.9, speed === 'Standard' ? 5 : 11)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  const [ins] = ran(h, /INSERT INTO gooten_prices/);
  assert.deepStrictEqual([ins.params[6], ins.params[8]], [null, null], 'not kept: the approval then shows faster shipping as gone');
  assert.strictEqual(ins.params[10], 'Gooten says it does not sell faster shipping to every address, so none is offered.');

  /* A firm no at one core address and a vague one at another: still gone. */
  const both = harness({ stored, fetcher: fakeGooten(MUG, (sku, to, speed) => (speed !== 'Expedited' ? answer(est(7.9, 5))
    : to.City === 'Bismarck' ? answer({ HadError: true, Errors: [{ ErrorMessage: 'ShipType not available' }] })
      : to.City === 'Olympia' ? answer({ HadError: true, Errors: [{ ErrorMessage: 'Something went wrong' }] }) : answer(est(7.9, 11)))) });
  await both.post('/admin/gooten/prices', { product: '186' });
  await both.settled();
  const [b] = ran(both, /INSERT INTO gooten_prices/);
  assert.deepStrictEqual([b.params[6], b.params[8]], [null, null]);

  /* Only vague answers, nothing stored: no faster price, and no claim that Gooten does not sell it. */
  const vague = harness({ fetcher: fakeGooten(MUG, (sku, to, speed) => (speed === 'Expedited' && to.City === 'Miami' ? answer({ HadError: true, Errors: [{ ErrorMessage: 'Not available' }] })
    : answer(est(7.9, speed === 'Standard' ? 5 : 11)))) });
  await vague.post('/admin/gooten/prices', { product: '186' });
  await vague.settled();
  assert.strictEqual(notesOf(vague, 'MUG-11'), 'Gooten gave no clear faster answer for some addresses, so none is offered for now.');

  /* A remote town with no clear faster answer is never named as not sold to;
     it may be sold there and be the dearest, so faster stays unsettled (a
     stored faster price is kept) rather than priced without it. */
  const q = await P.quoteSku({ price: async (items, to, speed) => {
    if (speed === 'expedited' && to.city === 'Key West') throw new G.GootenError('Something went wrong', 'refused', 200, true);
    return est(7.9, speed === 'standard' ? 5 : 11);
  } }, 'MUG-11', NOW);
  assert.deepStrictEqual([q.fast, q.fastOff, q.fastUnsure], [null, [], true]);
});

test('the price card shows, and Withdraw stays possible, while Gooten is not set up', async () => {
  const row = { sku: 'MUG-11', label: '11oz', item_cost: '7.90', ship_std: '5.49', ship_fast: null, price: '21.29', fast_adds: null,
    dearest: 'Augusta, ME', checked_at: new Date(), approved_price: '21.29', approved_fast: null, notes: '' };
  const routes = {};
  const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
  O.registerGooten(app, { pool: { query: async (q) => (/SELECT \* FROM gooten_prices/.test(q) ? { rows: [row] } : { rows: [], rowCount: 0 }) },
    requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (x) => String(x), money: (n) => `$${Number(n).toFixed(2)}`,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, back: () => {}, staffId: () => 1, mayUse: () => true, env: {},
    fetcher: fakeGooten(MUG), pricePauseMs: 0 });
  const html = await new Promise((resolve) => { const res = { set() {}, status() { return res; }, json: resolve, send: resolve }; routes['GET /admin/gooten']({ query: { product: '186' } }, res); });
  assert.match(html, /Gooten is not set up/);
  assert.match(html, /<b>Approved \$21\.29<\/b>/);
  assert.match(html, /name="withdraw" value="1"/);
  assert.doesNotMatch(html, /action="\/admin\/gooten\/prices"/, 'no check button that could only be refused');
  assert.match(html, /so prices cannot be checked now\. Approving and withdrawing still work\./);
});

test('a run that finished every step is never reported as stopped, even when a newer press lands during its last write', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let release, holding = false;
  const held = new Promise((r) => { release = r; });
  const h = harness({ fetcher: fakeGooten(MUG, () => answer(est(7.9, 5))),
    beforeQuery: async (q) => { if (/SET missing_since = NOW\(\)/.test(q) && !holding) { holding = true; await held; } } });
  await h.post('/admin/gooten/prices', { product: '186' });   // run A: its last write hangs
  for (let i = 0; i < 200 && !holding; i++) await new Promise((x) => setTimeout(x, 5));
  assert.ok(holding);
  t.mock.timers.tick(61 * 60 * 1000);
  assert.match((await h.post('/admin/gooten/prices', { product: '187' })).to, /prices_started=1/);
  await h.settled('187');
  release();
  for (let i = 0; i < 20; i++) await new Promise((x) => setTimeout(x, 5));
  t.mock.timers.reset();
  assert.doesNotMatch(await h.page({ product: '186' }), /stopped by a newer one/);
});

test('a run stopped by a newer press on another product says so, never reads as a clean check', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let unstick, calls = 0;
  const stuck = new Promise((r) => { unstick = r; });
  const h = harness({ fetcher: fakeGooten(MUG, async () => { if (++calls <= 4) await stuck; return answer(est(7.9, 5)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  for (let i = 0; i < 200 && calls < 4; i++) await new Promise((x) => setTimeout(x, 5));
  t.mock.timers.tick(61 * 60 * 1000);
  await h.post('/admin/gooten/prices', { product: '187' });
  await h.settled('187');
  unstick();
  for (let i = 0; i < 20; i++) await new Promise((x) => setTimeout(x, 5));
  t.mock.timers.reset();
  assert.match(await h.page({ product: '186' }), /This check was stopped by a newer one before it finished\. Press again to check every size\./);
});

test('a newer press stops a stale run on another product, and the removed-approval line follows the size across colour moves', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  let unstick;
  const stuck = new Promise((r) => { unstick = r; });
  let calls = 0;
  const h = harness({ fetcher: fakeGooten(MUG, async () => { if (++calls <= 4) await stuck; return answer(est(7.9, 5)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });                         // run A hangs on its first batch
  for (let i = 0; i < 200 && calls < 4; i++) await new Promise((x) => setTimeout(x, 5));
  assert.match((await h.post('/admin/gooten/prices', { product: '187' })).to, /Another product’s prices are being worked out/);
  t.mock.timers.tick(61 * 60 * 1000);
  assert.match((await h.post('/admin/gooten/prices', { product: '187' })).to, /prices_started=1/, 'a stale run no longer blocks another product');
  await h.settled('187');
  const before = ran(h, /INSERT INTO gooten_prices/).length;
  unstick();
  for (let i = 0; i < 20; i++) await new Promise((x) => setTimeout(x, 5));
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, before, 'the stale run on 186 stops instead of writing alongside');
  assert.strictEqual(calls, 4 + 30, 'and asks Gooten nothing more: only the newer run’s calls');
  t.mock.timers.reset();

  /* The size moved A -> B (B carries the line), now B -> C: C still says it. */
  const line = 'Check: an approval was removed: $21.00 for TEE-M-A, when this size moved to TEE-M-B. Approve this price if it is right.';
  const TEES = [
    { Sku: 'TEE-M-B', PriceInfo: { Price: 9 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Blue' }] },
    { Sku: 'TEE-M-C', PriceInfo: { Price: 11 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Cream' }] },
  ];
  const moved = harness({ stored: [{ sku: 'TEE-M-B', checked_at: new Date(), ship_fast: null, fast_adds: null, approved_price: null, notes: line }],
    fetcher: fakeGooten(TEES, () => answer(est(11, 5))) });
  await moved.post('/admin/gooten/prices', { product: '186' });
  await moved.settled();
  assert.match(notesOf(moved, 'TEE-M-C'), new RegExp(line.replace(/[.$()]/g, '\\$&')));
});

test('a template page shows what the designer shows: the blank with its color, never another product’s sample photo', async () => {
  /* Live answers, 2026-12-07 (trimmed): a red accent mug, and the acrylic heart
     whose sample photo Gooten gives as a black accent mug (owner: "make sure all
     the products match. The mug colors do not match either"). */
  const CDN = 'https://az412349.cdn.gooten.com/';
  const lay = (id, type, z, x2, y2, more = {}) => ({ Id: id, Type: type, ZIndex: z, X1: 0, Y1: 0, X2: x2, Y2: y2, ...more });
  const T = {
    'MUG-RED': { Options: [{ Name: 'Single', IsDefault: true, ImageUrl: CDN + 'product-accentmugs/Preview/Mug_red_PreviewImage.png', Spaces: [{ Id: 'A', Description: 'Default', Layers: [
      lay('0C6FD', 'Design', 0, 3660, 1200, { BackgroundImageUrl: CDN + 'product-accentmugs/Backgrounds/Accent-Mug_Background.png' }),
      { Id: '6C9AC', Type: 'Image', ZIndex: 1, IncludeInPrint: true, X1: 548, Y1: 102, X2: 3086, Y2: 1047 },
      lay('6E61E', 'Design', 2, 3660, 1200, { OverlayImageUrl: CDN + 'product-accentmugs/Masks/Accent_Mugs-Mask.png' }),
      lay('BB771', 'Design', 3, 3660, 1200, { OverlayImageUrl: CDN + 'product-accentmugs/Overlays/New/Accent-Mugs_Overlay_Red.png' })] }] }] },
    'HEART-1': { Options: [{ Name: 'Single', IsDefault: true, ImageUrl: CDN + 'product-accentmugs/Preview/Mug_black_PreviewImage.png', Spaces: [{ Id: 'B', Description: 'Default', Layers: [
      lay('E45CC', 'Design', 0, 975, 975, { BackgroundImageUrl: CDN + 'product-acrylicornaments/Backgrounds/Frosted_Heart_Acrylic_Ornament_Background.png' }),
      { Id: '2B9D3', Type: 'Image', ZIndex: 1, IncludeInPrint: true, X1: 0, Y1: 0, X2: 975, Y2: 975 },
      lay('42C5B', 'Design', 2, 975, 975, { OverlayImageUrl: CDN + 'product-acrylicornaments/Masks/Frosted_Heart_Acrylic_Ornament_Mask.png' }),
      lay('F1535', 'Design', 3, 975, 975, { OverlayImageUrl: CDN + 'product-acrylicornaments/Overlays/Frosted_Heart_Acrylic_Ornament_Overlay.png' })] }] }] },
    'MetallicMug-Gold-11oz': { Options: [{ Name: 'Single', IsDefault: true, ImageUrl: CDN + 'product-metallicmugs/Backgrounds/MetallicMugs_White_Background.png', Spaces: [{ Id: 'D', Description: 'Default', Layers: [
      lay('24394', 'Design', 0, 2700, 1100, { BackgroundImageUrl: CDN + 'product-metallicmugs/Backgrounds/MetallicMugs_White_Background.png' }),
      { Id: '3B40A', Type: 'Image', ZIndex: 1, IncludeInPrint: true, X1: 300, Y1: 100, X2: 2400, Y2: 1000 },
      lay('7F9AE', 'Design', 3, 2700, 1100, { OverlayImageUrl: CDN + 'product-metallicmugs/Overlays/MetallicMugs_White_Overlay.png' })] }] }] },
    /* The Add reads only the default option: another option's picture is not judged. */
    'MetallicMug-Pink-11oz': { Options: [{ Name: 'Single', IsDefault: true, Spaces: [{ Id: 'D', Description: 'Default', Layers: [
      lay('24394', 'Design', 0, 2700, 1100, { BackgroundImageUrl: CDN + 'product-metallicmugs/Backgrounds/MetallicMugs_Pink_Background.png' }),
      { Id: '3B40A', Type: 'Image', ZIndex: 1, IncludeInPrint: true, X1: 300, Y1: 100, X2: 2400, Y2: 1000 }] }] },
    { Name: 'Other', IsDefault: false, Spaces: [{ Id: 'D', Description: 'Default', Layers: [
      lay('24394', 'Design', 0, 2700, 1100, { BackgroundImageUrl: CDN + 'product-metallicmugs/Backgrounds/MetallicMugs_White_Background.png' }),
      { Id: '3B40A', Type: 'Image', ZIndex: 1, IncludeInPrint: true, X1: 300, Y1: 100, X2: 2400, Y2: 1000 }] }] }] },
    /* Live 2026-12-08: the white tumbler's files name its product, Marka Copper. */
    'MarkaCopperTumbler-StainlessSteelStraw-White-20oz': { Options: [{ Name: 'Single', IsDefault: true, Spaces: [{ Id: 'D', Description: 'Default', Layers: [
      lay('89C83', 'Design', 0, 4180, 4480, { BackgroundImageUrl: CDN + 'product-markacoppertumblerswithstainlesssteelstraw/Background/MarkaCopperVacuumTumbler20oz_Background.png' }),
      { Id: 'F852E', Type: 'Image', ZIndex: 1, IncludeInPrint: true, X1: 644, Y1: 1813, X2: 3485, Y2: 3715 }] }] }] },
    'OVAL-1': { Options: [{ Name: 'Single', IsDefault: true, ImageUrl: CDN + 'product-framedcanvases/FramedCanvasBlack-Square.png', Spaces: [{ Id: 'C', Description: 'Default', Layers: [
      lay('34E1C', 'Design', 0, 1089, 789), { Id: 'E5284', Type: 'Image', ZIndex: 1, IncludeInPrint: true, X1: 0, Y1: 0, X2: 1089, Y2: 789 }] }] }] },
  };
  const fetcher = async (u) => { const sku = new URL(String(u)).searchParams.get('sku'); return answer(T[sku] || {}); };
  const h = harness({ fetcher });
  let html = await h.page({ sku: 'MUG-RED' });
  const designer = html.slice(html.indexOf('What the designer shows'), html.indexOf('Final size'));
  assert.match(designer, /<img src="https:\/\/az412349\.cdn\.gooten\.com\/product-accentmugs\/Backgrounds\/Accent-Mug_Background\.png"/, 'the blank');
  assert.match(designer, /Accent-Mugs_Overlay_Red\.png" alt="" loading="lazy" style="position:absolute;left:0%;top:0%;width:100%;height:100%"/, 'its red layer on it, in its box');
  assert.doesNotMatch(designer, /Mask/, 'never the mask, which would grey the print area');
  assert.match(designer, /title="Print area" style="position:absolute;left:14\.97%;top:8\.5%;width:69\.34%;height:78\.75%/, 'the print area, where the Add puts it');
  assert.match(html, /Gooten’s sample photo<\/p><a href="[^"]*Mug_red_PreviewImage\.png"/, 'a sample photo of this product is shown, and named');
  assert.match(html, /Accent_Mugs-Mask\.png[^<]*<\/a><div class="muted" style="font-size:12px">mask: left off<\/div>/, 'the layer table says the mask is left off');
  html = await h.page({ sku: 'HEART-1' });
  assert.doesNotMatch(html, /<img src="[^"]*Mug_black_PreviewImage/, 'never another product’s sample photo');
  assert.match(html, /sample photo for this template is of another product \(product-accentmugs\), so it is not shown/);
  assert.match(html.slice(html.indexOf('What the designer shows')), /Frosted_Heart_Acrylic_Ornament_Background\.png[\s\S]*Frosted_Heart_Acrylic_Ornament_Overlay\.png/, 'the heart, as the designer shows it');
  assert.doesNotMatch(html, /does not match this SKU/, 'a heart SKU names no colour: nothing to warn');
  html = await h.page({ sku: 'MUG-RED' });
  assert.doesNotMatch(html, /does not match this SKU/, 'the red mug’s files are red');
  html = await h.page({ sku: 'MetallicMug-Gold-11oz' });
  assert.match(html, /This SKU’s name says gold, but Gooten’s picture files for it are the white one, so the designer would show the wrong color\. “Add blank to the designer” leaves a color like this out\./,
    'a gold mug on Gooten’s white picture is said (owner: “The mug colors do not match”)');
  html = await h.page({ sku: 'MetallicMug-Pink-11oz' });
  assert.doesNotMatch(html, /SKU’s name says/, 'only the option the Add reads is judged');
  html = await h.page({ sku: 'MarkaCopperTumbler-StainlessSteelStraw-White-20oz' });
  assert.doesNotMatch(html, /SKU’s name says/, 'copper is the product’s name, not the white tumbler’s colour');
  html = await h.page({ sku: 'OVAL-1' });
  assert.match(html, /Gooten gives no blank picture or no print area for this side, so the designer leaves it out\./);
  assert.doesNotMatch(html, /What the designer shows/);
  assert.doesNotMatch(html, /<img src="[^"]*FramedCanvasBlack/);
  assert.match(html, /Gooten gives no blank picture to check its sample photo against, so the photo is not shown\./, 'never called another product when it cannot be checked');
});
