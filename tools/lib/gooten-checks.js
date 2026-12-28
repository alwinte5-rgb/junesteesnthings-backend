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
 * with a note. A send-back goes on the fix list (send-backs.js; owner,
 * 2026-12-27), and the helper is told when it is fixed. "Put every product
 * with an approved price on sale" (gooten-shelves.js) switches on only the products approved here, so nothing
 * goes on sale before someone has tried it.
 *
 * The page shows no cost and no price: a helper never sees what the shop pays
 * or charges for these (designs.manage: "never prices or payments"). Sizes
 * are named only. */

const P = require('./gooten-prices');
const SB = require('./send-backs');
const { dejson, sq } = require('./db');
const { PHOTO_FOLDER, PictureTooBig } = require('./gooten-designer');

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

/** The chat line that asks a helper to check them (the owner's button). */
function askMessage(count) {
  return [
    `Please check every Gooten product in the designer (${count} of them). Open "Gooten product check" in your menu: each product has an "Open in the designer" link.`,
    'For each one, check:',
    ...CHECKS.map((c) => `- ${c.label}`),
    'If it is all right, tick the checks and press Approve. If anything is wrong, or the customer needs to be asked something, press Send back and say what: it gets fixed, and you are told when to check it again.',
    'Nothing goes on sale until you approve it.',
    'Each product\u2019s front picture is there to download too (the "Front pictures" tab has them all): add our logo to them.',
  ].join('\n');
}

/* The product's front picture: the designer's card picture (gooten-orders.js
   Add: the first size's first colour, front side), a Cloudinary copy that the
   designer shows at most 1600px wide. Only our own Cloudinary uploads are
   linked; anything else on the row is ignored. */
const PICTURE_RE = /^https:\/\/res\.cloudinary\.com\/[a-z0-9_-]{1,64}\/image\/upload\/[A-Za-z0-9_.,:/-]{1,400}$/;
/** { preview, full, download } for a picture address, or null. `download`
 *  saves it full size under the product's name (Cloudinary fl_attachment). */
function frontPicture(url, name, gid) {
  const u = String(url || '');
  if (!PICTURE_RE.test(u) || u.includes('..') || u.includes('//', 8)) return null;
  /* Full size: every resize before the version (v123/) taken off; the Add
     writes c_limit,w_1600, and a picture changed by hand may carry another. */
  const full = /\/image\/upload\/(?:[^/]+\/)*?v\d+\//.test(u)
    ? u.replace(/\/image\/upload\/(?:[^/]+\/)*?(v\d+\/)/, '/image/upload/$1')
    : u.replace('/image/upload/c_limit,w_1600/', '/image/upload/');
  const slug = String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 60).replace(/-+$/, '')
    || `gooten-${Number(gid) || 0}`;
  return {
    full,
    preview: full.replace('/image/upload/', '/image/upload/c_fit,w_320,h_320,q_auto,f_auto/'),
    download: full.replace('/image/upload/', `/image/upload/fl_attachment:${slug}-front/`),
  };
}

/**
 * The page and its two routes. `d` is registerGooten's own deps, plus
 *   actor()          the signed-in person ({ kind, id, name })
 *   designHelpers()  [{ id, name }]: active helpers with the design back end
 */
/* A product photo a helper made from the front picture (owner, 2026-12-26:
   "yes replace product photo"): PNG, JPEG or WebP, told by its first bytes
   (never by what the browser says), at most what Cloudinary takes. */
