'use strict';

/* GOOTEN PRODUCT CHECK (owner, 2026-12-26): "I want Ely to check all the
 * gooten products in the designer. give him access to approve and send me a
 * message for rejection. Ask him to check each product for functionality,
 * sizes and errors. Also the canvas. If additional questions need to be asked
 * and if the picture doesn't match. We also need to check the show me how it
 * looks feature."
 *
 * A helper with the design back end (staff.js designs.manage) opens each
 * chosen product in the designer (editor.php opens one that is still
 * switched off), goes down the list below, then approves it or sends it back
 * with a note. A send-back reaches the owner as a team chat message from that
 * helper. "Put every product with an approved price on sale"
 * (gooten-shelves.js) switches on only the products approved here, so nothing
 * goes on sale before someone has tried it.
 *
 * The page shows no cost and no price: a helper never sees what the shop pays
 * or charges for these (designs.manage: "never prices or payments"). Sizes
 * are named only. */

const P = require('./gooten-prices');

/* What the checker confirms on each product, in the owner's words. */
const CHECKS = Object.freeze([
  { key: 'works', label: 'Works: it opens in the designer, words and a picture go on, changing the color and the size works, and no error message shows.' },
  { key: 'sizes', label: 'Sizes: every size it should have is there, and each size has its own canvas.' },
  { key: 'canvas', label: 'Canvas: the print area sits in the right place on the product, is the right shape, nothing is cut off, and every side is there.' },
  { key: 'picture', label: 'Picture: the product photo is the right product, and the color shown is the color picked.' },
  { key: 'preview', label: 'See it in place: the button shows the design on the product.' },
  { key: 'questions', label: 'Questions: nothing more needs asking the customer (if it does, send it back and say what to ask).' },
]);
const KEYS = CHECKS.map((c) => c.key);
const NOTE_MAX = 1000;

async function ensureTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gooten_checks (
      gid        INTEGER PRIMARY KEY,
      status     TEXT NOT NULL CHECK (status IN ('approved', 'rejected')),
      note       TEXT NOT NULL DEFAULT '',
      ticks      JSONB NOT NULL DEFAULT '[]',
      staff_id   INTEGER,
      by_name    TEXT NOT NULL DEFAULT '',
      checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
}

/** Every decision so far: Map of Gooten id (string) -> row. */
async function readChecks(pool) {
  const { rows } = await pool.query('SELECT gid, status, note, ticks, staff_id, by_name, checked_at FROM gooten_checks');
  return new Map(rows.map((r) => [String(r.gid), r]));
}

/** The approved Gooten ids, for gooten-shelves.js plan(): Map gid -> status. */
const statusOf = (checks) => new Map([...checks].map(([gid, r]) => [gid, r.status]));

/** A decision from the form, checked: { gid, decision, note, ticks } or { error }.
 *  `ids` is the Set of chosen Gooten ids (strings); nothing else is decided. */
function parseDecision(body, ids) {
  const b = body || {};
  const gid = String(b.gid || '');
  if (!/^\d{1,9}$/.test(gid) || !ids.has(gid)) return { error: 'That is not one of the chosen Gooten products.' };
  const decision = b.decision === 'approve' ? 'approved' : b.decision === 'reject' ? 'rejected' : '';
  if (!decision) return { error: 'Press Approve or Send back.' };
  const note = String(b.note == null ? '' : b.note).replace(/\r\n?/g, '\n').trim();
  if (note.length > NOTE_MAX) return { error: `Keep the note under ${NOTE_MAX} characters.` };
  const ticks = KEYS.filter((k) => b[`tick_${k}`] === 'on' || b[`tick_${k}`] === '1');
  if (decision === 'approved' && ticks.length !== KEYS.length) {
    return { error: 'Tick every check before approving. If one fails, send it back with a note saying what is wrong.' };
  }
  if (decision === 'rejected' && !note) return { error: 'Say what is wrong (or what to ask the customer) before sending it back.' };
  return { gid, decision, note, ticks };
}

/** The chat line the owner gets when a helper sends a product back. */
function sentBackMessage(name, note, live = false) {
  return `Gooten product check: I sent back ${name}.\n${note}\n${live ? 'It is still on sale: switch it off in the designer admin if it should not sell.\n' : ''}(Open "Gooten product check" in the menu to see it.)`;
}

