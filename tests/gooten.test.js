'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../tools/lib/gooten');
const O = require('../tools/lib/gooten-orders');
const STAFF = require('../tools/lib/staff');

const ENV = { GOOTEN_RECIPE_ID: 'recipe', GOOTEN_PARTNER_BILLING_KEY: 'sec/ret+key=' };
const answer = (status, json) => async () => ({ status, ok: status < 300, json: async () => { if (json === undefined) throw new Error('not json'); return json; } });
const submit = (fetcher) => G.client({ env: ENV, fetcher }).submit({ SourceId: 'x' });

test('a submit is made, refused or unclear, and unclear is never read as refused', async () => {
  assert.deepStrictEqual(await submit(answer(200, { Id: '115557-68eb0c64-bf4f' })), { id: '115557-68eb0c64-bf4f' });
  await assert.rejects(submit(answer(400, { HadError: true, Errors: [{ PropertyName: 'Items', ErrorMessage: 'bad SKU' }] })),
    (e) => e.kind === 'refused' && /bad SKU/.test(e.message));
  for (const f of [answer(500, { x: 1 }), answer(200, {}), answer(200, undefined), answer(429, {}), answer(408, {}), ...[500, 503, 408, 409, 425, 429].map((n) => answer(n, { HadError: true, Errors: [{ ErrorMessage: 'x' }] })), answer(502, undefined),
    async () => { throw Object.assign(new Error('https://api.print.io/?partnerBillingKey=sec'), { name: 'TimeoutError' }); },
    async () => { throw new Error('socket'); }]) {
    await assert.rejects(submit(f), (e) => e.kind === 'unknown' && !/sec/.test(e.message));
  }
});

test('"that SourceId exists" means the order is there: look, never send another', async () => {
  await assert.rejects(submit(answer(400, { HadError: true, Errors: [{ PropertyName: 'SourceId', ErrorMessage: 'already exists' }] })),
    (e) => e.kind === 'unknown');
});

test('the billing key is never in an error, plain or encoded, and never follows a redirect', async () => {
  const k = ENV.GOOTEN_PARTNER_BILLING_KEY;
  const msg = G.errorText({ Errors: [{ PropertyName: 'Payment', ErrorMessage: `bad ${k} and ${encodeURIComponent(k)}`, AttemptedValue: k }] }, k);
  assert.ok(!msg.includes('sec/ret') && !msg.includes('sec%2Fret'), msg);
  let opts, url;
  await G.client({ env: ENV, fetcher: async (u, o) => { url = u; opts = o; return { status: 200, json: async () => ({ Id: 'abcd-1' }) }; } }).submit({ IsInTestMode: true });
  assert.strictEqual(opts.redirect, 'error');
  assert.ok(url.startsWith('https://api.print.io/') && !url.includes('sec'), 'the order call carries the key in its body');
  assert.strictEqual(JSON.parse(opts.body).Payment.PartnerBillingKey, k);
});

test('off without both keys, and live only when the owner says exactly 1', async () => {
  assert.ok(G.configured(ENV));
  assert.ok(!G.configured({ GOOTEN_RECIPE_ID: 'x' }) && !G.configured({}));
  for (const v of [undefined, '', '0', 'true', 'yes']) assert.ok(!G.live({ GOOTEN_LIVE: v }), String(v));
  assert.ok(G.live({ GOOTEN_LIVE: '1' }));
  await assert.rejects(G.client({ env: {}, fetcher: () => assert.fail('called') }).price([], {}, 'standard'), /not set up/);
});

const art = [{ url: 'https://res.cloudinary.com/c/image/upload/job_art/a.png', label: 'A' }, { url: 'https://res.cloudinary.com/c/image/upload/job_art/b.jpg', label: 'B' }];
const A = art[0].url, B = art[1].url;
test('lines: a half-filled line is refused, never dropped; artwork is only ever one of the job’s own files', () => {
  const ok = G.parseLines({ sku: ['Mug11oz-White', ''], qty: ['3', ''], art: [A, ''], art2: [B, ''] }, art);
  assert.deepStrictEqual(ok.items, [{ sku: 'Mug11oz-White', qty: 3, images: [A, B], names: ['A', 'B'] }]);
  assert.deepStrictEqual(G.parseLines({ sku: 'Mug', qty: '1', art: A }, [{ url: 'x', label: 'new art on top' }, ...art]).items[0].images, [A], 'the picked file, however the list moved');
  assert.deepStrictEqual(G.parseLines({ sku: 'Mug11oz-White', qty: '1', art: B }, art).items[0].images, [art[1].url], 'one line posts plain strings');
  for (const bad of [{}, { sku: 'Mug', qty: '', art: A }, { sku: '', qty: '2', art: A }, { sku: 'Mug', qty: '2', art: '' },
    { sku: 'Mug', qty: '0', art: A }, { sku: 'Mug', qty: '501', art: A }, { sku: 'Mug', qty: '1.5', art: A }, { sku: 'Mug', qty: '-1', art: A },
    { sku: 'Mug', qty: '1', art: '0' }, { sku: 'Mug', qty: '1', art: 'https://evil.test/x.png' }, { sku: 'Mug', qty: '1', art: '__proto__' },
    { sku: '<script>', qty: '1', art: A }, { sku: 'Mug', qty: '1', art: A, art2: '9' },
    { sku: Array(21).fill('Mug'), qty: Array(21).fill('1'), art: Array(21).fill(A) }]) {
    assert.ok(G.parseLines(bad, art).error, JSON.stringify(bad));
  }
});

test('artwork choices are the shop’s own PNG and JPG files, final art first', () => {
  const got = G.artworkChoices({ artFiles: [{ url: 'ok/a.ai' }, { url: 'ok/b.PNG', name: 'B' }, { url: 'no/c.png' }],
    photos: [{ url: 'ok/d.jpg' }, { url: 'ok/b.PNG' }, null, 'ok/e.heic'], artOk: (u) => u.startsWith('ok/'), photoOk: (u) => u.startsWith('ok/') });
  assert.deepStrictEqual(got.map((g) => g.url), ['ok/b.PNG', 'ok/d.jpg']);
});

