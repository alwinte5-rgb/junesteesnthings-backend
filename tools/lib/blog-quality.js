'use strict';
/* The quality check every uploaded blog page goes through (owner, 2026-12-26:
 * "when uploaded can it go through a process that confirms seo, backlinks,
 * links to products, and more quality blog qualifications").
 *
 * report(p, facts) lists each check, grouped, as { id, ok, must, label, tip,
 * fix, unchecked }. A `must` that fails stops the post from being sent to
 * June or published (blog.js readyErrors adds its `fix`); the rest is advice.
 * Pure: the server passes in what only it knows, as `facts`:
 *   pageExists(path)  is this a page on www.jtees.net? (missing: not checked)
 *   designer          Map of productChecks() key -> 'ok' | 'missing' | 'unknown'
 *   others            the other live posts: [{ slug, title, keyword }]
 * A link that could not be checked (the designer did not answer) never stops
 * a post: it is shown as not checked, and checked again on the next look. */

const PAGE = require('./blog-html');

const SITE_HOSTS = new Set(['www.jtees.net', 'jtees.net']);
const DESIGNER_HOST = 'design.jtees.net';
const RULES = {
  minWords: 600, goodWords: 800, minSections: 3,
  minProductLinks: 2, minPageLinks: 2,
  descMin: 120, descMax: 160, titleMin: 30, titleMax: 60,
  maxKeywordShare: 0.03, longParagraph: 150, readableSentence: 20,
};
/* Link words that say nothing about where the link goes. */
const VAGUE = new Set(['click here', 'here', 'this', 'this link', 'link', 'read more', 'learn more', 'more', 'go', 'click']);

