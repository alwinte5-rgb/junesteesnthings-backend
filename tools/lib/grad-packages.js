'use strict';

/* GRAD PACKAGES (owner, 2026-12-07). The old grad page's bundles, brought back
 * for the Grad Era page with more added, and priced from the quote form: "I
 * would like to use our prices we currently have in the quote form to
 * determine prices." Nothing is switched on yet ("dont activate anything right
 * now we still have to configure some things and add the products and make
 * sure they have a place in the designer").
 *
 * The packages themselves are page data: the `packages` block of the
 * graduation page in public/assets/data/occasion-pages.json. Each item in a
 * package names a key in ITEMS below, which says how the quote form prices it.
 *
 * WHAT A PACKAGE COSTS
 *   The sum of what the quote form charges for each item in it, worked out by
 *   the quote form's own engine on the live catalogue:
 *     - a catalogue item (stole, shirt, big head, button, standee, tumbler) by
 *       priceLine(), the one engine every quote line goes through, with the
 *       add-ons its decoration attaches by itself (Signs365 delivery, once an
 *       order, claimed by the first item that needs it, as the quote form does);
 *     - a sized sign (yard sign, banner, floor graphic) by quote-signs.js
 *       priceSign(), the save path's own call, with Signs365 delivery on the
 *       first sign only.
 *   DESIGN (owner, 2026-12-12: "can we add it once per the whole grad
 *   order? I think we should add a small fee inside the party favors").
 *   Every package is designed for the customer (the page says so):
 *     - a party favor carries its design inside its own set price, $8 a set
 *       (tools/lib/party-favors.js DESIGN_FEE), so a favor ordered on its
 *       own never pays $30;
 *     - everything else (shirts, stoles, signs, big heads) takes ONE $30
 *       setup fee (server.js design_setup; owner, 2026-12-12: "Call the $30
 *       a setup fee"), on the package's first item that is not a favor, as
 *       the quote form's "Add a package" puts it there. A package of favors
 *       only has none. On a quote it is once for the whole grad order: "Add
 *       a package" leaves it off when the quote already has design work.
 *   A package with a `discount` (owner, 2026-12-09: favor packages are "10%
 *   off the items") takes that percent off its items; the once-an-order
 *   charges inside them (delivery, design) are passed on as they are, and the
 *   result is rounded DOWN to the dollar, so the saving is never under the
 *   percent. A package without one costs what the same items cost on a quote.
 *
 * ON THE QUOTE FORM (owner, 2026-12-09: "they should auto calculate or allow
 *   a package to be added")
 *   - "Add a package" puts a package's items on the quote as lines
 *     (pickerFor), each priced by the form as any line is.
 *   - A quote holding every item of a discounted package, however its lines
 *     got there, is priced as the package: matchDeals() works out the saving
 *     from the quote's own lines, the form shows it in the quote's discount
 *     as it goes, and the save works it out again from the saved lines and
 *     stores it in the quote's ordinary discount, which every total, the
 *     deposit and the Stripe charge read. One function, run by both, so the
 *     form and the save cannot disagree. Ordering the same items one by one
 *     therefore costs the same as the package.
 *   - Both only while the packages block is switched on.
 *   An item the quote form cannot price (not in the catalogue yet,
 *   switched off, or under its minimum) leaves the package with NO price, and
 *   the owner's page names the item and the reason. A missing price never
 *   reads as $0.
 *
 * WHERE THE PRICES SHOW
 *   /admin/grad-packages (owner only): every package, line by line, with the
 *   math, so the owner sees it before any price goes live.
 *   /api/grad-packages: the complete packages' totals, for the graduation
 *   page's package cards. It answers only once the page's packages block is
 *   switched on ("live": true); until then it is a 404.
 */

const fs = require('node:fs');
const path = require('node:path');
const QSIGNS = require('./quote-signs');
const PF = require('./party-favors');
const CUT = require('./cutouts');
const { escHtml: esc } = require('./html-escape');

const DATA = path.join(__dirname, '..', '..', 'public', 'assets', 'data', 'occasion-pages.json');
const PAGE = 'occasions/graduation-prom-chicago.html';

/* How the quote form prices each item a package can hold.
 *   product: the catalogue product, by id where the site already links it
 *            (page-blocks.json p12, p21, p188, p539), else by exact name;
 *   method:  the decoration it is quoted with, by exact title. Left out for
 *            an item whose only decoration carries the whole price (the
 *            stole, the shop's tumbler);
 *   sign/spec: a sized sign, priced from its size by quote-signs.js.
 * An item with none of these is not on the quote form yet: the owner adds it
 * to the designer first (owner, 2026-12-07), then names it here. */
/** A party favor set, priced by its own all-in price list. `favor`: its
 *  design is inside that price (party-favors.js DESIGN_FEE), so it takes no
 *  setup fee. */
