/* Regression tests for the studio-orders lane and the admin navigation.
 *
 * Run: node --test tests/*.test.js
 *
 * Two problems these guard, both of which had already cost real time:
 *
 * 1. Online orders and manual quotes lived in two databases behind two admin
 *    panels on two domains. Nothing showed both, so an order placed at
 *    design.jtees.net was invisible from the job board and from the daily
 *    digest. The board now reads a JSON feed from the designer — which means
 *    the board's health now depends on another host answering, and that must
 *    never be able to blank the page or, worse, render an empty lane. An empty
 *    lane reads as "no orders", which is the exact lie the old setup told.
 *
 * 2. There were eight admin pages on inconsistent paths with no shared
 *    navigation. Reviews and Inventory were reachable only by typing the URL.
 *    The nav fixes that, and these tests keep it honest: every entry must point
 *    at a route that exists, and it must never leak onto a customer's page.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const SERVER = path.join(__dirname, '..', 'server.js');
const src = fs.readFileSync(SERVER, 'utf8');

function extractFn(anchor) {
  const start = src.indexOf(anchor);
  assert.notStrictEqual(start, -1, `\`${anchor}\` not found in server.js`);
  let i = src.indexOf('(', start);
  let parens = 0;
  for (; i < src.length; i++) {
    if (src[i] === '(') parens++;
    else if (src[i] === ')' && --parens === 0) { i++; break; }
  }
  const open = src.indexOf('{', i);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error(`unterminated function reading \`${anchor}\``);
}

/* ── the feed must never take the board down ─────────────────────────────── */

const FETCH = extractFn('async function fetchStudioOrders(');
const SECTION = extractFn('function studioOrdersSection(');
/* studioFetch is a const arrow, not a declaration, so extractFn's brace walk
   does not fit it — take the statement up to its terminating `}));`. */
const WRAPPER = (() => {
  const start = src.indexOf('const studioFetch =');
  assert.notStrictEqual(start, -1, '`studioFetch` not found in server.js');
  const end = src.indexOf('}));', start);
  assert.notStrictEqual(end, -1, '`studioFetch` is not terminated as expected');
  return src.slice(start, end + 4);
})();

