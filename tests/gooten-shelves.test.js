'use strict';
/* Gooten products on sale and on their shelves (owner, 2026-12-15: "I want
   all the products that I chose to be on and in the designer and active and
   ready to go"; 2026-12-26: new shelves Wall Art, Gifts & Accessories and
   Pets, stickers on their own). */
const test = require('node:test');
const assert = require('node:assert');
const CHOSEN = require('../tools/data/gooten-chosen');
const TREE = require('../tools/data/category-tree');
const S = require('../tools/lib/gooten-shelves');
const O = require('../tools/lib/gooten-orders');
const { treeSlugs } = require('../tools/categorise-products');

const group = new Map(TREE.map((g) => [g.slug, g]));
const leafOf = new Map(TREE.flatMap((g) => (g.leaves || []).map((l) => [l.slug, g.slug])));

test('every chosen product has a shelf: groups of the tree, each leaf under a group named before it', () => {
  for (const c of CHOSEN) {
    assert.ok(c.shelf.length, c.name);
    assert.ok(group.has(c.shelf[0]), `${c.name}: starts with a group`);
    for (const s of c.shelf) assert.ok(group.has(s) || (leafOf.has(s) && c.shelf.includes(leafOf.get(s))), `${c.name}: ${s}`);
    assert.ok(Object.isFrozen(c.shelf));
  }
  const on = (slug) => CHOSEN.filter((c) => c.shelf.includes(slug)).map((c) => c.name);
  assert.deepStrictEqual(on('custom-wall-art'), ['Canvas Wraps', 'Framed Prints', 'Metal Prints', 'Acrylic Prints', 'Posters']);
  assert.deepStrictEqual(on('custom-pets'), ['Pet Bandanas', 'Pet Bowls', 'Dog Beds']);
  assert.deepStrictEqual(on('custom-stickers'), ['Kiss Cut Stickers']);
  assert.strictEqual(on('custom-gifts-accessories').length, 13);
  assert.strictEqual(on('custom-mugs-drinkware').length, 15);
  assert.strictEqual(on('custom-pillows-home-decor').length, 24);
  assert.ok(on('custom-pillows-home-decor').includes('Fleece Sherpa Blankets') && on('custom-pillows-home-decor').includes('Comforters'));
});

test('the four new shelves are Gooten shelves after the existing groups, slugs unique', () => {
  const g = TREE.filter((x) => x.gooten);
  assert.deepStrictEqual(g.map((x) => [x.name, x.order]), [['Wall Art', 11], ['Gifts & Accessories', 12], ['Stickers', 13], ['Pets', 14]]);
  assert.ok(g.every((x) => !x.match && !x.leaves), 'nothing is filed on them by name');
  const all = TREE.flatMap((x) => [x.slug, ...(x.leaves || []).map((l) => l.slug), ...(x.adopt || [])]);
  assert.strictEqual(new Set(all).size, all.length);
});

test('a Gooten product is filed by the owner’s list, never by its name', () => {
  /* By name a hooded baby towel would be a hoodie. */
  assert.ok(treeSlugs('Hooded Baby Towels').includes('custom-hoodies-sweatshirts'));
  assert.deepStrictEqual(treeSlugs('Hooded Baby Towels', 264), ['custom-kids-youth-apparel', 'custom-baby-onesies']);
  assert.deepStrictEqual(treeSlugs('Pint Glasses', '272'), ['custom-mugs-drinkware']);
  assert.deepStrictEqual(treeSlugs('Accent Mugs', 186), [], 'a Gooten product off the list goes nowhere');
  /* Everything else is unchanged. */
  assert.deepStrictEqual(treeSlugs('Gildan 18500 Heavy Blend Hooded Sweatshirt', null), ['custom-hoodies-sweatshirts', 'custom-pullover-hoodies']);
  assert.deepStrictEqual(treeSlugs('Gildan 18500 Heavy Blend Hooded Sweatshirt', ''), ['custom-hoodies-sweatshirts', 'custom-pullover-hoodies']);
});

