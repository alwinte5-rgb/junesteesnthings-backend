'use strict';

/* Kit photos enhanced after payment (owner, 2026-12-13: "yes run enhancer").
 *
 * The kit's photo check tells a customer whose photo is small for their
 * biggest item "We will enhance it automatically before printing". Once the
 * kit's quote is accepted and paid (the moment it becomes the designer's job,
 * server.js autoArtSweep), each photo sent with the kit goes to the
 * designer's own enhancer (lumise-designer jt-upscale-photo.php: the same
 * Real-ESRGAN call, key and rules as designer orders), at the pixels the
 * kit's biggest item asks for (the lead's "Photos need" line, kit.js
 * photoNeed). A photo already big enough is left alone by the designer.
 *
 * Where it is kept, with no new column: on the photo itself,
 * quotes.customer_photos[n].enhance =
 *   { status: 'working', job, at, tries }       sent, answer not in yet
 *   { status: 'done', result, url?, before, after, note, job, at }
 *   { status: 'failed', note, job, at, tries }
 *   { status: 'retry', tries }                  to be sent again
 *   { status: 'skip', why }                     not a kit photo, or cannot be
 * A build the designer never got is sent again once (MAX_TRIES), so a photo
 * costs at most two enhancements. Only the photos the kit itself listed are
 * enhanced; files the customer adds on the quote page later are not.
 */

const crypto = require('node:crypto');

const MAX_TRIES = 2;
const JOB_RE = /^[0-9a-f]{24}$/;
const POLL_AFTER_MS = 60 * 1000;          // a build still working is asked about after this
const GRACE_MS = 6 * 60 * 1000;           // one the designer never heard of is lost after this
const POST_MS = 120 * 1000;
const GIVE_UP_MS = 24 * 60 * 60 * 1000;  // an enhancer that cannot be asked for a day: said, not waited on
const GATEWAY = new Set([502, 503, 504, 520, 521, 522, 523, 524]);

/** The address to fetch a kit photo from: an iPhone HEIC as a JPG
 *  (Cloudinary converts on delivery; the designer reads JPG and PNG), null
 *  for a file kept raw (one too big to be kept as a picture: sharp enough). */
function fetchUrl(url) {
  const u = String(url || '');
  /* Only a photo the enhancer reads; a PDF or vector the customer sent is
     their artwork, not a photo to enlarge (code review). */
  if (!/\/image\/upload\/.+\.(jpe?g|png|webp|heic|heif)$/i.test(u)) return null;
  return u.replace(/\.(heic|heif)$/i, '.jpg');
}

/** The enhanced copy's address, only when it is the photo.png of that job's
 *  own folder on the designer (base: its address). */
function cleanCopy(url, base, job) {
  try {
    const x = new URL(String(url));
    return x.origin === new URL(base).origin && x.pathname.endsWith(`/orders/upscaled/kit/${job}/photo.png`) ? x.href : '';
  } catch { return ''; }
}
const size = (a) => (Array.isArray(a) && a.length === 2 && a.every((n) => Number.isInteger(n) && n > 0 && n < 100000) ? a : null);

/** The designer's answer for one job, as stored on the photo. */
function readAnswer(d, base, job) {
  if (!d || d.ok !== true) return { status: 'unknown' };
  if (d.status === 'done') {
    const result = ['ok', 'upscaled', 'resampled'].includes(d.result) ? d.result : 'ok';
    const url = result === 'ok' ? '' : cleanCopy(d.url, base, job);
    if (result !== 'ok' && !url) return { status: 'failed', note: 'The enhanced copy could not be read.' };
    return { status: 'done', result, ...(url ? { url } : {}), before: size(d.before), after: size(d.after), note: String(d.note || '').slice(0, 300) };
  }
  if (d.status === 'failed') return { status: 'failed', note: (Array.isArray(d.errors) ? d.errors : []).map(String).join('; ').slice(0, 300) || 'It could not be enhanced.' };
  if (d.status === 'working') return { status: 'working' };
  return { status: 'none' };
}

/* How long ago a record was written; one with no readable time counts as old. */
const ageOf = (at, now) => { const t = Date.parse(at || ''); return Number.isFinite(t) ? now - t : Infinity; };

/** What to do with one photo now: 'send' | 'ask' | 'wait' | 'leave'. A photo
 *  already sent is only ever asked about: it is sent again only once the
 *  designer says it never got it (code review: never paid for twice). */
function nextStep(e, now) {
  if (!e || e.status === 'retry') return 'send';
  if (e.status !== 'working') return 'leave';
  return ageOf(e.at, now) < POLL_AFTER_MS ? 'wait' : 'ask';
}

