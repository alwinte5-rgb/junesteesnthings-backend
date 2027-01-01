/* Rush orders in red, and studio orders on the customer profile (owner,
 * 2026-12-01).
 *
 * Run: node --test tests/rush-flag.test.js
 *
 * "I had an order that paid for rush and I didn't see the rush. Those orders
 * come in a color like red." The studio saved the rush at checkout but its
 * feed never sent it, so nothing on the dashboard could tell. These pin the
 * one rule (tools/lib/rush-flag.js), the places that must show it, and the
 * profile that now carries studio orders.
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const R = require('../tools/lib/rush-flag');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function extractFn(name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notStrictEqual(start, -1, `function ${name} not found in server.js`);
  let i = src.indexOf('(', start), parens = 0;
  for (; i < src.length; i++) {
    if (src[i] === '(') parens++;
    else if (src[i] === ')' && --parens === 0) { i++; break; }
  }
  let depth = 0;
  for (let j = src.indexOf('{', i); j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error(`unbalanced braces reading ${name}`);
}

test('a paid quote job with a rush is flagged until it has left the shop', () => {
  const q = { rush_pct: '35.00', needed_by: new Date(2026, 11, 4), paid_amount: '50.00' };
  assert.deepStrictEqual(R.rushOfQuote(q), { pct: 35, fee: 0, by: '2026-12-04' });
  assert.strictEqual(R.rushOfQuote({ ...q, paid_amount: 0 }), null, 'accepted, deposit not paid yet: not work to hurry');
  assert.strictEqual(R.rushOfQuote({ ...q, paid_amount: null }), null);
  assert.strictEqual(R.rushOfQuote({ rush_pct: 0, paid_amount: 50 }), null, 'no rush');
  assert.strictEqual(R.rushOfQuote({ rush_pct: null }), null, 'a quote from before rush existed');
  assert.strictEqual(R.rushOfQuote({ ...q, cancelled_at: new Date() }), null);
  assert.strictEqual(R.rushOfQuote({ ...q, shipped_at: new Date() }), null);
  assert.strictEqual(R.rushOfQuote({ ...q, delivered_at: new Date() }), null);
  assert.strictEqual(R.rushOfQuote(null), null);
});

test('a studio order with a rush fee is flagged; shipped, refunded or older feeds are not', () => {
  const o = { status: 'processing', paid: 120, refunded: 0, rush_fee: 20, rush_pct: 20, needed_by: '2026-12-04' };
  assert.deepStrictEqual(R.rushOfStudio(o), { pct: 20, fee: 20, by: '2026-12-04' });
  assert.ok(R.rushOfStudio({ ...o, rush_pct: 0 }), 'the fee alone is enough');
  assert.strictEqual(R.rushOfStudio({ ...o, rush_fee: 0, rush_pct: 0 }), null, 'a needed-by date with no rush is not a rush');
  assert.strictEqual(R.rushOfStudio({ status: 'processing', paid: 40 }), null, 'an older feed without the fields');
  for (const status of ['shipped', 'complete', 'cancel']) {
    assert.strictEqual(R.rushOfStudio({ ...o, status }), null, status);
  }
  assert.strictEqual(R.rushOfStudio({ ...o, refunded: 120 }), null, 'fully refunded');
  assert.strictEqual(R.rushOfStudio({ ...o, paid: 0, status: 'pending' }), null, 'an unpaid checkout is not a paid rush');
  assert.ok(R.rushOfStudio({ ...o, refunded: 20 }), 'a partial refund is still work');
  assert.strictEqual(R.rushOfStudio({ ...o, rush_fee: 'NaN', rush_pct: 'x' }), null, 'junk reads as no rush');
});

test('dates are built from their parts, and a bad date is dropped', () => {
  assert.strictEqual(R.rushDay('2026-12-04'), 'Fri, Dec 4');
  assert.strictEqual(R.rushDay('2026-12-04 00:00:00'), 'Fri, Dec 4');
  assert.strictEqual(R.rushYmd('2026-02-30'), '');
  assert.strictEqual(R.rushYmd('soon'), '');
  assert.strictEqual(R.rushLabel({ pct: 35, by: '2026-12-04' }), 'Rush 35% · needed by Fri, Dec 4');
  assert.strictEqual(R.rushLabel({ pct: 20, by: '' }), 'Rush 20%');
});

test('the chip is red and carries nothing but numbers and dates', () => {
  const chip = R.rushChip({ pct: 35, by: '2026-12-04' });
  assert.match(chip, /background:#b91c1c/);
  assert.match(chip, /Rush 35% &middot; needed by Fri, Dec 4/);
  assert.strictEqual(R.rushChip(null), '');
  assert.match(R.RUSH_CSS, /\.kcard-rush\{border:2px solid #b91c1c/);
});

test('rush work sorts soonest needed first, undated last', () => {
  const list = [{ by: '' }, { by: '2026-12-09' }, { by: '2026-12-03' }].sort(R.byRushDate);
  assert.deepStrictEqual(list.map((x) => x.by), ['2026-12-03', '2026-12-09', '']);
});

test('the board, the studio list, the job page and the dashboard all use the one rule', () => {
  const card = extractFn('studioCard');
  assert.match(card, /RUSHFLAG\.rushOfStudio\(o\)/);
  assert.match(card, /kcard-rush/);
  assert.match(card, /RUSHFLAG\.rushChip\(rush\)/);
  const section = extractFn('studioOrdersSection');
  assert.match(section, /RUSHFLAG\.rushOfStudio\(o\)/);
  assert.match(section, /row-rush/);
  /* The quote card on the Production board. */
  assert.match(src, /const rush = RUSHFLAG\.rushOfQuote\(q\);\s*return `<article class="kcard\$\{risk \? ' kcard-risk' : ''\}\$\{rush \? ' kcard-rush' : ''\}">/, 'a late rush keeps its late outline');
  /* The job page banner. */
  assert.match(src, /RUSHFLAG\.rushOfQuote\(q\) \? `<div class="card row-rush"/);
  /* The list June works from: rush rows lead the customers, in red. */
  const list = src.slice(src.indexOf('async function readNeedsYou('), src.indexOf('async function ownerNotices('));
  assert.match(list, /rush: \[[\s\S]{0,700}\.filter\(\(x\) => x\.r\)\.sort\(\(a, b\) => RUSHFLAG\.byRushDate\(a\.r, b\.r\)\)/);
  const rows = require('../tools/lib/needs-you').rows({ late: [{ code: 'B', name: 'Lee', sub: 'late', href: '/b' }], rush: [{ ref: 'A', code: 'A', name: 'Ann', sub: 'Rush', href: '/a' }] });
  assert.deepStrictEqual([rows[0].title, rows[0].tone], ['Rush: Ann', 'red']);
  /* A studio rush counts only once it is paid. */
  assert.match(list, /studioLive\.filter\(\(o\) => Number\(o\.paid\) > 0\)/);
});

