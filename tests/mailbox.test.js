'use strict';

/* The Mailbox (tools/lib/mailbox.js and its routes in server.js): one
 * conversation per order or task, Done takes it off the dashboards, a new
 * message reopens it, only the owner deletes (hidden for 45 days, then
 * erased), and each side can see whether the other has read or replied.
 * Team chat is left exactly as it was.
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

test('folders: open, done, archive or deleted, nothing else', () => {
  assert.strictEqual(MB.folderOf('done'), 'done');
  assert.strictEqual(MB.folderOf('open'), 'open');
  assert.strictEqual(MB.folderOf('archive'), 'archive');
  assert.strictEqual(MB.folderOf('deleted'), 'deleted');
  assert.strictEqual(MB.folderOf('toString'), 'open');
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

test('a Delete only hides; rows are erased only by the purge; Archive is a list, not a move', () => {
  const block = src.slice(src.indexOf('/* ── Mailbox ──'), src.indexOf('/* ── end Mailbox ──'));
  assert.ok(block.length > 2000, 'the mailbox block');
  assert.doesNotMatch(block, /DELETE FROM mail_|UPDATE mail_\w+ SET archived/);
  /* Archive is worked out from done_at; the columns added are the project
     and when it was deleted (both OK'd by the owner, 2026-11-29). */
  assert.deepStrictEqual(src.match(/ALTER TABLE mail_threads[^']*/g), [
    'ALTER TABLE mail_threads ADD COLUMN IF NOT EXISTS project_id INTEGER',
    'ALTER TABLE mail_threads ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ']);
  assert.doesNotMatch(src, /DELETE FROM mail_/, 'not anywhere in server.js: only tools/lib/mailbox-purge.js erases');
  assert.match(src, /CREATE TABLE IF NOT EXISTS mail_threads/);
  const purge = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'mailbox-purge.js'), 'utf8');
  assert.match(purge, /WHERE deleted_at IS NOT NULL AND deleted_at < NOW\(\) - interval '\$\{n\} days'/, 'only deleted ones, only once their days are up');
  assert.match(purge, /if \(!Number\.isInteger\(n\) \|\| n < 1\) throw/, 'the day count is a checked whole number');
  assert.match(src, /MAILPURGE\.purgeDeleted\(\{\s*db: pool, days: MB\.PURGE_AFTER_DAYS,/);
  /* Files first, rows after, so a file that fails is tried again; "still
     used" compares Cloudinary files, not address text (reviews, 2026-11-29). */
  assert.ok(purge.indexOf('await destroy(it.src)') < purge.indexOf('DELETE FROM mail_messages'), 'files go before the rows');
  assert.match(purge, /const erase = ids\.filter\(\(id\) => !failed\.has\(id\) \|\| giveUp\.has\(id\)\);/);
  assert.match(purge, /if \(used\.has\(`\$\{it\.src\.resourceType\}\|\$\{it\.src\.publicId\}`\)\) continue;/, 'compared as Cloudinary files');
  assert.match(purge, /stemOf\(x\)\.replace\(\/\[\\\\%_\]\/g, '\\\\\$&'\)/, 'LIKE wildcards in the name are escaped');
  assert.match(purge, /file_url LIKE ANY\(\$1::text\[\]\)/, 'one lookup for the batch, not one per file');
  assert.match(purge, /AND NOT \(id = ANY\(\$1::int\[\]\)\)\s+ORDER BY id LIMIT \$\{BATCH\}/, 'each round takes ones not tried yet, so failures never hold the rest back');
  assert.strictEqual(MB.PURGE_AFTER_DAYS, 45, 'owner, 2026-11-29: "they delete permanently after 45 days"');
});