/** Write one photo's enhance record, found by its address; one statement, so
 *  a photo the customer adds meanwhile is kept. */
async function record(pool, code, url, enhance) {
  await pool.query(
    `UPDATE quotes SET customer_photos = (
        SELECT jsonb_agg(CASE WHEN e->>'url' = $2::text THEN jsonb_set(e, '{enhance}', $3::jsonb) ELSE e END ORDER BY i)
          FROM jsonb_array_elements(customer_photos) WITH ORDINALITY x(e, i))
      WHERE code = $1 AND jsonb_typeof(customer_photos) = 'array'`,
    [code, url, JSON.stringify(enhance)]);
}

/** The paid kits with a photo to see to now: their code, photos and words.
 *  A photo sent less than a minute ago is not yet one, so kits waiting on
 *  the designer never crowd out a newly paid one (code review). The times
 *  are toISOString's, which sort as text. */
async function candidates(pool, now, limit = 25) {
  const asked = new Date(now - POLL_AFTER_MS).toISOString();
  const { rows } = await pool.query(
    `SELECT q.code, q.customer_photos, s.description FROM quotes q
       JOIN submissions s ON s.id = q.from_submission_id AND s.source = 'kit'
      WHERE q.cancelled_at IS NULL AND q.accepted_at IS NOT NULL AND COALESCE(q.paid_amount, 0) > 0
        AND q.accepted_at > NOW() - interval '60 days' AND jsonb_typeof(q.customer_photos) = 'array'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(q.customer_photos) e
                     WHERE NOT (e ? 'enhance') OR e->'enhance'->>'status' = 'retry'
                        OR (e->'enhance'->>'status' = 'working' AND COALESCE(e->'enhance'->>'at', '') < $1::text))
      ORDER BY q.accepted_at LIMIT ${Math.max(1, Math.min(50, limit | 0))}`, [asked]);
  return rows;
}

/** One pass over the paid kits: each photo sent, asked about, or set aside.
 *  deps: { pool, studioFetch, base, cloud, photoUrlOk(url, cloud),
 *  leadPhotos(description, cloud), leadNeed(description),
 *  fetchFile(url) -> Buffer, report(err, where), until (ms), now() }.
 *  Returns how many photos it saw to. Never throws for one photo. */
