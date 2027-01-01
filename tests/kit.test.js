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
const COMMISSION = { code: 'design_commission', label: 'Design — commission', kind: 'once', rate: 60 };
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
const env = (extra = {}) => ({ catalog: CATALOG, priceLine: W.priceLine, addonsFor, blankTiers: [], design: DESIGN, commission: COMMISSION,
  deals: [], isCut: (m) => /^big head cutout/i.test(String(m.title || '')), ...extra });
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
  const at = SERVER.indexOf("'/admin/api/kit', '/api/ask'], (err");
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
  assert.deepStrictEqual(KIT.questionsFor('graduation').map((q) => q.key), ['name', 'school', 'mascot', 'colors', 'year', 'event_date', 'need_by']);
  /* The school mascot, uploaded and required (owner, 2026-12-14), on every school occasion. */
  for (const o of ['graduation', 'prom', 'senior-night']) {
    const m = KIT.questionsFor(o).find((q) => q.key === 'mascot');
    assert.ok(m && m.type === 'file' && m.required === true, o);
  }
  for (const o of ['wedding', 'birthday', 'family-reunion', 'memorial', 'team']) assert.ok(!KIT.questionsFor(o).some((q) => q.key === 'mascot'), o);
  assert.strictEqual(KIT.questionsFor('wedding')[0].label, "Couple's names");
  assert.strictEqual(KIT.questionsFor('memorial')[1].key, 'dates');
  assert.strictEqual(KIT.questionsFor('quinceanera'), KIT.GENERAL);
  assert.strictEqual(KIT.questionsFor('toString'), KIT.GENERAL, 'an inherited name is not an occasion');
  for (const qs of [...Object.values(KIT.QUESTIONS), KIT.GENERAL]) {
    for (const q of qs) {
      assert.match(q.key, /^[a-z_]+$/);
      assert.ok((['text', 'date'].includes(q.type) && q.max > 0 && q.max <= 100) || (q.type === 'file' && q.max === 500), q.key);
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
  assert.deepStrictEqual(pay.rules, { pct: KIT.KIT_PCT, min: KIT.KIT_MIN_PRODUCTS, maxQty: GP.MAX_QTY, maxPhotos: KIT.MAX_PHOTOS, setup: 30, custom: 60 },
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

/* ── Step 4: the order ── */

test('"Design it for me" carries the $60 Commission; a picked design the $30 Setup fee', () => {
  const p = picks([{ key: 'stole', qty: 1 }]);
  const mine = KIT.priceKit(p, env(), { custom: true });
  const fee = line(mine, 'design');
  assert.deepStrictEqual([fee.total, fee.tier, fee.label], [60, 'design_commission', 'Design it for me']);
  assert.deepStrictEqual([line(KIT.priceKit(p, env()), 'design').total, line(KIT.priceKit(p, env()), 'design').tier], [30, 'design_setup']);
  assert.ok(!KIT.priceKit(picks([{ key: 'photo_magnets', qty: 1 }]), env(), { custom: true }).lines.some((l) => l.key === 'design'),
    'favors only: their design is in the set, whatever was picked');
});

test('order details are checked: contact, the occasion\'s own answers only, a design of that occasion', () => {
  const ok = (e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(e);
  assert.match(KIT.cleanContact({ name: 'Dana' }, ok).error, /name, phone and email/);
  assert.match(KIT.cleanContact({ name: 'Dana', phone: '123', email: 'd@x.com' }, ok).error, /10-digit/);
  assert.match(KIT.cleanContact({ name: 'Dana', phone: '3125550142', email: 'nope' }, ok).error, /valid email/);
  assert.match(KIT.cleanContact({ name: 'x'.repeat(121), phone: '3125550142', email: 'd@x.com' }, ok).error, /too long/);
  assert.deepStrictEqual(KIT.cleanContact({ name: ' Dana ', phone: '312-555-0142', email: 'D@X.com' }, ok),
    { name: 'Dana', phone: '312-555-0142', email: 'd@x.com' });

  const grad = KIT.occasions(null).find((o) => o.key === 'graduation');
  const M = { mascot: MASCOT };
  const a = KIT.cleanAnswers({ ...M, name: ' Jordan ', school: 's'.repeat(300), toString: 'x', __proto__: { polluted: 1 }, made_up: 'y', need_by: '2027-05-20' }, grad, 'jtees');
  assert.deepStrictEqual(a.answers, { name: 'Jordan', school: 's'.repeat(100), mascot: MASCOT, need_by: '2027-05-20' }, 'only the occasion\'s keys, capped');
  assert.match(KIT.cleanAnswers({ ...M, need_by: '2027-02-30' }, grad, 'jtees').error, /Need it by: please pick a date/);
  assert.match(KIT.cleanAnswers({ ...M, event_date: 'tomorrow' }, grad, 'jtees').error, /Event date/);
  assert.deepStrictEqual(KIT.cleanAnswers({ ...M, name: 5 }, grad, 'jtees').answers, M, 'a non-text answer is left out');
  /* The school mascot (owner, 2026-12-14): required, and only ever one of OUR uploads. */
  assert.match(KIT.cleanAnswers({ name: 'Jordan' }, grad, 'jtees').error, /Please upload your school mascot/);
  assert.match(KIT.cleanAnswers({ mascot: '  ' }, grad, 'jtees').error, /Please upload your school mascot/);
  for (const bad of ['https://evil.example/m.png', 'https://res.cloudinary.com/other/image/upload/v1/quote_photos/m.png',
    'https://res.cloudinary.com/jtees/image/upload/v1/elsewhere/m.png', 'https://res.cloudinary.com/jtees/image/upload/v1/quote_photos/m.exe',
    'javascript:alert(1)', MASCOT + '\nKit: 1 x free']) {
    assert.match(KIT.cleanAnswers({ mascot: bad }, grad, 'jtees').error, /School mascot: it did not upload properly/, bad);
  }
  assert.match(KIT.cleanAnswers(M, grad, '').error, /did not upload properly/, 'no Cloudinary set up: nothing passes');
  for (const ext of ['png', 'jpg', 'svg', 'pdf', 'ai', 'eps']) {
    const u = MASCOT.replace(/\.png$/, '.' + ext);
    assert.strictEqual(KIT.cleanAnswers({ mascot: u }, grad, 'jtees').answers.mascot, u, ext);
  }
  const wed = KIT.occasions(null).find((o) => o.key === 'wedding');
  assert.deepStrictEqual(KIT.cleanAnswers({ name: 'Ana and Luis', mascot: MASCOT }, wed, 'jtees').answers, { name: 'Ana and Luis' },
    'an occasion that does not ask for it neither needs nor keeps it');

  const feed = { designs: [{ id: 16, occasion: 'graduation', name: 'Sign' }, { id: 17, occasion: 'team', name: 'Team' }] };
  assert.strictEqual(KIT.cleanDesign('custom', feed, 'graduation').design, 'custom');
  assert.strictEqual(KIT.cleanDesign(16, feed, 'graduation').design.id, 16);
  assert.strictEqual(KIT.cleanDesign('16', feed, 'graduation').design.id, 16);
  assert.match(KIT.cleanDesign(17, feed, 'graduation').error, /Pick a design/, 'a design of another occasion is refused');
  assert.match(KIT.cleanDesign('16; drop', feed, 'graduation').error, /Pick a design/);
  assert.match(KIT.cleanDesign(null, feed, 'graduation').error, /Pick a design/);
});

test('the kit as the quote form posts it: each kind of item, sizes, the design fee on the first item that is not a favor', () => {
  const ps = picks([{ key: 'photo_magnets', qty: 1 }, { key: 'yard_sign', qty: 2 }, { key: 'big_head', qty: 1 },
    { key: 'stole', qty: 2 }, { key: 'tee', sizes: { S: 4, '2XL': 1 } }]);
  const CAT = { ...CATALOG, products: [...CATALOG.products, { id: 950, name: 'Yard Signs', price: 0 },
    { id: 701, name: require('../tools/lib/party-favors').FAVORS.photo_magnets.product, price: 0, supplier: 'shop', printing_ids: [801] }],
  methods: [...CATALOG.methods, method(801, require('../tools/lib/party-favors').FAVORS.photo_magnets.method, { 1000: '39.00' })] };
  const priced = KIT.priceKit(ps, env({ catalog: CAT }));
  const deps = { signProduct: (kind) => (kind === 'yard_sign' ? 950 : null), isCut: (m) => /^big head cutout/i.test(m.title) };
  const r = KIT.formFields(ps, priced, CAT, deps, { name: 'Dana' });
  assert.ok(!r.error, r.error);
  const f = r.fields;
  assert.strictEqual(f.name, 'Dana');
  assert.deepStrictEqual([f.product0, f.qty0, f.designtier0], ['701', '1', undefined], 'a favor set by its product alone, no design fee');
  assert.deepStrictEqual([f.product1, f.sgsize1, f.sgm1, f.sgup1, f.qty1, f.designtier1], ['950', '18x12', '4s', 'stake', '2', 'design_setup'],
    'a sign by its size and options, carrying the one design fee');
  assert.deepStrictEqual([f.product2, f.method2, f.designtier2], ['cut:7', '7', undefined], 'a cutout as the form picks it');
  assert.deepStrictEqual([f.product3, f.pr_on_front3], ['539', undefined], 'an all-in stole by its product');
  assert.deepStrictEqual([f.product4, f.pr_on_front4, f.pr_m_front4, f.sizemix4, f.qty4], ['12', '1', '5', '{"S":4,"2XL":1}', '5']);
  assert.strictEqual(Object.keys(f).filter((k) => /^designtier/.test(k)).length, 1, 'one design fee a kit');
  const custom = KIT.formFields(ps, KIT.priceKit(ps, env({ catalog: CAT }), { custom: true }), CAT, deps, {}).fields;
  assert.strictEqual(custom.designtier1, 'design_commission');
  assert.match(KIT.formFields(ps, priced, CAT, { ...deps, signProduct: () => null }, {}).error, /no yard sign product/);
});

/* A fake of everything placeOrder reaches in server.js, recording what it did. */
function orderRig(opts = {}) {
  const did = { sql: [], saved: [], emailed: [], shop: [], confirmed: [], reported: [], rushLines: null, photos: [], leads: null, meta: [] };
  const leads = [];
  const pool = { query: async (sql, args = []) => {
    did.sql.push(sql);
    if (/^\s*INSERT INTO submissions/.test(sql)) {
      if (leads.some((l) => l.key === args[5])) return { rows: [] };
      const id = 100 + leads.length; leads.push({ id, key: args[5], photo: args[4], description: args[3] }); return { rows: [{ id }] };
    }
    if (/FROM submissions WHERE dedupe_key = \$1/.test(sql)) return { rows: [] };
    if (/JOIN quotes q ON q.from_submission_id/.test(sql)) return { rows: opts.existing ? [{ code: opts.existing }] : [] };
    if (opts.failSql && opts.failSql.test(sql)) throw new Error('db down');
    if (/customer_photos/.test(sql)) did.photos.push(args);
    return { rows: [] };
  } };
  /* A transaction's client: the same log, so the order of statements shows. */
  pool.connect = async () => ({ query: pool.query, release: () => { did.sql.push('RELEASE'); } });
  const O = {
    pool, isValidEmail: (e) => /@/.test(e), reportError: async (k, e) => { did.reported.push([k, e.message]); },
    clientIp: () => '1.2.3.4', parseFirstTouch: () => null, parseSmsConsent: () => null, recordSmsConsent: async () => {},
    metaLead: (id, s) => { did.meta.push([id, s.email]); },
    saveQuote: async (fields) => { did.saved.push(fields); return opts.save ? opts.save(fields)
      : { ok: true, quote: { code: 'KIT123', status: 'sent', subtotal: opts.subtotal, discount_value: opts.discount, total: 300, ...opts.quote } }; },
    emailQuote: async (q) => { did.emailed.push(q.code); return { ok: true, to: 'd@x.com' }; },
    quoteSendRefusal: () => '', syncToBrevo: async () => {},
    notifyShop: async (s, o) => { did.shop.push([s.description, o]); }, confirmCustomer: async (s) => { did.confirmed.push(s.email); },
    leadLabel: () => ({ sale_type: 'shop', reason: null, rep_id: null }),
    rushCheck: (d, lines) => { did.rushLines = lines; return opts.rush || { pct: 0, tooSoon: false }; }, signProduct: () => 950, isCut: (m) => /^big head cutout/i.test(m.title),
    cloudName: () => 'jtees',
  };
  did.leads = leads;
  const feed = { designs: [{ id: 16, occasion: 'graduation', name: 'Grad Sign', image: 'https://design.jtees.net/data/a.png', kind: 'yard_sign' }], names: {} };
  const run = async (body, req = {}, opts) => {
    let out = null;
    const res = { status(c) { this.code = c; return this; }, json(b) { out = { code: this.code || 200, body: b }; return this; } };
    await KIT.placeOrder({ body, headers: {}, get: () => '', ...req }, res, { catalog: CATALOG, env: env() }, feed, O, opts);
    return out;
  };
  return { did, run, O };
}
const MASCOT = 'https://res.cloudinary.com/jtees/image/upload/v1765/quote_photos/mascot1.png';
const ORDER = { occasion: 'graduation', design: 16, name: 'Dana Reyes', phone: '3125550142', email: 'd@x.com',
  answers: { name: 'Jordan', mascot: MASCOT, need_by: '2027-05-20' }, picks: [{ key: 'stole', qty: 2 }, { key: 'buttons', qty: 10 }, { key: 'big_head', qty: 1 }] };

test('an order: the lead first, then the quote through the quote form\'s save, emailed, the page opens it', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving });
  const out = await rig.run(ORDER);
  assert.deepStrictEqual(out, { code: 200, body: { ok: true, url: '/q/KIT123', lead_event_id: 'quote-100' } });
  assert.ok(rig.did.sql.findIndex((q) => /INSERT INTO submissions/.test(q)) < rig.did.sql.length, 'the lead is saved');
  assert.match(rig.did.sql.find((q) => /INSERT INTO submissions/.test(q)), /ON CONFLICT \(dedupe_key\) WHERE dedupe_key IS NOT NULL DO NOTHING/,
    'the partial index\'s WHERE is repeated (AGENTS.md)');
  const f = rig.did.saved[0];
  assert.strictEqual(f.from_submission_id, '100', 'the quote answers the lead');
  assert.deepStrictEqual([f.discount_kind, f.discount_value, f.discount_note], ['amt', String(shown.saving), shown.note]);
  assert.deepStrictEqual([f.taxable, f.valid_days, f.rush_pct, f.needed_by], ['1', '14', '', '2027-05-20']);
  assert.match(f.notes, /Your Graduation kit with the design "Grad Sign"/);
  assert.ok(!Object.keys(f).some((k) => /^unit_price|^blank_price|^addon_/.test(k)), 'nothing priced is posted: the form prices every line');
  assert.deepStrictEqual(rig.did.emailed, ['KIT123']);
  assert.match(rig.did.shop[0][0], /Occasion kit: Graduation[\s\S]*Grad's name: Jordan[\s\S]*Quote KIT123 \(\$300\.00 with tax\) went to them automatically and was emailed/);
  assert.deepStrictEqual(rig.did.confirmed, [], 'their quote email is their confirmation');
});

test('a quote the form priced differently from the page is HELD for the owner, never shown', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal + 5, discount: shown.saving });
  const out = await rig.run(ORDER);
  assert.strictEqual(out.body.received, true);
  assert.ok(rig.did.sql.some((q) => /UPDATE quotes SET status = 'held'/.test(q)));
  assert.ok(rig.did.sql.some((q) => /INSERT INTO staff_approvals/.test(q)), 'on the owner\'s Approvals');
  const at = (re) => rig.did.sql.findIndex((q) => re.test(q));
  assert.ok(at(/^BEGIN$/) < at(/UPDATE quotes SET status = 'held'/) && at(/INSERT INTO staff_approvals/) < at(/^COMMIT$/) &&
    at(/^COMMIT$/) < at(/^RELEASE$/), 'held and on Approvals in one transaction (code review)');
  assert.deepStrictEqual(rig.did.emailed, [], 'nothing emailed');
  assert.ok(rig.did.reported.some(([k]) => k === 'kit-price-mismatch'));
  assert.match(rig.did.shop[0][0], /is HELD for you/);
  assert.deepStrictEqual(rig.did.confirmed, ['d@x.com'], 'they are told we have it');
});

