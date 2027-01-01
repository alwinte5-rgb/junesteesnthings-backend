'use strict';

/* The dashboard, rebuilt (dashboard plan, Part 4, 2026-11-06).
 *
 * Since 2027-01-01 it is two things (June: "the dashboard is too cluttered",
 * "I want the finances"): the five most urgent, and the money. A panel that fails says so instead of reading
 * "All clear" or $0, and the Money panel reads the same months as Finances.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const STAFF = require('../tools/lib/staff');
const NEEDS = require('../tools/lib/needs-you');

function block(anchor) {
  const start = src.indexOf(anchor);
  assert.notStrictEqual(start, -1, `${anchor} not found in server.js`);
  return src.slice(start, src.indexOf('\n}', start) + 2);
}
function route(anchor) {
  const start = src.indexOf(anchor);
  assert.notStrictEqual(start, -1, `${anchor} not found in server.js`);
  return src.slice(start, src.indexOf('\n});', start) + 4);
}
const DASH = route("app.get('/admin/dashboard', requireAdmin");

/* ── The order of the page ──────────────────────────────────────────────── */

test('two things: what is waiting, then the money (June, 2027-01-01)', () => {
  const at = (x) => { const i = DASH.indexOf(x); assert.notStrictEqual(i, -1, x); return i; };
  const order = ['id="needs"', 'id="financials"', 'id="money"', 'id="doing"', 'id="production"', 'action="/admin/find"', 'id="ads"'];
  for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), `${order[i - 1]} before ${order[i]}`);
});