const chosen = [
  { id: 43, name: 'Canvas Wraps', shelf: ['custom-wall-art'] },
  { id: 105, name: 'Acrylic Prints', shelf: ['custom-wall-art'] },
  { id: 264, name: 'Hooded Baby Towels', shelf: ['custom-kids-youth-apparel', 'custom-baby-onesies'] },
  { id: 78, name: 'Fleece Blankets', shelf: ['custom-pillows-home-decor'] },
  { id: 81, name: 'Duvet Covers', shelf: ['custom-pillows-home-decor'] },
  { id: 99, name: 'Woven Blankets', shelf: ['custom-pillows-home-decor'] },
  { id: 500, name: 'Lost Shelf', shelf: ['custom-nowhere'] },
];

test('plan: on sale only with an approved size; a Gooten shelf made once; nothing twice; the rest named', () => {
  const r = S.plan({
    products: [{ id: 901, gid: '43', active: '0' }, { id: 902, gid: '105', active: '0' }, { id: 903, gid: '264', active: '0' },
      { id: 540, gid: '78', active: '1' }, { id: 904, gid: '81', active: '0' }, { id: 905, gid: '99', active: '0' }, { id: 906, gid: '99', active: '0' },
      { id: 907, gid: '500', active: '0' }],
    cats: new Map([['custom-kids-youth-apparel', '5'], ['custom-baby-onesies', '6'], ['custom-pillows-home-decor', '9']]),
    refs: new Set(['9:540', '5:903']),
    chosen: [...chosen, { id: 1, name: 'Not Added', shelf: ['custom-pets'] }],
    sellable: new Set(['43', '105', '264', '78', '99', '500', '1']),
  });
  assert.deepStrictEqual(r.create.map((g) => g.slug), ['custom-wall-art']);
  assert.deepStrictEqual(r.file, [{ slug: 'custom-wall-art', item: 901 }, { slug: 'custom-wall-art', item: 902 }, { slug: 'custom-baby-onesies', item: 903 }]);
  assert.deepStrictEqual(r.on, [901, 902, 903], 'the fleece blanket is on already');
  assert.deepStrictEqual(r.ready, ['Canvas Wraps', 'Acrylic Prints', 'Hooded Baby Towels', 'Fleece Blankets']);
  assert.deepStrictEqual(r.skipped, [
    { name: 'Duvet Covers', why: 'no size has an approved price yet' },
    { name: 'Woven Blankets', why: 'more than one designer product has its Gooten id' },
    { name: 'Lost Shelf', why: 'its shelf (custom-nowhere) is not in the designer' },
    { name: 'Not Added', why: 'not in the designer yet' },
  ]);
});

test('planSql: one locked transaction; every write re-checks; only Gooten shelves made; ids checked', () => {
  const sql = S.planSql({ create: [group.get('custom-wall-art')], file: [{ slug: 'custom-wall-art', item: 901 }], on: [901, 903] });
  const lines = sql.split('\n');
  assert.match(lines[0], /GET_LOCK\('jt-gooten-shelves', 20\)/);
  assert.strictEqual(lines[1], 'START TRANSACTION;');
  assert.match(lines[2], /INSERT INTO lumise_categories .*SELECT 'Wall Art', 'custom-wall-art', '', '', 0, 'products', 1, 11, .*WHERE NOT EXISTS .*slug='custom-wall-art' AND type='products'/);
  assert.match(lines[3], /INSERT INTO lumise_categories_reference .*SELECT c\.id, 901, '', 'products' .*c\.slug='custom-wall-art' .*NOT EXISTS .*item_id=901.*ORDER BY c\.id LIMIT 1;$/);
  assert.strictEqual(lines[4], "UPDATE lumise_products SET active=1, updated=NOW() WHERE supplier='gooten' AND id IN (901,903);");
  assert.deepStrictEqual(lines.slice(5), ['COMMIT;', "DO RELEASE_LOCK('jt-gooten-shelves');"]);
  assert.throws(() => S.planSql({ create: [group.get('custom-t-shirts')], file: [], on: [] }), /not a Gooten shelf/);
  assert.throws(() => S.planSql({ create: [], file: [{ slug: 'custom-wall-art', item: '1 OR 1=1' }], on: [] }), /bad designer product id/);
  assert.throws(() => S.planSql({ create: [], file: [], on: [0] }), /bad designer product id/);
  assert.doesNotMatch(S.planSql({ create: [], file: [], on: [] }), /UPDATE/);
});

