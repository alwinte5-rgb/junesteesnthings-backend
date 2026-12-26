'use strict';
/* The quality check every uploaded blog page goes through (tools/lib/blog-quality.js;
   owner, 2026-12-26: "a process that confirms seo, backlinks, links to products, and
   more quality blog qualifications ... not just for this blog but all of them. For
   future html files. Flag issues automatically or make the changes"). */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Q = require('../tools/lib/blog-quality');
const BLOG = require('../tools/lib/blog');
const PAGE = require('../tools/lib/blog-html');
const { legacyRedirect } = require('../tools/lib/legacy-redirects');

const CLOUD = 'jtcloud';
const ourImage = (u) => BLOG.ourPhoto(u, CLOUD);
/* Sentences of 12 words: easy to read, and countable. */
const sentences = (n, w = 'shirts') => Array.from({ length: n }, (_, i) => `Family ${w} for the season ${i} make every gathering feel warm and bright.`).join(' ');

const KW = 'custom family shirts';
const GOOD_BODY = `
<div class="blog-hero"><span class="post-category">Holidays</span><h1>Custom Family Shirts for the Holidays in Chicago</h1></div>
<main><article>
<p>Planning custom family shirts this year? ${sentences(10)}</p>
<h2>Why custom family shirts make the photo</h2><p>${sentences(10)}</p><p>${sentences(10)}</p>
<ul><li>Matching colors</li><li>Names on the back</li></ul>
<h2>Which shirt should we pick?</h2><p>${sentences(10)}</p><p>${sentences(9)} See <a href="/services/custom-tshirts-chicago.html">custom t-shirts in Chicago</a> and our
<a href="/occasions/christmas-shirts-chicago.html">Christmas shirt ideas</a>, or read <a href="/blog/group-event-shirt-ideas.html">group event shirt ideas</a>.</p>
<figure><img src="/assets/images/blog/family.webp" alt="A family in matching red holiday shirts"><figcaption>Our work</figcaption></figure>
<h2>Start your family shirts</h2><p>${sentences(10)}</p><p>${sentences(4)} Pick the <a href="https://design.jtees.net/product.php?product_id=12">Gildan heavy cotton tee</a>,
browse <a href="https://design.jtees.net/collection.php?c=family-reunion">family reunion designs</a> or
<a href="https://design.jtees.net/editor.php?product_base=12">start designing</a>. Read the <a href="https://www.pantone.com/color-of-the-year">color of the year</a>.</p>
</article></main>`;
const doc = (body, head = '') => `<!doctype html><html><head><title>Custom Family Shirts for the Holidays | June's Tees</title>
<meta name="description" content="Custom family shirts for the holidays in Chicago: how to pick colors, shirts and names so every family photo looks great, from June's Tees & Things.">
<meta name="keywords" content="${KW}, holiday shirts">
<link rel="canonical" href="https://www.jtees.net/blog/custom-family-shirts-holidays.html">${head}</head><body>${body}</body></html>`;

function page(body = GOOD_BODY, over = {}, head = '') {
  const r = PAGE.readUpload(doc(body, head), { categories: BLOG.CATEGORIES, ourImage });
  return { title: r.title, slug: r.slug, description: r.description, keyword: r.keyword, category: r.category,
    body: r.body, css: r.css, format: 'html', hero_url: '', hero_alt: '', ...over };
}
const SITE = new Set(['/services/custom-tshirts-chicago.html', '/occasions/christmas-shirts-chicago.html', '/blog/group-event-shirt-ideas.html',
  '/services/screen-printing.html', '/contact', '/shop-designs', '/print/table-covers.html', '/blog/']);
const FACTS = { pageExists: (p) => SITE.has(p), designer: new Map([['product:12', 'ok'], ['collection:family-reunion', 'ok']]), others: [] };
const item = (r, id) => r.items.find((i) => i.id === id);
const failing = (r) => r.mustFix.map((i) => i.id).sort();

