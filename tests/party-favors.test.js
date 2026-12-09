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
const SIGNS365_FREIGHT_RE = vm.runInThisContext(SERVER.match(/const SIGNS365_FREIGHT_RE = (\/.*\/i);/)[1]);

test('each set sells at the owner\'s approved price, worked from cost x2', () => {
  const approved = { photo_magnets: 31, sticker_sheet: 22, bottle_labels: 45, gable_boxes: 39, koozies: 51 };
  assert.deepStrictEqual(Object.keys(PF.FAVORS).sort(), Object.keys(approved).sort());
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
