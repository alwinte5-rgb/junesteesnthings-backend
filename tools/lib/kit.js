'use strict';

/* THE OCCASION TOOLKIT (owner, 2026-12-12: "I dont want to limit this tool.
 * ... toolkit type. occasion cards on the front once chosen, designs are
 * shown, package is built, all products chosen will use the same design.
 * Charge setup fee. finalize price. allow them to pay.")
 *
 * This file is the toolkit's data and prices. Nothing here is switched on:
 * the public routes answer 404 until KIT_ON (below) is true, and the owner
 * previews everything at /admin/api/kit meanwhile. Plan:
 * ~/.claude/plans/occasion-toolkit.md (step 2 of 7).
 *
 * OCCASIONS come from the designer's live designs (jt-occasion-feed.php,
 * read with the internal key and cached like the shop feed), plus the
 * occasions below that have their own questions, so an occasion with no
 * designs yet still has a card ("Design it for me"). A new occasion needs no
 * code: the first live design tagged with it adds its card.
 *
 * QUESTIONS are asked once and go on everything (owner: "Own questions per
 * occasion"): the grad's name and school, the couple, the loved one's dates.
 *
 * PRODUCTS are every item the quote form can price for a package
 * (tools/lib/grad-packages.js ITEMS), offered for every occasion; the ones
 * the occasion has designs for come first. Every product uses the ONE design
 * the customer picks; one with no version of it is adapted after payment,
 * which the setup fee covers (owner, 2026-12-12).
 *
 * PRICE (priceKit) is worked out by the quote form's own engine through
 * grad-packages.js priceItem(): shirts by priceLine() with their sizes,
 * signs by their size, favors as sets, one Signs365 delivery an order. Then:
 *   - ONE $30 setup fee (the quote form's design_setup) when anything but
 *     party favors is picked (a favor's design is inside its set price);
 *   - one of the owner's packages, when the picks hold one and the packages
 *     are switched on (matchDeals, the quote form's rule); otherwise
 *   - 10% off the items when 3 or more different products are picked
 *     (owner, 2026-12-12), the setup fee and delivery never discounted,
 *     rounded down to the dollar like a package.
 * The same function prices the page's running total and the quote the
 * toolkit makes, so what the customer watched is what they pay. Sales tax is
 * added on the quote, as on every quote.
 */

const GRADPKG = require('./grad-packages');
const FEEDS = require('./feed-cache');
const SPOTS = require('./spots');

/* The public toolkit is off until the owner switches it on. Not before step 4
   (the kit becomes a quote to pay): until then the page only prices. */
const KIT_ON = false;

const KIT_PCT = 10;          // 10% off the items...
const KIT_MIN_PRODUCTS = 3;  // ...at 3 or more different products
const MAX_PICKS = 12;
/* Photos sent with a kit: enough for a family's or a small team's faces; the
   quote page takes more after (tools/lib/quote-photos.js MAX_PHOTOS). */
const MAX_PHOTOS = 20;
const MAX_QTY = GRADPKG.MAX_QTY;
const FEED_URL = 'https://design.jtees.net/jt-occasion-feed.php';
const FEED_TTL = 10 * 60 * 1000;

const round2 = (n) => Math.round(n * 100) / 100;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const OCC_RE = /^[a-z0-9]+(-[a-z0-9]+){0,5}$/;
const KINDS = ['apparel', 'yard_sign', 'stole', 'banner', 'big_head', 'button', 'mug', 'favor', 'sticker', 'paddle_fan', 'sign', 'canvas'];

/* ── Questions ─────────────────────────────────────────────────────────── */

const q = (key, label, type = 'text', max = 80) => ({ key, label, type, max });
const NEED_BY = q('need_by', 'Need it by', 'date');
const COLORS = q('colors', 'Colors', 'text', 80);
/* The school's mascot, uploaded (owner, 2026-12-14: "I want them to be able
   to upload their school mascot. Make the field manatory", for graduation,
   prom and senior night). A file: its answer is the link of the picture the
   page uploaded, one of OUR quote-photos files (cleanAnswers). Required: the
   kit is not sent without it. */
const MASCOT = { ...q('mascot', 'School mascot', 'file', 500), required: true };
const GRAD = [q('name', "Grad's name"), q('school', 'School', 'text', 100), MASCOT, q('colors', 'School colors'),
  q('year', 'Class of', 'text', 4), q('event_date', 'Event date', 'date'), NEED_BY];
const QUESTIONS = {
  graduation: GRAD,
  prom: [q('name', 'Name'), q('school', 'School', 'text', 100), MASCOT, q('colors', 'Colors'), q('event_date', 'Prom date', 'date'), NEED_BY],
  'senior-night': [q('name', "Senior's name"), q('school', 'School', 'text', 100), MASCOT, q('activity', 'Sport or activity'),
    q('number', 'Jersey number', 'text', 4), q('colors', 'School colors'), q('event_date', 'Senior night date', 'date'), NEED_BY],
  wedding: [q('name', "Couple's names", 'text', 100), q('event_date', 'Wedding date', 'date'), COLORS, NEED_BY],
  birthday: [q('name', 'Birthday name'), q('age', 'Turning', 'text', 3), q('event_date', 'Party date', 'date'), COLORS, NEED_BY],
  /* Its own occasion, so a child's kit is never offered the drink sets a
     birthday has (owner, 2026-12-28). */
  'kids-birthday': [q('name', "Birthday child's name"), q('age', 'Turning', 'text', 3), q('theme', 'Party theme'),
    q('event_date', 'Party date', 'date'), COLORS, NEED_BY],
  'family-reunion': [q('name', 'Family name'), q('year', 'Reunion year', 'text', 4), q('place', 'City or place'),
    q('event_date', 'Reunion date', 'date'), COLORS, NEED_BY],
  memorial: [q('name', "Loved one's name", 'text', 100), q('dates', 'Born and passed (e.g. 1950 - 2026)', 'text', 40),
    q('event_date', 'Service date', 'date'), COLORS, NEED_BY],
};
/* Any other occasion. */
const GENERAL = [q('name', 'Event or name', 'text', 100), q('event_date', 'Event date', 'date'), COLORS, NEED_BY];
/* Card names for the occasions above that may have no designs yet (the
   feed names the rest). */
const NAMES = { graduation: 'Graduation', prom: 'Prom', 'senior-night': 'Senior night', wedding: 'Wedding',
  birthday: 'Birthday', 'kids-birthday': 'Kids birthday', 'family-reunion': 'Family reunion', memorial: 'Memorial' };

function questionsFor(occasion) { return has(QUESTIONS, occasion) ? QUESTIONS[occasion] : GENERAL; }

/* ── Products ──────────────────────────────────────────────────────────── */

/* Every toolkit product: a grad-packages ITEMS key, its card label, the
   design kind it is made in, and whether it asks shirt sizes.
   For the photo check (step 5; owner, 2026-12-12: "against EACH PRODUCT they
   pick ... same wording as designer"):
     photo  the size in inches a customer's photo prints on it, when the
            design they picked was not made for this product. Where the
            designer's ready-made designs have photo spots these are their
            typical spot (yard signs: about 16.75 x 13.5 on a 24 x 18; stoles
            about 4.6 x 7.2); a party favor's is its piece
            (tools/lib/party-favors.js); the rest are the shop's usual layout.
     print  the whole printed face, for a product made in several sizes: a
            design made for one size has its photo spot scaled to this one.
     dpi    the sharpness asked for: the designer's own target (php_connector
            jt_print_quality), 100 for banners seen from a distance, else 150.
     ownSpot  a design made for this product's kind is still not made at its
            size (a big head design is 18 in, a standee 6 ft; one favor design
            is one favor's piece), so the product's own spot is always used.
            Every favor is ownSpot (below). */
/* The favors the drink-and-liquor sets are for: never offered for a school
   occasion or a memorial (FAVORS_FOR_ADULTS). */
