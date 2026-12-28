'use strict';

/* The homepage's Shop cards come from the designer and are written into the
 * page, so what reaches a browser is cleaned first: links stay on
 * design.jtees.net, photos are https, prices are sane, and a broken answer
 * leaves the page's built-in cards in place rather than an empty shop.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { cleanShopFeed } = require('../tools/lib/shop-feed');

const D = 'https://design.jtees.net/';
const good = {
  ok: true,
  categories: [
    { name: 'T-Shirts', image: 'https://www.ssactivewear.com/a.jpg', link: D + 'products.php?category_id=52' },
    { name: 'Hats & Caps', image: 'http://www.ssactivewear.com/b.jpg', link: D + 'products.php?category_id=57' },
  ],
  best: [
    { name: 'Bella+Canvas 3001', image: 'https://cdn.example/t.jpg', from_price: 12.5, blurb: 'Premium blank, vivid print.', link: D + 'product.php?product_id=14' },
  ],
};

test('a good feed passes through, with http photos upgraded to https', () => {
  const d = cleanShopFeed(good);
  assert.strictEqual(d.categories.length, 2);
  assert.strictEqual(d.categories[1].image, 'https://www.ssactivewear.com/b.jpg');
  assert.deepStrictEqual(d.best[0], { ...good.best[0], colors: [], color_count: 0 });
});

test('a card linking anywhere but the designer is dropped', () => {
  const d = cleanShopFeed({ ...good, categories: [
    { name: 'Evil', image: 'https://x/y.jpg', link: 'https://evil.example/' },
    { name: 'Sneaky', image: 'https://x/y.jpg', link: 'https://design.jtees.net.evil.example/' },
    { name: 'Script', image: 'https://x/y.jpg', link: 'javascript:alert(1)' },
    { name: 'Plain', image: 'https://x/y.jpg', link: 'http://design.jtees.net/products.php' },
    ...good.categories,
  ] });
  assert.deepStrictEqual(d.categories.map((c) => c.name), ['T-Shirts', 'Hats & Caps']);
});

test('photos must be web addresses', () => {
  const d = cleanShopFeed({ ...good, categories: [
    { name: 'Data', image: 'data:image/svg+xml,<svg onload=alert(1)>', link: D },
    { name: 'Js', image: 'javascript:alert(1)', link: D },
    good.categories[0],
  ] });
  assert.deepStrictEqual(d.categories.map((c) => c.name), ['T-Shirts']);
});

test('prices: only a real positive amount, else "custom pricing"', () => {
  const prices = [0, -5, 'abc', null, undefined, 1e9, '19.999'].map((p) =>
    cleanShopFeed({ ...good, best: [{ ...good.best[0], from_price: p }] }).best[0].from_price);
  assert.deepStrictEqual(prices, [null, null, null, null, null, null, 20]);
});

test('category cards keep their from-price', () => {
  const d = cleanShopFeed({ ...good, categories: [{ ...good.categories[0], from_price: 5.124 }, { ...good.categories[1], from_price: 0 }] });
  assert.deepStrictEqual(d.categories.map((c) => c.from_price), [5.12, null]);
});

test('names are capped and lists are bounded', () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ ...good.best[0], name: 'x'.repeat(500) + i }));
  const d = cleanShopFeed({ ...good, best: many, categories: Array(50).fill(good.categories[0]) });
  assert.strictEqual(d.best.length, 8);
  assert.strictEqual(d.categories.length, 16);
  assert.ok(d.best[0].name.length <= 120);
});

test('anything that is not a feed is refused, so the page keeps its own cards', () => {
  for (const bad of [null, {}, { ok: false }, { ok: true, categories: 'x', best: [] }, 'html']) {
    assert.strictEqual(cleanShopFeed(bad), null);
  }
});

test('server.js keeps the last good copy and reports a failure', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const start = src.indexOf('async function getShopFeed');
  const fn = src.slice(start, src.indexOf('\n}\n', start));
  assert.match(fn, /cleanShopFeed\(/, 'the designer answer is cleaned');
  assert.match(fn, /reportError\('shop-feed'/, 'failures reach the error digest');
  assert.match(fn, /return _shopCache\.data;\s*\}\s*$/, 'a failure answers with the last good copy');
});

test('every product price passes through for the page cards; only designer product links survive', () => {
  const d = cleanShopFeed({ ...good, products: [
    { link: D + 'product.php?product_id=21', image: 'http://cdn.example/h.jpg', from_price: 20.184 },
    { link: D + 'product.php?product_id=22', image: null, from_price: 0 },
    { link: 'https://evil.example/product.php?product_id=1', image: 'https://cdn.example/x.jpg', from_price: 1 },
    { link: D + 'products.php?category_id=52', from_price: 5 },
  ] });
  assert.deepStrictEqual(d.products, [
    { link: D + 'product.php?product_id=21', image: 'https://cdn.example/h.jpg', from_price: 20.18, colors: [], color_count: 0 },
    { link: D + 'product.php?product_id=22', image: '', from_price: null, colors: [], color_count: 0 },
  ]);
  assert.deepStrictEqual(cleanShopFeed(good).products, [], 'an older designer sends none');
});

test('an all-in product keeps its flag, and its card says the printing is included', () => {
  const d = cleanShopFeed({ ...good, products: [
    { link: D + 'product.php?product_id=21', from_price: 21, all_in: true },
    { link: D + 'product.php?product_id=22', from_price: 9, all_in: 'yes' },
  ] });
  assert.strictEqual(d.products[0].all_in, true);
  assert.strictEqual('all_in' in d.products[1], false, 'only a real true passes');
  const c = runPageScript({ categories: [], best: [], products: d.products, products_complete: true });
  assert.strictEqual(c[0].pr.textContent, 'From $21.00 each, printing included');
  assert.strictEqual(c[1].pr.textContent, 'From $9.00 + printing');
});

test('category tiles and best sellers keep the all-in flag too (owner, 2026-12-28: "all in price")', () => {
  const cat = { name: 'T-Shirts', image: 'https://x/y.jpg', link: D + 'products.php?category_id=52', from_price: 26.63, all_in: true };
  const best = { name: 'Gildan 5000', image: 'https://x/y.jpg', link: D + 'product.php?product_id=21', from_price: 27.15, all_in: true };
  const d = cleanShopFeed({ ...good, categories: [cat, { ...cat, link: D + 'products.php?category_id=53', all_in: 1 }], best: [best, { ...best, link: D + 'product.php?product_id=22', all_in: undefined }] });
  assert.strictEqual(d.categories[0].all_in, true);
  assert.strictEqual('all_in' in d.categories[1], false, 'only a real true passes');
  assert.strictEqual(d.best[0].all_in, true);
  assert.strictEqual('all_in' in d.best[1], false);
  const c = runPageScript(d);
  assert.strictEqual(c[3].pr.textContent, 'From $26.63 each, printing included', 'never "$26.63 + printing": the print is in it');
});

test('the built-in card prices say the printing is included, like the shop', () => {
  const data = require('../public/assets/data/page-blocks.json');
  for (const [id, it] of Object.entries(data.catalog)) assert.ok(!/\+ printing/.test(it.price), id + ' still shows a price without its printing');
});

test('an all-in card keeps its photo, and its price unless the feed sends an all-in one', () => {
  const allIn = { 0: { 'data-all-in': '1' }, 1: { 'data-all-in': '1' } };
  const c = runPageScript({ categories: [], best: [], products_complete: true, products: [
    { link: D + 'product.php?product_id=21', image: 'https://design.jtees.net/core/raws/products/square_pillow.png', from_price: 21, all_in: true },
    { link: D + 'product.php?product_id=22', image: 'https://design.jtees.net/core/raws/products/cup_back.png', from_price: null },
  ] }, allIn);
  assert.strictEqual(c[0].img.src, 'built-in.jpg', 'the drawing never replaces the card photo');
  assert.strictEqual(c[0].pr.textContent, 'From $21.00 each, printing included');
  assert.strictEqual(c[1].pr.textContent, 'From $2.00 + printing', 'no all-in price in the feed: the built-in line stays');
});

function runPageScript(feed, attrs = {}, extra = {}) {
  const vm = require('node:vm');
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'assets', 'js', 'shop-feed.js'), 'utf8');
  /* Enough of an element for the dots: attributes, classes, closest(), and the
     events the colour swap listens for (2026-10-19). */
  const el = (o) => Object.assign(o, {
    addEventListener() {},
    getAttribute(k) { return this[k] === undefined ? null : this[k]; }, setAttribute(k, v) { this[k] = String(v); },
    removeAttribute(k) { delete this[k]; },
    classList: { on: new Set(), toggle(c, v) { if (v) this.on.add(c); else this.on.delete(c); } },
    closest(q) {
      const is = (n) => (q === 'a.pb-card' ? n.isCard : q === '.pb-dots' ? n.className === 'pb-dots'
        : q === '.pb-dot[data-photo]' ? n.className === 'pb-dot' && n['data-photo'] != null : false);
      for (let n = this; n; n = n.parentNode) if (is(n)) return n;
      return null;
    },
  });
  const card = (href, price) => {
    const img = el({ src: 'built-in.jpg' }), pr = { textContent: price };
    /* The card body the dots row is inserted into, after the price. */
    const body = { kids: [pr],
      querySelector: (q) => body.kids.find((k) => '.' + k.className === q) || null,
      insertBefore: (n, ref) => { if (ref) body.kids.splice(body.kids.indexOf(ref), 0, n); else body.kids.push(n); n.parentNode = body; },
      removeChild: (n) => { body.kids.splice(body.kids.indexOf(n), 1); } };
    pr.parentNode = body; pr.nextSibling = null;
    const c = el({ href, hidden: false, img, pr, body, isCard: true, querySelector: (q) => (q === '.pb-im img' ? img : q === '.pb-pr' ? pr : null) });
    body.parentNode = c;
    return c;
  };
  const cards = [card(D + 'product.php?product_id=21', 'From $1.00 + printing'),
    card(D + 'product.php?product_id=22', 'From $2.00 + printing'),
    card(D + 'product.php?product_id=99', 'From $3.00 + printing'),
    card(D + 'products.php?category_id=52', 'From $4.00 + printing')];
  for (const [i, a] of Object.entries(attrs)) Object.assign(cards[i], a);
  if (extra.onCards) extra.onCards(cards);
  const store = { jt_shop_feed6: JSON.stringify({ at: Date.now(), d: feed }) };
  const on = {};
  vm.runInNewContext(src, {
    window: { fetch: (url) => { assert.strictEqual(url, '/api/design-library'); const sync = v => ({ then(fn) { return sync(fn(v)); }, catch() { return this; } }); return sync({ ok: true, json: () => ({ok:true, items: (extra.designs || feed.readymades || []).map(r => ({kind:'readymade',...r})), ...(extra.home ? { home: extra.home } : {})}) }); } },
    document: { querySelectorAll: () => cards,
      getElementById: (id) => (extra.byId || {})[id] || null,
      querySelector: (q) => (extra.query || {})[q] || null,
      addEventListener: (type, fn) => { on[type] = fn; },
      createElement: () => el({ className: '', style: {}, kids: [], textContent: '', title: '',
        appendChild(c) { this.kids.push(c); c.parentNode = this; },
        removeChild(c) { this.kids.splice(this.kids.indexOf(c), 1); },
        get firstChild() { return this.kids[0] || null; },
        querySelector(q) { return this.kids.find((k) => '.' + k.className === q) || null; },
        querySelectorAll(q) { return this.kids.filter((k) => '.' + k.className === q); },
        contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; } }) },
    sessionStorage: { getItem: (k) => store[k] || null, setItem() {} },
    JSON, Date,
  });
  cards.on = on;
  return cards;
}

