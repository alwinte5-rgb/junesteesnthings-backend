'use strict';

/* Product spots (tools/lib/spots.js): the designer's product photos and print
 * boxes, cleaned; the homepage's "One design, every product" strip; the
 * shared feed reader (tools/lib/feed-cache.js); and the two browser twins that
 * lay a design on a photo (shop-feed.js and kit.js mockup). */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const SPOTS = require('../tools/lib/spots');
const { feedCache } = require('../tools/lib/feed-cache');

const ROOT = path.join(__dirname, '..');
const D = 'https://design.jtees.net/';
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

const spot = (id, shelf, extra = {}) => ({ id, name: 'Product ' + id, shelf, link: D + 'product.php?product_id=' + id,
  photo: `https://res.cloudinary.com/x/image/upload/p${id}.webp`, bg: null, side: 'front',
  box: { x: 20, y: 10, w: 50, h: 40 }, from: 5, from_kind: 'plus_printing', price_label: 'From $5.00 + printing', gooten: false, ...extra });
const SHELVES = [['drinkware', 'Mugs & drinkware'], ['home', 'Home & gifts'], ['events', 'Graduation & events'], ['bags', 'Bags & totes'],
  ['hats', 'Hats'], ['socks', 'Socks'], ['youth', 'Kids & baby'], ['apparel', 'Apparel']].map(([key, label]) => ({ key, label }));
const FEED = { ok: true, complete: true, shelves: SHELVES, spots: [
  spot(523, 'drinkware', { photo: D + 'core/raws/products/cup_back.png', bg: '#FFFFFF', price_label: 'From $13.98 each' }),
  spot(524, 'drinkware'), spot(143, 'home'), spot(530, 'home'), spot(188, 'events'), spot(27, 'bags'),
  spot(25, 'hats'), spot(28, 'youth'), spot(12, 'apparel'), spot(13, 'apparel'),
] };
const RM = (id, extra = {}) => ({ name: 'Design ' + id, image: D + `data/templates/2026/11/d${id}.png?v=1`, link: D + 'ready-made.php?id=' + id, from_price: null, ...extra });

test('spots: the designer\'s feed is kept field by field, and a bad spot is left out, never repaired', () => {
  const bad = [
    spot(1, 'apparel', { photo: 'https://evil.example/p.png' }),
    spot(2, 'apparel', { photo: 'javascript:alert(1)' }),
    spot(3, 'apparel', { photo: D + 'x.png" onerror="alert(1)' }),
    spot(4, 'apparel', { photo: 'http://design.jtees.net/x.png' }),
    spot(5, 'apparel', { box: { x: 0, y: 0, w: 0, h: 10 } }),
    spot(6, 'apparel', { box: { x: '10', y: 0, w: 10, h: 10 } }),
    spot(7, 'apparel', { box: { x: 0, y: 0, w: 500, h: 10 } }),
    spot(8, 'Apparel;color:red'),
    spot(9, 'apparel', { name: '' }),
    spot(0, 'apparel'), spot(1.5, 'apparel'), spot('11', 'apparel'),
    spot(12, 'apparel', { name: 'Twice' }),
    spot(14, 'apparel', { photo: 'https://res.cloudinary.com:8443/x.png' }),
  ];
  const c = SPOTS.cleanSpots({ ...FEED, spots: [...FEED.spots, ...bad] });
  assert.deepStrictEqual(c.spots.map((s) => s.id), [523, 524, 143, 530, 188, 27, 25, 28, 12, 13], 'only the good ones, each once, in the designer\'s order');
  const mug = c.spots[0];
  assert.deepStrictEqual(mug, { id: 523, name: 'Product 523', shelf: 'drinkware', photo: D + 'core/raws/products/cup_back.png',
    box: { x: 20, y: 10, w: 50, h: 40 }, bg: '#ffffff', price: 'From $13.98 each' });
  assert.ok(!('link' in mug) && !('editor' in mug), 'links are never taken from the feed');
  assert.strictEqual(SPOTS.cleanSpots({ ...FEED, spots: [spot(1, 'apparel', { bg: 'red;background:url(x)' })] }).spots[0].bg, null, 'a colour is a plain hex or none');
  assert.strictEqual(c.shelves.drinkware, 'Mugs & drinkware');
  assert.strictEqual(SPOTS.cleanSpots({ ok: true, spots: [] }), null, 'an empty feed is no feed: the last good copy stays');
  assert.strictEqual(SPOTS.cleanSpots({ ok: false, spots: FEED.spots }), null);
  assert.strictEqual(SPOTS.cleanSpots('<html>'), null);
  assert.strictEqual(SPOTS.cleanSpots({ ok: true, spots: [spot(1, 'newshelf')] }).shelves.newshelf, 'newshelf', 'a shelf the list left out still has a name');
});