test('nothing about the team\'s day is on it, and it has no more sections than these', () => {
  assert.doesNotMatch(DASH, /staff_tasks|mailDashboard|SHIFT_GUIDE|activityRows|pinNotes|approvalBody|id="(todo|team|recent-activity|pin-notes)"/);
  const sections = [...DASH.matchAll(/<(?:div|section|details|form)[^>]*class="card/g)].length;
  assert.ok(sections <= 7, `${sections} cards: something new needs something else to come off`);
});

test('five rows with one button each, and one link to the rest', () => {
  assert.strictEqual(NEEDS.SHOWN, 5);
  assert.match(DASH, /list\.slice\(0, NEEDS\.SHOWN\)\.map\(needRowHtml\)/);
  assert.match(DASH, /href="\/admin\/approvals">See the rest \(\$\{list\.length - NEEDS\.SHOWN\}\)<\/a>/);
  assert.strictEqual((block('function needRowHtml(').match(/<a |<button/g) || []).length, 1, 'one button in a row');
});

test('money and how-we-are-doing are the owner\'s only', () => {
  assert.match(DASH, /owner \? safe\(moneyThisAndLast\(\), null, 'money in and out'\) : Promise\.resolve\(undefined\)/);
  assert.match(DASH, /owner \? safe\(howWeAreDoing\(\), null, 'how we are doing'\) : Promise\.resolve\(undefined\)/);
  assert.match(DASH, /owner \? safe\(GOOGLE_ADS.overview/);
  assert.match(DASH, /owner \? safe\(GOOGLE_ANALYTICS.overview/);
  assert.match(DASH, /\$\{owner \? `<div class="panels-2">\s*<div class="card" id="money">/);
  assert.match(DASH, /safe\(needsYou\(\{ owner \}\)/, 'a helper with the dashboard gets the customers and money only');
});

/* ── A failure says so ──────────────────────────────────────────────────── */

test('a failed part is named, and never reads "All clear" or $0', () => {
  assert.match(DASH, /failed\.push\(what\);\s*return fallback;/);
  assert.match(DASH, /Couldn&rsquo;t load: \$\{escEmail\(\[\.\.\.new Set\(failed\)\]\.join\(', '\)\)\}\.<\/b>\s*Numbers below may be incomplete/);
  assert.match(DASH, /: missing\.length \? '' : emptyState\('All clear\. Nobody is waiting on you\.'\)/);
  assert.match(DASH, /value: lost\('money in'\) \? '—'/, 'a tile that could not load reads a dash, not $0');
  assert.match(block('async function readNeedsYou('), /studio\.error !== 'JT_INTERNAL_KEY not set'\) failed\.push\('studio orders'\)/,
    'a studio feed error shows the same way; a copy with no studio key is not an alarm');
  assert.match(DASH, /updated \$\{escEmail\(updatedAt\)\}/, 'the time it was read is shown');
});

/* ── Requests are decided on Approvals ──────────────────────────────────── */

test('a request is decided on Approvals with what it says on screen, and every answer goes back where it was pressed', () => {
  const page = route("app.get('/admin/approvals', requireAdmin");
  assert.match(page, /approvalBody\(a, a\.kind === 'lead_email' \? leadBy\[a\.subject_id\] : quoteBy\[a\.subject_id\]\)/,
    'the wording of a held message or email is shown before Approve and send');
  const r = route("app.post('/admin/approvals/:id', requireAdmin");
  assert.match(r, /const backTo = safeAdminPath\(\(req\.body \|\| \{\}\)\.back, '\/admin\/approvals'\);/);
  assert.doesNotMatch(r, /back\(res, '\/admin\/approvals'/, 'every answer goes to backTo');
  assert.strictEqual(STAFF.ROUTES['POST /admin/approvals/:id'], 'owner', 'still the owner\'s alone');
});

test('the bell, the dashboard and Approvals read one list, so they say one number', () => {
  assert.match(DASH, /needsYou\(/);
  assert.match(route("app.get('/admin/approvals', requireAdmin"), /const waiting = await needsYou\(\);/);
  const counts = route("app.get('/admin/nav-counts', requireAdmin");
  assert.match(counts, /out\.notify = n; if \(isOwner\(\)\) out\.approvals = n;/);
  assert.match(counts, /if \(isOwner\(\)\) out\.jobnotes = 0;/, 'job messages are lines in the list, not a second count');
});

/* ── Money: the same months as Finances ─────────────────────────────────── */

test('Finances and the dashboard read one month query', () => {
  assert.match(route('app.get(FINANCES_PATH, requireAdmin'), /const months = await financeMonths\(year\);/);
  assert.match(route('app.get(FINANCES_PATH, requireAdmin'), /const expMonths = await expenseMonths\(year\);/);
  const both = block('async function moneyThisAndLast(');
  assert.match(both, /financeMonths\(y\), expenseMonths\(y\)/);
  assert.match(both, /fm\.quotes_collected/, 'quote money from the same reading, not a second query');
});

function moneyWith(rowsFor) {
  const sandbox = {
    round2: (n) => Math.round((Number(n) || 0) * 100) / 100,
    EXP: require('../tools/lib/expenses'),
    financeMonths: async (y) => rowsFor.finance[y] || [],
    expenseMonths: async (y) => rowsFor.expense[y] || [],
    pool: { query: async () => ({ rows: [rowsFor.months] }) },
  };
  vm.createContext(sandbox);
  vm.runInContext(`this.f = async ${block('function moneyThisAndLast(')}`, sandbox);
  return sandbox.f;
}

test('in, out and kept, this month and last', async () => {
  const f = moneyWith({
    months: { now: '2026-11', last: '2026-10' },
    finance: { 2026: [{ period: '2026-11', collected: '1500', quotes_collected: '1200', costs: '400' },
                      { period: '2026-10', collected: '900', quotes_collected: '900', costs: '0' }] },
    expense: { 2026: [{ period: '2026-11', total: '700', staff: '300', marketing: '80' }] },
  });
  const { now, last } = await f();
  assert.strictEqual(now.in.total, 1500);
  assert.strictEqual(now.in.quotes, 1200);
  assert.strictEqual(now.in.other, 300, 'studio and other is what no quote claimed');
  assert.strictEqual(now.out.costs, 400);
  assert.strictEqual(now.out.staff, 300);
  assert.strictEqual(now.out.overheads, 400, 'other costs leave staff pay out, so it is not counted twice');
  assert.strictEqual(now.out.total, 1100);
  assert.strictEqual(now.kept, 400);
  assert.strictEqual(now.marketing,80);
  assert.strictEqual(last.in.total, 900);
  assert.strictEqual(last.out.total, 0, 'a month with nothing booked is $0 out');
  assert.strictEqual(last.kept, 900);
});

test('January reads December from the year before', async () => {
  const f = moneyWith({
    months: { now: '2027-01', last: '2026-12' },
    finance: { 2027: [{ period: '2027-01', collected: '100', quotes_collected: '100', costs: '0' }],
               2026: [{ period: '2026-12', collected: '250', quotes_collected: '250', costs: '50' }] },
    expense: {},
  });
  const { now, last } = await f();
  assert.strictEqual(now.in.total, 100);
  assert.strictEqual(last.in.total, 250);
  assert.strictEqual(last.kept, 200);
});

/* ── How we are doing ───────────────────────────────────────────────────── */

function doingWith(rows) {
  const sandbox = { round2: (n) => Math.round((Number(n) || 0) * 100) / 100, pool: { query: async () => ({ rows }) } };
  vm.createContext(sandbox);
  vm.runInContext(`this.f = async ${block('function howWeAreDoing(')}`, sandbox);
  return sandbox.f;
}

test('orders, average order, quotes won and leads answered, against the 30 days before', async () => {
  const f = doingWith([
    { name: 'now', quote_orders: 3, quote_value: '900', studio_orders: 1, studio_value: '100', sent: 10, won: 4, leads: 8, answered: 6 },
    { name: 'before', quote_orders: 0, quote_value: '0', studio_orders: 0, studio_value: '0', sent: 0, won: 0, leads: 0, answered: 0 },
  ]);
  const { now, before } = await f();
  assert.strictEqual(now.orders, 4);
  assert.strictEqual(now.avg, 250);
  assert.strictEqual(now.won, 0.4);
  assert.strictEqual(now.answered, 0.75);
  assert.strictEqual(before.orders, 0);
  assert.strictEqual(before.avg, null, 'no orders: no average, not $0');
  assert.strictEqual(before.won, null);
  assert.strictEqual(before.answered, null);
});

test('the trend figures compare like with like', () => {
  const f = block('async function howWeAreDoing(');
  assert.match(f, /q\.accepted_at >= w\.a AND q\.accepted_at < w\.b\s+AND q\.status NOT IN \('held', 'draft'\) AND q\.cancelled_at IS NULL\)::int AS won/,
    'won is acceptances in the window, not a young cohort judged early');
  assert.match(f, /s\.created_at < LEAST\(w\.b, NOW\(\) - interval '1 day'\)/, 'a lead counts once it has had its day');
  assert.match(f, /u\.order_ref IS NOT NULL AND u\.created_at >= w\.a AND u\.created_at < w\.b\) AS studio_value/,
    'studio money and studio orders read the same rows');
});