test('the "Ready-made designs" link shows only while the designer lists one', () => {
  const link = { hidden: true };
  runPageScript({ categories: [{ name: 'Ready-Made Designs', image: 'https://x/y.jpg', link: D + 'ready-made.php' }], best: [], products: [] }, {}, { byId: { 'jt-rm-link': link }, designs: [{kind:'readymade',name:'Design',image:'https://x/a.png',link:D+'editor.php?product_base=12&readymade=7'}] });
  assert.strictEqual(link.hidden, false);
  runPageScript({ categories: [{ name: 'T-Shirts', image: 'https://x/y.jpg', link: D + 'products.php?category_id=52' }], best: [], products: [] }, {}, { byId: { 'jt-rm-link': link } });
  assert.strictEqual(link.hidden, true, 'gone again once none is live');
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /id="jt-rm-link" href="\/shop-designs"[^>]* hidden>/, 'starts hidden in the page');
  assert.strictEqual(cleanShopFeed({ ok: true, best: [], categories: [{ name: 'Ready-Made Designs', image: 'https://x/y.jpg', link: D + 'ready-made.php', from_price: 20 }] })
    .categories[0].link, D + 'ready-made.php', 'the server keeps the card');
});

test('ready-made designs: the server keeps only design pages on the designer, capped at 12', () => {
  const r = (id, extra = {}) => ({ name: 'Nana Elf ' + id, image: 'https://design.jtees.net/data/templates/2026/10/x.png?v=1', link: D + 'ready-made.php?id=' + id, from_price: 20, ...extra });
  const d = cleanShopFeed({ ...good, readymades: [
    r(1), r(2, { link: 'https://evil.example/ready-made.php?id=2' }), r(3, { link: D + 'products.php' }),
    r(4, { image: 'javascript:alert(1)' }), r(5, { name: '' }), ...Array.from({ length: 20 }, (_, i) => r(10 + i)),
  ] });
  assert.strictEqual(d.readymades[0].link, D + 'ready-made.php?id=1');
  assert.ok(d.readymades.every((x) => /^https:\/\/design\.jtees\.net\/ready-made\.php\?id=\d+$/.test(x.link)), 'only design pages');
  assert.ok(!d.readymades.some((x) => /^Nana Elf [2-5]$/.test(x.name)), 'bad links, photos and names are dropped');
  assert.strictEqual(d.readymades.length, 12, 'capped');
  assert.deepStrictEqual(cleanShopFeed(good).readymades, [], 'an older designer sends none');
});