const ADULT_FAVORS = new Set(['shot_glasses', 'mini_liquor', 'liquor_bottle', 'party_bucket']);
const PRODUCTS = [
  { key: 'tee', label: 'T-shirts', kind: 'apparel', sizes: true, photo: [10, 12] },
  { key: 'hoodie', label: 'Hoodies', kind: 'apparel', sizes: true, photo: [10, 12] },
  { key: 'stole', label: 'Stoles', kind: 'stole', photo: [4.6, 7.2] },
  { key: 'yard_sign', label: 'Yard signs, 18 x 12 in, with stake', kind: 'yard_sign', print: [18, 12], photo: [12.5, 10] },
  { key: 'yard_sign_24', label: 'Yard signs, 24 x 18 in, with stake', kind: 'yard_sign', print: [24, 18], photo: [16.75, 13.5] },
  { key: 'big_head', label: 'Big head cutouts, 18 in', kind: 'big_head', photo: [15, 18] },
  /* The bigger heads and the full-sheet packs (owner, 2026-12-14). A head's
     face is about 5/6 of its height, as the 18in's 15 x 18; the print is the
     whole head (tools/lib/cutouts.js HEAD_RATIO), so a design made at 18 in
     has its photo spot scaled up. min: the 24in one at a time is sold two
     at the least (tools/add-cutouts.js). unit: a pack's quantity is packs. */
  { key: 'big_head_24', label: 'Big head cutouts, 24 in', kind: 'big_head', photo: [20, 24], print: [22.56, 24], min: 2 },
  { key: 'big_head_18_pack', label: 'Big head cutouts, 18 in, pack of 10', kind: 'big_head', photo: [15, 18], unit: 'pack' },
  { key: 'big_head_24_pack', label: 'Big head cutouts, 24 in, pack of 8', kind: 'big_head', photo: [20, 24], print: [22.56, 24], unit: 'pack' },
  { key: 'big_head_36_pack', label: 'Big head cutouts, 36 in, pack of 5', kind: 'big_head', photo: [30, 36], print: [33.83, 36], unit: 'pack' },
  { key: 'paddle_fans', label: 'Photo paddle fans', kind: 'paddle_fan', photo: [10, 12] },
  { key: 'standee', label: 'Life-size standees', kind: 'big_head', photo: [24, 72], ownSpot: true },
  { key: 'banner_4x2', label: 'Banners, 4 x 2 ft', kind: 'banner', print: [48, 24], photo: [18, 18], dpi: 100 },
  { key: 'banner_6x3', label: 'Banners, 6 x 3 ft', kind: 'banner', print: [72, 36], photo: [27, 27], dpi: 100 },
  { key: 'buttons', label: 'Photo buttons, 3 in', kind: 'button', photo: [3, 3] },
  { key: 'tumbler', label: 'Photo tumblers', kind: 'mug', photo: [4, 5] },
  { key: 'floor_decal', label: 'Floor decal, 3 x 3 ft', kind: 'sticker', photo: [24, 24], ownSpot: true },
  /* Wedding signs and photo canvases (owner, 2026-12-14). The photo spots are
     MY working sizes (a couple's photo on a sign, the whole face of a canvas). */
  /* The foam board pair (owner, 2026-12-15); a 20 x 30 sign's photo spot is
     2/3 of its short side, as the 18 x 24's 12 in. */
  { key: 'welcome_foam_18', label: 'Welcome sign, foam board, 18 x 24 in', kind: 'sign', photo: [12, 12], ownSpot: true },
  { key: 'welcome_foam_20', label: 'Welcome sign, foam board, 20 x 30 in', kind: 'sign', photo: [13, 13], ownSpot: true },
  { key: 'welcome_acrylic_18', label: 'Welcome sign, acrylic, 18 x 24 in', kind: 'sign', photo: [12, 12], ownSpot: true },
  { key: 'welcome_acrylic_24', label: 'Welcome sign, acrylic, 24 x 36 in', kind: 'sign', photo: [16, 16], ownSpot: true },
  { key: 'welcome_poster_18', label: 'Welcome sign, poster print, 18 x 24 in (paper, no board)', kind: 'sign', photo: [12, 12], ownSpot: true },
  { key: 'welcome_poster_24', label: 'Welcome sign, poster print, 24 x 36 in (paper, no board)', kind: 'sign', photo: [16, 16], ownSpot: true },
  { key: 'photo_canvas_20', label: 'Photo canvas, gallery wrapped, 20 x 16 in', kind: 'canvas', photo: [20, 16], ownSpot: true },
  { key: 'photo_canvas_24', label: 'Photo canvas, gallery wrapped, 24 x 18 in', kind: 'canvas', photo: [24, 18], ownSpot: true },
  /* Every party favor (owner, 2026-12-14: "a dropdown list for these ... show
     filled and unfilled"): the five first sets, then the whole template
     library (tools/lib/party-favors.js), each printed-only set and, where it
     has one, its filled set (key_filled). The page lists them in one
     dropdown by their base set. */
  ...favorProducts(),
];
function favorProducts() {
  const PF = require('./party-favors');
  /* The five first sets keep their grad-packages keys (bottle labels are
     ITEMS.bottle_wraps); the sticker sheet's photo is one of its stickers. */
  const first = [['photo_magnets', 'photo_magnets'], ['sticker_sheet', 'sticker_sheet', [3.5, 3.5]], ['bottle_wraps', 'bottle_labels'],
    ['gable_boxes', 'gable_boxes'], ['koozies', 'koozies']];
  return [...first, ...PF.LIBRARY_KEYS.map((k) => [k, k])].map(([key, src, photo]) => {
    const f = PF.FAVORS[src];
    const base = key.replace(/_filled$/, '');
    return { key, label: f.product, kind: 'favor', favor: true, base, filled: !!f.filled, adult: ADULT_FAVORS.has(base),
      blurb: String(f.description || ''), photo: photo || favorPiece(src) };
  });
}
/* One piece of a party favor: a sheet designed whole (the magnets) is split
   by its grid; a favor designed piece by piece is its print size. */
function favorPiece(key) {
  const f = require('./party-favors').FAVORS[key];
  if (!f || !Array.isArray(f.print_in)) throw new Error(`kit: favor ${key} has no print size`);
  const g = f.design === 'sheet' && Array.isArray(f.grid) ? f.grid : [1, 1];
  return [round2(f.print_in[0] / g[0]), round2(f.print_in[1] / g[1])];
}
const DPI_TARGET = 150;
for (const p of PRODUCTS) {
  if (!has(GRADPKG.ITEMS, p.key)) throw new Error(`kit: product ${p.key} is not a grad-packages item`);
  if (p.favor) p.ownSpot = true;
}
const PRODUCT = Object.fromEntries(PRODUCTS.map((p) => [p.key, p]));

/* The products each occasion offers (owner, 2026-12-14: "For weddings they
   want more elegant things like champagn glasses and welcome signs. Can we
   tailor the events to products"). Party favors are offered for every
   occasion, the drink sets only where FAVORS_FOR_ADULTS says. An occasion
   not named here offers every product but the wedding signs. */
const BIG_HEADS = ['big_head', 'big_head_24', 'big_head_18_pack', 'big_head_24_pack', 'big_head_36_pack'];
const PARTY = [...BIG_HEADS, 'paddle_fans', 'standee'];
const SIGNS = ['yard_sign', 'yard_sign_24', 'banner_4x2', 'banner_6x3'];
const WEDDING_SIGNS = ['welcome_foam_18', 'welcome_foam_20', 'welcome_acrylic_18', 'welcome_acrylic_24', 'welcome_poster_18', 'welcome_poster_24'];
const CANVAS = ['photo_canvas_20', 'photo_canvas_24'];
const FOR_OCCASION = {
  graduation: ['tee', 'hoodie', 'stole', ...SIGNS, ...PARTY, 'buttons', 'tumbler'],
  prom: ['tee', 'hoodie', ...SIGNS, ...PARTY, 'floor_decal', 'buttons', 'tumbler'],
  'senior-night': ['tee', 'hoodie', ...SIGNS, ...PARTY, 'buttons', 'tumbler'],
  wedding: [...WEDDING_SIGNS, ...CANVAS, 'floor_decal', 'tee', 'tumbler'],
  birthday: ['tee', 'hoodie', ...SIGNS, ...PARTY, 'buttons', 'tumbler', ...CANVAS],
  'kids-birthday': ['tee', 'hoodie', ...SIGNS, ...PARTY, 'buttons', 'tumbler', ...CANVAS],
  'family-reunion': ['tee', 'hoodie', ...SIGNS, ...PARTY, 'buttons', 'tumbler', ...CANVAS],
  memorial: ['tee', 'hoodie', 'buttons', 'paddle_fans', 'banner_4x2', 'banner_6x3', 'tumbler', ...CANVAS],
};
/* The drink sets (mini liquor, shot glasses, the Open Bar package) only at the
   occasions named here. An occasion the designer adds has none until it is
   added to this list: Church and Teams were offered them (2026-12-28), and a
   list of words to keep out would miss the next one (a first birthday). */
const FAVORS_FOR_ADULTS = new Set(['wedding', 'birthday', 'family-reunion',
  'anniversary', 'bachelorette', 'christmas', 'engagement', 'new-years', 'retirement']);
/* The grad page's school packages (its "Family" and "Prom and senior night"
   groups: That's My GRAD!!, Prom Send-Off, Senior Night) are offered at the
   school occasions only. Their products alone do not keep them there: an
   occasion the designer adds (Christmas) offers every product, and a
   birthday has Senior Night's banner, big heads and buttons. */
const SCHOOL = new Set(['graduation', 'prom', 'senior-night']);
const SCHOOL_PACKAGE_GROUPS = new Set(['Family', 'Prom and senior night']);
for (const [occ, keys] of Object.entries(FOR_OCCASION)) {
  for (const k of keys) if (!has(PRODUCT, k) || PRODUCT[k].favor) throw new Error(`kit: ${occ} offers ${k}, not a toolkit product`);
}
/** Every product key an occasion offers, in the order of PRODUCTS. */
function productsFor(occ) {
  const own = has(FOR_OCCASION, occ) ? new Set(FOR_OCCASION[occ]) : null;
  const adults = FAVORS_FOR_ADULTS.has(occ);
  return PRODUCTS.filter((p) => (p.favor ? (adults || !p.adult) : own ? own.has(p.key) : !WEDDING_SIGNS.includes(p.key))).map((p) => p.key);
}

/** Where a photo prints on a product, in inches: the picked design's own
 *  photo spot when it was made for this product (scaled to its size when the
 *  product comes in another), else the product's usual spot. The twin of the
 *  page's spotFor (public/assets/js/kit.js). */
function spotFor(p, design) {
  const d = design;
  if (d && d !== 'custom' && !p.ownSpot && d.kind === p.kind && Array.isArray(d.photo_in) && d.photo_in.length) {
    let big = d.photo_in[0];
    for (const b of d.photo_in) if (b[0] * b[1] > big[0] * big[1]) big = b;
    let k = 1;
    if (Array.isArray(p.print) && Array.isArray(d.canvas_in) && d.canvas_in[0] > 0 && d.canvas_in[1] > 0) {
      k = Math.min(p.print[0] / d.canvas_in[0], p.print[1] / d.canvas_in[1]);
    }
    if (big[0] > 0 && big[1] > 0) return [big[0] * k, big[1] * k];
  }
  return Array.isArray(p.photo) && p.photo[0] > 0 && p.photo[1] > 0 ? p.photo : null;
}

