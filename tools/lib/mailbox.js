'use strict';

/* The Mailbox (owner, 2026-10-18): conversations about one order or one task,
   beside Team chat rather than instead of it. "We need the mailbox for jobs
   and tasks"; chat stays for check-ins and quick meetings.

   A conversation is open until someone marks it Done, which takes it off the
   Open folder and the dashboards. It stays in Done, on its order's or task's
   page, and any new message reopens it. Thirty days after it was marked Done
   it moves on to Archive (owner, 2026-11-28: "archive old messages"), which
   is only where it is listed: nothing is moved or removed, so a reply or
   Reopen brings it straight back. Which folder lists a conversation is worked
   out in one place only, MAIL_FOLDER_CASE_SQL in server.js. Several can be
   ticked and marked Done (or reopened) at once.

   Only the owner can delete (owner, 2026-11-29: "hidden but kept ... they
   delete permanently after 45 days"). A deleted conversation leaves every
   list, page, badge and alert for everyone, and waits in the owner's Deleted
   folder, where Restore brings it back. PURGE_AFTER_DAYS after it was deleted
   it is erased for good with its messages and files
   (tools/lib/mailbox-purge.js). Each message shows who has seen it and when,
   and the list shows whether the other side has replied.

   A conversation is about an order when its Order code is that order, or when
   its subject or any of its messages mentions the code (owner, 2026-11-28:
   "when I reference an order those messages should show in the order
   communication").

   Readers are keyed as Team chat keys them ('owner' or 'staff:<id>',
   team-channels.js readerKey). Kept apart from the SQL so it can be tested. */

const SUBJECT_MAX = 120;
const MAX_RECIPIENTS = 20;
const FOLDERS = ['open', 'done', 'archive', 'deleted'];
/* Days after Done that a conversation is listed under Archive. */
const ARCHIVE_AFTER_DAYS = 30;
/* Days a deleted conversation is kept, so a Delete can be undone, before it
   is erased for good. */
const PURGE_AFTER_DAYS = 45;
/* What each bulk button does, and the ones only the owner has. */
const BULK_ACTIONS = ['done', 'open', 'delete', 'restore'];
const OWNER_ACTIONS = ['delete', 'restore'];
/* Conversations one bulk action may touch: the most one page lists. */
const BULK_MAX = 200;

/** 'open', 'done', 'archive' or 'deleted'; anything else is 'open'. Only the
 *  owner is ever shown 'deleted' (the list route checks). */
function folderOf(v) {
  return FOLDERS.includes(String(v || '')) ? String(v) : 'open';
}

/** What a bulk form asks: 'done' (Mark Done), 'open' (Reopen), 'delete' or
 *  'restore' (the owner's two); else null. */
function bulkAction(v) {
  const a = String(v || '');
  return BULK_ACTIONS.includes(a) ? a : null;
}

/** May this reader use this bulk action? Delete and Restore are the owner's. */
function mayBulk(reader, action) {
  return !!action && (!OWNER_ACTIONS.includes(action) || reader === 'owner');
}

/** When a conversation deleted at `deletedAt` is erased for good, or null. */
function purgeDate(deletedAt) {
  const t = deletedAt ? new Date(deletedAt).getTime() : NaN;
  return Number.isFinite(t) ? new Date(t + PURGE_AFTER_DAYS * 86400000) : null;
}

/** Text cut to `max` characters for a preview, never inside an emoji or
 *  other character made of two UTF-16 units (code review, 2026-11-29). */
function clip(v, max = 600) {
  const chars = Array.from(String(v == null ? '' : v));
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('');
}

/** The conversations ticked on the list. Each tick box carries
 *  "<conversation id>:<id of the newest message the row showed>", so Mark Done
 *  can leave alone one that has had a message since, whatever the clocks say.
 *  Returns [{ id, last }] (last as a string: message ids are bigint), each
 *  conversation once; anything not in that shape is dropped. `null` when more
 *  than BULK_MAX are sent, so the request is refused rather than cut. */
function pickTicks(raw) {
  const list = (Array.isArray(raw) ? raw : raw == null || raw === '' ? [] : [raw]).map(String);
  if (list.length > BULK_MAX) return null;
  const out = [];
  for (const v of list) {
    const m = /^(\d{1,9}):(\d{1,15})$/.exec(v);
    if (!m) continue;
    const id = Number(m[1]);
    if (id > 0 && !out.some((x) => x.id === id)) out.push({ id, last: String(Number(m[2])) });
  }
  return out;
}

/* An order code as a word of its own: not inside a longer run of letters and
   numbers. A code with a digit in it is matched in any case, as people type
   it; an all-letter (old six-letter) code only in capitals, so an ordinary
   word never links a conversation. The code is checked against the quote
   code shape first, so it is only ever letters and numbers. */
const CODE_SHAPE = /^(?:[A-Z0-9]{6}|[A-Z0-9]{10})$/;
function mentionParts(code) {
  const c = String(code || '').toUpperCase();
  if (!CODE_SHAPE.test(c)) return null;
  return { body: `(^|[^A-Za-z0-9])${c}($|[^A-Za-z0-9])`, anyCase: /\d/.test(c) };
}

/** The Postgres regular expression for "mentions this order", for `~`.
 *  One that matches nothing when the code is not a code. */
