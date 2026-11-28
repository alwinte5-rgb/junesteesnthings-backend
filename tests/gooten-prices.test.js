'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../tools/lib/gooten');
const P = require('../tools/lib/gooten-prices');
const O = require('../tools/lib/gooten-orders');

const ENV = { GOOTEN_RECIPE_ID: 'recipe', GOOTEN_PARTNER_BILLING_KEY: 'sec/ret+key=' };
const est = (items, shipping) => ({ ItemsPrice: { ItemsTotalPrice: { Price: items } }, ShippingPrice: { ShippingTotal: { Price: shipping } } });
const NOW = { pauseMs: 0 };   // no pause between batches in tests

test('price = 2 x item + standard shipping at cost; faster adds its difference at cost (owner, 2026-11-28)', () => {
  /* The velveteen blanket the owner test-ordered: $51.87 item, $13.49 standard. */
  assert.deepStrictEqual(P.firmPrice({ item: 51.87, std: 13.49, fast: 17.49 }), { price: 117.23, fastAdds: 4 });
  assert.deepStrictEqual(P.firmPrice({ item: 7.9, std: 5.49, fast: null }), { price: 21.29, fastAdds: null });
  assert.strictEqual(P.firmPrice({ item: 0, std: 5 }), null, 'no item cost is never a free item');
  assert.strictEqual(P.firmPrice({ item: 5, std: null }), null, 'no shipping figure is never free shipping');
  assert.strictEqual(P.firmPrice({ item: 10, std: 5, fast: 4 }).fastAdds, 0, 'faster never takes money off');
  assert.strictEqual(P.upCent(0.1 + 0.2), 0.3, 'float noise does not add a cent');
  assert.strictEqual(P.upCent(1.001), 1.01, 'a part cent rounds up, never down');
});

test('Gooten products ship to the lower 48 only', () => {
  for (const s of ['IL', 'ca', 'DC', 'ME ']) assert.ok(P.shipsTo(s), s);
  for (const s of ['AK', 'HI', 'PR', 'GU', '', null]) assert.ok(!P.shipsTo(s), String(s));
  assert.ok(P.PROBES.every((p) => P.shipsTo(p.state)), 'every probe is in the lower 48');
});

test('a SKU is priced from the dearest address, and every standard answer is required', async () => {
  const ship = { WA: 9, CA: 8, MT: 11.5, TX: 7, FL: 10, ME: 12.25, ND: 9.5 };
  const asked = [];
  const api = { price: async (items, to, speed) => {
    asked.push(`${to.state}:${speed}`);
    assert.deepStrictEqual(items, [{ sku: 'MUG-11', qty: 1 }]);
    return est(7.9, speed === 'standard' ? ship[to.state] : ship[to.state] + 6);
  } };
  const q = await P.quoteSku(api, 'MUG-11', NOW);
  assert.deepStrictEqual(q, { item: 7.9, std: 12.25, fast: 18.25, dearest: 'Augusta, ME', itemVaries: false });
  assert.strictEqual(asked.length, P.PROBES.length * 2);

  const oneDown = { price: async (items, to, speed) => {
    if (to.state === 'MT' && speed === 'standard') throw new G.GootenError('Gooten answered 500.', 'refused');
    return est(7.9, 5);
  } };
  await assert.rejects(P.quoteSku(oneDown, 'MUG-11', NOW), /500/, 'a missing address could be the dearest one');

  const noFast = { price: async (items, to, speed) => {
    if (speed === 'expedited' && to.state === 'TX') throw new G.GootenError('No expedited.', 'refused');
    return est(7.9, 5);
  } };
  assert.strictEqual((await P.quoteSku(noFast, 'MUG-11', NOW)).fast, null, 'faster is offered only when every address has it');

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
  assert.deepStrictEqual(P.dearestSku(m), { sku: 'TEE-M-Heather', varies: true, unknown: false });
  assert.deepStrictEqual(P.dearestSku(l), { sku: 'TEE-L-White', varies: false, unknown: false }, 'a tie keeps white');
  assert.deepStrictEqual(P.dearestSku(xl), { sku: 'TEE-XL-White', varies: false, unknown: true });
  assert.deepStrictEqual(P.dearestSku({ sku: 'ONLY' }), { sku: 'ONLY', varies: false, unknown: false });
});


