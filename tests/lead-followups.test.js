'use strict';

/* Automatic lead follow-ups (owner, 2026-11-12: "they need to be sent out").
 * Run: node --test tests/*.test.js */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../tools/lib/lead-followups');
const INBOUND = require('../tools/lib/inbound-email');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

const DAY = 86400000;
const NOW = Date.parse('2026-11-20T15:00:00Z');
const ago = (d) => new Date(NOW - d * DAY);
const phone = (p) => (String(p || '').replace(/\D/g, '').length >= 10 ? '+1' + String(p).replace(/\D/g, '').slice(-10) : null);
const lead = (o = {}) => ({ id: 1, name: 'Maria', email: 'm@x.com', phone: '', lead_status: 'contacted',
  outcome: null, dismissed_at: null, first_response_at: ago(3), lead_fu1_at: null, lead_fu2_at: null, ...o });
const ours = (d) => ({ kind: 'email', body: 'Emailed "Hi":\nhello', created_at: ago(d) });

test('follow-up 1 goes 2 days after our last word, not before, and not on old conversations', () => {
  assert.strictEqual(F.decide(lead({ first_response_at: ago(1) }), null, NOW, phone), null);
  assert.strictEqual(F.decide(lead({ first_response_at: ago(2) }), null, NOW, phone).step, 'first');
  assert.strictEqual(F.decide(lead({ first_response_at: ago(15) }), null, NOW, phone), null, 'older than 14 days: left alone');
  assert.strictEqual(F.decide(lead({ first_response_at: ago(10) }), ours(1), NOW, phone), null, 'our later note restarts the clock');
});

test('follow-up 2 three days after the first, then let go three days after that', () => {
  assert.strictEqual(F.decide(lead({ first_response_at: ago(6), lead_fu1_at: ago(2) }), ours(6), NOW, phone), null);
  assert.strictEqual(F.decide(lead({ first_response_at: ago(6), lead_fu1_at: ago(3) }), ours(6), NOW, phone).step, 'second');
  assert.strictEqual(F.decide(lead({ first_response_at: ago(9), lead_fu1_at: ago(6), lead_fu2_at: ago(2) }), ours(9), NOW, phone), null);
  assert.strictEqual(F.decide(lead({ first_response_at: ago(9), lead_fu1_at: ago(6), lead_fu2_at: ago(3) }), ours(9), NOW, phone).step, 'let_go');
});

test('their reply stops it: the next word is ours', () => {
  const textBack = { kind: 'text_in', body: 'Yes still interested', created_at: ago(3) };
  const emailBack = { kind: 'email_in', body: 'They emailed: Re: shirts\nyes', created_at: ago(3) };
  assert.strictEqual(F.decide(lead({ first_response_at: ago(5) }), textBack, NOW, phone), null);
  assert.strictEqual(F.decide(lead({ first_response_at: ago(5), lead_fu1_at: ago(4) }), emailBack, NOW, phone), null);
  assert.ok(!F.isInbound({ kind: 'text', body: 'You texted: hi' }));
  assert.ok(!F.isInbound({ kind: 'text', body: 'You replied: Sure, how many?' }), "the owner's relayed reply is the shop's word");
  assert.ok(!F.isInbound({ kind: 'text', body: 'Sent the size chart' }), 'a text the shop logs by hand is the shop\'s, whatever it says');
  assert.ok(F.isInbound({ kind: 'text_in', body: 'You texted me?' }), 'their text is theirs, whatever it says');
  assert.ok(!F.isInbound({ kind: 'email', body: 'Emailed "x":\ny' }));
  assert.ok(F.isInbound({ kind: 'email_in', body: 'They emailed: Re\nyes' }));
  assert.strictEqual(F.decide(lead({ first_response_at: ago(5) }), { kind: 'text', body: 'You replied: ok', created_at: ago(3) }, NOW, phone).step, 'first');
});

test('we answered again after a follow-up: a new round, from our answer', () => {
  const l = lead({ first_response_at: ago(10), lead_fu1_at: ago(7) });
  assert.strictEqual(F.decide(l, ours(1), NOW, phone), null);
  assert.strictEqual(F.decide(l, ours(2), NOW, phone).step, 'first');
});

