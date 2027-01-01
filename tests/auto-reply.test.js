'use strict';
/* Every text to the shop is answered at once (owner, 2027-01-01). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const A = require('../tools/lib/auto-reply');
const { isGsm7 } = require('../tools/lib/sms-templates');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('the words: plain, two segments at most, the hours when closed, never a price or a code', () => {
  for (const open of [true, false]) for (const customer of [true, false]) {
    const b = A.body({ open, customer });
    assert.ok(isGsm7(b) && b.length <= 306, b.length + ': ' + b);
    assert.match(b, /^June's Tees: Thanks for your text!/);
    assert.match(b, /Reply STOP to opt out\.$/);
    assert.strictEqual(/closed right now.*Mon-Fri 10:30am-6pm/.test(b), !open);
    assert.strictEqual(/quote form|contact/.test(b), !customer, 'a customer with an order is not sent to the quote form');
    assert.doesNotMatch(b, /\$|%|code/i);
  }
});

test('one each half day per phone, in Chicago\'s day; the shop\'s closed days count', () => {
  assert.strictEqual(A.ref(new Date('2027-01-02T04:00:00Z')), 'auto-reply:2027-01-01-pm');
  assert.strictEqual(A.ref(new Date('2027-01-02T06:30:00Z')), 'auto-reply:2027-01-02-am');
  assert.strictEqual(A.closedToday(new Date('2026-11-26T18:00:00Z')), true);
  assert.strictEqual(A.closedToday(new Date('2026-11-30T18:00:00Z')), false);
});

test('a tapback is not a message', () => {
  for (const t of ['Liked “Your order is ready”', 'Loved "ok"', 'Laughed at an image', 'Reacted 👍 to “See you then”', 'Emphasized “Friday”']) assert.ok(A.isTapback(t), t);
  for (const t of ['Liked the shirts, can I get 5 more?', 'I loved it', 'Questions about my order', '', 'Yes']) assert.ok(!A.isTapback(t), t);
});

async function run({ text = 'Is it ready?', lead = { quote: 'AB12CD' }, recent = false, status = 'sent', callable = true } = {}) {
  const sent = [], sql = [], errors = [];
  const box = { AUTOREPLY: A, GRADKW: require('../tools/lib/grad-keyword'), QLINK: require('../tools/lib/quote-link'),
    VOICE: { callable: () => callable, isOpen: () => true },
    pool: { query: async (q, a) => { sql.push([q, a]); return { rows: /UNION ALL/.test(q) && recent ? [{}] : [] }; } },
    sendCustomerSms: async (o) => { sent.push(o); return status; }, reportError: async (k) => { errors.push(k); } };
  vm.createContext(box);
  const at = src.indexOf('async function sendAutoReply(');
  vm.runInContext(src.slice(at, src.indexOf('\n}\n', at) + 2), box);
  const out = await box.sendAutoReply({ phone: '+13125550199', text, lead });
  return { out, sent, sql, errors };
}

test('sent once per conversation: not after a person or another automatic answer, a blocked caller or a tapback', async () => {
  const r = await run();
  assert.strictEqual(r.sent.length, 1);
  assert.strictEqual(r.sent[0].quote, 'AB12CD', 'shown in the job\'s messages');
  assert.strictEqual(r.sent[0].staffSent, true, 'only a STOP holds it back');
  assert.match(r.sql[0][0], /blocked_callers/);
  assert.deepStrictEqual([...r.sql[0][1][1]].sort(), ['auto-reply', 'grad-keyword', 'lead-text', 'manual', 'quote', 'quote-link']);
  assert.strictEqual((await run({ recent: true })).sent.length, 0);
  assert.strictEqual((await run({ text: 'Liked “ok”' })).sent.length, 0);
  assert.strictEqual((await run({ callable: false })).sent.length, 0);
});

test('on a lead it is an automatic note, so the lead still waits for a person; a refusal is reported', async () => {
  const r = await run({ lead: { lead: 7 } });
  const note = r.sql.find(([q]) => /INSERT INTO lead_notes/.test(q));
  assert.match(note[0], /auto\) VALUES \(\$1, 'text', \$2::text, TRUE\)/);
  assert.strictEqual(note[1][0], 7);
  assert.deepStrictEqual((await run({ status: 'failed' })).errors, ['auto-reply']);
  assert.ok(!(await run({ lead: { lead: 7 }, status: 'no-consent' })).sql.some(([q]) => /lead_notes/.test(q)));
});

test('an automatic answer never makes a waiting customer look answered', () => {
  const at = src.indexOf('const UNANSWERED_REPLIES_SQL');
  assert.match(src.slice(at, at + 2200), /FILTER \(WHERE what = 'manual' AND status NOT IN/);
  assert.match(src, /template <> 'call' AND template <> 'auto-reply'\) m/, 'the board\'s "last message from us"');
});
