'use strict';

/* PARTY FAVORS (owner, 2026-12-08): the grad page's party table items, sold
 * as sets. The owner approved these prices ("Use the numbers you have for the
 * other items") after seeing the math below on 2026-12-07. The ONE place they
 * live: tools/add-party-favors.js writes them into the quote engine (a
 * product and a price list for each), and tools/lib/grad-packages.js prices
 * the packages from that engine, so a package's items are priced exactly as
 * a quote prices them. A package with a `discount` then sells for less than
 * those items on a quote (grad-packages.js discounted).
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
 * THE DESIGN IS INSIDE THE PRICE (owner, 2026-12-12: "add a small fee inside
 * the party favors so that they are paid for each time even if ordered
 * individual they cost too much with a $30 fee"; she picked $8 a set). Every
 * set's price is its `base` (the cost x2 rule above, the figure she approved)
 * plus DESIGN_FEE, flat, not doubled. So a favor carries no separate design
 * charge: one set ordered on its own pays $8 for its design, not $30. The
 * $30 setup fee is for everything else on a grad order, once
 * (tools/lib/grad-packages.js).
 *
 * HOW EACH IS DESIGNED (owner, 2026-12-08, "Mixed"): the magnets and the
 * sticker sheet are designed as the whole sheet, so every piece can carry a
 * different photo; the labels, the box labels and the koozies repeat one
 * design. `design` and `print_in` are for the designer step that follows. */

const SHOP_RATE = 50;
/* Owner, 2026-12-12: "$8 a set", inside every favor's price. */
const DESIGN_FEE = 8;
/* Owner, 2026-12-15: "we can lower the prices by 5", every template library set. */
const LIBRARY_OFF = 5;
const minutes = (m) => (SHOP_RATE * m) / 60;
const round2 = (n) => Math.round(n * 100) / 100;

const FAVORS = {
  photo_magnets: {
    product: 'Photo Magnets — set of 6 (4 x 4 in)',
    method: 'All-in — Photo Magnets, set of 6',
    one: 'set of 6 photo magnets', many: 'sets of 6 photo magnets',
    pieces: 6, base: 31, signs365: true,
    cost: [['one 12 x 8 in magnet (96 sq in x $0.07)', 6.72], ['cut into six, 10 min', minutes(10)]],
    design: 'sheet', print_in: [12, 8], grid: [3, 2],
    description: 'Six 4 x 4 inch fridge magnets, full color. Put a different photo on each one.',
  },
  sticker_sheet: {
    product: 'Photo Sticker Sheet — 10 stickers (12 x 12 in)',
    method: 'All-in — Photo Sticker Sheet, 10 stickers',
    one: 'photo sticker sheet (10 stickers)', many: 'photo sticker sheets (10 stickers each)',
    pieces: 10, base: 22, signs365: true,
    cost: [['one 12 x 12 in vinyl sheet, gloss laminated (1 sq ft x $2.49)', 2.49], ['hand cut, 10 min', minutes(10)]],
    design: 'sheet', print_in: [12, 12],
    description: 'A 12 x 12 inch sheet of 10 full-color stickers, gloss laminated and cut out by hand.',
  },
  bottle_labels: {
    product: 'Water Bottle Labels — set of 24 (8 x 2 in)',
    method: 'All-in — Water Bottle Labels, set of 24',
    one: 'set of 24 water bottle labels', many: 'sets of 24 water bottle labels',
    pieces: 24, base: 45, signs365: true,
    cost: [['one 24 x 16 in vinyl print, 4 sq ft x $2.49', 9.96], ['trimmed, 15 min', minutes(15)]],
    design: 'piece', print_in: [8, 2],
    description: '24 waterproof 8 x 2 inch labels for 16.9 oz water bottles, gloss laminated. One design on all 24.',
  },
  gable_boxes: {
    product: 'Gable Favor Boxes — set of 6 (4 x 2.5 x 2.5 in)',
    method: 'All-in — Gable Favor Boxes, set of 6',
    one: 'set of 6 gable favor boxes', many: 'sets of 6 gable favor boxes',
    pieces: 6, base: 39, signs365: true,
    cost: [['six white gable boxes ($0.69 each)', 4.14], ['six 3 x 3 in vinyl labels on one 12 x 12 sheet', 2.49], ['fold and label, 15 min', minutes(15)]],
    design: 'piece', print_in: [3, 3],
    description: 'Six white 4 x 2.5 x 2.5 inch gable boxes for favors and treats, each with a 3 x 3 inch full-color label. One design on all six.',
  },
  koozies: {
    product: 'Can Koozies — set of 6 (neoprene, full color)',
    method: 'All-in — Can Koozies, set of 6',
    one: 'set of 6 can koozies', many: 'sets of 6 can koozies',
    pieces: 6, base: 51, signs365: false,
    cost: [['six neoprene sublimation blanks ($1.59 each)', 9.54], ['paper and ink, about $0.50 each', 3.00], ['pressed, 15 min', minutes(15)]],
    design: 'piece', print_in: [4, 3.75],
    description: 'Six neoprene can koozies, sublimated in full color in our shop. One design on all six.',
  },
};

