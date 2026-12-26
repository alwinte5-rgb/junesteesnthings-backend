'use strict';
/* The blog written in the back office (owner, 2026-11-30: "I want Myra to run
 * our blog ... she doesn't have to write the code, make it easier"). A post is
 * typed into a form with a few simple marks (## heading, - list, **bold**,
 * [words](/link), a photo button), checked against an SEO list while it is
 * written, and published by the owner from Approvals. Everything here is pure:
 * server.js stores the posts and sends the pages.
 *
 * A published post is the frame of a real blog page (SHELL, kept current by
 * tools/site-nav.js and tools/page-blocks.js like every other page) with its
 * own head, hero, words and "More from the blog" put in, so it always has the
 * site's own menu, footer, product shelves, reviews and quote form.
 *
 * A post is either typed here with the marks (format 'marks', the first way)
 * or uploaded as a whole page made elsewhere (format 'html', owner
 * 2026-12-23: "change the blog style ... to accommodate an upload like this
 * instead of the one where everything is built separately"; read and cleaned
 * by tools/lib/blog-html.js). An uploaded page brings its own hero, words,
 * design blocks and styles; the site's frame is the same around both. */

const { escHtml: esc } = require('./html-escape');
const PAGE = require('./blog-html');
const QUALITY = require('./blog-quality');
const crypto = require('node:crypto');

const BASE = 'https://www.jtees.net';
const SHELL = 'blog/group-event-shirt-ideas.html';
const FOLDER = 'jtees_blog';
const SUFFIX = " | June's Tees";
const CATEGORIES = [
  'Graduation', 'Groups & Events', 'Family Reunions', 'Birthdays', 'Sports & Teams', 'Church Groups', 'Memorial',
  'Holidays', 'Weddings', 'Business & Staff', 'Screen Printing', 'Embroidery', 'DTF Transfers', 'Banners & Signs',
  'Event Decor', 'Big Head Cutouts', 'Graphic Design', 'Hoodies & Apparel', 'Shop News',
];
const MAX = { title: 90, description: 200, keyword: 60, body: 30000, alt: 150, slug: 80 };
/* What a post needs before it can be sent or published. */
const MIN_WORDS = 400;

const words = QUALITY.countWords;
const clean = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, max);
const line = (v, max) => clean(v, max).replace(/\s+/g, ' ');

function slugify(title) {
  return String(title || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, MAX.slug).replace(/-+$/, '');
}
const validSlug = (s) => typeof s === 'string' && s.length >= 3 && s.length <= MAX.slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);

/* A photo the blog may show: one uploaded to our own Cloudinary blog folder. */
function imageOk(url, cloud) {
  if (!cloud || !/^[\w-]{1,64}$/.test(cloud)) return false;
  const re = new RegExp(`^https://res\\.cloudinary\\.com/${cloud}/image/upload/(?:v\\d+/)?${FOLDER}/[A-Za-z0-9_-]{1,120}\\.(?:jpe?g|png|webp)$`, 'i');
  return re.test(String(url || ''));
}
/* The same photo, cut to a size and sent as the lightest format the browser takes. */
function imgSrc(url, w, h) {
  const t = h ? `c_fill,g_auto,w_${w},h_${h},f_auto,q_auto` : `c_limit,w_${w},f_auto,q_auto`;
  return String(url).replace('/image/upload/', `/image/upload/${t}/`);
}

/** A post as typed, trimmed to its limits. Lenient: a draft may be unfinished. */
function fromForm(b = {}, { cloud } = {}) {
  const title = line(b.title, MAX.title);
  const slug = clean(b.slug, MAX.slug).toLowerCase() || slugify(title);
  const hero = clean(b.hero_url, 500);
  return {
    title, slug,
    description: line(b.description, MAX.description),
    keyword: line(b.keyword, MAX.keyword),
    category: CATEGORIES.includes(String(b.category)) ? String(b.category) : '',
    body: clean(b.body, MAX.body),
    hero_url: imageOk(hero, cloud) ? hero : '',
    hero_alt: line(b.hero_alt, MAX.alt),
    /* Never from the form: an uploaded page is only ever set by the upload,
       which cleans it (the server keeps a post's page when its form is saved). */
    format: 'marks',
    css: '',
  };
}

