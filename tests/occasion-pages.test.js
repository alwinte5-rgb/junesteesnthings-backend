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

test('an occasion page banner points at picture files that exist', () => {
  for (const p of O.load().pages.filter((x) => x.banner)) {
    const b = p.banner;
    for (const src of [b.src, ...b.srcset.split(',').map((x) => x.trim().split(' ')[0])]) {
      assert.ok(fs.existsSync(path.join(PUBLIC, src)), `${p.path}: ${src}`);
    }
    assert.ok(b.alt && b.width > 0 && b.height > 0, `${p.path}: alt and size`);
  }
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
  /* Gold while the kit is off; once it is on, the kit is the gold button. */
  const designCls = require('../tools/lib/kit').KIT_ON ? 'btn-outline-white' : 'btn-gold';
  assert.ok(hero.includes(`<a href="https://design.jtees.net/collection.php?c=graduation" class="btn ${designCls}">🎨 Design Your Own`), 'Design Your Own opens the grad designs');
  if (!require('../tools/lib/kit').KIT_ON) assert.match(html, /<div class="pb-sticky"[^>]*><a href="https:\/\/design\.jtees\.net\/collection\.php\?c=graduation" class="pb-sticky-go"/, 'the phone sticky Design yours too');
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
  /* Gold while the kit is off; once it is on, the page's kit is the gold button and its phone bar. */
  const kitOn = require('../tools/lib/kit').KIT_ON && !!other.kit;
  assert.ok(html.includes(`<a href="https://design.jtees.net/products.php" class="btn ${kitOn ? 'btn-outline-white' : 'btn-gold'}">`), 'other pages keep the whole catalog');
  assert.doesNotMatch(html, /body=GRAD/, 'other pages get no GRAD button');
  if (!kitOn) assert.ok(read(other.path).includes('<a href="https://design.jtees.net/products.php" class="pb-sticky-go"'), 'other pages keep the catalog on the sticky bar');
});

/* The occasion toolkit (owner, 2026-12-12; plan: "each occasion page links to
   its own card"; 2026-12-13: "add this form to all the event pages on my
   website so they can use it directly without leaving"). An event page with
   a kit carries the kit itself under its hero, and its gold buttons and
   phone bar jump down to it, but only once the kit is on: before that its
   routes answer 404. */
