'use strict';

/* The blog written in the back office (tools/lib/blog.js, the blog project in
 * tools/lib/blog-project.js, and their routes in server.js). Owner,
 * 2026-11-30: "I want Myra to run our blog"; she sends a post, June publishes
 * it; a new blog_posts table; 2 posts a month.
 *
 * Run: node --test tests/blog.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const BLOG = require('../tools/lib/blog');
const P = require('../tools/lib/task-projects');
const FLOW = require('../tools/lib/task-flow');
const STAFF = require('../tools/lib/staff');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const frame = fs.readFileSync(path.join(root, 'public', BLOG.SHELL), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'public', 'blog', 'index.html'), 'utf8');

const CLOUD = 'jtees-test';
const photo = (name = 'abc123') => `https://res.cloudinary.com/${CLOUD}/image/upload/v1700000000/${BLOG.FOLDER}/${name}.jpg`;

/** A post that is ready to publish: an uploaded page. */
function goodPost(over = {}) {
  const para = 'Families order graduation stoles with a photo and the grad name, and we print them here in Chicago for the whole class. ';
  return {
    title: 'Custom Graduation Stoles: How to Design One for Your Grad',
    slug: 'custom-graduation-stoles',
    description: 'How to design custom graduation stoles with your grad\'s photo and name, how long they take, and how a whole class can order together.',
    keyword: 'custom graduation stoles',
    category: 'Graduation',
    hero_url: photo(),
    hero_alt: 'Black graduation stole with a gold name and photo',
    format: 'html',
    css: '',
    body: `<p>Custom graduation stoles are the easiest keepsake to order. ${para.repeat(4)}</p>`
      + `<h2>What can go on custom graduation stoles?</h2><p>${para.repeat(6)}</p><p>${para.repeat(6)}</p>`
      + `<figure><img src="${photo('second')}" alt="A stole with a photo"></figure>`
      + `<h2>How long do they take?</h2><p>${para.repeat(6)}</p><p>${para.repeat(6)} See <a href="/occasions/graduation-prom-chicago.html">our grad page</a> and <a href="/services/custom-tshirts-chicago.html">custom shirts</a>.</p>`
      + `<h2>Can the whole class order together?</h2><p>${para.repeat(5)}</p><ul><li>One</li><li>Two</li></ul><p>${para.repeat(5)} <a href="https://design.jtees.net/product.php?product_id=539">Design a stole</a> or <a href="https://design.jtees.net/collection.php?c=graduation">see grad designs</a>.</p>`,
    status: 'draft',
    ...over,
  };
}
/** A row typed the first way (format 'marks', before 2026-12-23). */
const typedRow = (over = {}) => goodPost({ format: 'marks', css: '', body: '## What can go on custom graduation stoles?\n\nWords with **bold** and [a link](/services/embroidery.html).\n\n![A stole](' + photo('x') + ')', ...over });

/* ── The words ────────────────────────────────────────────────────────────── */

test('web addresses are made from the title: small letters, numbers and dashes', () => {
  assert.strictEqual(BLOG.slugify('Prom Send-Off Shirts & Ideas: Chicago’s Best!'), 'prom-send-off-shirts-and-ideas-chicagos-best');
  assert.strictEqual(BLOG.slugify('Café Día'), 'cafe-dia');
  assert.ok(BLOG.validSlug('family-reunion-shirts'));
  for (const bad of ['', 'ab', 'Has-Caps', 'two--dashes', '-lead', 'trail-', 'a/b', '../etc', 'x'.repeat(81)]) assert.ok(!BLOG.validSlug(bad), bad);
});

