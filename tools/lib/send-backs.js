'use strict';

/* THE FIX LIST (owner, 2026-12-27: "when he sends me the alert for the
 * products can you fix them so they dont have to keep coming back to me unless
 * I need to specifically intervene"; and the same for designs: "notify me but
 * complete").
 *
 * What a helper sends back, a Gooten product (gooten-checks.js) or a design in
 * the Design library (design-library.js), goes on this list instead of to June
 * or back to the designers. Claude works it with tools/send-backs.js. The bell
 * is derived from the rows by notices(), as every notification is:
 *   fixed    the helper who sent it back checks it again; June gets one line
 *            for everything finished together
 *   june     only June can decide it: she is asked at once
 *   overdue  nobody has touched it for two days: June is told, so a list
 *            nobody works is never silent
 *
 * One waiting entry an item: sent back again, the newer note replaces it,
 * under a new number, so the older problem's fix cannot close the newer one. */

const KINDS = Object.freeze({ gooten: 'Gooten product', template: 'Template', readymade: 'Ready-made design', clipart: 'Clipart' });
const WAITING = "status IN ('open', 'june')";
const TEXT_MAX = 1000;
const OVERDUE_DAYS = 2;
const QUIET_MINUTES = 15;

async function ensureTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS send_backs (
      id          SERIAL PRIMARY KEY,
      kind        TEXT NOT NULL CHECK (kind IN ('gooten', 'template', 'readymade', 'clipart')),
      item_id     INTEGER NOT NULL,
      name        TEXT NOT NULL DEFAULT '',
      note        TEXT NOT NULL,
      staff_id    INTEGER,
      by_name     TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'june', 'fixed', 'closed')),
      outcome     TEXT NOT NULL DEFAULT '',
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      done_at     TIMESTAMPTZ,
      reported_at TIMESTAMPTZ
    )`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS send_backs_waiting ON send_backs (kind, item_id) WHERE ${WAITING}`);
}

/** Put items on the list, all or none. `items`: [{ kind, id, name }];
 *  `who`: the signed-in person. */
async function add(pool, items, note, who) {
  const staff = who && who.kind === 'staff' ? Number(who.id) : null;
  const by = staff ? String(who.name || 'A helper').slice(0, 80) : 'June';
  /* One row an item: ON CONFLICT cannot touch the same row twice. */
  const each = [...new Map(items.map((it) => [`${it.kind}-${Number(it.id)}`, it])).values()];
  if (!each.length) return 0;
  const { rowCount } = await pool.query(
    `INSERT INTO send_backs (kind, item_id, name, note, staff_id, by_name)
     SELECT k, i, n, $4, $5, $6 FROM unnest($1::text[], $2::int[], $3::text[]) AS t(k, i, n)
     ON CONFLICT (kind, item_id) WHERE ${WAITING} DO UPDATE SET id = EXCLUDED.id,
       name = EXCLUDED.name, note = EXCLUDED.note, staff_id = EXCLUDED.staff_id, by_name = EXCLUDED.by_name,
       status = 'open', outcome = '', created_at = NOW()`,
    [each.map((it) => it.kind), each.map((it) => Number(it.id)), each.map((it) => String(it.name || '').slice(0, 200)),
      String(note).slice(0, 2000), staff, by]);
  return rowCount;
}

/** The item moved on by itself (approved, published, archived, deleted,
 *  submitted again, or June took it over): nothing is left waiting on it.
 *  A fix not announced yet is not announced either, unless `announce`. */
async function settle(pool, kind, id, why, { announce = false } = {}) {
  if (!announce) await pool.query("UPDATE send_backs SET reported_at = NOW() WHERE kind = $1 AND item_id = $2 AND status = 'fixed' AND reported_at IS NULL", [kind, Number(id)]);
  const { rowCount } = await pool.query(
    `UPDATE send_backs SET status = 'closed', outcome = $3, done_at = NOW() WHERE kind = $1 AND item_id = $2 AND ${WAITING}`,
    [kind, Number(id), String(why).slice(0, TEXT_MAX)]);
  return rowCount;
}

/** One entry finished ('fixed'), handed to June ('june') or dropped
 *  ('closed'). The entry, or null when there is none to change. One that
 *  closed itself (the fixed design was submitted again) can still be marked
 *  fixed; one sent back again since cannot, as the newer entry is the live one. */