test('the kit is built into the event pages only while it is on, and its buttons jump to it', () => {
  const KIT = require('../tools/lib/kit');
  const p = pages.find((x) => x.calendar === 'graduation');
  assert.deepStrictEqual(p.kit, { occasion: 'graduation', label: 'Build your grad kit', also: ['prom', 'senior-night'] });
  /* Owner: "all the event pages". */
  for (const e of pages.filter((x) => x.kind === 'event')) {
    assert.ok(e.kit && Object.prototype.hasOwnProperty.call(KIT.QUESTIONS, e.kit.occasion), `${e.path}: an event page has a kit, for an occasion the kit asks its own questions for`);
  }
  const hasKit = (html) => /href="\/kit[?"]|href="#build-kit"|class="kt-embed"|\/assets\/js\/kit\.js/.test(html);
  for (const page of pages) {
    const html = read(page.path);
    if (!KIT.KIT_ON || !page.kit) assert.ok(!hasKit(html), `${page.path}: no kit while the kit is off`);
    else assert.ok(html.includes('<section class="kt-embed" id="build-kit"') && html.includes('data-api="/api/kit"'), `${page.path}: carries its kit`);
  }
  if (KIT.KIT_ON) assert.ok(read('sitemap.xml').includes('<loc>https://www.jtees.net/kit</loc>'), 'the kit page is in the sitemap once it is on');
  else assert.ok(!read('sitemap.xml').includes('<loc>https://www.jtees.net/kit</loc>'), 'and out of it while off: /kit is a 404 then');

  /* What it looks like on: --preview turns it on. */
  const html = O.preview(p.path);
  const part = (open) => { const a = html.indexOf(open); return html.slice(a, html.indexOf('</section>', a)); };
  const hero = part('<section class="hero">');
  const cta = part('<section class="cta-band">');
  for (const [name, part, from] of [['hero', hero, 'hero_kit'], ['bottom', cta, 'cta_kit']]) {
    const kits = [...part.matchAll(/<a href="#build-kit" class="btn btn-gold" data-from="([a-z_]+)">✨ Build your grad kit &rarr;<\/a>/g)];
    assert.strictEqual(kits.length, 1, `${name}: one kit button`);
    assert.strictEqual(kits[0][1], from, `${name}: tagged for analytics`);
    assert.strictEqual((part.match(/class="btn btn-gold"/g) || []).length, 1, `${name}: the kit is the only gold button`);
    assert.ok(part.indexOf('href="#build-kit"') < part.indexOf('class="btn btn-outline-white"'), `${name}: the kit comes first`);
  }
  assert.ok(hero.includes('<a href="https://design.jtees.net/collection.php?c=graduation" class="btn btn-outline-white">🎨 Design Your Own'), 'Design Your Own stays');
  assert.match(cta, /class="btn btn-outline-white">Get a Quote<\/a>/, 'Get a Quote stays');
  assert.doesNotMatch(html, /href="\/kit/, 'nothing leaves the page for /kit');
  /* The kit itself: straight under the hero, before the page's own blocks. */
  const at = (s) => html.indexOf(s);
  assert.ok(at('<section class="hero"') < at('<section class="kt-embed" id="build-kit"') && at('<section class="kt-embed"') < at('<section class="pb-work"') &&
    at('<section class="pb-work"') < at('<section class="pb-products'), 'hero, then the kit, then the shop photos and products');
  assert.ok(html.includes(`<div id="kit" data-api="${KIT.KIT_ON ? '/api/kit' : '/admin/api/kit'}" data-occasion="graduation" data-occasions="graduation,prom,senior-night" data-from="occ_graduation_prom_chicago_kit_embed">`),
    'its occasions, its own first; a preview while off reads the owner-only routes, on it reads the public ones');
  assert.strictEqual((html.match(/id="kit"/g) || []).length, 1, 'one kit');
  assert.strictEqual((html.match(/\/assets\/js\/kit\.js\?v=[0-9a-f]+/g) || []).length, 1, 'one kit script, stamped');
  for (const id of ['kit-occ', 'kit-des', 'kit-info', 'kit-build', 'kit-send-step', 'kit-bar', 'kit-send-form']) assert.ok(html.includes(`id="${id}"`), `the kit's ${id}`);
  /* The phone bar jumps to the kit too (owner, 2026-12-13: "phone bar make
     the best choice for the customer"); off, it is Design yours (test above). */
  assert.match(html, /<div class="pb-sticky"[^>]*><a href="#build-kit" class="pb-sticky-go" data-from="[a-z0-9_]+_kit_sticky">Build your kit<\/a>/, 'the phone bar builds the kit');
  if (KIT.KIT_ON) assert.match(read(p.path), /<a href="#build-kit" class="pb-sticky-go"/, 'the written page has it once on');
  /* One occasion: step 1 hidden, the steps numbered from the design. */
  const wed = O.preview('occasions/wedding-bachelorette-chicago.html');
  assert.ok(wed.includes('data-occasion="wedding" data-occasions="wedding"') && / data-single>/.test(wed) && /<section class="kt-step" id="kit-occ" hidden>/.test(wed));
  assert.deepStrictEqual([...wed.slice(wed.indexOf('id="kit-des"')).matchAll(/<div class="kt-num">(Step \d)<\/div>/g)].map((m) => m[1]), ['Step 1', 'Step 2', 'Step 3', 'Step 4']);
  assert.ok(wed.includes('every product you add in step 3.'), 'the photo note names the right step');
  const other = pages.find((x) => x.kind !== 'event' && !x.kit && x.kind !== 'print');
  const otherHtml = O.preview(other.path);
  assert.ok(!hasKit(otherHtml), 'a page with no kit gets no kit');
  const studio = other.design || 'https://design.jtees.net/products.php';
  assert.ok(otherHtml.includes(`<a href="${studio}" class="pb-sticky-go" data-from="`) && otherHtml.includes('>Design yours</a>'), 'and keeps Design yours on its phone bar');
});

/* The staff look first (owner: "Dont turn it on yet though I want to
   review"): the page with the kit on and nothing else switched, reading the
   owner-only routes, with a banner saying its orders are real. */
test('the staff preview of an event page with its kit', () => {
  const KP = require('../tools/lib/kit-page');
  const html = KP.eventPreview('graduation-prom-chicago');
  assert.ok(html.includes('<section class="kt-embed" id="build-kit"') && html.includes('data-api="/admin/api/kit"'));
  assert.match(html, /<div class="kt-preview"><div class="kt-wrap">Staff preview: [^<]*"Get my quote" here makes a real lead/);
  /* Only the kit: the switched-off blocks stay off, as customers will see it. */
  const g = pages.find((x) => x.calendar === 'graduation');
  const all = O.preview(g.path);
  for (const k of ['packages', 'more_products', 'photo_guide']) {
    const id = `id="${k.replace('_', '-')}"`;
    assert.ok(all.includes(id), `--preview shows ${k}`);
    assert.strictEqual(html.includes(id), g[k].live === true, `the staff kit preview shows ${k} only if it is live`);
  }
  for (const slug of ['christmas-shirts-chicago', 'nope', '../graduation-prom-chicago', 'graduation-prom-chicago.html', 'toString', '', 'a'.repeat(81)]) {
    assert.strictEqual(KP.eventPreview(slug), null, slug);
  }
  assert.strictEqual(KP.eventPreview(['graduation-prom-chicago']), null);
  assert.deepStrictEqual(KP.eventPages().map((e) => e.slug).sort(),
    pages.filter((x) => x.kind === 'event').map((x) => x.path.replace(/^occasions\/|\.html$/g, '')).sort(), 'every event page has a staff preview');
  const kitPage = KP.pageHtml(true);
  for (const e of KP.eventPages()) assert.ok(kitPage.includes(`<a href="/admin/kit/page/${e.slug}">`), `/admin/kit links ${e.slug}`);
  assert.ok(!KP.pageHtml(false).includes('/admin/kit/page/'), 'the public /kit page does not');
});

