'use strict';

/* Cut files from orders (occasion toolkit, step 7).
 *
 * Owner, 2026-12-12: cut files start WHEN FINAL ART IS APPROVED, and Ely
 * tags each final file with the item it is for: a pick-list of the job's cut
 * items (or Not cut) and how many of it, split evenly when left blank. On
 * Approve final art, each item's tagged files go to the designer's cut sheet
 * maker (lumise-designer jt-cutsheet.php, asked as JSON with the X-JT-Key
 * header: POST ?job=<24 hex> builds, GET ?job= says how it went), and the
 * job's Artwork card shows the print, cut and combined PDFs to order with.
 *
 *   big head cutouts  board mode, each head at the height in its price
 *                     list's name ("Big Head Cutout — 18in, ..."), stray
 *                     hair left outside the cut
 *   die-cut stickers  vinyl mode with the white border; each sticker fitted
 *                     inside its piece (party-favors.js print_in) by its long
 *                     side. The favors cut from a cut file are the library
 *                     ones printed on contour-cut vinyl (material vinyl_cut).
 *
 * Only a PNG or WebP can be cut: the maker traces a transparent picture.
 *
 * Where it is kept, with no new table: the tag on the file itself
 * (art_requests.files[n].cut = { line, qty }), and each build as an event
 * (art_requests.events: { action: 'cut', line, job }), the newest one for a
 * line since the last approval being the one shown. The PDFs stay on the
 * designer, in a folder named by the job's random id.
 */

const crypto = require('node:crypto');
const PF = require('./party-favors');

const BIG_HEAD = /^Big Head Cutout — (\d{1,2})in, (?:(\d{1,3})-pack|singles)/i;
const CUT_EXT = /\.(png|webp)$/i;
const MAX_QTY = 200;          // the maker's own limit for one picture
const MAX_FILES = 30;         // the maker's JT_CUTSHEET_MAX_FILES
const JOB_RE = /^[0-9a-f]{24}$/;
const BUILD_MS = 300 * 1000;  // the maker's own budget is under this
/* How long a build the maker has not heard of may still be on its way: one
   build's time, and a minute (a gateway gives up long before the maker). */
const GRACE_MS = BUILD_MS + 60 * 1000;
/* The answers that mean "the gateway gave up waiting", not "the maker said
   no": Cloudflare's 52x and a proxy's 502-504. The maker carries on. */
const GATEWAY = new Set([502, 503, 504, 520, 521, 522, 523, 524]);

/* Favors cut to shape from a cut file: their price-list name -> the favor. */
const FAVOR_CUTS = new Map(Object.values(PF.FAVORS)
  .filter((f) => f.library && PF.LIBRARY[f.library] && (PF.LIBRARY[f.library][2] || []).some((p) => p[0] === 'vinyl_cut'))
  .map((f) => [f.method.toLowerCase(), f]));

/** What one line needs cut, from its decoration names; null when nothing. */
function cutOf(titles, qty) {
  for (const t of titles || []) {
    const s = String(t || '');
    const b = BIG_HEAD.exec(s);
    if (b) return { kind: 'bighead', size: Number(b[1]), pieces: qty * (b[2] ? Number(b[2]) : 1), what: `${b[1]} in big heads` };
    const f = FAVOR_CUTS.get(s.toLowerCase());
    if (f) return { kind: 'sticker', box: f.print_in.slice(0, 2), pieces: qty * f.pieces, what: PF.LIBRARY[f.library][0] };
  }
  return null;
}

/** The job's lines that need cut files: [{ line, kind, label, pieces, size | box }].
 *  items are the accepted quote's lines (the optional ones not taken are
 *  gone by then); titlesOf(item) gives its decoration names. */
function cutItems(items, titlesOf) {
  const out = [];
  (Array.isArray(items) ? items : []).forEach((it, line) => {
    const qty = it ? parseInt(it.qty, 10) || 0 : 0;
    if (!it || it.optional || qty < 1) return;
    const c = cutOf(titlesOf(it), qty);
    /* key: what the line is, so a mark made for it never moves to another
       line if the quote's lines change places. */
    if (c) out.push({ line, ...c, key: c.kind === 'bighead' ? `bighead:${c.size}` : `sticker:${c.box.join('x')}`, label: `${c.what} (${c.pieces})` });
  });
  /* Two lines of the same thing and count are told apart by their place. */
  const twice = new Set(out.filter((c) => out.filter((x) => x.label === c.label).length > 1));
  for (const c of twice) c.label += `, item ${c.line + 1}`;
  return out;
}