test('a quote with anything added before tax the kit never showed (rush, delivery, postage) is held too (code review)', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  for (const extra of [{ rush_pct: 10 }, { delivery_fee: 15 }, { shipping_fee: 9.5 }]) {
    const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving, quote: extra });
    const out = await rig.run(ORDER);
    assert.strictEqual(out.body.received, true, JSON.stringify(extra));
    assert.deepStrictEqual(rig.did.emailed, [], JSON.stringify(extra));
    assert.match(rig.did.shop[0][0], /HELD for you: .*rush or delivery/, JSON.stringify(extra));
  }
});

test('a quote the save itself kept from the customer (held, draft, cancelled) is never opened or emailed (code review)', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  for (const extra of [{ status: 'held' }, { status: 'draft' }, { cancelled_at: new Date() }]) {
    const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving, quote: extra });
    const out = await rig.run(ORDER);
    assert.ok(out.body.received && !out.body.url, JSON.stringify(extra));
    assert.deepStrictEqual(rig.did.emailed, [], JSON.stringify(extra));
    assert.ok(!rig.did.sql.some((q) => /INSERT INTO staff_approvals/.test(q)), 'the save already put it on Approvals');
    assert.match(rig.did.shop[0][0], /HELD for you: the quote form saved it as/, JSON.stringify(extra));
  }
});

test('Approvals could not be written: the quote is still kept from the customer, and it is reported (code review)', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal + 5, discount: shown.saving, failSql: /INSERT INTO staff_approvals/ });
  const out = await rig.run(ORDER);
  assert.ok(out.body.received && !out.body.url);
  assert.ok(rig.did.sql.includes('ROLLBACK'), 'the half-done hold is undone');
  assert.ok(rig.did.sql.lastIndexOf('ROLLBACK') < rig.did.sql.map((q) => /UPDATE quotes SET status = 'held'/.test(q)).lastIndexOf(true),
    'then held again on its own');
  assert.ok(rig.did.reported.some(([k]) => k === 'kit-hold'));
  assert.match(rig.did.shop[0][0], /could not be put on Approvals/);
  assert.deepStrictEqual(rig.did.emailed, []);
});