/** The photo the kit asks for (owner, 2026-12-13: "the sizes vary. Just ask
 *  for the biggest version and it should fit on the smaller items"): the
 *  picked item whose photo needs the most pixels, at its sharpness target.
 *  { key, label, in: [w, h], dpi, px: [w, h] }, or null when nothing picked
 *  prints a photo. A photo with these pixels is sharp on everything smaller,
 *  and the enhancer (after payment) brings a smaller one up to them. */
function photoNeed(picks, design) {
  let best = null;
  for (const pk of picks || []) {
    const p = PRODUCT[pk && pk.key];
    const s = p ? spotFor(p, design) : null;
    if (!s) continue;
    const dpi = p.dpi || DPI_TARGET;
    const px = [Math.ceil(s[0] * dpi - 1e-6), Math.ceil(s[1] * dpi - 1e-6)];
    if (!best || px[0] * px[1] > best.px[0] * best.px[1]) best = { key: p.key, label: p.label, in: [round2(s[0]), round2(s[1])], dpi, px };
  }
  return best;
}
const needLine = (n) => `Photos need: ${n.px[0]} x ${n.px[1]} px (${n.label}, ${n.in[0]} x ${n.in[1]} in at ${n.dpi} DPI)`;
const NEED_RE = /^Photos need: (\d{1,5}) x (\d{1,5}) px \((.{1,120}), [\d.]+ x [\d.]+ in at \d{2,3} DPI\)$/m;
/** The size a kit lead's photos need, read back from its words (leadText):
 *  { px: [w, h], label } or null. */
function leadNeed(description) {
  const m = NEED_RE.exec(String(description || ''));
  return m ? { px: [Number(m[1]), Number(m[2])], label: m[3] } : null;
}

/* ── The designer's occasion feed ──────────────────────────────────────── */

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/* A name the designer sends that goes into the lead's words, one line each
   (leadText, read back by kitBrief): a line break in it would split the line. */
const oneLine = (v, max) => str(v, max).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
const inches = (v) => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(Number(n)) && Number(n) > 0 && Number(n) <= 200)
  ? [round2(Number(v[0])), round2(Number(v[1]))] : null);

/* A design's picture is the designer's own screenshot (an absolute
   design.jtees.net/data/... address, tools/register-templates.php) or a
   Cloudinary copy; any other host is left out, so a bad feed row can never
   point the toolkit page at someone else's server. */
const IMAGE_HOSTS = ['design.jtees.net', 'res.cloudinary.com'];
function imageOk(v) {
  let u;
  try { u = new URL(v); } catch { return false; }
  return u.protocol === 'https:' && IMAGE_HOSTS.includes(u.hostname) && !u.username && !u.password && !u.port;
}

const INVITES = /(^|-)invitations?$/;
/** The designer's feed, checked field by field: anything malformed is left
 *  out, never passed on. null when it is not a usable feed at all. */
