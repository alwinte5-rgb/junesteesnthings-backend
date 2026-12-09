'use strict';

/* Party favors on the quote form (owner, 2026-12-08: "Use the numbers you
 * have for the other items"): photo magnets, the photo sticker sheet, water
 * bottle labels, gable favor boxes and can koozies, sold as sets.
 *
 * What must hold:
 *   - each set sells at the owner's approved price, and that price is the
 *     cost x2 the math was shown on (no lower);
 *   - the add script writes exactly that price, one band at any quantity;
 *   - the four Signs365 favors carry the order's one $10 Signs365 delivery,
 *     the koozies (made from stock in the shop) do not;
 *   - a shop product is never taken for a sized sign, though "Photo Magnets"
 *     reads like a custom magnet by name;
 *   - a package holding favors is priced by the quote form's own engine,
 *     with the delivery once.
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
const QS = require('../tools/lib/quote-signs');
const { favorCalc } = require('../tools/add-party-favors');

const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
/* server.js builds it from the favor list; build it the same way, from its own text. */
const SIGNS365_FREIGHT_RE = new Function('PARTYFAVORS', 'return ' + SERVER.match(/const SIGNS365_FREIGHT_RE = (new RegExp\([\s\S]*?'i'\));/)[1])(PF);

test('each set sells at the owner\'s approved price, worked from cost x2', () => {
  const approved = { photo_magnets: 31, sticker_sheet: 22, bottle_labels: 45, gable_boxes: 39, koozies: 51 };
  assert.deepStrictEqual(Object.keys(PF.FAVORS).filter((k) => !PF.FAVORS[k].library).sort(), Object.keys(approved).sort());
  for (const key of Object.keys(approved)) assert.strictEqual(PF.isApproved(key), true, key);
  const costs = { photo_magnets: 15.05, sticker_sheet: 10.82, bottle_labels: 22.46, gable_boxes: 19.13, koozies: 25.04 };
  for (const [key, price] of Object.entries(approved)) {
    assert.strictEqual(PF.FAVORS[key].price, price, `${key} sells at $${price}`);
    assert.strictEqual(PF.costOf(key), costs[key], `${key} costs $${costs[key]} a set`);
    assert.strictEqual(PF.ruleOf(key), price, `${key}: cost x2 rounded up to the dollar is the price`);
  }
  /* The mixed rule (owner, 2026-12-08): magnets and stickers designed as a
     sheet, the rest repeat one design. */
  assert.deepStrictEqual(Object.keys(PF.FAVORS).filter((k) => PF.FAVORS[k].design === 'sheet').sort(), ['photo_magnets', 'sticker_sheet']);
});

test('the add script writes one band at the set price, for any quantity', () => {
  for (const [key, f] of Object.entries(PF.FAVORS)) {
    const c = favorCalc(key);
    assert.strictEqual(c.type, 'fixed');
    assert.deepStrictEqual(c.values, { front: { 1000: { price: f.price.toFixed(2) } } });
    /* The stole's pattern: the quote form puts an "All-in" price list on the line by itself. */
    assert.match(f.method, /^All-in — /);
  }
});

test('the Signs365 favors carry the order\'s one Signs365 delivery; the koozies do not', () => {
  for (const [key, f] of Object.entries(PF.FAVORS)) {
    assert.strictEqual(SIGNS365_FREIGHT_RE.test(f.method), f.signs365, `${key}: ${f.method}`);
  }
  /* Nothing that was already on it moved. */
  for (const t of ['Big Head Cutout — 18in, singles', 'Vinyl Banner — 3ft x 6ft, 13oz single-sided']) assert.ok(SIGNS365_FREIGHT_RE.test(t), t);
  for (const t of ['All-in — Graduation Stole', 'DTF Printing', 'Full Body Cutout — single-sided']) assert.ok(!SIGNS365_FREIGHT_RE.test(t), t);
});