/** The designer's MySQL in memory: answers the three reads and applies the batch. */
function fakeDesigner({ products, cats = [], refs = [], deaf = false }) {
  const st = { products: products.map((p) => ({ ...p })), cats: cats.map((c) => ({ ...c })), refs: refs.map((r) => ({ ...r })), writes: [] };
  const query = async (sql, opts = {}) => {
    if (opts.rows) {
      if (/FROM lumise_products WHERE supplier='gooten'/.test(sql)) return st.products.map((p) => ({ id: String(p.id), gid: String(p.gid), active: String(p.active) }));
      if (/FROM lumise_categories WHERE type='products'/.test(sql)) return st.cats.map((c) => ({ id: String(c.id), slug: c.slug, active: String(c.active == null ? 1 : c.active) }));
      if (/FROM lumise_categories_reference/.test(sql)) return st.refs.map((r) => ({ category_id: String(r.cat), item_id: String(r.item) }));
      throw new Error(`unexpected read: ${sql}`);
    }
    st.writes.push(sql);
    if (deaf) return null;
    for (const line of sql.split('\n')) {
      let m = /^INSERT INTO lumise_categories .*?SELECT '([^']+)', '([^']+)'/.exec(line);
      if (m && !st.cats.some((c) => c.slug === m[2])) st.cats.push({ id: 100 + st.cats.length, slug: m[2], name: m[1] });
      m = /^INSERT INTO lumise_categories_reference .*SELECT c\.id, (\d+), .*c\.slug='([^']+)'/.exec(line);
      if (m) {
        const c = st.cats.find((x) => x.slug === m[2]);
        if (c && !st.refs.some((r) => String(r.cat) === String(c.id) && String(r.item) === m[1])) st.refs.push({ cat: c.id, item: Number(m[1]) });
      }
      m = /^UPDATE lumise_products SET active=1.* id IN \(([\d,]+)\)/.exec(line);
      if (m) for (const id of m[1].split(',')) st.products.find((p) => String(p.id) === id).active = 1;
    }
    return null;
  };
  return { st, query };
}

test('putOnSale: switches on and shelves, proves it by reading back, and a second press changes nothing', async () => {
  const d = fakeDesigner({ products: [{ id: 901, gid: 43, active: 0 }, { id: 904, gid: 81, active: 0 }], cats: [{ id: 9, slug: 'custom-pillows-home-decor' }] });
  const pick = chosen.filter((c) => [43, 81].includes(c.id));
  const r = await S.putOnSale(d.query, pick, new Set(['43']), new Set(), new Map([['43', 'approved']]), new Set(['43', '81']));
  assert.deepStrictEqual(r, { ready: ['Canvas Wraps'], skipped: [{ name: 'Duvet Covers', why: 'no size has an approved price yet' }],
    switchedOn: 1, filed: 1, made: ['Wall Art'], unproven: [], nowOn: ['901'] });
  assert.strictEqual(d.st.products.find((p) => p.id === 901).active, 1);
  assert.strictEqual(d.st.products.find((p) => p.id === 904).active, 0, 'no approved price: stays off');
  assert.ok(d.st.refs.some((x) => x.item === 901));
  const again = await S.putOnSale(d.query, pick, new Set(['43']), new Set(), new Map([['43', 'approved']]), new Set(['43', '81']));
  assert.strictEqual(d.st.writes.length, 1, 'nothing left to write');
  assert.deepStrictEqual([again.switchedOn, again.filed, again.made, again.unproven], [0, 0, [], []]);
});