/* THE TEMPLATE LIBRARY (owner, 2026-12-09: "Lets just add all them all and
 * set them up in packages for the best value so we can offer whatever we like
 * and choose specific products later we can add these on no grad seasons
 * too"). Every favor in the owner's Crafts of a Different Shade template
 * library (2019, see the template sizes below), each sold as a SET OF 12 in
 * two versions (owner: "Both"):
 *   printed only  the wrappers / labels / boxes, cut and ready; the customer
 *                 puts them on their own treats;
 *   filled        we buy the treat (or the cup, plate, bubbles...) and
 *                 assemble it, ready to hand out.
 * The party fans and the invitations have nothing to fill, so they have the
 * one version.
 *
 * THE PRICES are worked by the same rule as the five above (cost x2, shop
 * time at $50 an hour, rounded UP to the dollar), plus the $8 design, LESS $5
 * A SET (LIBRARY_OFF): shown to the owner on 2026-12-15 beside what other
 * sellers charge, she answered "we can lower the prices by 5", all 48 of the
 * library's favors, and approved them for the quote form the same day. The
 * first five keep their price. tools/add-party-favors.js writes only what she
 * has approved (APPROVED_LIBRARY below).
 *
 * WHO PRINTS THEM (owner: "Price both, test first", the cheaper is used).
 * Signs365 is the cheaper on every one, so every library favor is printed by
 * Signs365 and carries the order's one $10 Signs365 delivery:
 *   wrappers, bags   HDPE water and tear resistant paper, $1.50 a sq ft
 *                    (about $1.13 a letter-size sheet). Poster paper (8mil
 *                    satin, $2.00 a sq ft) is a third dearer; the owner's
 *                    test sheet decides which folds and wraps best
 *                    (WRAPPER_PAPER, one word to switch).
 *   labels           GF 203 adhesive vinyl, $2.49 a sq ft.
 *   boxes, toppers,  16pt card, $2.00 a sheet, by the yields on file in
 *   fans, invites    signage.js PAPER_PER_SHEET (5 letter-size pieces a sheet).
 *   The owner's Epson (cartridge inkjet) is the costlier route: glossy
 *   inkjet paper about $0.38 a sheet (Staples, Epson glossy 100 for $37.99)
 *   plus about $1.50 of ink for a full-color page (an ESTIMATE from Red River
 *   Paper's full-coverage tests, $0.56-0.63 per 8 x 10 on pro-size
 *   cartridges, scaled to letter size and to consumer cartridge prices; her
 *   model would make it exact). About $1.88 a sheet, against $1.13-1.87 at
 *   Signs365. It stays the backup for a date Signs365 cannot make.
 *   A SET IS PRICED AS ITS OWN PRINT JOB, as a one-set order is billed: the
 *   12 pieces laid out in the grid that bills the fewest square feet (each
 *   side rounded up to the foot, signage.js billableSqft; 1/8 in between
 *   pieces; the short side at most 48 in), or the whole 16pt sheets 12 pieces
 *   take. Never a share of a bigger print another order might fill (code
 *   review, 2026-12-09: a share put a one-set order under cost x2).
 *
 * THE TREATS are priced from Sam's Club and Walmart club packs (read
 * 2026-12-09); `est` marks a figure that is my estimate, not a listing.
 * Dollar Tree items are taken at $1.50 (most of its party aisle moved from
 * $1.25 to $1.50 in 2024-25).
 *
 * THE MINUTES are my estimates, per piece: cutting on a trimmer, folding,
 * wrapping. The owner's test set should time them (the sign table's first
 * minutes turned out to be half the real time, signage.js LABOUR).
 *
 * The template sizes were read from the owner's own files (Photoshop, 300
 * dpi). `est` on a size marks a template that exists only in Publisher or
 * Word, sized here from the treat it fits: check it against the template
 * before the first order. */