test('saved, then a later step of the save failed: the quote stands and goes out, the failure is reported (code review)', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ save: () => ({ ok: true, warning: '500: Something went wrong',
    quote: { code: 'KIT123', status: 'sent', subtotal: shown.subtotal, discount_value: shown.saving, total: 300 } }) });
  const out = await rig.run(ORDER);
  assert.deepStrictEqual(out.body, { ok: true, url: '/q/KIT123', lead_event_id: 'quote-100' });
  assert.ok(rig.did.reported.some(([k, m]) => k === 'kit-quote' && /saved, then: 500/.test(m)));
  assert.match(SERVER, /if \(saved\) resolve\(status < 400 \? \{ ok: true, quote: saved \} : \{ ok: true, quote: saved, warning:/);
});

test('the rush check reads the kit the way the save does: decoration names, signs apart (code review)', async () => {
  const rig = orderRig();
  await rig.run(ORDER);
  const L = rig.did.rushLines;
  assert.strictEqual(L.length, 3);
  assert.ok(L.every((l) => l.product === true));
  assert.deepStrictEqual(L.map((l) => l.qty), [2, 10, 1]);
  assert.ok(L[2].titles.length === 1 && /cutout/i.test(L[2].titles[0]), 'the cutout keeps its method name, so it is not counted toward 50');
  const lines = KIT.rushLines([{ key: 'yard_sign', qty: 10 }], CATALOG, { isCut: () => false });
  assert.deepStrictEqual(lines, [{ product: true, qty: 10, titles: [], sign: 'yard_sign' }]);
  const R = require('../tools/lib/rush');
  assert.strictEqual(R.rushKind([{ product: true, qty: 2, titles: ['Embroidery'] }]), 'embroidery', 'a title the save reads as embroidery');
  assert.match(SERVER, /rushCheck: \(date, lines\) => RUSH\.rushFor\(businessDaysUntil\(date\), RUSH_TIERS, RUSH\.rushKind\(lines\), RUSH_RULE\)/);
});

test('a date that needs a rush, an unpriced item, a failed save: the lead only, no automatic quote', async () => {
  let rig = orderRig({ rush: { pct: 20, tooSoon: false } });
  let out = await rig.run(ORDER);
  assert.deepStrictEqual([out.body.received, out.body.message], [true, KIT.RECEIVED.date]);
  assert.deepStrictEqual(rig.did.saved, [], 'a rush is the owner\'s call');
  assert.match(rig.did.shop[0][0], /needs a rush: quote it by hand/);

  rig = orderRig();
  out = await rig.run({ ...ORDER, picks: [{ key: 'tumbler', qty: 2 }] });
  assert.deepStrictEqual([out.body.received, out.body.message], [true, KIT.RECEIVED.unpriced]);
  assert.deepStrictEqual(rig.did.saved, []);

  rig = orderRig({ save: () => ({ ok: false, status: 400, why: 'A sign size cannot be made' }) });
  out = await rig.run(ORDER);
  assert.strictEqual(out.body.received, true);
  assert.ok(rig.did.reported.some(([k, m]) => k === 'kit-quote' && /sign size/.test(m)));
  assert.match(rig.did.shop[0][0], /automatic quote failed/);
});

test('no human check: the lead is kept and flagged, nothing goes to the address typed', async () => {
  const rig = orderRig();
  const out = await rig.run(ORDER, { humanCheck: 'missing' });
  assert.strictEqual(out.body.received, true);
  assert.deepStrictEqual([rig.did.saved, rig.did.emailed, rig.did.confirmed], [[], [], []]);
  assert.deepStrictEqual(rig.did.shop[0][1], { unverified: true });
});

test('pressed twice: one lead, and the second press opens the first quote', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving, existing: 'KIT123' });
  await rig.run(ORDER);
  const again = await rig.run(ORDER);
  assert.deepStrictEqual(again.body, { ok: true, url: '/q/KIT123', duplicate: true });
  assert.strictEqual(rig.did.saved.length, 1, 'one quote');
  assert.strictEqual(rig.did.emailed.length, 1, 'one email');
});

test('bad orders are refused before anything is saved', async () => {
  for (const [body, re] of [
    [{ ...ORDER, occasion: 'toString' }, /what you are celebrating/],
    [{ ...ORDER, design: 99 }, /Pick a design/],
    [{ ...ORDER, email: '' }, /name, phone and email/],
    [{ ...ORDER, answers: { need_by: '2027-13-01' } }, /pick a date/],
    [{ ...ORDER, picks: [{ key: 'tee', qty: '5' }] }, /1 to 500/],
  ]) {
    const rig = orderRig();
    const out = await rig.run(body);
    assert.strictEqual(out.code, 400, JSON.stringify(body));
    assert.match(out.body.error, re);
    assert.deepStrictEqual(rig.did.sql, [], 'nothing saved');
  }
});

test('the order routes: public behind the off switch and the quote form\'s guards, the preview behind sign-in', () => {
  const routes = [];
  const app = { get: (p, ...h) => routes.push(['GET', p, h]), post: (p, ...h) => routes.push(['POST', p, h]) };
  const requireAdmin = () => {}, guard = [() => 'rate', () => 'bots', () => 'missing-ok', () => 'turnstile'];
  KIT.register(app, { requireAdmin, rateLimit: () => {}, getCatalog: async () => CATALOG, getFeed: async () => null, env: () => env(),
    order: { ...orderRig().O, guard } });
  const pub = routes.find((r) => r[1] === '/api/kit/order');
  assert.strictEqual(pub[2].length, 6, 'off switch, four guards, the order');
  let code = 0, passed = false;
  pub[2][0]({}, { status(c) { code = c; return this; }, json() {} }, () => { passed = true; });
  assert.ok(code === 404 && !passed, 'off: a 404 before any guard runs');
  assert.deepStrictEqual(pub[2].slice(1, 5), guard, 'the guards, in order');
  assert.strictEqual(routes.find((r) => r[1] === '/admin/api/kit/order')[2][0], requireAdmin);
  assert.match(SERVER, /guard: \[countFormFailures\('kit'\), kitTryRateLimit, kitOrderRateLimit, rejectBots, allowMissingTurnstile, verifyTurnstile\]/);
  assert.match(SERVER, /saveQuote: \(fields\) => saveQuoteInternally\(fields, KIT_ACTOR\)/);
  assert.match(SERVER, /requireAdmin, saveQuoteRoute\);/, 'the quote form still saves through the same named function');
  assert.match(SERVER, /if \(typeof req\.onQuoteSaved === 'function'\) req\.onQuoteSaved\(q\);/);
});

/* A kit is a lead for the ads, counted once (quote form's rule, server.js
   /submit): the server sends Meta's Lead under 'quote-<lead id>' and the page
   sends the pixel's with the same id. Never for a resend, an enquiry without
   the human check, or a staff order from the preview. */
test('a new kit is one Meta lead under the id the page is given; resends, unchecked and staff orders are none', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving });
  const first = await rig.run(ORDER);
  assert.strictEqual(first.body.lead_event_id, 'quote-100');
  assert.deepStrictEqual(rig.did.meta, [['quote-100', 'd@x.com']]);
  const again = await rig.run(ORDER);
  assert.strictEqual(again.body.lead_event_id, undefined, 'a resend is not a second lead');
  assert.strictEqual(rig.did.meta.length, 1);

  const handQuoted = orderRig({ rush: { pct: 25, tooSoon: false } });
  const out = await handQuoted.run(ORDER);
  assert.deepStrictEqual([out.body.received, out.body.lead_event_id], [true, 'quote-100'], 'quoted by hand is still a lead');

  const unchecked = orderRig({ subtotal: shown.subtotal, discount: shown.saving });
  const u = await unchecked.run(ORDER, { humanCheck: 'missing' });
  assert.ok(u.body.ok && u.body.lead_event_id === undefined && !unchecked.did.meta.length, 'no human check: no lead');

  const staff = orderRig({ subtotal: shown.subtotal, discount: shown.saving });
  const st = await staff.run(ORDER, {}, { staff: true });
  assert.ok(st.body.url && st.body.lead_event_id === undefined && !staff.did.meta.length, 'a staff order is no lead');
});

test('counting the lead failed: the customer still gets their quote, and it is reported (code review)', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving });
  rig.O.metaLead = () => { throw new Error('bad request object'); };
  const out = await rig.run(ORDER);
  assert.deepStrictEqual(out, { code: 200, body: { ok: true, url: '/q/KIT123', lead_event_id: 'quote-100' } });
  assert.deepStrictEqual(rig.did.emailed, ['KIT123']);
  assert.ok(rig.did.reported.some(([k, m]) => k === 'kit-meta-lead' && m === 'bad request object'));
});

test('the preview\'s orders are staff orders; the public route\'s are not', async () => {
  const routes = [];
  const app = { get: (p, ...h) => routes.push(['GET', p, h]), post: (p, ...h) => routes.push(['POST', p, h]) };
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving });
  KIT.register(app, { requireAdmin: () => {}, rateLimit: () => {}, getCatalog: async () => CATALOG,
    getFeed: async () => ({ designs: [{ id: 16, occasion: 'graduation', name: 'Grad Sign', image: 'https://design.jtees.net/data/a.png', kind: 'yard_sign' }], names: {} }),
    env: () => env(), order: { ...rig.O, guard: [] } });
  const handler = (p) => { const h = routes.find((r) => r[1] === p)[2]; return h[h.length - 1]; };
  const call = async (p, body) => {
    let out = null;
    const res = { set() {}, status(c) { this.code = c; return this; }, json(b) { out = { code: this.code || 200, body: b }; return this; } };
    await handler(p)({ body, headers: {}, get: () => '' }, res);
    return out;
  };
  const staff = await call('/admin/api/kit/order', ORDER);
  assert.ok(staff.body.ok && staff.body.lead_event_id === undefined && !rig.did.meta.length, JSON.stringify(staff));
  /* The public handler itself (its off switch and guards run before it). */
  const pub = await call('/api/kit/order', { ...ORDER, email: 'e@x.com' });
  assert.strictEqual(pub.body.lead_event_id, 'quote-101');
  assert.deepStrictEqual(rig.did.meta, [['quote-101', 'e@x.com']]);
  assert.match(SERVER, /metaLead: \(eventId, s, req\) => sendMetaLead\(eventId, s, req, 'kit'\)/);
});