test('plan: one the owner switched off after this switched it on stays off; a shelf switched off is not filled', () => {
  const base = { cats: new Map([['custom-pillows-home-decor', '9'], ['custom-wall-art', '11']]), refs: new Set(), sellable: new Set(['43', '78']) };
  const products = [{ id: 901, gid: '43', active: '0' }, { id: 540, gid: '78', active: '0' }];
  const pick = chosen.filter((c) => [43, 78].includes(c.id));
  const r = S.plan({ ...base, products, chosen: pick, wasOn: new Set(['540']), off: new Set(['custom-wall-art']) });
  assert.deepStrictEqual(r.on, []);
  assert.deepStrictEqual(r.file, []);
  assert.deepStrictEqual(r.skipped, [
    { name: 'Canvas Wraps', why: 'its shelf (custom-wall-art) is switched off in the designer admin' },
    { name: 'Fleece Blankets', why: 'it was switched off in the designer admin; switch it on there' },
  ]);
  const first = S.plan({ ...base, products, chosen: pick });
  assert.deepStrictEqual(first.on, [901, 540], 'never switched on before: switched on');
});

test('putOnSale: a write the designer did not keep is named, never called done', async () => {
  const d = fakeDesigner({ deaf: true, products: [{ id: 901, gid: 43, active: 0 }] });
  const r = await S.putOnSale(d.query, chosen.slice(0, 1), new Set(['43']), new Set(), new Map([['43', 'approved']]), new Set(['43', '81']));
  assert.deepStrictEqual(r.unproven, [901]);
});

/* The route, through registerGooten. */
function setup({ designer, rows = [], mayUse = () => true, store = new Map(),
  checks = [{ gid: 43, status: 'approved' }, { gid: 81, status: 'approved' }],
  finishedPages = async () => ({ ready: [43, 81], missing: {} }) } = {}) {
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
  const pool = { store, query: async (sql, params = []) => {
    if (/FROM gooten_prices WHERE size_key <> ''/.test(sql)) return { rows };
    if (/FROM shop_settings WHERE key = \$1/.test(sql)) return { rows: store.has(params[0]) ? [{ value: JSON.parse(store.get(params[0])) }] : [] };
    if (/INSERT INTO shop_settings/.test(sql)) { store.set(params[0], params[1]); return { rowCount: 1, rows: [] }; }
    if (/FROM gooten_checks/.test(sql)) { if (!checks) throw new Error('pg down'); return { rows: checks }; }
    return { rows: [], rowCount: 0 };
  } };
  O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: (n) => `$${Number(n).toFixed(2)}`,
    back: (res, path, key, msg) => res.redirect(`${path}|${key}=${msg}`),
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse,
    env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' },
    fetcher: async (u) => (String(u).includes('catalog.json') ? { status: 200, ok: true, json: async () => ({ 'product-catalog': [{ name: 'Home', items: [{ type: 'product', product_id: 43, name: 'Canvas Wraps' }] }] }) } : { status: 503, ok: false, json: async () => ({}) }),
    designer, finishedPages, pricePauseMs: 0, allWaitMs: 5, chosen: chosen.filter((c) => [43, 81].includes(c.id)) });
  const call = async (key) => {
    const out = {};
    const res = { status(c) { out.status = c; return res; }, set() { return res; }, send(b) { out.html = b; return res; }, redirect(u) { out.to = u; return res; } };
    await routes[key]({ body: {}, query: {}, params: {} }, res);
    return out;
  };
  return { routes, call };
}
const approved = (pid, size) => ({ product_id: pid, size_key: size, price: '81.29', approved_price: '81.29', fast_adds: null, approved_fast: null,
  over_adds: null, approved_over: null, missing_since: null, std_days: 8, fast_days: null, over_days: null, make_days: 3 });

