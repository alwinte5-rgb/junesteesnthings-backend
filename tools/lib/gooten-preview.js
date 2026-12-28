'use strict';

/* SEE IT IN PLACE (owner, 2026-12-12: a "See it in place" button in the
 * designer for Gooten products; "There is no fee for the preview").
 *
 * Gooten's Pro Preview service draws a customer's art onto a photo of the
 * product. Its live host is previews.gooten.com (the documented
 * previews.www.gooten.com does not resolve, checked 2026-12-12). It lists
 * about 2,000 photo templates; each names the Gooten SKU it shows and one or
 * more areas, and each area is one print layer of that SKU's product
 * template: area.layerId is the Id of the Image layer in GET
 * producttemplates (checked live 2026-12-12 on a pillow, a folded card, two
 * mugs, the fleece blanket and an all-over-print hoodie). The designer's
 * sides are that template's spaces in Gooten's order (gooten-designer.js
 * sidesOf: front, back, side3...), so an area's layer says which side's art
 * goes on it.
 *
 * Gooten fetches the art from an address, so each area's picture is put on
 * Cloudinary for the call and removed right after it. A smaller picture of
 * the area's shape is scaled up to fill the area (seen live 2026-12-12: a
 * 1575 x 1875 picture on the 7875 x 9375 blanket area), so the designer sends
 * the area's shape at most MAX_ART_PX on its long side, never Gooten's full
 * print size.
 *
 * Gooten answers with a picture address that holds the shop's recipe id, so
 * the picture is fetched here and handed back as bytes: the address never
 * reaches a customer, and the keys never leave this file's calls.
 */

const crypto = require('crypto');
const G = require('./gooten');

const PREVIEW_BASE = 'https://previews.gooten.com/api/v/2/';
/* Photos offered per size and colour, and areas one photo may have (an
   all-over-print hoodie has 8). */
const MAX_VIEWS = 6;
const MAX_AREAS = 10;
/* The art for one area: its long side, and its size once decoded. */
const MAX_ART_PX = 1600;
const MIN_ART_PX = 64;
const MAX_ART_BYTES = 6 * 1024 * 1024;
/* Gooten's finished photo (seen: 1024 x 1024 PNG, about 0.2-1.3 MB). */
const MAX_PICTURE_BYTES = 15 * 1024 * 1024;
const LIST_TTL_MS = 12 * 3600e3;
const FAIL_TTL_MS = 60e3;
/* Art left on Cloudinary when its removal failed is swept up at most this
   often, once it is this old (a photo takes under 4 minutes end to end). */
const SWEEP_EVERY_MS = 3600e3;
const SWEEP_AGE_MS = 15 * 60e3;
const TMP_TAG = 'gooten-preview-tmp';
/* Gooten's ids, whole or not at all: a cut id would name another layer. */
const ID_MAX = 60;
const MAX_CACHED_SKUS = 500;
const MAX_IN_FLIGHT = 4;
const DAILY_DEFAULT = 300;
/* Gooten's picture hosts: seen gtn-imgmanip-v2-cdn.azureedge.net; its docs
   show gtnimgmanipcdn.azureedge.net. Nothing else is fetched. */
const PICTURE_HOST = /^gtn[a-z0-9-]*\.azureedge\.net$/i;
const TMP_FOLDER = 'jtees/gooten-preview-tmp';

class PreviewError extends Error {
  /** status: the HTTP status to answer with; the message is for a customer. */
  constructor(message, status) { super(message); this.name = 'PreviewError'; this.status = status; }
}
const UNAVAILABLE = 'The photo preview is not available right now. Please try again in a few minutes.';
const CHANGED = 'The photos for this item have just changed. Please reload the page and try again.';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const id = (v) => (typeof v === 'string' && v.trim() && v.trim().length <= ID_MAX ? v.trim() : '');
const posInt = (v) => (Number.isInteger(v) && v > 0 ? v : null);

/** Gooten's template list, read defensively: [{ name, style, angle,
 *  areas: [{ sku, w, h, layerId, spaceId }] }]; null when unreadable. */
