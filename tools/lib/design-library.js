'use strict';

const CHANGES = require('./design-changes');
const SB = require('./send-backs');
const { favorOfProduct } = require('./party-favors');
const KINDS = new Set(['template', 'readymade', 'clipart']);
/* Tiles, not full forms: more designs to a page (owner, 2026-11-23). */
const PAGE_SIZE = 60;
const STYLE = `<style>
.lib-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:12px;margin:12px 0}
.lib-grid .library-card{position:relative;margin:0;padding:10px;min-width:0;display:flex;flex-direction:column}
.lib-grid .library-card:has(.lib-edit[open]){grid-column:1/-1}
.lib-pic{height:140px;display:flex;align-items:center;justify-content:center;background:#e8edf2;border-radius:10px;overflow:hidden}
.lib-pic img{max-width:100%;max-height:100%;object-fit:contain}
.library-card h2{font-size:14px;line-height:1.25;margin:8px 0 2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lib-meta{font-size:12px;margin:0 0 6px;color:#526071}.library-card .warn{font-size:12px;padding:6px 8px;margin:0 0 6px;max-height:6.5em;overflow:auto}
.lib-sel{position:absolute;top:14px;left:14px;margin:0;padding:4px;z-index:2}.lib-sel input{width:20px;height:20px;margin:0}
.lib-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto}.lib-acts .btn,.lib-acts button{padding:6px 10px;font-size:12px;min-height:34px;margin:0}
.lib-acts .lib-delete{color:#b91c1c}.lib-result{font-size:12px;font-weight:600;margin:6px 0 0}.lib-result:empty{display:none}
.lib-edit{margin-top:6px}.lib-edit summary{font-size:12px;cursor:pointer;padding:4px 0}.lib-edit details summary{font-size:14px}
.lib-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:end}.lib-filters label{margin:0}
@media(max-width:600px){.lib-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.lib-pic{height:110px}}
</style>`;
const ITEM_RE = /^(?:template|readymade|clipart)-\d{1,9}$/;
const TOKEN_RE = /^(?:template|readymade|clipart)-\d{1,9}-[a-f0-9]{16}$/;
const DID = { save: 'Saved.', publish: 'Published. Customers can see it.',
  hide: 'Hidden from customers.', archive: 'Archived. It is off the shop and kept here.', changes: 'Sent back for changes.' };
/** A designer thumbnail address, or '': https://design.jtees.net/data/thumbs/<name>.webp only. */
function thumbOf(v) {
  if (typeof v !== 'string' || v.length > 300) return '';
  let u;
  try { u = new URL(v); } catch { return ''; }
  return u.origin === 'https://design.jtees.net' && /^\/data\/thumbs\/[A-Za-z0-9_-]{1,120}\.webp$/.test(u.pathname) && !u.search && !u.hash && !u.username && !u.password ? u.origin + u.pathname : '';
}
function cleanDesignCard(r) {
  if (!r || !KINDS.has(r.kind) || !Number.isSafeInteger(r.id) || r.id < 1) return null;
  let link, image;
  try { link = new URL(r.link); image = new URL(r.image); } catch { return null; }
  if (link.origin !== 'https://design.jtees.net' || link.pathname !== '/editor.php'
      || !/^\d+$/.test(link.searchParams.get('product_base') || '') || image.protocol !== 'https:') return null;
  const expected = r.kind === 'readymade' ? link.searchParams.get('readymade') === String(r.id)
    : link.searchParams.get('library') === r.kind + '-' + r.id;
  if (!expected || [...link.searchParams.keys()].some(k => !['product_base','readymade','library'].includes(k))) return null;
  const mockups = (Array.isArray(r.mockups) ? r.mockups : []).slice(0, 8).filter(v => {
    try { return new URL(v).protocol === 'https:'; } catch { return false; }
  });
  return { id: r.id, kind: r.kind, name: String(r.name || '').slice(0, 120), image: image.href,
    /* The tiles' picture (homepage Ready-Made shelf, design gallery): the
       designer's 560px copy in data/thumbs/ (jt-feed-thumbs.php), else the
       full picture. `image` stays full size for share cards. 2026-12-14. */
    thumb: thumbOf(r.thumb) || image.href,
    link: link.href, mockups, collection: String(r.collection || '').slice(0, 60), featured: r.featured === true,
    /* Still shows the gray "add your photo" box (designer jt_library_gray_photo):
       never on the homepage shelf (tools/lib/home-picks.js). */
    stand_in: r.stand_in === true,
    from_price: typeof r.from_price === 'number' && Number.isFinite(r.from_price) && r.from_price > 0 ? r.from_price : null };
}

/* A design has one Live switch (owner 2026-11-29): a template or ready-made
   is live or hidden. A new import is a hidden design nobody has acted on yet:
   no status, no history (the registrar adds designs hidden), not withdrawn. */
const SWITCHABLE = new Set(['template', 'readymade']);
function isLive(r) { return r.status === 'live'; }
function isNewImport(r) {
  const m = r.settings || {};
  return SWITCHABLE.has(r.kind) && !isLive(r) && !r.withdrawn && !m.status && !(Array.isArray(m.history) && m.history.length);
}
const SHOWN = { live: r => SWITCHABLE.has(r.kind) && isLive(r), hidden: r => SWITCHABLE.has(r.kind) && !isLive(r), new: isNewImport };
function libraryPage(items, query={}) {
  const v=(key,max=100)=>typeof query[key]==='string'?query[key].slice(0,max).trim():'';
  const q=v('q').toLowerCase(),status=v('status'),kind=v('kind'),collection=v('collection',60),item=v('item'),review=v('review')==='1'?'1':'';
  const shown=Object.prototype.hasOwnProperty.call(SHOWN,v('shown'))?v('shown'):'';
  const filtered=items.filter(r=>(!q||(r.name+' '+(r.collection||'')+' '+(r.tags||'')).toLowerCase().includes(q))&&(!status||r.status===status)&&(!kind||r.kind===kind)&&(!collection||r.collection===collection)&&(!item||r.kind+'-'+r.id===item)&&(!review||r.needs_review)&&(!shown||SHOWN[shown](r)));
  filtered.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true})||a.id-b.id);
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)),page=Math.min(pages,Math.max(1,Number.parseInt(v('page'),10)||1));
  /* Every design that matches, on every page, for "Select all that match":
     the bulk switch works past one page, in batches of 100. */
  const switchable=filtered.filter(r=>SWITCHABLE.has(r.kind)).map(r=>r.kind+'-'+r.id);
  return {items:filtered.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE),total:filtered.length,one:!!item,page,pages,q,status,kind,collection,review,shown,switchable};
}

/* Runs in the browser (its source is put into the page). The buttons act where
   they are: they used to load a page holding only that one design, with the
   answer off the top of the screen (owner, 2026-11-23: "nothing happens. It
   just opens a new page"). Without this script the form still posts. */