test('links are sorted into our pages, our products, the designer, outside sites and the rest', () => {
  const c = (u) => Q.classify(u, { slug: 'this-post' });
  assert.deepStrictEqual(c('/services/screen-printing.html'), { kind: 'page', path: '/services/screen-printing.html' });
  assert.deepStrictEqual(c('https://jtees.net/occasions/x.html#top'), { kind: 'page', path: '/occasions/x.html' }, 'the bare domain and a #part are ours');
  assert.deepStrictEqual(c('group-event-shirt-ideas.html'), { kind: 'page', path: '/blog/group-event-shirt-ideas.html' }, 'relative to the blog');
  assert.strictEqual(c('/').kind, 'home');
  assert.strictEqual(c('https://www.jtees.net/blog/this-post.html').kind, 'self');
  assert.deepStrictEqual(c('https://design.jtees.net/product.php?product_id=12'), { kind: 'product', key: 'product:12' });
  assert.deepStrictEqual(c('https://design.jtees.net/editor.php?product_base=12&color=red'), { kind: 'product', key: 'product:12' }, 'the designer on a product is that product');
  assert.deepStrictEqual(c('/p/12'), { kind: 'product', key: 'product:12' });
  assert.deepStrictEqual(c('https://design.jtees.net/products.php?category_id=55'), { kind: 'product', key: 'category:55' });
  assert.deepStrictEqual(c('https://design.jtees.net/products.php'), { kind: 'product', key: 'products' });
  assert.deepStrictEqual(c('https://design.jtees.net/collection.php?c=birthday'), { kind: 'product', key: 'collection:birthday' });
  assert.deepStrictEqual(c('/print/table-covers.html'), { kind: 'product', key: 'page:/print/table-covers.html', path: '/print/table-covers.html' });
  assert.strictEqual(c('/shop-designs').kind, 'product');
  assert.strictEqual(c('https://design.jtees.net/product.php?product_id=abc').key, 'bad', 'a product address with no real number is broken');
  assert.strictEqual(c('https://design.jtees.net/collection.php?c=../../etc').key, 'bad');
  assert.strictEqual(c('https://design.jtees.net/cart.php').kind, 'designer');
  assert.deepStrictEqual(c('https://www.pantone.com/x'), { kind: 'outside', host: 'www.pantone.com' });
  assert.strictEqual(c('https://evil.jtees.net.example.com/').kind, 'outside');
  assert.strictEqual(c('tel:+17739004592').kind, 'contact');
  assert.strictEqual(c('#faq').kind, 'anchor');
  assert.strictEqual(c('javascript:alert(1)').kind, 'bad');
});

test('the designer is asked once per product, with only the number or slug read from the link', () => {
  const checks = Q.productChecks([
    'https://design.jtees.net/product.php?product_id=12', 'https://design.jtees.net/editor.php?product_base=12', '/p/12',
    'https://design.jtees.net/products.php?category_id=55', 'https://design.jtees.net/collection.php?c=birthday',
    'https://design.jtees.net/products.php', '/print/table-covers.html', 'https://design.jtees.net/product.php?product_id=1;drop', '/contact']);
  assert.deepStrictEqual(checks, [
    { key: 'product:12', check: 'product', id: '12' },
    { key: 'category:55', check: 'category', id: '55' },
    { key: 'collection:birthday', check: 'collection', id: 'birthday' }]);
});

test('a good page passes everything required', () => {
  const r = Q.report(page(), FACTS);
  assert.deepStrictEqual(failing(r), [], JSON.stringify(r.mustFix.map((i) => i.label)));
  assert.deepStrictEqual(BLOG.readyErrors(page(), { cloud: CLOUD, facts: FACTS }), []);
  for (const id of ['posts', 'words', 'outside', 'designer', 'ask', 'question', 'lists', 'local', 'prices', 'photo', 'h-order', 'kw-own', 'kw-share']) {
    assert.ok(item(r, id).ok, `${id}: ${item(r, id).label}`);
  }
  assert.ok(!item(r, 'cover').ok, 'no cover photo set');
  assert.match(Q.summary(r), /^Quality check: \d+ of \d+ passed; everything required passes, 1 tip not done yet\.$/);
});

