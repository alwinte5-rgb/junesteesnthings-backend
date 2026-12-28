'use strict';
/* Every chosen Gooten product into the designer, and every worked-out price
   approved at once (owner, 2026-12-23 "all products are x2"; 2026-12-26 "make
   sure that all products are available in the designer not just the
   blankets"). */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../tools/lib/gooten-orders');
const CHOSEN = require('../tools/data/gooten-chosen');

const CDN = 'https://az412349.cdn.gooten.com/product-accentmugs/';
const TPL = { Options: [{ Name: 'Single', IsDefault: true, Spaces: [{
  Id: 'AADC6', Description: 'Default', FinalX1: 548, FinalY1: 102, FinalX2: 3086, FinalY2: 1047, Layers: [
    { Id: '0C6FD', Type: 'Design', X1: 0, Y1: 0, X2: 3660, Y2: 1200, ZIndex: 0, BackgroundImageUrl: CDN + 'Backgrounds/Throw_Background.png' },
    { Id: '6C9AC', Type: 'Image', IncludeInPrint: true, X1: 548, Y1: 102, X2: 3086, Y2: 1047, ZIndex: 1 },
  ] }] }] };

/** A Gooten that sells product 10 (one size) and lists no SKUs for 20; its price calls fail. */
function fetcherFor(log) {
  return async (u) => {
    u = String(u);
    if (u.includes('catalog.json')) return { status: 200, ok: true, json: async () => ({ 'product-catalog': [{ name: 'Home', items: [{ type: 'product', product_id: 10, name: 'Throws' }] }] }) };
    if (u.includes('producttemplates')) return { status: 200, ok: true, json: async () => TPL };
    if (u.includes('productvariants')) {
      const pid = new URL(u).searchParams.get('productId');
      log.push(`variants ${pid}`);
      return { status: 200, ok: true, json: async () => ({ ProductVariants: pid === '10'
        ? [{ Sku: 'Throw-50x60', Options: [{ Name: 'Size', Value: '50x60' }], PriceInfo: { Price: 40 } }] : [] }) };
    }
    log.push('price call');
    return { status: 503, ok: false, json: async () => ({}) };
  };
}

/** shop_settings in memory; every other query answers nothing. */
function fakePool(store) {
  return { query: async (sql, params = []) => {
    if (/FROM shop_settings WHERE key = \$1/.test(sql)) return { rows: store.has(params[0]) ? [{ value: JSON.parse(store.get(params[0])) }] : [] };
    if (/INSERT INTO shop_settings/.test(sql)) { store.set(params[0], params[1]); return { rowCount: 1, rows: [] }; }
    return { rows: [], rowCount: 0 };
  } };
}

