'use strict';

/* The quote link (owner 2026-12-26: "I want an automated link to the create a
 * quotes page when someone says they need a quote ... I dont have to answer 30
 * text messages"). The first text from a number new to the shop gets the quote
 * form's address back, once in 30 days; the owner's phone is not buzzed for
 * it; the text lead closes itself when the same phone sends the form.
 *
 * Every query here is also proven on a real Postgres by the e2e driver
 * ~/.local/share/jtees-e2e/run-quotelink.cjs.
 *
 * Run: node --test tests/quote-link.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Q = require('../tools/lib/quote-link');
const G = require('../tools/lib/grad-keyword');
const ANSWER = require('../tools/lib/instant-answer');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function lift(name) {
  let at = src.indexOf(`function ${name}(`);
  assert.notStrictEqual(at, -1, `${name} not found in server.js`);
  if (src.slice(at - 6, at) === 'async ') at -= 6;
  let i = src.indexOf('(', at);
  for (let paren = 0; i < src.length; i++) {
    if (src[i] === '(') paren++;
    else if (src[i] === ')' && --paren === 0) { i++; break; }
  }
  let depth = 0;
  for (i = src.indexOf('{', i); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error('unbalanced braces reading ' + name);
}

const JAN = new Date('2027-01-15T18:00:00Z');
const OCT = new Date('2026-10-15T18:00:00Z');
const BODY = ANSWER.sms(ANSWER.clean({ kind: 'buying' }), { grad: true });

test('the grad page is named only January to June', () => {
  assert.ok(Q.inGradSeason(JAN) && !Q.inGradSeason(OCT));
  assert.ok(Q.inGradSeason(new Date('2027-07-01T04:30:00Z')), 'still June 30 in Chicago');
  assert.ok(!Q.inGradSeason(new Date('2027-07-01T18:00:00Z')));
});

test('one a day per phone at most, in Chicago\'s day', () => {
  assert.strictEqual(Q.ref(new Date('2027-01-15T18:00:00Z')), 'quote-link:2027-01-15');
  assert.strictEqual(Q.ref(new Date('2027-01-16T04:30:00Z')), 'quote-link:2027-01-15', '10:30pm in Chicago');
});

function run({ inbound = [{ phone: '+13125550199', lead_id: 42, said: 'I need a price' }], status = 'sent', noteFails = false } = {}) {
  const sql = [];
  const sends = [];
  const errors = [];
  const held = [];
  const reads = [];
  const sandbox = {
    readText: async (o) => { reads.push(o); return { answer: { kind: 'buying' }, body: BODY }; },
    GRADKW: G, QLINK: Q, forwardHeldText: async (...a) => { held.push(a); return true; },
    pool: { query: async (q, args) => {
      sql.push([q, args]);
      if (/FROM sms_messages m/.test(q)) return { rows: inbound };
      if (/INSERT INTO lead_notes/.test(q) && noteFails) throw new Error('db down');
      return { rows: [], rowCount: 1 };
    } },
    sendCustomerSms: async (o) => { sends.push(o); return status; },
    reportError: async (...a) => { errors.push(a); },
    String,
  };
  vm.createContext(sandbox);
  vm.runInContext(lift('sendQuoteLinkReplies') + ';this.f = sendQuoteLinkReplies;', sandbox);
  return { f: sandbox.f, sql, sends, errors, held, reads };
}

test('the link goes under the lead rule and is noted on the lead without answering it', async () => {
  const r = run();
  assert.strictEqual(await r.f({ phone: '+13125550199' }), '1 sent');
  const o = r.sends[0];
  assert.strictEqual(o.phone, '+13125550199');
  assert.strictEqual(o.kind, 'transactional');
  assert.strictEqual(o.staffSent, true, 'a phone given is consent, only a STOP stops it');
  assert.strictEqual(o.ref, Q.ref());
  assert.strictEqual(o.msg.template, Q.TEMPLATE);
  assert.strictEqual(o.msg.body, BODY);
  assert.deepStrictEqual({ ...r.reads[0] }, { phone: '+13125550199', text: 'I need a price', fresh: true }, 'the sweep reads what they wrote');
  const note = r.sql.find(([q]) => /INSERT INTO lead_notes/.test(q));
  assert.match(note[0], /VALUES \(\$1, 'text', \$2::text, TRUE\)/, 'auto: the lead still waits for a person, no follow-ups start');
  assert.deepStrictEqual([...note[1]], [42, 'You texted: ' + BODY], 'their answer comes back onto this lead');
});

test('the webhook hands over what it already read, so a text is read once', async () => {
  const r = run();
  let n = 0;
  await r.f({ phone: '+13125550199', read: async (fresh) => { n++; assert.strictEqual(fresh, true); return { answer: { kind: 'order' }, body: 'hello' }; } });
  assert.strictEqual(n, 1);
  assert.strictEqual(r.reads.length, 0);
  assert.strictEqual(r.sends[0].msg.body, 'hello');
});

test('who gets it: only the text that made a new lead, from a number new to the shop', async () => {
  const r = run();
  await r.f({ phone: '+13125550199' });
  const [pick, args] = r.sql[0];
  assert.match(pick, /JOIN submissions s ON s\.dedupe_key = 'sms:' \|\| m\.twilio_sid AND s\.source = 'text' AND s\.dismissed_at IS NULL/,
    'the text that made the lead (textToLead keys it on the message id), not a later one on the same lead');
  assert.match(pick, /m\.kind = 'inbound' AND m\.template = 'reply' AND m\.created_at > NOW\(\) - INTERVAL '1 day'/);
  assert.match(pick, /<> ALL\(\$1::text\[\]\)/, 'not a GRAD text: that has its own reply');
  assert.match(pick, /o\.template = ANY\(\$3::text\[\]\) AND o\.status <> 'failed'\s+AND o\.created_at > m\.created_at/, 'nobody has texted them since');
  assert.match(pick, /q\.template = \$4::text AND q\.status <> 'failed'\s+AND q\.created_at > NOW\(\) - make_interval\(days => \$5::int\)/, 'once in 30 days');
  assert.match(pick, /FROM submissions o\s+WHERE o\.id <> s\.id\s+AND right\(regexp_replace\(COALESCE\(o\.phone/, 'any other enquiry from them, however old');
  assert.doesNotMatch(pick, /FROM submissions o\s+WHERE o\.id <> s\.id AND o\.created_at/, 'not only the last 30 days (code review)');
  assert.match(pick, /FROM quotes j\s+WHERE right\(regexp_replace\(COALESCE\(j\.phone/, 'a customer, however long ago');
  assert.match(pick, /FROM sms_messages p\s+WHERE p\.phone = m\.phone AND p\.kind <> 'inbound' AND p\.template <> \$4::text\s+AND p\.created_at < m\.created_at/,
    'a number the shop has texted before');
  assert.match(pick, /f\.template = \$4::text AND f\.status = 'failed'\s+AND f\.created_at > m\.created_at\) < \$6::int/);
  assert.strictEqual(JSON.stringify(args), JSON.stringify([G.WORDS, '+13125550199', [...G.ANSWERED_BY, Q.TEMPLATE], Q.TEMPLATE, Q.REPEAT_DAYS, Q.MAX_TRIES]));
  assert.strictEqual(Q.REPEAT_DAYS, 30);
});

test('a dry run only says whether one would go', async () => {
  const r = run();
  assert.strictEqual(await r.f({ phone: '+13125550199', dryRun: true }), true);
  assert.strictEqual(r.sends.length, 0);
  assert.strictEqual(await run({ inbound: [] }).f({ dryRun: true }), false);
});

test('nothing sent is neither counted nor noted; only a refusal or texting being off is reported', async () => {
  for (const [status, reported] of [['no-consent', 0], ['duplicate', 0], ['unconfigured', 1], ['failed', 1]]) {
    const r = run({ status });
    assert.strictEqual(await r.f(), '', status);
    assert.ok(!r.sql.some(([q]) => /INSERT INTO lead_notes/.test(q)), status);
    assert.strictEqual(r.errors.length, reported, status);
  }
  const off = run({ inbound: [{ phone: '+1', lead_id: 1 }, { phone: '+2', lead_id: 2 }], status: 'unconfigured' });
  await off.f();
  assert.strictEqual(off.sends.length, 1, 'texting off stops the sweep at the first phone');
});

test('the sweep forwards a held night text the link could not answer; the webhook forwards its own', async () => {
  for (const [status, forwarded] of [['no-consent', 1], ['failed', 1], ['no-phone', 1], ['duplicate', 0], ['unconfigured', 0], ['sent', 0]]) {
    const sweep = run({ status });
    await sweep.f();
    assert.strictEqual(sweep.held.length, forwarded, status);
    if (forwarded) assert.deepStrictEqual(sweep.held[0], ['+13125550199', 42]);
    const hook = run({ status });
    await hook.f({ phone: '+13125550199' });
    assert.strictEqual(hook.held.length, 0, `${status}: the webhook forwards it itself`);
  }
  const held = lift('forwardHeldText');
  assert.match(held, /s\.dismissed_at IS NULL\s+AND NOT EXISTS \(SELECT 1 FROM owner_text_forwards f WHERE f\.lead_id = s\.id\)/, 'once per lead, never twice');
  assert.match(held, /INSERT INTO owner_text_forwards/, 'so her reply goes back to them');
});

test('a note that cannot be written is reported, and the link still counts', async () => {
  const r = run({ noteFails: true });
  assert.strictEqual(await r.f(), '1 sent');
  assert.strictEqual(r.errors.length, 1);
  assert.strictEqual(r.errors[0][0], 'quote-link');
});

function runClose({ closed = [{ id: 7, description: 'how much for 40 shirts?' }], fail = false } = {}) {
  const sql = [];
  const errors = [];
  const sandbox = {
    QLINK: Q,
    pool: { query: async (q, args) => {
      sql.push([q, args]);
      if (/UPDATE submissions/.test(q)) { if (fail) throw new Error('db down'); return { rows: closed }; }
      return { rows: [], rowCount: 1 };
    } },
    reportError: async (...a) => { errors.push(a); },
    String, Number,
  };
  vm.createContext(sandbox);
  vm.runInContext(lift('closeQuoteLinkLead') + ';this.f = closeQuoteLinkLead;', sandbox);
  return { f: sandbox.f, sql, errors };
}

test('the form closes only a text lead that got the link and nothing from a person, and keeps what they texted', async () => {
  const r = runClose();
  assert.strictEqual(await r.f('(312) 555-0199', 99), 1);
  const [up, args] = r.sql[0];
  assert.match(up, /s\.source = 'text' AND s\.dismissed_at IS NULL AND s\.outcome IS NULL AND s\.id <> \$3/);
  assert.match(up, /NOT EXISTS \(SELECT 1 FROM quotes q WHERE q\.from_submission_id = s\.id\)/, 'never one with a quote');
  assert.match(up, /FROM sms_messages q WHERE q\.template = \$5 AND q\.kind <> 'inbound' AND q\.status <> 'failed'\s+AND right\(regexp_replace\(q\.phone, '\\D', '', 'g'\), 10\) = \$1 AND q\.created_at >= s\.created_at/,
    'only one the link went to, read from the text itself (a lost note does not keep it open)');
  assert.match(up, /NOT n\.auto AND n\.kind <> 'text_in'/, 'never one a person has worked');
  assert.strictEqual(args[0], '3125550199');
  assert.strictEqual(args[1], Q.CLOSED_REASON);
  assert.strictEqual(args[2], 99);
  assert.strictEqual(args[4], Q.TEMPLATE);
  const notes = r.sql.filter(([q]) => /INSERT INTO lead_notes/.test(q)).map(([, a]) => [...a]);
  assert.deepStrictEqual(notes, [[7, `${Q.CLOSED_REASON}: lead L99.`], [99, 'They texted first (lead L7): how much for 40 shirts?']]);
});

test('no phone, no close; a failure never throws into the form', async () => {
  assert.strictEqual(await runClose().f('', 99), 0);
  assert.strictEqual(await runClose().f('555-0199', 99), 0);
  const bad = runClose({ fail: true });
  assert.strictEqual(await bad.f('3125550199', 99), 0);
  assert.strictEqual(bad.errors.length, 1);
});

test('the form closes the text lead only after the duplicate checks, and not for a form that skipped the human check', () => {
  const submit = src.slice(src.indexOf("app.post('/submit'"));
  const body = submit.slice(0, submit.indexOf('\napp.', 10));
  const dup = body.indexOf('return res.json({ ok: true, duplicate: true });');
  const close = body.indexOf('closeQuoteLinkLead(s.phone, submissionId)');
  assert.ok(dup > 0 && close > dup, 'a resubmit deletes its new row: the close must not point at it');
  assert.match(body, /if \(req\.humanCheck !== 'missing'\) await closeQuoteLinkLead\(s\.phone, submissionId\);/);
  assert.strictEqual(body.split('closeQuoteLinkLead(').length, 2, 'called once');
});

test('the webhook: a new enquiry gets the link at once at any hour, the sweep retries the rest, and the owner is not buzzed for it', () => {
  const hook = src.slice(src.indexOf("app.post('/webhooks/twilio/sms'"));
  const body = hook.slice(0, hook.indexOf('\napp.', 10));
  assert.match(body, /const newEnquiry = lead\.created && !GRADKW\.isKeyword\(text\);/);
  assert.match(body, /const linkSent = newEnquiry\s+\? await sendQuoteLinkReplies\(\{ phone: from, read \}\)/);
  assert.match(body, /!linkSent && newEnquiry && !inTextingHours\(\)\s+&& !\(await saidStop\(from\)\.catch\(\(\) => true\)\)\s+&& await sendQuoteLinkReplies\(\{ phone: from, dryRun: true \}\)/,
    'a STOP number\'s night text is forwarded at once, not held for a link that cannot go');
  assert.match(body, /owner && from\.replace\(\/\\D\/g, ''\)\.slice\(-10\) !== owner && !settled && !linkLater/);
  assert.match(lift('textToLead'), /return rows\.length \? \{ lead: rows\[0\]\.id, created: true \} : \{\};/, 'only a brand-new lead is a new enquiry');
  const sweep = src.slice(src.indexOf('const runSweep = async () => {'), src.indexOf('setTimeout(runSweep, 60 * 60 * 1000);'));
  const hours = sweep.indexOf('if (inTextingHours()) {');
  const at = sweep.indexOf('quote link replies');
  assert.ok(hours > 0 && at > hours && at < sweep.indexOf('}', at), 'the sweep sends only in texting hours');
});