test('the log keeps no subject: a Mailbox address loses its search and message, nothing else (owner, 2026-11-30)', () => {
  /* What put a subject there: a single Mark Done's message, a bulk change
     made from a subject search. */
  assert.match(src, /back\(res, '\/admin\/mailbox', 'ok', `"\$\{t\.subject\}" is Done\./);
  assert.match(src, /const to = mailListHref\(folder, text\(b\.q, 80\)\);/);
  assert.strictEqual(MB.logLocation('/admin/mailbox?ok=%22Ana%20raise%22%20is%20Done.'), '/admin/mailbox?ok=');
  assert.strictEqual(MB.logLocation('/admin/mailbox?folder=done&q=Ana%20raise&ok=1%20conversation%20is%20Done'),
    '/admin/mailbox?folder=done&q=&ok=');
  assert.strictEqual(MB.logLocation('/admin/mailbox?q=Ana&err=Tick%20at%20least%20one'), '/admin/mailbox?q=&err=Tick%20at%20least%20one',
    'err= stays: the Activity page says "with an error" from it, and it is always the app\'s own wording');
  assert.strictEqual(MB.logLocation('/admin/mailbox/12?ok=x#reply'), '/admin/mailbox/12?ok=#reply');
  assert.strictEqual(MB.logLocation('/admin/mailbox'), '/admin/mailbox');
  for (const other of ['/admin/production/AB12?ok=Saved', '/admin/mailboxes?q=x', '/admin/leads?q=Ana', 'https://x.test/admin/mailbox?q=a']) {
    assert.strictEqual(MB.logLocation(other), other, `${other} is not the Mailbox's and is kept as it is`);
  }
  assert.strictEqual(MB.logLocation(null), '');
  /* Every redirect goes through it before it is logged. */
  const logger = src.slice(src.indexOf('function logMutationOnFinish('), src.indexOf('function wantsHtml('));
  assert.match(logger, /if \(loc\) detail\.location = MB\.logLocation\(loc\)\.slice\(0, 200\);/);
  assert.doesNotMatch(logger, /String\(loc\)/);
});

test('the log cleaner and the purge use the same patterns, so a line the log wrote clean is clean to the purge too', () => {
  /* The purge's Postgres patterns, run here as JavaScript: they must find
     exactly the lines logLocation would change. */
  const pathRe = new RegExp(MB.LOG_PATH_SQL);
  const filled = new RegExp(MB.LOG_FILLED_SQL);
  const pgReplace = (s) => s.replace(new RegExp(MB.LOG_TEXT_SQL, 'g'), '$1$2=');
  for (const loc of ['/admin/mailbox?ok=%22A%22%20is%20Done.', '/admin/mailbox?folder=deleted&q=raise&ok=x', '/admin/mailbox/9?ok=y',
    '/admin/mailbox?q=&ok=', '/admin/mailbox?err=z', '/admin/production/AB12?ok=Saved']) {
    const dirty = pathRe.test(loc) && filled.test(loc);
    assert.strictEqual(dirty, MB.logLocation(loc) !== loc, loc);
    if (dirty) assert.strictEqual(pgReplace(loc), MB.logLocation(loc), loc);
    assert.ok(!(pathRe.test(MB.logLocation(loc)) && filled.test(MB.logLocation(loc))), `${loc}: once cleaned, the purge leaves it`);
  }
});

test('the purge takes subjects out of the activity log and keeps the lines (owner, 2026-11-30)', () => {
  const purge = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'mailbox-purge.js'), 'utf8');
  /* The line that started a conversation: in the erase's own transaction, so
     it cannot be missed, read from the oldest one's creation on the
     created_at index, not the whole log (code review, 2026-11-30). */
  const tx = purge.slice(purge.indexOf("await client.query('BEGIN')"), purge.indexOf("await client.query('COMMIT')"));
  assert.match(tx, /UPDATE staff_activity SET detail = detail - 'subject'\s+WHERE created_at >= \(SELECT MIN\(created_at\) FROM mail_threads WHERE id = ANY\(\$1::int\[\]\)\)\s+AND action = 'mailbox started' AND subject_id = ANY\(\$1::int\[\]::text\[\]\) AND detail \? 'subject'`, \[locked\]\);\s+await client\.query\('DELETE FROM mail_threads/,
    'before its conversation row goes, which the created_at bound reads');
  /* That is where the subject is on a started line, written after the
     conversation is saved. */
  assert.match(src, /logActivity\(actor, 'mailbox started', \{ type: 'mail', id: threadId \}, \{ subject,/);
  /* Addresses: the whole log once, then the last week only. */
  const scrub = purge.slice(purge.indexOf('async function scrubAddresses('), purge.indexOf('async function purgeBatch('));
  assert.match(scrub, /WITH claim AS \(INSERT INTO once_fixes \(name\) VALUES \('mailbox-log-addresses'\) ON CONFLICT DO NOTHING RETURNING 1\)\s+UPDATE staff_activity SET \$\{set\} WHERE EXISTS \(SELECT 1 FROM claim\) AND \$\{dirty\}/);
  assert.match(scrub, /WHERE created_at > NOW\(\) - interval '\$\{RECENT_DAYS\} days' AND \$\{dirty\}/);
  assert.match(purge, /const RECENT_DAYS = 7;/);
  assert.match(scrub, /regexp_replace\(detail->>'location', \$2, \$4, 'g'\)/);
  assert.match(scrub, /const args = \[MB\.LOG_PATH_SQL, MB\.LOG_TEXT_SQL, MB\.LOG_FILLED_SQL, '\\\\1\\\\2='\];/);
  assert.doesNotMatch(purge.slice(purge.indexOf('async function purgeDeleted(')), /DELETE FROM staff_activity/, 'the lines stay, as the record of who did what');
  /* A failed clean-up never costs the rest of the result, the gave-up alert
     included; the caller reports it (code review, 2026-11-30). */
  const run = purge.slice(purge.indexOf('async function purgeDeleted('), purge.indexOf('const RECENT_DAYS'));
  assert.match(run, /\} catch \(e\) \{ failed = true; batchError = e; \}[\s\S]*try \{ out\.scrubbed \+= await scrubAddresses\(db\); \}/,
    'the clean-up runs even when a batch failed (code review, 2026-11-30)');
  assert.ok(run.indexOf('scrubAddresses(db)') < run.indexOf('throw batchError'), 'and before the failure is passed on');
  const caller = src.slice(src.indexOf('async function purgeDeletedMail('), src.indexOf('/* ── end Mailbox'));
  assert.match(caller, /send\('mailbox-purge:activity-log'/);
  assert.match(caller, /send\('mailbox-purge:gave-up'/);
  assert.match(caller, /activity line\(s\) cleaned/, 'not "lost a subject": an address clean-up counts too');
});

test('a batch that fails with an error that cannot carry the result still hands it on (code review, 2026-12-01)', async () => {
  const MAILPURGE = require('../tools/lib/mailbox-purge');
  const frozen = new Error('db gone');
  frozen.code = '57P01';
  frozen.detail = 'terminating connection due to administrator command';
  Object.freeze(frozen);
  const inner = new Error('socket hang up');
  const chained = Object.freeze(Object.assign(new Error('db gone'), { cause: inner, code: 'E' }));
  const readOnly = new Error('db gone');
  Object.defineProperty(readOnly, 'partial', { value: null, writable: false });
  const cases = [[frozen, 'db gone'], ['db gone', 'db gone'], [Object.freeze({ message: 'db gone' }), 'db gone'], [readOnly, 'db gone'],
    [undefined, 'mailbox purge: a batch failed'], [null, 'mailbox purge: a batch failed'], [Object.freeze({ message: 123 }), 'mailbox purge: a batch failed'], [chained, 'db gone'],
    [new Error(''), 'mailbox purge: a batch failed'], [{ message: '' }, 'mailbox purge: a batch failed'], [{ message: 'db gone' }, 'db gone']];
  for (const [thrown, message] of cases) {
    let scrubs = 0;
    const db = { query: async (sql) => {
      if (/SELECT id, deleted_at/.test(sql)) throw thrown;
      if (/UPDATE staff_activity/.test(sql)) { scrubs++; return { rowCount: 1, rows: [] }; }
      return { rowCount: 0, rows: [] };
    } };
    const err = await MAILPURGE.purgeDeleted({ db, days: 45 }).then(() => null, (e) => e);
    assert.ok(err instanceof Error, `${String(thrown)}: rejects with an Error, never as a run that worked`);
    assert.strictEqual(err.message, message);
    assert.ok(err === thrown || (Object.prototype.hasOwnProperty.call(err, 'cause') && err.cause === thrown),
      'the real failure is kept, as the cause when wrapped, even when it had a cause of its own');
    if (err !== thrown) assert.strictEqual(Object.getOwnPropertyDescriptor(err, 'cause').enumerable, false, 'set as new Error(m, { cause }) sets it');
    if (thrown === frozen) {
      assert.strictEqual(err.code, '57P01', 'with its code');
      assert.strictEqual(err.detail, frozen.detail, 'and its other fields');
      assert.strictEqual(err.stack, frozen.stack, 'and its stack, pointing where it failed');
    }
    assert.ok(err.partial, 'with what the run did');
    assert.strictEqual(err.partial.scrubbed, 2, 'the log clean-up still ran');
    assert.strictEqual(scrubs, 2);
  }
  /* A clean-up that throws something other than an Error still counts as
     failed, with an Error the alert and the log can read. */
  const driverStyle = { message: 'permission denied for table staff_activity', code: '42501' };
  for (const thrown of [undefined, null, '', 'denied', driverStyle, new Error(''), { message: '' }]) {
    const db = { query: async (sql) => {
      if (/UPDATE staff_activity/.test(sql)) throw thrown;
      return { rowCount: 0, rows: [] };
    } };
    const r = await MAILPURGE.purgeDeleted({ db, days: 45 });
    assert.ok(r.scrubError instanceof Error, `${String(thrown)}: the clean-up's failure is recorded`);
    assert.strictEqual(r.scrubError.message, thrown === 'denied' ? 'denied' : thrown === driverStyle ? driverStyle.message : 'activity log clean-up failed');
    if (thrown === driverStyle) assert.strictEqual(r.scrubError.code, '42501', 'with its code');
  }
  /* A file-error callback that throws, or rejects, never fails a batch;
     the file stays counted and its conversation waits (code review,
     2026-12-01). A failed in-use check is one alert naming how many files. */
  const fileDb = (...a) => {
    const failCheck = a.length > 0;
    const [inUse, files = 2] = a;
    let picks = 0;
    return { query: async (sql) => {
      if (/SELECT id, deleted_at/.test(sql)) return { rows: picks++ ? [] : [{ id: 7, give_up: false }, { id: 8, give_up: false }].slice(0, files) };
      if (/SELECT thread_id, file_url/.test(sql)) return { rows: [{ thread_id: 7, file_url: 'https://x/a.png' }, { thread_id: 8, file_url: 'https://x/b.png' }].slice(0, files) };
      if (/SELECT file_url FROM mail_messages/.test(sql)) { if (failCheck) throw inUse; return { rows: [] }; }
      return { rowCount: 0, rows: [] };
    } };
  };
  const fileSource = (u) => ({ resourceType: 'image', publicId: u.slice(-5, -4) });
  const quietErr = console.error;
  console.error = () => {};
  try {
    for (const onFileError of [() => { throw new Error('reporter broke'); }, async () => { throw new Error('reporter broke'); }]) {
      const r = await MAILPURGE.purgeDeleted({ db: fileDb(), days: 45, fileSource, destroy: async () => { throw new Error('cloudinary down'); }, onFileError });
      assert.strictEqual(r.fileErrors, 2);
      assert.strictEqual(r.waiting, 2);
    }
    const lookup = new Error('lookup failed');
    for (const [thrown, files, message] of [
      [lookup, 2, 'lookup failed (in-use check; 2 files held back, the first shown)'],
      [lookup, 1, 'lookup failed (in-use check; 1 file held back)'],
      ['refused', 1, 'refused (in-use check; 1 file held back)'],
      [undefined, 1, 'the in-use check failed (in-use check; 1 file held back)']]) {
      const told = [];
      const r = await MAILPURGE.purgeDeleted({ db: fileDb(thrown, files), days: 45, fileSource, destroy: async () => {}, onFileError: (e, url) => told.push([e, url]) });
      assert.strictEqual(r.fileErrors, files);
      assert.strictEqual(told.length, 1, 'one fault, one alert');
      assert.strictEqual(told[0][1], 'https://x/a.png', 'a real address');
      assert.strictEqual(told[0][0].message, message, 'always marked as the check\'s, even for one file');
      assert.strictEqual(told[0][0].cause, thrown, 'the original is its cause');
    }
    /* A callback that rejects while the console itself throws: still no
       failed batch and no stray rejection. */
    console.error = () => { throw new Error('console broke'); };
    const r = await MAILPURGE.purgeDeleted({ db: fileDb(), days: 45, fileSource, destroy: async () => { throw new Error('cloudinary down'); }, onFileError: async () => { throw new Error('reporter broke'); } });
    assert.strictEqual(r.fileErrors, 2);
    await new Promise((done) => setImmediate(done));
  } finally { console.error = quietErr; }
  /* One that can carry it is passed on as it is. */
  const plain = new Error('db gone');
  const db = { query: async (sql) => { if (/SELECT id, deleted_at/.test(sql)) throw plain; return { rowCount: 0, rows: [] }; } };
  const err = await MAILPURGE.purgeDeleted({ db, days: 45 }).then(() => null, (e) => e);
  assert.strictEqual(err, plain);
  assert.ok(err.partial);
});

