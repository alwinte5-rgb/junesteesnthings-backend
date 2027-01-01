/*
 * Product cards on the homepage and the service, area and blog pages (all
 * written by tools/page-blocks.js): every card the designer's live feed
 * (/api/shop-feed) lists, by the same link, takes the feed's photo and price,
 * and a product switched off there is hidden. Anything short of a good answer
 * leaves the built-in cards alone.
 *
 * Cards are built with DOM calls and textContent, never innerHTML: the names
 * and links come from another service.
 */
(function () {
  'use strict';
  var pageCards = document.querySelectorAll('a.pb-card');
  if (!window.fetch || !pageCards.length) return;

  /* Page cards keep their place and name. A card the feed lists, by the same
     link, takes the feed's photo and price ("Priced as you design" when the
     product has no set price). A product card missing from the list is hidden
     (switched off in the Design Lab), but only when the feed says the list
     is the whole catalogue, so an outage or partial answer never empties a
     shelf. */
  /* The homepage's Ready-Made shelf: the designs themselves, as product cards,
     right after the apparel shelves (owner, 2026-12-13: apparel is still the
     biggest seller, so it leads). Built from the feed (DOM calls and
     textContent, never innerHTML) and only when at least one design is live;
     it is removed again when none is. */
  function readyShelf(list, staff) {
    var host = document.querySelector ? document.querySelector('#shop .pb-shelves') : null;
    if (!host) return;
    var old = document.getElementById('pb-shelf-ready');
    if (old) old.parentNode.removeChild(old);
    if (!list.length) return;
    var el = function (tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
    var shelf = el('div', 'pb-shelf'); shelf.id = 'pb-shelf-ready';
    var head = el('div', 'pb-shelf-h');
    /* This week's staff picks say so (owner, 2026-12-13: "Staff picks", no
       name); the holiday mix keeps the plain heading. */
    head.appendChild(el('h3', null, staff ? 'Staff picks' : 'Ready-Made Designs'));
    var all = el('a', null, 'See all \u2192'); all.href = '/shop-designs'; all.setAttribute('data-from', 'home_shop_readymade');
    head.appendChild(all);
    shelf.appendChild(head);
    if (staff) shelf.appendChild(el('p', 'pb-sc-note', 'Ready-made designs our team picked this week. Change the words, then order.'));
    var row = el('div', 'pb-row');
    list.slice(0, 8).forEach(function (r) {
      var a = el('a', 'pb-card'); a.href = r.link; a.setAttribute('data-from', 'home_shop_readymade'); a.setAttribute('data-card', 'readymade');
      /* r.thumb: the designer's 560px copy (a full preview is up to 1.5 MB
         for this tile); an older server sends none. */
      var pic = r.thumb || r.image;
      var im = el('div', 'pb-im'), img = el('img'); img.src = pic; img.alt = r.name; img.loading = 'lazy'; img.width = 300; img.height = 300;
      im.appendChild(img); a.appendChild(im);
      var shots = [pic].concat((r.mockups || []).slice(0, 3)), shot = 0, timer = 0;
      function show(i) { shot = (i + shots.length) % shots.length; img.src = shots[shot]; }
      a.addEventListener('mouseenter', function(){ if (shots.length > 1 && window.matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches) { show(1); timer = setInterval(function(){ show(shot + 1); }, 1400); } });
      a.addEventListener('mouseleave', function(){ clearInterval(timer); show(0); });
      var start = null, swiped = false;
      a.addEventListener('touchstart', function(e){ start = e.changedTouches[0].clientX; swiped = false; }, {passive:true});
      a.addEventListener('touchend', function(e){ if (start !== null && Math.abs(e.changedTouches[0].clientX - start) > 35) { show(shot + (e.changedTouches[0].clientX < start ? 1 : -1)); swiped = true; } start = null; }, {passive:true});
      a.addEventListener('click', function(e){ if (swiped) { e.preventDefault(); swiped = false; } });
      var bd = el('div', 'pb-bd');
      bd.appendChild(el('div', 'pb-nm', r.name));
      if (typeof r.from_price === 'number') bd.appendChild(el('div', 'pb-pr', 'From $' + r.from_price.toFixed(2) + ' each, printing included'));
      /* Its trust mark, like the product cards' (page-blocks.js badges). */
      var marks = el('div', 'pb-badges'); marks.appendChild(el('span', null, 'Change the words'));
      bd.appendChild(marks);
      bd.appendChild(el('span', 'pb-go', 'Customize this design \u2192'));
      a.appendChild(bd); row.appendChild(a);
    });
    shelf.appendChild(row);
    host.appendChild(shelf);
  }

  /* A design laid on a product's photo (tools/lib/spots.js): the photo keeps
     its own shape inside the square card picture, and the design sits in its
     print box, in percent of the photo, as the designer places it. Style
     properties only, never markup. The twin of kit.js mockup(). */
  var IMG_OK = /^https:\/\/(design\.jtees\.net|res\.cloudinary\.com)\/[^\s"'<>()\\]*$/;
  var BG_OK = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  function boxOk(b) {
    var n = function (v) { return typeof v === 'number' && isFinite(v); };
    return !!b && n(b.x) && n(b.y) && n(b.w) && n(b.h) && b.w > 0 && b.h > 0 && b.w <= 200 && b.h <= 200;
  }
  function mockup(photo, art, b, bg, alt, onfail) {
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
      if (bg && BG_OK.test(bg)) fr.style.background = bg;
    };
    ph.onerror = function () { if (onfail) onfail(); };
    var a = document.createElement('img');
    a.alt = ''; a.loading = 'lazy'; a.decoding = 'async';
    a.style.position = 'absolute'; a.style.objectFit = 'contain'; a.style.pointerEvents = 'none';
    a.style.left = b.x + '%'; a.style.top = b.y + '%'; a.style.width = b.w + '%'; a.style.height = b.h + '%';
    /* Without the design it is not a picture of it: the tile goes too. */
    a.onerror = function () { if (onfail) onfail(); };
    ph.src = photo; a.src = art;
    fr.appendChild(ph); fr.appendChild(a);
    return fr;
  }

  /* The homepage's "One design, every product" strip (owner, 2026-12-13:
     "everything that we've uploaded can go on anything"): one ready-made
     design on a product from each shelf (tools/lib/spots.js showcase), each
     tile opening that design on that product in the designer. After the
     shelves; removed again when the feed has none. */
  var TILE_LINK = /^https:\/\/design\.jtees\.net\/editor\.php\?product_base=\d+&readymade=\d+$/;
  var DESIGN_LINK = /^https:\/\/design\.jtees\.net\/ready-made\.php\?id=\d+$/;
  function showcase(sc) {
    var host = document.querySelector ? document.querySelector('#shop .pb-more') : null;
    if (!host) return;
    var old = document.getElementById('pb-showcase');
    if (old) old.parentNode.removeChild(old);
    if (!sc || !Array.isArray(sc.tiles) || typeof sc.name !== 'string' || !IMG_OK.test(sc.art || '') || !DESIGN_LINK.test(sc.link || '')) return;
    var el = function (tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
    var shelf = el('div', 'pb-shelf'); shelf.id = 'pb-showcase';
    var head = el('div', 'pb-shelf-h');
    head.appendChild(el('h3', null, 'One design, every product'));
    var all = el('a', null, 'See this design \u2192'); all.href = sc.link; all.setAttribute('data-from', 'home_showcase');
    head.appendChild(all);
    shelf.appendChild(head);
    shelf.appendChild(el('p', 'pb-sc-note', 'Any design goes on anything we sell. Here is \u201c' + sc.name + '\u201d on a few: tap one to open it in the designer.'));
    var tiles = [];
    sc.tiles.forEach(function (t) {
      if (!t || typeof t.name !== 'string' || !IMG_OK.test(t.photo || '') || !boxOk(t.box) || !TILE_LINK.test(t.link || '')) return;
      var a = el('a', 'pb-card'); a.href = t.link; a.setAttribute('data-from', 'home_showcase'); a.setAttribute('data-card', 'showcase');
      var im = el('div', 'pb-im');
      im.appendChild(mockup(t.photo, sc.art, t.box, t.bg, sc.name + ' on ' + t.name, function () { a.hidden = true; even(); }));
      a.appendChild(im);
      var bd = el('div', 'pb-bd');
      bd.appendChild(el('div', 'pb-nm', t.name));
      if (typeof t.price === 'string' && t.price) bd.appendChild(el('div', 'pb-pr', t.price));
      bd.appendChild(el('span', 'pb-go', 'Put it on this \u2192'));
      a.appendChild(bd);
      tiles.push(a);
    });
    /* Phones show two a row: an odd last tile would sit alone. A tile whose
       picture fails later goes, and so does the last one then left over; the
       strip goes when fewer than four are left. */
    if (tiles.length % 2) tiles.pop();
    if (tiles.length < 4) return;
    function even() {
      var shown = tiles.filter(function (a) { return !a.hidden; });
      if (shown.length % 2) { shown[shown.length - 1].hidden = true; shown.pop(); }
      if (shown.length < 4) shelf.hidden = true;
    }
    var row = el('div', 'pb-row');
    tiles.forEach(function (a) { row.appendChild(a); });
    shelf.appendChild(row);
    host.appendChild(shelf);
  }

  function refresh(d) {
    showcase(d.showcase);
    /* The homepage's "Ready-made designs" link (index.html) shows only while
       the designer lists a live one, so it never opens an empty page. */
    var rmLink = document.getElementById ? document.getElementById('jt-rm-link') : null;
    if (rmLink) rmLink.hidden = !(d.categories || []).some(function (c) { return /\/ready-made\.php$/.test(c.link || ''); });
    // Artwork-first designs open the exact design/product directly, without onboarding.
    window.fetch('/api/design-library').then(function(r){ if (!r.ok) throw new Error('Designs unavailable'); return r.json(); })
      .then(function(lib){ if (!lib.ok || !Array.isArray(lib.items)) return;
        var designs = lib.items.filter(function(r){ return r.kind !== 'clipart'; });
        /* The shelf's eight come from the server (tools/lib/home-picks.js):
           this week's staff picks, or the upcoming-holiday mix. A design still
           showing the gray "add your photo" box never shows; an older server
           sends no list, and the shelf keeps the featured-first order. */
        var byKey = {};
        designs.forEach(function(r){ byKey[r.kind + '-' + r.id] = r; });
        var home = lib.home && Array.isArray(lib.home.keys) ? lib.home.keys.map(function(k){ return Object.prototype.hasOwnProperty.call(byKey, k) ? byKey[k] : null; }).filter(Boolean) : [];
        var staff = home.length > 0 && lib.home.staff === true;
        if (!home.length) {
          home = designs.filter(function(r){ return r.stand_in !== true; });
          home.sort(function(a,b){ return Number(b.featured) - Number(a.featured); });
        }
        readyShelf(home, staff);
        if (rmLink) rmLink.hidden = designs.length === 0;
        /* The hero's "Pick a ready-made" door, the tools card and the shop's
           category tile for the same page show from the start: the shop keeps designs live, and a
           main door must not wait on a fetch or vanish in an outage. They go
           when the library answers that none is live. */
        ['hero-door-rm', 'tool-rm', 'cat-rm'].forEach(function (id) {
          var n = document.getElementById ? document.getElementById(id) : null;
          if (n) n.hidden = designs.length === 0;
        });
        /* The category tile shows the design the shelf leads with, so its
           picture is always one on sale today (the page's own is a sample). */
        var tileImg = document.getElementById && document.getElementById('cat-rm');
        tileImg = tileImg && tileImg.querySelector ? tileImg.querySelector('.pb-im img') : null;
        if (tileImg && home.length && IMG_OK.test(home[0].image || '')) { tileImg.src = home[0].image; tileImg.alt = home[0].name || tileImg.alt; }
      }).catch(function(){});
    var byLink = {};
    var products = d.products || [];
    (d.categories || []).concat(d.best || [], products).forEach(function (it) {
      /* A later list wins, but never with an emptier colour list. */
      var had = byLink[it.link];
      if (had && had.colors && had.colors.length && !(it.colors && it.colors.length)) {
        it = Object.assign({}, it, { colors: had.colors, color_count: had.color_count });
      }
      byLink[it.link] = it;
    });
    Array.prototype.forEach.call(pageCards, function (a) {
      var it = byLink[a.href];
      if (!it) {
        if (d.products_complete === true && /\/product\.php\?product_id=\d+$/.test(a.href)) a.hidden = true;
        /* A homepage category tile whose category the designer no longer
           lists (switched off, or no live product left) goes too, so a tile
           never opens an empty page; only when the list is the whole one. */
        if (d.categories_complete === true && a.getAttribute('data-from') === 'home_cats'
          && /\/products\.php\?category_id=\d+$/.test(a.href)) a.hidden = true;
        return;
      }
      /* A card with its own photo and line (data-own) keeps them: the feed's
         photo for Big Head Cutouts is only a drawing, and one "From" price
         undersells a pack. */
      if (a.getAttribute('data-own') === '1') return;
      /* An all-in card (mugs, pillows) keeps its photo, the feed's being the
         bare designer drawing, and its price unless the feed sends a real
         all-in one: an older or failing feed never turns a right price into
         "Priced as you design". */
      var allIn = a.getAttribute('data-all-in') === '1';
      var img = a.querySelector('.pb-im img');
      if (img && it.image && !allIn) img.src = it.image;
      var pr = a.querySelector('.pb-pr');
      /* The screen printing page shows the price at the smallest order we
         screen print (tools/lib/screen-from.js), never the price of one shirt. */
      var atMin = a.getAttribute('data-screen') === '1';
      if (pr && atMin) { if (it.screen && typeof it.screen.each === 'number' && typeof it.screen.qty === 'number') pr.textContent = 'From $' + it.screen.each.toFixed(2) + ' each at ' + it.screen.qty + ' pieces, 1-color print'; }
      else if (pr && allIn) { if (it.all_in && typeof it.from_price === 'number') pr.textContent = 'From $' + it.from_price.toFixed(2) + ' each, printing included'; }
      else if (pr) pr.textContent = typeof it.from_price !== 'number' ? 'Priced as you design'
        : 'From $' + it.from_price.toFixed(2) + (it.all_in ? ' each, printing included' : ' + printing');
      if (pr) dots(pr, it.colors, it.color_count);
    });
    /* A shelf whose every card is switched off goes too, so no heading sits
       over an empty row (the homepage's two-card Graduation & Events shelf). */
    Array.prototype.forEach.call(pageCards, function (a) {
      var sh = a.hidden && a.closest ? a.closest('.pb-shelf') : null;
      if (sh && !sh.hidden && Array.prototype.every.call(sh.querySelectorAll('a.pb-card'), function (c) { return c.hidden; })) sh.hidden = true;
    });
    /* The same for each "Shop by category" row. The "More to customize"
       heading sits between the two rows and goes with either: under the
       shop's own heading, a lone second row needs none. */
    ['.pb-cats-main', '.pb-cats-more'].forEach(function (q) {
      var row = document.querySelector ? document.querySelector(q) : null;
      if (!row || !Array.prototype.every.call(row.querySelectorAll('a.pb-card'), function (c) { return c.hidden; })) return;
      row.hidden = true;
      [row.previousElementSibling, row.nextElementSibling].forEach(function (h) {
        if (h && /\bpb-cats-h\b/.test(h.className)) h.hidden = true;
      });
    });
  }

  /* Up to 8 colour dots under the price, then "+N more" (the designer's own
     cards do the same), drawn into the empty row the page already holds so
     the card does not grow when the feed lands. The hex was checked by the
     server (tools/lib/shop-feed.js HEX — a test keeps the two the same); it is
     checked again here because it is written into a style. */
  var HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  var PHOTO = /^https:\/\/(?:res\.cloudinary\.com|cdn\.ssactivewear\.com)\/[^\s"'<>()\\]{1,300}$/;

  /* A dot shows its colour on the card (owner, 2026-10-19): pointing swaps the
     card photo, leaving the row puts it back, and a tap (a phone has no hover)
     keeps that colour instead of opening the product. */
  function cardImg(d) { var a = d.closest('a.pb-card'); return a && a.querySelector('.pb-im img'); }
  function mark(row, src) {
    Array.prototype.forEach.call(row.querySelectorAll('.pb-dot'), function (x) { x.classList.toggle('is-on', !!src && x.getAttribute('data-photo') === src); });
  }
  function showDot(d, pin) {
    var img = cardImg(d); if (!img) return;
    if (!img.getAttribute('data-orig')) img.setAttribute('data-orig', img.currentSrc || img.src);
    /* A colour photo that fails to load puts the card's own photo back. */
    img.onerror = function () { img.onerror = null; img.removeAttribute('data-pin'); img.src = img.getAttribute('data-orig'); mark(d.parentNode, null); };
    img.src = d.getAttribute('data-photo');
    if (pin) img.setAttribute('data-pin', img.src);
    mark(d.parentNode, img.src);
  }
  document.addEventListener('mouseover', function (e) {
    var d = e.target.closest && e.target.closest('.pb-dot[data-photo]'); if (d) showDot(d, false);
  });
  document.addEventListener('mouseout', function (e) {
    var row = e.target.closest && e.target.closest('.pb-dots');
    if (!row || (e.relatedTarget && row.contains(e.relatedTarget))) return;
    var first = row.querySelector('.pb-dot'), img = first && cardImg(first);
    if (!img || !img.getAttribute('data-orig')) return;
    img.src = img.getAttribute('data-pin') || img.getAttribute('data-orig');
    mark(row, img.getAttribute('data-pin'));
  });
  document.addEventListener('click', function (e) {
    var d = e.target.closest && e.target.closest('.pb-dot[data-photo]'); if (!d) return;
    e.preventDefault(); e.stopPropagation(); showDot(d, true);
  }, true);
  function dots(after, list, count) {
    if (!after.parentNode) return;
    var row = after.parentNode.querySelector('.pb-dots');
    if (!row) {
      row = document.createElement('div');
      row.className = 'pb-dots';
      after.parentNode.insertBefore(row, after.nextSibling);
    }
    while (row.firstChild) row.removeChild(row.firstChild);
    var cs = (list || []).filter(function (c) { return c && HEX.test(c.hex) && typeof c.name === 'string'; }).slice(0, 8);
    var total = Math.max(cs.length, typeof count === 'number' ? count : 0);
    if (total < 2 || !cs.length) { row.setAttribute('aria-hidden', 'true'); return; }
    row.removeAttribute('aria-hidden');
    row.setAttribute('role', 'img');
    /* The names, for a screen reader: a dot's title reaches a mouse only. */
    row.setAttribute('aria-label', 'Colors: ' + cs.map(function (c) { return c.name; }).join(', ') +
      (total > cs.length ? ' and ' + (total - cs.length) + ' more' : ''));
    cs.forEach(function (c) {
      var d = document.createElement('span');
      d.className = 'pb-dot';
      d.style.background = c.hex;
      d.title = c.name;
      /* Its colour's photo (checked by the server, again here: it becomes an img src). */
      if (typeof c.photo === 'string' && PHOTO.test(c.photo)) d.setAttribute('data-photo', c.photo);
      row.appendChild(d);
    });
    if (total > cs.length) {
      var more = document.createElement('span');
      more.className = 'pb-dots-more';
      more.textContent = '+' + (total - cs.length) + ' more';
      row.appendChild(more);
    }
  }

  /* The landing pages share /api/shop-feed's per-visitor limit with the quote
     form's token and photo uploads, so one answer is kept per tab for 10
     minutes: browsing twenty service pages asks once, not twenty times. */
  var KEY = 'jt_shop_feed7', TTL = 10 * 60 * 1000;
  function cached() {
    try {
      var c = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      return c && Date.now() - c.at < TTL ? c.d : null;
    } catch (e) { return null; }
  }
  function remember(d) {
    try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), d: d })); } catch (e) { /* private mode */ }
  }

  var hit = cached();
  if (hit) { refresh(hit); return; }

  fetch('/api/shop-feed', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.status === 200 ? r.json() : null; })
    .then(function (d) {
      if (!d) return;
      remember(d);
      refresh(d);
    })
    .catch(function () { /* keep the built-in cards */ });
})();