const S = require('./signage');
const CAT = require('./signs365-catalog').CATALOG;

const SET = 12;
const GUTTER = 0.125;
const MAX_SHORT_SIDE = 48;
const WRAPPER_PAPER = 'hdpe';

/* CUT TO SHAPE BY SIGNS365 (owner, 2026-12-12: "If we can use signs 365 and
   get them cut then the stickers would be a good idea ... make sure they have
   the cut feature that we made so that the cut lines are added"). Signs365
   contour-cuts adhesive vinyl for +10% of the print (the owner's own cart,
   tools/lib/cutouts.js LAMINATE_AND_CUT: +10% laminate, +10% contour cut).
   The cut lines come from the designer's cut sheet maker (jt-cutsheet.php),
   which spaces pieces 1/4 in apart (CUT_GAP) and keeps a 3/4 in margin for
   its registration marks (CUT_MARGIN). Whether Signs365 needs our marks on a
   vinyl job is not yet confirmed; if it adds its own, CUT_MARGIN goes to 0.
   Squares and rectangles stay trimmed by hand: 0.25 min a piece costs about
   what making a cut file does. */
const CUT_GAP = 0.25;
const CUT_MARGIN = 0.75;

const MATERIALS = {
  hdpe:   { name: 'HDPE water and tear resistant paper', sqft: CAT.banner.hdpe.prices.single },
  poster: { name: 'poster paper, 8mil satin', sqft: S.POSTER },
  vinyl:  { name: 'gloss adhesive vinyl', sqft: S.GF_VINYL },
  vinyl_cut: { name: 'gloss adhesive vinyl (contour cut by Signs365)', sqft: Math.round(S.GF_VINYL * 1.10 * 1000) / 1000, gap: CUT_GAP, margin: CUT_MARGIN },
  card:   { name: '16pt card' },
};

const inch = (n) => String(Math.round(n * 100) / 100);

/** The print n w x h pieces need, in the grid that bills the fewest square
 *  feet: { W, H, sqft }, or null if no grid keeps the short side in bounds.
 *  gap: between pieces; margin: around the print (a cut job's marks). */
function layout(w, h, n, gap = GUTTER, margin = 0) {
  let best = null;
  for (const [a, b] of [[w, h], [h, w]]) {
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const W = cols * a + (cols - 1) * gap + 2 * margin;
      const H = rows * b + (rows - 1) * gap + 2 * margin;
      if (Math.min(W, H) > MAX_SHORT_SIDE) continue;
      const sqft = S.billableSqft(W, H);
      /* Fewest feet billed; then the shorter long side (a strip ten feet long
         is awkward to trim); then the least paper. */
      const better = !best || sqft < best.sqft || (sqft === best.sqft &&
        (Math.max(W, H) < Math.max(best.W, best.H) || (Math.max(W, H) === Math.max(best.W, best.H) && W * H < best.W * best.H)));
      if (better) best = { W, H, sqft };
    }
  }
  return best;
}

/** 16pt card: the most of the on-file sizes that hold the piece. */
function cardYield(w, h) {
  let best = 0;
  for (const [k, n] of Object.entries(S.PAPER_PER_SHEET)) {
    const [a, b] = k.split('x').map(Number);
    if ((w <= a && h <= b) || (w <= b && h <= a)) best = Math.max(best, n);
  }
  return best;
}

/** What printing n w x h pieces costs as a job of its own: { cost, how }. */
function setPrint(mat, w, h, n = SET) {
  if (mat === 'card') {
    const per = cardYield(w, h);
    if (!per) throw new Error(`party favors: no 16pt card size holds ${w} x ${h} in`);
    const sheets = Math.ceil(n / per);
    return { cost: sheets * S.PAPER_SHEET,
      how: `${sheets} ${sheets === 1 ? 'sheet' : 'sheets'} of ${MATERIALS.card.name} at $${S.PAPER_SHEET.toFixed(2)}, ${per} to a sheet` };
  }
  const m = MATERIALS[mat];
  const L = layout(w, h, n, m.gap == null ? GUTTER : m.gap, m.margin || 0);
  if (!L) throw new Error(`party favors: ${n} pieces of ${w} x ${h} in fit no print`);
  return { cost: L.sqft * m.sqft,
    how: `one ${inch(L.W)} x ${inch(L.H)} in ${m.name} print, billed ${L.sqft} sq ft x $${m.sqft.toFixed(2)}` };
}