function cleanFeed(d) {
  if (!d || d.ok !== true || !Array.isArray(d.designs) || !Array.isArray(d.occasions)) return null;
  const designs = [];
  for (const x of d.designs.slice(0, 3000)) {
    /* An id the page and the order take (cleanDesign: up to 9 digits). */
    if (!x || !Number.isInteger(x.id) || x.id <= 0 || x.id > 999999999) continue;
    const raw = str(x.image, 500);
    if (!imageOk(raw)) continue;
    /* As the browser would send it (a space is %20), so the lead's design
       line keeps it as one word (kitBrief). */
    const image = new URL(raw).href;
    if (!OCC_RE.test(String(x.occasion || '')) || String(x.occasion).length > 40) continue;
    /* Invitations are their own paper product, not a kit: their folder
       (graduation-invitations) would read as an occasion of its own. */
    if (INVITES.test(x.occasion)) continue;
    designs.push({
      id: x.id, name: oneLine(x.name, 120), image, occasion: x.occasion,
      kind: KINDS.includes(x.kind) ? x.kind : 'apparel',
      canvas_in: inches(x.canvas_in),
      photo_in: (Array.isArray(x.photo_in) ? x.photo_in : []).map(inches).filter(Boolean).slice(0, 12),
      colors: (Array.isArray(x.colors) ? x.colors : []).slice(0, 60)
        .filter((c) => c && Number.isInteger(c.id) && c.id > 0)
        .map((c) => ({ id: c.id, name: str(c.name, 40), hex: /^#[0-9a-f]{6}$/i.test(String(c.hex || '')) ? String(c.hex).toLowerCase() : '' })),
    });
  }
  const names = {};
  for (const o of d.occasions) if (o && OCC_RE.test(String(o.key || '')) && String(o.key).length <= 40) names[o.key] = oneLine(o.name, 60) || o.key;
  return { designs, names, complete: d.complete === true };
}

/** A cached reader of the feed: the last good copy is kept when the designer
 *  is down, retried after a minute, and a failure goes to the error digest
 *  (tools/lib/feed-cache.js, the shop feed's rules). deps: { fetch(url) ->
 *  Response, report(err), hasKey() }. */
function feedCache(deps) {
  return FEEDS.feedCache({ url: FEED_URL, clean: cleanFeed, ttl: FEED_TTL, what: 'occasion feed' }, deps);
}

/** The occasion cards: every occasion with live designs (most first), then
 *  the occasions with their own questions that have none yet. */
function occasions(feed) {
  const count = {};
  for (const d of (feed && feed.designs) || []) count[d.occasion] = (count[d.occasion] || 0) + 1;
  const names = (feed && feed.names) || {};
  const keys = Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b));
  for (const k of Object.keys(QUESTIONS)) if (!keys.includes(k)) keys.push(k);
  return keys.map((k) => ({ key: k, name: names[k] || NAMES[k] || k.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    designs: count[k] || 0, questions: questionsFor(k), products: productsFor(k) }));
}

/* ── Prices ────────────────────────────────────────────────────────────── */

/** The customer's picks, checked: [{ key, qty, sizes }] or { error }.
 *  Only known products, each once, whole quantities 1..MAX_QTY. Sizes only
 *  on a product that asks them and only sizes that product has; when given,
 *  they ARE the quantity. */
function cleanPicks(raw, catalog) {
  if (!Array.isArray(raw) || !raw.length) return { error: 'Pick at least one product.' };
  if (raw.length > MAX_PICKS) return { error: `Pick up to ${MAX_PICKS} products.` };
  const out = [], seen = new Set();
  for (const p of raw) {
    const key = p && typeof p.key === 'string' ? p.key : '';
    if (!has(PRODUCT, key)) return { error: 'That product is not in the toolkit.' };
    if (seen.has(key)) return { error: `${PRODUCT[key].label} is picked twice.` };
    seen.add(key);
    /* Numbers only: "5", true and [3] are not quantities. */
    let sizes = null, qty = typeof p.qty === 'number' ? p.qty : NaN;
    if (PRODUCT[key].sizes && p.sizes && typeof p.sizes === 'object' && !Array.isArray(p.sizes)) {
      const found = GRADPKG.resolve(key, catalog);
      /* A product the catalogue cannot price right now has no size list to
         check against: its sizes only count the pieces, and priceKit names
         it as not priced. Blaming the customer's size would send them round
         retrying sizes that were never the problem. */
      const known = found.prod ? (Array.isArray(found.prod.sizes) ? found.prod.sizes.map((s) => String(s.size)) : []) : null;
      sizes = {};
      let n = 0;
      for (const [s, v] of Object.entries(p.sizes)) {
        if (known && !known.includes(s)) return { error: `${PRODUCT[key].label} do not come in size ${String(s).slice(0, 8)}.` };
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_QTY) return { error: `Sizes must be whole numbers from 0 to ${MAX_QTY}.` };
        if (v && known) sizes[s] = v;
        n += v;
      }
      if (n) qty = n;
      if (!n || !known) sizes = null;
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return { error: `How many ${PRODUCT[key].label.toLowerCase()}? 1 to ${MAX_QTY}.` };
    /* A product sold at a minimum (the 24in heads, two at the least): asked
       here, as the quote form's engine would otherwise charge the minimum
       for fewer without a word. */
    const min = PRODUCT[key].min || 1;
    if (qty < min) return { error: `${PRODUCT[key].label}: ${min} or more.` };
    /* The garment's color, by the catalogue's own name for it. Never needed
       for a price; the order asks for it (missingColor). */
    const colors = p.color ? colorList(key, catalog) : [];
    const color = colors.find((c) => c.name === p.color);
    if (colors.length && !color) return { error: `${PRODUCT[key].label} do not come in that color. Please pick it again.` };
    out.push({ key, qty, sizes, ...(color ? { color: color.name } : {}) });
  }
  return { picks: out };
}

/** A kit's price. env: grad-packages priceAll's env ({ catalog, priceLine,
 *  addonsFor, blankTiers, design, priceSign? }) plus deals (the packages a
 *  quote can be priced as, server.js packageDeals: [] while they are off) and
 *  isCut (server.js: a supplier cutout decoration). Returns { lines,
 *  complete, subtotal, saving, note, total } — total is before sales tax.
 *  A line the quote form cannot price makes the kit incomplete: it is named,
 *  never charged as $0, and the toolkit will not take payment for it. */
function priceKit(picks, env, opts = {}) {
  const e = { priceSign: require('./quote-signs').priceSign, ...env };
  const state = { signFreight: false, shared: new Set() };
  const lines = picks.map((p) => ({ ...GRADPKG.priceItem(p.key, p.qty, e, state, p.sizes), label: PRODUCT[p.key].label, sizes: p.sizes }));
  if (picks.some((p) => !PRODUCT[p.key].favor)) {
    /* "Design it for me" is original artwork, the quote form's Commission
       (owner, 2026-12-12: "$60 Commission"); a design picked from the
       designer's is put on everything for the Setup fee. */
    const d = opts.custom ? e.commission : e.design;
    const label = opts.custom ? 'Design it for me' : 'Setup fee';
    lines.push(d && Number(d.rate) > 0
      ? { key: 'design', qty: 1, label, tier: d.code, ok: true,
          text: opts.custom ? 'Design it for me: your own design, made with you, on everything you picked'
            : 'Setup fee: your design put on everything you picked',
          each: Number(d.rate), total: round2(Number(d.rate)), fees: round2(Number(d.rate)), note: '' }
      : { key: 'design', qty: 1, label, ok: false, why: 'The quote form has no design fee to price it with.' });
  }
  const complete = lines.every((l) => l.ok);
  if (!complete) return { lines, complete, subtotal: null, saving: 0, note: '', total: null };
  const subtotal = round2(lines.reduce((s, l) => s + l.total, 0));
  /* One of the owner's packages first, by the quote form's own rule. */
  const dealLines = [];
  for (const l of lines) {
    if (l.key === 'design') continue;
    const r = GRADPKG.ITEMS[l.key].sign ? null : GRADPKG.resolve(l.key, e.catalog);
    if (!r || !r.prod) continue;
    const product = r.allIn ? r.prod.id : (e.isCut && e.isCut(r.method) ? null : r.prod.id);
    dealLines.push({ product, methods: [r.method.id], qty: l.qty, value: round2(l.total - (l.fees || 0)) });
  }
  const deal = (e.deals && e.deals.length) ? GRADPKG.matchDeals(dealLines, e.deals) : { saving: 0, note: '' };
  /* The toolkit's own: 10% off the items at 3 or more products. */
  const kit = picks.length >= KIT_MIN_PRODUCTS ? GRADPKG.discounted(lines, KIT_PCT) : { saving: 0 };
  /* When both apply, the one that saves the customer more (a tie goes to the
     package, which names what they bought). Taking the package regardless
     would let one more product RAISE the price: a 10% package on two items
     beating 10% off all of them. */
  if (deal.saving > 0 && deal.saving >= kit.saving) {
    return { lines, complete, subtotal, saving: deal.saving, note: deal.note, total: round2(subtotal - deal.saving) };
  }
  if (kit.saving > 0) {
    return { lines, complete, subtotal, saving: kit.saving, total: kit.total,
      note: `Kit price: ${KIT_PCT}% off the items (${KIT_MIN_PRODUCTS} or more products)` };
  }
  return { lines, complete, subtotal, saving: 0, note: '', total: subtotal };
}

/** Each product's "from" price: the lowest each-price at 1, 12, 24, 48 or
 *  100, before the once-an-order charges (delivery, setup fee), which the
 *  card does not hide in an each-price. null when the quote form cannot price
 *  it yet (the card then says it is priced on the quote). Worked out once a
 *  catalogue: the catalogue object is cached, so this is too. */
const fromCache = new WeakMap();
function fromPrices(env) {
  const hit = env.catalog && typeof env.catalog === 'object' ? fromCache.get(env.catalog) : null;
  if (hit) return hit;
  const e = { priceSign: require('./quote-signs').priceSign, ...env };
  const out = {};
  for (const p of PRODUCTS) {
    let best = null;
    for (const n of [1, 12, 24, 48, 100]) {
      const r = GRADPKG.priceItem(p.key, n, e, { signFreight: false, shared: new Set() });
      if (!r.ok) continue;
      const each = round2((r.total - (r.fees || 0)) / n);
      if (each > 0 && (best == null || each < best)) best = each;
    }
    out[p.key] = best;
  }
  if (env.catalog && typeof env.catalog === 'object') fromCache.set(env.catalog, out);
  return out;
}

/** The product's photo and print box from the designer's product spots
 *  (tools/lib/spots.js), so its card shows the chosen design on it (owner,
 *  2026-12-13: the design on other products in the toolkit too). The product
 *  is the one the quote form prices (grad-packages.js ITEMS): by id, or by its
 *  exact name. null when the designer has no photo with a print box for it
 *  (signs, banners, favors today): that card shows no picture, as before. */
function mockupFor(key, spots) {
  const item = has(GRADPKG.ITEMS, key) ? GRADPKG.ITEMS[key] : null;
  const s = item && item.product ? SPOTS.spotFor(spots, item.product) : null;
  return s ? { photo: s.photo, bg: s.bg, box: s.box } : null;
}

/** The owner's packages a kit can start from (owner, 2026-12-14: "Start
 *  from a package"): the grad page's packages (grad-packages.js block) whose
 *  every item is a toolkit product, each item once, at the product's
 *  minimum or more. total: what the kit charges for exactly those items
 *  (priceKit: the setup fee in, the kit's own price rule applied, no sizes'
 *  upcharges), or null when an item has no online price. Worked out once a
 *  catalogue, as the "from" prices. */
const packCache = new WeakMap();
function kitPackages(env) {
  const hit = env.catalog && typeof env.catalog === 'object' ? packCache.get(env.catalog) : null;
  if (hit) return hit;
  let list = [], read = true;
  try {
    const blk = GRADPKG.block();
    list = blk && Array.isArray(blk.list) ? blk.list : [];
  } catch (err) {
    console.error('kit: packages unreadable:', err.message);
    list = []; read = false;     // asked again next time, never kept
  }
  const out = [];
  for (const pk of list) {
    const items = Array.isArray(pk && pk.items) ? pk.items : [];
    const ok = items.length > 0 && items.length <= MAX_PICKS && new Set(items.map((i) => i && i[0])).size === items.length &&
      items.every((i) => Array.isArray(i) && has(PRODUCT, i[0]) && Number.isInteger(i[1]) && i[1] >= (PRODUCT[i[0]].min || 1) && i[1] <= MAX_QTY);
    if (!ok) continue;
    let total = null;
    try {
      const r = priceKit(items.map(([key, qty]) => ({ key, qty, sizes: null })), env);
      if (r.complete) total = r.total;
    } catch (err) { total = null; }
    out.push({ id: String(pk.id), name: oneLine(pk.name, 60), group: oneLine(pk.group, 40), blurb: oneLine(pk.blurb, 200),
      items: items.map(([key, qty]) => [key, qty]), total });
  }
  if (read && env.catalog && typeof env.catalog === 'object') packCache.set(env.catalog, out);
  return out;
}

/** What the toolkit page reads: the occasion cards with their questions,
 *  designs, products and packages, and the products with their "from"
 *  prices and, when the designer has one, their photo and print box (spots:
 *  tools/lib/spots.js cleanSpots). */
function payload(feed, env, spots) {
  const from = fromPrices(env);
  const packs = kitPackages(env);
  return {
    occasions: occasions(feed).map((o) => {
      const mine = new Set(o.products);
      return { ...o, packages: packs.filter((pk) => pk.items.every(([k]) => mine.has(k)) &&
        (SCHOOL.has(o.key) || !SCHOOL_PACKAGE_GROUPS.has(pk.group))).map((pk) => pk.id) };
    }),
    designs: (feed && feed.designs) || [],
    packages: packs,
    products: PRODUCTS.map((p) => ({ key: p.key, label: p.label, kind: p.kind, sizes: !!p.sizes, favor: !!p.favor,
      ...(p.favor ? { base: p.base, filled: p.filled, blurb: p.blurb } : {}), min: p.min || 1, unit: p.unit || '',
      from: from[p.key], sizeList: p.sizes ? sizeList(p.key, env.catalog) : [],
      colorList: colorList(p.key, env.catalog),
      photo_in: p.photo || null, print_in: p.print || null, dpi: p.dpi || DPI_TARGET, design_spot: !p.ownSpot,
      mockup: mockupFor(p.key, spots) })),
    /* The kit's rules, so the page words them from the numbers that price it. */
    rules: { pct: KIT_PCT, min: KIT_MIN_PRODUCTS, maxQty: MAX_QTY, maxPhotos: MAX_PHOTOS,
      setup: env.design && Number(env.design.rate) > 0 ? round2(Number(env.design.rate)) : null,
      custom: env.commission && Number(env.commission.rate) > 0 ? round2(Number(env.commission.rate)) : null },
  };
}
/** The colors a shirt or hoodie comes in, as the quote form lists them:
 *  [{ name }], [] for anything else (its color is the design's). */
function colorList(key, catalog) {
  const r = PRODUCT[key].sizes ? GRADPKG.resolve(key, catalog) : {};
  return (r.prod && Array.isArray(r.prod.colours) ? r.prod.colours : []).filter((c) => c && c.name)
    .map((c) => ({ name: String(c.name) }));
}
/** The first pick that comes in colors and has none picked, or null. */
const missingColor = (picks, catalog) => picks.find((p) => !p.color && colorList(p.key, catalog).length) || null;
function sizeList(key, catalog) {
  const r = GRADPKG.resolve(key, catalog);
  return r.prod && Array.isArray(r.prod.sizes) ? r.prod.sizes.map((s) => ({ size: String(s.size), upcharge: Number(s.upcharge) || 0 })) : [];
}

/* ── The order: a kit becomes a quote to pay (step 4) ──────────────────────
 *
 * Owner, 2026-12-12: "finalize price. allow them to pay": the toolkit makes a
 * priced quote by itself and opens its page (/q/:code), where the customer
 * pays in full or the deposit. "Design it for me" carries the $60 Commission
 * and the quote link is emailed to them (owner's answers, 2026-12-12).
 *
 * The quote is made by the QUOTE FORM'S OWN SAVE (server.js
 * saveQuoteInternally), handed the very fields the form posts, so it is
 * priced, stored and synced exactly like one typed in the back office and a
 * later edit saves it at the same price. What the save stored is then held
 * against the price the customer was shown (priceKit): if they differ the
 * quote is HELD for the owner, never shown at a price the customer did not
 * see. The enquiry (a lead, source 'kit') is saved first, so a kit is never
 * lost to a failure after it.
 *
 * No automatic quote, only the lead, when: an item has no online price; the
 * date they need it by would need a rush (the owner's call, tools/lib/rush.js);
 * or the human check could not run (then nothing is emailed to the address
 * typed, as on the quote form). */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/* Today where the day ends last (Hawaii): the page's date box offers the
   customer's own today, which is never refused here. */
const usToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Honolulu' });
const sha = (s) => require('node:crypto').createHash('sha256').update(s).digest('hex');
const DEDUPE_MS = 10 * 60 * 1000;

/** Name, phone and email, checked as the quote form's enquiry is (server.js
 *  /submit). { name, phone, email } or { error }. */
function cleanContact(b, isValidEmail) {
  const s = (v) => (typeof v === 'string' ? v.trim() : '');
  const name = s(b.name), phone = s(b.phone), email = s(b.email).toLowerCase();
  if (!name || !phone || !email) return { error: 'Please add your name, phone and email.' };
  if (name.length > 120 || phone.length > 40 || email.length > 200) return { error: 'One of your details is too long.' };
  const d = phone.replace(/\D/g, '');
  if (d.length !== 10 && !(d.length === 11 && d.startsWith('1'))) return { error: 'Please enter a valid 10-digit phone number.' };
  if (!isValidEmail(email)) return { error: 'Please enter a valid email address.' };
  return { name, phone, email };
}

/** The occasion's own answers, and nothing else: only its question keys,
 *  text capped at the question's length, a date a real calendar date, a
 *  file the link of one of OUR quote-photos uploads (quote-photos.js
 *  photoUrlOk, the photos' own check), and every required question answered.
 *  { answers } or { error }. */
function cleanAnswers(raw, occ, cloud) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const answers = {};
  for (const q of occ.questions) {
    if (!has(src, q.key) || typeof src[q.key] !== 'string') continue;
    const v = src[q.key].trim();
    if (!v) continue;
    if (q.type === 'file') {
      if (v.length > q.max || !require('./quote-photos').photoUrlOk(v, cloud)) return { error: `${q.label}: it did not upload properly. Please add it again.` };
      answers[q.key] = v;
    } else if (q.type === 'date') {
      const t = new Date(v + 'T12:00:00Z');
      if (!DATE_RE.test(v) || isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== v) return { error: `${q.label}: please pick a date.` };
      /* Needed before today cannot be met: a mistyped year (2026-12-28). */
      if (q.key === 'need_by' && v < usToday()) return { error: `${q.label}: that date has passed. Please pick a later one.` };
      answers[q.key] = v;
    /* One line: the page's boxes are single-line, and the lead's words are
       read back line by line (leadPhotos). */
    } else answers[q.key] = v.replace(/[\r\n\u2028\u2029]+/g, ' ').slice(0, q.max);
  }
  for (const q of occ.questions) {
    if (q.required && !has(answers, q.key)) {
      return { error: q.type === 'file' ? `Please upload your ${q.label.toLowerCase()}.` : `Please fill in ${q.label}.` };
    }
  }
  return { answers };
}

