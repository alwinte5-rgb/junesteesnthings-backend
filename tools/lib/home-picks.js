'use strict';

/* The homepage's ready-made shelf, picked by the team (owner, 2026-12-13: the
   shelf showed one nativity and seven copies of one graduation sign; "this
   section can be employee-picked ... something fun to do every week").

   Owner's rulings, same day:
   - Helpers take turns: each Monday one helper gets the task, the next one
     on the roster after last week's.
   - The heading says "Staff picks", with no name.
   - A design still showing the gray "add your photo" box (the designer's
     stand_in, jt_library_gray_photo) cannot be picked, and never shows.
   - No picks this week: the upcoming-holiday mix, as /seasonal-designs.

   The picks are one row in shop_settings (no new table). They show for
   FRESH_DAYS after they were made: a week, and a day's grace so a Tuesday
   pick does not leave Monday on the holiday mix. */

const seasonal = require('../../public/assets/js/seasonal-designs');
const SHIFTS = require('./work-shifts');
const ROLES = require('./tracks');

const SETTING = 'home-picks';
const MAX = 8;
const FRESH_DAYS = 8;
const ZONE = 'America/Chicago';
const REF = 'home-picks:';
/* Who takes a turn: every helper whose path includes shop work (sales,
   design, content or ads), the combined paths too (Design + Marketing, June's
   Tees + COS Sales). Bookkeeping, development and COS-only sales work on other
   things. The combined paths' notes keep their assignments manual; this one
   weekly turn is the owner's own ask (2026-12-13, "helpers take turns"). */
const SHOP_WORK = ['sales', 'design', 'content', 'ads'];
const TRACKS = Object.keys(ROLES.TRACKS).filter((k) => ROLES.audiencesFor(k).some((a) => SHOP_WORK.includes(a)));
const KEY_RE = /^(?:template|readymade)-[1-9]\d{0,8}$/;

const keyOf = (r) => r.kind + '-' + r.id;
const mondayOf = (now) => SHIFTS.mondayOf(now, ZONE);
/* Today's date in Chicago, "YYYY-MM-DD", from parts (never a locale format). */
const todayOf = (now) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
/* The last weekday (1 = Monday) a week's turn is handed out on. */
const LAST_TURN_DAY = 3;
/* The note on a past week's turn the sweep closed (done_by stays empty):
   the task lists show it as closed by the shop, not by the owner. */
const ENDED_NOTE = 'The week ended before the homepage designs were picked.';

/** The designs a helper may pick: ready-mades and templates, not clipart,
 *  and none still showing the gray photo box. */
function pickable(items) {
  return (Array.isArray(items) ? items : []).filter((r) => r && r.kind !== 'clipart' && r.stand_in !== true && KEY_RE.test(keyOf(r)));
}

/** How many a save must hold: eight, or every one there is when fewer. */
const needed = (n) => Math.min(MAX, n);

/** The ticked boxes as keys: { keys } or { error }. Every key must be a
 *  design that can be picked now. */
function cleanPicks(raw, items) {
  const list = (Array.isArray(raw) ? raw : raw == null ? [] : [raw]).slice(0, 100).map(String);
  if (list.some((k) => !KEY_RE.test(k))) return { error: 'One of the picks is not a design. Reload the page and pick again.' };
  const keys = [...new Set(list)];
  const can = new Set(pickable(items).map(keyOf));
  const want = needed(can.size);
  if (!want) return { error: 'There are no designs to pick right now.' };
  if (keys.length !== want) return { error: `Pick ${want} designs: ${keys.length} are ticked.` };
  if (keys.some((k) => !can.has(k))) return { error: 'One of your picks has just gone off the shop. Reload the page and pick again.' };
  return { keys };
}

/** Are these picks still showing? Made within FRESH_DAYS. */
function fresh(stored, now) {
  if (!stored || !Array.isArray(stored.keys) || !stored.keys.length) return false;
  const at = Date.parse(stored.at);
  return Number.isFinite(at) && at <= now.getTime() + 60000 && now.getTime() - at < FRESH_DAYS * 86400000;
}

