/* Snooze a quote to a date (owner, 2026-12-27). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../tools/lib/quote-snooze');
const F = require('../tools/lib/followups');
const STAFF = require('../tools/lib/staff');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const after = (needle, n) => { const i = src.indexOf(needle); assert.ok(i > -1, needle); return src.slice(i, i + n); };
const TODAY = '2027-01-10';
const dayOf = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
const q = (o = {}) => ({ status: 'sent', paid_amount: '0', snoozed_until: '2027-03-01', snoozed_at: '2027-01-05T18:00:00Z', ...o });
const st = (o, c, today = TODAY) => S.state(q(o), c, { today, dayOf });

test('the picked day: a real date, after today, within a year', () => {
  assert.deepStrictEqual(S.pick(' 2027-01-11 ', TODAY), { ok: true, until: '2027-01-11' });
  assert.ok(S.pick('2028-01-11', TODAY).ok, 'a year out');
  for (const bad of ['', null, undefined, ['2027-02-01'], '2027-02-30', '02/01/2027', TODAY, '2027-01-09', '2028-01-12', '9999-12-31']) {
    assert.strictEqual(S.pick(bad, TODAY).ok, false, String(bad));
  }
});

test('hidden until its day, then due until somebody contacts them', () => {
  assert.strictEqual(st({}), 'snoozed');
  assert.strictEqual(st({ status: 'expired' }), 'snoozed', 'outlives the good-through date');
  assert.strictEqual(st({}, {}, '2027-03-01'), 'due', 'on the day');
  assert.strictEqual(st({ status: 'expired' }, { last_out: '2027-01-04T18:00:00Z' }, '2027-03-05'), 'due', 'an old message does not count');
  assert.strictEqual(st({}, { last_out: '2027-03-01T15:00:00Z' }, '2027-03-02'), 'none', 'contacted that day');
  assert.strictEqual(st({}, { last_out: '2027-03-01T04:00:00Z' }, '2027-03-02'), 'due', '10pm the night before, in Chicago');
});

test('they write back early: due at once, snoozed again once answered', () => {
  assert.strictEqual(st({}, { last_in: '2027-01-08T18:00:00Z' }), 'due');
  assert.strictEqual(st({}, { last_in: '2027-01-08T18:00:00Z', last_out: '2027-01-08T19:00:00Z' }), 'snoozed');
  assert.strictEqual(st({}, { last_in: '2027-01-04T18:00:00Z' }), 'snoozed', 'the "call me in March" itself');
  assert.strictEqual(st({ status: 'changes' }), 'due', 'a change request waits on the shop');
});

test('never holds a quote that is not waiting on the customer', () => {
  for (const o of [{ snoozed_until: null }, { accepted_at: new Date() }, { cancelled_at: new Date() }, { paid_amount: '20.00' }, { status: 'held' }, { status: 'draft' }]) {
    assert.strictEqual(st(o), 'none', JSON.stringify(o));
  }
  for (const s of ['sent', 'viewed', 'expired']) assert.ok(S.canSnooze({ status: s, paid_amount: '0' }), s);
  for (const o of [{ status: 'held' }, { status: 'draft' }, { status: 'changes' }, { status: 'sent', accepted_at: 1 }, { status: 'sent', cancelled_at: 1 }, { status: 'sent', paid_amount: '5' }]) {
    assert.ok(!S.canSnooze(o), JSON.stringify(o));
  }
  assert.strictEqual(S.ymd(new Date(2027, 2, 1)), '2027-03-01', 'a DATE as node-postgres hands it over');
});

test('no automatic follow-up on a snoozed quote, and the job page does not promise one', () => {
  const sweep = after('async function sendQuoteFollowUps(', 2600);
  assert.match(sweep, /AND snoozed_until IS NULL\s+AND status IN/);
  assert.match(sweep, /followed_up_at IS NULL AND snoozed_until IS NULL', \[q\.id\]/, 'nor one snoozed since the SELECT');
  const base = { status: 'sent', email: 'a@b.co', created_at: '2027-01-08T18:00:00Z', sent_to_customer_at: '2027-01-08T18:00:00Z' };
  const now = new Date('2027-01-09T18:00:00Z');
  assert.deepStrictEqual(F.upcomingReminders(base, { now }).map((r) => r.key), ['follow-up']);
  assert.deepStrictEqual(F.upcomingReminders({ ...base, snoozed_until: new Date(2027, 2, 1) }, { now }), []);
});

test('the route is staff-gated and checks the quote as it is now; a follow-up that went ends the snooze', () => {
  const r = after("app.post('/admin/quote/:code/snooze', requireAdmin", 3000);
  assert.match(r, /QUOTE_CODE_RE\.test\(code\)/);
  assert.match(r, /accepted_at IS NULL AND cancelled_at IS NULL AND COALESCE\(paid_amount, 0\) <= 0\s+AND status IN \('sent', 'viewed', 'expired'\)/);
  assert.strictEqual(STAFF.ROUTES['POST /admin/quote/:code/snooze'], 'quotes.manage');
  assert.match(r, /snoozed_at = NULL,\s+followed_up_at = COALESCE\(followed_up_at, NOW\(\)\),\s+reminders_skipped = CASE WHEN followed_up_at IS NULL/, 'waking it never sets off the automatic follow-up');
  const fu = after("app.post('/admin/quote/:code/follow-up'", 4600);
  assert.ok(fu.indexOf('if (!said.length)') < fu.indexOf('snoozed_until = NULL'), 'cleared only once something was sent');
});

test('the board: due ones on top, snoozed ones behind a link, neither in another group', () => {
  const b = after('async function renderBoard(', 64000);
  assert.ok(b.indexOf("group('Back from snooze'") < b.indexOf("group('New enquiries'"));
  assert.match(b, /isQuoteExpired\(q\) && !onSnooze\.has\(q\)\);/);
  assert.strictEqual((b.match(/!onSnooze\.has\(q\)/g) || []).length, 2, 'the open and the expired groups both leave them out');
  assert.match(b, /showSnoozed \? group\('Snoozed'/);
});