const row = { id: 7, quote_code: 'ABC234', ship_dest: 'customer', ship_type: 'standard', items: [{ sku: 'Mug', qty: 2, images: [art[0].url] }],
  ship_to: { name: 'Pat Q Doe', street1: '1 Main St', street2: '', city: 'Chicago', state: 'IL', zip: '60657' } };
const shop = { name: 'June’s Tees', street1: '3047 N Lincoln Ave', city: 'Chicago', state: 'IL', zip: '60657', phone: '(773) 900-4592', email: 'shop@example.com' };
test('the order carries one reference on every try, the uniqueness guard, and a test flag unless told live', () => {
  const p = G.orderPayload({ ...row, test: true }, { shop, phone: '+1 (312) 555-0100' });
  assert.strictEqual(p.SourceId, 'JT-ABC234-7');
  assert.strictEqual(p.IsPartnerSourceIdUnique, true);
  assert.strictEqual(p.IsInTestMode, true);
  assert.strictEqual(G.orderPayload(row, { shop }).IsInTestMode, true, 'a row that does not say is a test');
  assert.strictEqual(G.orderPayload({ ...row, test: false }, { shop }).IsInTestMode, false);
  assert.deepStrictEqual([p.ShipToAddress.FirstName, p.ShipToAddress.LastName, p.ShipToAddress.Phone], ['Pat', 'Q Doe', '3125550100']);
  assert.strictEqual(p.ShipToAddress.Email, shop.email, 'Gooten never gets the customer’s email');
  assert.strictEqual(G.orderPayload(row, { shop, phone: '' }).ShipToAddress.Phone, '7739004592');
  assert.strictEqual(G.orderPayload({ ...row, ship_dest: 'shop' }, { shop, phone: '3125550100' }).ShipToAddress.Phone, '7739004592', 'a parcel to the shop rings the shop');
  assert.deepStrictEqual(G.splitName('Cher'), { FirstName: 'Cher', LastName: 'Cher' });
});

test('a missing figure is never $0', () => {
  const p = (i, s) => ({ ItemsPrice: { Items: [{ SKU: 'A', PartnerPrice: i }] }, ShippingPrice: { ShippingTotal: s } });
  assert.deepStrictEqual(G.estimate(p({ Price: 10.1 }, { Price: 5.2 })), { items: 10.1, retail: null, shipping: 5.2, total: 15.3 });
  for (const bad of [null, {}, p(null, { Price: 1 }), p({ Price: 5 }, null), p({ Price: 0 }, { Price: 1 }), p({}, { Price: 1 }), p({ Price: 'x' }, { Price: 1 }), p({ Price: 10 }, { Price: null }), p({ Price: 10 }, { Price: '' }), p({ Price: 10 }, {})]) assert.strictEqual(G.estimate(bad), null);
  assert.strictEqual(G.estimate({ ItemsPrice: { Items: [] }, ShippingPrice: { ShippingTotal: { Price: 5 } } }), null, 'no lines: no cost');
});

test('the cost is what Gooten bills us (PartnerPrice), never its suggested retail (2026-12-21)', () => {
  const line = (SKU, partner, customer) => ({ SKU, PartnerPrice: { Price: partner }, CustomerPrice: { Price: customer } });
  /* As Gooten answered on 2026-12-23: 1 x FleeceBlanket_50x60 + 3 x FleeceBlanket_30x40, PartnerPrice a line total. */
  const two = { ItemsPrice: { Items: [line('FleeceBlanket_50x60', 33.9, 44.07), line('FleeceBlanket_30x40', 59.7, 73.71)], ItemsTotalPrice: { Price: 117.78 } },
    ShippingPrice: { ShippingTotal: { Price: 26.48 } } };
  assert.deepStrictEqual(G.estimate(two, ['FleeceBlanket_50x60', 'FleeceBlanket_30x40']), { items: 93.6, retail: 117.78, shipping: 26.48, total: 120.08 });
  assert.deepStrictEqual(G.estimate(two), G.estimate(two, ['FleeceBlanket_50x60', 'FleeceBlanket_30x40']), 'no SKUs given: not checked');
  assert.strictEqual(G.estimate(two, ['FleeceBlanket_50x60', 'FleeceBlanket_60x80']), null, 'a SKU asked for and missing from the answer would make the cost look lower');
  assert.ok(G.estimate(two, ['fleeceblanket_50x60']), 'SKUs compare without case');
  const oneMissing = { ...two, ItemsPrice: { ...two.ItemsPrice, Items: [line('FleeceBlanket_50x60', 33.9, 44.07), { SKU: 'FleeceBlanket_30x40', CustomerPrice: { Price: 73.71 } }] } };
  assert.strictEqual(G.estimate(oneMissing), null, 'a line without what Gooten bills us is no figure, never its retail and never left out');
  const onlyTotal = { ItemsPrice: { ItemsTotalPrice: { Price: 44.07 } }, ShippingPrice: { ShippingTotal: { Price: 13.49 } } };
  assert.strictEqual(G.estimate(onlyTotal), null, 'the retail total alone is never read as the cost');
  assert.strictEqual(G.billed({ Result: { Total: { Price: 20 } } }), 20);
  assert.strictEqual(G.billed({ Result: {} }), null);
});

