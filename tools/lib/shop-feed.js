'use strict';

/* The product cards on jtees.net: categories, best sellers and every active
 * product's price and photo, read from the designer (jt-shop-feed.php) so the
 * cards show live prices and a product switched off there disappears here.
 *
 * The designer's answer is cleaned before it reaches a browser. These cards are
 * written into the page, so every link must stay on design.jtees.net and every
 * photo must be a plain https address. A card that fails is dropped, never
 * repaired into something else, and the homepage keeps its built-in cards when
 * nothing usable is left.
 */

const MAX_CATEGORIES = 16;
const MAX_BEST = 8;
const MAX_PRODUCTS = 2000;
const MAX_READYMADE = 12;

function text(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** A link into the designer, or '' — never another site. */
function designerLink(v) {
  if (typeof v !== 'string' || v.length > 300) return '';
  let u;
  try { u = new URL(v); } catch { return ''; }
  return u.protocol === 'https:' && u.host === 'design.jtees.net' ? u.href : '';
}

/** A photo address. Supplier photos still arrive as http:// now and then;
 *  they are upgraded, since the page is https and the hosts serve both. */
function imageUrl(v) {
  if (typeof v !== 'string' || v.length > 500) return '';
  let u;
  try { u = new URL(v.replace(/^http:\/\//i, 'https://')); } catch { return ''; }
  return u.protocol === 'https:' ? u.href : '';
}

/** A real positive amount in dollars, or null ("custom pricing"). */
function price(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 10000 ? Math.round(n * 100) / 100 : null;
}

/** A product's colours as swatch dots: a name and a plain hex colour each.
 *  The hex goes into a style property, so anything else is dropped — before
 *  counting, as are repeats. A card shows 8 dots and "+N more", so only 8 are
 *  sent with the true count: every colour of every product made the public
 *  feed (and each tab's saved copy) many times larger (code review, 2026-10-18). */
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SHOWN_COLORS = 8;
/* A colour's photo, for the card dot that shows it (2026-10-19): https on the
   two hosts the catalogue's photos come from, nothing else. */
const PHOTO = /^https:\/\/(?:res\.cloudinary\.com|cdn\.ssactivewear\.com)\/[^\s"'<>()\\]{1,300}$/;
function colors(v) {
  const seen = new Set(), out = [];
  for (const c of Array.isArray(v) ? v.slice(0, 500) : []) {
    const name = text(c && c.name, 40), hex = typeof (c && c.hex) === 'string' && HEX.test(c.hex) ? c.hex : '';
    const key = name.toLowerCase() + hex.toLowerCase();
    if (!name || !hex || seen.has(key)) continue;
    seen.add(key);
    const photo = typeof (c && c.photo) === 'string' && PHOTO.test(c.photo) ? c.photo : '';
    out.push(photo ? { name, hex, photo } : { name, hex });
  }
  return { colors: out.slice(0, SHOWN_COLORS), color_count: out.length };
}

/* The price carries the printing: "From $X each, printing included". A shirt's
   is the item plus one front print, a mug's its whole price. */
const allIn = (x) => (x && x.all_in === true ? { all_in: true } : {});

/** The designer's answer, reduced to cards that are safe to show.
 *  Returns null when the answer is not a feed at all. */
function cleanShopFeed(d) {
  if (!d || d.ok !== true || !Array.isArray(d.categories) || !Array.isArray(d.best)) return null;

  const cleanCats = d.categories.slice(0, MAX_CATEGORIES * 2).map((c) => ({
    name: text(c && c.name, 60),
    image: imageUrl(c && c.image),
    link: designerLink(c && c.link),
    from_price: price(c && c.from_price),
    ...allIn(c),
  })).filter((c) => c.name && c.image && c.link);
  const categories = cleanCats.slice(0, MAX_CATEGORIES);

  /* The designer lists every top-level category with a live product, and
     says so (categories_complete) only when every read behind the list
     answered. The homepage hides a category tile missing from the list
     (switched off in the Design Studio) only then, and only when nothing
     was dropped or cut here, so neither a database hiccup there nor a card
     this cleaner refused takes a live category's tile with it. */
  const categories_complete = d.categories_complete === true && d.categories.length > 0
    && cleanCats.length === d.categories.length && d.categories.length <= MAX_CATEGORIES;

  const best = d.best.slice(0, MAX_BEST * 2).map((p) => ({
    name: text(p && p.name, 120),
    image: imageUrl(p && p.image),
    link: designerLink(p && p.link),
    blurb: text(p && p.blurb, 120),
    from_price: price(p && p.from_price),
    ...allIn(p),
    ...colors(p && p.colors),
  })).filter((p) => p.name && p.image && p.link).slice(0, MAX_BEST);

  /* Every active product's live price and photo, matched to the page cards by
     link. Optional: an older designer sends none, and the cards keep theirs. */
  const raw = Array.isArray(d.products) ? d.products : [];
  const products = raw.slice(0, MAX_PRODUCTS).map((p) => ({
    link: designerLink(p && p.link),
    image: imageUrl(p && p.image),
    from_price: price(p && p.from_price),
    ...allIn(p),
    ...colors(p && p.colors),
  })).filter((p) => /^https:\/\/design\.jtees\.net\/product\.php\?product_id=\d+$/.test(p.link));

  /* Complete only when the designer says so and nothing was cut here: the
     page hides a product card missing from the list only then. */
  const products_complete = d.products_complete === true && raw.length > 0 && raw.length <= MAX_PRODUCTS;

  /* Ready-made designs, sold as products (designer ready-made.php): a card
     each for the homepage's Ready-Made shelf, linking to that design's page.
     Optional: an older designer sends none, and the shelf stays away. */
  const readymades = (Array.isArray(d.readymades) ? d.readymades : []).slice(0, MAX_READYMADE * 2).map((r) => ({
    name: text(r && r.name, 80),
    image: imageUrl(r && r.image),
    link: designerLink(r && r.link),
    from_price: price(r && r.from_price),
  })).filter((r) => r.name && r.image && /^https:\/\/design\.jtees\.net\/ready-made\.php\?id=\d+$/.test(r.link)).slice(0, MAX_READYMADE);

  return { categories, categories_complete, best, products, products_complete, readymades };
}

module.exports = { PHOTO, cleanShopFeed, HEX };
