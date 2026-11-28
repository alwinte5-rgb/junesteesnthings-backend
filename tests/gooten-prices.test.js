'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../tools/lib/gooten');
const P = require('../tools/lib/gooten-prices');
const O = require('../tools/lib/gooten-orders');

const ENV = { GOOTEN_RECIPE_ID: 'recipe', GOOTEN_PARTNER_BILLING_KEY: 'sec/ret+key=' };
const est = (items, shipping) => ({ ItemsPrice: { ItemsTotalPrice: { Price: items } }, ShippingPrice: { ShippingTotal: { Price: shipping } } });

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
  const q = await P.quoteSku(api, 'MUG-11');
  assert.deepStrictEqual(q, { item: 7.9, std: 12.25, fast: 18.25, dearest: 'Augusta, ME', itemVaries: false });
  assert.strictEqual(asked.length, P.PROBES.length * 2);

  const oneDown = { price: async (items, to, speed) => {
    if (to.state === 'MT' && speed === 'standard') throw new G.GootenError('Gooten answered 500.', 'refused');
    return est(7.9, 5);
  } };
  await assert.rejects(P.quoteSku(oneDown, 'MUG-11'), /500/, 'a missing address could be the dearest one');

  const noFast = { price: async (items, to, speed) => {
    if (speed === 'expedited' && to.state === 'TX') throw new G.GootenError('No expedited.', 'refused');
    return est(7.9, 5);
  } };
  assert.strictEqual((await P.quoteSku(noFast, 'MUG-11')).fast, null, 'faster is offered only when every address has it');

  const empty = { price: async () => ({}) };
  await assert.rejects(P.quoteSku(empty, 'MUG-11'), /no standard price/);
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

test('an approved price that Gooten has since overtaken must be approved again', () => {
  assert.strictEqual(P.standing({ price: '21.29', approved_price: null }), 'new');
  assert.strictEqual(P.standing({ price: '21.29', approved_price: '21.29', fast_adds: null, approved_fast: null }), 'ok');
  assert.strictEqual(P.standing({ price: '20.00', approved_price: '21.29' }), 'ok', 'a cheaper Gooten keeps the approved price');
  assert.strictEqual(P.standing({ price: '22.00', approved_price: '21.29' }), 'risen');
  assert.strictEqual(P.standing({ price: '21.29', approved_price: '21.29', fast_adds: '6.00', approved_fast: '5.00' }), 'risen');
  assert.strictEqual(P.standing({ price: '21.29', approved_price: '21.29', fast_adds: '6.00', approved_fast: null }), 'risen',
    'a faster speed never approved is not approved');
});

/* ── The routes and the card ──────────────────────────────────────────── */

const catalog = { 'product-catalog': [{ name: 'Drinkware', items: [{ type: 'product', product_id: 186, name: 'Accent Mugs' }] }] };
const gooten = async (u) => ({ status: 200, ok: true, json: async () => (String(u).includes('catalog.json') ? catalog
  : { ProductVariants: [{ Sku: 'MUG-11', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }] }] }) });

function harness({ rows = [], may = true, updateCount = 1, fetcher = gooten } = {}) {
  const routes = {}, sql = [];
  const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
  const pool = { query: async (q, params) => {
    sql.push({ q, params });
    if (/^\s*SELECT \* FROM gooten_prices/.test(q)) return { rows };
    if (/^\s*UPDATE gooten_prices/.test(q)) return { rowCount: updateCount };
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
  return { routes, sql, post, page };
}

test('approving takes exactly the price shown, and Withdraw never approves', async () => {
  const h = harness();
  let r = await h.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '' });
  assert.match(r.to, /prices_ok=Approved/);
  const upd = h.sql.find((s) => /SET approved_price = price/.test(s.q));
  assert.deepStrictEqual(upd.params, ['MUG-11', 186, '21.29', null, 1]);
  assert.match(upd.q, /price = \$3::numeric AND fast_adds IS NOT DISTINCT FROM \$4::numeric/, 'a price checked again since is refused');

  const stale = harness({ updateCount: 0 });
  r = await stale.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '4.00' });
  assert.match(r.to, /prices_err=That price changed/);

  const w = harness();
  r = await w.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '', withdraw: '1' });
  assert.match(r.to, /Approval withdrawn/);
  assert.ok(w.sql.some((s) => /SET approved_price = NULL/.test(s.q)) && !w.sql.some((s) => /SET approved_price = price/.test(s.q)));

  for (const bad of [{ price: 'free' }, { price: '1e3' }, { price: '21.29', fast: 'x' }]) {
    const b = harness();
    r = await b.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', fast: '', ...bad });
    assert.match(r.to, /could not be read/, JSON.stringify(bad));
    assert.ok(!b.sql.some((s) => /UPDATE/.test(s.q)));
  }
  r = await harness().post('/admin/gooten/prices/approve', { product: '186', sku: 'bad#sku', price: '1' });
  assert.strictEqual(r.to, '/admin/gooten');
});

