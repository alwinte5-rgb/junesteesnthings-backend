'use strict';
/* The screen printing page shows the price at the 50-piece minimum (owner, 2027-01-01). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withScreenPrices, screenText } = require('../tools/lib/screen-from');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const card = (id) => ({ link: `https://design.jtees.net/product.php?product_id=${id}`, from_price: 27.15 });
const catalog = { methods: [{ id: 3, title: 'Screen Printing — 1 Color', active: true, min_order_qty: 50 }, { id: 9, title: 'Screen Printing', active: true, min_order_qty: 50 }],
  products: [{ id: 12, price: 6.4, printing_ids: [1, 9] }, { id: 30, price: 8, printing_ids: [1] }, { id: 31, price: 0, printing_ids: [9] }] };

test('only a product that can be screen printed gets the price, at the method\'s own minimum', () => {
  const asked = [];
  const out = withScreenPrices([card(12), card(30), card(31), card(99)], catalog, (p, m, qty) => { asked.push([p.id, m.id, qty]); return 600.5; });
  assert.deepStrictEqual(asked, [[12, 9, 50]]);
  assert.deepStrictEqual(out[0].screen, { qty: 50, each: 12.01 });
  assert.ok(out.slice(1).every((c) => !('screen' in c)));
  assert.strictEqual(out[0].from_price, 27.15, 'every other page keeps its price');
  for (const c of [null, {}, { methods: [{ ...catalog.methods[1], active: false }], products: catalog.products }, { methods: [{ ...catalog.methods[1], min_order_qty: 0 }], products: catalog.products }]) {
    assert.deepStrictEqual(withScreenPrices([card(12)], c, () => 5), [card(12)]);
  }
});

test('one product the calculator refuses keeps its own price and the others still get theirs', () => {
  const cat = { ...catalog, products: [...catalog.products, { id: 40, price: 5, printing_ids: [9] }] };
  const quiet = console.error; console.error = () => {};
  try {
    const out = withScreenPrices([card(40), card(12)], cat, (p) => { if (p.id === 40) throw new Error('bad data'); return 600; });
    assert.ok(!('screen' in out[0]));
    assert.deepStrictEqual(out[1].screen, { qty: 50, each: 12 });
  } finally { console.error = quiet; }
  const src = read('server.js');
  assert.match(src, /reportError\('shop-feed:screen-price', e\)/, 'a failure here never costs the shop its feed');
});

test('the page never shows a one-shirt price, and the browser writes the same words', () => {
  const html = read('public/services/screen-printing.html');
  const shelf = html.slice(html.indexOf('id="pb-products-h"'), html.indexOf('pb-sticky'));
  const prices = [...shelf.matchAll(/class="pb-pr">([^<]*)</g)].map((m) => m[1]);
  assert.ok(prices.length >= 12);
  for (const p of prices) assert.match(p, /^From \$\d+\.\d\d each at 50 pieces, 1-color print$/);
  assert.strictEqual((shelf.match(/data-screen="1"/g) || []).length, prices.length);
  assert.match(shelf, /when you order 50, with a 1-color print on the front/);
  assert.strictEqual(screenText({ qty: 50, each: 12.5 }), 'From $12.50 each at 50 pieces, 1-color print');
  assert.match(read('public/assets/js/shop-feed.js'), /'From \$' \+ it\.screen\.each\.toFixed\(2\) \+ ' each at ' \+ it\.screen\.qty \+ ' pieces, 1-color print'/);
});
