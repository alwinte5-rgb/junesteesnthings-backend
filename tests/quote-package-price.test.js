'use strict';

/* Packages on the quote form, and the favors' design charge (owner,
 * 2026-12-09: "go with $30 once per order. what if they order seperately?
 * The quote form doesn't know about the package discount. they should auto
 * calculate or allow a package to be added").
 *
 * What must hold:
 *   - every favor carries one $30 design charge an order, however many sets
 *     or kinds, on its own row; nothing that is not a favor carries it;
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
const FAVOR_RE = regexFrom('FAVOR_METHOD_RE');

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
const FDESIGN = { code: 'favor_design', label: 'Design — party favors', appliesTo: FAVOR_RE, kind: 'once', rate: 30, orderShared: true, auto: 'method' };
const addonsFor = (t) => [SHIP, FDESIGN].filter((a) => a.appliesTo.test(String(t || '')));
const DESIGN = { code: 'design_setup', label: 'Design — setup', kind: 'once', rate: 30 };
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

test('every favor, and nothing else, carries the order\'s one $30 design charge, on its own row', () => {
  const def = SERVER.match(/\{ code: 'favor_design', label: 'Design — party favors', appliesTo: FAVOR_METHOD_RE,\s*kind: 'once', rate: (\d+), orderShared: true, auto: 'method',/);
  assert.ok(def, 'favor_design: once an order, attached by the favor itself');
  const setup = SERVER.match(/\{ code: 'design_setup', label: 'Design — setup', appliesTo: ANY_METHOD_RE,\s*kind: 'once', rate: (\d+),/);
  assert.strictEqual(def[1], '30', 'owner, 2026-12-09: "$30 once per order"');
  assert.strictEqual(def[1], setup[1], 'the same $30 as a design setup');
  const block = SERVER.slice(SERVER.indexOf("{ code: 'favor_design'"), SERVER.indexOf("{ code: 'favor_design'") + 400);
  assert.doesNotMatch(block.split('note:')[0], /inItemPrice/, 'design work keeps its own row');
  for (const k of KEYS) assert.ok(FAVOR_RE.test(PF.FAVORS[k].method), k);
  for (const t of ['All-in — Graduation Stole', 'All-in — Mug 11.8 oz (printing included)', 'DTF Printing', 'Big Head Cutout — 12in, singles',
    'All-in — Candy Bar', 'All-in — Chip Bags']) assert.ok(!FAVOR_RE.test(t), t);
  /* Two kinds of favor, three sets: one $30, on the first line. */
  const priced = GP.priceAll([{ id: 't', name: 'T', group: 'G', blurb: 'B', items: [['candy_bar_filled', 2], ['chip_bags', 1]] }], env)[0];
  assert.strictEqual(priced.complete, true);
  assert.match(priced.lines[0].note, /Design — party favors \$30\.00/);
  assert.strictEqual(priced.lines[1].note, '');
  assert.strictEqual(priced.lines.length, 2, 'a favor package takes no second design');
  assert.strictEqual(priced.total, 2 * PF.FAVORS.candy_bar_filled.price + PF.FAVORS.chip_bags.price + 10 + 30);
});

test('a charge billed once an order is billed once on save, as the form shows it (2026-09-23 to 2026-12-09 it was not)', () => {
  assert.match(SERVER, /if \(!a \|\| !ORDER_SHARED_CODES\.includes\(a\.code\)\) continue;\s*if \(orderSharedSeen\.has\(a\.code\)\) lineAddons\.splice\(k, 1\);/);
  assert.doesNotMatch(SERVER, /if \(!a \|\| !a\.orderShared\) continue;/, 'the copied add-ons carry no flag');
  const codes = vm.runInThisContext(`(function(ADDONS){ ${SERVER.match(/const ORDER_SHARED_CODES = [^\n]+/)[0]} return ORDER_SHARED_CODES; })`)(
    [{ code: 'cutout_ship', orderShared: true }, { code: 'favor_design', orderShared: true }, { code: 'screens' }]);
  assert.deepStrictEqual(codes, ['cutout_ship', 'favor_design']);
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
  assert.deepStrictEqual(party.lines[3], { p: 'cut:9', qty: 10, name: GP.itemText('paddle_fans', 10) });
  assert.ok(!party.lines.some((l) => l.design), 'favors bring their own design');
  assert.strictEqual(party.pct, 10);
  /* No tees, hoodies or buttons in this catalogue: those packages are not offered. */
  assert.ok(!pick.some((p) => p.id === 'thats-my-grad'));
  /* A package with no favor puts a design setup on its first line, and a sign carries its size. */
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
    addons: [{ code: 'cutout_ship', kind: 'once', total: 10 }, { code: 'favor_design', kind: 'once', total: 30 }, { code: 'x', kind: 'per_piece', total: 4 }] }),
  { product: 705, methods: [805], qty: 2, value: 96 });
  assert.deepStrictEqual(dealLineOf({ product_id: null, method_id: 9, qty: 10, line_total: 190, addons: [] }),
    { product: null, methods: [9], qty: 10, value: 190 });
});

test('the save works the package price out itself; the owner\'s typed discount stands; agreed quotes keep theirs', () => {
  const at = SERVER.indexOf('/* PACKAGE PRICES (owner, 2026-12-09');
  const save = SERVER.slice(at, SERVER.indexOf('const net = round2(gross - discount);', at));
  /* The wiring only; what the rule does is the test below. Agreed quotes
     keep theirs, and a line priced on a contract is never in a package. */
  assert.match(save, /if \(!\(prior && \(prior\.accepted_at \|\| Number\(prior\.paid_amount \|\| 0\) > 0\)\)\) \{\s*const p = GRADPKG\.applyPackagePrice\(items\.filter\(\(it\) => !it\.optional && !it\.on_contract\)\.map\(dealLineOf\), packageDeals\(catalog\),/);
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
    r: { addonLines: i === 0 ? [{ code: 'cutout_ship', kind: 'once', total: 10 }, { code: 'favor_design', kind: 'once', total: 30 }] : [] } }));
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