/* ── Step 5: photos (owner, 2026-12-12: "Photo check: against EACH PRODUCT
   they pick ... same wording as designer") ── */

const PH = (id, ext = 'jpg', type = 'image') => `https://res.cloudinary.com/jtees/${type}/upload/v1765/quote_photos/${id}.${ext}`;

test('photos: only our own Cloudinary files in the quote-photos folder, each once, up to the limit', () => {
  assert.deepStrictEqual(KIT.cleanPhotos(undefined, 'jtees'), { photos: [] });
  assert.deepStrictEqual(KIT.cleanPhotos([{ url: PH('a1'), name: 'Grad<1>.jpg' }, { url: PH('a1'), name: 'again' }, { url: PH('b2', 'heic'), name: '' }], 'jtees'),
    { photos: [{ url: PH('a1'), name: 'Grad1.jpg' }, { url: PH('b2', 'heic'), name: '' }] }, 'kept once, the name made safe');
  for (const bad of [
    'https://res.cloudinary.com/someoneelse/image/upload/v1/quote_photos/a1.jpg',   // another account
    'https://res.cloudinary.com/jtees/image/upload/v1/review_photos/a1.jpg',         // another folder
    'http://res.cloudinary.com/jtees/image/upload/v1/quote_photos/a1.jpg',           // not https
    'https://evil.example/quote_photos/a1.jpg',
    'https://res.cloudinary.com/jtees/image/upload/v1/quote_photos/../a1.jpg',
    'https://res.cloudinary.com/jtees/image/upload/v1/quote_photos/a1.exe',
  ]) assert.match(KIT.cleanPhotos([{ url: bad }], 'jtees').error, /did not upload properly/, bad);
  assert.match(KIT.cleanPhotos('x', 'jtees').error, /did not come through/);
  assert.match(KIT.cleanPhotos([{ url: PH('a1') }], '').error, /did not upload properly/, 'no Cloudinary set up: nothing passes');
  const many = Array.from({ length: KIT.MAX_PHOTOS + 1 }, (_, i) => ({ url: PH('p' + i) }));
  assert.match(KIT.cleanPhotos(many, 'jtees').error, new RegExp(`up to ${KIT.MAX_PHOTOS} photos`));
});

test('every product carries the size a photo prints on it and the designer\'s sharpness target', () => {
  const p = KIT.payload({ designs: [], names: {} }, env());
  for (const x of p.products) {
    assert.ok(Array.isArray(x.photo_in) && x.photo_in.length === 2 && x.photo_in.every((n) => n > 0 && n <= 72), x.key);
    assert.strictEqual(x.dpi, /^banner_/.test(x.key) ? 100 : 150, x.key + ': banners 100, else 150 (php_connector jt_print_quality)');
  }
  const by = Object.fromEntries(p.products.map((x) => [x.key, x]));
  assert.deepStrictEqual(by.photo_magnets.photo_in, [4, 4], 'one magnet of the 12 x 8 sheet cut 3 x 2 (party-favors.js)');
  assert.deepStrictEqual(by.koozies.photo_in, [4, 3.75], 'a piece-by-piece favor is its print size');
  assert.deepStrictEqual(by.yard_sign_24.print_in, [24, 18], 'sized products give their face, to scale a design\'s photo spot');
  assert.strictEqual(p.rules.maxPhotos, KIT.MAX_PHOTOS);
});

test('the page checks photos in the designer\'s words, against each picked product', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8');
  assert.match(js, /' is about ' \+ Math\.round\(l\.dpi\) \+ ' DPI at the size it will print \(' \+/);
  assert.match(js, /We will enhance it automatically before printing\. For the sharpest result, upload a file at least /);
  assert.match(js, /Math\.min\(x\.w \/ spot\[0\], x\.h \/ spot\[1\]\)/, 'the blurrier side decides, as the designer');
  assert.match(js, /folder: 'quote_photos'/, 'signed into the quote page\'s folder, which the server checks');
  assert.doesNotMatch(js, /innerHTML/, 'photo names go in as text');
  const html = require('../tools/lib/kit-page').pageHtml(true);
  assert.match(html, /id="kit-photo-file" accept="\.jpg,\.jpeg,\.png,\.webp,\.heic,\.heif" multiple hidden/);
  for (const ext of ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']) {
    assert.ok(require('../tools/lib/quote-photos').EXTENSIONS.includes(ext), ext + ' is a type the quote keeps');
  }
});

test('an order with photos: the first on the lead, all listed, all on the quote as its artwork', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving });
  const photos = [{ url: PH('g1'), name: 'jordan.jpg' }, { url: PH('g2', 'heic'), name: 'family.heic' }];
  const out = await rig.run({ ...ORDER, photos });
  assert.deepStrictEqual(out.body, { ok: true, url: '/q/KIT123', lead_event_id: 'quote-100' });
  assert.strictEqual(rig.did.leads[0].photo, PH('g1'), 'the lead\'s own photo: the Leads page and the shop email show it');
  assert.match(rig.did.leads[0].description, /Photos \(2\):\njordan\.jpg: https:\/\/res\.cloudinary\.com\/jtees\/image\/upload\/v1765\/quote_photos\/g1\.jpg\nfamily\.heic: /);
  assert.strictEqual(rig.did.photos.length, 1, 'one statement for the lot');
  const [code, json, max] = rig.did.photos[0];
  assert.strictEqual(code, 'KIT123');
  /* The photos, then the school mascot under its question's name (owner, 2026-12-14): it never takes a photo's place under the limit (code review). */
  assert.deepStrictEqual(JSON.parse(json).map((p) => [p.url, p.name]), [...photos.map((p) => [p.url, p.name]), [MASCOT, 'School mascot']]);
  assert.match(rig.did.leads[0].description, new RegExp('\nSchool mascot: ' + MASCOT.replace(/[.]/g, '\\.') + '\n'), 'the lead names it too');
  assert.ok(!KIT.leadPhotos(rig.did.leads[0].description, 'jtees').some((p) => p.url === MASCOT), 'not in the photo list, so never run through the photo enhancer');
  assert.ok(JSON.parse(json).every((p) => !isNaN(Date.parse(p.at))), 'each with the time it came, like the quote page\'s');
  assert.strictEqual(max, require('../tools/lib/quote-photos').MAX_PHOTOS, 'never past the quote page\'s own limit');
  const sql = rig.did.sql.find((q) => /customer_photos/.test(q));
  assert.match(sql, /NOT COALESCE\(q\.customer_photos, '\[\]'::jsonb\) @> jsonb_build_array\(jsonb_build_object\('url', x\.p->>'url'\)\)/, 'a photo already there is not added twice');
  assert.ok(rig.did.sql.indexOf(sql) > rig.did.sql.findIndex((q) => /INSERT INTO submissions/.test(q)), 'after the lead and the quote');
});

test('photos could not be added to the quote: reported, the quote still goes out, the lead lists them', async () => {
  const shown = KIT.priceKit(picks(ORDER.picks), env());
  const rig = orderRig({ subtotal: shown.subtotal, discount: shown.saving, failSql: /customer_photos/ });
  const out = await rig.run({ ...ORDER, photos: [{ url: PH('g1'), name: 'jordan.jpg' }] });
  assert.deepStrictEqual(out.body, { ok: true, url: '/q/KIT123', lead_event_id: 'quote-100' });
  assert.ok(rig.did.reported.some(([k]) => k === 'kit-photos'));
  assert.deepStrictEqual(rig.did.emailed, ['KIT123']);
});

test('a kit quoted by hand keeps its photos on the lead; a bad photo is refused before anything is saved', async () => {
  const rig = orderRig({ rush: { pct: 25, tooSoon: false } });
  const out = await rig.run({ ...ORDER, photos: [{ url: PH('g1'), name: 'jordan.jpg' }] });
  assert.strictEqual(out.body.received, true);
  assert.strictEqual(rig.did.leads[0].photo, PH('g1'));
  assert.match(rig.did.leads[0].description, /Photos \(1\):\njordan\.jpg: /);
  assert.deepStrictEqual(rig.did.photos, [], 'no quote, nothing to add to');
  const bad = orderRig();
  const r = await bad.run({ ...ORDER, photos: [{ url: 'https://evil.example/x.jpg' }] });
  assert.strictEqual(r.code, 400);
  assert.match(r.body.error, /did not upload properly/);
  assert.deepStrictEqual(bad.did.sql, [], 'nothing saved');
});

test('the order passes the quote page\'s cloud name to the photo check', () => {
  assert.match(SERVER, /cloudName: \(\) => QPHOTOS\.cloudName\(\),/);
});

/* Code review of step 5 (2026-12-12). */