const W = WRAPPER_PAPER;
/* key: [name, what it fits, parts [[material, w, h, est?]], cut min, fill min,
         fill [what, each, source, est?] or null, extras [[what, each, est?]],
         opts { n: pieces in the set (12), cutWord: what cutting is ("cut and
         sorted"), fillWord: what filling is ("filled
         and closed"), youAdd: what the customer does with a printed-only set,
         fileMin: minutes to make and check a Signs365 cut file }]
   `cut` covers cutting (and folding, for bags and boxes) the printed set;
   `fill` the extra minutes to fill and close each one. */
const LIBRARY = {
  // Wrappers: printed paper around a store-bought treat.
  candy_bar:      ['Candy Bar Wrappers', "Hershey's 1.55 oz bars", [[W, 5, 5.62]], 0.25, 0.5, ["Hershey's 1.55 oz bars", 0.99, "Sam's Club, 36 for $35.72"]],
  wafer_bar:      ['Wafer Bar Wrappers', 'Kit Kat 1.5 oz bars', [[W, 5, 6, true]], 0.25, 0.5, ['Kit Kat 1.5 oz bars', 0.94, 'Walmart, 36 for $33.99']],
  rice_krispies:  ['Rice Krispies Treat Wrappers', 'Rice Krispies Treats', [[W, 5, 6]], 0.25, 0.5, ['Rice Krispies Treats', 0.22, "Sam's Club, 60 for $12.98"]],
  honey_bun:      ['Honey Bun Wrappers', 'honey buns', [[W, 9, 6.75]], 0.25, 0.5, ['Little Debbie honey buns', 0.50, 'Walmart, 6 for $2.97']],
  toaster_pastry: ['Toaster Pastry Wrappers', 'Pop-Tarts two-packs', [[W, 9, 6]], 0.25, 0.5, ['Pop-Tarts two-packs', 0.42, "Sam's Club, 24 two-packs for $9.98"]],
  hot_cocoa:      ['Hot Cocoa Wrappers', 'hot cocoa packets', [[W, 8.45, 5.5]], 0.25, 0.5, ['Swiss Miss hot cocoa packets', 0.20, "Sam's Club, 50 for $9.78"]],
  popcorn:        ['Popcorn Wrappers', 'microwave popcorn bags', [[W, 6.2, 9.75]], 0.25, 0.5, ['Pop Secret microwave popcorn bags', 0.33, "Sam's Club, 30 for $9.98"]],
  cookies:        ['Cookie Pack Wrappers', 'snack packs of cookies', [[W, 7.5, 6.25]], 0.25, 0.5, ['snack packs of cookies', 0.45, 'estimate', true]],
  fruit_chews:    ['Fruit Chew Wrappers', 'Starburst 2.07 oz packs', [[W, 6.5, 3.38]], 0.25, 0.5, ['Starburst 2.07 oz packs', 1.11, "Sam's Club, 36 for $39.98"]],
  rainbow_candy:  ['Rainbow Candy Wrappers', 'Skittles 2.17 oz packs', [[W, 6, 4.5, true]], 0.25, 0.5, ['Skittles 2.17 oz packs', 1.01, 'Walmart, 36 for $36.49']],
  chocolate_candy: ['Chocolate Candy Wrappers', "M&M's 1.69 oz packs", [[W, 6, 4.5, true]], 0.25, 0.5, ["M&M's 1.69 oz packs", 1.09, "Sam's Club, 48 for $52.48"]],
  pb_cups:        ['Peanut Butter Cup Wrappers', "Reese's 1.5 oz two-cup packs", [[W, 5, 4.5, true]], 0.25, 0.5, ["Reese's 1.5 oz packs", 0.79, 'Walmart, 36 for $28.45']],
  taffy:          ['Taffy Wrappers', 'Airheads bars', [[W, 3.5, 6, true]], 0.25, 0.5, ['Airheads bars', 0.25, 'estimate', true]],
  sour_candy:     ['Sour Candy Box Wraps', 'Sour Patch Kids 3.5 oz boxes', [[W, 8, 6]], 0.25, 0.5, ['Sour Patch Kids 3.5 oz boxes', 1.25, 'estimate', true]],
  juice_box:      ['Juice Box Wraps', 'juice boxes', [[W, 7, 4.38]], 0.25, 0.5, ['Juicy Juice boxes', 0.37, 'Walmart, 32 for $11.98']],
  soda_can:       ['Soda Can Wraps', '12 oz cans', [[W, 8.5, 4]], 0.25, 0.5, ['12 oz cans of soda', 0.50, 'estimate', true]],
  chip_can:       ['Chip Can Wraps', 'snack-size chip cans', [[W, 8, 3.5, true]], 0.25, 0.5, ['snack-size Pringles cans', 0.60, 'estimate', true]],
  party_cups:     ['Party Cup Wraps', '9 oz party cups', [[W, 11, 5]], 0.5, 0.25, ['9 oz party cups', 0.10, 'estimate, Dollar Tree', true]],
  plate_centers:  ['Plate Centers', '9 in paper plates', [[W, 6.5, 6.5]], 0.75, 0.25, ['9 in paper plates', 0.10, 'estimate, Dollar Tree', true]],
  // Labels: sticky vinyl on a drink, cup or toy.
  juice_pouch:    ['Juice Pouch Labels', 'Capri Sun pouches', [['vinyl', 3.75, 4.5, true]], 0.25, 0.25, ['Capri Sun pouches', 0.26, "Sam's Club, 40 for $10.48"]],
  sports_drink:   ['Sports Drink Labels', '12 oz Gatorade bottles', [['vinyl', 8.5, 2.75, true]], 0.25, 0.25, ['12 oz Gatorade bottles', 0.60, "Sam's Club, 28 for $16.78"]],
  applesauce:     ['Applesauce Lid Labels', 'applesauce cups', [['vinyl', 4, 4]], 0.5, 0.25, ["Mott's applesauce cups", 0.33, "Sam's Club, 36 for $11.98"]],
  fruit_snacks:   ['Fruit Snack Labels', 'fruit snack pouches', [['vinyl', 3.75, 4.25, true]], 0.25, 0.25, ["Welch's fruit snack pouches", 0.13, "Sam's Club, 90 for $11.94"]],
  bubble_tape:    ['Bubble Tape Labels', 'Bubble Tape rolls', [['vinyl', 2, 2]], 0.5, 0.25, ['Bubble Tape rolls', 1.50, 'estimate', true]],
  ring_pop:       ['Ring Pop Labels', 'Ring Pops', [['vinyl', 3, 2, true]], 0.25, 0.25, ['Ring Pops', 0.55, 'estimate', true]],
  bubbles:        ['Bubble Bottle Labels', 'bubble bottles', [['vinyl', 5.5, 2.25]], 0.25, 0.25, ['bubble bottles', 0.50, 'estimate, Dollar Tree 3 for $1.50', true]],
  spray_string:   ['Spray String Can Wraps', '1.8 oz spray string cans', [['vinyl', 6, 3.63]], 0.25, 0.25, ['spray string cans', 1.50, 'estimate, Dollar Tree', true]],
  jump_rope:      ['Jump Rope Handle Labels', 'jump ropes', [['vinyl', 4, 3, true]], 0.25, 0.25, ['jump ropes', 1.50, 'estimate, Dollar Tree', true]],
  // Cups with a vinyl label (owner, 2026-12-12: "add the plastic and styrofoam
  // cups. people are willing to buy those for almost $2/each"; then "Lets do
  // 2.75": a 2.75 in label, 12 to one billed square foot).
  plastic_cups:   ['Plastic Cup Labels', '18 oz plastic party cups', [['vinyl', 2.75, 2.75]], 0.25, 0.25, ['18 oz plastic party cups', 0.05, "Sam's Club Member's Mark heavy-duty, 240 for $12.98"], [], { fillWord: 'labels put on', youAdd: 'You put them on your own cups.' }],
  foam_cups:      ['Foam Cup Labels', '16 oz foam cups', [['vinyl', 2.75, 2.75]], 0.25, 0.25, ['16 oz foam cups', 0.04, "Sam's Club Dart, 1000 for $35.98"], [], { fillWord: 'labels put on', youAdd: 'You put them on your own cups.' }],
  // Adult parties (owner, 2026-12-12: "3 levels strictly for adult parties";
  // "liquor bottle labels. And stickers"; a bucket that is cheap, "quick and
  // local ... We're just throwing a sticker on it"). Liquor labels are labels
  // only: the shop never supplies the alcohol. Sizes: a 50 ml bottle takes a
  // 2 x 3 in label (Sttark, Minted, Zazzle), a 750 ml bottle 3.5 x 4 in
  // (4OVER4); the shot glass label is mine.
  shot_glasses:   ['Shot Glass Labels', '2 oz plastic shot glasses', [['vinyl', 1.25, 1.25, true]], 0.25, 0.25, ['2 oz clear plastic shot glasses', 0.10, 'Walmart, 100 for $9.99'], [], { fillWord: 'labels put on', youAdd: 'You put them on your own shot glasses.' }],
  mini_liquor:    ['Mini Liquor Bottle Labels', '50 ml mini bottles', [['vinyl', 2, 3]], 0.25, 0, null, [], { youAdd: 'You put them on your bottles.' }],
  liquor_bottle:  ['Liquor Bottle Labels', '750 ml liquor and wine bottles', [['vinyl', 3.5, 4]], 0.25, 0, null, [], { n: 6, youAdd: 'You put them on your bottles.' }],
  stickers:       ['Die-Cut Stickers', 'phones, water bottles and favor bags', [['vinyl_cut', 3, 3]], 0.1, 0, null, [], { fileMin: 5, cutWord: 'peeled and sorted', youAdd: 'Each one is cut to its own shape.' }],
  party_bucket:   ['Party Bucket', 'a party tub or bucket', [['vinyl', 8, 6, true]], 1, 5, ['Way To Celebrate 17.6 in plastic party tub', 5.84, 'Walmart'], [], { n: 1, cutWord: 'trimmed', fillWord: 'decal put on', youAdd: 'You put it on your own tub or bucket.' }],
  // Bags and boxes: printed, cut, folded and glued.
  chip_bags:      ['Chip Bags', 'a 1 oz bag of chips poured in', [[W, 11, 8.5]], 1, 0.5, ['1 oz bags of chips', 0.37, "Sam's Club Frito-Lay, 50 for $18.48"]],
  snack_bags:     ['Snack Bags', 'peanuts, popcorn or candy', [[W, 6, 8]], 1, 0.5, ['peanuts or popcorn', 0.30, 'estimate', true]],
  mini_candy_bags: ['Mini Candy Bags', 'fun-size candy', [[W, 4, 5, true]], 0.75, 0.5, ['fun-size candy', 0.20, 'estimate', true]],
  crayon_boxes:   ['Crayon Boxes', '4-packs of party crayons', [['card', 4.5, 5.36]], 1, 0.25, ['4-packs of party crayons', 0.20, 'estimate', true]],
  cereal_boxes:   ['Cereal Box Wraps', 'mini cereal boxes', [['card', 11, 8.5]], 1, 0.5, ['mini cereal boxes', 0.45, 'estimate', true]],
  coloring_bags:  ['Coloring Book Bag Toppers', 'a mini coloring book and crayons in a bag', [['card', 6, 6]], 0.5, 0.75, ['mini coloring books and crayons', 0.75, 'estimate', true], [['clear bags', 0.06, true]]],
  treat_toppers:  ['Treat Bag Toppers', 'a 4 x 6 bag of candy', [['card', 4, 6]], 0.5, 0.5, ['candy to fill a 4 x 6 bag', 0.40, 'estimate', true], [['clear 4 x 6 bags', 0.05, true]]],
  gift_bags:      ['Gift Bag Labels', 'small paper gift bags', [['card', 4, 5, true]], 0.25, 0.25, ['small paper gift bags', 0.50, 'estimate, Dollar Tree 3 for $1.50', true]],
  game_invites:   ['Game Case Invitations', 'a game case and disc', [['card', 10.75, 6.25], ['vinyl', 4.75, 4.75]], 0.75, 0.5, ['slim cases and discs', 0.65, 'estimate', true]],
  charger_centers: ['Charger Plate Centers', 'charger plates', [['card', 8, 8]], 0.75, 0.25, ['charger plates', 1.50, 'estimate, Dollar Tree', true]],
  // Nothing to fill.
  party_fans:     ['Paper Party Fans', 'a wooden stick', [['card', 8.5, 11]], 1.25, 0, null, [['wooden sticks', 0.10, true]]],
  card_invites:   ['Credit Card Invitations', 'a card sleeve', [['card', 3.25, 2.25], ['card', 5.04, 4.02]], 0.5, 0, null],
  gift_card_invites: ['Gift Card Invitations', 'a card backing', [['card', 3.25, 2.25], ['card', 4, 5.25]], 0.5, 0, null],
};