/** May this final file be cut? A PNG or WebP. */
const cuttable = (f) => !!f && typeof f.url === 'string' && CUT_EXT.test(f.url);

/** A tag from the form: { line, key, qty } for one of the job's cut items,
 *  null for Not cut, or { error }. */
function cleanTag(body, items) {
  const raw = String((body && body.line) || '');
  if (raw === '') return { tag: null };
  const line = /^\d{1,3}$/.test(raw) ? Number(raw) : -1;
  const item = items.find((c) => c.line === line);
  if (!item) return { error: 'Pick one of the items to cut.' };
  const q = String((body && body.qty) || '').trim();
  if (q === '') return { tag: { line, key: item.key, qty: null } };
  const qty = /^\d{1,3}$/.test(q) ? Number(q) : 0;
  if (qty < 1 || qty > MAX_QTY) return { error: `How many: 1 to ${MAX_QTY}, or leave it blank to share them out evenly.` };
  return { tag: { line, key: item.key, qty } };
}

/** Each cut item's files and how many of each: [{ item, files: [{ n, url,
 *  name, qty }], short }]. A file with no count shares what the counted ones
 *  leave, evenly (the first ones take any remainder), never fewer than one.
 *  short: pieces the counts leave uncovered (negative: more than ordered). */
function plan(items, files) {
  return items.map((item) => {
    const mine = (Array.isArray(files) ? files : []).map((f, n) => ({ f, n }))
      .filter(({ f }) => cuttable(f) && f.cut && f.cut.line === item.line && f.cut.key === item.key);
    const fixed = mine.filter(({ f }) => Number.isInteger(f.cut.qty)).reduce((s, { f }) => s + f.cut.qty, 0);
    const open = mine.filter(({ f }) => !Number.isInteger(f.cut.qty));
    const left = Math.max(0, item.pieces - fixed);
    const each = open.length ? Math.floor(left / open.length) : 0, extra = open.length ? left % open.length : 0;
    let k = 0;
    const list = mine.map(({ f, n }) => {
      const qty = Number.isInteger(f.cut.qty) ? f.cut.qty : Math.min(MAX_QTY, Math.max(1, each + (k++ < extra ? 1 : 0)));
      return { n, url: f.url, name: f.name || `file ${n + 1}`, qty };
    });
    return { item, files: list, short: item.pieces - list.reduce((s, x) => s + x.qty, 0), tooMany: list.length > MAX_FILES };
  });
}

/** A picture's pixel size from its first bytes: PNG, or WebP (VP8, VP8L,
 *  VP8X); null when it is neither. */
function imageSize(buf) {
  if (!buf || buf.length < 30) return null;
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.toString('latin1', 12, 16) === 'IHDR') {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), type: 'png' };
  }
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buf.toString('latin1', 12, 16);
    if (chunk === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3), type: 'webp' };
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff), type: 'webp' };
    }
    if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff, type: 'webp' };
  }
  return null;
}

/** How the maker sizes one picture: { by: 'h' | 'w', size } in inches. A big
 *  head by its height; a sticker inside its piece, by whichever side meets
 *  the piece's edge first. */
function sizeFor(item, px) {
  if (item.kind === 'bighead') return { by: 'h', size: item.size };
  const [bw, bh] = item.box;
  return px.w / px.h >= bw / bh ? { by: 'w', size: bw } : { by: 'h', size: bh };
}

/** The maker's form for one item: FormData with art[], h[], qty[], by[] and
 *  the mode, or { error } naming the file that cannot be cut. got: the
 *  files' bytes, in plan order. */