test('a throttle or a timeout on faster shipping fails the size; only Gooten saying no means "none"', async () => {
  const failing = (err) => ({ price: async (items, to, speed) => {
    if (speed === 'expedited' && to.state === 'FL') throw err;
    return est(7.9, 5);
  } });
  for (const [why, err] of [
    ['a 429 throttle', new G.GootenError('Gooten answered 429.', 'refused', 429)],
    ['a 500', new G.GootenError('Gooten answered 500.', 'refused', 500)],
    ['a timeout', new G.GootenError('Gooten did not answer in time.', 'unknown')],
    ['a bug', new TypeError('boom')],
  ]) await assert.rejects(P.quoteSku(failing(err), 'MUG-11', NOW), undefined, `${why} is no answer, so the stored faster figure must stay`);
  await assert.rejects(P.quoteSku(failing(new G.GootenError('Gooten answered 429.', 'refused', 429)), 'MUG-11', NOW), /expedited to Miami, FL: Gooten answered 429/,
    'the failure says which speed and address');
  for (const err of [new G.GootenError('ShipType not available.', 'refused', 200), new G.GootenError('Gooten answered 400.', 'refused', 400)]) {
    assert.strictEqual((await P.quoteSku(failing(err), 'MUG-11', NOW)).fast, null, err.message);
  }
});

test('an approval stands only while it still covers what Gooten sells and charges', () => {
  const ok = { price: '21.29', approved_price: '21.29', fast_adds: '6.00', approved_fast: '6.00' };
  assert.strictEqual(P.standing({ price: '21.29', approved_price: null }), 'new');
  assert.strictEqual(P.standing(ok), 'ok');
  assert.strictEqual(P.standing({ ...ok, fast_adds: null, approved_fast: null }), 'ok');
  assert.strictEqual(P.standing({ ...ok, price: '20.00' }), 'ok', 'a cheaper Gooten keeps the approved price');
  assert.strictEqual(P.standing({ ...ok, fast_adds: '5.00' }), 'ok', 'cheaper faster shipping keeps it too');
  assert.deepStrictEqual(P.changes({ ...ok, price: '22.00' }), { price: true, fast: null });
  assert.deepStrictEqual(P.changes({ ...ok, fast_adds: '7.00' }), { price: false, fast: 'risen' });
  assert.deepStrictEqual(P.changes({ ...ok, approved_fast: null }), { price: false, fast: 'new' }, 'a faster speed never approved is not approved');
  assert.deepStrictEqual(P.changes({ ...ok, fast_adds: null }), { price: false, fast: 'gone' }, 'an approved faster speed Gooten no longer sells');
  for (const r of [{ ...ok, price: '22.00' }, { ...ok, fast_adds: '7.00' }, { ...ok, approved_fast: null }, { ...ok, fast_adds: null }]) {
    assert.strictEqual(P.standing(r), 'changed', JSON.stringify(r));
  }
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
/** A fake Gooten: the catalog, these variants, and `price(sku, to, speed)` for each price call. */
const fakeGooten = (variants, price = () => ({})) => async (u, opts) => {
  const url = String(u);
  if (url.includes('catalog.json')) return answer(catalog);
  if (url.includes('productvariants')) return answer({ ProductVariants: variants });
  const body = JSON.parse(opts.body);
  return price(body.Items[0].SKU, body.ShipToAddress, body.Items[0].ShipType);
};
const MUG = [{ Sku: 'MUG-11', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }] }];

