'use strict';

/* Clearing June's list many at once (tools/lib/needs-clear.js, 2027-01-01).
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const CLEAR = require('../tools/lib/needs-clear');
const NEEDS = require('../tools/lib/needs-you');
const STAFF = require('../tools/lib/staff');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const NOW = Date.parse('2027-01-08T18:00:00Z'), DAY = 86400000;
const row = (ref, over = {}) => ({ ref, title: ref, at: NOW - 10 * DAY, ...over });
const refs = (list) => list.map((r) => r.ref);

/** shop_settings in memory, asked the way needs-clear.js asks it. */
function fakePool(value = null, { failOn = null } = {}) {
  const p = { value, log: [] };
  const query = async (sql, args) => {
    p.log.push(sql.trim().split(/\s+/)[0]);
    if (failOn && failOn.test(sql)) throw new Error('database down');
    if (/^INSERT/.test(sql)) { if (p.value === null) p.value = {}; return { rows: [] }; }
    if (/^SELECT/.test(sql)) return { rows: p.value === null ? [] : [{ value: JSON.parse(JSON.stringify(p.value)) }] };
    if (/^UPDATE/.test(sql)) p.value = JSON.parse(args[1]);
    return { rows: [] };
  };
  p.query = query;
  p.connect = async () => ({ query, release: () => p.log.push('release') });
  return p;
}

test('what June ticks goes, everything else stays, and it can all come back', async () => {
  const pool = fakePool();
  const list = [row('reply:Q1:1'), row('reply:Q2:2'), row('ask:7'), row('held:Q9:3')];
  await CLEAR.clear(pool, CLEAR.picked(list, [CLEAR.valueOf(list[0]), CLEAR.valueOf(list[2])]), { now: NOW });
  let now = CLEAR.split(list, await CLEAR.read(pool));
  assert.deepStrictEqual([refs(now.rows), refs(now.cleared)], [['reply:Q2:2', 'held:Q9:3'], ['reply:Q1:1', 'ask:7']]);
  assert.strictEqual(await CLEAR.putBack(pool, 'ask:7'), 1);
  assert.strictEqual(await CLEAR.putBack(pool, 'ask:7'), 0, 'twice is not a second one');
  now = CLEAR.split(list, await CLEAR.read(pool));
  assert.deepStrictEqual(refs(now.cleared), ['reply:Q1:1']);
  await CLEAR.putBack(pool);
  assert.strictEqual(CLEAR.split(list, await CLEAR.read(pool)).cleared.length, 0);
});

test('a new message after a cleared one is on the list', async () => {
  const pool = fakePool();
  await CLEAR.clear(pool, [row('reply:Q1:1000')], { now: NOW });
  const kept = await CLEAR.read(pool);
  assert.deepStrictEqual(refs(CLEAR.split([row('reply:Q1:1000'), row('reply:Q1:2000')], kept).rows), ['reply:Q1:2000']);
});

test('a row that counts several comes back for a new one, not when one is dealt with', async () => {
  const pool = fakePool();
  await CLEAR.clear(pool, [row('leads', { of: ['4', '9:reply:1', '12'] })], { now: NOW });
  const kept = await CLEAR.read(pool);
  const on = (of) => CLEAR.split([row('leads', { of })], kept).rows.length === 1;
  assert.strictEqual(on(['4', '9:reply:1', '12']), false);
  assert.strictEqual(on(['4']), false, 'two were answered');
  assert.strictEqual(on(['4', '13']), true, 'a new lead');
  assert.strictEqual(on(['9:reply:2']), true, 'the same lead wrote again');
});

test('a row that changed after the page was opened is not cleared unseen', () => {
  const seen = row('leads', { of: ['4'] });
  assert.strictEqual(CLEAR.picked([row('leads', { of: ['4', '5'] })], [CLEAR.valueOf(seen)]).length, 0);
  assert.strictEqual(CLEAR.picked([row('leads', { of: ['4'] })], [CLEAR.valueOf(seen)]).length, 1);
});

test('a chargeback cannot be cleared, and nothing the page did not offer is taken', () => {
  const list = [row('dispute:dp_1'), row('reply:Q1:1')];
  assert.deepStrictEqual(CLEAR.picked(list, list.map(CLEAR.valueOf)).map((r) => r.ref), ['reply:Q1:1']);
  assert.strictEqual(CLEAR.split([list[0]], { 'dispute:dp_1': { of: [] } }).rows.length, 1, 'not even from the record');
  for (const bad of [undefined, null, '', 'reply:Q1:1', ['constructor~0'], { 0: 'x' }, [{ a: 1 }], 'x'.repeat(5000)]) assert.deepStrictEqual(CLEAR.picked(list, bad), []);
  assert.strictEqual(CLEAR.picked(list, { 0: CLEAR.valueOf(list[1]) }).length, 1, 'a long list of ticks can arrive as an object');
  assert.strictEqual(CLEAR.split([row('constructor'), row('toString')], {}).rows.length, 2, 'a name every object has is not "cleared"');
});