test('route: switches on what the designer can sell, says what waits; refuses with no designer database', async () => {
  const d = fakeDesigner({ products: [{ id: 901, gid: 43, active: 0 }, { id: 904, gid: 81, active: 0 }] });
  const t = setup({ designer: { ready: () => true, query: d.query }, rows: [approved(43, '8x10'), { ...approved(81, 'Q'), approved_price: null }] });
  const r = await t.call('POST /admin/gooten/on-sale');
  assert.strictEqual(r.to, '/admin/gooten#chosen|sale_ok=Switched on 1 product, 1 shelf filing made (new shelves: Wall Art). 1 product on sale. 1 product wait for an approved price.');
  assert.strictEqual(d.st.products.find((p) => p.id === 901).active, 1);
  assert.strictEqual(d.st.products.find((p) => p.id === 904).active, 0);

  const off = setup({ designer: { ready: () => false, query: d.query } });
  assert.match((await off.call('POST /admin/gooten/on-sale')).to, /sale_err=The designer’s database is not reachable/);
  const deaf = fakeDesigner({ deaf: true, products: [{ id: 901, gid: 43, active: 0 }] });
  const t2 = setup({ designer: { ready: () => true, query: deaf.query }, rows: [approved(43, '8x10')] });
  assert.match((await t2.call('POST /admin/gooten/on-sale')).to, /sale_err=1 product did not read back as switched on/);
  const broken = setup({ designer: { ready: () => true, query: async () => { throw new Error('mysql failed'); } }, rows: [approved(43, '8x10')] });
  assert.match((await broken.call('POST /admin/gooten/on-sale')).to, /sale_err=That did not finish/);
});

test('route: remembers what it switched on, and never switches back on one the owner switched off', async () => {
  const d = fakeDesigner({ products: [{ id: 901, gid: 43, active: 0 }] });
  const store = new Map();
  const t = setup({ designer: { ready: () => true, query: d.query }, rows: [approved(43, '8x10')], store });
  await t.call('POST /admin/gooten/on-sale');
  assert.deepStrictEqual(JSON.parse(store.get('gooten-on-sale')), { on: ['901'] });
  d.st.products[0].active = 0;   // the owner switches it off in the designer admin
  const r = await t.call('POST /admin/gooten/on-sale');
  assert.strictEqual(d.st.products[0].active, 0, 'left off');
  assert.match(r.to, /Not switched on: Canvas Wraps \(it was switched off in the designer admin; switch it on there\)/);
  /* The list cannot be read: nothing is switched on, and it says so. */
  const d2 = fakeDesigner({ products: [{ id: 902, gid: 43, active: 0 }] });
  const t2 = setup({ designer: { ready: () => true, query: d2.query }, rows: [approved(43, '8x10')], store: { has() { throw new Error('pg down'); } } });
  assert.match((await t2.call('POST /admin/gooten/on-sale')).to, /sale_err=That did not finish/);
  assert.strictEqual(d2.st.products[0].active, 0);
  assert.deepStrictEqual(d2.st.writes, []);
});

test('the button shows only to whoever may press it, under the chosen card', async () => {
  const d = fakeDesigner({ products: [] });
  const html = async (mayUse) => {
    const t = setup({ designer: { ready: () => true, query: d.query }, mayUse });
    const out = {};
    const res = { status() { return res; }, set() { return res; }, send(b) { out.html = b; return res; }, redirect() { return res; } };
    await t.routes['GET /admin/gooten']({ body: {}, query: { sale_ok: 'Switched on <b>1</b>' }, params: {} }, res);
    return out.html || '';
  };
  const owner = await html(() => true);
  assert.match(owner, /action="\/admin\/gooten\/on-sale"/);
  assert.match(owner, /Switched on <b>1<\/b>/, 'the page escapes with its own esc (here the identity)');
  assert.doesNotMatch(await html((m, r) => r !== '/admin/gooten/on-sale'), /action="\/admin\/gooten\/on-sale"/);
});