test('a post shows only photos from our own blog folder on Cloudinary', () => {
  assert.ok(BLOG.imageOk(photo(), CLOUD));
  assert.ok(BLOG.imageOk(`https://res.cloudinary.com/${CLOUD}/image/upload/${BLOG.FOLDER}/x.webp`, CLOUD));
  for (const bad of [
    `http://res.cloudinary.com/${CLOUD}/image/upload/${BLOG.FOLDER}/x.jpg`,
    `https://res.cloudinary.com/other/image/upload/${BLOG.FOLDER}/x.jpg`,
    `https://res.cloudinary.com/${CLOUD}/image/upload/job_art/x.jpg`,
    `https://res.cloudinary.com/${CLOUD}/raw/upload/${BLOG.FOLDER}/x.jpg`,
    `https://res.cloudinary.com/${CLOUD}/image/upload/${BLOG.FOLDER}/x.jpg?onerror=1`,
    `https://res.cloudinary.com/${CLOUD}/image/upload/${BLOG.FOLDER}/x.svg`,
    'https://evil.example/x.jpg',
  ]) assert.ok(!BLOG.imageOk(bad, CLOUD), bad);
  assert.ok(!BLOG.imageOk(photo(), ''), 'no cloud set up: no photo');
  assert.ok(!BLOG.imageOk(photo(), 'a b'), 'a cloud name with a space is refused');
});

test('the form is trimmed to its limits; a foreign cover or a made-up category is dropped', () => {
  const f = BLOG.fromForm({ title: `  ${'T'.repeat(200)}  `, category: 'Hacking', hero_url: 'https://evil.example/x.jpg',
    description: 'a\nb', body: '## typed words' }, { cloud: CLOUD });
  assert.strictEqual(f.title.length, BLOG.MAX.title);
  assert.strictEqual(f.category, '');
  assert.strictEqual(f.hero_url, '');
  assert.strictEqual(f.description, 'a b', 'one line');
  assert.ok(!('body' in f) && !('format' in f) && !('css' in f), 'the form never carries the post\'s words: only an upload does');
  assert.strictEqual(BLOG.fromForm({ category: 'Graduation', hero_url: photo() }, { cloud: CLOUD }).hero_url, photo());
});

test('a draft always saves: a missing title or a bad address is made good, never lost', () => {
  const s = BLOG.savable({ title: '', slug: '' }, 1700000000000);
  assert.strictEqual(s.title, 'Untitled draft');
  assert.ok(BLOG.validSlug(s.slug) && s.slug.startsWith('draft-'));
  assert.strictEqual(BLOG.savable({ title: 'Prom Ideas', slug: 'Prom Ideas!' }).slug, 'prom-ideas');
  assert.deepStrictEqual(BLOG.saveErrors(BLOG.savable({ title: '', slug: '' })), []);
});

test('a stand-in draft address gives way to the title\'s, and can never go live', () => {
  /* The editor sends the address back on every save (code review, 2026-12-09). */
  assert.strictEqual(BLOG.savable({ title: 'Prom Send-Off Shirts', slug: 'draft-lk3j9x' }).slug, 'prom-send-off-shirts');
  assert.strictEqual(BLOG.savable({ title: '', slug: 'draft-lk3j9x' }).slug, 'draft-lk3j9x', 'still no title: it keeps its draft address');
  assert.strictEqual(BLOG.savable({ title: '!!!', slug: 'draft-lk3j9x' }).slug, 'draft-lk3j9x', 'a title with no letters makes no address');
  assert.strictEqual(BLOG.savable({ title: 'Prom', slug: 'draft-shirts-guide' }).slug, 'draft-shirts-guide', 'only the stand-in shape is replaced');
  assert.ok(BLOG.readyErrors(goodPost({ slug: 'draft-lk3j9x' }), { cloud: CLOUD }).some((e) => /stand-in draft/.test(e)));
});

test('Before it can go live: with no page it asks only for the page; a finished page is ready', () => {
  assert.deepStrictEqual(BLOG.readyErrors(BLOG.fromForm({ title: 'Hi' }, { cloud: CLOUD }), { cloud: CLOUD }), ['Upload the page (.html).'],
    'the upload brings the title, address and the rest, so nothing else is asked first');
  const short = BLOG.readyErrors(goodPost({ title: 'Hi', category: '' }), { cloud: CLOUD });
  for (const want of [/20 to 65/, /category/]) assert.ok(short.some((e) => want.test(e)), `${want} in ${short.join(' | ')}`);
  assert.deepStrictEqual(BLOG.readyErrors(goodPost(), { cloud: CLOUD }), []);
  assert.ok(BLOG.readyErrors(goodPost({ hero_alt: '' }), { cloud: CLOUD }).some((e) => /Describe the cover/.test(e)));
  assert.ok(BLOG.readyErrors(goodPost({ format: 'html', body: '   ' }), { cloud: CLOUD }).includes('Upload the page (.html).'), 'an empty page is no page');
});

