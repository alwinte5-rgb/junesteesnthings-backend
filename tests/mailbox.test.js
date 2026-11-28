'use strict';

/* The Mailbox (tools/lib/mailbox.js and its routes in server.js): one
 * conversation per order or task, Done takes it off the dashboards, a new
 * message reopens it, nothing is ever deleted, and each side can see whether
 * the other has read or replied. Team chat is left exactly as it was.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const MB = require('../tools/lib/mailbox');
const STAFF = require('../tools/lib/staff');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function route(signature) {
  const at = src.indexOf(signature);
  assert.notStrictEqual(at, -1, `${signature} not found in server.js`);
  return src.slice(at, src.indexOf('\n});', at));
}

test('folders: open, done or archive, nothing else', () => {
  assert.strictEqual(MB.folderOf('done'), 'done');
  assert.strictEqual(MB.folderOf('open'), 'open');
  assert.strictEqual(MB.folderOf('archive'), 'archive');
  assert.strictEqual(MB.folderOf('archived'), 'open');
  assert.strictEqual(MB.folderOf("done' OR 1=1"), 'open');
  assert.strictEqual(MB.folderOf(undefined), 'open');
});

test('a subject is one trimmed line, capped', () => {
  assert.strictEqual(MB.cleanSubject('  Sizes for\nLincoln  order '), 'Sizes for Lincoln order');
  assert.strictEqual(MB.cleanSubject('x'.repeat(500)).length, MB.SUBJECT_MAX);
  assert.strictEqual(MB.cleanSubject(null), '');
});

test('recipients: whole ids, each once; a list too long is refused, not cut', () => {
  assert.deepStrictEqual(MB.pickRecipients(['3', '3', '7', 'x', '-1', '0']), [3, 7]);
  assert.deepStrictEqual(MB.pickRecipients('5'), [5]);
  assert.deepStrictEqual(MB.pickRecipients(undefined), []);
  assert.strictEqual(MB.pickRecipients(Array.from({ length: MB.MAX_RECIPIENTS + 1 }, (_, i) => String(i + 1))), null);
});

test('who may read: the owner reads all; a helper only their own conversations', () => {
  assert.ok(MB.mayRead('owner', ['staff:2']));
  assert.ok(MB.mayRead('staff:2', ['owner', 'staff:2']));
  assert.ok(!MB.mayRead('staff:3', ['owner', 'staff:2']));
});

test('read and replied, from the writer\'s side', () => {
  const parts = ['owner', 'staff:2', 'staff:3'];
  const msgs = [
    { id: 1, author: 'owner', created_at: 't1' },
    { id: 2, author: 'staff:2', created_at: 't2' },
    { id: 3, author: 'owner', created_at: 't3' },
    { id: 4, author: 'staff:2', created_at: 't4' },
  ];
  const seen = { 3: { 'staff:3': 's3' } };
  assert.deepStrictEqual(MB.replyState('owner', parts, msgs, seen), [
    { reader: 'staff:2', state: 'replied', at: 't4' },
    { reader: 'staff:3', state: 'read', at: 's3' },
  ], 'measured against the latest message the owner wrote');
  assert.deepStrictEqual(MB.replyState('staff:3', parts, msgs, seen), [], 'nothing written, nothing to report');
  const noReply = MB.replyState('owner', ['owner', 'staff:2'], msgs.slice(0, 3), {});
  assert.deepStrictEqual(noReply, [{ reader: 'staff:2', state: 'unread', at: null }]);
});

test('unread counts only other people\'s messages not yet seen', () => {
  const msgs = [{ id: 1, author: 'owner' }, { id: 2, author: 'staff:2' }, { id: 3, author: 'owner' }];
  assert.strictEqual(MB.unreadFor('staff:2', msgs, { 1: { 'staff:2': 'x' } }), 1);
  assert.strictEqual(MB.unreadFor('owner', msgs, {}), 1);
});

/* ── the routes ──────────────────────────────────────────────────────────── */