test('where an order stands: every item, not just one; a status Gooten never documented is shown, not guessed', () => {
  const s = (...Items) => G.standing({ Items });
  assert.ok(!s({ Sku: 'a', Status: 'Shipped', TrackingNumber: '1Z' }, { Sku: 'b', Status: 'InProduction' }).shipped);
  const both = s({ Sku: 'a', Status: 'Shipped', Shipments: [{ TrackingNumber: '1Z', TrackingUrl: 'javascript:x' }, { TrackingNumber: '2Z', TrackingUrl: 'https://t.test/2Z' }] }, { Sku: 'b', Status: 'Delivered', TrackingNumber: '1Z' });
  assert.ok(both.shipped); assert.deepStrictEqual(both.tracking, ['1Z', '2Z']);
  assert.deepStrictEqual(both.items[0].parcels.map((p) => p.url), ['', 'https://t.test/2Z']);
  const label = s({ Status: 'Hold', TrackingNumber: '1Z' }, { Status: 'InProduction', Shipments: [{ TrackingNumber: 'A' }] });
  assert.ok(!label.shipped && label.problem, 'a printed label is not a shipped parcel, and hides no problem');
  assert.strictEqual(G.trackingLine(['a'.repeat(80), 'b'.repeat(80)]), 'a'.repeat(80), 'never half a number');
  assert.strictEqual(G.trackingLine(['1Z', '2Z']), '1Z, 2Z');
  for (const st of ['ImageIssue', 'AddressIssue', 'Hold', 'HoldByCIImageIssue', 'NeedsPersonalization', 'Payment Issue']) assert.ok(s({ Status: st }).problem, st);
  for (const st of ['New', 'InProduction', 'Wibble', '']) { assert.ok(!s({ Status: st }).problem, st); assert.ok(!s({ Status: st }).shipped, st); }
  assert.ok(s({ Status: 'Cancelled' }).cancelled && !s({ Status: 'Cancelled' }).shipped);
  const part = s({ Status: 'Cancelled' }, { Status: 'Shipped' });
  assert.ok(part.partCancelled && part.shipped && !part.cancelled);
  assert.ok(!G.standing({}).shipped && !G.standing({}).cancelled);
});

test('a lookup takes only the exact reference', () => {
  const r = { Orders: [{ SourceId: 'JT-ABC234-70', Id: 'aaaa-1' }, { SourceId: 'JT-ABC234-7', Id: 'bbbb-2' }] };
  assert.strictEqual(G.findBySource(r, 'JT-ABC234-7').Id, 'bbbb-2');
  assert.strictEqual(G.findBySource(r, 'JT-ABC234-9'), null);
  assert.strictEqual(G.findBySource(null, 'x'), null);
});

test('the catalog lists each product once, out of nested groups, without retired ones', () => {
  const list = G.catalogProducts({ 'product-catalog': [
    { name: 'Bestsellers', items: [{ type: 'product', product_id: 1, name: 'Mugs', cheapest_price: '$5' }] },
    { name: 'Drinkware', items: [{ type: 'category', name: 'Mugs & Cups', items: [{ type: 'product', product_id: 1, name: 'Mugs' }, { type: 'product', product_id: 2, name: 'Old', deprecated: true }] }] }] });
  assert.deepStrictEqual(list.map((p) => [p.id, p.cost, p.groups]), [[1, '$5', ['Mugs & Cups']]]);
});

test('only an accepted, paid, live job may go', () => {
  const q = { status: 'accepted', accepted_at: new Date(), paid_amount: '20.00' };
  assert.strictEqual(O.refusal(q), '');
  for (const bad of [null, { ...q, cancelled_at: new Date() }, { ...q, accepted_at: null }, { ...q, paid_amount: 0 }, { ...q, status: 'held' }, { ...q, delivered_at: new Date() }]) assert.ok(O.refusal(bad));
});

test('sending spends the owner’s money: its own toggle, off in every preset', () => {
  const helper = (perms) => ({ kind: 'staff', id: 1, perms });
  for (const r of ['prepare', 'send', 'discard', 'check']) {
    const p = `/admin/quote/:code/gooten/${r}`;
    assert.ok(!STAFF.mayUseRoute(helper({ 'production.stage': 'on', 'shipping.labels': 'on', 'quotes.view': 'on' }), 'POST', p), r);
    assert.ok(STAFF.mayUseRoute(helper({ 'gooten.send': 'on' }), 'POST', p), r);
  }
  for (const name of Object.keys(STAFF.PRESETS)) assert.strictEqual(STAFF.presetPerms(name)['gooten.send'].level, 'off', name);
});

test('an error report never carries a key from an outgoing call’s query', () => {
  const { scrubEvent } = require('../tools/lib/monitoring');
  const out = scrubEvent({ breadcrumbs: [
    { category: 'http', data: { url: 'https://api.print.io/x?partnerBillingKey=KEY', 'http.query': '?partnerBillingKey=KEY', 'http.method': 'GET', status_code: 200 } },
    { category: 'console', message: 'hello' }, null] });
  assert.ok(!JSON.stringify(out).includes('KEY'));
  assert.deepStrictEqual(out.breadcrumbs[0].data, { url: 'https://api.print.io/x', 'http.method': 'GET', status_code: 200 });
  assert.doesNotThrow(() => scrubEvent({}));
});

test('templates: asks Gooten for the SKU with the recipe, never the billing key', async () => {
  let seen = '';
  const fetcher = async (u) => { seen = u; return { status: 200, json: async () => ({ Options: [] }) }; };
  await G.client({ env: ENV, fetcher }).templates('Blanket-50x60');
  assert.match(seen, /^https:\/\/api\.print\.io\/api\/v\/5\/source\/api\/producttemplates\/\?/);
  assert.match(seen, /recipeid=recipe/);
  assert.match(seen, /sku=Blanket-50x60/);
  assert.doesNotMatch(seen, /sec|ret|partnerBillingKey/i);
});