/* ── The older way of writing is gone (owner, 2026-12-26) ─────────────────── */

test('a post typed the first way can never be sent or published: it only asks for the page', () => {
  /* "remove the older way of writing only completely the html I dont want to confuse them" */
  assert.deepStrictEqual(BLOG.readyErrors(typedRow(), { cloud: CLOUD }), ['Upload the page (.html).'], 'nothing speaks of the typed way');
  assert.ok(!BLOG.hasPage(typedRow()) && BLOG.hasPage(goodPost()));
  for (const gone of ['bodyHtml', 'seoChecks', 'plainText', 'readMinutes', 'PHOTO_PLACEHOLDER', 'MIN_WORDS']) {
    assert.strictEqual(BLOG[gone], undefined, `${gone} is gone`);
  }
  assert.strictEqual(BLOG.MAX.body, undefined, 'no typed-words limit');
});

test('a row typed the first way shows as an empty page: its marks are never read or shown', () => {
  const row = typedRow();
  assert.strictEqual(BLOG.textOf(row), '');
  assert.deepStrictEqual(BLOG.headingsOf(row), []);
  assert.deepStrictEqual(BLOG.linksOf(row), []);
  assert.deepStrictEqual(BLOG.photosOf(row), []);
  const html = BLOG.pageHtml(frame, row, { cloud: CLOUD, preview: true });
  const post = html.slice(html.indexOf('<div class="post-html">'), html.indexOf('</main>', html.indexOf('<div class="post-html">')));
  assert.match(post, /^<div class="post-html">\s*<main>$/, 'an empty page, nothing typed in it');
  assert.doesNotMatch(html, /What can go on custom graduation stoles\?|\*\*bold\*\*|<strong>bold/);
  assert.strictEqual((html.match(/<h1[\s>]/g) || []).length, 1, 'the blog\'s own top, with the title');
});

test('the editor has only the upload: no typed words, no marks, no SEO list, no photo button', () => {
  const editor = src.slice(src.indexOf('function blogEditor('), src.indexOf("app.get('/admin/blog/:id', requireAdmin"));
  for (const gone of ['name="body"', 'Marks you can type', 'Add a photo here', 'SEO list', 'bl-photo', 'BLOG.seoChecks', 'BLOG.MIN_WORDS']) {
    assert.ok(!editor.includes(gone), `${gone} is gone from the editor`);
  }
  assert.match(editor, /uploadBox\(page \? 'Upload a new version of the page' : 'Upload the page \(\.html\)'\)/);
  assert.match(editor, /No page uploaded yet\. Upload the \.html file of the post\./);
  const list = src.slice(src.indexOf("app.get('/admin/blog', requireAdmin"), src.indexOf('function blogQualityCard('));
  assert.doesNotMatch(list, /SEO list|Write and save a draft|written here|Write a new post/);
  assert.match(list, />Upload a new post</);
  const p = P.blogProject({ today: '2026-12-09', assignedTo: 7 });
  assert.doesNotMatch(JSON.stringify(p.steps) + p.guide, /Write a new post/, 'the project and its guide name the button as it is');
  assert.match(list, /1\. Upload the page \(\.html\)\./);
});

test('only uploaded pages are on the website: a published row with no page is left out', () => {
  assert.match(src, /FROM blog_posts WHERE status = 'published' AND format = 'html' ORDER BY published_at DESC/);
});

test('a post starts only from an upload, and saving the form keeps the page it has', () => {
  assert.ok(!src.includes("app.post('/admin/blog', requireAdmin"), 'no route makes a post from the form');
  assert.ok(!Object.prototype.hasOwnProperty.call(STAFF.ROUTES, 'POST /admin/blog'));
  const save = src.slice(src.indexOf('async function blogSave('), src.indexOf('async function staffSignedInFirst('));
  assert.match(save, /if \(!id && !upload\) return back\(res, '\/admin\/blog\/new', 'err', 'Upload the page \(\.html\) to start a post\.'\);/);
  assert.match(save, /typed = \{ \.\.\.BLOG\.fromForm\(b, \{ cloud \}\), format: w\.format, body: w\.body, css: w\.css \|\| '' \};/);
  const publish = src.slice(src.indexOf('async function blogPublishLocked('), src.indexOf('async function blogPublish('));
  assert.match(publish, /'html', String\(w\.css \|\| ''\)\]\);/, 'only a page goes live (readyErrors refuses a post with none)');
});