function favor(key) {
  const f = PF.FAVORS[key];
  return { one: f.one, many: f.many, product: { name: f.product }, method: f.method, favor: true };
}

const ITEMS = {
  stole:       { one: 'graduation stole', many: 'graduation stoles', product: { id: 539 } },
  tee:         { one: 'custom tee', many: 'custom tees', product: { id: 12 }, method: 'DTF Printing' },
  hoodie:      { one: 'custom hoodie', many: 'custom hoodies', product: { id: 21 }, method: 'DTF Printing' },
  buttons:     { one: 'photo button, 3 in', many: 'photo buttons, 3 in', product: { name: '3in Buttons' },
                 method: '3in Button — Personalised (every button different)' },
  tumbler:     { one: 'photo tumbler', many: 'photo tumblers',
                 product: { name: 'White Skinny Sublimation Tumbler with Straw — 18.5 oz' } },
  big_head:    { one: 'big head cutout, 18 in', many: 'big head cutouts, 18 in', product: { id: 188 },
                 method: 'Big Head Cutout — 18in, singles' },
  /* The bigger heads and the full-sheet packs (owner, 2026-12-14: "big heads
     18in is there but the larger ones ... are missing"), by the price lists
     tools/add-cutouts.js keeps: the 24in one at a time (two at the least, her
     "two for 80"), and a pack's quantity is a number of packs. */
  big_head_24: { one: 'big head cutout, 24 in', many: 'big head cutouts, 24 in', product: { id: 188 },
                 method: 'Big Head Cutout — 24in, singles' },
  big_head_18_pack: { one: `pack of ${CUT.packSizeFor(18)} big head cutouts, 18 in`, many: `packs of ${CUT.packSizeFor(18)} big head cutouts, 18 in`,
                 product: { id: 188 }, method: `Big Head Cutout — 18in, ${CUT.packSizeFor(18)}-pack (full sheet)` },
  big_head_24_pack: { one: `pack of ${CUT.packSizeFor(24)} big head cutouts, 24 in`, many: `packs of ${CUT.packSizeFor(24)} big head cutouts, 24 in`,
                 product: { id: 188 }, method: `Big Head Cutout — 24in, ${CUT.packSizeFor(24)}-pack (full sheet)` },
  big_head_36_pack: { one: `pack of ${CUT.packSizeFor(36)} big head cutouts, 36 in`, many: `packs of ${CUT.packSizeFor(36)} big head cutouts, 36 in`,
                 product: { id: 188 }, method: `Big Head Cutout — 36in, ${CUT.packSizeFor(36)}-pack (full sheet)` },
  standee:     { one: 'life-size standee', many: 'life-size standees', product: { name: 'Full Body Cutouts' },
                 method: 'Full Body Cutout — single-sided' },
  /* A yard sign comes without a stake (owner, 2026-12-07: "they do not come
     with stakes we have to add them seperately"), so a package's sign has one. */
  yard_sign:   { one: 'yard sign with stake, 18 x 12 in', many: 'yard signs with stakes, 18 x 12 in', sign: 'yard_sign', spec: { size: '18x12', mat: '4s', up: ['stake'] } },
  yard_sign_24: { one: 'yard sign with stake, 24 x 18 in', many: 'yard signs with stakes, 24 x 18 in', sign: 'yard_sign', spec: { size: '24x18', mat: '4s', up: ['stake'] } },
  banner_4x2:  { one: 'banner, 4 x 2 ft', many: 'banners, 4 x 2 ft', sign: 'banner', spec: { w: 4, h: 2, mat: '13', hang: 'grommets' } },
  banner_6x3:  { one: 'banner, 6 x 3 ft', many: 'banners, 6 x 3 ft', sign: 'banner', spec: { w: 6, h: 3, mat: '13', hang: 'grommets' } },
  floor_decal: { one: 'floor decal, 3 x 3 ft', many: 'floor decals, 3 x 3 ft', sign: 'wall_floor', spec: { w: 36, h: 36, mat: 'footprints' } },
  /* Wedding signs and the photo canvas (owner, 2026-12-14: weddings "want
     more elegant things like ... welcome signs"; she picked acrylic and
     poster, "the canvas can be for something else like a wedding photo").
     Foam board waits: one sign on a Signs365 sheet is $180, and her cheaper
     way (a $2.50 board with a Signs365 sticker) is not priced anywhere yet. */
  /* Foam board mounted in the shop (owner, 2026-12-15: "Make a 18x24
     version and a 20x30 version"; sign-families.js foam_home). */
  welcome_foam_18: { one: 'foam board welcome sign, 18 x 24 in', many: 'foam board welcome signs, 18 x 24 in', sign: 'rigid_sign', spec: { size: '24x18', mat: 'foam_home' } },
  welcome_foam_20: { one: 'foam board welcome sign, 20 x 30 in', many: 'foam board welcome signs, 20 x 30 in', sign: 'rigid_sign', spec: { size: '30x20', mat: 'foam_home' } },
  welcome_acrylic_18: { one: 'acrylic welcome sign, 18 x 24 in', many: 'acrylic welcome signs, 18 x 24 in', sign: 'photo_panel', spec: { w: 18, h: 24, mat: 'acrylic' } },
  welcome_acrylic_24: { one: 'acrylic welcome sign, 24 x 36 in', many: 'acrylic welcome signs, 24 x 36 in', sign: 'photo_panel', spec: { w: 24, h: 36, mat: 'acrylic' } },
  welcome_poster_18: { one: 'poster welcome sign, 18 x 24 in', many: 'poster welcome signs, 18 x 24 in', sign: 'photo_panel', spec: { w: 18, h: 24, mat: 'poster' } },
  welcome_poster_24: { one: 'poster welcome sign, 24 x 36 in', many: 'poster welcome signs, 24 x 36 in', sign: 'photo_panel', spec: { w: 24, h: 36, mat: 'poster' } },
  photo_canvas_20: { one: 'photo canvas, 20 x 16 in', many: 'photo canvases, 20 x 16 in', sign: 'stretched_canvas', spec: { size: '20x16', mat: 'canvas' } },
  photo_canvas_24: { one: 'photo canvas, 24 x 18 in', many: 'photo canvases, 24 x 18 in', sign: 'stretched_canvas', spec: { size: '24x18', mat: 'canvas' } },
  /* A photo paddle fan is the 12in big head, a face on a stick (owner,
     2026-12-07: "Paddle fans option a"). */
  paddle_fans: { one: 'photo paddle fan (12 in big head)', many: 'photo paddle fans (12 in big heads)', product: { id: 188 },
                 method: 'Big Head Cutout — 12in, singles' },
  /* Party favors, sold as SETS at the owner's prices (tools/lib/party-favors.js,
     2026-12-08): a package's quantity is a number of sets. */
  sticker_sheet: favor('sticker_sheet'),
  photo_magnets: favor('photo_magnets'),
  gable_boxes: favor('gable_boxes'),
  koozies:     favor('koozies'),
  bottle_wraps: favor('bottle_labels'),
  /* Not on the quote form yet: the arch waits on a stand that holds in the
     wind (owner, 2026-12-08: "leave that closed for now"). */
  arch:        { one: 'grad arch backdrop, 6 ft', many: 'grad arch backdrops, 6 ft' },
};
/* The whole favor template library (tools/lib/party-favors.js LIBRARY), each
   printed-only set under its own key and the filled set under key_filled, so
   a package can hold any of them, in any season. */
