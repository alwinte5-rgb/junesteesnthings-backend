'use strict';

/* Erasing deleted mailbox conversations for good (owner, 2026-11-29: Delete
   is "hidden but kept ... they delete permanently after 45 days").

   A Delete only sets mail_threads.deleted_at, so it can be undone from the
   owner's Deleted folder until `days` have passed (the Restore route refuses
   after that). Then this removes the conversation with everything that hangs
   off it: its messages, who was in it, who saw what, its bell notices and
   chat read marks. Its files go from Cloudinary too, unless another message
   still uses the same file. The activity log keeps its lines, as the record
   of who did what, but not what the conversation was called (owner,
   2026-11-30): its subject is taken out of them.

   Files first, rows after (code review, 2026-11-29): a file that fails to
   go keeps its conversation for the next run, so it is tried again every
   hour instead of being forgotten with the rows. After GIVE_UP_DAYS more days
   the conversation is erased anyway and the run says so, for the error
   digest. The rows go in one transaction, at most BATCH conversations a run.

   "Still used" is decided by the Cloudinary file itself (resource type and
   public id), not by the address text: one file can be written several ways
   (with or without its version, the extension in either case), and a
   message holding the same file under another spelling must keep it
   (security review, 2026-11-29). Run from the hourly sweep in server.js; the
   end-to-end test, ~/.local/share/jtees-e2e/run-mailbox.cjs, calls it
   against a real Postgres, the activity log's clean-up included. */

const MB = require('./mailbox');

const BATCH = 100;
/* Batches a run may take, so conversations whose files keep failing never
   hold back the ones after them (code review, 2026-11-29): each round takes
   the next due ones not tried yet this run. */
const ROUNDS = 10;
const GIVE_UP_DAYS = 7;

/** The name a Cloudinary file is found by in a message's address: its public
 *  id's last part, without an extension. */
function stemOf(src) {
  return String(src.publicId).split('/').pop().replace(/\.[A-Za-z0-9]+$/, '');
}

/** Of these files, the ones a message outside the conversations being erased
 *  still uses, as 'type|publicId' keys. One query for the whole batch:
 *  candidates by the file's own name, then compared as Cloudinary files. */
async function filesStillUsed(db, srcs, erasing, fileSource) {
  const used = new Set();
  if (!srcs.length) return used;
  const likes = [...new Set(srcs.map((x) => `%/${stemOf(x).replace(/[\\%_]/g, '\\$&')}%`))];
  const { rows } = await db.query(
    `SELECT file_url FROM mail_messages WHERE file_url LIKE ANY($1::text[]) AND NOT (thread_id = ANY($2::int[]))
     UNION ALL SELECT file_url FROM team_messages WHERE file_url LIKE ANY($1::text[])
     UNION ALL SELECT file_url FROM team_channel_messages WHERE file_url LIKE ANY($1::text[])
     /* A job message keeps its files in its body (tools/lib/job-notes.js). */
     UNION ALL SELECT f.m[1] FROM job_notes n, regexp_matches(n.body, '"url":"([^"]+)"', 'g') AS f(m)
                WHERE n.body LIKE ANY($1::text[])`, [likes, erasing]);
  for (const r of rows) {
    const o = fileSource(r.file_url);
    if (o) used.add(`${o.resourceType}|${o.publicId}`);
  }
  return used;
}

/**
 * @param {object} o
 * @param {object} o.db         a pg Pool (connect() is used for the transaction)
 * @param {number} o.days       days a conversation stays deleted before it is erased
 * @param {function} o.fileSource  url → { publicId, resourceType } for a file in
 *                              this shop's chat storage, else null
 * @param {function} [o.destroy]  ({ publicId, resourceType }) → Promise; no files
 *                              are removed when it is missing
 * @param {function} [o.onFileError]  (err, url) → void or a promise; url is always
 *                              a file's own address. For a failed in-use check it
 *                              is the first file's, and err is a new Error saying
 *                              so and how many it held back (the original as its
 *                              cause); a failed delete passes its error as thrown.
 * @returns {Promise<{ threads, messages, files, fileErrors, waiting, gaveUp, scrubbed, scrubError }>}
 *   scrubError: why the clean-up of the log's addresses failed, if it did;
 *   it never costs the rest of the result (code review, 2026-11-30).
 *   A batch that fails rejects, with what the run did before it (the log's
 *   clean-up included) as the error's `partial`. An Error with a message
 *   that can carry that is passed on as it is; anything else (a plain
 *   object, a frozen or blank error, a string, null) arrives as a new Error
 *   (asError) with the original as `cause`, and its own enumerable fields
 *   (`code`, `detail`...) and stack when it had them.
 */