test('spots: a designer product is found by id, else by its exact name', () => {
  const c = SPOTS.cleanSpots(FEED);
  assert.strictEqual(SPOTS.spotFor(c, { id: 530 }).id, 530);
  assert.strictEqual(SPOTS.spotFor(c, { id: 99999 }), null);
  assert.strictEqual(SPOTS.spotFor(c, { name: ' product 27 ' }).id, 27);
  assert.strictEqual(SPOTS.spotFor(c, { name: 'Product 2' }), null, 'exact names only');
  assert.strictEqual(SPOTS.spotFor(null, { id: 12 }), null, 'the designer down: no spot');
  assert.strictEqual(SPOTS.spotFor(c, {}), null);
});

test('the homepage strip: one design on a product from each shelf in turn, mugs first, opening that design on that product', () => {
  const c = SPOTS.cleanSpots(FEED);
  const day = 20000 * 86400000 + 18 * 3600000;   // 1 pm in Chicago (CDT)
  const sc = SPOTS.showcase([RM(7), RM(8), RM(9)], c, day);
  assert.strictEqual(sc.name, `Design ${[7, 8, 9][20000 % 3]}`, 'a different design each day');
  assert.strictEqual(SPOTS.showcase([RM(7), RM(8), RM(9)], c, day + 86400000).name, `Design ${[7, 8, 9][20001 % 3]}`);
  assert.strictEqual(SPOTS.showcase([RM(7), RM(8), RM(9)], c, day + 6 * 3600000).name, sc.name,
    'still the same design at 7 pm in Chicago, after UTC has turned the day');
  const id = Number(/id=(\d+)/.exec(sc.link)[1]);
  assert.strictEqual(sc.art, D + `data/templates/2026/11/d${id}.png?v=1`);
  assert.deepStrictEqual(sc.tiles.map((t) => /product_base=(\d+)/.exec(t.link)[1]).map(Number),
    [523, 143, 188, 27, 25, 28, 12, 524], 'one a shelf (no socks today), then round again, up to 8');
  assert.ok(sc.tiles.every((t) => t.link.endsWith('&readymade=' + id) && t.link.startsWith(D + 'editor.php?product_base=')),
    'every tile opens the design in the designer, the ready-made page\'s own hand-off');
  assert.deepStrictEqual(sc.tiles[0], { name: 'Product 523', shelf: 'Mugs & drinkware', photo: D + 'core/raws/products/cup_back.png',
    bg: '#ffffff', box: { x: 20, y: 10, w: 50, h: 40 }, price: 'From $13.98 each', link: D + 'editor.php?product_base=523&readymade=' + id });
  assert.strictEqual(sc.tiles.length, SPOTS.SHOWCASE_MAX);
  /* The apron drawn as a tee: passed over on its shelf, the pillow shown instead; a tee drawn as a tee stays. */
  const drawn = SPOTS.cleanSpots({ ...FEED, spots: FEED.spots.map((x) => (x.id === 143 ? { ...x, photo: D + 'core/raws/products/premium_front.png', bg: '#000000' }
    : x.id === 12 ? { ...x, photo: D + 'core/raws/products/basic_tshirt_front.png' } : x)) });
  const ids = SPOTS.showcase([RM(7)], drawn, 0).tiles.map((t) => Number(/product_base=(\d+)/.exec(t.link)[1]));
  assert.deepStrictEqual(ids.slice(0, 2), [523, 530]);
  assert.ok(!ids.includes(143) && ids.includes(12));
});

