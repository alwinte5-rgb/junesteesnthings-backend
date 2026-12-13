'use strict';

/* The occasion toolkit's data and prices (tools/lib/kit.js; owner,
 * 2026-12-12: "I dont want to limit this tool ... occasion cards on the
 * front once chosen, designs are shown, package is built, all products
 * chosen will use the same design. Charge setup fee. finalize price.").
 *
 * What must hold:
 *   - the public toolkit is OFF, and its routes 404 while it is; the owner's
 *     preview is owner-only;
 *   - occasions come from the designer's designs plus the ones with their own
 *     questions; a feed's malformed fields are dropped, never passed on;
 *   - a kit costs what the quote form charges for its items (the same engine
 *     as the packages), shirt sizes adding their upcharge;
 *   - ONE setup fee when anything but favors is picked;
 *   - 10% off the items at 3 or more products, never off the setup fee or
 *     delivery; one of the owner's packages wins when the picks hold one;
 *   - an item the quote form cannot price leaves the kit with NO price.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const KIT = require('../tools/lib/kit');
const GP = require('../tools/lib/grad-packages');

const ROOT = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const src = SERVER.match(/function quotePricingSource\(\) \{\s*return `([\s\S]*?)`;\s*\}/);
const W = vm.runInThisContext('(function(){' + src[1] + ';return {priceLine:priceLine};})()');

const SHIP = { code: 'cutout_ship', label: 'Supplier delivery to our shop', appliesTo: /^big head cutout/i,
  kind: 'once', rate: 10, orderShared: true, auto: 'method' };
const addonsFor = (title) => [SHIP].filter((a) => a.appliesTo.test(String(title || '')));
const DESIGN = { code: 'design_setup', label: 'Setup fee', kind: 'once', rate: 30 };
const ladder = (o) => ({ front: Object.entries(o).map(([q, p]) => ({ min_qty: Number(q), price: p })) });
const method = (id, title, bands) => ({ id, title, active: 1, use_for_quoting: 1, positions: ladder(bands) });
const CATALOG = {
  products: [
    { id: 539, name: 'Graduation Stoles', price: 0, supplier: 'shop', printing_ids: [901] },
    { id: 12, name: 'Gildan 5000 Unisex Heavy Cotton Tee', price: 5.12,
      sizes: [{ size: 'S', upcharge: 0 }, { size: 'M', upcharge: 0 }, { size: '2XL', upcharge: 2 }] },
    { id: 21, name: 'Gildan 18500 Unisex Heavy Blend Hoodie', price: 20.18 },
    { id: 188, name: 'Big Head Cutouts', price: 0 },
    { id: 600, name: '3in Buttons', price: 0 },
  ],
  methods: [
    method(901, 'All-in — Graduation Stole', { 1000: '45.00' }),
    method(5, 'DTF Printing', { 1: '20.75', 5: '18.00', 1000: '12.00' }),
    /* A band's number is a CEILING (server.js tierAt: qty <= min_qty), so the
       last band below starts past 100 pieces: a "from" price never reaches it. */
    method(7, 'Big Head Cutout — 18in, singles', { 1: '30.00', 100: '25.00', 1000: '20.00' }),
    method(8, '3in Button — Personalised (every button different)', { 1: '6.00', 100: '5.50', 1000: '2.75' }),
  ],
};
const env = (extra = {}) => ({ catalog: CATALOG, priceLine: W.priceLine, addonsFor, blankTiers: [], design: DESIGN, deals: [], ...extra });
const picks = (raw) => { const r = KIT.cleanPicks(raw, CATALOG); assert.ok(!r.error, r.error); return r.picks; };
const line = (r, key) => r.lines.find((l) => l.key === key);

