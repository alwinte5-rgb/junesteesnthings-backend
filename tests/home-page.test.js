'use strict';

/* jtees.net is the shop's one homepage (2026-10): design.jtees.net's front
 * page was merged into it, shopping first, and that front page will redirect
 * here. What must hold:
 *   - nothing either old homepage said is lost (headings, FAQ questions);
 *   - the owner's settled wording is used, and the old wording is gone;
 *   - the Shop works with no script and no feed (built-in cards);
 *   - no link points at design.jtees.net's front page, which redirects here
 *     (a loop);
 *   - the FAQ structured data matches the questions on the page.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const text = page.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

test('every section from both old homepages is still here', () => {
  const headings = [
    // jtees.net
    'Your Vision.', 'Our Services', "Our Portfolio — See What We've Made", "More Than A Print Shop —",
    'Give the Gift of Custom Made', 'What Our Customers Say', 'Frequently Asked Questions',
    'Ready To Bring Your Vision To Life?',
    // design.jtees.net
    // "Ready to Customize" and "How to Order" left on 2026-10-17 (owner): the
    // shop is category shelves now, and the Design Lab section shows the steps.
    'Custom T-Shirts & Apparel', 'Custom Apparel for Every Occasion',
    'The Design Lab makes it fun & easy',
    'Ideas & Tips for Your Custom Apparel', 'Product Experts, 7 Days a Week',
    'Custom T-Shirts, Hoodies & More in Chicago', 'Real Human Support', 'No Minimums',
  ];
  for (const h of headings) assert.ok(text.includes(h), 'missing: ' + h);
});

test('every FAQ question from both homepages is answered, and the structured data matches', () => {
  const questions = [
    'Do you have minimums?', 'How much does a custom shirt cost?', 'How fast can you get my order done?',
    'How do I get a quote?', "I don't have a design — can you help?", 'What file types do you need?',
    'Can I order for a group or business?', 'Where are you located, and can I pick up?', 'Do you ship?',
    'How do I care for my custom apparel?',
  ];
  const faq = page.slice(page.indexOf('<section id="faq"'), page.indexOf('</section>', page.indexOf('<section id="faq"')));
  const shown = [...faq.matchAll(/<summary>(.*?)<\/summary>/g)].map((m) => m[1]);
  assert.deepStrictEqual(shown, questions);
  const ld = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1])).find((d) => d['@type'] === 'FAQPage');
  assert.deepStrictEqual(ld.mainEntity.map((q) => q.name), questions);
  for (const q of ld.mainEntity) assert.doesNotMatch(q.acceptedAnswer.text, /</, 'structured data is plain text: ' + q.name);
});

test("the owner's turnaround and file-type wording, and none of the old", () => {
  assert.match(text, /Small orders take 5–10 business days and larger orders 7–14, depending on the project/);
  assert.match(text, /Need it in under 5 days\? Rush turnaround is available for a fee\./);
  assert.match(text, /Designing online: upload PNG, JPG, or WEBP/);
  assert.match(text, /Getting a quote: we take vector files \(AI, EPS, SVG\)/);
  for (const old of [/about 7 days/i, /7-Day Delivery/i, /5–7 business/]  /* 5–10 is the owner's wording again (2026-11-14) */) assert.doesNotMatch(text, old);
});