test('a failed purge: a clean-up failure is always its own alert, and what it erased is still logged (code review, 2026-12-01)', () => {
  const lift = (name) => src.slice(src.indexOf(`function ${name}(`), src.indexOf('\n}\n', src.indexOf(`function ${name}(`)) + 2);
  const sent = [];
  const reportError = (kind, e) => { sent.push([kind, e.message]); return Promise.resolve(); };
  const make = new Function('reportError', 'MAILPURGE', `${lift('mailPurgeAlerts')}\n${lift('mailPurgeSummary')}\nreturn { mailPurgeAlerts, mailPurgeSummary };`);
  const { mailPurgeAlerts, mailPurgeSummary } = make(reportError, { GIVE_UP_DAYS: 7 });
  mailPurgeAlerts({ scrubError: new Error('Connection terminated unexpectedly'), gaveUp: 0 });
  assert.deepStrictEqual(sent, [['mailbox-purge:activity-log', 'Connection terminated unexpectedly']],
    'never matched to the batch\'s failure by its wording: the same words can be two faults');
  sent.length = 0;
  mailPurgeAlerts({ scrubError: new Error('x'), gaveUp: 2 });
  assert.deepStrictEqual(sent.map((s) => s[0]), ['mailbox-purge:activity-log', 'mailbox-purge:gave-up']);
  assert.strictEqual(mailPurgeSummary({ threads: 100, messages: 900, files: 3, waiting: 0, fileErrors: 0, scrubbed: 0 }),
    '100 erased (900 messages, 3 files)');
  assert.strictEqual(mailPurgeSummary({ threads: 0, messages: 0, files: 0, waiting: 0, fileErrors: 0, scrubbed: 0, scrubError: null }), '',
    'a failed run with nothing erased logs no line of its own');
});

