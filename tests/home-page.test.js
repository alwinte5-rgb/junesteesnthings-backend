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
  assert.strictEqual((box.match(/class="pb-pr">From \$\d+\.\d\d \+ printing</g) || []).length, 12, 'a price on every card');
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

test('the homepage keeps the service-page order and never slides photos sideways (#345); Design Lab before the products', () => {
  const at = (id) => { const i = page.indexOf(`id="${id}"`); assert.ok(i !== -1, id); return i; };
  const order = ['home', 'portfolio', 'design-lab', 'tools', 'shop', 'reviews', 'contact', 'faq'];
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
  assert.strictEqual((box.match(/printing included/g) || []).length, 3, 'mugs and pillow show their all-in price');
});
