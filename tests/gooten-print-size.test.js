'use strict';
/* Gooten's full print size for the designer's after-payment enlarge and
 * upscale (owner, 2026-12-26: "Big items still print soft enlarge and
 * upscale"). tools/lib/gooten-print-size.js. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const G = require('../tools/lib/gooten');
const GD = require('../tools/lib/gooten-designer');
const S = require('../tools/lib/gooten-print-size');

/* A 60x80 sherpa blanket's shape (one side) and a two-sided pillow. */
const side = (id, W, H, x1, y1, x2, y2) => ({ Id: id, Description: id, Layers: [
  { Id: `BG${id}`, Type: 'Design', X1: 0, Y1: 0, X2: W, Y2: H, ZIndex: 0, BackgroundImageUrl: 'https://az412349.cdn.gooten.com/p/bg.png' },
  { Id: `P${id}`, Type: 'Image', IncludeInPrint: true, X1: x1, Y1: y1, X2: x2, Y2: y2, ZIndex: 1 }] });
const BLANKET = { Options: [{ Name: 'Sherpa', IsDefault: true, Spaces: [side('Front', 9600, 12600, 150, 150, 9450, 12450)] }] };
const PILLOW = { Options: [{ Name: 'Sewn', IsDefault: true, Spaces: [side('Front', 3300, 3300, 100, 100, 3200, 3200), side('Back', 3300, 3300, 100, 100, 3200, 3200)] }] };

function rig({ now = () => 1e6, answer } = {}) {
  const calls = [];
  const client = { templates: async (sku) => { calls.push(sku); return answer ? answer(sku) : (sku.startsWith('Blanket') ? BLANKET : PILLOW); } };
  return { svc: S.printSizeService({ client, now }), calls };
}

test('each side is Gooten\'s print box, uncapped, in side order', async () => {
  const { svc } = rig();
  assert.deepStrictEqual(await svc.sides('Blanket_Sherpa_60x80'), [[9300, 12300]]);
  assert.deepStrictEqual(await svc.sides('ThrowPillow_Sewn_14x14'), [[3100, 3100], [3100, 3100]]);
  /* The designer draws the blanket smaller: the size here is what it lacked. */
  const capped = GD.printSize(GD.sidesOf(G.templateOptions(BLANKET))[0]);
  assert.ok(capped.width * capped.height <= GD.PRINT_MAX_PX && capped.width < 9300, JSON.stringify(capped));
});

test('a side without a readable box, or an absurd one, gives no sizes at all', () => {
  assert.deepStrictEqual(S.sidePx([]), []);
  assert.deepStrictEqual(S.sidePx([{ print: { x1: 0, y1: 0, x2: 100, y2: 100 } }, null]), []);
  assert.deepStrictEqual(S.sidePx([{ print: { x1: 0, y1: 0, x2: 0, y2: 100 } }]), []);
  assert.deepStrictEqual(S.sidePx([{ print: { x1: 0, y1: 0, x2: S.MAX_SIDE_PX + 1, y2: 100 } }]), []);
  assert.deepStrictEqual(S.sidePx([{ print: { x1: 10, y1: 20, x2: 110.4, y2: 220 } }]), [[100, 200]]);
});

test('read once per SKU (concurrent asks share it) and kept 12 hours', async () => {
  let t = 1e6;
  const { svc, calls } = rig({ now: () => t });
  await Promise.all([svc.sides('Blanket_Sherpa_60x80'), svc.sides('Blanket_Sherpa_60x80')]);
  assert.strictEqual(calls.length, 1);
  t += S.TTL_MS - 1;
  await svc.sides('Blanket_Sherpa_60x80');
  assert.strictEqual(calls.length, 1);
  t += 2;
  await svc.sides('Blanket_Sherpa_60x80');
  assert.strictEqual(calls.length, 2);
});

test('Gooten down: 503, and not asked again for a minute', async () => {
  let t = 1e6; let down = true;
  const { svc, calls } = rig({ now: () => t, answer: () => { if (down) throw new G.GootenError('Gooten could not be reached.', 'unknown'); return BLANKET; } });
  await assert.rejects(svc.sides('Blanket_Sherpa_60x80'), (e) => e.status === 503);
  await assert.rejects(svc.sides('Blanket_Sherpa_60x80'), (e) => e.status === 503);
  assert.strictEqual(calls.length, 1);
  down = false; t += S.FAIL_TTL_MS + 1;
  assert.deepStrictEqual(await svc.sides('Blanket_Sherpa_60x80'), [[9300, 12300]]);
  /* An answer without options is unreadable, a failure too; and so is a side
     whose print box cannot be read (never "no print area": the designer would
     settle for the small file). */
  const odd = rig({ answer: () => ({}) });
  await assert.rejects(odd.svc.sides('Blanket_Sherpa_60x80'), (e) => e.status === 503);
  const noBox = rig({ answer: () => ({ Options: [{ Name: 'x', IsDefault: true, Spaces: [{ Id: 'F', Description: 'Front', Layers: [] }] }] }) });
  await assert.rejects(noBox.svc.sides('Blanket_Sherpa_60x80'), (e) => e.status === 503);
});

test('not a SKU: 400, Gooten never asked', async () => {
  const { svc, calls } = rig();
  for (const bad of ['', 'x', ['a'], 'a'.repeat(200), '../etc', null]) {
    await assert.rejects(svc.sides(bad), (e) => e.status === 400, String(bad));
  }
  assert.strictEqual(calls.length, 0);
});

test('route: behind the internal key, sizes only, no-store; 404 without a print area', async () => {
  const routes = {};
  const key = () => {};
  const { svc } = rig({ answer: (sku) => (sku === 'Nothing_Here' ? { Options: [{ Name: 'x', IsDefault: true, Spaces: [] }] } : BLANKET) });
  S.registerPrintSize({ get: (p, ...h) => { routes[p] = h; } }, { requireInternalKey: key, service: svc });
  assert.strictEqual(routes['/api/gooten/print-size'][0], key);
  const call = async (query) => {
    const res = { code: 200, headers: {}, body: null, set(h, v) { this.headers[h] = v; return this; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await routes['/api/gooten/print-size'][1]({ query }, res);
    return res;
  };
  const ok = await call({ sku: 'Blanket_Sherpa_60x80' });
  assert.deepStrictEqual([ok.code, ok.body, ok.headers['Cache-Control']], [200, { ok: true, sides: [[9300, 12300]] }, 'no-store']);
  const none = await call({ sku: 'Nothing_Here' });
  assert.deepStrictEqual([none.code, none.body.ok], [404, false]);
  const bad = await call({ sku: ['a', 'b'] });
  assert.deepStrictEqual([bad.code, bad.body.ok], [400, false]);
});

test('server.js registers it behind the designer\'s internal key', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf("require('./tools/lib/gooten-print-size').registerPrintSize(app, {");
  assert.ok(at > 0);
  assert.match(src.slice(at, at + 200), /requireInternalKey,/);
});
