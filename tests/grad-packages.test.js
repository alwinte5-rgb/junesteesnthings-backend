'use strict';

/* Grad packages, more products and the photo guide on the graduation page
 * (owner, 2026-12-07: "Lets do 1-4 dont activate anything right now ... I
 * would like to use our prices we currently have in the quote form to
 * determine prices").
 *
 * What must hold:
 *   - all three blocks are switched OFF, and the live page shows none of them;
 *   - a typo in the page data fails the build while the blocks are off;
 *   - a package costs what the quote form charges for its items, worked out
 *     by the quote form's own engine (priceLine, priceSign), with each
 *     once-an-order delivery charged once;
 *   - an item the quote form cannot price leaves the package with NO price,
 *     named and explained — never $0;
 *   - the owner's page is owner-only, and the page's price feed is a 404
 *     while the packages are off.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const GP = require('../tools/lib/grad-packages');
const O = require('../tools/occasion-pages');

const ROOT = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const grad = O.load().pages.find((p) => p.path === GP.PAGE);

/* The quote form's own engine, lifted out of server.js the way the other
   pricing tests do it. */
const src = SERVER.match(/function quotePricingSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/);
const W = vm.runInThisContext('(function(){' + src[1] + ';return {priceLine:priceLine};})()');

/* The one automatic add-on these items attach: Signs365 delivery, $10 once an
   order (server.js ADDONS cutout_ship, pinned below). */
const SHIP = { code: 'cutout_ship', label: 'Supplier delivery to our shop', appliesTo: /^big head cutout/i,
  kind: 'once', rate: 10, orderShared: true, auto: 'method' };
const addonsFor = (title) => [SHIP].filter((a) => a.appliesTo.test(String(title || '')));
/* The design a package with no favor is charged (server.js design_setup,
   pinned below): $30, once (owner, 2026-12-09: "$30 once per order"). */
const DESIGN = { code: 'design_setup', label: 'Setup fee', kind: 'once', rate: 30 };

const ladder = (o) => ({ front: Object.entries(o).map(([q, p]) => ({ min_qty: Number(q), price: p })) });
const method = (id, title, bands, extra = {}) => ({ id, title, active: 1, use_for_quoting: 1, positions: ladder(bands), ...extra });
const CATALOG = {
  products: [
    { id: 539, name: 'Graduation Stoles', price: 0, supplier: 'shop', printing_ids: [901] },
    { id: 12, name: 'Gildan 5000 Unisex Heavy Cotton Tee', price: 5.12 },
    { id: 21, name: 'Gildan 18500 Unisex Heavy Blend Hoodie', price: 20.18 },
    { id: 188, name: 'Big Head Cutouts', price: 0 },
    { id: 600, name: '3in Buttons', price: 0 },
  ],
  methods: [
    method(901, 'All-in — Graduation Stole', { 1000: '45.00' }),
    method(5, 'DTF Printing', { 1: '20.75', 5: '18.00', 1000: '12.00' }),
    method(7, 'Big Head Cutout — 18in, singles', { 1: '30.00', 5: '25.00', 1000: '20.00' }),
    method(9, 'Big Head Cutout — 12in, singles', { 1000: '18.00' }),
    method(8, '3in Button — Personalised (every button different)', { 1: '6.00', 5: '5.50', 1000: '2.75' }),
  ],
};
const env = (catalog = CATALOG) => ({ catalog, priceLine: W.priceLine, addonsFor, blankTiers: [], design: DESIGN });
const pkg = (items) => ({ id: 'test', name: 'Test', group: 'Family', blurb: 'A test package.', items });
const one = (items, catalog) => GP.priceAll([pkg(items)], env(catalog))[0];

test('nothing is switched on yet (owner, 2026-12-07: "dont activate anything right now")', () => {
  for (const k of ['packages', 'more_products', 'photo_guide']) {
    assert.ok(grad[k], `the graduation page has a ${k} block`);
    assert.strictEqual(grad[k].live, false, `${k} is off`);
  }
  const html = fs.readFileSync(path.join(ROOT, 'public', GP.PAGE), 'utf8');
  assert.doesNotMatch(html, /id="packages"|id="more-products"|id="photo-guide"|data-gp=|\/api\/grad-packages|gx-card/);
  assert.doesNotMatch(html, /for=graduation/, 'quote buttons stay plain /contact while the grad questions are off');
});

