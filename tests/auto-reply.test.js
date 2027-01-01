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

test('the same answer once each half day per phone, in Chicago\'s day; the shop\'s closed days count', () => {
  assert.match(A.ref(new Date('2027-01-02T04:00:00Z'), 'x'), /^auto-reply:2027-01-01-pm:[0-9a-f]{10}$/);
  assert.match(A.ref(new Date('2027-01-02T06:30:00Z'), 'x'), /^auto-reply:2027-01-02-am:/);
  assert.strictEqual(A.ref(new Date(0), 'x'), A.ref(new Date(0), 'x'));
  assert.notStrictEqual(A.ref(new Date(0), 'x'), A.ref(new Date(0), 'y'), 'another answer is not a repeat');
  assert.ok(A.ref(new Date(), 'x').length <= 80, 'the column');
  assert.strictEqual(A.closedToday(new Date('2026-11-26T18:00:00Z')), true);
  assert.strictEqual(A.closedToday(new Date('2026-11-30T18:00:00Z')), false);
});

test('a tapback is not a message', () => {
  for (const t of ['Liked “Your order is ready”', 'Loved "ok"', 'Laughed at an image', 'Reacted 👍 to “See you then”', 'Emphasized “Friday”']) assert.ok(A.isTapback(t), t);
  for (const t of ['Liked the shirts, can I get 5 more?', 'I loved it', 'Questions about my order', '', 'Yes']) assert.ok(!A.isTapback(t), t);
});

async function run({ text = 'Is it ready?', lead = { quote: 'AB12CD' }, before = [], status = 'sent', callable = true,
  reading = { answer: { kind: 'order' }, body: 'Your order is here' } } = {}) {
  const sent = [], sql = [], errors = [];
  let reads = 0;
  const box = { AUTOREPLY: A, GRADKW: require('../tools/lib/grad-keyword'), QLINK: require('../tools/lib/quote-link'),
    VOICE: { callable: () => callable, isOpen: () => true },
    pool: { query: async (q, a) => { sql.push([q, a]); return { rows: /UNION ALL/.test(q) ? before : [] }; } },
    sendCustomerSms: async (o) => { sent.push(o); return status; }, reportError: async (k) => { errors.push(k); } };
  vm.createContext(box);
  const at = src.indexOf('async function sendAutoReply(');
  vm.runInContext(src.slice(at, src.indexOf('\n}\n', at) + 2), box);
  const out = await box.sendAutoReply({ phone: '+13125550199', text, lead, read: async () => { reads++; return reading; } });
  return { out, sent, sql, errors, reads };
}
const auto = (body = 'Hi!') => ({ template: 'auto-reply', body });

test('never while a person is talking to them, nor to a blocked caller or a tapback, and then the text is not even read', async () => {
  const r = await run();
  assert.strictEqual(r.sent.length, 1);
  assert.strictEqual(r.sent[0].quote, 'AB12CD', 'shown in the job\'s messages');
  assert.strictEqual(r.sent[0].staffSent, true, 'only a STOP holds it back');
  assert.strictEqual(r.sent[0].msg.body, 'Your order is here');
  assert.match(r.sql[0][0], /blocked_callers/);
  assert.deepStrictEqual([...r.sql[0][1][1]].sort(), ['auto-reply', 'grad-keyword', 'lead-text', 'manual', 'quote', 'quote-link']);
  for (const template of ['manual', 'lead-text', 'quote', 'blocked']) {
    const q = await run({ before: [{ template, body: '' }], reading: { answer: { kind: 'buying' }, body: 'x' } });
    assert.deepStrictEqual([q.sent.length, q.reads], [0, 0], template);
  }
  assert.strictEqual((await run({ text: 'Liked “ok”' })).reads, 0);
  assert.strictEqual((await run({ callable: false })).sent.length, 0);
});

test('"Hi", then "how much for 10 shirts?": the question is answered too, never twice the same, three at most', async () => {
  const buying = { answer: { kind: 'buying' }, body: 'Shirts are here' };
  assert.strictEqual((await run({ before: [auto()], reading: buying })).sent.length, 1);
  assert.strictEqual((await run({ before: [{ template: 'quote-link', body: 'Shirts are here' }], reading: buying })).sent.length, 0, 'the same words');
  assert.strictEqual((await run({ before: [auto('a'), auto('b'), auto('c')], reading: buying })).reads, 0, 'three');
  for (const kind of ['thanks', 'greeting', 'person', 'order', 'visit']) {
    assert.strictEqual((await run({ before: [auto()], reading: { answer: { kind }, body: 'y' } })).sent.length, 0, kind);
  }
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
