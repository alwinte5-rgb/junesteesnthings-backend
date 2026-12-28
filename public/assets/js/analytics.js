/*
 * June's Tees — centralized site analytics (GA4 + Meta Pixel).
 *
 * ┌─ ACTIVATION ────────────────────────────────────────────────────────────┐
 * │ Replace the two placeholder IDs below with the real ones. Until then     │
 * │ this file is a safe no-op: nothing loads and nothing is tracked, so it   │
 * │ is safe to ship as-is.                                                    │
 * │                                                                          │
 * │   GA4_ID         Google Analytics → Admin → Data Streams → Web →         │
 * │                  "Measurement ID"  (looks like  G-XXXXXXXXXX)            │
 * │   META_PIXEL_ID  Meta Events Manager → Data Sources → your Pixel →       │
 * │                  "Pixel ID"  (a long number)                            │
 * └──────────────────────────────────────────────────────────────────────────┘
 *
 * CROSS-DOMAIN (important): the Design Studio at design.jtees.net is a
 * separate app/repo (lumise-designer). For a visitor who moves from
 * jtees.net → design.jtees.net to count as ONE session / ONE funnel, the
 * SAME GA4 Measurement ID must also be installed on design.jtees.net, and
 * both domains listed under GA4 Admin → Data Streams → Configure tag
 * settings → Configure your domains. The `linker` config below is the
 * jtees.net half of that; it is harmless until the other half is in place.
 */
