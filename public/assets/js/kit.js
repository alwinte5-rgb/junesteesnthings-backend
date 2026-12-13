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
 * never as HTML. ?o=<occasion> opens that occasion's card. Paying for a kit
 * is the next step (plan step 4); until then this page only prices.
 */
(function () {
  'use strict';
  var root = document.getElementById('kit');
  if (!root || !window.fetch) return;
  var API = root.getAttribute('data-api');
  var IMG = /^https:\/\/(design\.jtees\.net|res\.cloudinary\.com)\/[^\s"'<>]*$/;
  var MAX_QTY = 500;   // the server's own, from its rules once loaded
  var PAGE = 24;
  var KIND_NAMES = { apparel: 'Shirts', yard_sign: 'Yard signs', stole: 'Stoles', banner: 'Banners', big_head: 'Big heads',
    button: 'Buttons', mug: 'Tumblers', favor: 'Party favors', sticker: 'Stickers', paddle_fan: 'Paddle fans' };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  var $ = function (id) { return document.getElementById(id); };

  var S = { data: null, rules: null, occ: null, kind: 'all', shown: PAGE, design: null, answers: {}, picks: {}, order: [], seq: 0, timer: 0, sent: '' };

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
        S.data = { occasions: d.occasions, designs: Array.isArray(d.designs) ? d.designs : [], products: d.products };
        S.rules = d.rules && typeof d.rules === 'object' ? d.rules : null;
        if (S.rules && S.rules.maxQty > 0) MAX_QTY = S.rules.maxQty;
        drawRules();
        drawOccasions();
        var want = new URLSearchParams(location.search).get('o');
        var found = want ? S.data.occasions.filter(function (o) { return o.key === want; })[0] : null;
        if (found) pickOccasion(found, false);
      })
      .catch(function () {
        var box = $('kit-occasions');
        clear(box);
        box.appendChild(el('p', 'kt-err', 'The kit builder is not available right now. Please call or text us at (773) 900-4592 and we will build your kit with you.'));
      });
  }

  /* The kit's rules in words, from the numbers the server prices with. */
  function drawRules() {
    var r = S.rules;
    if (!r || !(r.pct > 0) || !(r.min > 1)) return;
    $('kit-build-lead').textContent = 'Add what you need. Pick ' + r.min + ' or more different products and the items are ' + r.pct + '% off. ' +
      (r.setup > 0 ? 'One ' + money(r.setup) + ' setup fee' : 'One setup fee') + ' puts your design on everything (party favor sets include their design).';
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
    S.occ = o; S.kind = 'all'; S.shown = PAGE; S.design = null;
    Array.prototype.forEach.call(document.querySelectorAll('.kt-occ'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-occ') === o.key ? 'true' : 'false');
    });
    try {
      var u = new URL(location.href);
      u.searchParams.set('o', o.key);
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (e) { /* the address only helps a refresh; the page works without it */ }
    ['kit-des', 'kit-info', 'kit-build'].forEach(function (id) { $(id).hidden = false; });
    drawKinds(); drawDesigns(); drawQuestions(); drawProducts(); price();
    if (scroll) $('kit-des').scrollIntoView();
  }

  /* ── Step 2: designs ── */
  function occDesigns() {
    return S.data.designs.filter(function (d) {
      return d && d.occasion === S.occ.key && typeof d.image === 'string' && IMG.test(d.image);
    });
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
    dn.appendChild(el('span', 'kt-dk', 'We make yours with you'));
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
      img.src = d.image; img.alt = d.name || 'Design'; img.loading = 'lazy'; img.decoding = 'async';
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
    /* Keep the keyboard on the card just picked; move on to the details only
       after the first pick, so comparing designs never jumps the page. */
    var on = document.querySelector('.kt-des[aria-pressed="true"]');
    if (on) on.focus({ preventScroll: true });
    if (first) $('kit-info').scrollIntoView();
  }

  /* ── Step 3: details ── */
  function drawQuestions() {
    var box = $('kit-questions');
    clear(box);
    (S.occ.questions || []).forEach(function (q) {
      var l = el('label', null, q.label);
      var i = document.createElement('input');
      i.type = q.type === 'date' ? 'date' : 'text';
      i.name = 'q_' + q.key;
      if (i.type === 'text') i.maxLength = q.max || 80;
      if (has(S.answers, q.key)) i.value = S.answers[q.key];
      i.addEventListener('input', function () { S.answers[q.key] = i.value.slice(0, q.max || 80); });
      l.appendChild(i);
      box.appendChild(l);
    });
  }

  /* ── Step 4: products and the price ── */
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
    var list = S.data.products.slice().sort(function (a, b) {
      var sa = (has(mine, a.kind) ? 2 : 0) + (has(withDesigns, a.kind) ? 1 : 0);
      var sb = (has(mine, b.kind) ? 2 : 0) + (has(withDesigns, b.kind) ? 1 : 0);
      return sb - sa;
    });
    list.forEach(function (p) { box.appendChild(productCard(p, has(mine, p.kind))); });
  }
  function productCard(p, mine) {
    var on = has(S.picks, p.key);
    var c = el('div', 'kt-prod' + (on ? ' on' : ''));
    if (mine) c.appendChild(el('span', 'kt-badge', 'Your design is made for this'));
    c.appendChild(el('h3', null, p.label));
    c.appendChild(el('div', 'kt-from', typeof p.from === 'number' && p.from > 0
      ? 'from ' + money(p.from) + (p.favor ? ' a set' : ' each') : 'Priced on your quote'));
    var t = el('button', 'kt-btn' + (on ? '' : ' alt'), on ? 'Added ✓ (remove)' : 'Add to kit');
    t.type = 'button';
    t.setAttribute('aria-pressed', on ? 'true' : 'false');
    t.addEventListener('click', function () {
      if (has(S.picks, p.key)) { delete S.picks[p.key]; S.order = S.order.filter(function (k) { return k !== p.key; }); }
      else { S.picks[p.key] = { qty: sizeGrid(p) ? 0 : 1, sizes: {} }; S.order.push(p.key); }
      var next = productCard(p, mine);
      c.parentNode.replaceChild(next, c);
      next.querySelector('button').focus({ preventScroll: true });
      price();
    });
    c.appendChild(t);
    if (!on) return c;
    var pick = S.picks[p.key];
    if (sizeGrid(p)) {
      c.appendChild(el('div', 'kt-hint', 'How many of each size?'));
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
      var q = el('label', 'kt-qty', p.favor ? 'Sets' : 'How many');
      var n = document.createElement('input');
      n.type = 'number'; n.min = '1'; n.max = String(MAX_QTY); n.step = '1'; n.inputMode = 'numeric';
      n.value = String(pick.qty);
      n.addEventListener('input', function () { pick.qty = Math.floor(Number(n.value)) || 0; price(); });
      q.appendChild(n);
      c.appendChild(q);
    }
    return c;
  }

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
      } else if (p.qty >= 1 && p.qty <= MAX_QTY) out.push({ key: key, qty: p.qty });
      else waiting.push(prod.label);
    });
    return { picks: out, waiting: waiting };
  }

  function price() {
    clearTimeout(S.timer);
    S.timer = setTimeout(sendPrice, 300);
  }
  function sendPrice() {
    var built = picksForServer();
    var body = JSON.stringify({ picks: built.picks });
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
      var what = l.key === 'design' ? 'Setup fee: your design on everything' : (l.label || '') + ' × ' + l.qty;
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
      body.appendChild(el('p', 'kt-note', 'Plus sales tax. Pay in full or a deposit once your quote is ready.'));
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

  load();
})();