/** The design picked: 'custom' ("Design it for me") or one of this
 *  occasion's designs from the feed. { design } or { error }. */
/** One color of a design (its card lists them): the card, by that color's own
 *  number and name. null when none is it. The page's twin: kit.js designBy. */
function inColor(designs, id) {
  for (const d of designs) {
    const c = (d.colors || []).find((x) => x.id === id);
    if (c) return { ...d, id: c.id, name: c.name ? `${d.name}, ${c.name}` : d.name };
  }
  return null;
}
/** The "Build a kit with this design" link of each design in the feed, colors
 *  too: Map of design number -> /kit?o=<occasion>&d=<number>. Empty until the
 *  kit is on, so no design links to a page that is not there. */
function kitLinks(feed, on = KIT_ON) {
  const links = new Map();
  if (!on) return links;
  for (const d of (feed && feed.designs) || []) {
    for (const id of [d.id, ...(d.colors || []).map((c) => c.id)]) if (!links.has(id)) links.set(id, `/kit?o=${d.occasion}&d=${id}`);
  }
  return links;
}
function cleanDesign(raw, feed, occKey) {
  if (raw === 'custom') return { design: 'custom' };
  const id = Number.isInteger(raw) ? raw : (typeof raw === 'string' && /^\d{1,9}$/.test(raw) ? Number(raw) : NaN);
  const own = ((feed && feed.designs) || []).filter((x) => x.occasion === occKey);
  const d = own.find((x) => x.id === id) || inColor(own, id);
  return d ? { design: d } : { error: 'Pick a design, or choose Design it for me.' };
}

/** The photos sent with the kit: [{ url, name }] or { error }. The page
 *  uploads each one straight to Cloudinary, signed into the quote-photos
 *  folder (server.js /api/cloudinary-signature), so a URL is the one thing
 *  the browser hands us: it must be one of OUR files in THAT folder
 *  (quote-photos.js photoUrlOk), the same check as the quote page's upload.
 *  Each kept once, up to MAX_PHOTOS, with the name the customer's file had. */
function cleanPhotos(raw, cloud) {
  const QP = require('./quote-photos');
  if (raw == null) return { photos: [] };
  if (!Array.isArray(raw)) return { error: 'Your photos did not come through. Please add them again.' };
  if (raw.length > MAX_PHOTOS) return { error: `Send up to ${MAX_PHOTOS} photos here. You can add more on your quote.` };
  const photos = [], seen = new Set();
  for (const p of raw) {
    const url = p && typeof p.url === 'string' ? p.url.trim() : '';
    if (!QP.photoUrlOk(url, cloud)) return { error: 'One of your photos did not upload properly. Please remove it and add it again.' };
    if (seen.has(url)) continue;
    seen.add(url);
    photos.push({ url, name: QP.cleanName(p.name) });
  }
  return { photos };
}

/** The kit as the quote form posts it (the names server.js saveQuoteRoute
 *  reads): each pick one line the way the form's "Add a package" fills it
 *  (grad-packages pickerFor: a cutout as cut:<method>, an all-in item by its
 *  product alone, anything else its product with the decoration on the
 *  front, a sign by its size and options), sizes as the size boxes post
 *  them, and the design fee on the first line that is not a party favor.
 *  deps: { signProduct(kind, catalog), isCut(method) }.
 *  { fields } or { error } when the form could not hold a pick. */
function formFields(picks, priced, catalog, deps, extra) {
  const f = { ...extra };
  const fee = priced.lines.find((l) => l.key === 'design');
  const tier = fee && fee.ok ? fee.tier : '';
  let designAt = -1;
  for (let i = 0; i < picks.length; i++) {
    const p = picks[i], it = GRADPKG.ITEMS[p.key];
    f['qty' + i] = String(p.qty);
    if (it.sign) {
      const pid = deps.signProduct(it.sign, catalog);
      if (pid == null) return { error: `The quote form has no ${it.sign.replace(/_/g, ' ')} product.` };
      const sp = it.spec;
      f['product' + i] = String(pid);
      if (sp.size) f['sgsize' + i] = sp.size;
      if (sp.w != null) f['sgw' + i] = String(sp.w);
      if (sp.h != null) f['sgh' + i] = String(sp.h);
      f['sgm' + i] = sp.mat;
      if (sp.hang) f['sghang' + i] = sp.hang;
      if (sp.up && sp.up.length) f['sgup' + i] = sp.up.join(',');
    } else {
      const r = GRADPKG.resolve(p.key, catalog);
      if (!r.prod) return { error: r.why };
      if (deps.isCut(r.method)) { f['product' + i] = 'cut:' + r.method.id; f['method' + i] = String(r.method.id); }
      else if (r.allIn) f['product' + i] = String(r.prod.id);
      else {
        f['product' + i] = String(r.prod.id);
        f['pr_on_front' + i] = '1'; f['pr_m_front' + i] = String(r.method.id); f['pr_c_front' + i] = '';
      }
      if (p.sizes) f['sizemix' + i] = JSON.stringify(p.sizes);
      if (p.color) f['colour' + i] = p.color;
    }
    if (tier && designAt === -1 && !PRODUCT[p.key].favor) { designAt = i; f['designtier' + i] = tier; }
  }
  if (tier && designAt === -1) return { error: 'No item to carry the design fee.' };
  return { fields: f };
}

const sizesText = (sizes) => Object.entries(sizes).map(([s, n]) => `${n} ${s}`).join(', ');
/* The design line of a "Design it for me" kit (leadText writes it, kitBrief
   reads it). */
const CUSTOM_LINE = 'Design: Design it for me (we make it with them)';
/** The enquiry's words: what the shop and Ely need, read once on the Leads
 *  page, the shop email and the quote's lead. */
