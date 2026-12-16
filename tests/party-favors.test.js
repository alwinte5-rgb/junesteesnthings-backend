'use strict';

/* Party favors on the quote form (owner, 2026-12-08: "Use the numbers you
 * have for the other items"): photo magnets, the photo sticker sheet, water
 * bottle labels, gable favor boxes and can koozies, sold as sets.
 *
 * What must hold:
 *   - each set sells at the owner's approved price, the cost x2 the math was
 *     shown on (no lower), plus the $8 design inside every set (owner,
 *     2026-12-12: "add a small fee inside the party favors"), and a template
 *     library set $5 less (owner, 2026-12-15: "we can lower the prices by 5");
 *   - the quote form keeps them in a section of their own, out of "All
 *     categories" (owner, 2026-12-15: "I dont want to flood the quote form");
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

test('each set sells at the owner\'s approved price, worked from cost x2, with the $8 design inside', () => {
  /* Owner, 2026-12-12: "$8 a set", flat, on every favor. */
  assert.strictEqual(PF.DESIGN_FEE, 8);
  const approved = { photo_magnets: 31, sticker_sheet: 22, bottle_labels: 45, gable_boxes: 39, koozies: 51 };
  assert.deepStrictEqual(Object.keys(PF.FAVORS).filter((k) => !PF.FAVORS[k].library).sort(), Object.keys(approved).sort());
  for (const key of Object.keys(approved)) assert.strictEqual(PF.isApproved(key), true, key);
  const costs = { photo_magnets: 15.05, sticker_sheet: 10.82, bottle_labels: 22.46, gable_boxes: 19.13, koozies: 25.04 };
  for (const [key, base] of Object.entries(approved)) {
    assert.strictEqual(PF.FAVORS[key].base, base, `${key}: approved at $${base}`);
    assert.strictEqual(PF.FAVORS[key].price, base + 8, `${key} sells at $${base + 8}, its design inside`);
    assert.strictEqual(PF.costOf(key), costs[key], `${key} costs $${costs[key]} a set`);
    assert.strictEqual(PF.ruleOf(key), base, `${key}: cost x2 rounded up to the dollar is the approved base`);
  }
  /* Every favor: the design is in the price, never doubled, and only a library
     set carries the $5 off (owner, 2026-12-15: the first five stay as they are). */
  assert.strictEqual(PF.LIBRARY_OFF, 5);
  for (const [key, f] of Object.entries(PF.FAVORS)) assert.strictEqual(f.price, f.base + PF.DESIGN_FEE - (f.library ? 5 : 0), key);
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
  assert.deepStrictEqual(totals, [49, 60, 53, 47, 177]);   // magnets carry the $10 delivery; nobody else pays it again
  assert.strictEqual(p.total, 386, 'favors only: each set\'s design is in its price, no $30');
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
    methods: [{ id: 800, title: f.method, active: 1, use_for_quoting: 1, positions: ladder({ 1000: f.price.toFixed(2) }) }] };
  /* The sign is not a favor, so the package takes one $30 design setup (owner, 2026-12-12). */
  const env = { catalog, priceLine: W.priceLine, addonsFor, blankTiers: [], design: { label: 'Setup fee', rate: 30 } };
  const price = (items) => GP.priceAll([{ id: 't', name: 'T', group: 'Party', blurb: 'Test.', items }], env)[0];
  const signFirst = price([['yard_sign', 1], ['photo_magnets', 1]]);
  const favorFirst = price([['photo_magnets', 1], ['yard_sign', 1]]);
  assert.strictEqual(signFirst.total, 25 + 2.5 + 10 + 39 + 30, 'sign first: the sign carries the $10, the magnets do not');
  assert.strictEqual(favorFirst.total, 39 + 10 + 25 + 2.5 + 30, 'magnets first: they carry it, the sign does not');
  assert.strictEqual(signFirst.lines[1].total, 39);
  assert.strictEqual(favorFirst.lines[1].total, 27.5);
});