async function finish(pool, id, status, text) {
  if (!['fixed', 'june', 'closed'].includes(status)) throw new Error('Unknown status');
  const outcome = String(text || '').trim();
  if (!outcome || outcome.length > TEXT_MAX) throw new Error(`Say what was done, up to ${TEXT_MAX} characters.`);
  const { rows: [r] } = await pool.query(
    `UPDATE send_backs s SET status = $2, outcome = $3, done_at = CASE WHEN $2 = 'june' THEN NULL ELSE NOW() END
      WHERE s.id = $1 AND (s.${WAITING} OR ($2 = 'fixed' AND s.status = 'closed'
        AND NOT EXISTS (SELECT 1 FROM send_backs n WHERE n.kind = s.kind AND n.item_id = s.item_id AND n.id > s.id)))
      RETURNING *`, [Number(id), status, outcome]);
  return r || null;
}

/** June's answer to an entry waiting on her: it goes back to be fixed, the
 *  answer under the note. false when it is no longer waiting on her. */
async function answer(pool, id, text) {
  const { rowCount } = await pool.query(
    `UPDATE send_backs SET status = 'open', note = note || E'\\n\\nAsked: ' || outcome || E'\\nJune answered: ' || $2, outcome = '', created_at = NOW()
      WHERE id = $1 AND status = 'june'`, [Number(id), text]);
  return rowCount > 0;
}

async function waiting(pool) {
  return (await pool.query(`SELECT * FROM send_backs WHERE ${WAITING} ORDER BY created_at, id`)).rows;
}
async function finished(pool, limit = 100) {
  return (await pool.query(`SELECT * FROM send_backs WHERE status IN ('fixed', 'closed') ORDER BY done_at DESC, id DESC LIMIT $1`, [limit])).rows;
}
/** The newest entry of each item of a kind: Map item id (string) -> row. */
async function latest(pool, kind) {
  const { rows } = await pool.query('SELECT DISTINCT ON (item_id) * FROM send_backs WHERE kind = $1 ORDER BY item_id, id DESC', [kind]);
  return new Map(rows.map((r) => [String(r.item_id), r]));
}

/** Where an entry is looked at. */
const linkOf = (r) => (r.kind === 'gooten' ? `/admin/gooten/check?show=all&open=${Number(r.item_id)}#g-${Number(r.item_id)}`
  : `/admin/design-library?item=${r.kind}-${Number(r.item_id)}`);
const PAGE = '/admin/send-backs';

/** The bell lines the list calls for now, and the ids June's summary covers
 *  (markReported once they are saved). Refs carry created_at or done_at, so an
 *  entry sent back again, or finished again, rings again. */
async function notices(pool) {
  const { rows } = await pool.query(
    `SELECT id, kind, item_id, name, staff_id, by_name, status, created_at, done_at, reported_at,
            created_at < NOW() - make_interval(days => ${OVERDUE_DAYS}) AS overdue
       FROM send_backs WHERE ${WAITING} OR (status = 'fixed' AND reported_at IS NULL) ORDER BY id`);
  const list = [], at = (t) => new Date(t).getTime();
  const nameOf = (r) => r.name || `${KINDS[r.kind]} ${r.item_id}`;
  for (const r of rows) {
    if (r.status === 'fixed' && r.staff_id) list.push({ recipient: `staff:${r.staff_id}`, kind: 'sendback', ref: `fixed:${r.id}:${at(r.done_at)}`, title: `Fixed, please check it again: ${nameOf(r)}`, link: linkOf(r) });
    if (r.status === 'june') list.push({ recipient: 'owner', kind: 'sendback', ref: `june:${r.id}:${at(r.created_at)}`, title: `Needs your decision: ${nameOf(r)}`, link: PAGE });
  }
  const some = (l) => l.slice(0, 3).map(nameOf).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : '');
  /* One line a day for all of them, never one each. */
  const late = rows.filter((r) => r.status === 'open' && r.overdue);
  if (late.length) list.push({ recipient: 'owner', kind: 'sendback', ref: `overdue:${new Date().toISOString().slice(0, 10)}`, title: `Sent back over ${OVERDUE_DAYS} days ago and not fixed yet (${late.length}): ${some(late)}`, link: PAGE });
  /* June's one line waits until nothing was finished for a while, so a whole
     round of fixes is one notification. */
  const done = rows.filter((r) => r.status === 'fixed');
  const last = Math.max(0, ...done.map((r) => at(r.done_at)));
  const report = done.length && Date.now() - last > QUIET_MINUTES * 60000 ? done.map((r) => r.id) : [];
  if (report.length) {
    list.push({ recipient: 'owner', kind: 'sendback', ref: `done:${last}`, title: `Fixed and ready to check again (${done.length}): ${some(done)}`, link: PAGE });
  }
  return { list, report };
}
async function markReported(pool, ids) {
  if (ids.length) await pool.query("UPDATE send_backs SET reported_at = NOW() WHERE id = ANY($1::int[]) AND status = 'fixed'", [ids]);
}
/** The bell's part of the sweep: save the lines, clear June's answered ones. */
async function sweep(pool, notifyAdd) {
  const { list, report } = await notices(pool);
  await notifyAdd(list);
  await markReported(pool, report);
  const live = list.filter((n) => n.recipient === 'owner').map((n) => n.ref);
  await pool.query(
    `UPDATE notifications SET read_at = NOW() WHERE recipient = 'owner' AND kind = 'sendback' AND read_at IS NULL
        AND (ref LIKE 'june:%' OR ref LIKE 'overdue:%') AND NOT (ref = ANY($1::text[]))`, [live]);
  return list.length;
}