/* Owner, 2026-12-13: apparel is still the biggest seller, so the apparel
   shelves lead and the ready-made shelf follows them. */
test('ready-made designs: the homepage shows them after the apparel shelves as product cards, and removes the shelf when none is live', () => {
  const kids = [{ apparel: 'T-Shirts' }, { apparel: 'Hoodies' }, { apparel: 'Hats' }];
  const host = { firstChild: kids[0], appendChild(n) { kids.push(n); n.parentNode = host; }, insertBefore(n) { kids.unshift(n); n.parentNode = host; }, removeChild(n) { kids.splice(kids.indexOf(n), 1); } };
  const byId = {};
  const query = { '#shop .pb-shelves': host };
  const feed = (list) => ({ categories: [], best: [], products: [], readymades: list });
  const one = { name: 'Nana <b>Elf</b>', image: 'https://x/y.png', link: D + 'ready-made.php?id=7', from_price: 20 };
  runPageScript(feed([one]), {}, { byId, query });
  assert.strictEqual(kids.length, 4, 'one shelf');
  assert.deepStrictEqual(kids.slice(0, 3).map((k) => k.apparel), ['T-Shirts', 'Hoodies', 'Hats'], 'the apparel shelves stay first');
  const shelf = kids[3];
  byId['pb-shelf-ready'] = shelf;
  const card = shelf.kids[1].kids[0];
  assert.strictEqual(card.href, D + 'ready-made.php?id=7');
  assert.strictEqual(card.kids[1].kids[0].textContent, 'Nana <b>Elf</b>', 'the name is text, never HTML');
  assert.strictEqual(card.kids[1].kids[1].textContent, 'From $20.00 each, printing included');
  assert.strictEqual(card.kids[1].kids[2].className, 'pb-badges');
  assert.strictEqual(card.kids[1].kids[2].kids[0].textContent, 'Change the words', 'its trust mark, as text');
  runPageScript(feed([]), {}, { byId, query });
  assert.strictEqual(kids.length, 3, 'gone when none is live; the apparel shelves stay');
});

