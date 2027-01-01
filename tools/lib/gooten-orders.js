'use strict';

/* Sending a paid job to Gooten: the card on the job page, its routes, the
 * Gooten page, and the hourly check that brings status and tracking back.
 * The client and the rules are tools/lib/gooten.js.
 *
 * Owner, 2026-11-25: a "Send to Gooten" button, never automatic. Gooten
 * charges the owner's card for every order, so:
 *   1. Prepare: lines, artwork and address are checked and priced by Gooten.
 *      Nothing is ordered.
 *   2. Send: the price is asked for again and must match what was shown, the
 *      address must not have moved, and the row is claimed in one UPDATE, so
 *      two clicks send one order.
 *   3. No clear answer is 'unknown': it is looked up at Gooten by our own
 *      reference, never just sent again.
 * Every order is a TEST until the owner sets GOOTEN_LIVE=1. */

const crypto = require('crypto');
const G = require('./gooten');
const GD = require('./gooten-designer');
const P = require('./gooten-prices');
const CHOSEN = require('../data/gooten-chosen');
const SHELVES = require('./gooten-shelves');
const CHECKS = require('./gooten-checks');

/* Sizes priced per "Work out firm prices" press. A size's full quote costs
   2 x P.PROBES.length Gooten calls (20 now), so 800 a press when every colour
   has a catalog cost. A size with colours the catalog gives no cost also asks
   each of them its item cost (one call, at most NOCOST_MAX) and the catalog's
   dearest one more; and a dearer one of them that cannot be priced in full
   gives way to the next, so in the worst case each of those NOCOST_MAX + 1
   colours is quoted in full: 231 calls for that size. A quote
   that fails stops at its first bad batch, and a run stops starting sizes
   after RUN_MS, which caps a press whatever the catalog holds. */
const PRICE_MAX = 40;
const NOCOST_MAX = 10;

/* draft    prepared and priced, not sent
 * sending  claimed by a click; still here after 10 minutes is 'unknown'
 * unknown  sent, no clear answer: look it up
 * sent     Gooten has it
 * closed   shipped, cancelled, or a test that is finished with */
const OPEN = ['draft', 'sending', 'unknown'];

/* Fills a line's size/color menu from the Gooten page's own JSON answer
 * (/admin/gooten?product=ID&format=json). Options are built as text, never
 * HTML. A failed load resets the product menu so choosing it again retries.
 * Only SKUs the server accepts (G.SKU_RE) are offered. A product the browser
 * restored on reload gets its sizes once on load: a restore fires no change. */
const SIZE_SCRIPT = `<script>
var gootenSizeCache = {}, gootenSkuOk = new RegExp(${JSON.stringify(G.SKU_RE.source)});
function gootenSizes(p) {
  var s = p.closest('[data-gline]').querySelector('[data-gsku]'), id = p.value;
  s.length = 1; s.selectedIndex = 0;
  s.options[0].text = id ? 'Loading sizes…' : 'Size / color…';
  if (!id) return;
  var fill = function (j) {
    if (p.value !== id) return;
    s.length = 1;
    var v = (j && Array.isArray(j.variants) ? j.variants : []).filter(function (x) { return x && typeof x.sku === 'string' && gootenSkuOk.test(x.sku); });
    if (!v.length) { s.options[0].text = 'Gooten lists no sizes for this product'; return; }
    s.options[0].text = 'Size / color…';
    v.forEach(function (x) {
      var o = document.createElement('option');
      o.value = x.sku;
      o.text = (x.options || x.sku) + (typeof x.cost === 'number' ? ' — Gooten retail $' + x.cost.toFixed(2) : '');
      o.title = x.sku;
      s.add(o);
    });
  };
  if (gootenSizeCache[id]) return fill(gootenSizeCache[id]);
  fetch('/admin/gooten?product=' + encodeURIComponent(id) + '&format=json', { credentials: 'same-origin' })
    .then(function (r) {
      var json = /json/i.test(r.headers.get('content-type') || '');
      if (r.status === 401 || r.status === 403 || (r.ok && !json)) return Promise.reject('signin');
      return r.ok ? r.json() : Promise.reject(r.status);
    })
    .then(function (j) { if (j && Array.isArray(j.variants)) gootenSizeCache[id] = j; fill(j); })
    .catch(function (e) {
      if (p.value !== id) return;
      s.length = 1;
      s.options[0].text = e === 'signin' ? 'Your sign-in may have expired: reload the page' : 'Sizes could not load: choose the product again';
      p.selectedIndex = 0;
    });
}
document.querySelectorAll('[data-gprod]').forEach(function (p) { if (p.value) gootenSizes(p); });
</script>`;

async function ensureTables(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gooten_orders (
      id            BIGSERIAL PRIMARY KEY,
      quote_code    TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'draft',
      test          BOOLEAN NOT NULL DEFAULT TRUE,
      items         JSONB NOT NULL,
      ship_dest     TEXT NOT NULL,
      ship_to       JSONB NOT NULL,
      ship_type     TEXT NOT NULL,
      whole_job     BOOLEAN NOT NULL DEFAULT FALSE,
      est           JSONB NOT NULL,
      warnings      JSONB NOT NULL DEFAULT '[]',
      error         TEXT,
      gooten_id     TEXT,
      standing      JSONB,
      charged       NUMERIC(10,2),
      created_by    INT,
      sent_by       INT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      sending_at    TIMESTAMPTZ,
      sent_at       TIMESTAMPTZ,
      checked_at    TIMESTAMPTZ,
      job_shipped_at TIMESTAMPTZ,
      notify_error  TEXT
    )`);
  await pool.query('CREATE INDEX IF NOT EXISTS gooten_orders_quote ON gooten_orders (quote_code, id)');
  /* One order being prepared or sent per job at a time. */
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS gooten_orders_one_open ON gooten_orders (quote_code)
    WHERE status IN ('draft', 'sending', 'unknown')`);
  await P.ensureTable(pool);
  await CHECKS.ensureTable(pool);
}

/** Why a job cannot go to Gooten, or ''. Refunded and cancelled jobs never. */
function refusal(q) {
  if (!q) return 'That job was not found.';
  if (q.cancelled_at) return 'This job is cancelled.';
  if (['draft', 'held', 'expired'].includes(String(q.status || ''))) return 'This quote has not gone to the customer.';
  if (!q.accepted_at) return 'The customer has not accepted this quote.';
  if (!(Number(q.paid_amount || 0) > 0)) return 'Nothing has been paid on this job yet.';
  if (q.delivered_at) return 'This job is already delivered.';
  return '';
}

const sameAddress = (a, b) => ['name', 'street1', 'street2', 'city', 'state', 'zip']
  .every((k) => String((a && a[k]) || '') === String((b && b[k]) || ''));