/** The shelf: { staff, keys }. This week's picks that are still on the shop,
 *  topped up to MAX from the holiday mix should one have gone off it; or the
 *  holiday mix alone (the same order as /shop-designs). */
function shelf(items, stored, now = new Date()) {
  const can = pickable(items);
  const order = seasonal.order(can, now).map(keyOf);
  const live = new Set(order);
  const picked = fresh(stored, now) ? stored.keys.filter((k) => live.has(k)).slice(0, MAX) : [];
  const keys = picked.concat(order.filter((k) => !picked.includes(k))).slice(0, MAX);
  /* "Staff picks" only while the picks are at least half the shelf: designs
     switched off during the week are topped up from the mix, and a shelf
     that is mostly the mix is not the team's. */
  return { staff: picked.length > 0 && picked.length * 2 >= keys.length, keys };
}

/** The helper whose turn is next: the first on the roster (by id) after
 *  `lastId`, round again to the first. */
function nextHelper(roster, lastId) {
  const ids = (roster || []).map((r) => Number(r.id)).filter(Number.isInteger).sort((a, b) => a - b);
  if (!ids.length) return null;
  return ids.find((id) => id > Number(lastId)) || ids[0];
}

const TASK = {
  title: 'Your turn: pick the 8 homepage designs for this week',
  goal: 'conversion',
  description: 'It is your week to choose the Staff picks on the jtees.net homepage: 8 ready-made designs customers see first. Have fun with it.',
  how_to: [
    '1. Open Homepage picks (in the links below).',
    '2. Think about what is coming up: holidays, school events, the season, and what customers have been asking for.',
    '3. Mix it up: different occasions, colors and styles. Eight of the same design in different colors is not a mix. Designs that were up last week are marked; choose new ones where you can.',
    '4. Tick 8 and press "Put these on the homepage". This task closes itself when you do.',
    '5. Open the homepage and find your picks under "Staff picks".',
  ].join('\n'),
  brief: {
    why: 'The homepage is the first thing a customer sees. New picks every week give people who come back something new, and show what we are excited about.',
    done: ['8 designs picked on Homepage picks', 'Your picks show under "Staff picks" on the homepage'],
    time: '15 minutes',
    resources: [{ label: 'Homepage picks', url: '/admin/home-picks' }, { label: 'The homepage', url: 'https://www.jtees.net/' }],
  },
};

const STYLE = `<style>
.hp-now{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:8px;margin:10px 0 0}
.hp-now img{width:100%;aspect-ratio:1;object-fit:contain;background:#f3f4f6;border-radius:8px}
.hp-bar{position:sticky;top:0;z-index:5;display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.hp-bar input[type=search]{flex:1 1 200px;margin:0}.hp-bar button{margin:0}
.hp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;margin:12px 0}
.hp-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:10px;border:2px solid #e5e7eb;border-radius:12px;background:#fff;cursor:pointer;margin:0}
.hp-card:has(input:checked){border-color:#c2185b;box-shadow:0 0 0 2px #c2185b33}
.hp-card input{position:absolute;top:10px;left:10px;width:22px;height:22px;margin:0}
.hp-card img{width:100%;aspect-ratio:1;object-fit:contain;background:#f3f4f6;border-radius:8px}
.hp-card b{font-size:13px;line-height:1.25}.hp-card small{color:#526071;font-size:12px}
.hp-last{position:absolute;top:10px;right:10px;background:#fef3c7;color:#92400e;font-size:11px;font-weight:700;padding:2px 6px;border-radius:999px}
.hp-card[hidden]{display:none}
@media(max-width:600px){.hp-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}}
</style>`;

/* The page's script: the count, the cap at MAX and the search. Serialized
   into the page; reads only the page's own markup. */
