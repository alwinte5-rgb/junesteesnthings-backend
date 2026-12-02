'use strict';

/* The holiday, event and new service pages (tools/occasion-pages.js, from
 * assets/data/occasion-pages.json), written for search first (owner,
 * 2026-10-17). What must hold on every one:
 *   - the file on disk is what the generator writes (else: --write);
 *   - copy plus FAQ is at least 800 words, the title fits a search result
 *     (<= 60) and so does the description (<= 155);
 *   - the keyword is in the H1 and the first 100 words of copy;
 *   - FAQPage and Service schema are present and parse;
 *   - nothing promises rush, same-week or free shipping;
 *   - every page is in the sitemap and in the menu;
 *   - a holiday page's "order by" date is the marketing calendar's.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const O = require('../tools/occasion-pages');
const CAL = require('../tools/lib/marketing-calendar');

const PUBLIC = path.join(__dirname, '..', 'public');
const read = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const pages = O.load().pages;
const words = (s) => (String(s).replace(/<[^>]+>/g, ' ').match(/[A-Za-z0-9'’-]+/g) || []).length;

test('every occasion page is current (else: node tools/occasion-pages.js --write)', () => {
  assert.deepStrictEqual(O.run('check'), []);
});

test('each page is written for search', () => {
  for (const p of pages) {
    const copy = p.sections.map((s) => s.h2 + ' ' + s.p.join(' ')).join(' ');
    const faq = p.faq.map((f) => f.q + ' ' + f.a).join(' ');
    const n = words(p.pitch + ' ' + copy + ' ' + faq);
    assert.ok(n >= 800, `${p.path}: ${n} words`);
    assert.ok(p.title.length <= 60, `${p.path}: title ${p.title.length}`);
    assert.ok(p.meta.length <= 155 && p.meta.length >= 100, `${p.path}: description ${p.meta.length}`);
    const kw = p.keyword.toLowerCase();
    // "&" in a heading reads as "and" to search engines.
    const h1 = p.h1.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/ & /g, ' and ').toLowerCase();
    const first = (p.sections[0].p.join(' ')).split(/\s+/).slice(0, 100).join(' ').toLowerCase();
    assert.ok(h1.includes(kw.replace(/^custom /, '')) || p.title.replace(/ & /g, ' and ').toLowerCase().includes(kw), `${p.path}: keyword in the H1 or title`);
    assert.ok(first.includes(kw), `${p.path}: keyword in the first 100 words`);
    assert.doesNotMatch(p.title + p.meta + copy + faq, /fast (local )?turnaround|same[- ]week|free shipping|1.2 days|\brush\b/i, p.path);
  }
});

test('each page carries parsable Service and FAQPage schema, and is in the sitemap and the menu', () => {
  const sitemap = read('sitemap.xml');
  const nav = read('assets/data/site-nav.json');
  for (const p of pages) {
    const html = read(p.path);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    assert.ok(blocks.some((b) => b['@type'] === 'FAQPage' && b.mainEntity.length === p.faq.length), `${p.path}: FAQPage`);
    assert.ok(blocks.some((b) => b['@type'] === 'Service'), `${p.path}: Service`);
    assert.ok(sitemap.includes(`<loc>https://www.jtees.net/${p.path}</loc>`), `${p.path}: in the sitemap`);
    assert.ok(nav.includes(`"/${p.path}"`), `${p.path}: in the menu`);
  }
});

test('a holiday page gives the date rule and lead time, never a computed date that goes stale', () => {
  const a = new Date(Date.UTC(2026, 9, 17)), b = new Date(Date.UTC(2027, 2, 3));
  for (const p of pages.filter((x) => x.calendar)) {
    const o = CAL.OCCASIONS.find((x) => x.id === p.calendar);
    assert.ok(o && o.note, `${p.path}: ${p.calendar} has a note`);
    const html = O.render(p, '<style></style>', '', a);
    assert.ok(html.includes(o.note.replace(/'/g, '&#39;')) || html.includes(o.note), `${p.path}: note`);
    assert.match(html, o.orderNote ? /Small orders take 5–10 business days/ : /Order at least 2 weeks ahead/, p.path);
    assert.doesNotMatch(html, /four weeks|4 weeks/i, p.path);
    assert.strictEqual(html, O.render(p, '<style></style>', '', b), `${p.path}: the page must not change with the build date`);
  }
});

test('the calendar order-by leaves room for 7 business days (owner, 2026-10-28: small orders 5-7; 5-10 since 2026-11-14)', () => {
  assert.ok(CAL.DEFAULT_LEAD.orderByDays >= 14);
});

test('the short grad addresses lead to the graduation page', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const m = src.match(/app\.get\(\[('\/grad'[^\]]*)\],\s*\(_req, res\) => res\.redirect\(301, '([^']+)'\)\)/);
  assert.ok(m, 'the /grad route');
  for (const p of ["'/graduation'", "'/prom'", "'/grad/*'"]) assert.ok(m[1].includes(p), p);
  assert.ok(pages.some((p) => `/${p.path}` === m[2]), `${m[2]} is an occasion page`);
  assert.strictEqual(CAL.OCCASIONS.find((o) => o.id === 'graduation').page, m[2], 'the calendar points at the same page');
});

/* Owner, 2026-12-02 ("fix it"): every grad ad, flyer and post says "Text GRAD"
   and sends people to this page, so the page itself must offer a text whose
   message is the keyword alone (the site's "Text Us" fills in a sentence the
   GRAD reply ignores), and "Design Your Own" must open the grad designs. */