test('the page data is sound: every package item is one the pricer knows', () => {
  assert.deepStrictEqual(GP.validate(grad.packages), []);
  assert.ok(grad.packages.list.length >= 6, 'the old six and the new ones');
  for (const p of grad.packages.list) for (const [k] of p.items) assert.ok(Object.prototype.hasOwnProperty.call(GP.ITEMS, k), k);
});

test('a typo fails the build while the blocks are still off', () => {
  const base = JSON.parse(JSON.stringify(grad.packages));
  const bad = (mut) => { const b = JSON.parse(JSON.stringify(base)); mut(b); return GP.validate(b).join('\n'); };
  assert.match(bad((b) => { b.list[0].items[0] = ['stoles', 1]; }), /unknown item "stoles"/);
  assert.match(bad((b) => { b.list[0].items[0] = ['stole', 0]; }), /quantity 0/);
  assert.match(bad((b) => { b.list[0].items[0] = ['stole', 1.5]; }), /quantity 1.5/);
  assert.match(bad((b) => { b.list[1].id = b.list[0].id; }), /used twice/);
  assert.match(bad((b) => { b.list[0].id = 'Bad Id'; }), /lower-case/);
  assert.match(bad((b) => { b.list[0].items[0] = ['toString', 1]; }), /unknown item "toString"/);
  assert.match(bad((b) => { delete b.live; }), /live/);
  const page = JSON.parse(JSON.stringify(grad));
  page.photo_guide.groups[0].tips = [];
  assert.throws(() => O.render(page, '', '', new Date()), /photo_guide/);
  const page2 = JSON.parse(JSON.stringify(grad));
  page2.more_products.list[0].link = 'https://evil.example/x.html';
  assert.throws(() => O.render(page2, '', '', new Date()), /link must be/);
  /* Code review, 2026-12-07: "Get this package" carries the package through
     the grad questions, so the packages cannot go on while those are off;
     and the server prices the graduation page's packages only. */
  const page3 = JSON.parse(JSON.stringify(grad));
  page3.packages.live = true;
  assert.throws(() => O.render(page3, '', '', new Date()), /switch on the grad questions before the packages/);
  const page4 = { ...JSON.parse(JSON.stringify(grad)), path: 'occasions/halloween-shirts-chicago.html' };
  assert.throws(() => O.render(page4, '', '', new Date()), /packages belong on occasions\/graduation-prom-chicago\.html only/);
});