async function purgeDeleted({ db, days, fileSource, destroy, onFileError }) {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1) throw new Error('purgeDeleted: days must be a whole number of at least 1');
  const out = { threads: 0, messages: 0, files: 0, fileErrors: 0, waiting: 0, gaveUp: 0, scrubbed: 0 };
  const tried = [];
  /* A flag, not the error's truthiness: a batch that throws null or
     undefined has still failed (code review, 2026-12-01). */
  let failed = false;
  let batchError = null;
  try {
    for (let round = 0; round < ROUNDS; round++) {
      /* Nothing can bring these back now: Restore refuses past `days`. */
      const { rows: due } = await db.query(
        `SELECT id, deleted_at < NOW() - interval '${n + GIVE_UP_DAYS} days' AS give_up FROM mail_threads
          WHERE deleted_at IS NOT NULL AND deleted_at < NOW() - interval '${n} days' AND NOT (id = ANY($1::int[]))
          ORDER BY id LIMIT ${BATCH}`, [tried]);
      if (!due.length) break;
      const r = await purgeBatch({ db, n, due, fileSource, destroy, onFileError });
      for (const k of Object.keys(out)) out[k] += r[k];
      tried.push(...due.map((x) => x.id));
    }
  } catch (e) { failed = true; batchError = e; }
  /* Runs even when a batch failed, so one that fails every run never holds
     the log's clean-up back; and caught, so a failure here never hides what
     was erased, or the gave-up alert the caller sends from it (code review,
     2026-11-30). */
  try { out.scrubbed += await scrubAddresses(db); } catch (e) {
    /* Always an Error, so a thrown null or string still alerts and logs
       (code review, 2026-12-01). */
    out.scrubError = e instanceof Error && e.message ? e : asError(e, 'activity log clean-up failed');
  }
  if (failed) {
    /* The batches before the failed one are erased for good: the caller
       still alerts on them from here. */
    /* Anything else (not an Error, no message, frozen, a read-only
       `partial`) is wrapped, so the alerts are never lost to a TypeError
       and the sweep always has a reason to show (code review, 2026-12-01). */
    if (batchError instanceof Error && batchError.message) {
      let carried = false;
      try { batchError.partial = out; carried = batchError.partial === out; } catch { /* wrapped below */ }
      if (carried) throw batchError;
    }
    const wrapped = asError(batchError, 'mailbox purge: a batch failed');
    wrapped.partial = out;
    throw wrapped;
  }
  return out;
}

/** What was thrown, as words: its message when it had a string one (or was
 *  a non-empty string), else `fallback`. */
function messageOf(orig, fallback) {
  return orig && typeof orig.message === 'string' && orig.message ? orig.message
    : typeof orig === 'string' && orig ? orig : fallback;
}

/** Whatever was thrown, as an Error the alerts and the log can read: its
 *  message when it had a string one (or was a string), else `fallback`; its
 *  own fields (a database error's code, detail, severity) and stack, so the
 *  digest shows what an unwrapped one would; the original as `cause`, set as
 *  `new Error(m, { cause })` sets it (code review, 2026-12-01). */
function asError(orig, fallback) {
  const message = messageOf(orig, fallback);
  const wrapped = new Error(message);
  if (orig && typeof orig === 'object') {
    try { Object.assign(wrapped, orig); } catch { /* the cause still has them */ }
    if (typeof orig.stack === 'string') wrapped.stack = orig.stack;
  }
  wrapped.message = message;
  Object.defineProperty(wrapped, 'cause', { value: orig, writable: true, configurable: true, enumerable: false });
  return wrapped;
}

/* Lines a deploy's older copy may still write the old way: the last week's,
   read on the log's created_at index (code review, 2026-11-30: not the whole
   log every hour). */
const RECENT_DAYS = 7;

/** An address into the Mailbox in the activity log loses its search text and
 *  its message, which can name a conversation (owner, 2026-11-30), as
 *  MB.logLocation does when a line is written. The whole log once (claimed
 *  in once_fixes, in the same statement, so a pass that fails is tried again
 *  next run), then only lines from the last RECENT_DAYS. The lines stay, as
 *  the record of who did what. Returns how many lines changed. */
async function scrubAddresses(db) {
  const set = `detail = jsonb_set(detail, '{location}', to_jsonb(regexp_replace(detail->>'location', $2, $4, 'g')))`;
  const dirty = `detail->>'location' ~ $1 AND detail->>'location' ~ $3`;
  const args = [MB.LOG_PATH_SQL, MB.LOG_TEXT_SQL, MB.LOG_FILLED_SQL, '\\1\\2='];
  const { rowCount: all } = await db.query(
    `WITH claim AS (INSERT INTO once_fixes (name) VALUES ('mailbox-log-addresses') ON CONFLICT DO NOTHING RETURNING 1)
     UPDATE staff_activity SET ${set} WHERE EXISTS (SELECT 1 FROM claim) AND ${dirty}`, args);
  const { rowCount: recent } = await db.query(
    `UPDATE staff_activity SET ${set} WHERE created_at > NOW() - interval '${RECENT_DAYS} days' AND ${dirty}`, args);
  return (all || 0) + (recent || 0);
}

/* The caller's file-error callback, which can never fail the batch, sync or
   async; if it fails, the console still names the file (code review,
   2026-12-01). The file stays counted in fileErrors either way. */