test('the graduation page texts GRAD and opens the grad designs', () => {
  const GK = require('../tools/lib/grad-keyword');
  const p = pages.find((x) => x.calendar === 'graduation');
  const html = read(p.path);
  const part = (open) => {
    const a = html.indexOf(open);
    assert.ok(a !== -1, `${open} is on the page`);
    return html.slice(a, html.indexOf('</section>', a));
  };
  const hero = part('<section class="hero">');
  const cta = part('<section class="cta-band">');
  for (const [name, part] of [['hero', hero], ['bottom', cta]]) {
    const bodies = [...part.matchAll(/href="sms:\+17739004592\?&amp;body=([^"]*)"/g)].map((m) => decodeURIComponent(m[1]));
    assert.strictEqual(bodies.length, 1, `${name}: one Text GRAD button`);
    assert.ok(GK.isKeyword(bodies[0]), `${name}: "${bodies[0]}" gets the GRAD reply`);
  }
  assert.match(hero, /<a href="https:\/\/design\.jtees\.net\/collection\.php\?c=graduation" class="btn btn-gold">🎨 Design Your Own/);
  assert.match(html, /<div class="pb-sticky"[^>]*><a href="https:\/\/design\.jtees\.net\/collection\.php\?c=graduation" class="pb-sticky-go"/, 'the phone sticky Design yours too');
});

test('a page button that cannot work fails the build', () => {
  const p = pages.find((x) => x.calendar === 'graduation');
  assert.throws(() => O.render({ ...p, text: 'GRAD SHIRTS' }, '<style></style>', '', new Date()), /keyword the server answers/);
  assert.throws(() => O.render({ ...p, text: 'HELLO' }, '<style></style>', '', new Date()), /keyword the server answers/);
  assert.throws(() => O.render({ ...p, design: 'https://evil.example/x.php' }, '<style></style>', '', new Date()), /design\.jtees\.net/);
  const printPage = pages.find((x) => x.kind === 'print');
  assert.throws(() => O.render({ ...printPage, text: 'GRAD' }, '<style></style>', '', new Date()), /for event pages/);
  const other = pages.find((x) => x.kind === 'event' && x.calendar !== 'graduation');
  const html = O.render(other, '<style></style>', '', new Date());
  assert.ok(html.includes('<a href="https://design.jtees.net/products.php" class="btn btn-gold">'), 'other pages keep the whole catalog');
  assert.doesNotMatch(html, /body=GRAD/, 'other pages get no GRAD button');
  assert.ok(read(other.path).includes('<a href="https://design.jtees.net/products.php" class="pb-sticky-go"'), 'other pages keep the catalog on the sticky bar');
});