const PHOTO_MAX = 10 * 1024 * 1024;
const PHOTO_TYPES = Object.freeze({ png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' });
function photoKind(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
/** A card picture that is a photo put in from this page (kept by every Add). */
const isReplacedPhoto = (url) => PICTURE_RE.test(String(url || '')) && String(url).includes(`/${PHOTO_FOLDER}/`);

function registerChecks(app, d) {
  const { pool, requireAdmin, adminPage, pageHeader, back, esc, mayUse, designer, chosen, rawBody,
          actor = () => ({ kind: 'owner', id: null, name: 'Owner' }), designHelpers = async () => [],
          notifyAdd = async () => 0, studioBase = () => 'https://design.jtees.net' } = d;
  const ids = () => new Set(chosen.map((c) => String(c.id)));
  const PATH = '/admin/gooten/check';

  /** The designer's rows for the chosen products: Map gid -> { id, active, thumb, front }
   *  (thumb: the card picture now; front: the front side's own picture, which
   *  a replaced photo never changes),
   *  or null when the designer's database cannot be read. Two rows for one
   *  Gooten id: neither (the on-sale button refuses it too). */
  async function designerRows({ front = false } = {}) {
    if (!designer || !designer.ready() || typeof designer.query !== 'function') return null;
    /* The stages (a few KB a product) only where the front picture is used. */
    const rows = await designer.query(`SELECT id, supplier_style_id AS gid, active, thumbnail_url AS thumb${front ? ', stages' : ''} FROM lumise_products WHERE supplier='gooten' ORDER BY id;`, { rows: true });
    const out = new Map();
    for (const r of rows || []) {
      if (!/^\d{1,9}$/.test(String(r.id)) || !/^\d{1,9}$/.test(String(r.gid))) continue;
      const k = String(r.gid);
      const st = r.stages ? dejson(r.stages) : null;
      const front = st && st.front && typeof st.front.image === 'string' && PICTURE_RE.test(st.front.image) ? st.front.image : '';
      out.set(k, out.has(k) ? null : { id: Number(r.id), active: String(r.active) === '1', thumb: r.thumb == null ? '' : String(r.thumb), front });
    }
    return out;
  }

  const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' });
  const day = (t) => { const x = new Date(t); return Number.isNaN(x.getTime()) ? '' : DAY.format(x); };

  app.get('/admin/gooten/check', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const head = pageHeader('Gooten product check', 'Open each product in the designer, try it, then approve it or send it back. Nothing goes on sale until it is approved here.');
    const show = ['all', 'approved', 'back', 'pictures'].includes(req.query.show) ? req.query.show : 'todo';
    const said = req.query.ok ? `<div class="ok">${esc(String(req.query.ok).slice(0, 300))}</div>`
      : req.query.err ? `<div class="warn">${esc(String(req.query.err).slice(0, 300))}</div>` : '';
    try {
      const [checks, fixes, rows, table] = await Promise.all([
        readChecks(pool),
        SB.latest(pool, 'gooten').catch((e) => { console.error('gooten check: fix list failed:', e.message); return new Map(); }),
        designerRows({ front: true }).catch((e) => { console.error('gooten check: designer read failed:', e.message); return null; }),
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
        tab('approved', 'Approved', counts.approved), tab('all', 'All', chosen.length), tab('pictures', 'Front pictures', null)].join(' · ')}</p>`;
      const summary = `<div class="card"><p><b>${counts.approved} of ${chosen.length} approved</b> · ${counts.rejected} sent back · ${counts.todo} not checked yet${
        counts.missing ? ` · ${counts.missing} not in the designer yet (the owner adds them)` : ''}</p>
        ${rows ? '' : '<div class="warn">The designer’s database could not be read just now, so the designer links are missing. Reload in a minute.</div>'}
        <details><summary>What to check on each product</summary><ol>${CHECKS.map((x) => `<li>${esc(x.label)}</li>`).join('')}</ol>
        <p class="muted">A product that is not on sale yet still opens with "Open in the designer". Add to cart may refuse it while it is off; any other error counts. Approve only when every check is right. Send back says what is wrong, or what the customer needs to be asked: it gets fixed, and you are told when to check it again.</p></details></div>`;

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
      /* The front picture, to add our logo to (owner, 2026-12-26). */
      const picture = (c, row, size = 160) => {
        if (!row) return '';
        const k = String(c.id);
        /* The picture to brand is the front side's own, even after the card
           picture was replaced (an older row without one: its card picture). */
        const f = frontPicture(row.front || (isReplacedPhoto(row.thumb) ? '' : row.thumb), c.name, c.id);
        const img = (u, alt) => `<img src="${esc(u)}" alt="${esc(alt)}" loading="lazy" width="${size}" height="${size}" style="object-fit:contain;border:1px solid #E4E7EC;border-radius:6px;background:#fff">`;
        const front = !f ? '<p class="muted">No front picture on file for it yet: re-adding the product in the designer makes one.</p>'
          : `<div class="row" style="gap:12px;align-items:center;margin:6px 0">
          <a href="${esc(f.full)}" target="_blank" rel="noopener">${img(f.preview, `Front of ${c.name}`)}</a>
          <div><a href="${esc(f.download)}">Download the front picture</a><br><span class="muted">Full size, to add our logo to.</span></div></div>`;
        const now = isReplacedPhoto(row.thumb) ? frontPicture(row.thumb, c.name, c.id) : null;
        const photo = `<div class="row" style="gap:12px;align-items:center;margin:6px 0">
          ${now ? `<a href="${esc(now.full)}" target="_blank" rel="noopener">${img(now.preview, `Product photo of ${c.name}`)}</a>` : ''}
          <div>${now ? '<b>Product photo replaced</b> <span class="muted">(our logo on it)</span><br>' : ''}
          <form class="jt-photo" data-gid="${esc(k)}" data-show="${esc(show)}" style="margin:4px 0"><input type="file" accept="image/png,image/jpeg,image/webp" aria-label="New product photo for ${esc(c.name)}">
            <button type="submit">${now ? 'Replace it again' : 'Replace the product photo'}</button></form>
          <span class="muted">PNG, JPEG or WebP, up to 10 MB: the front picture with our logo. It becomes the picture the product page opens on, and its card (a color the customer picks still shows that color’s own picture).</span>
          ${now ? `<form method="post" action="${PATH}/photo/reset" style="margin-top:4px"><input type="hidden" name="gid" value="${esc(k)}"><input type="hidden" name="show" value="${esc(show)}">
            <button type="submit" class="secondary">Use the original picture again</button></form>` : ''}</div></div>`;
        return front + photo;
      };
      /* A sent-back product that has been fixed since says so, to be checked again. */
      const fixed = (k, ck) => {
        const f = fixes.get(k);
        return ck && ck.status === 'rejected' && f && f.status === 'fixed'
          ? `<div class="ok" style="white-space:pre-wrap"><b>Fixed ${esc(day(f.done_at))}, please check it again:</b> ${esc(f.outcome)}</div>` : '';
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
          ${fixed(k, ck)}
          ${row === undefined && rows ? '<p class="muted">Not in the designer yet.</p>' : ''}
          ${rows ? '' : '<p class="muted">The designer could not be read just now: reload in a minute to check this one.</p>'}
          ${links}${picture(c, row)}<p class="muted">${sizesOf(k)}</p>${form}</details>`;
      };
      const gallery = () => {
        if (!rows) return '<div class="card warn">The designer’s database could not be read just now, so the pictures cannot be listed. Reload in a minute.</div>';
        const inDesigner = items.filter(({ row }) => row);
        if (!inDesigner.length) return '<div class="card muted">No product is in the designer yet.</div>';
        return `<div class="card"><p>Every product’s front picture, full size, to add our logo to. Download each one, add the logo, then press “Replace the product photo” under it and pick the finished picture.</p>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px">${inDesigner.map(({ c, row }) => `<div id="p-${esc(String(c.id))}"><b>${esc(c.name)}</b>${picture(c, row, 120)}</div>`).join('')}</div></div>`;
      };
      const list = show === 'pictures' ? gallery() : shown.length ? shown.map(card).join('') : '<div class="card muted">Nothing here.</div>';
      /* Replace the product photo: the file is sent as it is (no form
         encoding), the answer says where to go next. */
      const script = `<script>(function(){document.querySelectorAll('form.jt-photo').forEach(function(f){f.addEventListener('submit',function(e){e.preventDefault();
        var inp=f.querySelector('input[type=file]'),b=f.querySelector('button'),file=inp.files&&inp.files[0],say=function(t){var p=f.querySelector('.jt-photo-msg');if(!p){p=document.createElement('div');p.className='warn jt-photo-msg';f.appendChild(p);}p.textContent=t;};
        if(!file){say('Pick the finished picture first.');return;}
        var ext={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}[(String(file.name).split('.').pop()||'').toLowerCase()];
        var type=file.type==='image/jpg'?'image/jpeg':(file.type||ext||'');
        if(!/^image\\/(png|jpeg|webp)$/.test(type)){say('Pick a PNG, JPEG or WebP picture.');return;}
        if(file.size>${PHOTO_MAX}){say('That picture is over 10 MB. Save it smaller (a JPEG, or under 4000 pixels wide) and try again.');return;}
        var was=b.textContent;b.disabled=true;b.textContent='Uploading…';
        fetch('${PATH}/photo?gid='+encodeURIComponent(f.dataset.gid)+'&show='+encodeURIComponent(f.dataset.show),{method:'POST',headers:{'Content-Type':type},body:file,credentials:'same-origin'})
          .then(function(r){return r.json().catch(function(){return {ok:false,error:'The photo was not saved. Try again in a minute.'};});})
          .then(function(j){if(j&&j.ok&&j.to){location.href=j.to;return;}say((j&&j.error)||'The photo was not saved. Try again in a minute.');b.disabled=false;b.textContent=was;})
          .catch(function(){say('The photo was not sent (no connection?). Try again.');b.disabled=false;b.textContent=was;});});});})();</script>`;
      return res.send(adminPage('Gooten product check', `${head}${said}${ask}${summary}${tabs}${list}${script}`, 'gooten-check'));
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
      /* The decision is saved; a failure from here on is said as that. */
      if (got.decision === 'approved') {
        await SB.settle(pool, 'gooten', got.gid, `Approved by ${name}`).catch((e) => console.error('gooten check: fix list not closed:', e.message));
      } else {
        try { await SB.add(pool, [{ kind: 'gooten', id: got.gid, name: item.name }], got.note, who); }
        catch (e) {
          console.error('gooten check: not on the fix list:', e.message);
          return back(res, at(got.gid), 'err', `${item.name} is marked sent back, but it did not reach the fix list. Press Send back again.`);
        }
        /* Still on sale with something wrong: switching it off is the owner's call, so she hears of it at once. */
        if (staff && row.active) {
          await notifyAdd([{ recipient: 'owner', kind: 'sendback', ref: `live:${got.gid}:${new Date().toISOString().slice(0, 10)}`,
            title: `Sent back while it is on sale: ${item.name}. Switch it off if it should not sell`, link: SB.linkOf({ kind: 'gooten', item_id: got.gid }) }])
            .catch((e) => console.error('gooten check: owner not told of a live send-back:', e.message));
        }
      }
      /* Sending back never takes a product off sale: that is the owner's call. */
      const live = got.decision === 'rejected' && row.active
        ? (staff ? ' It is still on sale until June switches it off.' : ' It is still on sale: switch it off in the designer admin if it should not sell.') : '';
      return back(res, at(got.gid), 'ok', got.decision === 'approved' ? `${item.name} approved.`
        : `${item.name} sent back. It is on the fix list${staff ? ', and you will be told when it is fixed' : ''}.${live}`);
    } catch (e) {
      console.error('gooten check save:', e.message);
      return back(res, at(got.gid), 'err', 'That was not saved. Try again in a minute.');
    }
  });

  /* Where a photo route sends the page back to, with its message. */
  const photoBack = (show, gid, key, msg) => {
    const s = ['all', 'approved', 'back', 'pictures'].includes(show) ? show : 'todo';
    return `${PATH}?show=${s}&open=${gid}&${key}=${encodeURIComponent(msg)}#${s === 'pictures' ? 'p' : 'g'}-${gid}`;
  };
  /** Take back an upload the designer did not keep (a failure here is only logged). */
  async function dropUnused(url) {
    if (typeof designer.dropPhoto !== 'function') return;
    await designer.dropPhoto(url).catch((e) => console.error('gooten photo: could not take back', url, e.message));
  }
  /** The designer's card picture for one product, written and read back. */
  async function setCardPicture(row, gid, url) {
    await designer.query(`UPDATE lumise_products SET thumbnail_url=${sq(url)}, updated=NOW() WHERE supplier='gooten' AND supplier_style_id=${Number(gid)} AND id=${Number(row.id)};`);
    const got = await designer.query(`SELECT thumbnail_url AS thumb FROM lumise_products WHERE id=${Number(row.id)};`, { rows: true });
    return Array.isArray(got) && got.length === 1 && String(got[0].thumb) === url;
  }

  /* Replace the product photo. Sent as the file itself (fetch), so the
     answer is JSON: { ok, to } or { ok: false, error }. */
  if (typeof rawBody !== 'function') throw new Error('registerChecks needs rawBody (express.raw) for the photo upload');
  const parse = rawBody({ type: Object.values(PHOTO_TYPES), limit: PHOTO_MAX + 1024 });
  /* A body the parser refuses is answered here, in the page's words, never
     as the site's generic error. */
  const photoBody = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    res.set('Cache-Control', 'no-store');
    return err.type === 'entity.too.large' || err.status === 413
      ? res.status(413).json({ ok: false, error: 'That picture is over 10 MB. Save it smaller and try again.' })
      : res.status(400).json({ ok: false, error: 'The picture did not arrive whole. Try again.' });
  });
  app.post('/admin/gooten/check/photo', requireAdmin, photoBody, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const fail = (code, error) => res.status(code).json({ ok: false, error });
    const gid = String((req.query || {}).gid || '');
    if (!/^\d{1,9}$/.test(gid) || !ids().has(gid)) return fail(400, 'That is not one of the chosen Gooten products.');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return fail(400, 'Pick a PNG, JPEG or WebP picture.');
    if (buf.length > PHOTO_MAX) return fail(413, 'That picture is over 10 MB. Save it smaller and try again.');
    const kind = photoKind(buf);
    if (!kind) return fail(400, 'That file is not a PNG, JPEG or WebP picture.');
    const item = chosen.find((c) => String(c.id) === gid);
    let url = '';
    try {
      const rows = await designerRows({ front: true }).catch(() => null);
      if (!rows || typeof designer.photo !== 'function') return fail(503, 'The designer could not be reached just now, so the photo was not changed. Try again in a minute.');
      const row = rows.get(gid);
      if (!row) return fail(409, 'That product is not in the designer (or is there twice), so its photo cannot be changed yet.');
      const got = await designer.photo(gid, buf, PHOTO_TYPES[kind]);
      if (!isReplacedPhoto(got)) throw new Error('unexpected picture address');
      url = got;
      if (!(await setCardPicture(row, gid, url))) {
        await dropUnused(url);
        return fail(502, 'The photo was uploaded but the designer did not keep it, so it was taken back. Try again in a minute.');
      }
      return res.json({ ok: true, to: photoBack((req.query || {}).show, gid, 'ok', `${item.name}: product photo replaced. The product page opens on it, and its card shows it.`) });
    } catch (e) {
      if (e instanceof PictureTooBig) return fail(413, 'That picture is too big for our picture host (over 25 megapixels or 10 MB). Save it smaller, under 4000 pixels wide, and try again.');
      /* Uploaded, then the designer write failed: take the upload back. */
      if (url) await dropUnused(url);
      console.error('gooten photo:', e.message);
      return fail(500, 'The photo was not saved. Try again in a minute.');
    }
  });

  /* Back to the front side's own picture. */
  app.post('/admin/gooten/check/photo/reset', requireAdmin, async (req, res) => {
    const b = req.body || {};
    const gid = String(b.gid || '');
    if (!/^\d{1,9}$/.test(gid) || !ids().has(gid)) return back(res, PATH, 'err', 'That is not one of the chosen Gooten products.');
    const go = (key, msg) => res.redirect(photoBack(b.show, gid, key, msg));
    const item = chosen.find((c) => String(c.id) === gid);
    try {
      const rows = await designerRows({ front: true }).catch(() => null);
      if (!rows) return go('err', 'The designer could not be reached just now, so nothing was changed. Try again in a minute.');
      const row = rows.get(gid);
      if (!row) return go('err', 'That product is not in the designer (or is there twice).');
      if (!isReplacedPhoto(row.thumb)) return go('ok', `${item.name} already shows its original picture.`);
      if (!row.front) return go('err', 'Its original picture is not on file: re-add the product in the designer to make one.');
      if (!(await setCardPicture(row, gid, row.front))) return go('err', 'The designer did not keep the change. Try again in a minute.');
      return go('ok', `${item.name} shows its original picture again.`);
    } catch (e) {
      console.error('gooten photo reset:', e.message);
      return go('err', 'Nothing was changed. Try again in a minute.');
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

module.exports = {
  frontPicture, PICTURE_RE, photoKind, isReplacedPhoto, PHOTO_MAX, CHECKS, KEYS, NOTE_MAX, ensureTable, readChecks, statusOf, parseDecision, askMessage, registerChecks };