async function sweep(deps) {
  const now = deps.now || Date.now;
  let n = 0;
  for (const q of await candidates(deps.pool, now())) {
    const kit = new Set(deps.leadPhotos(q.description, deps.cloud).map((p) => p.url));
    const need = deps.leadNeed(q.description);
    for (const p of Array.isArray(q.customer_photos) ? q.customer_photos : []) {
      if (deps.until && now() > deps.until) return n;
      if (!p || typeof p.url !== 'string') continue;
      try {
        if (!p.enhance && !kit.has(p.url)) { await record(deps.pool, q.code, p.url, { status: 'skip', why: 'not sent with the kit' }); continue; }
        if (!p.enhance && !need) { await record(deps.pool, q.code, p.url, { status: 'skip', why: 'the kit named no size' }); continue; }
        const step = nextStep(p.enhance, now());
        if (step === 'leave' || step === 'wait') continue;
        n++;
        const tries = (p.enhance && p.enhance.tries) || 0;
        if (step === 'ask') {
          const job = String(p.enhance.job || '');
          let a = { status: 'unknown' };
          if (JOB_RE.test(job)) {
            try {
              const r = await deps.studioFetch(`${deps.base}/jt-upscale-photo.php?job=${job}`, { timeoutMs: 8000 });
              a = r.ok ? readAnswer(await r.json().catch(() => null), deps.base, job) : { status: 'unknown' };
            } catch { a = { status: 'unknown' }; }
          }
          const at = new Date(now()).toISOString();
          if (a.status === 'done') await record(deps.pool, q.code, p.url, { ...a, job, at });
          else if (a.status === 'failed') {
            await record(deps.pool, q.code, p.url, { status: 'failed', note: a.note, job, at, tries });
            deps.report(new Error(`kit photo for ${q.code} not enhanced: ${a.note}`), q.code);
          } else if (a.status === 'none' && ageOf(p.enhance.at, now()) >= GRACE_MS) {
            /* The designer never got it, and its time is up: once more, then a failure. */
            if (tries < MAX_TRIES) await record(deps.pool, q.code, p.url, { status: 'retry', tries });
            else {
              await record(deps.pool, q.code, p.url, { status: 'failed', note: 'The enhancer never finished it.', job, at, tries });
              deps.report(new Error(`kit photo for ${q.code} never enhanced after ${tries} tries`), q.code);
            }
          } else if (a.status === 'unknown' && ageOf(p.enhance.at, now()) >= GIVE_UP_MS) {
            await record(deps.pool, q.code, p.url, { status: 'failed', note: 'The enhancer could not be reached for a day.', job, at, tries });
            deps.report(new Error(`kit photo for ${q.code}: the enhancer could not be reached for a day`), q.code);
          }
          continue;
        }
        /* step === 'send' */
        if (tries >= MAX_TRIES) { await record(deps.pool, q.code, p.url, { status: 'failed', note: 'Tried twice without an answer.', tries }); continue; }
        const from = fetchUrl(p.url);
        if (!from) {
          await record(deps.pool, q.code, p.url, { status: 'skip', why: /\/raw\/upload\//.test(p.url) ? 'a very large file, kept as it was sent' : 'not a photo the enhancer reads' });
          continue;
        }
        if (!deps.photoUrlOk(from, deps.cloud)) { await record(deps.pool, q.code, p.url, { status: 'skip', why: 'not one of our photo files' }); continue; }
        const job = crypto.randomBytes(12).toString('hex');
        const at = new Date(now()).toISOString();
        await record(deps.pool, q.code, p.url, { status: 'working', job, at, tries: tries + 1 });
        let a;
        try {
          const buf = await deps.fetchFile(from);
          const fd = new FormData();
          fd.append('photo', new Blob([buf]), 'photo');
          fd.append('need_w', String(need.px[0]));
          fd.append('need_h', String(need.px[1]));
          const r = await deps.studioFetch(`${deps.base}/jt-upscale-photo.php?job=${job}`, { method: 'POST', body: fd, timeoutMs: POST_MS });
          a = r.ok ? readAnswer(await r.json().catch(() => null), deps.base, job)
            : GATEWAY.has(r.status) ? { status: 'working' }
              : { status: 'failed', note: `The enhancer refused it (${r.status}).` };
        } catch (err) {
          a = err && err.name === 'TimeoutError' ? { status: 'working' } : { status: 'failed', note: 'The photo could not be sent to the enhancer.' };
          if (a.status === 'failed') deps.report(err, q.code);
        }
        if (a.status === 'done') await record(deps.pool, q.code, p.url, { ...a, job, at });
        else if (a.status === 'failed') {
          await record(deps.pool, q.code, p.url, { status: 'failed', note: a.note, job, at, tries: tries + 1 });
          deps.report(new Error(`kit photo for ${q.code} not enhanced: ${a.note}`), q.code);
        }
        /* working / unknown: left 'working'; asked about on a later pass. */
      } catch (err) {
        deps.report(err, q.code);
      }
    }
  }
  return n;
}

/** How a photo's enhance record reads on the job page, or '' for none: text
 *  and, when a copy was made, its address. */
function describe(e) {
  if (!e || typeof e !== 'object') return null;
  const px = (a) => (size(a) ? `${a[0]} x ${a[1]} px` : '');
  if (e.status === 'done' && e.result === 'ok') return { text: `Sharp enough for the biggest item${px(e.before) ? ` (${px(e.before)})` : ''}.` };
  if (e.status === 'done') return { text: `Enhanced${px(e.before) && px(e.after) ? `: ${px(e.before)} to ${px(e.after)}` : ''}. ${e.note || ''}`.trim(), url: e.url || '' };
  if (e.status === 'working' || e.status === 'retry') return { text: 'Being enhanced.' };
  if (e.status === 'failed') return { text: `Not enhanced: ${e.note || 'it could not be done'}.`, failed: true };
  return null;
}

/** The owner's "Enhance again" on a photo that failed: sent again on the next
 *  pass, with its tries counted afresh. True when that photo was a failed one. */
async function again(pool, code, url) {
  const { rowCount } = await pool.query(
    `UPDATE quotes SET customer_photos = (
        SELECT jsonb_agg(CASE WHEN e->>'url' = $2::text THEN jsonb_set(e, '{enhance}', '{"status":"retry","tries":0}'::jsonb) ELSE e END ORDER BY i)
          FROM jsonb_array_elements(customer_photos) WITH ORDINALITY x(e, i))
      WHERE code = $1 AND jsonb_typeof(customer_photos) = 'array'
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(customer_photos) e WHERE e->>'url' = $2::text AND e->'enhance'->>'status' = 'failed')`,
    [code, url]);
  return rowCount > 0;
}

module.exports = { MAX_TRIES, JOB_RE, POLL_AFTER_MS, GRACE_MS, GIVE_UP_MS, GATEWAY, again, fetchUrl, cleanCopy, readAnswer, nextStep, record, candidates, sweep, describe };