/* THE TEMPLATE LIBRARY (owner, 2026-12-09: "Lets just add all them all and
   set them up in packages"; "Both": printed only, and filled). */

/* The prices shown to the owner on 2026-12-09, worked by the rule (the cups
   added 2026-12-12 at 2.75 in, "Lets do 2.75", and the adult party rows the
   same day): each set's BASE, which sells with the $8 design on top and $5
   off (owner, 2026-12-15), so $3 over the figure here.
   A change to any cost line moves one of these, and has to be shown to her
   again. */
const LIBRARY_PRICES = {"candy_bar":14,"candy_bar_filled":48,"wafer_bar":17,"wafer_bar_filled":50,"rice_krispies":17,"rice_krispies_filled":33,"honey_bun":26,"honey_bun_filled":48,"toaster_pastry":26,"toaster_pastry_filled":47,"hot_cocoa":20,"hot_cocoa_filled":35,"popcorn":26,"popcorn_filled":44,"cookies":23,"cookies_filled":44,"fruit_chews":14,"fruit_chews_filled":51,"rainbow_candy":17,"rainbow_candy_filled":52,"chocolate_candy":17,"chocolate_candy_filled":54,"pb_cups":14,"pb_cups_filled":43,"taffy":14,"taffy_filled":30,"sour_candy":23,"sour_candy_filled":63,"juice_box":17,"juice_box_filled":36,"soda_can":20,"soda_can_filled":42,"chip_can":14,"chip_can_filled":39,"party_cups":28,"party_cups_filled":36,"plate_centers":33,"plate_centers_filled":41,"juice_pouch":15,"juice_pouch_filled":27,"sports_drink":20,"sports_drink_filled":40,"applesauce":25,"applesauce_filled":38,"fruit_snacks":15,"fruit_snacks_filled":24,"bubble_tape":15,"bubble_tape_filled":56,"ring_pop":10,"ring_pop_filled":29,"bubbles":15,"bubbles_filled":32,"spray_string":20,"spray_string_filled":61,"jump_rope":15,"jump_rope_filled":56,"chip_bags":47,"chip_bags_filled":66,"snack_bags":38,"snack_bags_filled":56,"mini_candy_bags":24,"mini_candy_bags_filled":39,"crayon_boxes":24,"crayon_boxes_filled":34,"cereal_boxes":32,"cereal_boxes_filled":53,"coloring_bags":20,"coloring_bags_filled":53,"treat_toppers":16,"treat_toppers_filled":35,"gift_bags":9,"gift_bags_filled":26,"game_invites":42,"game_invites_filled":68,"charger_centers":27,"charger_centers_filled":68,"party_fans":40,"card_invites":18,"gift_card_invites":18,"plastic_cups":10,"plastic_cups_filled":17,"foam_cups":10,"foam_cups_filled":16,"shot_glasses":10,"shot_glasses_filled":18,"mini_liquor":10,"liquor_bottle":8,"stickers":22,"party_bucket":7,"party_bucket_filled":27};

test('every template favor is a set (12 unless its row says), printed only and filled, priced by the rule', () => {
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
    const n = (PF.LIBRARY[f.library][7] || {}).n || 12;
    assert.strictEqual(f.pieces, n, key);
    assert.strictEqual(f.base, LIBRARY_PRICES[key], `${key} at $${LIBRARY_PRICES[key]}`);
    assert.strictEqual(f.base, PF.ruleOf(key), `${key}: cost x2 rounded up to the dollar`);
    assert.strictEqual(f.price, LIBRARY_PRICES[key] + 3, `${key}: sells with its design inside, $5 off`);
    assert.ok(f.price >= PF.costOf(key) * 2, `${key}: never under x2, the $5 off included`);
    assert.match(f.method, n === 1 ? /^All-in — .+, (decal only|with the tub)$/ : new RegExp(`^All-in — .+, set of ${n}(, filled)?$`), key);
    assert.ok(f.product.length <= 100 && f.method.length <= 100, `${key}: names fit their columns`);
    for (const [label, amount] of f.cost) assert.ok(typeof label === 'string' && label && Number.isFinite(amount) && amount >= 0, `${key}: ${label}`);
  }
  /* Product and price-list names are unique: the add script finds rows by them. */
  const all = Object.values(PF.FAVORS);
  assert.strictEqual(new Set(all.map((f) => f.product.toLowerCase())).size, all.length);
  assert.strictEqual(new Set(all.map((f) => f.method.toLowerCase())).size, all.length);
});