function tellFileError(onFileError, e, url) {
  if (typeof onFileError !== 'function') return;
  const lost = (x) => {
    try { console.error(`mailbox purge: file error not reported (${url}):`, e && e.message, '|', x && x.message); } catch { /* nowhere left to say it */ }
  };
  try { Promise.resolve(onFileError(e, url)).catch(lost); } catch (x) { lost(x); }
}

async function purgeBatch({ db, n, due, fileSource, destroy, onFileError }) {
  const out = { threads: 0, messages: 0, files: 0, fileErrors: 0, waiting: 0, gaveUp: 0, scrubbed: 0 };
  const ids = due.map((r) => r.id);
  const failed = new Set();
  if (typeof destroy === 'function') {
    const { rows: files } = await db.query(
      'SELECT thread_id, file_url FROM mail_messages WHERE thread_id = ANY($1::int[]) AND file_url IS NOT NULL', [ids]);
    /* Each Cloudinary file once, with every conversation that has it. */
    const bySrc = new Map();
    for (const f of files) {
      const src = fileSource(f.file_url);
      if (!src) continue;
      const key = `${src.resourceType}|${src.publicId}`;
      if (!bySrc.has(key)) bySrc.set(key, { src, url: f.file_url, threads: new Set() });
      bySrc.get(key).threads.add(f.thread_id);
    }
    const items = [...bySrc.values()];
    let used = null;
    try { used = await filesStillUsed(db, items.map((x) => x.src), ids, fileSource); } catch (e) {
      /* Could not tell: keep every file and every conversation with one. */
      for (const it of items) { for (const t of it.threads) failed.add(t); }
      out.fileErrors += items.length;
      if (items.length) {
        /* One fault (the check), one alert, always marked as the check's so
           it never reads as that file's own delete failing, with how many
           files it held back; a new Error whose stack is where the check
           ran, the original as its cause (code review, 2026-12-01). */
        const k = items.length;
        const why = new Error(`${messageOf(e, 'the in-use check failed')} (in-use check; ${k} file${k === 1 ? '' : 's'} held back${k > 1 ? ', the first shown' : ''})`, { cause: e });
        if (e && typeof e === 'object' && e.code !== undefined) why.code = e.code;
        tellFileError(onFileError, why, items[0].url);
      }
    }
    for (const it of used ? items : []) {
      if (used.has(`${it.src.resourceType}|${it.src.publicId}`)) continue;
      try {
        await destroy(it.src);
        out.files++;
      } catch (e) {
        out.fileErrors++;
        for (const t of it.threads) failed.add(t);
        tellFileError(onFileError, e, it.url);
      }
    }
  }
  const giveUp = new Set(due.filter((r) => r.give_up).map((r) => r.id));
  const erase = ids.filter((id) => !failed.has(id) || giveUp.has(id));
  out.waiting = ids.length - erase.length;
  if (!erase.length) return out;

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    /* Locked in id order, as every other writer locks them, and checked again. */
    let { rows: locked } = await client.query(
      `SELECT id FROM mail_threads WHERE id = ANY($1::int[]) AND deleted_at IS NOT NULL AND deleted_at < NOW() - interval '${n} days'
        ORDER BY id FOR UPDATE`, [erase]);
    locked = locked.map((r) => r.id);
    if (!locked.length) { await client.query('ROLLBACK'); return out; }
    await client.query(
      'DELETE FROM mail_seen WHERE message_id IN (SELECT id FROM mail_messages WHERE thread_id = ANY($1::int[]))', [locked]);
    const { rowCount: messages } = await client.query('DELETE FROM mail_messages WHERE thread_id = ANY($1::int[])', [locked]);
    await client.query('DELETE FROM mail_participants WHERE thread_id = ANY($1::int[])', [locked]);
    /* The bell's notices and chat read marks for these conversations are
       keyed 'mb:<id>' (unreadConversations in server.js). */
    await client.query(`DELETE FROM notifications WHERE kind = 'mail' AND ref LIKE ANY($1::text[])`, [locked.map((id) => `mb:${id}:%`)]);
    await client.query('DELETE FROM team_chat_reads WHERE convo = ANY($1::text[])', [locked.map((id) => `mb:${id}`)]);
    /* The line that started each one keeps the rest of its detail but not
       the subject (owner, 2026-11-30), in the same transaction as the erase,
       so it can never be missed. It is written just after its conversation
       is saved, so the search starts at the oldest one's creation, on the
       log's created_at index (code review, 2026-11-30). */
    const { rowCount: scrubbed } = await client.query(
      `UPDATE staff_activity SET detail = detail - 'subject'
        WHERE created_at >= (SELECT MIN(created_at) FROM mail_threads WHERE id = ANY($1::int[]))
          AND action = 'mailbox started' AND subject_id = ANY($1::int[]::text[]) AND detail ? 'subject'`, [locked]);
    await client.query('DELETE FROM mail_threads WHERE id = ANY($1::int[])', [locked]);
    await client.query('COMMIT');
    out.threads = locked.length;
    out.messages = messages;
    out.scrubbed = scrubbed || 0;
    out.gaveUp = locked.filter((id) => failed.has(id)).length;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
  return out;
}

module.exports = { purgeDeleted, BATCH, ROUNDS, GIVE_UP_DAYS };
