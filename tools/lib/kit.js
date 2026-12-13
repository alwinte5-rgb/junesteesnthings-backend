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

/* The public toolkit is off until the owner switches it on. Not before step 4
   (the kit becomes a quote to pay): until then the page only prices. */
const KIT_ON = false;

const KIT_PCT = 10;          // 10% off the items...
const KIT_MIN_PRODUCTS = 3;  // ...at 3 or more different products
const MAX_PICKS = 12;
const MAX_QTY = GRADPKG.MAX_QTY;
const FEED_URL = 'https://design.jtees.net/jt-occasion-feed.php';
const FEED_TTL = 10 * 60 * 1000;

const round2 = (n) => Math.round(n * 100) / 100;
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const OCC_RE = /^[a-z0-9]+(-[a-z0-9]+){0,5}$/;
const KINDS = ['apparel', 'yard_sign', 'stole', 'banner', 'big_head', 'button', 'mug', 'favor', 'sticker', 'paddle_fan'];

/* ── Questions ─────────────────────────────────────────────────────────── */

const q = (key, label, type = 'text', max = 80) => ({ key, label, type, max });
const NEED_BY = q('need_by', 'Need it by', 'date');
const COLORS = q('colors', 'Colors', 'text', 80);
const GRAD = [q('name', "Grad's name"), q('school', 'School', 'text', 100), q('colors', 'School colors'),
  q('year', 'Class of', 'text', 4), q('event_date', 'Event date', 'date'), NEED_BY];
const QUESTIONS = {
  graduation: GRAD,
  prom: [q('name', 'Name'), q('school', 'School', 'text', 100), q('colors', 'Colors'), q('event_date', 'Prom date', 'date'), NEED_BY],
  'senior-night': [q('name', "Senior's name"), q('school', 'School', 'text', 100), q('activity', 'Sport or activity'),
    q('number', 'Jersey number', 'text', 4), q('colors', 'School colors'), q('event_date', 'Senior night date', 'date'), NEED_BY],
  wedding: [q('name', "Couple's names", 'text', 100), q('event_date', 'Wedding date', 'date'), COLORS, NEED_BY],
  birthday: [q('name', 'Birthday name'), q('age', 'Turning', 'text', 3), q('event_date', 'Party date', 'date'), COLORS, NEED_BY],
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
  birthday: 'Birthday', 'family-reunion': 'Family reunion', memorial: 'Memorial' };

function questionsFor(occasion) { return has(QUESTIONS, occasion) ? QUESTIONS[occasion] : GENERAL; }

/* ── Products ──────────────────────────────────────────────────────────── */

/* Every toolkit product: a grad-packages ITEMS key, its card label, the
   design kind it is made in, and whether it asks shirt sizes. */
const PRODUCTS = [
  { key: 'tee', label: 'T-shirts', kind: 'apparel', sizes: true },
  { key: 'hoodie', label: 'Hoodies', kind: 'apparel', sizes: true },
  { key: 'stole', label: 'Stoles', kind: 'stole' },
  { key: 'yard_sign', label: 'Yard signs, 18 x 12 in, with stake', kind: 'yard_sign' },
  { key: 'yard_sign_24', label: 'Yard signs, 24 x 18 in, with stake', kind: 'yard_sign' },
  { key: 'big_head', label: 'Big head cutouts, 18 in', kind: 'big_head' },
  { key: 'paddle_fans', label: 'Photo paddle fans', kind: 'paddle_fan' },
  { key: 'standee', label: 'Life-size standees', kind: 'big_head' },
  { key: 'banner_4x2', label: 'Banners, 4 x 2 ft', kind: 'banner' },
  { key: 'banner_6x3', label: 'Banners, 6 x 3 ft', kind: 'banner' },
  { key: 'buttons', label: 'Photo buttons, 3 in', kind: 'button' },
  { key: 'tumbler', label: 'Photo tumblers', kind: 'mug' },
  { key: 'photo_magnets', label: 'Photo magnets (set)', kind: 'favor', favor: true },
  { key: 'sticker_sheet', label: 'Sticker sheets (set)', kind: 'favor', favor: true },
  { key: 'bottle_wraps', label: 'Bottle labels (set)', kind: 'favor', favor: true },
  { key: 'gable_boxes', label: 'Gable favor boxes (set)', kind: 'favor', favor: true },
  { key: 'koozies', label: 'Koozies (set)', kind: 'favor', favor: true },
];
for (const p of PRODUCTS) if (!has(GRADPKG.ITEMS, p.key)) throw new Error(`kit: product ${p.key} is not a grad-packages item`);
const PRODUCT = Object.fromEntries(PRODUCTS.map((p) => [p.key, p]));

/* ── The designer's occasion feed ──────────────────────────────────────── */

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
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

/** The designer's feed, checked field by field: anything malformed is left
 *  out, never passed on. null when it is not a usable feed at all. */
