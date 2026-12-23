'use strict';
/* The firm-price routes against a REAL Postgres, with a fake Gooten. The unit
   tests use a mocked pool, which accepts any SQL; this proves every query the
   price card runs (AGENTS.md: CONCAT_WS and friends must be proven on a real
   Postgres). It runs only when pointed at a throwaway database:

     GOOTEN_PG_TEST=postgres://localhost/gooten_prices_e2e node --test tests/gooten-prices-pg.test.js

   It works inside its own new schema, dropped at the end, and refuses a
   database whose name does not say test or e2e. */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../tools/lib/gooten-orders');

const URL_ = process.env.GOOTEN_PG_TEST || '';
const dbName = (() => { try { return new URL(URL_).pathname.slice(1); } catch { return ''; } })();
const skip = !URL_ ? 'set GOOTEN_PG_TEST to a throwaway Postgres to run it'
  : !/test|e2e/i.test(dbName) ? `refused: "${dbName}" is not a test database` : false;

test('firm prices on a real Postgres: every query the card runs', { skip }, async () => {
  const { Pool } = require('pg');
  const schema = `gooten_pg_${process.pid}_${Date.now()}`;
  const admin = new Pool({ connectionString: URL_ });
  /* Everything after the first pool is inside the try, so a failed setup
     still ends the pools and the run exits instead of hanging. */
  let pool = null, made = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    made = true;
    pool = new Pool({ connectionString: URL_, options: `-c search_path=${schema}` });
    const answer = (json, status = 200) => ({ status, ok: status < 300, json: async () => json });
    const est = (items, shipping, sku) => ({ ItemsPrice: { Items: [{ SKU: sku, PartnerPrice: { Price: items } }], ItemsTotalPrice: { Price: items } }, ShippingPrice: { ShippingTotal: { Price: shipping } } });
    const catalog = { 'product-catalog': [{ name: 'Drinkware', items: [{ type: 'product', product_id: 186, name: 'Accent Mugs' }] }] };
    let variants = [], priceOf = () => answer({}, 503);
    const fetcher = async (u, opts) => {
      const url = String(u);
      if (url.includes('catalog.json')) return answer(catalog);
      if (url.includes('productvariants')) return answer({ ProductVariants: variants });
      if (url.includes('shippingprices')) return answer({ Result: [{ ShipOptions: [{ MethodType: 'Standard', MaxDays: 6 }, { MethodType: 'Expedited', MaxDays: 3 }, { MethodType: 'Overnight', MaxDays: 1 }],
        ProductionTimesOptions: [{ MaxDays: 4 }] }] });
      const body = JSON.parse(opts.body);
      const r = await priceOf(body.Items[0].SKU, body.ShipToAddress, body.Items[0].ShipType);
      /* Each answer line names the SKU asked for, as Gooten's does. */
      if (!r || typeof r.json !== 'function') return r;
      const read = r.json;
      return { ...r, json: async () => { const j = await read(); ((j && j.ItemsPrice && j.ItemsPrice.Items) || []).forEach((l, i) => { if (body.Items[i]) l.SKU = body.Items[i].SKU; }); return j; } };
    };
    const v = (Sku, size, color, price) => ({ Sku, PriceInfo: price == null ? undefined : { Price: price }, Options: [{ Name: 'Size', Value: size }, { Name: 'Color', Value: color }] });
    const fastAdd = (speed) => (/expedited/i.test(speed) ? 4 : /overnight/i.test(speed) ? 15 : 0);

    const routes = {};
    const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: (p, ...h) => { routes['POST ' + p] = h[h.length - 1]; } };
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc, money: (n) => `$${Number(n).toFixed(2)}`,
      quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, back: (res, path, key, msg) => res.redirect(`${path} ${key}=${msg}`),
      staffId: () => 1, mayUse: () => true, env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' }, fetcher, pricePauseMs: 0 });
    const post = async (path, body) => { const out = {}; await routes['POST ' + path]({ body }, { redirect: (u) => { out.to = u; } }); return out; };
    const page = (product) => new Promise((resolve) => { const res = { set() {}, status() { return res; }, json: resolve, send: resolve }; routes['GET /admin/gooten']({ query: { product } }, res); });
    const run = async (product = '186') => {
      assert.match((await post('/admin/gooten/prices', { product })).to, /prices_started/);
      for (let i = 0; i < 500; i++) { const html = await page(product); if (!/Working out the sizes/.test(html)) return html; await new Promise((r) => setTimeout(r, 20)); }
      throw new Error('the run never finished');
    };
    const rows = async (pid = 186) => (await pool.query(`SELECT sku, label, product_name, price::text, ship_std::text, ship_fast::text, fast_adds::text,
      over_adds::text, over_days, approved_price::text, notes, dearest, missing_since, size_key FROM gooten_prices WHERE product_id = $1 ORDER BY sku`, [pid])).rows;
    const approve = (sku, price, fast, withdraw, over = '15.00') => post('/admin/gooten/prices/approve', { product: '186', sku, price, fast, over, ...(withdraw ? { withdraw: '1' } : {}) });

    await O.ensureTables(pool);
    await O.ensureTables(pool);   // the boot path runs it every start

    /* Two sizes, two colours each; Key West is the dearest address. */
    variants = [v('MUG-11-W', '11oz', 'White', 7.9), v('MUG-11-K', '11oz', 'Black', 8.4), v('MUG-15-W', '15oz', 'White', 9.9), v('MUG-15-K', '15oz', 'Black', 9.9)];
    priceOf = (sku, to, speed) => answer(est(sku === 'MUG-11-K' ? 8.4 : 9.9, (to.City === 'Key West' ? 13.1 : 9) + fastAdd(speed)));
    let html = await run();
    let got = await rows();
    assert.doesNotMatch(html, /Not priced/);
    assert.deepStrictEqual(got.map((x) => [x.sku, x.price, x.fast_adds, x.dearest, x.product_name]),
      [['MUG-11-K', '29.90', '4.00', 'Key West, FL', 'Accent Mugs'], ['MUG-15-W', '32.90', '4.00', 'Key West, FL', 'Accent Mugs']]);
    assert.ok(got.every((x) => x.size_key), 'every row stores its size key');
    assert.deepStrictEqual(got.map((x) => [x.over_adds, x.over_days]), [['15.00', 1], ['15.00', 1]], 'overnight is stored with its days');

    /* Approve, a stale price refused, nothing to withdraw, a gone row, an approve with no faster speed. */
    assert.match((await approve('MUG-11-K', '29.90', '4.00')).to, /prices_ok=Approved/);
    /* What the designer is told it may sell (/api/pricing-rules), read from this real table. */
    const P = require('../tools/lib/gooten-prices');
    const key11 = got.find((x) => x.sku === 'MUG-11-K').size_key;
    assert.deepStrictEqual((await P.saleTable(pool)).products, { 186: { [key11]: { price: 29.9, fast: 4, over: 15, std_days: 6, fast_days: 3, over_days: 1, make_days: 4 } } },
      'the approved size only, with the days the run stored');
    assert.match((await approve('MUG-15-W', '29.00', '4.00')).to, /prices_err=That price changed since the page loaded/);
    assert.match((await approve('MUG-15-W', '32.90', '4.00', false, '')).to, /prices_err=That price changed since the page loaded/, 'overnight not shown is never approved');
    assert.match((await approve('MUG-15-W', '32.90', '4.00', true)).to, /prices_err=There was no approval to withdraw/);
    assert.match((await approve('MUG-NOPE', '1.00', '')).to, /prices_err=That size is no longer on the list/);
    await pool.query("UPDATE gooten_prices SET fast_adds = NULL WHERE sku = 'MUG-15-W'");
    assert.match((await approve('MUG-15-W', '32.90', '')).to, /prices_ok=Approved/, 'IS NOT DISTINCT FROM a null faster price');
    assert.match((await approve('MUG-15-W', '32.90', '', true)).to, /prices_ok=Approval withdrawn/);

    /* White 11oz is now dearer: the size moves, the approved black row goes, and the new row says so (CONCAT_WS). */
    variants = [v('MUG-11-W', '11oz', 'White', 8.9), v('MUG-11-K', '11oz', 'Black', 8.4), v('MUG-15-W', '15oz', 'White', 9.9)];
    priceOf = (sku, to, speed) => answer(est(sku === 'MUG-11-W' ? 8.9 : 9.9, 9 + fastAdd(speed)));
    html = await run();
    got = await rows();
    assert.deepStrictEqual(got.map((x) => x.sku), ['MUG-11-W', 'MUG-15-W']);
    assert.match(got[0].notes, /\nCheck: an approval was removed: \$29\.90 for MUG-11-K, when this size moved to MUG-11-W\. Approve this price if it is right\.$/,
      'appended on its own line');
    /* Approving clears that line, and only that line. */
    assert.match((await approve('MUG-11-W', '26.80', '4.00')).to, /prices_ok=Approved/);
    got = await rows();
    assert.doesNotMatch(got[0].notes, /an approval was removed/);
    assert.match(got[0].notes, /^The colors cost Gooten different amounts/, 'the other notes stay, in order');

    /* A SKU Gooten's list leaves out: marked first, kept by a quick second press, removed an hour on. */
    assert.match((await approve('MUG-15-W', '28.80', '4.00')).to, /prices_ok=Approved/);
    variants = [v('MUG-11-W', '11oz', 'White', 8.9)];
    html = await run();
    assert.match(html, /left out this time \(15oz, MUG-15-W\): kept for now/);
    assert.ok((await rows()).find((x) => x.sku === 'MUG-15-W').missing_since, 'marked');
    await run();
    assert.ok((await rows()).some((x) => x.sku === 'MUG-15-W'), 'a quick second press keeps it');
    await pool.query("UPDATE gooten_prices SET missing_since = NOW() - interval '2 hours' WHERE sku = 'MUG-15-W'");
    html = await run();
    assert.deepStrictEqual((await rows()).map((x) => x.sku), ['MUG-11-W']);
    assert.match(html, /It had been approved \(15oz, MUG-15-W\)/);

    /* A twice-missing approved SKU of a size that still has a row: noted there by size key. */
    const key = (await rows())[0].size_key;
    await pool.query(`INSERT INTO gooten_prices (product_id, sku, product_name, label, item_cost, ship_std, price, approved_price, missing_since, size_key)
      VALUES (186, 'MUG-OLD', 'Accent Mugs', '11oz', 1, 1, 3, 3, NOW() - interval '2 hours', $1)`, [key]);
    priceOf = () => answer({}, 503);
    html = await run();
    assert.match(html, /Not priced:/);
    got = await rows();
    assert.ok(!got.some((x) => x.sku === 'MUG-OLD'), 'a failed size does not hold the clean-up back');
    assert.match(got[0].notes, /an approval was removed: \$3\.00 for MUG-OLD, which Gooten no longer lists/);

    /* Approving the size clears that line from its other rows too (found by size key), keeping their other notes. */
    const removedLine = got[0].notes.split('\n').find((x) => x.startsWith('Check: an approval was removed: '));
    await pool.query(`INSERT INTO gooten_prices (product_id, sku, product_name, label, item_cost, ship_std, price, notes, size_key)
      VALUES (186, 'MUG-11-H', 'Accent Mugs', '11oz', 1, 1, 3, $1, $2), (186, 'MUG-99-H', 'Accent Mugs', '99oz', 1, 1, 3, $1, 'other size'),
        (186, 'MUG-11-N', 'Accent Mugs', '11oz', 1, 1, 3, '', $2), (186, 'MUG-11-E', 'Accent Mugs', '11oz', 1, 1, 3, 'Only this', $2)`,
    [`Keep me\n${removedLine}`, key]);
    const w = (await rows()).find((x) => x.sku === 'MUG-11-W');
    assert.match((await approve('MUG-11-W', w.price, w.fast_adds || '', false, w.over_adds || '')).to, /prices_ok=Approved/);
    const after = new Map((await rows()).map((x) => [x.sku, x.notes]));
    assert.doesNotMatch(after.get('MUG-11-W'), /an approval was removed/);
    assert.strictEqual(after.get('MUG-11-H'), 'Keep me', 'a sibling row of the size loses the line, and only it');
    assert.match(after.get('MUG-99-H'), /an approval was removed/, 'another size keeps its own');
    assert.strictEqual(after.get('MUG-11-N'), '', 'a sibling with no notes is left as it is');
    assert.strictEqual(after.get('MUG-11-E'), 'Only this', 'a sibling without the line is left as it is');
    /* Approving a row with no notes leaves them as they are. */
    assert.match((await approve('MUG-11-N', '3.00', '', false, '')).to, /prices_ok=Approved/);
    assert.strictEqual(new Map((await rows()).map((x) => [x.sku, x.notes])).get('MUG-11-N'), '');
    await pool.query("DELETE FROM gooten_prices WHERE sku IN ('MUG-11-H', 'MUG-99-H', 'MUG-11-N', 'MUG-11-E')");

    /* A SKU back in the list is unmarked, even unpriced. */
    await pool.query("UPDATE gooten_prices SET missing_since = NOW() WHERE sku = 'MUG-11-W'");
    await run();
    assert.strictEqual((await rows())[0].missing_since, null);

    /* An unclear faster answer keeps the stored faster figures and their date while standard moves. */
    variants = [v('MUG-30-W', '30oz', 'White', 12)];
    priceOf = (sku, to, speed) => answer(est(12, 9 + fastAdd(speed)));
    await run('188');
    priceOf = (sku, to, speed) => (/expedited/i.test(speed)
      ? (to.City === 'Miami' ? answer({ HadError: true, Errors: [{ ErrorMessage: 'Something went wrong' }] }) : answer(est(12, 14)))
      : answer(est(12, 10)));
    await run('188');
    const [k] = await rows(188);
    assert.deepStrictEqual([k.ship_std, k.price, k.ship_fast, k.fast_adds], ['10.00', '34.00', '13.00', '4.00']);
    assert.match(k.notes, /faster shipping was not checked again/);
    assert.match(await page('188'), /from an earlier check/);

    /* A product the catalog does not name: named from its own parameter, updated in place. */
    variants = [v('MUG-20-W', '20oz', 'White', 11)];
    priceOf = () => answer(est(11, 9));
    await run('187');
    await run('187');
    const named = await rows(187);
    assert.deepStrictEqual(named.map((x) => [x.sku, x.product_name]), [['MUG-20-W', 'Gooten product 187']]);

    /* The price card and the product page read back every column. */
    assert.match(await page('186'), /Firm prices for customers/);
  } finally {
    if (pool) await pool.end().catch(() => {});
    if (made) await admin.query(`DROP SCHEMA ${schema} CASCADE`).catch((e) => console.error('drop schema:', e.message));
    await admin.end();
  }
});