function pageScript() {
  var form = document.getElementById('hp-form'); if (!form) return;
  var boxes = Array.prototype.slice.call(form.querySelectorAll('input[name="pick"]'));
  var count = document.getElementById('hp-count'), want = Number(form.getAttribute('data-want')) || 0;
  var go = document.getElementById('hp-go'), find = document.getElementById('hp-find');
  function update() {
    var n = boxes.filter(function (b) { return b.checked; }).length;
    count.textContent = String(n);
    boxes.forEach(function (b) { if (!b.checked) b.disabled = form.hasAttribute('data-locked') || n >= want; });
    if (go) go.disabled = n !== want;
  }
  boxes.forEach(function (b) { b.addEventListener('change', update); });
  if (find) find.addEventListener('input', function () {
    var q = find.value.trim().toLowerCase();
    form.querySelectorAll('.hp-card').forEach(function (c) { c.hidden = !!q && (c.getAttribute('data-find') || '').indexOf(q) === -1; });
  });
  form.addEventListener('submit', function () { if (go) { go.disabled = true; go.textContent = 'Saving…'; } });
  update();
}

function registerHomePicks(app, d) {
  const { requireAdmin, adminPage, pageHeader, esc, pool, currentActor, read, notifyNow, afterDone } = d;
  let cache = null, at = 0;
  async function stored() {
    if (cache && Date.now() - at < 60000) return cache.value;
    const { rows } = await pool.query('SELECT value FROM shop_settings WHERE key = $1', [SETTING]);
    cache = { value: rows[0] ? rows[0].value : null }; at = Date.now();
    return cache.value;
  }
  /* The turn this week: { id, assigned_to, done_at, name } or null. */
  async function turnOf(monday) {
    const { rows } = await pool.query(
      `SELECT t.id, t.assigned_to, t.done_at, s.name FROM staff_tasks t LEFT JOIN staff s ON s.id = t.assigned_to
        WHERE t.auto_ref = $1`, [REF + monday]);
    return rows[0] || null;
  }

  /** For /api/design-library: never throws; a failed read is "no picks". */
  async function homeShelf(items, now = new Date()) {
    let s = null;
    try { s = await stored(); } catch (e) { console.error('home picks read:', e.message); }
    return shelf(items, s, now);
  }

  /** The hourly sweep: this Monday's turn, made once (auto_ref is unique). */
  async function weeklyTurn(now = new Date()) {
    const monday = mondayOf(now);
    const ref = REF + monday;
    /* A past week's turn nobody finished closes with the week: it cannot be
       saved any more (the save asks for this week's turn), and an open task
       would sit on the helper's day for good. Not credited to anyone. */
    const { rowCount: ended, rows: closedFor } = await pool.query(
      `UPDATE staff_tasks SET done_at = NOW(), done_note = $2
        WHERE auto_ref LIKE 'home-picks:%' AND auto_ref < $1 AND done_at IS NULL RETURNING assigned_to`,
      [ref, ENDED_NOTE]);
    /* As after Done: the helper's next task comes now, not at their next visit. */
    if (ended && typeof afterDone === 'function') {
      for (const id of new Set((closedFor || []).map((r) => r.assigned_to).filter((v) => v != null))) {
        try { await afterDone(id); } catch (e) { console.error('home picks task flow:', e.message); }
      }
    }
    const { rows: had } = await pool.query('SELECT 1 FROM staff_tasks WHERE auto_ref = $1', [ref]);
    if (had.length) return ended ? `${ended} past turn(s) closed` : '';
    /* A turn is handed out Monday to Wednesday: one made on a Sunday evening
       (the first deploy, 2026-12-13) gave a helper an hour and a due date
       already past. Later in the week, the next turn waits for Monday. */
    if (SHIFTS.weekdayOfDate(todayOf(now)) > LAST_TURN_DAY) return ended ? `${ended} past turn(s) closed` : '';
    const { rows: roster } = await pool.query(
      'SELECT id FROM staff WHERE active AND archived_at IS NULL AND training_track = ANY($1::text[])', [TRACKS]);
    /* Last week's helper, for whose turn is next. A turn handed out late in
       its week (three or more days after its Monday) and closed unused does
       not count: that helper never had a real week, so they go next. */
    const { rows: last } = await pool.query(
      `SELECT assigned_to FROM staff_tasks WHERE auto_ref LIKE 'home-picks:%' AND auto_ref < $1
          AND NOT (done_by IS NULL AND started_at IS NULL AND starts_on IS NOT NULL AND (created_at AT TIME ZONE $2)::date >= starts_on + 3)
        ORDER BY auto_ref DESC LIMIT 1`, [ref, ZONE]);
    const who = nextHelper(roster, last[0] ? last[0].assigned_to : 0);
    /* Said, not silent: the homepage stays on the holiday mix. */
    if (!who) return `no helper on the roster to take the week of ${monday}; the homepage shows the holiday mix`;
    const { rowCount } = await pool.query(
      `INSERT INTO staff_tasks (title, assigned_to, business, description, how_to, goal, brief, auto_ref, starts_on, due_on)
       VALUES ($1, $2, 'jtees', $3, $4, $5, $6::jsonb, $7, $8::date, $9::date)
       ON CONFLICT (auto_ref) DO NOTHING`,
      [TASK.title, who, TASK.description, TASK.how_to, TASK.goal, JSON.stringify(TASK.brief), ref, monday, SHIFTS.addDays(monday, 4)]);
    if (rowCount && typeof notifyNow === 'function') notifyNow();
    return rowCount ? `turn for staff ${who}, week of ${monday}` : '';
  }

  app.get('/admin/home-picks', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const actor = currentActor();
    const now = new Date(), monday = mondayOf(now);
    try {
      const [items, s, turn] = await Promise.all([read(), stored(), turnOf(monday)]);
      const can = pickable(items), byKey = new Map(items.map((r) => [keyOf(r), r]));
      const mine = actor && (actor.kind === 'owner' || (turn && Number(turn.assigned_to) === Number(actor.id)));
      const want = needed(can.length);
      const now8 = shelf(items, s, now);
      const thisWeek = s && s.week === monday && Array.isArray(s.keys) ? new Set(s.keys) : new Set();
      const lastWeek = s && s.week !== monday && Array.isArray(s.keys) ? new Set(s.keys) : new Set();
      const grayCount = items.filter((r) => r && r.kind !== 'clipart' && r.stand_in === true).length;
      const who = turn ? (turn.name ? esc(String(turn.name).trim().split(/\s+/)[0]) : 'A helper') : null;
      const msg = req.query.saved === '1' ? '<div class="card" role="status"><strong>Saved.</strong> Your picks are on the homepage within a minute.</div>'
        : typeof req.query.err === 'string' && req.query.err ? `<div class="card warn" role="alert">${esc(req.query.err.slice(0, 200))}</div>` : '';
      const turnLine = !turn ? (SHIFTS.weekdayOfDate(todayOf(now)) > LAST_TURN_DAY
          ? 'No turn this week. The next one is handed out on Monday.'
          : 'Nobody has a turn yet this week. The next helper on the roster gets it within the hour.')
        : turn.done_at ? `${who} picked this week's designs.` : `It is ${who}'s turn this week (week of ${esc(monday)}).`;
      const nowCards = now8.keys.map((k) => byKey.get(k)).filter(Boolean)
        .map((r) => `<img loading="lazy" src="${esc(r.image)}" alt="${esc(r.name)}" title="${esc(r.name)}">`).join('');
      const cards = can.map((r) => {
        const k = keyOf(r);
        return `<label class="hp-card" data-find="${esc((r.name + ' ' + (r.collection || '')).toLowerCase())}">
          <input type="checkbox" name="pick" value="${esc(k)}"${mine && thisWeek.has(k) ? ' checked' : ''}${mine ? '' : ' disabled'} aria-label="Pick ${esc(r.name)}">
          ${lastWeek.has(k) ? '<span class="hp-last">Up last week</span>' : ''}
          <img loading="lazy" src="${esc(r.image)}" alt=""><b>${esc(r.name)}</b><small>${esc(r.collection || '')}</small></label>`;
      }).join('');
      res.send(adminPage('Homepage picks', `${pageHeader('Homepage picks', 'Eight ready-made designs for the homepage, picked by the team. Helpers take turns, one week each.')}${STYLE}${msg}
        <div class="card"><p><strong>${turnLine}</strong></p>
          <p>On the homepage now: ${now8.staff ? '<strong>Staff picks</strong>' : 'the upcoming-holiday mix (no picks this week yet)'}.</p>
          <div class="hp-now">${nowCards || '<span class="muted">No designs yet.</span>'}</div></div>
        <form method="post" action="/admin/home-picks" id="hp-form" data-want="${want}"${mine ? '' : ' data-locked'}>
          <div class="card hp-bar"><span>Picked <strong id="hp-count">0</strong> of ${want}</span>
            <input type="search" id="hp-find" placeholder="Search designs or occasions" aria-label="Search designs">
            ${mine ? `<button type="submit" id="hp-go" disabled>Put these on the homepage</button>` : `<span class="muted">It is ${who || 'another helper'}'s turn. You can look around: your turn comes round.</span>`}</div>
          <div class="hp-grid">${cards || '<p>No designs can be picked right now.</p>'}</div>
        </form>
        ${grayCount ? `<p class="muted">${grayCount} more design${grayCount === 1 ? '' : 's'} still show the gray "add your photo" box and cannot be picked until the designer puts a photo in.</p>` : ''}
        <script>(${pageScript.toString()})();</script>`, 'home-picks'));
    } catch (e) {
      console.error('home picks page:', e.message);
      res.status(503).send(adminPage('Homepage picks', '<div class="card"><p>The designs could not be loaded. Nothing was changed.</p><a href="/admin/home-picks">Try again</a></div>', 'home-picks'));
    }
  });

  app.post('/admin/home-picks', requireAdmin, async (req, res) => {
    const actor = currentActor();
    const now = new Date(), monday = mondayOf(now);
    const back = (err) => res.redirect(303, '/admin/home-picks' + (err ? '?err=' + encodeURIComponent(err) : '?saved=1'));
    try {
      const turn = await turnOf(monday);
      const owner = actor && actor.kind === 'owner';
      const staffId = actor && actor.kind === 'staff' ? Number(actor.id) : null;
      if (!owner && !(staffId && turn && Number(turn.assigned_to) === staffId)) {
        return back(turn ? 'It is not your turn this week.' : 'Nobody has a turn yet this week.');
      }
      const items = await read();
      const picked = cleanPicks(req.body && req.body.pick, items);
      if (picked.error) return back(picked.error);
      const value = { keys: picked.keys, week: monday, at: now.toISOString(), by: staffId };
      const names = new Map(items.map((r) => [keyOf(r), r.name]));
      const db = await pool.connect();
      let closed = 0;
      try {
        await db.query('BEGIN');
        await db.query(
          `INSERT INTO shop_settings (key, value) VALUES ($1, $2::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = NOW()`, [SETTING, JSON.stringify(value)]);
        /* The helper's own turn closes itself; the owner's picks leave it open. */
        if (staffId && turn && !turn.done_at) {
          const note = ('Picked for the homepage: ' + picked.keys.map((k) => names.get(k) || k).join('; ')).slice(0, 2000);
          ({ rowCount: closed } = await db.query(
            `UPDATE staff_tasks SET started_at = COALESCE(started_at, NOW()), started_by = COALESCE(started_by, $2),
               done_at = NOW(), done_by = $2, done_note = $3 WHERE id = $1 AND assigned_to = $2 AND done_at IS NULL`,
            [turn.id, staffId, note]));
        }
        await db.query('COMMIT');
      } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; }
      finally { db.release(); }
      cache = null;
      /* As the task's own Done does: finishing one task starts the next. The
         picks are saved by now, so a hiccup here is logged, not reported. */
      if (closed && typeof afterDone === 'function') {
        try { await afterDone(staffId); } catch (e) { console.error('home picks task flow:', e.message); }
      }
      if (staffId && typeof notifyNow === 'function') notifyNow();
      return back(null);
    } catch (e) {
      console.error('home picks save:', e.message);
      return back('The picks could not be saved. Nothing was changed; try again.');
    }
  });

  return { homeShelf, weeklyTurn };
}

module.exports = { registerHomePicks, shelf, cleanPicks, pickable, nextHelper, fresh, needed, todayOf, MAX, FRESH_DAYS, TRACKS, SETTING, TASK, REF, LAST_TURN_DAY, ENDED_NOTE };