test('each required check stops the post, with a fix that says what to do', () => {
  const errs = (p, facts = FACTS) => BLOG.readyErrors(p, { cloud: CLOUD, facts });
  assert.ok(errs(page(GOOD_BODY, { keyword: '' })).some((e) => /^Set a main keyword/.test(e)));
  assert.ok(errs(page(GOOD_BODY, { title: 'Holiday Shirts for Everyone in Our City' })).includes('Use the main keyword in the title.'));
  assert.ok(errs(page(GOOD_BODY, { description: 'Short.' })).includes('The short description should be 120 to 160 characters (now 6).'));
  assert.ok(errs(page(GOOD_BODY, { description: 'x'.repeat(130) })).includes('Use the main keyword in the short description.'));
  const late = GOOD_BODY.replace('Planning custom family shirts this year?', 'Planning this year?');
  assert.ok(errs(page(late)).includes('Use the main keyword in the first 100 words.'));
  const noHead = late.replace(/<h1>[^<]*<\/h1>/, '<h1>Holidays in Chicago</h1>').replace('Why custom family shirts make the photo', 'Why it makes the photo');
  assert.ok(errs(page(noHead)).includes('Use the main keyword in the main heading or a section heading.'));
  const twoH1 = GOOD_BODY.replace('<h2>Start your family shirts</h2>', '<h1>Start your family shirts</h1>');
  assert.ok(errs(page(twoH1)).some((e) => /has 2 main headings \(h1\)/.test(e)));
  const thin = GOOD_BODY.replace(/<p>Family[\s\S]*?<\/p>/g, '<p>A few words.</p>');
  assert.ok(errs(page(thin)).some((e) => /needs at least 600\.$/.test(e)));
  const twoSections = GOOD_BODY.replace('<h2>Which shirt should we pick?</h2>', '');
  assert.ok(errs(page(twoSections)).some((e) => /at least 3 sections with headings \(h2\); it has 2\./.test(e)));
  const fewPages = GOOD_BODY.replace(/<a href="\/(occasions|blog)[^>]*>[^<]*<\/a>/g, 'ideas');
  assert.ok(errs(page(fewPages)).some((e) => /^Link to at least 2 of our other pages .* it has 1\.$/.test(e)));
  const fewProducts = GOOD_BODY.replace(/<a href="https:\/\/design\.jtees\.net\/(collection|editor)[^>]*>[^<]*<\/a>/g, 'designs');
  assert.ok(errs(page(fewProducts)).some((e) => /^Link to at least 2 of our products .* it has 1\.$/.test(e)), 'the same product twice is one product');
  const bare = GOOD_BODY.replace('alt="A family in matching red holiday shirts"', 'alt=""').replace('<figcaption>Our work</figcaption>', '');
  assert.ok(errs(page(bare)).some((e) => /alt text/.test(e)));
});

test('a link to a page we do not have, or a product the designer does not have, must be fixed', () => {
  const broken = GOOD_BODY.replace('/occasions/christmas-shirts-chicago.html', '/occasions/xmas.html');
  const r = Q.report(page(broken), FACTS);
  assert.strictEqual(item(r, 'pages-real').label, 'Links to pages we do not have: /occasions/xmas.html');
  assert.ok(BLOG.readyErrors(page(broken), { cloud: CLOUD, facts: FACTS }).includes('Fix the links to pages we do not have: /occasions/xmas.html.'));
  const gone = { ...FACTS, designer: new Map([['product:12', 'missing'], ['collection:family-reunion', 'ok']]) };
  assert.strictEqual(item(Q.report(page(), gone), 'products-real').label, 'Product links that open no product: product 12');
  const junk = GOOD_BODY.replace('product_id=12', 'product_id=twelve');
  assert.match(item(Q.report(page(junk), FACTS), 'products-real').label, /a designer link with no real product number/);
});

test('a link that could not be checked never stops a post: it shows as not checked', () => {
  const r = Q.report(page(), { ...FACTS, designer: new Map([['product:12', 'unknown']]) });
  const it = item(r, 'products-real');
  assert.ok(it.ok && it.unchecked);
  assert.match(it.label, /2 could not be checked just now/);
  const none = Q.report(page(), {});
  assert.ok(item(none, 'pages-real').ok && item(none, 'pages-real').unchecked, 'the server could not say which pages exist');
  assert.deepStrictEqual(failing(none), []);
});

test('the advice: another post on the same keyword, overused keyword, vague link words, no prices, long paragraphs', () => {
  const twin = Q.report(page(), { ...FACTS, others: [{ slug: 'older-post', title: 'Family Shirts 101', keyword: 'Custom Family Shirts' }] });
  assert.strictEqual(item(twin, 'kw-own').label, 'Another live post already aims at this keyword: "Family Shirts 101"');
  assert.ok(item(Q.report(page(), { ...FACTS, others: [{ slug: 'custom-family-shirts-holidays', keyword: KW }] }), 'kw-own').ok, 'a post is not its own twin');
  const stuffed = GOOD_BODY.replace(/Family shirts for the season/g, 'Custom family shirts custom family shirts');
  assert.match(item(Q.report(page(stuffed), FACTS), 'kw-share').label, /overused \(now \d+(\.\d)?% of the words\)/);
  const vague = GOOD_BODY.replace('>Christmas shirt ideas<', '>click here<');
  assert.strictEqual(item(Q.report(page(vague), FACTS), 'words').label, 'Link words say where they go (not "click here")');
  const priced = GOOD_BODY.replace('Matching colors', 'Shirts from $12');
  assert.ok(!item(Q.report(page(priced), FACTS), 'prices').ok);
  const wall = GOOD_BODY.replace(sentences(4), sentences(14).replace(/\. /g, ', and '));
  assert.ok(!item(Q.report(page(wall), FACTS), 'sentences').ok || !item(Q.report(page(wall), FACTS), 'paragraphs').ok);
  const h3first = GOOD_BODY.replace('<h2>Why custom family shirts make the photo</h2>', '<h3>Why custom family shirts make the photo</h3>');
  assert.ok(!item(Q.report(page(h3first), FACTS), 'h-order').ok);
});

test('a row typed the first way has no page to check: it only asks for the upload', () => {
  const typed = { ...BLOG.fromForm({ title: 'Graduation shirts in Chicago for families', keyword: 'graduation shirts', category: 'Graduation',
    description: 'd'.repeat(90) }, { cloud: CLOUD }), format: 'marks', body: `## One\n\n${sentences(30)}\n\n## Two\n\nMore.` };
  const errs = BLOG.readyErrors(typed, { cloud: CLOUD });
  assert.ok(errs.includes('Upload the page (.html).'), errs.join(' | '));
  assert.ok(!errs.some((e) => /our products|main keyword in the first/.test(e)), 'the quality check runs on a page, once there is one');
});

test('fixed on upload: a long description is cut to whole sentences, or at a word when it is one sentence', () => {
  const two = 'Custom family shirts for the holidays in Chicago, with names, colors and sizes for everyone. Order early so every shirt is ready before the big day arrives. More words here.';
  assert.strictEqual(Q.fitDescription(two), 'Custom family shirts for the holidays in Chicago, with names, colors and sizes for everyone. Order early so every shirt is ready before the big day arrives.');
  const one = `Custom family shirts for the holidays in Chicago with names colors and sizes for everyone ${'and more '.repeat(20)}`;
  const cut = Q.fitDescription(one);
  assert.ok(cut.length <= 160 && cut.length >= 120 && cut.endsWith('…') && !/\s…$/.test(cut), cut);
  assert.strictEqual(Q.fitDescription('Too short.', { opening: 'Nothing long enough.' }), '', 'no honest way to make one: left to flag');
  const ex = 'Discover meaningful holiday gift ideas and thoughtful ways to celebrate the season. Explore simple ways to share kindness, create lasting memories, and make the holidays more special with June\'s Tees & Things in Chicago.';
  assert.strictEqual(Q.fitDescription(ex), 'Discover meaningful holiday gift ideas and thoughtful ways to celebrate the season. Explore simple ways to share kindness, create lasting memories, and make…',
    "the owner's example (220 characters): one sentence is too short and two too long, so it is cut at a word");
  assert.strictEqual(Q.fitDescription('', { og: 'Shared words that are far too short.', opening: two }), Q.fitDescription(two), 'none of its own: the opening');
});

test('fixed on upload: extra main headings, pictures described by their captions, links to our pages that moved', () => {
  const body = GOOD_BODY
    .replace('<h2>Start your family shirts</h2>', '<h1>Start your family shirts</h1>')
    .replace('alt="A family in matching red holiday shirts"', 'alt=""')
    .replace('/services/custom-tshirts-chicago.html', 'http://www.jtees.net/services/custom-tshirts-chicago')
    .replace('/occasions/christmas-shirts-chicago.html', '/collections/hoodies')
    .replace('/blog/group-event-shirt-ideas.html', '/blog/group-event-shirt-ideas.html?ref=x#top');
  const p = { ...page(body), descriptionFull: '', ogDescription: '' };
  const f = Q.autoFix({ ...p, description: '' }, { pageExists: (x) => SITE.has(x), redirect: legacyRedirect });
  assert.strictEqual((f.body.match(/<h1\b/g) || []).length, 1);
  assert.match(f.body, /<h2>Start your family shirts<\/h2>/);
  assert.match(f.body, /<img [^>]*alt="Our work"/);
  assert.match(f.body, /href="https:\/\/www\.jtees\.net\/services\/custom-tshirts-chicago\.html"/, 'https, and the .html it was missing');
  assert.ok(f.body.includes(`href="${legacyRedirect('/collections/hoodies')}"`), 'an old store address goes where the site sends it');
  assert.match(f.body, /href="\/blog\/group-event-shirt-ideas\.html\?ref=x#top"/, 'a real page is left alone');
  assert.ok(f.description.length >= 120 && f.description.length <= 160 && f.description.startsWith('Planning custom family shirts'), f.description);
  assert.strictEqual(f.changes.length, 4, f.changes.join(' | '));
  assert.match(f.changes[0], /^the page had no short description, so one was made from its opening \(\d+ characters\): check it$/);
  assert.strictEqual(f.changes[1], '1 extra main heading was (h1) made section heading (h2)');
  assert.strictEqual(f.changes[2], '1 picture was described with its own caption');
  assert.match(f.changes[3], /^links to our pages given their real addresses: \/services\/custom-tshirts-chicago → \/services\/custom-tshirts-chicago\.html, \/collections\/hoodies → https:\/\/design\.jtees\.net\//);
  const again = Q.autoFix({ ...p, body: f.body, description: f.description }, { pageExists: (x) => SITE.has(x), redirect: legacyRedirect });
  assert.deepStrictEqual(again.changes, [], 'a fixed page has nothing left to fix');
  assert.strictEqual(again.body, f.body);
});

test('review fixes: a caption with $ signs is copied as words; curly apostrophes match; only a real href is a link', () => {
  const body = GOOD_BODY.replace('alt="A family in matching red holiday shirts"', 'alt=""').replace('<figcaption>Our work</figcaption>', () => '<figcaption>Shirts $$ and $&amp; more $` $\'</figcaption>');
  const f = Q.autoFix({ ...page(body), descriptionFull: '', ogDescription: '' }, {});
  const img = (/<img\b[^>]*>/.exec(f.body) || [''])[0];
  assert.strictEqual(img, '<img src="/assets/images/blog/family.webp" alt="Shirts $$ and $&amp; more $` $\'">');
  assert.ok(Q.hasPhrase('June’s Tees custom shirts guide', "june's tees"), 'curly in the text, straight in the keyword');
  assert.ok(Q.hasPhrase("June's Tees custom shirts guide", 'june’s tees'), 'and the other way round');
  assert.ok(!Q.hasPhrase('Junes Tees', "june's tees"));
  assert.deepStrictEqual(Q.anchors('<a data-href="/old" href="/real">x</a>'), [{ href: '/real', text: 'x' }]);
  assert.deepStrictEqual(Q.anchors('<a data-href="/old">x</a>'), [], 'a data-href alone is not a link');
});

test('the upload is fixed and checked on the server, the facts gathered before any post row is locked', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const up = src.slice(src.indexOf('async function blogUpload('), src.indexOf("app.post('/admin/blog/upload'"));
  assert.match(up, /BLOGQ\.autoFix\(page, \{ pageExists: site\.pageExists, redirect: legacyRedirect \}\)/);
  assert.ok(up.indexOf('BLOGQ.autoFix(') < up.indexOf('BLOGPAGE.dataImages(page.body)'), 'fixed before the pictures are moved and the page is cleaned again');
  assert.match(up, /return blogSave\(req, res, id, \{ form, note, fixes: fixed\.changes \}\);/);
  const save = src.slice(src.indexOf('async function blogSave('), src.indexOf('async function staffSignedInFirst('));
  assert.ok(save.indexOf('await blogQualityFacts(') > 0 && save.indexOf('await blogQualityFacts(') < save.indexOf("await client.query('BEGIN')"));
  assert.match(save, /await blogQualityFacts\(pre, null, \{ fresh: true \}\)/, 'a send or publish asks the designer again (5 minutes at most)');
  assert.match(save, /if \(\(action === 'send' && !owner\) \|\| \(action === 'publish' && owner\)\) \{/, 'only when it can reach the check');
  assert.match(save, /BLOG\.readyErrors\(w, \{ cloud, facts \}\)/);
  assert.match(save, /blogPublishLocked\(client, post, facts\)/);
  assert.match(save, /UPDATE blog_posts SET upload_fixes = \$2::jsonb WHERE id = \$1/);
  const pub = src.slice(src.indexOf('async function blogPublish('), src.indexOf('async function blogLive('));
  assert.ok(pub.indexOf('await blogQualityFacts(') < pub.indexOf("await client.query('BEGIN')"));
  assert.match(pub, /blogQualityFacts\(BLOG\.working\(before\), null, \{ fresh: true \}\)/);
  assert.match(src, /async function blogPublishLocked\(client, post, facts = \{\}\) \{[\s\S]{0,200}BLOG\.readyErrors\(w, \{ cloud, facts \}\)/);
  assert.match(src, /ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS upload_fixes JSONB NOT NULL DEFAULT '\[\]'::jsonb/);
  /* The designer is asked at its own address, from the number or slug only. */
  const ask = src.slice(src.indexOf('async function blogDesignerSays('), src.indexOf('async function blogQualityFacts('));
  assert.match(ask, /fetch\(`\$\{DESIGNER_BASE\}\/\$\{ask\}`, \{ redirect: 'manual', signal: AbortSignal\.timeout\(5000\)/);
  assert.match(ask, /product\.php\?product_id=\$\{Number\(c\.id\)\}/);
  assert.match(ask, /collection\.php\?c=\$\{encodeURIComponent\(c\.id\)\}/);
  const editor = src.slice(src.indexOf("app.get('/admin/blog/:id', requireAdmin"), src.indexOf("app.get('/admin/blog/:id/preview'"));
  assert.match(editor, /blogEditor\(post, ask, req\.query, facts\)/);
});