test('templateOptions keeps boxes and https pictures, drops the rest', () => {
  const opts = G.templateOptions({ Options: [{ Name: 'Single', IsDefault: true, ImageUrl: 'https://cdn.example.com/p.png',
    Spaces: [{ Id: '1', Description: 'Front', FinalX1: 0, FinalY1: 0, FinalX2: 600, FinalY2: 750,
      Layers: [
        { Id: 'd', Type: 'Design', X1: 0, Y1: 0, X2: 600, Y2: 750, ZIndex: 0, BackgroundImageUrl: 'https://cdn.example.com/blank.png', OverlayImageUrl: 'javascript:alert(1)' },
        { Id: 'i', Type: 'Image', X1: 50, Y1: 60, X2: 550, Y2: 700, IncludeInPrint: true },
        { Id: 'bad', Type: 'Image', X1: 5, Y1: 5, X2: 1, Y2: 1 },
      ] }] }, 'junk'] });
  assert.strictEqual(opts.length, 1);
  const [sp] = opts[0].spaces;
  assert.deepStrictEqual(sp.final, { x1: 0, y1: 0, x2: 600, y2: 750 });
  assert.strictEqual(sp.layers[0].bg, 'https://cdn.example.com/blank.png');
  assert.strictEqual(sp.layers[0].overlay, '');
  assert.deepStrictEqual(sp.layers[1].box, { x1: 50, y1: 60, x2: 550, y2: 700 });
  assert.strictEqual(sp.layers[1].print, true);
  assert.strictEqual(sp.layers[2].box, null);
  assert.strictEqual(G.templateOptions(null), null);
  assert.strictEqual(G.templateOptions([]), null);
  assert.deepStrictEqual(G.templateOptions({ Options: [] }), []);
  const [o2] = G.templateOptions({ Options: [{ Spaces: [{ Layers: [{ X1: null, Y1: '', X2: 600, Y2: 750, ZIndex: true }] }] }] });
  assert.strictEqual(o2.spaces[0].layers[0].box, null);
  assert.strictEqual(o2.spaces[0].layers[0].z, null);
  assert.strictEqual(G.imageUrl('https://cdn.x.com:8443/a.png?v=1'), 'https://cdn.x.com:8443/a.png?v=1');
  assert.strictEqual(G.imageUrl('http://x.com/a.png'), '');
  assert.strictEqual(G.imageUrl('https://x.com/a".png'), '');
});

test('variant cost falls back to PriceInfo, and the export names fields without values', () => {
  const v = { ProductVariants: [{ Sku: 'A-1', PriceInfo: { Price: 12.5 }, Options: [] }, { Sku: 'A-2', PartnerPriceInfo: { Price: 3 }, PriceInfo: { Price: 9 } }] };
  assert.deepStrictEqual(G.variantRows(v).map((r) => r.cost), [12.5, 3]);
  assert.deepStrictEqual(G.variantFields(v), ['Sku', 'PriceInfo', 'Options']);
  assert.deepStrictEqual(G.variantFields(null), []);
});

test('Gooten page: JSON callers always get JSON, and a bad SKU says so', async () => {
  const routes = {};
  const app = { get: (p, ...h) => { routes['GET ' + p] = h[h.length - 1]; }, post: () => {} };
  const fetcher = async (u) => {
    if (String(u).includes('catalog.json')) return { status: 500, ok: false, json: async () => ({}) };
    if (String(u).includes('producttemplates')) return { status: 200, ok: true, json: async () => ({ Data: {} }) };
    return { status: 200, ok: true, json: async () => ({ ProductVariants: [{ Sku: 'A-1', PriceInfo: { Price: 4 } }] }) };
  };
  O.registerGooten(app, { pool: {}, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: String,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true, env: ENV, fetcher });
  const run = async (query) => {
    const out = {}; const res = { set() {}, status(c) { out.status = c; return res; }, json(j) { out.json = j; return res; }, send(b) { out.html = b; return res; } };
    await routes['GET /admin/gooten']({ query }, res); return out;
  };
  let r = await run({ product: '7', format: 'json' });
  assert.strictEqual(r.json.count, 1); assert.strictEqual(r.json.product, null); assert.strictEqual(r.json.variants[0].cost, 4);
  r = await run({ sku: 'A-1', format: 'json' });
  assert.strictEqual(r.status, 500); assert.ok(r.json.error);
  r = await run({ sku: 'x#', format: 'json' });
  assert.strictEqual(r.status, 400);
  r = await run({ sku: 'x#' });
  assert.strictEqual(r.status, 400); assert.match(r.html, /not a Gooten SKU/);
  r = await run({ sku: 'A-1', format: 'json' }); // still unreadable, still JSON
  assert.ok(r.json);
});

test('job card: products picked by name, sizes by menu, and a SKU box when the catalog is down', async () => {
  const catalog = { 'product-catalog': [{ name: 'All', items: [
    { name: 'Drinkware', items: [{ type: 'product', product_id: 7, name: 'Accent Mugs <11oz>' }] },
    { name: 'Apparel', items: [{ type: 'product', product_id: 9, name: 'Tee', out_of_stock: true }] }] }] };
  let catalogReads = 0;
  const make = (catalogOk) => {
    const app = { get() {}, post() {} };
    const fetcher = async (u) => (String(u).includes('catalog.json')
      ? (catalogReads++, { status: catalogOk ? 200 : 500, ok: catalogOk, json: async () => catalog }) : { status: 500, ok: false, json: async () => ({}) });
    const pool = { query: async (sql) => (/art_requests/.test(sql)
      ? { rows: [{ status: 'approved', files: [{ url: 'https://res.cloudinary.com/x/a.png', name: 'front' }] }] } : { rows: [] }) };
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    return O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc, money: String,
      quoteCodeRe: /^[A-Z0-9]+$/, SHIP: { quoteShips: () => false }, ART: { artUrlOk: () => true }, PHOTOS: { cloudName: () => 'x', photoUrlOk: () => true },
      shop: {}, mayUse: () => true, env: ENV, fetcher });
  };
  const q = { code: 'AB12', status: 'sent', accepted_at: new Date(), paid_amount: 10 };
  let html = await make(true).card(q);
  assert.match(html, /<optgroup label="Drinkware"><option value="7">Accent Mugs &lt;11oz&gt;<\/option>/);
  assert.match(html, /<option value="9" disabled>Tee \(out of stock\)/);
  assert.match(html, /<select name="sku" data-gsku/);
  assert.doesNotMatch(html, /<input name="sku"/);
  assert.match(html, /function gootenSizes/);
  assert.doesNotMatch(html, /data-gsku[^>]*disabled/, 'a disabled size menu is not posted and shifts later lines');
  const down = make(false);
  catalogReads = 0;
  html = await down.card(q);
  await down.card(q);
  assert.strictEqual(catalogReads, 1, 'an outage is remembered: each job page must not wait on a fresh read');
  assert.match(html, /<input name="sku"/);
  assert.doesNotMatch(html, /function gootenSizes/);
  assert.match(html, /could not be loaded, so type the SKU/);
});

