'use strict';

/* The holiday, event and new service pages (owner, 2026-10-17: "Christmas,
 * Valentine's day, Easter, mothers day, fathers day, juneteenth ... as new
 * pages loaded with seo and images"; "add sublimation as a service"; "lets
 * add a page for glasswear").
 *
 * Each page is written from public/assets/data/occasion-pages.json in the same
 * shape as the service pages (their styles are read from
 * services/event-decor.html, so the pages always match), then given the same
 * blocks every service page gets: the main photo, the Google rating, shop
 * photos, product cards and reviews (tools/page-blocks.js), and the menu and
 * footer (tools/site-nav.js).
 *
 * A holiday page's "when to order" line comes from the marketing calendar
 * (tools/lib/marketing-calendar.js), so the page and the calendar agree.
 *
 *   node tools/occasion-pages.js --write   write every page
 *   node tools/occasion-pages.js --check   list pages that have drifted (exit 1)
 *   node tools/occasion-pages.js --preview <path> > page.html
 *                                           one page with every switched-off block on
 */

const fs = require('node:fs');
const path = require('node:path');
const { escHtml: esc } = require('./lib/html-escape');
const CAL = require('./lib/marketing-calendar');
const SL = require('./lib/sinalite');
const TC = require('./lib/table-cover');
const SERVICES = require('./lib/services');

const PUBLIC = path.join(__dirname, '..', 'public');
const DATA = path.join(PUBLIC, 'assets', 'data', 'occasion-pages.json');
const SITE = 'https://www.jtees.net';
const TEMPLATE = path.join(PUBLIC, 'services', 'event-decor.html');

/* The service pages' own stylesheet: the first <style> block of the template. */
function baseStyle() {
  const t = fs.readFileSync(TEMPLATE, 'utf8');
  const a = t.indexOf('<style>');
  const b = t.indexOf('</style>', a);
  if (a === -1 || b === -1) throw new Error('services/event-decor.html has no <style> block to copy');
  return t.slice(a, b + '</style>'.length);
}