function setup({ store = new Map(), chosen = [{ id: 10, name: 'Throws' }, { id: 20, name: 'Empty' }], ready = true, mayUse = () => true } = {}) {
  const routes = {}, log = [], saved = [];
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
  const designer = { ready: () => ready, picture: async (id) => `https://res.cloudinary.com/c/image/upload/${id}.png`,
    save: async (pid, cols) => { saved.push(pid); return 900 + pid; } };
  O.registerGooten(app, { pool: fakePool(store), requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: (n) => `$${Number(n).toFixed(2)}`,
    back: (res, path, key, msg) => res.redirect(`${path}|${key}=${msg}`),
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse,
    env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' }, fetcher: fetcherFor(log), designer, pricePauseMs: 0, allWaitMs: 5, chosen });
  const call = async (key, req = {}) => {
    const out = {};
    const res = { status(c) { out.status = c; return res; }, set() { return res; }, send(b) { out.html = b; return res; }, redirect(u) { out.to = u; return res; } };
    await routes[key]({ body: {}, query: {}, ...req }, res);
    return out;
  };
  return { routes, log, saved, store, call };
}
const until = async (ok) => { for (let i = 0; i < 400 && !ok(); i += 1) await new Promise((r) => setTimeout(r, 5)); assert.ok(ok(), 'the run finished'); };

test('the chosen list is the owner’s 74 products, each once, with the three blankets', () => {
  assert.strictEqual(CHOSEN.length, 74);
  assert.strictEqual(new Set(CHOSEN.map((c) => c.id)).size, 74);
  assert.ok(!CHOSEN.some((c) => [39, 105].includes(c.id)), 'posters and acrylic prints come from Signs365 (owner, 2026-12-28)');
  for (const [id, name] of [[78, 'Fleece Blankets'], [193, 'Fleece Sherpa Blankets'], [99, 'Woven Blankets'], [387, 'Denim Jackets']]) {
    assert.ok(CHOSEN.some((c) => c.id === id && c.name === name), name);
  }
  assert.ok(Object.isFrozen(CHOSEN) && Object.isFrozen(CHOSEN[0]));
});

test('Add every chosen product: each added like its own button, the rest named; then each added one is priced; progress kept', async () => {
  const t = setup();
  const r = await t.call('POST /admin/gooten/designer/all');
  assert.match(r.to, /^\/admin\/gooten#chosen\|all_ok=Started\./);
  await until(() => { const v = t.store.get('gooten-add-all'); return v && JSON.parse(v).finished; });
  const rec = JSON.parse(t.store.get('gooten-add-all'));
  assert.deepStrictEqual(t.saved, [10], 'only the product Gooten sells was written');
  assert.strictEqual(rec.added[10].ok, true);
  assert.strictEqual(rec.added[10].designer, 910);
  assert.strictEqual(rec.added[10].sizes, 1);
  assert.deepStrictEqual(rec.added[20], { ok: false, why: 'Gooten lists no SKUs for this product.', left: 0 });
  assert.ok(rec.priced[10], 'the added product was priced');
  assert.strictEqual(rec.priced[20], undefined, 'a product not added is not priced');
  assert.strictEqual(rec.priced[10].done, false, 'Gooten refused every price, so it is not done');
  assert.ok(t.log.includes('price call'), 'Gooten was asked for prices');
  /* The card says how far it got. */
  const card = await t.call('GET /admin/gooten', { query: {} });
  assert.match(card.html || '', /Your 2 chosen products/);
  assert.match(card.html, /1 product of 2 in the designer, 1 product not added, 1 priced/);
  assert.match(card.html, /designer #910: 1 size, 1 choice/);
  assert.match(card.html, /not added: Gooten lists no SKUs for this product\./);
  assert.match(card.html, /Carry on: add and price what is left/, 'a run that left work offers to carry on');
  assert.match(card.html, /href="\/admin\/gooten\/prices\/all"/);
});

test('Add every chosen product: a press after a restart carries on, never adding a product twice', async () => {
  const store = new Map([['gooten-add-all', JSON.stringify({ started: new Date().toISOString(), added: { 10: { ok: true, designer: 910, sizes: 1, colours: 1, left: 0 } }, priced: { 10: { done: true, priced: 1, total: 1 } } })]]);
  const t = setup({ store });
  const r = await t.call('POST /admin/gooten/designer/all');
  assert.match(r.to, /all_ok=Carrying on from where the last run stopped\./);
  await until(() => JSON.parse(t.store.get('gooten-add-all')).finished);
  assert.deepStrictEqual(t.saved, [], 'product 10 was added in that run, so not again');
  assert.ok(!t.log.includes('variants 10'), 'nor read again');
  assert.ok(!t.log.includes('price call'), 'a product priced in that run is not priced again');
  assert.strictEqual(JSON.parse(t.store.get('gooten-add-all')).added[20].ok, false, 'the one not reached is tried');
  /* An old or finished record starts over. */
  const old = new Map([['gooten-add-all', JSON.stringify({ started: '2026-01-01T00:00:00Z', added: { 10: { ok: true } }, priced: {} })]]);
  const t2 = setup({ store: old });
  assert.match((await t2.call('POST /admin/gooten/designer/all')).to, /all_ok=Started\./);
  await until(() => JSON.parse(t2.store.get('gooten-add-all')).finished);
  assert.deepStrictEqual(t2.saved, [10]);
});

test('Add every chosen product: a finished run with work left carries on with only that; one with none starts over', async () => {
  const done = { ok: true, designer: 910, sizes: 1, colours: 1, left: 0 };
  const store = new Map([['gooten-add-all', JSON.stringify({ started: new Date().toISOString(), finished: new Date().toISOString(),
    added: { 10: done, 20: { ok: false, why: 'x' } }, priced: { 10: { done: true } } })]]);
  const t = setup({ store });
  assert.match((await t.call('GET /admin/gooten', { query: {} })).html, /Carry on: add and price what is left/);
  assert.match((await t.call('POST /admin/gooten/designer/all')).to, /Carrying on/);
  await until(() => JSON.parse(t.store.get('gooten-add-all')).finished);
  assert.deepStrictEqual(t.saved, [], 'the product already added is not added again');
  assert.ok(t.log.includes('variants 20') && !t.log.includes('variants 10'));
  /* A product short for time is added again. */
  const short = new Map([['gooten-add-all', JSON.stringify({ started: new Date().toISOString(), finished: new Date().toISOString(),
    added: { 10: { ...done, note: 'Some colors were left out for time: press again to read them.' } }, priced: { 10: { done: true } } })]]);
  const t2 = setup({ store: short, chosen: [{ id: 10, name: 'Throws' }] });
  assert.match((await t2.call('POST /admin/gooten/designer/all')).to, /Carrying on/);
  await until(() => JSON.parse(t2.store.get('gooten-add-all')).finished);
  assert.deepStrictEqual(t2.saved, [10]);
  /* Nothing left: the button says so and a press starts over. */
  const all = new Map([['gooten-add-all', JSON.stringify({ started: new Date().toISOString(), finished: new Date().toISOString(), added: { 10: done }, priced: { 10: { done: true } } })]]);
  const t3 = setup({ store: all, chosen: [{ id: 10, name: 'Throws' }] });
  assert.match((await t3.call('GET /admin/gooten', { query: {} })).html, /Run the whole list again/);
  assert.match((await t3.call('POST /admin/gooten/designer/all')).to, /all_ok=Started\./);
  await until(() => JSON.parse(t3.store.get('gooten-add-all')).finished);
  assert.deepStrictEqual(t3.saved, [10]);
});

test('Add every chosen product: two quick presses start one run; an error stops it and is said', async () => {
  const t = setup();
  const [a, b] = await Promise.all([t.call('POST /admin/gooten/designer/all'), t.call('POST /admin/gooten/designer/all')]);
  assert.deepStrictEqual([a.to, b.to].map((u) => u.split('|')[1].split('=')[0]).sort(), ['all_err', 'all_ok']);
  await until(() => JSON.parse(t.store.get('gooten-add-all')).finished);
  assert.deepStrictEqual(t.saved, [10], 'added once');
  /* Something unexpected throws inside the run: it stops, and the card says why. */
  let armed = false;
  const t2 = setup({ chosen: [{ id: 10, name: 'Throws' }, { get id() { if (armed) throw new Error('boom'); return 30; }, name: 'Broken' }] });
  armed = true;
  await t2.call('POST /admin/gooten/designer/all');
  await until(() => { const v = t2.store.get('gooten-add-all'); return v && JSON.parse(v).error; });
  const rec = JSON.parse(t2.store.get('gooten-add-all'));
  assert.match(rec.error, /It stopped on an error \(the database or the designer did not answer\)\. Press again to carry on\./);
  assert.ok(!rec.finished);
  const t3 = setup({ store: new Map([['gooten-add-all', JSON.stringify(rec)]]), chosen: [{ id: 10, name: 'Throws' }] });
  const card = (await t3.call('GET /admin/gooten', { query: {} })).html;
  assert.match(card, /<div class="warn">It stopped on an error/);
  assert.doesNotMatch(card, /a restart/);
});

test('Add every chosen product refuses cleanly: Gooten or the designer not set up, a run already going', async () => {
  const t = setup({ ready: false });
  assert.match((await t.call('POST /admin/gooten/designer/all')).to, /all_err=The designer’s database or picture storage is not reachable/);
  assert.strictEqual(t.store.size, 0, 'nothing was started');
  const t2 = setup();
  const first = t2.call('POST /admin/gooten/designer/all');
  await first;
  assert.match((await t2.call('POST /admin/gooten/designer/all')).to, /all_err=Every chosen product is already being added/);
  await until(() => JSON.parse(t2.store.get('gooten-add-all')).finished);
  /* Staff who may not press it see no button. */
  const t3 = setup({ mayUse: (m, p) => p !== '/admin/gooten/designer/all' && p !== '/admin/gooten/prices/all' });
  const card = await t3.call('GET /admin/gooten', { query: {} });
  assert.doesNotMatch(card.html, /<form method="post" action="\/admin\/gooten\/designer\/all"/);
  assert.doesNotMatch(card.html, /prices\/all/);
});

test('the new routes are the owner’s', () => {
  const STAFF = require('../tools/lib/staff');
  for (const r of ['POST /admin/gooten/designer/all', 'GET /admin/gooten/prices/all', 'POST /admin/gooten/prices/approve-all']) assert.strictEqual(STAFF.ROUTES[r], 'owner', r);
});

/* Approve every price: a pool holding gooten_prices rows, applying the UPDATE's own conditions. */
function pricePool(rows, now = '2026-12-26T18:00:00.000Z') {
  const q = [];
  const pending = (r, ids) => ids.includes(r.product_id) && r.missing_since == null
    && (r.approved_price !== r.price || r.approved_fast !== r.fast_adds || r.approved_over !== r.over_adds);
  const checked = (r) => `\n${r.notes || ''}`.includes('\nCheck:');
  return { q, query: async (sql, p = []) => {
    q.push([sql, p]);
    if (/SELECT NOW\(\) AS asof/.test(sql)) return { rows: [{ asof: now }] };
    if (/^SELECT product_id, sku, product_name/.test(sql.trim())) return { rows: rows.filter((r) => pending(r, p[0]) && !checked(r)).sort((a, b) => a.sku.localeCompare(b.sku)) };
    if (/^SELECT product_id, product_name, label, notes/.test(sql.trim())) return { rows: rows.filter((r) => pending(r, p[0]) && checked(r)) };
    if (/^UPDATE gooten_prices SET approved_price = price/.test(sql.trim())) {
      const asof = new Date(p[1]).getTime();
      let n = 0;
      for (const r of rows) {
        if (!pending(r, p[0]) || checked(r) || new Date(r.checked_at).getTime() > asof) continue;
        Object.assign(r, { approved_price: r.price, approved_fast: r.fast_adds, approved_over: r.over_adds });
        n += 1;
      }
      return { rowCount: n, rows: [] };
    }
    return { rows: [], rowCount: 0 };
  } };
}
function approveSetup(rows, chosen = [{ id: 78, name: 'Fleece Blankets' }, { id: 193, name: 'Fleece Sherpa Blankets' }]) {
  const routes = {}, pool = pricePool(rows);
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
  O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s).replace(/</g, '&lt;'), money: (n) => `$${Number(n).toFixed(2)}`,
    back: (res, path, key, msg) => res.redirect(`${path}|${key}=${msg}`), quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true,
    env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' }, fetcher: async () => ({ status: 503, ok: false, json: async () => ({}) }), chosen });
  const call = async (key, req = {}) => {
    const out = {};
    const res = { status(c) { out.status = c; return res; }, set() { return res; }, send(b) { out.html = b; return res; }, redirect(u) { out.to = u; return res; } };
    await routes[key]({ body: {}, query: {}, ...req }, res);
    return out;
  };
  return { pool, call };
}
const row = (o) => ({ product_id: 78, sku: 'FleeceBlanket_50x60', product_name: 'Fleece Blankets', label: '50x60 inch', item_cost: '33.90', ship_std: '13.49',
  size_key: o.sku || 'FleeceBlanket_50x60', price: '81.29', fast_adds: '4.50', over_adds: '30.00', approved_price: null, approved_fast: null, approved_over: null, missing_since: null,
  checked_at: '2026-12-26T17:00:00Z', notes: '', ...o });

test('Approve every price: lists each size’s math, approves exactly what it listed, and nothing of products not chosen', async () => {
  const rows = [
    row({ approved_price: '101.63', approved_fast: '4.50', approved_over: '30.00' }),            // re-approved at the rule
    row({ sku: 'FleeceBlanket_30x40', label: '30x40 Inch', price: '59.29', fast_adds: null, over_adds: null }),
    row({ product_id: 193, sku: 'SherpaBlanket-50x60', product_name: 'Fleece Sherpa Blankets', price: '87.29' }),
    row({ sku: 'FleeceBlanket_60x80', price: '114.29', approved_price: '114.29', approved_fast: '4.50', approved_over: '30.00' }), // already approved
    row({ sku: 'FleeceBlanket_Gone', missing_since: '2026-12-20T00:00:00Z' }),                     // left out of Gooten's list
    row({ product_id: 186, sku: 'Mug11oz-Black', product_name: 'Accent Mugs' }),                    // cut from the list
    row({ sku: 'FleeceBlanket_40x50', label: '40x50', price: '70.00', notes: 'kept\nCheck: Gooten would not price shipping to Key West, so this price leaves it out.' }),
    row({ product_id: 193, sku: 'SherpaBlanket-50x60-B', size_key: 'SherpaBlanket-50x60', product_name: 'Fleece Sherpa Blankets', price: '87.29' }), // the same size, another color
  ];
  const t = approveSetup(rows);
  const page = await t.call('GET /admin/gooten/prices/all');
  assert.match(page.html, /4 size-and-color prices \(3 sizes\) across 2 products/);
  assert.match(page.html, /Approve all 4 at these prices/);
  assert.match(page.html, /and 1 more color/, 'one line per size');
  assert.match(page.html, /\$101\.63 <span class="muted">\(\+\$4\.50 \/ \+\$30\.00\)<\/span>/, 'what is approved now, faster add-ons too');
  assert.match(page.html, /not offered/, 'a speed Gooten does not offer says so');
  assert.match(page.html, /Read these first \(1\)[\s\S]*40x50: Check: Gooten would not price shipping to Key West/, 'a size with a note is listed with it');
  assert.match(page.html, /\$33\.90<\/td><td[^>]*>\$13\.49<\/td><td[^>]*><strong>\$81\.29<\/strong>/, 'the math is shown');
  assert.match(page.html, /\$101\.63/, 'the approval it replaces is shown');
  assert.doesNotMatch(page.html, /Accent Mugs|FleeceBlanket_Gone|FleeceBlanket_60x80/);
  const seen = page.html.match(/name="seen" value="([0-9a-f]{64})"/)[1];
  const asof = page.html.match(/name="asof" value="([^"]+)"/)[1];
  const r = await t.call('POST /admin/gooten/prices/approve-all', { body: { seen, asof } });
  assert.match(r.to, /approve_ok=Approved 4 prices\./);
  assert.strictEqual(rows[6].approved_price, null, 'a size with a note is approved on its own card, never here');
  assert.strictEqual(rows[7].approved_price, '87.29');
  assert.strictEqual(rows[0].approved_price, '81.29', 'the fleece 50x60 now sells at the rule');
  assert.strictEqual(rows[1].approved_price, '59.29');
  assert.strictEqual(rows[2].approved_price, '87.29');
  assert.strictEqual(rows[5].approved_price, null, 'a product not on the list is never approved');
  assert.strictEqual(rows[4].approved_price, null);
  const upd = t.pool.q.find(([sql]) => /^UPDATE/.test(sql.trim()));
  assert.deepStrictEqual(upd[1][0], [78, 193]);
  assert.match(upd[0], /checked_at <= \$2::timestamptz AND COALESCE\(fast_checked_at, checked_at\) <= \$2::timestamptz AND COALESCE\(over_checked_at, checked_at\) <= \$2::timestamptz/);
  assert.match((await t.call('POST /admin/gooten/prices/approve-all', { body: { seen, asof } })).to, /approve_ok=There was nothing left to approve\./);
});

test('Approve every price refuses what was not seen: a changed price, a forged or missing page; a recheck while reading is left out and said', async () => {
  const rows = [row({}), row({ sku: 'FleeceBlanket_30x40', price: '59.29' })];
  const t = approveSetup(rows);
  const page = await t.call('GET /admin/gooten/prices/all');
  const seen = page.html.match(/name="seen" value="([0-9a-f]{64})"/)[1];
  const asof = page.html.match(/name="asof" value="([^"]+)"/)[1];
  rows[1].price = '61.00';
  assert.match((await t.call('POST /admin/gooten/prices/approve-all', { body: { seen, asof } })).to, /approve_err=Prices changed since the page loaded/);
  rows[1].price = '59.29';
  rows[0].over_adds = '31.00';
  assert.match((await t.call('POST /admin/gooten/prices/approve-all', { body: { seen, asof } })).to, /approve_err=Prices changed since the page loaded/);
  assert.ok(rows.every((r) => r.approved_price == null), 'nothing approved');
  for (const body of [{}, { seen }, { seen: 'x'.repeat(64), asof }, { seen, asof: 'yesterday' }]) {
    assert.match((await t.call('POST /admin/gooten/prices/approve-all', { body })).to, /approve_err=That page could not be read/);
  }
  /* Same prices, but one row was checked again after the page loaded. */
  rows[0].over_adds = '30.00';
  rows[1].checked_at = '2026-12-26T18:30:00Z';
  const r = await t.call('POST /admin/gooten/prices/approve-all', { body: { seen, asof } });
  assert.match(r.to, /approve_err=Approved 1 price\. 1 price was checked again while you read the page and not approved/);
  assert.strictEqual(rows[0].approved_price, '81.29');
  assert.strictEqual(rows[1].approved_price, null);
});

/* The queries themselves, on a real Postgres (a mocked pool takes any SQL):
     GOOTEN_PG_TEST=postgres://localhost/gooten_prices_e2e node --test tests/gooten-add-all.test.js */
const PG = process.env.GOOTEN_PG_TEST || '';
const pgName = (PG.match(/\/([^/?]+)(\?|$)/) || [])[1] || '';
const pgSkip = !PG ? 'set GOOTEN_PG_TEST to a throwaway Postgres to run it' : !/test|e2e/i.test(pgName) ? `refused: "${pgName}" is not a test database` : false;

test('on a real Postgres: the progress record, the approve page and approve-all', { skip: pgSkip }, async () => {
  const { Pool } = require('pg');
  const P = require('../tools/lib/gooten-prices');
  const schema = `gooten_all_${process.pid}_${Date.now()}`;
  const admin = new Pool({ connectionString: PG });
  let pool = null, made = false;
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    made = true;
    pool = new Pool({ connectionString: PG, options: `-c search_path=${schema}` });
    await P.ensureTable(pool);
    await pool.query('CREATE TABLE shop_settings (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    const ins = (o) => pool.query(`INSERT INTO gooten_prices (product_id, sku, product_name, label, item_cost, ship_std, price, fast_adds, over_adds, approved_price, approved_fast, approved_over, notes, checked_at, missing_since, size_key)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [o.pid, o.sku, o.name || 'Fleece Blankets', o.label || 'Size', 33.9, 13.49, o.price, 'fast' in o ? o.fast : 4.5, 'over' in o ? o.over : 30,
      o.ap ?? null, o.af ?? null, o.ao ?? null, o.notes || '', o.at || new Date(Date.now() - 3600e3), o.missing || null, o.key || o.sku]);
    await ins({ pid: 78, sku: 'FleeceBlanket_50x60', price: 81.29, ap: 101.63, af: 4.5, ao: 30, notes: 'Check: an approval was removed: older\nkept line' });
    await ins({ pid: 78, sku: 'FleeceBlanket_30x40', price: 59.29, fast: null, over: null });
    await ins({ pid: 78, sku: 'FleeceBlanket_60x80', price: 114.29, ap: 114.29, af: 4.5, ao: 30 });
    await ins({ pid: 78, sku: 'FleeceBlanket_Gone', price: 50, missing: new Date() });
    await ins({ pid: 186, sku: 'Mug11oz-Black', name: 'Accent Mugs', price: 21 });

    const routes = {};
    const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
    O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: (n) => `$${Number(n).toFixed(2)}`,
      back: (res, path, key, msg) => res.redirect(`${path}|${key}=${msg}`), quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true,
      env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' },
      fetcher: async (u) => (String(u).includes('catalog.json') ? { status: 200, ok: true, json: async () => ({ 'product-catalog': [{ name: 'Home', items: [{ type: 'product', product_id: 78, name: 'Fleece Blankets' }] }] }) } : { status: 503, ok: false, json: async () => ({}) }),
      designer: { ready: () => false }, chosen: [{ id: 78, name: 'Fleece Blankets' }] });
    const call = async (key, req = {}) => {
      const out = {};
      const res = { status(c) { out.status = c; return res; }, set() { return res; }, send(b) { out.html = b; return res; }, redirect(u) { out.to = u; return res; } };
      await routes[key]({ body: {}, query: {}, ...req }, res);
      return out;
    };
    const page = await call('GET /admin/gooten/prices/all');
    assert.match(page.html, /1 size-and-color price \(1 size\) across 1 product/);
    assert.match(page.html, /Read these first \(1\)[\s\S]*Check: an approval was removed: older/);
    const seen = page.html.match(/name="seen" value="([0-9a-f]{64})"/)[1];
    const asof = page.html.match(/name="asof" value="([^"]+)"/)[1];
    assert.match((await call('POST /admin/gooten/prices/approve-all', { body: { seen, asof } })).to, /approve_ok=Approved 1 price\./);
    const { rows } = await pool.query('SELECT sku, approved_price::text AS a, approved_fast::text AS f, approved_over::text AS o, approved_at IS NOT NULL AS at, notes FROM gooten_prices ORDER BY sku');
    const by = Object.fromEntries(rows.map((r) => [r.sku, r]));
    assert.deepStrictEqual([by.FleeceBlanket_50x60.a, by.FleeceBlanket_50x60.notes], ['101.63', 'Check: an approval was removed: older\nkept line'], 'a row with a note is left as it was');
    assert.deepStrictEqual([by.FleeceBlanket_30x40.a, by.FleeceBlanket_30x40.f, by.FleeceBlanket_30x40.o], ['59.29', null, null]);
    assert.strictEqual(by.FleeceBlanket_Gone.a, null);
    assert.strictEqual(by['Mug11oz-Black'].a, null, 'a product not chosen is never approved');
    /* A row checked again after the page loaded is not approved unseen. */
    await pool.query("UPDATE gooten_prices SET approved_price = NULL WHERE sku = 'FleeceBlanket_30x40'");
    const p2 = await call('GET /admin/gooten/prices/all');
    const seen2 = p2.html.match(/name="seen" value="([0-9a-f]{64})"/)[1], asof2 = p2.html.match(/name="asof" value="([^"]+)"/)[1];
    await pool.query("UPDATE gooten_prices SET checked_at = NOW() + INTERVAL '1 minute' WHERE sku = 'FleeceBlanket_30x40'");
    assert.match((await call('POST /admin/gooten/prices/approve-all', { body: { seen: seen2, asof: asof2 } })).to, /approve_err=Approved 0 prices\. 1 price was checked again/);
    /* The progress record round-trips through jsonb. */
    await pool.query(`INSERT INTO shop_settings (key, value) VALUES ('gooten-add-all', $1::jsonb)`, [JSON.stringify({ started: new Date().toISOString(), added: { 78: { ok: false, why: 'x' } }, priced: {} })]);
    const card = await call('GET /admin/gooten', { query: {} });
    assert.match(card.html || '', /0 products of 1 in the designer, 1 product not added/);
  } finally {
    if (pool) await pool.end();
    if (made) await admin.query(`DROP SCHEMA ${schema} CASCADE`).catch(() => {});
    await admin.end();
  }
});