test('a kit that cannot work fails the build', () => {
  const p = pages.find((x) => x.calendar === 'graduation');
  const r = (kit) => O.render({ ...p, kit }, '<style></style>', '', new Date(), { preview: true });
  assert.throws(() => r({ occasion: 'graduaton', label: 'Build your grad kit' }), /own questions for/);
  assert.throws(() => r({ occasion: 'toString', label: 'Build your grad kit' }), /own questions for/);
  assert.throws(() => r({ occasion: 'constructor', label: 'Build your grad kit' }), /own questions for/);
  assert.throws(() => r('graduation'), /own questions for/);
  assert.throws(() => r(null), /own questions for/);
  assert.throws(() => r({ occasion: 'graduation', label: '<b>Kit</b>' }), /kit\.label/);
  assert.throws(() => r({ occasion: 'graduation' }), /kit\.label/);
  assert.throws(() => r({ occasion: 'graduation', label: '- - -' }), /kit\.label/);
  assert.throws(() => r({ occasion: 'graduation', label: ' Kit ' }), /kit\.label/);
  assert.throws(() => r({ occasion: 'graduation', label: 'Build   kit' }), /kit\.label/);
  const L = 'Build your grad kit';
  assert.throws(() => r({ occasion: 'graduation', label: L, also: ['prom', 'graduation'] }), /kit\.also/, 'not its own occasion again');
  assert.throws(() => r({ occasion: 'graduation', label: L, also: ['prom', 'prom'] }), /kit\.also/, 'each once');
  assert.throws(() => r({ occasion: 'graduation', label: L, also: ['proms'] }), /kit\.also/, 'a typo');
  assert.throws(() => r({ occasion: 'graduation', label: L, also: ['toString'] }), /kit\.also/);
  assert.throws(() => r({ occasion: 'graduation', label: L, also: 'prom' }), /kit\.also/);
  assert.throws(() => r({ occasion: 'graduation', label: L, also: ['prom', 'wedding', 'birthday', 'memorial', 'family-reunion', 'senior-night', 'x'] }), /kit\.also/);
  assert.throws(() => r({ occasion: 'graduation', label: L, href: '/evil' }), /only occasion, label and also/);
  assert.ok(r({ occasion: 'family-reunion', label: 'Mom & Dad\'s reunion kit!' }).includes('✨ Mom &amp; Dad&#39;s reunion kit! &rarr;'), 'punctuation is allowed and escaped');
  assert.ok(r({ occasion: 'family-reunion', label: 'Mom & Dad\'s reunion kit!' }).includes('<div class="kt-num">Mom &amp; Dad&#39;s reunion kit!</div>'), 'and escaped in the kit');
  const prom = r({ occasion: 'prom', label: 'Build your prom kit' });
  assert.ok(prom.includes('href="#build-kit"') && prom.includes('data-occasion="prom" data-occasions="prom"') && / data-single>/.test(prom));
  const printPage = pages.find((x) => x.kind === 'print');
  assert.throws(() => O.render({ ...printPage, kit: p.kit }, '<style></style>', '', new Date()), /for event pages/);
});

/* The button goes where the kit's own switch opens a page: the same KIT_ON
   that draws it makes tools/lib/kit.js serve GET /kit (a 404 while off). */
test('the kit button only ever links to a page the kit serves', async () => {
  const KIT = require('../tools/lib/kit');
  const got = new Map();
  const app = new Proxy({}, { get: (_, m) => (p, ...fns) => { got.set(`${String(m).toUpperCase()} ${p}`, fns[fns.length - 1]); } });
  /* Any dependency the routes name: callable, with any field, spreadable. */
  const stub = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.iterator ? function* () {} : k === 'then' ? undefined : stub()), apply: () => stub() });
  const deps = stub();
  KIT.register(app, deps);
  const kitPage = got.get('GET /kit');
  assert.ok(kitPage, 'tools/lib/kit.js registers GET /kit');
  /* Off: it steps aside (the site's 404). On: it sends a page. */
  let next = false, sent = null;
  const res = { set() { return res; }, type() { return res; }, send(h) { sent = h; return res; } };
  await kitPage({ query: {} }, res, () => { next = true; });
  if (KIT.KIT_ON) assert.ok(typeof sent === 'string' && sent.includes('<html'), 'the kit page is served once it is on');
  else assert.ok(next && sent === null, 'the kit page is a 404 while it is off');
});