const $ = (n) => '$' + n.toFixed(2);
/* "Rice Krispies Treat Wrappers" -> "Rice Krispies treat wrappers": the one brand stays capitalized. */
const lower = (s) => s.toLowerCase().replace(/\brice krispies\b/g, 'Rice Krispies');

/** The library row's favors: { [key]: favor, [key + '_filled']: favor }. */
function libraryFavors(key) {
  const [name, fits, parts, cut, fillMin, fill, extras = [], opts = {}] = LIBRARY[key];
  const n = opts.n || SET;
  const printLines = parts.map(([mat, w, h]) => {
    const p = setPrint(mat, w, h, n);
    return [`${n} x ${w} x ${h} in on ${p.how}`, round2(p.cost)];
  });
  const extraLines = extras.map(([what, each, est]) => [`${n} ${what} (${$(each)} each${est ? ', estimate' : ''})`, round2(n * each)]);
  const cutLine = [`${opts.cutWord || `cut${cut >= 0.75 ? ', folded' : ''} and sorted`}, ${cut} min each`, round2(minutes(n * cut))];
  const fileLines = opts.fileMin ? [[`cut file made in the cut sheet maker and checked, ${opts.fileMin} min`, round2(minutes(opts.fileMin))]] : [];
  const sizeEst = parts.some((p) => p[3]);
  const base = {
    signs365: true, pieces: n, library: key, design: 'piece', print_in: [parts[0][1], parts[0][2]], size_estimated: sizeEst,
  };
  const out = {};
  const words = lower(name);
  /* One piece (the party bucket) is named for itself, not as a set. */
  const one = n === 1;
  const only = one ? 'decal only' : `set of ${n}`;
  out[key] = { ...base, filled: false,
    product: `${name} — ${only}`,
    method: `All-in — ${name}, ${only}`,
    one: one ? `${words} decal` : `set of ${n} ${words}`, many: one ? `${words} decals` : `sets of ${n} ${words}`,
    cost: [...printLines, ...extraLines, ...fileLines, cutLine],
    description: one ? `A custom ${words} decal printed with your design. ${opts.youAdd || ''}`.trim()
      : fill || opts.youAdd
        ? `${n} custom ${words} printed with your design, cut and ready for ${fits}. ${opts.youAdd || 'You add the treats.'}`
        : `${n} custom ${words} printed with your design, each with ${fits}, ready to hand out.`,
  };
  if (fill) {
    const [what, each, src, est] = fill;
    const filled = one ? 'with the tub' : `set of ${n}, filled`;
    out[key + '_filled'] = { ...base, filled: true,
      product: `${name} — ${filled}`,
      method: `All-in — ${name}, ${filled}`,
      one: one ? words : `set of ${n} ${words}, filled`, many: one ? `${words}s` : `sets of ${n} ${words}, filled`,
      cost: [...printLines, ...extraLines, ...fileLines, cutLine,
        [`${n} ${what} (${$(each)} each, ${src}${est && !/^estimate/.test(src) ? ', estimate' : ''})`, round2(n * each)],
        [`${opts.fillWord || 'filled and closed'}, ${fillMin} min each`, round2(minutes(n * fillMin))]],
      description: one ? `A ${what} with your custom decal on it, ready for the ice.` : `${n} ${what} in your custom ${words}, ready to hand out.`,
    };
  }
  return out;
}