test('the Shop is three category shelves of real products, all into the designer', () => {
  const PB = require('../tools/page-blocks');
  const { data } = PB.load();
  const box = page.slice(page.indexOf('<!-- pb-shelves:start'), page.indexOf('<!-- pb-shelves:end'));
  assert.strictEqual((box.match(/class="pb-shelf"/g) || []).length, 3, 'three categories');
  const links = [...box.matchAll(/<a class="pb-card" href="([^"]+)"/g)].map((m) => m[1]);
  assert.strictEqual(links.length, 12, 'four products per category');
  for (const l of links) assert.match(l, /^https:\/\/design\.jtees\.net\/product\.php\?product_id=\d+$/);
  assert.doesNotMatch(box, /\.svg"/, 'no drawn placeholders (signs)');
  assert.strictEqual((box.match(/class="pb-pr">From \$\d+\.\d\d each, printing included</g) || []).length, 12, 'an all-in price on every card');
  assert.deepStrictEqual(PB.run('check'), [], 'shelves match page-blocks.json');
  assert.ok(data.home.shelves.length === 3);
  /* A ?v= cache-buster is allowed (Codex #198); the tag itself must stay. */
  assert.match(page, /<script src="\/assets\/js\/shop-feed\.js(\?v=[\w.-]+)?" defer><\/script>/);
  assert.match(page, /id="shop"/, 'design.jtees.net/ will redirect to /#shop');
});

test("nothing links to the designer's front page, which will redirect here", () => {
  assert.doesNotMatch(page, /href="https:\/\/design\.jtees\.net\/?"/);
});

test('the quote path is kept: hero button, form, and quote bar', () => {
  // Straight to the form, not the heading above it (owner, 2026-10-17).
  assert.match(page, /href="#quote-form" class="btn btn-secondary" data-from="hero">Get a Free Quote/);
  assert.match(page, /#quote-form, #contact \{ scroll-margin-top: 150px; \}/, 'clear of the sticky header');
  assert.match(page, /<form id="quote-form" action="\/submit" method="POST">/);
  assert.match(page, /id="quote-bar"/);
});

test('the live cards are built without innerHTML', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'shop-feed.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|document\.write/);
});

test('clicks are tracked by one document listener, so live cards count too', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'analytics.js'), 'utf8');
  assert.match(js, /document\.addEventListener\('click'/);
  assert.match(js, /jtTrack\('shop_card_click'/);
  assert.match(js, /jtTrack\('designer_open', \{ href: href, from: whereFrom\(a\) \}\)/);
});

test('the Google Ads tag loads with GA4, but never on a private quote page', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'analytics.js'), 'utf8');
  assert.match(js, /var ADS_ID = 'AW-433023263'/);
  assert.match(js, /if \(!QUOTE_PAGE\) window\.gtag\('config', ADS_ID\)/);
});

/* Owner, 2026-12-13: the homepage doubles as our store and a trust system,
   so the shop comes straight after the hero and the promises (this replaces
   the 2026-10-17 order, where Our Work and the Design Lab came before the
   products); how an order works and the reviews follow it, then our work
   and the Design Lab. */
test('the homepage order: hero, promises, shop, how it works, reviews, our work, Design Lab; no sideways photo slider (#345)', () => {
  const at = (id) => { const i = page.indexOf(`id="${id}"`); assert.ok(i !== -1, id); return i; };
  const order = ['home', 'promises', 'shop', 'how', 'reviews', 'portfolio', 'design-lab', 'tools', 'occasions', 'contact', 'faq'];
  for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), `${order[i - 1]} before ${order[i]}`);
  assert.doesNotMatch(page, /splide/i, 'no carousel library');
  assert.doesNotMatch(page, /alt=""[^\s>]/, 'no alt cut short by a stray quote');
});

/* Owner, 2026-12-13: the homepage leads with four doors (design it yourself,
   pick a ready-made, plan an event once the occasion kit is on, get a quote),
   then shows every product type and the built-in tools. */
