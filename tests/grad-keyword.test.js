'use strict';

/* "Text us GRAD" (Grad Era 2027, owner 2026-11-28). The campaign tells families
 * to text GRAD to the shop number; before this the text was kept as a lead and
 * nobody heard back until a person answered. Now the grad questions go back
 * once a season: at once in texting hours, from the hourly sweep otherwise.
 *
 * Run: node --test tests/grad-keyword.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const G = require('../tools/lib/grad-keyword');
const { isGsm7 } = require('../tools/lib/sms-templates');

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

test('only the keyword on its own counts', () => {
  for (const t of ['GRAD', 'grad', ' Grad! ', 'GRAD2027', 'Grad 2027', 'Graduation']) assert.ok(G.isKeyword(t), t);
  for (const t of ['', 'grads', 'grad shirts for 12?', 'graduate', 'JOIN', 'STOP', null]) assert.ok(!G.isKeyword(t), String(t));
});

test('the season is next year\'s class from July on, in Chicago time', () => {
  assert.strictEqual(G.seasonYear(new Date('2026-11-29T18:00:00Z')), 2027, 'December prep is for 2027');
  assert.strictEqual(G.seasonYear(new Date('2027-06-30T18:00:00Z')), 2027);
  assert.strictEqual(G.seasonYear(new Date('2027-07-01T04:30:00Z')), 2027, 'still June 30 in Chicago');
  assert.strictEqual(G.seasonYear(new Date('2027-07-01T18:00:00Z')), 2028);
  assert.strictEqual(G.ref(new Date('2027-03-01T18:00:00Z')), 'grad-keyword:2027');
});

test('the reply asks the grad questions in two plain segments, with the shop\'s words only', () => {
  assert.ok(isGsm7(G.REPLY), G.REPLY);
  assert.ok(G.REPLY.length <= 306, `${G.REPLY.length} chars`);
  assert.match(G.REPLY, /^June's Tees: /);
  assert.match(G.REPLY, /Reply STOP to opt out\.$/);
  assert.match(G.REPLY, /jtees\.net\/graduation/);
  assert.match(G.REPLY, /name, school colors, ceremony date/);
  assert.doesNotMatch(G.REPLY, /\$|\d+ ?%|free|guarantee|same[- ]day|business days|849-1854/i, 'no prices, dates or promises');
});

function run({ inbound = [{ phone: '+13125550199' }], job = null, status = 'sent', noteFails = false } = {}) {
  const sql = [];
  const sends = [];
  const errors = [];
  const sandbox = {
    GRADKW: G, SAME_PHONE_SQL: "right(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1",
    pool: { query: async (q, args) => {
      sql.push([q, args]);
      if (/FROM sms_messages m/.test(q)) return { rows: inbound };
      if (/FROM quotes/.test(q)) return { rows: job ? [{ code: job }] : [] };
      if (/INSERT INTO lead_notes/.test(q) && noteFails) throw new Error('db down');
      return { rows: [], rowCount: 1 };
    } },
    sendCustomerSms: async (o) => { sends.push(o); return status; },
    reportError: async (...a) => { errors.push(a); },
    String,
  };
  vm.createContext(sandbox);
  vm.runInContext(lift('sendGradKeywordReplies') + ';this.f = sendGradKeywordReplies;', sandbox);
  return { f: sandbox.f, sql, sends, errors };
}

test('the reply goes once a season under the lead rule, and is noted on the lead without answering it', async () => {
  const r = run();
  assert.strictEqual(await r.f({ phone: '+13125550199' }), '1 sent');
  assert.strictEqual(r.sends.length, 1);
  const o = r.sends[0];
  assert.strictEqual(o.phone, '+13125550199');
  assert.strictEqual(o.kind, 'transactional');
  assert.strictEqual(o.staffSent, true, 'only a STOP stops it, as the lead follow-ups');
  assert.strictEqual(o.quote, null);
  assert.strictEqual(o.ref, G.ref(), 'one per phone per season');
  assert.strictEqual(o.msg.template, 'grad-keyword');
  assert.strictEqual(o.msg.body, G.REPLY);
  const [pick, args] = r.sql[0];
  assert.match(pick, /m\.kind = 'inbound' AND m\.created_at > NOW\(\) - INTERVAL '1 day'/);
  assert.match(pick, /= ANY\(\$1::text\[\]\)/);
  assert.match(pick, /\(\$2::text IS NULL OR m\.phone = \$2::text\)/);
  assert.match(pick, /o\.kind <> 'inbound' AND o\.status <> 'failed' AND o\.created_at > m\.created_at/, 'skipped once the shop has texted them since');
  assert.strictEqual(JSON.stringify(args), JSON.stringify([G.WORDS, '+13125550199']));
  const note = r.sql.find(([q]) => /INSERT INTO lead_notes/.test(q));
  assert.ok(note, 'noted on the lead');
  assert.match(note[0], /SELECT id, 'text', \$2::text, TRUE FROM submissions WHERE .* AND dismissed_at IS NULL/);
  assert.strictEqual(note[1][0], '3125550199');
  assert.strictEqual(note[1][1], 'You texted: ' + G.REPLY, 'their answer comes back onto the lead');
});

test('the sweep sends to everyone waiting; a job on the go gets it on the job, not a lead note', async () => {
  const r = run({ inbound: [{ phone: '+13125550199' }, { phone: '+17735550100' }], job: 'AB12CD' });
  assert.strictEqual(await r.f(), '2 sent');
  assert.strictEqual(r.sql[0][1][1], null, 'every phone');
  assert.ok(r.sends.every((o) => o.quote === 'AB12CD'));
  assert.ok(!r.sql.some(([q]) => /INSERT INTO lead_notes/.test(q)));
});

test('nothing sent (STOP, already sent this season, texting off) is neither counted nor noted', async () => {
  for (const status of ['no-consent', 'duplicate', 'unconfigured', 'failed']) {
    const r = run({ status });
    assert.strictEqual(await r.f(), '', status);
    assert.ok(!r.sql.some(([q]) => /INSERT INTO lead_notes/.test(q)), status);
  }
  assert.strictEqual(await run({ inbound: [] }).f(), '');
});

test('a note that cannot be written is reported, and the reply still counts', async () => {
  const r = run({ noteFails: true });
  assert.strictEqual(await r.f(), '1 sent');
  assert.strictEqual(r.errors.length, 1);
  assert.strictEqual(r.errors[0][0], 'grad-keyword');
});

test('the hourly sweep sends the rest only in texting hours', () => {
  const sweep = src.slice(src.indexOf('const runSweep = async () => {'), src.indexOf('setTimeout(runSweep, 60 * 60 * 1000);'));
  const hours = sweep.indexOf('if (inTextingHours()) {');
  const at = sweep.indexOf("await step('grad keyword replies', sendGradKeywordReplies);");
  assert.ok(hours > 0 && at > hours && at < sweep.indexOf('}', at), 'inside the texting-hours block');
});
