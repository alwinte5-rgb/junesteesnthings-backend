'use strict';

/* The quarterly cost check (tools/lib/cost-review.js; owner, 2026-12-15).
   It must read every cost from the table the prices use, name what lost its
   markup, send one email, and never change a price. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../tools/lib/cost-review');
const STAFF = require('../tools/lib/staff');
const { sellPrice } = require('../tools/lib/markup');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const server = read('server.js'), lib = read('tools/lib/cost-review.js');

const row = (id, cost, over = {}) => ({ id: String(id), name: `Tee ${id}`, supplier: 'ssa', cost: String(cost), price: String(sellPrice(cost)), seen_days: '0', ...over });
const record = (over = {}) => ({ quarter: '2027-Q1', started: '2027-01-01T13:00:00Z', first: false,
  garments: C.readGarments([row(1, 3)], null), gooten: { todo: [], rows: [], failed: [], note: '' }, ...over });

test('quarters turn at midnight in Chicago, not in London', () => {
  assert.strictEqual(C.quarterOf(new Date('2027-01-01T05:59:00Z')).id, '2026-Q4');
  assert.strictEqual(C.quarterOf(new Date('2027-01-01T06:01:00Z')).id, '2027-Q1');
  assert.deepStrictEqual(['2027-Q1', '2027-Q2', '2027-Q3', '2027-Q4'].map((q) => C.quarterInfo(q).next), ['April 1', 'July 1', 'October 1', 'January 1']);
  for (const bad of ['2027-Q5', 'toString', '', null, '2027-Q1:hand', '1999-Q1']) assert.strictEqual(C.quarterInfo(bad), null, String(bad));
});

test('the costs to look up come from the tables the prices use', () => {
  const by = Object.fromEntries(C.handSuppliers().map((s) => [s.key, s]));
  assert.deepStrictEqual(Object.keys(by), ['signs365', 'anchorfish', 'sinalite', 'store']);
  const have = (s, k) => by[s].items.find((i) => i.key === k).have;
  const S = require('../tools/lib/signage'), J = require('../tools/lib/job-costs');
  assert.strictEqual(have('signs365', 'banner13'), S.BANNER[13].single);
  assert.strictEqual(have('signs365', 'coro4'), S.CORO[4].single);
  assert.strictEqual(have('anchorfish', 'dtf12'), J.DTF[12][1]);
  assert.strictEqual(have('store', 'yard'), S.AMAZON_CORO_BLANK);
  assert.strictEqual(by.sinalite.items.length, Object.keys(require('../tools/data/sinalite-costs.json').products).length);
  /* Every supply a favor is priced from, snacks with a store beside the price included. */
  const { FAVORS } = require('../tools/lib/party-favors');
  const priced = [...new Set(Object.values(FAVORS).flatMap((f) => (f.cost || []).map(([l]) => String(l))).filter((l) => /\(\$[\d.]+ each/.test(l)))];
  assert.ok(priced.length > 40);
  for (const l of priced) {
    const [, name, cost] = /^\S+ (.+?) \(\$([\d.]+) each/.exec(l);
    const it = by.store.items.find((i) => i.label.toLowerCase().startsWith(`${name.toLowerCase()}, each`));
    assert.ok(it, `not on the list: ${l}`);
    assert.strictEqual(it.have, Number(cost));
  }
  for (const s of Object.values(by)) {
    assert.strictEqual(new Set(s.items.map((i) => i.key)).size, s.items.length, `${s.key}: a key used twice would save one cost over another`);
    for (const i of s.items) { assert.ok(i.have > 0, `${s.key} ${i.key}`); assert.match(i.key, /^[a-z0-9_]+$/); }
    assert.ok(s.readOn || s.readText, `${s.key} says how old its figures are`);
  }
  /* Two long names that share their first 60 characters still get a key each (code review 2026-12-23). */
  const PF = require('../tools/lib/party-favors');
  const long = 'individually wrapped assorted milk chocolate and caramel and peanut butter mini';
  const extra = { cost: [[`12 ${long} bars ($0.50 each, Walmart)`], [`12 ${long} cups ($0.60 each, Walmart)`]] };
  PF.FAVORS.__test_long = extra;
  try {
    const store = C.handSuppliers().find((x) => x.key === 'store');
    const both = store.items.filter((i) => i.label.toLowerCase().startsWith(long));
    assert.strictEqual(both.length, 2);
    assert.notStrictEqual(both[0].key, both[1].key);
  } finally { delete PF.FAVORS.__test_long; }
});