test('a failing feed resolves instead of throwing', () => {
  assert.match(FETCH, /catch \(e\) \{[\s\S]*studio orders feed failed/,
    'renderBoard awaits this; a throw would 500 the page June works from all day');
  /* There IS a throw in here — a non-2xx feed raises one — but it is raised
     inside the try and swallowed by the same catch. What matters is that
     nothing escapes, so assert the catch returns a value rather than banning
     the keyword. */
  const after = FETCH.slice(FETCH.indexOf('catch (e)'));
  assert.match(after, /return \(_studioCache = \{/,
    'the catch must RESOLVE to a usable value, not just log and fall off the end');
});

test('the fetch is bounded and cached', () => {
  /* The bound used to sit inline in fetchStudioOrders. It now lives in
     studioFetch, which every authenticated studio call shares — so asserting
     on this function's own text would pass a version that called bare `fetch`
     and lost the timeout. Assert the two halves that actually carry the
     guarantee: the feed goes through the wrapper, and the wrapper bounds it. */
  assert.match(FETCH, /await studioFetch\(/,
    'the feed must go through studioFetch, which is what bounds and authenticates it');
  assert.doesNotMatch(FETCH, /await fetch\(/,
    'a bare fetch here would skip the timeout and the X-JT-Key header');
  assert.match(WRAPPER, /AbortSignal\.timeout\(/,
    'an unbounded fetch to another host can hang the board indefinitely');
  assert.match(FETCH, /Date\.now\(\) - _studioCache\.at < \d+/,
    'the board is reloaded constantly; it must not hammer the designer');
});

test('a failed fetch keeps the last known list rather than emptying it', () => {
  const c = FETCH.slice(FETCH.indexOf('catch'));
  assert.match(c, /orders: _studioCache\.orders/,
    'a stale list beats no list, provided the page says which it is');
});

test('an unavailable feed is stated on the page, never rendered as zero orders', () => {
  assert.match(SECTION, /feed\.error/);
  assert.match(SECTION, /Studio orders unavailable/,
    'silently showing an empty lane is how "no orders" becomes a lie again');
  assert.match(SECTION, /showing the last known list/,
    'stale data must be labelled as stale');
});

test('an empty lane and a broken lane look different', () => {
  assert.match(SECTION, /!orders\.length && !left && !feed\.error/,
    'the "no open orders" message must only appear when the feed actually answered');
});

/* ── orders are read-only here ───────────────────────────────────────────── */

test('the board never offers to edit an order', () => {
  /* The one form is Remove, which writes only the backend's own hidden_studio
     row (2026-11-05): the studio's order is never written from here. */
  const forms = [...SECTION.matchAll(/<form[^>]*action="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(forms, ['/admin/studio/hide'],
    'order state is edited in the studio admin; two writers is how the two drift apart');
  assert.match(SECTION, /Open in studio/,
    'the row must hand off to the place the order can actually be changed');
});

test('order stages map onto the board vocabulary, not a second one', () => {
  const stage = extractFn('function studioStage(');
  const stages = src.slice(src.indexOf('const JOB_STAGES = ['), src.indexOf('];', src.indexOf('const JOB_STAGES = [')));
  /* "Not paid yet" is a payment state, not a production stage: an unpaid
     order never reaches the lanes (studioLane), so it names no lane. */
  for (const label of [...stage.matchAll(/label: '([^']+)'/g)].map((m) => m[1]).filter((l) => l !== 'Not paid yet')) {
    assert.ok(stages.includes(`label: '${label}'`), `"${label}" must match a JOB_STAGES label, not invent a new word`);
  }
  assert.match(stage, /In production/);
  assert.match(stage, /Ready \/ Shipped/);
});

test('the studio lane appears on the board, not only on its own page', () => {
  assert.match(src, /\$\{studioOrdersSection\(studio, \{ disputes, unpaidOnly: VIEW === 'work', hidden: /,
    'one page showing both halves of the shop is the entire point');
  assert.match(src, /app\.get\('\/admin\/orders', requireAdmin/,
    'and the nav entry needs a real route behind it');
});

/* ── the navigation ──────────────────────────────────────────────────────── */

/* The array literal only. The comment that follows it explains why /admin/inventory
   is absent, and would otherwise match a search for it. */
const NAV_BLOCK = (() => {
  const at = src.indexOf('const ADMIN_NAV = [');
  return src.slice(at, src.indexOf('];', at) + 2);
})();

test('every nav entry points at a route that exists', () => {
  const hrefs = [...NAV_BLOCK.matchAll(/href:\s*'([^']+)'/g)].map(m => m[1]);
  assert.ok(hrefs.length >= 5, 'the nav should cover the operator pages');
  /* Routes live in server.js and in the tools/lib modules it registers
     (studio-controls.js and others). A ?tab= link is the same page. */
  const lib = path.join(__dirname, '..', 'tools', 'lib');
  /* Only modules server.js actually registers: a deleted register line is a
     dead menu entry too. */
  const routes = src + fs.readdirSync(lib).filter((f) => f.endsWith('.js')
      && new RegExp(`require\\('\\./tools/lib/${f.replace(/\.js$/, '').replace(/[-.]/g, '\\$&')}'\\)\\.register`).test(src))
    .map((f) => fs.readFileSync(path.join(lib, f), 'utf8')).join('\n');
  for (const href of hrefs) {
    assert.ok(routes.includes(`app.get('${href.split('?')[0]}'`),
      `nav points at ${href}, which no route registers — a dead menu entry is worse than none`);
  }
});

test('inventory is not in the nav', () => {
  assert.doesNotMatch(NAV_BLOCK, /\/inventory/,
    '/admin/inventory answers JSON, not a page; a nav entry would drop June onto raw Clover data');
});

test('the customer-facing shell carries no admin nav', () => {
  for (const fn of ['quotePage', 'customerPage']) {
    assert.doesNotMatch(extractFn(`function ${fn}(`), /adminNav|ADMIN_NAV/,
      fn + ' renders pages customers open: Books and the inbox must never appear there');
  }
});

test('adminPage is the only thing that adds the nav', () => {
  const adminPage = extractFn('function adminPage(');
  assert.match(adminPage, /adminNav\(key\)/);
  /* Both shells build their page with htmlDocument, so the head (charset,
     viewport, base styles) is one copy rather than two drifting apart. */
  assert.match(adminPage, /htmlDocument\(/, 'it shares the document with the customer shell rather than forking it');
  assert.match(extractFn('function quotePage('), /htmlDocument\(/);
  assert.match(extractFn('function customerPage('), /htmlDocument\(/);
  assert.doesNotMatch(extractFn('function htmlDocument('), /adminNav|ADMIN_NAV/,
    'the shared document must not carry the menu, or every customer page would');
});

test('the operator pages all go through adminPage', () => {
  for (const marker of [
    "adminPage('Books'",
    "adminPage(h.name || 'Customer'",
    "adminPage(`${q.name || \'Customer\'} — production`",
    "adminPage('Reviews'",
    "adminPage(VIEW === 'work' ? 'Production' : 'Quotes'",
    /* Renamed from 'Studio orders' when the page grew to hold every shop order
       too — the studio list is now one section of it, not the whole page. */
    "adminPage('Orders'",
  ]) {
    assert.ok(src.includes(marker), `${marker} — a page outside the shell drops off the menu silently`);
  }
});

test('each admin page tells the nav which section it is', () => {
  for (const key of ['dashboard', 'leads', 'production', 'orders', 'customers', 'reviews', 'money', 'discounts']) {
    assert.ok(src.includes(`, '${key}'));`),
      `no page passes the "${key}" key, so that entry never highlights`);
  }
  /* The one page behind two menu entries picks the entry by the board it is. */
  assert.ok(src.includes(`, VIEW === 'work' ? 'production' : 'quotes'));`),
    'the job board must highlight Quotes or Production, whichever it is showing');
});

/* ── the nav must not point at a page that bounces ───────────────────────── */

test('Customers points at the list, not the single-customer lookup', () => {
  assert.doesNotMatch(NAV_BLOCK, /href:\s*'\/admin\/customer'/,
    '/admin/customer requires ?q= and redirects to /admin/quotes without one — as a nav entry it was a loop straight back to the board');
  assert.match(NAV_BLOCK, /href:\s*'\/admin\/customers'/);
});

test('the customers list is admin-gated and reachable', () => {
  assert.match(src, /app\.get\('\/admin\/customers', requireAdmin/);
});

test('the customers list merges both halves of the shop', () => {
  /* The merge moved into allCustomers() so the Customers page and the Discounts
     picker cannot disagree about who exists. A picker with its own query would
     quietly miss the studio-only customers, which is most of the online ones. */
  const fn = extractFn('async function allCustomers()');
  assert.match(fn, /FROM quotes/, 'quote customers live in Postgres');
  assert.match(fn, /fetchStudioOrders\(\)/, 'studio customers arrive on the orders feed');
  assert.match(fn, /byEmail/,
    'the same person can appear in both and must not be listed twice');
  assert.match(fn, /String\(o\.email \|\| ''\)\.toLowerCase\(\)/,
    'merging on a case-sensitive email would split one person into two rows');
});

test('every customer list comes from that one function', () => {
  /* Two lists of "who our customers are" drift within a month. */
  assert.ok((src.match(/await allCustomers\(\)/g) || []).length >= 2,
    'the Customers page and the Discounts picker must both call it');
});

test('a broken studio feed degrades the customer list rather than emptying it', () => {
  const page = extractFn("app.get('/admin/customers'");
  assert.match(page, /studio\.error \?/,
    'quote customers must still list, and the page must say the studio half is missing');
});

/* ── the return leg ──────────────────────────────────────────────────────── */

test('there is a way back to the studio from every admin page', () => {
  const nav = extractFn('function adminNav(');
  assert.match(nav, /STUDIO_ADMIN/,
    'Lumise links here with SSO; without this you land on the board and have no way back');
  assert.match(nav, /target="_blank"/);
});

test('the studio URL follows the same override as the feed', () => {
  assert.match(src, /const STUDIO_ADMIN = \(process\.env\.JT_DESIGNER_URL/,
    'two hardcoded designer hostnames would drift the first time one moves');
});
