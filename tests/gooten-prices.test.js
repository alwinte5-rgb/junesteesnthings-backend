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
  assert.deepStrictEqual(q, { item: 7.9, std: 13.1, fast: 19.1, dearest: "Key West, FL", itemVaries: false, fastMixed: false });
  await assert.rejects(P.quoteSku(api, "MUG-11", { ...NOW, probes: [] }), /no addresses/, "an empty address list is a clear refusal, not a crash");
  assert.strictEqual(asked.length, P.PROBES.length * 2);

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
  assert.deepStrictEqual(P.dearestSku(m), { sku: 'TEE-M-Heather', varies: true, unknown: false, left: [] });
  assert.deepStrictEqual(P.dearestSku(l), { sku: 'TEE-L-White', varies: false, unknown: false, left: [] }, 'a tie keeps white');
  assert.deepStrictEqual(P.dearestSku(xl), { sku: 'TEE-XL-White', varies: false, unknown: true, left: [] });
  assert.deepStrictEqual(P.dearestSku({ sku: 'ONLY' }), { sku: 'ONLY', varies: false, unknown: false, left: [] });

  /* A colour whose SKU the shop cannot take cannot be ordered here, so it must
     not be the one a size is priced from (and so stop the size being priced). */
  const [s] = GD.pickSkus([
    { sku: 'TEE#S-Heather', cost: 11.25, options: 'Size: S, Color: Heather' },
    { sku: 'TEE-S-White', cost: 9.5, options: 'Size: S, Color: White' },
    { sku: 'TEE-S-Black', cost: 10, options: 'Size: S, Color: Black' },
  ]).picked;
  assert.deepStrictEqual(P.dearestSku(s), { sku: 'TEE-S-Black', varies: true, unknown: false, left: ['TEE#S-Heather'] });
  const [bad] = GD.pickSkus([{ sku: 'TEE#S', cost: 9, options: 'Size: S, Color: White' }]).picked;
  assert.strictEqual(P.dearestSku(bad).sku, 'TEE#S', 'with no colour the shop can take, the size still fails by name');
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

/* superseded: rows a size's own clean-up removes (other colours of it);
   deleted: the rows the end-of-run clean-up removes (SKUs Gooten no longer lists);
   lookup: the row an approve or withdraw that changed nothing finds;
   storedFast: the faster price already stored for a SKU (fast_adds);
   cleanupFails: the size's own clean-up hits a database error. */