function orderMentionSql(code) {
  const m = mentionParts(code);
  if (!m) return '$^.';
  return `${m.anyCase ? '(?i)' : ''}${m.body}`;
}

/** The cheap pre-check for orderMentionSql, for ILIKE: any text the word
 *  match finds also contains the code in some case, so this can rule most
 *  messages out before the regular expression runs. Letters and digits only,
 *  so nothing in it needs escaping. One that matches nothing when the code is
 *  not a code. */
function mentionLike(code) {
  const m = mentionParts(code);
  return m ? `%${String(code).toUpperCase()}%` : '';
}

/** Does this text mention the order? The JavaScript twin of orderMentionSql. */
function mentionsOrder(textIn, code) {
  const m = mentionParts(code);
  if (!m || textIn == null) return false;
  return new RegExp(m.body, m.anyCase ? 'i' : '').test(String(textIn));
}

/* An address into the Mailbox, and the parts of one that can hold a
   conversation's subject: the search text (q) and the message shown after a
   change (ok, e.g. '"<subject>" is Done.'). As Postgres regular expressions
   too, for tools/lib/mailbox-purge.js, so the log and the clean-up agree. */
const LOG_PATH_SQL = '^/admin/mailbox([/?#]|$)';
const LOG_TEXT_SQL = '([?&])(q|ok)=[^&#]*';
const LOG_FILLED_SQL = '[?&](q|ok)=[^&#]';

/** A redirect address as the activity log keeps it. One into the Mailbox
 *  keeps its search and its message as empty values, since either can name
 *  a conversation, and the log must not keep a subject once its conversation
 *  is erased (owner, 2026-11-30); err= stays, so the Activity page can still
 *  say a change failed (it is always the app's own wording). Any other
 *  address is kept as it is. */
function logLocation(loc) {
  const s = String(loc == null ? '' : loc);
  return new RegExp(LOG_PATH_SQL).test(s) ? s.replace(new RegExp(LOG_TEXT_SQL, 'g'), '$1$2=') : s;
}

/** A Project box's value: empty (or none) is "No project", else a whole
 *  number. { id } (id null for No project), or null for anything else, so
 *  junk is refused rather than read as No project (code review, 2026-11-29). */
function pickProject(v) {
  const s = v == null ? '' : String(v).trim();
  if (s === '') return { id: null };
  return /^\d{1,9}$/.test(s) && Number(s) > 0 ? { id: Number(s) } : null;
}

/** A subject as typed: one line, trimmed, capped. '' when empty. */
function cleanSubject(v) {
  return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, SUBJECT_MAX);
}

/** Helper ids picked on the new-conversation form: whole numbers, each once,
 *  at most MAX_RECIPIENTS. `null` when the list is too long, so it is refused
 *  rather than cut. */
function pickRecipients(raw) {
  const list = (Array.isArray(raw) ? raw : raw == null || raw === '' ? [] : [raw]).map(String);
  if (list.length > MAX_RECIPIENTS) return null;
  const ids = [];
  for (const v of list) {
    if (!/^\d{1,9}$/.test(v)) continue;
    const n = Number(v);
    if (n > 0 && !ids.includes(n)) ids.push(n);
  }
  return ids;
}

/** Is this reader in the conversation? The owner reads them all. */
function mayRead(reader, participants) {
  return reader === 'owner' || (participants || []).includes(reader);
}

/** The other people in a conversation, from one reader's side. */
function others(reader, participants) {
  return (participants || []).filter((p) => p !== reader);
}

/**
 * Where a conversation stands with each other person, from `reader`'s side:
 * for the latest message `reader` wrote, has each other person replied since,
 * seen it, or neither. `messages` are { id, author, created_at } oldest first;
 * `seen` maps message id → { [reader]: seen_at }.
 * Returns [{ reader, state: 'replied'|'read'|'unread', at }], or [] when the
 * reader has not written anything yet.
 */
function replyState(reader, participants, messages, seen) {
  const mine = [...(messages || [])].reverse().find((m) => m.author === reader);
  if (!mine) return [];
  return others(reader, participants).map((p) => {
    const reply = (messages || []).find((m) => m.author === p && Number(m.id) > Number(mine.id));
    if (reply) return { reader: p, state: 'replied', at: reply.created_at };
    const at = seen && seen[mine.id] && seen[mine.id][p];
    return at ? { reader: p, state: 'read', at } : { reader: p, state: 'unread', at: null };
  });
}

/** How many messages from other people this reader has not seen. */
function unreadFor(reader, messages, seen) {
  return (messages || []).filter((m) => m.author !== reader && !(seen && seen[m.id] && seen[m.id][reader])).length;
}

module.exports = {
  SUBJECT_MAX, MAX_RECIPIENTS, FOLDERS, ARCHIVE_AFTER_DAYS, PURGE_AFTER_DAYS, BULK_MAX,
  folderOf, bulkAction, mayBulk, purgeDate, clip, pickTicks, orderMentionSql, mentionLike, mentionsOrder,
  logLocation, LOG_PATH_SQL, LOG_TEXT_SQL, LOG_FILLED_SQL, cleanSubject, pickRecipients, pickProject, mayRead, others, replyState, unreadFor,
};