test('route: only a product approved in the product check goes on sale; a sent-back or unchecked one stays off and is named', async () => {
  const d = fakeDesigner({ products: [{ id: 901, gid: 43, active: 0 }, { id: 904, gid: 81, active: 0 }] });
  const both = [approved(43, '8x10'), approved(81, 'Q')];
  const none = setup({ designer: { ready: () => true, query: d.query }, rows: both, checks: [] });
  const r = await none.call('POST /admin/gooten/on-sale');
  assert.strictEqual(r.to, '/admin/gooten#chosen|sale_ok=Nothing new to switch on. 0 products on sale. 2 products wait for the product check.');
  assert.deepStrictEqual(d.st.writes, [], 'nothing written');
  const one = setup({ designer: { ready: () => true, query: d.query }, rows: both,
    checks: [{ gid: 43, status: 'approved' }, { gid: 81, status: 'rejected' }] });
  const r2 = await one.call('POST /admin/gooten/on-sale');
  assert.match(r2.to, /sale_ok=Switched on 1 product/);
  assert.match(r2.to, /Not switched on: Duvet Covers \(sent back in the product check\)/);
  assert.strictEqual(d.st.products.find((p) => p.id === 901).active, 1);
  assert.strictEqual(d.st.products.find((p) => p.id === 904).active, 0);
  /* The checks cannot be read: nothing is switched on. */
  const d2 = fakeDesigner({ products: [{ id: 905, gid: 43, active: 0 }] });
  const failing = setup({ designer: { ready: () => true, query: d2.query }, rows: both, checks: null });
  const r3 = await failing.call('POST /admin/gooten/on-sale');
  assert.match(r3.to, /sale_err=That did not finish/);
  assert.strictEqual(d2.st.products[0].active, 0);
});

test('plan: with no check map (the shelving alone) nothing is held back; with one, only approved', () => {
  const base = { cats: new Map([['custom-wall-art', '11']]), refs: new Set(), sellable: new Set(['43']), products: [{ id: 901, gid: '43', active: '0' }] };
  const pick = chosen.filter((c) => c.id === 43);
  assert.deepStrictEqual(S.plan({ ...base, chosen: pick }).on, [901]);
  assert.deepStrictEqual(S.plan({ ...base, chosen: pick, checked: new Map() }).skipped, [{ name: 'Canvas Wraps', why: S.NOT_CHECKED }]);
  assert.deepStrictEqual(S.plan({ ...base, chosen: pick, checked: new Map([['43', 'approved']]) }).on, [901]);
});

test('putOnSale never runs without the product check', async () => {
  for (const missing of [undefined, null, {}, new Set(['43'])]) {
    await assert.rejects(S.putOnSale(async () => { throw new Error('no query expected'); }, [], new Set(['43']), new Set(), missing), /needs the product check/);
  }
});

test('putOnSale never runs without the finished product pages', async () => {
  for (const missing of [undefined, null, ['43'], {}]) {
    await assert.rejects(S.putOnSale(async () => { throw new Error('no query expected'); }, [], new Set(['43']), new Set(), new Map(), missing), /needs the finished product pages/);
  }
});

test('pagesOf: the designer’s list as ids; anything else throws', () => {
  assert.deepStrictEqual([...S.pagesOf({ ready: [43, '81', 'x', '1 OR 1', null, 1.5] })], ['43', '81']);
  for (const bad of [null, {}, { ready: 'all' }, { error: 'forbidden' }, []]) assert.throws(() => S.pagesOf(bad), /did not list/);
});

test('route: a product whose page is not finished stays off and is named; unread pages switch nothing on (owner, 2026-12-27)', async () => {
  const both = [approved(43, '8x10'), approved(81, 'Q')];
  const d = fakeDesigner({ products: [{ id: 901, gid: 43, active: 0 }, { id: 904, gid: 81, active: 0 }] });
  const r = await setup({ designer: { ready: () => true, query: d.query }, rows: both, finishedPages: async () => ({ ready: [43] }) }).call('POST /admin/gooten/on-sale');
  assert.match(r.to, /sale_ok=Switched on 1 product/);
  assert.match(r.to, /Not switched on: Duvet Covers \(its product page is not finished\)/);
  assert.strictEqual(d.st.products.find((p) => p.id === 904).active, 0);
  for (const finishedPages of [null, async () => { throw new Error('404'); }, async () => ({ error: 'forbidden' })]) {
    const d2 = fakeDesigner({ products: [{ id: 901, gid: 43, active: 0 }] });
    const r2 = await setup({ designer: { ready: () => true, query: d2.query }, rows: both, finishedPages }).call('POST /admin/gooten/on-sale');
    assert.match(r2.to, /sale_err=The designer did not say which product pages are finished/);
    assert.deepStrictEqual(d2.st.writes, [], 'nothing written');
  }
});