test('size menu script: fills only usable SKUs, ignores a stale answer, and says why it failed', async () => {
  const vm = require('node:vm');
  const catalog = { 'product-catalog': [{ name: 'Drinkware', items: [{ type: 'product', product_id: 7, name: 'Mug' }] }] };
  const app = { get() {}, post() {} };
  const pool = { query: async (sql) => (/art_requests/.test(sql) ? { rows: [{ status: 'approved', files: [{ url: 'https://res.cloudinary.com/x/a.png' }] }] } : { rows: [] }) };
  const html = await O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: String, money: String,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: { quoteShips: () => false }, ART: { artUrlOk: () => true }, PHOTOS: { cloudName: () => 'x', photoUrlOk: () => true },
    shop: {}, mayUse: () => true, env: ENV, fetcher: async () => ({ status: 200, ok: true, json: async () => catalog }) })
    .card({ code: 'AB12', status: 'sent', accepted_at: new Date(), paid_amount: 10 });
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

  const menu = () => { const s = { options: [{ text: '', value: '' }], selectedIndex: 0, add(o) { this.options.push(o); } };
    Object.defineProperty(s, 'length', { get() { return this.options.length; }, set(n) { this.options.length = n; } }); return s; };
  const sku = menu(), line = { querySelector: () => sku };
  const prod = { value: '7', selectedIndex: 1, closest: () => line };
  const answers = [];
  const reply = (status, body, type = 'application/json') => ({ status, ok: status < 300, headers: { get: () => type }, json: async () => body });
  global.document = { createElement: () => ({}), querySelectorAll: () => [prod] };
  global.fetch = (u) => new Promise((resolve) => answers.push({ u, resolve }));
  const tick = () => new Promise((r) => setImmediate(r));
  try {
    vm.runInThisContext(script);                        // a restored product loads its sizes once on load
    assert.strictEqual(answers.length, 1);
    assert.match(answers[0].u, /product=7&format=json$/);
    answers[0].resolve(reply(200, { variants: [{ sku: 'MUG-11', options: 'Size: 11oz', cost: 4.5 }, { sku: 'bad#sku', options: 'x' }, { sku: 'MUG-15', options: '' }] }));
    await tick(); await tick();
    assert.deepStrictEqual(sku.options.slice(1).map((o) => [o.value, o.text]), [['MUG-11', 'Size: 11oz — Gooten retail $4.50'], ['MUG-15', 'MUG-15']]);

    prod.value = '8'; global.gootenSizes(prod);         // A then B: A's late answer must not fill B's line
    prod.value = '9'; global.gootenSizes(prod);
    answers[1].resolve(reply(200, { variants: [{ sku: 'EIGHT-1', options: 'eight' }] }));
    await tick(); await tick();
    assert.ok(!sku.options.some((o) => o.value === 'EIGHT-1'), 'a stale answer filled the menu');
    answers[2].resolve(reply(500, {}));
    await tick(); await tick();
    assert.match(sku.options[0].text, /could not load/);
    assert.strictEqual(prod.selectedIndex, 0, 'the product resets so choosing it again retries');

    prod.value = '10'; prod.selectedIndex = 1; global.gootenSizes(prod);
    answers[3].resolve(reply(200, '<html>sign in</html>', 'text/html'));
    await tick(); await tick();
    assert.match(sku.options[0].text, /sign-in may have expired/);
  } finally {
    delete global.document; delete global.fetch;
    global.gootenSizes = global.gootenSizeCache = global.gootenSkuOk = undefined;  // script-level vars cannot be deleted
  }
});

/* ── Plan step 3: a designer (studio) order sent to Gooten ───────────── */
const SHIPLIB = require('../tools/lib/shipping');
const STUDIO = 'https://design.jtees.net';
const pf = (n, extra = '') => `${STUDIO}/data/orders/2026/12/k9Zx-stage${n - 1}${extra}.png`;
const studioOrder = (over = {}) => ({
  id: 501, status: 'pending', paid: 80, refunded: 0, name: 'Pat <Doe>', tax_exempt: '',
  delivery: { method: 'ship' }, gooten: { speed: 'fast', add: 12 },
  ship_to: { name: 'Pat Doe', street1: '1 Main St', city: 'Chicago', state: 'IL', zip: '60657', country: 'US', phone: '3125550111' },
  items: [
    { name: 'Tee', qty: 3, line_total: 30 },
    { name: 'Blanket <b>', qty: 2, line_total: 50, line: 77, gooten: { gid: 5, sku: 'Blanket-50x60', size: '50x60', price: 25 },
      prints: [{ side: 1, url: pf(1), full: false, checked: false }, { side: 2, url: `${STUDIO}/data/orders/upscaled/501/print-back.png`, full: true, checked: true }] },
  ],
  ...over,
});
function studioApp({ order = studioOrder(), rows = [], price = 30, base = STUDIO, live = false } = {}) {
  const routes = {}, inserts = [];
  const app = { get: (p, _a, h) => { routes[`GET ${p}`] = h; }, post: (p, _a, h) => { routes[`POST ${p}`] = h; } };
  const pool = { query: async (sql, params) => {
    if (/INSERT INTO gooten_orders/.test(sql)) { inserts.push(params); return { rowCount: 1, rows: [] }; }
    if (/status IN \('sent', 'closed'\)/.test(sql)) return { rows: rows.filter((r) => ['sent', 'closed'].includes(r.status) && !(r.standing && r.standing.cancelled) && (!r.test || params[1])) };
    if (/FROM gooten_orders/.test(sql)) return { rows };
    return { rows: [] };
  } };
  const calls = [];
  const fetcher = async (u, init = {}) => {
    calls.push(String(u));
    const j = (b) => ({ status: 200, ok: true, text: async () => JSON.stringify(b), json: async () => b });
    if (/variantstatus/.test(u)) return j([]);
    if (/addressvalidation/.test(u)) return j({ IsValid: true });
    if (/\/price/.test(u)) {
      const asked = JSON.parse(init.body || '{}').Items || [];
      /* What Gooten bills us: all of it on the first line asked for. */
      const Items = asked.map((it, i) => ({ SKU: it.SKU, PartnerPrice: { Price: i ? 0 : price } }));
      return j({ ItemsPrice: { Items, ItemsTotalPrice: { Price: price * 1.3 } }, ShippingPrice: { ShippingTotal: { Price: 7 } } });
    }
    return { status: 500, ok: false, text: async () => '{}', json: async () => ({}) };
  };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const said = [];
  const api = O.registerGooten(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: (t) => `<h1>${esc(t)}</h1>`, esc,
    money: (n) => `$${Number(n).toFixed(2)}`, quoteCodeRe: /^[A-Z0-9]{6}$/, SHIP: SHIPLIB, ART: {}, PHOTOS: {},
    back: (res, path, key, msg) => { said.push({ path, key, msg }); return res.redirect(path); },
    shop: { name: 'Shop', street1: '3047 N Lincoln Ave', street2: '', city: 'Chicago', state: 'IL', zip: '60657', phone: '7739004592', email: 's@x.test' },
    mayUse: () => true, staffId: () => null, reportError: async () => {}, env: { ...ENV, GOOTEN_LIVE: live ? '1' : '' }, fetcher, pricePauseMs: 0,
    studioOrder: async (id) => (typeof order === 'function' ? order(id) : (order && Number(id) === order.id ? order : null)), studioBase: () => base });
  const run = async (key, params, body = {}, query = {}) => {
    const out = {}; const res = { status(c) { out.status = c; return res; }, send(b) { out.html = b; return res; }, redirect(p) { out.redirect = p; return res; } };
    await routes[key]({ params, body, query }, res); return out;
  };
  return { api, routes, run, inserts, said, calls };
}

