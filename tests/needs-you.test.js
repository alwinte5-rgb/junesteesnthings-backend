'use strict';

/* What is waiting on June, one list (tools/lib/needs-you.js, 2027-01-01).
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const NEEDS = require('../tools/lib/needs-you');

const NOW = Date.parse('2027-01-08T18:00:00Z'), HOUR = 3600000;
const alert = (ref, over = {}) => ({ ref, group: 'customers', tone: 'amber', icon: 'check', title: ref, sub: '', href: '/admin/x', ...over });
const refs = (d) => NEEDS.rows(d, { now: NOW }).map((r) => r.ref);

test('the order June works in: a chargeback, a rush, someone waiting over a day, then what can wait', () => {
  const order = refs({
    reviews: { n: 2 }, taxToSettle: { n: 1, of: [5] }, leads: { n: 1, oldest: new Date(NOW - HOUR) },
    disputes: [{ id: 'dp_1', amount: 64.5, href: '/a' }], rush: [{ ref: 'R', code: 'R', name: 'Ann', sub: 'Rush', href: '/r' }],
    alerts: [alert(`reply:Q1:${NOW - HOUR}`), alert(`reply:Q2:${NOW - 50 * HOUR}`), alert(`proof-ok:Q3:${NOW - HOUR}`)],
    asks: [{ id: 7, kind: 'lead_email', requested_by: 1, created_at: new Date(NOW), payload: { text: 'Hi' } }],
  });
  assert.deepStrictEqual(order, ['dispute:dp_1', 'rush:R', `reply:Q2:${NOW - 50 * HOUR}`, `proof-ok:Q3:${NOW - HOUR}`, 'ask:7', `reply:Q1:${NOW - HOUR}`, 'leads', 'reviews', 'tax']);
});

test('an approved proof is green with Start job, and one job is one row', () => {
  const ok = alert(`proof-ok:Q3:${NOW}`);
  const [row] = NEEDS.rows({ alerts: [ok] }, { now: NOW });
  assert.deepStrictEqual([row.tone, row.label], ['green', 'Start job']);
  const late = NEEDS.rows({ alerts: [ok], late: [{ code: 'Q3', name: 'Ann', sub: 'Printing was due Jan 5', href: '/q3' }] }, { now: NOW });
  assert.strictEqual(late.length, 1, 'approved and late is one row');
  assert.match(late[0].sub, /approved the proof.*Printing was due Jan 5/);
  const rush = NEEDS.rows({ alerts: [ok], rush: [{ ref: 'Q3', code: 'Q3', name: 'Ann', sub: 'by Jan 9', href: '/q3' }], late: [{ code: 'Q3', name: 'Ann', sub: 'x', href: '/q3' }] }, { now: NOW });
  assert.strictEqual(rush.length, 1, 'and so is a rush that is approved and late');
  assert.strictEqual(rush[0].label, 'Start job');
});

test('a passed date is said on the job\'s own row, and never adds one (deadline alerts are off, June 2026-11-05)', () => {
  const pastDue = { Q3: 'Dec 31', Q9: 'Dec 30' };
  const rows = NEEDS.rows({ alerts: [alert(`proof-ok:Q3:${NOW}`)], pastDue }, { now: NOW });
  assert.strictEqual(rows.length, 1, 'Q9 has no row');
  assert.match(rows[0].sub, /Its date, Dec 31, has passed\./);
  assert.strictEqual(rows[0].tone, 'green');
});

test('something sent back that only June can decide is on the list, with the question', () => {
  const rows = NEEDS.rows({ sentBack: [{ id: 7, name: 'Camp mug', note: 'Too small', outcome: 'Keep it or drop it?', created_at: new Date(NOW) }] }, { now: NOW });
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual([rows[0].group, rows[0].title, rows[0].sub, rows[0].href], ['ok', 'Needs your decision: Camp mug', 'Keep it or drop it?', '/admin/send-backs']);
});

test('news about the team is not waiting on June', () => {
  const alerts = ['task-late:4', 'idle:1:2027-01-04', 'agreement:3', 'moveup:2:supervised', 'tp-missing:1:2026-12-28'].map((ref) => alert(ref, { group: 'team' }));
  assert.deepStrictEqual(refs({ alerts }), []);
  assert.strictEqual(NEEDS.teamNews(alerts).length, 5, 'it is on Team reports');
  const both = [...alerts, alert('approve:1:2026-12-28', { group: 'hours' }), alert('signoff:3:x', { group: 'training' })];
  assert.strictEqual(NEEDS.rows({ alerts: both }, { now: NOW }).length + NEEDS.teamNews(both).length, both.length, 'every alert is on exactly one of the two');
});

test('two chargebacks are two rows: a Stripe id is words, not a number', () => {
  const list = refs({ disputes: [{ id: 'dp_1', amount: 5, href: '/a' }, { id: 'dp_2', amount: 5, href: '/b' }] });
  assert.deepStrictEqual(list, ['dispute:dp_1', 'dispute:dp_2']);
});

test('a request cut off by a restart is red and near the top; a kind this list has not met still shows', () => {
  const [cut, odd] = NEEDS.rows({ asks: [{ id: 2, kind: 'toString', requested_by: 1, payload: null }, { id: 1, kind: 'message', interrupted: true, payload: {} }] }, { now: NOW });
  assert.deepStrictEqual([cut.ref, cut.tone], ['ask:1', 'red']);
  assert.match(odd.title, /needs your OK/);
});

test('a note that became a Mailbox conversation is counted there, not twice', () => {
  assert.deepStrictEqual(refs({ alerts: [alert('note:5', { group: 'team', threaded: true }), alert('note:6', { group: 'team' })] }), ['note:6']);
});

test('every row has a group on the page, a button and a back-office link', () => {
  const rows = NEEDS.rows({ leads: { n: 2 }, ship: { n: 1, oldest: 1 }, toStart: { n: 1 }, leftCheckouts: { n: 1 }, certificates: { n: 1 }, reviews: { n: 1 }, taxToSettle: { n: 1, of: [5] },
    unapplied: [{ id: 1, amount: 5 }], deliveredOwing: [{ code: 'A', owes: 1, href: '/admin/production/A' }], help: [{ id: 4, name: 'Ely', words: 'Which folder?' }] }, { now: NOW });
  assert.strictEqual(rows.length, 10);
  for (const r of rows) {
    assert.ok(Object.hasOwn(NEEDS.GROUPS, r.group), r.ref);
    assert.ok(r.label && /^\/admin(\/|$)/.test(r.href), `${r.ref} ${r.href}`);
  }
  const g = NEEDS.byGroup(rows);
  assert.strictEqual(g.customers.length + g.ok.length + g.money.length, rows.length, 'the page shows as many as the bell counts');
});
