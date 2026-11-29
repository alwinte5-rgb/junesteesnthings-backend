'use strict';

/* Erasing deleted mailbox conversations for good (owner, 2026-11-29: Delete
   is "hidden but kept ... they delete permanently after 45 days").

   A Delete only sets mail_threads.deleted_at, so it can be undone from the
   owner's Deleted folder. Once a conversation has been deleted for `days`
   days, this removes it with everything that hangs off it: its messages,
   who was in it, who saw what, its bell notices and chat read marks. Its
   files go from Cloudinary too, unless another message still points at the
   same file. The activity log keeps its lines: it is the record of who did
   what, not the conversation.

   The rows go in one transaction, at most BATCH conversations a run, so a
   failure leaves nothing half erased. Files are removed after the commit, so
   a slow or failing Cloudinary never holds the rows or brings one back; a
   file that fails is only reported. Run from the hourly sweep in server.js;
   the end-to-end test calls it against a real Postgres. */

const BATCH = 500;

/**
 * @param {object} o
 * @param {object} o.db         a pg Pool (connect() is used for the transaction)
 * @param {number} o.days       days a conversation stays deleted before it is erased
 * @param {function} o.fileSource  url → { publicId, resourceType } for a file in
 *                              this shop's chat storage, else null
 * @param {function} [o.destroy]  ({ publicId, resourceType }) → Promise; no files
 *                              are removed when it is missing
 * @param {function} [o.onFileError]  (err, url) → void
 * @returns {Promise<{ threads: number, messages: number, files: number, fileErrors: number }>}
 */
async function purgeDeleted({ db, days, fileSource, destroy, onFileError }) {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1) throw new Error('purgeDeleted: days must be a whole number of at least 1');
  const out = { threads: 0, messages: 0, files: 0, fileErrors: 0 };
  const client = await db.connect();
  let ids = [];
  let urls = [];
  try {
    await client.query('BEGIN');
    /* Locked, so a Restore at the same moment either wins or waits and finds
       nothing to restore. The day count is a whole number checked above. */
    ({ rows: ids } = await client.query(
      `SELECT id FROM mail_threads WHERE deleted_at IS NOT NULL AND deleted_at < NOW() - interval '${n} days'
        ORDER BY id LIMIT ${BATCH} FOR UPDATE`));
    ids = ids.map((r) => r.id);
    if (!ids.length) { await client.query('ROLLBACK'); return out; }
    const { rows: files } = await client.query(
      'SELECT DISTINCT file_url FROM mail_messages WHERE thread_id = ANY($1::int[]) AND file_url IS NOT NULL', [ids]);
    urls = files.map((r) => r.file_url);
    await client.query(
      'DELETE FROM mail_seen WHERE message_id IN (SELECT id FROM mail_messages WHERE thread_id = ANY($1::int[]))', [ids]);
    const { rowCount: messages } = await client.query('DELETE FROM mail_messages WHERE thread_id = ANY($1::int[])', [ids]);
    await client.query('DELETE FROM mail_participants WHERE thread_id = ANY($1::int[])', [ids]);
    /* The bell's notices and chat read marks for these conversations are
       keyed 'mb:<id>' (unreadConversations in server.js). */
    await client.query(`DELETE FROM notifications WHERE kind = 'mail' AND ref LIKE ANY($1::text[])`, [ids.map((id) => `mb:${id}:%`)]);
    await client.query('DELETE FROM team_chat_reads WHERE convo = ANY($1::text[])', [ids.map((id) => `mb:${id}`)]);
    await client.query('DELETE FROM mail_threads WHERE id = ANY($1::int[])', [ids]);
    await client.query('COMMIT');
    out.threads = ids.length;
    out.messages = messages;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }

  if (typeof destroy !== 'function') return out;
  for (const url of urls) {
    const src = fileSource(url);
    if (!src) continue;
    /* A file still on another message (a mailbox one not erased, or one in
       Team chat) stays. */
    const { rows } = await db.query(
      `SELECT 1 FROM mail_messages WHERE file_url = $1
       UNION ALL SELECT 1 FROM team_messages WHERE file_url = $1
       UNION ALL SELECT 1 FROM team_channel_messages WHERE file_url = $1 LIMIT 1`, [url]);
    if (rows.length) continue;
    try {
      await destroy(src);
      out.files++;
    } catch (e) {
      out.fileErrors++;
      if (typeof onFileError === 'function') onFileError(e, url);
    }
  }
  return out;
}

module.exports = { purgeDeleted, BATCH };