test('the product page shows the math for each size, and Withdraw posts its own hidden field', async () => {
  const row = { sku: 'MUG-11', label: '11oz <b>', item_cost: '7.90', ship_std: '5.49', ship_fast: '11.49', price: '21.29', fast_adds: '6.00',
    dearest: 'Augusta, ME', checked_at: new Date('2026-11-28T12:00:00Z'), approved_price: '21.29', approved_fast: '6.00' };
  let html = await harness({ rows: [row] }).page({ product: '186' });
  assert.match(html, /2 × \$7\.90 \+ \$5\.49 = <b>\$21\.29<\/b>/);
  assert.match(html, /\+\$6\.00<div class="muted" style="font-size:12px">\$11\.49 − \$5\.49/);
  assert.match(html, /<b>Approved \$21\.29<\/b>/);
  assert.match(html, /11oz &lt;b&gt;/, 'Gooten text is escaped');
  /* A disabled submit button posts no name or value, so Withdraw must not ride on it. */
  assert.match(html, /<input type="hidden" name="withdraw" value="1">\s*<button type="submit" class="btn-ghost">Withdraw<\/button>/);
  assert.doesNotMatch(html, /<button[^>]*name="withdraw"/);

  html = await harness({ rows: [{ ...row, price: '23.00', approved_price: '21.29' }] }).page({ product: '186' });
  assert.match(html, /Gooten now costs more\. Approved \$21\.29 \(faster \+\$6\.00\); it needs \$23\.00/);
  assert.match(html, /Approve the new price/);

  html = await harness({ rows: [row], may: false }).page({ product: '186' });
  assert.doesNotMatch(html, /Firm prices for customers/, 'only the owner sees and sets prices');
});

test('working out prices answers at once and fills the table after', async () => {
  const h = harness();
  const r = await h.post('/admin/gooten/prices', { product: '186' });
  assert.match(r.to, /prices_ok=Working out the prices/);
  for (let i = 0; i < 50 && !h.sql.some((s) => /INSERT INTO gooten_prices/.test(s.q)); i++) await new Promise((x) => setImmediate(x));
  /* The harness's Gooten answers no price, so the SKU is refused and nothing is written. */
  assert.ok(!h.sql.some((s) => /INSERT INTO gooten_prices/.test(s.q)), 'no price is stored from a missing answer');
  const again = await h.post('/admin/gooten/prices', { product: '186' });
  assert.match(again.to, /prices_(ok|err)=/);
});

test('a full run prices the dearest colour and clears rows for SKUs no longer used', async () => {
  const variants = { ProductVariants: [
    { Sku: 'MUG-11-W', PriceInfo: { Price: 7.9 }, Options: [{ Name: 'Size', Value: '11oz' }, { Name: 'Accent Color', Value: 'White' }] },
    { Sku: 'MUG-11-K', PriceInfo: { Price: 8.4 }, Options: [{ Name: 'Size', Value: '11oz' }, { Name: 'Accent Color', Value: 'Black' }] },
  ] };
  const asked = new Set();
  const fetcher = async (u, opts) => {
    const url = String(u);
    if (url.includes('catalog.json')) return { status: 200, ok: true, json: async () => catalog };
    if (url.includes('productvariants')) return { status: 200, ok: true, json: async () => variants };
    const sku = JSON.parse(opts.body).Items[0].SKU;
    asked.add(sku);
    return { status: 200, ok: true, json: async () => est(sku === 'MUG-11-K' ? 8.4 : 7.9, 5.49) };
  };
  const h = harness({ fetcher });
  await h.post('/admin/gooten/prices', { product: '186' });
  for (let i = 0; i < 200 && !h.sql.some((s) => /DELETE FROM gooten_prices/.test(s.q)); i++) await new Promise((x) => setImmediate(x));
  assert.deepStrictEqual([...asked], ['MUG-11-K'], 'only the dearest colour is asked about');
  const ins = h.sql.find((s) => /INSERT INTO gooten_prices/.test(s.q));
  assert.deepStrictEqual(ins.params.slice(0, 5), ['MUG-11-K', 186, 'Accent Mugs', 'Size: 11oz', 8.4]);
  assert.strictEqual(ins.params[7], 22.29, '2 x 8.40 + 5.49');
  const del = h.sql.find((s) => /DELETE FROM gooten_prices/.test(s.q));
  assert.deepStrictEqual(del.params, [186, ['MUG-11-K']]);

  /* Gooten listing no sizes at all must not wipe the product's prices. */
  const none = harness({ fetcher: async (u) => ({ status: 200, ok: true,
    json: async () => (String(u).includes('catalog.json') ? catalog : { ProductVariants: [] }) }) });
  await none.post('/admin/gooten/prices', { product: '186' });
  for (let i = 0; i < 50; i++) await new Promise((x) => setImmediate(x));
  assert.ok(!none.sql.some((s) => /DELETE/.test(s.q)));
});