test('never for new, quoted, decided or unreachable leads', () => {
  for (const o of [{ lead_status: 'new' }, { lead_status: 'quoted' }, { outcome: 'won' }, { dismissed_at: ago(1) },
    { email: '', phone: '' }, { email: 'not-an-email', phone: '12' }]) {
    assert.strictEqual(F.decide(lead(o), null, NOW, phone), null, JSON.stringify(o));
  }
  assert.strictEqual(F.decide(lead({ email: '', phone: '(312) 555-0100' }), null, NOW, phone).step, 'first', 'phone only is enough');
});

test('the messages: first name, no prices, texts fit, the second says it closes', () => {
  const one = F.messages('first', { name: 'maria lopez', description: 'Shirts' });
  const two = F.messages('second', { name: '' });
  assert.match(one.text, /^Hi Maria, just following up/);
  assert.match(one.email.body, /^Hi Maria,/);
  assert.match(two.text, /^Hi, we haven't heard back, so we'll close your request/);
  assert.match(two.email.subject, /^Closing your request/);
  for (const t of [one.text, two.text, one.email.body, two.email.body]) assert.ok(!/\$\d/.test(t));
  const sms = F.smsBody(one.text);
  assert.match(sms, /^June's Tees: Hi Maria, .* jtees\.net Reply STOP to opt out\.$/);
  assert.ok(sms.length <= 300);
});

test('a lead that texted us stays open, so the second message never says it closes', () => {
  const two = F.messages('second', { name: 'myla jones', texted: true });
  assert.match(two.text, /^Hi Myla, your request is still open\./);
  assert.match(two.email.subject, /is still open$/);
  assert.match(two.email.body, /^Hi Myla,\n\nYour request is still open\./);
  assert.ok(!/clos(e|ing)/i.test([two.text, two.email.subject, two.email.body].join(' ')));
  assert.ok(F.smsBody(two.text).length <= 160, 'one text, not two');
  assert.match(F.messages('second', { name: 'caller', texted: true }).text, /^Hi, your request is still open/);
  const one = { name: 'Myla', description: 'Shirts' };
  assert.deepStrictEqual(F.messages('first', { ...one, texted: true }), F.messages('first', one), 'the first is the same for everyone');
  assert.match(F.messages('second', { name: 'Myla', texted: false }).text, /we'll close your request/, 'a lead that never texted is let go, and told so');
  /* The job has to pass it on, or every lead is told it closes. */
  const job = src.slice(src.indexOf('async function sendLeadFollowUps('), src.indexOf('/** The leads nobody has answered'));
  assert.match(job, /\$\{LEAD_TEXTED\} AS texted/);
  assert.match(job, /LEADFU\.messages\(due\.step, l,/);
});

test('the card line says what went and what is next, and not what will not happen', () => {
  const fmt = (t) => new Date(t).toISOString().slice(5, 10);
  assert.strictEqual(F.cardLine(lead(), null, fmt), '');
  assert.match(F.cardLine(lead({ lead_fu1_at: ago(1) }), null, fmt), /^Follow-up 1 sent 11-19 · follow-up 2 11-22 if no reply$/);
  assert.match(F.cardLine(lead({ first_response_at: ago(7), lead_fu1_at: ago(4), lead_fu2_at: ago(1) }), null, fmt), /^Follow-up 2 sent 11-19 · let go 11-22 if no reply$/);
  assert.match(F.cardLine(lead({ first_response_at: ago(6), lead_fu1_at: ago(3) }), { kind: 'text_in', body: 'yes', created_at: ago(2) }, fmt), /They replied .* paused/);
  assert.match(F.cardLine(lead({ lead_fu1_at: ago(1), lead_fu_fails: 3, lead_fu_round_at: ago(3) }), null, fmt), /stopped: the sends kept failing/);
  assert.strictEqual(F.cardLine(lead({ first_response_at: ago(8), lead_fu1_at: ago(5) }), ours(1), fmt), '', 'we answered again: the old round is not shown');
});

test('one anchor rule for the job and the card', () => {
  assert.strictEqual(F.anchorOf(lead({ first_response_at: ago(5) }), ours(2)), ago(2).getTime());
  assert.strictEqual(F.anchorOf(lead({ first_response_at: ago(5) }), null), ago(5).getTime());
});

test('three failed sends in a row stop the follow-ups for that lead', () => {
  const r = ago(3);   // lead() answers 3 days ago: this round
  assert.strictEqual(F.decide(lead({ lead_fu_fails: 2, lead_fu_round_at: r }), null, NOW, phone).step, 'first');
  assert.strictEqual(F.decide(lead({ lead_fu_fails: 3, lead_fu_round_at: r }), null, NOW, phone), null);
  assert.strictEqual(F.decide(lead({ first_response_at: ago(9), lead_fu_fails: 3, lead_fu_round_at: ago(9) }), ours(2), NOW, phone).step, 'first',
    'a new word from us is a new round: the old failures do not stop it');
});

test('internal notes are not the conversation', () => {
  assert.ok(!F.CONVERSATION_KINDS.includes('note'));
  assert.ok(F.CONVERSATION_KINDS.includes('email_in') && F.CONVERSATION_KINDS.includes('text_in'));
  const ttl = src.slice(src.indexOf('async function textToLead('), src.indexOf('/* Their name, if they have ever given it to us'));
  assert.match(ttl, /VALUES \(\$1, 'text_in', \$2\)/, 'their text back is kept as text_in');
});

test('lead reply addresses round-trip and refuse anything else', () => {
  const d = 'reply.jtees.net';
  assert.strictEqual(INBOUND.leadReplyAddress(42, d), 'lead-42@reply.jtees.net');
  assert.strictEqual(INBOUND.leadFrom({ To: [{ Address: 'Lead-42@Reply.jtees.net' }] }, d), 42);
  for (const a of ['lead-0@reply.jtees.net', 'lead-42@evil.com', 'lead-x@reply.jtees.net', 'lead-99999999999@reply.jtees.net', 'order-ABC123@reply.jtees.net']) {
    assert.strictEqual(INBOUND.leadFrom({ To: [{ Address: a }] }, d), null, a);
  }
});

test('the job: narrow query, claims before sending, conversation only, auto notes, retries a failed send', () => {
  const job = src.slice(src.indexOf('async function sendLeadFollowUps('), src.indexOf('/** The leads nobody has answered'));
  assert.match(job, /\$\{leadLastWordSql\(1\)\} AS last_word/);
  assert.match(job, /> NOW\(\) - INTERVAL '15 days'/, 'only leads with something in the last 15 days');
  assert.match(job, /NOT EXISTS \(SELECT 1 FROM quotes q/);
  assert.match(job, /AND n\.kind = ANY\(\$3\) AND n\.created_at > \$2::timestamptz \+ INTERVAL '1 millisecond'/);
  assert.ok(job.indexOf('UPDATE submissions SET lead_fu1_at = NOW()') < job.indexOf('sendEmail('), 'claimed before the email');
  assert.ok(job.indexOf('UPDATE submissions SET lead_fu1_at = NOW()') < job.indexOf('sendCustomerSms('), 'claimed before the text');
  assert.match(job, /isUnsubscribed\(email\)/);
  assert.match(job, /`You texted: \$\{msg\.text\}`/);
  for (const m of job.match(/INSERT INTO lead_notes[^`]*/g)) assert.match(m, /TRUE/, m);
  assert.match(job, /outcome = 'no_reply'/);
  assert.match(job, /lead_fu_fails = CASE WHEN lead_fu_round_at = \$2 THEN lead_fu_fails \+ 1 ELSE 1 END, lead_fu_round_at = \$2,[\s\S]*?RETURNING lead_fu_fails/, 'failures counted per round, the count read back');
  assert.ok(!/lead_fu_fails >= /.test(job), 'decide() is the one gate for stopped');
  assert.match(job, /if \(!f\) continue;/, 'a count that found no row is not "stopped"');
  assert.match(job, /'lead_fu1_at = \$3, lead_fu2_at = \$4'/, 'a failed send hands the step back');
  assert.ok(!/LIKE \$2/.test(job), 'no counting by note wording');
  assert.match(job, /AND \$\{LEAD_QUOTE_LIVE\}\)/, 'one rule for a live quote');
  assert.match(src, /if \(inTextingHours\(\)\) \{[\s\S]*?await step\('lead follow-ups', sendLeadFollowUps\);[\s\S]*?\n    \}/);
  assert.match(src, /ADD COLUMN IF NOT EXISTS auto BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(src, /const body = LEADMAIL\.textBody\(words\);/, 'hand texts and follow-ups share one wrapper');
  assert.strictEqual(F.smsBody, require('../tools/lib/lead-email').textBody);
});

test('an email reply lands on the lead: address first, sender must match, once per message, let-go reopened', () => {
  const keep = src.slice(src.indexOf('async function keepInboundEmail('), src.indexOf('const recentInbound = new Set();'));
  assert.ok(keep.indexOf('INBOUND.leadFrom(m.raw, INBOUND_DOMAIN)') < keep.indexOf("SELECT code FROM quotes WHERE lower(email) = $1"), 'the lead address beats an old job by sender');
  assert.match(keep, /if \(rows\.length && !autoReply\) \{\s+if \(m\.from && rows\[0\]\.email === m\.from\) leadRow = rows\[0\];\s+else otherSender = byAddr;/, 'only from the lead\'s own address; otherwise told, not misfiled');
  assert.match(keep, /if \(!quote && !leadRow && !otherSender && !otherStudio && !autoReply && m\.from\) \{\s+const \{ rows \} = await pool\.query\(\s+`SELECT code FROM quotes/, 'mail to a lead is never filed on a job; auto-replies never by sender; a dead lead address falls back');
  assert.match(keep, /!quote && !leadRow && !otherSender && !otherStudio && !autoReply && m\.from/);
  assert.match(keep, /const autoReply = INBOUND\.isAutoReply\(m\);/);
  assert.match(keep, /AND \(dismissed_at IS NULL OR dismiss_reason = ANY\(\$2\)\)/, 'a plain email reopens a let-go lead too');
  assert.match(keep, /VALUES \(\$1, 'email_in', \$2, \$3\)\s+ON CONFLICT \(inbound_id\) WHERE inbound_id IS NOT NULL DO NOTHING/);
  assert.match(src, /CREATE UNIQUE INDEX IF NOT EXISTS lead_notes_inbound_once ON lead_notes \(inbound_id\) WHERE inbound_id IS NOT NULL/);
  assert.match(keep, /LEADFU\.REOPEN_REASONS\.includes\(leadRow\.dismiss_reason\)/);
  assert.match(src, /replyTo: inboundReady \? INBOUND\.leadReplyAddress\(id, INBOUND_DOMAIN\) : undefined/);
});

test('Ask Claude reads their replies as theirs', () => {
  assert.match(src, /inbound: LEADFU\.isInbound\(n\)/);
  assert.match(src, /const lastOut = notes\.find\(\(n\) => CONTACT_KINDS\.includes\(n\.kind\) && !LEADFU\.isInbound\(n\)\);/);
});

test('auto-replies and bounces are not a person answering', () => {
  for (const [subject, from] of [['Automatic reply: Following up', 'a@b.c'], ['Out of Office', 'a@b.c'], ['RE: Out of office until Monday', 'a@b.c'],
    ['RE: RE: Automatic reply: Following up', 'a@b.c'], ['AW: Re: Abwesenheitsnotiz', 'a@b.c'], ['Undeliverable: shirts', 'a@b.c'], ['hello', 'mailer-daemon@x.com'],
    ['Automatische Antwort: Following up', 'a@b.c'], ['Automatisch antwoord: x', 'a@b.c'], ['OOO until Monday', 'a@b.c'], ['hi', 'no-reply@x.com']]) {
    assert.ok(INBOUND.isAutoReply({ subject, from }), subject);
  }
  for (const subject of ['Re: shirts', 'Awesome thanks', 'Yes!', 'Away game jerseys, yes go ahead', 'Delivery status?', 'Out of stock?', 'Oooh nice shirts']) {
    assert.ok(!INBOUND.isAutoReply({ subject, from: 'a@b.c' }), subject);
  }
});

test('a text back to a lead the follow-ups let go reopens it; old customer texts become text_in once', () => {
  const ttl = src.slice(src.indexOf('async function textToLead('), src.indexOf('/* Their name, if they have ever given it to us'));
  assert.match(ttl, /AND \(s\.dismissed_at IS NULL OR s\.dismiss_reason = ANY\(\$2\)\)/);
  assert.match(ttl, /\[digits, LEADFU\.REOPEN_REASONS, LEADFU\.OLD_CONTACT_REASON\]/);
  assert.match(ttl, /\*\/\s+OR s\.dismiss_reason = \$3\s+OR EXISTS/, 'an old contact is matched by number alone');
  assert.match(ttl, /SET dismissed_at = NULL, dismiss_reason = NULL, outcome = NULL\s+WHERE id = \$1 AND dismiss_reason = ANY\(\$2\)/);
  assert.match(src, /WITH claim AS \(INSERT INTO once_fixes \(name\) VALUES \('lead-notes-text-in'\) ON CONFLICT DO NOTHING RETURNING 1\)\s+UPDATE lead_notes SET kind = 'text_in' WHERE EXISTS \(SELECT 1 FROM claim\)/, 'the backfill runs exactly once, at deploy');
  assert.match(src, /return \{ lead: open\[0\]\.id, reopened: back\.rowCount > 0 \};/);
  assert.match(src, /lead\.reopened \? 'lead L' \+ Number\(lead\.lead\) \+ ', let go automatically, back on Leads'/, 'the owner\'s forward says so');
  assert.ok(!/lead_fu_round_at = first_response_at/.test(src), 'no round backfill');
  assert.match(src, /text_in: 'Their text', email_in: 'Their email'/, 'the shop can log their reply by hand');
});

/* Review fixes, 2026-11-20. */
const between = (from, to) => { const a = src.indexOf(from); assert.ok(a >= 0, from); return src.slice(a, src.indexOf(to, a)); };
const job = between('async function sendLeadFollowUps', '/** The leads nobody has answered');

test('a lead the finder found online is never followed up automatically', () => {
  assert.match(job, /if \(isFoundLead\(l\)\) continue;\s*const due = LEADFU\.decide/);
});

test('the automatic email never carries the shop\'s own description, and "Caller" is not a name', () => {
  const m = F.messages('first', { name: 'Caller', description: 'owner rude on phone, maybe aprons' });
  assert.doesNotMatch(m.email.body, /rude|aprons/);
  assert.doesNotMatch(m.text + m.email.body, /Caller/);
  assert.match(F.messages('first', { name: 'Joe Smith' }).text, /^Hi Joe,/);
});

test('texting not set up is a failed send to retry; a text already sent this round counts as sent', () => {
  assert.match(job, /status === 'sent' \|\| status === 'duplicate'/);
  assert.match(job, /status === 'failed' \|\| status === 'unconfigured'/);
  assert.match(job, /if \(status === 'sent'\) await pool\.query\(`INSERT INTO lead_notes/, 'one "You texted" note, not one per retry');
});

test('the card: the bot is never the last contact, and a stopped round is read against the newest word', () => {
  const q = between('async function leadsWithStatus', '/** Speed to lead');
  assert.match(q, /kind = ANY\(\$1\) AND NOT auto ORDER BY created_at DESC LIMIT 1\) n\) AS last_contact/);
  assert.match(q, /CASE WHEN s\.first_response_at IS NOT NULL AND s\.dismissed_at IS NULL THEN/, 'answered open leads only, not every lead ever');
  const l = lead({ first_response_at: ago(8), lead_fu_fails: 3, lead_fu_round_at: ago(8) });
  assert.match(F.cardLine(l, null, String), /stopped/);
  assert.strictEqual(F.cardLine(l, ours(1), String), '', 'the shop wrote again: a new round, not "stopped"');
});

test('a redelivered email never reopens a lead: the reopen waits for a fresh note', () => {
  const k = between('async function keepInboundEmail', '/** ');
  assert.ok(k.indexOf('fresh = rowCount > 0') < k.indexOf('if (fresh && leadRow && leadRow.dismissed_at)'));
});