test('studio order: Gooten lines become items, every side in order, from the studio only', () => {
  const { api } = studioApp();
  const S = api.studio;
  assert.deepStrictEqual(S.items(studioOrder()), { items: [{ sku: 'Blanket-50x60', qty: 2,
    images: [pf(1), `${STUDIO}/data/orders/upscaled/501/print-back.png`], names: ['Side 1', 'Side 2 (full size)'], unchecked: [1], small: [] }] });
  const one = (prints) => S.items(studioOrder({ items: [{ ...studioOrder().items[1], prints }] }));
  assert.match(one([{ side: 2, url: pf(2) }]).error, /side’s print file is missing/, 'a back alone would print on the front');
  assert.match(one([{ side: 1, url: pf(1) }, { side: 3, url: pf(3) }]).error, /missing/);
  assert.match(one([]).error, /no print file/);
  assert.deepStrictEqual(one([{ side: 2, url: pf(2) }, { side: 1, url: pf(1) }]).items[0].images, [pf(1), pf(2)], 'sorted by side');
  for (const bad of ['http://design.jtees.net/data/orders/2026/12/k9Zx-stage0.png', 'https://evil.test/data/orders/2026/12/k9Zx-stage0.png',
    'https://design.jtees.net.evil.test/data/orders/2026/12/a-stage0.png', `${STUDIO}/data/orders/2026/12/a-stage0.png?x=1`,
    `${STUDIO}/data/orders/../secret.png`, `${STUDIO}/data/orders/upscaled/501/manifest.json`, `${STUDIO}/data/other/2026/12/a-stage0.png`,
    `https://u:p@design.jtees.net/data/orders/2026/12/a-stage0.png`, 7, null]) assert.strictEqual(S.printOk(bad), false, String(bad));
  assert.match(one([{ side: 1, url: 'https://evil.test/x.png' }]).error, /no print file/, 'a foreign file is never sent');
  const line = (g, qty = 2) => S.items(studioOrder({ items: [{ ...studioOrder().items[1], qty, gooten: g }] }));
  assert.match(line({ sku: 'bad sku!' }).error, /SKU cannot be read/);
  assert.match(line({ sku: 'Blanket-50x60' }, 0).error, /quantity/);
  assert.match(line({ sku: 'Blanket-50x60' }, 501).error, /quantity/);
  assert.match(S.items(studioOrder({ items: Array.from({ length: 21 }, () => studioOrder().items[1]) })).error, /No more than 20/);
  const sided = (sides) => S.items(studioOrder({ items: [{ ...studioOrder().items[1], sides }] }));
  assert.match(sided(3).error, /2 of its 3 sides have a print file/, 'a side whose file failed to save would print blank');
  assert.ok(sided(2).items, 'every side present');
  assert.ok(sided(null).items, 'a design the studio could not read is not a refusal');
  const checked = S.items(studioOrder({ items: [{ ...studioOrder().items[1], prints: [{ side: 1, url: pf(1), checked: true }] }] }));
  assert.deepStrictEqual(checked.items[0].unchecked, []);
  const older = S.items(studioOrder({ items: [{ ...studioOrder().items[1], prints: [{ side: 1, url: pf(1) }] }] }));
  assert.deepStrictEqual(older.items[0].unchecked, [], 'an older feed says nothing about the check: no warning');
});