function makerForm(p, got) {
  const fd = new FormData();
  fd.append('mode', p.item.kind === 'sticker' ? 'vinyl' : 'board');
  if (p.item.kind === 'sticker') fd.append('border', '1'); else fd.append('bighead', '1');
  for (let i = 0; i < p.files.length; i++) {
    const f = p.files[i], buf = got[i], px = imageSize(buf);
    if (!px || !px.w || !px.h) return { error: `${f.name} is not a PNG or WebP picture.` };
    const s = sizeFor(p.item, px);
    fd.append('art[]', new Blob([buf], { type: px.type === 'png' ? 'image/png' : 'image/webp' }), f.name.replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || `file-${i + 1}.${px.type}`);
    fd.append('h[]', String(s.size));
    fd.append('qty[]', String(f.qty));
    fd.append('by[]', s.by);
  }
  return { form: fd };
}

/** The newest build for each line since the last approval: { [line]: { job, at } }. */
function latestJobs(events) {
  const list = Array.isArray(events) ? events : [];
  let from = 0;
  for (let i = list.length - 1; i >= 0; i--) if (list[i] && list[i].action === 'approve') { from = i; break; }
  const out = {};
  for (const e of list.slice(from)) {
    if (e && e.action === 'cut' && Number.isInteger(e.line) && JOB_RE.test(String(e.job || ''))) out[e.line] = { job: e.job, at: e.at };
  }
  return out;
}

/* Builds this server has recorded and not finished: 'queued' (waiting for
   the one before it) or 'sending'. Gone on a restart, so a build lost that
   way reads as lost once its time is up (stateOf). */
const pending = new Map();

/** Where a build stands, from what the maker says (jobStatus) and what this
 *  server knows: 'queued' | 'sending' | 'working' | 'done' | 'failed' |
 *  'lost' (the maker never got it, and its time is up) | 'unknown' (the
 *  maker could not be asked). */
function stateOf(job, at, s, now = Date.now()) {
  if (s && (s.status === 'done' || s.status === 'failed')) return s.status;
  if (pending.has(job)) return pending.get(job);
  if (s && s.status === 'working') return 'working';
  if (s && s.status === 'none') {
    const age = now - Date.parse(at || '');
    return age >= 0 && age < GRACE_MS ? 'working' : 'lost';
  }
  return 'unknown';
}
/** Is a build for this line under way, so another must not start? */
const busy = (state) => ['queued', 'sending', 'working'].includes(state);

/** A sheet's links, only when each is a PDF in that job's own folder on the
 *  designer (base: its address, scheme and host and port alike). Anything
 *  else is dropped. */
function cleanSheets(sheets, base, job) {
  let origin;
  try { origin = new URL(base).origin; } catch { return []; }
  const ok = (u) => {
    try {
      const x = new URL(String(u));
      return x.origin === origin && x.pathname.includes(`/orders/cutsheets/${job}/`) && /\.pdf$/i.test(x.pathname) ? x.href : '';
    } catch { return ''; }
  };
  return (Array.isArray(sheets) ? sheets : []).slice(0, 50).map((s) => ({
    print: ok(s && s.print), cut: ok(s && s.cut), combined: ok(s && s.combined),
    count: Number(s && s.count) || 0, w: Number(s && s.w) || 0, h: Number(s && s.h) || 0, sqft: Number(s && s.sqft) || 0,
  })).filter((s) => s.print && s.cut && s.combined);
}

/** What the designer says about one build: { status: 'done', sheets, vinyl }
 *  | { status: 'failed', errors } | { status: 'working' } | { status: 'none' }
 *  | { status: 'unknown' } (it could not be asked). Finished answers are kept,
 *  so a job page asks once. */
const seen = new Map();
function remember(job, out) {
  if (seen.size >= 500) seen.delete(seen.keys().next().value);
  seen.set(job, out);
}
/* An answer that will change ('working', 'none', 'unknown') is kept briefly,
   so a slow or down maker holds up a job page once every 15 s, not on
   every view. */