/* The kit buttons' data-from reaches analytics: a /kit link is a kit_open
   event naming the button. Runs the real analytics.js click listener. */
test('a click on a kit button is counted, naming which button', () => {
  const vm = require('node:vm');
  const src = fs.readFileSync(path.join(PUBLIC, 'assets', 'js', 'analytics.js'), 'utf8');
  let onClick = null;
  const el = () => ({ parentNode: { insertBefore() {} } });
  const document = {
    cookie: '', head: { appendChild() {} }, createElement: el, getElementsByTagName: () => [el()],
    addEventListener(type, fn) { if (type === 'click') onClick = fn; },
  };
  const ctx = { document, location: { pathname: '/occasions/graduation-prom-chicago.html', search: '', hostname: 'www.jtees.net', origin: 'https://www.jtees.net', protocol: 'https:' }, URLSearchParams, Date, JSON, encodeURIComponent };
  ctx.window = ctx;
  vm.runInNewContext(src, ctx);
  assert.ok(onClick, 'one click listener on the document');
  const sent = [];
  ctx.jtTrack = (name, params) => sent.push(`${name} ${JSON.stringify(params)}`);
  const click = (href, from) => {
    const a = { getAttribute: (k) => (k === 'href' ? href : k === 'data-from' ? from : null), hasAttribute: () => false, closest: () => null };
    onClick({ target: { closest: () => a } });
  };
  click('/kit?o=graduation', 'hero_kit');
  click('/kit?o=graduation', 'occasions_graduation_prom_chicago_kit_sticky');
  click('https://www.jtees.net/kit', 'cta_kit');
  click('/kit/', 'slash');
  click('https://jtees.net/kit?o=prom', 'bare');
  click('/kits', 'x');
  click('/kitchen-towels', 'x');
  click('https://evil.example/kit', 'x');
  assert.deepStrictEqual(sent, [
    'kit_open {"from":"hero_kit"}',
    'kit_open {"from":"occasions_graduation_prom_chicago_kit_sticky"}',
    'kit_open {"from":"cta_kit"}',
    'kit_open {"from":"slash"}',
    'kit_open {"from":"bare"}',
  ]);
  /* The kit built into the page: its buttons jump to it, and opening it
     counts once a page, whichever button and however many presses (kit.js
     sets the same flag on a first press inside the kit). */
  sent.length = 0;
  click('#build-kit', 'hero_kit');
  click('#build-kit', 'cta_kit');
  click('#build-kit', 'occ_graduation_prom_chicago_kit_sticky');
  click('#build-kits', 'x');
  click('/x#build-kit', 'x');
  assert.deepStrictEqual(sent, ['kit_open {"from":"hero_kit"}']);
  assert.strictEqual(ctx.jtKitOpened, true);
});

/* The staff preview of an event page is the owner's, like /admin/kit. */
test('the event page kit preview is for signed-in staff only', async () => {
  const KIT = require('../tools/lib/kit');
  const got = new Map();
  const app = new Proxy({}, { get: (_, m) => (p, ...fns) => { got.set(`${String(m).toUpperCase()} ${p}`, fns); } });
  const stub = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.iterator ? function* () {} : k === 'then' ? undefined : stub()), apply: () => stub() });
  const requireAdmin = () => {};
  const deps = new Proxy({}, { get: (_, k) => (k === 'requireAdmin' ? requireAdmin : stub()) });
  KIT.register(app, deps);
  const fns = got.get('GET /admin/kit/page/:slug');
  assert.ok(fns && fns.length === 2 && fns[0] === requireAdmin, 'requireAdmin before the page');
  const run = async (slug) => {
    let sent = null, next = false; const head = {};
    const res = { set(k, v) { head[k] = v; return res; }, type() { return res; }, send(h) { sent = h; return res; } };
    await fns[1]({ params: { slug } }, res, (err) => { next = err || true; });
    return { sent, next, head };
  };
  const ok = await run('graduation-prom-chicago');
  assert.ok(typeof ok.sent === 'string' && ok.sent.includes('id="build-kit"') && ok.sent.includes('data-api="/admin/api/kit"'));
  assert.strictEqual(ok.head['Cache-Control'], 'no-store');
  assert.match(ok.head['X-Robots-Tag'], /noindex/);
  for (const slug of ['christmas-shirts-chicago', '..%2Fx', undefined]) {
    const r = await run(slug);
    assert.ok(r.sent === null && r.next === true, `${slug}: the 404`);
  }
});