function harness({ rows = [], may = true, updateCount = 1, deleted = [], superseded = [], older = 0, lookup = null, storedFast = null,
  cleanupFails = false, fetcher = fakeGooten(MUG) } = {}) {
  const routes = {}, sql = [];
  const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
  const pool = { query: async (q, params) => {
    sql.push({ q, params });
    if (/^\s*SELECT \* FROM gooten_prices/.test(q)) return { rows };
    if (/^\s*SELECT price, fast_adds, approved_price FROM gooten_prices/.test(q)) return { rows: lookup ? [lookup] : [] };
    if (/^\s*SELECT fast_adds FROM gooten_prices/.test(q)) return { rows: storedFast == null ? [] : [{ fast_adds: storedFast }] };
    if (/^\s*SELECT COUNT\(\*\)::int AS n FROM gooten_prices/.test(q)) return { rows: [{ n: older }] };
    if (/^\s*UPDATE gooten_prices/.test(q)) return { rowCount: updateCount };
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
  assert.deepStrictEqual(upd.params, ['MUG-11', 186, '21.29', null]);
  assert.match(upd.q, /price = \$3::numeric AND fast_adds IS NOT DISTINCT FROM \$4::numeric/, 'a price checked again since is refused');

  const post = (opts, body) => harness({ updateCount: 0, ...opts }).post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', ...body });
  r = await post({ lookup: { price: '22.29', fast_adds: '4.00', approved_price: null } }, { price: '21.29', fast: '4.00' });
  assert.match(r.to, /prices_err=That price changed since the page loaded/);
  r = await post({ lookup: { price: '21.29', fast_adds: '6.00', approved_price: null } }, { price: '21.29', fast: '4.00' });
  assert.match(r.to, /prices_err=That price changed since the page loaded/, 'a faster figure that changed counts too');
  r = await post({ lookup: null }, { price: '21.29', fast: '' });
  assert.match(r.to, /prices_err=That size is no longer on the list/, 'a row a newer check removed is said to be gone, not changed');
  r = await post({ lookup: { price: '21.29', fast_adds: null, approved_price: null } }, { price: '21.29', fast: '' });
  assert.match(r.to, /prices_err=That could not be done/, 'an unknown reason gets the generic message');

  const w = harness();
  r = await w.post('/admin/gooten/prices/approve', { product: '186', sku: 'MUG-11', price: '21.29', fast: '', withdraw: '1' });
  assert.match(r.to, /prices_ok=Approval withdrawn/);
  assert.ok(ran(w, /SET approved_price = NULL/).length && !ran(w, /SET approved_price = price/).length);
  r = await post({ lookup: { price: '21.29', fast_adds: null, approved_price: null } }, { withdraw: '1' });
  assert.match(r.to, /prices_err=There was no approval to withdraw/, 'a withdraw that changed nothing never says it did');
  r = await post({ lookup: null }, { withdraw: '1' });
  assert.match(r.to, /prices_err=That size is no longer on the list/);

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
  assert.strictEqual(listCleanup(h).length, 0, 'a stopped run is not a clean run');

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
  assert.deepStrictEqual(listCleanup(h)[0].params, [186, LISTED], 'measured against Gooten’s whole list');
  assert.strictEqual(notesOf(h, 'MUG-11-K'), 'The colors cost Gooten different amounts; this is the dearest.', 'kept on the row, so a restart keeps it');
  assert.strictEqual(notesOf(h, 'MUG-15-W'), '');
  assert.match(html, /11oz: now priced from MUG-11-K; the older price from MUG-11-W was removed with its approval, so approve the new one/);
  assert.match(html, /1 older price was removed: Gooten no longer lists that SKU for this product/);
});

test('a size never keeps two prices, even while another size fails', async () => {
  const h = harness({ older: 1, superseded: [{ sku: 'MUG-11-W', approved_price: '21.29' }],
    fetcher: fakeGooten(TWO, (sku) => (sku === 'MUG-15-W' ? answer({}, 429) : answer(est(8.4, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.deepStrictEqual(sizeCleanup(h).map((s) => s.params.slice(0, 3)), [[186, 'MUG-11-K', ['MUG-11-W']]], '11oz drops its old colour although 15oz failed');
  assert.doesNotMatch(sizeCleanup(h)[0].q, /label|NOT/, 'a colour missing from this one answer is never removed mid-run: it could cost an approval');
  assert.strictEqual(listCleanup(h).length, 0, 'SKUs Gooten stopped listing wait for a clean run');
  assert.match(html, /Not priced:.*15oz \(MUG-15-W\): standard to Olympia, WA: Gooten answered 429/s);
  assert.match(html, /1 price is for a SKU Gooten no longer lists, kept until every size prices cleanly/);
});

test('a size whose new SKU failed keeps its old row and approval', async () => {
  const h = harness({ fetcher: fakeGooten(TWO, (sku) => (sku === 'MUG-11-K' ? answer({ HadError: true }, 500) : answer(est(9.9, 5.49)))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.strictEqual(sizeCleanup(h).length, 0, 'no clean-up for 11oz: its new SKU did not price, so its old colour’s row stays (15oz has no other colour)');
  assert.strictEqual(listCleanup(h).length, 0);
  assert.match(html, /Not priced:.*11oz \(MUG-11-K\)/s);
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/).length, 1, 'the sizes that did price are still stored');
});

test('a colour with no cost in Gooten’s answer never moves an approval to a cheaper colour', async () => {
  /* Heather was priced and approved; this time Gooten lists it with no cost. */
  const h = harness({ fetcher: fakeGooten([
    { Sku: 'TEE-M-W', PriceInfo: { Price: 9.5 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'White' }] },
    { Sku: 'TEE-M-H', Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Heather' }] },
    { Sku: 'TEE-M-K', PriceInfo: { Price: 10 }, Options: [{ Name: 'Size', Value: 'M' }, { Name: 'Color', Value: 'Black' }] },
  ], () => answer(est(10, 5.49))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.strictEqual(ran(h, /INSERT INTO gooten_prices/)[0].params[1], 'TEE-M-K');
  assert.strictEqual(sizeCleanup(h).length, 0, 'the approved Heather row stays while its cost is missing');
  assert.match(notesOf(h, 'TEE-M-K'), /^Check: Gooten lists no cost for some colors/m, 'and the new row says why it may not cover them');
});

test('a database error after a size is stored is not reported as "could not be priced", and counts once', async () => {
  const h = harness({ cleanupFails: true, fetcher: fakeGooten(TWO, () => answer(est(8.4, 5.49))) });
  await h.post('/admin/gooten/prices', { product: '186' });
  const html = await h.settled();
  assert.match(html, /11oz \(MUG-11-K\): priced, but its older color price could not be removed\. Press again to tidy it\./);
  assert.doesNotMatch(html, /11oz \(MUG-11-K\): could not be priced/);
  assert.strictEqual(listCleanup(h).length, 0, 'not a clean run');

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

test('faster shipping is not wiped by an answer that prices it for some addresses only', async () => {
  const mixed = (to, speed) => (speed === 'Expedited' && to.State === 'FL' ? answer({ HadError: true, Errors: [{ ErrorMessage: 'Not available' }] }) : answer(est(7.9, speed === 'Standard' ? 5 : 9)));
  const kept = harness({ storedFast: '4.00', fetcher: fakeGooten(MUG, (sku, to, speed) => mixed(to, speed)) });
  await kept.post('/admin/gooten/prices', { product: '186' });
  assert.match(await kept.settled(), /the stored faster price is kept\. Press again later/);
  assert.strictEqual(ran(kept, /INSERT INTO gooten_prices/).length, 0, 'the stored row is left as it was');

  const fresh = harness({ fetcher: fakeGooten(MUG, (sku, to, speed) => mixed(to, speed)) });
  await fresh.post('/admin/gooten/prices', { product: '186' });
  await fresh.settled();
  const ins = ran(fresh, /INSERT INTO gooten_prices/);
  assert.strictEqual(ins.length, 1, 'with no faster price stored, the size is priced with none');
  assert.deepStrictEqual([ins[0].params[6], ins[0].params[8]], [null, null]);
});

test('a catalog price that is not Gooten’s price is flagged on the row; a catalog outage keeps the product’s name', async () => {
  const h = harness({ fetcher: fakeGooten(MUG, () => answer(est(8.25, 5))) });     // catalog says 7.90
  await h.post('/admin/gooten/prices', { product: '186' });
  await h.settled();
  assert.match(notesOf(h, 'MUG-11'), /^Check: Gooten’s catalog lists \$7\.90 for this color but prices it at \$8\.25/m);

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
  const h = harness({ storedFast: '4.00', fetcher: fakeGooten(TWO, () => answer(est(8.4, 5.49))) });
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
  assert.match(html, /Only the first 40 sizes were priced/);
  assert.deepStrictEqual(listCleanup(h)[0].params[1], many.map((v) => v.Sku), 'all 45 listed SKUs are kept, not just the 40 priced');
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