/* Owner, 2026-12-13: the shelf is the team's weekly picks ("Staff picks", no
   name), or the holiday mix; never a design still showing the gray photo box. */
test('ready-made shelf: the server eight in its order, "Staff picks" only for staff picks, and never the gray photo box', () => {
  const kids = [];
  const host = { appendChild(n) { kids.push(n); n.parentNode = host; }, removeChild(n) { kids.splice(kids.indexOf(n), 1); } };
  const byId = {}, query = { '#shop .pb-shelves': host };
  const d = (id, extra = {}) => ({ id, featured: false, name: 'Design ' + id, image: 'https://x/' + id + '.png', link: D + 'editor.php?product_base=12&readymade=' + id, ...extra });
  const designs = [d(7), d(8), d(9, { stand_in: true }), d(10, { featured: true })];
  const shelf = () => { const s = kids[kids.length - 1]; byId['pb-shelf-ready'] = s; return s; };
  const names = (s) => s.kids[s.kids.length - 1].kids.map((c) => c.kids[1].kids[0].textContent);

  runPageScript({ categories: [], best: [], products: [] }, {}, { byId, query, designs, home: { staff: true, keys: ['readymade-8', 'readymade-7', 'readymade-404', 'toString'] } });
  let s = shelf();
  assert.strictEqual(s.kids[0].kids[0].textContent, 'Staff picks');
  assert.strictEqual(s.kids[1].className, 'pb-sc-note', 'a line says what they are');
  assert.deepStrictEqual(names(s), ['Design 8', 'Design 7'], "the server's order; a key it does not list is skipped");

  runPageScript({ categories: [], best: [], products: [] }, {}, { byId, query, designs, home: { staff: false, keys: ['readymade-10', 'readymade-7'] } });
  s = shelf();
  assert.strictEqual(s.kids[0].kids[0].textContent, 'Ready-Made Designs', 'the holiday mix keeps the plain heading');
  assert.strictEqual(s.kids.length, 2, 'and no note');
  assert.deepStrictEqual(names(s), ['Design 10', 'Design 7']);

  runPageScript({ categories: [], best: [], products: [] }, {}, { byId, query, designs });
  s = shelf();
  assert.strictEqual(s.kids[0].kids[0].textContent, 'Ready-Made Designs');
  assert.deepStrictEqual(names(s), ['Design 10', 'Design 7', 'Design 8'], 'an older server: featured first, and never the gray photo box');
});

test('the page script reprices every listed card and hides a switched-off product only with a complete list', () => {
  const products = [
    { link: D + 'product.php?product_id=21', image: 'https://cdn.example/h.jpg', from_price: 20.18 },
    { link: D + 'product.php?product_id=22', image: '', from_price: null },
  ];
  let c = runPageScript({ categories: [], best: [], products, products_complete: true });
  assert.strictEqual(c[0].pr.textContent, 'From $20.18 + printing');
  assert.strictEqual(c[0].img.src, 'https://cdn.example/h.jpg');
  assert.strictEqual(c[1].pr.textContent, 'Priced as you design', 'a product with no set price drops its old price');
  assert.strictEqual(c[1].img.src, 'built-in.jpg', 'no photo in the feed keeps the built-in one');
  assert.strictEqual(c[2].hidden, true, 'a product missing from a complete list is switched off');
  assert.strictEqual(c[3].hidden, false, 'a category card is never hidden');

  c = runPageScript({ categories: [], best: [], products, products_complete: false });
  assert.strictEqual(c[2].hidden, false, 'a list not marked complete hides nothing');
  assert.strictEqual(c[0].pr.textContent, 'From $20.18 + printing');
});

test('a homepage category tile goes when the designer stops listing its category, but only from a whole list (code review, PR #645)', () => {
  /* Card 3 is the T-Shirts tile (products.php?category_id=52). */
  const tile = { 3: { 'data-from': 'home_cats' } };
  const hats = { name: 'Hats', image: 'https://x/y.jpg', link: D + 'products.php?category_id=57' };
  const shirts = { name: 'T-Shirts', image: 'https://x/y.jpg', link: D + 'products.php?category_id=52', from_price: 5 };
  let c = runPageScript({ categories: [hats], categories_complete: true, best: [], products: [] }, tile);
  assert.strictEqual(c[3].hidden, true, 'switched off: the tile goes, so it never opens an empty page');
  c = runPageScript({ categories: [hats, shirts], categories_complete: true, best: [], products: [] }, tile);
  assert.strictEqual(c[3].hidden, false, 'still listed: the tile stays');
  c = runPageScript({ categories: [hats], best: [], products: [] }, tile);
  assert.strictEqual(c[3].hidden, false, 'an older or partial feed hides no tile');
  c = runPageScript({ categories: [], categories_complete: false, best: [], products: [], products_complete: true }, tile);
  assert.strictEqual(c[3].hidden, false, 'a whole product list says nothing about categories');
  c = runPageScript({ categories: [hats], categories_complete: true, best: [], products: [] });
  assert.strictEqual(c[3].hidden, false, 'only the homepage tiles: another page\'s category card is left alone');
});