/** The chat line that asks a helper to check them (the owner's button). */
function askMessage(count) {
  return [
    `Please check every Gooten product in the designer (${count} of them). Open "Gooten product check" in your menu: each product has an "Open in the designer" link.`,
    'For each one, check:',
    ...CHECKS.map((c) => `- ${c.label}`),
    'If it is all right, tick the checks and press Approve. If anything is wrong, or the customer needs to be asked something, press Send back and say what: it comes to me as a message.',
    'Nothing goes on sale until you approve it.',
  ].join('\n');
}

/**
 * The page and its two routes. `d` is registerGooten's own deps, plus
 *   actor()          the signed-in person ({ kind, id, name })
 *   designHelpers()  [{ id, name }]: active helpers with the design back end
 */
function registerChecks(app, d) {
  const { pool, requireAdmin, adminPage, pageHeader, back, esc, mayUse, designer, chosen,
          actor = () => ({ kind: 'owner', id: null, name: 'Owner' }), designHelpers = async () => [],
          studioBase = () => 'https://design.jtees.net' } = d;
  const ids = () => new Set(chosen.map((c) => String(c.id)));
  const PATH = '/admin/gooten/check';

  /** The designer's rows for the chosen products: Map gid -> { id, active },
   *  or null when the designer's database cannot be read. Two rows for one
   *  Gooten id: neither (the on-sale button refuses it too). */
  async function designerRows() {
    if (!designer || !designer.ready() || typeof designer.query !== 'function') return null;
    const rows = await designer.query("SELECT id, supplier_style_id AS gid, active FROM lumise_products WHERE supplier='gooten' ORDER BY id;", { rows: true });
    const out = new Map();
    for (const r of rows || []) {
      if (!/^\d{1,9}$/.test(String(r.id)) || !/^\d{1,9}$/.test(String(r.gid))) continue;
      const k = String(r.gid);
      out.set(k, out.has(k) ? null : { id: Number(r.id), active: String(r.active) === '1' });
    }
    return out;
  }

  const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' });
  const day = (t) => { const x = new Date(t); return Number.isNaN(x.getTime()) ? '' : DAY.format(x); };

  app.get('/admin/gooten/check', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const head = pageHeader('Gooten product check', 'Open each product in the designer, try it, then approve it or send it back. Nothing goes on sale until it is approved here.');
    const show = ['all', 'approved', 'back'].includes(req.query.show) ? req.query.show : 'todo';
    const said = req.query.ok ? `<div class="ok">${esc(String(req.query.ok).slice(0, 300))}</div>`
      : req.query.err ? `<div class="warn">${esc(String(req.query.err).slice(0, 300))}</div>` : '';
    try {
      const [checks, rows, table] = await Promise.all([
        readChecks(pool),
        designerRows().catch((e) => { console.error('gooten check: designer read failed:', e.message); return null; }),
        P.saleTable(pool).catch((e) => { console.error('gooten check: sale table failed:', e.message); return null; }),
      ]);
      const base = String(studioBase()).replace(/\/+$/, '');
      const counts = { approved: 0, rejected: 0, todo: 0, missing: 0 };
      const items = chosen.map((c) => {
        const k = String(c.id), ck = checks.get(k) || null, row = rows ? rows.get(k) : undefined;
        if (rows && !row) counts.missing++;
        else if (ck) counts[ck.status]++;
        else counts.todo++;
        return { c, ck, row };
      });
      const shown = items.filter(({ ck, row }) => show === 'all'
        || (show === 'approved' && ck && ck.status === 'approved')
        || (show === 'back' && ck && ck.status === 'rejected')
        || (show === 'todo' && (!ck || ck.status === 'rejected') && !(rows && !row)));
      const tab = (key, label, n) => `<a href="${PATH}?show=${key}"${show === key ? ' style="font-weight:700"' : ''}>${label}${n == null ? '' : ` (${n})`}</a>`;
      const tabs = `<p>${[tab('todo', 'To check', counts.todo + counts.rejected), tab('back', 'Sent back', counts.rejected),
        tab('approved', 'Approved', counts.approved), tab('all', 'All', chosen.length)].join(' · ')}</p>`;
      const summary = `<div class="card"><p><b>${counts.approved} of ${chosen.length} approved</b> · ${counts.rejected} sent back · ${counts.todo} not checked yet${
        counts.missing ? ` · ${counts.missing} not in the designer yet (the owner adds them)` : ''}</p>
        ${rows ? '' : '<div class="warn">The designer’s database could not be read just now, so the designer links are missing. Reload in a minute.</div>'}
        <details><summary>What to check on each product</summary><ol>${CHECKS.map((x) => `<li>${esc(x.label)}</li>`).join('')}</ol>
        <p class="muted">A product that is not on sale yet still opens with "Open in the designer". Add to cart may refuse it while it is off; any other error counts. Approve only when every check is right. Send back says what is wrong, or what the customer needs to be asked: it comes to June as a message.</p></details></div>`;

      let ask = '';
      if (mayUse('POST', `${PATH}/ask`)) {
        const helpers = await designHelpers().catch(() => []);
        ask = helpers.length
          ? `<form method="post" action="${PATH}/ask" class="card row" style="gap:8px;align-items:center"><span>Ask a helper to check them:</span>
              <select name="staff" aria-label="Helper">${helpers.map((h) => `<option value="${Number(h.id)}">${esc(h.name)}</option>`).join('')}</select>
              <button type="submit">Send them the list</button></form>`
          : '<div class="card muted">No helper has the design back end yet. Switch on "Design library, designer controls and artwork tools" for them on Staff, then ask them from here.</div>';
      }

      const sizesOf = (gid) => {
        if (!table) return '';
        const on = Object.keys((table.products || {})[gid] || {});
        return on.length ? `Sizes on sale: ${esc(on.join(', '))}` : 'No size is on sale yet (its prices wait for approval).';
      };
      const card = ({ c, ck, row }) => {
        const k = String(c.id);
        const chip = !ck ? '<span class="muted">Not checked yet</span>'
          : ck.status === 'approved' ? `<span style="color:#166534;font-weight:700">Approved</span> <span class="muted">by ${esc(ck.by_name || 'Owner')}, ${esc(day(ck.checked_at))}</span>`
            : `<span style="color:#B42318;font-weight:700">Sent back</span> <span class="muted">by ${esc(ck.by_name || 'Owner')}, ${esc(day(ck.checked_at))}</span>`;
        const ticked = new Set(ck && Array.isArray(ck.ticks) ? ck.ticks : []);
        const links = row === undefined ? ''
          : row === null ? '<div class="warn">Two designer products have this Gooten id. Tell June; it cannot be checked until one is removed.</div>'
            : `<p><a href="${esc(base)}/editor.php?product_base=${row.id}" target="_blank" rel="noopener">Open in the designer</a> · <a href="${esc(base)}/product.php?product_id=${row.id}" target="_blank" rel="noopener">Product page</a> · <span class="muted">${row.active ? 'On sale' : 'Not on sale yet'}</span></p>`;
        const form = !row ? '' : `<form method="post" action="${PATH}">
            <input type="hidden" name="gid" value="${esc(k)}"><input type="hidden" name="show" value="${esc(show)}">
            ${CHECKS.map((x) => `<label style="display:block;margin:4px 0"><input type="checkbox" name="tick_${x.key}"${ticked.has(x.key) ? ' checked' : ''}> ${esc(x.label)}</label>`).join('')}
            <label style="display:block;margin-top:8px">Note <span class="muted">(needed to send it back: what is wrong, or what to ask the customer)</span>
              <textarea name="note" maxlength="${NOTE_MAX}" rows="3" style="width:100%">${ck ? esc(ck.note) : ''}</textarea></label>
            <div class="row" style="gap:8px;margin-top:8px"><button type="submit" name="decision" value="approve">Approve</button>
              <button type="submit" name="decision" value="reject" class="secondary">Send back</button></div></form>`;
        return `<details class="card" id="g-${esc(k)}"${req.query.open === k ? ' open' : ''}><summary><b>${esc(c.name)}</b> · ${chip}</summary>
          ${ck && ck.status === 'rejected' && ck.note ? `<div class="warn" style="white-space:pre-wrap">${esc(ck.note)}</div>` : ''}
          ${row === undefined && rows ? '<p class="muted">Not in the designer yet.</p>' : ''}
          ${rows ? '' : '<p class="muted">The designer could not be read just now: reload in a minute to check this one.</p>'}
          ${links}<p class="muted">${sizesOf(k)}</p>${form}</details>`;
      };
      const list = shown.length ? shown.map(card).join('') : '<div class="card muted">Nothing here.</div>';
      return res.send(adminPage('Gooten product check', `${head}${said}${ask}${summary}${tabs}${list}`, 'gooten-check'));
    } catch (e) {
      console.error('gooten check page:', e.message);
      return res.status(500).send(adminPage('Gooten product check', `${head}<div class="warn">This page could not be loaded. Try again in a minute.</div>`, 'gooten-check'));
    }
  });

  app.post('/admin/gooten/check', requireAdmin, async (req, res) => {
    const b = req.body || {};
    const show = ['all', 'approved', 'back'].includes(b.show) ? b.show : 'todo';
    const at = (gid) => `${PATH}?show=${show}${gid ? `&open=${gid}#g-${gid}` : ''}`;
    const got = parseDecision(b, ids());
    if (got.error) return back(res, at(/^\d{1,9}$/.test(String(b.gid || '')) ? String(b.gid) : ''), 'err', got.error);
    const who = actor() || { kind: 'owner', id: null, name: 'Owner' };
    const staff = who.kind === 'staff' ? Number(who.id) : null;
    const name = staff ? String(who.name || 'A helper').slice(0, 80) : 'June';
    const item = chosen.find((c) => String(c.id) === got.gid);
    try {
      /* Only a product in the designer is checked: it is what was tried. */
      const rows = await designerRows().catch(() => null);
      if (!rows) return back(res, at(got.gid), 'err', 'The designer’s database could not be read just now, so nothing was saved. Try again in a minute.');
      const row = rows.get(got.gid);
      if (!row) return back(res, at(got.gid), 'err', 'That product is not in the designer (or is there twice), so it cannot be checked yet.');
      await pool.query(
        `INSERT INTO gooten_checks (gid, status, note, ticks, staff_id, by_name, checked_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, NOW())
         ON CONFLICT (gid) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, ticks = EXCLUDED.ticks,
           staff_id = EXCLUDED.staff_id, by_name = EXCLUDED.by_name, checked_at = NOW()`,
        [Number(got.gid), got.decision, got.note, JSON.stringify(got.ticks), staff, name]);
      /* A helper's send-back goes to the owner as a message from them (the
         owner's own send-back is already hers). The same line twice within
         seconds (a double click) is sent once, as team chat does. */
      if (got.decision === 'rejected' && staff) {
        await pool.query(
          `INSERT INTO team_messages (staff_id, from_owner, body)
           SELECT $1, false, $2 WHERE NOT EXISTS (
             SELECT 1 FROM team_messages WHERE staff_id = $1 AND from_owner = false AND body = $2 AND created_at > NOW() - interval '10 seconds')`,
          [staff, sentBackMessage(item.name, got.note, row.active)]);
      }
      /* Sending back never takes a product off sale: that is the owner's call. */
      const live = got.decision === 'rejected' && row.active
        ? (staff ? ' It is still on sale until June switches it off.' : ' It is still on sale: switch it off in the designer admin if it should not sell.') : '';
      return back(res, at(got.gid), 'ok', got.decision === 'approved' ? `${item.name} approved.`
        : `${item.name} sent back${staff ? '; June has your note as a message' : ''}.${live}`);
    } catch (e) {
      console.error('gooten check save:', e.message);
      return back(res, at(got.gid), 'err', 'That was not saved. Try again in a minute.');
    }
  });

  app.post('/admin/gooten/check/ask', requireAdmin, async (req, res) => {
    const id = /^\d{1,9}$/.test(String((req.body || {}).staff || '')) ? Number(req.body.staff) : null;
    try {
      const helper = id && (await designHelpers()).find((h) => Number(h.id) === id);
      if (!helper) return back(res, PATH, 'err', 'Pick a helper who has the design back end.');
      await pool.query(
        `INSERT INTO team_messages (staff_id, from_owner, body)
         SELECT $1, true, $2 WHERE NOT EXISTS (
           SELECT 1 FROM team_messages WHERE staff_id = $1 AND from_owner = true AND body = $2 AND created_at > NOW() - interval '10 seconds')`,
        [id, askMessage(chosen.length)]);
      return back(res, PATH, 'ok', `${helper.name} has the list as a message from you.`);
    } catch (e) {
      console.error('gooten check ask:', e.message);
      return back(res, PATH, 'err', 'The message did not send. Try again in a minute.');
    }
  });

  return { readChecks: () => readChecks(pool) };
}

module.exports = { CHECKS, KEYS, NOTE_MAX, ensureTable, readChecks, statusOf, parseDecision, sentBackMessage, askMessage, registerChecks };