const LIBRARY_KEYS = [];
for (const key of Object.keys(LIBRARY)) {
  for (const [k, f] of Object.entries(libraryFavors(key))) {
    if (FAVORS[k]) throw new Error(`party favors: ${k} is defined twice`);
    const cost = round2(f.cost.reduce((s, [, c]) => s + c, 0));
    FAVORS[k] = { ...f, base: Math.ceil(round2(cost * 2)) };
    LIBRARY_KEYS.push(k);
  }
}
/* What every set sells for: its base, plus the design inside (DESIGN_FEE),
   and a library set $5 less (LIBRARY_OFF). The $5 is smaller than the $8, so
   every set still sells for more than twice what it costs. */
for (const f of Object.values(FAVORS)) f.price = f.base + DESIGN_FEE - (f.library ? LIBRARY_OFF : 0);

/* The library favors the owner has approved, by their LIBRARY name: each one
   printed only and, where it has one, filled (owner, 2026-12-15, all 48 of
   them). Written out, not read from LIBRARY, so a favor added there later
   waits for her. Only these are written into the quote engine
   (tools/add-party-favors.js). */
const APPROVED_LIBRARY = new Set(['candy_bar', 'wafer_bar', 'rice_krispies', 'honey_bun', 'toaster_pastry', 'hot_cocoa',
  'popcorn', 'cookies', 'fruit_chews', 'rainbow_candy', 'chocolate_candy', 'pb_cups', 'taffy', 'sour_candy', 'juice_box',
  'soda_can', 'chip_can', 'party_cups', 'plate_centers', 'juice_pouch', 'sports_drink', 'applesauce', 'fruit_snacks',
  'bubble_tape', 'ring_pop', 'bubbles', 'spray_string', 'jump_rope', 'plastic_cups', 'foam_cups', 'shot_glasses',
  'mini_liquor', 'liquor_bottle', 'stickers', 'party_bucket', 'chip_bags', 'snack_bags', 'mini_candy_bags',
  'crayon_boxes', 'cereal_boxes', 'coloring_bags', 'treat_toppers', 'gift_bags', 'game_invites', 'charger_centers',
  'party_fans', 'card_invites', 'gift_card_invites']);