(function () {
  'use strict';

  var GA4_ID = 'G-E65381594C';           // June's Tees & Things — ONE GA4 property across both domains (cross-domain funnel)
  var META_PIXEL_ID = '348199180594218'; // June's Tees Meta Pixel (same on both domains)
  var ADS_ID = 'AW-433023263';           // Google Ads conversion/remarketing tag

  /* A quote page's address IS its password (/q/<code> shows the customer's
     name, email, phone and address). On it: GA4 gets the address with the
     code replaced, and neither the Meta pixel (sends the full URL) nor Clarity
     (records the whole session) loads (Codex #138, fixed 2026-10-10). */
  var QUOTE_PAGE = /^\/q\/[^\/]+/.test(location.pathname);
  var gaOn = GA4_ID && GA4_ID.indexOf('XXXX') === -1;
  var fbOn = !QUOTE_PAGE && META_PIXEL_ID && META_PIXEL_ID.indexOf('XXXX') === -1;

  // ── Google Analytics 4 ────────────────────────────────────────────────
  if (gaOn) {
    var g = document.createElement('script');
    g.async = true;
    g.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA4_ID;
    document.head.appendChild(g);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    var gcfg = { linker: { domains: ['jtees.net', 'design.jtees.net'] } };
    if (QUOTE_PAGE) {
      var safe = location.pathname.replace(/^\/q\/[^\/]+/, '/q/:code');
      gcfg.page_location = location.origin + safe;
      gcfg.page_path = safe;
      gcfg.page_title = 'Quote';
    }
    window.gtag('config', GA4_ID, gcfg);
    // Google Ads tag (account 396-866-5737) rides the same gtag.js: lets Ads
    // see ad visitors for conversions and remarketing. Quote pages skip it —
    // it would send the private /q/<code> address.
    if (!QUOTE_PAGE) window.gtag('config', ADS_ID);
  }

  // ── Meta (Facebook) Pixel ─────────────────────────────────────────────
  if (fbOn) {
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return; n = f.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0';
      n.queue = []; t = b.createElement(e); t.async = !0;
      t.src = v; s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', META_PIXEL_ID);
    window.fbq('track', 'PageView');
  }

  // ── Microsoft Clarity (heatmaps + session recordings) ─────────────────
  var CLARITY_ID = 'xs2ulr5z6y';
  if (!QUOTE_PAGE && CLARITY_ID && CLARITY_ID.indexOf('XXXX') === -1) {
    (function (c, l, a, r, i, t, y) {
      c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
      t = l.createElement(r); t.async = 1; t.src = 'https://www.clarity.ms/tag/' + i;
      y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
    })(window, document, 'clarity', 'script', CLARITY_ID);
  }

  // ── Unified event helper ──────────────────────────────────────────────
  // Usage anywhere:  window.jtTrack('lead_captured', { source: 'quote-form' });
  // Money events go to Meta as its STANDARD events (fbq 'track'), which is
  // what ad optimisation reads; the designer's analytics.php maps the same.
  // Never put an email, phone or name in params — ids and amounts only.
  // A sent quote is this site's lead: Meta's 'Lead' is what a leads campaign
  // optimises for (the designer maps its generate_lead the same way).
  var META_STANDARD = { purchase: 'Purchase', add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout', quote_submitted: 'Lead' };
  // params.meta_event_id: the id the server sent the same event under
  // (Conversions API), so Meta counts it once. Meta only; GA never sees it.
  window.jtTrack = function (name, params) {
    params = params || {};
    var metaEventId = params.meta_event_id;
    if (metaEventId !== undefined) {
      params = Object.assign({}, params);
      delete params.meta_event_id;
    }
    if (gaOn && window.gtag) window.gtag('event', name, params);
    if (fbOn && window.fbq) {
      var std = META_STANDARD[name];
      if (std) {
        var fb = {};
        if (params.value !== undefined) fb.value = params.value;
        if (params.currency) fb.currency = params.currency;
        var eid = metaEventId || params.transaction_id;
        window.fbq('track', std, fb, eid ? { eventID: String(eid) } : undefined);
      } else {
        window.fbq('trackCustom', name, params);
      }
    }
  };

  // ── Auto-instrument clicks (zero per-link markup, covers every page) ───
  //   design.jtees.net links -> designer_open {href, from}  (designer discovery)
  //   /kit links             -> kit_open {from}  (occasion toolkit)
  //   #build-kit links       -> kit_open {from}  once a page (the kit built
  //                             into an event page; kit.js counts a first
  //                             press inside it the same way)
  //   a[data-card]           -> shop_card_click {kind, name, from}
  //   tel: links             -> phone_click + Meta 'Contact'
  //   sms: links             -> text_click  + Meta 'Contact'
  // One listener on the document rather than one per link, so cards a script
  // adds after load (the homepage's live Shop cards) are counted too.
  // `from` is the link's data-from, else the id of the section it sits in,
  // which is what tells a hero click from a Shop-card click.
  function whereFrom(a) {
    if (a.getAttribute('data-from')) return a.getAttribute('data-from');
    var sec = a.closest('section[id], header, footer, nav');
    return sec ? (sec.id || sec.tagName.toLowerCase()) : 'page';
  }
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (a.hasAttribute('data-card')) {
      /* Shelf cards (page-blocks.js) name the product in .pb-nm; the older
         cards in .nm. Reading only .nm sent every shelf click unnamed. */
      var nm = a.querySelector('.pb-nm, .nm');
      window.jtTrack('shop_card_click', {
        kind: a.getAttribute('data-card'),
        name: nm ? nm.textContent.trim().slice(0, 100) : '',
        from: whereFrom(a)
      });
    }
    if (href.indexOf('design.jtees.net') !== -1) {
      window.jtTrack('designer_open', { href: href, from: whereFrom(a) });
    } else if (/^(?:https:\/\/(?:www\.)?jtees\.net)?\/kit\/?(?:[?#]|$)/.test(href)) {
      /* The occasion toolkit (/kit). Its buttons carry data-from (hero_kit,
         cta_kit, <page>_kit_sticky on the phone bar), so this tells which
         one sends people to the kit. */
      window.jtTrack('kit_open', { from: whereFrom(a) });
    } else if (href === '#build-kit') {
      /* The same kit, built into this page (its hero, bottom and phone bar
         buttons jump down to it): opened once however many it takes. */
      if (!window.jtKitOpened) {
        window.jtKitOpened = true;
        window.jtTrack('kit_open', { from: whereFrom(a) });
      }
    } else if (href.indexOf('tel:') === 0) {
      window.jtTrack('phone_click', { number: href.replace('tel:', '') });
      if (fbOn && window.fbq) window.fbq('track', 'Contact');
    } else if (href.indexOf('sms:') === 0) {
      window.jtTrack('text_click', {});
      if (fbOn && window.fbq) window.fbq('track', 'Contact');
    }
  });
})();

/* First touch (plan Phase 1c): how this visitor FIRST found us, kept for 90
   days on .jtees.net so jtees.net and the Design Studio share it, and never
   overwritten. A quote request or order sends it along, and the owner's lead
   card shows "Came from: Google Ads / Instagram / …". Marketing tags only —
   no name, email or phone. Same block in lumise-designer/analytics.php;
   the server cleans it (tools/lib/first-touch.js). */
(function () {
  try {
    if (/(?:^|;\s*)jt_ft=/.test(document.cookie)) return;
    var q = new URLSearchParams(location.search), ft = {};
    var put = function (k, v, cap) { if (v) ft[k] = String(v).slice(0, cap); };
    put('src', q.get('utm_source'), 100); put('med', q.get('utm_medium'), 100); put('cmp', q.get('utm_campaign'), 120);
    put('gclid', q.get('gclid'), 300); put('fbclid', q.get('fbclid'), 300); put('msclkid', q.get('msclkid'), 300);
    var r = document.referrer || '';
    if (r && !/^https?:\/\/([a-z0-9-]+\.)*jtees\.net(\/|$)/i.test(r)) put('ref', r.split('?')[0], 200);
    put('land', location.hostname.replace(/^www\./, '') + location.pathname, 200);
    put('at', new Date().toISOString().slice(0, 10), 30);
    var dom = /(^|\.)jtees\.net$/.test(location.hostname) ? '; domain=.jtees.net' : '';
    document.cookie = 'jt_ft=' + encodeURIComponent(JSON.stringify(ft)) + '; max-age=' + (90 * 86400) +
      '; path=/' + dom + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
  } catch (e) { /* never break the page for analytics */ }
})();