for (const key of PF.LIBRARY_KEYS) {
  if (ITEMS[key]) throw new Error(`grad packages: item ${key} is defined twice`);
  ITEMS[key] = favor(key);
}

/* The Signs365 delivery add-ons, server.js S365_SHIP_CODES (the test holds the two together). */
const S365_SHIP = ['cutout_ship', 'cutout_ship_sat', 'cutout_ship_large'];

const MAX_PACKAGES = 24;
const MAX_ITEMS = 12;
const MAX_QTY = 500;
const MAX_DISCOUNT = 30;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;

const round2 = (n) => Math.round(n * 100) / 100;
const money = (n) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** "4 custom tees" / "1 graduation stole". */
function itemText(key, qty) {
  const it = ITEMS[key];
  return `${qty} ${qty === 1 ? it.one : it.many}`;
}

/** Every problem with a packages block, as readable lines ([] when sound).
 *  Checked by the page builder on every run, switched on or not, so a typo is
 *  caught the day it is typed rather than the day the block goes live. */
function validate(block, where = PAGE) {
  const bad = [];
  if (!block || typeof block !== 'object' || Array.isArray(block)) return [`${where}: "packages" must be an object`];
  if (typeof block.live !== 'boolean') bad.push(`${where}: packages.live must be true or false`);
  for (const k of ['h2', 'intro']) if (typeof block[k] !== 'string' || !block[k].trim() || block[k].length > 300) bad.push(`${where}: packages.${k} must be 1-300 characters`);
  if (!Array.isArray(block.list) || !block.list.length || block.list.length > MAX_PACKAGES) {
    bad.push(`${where}: packages.list must hold 1-${MAX_PACKAGES} packages`);
    return bad;
  }
  const ids = new Set();
  for (const [i, p] of block.list.entries()) {
    const at = `${where}: package ${i + 1}`;
    if (!p || typeof p !== 'object') { bad.push(`${at} is not an object`); continue; }
    if (!ID_RE.test(String(p.id))) bad.push(`${at}: id ${JSON.stringify(p.id)} must be lower-case letters, digits and dashes`);
    else if (ids.has(p.id)) bad.push(`${at}: id "${p.id}" is used twice`);
    else ids.add(p.id);
    for (const [k, max] of [['name', 60], ['group', 30], ['blurb', 160]]) {
      if (typeof p[k] !== 'string' || !p[k].trim() || p[k].length > max) bad.push(`${at}: ${k} must be 1-${max} characters`);
    }
    if (p.discount !== undefined && !(Number.isInteger(p.discount) && p.discount >= 1 && p.discount <= MAX_DISCOUNT)) {
      bad.push(`${at}: discount ${JSON.stringify(p.discount)} must be a whole percent from 1 to ${MAX_DISCOUNT}`);
    }
    /* A discounted package is found on a quote by its lines' products
       (matchDeals); a sized sign is known by its size, not its product, so a
       discounted package cannot hold one. */
    if (p.discount && Array.isArray(p.items) && p.items.some((it) => Array.isArray(it) && has(ITEMS, it[0]) && ITEMS[it[0]].sign)) {
      bad.push(`${at}: a package with a discount cannot hold a sized sign (the quote form could not tell it is the package)`);
    }
    if (!Array.isArray(p.items) || !p.items.length || p.items.length > MAX_ITEMS) { bad.push(`${at}: items must hold 1-${MAX_ITEMS} items`); continue; }
    for (const it of p.items) {
      const [key, qty] = Array.isArray(it) ? it : [];
      if (!(typeof key === 'string' && has(ITEMS, key))) bad.push(`${at}: unknown item ${JSON.stringify(key)} (tools/lib/grad-packages.js ITEMS)`);
      if (!(Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY)) bad.push(`${at}: quantity ${JSON.stringify(qty)} must be a whole number from 1 to ${MAX_QTY}`);
    }
  }
  return bad;
}