test('every mailbox route is open to signed-in helpers and checks the conversation itself', () => {
  for (const k of ['GET /admin/mailbox', 'GET /admin/mailbox/new', 'POST /admin/mailbox', 'GET /admin/mailbox/:id',
                   'POST /admin/mailbox/:id/reply', 'POST /admin/mailbox/:id/status', 'POST /admin/mailbox/:id/edit',
                   'GET /admin/mailbox/file/:id']) {
    assert.strictEqual(STAFF.permForRoute(k.split(' ')[0], k.split(' ')[1]), 'any', k);
  }
  for (const sig of ["app.get('/admin/mailbox/:id', requireAdmin", "app.post('/admin/mailbox/:id/reply', requireAdmin",
                     "app.post('/admin/mailbox/:id/status', requireAdmin", "app.post('/admin/mailbox/:id/edit', requireAdmin",
                     "app.get('/admin/mailbox/file/:id', requireAdmin"]) {
    assert.match(route(sig), /mailThreadFor\(/, `${sig} loads the thread through the participant check`);
  }
  const loader = src.slice(src.indexOf('async function mailThreadFor('), src.indexOf('\n}\n', src.indexOf('async function mailThreadFor(')));
  assert.match(loader, /MB\.mayRead\(reader, parts\)/);
});

test('nothing is ever deleted; Archive is a list, not a move', () => {
  const block = src.slice(src.indexOf('/* ── Mailbox ──'), src.indexOf('/* ── end Mailbox ──'));
  assert.ok(block.length > 2000, 'the mailbox block');
  assert.doesNotMatch(block, /DELETE FROM mail_|UPDATE mail_\w+ SET archived/);
  assert.doesNotMatch(src, /ALTER TABLE mail_threads/, 'no new column: Archive is worked out from done_at');
  assert.doesNotMatch(src, /DELETE FROM mail_/, 'anywhere');
  assert.match(src, /CREATE TABLE IF NOT EXISTS mail_threads/);
});

test('a new message reopens a Done conversation', () => {
  const reply = route("app.post('/admin/mailbox/:id/reply', requireAdmin");
  assert.match(reply, /UPDATE mail_threads SET status = 'open', done_at = NULL, done_by = NULL, last_message_at = NOW\(\)/);
});

test('a conversation about an order is one the writer can open, and new each time', () => {
  const create = route("app.post('/admin/mailbox', requireAdmin");
  assert.match(create, /QUOTE_CODE_RE\.test\(code\)/);
  assert.match(create, /canOpenJob\(code, actor\)/);
  assert.match(create, /INSERT INTO mail_threads/, 'every start is its own conversation');
  assert.match(create, /MB\.pickRecipients\(/);
  assert.match(create, /r\.active && !r\.archived_at/, 'only working helpers can be written to');
});

test('a message is checked: length, a file only from our own chat storage, no double sends', () => {
  const add = src.slice(src.indexOf('async function addMailMessage('), src.indexOf('\n}\n', src.indexOf('async function addMailMessage(')));
  assert.match(add, /TEAM_CHAT_MAX/);
  assert.match(add, /CHATFILES\.fileUrlOk\(fileUrl, QPHOTOS\.cloudName\(\)\)/);
  assert.match(add, /created_at > NOW\(\) - interval '10 seconds'/);
});

test('Team chat is untouched: its tables and routes are still there', () => {
  assert.match(src, /app\.post\('\/admin\/team-chat', requireAdmin/);
  assert.match(src, /CREATE TABLE IF NOT EXISTS team_channel_messages/);
  assert.match(src, /CREATE TABLE IF NOT EXISTS team_channel_seen/);
});

test('a helper in a conversation the owner started about an order may open that job', () => {
  const tagged = src.slice(src.indexOf('async function ownerTaggedCodes('), src.indexOf('\n}\n', src.indexOf('async function ownerTaggedCodes(')));
  assert.match(tagged, /FROM mail_threads t JOIN mail_participants p/);
  assert.match(tagged, /t\.created_by = 'owner'/);
});

test('mailbox emails ride on the chat alerts: a few a day listing what is unread, the same off switch', () => {
  /* The unread conversations are worked out once, for the alert emails and the bell alike. */
  const unread = src.slice(src.indexOf('async function unreadConversations('), src.indexOf('\n}\n', src.indexOf('async function unreadConversations(')));
  const alerts = unread + src.slice(src.indexOf('async function sendChatAlerts('), src.indexOf('\n}\n', src.indexOf('async function sendChatAlerts(')));
  assert.match(alerts, /convo: `mb:\$\{d\.thread_id\}`/);
  assert.match(alerts, /WHERE \$\{MAIL_MINE_SQL\} AND \$\{MAIL_UNSEEN_SQL\}/, 'unseen messages in your conversations, never your own');
  assert.doesNotMatch(alerts, /status = 'open'/, 'Done by someone else does not stop your alert');
  assert.match(alerts, /if \(off\.has\(reader\)\) continue;/, 'the Team chat Email alerts switch covers it');
});

test('the dashboards and the job page show the mailbox; Done ones leave the dashboards', () => {
  const dash = src.slice(src.indexOf('async function mailDashboard('), src.indexOf('\n}\n', src.indexOf('async function mailDashboard(')));
  assert.match(dash, /WHERE status = 'open' OR unread > 0/, 'Done ones leave, unless they hold something you have not seen');
  assert.match(route("app.get('/admin/dashboard', requireAdmin"), /mailDashboard\(/);
  assert.match(route("app.get('/admin/my-day', requireAdmin"), /mailDashboard\(actor, 6\)/);
  assert.match(route("app.get('/admin/production/:code', requireAdmin"), /mailOrderCard\(q\.code/);
  assert.match(src, /href="\/admin\/mailbox\/new\?task=\$\{Number\(t\.id\)\}"/, 'every task offers a conversation');
});

/* ── Code review fixes, 2026-10-18 ───────────────────────────────────────── */

function fn(name) {
  const at = src.indexOf(name);
  assert.notStrictEqual(at, -1, `${name} not found in server.js`);
  return src.slice(at, src.indexOf('\n}\n', at));
}

test('Done by one person never hides unread messages from the others', () => {
  const unseen = src.match(/const MAIL_UNSEEN_SQL = `([^`]+)`/);
  assert.ok(unseen, 'MAIL_UNSEEN_SQL is defined');
  assert.match(unseen[1], /m\.author <> \$1 AND NOT EXISTS \(SELECT 1 FROM mail_seen s WHERE s\.message_id = m\.id AND s\.reader = \$1\)/);
  const badge = fn('async function mailUnreadCount(');
  assert.match(badge, /\$\{MAIL_MINE_SQL\} AND \$\{MAIL_UNSEEN_SQL\}/);
  assert.doesNotMatch(badge, /status/, 'the menu badge counts Done conversations with unseen messages too');
});

test('the dashboards count unread in one query and load messages only for the rows shown', () => {
  const dash = fn('async function mailDashboard(');
  assert.match(dash, /SELECT COUNT\(\*\)::int FROM mail_messages m WHERE m\.thread_id = t\.id AND \$\{MAIL_UNSEEN_SQL\}/);
  /* The rows shown, plus the new ones the dashboard lists under From your
     team (at most 20): bounded, never every thread. */
  assert.match(dash, /const ids = \[\.\.\.new Set\(\[\.\.\.shown, \.\.\.unreadAll, \.\.\.readFirst\]\.map\(\(t\) => t\.id\)\)\];/);
  assert.match(dash, /const unreadAll = threads\.filter\(\(t\) => t\.unread\)\.slice\(0, 20\);/);
  assert.match(dash, /mailDetails\(ids\)/);
  assert.doesNotMatch(dash, /mailDetails\(threads\./);
});

test('the job page card loads only who is in each conversation', () => {
  const card = fn('async function mailOrderCard(');
  assert.match(card, /mailParts\(/);
  assert.doesNotMatch(card, /mailDetails\(/);
});

test('the mailbox list runs no job check per row', () => {
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.doesNotMatch(list, /mailAboutHtml|canOpenJob|ownerTaggedFor/);
  assert.match(list, /mailAboutText\(t, tasksById\)/);
});

test('an order is linked on a conversation only while the reader can open it', () => {
  const about = fn('async function mailAboutHtml(');
  assert.match(about, /if \(!await canOpenJob\(t\.quote_code, actor\)/);
  assert.ok(about.indexOf('canOpenJob') < about.indexOf('<a href'), 'checked before the link is drawn');
});

test('starting a conversation twice makes one: a per-person lock and a 10-second repeat check', () => {
  const start = route("app.post('/admin/mailbox', requireAdmin");
  assert.match(start, /pg_advisory_xact_lock\(hashtext\(\$1\)\)', \[`mail-start:\$\{author\}`\]/);
  assert.match(start, /t\.created_at > NOW\(\) - interval '10 seconds'/);
  assert.ok(start.indexOf('pg_advisory_xact_lock') < start.indexOf('INSERT INTO mail_threads'), 'locked before the insert');
  assert.match(start, /if \(!repeat\) logActivity/);
});

test('a refused start shows the form again with everything typed and attached', () => {
  const start = route("app.post('/admin/mailbox', requireAdmin");
  assert.doesNotMatch(start, /return back\(res, again/, 'no redirect to an empty form');
  assert.match(start, /mailNewPage\(res, actor, \{ code, task: taskId, to: ids \|\| \[\], subject: [^}]*body, fileUrl, fileName, err \}, 400\)/);
  const page = fn('async function mailNewPage(');
  assert.match(page, /\$\{escEmail\(v\.body \|\| ''\)\}<\/textarea>/);
  assert.match(page, /picked\.has\(r\.id\) \? ' checked'/);
  assert.match(page, /CHATFILES\.fileUrlOk\(v\.fileUrl/, 'a carried-over file is checked again before it is put back');
  assert.match(page, /data-mailform\$\{staff \? '' : ' data-needto'\}/, 'the owner must tick a helper before it posts');
  assert.match(src, /f\.hasAttribute\('data-needto'\) && !f\.querySelector\('input\[name=to\]:checked'\)/);
});

test('a reply and its reopen are one transaction, behind the conversation\'s row lock', () => {
  const reply = route("app.post('/admin/mailbox/:id/reply', requireAdmin");
  const begin = reply.indexOf("'BEGIN'");
  assert.ok(begin > 0);
  assert.ok(reply.indexOf('FOR UPDATE') > begin);
  assert.ok(reply.indexOf('addMailMessage(client') > reply.indexOf('FOR UPDATE'));
  assert.ok(reply.indexOf("status = 'open'") < reply.indexOf("'COMMIT'"), 'reopened before the commit');
  assert.doesNotMatch(reply, /addMailMessage\(pool/);
});

test('Team chat and the mailbox share one file picker and one download', () => {
  assert.strictEqual((src.match(/function jtFilePicker\(o\)/g) || []).length, 1);
  assert.strictEqual((src.match(/\$\{CHAT_FILE_PICKER_FN\}/g) || []).length, 2);
  assert.match(route("app.get('/admin/mailbox/file/:id', requireAdmin"), /await sendChatFile\(res, src, m\.file_name, 'mailbox'\)/);
  assert.strictEqual((src.match(/Readable\.fromWeb\(r\.body\), res, \(e\) => \{ if \(e\) console\.error\(`\$\{label\} file/g) || []).length, 1);
});

/* ── Bulk Done, Archive, order mentions (owner, 2026-11-28) ──────────────── */

test('Archive: Done ones marked Done more than ARCHIVE_AFTER_DAYS ago; open ones never', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.parse('2026-11-28T12:00:00Z');
  const old = new Date(now - (MB.ARCHIVE_AFTER_DAYS + 1) * day);
  const fresh = new Date(now - (MB.ARCHIVE_AFTER_DAYS - 1) * day);
  assert.ok(MB.inArchive({ status: 'done', done_at: old }, now));
  assert.ok(!MB.inArchive({ status: 'done', done_at: fresh }, now));
  assert.ok(!MB.inArchive({ status: 'open', done_at: null, last_message_at: old }, now), 'an old open one stays Open');
  assert.ok(MB.inArchive({ status: 'done', done_at: null, last_message_at: old }, now), 'no Done time: the last message');
  assert.strictEqual(MB.folderFor({ status: 'done', done_at: old }, now), 'archive');
  assert.strictEqual(MB.folderFor({ status: 'done', done_at: fresh }, now), 'done');
  assert.strictEqual(MB.folderFor({ status: 'open' }, now), 'open');
});