test('the homepage strip: none without a usable design or enough products', () => {
  const c = SPOTS.cleanSpots(FEED);
  assert.strictEqual(SPOTS.showcase([], c, 0), null, 'no live ready-made');
  assert.strictEqual(SPOTS.showcase([RM(7, { link: 'https://evil.example/ready-made.php?id=7' })], c, 0), null, 'a design page off the designer');
  assert.strictEqual(SPOTS.showcase([RM(7, { image: 'https://evil.example/a.png' })], c, 0), null, 'art off the two image hosts');
  assert.strictEqual(SPOTS.showcase([RM(7, { name: '' })], c, 0), null);
  assert.strictEqual(SPOTS.showcase([RM(7)], null, 0), null, 'the spots down: no strip, the cards still come');
  const few = SPOTS.cleanSpots({ ...FEED, spots: FEED.spots.slice(0, 3) });
  assert.strictEqual(SPOTS.showcase([RM(7)], few, 0), null, 'fewer than 4 products');
  const bad = SPOTS.showcase([RM(7, { link: D + 'products.php' }), RM(8)], c, 0);
  assert.match(bad.link, /id=8$/, 'a bad design is skipped, the next one used');
});

test('the strip\'s designs: the clean artwork, never the shirt photo, and nothing out of season or with a swear word on it', () => {
  const art = (id, extra = {}) => ({ id, kind: 'readymade', name: 'Design ' + id, collection: '', image: D + `data/library-previews/readymade-${id}.png`, stand_in: false, ...extra });
  const jan = Date.parse('2027-01-01T18:00:00Z'), nov = Date.parse('2027-11-20T18:00:00Z');
  const ids = (rms, lib, now = jan) => SPOTS.stripDesigns(rms, lib, now).map((r) => Number(/id=(\d+)/.exec(r.link)[1]));
  const one = SPOTS.stripDesigns([RM(7)], [art(7)], jan)[0];
  assert.strictEqual(one.image, D + 'data/library-previews/readymade-7.png', 'the artwork alone, not the feed\'s picture of it on a shirt');
  assert.strictEqual(one.link, RM(7).link);
  assert.deepStrictEqual(ids([RM(7), RM(8)], [art(8), art(7, { kind: 'template' })]), [8], 'no artwork in the library: left out (a template may share the number)');
  assert.deepStrictEqual(ids([RM(7), RM(8)], [art(7, { stand_in: true }), art(8)]), [8], 'the gray photo box');
  assert.deepStrictEqual(ids([RM(180), RM(119), RM(8)], [art(180), art(119), art(8)], nov), [8], 'swear words printed on the design, whatever its name');
  assert.deepStrictEqual(ids([RM(7, { name: 'Merry and S**t' }), RM(8, { name: 'Classy Bassett Hound' })], [art(7), art(8)]), [8], 'or in the name; part of another word is fine');
  const xmas = [art(7, { collection: 'Christmas' }), art(8, { collection: 'Faith & Church' })];
  assert.deepStrictEqual(ids([RM(7), RM(8)], xmas), [8], 'Christmas is over');
  assert.deepStrictEqual(ids([RM(7), RM(8)], xmas, nov), [7, 8]);
  assert.deepStrictEqual(ids([RM(7, { name: 'Merry Christmas Y\'all' }), RM(8)], [art(7), art(8)]), [8], 'the holiday may be in the feed\'s name only');
  for (const lib of [null, undefined, {}, []]) assert.deepStrictEqual(SPOTS.stripDesigns([RM(7)], lib, jan), [], 'no library: no strip');
  assert.deepStrictEqual(SPOTS.stripDesigns(null, [art(7)], jan), []);
});