test('"older than a week" leaves out hours (pay) and what has no time on it', () => {
  assert.strictEqual(CLEAR.isOld(row('reply:Q1:1'), NOW), true);
  assert.strictEqual(CLEAR.isOld(row('reply:Q1:1', { at: NOW - 6 * DAY }), NOW), false);
  assert.strictEqual(CLEAR.isOld(row('approve:3:2026-12-14'), NOW), false);
  assert.strictEqual(CLEAR.isOld(row('rush:Q1', { at: 0 }), NOW), false);
  const at = (d) => NEEDS.rows(d, { now: NOW })[0].at;
  assert.strictEqual(at({ alerts: [{ ref: 'note:5', group: 'team', title: 'x', at: 123 }] }), 123, 'a note knows when it was written');
  assert.strictEqual(at({ alerts: [{ ref: 'held:Q1:456', group: 'approvals', title: 'x' }] }), 456);
});

test('what was dealt with is forgotten, unless part of the list could not be read', async () => {
  const pool = fakePool({ 'ask:1': { of: [], at: 1 }, 'reply:Q1:1': { of: [], at: 1 } });
  await CLEAR.clear(pool, [row('ask:2')], { now: NOW });
  assert.deepStrictEqual(Object.keys(pool.value).sort(), ['ask:1', 'ask:2', 'reply:Q1:1']);
  await CLEAR.clear(pool, [row('ask:3')], { waiting: [row('ask:2'), row('ask:3'), row('reply:Q1:1')], now: NOW });
  assert.deepStrictEqual(Object.keys(pool.value).sort(), ['ask:2', 'ask:3', 'reply:Q1:1'], 'ask 1 was decided');
  const post = src.slice(src.indexOf("app.post('/admin/approvals-clear', requireAdmin")).slice(0, 1400);
  assert.match(post, /waiting: waiting\.failed\.length \? null : \[\.\.\.waiting\.rows, \.\.\.waiting\.cleared\]/);
});

test('sales tax to settle comes back for a new payment, even when the count is the same', () => {
  const tax = (of) => NEEDS.rows({ taxToSettle: { n: of.length, of } }, { now: NOW })[0];
  const kept = { tax: { of: ['4', '5', '6'], at: 1 } };
  assert.strictEqual(CLEAR.isCleared(tax([5, 6]), kept), true);
  assert.strictEqual(CLEAR.isCleared(tax([5, 6, 9]), kept), false);
  assert.match(src.slice(src.indexOf('async function taxToSettle()')).slice(0, 700), /SELECT id FROM unlinked_payments WHERE tax_portion IS NULL/);
});

test('a write that fails is undone and says so', async () => {
  const pool = fakePool({ 'ask:1': { of: [], at: 1 } }, { failOn: /^UPDATE/ });
  await assert.rejects(CLEAR.clear(pool, [row('ask:2')], { now: NOW }), /database down/);
  assert.deepStrictEqual(pool.log.slice(-2), ['ROLLBACK', 'release']);
  assert.deepStrictEqual(Object.keys(pool.value), ['ask:1']);
});

test('only June clears it, and it is off every count of the list', () => {
  for (const p of ['/admin/approvals-clear', '/admin/approvals-clear/undo']) {
    assert.strictEqual(STAFF.permForRoute('POST', p), 'owner');
    assert.match(src.slice(src.indexOf(`app.post('${p}', requireAdmin`)).slice(0, 160), /if \(!isOwner\(\)\) return res\.status\(403\)/);
  }
  const read = src.slice(src.indexOf('async function readNeedsYou(')).slice(0, 9500);
  assert.match(read, /mine\('what you cleared', \(\) => NEEDSCLEAR\.read\(pool\), \{\}\)/, 'a helper sees everything; an unread record hides nothing');
  assert.match(read, /const \{ rows, cleared \} = NEEDSCLEAR\.split\(every, kept\)/);
  assert.match(src.slice(src.indexOf('async function approvalsWaiting(')).slice(0, 1500), /NEEDSCLEAR\.split\(rows, kept\)\.rows\.length/, 'the morning email and the Team page');
  assert.match(src.slice(src.indexOf('async function sendWatchDigest(')).slice(0, 1500), /NEEDSCLEAR\.isCleared/, 'the watch email');
  const post = src.slice(src.indexOf("app.post('/admin/approvals-clear', requireAdmin")).slice(0, 1400);
  assert.ok(post.indexOf('await NEEDSCLEAR.clear(') > 0 && post.indexOf('await NEEDSCLEAR.clear(') < post.indexOf('needsYouReset()'), 'the bell counts again');
  assert.doesNotMatch(post, /sendEmail|sendSms|UPDATE|DELETE/, 'nothing is sent or changed');
});