function libraryPageScript() {
  function say(el, text, bad) { if (!el) return; el.textContent = text; el.style.color = bad ? '#b91c1c' : '#166534'; }
  function post(url, body) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: body.toString() })
      .then(function (r) { return r.json().catch(function () { throw new Error('The answer could not be read. Reload to check before trying again.'); })
        .then(function (b) { if (!r.ok || !b.ok) throw new Error(b.error || 'That did not save. Try again.'); return b; }); }, function () { throw new Error('No connection. Nothing is confirmed; try again.'); });
  }
  var cards = Array.prototype.slice.call(document.querySelectorAll('.library-card'));
  cards.forEach(function (card) {
    var form = card.querySelector('form'), out = card.querySelector('.lib-result');
    if (!form) return;
    var fold = card.querySelector('.lib-edit'), sel = form.querySelector('.lib-product'), list = document.getElementById('lib-products');
    function fill() {
      if (!fold.open || !sel || !list || sel.dataset.full) return;
      sel.dataset.full = '1'; var was = sel.value;
      Array.prototype.forEach.call(list.content.children, function (o) { if (o.value !== was) sel.appendChild(o.cloneNode(true)); });
    }
    if (fold) { fold.addEventListener('toggle', fill); fill(); }
    form.addEventListener('submit', function (e) {
      var btn = e.submitter; if (!btn || btn.name !== 'action') return;
      e.preventDefault();
      var note = form.querySelector('[name="note"]');
      if (btn.value === 'changes' && note && !note.value.trim()) { say(out, 'Write what to change in Review note first.', true); note.focus(); return; }
      var body = new URLSearchParams();
      new FormData(form).forEach(function (v, k) { if (typeof v === 'string' && k !== 'action') body.append(k, v); });
      body.append('action', btn.value);
      var buttons = Array.prototype.filter.call(form.elements, function (x) { return x.tagName === 'BUTTON'; });
      buttons.forEach(function (b) { b.disabled = true; });
      out.style.color = ''; out.textContent = 'Working…';
      post('/admin/design-library', body).then(function (b) {
        say(out, b.message, b.warn);
        var st = card.querySelector('.lib-status'); if (st && b.status) { st.textContent = b.status;
          var q = card.querySelector('.lib-quick'); if (q) { q.value = b.status === 'live' ? 'hide' : 'publish'; q.textContent = b.status === 'live' ? 'Hide' : 'Publish'; } }
        var rv = card.querySelector('.lib-review'); if (rv && b.reviewed) rv.remove();
        if (b.reload) setTimeout(function () { location.reload(); }, 1200);
      }).catch(function (err) { say(out, err.message, true); })
        .then(function () { buttons.forEach(function (b) { b.disabled = false; }); });
    });
  });
  var bulk = document.getElementById('lib-del-all'), all = document.getElementById('lib-all'), msg = document.getElementById('lib-bulk-msg');
  function picked() { return Array.prototype.slice.call(document.querySelectorAll('.lib-pick:checked')).map(function (c) { return c.value; }); }
  /* "Select all that match": every design the filters match, on every page
     (the server lists them in #lib-match-keys). Unticking any box drops it. */
  var match = null, switching = false, onBtn = document.getElementById('lib-on'), offBtn = document.getElementById('lib-off'), matchBtn = document.getElementById('lib-match');
  var KEY = /^(?:template|readymade)-[1-9]\d{0,8}$/;
  function switchKeys() { return (match || picked()).filter(function (k) { return KEY.test(k); }); }
  /* Request changes on many (owner 2026-12-13): templates, ready-mades and clipart, up to 100. */
  var chgBtn = document.getElementById('lib-chg'), chgBox = document.getElementById('lib-chg-box'), chgNote = document.getElementById('lib-chg-note'),
    chgSend = document.getElementById('lib-chg-send'), chgCancel = document.getElementById('lib-chg-cancel'), ANY = /^(?:template|readymade|clipart)-[1-9]\d{0,8}$/;
  function chgKeys() { return (match || picked()).filter(function (k) { return ANY.test(k); }); }
  function count() {
    /* While a switch runs, nothing else in the bar can start (code review 2026-12-02). */
    if (switching) { [bulk, onBtn, offBtn, matchBtn, chgBtn, chgSend].forEach(function (b) { if (b) b.disabled = true; }); return; }
    if (chgBtn) { var c = chgKeys().length; chgBtn.disabled = !c; chgBtn.textContent = c ? 'Request changes (' + c + ')' : 'Request changes'; if (chgSend) chgSend.disabled = !c; if (!c && chgBox) chgBox.hidden = true; }
    if (matchBtn) matchBtn.disabled = false;
    var n = picked().length; clearTimeout(bulk.timer); bulk.disabled = !n; bulk.dataset.sure = '';
    bulk.textContent = n ? 'Delete selected' + (match ? ' on this page' : '') + ' (' + n + ')' : 'Delete selected';
    var k = switchKeys().length;
    [[onBtn, 'Switch on'], [offBtn, 'Switch off']].forEach(function (x) { if (!x[0]) return; clearTimeout(x[0].timer); x[0].dataset.sure = ''; x[0].disabled = !k; x[0].textContent = k ? x[1] + ' (' + k + ')' : x[1]; });
  }
  function nameOf(k) { var c = document.getElementById(k), h = c && c.querySelector('h2'); return h ? h.textContent : k; }
  /* One answer per design, on its own card when it is on this page. */
  function mark(k, status, text, bad) {
    var c = document.getElementById(k); if (!c) return;
    say(c.querySelector('.lib-result'), text, bad);
    if (!status) return;
    c.dataset.status = status; var st = c.querySelector('.lib-status'); if (st) st.textContent = status;
    var q = c.querySelector('.lib-quick'); if (q) { q.value = status === 'live' ? 'hide' : 'publish'; q.textContent = status === 'live' ? 'Hide' : 'Publish'; }
  }
  /* In batches of 100, one after another; a batch that cannot be confirmed
     stops the rest, and says so. */
  function switchAll(keys, on, done) {
    var batches = [], ok = 0, bad = [];
    for (var i = 0; i < keys.length; i += 100) batches.push(keys.slice(i, i + 100));
    function finish(stopped) {
      say(msg, (on ? 'Switched on ' : 'Switched off ') + ok + '.' + (bad.length ? ' ' + bad.length + ' could not be: ' + bad.slice(0, 3).map(function (f) { return f.name + ': ' + f.error; }).join('; ') + (bad.length > 3 ? '…' : '') : '')
        + (stopped ? ' Stopped: ' + stopped + ' Reload to check the rest before trying again.' : ''), bad.length > 0 || !!stopped);
      done();
    }
    (function next(b) {
      if (b >= batches.length) return finish('');
      msg.style.color = ''; msg.textContent = 'Switching ' + (on ? 'on' : 'off') + ' ' + Math.min((b + 1) * 100, keys.length) + ' of ' + keys.length + '…';
      var body = new URLSearchParams(); body.append('items', JSON.stringify(batches[b])); body.append('on', on ? '1' : '0');
      post('/admin/design-library/live', body).then(function (r) {
        r.done.forEach(function (k) { ok++; mark(k, on ? 'live' : 'draft', on ? 'Switched on.' : 'Switched off.', false); });
        r.failed.forEach(function (f) { bad.push({ name: nameOf(f.item), error: f.error }); mark(f.item, null, f.error, true); });
      }).then(function () { next(b + 1); }, function (err) { finish(err && err.message ? err.message : 'The answer could not be read.'); });
    })(0);
  }
  function remove(keys, out, done) {
    out.style.color = ''; out.textContent = 'Deleting…';
    var body = new URLSearchParams(); body.append('items', JSON.stringify(keys));
    post('/admin/design-library/delete', body).then(function (b) {
      b.done.forEach(function (k) { var c = document.getElementById(k); if (c) c.remove(); });
      if (match) match = match.filter(function (k) { return b.done.indexOf(k) === -1; });
      say(msg, 'Deleted ' + b.done.length + '. You can put ' + (b.done.length === 1 ? 'it' : 'them') + ' back under Deleted.' + (b.failed.length ? ' ' + b.failed.length + ' could not be deleted: ' + b.failed[0].error : ''), b.failed.length > 0);
    }).catch(function (err) { say(out, err.message, true); }).then(function () { done(); count(); });
  }
  /* Two presses, no pop-up: the first asks, the second deletes. */
  function sure(b, label, go) {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.dataset.was = b.textContent; b.textContent = label; b.timer = setTimeout(function () { b.dataset.sure = ''; b.textContent = b.dataset.was; }, 5000); return; }
    clearTimeout(b.timer); b.dataset.sure = ''; b.textContent = b.dataset.was; b.disabled = true; go();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.lib-delete'); if (!b) return;
    sure(b, 'Press again to delete', function () { remove([b.dataset.key], b.closest('.library-card').querySelector('.lib-result'), function () { b.disabled = false; }); });
  });
  if (bulk) {
    document.addEventListener('change', function (e) { if (e.target.classList && e.target.classList.contains('lib-pick')) { if (switching) { e.target.checked = !e.target.checked; return; } if (!e.target.checked) match = null; count(); } });
    all.addEventListener('change', function () { if (!all.checked) match = null; document.querySelectorAll('.lib-pick').forEach(function (c) { c.checked = all.checked; }); count(); });
    if (matchBtn) matchBtn.addEventListener('click', function () {
      if (switching) return;
      var list = []; try { list = JSON.parse(document.getElementById('lib-match-keys').textContent); } catch (e) { list = []; }
      match = Array.isArray(list) ? list.filter(function (k) { return typeof k === 'string' && KEY.test(k); }) : [];
      all.checked = true; document.querySelectorAll('.lib-pick').forEach(function (c) { c.checked = true; }); count();
      say(msg, match.length + ' selected, on every page.', false);
    });
    [[onBtn, true], [offBtn, false]].forEach(function (x) {
      var b = x[0], on = x[1]; if (!b) return;
      b.addEventListener('click', function () {
        var keys = switchKeys(); if (!keys.length) return;
        sure(b, 'Press again to switch ' + (on ? 'on ' : 'off ') + keys.length, function () {
          switching = true; count();
          switchAll(keys, on, function () { switching = false; count(); });
        });
      });
    });
    if (chgBtn && chgBox) {
      chgBtn.addEventListener('click', function () { chgBox.hidden = false; chgNote.focus(); });
      chgCancel.addEventListener('click', function () { chgBox.hidden = true; });
      chgSend.addEventListener('click', function () {
        var keys = chgKeys(), note = String(chgNote.value || '').trim();
        if (!keys.length) return;
        if (keys.length > 100) { say(msg, 'Choose up to 100 designs at a time: ' + keys.length + ' are selected.', true); return; }
        if (!note) { say(msg, 'Write what the designer should change first.', true); chgNote.focus(); return; }
        switching = true; count(); msg.style.color = ''; msg.textContent = 'Sending ' + keys.length + ' to the designer…';
        var body = new URLSearchParams(); body.append('items', JSON.stringify(keys)); body.append('note', note);
        post('/admin/design-library/changes', body).then(function (r) {
          r.done.forEach(function (k) { mark(k, 'changes', 'Sent back for changes.', false); });
          r.failed.forEach(function (f) { mark(f.item, null, f.error, true); });
          say(msg, r.message + (r.failed.length ? ' ' + r.failed.length + ' could not be sent back: ' + r.failed.slice(0, 3).map(function (f) { return nameOf(f.item) + ': ' + f.error; }).join('; ') + (r.failed.length > 3 ? '…' : '') : ''), r.warn);
          if (r.done.length) { chgNote.value = ''; chgBox.hidden = true; }
        }).catch(function (err) { say(msg, err.message, true); }).then(function () { switching = false; count(); });
      });
    }
    bulk.addEventListener('click', function () { var keys = picked(); if (!keys.length) return;
      sure(bulk, 'Press again to delete ' + keys.length, function () { remove(keys, msg, function () { all.checked = false; }); }); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.lib-restore'); if (!b) return;
    b.disabled = true;
    var row = b.closest('.library-deleted'), out = row.querySelector('.lib-result');
    var body = new URLSearchParams(); body.append('items', JSON.stringify([b.dataset.token]));
    post('/admin/design-library/restore', body).then(function () { row.querySelector('.lib-note').textContent = 'Back in the library, hidden. Publish it when you are ready.'; b.remove(); })
      .catch(function (err) { b.disabled = false; say(out, err.message, true); });
  });
}