/** The graduation page's packages block. The page data is parsed once and
 *  kept until the file changes (its time and size), so the public price feed
 *  and every quote form send cost a stat, not a read and parse of the whole
 *  file. Callers must not change what it returns. */
const parsed = new Map();
function block(file = DATA) {
  const st = fs.statSync(file);
  const hit = parsed.get(file);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.blk;
  const page = JSON.parse(fs.readFileSync(file, 'utf8')).pages.find((p) => p.path === PAGE);
  const blk = page && page.packages ? page.packages : null;
  parsed.set(file, { mtimeMs: st.mtimeMs, size: st.size, blk });
  return blk;
}

/** [{ id, name }] of every package, for the quote form's grad questions;
 *  [] if the page data cannot be read (the enquiry still goes through). */
function packageNames(file = DATA) {
  try {
    const blk = block(file);
    return blk && Array.isArray(blk.list) ? blk.list.map((p) => ({ id: String(p.id), name: String(p.name) })) : [];
  } catch (err) {
    console.error('grad packages: page data unreadable:', err.message);
    return [];
  }
}

/* A catalogue item as a quote line holds it: { prod, method, allIn }, or
   { why } when the quote form cannot. allIn: the product's one decoration
   carries the whole price (the stole, the favors), so the product alone
   names the item on a quote. The same test as server.js allInMethods(): a
   shop product at $0 whose only decoration is an "All-in" one. A garment
   with a single ordinary decoration is NOT all-in: the form must still pick
   that decoration on its line (found 2026-12-12: a DTF-only tee was added
   with no decoration). */
function resolve(key, catalog) {
  const it = ITEMS[key];
  if (!it.product) return { why: 'Not on the quote form yet. Add it to the designer, then name it in tools/lib/grad-packages.js.' };
  const cat = catalog || {};
  const products = Array.isArray(cat.products) ? cat.products : [];
  const methods = Array.isArray(cat.methods) ? cat.methods : [];
  const prod = it.product.id != null
    ? products.find((p) => String(p.id) === String(it.product.id))
    : products.find((p) => p.name === it.product.name);
  if (!prod) return { why: `Not in the quote form's catalogue (${it.product.id != null ? '#' + it.product.id : it.product.name}).` };
  const ids = Array.isArray(prod.printing_ids) ? prod.printing_ids.map(String) : [];
  let method = null;
  if (it.method) method = methods.find((m) => m.title === it.method) || null;
  else if (ids.length === 1) method = methods.find((m) => String(m.id) === ids[0]) || null;
  if (!method) return { why: it.method ? `The quote form has no "${it.method}" decoration.` : `${prod.name} has no single decoration to price it with.` };
  if (method.active === false || method.active === 0 || method.use_for_quoting === false || method.use_for_quoting === 0) {
    return { why: `The "${method.title}" decoration is switched off for quotes.` };
  }
  const allIn = prod.supplier === 'shop' && !(Number(prod.price) > 0) && ids.length === 1 && ids[0] === String(method.id) &&
    /^All-in\b/.test(String(method.title || ''));
  return { prod, method, allIn };
}