test('a purge run that fails part way alerts on and logs what it erased, then fails the sweep step (code review, 2026-12-01)', async () => {
  const lift = (head) => { const i = src.indexOf(head); return src.slice(i, src.indexOf('\n}\n', i) + 2); };
  const sent = [], logged = [];
  let reportImpl = (kind, e) => { sent.push([kind, e.message]); return Promise.resolve(); };
  const reportError = (kind, e) => reportImpl(kind, e);
  const quiet = { log: (s) => logged.push(s), error() {}, warn() {} };
  const MAILPURGE = { GIVE_UP_DAYS: 7 };
  const make = new Function('MAILPURGE', 'MB', 'pool', 'CHATFILES', 'QPHOTOS', 'cloudinary', 'reportError', 'console',
    `${lift('async function purgeDeletedMail(')}\n${lift('function mailPurgeSummary(')}\n${lift('function mailPurgeAlerts(')}\nreturn purgeDeletedMail;`);
  const run = make(MAILPURGE, { PURGE_AFTER_DAYS: 45 }, {}, {}, {}, {}, reportError, quiet);
  const partial = { threads: 100, messages: 900, files: 3, fileErrors: 0, waiting: 0, gaveUp: 1, scrubbed: 0, scrubError: new Error('permission denied') };
  const failure = Object.assign(new Error('db gone'), { partial });
  MAILPURGE.purgeDeleted = async () => { throw failure; };
  await assert.rejects(run(), (e) => e === failure, 'the sweep step still fails, and reports the batch');
  assert.deepStrictEqual(sent.map((x) => x[0]).sort(), ['mailbox-purge:activity-log', 'mailbox-purge:gave-up'], 'what was erased before it is alerted on');
  assert.strictEqual(logged.length, 1);
  assert.match(logged[0], /100 erased \(900 messages, 3 files\)/, 'and logged');
  assert.match(logged[0], /activity log clean-up failed: permission denied/, 'the console keeps the clean-up failure, whatever the digest can record');
  /* Reporting it can never replace the batch's own failure. */
  const odd = Object.assign(new Error('db gone'), { partial: { get scrubError() { throw new Error('boom'); } } });
  MAILPURGE.purgeDeleted = async () => { throw odd; };
  await assert.rejects(run(), (e) => e === odd);
  sent.length = 0; logged.length = 0;
  MAILPURGE.purgeDeleted = async () => ({ threads: 2, messages: 5, files: 0, fileErrors: 0, waiting: 0, gaveUp: 0, scrubbed: 1 });
  assert.strictEqual(await run(), '2 erased (5 messages, 0 files), 1 activity line(s) cleaned');
  assert.deepStrictEqual(sent, []);

  /* An alert that throws on the spot: the log line still comes first, the
     other alert is still tried, the batch's failure is still the one passed
     on, and a run that worked still worked (code review, 2026-12-01). */
  const tried = [];
  reportImpl = (kind) => { tried.push(kind); throw new Error('sentry down'); };
  logged.length = 0;
  MAILPURGE.purgeDeleted = async () => { throw failure; };
  await assert.rejects(run(), (e) => e === failure);
  assert.strictEqual(logged.length, 1, 'what was erased is logged');
  assert.deepStrictEqual(tried.sort(), ['mailbox-purge:activity-log', 'mailbox-purge:gave-up'], 'each alert on its own');
  MAILPURGE.purgeDeleted = async () => ({ threads: 1, messages: 1, files: 0, fileErrors: 0, waiting: 0, gaveUp: 1, scrubbed: 0 });
  assert.strictEqual(await run(), '1 erased (1 messages, 0 files)', 'not turned into a failed run');
});