test('the folder SQL matches the JavaScript: done_at, the same day count, nothing sent in', () => {
  const sql = src.match(/const MAIL_ARCHIVED_SQL = `([^`]+)`/);
  assert.ok(sql, 'MAIL_ARCHIVED_SQL');
  assert.match(sql[1], /COALESCE\(t\.done_at, t\.last_message_at\) < NOW\(\) - interval '\$\{Number\(MB\.ARCHIVE_AFTER_DAYS\)\} days'/);
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(list, /WHERE \$\{MAIL_FOLDER_SQL\[folder\]\} AND \$\{MAIL_MINE_SQL\}/, 'folder comes from folderOf, so only a known key');
  assert.match(list, /const folder = MB\.folderOf\(req\.query\.folder\)/);
  assert.match(list, /label: 'Archive', href: '\/admin\/mailbox\?folder=archive'/);
});

test('bulk picks: Mark Done or Reopen only; whole ids each once; too many refused, not cut', () => {
  assert.strictEqual(MB.bulkAction('done'), 'done');
  assert.strictEqual(MB.bulkAction('open'), 'open');
  assert.strictEqual(MB.bulkAction('delete'), null);
  assert.strictEqual(MB.bulkAction(undefined), null);
  assert.deepStrictEqual(MB.pickThreadIds(['4', '4', '9', 'x', '0', '-2', '1.5']), [4, 9]);
  assert.deepStrictEqual(MB.pickThreadIds('7'), [7]);
  assert.deepStrictEqual(MB.pickThreadIds(undefined), []);
  assert.deepStrictEqual(MB.pickThreadIds(''), []);
  assert.strictEqual(MB.pickThreadIds(Array.from({ length: MB.BULK_MAX + 1 }, (_, i) => String(i + 1))), null);
  assert.strictEqual(MB.pickThreadIds(Array.from({ length: MB.BULK_MAX }, (_, i) => String(i + 1))).length, MB.BULK_MAX);
});

test('bulk route: signed-in helpers too, only their own conversations, no delete', () => {
  assert.strictEqual(STAFF.permForRoute('POST', '/admin/mailbox/bulk'), 'any');
  const bulk = route("app.post('/admin/mailbox/bulk', requireAdmin");
  assert.match(bulk, /MB\.bulkAction\(b\.action\)/);
  assert.match(bulk, /MB\.pickThreadIds\(b\.ids\)/);
  assert.match(bulk, /if \(ids === null\)/, 'too many is refused');
  assert.match(bulk, /if \(!ids\.length\)/, 'nothing ticked is refused');
  const updates = bulk.match(/UPDATE mail_threads t SET[^`]+/g) || [];
  assert.strictEqual(updates.length, 2, 'one for Done, one for Reopen');
  for (const u of updates) assert.match(u, /t\.id = ANY\(\$2::int\[\]\) AND t\.status = '(open|done)' AND \$\{MAIL_MINE_SQL\}/);
  assert.doesNotMatch(bulk, /DELETE/);
});