test('within: the answer, or null when it is late or fails', async () => {
  assert.strictEqual(await SPOTS.within(Promise.resolve(5), 50), 5);
  assert.strictEqual(await SPOTS.within(new Promise((r) => setTimeout(r, 200, 5)), 20), null);
  assert.strictEqual(await SPOTS.within(Promise.reject(new Error('x')), 50), null);
  assert.strictEqual(await SPOTS.within(null, 50), null);
});

test('the spots reader: the public feed, cached, one fetch for visitors arriving together', async () => {
  let fetches = 0, url = '';
  const get = SPOTS.spotsCache({ report: () => {}, fetch: async (u) => { fetches++; url = u; return { ok: true, json: async () => FEED }; } });
  const both = await Promise.all([get(), get()]);
  assert.strictEqual(url, SPOTS.SPOTS_URL);
  assert.strictEqual(fetches, 1);
  assert.strictEqual(both[0].spots.length, 10);
  assert.strictEqual(await get(), both[0], 'then the copy');
  /* The shared reader: the designer down, the last copy, retried after a minute. */
  let ok = true, reports = 0, n = 0;
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    const g = feedCache({ url: 'u', clean: (d) => (d.ok ? d : null), ttl: 1000, what: 'test feed' },
      { hasKey: () => true, report: () => { reports++; }, fetch: async () => { n++; return ok ? { ok: true, json: async () => ({ ok: true }) } : { ok: false, status: 502 }; } });
    const first = await g();
    now += 2000; ok = false;
    assert.strictEqual(await g(), first, 'down: the last good copy');
    assert.strictEqual(await g(), first);
    assert.deepStrictEqual([n, reports], [2, 1], 'no second try within the minute');
    now += 61 * 1000; ok = true;
    assert.notStrictEqual(await g(), first, 'back: a fresh copy');
    const nokey = feedCache({ url: 'u', clean: (d) => d, ttl: 1, what: 't' }, { hasKey: () => false, report() {}, fetch: async () => { throw new Error('fetched'); } });
    assert.strictEqual(await nokey(), null, 'no key: never fetches');
  } finally { Date.now = realNow; }
});