test('a kit lead\'s photos read back for a quote made by hand: the list the kit wrote, nothing typed (code review)', () => {
  const occ = KIT.occasions(null).find((o) => o.key === 'graduation');
  const forged = `x\nPhotos (1):\nevil: ${PH('stolen')}`;
  const ans = KIT.cleanAnswers({ name: forged, school: 'Lane', mascot: MASCOT }, occ, 'jtees').answers;
  assert.ok(!/\n/.test(ans.name), 'an answer is one line');
  const order = { occ, design: 'custom', answers: ans, picks: picks([{ key: 'stole', qty: 1 }]),
    priced: KIT.priceKit(picks([{ key: 'stole', qty: 1 }]), env()), photos: [{ url: PH('g1'), name: 'a: b.jpg' }, { url: PH('g2', 'png'), name: '' }] };
  const text = KIT.leadText(order);
  assert.deepStrictEqual(KIT.leadPhotos(text, 'jtees'), [{ url: PH('g1'), name: 'a: b.jpg' }, { url: PH('g2', 'png'), name: 'photo' }]);
  const none = KIT.leadText({ ...order, photos: [] });
  assert.deepStrictEqual(KIT.leadPhotos(none, 'jtees'), [], 'no list, nothing read, whatever the answers say');
  assert.deepStrictEqual(KIT.leadPhotos(`Kit\nPhotos (2):\nx: ${PH('g1')}\ny: https://res.cloudinary.com/other/image/upload/v1/quote_photos/z.jpg\nz: ${PH('g1')}\nw: https://res.cloudinary.com/jtees/image/upl`, 'jtees'),
    [{ url: PH('g1'), name: 'x' }], 'only our files, each once, a cut-off line skipped');
  assert.match(SERVER, /const kitPhotos = lead\.source === 'kit' \? KIT\.leadFiles\(lead\.description, cloud\) : \[\];/);
  assert.match(SERVER, /SELECT photo_url, phone, email, created_at, source, description FROM submissions WHERE id = \$1/);
  assert.match(SERVER, /\|\| \(lead && p\.url === lead\.photo_url\)\);/, 'the job page shows a kit\'s lead photo once');
});

test('a standee or a favor never takes a design\'s photo spot made at another size (code review)', () => {
  const by = Object.fromEntries(KIT.payload(null, env()).products.map((x) => [x.key, x]));
  for (const k of ['standee', 'photo_magnets', 'sticker_sheet', 'bottle_wraps', 'gable_boxes', 'koozies']) assert.strictEqual(by[k].design_spot, false, k);
  for (const k of ['tee', 'stole', 'yard_sign', 'yard_sign_24', 'big_head', 'banner_6x3', 'buttons']) assert.strictEqual(by[k].design_spot, true, k);
  assert.match(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8'), /p\.design_spot && d\.kind === p\.kind/);
});

test('the lead\'s own photo is the first an email can show, not a HEIC or a file (code review)', async () => {
  const rig = orderRig({ rush: { pct: 25, tooSoon: false } });
  await rig.run({ ...ORDER, photos: [{ url: PH('h1', 'heic'), name: 'a.heic' }, { url: PH('r1', 'jpg', 'raw'), name: 'big.jpg' }, { url: PH('j1'), name: 'b.jpg' }] });
  assert.strictEqual(rig.did.leads[0].photo, PH('j1'));
  const only = orderRig({ rush: { pct: 25, tooSoon: false } });
  await only.run({ ...ORDER, photos: [{ url: PH('h1', 'heic'), name: 'a.heic' }] });
  assert.strictEqual(only.did.leads[0].photo, PH('h1', 'heic'), 'none an email can show: still the first, as a link');
});

test('the page: settings fetched again after a failure, a failed photo stops the send, the upload timer cleared (code review)', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8');
  assert.match(js, /r\.ok \? r\.json\(\) : Promise\.reject\(new Error\('HTTP ' \+ r\.status\)\)/);
  assert.match(js, /x\.state === 'fail'; \}\)\) \{\s*say\('A photo in ' \+ stepName\(2\) \+ ' did not upload/);
  assert.match(js, /clearTimeout\(timer\)/);
});

/* Step 6: the paid kit's design job (owner rule 2026-11-06: every accepted,
   deposit-paid order goes to the designer) shows the design they chose and
   their answers, read back from the kit's lead. */