test('the public toolkit is off, and the owner preview is owner-only', () => {
  assert.strictEqual(KIT.KIT_ON, false);
  const routes = [];
  const app = { get: (p, ...h) => routes.push(['GET', p, h]), post: (p, ...h) => routes.push(['POST', p, h]) };
  const requireAdmin = () => {}, rateLimit = () => {};
  KIT.register(app, { requireAdmin, rateLimit, getCatalog: async () => CATALOG, getFeed: async () => null, env: () => env() });
  const find = (m, p) => routes.find((r) => r[0] === m && r[1] === p);
  for (const [m, p] of [['GET', '/api/kit'], ['POST', '/api/kit/price']]) {
    const r = find(m, p);
    assert.ok(r && r[2][0] === rateLimit, `${m} ${p} is rate limited`);
    let code = 0;
    r[2][1]({}, { status(c) { code = c; return this; }, json() {} });
    assert.strictEqual(code, 404, `${m} ${p} is a 404 while the toolkit is off`);
  }
  for (const [m, p] of [['GET', '/admin/api/kit'], ['POST', '/admin/api/kit/price'], ['GET', '/admin/kit']]) {
    assert.ok(find(m, p) && find(m, p)[2][0] === requireAdmin, `${m} ${p} needs an admin`);
  }
  /* The page: while off, /kit passes on to the site's 404 (no file in public/ to reach). */
  const kitPage = find('GET', '/kit');
  let passed = false, sent = false;
  kitPage[2][0]({}, { set() { sent = true; return this; }, type() { return this; }, send() { sent = true; } }, () => { passed = true; });
  assert.ok(passed && !sent, '/kit is not served while the toolkit is off');
  assert.ok(!fs.existsSync(path.join(ROOT, 'public', 'kit.html')) && !fs.existsSync(path.join(ROOT, 'public', 'kit')),
    'no static copy of the page that express.static would serve');
  /* Short anchors (AGENTS.md): what is checked is the wiring, not its spelling. */
  const reg = SERVER.slice(SERVER.indexOf('KIT.register(app'), SERVER.indexOf('KIT.register(app') + 300);
  assert.match(reg, /requireAdmin/);
  assert.match(reg, /rateLimit: kitRateLimit/);
  const general = SERVER.indexOf('app.use(express.json({');
  const parser = SERVER.indexOf("express.json({ limit: '32kb' })");
  assert.ok(parser > 0 && parser < general && /'\/api\/kit'/.test(SERVER.slice(parser - 80, parser)), 'the kit paths are parsed at 32 kB, before the general 1 MB parser');
});

test('a body the parser refuses is a 400 or 413 in the toolkit\'s shape, anything else goes on to be reported', () => {
  const at = SERVER.indexOf("'/admin/api/kit'], (err");
  assert.ok(at > 0 && at < SERVER.indexOf('app.use(express.json({'), 'the toolkit has its own body-error handler, before the general parser');
  const from = SERVER.indexOf('(err', at);
  const handler = vm.runInThisContext('(' + SERVER.slice(from, SERVER.indexOf('\n});', from)) + '\n})');
  const run = (err) => {
    const out = { next: null };
    const res = { set() {}, status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; } };
    handler(err, {}, res, (e) => { out.next = e; });
    return out;
  };
  const err = (type, status) => Object.assign(new Error(type), { type, status });
  assert.deepStrictEqual([run(err('entity.too.large', 413)).code, run(err('entity.parse.failed', 400)).body.error],
    [413, 'Send the picks as JSON.']);
  assert.strictEqual(run(err('encoding.unsupported', 415)).code, 415, 'the parser\'s own status');
  assert.strictEqual(run(err('encoding.unsupported', 415)).body.error, 'That request could not be read.', 'never the wrong reason');
  const ours = err('stream.not.readable', 500);
  assert.strictEqual(run(ours).next, ours, 'a 5xx is passed on to the error handler, which reports it');
  const bug = new Error('boom');
  assert.strictEqual(run(bug).next, bug, 'an error that is not the parser\'s is passed on');
});

test('with the catalogue down the toolkit answers 503 once, never twice', async () => {
  const routes = {};
  const app = { get: (p, ...h) => { routes['GET ' + p] = h.at(-1); }, post: (p, ...h) => { routes['POST ' + p] = h.at(-1); } };
  KIT.register(app, { requireAdmin: () => {}, rateLimit: () => {}, getCatalog: async () => ({ products: [], methods: [], failed: true }),
    getFeed: async () => null, env: () => env() });
  for (const key of ['GET /admin/api/kit', 'POST /admin/api/kit/price']) {
    const sent = [];
    const res = { headersSent: false, set() {}, status(c) { this.code = c; return this; },
      json(b) { if (this.headersSent) throw new Error('answered twice'); this.headersSent = true; sent.push([this.code, b]); return this; } };
    await routes[key]({ body: { picks: [{ key: 'stole', qty: 1 }] } }, res);
    assert.strictEqual(sent.length, 1, key + ' answers once');
    assert.strictEqual(sent[0][0], 503, key);
  }
});