test('the hero opens with the doors: design it, pick a ready-made, get a quote', () => {
  const hero = page.slice(page.indexOf('<section class="hero" id="home">'), page.indexOf('</section>', page.indexOf('<section class="hero" id="home">')));
  const doors = [...hero.matchAll(/<div class="hero-door"[^>]*>\s*<b>([^<]+)<\/b>/g)].map((m) => m[1]);
  assert.deepStrictEqual(doors, ['🎨 Design it yourself', '✨ Pick a ready-made', '💬 Get a quote']);
  assert.match(hero, /href="https:\/\/design\.jtees\.net\/editor\.php\?product_base=12" class="btn btn-primary" data-from="hero">Start Designing/);
  assert.match(hero, /id="hero-door-rm"[\s\S]*?href="\/shop-designs" class="btn btn-primary" data-from="hero_readymade">/);
  assert.match(hero, /href="#quote-form" class="btn btn-secondary" data-from="hero">Get a Free Quote/);
  assert.doesNotMatch(hero, /Plan an event|\/kit/, 'no event door until the occasion kit is switched on');
  /* The phone rules sit in the 600px block that also holds the hero's own
     phone sizing, not in some other breakpoint. */
  const phone = page.slice(page.indexOf('@media(max-width:600px){\n      .hero{min-height:0;'), page.indexOf('\n    }', page.indexOf('@media(max-width:600px){\n      .hero{min-height:0;')));
  assert.ok(phone.length > 0, 'the hero phone block');
  assert.match(phone, /\.hero-door b,\.hero-door span\{display:none;\}/, 'phones show the three buttons alone');
  assert.match(phone, /\.hero-doors\{grid-template-columns:1fr;/, 'one under another');
  assert.doesNotMatch(page, /:has\(/, 'no :has(): older browsers drop the whole rule');
});

test('the built-in tools sit in the Design Lab section and open live tools only', () => {
  const lab = page.slice(page.indexOf('id="design-lab"'), page.indexOf('</section>', page.indexOf('id="design-lab"')));
  const box = lab.slice(lab.indexOf('id="tools"'));
  assert.ok(box.length > 0, 'the tools are inside the Design Lab section, so the sections still alternate (#345)');
  const cards = [...box.matchAll(/<a class="jt-tool"(?: id="tool-rm")? href="([^"]+)" data-from="home_tools">/g)].map((m) => m[1]);
  assert.strictEqual(cards.length, 6);
  for (const h of cards) assert.match(h, /^(https:\/\/design\.jtees\.net\/(editor|products)\.php(\?product_base=12)?|\/shop-designs|#quote-form|sms:\+17739004592)$/, h);
  assert.doesNotMatch(box, /See it in place/, 'not before the Gooten preview is live');
});

test('under the category shelves: every other product type, real photos, into the designer', () => {
  const PB = require('../tools/page-blocks');
  const { data } = PB.load();
  const box = page.slice(page.indexOf('<!-- pb-more:start'), page.indexOf('<!-- pb-more:end'));
  assert.ok(page.indexOf('<!-- pb-shelves:end') < page.indexOf('<!-- pb-more:start'), 'after the category shelves');
  assert.ok(page.indexOf('<!-- pb-more:end') < page.indexOf('id="reviews"'), 'inside the Shop section');
  assert.deepStrictEqual([...box.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]), data.home.more.map((m) => m.heading.replace(/&/g, '&amp;')));
  const links = [...box.matchAll(/<a class="pb-card" href="([^"]+)" data-from="home_more"/g)].map((m) => m[1]);
  assert.deepStrictEqual(links, data.home.more.flatMap((m) => m.products).map((id) => data.catalog[id].link));
  for (const l of links) assert.match(l, /^https:\/\/design\.jtees\.net\/product\.php\?product_id=\d+$/);
  assert.match(box, /product_id=523"/); assert.match(box, /product_id=524"/); assert.match(box, /product_id=530"/); assert.match(box, /product_id=539"/);
  assert.doesNotMatch(box, /\.svg"/, 'no drawn placeholders');
  assert.strictEqual((box.match(/printing included/g) || []).length, 4, 'totes, mugs and pillows show their all-in price');
});

/* ── Our store and a trust system (owner, 2026-12-13) ─────────────────── */

test('the hero shows the Google rating from reviews.json, the same as the reviews section and the business data', () => {
  const rv = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'data', 'reviews.json'), 'utf8'));
  const hero = page.slice(page.indexOf('<section class="hero" id="home">'), page.indexOf('</section>', page.indexOf('<section class="hero" id="home">')));
  const line = hero.slice(hero.indexOf('<p class="hero-rating">'));
  assert.ok(line.length > 0, 'a rating under the doors');
  assert.ok(hero.indexOf('hero-doors') < hero.indexOf('hero-rating'), 'after the doors');
  assert.match(line, new RegExp(`<b>${rv.rating}</b> on Google &middot; ${rv.count_on_google} reviews`));
  assert.match(line, /<a href="https:\/\/g\.page\/r\/CWKc1jS7iFKHEBM" target="_blank" rel="noopener" data-from="hero_rating">Read them on Google/, 'it opens the listing on Google, where every review can be read');
  assert.match(page, new RegExp(`<div class="rating-number">${rv.rating}</div>`), 'the reviews section says the same');
  assert.match(page, new RegExp(`Based on ${rv.count_on_google} Google Reviews`));
  const biz = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((d) => d['@id'] === 'https://www.jtees.net/#business');
  assert.deepStrictEqual([biz.aggregateRating.ratingValue, biz.aggregateRating.reviewCount], [String(rv.rating), String(rv.count_on_google)], 'and the business data');
  assert.match(page, /href="https:\/\/g\.page\/r\/CWKc1jS7iFKHEBM" target="_blank" rel="noopener" data-from="home_reviews">Read All Our Reviews on Google/, 'the reviews section links to them too');
});

test('our promises say only what the shop already keeps', () => {
  const box = page.slice(page.indexOf('id="promises"'), page.indexOf('</section>', page.indexOf('id="promises"')));
  const t = box.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&middot;/g, '·').replace(/\s+/g, ' ');
  const heads = [...box.matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1]);
  assert.deepStrictEqual(heads, ['See It Before You Pay', 'Printing Mistakes Made Right', 'Secure Checkout', 'Clear Turnaround', 'No Minimums', 'Real Human Support']);
  /* A proof is promised only for orders we design (terms: "Orders we design
     for you get a proof to approve"); a designer order is checked on screen. */
  assert.match(t, /Orders we design for you get a proof to approve before we print\./);
  assert.doesNotMatch(t, /proof before (we )?print|every order gets a proof/i);
  /* The terms: a printing error of ours, within 7 days of delivery, a reprint
     or store credit; custom items are final sale. Never a refund promise. */
  assert.match(t, /within 7 days of delivery and we'll make it right with a reprint or store credit\. Custom pieces are final sale/);
  assert.doesNotMatch(t, /refund|money back|guarantee/i);
  assert.match(box, /href="https:\/\/design\.jtees\.net\/terms\.php" data-from="home_promises"/);
  assert.match(t, /Small orders 5–10 business days, larger orders 7–14\. Need it sooner\? Rush is available for a fee\./);
  assert.match(t, /Black-owned & women-owned · Visits by appointment/);
  assert.doesNotMatch(t, /free shipping|walk-?ins?|same.day/i, 'no free shipping, walk-ins or same-day (owner rules)');
});