test('studio order: refused unless paid, live and made by Gooten; where it goes; what was paid', () => {
  const { api } = studioApp();
  const S = api.studio;
  assert.strictEqual(S.refusal(studioOrder()), '');
  assert.match(S.refusal(null), /not found/);
  assert.match(S.refusal(studioOrder({ status: 'cancel' })), /cancelled/);
  assert.match(S.refusal(studioOrder({ paid: 0 })), /Nothing has been paid/);
  assert.match(S.refusal(studioOrder({ refunded: 80 })), /refunded/);
  assert.strictEqual(S.refusal(studioOrder({ refunded: 10 })), '', 'part refunded is a warning on the page, not a block');
  assert.match(S.refusal(studioOrder({ status: 'complete' })), /delivered/);
  assert.match(S.refusal(studioOrder({ tax_exempt: 'pending' })), /certificate/);
  assert.match(S.refusal(studioOrder({ items: [{ name: 'Tee', qty: 1 }] })), /no items made by Gooten/);
  assert.deepStrictEqual(S.place(studioOrder({ delivery: { method: 'pickup' } })).dest, 'shop');
  assert.deepStrictEqual(S.place(studioOrder({ delivery: { method: 'local' } })).dest, 'shop');
  assert.deepStrictEqual(S.place(studioOrder()).to, { name: 'Pat Doe', street1: '1 Main St', street2: '', city: 'Chicago', state: 'IL', zip: '60657', country: 'US' });
  assert.match(S.place(studioOrder({ ship_to: { name: 'Pat', street1: '1 Main St', city: 'Chicago', state: '', zip: '' } })).error, /not complete/);
  assert.match(S.place(studioOrder({ ship_to: { ...studioOrder().ship_to, country: 'CA' } })).error, /outside the US/, 'never rewritten as a US address');
  assert.ok(S.place(studioOrder({ ship_to: { ...studioOrder().ship_to, country: 'us' } })).to);
  assert.ok(S.place(studioOrder({ ship_to: { ...studioOrder().ship_to, country: '' } })).to);
  assert.deepStrictEqual(S.paid(studioOrder()), { items: 50, speed: 'fast', add: 12, total: 62 }, 'the shop-made tee is not counted');
  assert.deepStrictEqual(S.paid(studioOrder({ gooten: { speed: 'over', add: null } })), { items: 50, speed: 'over', add: null, total: 50 });
  assert.deepStrictEqual(S.paid(studioOrder({ gooten: { speed: 'toString' } })).speed, 'standard', 'an odd speed is never a lookup key');
  assert.deepStrictEqual(S.paid(studioOrder({ gooten: null })), { items: 50, speed: 'standard', add: 0, total: 50 });
});

test('studio order page: the order, the speed paid for, and what the customer paid; nothing ordered', async () => {
  const { run } = studioApp();
  const r = await run('GET /admin/studio/:id/gooten', { id: '501' });
  assert.match(r.html, /Pat &lt;Doe&gt;/);
  assert.match(r.html, /2 &times; Blanket &lt;b&gt; &middot; <code>Blanket-50x60<\/code>/);
  assert.match(r.html, /Faster \(Gooten’s expedited\)/);
  assert.match(r.html, /paid <b>\$62\.00<\/b> for these items \(\$50\.00 \+ \$12\.00 for the faster speed\)/);
  assert.match(r.html, /also has 1 item the shop makes/);
  assert.match(r.html, /Gooten ships it to Pat Doe, 1 Main St, Chicago, IL 60657/);
  assert.match(r.html, /action="\/admin\/studio\/501\/gooten\/prepare"/);
  assert.match(r.html, /href="https:\/\/design\.jtees\.net\/data\/orders\/upscaled\/501\/print-back\.png"[^>]*>Side 2 \(full size\)/);
  assert.match(r.html, /print check has not reached Blanket-50x60 side 1 yet/);
  assert.match((await run('GET /admin/studio/:id/gooten', { id: '501' }, {}, { gooten_err: '<script>' })).html, /&lt;script&gt;/);
  assert.match((await studioApp({ order: null }).run('GET /admin/studio/:id/gooten', { id: '9' })).html, /not found/);
  assert.strictEqual((await run('GET /admin/studio/:id/gooten', { id: '0x1' })).redirect, '/admin/production');
  const down = studioApp({ order: () => { throw new Error('feed answered 500'); } });
  assert.match((await down.run('GET /admin/studio/:id/gooten', { id: '501' })).html, /studio could not be reached/);
  /* Checked, but no full-size file could be made: said as that, not "not reached yet". */
  const soft = studioOrder();
  soft.items[1].prints[0] = { side: 1, url: pf(1), full: false, checked: true, soft: true };
  const sr = await studioApp({ order: soft }).run('GET /admin/studio/:id/gooten', { id: '501' });
  assert.match(sr.html, /Blanket-50x60 side 1 could not be made at Gooten’s full print size/);
  assert.ok(!/print check has not reached/.test(sr.html));
});

test('studio prepare: built from the order alone, at the speed paid for; refused orders keep nothing', async () => {
  const a = studioApp();
  const r = await a.run('POST /admin/studio/:id/gooten/prepare', { id: '501' }, { sku: 'Evil-SKU', qty: '500', dest: 'shop', ship_type: 'overnight' });
  assert.strictEqual(r.redirect, '/admin/studio/501/gooten');
  assert.strictEqual(a.inserts.length, 1);
  const [code, items, dest, to, shipType, whole, est] = a.inserts[0];
  assert.strictEqual(code, 'STUDIO-501');
  assert.deepStrictEqual(JSON.parse(items).map((i) => [i.sku, i.qty, i.images.length]), [['Blanket-50x60', 2, 2]], 'the form posts nothing that is used');
  assert.strictEqual(dest, 'customer');
  assert.strictEqual(JSON.parse(to).street1, '1 Main St');
  assert.strictEqual(shipType, 'expedited', 'Faster paid for = Gooten expedited');
  assert.strictEqual(whole, false);
  assert.strictEqual(JSON.parse(est).total, 37);
  for (const [order, why] of [[studioOrder({ status: 'cancel' }), /cancelled/], [studioOrder({ paid: 0 }), /Nothing has been paid/],
    [studioOrder({ tax_exempt: 'pending' }), /certificate/], [studioOrder({ ship_to: {} }), /not complete/]]) {
    const b = studioApp({ order });
    await b.run('POST /admin/studio/:id/gooten/prepare', { id: '501' });
    assert.strictEqual(b.inserts.length, 0, String(why));
    assert.match(b.said[0].msg, why);
    assert.ok(!b.calls.some((u) => /\/price/.test(u)), 'Gooten is not even asked');
  }
  const over = studioApp({ order: studioOrder({ gooten: { speed: 'over', add: 30 }, delivery: { method: 'pickup' } }) });
  await over.run('POST /admin/studio/:id/gooten/prepare', { id: '501' });
  assert.strictEqual(over.inserts[0][2], 'shop');
  assert.strictEqual(over.inserts[0][4], 'overnight');
  assert.strictEqual(JSON.parse(over.inserts[0][3]).street1, '3047 N Lincoln Ave');
});

