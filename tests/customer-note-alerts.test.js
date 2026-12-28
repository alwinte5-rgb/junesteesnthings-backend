'use strict';

/* Owner, 2026-12-22: "when customers send notes I am not getting notified",
 * the notes were at the very bottom of the job page, and "I can't send my
 * helper images". */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const J = require('../tools/lib/job-notes');
const C = require('../tools/lib/team-chat-files');
const A = require('../tools/lib/owner-alerts');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const fnOf = (name) => src.slice(src.indexOf(name), src.indexOf('\n}\n', src.indexOf(name)) + 2);

test('a customer note is emailed to the shop at once, with the words escaped', async () => {
  const sent = [];
  const send = vm.runInNewContext(fnOf('async function emailCustomerNote(') + '\nemailCustomerNote', {
    pool: { query: async () => ({ rows: [{ name: 'Tyler', email: 't@example.com', phone: '', accepted_at: new Date() }] }) },
    sendEmail: async (m) => { sent.push(m); }, SHOP_EMAIL: 'shop@example.com', PUBLIC_BASE_URL: 'https://x',
    isValidEmail: () => true, text: (v, n) => String(v).slice(0, n), escEmail: (v) => String(v).replace(/</g, '&lt;'), console });
  await send('AB12CD', '<b>two more XL</b>');
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].to, 'shop@example.com');
  assert.strictEqual(sent[0].urgent, true, 'held for the morning summary');
  assert.match(sent[0].html, /already accepted/);
  assert.match(sent[0].html, /&lt;b>two more XL/);
});

test('both places a note is left send that email, only when a new note was saved', () => {
  assert.match(src, /if \(await saveCustomerQuoteNote\(code, note\)\) emailCustomerNote\(code, note\);/);
  assert.match(src, /if \(await saveCustomerQuoteNote\(code, rb\.customer_note\)\) emailCustomerNote\(code, rb\.customer_note\);/);
});

test('a note waits on the dashboard like any other customer message', () => {
  const sql = src.slice(src.indexOf('const UNANSWERED_REPLIES_SQL'), src.indexOf('ORDER BY last_in LIMIT 20`'));
  assert.match(sql, /'received', 'customer_note', body FROM lead_notes/);
  assert.match(sql, /CASE WHEN t\.last_note > COALESCE\(q\.replies_handled_at, s\.replies_handled_at, 'epoch'\) THEN/, 'a message about something else hides an unread note');
});

test('customer notes sit above the job, not under it', () => {
  const page = src.slice(src.indexOf('res.send(adminPage(`${q.name || \'Customer\'} — production`'));
  assert.ok(page.indexOf('${custNotesCard}') > 0);
  assert.ok(page.indexOf('${custNotesCard}') < page.indexOf('${orderCard}'));
});

const CLOUD = 'shop';
const up = `https://res.cloudinary.com/${CLOUD}/image/upload/v1/team_chat/abc.png`;
const onJob = `https://res.cloudinary.com/${CLOUD}/image/upload/v1/quote_photos/tyler.jpg`;
const pick = (list, job = [{ url: onJob, name: 'tyler.jpg' }]) =>
  J.pickFiles(JSON.stringify(list), job, (u) => C.fileUrlOk(u, CLOUD), C.cleanName);

test('a job message takes uploads and files on this job, and refuses anything else', () => {
  assert.deepStrictEqual(pick([{ url: up, name: 'a.png' }, { url: onJob, name: 'renamed' }]).files,
    [{ url: up, name: 'a.png' }, { url: onJob, name: 'tyler.jpg' }]);
  assert.ok(pick([{ url: onJob }], []).error, "another job's picture went");
  assert.ok(pick([{ url: 'https://evil.example/x.png' }]).error);
  assert.ok(pick(Array.from({ length: 11 }, () => ({ url: up }))).error);
  assert.ok(J.pickFiles('{', [], () => true, String).error);
});

test('files travel with the words, and typing the mark cannot fake one', () => {
  const stored = J.withFiles('See these', [{ url: up, name: 'a.png' }]);
  assert.deepStrictEqual(J.splitFiles(stored), { words: 'See these', files: [{ url: up, name: 'a.png' }], thread: null });
  assert.deepStrictEqual(J.splitFiles('plain words'), { words: 'plain words', files: [], thread: null });
  assert.deepStrictEqual(J.splitFiles(J.cleanBody(stored)).files, []);
});

test('the bell shows the words of a job message, never the stored file list', () => {
  const [a, b] = A.noteAlerts([{ id: 1, quote_code: 'AB12', author: 'staff:1', body: J.withFiles('Look', [{ url: up, name: 'a' }]) },
    { id: 2, quote_code: 'AB12', author: 'staff:1', body: J.withFiles('', [{ url: up, name: 'a' }]) }], [], []);
  assert.strictEqual(a.sub, '"Look"');
  assert.strictEqual(b.sub, 'sent pictures or files');
});

test('a job message remembers the discussion it started, and typing cannot fake one', () => {
  const stored = J.withThread(J.withFiles('See these', [{ url: up, name: 'a.png' }]), 12);
  assert.deepStrictEqual(J.splitFiles(stored), { words: 'See these', files: [{ url: up, name: 'a.png' }], thread: 12 });
  assert.strictEqual(J.splitFiles(J.withThread('Hi', 3)).words, 'Hi');
  assert.strictEqual(J.splitFiles(J.cleanBody(stored)).thread, null);
  assert.strictEqual(A.noteAlerts([{ id: 1, quote_code: 'AB12', author: 'staff:1', body: stored }], [], [])[0].threaded, true);
});

test('erasing a deleted conversation keeps a file a job message still has', () => {
  const purge = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'mailbox-purge.js'), 'utf8');
  assert.match(purge, /FROM job_notes n, regexp_matches/);
});