test('a move of exactly 2% is the same, a cent more is not', () => {
  assert.strictEqual(C.moved(1.5, 1.53).dir, 'same');
  assert.strictEqual(C.moved(1.5, 1.54).dir, 'up');
  assert.strictEqual(C.moved(1.5, 1.47).dir, 'same');
  assert.strictEqual(C.moved(0, 1), null);
});

test('garments: the quarter’s moves, prices that did not follow, and costs S&S stopped giving', () => {
  const g = C.readGarments([row(1, 3), row(2, 7.2), row(3, 4.5), row(4, 5, { price: '7.00' }), row(5, 5, { seen_days: '30' }),
    row(6, 8, { supplier: 'momentec', price: '16' }), row(7, 0, { supplier: '', price: '12' }), row(8, 20, { supplier: 'gooten', price: '50' })],
  { 1: 3, 2: 6, 3: 5, 4: 5 });
  assert.deepStrictEqual([g.count, g.compared, g.up, g.down], [5, 4, 1, 1]);
  assert.deepStrictEqual(g.movers.map((m) => [m.id, m.dir]), [[2, 'up'], [3, 'down']]);
  assert.deepStrictEqual(g.under.map((p) => p.id), [4]);
  assert.deepStrictEqual(g.stale.map((p) => p.id), [5]);
  assert.deepStrictEqual(g.others.map((p) => p.id), [6], 'a Gooten product is checked by its own step');
  assert.strictEqual(g.noCost, 1);
  assert.strictEqual(C.readGarments([row(1, 3)], null).compared, 0, 'nothing to compare with the first time');
});

test('Gooten: a loss, a raise, a drop and a price that still fits', () => {
  const at = (item, ship, approved) => C.gootenVerdict({ item, ship }, approved);
  assert.strictEqual(at(40, 20, 100).level, 'ok');
  assert.strictEqual(at(45, 20, 100).level, 'raise');
  assert.strictEqual(at(45, 20, 100).need, 110);
  assert.strictEqual(at(30, 20, 100).level, 'lower');
  assert.strictEqual(at(80, 20, 100).level, 'loss', 'the card fee counts: $100 in, $100 out is a loss');
  assert.strictEqual(at(40, 20, undefined), null, 'no approved price, nothing to judge');
  assert.strictEqual(at(40, undefined, 100), null);
});

test('what needs a decision is listed worst first, and drops off once the price is approved again', () => {
  const rec = record({ gooten: { todo: [], failed: [], note: '', rows: [
    { product_id: 78, sku: 'A', name: 'Fleece Blanket', label: '50x60', item: 45, ship: 20 },
    { product_id: 78, sku: 'B', name: 'Fleece Blanket', label: '60x80', item: 80, ship: 20 }] } });
  const hand = { signs365: { at: 'x', costs: { coro4: 48.4, banner13: 1.26 } },
    market: { at: 'x', rows: [{ item: 'Banner', ours: 60, theirs: 50, who: 'Shop B' }, { item: 'Tee', ours: 10, theirs: 10 }] } };
  const list = C.findings(rec, { approved: new Map([['78:A', 100], ['78:B', 100]]), hand });
  assert.deepStrictEqual(list.map((f) => f.level), ['loss', 'raise', 'raise', 'look']);
  assert.match(list[0].text, /60x80.*we lose \$3\.20 on each/);
  assert.match(list[2].text, /Yard sign sheet.*was \$44\.00, now \$48\.40 \(up 10%\).*should go up about 10%/);
  assert.match(list[3].text, /20% higher/);
  assert.strictEqual(C.findings(rec, { approved: new Map([['78:A', 110], ['78:B', 180]]) }).length, 0);
});