test('a shop product is never a sized sign, though "Photo Magnets" reads like one', () => {
  /* By name alone the magnets ARE a custom magnet: that is why the rule is needed. */
  assert.strictEqual(QS.signKindOf(PF.FAVORS.photo_magnets.product), 'custom_magnet');
  const sized = SERVER.match(/function sizedKindOf\(prod\) \{[\s\S]*?\n\}/)[0];
  assert.match(sized, /if \(prod\.supplier === 'shop'\) return null;/, 'the save and the sizer skip shop products');
  assert.match(SERVER, /function isSignProduct\(prod\)\{ return !!\(prod && prod\.supplier !== 'shop' && SIGN_RE\.test/, 'the form skips them too');
});

/* The quote form's own engine, lifted out of server.js the way the other
   pricing tests do it. */
const src = SERVER.match(/function quotePricingSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/);
const W = vm.runInThisContext('(function(){' + src[1] + ';return {priceLine:priceLine};})()');
const SHIP = { code: 'cutout_ship', label: 'Supplier delivery to our shop', appliesTo: SIGNS365_FREIGHT_RE,
  kind: 'once', rate: 10, orderShared: true, auto: 'method' };
const addonsFor = (title) => [SHIP].filter((a) => a.appliesTo.test(String(title || '')));

test('a package holding favors is priced by the quote form\'s engine, the delivery once', () => {
  const ladder = (o) => ({ front: Object.entries(o).map(([q, p]) => ({ min_qty: Number(q), price: p })) });
  const keys = Object.keys(PF.FAVORS);
  const catalog = {
    products: keys.map((k, i) => ({ id: 700 + i, name: PF.FAVORS[k].product, price: 0, supplier: 'shop', printing_ids: [800 + i] })),
    methods: keys.map((k, i) => ({ id: 800 + i, title: PF.FAVORS[k].method, active: 1, use_for_quoting: 1,
      positions: ladder({ 1000: PF.FAVORS[k].price.toFixed(2) }) })),
  };
  const env = { catalog, priceLine: W.priceLine, addonsFor, blankTiers: [] };
  const [p] = GP.priceAll([{ id: 'favors', name: 'Favors', group: 'Party', blurb: 'Test.',
    items: [['photo_magnets', 1], ['sticker_sheet', 2], ['bottle_wraps', 1], ['gable_boxes', 1], ['koozies', 3]] }], env);
  assert.strictEqual(p.complete, true, JSON.stringify(p.lines.filter((l) => !l.ok)));
  const totals = p.lines.map((l) => l.total);
  assert.deepStrictEqual(totals, [41, 44, 45, 39, 153]);   // magnets carry the $10 delivery; nobody else pays it again
  assert.strictEqual(p.total, 322);
  assert.match(p.lines[0].note, /Supplier delivery to our shop \$10\.00, once an order/);
  assert.strictEqual(p.lines[0].text, '1 set of 6 photo magnets');
  assert.strictEqual(p.lines[4].text, '3 sets of 6 can koozies');
});

test('one Signs365 delivery an order, whether a sign or a cutout/favor comes first (owner: one delivery charge an order)', () => {
  /* The package engine and the quote form share the rule, and the same list of codes. */
  assert.match(SERVER, /const S365_SHIP_CODES = \['cutout_ship', 'cutout_ship_sat', 'cutout_ship_large'\];/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'grad-packages.js'), 'utf8'),
    /const S365_SHIP = \['cutout_ship', 'cutout_ship_sat', 'cutout_ship_large'\];/);
  /* The save: a sign skips the freight once a delivery add-on is billed, and claims it for the add-ons. */
  assert.match(SERVER, /q, !signFreightTaken && !\(shareS365 && \(freightUpgraded \|\| S365_SHIP_CODES\.some\(\(c\) => orderSharedSeen\.has\(c\)\)\)\)/);
  /* An accepted or paid quote keeps the delivery it was agreed at. */
  assert.match(SERVER, /const shareS365 = agreedItems === null;/);
  assert.match(SERVER, /var SHARE_S365 = \$\{agreed \? 'false' : 'true'\};/);
  assert.match(SERVER, /if \(r\.freight && !r\.oversized && !optional\) \{ signFreightTaken = true; if \(shareS365\) orderSharedSeen\.add\('cutout_ship'\); \}/);
  assert.match(SERVER, /orderSharedSeen\.add\(a\.code\); if \(shareS365 && S365_SHIP_CODES\.includes\(a\.code\)\) signFreightTaken = true;/);
  /* The form's preview does the same. */
  assert.match(SERVER, /signSizer\(L, signKind, !signFreightTaken && !\(SHARE_S365 && \(freightUpgraded \|\| S365_SHIP\.some\(/);
  assert.match(SERVER, /if \(SHARE_S365 && S365_SHIP\.indexOf\(a\.code\) !== -1\) signFreightTaken = true;/);

  /* A package: a yard sign and photo magnets pay $10 once, in either order. */
  const ladder = (o) => ({ front: Object.entries(o).map(([q, p]) => ({ min_qty: Number(q), price: p })) });
  const f = PF.FAVORS.photo_magnets;
  const catalog = { products: [{ id: 700, name: f.product, price: 0, supplier: 'shop', printing_ids: [800] }],
    methods: [{ id: 800, title: f.method, active: 1, use_for_quoting: 1, positions: ladder({ 1000: '31.00' }) }] };
  const env = { catalog, priceLine: W.priceLine, addonsFor, blankTiers: [] };
  const price = (items) => GP.priceAll([{ id: 't', name: 'T', group: 'Party', blurb: 'Test.', items }], env)[0];
  const signFirst = price([['yard_sign', 1], ['photo_magnets', 1]]);
  const favorFirst = price([['photo_magnets', 1], ['yard_sign', 1]]);
  assert.strictEqual(signFirst.total, 25 + 2.5 + 10 + 31, 'sign first: the sign carries the $10, the magnets do not');
  assert.strictEqual(favorFirst.total, 31 + 10 + 25 + 2.5, 'magnets first: they carry it, the sign does not');
  assert.strictEqual(signFirst.lines[1].total, 31);
  assert.strictEqual(favorFirst.lines[1].total, 27.5);
});

/* THE TEMPLATE LIBRARY (owner, 2026-12-09: "Lets just add all them all and
   set them up in packages"; "Both": printed only, and filled). */

/* The prices shown to the owner on 2026-12-09, worked by the rule. A change
   to any cost line moves one of these, and has to be shown to her again. */
const LIBRARY_PRICES = {"candy_bar":13,"candy_bar_filled":47,"wafer_bar":16,"wafer_bar_filled":48,"rice_krispies":16,"rice_krispies_filled":31,"honey_bun":27,"honey_bun_filled":49,"toaster_pastry":27,"toaster_pastry_filled":47,"hot_cocoa":19,"hot_cocoa_filled":34,"popcorn":27,"popcorn_filled":45,"cookies":20,"cookies_filled":41,"fruit_chews":13,"fruit_chews_filled":49,"rainbow_candy":14,"rainbow_candy_filled":48,"chocolate_candy":14,"chocolate_candy_filled":50,"pb_cups":12,"pb_cups_filled":41,"taffy":13,"taffy_filled":29,"sour_candy":23,"sour_candy_filled":63,"juice_box":14,"juice_box_filled":33,"soda_can":16,"soda_can_filled":38,"chip_can":14,"chip_can_filled":39,"party_cups":26,"party_cups_filled":33,"plate_centers":30,"plate_centers_filled":37,"juice_pouch":13,"juice_pouch_filled":25,"sports_drink":17,"sports_drink_filled":36,"applesauce":19,"applesauce_filled":32,"fruit_snacks":13,"fruit_snacks_filled":21,"bubble_tape":12,"bubble_tape_filled":53,"ring_pop":8,"ring_pop_filled":27,"bubbles":11,"bubbles_filled":28,"spray_string":17,"spray_string_filled":58,"jump_rope":12,"jump_rope_filled":53,"chip_bags":47,"chip_bags_filled":66,"snack_bags":38,"snack_bags_filled":56,"mini_candy_bags":22,"mini_candy_bags_filled":36,"crayon_boxes":24,"crayon_boxes_filled":34,"cereal_boxes":30,"cereal_boxes_filled":51,"coloring_bags":17,"coloring_bags_filled":50,"treat_toppers":14,"treat_toppers_filled":34,"gift_bags":8,"gift_bags_filled":25,"game_invites":38,"game_invites_filled":63,"charger_centers":25,"charger_centers_filled":66,"party_fans":37,"card_invites":15,"gift_card_invites":14};

test('every template favor is a set of 12, printed only and filled, priced by the rule', () => {
  assert.deepStrictEqual([...PF.LIBRARY_KEYS].sort(), Object.keys(LIBRARY_PRICES).sort());
  for (const key of Object.keys(PF.LIBRARY)) {
    const only = PF.FAVORS[key];
    assert.ok(only && only.filled === false, `${key}: printed only`);
    const filled = PF.FAVORS[key + '_filled'];
    if (PF.LIBRARY[key][5]) {
      assert.ok(filled && filled.filled === true, `${key}: filled`);
      assert.ok(PF.costOf(key + '_filled') > PF.costOf(key), `${key}: filling costs more`);
      /* The filled set is the printed set plus the treats and the minutes to fill. */
      assert.deepStrictEqual(filled.cost.slice(0, only.cost.length), only.cost);
    } else assert.strictEqual(filled, undefined, `${key} has nothing to fill`);
  }
  for (const key of PF.LIBRARY_KEYS) {
    const f = PF.FAVORS[key];
    assert.strictEqual(f.pieces, 12);
    assert.strictEqual(f.price, LIBRARY_PRICES[key], `${key} at $${LIBRARY_PRICES[key]}`);
    assert.strictEqual(f.price, PF.ruleOf(key), `${key}: cost x2 rounded up to the dollar`);
    assert.ok(f.price >= PF.costOf(key) * 2, `${key}: never under x2`);
    assert.match(f.method, /^All-in — .+, set of 12(, filled)?$/);
    assert.ok(f.product.length <= 100 && f.method.length <= 100, `${key}: names fit their columns`);
    for (const [label, amount] of f.cost) assert.ok(typeof label === 'string' && label && Number.isFinite(amount) && amount >= 0, `${key}: ${label}`);
  }
  /* Product and price-list names are unique: the add script finds rows by them. */
  const all = Object.values(PF.FAVORS);
  assert.strictEqual(new Set(all.map((f) => f.product.toLowerCase())).size, all.length);
  assert.strictEqual(new Set(all.map((f) => f.method.toLowerCase())).size, all.length);
});

test('the print math: a 24 x 36 Signs365 print, the 16pt card yields on file, the cheaper paper', () => {
  assert.strictEqual(PF.fit(24, 36, 5, 5.62), 28, 'candy bar wrappers: 4 across x 7 down, turned, with 1/8 in between');
  assert.strictEqual(PF.fit(24, 36, 11, 8.5), 8, 'letter-size sheets: 8 to a 24 x 36');
  assert.strictEqual(PF.fit(24, 36, 40, 2), 0, 'longer than the print either way');
  /* HDPE is $1.50 a sq ft: $9 a 24 x 36, $1.125 a chip bag. */
  assert.strictEqual(PF.piece('hdpe', 11, 8.5).each, 9 / 8);
  assert.ok(Math.abs(PF.piece('vinyl', 11, 8.5).each - 6 * 2.49 / 8) < 1e-9);
  /* 16pt card by the on-file yields: 5 letter-size pieces, 21 4x6, 56 credit cards a $2 sheet. */
  assert.strictEqual(PF.cardYield(8.5, 11), 5);
  assert.strictEqual(PF.cardYield(4, 6), 21);
  assert.strictEqual(PF.cardYield(3.25, 2.25), 56);
  assert.strictEqual(PF.cardYield(30, 30), 0);
  assert.throws(() => PF.piece('card', 30, 30), /no 16pt card size holds/);
  /* Owner: "Price both, test first", the cheaper is used: HDPE until her test sheet says otherwise. */
  assert.strictEqual(PF.WRAPPER_PAPER, 'hdpe');
  assert.ok(PF.MATERIALS.hdpe.sqft < PF.MATERIALS.poster.sqft);
});

test('no template favor is written until the owner approves its price', () => {
  for (const key of PF.LIBRARY_KEYS) assert.strictEqual(PF.isApproved(key), false, key);
  const script = fs.readFileSync(path.join(__dirname, '..', 'tools', 'add-party-favors.js'), 'utf8');
  assert.match(script, /const WRITE = Object\.fromEntries\(Object\.entries\(PF\.FAVORS\)\.filter\(\(\[key\]\) => PF\.isApproved\(key\)\)\);/);
  assert.match(script, /const plan = Object\.entries\(WRITE\)\.map/);
  assert.doesNotMatch(script.replace(/const WRITE[^\n]*\n|const waiting[^\n]*\n/g, ''), /Object\.entries\(PF\.FAVORS\)/, 'every other loop reads WRITE');
});

test('every template favor carries the order\'s one Signs365 delivery; nothing else moved', () => {
  for (const key of PF.LIBRARY_KEYS) assert.ok(SIGNS365_FREIGHT_RE.test(PF.FAVORS[key].method), `${key}: ${PF.FAVORS[key].method}`);
  assert.ok(!SIGNS365_FREIGHT_RE.test(PF.FAVORS.koozies.method));
  assert.ok(!SIGNS365_FREIGHT_RE.test('All-in — Can Koozies, set of 6, filled'));
  /* The browser rebuilds it from its source with the "i" flag (server.js ADDONS appliesTo.source). */
  const again = new RegExp(SIGNS365_FREIGHT_RE.source, 'i');
  for (const key of PF.LIBRARY_KEYS) assert.ok(again.test(PF.FAVORS[key].method), key);
  assert.ok(again.test('Big Head Cutout — 18in, singles'));
});

test('no template favor is mistaken for a garment, a rushable item or a sign by its name', () => {
  const rush = require('../tools/lib/rush');
  const garment = vm.runInThisContext(SERVER.match(/const SCREEN_METHOD_RE = (\/.*\/i);/)[1]);
  const supplier = vm.runInThisContext(SERVER.match(/const SUPPLIER_PRODUCT_RE = (\/.*\/i);/)[1]);
  for (const key of PF.LIBRARY_KEYS) {
    const f = PF.FAVORS[key];
    assert.ok(!rush.RUSHABLE.test(f.method), `${key} is not rushable (owner's call, as the five)`);
    assert.ok(!garment.test(f.method) && !/\bdtf\b|embroider/i.test(f.method), `${key} is not garment printing`);
    assert.ok(!supplier.test(f.product), `${key} is not a Signs365 product by name`);
  }
});