function templateList(json) {
  if (!isObj(json) || !Array.isArray(json.templates)) return null;
  return json.templates.filter(isObj).map((t) => ({
    name: str(t.name, 200), style: str(t.style, 60), angle: str(t.angle, 60),
    areas: (Array.isArray(t.areas) ? t.areas : []).filter(isObj).map((a) => ({
      sku: str(a.sku, 120), w: posInt(a.width), h: posInt(a.height), layerId: id(a.layerId), spaceId: id(a.spaceId),
    })),
  })).filter((t) => t.name && t.areas.length);
}

/** Which side each print layer is on: Map(layerId -> side index), read from
 *  the option the designer was built from (sidesOf: the default, else the
 *  first). `options` is gooten.js templateOptions(). */
function printLayers(options) {
  const o = (options || []).find((x) => x.isDefault) || (options || [])[0];
  const out = new Map();
  if (!o) return out;
  o.spaces.forEach((sp, i) => sp.layers.forEach((l) => {
    if (/image/i.test(l.type) && l.print && l.id && !out.has(l.id)) out.set(l.id, i);
  }));
  return out;
}

/** "Center-Back" -> "Center back"; "FrontFlat" -> "Front flat". */
function words(s) {
  const w = String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim().toLowerCase();
  return w ? w[0].toUpperCase() + w.slice(1) : '';
}
/* The photo a customer sees first: the front of the product, the back last. */
const rank = (angle) => (/^(center|front|flat|frontflat|context|portraitfront|frontlandscape)$/i.test(angle) ? 0 : /back/i.test(angle) ? 2 : 1);

/** The photos Gooten can make of one SKU: [{ name, label, areas: [{ side,
 *  w, h, layerId, spaceId }] }], front first, at most MAX_VIEWS. A template is
 *  used only when it shows this SKU alone, every area has a size, and every
 *  area's layer is a print layer of this SKU (`layers`, printLayers()). */
function viewsFor(sku, templates, layers) {
  const out = [];
  for (const t of templates || []) {
    if (t.areas.length > MAX_AREAS || !t.areas.every((a) => a.sku === sku)) continue;
    const areas = t.areas.map((a) => (a.w && a.h && a.layerId && a.spaceId && layers.has(a.layerId)
      ? { side: layers.get(a.layerId), w: a.w, h: a.h, layerId: a.layerId, spaceId: a.spaceId } : null));
    if (!areas.every(Boolean)) continue;
    out.push({ name: t.name, angle: t.angle, style: t.style, areas });
  }
  out.sort((a, b) => rank(a.angle) - rank(b.angle));
  const seen = new Map();
  for (const v of out) { const k = words(v.angle) || 'View'; seen.set(k, (seen.get(k) || 0) + 1); }
  return out.slice(0, MAX_VIEWS).map((v) => {
    const k = words(v.angle) || 'View';
    /* Two photos from the same side (a plain and a "luxe" studio) are told apart by their style. */
    const label = seen.get(k) > 1 && v.style ? `${k}, ${(words(v.style.replace(/^studio-?/i, '')) || 'studio').toLowerCase()}` : k;
    /* 60 characters, as the designer keeps it (jt-gooten-preview.php). */
    return { name: v.name, label: label.slice(0, 60).trim(), areas: v.areas };
  });
}

/** What the designer is told: the photos, and for each area the side and the
 *  shape its art is drawn at. Template names and layer ids stay here. */
function publicViews(views) {
  return views.map((v) => ({ label: v.label, areas: v.areas.map((a) => ({ side: a.side, w: a.w, h: a.h })) }));
}

