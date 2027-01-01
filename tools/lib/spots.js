'use strict';

/* PRODUCT SPOTS: where a design sits on each product's photo, read from the
 * designer (jt-product-spots.php, lumise-designer #323) so jtees.net can lay
 * any design on any product with plain CSS: the photo, and the design's
 * picture over it in the print box (percent of the photo).
 *
 * Owner, 2026-12-13: "everything that we've uploaded can go on anything
 * essentially, I don't wanna limit it to just apparel because there's so
 * many more products on our pages." Used by:
 *   - the homepage's "One design, every product" strip (showcase below),
 *     served with /api/shop-feed;
 *   - the occasion toolkit's product cards (tools/lib/kit.js payload).
 *
 * The feed is public on the designer and carries only what its product pages
 * show. It is still cleaned field by field before it reaches a browser: the
 * photos go into <img src> and the box into style properties, so a photo must
 * be https on the designer or Cloudinary, the box plain numbers and the
 * colour a plain hex. Links are built here from the product id, never taken
 * from the feed.
 */

const { feedCache: makeFeedCache } = require('./feed-cache');
const seasonal = require('../../public/assets/js/seasonal-designs');

const SPOTS_URL = 'https://design.jtees.net/jt-product-spots.php';
const SPOTS_TTL = 10 * 60 * 1000;
const MAX_SPOTS = 2000;
const DESIGNER = 'https://design.jtees.net/';
const IMAGE_HOSTS = ['design.jtees.net', 'res.cloudinary.com'];
const SHELF_RE = /^[a-z][a-z0-9_]{0,23}$/;
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/* The homepage strip: one product from each shelf in turn, up to this many. */
const SHOWCASE_MAX = 8;
const SHOWCASE_MIN = 4;
const READYMADE_RE = /^https:\/\/design\.jtees\.net\/ready-made\.php\?id=(\d{1,9})$/;
/* A drawing of a shirt (Lumise's garment outlines) standing in for a product
   that is not clothing: the apron #143 is drawn as a tee. The strip shows
   what each product is, so such a stand-in is passed over there. */
const GARMENT_OUTLINE = /\/core\/raws\/products\/(?:basic_tshirt|premium|hoodies?_sweatshirt|long_sleeve|tank|polo|v_neck)[\w-]*\.png$/i;
const CLOTHING_SHELVES = ['apparel', 'youth'];

const oneLine = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** An https photo on the designer or Cloudinary, as the browser would send
 *  it, or ''. */
function photoUrl(v) {
  if (typeof v !== 'string' || !v || v.length > 500) return '';
  let u;
  try { u = new URL(v); } catch { return ''; }
  if (u.protocol !== 'https:' || !IMAGE_HOSTS.includes(u.hostname) || u.username || u.password || u.port) return '';
  return /["'<>\\\s()]/.test(u.href) ? '' : u.href;
}

/** The print box in percent of the photo ({x, y, w, h}, x/y its top-left
 *  corner), or null. Limits as the designer's own (jt_spot_box). */
function box(b) {
  if (!b || typeof b !== 'object') return null;
  const n = (k) => (typeof b[k] === 'number' && Number.isFinite(b[k]) ? Math.round(b[k] * 100) / 100 : null);
  const x = n('x'), y = n('y'), w = n('w'), h = n('h');
  if (x === null || y === null || !(w > 0) || !(h > 0) || w > 200 || h > 200 || Math.abs(x) > 300 || Math.abs(y) > 300) return null;
  return { x, y, w, h };
}

/** The designer's feed, checked field by field: a spot with anything wrong is
 *  left out, never repaired. null when it is not a feed at all, or empty. */
function cleanSpots(d) {
  if (!d || d.ok !== true || !Array.isArray(d.spots)) return null;
  const shelves = {};
  for (const s of Array.isArray(d.shelves) ? d.shelves.slice(0, 40) : []) {
    const key = s && typeof s.key === 'string' && SHELF_RE.test(s.key) ? s.key : '';
    if (key && !shelves[key]) shelves[key] = oneLine(s.label, 40) || key;
  }
  const spots = [], seen = new Set();
  for (const s of d.spots.slice(0, MAX_SPOTS)) {
    if (!s || !Number.isInteger(s.id) || s.id <= 0 || s.id > 999999999 || seen.has(s.id)) continue;
    const name = oneLine(s.name, 120);
    const photo = photoUrl(s.photo);
    const b = box(s.box);
    const shelf = typeof s.shelf === 'string' && SHELF_RE.test(s.shelf) ? s.shelf : '';
    if (!name || !photo || !b || !shelf) continue;
    seen.add(s.id);
    spots.push({
      id: s.id, name, shelf, photo, box: b,
      bg: typeof s.bg === 'string' && HEX_RE.test(s.bg) ? s.bg.toLowerCase() : null,
      price: oneLine(s.price_label, 60),
    });
  }
  if (!spots.length) return null;
  /* A shelf the list of shelves left out still has a name. */
  for (const s of spots) if (!shelves[s.shelf]) shelves[s.shelf] = s.shelf;
  return { shelves, spots };
}

/** A cached reader of the feed (tools/lib/feed-cache.js). deps: { fetch,
 *  report }. The feed needs no key, so the reader always may fetch. */
function spotsCache(deps) {
  return makeFeedCache({ url: SPOTS_URL, clean: cleanSpots, ttl: SPOTS_TTL, what: 'product spots feed' },
    { fetch: deps.fetch, report: deps.report, hasKey: () => true });
}

/** The spot for one designer product: by id, else by its exact name. */
function spotFor(spots, product) {
  if (!spots || !Array.isArray(spots.spots) || !product) return null;
  if (Number.isInteger(product.id)) return spots.spots.find((s) => s.id === product.id) || null;
  const name = typeof product.name === 'string' ? product.name.trim().toLowerCase() : '';
  return name ? spots.spots.find((s) => s.name.toLowerCase() === name) || null : null;
}

/** The day number in Chicago (the shop's day, not UTC's, which turns at 6 or
 *  7 pm here), composed from the date's parts. */
const CHICAGO = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: 'numeric', day: 'numeric' });
function chicagoDay(now) {
  const t = Number(now);
  if (!Number.isFinite(t)) return 0;
  const p = Object.fromEntries(CHICAGO.formatToParts(new Date(t)).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return Math.round(Date.UTC(p.year, p.month - 1, p.day) / 86400000);
}

/** p's answer, or null when it takes longer than ms (p carries on). */
function within(p, ms) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(resolve, ms, null); });
  return Promise.race([Promise.resolve(p).catch(() => null), late]).finally(() => clearTimeout(timer));
}