test('shop by category: apparel first and large, then the rest, every tile a real photo and a real page', () => {
  const PB = require('../tools/page-blocks');
  const { data } = PB.load();
  const box = page.slice(page.indexOf('<!-- pb-cats:start'), page.indexOf('<!-- pb-cats:end'));
  assert.ok(page.indexOf('<!-- pb-cats:start') > page.indexOf('id="shop-h"') && page.indexOf('<!-- pb-cats:start') < page.indexOf('<!-- pb-shelves:start'), 'under the shop heading, above the shelves');
  const main = box.slice(box.indexOf('pb-cats-main'), box.indexOf('pb-cats-more'));
  const names = (html) => [...html.matchAll(/<div class="pb-nm">([^<]+)<\/div>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&#39;/g, "'"));
  assert.deepStrictEqual(names(main), ['T-Shirts', 'Hoodies & Sweatshirts', 'Hats & Caps', 'Kids & Youth', "Women's", 'Polos & Business']);
  assert.deepStrictEqual(names(box.slice(box.indexOf('pb-cats-more'))), ['Tote Bags', 'Mugs & Drinkware', 'Pillows & Home Decor', 'Graduation Stoles', 'Big Head Cutouts', 'Ready-Made Designs']);
  for (const [, href] of box.matchAll(/<a class="pb-card pb-cat" href="([^"]+)"/g)) {
    assert.match(href, /^(https:\/\/design\.jtees\.net\/(products\.php\?category_id=\d+|product\.php\?product_id=\d+)|\/shop-designs)$/, href);
  }
  for (const [, src] of box.matchAll(/<img src="([^"]+)"/g)) {
    assert.match(src, /\.jpe?g$/, 'a real photo, never a drawing: ' + src);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', src)), src);
  }
  /* GA4's kind: catalog categories are "category", the one product tile
     "product", the ready-made page "page" (code review, PR #645). */
  assert.strictEqual((box.match(/data-from="home_cats" data-card="category"/g) || []).length, 10);
  assert.match(box, /href="https:\/\/design\.jtees\.net\/product\.php\?product_id=188" data-from="home_cats" data-card="product"/);
  assert.match(box, /href="\/shop-designs" data-from="home_cats" data-card="page" id="cat-rm"/);
  assert.deepStrictEqual(PB.validate(data), []);
});