function registerGooten(app, d) {
  const { pool, requireAdmin, adminPage, pageHeader, back, esc, money, quoteCodeRe, SHIP, ART, PHOTOS, shop,
          mayUse, staffId, quoteTotals, balanceOf, moveToShipped, inTextingHours, reportError, env = process.env, fetcher, designer,
          studioOrder, studioBase: studioBaseOf = 'https://design.jtees.net',   // a string, or a function giving one
          finishedPages = null,   // async () => the designer's answer (jt-gooten-pages-ready.php)
          pricePauseMs = 200, allWaitMs = 30000, chosen = CHOSEN } = d;   // chosen: the owner's list (tests: a short one)   // the pause between batches of Gooten price calls (tests: 0)
  const api = () => G.client({ env, ...(fetcher ? { fetcher } : {}) });
  const studioBase = () => String(typeof studioBaseOf === 'function' ? studioBaseOf() : studioBaseOf);
  const jobPath = (code) => `/admin/production/${code}#gooten`;
  const codeOf = (req) => { const c = String(req.params.code || '').toUpperCase(); return quoteCodeRe.test(c) ? c : null; };
  const idOf = (v) => (/^\d{1,12}$/.test(String(v || '')) ? String(v) : null);
  /* A designer (studio) order is kept in gooten_orders as STUDIO-<order id>:
     never a quote code (6 or 10 letters and digits, no dash). */
  const studioKeyOf = (req) => (/^[1-9]\d{0,8}$/.test(String(req.params.id || '')) ? `STUDIO-${req.params.id}` : null);
  const studioIdOf = (key) => { const m = /^STUDIO-([1-9]\d{0,8})$/.exec(String(key || '')); return m ? m[1] : null; };
  const pathOf = (key) => (studioIdOf(key) ? `/admin/studio/${studioIdOf(key)}/gooten` : jobPath(key));

  async function artFor(q) {
    const { rows: [a] } = await pool.query('SELECT files, status FROM art_requests WHERE quote_code = $1', [q.code]);
    const cloud = PHOTOS.cloudName(env);
    return G.artworkChoices({
      artFiles: a && a.status === 'approved' && Array.isArray(a.files) ? a.files : [],
      photos: Array.isArray(q.customer_photos) ? q.customer_photos : [],
      artOk: (u) => ART.artUrlOk(u, cloud), photoOk: (u) => PHOTOS.photoUrlOk(u, cloud),
    });
  }
  /** Where the order would go: { to } or { error }. */
  function destination(q, dest) {
    if (dest === 'shop') return { to: shop };
    if (!SHIP.quoteShips(q)) return { error: 'This job is not set to ship to the customer. Choose the shop, or change how it goes.' };
    const to = SHIP.cleanShipTo(q.ship_to, q.name);
    return SHIP.shipToProblems(to).length ? { error: 'Add the customer’s full address on the Shipping page first.' } : { to };
  }
  const pub = (a) => ({ name: a.name, street1: a.street1, street2: a.street2 || '', city: a.city, state: a.state, zip: a.zip });

  /* ── The job page card ─────────────────────────────────────────────── */

  /* What the job card and the studio order's page both show: the order being
     prepared or sent, and the ones before it. `code` is a quote code or
     STUDIO-<id>; the forms post to that job's own routes. */
  const actionBase = (code) => (studioIdOf(code) ? `/admin/studio/${studioIdOf(code)}/gooten` : `/admin/quote/${esc(code)}/gooten`);
  const formFor = (code, r, path, label, cls = '', ask = '') => `<form method="POST" action="${actionBase(code)}/${path}" style="display:inline-block;margin:8px 6px 0 0"
        onsubmit="${ask ? `if(!confirm(${esc(JSON.stringify(ask))}))return false;` : ''}this.querySelector('button').disabled=true">
      <input type="hidden" name="id" value="${Number(r.id)}"><input type="hidden" name="total" value="${esc(String(r.est && r.est.total))}">
      <input type="hidden" name="mode" value="${G.live(env) ? 'live' : 'test'}">
      <button type="submit"${cls ? ` class="${cls}"` : ''}>${label}</button></form>`;
  const linesHtml = (r) => `<ul style="margin:6px 0;padding-left:18px">${r.items.map((it) => `<li>${Number(it.qty)} &times; ${esc(it.sku)} &middot; ${
      it.images.map((u, n) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc((it.names && it.names[n]) || (n ? 'second artwork' : 'artwork'))}</a>`).join(', ')}</li>`).join('')}</ul>
      <div class="muted" style="font-size:13px">${esc(r.ship_type)} to ${esc(SHIP.shipToLines(r.ship_to).join(', '))}</div>`;
  const tagHtml = (r) => (r.test ? ' <span style="background:#fef3c7;color:#92400e;border-radius:6px;padding:1px 7px;font-size:12px">TEST</span>' : '');
  /** { open, body, history } for a job's Gooten orders. `why` stops the send
   *  (said instead); `notes` go above the estimate, `after` below it; `ask`
   *  is added to the live send's question. */
  function ordersHtml(code, rows, { why = '', notes = '', after = '', ask = '' } = {}) {
    const open = rows.find((r) => OPEN.includes(r.status));
    const past = rows.filter((r) => !OPEN.includes(r.status));
    let body = '';
    if (open && open.status === 'draft') {
      const isLive = G.live(env);
      body = `${open.error ? `<div class="warn">${esc(open.error)}</div>` : ''}${linesHtml(open)}
        ${(open.warnings || []).map((w) => `<div class="warn">${esc(w)}</div>`).join('')}
        ${notes}
        <div style="margin:8px 0"><b>Gooten’s estimate: ${money(open.est.total)}</b> <span class="muted">(${money(open.est.items)} items + ${money(open.est.shipping)} shipping, before any tax)</span></div>
        ${after}
        ${isLive ? '' : '<div class="muted" style="font-size:13px">Test mode: Gooten records the order and charges nothing. Real orders start when GOOTEN_LIVE=1 is set on the server.</div>'}
        ${why ? `<div class="warn">${esc(why)}</div>` : formFor(code, open, 'send', isLive ? 'Send to Gooten' : 'Send a test to Gooten', '',
          isLive ? `Send this order to Gooten? Your card on file there is charged about ${money(open.est.total)}.${ask}` : 'Send this as a test order? Nothing is charged.')}
        ${formFor(code, open, 'discard', 'Start over', 'btn-ghost')}`;
    } else if (open) {
      body = `<div class="warn">${open.status === 'sending' ? 'This order is being sent.' : 'Gooten gave no clear answer, so this order may or may not be there.'} Do not order it another way: check with Gooten first.</div>
        ${linesHtml(open)}${formFor(code, open, 'check', 'Check with Gooten')}`;
    }
    const history = past.map((r) => {
      const s = r.standing || { items: [] };
      return `<div style="border-top:1px solid #eef1f6;padding:8px 0;margin-top:8px"><b>${esc(r.gooten_id || '')}</b>${tagHtml(r)}
        <span class="muted">${r.charged != null ? `charged ${money(r.charged)}` : `estimate ${money(r.est.total)}`}${r.charged != null && !studioIdOf(code) ? ' &middot; <a href="#costs">add it to the job’s costs</a>' : ''}</span>
        ${s.problem ? '<div class="warn">Gooten has a problem with this order. Open it in Gooten Admin.</div>' : ''}
        ${r.notify_error ? `<div class="warn">${esc(r.notify_error)}</div>` : ''}
        ${s.partCancelled ? '<div class="warn">Gooten cancelled part of this order.</div>' : ''}
        ${s.items.length ? `<ul style="margin:6px 0;padding-left:18px">${s.items.map((it) => `<li>${esc(it.sku)}: ${esc(it.status || 'no status yet')}${
          (it.parcels || []).map((p) => ` &middot; ${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.number)}</a>` : esc(p.number)}`).join('')}</li>`).join('')}</ul>` : linesHtml(r)}
        ${r.status === 'sent' && G.configured(env) ? formFor(code, r, 'check', 'Check status', 'btn-ghost') : ''}</div>`;
    }).join('');
    return { open, body, history };
  }
  const saidHtml = (query) => (query.gooten_ok ? `<div class="ok">${esc(String(query.gooten_ok).slice(0, 300))}</div>`
    : query.gooten_err ? `<div class="warn">${esc(String(query.gooten_err).slice(0, 400))}</div>` : '');

  async function card(q, query = {}) {
    if (!mayUse('POST', '/admin/quote/:code/gooten/prepare')) return '';
    const { rows } = await pool.query('SELECT * FROM gooten_orders WHERE quote_code = $1 ORDER BY id DESC', [q.code]);
    const why = refusal(q);
    if (why && !rows.length) return '';
    const c = esc(q.code);
    /* The balance owed is read only when a draft is shown. */
    const due = rows.some((r) => r.status === 'draft') ? balanceOf(q, quoteTotals(q).total) : 0;
    const shown = ordersHtml(q.code, rows, { why, notes: due > 0 ? `<div class="warn">The customer still owes ${money(due)} on this job.</div>` : '' });
    const { open, history } = shown;
    let body = '';
    if (!G.configured(env)) {
      body = '<div class="warn">Gooten is not set up: the server needs GOOTEN_RECIPE_ID and GOOTEN_PARTNER_BILLING_KEY.</div>';
    } else if (open) {
      body = shown.body;
    } else if (!why) {
      const art = await artFor(q);
      const opts = (blank) => `<option value="">${blank}</option>${art.map((a) => `<option value="${esc(a.url)}">${esc(a.label)}</option>`).join('')}`;
      /* Owner, 2026-11-28: pick the product by name, then its size/color,
         instead of typing a SKU. The catalog is cached for 6 hours; a slow or
         failed read falls back to the SKU box so the card always shows. The
         size menu is never disabled: a disabled field is not posted, which
         would shift every later line's SKU onto the wrong quantity. */
      const list = art.length ? await productsWithin(4000) : null;
      const kinds = new Map();
      for (const p of list || []) {
        const k = p.groups[0] || 'Other';
        if (!kinds.has(k)) kinds.set(k, []);
        kinds.get(k).push(p);
      }
      const productMenu = [...kinds.keys()].sort((a, b) => a.localeCompare(b)).map((k) => `<optgroup label="${esc(k)}">${kinds.get(k).map((p) =>
        `<option value="${Number(p.id)}"${p.out ? ' disabled' : ''}>${esc(p.name)}${p.out ? ' (out of stock)' : ''}</option>`).join('')}</optgroup>`).join('');
      const skuPick = kinds.size
        ? `<select data-gprod autocomplete="off" aria-label="Gooten product" style="flex:2 1 220px" onchange="gootenSizes(this)"><option value="">Product…</option>${productMenu}</select>
        <select name="sku" data-gsku autocomplete="off" aria-label="Size and color" style="flex:2 1 220px"><option value="">Size / color…</option></select>`
        : '<input name="sku" maxlength="120" placeholder="Gooten SKU" aria-label="Gooten SKU" style="flex:2 1 220px">';
      const row = `<div class="row" style="gap:8px;flex-wrap:wrap;margin:6px 0" data-gline>
        ${skuPick}
        <input name="qty" type="number" min="1" max="${G.MAX_QTY}" inputmode="numeric" placeholder="Qty" aria-label="Quantity" style="flex:0 0 80px">
        <select name="art" aria-label="Artwork" style="flex:1 1 180px">${opts('Artwork…')}</select>
        <select name="art2" aria-label="Second artwork" style="flex:1 1 180px">${opts('No second side')}</select></div>`;
      const ships = SHIP.quoteShips(q);
      body = !art.length
        ? '<div class="muted">No print-ready artwork on this job yet. Gooten needs a PNG or JPG: approve the final art, or ask the customer for a file.</div>'
        : `<details><summary style="cursor:pointer;color:#1848B8">Prepare a Gooten order</summary>
        <form method="POST" action="/admin/quote/${c}/gooten/prepare" onsubmit="this.querySelector('button[type=submit]').disabled=true">
          <div class="muted" style="font-size:13px;margin-top:8px">${kinds.size
            ? 'Pick the product, then its size and color: the cost shown is Gooten’s price to the shop. Pictures and print areas are on the <a href="/admin/gooten" target="_blank">Gooten page</a>.'
            : 'Gooten’s product list could not be loaded, so type the SKU from the <a href="/admin/gooten" target="_blank">Gooten page</a>.'} Nothing is ordered at this step.</div>
          <div data-glines>${row}</div>
          <button type="button" class="kbtn" onclick="var w=this.form.querySelector('[data-glines]'),f=w.firstElementChild;if(w.children.length>=${G.MAX_LINES})return;var n=f.cloneNode(true);n.querySelectorAll('input').forEach(function(i){i.value=''});n.querySelectorAll('select').forEach(function(s){s.selectedIndex=0});n.querySelectorAll('[data-gsku]').forEach(function(s){s.length=1;s.options[0].text='Size / color…'});w.appendChild(n)">Add a line</button>
          <div class="row" style="gap:8px;flex-wrap:wrap;margin:10px 0">
            <select name="dest" aria-label="Where it goes">${ships ? '<option value="customer">Ship to the customer</option>' : ''}<option value="shop">Ship to the shop</option></select>
            <select name="ship_type" aria-label="Shipping speed">${G.SHIP_TYPES.map((t) => `<option value="${t}">${t[0].toUpperCase() + t.slice(1)}</option>`).join('')}</select></div>
          ${ships ? `<label style="display:block;font-weight:400;text-transform:none;margin:0 0 10px"><input type="checkbox" name="whole_job" value="1" style="width:auto;display:inline-block">
            Gooten makes everything on this job: when it ships to the customer, mark the job shipped and tell them</label>` : ''}
          <button type="submit">Check price and stock</button>
        </form></details>${kinds.size ? SIZE_SCRIPT : ''}`;
    }
    return `<div class="card" id="gooten" style="margin-top:14px"><h2 class="card-title">Gooten${open ? (open.status === 'draft' ? (G.live(env) ? '' : tagHtml({ test: true })) : tagHtml(open)) : ''}</h2>${saidHtml(query)}${body}${history}</div>`;
  }

  /* ── Routes ────────────────────────────────────────────────────────── */

  const say = (res, code, ok, msg) => back(res, pathOf(code), ok ? 'gooten_ok' : 'gooten_err', msg);
  const quote = async (code) => (await pool.query('SELECT * FROM quotes WHERE code = $1', [code])).rows[0];

  /** Stock, Gooten's price and its address check, then the draft kept: the
   *  same for a quote job and a studio order. Nothing is ordered. */
  async function keepDraft(res, code, { items, dest, to, shipType, wholeJob }) {
    const g = api();
    const skus = [...new Set(items.map((i) => i.sku))];
    const out = await g.outOfStock(skus, to);
    if (!Array.isArray(out)) return say(res, code, false, 'Gooten’s stock answer could not be read. Nothing was prepared.');
    if (out.length) return say(res, code, false, `Out of stock at Gooten: ${out.map(String).join(', ').slice(0, 250)}.`);
    const raw = await g.price(items, to, shipType);
    const est = G.estimate(raw, items.map((i) => i.sku));
    if (!est) return say(res, code, false, `Gooten gave no price for that (${G.estimateGap(raw, items.map((i) => i.sku))}). Check the SKUs and the shipping speed.`);
    /* An address Gooten doubts is a warning to look at, not a block: new
       buildings are unknown to every checker. */
    const warnings = [];
    try {
      const v = await g.validateAddress(to);
      if (v && v.IsValid === false) warnings.push(`Gooten is not sure of this address${v.Reason ? ': ' + String(v.Reason).slice(0, 160) : ''}. Check it with the customer.`);
    } catch { warnings.push('Gooten could not check this address. Read it over before sending.'); }
    const { rowCount } = await pool.query(
      `INSERT INTO gooten_orders (quote_code, items, ship_dest, ship_to, ship_type, whole_job, est, warnings, created_by)
       VALUES ($1, $2::jsonb, $3, $4::jsonb, $5, $6, $7::jsonb, $8::jsonb, $9)
       ON CONFLICT (quote_code) WHERE status IN ('draft', 'sending', 'unknown') DO NOTHING`,
      [code, JSON.stringify(items), dest, JSON.stringify(pub(to)), shipType,
       !!wholeJob, JSON.stringify(est), JSON.stringify(warnings), staffId()]);
    return say(res, code, !!rowCount, rowCount ? 'Priced. Read it over, then send it.' : 'A Gooten order is already being prepared on this job.');
  }

  app.post('/admin/quote/:code/gooten/prepare', requireAdmin, async (req, res) => {
    const code = codeOf(req);
    if (!code) return res.redirect('/admin/quotes');
    const b = req.body || {};
    try {
      const q = await quote(code);
      const why = refusal(q);
      if (why) return say(res, code, false, why);
      const { items, error } = G.parseLines(b, await artFor(q));
      if (error) return say(res, code, false, error);
      const shipType = String(b.ship_type || '');
      if (!G.SHIP_TYPES.includes(shipType)) return say(res, code, false, 'Choose a shipping speed.');
      const dest = b.dest === 'customer' ? 'customer' : b.dest === 'shop' ? 'shop' : '';
      if (!dest) return say(res, code, false, 'Choose where it goes.');
      const { to, error: noTo } = destination(q, dest);
      if (noTo) return say(res, code, false, noTo);
      return await keepDraft(res, code, { items, dest, to, shipType, wholeJob: dest === 'customer' && b.whole_job === '1' });
    } catch (e) {
      if (e instanceof G.GootenError) return say(res, code, false, `${e.message} Nothing was prepared.`);
      console.error(`gooten prepare on ${code} failed:`, e.message);
      return say(res, code, false, 'That did not work. Nothing was ordered.');
    }
  });

  const discardRoute = (keyOf, away = '/admin/quotes') => async (req, res) => {
    const code = keyOf(req), id = idOf(req.body && req.body.id);
    if (!code || !id) return res.redirect(away);
    try {
      const { rowCount } = await pool.query(`DELETE FROM gooten_orders WHERE id = $1 AND quote_code = $2 AND status = 'draft'`, [id, code]);
      return say(res, code, !!rowCount, rowCount ? 'Cleared. Nothing was ordered.' : 'That order is no longer a draft.');
    } catch (e) {
      console.error(`gooten discard on ${code} failed:`, e.message);
      return say(res, code, false, 'That did not save. Try again.');
    }
  };
  app.post('/admin/quote/:code/gooten/discard', requireAdmin, discardRoute(codeOf));

  /* What the send re-reads about the job it is for, a quote job or a studio
     order: why it cannot go (''), where it goes, whether the draft still
     matches it (a message when not), the phone for the parcel, and the
     condition the claim re-checks in the same statement. */
  async function quoteJob(code) {
    const q = await quote(code);
    return { why: refusal(q), phone: q && q.phone, to: (dest) => destination(q, dest),
      stale: async (row) => {
        const known = new Set((await artFor(q)).map((a) => a.url));
        return row.items.every((it) => it.images.every((u) => known.has(u))) ? '' : 'The artwork changed since this was priced. Start over.';
      },
      claimIf: `AND EXISTS (SELECT 1 FROM quotes WHERE code = $2 AND cancelled_at IS NULL AND accepted_at IS NOT NULL
                          AND delivered_at IS NULL AND COALESCE(paid_amount, 0) > 0)` };
  }

  const sendRoute = (keyOf, jobOf, away = '/admin/quotes') => async (req, res) => {
    const code = keyOf(req), id = idOf(req.body && req.body.id);
    if (!code || !id) return res.redirect(away);
    const backToDraft = (msg) => pool.query(
      `UPDATE gooten_orders SET status = 'draft', sending_at = NULL, error = $2 WHERE id = $1 AND status = 'sending'`, [id, String(msg).slice(0, 400)]);
    let claimed = false;
    try {
      const test = !G.live(env);
      /* What the button said is what is sent: a page left open from test mode
         promised "nothing is charged". */
      if (String((req.body || {}).mode) !== (test ? 'test' : 'live')) return say(res, code, false, `Gooten is now in ${test ? 'test' : 'live'} mode. Nothing was sent: check the order and send again.`);
      const job = await jobOf(code);
      if (job.why) return say(res, code, false, job.why);
      const { rows: [row] } = await pool.query(`SELECT * FROM gooten_orders WHERE id = $1 AND quote_code = $2`, [id, code]);
      if (!row || row.status !== 'draft') return say(res, code, false, 'That order is not waiting to be sent.');
      /* The price on the screen that was clicked, not one prepared since. */
      if (String((req.body || {}).total) !== String(row.est.total)) return say(res, code, false, 'The price changed since you opened this page. Check it and send again.');
      const { to, error } = job.to(row.ship_dest);
      if (error) return say(res, code, false, error);
      if (!sameAddress(to, row.ship_to)) return say(res, code, false, 'The address changed since this was priced. Start over.');
      const stale = await job.stale(row);
      if (stale) return say(res, code, false, stale);
      const g = api();
      const raw = await g.price(row.items, to, row.ship_type);
      const now = G.estimate(raw, row.items.map((i) => i.sku));
      if (!now) return say(res, code, false, `Gooten gave no price just now (${G.estimateGap(raw, row.items.map((i) => i.sku))}). Nothing was sent.`);
      if (now.total !== row.est.total) {
        await pool.query(`UPDATE gooten_orders SET est = $2::jsonb WHERE id = $1 AND status = 'draft'`, [id, JSON.stringify(now)]);
        return say(res, code, false, `Gooten’s price is now ${money(now.total)} (it was ${money(row.est.total)}). Nothing was sent: check it and send again.`);
      }
      /* A studio order lives in the studio's database, so the claim cannot
         re-read it: it is read again here, after Gooten's price answer, and
         what it says now (its print files included) is what is sent. */
      let items = null;
      if (job.recheck) {
        const again = await job.recheck(row);
        if (again.why) return say(res, code, false, again.why);
        items = again.items;
      }
      /* Claimed in one statement (that also re-reads a quote job), so a second
         click, a refund to nothing or a cancel landing meanwhile sends nothing. */
      const { rows: [mine] } = await pool.query(
        `UPDATE gooten_orders SET status = 'sending', sending_at = NOW(), test = $3, error = NULL, sent_by = $4,
                items = COALESCE($5::jsonb, items)
          WHERE id = $1 AND quote_code = $2 AND status = 'draft' ${job.claimIf}
          RETURNING *`, [id, code, test, staffId(), items ? JSON.stringify(items) : null]);
      if (!mine) return say(res, code, false, 'That order was already sent, or the job changed. Nothing more was sent.');
      claimed = true;
      const { id: gid } = await g.submit(G.orderPayload(mine, { shop, phone: job.phone }));
      await pool.query(`UPDATE gooten_orders SET status = 'sent', gooten_id = $2, sent_at = NOW() WHERE id = $1`, [id, gid]);
      console.log(`gooten: ${test ? 'test ' : ''}order ${gid} sent for ${code}`);
      return say(res, code, true, test ? 'Test order sent. Nothing was charged.' : 'Sent to Gooten. Status and tracking will show here.');
    } catch (e) {
      const known = e instanceof G.GootenError;
      if (!claimed) {
        if (!known) console.error(`gooten send on ${code} failed before sending:`, e.message);
        return say(res, code, false, known ? `${e.message} Nothing was sent.` : 'Something went wrong here before Gooten was asked. Nothing was sent.');
      }
      if (known && e.kind === 'refused') {
        await backToDraft(`Gooten refused it: ${e.message}`).catch((x) => console.error('gooten draft restore failed:', x.message));
        return say(res, code, false, `Gooten refused the order, so nothing was made: ${e.message}`);
      }
      console.error(`gooten send on ${code} (order row ${id}) has no clear answer:`, e.message);
      reportError('gooten:unclear-send', e, code).catch(() => {});
      await pool.query(`UPDATE gooten_orders SET status = 'unknown' WHERE id = $1 AND status = 'sending'`, [id])
        .catch((x) => console.error('gooten unknown mark failed:', x.message));
      return say(res, code, false, 'Gooten gave no clear answer, so the order may be there. Press Check with Gooten before anything else.');
    }
  };
  app.post('/admin/quote/:code/gooten/send', requireAdmin, sendRoute(codeOf, quoteJob));

  const checkRoute = (keyOf, away = '/admin/quotes') => async (req, res) => {
    const code = keyOf(req), id = idOf(req.body && req.body.id);
    if (!code || !id) return res.redirect(away);
    try {
      const { rows: [row] } = await pool.query('SELECT * FROM gooten_orders WHERE id = $1 AND quote_code = $2', [id, code]);
      if (!row) return say(res, code, false, 'That order was not found.');
      if (row.status === 'sent') {
        await refresh(row);
        return say(res, code, true, 'Checked with Gooten.');
      }
      if (!['unknown', 'sending'].includes(row.status)) return say(res, code, false, 'There is nothing to check on that order.');
      /* A send still running answers for itself. */
      if (row.status === 'sending' && Date.now() - new Date(row.sending_at).getTime() < 10 * 60000) return say(res, code, false, 'It is still being sent. Check again in a few minutes.');
      const found = await lookUp(row);
      if (found) return say(res, code, true, `Gooten has this order${row.test ? ' (a test)' : ''}.`);
      /* Not there yet is not proof it never will be: an hour of asking first. */
      if (Date.now() - new Date(row.sending_at).getTime() < 60 * 60000) return say(res, code, false, 'Gooten does not show it yet. Check again an hour after it was sent before sending it again.');
      await pool.query(`UPDATE gooten_orders SET status = 'draft', sending_at = NULL, error = 'Gooten never received it. You can send it again.' WHERE id = $1 AND status IN ('unknown', 'sending')`, [id]);
      return say(res, code, true, 'Gooten never received it. You can send it again.');
    } catch (e) {
      console.error(`gooten check on ${code} failed:`, e.message);
      return say(res, code, false, e instanceof G.GootenError ? e.message : 'The check did not work. Try again.');
    }
  };
  app.post('/admin/quote/:code/gooten/check', requireAdmin, checkRoute(codeOf));

  /* ── A designer (studio) order: plan step 3 (owner, 2026-12-08) ────────
     A customer who buys a Gooten product in the designer has paid for its
     exact SKU and size, its print files were drawn at checkout, and the speed
     they paid for is on the order. The order lives in the designer's own
     database and comes here by its feed (orders_feed.php ?order=, read fresh
     each time). This page builds the Gooten order from that alone: nobody
     retypes a SKU, a speed or an address. Price, send and check are the quote
     job's own steps (keepDraft, sendRoute, checkRoute). */
  const SPEED = { standard: 'standard', fast: 'expedited', over: 'overnight' };
  const SPEED_NAME = { standard: 'Standard', fast: 'Faster (Gooten’s expedited)', over: 'Fastest (Gooten’s overnight)' };
  const r2 = (n) => Math.round(n * 100) / 100;
  const studioLines = (o) => (Array.isArray(o && o.items) ? o.items : [])
    .filter((it) => it && it.gooten && typeof it.gooten.sku === 'string');
  /** Why a studio order cannot go to Gooten, or ''. */
  function studioRefusal(o) {
    if (!o) return 'That studio order was not found.';
    const st = String(o.status || '').toLowerCase();
    if (st === 'cancel') return 'This order is cancelled.';
    if (!(Number(o.paid) > 0)) return 'Nothing has been paid on this order yet.';
    if (Number(o.refunded || 0) >= Number(o.paid) - 0.005) return 'This order was refunded.';
    if (st === 'complete') return 'This order is already delivered.';
    /* The board says "don't produce" while a tax-exemption certificate waits for the owner. */
    if (o.tax_exempt === 'pending') return 'The customer’s tax-exemption certificate is waiting for your OK: nothing is made until then.';
    if (!studioLines(o).length) return 'This order has no items made by Gooten.';
    return '';
  }
  /* A print file the studio wrote for an order, on the studio itself: the
     feed's own shapes (jt-gooten.php jt_gooten_prints), nothing else. */
  const printOk = (u) => {
    if (typeof u !== 'string' || u.length > 400) return false;
    let x, b;
    try { x = new URL(u); b = new URL(studioBase()); } catch { return false; }
    return x.protocol === 'https:' && x.origin === b.origin && !x.search && !x.hash && !x.username && !x.password
      && /^\/data\/orders\/(?:\d{4}\/\d{2}\/[A-Za-z0-9_-]{1,80}-stage\d{1,2}\.png|upscaled\/[1-9]\d{0,8}\/[A-Za-z0-9_.-]{1,160}\.png)$/.test(x.pathname);
  };
  /** The order's Gooten lines as Gooten order items, or { error }. */
  function studioItems(o) {
    const lines = studioLines(o);
    if (lines.length > G.MAX_LINES) return { error: `No more than ${G.MAX_LINES} lines on one Gooten order.` };
    const items = [];
    for (const [i, it] of lines.entries()) {
      const at = `${String(it.name || '').slice(0, 80) || `Line ${i + 1}`}: `;
      const sku = String(it.gooten.sku);
      if (!G.SKU_RE.test(sku)) return { error: `${at}its Gooten SKU cannot be read.` };
      const qty = Number(it.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > G.MAX_QTY) return { error: `${at}the quantity must be 1 to ${G.MAX_QTY}.` };
      const prints = (Array.isArray(it.prints) ? it.prints : []).filter((p) => p && Number.isInteger(p.side) && printOk(p.url))
        .sort((a, b) => a.side - b.side);
      if (!prints.length) return { error: `${at}the studio has no print file for it. Open the order in the studio.` };
      /* Gooten takes each side's art by its place (Images Index 1, 2, ...):
         a side missing would move the next one onto it. */
      if (prints.some((p, n) => p.side !== n + 1)) return { error: `${at}a side’s print file is missing, so the others cannot be placed. Open the order in the studio.` };
      /* Every side of the design gets a print file at checkout; fewer means
         one failed to save, and Gooten would print that side blank. */
      if (Number.isInteger(it.sides) && it.sides > 0 && prints.length !== it.sides) {
        return { error: `${at}${prints.length} of its ${it.sides} sides have a print file. Open the order in the studio.` };
      }
      items.push({ sku, qty, images: prints.map((p) => p.url), names: prints.map((p) => `Side ${p.side}${p.full ? ' (full size)' : ''}`),
        unchecked: prints.filter((p) => p.checked === false && !p.full).map((p) => p.side),
        /* Checked, but the full-size file could not be made (jt-upscale.php): Gooten would enlarge the small one. */
        small: prints.filter((p) => p.soft === true && !p.full).map((p) => p.side) });
    }
    return { items };
  }
  /** Where the Gooten parcel goes: the customer's address for a shipped
   *  order; the shop for pickup and local delivery (owner, 2026-12-01: Gooten
   *  always ships, to the shop when the customer picks up). */
  function studioPlace(o) {
    const m = o && o.delivery && o.delivery.method;
    if (m === 'pickup' || m === 'local') return { dest: 'shop', to: shop };
    /* Gooten is sent a US address (cleanShipTo): any other country is refused, never rewritten. */
    const country = String((o && o.ship_to && o.ship_to.country) || '').trim().toUpperCase();
    if (country && !['US', 'USA', 'UNITED STATES'].includes(country)) return { dest: 'customer', error: 'The order ships outside the US. Gooten orders from here ship within the US only.' };
    const to = SHIP.cleanShipTo(o && o.ship_to, o && o.name);
    return SHIP.shipToProblems(to).length ? { dest: 'customer', error: 'The order’s address is not complete. Fix it in the studio first.' } : { dest: 'customer', to };
  }
  /** What the customer paid for the Gooten items: their lines (each price
   *  has Gooten's standard shipping in it) and the faster speed's add-on, as
   *  charged (the order's shipping record). `add` is null when a faster speed
   *  was paid for and the record does not say how much. */
  function studioPaid(o) {
    const items = r2(studioLines(o).reduce((t, it) => t + (Number(it.line_total) || 0), 0));
    const speed = o && o.gooten && Object.hasOwn(SPEED, o.gooten.speed) ? o.gooten.speed : 'standard';
    const add = speed === 'standard' ? 0 : Number(o.gooten.add) > 0 ? r2(Number(o.gooten.add)) : null;
    return { items, speed, add, total: r2(items + (add || 0)) };
  }
  /** The draft still matches the order: the same SKUs, quantities and sides,
   *  each side the same file or now the hourly upscale's full-size copy of it
   *  (sent instead, at the same price). */
  const upscaledOf = (u) => /^\/data\/orders\/upscaled\//.test((() => { try { return new URL(u).pathname; } catch { return ''; } })());
  const sameItems = (had, now) => Array.isArray(had) && Array.isArray(now) && had.length === now.length
    && had.every((a, i) => a.sku === now[i].sku && a.qty === now[i].qty && Array.isArray(a.images) && a.images.length === now[i].images.length
      && a.images.every((u, n) => u === now[i].images[n] || upscaledOf(now[i].images[n])));
  /** Why a studio order's Gooten items cannot be ordered again, or ''. Its
   *  lines are fixed, so a second order would be a second charge and a
   *  second parcel; only an order Gooten cancelled whole can be redone. A
   *  test order never stands in the way of the real one (the pilot sends a
   *  test first). */
  async function sentBefore(code) {
    const { rows } = await pool.query(
      `SELECT 1 FROM gooten_orders WHERE quote_code = $1 AND status IN ('sent', 'closed')
          AND COALESCE(standing->>'cancelled', 'false') <> 'true' AND (NOT test OR $2) LIMIT 1`, [code, !G.live(env)]);
    return rows.length ? 'This order was already sent to Gooten (below). Check it there; it is not sent twice.' : '';
  }
  /** A studio order as the send needs it (quoteJob's shape), read fresh. */
  async function studioJob(code) {
    let o;
    try { o = studioOrder ? await studioOrder(studioIdOf(code)) : null; }
    catch (e) { console.error(`studio order ${code} for gooten:`, e.message); return { why: 'The studio could not be reached, so the order could not be read. Try again in a minute.' }; }
    const why = studioRefusal(o) || await sentBefore(code);
    if (why) return { why, order: o };
    const built = studioItems(o), place = studioPlace(o), speed = SPEED[studioPaid(o).speed];
    const changed = (row) => (sameItems(row.items, built.items) && row.ship_type === speed ? ''
      : 'The order’s items, print files or speed changed since this was priced. Start over.');
    return { why: built.error || '', order: o, items: built.items, place, shipType: speed,
      phone: o.ship_to && o.ship_to.phone,
      to: (dest) => (dest !== place.dest ? { error: 'How this order leaves the shop changed since it was priced. Start over.' }
        : place.error ? { error: place.error } : { to: place.to }),
      stale: async (row) => changed(row),
      /* Read once more just before the claim (sendRoute). */
      recheck: async (row) => {
        const now = await studioJob(code);
        if (now.why) return { why: now.why };
        const { to, error } = now.to(row.ship_dest);
        if (error) return { why: error };
        if (!sameAddress(to, row.ship_to)) return { why: 'The address changed since this was priced. Start over.' };
        const moved = await now.stale(row);
        return moved ? { why: moved } : { items: now.items };
      },
      claimIf: '' };
  }

  app.get('/admin/studio/:id/gooten', requireAdmin, async (req, res) => {
    const code = studioKeyOf(req);
    if (!code) return res.redirect('/admin/production');
    const id = studioIdOf(code);
    let head = pageHeader('Gooten studio order', 'Send what this customer bought from Gooten. Nothing is ordered until you press Send.');
    const studioLink = `<a href="${esc(new URL(studioBase()).origin)}/admin.php?lumise-page=order&amp;order_id=${id}" target="_blank" rel="noopener">Open the order in the studio</a>`;
    const nav = `<p><a href="/admin/production">Production board</a> &middot; ${studioLink} &middot; <a href="/admin/gooten">Gooten products</a></p>`;
    try {
      const job = await studioJob(code);
      const { rows } = await pool.query('SELECT * FROM gooten_orders WHERE quote_code = $1 ORDER BY id DESC', [code]);
      const o = job.order;
      if (o && o.name) head = pageHeader('Gooten for ' + o.name, 'Check products and pricing before sending.');
      if (!o && !rows.length) return res.send(adminPage('Gooten', `${head}${nav}${saidHtml(req.query)}<div class="warn">${esc(job.why)}</div>`, 'gooten'));
      let summary = '', after = '', ask = '';
      if (o) {
        const paid = studioPaid(o), lines = studioLines(o), others = (o.items || []).length - lines.length;
        const place = studioPlace(o);
        /* Sides the hourly upscale has not looked at yet (job.items: the order as it would be sent). */
        const soft = (job.items || []).flatMap((it) => it.unchecked.map((n) => `${it.sku} side ${n}`)).join(', ');
        const small = (job.items || []).flatMap((it) => (it.small || []).map((n) => `${it.sku} side ${n}`)).join(', ');
        const shippedRow = rows.find((r) => r.status === 'closed' && !r.test && r.standing && r.standing.shipped);
        const gone = shippedRow ? { tracking: shippedRow.standing.tracking || [] } : null;
        summary = `<div class="card"><h2 class="card-title">${esc(o.name || `Order #${id}`)} <span class="muted">#${id}</span></h2>
          <ul style="margin:6px 0;padding-left:18px">${lines.map((it) => `<li>${Number(it.qty)} &times; ${esc(it.name || 'Gooten item')} &middot; <code>${esc(it.gooten.sku)}</code>
            &middot; paid ${money(Number(it.line_total) || 0)}${(Array.isArray(it.prints) ? it.prints : []).filter((p) => p && printOk(p.url)).map((p) =>
              ` &middot; <a href="${esc(p.url)}" target="_blank" rel="noopener">Side ${Number(p.side)}${p.full ? ' (full size)' : ''}</a>`).join('')}</li>`).join('')}</ul>
          <div style="margin:6px 0">${place.dest === 'shop' ? 'Gooten ships it to the shop: the customer picks up.' : place.error ? '' : `Gooten ships it to ${esc(SHIP.shipToLines(place.to).join(', '))}.`}</div>
          <div style="margin:6px 0">Speed paid for: <b>${SPEED_NAME[paid.speed]}</b></div>
          <div style="margin:6px 0">The customer paid <b>${money(paid.total)}</b> for these items${paid.add ? ` (${money(paid.items)} + ${money(paid.add)} for the faster speed)` : ''}, before tax.</div>
          ${paid.add === null ? '<div class="warn">The order does not say what the customer paid for the faster speed, so it is not counted here.</div>' : ''}
          ${others > 0 ? `<div class="muted">This order also has ${others} item${others === 1 ? '' : 's'} the shop makes: those go out as usual.</div>` : ''}
          ${Number(o.refunded) > 0 ? `<div class="warn">${money(Number(o.refunded))} of this order was refunded. Check which items before sending.</div>` : ''}
          ${soft ? `<div class="warn">The hourly print check has not reached ${esc(soft)} yet. Sent now, Gooten gets the checkout file, which may print softer: wait for it (within the hour), or send anyway.</div>` : ''}
          ${small ? `<div class="warn">${esc(small)} could not be made at Gooten’s full print size, so Gooten would enlarge the smaller checkout file and it may print soft. The studio’s order page says why; press Upscale now there to try again, or send anyway.</div>` : ''}
          ${gone ? `<div class="ok">Gooten shipped this order${gone.tracking.length ? ` (tracking ${esc(gone.tracking.join(', '))})` : ''}. Tell the customer, and mark it shipped in the studio.</div>` : ''}
        </div>`;
        const open = rows.find((r) => r.status === 'draft');
        if (open) {
          const keep = r2(paid.total - Number(open.est.total));
          after = keep >= 0 ? `<div class="muted" style="margin:4px 0">The customer paid ${money(paid.total)} for these items: the shop keeps about ${money(keep)} before tax.</div>`
            : `<div class="warn">Gooten charges ${money(-keep)} more than the customer paid for these items (${money(paid.total)}). Check the prices on the Gooten page before sending.</div>`;
          if (keep < 0) ask = ` The shop loses ${money(-keep)} on it.`;
          if (soft) ask += ` The print check has not reached ${soft} yet.`;
        }
      }
      const shown = ordersHtml(code, rows, { why: job.why, after, ask });
      let body = '';
      if (!G.configured(env)) body = '<div class="warn">Gooten is not set up: the server needs GOOTEN_RECIPE_ID and GOOTEN_PARTNER_BILLING_KEY.</div>';
      else if (shown.open) body = shown.body;
      else if (job.why) body = `<div class="warn">${esc(job.why)}</div>`;
      else body = `<form method="POST" action="/admin/studio/${id}/gooten/prepare" onsubmit="this.querySelector('button').disabled=true">
          <button type="submit">Check price and stock</button></form>
        <div class="muted" style="font-size:13px;margin-top:6px">Gooten is asked for its price and stock, and the address is checked. Nothing is ordered at this step.</div>`;
      const tag = shown.open ? (shown.open.status === 'draft' ? (G.live(env) ? '' : tagHtml({ test: true })) : tagHtml(shown.open)) : '';
      return res.send(adminPage('Gooten', `${head}${nav}${saidHtml(req.query)}${summary}
        <div class="card" id="gooten" style="margin-top:14px"><h2 class="card-title">Send to Gooten${tag}</h2>${body}${shown.history}</div>`, 'gooten'));
    } catch (e) {
      console.error(`gooten studio page ${code} failed:`, e.message);
      return res.status(500).send(adminPage('Gooten', `${head}${nav}<div class="warn">This page could not be loaded. Try again in a minute.</div>`, 'gooten'));
    }
  });

  app.post('/admin/studio/:id/gooten/prepare', requireAdmin, async (req, res) => {
    const code = studioKeyOf(req);
    if (!code) return res.redirect('/admin/production');
    try {
      const job = await studioJob(code);
      if (job.why) return say(res, code, false, job.why);
      if (job.place.error) return say(res, code, false, job.place.error);
      return await keepDraft(res, code, { items: job.items, dest: job.place.dest, to: job.place.to, shipType: job.shipType, wholeJob: false });
    } catch (e) {
      if (e instanceof G.GootenError) return say(res, code, false, `${e.message} Nothing was prepared.`);
      console.error(`gooten prepare on ${code} failed:`, e.message);
      return say(res, code, false, 'That did not work. Nothing was ordered.');
    }
  });
  app.post('/admin/studio/:id/gooten/send', requireAdmin, sendRoute(studioKeyOf, studioJob, '/admin/production'));
  app.post('/admin/studio/:id/gooten/discard', requireAdmin, discardRoute(studioKeyOf, '/admin/production'));
  app.post('/admin/studio/:id/gooten/check', requireAdmin, checkRoute(studioKeyOf, '/admin/production'));

  /** An unclear send, looked up by our own reference. True once found. */
  async function lookUp(row) {
    const start = new Date(new Date(row.sending_at || row.created_at).getTime() - 2 * 86400000).toISOString().slice(0, 10);
    const o = G.findBySource(await api().search(G.sourceId(row), start), G.sourceId(row));
    if (!o) return false;
    await pool.query(`UPDATE gooten_orders SET status = 'sent', gooten_id = $2, sent_at = COALESCE(sent_at, sending_at, NOW()), error = NULL
      WHERE id = $1 AND status IN ('unknown', 'sending')`, [row.id, o.Id]);
    return true;
  }

  /** A sent order's status, tracking and real charge, from Gooten. */
  async function refresh(row) {
    const g = api();
    const o = await g.order(row.gooten_id);
    const s = G.standing(o);
    /* A failed read here holds nothing up: the hourly check keeps asking,
       closed or not, until it has the charge (sweep, readCharge). */
    const charged = await readCharge(row, o).catch((e) => { console.error(`gooten billing for ${row.quote_code}:`, e.message); return null; });
    await pool.query('UPDATE gooten_orders SET standing = $2::jsonb, charged = COALESCE($3, charged), checked_at = NOW() WHERE id = $1',
      [row.id, JSON.stringify(s), charged]);
    if (s.cancelled) return void await close(row.id);
    if (!s.shipped) return;
    if (row.test || !row.whole_job || row.ship_dest !== 'customer') return void await close(row.id);
    /* A text goes out with this, so it waits for daytime: the order stays
       'sent' and the next hourly check does it. */
    if (!inTextingHours()) return;
    /* Part cancelled is not "everything": a person decides what to say. */
    if (s.partCancelled) return void await close(row.id);
    const { rowCount } = await pool.query(
      'UPDATE gooten_orders SET job_shipped_at = NOW() WHERE id = $1 AND job_shipped_at IS NULL', [row.id]);
    if (rowCount) {
      try { await shipJob(row, s.tracking); }
      catch (e) {
        await pool.query('UPDATE gooten_orders SET job_shipped_at = NULL WHERE id = $1', [row.id]).catch(() => {});
        throw e;
      }
    }
    await close(row.id);
  }
  /** What Gooten charged, or null while it has no total yet. */
  async function readCharge(row, o) {
    if (row.test) return null;
    if (row.charged != null) return row.charged;
    const gid = Number(o && o.GootenId);
    return Number.isSafeInteger(gid) && gid > 0 ? G.billed(await api().billing(gid)) : null;
  }
  async function catchUpCharge(row) {
    const n = await readCharge(row, await api().order(row.gooten_id));
    await pool.query('UPDATE gooten_orders SET charged = COALESCE($2, charged), checked_at = NOW() WHERE id = $1', [row.id, n]);
  }
  const close = (id) => pool.query(`UPDATE gooten_orders SET status = 'closed' WHERE id = $1 AND status = 'sent'`, [id]);
  async function shipJob(row, tracking) {
    const code = row.quote_code;
    const { rows: [q] } = await pool.query(
      `UPDATE quotes SET tracking = CASE WHEN COALESCE(tracking, '') = '' THEN NULLIF($2, '') ELSE tracking END
        WHERE code = $1 AND cancelled_at IS NULL AND shipped_at IS NULL AND delivered_at IS NULL RETURNING code`,
      [code, G.trackingLine(tracking)]);
    if (!q) return;
    const after = await moveToShipped(code);   // emails and texts the customer, once each
    const told = after && after._notified;
    /* The job is shipped either way; a message that did not go must not pass
       for one that did. */
    if (!after || told === 'failed' || told === 'no-email') {
      const why = !after ? 'The job could not be marked shipped.' : told === 'failed' ? 'The job is marked shipped, but the customer’s email did not send. Tell them.'
        : 'The job is marked shipped, but there is no email address for the customer. Check they were told.';
      await pool.query('UPDATE gooten_orders SET notify_error = $2 WHERE id = $1', [row.id, why]);
      reportError('gooten:customer-not-told', new Error(why), code).catch(() => {});
    }
  }

  /** Hourly: sends left hanging, then every order Gooten is working on. One
   *  order failing never stops the rest; all the failures are thrown at the end. */
  async function sweep() {
    if (!G.configured(env)) return '';
    await pool.query(`UPDATE gooten_orders SET status = 'unknown' WHERE status = 'sending' AND sending_at < NOW() - INTERVAL '10 minutes'`);
    const { rows } = await pool.query(
      `SELECT * FROM gooten_orders WHERE status = 'unknown' OR (status = 'sent' AND (NOT test OR sent_at > NOW() - INTERVAL '3 days'))
           OR (status = 'closed' AND NOT test AND charged IS NULL AND sent_at > NOW() - INTERVAL '14 days')
        ORDER BY checked_at NULLS FIRST, id LIMIT 100`);
    const failed = [];
    for (const row of rows) {
      try { if (row.status === 'unknown') await lookUp(row); else if (row.status === 'closed') await catchUpCharge(row); else await refresh(row); }
      catch (e) {
        failed.push(`${row.quote_code}: ${e.message}`);
        /* To the back of the line, so 100 broken ones cannot starve the rest. */
        await pool.query('UPDATE gooten_orders SET checked_at = NOW() WHERE id = $1', [row.id]).catch(() => {});
      }
    }
    if (failed.length) throw new Error(`Gooten check: ${failed.slice(0, 5).join('; ')}${failed.length > 5 ? ` and ${failed.length - 5} more` : ''}`);
    return rows.length ? `${rows.length} checked` : '';
  }

  /** For the owner's list: orders that will not move until someone acts. */
  async function alerts() {
    const { rows } = await pool.query(
      `SELECT o.id, o.quote_code, o.status, o.standing, o.notify_error, q.name FROM gooten_orders o LEFT JOIN quotes q ON q.code = o.quote_code
        WHERE (o.status = 'unknown')
           OR (o.status = 'draft' AND o.created_at < NOW() - INTERVAL '1 day' AND q.cancelled_at IS NULL)
           OR (o.status = 'sent' AND NOT o.test AND (o.standing->>'problem' = 'true' OR o.standing->>'partCancelled' = 'true'))
           OR (o.status = 'closed' AND NOT o.test AND o.sent_at > NOW() - INTERVAL '14 days'
               AND (o.standing->>'cancelled' = 'true' OR o.standing->>'partCancelled' = 'true' OR o.notify_error IS NOT NULL
                 OR (o.charged IS NULL AND o.sent_at < NOW() - INTERVAL '3 days')))
        ORDER BY o.id DESC LIMIT 100`);
    const said = (r) => (r.status === 'unknown' ? ['red', 'Gooten may not have this order', 'check with Gooten before ordering again']
      : r.status === 'draft' ? ['amber', 'Gooten order prepared but not sent', 'send it, or start over']
        : r.notify_error ? ['red', 'Shipped by Gooten, customer not told', r.notify_error]
          : r.standing && r.standing.cancelled ? ['red', 'Gooten cancelled this order', 'open it in Gooten Admin']
            : r.standing && r.standing.partCancelled ? ['red', 'Gooten cancelled part of this order', 'the rest shipped: sort out the missing items']
              : r.status === 'closed' ? ['amber', 'Gooten’s charge could not be read', 'look it up in Gooten Admin and add it to the costs']
          : ['red', 'Gooten has a problem with this order', 'open it in Gooten Admin']);
    return rows.map((r) => {
      const [tone, title, sub] = said(r);
      /* A studio order (STUDIO-<id>) has no quote row: its own page. */
      const sid = studioIdOf(r.quote_code);
      return { group: 'customers', kind: 'customer', ref: `gooten:${Number(r.id)}:${r.status}`, tone, icon: 'alert',
        title: `${title}: ${r.name || (sid ? 'Studio customer' : 'Customer')}`, sub,
        href: sid ? pathOf(r.quote_code) : `/admin/production/${encodeURIComponent(r.quote_code)}#gooten` };
    });
  }

  /* ── The Gooten page: what they sell, and the SKUs ─────────────────── */

  /* One read at a time, shared by every caller, and a failure is remembered
     for a minute: job pages wait on this, and during an outage each render
     must not start (and wait on) a fresh 20-second read. */
  let cat = { at: 0, list: [] }, catFailedAt = 0, catReading = null;
  async function products() {
    if (cat.list.length && Date.now() - cat.at < 6 * 3600000) return cat.list;
    if (catReading) return catReading;
    if (Date.now() - catFailedAt < 60000) throw new Error('catalog failed under a minute ago');
    catReading = (async () => {
      const r = await (fetcher || fetch)(G.CATALOG_URL, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`catalog ${r.status}`);
      const list = G.catalogProducts(await r.json());
      if (!list.length) throw new Error('catalog is empty');
      cat = { at: Date.now(), list };
      return list;
    })().catch((e) => { catFailedAt = Date.now(); throw e; }).finally(() => { catReading = null; });
    return catReading;
  }
  /** The catalog, or null when it is not there within `ms`: for callers that
   *  only need names and must not hang a page on Gooten. */
  const productsWithin = (ms) => Promise.race([products(),
    new Promise((r) => { const t = setTimeout(r, ms, null); if (t.unref) t.unref(); })]).catch(() => null);

  app.get('/admin/gooten', requireAdmin, async (req, res) => {
    const find = String(req.query.q || '').slice(0, 80).trim();
    const pid = /^\d{1,9}$/.test(String(req.query.product || '')) ? Number(req.query.product) : null;
    const head = pageHeader('Gooten', 'Print-on-demand products, with what they cost the shop before your price.');
    const search = `<form method="get" class="card row" style="gap:8px"><input name="q" value="${esc(find)}" placeholder="Search" aria-label="Search" style="flex:1 1 200px">${
      pid ? `<input type="hidden" name="product" value="${pid}">` : ''}<button type="submit">Search</button></form>`;
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (s) => words.every((w) => s.toLowerCase().includes(w));
    res.set('Cache-Control', 'no-store');
    const asJson = req.query.format === 'json';
    const skuAsked = req.query.sku != null && String(req.query.sku) !== '';
    const sku = G.SKU_RE.test(String(req.query.sku || '')) ? String(req.query.sku) : null;
    const notSetUp = 'Gooten is not set up: the server needs GOOTEN_RECIPE_ID and GOOTEN_PARTNER_BILLING_KEY.';
    if (skuAsked && !sku) {
      if (asJson) return res.status(400).json({ error: 'Not a Gooten SKU.' });
      return res.status(400).send(adminPage('Gooten', `${head}<p><a href="/admin/gooten">All products</a></p><div class="warn">That is not a Gooten SKU this page can look up.</div>`, 'gooten'));
    }
    try {
      if (sku) {
        if (!G.configured(env)) return asJson ? res.status(503).json({ error: notSetUp }) : res.send(adminPage('Gooten', `${head}<div class="warn">${notSetUp}</div>`, 'gooten'));
        const opts = G.templateOptions(await api().templates(sku));
        if (asJson) return opts ? res.json({ sku, options: opts }) : res.status(500).json({ error: 'Gooten’s template answer could not be read.' });
        if (!opts) return res.status(500).send(adminPage('Gooten', `${head}<p><a href="/admin/gooten">All products</a></p><div class="warn">Gooten answered, but its template for <code>${esc(sku)}</code> could not be read.</div>`, 'gooten'));
        const boxText = (b) => (b ? `${b.x1}, ${b.y1} → ${b.x2}, ${b.y2} (${b.x2 - b.x1} × ${b.y2 - b.y1})` : '—');
        const img = (u, label) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"><img src="${esc(u)}" alt="${esc(label)}" loading="lazy" style="max-width:220px;max-height:220px;border:1px solid #ddd;background:#f6f6f6"></a>` : '');
        /* Gooten's own folder for a picture ("product-accentmugs"). */
        const folder = (u) => { try { return new URL(u).pathname.split('/')[1] || ''; } catch { return ''; } };
        const pct = (n, of) => `${Math.round((n / of) * 10000) / 100}%`;
        /* What the designer shows for one side (gooten-designer.js sidesOf, the
           same layers the Add flattens): the blank, its colour layers stacked
           in their boxes, the print area dashed. Gooten's plain blank alone is
           white for every colour (owner, 2026-12-07: "the mug colors do not match"). */
        const shown = (side) => `<div style="position:relative;width:100%;max-width:440px;aspect-ratio:${side.W} / ${side.H};background:#fff;border:1px solid #ddd">
          ${side.bg.startsWith('plain:') ? '' : `<img src="${esc(side.bg)}" alt="Blank" loading="lazy" style="position:absolute;inset:0;width:100%;height:100%">`}${
          side.overlays.map((ov) => `<img src="${esc(ov.url)}" alt="" loading="lazy" style="position:absolute;left:${pct(ov.box.x1, side.W)};top:${pct(ov.box.y1, side.H)};width:${pct(ov.box.x2 - ov.box.x1, side.W)};height:${pct(ov.box.y2 - ov.box.y1, side.H)}">`).join('')}
          <div title="Print area" style="position:absolute;left:${pct(side.print.x1, side.W)};top:${pct(side.print.y1, side.H)};width:${pct(side.print.x2 - side.print.x1, side.W)};height:${pct(side.print.y2 - side.print.y1, side.H)};border:2px dashed #2563eb;box-sizing:border-box"></div></div>`;
        const body = opts.length ? opts.map((o) => {
          const sideOf = (sp) => GD.sidesOf([{ ...o, isDefault: true, spaces: [sp] }], sku)[0] || null;
          /* Gooten's sample photo, only when it is of this product: it sends
             another product's (an accent mug on the acrylic ornaments, a
             framed canvas on others), which the shop never uses. */
          const own = o.spaces.map((sp) => sp.layers.find((l) => l.bg)).filter(Boolean).map((l) => folder(l.bg));
          const pf = o.preview ? folder(o.preview) : '';
          const photo = !o.preview ? ''
            : own.includes(pf) ? `<p class="muted" style="margin:8px 0 4px">Gooten’s sample photo</p>${img(o.preview, 'Gooten’s sample photo')}`
              : own.length && pf ? `<p class="muted">Gooten’s sample photo for this template is of another product (${esc(pf)}), so it is not shown. The designer never uses it.</p>`
                : '<p class="muted">Gooten gives no blank picture to check its sample photo against, so the photo is not shown. The designer never uses it.</p>';
          /* The SKU's name says its colour ("MetallicMug-Gold-11oz"): a
             picture naming only other colours cannot show it. Only the option
             the Add reads (the default, else the first; GD.sidesOf) is judged,
             and the Add itself judges by the colour choice's name. */
          const all = o === (opts.find((x) => x.isDefault) || opts[0]) ? o.spaces.map(sideOf).filter(Boolean) : [];
          const wrong = GD.wrongColour(sku, all)
            ? `<div class="warn">This SKU’s name says ${esc([...GD.colourWords(sku)].join('/'))}, but Gooten’s picture files for it are the ${esc([...GD.pictureColours(all)].join('/'))} one, so the designer would show the wrong color. “Add blank to the designer” leaves a color like this out.</div>` : '';
          return `<div class="card"><h2 class="card-title">${esc(o.name || 'Template')}${o.isDefault ? ' <span class="muted">(default)</span>' : ''}</h2>
          ${wrong}${photo}${o.spaces.map((sp) => { const side = sideOf(sp); return `<h3>${esc(sp.name || sp.id)}</h3>${side
            ? `<p class="muted" style="margin:4px 0">What the designer shows: the blank with its color, under the art; the dashed box is where the art prints.</p>${shown(side)}`
            : '<div class="warn">Gooten gives no blank picture or no print area for this side, so the designer leaves it out.</div>'}<p class="muted">Final size: ${esc(boxText(sp.final))}</p>
          <div style="overflow-x:auto"><table style="width:100%"><thead><tr><th align="left">Layer</th><th align="left">Type</th><th align="left">Box</th><th align="left">In print</th><th align="left">Blank under art</th><th align="left">Over art</th></tr></thead><tbody>${
            sp.layers.map((l) => `<tr><td style="padding:6px"><code>${esc(l.id)}</code></td><td style="padding:6px">${esc(l.type)}</td><td style="padding:6px">${esc(boxText(l.box))}</td><td style="padding:6px">${l.print ? 'yes' : 'no'}</td><td style="padding:6px">${img(l.bg, 'Blank')}</td><td style="padding:6px">${img(l.overlay, 'Overlay')}${l.overlay && GD.isMask(l.overlay) ? '<div class="muted" style="font-size:12px">mask: left off</div>' : ''}</td></tr>`).join('')}</tbody></table></div>`; }).join('')}</div>`; }).join('')
          : '<div class="card"><p class="muted">Gooten sent no template for this SKU.</p></div>';
        return res.send(adminPage('Gooten', `${head}<p><a href="/admin/gooten">All products</a></p><h2>Template for <code>${esc(sku)}</code></h2>${body}`, 'gooten'));
      }
      if (pid && asJson) {
        if (!G.configured(env)) return res.status(503).json({ error: notSetUp });
        /* The catalog only names the product; its outage must not stop the export. */
        const p = ((await productsWithin(3000)) || []).find((x) => x.id === pid) || null;
        const raw = await api().variants(pid);
        return res.json(G.variantExport(p, G.variantRows(raw), G.variantFields(raw)));
      }
      if (pid) {
        /* The catalog only names the product: its outage must not take the
           product page (and the price card an approval lands back on) down. */
        const p = ((await productsWithin(3000)) || []).find((x) => x.id === pid) || null;
        /* The price card must never take the product page down with it. It
           needs no Gooten call, so it shows (and Withdraw works) even while
           Gooten is not set up. */
        const firm = await pricesCard(pid, req.query, { canRun: G.configured(env) }).catch((e) => {
          console.error('gooten prices card:', e.message);
          return '<div class="card" id="prices"><div class="warn">The firm prices could not be loaded. Reload the page to try again.</div></div>';
        });
        if (!G.configured(env)) return res.send(adminPage('Gooten', `${head}<div class="warn">${notSetUp}</div>${firm}`, 'gooten'));
        /* Nor may Gooten's options list: an approval lands back here, and its
           "Approved." must show even while Gooten is down. */
        const all = await api().variants(pid).then((raw) => G.variantRows(raw).filter((v) => hit(`${v.sku} ${v.options}`)), (e) => {
          console.error('gooten product options:', e.message);
          return null;
        });
        const options = all == null
          ? '<div class="warn">Gooten’s list of options for this product could not be loaded just now. Reload the page to try again; the firm prices below are the shop’s own.</div>'
          : `<p class="muted">${all.length} option${all.length === 1 ? '' : 's'}${all.length > 200 ? ', first 200 shown: search to narrow it' : ''} (<a href="/admin/gooten?product=${pid}&amp;format=json">all as data</a>). Cost is Gooten’s price to the shop, before shipping (from ${esc(p ? p.ship : '—')}).</p>
          <div style="overflow-x:auto"><table style="width:100%"><thead><tr><th align="left">SKU</th><th align="left">Options</th><th align="left" title="Gooten’s suggested retail. What it bills us is on the Firm prices card.">Gooten retail</th><th align="left">Artwork sides</th><th align="left">Template</th></tr></thead><tbody>${
            all.slice(0, 200).map((v) => `<tr><td style="padding:6px"><code>${esc(v.sku)}</code></td><td style="padding:6px">${esc(v.options)}</td><td style="padding:6px">${v.cost != null ? money(v.cost) : 'not given'}</td><td style="padding:6px">${v.images || ''}</td><td style="padding:6px">${G.SKU_RE.test(v.sku) ? `<a href="/admin/gooten?sku=${encodeURIComponent(v.sku)}">View</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
        return res.send(adminPage('Gooten', `${head}<p><a href="/admin/gooten">All products</a></p>${search}
          <div class="card"><h2 class="card-title">${esc(p ? p.name : `Product ${pid}`)}</h2>
          ${mayUse('POST', '/admin/gooten/designer') ? `<form method="post" action="/admin/gooten/designer" class="row" style="gap:8px;margin-bottom:8px" onsubmit="var b=this.querySelector('button');b.disabled=true;b.textContent='Adding… (up to a minute)'"><input type="hidden" name="product" value="${pid}"><button type="submit">Add blank to the designer</button><span class="muted">Every size and color. Hidden from the shop; opens by its link. Sizes with an approved price can be ordered there. Re-adding refreshes it.</span></form>` : ''}
          ${options}</div>${firm}`, 'gooten'));
      }
      const list = await products();
      const shown = list.filter((p) => hit(`${p.name} ${p.groups.join(' ')}`));
      const chosen = await chosenCard(req.query).catch((e) => {
        console.error('gooten chosen card:', e.message);
        return '<div class="card" id="chosen"><div class="warn">The chosen products could not be loaded. Reload the page to try again.</div></div>';
      });
      return res.send(adminPage('Gooten', `${head}${chosen}${search}<div class="card"><p class="muted">${shown.length} products. Open one for its SKUs and exact costs.</p>
        <div style="overflow-x:auto"><table style="width:100%"><thead><tr><th align="left">Product</th><th align="left">Kind</th><th align="left">Costs from</th><th align="left">Ships from</th></tr></thead><tbody>${
          shown.map((p) => `<tr><td style="padding:6px"><a href="/admin/gooten?product=${p.id}">${esc(p.name)}</a>${p.out ? ' <span class="muted">(out of stock)</span>' : ''}</td><td style="padding:6px">${esc(p.groups.join(', '))}</td><td style="padding:6px">${esc(p.cost)}</td><td style="padding:6px">${esc(p.ship)}</td></tr>`).join('')}</tbody></table></div></div>`, 'gooten'));
    } catch (e) {
      console.error('gooten page:', e.message);
      if (asJson) return res.status(500).json({ error: e instanceof G.GootenError ? e.message : 'Gooten could not be loaded.' });
      return res.status(500).send(adminPage('Gooten', `${head}<div class="warn">${e instanceof G.GootenError ? esc(e.message) : 'Gooten’s catalog could not be loaded.'} Try again in a minute.</div>`, 'gooten'));
    }
  });

  /* ── Firm prices a customer pays (gooten-prices.js) ──────────────────
     Owner, 2026-11-28: 2 x item + the dearest lower-48 standard shipping at
     cost; faster shipping adds its own difference at cost. Working them out
     asks Gooten 2 x P.PROBES.length prices per size, so it runs after the page answers; the
     owner approves each size, and nothing here puts a product on sale. */

  const pricing = new Map();   // product id -> { at, done, total, tried, priced, more, failed, notes }
  /* A run stops starting sizes after RUN_MS; one still "working" after
     STALE_MS (a database call that never returned) no longer locks its
     product. Only one product is worked out at a time, so Gooten is asked
     no more than four prices at once. */
  const RUN_MS = 20 * 60 * 1000;
  const STALE_MS = 60 * 60 * 1000;
  const running = (st) => !!st && !st.done && Date.now() - st.at < STALE_MS;
  /* The one run that may still ask Gooten or write: a newer press anywhere
     (only possible once an older run is stale) stops the older run at its
     next step, so two never send calls at once. */
  let current = null;
  const productOf = (v) => (/^\d{1,9}$/.test(String(v || '')) ? Number(v) : null);
  const pricesBack = (res, pid, ok, msg) => back(res, `/admin/gooten?product=${pid}#prices`, ok ? 'prices_ok' : 'prices_err', msg);
  const priceText = (v) => (/^\d{1,6}(\.\d{1,2})?$/.test(String(v)) ? String(v) : null);
  /* The shop's own day and time (a UTC date reads as tomorrow after 6pm). */
  const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric' });
  const DAY_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const when = (t, withTime = false) => { const d = new Date(t); return Number.isNaN(d.getTime()) ? 'unknown' : (withTime ? DAY_TIME : DAY).format(d); };
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

  async function workOutPrices(pid, state) {
    /* A run that a newer press has replaced (it hung past STALE_MS) stops at
       its next step, so two runs never write the same product's rows. */
    const live = () => pricing.get(pid) === state && current === state;
    const list = await productsWithin(4000);
    const p = (list || []).find((x) => x.id === pid);
    const g = api();
    const variants = G.variantRows(await g.variants(pid));
    const { total, picked: groups } = GD.pickSkus(variants, Infinity);
    if (!groups.length) {
      state.failed.push('Gooten lists no sizes for this product, so there is nothing to price.');
      state.completed = true;
      return;
    }
    const listed = variants.map((v) => v.sku);
    /* What is stored already. The sizes never priced, then those checked
       longest ago, go first, so pressing again works through every size even
       past PRICE_MAX or after Gooten reorders its list; and a tie, a colour
       with no catalog cost, or a faster answer that was not clear is settled
       against what the size is stored under. */
    const { rows: had } = await pool.query(`SELECT sku, checked_at, ship_fast, fast_adds, fast_checked_at, ship_over, over_adds, over_checked_at, approved_price, notes,
      std_days, fast_days, over_days, make_days FROM gooten_prices WHERE product_id = $1`, [pid]);
    const stored = new Map(had.map((r) => [r.sku, r]));
    const age = (grp) => {
      const t = (grp.costs || []).map((c) => stored.get(c.sku)).filter(Boolean).map((r) => new Date(r.checked_at).getTime()).filter(Number.isFinite);
      return t.length ? Math.min(...t) : -Infinity;
    };
    const picked = groups.map((grp, i) => ({ grp, i, at: age(grp) })).sort((a, b) => (a.at - b.at) || (a.i - b.i)).slice(0, PRICE_MAX).map((x) => x.grp);
    Object.assign(state, { total: picked.length, all: total, more: total > picked.length });
    /* One price per size, so it is worked out from that size's dearest colour. */
    const picks = picked.map((grp) => {
      const mine = (grp.costs || []).map((c) => c.sku).filter((s) => stored.has(s));
      return { grp, mine, pick: P.dearestSku(grp, mine) };
    });
    const looksOf = (grp, sku) => (((grp.costs || []).find((c) => c.sku === sku) || {}).looks || []).map(([n, v]) => `${n}: ${v}`).join(', ');
    for (const [i, { grp, mine, pick }] of picks.entries()) {
      if (!live()) return;
      if (Date.now() - state.at > RUN_MS) {
        state.failed.push(`Stopped after ${RUN_MS / 60000} minutes: ${picks.length - i} size${picks.length - i === 1 ? ' was' : 's were'} not checked. Press again to finish.`);
        break;
      }
      /* The pause between Gooten batches also falls between sizes. */
      if (i && pricePauseMs) await new Promise((r) => setTimeout(r, pricePauseMs));
      let wrote = false;
      let sku = pick.sku;   // the SKU being asked about, then the one the size is priced from
      try {
        /* The approve button posts the SKU back and only takes one SKU_RE
           accepts, so a size priced from any other could never be approved. */
        if (!G.SKU_RE.test(pick.sku)) throw new G.GootenError('its SKU has characters the shop cannot take, so it cannot be priced here.', 'refused');
        /* Which colour the size is priced from. The catalog's dearest (the
           pick) covers every colour the catalog gives a cost. One it gives no
           cost could be dearer, so each is asked its item cost directly (one
           call: P.itemCost), the ones the size is stored under first, up to
           NOCOST_MAX; when no colour has a catalog cost, the pick (the stored
           colour, else the catalog's own) is one of them. Costs are compared
           only from the same source: once any of them answers, the pick is
           asked its own too (the catalog and the price call can differ). The
           dearest wins; a tie keeps a stored colour, then the pick, then the
           lowest SKU, never Gooten's list order. A gap in Gooten's catalog
           never moves an approval to a cheaper colour. A size whose one colour
           has no catalog cost has nothing to compare, so it is not asked.
           Asked its item cost, a colour Gooten says in its own words cannot be
           had (out of stock, discontinued) is priced around; a stored one
           giving no clear answer fails the size, so its row and approval stay;
           any other is flagged on the row. A bug, or a replaced run, fails
           the size. */
        const catalogCost = (s) => {
          const c = (grp.costs || []).find((x) => x.sku === s);
          return c && typeof c.cost === 'number' && c.cost > 0 ? c.cost : null;
        };
        const pickListed = catalogCost(pick.sku);
        const alone = pickListed == null && pick.noCost.length <= 1;
        const rank = (s) => (mine.includes(s) ? 0 : 2) + (s === pick.sku ? 0 : 1);
        const order = (a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
        const asked = alone ? [] : pick.noCost.filter((s) => G.SKU_RE.test(s)).sort(order).slice(0, NOCOST_MAX);
        const cost = new Map(alone ? [[pick.sku, 0]] : []);   // item cost of each colour still in the running, all from one source
        /* Gooten's suggested retail of each colour asked: the catalog's
           figures are retail, so only these compare with them (below). */
        const retailOf = new Map();
        const refusedExtra = [], unclear = [], dearerFailed = [];
        let pickByCatalog = null, byRetail = false;
        const ask = async (s) => {
          sku = s;
          if (pricePauseMs) await new Promise((r) => setTimeout(r, pricePauseMs));
          const r = await P.itemPrices(g, s, { stopped: () => !live() });
          retailOf.set(s, r.retail);
          return r.item;
        };
        for (const s of asked) {
          try {
            cost.set(s, await ask(s));
          } catch (e) {
            if (!live() || !(e instanceof G.GootenError)) throw e;
            if (e.gone) refusedExtra.push(`${s} (${e.message})`);
            else if (mine.includes(s)) throw e;
            else unclear.push(s);
          }
        }
        if (pickListed != null && !cost.size) cost.set(pick.sku, pickListed);   // nothing to compare it with
        else if (pickListed != null) {
          try {
            cost.set(pick.sku, await ask(pick.sku));
          } catch (e) {
            if (!live() || !(e instanceof G.GootenError)) throw e;
            /* Compared by its catalog cost instead, and said on the row; its
               full quote below settles it if it is chosen. The catalog gives
               Gooten's retail, not what it bills us, so every colour is then
               ranked by its retail (asked above), the same source. A colour
               whose answer gave no retail cannot be ranked against it: the
               size fails (its row and approval stay), never ranked on a mix
               of retail and cost, which would favour the pick (code review). */
            const sameSource = [...cost.keys()].every((s) => typeof retailOf.get(s) === 'number');
            if (!sameSource) {
              throw new G.GootenError(`Gooten would not give ${pick.sku}’s item cost directly (${e.message}), and ${
                [...cost.keys()].filter((s) => typeof retailOf.get(s) !== 'number').slice(0, 3).join(', ')} came back without a retail figure to compare it with. Press again later.`,
              'refused');
            }
            for (const s of [...cost.keys()]) cost.set(s, retailOf.get(s));
            byRetail = true;
            cost.set(pick.sku, pickListed);
            pickByCatalog = e.message;
          }
        }
        const choose = () => {
          let best = null;
          for (const [s, c] of cost) if (best == null || c > cost.get(best) || (c === cost.get(best) && order(s, best) < 0)) best = s;
          return best;
        };
        /* The chosen colour priced to every address. It answered its item
           cost a moment ago, so Gooten refusing it now, at some address, is no
           proof it cannot be had: a stored one fails the size (its row and
           approval stay), and one never stored gives way to the next dearest,
           flagged on the row. No answer at all (a throttle, a server error, a
           timeout) fails the size: the next colour would meet the same fault.
           The pick, with its catalog cost, and the last colour left always
           price the size or fail it, so it ends there; a failure then names
           the dearer colours already tried. */
        let q = null;
        while (!q) {
          sku = choose();
          if (sku == null) {
            sku = pick.sku;
            const why = [...refusedExtra, ...unclear.map((s) => `${s}: no clear answer`)].slice(0, 3).join('; ');
            throw new G.GootenError(`Gooten priced none of this size’s colors${why ? ` (${why})` : ''}.`, 'refused');
          }
          try {
            q = await P.quoteSku(g, sku, { pauseMs: pricePauseMs, stopped: () => !live() });
          } catch (e) {
            if (!live() || !(e instanceof G.GootenError)) throw e;
            if (!P.saidNo(e) || catalogCost(sku) != null || mine.includes(sku) || cost.size === 1) {
              if (!dearerFailed.length) throw e;
              throw new G.GootenError(`${e.message} (dearer colors tried first: ${dearerFailed.slice(0, 3).map((x) => `${x.sku}: ${x.why}`).join('; ')}${
                dearerFailed.length > 3 ? `; ${dearerFailed.length - 3} more` : ''})`,
                e.kind, e.status, e.said);
            }
            dearerFailed.push({ sku, why: e.message, cost: cost.get(sku) });
            cost.delete(sku);
          }
        }
        const f = P.firmPrice(q);
        if (!f) throw new G.GootenError('Gooten’s figures could not make a safe price.', 'refused');
        /* Gooten's delivery days for the priced colour, at the dearest
           address: they decide whether faster shipping is an upgrade the
           designer may offer, and the date it tells a customer. No answer
           prices the size anyway (P.shipDaysFor), and says so below. */
        if (pricePauseMs) await new Promise((r) => setTimeout(r, pricePauseMs));
        const days = await P.shipDaysFor(g, sku, { probe: P.PROBES.find((x) => `${x.city}, ${x.state}` === q.dearest) || P.PROBES[0], stopped: () => !live() });
        /* Faster shipping Gooten did not clearly price or refuse (it priced
           some addresses only, or its no did not name the speed) never wipes a
           faster price already stored: the size's standard figures are still
           written, so a higher cost always reaches the row and its approval
           shows as changed, and the stored faster figures stay, flagged. */
        /* The size's own stored faster figures, from whichever of its colours
           holds them: the size may have just moved to another colour. The
           same for overnight, on its own. */
        const prevOf = (col) => [sku, ...mine].map((s) => stored.get(s)).find((r) => r && r[col] != null) || null;
        const prev = prevOf('fast_adds');
        const keepFast = q.fast == null && q.fastUnsure && !!prev;
        /* When the kept figures were really read, however many checks kept them since. */
        const fastAt = keepFast ? (prev.fast_checked_at || prev.checked_at) : null;
        const prevOver = prevOf('over_adds');
        const keepOver = q.over == null && q.overUnsure && !!prevOver;
        const overAt = keepOver ? (prevOver.over_checked_at || prevOver.checked_at) : null;
        /* What the owner must know before approving, kept on the row. */
        const listedCost = catalogCost(sku);
        /* Colours with no cost that were not asked (past NOCOST_MAX), gave no
           clear answer, or answered but could not be priced in full: they may
           be dearer, so the row says so and their rows are kept. */
        const unasked = pick.noCost.filter((s) => s !== sku && !asked.includes(s));
        const unpriced = [...unasked, ...unclear, ...dearerFailed.map((x) => x.sku)];
        /* Colours the size's colour tied with, by the same source. */
        const ties = [...cost.keys()].filter((s) => s !== sku && cost.get(s) === cost.get(sku));
        const them = (list) => (list.length === 1 ? 'it' : 'them');
        const few = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? '…' : ''}`;
        const prevOwn = stored.get(sku);
        /* No days from Gooten this time (shipDaysFor swallows a hiccup): the
           ones this colour last read are kept and said on the row, so one bad
           answer never takes faster shipping or the dates off the designer. */
        const keptDays = !days && prevOwn && (prevOwn.std_days != null || prevOwn.fast_days != null || prevOwn.over_days != null || prevOwn.make_days != null)
          ? { std: prevOwn.std_days, fast: prevOwn.fast_days, over: prevOwn.over_days, make: prevOwn.make_days } : null;
        const useDays = days || keptDays;
        const fastAdds = keepFast ? prev.fast_adds : f.fastAdds, overAdds = keepOver ? prevOver.over_adds : f.overAdds;
        /* Overnight is weighed against expedited only while expedited is sold
           (forSale): one that beats standard but not expedited is told apart. */
        const dayRow = useDays ? { std_days: useDays.std, fast_days: useDays.fast, over_days: useDays.over } : null;
        const fastCan = !!dayRow && fastAdds != null && P.fasterProven(dayRow);
        const looks = looksOf(grp, sku);
        /* Options other than colour (decoration technique, underbase) that the
           one price also covers: the cheaper ones pay the dearest's price. */
        const beyond = pick.differs.filter((n) => !/colou?r/i.test(n));
        const notes = [
          q.itemVaries && 'Gooten’s item cost was not the same for every address; the highest was used.',
          pick.varies && (beyond.length
            ? `Check: this size’s ${pick.differs.join(' and ')} options cost Gooten different amounts, and one price covers the dearest${looks ? ` (${looks})` : ''}: a cheaper ${beyond.join(' or ')} pays the same.`
            : `The colors cost Gooten different amounts; this is the dearest${looks ? ` (${looks})` : ''}.`),
          listedCost == null && !alone && `Priced from ${sku}: Gooten’s catalog gives it no cost, and asked directly it ${
            pickListed != null && ties.includes(pick.sku) ? `costs the same as ${pick.sku}, the dearest listed, so the size stays on it`
              : ties.length ? `costs the most, the same as ${few(ties)}` : 'costs the most'}.`,
          pickByCatalog && `Check: Gooten would not give ${pick.sku}’s item cost directly (${pickByCatalog}), so it was compared with the colors its catalog gives no cost by its catalog cost, ${money(pickListed)}.`,
          unasked.length && `Check: Gooten lists no cost for some colors (${few(unasked)}), more than the ${NOCOST_MAX} asked directly, so this price may not cover ${them(unasked)}.`,
          unclear.length && `Check: Gooten lists no cost for ${few(unclear)} and gave no clear answer when asked, so this price may not cover ${them(unclear)}.`,
          /* Compared with this colour's catalog cost when Gooten would not give its item cost directly. */
          ...dearerFailed.map((x) => `Check: Gooten could not price ${x.sku} to every address (${x.why}); asked directly ${byRetail ? 'its suggested retail is' : 'it costs'} ${money(x.cost)}, at least ${
            pickByCatalog && sku === pick.sku ? `this color’s catalog cost` : 'as much as this color'}, so this price may not cover it. Press again later.`),
          refusedExtra.length && `Check: Gooten says it cannot supply ${refusedExtra.join('; ')}, a color its catalog gives no cost, so this price is from the other colors.`,
          q.skipped.length && `Check: Gooten would not price shipping to ${q.skipped.join('; ')}, so this price leaves ${q.skipped.length === 1 ? 'that town' : 'those towns'} out. A customer there may not be shippable.`,
          /* Both retail: the catalog never gives what Gooten bills us. */
          listedCost != null && q.retail != null && Math.abs(listedCost - q.retail) >= 0.005
            && `Check: Gooten’s catalog lists ${money(listedCost)} for this color but its price answer says ${money(q.retail)} (both Gooten’s suggested retail), so the dearest color may be another one.`,
          pick.left.length && `${pick.left.length} color${pick.left.length === 1 ? ' has a SKU' : 's have SKUs'} the shop cannot take (${pick.left.slice(0, 3).join(', ')}${pick.left.length > 3 ? '…' : ''}), so ${pick.left.length === 1 ? 'it was' : 'they were'} left out; ${pick.left.length === 1 ? 'it' : 'they'} cannot be ordered here either.`,
          keepFast && `Check: faster shipping was not checked again (Gooten gave no clear answer for some addresses), so its figures are from the check on ${when(fastAt)}${prev.sku !== sku ? ` of ${prev.sku}` : ''}. Press again later.`,
          q.fastOff.length && `Faster shipping is not sold to ${q.fastOff.join(', ')}, so a customer there can have standard only.`,
          !keepFast && q.fast == null && q.fastFirmNo && q.fastMixed && 'Gooten says it does not sell faster shipping to every address, so none is offered.',
          !keepFast && q.fast == null && q.fastUnsure && 'Gooten gave no clear faster answer for some addresses, so none is offered for now.',
          !useDays && 'Check: Gooten gave no delivery days, so the designer offers standard shipping only and shows its own delivery estimate. Press again later.',
          keptDays && 'Check: Gooten gave no delivery days this time, so the ones read before are kept. Press again later.',
          useDays && fastAdds != null && !P.fasterProven(dayRow)
            && `Gooten does not say its faster shipping arrives sooner (${useDays.fast == null ? 'no expedited days given' : `${useDays.fast} business days, standard ${useDays.std == null ? 'not given' : useDays.std}`}), so the designer offers standard only.`,
          keepOver && `Check: overnight shipping was not checked again (Gooten gave no clear answer for some addresses), so its figures are from the check on ${when(overAt)}${prevOver.sku !== sku ? ` of ${prevOver.sku}` : ''}. Press again later.`,
          q.overOff.length && `Overnight shipping is not sold to ${q.overOff.join(', ')}, so a customer there cannot have it.`,
          !keepOver && q.over == null && q.overFirmNo && q.overMixed && 'Gooten says it does not sell overnight shipping to every address, so none is offered.',
          !keepOver && q.over == null && q.overUnsure && 'Gooten gave no clear overnight answer for some addresses, so none is offered for now.',
          useDays && overAdds != null && !P.overProven(dayRow, false)
            && `Gooten does not say its overnight shipping arrives sooner than standard (${useDays.over == null ? 'no overnight days given'
              : `${useDays.over} business days, standard ${useDays.std == null ? 'not given' : useDays.std}`}), so the designer does not offer it.`,
          useDays && overAdds != null && fastCan && P.overProven(dayRow, false) && !P.overProven(dayRow, true)
            && `Gooten’s overnight shipping (${useDays.over} business days) is not sooner than expedited (${useDays.fast}), so the designer offers it only while expedited is not offered.`,
          fastAdds != null && overAdds != null && Number(overAdds) < Number(fastAdds)
            && `Check: Gooten charges less for overnight shipping (+${money(overAdds)}) than for expedited (+${money(fastAdds)}), so where overnight arrives sooner the designer offers overnight and not expedited.`,
          /* An approval a run removed stays said on the size until it is
             approved again, from whichever of its rows holds the line: the size
             may have moved colour again since. */
          ...(prevOwn && prevOwn.approved_price != null ? []
            : mine.flatMap((m) => String((stored.get(m) || {}).notes || '').split('\n').filter((x) => x.startsWith(REMOVED)))),
        ].filter(Boolean).filter((x, j, all) => all.indexOf(x) === j).join('\n');
        if (!live()) return;
        /* A catalog outage (p unknown) keeps the stored product name. The
           fallback name is its own parameter: $1 is an INT column, and a
           parameter Postgres must read as two types refuses the whole query. */
        await pool.query(
          `INSERT INTO gooten_prices (product_id, sku, product_name, label, item_cost, ship_std, ship_fast, price, fast_adds, dearest, notes, checked_at,
             fast_checked_at, size_key, std_days, fast_days, make_days, ship_over, over_adds, over_checked_at, over_days)
           VALUES ($1, $2, COALESCE($3::text, $12::text), $4, $5, $6, $7, $8, $9, $10, $11, NOW(), COALESCE($13::timestamptz, NOW()), $14::text,
             $15::int, $16::int, $17::int, $18::numeric, $19::numeric, COALESCE($20::timestamptz, NOW()), $21::int)
           ON CONFLICT (product_id, sku) DO UPDATE SET product_name = COALESCE($3::text, gooten_prices.product_name), label = EXCLUDED.label,
             item_cost = EXCLUDED.item_cost, ship_std = EXCLUDED.ship_std, ship_fast = EXCLUDED.ship_fast, price = EXCLUDED.price,
             fast_adds = EXCLUDED.fast_adds, dearest = EXCLUDED.dearest, notes = EXCLUDED.notes, checked_at = NOW(),
             fast_checked_at = EXCLUDED.fast_checked_at, size_key = EXCLUDED.size_key, missing_since = NULL,
             std_days = EXCLUDED.std_days, fast_days = EXCLUDED.fast_days, make_days = EXCLUDED.make_days,
             ship_over = EXCLUDED.ship_over, over_adds = EXCLUDED.over_adds, over_checked_at = EXCLUDED.over_checked_at, over_days = EXCLUDED.over_days`,
          [pid, sku, p ? p.name : null, grp.label, q.item, q.std, keepFast ? prev.ship_fast : q.fast, f.price, fastAdds,
            q.dearest, notes, `Gooten product ${pid}`, fastAt, grp.key || '', useDays ? useDays.std : null, useDays ? useDays.fast : null, useDays ? useDays.make : null,
            keepOver ? prevOver.ship_over : q.over, overAdds, overAt, useDays && useDays.over != null ? useDays.over : null]);
        wrote = true;
        state.priced++;
        /* The size now has its new price, so a row for another of its
           colours is a second price for the same size: removed here, whatever
           the other sizes do, once the new row is written. Not a colour with no
           catalog cost that was not asked about: it could be the dearest. A
           colour Gooten stopped listing is left to the two-check clean-up
           below: this one answer may simply have left it out. */
        const others = (grp.costs || []).map((c) => c.sku).filter((s) => s && s !== sku && !unpriced.includes(s));
        if (others.length && live()) {
          const { rows: gone } = await pool.query(
            'DELETE FROM gooten_prices WHERE product_id = $1 AND sku <> $2 AND sku = ANY($3::text[]) RETURNING sku, approved_price',
            [pid, sku, others]);
          if (gone.length) state.notes.push(`${grp.label}: now priced from ${sku}; the older price from ${gone.map((r) => r.sku).join(', ')} was removed${
            gone.some((r) => r.approved_price != null) ? ' with its approval, so approve the new one' : ''}.`);
          /* Kept on the new row too: the run's own messages do not survive a restart. */
          const lost = gone.filter((r) => r.approved_price != null);
          if (lost.length) await addNote(pid, 'sku', sku, `${REMOVED}${lost.map((r) => `${money(Number(r.approved_price))} for ${r.sku}`).join(', ')}, when this size moved to ${sku}. Approve this price if it is right.`);
        }
      } catch (e) {
        if (!live()) return;   // replaced by a newer press: the POST's finally says so
        if (!(e instanceof G.GootenError)) console.error(`gooten prices ${pid} ${sku}:`, e.message);
        state.failed.push(wrote
          ? `${grp.label} (${sku}): priced, but its older color price could not be removed. Press again to tidy it.`
          : `${grp.label} (${sku}): ${e instanceof G.GootenError ? e.message : 'could not be priced'}`);
      } finally {
        state.tried++;
      }
    }
    if (!live()) return;
    /* Rows for SKUs Gooten's whole options list (fetched in full above, never
       empty here) does not have, never just the sizes priced, so sizes past
       PRICE_MAX keep theirs. One answer may leave a SKU out (out of stock, a
       catalog glitch), so the first check only marks the row (the card says so
       on it), and it is removed when a check at least MISSING_MS later still
       leaves it out. A size that failed to price does not shorten the list, so
       it does not hold this back. A run a newer press replaced stops before
       each step; what a removal it made must say is always said. */
    await pool.query('UPDATE gooten_prices SET missing_since = NULL WHERE product_id = $1 AND missing_since IS NOT NULL AND sku = ANY($2::text[])', [pid, listed]);
    if (!live()) return;
    const { rows: gone } = await pool.query(`DELETE FROM gooten_prices WHERE product_id = $1 AND NOT (sku = ANY($2::text[]))
      AND missing_since IS NOT NULL AND missing_since < $3::timestamptz RETURNING sku, label, size_key, approved_price`,
    [pid, listed, new Date(state.at - MISSING_MS)]);
    if (gone.length) {
      const n = gone.length, was = gone.filter((r) => r.approved_price != null);
      state.notes.push(`${n} older price${n === 1 ? ' was' : 's were'} removed: Gooten no longer lists ${n === 1 ? 'that SKU' : 'those SKUs'} for this product${
        was.length ? `. ${n === 1 ? 'It had' : `${was.length} of them had`} been approved (${was.map((r) => `${r.label}, ${r.sku}`).join('; ')}): that approval is gone, so approve the size’s new price if the table shows one` : ''}.`);
      /* And on the size's remaining row, if it has one, found by its size key
         (every row this code writes has one; a label can be shared, cut to 80
         characters), so a restart keeps it. */
      for (const r of was.filter((x) => x.size_key)) {
        await addNote(pid, 'size_key', r.size_key, `${REMOVED}${money(Number(r.approved_price))} for ${r.sku}, which Gooten no longer lists. Approve this price if it is right.`);
      }
    }
    if (!live()) return;
    const { rows: marked } = await pool.query(`UPDATE gooten_prices SET missing_since = NOW() WHERE product_id = $1 AND NOT (sku = ANY($2::text[]))
      AND missing_since IS NULL RETURNING sku, label`, [pid, listed]);
    if (marked.length) {
      state.notes.push(`${marked.length} price${marked.length === 1 ? ' is' : 's are'} for a SKU Gooten’s list left out this time (${marked.map((r) => `${r.label}, ${r.sku}`).join('; ')}): kept for now, and removed if a check an hour or more from now still leaves ${marked.length === 1 ? 'it' : 'them'} out.`);
    }
    /* Every step ran: never reported as stopped by a newer press, even if
       one landed while the last of them was being written. */
    state.completed = true;
  }

  /* Lines a run adds to a row when it removed an approval; carried on the
     size's row by later checks until the size is approved again. */
  const REMOVED = 'Check: an approval was removed: ';
  /* How long a SKU must stay out of Gooten's list before its row is removed. */
  const MISSING_MS = 60 * 60 * 1000;
  /* One more line on a row's notes, found by its SKU or size key: one fixed
     query each, chosen by the code, never by a request. */
  const NOTE_SQL = new Map([
    ['sku', "UPDATE gooten_prices SET notes = CONCAT_WS(E'\\n', NULLIF(notes, ''), $3::text) WHERE product_id = $1 AND sku = $2::text"],
    ['size_key', "UPDATE gooten_prices SET notes = CONCAT_WS(E'\\n', NULLIF(notes, ''), $3::text) WHERE product_id = $1 AND size_key = $2::text"],
  ]);
  /* A row's notes without its removed-approval lines (those starting with
     parameter $n, passed REMOVED), the rest kept in order; notes without one
     are left exactly as they are. n is the code's own. */
  const withoutRemoved = (n) => `CASE WHEN strpos(notes, $${n}::text) > 0
             THEN array_to_string(ARRAY(SELECT t.l FROM unnest(string_to_array(notes, E'\\n')) WITH ORDINALITY AS t(l, n)
             WHERE left(t.l, length($${n}::text)) <> $${n}::text ORDER BY t.n), E'\\n') ELSE notes END`;
  /** Only a note: a failure is logged and never fails the run. */
  async function addNote(pid, by, value, line) {
    await pool.query(NOTE_SQL.get(by), [pid, value, line]).catch((e) => console.error(`gooten prices ${pid} note:`, e.message));
  }

  /** canRun: Gooten is set up, so a check can be started (without it the
   *  button could only ever be refused; Approve and Withdraw still work). */
  async function pricesCard(pid, query = {}, { canRun = true } = {}) {
    if (!mayUse('POST', '/admin/gooten/prices')) return '';
    const { rows } = await pool.query('SELECT * FROM gooten_prices WHERE product_id = $1 ORDER BY label, sku', [pid]);
    const st = pricing.get(pid);
    const busy = running(st);
    /* "Started" is not a message: the busy line says it while the run lasts,
       and a reload after it ends must not still say "working out". */
    const said = query.prices_ok ? `<div class="ok">${esc(String(query.prices_ok).slice(0, 300))}</div>`
      : query.prices_err ? `<div class="warn">${esc(String(query.prices_err).slice(0, 300))}</div>` : '';
    const hung = st && !st.done && !busy
      ? `<div class="warn">The check started ${esc(when(st.at, true))} never finished. Press the button to start a new one.</div>` : '';
    const run = st && st.done ? `<p class="muted" style="font-size:13px;margin-bottom:4px">Last check: ${esc(when(st.at, true))}.</p>
      ${st.failed.length ? `<div class="warn">Not priced:<ul>${st.failed.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${st.notes.map((x) => `<div class="muted">${esc(x)}</div>`).join('')}
      ${st.more ? `<div class="muted">${st.tried} of ${st.all} sizes were checked this time (those never checked, then those checked longest ago, go first). Press again to check the rest.</div>` : ''}` : '';
    /* A run's rows are all written within RUN_MS of each other, so a row far
       older than the newest one was missed by a later run: it stopped
       part-way, could not price that size, or the server restarted mid-run
       (which also loses the run's own messages above). */
    const at = (r) => new Date(r.checked_at).getTime();
    const newest = Math.max(...rows.map(at).filter(Number.isFinite));
    const behind = busy ? 0 : rows.filter((r) => newest - at(r) > STALE_MS).length;
    /* Past PRICE_MAX sizes, each press checks only some, so older rows are
       expected there: not blamed on a failure that did not happen. */
    const rotates = rows.length > PRICE_MAX || !!(st && st.more);
    const lagging = !behind ? '' : rotates
      ? `<div class="warn">${behind} size${behind === 1 ? ' was' : 's were'} last checked well before the others: this product has more sizes than one press checks (${PRICE_MAX}), so ${
        behind === 1 ? 'its price' : 'their prices'} may be out of date. Press the button again: the sizes checked longest ago go first.</div>`
      : `<div class="warn">${behind} size${behind === 1 ? ' was' : 's were'} last checked well before the others (a check stopped part-way or could not price ${behind === 1 ? 'it' : 'them'}), so ${
        behind === 1 ? 'its price' : 'their prices'} may be out of date. See the date on each row, and press the button again: the sizes checked longest ago go first.</div>`;
    const approve = (r, label) => `<form method="post" action="/admin/gooten/prices/approve" style="display:inline"
        onsubmit="this.querySelector('button').disabled=true"><input type="hidden" name="product" value="${pid}">
        <input type="hidden" name="sku" value="${esc(r.sku)}"><input type="hidden" name="price" value="${esc(String(r.price))}">
        <input type="hidden" name="fast" value="${r.fast_adds == null ? '' : esc(String(r.fast_adds))}">
        <input type="hidden" name="over" value="${r.over_adds == null ? '' : esc(String(r.over_adds))}">
        ${label === 'Withdraw' ? '<input type="hidden" name="withdraw" value="1">' : ''}
        <button type="submit"${label === 'Withdraw' ? ' class="btn-ghost"' : ''}>${label}</button></form>`;
    const m = (v) => money(Number(v));   // NUMERIC columns arrive as text
    const onSale = P.saleSizes(rows.map((r) => ({ ...r, product_id: pid })))[String(pid)] || {};
    /* Faster figures kept from an earlier check (its standard figure has moved
       since) no longer subtract to the upcharge, so they are not shown as if they did. */
    const addMath = (ship, adds, r) => (ship != null && Math.abs(Number(ship) - Number(r.ship_std) - Number(adds)) < 0.011
      ? `${m(ship)} − ${m(r.ship_std)}` : 'from an earlier check');
    const addCell = (ship, adds, r) => (adds == null ? '<span class="muted">none</span>'
      : `+${m(adds)}<div class="muted" style="font-size:12px">${addMath(ship, adds, r)}</div>`);
    /* What changed since the approval, in the owner's words (gooten-prices.js changes). */
    const why = (r) => {
      const c = P.changes(r), out = [];
      if (c.price) out.push(`the price now needs ${m(r.price)} (approved ${m(r.approved_price)})`);
      if (c.fast === 'risen') out.push(`faster shipping now needs +${m(r.fast_adds)} (approved +${m(r.approved_fast)})`);
      if (c.fast === 'new') out.push(`Gooten now offers faster shipping, +${m(r.fast_adds)}, which was not approved`);
      if (c.fast === 'gone') out.push(`Gooten no longer offers faster shipping to every address (approved +${m(r.approved_fast)})`);
      if (c.over === 'risen') out.push(`overnight shipping now needs +${m(r.over_adds)} (approved +${m(r.approved_over)})`);
      if (c.over === 'new') out.push(`Gooten now offers overnight shipping, +${m(r.over_adds)}, which was not approved`);
      if (c.over === 'gone') out.push(`Gooten no longer offers overnight shipping to every address (approved +${m(r.approved_over)})`);
      /* Approving takes the price shown, so a lower one is said out loud. */
      if (!c.price && Number(r.price) < Number(r.approved_price)) out.push(`approving also lowers the price to ${m(r.price)} (approved ${m(r.approved_price)})`);
      return out.join('; ');
    };
    const line = (r) => {
      const s = P.standing(r);
      const status = s === 'ok'
        ? `<b>Approved ${m(r.approved_price)}</b>${r.approved_fast != null || r.approved_over != null ? ` <span class="muted">(${[
          r.approved_fast != null && `faster +${m(r.approved_fast)}`, r.approved_over != null && `overnight +${m(r.approved_over)}`].filter(Boolean).join(', ')})</span>` : ''} ${approve(r, 'Withdraw')}`
        : s === 'changed'
          ? `<div class="warn">Changed since you approved it: ${why(r)}.</div>${approve(r, 'Approve the new price')} ${approve(r, 'Withdraw')}`
          : `<span class="muted">Not approved</span> ${approve(r, 'Approve')}`;
      const notes = String(r.notes || '').split('\n').filter(Boolean).map((x) => (/^Check: /.test(x)
        ? `<div class="warn" style="font-size:12px;margin-top:4px">${esc(x)}</div>` : `<div class="muted" style="font-size:12px">${esc(x)}</div>`)).join('');
      /* Marked by the two-check clean-up (workOutPrices): said on the row itself. */
      const missing = r.missing_since ? `<div class="warn" style="font-size:12px;margin-top:4px">Gooten’s list left this SKU out on ${esc(when(r.missing_since))}. It is removed if a check an hour or more after that still leaves it out.</div>` : '';
      /* Gooten's delivery days, and what the designer sells right now (P.forSale). */
      const d = (v) => (v == null ? 'not given' : `up to ${Number(v)} business day${Number(v) === 1 ? '' : 's'}`);
      const days = r.std_days == null && r.fast_days == null && r.over_days == null && r.make_days == null
        ? '<div class="muted" style="font-size:12px">Delivery days: Gooten gave none.</div>'
        : `<div class="muted" style="font-size:12px">Made in ${d(r.make_days)}; standard shipping ${d(r.std_days)}; faster ${d(r.fast_days)}; overnight ${d(r.over_days)}.</div>`;
      /* By size, as /api/pricing-rules publishes it (P.saleSizes): one color
         that may not sell stops its whole size. */
      const sale = r.size_key ? onSale[r.size_key] : null;
      const stop = r.missing_since ? ': Gooten’s last list left this SKU out'
        : !r.size_key ? ': it was priced before sizes were told apart; check the prices again'
          : P.forSale(r) ? ': another color of this size needs its price approved first' : ': approve the new price to sell it again';
      const selling = r.approved_price == null ? ''
        : !sale ? `<div class="warn" style="font-size:12px;margin-top:4px">Not on sale in the designer${stop}.</div>`
        : `<div class="muted" style="font-size:12px">On sale in the designer at ${m(sale.price)}${sale.fast != null ? `, faster +${m(sale.fast)}`
          : r.approved_fast != null ? '; faster shipping not offered (Gooten’s days do not show it arrives sooner, or its cost rose)' : ''}${
          sale.over != null ? `, overnight +${m(sale.over)}`
          : r.approved_over != null ? '; overnight not offered (Gooten’s days do not show it arrives sooner than the speed below it, or its cost rose)' : ''}.</div>`;
      return `<tr><td style="padding:6px">${esc(r.label)}<div class="muted" style="font-size:12px"><code>${esc(r.sku)}</code> · checked ${esc(when(r.checked_at))}</div>${days}${missing}${notes}${selling}</td>
        <td style="padding:6px;white-space:nowrap">2 × ${m(r.item_cost)} + ${m(r.ship_std)} = <b>${m(r.price)}</b>
          <div class="muted" style="font-size:12px">shipping to ${esc(r.dearest || 'the dearest address')}</div></td>
        <td style="padding:6px;white-space:nowrap">${addCell(r.ship_fast, r.fast_adds, r)}</td>
        <td style="padding:6px;white-space:nowrap">${addCell(r.ship_over, r.over_adds, r)}</td>
        <td style="padding:6px">${status}</td></tr>`;
    };
    return `<div class="card" id="prices"><h2 class="card-title">Firm prices for customers</h2>${said}
      <p class="muted">Price = 2 × Gooten’s item cost + Gooten’s standard shipping at cost, to the dearest of ${P.PROBES.length} addresses across the lower 48.
        Faster (Gooten’s expedited) and overnight shipping each add Gooten’s difference, at cost, and show only when Gooten charges more for them; customers are offered each only where Gooten’s delivery days show it arrives sooner than the speed below it. The prices cover the lower 48 only (Alaska, Hawaii and Puerto Rico customers contact the shop).
        An approved size goes on sale in the designer within about 10 minutes, in every color, once the product has been added there with its colors (the “Add blank to the designer” button; press it again for a product added before colors could be picked).</p>
      ${hung}${busy ? `<div class="muted">Working out the sizes${st.total ? `: ${st.tried} of ${st.total} done` : ''}… reload in a minute.</div>`
        : !canRun ? '<p class="muted">Gooten is not set up on the server, so prices cannot be checked now. Approving and withdrawing still work.</p>'
        : `<form method="post" action="/admin/gooten/prices" style="margin:8px 0" onsubmit="var b=this.querySelector('button');b.disabled=true;b.textContent='Starting…'">
            <input type="hidden" name="product" value="${pid}"><button type="submit">${rows.length ? 'Check the prices again' : 'Work out firm prices'}</button></form>`}
      ${run}${lagging}
      ${rows.length ? `<div style="overflow-x:auto"><table style="width:100%"><thead><tr><th align="left">Size</th><th align="left">Price (all in)</th><th align="left">Faster shipping</th><th align="left">Overnight</th><th align="left">Approval</th></tr></thead>
        <tbody>${rows.map(line).join('')}</tbody></table></div>` : (busy ? '' : '<p class="muted">No prices worked out yet.</p>')}</div>`;
  }

  app.post('/admin/gooten/prices', requireAdmin, async (req, res) => {
    const pid = productOf((req.body || {}).product);
    if (!pid) return res.redirect('/admin/gooten');
    if (!G.configured(env)) return pricesBack(res, pid, false, 'Gooten is not set up on the server.');
    if (running(pricing.get(pid))) return pricesBack(res, pid, false, 'These prices are already being worked out.');
    if ([...pricing.values()].some(running)) {
      return pricesBack(res, pid, false, 'Another product’s prices are being worked out. Try again when it finishes: Gooten is asked about one product at a time.');
    }
    const state = { at: Date.now(), done: false, completed: false, total: 0, tried: 0, priced: 0, more: false, failed: [], notes: [] };
    pricing.set(pid, state);
    current = state;
    workOutPrices(pid, state)
      .catch((e) => {
        if (!(e instanceof G.GootenError)) console.error(`gooten prices ${pid}:`, e.message);
        state.failed.push(e instanceof G.GootenError ? e.message : 'The prices could not be worked out. Try again.');
      })
      .finally(() => {
        /* Stopped by a newer press (on any product): never read as a clean check. */
        if (current !== state && !state.completed) state.failed.push('This check was stopped by a newer one before it finished. Press again to check every size.');
        state.done = true;
      });
    return back(res, `/admin/gooten?product=${pid}#prices`, 'prices_started', '1');
  });

  /** Why an approve or withdraw changed no row, from the row itself: never
   *  the likeliest reason guessed. `posted` is { price, fast, over } for an approve. */
  async function notDone(pid, sku, posted) {
    const { rows: [r] } = await pool.query('SELECT price, fast_adds, over_adds, approved_price FROM gooten_prices WHERE product_id = $1 AND sku = $2', [pid, sku]);
    if (!r) return 'That size is no longer on the list: a newer check replaced or removed it. Reload the page.';
    const n = (v) => (v == null ? null : Number(v));
    if (posted && (n(r.price) !== n(posted.price) || n(r.fast_adds) !== n(posted.fast) || n(r.over_adds) !== n(posted.over))) return 'That price changed since the page loaded. Nothing was approved: read it again.';
    if (!posted && r.approved_price == null) return 'There was no approval to withdraw: reload the page.';
    return 'That could not be done. Reload the page and try again.';
  }

  app.post('/admin/gooten/prices/approve', requireAdmin, async (req, res) => {
    const b = req.body || {};
    const pid = productOf(b.product);
    const sku = G.SKU_RE.test(String(b.sku || '')) ? String(b.sku) : null;
    if (!pid) return res.redirect('/admin/gooten');
    if (!sku) return pricesBack(res, pid, false, 'That size could not be read. Nothing was changed.');
    try {
      if (b.withdraw === '1') {
        const { rowCount } = await pool.query(`UPDATE gooten_prices SET approved_price = NULL, approved_fast = NULL, approved_over = NULL, approved_at = NULL
          WHERE sku = $1 AND product_id = $2 AND approved_price IS NOT NULL`, [sku, pid]);
        return pricesBack(res, pid, !!rowCount, rowCount ? 'Approval withdrawn.' : await notDone(pid, sku, null));
      }
      /* A page from before overnight existed posts no `over`: it showed none,
         so it approves only a row without one (the WHERE below). */
      const noOver = b.over == null || b.over === '';
      const price = priceText(b.price), fast = b.fast === '' ? null : priceText(b.fast), over = noOver ? null : priceText(b.over);
      if (!price || (b.fast !== '' && !fast) || (!noOver && !over)) return pricesBack(res, pid, false, 'That price could not be read. Nothing was approved.');
      /* What the owner saw is what is approved: a price checked again since
         the page loaded is refused, never approved unseen. */
      const { rowCount } = await pool.query(
        `UPDATE gooten_prices SET approved_price = price, approved_fast = fast_adds, approved_over = over_adds, approved_at = NOW(),
           notes = ${withoutRemoved(6)}
         WHERE sku = $1 AND product_id = $2 AND price = $3::numeric AND fast_adds IS NOT DISTINCT FROM $4::numeric
           AND over_adds IS NOT DISTINCT FROM $5::numeric`,
        [sku, pid, price, fast, over, REMOVED]);
      if (rowCount) {
        /* The size's approval is back, so the removed-approval line goes from
           its other rows too (a run writes it on every row of the size, by its
           key): a kept colour would otherwise still warn, and carry it back on
           a later move. Only a note: a failure is logged, the approval stands. */
        await pool.query(`UPDATE gooten_prices SET notes = ${withoutRemoved(3)}
          WHERE product_id = $1 AND sku <> $2::text AND size_key <> '' AND strpos(notes, $3::text) > 0
            AND size_key = (SELECT size_key FROM gooten_prices WHERE product_id = $1 AND sku = $2::text)`, [pid, sku, REMOVED])
          .catch((e) => console.error('gooten price approve notes:', e.message));
      }
      return pricesBack(res, pid, !!rowCount, rowCount ? 'Approved.' : await notDone(pid, sku, { price, fast, over }));
    } catch (e) {
      console.error('gooten price approve:', e.message);
      return pricesBack(res, pid, false, 'That did not save. Try again.');
    }
  });

  /* ── Every worked-out price of the chosen products, approved at once
     (owner, 2026-12-23: "all products are x2"). The page lists each size's
     math first; what is approved is what it listed: a price checked again
     after the page loaded is never approved unseen. A colour left out of
     Gooten's list (missing_since) is not on it: it neither sells nor stops
     its size. */
  /* A row whose run wrote a "Check:" line (a removed approval, colours
     costing different amounts, an address Gooten would not price ...) is not
     approved here: it is listed with its note, to be read and approved on
     its product's card. */
  const PENDING = `product_id = ANY($1::int[]) AND missing_since IS NULL
        AND (approved_price IS DISTINCT FROM price OR approved_fast IS DISTINCT FROM fast_adds OR approved_over IS DISTINCT FROM over_adds)`;
  const NO_CHECK = `strpos(E'\\n' || notes, E'\\nCheck:') = 0`;
  const PENDING_SQL = `SELECT product_id, sku, product_name, label, size_key, item_cost, ship_std, price, fast_adds, over_adds, approved_price, approved_fast, approved_over
       FROM gooten_prices WHERE ${PENDING} AND ${NO_CHECK} ORDER BY product_name, label, sku`;
  const CHECK_SQL = `SELECT product_id, product_name, label, notes FROM gooten_prices WHERE ${PENDING} AND NOT ${NO_CHECK} ORDER BY product_name, label, sku`;
  const chosenIds = chosen.map((c) => c.id);
  const seenOf = (rows) => crypto.createHash('sha256')
    .update(rows.map((r) => [r.product_id, r.sku, r.price, r.fast_adds, r.over_adds].map((v) => (v == null ? '' : String(Number(v) || v))).join('|')).join('\n'))
    .digest('hex');

  app.get('/admin/gooten/prices/all', requireAdmin, async (req, res) => {
    const head = pageHeader('Gooten', 'Print-on-demand products, with what they cost the shop before your price.');
    const q = req.query || {};
    const said = q.approve_ok ? `<div class="ok">${esc(String(q.approve_ok).slice(0, 300))}</div>`
      : q.approve_err ? `<div class="warn">${esc(String(q.approve_err).slice(0, 300))}</div>` : '';
    try {
      const { rows } = await pool.query(PENDING_SQL, [chosenIds]);
      const { rows: checks } = await pool.query(CHECK_SQL, [chosenIds]);
      const { rows: [t] } = await pool.query('SELECT NOW() AS asof');
      const asof = new Date(t.asof).toISOString();
      const products = new Set(rows.map((r) => r.product_id)).size;
      const n = (v) => (v == null ? '' : money(Number(v)));
      const adds = (f, o) => (f == null && o == null ? '' : ` <span class="muted">(+${f == null ? '–' : n(f)} / +${o == null ? '–' : n(o)})</span>`);
      /* One line per size: its colours share one price. */
      const sizes = [];
      for (const r of rows) {
        const k = [r.product_id, r.size_key || r.sku, r.price, r.fast_adds, r.over_adds, r.approved_price, r.approved_fast, r.approved_over].join('|');
        const last = sizes[sizes.length - 1];
        if (last && last.k === k) last.more += 1; else sizes.push({ k, r, more: 0 });
      }
      const checkList = checks.length ? `<h3>Read these first (${checks.length})</h3><p class="muted">Each has a note from its check, so it is not in “Approve all”: open the product, read the note, and approve it there.</p><ul>${
        checks.slice(0, 100).map((c) => `<li><a href="/admin/gooten?product=${Number(c.product_id)}#prices">${esc(c.product_name)}</a>, ${esc(c.label)}: ${esc(String(c.notes || '').split('\n').filter((l) => l.startsWith('Check:')).join(' ').slice(0, 300))}</li>`).join('')}${
        checks.length > 100 ? `<li>…and ${checks.length - 100} more</li>` : ''}</ul>` : '';
      const body = (rows.length
        ? `<p>${plural(rows.length, 'size-and-color price')} (${plural(sizes.length, 'size')}) across ${plural(products, 'product')}, each at the rule: 2 × what Gooten bills us + standard shipping at cost. Faster and Fastest add only their own shipping difference, at cost.</p>
          ${mayUse('POST', '/admin/gooten/prices/approve-all') ? `<form method="post" action="/admin/gooten/prices/approve-all" onsubmit="var b=this.querySelector('button');b.disabled=true;b.textContent='Approving…'">
            <input type="hidden" name="seen" value="${seenOf(rows)}"><input type="hidden" name="asof" value="${esc(asof)}">
            <button type="submit">Approve all ${rows.length} at these prices</button></form>` : ''}
          <div style="overflow-x:auto"><table style="width:100%"><thead><tr><th align="left">Product</th><th align="left">Size and color</th><th align="right">Gooten bills us</th><th align="right">Shipping</th><th align="right">Price</th><th align="right">Faster adds</th><th align="right">Fastest adds</th><th align="right">Approved now</th></tr></thead><tbody>${
            sizes.map(({ r, more }) => `<tr><td style="padding:6px"><a href="/admin/gooten?product=${Number(r.product_id)}#prices">${esc(r.product_name)}</a></td><td style="padding:6px">${esc(r.label)}${more ? ` <span class="muted">and ${plural(more, 'more color')}</span>` : ''}</td>
              <td style="padding:6px" align="right">${n(r.item_cost)}</td><td style="padding:6px" align="right">${n(r.ship_std)}</td><td style="padding:6px" align="right"><strong>${n(r.price)}</strong></td>
              <td style="padding:6px" align="right">${n(r.fast_adds) || '<span class="muted">not offered</span>'}</td><td style="padding:6px" align="right">${n(r.over_adds) || '<span class="muted">not offered</span>'}</td><td style="padding:6px" align="right">${r.approved_price == null ? '<span class="muted">none</span>' : `${n(r.approved_price)}${adds(r.approved_fast, r.approved_over)}`}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted">Every worked-out price of your chosen products that has no note is approved. A product not worked out yet is not listed: “Add every chosen product” on the Gooten page works them out.</p>') + checkList;
      return res.send(adminPage('Gooten', `${head}<p><a href="/admin/gooten#chosen">Back to the Gooten page</a></p><div class="card"><h2 class="card-title">Approve every price</h2>${said}${body}</div>`, 'gooten'));
    } catch (e) {
      console.error('gooten prices all:', e.message);
      return res.status(500).send(adminPage('Gooten', `${head}<div class="warn">The prices could not be loaded. Reload the page to try again.</div>`, 'gooten'));
    }
  });

  app.post('/admin/gooten/prices/approve-all', requireAdmin, async (req, res) => {
    const say = (ok, msg) => back(res, '/admin/gooten/prices/all', ok ? 'approve_ok' : 'approve_err', msg);
    const b = req.body || {};
    const seen = /^[0-9a-f]{64}$/.test(String(b.seen || '')) ? String(b.seen) : null;
    const asof = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(String(b.asof || '')) ? new Date(String(b.asof)) : null;
    if (!seen || !asof || Number.isNaN(asof.getTime())) return say(false, 'That page could not be read. Nothing was approved: open it again.');
    try {
      const { rows } = await pool.query(PENDING_SQL, [chosenIds]);
      if (!rows.length) return say(true, 'There was nothing left to approve.');
      if (seenOf(rows) !== seen) return say(false, 'Prices changed since the page loaded (a check ran, or one was approved by hand). Nothing was approved: read them again.');
      const { rowCount } = await pool.query(
        `UPDATE gooten_prices SET approved_price = price, approved_fast = fast_adds, approved_over = over_adds, approved_at = NOW()
          WHERE ${PENDING} AND ${NO_CHECK}
            AND checked_at <= $2::timestamptz AND COALESCE(fast_checked_at, checked_at) <= $2::timestamptz AND COALESCE(over_checked_at, checked_at) <= $2::timestamptz`,
        [chosenIds, asof.toISOString()]);
      const missed = rows.length - rowCount;
      return say(!missed, `Approved ${plural(rowCount, 'price')}.${missed ? ` ${plural(missed, 'price was', 'prices were')} checked again while you read the page and not approved: they are listed below.` : ''}`);
    } catch (e) {
      console.error('gooten prices approve all:', e.message);
      return say(false, 'That did not save. Nothing may have been approved: open the page again.');
    }
  });

  /* ── Gooten blanks in the designer (gooten-designer.js) ───────────── */

  const adding = new Set();
  /** One Gooten product into the designer, hidden: every colour of every size,
   *  each read for its own picture. Answers { ok: false, status, why, skipped }
   *  when nothing was written, else { ok: true, id, ... }. Throws on a Gooten
   *  error or a failure after which the product may be half written
   *  (e.maybeWritten). The caller holds `adding` for `pid`. */
  async function addBlank(pid, t0 = Date.now()) {
    /* The catalog only names it; when it cannot be read, an existing row keeps its name. */
    const list = await products().catch(() => null);
    const p = list && list.find((x) => x.id === pid);
    const { total, picked } = GD.pickSkus(G.variantRows(await api().variants(pid)));
    if (!picked.length) return { ok: false, status: 404, why: 'Gooten lists no SKUs for this product.', skipped: [] };
    /* Every colour of every size, each read for its own picture. The reads
       are capped (GD.MAX_READS, shared out a size at a time) and timed
       (GD.READ_BUDGET_MS, GD.ADD_BUDGET_MS), so one Add stays well inside
       Cloudflare's 100 seconds; what the cap or the clock left out is said.
       A colour whose template cannot be read is named, never quietly left
       out; a size with none readable is left out. */
    const all = picked.map((g) => GD.coloursOf(g, GD.MAX_COLOURS));
    const take = GD.shareReads(all.map((a) => a.colours.length), GD.MAX_READS);
    const plan = picked.map((g, i) => ({ g, colours: all[i].colours.slice(0, take[i]), more: all[i].colours.length - take[i] + all[i].more }));
    const jobs = plan.flatMap((pl, si) => pl.colours.map((c) => ({ si, c })));
    const read = [];
    let late = 0;
    for (let i = 0; i < jobs.length; i += 4) {
      if (Date.now() - t0 > GD.READ_BUDGET_MS) { late += jobs.length - i; break; }
      read.push(...await Promise.all(jobs.slice(i, i + 4).map(async (j) => {
        try {
          const sides = GD.sidesOf(G.templateOptions(await api().templates(j.c.sku)) || [], j.c.sku);
          return sides.length ? { ...j, sides } : { ...j, error: 'no blank picture or print area' };
        } catch (e) { return { ...j, error: e instanceof G.GootenError ? e.message : 'could not be read' }; }
      })));
    }
    /* A colour whose Gooten picture cannot show it is left out and said
       (GD.pictureMismatches; owner, 2026-12-07: leave them out). `read` is
       in each size's colour order, white first. */
    plan.forEach((pl, si) => {
      const mine = read.filter((r) => r.si === si && !r.error);
      GD.pictureMismatches(mine.map((r) => ({ label: r.c.label, sides: r.sides }))).forEach((why, i) => { if (why) Object.assign(mine[i], { error: why, mismatch: true }); });
    });
    const skipped = read.filter((r) => r.error).map((r) => `${plan[r.si].g.label}, ${r.c.label} (${r.c.sku}): ${r.error}`);
    const ok = read.filter((r) => !r.error);
    /* Said as it happened: a Gooten outage that read nothing is not a picture problem. */
    if (!ok.length) return { ok: false, status: 422, skipped, why: read.some((r) => r.mismatch)
      ? 'None of this product’s colors has a Gooten picture that shows it (a blank picture and a print area, in its own color), so nothing was added.'
      : 'None of this product’s templates had a blank picture and a print area, so nothing was added.' };
    /* The pictures: each side's blank with its colour overlays flattened on,
       copied to Cloudinary once (a stable name, so re-adding reuses it; the
       plain blank is shared by the colours of a size). */
    const pics = new Map(), blanks = new Map();
    const picture = async (side) => {
      const id = GD.pictureId(pid, side.bg, side.overlays);
      if (!pics.has(id)) pics.set(id, designer.picture(id, side, blanks, t0 + GD.ADD_BUDGET_MS));
      return pics.get(id);
    };
    /* A colour whose Gooten picture is too big for Cloudinary and cannot be
       shrunk (GD.PictureTooBig) is left out and named, like a template that
       cannot be read (owner, 2026-12-14: one too-big picture stopped the
       whole Add). Any other failure still stops the Add with nothing
       written: a passing Cloudinary hiccup must not take a size that is on
       sale off a product being re-added. */
    for (let i = 0; i < ok.length; i += 6) {
      if (i && Date.now() - t0 > GD.ADD_BUDGET_MS) { late += ok.length - i; break; }
      await Promise.all(ok.slice(i, i + 6).map(async (r) => {
        try { r.stages = GD.stagesOf(r.sides, await Promise.all(r.sides.map(picture))); } catch (e) {
          if (!(e instanceof GD.PictureTooBig)) throw e;
          r.error = e.message;
        }
      }));
    }
    skipped.push(...ok.filter((r) => r.error).map((r) => `${plan[r.si].g.label}, ${r.c.label} (${r.c.sku}): ${r.error}`));
    const sizes = plan.map((pl, si) => ({ label: pl.g.label, key: pl.g.key,
      colours: pl.colours.map((c) => ({ ...c, stages: (ok.find((r) => r.si === si && r.c.sku === c.sku) || {}).stages })) }));
    /* The first size's first colour, as the designer opens it. */
    const first = sizes.flatMap((sz) => sz.colours).find((c) => c.stages);
    if (!first) return { ok: false, status: 422, skipped, why: 'No picture of this product could be copied to our picture storage, so nothing was added.' };
    const name = p ? p.name : `Gooten product ${pid}`;
    const cols = GD.productColumns({ name, sizes });
    const keepName = !p;
    const thumb = first.stages.front.image;
    const description = 'Made to order by our print partner. Pick the size and color, then design it.';
    const moved = [];
    const id = await designer.save(pid, cols, { thumb, description, keepName, moved });
    const editor = `https://design.jtees.net/editor.php?product_base=${id}`;
    const capped = plan.reduce((n, pl) => n + pl.more, 0) + late;
    return { ok: true, id, editor, capped, late, keepName, cols, total, picked: picked.length, skipped, moved };
  }

  app.post('/admin/gooten/designer', requireAdmin, async (req, res) => {
    const head = pageHeader('Gooten', 'Print-on-demand products, with what they cost the shop before your price.');
    const page = (html, status = 200) => res.status(status).send(adminPage('Gooten', `${head}${html}`, 'gooten'));
    const pid = /^\d{1,9}$/.test(String((req.body || {}).product || '')) ? Number(req.body.product) : null;
    const backLink = pid ? `<p><a href="/admin/gooten?product=${pid}">Back to the product</a></p>` : '<p><a href="/admin/gooten">All products</a></p>';
    if (!pid) return page(`${backLink}<div class="warn">Choose a Gooten product first.</div>`, 400);
    if (!G.configured(env)) return page(`${backLink}<div class="warn">Gooten is not set up on the server.</div>`, 503);
    if (!designer || !designer.ready()) return page(`${backLink}<div class="warn">The designer’s database or picture storage is not reachable from here, so nothing was added.</div>`, 503);
    if (adding.has(pid)) return page(`${backLink}<div class="warn">This product is already being added. Give it a minute, then open the product again.</div>`, 409);
    adding.add(pid);
    const t0 = Date.now();
    try {
      const r = await addBlank(pid, t0);
      if (!r.ok) return page(`${backLink}<div class="warn">${esc(r.why)}</div>${r.skipped.length ? `<ul>${r.skipped.slice(0, 20).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`, r.status);
      const { id, editor, capped, late, keepName, cols, total, picked, skipped, moved } = r;
      return page(`${backLink}<div class="card"><h2 class="card-title">${esc(keepName ? `Gooten product ${pid}` : cols.name)} is in the designer</h2>
        <p>Designer product #${id}, hidden from the shop and the quote form: ${cols.sizes} size${cols.sizes === 1 ? '' : 's'} and ${cols.colours} size-and-color choice${cols.colours === 1 ? '' : 's'}, each with its own picture. Sizes with an approved price (the product’s Firm prices card) can be ordered there.</p>
        <p><a href="${esc(editor)}" target="_blank" rel="noopener noreferrer">Open it in the designer</a></p>
        ${total > picked ? `<p class="muted">Gooten has ${total} sizes/shapes for this product; the first ${picked} were read.</p>` : ''}
        ${capped ? `<p class="muted">${capped} more color${capped === 1 ? ' was' : 's were'} left out to keep this under a minute${late ? '; press Add again to read more (pictures already made are reused)' : ''}.</p>` : ''}
        ${skipped.length ? `<p class="muted">Left out:</p><ul>${skipped.slice(0, 20).map((x) => `<li>${esc(x)}</li>`).join('')}${skipped.length > 20 ? `<li>…and ${skipped.length - 20} more</li>` : ''}</ul>` : ''}
        ${moved.length ? `<p class="muted">Gooten changed ${moved.length === 1 ? 'this one' : 'these'}, so the print area placed by hand is back to Gooten’s own. Open the designer and place it again:</p><ul>${moved.slice(0, 20).map((x) => `<li>${esc(x)}</li>`).join('')}${moved.length > 20 ? `<li>…and ${moved.length - 20} more</li>` : ''}</ul>` : ''}</div>`);
      /* Failures below answer 500, never 502: Cloudflare puts its own "Bad
         gateway" page in place of an origin 502, and this page's words are lost. */
    } catch (e) {
      console.error('gooten designer add:', e.message);
      return page(`${backLink}<div class="warn">${e instanceof G.GootenError ? esc(e.message) : 'The blank could not be added.'} ${e && e.maybeWritten
        ? 'The designer product may have been written before this went wrong: press Add again to finish it, then open it to check.'
        : 'The designer product was not written. Try again in a minute.'}</div>`, 500);
    } finally { adding.delete(pid); }
  });

  /* ── Every chosen product into the designer (owner, 2026-12-26: "make sure
     that all products are available in the designer not just the blankets").
     One press adds the owner's list (tools/data/gooten-chosen.js) one product
     at a time after the page answers, exactly as its own Add button does
     (hidden: nothing sells until a price is approved and it is switched on),
     then works out each added product's firm prices. Progress is kept in
     shop_settings, so a press after a restart carries on from where the last
     run stopped; a product added in that run is not added again. */
  const ALL_KEY = 'gooten-add-all';
  const ALL_FRESH_MS = 48 * 60 * 60 * 1000;
  let allRun = null;   // the run in this process: { at, phase, i, total }
  async function allRecord() {
    const { rows: [r] } = await pool.query('SELECT value FROM shop_settings WHERE key = $1', [ALL_KEY]);
    return r && r.value && typeof r.value === 'object' ? r.value : null;
  }
  const saveAll = (rec) => pool.query(`INSERT INTO shop_settings (key, value) VALUES ($1, $2::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [ALL_KEY, JSON.stringify(rec)]);

  /** What a finished run left to do: a product not added, one short for time, one not fully priced. */
  const leftToDo = (rec) => chosen.some((c) => {
    const a = rec.added && rec.added[c.id], pr = rec.priced && rec.priced[c.id];
    return !a || !a.ok || !!a.note || !pr || !pr.done;
  });

  async function addEveryChosen(rec, run) {
    const save = () => saveAll(rec).catch((e) => console.error('gooten add all: progress not saved:', e.message));
    for (const c of chosen) {
      const had = rec.added[c.id];
      run.i += 1;
      if (had && had.ok && !had.note) continue;   // a product left short for time is added again
      if (adding.has(c.id)) { rec.added[c.id] = { ok: false, why: 'It was being added by hand at the same time. Press again to add it.' }; await save(); continue; }
      adding.add(c.id);
      try {
        const r = await addBlank(c.id);
        rec.added[c.id] = r.ok
          ? { ok: true, designer: r.id, sizes: r.cols.sizes, colours: r.cols.colours, left: r.skipped.length + r.capped, moved: r.moved.length,
            note: r.late ? 'Some colors were left out for time: press again to read them.' : '' }
          : { ok: false, why: r.why, left: r.skipped.length, ...(r.skipped[0] ? { first: String(r.skipped[0]).slice(0, 300) } : {}) };
      } catch (e) {
        if (!(e instanceof G.GootenError)) console.error(`gooten add all ${c.id}:`, e.message);
        rec.added[c.id] = { ok: false, why: `${e instanceof G.GootenError ? e.message : 'It could not be added.'}${e && e.maybeWritten ? ' It may be half written: press again to finish it.' : ''}` };
      } finally { adding.delete(c.id); }
      await save();
    }
    /* Then the firm prices of every product now in the designer, one at a
       time through the same run as its Work out button (so a press on any
       product's button waits for this, and this never runs beside one). */
    run.phase = 'prices';
    run.i = 0;
    for (const c of chosen) {
      run.i += 1;
      if (!(rec.added[c.id] && rec.added[c.id].ok) || (rec.priced[c.id] && rec.priced[c.id].done)) continue;
      while ([...pricing.values()].some(running)) {
          await new Promise((r) => setTimeout(r, allWaitMs));
      }
      const state = { at: Date.now(), done: false, completed: false, total: 0, tried: 0, priced: 0, more: false, failed: [], notes: [] };
      pricing.set(c.id, state);
      current = state;
      await workOutPrices(c.id, state).catch((e) => {
        if (!(e instanceof G.GootenError)) console.error(`gooten add all prices ${c.id}:`, e.message);
        state.failed.push(e instanceof G.GootenError ? e.message : 'The prices could not be worked out.');
      });
      if (current !== state && !state.completed) state.failed.push('This check was stopped by a newer one before it finished.');
      state.done = true;
      rec.priced[c.id] = { done: !!state.completed && !state.failed.length && !state.more, priced: state.priced, total: state.total, more: !!state.more,
        failed: state.failed.length, first: state.failed[0] ? String(state.failed[0]).slice(0, 300) : '' };
      await save();
    }
    rec.finished = new Date().toISOString();
  }

  app.post('/admin/gooten/designer/all', requireAdmin, async (req, res) => {
    const say = (ok, msg) => back(res, '/admin/gooten#chosen', ok ? 'all_ok' : 'all_err', msg);
    if (!G.configured(env)) return say(false, 'Gooten is not set up on the server.');
    if (!designer || !designer.ready()) return say(false, 'The designer’s database or picture storage is not reachable from here, so nothing was added.');
    if (allRun) return say(false, 'Every chosen product is already being added. This page shows how far it got.');
    /* Claimed before the first wait, so a second press (a double click, a
       second tab) finds it taken. */
    const run = { at: Date.now(), phase: 'add', i: 0, total: chosen.length };
    allRun = run;
    const refuse = (msg) => { allRun = null; return say(false, msg); };
    let rec;
    try { rec = await allRecord(); } catch (e) {
      console.error('gooten add all: progress not read:', e.message);
      return refuse('The last run’s progress could not be read, so nothing was started. Try again in a minute.');
    }
    /* Carry on from a recent run unless it left nothing to do: one that
       stopped early, and one that finished with products not added, short
       for time, or not fully priced. */
    const fresh = rec && Date.now() - new Date(rec.started).getTime() < ALL_FRESH_MS && (!rec.finished || leftToDo(rec));
    if (!fresh) rec = { started: new Date().toISOString(), added: {}, priced: {} };
    rec.added = rec.added || {};
    rec.priced = rec.priced || {};
    delete rec.finished;
    delete rec.error;
    try { await saveAll(rec); } catch (e) {
      console.error('gooten add all: progress not saved:', e.message);
      return refuse('The run could not be started (its progress could not be saved). Try again in a minute.');
    }
    addEveryChosen(rec, run)
      .catch((e) => {
        /* Said on the card, never only logged. */
        console.error('gooten add all:', e.message);
        rec.error = `It stopped on an error (${e instanceof G.GootenError ? e.message : 'the database or the designer did not answer'}). Press again to carry on.`.slice(0, 400);
      })
      .finally(() => {
        if (allRun === run) allRun = null;
        saveAll(rec).catch((e) => console.error('gooten add all: progress not saved:', e.message));
      });
    return say(true, fresh ? 'Carrying on from where the last run stopped.' : 'Started.');
  });

  /* ── On sale (owner, 2026-12-15: "I want all the products that I chose to
     be on and in the designer and active and ready to go"). Switches on
     every chosen product with a size on sale and files it on its shelf
     (gooten-shelves.js); one with no approved price stays off. */
  let shelving = false;
  /* The designer products this button has seen on, so a later press never
     switches back on one the owner switched off in the designer admin. */
  const ON_KEY = 'gooten-on-sale';
  app.post('/admin/gooten/on-sale', requireAdmin, async (req, res) => {
    const say = (ok, msg) => back(res, '/admin/gooten#chosen', ok ? 'sale_ok' : 'sale_err', msg);
    if (!designer || !designer.ready() || typeof designer.query !== 'function') return say(false, 'The designer’s database is not reachable from here, so nothing was switched on.');
    if (shelving) return say(false, 'They are being switched on already. Reload this page in a minute.');
    shelving = true;
    try {
      /* The same table the designer sells from: a product is switched on
         only when a customer can buy at least one of its sizes. */
      const table = await P.saleTable(pool);
      const sellable = new Set(Object.keys(table.products).filter((k) => Object.keys(table.products[k] || {}).length));
      /* Unreadable, nothing is switched on: guessing "never on" could switch
         back on a product the owner switched off. */
      const { rows: [kept] } = await pool.query('SELECT value FROM shop_settings WHERE key = $1', [ON_KEY]);
      const wasOn = new Set(kept && kept.value && Array.isArray(kept.value.on) ? kept.value.on.map(String) : []);
      /* Only what passed the product check (gooten-checks.js): unreadable,
         nothing is switched on, so nothing untried goes on sale. */
      const checked = CHECKS.statusOf(await CHECKS.readChecks(pool));
      /* Only a product whose page is written (owner, 2026-12-27): unreadable,
         nothing is switched on. */
      let pages;
      try { pages = SHELVES.pagesOf(await finishedPages()); } catch (e) {
        console.error('gooten on sale: finished pages not read:', e.message);
        return say(false, 'The designer did not say which product pages are finished, so nothing was switched on. Press again in a minute.');
      }
      const r = await SHELVES.putOnSale(designer.query, chosen, sellable, wasOn, checked, pages);
      const on = [...new Set([...wasOn, ...r.nowOn])];
      await pool.query(`INSERT INTO shop_settings (key, value) VALUES ($1, $2::jsonb)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [ON_KEY, JSON.stringify({ on })])
        .catch((e) => console.error('gooten on sale: the switched-on list was not saved:', e.message));
      const waiting = r.skipped.filter((x) => x.why === 'no size has an approved price yet').length;
      const unchecked = r.skipped.filter((x) => x.why === SHELVES.NOT_CHECKED).length;
      const other = r.skipped.filter((x) => x.why !== 'no size has an approved price yet' && x.why !== SHELVES.NOT_CHECKED);
      const msg = [
        r.switchedOn || r.filed ? `Switched on ${plural(r.switchedOn, 'product')}${r.filed ? `, ${plural(r.filed, 'shelf filing')} made` : ''}${r.made.length ? ` (new shelves: ${r.made.join(', ')})` : ''}.`
          : 'Nothing new to switch on.',
        `${plural(r.ready.length, 'product')} on sale.`,
        waiting ? `${plural(waiting, 'product')} wait for an approved price.` : '',
        unchecked ? `${plural(unchecked, 'product')} wait for the product check.` : '',
        other.length ? `Not switched on: ${other.slice(0, 4).map((x) => `${x.name} (${x.why})`).join('; ')}${other.length > 4 ? ` and ${other.length - 4} more` : ''}.` : '',
      ].filter(Boolean).join(' ');
      if (r.unproven.length) {
        console.error('gooten on sale: not found after the write:', r.unproven.join(','));
        return say(false, `${plural(r.unproven.length, 'product')} did not read back as switched on and shelved. Press again; if it stays, the designer admin shows them. ${msg}`);
      }
      return say(true, msg);
    } catch (e) {
      console.error('gooten on sale:', e.message);
      return say(false, 'That did not finish (the designer’s database or the prices did not answer). Press again in a minute: it carries on, and nothing is switched on twice.');
    } finally { shelving = false; }
  });

  /** The Every chosen product card on the Gooten page. */
  async function chosenCard(query = {}) {
    const rec = await allRecord().catch(() => undefined);
    const msg = query.all_ok ? `<div class="ok">${esc(String(query.all_ok).slice(0, 200))}</div>`
      : query.all_err ? `<div class="warn">${esc(String(query.all_err).slice(0, 300))}</div>`
        : query.sale_ok ? `<div class="ok">${esc(String(query.sale_ok).slice(0, 600))}</div>`
          : query.sale_err ? `<div class="warn">${esc(String(query.sale_err).slice(0, 600))}</div>` : '';
    const added = rec ? chosen.filter((c) => rec.added && rec.added[c.id] && rec.added[c.id].ok) : [];
    const failed = rec ? chosen.filter((c) => rec.added && rec.added[c.id] && !rec.added[c.id].ok) : [];
    const priced = rec ? chosen.filter((c) => rec.priced && rec.priced[c.id]) : [];
    const now = allRun ? `<p><strong>Working: ${allRun.phase === 'add' ? 'adding' : 'pricing'} ${allRun.i} of ${allRun.total}.</strong> Reload this page to see it move.</p>` : '';
    const status = rec === undefined ? '<div class="warn">The last run’s progress could not be read just now.</div>'
      : !rec ? '<p class="muted">Not run yet.</p>'
        : `${rec.error && !allRun ? `<div class="warn">${esc(rec.error)}</div>` : ''}<p>Run started ${esc(when(rec.started, true))}${rec.finished ? `, finished ${esc(when(rec.finished, true))}` : allRun || rec.error ? '' : ', stopped before the end (a restart): press again to carry on'}.
          ${plural(added.length, 'product')} of ${chosen.length} in the designer, ${plural(failed.length, 'product')} not added, ${priced.length} priced.</p>`;
    const row = (c) => {
      const a = rec && rec.added && rec.added[c.id], pr = rec && rec.priced && rec.priced[c.id];
      const what = !a ? '<span class="muted">not reached yet</span>'
        : a.ok ? `designer #${Number(a.designer)}: ${plural(Number(a.sizes) || 0, 'size')}, ${plural(Number(a.colours) || 0, 'choice')}${a.left ? `, ${Number(a.left)} left out` : ''}${a.moved ? `, ${plural(Number(a.moved), 'print area')} to place again (Gooten changed the picture)` : ''}${a.note ? ` <span class="muted">${esc(a.note)}</span>` : ''}`
          : `<span style="color:#b42318">not added: ${esc(a.why || '')}</span>${a.first ? ` <span class="muted">${esc(a.first)}</span>` : ''}`;
      const money_ = !pr ? '' : `${Number(pr.priced) || 0} of ${Number(pr.total) || 0} sizes priced${pr.more ? ' (more to check: press again)' : ''}${pr.failed ? ` <span class="muted">${esc(pr.first)}</span>` : ''}`;
      return `<tr><td style="padding:6px"><a href="/admin/gooten?product=${c.id}">${esc(c.name)}</a></td><td style="padding:6px">${what}</td><td style="padding:6px">${money_}</td></tr>`;
    };
    const button = mayUse('POST', '/admin/gooten/designer/all') && !allRun
      ? `<form method="post" action="/admin/gooten/designer/all" onsubmit="var b=this.querySelector('button');b.disabled=true;b.textContent='Starting…'"><button type="submit">${!rec ? 'Add every chosen product to the designer'
        : Date.now() - new Date(rec.started).getTime() < ALL_FRESH_MS && (!rec.finished || leftToDo(rec)) ? 'Carry on: add and price what is left'
          : 'Run the whole list again'}</button></form>`
      : '';
    return `<div class="card" id="chosen"><h2 class="card-title">Your ${chosen.length} chosen products</h2>${msg}
      <p class="muted">Adds each one to the designer the way its own Add button does (hidden until its prices are approved and it is switched on), then works out its firm prices at the rule: 2 × what Gooten bills us + standard shipping at cost. One product at a time; the whole list takes a few hours.</p>
      ${now}${status}${button}
      ${mayUse('GET', '/admin/gooten/prices/all') ? '<p><a href="/admin/gooten/prices/all">Approve every worked-out price at once</a></p>' : ''}
      ${mayUse('POST', '/admin/gooten/on-sale') ? `<form method="post" action="/admin/gooten/on-sale" onsubmit="var b=this.querySelector('button');b.disabled=true;b.textContent='Switching on…'">
        <p class="muted">Then put them in the shop: every chosen product with at least one approved size that has passed the <a href="/admin/gooten/check">product check</a> and has a finished product page is switched on and put on its shelf (Wall Art, Gifts &amp; Accessories, Stickers and Pets are made the first time a product goes on them). Products still waiting for a price, the check or their page stay off. Press again after approving more.</p>
        <button type="submit">Put every product with an approved price on sale</button></form>` : ''}
      ${rec ? `<details${allRun ? ' open' : ''}><summary>Each product</summary><div style="overflow-x:auto"><table style="width:100%"><thead><tr><th align="left">Product</th><th align="left">Designer</th><th align="left">Prices</th></tr></thead><tbody>${chosen.map(row).join('')}</tbody></table></div></details>` : ''}</div>`;
  }

  /** For the production board: studio order id -> a word on where its newest
   *  Gooten order stands (a draft, being sent, sent, ...). Never throws: the
   *  board shows without it. */
  async function studioStates(ids) {
    const keys = [...new Set((ids || []).map((x) => String(x)).filter((x) => /^[1-9]\d{0,8}$/.test(x)))].map((x) => `STUDIO-${x}`);
    const out = new Map();
    if (!keys.length) return out;
    try {
      const { rows } = await pool.query(
        `SELECT DISTINCT ON (quote_code) quote_code, status, test, standing FROM gooten_orders
          WHERE quote_code = ANY($1::text[]) ORDER BY quote_code, id DESC`, [keys]);
      const word = { draft: 'priced, not sent', sending: 'sending', unknown: 'check it', sent: 'sent', closed: 'done' };
      for (const r of rows) {
        const w = r.status === 'closed' && !r.test && r.standing && r.standing.shipped ? 'shipped, tell the customer'
          : r.status === 'closed' && r.standing && r.standing.cancelled ? 'cancelled by Gooten' : word[r.status] || r.status;
        /* A draft is not test or live until it is sent (the column starts true). */
        out.set(studioIdOf(r.quote_code), `${w}${r.test && r.status !== 'draft' ? ' (test)' : ''}`);
      }
    } catch (e) { console.error('board: gooten states failed:', e.message); }
    return out;
  }

  return { card, sweep, alerts, studioStates,
    /* For tests: how a studio order becomes a Gooten order. */
    studio: { refusal: studioRefusal, items: studioItems, place: studioPlace, paid: studioPaid, printOk } };
}

module.exports = { ensureTables, refusal, sameAddress, registerGooten };