/** Words, as the blog counts them everywhere (blog.js uses this one). */
const countWords = (s) => (String(s || '').match(/[A-Za-z0-9À-ɏ'’-]+/g) || []).length;
const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const textIn = (html) => one(PAGE.textOf(html));

/** Each link of the page with the words it is on: [{ href, text }]. */
function anchors(html) {
  return [...String(html || '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => {
    const href = /(?:^|\s)href="([^"]*)"/i.exec(m[1]);
    return { href: href ? PAGE.decode(href[1]) : '', text: textIn(m[2]) };
  }).filter((a) => a.href);
}

/** What a link points at. kind: 'self' | 'home' | 'page' (another page of
 *  ours) | 'product' (somewhere a reader sees or designs our products) |
 *  'designer' (another designer page: cart, account) | 'outside' | 'contact'
 *  (tel: mailto:) | 'anchor' (#in-the-page) | 'bad'. A product carries `key`,
 *  the one thing checked for it; a page of ours its `path`. */
function classify(href, { slug = '' } = {}) {
  const raw = String(href || '').trim();
  if (!raw) return { kind: 'bad' };
  if (raw.startsWith('#')) return { kind: 'anchor' };
  if (/^(?:tel|mailto|sms):/i.test(raw)) return { kind: 'contact' };
  let u;
  try { u = new URL(raw, 'https://www.jtees.net/blog/'); } catch (_) { return { kind: 'bad' }; }
  if (!/^https?:$/.test(u.protocol)) return { kind: 'bad' };
  const host = u.hostname.toLowerCase();
  if (host === DESIGNER_HOST) {
    const file = u.pathname.replace(/^\/+/, '').toLowerCase();
    const q = u.searchParams;
    const num = (k) => (/^\d{1,7}$/.test(q.get(k) || '') ? Number(q.get(k)) : 0);
    if (file === 'product.php' && num('product_id')) return { kind: 'product', key: `product:${num('product_id')}` };
    /* The designer opened on a product: the same number as its product page. */
    if (file === 'editor.php' && num('product_base')) return { kind: 'product', key: `product:${num('product_base')}` };
    if (file === 'products.php' && num('category_id')) return { kind: 'product', key: `category:${num('category_id')}` };
    if (file === 'products.php' && !q.has('category_id')) return { kind: 'product', key: 'products' };
    if (file === 'collection.php' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(q.get('c') || '') && q.get('c').length <= 80) {
      return { kind: 'product', key: `collection:${q.get('c')}` };
    }
    /* A product address with a number that is not one is a broken link. */
    if (['product.php', 'editor.php', 'collection.php'].includes(file) || (file === 'products.php' && q.has('category_id'))) {
      return { kind: 'product', key: 'bad' };
    }
    return { kind: 'designer' };
  }
  if (!SITE_HOSTS.has(host)) return { kind: 'outside', host };
  let p;
  try { p = decodeURIComponent(u.pathname); } catch (_) { return { kind: 'page', path: u.pathname }; }
  if (p === '/' || p === '/index.html') return { kind: 'home' };
  if (slug && p === `/blog/${slug}.html`) return { kind: 'self' };
  /* jtees.net/p/12 is the designer on product 12 (server.js /p/:id). */
  const short = /^\/p\/(\d{1,7})\/?$/.exec(p);
  if (short) return { kind: 'product', key: `product:${Number(short[1])}` };
  if (/^\/(?:shop-designs|seasonal-designs)\/?$/.test(p) || /^\/print\/[a-z0-9-]+\.html$/.test(p)) return { kind: 'product', key: `page:${p}`, path: p };
  return { kind: 'page', path: p };
}

/** What the server asks the designer about, once per product: [{ key, check }]
 *  with check one of 'product' | 'category' | 'collection' and its `id`. Only
 *  numbers and slugs read here go into the address the server builds. */
function productChecks(links) {
  const out = new Map();
  for (const href of links || []) {
    const c = classify(href);
    if (c.kind !== 'product' || !c.key) continue;
    const m = /^(product|category|collection):(.+)$/.exec(c.key);
    if (m && !out.has(c.key)) out.set(c.key, { key: c.key, check: m[1], id: m[2] });
  }
  return [...out.values()];
}

/* Curly and straight apostrophes are the same letter to a reader (June’s / June's). */
const apos = (s) => String(s || '').replace(/[‘’ʼ′]/g, "'");
/* Has `text` got the phrase `kw` in it, as words (not inside a longer word)? */
function hasPhrase(text, kw) {
  if (!kw) return false;
  text = apos(text);
  const esc = apos(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?:^|[^a-z0-9])${esc}(?:$|[^a-z0-9])`, 'i').test(String(text || ''));
}
const phraseCount = (text, kw) => {
  if (!kw) return 0;
  text = apos(text);
  const esc = apos(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return (String(text || '').match(new RegExp(`(?:^|[^a-z0-9])${esc}(?=$|[^a-z0-9])`, 'gi')) || []).length;
};
const list = (xs, n = 3) => xs.slice(0, n).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '');

/** The quality check of an uploaded page `p` (blog.js working() shape). */
function report(p, facts = {}) {
  const body = String(p.body || '');
  const kw = one(p.keyword).toLowerCase();
  const title = one(p.title);
  const description = one(p.description);
  const text = textIn(body);
  const n = countWords(text);
  /* The opening words after the main heading: a keyword in the h1 is its own check. */
  const first = textIn(body.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi, ' ')).split(/\s+/).slice(0, 100).join(' ');
  const h1s = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => textIn(m[1]));
  const h2s = [...body.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => textIn(m[1])).filter(Boolean);
  const subs = PAGE.headings(body);
  const heads = [...h1s, ...subs];
  const firstH2 = body.search(/<h2\b/i);
  const firstH3 = body.search(/<h3\b/i);
  const paras = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => textIn(m[1])).filter(Boolean);
  const sentences = paras.join(' ').split(/(?<=[.!?])\s+/).map((s) => countWords(s)).filter((w) => w >= 3);
  const avgSentence = sentences.length ? Math.round(sentences.reduce((a, b) => a + b, 0) / sentences.length) : 0;
  const longest = paras.reduce((m, s) => Math.max(m, countWords(s)), 0);
  const photos = PAGE.photos(body);
  const as = anchors(body);
  const links = as.map((a) => ({ ...a, ...classify(a.href, { slug: p.slug }) }));

  const pages = [...new Set(links.filter((l) => l.kind === 'page').map((l) => l.path))];
  const posts = pages.filter((x) => /^\/blog\/[a-z0-9-]+\.html$/.test(x));
  const products = [...new Set(links.filter((l) => l.kind === 'product').map((l) => l.key))];
  const outside = links.filter((l) => l.kind === 'outside');
  /* A picture that is a link has no words of its own: its alt text speaks for it. */
  const vague = [...new Set(links.filter((l) => ['page', 'product', 'outside', 'home'].includes(l.kind))
    .map((l) => l.text).filter((t) => t && (VAGUE.has(t.toLowerCase().replace(/[.!:]+$/, '')) || /^(?:https?:\/\/|www\.)/i.test(t))))];

  /* Our pages: checked when the server said which exist. */
  const ourPaths = [...new Set(links.filter((l) => l.kind === 'page' || (l.kind === 'product' && l.path)).map((l) => l.path))];
  const pagesChecked = typeof facts.pageExists === 'function';
  const missingPages = pagesChecked ? ourPaths.filter((x) => !facts.pageExists(x)) : [];
  /* Our products: what the designer said about each, a number that is not one, or not asked. */
  const said = facts.designer instanceof Map ? facts.designer : new Map();
  const productKeys = products.filter((k) => /^(product|category|collection):/.test(k));
  const missingProducts = products.filter((k) => k === 'bad' || said.get(k) === 'missing');
  const notChecked = productKeys.filter((k) => !['ok', 'missing'].includes(said.get(k)));
  const nameOf = (k) => (k === 'bad' ? 'a designer link with no real product number'
    : k.replace(/^product:/, 'product ').replace(/^category:/, 'category ').replace(/^collection:/, 'collection '));

  /* The last section asks the reader to do something: order, design, a quote. */
  const lastH2 = body.lastIndexOf('<h2');
  const tail = lastH2 >= 0 ? body.slice(lastH2) : body.slice(-Math.ceil(body.length / 4));
  const asks = anchors(tail).some((a) => {
    const c = classify(a.href, { slug: p.slug });
    return c.kind === 'product' || c.kind === 'contact' || (c.kind === 'page' && /^\/contact\b/.test(c.path));
  });
  /* The designer itself, or jtees.net/p/<number>, which opens it. */
  const designerLink = links.some((l) => l.kind === 'product' && l.key !== 'bad' && !l.path);
  const slugWords = kw.split(/\s+/).filter((w) => w.length > 2);

  const others = Array.isArray(facts.others) ? facts.others : [];
  const twin = kw ? others.find((o) => o && o.slug !== p.slug && apos(one(o.keyword).toLowerCase()) === apos(kw)) : null;
  const share = kw && n ? (phraseCount(text, kw) * countWords(kw)) / n : 0;

  const g = (group, items) => items.map((it) => ({ group, must: false, tip: '', fix: '', unchecked: false, ...it }));
  const items = [
    ...g('Search (SEO)', [
      { id: 'kw', ok: Boolean(kw), must: true, label: 'A main keyword is set',
        tip: 'The words a customer types into Google, e.g. "graduation shirts Chicago". It is read from the first of the page\'s keywords.',
        fix: 'Set a main keyword: put it first in the page\'s keywords, or type it in Main keyword.' },
      { id: 'kw-title', ok: hasPhrase(title, kw), must: true, label: 'The keyword is in the title', tip: 'Near the start is best.',
        fix: 'Use the main keyword in the title.' },
      { id: 'title-len', ok: title.length >= RULES.titleMin && title.length <= RULES.titleMax,
        label: `Title is ${RULES.titleMin} to ${RULES.titleMax} characters (now ${title.length})`, tip: 'Google cuts longer titles off.' },
      { id: 'desc-len', ok: description.length >= RULES.descMin && description.length <= RULES.descMax, must: true,
        label: `Short description is ${RULES.descMin} to ${RULES.descMax} characters (now ${description.length})`,
        tip: 'Shown under the title in Google. Say what the reader gets.',
        fix: `The short description should be ${RULES.descMin} to ${RULES.descMax} characters (now ${description.length}).` },
      { id: 'kw-desc', ok: hasPhrase(description, kw), must: true, label: 'The keyword is in the short description',
        fix: 'Use the main keyword in the short description.' },
      { id: 'kw-first', ok: hasPhrase(first, kw), must: true, label: 'The keyword is in the first 100 words',
        tip: 'Tell readers in the first lines that they are in the right place.', fix: 'Use the main keyword in the first 100 words.' },
      { id: 'kw-heading', ok: heads.some((h) => hasPhrase(h, kw)), must: true, label: 'The keyword is in a heading',
        tip: 'The main heading (h1) or a section heading (h2).', fix: 'Use the main keyword in the main heading or a section heading.' },
      { id: 'one-h1', ok: h1s.length <= 1, must: true, label: `One main heading (h1)${h1s.length > 1 ? ` (now ${h1s.length})` : ''}`,
        tip: 'Google reads the h1 as what the page is about. Make the others h2.', fix: `The page has ${h1s.length} main headings (h1): keep one, make the others h2.` },
      { id: 'kw-slug', ok: slugWords.length > 0 && slugWords.every((w) => String(p.slug || '').includes(w)),
        label: 'The keyword is in the web address', tip: 'Set before the first publish; it never changes after.' },
      { id: 'kw-share', ok: share <= RULES.maxKeywordShare, label: `The keyword is not overused${share > RULES.maxKeywordShare ? ` (now ${Math.round(share * 1000) / 10}% of the words)` : ''}`,
        tip: 'Over 3% of the words reads as stuffing to Google. Use other ways of saying it.' },
      { id: 'kw-own', ok: !twin, label: twin ? `Another live post already aims at this keyword: "${twin.title}"` : 'No other live post aims at the same keyword',
        tip: 'Two posts on one keyword compete with each other in Google. Pick a different main keyword, or link the two.' },
      { id: 'h-order', ok: firstH3 < 0 || (firstH2 >= 0 && firstH2 < firstH3), label: 'Headings are in order: h2 sections, h3 only inside them',
        tip: 'Readers and Google use the headings as the outline.' },
    ]),
    ...g('Links to our pages', [
      { id: 'pages', ok: pages.length >= RULES.minPageLinks, must: true, label: `${RULES.minPageLinks} or more links to our other pages (now ${pages.length})`,
        tip: 'A service, occasion, area or other blog page, e.g. /services/screen-printing.html. These are the links back into our site.',
        fix: `Link to at least ${RULES.minPageLinks} of our other pages inside the post (a service, occasion or blog page); it has ${pages.length}.` },
      { id: 'pages-real', ok: !missingPages.length, must: true, unchecked: !pagesChecked && ourPaths.length > 0,
        label: missingPages.length ? `Links to pages we do not have: ${list(missingPages)}`
          : !pagesChecked && ourPaths.length ? 'Every link to jtees.net opens a real page (could not be checked just now)' : 'Every link to jtees.net opens a real page',
        tip: 'A broken link loses the reader and tells Google the page is not looked after.',
        fix: `Fix the links to pages we do not have: ${list(missingPages)}.` },
      { id: 'posts', ok: posts.length >= 1, label: 'A link to another post on our blog', tip: 'Readers who finish one post read the next.' },
      { id: 'words', ok: !vague.length, label: vague.length ? `Link words say where they go (not "${vague[0]}")` : 'Link words say where they go',
        tip: 'Use words like "custom hoodies" for the link, not "click here" or the address.' },
      { id: 'outside', ok: outside.length >= 1, label: 'A link to a trusted outside site, where it helps (optional)',
        tip: 'e.g. a care guide or the event itself. Never a competitor.' },
    ]),
    ...g('Links to our products', [
      { id: 'products', ok: products.filter((k) => k !== 'bad').length >= RULES.minProductLinks, must: true,
        label: `${RULES.minProductLinks} or more links to our products (now ${products.filter((k) => k !== 'bad').length})`,
        tip: 'Different products, categories or collections in the online designer, ready-made designs or printed products.',
        fix: `Link to at least ${RULES.minProductLinks} of our products inside the post (designer products, categories or collections); it has ${products.filter((k) => k !== 'bad').length}.` },
      { id: 'products-real', ok: !missingProducts.length, must: true, unchecked: !missingProducts.length && notChecked.length > 0,
        label: missingProducts.length ? `Product links that open no product: ${list(missingProducts.map(nameOf))}`
          : notChecked.length ? `Every product link opens a real product (${notChecked.length} could not be checked just now)` : 'Every product link opens a real product',
        tip: 'Checked on the designer when the post is opened (each answer kept up to 6 hours), and asked again when it is sent or published.',
        fix: `Fix the product links that open no product: ${list(missingProducts.map(nameOf))}.` },
      { id: 'designer', ok: designerLink, label: 'A link to start designing in the online designer', tip: 'e.g. a product or collection on design.jtees.net.' },
      { id: 'ask', ok: asks, label: 'The last section asks the reader to order, design or get a quote',
        tip: 'End with a button or link: start designing, get a quote (/contact) or call.' },
    ]),
    ...g('Writing', [
      { id: 'min-words', ok: n >= RULES.minWords, must: true, label: `${RULES.minWords} words or more (now ${n})`,
        fix: `The post has ${n} words; it needs at least ${RULES.minWords}.` },
      { id: 'good-words', ok: n >= RULES.goodWords, label: `${RULES.goodWords} words or more`, tip: 'The posts that rank are usually longer and answer more questions.' },
      { id: 'sections', ok: h2s.length >= RULES.minSections, must: true, label: `${RULES.minSections} or more sections with headings (h2) (now ${h2s.length})`,
        tip: 'One idea per section; readers skim the headings.', fix: `Break the page into at least ${RULES.minSections} sections with headings (h2); it has ${h2s.length}.` },
      { id: 'question', ok: /\?/.test(heads.join(' ')) || /\?(\s|$)/.test(text), label: 'Answers a question people ask',
        tip: 'A heading like "How early should I order grad shirts?" can show up in Google\'s answers.' },
      { id: 'paragraphs', ok: longest <= RULES.longParagraph, label: `Paragraphs are short${longest > RULES.longParagraph ? ` (the longest is ${longest} words)` : ''}`,
        tip: `Under ${RULES.longParagraph} words each; most readers are on a phone.` },
      { id: 'sentences', ok: !sentences.length || avgSentence <= RULES.readableSentence, label: `Easy to read: sentences of ${RULES.readableSentence} words or fewer on average${sentences.length ? ` (now ${avgSentence})` : ''}`,
        tip: 'Short sentences read well on a phone.' },
      { id: 'lists', ok: /<(?:ul|ol)\b/i.test(body), label: 'A list readers can skim', tip: 'Ideas, steps or a checklist as bullet points.' },
      { id: 'local', ok: /\bchicago\b/i.test(text), label: 'Mentions Chicago, for local searches', tip: 'Or the neighborhood: Lakeview, Lincoln Park, North Center.' },
      { id: 'prices', ok: !/\$\s?\d/.test(text), label: 'No prices written in the post',
        tip: 'Prices change and only June sets them. Link to the product, where the price is always right.' },
    ]),
    ...g('Pictures', [
      { id: 'photo', ok: photos.length >= 1, label: 'At least one picture in the post', tip: 'Real work from the shop, never photos copied from the web.' },
      { id: 'alt', ok: photos.every((ph) => ph.alt), must: true, label: 'Every picture is described (alt text)',
        tip: 'Say what it shows, for Google and for screen readers.',
        fix: 'Describe every picture in the page: give each one alt text that says what it shows, then upload it again.' },
      { id: 'cover', ok: Boolean(p.hero_url) && Boolean(p.hero_alt), label: 'A cover photo with a description',
        tip: 'Shown on the blog list and when the post is shared. Our own photo of real work.' },
    ]),
  ];
  for (const it of items) if (it.unchecked) it.ok = true;
  const ok = items.filter((i) => i.ok).length;
  return { items, ok, total: items.length, mustFix: items.filter((i) => i.must && !i.ok) };
}

/* ── Fixed on upload, without asking ────────────────────────────────────────
   Only what has one right answer: a description cut to whole sentences, a
   second main heading made a section heading, a picture described by its own
   caption, a link to our site given the address the page really has. What
   needs words a person writes (the keyword in the opening, product links) is
   flagged by report() instead. */

const escAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/* Whole sentences from the start of `text`, as many as fit in `max`. */
function sentencesUpTo(text, max) {
  const parts = one(text).match(/[^.!?]+[.!?]+(?:["'’”)]+)?|[^.!?]+$/g) || [];
  let out = '';
  for (const s of parts) {
    const next = one(`${out} ${s}`);
    if (next.length > max) break;
    out = next;
  }
  return out;
}

/** A short description in the 120 to 160 characters Google shows, from what
 *  the page says about itself, or '' when there is no honest way to make one. */
function fitDescription(full, { opening = '', og = '' } = {}) {
  const ok = (s) => s.length >= RULES.descMin && s.length <= RULES.descMax;
  const fit = (text) => {
    const t = one(text);
    if (!t || ok(t)) return t;
    const whole = sentencesUpTo(t, RULES.descMax);
    if (ok(whole)) return whole;
    if (t.length <= RULES.descMax) return '';
    /* No whole sentences fit: cut at a whole word, and say it goes on. */
    const cut = t.slice(0, RULES.descMax).replace(/\s+\S*$/, '').replace(/[\s,;:–—-]+$/, '');
    return cut.length + 1 >= RULES.descMin ? `${cut}…` : '';
  };
  /* Its own description first; then what it says when shared; then its opening words. */
  return fit(full) || fit(og) || fit(opening);
}

/** The changes made to an uploaded page before it is saved: { body,
 *  description, changes: [what was done, in words] }. `page` is
 *  blog-html.js readUpload()'s; `opts.pageExists` as for report();
 *  `opts.redirect(path)` the old-address lookup (legacy-redirects.js). */
function autoFix(page, opts = {}) {
  const changes = [];
  let body = String(page.body || '');

  /* The description. */
  const opening = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => textIn(m[1])).filter((t) => countWords(t) >= 8).slice(0, 2).join(' ');
  const was = one(page.description);
  let description = was;
  const fit = fitDescription(page.descriptionFull || was, { opening, og: page.ogDescription });
  if (fit && fit !== was && !(was.length >= RULES.descMin && was.length <= RULES.descMax)) {
    description = fit;
    changes.push(was
      ? `the short description was ${one(page.descriptionFull || was).length} characters, so it was cut to ${fit.length}: check it reads well`
      : `the page had no short description, so one was made from its opening (${fit.length} characters): check it`);
  }

  /* One main heading: any after the first become section headings. */
  let h1 = 0, open = false, made = 0;
  body = body.replace(/<(\/?)h1\b/gi, (m, close) => {
    if (!close) { h1 += 1; open = h1 > 1; if (open) made += 1; return open ? '<h2' : m; }
    if (open) { open = false; return '</h2'; }
    return m;
  });
  if (made) changes.push(`${made} extra main heading${made === 1 ? ' was' : 's were'} (h1) made section heading${made === 1 ? '' : 's'} (h2)`);

  /* A picture with no description, inside a figure with a caption: the caption describes it. */
  let described = 0;
  body = body.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, (fig) => {
    const imgs = fig.match(/<img\b[^>]*>/gi) || [];
    const cap = textIn((/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(fig) || [])[1] || '');
    if (imgs.length !== 1 || !cap || !/\salt=""/.test(imgs[0])) return fig;
    described += 1;
    /* Function replacers: a caption's "$&" or "$$" is words, never a replacement pattern. */
    const img = imgs[0].replace(/(\s)alt=""/, (m, sp) => `${sp}alt="${escAttr(cap.slice(0, 150))}"`);
    return fig.replace(imgs[0], () => img);
  });
  if (described) changes.push(`${described} picture${described === 1 ? ' was' : 's were'} described with ${described === 1 ? 'its' : 'their'} own caption`);

  /* Links to our own site that miss the page: the address it really has. */
  const exists = typeof opts.pageExists === 'function' ? opts.pageExists : null;
  const redirect = typeof opts.redirect === 'function' ? opts.redirect : null;
  const fixedLinks = [];
  body = body.replace(/(<a\b[^>]*?\shref=")([^"]*)(")/gi, (m, a, raw, z) => {
    const href = PAGE.decode(raw);
    let to = '';
    if (/^http:\/\/(?:www\.|design\.)?jtees\.net(?:[/?#]|$)/i.test(href)) to = href.replace(/^http:/i, 'https:');
    const c = classify(to || href, { slug: page.slug });
    if (exists && c.kind === 'page' && !exists(c.path)) {
      let u;
      try { u = new URL(to || href, 'https://www.jtees.net/blog/'); } catch (_) { u = null; }
      if (u) {
        const bare = c.path.replace(/\/+$/, '');
        const tries = /\.[a-z0-9]{2,5}$/i.test(bare) ? [] : [`${bare}.html`, `${bare}/`];
        const found = tries.find((x) => exists(x));
        const moved = !found && redirect ? redirect(c.path) : null;
        const next = found || (moved && moved !== '/' ? moved : '');
        if (next) {
          /* An address elsewhere is used as it is; one of our paths keeps the link's query and #part. */
          to = /^https?:\/\//.test(next) ? next : `${/^\//.test(href) ? '' : 'https://www.jtees.net'}${next}${u.search}${u.hash}`;
          fixedLinks.push(`${c.path} → ${next.replace(/^https:\/\/www\.jtees\.net/, '')}`);
        }
      }
    }
    return to && to !== href ? a + escAttr(to) + z : m;
  });
  if (fixedLinks.length) changes.push(`link${fixedLinks.length === 1 ? '' : 's'} to our pages given their real address${fixedLinks.length === 1 ? '' : 'es'}: ${list(fixedLinks)}`);

  return { body, description, changes };
}

/** The groups in the order they are shown, with their items. */
function groups(r) {
  const out = [];
  for (const it of r.items) {
    let gr = out.find((x) => x.name === it.group);
    if (!gr) out.push(gr = { name: it.group, items: [] });
    gr.items.push(it);
  }
  return out;
}

/** One line for a flash or June's Approvals card. */
function summary(r) {
  const tips = r.items.filter((i) => !i.ok && !i.must).length;
  return `Quality check: ${r.ok} of ${r.total} passed${r.mustFix.length
    ? `; ${r.mustFix.length} must be fixed before it can go live`
    : '; everything required passes'}${tips ? `, ${tips} tip${tips === 1 ? '' : 's'} not done yet` : ''}.`;
}

module.exports = { RULES, countWords, anchors, classify, productChecks, hasPhrase, report, groups, summary, fitDescription, autoFix };
