'use strict';

/* Books' finance feed, read for the owner (owner, 2026-12-13: taxes first;
 * "add reminder so that I ... stay on top of it"): the client, the reminder
 * rules, the Finances card, and the wiring in server.js.
 *
 * Run: node --test tests/books-feed.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { makeBooksFeed, BOOKS_API_URL, CACHE_MS, STALE_MAX_MS } = require('../tools/lib/books-feed');
const S = require('../tools/lib/statements-reminder');
const { financeCard } = require('../tools/lib/books-card');
const OWNER_ALERTS = require('../tools/lib/owner-alerts');
const NOTIFY = require('../tools/lib/notifications');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const KEY = 'k'.repeat(40);

const FEED = {
  as_of: '2026-12-13',
  range: { from: '2026-11', to: '2026-11' },
  months: [{
    month: '2026-11', revenue_cents: '500000', expenses_cents: '125050', net_income_cents: '374950',
    revenue: [{ code: '4000', name: 'Sales', cents: '500000' }],
    expenses: [{ code: '5000', name: 'Blanks', cents: '100000' }, { code: '6100', name: 'Software <b>', cents: '25050' }],
  }],
  statements: [
    { institution: 'Navy Federal', label: 'Business checking 1234', kind: 'checking', use: 'business', closed: false,
      in_books: 33, last_statement: '2026-08', missing: ['2026-09', '2026-10', '2026-11'], failed: [], on_mac: [] },
    { institution: 'Discover', label: 'Card', kind: 'card', use: 'personal', closed: false,
      in_books: 0, last_statement: null, missing: [], failed: [], on_mac: ['2023-01', '2023-02'] },
    { institution: 'Fifth Third', label: 'Old checking', kind: 'checking', use: 'business', closed: true,
      in_books: 12, last_statement: '2023-05', missing: [], failed: [], on_mac: [] },
  ],
  to_sort: [{ year: 2024, open: 375 }, { year: 2023, open: 19 }, { year: 2025, open: 0 }],
};

function fakeFetch(answers) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a instanceof Error) throw a;
    return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.body };
  };
  fn.calls = calls;
  return fn;
}

/* ---------- the client ---------- */

test('no key: the feed is off, and nothing is fetched', async () => {
  const fetch = fakeFetch([{ status: 200, body: FEED }]);
  const feed = makeBooksFeed({ fetch, key: () => '', ua: 'JT' });
  const r = await feed.read({ from: '2026-11', to: '2026-11' });
  assert.strictEqual(r.off, true);
  assert.strictEqual(r.error, null);
  assert.strictEqual(fetch.calls.length, 0);
});

test('asks Books at its public address, key in a header, never in the address', async () => {
  const fetch = fakeFetch([{ status: 200, body: FEED }]);
  const feed = makeBooksFeed({ fetch, key: () => KEY, ua: 'JT-server' });
  const r = await feed.read({ from: '2026-11', to: '2026-11' });
  assert.ok(r.data);
  assert.strictEqual(BOOKS_API_URL, 'https://books.jtees.net');
  assert.strictEqual(fetch.calls[0].url, 'https://books.jtees.net/api/feed/finances?from=2026-11&to=2026-11');
  assert.ok(!fetch.calls[0].url.includes(KEY));
  assert.strictEqual(fetch.calls[0].init.headers['X-Books-Key'], KEY);
  assert.strictEqual(fetch.calls[0].init.headers['User-Agent'], 'JT-server');
  assert.ok(fetch.calls[0].init.signal, 'has a timeout');
  assert.strictEqual(fetch.calls[0].init.redirect, 'error', 'the key never follows a redirect');
});

test('a bad range is refused before anything is sent', async () => {
  const fetch = fakeFetch([{ status: 200, body: FEED }]);
  const feed = makeBooksFeed({ fetch, key: () => KEY, ua: 'JT' });
  for (const range of [{ from: '2026-13', to: '2026-12' }, { from: '2026-12', to: '2026-11' }, { from: '2026-1&x=1', to: '2026-11' }]) {
    const r = await feed.read(range);
    assert.strictEqual(r.data, null);
    assert.ok(r.error);
  }
  assert.strictEqual(fetch.calls.length, 0);
});

test('cached for ten minutes, then asked again', async () => {
  let t = 1_000_000;
  const fetch = fakeFetch([{ status: 200, body: FEED }]);
  const feed = makeBooksFeed({ fetch, key: () => KEY, ua: 'JT', now: () => t });
  await feed.read({ from: '2026-11', to: '2026-11' });
  t += CACHE_MS - 1;
  await feed.read({ from: '2026-11', to: '2026-11' });
  assert.strictEqual(fetch.calls.length, 1);
  t += 2;
  await feed.read({ from: '2026-11', to: '2026-11' });
  assert.strictEqual(fetch.calls.length, 2);
});