test('a set is priced as its own Signs365 job: the fewest feet billed, or whole 16pt sheets (code review, 2026-12-09)', () => {
  /* 12 candy bar wrappers, 5 x 5.62 in: a 30.6 x 11.4 in print bills 3 x 1 ft = 3 sq ft of HDPE, $4.50,
     not a share of a 24 x 36 another order might fill. */
  const L = PF.layout(5, 5.62, 12);
  assert.strictEqual(L.sqft, 3);
  assert.strictEqual(PF.setPrint('hdpe', 5, 5.62).cost, 4.5);
  /* 12 chip bags (11 x 8.5): 9 sq ft, laid out near square rather than a ten-foot strip. */
  const C = PF.layout(11, 8.5, 12);
  assert.strictEqual(C.sqft, 9);
  assert.ok(Math.max(C.W, C.H) < 40, 'near square: ' + C.W + ' x ' + C.H);
  /* Labels on vinyl: 12 juice pouch labels bill 2 sq ft at $2.49. */
  assert.ok(Math.abs(PF.setPrint('vinyl', 3.75, 4.5).cost - 4.98) < 1e-9);
  /* Never a grid with a short side over 48 in. */
  assert.strictEqual(PF.layout(50, 50, 1), null);
  assert.throws(() => PF.setPrint('hdpe', 50, 50, 1), /fit no print/);
  /* 16pt card is bought by the whole $2 sheet: 12 letter-size pieces at 5 a sheet is 3 sheets. */
  assert.strictEqual(PF.cardYield(8.5, 11), 5);
  assert.strictEqual(PF.setPrint('card', 11, 8.5).cost, 6);
  assert.strictEqual(PF.cardYield(4, 6), 21);
  assert.strictEqual(PF.setPrint('card', 4, 6).cost, 2);
  assert.strictEqual(PF.cardYield(30, 30), 0);
  assert.throws(() => PF.setPrint('card', 30, 30), /no 16pt card size holds/);
  /* Every library set's print line is at least what Signs365 bills for one set on its own. */
  for (const key of Object.keys(PF.LIBRARY)) {
    const [, , parts, , , , , opts = {}] = PF.LIBRARY[key];
    const want = parts.reduce((sum, [mat, w, h]) => sum + PF.setPrint(mat, w, h, opts.n || 12).cost, 0);
    const got = PF.FAVORS[key].cost.slice(0, parts.length).reduce((sum, [, c]) => sum + c, 0);
    assert.ok(Math.abs(got - want) < 0.011, `${key}: print $${got} is the job's $${want}`);
  }
  /* Owner: "Price both, test first", the cheaper is used: HDPE until her test sheet says otherwise. */
  assert.strictEqual(PF.WRAPPER_PAPER, 'hdpe');
  assert.ok(PF.MATERIALS.hdpe.sqft < PF.MATERIALS.poster.sqft);
});

test('the delivery matches whole price-list names, never a name cut at a comma (code review, 2026-12-09)', () => {
  const names = PF.signs365Prefixes();
  assert.ok(names.includes('photo sticker sheet, 10 stickers'));
  assert.ok(names.includes('candy bar wrappers, set of 12, filled'));
  /* A shorter name that only starts a favor's name gets no delivery. */
  assert.ok(!SIGNS365_FREIGHT_RE.test('All-in — Candy Bar'));
  assert.ok(!SIGNS365_FREIGHT_RE.test('All-in — Chip Bags'));
  assert.ok(SIGNS365_FREIGHT_RE.test('All-in — Chip Bags, set of 12'));
});