test('the "More to customize" row and its heading go once every tile in it is hidden', () => {
  const heading = { className: 'pb-cats-h', hidden: false };
  const row = (cards) => ({ hidden: false, previousElementSibling: heading, querySelectorAll: (q) => { assert.strictEqual(q, 'a.pb-card'); return cards; } });
  let more;
  const tile = { 3: { 'data-from': 'home_cats' } };
  runPageScript({ categories: [], categories_complete: true, best: [], products: [] }, tile,
    { query: { get '.pb-cats-more'() { return more; } }, onCards: (cards) => { more = row([cards[3]]); } });
  assert.deepStrictEqual([more.hidden, heading.hidden], [true, true], 'its only tile off: row and heading go');
  heading.hidden = false;
  runPageScript({ categories: [], categories_complete: true, best: [], products: [] }, tile,
    { query: { get '.pb-cats-more'() { return more; } }, onCards: (cards) => { more = row([cards[2], cards[3]]); } });
  assert.deepStrictEqual([more.hidden, heading.hidden], [false, false], 'one tile left: both stay');
  let main;
  heading.hidden = false;
  runPageScript({ categories: [], categories_complete: true, best: [], products: [] }, tile,
    { query: { get '.pb-cats-main'() { return main; } }, onCards: (cards) => { main = { hidden: false, previousElementSibling: null, nextElementSibling: heading, querySelectorAll: () => [cards[3]] }; } });
  assert.deepStrictEqual([main.hidden, heading.hidden], [true, true], 'the apparel row goes too, and the "More to customize" heading with it');
  /* The script finds the tiles by the mark the page builder writes on them:
     the two must stay the same word (code review, PR #645). */
  const fs = require('node:fs'), path = require('node:path');
  const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'shop-feed.js'), 'utf8');
  assert.match(src, /getAttribute\('data-from'\) === 'home_cats'/);
  const catTiles = [...page.matchAll(/<a class="pb-card[^"]*" href="https:\/\/design\.jtees\.net\/products\.php\?category_id=\d+" data-from="([a-z_]+)"/g)];
  assert.ok(catTiles.length >= 6, 'the homepage has its category tiles');
  for (const [, from] of catTiles) assert.strictEqual(from, 'home_cats');
  assert.match(page, /<div class="pb-cats-row pb-cats-main">[\s\S]*?<\/div>\s*<div class="pb-cats-h">More to customize<\/div>\s*<div class="pb-cats-row pb-cats-more">/, 'the heading sits between the two rows');
});

test('the category list counts as whole only when the designer says so and nothing was dropped or cut', () => {
  const whole = { ...good, categories_complete: true };
  assert.strictEqual(cleanShopFeed(whole).categories_complete, true);
  assert.strictEqual(cleanShopFeed(good).categories_complete, false, 'an older designer, or one whose read failed, sends no flag');
  assert.strictEqual(cleanShopFeed({ ...good, categories_complete: 'yes' }).categories_complete, false, 'only a real true');
  assert.strictEqual(cleanShopFeed({ ...whole, categories: [] }).categories_complete, false, 'an empty list is not a whole one');
  assert.strictEqual(cleanShopFeed({ ...whole, categories: [...good.categories, { name: 'Bad', image: 'javascript:alert(1)', link: D + 'products.php?category_id=9' }] }).categories_complete, false,
    'a card refused here might be a live category');
  const many = Array.from({ length: 17 }, (_, i) => ({ name: 'C' + i, image: 'https://www.ssactivewear.com/a.jpg', link: D + 'products.php?category_id=' + (100 + i) }));
  const d = cleanShopFeed({ ...whole, categories: many });
  assert.strictEqual(d.categories.length, 16);
  assert.strictEqual(d.categories_complete, false, 'cut at the cap');
});

test('a hidden card is really hidden: the card style cannot override it', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'assets', 'css', 'page-blocks.css'), 'utf8');
  assert.match(css, /\.pb-card\[hidden\]\{display:none!important\}/);
});

test('the list counts as complete only when the designer says so and nothing was cut', () => {
  const products = [{ link: D + 'product.php?product_id=21', from_price: 5 }];
  assert.strictEqual(cleanShopFeed({ ...good, products, products_complete: true }).products_complete, true);
  assert.strictEqual(cleanShopFeed({ ...good, products }).products_complete, false);
  assert.strictEqual(cleanShopFeed({ ...good, products: [], products_complete: true }).products_complete, false);
});