const brief = new Map();
const BRIEF_MS = 15 * 1000;
async function jobStatus(deps, job) {
  if (!JOB_RE.test(job)) return { status: 'none' };
  if (seen.has(job)) return seen.get(job);
  const b = brief.get(job);
  if (b && Date.now() - b.at < BRIEF_MS) return b.out;
  let out;
  try {
    const r = await deps.studioFetch(`${deps.base}/jt-cutsheet.php?job=${job}`, { timeoutMs: 4000 });
    out = r.ok ? readResult(await r.json(), deps.base, job) : { status: 'unknown' };
  } catch { out = { status: 'unknown' }; }
  if (out.status === 'done' || out.status === 'failed') { remember(job, out); brief.delete(job); }
  else {
    if (brief.size >= 500) brief.delete(brief.keys().next().value);
    brief.set(job, { at: Date.now(), out });
  }
  return out;
}

function readResult(d, base, job) {
  if (!d || d.ok !== true) return { status: 'unknown' };
  if (d.status === 'done') return { status: 'done', sheets: cleanSheets(d.sheets, base, job), vinyl: !!d.vinyl,
    skipped: (Array.isArray(d.skipped) ? d.skipped : []).slice(0, 30).map((x) => (Array.isArray(x) ? `${x[0]} (${x[1]})` : String(x)).slice(0, 200)) };
  if (d.status === 'failed') return { status: 'failed', errors: (Array.isArray(d.errors) ? d.errors : []).slice(0, 30).map((x) => String(x).slice(0, 200)) };
  if (d.status === 'working') return { status: 'working' };
  return { status: 'none' };
}

/** Record a build for one planned item on the art row (an event the page
 *  reads, so it shows "being made" at once) and return its job id.
 *  deps: { pool, actorId, auto (made on approval, not by a press) } */
async function begin(deps, code, p) {
  const job = crypto.randomBytes(12).toString('hex');
  const ev = JSON.stringify([{ at: new Date().toISOString(), by: deps.actorId == null ? null : deps.actorId, action: 'cut',
    line: p.item.line, job, note: `${p.item.label}: ${p.files.length} file${p.files.length === 1 ? '' : 's'}`, system: !!deps.auto }]);
  await deps.pool.query(`UPDATE art_requests SET events = events || $2::jsonb, updated_at = NOW() WHERE quote_code = $1`, [code, ev]);
  pending.set(job, 'queued');
  brief.delete(job);
  return job;
}

/** Fetch each file and post them to the maker as that job. Resolves to the
 *  maker's answer (readResult), never throws; a failure is reported.
 *  deps: { studioFetch, base, fetchFile(url) -> Buffer, report(err, where) } */
async function run(deps, code, p, job) {
  let out;
  pending.set(job, 'sending');
  try {
    const got = [];
    for (const f of p.files) got.push(await deps.fetchFile(f.url));
    const mf = makerForm(p, got);
    if (mf.error) out = { status: 'failed', errors: [mf.error] };
    else {
      const r = await deps.studioFetch(`${deps.base}/jt-cutsheet.php?job=${job}`, { method: 'POST', body: mf.form, timeoutMs: BUILD_MS });
      out = r.ok ? readResult(await r.json().catch(() => null), deps.base, job)
        /* A gateway gave up waiting: the maker carries on without us (it
           ignores the caller leaving); the page asks it how it went. */
        : GATEWAY.has(r.status) ? { status: 'unknown' }
          : { status: 'failed', errors: [r.status >= 500 ? `The cut sheet maker failed (${r.status}). Try again; if it fails again, the files may need checking.`
            : `The cut sheet maker refused it (${r.status}).`] };
    }
  } catch (err) {
    out = err && err.name === 'TimeoutError' ? { status: 'unknown' }
      : { status: 'failed', errors: ['The files could not be sent to the cut sheet maker. Try again.'] };
  }
  if (out.status === 'failed') {
    deps.report(new Error(`cut files for ${code} line ${p.item.line} failed: ${(out.errors || []).join('; ')}`.slice(0, 500)), code);
  }
  pending.delete(job);
  if (out.status === 'done' || out.status === 'failed') remember(job, out);
  return { job, ...out };
}

module.exports = { MAX_QTY, MAX_FILES, JOB_RE, BIG_HEAD, FAVOR_CUTS, cutOf, cutItems, cuttable, cleanTag, plan, imageSize, sizeFor,
  makerForm, latestJobs, stateOf, busy, GRACE_MS, cleanSheets, readResult, jobStatus, begin, run };
