'use strict';
/* A blog post uploaded as a whole web page (owner, 2026-12-23: "the blog page
 * is going to be an html page ... It needs a menu footer, review, and
 * products. Can you change the blog style ... to accommodate an upload like
 * this instead of the one where everything is built separately").
 *
 * The page is made elsewhere (its own words, design blocks, links and
 * pictures) and uploaded. This reads it into a post: the title, description,
 * keyword and address from its head; its styles; and its content, without
 * the page's own header, menu and footer, because the site puts its own
 * around it (tools/lib/blog.js pageHtml).
 *
 * Nothing from the file is trusted. The content is rebuilt from an allowlist
 * of tags and attributes (no scripts, frames, forms or event handlers; links
 * only to web, mail and phone addresses); pictures only from our own photo
 * storage, the site's own /assets, or carried inside the file (which the
 * server moves to our photo storage on upload). Its styles keep to the post:
 * every class is renamed `bp-...` in the content and the styles alike, so the
 * site's own classes never style the post and the post's never style the
 * site, and every rule is put under `.post-html` when the page is shown.
 * The same cleaning runs again on every page view, so a stored post can never
 * carry anything the upload would have refused. Pure: no I/O. */

const PREFIX = 'bp-';
const SCOPE = '.post-html';
/* The file as uploaded (pictures inside it included), and what is kept. */
const MAX_FILE = 15 * 1024 * 1024;
const MAX_BODY = 600 * 1000;
const MAX_CSS = 200 * 1000;
const MAX_IMAGES = 40;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/* ── Reading HTML ────────────────────────────────────────────────────────── */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/* Elements whose content is not markup: read to their closing tag. */
const RAW = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/y;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•',
  middot: '·', times: '×', laquo: '«', raquo: '»', deg: '°', eacute: 'é', egrave: 'è', aacute: 'á',
  ntilde: 'ñ', oacute: 'ó', iacute: 'í', uacute: 'ú', star: '☆', check: '✓',
};
/** Entities in an attribute or text turned into the characters they stand for. */
function decode(s) {
  return String(s == null ? '' : s).replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});?/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e.toLowerCase()) ? NAMED[e.toLowerCase()] : m;
  });
}
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/* Text as written, made safe: its entities kept, a bare & < > escaped. */
const escText = (s) => String(s)
  .replace(/&(?!(?:#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});)/g, '&amp;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');

function attrsOf(src) {
  const out = [];
  ATTR.lastIndex = 0;
  let m;
  while ((m = ATTR.exec(src))) {
    const name = m[1].toLowerCase();
    if (name === '/') continue;
    out.push([name, decode(m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : '')]);
  }
  return out;
}

/** The page as a list of pieces: text, an opening tag, a closing tag, or a
 *  raw element (script, style, title ...) with its content. */
function tokenize(src) {
  const s = String(src || '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) { out.push({ t: 'text', v: s.slice(i) }); break; }
    if (lt > i) out.push({ t: 'text', v: s.slice(i, lt) });
    i = lt;
    if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i + 4); i = e === -1 ? s.length : e + 3; continue; }
    if (s[i + 1] === '!' || s[i + 1] === '?') { const e = s.indexOf('>', i); i = e === -1 ? s.length : e + 1; continue; }
    TAG.lastIndex = i;
    const m = TAG.exec(s);
    if (!m) { out.push({ t: 'text', v: '<' }); i += 1; continue; }
    i = TAG.lastIndex;
    const name = m[2].toLowerCase();
    if (m[1]) { out.push({ t: 'close', name }); continue; }
    const attrs = attrsOf(m[3]);
    if (RAW.has(name)) {
      const re = new RegExp(`</${name}\\s*>`, 'ig');
      re.lastIndex = i;
      const e = re.exec(s);
      out.push({ t: 'raw', name, attrs, v: e ? s.slice(i, e.index) : s.slice(i) });
      i = e ? re.lastIndex : s.length;
      continue;
    }
    out.push({ t: 'open', name, attrs, self: /\/\s*$/.test(m[3]) });
  }
  return out;
}

/* ── Addresses ───────────────────────────────────────────────────────────── */

/* Browsers ignore tabs, newlines and other control characters inside an
   address ("java\nscript:"), so they are taken out before it is checked. */
const compact = (u) => String(u || '').trim().replace(/[\u0000-\u001f\u007f]/g, '').replace(/ /g, '%20');

/** A link a reader may follow: web, mail and phone addresses, the site's own
 *  paths, and places on this page. Anything else (javascript:, data: ...)
 *  is no link at all. */
function safeHref(v) {
  const u = compact(v);
  if (!u || u.length > 2000 || /\\/.test(u)) return '';
  if (/^#[A-Za-z0-9_-]{0,80}$/.test(u)) return u;
  if (/^(?:https?:\/\/|mailto:|tel:)/i.test(u)) return u;
  if (/^\/(?!\/)/.test(u)) return u;
  /* A relative address has no scheme: no ':' before its first / ? or #. */
  if (!/^[^/?#]*:/.test(u) && !/^\/\//.test(u)) return u;
  return '';
}
/** A picture carried inside the file, in a format browsers show and our photo storage takes. */
const DATA_IMAGE = /^data:image\/(png|jpe?g|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;
const isDataImage = (u) => DATA_IMAGE.test(compact(u).replace(/%20/g, ''));
/** One of the site's own pictures: a path under /assets, here or on www. */
const isSiteAsset = (u) => /^(?:https:\/\/(?:www\.)?jtees\.net)?\/assets\/[A-Za-z0-9_./%-]{1,300}$/.test(String(u || '')) && !/\.\.|\/\//.test(String(u).replace(/^https:\/\//, ''));

/* ── Styles ──────────────────────────────────────────────────────────────── */

/* Split at `sep` where it is not inside quotes or brackets: a data: address
   has a ';' in it, and :is(a, b) a ','. */
function splitTop(s, sep) {
  const out = [];
  let depth = 0, quote = '', start = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) { if (c === '\\') i += 1; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth += 1;
    else if ((c === ')' || c === ']') && depth > 0) depth -= 1;
    else if (c === sep && depth === 0) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out;
}

/* Anything that runs, or fetches from an address other than through url()
   (which is checked below): image-set() and the like take a bare string. */
const BAD_VALUE = /expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|behaviou?r\s*:|@import|\\|image-set\s*\(|(?:^|[^-\w])(?:src|image|element|cross-fade)\s*\(/i;
/** One `property: value` kept, or '' when it is not one we keep. A url() only
 *  for a picture in the file or our own. */
function cleanDecl(d) {
  const at = d.indexOf(':');
  if (at < 1) return '';
  const prop = d.slice(0, at).trim().toLowerCase();
  const value = d.slice(at + 1).trim();
  if (!/^(?:--[a-z0-9_-]{1,60}|-?[a-z][a-z-]{0,60})$/.test(prop) || !value || value.length > 20000) return '';
  if (prop === 'behavior' || prop === 'behaviour' || prop === '-moz-binding') return '';
  /* Pinned over the page, a box could cover the site's own menu and quote form. */
  if (prop === 'position' && /fixed/i.test(value)) return '';
  if (BAD_VALUE.test(value) || /[<>{}]/.test(value)) return '';
  const urls = [...value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)].map((m) => m[2]);
  if (/url\(/i.test(value) && (!urls.length || urls.some((u) => !(isDataImage(u) || /^https:\/\/res\.cloudinary\.com\//.test(u) || isSiteAsset(u))))) return '';
  return `${prop}:${value}`;
}
const cleanDecls = (body) => splitTop(body, ';').map(cleanDecl).filter(Boolean).join(';');

/** A selector with every class and id renamed into the post's own
 *  (`.x` → `.bp-x`, `#x` → `#bp-x`). */
function prefixClasses(sel) {
  let out = '', quote = '', bracket = 0;
  for (let i = 0; i < sel.length; i += 1) {
    const c = sel[i];
    if (quote) { out += c; if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") { quote = c; out += c; continue; }
    if (c === '[') bracket += 1;
    if (c === ']' && bracket) bracket -= 1;
    if ((c === '.' || c === '#') && !bracket && /[-_a-zA-Z]/.test(sel[i + 1] || '') && !/[0-9]/.test(sel[i - 1] || '')) {
      const m = /^-?[_a-zA-Z][\w-]*/.exec(sel.slice(i + 1));
      out += c + (m[0].startsWith(PREFIX) ? '' : PREFIX) + m[0];
      i += m[0].length;
      continue;
    }
    out += c;
  }
  return out;
}

/* The rules of a style sheet, read with their nesting: { sel, body } for a
   rule, { at, prelude, rules|body } for an @-rule. */
function parseCss(css) {
  const s = String(css || '');
  let i = 0;
  function block() {
    const rules = [];
    while (i < s.length) {
      while (i < s.length && /\s|;/.test(s[i])) i += 1;
      if (i >= s.length) break;
      if (s[i] === '}') { i += 1; break; }
      let j = i, quote = '', depth = 0;
      for (; j < s.length; j += 1) {
        const c = s[j];
        if (quote) { if (c === '\\') j += 1; else if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'") quote = c;
        else if (c === '(') depth += 1;
        else if (c === ')' && depth) depth -= 1;
        else if (!depth && (c === '{' || c === ';' || c === '}')) break;
      }
      const head = s.slice(i, j).trim();
      if (j >= s.length || s[j] === ';' || s[j] === '}') {
        /* A statement with no block (@import, @charset, a stray declaration): left out. */
        i = s[j] === ';' ? j + 1 : j;
        continue;
      }
      i = j + 1;
      if (head.startsWith('@')) {
        const name = (/^@([a-zA-Z-]+)/.exec(head) || [, ''])[1].toLowerCase();
        if (['media', 'supports', 'container', 'layer'].includes(name)) rules.push({ at: name, prelude: head, rules: block() });
        else if (/keyframes$/.test(name)) rules.push({ at: 'keyframes', prelude: head, rules: block() });
        else { block(); /* @font-face, @page, @document ...: left out */ }
        continue;
      }
      let k = i, q = '', d = 0;
      for (; k < s.length; k += 1) {
        const c = s[k];
        if (q) { if (c === '\\') k += 1; else if (c === q) q = ''; continue; }
        if (c === '"' || c === "'") q = c;
        else if (c === '(') d += 1;
        else if (c === ')' && d) d -= 1;
        else if (c === '{') d += 1;
        else if (c === '}') { if (!d) break; d -= 1; }
      }
      rules.push({ sel: head, body: s.slice(i, k) });
      i = k + 1;
    }
    return rules;
  }
  return block();
}

/** A style sheet from the file made safe to keep: its classes renamed into
 *  the post's own, no @import, fonts or outside addresses, nothing that runs.
 *  Not yet scoped to the post: scopeCss does that when the page is shown.
 *  Over MAX_CSS, whole rules are left out from the end (`info.trimmed`). */
function cleanCss(css, info = {}) {
  const src = String(css || '').replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '').slice(0, MAX_CSS * 5);
  const write = (rules) => rules.map((r) => {
    if (r.at === 'keyframes') {
      const name = /^@(?:-webkit-)?keyframes\s+([A-Za-z_][\w-]{0,60})\s*$/.exec(r.prelude);
      if (!name) return '';
      const frames = r.rules.filter((f) => f.sel && /^[\d.%,\sfromto]+$/i.test(f.sel)).map((f) => `${f.sel.trim()}{${cleanDecls(f.body)}}`).join('');
      return `@keyframes ${name[1]}{${frames}}`;
    }
    if (r.at) {
      /* (width <= 600px) is a media query; nothing here may open a block or fetch. */
      if (/[{};]|url\(|\\|<\//i.test(r.prelude)) return '';
      const inner = write(r.rules).join('\n');
      return inner ? `${r.prelude.replace(/\s+/g, ' ')}{${inner}}` : '';
    }
    const sel = r.sel.replace(/\s+/g, ' ').trim();
    if (!sel || sel.length > 1000 || /[<{};@\\]/.test(sel.replace(/(['"])(?:(?!\1).)*\1/g, '""'))) return '';
    const body = cleanDecls(r.body);
    return body ? `${prefixClasses(sel)}{${body}}` : '';
  }).filter(Boolean);
  const out = [];
  let size = 0;
  for (const rule of write(parseCss(src))) {
    if (size + rule.length + 1 > MAX_CSS) { info.trimmed = true; break; }
    out.push(rule);
    size += rule.length + 1;
  }
  return out.join('\n');
}

/* A selector put under the post: `body`, `html` and `:root` become the post
   itself (so the page's colours and fonts are the post's), anything else is
   inside it. */
function scopeSelector(sel, scope) {
  let s = sel.trim();
  /* Attached to the page itself (body.dark) or inside it (body .x). */
  let attached = false;
  for (;;) {
    const m = /^(?:html|body|:root)(?=$|[\s.#:[>+~])/i.exec(s);
    if (!m) break;
    s = s.slice(m[0].length);
    attached = /^[.#:[]/.test(s);
    s = s.trim();
  }
  if (!s) return scope;
  return attached ? `${scope}${s}` : `${scope} ${s}`;
}
/** Every rule of a cleaned style sheet put under `scope`. */
function scopeCss(css, scope = SCOPE) {
  const write = (rules) => rules.map((r) => {
    if (r.at === 'keyframes') return `${r.prelude}{${r.rules.map((f) => `${f.sel}{${f.body}}`).join('')}}`;
    if (r.at) { const inner = write(r.rules); return inner ? `${r.prelude}{${inner}}` : ''; }
    const sel = splitTop(r.sel, ',').map((x) => scopeSelector(x, scope)).join(',');
    return `${sel}{${r.body}}`;
  }).filter(Boolean).join('\n');
  /* Never anything that could end the <style> it is put in: only "</" can. */
  return write(parseCss(cleanCss(css))).replace(/<\//g, '<\\/');
}

/* What every post's content starts from. The site's own page styles every
   paragraph, list, heading and picture its own way (grey words in an
   article, no bullets, no space between paragraphs), which would show the
   page differently from how it was made: a white line on a coloured banner
   came out grey. Inside the post those are put back to what a browser does
   for a page of its own, then the file's styles come after and win. */
const BASE_CSS = `${SCOPE}{display:block}
${SCOPE} *{all:revert}
${SCOPE} p{margin:0 0 1em}
${SCOPE} ul{list-style:disc;padding-left:1.4em;margin:0 0 1em}
${SCOPE} ol{list-style:decimal;padding-left:1.4em;margin:0 0 1em}
${SCOPE} li{margin:.3em 0}
${SCOPE} h2,${SCOPE} h3{margin:1.4em 0 .6em}
${SCOPE} img{max-width:100%;height:auto}
${SCOPE} table{border-collapse:collapse;width:100%;margin:0 0 1em}
${SCOPE} td,${SCOPE} th{border:1px solid #E5E7EB;padding:.5em .7em;text-align:left}
${SCOPE} a{text-decoration:underline}`;

/* ── The content ─────────────────────────────────────────────────────────── */

/* Tags kept as they are. header, footer and nav are kept only inside the
   words (as plain boxes: the site styles every header, footer and nav as its
   own), and the page's own are left out: the site puts its menu and footer
   around the post. */
const KEEP = new Set(['a', 'abbr', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img',
  'ins', 'kbd', 'li', 'main', 'mark', 'ol', 'p', 'pre', 'q', 's', 'section', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul']);
const AS_DIV = new Set(['header', 'footer', 'nav']);
/* Left out with everything in them. */
const DROP = new Set(['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext',
  'object', 'embed', 'applet', 'frame', 'frameset', 'svg', 'math', 'template', 'select', 'button', 'form', 'canvas',
  'audio', 'video', 'map', 'dialog', 'picture', 'option', 'datalist', 'output', 'meter', 'progress']);
/* The page's frame: its tags are left out, never what is inside (a head is
   often never closed, and holds nothing shown anyway). */
const FRAME = new Set(['html', 'head', 'body']);
/* Inside one of these, a header or footer is part of the words. */
const WORDS = new Set(['main', 'article', 'section', 'aside']);

const ATTRS = {
  '*': ['class', 'id', 'title', 'lang', 'dir', 'role', 'style'],
  a: ['href', 'target', 'rel'],
  img: ['src', 'alt', 'width', 'height', 'loading', 'decoding'],
  td: ['colspan', 'rowspan', 'headers'], th: ['colspan', 'rowspan', 'headers', 'scope'],
  ol: ['start', 'reversed', 'type'], li: ['value'], time: ['datetime'], details: ['open'],
  col: ['span'], colgroup: ['span'], blockquote: ['cite'], q: ['cite'], del: ['cite', 'datetime'], ins: ['cite', 'datetime'],
};

function cleanAttr(tag, name, value, opts) {
  const v = String(value);
  if (/^aria-[a-z]{2,30}$/.test(name)) return v.slice(0, 300);
  if (!(ATTRS['*'].includes(name) || (ATTRS[tag] || []).includes(name))) return null;
  switch (name) {
    case 'class': {
      const names = v.split(/\s+/).filter((c) => /^-?[_a-zA-Z][\w-]{0,60}$/.test(c)).slice(0, 12)
        .map((c) => (c.startsWith(PREFIX) ? c : PREFIX + c));
      return names.length ? names.join(' ') : null;
    }
    case 'id': return /^[A-Za-z][\w-]{0,60}$/.test(v) ? (v.startsWith(PREFIX) ? v : PREFIX + v) : null;
    case 'style': { const s = cleanDecls(v); return s || null; }
    case 'role': return /^[a-z]{2,30}$/.test(v) ? v : null;
    case 'lang': return /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(v) ? v : null;
    case 'dir': return ['ltr', 'rtl', 'auto'].includes(v) ? v : null;
    case 'href': { const h = safeHref(v); return h ? h.replace(/^#(?!bp-)(?=[A-Za-z])/, `#${PREFIX}`) : null; }
    case 'cite': return safeHref(v) || null;
    case 'target': return v === '_blank' ? v : null;
    case 'rel': return null; // set from the address below
    case 'width': case 'height': case 'colspan': case 'rowspan': case 'start': case 'span': case 'value':
      return /^\d{1,4}$/.test(v) ? v : null;
    case 'loading': return ['lazy', 'eager'].includes(v) ? v : null;
    case 'decoding': return ['async', 'sync', 'auto'].includes(v) ? v : null;
    case 'reversed': case 'open': return '';
    case 'type': return /^[1aAiI]$/.test(v) ? v : null;
    case 'scope': return ['row', 'col', 'rowgroup', 'colgroup'].includes(v) ? v : null;
    case 'datetime': return /^[\d\-:T. Z+]{4,35}$/.test(v) ? v : null;
    case 'src': return null; // pictures are checked on their own
    default: return v.slice(0, 300);
  }
}

/** The content of an uploaded page made safe to show, and what was left out.
 *  opts: ourImage(url) → may this picture be shown; allowData: keep pictures
 *  carried inside the file (only at upload, before they are moved to our
 *  photo storage); imageUrl(url) → the address to show it at; from: the
 *  analytics name links into the designer are tagged with. */
function sanitizeBody(html, opts = {}) {
  const ourImage = typeof opts.ourImage === 'function' ? opts.ourImage : () => false;
  const imageUrl = typeof opts.imageUrl === 'function' ? opts.imageUrl : (u) => u;
  const left = { scripts: 0, pictures: 0, frames: 0, forms: 0, other: 0 };
  const out = [];
  const stack = []; // { src, out } of each element still open
  let skip = null;  // { name, depth } while inside something left out
  let mainSeen = false;
  const inWords = () => stack.some((e) => WORDS.has(e.src));
  const note = (name) => {
    if (name === 'script') left.scripts += 1;
    else if (['iframe', 'object', 'embed', 'applet', 'frame', 'frameset', 'video', 'audio'].includes(name)) left.frames += 1;
    else if (['form', 'select', 'button', 'textarea'].includes(name)) left.forms += 1;
    else if (!['style', 'title', 'head', 'noscript', 'template'].includes(name)) left.other += 1;
  };
  for (const tok of tokenize(html)) {
    if (skip) {
      if (tok.t === 'open' && tok.name === skip.name && !VOID.has(tok.name) && !tok.self) skip.depth += 1;
      else if (tok.t === 'close' && tok.name === skip.name && --skip.depth === 0) skip = null;
      /* Never closed: what was left out ends with the page. */
      else if (tok.t === 'close' && FRAME.has(tok.name) && tok.name !== 'head') skip = null;
      continue;
    }
    if (tok.t === 'text') { out.push(escText(tok.v)); continue; }
    if (tok.t === 'raw') {
      /* Structured data for Google: the site writes its own for every post. */
      const ld = tok.name === 'script' && tok.attrs.some(([k, v]) => k === 'type' && /ld\+json/i.test(v));
      if (tok.name !== 'style' && tok.name !== 'title' && !ld) note(tok.name);
      continue;
    }
    if (tok.t === 'close') {
      const at = stack.map((e) => e.src).lastIndexOf(tok.name);
      if (at === -1) continue;
      while (stack.length > at) out.push(`</${stack.pop().out}>`);
      continue;
    }
    const name = tok.name;
    if (FRAME.has(name)) continue;
    if (['meta', 'link', 'base', 'input', 'param', 'source', 'track', 'area', 'wbr'].includes(name)) continue;
    if (DROP.has(name) || (AS_DIV.has(name) && !inWords())) {
      if (DROP.has(name)) note(name);
      if (!VOID.has(name) && !tok.self) skip = { name, depth: 1 };
      continue;
    }
    let tag = AS_DIV.has(name) ? 'div' : name;
    if (tag === 'main') { if (mainSeen) tag = 'div'; mainSeen = true; }
    if (!KEEP.has(tag)) continue; // an unknown tag: its words are kept, the tag is not
    const attrs = [];
    let src = '';
    for (const [k, v] of tok.attrs) {
      if (k === 'src' && tag === 'img') { src = v; continue; }
      if (/^on/i.test(k)) continue;
      const c = cleanAttr(tag, k, v, opts);
      if (c != null && !attrs.some(([n]) => n === k)) attrs.push([k, c]);
    }
    if (AS_DIV.has(name)) {
      const cls = attrs.find(([k]) => k === 'class');
      if (cls) cls[1] = `${PREFIX}${name} ${cls[1]}`; else attrs.unshift(['class', PREFIX + name]);
    }
    if (tag === 'img') {
      const u = compact(src);
      const okData = opts.allowData && isDataImage(u);
      if (!okData && !ourImage(u) && !isSiteAsset(u)) { left.pictures += 1; continue; }
      attrs.unshift(['src', okData ? u.replace(/%20/g, '') : imageUrl(u)]);
      if (!attrs.some(([k]) => k === 'alt')) attrs.push(['alt', '']);
    }
    if (tag === 'a') {
      const href = (attrs.find(([k]) => k === 'href') || [])[1] || '';
      const blank = attrs.some(([k]) => k === 'target');
      const ours = /^(?:\/|#|https:\/\/(?:www\.)?jtees\.net(?:\/|$))/.test(href);
      if (blank || (/^https?:\/\//i.test(href) && !ours && !/^https:\/\/design\.jtees\.net\//.test(href))) attrs.push(['rel', 'noopener']);
      if (opts.from && /^https:\/\/design\.jtees\.net\//.test(href)) attrs.push(['data-from', opts.from]);
    }
    const open = `<${tag}${attrs.map(([k, v]) => (v === '' && ['reversed', 'open'].includes(k) ? ` ${k}` : ` ${k}="${escAttr(v)}"`)).join('')}>`;
    out.push(open);
    if (VOID.has(tag)) continue;
    if (tok.self) { out.push(`</${tag}>`); continue; }
    stack.push({ src: name, out: tag });
  }
  while (stack.length) out.push(`</${stack.pop().out}>`);
  return { html: out.join('').replace(/\n{3,}/g, '\n\n').trim(), left };
}

/* ── Reading a post out of the page ─────────────────────────────────────── */

const strip = (html) => decode(String(html || '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' '))
  .replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
/** The words a reader sees. */
const textOf = (html) => strip(String(html || '').replace(/<\/(p|h[1-6]|li|div|section|figure|blockquote|tr)>/gi, '$&\n'));
/** The section headings (h2 and h3; the title is the page's h1). */
const headings = (html) => [...String(html || '').matchAll(/<h([23])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map((m) => strip(m[2])).filter(Boolean);
/** Every link's address. */
const links = (html) => [...String(html || '').matchAll(/<a\b[^>]*?\bhref="([^"]*)"/gi)].map((m) => decode(m[1]));
/** Every picture: { url, alt }. */
const photos = (html) => [...String(html || '').matchAll(/<img\b([^>]*)>/gi)].map((m) => {
  const a = Object.fromEntries(attrsOf(m[1]));
  return { url: a.src || '', alt: String(a.alt || '').trim() };
});
/** The pictures carried inside the content, each once. */
const dataImages = (html) => [...new Set(photos(html).map((p) => p.url).filter(isDataImage))];
/** The content with each carried picture swapped for where it now lives. */
function replaceImages(html, map) {
  return String(html || '').replace(/(<img\b[^>]*?\bsrc=")([^"]*)(")/gi, (m, a, u, z) => (map.has(u) ? a + escAttr(map.get(u)) + z : m));
}
/** A picture carried inside the file, as bytes: { buf, type } or null. */
function imageBytes(dataUrl) {
  const m = DATA_IMAGE.exec(String(dataUrl || '').replace(/\s+/g, ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  return buf.length ? { buf, type: m[1].toLowerCase().replace('jpg', 'jpeg') } : null;
}

/** An uploaded page read into a post. `opts.categories` the blog's
 *  categories, `opts.ourImage` as for sanitizeBody. Returns { title,
 *  description, keyword, slug (from its own address, or ''), category,
 *  descriptionFull, ogDescription, image, imageAlt, body, css, left, text,
 *  hasTitle }. */
function readUpload(src, opts = {}) {
  const toks = tokenize(src);
  const meta = {};
  let title = '', canonical = '';
  const styles = [];
  for (const t of toks) {
    if (t.t === 'raw' && t.name === 'title' && !title) title = strip(t.v);
    if (t.t === 'raw' && t.name === 'style') styles.push(t.v);
    if (t.t === 'open' && t.name === 'meta') {
      const a = Object.fromEntries(t.attrs);
      const key = String(a.name || a.property || '').toLowerCase();
      if (key && a.content != null && !(key in meta)) meta[key] = String(a.content).trim();
    }
    if (t.t === 'open' && t.name === 'link' && !canonical) {
      const a = Object.fromEntries(t.attrs);
      if (String(a.rel || '').toLowerCase() === 'canonical') canonical = String(a.href || '');
    }
  }
  const { html: body, left } = sanitizeBody(src, { ...opts, allowData: true });
  const cssInfo = {};
  const h1 = (/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(body) || [])[1];
  const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const name = clean(title.replace(/\s*[|–—-]\s*June['’]s\s+Tees.*$/i, '') || meta['og:title'] || strip(h1), 90);
  const addr = /^https:\/\/(?:www\.)?jtees\.net\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)\.html$/.exec(canonical || meta['og:url'] || '');
  /* The page's own category label, when it is one of ours or names one. */
  const label = strip((/<[^>]*\bclass="[^"]*\bbp-post-category\b[^"]*"[^>]*>([\s\S]*?)<\//i.exec(body) || [])[1]);
  const cats = Array.isArray(opts.categories) ? opts.categories : [];
  const lower = label.toLowerCase();
  const category = cats.find((c) => c.toLowerCase() === lower)
    || cats.find((c) => new RegExp(`(^|[^a-z])${c.toLowerCase().replace(/[^a-z0-9]+/g, '[^a-z0-9]+')}($|[^a-z])`).test(lower)) || '';
  const image = String(meta['og:image'] || '');
  return {
    title: name,
    /* Cut at a whole word, never in the middle of one. */
    description: clean(meta.description || meta['og:description'], 400).replace(/^(.{0,200})(?:\s.*)?$/, '$1').trim(),
    /* Whole, for the quality check's fix (blog-quality.js autoFix). */
    descriptionFull: clean(meta.description || meta['og:description'], 400),
    ogDescription: clean(meta['og:description'], 400),
    keyword: clean(String(meta.keywords || '').split(',')[0], 60),
    slug: addr ? addr[1].slice(0, 80) : '',
    category,
    /* A cover is only one the blog can show as a cover (BLOG.imageOk). */
    image: typeof opts.coverOk === 'function' && opts.coverOk(image) ? image : '',
    imageAlt: clean(meta['og:image:alt'] || '', 150),
    body,
    css: cleanCss(styles.join('\n'), cssInfo),
    left: { ...left, styles: cssInfo.trimmed ? 1 : 0 },
    text: textOf(body),
    hasTitle: Boolean(h1),
  };
}

/** What was left out of a page, in a sentence, or ''. */
function leftOutNote(left) {
  const bits = [];
  if (left.pictures) bits.push(`${left.pictures} picture${left.pictures === 1 ? '' : 's'} from other websites (put the picture in the page itself)`);
  if (left.scripts) bits.push(`${left.scripts} script${left.scripts === 1 ? '' : 's'}`);
  if (left.frames) bits.push(`${left.frames} embedded video${left.frames === 1 ? '' : 's'} or frame${left.frames === 1 ? '' : 's'}`);
  if (left.forms) bits.push(`${left.forms} form part${left.forms === 1 ? '' : 's'} (the site has its own quote form)`);
  if (left.other) bits.push(`${left.other} other element${left.other === 1 ? '' : 's'} (drawings or similar)`);
  if (left.styles) bits.push(`the last of the page's styles (over ${Math.round(MAX_CSS / 1000)} KB of them)`);
  return bits.length ? ` Left out: ${bits.join('; ')}.` : '';
}

module.exports = {
  PREFIX, SCOPE, BASE_CSS, MAX_FILE, MAX_BODY, MAX_CSS, MAX_IMAGES, MAX_IMAGE_BYTES,
  tokenize, decode, escAttr, safeHref, isDataImage, isSiteAsset, cleanCss, scopeCss, prefixClasses, sanitizeBody,
  textOf, headings, links, photos, dataImages, replaceImages, imageBytes, readUpload, leftOutNote,
};