function leadText(o) {
  const out = [`Occasion kit: ${o.occ.name}`,
    o.design === 'custom' ? CUSTOM_LINE : `Design: ${o.design.name} (#${o.design.id}) ${o.design.image}`];
  for (const q of o.occ.questions) if (has(o.answers, q.key)) out.push(`${q.label}: ${o.answers[q.key]}`);
  out.push('Kit: ' + o.picks.map((p) => `${p.qty} x ${PRODUCT[p.key].label}${p.color ? `, ${oneLine(p.color, 60)}` : ''}${p.sizes ? ` (${sizesText(p.sizes)})` : ''}`).join('; '));
  out.push(o.priced.complete
    ? `Kit price shown: $${o.priced.total.toFixed(2)} before tax${o.priced.saving > 0 ? ` (${o.priced.note})` : ''}`
    : `Not priced online: ${o.priced.lines.filter((l) => !l.ok).map((l) => l.label).join(', ')}`);
  /* Every photo, so a kit quoted by hand still has them (a quote made
     automatically carries them as its artwork too). Last, so a long list is
     what the length cap trims, never the kit itself. */
  const photos = o.photos || [];
  /* The size the photos are checked and enhanced at, before the list. */
  const need = photos.length ? photoNeed(o.picks, o.design) : null;
  if (need) out.push(needLine(need));
  if (photos.length) out.push(`Photos (${photos.length}):\n` + photos.map((p) => `${p.name || 'photo'}: ${p.url}`).join('\n'));
  return out.join('\n').slice(0, 6000);
}

/** The words on the customer's quote page (quotes.notes). */
function quoteNote(o) {
  return (o.design === 'custom'
    ? `Your ${o.occ.name} kit. We design it for you, lay it out on everything in your kit and send you a proof to approve before it prints.`
    : `Your ${o.occ.name} kit with the design "${o.design.name}". We lay out your design on everything in your kit and send you a proof to approve before it prints.`)
    .slice(0, 2000);
}

/* What the customer reads when the kit became an enquiry, not a quote. */
const RECEIVED = {
  date: 'Thanks! The date you need it by is sooner than our usual turnaround, so we will check it and send your quote with any rush price. We will be in touch shortly.',
  unpriced: 'Thanks! A few items in your kit need a price from us, so we will send your quote shortly.',
  other: 'Thanks! We have your kit and will send your quote shortly.',
};

/** The kit's lines as the quote form's save reads them for rush (server.js
 *  rushLineOf + tools/lib/rush.js rushKind): the decoration's name, so
 *  embroidery takes its own ladder; signs apart; every other piece counted
 *  toward the 50 of a large order. Built the way formFields posts each pick. */
function rushLines(picks, catalog, deps) {
  return picks.map((p) => {
    const it = GRADPKG.ITEMS[p.key];
    if (it.sign) return { product: true, qty: p.qty, titles: [], sign: it.sign };
    const r = GRADPKG.resolve(p.key, catalog);
    const m = r.method && (deps.isCut(r.method) || !r.allIn) ? String(r.method.title || '') : '';
    return { product: true, qty: p.qty, titles: m ? [m] : [] };
  });
}

/** Keep a quote from the customer and put it on the owner's Approvals: both
 *  or neither (one transaction), so a held quote is never missing from the list. */
async function holdQuote(pool, code, total, reason) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`UPDATE quotes SET status = 'held', held_at = NOW(), sent_to_customer_at = NULL WHERE code = $1`, [code]);
    await c.query(`INSERT INTO staff_approvals (kind, subject_id, payload, reasons, requested_by) VALUES ('quote', $1, $2, $3, 0)`,
      [code, JSON.stringify({ total }), JSON.stringify([reason])]);
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

const WEB_PHOTO = /\/image\/upload\/.*\.(jpe?g|png|webp|gif)$/i;

/** A kit lead's photos, read back from its words (leadText writes them last,
 *  one "name: url" a line under "Photos (n):"), for a quote staff make from
 *  the lead by hand (server.js carryLeadFiles): each still one of our
 *  quote-photos files (photoUrlOk), each once. Only the LAST such heading
 *  counts, and the answers above it are single lines (cleanAnswers), so
 *  nothing typed in the kit can pass for the list. */
function leadPhotos(description, cloud) {
  const QP = require('./quote-photos');
  const d = String(description || '');
  const at = d.lastIndexOf('\nPhotos (');
  const m = at < 0 ? null : /^\nPhotos \(\d+\):\n([^]*)$/.exec(d.slice(at));
  if (!m) return [];
  const out = [], seen = new Set();
  for (const ln of m[1].split('\n')) {
    const i = ln.lastIndexOf(': ');
    const url = i < 0 ? '' : ln.slice(i + 2).trim();
    if (!QP.photoUrlOk(url, cloud) || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, name: QP.cleanName(ln.slice(0, i)) });
    if (out.length >= MAX_PHOTOS) break;
  }
  return out;
}

/** A kit lead's files for a quote made from it (server.js carryLeadFiles):
 *  its uploaded answers (the school mascot), read from their own lines under
 *  the file questions' labels above the kit list, and its photos
 *  (leadPhotos). Each still one of our quote-photos files, each once. The
 *  photo enhancer reads leadPhotos only, so a logo is never "enhanced". */
const FILE_LABELS = [...new Set(Object.values(QUESTIONS).flat().filter((q) => q.type === 'file').map((q) => q.label))];
function leadFiles(description, cloud) {
  const QP = require('./quote-photos');
  /* The photos first, then the answers: the order the kit's own quote files them in. */
  const out = leadPhotos(description, cloud), seen = new Set(out.map((p) => p.url));
  for (const ln of String(description || '').split('\n').slice(0, 40)) {
    if (ln.startsWith('Kit: ')) break;
    const label = FILE_LABELS.find((l) => ln.startsWith(l + ': '));
    const url = label ? ln.slice(label.length + 2).trim() : '';
    if (!label || !QP.photoUrlOk(url, cloud) || seen.has(url)) continue;
    seen.add(url);
    out.push({ url, name: label });
  }
  return out;
}

/** A kit lead's words read back for the design job (step 6; leadText writes
 *  them): the occasion, the design picked or "Design it for me", and the
 *  answers. The kit list, its price and the photos below them are never
 *  read: the job lists the quote's own lines and files, and a design page
 *  shows no money. null when the words are not a kit's. */
const LABELS = [...new Set([...Object.values(QUESTIONS).flat(), ...GENERAL].map((q) => q.label))]
  .sort((a, b) => b.length - a.length);