/* The words of a post that can change; a live post's changes wait in
   `pending` (these keys) until the owner publishes them. */
const FIELDS = ['title', 'description', 'keyword', 'category', 'body', 'hero_url', 'hero_alt', 'format', 'css'];

/** The words being worked on: the live ones with any waiting changes on top. */
function working(p) {
  if (!p) return null;
  const w = { ...p };
  const pend = p.pending && typeof p.pending === 'object' ? p.pending : null;
  if (pend) for (const k of FIELDS) if (typeof pend[k] === 'string') w[k] = pend[k];
  return w;
}

/** Waiting changes for a live post, or null when the form matches what is live. */
function changesFor(live, form) {
  const out = {};
  let changed = false;
  for (const k of FIELDS) {
    out[k] = String(form[k] == null ? '' : form[k]);
    if (out[k] !== String(live[k] == null ? '' : live[k])) changed = true;
  }
  return changed ? out : null;
}

/** A post made savable, so what was typed is never lost to a missing title
 *  or a badly typed web address: the address is made from what was typed,
 *  else the title, else a dated draft name. */
function savable(p, now = Date.now()) {
  const title = p.title || 'Untitled draft';
  let slug = validSlug(p.slug) ? p.slug : slugify(p.slug) || slugify(p.title);
  /* The editor sends the address back on every save, so a stand-in draft
     address would otherwise stay for good once the post has a real title. */
  if (isDraftSlug(slug) && validSlug(slugify(p.title))) slug = slugify(p.title);
  if (!validSlug(slug)) slug = `draft-${Number(now).toString(36)}`;
  return { ...p, title, slug };
}
/** The stand-in address savable() gives a post with no title yet. */
const isDraftSlug = (s) => /^draft-[a-z0-9]+$/.test(String(s || ''));
/** The words "Add a photo here" puts in for the writer to replace. */
const PHOTO_PLACEHOLDER = 'Describe the photo';

/** Why a post cannot be saved at all (a title and a good address). */
function saveErrors(p) {
  const out = [];
  if (!p.title) out.push('Give the post a title.');
  if (!validSlug(p.slug)) out.push('The web address may use only small letters, numbers and dashes (3 to 80).');
  return out;
}

/** What a post still needs before June can publish it. */
function readyErrors(p, { cloud, facts } = {}) {
  const out = [...saveErrors(p)];
  const page = isPage(p);
  if (p.title && (p.title.length < 20 || p.title.length > 65)) out.push('The title should be 20 to 65 characters.');
  if (!page && (p.description.length < 70 || p.description.length > 160)) out.push('The short description should be 70 to 160 characters.');
  if (!p.category) out.push('Pick a category.');
  /* An uploaded page has its own top of the page; a cover photo is then only
     for the blog list and for sharing, so it is advice (the SEO list). */
  if (!page && (!p.hero_url || !imageOk(p.hero_url, cloud))) out.push('Add a cover photo.');
  if (p.hero_url && !p.hero_alt) out.push('Describe the cover photo (what it shows), for Google and screen readers.');
  if (page && !String(p.body || '').trim()) out.push('Upload the page.');
  const n = words(textOf(p));
  if (!page && n < MIN_WORDS) out.push(`The post has ${n} words; it needs at least ${MIN_WORDS}.`);
  if (!page && headingsOf(p).length < 2) out.push('Break it into at least two sections with ## headings.');
  if (isDraftSlug(p.slug)) out.push('Give the post a real web address: it still has the stand-in draft one.');
  const photos = photosOf(p);
  if (photos.some((ph) => !ourPhoto(ph.url, cloud))) out.push(page
    ? 'A picture in the page is not one of ours: upload the page again so its pictures are moved to our photo storage.'
    : 'A photo in the post is not one of ours: add photos with "Add a photo here", never a link from another site.');
  if (!page && photos.some((ph) => !ph.alt || ph.alt === PHOTO_PLACEHOLDER)) out.push(`Describe every photo in the post: replace "${PHOTO_PLACEHOLDER}" with what it shows.`);
  /* An uploaded page: everything its quality check requires (blog-quality.js),
     including the words, sections and picture descriptions. */
  if (page && String(p.body || '').trim()) for (const it of quality(p, facts).mustFix) out.push(it.fix);
  return out;
}