test('trust marks on the homepage cards: "Printed in Chicago" only on what our own shop prints', () => {
  const PB = require('../tools/page-blocks');
  const { data } = PB.load();
  const cards = [...page.matchAll(/<a class="pb-card" href="https:\/\/design\.jtees\.net\/product\.php\?product_id=(\d+)"[\s\S]*?<\/a>/g)];
  assert.ok(cards.length >= 18);
  for (const [html, id] of cards) {
    const it = data.catalog['p' + id];
    assert.match(html, /<div class="pb-badges"><span>No minimum<\/span>/, 'p' + id);
    assert.strictEqual(/Printed in Chicago/.test(html), it.local === true, 'p' + id);
  }
  /* Never on a supplier's item or one the shop has not said it makes. */
  for (const id of ['p188', 'p539']) assert.notStrictEqual(data.catalog[id].local, true, id);
  for (const [id, c] of Object.entries(data.catalog)) if (c.local) assert.match(c.image, /\/shop\/(ssa-|listing-p52[34]|listing-p530)/, id);
  assert.strictEqual(PB.badges({ link: 'https://design.jtees.net/products.php?category_id=52' }), '', 'not on a category');
  /* Service pages keep their cards as they were. */
  const svc = fs.readFileSync(path.join(__dirname, '..', 'public', 'services', 'custom-tshirts-chicago.html'), 'utf8');
  assert.doesNotMatch(svc, /pb-badges/);
});

test('how an order works: four steps in the owner\'s words, pickup by appointment', () => {
  const box = page.slice(page.indexOf('id="how"'), page.indexOf('</section>', page.indexOf('id="how"')));
  assert.deepStrictEqual([...box.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]), ['Pick it', 'Make it yours', 'We print it', 'Pick up or ship']);
  assert.match(box, /Small orders take 5–10 business days, larger ones 7–14\./);
  /* Signs and partner-made items are not printed here: never say every piece is. */
  assert.match(box, /Most pieces are printed in our Lakeview shop\./);
  assert.doesNotMatch(box, /<p>Printed in our Lakeview shop/);
  assert.match(box, /Pick it up in Lakeview by appointment/);
  assert.match(box, /Orders we design for you get a proof to approve first\./);
});

test('SEO stays in place: title, description, canonical, one H1, both structured-data blocks', () => {
  assert.match(page, /<title>Custom T-Shirts &amp; Apparel in Chicago — Design Online or Get a Quote \| June's Tees<\/title>/);
  assert.match(page, /<meta name="description" content="Design custom t-shirts, hoodies, hats &amp; more online with AI help, or get a free quote for screen printing, embroidery, DTF, banners &amp; event decor\. Chicago, Black-owned &amp; women-owned, no minimums\." \/>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/www\.jtees\.net\/" \/>/);
  assert.strictEqual((page.match(/<h1[\s>]/g) || []).length, 1, 'one H1');
  assert.match(page, /<h1>Your Vision\.<br \/><em>Our Craft\.<\/em><\/h1>/);
  assert.match(page, /<h2 id="shop-h">Custom T-Shirts, Hoodies &amp; Hats<\/h2>/);
  const ld = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  assert.deepStrictEqual(ld.map((d) => d['@type']), [['LocalBusiness', 'ProfessionalService'], 'FAQPage']);
  /* Every new block is in the page itself, read without any script. */
  for (const id of ['promises', 'how']) assert.match(page, new RegExp(`<section class="jt-sec alt" id="${id}"`));
  assert.match(page, /<!-- pb-cats:start[\s\S]*class="pb-card pb-cat"[\s\S]*<!-- pb-cats:end -->/);
});

test('hero: the background follows the scroll with no lag, so no white band shows over the headline (2026-12-14)', () => {
  /* The parallax script moves .hero-bg as the page scrolls; a transform
     transition on it made the move ease over 8s, so scrolling back to the top
     left the hero's top 224px white for seconds (white "Your Vision." on white). */
  const rules = [...page.matchAll(/\.hero-bg\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(rules.length >= 2, 'the .hero-bg rule and its reduced-motion one');
  for (const r of rules) assert.doesNotMatch(r, /transition\s*:/, '.hero-bg has no transition for the parallax to lag behind, in any rule');
  assert.match(page, /heroBg\.style\.transform\s*=\s*`scale\(1\.05\)\s*translateY\(\$\{scrolled\s*\*\s*0\.3\}px\)`/, 'the parallax itself is unchanged');
  assert.match(page, /prefers-reduced-motion: reduce\)'\)\.matches/, 'no parallax for visitors who ask for less motion');
});