test('every occasion has its own questions, any other gets the general ones', () => {
  assert.deepStrictEqual(KIT.questionsFor('graduation').map((q) => q.key), ['name', 'school', 'colors', 'year', 'event_date', 'need_by']);
  assert.strictEqual(KIT.questionsFor('wedding')[0].label, "Couple's names");
  assert.strictEqual(KIT.questionsFor('memorial')[1].key, 'dates');
  assert.strictEqual(KIT.questionsFor('quinceanera'), KIT.GENERAL);
  assert.strictEqual(KIT.questionsFor('toString'), KIT.GENERAL, 'an inherited name is not an occasion');
  for (const qs of [...Object.values(KIT.QUESTIONS), KIT.GENERAL]) {
    for (const q of qs) {
      assert.match(q.key, /^[a-z_]+$/);
      assert.ok(['text', 'date'].includes(q.type) && q.max > 0 && q.max <= 100, q.key);
    }
    assert.ok(qs.some((q) => q.key === 'need_by'), 'every occasion asks when it is needed');
  }
});

test('the designer feed is checked field by field', () => {
  assert.strictEqual(KIT.cleanFeed(null), null);
  assert.strictEqual(KIT.cleanFeed({ ok: false }), null);
  const d = KIT.cleanFeed({ ok: true, complete: true,
    occasions: [{ key: 'graduation', name: 'Graduation', designs: 2 }, { key: 'Bad Key', name: 'x' }],
    designs: [
      { id: 16, name: 'Sign 16', image: 'https://design.jtees.net/data/a.png', occasion: 'graduation', kind: 'yard_sign',
        canvas_in: [24, 18], photo_in: [[12, 14.4], ['x', 1]], colors: [{ id: 17, name: 'Orange', hex: '#FF8800' }, { id: 'x' }] },
      { id: 17, name: 'Bad picture', image: 'javascript:alert(1)', occasion: 'graduation' },
      { id: 18, name: 'Bad occasion', image: 'https://design.jtees.net/b.png', occasion: '../etc' },
      { id: -1, name: 'Bad id', image: 'https://design.jtees.net/c.png', occasion: 'graduation' },
      { id: 19, name: 'x'.repeat(500), image: 'https://design.jtees.net/d.png', occasion: 'wedding', kind: 'rocket' },
    ] });
  assert.deepStrictEqual(d.designs.map((x) => x.id), [16, 19]);
  assert.deepStrictEqual(d.designs[0].photo_in, [[12, 14.4]], 'a malformed photo spot is dropped');
  assert.deepStrictEqual(d.designs[0].colors, [{ id: 17, name: 'Orange', hex: '#ff8800' }]);
  assert.strictEqual(d.designs[1].kind, 'apparel', 'an unknown kind is apparel');
  assert.strictEqual(d.designs[1].name.length, 120, 'a name is capped');
  assert.deepStrictEqual(Object.keys(d.names), ['graduation']);
  assert.strictEqual(d.class_year, null, 'no class year sent: none');
  const base = { ok: true, occasions: [], designs: [] };
  assert.strictEqual(KIT.cleanFeed({ ...base, class_year: 2027 }).class_year, 2027, 'the class year the designs show');
  for (const bad of ['2027', 1999, 2100, 2027.5]) assert.strictEqual(KIT.cleanFeed({ ...base, class_year: bad }).class_year, null, String(bad));
});

test('a design picture is only ever the designer\'s own or Cloudinary\'s', () => {
  const row = (image, id) => ({ id, name: 'x', image, occasion: 'graduation' });
  const d = KIT.cleanFeed({ ok: true, occasions: [], designs: [
    row('https://design.jtees.net/data/templates/a.png', 1),
    row('https://res.cloudinary.com/jtees/image/upload/a.png', 2),
    row('https://evil.example/a.png', 3),
    row('https://design.jtees.net.evil.example/a.png', 4),
    row('http://design.jtees.net/data/a.png', 5),
    row('https://user:pw@design.jtees.net/a.png', 6),
    row('https://design.jtees.net:8443/a.png', 7),
    row('//design.jtees.net/a.png', 8),
    row({ toString: () => 'https://design.jtees.net/a.png' }, 9),
  ] });
  assert.deepStrictEqual(d.designs.map((x) => x.id), [1, 2]);
});

