'use strict';

/* PARTY FAVORS (owner, 2026-12-08): the grad page's party table items, sold
 * as sets. The owner approved these prices ("Use the numbers you have for the
 * other items") after seeing the math below on 2026-12-07. The ONE place they
 * live: tools/add-party-favors.js writes them into the quote engine (a
 * product and a price list for each), and tools/lib/grad-packages.js prices
 * the packages from that engine, so a package and a quote cannot disagree.
 *
 * Every price is per SET; the quantity on a quote is the number of sets.
 * Each is an "all-in" item, the graduation stole's pattern: a shop product at
 * $0 whose one price list ("All-in — ...") carries the whole price, put on
 * the quote line by itself (server.js allInMethods). A shop product is never
 * a sized sign, though "Photo Magnets" reads like one (server.js sizedKindOf).
 * Cost x2 (tools/lib/markup.js), shop time at $50 an hour, rounded UP to the
 * dollar. Freight is never inside the x2: the four Signs365 items carry the
 * order's one $10 Signs365 delivery (server.js SIGNS365_FREIGHT_RE matches
 * their price-list names), the koozies are made from stock in the shop.
 *
 *   photo magnets, 6   one 12 x 8 Signs365 magnet, 96 sq in x $0.07 = $6.72,
 *                      cut into six 4 x 4 in, 10 min $8.33         = $15.05  x2 $30.10  -> $31
 *   sticker sheet, 10  one 12 x 12 Signs365 vinyl sheet, gloss laminate
 *                      included, 1 sq ft x $2.49, hand cut 10 min   = $10.82  x2 $21.64  -> $22
 *   bottle labels, 24  one 24 x 16 Signs365 vinyl print (8 x 2 in labels,
 *                      3 across, 8 down), bills 2 ft x 2 ft = 4 sq ft
 *                      x $2.49 = $9.96, trimmed 15 min $12.50       = $22.46  x2 $44.92  -> $45
 *   gable boxes, 6     white 4 x 2.5 x 2.5 in boxes 6 x $0.69 = $4.14,
 *                      six 3 x 3 in vinyl labels on one 12 x 12 sheet
 *                      $2.49, fold and label 15 min $12.50          = $19.13  x2 $38.26  -> $39
 *   koozies, 6         neoprene sublimation blanks 6 x $1.59 = $9.54,
 *                      paper and ink about $0.50 each $3.00, pressed
 *                      15 min $12.50                                = $25.04  x2 $50.08  -> $51
 *
 * The koozie blank is a web price (Sublimation Blanks Company, 2026-12-07)
 * until the owner's own supplier, Coastal Business, is read; the gable box is
 * the single-pack price ($0.54 by the case of 250).
 *
 * HOW EACH IS DESIGNED (owner, 2026-12-08, "Mixed"): the magnets and the
 * sticker sheet are designed as the whole sheet, so every piece can carry a
 * different photo; the labels, the box labels and the koozies repeat one
 * design. `design` and `print_in` are for the designer step that follows. */

const SHOP_RATE = 50;
const minutes = (m) => (SHOP_RATE * m) / 60;
const round2 = (n) => Math.round(n * 100) / 100;

const FAVORS = {
  photo_magnets: {
    product: 'Photo Magnets — set of 6 (4 x 4 in)',
    method: 'All-in — Photo Magnets, set of 6',
    one: 'set of 6 photo magnets', many: 'sets of 6 photo magnets',
    pieces: 6, price: 31, signs365: true,
    cost: [['one 12 x 8 in magnet (96 sq in x $0.07)', 6.72], ['cut into six, 10 min', minutes(10)]],
    design: 'sheet', print_in: [12, 8], grid: [3, 2],
    description: 'Six 4 x 4 inch fridge magnets, full color. Put a different photo on each one.',
  },
  sticker_sheet: {
    product: 'Photo Sticker Sheet — 10 stickers (12 x 12 in)',
    method: 'All-in — Photo Sticker Sheet, 10 stickers',
    one: 'photo sticker sheet (10 stickers)', many: 'photo sticker sheets (10 stickers each)',
    pieces: 10, price: 22, signs365: true,
    cost: [['one 12 x 12 in vinyl sheet, gloss laminated (1 sq ft x $2.49)', 2.49], ['hand cut, 10 min', minutes(10)]],
    design: 'sheet', print_in: [12, 12],
    description: 'A 12 x 12 inch sheet of 10 full-color stickers, gloss laminated and cut out by hand.',
  },
  bottle_labels: {
    product: 'Water Bottle Labels — set of 24 (8 x 2 in)',
    method: 'All-in — Water Bottle Labels, set of 24',
    one: 'set of 24 water bottle labels', many: 'sets of 24 water bottle labels',
    pieces: 24, price: 45, signs365: true,
    cost: [['one 24 x 16 in vinyl print, 4 sq ft x $2.49', 9.96], ['trimmed, 15 min', minutes(15)]],
    design: 'piece', print_in: [8, 2],
    description: '24 waterproof 8 x 2 inch labels for 16.9 oz water bottles, gloss laminated. One design on all 24.',
  },
  gable_boxes: {
    product: 'Gable Favor Boxes — set of 6 (4 x 2.5 x 2.5 in)',
    method: 'All-in — Gable Favor Boxes, set of 6',
    one: 'set of 6 gable favor boxes', many: 'sets of 6 gable favor boxes',
    pieces: 6, price: 39, signs365: true,
    cost: [['six white gable boxes ($0.69 each)', 4.14], ['six 3 x 3 in vinyl labels on one 12 x 12 sheet', 2.49], ['fold and label, 15 min', minutes(15)]],
    design: 'piece', print_in: [3, 3],
    description: 'Six white 4 x 2.5 x 2.5 inch gable boxes for favors and treats, each with a 3 x 3 inch full-color label. One design on all six.',
  },
  koozies: {
    product: 'Can Koozies — set of 6 (neoprene, full color)',
    method: 'All-in — Can Koozies, set of 6',
    one: 'set of 6 can koozies', many: 'sets of 6 can koozies',
    pieces: 6, price: 51, signs365: false,
    cost: [['six neoprene sublimation blanks ($1.59 each)', 9.54], ['paper and ink, about $0.50 each', 3.00], ['pressed, 15 min', minutes(15)]],
    design: 'piece', print_in: [4, 3.75],
    description: 'Six neoprene can koozies, sublimated in full color in our shop. One design on all six.',
  },
};

/** A favor's cost for one set, to the cent. */
const costOf = (key) => round2(FAVORS[key].cost.reduce((s, [, c]) => s + c, 0));

/** Cost x2 rounded up to the dollar: what the approved price was worked from. */
const ruleOf = (key) => Math.ceil(round2(costOf(key) * 2));

module.exports = { FAVORS, SHOP_RATE, costOf, ruleOf };