test('a studio card turns red with its rush, and links to the customer', () => {
  globalThis.__rushFlagLib = R;
  globalThis.__rushFlagSTAFF = require('../tools/lib/staff');
  globalThis.__rushFlagJOBS = require('../tools/lib/studio-jobs');
  globalThis.__rushFlagSTEPS = require('../tools/lib/job-steps');
  const lib = vm.runInThisContext(`(function () {
    const RUSHFLAG = globalThis.__rushFlagLib;
    const STAFF = globalThis.__rushFlagSTAFF;
    const STUDIOJOBS = globalThis.__rushFlagJOBS;
    const JOBSTEPS = globalThis.__rushFlagSTEPS;
    const OWNER_ACTOR = { kind: 'owner', id: null, perms: null };
    const currentActor = () => null;
    const STUDIO_BASE = 'https://design.example';
    const round2 = (n) => Math.round(Number(n) * 100) / 100;
    const money = (n) => '$' + Number(n || 0).toFixed(2);
    const escEmail = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const disputeChip = () => '';
    const studioExemptChip = () => '';
    const JOB_STAGES = [{ key: 'start' }, { key: 'out' }];
    const STUDIO_SHIPPED_DAYS = 14;
    ${extractFn('studioFullyRefunded')}
    ${extractFn('studioLane')}
    ${extractFn('milestoneAsk')}
    ${extractFn('askAttrs')}
    ${extractFn('studioCard')}
    return { studioCard };
  })`)();
  const o = { id: 9, status: 'processing', total: 120, paid: 120, refunded: 0, name: 'Ana', email: 'ana@example.com',
    rush_fee: 20, rush_pct: 20, needed_by: '2026-12-04' };
  const red = lib.studioCard(o, null);
  assert.match(red, /class="kcard kcard-rush" id="studio-card-9"/);
  assert.match(red, /Rush 20% &middot; needed by Fri, Dec 4/);
  assert.match(red, /href="\/admin\/customer\?q=ana%40example\.com"/);
  const plain = lib.studioCard({ ...o, rush_fee: 0, rush_pct: 0 }, null);
  assert.match(plain, /class="kcard" id="studio-card-9"/);
  assert.doesNotMatch(plain, /Rush/);
  assert.doesNotMatch(lib.studioCard({ ...o, email: '' }, null), /admin\/customer/, 'no email, no profile link');
});