test('order mentions: a trigram index, built after listening without blocking writes; a database without pg_trgm still runs', () => {
  const init = src.slice(src.indexOf('async function initStaffTables('), src.indexOf('CREATE TABLE IF NOT EXISTS mail_seen'));
  assert.doesNotMatch(init, /gin_trgm_ops|pg_trgm/, 'not in initDB: it held the deploy back (code review, 2026-11-30)');
  const fn = src.slice(src.indexOf('async function ensureMailMentionIndex('), src.indexOf('\n}\n', src.indexOf('async function ensureMailMentionIndex(')));
  assert.match(fn, /CREATE EXTENSION IF NOT EXISTS pg_trgm/);
  assert.match(fn, /CREATE INDEX CONCURRENTLY IF NOT EXISTS mail_messages_body_trgm_idx ON mail_messages USING gin \(body gin_trgm_ops\)/);
  assert.match(fn, /indisvalid[\s\S]*DROP INDEX CONCURRENTLY IF EXISTS mail_messages_body_trgm_idx/, 'a build cut off part way is made again');
  /* Its own connection: one copy builds at a time, a stuck transaction is a
     logged failure, and the lock and limits go with the connection (code
     review, 2026-11-30). */
  assert.match(fn, /const client = new Client\(\{ \.\.\.PG_CONFIG, connectionTimeoutMillis: 30000 \}\);/,
    'not one of the pool\'s: the app keeps all of them during a build; a stalled connect fails and is reported (code review, 2026-12-01)');
  assert.doesNotMatch(fn, /pool\.(query|connect)/);
  assert.match(fn, /client\.on\('error', /, 'a dropped connection is logged, not a crash');
  assert.match(src, /const \{ Pool, Client \} = require\('pg'\);/);
  assert.match(fn, /SET lock_timeout = '5min'[\s\S]*SET statement_timeout = '30min'[\s\S]*pg_try_advisory_lock\(hashtext\('mail_messages_body_trgm_idx'\)\)[\s\S]*if \(!got\) return/);
  assert.ok(fn.indexOf('pg_try_advisory_lock') < fn.indexOf('indisvalid'), 'the lock is held before an invalid index is judged broken');
  assert.match(fn, /\} finally \{\s+await client\.end\(\)\.catch\(\(\) => \{\}\);/);

  /* The startup block, found by the comment that opens its after-listening
     work (the shortest unique text). */
  const after = src.indexOf('/* After listening, so it never holds up a deploy. */');
  assert.ok(after > 0, 'the after-listening block is found');
  const listen = src.slice(after, src.indexOf('.catch(err => {', after));
  assert.match(listen, /ensureMailMentionIndex\(\)[\s\S]*\.catch\(\(e\) => \{\s+console\.error\(/, 'after listening; logged, not fatal');
  assert.match(listen, /reportError\('mailbox-mention-index', e\)/, 'and in the error digest, since a slow search says nothing (code review, 2026-11-30)');
  const comment = src.slice(src.indexOf('/* The conversations with a message that mentions an order'), src.indexOf('const MAIL_MENTION_IDS_SQL = '));
  assert.doesNotMatch(comment, /async function/, 'the mention query\'s comment sits on the mention query');
  assert.match(src, /WHERE m\.body ILIKE \$4 AND m\.body ~ \$3/, 'the pre-check the index answers stays in the mention query');
});

test('deleted: in no list, card, badge or alert, because every one is built on MAIL_MINE_SQL', () => {
  const mine = src.match(/const MAIL_MINE_SQL = `([^`]+)`/);
  assert.ok(mine);
  assert.match(mine[1], /^\(t\.deleted_at IS NULL AND \(\$1 = 'owner' OR EXISTS/);
  for (const f of ['async function mailUnreadCount(', 'async function mailDashboard(', 'async function mailForOrder(',
                   'async function mailProjectCard(', 'async function unreadConversations(']) {
    assert.match(fn(f), /\$\{MAIL_MINE_SQL\}/, f);
  }
  const listed = src.match(/const MAIL_LISTED_SQL = `([^`]+)`/);
  assert.match(listed[1], /\$\{MAIL_MINE_SQL\} OR \(\$1 = 'owner' AND t\.deleted_at IS NOT NULL\)/, 'the Deleted folder is the owner\'s alone');
  assert.match(fn('async function ownerTaggedCodes('), /t\.deleted_at IS NULL/, 'a deleted conversation never shares a job');
  const loader = fn('async function mailThreadFor(');
  assert.match(loader, /if \(t\.deleted_at && !\(withDeleted && reader === 'owner'\)\) return null;/);
  /* Only reading routes ask for deleted ones; every write route loads it without. */
  assert.match(route("app.get('/admin/mailbox/:id', requireAdmin"), /mailThreadFor\(req\.params\.id, actor, \{ withDeleted: true \}\)/);
  assert.match(route("app.get('/admin/mailbox/file/:id', requireAdmin"), /mailThreadFor\(m\.thread_id, actor, \{ withDeleted: true \}\)/);
  for (const sig of ["app.post('/admin/mailbox/:id/reply', requireAdmin", "app.post('/admin/mailbox/:id/status', requireAdmin",
                     "app.post('/admin/mailbox/:id/edit', requireAdmin", "app.post('/admin/mailbox/:id/project', requireAdmin"]) {
    assert.doesNotMatch(route(sig), /withDeleted/, sig);
  }
  const page = route("app.get('/admin/mailbox/:id', requireAdmin");
  assert.match(page, /\$\{gone \? '' : `<form method="post" action="\/admin\/mailbox\/\$\{t\.id\}\/reply"/, 'no reply box on a deleted one');
  assert.match(page, /\$\{mine && !gone \? `<details/, 'no edits on a deleted one');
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
  assert.match(list, /mailAboutText\(t, tasksById, projectsById\)/);
});

test('an order is linked on a conversation only while the reader can open it', () => {
  const about = fn('async function mailAboutBaseHtml(');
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
  assert.match(start, /mailNewPage\(res, actor, \{ code, task: taskId, project: projectSent \? \(projectAsked \|\| ''\) : undefined, to: ids \|\| \[\], subject: [^}]*body, fileUrl, fileName, err \}, 400\)/);
  const page = fn('async function mailNewPage(');
  assert.match(page, /const body = v\.body != null \? v\.body :/, 'what was typed wins over the quoted note');
  assert.match(page, /\$\{escEmail\(body\)\}<\/textarea>/);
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
  /* A Delete that got in first is seen under the lock. */
  assert.match(reply, /SELECT deleted_at FROM mail_threads WHERE id = \$1 FOR UPDATE/);
  assert.ok(reply.indexOf('lock.deleted_at') < reply.indexOf('addMailMessage(client'), 'refused before anything is written');
});

test('Team chat and the mailbox share one file picker and one download', () => {
  assert.strictEqual((src.match(/function jtFilePicker\(o\)/g) || []).length, 1);
  assert.strictEqual((src.match(/\$\{CHAT_FILE_PICKER_FN\}/g) || []).length, 2);
  assert.match(route("app.get('/admin/mailbox/file/:id', requireAdmin"), /await sendChatFile\(res, src, m\.file_name, 'mailbox'\)/);
  assert.strictEqual((src.match(/Readable\.fromWeb\(r\.body\), res, \(e\) => \{ if \(e\) console\.error\(`\$\{label\} file/g) || []).length, 1);
});

/* ── Bulk Done, Archive, order mentions (owner, 2026-11-28) ──────────────── */

test('Archive: one folder definition, in SQL, on done_at; the day count is a constant', () => {
  const sql = src.match(/const MAIL_FOLDER_CASE_SQL = `([^`]+)`/);
  assert.ok(sql, 'MAIL_FOLDER_CASE_SQL');
  assert.match(sql[1], /^\(CASE WHEN t\.deleted_at IS NOT NULL THEN 'deleted' WHEN t\.status = 'open' THEN 'open'/, 'deleted first; an open one is never archived');
  assert.match(sql[1], /WHEN COALESCE\(t\.done_at, t\.last_message_at\) < NOW\(\) - interval '\$\{Number\(MB\.ARCHIVE_AFTER_DAYS\)\} days' THEN 'archive'/);
  assert.match(sql[1], /ELSE 'done' END/);
  assert.doesNotMatch(src, /MAIL_ARCHIVED_SQL|MAIL_FOLDER_SQL\b|MB\.folderFor|MB\.inArchive/, 'no second definition (code review, 2026-11-28)');
  assert.strictEqual(MB.folderFor, undefined);
  assert.strictEqual(MB.inArchive, undefined);
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(list, /WHERE \$\{MAIL_FOLDER_CASE_SQL\} = \$6 AND \$\{MAIL_LISTED_SQL\}/, 'the folder is a bound value');
  assert.match(list, /AND \(\$6 = 'deleted' OR t\.status = \(CASE WHEN \$6 = 'open' THEN 'open' ELSE 'done' END\)\)/, 'the status index can narrow it');
  assert.match(list, /SELECT \$\{MAIL_FOLDER_CASE_SQL\} AS folder, COUNT\(\*\)::int AS n FROM mail_threads t WHERE \$\{MAIL_LISTED_SQL\}/, 'the counts use the same definition');
  assert.match(list, /const asked = MB\.folderOf\(req\.query\.folder\);\s*const folder = asked === 'deleted' && !owner \? 'open' : asked;/, 'a helper never gets the Deleted folder');
  assert.match(list, /\.\.\.\(owner \? \[\{ label: 'Deleted'/);
  assert.match(list, /label: 'Archive', href: '\/admin\/mailbox\?folder=archive'/);
  assert.match(fn('async function mailThreadFor('), /SELECT t\.\*, \$\{MAIL_FOLDER_CASE_SQL\} AS folder FROM mail_threads t WHERE t\.id = \$1/);
  assert.match(fn('async function mailForOrder('), /SELECT t\.\*, \$\{MAIL_FOLDER_CASE_SQL\} AS folder/);
  assert.match(fn('async function mailOrderCard('), /t\.folder === 'archive' \? pill\('Archived'/);
  assert.match(fn('async function mailDashboard('), /\$\{MAIL_FOLDER_CASE_SQL\} AS folder/, 'the dashboards too (code review, 2026-11-29)');
  assert.match(fn('async function mailDashboard('), /t\.folder === 'archive' \? pill\('Archived', 'neutral'\)/);
  assert.match(route("app.get('/admin/mailbox', requireAdmin"), /const emptyDone = n\.archive/, 'an empty Done says where the older ones went');
  assert.match(route("app.get('/admin/mailbox/:id', requireAdmin"), /mailListHref\(MB\.folderOf\(t\.folder\), ''\)/, 'the back link opens its folder');
});

test('bulk picks: Mark Done, Reopen, and the owner\'s Delete and Restore; each tick is id:last message; too many refused, not cut', () => {
  assert.strictEqual(MB.bulkAction('done'), 'done');
  assert.strictEqual(MB.bulkAction('open'), 'open');
  assert.strictEqual(MB.bulkAction('delete'), 'delete');
  assert.strictEqual(MB.bulkAction('restore'), 'restore');
  assert.strictEqual(MB.bulkAction('erase'), null);
  assert.strictEqual(MB.bulkAction('toString'), null);
  assert.strictEqual(MB.bulkAction(undefined), null);
  assert.ok(MB.mayBulk('owner', 'delete') && MB.mayBulk('owner', 'restore') && MB.mayBulk('owner', 'done'));
  assert.ok(!MB.mayBulk('staff:2', 'delete') && !MB.mayBulk('staff:2', 'restore'), 'helpers never delete or restore');
  assert.ok(MB.mayBulk('staff:2', 'done') && MB.mayBulk('staff:2', 'open'));
  assert.ok(!MB.mayBulk('owner', null));
  assert.strictEqual(MB.purgeDate('2026-11-29T12:00:00Z').toISOString(), '2027-01-13T12:00:00.000Z');
  assert.strictEqual(MB.purgeDate(null), null);
  assert.deepStrictEqual(MB.pickTicks(['4:10', '4:12', '9:0', 'x', '0:3', '-2:1', '1.5:2', '7', '8:', ':5', '6:007']),
    [{ id: 4, last: '10' }, { id: 9, last: '0' }, { id: 6, last: '7' }], 'malformed ticks dropped, each conversation once');
  assert.deepStrictEqual(MB.pickTicks('7:3'), [{ id: 7, last: '3' }]);
  assert.deepStrictEqual(MB.pickTicks(undefined), []);
  assert.deepStrictEqual(MB.pickTicks(''), []);
  assert.deepStrictEqual(MB.pickTicks([{ a: 1 }, '2:5']), [{ id: 2, last: '5' }], 'an object value is dropped');
  assert.strictEqual(MB.pickTicks(Array.from({ length: MB.BULK_MAX + 1 }, (_, i) => `${i + 1}:1`)), null);
  assert.strictEqual(MB.pickTicks(Array.from({ length: MB.BULK_MAX }, (_, i) => `${i + 1}:1`)).length, MB.BULK_MAX);
});

test('bulk route: signed-in helpers too, only their own conversations; Delete and Restore the owner\'s; logged', () => {
  assert.strictEqual(STAFF.permForRoute('POST', '/admin/mailbox/bulk'), 'any');
  const bulk = route("app.post('/admin/mailbox/bulk', requireAdmin");
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(bulk, /MB\.bulkAction\(b\.action\)/);
  assert.match(bulk, /if \(!MB\.mayBulk\(reader, action\)\) return back\(res, to, 'err', 'Only June can delete or restore conversations\.'\)/);
  assert.ok(bulk.indexOf('MB.mayBulk(') < bulk.indexOf("'BEGIN'"), 'refused before anything is touched');
  assert.match(bulk, /MB\.pickTicks\(b\.ids\)/);
  assert.match(bulk, /if \(ticks === null\)/, 'too many is refused');
  assert.match(bulk, /if \(!ticks\.length\)/, 'nothing ticked is refused');
  const updates = bulk.match(/UPDATE mail_threads t SET[^`]+/g) || [];
  assert.strictEqual(updates.length, 4, 'Delete, Restore, Done, Reopen');
  assert.match(updates[0], /SET deleted_at = NOW\(\)\s+FROM unnest\(\$2::int\[\], \$3::bigint\[\]\) AS x\(id, last\)\s+WHERE t\.id = x\.id AND \$1 = 'owner' AND t\.deleted_at IS NULL\s+AND NOT EXISTS \(SELECT 1 FROM mail_messages m WHERE m\.thread_id = t\.id AND m\.id > x\.last\)/,
    'a conversation with a reply since the list loaded is not deleted (code review, 2026-11-29)');
  assert.match(updates[1], /SET deleted_at = NULL\s+WHERE t\.id = ANY\(\$2::int\[\]\) AND \$1 = 'owner' AND t\.deleted_at IS NOT NULL\s+AND t\.deleted_at >= NOW\(\) - interval '\$\{Number\(MB\.PURGE_AFTER_DAYS\)\} days'/,
    'no Restore once the purge may be removing its files');
  assert.match(bulk, /if \(action === 'delete' \|\| action === 'restore'\) \{[\s\S]*?ORDER BY t\.id FOR UPDATE/, 'locked in id order, as everything else locks them');
  assert.match(bulk, /DELETE FROM notifications WHERE kind = 'mail' AND ref LIKE ANY\(\$1::text\[\]\)/, 'off everyone\'s notifications; the sweep makes them again after a Restore');
  assert.match(bulk, /const tooLate = late \?/, 'Restore names the 45 days only when that is why');
  assert.match(bulk, /if \(n\) notifyNow\(\);/);
  assert.match(bulk, /String\(b\.from \|\| ''\) === 'thread' \? `\/admin\/mailbox\/\$\{Number\(changed\[0\]\.id\)\}`/, 'Restore from its page goes back to it');
  assert.match(updates[2], /WHERE t\.id = x\.id AND t\.status = 'open' AND \$\{MAIL_MINE_SQL\}/);
  assert.match(updates[3], /WHERE t\.id = ANY\(\$2::int\[\]\) AND t\.status = 'done' AND \$\{MAIL_MINE_SQL\}/);
  assert.doesNotMatch(bulk, /DELETE FROM mail_/, 'a Delete only hides it');
  assert.match(list, /data-mbconfirm="Delete the \{n\} ticked\?/, 'Delete asks first');
  assert.match(src, /by\.hasAttribute\('data-mbconfirm'\)\s*&& !window\.confirm\(/);
  assert.match(bulk, /logActivity\(actor, MAIL_BULK_LOG\[action\], \{ type: 'mail' \}/, 'a wrong Select all can be traced');
  assert.match(src, /const MAIL_BULK_LOG = \{ done: 'mailbox bulk done', open: 'mailbox bulk reopened', delete: 'mailbox bulk deleted', restore: 'mailbox bulk restored' \}/);
  assert.match(bulk, /ids: changed\.map\(\(r\) => r\.id\)/);
  assert.match(list, /owner \? `<button type="submit" name="action" value="delete"/, 'only the owner is shown Delete');
  assert.match(list, /value="restore" class="btn" data-mbgo>Restore</);
});

test('single Mark Done leaves open a conversation with a message after the page loaded (code review, 2026-11-29)', () => {
  const status = route("app.post('/admin/mailbox/:id/status', requireAdmin");
  assert.match(status, /SELECT 1 FROM mail_threads WHERE id = \$1 FOR UPDATE/, 'locked first, as the reply route locks');
  assert.ok(status.indexOf('FOR UPDATE') < status.indexOf("SET status = 'done'"), 'then checked in its own statement');
  assert.match(status, /\$3::bigint IS NULL OR NOT EXISTS \(SELECT 1 FROM mail_messages m WHERE m\.thread_id = \$1 AND m\.id > \$3::bigint\)/);
  assert.match(status, /Not marked Done: a new message came in since you opened it/);
  assert.match(status, /if \(!doneNow && \(!now \|\| now\.deleted_at\)\) return back\(res, '\/admin\/mailbox', 'err'/, 'no success when nothing was saved');
  assert.match(status, /if \(!doneNow && now\.status !== 'done'\) return back\(/);
  assert.match(status, /WHERE id = \$1 AND deleted_at IS NULL`, \[t\.id\]\);\s*if \(!reopened\) return back\(res, '\/admin\/mailbox', 'err'/, 'Reopen never touches a deleted one');
  assert.match(route("app.get('/admin/mailbox/:id', requireAdmin"), /<input type="hidden" name="last" value="\$\{lastShown\}">/);
});

test('bulk Mark Done leaves open a conversation with a message after the one its row showed', () => {
  const bulk = route("app.post('/admin/mailbox/bulk', requireAdmin");
  assert.match(bulk, /ORDER BY t\.id FOR UPDATE/, 'the rows are locked first, as the reply route locks its row');
  assert.match(bulk, /FROM unnest\(\$2::int\[\], \$3::bigint\[\]\) AS x\(id, last\)/);
  assert.match(bulk, /NOT EXISTS \(SELECT 1 FROM mail_messages m WHERE m\.thread_id = t\.id AND m\.id > x\.last\)/);
  assert.match(bulk, /EXISTS \(SELECT 1 FROM mail_messages m WHERE m\.thread_id = t\.id AND m\.id > x\.last\)/, 'and says how many stayed open');
  assert.doesNotMatch(bulk, /asof|timestamptz/, 'no clock comparison (code review, 2026-11-28)');
  assert.match(route("app.post('/admin/mailbox/:id/reply', requireAdmin"), /SELECT deleted_at FROM mail_threads WHERE id = \$1 FOR UPDATE/);
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(list, /value="\$\{Number\(t\.id\)\}:\$\{last \? Number\(last\.id\) : 0\}"/);
  assert.doesNotMatch(list, /asof/);
});

test('the list: a tick box beside each link, never inside it; the button works without the script', () => {
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(list, /<input type="checkbox" class="mb-tick" name="ids" value="[^"]+"[^>]*>\s*<a class="mb-link"/);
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
  assert.match(forOrder, /t\.quote_code = \$2 OR t\.subject ~ \$3 OR t\.id IN \(\$\{MAIL_MENTION_IDS_SQL\}\)/);
  assert.match(forOrder, /MB\.orderMentionSql\(code\), MB\.mentionLike\(code\), MAIL_NOTE_SUBJECT_RE/);
  assert.match(forOrder, /ORDER BY \(t\.status = 'open'\) DESC/, 'open ones first');
  const ids = src.match(/const MAIL_MENTION_IDS_SQL = `([^`]+)`/);
  assert.ok(ids, 'one mention query for the job page and the search');
  assert.match(ids[1], /WHERE m\.body ILIKE \$4 AND m\.body ~ \$3/, 'the cheap check first, in one pass');
  assert.doesNotMatch(ids[1], /m\.thread_id = t\.id/, 'not one pass per conversation');
  assert.match(ids[1], /NOT \(\$\{mailNoteThreadSql\('\$5'\)\} AND NOT EXISTS \(SELECT 1 FROM mail_messages e WHERE e\.thread_id = m\.thread_id AND e\.id < m\.id\)\)/,
    'a clock-in note\'s own task list is not a mention');
  /* A note is its subject AND the shape the clock-in makes, so one started by
     hand with a subject like it still counts (code review, 2026-11-29). */
  assert.match(src, /const mailNoteThreadSql = \(param\) => `\(n\.subject ~ \$\{param\} AND n\.created_by LIKE 'staff:%' AND n\.quote_code IS NULL AND n\.task_id IS NULL\)`;/);
  const msgs = fn('async function mailOrderMessages(');
  assert.match(msgs, /\(m\.body ~ \$2 AND NOT \(\$\{mailNoteThreadSql\('\$3'\)\} AND m\.id = MIN\(m\.id\) OVER \(PARTITION BY m\.thread_id\)\)\) AS mentions/);
  assert.match(msgs, /ROW_NUMBER\(\) OVER \(PARTITION BY y\.thread_id, y\.mentions ORDER BY y\.id DESC\)/);
  assert.match(msgs, /WHERE rn <= \$\{MAIL_ORDER_SHOWN\}/, 'a bounded number per conversation');
  const card = fn('async function mailOrderCard(');
  assert.match(card, /mailOrderMessages\(ids, code\)/);
  assert.match(card, /escEmail\(clip\(String\(x\.body\)\)\)/, 'message text is escaped');
  assert.doesNotMatch(card, /INSERT INTO mail_seen/, 'showing it there is not reading it');
});

test('the pre-check finds everything the word match finds', () => {
  assert.strictEqual(MB.mentionLike('ab12cd'), '%AB12CD%');
  assert.strictEqual(MB.mentionLike('KQ7M2XH4PZ'), '%KQ7M2XH4PZ%');
  assert.strictEqual(MB.mentionLike("x') OR 1=1"), '', 'not a code');
  const like = (pat, t) => new RegExp(pat.replace(/%/g, '.*'), 'is').test(t);
  for (const [t, code] of [['re #ab12cd.', 'AB12CD'], ['Order SHIRTS is late', 'SHIRTS'], ['(KQ7M2XH4PZ)', 'KQ7M2XH4PZ']]) {
    assert.ok(MB.mentionsOrder(t, code) && like(MB.mentionLike(code), t), t);
  }
});

test('clock-in note subjects are recognised by one pattern, in JavaScript and Postgres alike', () => {
  const CLOCKNOTE = require('../tools/lib/clockin-note');
  const re = new RegExp(CLOCKNOTE.SUBJECT_PATTERN);
  assert.ok(re.test(MB.cleanSubject(CLOCKNOTE.subjectFor('Ana', '2026-11-03'))));
  assert.ok(re.test(MB.cleanSubject(CLOCKNOTE.subjectFor('A'.repeat(300), '2026-12-31'))), 'a long name never cuts the date off');
  assert.ok(!re.test('Proof for AB12CD'));
  assert.ok(!re.test("Ana: today's tasks (Tue Nov 3) about AB12CD"), 'only at the end');
  assert.match(src, /const MAIL_NOTE_SUBJECT_RE = CLOCKNOTE\.SUBJECT_PATTERN;/);
});

test('searching an order code: with or without #, its Order code; message text only for a real order', () => {
  const list = route("app.get('/admin/mailbox', requireAdmin");
  assert.match(list, /const qShape = q\.trim\(\)\.toUpperCase\(\)\.replace\(\/\^#\/, ''\)/);
  assert.match(list, /t\.quote_code = \$8/, 'the code without its #');
  assert.match(list, /SELECT 1 FROM quotes WHERE code = \$1/);
  assert.match(list, /\(\$9 AND t\.id IN \(\$\{MAIL_MENTION_IDS_SQL\}\)\)/);
  assert.doesNotMatch(list, /UPPER\(\$2\)/);
  /* "#AB12CD" finds a subject that says AB12CD (code review, 2026-11-29). */
  assert.match(list, /const like = `%\$\{\(qCode \|\| q\)\.replace/);
});

test('a mailbox card that fails to load says so instead of vanishing (code review, 2026-11-29)', () => {
  assert.match(route("app.get('/admin/design/:code', requireAdmin"), /mailOrderCard\(code, currentActor\(\) \|\| OWNER_ACTOR\)\s*\.catch\(\(e\) => mailCardFailed\(e, 'design page'\)\)/);
  assert.match(route("app.get('/admin/projects/:id', requireAdmin"), /mailProjectCard\(p, actor, roster\)\.catch\(\(e\) => mailCardFailed\(e, 'project'\)\)/);
  assert.match(fn('function mailCardFailed('), /Could not load the team conversations here/);
});

test('a Project box: empty is No project, whole numbers are a pick, anything else is refused', () => {
  assert.deepStrictEqual(MB.pickProject(''), { id: null });
  assert.deepStrictEqual(MB.pickProject(undefined), { id: null });
  assert.deepStrictEqual(MB.pickProject(' 12 '), { id: 12 });
  for (const junk of ['abc', '12abc', '-3', '0', '1.5', ['1', '2'], '9999999999']) assert.strictEqual(MB.pickProject(junk), null, String(junk));
  assert.match(route("app.post('/admin/mailbox/:id/project', requireAdmin"), /if \(!pick\) return back\(res, `\/admin\/mailbox\/\$\{t\.id\}#project`, 'err'/);
  assert.match(route("app.post('/admin/mailbox', requireAdmin"), /if \(projectSent && !projectPicked\) return await again\(/);
});

test('previews are cut on whole characters', () => {
  assert.strictEqual(MB.clip('ab😀cd', 3), 'ab😀…');
  assert.strictEqual(MB.clip('abc', 3), 'abc');
  assert.strictEqual(MB.clip(null, 3), '');
});

test('the design page shows the order\'s conversations too', () => {
  assert.match(route("app.get('/admin/design/:code', requireAdmin"), /mailOrderCard\(code, currentActor\(\) \|\| OWNER_ACTOR\)/);
});

test('the job-sharing rule is unchanged: only the Order code the owner set shares a job', () => {
  const tagged = fn('async function ownerTaggedCodes(');
  assert.doesNotMatch(tagged, /orderMentionSql|mail_messages/, 'a mention in a message never opens a job for a helper');
});

/* ── Conversations follow their project (owner, 2026-11-28) ──────────────── */

test('a project is picked only from open ones the person can see', () => {
  const pick = fn('async function mailProjectFor(');
  assert.match(pick, /intIn\(id\)/);
  assert.match(pick, /!p\.archived_at && projectVisibleTo\(p, actor\)/);
  const choices = fn('async function mailProjectChoices(');
  assert.match(choices, /archived_at IS NULL AND \(\$1::int IS NULL OR assigned_to = \$1\)/);
  assert.match(choices, /actor\.kind === 'staff' \? actor\.id : null/, 'a helper sees only the projects for them');
});

test('starting one: the project is checked; a step\'s project is the default, and No project stays No project', () => {
  const create = route("app.post('/admin/mailbox', requireAdmin");
  assert.match(create, /const proj = stepProject && Number\(stepProject\.id\) === projectAsked \? stepProject : await mailProjectFor\(projectAsked, actor\);\s*if \(!proj\) return await again\(/,
    'any project but the step\'s own must be one the person can see');
  assert.match(create, /SELECT project_id, assigned_to FROM staff_tasks WHERE id = \$1 AND/);
  assert.ok(create.indexOf('stepProject = await mailStepProjectFor(rows[0], actor)') < create.indexOf('if (projectAsked)'), 'the step is checked first');
  const stepFor = fn('async function mailStepProjectFor(');
  assert.match(stepFor, /const mine = actor\.kind !== 'staff' \|\| Number\(task\.assigned_to\) === Number\(actor\.id\);/);
  assert.match(stepFor, /return mine \? mailStepProject\(task\.project_id\) : mailProjectFor\(task\.project_id, actor\);/,
    'an unassigned step in a project hidden from this helper never shows its title');
  assert.match(create, /const projectSent = Object\.prototype\.hasOwnProperty\.call\(b, 'project_id'\);/);
  assert.match(create, /\} else if \(!projectSent && stepProject\) \{\s*projectId = stepProject\.id;/, 'the step\'s project only when the form did not say');
  assert.match(fn('async function mailStepProject('), /return p && !p\.archived_at \? p : null;/);
  assert.match(fn('async function mailNewPage('), /if \(stepProject && !projects\.some\(\(p\) => Number\(p\.id\) === Number\(stepProject\.id\)\)\) projects\.unshift\(stepProject\);/,
    'the step\'s project is offered even when it is someone else\'s (code review, 2026-11-29)');
  assert.match(fn('async function mailNewPage('), /const wantProject = v\.project != null \? intIn\(v\.project\) \|\| null : \(task && task\.project_id\) \|\| null;/);
  assert.match(create, /INSERT INTO mail_threads \(subject, quote_code, task_id, created_by, project_id\) VALUES \(\$1, \$2, \$3, \$4, \$5\)/);
});

test('moving one under a project: in it, the owner or whoever started it, a project they can see', () => {
  assert.strictEqual(STAFF.permForRoute('POST', '/admin/mailbox/:id/project'), 'any');
  const move = route("app.post('/admin/mailbox/:id/project', requireAdmin");
  assert.match(move, /mailThreadFor\(req\.params\.id, actor\)/);
  assert.match(move, /if \(reader !== 'owner' && t\.created_by !== reader\)/);
  assert.match(move, /mailProjectFor\(asked, actor\)/);
  assert.match(move, /UPDATE mail_threads SET project_id = \$2 WHERE id = \$1/);
});

test('the project page lists the conversations under it, only ones you are in; project_id is the one record', () => {
  const card = fn('async function mailProjectCard(');
  assert.match(card, /WHERE \$\{MAIL_MINE_SQL\} AND t\.project_id = \$2\n/);
  assert.doesNotMatch(card, /staff_tasks/, 'a step never keeps one on a project it was taken off (code review, 2026-11-29)');
  assert.match(fn('function mailProjectIdOf('), /return Number\(t\.project_id\) \|\| null;/);
  /* Conversations started from a step before the column: put under it once, when the column is new. */
  assert.match(src, /if \(!hadProjectCol\.length\) \{\s*await pool\.query\(`UPDATE mail_threads t SET project_id = s\.project_id FROM staff_tasks s/);
  assert.match(fn('async function mailProjectChoices('), /ORDER BY created_at DESC, id DESC LIMIT \$\{MAIL_PROJECT_CHOICES\}/, 'newest first, as on the projects list');
  assert.match(card, /mailLatestMessages\(ids, 2\)/, 'a bounded number of messages per conversation');
  assert.match(card, /SELECT t\.\*, \$\{MAIL_FOLDER_CASE_SQL\} AS folder/, 'its Archived pill from the one folder definition');
  assert.match(card, /t\.folder === 'archive' \? pill\('Archived'/);
  assert.match(card, /escEmail\(clip\(String\(x\.body\)\)\)/);
  assert.doesNotMatch(card, /staffRoster\(\)/, 'the page\'s roster, not a second one');
  assert.match(route("app.get('/admin/projects/:id', requireAdmin"), /mailProjectCard\(p, actor, roster\)/);
  assert.match(fn('async function mailLatestMessages('), /WHERE rn <= \$2/);
});

test('a project is linked on a conversation only for someone who may open it', () => {
  const about = fn('async function mailAboutHtml(');
  assert.match(about, /projectVisibleTo\(proj, actor\)/);
  assert.match(about, /escEmail\(proj\.title\)/);
});
