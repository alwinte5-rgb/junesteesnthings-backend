'use strict';

/* "Request changes" on a Design library item reaches the designer (owner,
 * 2026-11-23: "when I submit a change request to the designer he doesn't get
 * it"). It only changed the item's status: no email, no task, no bell, and the
 * note was not shown in the Artwork workspace.
 *
 * Now it is a task on the designer's My Day, which stays until it is done and
 * rings their bell the way every task does, and an email. A second request on
 * the same design replaces the first one's task, so there is never a stale one
 * to work from. The item being submitted again, published, archived or deleted
 * closes it. */

const refOf = (kind, id) => `library-changes-${kind}-${Number(id)}`;

/** Who a request goes to: the designer who submitted it, when that is one of
 *  them; otherwise every designer, so it is never nobody's. */
function designersFor(designers, submittedBy) {
  const email = String(submittedBy || '').trim().toLowerCase();
  const own = email ? designers.filter((d) => String(d.email || '').trim().toLowerCase() === email) : [];
  return own.length ? own : designers;
}

/** A request for many designs at once (owner 2026-12-13: "can I mass flag
 *  them") is one task holding every design's ref in brief.request_refs. A
 *  design moves on the way a single request's does (submitted again,
 *  published, archived, deleted, gone from the library) and is added to
 *  brief.settled; the task closes once every one of them has. `moved(ref)`
 *  says which refs moved on. Appends and the close are each one statement,
 *  so two at once never lose a design. */
async function settleMany(db, moved) {
  const { rows } = await db.query(
    `SELECT id, brief->'request_refs' AS refs, COALESCE(brief->'settled', '[]'::jsonb) AS settled
       FROM staff_tasks WHERE done_at IS NULL AND jsonb_typeof(brief->'request_refs') = 'array'`);
  for (const t of rows || []) {
    const refs = Array.isArray(t.refs) ? t.refs.map(String) : [], had = new Set(Array.isArray(t.settled) ? t.settled.map(String) : []);
    const add = refs.filter((r) => !had.has(r) && moved(r));
    if (!add.length) continue;
    await db.query(`UPDATE staff_tasks SET brief = jsonb_set(brief, '{settled}', COALESCE(brief->'settled', '[]'::jsonb) || $2::jsonb)
      WHERE id = $1 AND done_at IS NULL`, [t.id, JSON.stringify(add)]);
  }
  return db.query(
    `UPDATE staff_tasks SET done_at = NOW(), done_note = COALESCE(done_note, 'Closed: every design moved on')
      WHERE done_at IS NULL AND jsonb_typeof(brief->'request_refs') = 'array'
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(brief->'request_refs') r
                         WHERE NOT (COALESCE(brief->'settled', '[]'::jsonb) ? r))`);
}

/** Close what is still open for these designs, inside the caller's client or on the pool. */
async function closeTasks(db, refs) {
  const r = await db.query(
    `UPDATE staff_tasks SET done_at = NOW(), done_note = COALESCE(done_note, 'Closed: the design moved on')
      WHERE done_at IS NULL AND brief->>'request_ref' = ANY($1::text[])`, [refs]);
  const set = new Set(refs);
  await settleMany(db, (ref) => set.has(ref));
  return r;
}

/** Give the request to the designer(s). Returns { told, emailed, names }. */
async function requestChanges(d, { kind, id, name, note, submittedBy }) {
  const all = await d.designersOnRoster();
  const to = designersFor(all, submittedBy);
  if (!to.length) return { told: 0, emailed: 0, names: [] };
  const ref = refOf(kind, id);
  const link = `/admin/artwork?item=${kind}-${Number(id)}`;
  const title = `June asked for changes: ${String(name || 'a design')}`.slice(0, 200);
  const brief = JSON.stringify({
    request_ref: ref,
    done: ['The design is changed the way June asked', 'It is submitted for approval again'],
    proof: 'Say what you changed, or link the new draft.',
    resources: [{ label: 'Open the design in Artwork workspace', url: link }],
  });
  const db = await d.pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ref]);
    await closeTasks(db, [ref]);
    for (const p of to) {
      await db.query(
        `INSERT INTO staff_tasks (title, assigned_to, business, description, how_to, created_by, brief)
         VALUES ($1, $2, 'jtees', $3, $4, NULL, $5::jsonb)`,
        [title, p.id, note, 'Open the design in Artwork workspace, make the change, then press Submit draft for approval.', brief]);
    }
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { db.release(); }
  d.notifyNow();
  let emailed = 0;
  for (const p of to) {
    if (!d.isValidEmail(p.email)) continue;
    try {
      const sent = await d.pinEmail(p.email, p.name, title,
        `June asked for changes on <b>${d.esc(name || 'a design')}</b>:<br><br>${d.esc(note).replace(/\n/g, '<br>')}`, link);
      if (sent !== false) emailed++;
    } catch (e) { console.error(`design changes email for ${ref} failed:`, e.message); }
  }
  return { told: to.length, emailed, names: to.map((p) => String(p.name || '').split(' ')[0]).filter(Boolean) };
}