/* One item, priced the way the quote form prices it. `state` carries what is
   charged once an order across the package: Signs365 delivery on the first
   sign, and each once-an-order add-on on the first line that attaches it.
   `sizeMix` ({ size: pieces }, the quote form's size boxes) adds the bigger
   sizes' upcharges, as a quote line with sizes is charged (the occasion
   toolkit asks shirt sizes, tools/lib/kit.js); packages leave it out. */
function priceItem(key, qty, env, state, sizeMix = null) {
  const it = ITEMS[key];
  const base = { key, qty, text: itemText(key, qty) };
  const miss = (why) => ({ ...base, ok: false, why });
  if (it.sign) {
    /* One Signs365 delivery a package, shared with the cutouts and favors
       (server.js S365_SHIP_CODES): whichever comes first carries it. */
    const r = env.priceSign(it.sign, it.spec, qty, !state.signFreight && !S365_SHIP.some((c) => state.shared.has(c)));
    if (!r || !r.ok) return miss((r && r.error) || 'The quote form cannot price this sign.');
    if (r.freight && !r.oversized) { state.signFreight = true; state.shared.add('cutout_ship'); }
    return { ...base, ok: true, each: r.each, total: round2(r.each * qty), how: r.text, fees: Number(r.freight) || 0,
      note: r.freight ? `includes ${money(r.freight)} supplier delivery, once an order` : '' };
  }
  const found = resolve(key, env.catalog);
  if (!found.prod) return miss(found.why);
  const { prod, method } = found;
  /* A decoration's minimum order (min_order_qty) is the engine's to apply,
     as it charges it on a quote, so it is not checked again here. */
  /* The add-ons the decoration attaches by itself (auto: 'method'), once an
     order where the quote form charges them once. Screens are screen printing
     only and are not switched on (server.js SCREEN_FEES_LIVE). */
  const addons = [];
  for (const a of env.addonsFor(method.title)) {
    if (a.auto !== 'method' || a.code === 'screens') continue;
    if (a.orderShared) {
      if (state.shared.has(a.code)) continue;
      state.shared.add(a.code);
      if (S365_SHIP.includes(a.code)) state.signFreight = true;
    }
    addons.push({ code: a.code, label: a.label, kind: a.kind, rate: a.rate });
  }
  const r = env.priceLine({ product: prod, method, qty, addons, blankTiers: env.blankTiers, sizeMix,
    prints: [{ loc: 'front', method, colours: '' }] });
  const total = r ? Number(r.lineTotal) : NaN;
  if (!(total > 0)) return miss(`The quote form gives ${prod.name} no price at ${qty}.`);
  const once = addons.filter((a) => a.kind === 'once');
  return { ...base, ok: true, each: round2(total / qty), total: round2(total), how: `${prod.name} · ${method.title}`,
    fees: round2(once.reduce((s, a) => s + Number(a.rate || 0), 0)),
    note: once.length ? `includes ${once.map((a) => `${a.label} ${money(Number(a.rate || 0))}`).join(', ')}, once an order` : '' };
}

/** A package's price from its priced lines: the items less `pct` percent,
 *  the once-an-order charges (`fees`: delivery, design) passed on
 *  undiscounted, rounded DOWN to the dollar. { subtotal, saving, total }. */
function discounted(lines, pct) {
  const subtotal = round2(lines.reduce((s, l) => s + l.total, 0));
  if (!pct) return { subtotal, saving: 0, total: subtotal };
  const items = round2(lines.reduce((s, l) => s + l.total - (l.fees || 0), 0));
  const total = Math.floor(round2(subtotal - items * pct / 100) + 1e-9);
  return { subtotal, saving: round2(subtotal - total), total };
}

/** Every package priced: [{ id, name, group, blurb, lines, complete,
 *  discount, subtotal, saving, total }]. total is what the package sells for.
 *  env: { catalog, priceLine, addonsFor, blankTiers, design, priceSign? };
 *  design is the quote form's setup fee add-on (design_setup: { label, rate }), the
 *  design a package with anything but favors is charged. */
function priceAll(list, env) {
  const e = { priceSign: QSIGNS.priceSign, ...env };
  return list.map((p) => {
    const state = { signFreight: false, shared: new Set() };
    const lines = p.items.map(([key, qty]) => priceItem(key, qty, e, state));
    /* One setup fee a package, for its items that are not favors (owner,
       2026-12-12): a favor's design is inside its price, so a package of
       favors only takes none. */
    if (p.items.some(([key]) => !ITEMS[key].favor)) {
      const d = e.design;
      lines.push(d && Number(d.rate) > 0
        ? { key: 'design', qty: 1, text: 'Setup fee: the photo, names and colors put on everything', ok: true, each: Number(d.rate),
            total: round2(Number(d.rate)), how: `${d.label}, once an order`, fees: round2(Number(d.rate)), note: '' }
        : { key: 'design', qty: 1, text: 'Setup fee', ok: false, why: 'The quote form has no setup fee to price it with.' });
    }
    const complete = lines.every((l) => l.ok);
    const pct = p.discount || 0;
    const sums = complete ? discounted(lines, pct) : { subtotal: null, saving: null, total: null };
    return { id: p.id, name: p.name, group: p.group, blurb: p.blurb, lines, complete, discount: pct, ...sums };
  });
}