test('colours: the server keeps a name and a plain hex, nothing else', () => {
  const d = cleanShopFeed({ ...good,
    best: [{ ...good.best[0], colors: [{ name: 'Black', hex: '#25282A' }, { name: 'Bad', hex: 'red;background:url(x)' }, { name: '', hex: '#fff' }, 'x'] }],
    products: [{ link: D + 'product.php?product_id=21', from_price: 5, colors: [{ name: 'Navy', hex: '#041e42' }] }] });
  assert.deepStrictEqual(d.best[0].colors, [{ name: 'Black', hex: '#25282A' }]);
  assert.strictEqual(d.best[0].color_count, 1, 'counted after the bad ones are dropped');
  assert.deepStrictEqual(d.products[0].colors, [{ name: 'Navy', hex: '#041e42' }]);
  assert.deepStrictEqual(cleanShopFeed(good).best[0].colors, [], 'an older designer sends none');
});

test('colours: only the 8 a card shows are sent, with the true count; repeats are dropped', () => {
  const many = Array.from({ length: 115 }, (_, i) => ({ name: 'C' + i, hex: '#' + String(i).padStart(6, '0') }));
  const d = cleanShopFeed({ ...good, best: [{ ...good.best[0], colors: [{ name: 'Black', hex: '#000000' }, { name: 'black', hex: '#000000' }, ...many] }] });
  assert.strictEqual(d.best[0].colors.length, 8);
  assert.strictEqual(d.best[0].color_count, 116, 'Black once (its lowercase repeat dropped), then C0..C114');
});

test('colours: the browser checks a hex with the same rule as the server', () => {
  const { HEX } = require('../tools/lib/shop-feed');
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'assets', 'js', 'shop-feed.js'), 'utf8');
  assert.ok(src.includes('var HEX = ' + HEX.toString() + ';'));
});

test('colours: the server keeps a colour\'s photo only from the catalogue\'s two image hosts', () => {
  const d = cleanShopFeed({ ...good, best: [{ ...good.best[0], colors: [
    { name: 'A', hex: '#000001', photo: 'https://cdn.ssactivewear.com/Images/ModelColor/1_omf_fm.jpg' },
    { name: 'B', hex: '#000002', photo: 'https://res.cloudinary.com/x/b-front.webp' },
    { name: 'C', hex: '#000003', photo: 'https://evil.example/c.jpg' },
    { name: 'D', hex: '#000004', photo: 'javascript:alert(1)' },
    { name: 'E', hex: '#000005', photo: 'https://cdn.ssactivewear.com/a"onerror="x.jpg' }] }] });
  assert.deepStrictEqual(d.best[0].colors.map((c) => c.photo || ''), [
    'https://cdn.ssactivewear.com/Images/ModelColor/1_omf_fm.jpg', 'https://res.cloudinary.com/x/b-front.webp', '', '', '']);
});

test('colours: the browser checks a photo with the same rule as the server', () => {
  const { PHOTO } = require('../tools/lib/shop-feed');
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'assets', 'js', 'shop-feed.js'), 'utf8');
  assert.ok(src.includes('var PHOTO = ' + PHOTO.toString() + ';'));
});

test('colours: pointing at a dot shows its colour on the card, leaving puts it back, a tap keeps it', () => {
  const P = 'https://cdn.ssactivewear.com/Images/ModelColor/';
  const c = runPageScript({ categories: [], best: [], products: [{ link: D + 'product.php?product_id=21', image: P + 'base.jpg', from_price: 5,
    colors: [{ name: 'Red', hex: '#f00', photo: P + 'red.jpg' }, { name: 'Blue', hex: '#00f', photo: P + 'blue.jpg' }], color_count: 2 }] });
  const row = c[0].body.kids.find((k) => k.className === 'pb-dots');
  const [red, blue] = row.kids;
  assert.strictEqual(red['data-photo'], P + 'red.jpg');
  c.on.mouseover({ target: red });
  assert.strictEqual(c[0].img.src, P + 'red.jpg', 'pointing shows that colour');
  c.on.mouseout({ target: red, relatedTarget: null });
  assert.strictEqual(c[0].img.src, P + 'base.jpg', 'leaving the row puts the photo back');
  let stopped = false;
  c.on.click({ target: blue, preventDefault() { stopped = true; }, stopPropagation() {} });
  assert.ok(stopped, 'a tap on a dot does not open the product');
  c.on.mouseout({ target: blue, relatedTarget: null });
  assert.strictEqual(c[0].img.src, P + 'blue.jpg', 'a tapped colour stays');
  assert.ok(blue.classList.on.has('is-on') && !red.classList.on.has('is-on'), 'the shown colour is marked');
  c.on.click({ target: c[0].pr, preventDefault() { throw new Error('a click elsewhere on the card must open it'); } });
  c.on.mouseover({ target: red });
  c[0].img.onerror();
  assert.strictEqual(c[0].img.src, P + 'base.jpg', 'a colour photo that fails to load puts the card photo back');
});