/* Not for the front page, where the strip also puts a design on a kids' tee.
   A name does not always say what is printed, so the designs live on
   2027-01-01 are listed by number: #119, #179 and #180 print a swear word,
   #186 stars it out, #121 is an adult joke. Anything filed under the "Adult
   Jokes" collection since is left out too. */
const NOT_FOR_HOME = new Set([119, 121, 179, 180, 186]);
const SWEAR_RE = /\b(?:bull)?shit|\bs\*+t\b|\bf[u*][c*]k|\bbitch|\bass(?:hole)?\b/i;

/**
 * The designs the strip may use, each as its artwork alone. The shop feed's
 * own picture is the design printed on a shirt, and laid on a mug it showed
 * a photo of a shirt stuck to the mug (the homepage, 2027-01-01), so the
 * clear-background artwork comes from the design library (library: its
 * publicRead). Left out: a design the library does not have, one still
 * showing the gray photo box, one whose holiday has passed, and
 * NOT_FOR_HOME. No library, no designs: the strip is better missing than wrong.
 */
function stripDesigns(readymades, library, now) {
  if (!Array.isArray(readymades) || !Array.isArray(library)) return [];
  const art = new Map(library.filter((r) => r && r.kind === 'readymade').map((r) => [r.id, r]));
  const isPast = seasonal.past(new Date(now));
  const out = [];
  for (const r of readymades) {
    const m = READYMADE_RE.exec(r && r.link);
    const lib = m && art.get(Number(m[1]));
    if (!lib || !lib.image || lib.stand_in === true || NOT_FOR_HOME.has(lib.id) || seasonal.adult(lib)) continue;
    const name = `${r.name} ${lib.name}`;
    if (SWEAR_RE.test(name) || isPast({ name, collection: lib.collection })) continue;
    out.push({ ...r, image: lib.image });
  }
  return out;
}

/**
 * The homepage's "One design, every product" strip: one live ready-made
 * design (a different one each Chicago day, from the shop feed's list) laid on one
 * product from each shelf in turn, mugs and home first, up to SHOWCASE_MAX
 * (a shirt drawing standing in for something else left out).
 * Each tile opens that design on that product in the designer
 * (editor.php?product_base=<product>&readymade=<design>, the ready-made
 * page's own hand-off; it is charged the regular price, as every design is).
 * null when there is no design or too few products to make a strip.
 *
 * readymades: stripDesigns' answer; spots:
 * cleanSpots' answer; now: ms, picks the day.
 */
function showcase(readymades, spots, now) {
  if (!spots || !Array.isArray(spots.spots) || !Array.isArray(readymades)) return null;
  const designs = [];
  for (const r of readymades) {
    const m = READYMADE_RE.exec(r && r.link);
    const art = photoUrl(r && r.image);
    const name = oneLine(r && r.name, 80);
    if (m && art && name) designs.push({ id: Number(m[1]), name, art, link: r.link });
  }
  if (!designs.length) return null;
  const day = chicagoDay(now);
  const d = designs[((Number.isFinite(day) ? day : 0) % designs.length + designs.length) % designs.length];

  /* Shelves in the designer's order (its feed lists them mugs first), each a
     queue in the shop's own product order. */
  const queues = new Map();
  for (const k of Object.keys(spots.shelves || {})) queues.set(k, []);
  for (const s of spots.spots) {
    if (GARMENT_OUTLINE.test(s.photo) && !CLOTHING_SHELVES.includes(s.shelf)) continue;
    if (!queues.has(s.shelf)) queues.set(s.shelf, []);
    queues.get(s.shelf).push(s);
  }
  const tiles = [];
  for (let round = 0; tiles.length < SHOWCASE_MAX; round++) {
    let any = false;
    for (const q of queues.values()) {
      if (round >= q.length || tiles.length >= SHOWCASE_MAX) continue;
      any = true;
      const s = q[round];
      tiles.push({
        name: s.name, shelf: (spots.shelves && spots.shelves[s.shelf]) || s.shelf,
        photo: s.photo, bg: s.bg, box: s.box, price: s.price,
        link: `${DESIGNER}editor.php?product_base=${s.id}&readymade=${d.id}`,
      });
    }
    if (!any) break;
  }
  if (tiles.length < SHOWCASE_MIN) return null;
  return { name: d.name, link: d.link, art: d.art, tiles };
}

module.exports = { SPOTS_URL, SHOWCASE_MAX, SHOWCASE_MIN, cleanSpots, spotsCache, spotFor, stripDesigns, showcase, within, photoUrl, box };