test('the owner approved all 48 template favors (2026-12-15); one added later waits for her', () => {
  assert.strictEqual(Object.keys(PF.LIBRARY).length, 48);
  assert.deepStrictEqual([...PF.APPROVED_LIBRARY].sort(), Object.keys(PF.LIBRARY).sort(), 'approved by name: a new row fails here until she says yes');
  for (const key of PF.LIBRARY_KEYS) assert.strictEqual(PF.isApproved(key), true, key);
  /* Written out, not read from the library: taken off the list, it is not written. */
  PF.APPROVED_LIBRARY.delete('taffy');
  try { assert.deepStrictEqual(['taffy', 'taffy_filled', 'ring_pop'].map(PF.isApproved), [false, false, true]); }
  finally { PF.APPROVED_LIBRARY.add('taffy'); }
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

/* Adult parties (owner, 2026-12-12). */
test('adult party favors: cups at 2.75 in, liquor labels only, stickers cut by Signs365, a cheap local party tub', () => {
  const F = PF.FAVORS;
  /* "Lets do 2.75": 12 cup labels on one billed square foot, near $2 a cup. */
  assert.match(F.plastic_cups.cost[0][0], /^12 x 2\.75 x 2\.75 in on .* billed 1 sq ft/);
  assert.deepStrictEqual([F.plastic_cups_filled.price, F.foam_cups_filled.price, F.plastic_cups.price], [20, 19, 13]);
  /* Liquor labels are labels only: the shop never supplies the alcohol. */
  assert.strictEqual(F.mini_liquor_filled, undefined);
  assert.strictEqual(F.liquor_bottle_filled, undefined);
  assert.match(F.mini_liquor.description, /You put them on your bottles\./);
  /* Nobody adds treats to a label (code review). */
  assert.match(F.shot_glasses.description, /You put them on your own shot glasses\.$/);
  assert.match(F.plastic_cups.description, /You put them on your own cups\.$/);
  assert.strictEqual(F.liquor_bottle.pieces, 6);
  assert.strictEqual(F.liquor_bottle.product, 'Liquor Bottle Labels — set of 6');
  assert.deepStrictEqual([F.mini_liquor.price, F.liquor_bottle.price, F.shot_glasses_filled.price], [13, 11, 21]);
  /* Stickers: contour cut by Signs365 at +10% (tools/lib/cutouts.js), laid out
     as the cut sheet maker lays a job, with the minutes to make the cut file. */
  assert.strictEqual(PF.MATERIALS.vinyl_cut.sqft, 2.739);
  assert.strictEqual(PF.MATERIALS.vinyl_cut.gap, PF.CUT_GAP);
  assert.match(F.stickers.cost[0][0], /contour cut by Signs365/);
  assert.match(F.stickers.cost[1][0], /cut file made in the cut sheet maker and checked, 5 min/);
  assert.strictEqual(F.stickers.price, 25);
  /* Rectangles stay trimmed by hand on the ordinary vinyl. */
  for (const k of ['plastic_cups', 'mini_liquor', 'liquor_bottle', 'shot_glasses']) assert.doesNotMatch(F[k].cost[0][0], /contour cut/, k);
  /* The bucket: a $5.84 Walmart party tub with a decal, one at a time. */
  assert.strictEqual(F.party_bucket_filled.pieces, 1);
  assert.strictEqual(F.party_bucket_filled.product, 'Party Bucket — with the tub');
  assert.strictEqual(F.party_bucket.product, 'Party Bucket — decal only');
  assert.deepStrictEqual([F.party_bucket.price, F.party_bucket_filled.price], [10, 30]);
  assert.ok(F.party_bucket_filled.cost.some(([l, c]) => /Walmart/.test(l) && c === 5.84));
});

/* THE QUOTE FORM (owner, 2026-12-15: "when you add them to the quote add a
   seperate section. I dont want to flood the quote form with all these snacks").
   What the browser does with it: ~/.local/share/jtees-e2e/run-favor-section.cjs. */
const shopRow = (k) => ({ id: 1, name: PF.FAVORS[k].product, supplier: 'shop', price: 0 });
test('a favor is known by its exact name and the shop tag; nothing else is taken for one', () => {
  for (const k of Object.keys(PF.FAVORS)) {
    assert.strictEqual(PF.favorOfProduct(shopRow(k)), k);
    assert.strictEqual(PF.favorOfMethod({ title: PF.FAVORS[k].method }), k);
  }
  assert.strictEqual(PF.favorOfProduct({ ...shopRow('chip_bags'), supplier: 'ssa' }), '');
  for (const n of ['White Ceramic Sublimation Mug — 11.8 oz', 'Graduation Stoles', 'Liberty Bags 8861R — Recycled Canvas Tote', '', null]) {
    assert.strictEqual(PF.favorOfProduct({ name: n, supplier: 'shop' }), '', String(n));
  }
  assert.strictEqual(PF.favorOfProduct(null), '');
  for (const t of ['All-in — Graduation Stole', 'All-in — Chip Bags', 'DTF Printing', undefined]) assert.strictEqual(PF.favorOfMethod({ title: t }), '', String(t));
  assert.strictEqual(PF.favorOfMethod(undefined), '');
});

test('the quote form files every favor under Party Favors and offers its price list to no other item', () => {
  assert.match(SERVER, /const FAVOR_GROUP = 'Party Favors';/);
  assert.match(SERVER, /bucket\.get\(p\.service \? SERVICE_GROUP : PARTYFAVORS\.favorOfProduct\(p\) \? FAVOR_GROUP : productGroupOf\(p\.name\)\)\.push\(p\);/);
  /* By name alone they would be spread over the form's other sections. */
  const groups = vm.runInThisContext('(' + SERVER.match(/const PRODUCT_GROUPS = (\[[\s\S]*?\n\]);/)[1] + ')');
  const byName = (n) => (groups.find(([, re]) => re.test(n)) || ['Everything else'])[0];
  assert.deepStrictEqual(['photo_magnets', 'chip_bags', 'bottle_labels'].map((k) => byName(PF.FAVORS[k].product)), ['Signs & Display', 'Bags & Totes', 'Drinkware']);
  /* "All categories" leaves the section out; code that sets a product opens it. */
  assert.match(SERVER, /if \(label === '\*' \? false : label \? g\.label !== label : g\.label === FAVORS_LABEL\) return;/);
  assert.match(SERVER, /!SUPPLIER_PRODUCT_RE\.test\(m\.title \|\| ''\) && !PARTYFAVORS\.favorOfMethod\(m\)\)/, 'no favor price list among the decorations');
  /* Priced by the set, and said so: "for one" beside "set of 12" reads as a wrapper's price. */
  assert.match(SERVER, /f\.pieces > 1 \? `for the set of \$\{f\.pieces\}` : 'each'/);
});

test('a favor job costs what the set costs, not a blank with printing on top (found 2026-12-15)', () => {
  const J = require('../tools/lib/job-costs');
  for (const k of ['candy_bar', 'candy_bar_filled', 'koozies', 'party_bucket_filled']) {
    const f = PF.FAVORS[k];
    const est = (cost) => J.estimateJob([{ product_id: 7, qty: 2, unit_price: f.price, description: f.product, prints: [{ loc: 'front', method_id: 8 }] }],
      { products: [{ id: 7, name: f.product, price: 0, cost, supplier: 'shop' }], methods: [{ id: 8, title: f.method, type: 'fixed' }] });
    const r = est(PF.costOf(k));
    assert.strictEqual(est(0).lines[0].unit_cost, PF.costOf(k), `${k}: no cost stored on the row, the set's own is used`);
    assert.strictEqual(r.complete, true, k);
    assert.strictEqual(r.lines[0].unit_cost, PF.costOf(k), `${k}: was the set, a table cover's delivery and half the price again`);
    assert.ok(r.lines[0].unit_cost < f.price);
  }
});
