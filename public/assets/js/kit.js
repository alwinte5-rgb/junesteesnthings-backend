/* The occasion toolkit page (/kit; staff preview /admin/kit). Built by
 * tools/lib/kit-page.js; data and prices from tools/lib/kit.js.
 *
 *   1. occasion cards  2. that occasion's designs (or "Design it for me")
 *   3. the occasion's own questions, asked once
 *   4. products, each with its "from" price, and the kit's price worked out
 *      by the SERVER (POST <api>/price) as the customer builds it: this page
 *      never adds up money itself, so what it shows is what the quote charges.
 *
 * Everything the feed or the server sends goes in as text (textContent),
 * never as HTML. ?o=<occasion> opens that occasion's card, and &d=<design>
 * (a design's "Build a kit with this design" button) picks that design.
 *
 * The same kit is built into an event page under its hero (kit-page.js
 * embedHtml; owner, 2026-12-13: "so they can use it directly without
 * leaving"): there the root names the page's occasions (data-occasions, its
 * own first) and step 1 offers only those, the page's own already picked; a
 * page with one occasion hides step 1 (data-single). The address is left as
 * it is, and the first press in the kit counts as opening it (kit_open), once
 * a page, as a press on the page's kit buttons does (analytics.js).
 *
 *   Photos (in step 2) go straight to Cloudinary, signed into the quote
 *   page's folder, and each picked product says whether they are sharp
 *   enough for it, in the designer's own words (php_connector.php
 *   jt_print_quality): the size a photo prints on each product comes with
 *   the products (tools/lib/kit.js PRODUCTS photo/print/dpi), or from the
 *   picked design's own photo spot when it was made for that product.
 *
 *   5. their details and "Get my quote": POST <api>/order makes the quote
 *      (tools/lib/kit.js placeOrder) and the page opens it at /q/<code>,
 *      where they pay the deposit or in full; or, when the shop must price it
 *      by hand, says so. The human check is the quote form's: a fresh token
 *      for every attempt.
 */