test('the preview shows all three blocks, escaped, with nothing written into public/', () => {
  const html = O.preview(GP.PAGE, new Date('2026-12-07T12:00:00Z'));
  assert.match(html, /id="packages"/);
  assert.match(html, /id="more-products"/);
  assert.match(html, /id="photo-guide"/);
  assert.match(html, /That&#39;s My GRAD!!|That&#x27;s My GRAD!!/);
  assert.match(html, /<li>1 graduation stole<\/li>/);
  assert.match(html, /<li>4 photo buttons, 3 in<\/li>/);
  assert.match(html, /<li>1 yard sign with stake, 18 x 12 in<\/li>/);
  assert.match(html, /data-gp="thats-my-grad">Price on your quote</);
  assert.match(html, /href="\/contact\?for=graduation&amp;package=thats-my-grad"/);
  assert.match(html, /href="\/print\/x-frame-banners\.html" class="gx-link">See it/);
  /* The price script writes text only, and only a money figure. */
  assert.match(html, /el\.textContent = '\$' \+ v/);
  assert.doesNotMatch(html.slice(html.indexOf('id="packages"')), /innerHTML/);
  /* Every live page is still what the generator writes. */
  assert.deepStrictEqual(O.run('check'), []);
});

test('a package costs what the quote form charges for its items, by the quote form engine', () => {
  const p = one([['stole', 1], ['tee', 4], ['buttons', 4]]);
  assert.strictEqual(p.complete, true);
  const [stole, tee, buttons] = p.lines;
  assert.strictEqual(stole.total, 45);                           // all-in stole: its only decoration carries the price
  assert.strictEqual(tee.total, 92.48);                          // 4 x (5.12 blank + 18.00 DTF at 2-5)
  assert.strictEqual(tee.how, 'Gildan 5000 Unisex Heavy Cotton Tee · DTF Printing');
  assert.strictEqual(buttons.total, 22);                         // 4 x 5.50
  /* No favor in it, so its design is a design setup, once (owner, 2026-12-09). */
  assert.deepStrictEqual([p.lines[3].key, p.lines[3].total, p.lines[3].fees], ['design', 30, 30]);
  assert.strictEqual(p.lines[3].how, 'Setup fee, once an order');
  assert.strictEqual(p.lines[3].text, 'Setup fee: the photo, names and colors put on everything');
  assert.strictEqual(p.total, 189.48);
  /* Exactly the engine's own figure for each line. */
  const tees = W.priceLine({ product: CATALOG.products[1], method: CATALOG.methods[1], qty: 4, addons: [], blankTiers: [],
    prints: [{ loc: 'front', method: CATALOG.methods[1], colours: '' }] });
  assert.strictEqual(tee.total, tees.lineTotal);
});

test('one yard sign prices, with its stake; a paddle fan is the 12in big head (owner, 2026-12-07)', () => {
  const p = one([['stole', 1], ['yard_sign', 1]]);
  assert.strictEqual(p.complete, true);
  assert.strictEqual(p.lines[1].each, 37.5);                     // $25 sign + $2.50 stake + $10 delivery
  assert.match(p.lines[1].how, /step stake/);
  assert.strictEqual(one([['yard_sign_24', 1]], CATALOG).lines[0].each, 42.5);  // $30 + $2.50 + $10
  const fans = one([['paddle_fans', 10]]);
  assert.strictEqual(fans.complete, true);
  assert.strictEqual(fans.lines[0].total, 190);                  // 10 x $18 + $10 delivery
  assert.match(fans.lines[0].how, /12in, singles/);
});

test('Signs365 delivery is charged once a package, as the quote form charges it once an order', () => {
  /* Big heads: $10 on the first line that attaches it, never the second. */
  const heads = one([['big_head', 1], ['big_head', 4]]);
  assert.strictEqual(heads.lines[0].total, 40);                  // 30 + 10 delivery
  assert.match(heads.lines[0].note, /Supplier delivery to our shop \$10\.00, once an order/);
  assert.strictEqual(heads.lines[1].total, 100);                 // 4 x 25, no second delivery
  assert.strictEqual(heads.lines[1].note, '');
  /* Signs: the delivery rides on the first sign only (quote-signs.js). */
  const signs = one([['banner_4x2', 1], ['banner_6x3', 1]]);
  assert.strictEqual(signs.complete, true);
  assert.strictEqual(signs.lines[0].total, 80);                  // 70 + 10 delivery
  assert.strictEqual(signs.lines[1].total, 130);                 // no second delivery
  assert.strictEqual(signs.total, 240);                          // and one $30 design
});

test('an item the quote form cannot price leaves the package unpriced, named and explained, never $0', () => {
  /* A sign the quote form refuses (here: under a minimum) names its reason. */
  const refuse = { ...env(), priceSign: () => ({ ok: false, min: 10, error: '18" x 12" yard signs have a minimum of 10.' }) };
  const small = GP.priceAll([pkg([['stole', 1], ['yard_sign', 1]])], refuse)[0];
  assert.strictEqual(small.complete, false);
  assert.strictEqual(small.total, null);
  assert.match(small.lines[1].why, /minimum of 10/);
  const gone = one([['standee', 1]]);
  assert.match(gone.lines[0].why, /Not in the quote form's catalogue \(Full Body Cutouts\)/);
  const off = one([['tee', 1]], { ...CATALOG, methods: CATALOG.methods.map((m) => (m.id === 5 ? { ...m, use_for_quoting: 0 } : m)) });
  assert.match(off.lines[0].why, /switched off for quotes/);
  const failed = one([['stole', 1], ['tee', 1]], { products: [], methods: [], failed: true });
  assert.strictEqual(failed.total, null);
  /* Every catalogue item says why; the design comes from the add-on table, not the catalogue. */
  assert.ok(failed.lines.filter((l) => l.key !== 'design').every((l) => !l.ok && l.why));
});

test('the page sees complete packages only, and nothing while the packages are off', () => {
  const priced = GP.priceAll([pkg([['stole', 1]]), { ...pkg([['standee', 1]]), id: 'later' }], env());
  assert.strictEqual(GP.publicPayload({ live: false }, priced), null);
  assert.deepStrictEqual(GP.publicPayload({ live: true }, priced), { packages: [{ id: 'test', price: '75.00' }] });
});

test('the owner page is owner-only and the price feed is a 404 while the packages are off', async () => {
  const routes = {};
  const app = { get: (p, ...h) => { routes[p] = h; } };
  const requireAdmin = (req, res, next) => next();
  let owner = false;
  GP.register(app, { requireAdmin, isOwner: () => owner, adminPage: (t, b) => b, pageHeader: (t) => t,
    getCatalog: async () => CATALOG, priceLine: W.priceLine, addonsFor, blankTiers: [], design: DESIGN });
  assert.strictEqual(routes['/admin/grad-packages'][0], requireAdmin, 'behind the back-office sign-in');
  const res = () => { const r = { code: 200, body: null, headers: {} };
    r.status = (c) => { r.code = c; return r; }; r.send = (b) => { r.body = b; return r; };
    r.json = (b) => { r.body = b; return r; }; r.set = (k, v) => { r.headers[k] = v; return r; }; return r; };
  const page = routes['/admin/grad-packages'][1];
  let r = res(); await page({}, r);
  assert.strictEqual(r.code, 403);
  owner = true;
  r = res(); await page({}, r);
  assert.strictEqual(r.code, 200);
  assert.match(r.body, /OFF/);
  assert.match(r.body, /That&#39;s My GRAD!!|That&#x27;s My GRAD!!/);
  assert.match(r.body, /No price:<\/b> Not in the quote form&#39;s catalogue/, 'an item the quote form cannot price is named on the owner page');
  assert.strictEqual(r.headers['Cache-Control'], 'no-store');
  r = res(); await routes['/api/grad-packages'][1]({}, r);
  assert.strictEqual(r.code, 404);
});

/* Code review, 2026-12-07: the feed is public, so it has its own per-IP
   budget, reads the page data only when the file changes, and prices the
   packages once for requests that arrive together. */
test('the price feed, once on: rate limited, priced once for requests that arrive together, re-read when the data changes', async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'gp-'));
  const file = path.join(dir, 'occasion-pages.json');
  const write = (live, items) => fs.writeFileSync(file, JSON.stringify({ pages: [{ path: GP.PAGE,
    packages: { live, h2: 'Grad packages', intro: 'Test.', list: [pkg(items)] } }] }));
  try {
    write(true, [['stole', 1]]);
    const routes = {};
    const app = { get: (p, ...h) => { routes[p] = h; } };
    const limit = (req, res, next) => next();
    let calls = 0;
    let release;
    const gate = new Promise((r) => { release = r; });
    GP.register(app, { requireAdmin: (q, s, n) => n(), isOwner: () => true, adminPage: (t, b) => b, pageHeader: (t) => t,
      getCatalog: async () => { calls += 1; await gate; return CATALOG; }, priceLine: W.priceLine, addonsFor, blankTiers: [],
      design: DESIGN, rateLimit: limit, dataFile: file });
    assert.strictEqual(routes['/api/grad-packages'][0], limit, 'its own per-IP budget runs first');
    const api = routes['/api/grad-packages'][1];
    const res = () => { const r = { code: 200, body: null, headers: {} };
      r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; };
      r.set = (k, v) => { r.headers[k] = v; return r; }; return r; };
    const rs = [res(), res(), res()];
    const waiting = rs.map((r) => api({}, r));
    release();
    await Promise.all(waiting);
    assert.strictEqual(calls, 1, 'one pricing for three requests');
    for (const r of rs) assert.deepStrictEqual(r.body, { packages: [{ id: 'test', price: '75.00' }] });
    assert.strictEqual(rs[0].headers['Cache-Control'], 'public, max-age=300');
    /* Switched off again: the next request is a 404 straight away, the
       cached prices are not served. */
    write(false, [['stole', 1], ['tee', 1]]);
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(file, t, t);
    const r = res(); await api({}, r);
    assert.strictEqual(r.code, 404);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('server.js registers the routes with the quote form engine, and the add-on this mirrors is unchanged', () => {
  assert.match(SERVER, /GRADPKG\.register\(app, \{ requireAdmin, isOwner, adminPage, pageHeader, getCatalog, priceLine, addonsFor, blankTiers: BLANK_TIERS,\s*design: ADDONS\.find\(\(a\) => a\.code === 'design_setup'\), rateLimit: gradPriceRateLimit \}\)/);
  assert.match(SERVER, /\{ code: 'design_setup', label: 'Setup fee', appliesTo: ANY_METHOD_RE,\s*kind: 'once', rate: 30, runShared: true,/);
  assert.match(SERVER, /const gradPriceRateLimit = makeRateLimit\(120, 60 \* 60 \* 1000\);/);
  assert.match(SERVER, /\{ code: 'cutout_ship', label: 'Supplier delivery to our shop', appliesTo: SIGNS365_FREIGHT_RE,\s*kind: 'once', rate: 10, orderShared: true, inItemPrice: true, auto: 'method',/);
  assert.match(SERVER, /const SIGNS365_FREIGHT_RE = new RegExp\('\^\(big head cutout\|/);
});

/* Favor packages (owner, 2026-12-09): "best value" is "10% off the items". */
test('a package with a discount takes that percent off its items, never off the delivery, rounded down to the dollar', () => {
  /* $45 stole + $40 big head (incl. the $10 delivery) + 4 x $25 heads + $30
     design = $215 on a quote. */
  const items = [['stole', 1], ['big_head', 1], ['big_head', 4]];
  const plain = one(items);
  assert.strictEqual(plain.total, 215);
  assert.strictEqual(plain.discount, 0);
  const [d] = GP.priceAll([{ ...pkg(items), discount: 10 }], env());
  assert.strictEqual(d.subtotal, 215);
  assert.strictEqual(d.lines[1].fees, 10, 'the delivery is known on its line');
  assert.strictEqual(d.lines[3].fees, 30, 'and the design on its own');
  assert.strictEqual(d.total, 197, '215 - 10% of the $175 of items = 197.50, rounded down');
  assert.strictEqual(d.saving, 18);
  assert.ok(d.saving >= 0.1 * (d.subtotal - 40), 'never under the percent');
  /* The page sees the discounted price. */
  assert.deepStrictEqual(GP.publicPayload({ live: true }, [d]), { packages: [{ id: 'test', price: '197.00' }] });
  /* The owner's page shows the items, the saving and the price. */
  const html = GP.sheetHtml({ live: false }, [d], false);
  assert.match(html, /Items on a quote<\/td><td[^>]*>\$215\.00/);
  assert.match(html, /10% off the items \(delivery and setup fee not discounted\)/);
  assert.match(html, /with one \$30 setup fee for a package's shirts/, 'owner, 2026-12-12: "Call the $30 a setup fee"');
  assert.match(html, /&minus;\$18\.00/);
  assert.match(html, /\$197\.00/);
  /* An incomplete package still has no price, discount or not. */
  const [x] = GP.priceAll([{ ...pkg([['stole', 1], ['standee', 1]]), discount: 10 }], env());
  assert.strictEqual(x.total, null);
  assert.strictEqual(x.saving, null);
  /* The math on its own. */
  assert.deepStrictEqual(GP.discounted([{ total: 100, fees: 0 }], 10), { subtotal: 100, saving: 10, total: 90 });
  assert.deepStrictEqual(GP.discounted([{ total: 99.99, fees: 0 }], 10), { subtotal: 99.99, saving: 10.99, total: 89 });
  assert.deepStrictEqual(GP.discounted([{ total: 50, fees: 0 }], 0), { subtotal: 50, saving: 0, total: 50 });
});

test('a discount must be a whole percent from 1 to 30', () => {
  const base = JSON.parse(JSON.stringify(grad.packages));
  const at = base.list.findIndex((p) => p.id === 'snack-table');
  const bad = (v) => { const b = JSON.parse(JSON.stringify(base)); b.list[at].discount = v; return GP.validate(b).join('\n'); };
  for (const v of [0, 31, 10.5, '10', -5, null]) assert.match(bad(v), /discount .* must be a whole percent from 1 to 30/, String(v));
  for (const v of [1, 10, 30]) assert.strictEqual(bad(v), '', String(v));
  /* A sized sign is known on a quote by its size, not its product, so a
     discounted package cannot hold one (matchDeals could not find it). */
  const sign = JSON.parse(JSON.stringify(base));
  sign.list[0].discount = 10;
  assert.match(GP.validate(sign).join('\n'), /a package with a discount cannot hold a sized sign/);
});

test('the favor packages are 10% off and hold only favors the quote form can price', () => {
  const favors = grad.packages.list.filter((p) => p.group === 'Party favors');
  assert.ok(favors.length >= 8, 'eight favor packages');
  for (const p of [...favors, grad.packages.list.find((x) => x.id === 'party-table')]) {
    assert.strictEqual(p.discount, 10, `${p.id} is 10% off`);
    for (const [k] of p.items) assert.ok(GP.ITEMS[k].product && GP.ITEMS[k].method, `${p.id}: ${k} is on the quote form`);
  }
  /* The adult party levels (owner, 2026-12-12) are favor packages too. */
  const adult = grad.packages.list.filter((p) => p.group === 'Adult parties');
  assert.deepStrictEqual(adult.map((p) => p.id), ['adult-cheers', 'adult-toast', 'adult-open-bar']);
  for (const p of adult) {
    assert.strictEqual(p.discount, 10, `${p.id} is 10% off`);
    for (const [k] of p.items) assert.ok(GP.ITEMS[k].favor, `${p.id}: ${k} is a favor, so the package takes no setup fee`);
  }
  /* "the koozies ... they can get that separately": no koozies, and stickers only in the basic level. */
  for (const p of adult) assert.ok(!p.items.some(([k]) => k === 'koozies'), p.id);
  assert.deepStrictEqual(adult.map((p) => p.items.some(([k]) => k === 'stickers')), [true, false, false]);
  /* The rest of the grad packages are unchanged: no discount. */
  for (const p of grad.packages.list.filter((x) => x.group !== 'Party favors' && x.group !== 'Adult parties' && x.id !== 'party-table')) assert.strictEqual(p.discount, undefined, p.id);
  /* Chip bags are sets of 12 now: the party table holds one filled set, not twelve sets. */
  assert.deepStrictEqual(grad.packages.list.find((x) => x.id === 'party-table').items[0], ['chip_bags_filled', 1]);
});

test('no arch: it is out of every package until a backing is found (owner, 2026-12-21)', () => {
  assert.ok(!Object.prototype.hasOwnProperty.call(GP.ITEMS, 'arch'));
  const blk = GP.block();
  assert.ok(blk.list.every((p) => p.items.every(([k]) => k !== 'arch')));
  assert.deepStrictEqual(blk.list.find((p) => p.id === 'whole-city-knows').items, [['standee', 1], ['big_head', 4], ['banner_6x3', 1]]);
  assert.deepStrictEqual(GP.validate(blk), []);
});