/** Request changes on many designs with one note (owner 2026-12-13: "can I
 *  mass flag them"; "one task for all"). Each designer gets ONE task listing
 *  the designs that are theirs (the submitter's, else every designer's, as
 *  for one design) and one email. An older open request on any of them is
 *  answered by this one. `items`: [{ kind, id, name, submittedBy }].
 *  Returns { told, emailed, names }. */
async function requestChangesMany(d, { items, note }) {
  const all = await d.designersOnRoster();
  const mine = new Map();
  for (const it of items) for (const p of designersFor(all, it.submittedBy)) {
    if (!mine.has(p.id)) mine.set(p.id, { p, items: [] });
    mine.get(p.id).items.push(it);
  }
  if (!mine.size) return { told: 0, emailed: 0, names: [] };
  const refs = [...new Set(items.map((it) => refOf(it.kind, it.id)))].sort();
  const label = (it) => String(it.name || `${it.kind} ${Number(it.id)}`).slice(0, 120);
  const link = (it) => `/admin/artwork?item=${it.kind}-${Number(it.id)}`;
  const titleOf = (list) => (list.length === 1 ? `June asked for changes: ${label(list[0])}` : `June asked for changes on ${list.length} designs`).slice(0, 200);
  const db = await d.pool.connect();
  try {
    await db.query('BEGIN');
    /* The same lock a single request takes, in one order, so two requests never wait on each other. */
    for (const ref of refs) await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ref]);
    await closeTasks(db, refs);
    for (const { p, items: list } of mine.values()) {
      const theirs = [...new Set(list.map((it) => refOf(it.kind, it.id)))];
      const brief = JSON.stringify({
        request_refs: theirs,
        done: ['Each design is changed the way June asked', 'Each one is submitted for approval again'],
        proof: 'Say what you changed on each, or link the new drafts.',
        resources: list.slice(0, 100).map((it) => ({ label: label(it), url: link(it) })),
      });
      /* Every design named, whatever the note's length (code review
         2026-12-13: a cut at 8000 characters dropped the last ones). */
      const lines = list.map((it) => '- ' + label(it).slice(0, 60));
      const description = `${note.slice(0, 2000)}\n\nThe designs (${list.length}):\n${lines.join('\n')}`;
      await db.query(
        `INSERT INTO staff_tasks (title, assigned_to, business, description, how_to, created_by, brief)
         VALUES ($1, $2, 'jtees', $3, $4, NULL, $5::jsonb)`,
        [titleOf(list), p.id, description, 'Open each design in Artwork workspace, make the change, then press Submit draft for approval. The task closes when every design is submitted again.', brief]);
    }
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { db.release(); }
  d.notifyNow();
  let emailed = 0;
  for (const { p, items: list } of mine.values()) {
    if (!d.isValidEmail(p.email)) continue;
    try {
      const names = list.slice(0, 100).map((it) => '&bull; ' + d.esc(label(it))).join('<br>') + (list.length > 100 ? `<br>and ${list.length - 100} more` : '');
      const sent = await d.pinEmail(p.email, p.name, titleOf(list),
        `June asked for changes on ${list.length === 1 ? 'this design' : `these ${list.length} designs`}:<br><br>${d.esc(note).replace(/\n/g, '<br>')}<br><br>${names}`,
        list.length === 1 ? link(list[0]) : '/admin/artwork');
      if (sent !== false) emailed++;
    } catch (e) { console.error('design changes email for many designs failed:', e.message); }
  }
  return { told: mine.size, emailed, names: [...mine.values()].map(({ p }) => String(p.name || '').split(' ')[0]).filter(Boolean) };
}

/** Designs that are no longer in the library (deleted from the designer's own
 *  × button, or a template turned ready-made) leave no open change task and no
 *  unread approval alert behind. `items` is the studio's full list; an empty
 *  list is never trusted, so a studio hiccup cannot close everything. */
async function pruneGone(db, items) {
  if (!Array.isArray(items) || !items.length) return 0;
  const keys = items.filter((x) => x && Number.isSafeInteger(x.id)).map((x) => `${x.kind}-${x.id}`);
  if (!keys.length) return 0;
  const refs = keys.map((k) => `library-changes-${k}`);
  const here = new Set(refs);
  await settleMany(db, (ref) => !here.has(ref));
  const t = await db.query(
    `UPDATE staff_tasks SET done_at = NOW(), done_note = COALESCE(done_note, 'Closed: the design is no longer in the library')
      WHERE done_at IS NULL AND brief->>'request_ref' LIKE 'library-changes-%' AND NOT (brief->>'request_ref' = ANY($1::text[]))`, [refs]);
  const n = await db.query(
    `UPDATE notifications SET read_at = NOW()
      WHERE recipient = 'owner' AND kind = 'library' AND read_at IS NULL
        AND NOT (split_part(ref, ':', CASE WHEN ref LIKE 'poll:%' THEN 2 ELSE 1 END) = ANY($1::text[]))`, [keys]);
  return (t.rowCount || 0) + (n.rowCount || 0);
}

module.exports = { refOf, designersFor, closeTasks, requestChanges, requestChangesMany, settleMany, pruneGone };