test('a product with its own cost: the new price by the rule it was priced with', () => {
  const s = C.otherSupplier([{ id: 6, name: 'AOP tee', supplier: 'momentec', cost: 8, price: 16 }, { id: 9, name: 'Mug', supplier: 'shop', cost: 4, price: 18 }]);
  const moves = C.handMoves(s, { costs: { p6: 12, p9: 5 } });
  assert.deepStrictEqual(moves.map((m) => m.need), [sellPrice(12), 22.5]);
  assert.strictEqual(C.otherSupplier([]), null);
  assert.deepStrictEqual(C.handMoves(s, { same: true }), []);
});

test('the form takes numbers only, skips empty boxes and refuses an empty save', () => {
  const s = C.handSuppliers()[0], now = new Date('2027-01-02T00:00:00Z');
  assert.deepStrictEqual(C.readHandForm({ action: 'save', c_coro4: ' $1,044.50 ', c_poster: '', c_unknown: '9' }, s, now).entry.costs, { coro4: 1044.5 });
  for (const bad of ['abc', '-3', '0', '1e5', '1.2.3', ['4', '5'], { a: 1 }]) assert.ok(C.readHandForm({ action: 'save', c_coro4: bad }, s, now).error, JSON.stringify(bad));
  assert.ok(C.readHandForm({ action: 'save' }, s, now).error);
  assert.strictEqual(C.readHandForm({ action: 'same' }, s, now).entry.same, true);
  assert.ok(C.readMarketForm({ m_item_0: 'Banner' }, now).error);
  assert.ok(C.readMarketForm({ m_item_0: 'Banner', m_ours_0: 'x', m_theirs_0: '5' }, now).error);
  assert.ok(C.readMarketForm({ m_ours_0: '5', m_theirs_0: '5' }, now).error, 'a price with no item is not dropped in silence');
  assert.deepStrictEqual(C.readMarketForm({ m_item_0: ' 3x6  banner', m_ours_0: '60', m_theirs_0: '$55', m_who_0: 'Shop B' }, now).entry.rows,
    [{ item: '3x6 banner', who: 'Shop B', ours: 60, theirs: 55 }]);
});

/* A settings table in memory: enough of the SQL to drive the hourly step. The
   statements themselves were proved on a real Postgres. */