test('the design job reads the kit back: the design picked, the answers, never the price or the photos', () => {
  const feed = KIT.cleanFeed({ ok: true, occasions: [{ key: 'graduation', name: 'Grad\nuation' }], designs: [
    { id: 42, name: 'Bold (#9) <script>\nSign', image: 'https://design.jtees.net/data/s.png', occasion: 'graduation', kind: 'yard_sign' }] });
  assert.strictEqual(feed.designs[0].name, 'Bold (#9) <script> Sign', 'a line break in a designer name is a space');
  assert.strictEqual(feed.names.graduation, 'Grad uation');
  const occ = KIT.occasions(feed).find((o) => o.key === 'graduation');
  const ans = KIT.cleanAnswers({ name: 'Ana: "Lee"', school: 'Lane <Tech>', colors: 'Kit: red', mascot: MASCOT }, occ, 'jtees').answers;
  const pk = picks([{ key: 'stole', qty: 2 }]);
  const order = { occ, design: feed.designs[0], answers: ans, picks: pk, priced: KIT.priceKit(pk, env()),
    photos: [{ url: PH('g1'), name: 'me.jpg' }] };
  const b = KIT.kitBrief(KIT.leadText(order));
  assert.strictEqual(b.occasion, occ.name);
  assert.deepStrictEqual(b.design, { name: 'Bold (#9) <script> Sign', id: 42, image: 'https://design.jtees.net/data/s.png' });
  assert.deepStrictEqual(b.answers.map((a) => a.value), ['Ana: "Lee"', 'Lane <Tech>', MASCOT, 'Kit: red'], 'each answer, whatever it says');
  const html = KIT.briefHtml(b, (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  assert.ok(!/<script>|<Tech>/.test(html), 'everything escaped');
  assert.match(html, /ready-made design #42 in the designer/);
  assert.match(html, /<img src="https:\/\/design\.jtees\.net\/data\/s\.png"/);
  assert.ok(!/\$|quote_photos\/g1|me\.jpg/.test(html), 'no money, no photo list (the job has its own)');
  /* The mascot is an answer Ely needs: a link to the file, ours only. */
  assert.ok(html.includes(`School mascot:</span> <a href="${MASCOT}" target="_blank" rel="noopener">open the file</a>`), html);
  const odd = KIT.briefHtml({ ...b, answers: [{ label: 'School', value: 'https://evil.example/x.png' }] }, (v) => String(v).replace(/</g, '&lt;').replace(/"/g, '&quot;'));
  assert.ok(!/<a href="https:\/\/evil/.test(odd), 'any other address stays text');

  const custom = KIT.kitBrief(KIT.leadText({ ...order, design: 'custom' }));
  assert.strictEqual(custom.design, 'custom');
  assert.match(KIT.briefHtml(custom, String), /Design it for me\.<\/b> They picked no design/);
  assert.strictEqual(KIT.kitBrief('Need 20 shirts\nDesign: x (#1) y'), null, 'not a kit');
  assert.strictEqual(KIT.kitBrief(null), null);
  assert.strictEqual(KIT.kitBrief('Occasion kit: Prom\nDesign: x (#1) javascript:alert(1)').design.image, '', 'a picture only from our hosts');
  assert.strictEqual(KIT.briefHtml(null, String), '');
});

test('both job pages show the kit card, read from the kit\'s own lead', () => {
  assert.match(SERVER, /SELECT description FROM submissions WHERE id = \$1 AND source = 'kit'`, \[q\.from_submission_id\]/);
  assert.match(SERVER, /\$\{flash\(req\.query\)\}\n      \$\{kit\}\n      \$\{designSpecCard\(q, catalog\)\}/, 'the design job: first');
  assert.match(SERVER, /\$\{orderCard\}\n      \$\{kitCard\}/, 'the full job page: under the order');
});

test('the kit card survives an odd design line: a space in the picture, a long number, a line it cannot read (code review)', () => {
  const feed = KIT.cleanFeed({ ok: true, occasions: [], designs: [
    { id: 7, name: 'Spaced', image: 'https://design.jtees.net/data/my sign.png', occasion: 'graduation' },
    { id: 1234567890, name: 'Too long', image: 'https://design.jtees.net/data/x.png', occasion: 'graduation' }] });
  assert.deepStrictEqual(feed.designs.map((d) => [d.id, d.image]), [[7, 'https://design.jtees.net/data/my%20sign.png']],
    'the picture as the browser sends it; an id the order cannot take is left out');
  const b = KIT.kitBrief('Occasion kit: Prom\nDesign: Old (#5) https://design.jtees.net/data/my sign.png\nName: Ana');
  assert.deepStrictEqual(b.design, { name: 'Old', id: 5, image: 'https://design.jtees.net/data/my%20sign.png' });
  const lost = KIT.kitBrief('Occasion kit: Prom\nDesign: ???\nName: Ana\nKit: 1 x Stole\nKit price shown: $45.00 before tax');
  assert.strictEqual(lost.design, null);
  assert.deepStrictEqual(lost.answers, [{ label: 'Name', value: 'Ana' }], 'the answers still, never the kit or its price');
  const html = KIT.briefHtml(lost, String);
  assert.match(html, /could not be read here/);
  assert.ok(!/<img|\$/.test(html));
  const memorial = KIT.kitBrief('Occasion kit: Memorial\nDesign: Design it for me (we make it with them)\nBorn and passed (e.g. 1950 - 2026): 1950 - 2026\nNote: x: y');
  assert.deepStrictEqual(memorial.answers, [{ label: 'Born and passed (e.g. 1950 - 2026)', value: '1950 - 2026' }, { label: 'Note', value: 'x: y' }],
    'our own labels read whole, anything else split at the first ": "');
});

/* ── The design on each product (plan step 5, owner 2026-12-13) ── */

test('kit cards: each product the designer has a photo and print box for carries it, found as the quote form prices it', async () => {
  const SPOTS = require('../tools/lib/spots');
  const sp = (id, name) => ({ id, name, shelf: 'apparel', photo: `https://res.cloudinary.com/x/p${id}.webp`, bg: null, box: { x: 10, y: 20, w: 30, h: 40 }, price_label: '' });
  const spots = SPOTS.cleanSpots({ ok: true, spots: [sp(12, 'Gildan 5000'), sp(21, 'Gildan 18500'), sp(539, 'Custom Graduation Stole'),
    sp(188, 'Big Head Cutouts'), sp(900, 'White Skinny Sublimation Tumbler with Straw — 18.5 oz')] });
  const by = Object.fromEntries(KIT.payload(null, env(), spots).products.map((x) => [x.key, x]));
  assert.deepStrictEqual(by.tee.mockup, { photo: 'https://res.cloudinary.com/x/p12.webp', bg: null, box: { x: 10, y: 20, w: 30, h: 40 } });
  assert.strictEqual(by.hoodie.mockup.photo, 'https://res.cloudinary.com/x/p21.webp');
  assert.strictEqual(by.stole.mockup.photo, 'https://res.cloudinary.com/x/p539.webp');
  assert.strictEqual(by.big_head.mockup.photo, 'https://res.cloudinary.com/x/p188.webp');
  assert.strictEqual(by.tumbler.mockup.photo, 'https://res.cloudinary.com/x/p900.webp', 'by its exact name');
  for (const k of ['yard_sign', 'banner_4x2', 'buttons', 'koozies', 'standee']) assert.strictEqual(by[k].mockup, null, k + ': no photo, no picture');
  assert.ok(KIT.payload(null, env(), null).products.every((p) => p.mockup === null), 'the designer down: the cards come without pictures');
  /* The route: the spots are read, and never hold the cards up for long. */
  const routes = [];
  const app = { get: (p, ...h) => routes.push([p, h]), post() {} };
  KIT.register(app, { requireAdmin: () => {}, rateLimit: () => {}, getCatalog: async () => CATALOG, getFeed: async () => null,
    getSpots: async () => spots, env: () => env() });
  let body = null;
  const show = routes.find((r) => r[0] === '/admin/api/kit')[1][1];
  await show({}, { set() { return this; }, status() { return this; }, json(b) { body = b; return this; } });
  assert.strictEqual(body.products.find((p) => p.key === 'tee').mockup.photo, 'https://res.cloudinary.com/x/p12.webp');
});

test('kit cards: the page lays the chosen design on the product, and "Design it for me" shows no picture', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8');
  assert.match(js, /var d = S\.design && S\.design !== 'custom' \? S\.design : null;/);
  assert.match(js, /IMG\.test\(d\.image\) && mockupOk\(p\.mockup\)/, 'both pictures from the two allowed hosts');
  assert.match(require('../tools/lib/kit-page').pageHtml(true), /\.kt-mock\{/);
});

/* ── Owner's review of the previews, 2026-12-14 ─────────────────────────── */

const CUT = require('../tools/lib/cutouts');
const BIGHEADS = {
  catalog: { ...CATALOG, methods: [...CATALOG.methods,
    method(71, 'Big Head Cutout — 24in, singles', { 1000: '40.00' }),
    method(72, `Big Head Cutout — 18in, ${CUT.packSizeFor(18)}-pack (full sheet)`, { 1000: '172.00' }),
    method(73, `Big Head Cutout — 24in, ${CUT.packSizeFor(24)}-pack (full sheet)`, { 1000: '156.00' }),
    method(74, `Big Head Cutout — 36in, ${CUT.packSizeFor(36)}-pack (full sheet)`, { 1000: '130.00' })] },
};

test('bigger big heads and the full-sheet packs: the price lists add-cutouts.js keeps, 24in two at the least', () => {
  /* The names add-cutouts.js gives its price lists: the singles typed out,
     each pack "<size>in, " + packSizeFor(size) + "-pack (full sheet)". */
  const add = fs.readFileSync(path.join(ROOT, 'tools', 'add-cutouts.js'), 'utf8');
  assert.ok(add.includes(`'${GP.ITEMS.big_head_24.method}'`));
  for (const n of [18, 24, 36]) {
    assert.ok(add.includes(`'Big Head Cutout — ${n}in, ' + packSizeFor(${n}) + '-pack (full sheet)'`), n);
    assert.strictEqual(GP.ITEMS[`big_head_${n}_pack`].method, `Big Head Cutout — ${n}in, ${CUT.packSizeFor(n)}-pack (full sheet)`);
  }
  for (const k of ['big_head_24', 'big_head_18_pack', 'big_head_24_pack', 'big_head_36_pack']) assert.ok(KIT.PRODUCTS.find((p) => p.key === k), k);
  assert.strictEqual(KIT.cleanPicks([{ key: 'big_head_24', qty: 1 }], BIGHEADS.catalog).error, 'Big head cutouts, 24 in: 2 or more.');
  assert.ok(!KIT.cleanPicks([{ key: 'big_head_24', qty: 2 }], BIGHEADS.catalog).error);
  const e = { ...env(), catalog: BIGHEADS.catalog };
  const r = KIT.priceKit(KIT.cleanPicks([{ key: 'big_head_24', qty: 2 }, { key: 'big_head_36_pack', qty: 1 }], BIGHEADS.catalog).picks, e);
  assert.strictEqual(line(r, 'big_head_24').total, 90, '2 x $40 and the order\'s one $10 delivery');
  assert.strictEqual(line(r, 'big_head_36_pack').total, 130, 'a pack is priced per pack, the delivery already taken');
  const pay = KIT.payload({ designs: [], names: {} }, e);
  const by = Object.fromEntries(pay.products.map((p) => [p.key, p]));
  assert.strictEqual(by.big_head_24.min, 2);
  assert.strictEqual(by.big_head_36_pack.unit, 'pack');
  assert.deepStrictEqual(by.big_head_36_pack.print_in, [33.83, 36], 'a design made at 18 in has its photo spot scaled up');
  /* The cut files read the pack's heads (cut-files.js). */
  const CF = require('../tools/lib/cut-files');
  assert.strictEqual(CF.cutOf([GP.ITEMS.big_head_24_pack.method], 2).pieces, 2 * CUT.packSizeFor(24));
});

test('each occasion offers its own products: weddings the elegant ones, schools never the drink favors', () => {
  const P = Object.fromEntries(KIT.PRODUCTS.map((p) => [p.key, p]));
  const things = (o) => KIT.productsFor(o).filter((k) => !P[k].favor);
  const wed = things('wedding');
  for (const k of ['welcome_foam_18', 'welcome_foam_20', 'welcome_acrylic_18', 'welcome_acrylic_24', 'welcome_poster_18', 'welcome_poster_24', 'photo_canvas_20']) assert.ok(wed.includes(k), k);
  for (const k of ['stole', 'big_head', 'paddle_fans', 'yard_sign', 'buttons']) assert.ok(!wed.includes(k), k);
  const grad = things('graduation');
  for (const k of ['stole', 'big_head', 'big_head_24', 'big_head_36_pack', 'yard_sign']) assert.ok(grad.includes(k), k);
  assert.ok(!grad.some((k) => /^welcome_/.test(k)), 'no wedding signs at a graduation');
  assert.ok(!things('quinceanera').some((k) => /^welcome_/.test(k)), 'any other occasion: everything but the wedding signs');
  for (const o of ['graduation', 'prom', 'senior-night', 'memorial']) {
    assert.ok(!KIT.productsFor(o).some((k) => /^(shot_glasses|mini_liquor|liquor_bottle|party_bucket)(_filled)?$/.test(k)), o);
  }
  for (const o of ['wedding', 'birthday', 'family-reunion']) assert.ok(KIT.productsFor(o).includes('mini_liquor'), o);
  assert.ok(!KIT.productsFor('quinceanera').includes('mini_liquor'), 'a 15th birthday');
  assert.deepStrictEqual(KIT.occasions(null).find((o) => o.key === 'wedding').products, KIT.productsFor('wedding'));
  assert.ok(!KIT.productsFor('toString').some((k) => /^welcome_/.test(k)), 'an inherited name is just another occasion');
});

test('every party favor is in the kit, printed and filled, named by its base set for the dropdown', () => {
  const PF = require('../tools/lib/party-favors');
  const favors = KIT.PRODUCTS.filter((p) => p.favor);
  assert.strictEqual(favors.length, 5 + PF.LIBRARY_KEYS.length, 'the five first sets and the whole library');
  for (const k of PF.LIBRARY_KEYS) {
    const p = favors.find((x) => x.key === k);
    assert.ok(p && GP.ITEMS[k], k);
    assert.strictEqual(p.filled, /_filled$/.test(k), k);
    assert.strictEqual(p.base, k.replace(/_filled$/, ''), k);
    assert.strictEqual(p.label, PF.FAVORS[k].product, k);
  }
  assert.ok(favors.some((p) => p.key === 'candy_bar') && favors.some((p) => p.key === 'candy_bar_filled'), 'both ways where it comes both ways');
  const pay = KIT.payload({ designs: [], names: {} }, env());
  const cb = pay.products.find((p) => p.key === 'candy_bar_filled');
  assert.deepStrictEqual([cb.base, cb.filled, typeof cb.blurb], ['candy_bar', true, 'string']);
  assert.strictEqual(pay.products.find((p) => p.key === 'tee').base, undefined, 'only favors carry a base');
});

test('packages a kit can start from: every item a kit product, priced as the kit prices those items, shown where the occasion offers them all', () => {
  const pay = KIT.payload({ designs: [], names: {} }, env());
  const blk = GP.block();
  assert.ok(pay.packages.length > 0 && pay.packages.length <= blk.list.length);
  const ids = new Set(pay.packages.map((p) => p.id));
  for (const pk of blk.list) {
    const usable = pk.items.every(([k]) => KIT.PRODUCTS.some((p) => p.key === k));
    assert.strictEqual(ids.has(String(pk.id)), usable, pk.id);
  }
  assert.ok(ids.has('whole-city-knows'), 'with the arch out (owner, 2026-12-21), a kit can start from Whole City KNOWS!!');
  const mine = pay.packages.find((p) => p.id === 'thats-my-grad');
  const r = KIT.priceKit(picks(mine.items.map(([key, qty]) => ({ key, qty }))), env());
  assert.strictEqual(mine.total, r.complete ? r.total : null, 'what the kit charges for exactly those items');
  const occ = (k) => pay.occasions.find((o) => o.key === k);
  assert.ok(occ('graduation').packages.includes('thats-my-grad'));
  assert.ok(!occ('wedding').packages.includes('thats-my-grad'), 'a stole is not in the wedding kit');
  assert.ok(occ('wedding').packages.includes('adult-cheers'));
  assert.ok(!occ('graduation').packages.includes('adult-cheers'), 'no drink favors at a graduation');
  for (const o of pay.occasions) for (const id of o.packages) {
    const pk = pay.packages.find((p) => p.id === id);
    assert.ok(pk.items.every(([k]) => o.products.includes(k)), `${o.key}: ${id}`);
  }
});

test('the school packages stay at the school occasions, even where every product is offered', () => {
  /* The live feed has a Christmas card (the designer's Christmas designs), an
     occasion with no product list of its own, so it offers every product. */
  const pay = KIT.payload({ designs: [{ id: 1, occasion: 'christmas', kind: 'apparel' }], names: {} }, env());
  const occ = (k) => pay.occasions.find((o) => o.key === k);
  const groups = new Set(GP.block().list.map((pk) => pk.group));
  for (const g of ['Family', 'Prom and senior night']) assert.ok(groups.has(g), `the page still names its "${g}" packages so`);
  const school = pay.packages.filter((pk) => pk.group === 'Family' || pk.group === 'Prom and senior night').map((pk) => pk.id);
  assert.ok(school.includes('thats-my-grad') && school.includes('senior-night') && school.includes('prom-send-off'));
  assert.ok(occ('christmas'), 'the feed\'s occasion has its card');
  for (const k of ['christmas', 'birthday', 'family-reunion', 'wedding', 'memorial']) {
    for (const id of school) assert.ok(!occ(k).packages.includes(id), `${k} does not offer ${id}`);
  }
  assert.ok(occ('christmas').packages.includes('snack-table') && occ('birthday').packages.includes('show-out'), 'the party packages stay');
  assert.ok(occ('graduation').packages.includes('thats-my-grad') && occ('graduation').packages.includes('senior-night'));
  assert.ok(occ('prom').packages.includes('prom-send-off') && occ('senior-night').packages.includes('senior-night'));
});

test('foam board welcome signs: 18 x 24 and 20 x 30, mounted in the shop, the order\'s one Signs365 delivery', () => {
  /* Owner, 2026-12-15: "Foam board okay. Make a 18x24 version and a 20x30
     version". A Rigid Signs line the quote form prices (quote-signs.js), so
     the kit and a hand-made quote agree. */
  assert.deepStrictEqual(GP.ITEMS.welcome_foam_18.spec, { size: '24x18', mat: 'foam_home' });
  assert.deepStrictEqual(GP.ITEMS.welcome_foam_20.spec, { size: '30x20', mat: 'foam_home' });
  const r = KIT.priceKit(picks([{ key: 'welcome_foam_18', qty: 2 }, { key: 'welcome_foam_20', qty: 1 }]), env());
  assert.ok(r.complete, JSON.stringify(r.lines));
  assert.strictEqual(line(r, 'welcome_foam_18').total, 78, '2 x $34 and the one $10 delivery');
  assert.strictEqual(line(r, 'welcome_foam_20').total, 44, 'the delivery already taken');
});

test('an order holds only what its occasion offers', async () => {
  const rig = orderRig({});
  const out = await rig.run({ ...ORDER, occasion: 'graduation', picks: [{ key: 'welcome_acrylic_18', qty: 1 }] });
  assert.deepStrictEqual(out, { code: 400, body: { error: 'Welcome sign, acrylic, 18 x 24 in is not in the Graduation kit.' } });
  assert.strictEqual(rig.did.sql.length, 0, 'nothing saved');
  const none = await rig.run({ ...ORDER, answers: { name: 'Jordan' } });
  assert.deepStrictEqual(none, { code: 400, body: { error: 'Please upload your school mascot.' } });
});

test('the page: the mascot upload, the favor dropdown, packages, minimums', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8');
  assert.match(js, /if \(q\.type === 'file'\) \{ box\.appendChild\(fileQuestion\(q\)\); return; \}/);
  assert.match(js, /if \(x\.state === 'ok'\) S\.answers\[q\.key\] = x\.url;/, 'the answer is the uploaded link, set only once it is up');
  assert.match(js, /if \(S\.files\[q\.key\] !== x\) return;/, 'a file picked again meanwhile wins');
  assert.match(js, /q\.required && !\(has\(S\.answers, q\.key\)/, 'the send waits for a required answer');
  assert.match(js, /return !p\.favor && has\(on, p\.key\);/, 'cards: the occasion\'s products, favors apart');
  assert.match(js, /sel\.id = 'kit-favor-pick';/);
  assert.match(js, /Filled: we add the treats/);
  assert.match(js, /function startPackage\(pk\)/);
  assert.match(js, /n\.min = String\(min\);/);
  assert.ok(!/innerHTML/.test(js), 'still no innerHTML');
});

test('a kit lead\'s files for a quote made by hand: the photos and the school mascot, never a link typed into another answer (code review)', () => {
  const occ = KIT.occasions(null).find((o) => o.key === 'graduation');
  const ans = KIT.cleanAnswers({ name: 'Jordan', school: `School mascot: ${PH('fake', 'png')}`, colors: PH('typed', 'png'), mascot: MASCOT }, occ, 'jtees').answers;
  const order = { occ, design: 'custom', answers: ans, picks: picks([{ key: 'stole', qty: 1 }]),
    priced: KIT.priceKit(picks([{ key: 'stole', qty: 1 }]), env()), photos: [{ url: PH('g1'), name: 'me.jpg' }] };
  const text = KIT.leadText(order);
  assert.deepStrictEqual(KIT.leadFiles(text, 'jtees'), [{ url: PH('g1'), name: 'me.jpg' }, { url: MASCOT, name: 'School mascot' }],
    'the photos, then the mascot; nothing typed into School or Colors');
  assert.deepStrictEqual(KIT.leadPhotos(text, 'jtees'), [{ url: PH('g1'), name: 'me.jpg' }], 'the enhancer\'s list never holds the mascot');
  assert.deepStrictEqual(KIT.leadFiles(text, 'other'), [], 'only our own cloud\'s files');
  const b = KIT.kitBrief(text);
  const html = KIT.briefHtml(b, (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'));
  assert.ok(html.includes(`School mascot:</span> <a href="${MASCOT}"`), 'the mascot is a link');
  assert.ok(!html.includes(`<a href="${PH('typed', 'png')}"`) && !html.includes(`<a href="${PH('fake', 'png')}"`), 'a link typed into another answer stays text');
});

test('a package list that could not be read is asked again, never kept (code review)', () => {
  const real = GP.block;
  const cat = { ...CATALOG };
  try {
    GP.block = () => { throw new Error('mid-write'); };
    assert.deepStrictEqual(KIT.kitPackages({ ...env(), catalog: cat }), []);
  } finally { GP.block = real; }
  assert.ok(KIT.kitPackages({ ...env(), catalog: cat }).length > 0, 'the next request reads it again');
});

test('the page says what another occasion\'s kit held that this one does not offer (code review)', () => {
  const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8');
  assert.match(js, /if \(p\) S\.dropped\.push\(p\.label\);/);
  assert.match(js, /'Not in the ' \+ S\.occ\.name \+ ' kit, so taken out: ' \+ S\.dropped\.join\(', '\) \+ '\.'/);
});

/* Owner, 2026-12-26: "a preview link to show ely and myra". */
test('helpers may open the kit preview and price a kit; only the owner sends one from it', () => {
  const STAFF = require('../tools/lib/staff');
  const helper = { kind: 'staff', perms: {} };
  for (const [m, p] of [['GET', '/admin/kit'], ['GET', '/admin/kit/page/:slug'], ['GET', '/admin/api/kit'], ['POST', '/admin/api/kit/price']]) {
    assert.ok(STAFF.mayUseRoute(helper, m, p), `${m} ${p} opens to a helper`);
  }
  assert.ok(!STAFF.mayUseRoute(helper, 'POST', '/admin/api/kit/order'), 'a helper cannot send a real order from the preview');
  assert.ok(STAFF.mayUseRoute({ kind: 'owner' }, 'POST', '/admin/api/kit/order'), 'the owner can');
  assert.match(require('../tools/lib/kit-page').pageHtml(true), /Helpers can build and price a kit here; only the owner can send one\./);
  /* Pressing send anyway: the preview says why, not "try again" (a 403 only means this on the staff routes). */
  const js = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'kit.js'), 'utf8');
  assert.match(js, /x\.status === 403 && \/\^\\\/admin\\\/\/\.test\(API\) \? 'Only the owner can send a kit from the staff preview\./);
});

/* ── Before launch (the audit of 2026-12-28) ─────────────────────────────── */

const COLORED = { ...CATALOG, products: CATALOG.products.map((p) => (p.id === 12
  ? { ...p, colours: [{ name: 'Black', value: '#000000' }, { name: 'Sport Grey', value: '#97999b' }] } : p)) };

test('a shirt carries its color to the lead and the quote form; a color it does not come in is refused', () => {
  const { picks } = KIT.cleanPicks([{ key: 'tee', sizes: { S: 4 }, color: 'Sport Grey' }, { key: 'stole', qty: 1, color: 'Pink' }], COLORED);
  assert.deepStrictEqual(picks.map((p) => p.color), ['Sport Grey', undefined], 'only a garment has a color of its own');
  assert.match(KIT.cleanPicks([{ key: 'tee', sizes: { S: 4 }, color: 'Plaid' }], COLORED).error, /do not come in that color/);
  assert.ok(KIT.cleanPicks([{ key: 'tee', sizes: { S: 4 } }], COLORED).picks, 'a price never needs the color');
  const priced = { complete: true, total: 10, saving: 0, lines: [{ key: 'design', ok: true, tier: 'design_setup' }] };
  const f = KIT.formFields(picks, priced, COLORED, { signProduct: () => 1, isCut: () => false }, {}).fields;
  assert.strictEqual(f.colour0, 'Sport Grey');
  assert.ok(!('colour1' in f));
  const occ = { name: 'Graduation', questions: [] };
  assert.match(KIT.leadText({ occ, design: 'custom', answers: {}, picks, priced }), /4 x T-shirts, Sport Grey \(4 S\)/);
});

test('an order without a color is sent back, and a try sent back is not one of the kits an hour', async () => {
  const run = async (body) => {
    let out = null, refunds = 0;
    const res = { status(c) { this.code = c; return this; }, json(b) { out = { code: this.code || 200, b }; return this; } };
    await KIT.placeOrder({ body, rateRefund: () => { refunds += 1; } }, res, { catalog: COLORED, env: {} }, null,
      { isValidEmail: () => true, cloudName: () => 'shop' }).catch((e) => { out = out || { code: 'went on', b: { error: e.message } }; });
    return { ...out, refunds };
  };
  const body = { occasion: 'birthday', design: 'custom', name: 'A', phone: '3125550100', email: 'a@b.co', answers: {}, picks: [{ key: 'tee', sizes: { S: 2 } }] };
  let r = await run(body);
  assert.deepStrictEqual([r.code, r.b.error, r.refunds], [400, 'Pick a color for your t-shirts.', 1]);
  r = await run({ ...body, phone: '12' });
  assert.deepStrictEqual([r.code, r.refunds], [400, 1]);
  r = await run({ ...body, answers: { need_by: '2020-01-01' } });
  assert.match(r.b.error, /that date has passed/);
  r = await run({ ...body, picks: [{ key: 'tee', sizes: { S: 2 }, color: 'Black' }] });
  assert.deepStrictEqual([r.code, r.refunds], ['went on', 0], 'a whole kit counts');
});

test('the hourly limit: a refund gives one try back, never more', () => {
  const lift = SERVER.slice(SERVER.indexOf('function makeRateLimit('), SERVER.indexOf('// ── Bot rejection middleware'));
  const make = vm.runInNewContext(`(clientIp, setInterval) => { ${lift}; return makeRateLimit; }`)(() => 'ip', () => ({ unref() {} }));
  const limit = make(2, 1000);
  const go = (refund) => { let ok = false; const req = {}; limit(req, { status() { return { json() {} }; } }, () => { ok = true; }); if (ok && refund) { req.rateRefund(); } return ok; };
  for (let i = 0; i < 9; i += 1) assert.ok(go(true), 'typos never lock a customer out');
  assert.deepStrictEqual([go(), go(), go(), go()], [true, true, false, false]);
});

test('drink sets only at the grown-up occasions named; an occasion the designer adds has none', () => {
  const drinks = (o) => KIT.productsFor(o).some((k) => /^(shot_glasses|mini_liquor|liquor_bottle|party_bucket)/.test(k));
  for (const o of ['church', 'team', 'graduation', 'kids-birthday', 'first-birthday', 'sweet-16', 'youth', 'baby-shower', 'memorial', 'made-up-next-year']) assert.strictEqual(drinks(o), false, o);
  for (const o of ['christmas', 'anniversary', 'wedding', 'birthday', 'family-reunion', 'retirement']) assert.strictEqual(drinks(o), true, o);
});

test('invitations never become an occasion of their own', () => {
  const d = (occasion, id) => ({ id, name: 'x', image: 'https://design.jtees.net/data/a.png', occasion, kind: 'apparel' });
  const feed = KIT.cleanFeed({ ok: true, complete: true, occasions: [], designs: [d('graduation', 1), d('graduation-invitations', 2)] });
  assert.deepStrictEqual(feed.designs.map((x) => x.occasion), ['graduation']);
});

test('a design links to the kit with it picked, each of its colors too, and nothing links while the kit is off', () => {
  const feed = KIT.cleanFeed({ ok: true, complete: true, occasions: [], designs: [
    { id: 7, name: 'Grad Crest', image: 'https://design.jtees.net/data/a.png', occasion: 'graduation', kind: 'apparel', colors: [{ id: 7, name: 'Navy' }, { id: 8, name: 'Pink' }] },
    { id: 9, name: 'Angel', image: 'https://design.jtees.net/data/b.png', occasion: 'memorial', kind: 'apparel' }] });
  assert.deepStrictEqual([...KIT.kitLinks(feed, true)], [[7, '/kit?o=graduation&d=7'], [8, '/kit?o=graduation&d=8'], [9, '/kit?o=memorial&d=9']]);
  assert.strictEqual(KIT.kitLinks(feed, false).size, 0);
  assert.strictEqual(KIT.kitLinks(null, true).size, 0);
  const pink = KIT.cleanDesign(8, feed, 'graduation').design;
  assert.deepStrictEqual([pink.id, pink.name], [8, 'Grad Crest, Pink'], 'the order names the color they came for');
  assert.strictEqual(KIT.cleanDesign(7, feed, 'graduation').design.name, 'Grad Crest');
  assert.ok(KIT.cleanDesign(8, feed, 'memorial').error && KIT.cleanDesign(99, feed, 'graduation').error);
  assert.match(SERVER, /kitLinks: async \(\) => \(KIT\.KIT_ON \? /);
});

test('Kids birthday is its own occasion: the birthday products and party sets, never a drink set or a package with one', () => {
  const adult = new Set(KIT.PRODUCTS.filter((p) => p.adult).map((p) => p.key));
  assert.ok(adult.size > 0);
  const occ = Object.fromEntries(KIT.payload({ designs: [], names: {} }, env()).occasions.map((o) => [o.key, o]));
  const kids = occ['kids-birthday'], grown = occ.birthday;
  assert.strictEqual(kids.name, 'Kids birthday');
  assert.deepStrictEqual(kids.products, grown.products.filter((k) => !adult.has(k)));
  assert.ok(grown.products.some((k) => adult.has(k)) && kids.products.includes('candy_bar'));
  assert.ok(!kids.packages.includes('adult-cheers') && kids.packages.length > 0);
  assert.deepStrictEqual(kids.questions.map((x) => x.key), ['name', 'age', 'theme', 'event_date', 'colors', 'need_by']);
});

test('the kit cards get each design\'s small picture, and keep the full one without it', () => {
  const full = (n) => `https://design.jtees.net/data/library-previews/${n}.png`, small = 'https://design.jtees.net/data/thumbs/a-1.webp';
  const designs = [1, 2, 3, 4].map((id) => ({ id, image: full(id) }));
  const out = KIT.withThumbs(designs, new Map([[1, small], [2, full(2)], [3, 'https://evil.example/x.webp']]));
  assert.deepStrictEqual(out.map((d) => d.thumb), [small, undefined, undefined, undefined], 'only a real copy, only on our own hosts');
  assert.deepStrictEqual(out.map((d) => d.image), designs.map((d) => d.image));
  assert.strictEqual(KIT.withThumbs(designs, null), designs, 'library down or slow');
  assert.match(SERVER, /getThumbs: async \(\) => new Map\(\(await LIBRARY\.publicRead\(\)\)\.filter\(\(r\) => r\.kind !== 'clipart'\)/);
});