/** The discounted packages a quote can be priced as, each item as a saved
 *  quote line holds it: [{ id, name, pct, items: [{ product, method, qty }] }].
 *  product null with a method: a cutout (picked as the product, saved with
 *  no product); method null: an all-in item, known by its product alone. A
 *  package with an item the quote form cannot hold is left out: no quote can
 *  hold all of it. isCut(method): server.js SUPPLIER_PRODUCT_RE. */
function dealsFor(list, catalog, isCut = () => false) {
  const out = [];
  for (const p of list || []) {
    if (!p.discount) continue;
    const items = [];
    for (const [key, qty] of p.items) {
      const r = ITEMS[key].sign ? { why: 'sign' } : resolve(key, catalog);
      if (!r.prod) break;
      items.push(r.allIn ? { product: r.prod.id, method: null, qty }
        : isCut(r.method) ? { product: null, method: r.method.id, qty }
          : { product: r.prod.id, method: r.method.id, qty });
    }
    if (items.length === p.items.length) out.push({ id: p.id, name: p.name, pct: p.discount, items });
  }
  return out;
}

/* matchDeals: the package prices a quote's lines earn. ES5 and needing
 * nothing outside itself, because the quote form runs this very source
 * (server.js puts matchDeals.toString() in the page): the figure the form
 * shows and the one the save stores come from one function.
 *   lines: [{ product, methods, qty, value }], one per REQUIRED line; value
 *          is the line's total less its once-an-order charges (delivery,
 *          design), which no package discounts.
 *   deals: dealsFor()'s list.
 * Each whole copy of a package on the quote, the package with the most
 * pieces first (then the page's order), takes its items' pieces from the
 * lines (a piece counts for one package only). Biggest first because levels
 * nest: Open Bar holds all of Toast's items, and in page order a quote of
 * Open Bar's items was priced as Toast plus extras (found by the test of
 * every package, 2026-12-12). Each copy saves `pct` percent of the value of
 * its pieces, rounded so that
 * part of the quote comes to a whole dollar, as the package's own price
 * does (discounted(); the charges left out are whole dollars). The value is
 * the quote's own, so a typed price is discounted as typed.
 * { saving, names, note }: note is the quote's discount reason, which the
 * customer reads. */
function matchDeals(lines, deals) {
  var r2 = function (n) { return Math.round(n * 100) / 100; };
  var left = [], i, j, x;
  for (i = 0; i < lines.length; i++) left.push(Math.max(0, Math.floor(Number(lines[i].qty) || 0)));
  var fits = function (ln, it) {
    if (it.product == null ? ln.product != null : String(ln.product) !== String(it.product)) return false;
    if (it.method == null) return true;
    var ms = ln.methods || [];
    for (var k = 0; k < ms.length; k++) if (String(ms[k]) === String(it.method)) return true;
    return false;
  };
  var saving = 0, found = [], order = [];
  for (i = 0; i < (deals || []).length; i++) {
    var pcs = 0;
    for (j = 0; j < deals[i].items.length; j++) pcs += Number(deals[i].items[j].qty) || 0;
    order.push({ deal: deals[i], pcs: pcs, at: i });
  }
  order.sort(function (a, b) { return b.pcs - a.pcs || a.at - b.at; });
  for (var d = 0; d < order.length; d++) {
    var deal = order[d].deal, copies = 0;
    while (copies < 100) {
      var take = left.slice(), value = 0, whole = true;
      for (j = 0; j < deal.items.length && whole; j++) {
        var it = deal.items[j], need = it.qty;
        for (x = 0; x < lines.length && need > 0; x++) {
          if (!take[x] || !fits(lines[x], it)) continue;
          var n = Math.min(need, take[x]);
          take[x] -= n; need -= n;
          value += Number(lines[x].value) / Number(lines[x].qty) * n;
        }
        if (need > 0) whole = false;
      }
      if (!whole) break;
      left = take; copies++;
      value = r2(value);
      saving += r2(value - Math.floor(r2(value - value * deal.pct / 100) + 1e-9));
    }
    if (copies) found.push({ name: deal.name, pct: deal.pct, copies: copies });
  }
  var names = found.map(function (f) { return f.copies > 1 ? f.name + ' x' + f.copies : f.name; });
  var note = !found.length ? ''
    : found.length === 1 ? 'Package price: ' + names[0] + ' (' + found[0].pct + '% off the items)'
      : 'Package prices: ' + names.join(', ');
  return { saving: r2(saving), names: names, note: note.length > 120 ? note.slice(0, 119) + '…' : note };
}