test('the server: /api/shop-feed adds the strip without waiting on a slow designer, and the kit gets the spots', () => {
  const at = SERVER.indexOf("app.get('/api/shop-feed'");
  const route = SERVER.slice(at, SERVER.indexOf('\n});', at));
  assert.match(route, /Promise\.all\(\[SPOTS\.within\(getSpots\(\), 1500\), SPOTS\.within\(LIBRARY\.publicRead\(\), 1500\)\]\)/);
  assert.match(route, /SPOTS\.showcase\(SPOTS\.stripDesigns\(d\.readymades, library, Date\.now\(\)\), spots, Date\.now\(\)\)/);
  assert.match(route, /showcase \? \{ \.\.\.d, showcase \} : d/, 'the cached feed itself is never changed');
  assert.match(SERVER, /const getSpots = SPOTS\.spotsCache\(\{\n {2}fetch: \(url\) => studioFetch\(url\),\n {2}report: \(err\) => \{ reportError\('product-spots', err\)/);
  const reg = SERVER.slice(SERVER.indexOf('KIT.register(app'), SERVER.indexOf('KIT.register(app') + 200);
  assert.match(reg, /getSpots/);
});

/* ── The browser twins: a design laid on a product's photo ── */

/* Lifts one function out of a page script by its name, up to the next
   top-level function of that script (two-space indent). */
function lift(file, name) {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', file), 'utf8');
  const at = src.indexOf(`  function ${name}(`);
  assert.ok(at > 0, `${name} in ${file}`);
  const end = src.indexOf('\n  }\n', at);
  return src.slice(at, end + 4);
}
function fakeDoc() {
  const el = (tag) => ({ tag, className: '', style: {}, kids: [], hidden: false,
    appendChild(c) { this.kids.push(c); c.parentNode = this; return c; } });
  return { createElement: el };
}

for (const [file, call] of [
  ['shop-feed.js', (f, m, art) => f.mockup(m.photo, art, m.box, m.bg, 'Design on Mug', () => { f.failed = true; })],
  ['kit.js', (f, m, art) => f.mockup(m, art, 'Design on Mug')],
]) {
  test(`${file}: the design sits in the print box, and the photo keeps its own shape`, () => {
    const pre = file === 'kit.js'
      ? 'var IMG = /^https:\\/\\/(design\\.jtees\\.net|res\\.cloudinary\\.com)\\/[^\\s"\'<>]*$/; var BG_OK = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;'
        + 'function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }'
      : 'var BG_OK = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;';
    const ctx = { document: fakeDoc(), isFinite, Math, String };
    vm.createContext(ctx);
    vm.runInContext(pre + lift(file, 'mockup') + '; this.mockup = mockup;', ctx);
    const m = { photo: D + 'core/raws/products/cup_back.png', bg: '#ffffff', box: { x: 18.93, y: 6.61, w: 47.72, h: 50.66 } };
    const out = call(ctx, m, D + 'data/templates/a.png');
    const fr = file === 'kit.js' ? out.kids[0] : out;
    if (file === 'kit.js') assert.strictEqual(out.className, 'kt-mock');
    const [ph, art] = fr.kids;
    assert.strictEqual(fr.style.background, undefined, 'no colour before the photo is there: a bare coloured square');
    assert.strictEqual(ph.src, m.photo);
    assert.strictEqual(ph.alt, 'Design on Mug');
    assert.strictEqual(art.src, D + 'data/templates/a.png');
    assert.strictEqual(art.alt, '');
    assert.deepStrictEqual([art.style.position, art.style.left, art.style.top, art.style.width, art.style.height],
      ['absolute', '18.93%', '6.61%', '47.72%', '50.66%']);
    /* A tall photo (a stole): as tall as the square, narrower; a wide one: full width. */
    ph.naturalWidth = 400; ph.naturalHeight = 1000; ph.onload();
    assert.deepStrictEqual([fr.style.aspectRatio, fr.style.width], ['0.4', '40%']);
    assert.strictEqual(fr.style.background, '#ffffff', 'then an outline photo is painted the product\'s colour');
    ph.naturalWidth = 1200; ph.naturalHeight = 800; ph.onload();
    assert.deepStrictEqual([fr.style.aspectRatio, fr.style.width], ['1.5', '100%']);
    ph.onerror();
    if (file === 'kit.js') assert.strictEqual(out.hidden, true, 'a photo that fails takes its picture away');
    else assert.strictEqual(ctx.failed, true, 'a photo that fails takes its tile away');
    ctx.failed = false;
    const again = call(ctx, m, D + 'data/templates/a.png');
    (file === 'kit.js' ? again.kids[0] : again).kids[1].onerror();
    if (file === 'kit.js') assert.strictEqual(again.hidden, true, 'a design picture that fails: no picture, not a bare product');
    else assert.strictEqual(ctx.failed, true, 'a design picture that fails takes its tile away');
    const plain = call(ctx, { ...m, bg: 'red;x:y' }, D + 'a.png');
    const pf = file === 'kit.js' ? plain.kids[0] : plain;
    pf.kids[0].naturalWidth = 10; pf.kids[0].naturalHeight = 10; pf.kids[0].onload();
    assert.strictEqual(pf.style.background, undefined, 'only a plain hex colour');
  });
}

test('shop-feed.js and kit.js write the strip and the pictures with DOM calls only', () => {
  for (const f of ['shop-feed.js', 'kit.js']) {
    /* The code, not its comments (which say "never innerHTML"). */
    const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|setAttribute\('style'|cssText/, f);
  }
});
