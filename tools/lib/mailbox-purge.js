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
   end-to-end test calls it against a real Postgres. */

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
  const likes = [...new Set(srcs.map((x) => `%/${stemOf(x).replace(/[\\%_]/g, '\\$&')}.%`))];
  const { rows } = await db.query(
    `SELECT file_url FROM mail_messages WHERE file_url LIKE ANY($1::text[]) AND NOT (thread_id = ANY($2::int[]))
     UNION ALL SELECT file_url FROM team_messages WHERE file_url LIKE ANY($1::text[])
     UNION ALL SELECT file_url FROM team_channel_messages WHERE file_url LIKE ANY($1::text[])`, [likes, erasing]);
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
 * @param {function} [o.onFileError]  (err, url) → void
 * @returns {Promise<{ threads, messages, files, fileErrors, waiting, gaveUp, scrubbed }>}
 */
async function purgeDeleted({ db, days, fileSource, destroy, onFileError }) {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1) throw new Error('purgeDeleted: days must be a whole number of at least 1');
  const out = { threads: 0, messages: 0, files: 0, fileErrors: 0, waiting: 0, gaveUp: 0 };
  const tried = [];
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
  out.scrubbed = await scrubActivity(db);
  return out;
}

/** Takes conversations' subjects out of the activity log (owner,
 *  2026-11-30), once a run and outside the erase, so a run that stopped part
 *  way is made up by the next (code review, 2026-11-30: not two passes over
 *  the log per batch, inside the batch's locks). The log keeps the lines,
 *  as the record of who did what.
 *  - A "mailbox started" line whose conversation is gone loses its subject.
 *  - An address into the Mailbox loses its search text and its message, as
 *    MB.logLocation does when a line is written; this catches lines written
 *    before that, or by the older copy still running during a deploy.
 *  Returns how many lines changed. */
async function scrubActivity(db) {
  const { rowCount: started } = await db.query(
    `UPDATE staff_activity a SET detail = a.detail - 'subject'
      WHERE a.action = 'mailbox started' AND a.detail ? 'subject'
        AND NOT EXISTS (SELECT 1 FROM mail_threads t WHERE t.id::text = a.subject_id)`);
  const { rowCount: addresses } = await db.query(
    `UPDATE staff_activity SET detail = jsonb_set(detail, '{location}', to_jsonb(regexp_replace(detail->>'location', $2, $4, 'g')))
      WHERE detail->>'location' ~ $1 AND detail->>'location' ~ $3`,
    [MB.LOG_PATH_SQL, MB.LOG_TEXT_SQL, MB.LOG_FILLED_SQL, '\\1\\2=']);
  return (started || 0) + (addresses || 0);
}

async function purgeBatch({ db, n, due, fileSource, destroy, onFileError }) {
  const out = { threads: 0, messages: 0, files: 0, fileErrors: 0, waiting: 0, gaveUp: 0 };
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
      if (items.length && typeof onFileError === 'function') onFileError(e, items[0].url);
    }
    for (const it of used ? items : []) {
      if (used.has(`${it.src.resourceType}|${it.src.publicId}`)) continue;
      try {
        await destroy(it.src);
        out.files++;
      } catch (e) {
        out.fileErrors++;
        for (const t of it.threads) failed.add(t);
        if (typeof onFileError === 'function') onFileError(e, it.url);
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
    await client.query('DELETE FROM mail_threads WHERE id = ANY($1::int[])', [locked]);
    await client.query('COMMIT');
    out.threads = locked.length;
    out.messages = messages;
    out.gaveUp = locked.filter((id) => failed.has(id)).length;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
  return out;
}

module.exports = { purgeDeleted, BATCH, ROUNDS, GIVE_UP_DAYS };