test('colours: the page draws up to 8 dots after the price, then "+N more"', () => {
  const ten = ['#000', '#111', '#222', '#333', '#444', '#555', '#666', '#777', '#888', '#999'].map((hex, i) => ({ name: 'C' + i, hex }));
  const c = runPageScript({ categories: [], best: [], products: [
    { link: D + 'product.php?product_id=21', from_price: 5, colors: ten.slice(0, 8), color_count: 10 },
    { link: D + 'product.php?product_id=22', from_price: 5, colors: [{ name: 'Only', hex: '#000' }] },
    { link: D + 'product.php?product_id=99', from_price: 5, colors: [{ name: 'A', hex: 'url(x)' }, { name: 'B', hex: '#fff' }] },
  ], products_complete: false });
  const row = c[0].body.kids[1];
  assert.strictEqual(row.className, 'pb-dots');
  assert.strictEqual(row.kids.filter((k) => k.className === 'pb-dot').length, 8);
  assert.strictEqual(row.kids[0].style.background, '#000');
  assert.strictEqual(row.kids[0].title, 'C0');
  assert.strictEqual(row.kids[8].textContent, '+2 more');
  assert.strictEqual(row['aria-label'], 'Colors: C0, C1, C2, C3, C4, C5, C6, C7 and 2 more', 'names reach a screen reader');
  assert.strictEqual(c[1].body.kids[1].kids.length, 0, 'one colour: an empty row');
  assert.strictEqual(c[2].body.kids[1].kids.length, 0, 'a bad hex is dropped here too, leaving one: an empty row');
});

test('product cards hold an empty colour row from the start, so nothing shifts when the feed lands', () => {
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const cards = html.match(/<a class="pb-card" href="https:\/\/design\.jtees\.net\/product\.php\?product_id=\d+"[\s\S]*?<\/a>/g) || [];
  assert.ok(cards.length > 0);
  /* A card with its own photo and line (data-own: stoles, big heads, on the
     homepage since 2026-12-13) is left alone by the feed, so it gets no
     colours and needs no row held for them. */
  for (const c of cards) {
    if (/ data-own="1"/.test(c)) assert.doesNotMatch(c, /pb-dots/, 'an own card shows no colours');
    else assert.match(c, /<div class="pb-dots" aria-hidden="true"><\/div>/);
  }
  const cats = html.match(/<a class="pb-card" href="https:\/\/design\.jtees\.net\/products\.php[\s\S]*?<\/a>/g) || [];
  for (const c of cats) assert.doesNotMatch(c, /pb-dots/, 'a category card has no colours');
});


/* Owner, 2026-12-13: the hero's "Pick a ready-made" door and the tools card
   for the same page show from the start, and go only when the library answers
   that no design is live (code review: run the script, not a regex). */
test('the ready-made door, tools card and category tile go when no design is live, and come back with one', () => {
  const tileImg = { src: '/assets/images/shop/ready-made-sample.jpg', alt: 'sample' };
  const door = { hidden: false }, tool = { hidden: false }, tile = { hidden: false, querySelector: (q) => (q === '.pb-im img' ? tileImg : null) };
  const byId = { 'hero-door-rm': door, 'tool-rm': tool, 'cat-rm': tile };
  const feed = { categories: [], best: [], products: [] };
  runPageScript(feed, {}, { byId, designs: [] });
  assert.deepStrictEqual([door.hidden, tool.hidden, tile.hidden], [true, true, true], 'none live: all three go');
  runPageScript(feed, {}, { byId, designs: [{ kind: 'readymade', name: 'D', image: D + 'data/templates/a.png', link: D + 'ready-made.php?id=7' }] });
  assert.deepStrictEqual([door.hidden, tool.hidden, tile.hidden], [false, false, false], 'one live: all back');
  assert.deepStrictEqual([tileImg.src, tileImg.alt], [D + 'data/templates/a.png', 'D'], 'the tile shows the design the shelf leads with');
  for (const bad of ['javascript:alert(1)', 'https://x/a.png']) {
    runPageScript(feed, {}, { byId, designs: [{ kind: 'readymade', name: 'E', image: bad, link: D + 'ready-made.php?id=8' }] });
    assert.strictEqual(tileImg.src, D + 'data/templates/a.png', 'never a picture from anywhere but the designer or Cloudinary: ' + bad);
  }
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'index.html'), 'utf8');
  assert.match(html, /<div class="hero-door" id="hero-door-rm">/, 'the door is not hidden in the page');
  assert.match(html, /<a class="jt-tool" id="tool-rm" href="\/shop-designs"/, 'nor the tools card');
  assert.match(html, /<a class="pb-card pb-cat" href="\/shop-designs" data-from="home_cats" data-card="page" id="cat-rm">/, 'nor the category tile');
});