function harness({ gooten = [], catalog, quote, mail } = {}) {
  const store = new Map(), sent = [], asked = [], sqls = [];
  const pool = { query: async (sql, p = []) => {
    sqls.push(sql);
    if (/FROM gooten_prices/.test(sql)) return { rows: gooten };
    if (/^SELECT value FROM shop_settings WHERE key = \$1/.test(sql)) return { rows: store.has(p[0]) ? [{ value: structuredClone(store.get(p[0])) }] : [] };
    if (/ORDER BY key DESC LIMIT 1/.test(sql)) { const k = [...store.keys()].filter((x) => /^cost-review:\d{4}-Q\d$/.test(x) && x < p[0]).sort().pop(); return { rows: k ? [{ value: store.get(k) }] : [] }; }
    if (/^INSERT INTO shop_settings/.test(sql)) { if (store.has(p[0])) return { rowCount: 0 }; store.set(p[0], JSON.parse(p[1])); return { rowCount: 1 }; }
    if (/'pricing_claim', NOW/.test(sql)) { const v = store.get(p[0]); if (v.pricing_claim) return { rowCount: 0 }; v.pricing_claim = 'now'; return { rowCount: 1 }; }
    if (/value - 'pricing_claim'/.test(sql)) { delete store.get(p[0]).pricing_claim; return { rowCount: 1 }; }
    if (/build_object\('gooten'/.test(sql)) { store.get(p[0]).gooten = JSON.parse(p[1]); return { rowCount: 1 }; }
    if (/value = value \|\|/.test(sql)) { const v = store.get(p[0]); if (p[2] && (v[p[2]] || v[p[1]])) return { rowCount: 0 }; v[p[1]] = 'now'; return { rowCount: 1 }; }
    if (/value = value - /.test(sql)) { delete store.get(p[0])[p[1]]; return { rowCount: 1 }; }
    throw new Error('unexpected SQL: ' + sql);
  } };
  const app = { get() {}, post() {} };
  const { run } = C.registerCostReview(app, { pool, requireAdmin() {}, adminPage() {}, pageHeader() {}, esc: (s) => String(s), back() {},
    NOTIFY_EMAIL: 'shop@example.com', publicBase: 'https://x.test', env: {}, gooten: () => ({}), gootenReady: () => true,
    catalog: catalog || (async () => [row(1, 3)]), sendEmail: async (m) => { if (mail) await mail(m); sent.push(m); },
    quoteSku: async (_api, sku) => { asked.push(sku); return quote(sku); } });
  return { run, store, sent, asked, sqls };
}
const sizes = (n) => Array.from({ length: n }, (_, i) => ({ product_id: 78, sku: 'S' + i, product_name: 'Blanket', label: String(i), approved_price: '100' }));

test('a long Gooten list is priced over several hours, then one email goes out', async () => {
  const h = harness({ gooten: sizes(C.SLICE + 5), quote: () => ({ item: 45, std: 20 }) });
  const now = new Date('2027-01-01T13:00:00Z');
  assert.match(await h.run(now), /5 Gooten sizes left/);
  assert.strictEqual(h.sent.length, 0, 'no half report');
  assert.match(await h.run(now), /report sent/);
  assert.strictEqual(h.asked.length, C.SLICE + 5);
  assert.match(h.sent[0].subject, /25 prices to decide on/);
  for (let i = 0; i < 3; i++) await h.run(now);
  assert.strictEqual(h.sent.length, 1);
  assert.ok(!h.sqls.some((q) => /(UPDATE|INSERT INTO|DELETE FROM) (?!shop_settings)/.test(q)), 'it writes its own record and nothing else');
});

test('one copy of the server prices Gooten at a time; the claim is given back and runs out', async () => {
  const h = harness({ gooten: sizes(C.SLICE + 5), quote: () => ({ item: 45, std: 20 }) });
  const now = new Date('2027-01-01T13:00:00Z');
  await h.run(now);   // starts the record and prices the first slice
  assert.strictEqual(h.store.get('cost-review:2027-Q1').pricing_claim, undefined, 'given back after the slice');
  h.store.get('cost-review:2027-Q1').pricing_claim = 'now';   // another copy holds it
  const before = h.asked.length;
  assert.match(await h.run(now), /another copy of the server is pricing/);
  assert.strictEqual(h.asked.length, before, 'nothing priced twice');
  delete h.store.get('cost-review:2027-Q1').pricing_claim;
  assert.match(await h.run(now), /report sent/);
  assert.strictEqual(h.asked.length, C.SLICE + 5, 'each size priced once');
  assert.match(lib, /value->>'pricing_claim' IS NULL OR \(value->>'pricing_claim'\)::timestamptz < NOW\(\) - INTERVAL '30 minutes'/, 'a claim left by a stopped server runs out');
});

test('a size Gooten will not answer for is tried again, then listed as not checked', async () => {
  const h = harness({ gooten: sizes(1), quote: () => { throw new Error('timed out'); } });
  await h.run(new Date('2027-01-01T13:00:00Z'));
  const rec = h.store.get('cost-review:2027-Q1');
  assert.strictEqual(h.asked.length, C.TRIES);
  assert.strictEqual(rec.gooten.failed[0].why, 'timed out');
  assert.match(h.sent[0].html, /1 could not be checked/);
});

test('a failed email is sent again the next hour; a designer that does not answer starts nothing', async () => {
  let down = true;
  const h = harness({ mail: async () => { if (down) throw new Error('mail down'); } });
  const now = new Date('2027-01-01T13:00:00Z');
  await assert.rejects(h.run(now), /mail down/);
  down = false;
  assert.match(await h.run(now), /report sent/);
  const dead = harness({ catalog: async () => [] });
  await assert.rejects(dead.run(now), /no S&S garments/);
  assert.strictEqual(dead.store.size, 0);
});

test('two servers send one email, and a claim left by a stopped server runs out', () => {
  assert.match(lib, /value->>\(\$3::text\) IS NULL\s+AND \(value->>\(\$2::text\) IS NULL OR \(value->>\(\$2::text\)\)::timestamptz < NOW\(\) - INTERVAL '30 minutes'\)/);
  assert.ok(lib.indexOf('await sendEmail(') < lib.indexOf('[key, mark]);'), 'marked sent only after it was sent');
});

test('the next quarter compares with this one, and one reminder names what nobody looked up', async () => {
  let cost = 3;
  const h = harness({ catalog: async () => [row(1, cost)] });
  await h.run(new Date('2026-12-16T13:00:00Z'));
  assert.match(h.sent[0].html, /first check/);
  await h.run(new Date('2026-12-31T13:00:00Z'));
  assert.strictEqual(h.sent.length, 1, 'no reminder on the starting one');
  cost = 3.6;
  await h.run(new Date('2027-01-01T13:00:00Z'));
  assert.match(h.sent[1].html, /of 1 compared, 1 cost more/);
  await h.run(new Date('2027-01-10T13:00:00Z'));
  assert.strictEqual(h.sent.length, 2);
  h.store.set('cost-review:2027-Q1:hand', { signs365: { same: true } });
  await h.run(new Date('2027-01-16T13:00:00Z'));
  await h.run(new Date('2027-01-17T13:00:00Z'));
  assert.strictEqual(h.sent.length, 3);
  assert.match(h.sent[2].subject, /3 suppliers still to look up/);
  assert.ok(!/Signs365/.test(h.sent[2].html));
});

test('owner only, after the garment sync, and no way to write a price', () => {
  for (const m of ['GET', 'POST']) {
    assert.strictEqual(STAFF.permForRoute(m, C.PAGE), 'owner');
    for (const preset of Object.keys(STAFF.PRESETS)) assert.ok(!STAFF.mayUseRoute({ kind: 'staff', id: 1, perms: STAFF.presetPerms(preset) }, m, C.PAGE), preset);
  }
  assert.strictEqual((lib.match(/app\.(get|post)\('\/admin\/cost-review', requireAdmin,/g) || []).length, 2);
  assert.ok(server.indexOf("step('cost check'") > server.indexOf("step('supplier sync'"));
  assert.ok(server.indexOf("step('cost check'") < server.indexOf("step('daily summary'"), 'its email goes in that morning’s summary');
  assert.doesNotMatch(lib, /UPDATE (gooten_prices|lumise_)|INSERT INTO (gooten_prices|lumise_)/);
  assert.ok(C.GARMENT_SQL.startsWith('SELECT ') && !/UPDATE|DELETE|INSERT/.test(C.GARMENT_SQL));
  assert.ok(!C.on({ JT_COST_REVIEW: 'off' }) && C.on({}));
});

test('the written rule says what the code does', () => {
  const doc = read('docs/cost-review.md');
  assert.ok(doc.includes(`within ${C.MOVE * 100}%`));
  assert.ok(doc.includes('2.9% + 30 cents') && doc.includes('January 1'));
});