test('the feed: a failure waits a minute even with no copy held, and visitors together share one fetch', async () => {
  let fetches = 0, reports = 0, ok = false, release;
  const gate = () => new Promise((r) => { release = r; });
  let waitFor = null;
  const get = KIT.feedCache({ hasKey: () => true, report: () => { reports++; },
    fetch: async () => { fetches++; if (waitFor) await waitFor;
      return ok ? { ok: true, json: async () => ({ ok: true, designs: [], occasions: [] }) } : { ok: false, status: 502 }; } });
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    assert.strictEqual(await get(), null, 'the designer down, nothing held');
    assert.strictEqual(await get(), null);
    assert.deepStrictEqual([fetches, reports], [1, 1], 'the second visit within the minute neither fetches nor reports');
    now += 61 * 1000; ok = true; waitFor = gate();
    const both = Promise.all([get(), get(), get()]);
    release(); const got = await both;
    assert.strictEqual(fetches, 2, 'three visitors at once: one fetch');
    assert.ok(got.every((d) => d && Array.isArray(d.designs)));
    waitFor = null;
    assert.strictEqual(await get(), got[0], 'then served from the copy');
    assert.strictEqual(fetches, 2);
  } finally { Date.now = realNow; }
});

test('occasion cards: the designer\'s occasions first, then the ones with questions', () => {
  const feed = { names: { team: 'Teams', graduation: 'Graduation' }, designs: [
    { occasion: 'graduation' }, { occasion: 'graduation' }, { occasion: 'team' }] };
  const o = KIT.occasions(feed);
  assert.deepStrictEqual(o.slice(0, 2).map((x) => [x.key, x.designs]), [['graduation', 2], ['team', 1]]);
  const wedding = o.find((x) => x.key === 'wedding');
  assert.ok(wedding && wedding.designs === 0 && wedding.name === 'Wedding', 'an occasion with no designs yet still has a card');
  assert.strictEqual(o.find((x) => x.key === 'team').questions, KIT.GENERAL);
  assert.ok(KIT.occasions(null).length >= 7, 'with the designer down the cards still show');
});

test('picks are checked: known products, once each, whole quantities, real sizes', () => {
  const bad = (raw, re) => assert.match(KIT.cleanPicks(raw, CATALOG).error, re);
  bad([], /at least one/);
  bad('x', /at least one/);
  bad([{ key: 'rocket', qty: 1 }], /not in the toolkit/);
  bad([{ key: 'constructor', qty: 1 }], /not in the toolkit/);
  bad([{ key: 'tee', qty: 1 }, { key: 'tee', qty: 2 }], /picked twice/);
  bad([{ key: 'tee', qty: 0 }], /1 to 500/);
  bad([{ key: 'tee', qty: 2.5 }], /1 to 500/);
  bad([{ key: 'tee', qty: 501 }], /1 to 500/);
  bad([{ key: 'tee', sizes: { XXXXL: 1 } }], /do not come in size/);
  bad([{ key: 'tee', sizes: { S: -1 } }], /whole numbers/);
  bad([{ key: 'tee', qty: '5' }], /1 to 500/);
  bad([{ key: 'tee', qty: true }], /1 to 500/);
  bad([{ key: 'tee', qty: [3] }], /1 to 500/);
  bad([{ key: 'tee', sizes: { S: '2' } }], /whole numbers/);
  bad(Array.from({ length: 13 }, (_, i) => ({ key: 'tee', qty: i + 1 })), /up to 12/);
  assert.deepStrictEqual(KIT.cleanPicks([{ key: 'tee', qty: 99, sizes: { S: 2, M: 0, '2XL': 1 } }], CATALOG).picks,
    [{ key: 'tee', qty: 3, sizes: { S: 2, '2XL': 1 } }], 'given sizes ARE the quantity');
  assert.deepStrictEqual(KIT.cleanPicks([{ key: 'stole', qty: 2, sizes: { S: 1 } }], CATALOG).picks,
    [{ key: 'stole', qty: 2, sizes: null }], 'a product with no sizes ignores them');
});