/** A PNG's width and height from its header, or null when it is not a PNG. */
function pngSize(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a || buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** One area's art, checked: a PNG data address of the area's shape, no larger
 *  than MAX_ART_PX on its long side or MAX_ART_BYTES decoded. The data
 *  address itself, or a PreviewError. */
function checkArt(v, area) {
  const bad = new PreviewError('Your design could not be read. Please try again.', 400);
  const pre = 'data:image/png;base64,';
  if (typeof v !== 'string' || !v.startsWith(pre) || v.length > pre.length + Math.ceil(MAX_ART_BYTES / 3) * 4) {
    if (typeof v === 'string' && v.startsWith(pre)) throw new PreviewError('Your design is too large to preview.', 413);
    throw bad;
  }
  const b64 = v.slice(pre.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw bad;
  const size = pngSize(Buffer.from(b64.slice(0, 64), 'base64'));
  if (!size || size.w < MIN_ART_PX || size.h < MIN_ART_PX || Math.max(size.w, size.h) > MAX_ART_PX) throw bad;
  /* The area's shape: an off-shape picture would be stretched onto it. */
  if (Math.abs(size.w / size.h - area.w / area.h) / (area.w / area.h) > 0.02) throw bad;
  return v;
}

/** GOOTEN_PREVIEW_DAILY: a whole number of photos a day, 0 = previews off;
 *  unset = DAILY_DEFAULT; anything else = DAILY_DEFAULT, said in the log. */
function dailyCap(v) {
  if (v == null || String(v).trim() === '') return DAILY_DEFAULT;
  const n = Number(String(v).trim());
  if (Number.isInteger(n) && n >= 0) return n;
  console.error(`gooten preview: GOOTEN_PREVIEW_DAILY is not a whole number; using ${DAILY_DEFAULT}`);
  return DAILY_DEFAULT;
}

const chicagoDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(t));

/** The preview service. `gooten` is a gooten.js client (its templates() call);
 *  `cloudinary` the configured v2 SDK; `fetcher` reaches Gooten's preview
 *  host and its picture host. All injected, so tests use fakes. */
function previewService({ env = process.env, fetcher = fetch, gooten = null, cloudinary = null, cloudReady = false,
  now = Date.now, daily = dailyCap(env.GOOTEN_PREVIEW_DAILY) } = {}) {
  const client = gooten || G.client({ env });
  const { recipe, billing } = G.keys(env);
  const configured = !!(recipe && billing);
  /* Gooten's own words may repeat what it was sent; nothing with a key is logged. */
  const scrub = (s) => [recipe, billing, encodeURIComponent(billing)].filter(Boolean)
    .reduce((t, k) => t.split(k).join('[key]'), String(s)).slice(0, 300);
  const q = () => `recipeId=${encodeURIComponent(recipe)}&partnerBillingKey=${encodeURIComponent(billing)}`;

  let list = null; let listAt = 0; let listFailAt = -Infinity; let listing = null;
  async function allTemplates() {
    if (list && now() - listAt < LIST_TTL_MS) return list;
    if (listing) return listing;
    /* A read that just failed is not tried again at once, even with an old
       list in hand: Gooten's host hanging would hold every ask for a minute. */
    if (now() - listFailAt < FAIL_TTL_MS) {
      if (list) return list;
      throw new PreviewError(UNAVAILABLE, 503);
    }
    const p = (async () => {
      try {
        const r = await fetcher(`${PREVIEW_BASE}templates?${q()}`, { redirect: 'error', signal: AbortSignal.timeout(60000), headers: { Accept: 'application/json' } });
        const got = r.ok ? templateList(await r.json().catch(() => null)) : null;
        if (!got) throw new Error(`template list answered ${r.status}`);
        list = got; listAt = now();
        return list;
      } catch (e) {
        listFailAt = now();
        console.error('gooten preview: templates:', scrub(e && e.message));
        /* Yesterday's list beats none: Gooten adds photos, it rarely takes them away. */
        if (list) return list;
        throw new PreviewError(UNAVAILABLE, 503);
      }
    })();
    /* Cleared once settled, from outside: a fetcher that throws at once
       would settle the read before it was stored, and leave it stored. */
    listing = p;
    const clear = () => { if (listing === p) listing = null; };
    p.then(clear, clear);
    return p;
  }

  const layerCache = new Map();   // sku -> { at, layers } or { at, fail: true }
  async function layersFor(sku) {
    const c = layerCache.get(sku);
    if (c && now() - c.at < (c.fail ? FAIL_TTL_MS : LIST_TTL_MS)) {
      if (c.fail) throw new PreviewError(UNAVAILABLE, 503);
      return c.layers;
    }
    if (layerCache.size >= MAX_CACHED_SKUS) layerCache.clear();
    try {
      /* An answer without options is unreadable, not "no print layers": it is
         a failure, held a minute, never 12 hours of no photos. */
      const opts = G.templateOptions(await client.templates(sku));
      if (!opts) throw new Error('product template unreadable');
      const layers = printLayers(opts);
      layerCache.set(sku, { at: now(), layers });
      return layers;
    } catch (e) {
      layerCache.set(sku, { at: now(), fail: true });
      console.error('gooten preview: product template', sku, scrub(e && e.message));
      throw new PreviewError(UNAVAILABLE, 503);
    }
  }

  /** The photos one SKU can have (viewsFor), [] when Gooten has none. */
  async function plan(sku) {
    if (typeof sku !== 'string' || !G.SKU_RE.test(sku)) throw new PreviewError('That item cannot be previewed.', 400);
    if (!configured) throw new PreviewError(UNAVAILABLE, 503);
    /* GOOTEN_PREVIEW_DAILY=0: previews are off, so no button is offered. */
    if (daily === 0) return [];
    const templates = await allTemplates();
    /* The product template is read only for a SKU that has a photo. */
    if (!templates.some((t) => t.areas.some((a) => a.sku === sku))) return [];
    return viewsFor(sku, templates, await layersFor(sku));
  }

  /* Art whose removal failed: swept by its tag at most hourly, once old
     enough that no photo still being made can be using it. */
  let sweptAt = -Infinity;
  async function sweep() {
    if (now() - sweptAt < SWEEP_EVERY_MS || !cloudinary || !cloudinary.api) return;
    sweptAt = now();
    try {
      const r = await cloudinary.api.resources_by_tag(TMP_TAG, { resource_type: 'image', max_results: 100 });
      const old = (r && Array.isArray(r.resources) ? r.resources : [])
        .filter((x) => x && x.public_id && Date.parse(x.created_at) < now() - SWEEP_AGE_MS).map((x) => String(x.public_id));
      if (old.length) await cloudinary.api.delete_resources(old, { resource_type: 'image', type: 'upload', invalidate: true });
    } catch (e) { console.error('gooten preview: sweep', scrub(e && e.message)); }
  }

  let inFlight = 0; let day = ''; let made = 0;
  /** One photo: the SKU, which of plan()'s photos, and one PNG data address
   *  per area in plan()'s order. `label`, when given, is the photo's label as
   *  the asker's list has it: a list that has changed since (Gooten added or
   *  took away a photo) is refused rather than making another photo.
   *  -> { type, data (base64), label }. */
  async function make({ sku, view, images, label } = {}) {
    if (!configured || !cloudReady || !cloudinary) throw new PreviewError(UNAVAILABLE, 503);
    if (!Number.isInteger(view) || view < 0 || view >= MAX_VIEWS) throw new PreviewError('That photo is not available for this item.', 400);
    if (!Array.isArray(images) || !images.length || images.length > MAX_AREAS) throw new PreviewError('Your design could not be read. Please try again.', 400);
    const views = await plan(sku);
    const v = views[view];
    if (!v) throw new PreviewError('That photo is not available for this item.', 400);
    if (label !== undefined && String(label).trim().slice(0, 60) !== v.label) throw new PreviewError(CHANGED, 409);
    if (images.length !== v.areas.length) throw new PreviewError('Your design could not be read. Please try again.', 400);
    const art = images.map((img, i) => checkArt(img, v.areas[i]));
    /* Counted before Gooten is called, success or not: a run that fails
       after the call still made one. */
    const today = chicagoDay(now());
    if (today !== day) { day = today; made = 0; }
    if (made >= daily) throw new PreviewError('Photo previews are paused for today. Please try again tomorrow.', 429);
    if (inFlight >= MAX_IN_FLIGHT) throw new PreviewError('The photo preview is busy. Please try again in a moment.', 429);
    made += 1; inFlight += 1;
    const uploaded = [];
    try {
      /* Every upload is waited for, so each one that landed is removed below,
         even when another failed. */
      const ups = await Promise.allSettled(art.map((a) => cloudinary.uploader.upload(a, { folder: TMP_FOLDER,
        public_id: crypto.randomBytes(12).toString('hex'), resource_type: 'image', overwrite: false, tags: [TMP_TAG] })));
      for (const s of ups) if (s.status === 'fulfilled' && s.value && s.value.public_id) uploaded.push(String(s.value.public_id));
      const urls = ups.map((s) => (s.status === 'fulfilled' && s.value ? String(s.value.secure_url || '') : ''));
      if (!urls.every((u) => /^https:\/\/res\.cloudinary\.com\/[^/\s]+\/image\/upload\/\S+$/.test(u))) throw new Error('Cloudinary did not take the art');
      const r = await fetcher(`${PREVIEW_BASE}generate/?${q()}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(90000),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ template: v.name, areas: v.areas.map((a, i) => ({ layerId: a.layerId, spaceId: a.spaceId, url: urls[i] })) }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !isObj(j) || j.error === true || typeof j.url !== 'string') {
        throw new Error(`generate answered ${r.status}: ${scrub(JSON.stringify(j && j.errors ? j.errors : j))}`);
      }
      let u;
      try { u = new URL(j.url); } catch { throw new Error('generate gave no picture address'); }
      if (u.protocol !== 'https:' || !PICTURE_HOST.test(u.hostname)) throw new Error(`picture on an unexpected host: ${u.hostname}`);
      const p = await fetcher(u.href, { redirect: 'error', signal: AbortSignal.timeout(60000) });
      const type = String(p.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!p.ok || !/^image\/(png|jpeg)$/.test(type)) throw new Error(`picture answered ${p.status} ${type}`);
      if (Number(p.headers.get('content-length')) > MAX_PICTURE_BYTES) throw new Error('picture too large');
      const buf = Buffer.from(await p.arrayBuffer());
      if (!buf.length || buf.length > MAX_PICTURE_BYTES) throw new Error('picture empty or too large');
      return { type, data: buf.toString('base64'), label: v.label };
    } catch (e) {
      if (e instanceof PreviewError) throw e;
      console.error('gooten preview: make', sku, scrub(e && e.message));
      throw new PreviewError('We could not make that photo just now. Please try again in a minute.', 502);
    } finally {
      inFlight -= 1;
      /* The art was only for Gooten's call: nothing of it is kept. */
      await Promise.all(uploaded.map((pid) => cloudinary.uploader.destroy(pid, { resource_type: 'image', invalidate: true })
        .catch((e) => console.error('gooten preview: could not remove', pid, scrub(e && e.message)))));
      sweep();
    }
  }

  return { plan, make, configured };
}

/** The two routes the designer calls, both behind the shop's internal key.
 *  GET  /api/gooten/preview/plan?sku=  -> { ok, views: [{ label, areas: [{ side, w, h }] }] }
 *  POST /api/gooten/preview { sku, view, images, label? } -> { ok, type, data, label } */
function registerPreview(app, { requireInternalKey, service }) {
  const fail = (res, e) => {
    const status = e instanceof PreviewError ? e.status : 500;
    if (!(e instanceof PreviewError)) console.error('gooten preview:', e && e.message);
    res.status(status).json({ ok: false, error: e instanceof PreviewError ? e.message : UNAVAILABLE });
  };
  app.get('/api/gooten/preview/plan', requireInternalKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ ok: true, views: publicViews(await service.plan(typeof req.query.sku === 'string' ? req.query.sku : '')) }); }
    catch (e) { fail(res, e); }
  });
  app.post('/api/gooten/preview', requireInternalKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = isObj(req.body) ? req.body : {};
    try {
      const out = await service.make({ sku: typeof b.sku === 'string' ? b.sku : '', view: b.view, images: b.images,
        label: typeof b.label === 'string' ? b.label : undefined });
      res.json({ ok: true, ...out });
    } catch (e) { fail(res, e); }
  });
}

module.exports = { previewService, registerPreview, templateList, printLayers, viewsFor, publicViews, pngSize, checkArt, words, dailyCap, PreviewError,
  MAX_VIEWS, MAX_AREAS, MAX_ART_PX, MIN_ART_PX, MAX_ART_BYTES, PICTURE_HOST, TMP_FOLDER, TMP_TAG, DAILY_DEFAULT, MAX_IN_FLIGHT, SWEEP_AGE_MS };