/* The LocalBusiness block every page carries, copied from the template. */
function businessSchema() {
  const t = fs.readFileSync(TEMPLATE, 'utf8');
  const m = t.match(/<script type="application\/ld\+json">\s*\{\s*"@context": "https:\/\/schema\.org",\s*"@type": \["LocalBusiness"[\s\S]*?<\/script>/);
  if (!m) throw new Error('services/event-decor.html has no LocalBusiness schema to copy');
  return m[0];
}

const strip = (s) => String(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

/* Written as the date RULE, never a computed date: the pages are static, and a
   computed "order by" goes stale the day it passes (Halloween's would have
   said "Order by October 17" until Halloween). */
function orderNote(page) {
  if (!page.calendar) return '';
  const o = CAL.OCCASIONS.find((x) => x.id === page.calendar);
  if (!o || !o.note) throw new Error(`${page.path}: calendar "${page.calendar}" has no note in tools/lib/marketing-calendar.js`);
  return `<p class="lead" style="margin-bottom:0"><strong>When to order:</strong> ${esc(o.note)} ${o.orderNote ? `${esc(o.orderNote)} Small` : 'Order at least 2 weeks ahead: small'} orders take 5–10 business days and larger orders 7–14 after you order (or approve your proof, if we design it). Need it sooner? Rush is available for a fee.</p>`;
}

/* PRINTED PRODUCTS (kind "print", plan step 5, owner 2026-10-20): calendars,
   table covers, X-frames, stickers and labels, brochures and pouches, bought
   from the print partner and resold. Their prices are written from the same
   SinaLite table the staff quote reads (tools/lib/sinalite.js), at each run
   SinaLite sells, through the same eachFor(), so the page and a staff quote
   for that quantity agree to the cent. A re-capture changes the table, the
   --check below fails, and the pages are written again. */
const money = (n) => '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const count = (n) => n.toLocaleString('en-US');

/* The 6 ft table cover is printed in our shop, not bought from SinaLite
   (owner, 2026-10-21), so its table comes from tools/lib/table-cover.js, the
   same numbers tools/add-table-cover.js gives the quote engine. One row per
   band, labelled as a range (1–4, 5–9 ...), so no total is shown: a range has
   none. The owner calls them estimates (2026-10-28). Ready on the in-house
   window (server.js JT_PROD_MIN/MAX). */
const IN_HOUSE_LEAD = [7, 10];
function tableCoverFamily() {
  const rows = TC.BANDS.map(([q, label]) => ({ q, label, cells: [TC.priceEach(q, 1), TC.priceEach(q, 2)] }));
  return { key: 'table_cover', lead: IN_HOUSE_LEAD, rows, estimate: true,
    cols: [{ label: 'Printed one side (front)' }, { label: 'Printed two sides (front and back)' }],
    f: { label: 'Table Cover — 6 ft', any_qty: false,
      pp_note: 'These prices are estimates: your final price is on your quote. Each price includes the cover and its delivery to our shop.' } };
}

function printFamilies(page) {
  const t = SL.table();
  return page.print.families.map((k) => {
    if (k === 'table_cover_inhouse') return tableCoverFamily();
    const f = t.families[k];
    if (!f) throw new Error(`${page.path}: no SinaLite family "${k}" in tools/data/sinalite-costs.json`);
    const cols = [];
    for (const m of f.materials) for (const z of f.sizes) {
      cols.push({ label: [f.materials.length > 1 ? m.label : '', f.sizes.length > 1 ? z.label : ''].filter(Boolean).join(', ') || `${m.label}, ${z.label}`,
        ladder: f.prices[m.key][z.key][''] });
    }
    /* f.runs is every run any option sells; an option whose own minimum is
       higher has no price at the smaller runs, shown as a dash (null). The
       first row must price somewhere, or the page would say nothing. */
    const rows = f.runs.map((q) => ({ q, cells: cols.map((c) => SL.eachFor(c.ladder, q, f.any_qty, f.design_in)) }));
    if (!rows.length || !rows[0].cells.some((e) => e > 0)) throw new Error(`${page.path}: ${k} has no price at its smallest run`);
    return { key: k, f, cols, rows, lead: SL.leadDays(k) };
  });
}

/* The lowest price each anywhere on the page, the quantity it takes, and the
   smallest order with what it costs: the "from" line says all three, so a
   10,000-piece price is never read as the price of 25. */
function printSummary(fams) {
  let low = null, start = null, high = 0, offers = 0;
  for (const fm of fams) {
    for (const r of fm.rows) for (const e of r.cells) {
      if (!(e > 0)) continue;
      offers++;
      if (e > high) high = e;
      if (!low || e < low.each) low = { each: e, q: r.q, label: r.label || '', estimate: !!fm.estimate };
    }
    const first = fm.rows[0];
    const each = Math.min(...first.cells.filter((e) => e > 0));
    if (!start || first.q < start.q || (first.q === start.q && each * first.q < start.total)) start = { q: first.q, total: Math.round(each * first.q * 100) / 100 };
  }
  const lead = [Math.min(...fams.map((x) => x.lead[0])), Math.max(...fams.map((x) => x.lead[1]))];
  return { low, start, high, offers, lead };
}

/* Where the lowest price applies: its band label ("100+") on a banded table,
   the run itself ("250") on a SinaLite one. */
const lowAt = (low) => (low.label ? esc(low.label) : count(low.q));

/* Design is in the print price only where the family carries it (stickers
   and labels, design_in, owner 2026-10-20); everywhere else it is not
   (owner, 2026-10-20: "make sure that the customer is aware that if they need to design ... they will have a design
   fee"). The fees a page names come from tools/lib/services.js, the list the
   quote form charges, so the two cannot disagree. */
function designBox(page) {
  /* Design already inside every price on the page (sinalite.js design_in). */
  const inside = page.print.families.map((k) => (SL.table().families[k] || {}).design_in || 0);
  if (inside.length && inside.every((x) => x > 0)) {
    return `<div class="pp-design">
      <h3>Design is included</h3>
      <p>Every price above includes ${money(Math.max(...inside))} of design work: we set up your logo or artwork on the shape and size you pick and send a proof. There is no separate design fee, and nothing prints until you approve the proof.</p>
    </div>`;
  }
  /* Setup at no charge (stickers and labels, owner 2026-10-20: "stickers
     are easy setup. no $25"). */
  if (page.print.setup_free) {
    return `<div class="pp-design">
      <h3>Setup is free</h3>
      <p>Send your logo or artwork and we set it up on the shape and size you pick and send a proof, at no extra charge. Nothing prints until you approve the proof.</p>
    </div>`;
  }
  const fees = (page.print.design_fees || []).map((f) => ({ label: f.label, price: Number(SERVICES.service(f.service).price) }));
  return `<div class="pp-design">
      <h3>${esc(page.print.design_h3 || 'Need it designed? That is a separate fee')}</h3>
      <p>The prices above are for printing your finished file. ${page.print.design_note ? esc(page.print.design_note) + ' ' : ''}If you need us to design it, a design fee is added to your quote${fees.length ? ':' : ', and you see it before any work starts.'}</p>
      ${fees.length ? `<ul>${fees.map((f) => `<li>${esc(f.label)}: <b>${money(f.price)}</b></li>`).join('')}</ul>
      <p>You see the fee on your quote before any work starts, and nothing prints until you approve the proof.</p>` : ''}
    </div>`;
}

/* Photos on a printed-product page (owner, 2026-10-20: "each page needs to
   have photos, they could be stock photos"). Stock photos are licensed free
   for commercial use (Unsplash); `source` in the data records where each came
   from. They are never captioned as the shop's own work. A photo of the
   shop's own work carries `own: true` instead of a source (owner,
   2026-10-21: "make sure the table cover image I have is presented"). */
function photoStrip(page) {
  const photos = page.print.photos || [];
  for (const ph of photos) {
    if (!/^[a-z0-9-]{1,60}$/.test(String(ph.file)) || !(Number.isInteger(ph.w) && ph.w > 0) || !(Number.isInteger(ph.h) && ph.h > 0)) {
      throw new Error(`${page.path}: photo ${JSON.stringify(ph.file)} needs a plain file name and whole-number w/h`);
    }
  }
  if (!photos.length) return '';
  return `<div class="pp-photos">${photos.map((ph, i) => `<img src="/assets/images/print/${esc(ph.file)}.jpg" alt="${esc(ph.alt)}" width="${ph.w}" height="${ph.h}"${ph.pos && /^[a-z0-9% ]{1,30}$/.test(ph.pos) ? ` style="object-position:${ph.pos}"` : ''}${i ? ' loading="lazy"' : ' fetchpriority="high"'} />`).join('')}</div>`;
}
const photoUrl = (page) => (page.print && (page.print.photos || [])[0] ? `${SITE}/assets/images/print/${page.print.photos[0].file}.jpg` : null);

/* The colors a product comes in (owner, 2026-10-21: "add available colors
   to website"). page.print.colors names the list's source; the list itself
   is the supplier's, never typed into the page data. */
function colorsBox(page) {
  if (page.print.colors !== 'table_cover') return '';
  const list = TC.COLORS;
  return `<div class="pp-colors">
      <h3>Cover colors</h3>
      ${list.length
        ? `<p>${list.length} cover colors. ${esc(TC.SUBLIMATED.join(' and '))} covers are sublimated: the ink is dyed into the fabric, so there is nothing to feel. Every other color is printed with DTF. Tell us the color you want on the quote form and we confirm it is in stock:</p>
      <ul>${list.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`
        : '<p>The covers come in about 30 colors, from black, white and navy to bright and pastel shades. Tell us the color you want on the quote form and we confirm it is in stock.</p>'}
    </div>`;
}

function pricesSection(page, fams, sum) {
  const tables = fams.map((fm) => `<div class="pp-fam">
      <h3>${esc(fm.f.label)}</h3>
      <div class="pp-scroll"><table class="pp-table">
        <thead><tr><th scope="col">Quantity</th>${fm.cols.map((c) => `<th scope="col">${esc(c.label)}</th>`).join('')}</tr></thead>
        <tbody>
        ${fm.rows.map((r) => `<tr><th scope="row">${r.label ? esc(r.label) : count(r.q)}</th>${r.cells.map((e) => (e > 0 ? `<td><b>${money(e)}</b> each${r.label ? '' : `<span>${money(Math.round(e * r.q * 100) / 100)} total</span>`}</td>` : '<td>&mdash;<span>not sold at this quantity</span></td>')).join('')}</tr>`).join('\n        ')}
        </tbody>
      </table></div>
      <p class="pp-note">${fm.f.pp_note ? esc(fm.f.pp_note) : fm.f.any_qty
        ? `Any quantity from ${count(fm.rows[0].q)}. A quantity between two rows pays the lower row's price each, or the next row's total if that is less.`
        : 'We only sell in these quantities.'}</p>
    </div>`).join('\n    ');
  return `<section class="pp-prices" id="prices">
  <div class="container">
    ${photoStrip(page)}
    <div class="section-tag">Prices</div>
    <h2>${esc(page.print.prices_h2)}</h2>
    <p class="lead">${sum.low.estimate ? 'Estimated prices: from' : 'From'} <b>${money(sum.low.each)} each</b> at ${lowAt(sum.low)}. The smallest order is ${count(sum.start.q)} for ${money(sum.start.total)}. Every price includes shipping to our Lakeview shop for pickup; we can also ship your order straight to you or your event, quoted with your order. Sales tax is added to the quote. Ready about ${sum.lead[0]} to ${sum.lead[1]} business days after you approve the proof.</p>
    ${tables}
    ${colorsBox(page)}
    ${designBox(page)}
    <div class="hero-btns"><a href="#get-quote" class="btn btn-gold">Get a Free Quote</a><a href="tel:+17739004592" class="btn btn-outline-white pp-call">📞 Call Us</a></div>
  </div>
</section>`;
}

const PRINT_STYLE = `<style>
    .pp-prices .pp-fam{margin:0 0 2rem;}
    .pp-prices h3{font-size:1.15rem;font-weight:800;color:var(--navy);margin:0 0 .75rem;}
    .pp-scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--border);border-radius:var(--radius);}
    .pp-table{border-collapse:collapse;width:100%;min-width:420px;font-size:.9rem;}
    .pp-table th,.pp-table td{padding:.6rem .8rem;text-align:left;border-bottom:1px solid var(--border);vertical-align:top;}
    .pp-table thead th{background:var(--off-white);color:var(--navy);font-weight:700;font-size:.8rem;}
    .pp-table tbody th{color:var(--navy);font-weight:700;white-space:nowrap;}
    .pp-table td b{color:var(--navy);}.pp-table td span{display:block;font-size:.78rem;color:var(--muted);}
    .pp-note{font-size:.85rem;color:var(--muted);margin:.6rem 0 0;max-width:720px;}
    .pp-call{border:1px solid var(--border);}
    .pp-photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:0 0 2rem;}
    .pp-photos img{width:100%;height:260px;object-fit:cover;border-radius:var(--radius);display:block;}
    .pp-colors{margin:1.5rem 0;max-width:720px;}.pp-colors p{font-size:.92rem;margin:.3rem 0;}
    .pp-colors ul{list-style:none;padding:0;margin:.5rem 0 0;display:flex;flex-wrap:wrap;gap:6px;}
    .pp-colors li{border:1px solid var(--border);border-radius:999px;padding:.25rem .7rem;font-size:.85rem;background:#fff;}
    .pp-design{border:2px solid var(--gold);border-radius:var(--radius);padding:1rem 1.25rem;margin:1.5rem 0;max-width:720px;background:#fff;}
    .pp-design h3{margin:0 0 .4rem;}.pp-design p{font-size:.92rem;margin:.3rem 0;}.pp-design ul{margin:.4rem 0 .4rem 1.2rem;font-size:.95rem;}
    @media(max-width:768px){.container{padding:0 16px;}}
  </style>`;

/* The owner's own banner for an occasion (Christmas 2026: "use it where it
   can be best displayed"), whole above the hero, never cropped: its words are
   part of the picture. It leads to the page's own products. */
function bannerHtml(b, from) {
  return require('./lib/seasonal').bannerImg(b, { href: '#pb-products-h', cls: 'occ-banner', from: `${from}_banner`,
    style: 'display:block;max-width:1400px;margin:0 auto', imgStyle: 'display:block;width:100%;height:auto' });
}

/* An event page's own buttons (owner, 2026-12-02, Grad Era: "fix it").
   `design` sends "Design Your Own" to the occasion's designs in the online
   designer instead of the whole catalog. `text` adds a "Text GRAD" button
   whose message is the keyword alone, so the server's keyword reply answers
   it (tools/lib/grad-keyword.js); the site's "Text Us" link fills in a
   sentence, which the reply rightly ignores. Both are checked here, so a typo
   fails the build instead of shipping a dead button. */
const DESIGNER = /^https:\/\/design\.jtees\.net\/[a-z]+\.php(\?[a-z_]+=[a-z0-9-]+)?$/;
function designHref(page) {
  if (page.design === undefined) return 'https://design.jtees.net/products.php';
  if (!DESIGNER.test(String(page.design))) throw new Error(`${page.path}: "design" must be a design.jtees.net page, got ${JSON.stringify(page.design)}`);
  return page.design;
}
function textButton(page, from) {
  if (page.text === undefined) return '';
  const GK = require('./lib/grad-keyword');
  if (!/^[A-Z0-9]{2,12}$/.test(String(page.text)) || !GK.isKeyword(page.text)) {
    throw new Error(`${page.path}: "text" must be a keyword the server answers (tools/lib/grad-keyword.js), got ${JSON.stringify(page.text)}`);
  }
  return `<a href="sms:+17739004592?&amp;body=${page.text}" class="btn btn-outline-white" data-from="${from}">💬 Text ${page.text} to (773) 900-4592</a>`;
}

/* The occasion toolkit (owner, 2026-12-12: "occasion cards on the front";
   ~/.claude/plans/occasion-toolkit.md: "each occasion page links to its own
   card"). `kit` = { occasion, label }: the page's gold button opens /kit at
   that occasion's card (the kit page reads ?o=). It shows only while the kit
   itself is on (tools/lib/kit.js KIT_ON, the one switch, which also opens
   the /kit page: tests/occasion-pages.test.js checks kit.js serves it), so
   the page never links to a page that answers 404; --preview shows it to
   look at first.
   The occasion must be one the kit asks its own questions for, so a typo
   fails the build instead of opening the general card. */
const KIT_OCC = /^[a-z0-9]+(-[a-z0-9]+){0,5}$/;
function kitLink(page, opts) {
  if (page.kit === undefined) return null;
  const KIT = require('./lib/kit');
  const k = page.kit;
  if (!k || typeof k !== 'object' || !KIT_OCC.test(String(k.occasion)) || !Object.prototype.hasOwnProperty.call(KIT.QUESTIONS, k.occasion)) {
    throw new Error(`${page.path}: "kit.occasion" must be an occasion the kit asks its own questions for (tools/lib/kit.js QUESTIONS), got ${JSON.stringify(k && k.occasion)}`);
  }
  /* Plain words (escaped again on the way out): letters, numbers, spaces and
     ' & ! - , with at least one letter. */
  if (typeof k.label !== 'string' || !/^[A-Za-z0-9' &!-]{3,30}$/.test(k.label) || !/[A-Za-z]/.test(k.label)) {
    throw new Error(`${page.path}: "kit.label" must be 3 to 30 letters, numbers, spaces and ' & ! -, got ${JSON.stringify(k.label)}`);
  }
  if (!(KIT.KIT_ON === true || opts.preview)) return null;
  return { href: `/kit?o=${k.occasion}`, label: k.label };
}
const kitButton = (kit, from) => (kit ? `<a href="${esc(kit.href)}" class="btn btn-gold" data-from="${from}">✨ ${esc(kit.label)} &rarr;</a>` : '');

/* GRAD ERA EXTRAS (owner, 2026-12-07: "Lets do 1-4 dont activate anything
   right now"): packages, more products and a photo guide, brought over from
   the retired 2026 grad pages. Each block in the page data has its own
   switch, "live", and renders nothing while it is false. They are checked on
   every run anyway, so a typo fails the build the day it is typed, not the
   day the block goes live. `--preview <path>` renders a page with every block
   on, to look at before switching any of them on. */
const GP = require('./lib/grad-packages');
const QPICKS = require('./lib/quote-picks');
const EXTRAS = ['packages', 'more_products', 'photo_guide'];
const SITE_LINK = /^\/[a-z0-9][a-z0-9/-]*\.html$/;
const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
/* Both copies of the grad questions switch: the server's and the browser's. */
const gradQuestionsOn = () => QPICKS.GRAD_QUESTIONS_ON === true &&
  /\n  var GRAD_ON = true;\n/.test(fs.readFileSync(path.join(PUBLIC, 'assets', 'js', 'quote-form.js'), 'utf8'));

function checkExtras(page) {
  const bad = [];
  if (page.kind === 'print' && EXTRAS.some((k) => page[k] !== undefined)) bad.push(`${page.path}: packages, more products and the photo guide are for event pages`);
  if (page.packages !== undefined) {
    /* The server prices, and the quote form names, the graduation page's
       packages only (tools/lib/grad-packages.js PAGE). */
    if (page.path !== GP.PAGE) bad.push(`${page.path}: packages belong on ${GP.PAGE} only`);
    bad.push(...GP.validate(page.packages, page.path));
    /* "Get this package" sends the package id through the grad questions;
       with them off the shop would never learn which package was picked. */
    if (page.packages && page.packages.live === true && !gradQuestionsOn()) {
      bad.push(`${page.path}: switch on the grad questions before the packages (GRAD_QUESTIONS_ON in tools/lib/quote-picks.js and GRAD_ON in public/assets/js/quote-form.js)`);
    }
  }
  const mp = page.more_products;
  if (mp !== undefined) {
    if (!mp || typeof mp.live !== 'boolean' || !isText(mp.h2, 120) || !isText(mp.intro, 300) || !Array.isArray(mp.list) || !mp.list.length || mp.list.length > 40) {
      bad.push(`${page.path}: more_products needs live (true/false), h2, intro and a list of 1-40 products`);
    } else {
      for (const p of mp.list) {
        if (!p || !isText(p.name, 60) || !isText(p.text, 200)) bad.push(`${page.path}: each more_products item needs a name (up to 60) and text (up to 200)`);
        else if (p.link !== undefined && !SITE_LINK.test(String(p.link)) && !DESIGNER.test(String(p.link))) bad.push(`${page.path}: "${p.name}" link must be a jtees.net page or a design.jtees.net page`);
      }
    }
  }
  const pg = page.photo_guide;
  if (pg !== undefined) {
    if (!pg || typeof pg.live !== 'boolean' || !isText(pg.h2, 120) || !isText(pg.intro, 300) || !isText(pg.send, 300) ||
        !Array.isArray(pg.groups) || !pg.groups.length || pg.groups.length > 8 ||
        pg.groups.some((g) => !g || !isText(g.h3, 80) || !Array.isArray(g.tips) || !g.tips.length || g.tips.length > 8 || g.tips.some((t) => !isText(t, 200)))) {
      bad.push(`${page.path}: photo_guide needs live (true/false), h2, intro, send and 1-8 groups of 1-8 tips`);
    }
  }
  if (bad.length) throw new Error(bad.join('\n'));
}

const shown = (blk, opts) => !!blk && (blk.live === true || !!opts.preview);

/* Where this page's quote buttons go. With the grad questions switched on
   (tools/lib/quote-picks.js GRAD_QUESTIONS_ON), the graduation page's quote
   requests say so, and the form asks the grad questions. */
const quoteHref = (page) => (QPICKS.GRAD_QUESTIONS_ON && page.calendar === 'graduation' ? '/contact?for=graduation' : '/contact');

function packagesSection(page, opts) {
  const blk = page.packages;
  if (!shown(blk, opts)) return '';
  const groups = [];
  for (const p of blk.list) {
    let g = groups.find((x) => x.name === p.group);
    if (!g) groups.push(g = { name: p.group, list: [] });
    g.list.push(p);
  }
  return `<section id="packages">
  <div class="container">
    <div class="section-tag">Packages</div>
    <h2>${esc(blk.h2)}</h2>
    <p class="lead">${esc(blk.intro)}</p>
    ${groups.map((g) => `<h3 class="gx-group">${esc(g.name)}</h3>
    <div class="gx-grid">${g.list.map((p) => `
      <div class="gx-card">
        <h4>${esc(p.name)}</h4>
        <p class="gx-blurb">${esc(p.blurb)}</p>
        <ul>${p.items.map(([k, q]) => `<li>${esc(GP.itemText(k, q))}</li>`).join('')}</ul>
        <p class="gx-price" data-gp="${esc(p.id)}">Price on your quote</p>
        <a href="/contact?for=graduation&amp;package=${esc(p.id)}" class="btn btn-gold" data-from="package_${esc(p.id)}">Get this package</a>
      </div>`).join('')}
    </div>`).join('\n    ')}
  </div>
</section>
<script>
(function () {
  var els = document.querySelectorAll('[data-gp]');
  if (!els.length || !window.fetch) return;
  fetch('/api/grad-packages').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d || !Array.isArray(d.packages)) return;
    var by = new Map();
    d.packages.forEach(function (p) { if (p && typeof p.id === 'string') by.set(p.id, p.price); });
    els.forEach(function (el) {
      var v = by.get(el.getAttribute('data-gp'));
      if (typeof v === 'string' && /^\\d{1,6}\\.\\d{2}$/.test(v)) el.textContent = '$' + v;
    });
  }).catch(function () {});
})();
</script>
`;
}

function moreProductsSection(page, opts) {
  const blk = page.more_products;
  if (!shown(blk, opts)) return '';
  return `<section class="alt" id="more-products">
  <div class="container">
    <div class="section-tag">More ideas</div>
    <h2>${esc(blk.h2)}</h2>
    <p class="lead">${esc(blk.intro)}</p>
    <div class="gx-grid">${blk.list.map((p) => `
      <div class="gx-card">
        <h4>${esc(p.name)}</h4>
        <p class="gx-blurb">${esc(p.text)}</p>
        <a href="${esc(p.link || quoteHref(page))}" class="gx-link">${p.link ? 'See it' : 'Ask for a quote'} &rarr;</a>
      </div>`).join('')}
    </div>
  </div>
</section>
`;
}

function photoGuideSection(page, opts) {
  const blk = page.photo_guide;
  if (!shown(blk, opts)) return '';
  return `<section id="photo-guide">
  <div class="container">
    <div class="section-tag">Photo guide</div>
    <h2>${esc(blk.h2)}</h2>
    <p class="lead">${esc(blk.intro)}</p>
    <div class="gx-grid">${blk.groups.map((g) => `
      <div class="gx-card">
        <h4>${esc(g.h3)}</h4>
        <ul>${g.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      </div>`).join('')}
    </div>
    <p class="lead">${esc(blk.send)}</p>
  </div>
</section>
`;
}

const EXTRAS_STYLE = `<style>
    .gx-group{font-size:.95rem;font-weight:800;color:var(--navy);text-transform:uppercase;letter-spacing:.05em;margin:1.75rem 0 .5rem;}
    .gx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;margin:1rem 0 1.5rem;}
    .gx-card{background:#fff;border:1px solid var(--border);border-radius:var(--radius);padding:1.1rem 1.2rem;display:flex;flex-direction:column;}
    .gx-card h4{margin:0 0 .3rem;font-size:1.1rem;font-weight:800;color:var(--navy);}
    .gx-blurb{font-size:.9rem;color:var(--muted);margin:0 0 .6rem;}
    .gx-card ul{margin:0 0 .8rem 1.1rem;padding:0;font-size:.92rem;}
    .gx-price{font-weight:800;font-size:1.1rem;color:var(--navy);margin:auto 0 .7rem;}
    .gx-link{margin-top:auto;font-weight:700;color:#0E78B8;}
  </style>`;

function render(page, style, business, now, opts = {}) {
  const url = `${SITE}/${page.path}`;
  const print = page.kind === 'print';
  if (print && (page.design !== undefined || page.text !== undefined || page.kit !== undefined)) throw new Error(`${page.path}: "design", "text" and "kit" are for event pages; a print page has no Design Your Own, Text or kit button`);
  checkExtras(page);
  /* With the kit on, it is the page's gold button and Design Your Own steps
     back to a plain one. */
  const kit = kitLink(page, opts);
  const extrasTop = print ? '' : packagesSection(page, opts) + moreProductsSection(page, opts);
  const extrasGuide = print ? '' : photoGuideSection(page, opts);
  const fams = print ? printFamilies(page) : null;
  const sum = print ? printSummary(fams) : null;
  const ogImage = page.hero ? `${SITE}/assets/images/work/${esc(page.hero)}.jpg` : esc((print && photoUrl(page)) || `${SITE}/assets/images/social-share.jpg`);
  const title = page.title;
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
    /* Services have a section to point at; holidays and events have no page
       of their own above them, so they sit straight under Home. */
    ...(page.kind === 'service' ? [{ '@type': 'ListItem', position: 2, name: 'Services', item: `${SITE}/#services` }] : []),
    { '@type': 'ListItem', position: page.kind === 'service' ? 3 : 2, name: strip(page.h1), item: url }] };
  const service = { '@context': 'https://schema.org', '@type': 'Service', serviceType: strip(page.h1).replace(/ in Chicago$/, ''),
    provider: { '@type': 'LocalBusiness', '@id': `${SITE}/#business`, name: "June's Tees & Things" }, areaServed: { '@type': 'City', name: 'Chicago' }, url };
  const product = print ? { '@context': 'https://schema.org', '@type': 'Product', name: page.print.product, description: page.meta, url,
    ...(page.hero ? { image: `${SITE}/assets/images/work/${page.hero}.jpg` } : photoUrl(page) ? { image: photoUrl(page) } : {}),
    brand: { '@type': 'Brand', name: "June's Tees & Things" },
    offers: { '@type': 'AggregateOffer', priceCurrency: 'USD', lowPrice: sum.low.each.toFixed(2), highPrice: sum.high.toFixed(2), offerCount: sum.offers,
      ...(sum.low.estimate ? { description: 'Estimated prices; the final price is on your quote.' } : {}),
      seller: { '@type': 'LocalBusiness', '@id': `${SITE}/#business`, name: "June's Tees & Things" } } } : null;
  const faq = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: page.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) };
  const sections = page.sections.map((s, i) => `<section${i % 2 ? ' class="alt"' : ''}>
  <div class="container">
    ${i === 0 ? `<div class="section-tag">${{ service: 'The service', print: 'The product' }[page.kind] || 'Ideas &amp; planning'}</div>\n    ` : ''}<h2>${esc(s.h2)}</h2>
    ${s.p.map((p) => `<p class="lead">${esc(p)}</p>`).join('\n    ')}${i === page.sections.length - 1 ? '\n    ' + orderNote(page) : ''}
  </div>
</section>`).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(page.meta)}" />
  <link rel="canonical" href="${url}" />
  <link rel="icon" href="/favicon.ico" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(page.meta)}" />
  <meta property="og:image" content="${ogImage}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="June's Tees &amp; Things" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(page.meta)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet" />
  ${style}${print ? '\n  ' + PRINT_STYLE : ''}${extrasTop || extrasGuide ? '\n  ' + EXTRAS_STYLE : ''}
  ${business}
  <script type="application/ld+json">${json(crumbs)}</script>
  <script type="application/ld+json">${json(service)}</script>
  <script type="application/ld+json">${json(faq)}</script>${product ? `\n  <script type="application/ld+json">${json(product)}</script>` : ''}
  <script src="/assets/js/analytics.js"></script>
</head>
<body${print ? ` data-jt-pick="${esc(page.print.pick)}"` : ''}>
${page.banner ? bannerHtml(page.banner, require('./page-blocks').fromTag(page.path)) + '\n' : ''}<section class="hero">
  <div class="container">
    <div class="hero-eyebrow">${page.eyebrow}</div>
    <h1>${page.h1}</h1>
    <p>${esc(page.pitch)}</p>
    <div class="hero-btns">${print
      ? `<a href="#get-quote" class="btn btn-gold">Get a Free Quote &rarr;</a><a href="#prices" class="btn btn-outline-white">See Prices</a>`
      : `${kitButton(kit, 'hero_kit')}<a href="${esc(designHref(page))}" class="btn ${kit ? 'btn-outline-white' : 'btn-gold'}">🎨 Design Your Own &rarr;</a>${textButton(page, 'hero_text')}<a href="${quoteHref(page)}" class="btn btn-outline-white">Request a Quote</a>`}<a href="tel:+17739004592" class="btn btn-outline-white">📞 Call Us</a></div>
    <div class="hero-badges">${print ? `<span class="hero-badge">From ${money(sum.low.each)} each at ${lowAt(sum.low)}${sum.low.estimate ? ' (estimate)' : ''}</span>` : ''}${page.badges.map((b) => `<span class="hero-badge">${b}</span>`).join('')}</div>
  ${/* the blank line is where page-blocks.js puts the main photo; it keeps the same shape on every run */ ''}
</div>
</section>
${print ? pricesSection(page, fams, sum) + '\n' : ''}${extrasTop}${sections}${extrasGuide ? '\n' + extrasGuide.trimEnd() : ''}
<section class="alt">
  <div class="container">
    <div class="section-tag">Common questions</div>
    <h2>${esc(strip(page.h1).replace(/ in Chicago$/, ''))} FAQs</h2>
    <div class="faq-list">
      ${page.faq.map((f) => `<details class="faq-item"><summary class="faq-q">${esc(f.q)}</summary><div class="faq-a">${esc(f.a)}</div></details>`).join('\n      ')}
    </div>
  </div>
</section>
<section class="cta-band">
  <div class="container">
    <div class="section-tag">Ready to order?</div>
    <h2>${esc(page.cta.h2)}</h2>
    <p>${esc(page.cta.p)} We reply within one business day.</p>
    <div class="hero-btns" style="justify-content:center">${kitButton(kit, 'cta_kit')}<a href="${print ? '#get-quote' : quoteHref(page)}" class="btn ${kit ? 'btn-outline-white' : 'btn-gold'}">Get a Quote</a>${print ? '' : textButton(page, 'cta_text')}<a href="tel:+17739004592" class="btn btn-outline-white">📞 Call Now</a></div>
  </div>
</section>
<section style="background:#fff;padding:3rem 0;border-top:1px solid #E5E7EB;">
  <div class="container">
    <div class="section-tag">Helpful guides</div>
    <h2 style="margin-bottom:1.5rem;">Related Reading</h2>
    <div style="display:flex;flex-wrap:wrap;gap:1rem 3rem;">${page.related.map((r) => `<a href="${esc(r.href)}" style="color:#0E78B8;font-weight:600;">&rarr; ${esc(r.label)}</a>`).join('')}</div>
  </div>
</section>
<!--Start of Tawk.to Script-->
<script type="text/javascript">
var Tawk_API=Tawk_API||{}, Tawk_LoadStart=new Date();
(function(){
var s1=document.createElement("script"),s0=document.getElementsByTagName("script")[0];
s1.async=true;
s1.src='https://embed.tawk.to/6ab7385d5cba8d3444b281c7/1k3dr8bcu';
s1.charset='UTF-8';
s1.setAttribute('crossorigin','*');
s0.parentNode.insertBefore(s1,s0);
})();
</script>
<!--End of Tawk.to Script-->
<script src="/assets/js/jt-chat.js?v=20261015b" defer></script>
</body>
</html>
`;
}

const load = () => JSON.parse(fs.readFileSync(DATA, 'utf8'));

/* What every page shares, read once per run: the page-blocks data, the
   template's style and business schema. Checked before any page is built, so
   a typo in a photo key or product id is named, not a bare ENOENT. A page
   that is about to be written for the first time may not exist yet. */
function context() {
  const PB = require('./page-blocks');
  const { data, reviews } = PB.load();
  const mine = new Set(load().pages.map((p) => p.path));
  const bad = PB.validate(data).filter((b) => !(b.endsWith(': no such page') && mine.has(b.slice(0, -': no such page'.length))));
  if (bad.length) throw new Error('occasion-pages.json / page-blocks.json:\n  ' + bad.join('\n  '));
  return { data, reviews, style: baseStyle(), business: businessSchema() };
}

/* The finished page: this file's markup, then the shared blocks, menu and footer. */
function build(page, now, ctx = context(), opts = {}) {
  const PB = require('./page-blocks');
  const NAV = require('./site-nav');
  let html = render(page, ctx.style, ctx.business, now, opts);
  html = PB.apply(html, page.path, ctx.data, ctx.reviews);
  html = NAV.finish(html, page.path);
  return html;
}

function run(mode, now = new Date()) {
  const drifted = [];
  const ctx = context();
  for (const page of load().pages) {
    const file = path.join(PUBLIC, page.path);
    const after = build(page, now, ctx);
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (after !== before) {
      drifted.push(page.path);
      if (mode === 'write') { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, after); }
    }
  }
  return drifted;
}

module.exports = { load, render, build, run, preview, printFamilies, printSummary };

/** A page with every extra block on, to look at before switching any on.
 *  Written to stdout, never into public/. */
function preview(rel, now = new Date()) {
  const page = load().pages.find((p) => p.path === rel);
  if (!page) throw new Error(`no occasion page ${JSON.stringify(rel)}`);
  return build(page, now, context(), { preview: true });
}

if (require.main === module && process.argv.includes('--preview')) {
  process.stdout.write(preview(process.argv[process.argv.indexOf('--preview') + 1]));
} else if (require.main === module) {
  const mode = process.argv.includes('--write') ? 'write' : 'check';
  const changed = run(mode);
  if (mode === 'write') console.log(`occasion pages written: ${changed.length}`);
  else if (changed.length) { console.log('occasion pages out of date:\n  ' + changed.join('\n  ') + '\nrun: node tools/occasion-pages.js --write'); process.exit(1); }
  else console.log('every occasion page is current');
}
