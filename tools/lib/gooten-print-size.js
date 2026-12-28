'use strict';
/* GOOTEN'S FULL PRINT SIZE, for the designer's after-payment step (owner,
 * 2026-12-26: "Big items still print soft enlarge and upscale").
 *
 * The designer draws a Gooten print file in the customer's browser, at most
 * 16 million pixels (gooten-designer.js PRINT_MAX_PX: phones refuse a bigger
 * canvas), and Gooten's own size reaches 116 million (a 60x80 sherpa
 * blanket). Gooten then stretched the small file, and the designer, which
 * measured that file as 300 pixels an inch, never found a photo too small for
 * it. jt-upscale.php asks here for each side's real size: it makes the print
 * file at that size, with the sharpened photos put in, and upscales any photo
 * with fewer pixels than its place on it.
 *
 * GET /api/gooten/print-size?sku=... (the designer's internal key):
 *   200 { ok: true, sides: [[width, height], ...] } in Gooten's side order
 *       (the designer's front, back, side3...: gooten-designer.js stagesOf)
 *   404 Gooten's template has no sides at all; 400 not a SKU; 503 Gooten
 *       could not be read, or a side's print box could not (asked again
 *       after a minute: the designer tries again rather than settle for the
 *       small file).
 */
const G = require('./gooten');
const GD = require('./gooten-designer');

const TTL_MS = 12 * 3600e3;      // a template changes only when Gooten changes the product
const FAIL_TTL_MS = 60e3;        // a failed read is not tried again at once
const MAX_CACHED = 500;
const MAX_SIDE_PX = 30000;       // past any Gooten product (the biggest side is about 12,500)

class PrintSizeError extends Error {
  constructor(message, status) { super(message); this.name = 'PrintSizeError'; this.status = status; }
}

/** Each side's print box in Gooten's own pixels, uncapped; [] when any side
 *  is unreadable (every side or none, as sidesOf). */
function sidePx(sides) {
  const px = (sides || []).map((s) => {
    const p = s && s.print;
    const w = p ? Math.round(p.x2 - p.x1) : 0, h = p ? Math.round(p.y2 - p.y1) : 0;
    return Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= MAX_SIDE_PX && h <= MAX_SIDE_PX ? [w, h] : null;
  });
  return px.length && px.every(Boolean) ? px : [];
}

/** `client` is a gooten.js client (its templates() call); injected for tests. */
function printSizeService({ client = null, env = process.env, now = Date.now } = {}) {
  const api = client || G.client({ env });
  const cache = new Map();      // sku -> { at, px } or { at, fail: true }
  const inflight = new Map();   // sku -> promise: one read per SKU at a time
  async function read(sku) {
    try {
      const opts = G.templateOptions(await api.templates(sku));
      if (!opts) throw new Error('product template unreadable');
      /* No option with a side: nothing Gooten prints, said as such. Sides
         without a readable print box: a failure, never "no size". */
      const o = opts.find((x) => x.isDefault) || opts[0];
      if (!o || !o.spaces.length) return [];
      const px = sidePx(GD.sidesOf(opts, sku));
      if (!px.length) throw new Error('no readable print box');
      return px;
    } catch (e) {
      console.error('gooten print size:', sku, e instanceof G.GootenError ? e.message : 'could not be read');
      return null;
    }
  }
  async function sides(sku) {
    if (typeof sku !== 'string' || !G.SKU_RE.test(sku)) throw new PrintSizeError('not a Gooten SKU', 400);
    const c = cache.get(sku);
    if (c && now() - c.at < (c.fail ? FAIL_TTL_MS : TTL_MS)) {
      if (c.fail) throw new PrintSizeError('Gooten could not be read', 503);
      return c.px;
    }
    if (!inflight.has(sku)) {
      const p = read(sku).then((px) => {
        if (cache.size >= MAX_CACHED) cache.clear();
        cache.set(sku, px ? { at: now(), px } : { at: now(), fail: true });
        return px;
      });
      inflight.set(sku, p);
      const clear = () => { if (inflight.get(sku) === p) inflight.delete(sku); };
      p.then(clear, clear);
    }
    const px = await inflight.get(sku);
    if (!px) throw new PrintSizeError('Gooten could not be read', 503);
    return px;
  }
  return { sides };
}

function registerPrintSize(app, { requireInternalKey, service }) {
  app.get('/api/gooten/print-size', requireInternalKey, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const px = await service.sides(typeof req.query.sku === 'string' ? req.query.sku : '');
      if (!px.length) return res.status(404).json({ ok: false, error: 'no print area' });
      res.json({ ok: true, sides: px });
    } catch (e) {
      const status = e instanceof PrintSizeError ? e.status : 500;
      if (!(e instanceof PrintSizeError)) console.error('gooten print size:', e && e.message);
      res.status(status).json({ ok: false, error: e instanceof PrintSizeError ? e.message : 'could not be read' });
    }
  });
}

module.exports = { printSizeService, registerPrintSize, sidePx, PrintSizeError, TTL_MS, FAIL_TTL_MS, MAX_SIDE_PX };