/** The quote's discount once its package price is worked out: the save
 *  route's rule (the form's pkgSync mirrors it as the quote is typed).
 *    lines: matchDeals' lines, for the quote's REQUIRED lines that are not
 *           priced on a contract (a contract price is its own deal);
 *    deals: dealsFor(), EMPTY while packages are off or the catalogue is
 *           down, and then the posted discount stands as it is (a package
 *           quote re-saved meanwhile keeps the discount it was sent with);
 *    auto:  the form filled the discount in itself (discount_auto=package);
 *    discount: { kind, value, note } as posted;
 *    off:   the quote's "No package price" box (owner, 2026-12-12).
 *  A package saving replaces a discount the form filled in or an empty one;
 *  one the owner typed stands. A filled-in one whose lines no longer make a
 *  package goes, and so does one on a quote with its package price off.
 *  { kind, value, note, priced }: priced, the saving is the package's, worked
 *  out here (no helper's price change). */
function applyPackagePrice(lines, deals, auto, discount, off = false) {
  const as = { kind: discount.kind, value: discount.value, note: discount.note, priced: false };
  if (!Array.isArray(deals) || !deals.length) return as;
  if (off) return auto ? { kind: 'amt', value: 0, note: '', priced: false } : as;
  const deal = matchDeals(lines, deals);
  if (deal.saving > 0 && (auto || !(Number(discount.value) > 0))) return { kind: 'amt', value: deal.saving, note: deal.note, priced: true };
  if (auto) return { kind: 'amt', value: 0, note: '', priced: false };
  return as;
}

/** The quote form's "Add a package" list: every package whose items the
 *  form can hold, each item as the form fills a line in:
 *  [{ id, name, group, pct, lines: [{ p, method?, sign?, design?, qty, name }] }].
 *  p is the product list's value (an id, or cut:<method id> for a cutout);
 *  method a garment's decoration on the front; sign the sizer's saved choice
 *  ({ kind, size | w, h, mat, hang?, up }); design the design tier a package
 *  puts on its first item that is not a favor (none in a package of favors
 *  only); name the item as the page words it
 *  ("2 chip bags ..."), for the form to say which is missing. opts: { isCut(method),
 *  signProduct(kind) -> a product id for that sized sign, or null }. */
function pickerFor(list, catalog, opts) {
  const isCut = opts.isCut || (() => false);
  const out = [];
  for (const p of list || []) {
    const lines = [];
    for (const [key, qty] of p.items) {
      const it = ITEMS[key];
      const name = itemText(key, qty);
      if (it.sign) {
        const pid = opts.signProduct(it.sign);
        if (pid == null) break;
        lines.push({ p: String(pid), sign: { kind: it.sign, up: [], ...it.spec }, qty, name });
        continue;
      }
      const r = resolve(key, catalog);
      if (!r.prod) break;
      lines.push(isCut(r.method) ? { p: 'cut:' + r.method.id, qty, name }
        : r.allIn ? { p: String(r.prod.id), qty, name }
          : { p: String(r.prod.id), method: String(r.method.id), qty, name });
    }
    if (lines.length !== p.items.length) continue;
    const first = p.items.findIndex(([key]) => !ITEMS[key].favor);
    if (first !== -1) lines[first].design = 'design_setup';
    out.push({ id: p.id, name: p.name, group: p.group, pct: p.discount || 0, lines });
  }
  return out;
}

/** What the graduation page may show: complete packages only, price as money
 *  text. Nothing at all while the block is switched off. */
function publicPayload(blk, priced) {
  if (!blk || blk.live !== true) return null;
  return { packages: priced.filter((p) => p.complete && p.total > 0).map((p) => ({ id: p.id, price: p.total.toFixed(2) })) };
}