test('a shelf whose every card is switched off goes with them; a shelf with one left stays', () => {
  const shelf = () => ({ hidden: false, cards: [], querySelectorAll(q) { assert.strictEqual(q, 'a.pb-card'); return this.cards; } });
  const a = shelf(), b = shelf();
  const on = (sh) => ({ shelf: sh, closest(q) { return q === '.pb-shelf' ? this.shelf : null; } });
  /* Cards 0-1 (products 21, 22: not in the feed) on shelf a; cards 2-3
     (product 99 in the feed, a category card) on shelf b. */
  const c = runPageScript({ categories: [], best: [], products_complete: true, products: [
    { link: D + 'product.php?product_id=99', image: 'https://x/y.jpg', from_price: 3 },
  ] }, { 0: on(a), 1: on(a), 2: on(b), 3: on(b) }, { onCards: (cards) => { a.cards = cards.slice(0, 2); b.cards = cards.slice(2); } });
  assert.ok(c[0].hidden && c[1].hidden && !c[2].hidden && !c[3].hidden);
  assert.strictEqual(a.hidden, true, 'every card off: the shelf and its heading go');
  assert.strictEqual(b.hidden, false, 'one card left: the shelf stays');
  const b2 = shelf(); const c2 = runPageScript({ categories: [], best: [], products_complete: false, products: [] },
    { 0: on(b2), 1: on(b2) }, { onCards: (cards) => { b2.cards = cards.slice(0, 2); } });
  assert.ok(!c2[0].hidden && b2.hidden === false, 'a partial feed hides nothing, so no shelf goes');
});

test('"One design, every product": the homepage builds the strip after the shelves, and removes it when the feed has none', () => {
  const kids = [];
  const host = { appendChild(n) { kids.push(n); n.parentNode = host; }, removeChild(n) { kids.splice(kids.indexOf(n), 1); } };
  const byId = {};
  const query = { '#shop .pb-more': host };
  const tile = (id, extra = {}) => ({ name: 'Mug <b>' + id + '</b>', shelf: 'Mugs & drinkware', photo: 'https://design.jtees.net/core/raws/products/cup_back.png',
    bg: '#ffffff', box: { x: 18.93, y: 6.61, w: 47.72, h: 50.66 }, price: 'From $13.98 each', link: D + 'editor.php?product_base=' + id + '&readymade=7', ...extra });
  const sc = { name: 'Class <i>of</i> 2027', link: D + 'ready-made.php?id=7', art: 'https://design.jtees.net/data/templates/2026/11/a.png?v=1',
    tiles: [tile(523), tile(524), tile(1, { link: 'https://evil.example/' }), tile(2, { photo: 'javascript:alert(1)' }), tile(3, { box: { x: 0, y: 0, w: 0, h: 1 } }),
      tile(530), tile(27), tile(25)] };
  const feed = (s) => ({ categories: [], best: [], products: [], readymades: [], ...(s ? { showcase: s } : {}) });
  runPageScript(feed(sc), {}, { byId, query });
  assert.strictEqual(kids.length, 1, 'one strip, after the shelves');
  const strip = kids[0];
  assert.strictEqual(strip.id, 'pb-showcase');
  assert.strictEqual(strip.kids[0].kids[0].textContent, 'One design, every product');
  assert.strictEqual(strip.kids[0].kids[1].href, D + 'ready-made.php?id=7');
  assert.match(strip.kids[1].textContent, /“Class <i>of<\/i> 2027”/, 'the design\'s name is text, never HTML');
  const cards = strip.kids[2].kids;
  assert.deepStrictEqual(cards.map((c) => c.href), [523, 524, 530, 27].map((id) => D + 'editor.php?product_base=' + id + '&readymade=7'),
    'bad tiles are left out, and an odd last one, so phones show full rows of two');
  const card = cards[0];
  assert.deepStrictEqual([card['data-from'], card['data-card']], ['home_showcase', 'showcase'], 'counted by the delegated click listener');
  const [ph, art] = card.kids[0].kids[0].kids;
  assert.strictEqual(ph.src, 'https://design.jtees.net/core/raws/products/cup_back.png');
  assert.strictEqual(art.src, sc.art);
  assert.strictEqual(art.style.left, '18.93%');
  assert.strictEqual(card.kids[1].kids[0].textContent, 'Mug <b>523</b>', 'product names are text');
  assert.strictEqual(card.kids[1].kids[1].textContent, 'From $13.98 each');
  /* A picture that fails later: its tile goes, and the one left over, so
     rows stay full; under four, the strip goes. */
  const photo = (c) => c.kids[0].kids[0].kids[0];
  photo(cards[1]).onerror();
  assert.deepStrictEqual(cards.map((c) => !!c.hidden), [false, true, false, true]);
  assert.strictEqual(strip.hidden, true, 'two left: no strip');
  byId['pb-showcase'] = strip;
  runPageScript(feed({ ...sc, tiles: [tile(1), tile(2), tile(3), tile(4), tile(5), tile(6)] }), {}, { byId, query });
  const six = kids[0].kids[2].kids;
  six[0].kids[0].kids[0].kids[1].onerror();
  assert.deepStrictEqual(six.map((c) => !!c.hidden), [true, false, false, false, false, true], 'a design that fails: four left, two a row');
  assert.ok(!kids[0].hidden);
  byId['pb-showcase'] = kids[0];
  runPageScript(feed(null), {}, { byId, query });
  assert.strictEqual(kids.length, 0, 'gone when the feed has none');
  runPageScript(feed({ ...sc, tiles: sc.tiles.slice(0, 3) }), {}, { byId: {}, query });
  assert.strictEqual(kids.length, 0, 'fewer than four good tiles: no strip');
  runPageScript(feed({ ...sc, art: 'https://evil.example/a.png' }), {}, { byId: {}, query });
  assert.strictEqual(kids.length, 0, 'art off the two image hosts: no strip');
});