function cleanFeed(d) {
  if (!d || d.ok !== true || !Array.isArray(d.designs) || !Array.isArray(d.occasions)) return null;
  const designs = [];
  for (const x of d.designs.slice(0, 3000)) {
    if (!x || !Number.isInteger(x.id) || x.id <= 0) continue;
    const image = str(x.image, 500);
    if (!imageOk(image)) continue;
    if (!OCC_RE.test(String(x.occasion || '')) || String(x.occasion).length > 40) continue;
    designs.push({
      id: x.id, name: str(x.name, 120), image, occasion: x.occasion,
      kind: KINDS.includes(x.kind) ? x.kind : 'apparel',
      canvas_in: inches(x.canvas_in),
      photo_in: (Array.isArray(x.photo_in) ? x.photo_in : []).map(inches).filter(Boolean).slice(0, 12),
      colors: (Array.isArray(x.colors) ? x.colors : []).slice(0, 60)
        .filter((c) => c && Number.isInteger(c.id) && c.id > 0)
        .map((c) => ({ id: c.id, name: str(c.name, 40), hex: /^#[0-9a-f]{6}$/i.test(String(c.hex || '')) ? String(c.hex).toLowerCase() : '' })),
    });
  }
  const names = {};
  for (const o of d.occasions) if (o && OCC_RE.test(String(o.key || '')) && String(o.key).length <= 40) names[o.key] = str(o.name, 60) || o.key;
  /* The class year the ready-made designs show (the back office's yearly
     reminder, owner-alerts.js classYearAlert); null when not a year. */
  const classYear = Number.isInteger(d.class_year) && d.class_year >= 2000 && d.class_year <= 2099 ? d.class_year : null;
  return { designs, names, complete: d.complete === true, class_year: classYear };
}

/** A cached reader of the feed: the last good copy is kept when the designer
 *  is down, retried after a minute, and a failure goes to the error digest
 *  (the shop feed's rules, server.js getShopFeed). deps: { fetch(url) ->
 *  Response, report(err), hasKey() }. */
function feedCache(deps) {
  let cache = { at: 0, data: null };
  /* A failure waits a minute before the next try, whether or not a good copy
     is held (with none, every visit would otherwise fetch and report again),
     and visitors arriving together share one fetch. */
  let retryAt = 0, pending = null;
  const load = async () => {
    try {
      const r = await deps.fetch(FEED_URL);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = cleanFeed(await r.json());
      if (!d) throw new Error('the designer sent no usable occasion feed');
      cache = { at: Date.now(), data: d };
      retryAt = 0;
      return d;
    } catch (err) {
      console.error('occasion feed fetch failed:', err.message);
      retryAt = Date.now() + 60 * 1000;
      deps.report(err);
      return cache.data;
    }
  };
  return async function get() {
    if (cache.data && Date.now() - cache.at < FEED_TTL) return cache.data;
    if (Date.now() < retryAt || !deps.hasKey()) return cache.data;
    if (!pending) pending = load().finally(() => { pending = null; });
    return pending;
  };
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
    designs: count[k] || 0, questions: questionsFor(k) }));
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
    out.push({ key, qty, sizes });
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
function priceKit(picks, env) {
  const e = { priceSign: require('./quote-signs').priceSign, ...env };
  const state = { signFreight: false, shared: new Set() };
  const lines = picks.map((p) => ({ ...GRADPKG.priceItem(p.key, p.qty, e, state, p.sizes), label: PRODUCT[p.key].label, sizes: p.sizes }));
  if (picks.some((p) => !PRODUCT[p.key].favor)) {
    const d = e.design;
    lines.push(d && Number(d.rate) > 0
      ? { key: 'design', qty: 1, label: 'Setup fee', text: 'Setup fee: your design put on everything you picked', ok: true,
          each: Number(d.rate), total: round2(Number(d.rate)), fees: round2(Number(d.rate)), note: '' }
      : { key: 'design', qty: 1, label: 'Setup fee', ok: false, why: 'The quote form has no setup fee to price it with.' });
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

/** What the toolkit page reads: the occasion cards with their questions and
 *  designs, and the products with their "from" prices. */
function payload(feed, env) {
  const from = fromPrices(env);
  return {
    occasions: occasions(feed),
    designs: (feed && feed.designs) || [],
    products: PRODUCTS.map((p) => ({ key: p.key, label: p.label, kind: p.kind, sizes: !!p.sizes, favor: !!p.favor,
      from: from[p.key], sizeList: p.sizes ? sizeList(p.key, env.catalog) : [] })),
    /* The kit's rules, so the page words them from the numbers that price it. */
    rules: { pct: KIT_PCT, min: KIT_MIN_PRODUCTS, maxQty: MAX_QTY,
      setup: env.design && Number(env.design.rate) > 0 ? round2(Number(env.design.rate)) : null },
  };
}
function sizeList(key, catalog) {
  const r = GRADPKG.resolve(key, catalog);
  return r.prod && Array.isArray(r.prod.sizes) ? r.prod.sizes.map((s) => ({ size: String(s.size), upcharge: Number(s.upcharge) || 0 })) : [];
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
      res.json({ ok: true, ...payload(await deps.getFeed(), ctx.env) });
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
      res.json({ ok: true, ...priceKit(picks.picks, ctx.env) });
    } catch (err) {
      console.error('kit price:', err.message);
      if (!res.headersSent) res.status(500).json({ error: 'The price could not be worked out. Please try again.' });
    }
  };
  const on = (fn) => (req, res) => (KIT_ON ? fn(req, res) : res.status(404).json({ error: 'off' }));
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
}

module.exports = { KIT_ON, KIT_PCT, KIT_MIN_PRODUCTS, MAX_PICKS, QUESTIONS, GENERAL, PRODUCTS, FEED_URL,
  questionsFor, cleanFeed, feedCache, occasions, cleanPicks, priceKit, fromPrices, payload, register };