/* The owner's page: every package, line by line. */
function sheetHtml(blk, priced, catalogFailed) {
  const state = blk.live ? '<b style="color:#047857">ON</b>: the graduation page shows these packages and prices.'
    : '<b>OFF</b>: nothing here shows on the website yet.';
  const intro = `<p>${state} Each price is what the quote form charges for the same items today, worked out by the quote form's own engine, with one $30 setup fee for a package's shirts, stoles, signs and big heads (a party favor's design is inside its set price, $${PF.DESIGN_FEE} a set, so a package of favors only has no $30), less the package's discount where it has one. A package with an item the quote form cannot price has no price until that item is added.</p>
    <p>On the quote form, "Add a package" puts a package's items on the quote, and a quote holding every item of a discounted package gets the package price by itself, whether or not it was added as a package (only while packages are switched on).</p>
    <p>To change a package, edit the <code>packages</code> block of the graduation page in <code>public/assets/data/occasion-pages.json</code>. To change how an item is priced, edit <code>ITEMS</code> in <code>tools/lib/grad-packages.js</code>.</p>`;
  const warn = catalogFailed ? '<p style="color:#B91C1C"><b>The quote form\'s catalogue could not be loaded just now,</b> so catalogue items show as missing. Reload in a minute.</p>' : '';
  const cards = priced.map((p) => `<div class="card" style="margin:0 0 16px;padding:14px 16px">
      <h3 style="margin:0 0 2px">${esc(p.name)} <span style="font-weight:400;color:#6B7280">· ${esc(p.group)}</span></h3>
      <p style="margin:0 0 8px;color:#4B5563">${esc(p.blurb)}</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead><tr><th style="text-align:left">Item</th><th style="text-align:left">How the quote form prices it</th><th style="text-align:right">Each</th><th style="text-align:right">Total</th></tr></thead>
        <tbody>${p.lines.map((l) => l.ok
          ? `<tr><td>${esc(l.text)}</td><td>${esc(l.how)}${l.note ? `<br><small>${esc(l.note)}</small>` : ''}</td><td style="text-align:right">${money(l.each)}</td><td style="text-align:right">${money(l.total)}</td></tr>`
          : `<tr style="background:#FEF2F2"><td>${esc(l.text)}</td><td colspan="3"><b>No price:</b> ${esc(l.why)}</td></tr>`).join('')}</tbody>
        <tfoot>${p.complete && p.discount ? `<tr><td colspan="3" style="text-align:right">Items on a quote</td><td style="text-align:right">${money(p.subtotal)}</td></tr>
          <tr><td colspan="3" style="text-align:right">${p.discount}% off the items (delivery and setup fee not discounted), rounded down to the dollar</td><td style="text-align:right">&minus;${money(p.saving)}</td></tr>` : ''}
          <tr><th colspan="3" style="text-align:right">Package price</th><th style="text-align:right">${p.complete ? money(p.total) : '<span style="color:#B91C1C">not priced yet</span>'}</th></tr></tfoot>
      </table>
    </div>`).join('\n');
  return intro + warn + cards;
}

/* Routes. deps: { requireAdmin, isOwner, adminPage, pageHeader, getCatalog,
   priceLine, addonsFor, blankTiers, design, rateLimit, dataFile }. rateLimit is the
   price feed's own per-IP budget; when it is spent the cards keep "Price on
   your quote". dataFile is for tests; the server reads the page data. */
function register(app, deps) {
  const file = deps.dataFile || DATA;
  const env = async () => {
    const catalog = await deps.getCatalog();
    return { catalog, failed: !!(catalog && catalog.failed),
      env: { catalog, priceLine: deps.priceLine, addonsFor: deps.addonsFor, blankTiers: deps.blankTiers, design: deps.design } };
  };

  app.get('/admin/grad-packages', deps.requireAdmin, async (req, res) => {
    if (!deps.isOwner()) return res.status(403).send('Only the owner can see package prices.');
    try {
      const blk = block(file);
      const bad = validate(blk);
      if (bad.length) throw new Error(bad.join('; '));
      const { env: e, failed } = await env();
      const body = deps.pageHeader('Grad packages', 'Priced from the quote form, line by line') + sheetHtml(blk, priceAll(blk.list, e), failed);
      res.set('Cache-Control', 'no-store').send(deps.adminPage('Grad packages', body));
    } catch (err) {
      console.error('grad packages page:', err.message);
      res.status(500).send('The grad packages could not be priced. The error is in the server log.');
    }
  });

  /* The page's cards ask for their prices here. Cached briefly: the
     catalogue itself is cached for 10 minutes (server.js getCatalog). When
     the cache runs out, the first request prices the packages and any that
     arrive meanwhile wait for that one result. */
  let cache = { at: 0, body: null };
  let pricing = null;
  const reprice = (blk) => {
    if (!pricing) {
      pricing = env().then(({ env: e, failed }) => {
        if (failed) return null;
        const body = publicPayload(blk, priceAll(blk.list, e));
        cache = { at: Date.now(), body };
        return body;
      }).finally(() => { pricing = null; });
    }
    return pricing;
  };
  const limit = deps.rateLimit || ((req, res, next) => next());
  app.get('/api/grad-packages', limit, async (req, res) => {
    try {
      const blk = block(file);
      if (!blk || blk.live !== true || validate(blk).length) return res.status(404).json({ error: 'Not found' });
      let body = cache.body;
      if (!body || Date.now() - cache.at > 5 * 60 * 1000) body = await reprice(blk);
      if (!body) return res.status(503).json({ error: 'Prices are not available right now.' });
      res.set('Cache-Control', 'public, max-age=300').json(body);
    } catch (err) {
      console.error('grad packages api:', err.message);
      res.status(503).json({ error: 'Prices are not available right now.' });
    }
  });
}

module.exports = { ITEMS, PAGE, MAX_QTY, MAX_DISCOUNT, itemText, discounted, validate, block, packageNames, resolve, priceItem, priceAll,
  dealsFor, matchDeals, applyPackagePrice, pickerFor, publicPayload, sheetHtml, register };