test('a live post\'s changes wait beside it until they are published', () => {
  const live = goodPost({ status: 'published', pending: null });
  assert.strictEqual(BLOG.changesFor(live, { ...live }), null, 'nothing changed: nothing waits');
  const ch = BLOG.changesFor(live, { ...live, title: 'A Better Title for Custom Graduation Stoles' });
  assert.strictEqual(ch.title, 'A Better Title for Custom Graduation Stoles');
  assert.deepStrictEqual(Object.keys(ch).sort(), [...BLOG.FIELDS].sort());
  const w = BLOG.working({ ...live, pending: ch });
  assert.strictEqual(w.title, ch.title);
  assert.strictEqual(w.slug, live.slug, 'the address never changes once live');
  assert.strictEqual(BLOG.working({ ...live, pending: null }).title, live.title);
});

/* ── The page ─────────────────────────────────────────────────────────────── */

test('a published post is a whole blog page built from a real one, with its own head and words', () => {
  const p = goodPost({ title: 'Stoles </script><script>alert(1)</script> & "More"', published_at: new Date('2027-01-06T15:00:00Z'), updated_at: new Date('2027-01-07T15:00:00Z') });
  const related = BLOG.related(p, [], BLOG.fileCards(indexHtml));
  const html = BLOG.pageHtml(frame, p, { cloud: CLOUD, related });
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.jtees\.net\/blog\/custom-graduation-stoles\.html" \/>/);
  assert.match(html, /<title>Stoles &lt;\/script&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;More&quot; \| June&#39;s Tees<\/title>/);
  assert.strictEqual((html.match(/<h1>/g) || []).length, 1);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/, 'a title never closes a script tag');
  assert.match(html, /"@type":"BlogPosting","headline":"Stoles \\u003c\/script>\\u003cscript>alert\(1\)\\u003c\/script> & \\"More\\""/);
  assert.match(html, /"datePublished":"2027-01-06","dateModified":"2027-01-07"/);
  assert.match(html, /📅 January 2027/);
  assert.match(html, /<meta property="og:image" content="[^"]*w_1200,h_630/);
  assert.doesNotMatch(html, /noindex/, 'the live page is for Google');
  assert.match(html, /More From the Blog/);
  assert.strictEqual((html.match(/class="related-card"/g) || []).length, 2);
  assert.match(html, /class="r-cat">Graduation</, 'a post in the same category first');
  assert.doesNotMatch(html, /Group Event Shirt Ideas[\s\S]*<main>/, 'the frame\'s own hero is replaced');
});

