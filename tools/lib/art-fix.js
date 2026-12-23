'use strict';

/* "Fix the words": the owner retypes words in the designer's final art and
   approves her version (owner, 2026-11-28: "I want to be able to change the
   designs if I see something wrong and then approve that version"; the
   fixes are words, retyped).

   The designer's final art is a flat picture, so its words cannot be
   retyped. Alongside it he uploads the Affinity SVG with "Text as curves"
   off, where every word is still text. On a job whose art waits for the
   owner, each such SVG gets a Fix the words button. The page
   (art-fix-page.js, in her browser) lists the SVG's lines, redraws the SVG
   with what she types in the font it was drawn in, and makes the print
   file from that same drawing. Save puts the fixed SVG and picture on the
   job in place of the designer's (kept in the History). "Save and approve"
   then approves her version in the same step, through the job's own Approve
   move (owner, 2026-11-28: "be able to resave as the approved design");
   "Save, approve later" leaves it waiting for her Approve final art.
   Nothing else in the pipeline moves.

   Fonts: the designer's uploaded fonts come from design.jtees.net
   (jt-fonts.php, shared key), anything else from Google Fonts. A font in
   neither is reported missing, and the page says so before it lets her save.

   Every route is the owner's, or a helper's with the design back end
   (designs.manage in staff.js ROUTES, and checked again here). */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PAGE_JS = path.join(__dirname, 'art-fix-page.js');
const SOURCE_MAX = 10 * 1024 * 1024;     // the most our file storage takes
const FONT_MAX = 10 * 1024 * 1024;
const CHANGES_MAX = 60;
const CHANGE_TEXT_MAX = 300;
const FONT_NAMES_MAX = 4;
const GENERIC = ['serif', 'sans-serif', 'cursive', 'fantasy', 'monospace', 'system-ui', 'ui-serif', 'ui-sans-serif',
  'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset', 'default'];
const PICTURE_EXTS = ['png', 'jpg', 'jpeg'];
/* A print file her PNG can stand in for: a picture, or a print-ready PDF,
   TIFF, PSD, AI or EPS of the same art (left on the job, it would be approved
   with the old words). Never an SVG (another design's live text), stitches
   (DST, PES, EMB, EXP) or a ZIP. */
const PRINT_EXTS = PICTURE_EXTS.concat(['pdf', 'tif', 'tiff', 'psd', 'ai', 'eps']);
/* A flat export of the same art (a picture, PDF or TIFF): the kind taken off
   the job on its own when it is named like the SVG. A PSD, AI or EPS is a
   layered or vector master production may print or edit from, so it is
   only ever replaced when she chooses it herself. */
const EXPORT_EXTS = PICTURE_EXTS.concat(['pdf', 'tif', 'tiff']);
/* A print file drawn at the SVG's own page size is as small as the page's
   numbers: Affinity can write a 12-inch page as 864. With no picture of the
   same page to copy, it is drawn at least this long on its long side (12
   inches at 300 dpi). */
const MIN_PRINT_LONG = 3600;

const extOf = (s) => (/\.([A-Za-z0-9]{2,5})$/.exec(String(s || '')) || [, ''])[1].toLowerCase();

/** A file index from a route or form: 0-99, else null. */
function parseIndex(raw) {
  return /^\d{1,2}$/.test(String(raw == null ? '' : raw)) ? Number(raw) : null;
}

/** Is this final file an SVG on our cloud's art folder (one that may hold live text)? */
function isSvgFile(f, cloud, ART) {
  return !!f && ART.artUrlOk(f.url, cloud) && extOf(f.url) === 'svg';
}
function isPictureFile(f, cloud, ART) {
  return !!f && ART.artUrlOk(f.url, cloud) && PICTURE_EXTS.includes(extOf(f.url));
}
function isPrintFile(f, cloud, ART) {
  return !!f && ART.artUrlOk(f.url, cloud) && PRINT_EXTS.includes(extOf(f.url));
}
function isExportFile(f, cloud, ART) {
  return !!f && ART.artUrlOk(f.url, cloud) && EXPORT_EXTS.includes(extOf(f.url));
}

/** A file's name without its extension, for matching front.svg to front.png. */
function stemOf(f) {
  const n = String((f && (f.name || String(f.url || '').split('/').pop())) || '').trim().toLowerCase();
  return n.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/\s*\((fixed|edited)\)$/i, '').trim();
}

/** Which print file the fixed SVG's print file replaces: a flat export with
 *  the same name (a picture first), else the only print file when it is a
 *  picture (never a PSD, AI or EPS master unless she chooses it);
 *  -1 when there is none (it is added beside the others); null otherwise, so
 *  she must choose: a guess could set aside another design's file, or leave
 *  the old words approved on the job. */
function pairFor(files, n, cloud, ART) {
  const list = Array.isArray(files) ? files : [];
  const prints = list.map((f, i) => (isPrintFile(f, cloud, ART) ? i : -1)).filter((i) => i >= 0);
  const same = sameNamed(list, n, cloud, ART);
  if (same.length) {
    const pic = same.filter((i) => isPictureFile(list[i], cloud, ART));
    return pic.length ? pic[0] : same[0];
  }
  if (prints.length === 1 && isPictureFile(list[prints[0]], cloud, ART)) return prints[0];
  return prints.length ? null : -1;
}

/** The flat exports named like the SVG at n (a picture, PDF or TIFF): its
 *  own exports, with its words. A master (PSD, AI, EPS) of that name is not
 *  one: it stays on the job unless she chooses it. */