/** Whether a favor's price is the owner's: the five she approved on
 *  2026-12-08, and the library favors in APPROVED_LIBRARY. */
const isApproved = (key) => !FAVORS[key].library || APPROVED_LIBRARY.has(FAVORS[key].library);

/* A favor in the designer's catalogue, known by the exact names
   tools/add-party-favors.js writes. There are 95 of them, so the quote form
   keeps them in a section of their own (owner, 2026-12-15: "add a seperate
   section. I dont want to flood the quote form with all these snacks"), and
   nothing else that lists the catalogue lists them with the garments. */
const BY_PRODUCT = new Map(Object.entries(FAVORS).map(([k, f]) => [f.product, k]));
const BY_METHOD = new Map(Object.entries(FAVORS).map(([k, f]) => [f.method, k]));
/** The favor a catalogue product is, by key, or ''. */
const favorOfProduct = (p) => (p && p.supplier === 'shop' && BY_PRODUCT.get(String(p.name || ''))) || '';
/** The favor a catalogue price list belongs to, by key, or ''. */
const favorOfMethod = (m) => (m && BY_METHOD.get(String(m.title || ''))) || '';

/** A favor's cost for one set, to the cent. */
const costOf = (key) => round2(FAVORS[key].cost.reduce((s, [, c]) => s + c, 0));

/** Cost x2 rounded up to the dollar: a set's base, what the approved price
 *  was worked from (the price adds DESIGN_FEE). */
const ruleOf = (key) => Math.ceil(round2(costOf(key) * 2));

/** The price-list names that carry the order's Signs365 delivery, whole,
 *  without their "All-in — ": what server.js SIGNS365_FREIGHT_RE matches.
 *  Whole names, never cut at a comma (code review, 2026-12-09: a favor
 *  named "Chips, Dips ..." would have put the delivery on every "Chips").
 *  Regex-escaped. */
function signs365Prefixes() {
  return methodNames((f) => f.signs365);
}

function methodNames(pick) {
  return Object.values(FAVORS).filter(pick)
    .map((f) => f.method.replace(/^All-in — /, '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}

module.exports = { FAVORS, SHOP_RATE, DESIGN_FEE, SET, CUT_GAP, CUT_MARGIN, LIBRARY, LIBRARY_KEYS, WRAPPER_PAPER, MATERIALS,
  LIBRARY_OFF, APPROVED_LIBRARY, isApproved, favorOfProduct, favorOfMethod, costOf, ruleOf, layout, cardYield, setPrint, signs365Prefixes };