test('bulk Mark Done leaves open a conversation with a message newer than the list', () => {
  const bulk = route("app.post('/admin/mailbox/bulk', requireAdmin");
  assert.match(bulk, /\(\$3::timestamptz IS NULL OR t\.last_message_at <= \$3::timestamptz\)/);
  assert.match(bulk, /t\.last_message_at > \$3::timestamptz/, 'and says how many stayed open');
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(list, /pool\.query\('SELECT NOW\(\) AS asof'\)/, 'the list time is the database clock');
  assert.match(list, /name="asof"/);
});

test('the list: a tick box beside each link, never inside it; the button works without the script', () => {
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(list, /<input type="checkbox" class="mb-tick" name="ids" value="\$\{Number\(t\.id\)\}"[^>]*>\s*<a class="mb-link"/);
  assert.doesNotMatch(list, /<a class="row-i mb-row/, 'the row is no longer one big link');
  assert.match(list, /action="\/admin\/mailbox\/bulk"/);
  assert.doesNotMatch(list, /data-mbgo disabled/, 'disabled only by the script, so it still submits without it');
  assert.match(list, /\$\{MAIL_BULK_JS\}/);
  assert.match(src, /const MAIL_BULK_JS = `<script>/);
  assert.match(list, /LIMIT \$\{MB\.BULK_MAX\}/, 'a page never lists more than one bulk action takes');
});

test('an order mention is the code as its own word; codes with a digit in any case', () => {
  assert.ok(MB.mentionsOrder('Sizes for AB12CD are in', 'AB12CD'));
  assert.ok(MB.mentionsOrder('re #ab12cd.', 'AB12CD'), 'typed in lower case');
  assert.ok(MB.mentionsOrder('AB12CD', 'ab12cd'));
  assert.ok(MB.mentionsOrder('(order KQ7M2XH4PZ)', 'KQ7M2XH4PZ'));
  assert.ok(!MB.mentionsOrder('XAB12CD', 'AB12CD'), 'inside a longer word');
  assert.ok(!MB.mentionsOrder('AB12CDE', 'AB12CD'));
  assert.ok(MB.mentionsOrder('Order SHIRTS is late', 'SHIRTS'), 'an all-letter code in capitals');
  assert.ok(!MB.mentionsOrder('more shirts please', 'SHIRTS'), 'but not an ordinary word');
  assert.ok(!MB.mentionsOrder('anything', 'bad code'));
  assert.ok(!MB.mentionsOrder(null, 'AB12CD'));
  assert.strictEqual(MB.orderMentionSql('AB12CD'), '(?i)(^|[^A-Za-z0-9])AB12CD($|[^A-Za-z0-9])');
  assert.strictEqual(MB.orderMentionSql('SHIRTS'), '(^|[^A-Za-z0-9])SHIRTS($|[^A-Za-z0-9])');
  assert.strictEqual(MB.orderMentionSql("x') OR 1=1"), '$^.', 'not a code: a pattern that matches nothing');
});

test('the job page lists conversations that mention the order, with those messages', () => {
  const forOrder = fn('async function mailForOrder(');
  assert.match(forOrder, /\$\{MAIL_MINE_SQL\}/, 'only conversations this person is in');
  assert.match(forOrder, /t\.quote_code = \$2 OR t\.subject ~ \$3/);
  assert.match(forOrder, /m\.body ~ \$3/);
  assert.match(forOrder, /MB\.orderMentionSql\(code\)/);
  assert.match(forOrder, /ORDER BY \(t\.status = 'open'\) DESC/, 'open ones first');
  const msgs = fn('async function mailOrderMessages(');
  assert.match(msgs, /ROW_NUMBER\(\) OVER \(PARTITION BY m\.thread_id, \(m\.body ~ \$2\) ORDER BY m\.id DESC\)/);
  assert.match(msgs, /WHERE rn <= \$\{MAIL_ORDER_SHOWN\}/, 'a bounded number per conversation');
  const card = fn('async function mailOrderCard(');
  assert.match(card, /mailOrderMessages\(ids, code\)/);
  assert.match(card, /escEmail\(clip\(String\(x\.body\)\)\)/, 'message text is escaped');
  assert.doesNotMatch(card, /INSERT INTO mail_seen/, 'showing it there is not reading it');
});

test('the design page shows the order\'s conversations too', () => {
  assert.match(route("app.get('/admin/design/:code', requireAdmin"), /mailOrderCard\(code, currentActor\(\) \|\| OWNER_ACTOR\)/);
});

test('the job-sharing rule is unchanged: only the Order code the owner set shares a job', () => {
  const tagged = fn('async function ownerTaggedCodes(');
  assert.doesNotMatch(tagged, /orderMentionSql|mail_messages/, 'a mention in a message never opens a job for a helper');
});