/** The owner's page: what is waiting on her, what is being fixed, what is done. */
function registerSendBacks(app, { pool, requireAdmin, adminPage, pageHeader, esc, back }) {
  const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' });
  const day = (t) => (t ? DAY.format(new Date(t)) : '');
  app.get('/admin/send-backs', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const head = pageHeader('Sent back', 'Products and designs sent back while they were checked. Claude fixes them; only what needs your decision comes to you.');
    const said = req.query.ok ? `<div class="ok">${esc(String(req.query.ok).slice(0, 300))}</div>` : req.query.err ? `<div class="warn">${esc(String(req.query.err).slice(0, 300))}</div>` : '';
    try {
      const [wait, done] = await Promise.all([waiting(pool), finished(pool)]);
      const row = (r) => `<div style="border-top:1px solid #E4E7EC;padding:10px 0"><a href="${esc(linkOf(r))}"><b>${esc(r.name || `${KINDS[r.kind]} ${r.item_id}`)}</b></a>
        <span class="muted">${esc(KINDS[r.kind])} · sent back by ${esc(r.by_name)}, ${esc(day(r.created_at))}</span>
        <div style="white-space:pre-wrap">${esc(r.note)}</div>
        ${r.outcome ? `<div style="white-space:pre-wrap"><b>${r.status === 'june' ? 'Question for you' : r.status === 'fixed' ? `Fixed ${esc(day(r.done_at))}` : `Closed ${esc(day(r.done_at))}`}:</b> ${esc(r.outcome)}</div>` : ''}
        ${r.status === 'june' ? `<form method="post" action="${PAGE}"><input type="hidden" name="id" value="${Number(r.id)}">
          <label>Your answer <textarea name="answer" rows="2" maxlength="${TEXT_MAX}" required style="width:100%"></textarea></label><button type="submit">Send answer</button></form>` : ''}</div>`;
      const card = (title, list, none) => `<div class="card"><h2>${title} (${list.length})</h2>${list.length ? list.map(row).join('') : `<p class="muted">${none}</p>`}</div>`;
      return res.send(adminPage('Sent back', head + said + card('Needs your decision', wait.filter((r) => r.status === 'june'), 'Nothing needs you.')
        + card('Being fixed', wait.filter((r) => r.status === 'open'), 'Nothing is waiting to be fixed.')
        + card('Done lately', done, 'Nothing yet.'), 'send-backs'));
    } catch (e) {
      console.error('send-backs page:', e.message);
      return res.status(500).send(adminPage('Sent back', `${head}<div class="warn">This page could not be loaded. Try again in a minute.</div>`, 'send-backs'));
    }
  });
  app.post('/admin/send-backs', requireAdmin, async (req, res) => {
    const id = String((req.body || {}).id || ''), text = String((req.body || {}).answer || '').replace(/\r\n?/g, '\n').trim();
    if (!/^\d{1,9}$/.test(id) || !text || text.length > TEXT_MAX) return back(res, PAGE, 'err', `Write your answer, up to ${TEXT_MAX} characters.`);
    try {
      return await answer(pool, id, text) ? back(res, PAGE, 'ok', 'Answer saved. It is back on the list to be fixed.')
        : back(res, PAGE, 'err', 'That one is no longer waiting on you.');
    } catch (e) {
      console.error('send-backs answer:', e.message);
      return back(res, PAGE, 'err', 'Your answer was not saved. Try again in a minute.');
    }
  });
}

module.exports = { KINDS, ensureTable, add, settle, finish, answer, waiting, finished, latest, linkOf, notices, markReported, sweep, registerSendBacks };