test('the customer profile reads studio orders by email, and keeps only that customer\'s', async () => {
  const fn = extractFn('fetchStudioOrdersFor');
  assert.match(fn, /orders_feed\.php\?email=\$\{encodeURIComponent\(want\)\}/);
  /* Run it against a studio that ignores ?email= (an older deploy). */
  globalThis.__rushFlagFetch = async () => ({ ok: true, json: async () => ({ orders: [
    { id: 1, email: 'Ana@Example.com' }, { id: 2, email: 'bo@example.com' }, { id: 3 }] }) });
  const run = vm.runInThisContext(`(function () {
    const studioFetch = (...a) => globalThis.__rushFlagFetch(...a);
    const STUDIO_BASE = 'https://design.example';
    const process = { env: { JT_INTERNAL_KEY: 'k' } };
    async ${fn}
    return fetchStudioOrdersFor;
  })`)();
  const got = await run('ana@example.com');
  assert.deepStrictEqual(got.orders.map((o) => o.id), [1], 'another customer\'s orders never land on this page');
  assert.strictEqual(got.error, null);
  assert.deepStrictEqual(await run('not-an-email'), { orders: [], error: null });
  assert.deepStrictEqual(await run('a'.repeat(250) + '@x.com'), { orders: [], error: null }, 'over-long input is not sent');
  globalThis.__rushFlagFetch = async () => ({ ok: false, status: 503 });
  const down = await run('ana@example.com');
  assert.deepStrictEqual(down.orders, []);
  assert.match(down.error, /503/, 'a failure says so instead of reading as no orders');
});

test('the profile page shows studio orders, and a studio-only customer gets one', () => {
  const at = src.indexOf("app.get('/admin/customer', requireAdmin");
  assert.notStrictEqual(at, -1);
  const route = src.slice(at, src.indexOf("\napp.", at + 10));
  assert.match(route, /fetchStudioOrdersFor\(email\)/);
  /* Studio orders need orders.view, the permission behind /admin/orders. */
  assert.match(route, /const seeStudio = STAFF\.mayUseRoute\(currentActor\(\) \|\| OWNER_ACTOR, 'GET', '\/admin\/orders'\);\s*let studio = \{ orders: \[\], error: null \};/);
  assert.match(route, /if \(seeStudio\) \{/, 'the studio is asked only for someone allowed to see studio orders');
  /* A phone search merges the email lookup with the phone on recent orders. */
  assert.match(route, /\.\.\.byEmail\.orders, \.\.\.\(feed \? \(feed\.orders \|\| \[\]\)\.filter\(\(o\) => tel\(o\) === digits\)/);
  assert.match(route, /Found by phone among recent orders: search their email to see every order\./);
  assert.match(route, /if \(!found && !sOrders\.length\)/, 'no page only when there are neither quotes nor studio orders');
  assert.match(route, /<b style="color:#0B1F4B">Studio orders<\/b>/);
  assert.match(route, /Their studio orders could not be loaded right now/);
  assert.match(route, /money\(allSpent\)/);
});