function kitBrief(description) {
  const lines = String(description || '').split('\n');
  const occ = /^Occasion kit: (.+)$/.exec(lines[0] || '');
  if (!occ) return null;
  /* The design: "Design it for me", or the designer's name (anything but a
     line break, cleanFeed), its number and its picture, read from the end.
     A line that cannot be read leaves the design unknown (null) and the
     card says so, rather than the card going missing. */
  let design = null;
  if (lines[1] === CUSTOM_LINE) design = 'custom';
  else {
    const m = /^Design: (.*) \(#(\d{1,12})\) (.+)$/.exec(lines[1] || '');
    if (m) design = { name: m[1].trim().slice(0, 120), id: Number(m[2]), image: imageOk(m[3]) ? new URL(m[3]).href : '' };
  }
  /* Each answer under its own question's label when it is one of ours (a
     label could hold ": "), else split at the first ": ". */
  const answers = [];
  for (const ln of lines.slice(design ? 2 : 1)) {
    if (ln.startsWith('Kit: ')) break;
    if (ln.startsWith('Design: ')) continue;
    const known = LABELS.find((l) => ln.startsWith(l + ': '));
    const i = known ? known.length : ln.indexOf(': ');
    if (i > 0 && answers.length < 12) answers.push({ label: ln.slice(0, i), value: ln.slice(i + 2) });
  }
  return { occasion: occ[1].trim().slice(0, 60), design, answers, need: leadNeed(description) };
}

/** The design job's card for a kit (server.js kitJobCard): the design they
 *  chose with its picture, what to do with it, and their answers. esc is the
 *  page's HTML escape; nothing here is trusted. */
function briefHtml(b, esc) {
  if (!b) return '';
  const custom = b.design === 'custom', unknown = !b.design;
  const pic = !custom && !unknown && b.design.image
    ? `<a href="${esc(b.design.image)}" target="_blank" rel="noopener"><img src="${esc(b.design.image)}" alt="${esc(b.design.name || 'Their design')}" loading="lazy"
        style="width:180px;max-width:100%;border-radius:8px;border:1px solid #e3e8f2;display:block;background:#fff"></a>` : '';
  const what = unknown
    ? '<b>The design they picked could not be read here.</b> Ask the shop which one it is before you start.'
    : custom
    ? '<b>Design it for me.</b> They picked no design: make one from their answers and photos, then put it on each item under What to make.'
    : `<b>${esc(b.design.name || 'Their design')}</b> <span class="muted">(ready-made design #${Number(b.design.id)} in the designer)</span>.
       Put this design on each item under What to make. An item it has no version for: adapt the design to fit it (their setup fee covers that).`;
  /* An uploaded answer (the school mascot) is a link to the file: only under
     a file question's own label, whose answer the order checked was one of
     our uploads (cleanAnswers); a link typed into any other answer stays text. */
  const FILE = /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/(image|raw)\/upload\/\S+$/;
  const rows = b.answers.map((a) => `<div class="row-i"><span class="row-main" style="white-space:normal">
      <span class="muted">${esc(a.label)}:</span> ${FILE_LABELS.includes(a.label) && FILE.test(a.value)
        ? `<a href="${esc(a.value)}" target="_blank" rel="noopener">open the file</a>` : esc(a.value)}</span></div>`).join('');
  return `<div class="card" id="kit"><h2 class="card-title">${esc(b.occasion)} kit: ${custom ? 'design it for them' : 'the design they chose'}</h2>
    <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">${pic}
      <div style="flex:1 1 260px"><p style="margin:0 0 8px">${what}</p>
        ${rows ? `<div class="rows">${rows}</div>` : ''}
        ${b.need ? `<p style="margin:8px 0 0;font-size:13px">Photos: about ${Number(b.need.px[0])} &times; ${Number(b.need.px[1])} px for the biggest item (${esc(b.need.label)}).
          Any smaller one is enhanced automatically once they pay: use the enhanced copies listed under Customer artwork, not the originals.</p>` : ''}
        <p class="muted" style="margin:8px 0 0;font-size:12.5px">Lay it out, then send them the proof to approve.</p></div></div></div>`;
}

/** Put the kit's photos on its quote's customer files (quotes.customer_photos,
 *  server.js addCustomerFile's shape: { url, at, name }), each once, never
 *  past the quote page's own limit. One statement for the lot. */
async function addPhotos(pool, code, photos) {
  const QP = require('./quote-photos');
  const at = new Date().toISOString();
  await pool.query(
    /* The ones not there yet are numbered first, so one already there never
       takes a place under the limit. */
    `UPDATE quotes q SET customer_photos = COALESCE(q.customer_photos, '[]'::jsonb) || COALESCE((
        SELECT jsonb_agg(f.p ORDER BY f.k) FROM (
          SELECT x.p, row_number() OVER (ORDER BY x.n) AS k FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS x(p, n)
           WHERE NOT COALESCE(q.customer_photos, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('url', x.p->>'url'))) f
         WHERE f.k <= $3::int - jsonb_array_length(COALESCE(q.customer_photos, '[]'::jsonb))), '[]'::jsonb)
      WHERE q.code = $1`,
    [code, JSON.stringify(photos.map((p) => ({ url: p.url, at, name: p.name }))), QP.MAX_PHOTOS]);
}

/** One kit order. deps (server.js): { pool, isValidEmail, saveQuote(fields),
 *  emailQuote(q), quoteSendRefusal(q, how), notifyShop(s, opts),
 *  confirmCustomer(s), syncToBrevo(s), recordSmsConsent(c, meta),
 *  parseSmsConsent(body), clientIp(req), parseFirstTouch(cookie),
 *  reportError(kind, err, ctx), rushCheck(date, rushLines),
 *  signProduct(kind, catalog), isCut(method), leadLabel(), cloudName() }. */
async function placeOrder(req, res, ctx, feed, O, opts = {}) {
  const b = req.body || {};
  /* Sent back for the customer to fix: not one of their kits an hour. */
  const fix = (body) => { if (req.rateRefund) req.rateRefund(); return res.status(400).json(body); };
  const occ = occasions(feed).find((o) => o.key === b.occasion);
  if (!occ) return fix({ error: 'Pick what you are celebrating.' });
  const des = cleanDesign(b.design, feed, occ.key);
  if (des.error) return fix({ error: des.error });
  const who = cleanContact(b, O.isValidEmail);
  if (who.error) return fix({ error: who.error });
  const ans = cleanAnswers(b.answers, occ, O.cloudName());
  if (ans.error) return fix({ error: ans.error });
  const picks = cleanPicks(b.picks, ctx.catalog);
  if (picks.error) return fix({ error: picks.error });
  /* Only what the occasion offers (the page lists nothing else). */
  const offered = new Set(occ.products);
  const stray = picks.picks.find((p) => !offered.has(p.key));
  if (stray) return fix({ error: `${PRODUCT[stray.key].label} is not in the ${occ.name} kit.` });
  const bare = missingColor(picks.picks, ctx.catalog);
  if (bare) return fix({ error: `Pick a color for your ${PRODUCT[bare.key].label.toLowerCase()}.` });
  const pics = cleanPhotos(b.photos, O.cloudName());
  if (pics.error) return fix({ error: pics.error });

  const custom = des.design === 'custom';
  const priced = priceKit(picks.picks, ctx.env, { custom });
  const needBy = ans.answers.need_by || null;
  const rush = needBy ? O.rushCheck(needBy, rushLines(picks.picks, ctx.catalog, O)) : { pct: 0, tooSoon: false };
  const unverified = req.humanCheck === 'missing';
  const why = !priced.complete ? 'unpriced' : (rush.tooSoon || rush.pct > 0) ? 'date' : unverified ? 'other' : '';
  const order = { occ, design: des.design, answers: ans.answers, picks: picks.picks, priced, photos: pics.photos };
  /* One photo is the lead's own (the Leads page and the shop email show it
     in a picture tag): the first an email can show, so not a HEIC or a file
     too big to be kept as a picture. The description lists them all. */
  const shown = pics.photos.find((p) => WEB_PHOTO.test(p.url)) || pics.photos[0];
  const s = { ...who, description: leadText(order), photo_url: shown ? shown.url : null,
    first_touch: O.parseFirstTouch(req.headers && req.headers.cookie) };

  /* The enquiry, once however often the button is pressed: the quote form's
     own rule (server.js /submit), the content plus a 10-minute bucket, the
     previous bucket checked too. */
  const key = (bucket) => sha([s.email, s.phone, s.description, bucket].join('|'));
  const now = Math.floor(Date.now() / DEDUPE_MS);
  const label = O.leadLabel();
  const { rows: ins } = await O.pool.query(
    `INSERT INTO submissions (name, phone, email, description, photo_url, dedupe_key, first_touch, source,
                              sale_type, sale_type_reason, rep_id, human_check)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'kit',$8,$9,$10,$11)
     ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [s.name, s.phone, s.email, s.description, s.photo_url, key(now), s.first_touch ? JSON.stringify(s.first_touch) : null,
     label.sale_type, label.reason, label.rep_id, unverified ? 'missing' : null]);
  let leadId = ins.length ? ins[0].id : null;
  if (leadId) {
    const { rows: prev } = await O.pool.query(
      `SELECT id FROM submissions WHERE dedupe_key = $1 AND created_at > NOW() - INTERVAL '10 minutes' LIMIT 1`, [key(now - 1)]);
    if (prev.length) {
      await O.pool.query('DELETE FROM submissions WHERE id = $1', [leadId]).catch(() => {});
      leadId = null;
    }
  }
  await O.recordSmsConsent(O.parseSmsConsent({ ...b, phone: s.phone }),
    { source: 'kit', ip: O.clientIp(req), userAgent: req.get ? req.get('user-agent') : '' }).catch(() => {});
  if (!leadId) {
    /* Already with us: answer as the first press did. */
    const { rows: [first] } = await O.pool.query(
      `SELECT q.code FROM submissions l JOIN quotes q ON q.from_submission_id = l.id
        WHERE l.dedupe_key IN ($1, $2) AND q.status NOT IN ('held', 'draft') AND q.cancelled_at IS NULL
        ORDER BY q.id DESC LIMIT 1`, [key(now), key(now - 1)]);
    return res.json(first ? { ok: true, url: '/q/' + first.code, duplicate: true }
      : { ok: true, received: true, duplicate: true, message: RECEIVED.other });
  }

  /* A new kit is a lead, counted as the quote form counts one (server.js
     /submit): a Meta Lead from the server under this id, and the page sends
     the pixel's Lead and Google's generate_lead with it, so Meta keeps one.
     None for a resend (answered above), an enquiry without the human check,
     or a staff order from the preview (opts.staff): not leads to optimise for. */
  const leadEvent = unverified || opts.staff ? null : 'quote-' + leadId;
  if (leadEvent) {
    /* The lead is saved: counting it must never cost the customer their answer. */
    try { O.metaLead(leadEvent, s, req); } catch (err) { O.reportError('kit-meta-lead', err, `lead ${leadId}`).catch(() => {}); }
  }
  const answer = (body) => res.json(leadEvent ? { ...body, lead_event_id: leadEvent } : body);

  let quote = null, held = '', failed = '';
  if (!why) {
    const ff = formFields(picks.picks, priced, ctx.catalog, O, {
      name: s.name, phone: s.phone, email: s.email, taxable: '1', valid_days: '14', rush_pct: '',
      discount_kind: 'amt', discount_value: priced.saving > 0 ? String(priced.saving) : '', discount_note: priced.saving > 0 ? priced.note : '',
      notes: quoteNote(order), needed_by: needBy || '', from_submission_id: String(leadId),
    });
    if (ff.error) failed = ff.error;
    else {
      const r = await O.saveQuote(ff.fields);
      if (!r.ok) failed = `the quote form refused it (${r.status}): ${r.why}`;
      else {
        quote = r.quote;
        /* Saved, but a step after the save failed: the quote stands. */
        if (r.warning) O.reportError('kit-quote', new Error(`saved, then: ${r.warning}`), quote.code).catch(() => {});
        /* The photos become the quote's artwork, as if sent from its page:
           the job page, the quote page and the design job all read them
           there. A held quote takes them too, for whoever checks it. If this
           fails the lead still lists every one. The uploaded answers (the
           school mascot) go after them, under their question's name, so
           they never take a photo's place under the limit; they are not in
           the lead's photo list, so the enhancer leaves them alone. */
        const files = [...pics.photos, ...occ.questions.filter((q) => q.type === 'file' && has(ans.answers, q.key))
          .map((q) => ({ url: ans.answers[q.key], name: q.label }))];
        if (files.length) {
          await addPhotos(O.pool, quote.code, files)
            .catch((err) => O.reportError('kit-photos', err, quote.code).catch(() => {}));
        }
        /* What the save stored, against what the customer was shown: the
           items, the discount, and nothing added on top before tax (a rush,
           delivery or postage the kit never showed). */
        const sub = round2(Number(quote.subtotal) || 0), off = round2(Number(quote.discount_value) || 0);
        const more = round2(sub * (Number(quote.rush_pct) || 0) / 100 + (Number(quote.delivery_fee) || 0) + (Number(quote.shipping_fee) || 0));
        if (quote.status === 'held' || quote.status === 'draft' || quote.cancelled_at) {
          /* The save itself kept it from the customer (its approval gate):
             already on Approvals, and its link does not work yet. */
          held = `the quote form saved it as ${quote.cancelled_at ? 'cancelled' : quote.status}`;
        } else if (sub !== priced.subtotal || off !== round2(priced.saving) || more !== 0 || round2(sub - off) !== round2(priced.total)) {
          held = `the quote form priced it at $${sub.toFixed(2)} less $${off.toFixed(2)}${more ? ` plus $${more.toFixed(2)} rush or delivery` : ''}, ` +
            `the kit showed $${priced.subtotal.toFixed(2)} less $${priced.saving.toFixed(2)}`;
          try {
            await holdQuote(O.pool, quote.code, Number(quote.total), `Occasion kit: ${held}. Check the lines, then send it.`);
          } catch (err) {
            /* Not on Approvals: at least keep it from the customer. */
            O.reportError('kit-hold', err, quote.code).catch(() => {});
            await O.pool.query(`UPDATE quotes SET status = 'held', held_at = NOW(), sent_to_customer_at = NULL WHERE code = $1`, [quote.code]).catch(() => {});
            held += ' (it could not be put on Approvals: open it by its code)';
          }
          O.reportError('kit-price-mismatch', new Error(held), quote.code).catch(() => {});
        }
      }
    }
    if (failed) O.reportError('kit-quote', new Error(failed), `lead ${leadId}`).catch(() => {});
  }

  let emailed = null;
  if (quote && !held) {
    const refused = O.quoteSendRefusal(quote, 'email');
    emailed = refused ? { ok: false, error: refused } : await O.emailQuote(quote).catch((err) => ({ ok: false, error: err.message }));
    if (!emailed.ok) O.reportError('kit-quote-email', new Error(String(emailed.error || 'not sent')), quote.code).catch(() => {});
  }

  const sent = quote && !held;
  const outcome = sent
    ? `Quote ${quote.code} ($${Number(quote.total).toFixed(2)} with tax) went to them automatically${emailed && emailed.ok ? ' and was emailed' : ', but the email did NOT go: text them the link'}.`
    : held ? `Quote ${quote.code} is HELD for you: ${held}. Check it, then send it.`
      : why === 'date' ? `They need it by ${needBy}, which needs a rush: quote it by hand.`
        : why === 'unpriced' ? 'Some items have no online price: quote it by hand.'
          : failed ? `The automatic quote failed (${failed}): quote it by hand.`
            : 'Quote it by hand.';
  O.notifyShop({ ...s, description: `${s.description}\n\n${outcome}` }, { unverified })
    .catch((err) => O.reportError('kit-notify-shop', err, `lead ${leadId}`).catch(() => {}));
  if (!unverified) {
    O.syncToBrevo(s)
      .then(() => O.pool.query('UPDATE submissions SET brevo_synced_at = NOW() WHERE id = $1', [leadId]))
      .catch(() => { /* brevoCatchUp retries the lead hourly */ });
    if (!sent) O.confirmCustomer(s).catch((err) => O.reportError('kit-confirm-customer', err, `lead ${leadId}`).catch(() => {}));
  }
  if (sent) return answer({ ok: true, url: '/q/' + quote.code });
  return answer({ ok: true, received: true, message: RECEIVED[why] || RECEIVED.other });
}

/** Each design with its small copy (Map of design number -> picture address,
 *  from the design library) for the page's cards: 24 full previews are over
 *  20 MB on a phone, their copies 3 MB (2026-12-28). One with no copy yet, or
 *  a library that is down, keeps the full picture alone. */
function withThumbs(designs, thumbs) {
  if (!(thumbs instanceof Map)) return designs;
  return designs.map((d) => (imageOk(thumbs.get(d.id)) && thumbs.get(d.id) !== d.image ? { ...d, thumb: thumbs.get(d.id) } : d));
}
/** Routes. Public ones answer 404 until KIT_ON; the owner's preview is
 *  /admin/api/kit and /admin/api/kit/price. deps: { requireAdmin, rateLimit,
 *  getCatalog, getFeed, env(catalog) }. */
function register(app, deps) {
  /* The catalogue and its pricing env, or null once a 503 is sent (the
     caller then stops: res.json() returns res, which must never read as a
     context, or the route answers twice). */
  const body = async (req, res) => {
    const catalog = await deps.getCatalog();
    if (!catalog || catalog.failed) {
      res.status(503).json({ error: 'Prices are not available right now. Please try again shortly.' });
      return null;
    }
    return { catalog, env: deps.env(catalog) };
  };
  const show = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const ctx = await body(req, res);
      if (!ctx) return;
      /* The spots wait at most 1.5 s (spots.js within): the cards still come,
         without pictures, when the designer is slow. */
      const [spots, thumbs] = await Promise.all([
        deps.getSpots ? SPOTS.within(deps.getSpots(), 1500) : null,
        deps.getThumbs ? SPOTS.within(deps.getThumbs(), 1500) : null]);
      const all = payload(await deps.getFeed(), ctx.env, spots);
      res.json({ ok: true, ...all, designs: withThumbs(all.designs, thumbs) });
    } catch (err) {
      console.error('kit:', err.message);
      if (!res.headersSent) res.status(500).json({ error: 'The toolkit is not available right now.' });
    }
  };
  const price = async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const ctx = await body(req, res);
      if (!ctx) return;
      const picks = cleanPicks(req.body && req.body.picks, ctx.catalog);
      if (picks.error) return res.status(400).json({ error: picks.error });
      res.json({ ok: true, ...priceKit(picks.picks, ctx.env, { custom: !!req.body && req.body.design === 'custom' }) });
    } catch (err) {
      console.error('kit price:', err.message);
      if (!res.headersSent) res.status(500).json({ error: 'The price could not be worked out. Please try again.' });
    }
  };
  const on = (fn) => (req, res) => (KIT_ON ? fn(req, res) : res.status(404).json({ error: 'off' }));
  /* The order (placeOrder). Public: off until KIT_ON, then the quote form's
     guards in its order (deps.order.guard: rate limit, rejectBots, the human
     check). Staff try it from the preview. */
  if (deps.order) {
    const order = (staff) => async (req, res) => {
      res.set('Cache-Control', 'no-store');
      try {
        const ctx = await body(req, res);
        if (!ctx) return;
        await placeOrder(req, res, ctx, await deps.getFeed(), deps.order, { staff });
      } catch (err) {
        console.error('kit order:', err.message);
        deps.order.reportError('kit-order', err).catch(() => {});
        if (!res.headersSent) res.status(500).json({ error: 'Your kit could not be sent just now. Please try again, or call or text us at (773) 900-4592.' });
      }
    };
    const offGate = (req, res, next) => (KIT_ON ? next() : res.status(404).json({ error: 'off' }));
    app.post('/api/kit/order', offGate, ...deps.order.guard, order(false));
    app.post('/admin/api/kit/order', deps.requireAdmin, order(true));
  }
  app.get('/api/kit', deps.rateLimit, on(show));
  app.post('/api/kit/price', deps.rateLimit, on(price));
  app.get('/admin/api/kit', deps.requireAdmin, show);
  app.post('/admin/api/kit/price', deps.requireAdmin, price);
  /* The page (tools/lib/kit-page.js). While the toolkit is off /kit falls
     through to the site's 404: there is no file in public/ to reach. Staff
     preview it at /admin/kit, which reads the owner-only routes above. */
  const page = (preview) => (req, res, next) => {
    try {
      const html = require('./kit-page').pageHtml(preview);
      res.set('Cache-Control', preview ? 'no-store' : 'no-cache').type('html').send(html);
    } catch (err) { next(err); }
  };
  app.get('/kit', (req, res, next) => (KIT_ON ? page(false)(req, res, next) : next()));
  app.get('/admin/kit', deps.requireAdmin, page(true));
  /* An event page with the kit built in, as customers will see it once the
     kit is on (owner, 2026-12-13: "Dont turn it on yet though I want to
     review"): /admin/kit/page/graduation-prom-chicago. Built fresh from the
     page data (tools/occasion-pages.js), reading the owner-only routes; a
     page with no kit is the 404. */
  app.get('/admin/kit/page/:slug', deps.requireAdmin, (req, res, next) => {
    try {
      const html = require('./kit-page').eventPreview(req.params && req.params.slug);
      if (!html) return next();
      res.set('Cache-Control', 'no-store').set('X-Robots-Tag', 'noindex, nofollow').type('html').send(html);
    } catch (err) { next(err); }
  });
}

module.exports = { KIT_ON, KIT_PCT, KIT_MIN_PRODUCTS, MAX_PICKS, QUESTIONS, GENERAL, PRODUCTS, FEED_URL, RECEIVED,
  FOR_OCCASION, productsFor, kitPackages, questionsFor, cleanFeed, feedCache, occasions, cleanPicks, priceKit, fromPrices, payload, mockupFor, register,
  cleanContact, cleanAnswers, cleanDesign, kitLinks, withThumbs, cleanPhotos, formFields, leadText, leadPhotos, leadFiles, kitBrief, briefHtml, spotFor, photoNeed, leadNeed, quoteNote, rushLines, placeOrder, addPhotos, MAX_PHOTOS };
