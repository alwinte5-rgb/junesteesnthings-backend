'use strict';

/* What a screen printed shirt costs at the smallest order the shop takes, for
 * the cards on the screen printing page (owner, 2027-01-01: "change the screen
 * printing price but show the price at minimum 50"). The cards showed the
 * price of ONE shirt, which is a DTF price: nobody can buy one screen printed
 * shirt.
 *
 * The price is the quote calculator's own (priceLine, passed in): the shirt
 * after its volume break, a 1-color print on the front, and the screens, for
 * the method's minimum, divided by the pieces. Nothing is priced here. */

const SCREEN_RE = /^screen\s*printing$/i;
const PRODUCT_RE = /^https:\/\/design\.jtees\.net\/product\.php\?product_id=(\d+)$/;

/** Adds `screen: { qty, each }` to every feed product that can be screen
 *  printed. `price(product, method, qty)` is the line's total in dollars.
 *  A product it cannot price is left as it was: the page keeps its own text. */
function withScreenPrices(products, catalog, price) {
  const methods = (catalog && catalog.methods) || [];
  const m = methods.find((x) => x && x.active && SCREEN_RE.test(String(x.title || '').trim()));
  const qty = m ? parseInt(m.min_order_qty, 10) : 0;
  if (!(qty > 1)) return products;
  const byId = new Map(((catalog && catalog.products) || []).map((p) => [String(p.id), p]));
  return products.map((card) => {
    const id = PRODUCT_RE.exec(card.link);
    const p = id && byId.get(id[1]);
    if (!p || !(Number(p.price) > 0) || !(p.printing_ids || []).map(String).includes(String(m.id))) return card;
    /* One product the calculator refuses must not cost the page the others. */
    let total = 0;
    try { total = Number(price(p, m, qty)); } catch (e) { console.error(`screen price for product ${p.id}:`, e.message); }
    if (!(total > 0)) return card;
    return { ...card, screen: { qty, each: Math.round((total / qty) * 100) / 100 } };
  });
}

/** The card's words. The browser writes the same ones (shop-feed.js). */
const screenText = ({ qty, each }) => `From $${each.toFixed(2)} each at ${qty} pieces, 1-color print`;

module.exports = { withScreenPrices, screenText };
