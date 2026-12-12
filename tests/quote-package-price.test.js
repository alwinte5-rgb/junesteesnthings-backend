'use strict';

/* Packages on the quote form, and the design charge (owner, 2026-12-09:
 * "they should auto calculate or allow a package to be added"; 2026-12-12:
 * "can we add it once per the whole grad order? I think we should add a small
 * fee inside the party favors").
 *
 * What must hold:
 *   - a favor's design is inside its set price ($8 a set) and no add-on
 *     charges favors a design; a package takes one $30 design setup, on its
 *     first item that is not a favor, and a package of favors only none;
 *     "Add a package" adds it only to a quote with no design work yet;
 *   - "No package price on this quote" takes a package price off, on the
 *     form and on save, keeps a typed discount, and is the owner's to change;
 *   - a charge billed once an order is billed once on SAVE too, as the form
 *     shows it (it was billed on every line since 2026-09-23);
 *   - a quote holding a discounted package's items is priced as the package,
 *     to the dollar the package page shows, by one function the form and the
 *     save both run; extra items, a second copy, a missing item and an
 *     optional line all count as they should;
 *   - the save works the saving out itself and a helper's save of it is no
 *     price change; a discount the owner typed stands; nothing of this runs
 *     while the packages are off or on an agreed quote.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PF = require('../tools/lib/party-favors');
const GP = require('../tools/lib/grad-packages');

const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const W = vm.runInThisContext('(function(){' +
  SERVER.match(/function quotePricingSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/)[1] + ';return {priceLine:priceLine};})()');

/* The server's two favor patterns, built as server.js builds them. */
const regexFrom = (name) => new Function('PARTYFAVORS', 'return ' +
  SERVER.match(new RegExp(`const ${name} = (new RegExp\\([\\s\\S]*?'i'\\));`))[1])(PF);
const FREIGHT_RE = regexFrom('SIGNS365_FREIGHT_RE');

function lift(name) {
  const start = SERVER.indexOf(`function ${name}(`);
  assert.notStrictEqual(start, -1, `function ${name} not found in server.js`);
  let depth = 0;
  for (let i = SERVER.indexOf('{', start); i < SERVER.length; i++) {
    if (SERVER[i] === '{') depth++;
    else if (SERVER[i] === '}' && --depth === 0) return SERVER.slice(start, i + 1);
  }
  throw new Error(`unbalanced braces reading ${name}`);
}

/* A catalogue with every favor, its price list at its price, and the 12in
   big head (the party table's paddle fans). */
const KEYS = Object.keys(PF.FAVORS);
const ladder = (price) => ({ front: [{ min_qty: 1000, price: Number(price).toFixed(2) }] });
const CATALOG = {
  products: [
    ...KEYS.map((k, i) => ({ id: 700 + i, name: PF.FAVORS[k].product, price: 0, supplier: 'shop', printing_ids: [800 + i] })),
    { id: 188, name: 'Big Head Cutouts', price: 0 },
    { id: 539, name: 'Graduation Stoles', price: 0, supplier: 'shop', printing_ids: [901] },
  ],
  methods: [
    ...KEYS.map((k, i) => ({ id: 800 + i, title: PF.FAVORS[k].method, active: 1, use_for_quoting: 1, positions: ladder(PF.FAVORS[k].price) })),
    { id: 9, title: 'Big Head Cutout — 12in, singles', active: 1, use_for_quoting: 1, positions: ladder(18) },
    { id: 901, title: 'All-in — Graduation Stole', active: 1, use_for_quoting: 1, positions: ladder(45) },
  ],
};
const SHIP = { code: 'cutout_ship', label: 'Supplier delivery to our shop', appliesTo: FREIGHT_RE, kind: 'once', rate: 10, orderShared: true, auto: 'method' };
const addonsFor = (t) => [SHIP].filter((a) => a.appliesTo.test(String(t || '')));
const DESIGN = { code: 'design_setup', label: 'Setup fee', kind: 'once', rate: 30 };
const env = { catalog: CATALOG, priceLine: W.priceLine, addonsFor, blankTiers: [], design: DESIGN };
const isCut = (m) => /^big head cutout/i.test(m.title);
const prodOf = (key) => CATALOG.products.find((p) => p.name === PF.FAVORS[key].product);