/** The quality check of an uploaded page (tools/lib/blog-quality.js report):
 *  { items, ok, total, mustFix }. `facts` as report() takes them. */
function quality(p, facts = {}) {
  return QUALITY.report(p, facts || {});
}

const headings = (md) => String(md || '').split('\n').filter((l) => /^#{1,3}\s+\S/.test(l.trim())).map((l) => l.trim().replace(/^#{1,3}\s+/, ''));
const linksIn = (md) => [...String(md || '').matchAll(/\[([^\]]{1,200})\]\(([^)\s]{1,500})\)/g)].map((m) => m[2]);
const photosIn = (md) => [...String(md || '').matchAll(/^!\[([^\]]{0,200})\]\(([^)\s]{1,500})\)\s*$/gm)].map((m) => ({ alt: m[1].trim(), url: m[2] }));

/** The words a reader sees, without the marks. */
function plainText(md) {
  return String(md || '').split('\n').filter((l) => !/^!\[/.test(l.trim()))
    .map((l) => l.replace(/^#{1,3}\s+|^[-*]\s+|^\d+\.\s+|^>\s?/, '')).join('\n')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|\*/g, '');
}
const readMinutes = (md) => Math.max(1, Math.round(words(plainText(md)) / 220));

/* The same questions asked of either kind of post. */
/** Is this post an uploaded page (format 'html')? */
const isPage = (p) => Boolean(p) && p.format === 'html';
/** The words a reader sees. */
const textOf = (p) => (isPage(p) ? PAGE.textOf(p.body) : plainText(p && p.body));
/** The section headings. */
const headingsOf = (p) => (isPage(p) ? PAGE.headings(p.body) : headings(p && p.body));
/** Every link's address. */
const linksOf = (p) => (isPage(p) ? PAGE.links(p.body) : linksIn(p && p.body));
/** Every photo: { url, alt }. */
const photosOf = (p) => (isPage(p) ? PAGE.photos(p.body) : photosIn(p && p.body));
/* An uploaded page is cleaned, scoped and counted once per version, not on
   every view of the post or the blog list: the newest results, by content. */
const memo = new Map();
function remember(parts, make) {
  const key = crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex');
  if (memo.has(key)) return memo.get(key);
  const v = make();
  memo.set(key, v);
  if (memo.size > 200) memo.delete(memo.keys().next().value);
  return v;
}
/** Minutes to read it. */
const minutesOf = (p) => (isPage(p)
  ? remember(['minutes', p.body], () => Math.max(1, Math.round(words(textOf(p)) / 220)))
  : Math.max(1, Math.round(words(textOf(p)) / 220)));
/** A picture a post may show: one in our blog photo folder, or the site's own. */
const ourPhoto = (url, cloud) => imageOk(url, cloud) || PAGE.isSiteAsset(url);

/** The SEO list shown beside the editor: each { ok, label, tip }. Advice, not
 *  a gate: readyErrors is what stops a post. */
function seoChecks(p) {
  const kw = String(p.keyword || '').toLowerCase().trim();
  const has = (s) => Boolean(kw) && String(s || '').toLowerCase().includes(kw);
  const page = isPage(p);
  const text = textOf(p);
  const n = words(text);
  const first = text.split(/\s+/).slice(0, 100).join(' ');
  const links = linksOf(p);
  const inside = links.filter((u) => /^\/(?![/\\])/.test(u) || /^https:\/\/(www\.)?jtees\.net\//.test(u));
  const studio = links.filter((u) => /^https:\/\/design\.jtees\.net\//.test(u));
  const photos = photosOf(p);
  const hs = headingsOf(p);
  const slugWords = kw.split(/\s+/).filter((w) => w.length > 2);
  return [
    { ok: Boolean(kw), label: 'A main keyword is set', tip: 'The words a customer types into Google, e.g. "graduation shirts Chicago".' },
    { ok: has(p.title), label: 'The keyword is in the title', tip: 'Near the start is best.' },
    { ok: p.title.length >= 30 && p.title.length <= 60, label: `Title is 30 to 60 characters (now ${p.title.length})`, tip: 'Google cuts longer titles off.' },
    { ok: p.description.length >= 120 && p.description.length <= 160, label: `Short description is 120 to 160 characters (now ${p.description.length})`, tip: 'Shown under the title in Google. Say what the reader gets.' },
    { ok: has(p.description), label: 'The keyword is in the short description', tip: '' },
    { ok: has(first), label: 'The keyword is in the first 100 words', tip: 'Tell readers in the first lines that they are in the right place.' },
    { ok: hs.some(has), label: page ? 'The keyword (or close to it) is in a heading' : 'The keyword (or close to it) is in a ## heading', tip: '' },
    { ok: slugWords.length > 0 && slugWords.every((w) => p.slug.includes(w)), label: 'The keyword is in the web address', tip: 'Set before the first publish; it never changes after.' },
    { ok: n >= 800, label: `800 words or more (now ${n})`, tip: `${MIN_WORDS} is the least we publish; the posts that rank are usually longer and answer more questions.` },
    { ok: hs.length >= 3, label: `3 or more ${page ? '' : '## '}sections (now ${hs.length})`, tip: 'One idea per section; readers skim the headings.' },
    { ok: inside.length >= 2, label: `2 or more links to our own pages (now ${inside.length})`, tip: 'A service, occasion or other blog page: e.g. /services/screen-printing.html.' },
    { ok: studio.length >= 1, label: 'A link to the online designer', tip: 'e.g. a product or collection on design.jtees.net, so readers can start designing.' },
    { ok: Boolean(p.hero_url) && Boolean(p.hero_alt), label: 'A cover photo with a description', tip: page ? 'Shown on the blog list and when the post is shared. Our own photo of real work.' : 'Our own photo of real work.' },
    { ok: photos.length >= 1 && photos.every((ph) => ph.alt && ph.alt !== PHOTO_PLACEHOLDER), label: 'At least one photo in the post, each described', tip: 'Real work from the shop, never photos copied from the web.' },
    { ok: /\?/.test(hs.join(' ')) || (page ? /\?(\s|$)/.test(text) : /\?\s*$/m.test(p.body)), label: 'Answers a question people ask', tip: 'A heading like "How early should I order grad shirts?" can show up in Google\'s answers.' },
  ];
}

/* ── The words, as the page shows them ─────────────────────────────────────── */

/* A link to our own page starts with one / (never // or /\, which browsers
   read as another site), or is any https page. No backslash anywhere. */
const LINK = /\[([^\]]{1,200})\]\(((?:\/(?![/\\])|https:\/\/)[^\s()<>\\]{0,500})\)/g;

/** Inline marks on text that is escaped first: **bold**, *italic*, links to
 *  our own pages (a path) or any https page. Nothing else becomes HTML. */
function inline(raw, from) {
  return esc(raw)
    .replace(/\*\*([^*]{1,300})\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]{0,300}?)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(LINK, (m, label, url) => {
      if (/^https:\/\/design\.jtees\.net\//.test(url)) return `<a href="${url}" data-from="${from}">${label}</a>`;
      if (/^\/|^https:\/\/(www\.)?jtees\.net\//.test(url)) return `<a href="${url}">${label}</a>`;
      return `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
    });
}

/** The post's words as HTML: ## and ### headings (# counts as ##; the title is
 *  the page's only h1), paragraphs, - and 1. lists, > quotes, and a photo on a
 *  line of its own: ![what it shows](url), only from our own blog folder. */
function bodyHtml(md, { cloud, slug = '' } = {}) {
  const from = 'blog_' + String(slug).replace(/[^a-z0-9]+/gi, '_');
  const lines = String(md || '').replace(/\r\n?/g, '\n').slice(0, MAX.body).split('\n');
  const kindOf = (l) => {
    const t = l.trim();
    if (!t) return 'blank';
    if (/^#{1,3}\s+\S/.test(t)) return 'h';
    if (/^!\[[^\]]{0,200}\]\([^)\s]{1,500}\)$/.test(t)) return 'img';
    if (/^[-*]\s+\S/.test(t)) return 'ul';
    if (/^\d+\.\s+\S/.test(t)) return 'ol';
    if (/^>\s?/.test(t)) return 'quote';
    return 'p';
  };
  const out = [];
  for (let i = 0; i < lines.length;) {
    const kind = kindOf(lines[i]);
    if (kind === 'blank') { i += 1; continue; }
    if (kind === 'h') {
      const [, hashes, body] = /^(#{1,3})\s+(.+)$/.exec(lines[i].trim());
      const n = hashes.length === 3 ? 3 : 2;
      out.push(`<h${n}>${inline(body, from)}</h${n}>`);
      i += 1;
      continue;
    }
    if (kind === 'img') {
      const [, alt, url] = /^!\[([^\]]{0,200})\]\(([^)\s]{1,500})\)$/.exec(lines[i].trim());
      if (imageOk(url, cloud)) {
        out.push(`<figure class="post-photo"><img src="${esc(imgSrc(url, 1200))}" alt="${esc(alt.trim())}" loading="lazy" width="1200" height="800" /></figure>`);
      }
      i += 1;
      continue;
    }
    const group = [];
    while (i < lines.length && kindOf(lines[i]) === kind) { group.push(lines[i].trim()); i += 1; }
    if (kind === 'ul') out.push(`<ul class="content-list">${group.map((l) => `<li>${inline(l.replace(/^[-*]\s+/, ''), from)}</li>`).join('')}</ul>`);
    else if (kind === 'ol') out.push(`<ol class="content-list">${group.map((l) => `<li>${inline(l.replace(/^\d+\.\s+/, ''), from)}</li>`).join('')}</ol>`);
    else if (kind === 'quote') out.push(`<blockquote><p>${inline(group.map((l) => l.replace(/^>\s?/, '')).join(' '), from)}</p></blockquote>`);
    else out.push(`<p>${inline(group.join(' '), from)}</p>`);
  }
  return out.join('\n      ');
}

/* ── The page ─────────────────────────────────────────────────────────────── */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ymd = (d) => (d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }) : '');
const monthYear = (d) => { const [y, m] = ymd(d).split('-'); return y ? `${MONTHS[Number(m) - 1]} ${y}` : ''; };
/* JSON in a <script>: a "</script>" inside a title must not end it. */
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

function relatedHtml(items) {
  return `<section class="related-section">
    <div class="container">
      <h2>More From the Blog</h2>
      <div class="related-grid">
${items.slice(0, 2).map((r) => `        <div class="related-card">
          <div class="r-cat">${esc(r.category)}</div>
          <h3>${esc(r.title)}</h3>
          <p>${esc(r.blurb)}</p>
          <a href="${esc(r.href)}">Read Article →</a>
        </div>`).join('\n')}
      </div>
    </div>
  </section>`;
}

/* Swap one tag the frame must have; a frame without it is a mistake to hear about. */
function swap(html, re, tag) {
  if (!re.test(html)) throw new Error(`blog frame is missing ${re}`);
  return html.replace(re, () => tag);
}
function swapBetween(html, start, end, inner, { keepEnd = false } = {}) {
  const a = html.indexOf(start);
  const z = a === -1 ? -1 : html.indexOf(end, a + start.length);
  if (a === -1 || z === -1) throw new Error(`blog frame is missing ${start}`);
  return html.slice(0, a) + inner + html.slice(keepEnd ? z : z + end.length);
}

/** The whole page for a post, from the frame (a real blog page's HTML).
 *  `related`: up to two { href, title, category, blurb }. `preview` marks it
 *  noindex with a banner, for the back office. */
function pageHtml(frame, p, { cloud, related = [], preview = false } = {}) {
  const url = `${BASE}/blog/${p.slug}.html`;
  const title = p.title + SUFFIX;
  const cover = p.hero_url && imageOk(p.hero_url, cloud) ? p.hero_url : '';
  const share = cover ? imgSrc(cover, 1200, 630) : `${BASE}/assets/images/social-share.jpg`;
  const published = p.published_at || new Date();
  let html = frame;
  html = swap(html, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = swap(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(p.description)}" />`);
  html = swap(html, /<meta name="keywords" content="[^"]*" \/>/, `<meta name="keywords" content="${esc(p.keyword)}" />`);
  html = swap(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${esc(url)}" />`);
  html = swap(html, /<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${esc(share)}" />`);
  html = swap(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(p.title)}" />`);
  html = swap(html, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(p.description)}" />`);
  html = swap(html, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${esc(url)}" />`);
  html = swap(html, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(p.title)}" />`);
  html = swap(html, /<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(p.description)}" />`);
  html = swap(html, /<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${esc(share)}" />`);
  if (preview) html = html.replace('<meta name="viewport"', '<meta name="robots" content="noindex, nofollow" />\n  <meta name="viewport"');
  html = swap(html, /<script type="application\/ld\+json">\s*\{"@context": "https:\/\/schema\.org", "@type": "BreadcrumbList"[^<]*<\/script>/,
    `<script type="application/ld+json">\n  ${ldJson({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${BASE}/blog/` },
      { '@type': 'ListItem', position: 3, name: p.title, item: url }] })}\n  </script>`);
  html = swap(html, /<script type="application\/ld\+json">\s*\{"@context": "https:\/\/schema\.org", "@type": "BlogPosting"[^<]*<\/script>/,
    `<script type="application/ld+json">\n  ${ldJson({ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.description,
      image: share, datePublished: ymd(published), dateModified: ymd(p.updated_at || published),
      author: { '@type': 'Organization', name: "June's Tees & Things", url: BASE },
      publisher: { '@type': 'Organization', name: "June's Tees & Things", logo: { '@type': 'ImageObject', url: `${BASE}/apple-touch-icon.png` } },
      mainEntityOfPage: { '@type': 'WebPage', '@id': url } })}\n  </script>`);
  const hero = `<div class="blog-hero">
    <div class="container">
      <span class="post-category">${esc(p.category)}</span>
      <h1>${esc(p.title)}</h1>
      <div class="post-meta">
        <span>📅 ${esc(monthYear(published))}</span>
        <span>🕒 ${minutesOf(p)} min read</span>
        <span>✍️ June's Tees &amp; Things</span>
      </div>
      <p class="intro">${esc(p.description)}</p>
    </div>
  </div>

  `;
  if (isPage(p)) {
    /* An uploaded page: its own top and words in place of the frame's, cleaned
       again here so nothing stored can carry what the upload would refuse; its
       styles under .post-html, after the site's, so they win inside it only. */
    const { content, css } = remember(['page', cloud || '', p.slug || '', p.body, p.css || ''], () => ({
      content: PAGE.sanitizeBody(p.body, {
        ourImage: (u) => ourPhoto(u, cloud),
        imageUrl: (u) => (imageOk(u, cloud) ? imgSrc(u, 1600) : u),
        from: 'blog_' + String(p.slug || '').replace(/[^a-z0-9]+/gi, '_'),
      }).html,
      css: PAGE.scopeCss(p.css || ''),
    }));
    const own = /<h1[\s>]/i.test(content);
    const block = `${own ? '' : hero}<div class="post-html">
    ${/<main[\s>]/i.test(content) ? content : `<main>${content}</main>`}
  </div>`;
    html = swapBetween(html, '<div class="blog-hero">', '</main>', block);
    html = swap(html, /<\/head>/, `<style>\n${PAGE.BASE_CSS}\n${css}\n</style>\n</head>`);
  } else {
    html = swapBetween(html, '<div class="blog-hero">', '<main>', hero, { keepEnd: true });
    const main = `<main>
    <div class="article-wrap">
      ${cover ? `<figure class="post-cover"><img src="${esc(imgSrc(cover, 1200, 675))}" alt="${esc(p.hero_alt)}" width="1200" height="675" /></figure>\n      ` : ''}${bodyHtml(p.body, { cloud, slug: p.slug })}
    </div>
  </main>`;
    html = swapBetween(html, '<main>', '</main>', main);
  }
  if (related.length) html = swapBetween(html, '<section class="related-section">', '</section>', relatedHtml(related));
  /* The back office's preview is not a visit: no analytics and no chat box. */
  if (preview) {
    html = html.replace(/<script src="\/assets\/js\/analytics\.js"><\/script>\s*/g, '')
      .replace(/<!--Start of Tawk\.to Script-->[\s\S]*?<!--End of Tawk\.to Script-->/g, '');
  }
  if (preview) html = html.replace(/<body([^>]*)>/, `<body$1>\n<div style="position:sticky;top:0;z-index:9999;background:#B80D64;color:#fff;text-align:center;padding:8px;font:600 14px/1.3 Inter,system-ui,sans-serif">Preview: not on the website${p.status === 'published' ? ' with these changes' : ''} yet</div>`);
  return html;
}

/** The blog list's cards for the posts written here, newest first, in the
 *  same markup as the cards already on /blog/. */
function indexCards(posts, { cloud } = {}) {
  return posts.map((p) => {
    const href = `/blog/${p.slug}.html`;
    const img = p.hero_url && imageOk(p.hero_url, cloud)
      ? `<a href="${esc(href)}" class="blog-card-img" tabindex="-1" aria-hidden="true"><img src="${esc(imgSrc(p.hero_url, 640, 360))}" alt="" loading="lazy" width="640" height="360" /></a>\n        ` : '';
    return `      <article class="blog-card">
        ${img}<div class="blog-card-accent"></div>
        <div class="blog-card-body">
          <div class="blog-card-cat">${esc(p.category)}</div>
          <h2>${esc(p.title)}</h2>
          <p>${esc(p.description)}</p>
          <div class="blog-card-meta">${esc(monthYear(p.published_at))} &nbsp;·&nbsp; ${minutesOf(p)} min read</div>
          <a href="${esc(href)}" class="blog-card-link">Read Article</a>
        </div>
      </article>`;
  }).join('\n');
}
const GRID = '<div class="blog-grid">';
function withIndexCards(indexHtml, cards) {
  if (!cards) return indexHtml;
  const at = indexHtml.indexOf(GRID);
  if (at === -1) throw new Error('the blog list has no grid');
  return indexHtml.slice(0, at + GRID.length) + '\n' + cards + indexHtml.slice(at + GRID.length);
}

/** The posts already on /blog/ (written as files), for "More from the blog":
 *  [{ href, title, category, blurb }]. */
function fileCards(indexHtml) {
  return [...String(indexHtml).matchAll(/<article class="blog-card">([\s\S]*?)<\/article>/g)].map(([, c]) => {
    const get = (re) => { const m = re.exec(c); return m ? m[1].replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').trim() : ''; };
    return { href: get(/href="(\/blog\/[^"]+)" class="blog-card-link"/) || get(/href="(\/blog\/[^"]+)"/),
             title: get(/<h2>([\s\S]*?)<\/h2>/), category: get(/<div class="blog-card-cat">([\s\S]*?)<\/div>/), blurb: get(/<p>([\s\S]*?)<\/p>/) };
  }).filter((r) => r.href && r.title)
    .map((r) => ({ ...r, title: r.title.replace(/<[^>]+>/g, ''), blurb: r.blurb.replace(/<[^>]+>/g, '') }));
}

/** "More from the blog" for a post: two others, its own category first.
 *  `live` are the published posts (rows), `files` the cards already on /blog/. */
function related(post, live, files) {
  const self = `/blog/${post.slug}.html`;
  const all = [
    ...live.filter((p) => p.slug !== post.slug).map((p) => ({ href: `/blog/${p.slug}.html`, title: p.title, category: p.category, blurb: p.description })),
    ...files,
  ].filter((r) => r.href !== self);
  return [...all.filter((r) => r.category === post.category), ...all.filter((r) => r.category !== post.category)].slice(0, 2);
}

/** sitemap.xml with each published post in it. */
function withSitemap(xml, posts) {
  const add = posts.map((p) => `<url><loc>${esc(`${BASE}/blog/${p.slug}.html`)}</loc><lastmod>${ymd(p.updated_at || p.published_at)}</lastmod></url>`).join('\n');
  return add ? String(xml).replace('</urlset>', `${add}\n</urlset>`) : xml;
}

module.exports = {
  BASE, SHELL, FOLDER, SUFFIX, CATEGORIES, MAX, MIN_WORDS, FIELDS, PHOTO_PLACEHOLDER, isDraftSlug,
  slugify, validSlug, imageOk, imgSrc, fromForm, saveErrors, readyErrors, quality, seoChecks, plainText, readMinutes, words,
  isPage, textOf, headingsOf, linksOf, photosOf, minutesOf, ourPhoto,
  savable, working, changesFor, related, bodyHtml, pageHtml, indexCards, withIndexCards, fileCards, withSitemap, monthYear,
};