function sameNamed(files, n, cloud, ART) {
  const list = Array.isArray(files) ? files : [];
  const stem = stemOf(list[n]);
  if (!stem) return [];
  return list.map((f, i) => i).filter((i) => i !== n && isExportFile(list[i], cloud, ART) && stemOf(list[i]) === stem);
}

/** The print files set aside beside the one hers replaces: every other flat
 *  export named like the SVG, as each has the old words and would otherwise
 *  be approved next to her fix. */
function alsoFor(files, n, replace, cloud, ART) {
  return sameNamed(files, n, cloud, ART).filter((i) => i !== replace);
}

/** "front (fixed).png" from the file it replaces. */
function fixedName(name, ext) {
  const base = String(name || 'art').replace(/[\u0000-\u001f\u007f<>"\\/]/g, '').trim()
    .replace(/\.[A-Za-z0-9]{2,5}$/, '').replace(/\s*\((fixed|edited)\)$/i, '').trim().slice(0, 100) || 'art';
  return `${base} (fixed).${ext}`;
}

const cleanLine = (s) => String(s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHANGE_TEXT_MAX);

/** The words changed, from the page's JSON: [{from, to}], at most 60. Null
 *  when it is not a list of word pairs or nothing actually changed. */
function cleanChanges(raw) {
  let v;
  try { v = JSON.parse(String(raw || '')); } catch { return null; }
  if (!Array.isArray(v) || !v.length || v.length > CHANGES_MAX) return null;
  const out = [];
  for (const c of v) {
    if (!c || typeof c !== 'object' || typeof c.from !== 'string' || typeof c.to !== 'string') return null;
    const from = cleanLine(c.from), to = cleanLine(c.to);
    if (from !== to) out.push({ from, to });
  }
  return out.length ? out : null;
}

/** Why cleanChanges found nothing to save: 'too-many' (over 60 lines), 'none'
 *  (a list of word pairs with no real change), else 'bad'. */
function whyNoChanges(raw) {
  let v;
  try { v = JSON.parse(String(raw || '')); } catch { return 'bad'; }
  if (!Array.isArray(v)) return 'bad';
  if (v.length > CHANGES_MAX) return 'too-many';
  const pairs = v.every((c) => c && typeof c === 'object' && typeof c.from === 'string' && typeof c.to === 'string');
  return pairs ? 'none' : 'bad';
}

/** The History note: one changed line per row. */
function changeNote(changes, max = 10000) {
  return changes.map((c) => `${c.from || '(blank)'} → ${c.to || '(removed)'}`).join('\n').slice(0, max);
}

/**
 * The files after a fix: the fixed SVG where the designer's was, the print
 * file where the picture it replaces was (or added at the end), and what
 * they replaced, for the History.
 */
function applyFix(files, { n, replace, svg, png, also = [] }) {
  const out = files.slice();
  const setAside = [out[n]];
  out[n] = svg;
  if (replace >= 0) { setAside.push(out[replace]); out[replace] = png; }
  else out.push(png);
  for (const i of also) setAside.push(files[i]);
  return { files: out.filter((_, i) => !also.includes(i)), setAside };
}

/** The URLs the page showed as set aside too (also_was): at most the job's
 *  file count, each an art URL's length; null when it cannot be read. */
function parseAlsoWas(v, max) {
  if (v == null || v === '') return [];
  if (typeof v !== 'string' || v.length > 20000) return null;
  let list;
  try { list = JSON.parse(v); } catch { return null; }
  if (!Array.isArray(list) || list.length > max || !list.every((u) => typeof u === 'string' && u.length <= 400)) return null;
  return list;
}

/* ── Fonts ──────────────────────────────────────────────────────────────── */

/* A font name: 1-100 characters, no control characters and none of | < > " \
   (| separates the names in a request). Real names on the designer's Fonts
   page carry apostrophes, brackets, + and symbols ("Wizards' Magic",
   "IMPOS+30"); a name is only ever an encoded query value or a CSS string, so
   a stricter pattern loses those fonts and protects nothing. The designer
   applies the same rule (jt-fonts-lib.php jt_fonts_name_ok), and so does the
   page (art-fix-page.js NAME_OK). No space at either end: the designer's
   database ignores trailing spaces when it compares names. */
const FONT_NAME_RE = /^(?!\s)[^\p{Cc}|<>"\\]{1,100}(?<!\s)$/u;
/* A font name without its CSS quotes: a matching pair goes, then a stray
   opening quote, and a stray closing double quote (no name holds one). A
   closing apostrophe with no opening one stays: "Wizards'" is a real name. */
const unquote = (part) => String(part).trim().replace(/^(['"])([^]*)\1$/, '$2').replace(/^(['"])(?![^]*\1$)/, '')
  .replace(/"$/, '').trim();
const flat = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/* MT and PS are only how PostScript names a face ('ArialMT' is Arial). Pro
   and Std stay: 'Bebas Neue Pro' is its own font, and matching the upload
   'Bebas Neue' would redraw every word in another font with no warning. */
const stripFace = (s) => s.replace(/[-_ ]?(Regular|Roman|Book|Normal|MT|PS)$/i, '').trim();
/* For Google only the regular-face words go: 'Bebas Neue Pro' is not the
   free 'Bebas Neue', and asking for the wrong one would draw it with no
   warning. (The designer's own uploads may still match without them.) */
const stripRegular = (s) => s.replace(/[-_ ]?(Regular|Roman|Book|Normal)$/i, '').trim();
const stripWeight = (s) => s.replace(/[-_ ]?(Thin|Hairline|ExtraLight|UltraLight|Light|Medium|SemiBold|DemiBold|Bold|ExtraBold|UltraBold|Black|Heavy)?(Italic|Oblique)?$/i, '').trim();
const camelSplit = (s) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2');

/** A font request from the page: the SVG's font-family names (generic ones
 *  dropped), its weight and italic. Null when it is not one. */
function fontQuery(q) {
  const raw = typeof (q && q.n) === 'string' ? q.n : '';
  if (!raw || raw.length > 420) return null;
  const names = [];
  for (const part of raw.split('|')) {
    const s = unquote(part);
    if (!s || GENERIC.includes(s.toLowerCase())) continue;
    if (!FONT_NAME_RE.test(s)) return null;
    if (!names.includes(s)) names.push(s);
  }
  if (!names.length || names.length > FONT_NAMES_MAX) return null;
  const w = q.w == null || q.w === '' ? 400 : /^\d{3}$/.test(String(q.w)) ? Number(q.w) : NaN;
  if (!Number.isInteger(w)) return null;
  if (w < 100 || w > 900 || w % 100) return null;
  const i = String(q.i) === '1' ? 1 : 0;
  return { names, weight: w, italic: i };
}

/** One of the designer's uploaded fonts, by any of the names, or null. The
 *  first name is the exact face Affinity drew with. */
function customMatch(names, list) {
  const known = new Map((list || []).map((f) => [flat(f), f]));
  for (const n of names) {
    for (const v of [n, stripFace(n), camelSplit(stripFace(n))]) {
      if (known.has(flat(v))) return known.get(flat(v));
    }
  }
  return null;
}

/** The Google family names worth asking for: each name as written, without a
 *  face suffix ('Montserrat-Bold' asks for Montserrat at the weight given),
 *  and with its words split ('AlfaSlabOne' is Alfa Slab One). */
function googleFamilies(names) {
  const out = [];
  for (const n of names) {
    for (const v of [n, stripWeight(stripRegular(n)), camelSplit(stripWeight(stripRegular(n)))]) {
      const s = v.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (s && /^[\p{L}\p{N} ]+$/u.test(s) && !out.includes(s)) out.push(s);
    }
  }
  return out.slice(0, 8);
}

function googleCssUrl(family, weight, italic) {
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:ital,wght@${italic},${weight}`;
}

/** The one font file a Google CSS answer names (a server is sent one whole
 *  TTF, not the browser's slices), on Google's font host only. */
function fontUrlFromCss(css) {
  const m = /src:\s*url\((https:\/\/fonts\.gstatic\.com\/[A-Za-z0-9._\/-]+\.(?:ttf|otf|woff2?))\)/.exec(String(css || ''));
  return m ? m[1] : null;
}

/** The font type from the file's first bytes; null if it is not a font. */
function fontMime(buf) {
  if (!buf || buf.length < 12) return null;
  const h = buf.subarray(0, 4).toString('latin1');
  if (h === 'wOF2') return 'font/woff2';
  if (h === 'wOFF') return 'font/woff';
  if (h === 'OTTO') return 'font/otf';
  if (h === '\u0000\u0001\u0000\u0000' || h === 'true') return 'font/ttf';
  return null;
}

/** A response body as a Buffer, refusing anything over `max` bytes. */
async function readCapped(r, max) {
  const len = Number(r.headers && r.headers.get && r.headers.get('content-length'));
  if (len > max) throw Object.assign(new Error('too big'), { code: 'too-big' });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > max) throw Object.assign(new Error('too big'), { code: 'too-big' });
  return buf;
}

/** The print resolution (dots per inch) a PNG (pHYs) or JPEG (JFIF) says it
 *  has, from its first bytes; null when it says none. */
function dpiOf(buf) {
  if (!buf || buf.length < 24) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) {
    for (let p = 8; p + 8 <= buf.length;) {
      const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8);
      if (type === 'pHYs') {
        if (p + 17 > buf.length) return null;
        const x = buf.readUInt32BE(p + 8);
        /* Stored as whole dots per metre: 300 dpi reads back as 299.9994. */
        return buf[p + 16] === 1 && x > 0 ? Math.round(x * 0.0254 * 10) / 10 : null;
      }
      if (type === 'IDAT' || type === 'IEND') return null;
      p += 12 + len;
    }
    return null;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let p = 2; p + 4 <= buf.length && buf[p] === 0xff;) {
      const marker = buf[p + 1], len = buf.readUInt16BE(p + 2);
      if (marker === 0xe0 && p + 16 <= buf.length && buf.toString('latin1', p + 4, p + 9) === 'JFIF\u0000') {
        const units = buf[p + 11], x = buf.readUInt16BE(p + 12);
        if (units === 1 && x > 1) return x;
        if (units === 2 && x > 1) return Math.round(x * 2.54 * 10) / 10;
        return null;
      }
      if (marker === 0xda) return null;
      p += 2 + len;
    }
  }
  return null;
}

/** The first `max` bytes of a response, without reading the rest. */
async function readHead(r, max) {
  if (!r.body || typeof r.body.getReader !== 'function') return Buffer.from(await r.arrayBuffer()).subarray(0, max);
  const rd = r.body.getReader(), parts = [];
  let n = 0;
  try {
    while (n < max) {
      const { done, value } = await rd.read();
      if (done) break;
      parts.push(Buffer.from(value)); n += value.length;
    }
  } finally { rd.cancel().catch(() => {}); }
  return Buffer.concat(parts).subarray(0, max);
}

/* ── Routes ─────────────────────────────────────────────────────────────── */

function registerArtFix(app, d) {
  const { requireAdmin, isOwner, adminPage, pageHeader, esc, pool, studioFetch, STUDIO_BASE, ART, cloudName,
    jobPath, notifyAdd, logActivity, actor, QUOTE_CODE_RE, uploadFn, uploadMax, approve } = d;
  const fetchOut = d.fetch || ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout((init && init.timeoutMs) || 8000) }));
  const now = d.now || (() => Date.now());
  /* How long a cached Google font waits for the designer's fresh font list
     before it is sent anyway (the list then arrives for the next open). */
  const recheckWait = d.recheckWaitMs > 0 ? d.recheckWaitMs : 1500;
  /* After the list fails to arrive within that wait, opens for this long send
     the cached Google font at once and only ask for the list in the
     background, so a down designer site costs one wait, not one per font. */
  const SLOW_SKIP = 60 * 1000;
  let listSlowUntil = 0;
  const pageJs = d.pageJs || (() => fs.readFileSync(PAGE_JS, 'utf8'));
  let pageJsCache = null;
  const script = () => {
    if (!pageJsCache) {
      const body = pageJs();
      pageJsCache = { body, v: crypto.createHash('sha256').update(body).digest('hex').slice(0, 10) };
    }
    return pageJsCache;
  };

  /* The owner, or a helper with the design back end (staff.js designs.manage). */
  const ownerOnly = (req, res) => {
    if (typeof d.mayManageDesigns === 'function' ? d.mayManageDesigns() : isOwner()) return true;
    res.status(403).send('Only the owner, or a helper with Design library and designer controls switched on, can fix the final art.');
    return false;
  };
  const codeOf = (req) => {
    const c = String((req.params && req.params.code) || '').toUpperCase();
    return QUOTE_CODE_RE.test(c) ? c : null;
  };
  const back = (code, ok, msg) => `${jobPath(code)}?${ok ? 'art_ok' : 'art_err'}=${encodeURIComponent(msg)}#art`;

  /* The row and the SVG the route names, while the art waits for the owner. */
  async function target(code, n) {
    const { rows: [a] } = await pool.query(
      `SELECT a.status, a.files, a.events, a.assigned_to FROM art_requests a JOIN quotes q ON q.code = a.quote_code
        WHERE a.quote_code = $1 AND q.cancelled_at IS NULL`, [code]);
    if (!a) return { err: 'That job has no final art.' };
    if (a.status !== 'submitted') return { err: 'Words can be fixed only while the final art is waiting for you.' };
    const files = Array.isArray(a.files) ? a.files : [];
    if (n == null || !isSvgFile(files[n], cloudName(), ART)) return { err: 'That file is not an SVG from Affinity.' };
    return { a, files, file: files[n] };
  }

  /* ── Fonts, cached: the designer's list for 10 minutes, files for 6 hours ──
     A font the list does not name, or names only in its regular style for a
     bold or italic text, re-reads a list over 5 seconds old; a miss and an
     approximate answer are kept only 5 seconds (and never by the browser).
     So a font she has just added on the Fonts page is used when she opens
     the page again, as the page tells her to. */
  let custom = { at: 0, names: null };
  let customLoading = null;
  const fontCache = new Map();
  const FONT_TTL = 6 * 3600 * 1000, LIST_TTL = 10 * 60 * 1000, RECHECK = 5 * 1000, MISS_TTL = 5 * 1000, CACHE_BYTES = 40 * 1024 * 1024;
  /** The designer's font names (the last good list when the site cannot be
   *  asked now), or null when it has never answered. Never throws: Google
   *  fonts still work while design.jtees.net is down. */
  async function customNames(fresh) {
    if (custom.names && now() - custom.at < (fresh ? RECHECK : LIST_TTL)) return custom.names;
    if (!customLoading) {
      customLoading = (async () => {
        try {
          const r = await studioFetch(`${STUDIO_BASE}/jt-fonts.php`);
          if (!r.ok) throw new Error(`designer fonts answered ${r.status}`);
          const j = await r.json();
          const names = (Array.isArray(j && j.fonts) ? j.fonts : []).map((f) => f && f.name).filter((s) => typeof s === 'string' && FONT_NAME_RE.test(s));
          custom = { at: now(), names };
          return names;
        } catch (err) {
          console.error('art fix: the designer font list could not be read:', err.message);
          return custom.names;
        } finally {
          customLoading = null;
        }
      })();
    }
    return customLoading;
  }
  function remember(key, v) {
    /* Deleted first, so a refreshed font moves to the newest end and is not
       the first one the size limit throws out. */
    fontCache.delete(key);
    fontCache.set(key, { ...v, at: now() });
    let total = 0;
    for (const e of fontCache.values()) total += e.buf ? e.buf.length : 0;
    for (const k of fontCache.keys()) {
      if (total <= CACHE_BYTES && fontCache.size <= 200) break;
      const e = fontCache.get(k);
      total -= e.buf ? e.buf.length : 0;
      fontCache.delete(k);
    }
  }
  /** { buf, mime, from } for a font, { missing: true }, or a throw when a
   *  source that might have it could not be asked (so an outage never reads
   *  as "missing"). */
  async function resolveFont(fq) {
    const key = `${fq.names.join('|')}|${fq.weight}|${fq.italic}`;
    const regular = fq.weight === 400 && !fq.italic;
    /* The upload is that exact face: the text is regular, or the upload is
       named after the face ('Montserrat Bold' for 'Montserrat-Bold'). */
    const exactFace = (o) => !!o && (regular
      || (flat(fq.names[0]) === flat(o) && flat(stripWeight(stripFace(fq.names[0]))) !== flat(fq.names[0])));
    const hit = fontCache.get(key);
    /* A cached Google font set aside for the designer's own upload; still
       sent when hers cannot be fetched. */
    let google = null, gList = null;
    if (hit && now() - hit.at < (hit.missing || hit.approx ? MISS_TTL : FONT_TTL)) {
      if (!hit.google) return hit;
      /* A Google font stands only while the designer has no upload of that
         face (Google may have another font of that name), so a face she adds
         on the Fonts page is used from the next open. Her list is waited for
         only briefly: a slow or down designer site never holds up a font
         already in hand for long, and the list still arrives for later. */
      let names = custom.names;
      const stale = !names || now() - custom.at >= RECHECK;
      if (stale && now() < listSlowUntil) {
        customNames(true);   // in the background; its answer is for later opens
      } else if (stale) {
        let timer = null, late = false;
        names = await Promise.race([customNames(true),
          new Promise((resolve) => { timer = setTimeout(() => { late = true; resolve(custom.names); }, recheckWait); })]);
        clearTimeout(timer);
        if (late) {
          listSlowUntil = now() + SLOW_SKIP;
          console.error(`art fix: the designer font list took over ${recheckWait} ms, so cached Google fonts are sent without it for a minute`);
        }
      }
      if (!names || !exactFace(customMatch(fq.names, names))) return hit;
      google = hit;
      gList = names;
    }
    let list = google ? gList : await customNames(false);
    let own = list ? customMatch(fq.names, list) : null;
    if (list && !exactFace(own)) {
      list = await customNames(true);
      own = list ? customMatch(fq.names, list) : null;
    }
    /* Listed, but its file cannot be sent (gone from the volume): treated as
       not on the Fonts page, so Google is still asked. */
    let ownGone = false;
    const fromDesigner = async (approx) => {
      if (ownGone) return null;
      const r = await studioFetch(`${STUDIO_BASE}/jt-fonts.php?name=${encodeURIComponent(own)}`);
      if (r.status === 404) { ownGone = true; return null; }
      if (!r.ok) throw new Error(`designer font ${own} answered ${r.status}`);
      const buf = await readCapped(r, FONT_MAX);
      const mime = fontMime(buf);
      if (!mime) throw new Error(`designer font ${own} is not a font file`);
      const v = { buf, mime, from: own, approx };
      remember(key, v);
      return v;
    };
    /* The Fonts page holds one file per name. It is the face asked for when
       the text is regular, or when the upload is named after the exact face
       ('Montserrat Bold' for 'Montserrat-Bold'). A bold or italic text that
       only matched the family tries Google for the real face first; failing
       that, the regular file is sent marked approximate, and the page says so. */
    if (exactFace(own)) {
      const v = await fromDesigner(false).catch((err) => {
        if (!google) throw err;
        console.error('art fix: the designer font could not be fetched, the Google one is used:', err.message);
        return null;
      });
      if (v) return v;
      if (google) return google;
    }
    for (const fam of googleFamilies(fq.names)) {
      const r = await fetchOut(googleCssUrl(fam, fq.weight, fq.italic), { headers: { 'User-Agent': 'jtees-server' } });
      if (r.status === 400 || r.status === 404) continue;
      if (!r.ok) throw new Error(`Google Fonts answered ${r.status}`);
      const url = fontUrlFromCss(await r.text());
      if (!url) continue;
      const f = await fetchOut(url, {});
      if (!f.ok) throw new Error(`Google font file answered ${f.status}`);
      const buf = await readCapped(f, FONT_MAX);
      const mime = fontMime(buf);
      if (!mime) continue;
      const v = { buf, mime, from: fam, google: true };
      remember(key, v);
      return v;
    }
    if (own) {
      const v = await fromDesigner(true);
      if (v) return v;
    }
    /* Not on Google, and the designer's list could not be read: it may be
       one of hers, so this is an outage, not a missing font. */
    if (!list) throw new Error('the designer font list could not be read, and Google Fonts has no such font');
    const miss = { missing: true };
    remember(key, miss);
    return miss;
  }

  /* The page's script: served from here, not public/, so the tool stays behind
     the owner's sign-in. */
  app.get('/admin/art-fix.js', requireAdmin, (req, res) => {
    if (!ownerOnly(req, res)) return;
    res.set('Content-Type', 'application/javascript; charset=utf-8');
    res.set('Cache-Control', 'private, max-age=3600');
    res.set('X-Content-Type-Options', 'nosniff');
    res.send(script().body);
  });

  app.get('/admin/art-fix/font', requireAdmin, async (req, res) => {
    if (!ownerOnly(req, res)) return;
    const fq = fontQuery(req.query || {});
    if (!fq) return res.status(400).json({ error: 'bad font' });
    try {
      const f = await resolveFont(fq);
      if (f.missing) return res.status(404).json({ missing: true });
      res.set('Content-Type', f.mime);
      /* Only the designer's own exact face is kept by the browser. A stand-in
         or a Google font is asked for again on the next open, so a face added
         on the Fonts page since is the one used (the server keeps the file). */
      res.set('Cache-Control', f.approx || f.google ? 'private, no-store' : 'private, max-age=3600');
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('X-Font-From', encodeURIComponent(f.from));
      if (f.approx) res.set('X-Font-Approx', '1');
      return res.send(f.buf);
    } catch (err) {
      console.error('art fix font failed:', err.message);
      return res.status(502).json({ error: 'The fonts could not be fetched just now.' });
    }
  });

  /* The SVG's text for the page. Sent as plain text, never as an SVG: on this
     site's address a picture that is really a page could run its own code. */
  app.get('/admin/quote/:code/art/fix/:n/source', requireAdmin, async (req, res) => {
    if (!ownerOnly(req, res)) return;
    const code = codeOf(req), n = parseIndex(req.params.n);
    if (!code) return res.status(404).send('Not found.');
    try {
      const t = await target(code, n);
      if (t.err) return res.status(409).send(t.err);
      const r = await fetchOut(t.file.url, {});
      if (!r.ok) throw new Error(`Cloudinary answered ${r.status}`);
      const buf = await readCapped(r, SOURCE_MAX);
      res.set('Content-Type', 'text/plain; charset=utf-8');
      res.set('Content-Security-Policy', "sandbox; default-src 'none'");
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Cache-Control', 'private, no-store');
      return res.send(buf.toString('utf8'));
    } catch (err) {
      console.error(`art fix source ${code}/${n} failed:`, err.message);
      return res.status(err.code === 'too-big' ? 413 : 502).send(err.code === 'too-big'
        ? 'That SVG is over 10 MB. Ask for a smaller export.' : 'The SVG could not be fetched just now. Try again in a minute.');
    }
  });

  app.get('/admin/quote/:code/art/fix/:n', requireAdmin, async (req, res) => {
    if (!ownerOnly(req, res)) return;
    const code = codeOf(req), n = parseIndex(req.params.n);
    if (!code) return res.redirect('/admin/production');
    try {
      const t = await target(code, n);
      if (t.err) return res.redirect(back(code, false, t.err));
      const cloud = cloudName();
      /* Every print file hers can replace: pictures, and PDF, TIFF, PSD, AI or
         EPS exports of the same art, which would otherwise stay approved with
         the old words. */
      const pics = t.files.map((f, i) => ({ f, i })).filter(({ f }) => isPrintFile(f, cloud, ART));
      const pair = pairFor(t.files, n, cloud, ART);
      /* "Nothing" adds a file; the files named like the SVG go at the same time. */
      const full = t.files.length - alsoFor(t.files, n, -1, cloud, ART).length >= ART.MAX_FILES;
      /* Each picture's print resolution, read from its first bytes, so her
         file can carry the same; unknown (null) when it cannot be read. */
      let reads = 0;   // at most 12 pictures are read; other print files are never read
      const dpis = await Promise.all(pics.map(({ f }) => (!isPictureFile(f, cloud, ART) || ++reads > 12 ? null
        : fetchOut(f.url, { headers: { Range: 'bytes=0-65535' }, timeoutMs: 4000 })
          .then((r) => (r.ok ? readHead(r, 65536) : null)).then(dpiOf).catch(() => null))));
      const cfg = {
        code, n, svgWas: t.file.url, svgName: t.file.name || 'art.svg',
        source: `/admin/quote/${code}/art/fix/${n}/source`, font: '/admin/art-fix/font',
        signature: '/admin/api/art-signature', maxBytes: uploadMax, minLong: MIN_PRINT_LONG,
        /* picture: the browser can open it to read its size. */
        pictures: pics.map(({ f, i }, k) => ({ i, url: f.url, name: f.name || `file ${i + 1}`, dpi: dpis[k], picture: isPictureFile(f, cloud, ART) })),
        /* The job's other final files, so the page can say which stay as they are. */
        files: t.files.map((f, i) => ({ i, name: (f && f.name) || `File ${i + 1}` })).filter((x) => x.i !== n),
        /* The print files named like the SVG: set aside with the one hers replaces. */
        same: sameNamed(t.files, n, cloud, ART),
      };
      const json = JSON.stringify(cfg).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
      const opts = (pair === null ? '<option value="" selected disabled>Choose which file…</option>' : '')
        + pics.map(({ f, i }) => `<option value="${i}"${i === pair ? ' selected' : ''}>${esc(f.name || `File ${i + 1}`)}</option>`).join('');
      const body = `${pageHeader('Fix the words', `Job ${esc(code)} &middot; ${esc(t.file.name || 'SVG')}`,
        `<a class="btn btn-ghost" href="${esc(jobPath(code))}#art">Back to the job</a>`)}
<div class="card" id="artfix">
  <p class="muted" style="margin:0 0 10px">Type the right words in the boxes. The picture changes as you type, in the font the designer used.
    <b>Save and approve</b> puts it on the job in place of the designer's (his stays in the History) and approves your version.
    <b>Save, approve later</b> saves it and leaves the art waiting for you to press <b>Approve final art</b> on the job.</p>
  <div data-af="status" class="muted">Opening the SVG…</div>
  <div data-af="fonts" class="warn" style="display:none"></div>
  <div class="af-grid" style="display:none" data-af="grid">
    <div class="af-pic">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap">
        <b>Preview</b>
        <label class="af-check"><input type="checkbox" data-af="before"> Show the designer's version</label>
      </div>
      <div class="af-stage"><img data-af="after" alt="Your fixed version"><img data-af="orig" alt="The designer's version" style="display:none"></div>
    </div>
    <div class="af-words">
      <b>Words in this design</b>
      <div data-af="lines" class="rows" style="margin-top:6px"></div>
    </div>
  </div>
  <form method="post" action="/admin/quote/${esc(code)}/art/fix/${n}" data-af="form" style="display:none;margin-top:14px">
    <input type="hidden" name="svg_was" value="${esc(t.file.url)}">
    <input type="hidden" name="png_url"><input type="hidden" name="png_name">
    <input type="hidden" name="svg_url"><input type="hidden" name="svg_name">
    <input type="hidden" name="replace"><input type="hidden" name="replace_was"><input type="hidden" name="also_was"><input type="hidden" name="changes"><input type="hidden" name="approve">
    <label style="display:block;margin:0 0 8px">Your print file replaces
      <select data-af="replace">${opts}<option value="-1"${pair < 0 ? ' selected' : ''}${full ? ' disabled' : ''}>${
        full ? `Nothing (not possible: the job has ${ART.MAX_FILES} files, the most it can hold)` : 'Nothing (add it as a new file)'}</option></select></label>
    <div class="muted" data-af="size" style="margin-bottom:8px"></div>
    <div class="muted" data-af="also" style="margin-bottom:8px;display:none"></div>
    <div class="muted" data-af="others" style="margin-bottom:8px;display:none"></div>
    <label data-af="fontok" class="af-check" style="display:none;margin:0 0 10px"><input type="checkbox" data-af="fontokbox">
      The words in the preview are in the right font</label>
    <button type="button" class="btn" data-af="save" disabled>Save and approve</button>
    <button type="button" class="btn btn-ghost" data-af="saveonly" disabled>Save, approve later</button>
    <span class="muted" data-af="saving" style="margin-left:8px"></span>
  </form>
</div>
<style>
  .af-grid{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:16px;margin-top:10px}
  .af-stage{background:repeating-conic-gradient(#e5e7eb 0% 25%,#fff 0% 50%) 50%/20px 20px;border:1px solid #e5e7eb;border-radius:10px;padding:8px;text-align:center}
  .af-stage img{max-width:100%;max-height:70vh;height:auto}
  .af-line{display:block;padding:8px 0;border-bottom:1px solid #f1f5f9}
  .af-line input[type=text]{width:100%;font-size:16px}
  .af-line .af-was{font-size:12px;color:#6b7280}
  #artfix .af-check{display:inline-flex;align-items:center;gap:8px;margin:0;text-transform:none;letter-spacing:0;font-size:14px;font-weight:400;color:#33415c}
  #artfix .af-check input{width:auto;margin:0;padding:0}
  #artfix label[data-af=fontok]{display:flex}
  .af-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:6px}
  #artfix .af-tools label{display:inline-flex;align-items:center;gap:6px;margin:0;text-transform:none;letter-spacing:0;font-size:13px;font-weight:400;color:#33415c}
  #artfix .af-tools select{width:auto;padding:4px 8px;font-size:14px}
  #artfix .af-tools .btn{padding:6px 14px;font-size:13px}
  #artfix [data-af=save],#artfix [data-af=saveonly]{margin:4px 8px 0 0}
  @media (max-width:760px){.af-grid{grid-template-columns:1fr}}
</style>
<script type="application/json" id="artfix-cfg">${json}</script>
<script>${uploadFn}</script>
<script src="/admin/art-fix.js?v=${script().v}"></script>`;
      res.set('Cache-Control', 'private, no-store');
      return res.send(adminPage(`Fix the words · ${code}`, body, 'production'));
    } catch (err) {
      console.error(`art fix page ${code}/${n} failed:`, err.message);
      return res.redirect(back(code, false, 'The fix page could not open. Try again.'));
    }
  });

  /* Why nothing in `changes` can be saved, for her. */
  const noChangesMsg = (raw) => {
    const why = whyNoChanges(raw);
    return why === 'none' ? 'No words were changed, so nothing was saved.'
      : why === 'too-many' ? `More than ${CHANGES_MAX} lines were changed at once, so nothing was saved. Fix up to ${CHANGES_MAX}, save, then open it again for the rest.`
        : 'That did not save. Try again.';
  };
  /* Why the art row no longer takes this fix, or null. The art must still be
     the one she fixed: waiting for her, the same SVG, and the same picture to
     replace. A resubmit or an approval in another tab means her fix is of
     files no longer there. Each refusal says its own reason. */
  function refusalFor(a, { n, replace, svgWas, replaceWas, alsoWas }, cloud) {
    const files = a && Array.isArray(a.files) ? a.files : [];
    if (!a) return 'This job is cancelled or has no final art now, so nothing was saved.';
    const also = isSvgFile(files[n], cloud, ART) ? alsoFor(files, n, replace, cloud, ART) : [];
    if (a.status !== 'submitted' || !isSvgFile(files[n], cloud, ART) || files[n].url !== svgWas
        || (replace >= 0 && !(isPrintFile(files[replace], cloud, ART) && files[replace].url === replaceWas))
        /* The files set aside with it are the ones the page showed her. */
        || !Array.isArray(alsoWas) || JSON.stringify(also.map((i) => files[i].url)) !== JSON.stringify(alsoWas)) {
      return 'The final art changed while you were fixing it, so nothing was saved. Open it again.';
    }
    if (replace < 0 && files.length - also.length >= ART.MAX_FILES) {
      return `The job already has ${ART.MAX_FILES} final files, the most it can hold, so nothing was saved. Choose a file for your print file to replace.`;
    }
    return null;
  }

  app.post('/admin/quote/:code/art/fix/:n', requireAdmin, async (req, res) => {
    if (!ownerOnly(req, res)) return;
    const code = codeOf(req), n = parseIndex(req.params.n);
    if (!code) return res.redirect('/admin/production');
    const b = req.body || {};
    const cloud = cloudName();
    const pngUrl = String(b.png_url || ''), svgUrl = String(b.svg_url || '');
    const replace = String(b.replace) === '-1' ? -1 : parseIndex(b.replace);
    const changes = cleanChanges(b.changes);
    const was = { n, replace, svgWas: String(b.svg_was || ''), replaceWas: String(b.replace_was || ''),
      alsoWas: parseAlsoWas(b.also_was, ART.MAX_FILES) };
    /* check=1: the page asks before it uploads anything whether this save
       would be taken, so a refused save never leaves files stored for
       nothing. Nothing is written; the save itself checks again. */
    if (String(b.check || '') === '1') {
      const no = (status, msg) => res.status(status).json({ ok: false, msg });
      if (n == null || replace == null) return no(400, 'That did not save. Try again.');
      if (!changes) return no(409, noChangesMsg(b.changes));
      try {
        const { rows: [a] } = await pool.query(
          `SELECT a.status, a.files FROM art_requests a JOIN quotes q ON q.code = a.quote_code
            WHERE a.quote_code = $1 AND q.cancelled_at IS NULL`, [code]);
        const msg = refusalFor(a, was, cloud);
        res.set('Cache-Control', 'no-store');
        return msg ? no(409, msg) : res.json({ ok: true });
      } catch (err) {
        console.error(`art fix check ${code}/${n} failed:`, err.message);
        return no(502, 'That did not save. Try again.');
      }
    }
    if (n == null || replace == null || !ART.artUrlOk(pngUrl, cloud) || extOf(pngUrl) !== 'png'
        || !ART.artUrlOk(svgUrl, cloud) || extOf(svgUrl) !== 'svg') {
      return res.redirect(back(code, false, 'The fixed files did not upload, so nothing was saved. Fix the words again.'));
    }
    if (!changes) return res.redirect(back(code, false, noChangesMsg(b.changes)));
    const approveToo = String(b.approve || '') === '1';
    const by = null;
    const at = new Date(now()).toISOString();
    const svgFile = { url: svgUrl, name: ART.cleanName(b.svg_name) || 'art (fixed).svg', by, at, fixed: true };
    const pngFile = { url: pngUrl, name: ART.cleanName(b.png_name) || 'art (fixed).png', by, at, fixed: true };
    let client = null;
    let done = null;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const { rows: [a] } = await client.query(
        `SELECT a.status, a.files, a.events, a.assigned_to FROM art_requests a JOIN quotes q ON q.code = a.quote_code
          WHERE a.quote_code = $1 AND q.cancelled_at IS NULL FOR UPDATE OF a`, [code]);
      const files = a && Array.isArray(a.files) ? a.files : [];
      const refuse = refusalFor(a, was, cloud);
      if (refuse) {
        await client.query('ROLLBACK');
        return res.redirect(back(code, false, refuse));
      }
      const out = applyFix(files, { n, replace, svg: svgFile, png: pngFile, also: alsoFor(files, n, replace, cloud, ART) });
      const ev = [{ at, by, action: 'fix', note: changeNote(changes, ART.NOTE_MAX), set_aside: out.setAside }];
      await client.query(`UPDATE art_requests SET files = $2::jsonb, events = events || $3::jsonb, updated_at = NOW() WHERE quote_code = $1`,
        [code, JSON.stringify(out.files), JSON.stringify(ev)]);
      await client.query('COMMIT');
      done = a;
    } catch (err) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error(`art fix save ${code}/${n} failed:`, err.message);
      return res.redirect(back(code, false, 'That did not save. Try again.'));
    } finally {
      if (client) client.release();
    }
    logActivity(actor(), 'art: fix', { type: 'quote', id: code }, { changes: changes.length });
    /* Saved. Approving is the job's own move, so it does all an approval
       does; if it cannot, the fix stays saved and she is told so. */
    let approved = null;
    if (approveToo) {
      approved = await approve(code).catch((e) => {
        console.error(`art fix approve ${code} failed:`, e.message);
        return { ok: false, msg: 'Approving did not work.' };
      });
    }
    /* The designer who submitted it hears what changed (the bell): it is his
       art, and the next one should not need the same fix. */
    const lastSubmit = [...(done.events || [])].reverse().find((e) => e && e.action === 'submit');
    const designer = lastSubmit && Number.isInteger(lastSubmit.by) ? lastSubmit.by : done.assigned_to;
    if (Number.isInteger(designer)) {
      notifyAdd([{ recipient: `staff:${designer}`, kind: 'design', ref: `${code}:fix:${now()}`,
        title: `June fixed the words${approved && approved.ok ? ' and approved' : ' on'} the final art: ${code}`, link: `/admin/design/${code}#art` }])
        .catch((e) => console.error(`art fix alert ${code} failed:`, e.message));
    }
    if (!approveToo) return res.redirect(back(code, true, 'Your fixed version is on the job. Check it, then press Approve final art.'));
    if (approved.ok) return res.redirect(back(code, true, 'Saved and approved. Your fixed version is the approved final art.'));
    return res.redirect(back(code, false, `Your fixed version is on the job, but it was not approved: ${String(approved.msg || '').slice(0, 70)} Press Approve final art.`));
  });
}

module.exports = {
  registerArtFix, parseIndex, isSvgFile, isPictureFile, isPrintFile, isExportFile, stemOf, pairFor, sameNamed, alsoFor, parseAlsoWas, fixedName, cleanChanges, whyNoChanges, changeNote, applyFix,
  fontQuery, customMatch, googleFamilies, googleCssUrl, fontUrlFromCss, fontMime, extOf, dpiOf, readHead,
};