test('a refused key and a feed switched off in Books say so in words', async () => {
  const feed401 = makeBooksFeed({ fetch: fakeFetch([{ status: 401, body: {} }]), key: () => KEY, ua: 'JT' });
  assert.match((await feed401.read({ from: '2026-11', to: '2026-11' })).error, /refused the key/);
  const feed503 = makeBooksFeed({ fetch: fakeFetch([{ status: 503, body: {} }]), key: () => KEY, ua: 'JT' });
  assert.match((await feed503.read({ from: '2026-11', to: '2026-11' })).error, /off in Books/);
  const feedJunk = makeBooksFeed({ fetch: fakeFetch([{ status: 200, body: { hello: 1 } }]), key: () => KEY, ua: 'JT' });
  assert.match((await feedJunk.read({ from: '2026-11', to: '2026-11' })).error, /not the finance feed/);
});

test('Books down: the last good copy for up to a day, marked stale, then nothing', async () => {
  let t = 1_000_000;
  const fetch = fakeFetch([{ status: 200, body: FEED }, new Error('connect ECONNREFUSED')]);
  const feed = makeBooksFeed({ fetch, key: () => KEY, ua: 'JT', now: () => t });
  await feed.read({ from: '2026-11', to: '2026-11' });
  t += CACHE_MS + 1;
  const stale = await feed.read({ from: '2026-11', to: '2026-11' });
  assert.strictEqual(stale.stale, true);
  assert.ok(stale.data);
  assert.match(stale.error, /ECONNREFUSED/);
  t += STALE_MAX_MS;
  const gone = await feed.read({ from: '2026-11', to: '2026-11' });
  assert.strictEqual(gone.data, null);
  assert.match(gone.error, /ECONNREFUSED/);
});

test('after a failure it waits a minute before asking again, so pages do not each wait out the timeout', async () => {
  let t = 1_000_000;
  const fetch = fakeFetch([new Error('down')]);
  const feed = makeBooksFeed({ fetch, key: () => KEY, ua: 'JT', now: () => t });
  await feed.read({ from: '2026-11', to: '2026-11' });
  t += 30 * 1000;
  const r = await feed.read({ from: '2026-11', to: '2026-11' });
  assert.strictEqual(fetch.calls.length, 1);
  assert.match(r.error, /down/);
  t += 31 * 1000;
  await feed.read({ from: '2026-11', to: '2026-11' });
  assert.strictEqual(fetch.calls.length, 2);
});

test('readers asking at the same moment share one request', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = [];
  const fetch = async (url) => { calls.push(url); await gate; return { ok: true, status: 200, json: async () => FEED }; };
  const feed = makeBooksFeed({ fetch, key: () => KEY, ua: 'JT' });
  const a = feed.read({ from: '2026-11', to: '2026-11' });
  const b = feed.read({ from: '2026-11', to: '2026-11' });
  release();
  const [ra, rb] = await Promise.all([a, b]);
  assert.strictEqual(calls.length, 1);
  assert.ok(ra.data && rb.data);
});

/* ---------- the reminder rules ---------- */

test('months read as runs', () => {
  assert.deepStrictEqual(S.monthRuns(['2026-11', '2026-09', '2026-10', '2023-06']), ['Jun 2023', 'Sep–Nov 2026']);
  assert.deepStrictEqual(S.monthRuns(['2025-12', '2026-01']), ['Dec 2025–Jan 2026']);
  assert.deepStrictEqual(S.monthRuns(['nope', '2026-02']), ['Feb 2026']);
});

test('a statement is overdue five days after its month ends', () => {
  assert.strictEqual(S.overdue('2026-11', '2026-12-05'), false);
  assert.strictEqual(S.overdue('2026-11', '2026-12-06'), true);
  assert.strictEqual(S.overdue('2026-12', '2027-01-06'), true);
});

test('the email is due from the 16th at 7am', () => {
  assert.strictEqual(S.reminderDue({ day: 15, hour: 23 }), false);
  assert.strictEqual(S.reminderDue({ day: 16, hour: 6 }), false);
  assert.strictEqual(S.reminderDue({ day: 16, hour: 7 }), true);
  assert.strictEqual(S.reminderDue({ day: 17, hour: 0 }), true);
  assert.strictEqual(S.reminderDue({ day: 28, hour: 7 }), true);
});