test('the preview is marked not for Google, with no analytics and no chat box', () => {
  const live = BLOG.pageHtml(frame, goodPost(), { cloud: CLOUD });
  const html = BLOG.pageHtml(frame, goodPost({ status: 'published' }), { cloud: CLOUD, preview: true });
  assert.match(html, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.match(html, /Preview: not on the website with these changes yet/);
  assert.doesNotMatch(html, /analytics\.js/);
  assert.doesNotMatch(html, /Tawk\.to/);
  if (/analytics\.js/.test(frame)) assert.match(live, /analytics\.js/, 'the live page keeps them');
});

test('every published post is on the blog list, first, and in the sitemap', () => {
  const posts = [goodPost({ published_at: new Date('2027-01-06T15:00:00Z') })];
  const html = BLOG.withIndexCards(indexHtml, BLOG.indexCards(posts, { cloud: CLOUD }));
  const first = html.indexOf('<article class="blog-card">');
  assert.ok(html.slice(first, first + 1200).includes('/blog/custom-graduation-stoles.html'), 'the new post is the first card');
  assert.strictEqual((html.match(/<article class="blog-card">/g) || []).length, BLOG.fileCards(indexHtml).length + 1);
  assert.strictEqual(BLOG.withIndexCards(indexHtml, ''), indexHtml, 'no posts: the page as it is');
  const xml = BLOG.withSitemap('<urlset>\n</urlset>', posts);
  assert.match(xml, /<url><loc>https:\/\/www\.jtees\.net\/blog\/custom-graduation-stoles\.html<\/loc><lastmod>2027-01-06<\/lastmod><\/url>\n<\/urlset>/);
  assert.strictEqual(BLOG.withSitemap('<urlset></urlset>', []), '<urlset></urlset>');
});

test('the 13 posts already on /blog/ are read for "More from the blog", never the post itself', () => {
  const files = BLOG.fileCards(indexHtml);
  assert.strictEqual(files.length, 13);
  for (const f of files) {
    assert.match(f.href, /^\/blog\/[a-z0-9-]+\.html$/);
    assert.ok(fs.existsSync(path.join(root, 'public', f.href)), f.href);
    assert.ok(f.title && f.category, f.href);
  }
  const self = { slug: 'graduation-shirts-chicago', category: 'Graduation' };
  assert.ok(BLOG.related(self, [], files).every((r) => r.href !== '/blog/graduation-shirts-chicago.html'));
});

/* ── The project ──────────────────────────────────────────────────────────── */

test('Run the blog: a plan, 13 dated posts from December to June, then a look back, none before today', () => {
  const p = P.blogProject({ today: '2026-12-09', assignedTo: 7 });
  assert.strictEqual(p.auto_ref, 'blog:2027:7', 'one per helper');
  assert.strictEqual(P.blogProject({ today: '2026-12-09', assignedTo: 8 }).auto_ref, 'blog:2027:8');
  assert.strictEqual(p.steps.length, 16);
  assert.ok(p.steps.length <= P.STEP_MAX);
  assert.strictEqual(p.steps.filter((s) => /^Blog post \d+ of 13: /.test(s.title)).length, 13);
  assert.strictEqual(p.steps[0].starts_on, '2026-12-10');
  assert.strictEqual(p.key_date, '2027-06-30');
  for (let i = 1; i < p.steps.length; i += 1) assert.ok(p.steps[i].starts_on > p.steps[i - 1].starts_on, `step ${i + 1} after step ${i}`);
  const months = {};
  for (const s of p.steps.filter((x) => /^Blog post/.test(x.title))) months[s.starts_on.slice(0, 7)] = (months[s.starts_on.slice(0, 7)] || 0) + 1;
  assert.deepStrictEqual(Object.values(months), [2, 2, 2, 2, 2, 2, 1], `two posts a month, one in June: ${JSON.stringify(months)}`);
  /* Started later, a step whose day has gone moves to the first day; none is in the past. */
  const late = P.blogProject({ today: '2027-01-11', assignedTo: 7 });
  assert.ok(late.steps.every((s) => s.starts_on >= '2027-01-11'));
});

test('every step fits the project limits, so nothing the helper needs is cut off', () => {
  const p = P.blogProject({ today: '2026-12-09', assignedTo: 7 });
  assert.ok(p.guide.length < P.GUIDE_MAX);
  for (const s of p.steps) {
    assert.ok(s.title.length <= P.TITLE_MAX, s.title);
    const shaped = FLOW.shapeBrief(s.brief);
    assert.strictEqual(shaped.why, s.brief.why, s.title);
    assert.strictEqual(shaped.example, s.brief.example, s.title);
    assert.deepStrictEqual(shaped.done, s.brief.done, s.title);
    assert.strictEqual(shaped.resources.length, s.brief.resources.length, s.title);
    assert.ok(shaped.resources.every((r) => r.url), `every link kept: ${s.title}`);
    for (const r of shaped.resources) {
      const m = /^https:\/\/www\.jtees\.net(\/.+\.html)$/.exec(r.url);
      if (m) assert.ok(fs.existsSync(path.join(root, 'public', m[1])), `${s.title} links a page that exists: ${m[1]}`);
    }
  }
});

test('the guide and steps keep the shop rules: no made-up timing, no free shipping, no walk-ins', () => {
  const p = P.blogProject({ today: '2026-12-09', assignedTo: 7 });
  const steps = [p.summary, ...p.steps.map((s) => JSON.stringify(s))].join('\n');
  assert.doesNotMatch(steps, /3 weeks before|same.day|walk-ins|free shipping/i);
  assert.match(p.guide, /never a percentage, never same day/);
  assert.match(p.guide, /Never write "walk-ins welcome"/);
  assert.match(p.guide, /order at least 2 weeks ahead/);
  assert.match(p.guide, /\*\*No free shipping\.\*\*/);
  assert.match(p.guide, /ChatGPT is your helper, not the writer/);
});

/* ── Who may do what ──────────────────────────────────────────────────────── */

test('a helper writes and sends posts with "Write blog posts"; only the owner publishes', () => {
  const perm = STAFF.PERMISSIONS['blog.write'];
  assert.deepStrictEqual(perm.levels, ['off', 'approval'], 'there is no "on": a helper never publishes');
  for (const [name, preset] of Object.entries(STAFF.PRESETS)) {
    assert.ok(!preset.perms || !preset.perms['blog.write'] || preset.perms['blog.write'] === 'off', `${name} does not hand out the blog`);
  }
  const myra = { kind: 'staff', id: 2, perms: { 'blog.write': 'approval' } };
  const other = { kind: 'staff', id: 3, perms: {} };
  for (const [m, r] of [['GET', '/admin/blog'], ['GET', '/admin/blog/:id'], ['POST', '/admin/blog/:id'], ['POST', '/admin/blog/upload'],
    ['GET', '/admin/blog/:id/preview'], ['POST', '/admin/api/blog-photo-signature']]) {
    assert.ok(STAFF.mayUseRoute(myra, m, r), `${m} ${r} with the permission`);
    assert.ok(!STAFF.mayUseRoute(other, m, r), `${m} ${r} without it`);
  }
  const save = src.slice(src.indexOf('async function blogSave('), src.indexOf("app.post('/admin/blog', requireAdmin"));
  assert.match(save, /if \(\['publish', 'unpublish', 'delete'\]\.includes\(action\) && !owner\) return back\(res, here, 'err', 'Only June can do that\.'\);/);
  assert.match(save, /if \(waiting && !owner\) return await finish/, 'locked while June reads it');
  assert.match(save, /action === 'send' && !owner/);
});

test('the server wires the blog in: Approvals publishes, the public pages and the sitemap read the live posts', () => {
  assert.match(src, /CREATE TABLE IF NOT EXISTS blog_posts \(/);
  const approve = src.slice(src.indexOf("app.post('/admin/approvals/:id'"), src.indexOf("if (a.kind === 'kb') {\n      const saved"));
  assert.match(approve, /if \(a\.kind === 'blog'\) \{[\s\S]*?await blogPublish\(intIn\(a\.subject_id\)\)[\s\S]*?await unclaim\(\)[\s\S]*?finish\('approved'\)/);
  /* The public routes come before the page files, and a page file of the same name always wins. */
  const postRoute = src.indexOf("app.get('/blog/:file', blogPostPage);");
  const files = src.indexOf("app.use((req, res, next) => {\n  if (req.method !== 'GET' && req.method !== 'HEAD') return next();");
  assert.ok(postRoute > 0 && files > postRoute, 'the blog routes sit before the page files');
  const page = src.slice(src.indexOf('async function blogPostPage('), src.indexOf('/* ── The back office ─', src.indexOf('async function blogPostPage(')));
  assert.match(page, /existsSync\(path\.join\(BLOG_DIR, `\$\{m\[1\]\}\.html`\)\)\) return next\(\)/);
  assert.match(src, /send\(BLOG\.withSitemap\(sitemap, posts\)\)/);
  assert.match(src, /APPROVAL_WORDS = \{[^}]*blog: 'a blog post'/);
  assert.match(require('../tools/lib/needs-you').ASKS.blog[1], /wrote a blog post/, 'named on the list');
  assert.match(src, /items: \['reviews', 'discounts', 'partners', 'calendar', 'campaign', 'blog'\]/);
});

test('on a phone the editor is one column no wider than the screen, and the list scrolls inside its card', () => {
  /* A plain 1fr column grew to 757px at 390 wide (run-blog.cjs screenshots, 2026-12-09). */
  assert.match(src, /@media \(max-width:900px\)\{\.bl-grid\{grid-template-columns:minmax\(0,1fr\)\}\}/);
  assert.match(src, /\.bl-grid>\*\{min-width:0\}/);
  assert.match(src, /<div class="card" style="overflow-x:auto">\$\{posts\.length \? `<table class="dt"/);
});