(function () {
  'use strict';
  var root = document.getElementById('kit');
  if (!root || !window.fetch) return;
  var API = root.getAttribute('data-api');
  /* Built into an event page: its occasions, its own first. */
  var ONLY = (root.getAttribute('data-occasions') || '').split(',').filter(Boolean);
  var EMBED = ONLY.length > 0;
  var SHIFT = root.hasAttribute('data-single') ? 1 : 0;
  var stepName = function (n) { return 'step ' + (n - SHIFT); };
  var IMG = /^https:\/\/(design\.jtees\.net|res\.cloudinary\.com)\/[^\s"'<>]*$/;
  var MAX_QTY = 500;   // the server's own, from its rules once loaded
  var PAGE = 24;
  var KIND_NAMES = { apparel: 'Shirts', yard_sign: 'Yard signs', stole: 'Stoles', banner: 'Banners', big_head: 'Big heads',
    button: 'Buttons', mug: 'Tumblers', favor: 'Party favors', sticker: 'Stickers', paddle_fan: 'Paddle fans', sign: 'Signs', canvas: 'Canvas' };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var $ = function (id) { return document.getElementById(id); };

  var S = { data: null, rules: null, occ: null, kind: 'all', shown: PAGE, design: null, answers: {}, picks: {}, order: [], seq: 0, timer: 0, sent: '',
    photos: [], files: {}, favorBase: '', favorKind: '', pack: '', dropped: [] };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
  function money(n) {
    var s = (Math.round(Number(n) * 100) / 100).toFixed(2);
    return '$' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function kindName(k) { return has(KIND_NAMES, k) ? KIND_NAMES[k] : 'Other'; }

  /* ── Step 1: occasions ── */
  function load() {
    fetch(API, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (d) {
        if (!d || !Array.isArray(d.occasions) || !Array.isArray(d.products)) throw new Error('bad answer');
        var occs = !EMBED ? d.occasions : ONLY.map(function (k) { return d.occasions.filter(function (o) { return o && o.key === k; })[0]; })
          .filter(Boolean);
        if (!occs.length) throw new Error('no occasion');
        S.data = { occasions: occs, designs: Array.isArray(d.designs) ? d.designs : [], products: d.products,
          packages: Array.isArray(d.packages) ? d.packages : [], byKey: {} };
        d.products.forEach(function (p) { if (p && typeof p.key === 'string') S.data.byKey[p.key] = p; });
        S.rules = d.rules && typeof d.rules === 'object' ? d.rules : null;
        if (S.rules && S.rules.maxQty > 0) MAX_QTY = S.rules.maxQty;
        drawRules();
        drawOccasions();
        var q = new URLSearchParams(EMBED ? '' : location.search), want = EMBED ? ONLY[0] : q.get('o');
        var found = want ? S.data.occasions.filter(function (o) { return o.key === want; })[0] : null;
        /* A link to an occasion opens that one, with what was kept of it. */
        var kept = readKept(found ? found.key : ''), back = kept ? S.data.occasions.filter(function (o) { return o.key === kept.occ; })[0] : null;
        if (back) restore(kept, back);
        else if (found) pickOccasion(found, false);
        if (found && /^\d{1,9}$/.test(q.get('d') || '')) openDesign(Number(q.get('d')));
      })
      .catch(function () {
        var box = $('kit-occasions');
        clear(box);
        /* A page with one occasion hides step 1: show the message there alone. */
        var step = $('kit-occ');
        if (step.hidden) {
          step.hidden = false;
          Array.prototype.forEach.call(step.querySelectorAll('.kt-num, h2'), function (x) { x.hidden = true; });
        }
        box.appendChild(el('p', 'kt-err', 'The kit builder is not available right now. Please call or text us at (773) 900-4592 and we will build your kit with you.'));
      });
  }

  /* The kit survives a refresh and the Back button (from their quote, say):
     kept in this tab only (sessionStorage), gone when it closes. Their name,
     phone and email are never kept. Everything read back is checked again
     here, and by the server on every price and order. */
  var KEEP = 'jt-kit:' + API + ':' + ONLY.join(',');
  var finished = false;
  /* One kit kept for each occasion, so opening another never loses the first;
     KEEP itself names the last one. */
  function keep() {
    if (!S.occ || finished) return;
    var files = {};
    Object.keys(S.files).forEach(function (k) { var f = S.files[k]; if (f && f.state === 'ok') files[k] = { name: f.name, url: f.url }; });
    try {
      sessionStorage.setItem(KEEP, S.occ.key);
      sessionStorage.setItem(KEEP + ':' + S.occ.key, JSON.stringify({ occ: S.occ.key, design: S.design === 'custom' ? 'custom' : S.design ? S.design.id : null,
        answers: S.answers, files: files, picks: S.picks, order: S.order, pack: S.pack,
        photos: photosReady().map(function (x) { return { name: x.name, url: x.url, w: x.w, h: x.h }; }) }));
    } catch (e) { /* storage off or full: the page works without it */ }
  }
  function readKept(occ) {
    try {
      var k = JSON.parse(sessionStorage.getItem(KEEP + ':' + (occ || sessionStorage.getItem(KEEP))) || 'null');
      return k && typeof k === 'object' && typeof k.occ === 'string' ? k : null;
    } catch (e) { return null; }
  }
  function restore(k, occ) {
    var str = function (v, n) { return typeof v === 'string' ? v.slice(0, n) : ''; };
    var obj = function (v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
    var num = function (v) { return typeof v === 'number' && v > 0 && isFinite(v) ? Math.floor(v) : 0; };
    var files = obj(k.files), answers = obj(k.answers), picks = obj(k.picks);
    (occ.questions || []).forEach(function (q) {
      if (q.type === 'file') {
        var f = has(files, q.key) ? obj(files[q.key]) : {};
        if (typeof f.url === 'string' && CLD.test(f.url)) {
          S.files[q.key] = { name: str(f.name, 120) || 'file', state: 'ok', url: f.url, w: 0, h: 0, why: '' };
          S.answers[q.key] = f.url;
        }
      } else if (has(answers, q.key) && str(answers[q.key], q.max || 80)) S.answers[q.key] = str(answers[q.key], q.max || 80);
    });
    (Array.isArray(k.order) ? k.order : []).forEach(function (key) {
      var p = typeof key === 'string' ? prodOf(key) : null;
      if (!p || has(S.picks, key) || !has(picks, key)) return;
      var was = obj(picks[key]), sizes = {};
      (p.sizeList || []).forEach(function (s) { var n = num(obj(was.sizes)[s.size]); if (n) sizes[s.size] = n; });
      S.picks[key] = { qty: num(was.qty), sizes: sizes };
      if (num(was.want)) S.picks[key].want = num(was.want);
      if ((p.colorList || []).some(function (c) { return c.name === was.color; })) S.picks[key].color = was.color;
      S.order.push(key);
    });
    (Array.isArray(k.photos) ? k.photos : []).slice(0, maxPhotos()).forEach(function (x) {
      if (x && typeof x.url === 'string' && CLD.test(x.url)) S.photos.push({ name: str(x.name, 120) || 'photo', state: 'ok', url: x.url, w: num(x.w), h: num(x.h), why: '' });
    });
    pickOccasion(occ, false);
    S.pack = str(k.pack, 40);
    S.design = k.design === 'custom' ? 'custom' : designBy(k.design);
    drawDesigns(); drawProducts(); drawPhotos(); price();
  }
  window.addEventListener('pagehide', keep);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') keep(); });

  /* The kit's rules in words, from the numbers the server prices with. */
  function drawRules() {
    var r = S.rules;
    if (!r || !(r.pct > 0) || !(r.min > 1)) return;
    $('kit-build-lead').textContent = 'Add what you need. Pick ' + r.min + ' or more different products and the items are ' + r.pct + '% off. ' +
      (r.setup > 0 ? 'One ' + money(r.setup) + ' setup fee' : 'One setup fee') + ' puts your design on everything' +
      (r.custom > 0 ? ' (Design it for me is ' + money(r.custom) + ')' : '') + '. Party favor sets include their design.';
  }

  function drawOccasions() {
    var box = $('kit-occasions');
    clear(box);
    S.data.occasions.forEach(function (o) {
      var b = el('button', 'kt-occ');
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('data-occ', o.key);
      b.appendChild(el('b', null, o.name));
      b.appendChild(el('span', null, o.designs > 0 ? o.designs + (o.designs === 1 ? ' design' : ' designs') : 'We design it with you'));
      b.addEventListener('click', function () { pickOccasion(o, true); });
      box.appendChild(b);
    });
  }

  function pickOccasion(o, scroll) {
    if (S.occ && S.occ.key === o.key) { if (scroll) $('kit-des').scrollIntoView(); return; }
    S.occ = o; S.kind = 'all'; S.shown = PAGE; S.design = null; S.favorBase = ''; S.favorKind = ''; S.pack = '';
    /* Each occasion has its own products: a pick another one offered goes. */
    var on = offered();
    S.dropped = [];
    S.order = S.order.filter(function (k) {
      if (has(on, k)) return true;
      var p = prodOf(k);
      if (p) S.dropped.push(p.label);
      delete S.picks[k];
      return false;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.kt-occ'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-occ') === o.key ? 'true' : 'false');
    });
    if (!EMBED) try {
      var u = new URL(location.href);
      u.searchParams.set('o', o.key);
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) { /* the address only helps a refresh; the page works without it */ }
    ['kit-des', 'kit-info', 'kit-build', 'kit-send-step'].forEach(function (id) { $(id).hidden = false; });
    drawKinds(); drawDesigns(); drawQuestions(); drawProducts(); price();
    if (scroll) $('kit-des').scrollIntoView();
  }

  /* ── Step 2: designs ── */
  function occDesigns() {
    return S.data.designs.filter(function (d) {
      return d && d.occasion === S.occ.key && typeof d.image === 'string' && IMG.test(d.image);
    });
  }
  /* A design by its number, or null. One color of a design (its card lists
     them) is the card under that color's number and name, from then on: the
     server's twin is tools/lib/kit.js inColor. */
  function designBy(id) {
    var found = null;
    occDesigns().some(function (x) {
      var own = x.card || { id: x.id, name: x.name }, as = own.id === id ? own : null;
      if (!as) (Array.isArray(x.colors) ? x.colors : []).some(function (c) {
        if (c && c.id === id) as = { id: c.id, name: c.name ? own.name + ', ' + c.name : own.name };
        return !!as;
      });
      /* Always from the card's own name, so a second color never adds to the first. */
      if (as) { x.card = own; x.id = as.id; x.name = as.name; found = x; }
      return !!as;
    });
    return found;
  }
  /* Opened from a design's own button: that design picked, first in the list.
     The number leaves the address, so a refresh keeps a later change of mind. */
  function openDesign(id) {
    var d = designBy(id), all = S.data.designs;
    if (d) {
      all.splice(all.indexOf(d), 1); all.unshift(d);
      S.kind = 'all'; drawKinds(); pickDesign(d);
    }
    try {
      var u = new URL(location.href);
      u.searchParams.delete('d');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) { /* only the address */ }
  }
  function drawKinds() {
    var box = $('kit-kinds');
    clear(box);
    var count = {}, list = occDesigns();
    list.forEach(function (d) { count[d.kind] = (count[d.kind] || 0) + 1; });
    var kinds = Object.keys(count);
    if (kinds.length < 2) return;
    [['all', 'All (' + list.length + ')']].concat(kinds.map(function (k) { return [k, kindName(k) + ' (' + count[k] + ')']; }))
      .forEach(function (x) {
        var c = el('button', 'kt-chip', x[1]);
        c.type = 'button';
        c.setAttribute('aria-pressed', S.kind === x[0] ? 'true' : 'false');
        c.addEventListener('click', function () {
          S.kind = x[0]; S.shown = PAGE;
          Array.prototype.forEach.call(box.children, function (b) { b.setAttribute('aria-pressed', b === c ? 'true' : 'false'); });
          drawDesigns();
        });
        box.appendChild(c);
      });
  }
  function drawDesigns() {
    var box = $('kit-designs');
    clear(box);
    var own = el('button', 'kt-des');
    own.type = 'button';
    own.setAttribute('aria-pressed', S.design === 'custom' ? 'true' : 'false');
    var im = el('span', 'kt-im kt-own', '✏️');
    im.setAttribute('aria-hidden', 'true');
    own.appendChild(im);
    var dn = el('span', 'kt-dn', 'Design it for me');
    dn.appendChild(el('span', 'kt-dk', 'We make yours with you' + (S.rules && S.rules.custom > 0 ? ' · ' + money(S.rules.custom) : '')));
    own.appendChild(dn);
    own.addEventListener('click', function () { pickDesign('custom'); });
    box.appendChild(own);
    var list = occDesigns().filter(function (d) { return S.kind === 'all' || d.kind === S.kind; });
    list.slice(0, S.shown).forEach(function (d) {
      var b = el('button', 'kt-des');
      b.type = 'button';
      b.setAttribute('aria-pressed', S.design === d ? 'true' : 'false');
      var wrap = el('span', 'kt-im');
      var img = document.createElement('img');
      /* The small copy; the full picture if that one is gone. */
      var small = typeof d.thumb === 'string' && IMG.test(d.thumb) ? d.thumb : '';
      if (small) img.onerror = function () { img.onerror = null; img.src = d.image; };
      img.alt = d.name || 'Design'; img.loading = 'lazy'; img.decoding = 'async'; img.src = small || d.image;
      wrap.appendChild(img);
      b.appendChild(wrap);
      var n = el('span', 'kt-dn', d.name || 'Design');
      n.appendChild(el('span', 'kt-dk', kindName(d.kind)));
      b.appendChild(n);
      b.addEventListener('click', function () { pickDesign(d); });
      box.appendChild(b);
    });
    var more = $('kit-more');
    more.hidden = list.length <= S.shown;
    more.onclick = function () { S.shown += PAGE; drawDesigns(); };
  }
  function pickDesign(d) {
    var first = !S.design;
    S.design = d;
    drawDesigns();
    drawProducts();
    drawChecks();
    /* Keep the keyboard on the card just picked; move on to the details only
       after the first pick, so comparing designs never jumps the page. */
    var on = document.querySelector('.kt-des[aria-pressed="true"]');
    if (on) on.focus({ preventScroll: true });
    if (first) $('kit-info').scrollIntoView();
    price();   // "Design it for me" carries its own fee
  }

  /* ── Step 3: details ── */
  function drawQuestions() {
    var box = $('kit-questions');
    clear(box);
    (S.occ.questions || []).forEach(function (q) {
      if (q.type === 'file') { box.appendChild(fileQuestion(q)); return; }
      var l = el('label', null, q.label);
      var i = document.createElement('input');
      i.type = q.type === 'date' ? 'date' : 'text';
      i.name = 'q_' + q.key;
      if (i.type === 'text') i.maxLength = q.max || 80;
      if (has(S.answers, q.key)) i.value = S.answers[q.key];
      if (q.key === 'need_by') i.min = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      i.addEventListener('input', function () { S.answers[q.key] = i.value.slice(0, q.max || 80); });
      l.appendChild(i);
      box.appendChild(l);
    });
  }

  /* A question answered with a file (the school mascot; owner, 2026-12-14:
     "Make the field manatory"): uploaded straight to the shop's Cloudinary
     like the photos, its link the answer. Logos come as drawings too, so
     PDF, SVG, AI and EPS are taken besides pictures (the server's own list,
     tools/lib/quote-photos.js). */
  var FILE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'svg', 'pdf', 'ai', 'eps'];
  function fileThumb(url) {
    if (!/\/image\/upload\//.test(url)) return '';
    var t = url.replace('/image/upload/', '/image/upload/c_fit,w_112,h_112,q_auto,f_auto,pg_1/');
    return /\.(jpe?g|png|webp)$/i.test(t) ? t : t.replace(/\.[A-Za-z0-9]+$/, '.jpg');
  }
  function fileQuestion(q) {
    var f = has(S.files, q.key) ? S.files[q.key] : null;
    var w = el('div', 'kt-file');
    w.setAttribute('data-q', q.key);
    w.appendChild(el('span', 'kt-flabel', q.label + (q.required ? ' (required)' : '')));
    var row = el('div', 'kt-frow');
    if (f && f.state === 'ok') {
      var t = fileThumb(f.url);
      if (t) { var img = document.createElement('img'); img.src = t; img.alt = ''; img.onerror = function () { img.hidden = true; }; row.appendChild(img); }
      row.appendChild(el('span', 'kt-fname', '✓ ' + f.name));
    } else if (f && f.state === 'up') row.appendChild(el('span', 'kt-fname', 'Uploading ' + f.name + '…'));
    else if (f && f.state === 'fail') row.appendChild(el('span', 'kt-fname bad', f.name + ': ' + f.why));
    var b = el('button', 'kt-btn alt', f && f.state === 'ok' ? 'Change' : 'Upload');
    b.type = 'button';
    b.disabled = !!(f && f.state === 'up');
    b.setAttribute('aria-label', (f && f.state === 'ok' ? 'Change your ' : 'Upload your ') + q.label.toLowerCase());
    var input = document.createElement('input');
    input.type = 'file'; input.hidden = true;
    input.accept = FILE_EXT.map(function (e) { return '.' + e; }).join(',');
    b.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      input.value = '';
      if (file) uploadAnswer(q, file);
    });
    row.appendChild(b);
    w.appendChild(row);
    w.appendChild(input);
    w.appendChild(el('p', 'kt-hint', 'A logo or a clear picture: JPG, PNG, PDF, SVG or AI, under 10 MB.'));
    return w;
  }
  function redrawFile(q) {
    var old = document.querySelector('#kit-questions [data-q="' + q.key + '"]');
    if (!old) return;
    var next = fileQuestion(q);
    old.parentNode.replaceChild(next, old);
  }
  function uploadAnswer(q, file) {
    var name = String(file.name || 'file').slice(0, 120);
    var ext = (name.split('.').pop() || '').toLowerCase();
    var x = { name: name, state: 'up', url: '', w: 0, h: 0, why: '' };
    delete S.answers[q.key];
    S.files[q.key] = x;
    if (FILE_EXT.indexOf(ext) < 0) { x.state = 'fail'; x.why = 'send a JPG, PNG, PDF, SVG or AI file'; }
    else if (file.size > PHOTO_MAX_BYTES) { x.state = 'fail'; x.why = 'the file must be under 10 MB'; }
    redrawFile(q);
    if (x.state !== 'up') return;
    signUpload(Math.round(Date.now() / 1000)).then(function (got) {
      return upload(x, file, got.sig, got.c).catch(function (e) {
        x.state = 'fail';
        x.why = e && e.message === 'rejected' ? 'the upload was refused; try a PNG or JPG' : 'it did not upload; try again';
      });
    }, function () {
      x.state = 'fail';
      x.why = 'our upload service is down right now; text it to us at (773) 900-4592';
    }).then(function () {
      if (S.files[q.key] !== x) return;    // another file was picked meanwhile
      if (x.state === 'ok') S.answers[q.key] = x.url;
      redrawFile(q);
    });
  }

  /* ── Step 4: products and the price ── */
  function prodOf(key) { return S.data && has(S.data.byKey, key) ? S.data.byKey[key] : null; }
  /* The products this occasion offers (the server's own list). */
  function offered() {
    var on = {};
    (S.occ && Array.isArray(S.occ.products) ? S.occ.products : []).forEach(function (k) { on[k] = true; });
    return on;
  }
  function removePick(key) {
    delete S.picks[key];
    S.order = S.order.filter(function (k) { return k !== key; });
  }
  function designKinds() {
    var k = {};
    if (S.design && S.design !== 'custom') k[S.design.kind] = true;
    return k;
  }
  function drawProducts() {
    var box = $('kit-products');
    clear(box);
    var mine = designKinds();
    var withDesigns = {};
    occDesigns().forEach(function (d) { withDesigns[d.kind] = true; });
    var on = offered();
    var list = S.data.products.filter(function (p) { return !p.favor && has(on, p.key); }).sort(function (a, b) {
      var sa = (has(mine, a.kind) ? 2 : 0) + (has(withDesigns, a.kind) ? 1 : 0);
      var sb = (has(mine, b.kind) ? 2 : 0) + (has(withDesigns, b.kind) ? 1 : 0);
      return sb - sa;
    });
    /* Said, never silent: what another occasion's kit held that this one does not offer. */
    if (S.dropped && S.dropped.length) {
      box.appendChild(el('p', 'kt-note kt-dropped', 'Not in the ' + S.occ.name + ' kit, so taken out: ' + S.dropped.join(', ') + '.'));
    }
    list.forEach(function (p) { box.appendChild(productCard(p, has(mine, p.kind))); });
    drawFavors();
    drawPackages();
  }

  /* The party favors, one dropdown (owner, 2026-12-14: "a dropdown list for
     these so they dont list them all each in a seperate colum. Only display
     image if selected. show filled and unfilled"): pick a favor, then filled
     or unfilled where it comes both ways, then add it. The ones added are
     listed below with their number of sets. */
  function drawFavors() {
    var box = $('kit-favors');
    if (!box) return;
    clear(box);
    var on = offered();
    var list = S.data.products.filter(function (p) { return p.favor && has(on, p.key); });
    box.hidden = !list.length;
    if (!list.length) return;
    box.appendChild(el('h3', null, 'Party favors'));
    box.appendChild(el('p', 'kt-note', 'Sold in sets, each with your design on it. Choose a favor, then filled (we add the treats) or unfilled (you add them).'));
    var bases = [], byBase = {};
    list.forEach(function (p) {
      var b = typeof p.base === 'string' && p.base ? p.base : p.key;
      if (!has(byBase, b)) { byBase[b] = {}; bases.push(b); }
      byBase[b][p.filled ? 'filled' : 'plain'] = p;
    });
    var sel = document.createElement('select');
    sel.id = 'kit-favor-pick';
    sel.setAttribute('aria-label', 'Choose a party favor');
    var first = document.createElement('option');
    first.value = ''; first.textContent = 'Choose a party favor…';
    sel.appendChild(first);
    bases.forEach(function (b) {
      var v = byBase[b].plain || byBase[b].filled;
      var o = document.createElement('option');
      o.value = b; o.textContent = String(v.label || '').replace(/, filled$/, '');
      sel.appendChild(o);
    });
    sel.value = has(byBase, S.favorBase) ? S.favorBase : '';
    box.appendChild(sel);
    var detail = el('div', 'kt-fav');
    box.appendChild(detail);
    var drawDetail = function () {
      clear(detail);
      S.favorBase = sel.value;
      if (!sel.value || !has(byBase, sel.value)) return;
      var v = byBase[sel.value];
      var ways = [];
      if (v.plain) ways.push(['plain', v.plain]);
      if (v.filled) ways.push(['filled', v.filled]);
      var chosen = (S.favorKind && v[S.favorKind]) || ways[0][1];
      /* Its picture only once chosen: the design on it, where the designer
         has a photo of the favor (none yet: the card says nothing then). */
      var d = S.design && S.design !== 'custom' ? S.design : null;
      if (d && typeof d.image === 'string' && IMG.test(d.image) && mockupOk(chosen.mockup)) {
        detail.appendChild(mockup(chosen.mockup, d.image, (d.name || 'Your design') + ' on ' + chosen.label));
      }
      if (chosen.blurb) detail.appendChild(el('p', 'kt-note', chosen.blurb));
      var g = el('div', 'kt-fkind');
      g.setAttribute('role', 'radiogroup');
      g.setAttribute('aria-label', 'Filled or unfilled');
      ways.forEach(function (w) {
        var lab = el('label');
        var r = document.createElement('input');
        r.type = 'radio'; r.name = 'kit-favor-kind'; r.value = w[0]; r.checked = w[1] === chosen;
        r.addEventListener('change', function () { S.favorKind = w[0]; drawDetail(); });
        lab.appendChild(r);
        lab.appendChild(el('span', null, (w[0] === 'filled' ? 'Filled: we add the treats' : 'Unfilled: printed, you add the treats') + ' · ' +
          (typeof w[1].from === 'number' && w[1].from > 0 ? 'from ' + money(w[1].from) + ' a set' : 'priced on your quote')));
        g.appendChild(lab);
      });
      detail.appendChild(g);
      var inKit = has(S.picks, chosen.key);
      var add = el('button', 'kt-btn' + (inKit ? ' alt' : ''), inKit ? 'In your kit ✓' : 'Add to kit');
      add.type = 'button';
      add.disabled = inKit;
      add.addEventListener('click', function () {
        if (has(S.picks, chosen.key)) return;
        S.picks[chosen.key] = { qty: 1, sizes: {} };
        S.order.push(chosen.key);
        drawFavors();
        var again = $('kit-favor-pick');
        if (again) again.focus({ preventScroll: true });
        price();
      });
      detail.appendChild(add);
    };
    sel.addEventListener('change', function () { S.favorKind = ''; drawDetail(); });
    drawDetail();
    var mine = S.order.filter(function (k) { var p = prodOf(k); return p && p.favor; });
    if (!mine.length) return;
    var ul = el('ul', 'kt-favlist');
    mine.forEach(function (k) {
      var p = prodOf(k), pick = S.picks[k];
      var li = el('li');
      li.appendChild(el('span', 'kt-fn', p.label));
      var q = el('label', 'kt-qty', 'Sets');
      var n = document.createElement('input');
      n.type = 'number'; n.min = '1'; n.max = String(MAX_QTY); n.step = '1'; n.inputMode = 'numeric';
      n.value = String(pick.qty);
      n.setAttribute('aria-label', 'Sets of ' + p.label);
      n.addEventListener('input', function () { pick.qty = Math.floor(Number(n.value)) || 0; price(); });
      q.appendChild(n);
      li.appendChild(q);
      var rm = el('button', 'kt-x', '×');
      rm.type = 'button';
      rm.setAttribute('aria-label', 'Remove ' + p.label);
      rm.addEventListener('click', function () { removePick(k); drawFavors(); price(); });
      li.appendChild(rm);
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  /* The owner's packages this occasion's products make (owner, 2026-12-14:
     "Start from a package"): one press fills the kit with its items, which
     the customer then changes as they like. The price is the kit's own for
     exactly those items (the server's, setup fee in, before sizes). */
  function drawPackages() {
    var box = $('kit-packages');
    if (!box) return;
    clear(box);
    var ids = S.occ && Array.isArray(S.occ.packages) ? S.occ.packages : [];
    var packs = (S.data.packages || []).filter(function (pk) { return pk && ids.indexOf(pk.id) >= 0 && Array.isArray(pk.items); });
    box.hidden = !packs.length;
    if (!packs.length) return;
    box.appendChild(el('h3', null, 'Start from a package'));
    box.appendChild(el('p', 'kt-note', 'Pick one to fill your kit with its items, then add, remove or change anything.'));
    var grid = el('div', 'kt-packgrid');
    packs.forEach(function (pk) {
      var c = el('div', 'kt-pack' + (S.pack === pk.id ? ' on' : ''));
      c.appendChild(el('h4', null, pk.name));
      if (pk.blurb) c.appendChild(el('p', 'kt-note', pk.blurb));
      c.appendChild(el('p', 'kt-pitems', pk.items.map(function (i) {
        var p = prodOf(i[0]);
        return i[1] + ' × ' + (p ? p.label : i[0]);
      }).join(' · ')));
      c.appendChild(el('div', 'kt-from', typeof pk.total === 'number' && pk.total > 0 ? 'from ' + money(pk.total) + ' before tax' : 'Priced on your quote'));
      var b = el('button', 'kt-btn alt', S.pack === pk.id ? 'Started ✓ (start again)' : 'Start with this');
      b.type = 'button';
      b.addEventListener('click', function () { startPackage(pk); });
      c.appendChild(b);
      grid.appendChild(c);
    });
    box.appendChild(grid);
  }
  function startPackage(pk) {
    S.picks = {}; S.order = [];
    pk.items.forEach(function (i) {
      var p = prodOf(i[0]);
      if (!p || has(S.picks, p.key)) return;
      /* Shirts are asked by size: the package's number is the hint. */
      S.picks[p.key] = sizeGrid(p) ? { qty: 0, sizes: {}, want: i[1] } : { qty: i[1], sizes: {} };
      S.order.push(p.key);
    });
    S.pack = pk.id;
    drawProducts();
    price();
    var on = document.querySelector('#kit-products .kt-prod.on') || $('kit-favors');
    if (on) on.scrollIntoView();
  }
  /* The chosen design on the product (owner, 2026-12-13: the design on other
     products in the toolkit too): the product's photo from the designer's
     spots (tools/lib/kit.js mockupFor), the design's picture in its print
     box, in percent of the photo. The photo keeps its own shape inside a
     square. Style properties only, never markup. The twin of shop-feed.js
     mockup(). Redrawn with the cards when another design is picked. */
  var BG_OK = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  function mockupOk(m) {
    var n = function (v) { return typeof v === 'number' && isFinite(v); };
    var b = m && m.box;
    return !!b && typeof m.photo === 'string' && IMG.test(m.photo) && n(b.x) && n(b.y) && n(b.w) && n(b.h)
      && b.w > 0 && b.h > 0 && b.w <= 200 && b.h <= 200;
  }
  function mockup(m, art, alt) {
    var sq = el('div', 'kt-mock');
    var fr = document.createElement('div');
    fr.style.position = 'relative'; fr.style.width = '100%'; fr.style.aspectRatio = '1'; fr.style.overflow = 'hidden';
    var ph = document.createElement('img');
    ph.alt = alt; ph.loading = 'lazy'; ph.decoding = 'async';
    ph.style.display = 'block'; ph.style.width = '100%'; ph.style.height = '100%';
    ph.onload = function () {
      var r = ph.naturalWidth / ph.naturalHeight;
      if (r > 0 && isFinite(r)) { fr.style.aspectRatio = String(r); fr.style.width = (Math.min(1, r) * 100) + '%'; }
      /* An outline photo is painted the product's colour, once it is there
         (before, the colour alone filled the square). */
      if (m.bg && BG_OK.test(m.bg)) fr.style.background = m.bg;
    };
    ph.onerror = function () { sq.hidden = true; };
    var a = document.createElement('img');
    a.alt = ''; a.loading = 'lazy'; a.decoding = 'async';
    a.style.position = 'absolute'; a.style.objectFit = 'contain'; a.style.pointerEvents = 'none';
    a.style.left = m.box.x + '%'; a.style.top = m.box.y + '%'; a.style.width = m.box.w + '%'; a.style.height = m.box.h + '%';
    /* Without the design it is not a picture of their design: none at all. */
    a.onerror = function () { sq.hidden = true; };
    ph.src = m.photo; a.src = art;
    fr.appendChild(ph); fr.appendChild(a); sq.appendChild(fr);
    return sq;
  }
  function productCard(p, mine) {
    var on = has(S.picks, p.key);
    var c = el('div', 'kt-prod' + (on ? ' on' : ''));
    if (mine) c.appendChild(el('span', 'kt-badge', 'Your design is made for this'));
    /* "Design it for me" has no picture yet, and a product the designer has
       no photo for shows none, as before. */
    var d = S.design && S.design !== 'custom' ? S.design : null;
    if (d && typeof d.image === 'string' && IMG.test(d.image) && mockupOk(p.mockup)) {
      c.appendChild(mockup(p.mockup, d.image, (d.name || 'Your design') + ' on ' + p.label));
    }
    c.appendChild(el('h3', null, p.label));
    c.appendChild(el('div', 'kt-from', typeof p.from === 'number' && p.from > 0
      ? 'from ' + money(p.from) + (p.favor ? ' a set' : p.unit === 'pack' ? ' a pack' : ' each') : 'Priced on your quote'));
    var min = p.min > 1 ? p.min : 1;
    if (min > 1) c.appendChild(el('div', 'kt-hint', 'Sold ' + min + ' or more.'));
    var t = el('button', 'kt-btn' + (on ? '' : ' alt'), on ? 'Added ✓ (remove)' : 'Add to kit');
    t.type = 'button';
    t.setAttribute('aria-pressed', on ? 'true' : 'false');
    t.addEventListener('click', function () {
      if (has(S.picks, p.key)) removePick(p.key);
      else { S.picks[p.key] = { qty: sizeGrid(p) ? 0 : min, sizes: {} }; S.order.push(p.key); }
      var next = productCard(p, mine);
      c.parentNode.replaceChild(next, c);
      next.querySelector('button').focus({ preventScroll: true });
      price();
    });
    c.appendChild(t);
    if (!on) return c;
    var pick = S.picks[p.key];
    if (colorsOf(p).length) {
      var cl = el('label', 'kt-color', 'Color');
      var cs = document.createElement('select');
      cs.setAttribute('aria-label', p.label + ', color');
      [''].concat(colorsOf(p).map(function (x) { return x.name; })).forEach(function (name) {
        var o = document.createElement('option');
        o.value = name; o.textContent = name || 'Choose a color…';
        cs.appendChild(o);
      });
      cs.value = pick.color || '';
      cs.addEventListener('change', function () { if (cs.value) pick.color = cs.value; else delete pick.color; });
      cl.appendChild(cs);
      c.appendChild(cl);
    }
    if (sizeGrid(p)) {
      c.appendChild(el('div', 'kt-hint', pick.want > 0 ? pick.want + ' in your package: how many of each size?' : 'How many of each size?'));
      var g = el('div', 'kt-sizes');
      p.sizeList.forEach(function (s) {
        var l = el('label', null, s.size);
        var i = document.createElement('input');
        i.type = 'number'; i.min = '0'; i.max = String(MAX_QTY); i.step = '1'; i.inputMode = 'numeric';
        i.value = pick.sizes[s.size] ? String(pick.sizes[s.size]) : '';
        i.setAttribute('aria-label', p.label + ', size ' + s.size);
        i.addEventListener('input', function () {
          /* Kept as typed, so the box and the kit agree; over the limit it is
             named in the summary rather than dropped. */
          var n = Math.floor(Number(i.value));
          if (n > 0) pick.sizes[s.size] = n; else delete pick.sizes[s.size];
          price();
        });
        l.appendChild(i);
        if (s.upcharge > 0) l.appendChild(el('small', null, '+' + money(s.upcharge)));
        g.appendChild(l);
      });
      c.appendChild(g);
    } else {
      var q = el('label', 'kt-qty', p.favor ? 'Sets' : p.unit === 'pack' ? 'Packs' : 'How many');
      var n = document.createElement('input');
      n.type = 'number'; n.min = String(min); n.max = String(MAX_QTY); n.step = '1'; n.inputMode = 'numeric';
      n.value = String(pick.qty);
      n.addEventListener('input', function () { pick.qty = Math.floor(Number(n.value)) || 0; price(); });
      q.appendChild(n);
      c.appendChild(q);
    }
    return c;
  }

  function colorsOf(p) { return Array.isArray(p.colorList) ? p.colorList : []; }
  /* A product asked by size: the size boxes, not one quantity. */
  function sizeGrid(p) { return !!(p.sizes && Array.isArray(p.sizeList) && p.sizeList.length); }

  /* The picks as the server reads them; a size product with no sizes yet and
     a quantity out of range are left out and named instead. */
  function picksForServer() {
    var out = [], waiting = [];
    S.order.forEach(function (key) {
      var p = S.picks[key];
      var prod = S.data.products.filter(function (x) { return x.key === key; })[0];
      if (!prod) return;
      if (sizeGrid(prod)) {
        var sizes = {}, n = 0;
        Object.keys(p.sizes).forEach(function (s) { sizes[s] = p.sizes[s]; n += p.sizes[s]; });
        if (n > 0 && n <= MAX_QTY) out.push({ key: key, sizes: sizes }); else waiting.push(prod.label);
      } else if (p.qty >= (prod.min > 1 ? prod.min : 1) && p.qty <= MAX_QTY) out.push({ key: key, qty: p.qty });
      else waiting.push(prod.min > 1 ? prod.label + ' (' + prod.min + ' or more)' : prod.label);
    });
    return { picks: out, waiting: waiting };
  }

  function price() {
    drawChecks();
    clearTimeout(S.timer);
    S.timer = setTimeout(sendPrice, 300);
  }
  function sendPrice() {
    var built = picksForServer();
    var body = JSON.stringify({ picks: built.picks, design: S.design === 'custom' ? 'custom' : undefined });
    /* The same picks as the price on screen (a box typed back to what it
       was): nothing to ask. */
    if (body === S.sent && built.picks.length) { drawWaiting(built.waiting); return; }
    var seq = ++S.seq;
    S.sent = '';
    if (!built.picks.length) { drawSum(null, built.waiting, ''); return; }
    /* The last price stays on screen, dimmed, until the new one arrives. */
    $('kit-sum-body').setAttribute('aria-busy', 'true');
    fetch(API + '/price', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: body })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, d: d }; });
      })
      .then(function (x) {
        if (seq !== S.seq) return;
        /* Only a 400 carries a message written for the customer (tools/lib/kit.js
           cleanPicks); anything else gets the general one. */
        if (x.status === 400 && x.d && typeof x.d.error === 'string') return drawSum(null, built.waiting, x.d.error);
        if (x.status !== 200 || !x.d || x.d.ok !== true) return drawSum(null, built.waiting, 'Prices are not available right now. Please try again shortly.');
        S.sent = body;
        drawSum(x.d, built.waiting, '');
      })
      .catch(function () { if (seq === S.seq) drawSum(null, built.waiting, 'Prices are not available right now. Please try again shortly.'); });
  }

  function waitingText(waiting) { return 'Enter how many (1 to ' + MAX_QTY + ' in all) for: ' + waiting.join(', ') + '.'; }
  /* Only the "how many" line changes: the price on screen is still right. */
  function drawWaiting(waiting) {
    var body = $('kit-sum-body');
    var old = body.querySelector('.kt-wait');
    if (old) old.parentNode.removeChild(old);
    if (waiting.length) body.appendChild(el('p', 'kt-note kt-wait', waitingText(waiting)));
  }

  function drawSum(r, waiting, error) {
    var body = $('kit-sum-body');
    clear(body);
    body.removeAttribute('aria-busy');
    var bar = $('kit-bar'), barText = $('kit-bar-text');
    var count = S.order.length;
    bar.hidden = !count;
    if (error) body.appendChild(el('p', 'kt-err', error));
    if (!r) {
      if (!count) body.appendChild(el('p', 'kt-note', 'Add products to see your price.'));
      if (waiting.length) body.appendChild(el('p', 'kt-note kt-wait', waitingText(waiting)));
      barText.textContent = count ? count + (count === 1 ? ' product' : ' products') : '';
      return;
    }
    var ul = el('ul');
    (r.lines || []).forEach(function (l) {
      var li = el('li', l.ok ? null : 'kt-tbd');
      var what = l.key === 'design' ? (l.label === 'Design it for me' ? 'Design it for me: your own design, on everything' : 'Setup fee: your design on everything')
        : (l.label || '') + ' × ' + l.qty;
      li.appendChild(el('span', null, what));
      li.appendChild(el('span', null, l.ok ? money(l.total) : 'priced on your quote'));
      ul.appendChild(li);
    });
    if (r.complete && r.saving > 0) {
      var s = el('li', 'kt-save');
      s.appendChild(el('span', null, r.note || 'Kit price'));
      s.appendChild(el('span', null, '−' + money(r.saving)));
      ul.appendChild(s);
    }
    body.appendChild(ul);
    if (r.complete) {
      var t = el('div', 'kt-total');
      t.appendChild(el('span', null, 'Total'));
      t.appendChild(el('span', null, money(r.total)));
      body.appendChild(t);
      body.appendChild(el('p', 'kt-note', 'Plus sales tax. Get your quote below and pay the deposit or in full.'));
      barText.textContent = count + (count === 1 ? ' product · ' : ' products · ') + money(r.total);
    } else {
      body.appendChild(el('p', 'kt-note', 'Some items are priced on your quote, so the total is shown there.'));
      barText.textContent = count + (count === 1 ? ' product' : ' products');
    }
    var products = (r.lines || []).filter(function (l) { return l.key !== 'design'; }).length;
    var R = S.rules;
    if (R && R.min > 1 && R.pct > 0 && products === R.min - 1 && !(r.saving > 0)) {
      body.appendChild(el('p', 'kt-note', 'Add one more different product and the items are ' + R.pct + '% off.'));
    }
    if (waiting.length) body.appendChild(el('p', 'kt-note kt-wait', waitingText(waiting)));
  }

  /* ── Photos (step 2) and the photo check on each product (step 4) ── */
  var PHOTO_EXT = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'];
  var PHOTO_MAX_BYTES = 10 * 1024 * 1024;   // Cloudinary's limit on this account (server.js CLOUDINARY_UPLOAD_MAX)
  var CLD = /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_-]+\/(image|raw)\/upload\/[^\s"'<>]+$/;
  var cfg = null;
  function config() {
    if (!cfg) cfg = fetch('/api/config', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .catch(function () { cfg = null; return {}; });   // asked again next time, never kept
    return cfg;
  }
  function maxPhotos() { return S.rules && S.rules.maxPhotos > 0 ? S.rules.maxPhotos : 20; }
  function photosReady() { return S.photos.filter(function (x) { return x.state === 'ok'; }); }

  /* Where a photo prints on a product, in inches: the picked design's own
     photo spot when the design was made for this product (scaled to its size
     when the product comes in another), else the product's usual spot. A
     product the server marks design_spot false (a standee, a favor) is never
     the size its kind's designs are made at. */
  function spotFor(p) {
    var d = S.design;
    if (d && d !== 'custom' && p.design_spot && d.kind === p.kind && Array.isArray(d.photo_in) && d.photo_in.length) {
      var big = d.photo_in[0];
      d.photo_in.forEach(function (b) { if (b[0] * b[1] > big[0] * big[1]) big = b; });
      var k = 1;
      if (Array.isArray(p.print_in) && Array.isArray(d.canvas_in) && d.canvas_in[0] > 0 && d.canvas_in[1] > 0) {
        k = Math.min(p.print_in[0] / d.canvas_in[0], p.print_in[1] / d.canvas_in[1]);
      }
      if (big[0] > 0 && big[1] > 0) return [big[0] * k, big[1] * k];
    }
    return Array.isArray(p.photo_in) && p.photo_in[0] > 0 && p.photo_in[1] > 0 ? p.photo_in : null;
  }
  /* The photo the kit asks for (owner, 2026-12-13: "the sizes vary. Just ask
     for the biggest version and it should fit on the smaller items"): the
     picked item whose photo needs the most pixels. A photo sharp enough for
     it is sharp enough for everything smaller. The server works out the same
     (tools/lib/kit.js photoNeed), and the enhancer brings a smaller photo up
     to it once the kit is paid for. */
  function biggest() {
    var best = null;
    S.order.forEach(function (key) {
      var p = S.data.products.filter(function (x) { return x.key === key; })[0];
      var spot = p ? spotFor(p) : null;
      if (!spot) return;
      var dpi = p.dpi > 0 ? p.dpi : 150;
      var px = Math.ceil(spot[0] * dpi - 1e-6) * Math.ceil(spot[1] * dpi - 1e-6);
      if (!best || px > best.px) best = { p: p, spot: spot, dpi: dpi, px: px };
    });
    return best;
  }
  /* The designer's check (php_connector jt_print_quality), once, against the
     biggest item: pixels per inch along the blurrier side of its photo spot. */
  function drawChecks() {
    var box = $('kit-photo-check');
    if (!box || !S.data) return;
    clear(box);
    var b = biggest();
    var measured = photosReady().filter(function (x) { return x.w > 0 && x.h > 0; });
    if (!b || !measured.length) return;
    var spot = b.spot, target = b.dpi, low = [];
    box.appendChild(el('p', 'kt-note', 'Your photos are checked against your biggest item, the ' + b.p.label +
      ': a photo sharp enough for it is sharp enough for everything else in your kit.'));
    measured.forEach(function (x) {
      var dpi = Math.min(x.w / spot[0], x.h / spot[1]);
      if (dpi < target) low.push({ x: x, dpi: dpi });
    });
    if (!low.length) {
      box.appendChild(el('p', 'ok', measured.length === 1 ? '✓ Your photo is sharp enough.' : '✓ Your photos are sharp enough.'));
      return;
    }
    var one = measured.length === 1;
    low.slice(0, 3).forEach(function (l) {
      box.appendChild(el('p', 'low', (one ? 'This image' : l.x.name) + ' is about ' + Math.round(l.dpi) + ' DPI at the size it will print (' +
        Math.round(spot[0]) + '" wide). We will enhance it automatically before printing. For the sharpest result, upload a file at least ' +
        Math.ceil(l.x.w * target / l.dpi - 1e-6) + 'px wide.'));
    });
    if (low.length > 3) box.appendChild(el('p', 'low', (low.length - 3) + ' more of your photos are small for it too.'));
  }

  function thumbOf(x) {
    if (!/\/image\/upload\//.test(x.url)) return '';
    return x.url.replace('/image/upload/', '/image/upload/c_fill,w_176,h_176,q_auto,f_auto/').replace(/\.(heic|heif)$/i, '.jpg');
  }
  function drawPhotos() {
    var grid = $('kit-photo-grid');
    clear(grid);
    S.photos.forEach(function (x) {
      var w = el('div', 'kt-ph');
      var im = el('div', 'kt-pim', x.state === 'up' ? 'Uploading…' : x.state === 'fail' ? 'Not sent' : '');
      var t = x.state === 'ok' ? thumbOf(x) : '';
      if (t) { var img = document.createElement('img'); img.src = t; img.alt = ''; im.appendChild(img); }
      else if (x.state === 'ok') im.textContent = 'Photo';
      w.appendChild(im);
      w.appendChild(el('div', 'kt-pn' + (x.state === 'fail' ? ' bad' : ''), x.state === 'fail' ? x.name + ': ' + x.why : x.name));
      if (x.state !== 'up') {
        var b = el('button', null, '×');
        b.type = 'button';
        b.setAttribute('aria-label', 'Remove ' + x.name);
        b.addEventListener('click', function () {
          S.photos = S.photos.filter(function (y) { return y !== x; });
          drawPhotos(); drawChecks();
          $('kit-photo-pick').focus({ preventScroll: true });
        });
        w.appendChild(b);
      }
      grid.appendChild(w);
    });
    var ok = photosReady().length, up = S.photos.filter(function (x) { return x.state === 'up'; }).length;
    $('kit-photo-msg').textContent = up ? 'Uploading ' + up + (up === 1 ? ' photo…' : ' photos…')
      : ok ? ok + (ok === 1 ? ' photo' : ' photos') + ' added.' : '';
    $('kit-photo-pick').textContent = ok ? 'Add more photos' : 'Add photos';
  }

  /* A signed upload into the quote-photos folder: { c, sig }, or a failure. */
  function signUpload(stamp) {
    return config().then(function (c) {
      if (!c || !c.cloudinaryCloudName || !c.cloudinaryApiKey) throw new Error('signature');
      return fetch('/api/cloudinary-signature', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ folder: 'quote_photos', timestamp: stamp }) })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('signature')); })
        .then(function (sig) {
          if (!sig || !sig.signature || sig.folder !== 'quote_photos') throw new Error('signature');
          return { c: c, sig: sig };
        });
    });
  }
  function upload(x, file, sig, c) {
    var go = function (kind) {
      var fd = new FormData();
      fd.append('file', file); fd.append('api_key', c.cloudinaryApiKey); fd.append('timestamp', sig.timestamp);
      fd.append('folder', sig.folder); fd.append('signature', sig.signature);
      /* A stalled upload fails rather than hanging the page: 2 minutes. */
      var ac = window.AbortController ? new AbortController() : null;
      var timer = ac ? setTimeout(function () { ac.abort(); }, 120000) : 0;
      var done = function () { clearTimeout(timer); };
      return fetch('https://api.cloudinary.com/v1_1/' + encodeURIComponent(c.cloudinaryCloudName) + '/' + kind + '/upload',
        { method: 'POST', body: fd, signal: ac ? ac.signal : undefined })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (d) { done(); return d; }, function (e) { done(); throw e; });
    };
    /* As a picture (Cloudinary then tells us its size). One it will not take
       as a picture (over its 25 megapixel limit) goes as a file: plenty big,
       just not measured. */
    return go('image').then(function (d) { return d && d.secure_url ? d : go('raw'); }).then(function (d) {
      var url = d && typeof d.secure_url === 'string' ? d.secure_url : '';
      if (!CLD.test(url)) throw new Error('rejected');
      x.url = url;
      x.w = /\/image\/upload\//.test(url) && d.width > 0 ? d.width : 0;
      x.h = /\/image\/upload\//.test(url) && d.height > 0 ? d.height : 0;
      x.state = 'ok';
    });
  }
  function addPhotos(files) {
    var room = maxPhotos() - S.photos.filter(function (x) { return x.state !== 'fail'; }).length;
    var list = Array.prototype.slice.call(files || []);
    var batch = [];
    list.forEach(function (file) {
      var name = String(file.name || 'photo').slice(0, 120);
      var ext = (name.split('.').pop() || '').toLowerCase();
      var x = { name: name, state: 'up', url: '', w: 0, h: 0, why: '' };
      if (PHOTO_EXT.indexOf(ext) < 0) { x.state = 'fail'; x.why = 'send a JPG, PNG, WEBP or HEIC photo'; }
      else if (file.size > PHOTO_MAX_BYTES) { x.state = 'fail'; x.why = 'each photo must be under 10 MB'; }
      else if (room <= 0) { x.state = 'fail'; x.why = 'up to ' + maxPhotos() + ' photos here; add more on your quote'; }
      else { room--; batch.push({ x: x, file: file }); }
      S.photos.push(x);
    });
    drawPhotos();
    if (!batch.length) return;
    /* One signature for the batch: the same folder and timestamp sign every file. */
    signUpload(Math.round(Date.now() / 1000)).then(function (got) {
      return Promise.all(batch.map(function (b) {
        return upload(b.x, b.file, got.sig, got.c).catch(function (e) {
          b.x.state = 'fail';
          b.x.why = e && e.message === 'rejected' ? 'the upload was refused; try a JPG' : 'it did not upload; try again';
        }).then(function () { drawPhotos(); drawChecks(); });
      }));
    }).catch(function () {
      batch.forEach(function (b) {
        if (b.x.state === 'up') { b.x.state = 'fail'; b.x.why = 'our upload service is down right now; text it to us at (773) 900-4592'; }
      });
      drawPhotos(); drawChecks();
    });
  }
  (function () {
    var pick = $('kit-photo-pick'), fi = $('kit-photo-file');
    if (!pick || !fi) return;
    pick.addEventListener('click', function () { fi.click(); });
    fi.addEventListener('change', function () { addPhotos(fi.files); fi.value = ''; });
  })();

  /* ── Step 5: send the kit ── */
  var ts = (function () {
    var widget = null, failed = false;
    var token = function () { try { return widget === null ? '' : (window.turnstile.getResponse(widget) || ''); } catch (e) { return ''; } };
    var renew = function () { try { if (widget !== null) window.turnstile.reset(widget); } catch (e) { /* widget gone */ } };
    var ready = function (ms) {
      if (widget === null) return Promise.resolve(true);
      try { if (window.turnstile.isExpired(widget)) renew(); } catch (e) { /* older api */ }
      var end = Date.now() + ms;
      return new Promise(function (resolve) {
        (function poll() {
          if (token()) return resolve(true);
          if (failed || Date.now() >= end) return resolve(!!token());
          setTimeout(poll, 250);
        })();
      });
    };
    var mount = $('kit-ts');
    window.jtKitTurnstile = function () {
      if (widget !== null || !mount || !window.turnstile || !window.jtKitTsKey) return;   // one widget, however it is called
      widget = window.turnstile.render(mount, { sitekey: window.jtKitTsKey, appearance: 'interaction-only',
        'error-callback': function () { failed = true; }, callback: function () { failed = false; } });
      if (widget === undefined) widget = null;
    };
    /* Started with the kit (start below), not before: on an event page a
       visitor who never comes near the kit loads no Turnstile for it. */
    var begin = function () { fetch('/api/config', { headers: { Accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (!cfg || !cfg.turnstileSiteKey || !mount) return;
        window.jtKitTsKey = cfg.turnstileSiteKey;
        if (window.turnstile && window.turnstile.render) return window.jtKitTurnstile();
        /* An event page's quote form may be loading Turnstile already: wait
           for that copy, as quote-form.js does, since Cloudflare will not run
           a second: its load, however slow, and a poll in case it has run.
           If it never loads the kit has no widget, and the server takes the
           kit as a lead for the shop to quote (the quote form's own rule). */
        var tag = document.querySelector('script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]');
        if (tag) {
          tag.addEventListener('load', function () { window.jtKitTurnstile(); });
          var tries = 0;
          (function wait() {
            if (window.turnstile && window.turnstile.render) return window.jtKitTurnstile();
            if (++tries < 80) setTimeout(wait, 250);
          })();
          return;
        }
        var sc = document.createElement('script');
        sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=jtKitTurnstile';
        sc.async = true; sc.defer = true;
        document.head.appendChild(sc);
      }).catch(function () { /* no check: the server decides what to do without one */ }); };
    return { token: token, renew: renew, ready: ready, begin: begin };
  })();

  /* A new kit is a lead: Google's generate_lead, and Meta's Lead under the id
     the server sent its own with, so Meta keeps one. The quote form follows
     the same rule (quote-form.js countLead): no id (a resend, no human check,
     a staff order from the preview) means the server counted nothing, and nor
     does the page. */
  function countLead(d) {
    if (typeof d.lead_event_id !== 'string' || !/^quote-\d{1,12}$/.test(d.lead_event_id)) return false;
    try {
      if (window.gtag) window.gtag('event', 'generate_lead');
      if (window.jtTrack) window.jtTrack('quote_submitted', { meta_event_id: d.lead_event_id });
    } catch (e) { /* counting never stops the kit */ }
    return true;
  }

  var form = $('kit-send-form');
  if (form) form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('kit-send'), msg = $('kit-send-msg');
    var say = function (t, bad) { msg.textContent = t; msg.className = bad ? 'kt-err' : 'kt-note'; };
    if (btn.disabled) return;
    if (!S.design) { say('Pick a design in ' + stepName(2) + ', or choose Design it for me.', true); $('kit-des').scrollIntoView(); return; }
    var built = picksForServer();
    if (!built.picks.length) { say('Add at least one product to your kit in ' + stepName(4) + '.', true); return; }
    if (built.waiting.length) { say(waitingText(built.waiting), true); return; }
    var bare = built.picks.map(function (x) { return prodOf(x.key); }).filter(function (p) { return p && colorsOf(p).length && !S.picks[p.key].color; })[0];
    if (bare) { say('Pick a color for your ' + bare.label.toLowerCase() + ' in ' + stepName(4) + '.', true); $('kit-products').scrollIntoView(); return; }
    if (S.photos.some(function (x) { return x.state === 'up'; })) { say('Your photos are still uploading. Send your kit once they finish.', true); return; }
    /* A photo that did not upload is never dropped without a word. */
    if (S.photos.some(function (x) { return x.state === 'fail'; })) {
      say('A photo in ' + stepName(2) + ' did not upload. Remove it (×) or add it again, then send your kit.', true);
      $('kit-photos').scrollIntoView();
      return;
    }
    /* A required answer (the school mascot): the server refuses the kit without it. */
    var need = (S.occ.questions || []).filter(function (q) { return q.required && !(has(S.answers, q.key) && String(S.answers[q.key]).trim()); })[0];
    if (need) {
      var going = need.type === 'file' && has(S.files, need.key) && S.files[need.key].state === 'up';
      say(going ? 'Your ' + need.label.toLowerCase() + ' is still uploading. Send your kit once it finishes.'
        : (need.type === 'file' ? 'Please upload your ' : 'Please fill in your ') + need.label.toLowerCase() + ' in ' + stepName(3) + '.', true);
      $('kit-info').scrollIntoView();
      return;
    }
    var val = function (n) { var i = form.elements[n]; return i ? String(i.value || '').trim() : ''; };
    if (!val('name') || !val('phone') || !val('email')) { say('Please add your name, phone and email.', true); return; }
    btn.disabled = true;
    say('Sending your kit…', false);
    var tick = function (n) { var i = form.elements[n]; return i && i.checked ? '1' : ''; };
    ts.ready(8000).then(function () {
      var body = {
        occasion: S.occ.key, design: S.design === 'custom' ? 'custom' : S.design.id,
        answers: S.answers,
        picks: built.picks.map(function (p) { var c = S.picks[p.key].color; return c ? { key: p.key, qty: p.qty, sizes: p.sizes, color: c } : p; }),
        photos: photosReady().map(function (x) { return { url: x.url, name: x.name }; }),
        name: val('name'), phone: val('phone'), email: val('email'),
        sms_transactional: tick('sms_transactional'), sms_marketing: tick('sms_marketing'),
        website: val('website'), 'cf-turnstile-response': ts.token(),
      };
      return fetch(API + '/order', { method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, d: d }; }); });
    }).then(function (x) {
      ts.renew();   // spent either way: a fresh one for any next attempt
      var d = x.d || {};
      if (x.status === 200 && d.ok && typeof d.url === 'string' && /^\/q\/[A-Za-z0-9]{4,20}$/.test(d.url)) {
        say('Your quote is ready. Opening it…', false);
        /* A moment for the browser's counts to leave before the page changes.
           Best effort: the server's Meta Lead does not depend on it. */
        var url = d.url;
        setTimeout(function () { location.href = url; }, countLead(d) ? 400 : 0);
        return;
      }
      if (x.status === 200 && d.ok && d.received) {
        countLead(d);
        finished = true;
        try { sessionStorage.removeItem(KEEP); sessionStorage.removeItem(KEEP + ':' + S.occ.key); } catch (e) { /* nothing kept */ }
        var done = el('div', 'kt-done', typeof d.message === 'string' ? d.message : 'Thanks! We have your kit and will send your quote shortly.');
        form.parentNode.replaceChild(done, form);
        $('kit-bar').hidden = true;
        return;
      }
      btn.disabled = false;
      say(x.status === 400 && typeof d.error === 'string' ? d.error
        : x.status === 429 ? 'You have sent this a few times in the last hour. Please call or text us at (773) 900-4592 and we will finish your quote.'
          /* The staff preview: a helper may build and price a kit, but only the owner sends one (tools/lib/staff.js). */
          : x.status === 403 && /^\/admin\//.test(API) ? 'Only the owner can send a kit from the staff preview. Everything above is priced as a customer sees it.'
            : 'Your kit could not be sent just now. Please try again, or call or text us at (773) 900-4592.', true);
    }).catch(function () {
      ts.renew();
      btn.disabled = false;
      say('Your kit could not be sent just now. Please try again, or call or text us at (773) 900-4592.', true);
    });
  });

  /* Built into an event page: the first press in the kit is opening it
     (once a page: a press on the page's kit buttons already counts, and sets
     the same flag), and the page's phone bar, a jump to here, steps aside
     while the kit is on screen. */
  if (EMBED) {
    root.addEventListener('click', function (e) {
      if (window.jtKitOpened || !e.target || !e.target.closest || !e.target.closest('button')) return;
      window.jtKitOpened = true;
      try { if (window.jtTrack) window.jtTrack('kit_open', { from: root.getAttribute('data-from') || 'kit_embed' }); } catch (err) { /* counting never stops the kit */ }
    });
    var box = root.closest ? root.closest('.kt-embed') : null;
    if (box && window.IntersectionObserver) {
      new IntersectionObserver(function (list) {
        list.forEach(function (x) { document.body.classList.toggle('kt-in', x.isIntersecting); });
      }).observe(box);
    }
  }

  /* The kit starts (its occasions, designs, products and human check) at
     once on /kit; on an event page only as it nears the screen, so a visit
     that stays on the hero costs the shop nothing. A press on the page's kit
     buttons jumps it onto the screen, which starts it. */
  var started = false;
  var start = function () { if (started) return; started = true; load(); ts.begin(); };
  var near = EMBED && root.closest ? root.closest('.kt-embed') : null;
  if (near && window.IntersectionObserver) {
    /* Opened at another part of the page (#get-quote, say): the browser is
       still on its way there, and a kit drawn meanwhile grows above it and
       pushes it off the screen. Decide once the jump is over. */
    var hash = location.hash && location.hash !== '#build-kit' ? location.hash.slice(1) : '';
    var settled = true;
    try { settled = !(hash && document.getElementById(decodeURIComponent(hash))); } catch (e) { settled = true; }
    var io = new IntersectionObserver(function (list) {
      if (settled && list.some(function (x) { return x.isIntersecting; })) { io.disconnect(); start(); }
    }, { rootMargin: '200px 0px' });
    io.observe(near);
    if (!settled) setTimeout(function () {
      settled = true;
      var r = near.getBoundingClientRect();
      if (r.bottom > -200 && r.top < window.innerHeight + 200) { io.disconnect(); start(); }
    }, 2000);
  } else {
    start();
  }
})();