test('the email lists each account and the years to sort, escaped', () => {
  const feed = { data: { ...FEED, statements: [...FEED.statements, { institution: 'Bank <script>', label: '', missing: ['2026-10'], failed: ['2026-08'], on_mac: [] }] } };
  const m = S.reminderEmail(feed, { today: '2026-12-16', booksUrl: BOOKS_API_URL, esc });
  assert.match(m.subject, /^Books: 7 statements to upload, 394 transactions to sort$/);
  assert.match(m.html, /Navy Federal Business checking 1234<\/b>: download Sep–Nov 2026/);
  assert.match(m.html, /Discover Card<\/b>: 2 statements already on your Mac/);
  assert.match(m.html, /Aug 2026 did not match the bank's totals/);
  assert.match(m.html, /2023: 19 · 2024: 375/);
  assert.ok(!m.html.includes('<script>'));
  assert.ok(!m.html.includes('Fifth Third'), 'an account with nothing outstanding is left out');
  assert.match(m.html, /href="https:\/\/books\.jtees\.net\/import"/);
});

test('nothing outstanding, no email', () => {
  const clean = { ...FEED, statements: [FEED.statements[2]], to_sort: [{ year: 2024, open: 0 }] };
  assert.strictEqual(S.reminderEmail({ data: clean }, { today: '2026-12-16', booksUrl: BOOKS_API_URL, esc }), null);
});

test('no key: no email, the same as the dashboard', () => {
  assert.strictEqual(S.reminderAction({ data: null, off: true }, { day: 16 }), 'off');
  assert.strictEqual(S.reminderEmail({ data: null, off: true }, { today: '2026-12-16', booksUrl: BOOKS_API_URL, esc }), null);
});

test('Books down or only an old copy: wait, spending nothing, and from the 20th the plain reminder', () => {
  const down = { data: null, off: false, error: 'Books answered 500' };
  const old = { data: FEED, stale: true, off: false, error: 'down' };
  for (const f of [down, old]) {
    assert.strictEqual(S.reminderAction(f, { day: 16 }), 'wait');
    assert.strictEqual(S.reminderAction(f, { day: 19 }), 'wait');
    assert.strictEqual(S.reminderAction(f, { day: 20 }), 'send');
  }
  assert.strictEqual(S.reminderAction({ data: FEED, stale: false }, { day: 16 }), 'send');
  const plain = S.reminderEmail(down, { today: '2026-12-20', booksUrl: BOOKS_API_URL, esc });
  assert.match(plain.html, /could not be checked since the 16th: Books answered 500/);
  assert.match(S.reminderEmail(old, { today: '2026-12-20', booksUrl: BOOKS_API_URL, esc }).html, /could not be checked/);
});

test('the email asks only for overdue months, the same rule as the dashboard', () => {
  const feed = { data: { ...FEED, to_sort: [], statements: [{ institution: 'NFCU', label: 'Checking', missing: ['2026-11', '2026-12'], failed: [], on_mac: [] }] } };
  const m = S.reminderEmail(feed, { today: '2026-12-16', booksUrl: BOOKS_API_URL, esc });
  assert.strictEqual(m.subject, 'Books: 1 statement to upload');
  assert.match(m.html, /download Nov 2026</);
  assert.ok(!/Dec 2026/.test(m.html), 'December is still running');
  const rows = S.alertRows(feed.data, { today: '2026-12-16', href: '/admin/finances' });
  assert.strictEqual(rows[0].title, '1 bank statement to upload to Books');
  /* Only the running month missing: nothing to ask for yet. */
  const early = { data: { ...feed.data, statements: [{ institution: 'NFCU', label: 'Checking', missing: ['2026-12'], failed: [], on_mac: [] }] } };
  assert.strictEqual(S.reminderEmail(early, { today: '2026-12-16', booksUrl: BOOKS_API_URL, esc }), null);
});

test('dashboard lines: overdue statements and rows to sort, one ref per month, in a real group and kind', () => {
  const rows = S.alertRows(FEED, { today: '2026-12-13', href: '/admin/finances#from-the-bank' });
  assert.strictEqual(rows.length, 2);
  /* Sep, Oct, Nov (Nov ended more than five days ago) + 2 on the Mac. */
  assert.strictEqual(rows[0].title, '5 bank statements to upload to Books');
  assert.strictEqual(rows[0].ref, 'books:statements:2026-12');
  assert.strictEqual(rows[1].title, '394 transactions to sort in Books');
  assert.strictEqual(rows[1].sub, '2023: 19 · 2024: 375');
  for (const r of rows) {
    assert.ok(Object.prototype.hasOwnProperty.call(OWNER_ALERTS.GROUPS, r.group), r.group);
    assert.ok(NOTIFY.kindOf(r.kind), r.kind);
    assert.strictEqual(NOTIFY.safeLink(r.href), r.href, 'the bell keeps the link');
  }
  /* Early in the month last month's statement is not overdue yet. */
  const early = S.alertRows({ ...FEED, statements: [{ institution: 'NFCU', label: 'x', missing: ['2026-11'], failed: [], on_mac: [] }], to_sort: [] },
    { today: '2026-12-03', href: '/admin/finances' });
  assert.deepStrictEqual(early, []);
});

test('the Books kind never emails from the bell (the monthly email is its own send)', () => {
  assert.strictEqual(NOTIFY.KINDS.books.email, false);
  assert.strictEqual(NOTIFY.KINDS.books.who, 'owner');
});

/* ---------- the Finances card ---------- */

test('card: not connected, and Books unreachable, each say so', () => {
  const opts = { from: '2026-11', to: '2026-11', name: 'November 2026', booksUrl: BOOKS_API_URL, esc, money };
  assert.match(financeCard({ off: true, data: null }, opts), /not connected yet/);
  const down = financeCard({ off: false, data: null, error: 'Books did not answer in time' }, opts);
  assert.match(down, /could not be read: Books did not answer in time/);
});

test('card: the month\'s totals, spending by account, gaps and rows to sort', () => {
  const html = financeCard({ data: FEED, at: 0, stale: false }, {
    from: '2026-11', to: '2026-11', name: 'November 2026', booksUrl: BOOKS_API_URL, esc, money, now: 0 });
  assert.match(html, /\$5000\.00/);
  assert.match(html, /\$1250\.50/);
  assert.match(html, /\$3749\.50/);
  assert.match(html, /Software &lt;b&gt;/);
  assert.match(html, /Navy Federal Business checking 1234: missing Sep–Nov 2026/);
  assert.ok(!/2024: 375/.test(html), 'only the years being viewed');
  assert.ok(!/Fifth Third/.test(html), 'no line for an account with nothing missing');
});

test('card: a stale copy says how old it is', () => {
  const html = financeCard({ data: FEED, at: 0, stale: true, error: 'down' }, {
    from: '2026-11', to: '2026-11', name: 'November 2026', booksUrl: BOOKS_API_URL, esc, money, now: 5 * 60000 });
  assert.match(html, /copy from 5 minutes ago/);
});

/* ---------- wiring in server.js ---------- */

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const fnBody = (name) => {
  const at = src.indexOf(`async function ${name}(`);
  assert.ok(at >= 0, `${name} not found in server.js`);
  return src.slice(at, src.indexOf('\n}\n', at));
};

test('the monthly email is claimed once, after deciding there is something to send, and the claim is given back on failure', () => {
  const body = fnBody('bankStatementsReminder');
  const read = body.indexOf('booksFeed.read(');
  const decide = body.indexOf('if (!mail)');
  const claim = body.indexOf('INSERT INTO jt_tax_reminders');
  const send = body.indexOf('sendEmail(');
  const giveBack = body.indexOf('DELETE FROM jt_tax_reminders');
  assert.ok(read > 0 && read < decide && decide < claim && claim < send && send < giveBack);
  assert.match(body, /ON CONFLICT DO NOTHING RETURNING/);
  assert.match(body, /to: NOTIFY_EMAIL/);
  assert.ok(body.indexOf("if (action === 'wait')") < claim, 'nothing is claimed while Books is not read');
  assert.ok(body.indexOf("if (action === 'off') return '';") < claim, 'no key, no email');
  assert.match(src, /await step\('bank statements reminder', bankStatementsReminder\)/);
});

test('the Finances card is the owner\'s only', () => {
  assert.match(src, /const bankP = canEdit\s*\n?\s*\? booksFeed\.read\(bankRange\)/);
  assert.match(src, /const bankCard = bank \? BOOKSCARD\.financeCard\(/);
});

test('the bell clears Books rows only when Books was read', () => {
  assert.match(src, /customer: \['customers'\], books: \['books'\] \}/);
  assert.match(src, /part\('books', booksP, null\)/);
  assert.match(src, /if \(b\.off\) \{ skipped\.push\('books'\); return \[\]; \}/);
  assert.match(src, /if \(!b\.data \|\| b\.stale\) throw/, 'an old copy is a failed read, not today\'s list');
});

test('the key is never given a default', () => {
  assert.match(src, /key: \(\) => String\(process\.env\.BOOKS_FEED_KEY \?\? ''\)\.trim\(\)/);
  assert.doesNotMatch(src, /BOOKS_FEED_KEY \|\| ['"`][^'"`]/);
});