function harness({ rows = [], may = true, updateCount = 1, deleted = 0, older = 0, fetcher = fakeGooten(MUG) } = {}) {
  const routes = {}, sql = [];
  const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
  const pool = { query: async (q, params) => {
    sql.push({ q, params });
    if (/^\s*SELECT \* FROM gooten_prices/.test(q)) return { rows };
    if (/^\s*SELECT COUNT\(\*\)::int AS n FROM gooten_prices/.test(q)) return { rows: [{ n: older }] };
    if (/^\s*UPDATE gooten_prices/.test(q)) return { rowCount: updateCount };
    if (/^\s*DELETE FROM gooten_prices/.test(q)) return { rowCount: deleted };
    return { rows: [], rowCount: 0 };
  } };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const back = (res, path, key, msg) => res.redirect(`${path} ${key}=${msg}`);
  O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc, money: (n) => `$${Number(n).toFixed(2)}`,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, back, staffId: () => 1,
    mayUse: () => may, env: ENV, fetcher });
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
  const settled = async () => {
    for (let i = 0; i < 300; i++) {
      const html = await page({ product: '186' });
      if (!/Working out the sizes/.test(html)) return html;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('the price run never finished');
  };
  return { routes, sql, post, page, settled };
}
const ran = (h, re) => h.sql.filter((s) => re.test(s.q));

test('approving takes exactly the price shown, and Withdraw never approves', async () => {
  const h = harness();
  let r = await h.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '' });
  assert.match(r.to, /prices_ok=Approved/);
  const upd = h.sql.find((s) => /SET approved_price = price/.test(s.q));
  assert.deepStrictEqual(upd.params, ['MUG-11', 186, '21.29', null]);
  assert.match(upd.q, /price = \$3::numeric AND fast_adds IS NOT DISTINCT FROM \$4::numeric/, 'a price checked again since is refused');

  const stale = harness({ updateCount: 0 });
  r = await stale.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '4.00' });
  assert.match(r.to, /prices_err=That price changed/);

  const w = harness();
  r = await w.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '', withdraw: '1' });
  assert.match(r.to, /prices_ok=Approval withdrawn/);
  assert.ok(ran(w, /SET approved_price = NULL/).length && !ran(w, /SET approved_price = price/).length);
  r = await harness({ updateCount: 0 }).post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', withdraw: '1' });
  assert.match(r.to, /prices_err=There was no approval to withdraw/, 'a withdraw that changed nothing never says it did');

  for (const bad of [{ price: 'free' }, { price: '1e3' }, { price: '21.29', fast: 'x' }]) {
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
  let html = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(html, /2 × \$7\.90 \+ \$5\.49 = <b>\$21\.29<\/b>/);
  assert.match(html, /\+\$6\.00<div class="muted" style="font-size:12px">\$11\.49 − \$5\.49/);
  assert.match(html, /<b>Approved \$21\.29<\/b>/);
  assert.match(html, /11oz &lt;b&gt;/, 'Gooten text is escaped');
  assert.match(html, /checked Nov 28, 2026/, 'dates are the shop’s day: 7:30pm in Chicago is not tomorrow');
  /* A disabled submit button posts no name or value, so Withdraw must not ride on it. */
  assert.match(html, /<input type="hidden" name="withdraw" value="1">\s*<button type="submit" class="btn-ghost">Withdraw<\/button>/);
  assert.doesNotMatch(html, /<button[^>]*name="withdraw"/);

  html = await harness({ rows: [{ ...row, price: '23.00' }] }).page({ product: '186' });
  assert.match(html, /Changed since you approved it: the price now needs \$23\.00 \(approved \$21\.29\)\./);
  assert.match(html, /Approve the new price/);
  html = await harness({ rows: [{ ...row, fast_adds: '7.00' }] }).page({ product: '186' });
  assert.match(html, /faster shipping now needs \+\$7\.00 \(approved \+\$6\.00\)/, 'a faster rise is named, not shown as the same price');
  html = await harness({ rows: [{ ...row, fast_adds: null, ship_fast: null }] }).page({ product: '186' });
  assert.match(html, /Gooten no longer offers faster shipping to every address \(approved \+\$6\.00\)/);
  assert.doesNotMatch(html, /<b>Approved/, 'faster shipping that is gone is never shown as approved');

  html = await harness({ rows: [row], may: false }).page({ product: '186' });
  assert.doesNotMatch(html, /Firm prices for customers/, 'only the owner sees and sets prices');
});