function registerDesignLibrary(app, d) {
  const { requireAdmin, isOwner, adminPage, pageHeader, esc, studioFetch, getCatalog, requireInternalKey,
    notifyAdd, sendEmail, NOTIFY_EMAIL, pool, invalidate, rawBody, designChanges, actor = () => ({ kind: 'owner' }) } = d;
  /* A helper with the design back end sends a design back to the fix list
     (send-backs.js; owner, 2026-12-27), never to the designers as if June had
     asked: they are often the one who would get it. */
  const helper = () => { const a = actor(); return a && a.kind === 'staff' ? a : null; };
  const ON_LIST = 'on the fix list. You will be told when to check again.';
  /* The owner, or a helper the owner gave the design back end (staff.js
     designs.manage, owner 2026-12-21). Every route below checks it. */
  const mayManage = typeof d.mayManageDesigns === 'function' ? d.mayManageDesigns : isOwner;
  const NOT_ON = 'The design library is not switched on for your account.';
  const endpoint = 'https://design.jtees.net/jt-library-admin.php';
  require('./artwork-handoff').queueArtworkHandoff(pool);
  let cache = null, at = 0;
  async function read(publicOnly = false) {
    const r = await studioFetch(endpoint + (publicOnly ? '?view=public' : ''), { timeoutMs: 25000 });
    if (!r.ok) throw new Error('Design library answered HTTP ' + r.status);
    const data = await r.json();
    if (!data.ok || !Array.isArray(data.items)) throw new Error('Invalid design library response');
    return data.items;
  }
  /* `kit`: the occasion kit with this design picked (d.kitLinks, kit.js), on a
     design that is in one. A designer too slow or down only means no button. */
  async function withKits(items){try{const links=typeof d.kitLinks==='function'?await d.kitLinks():null;if(!links||!links.size)return items;return items.map(r=>r.kind!=='clipart'&&links.has(r.id)?{...r,kit:links.get(r.id)}:r);}catch(e){console.error('design-library kits:',e.message);return items;}}
  async function publicRead(){if(!cache||Date.now()-at>60000){cache=await withKits((await read(true)).map(cleanDesignCard).filter(Boolean));at=Date.now();}return cache;}
  require('./public-design-gallery').registerPublicGallery(app,{read:publicRead});
  app.get('/api/design-library', async (_req, res) => {
    try {
      cache=await publicRead();
      /* The homepage shelf's eight (tools/lib/home-picks.js): this week's
         staff picks or the holiday mix. Never fails the feed. */
      const home = typeof d.homeShelf === 'function' ? await d.homeShelf(cache) : null;
      res.set('Cache-Control', 'public, max-age=30').json({ ok: true, items: cache, ...(home ? { home } : {}) });
    } catch (e) { console.error('design-library feed:', e.message); res.status(503).json({ error: 'Designs could not be loaded. Please try again.' }); }
  });
  app.get('/admin/design-library', requireAdmin, async (req, res) => {
    if (!mayManage()) return res.status(403).send(NOT_ON);
    res.set('Cache-Control', 'no-store');
    try {
      if (req.query.view === 'deleted') return res.send(await deletedPage());
      const [items, cat] = await Promise.all([read(), getCatalog()]);
      /* Not the party favors: quote-only sets, nothing the designer opens. */
      const products = (cat.products || []).filter(p => !favorOfProduct(p));
      const pending = items.filter(r => r.status === 'submitted').length;
      const view=libraryPage(items,req.query);
      const pageLink=n=>'/admin/design-library?'+new URLSearchParams({q:view.q,status:view.status,kind:view.kind,collection:view.collection,review:view.review,shown:view.shown,page:String(n)});
      const paging=`<nav aria-label="Library pages"><p>${view.total} matches · Page ${view.page} of ${view.pages} ${view.page>1?`<a class="btn" href="${esc(pageLink(view.page-1))}">Previous</a>`:''} ${view.page<view.pages?`<a class="btn" href="${esc(pageLink(view.page+1))}">Next</a>`:''}</p></nav>`;
      const card = r => {
        const m = r.settings || {}, key = r.kind + '-' + r.id;
        /* Only the chosen product; the whole list is one template, filled in
           when Edit opens, so 60 tiles do not carry 60 copies of it. */
        const mine = products.find(p => Number(p.id) === Number(r.product));
        const opts = mine ? `<option value="${Number(mine.id)}" selected>${esc(mine.name)}</option>` : '<option value="" selected>Choose a product</option>';
        const fid = 'lf-' + key, quick = r.status === 'live' ? ['hide', 'Hide'] : r.image && mine && !r.needs_source ? ['publish', 'Publish'] : null;
        return `<section class="card library-card" data-status="${esc(r.status)}" data-kind="${esc(r.kind)}" data-key="${key}" id="${key}">
          <label class="lib-sel"><input type="checkbox" class="lib-pick" value="${key}" aria-label="Select ${esc(r.name)}"></label>
          <div class="lib-pic">${r.image ? `<img loading="lazy" src="${esc(r.image)}" alt="${esc(r.name)}">` : '<span class="warn">Artwork preview needed</span>'}</div>
          <h2 title="${esc(r.name)}">${esc(r.name)}</h2><p class="lib-meta">${esc(r.kind)} · <strong class="lib-status">${esc(r.status)}</strong></p>
          ${r.needs_source?'<p class="warn">The original source file is missing. Restore or replace it before publishing.</p>':r.designer_edit_required?`<p class="warn lib-review">Waiting on the designer${r.designer_note?': '+esc(r.designer_note):'.'}</p>`:r.needs_review?'<p class="warn lib-review">Check the name and collection, then save.</p>':''}
          <div class="lib-acts">${quick ? `<button form="${fid}" name="action" value="${quick[0]}" class="lib-quick">${quick[1]}</button>` : ''}${r.link ? `<a class="btn btn-ghost" href="${esc(r.link)}" target="_blank" rel="noopener">Open</a>` : ''}<button type="button" class="btn-ghost lib-delete" data-key="${key}">Delete</button></div>
          <p class="lib-result" role="status"></p>
          <details class="lib-edit"${view.one ? ' open' : ''}><summary>Edit and review</summary>
          ${m.submitted_by ? `<p>Submitted by ${esc(m.submitted_by)}</p>` : ''}${m.note ? `<p>${esc(m.note)}</p>` : ''}
          ${r.link ? '<p><a href="' + esc(r.link) + '" target="_blank" rel="noopener">Open in designer / prepare artwork preview</a></p>' : '<p>Choose a compatible default product below.</p>'}
          <div>${(r.mockups || []).slice(0,3).map(src => `<img loading="lazy" src="${esc(src)}" alt="Saved mockup" style="width:64px;height:64px;object-fit:contain">`).join('')}</div>
          <p>${m.master ? `<a href="/admin/design-library/master?kind=${r.kind}&id=${r.id}">Download Affinity master: ${esc(m.master.name)}</a>` : 'No Affinity master attached.'}</p>
          <label>Attach Affinity master (up to 40 MB)<input type="file" class="library-master" data-kind="${r.kind}" data-id="${r.id}" accept=".afdesign,.afphoto,.afpub,.af"></label><p class="library-upload-status" role="status"></p>
          <form method="post" action="/admin/design-library" id="${fid}" novalidate><input type="hidden" name="kind" value="${r.kind}"><input type="hidden" name="id" value="${r.id}">
          <label>Design title<input name="name" maxlength="120" value="${esc(r.name)}" required></label><label>Default product<select name="product" class="lib-product">${opts}</select></label>
          <label>Collection<input name="collection" maxlength="60" value="${esc(m.collection || '')}" placeholder="Christmas, birthdays, family reunions…"></label>
          <label><input type="checkbox" name="featured" value="1"${m.featured ? ' checked' : ''}> Feature on the homepage</label>
          <details><summary>Customer personalization</summary><p>Customers can change every word, picture and color of a design. Untick one to lock it on this design.</p>${[['text','Bracketed text'],['photos','Photo placeholders'],['recolor','Clipart color changes']].map(([key,label])=>`<label><input type="checkbox" name="edit_${key}" value="1"${!m.personalize||m.personalize[key]!==false?' checked':''}> ${label}</label>`).join('')}</details>
          ${(r.mockup_sources||[]).length?`<details><summary>Mockup order</summary><p>Enter the positions in the order they should appear, separated by commas. Blank shows artwork only. Original files are retained.</p>${r.mockup_sources.map((url,i)=>`<span style="display:inline-block;margin:8px"><img loading="lazy" src="${esc(url)}" style="width:64px;height:64px;object-fit:contain" alt="Mockup ${i}"><br>Position ${i}</span>`).join('')}<label>Positions to show<input name="mockup_order" value="${esc((m.mockup_order||r.mockup_sources.map((_,i)=>i)).join(','))}"></label></details>`:''}
          <a href="/admin/studio-controls?tab=uploads&amp;kind=${r.kind}&amp;id=${r.id}">Add a mockup</a>
          <label>Review note<textarea name="note" maxlength="2000">${esc(m.note || '')}</textarea></label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button name="action" value="save">Save settings</button><button name="action" value="publish">Approve and publish</button><button name="action" value="changes">Request changes</button><button name="action" value="hide">Hide</button><button name="action" value="archive">Archive</button></div></form>
          ${m.notify && !m.notify.sent && m.status === 'submitted' ? `<p class="warn">Approval email pending (${Number(m.notify.attempts) || 0} attempts). The submission is saved here.</p>` : ''}</details></section>`;
      };
      res.send(adminPage('Design library', `${pageHeader('Design library', 'Artwork, mockups, approvals and the Live switch in one place. Every design is sold at the regular price.')}${STYLE}
        <template id="lib-products">${products.map(p => `<option value="${Number(p.id)}">${esc(p.name)}</option>`).join('')}</template>
        ${req.query.saved === '1' ? '<div class="ok">Saved and verified.</div>' : ''}
        <div class="card"><strong>${pending} awaiting approval</strong> · ${items.length} designs and cliparts
        <p>Existing screenshots are kept as mockups. Open a design and use “Prepare artwork preview” before publishing.</p>
        <nav class="sc-tabs" aria-label="Design library sections"><a href="/admin/artwork">Artwork workspace & batch previews</a><a href="/admin/design-library?kind=template">Templates</a><a href="/admin/design-library?shown=new">New imports</a><a href="/admin/design-library?shown=live">Live</a><a href="/admin/design-library?shown=hidden">Hidden</a><a href="/admin/design-library?kind=clipart">Clipart</a><a href="/admin/design-library?status=submitted">Awaiting approval</a><a href="/admin/design-library?kind=clipart&amp;review=1">Clipart name review</a><a href="/admin/artwork?missing=1">Missing source files</a><a href="/admin/design-library?view=deleted">Deleted</a></nav><p><a href="/admin/studio-controls">Designer controls</a> · <a href="/admin/design-requests">Design requests and proofs</a> · <a href="/admin/notifications/settings">Notifications</a></p>
        <form method="get" action="/admin/design-library" class="lib-filters">${view.review?'<input type="hidden" name="review" value="1">':''}
        <label>Search artwork<input name="q" type="search" value="${esc(view.q)}" maxlength="100"></label>
        <label>Artwork type<select name="kind"><option value="">All artwork</option>${['template','readymade','clipart'].map(k=>`<option value="${k}"${view.kind===k?' selected':''}>${k}</option>`).join('')}</select></label>
        <label>Status<select name="status"><option value="">All statuses</option>${['submitted','draft','changes','live','archived'].map(k=>`<option${view.status===k?' selected':''}>${k}</option>`).join('')}</select></label>
        <label>Shown<select name="shown"><option value="">Live and hidden</option>${[['live','Live'],['hidden','Hidden'],['new','New imports']].map(([k,t])=>`<option value="${k}"${view.shown===k?' selected':''}>${t}</option>`).join('')}</select></label>
        <label>Collection<select name="collection"><option value="">All collections</option>${[...new Set(items.map(r=>r.collection).filter(Boolean))].sort().map(c=>`<option${view.collection===c?' selected':''}>${esc(c)}</option>`).join('')}</select></label>
        <span><button>Filter artwork</button> <a href="/admin/design-library">Clear filters</a></span></form>
        <a href="/shop-designs" target="_blank" rel="noopener">View customer gallery</a></div>
        <div class="card" id="lib-bulk" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;position:sticky;top:0;z-index:5">
          <label style="display:inline-flex;gap:8px;align-items:center;margin:0"><input type="checkbox" id="lib-all" style="width:auto"> Select all on this page</label>
          ${view.switchable.length ? `<button type="button" id="lib-match" class="btn-ghost">Select all ${view.switchable.length} that match</button>` : ''}
          <button type="button" id="lib-on" disabled>Switch on</button><button type="button" id="lib-off" disabled class="btn-ghost">Switch off</button>
          <button type="button" id="lib-chg" disabled class="btn-ghost">Request changes</button>
          <button type="button" id="lib-del-all" disabled style="background:#b91c1c">Delete selected</button>
          <span id="lib-bulk-msg" role="status"></span>
          <div id="lib-chg-box" hidden style="flex-basis:100%"><label style="margin:0">What should the designer change? <textarea id="lib-chg-note" rows="3" maxlength="2000"></textarea></label>
            <button type="button" id="lib-chg-send">Send to the designer</button> <button type="button" id="lib-chg-cancel" class="btn-ghost">Cancel</button>
            <small style="display:block;margin-top:4px">One task and one email for all of them. Each design goes off the shop and shows Waiting on the designer until it is approved again.</small></div>
          <script type="application/json" id="lib-match-keys">${JSON.stringify(view.switchable).replace(/</g,'\\u003c')}</script></div>${paging}${view.items.length ? `<div class="lib-grid">${view.items.map(card).join('')}</div>` : '<div class="card">No artwork matches these filters.</div>'}${paging}
        <script>document.querySelectorAll('.library-master').forEach(function(input){input.addEventListener('change',function(){var f=input.files[0],msg=input.closest('.library-card').querySelector('.library-upload-status');if(!f)return;if(f.size>40*1024*1024){msg.textContent='The file must be under 40 MB.';return;}input.disabled=true;msg.textContent='Uploading master…';fetch('/admin/design-library/master?kind='+encodeURIComponent(input.dataset.kind)+'&id='+input.dataset.id+'&name='+encodeURIComponent(f.name),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:f}).then(function(r){if(!r.ok)throw new Error('Could not upload the master.');return r.json();}).then(function(){location.reload();}).catch(function(e){input.disabled=false;msg.textContent=e.message;});});});</script><script>(${libraryPageScript.toString()})();</script>`, 'design-library'));
    } catch(e) { console.error('library admin:', e.message); res.status(503).send(adminPage('Design library', '<div class="card"><p>Could not load the design library. Your designs have not been changed.</p><a href="/admin/design-library">Try again</a></div>', 'design-library')); }
  });
  async function deletedPage() {
    const r = await studioFetch(endpoint + '?view=deleted', { timeoutMs: 25000 });
    const b = await r.json();
    if (!r.ok || !b.ok || !Array.isArray(b.items)) throw new Error('Deleted designs could not be read');
    const rows = b.items.filter(x => x && TOKEN_RE.test(x.token)).map(x => `<section class="card library-deleted" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      ${/^https:\/\//.test(x.image || '') ? `<img loading="lazy" src="${esc(x.image)}" alt="" style="width:80px;height:80px;object-fit:contain;background:#e8edf2;border-radius:10px">` : ''}
      <div style="flex:1;min-width:180px"><strong>${esc(x.name || 'Untitled')}</strong><p class="lib-note">${esc(x.kind)} · deleted ${esc(String(x.at || '').slice(0, 10))}</p><p class="lib-result" role="status"></p></div>
      <button type="button" class="lib-restore" data-token="${esc(x.token)}">Restore</button></section>`).join('');
    return adminPage('Deleted designs', `${pageHeader('Deleted designs', 'Off the shop and out of the library. Restoring brings one back hidden.')}
      <p><a href="/admin/design-library">Back to Design library</a></p>${rows || '<div class="card">Nothing is deleted.</div>'}<script>(${libraryPageScript.toString()})();</script>`, 'design-library');
  }
  /* Delete or restore up to 100 at once: a whole page. The studio answers for each one. */
  const bulkRoute = (action) => async (req, res) => {
    if (!mayManage()) return res.status(403).json({ error: NOT_ON });
    res.set('Cache-Control', 'no-store');
    let items = null;
    try { items = JSON.parse(String((req.body || {}).items || '')); } catch { /* refused below */ }
    const ok = action === 'delete' ? ITEM_RE : TOKEN_RE;
    if (!Array.isArray(items) || !items.length || items.length > 100 || items.some(i => typeof i !== 'string' || !ok.test(i)) || Object.keys(req.body).some(k => k !== 'items'))
      return res.status(400).json({ error: 'Choose between 1 and 100 designs.' });
    try {
      const r = await studioFetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ action, items: JSON.stringify(items) }).toString(), timeoutMs: 60000 });
      const b = await r.json();
      cache = null; at = 0; invalidate();
      if (!r.ok || !b.ok || !Array.isArray(b.done)) return res.status(400).json({ error: b.error || 'Nothing was changed. Try again.' });
      const done = b.done.map(x => x.kind + '-' + Number(x.id));
      if (action === 'delete') for (const key of done) await settled(key).catch(e => console.error('library delete clean-up:', e.message));
      res.json({ ok: true, done, failed: (Array.isArray(b.failed) ? b.failed : []).map(f => ({ item: String(f.item), error: String(f.error).slice(0, 200) })) });
    } catch (e) { console.error(`library ${action}:`, e.message); res.status(503).json({ error: 'Could not confirm this. Reload the library to check before trying again.' }); }
  };
  app.post('/admin/design-library/delete', requireAdmin, bulkRoute('delete'));
  app.post('/admin/design-library/restore', requireAdmin, bulkRoute('restore'));
  /* The one Live switch for many designs (owner 2026-11-29: new imports wait
     for it, switched in bulk). Up to 100 a request; the page sends a longer
     selection in batches. The studio answers for each design. */
  const LIVE_KEY = /^(?:template|readymade)-[1-9]\d{0,8}$/;
  app.post('/admin/design-library/live', requireAdmin, async (req, res) => {
    if (!mayManage()) return res.status(403).json({ error: NOT_ON });
    res.set('Cache-Control', 'no-store');
    const b = req.body || {};
    let items = null;
    try { items = JSON.parse(String(b.items || '')); } catch { /* refused below */ }
    if (Object.keys(b).some(k => k !== 'items' && k !== 'on') || (b.on !== '1' && b.on !== '0'))
      return res.status(400).json({ error: 'Say whether to switch the designs on or off.' });
    if (!Array.isArray(items) || !items.length || items.length > 100 || items.some(i => typeof i !== 'string' || !LIVE_KEY.test(i)) || new Set(items).size !== items.length)
      return res.status(400).json({ error: 'Choose between 1 and 100 designs.' });
    try {
      const r = await studioFetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ action: 'live', on: b.on, items: JSON.stringify(items) }).toString(), timeoutMs: 60000 });
      /* The studio was reached, so something may have changed even if its
         answer cannot be read: the cached shop is dropped first. */
      cache = null; at = 0; invalidate();
      const out = await r.json();
      /* All failed is still an answer per design: show each one. */
      if (!out || !Array.isArray(out.done) || !Array.isArray(out.failed)) return res.status(r.ok ? 503 : 400).json({ error: (out && out.error) || 'Nothing was changed. Try again.' });
      const asked = new Set(items);
      const done = out.done.map(String).filter(k => asked.has(k));
      const failed = out.failed.map(f => ({ item: String(f && f.item), error: String((f && f.error) || 'Could not be changed.').slice(0, 200) })).filter(f => asked.has(f.item));
      /* A design the studio did not answer for is said as that, never left out. */
      const answered = new Set([...done, ...failed.map(f => f.item)]);
      for (const k of items) if (!answered.has(k)) failed.push({ item: k, error: 'No answer for this design. Reload to check it.' });
      if (b.on === '1') for (const key of done) await settled(key).catch(e => console.error('library live clean-up:', e.message));
      res.json({ ok: true, done, failed });
    } catch (e) { console.error('library live:', e.message); res.status(503).json({ error: 'Could not confirm this. Reload the library to check before trying again.' }); }
  });
  /** A design that is decided: its approval alert is read and an open change request is closed. */
  async function settled(key, closeTask = true) {
    await pool.query("UPDATE notifications SET read_at=NOW() WHERE recipient='owner' AND kind='library' AND read_at IS NULL AND (ref LIKE $1 OR ref=$2)", [key + ':%', 'poll:' + key]);
    const m = /^(\w+)-(\d+)$/.exec(key);
    if (closeTask) {
      /* First, and on its own: neither list waits on the other. */
      await SB.settle(pool, m[1], m[2], 'The design was approved, archived or deleted').catch(e => console.error('library fix list:', e.message));
      await CHANGES.closeTasks(pool, [CHANGES.refOf(m[1], m[2])]);
    }
  }
  app.post('/admin/design-library', requireAdmin, async (req,res) => {
    /* The page's script asks for JSON and stays where it is; a plain form post
       still gets pages. */
    const json = String((req.headers || {}).accept || '').includes('application/json');
    const refuse = (code, text) => json ? res.status(code).json({ error: text })
      : res.status(code).send(adminPage('Design settings', `<div class="card"><p>${esc(text)}</p><a href="/admin/design-library">Back to library</a></div>`, 'design-library'));
    if (!mayManage()) return json ? refuse(403, NOT_ON) : res.status(403).send(NOT_ON);
    /* No prices: every design is charged the regular price (owner 2026-11-29). */
    const b = req.body || {}, fields = ['kind','id','action','name','product','collection','featured','note','edit_text','edit_photos','edit_recolor','mockup_order'];
    if (!KINDS.has(b.kind) || !/^\d{1,9}$/.test(String(b.id)) || !['save','publish','hide','changes','archive'].includes(b.action)
      || Object.keys(b).some(k=>!fields.includes(k)) || String(b.name || '').length>120 || String(b.note || '').length>2000 || String(b.collection || '').length>60)
      return refuse(400, 'Invalid design settings.');
    if (b.action === 'changes' && !String(b.note || '').trim()) return refuse(400, 'Write what to change in Review note first.');
    const payload = Object.fromEntries(fields.filter(k => b[k] != null).map(k=>[k,String(b[k])]));
    payload.personalize=JSON.stringify({text:b.edit_text==='1',photos:b.edit_photos==='1',recolor:b.edit_recolor==='1'});
    if(b.mockup_order!=null){const parts=String(b.mockup_order).split(',').map(v=>v.trim()).filter(Boolean);if(parts.length>8||parts.some(v=>!/^\d{1,2}$/.test(v)))return refuse(400,'Choose valid mockup positions.');payload.mockup_order=JSON.stringify(parts.map(Number));}
    delete payload.edit_text;delete payload.edit_photos;delete payload.edit_recolor;
    let data;
    try {
      if (b.action === 'publish') {
        const save = await studioFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...payload,action:'save'}).toString()});
        const saved = await save.json(); if (!save.ok || !saved.ok) return refuse(400, saved.error || 'Could not save settings before publishing.');
      }
      const r = await studioFetch(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(payload).toString()});
      data = await r.json(); if (!r.ok || !data.ok) return refuse(400, data.error || 'Could not save this design.');
    } catch(e) { console.error('library save:',e.message); return refuse(503, 'Could not confirm the save. Reload the design library to check before retrying.'); }
    cache=null; at=0; invalidate();
    /* The studio has saved it. What follows only tells people, so a failure
       here is said as that, never as "not saved". */
    let message = DID[b.action], warn = false;
    /* Hide and sell leave a change request open: only publishing, archiving,
       deleting or the designer submitting again answers it. */
    try { if (b.action !== 'save') await settled(b.kind+'-'+b.id, ['publish', 'archive'].includes(b.action)); }
    catch (e) { console.error('library alerts:', e.message); }
    if (b.action === 'changes' && helper()) {
      try {
        await SB.add(pool, [{ kind: b.kind, id: b.id, name: (data.item && data.item.name) || b.name }], String(b.note).trim(), helper());
        message = `Sent back: it is ${ON_LIST}`;
      } catch (e) { console.error('library fix list:', e.message); warn = true; message = 'Sent back for changes, but it did not reach the fix list. Press Request changes again.'; }
    } else if (b.action === 'changes') {
      try {
        const t = await CHANGES.requestChanges(designChanges, { kind: b.kind, id: b.id, name: (data.item && data.item.name) || b.name,
          note: String(b.note).trim(), submittedBy: data.item && data.item.settings && data.item.settings.submitted_by });
        await SB.settle(pool, b.kind, b.id, 'June asked the designer for changes').catch(e => console.error('library fix list:', e.message));
        const who = t.names.join(' and ') || 'the designer';
        warn = !t.told;
        message = !t.told ? 'Sent back for changes, but nobody on the team has Artwork access, so no one was told.'
          : `Sent to ${who}: it is a task on My Day${t.emailed ? ' and an email' : ''}.${t.emailed ? '' : ' No email went out.'}`;
      } catch (e) { console.error('library change request:', e.message); warn = true; message = 'Sent back for changes, but the designer could not be told. Press Request changes again.'; }
    }
    if (json) return res.json({ ok: true, message, warn, status: (data.item && data.item.status) || '', reviewed: !(data.item && data.item.needs_review) });
    res.redirect(303,'/admin/design-library?saved=1&item='+encodeURIComponent(data.item.kind+'-'+b.id));
  });
  /* Request changes on many designs with one note (owner 2026-12-13: "can I
     mass flag them", "one task for all"). Up to 100 a request. The studio
     marks each one as one Request changes does (Waiting on the designer, off
     the shop), then each designer gets ONE task listing theirs and one email
     (design-changes.js requestChangesMany). */
  app.post('/admin/design-library/changes', requireAdmin, async (req, res) => {
    if (!mayManage()) return res.status(403).json({ error: NOT_ON });
    res.set('Cache-Control', 'no-store');
    const b = req.body || {};
    let items = null;
    try { items = JSON.parse(String(b.items || '')); } catch { /* refused below */ }
    const note = String(b.note || '').trim();
    if (Object.keys(b).some(k => k !== 'items' && k !== 'note')) return res.status(400).json({ error: 'Invalid request.' });
    if (!note || note.length > 2000) return res.status(400).json({ error: 'Write what to change, up to 2000 characters.' });
    if (!Array.isArray(items) || !items.length || items.length > 100 || items.some(i => typeof i !== 'string' || !ITEM_RE.test(i)) || new Set(items).size !== items.length)
      return res.status(400).json({ error: 'Choose between 1 and 100 designs.' });
    const done = [], failed = [];
    let next = 0;
    /* Four at a time: each is one design's own save in the studio. */
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
      while (next < items.length) {
        const key = items[next++], [, kind, id] = /^(\w+)-(\d+)$/.exec(key);
        try {
          const r = await studioFetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ kind, id, action: 'changes', note }).toString(), timeoutMs: 25000 });
          const a = await r.json().catch(() => ({}));
          if (!r.ok || !a.ok) { failed.push({ item: key, error: String(a.error || 'Could not be sent back.').slice(0, 200) }); continue; }
          done.push({ key, kind, id: Number(id), name: String((a.item && a.item.name) || ''), submittedBy: a.item && a.item.settings && a.item.settings.submitted_by });
        } catch (e) { console.error('library changes ' + key + ':', e.message); failed.push({ item: key, error: 'No answer for this design. Reload to check it.' }); }
      }
    }));
    /* The studio was reached: the cached shop is dropped even if some failed. */
    cache = null; at = 0; invalidate();
    done.sort((x, y) => items.indexOf(x.key) - items.indexOf(y.key));
    for (const it of done) await settled(it.key, false).catch(e => console.error('library alerts:', e.message));
    let message = 'Nothing was sent back.', warn = failed.length > 0;
    if (done.length) {
      const n = done.length + (done.length === 1 ? ' design' : ' designs');
      if (helper()) {
        try {
          await SB.add(pool, done, note, helper());
          message = `Sent back ${n}, now ${ON_LIST}`;
        } catch (e) { console.error('library fix list (many):', e.message); warn = true; message = `Sent back ${n} for changes, but they did not reach the fix list. Select them and press Request changes again.`; }
      } else try {
        const t = await CHANGES.requestChangesMany(designChanges, { items: done, note });
        for (const it of done) await SB.settle(pool, it.kind, it.id, 'June asked the designer for changes').catch(e => console.error('library fix list:', e.message));
        if (!t.told) { warn = true; message = `Sent back ${n} for changes, but nobody on the team has Artwork access, so no one was told.`; }
        else message = `Sent ${n} to ${t.names.join(' and ') || 'the designer'}: one task on My Day${t.emailed ? ' and an email' : ''}.${t.emailed ? '' : ' No email went out.'}`;
      } catch (e) { console.error('library change request (many):', e.message); warn = true; message = `Sent back ${n} for changes, but the designer could not be told. Select them and press Request changes again.`; }
    }
    res.json({ ok: true, done: done.map(x => x.key), failed, message, warn });
  });
  const masterEndpoint = 'https://design.jtees.net/jt-library-master.php';
  const masterArgs = req => KINDS.has(req.query.kind) && /^\d{1,9}$/.test(String(req.query.id || ''));
  app.get('/admin/design-library/master',requireAdmin,async(req,res)=>{
    if(!mayManage())return res.status(403).send(NOT_ON);
    if(!masterArgs(req))return res.status(400).send('Invalid design.');
    try {const r=await studioFetch(masterEndpoint+'?'+new URLSearchParams({kind:req.query.kind,id:req.query.id}),{timeoutMs:30000});
      if(!r.ok)return res.status(r.status===404?404:503).send('Master file is unavailable.');
      res.set('Cache-Control','no-store').set('X-Content-Type-Options','nosniff').set('Content-Type','application/octet-stream');
      res.set('Content-Disposition',r.headers.get('content-disposition')||'attachment');
      require('node:stream').Readable.fromWeb(r.body).on('error',()=>res.destroy()).pipe(res);
    }catch(e){res.status(503).send('Could not download the master file.');}
  });
  app.post('/admin/design-library/master',requireAdmin,rawBody({type:'application/octet-stream',limit:'40mb'}),async(req,res)=>{
    if(!mayManage())return res.status(403).json({error:NOT_ON});
    if(!masterArgs(req)||!Buffer.isBuffer(req.body)||!req.body.length||req.body.length>40*1024*1024
      ||!/^[A-Za-z0-9_. -]{1,100}\.(afdesign|afphoto|afpub|af)$/i.test(String(req.query.name||'')))return res.status(400).json({error:'Choose a valid Affinity file up to 40 MB.'});
    try {const r=await studioFetch(masterEndpoint+'?'+new URLSearchParams({kind:req.query.kind,id:req.query.id,name:req.query.name}),{method:'POST',headers:{'Content-Type':'application/octet-stream','Content-Length':String(req.body.length)},body:req.body,timeoutMs:60000});
      if(!r.ok)throw new Error('Master upload failed');res.set('Cache-Control','no-store').json(await r.json());
    }catch(e){res.status(503).json({error:'Could not upload the master. Please retry.'});}
  });
  /* Who the owner gave the design back end (staff.js designs.manage), for
     design.jtees.net (jt-promote.php jt_is_designs_manager): read with the
     internal key every 5 minutes, so the owner's tools there follow the
     switch on /admin/staff. Hashes of the emails, never the emails: the
     designer only needs to match its own signed-in customer. */
  app.get('/api/designer-managers', requireInternalKey, async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (typeof d.designsManagerHashes !== 'function') return res.status(503).json({ error: 'Could not check' });
    try {
      const list = await d.designsManagerHashes();
      if (!Array.isArray(list) || list.some(h => typeof h !== 'string' || !/^[a-f0-9]{64}$/.test(h))) throw new Error('bad list');
      res.json({ ok: true, managers: list });
    } catch (e) { console.error('designer managers:', e.message); res.status(503).json({ error: 'Could not check' }); }
  });
  app.post('/api/library-submission', requireInternalKey, async(req,res)=>{
    const b=req.body||{};
    if (!KINDS.has(b.kind) || !Number.isSafeInteger(b.id) || b.id<1 || !Number.isSafeInteger(b.revision) || b.revision<1
        || typeof b.name!=='string' || b.name.length>120 || String(b.submitted_by||'').length>254
        || Object.keys(b).some(k=>!['kind','id','revision','name','submitted_by'].includes(k))) return res.status(400).json({error:'Invalid submission'});
    const ref=b.kind+'-'+b.id+':'+b.revision, link='/admin/design-library?item='+b.kind+'-'+b.id;
    try {
      /* Submitted again: the change request on it is answered. */
      await CHANGES.closeTasks(pool, [CHANGES.refOf(b.kind, b.id)]).catch(e => console.error('library change task:', e.message));
      await SB.settle(pool, b.kind, b.id, 'Submitted again', { announce: true }).catch(e => console.error('library fix list:', e.message));
      await notifyAdd([{recipient:'owner',kind:'library',ref,title:'Design awaiting approval: '+b.name,link}]);
      const {rows:[n]}=await pool.query("SELECT id,emailed_at FROM notifications WHERE recipient='owner' AND kind='library' AND ref=$1",[ref]);
      if (!n) throw new Error('Notification was not saved');
      const {rows:prefs}=await pool.query("SELECT email FROM notification_prefs WHERE reader='owner' AND kind='library'");
      if (!n.emailed_at && require('./notifications').emailOn('library', prefs.length ? { library: prefs[0].email } : {})) {
        const {rows:claimed}=await pool.query('UPDATE notifications SET emailed_at=NOW() WHERE id=$1 AND emailed_at IS NULL RETURNING id',[n.id]);
        if(claimed.length)try {
        await sendEmail({to:NOTIFY_EMAIL,promo:false,urgent:true,subject:'Design awaiting approval: '+b.name,
          html:`<p>${esc(b.name)} is ready for review${b.submitted_by?' from '+esc(b.submitted_by):''}.</p><p><a href="https://www.jtees.net${link}">Review in your June’s Tees dashboard</a></p>`});
        }catch(e){await pool.query('UPDATE notifications SET emailed_at=NULL WHERE id=$1',[n.id]);throw e;}
      }
      res.json({ok:true});
    } catch(e) { console.error('library notification:',e.message);res.status(503).json({error:'Notification could not be delivered; retry required'}); }
  });
  /* The live designs, as customers see them (60 s cache): Homepage picks reads
     the same list the homepage does. */
  return { publicRead };
}
module.exports = { cleanDesignCard, libraryPage, libraryPageScript, registerDesignLibrary };