test('a kit costs what the quote form charges, with one setup fee', () => {
  const r = KIT.priceKit(picks([{ key: 'stole', qty: 2 }, { key: 'tee', sizes: { S: 4, '2XL': 1 } }]), env());
  assert.ok(r.complete);
  assert.strictEqual(line(r, 'stole').total, 90, '2 stoles at $45, as the quote form prices them');
  const tee = W.priceLine({ product: CATALOG.products[1], method: CATALOG.methods[1], qty: 5, addons: [], blankTiers: [],
    sizeMix: { S: 4, '2XL': 1 }, prints: [{ loc: 'front', method: CATALOG.methods[1], colours: '' }] });
  assert.strictEqual(line(r, 'tee').total, tee.lineTotal, 'the tee line is priceLine with its sizes');
  assert.ok(tee.sizeUpcharge === 2, 'the 2XL upcharge is in it');
  assert.strictEqual(line(r, 'design').total, 30, 'one $30 setup fee');
  assert.strictEqual(r.lines.filter((l) => l.key === 'design').length, 1);
  assert.strictEqual(r.saving, 0, 'two products: no kit price');
  assert.strictEqual(r.total, r.subtotal);
  assert.strictEqual(r.subtotal, Math.round((90 + tee.lineTotal + 30) * 100) / 100);
});

test('3 or more products: 10% off the items, never off the setup fee or delivery', () => {
  const r = KIT.priceKit(picks([{ key: 'stole', qty: 1 }, { key: 'big_head', qty: 1 }, { key: 'buttons', qty: 10 }]), env());
  assert.ok(r.complete);
  const items = 45 + (30 + 10 - 10) + 10 * 5.5;   // the big head line carries $10 delivery
  assert.strictEqual(line(r, 'big_head').fees, 10);
  const expected = Math.floor(r.subtotal - items * 0.10 + 1e-9);
  assert.strictEqual(r.total, expected, 'items less 10%, fees passed on, rounded down to the dollar');
  assert.ok(r.saving >= items * 0.10 - 1e-9, 'the saving is never under 10% of the items');
  assert.match(r.note, /^Kit price: 10% off the items/);
});

test('sizes on a product the catalogue cannot price: no blame on the size, the kit names it unpriced', () => {
  const cat = { ...CATALOG, methods: CATALOG.methods.filter((m) => m.title !== 'DTF Printing') };
  const r = KIT.cleanPicks([{ key: 'tee', sizes: { S: 2, '2XL': 1 } }], cat);
  assert.ok(!r.error, r.error);
  assert.deepStrictEqual(r.picks, [{ key: 'tee', qty: 3, sizes: null }], 'the sizes count the pieces');
  const k = KIT.priceKit(r.picks, env({ catalog: cat }));
  assert.strictEqual(k.complete, false);
  assert.match(line(k, 'tee').why, /DTF Printing/);
});

test('favors carry their own design: a favors-only kit has no setup fee', () => {
  const r = KIT.priceKit(picks([{ key: 'photo_magnets', qty: 1 }]), env());
  assert.ok(!r.lines.some((l) => l.key === 'design'));
});

test('an item the quote form cannot price leaves the kit with no price, never $0', () => {
  const r = KIT.priceKit(picks([{ key: 'tumbler', qty: 2 }, { key: 'stole', qty: 1 }]), env());
  assert.strictEqual(r.complete, false);
  assert.strictEqual(r.total, null);
  assert.strictEqual(r.subtotal, null);
  assert.ok(line(r, 'tumbler').why, 'the item is named with the reason');
  const noFee = KIT.priceKit(picks([{ key: 'stole', qty: 1 }]), env({ design: null }));
  assert.strictEqual(noFee.complete, false, 'no setup fee to charge: no price');
});

const stoleButtons = (pct) => [{ id: 'p', name: 'Stole + Buttons', pct,
  items: [{ product: 539, method: null, qty: 1 }, { product: 600, method: 8, qty: 10 }] }];
const threePicks = () => picks([{ key: 'stole', qty: 1 }, { key: 'buttons', qty: 10 }, { key: 'big_head', qty: 1 }]);