const LIST = GP.block().list;
const DEALS = GP.dealsFor(LIST, CATALOG, isCut);

/* A package's priced lines as the quote would save them. */
function quoteLinesOf(priced) {
  return priced.lines.filter((l) => l.key !== 'design').map((l) => {
    const it = GP.ITEMS[l.key];
    const found = GP.resolve(l.key, CATALOG);
    return isCut(found.method)
      ? { product: null, methods: [found.method.id], qty: l.qty, value: l.total - l.fees }
      : { product: found.prod.id, methods: [found.method.id], qty: l.qty, value: l.total - l.fees, it };
  });
}

test('a favor\'s design is inside its price; a package\'s other items take one $30 design setup (owner, 2026-12-12)', () => {
  /* No add-on charges a favor a design any more. */
  assert.doesNotMatch(SERVER, /code: 'favor_design'/);
  assert.doesNotMatch(SERVER, /FAVOR_METHOD_RE/);
  assert.match(SERVER, /\{ code: 'design_setup', label: 'Setup fee', appliesTo: ANY_METHOD_RE,\s*kind: 'once', rate: 30,/);
  /* Favors only: no $30, each set at its own price (its $8 design inside). */
  const favors = GP.priceAll([{ id: 't', name: 'T', group: 'G', blurb: 'B', items: [['candy_bar_filled', 2], ['chip_bags', 1]] }], env)[0];
  assert.strictEqual(favors.complete, true);
  assert.ok(!favors.lines.some((l) => l.key === 'design'), 'a package of favors only takes no design setup');
  assert.strictEqual(favors.total, 2 * PF.FAVORS.candy_bar_filled.price + PF.FAVORS.chip_bags.price + 10);
  assert.strictEqual(PF.FAVORS.candy_bar.price, 22, 'one set of candy bar wrappers alone: $22, not $14 + $30');
  /* Favors and something else: one $30, for the something else, once. */
  const mixed = GP.priceAll([{ id: 'm', name: 'M', group: 'G', blurb: 'B', items: [['candy_bar_filled', 1], ['stole', 1], ['stole', 2]] }], env)[0];
  assert.strictEqual(mixed.complete, true);
  assert.deepStrictEqual(mixed.lines.filter((l) => l.key === 'design').map((l) => l.total), [30]);
  assert.strictEqual(mixed.total, PF.FAVORS.candy_bar_filled.price + 10 + 45 * 3 + 30);
});

test('a charge billed once an order is billed once on save, as the form shows it (2026-09-23 to 2026-12-09 it was not)', () => {
  assert.match(SERVER, /if \(!a \|\| !ORDER_SHARED_CODES\.includes\(a\.code\)\) continue;\s*if \(orderSharedSeen\.has\(a\.code\)\) lineAddons\.splice\(k, 1\);/);
  assert.doesNotMatch(SERVER, /if \(!a \|\| !a\.orderShared\) continue;/, 'the copied add-ons carry no flag');
  const codes = vm.runInThisContext(`(function(ADDONS){ ${SERVER.match(/const ORDER_SHARED_CODES = [^\n]+/)[0]} return ORDER_SHARED_CODES; })`)(
    [{ code: 'cutout_ship', orderShared: true }, { code: 'cutout_ship_sat', orderShared: true }, { code: 'screens' }]);
  assert.deepStrictEqual(codes, ['cutout_ship', 'cutout_ship_sat']);
});

test('a quote of exactly a package\'s items costs exactly the package price, for every discounted package', () => {
  const priced = GP.priceAll(LIST.filter((p) => p.discount), env);
  assert.ok(priced.length >= 9);
  for (const p of priced) {
    assert.strictEqual(p.complete, true, p.id);
    const got = GP.matchDeals(quoteLinesOf(p), DEALS);
    assert.strictEqual(got.saving, p.saving, `${p.id}: the quote saves what the package page saves`);
    assert.strictEqual(Math.round((p.subtotal - got.saving) * 100) / 100, p.total, `${p.id}: to the dollar`);
    assert.strictEqual(got.note, `Package price: ${p.name} (10% off the items)`);
  }
});

test('nested levels: a quote of Open Bar\'s items is Open Bar, not Toast plus extras (found 2026-12-12)', () => {
  const lineOf = (k, q) => ({ product: prodOf(k).id, methods: [], qty: q, value: PF.FAVORS[k].price * q });
  const of = (id) => LIST.find((p) => p.id === id).items.map(([k, q]) => lineOf(k, q));
  const open = GP.matchDeals(of('adult-open-bar'), DEALS);
  assert.strictEqual(open.note, 'Package price: Open Bar (10% off the items)');
  assert.strictEqual(open.saving, GP.priceAll([LIST.find((p) => p.id === 'adult-open-bar')], env)[0].saving);
  assert.strictEqual(GP.matchDeals(of('adult-toast'), DEALS).note, 'Package price: Toast (10% off the items)');
  /* Open Bar and a Toast on one quote: both, biggest first. */
  const both = GP.matchDeals([...of('adult-open-bar'), ...of('adult-toast')], DEALS);
  assert.strictEqual(both.note, 'Package prices: Open Bar, Toast');
});

test('every pair of discounted packages on one quote gets both package prices (code review, 2026-12-12)', () => {
  /* Biggest first can still go wrong if a future package overlaps another
     without holding all of it: this fails the build the day one does. */
  const lineOf = (k, q) => ({ product: prodOf(k).id, methods: [], qty: q, value: PF.FAVORS[k].price * q });
  const favorsOnly = LIST.filter((p) => p.discount && p.items.every(([k]) => GP.ITEMS[k].favor));
  const alone = new Map(favorsOnly.map((p) => [p.id, GP.matchDeals(p.items.map(([k, q]) => lineOf(k, q)), DEALS).saving]));
  for (const a of favorsOnly) for (const b of favorsOnly) {
    const got = GP.matchDeals([...a.items, ...b.items].map(([k, q]) => lineOf(k, q)), DEALS).saving;
    assert.ok(Math.abs(got - (alone.get(a.id) + alone.get(b.id))) < 0.011, `${a.id} + ${b.id}: $${got}, not $${alone.get(a.id) + alone.get(b.id)}`);
  }
});

test('the matcher: extras, copies, a missing piece, a cutout by its decoration, a garment by product AND decoration', () => {
  const snack = LIST.find((p) => p.id === 'snack-table');
  const lines = snack.items.map(([k, q]) => ({ product: prodOf(k).id, methods: [], qty: q, value: PF.FAVORS[k].price * q }));
  const once = GP.matchDeals(lines, DEALS);
  const value = lines.reduce((s, l) => s + l.value, 0);
  assert.strictEqual(once.saving, value - Math.floor(value * 0.9 + 1e-9));
  /* An extra line, and more of one item: still one copy, the extras at full price. */
  const extra = GP.matchDeals([...lines.map((l, i) => (i === 0 ? { ...l, qty: 3, value: l.value / 2 * 3 } : l)),
    { product: prodOf('popcorn').id, methods: [], qty: 1, value: PF.FAVORS.popcorn.price }], DEALS);
  assert.strictEqual(extra.saving, once.saving);
  /* Twice the items: two copies. */
  const twice = GP.matchDeals(lines.map((l) => ({ ...l, qty: l.qty * 2, value: l.value * 2 })), DEALS);
  assert.strictEqual(twice.saving, once.saving * 2);
  assert.match(twice.note, /Snack Table x2/);
  /* One set short: no package. */
  assert.strictEqual(GP.matchDeals([{ ...lines[0], qty: 1, value: lines[0].value / 2 }, ...lines.slice(1)], DEALS).saving, 0);
  /* The party table's paddle fans are a cutout: no product on the line, known by its decoration. */
  const party = DEALS.find((d) => d.id === 'party-table');
  assert.deepStrictEqual(party.items.find((i) => i.method === 9), { product: null, method: 9, qty: 10 });
  const deal = { id: 'g', name: 'G', pct: 10, items: [{ product: 12, method: 5, qty: 2 }] };
  assert.strictEqual(GP.matchDeals([{ product: 12, methods: [6], qty: 2, value: 100 }], [deal]).saving, 0, 'another decoration');
  assert.strictEqual(GP.matchDeals([{ product: 12, methods: [6, 5], qty: 2, value: 100 }], [deal]).saving, 10);
  /* A typed price is discounted as typed. */
  assert.strictEqual(GP.matchDeals([{ product: 12, methods: [5], qty: 2, value: 50 }], [deal]).saving, 5);
  /* Nothing to match. */
  assert.deepStrictEqual(GP.matchDeals([], DEALS), { saving: 0, names: [], note: '' });
  /* The form runs this source as it is: ES5, nothing from outside. */
  const src = GP.matchDeals.toString();
  assert.doesNotMatch(src, /=>|\blet\b|\bconst\b|`|\.\.\./, 'ES5 only');
  const iso = vm.runInNewContext(`(${src})`);
  /* Through JSON: a value made in another context has that context's prototypes. */
  assert.deepStrictEqual(JSON.parse(JSON.stringify(iso(lines, DEALS))), once);
});

test('deals and the "Add a package" list come from the page\'s packages, only for what the quote form can hold', () => {
  /* Every discounted package resolves on this catalogue; the stole-and-sign ones are not deals. */
  assert.deepStrictEqual(DEALS.map((d) => d.id), LIST.filter((p) => p.discount).map((p) => p.id));
  const candy = DEALS.find((d) => d.id === 'sweet-treats').items[0];
  assert.deepStrictEqual(candy, { product: prodOf('candy_bar_filled').id, method: null, qty: 1 }, 'an all-in favor is known by its product');
  /* A missing favor drops the package, never matches part of it. */
  const short = { ...CATALOG, products: CATALOG.products.filter((p) => p.name !== PF.FAVORS.candy_bar_filled.product) };
  assert.ok(!GP.dealsFor(LIST, short, isCut).some((d) => d.id === 'snack-table'));
  /* The picker: each item as the form picks it. */
  const pick = GP.pickerFor(LIST, CATALOG, { isCut, signProduct: (kind) => (kind === 'yard_sign' ? 77 : null) });
  const party = pick.find((p) => p.id === 'party-table');
  assert.deepStrictEqual(party.lines[0], { p: String(prodOf('chip_bags_filled').id), qty: 1, name: '1 set of 12 chip bags, filled' });
  /* The paddle fans are the party table's one item that is not a favor: its $30 design. */
  assert.deepStrictEqual(party.lines[3], { p: 'cut:9', qty: 10, name: GP.itemText('paddle_fans', 10), design: 'design_setup' });
  assert.deepStrictEqual(party.lines.filter((l) => l.design).length, 1, 'one design setup a package');
  assert.ok(!pick.find((p) => p.id === 'snack-table').lines.some((l) => l.design), 'favors only: their design is in their price');
  assert.strictEqual(party.pct, 10);
  /* No tees, hoodies or buttons in this catalogue: those packages are not offered. */
  assert.ok(!pick.some((p) => p.id === 'thats-my-grad'));
  /* A package with no favor puts a design setup on its first line, and a sign carries its size. A favor
     first: the design goes on the first item that is not a favor. */
  const fav = GP.pickerFor([{ id: 'z', name: 'Z', group: 'G', blurb: 'B', items: [['candy_bar', 1], ['stole', 1]] }], CATALOG,
    { isCut, signProduct: () => null })[0];
  assert.deepStrictEqual(fav.lines.map((l) => l.design || ''), ['', 'design_setup']);
  const own = [{ id: 'x', name: 'X', group: 'G', blurb: 'B', items: [['stole', 1], ['yard_sign', 2]] }];
  const xs = GP.pickerFor(own, CATALOG, { isCut, signProduct: (kind) => (kind === 'yard_sign' ? 77 : null) })[0];
  assert.deepStrictEqual(xs.lines, [
    { p: '539', qty: 1, name: '1 graduation stole', design: 'design_setup' },
    { p: '77', sign: { kind: 'yard_sign', up: ['stake'], size: '18x12', mat: '4s' }, qty: 2, name: '2 yard signs with stakes, 18 x 12 in' },
  ]);
  assert.deepStrictEqual(GP.pickerFor(own, CATALOG, { isCut, signProduct: () => null }), [], 'no sign product: not offered');
  /* A garment with ONE ordinary decoration is not all-in (server.js
     allInMethods: a $0 shop product whose only decoration is "All-in"): the
     picker names its decoration, or the tee went on the quote undecorated
     (found by the browser run, 2026-12-12). */
  const withTee = { products: [...CATALOG.products, { id: 12, name: 'Gildan 5000 Unisex Heavy Cotton Tee', price: 5.12, printing_ids: [5] }],
    methods: [...CATALOG.methods, { id: 5, title: 'DTF Printing', active: 1, use_for_quoting: 1, positions: ladder(18) }] };
  assert.strictEqual(GP.resolve('tee', withTee).allIn, false);
  assert.strictEqual(GP.resolve('stole', withTee).allIn, true);
  const teePick = GP.pickerFor([{ id: 'y', name: 'Y', group: 'G', blurb: 'B', items: [['stole', 1], ['tee', 2]] }], withTee, { isCut, signProduct: () => null })[0];
  assert.deepStrictEqual(teePick.lines[1], { p: '12', method: '5', qty: 2, name: '2 custom tees' });
  /* A shop product priced above $0, or an "All-in"-less title, is not all-in either. */
  const priced = { ...withTee, products: withTee.products.map((p) => (p.id === 539 ? { ...p, price: 45 } : p)) };
  assert.strictEqual(GP.resolve('stole', priced).allIn, false);
});

test('the save reads a stored line as the form does, less its once-an-order charges', () => {
  const round2 = (n) => Math.round(n * 100) / 100;
  const dealLineOf = vm.runInThisContext(`(function(round2){ ${lift('dealLineOf')} return dealLineOf; })`)(round2);
  assert.deepStrictEqual(dealLineOf({ product_id: 705, method_id: null, prints: [{ loc: 'front', method_id: 805 }], qty: 2, line_total: 136,
    addons: [{ code: 'cutout_ship', kind: 'once', total: 10 }, { code: 'design_setup', kind: 'once', total: 30 }, { code: 'x', kind: 'per_piece', total: 4 }] }),
  { product: 705, methods: [805], qty: 2, value: 96 });
  assert.deepStrictEqual(dealLineOf({ product_id: null, method_id: 9, qty: 10, line_total: 190, addons: [] }),
    { product: null, methods: [9], qty: 10, value: 190 });
});

test('the save works the package price out itself; the owner\'s typed discount stands; agreed quotes keep theirs', () => {
  const at = SERVER.indexOf('/* PACKAGE PRICES (owner, 2026-12-09');
  const save = SERVER.slice(at, SERVER.indexOf('const net = round2(gross - discount);', at));
  /* The wiring only; what the rule does is the test below. Agreed quotes
     keep theirs, and a line priced on a contract is never in a package. */
  assert.match(save, /const agreedQuote = !!\(prior && \(prior\.accepted_at \|\| Number\(prior\.paid_amount \|\| 0\) > 0\)\);/);
  assert.match(save, /if \(!agreedQuote\) \{\s*const p = GRADPKG\.applyPackagePrice\(items\.filter\(\(it\) => !it\.optional && !it\.on_contract\)\.map\(dealLineOf\), packageDeals\(catalog\),/);
  assert.match(save, /discountKind = p\.kind; discountValue = p\.value; discountNote = p\.note; packagePriced = p\.priced;/);
  assert.ok(SERVER.indexOf('on_contract: !!priced.contract') < at, 'each line knows whether its contract priced it before the package price is worked out');
  assert.match(save, /const discount = quoteDiscount\(gross, discountKind, discountValue\);/);
  /* Worked out before the price lock, and no helper's price change. */
  assert.ok(SERVER.indexOf('/* PACKAGE PRICES (owner, 2026-12-09') < SERVER.indexOf('const discountChanged = !packagePriced &&'));
  /* Off while the packages are off; the form gets the save's own matcher. */
  const pf = lift('packagesFor');
  assert.match(pf, /blk\.live === true && !GRADPKG\.validate\(blk\)\.length && catalog && !catalog\.failed/);
  assert.match(SERVER, /var matchDeals = \$\{GRADPKG\.matchDeals\.toString\(\)\};/);
  assert.match(SERVER, /var PKG_DEALS = \$\{JSON\.stringify\(agreed \? \[\] : pkgDeals\)\.replace\(\/<\/g, '\\\\u003c'\)\};/);
});

test('the save\'s rule: package saving, a typed discount, packages off, a set short', () => {
  const snack = LIST.find((p) => p.id === 'snack-table');
  const lines = snack.items.map(([k, q]) => ({ product: prodOf(k).id, methods: [], qty: q, value: PF.FAVORS[k].price * q }));
  const saving = GP.matchDeals(lines, DEALS).saving;
  const none = { kind: 'amt', value: 0, note: '' };
  const filled = { kind: 'amt', value: 99, note: 'Package price: Snack Table (10% off the items)' };
  /* The package price replaces an empty discount, or one the form filled in (the posted figure is never used). */
  assert.deepStrictEqual(GP.applyPackagePrice(lines, DEALS, false, none),
    { kind: 'amt', value: saving, note: 'Package price: Snack Table (10% off the items)', priced: true });
  assert.strictEqual(GP.applyPackagePrice(lines, DEALS, true, filled).value, saving);
  /* A discount the owner typed stands. */
  assert.deepStrictEqual(GP.applyPackagePrice(lines, DEALS, false, { kind: 'pct', value: 5, note: 'Friends' }),
    { kind: 'pct', value: 5, note: 'Friends', priced: false });
  /* A set short: a filled-in package price goes; a typed one stays. */
  const short = lines.slice(1);
  assert.deepStrictEqual(GP.applyPackagePrice(short, DEALS, true, filled), { kind: 'amt', value: 0, note: '', priced: false });
  assert.strictEqual(GP.applyPackagePrice(short, DEALS, false, { kind: 'amt', value: 20, note: 'x' }).value, 20);
  /* Packages off (or the catalogue down): the discount the quote was saved with stands, filled in or not (code review). */
  assert.deepStrictEqual(GP.applyPackagePrice(lines, [], true, filled), { ...filled, priced: false });
  assert.deepStrictEqual(GP.applyPackagePrice(short, [], true, filled), { ...filled, priced: false });
  /* A line priced on a contract is left out by the save (on_contract), so the rest is no package. */
  assert.strictEqual(GP.applyPackagePrice(lines.slice(0, 3), DEALS, true, filled).value, 0);
  /* "No package price on this quote" (owner, 2026-12-12): the package price goes, filled in or not
     yet; a typed discount stands; with packages off it changes nothing. */
  assert.deepStrictEqual(GP.applyPackagePrice(lines, DEALS, true, filled, true), { kind: 'amt', value: 0, note: '', priced: false });
  assert.deepStrictEqual(GP.applyPackagePrice(lines, DEALS, false, none, true), { ...none, priced: false });
  assert.deepStrictEqual(GP.applyPackagePrice(lines, DEALS, false, { kind: 'pct', value: 5, note: 'Friends' }, true),
    { kind: 'pct', value: 5, note: 'Friends', priced: false });
  assert.deepStrictEqual(GP.applyPackagePrice(lines, [], true, filled, true), { ...filled, priced: false });
});

test('the package price switch: kept on the lines, the owner\'s to change, and never from a form that did not show it', () => {
  const at = SERVER.indexOf('/* PACKAGE PRICES (owner, 2026-12-09');
  const save = SERVER.slice(at, SERVER.indexOf('const net = round2(gross - discount);', at));
  assert.match(save, /const mayPrice = !\(saver\.kind === 'staff' && STAFF\.levelOf\(saver, 'quotes\.price'\) !== 'on'\);/);
  assert.match(save, /const priorOff = \(\(basis && Array\.isArray\(basis\.items\)\) \? basis\.items : \[\]\)\.some\(\(it\) => it && it\.no_package === true\);/);
  assert.match(save, /const packageOff = \(agreedQuote \|\| !mayPrice \|\| String\(one\(b\.package_box\) \|\| ''\) !== '1'\)\s*\? priorOff : String\(one\(b\.package_off\) \|\| ''\) === '1';/);
  assert.match(save, /if \(packageOff\) for \(const it of items\) it\.no_package = true;/);
  assert.match(save, /\{ kind: discountKind, value: discountValue, note: discountNote \}, packageOff\);/);
  /* The box: shown only while packages are on, reopens ticked, a helper cannot tick it. */
  const box = SERVER.slice(SERVER.indexOf('<div id="pkghint"'), SERVER.indexOf('No package price on this quote</label>'));
  assert.match(box, /!agreed && pkgDeals\.length \?/);
  assert.match(box, /<input type="hidden" name="package_box" value="1">/);
  assert.match(box, /name="package_off" value="1" \$\{eItems\.some\(\(it\) => it && it\.no_package === true\) \? 'checked' : ''\}/);
  assert.match(box, /canPrice \? '' : ' disabled title="Only the owner can change prices"'/);
});

test('"Add a package" puts the $30 design on only when the quote has no design work yet (owner: once per the whole grad order)', () => {
  const start = SERVER.indexOf('      function addPackage(id){');
  const code = SERVER.slice(start, SERVER.indexOf('      function addLine(){', start));
  /* The rule itself, run: a setup or a commission covers the package's design, a tweak does not. */
  const rule = code.match(/var designed = Array\.prototype\.some\.call\(box\.querySelectorAll\('\.line'\), function\(L\)\{([\s\S]*?)\n        \}\);/);
  assert.ok(rule, 'the design check is in addPackage');
  const covers = new Function('L', rule[1]);
  const line = (tier, saved) => ({ querySelector: () => (tier == null ? null : { value: tier }), dataset: saved == null ? {} : { savedAddons: saved } });
  assert.strictEqual(covers(line('design_setup')), true);
  assert.strictEqual(covers(line('design_commission')), true);
  assert.strictEqual(covers(line('design_tweak')), false, 'a $10 tweak is not the package\'s design');
  assert.strictEqual(covers(line('')), false);
  assert.strictEqual(covers(line(null, 'rush,design_setup')), true, 'a saved design not yet drawn into its dropdown counts');
  assert.strictEqual(covers(line(null, 'design_tweak')), false);
  assert.strictEqual(covers(line(null, 'design_setups')), false);
  assert.match(code, /if \(ln\.design && !designed\) L\.dataset\.savedAddons = ln\.design;/);
  assert.ok(code.indexOf('var designed') < code.indexOf('pk.lines.forEach'), 'read before the package\'s own lines are added');
});

/* The form's own code, lifted out of the page and run against a stand-in
   page: it fills the discount in, follows the lines, and leaves a typed one. */
test('the form fills the package price into the discount, follows the lines, and leaves a typed discount alone', () => {
  const start = SERVER.indexOf('      function pkgSync(info){');
  const end = SERVER.indexOf('      /* ADD A PACKAGE:');
  const code = SERVER.slice(start, end);
  assert.doesNotMatch(code, /\$\{|`|\\/, 'plain text inside the page template');
  const fields = {};
  const el = (name, value = '') => (fields[name] = { value, listeners: {}, addEventListener(t, f) { this.listeners[t] = f; } });
  el('discount_kind', 'amt'); el('discount_value'); el('discount_note'); el('discount_auto');
  const hint = { style: {}, textContent: '' };
  const document = { querySelector: (q) => fields[q.match(/\[name=(\w+)\]/)[1]], getElementById: () => hint };
  const ctx = { document, PKG_DEALS: DEALS, matchDeals: GP.matchDeals, m2: (n) => '$' + n.toFixed(2), console };
  vm.runInNewContext(code + '; this.pkgSync = pkgSync;', ctx);
  const snack = LIST.find((p) => p.id === 'snack-table');
  const info = snack.items.map(([k, q], i) => ({ isOpt: false, qty: q, lt: PF.FAVORS[k].price * q + (i === 0 ? 40 : 0),
    prod: prodOf(k), prints: [], L: { querySelector: () => null },
    r: { addonLines: i === 0 ? [{ code: 'cutout_ship', kind: 'once', total: 10 }, { code: 'design_setup', kind: 'once', total: 30 }] : [] } }));
  const priced = GP.priceAll([snack], env)[0];
  ctx.pkgSync(info);
  assert.strictEqual(fields.discount_value.value, priced.saving.toFixed(2));
  assert.strictEqual(fields.discount_note.value, 'Package price: Snack Table (10% off the items)');
  assert.strictEqual(fields.discount_auto.value, 'package');
  /* A line priced on a contract is its own deal (code review): without it,
     no package. A contract picked that prices no line changes nothing. */
  ctx.pkgSync(info.map((x, i) => (i === 2 ? { ...x, r: { ...x.r, contract: true } } : x)));
  assert.strictEqual(fields.discount_value.value, '');
  assert.strictEqual(fields.discount_auto.value, '');
  ctx.pkgSync(info.map((x) => ({ ...x, r: { ...x.r, contract: false } })));
  assert.strictEqual(fields.discount_value.value, priced.saving.toFixed(2), 'and comes back when no line is on the contract');
  /* An optional line is not in the job. */
  ctx.pkgSync(info.map((x, i) => (i === 1 ? { ...x, isOpt: true } : x)));
  assert.strictEqual(fields.discount_value.value, '');
  assert.strictEqual(fields.discount_auto.value, '');
  /* Back again, then the owner types her own: it stands, and the hint says what the package would be. */
  ctx.pkgSync(info);
  fields.discount_value.listeners.input();
  fields.discount_value.value = '50';
  ctx.pkgSync(info);
  assert.strictEqual(fields.discount_value.value, '50');
  assert.strictEqual(fields.discount_auto.value, '');
  assert.match(hint.textContent, /The discount typed here is used instead/);
  /* "No package price on this quote": the filled-in package price goes, and stays gone; unticked, it comes back. */
  fields.discount_value.value = '';
  ctx.pkgSync(info);
  assert.strictEqual(fields.discount_auto.value, 'package');
  fields.package_off = { checked: true };
  ctx.pkgSync(info);
  assert.strictEqual(fields.discount_value.value, '');
  assert.strictEqual(fields.discount_note.value, '');
  assert.strictEqual(fields.discount_auto.value, '');
  assert.match(hint.textContent, /no package price, it is switched off for this quote/);
  ctx.pkgSync(info);
  assert.strictEqual(fields.discount_value.value, '');
  /* A typed discount with the box ticked stands. */
  fields.discount_value.value = '25';
  ctx.pkgSync(info);
  assert.strictEqual(fields.discount_value.value, '25');
  fields.discount_value.value = '';
  fields.package_off.checked = false;
  ctx.pkgSync(info);
  assert.strictEqual(fields.discount_value.value, priced.saving.toFixed(2));
});

/* Found by the browser run (run-pkgquote.cjs, 2026-12-12), pinned here
   because CI does not drive a browser. */
test('the package picker is bound by a listener the form\'s onchange = calc cannot replace', () => {
  const tag = SERVER.match(/<select id="addpkg"[^>]*>/);
  assert.ok(tag, 'the picker is on the form');
  assert.doesNotMatch(tag[0], /onchange=/, 'the form sets onchange = calc on every select, which replaced this');
  assert.match(SERVER, /document\.querySelectorAll\('#qf input, #qf select'\)\.forEach\(function\(el\)\{\s*if \(el\.type === 'file'\) return;\s*el\.oninput = calc; el\.onchange = calc;/,
    'if this binding changes, the picker may not need a listener: check before changing it');
  assert.match(SERVER, /var ap = document\.getElementById\('addpkg'\);\s*if \(ap\) ap\.addEventListener\('change', function\(\)\{ var id = ap\.value; ap\.value = ''; if \(id\) addPackage\(id\); \}\);/);
  assert.match(tag[0], /max-width:calc\(100% - 8px\)/, 'never wider than a phone');
  assert.match(SERVER, /<select name="contract" id="contractpick" style="width:auto;max-width:100%;/, 'a long contract name made the whole form zoom out on a phone');
});

test('no back or sleeve print is suggested on an all-in item: its price includes the printing', () => {
  assert.match(SERVER, /if \(ALL_IN\[String\(x\.prod\.id\)\]\) return;\s*var locs = x\.prints\.map\(function\(p\)\{ return p\.loc; \}\);/);
});
