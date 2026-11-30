'use strict';

/* Erasing deleted mailbox conversations for good (owner, 2026-11-29: Delete
   is "hidden but kept ... they delete permanently after 45 days").

   A Delete only sets mail_threads.deleted_at, so it can be undone from the
   owner's Deleted folder until `days` have passed (the Restore route refuses
   after that). Then this removes the conversation with everything that hangs
   off it: its messages, who was in it, who saw what, its bell notices and
   chat read marks. Its files go from Cloudinary too, unless another message
   still uses the same file. The activity log keeps its lines: it is the
   record of who did what, not the conversation.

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

const BATCH = 100;
const GIVE_UP_DAYS = 7;

/** Is the file `src` used by any message outside the conversations being
 *  erased? Candidates are found by the file's own name, then compared as
 *  Cloudinary files. */
async function stillUsed(db, src, erasing, fileSource) {
  const stem = String(src.publicId).split('/').pop().replace(/\.[A-Za-z0-9]+$/, '');
  const like = `%/${stem.replace(/[\\%_]/g, '\\$&')}.%`;
  const { rows } = await db.query(
    `SELECT file_url FROM mail_messages WHERE file_url LIKE $1 AND NOT (thread_id = ANY($2::int[]))
     UNION ALL SELECT file_url FROM team_messages WHERE file_url LIKE $1
     UNION ALL SELECT file_url FROM team_channel_messages WHERE file_url LIKE $1`, [like, erasing]);
  return rows.some((r) => {
    const o = fileSource(r.file_url);
    return !!o && o.publicId === src.publicId && o.resourceType === src.resourceType;
  });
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
 * @returns {Promise<{ threads, messages, files, fileErrors, waiting, gaveUp }>}
 */
async function purgeDeleted({ db, days, fileSource, destroy, onFileError }) {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1) throw new Error('purgeDeleted: days must be a whole number of at least 1');
  const out = { threads: 0, messages: 0, files: 0, fileErrors: 0, waiting: 0, gaveUp: 0 };
  /* Nothing can bring these back now: Restore refuses past `days`. */
  const { rows: due } = await db.query(
    `SELECT id, deleted_at < NOW() - interval '${n + GIVE_UP_DAYS} days' AS give_up FROM mail_threads
      WHERE deleted_at IS NOT NULL AND deleted_at < NOW() - interval '${n} days' ORDER BY id LIMIT ${BATCH}`);
  if (!due.length) return out;
  const ids = due.map((r) => r.id);

  const failed = new Set();
  if (typeof destroy === 'function') {
    const { rows: files } = await db.query(
      'SELECT thread_id, file_url FROM mail_messages WHERE thread_id = ANY($1::int[]) AND file_url IS NOT NULL', [ids]);
    const byUrl = new Map();
    for (const f of files) {
      if (!byUrl.has(f.file_url)) byUrl.set(f.file_url, new Set());
      byUrl.get(f.file_url).add(f.thread_id);
    }
    for (const [url, threads] of byUrl) {
      const src = fileSource(url);
      if (!src) continue;
      try {
        if (await stillUsed(db, src, ids, fileSource)) continue;
        await destroy(src);
        out.files++;
      } catch (e) {
        out.fileErrors++;
        for (const t of threads) failed.add(t);
        if (typeof onFileError === 'function') onFileError(e, url);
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

module.exports = { purgeDeleted, BATCH, GIVE_UP_DAYS };