test('studio draft: the margin against what the customer paid, and a loss is said before sending', async () => {
  const draft = (total) => ({ id: 9, quote_code: 'STUDIO-501', status: 'draft', items: [{ sku: 'Blanket-50x60', qty: 2, images: [pf(1)] }],
    ship_dest: 'customer', ship_to: { name: 'Pat Doe', street1: '1 Main St', street2: '', city: 'Chicago', state: 'IL', zip: '60657' },
    ship_type: 'expedited', est: { items: total - 7, shipping: 7, total }, warnings: [], test: true });
  let html = (await studioApp({ rows: [draft(37)] }).run('GET /admin/studio/:id/gooten', { id: '501' })).html;
  assert.match(html, /the shop keeps about \$25\.00 before tax/);
  assert.match(html, /action="\/admin\/studio\/501\/gooten\/send"/);
  assert.match(html, /name="total" value="37"/);
  assert.doesNotMatch(html, /charges .* more than the customer paid/);
  html = (await studioApp({ rows: [draft(75)], live: true }).run('GET /admin/studio/:id/gooten', { id: '501' })).html;
  assert.match(html, /<div class="warn">Gooten charges \$13\.00 more than the customer paid for these items \(\$62\.00\)/);
  assert.match(html, /The shop loses \$13\.00 on it\./, 'the live send asks again, with the loss');
  html = (await studioApp({ rows: [draft(75)], order: studioOrder({ status: 'cancel' }) }).run('GET /admin/studio/:id/gooten', { id: '501' })).html;
  assert.doesNotMatch(html, /gooten\/send"/, 'a cancelled order shows no send button');
  assert.match(html, /cancelled/);
});

test('studio order sent once: no second Gooten order unless Gooten cancelled the first whole', async () => {
  const sent = (status, standing = null) => ({ id: 3, quote_code: 'STUDIO-501', status, items: [{ sku: 'Blanket-50x60', qty: 2, images: [pf(1)] }],
    ship_dest: 'customer', ship_to: {}, ship_type: 'expedited', est: { items: 30, shipping: 7, total: 37 }, warnings: [], test: false, gooten_id: 'G1', standing });
  for (const row of [sent('sent'), sent('closed', { items: [], shipped: true, tracking: ['1Z9'] })]) {
    const a = studioApp({ rows: [row] });
    await a.run('POST /admin/studio/:id/gooten/prepare', { id: '501' });
    assert.strictEqual(a.inserts.length, 0, row.status);
    assert.match(a.said[0].msg, /already sent to Gooten/);
    const html = (await a.run('GET /admin/studio/:id/gooten', { id: '501' })).html;
    assert.doesNotMatch(html, /gooten\/prepare"/, 'no Check price button after a send');
  }
  const shipped = (await studioApp({ rows: [sent('closed', { items: [], shipped: true, tracking: ['1Z9'] })] }).run('GET /admin/studio/:id/gooten', { id: '501' })).html;
  assert.match(shipped, /Gooten shipped this order \(tracking 1Z9\)\. Tell the customer/);
  const testFirst = { ...sent('closed', { items: [], shipped: true, tracking: [] }), test: true };
  const live = studioApp({ rows: [testFirst], live: true });
  await live.run('POST /admin/studio/:id/gooten/prepare', { id: '501' });
  assert.strictEqual(live.inserts.length, 1, 'the pilot: a test order never blocks the real one');
  const again = studioApp({ rows: [testFirst] });
  await again.run('POST /admin/studio/:id/gooten/prepare', { id: '501' });
  assert.strictEqual(again.inserts.length, 0, 'in test mode one test is enough');
  const redo = studioApp({ rows: [sent('closed', { items: [], cancelled: true })] });
  await redo.run('POST /admin/studio/:id/gooten/prepare', { id: '501' });
  assert.strictEqual(redo.inserts.length, 1, 'cancelled whole by Gooten: it can be ordered again');
  const a = studioApp();
  for (const k of ['POST /admin/studio/:id/gooten/send', 'POST /admin/studio/:id/gooten/discard', 'POST /admin/studio/:id/gooten/check']) {
    assert.strictEqual((await a.run(k, { id: 'x' }, { id: '1' })).redirect, '/admin/production', k);
  }
});

test('studio keys never meet a quote code, and the board reads each order once', async () => {
  const seen = [];
  const app = { get() {}, post() {} };
  const pool = { query: async (sql, p) => { seen.push(p); return { rows: [{ quote_code: 'STUDIO-501', status: 'sent', test: true }, { quote_code: 'STUDIO-7', status: 'draft', test: true },
    { quote_code: 'STUDIO-8', status: 'closed', test: false, standing: { shipped: true } }, { quote_code: 'STUDIO-9', status: 'closed', test: true, standing: { shipped: true } }] }; } };
  const api = O.registerGooten(app, { pool, requireAdmin() {}, adminPage: (t, b) => b, pageHeader: () => '', esc: String, money: String,
    quoteCodeRe: /^[A-Z0-9]{6}$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true, env: ENV });
  const m = await api.studioStates([501, '7', 501, 'x', '0', '1; DROP']);
  assert.deepStrictEqual(seen[0][0], ['STUDIO-501', 'STUDIO-7']);
  assert.strictEqual(m.get('501'), 'sent (test)');
  assert.strictEqual(m.get('7'), 'priced, not sent', 'a draft is neither test nor live yet');
  assert.strictEqual(m.get('8'), 'shipped, tell the customer');
  assert.strictEqual(m.get('9'), 'done (test)', 'a test never says tell the customer');
  assert.strictEqual((await api.studioStates([])).size, 0);
  assert.doesNotMatch('STUDIO-501', /^(?:[A-Z0-9]{6}|[A-Z0-9]{10})$/, 'a quote code has no dash');
});