test('one of the owner\'s packages wins when the picks hold it and it saves more', () => {
  const r = KIT.priceKit(threePicks(), env({ deals: stoleButtons(15) }));
  assert.match(r.note, /^Package price: Stole \+ Buttons/);
  const value = 45 + 55;
  assert.strictEqual(r.saving, Math.round((value - Math.floor(value * 0.85 + 1e-9)) * 100) / 100);
  assert.strictEqual(r.total, Math.round((r.subtotal - r.saving) * 100) / 100);
});

test('the kit\'s 10% wins over a package that saves less: one more product never raises the price', () => {
  /* A 10% package on two of the items saves $10; 10% off all three items
     ($45 + $55 + $30, the $10 delivery left out) saves $13. */
  const kit = KIT.priceKit(threePicks(), env({ deals: stoleButtons(10) }));
  assert.match(kit.note, /^Kit price: 10% off the items/);
  assert.strictEqual(kit.saving, 13);
  const two = KIT.priceKit(picks([{ key: 'stole', qty: 1 }, { key: 'buttons', qty: 10 }]), env({ deals: stoleButtons(10) }));
  assert.match(two.note, /^Package price/, 'two products: the package is the only saving');
  assert.ok(kit.saving > two.saving);
});

test('"from" prices are the lowest each-price, before once-an-order charges', () => {
  const f = KIT.fromPrices(env());
  assert.strictEqual(f.stole, 45);
  assert.strictEqual(f.buttons, 5.5, 'the cheapest band reached at 1-100');
  assert.strictEqual(f.big_head, 25, 'the $10 delivery is not hidden in the each-price');
  assert.strictEqual(f.tumbler, null, 'not priceable yet: no "from" price');
  assert.strictEqual(KIT.fromPrices(env()), f, 'worked out once a catalogue');
});

test('every toolkit product is a package item the quote form knows', () => {
  for (const p of KIT.PRODUCTS) assert.ok(GP.ITEMS[p.key], p.key);
  const pay = KIT.payload(null, env());
  assert.deepStrictEqual(pay.rules, { pct: KIT.KIT_PCT, min: KIT.KIT_MIN_PRODUCTS, maxQty: GP.MAX_QTY, setup: 30 },
    'the page words the kit rules from the numbers that price it');
  assert.ok(pay.products.find((p) => p.key === 'tee').sizeList.some((s) => s.size === '2XL' && s.upcharge === 2));
  assert.deepStrictEqual(pay.designs, []);
});

test('the page: the site\'s own menu and footer, the right data for each, no popup, no raw HTML from data', () => {
  const PAGE = require('../tools/lib/kit-page');
  const staff = PAGE.pageHtml(true), pub = PAGE.pageHtml(false);
  for (const h of [staff, pub]) {
    assert.match(h, /<!-- site-header:start/);
    assert.match(h, /<footer class="jtf"/);
    assert.match(h, /\/assets\/js\/kit\.js\?v=[0-9a-f]{8}" defer/);
    assert.doesNotMatch(h, /texts-popup/, 'no "join our texts" popup over a kit half built');
  }
  assert.match(staff, /data-api="\/admin\/api\/kit"/);
  assert.match(staff, /name="robots" content="noindex, nofollow"/);
  assert.match(staff, /Staff preview: customers cannot open the kit builder yet\./, 'the banner follows KIT_ON');
  assert.match(pub, /data-api="\/api\/kit"/);
  assert.doesNotMatch(pub, /noindex|Staff preview/);
  for (const h of [staff, pub]) {
    assert.match(h, /<link rel="stylesheet" href="\/assets\/css\/site-nav\.css\?v=[0-9a-f]+" \/>/, 'the menu is styled');
    assert.match(h, /<script src="\/assets\/js\/site-nav\.js" defer><\/script>/, 'the phone menu opens');
    assert.doesNotMatch(h, /\$30|10% off|3 or more/, 'the kit rules are worded from the server\'s numbers, never typed into the page');
  }
  /* The browser script writes what the server sends as text only. */
  const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8');
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  assert.match(js, /IMG = \/\^https:\\\/\\\/\(design\\\.jtees\\\.net\|res\\\.cloudinary\\\.com\)/, 'pictures only from the two hosts the server allows');
  assert.doesNotMatch(js, /\.total\s*[+\-*]=|reduce\(/, 'the page never adds up money itself: the server prices the kit');
});
