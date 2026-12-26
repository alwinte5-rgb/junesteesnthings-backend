'use strict';
/* A blog post uploaded as a whole page (tools/lib/blog-html.js; owner,
   2026-12-23): read into a post, cleaned of anything that runs, its styles
   kept to the post, and shown inside the site's own blog page. */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const PAGE = require('../tools/lib/blog-html');
const BLOG = require('../tools/lib/blog');

const CLOUD = 'jtcloud';
const OURS = `https://res.cloudinary.com/${CLOUD}/image/upload/v1700000000/jtees_blog/abc123def.webp`;
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const ourImage = (u) => BLOG.ourPhoto(u, CLOUD);

/* The shape of the owner's example (JTees-Meaningful-Holiday-Gift-Blog.html):
   a head that is never closed, structured data, two style blocks, the page's
   own header and footer around a hero and an article. */
const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const EXAMPLE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>The Gift of Giving: Meaningful Holiday Gift Ideas | June&#x27;s Tees</title>
<meta name="description" content="Meaningful holiday gift ideas and thoughtful ways to celebrate the season with June&#x27;s Tees &amp; Things in Chicago, from family shirts to keepsakes.">
<meta name="keywords" content="meaningful holiday gift ideas, personalized holiday gifts">
<link rel="canonical" href="https://www.jtees.net/blog/meaningful-holiday-gift-ideas.html">
<script type="application/ld+json">{"@context": "https://schema.org", "@type": "BreadcrumbList"}</script>
<style>*{box-sizing:border-box} :root{--pink:#E0107A;--warm:#FFF8EF}
body{margin:0;color:#374151;font-size:17px}a{color:#0E78B8}
header{background:#000} .blog-hero{background:var(--warm);padding:48px 25px}
article h2{font-size:31px} ul > li{margin:4px 0}
@media(max-width:600px){.blog-hero{padding:34px 18px}}</style>
<style>.text-graphic{padding:34px 26px;text-align:center}.graphic-dark{background:#0D0D12;color:#fff}</style>
<body><header><div class="header-inner"><a class="brand" href="https://www.jtees.net/"><img src="${PIXEL}" alt="logo"></a>
<nav class="header-links"><a href="https://www.jtees.net/blog/">Blog</a></nav></div></header>
<div class="blog-hero"><div class="hero-copy"><span class="post-category">Holidays &amp; Celebrations</span>
<h1>The Gift of Giving: Making This Holiday Season More Meaningful</h1></div></div>
<main><article>
<p>${words(250)}</p>
<div class="text-graphic graphic-dark" role="img" aria-label="Text graphic: The Gift of Giving."><h2>THE GIFT<br>OF GIVING</h2></div>
<h2>The Meaning Behind Giving</h2><p>${words(250)}</p>
<figure><img src="${PIXEL}" alt="Matching family holiday shirts"><figcaption>Family shirts</figcaption></figure>
<h2>Make Ordinary Moments Feel Special</h2><p>${words(100)} <a href="https://design.jtees.net/editor.php?product_base=12&amp;x=1">Start designing</a></p>
<section class="cta"><h2>Celebrate the Moments That Matter</h2><a class="btn" href="https://www.jtees.net/">Visit us</a></section>
</article></main>
<footer><img src="${PIXEL}" alt="logo"><p class="motto">Your Vision. Our Craft.</p></footer>
</body></html>`;

test('the example page is read into a post: its head gives the title, description, keyword, address and category', () => {
  const r = PAGE.readUpload(EXAMPLE, { categories: BLOG.CATEGORIES, ourImage });
  assert.strictEqual(r.title, 'The Gift of Giving: Meaningful Holiday Gift Ideas', "the site's ' | June's Tees' ending is left off");
  assert.match(r.description, /^Meaningful holiday gift ideas and thoughtful ways/);
  assert.strictEqual(r.keyword, 'meaningful holiday gift ideas', 'the first of its keywords');
  assert.strictEqual(r.slug, 'meaningful-holiday-gift-ideas', 'from its own address');
  assert.strictEqual(r.category, 'Holidays', '"Holidays & Celebrations" names our Holidays');
  assert.ok(r.hasTitle);
  assert.deepStrictEqual(r.left, { scripts: 0, pictures: 0, frames: 0, forms: 0, other: 0, styles: 0 }, 'structured data is not counted as a script left out');
});

test("the page's own header, menu and footer are left out; its hero, words and design blocks stay", () => {
  const { body } = PAGE.readUpload(EXAMPLE, { categories: BLOG.CATEGORIES, ourImage });
  assert.doesNotMatch(body, /header-inner|header-links|motto|Your Vision/, 'the page header and footer are gone');
  assert.doesNotMatch(body, /<(header|footer|nav)\b/);
  assert.match(body, /<div class="bp-blog-hero">/);
  assert.match(body, /<h1>The Gift of Giving: Making This Holiday Season More Meaningful<\/h1>/);
  assert.match(body, /<div class="bp-text-graphic bp-graphic-dark" role="img" aria-label="Text graphic: The Gift of Giving.">/);
  assert.match(body, /<section class="bp-cta">/);
  assert.strictEqual((body.match(/<main>/g) || []).length, 1);
  assert.strictEqual(PAGE.dataImages(body).length, 1, 'the one picture in the words, carried inside the file (the logos went with the header and footer)');
  assert.deepStrictEqual(PAGE.headings(body).slice(0, 2), ['THE GIFT OF GIVING', 'The Meaning Behind Giving']);
});

test('nothing that runs survives the cleaning, however it is spelled', () => {
  const evil = `<p onclick="alert(1)" style="color:red;background:url(https://evil.example/t.gif)">hi</p>
    <a href="javascript:alert(1)">a</a><a href="&#106;avascript:alert(2)">b</a><a href="java&#10;script:alert(3)">c</a>
    <a href="JaVaScRiPt:alert(4)">d</a><a href="data:text/html,<script>alert(5)</script>">e</a><a href="//evil.example/">f</a>
    <a href="vbscript:x">g</a><a href="/services/screen-printing.html">ok1</a><a href="#top">ok2</a><a href="tel:+17739004592">ok3</a>
    <img src="x" onerror="alert(6)"><img src="https://evil.example/cat.jpg" alt="cat">
    <script>alert(7)</script><iframe srcdoc="<script>alert(8)</script>"></iframe><object data="x.swf"></object>
    <svg onload="alert(9)"><script>alert(10)</script></svg><form action="https://evil.example"><input name="card"><button>Pay</button></form>
    <math><mi xlink:href="javascript:alert(11)">x</mi></math><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example">
    <style>body{display:none}</style><div style="width:expression(alert(12))">z</div><div style="background:u\\72 l(https://evil.example/x)">y</div>
    <p>after</p>`;
  const { html, left } = PAGE.sanitizeBody(evil, { ourImage });
  assert.doesNotMatch(html, /alert|on\w+=|javascript|vbscript|evil\.example|<script|<iframe|<object|<svg|<form|<input|<button|<math|<base|<meta|<style|expression/i);
  assert.match(html, /<p style="color:red">hi<\/p>/, 'the safe part of a style is kept');
  for (const ok of ['href="/services/screen-printing.html"', 'href="#bp-top"', 'href="tel:+17739004592"']) assert.ok(html.includes(ok), ok);
  assert.match(html, /<p>after<\/p>/, 'what follows is still there');
  assert.strictEqual(left.pictures, 2, 'a picture from another website is left out, and counted');
  assert.ok(left.scripts >= 1 && left.frames >= 2 && left.forms >= 1);
});

test('something left out but never closed does not take the rest of the page with it', () => {
  const { html } = PAGE.sanitizeBody('<body><p>one</p><video src="x"><p>inside</p></body><p>two</p>', { ourImage });
  assert.match(html, /<p>one<\/p>/);
  assert.doesNotMatch(html, /inside/);
  const head = PAGE.sanitizeBody('<html><head><title>T</title><style>p{}</style><body><p>kept</p>', { ourImage }).html;
  assert.strictEqual(head, '<p>kept</p>', 'a head that is never closed holds nothing shown');
});

test('pictures: our own and the site\'s are kept, one carried in the file only at upload, the rest left out', () => {
  const src = `<img src="${OURS}" alt="a"><img src="/assets/images/brand/logo.png" alt="b"><img src="${PIXEL}" alt="c"><img src="https://evil.example/x.png" alt="d"><img src="/assets/../../etc/passwd" alt="e">`;
  const upload = PAGE.sanitizeBody(src, { ourImage, allowData: true }).html;
  assert.ok(upload.includes(OURS) && upload.includes('/assets/images/brand/logo.png') && upload.includes(PIXEL));
  assert.doesNotMatch(upload, /evil|passwd/);
  const shown = PAGE.sanitizeBody(src, { ourImage }).html;
  assert.ok(!shown.includes(PIXEL), 'once stored, a picture still inside the page is never shown');
  const moved = PAGE.replaceImages(upload, new Map([[PIXEL, OURS]]));
  assert.ok(!moved.includes('data:') && moved.split(OURS).length === 3, 'the carried picture is swapped for where it now lives');
  const bytes = PAGE.imageBytes(PIXEL);
  assert.strictEqual(bytes.type, 'png');
  assert.ok(bytes.buf.length > 0);
});

test('the styles keep to the post: classes renamed, the page itself is the post, nothing outside, nothing that ends the style', () => {
  const css = PAGE.scopeCss(`@import url(https://evil.example/x.css); @font-face{font-family:X;src:url(https://evil.example/f.woff)}
    :root{--pink:#E0107A} body{color:#374151} html body .x{margin:0} .a, .b:hover > .c{color:red} ul > li{margin:4px}
    @media (max-width:600px){.a{padding:1px}} .d{background:url(https://evil.example/t.png)} .e{background:url(${PIXEL})}
    .f{color:red}</style><script>alert(1)</script>{} .g{width:expression(alert(1))} @keyframes spin{from{opacity:0}to{opacity:1}}`);
  assert.match(css, /^\.post-html\{--pink:#E0107A\}/m, ':root becomes the post');
  assert.match(css, /^\.post-html\{color:#374151\}/m, 'body becomes the post');
  assert.match(css, /^\.post-html \.bp-x\{margin:0\}/m);
  assert.match(css, /^\.post-html \.bp-a,\.post-html \.bp-b:hover > \.bp-c\{color:red\}/m, 'every selector in a list, child selectors kept');
  assert.match(css, /^\.post-html ul > li\{margin:4px\}/m);
  assert.match(css, /@media \(max-width:600px\)\{\.post-html \.bp-a\{padding:1px\}\}/);
  assert.match(css, /\.post-html \.bp-e\{background:url\(data:image\/png;base64,/);
  assert.match(css, /@keyframes spin\{from\{opacity:0\}to\{opacity:1\}\}/);
  assert.doesNotMatch(css, /evil|@import|@font-face|expression|<\/style|<script|alert/i);
  assert.doesNotMatch(css, /<\//, 'nothing could end the <style> it goes in');
});

test('styles cannot fetch from elsewhere, cover the page, or reach the site\'s own ids; phone rules are kept', () => {
  const css = PAGE.scopeCss(`.a{background-image:image-set("https://t.example/p.gif" 1x)} .b{background:-webkit-image-set(url(https://t.example/p.gif) 1x)}
    .c{content:src("https://t.example/x")} .d{position:fixed;inset:0;z-index:9} .e{position:sticky;top:0} #quote-form .f{color:red}
    @media (width <= 600px){.g{padding:1px}} .h{content:"</style><script>alert(1)</script>"}`);
  assert.doesNotMatch(css, /t\.example|fixed|alert/);
  assert.match(css, /\.post-html \.bp-d\{inset:0;z-index:9\}/, 'only the pinning is left out');
  assert.match(css, /\.post-html \.bp-e\{position:sticky;top:0\}/);
  assert.match(css, /\.post-html #bp-quote-form \.bp-f\{color:red\}/);
  assert.match(css, /@media \(width <= 600px\)\{\.post-html \.bp-g\{padding:1px\}\}/);
  const { html } = PAGE.sanitizeBody('<h2 id="faq">Q</h2><a href="#faq">to it</a><div id="quote-form" style="position:fixed;inset:0">x</div>', { ourImage });
  assert.strictEqual(html, '<h2 id="bp-faq">Q</h2><a href="#bp-faq">to it</a><div id="bp-quote-form" style="inset:0">x</div>');
});

test('styles over the limit lose whole rules from the end, and the upload says so', () => {
  const info = {};
  const big = Array.from({ length: 6000 }, (_, i) => `.r${i}{margin:${i}px;padding:${i}px;color:#123456}`).join('\n');
  const css = PAGE.cleanCss(big, info);
  assert.ok(info.trimmed && css.length <= PAGE.MAX_CSS && /\}$/.test(css));
  const r = PAGE.readUpload(`<style>${big}</style><h1>T</h1><p>words</p>`, { ourImage });
  assert.match(PAGE.leftOutNote(r.left), /the last of the page's styles \(over 200 KB of them\)/);
});

test('a cover is read from the page only when the blog can show it as one', () => {
  const head = (img) => `<meta property="og:image" content="${img}"><h1>T</h1><p>w</p>`;
  const coverOk = (u) => BLOG.imageOk(u, CLOUD);
  assert.strictEqual(PAGE.readUpload(head(OURS), { ourImage, coverOk }).image, OURS);
  assert.strictEqual(PAGE.readUpload(head('https://www.jtees.net/assets/images/x.jpg'), { ourImage, coverOk }).image, '', 'a site picture is not a cover');
  assert.strictEqual(PAGE.readUpload(head(OURS), { ourImage }).image, '', 'nothing is a cover unless the caller says what is');
});

test('cleaning twice changes nothing, so the cleaning on every page view keeps the page as uploaded', () => {
  const { body, css } = PAGE.readUpload(EXAMPLE, { categories: BLOG.CATEGORIES, ourImage });
  assert.strictEqual(PAGE.sanitizeBody(body, { ourImage, allowData: true }).html, body);
  assert.strictEqual(PAGE.cleanCss(css), css);
  assert.strictEqual(PAGE.prefixClasses('.bp-x .y'), '.bp-x .bp-y');
});

test('links: the designer is tagged for analytics, other websites open safely, our own pages stay as they are', () => {
  const { html } = PAGE.sanitizeBody('<a href="https://design.jtees.net/editor.php?a=1&amp;b=2">d</a><a href="https://example.org/" target="_blank">x</a><a href="https://www.jtees.net/shop">s</a><a href="/blog/" target="_top">b</a>',
    { ourImage, from: 'blog_gift' });
  assert.match(html, /<a href="https:\/\/design\.jtees\.net\/editor\.php\?a=1&amp;b=2" data-from="blog_gift">d<\/a>/);
  assert.match(html, /<a href="https:\/\/example\.org\/" target="_blank" rel="noopener">x<\/a>/);
  assert.match(html, /<a href="https:\/\/www\.jtees\.net\/shop">s<\/a>/);
  assert.match(html, /<a href="\/blog\/">b<\/a>/, 'only _blank is kept as a target');
});

/* ── In the blog ─────────────────────────────────────────────────────────── */

function uploaded(over = {}) {
  const r = PAGE.readUpload(EXAMPLE, { categories: BLOG.CATEGORIES, ourImage });
  return { title: r.title, slug: r.slug, description: r.description.slice(0, 150), keyword: r.keyword, category: r.category,
    body: PAGE.replaceImages(r.body, new Map([[PIXEL, OURS]])), css: r.css, format: 'html', hero_url: '', hero_alt: '',
    published_at: new Date('2026-12-23T12:00:00Z'), ...over };
}
const frame = () => fs.readFileSync(path.join(__dirname, '..', 'public', BLOG.SHELL), 'utf8');

test('an uploaded post is a whole site page: the menu, products, reviews, quote form and footer around its own page', () => {
  const html = BLOG.pageHtml(frame(), uploaded(), { cloud: CLOUD, related: [] });
  for (const part of ['class="jtn-menu"', 'class="pb-products"', 'class="pb-reviews"', 'id="get-quote"', '<footer class="jtf"']) assert.ok(html.includes(part), part);
  assert.strictEqual((html.match(/<h1[\s>]/g) || []).length, 1, "the page's own title is the only h1: the frame's hero is not added");
  assert.strictEqual((html.match(/<main[\s>]/g) || []).length, 1);
  assert.match(html, /<div class="post-html">\s*<div class="bp-blog-hero">/);
  assert.match(html, /<style>\n\.post-html\{display:block\}[\s\S]*\.post-html \.bp-blog-hero\{background:var\(--warm\);padding:48px 25px\}[\s\S]*<\/style>\n<\/head>/, 'its styles in the head, after the site\'s');
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.jtees\.net\/blog\/meaningful-holiday-gift-ideas\.html" \/>/);
  assert.match(html, /"@type":"BlogPosting","headline":"The Gift of Giving: Meaningful Holiday Gift Ideas"/);
  assert.ok(html.includes(`https://res.cloudinary.com/${CLOUD}/image/upload/c_limit,w_1600,f_auto,q_auto/v1700000000/jtees_blog/abc123def.webp`), 'its pictures at a sensible size');
  assert.match(html, /data-from="blog_meaningful_holiday_gift_ideas"/);
  assert.doesNotMatch(html.slice(html.indexOf('<div class="post-html">'), html.indexOf('class="pb-lab"')), /<script/i);
});

test('a page with no title of its own gets the blog\'s top of the page', () => {
  const html = BLOG.pageHtml(frame(), uploaded({ body: '<p>Just words.</p><h2>One</h2><h2>Two</h2>' }), { cloud: CLOUD, related: [] });
  assert.strictEqual((html.match(/<h1[\s>]/g) || []).length, 1);
  assert.match(html, /<div class="blog-hero">[\s\S]*<h1>The Gift of Giving: Meaningful Holiday Gift Ideas<\/h1>/);
  assert.match(html, /<div class="post-html">\s*<main><p>Just words\.<\/p>/);
});

test('a stored page is cleaned again when shown: nothing put into the table directly can run', () => {
  const html = BLOG.pageHtml(frame(), uploaded({ body: '<h1>T</h1><p onclick="alert(1)">x</p><script>alert(2)</script>', css: 'body{color:red}</style><script>alert(3)</script>' }), { cloud: CLOUD, related: [] });
  const post = html.slice(html.indexOf('<style>\n.post-html'), html.indexOf('class="pb-lab"'));
  assert.doesNotMatch(post, /alert|onclick/);
});

test('Before it can go live, for an uploaded page: no cover photo needed, its pictures ours and described', () => {
  /* The example's shape passes everything but the quality check's links and keyword placement (blog-quality.js). */
  assert.deepStrictEqual(BLOG.readyErrors(uploaded(), { cloud: CLOUD }), [
    'Use the main keyword in the first 100 words.',
    'Use the main keyword in the main heading or a section heading.',
    'Link to at least 2 of our other pages inside the post (a service, occasion or blog page); it has 0.',
    'Link to at least 2 of our products inside the post (designer products, categories or collections); it has 1.',
  ]);
  const better = uploaded({ body: uploaded().body
    .replace('<p>word0 ', '<p>Meaningful holiday gift ideas start here. word0 ')
    .replace('<h2>The Meaning Behind Giving</h2>', '<h2>Meaningful holiday gift ideas</h2>')
    .replace('Start designing</a>', 'Start designing</a> or see <a href="/services/custom-hoodies-chicago.html">custom hoodies</a>, <a href="/occasions/christmas-shirts-chicago.html">Christmas shirts</a> and <a href="https://design.jtees.net/collection.php?c=family-reunion">family reunion designs</a>') });
  assert.deepStrictEqual(BLOG.readyErrors(better, { cloud: CLOUD }), []);
  const foreign = uploaded({ body: uploaded().body.replace(OURS, 'https://evil.example/x.png') });
  assert.ok(BLOG.readyErrors(foreign, { cloud: CLOUD }).some((e) => /not one of ours/.test(e)));
  const bare = uploaded({ body: uploaded().body.replace('alt="Matching family holiday shirts"', 'alt=""') });
  assert.ok(BLOG.readyErrors(bare, { cloud: CLOUD }).some((e) => /alt text/.test(e)));
  const short = uploaded({ body: '<h1>T</h1><h2>a</h2><p>Too short.</p>' });
  assert.ok(BLOG.readyErrors(short, { cloud: CLOUD }).some((e) => /needs at least 600/.test(e)), 'an uploaded page needs 600 words (blog-quality.js)');
  assert.ok(BLOG.readyErrors(short, { cloud: CLOUD }).some((e) => /3 sections with headings \(h2\)/.test(e)));
  const checks = BLOG.seoChecks(uploaded());
  assert.ok(checks.find((c) => /keyword is in the title/.test(c.label)).ok);
  assert.ok(checks.find((c) => /link to the online designer/.test(c.label)).ok);
  assert.ok(checks.find((c) => /At least one photo/.test(c.label)).ok);
});

test('the form can never turn a post into a page: only the upload sets one', () => {
  const f = BLOG.fromForm({ title: 'A title here', format: 'html', css: 'body{}', body: '<script>alert(1)</script>' }, { cloud: CLOUD });
  assert.strictEqual(f.format, 'marks');
  assert.strictEqual(f.css, '');
  assert.ok(BLOG.FIELDS.includes('format') && BLOG.FIELDS.includes('css'), 'a live post\'s waiting changes carry the page too');
  assert.match(BLOG.bodyHtml(f.body, { cloud: CLOUD }), /&lt;script&gt;/, 'and typed words stay words');
});

test('the blog list shows an uploaded post with its reading time from its own words', () => {
  const cards = BLOG.indexCards([uploaded()], { cloud: CLOUD });
  assert.match(cards, /December 2026 &nbsp;·&nbsp; 3 min read/);
});

test('the server wires the upload in: read only after sign-in, its own size limit, the blog permission, before the post routes', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const gate = src.indexOf("app.use(BLOG_UPLOAD_PATHS, staffSignedInFirst, express.json({ limit: '16mb' }))");
  assert.ok(gate > 0 && gate < src.indexOf("app.use(express.json({\n  limit: '1mb'"), 'mounted before the general 1 MB parser');
  const up = src.indexOf("app.post('/admin/blog/upload', requireAdmin,");
  assert.ok(up > 0 && up < src.indexOf("app.post('/admin/blog/:id', requireAdmin,"), "registered before '/admin/blog/:id' would take 'upload' as an id");
  assert.match(src, /app\.post\('\/admin\/blog\/:id\/upload', requireAdmin,/);
  const STAFF = require('../tools/lib/staff');
  assert.strictEqual(STAFF.ROUTES['POST /admin/blog/upload'], 'blog.write');
  assert.strictEqual(STAFF.ROUTES['POST /admin/blog/:id/upload'], 'blog.write');
  /* The page a form saves keeps its upload: the form never carries one. */
  assert.match(src, /if \(!upload && post && BLOG\.isPage\(BLOG\.working\(post\)\)\)/);
  assert.match(src, /ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS format TEXT NOT NULL DEFAULT 'marks'/);
});