test('working out prices answers at once, refuses a second press while it runs, and fills the table after', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = harness({ fetcher: fakeGooten(MUG, async (sku, to, speed) => { await gate; return answer(est(7.9, speed === 'Standard' ? 5.49 : 9.49)); }) });
  let r = await h.post('/admin/gooten/prices', { product: '186' });
  assert.match(r.to, /prices_ok=Working out the prices/);
  r = await h.post('/admin/gooten/prices', { product: '186' });
  assert.match(r.to, /prices_err=These prices are already being worked out/);
  let busy = '';
  for (let i = 0; i < 100 && !/0 of 1 done/.test(busy); i++) { busy = await h.page({ product: '186' }); await new Promise((x) => setTimeout(x, 5)); }
  assert.match(busy, /Working out the sizes: 0 of 1 done/, 'progress counts the sizes tried');
  assert.doesNotMatch(busy, /<button type="submit">(Work out firm prices|Check the prices again)/, 'no second press while it runs');
  release();
  const html = await h.settled();
  assert.match(html, /Last check: /);
  const ins = ran(h, /INSERT INTO gooten_prices/);
  assert.strictEqual(ins.length, 1);
  assert.deepStrictEqual(ins[0].params.slice(0, 2), [186, 'MUG-11']);
  assert.match(ins[0].q, /ON CONFLICT \(product_id, sku\)/, 'a SKU is priced per product');
  assert.deepStrictEqual(ins[0].params.slice(4, 10), [7.9, 5.49, 9.49, 21.29, 4, 'Olympia, WA']);
  r = await h.post('/admin/gooten/prices', { product: '186' });
  assert.match(r.to, /prices_ok=/, 'a finished run can be pressed again');
});

test('no price is stored from a missing answer, and an empty product says so', async () => {
  const h = harness({ fetcher: fakeGooten(MUG, () => answer({})) });
  await h.post('/admin/gooten/prices', { product: '186' });
  let html = await h.settled();
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.match(html, /Not priced:.*Size: 11oz \(MUG-11\): standard to Olympia, WA|Not priced:.*Size: 11oz \(MUG-11\): Gooten gave no standard price/s);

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

test('a full run prices each size from its dearest colour and clears rows for SKUs no longer used', async () => {
  const asked = new Set();
  const h = harness({ deleted: 1, fetcher: fakeGooten(TWO, (sku) => { asked.add(sku); return answer(est(sku === 'MUG-11-K' ? 8.4 : 9.9, 5.49)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.deepStrictEqual([...asked].sort(), ['MUG-11-K', 'MUG-15-W'], 'only the dearest colour of each size is asked about');
  const ins = ran(h, /INSERT INTO gooten_prices/);
  assert.deepStrictEqual(ins[0].params.slice(0, 5), [186, 'MUG-11-K', 'Accent Mugs', '11oz', 8.4]);
  assert.strictEqual(ins[0].params[7], 22.29, '2 x 8.40 + 5.49');
  assert.deepStrictEqual(ran(h, /DELETE FROM gooten_prices/)[0].params, [186, ['MUG-11-K', 'MUG-15-W']]);
  assert.match(html, /11oz: the colors cost Gooten different amounts, so the price is worked out from the dearest \(MUG-11-K\)/);
  assert.match(html, /1 older price was removed: its size is now priced from another color, or Gooten no longer lists it/);
});

test('a size whose new SKU failed keeps its old row and approval', async () => {
  const h = harness({ older: 1, fetcher: fakeGooten(TWO, (sku) => (sku === 'MUG-11-K' ? answer({ HadError: true }, 500) : answer(est(9.9, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.strictEqual(ran(h, /DELETE/).length, 0, 'nothing is removed while any size failed');
  assert.match(html, /Not priced:.*11oz \(MUG-11-K\)/s);
  assert.match(html, /1 older price is kept until every size prices cleanly/);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 1, 'the sizes that did price are still stored');
});

test('a size whose SKU the approve button cannot carry is never priced', async () => {
  const asked = [];
  const h = harness({ fetcher: fakeGooten([{ Sku: 'MUG#11', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }] }],
    (sku) => { asked.push(sku); return answer(est(7.9, 5)); }) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.strictEqual(asked.length, 0, 'Gooten is not even asked');
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 0);
  assert.match(html, /its SKU has characters the shop cannot take/);
});
