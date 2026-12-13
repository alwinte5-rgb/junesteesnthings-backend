'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const G = require('../tools/lib/gooten');
const P = require('../tools/lib/gooten-preview');

/* Shapes seen live 2026-12-12 (trimmed): the throw pillow's product template
   (two spaces, an Image print layer each) and its Pro Preview photos. */
const PILLOW_TEMPLATE = { Options: [{ Name: 'Sewn', IsDefault: true, Spaces: [
  { Id: '24D44', Description: 'Front', Layers: [
    { Id: 'BG1', Type: 'Design', X1: 0, Y1: 0, X2: 3300, Y2: 3300, ZIndex: 0, BackgroundImageUrl: 'https://az412349.cdn.gooten.com/p/bg.png' },
    { Id: 'D92B2', Type: 'Image', IncludeInPrint: true, X1: 100, Y1: 100, X2: 3200, Y2: 3200, ZIndex: 1 }] },
  { Id: 'BABA3', Description: 'Back', Layers: [
    { Id: 'BG2', Type: 'Design', X1: 0, Y1: 0, X2: 3300, Y2: 3300, ZIndex: 0, BackgroundImageUrl: 'https://az412349.cdn.gooten.com/p/bg.png' },
    { Id: '92B210', Type: 'Image', IncludeInPrint: true, X1: 100, Y1: 100, X2: 3200, Y2: 3200, ZIndex: 1 }] }] }] };
const SKU = 'ThrowPillow_Sewn_14x14';
const tpl = (name, angle, areas, style = 'Studio-Minimal') => ({ style, name, angle, background: 'https://s3.amazonaws.com/x.png', width: 2500, height: 2500, areas });
const area = (layerId, spaceId, w = 3100, h = 3100, sku = SKU) => ({ sku, width: w, height: h, layerId, spaceId });
const LIST = { error: false, templates: [
  tpl('ThrowPillow_Sewn_14x14-Studio-Minimal-Back', 'Back', [area('92B210', '9E009')]),
  tpl('ThrowPillow_Sewn_14x14-Studio-Minimal-Center', 'Center', [area('D92B2', '49E68')]),
  tpl('Mug-11oz-Studio-Minimal-Front', 'Front', [area('F0D17', '6C17F', 2475, 1155, 'Mug-11oz')]),
  /* A photo showing two products, and one whose layer is no print layer of this SKU: never used. */
  tpl('Bundle', 'Center', [area('D92B2', '49E68'), area('F0D17', '6C17F', 2475, 1155, 'Mug-11oz')]),
  tpl('Odd', 'Center', [area('NOPE1', '49E68')]),
] };

/** A PNG's first bytes: enough for pngSize(); the fakes never decode more. */
function png(w, h) {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return 'data:image/png;base64,' + b.toString('base64');
}

const KEYS = { GOOTEN_RECIPE_ID: 'recipe-123', GOOTEN_PARTNER_BILLING_KEY: 'bill/key+456' };
const LAYERS = P.printLayers(G.templateOptions(PILLOW_TEMPLATE));

test('print layers: each Image print layer names its side, in Gooten order', () => {
  assert.deepStrictEqual([...LAYERS.entries()], [['D92B2', 0], ['92B210', 1]]);
  assert.strictEqual(P.printLayers([]).size, 0);
});

test('photos of one SKU: the front first, each area on its side, other products and stray layers left out', () => {
  const v = P.viewsFor(SKU, P.templateList(LIST), LAYERS);
  assert.deepStrictEqual(v.map((x) => [x.name, x.label, x.areas.map((a) => a.side)]), [
    ['ThrowPillow_Sewn_14x14-Studio-Minimal-Center', 'Center', [0]],
    ['ThrowPillow_Sewn_14x14-Studio-Minimal-Back', 'Back', [1]],
  ]);
  /* The designer is told sides and shapes only: no template name, no layer ids. */
  assert.deepStrictEqual(P.publicViews(v), [{ label: 'Center', areas: [{ side: 0, w: 3100, h: 3100 }] }, { label: 'Back', areas: [{ side: 1, w: 3100, h: 3100 }] }]);
});

test('photos: two from one angle are told apart by style; at most MAX_VIEWS', () => {
  const many = { templates: [tpl('a', 'Right', [area('D92B2', 'x')], 'Studio-Luxe'), tpl('b', 'Right', [area('D92B2', 'x')]),
    ...Array.from({ length: 8 }, (_, i) => tpl(`c${i}`, 'Left', [area('D92B2', 'x')]))] };
  const v = P.viewsFor(SKU, P.templateList(many), LAYERS);
  assert.strictEqual(v.length, P.MAX_VIEWS);
  assert.deepStrictEqual(v.slice(0, 2).map((x) => x.label), ['Right, luxe', 'Right, minimal']);
  assert.strictEqual(P.words('Center-Back'), 'Center back');
  assert.strictEqual(P.words('FrontFlat'), 'Front flat');
});

test('template list: an answer without a list is unreadable, junk rows dropped', () => {
  assert.strictEqual(P.templateList(null), null);
  assert.strictEqual(P.templateList({ error: true }), null);
  assert.deepStrictEqual(P.templateList({ templates: [null, 3, { name: 'x', areas: [] }, { name: 'y', areas: [{ sku: 'S', width: -1 }] }] })
    .map((t) => [t.name, t.areas[0].w]), [['y', null]]);
});

test('art: a PNG of the area\'s shape and size only', () => {
  const sq = { w: 3100, h: 3100 };
  assert.strictEqual(P.checkArt(png(1200, 1200), sq), png(1200, 1200));
  for (const bad of [png(1200, 900), png(1700, 1700), png(40, 40), 'data:image/jpeg;base64,AAAA', 'data:image/png;base64,@@@', 42, null,
    'data:image/png;base64,' + Buffer.from('GIF89a-not-a-png-at-all-really').toString('base64')]) {
    assert.throws(() => P.checkArt(bad, sq), (e) => e instanceof P.PreviewError && e.status === 400, String(bad).slice(0, 40));
  }
  const huge = 'data:image/png;base64,' + 'A'.repeat(Math.ceil(P.MAX_ART_BYTES / 3) * 4 + 8);
  assert.throws(() => P.checkArt(huge, sq), (e) => e.status === 413);
});

/** A fake Gooten (templates list, generate, picture) and Cloudinary. */
function rig({ list = LIST, gen = { error: false, url: 'https://gtn-imgmanip-v2-cdn.azureedge.net/live/pro-preview/recipe-123/pro-previews-1.png' },
  picture = { status: 200, type: 'image/png', body: Buffer.from('PNGDATA') }, upload = null, env = KEYS, daily, now, api = null,
  listAnswer = null, template = PILLOW_TEMPLATE } = {}) {
  const calls = { list: 0, gen: [], pic: [], templates: 0, up: [], destroyed: [] };
  const fetcher = async (u, opts = {}) => {
    const url = new URL(u);
    if (url.pathname.endsWith('/templates')) { calls.list += 1; return listAnswer ? listAnswer() : { ok: true, status: 200, json: async () => list }; }
    if (url.pathname.endsWith('/generate/')) {
      calls.gen.push({ url: u, body: JSON.parse(opts.body) });
      return { ok: true, status: 200, json: async () => (typeof gen === 'function' ? gen() : gen) };
    }
    calls.pic.push(u);
    return { ok: picture.status === 200, status: picture.status, headers: new Map([['content-type', picture.type]]), arrayBuffer: async () => picture.body };
  };
  const gooten = { templates: async () => { calls.templates += 1; return typeof template === 'function' ? template() : template; } };
  const cloudinary = { uploader: {
    upload: async (data, o) => {
      calls.up.push(o);
      if (upload) return upload(data, o);
      return { public_id: `${o.folder}/${o.public_id}`, secure_url: `https://res.cloudinary.com/shop/image/upload/v1/${o.folder}/${o.public_id}.png` };
    },
    destroy: async (id) => { calls.destroyed.push(id); return { result: 'ok' }; },
  }, api };
  const svc = P.previewService({ env, fetcher, gooten, cloudinary, cloudReady: true, daily, ...(now ? { now } : {}) });
  return { svc, calls };
}

test('plan: reads the list once, the product template only for a SKU with photos', async () => {
  const { svc, calls } = rig();
  assert.deepStrictEqual(await svc.plan('FlatCard-4x6'), []);
  assert.strictEqual(calls.templates, 0);
  assert.strictEqual((await svc.plan(SKU)).length, 2);
  await svc.plan(SKU);
  assert.strictEqual(calls.list, 1); assert.strictEqual(calls.templates, 1);
  await assert.rejects(svc.plan('../../etc'), (e) => e.status === 400);
});

test('plan: Gooten keys missing = unavailable, never a call', async () => {
  const { svc, calls } = rig({ env: {} });
  await assert.rejects(svc.plan(SKU), (e) => e.status === 503);
  assert.strictEqual(calls.list, 0);
});

test('make: art goes up, Gooten gets each area\'s layer and space, the picture comes back as bytes, the art is removed', async () => {
  const { svc, calls } = rig();
  const out = await svc.make({ sku: SKU, view: 1, images: [png(1000, 1000)] });
  assert.deepStrictEqual(out, { type: 'image/png', data: Buffer.from('PNGDATA').toString('base64'), label: 'Back' });
  assert.strictEqual(calls.gen.length, 1);
  const g = calls.gen[0];
  assert.strictEqual(g.body.template, 'ThrowPillow_Sewn_14x14-Studio-Minimal-Back');
  assert.deepStrictEqual(g.body.areas.map((a) => [a.layerId, a.spaceId, a.url.startsWith('https://res.cloudinary.com/')]), [['92B210', '9E009', true]]);
  assert.match(g.url, /^https:\/\/previews\.gooten\.com\/api\/v\/2\/generate\/\?recipeId=recipe-123&partnerBillingKey=bill%2Fkey%2B456$/);
  assert.strictEqual(calls.up[0].folder, P.TMP_FOLDER);
  assert.deepStrictEqual(calls.destroyed, [`${P.TMP_FOLDER}/${calls.up[0].public_id}`]);
});

test('make: Gooten refusing, a picture on another host, or a bad picture: one plain error, nothing of the keys, art still removed', async () => {
  const logged = [];
  const orig = console.error; console.error = (...a) => logged.push(a.join(' '));
  try {
    for (const opts of [
      { gen: { error: true, errors: [{ message: 'invalid recipeId recipe-123 bill/key+456' }] } },
      { gen: { error: false, url: 'https://evil.example.com/x.png' } },
      { gen: { error: false, url: 'http://gtn-imgmanip-v2-cdn.azureedge.net/x.png' } },
      { picture: { status: 200, type: 'text/html', body: Buffer.from('<html>') } },
      { picture: { status: 404, type: 'image/png', body: Buffer.from('') } },
      { upload: async () => { throw new Error('cloudinary down'); } },
    ]) {
      const { svc, calls } = rig(opts);
      await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(800, 800)] }),
        (e) => e instanceof P.PreviewError && e.status === 502 && !/recipe-123|bill/.test(e.message));
      if (!opts.upload) assert.strictEqual(calls.destroyed.length, 1, JSON.stringify(opts).slice(0, 60));
      if (opts.gen && opts.gen.url && !/^https:\/\/gtn/.test(opts.gen.url)) assert.strictEqual(calls.pic.length, 0);
    }
  } finally { console.error = orig; }
  assert.ok(logged.length > 0);
  assert.ok(logged.every((l) => !l.includes('recipe-123') && !l.includes('bill/key+456') && !l.includes('bill%2Fkey%2B456')), logged.join('\n'));
});

test('make: an upload that failed beside one that landed still removes the one that landed', async () => {
  let n = 0;
  const two = { templates: [tpl('Both', 'Center', [area('D92B2', '49E68'), area('92B210', '9E009')])] };
  const { svc, calls } = rig({ list: two, upload: async (_d, o) => {
    n += 1;
    if (n === 2) throw new Error('nope');
    return { public_id: `${o.folder}/${o.public_id}`, secure_url: `https://res.cloudinary.com/shop/image/upload/v1/${o.public_id}.png` };
  } });
  const orig = console.error; console.error = () => {};
  try { await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(900, 900), png(900, 900)] }), (e) => e.status === 502); }
  finally { console.error = orig; }
  assert.strictEqual(calls.gen.length, 0);
  assert.strictEqual(calls.destroyed.length, 1);
});

test('make: wrong view, wrong number of areas, off-shape art: refused before anything is uploaded or counted', async () => {
  const { svc, calls } = rig({ daily: 1 });
  await assert.rejects(svc.make({ sku: SKU, view: 5, images: [png(800, 800)] }), (e) => e.status === 400);
  await assert.rejects(svc.make({ sku: SKU, view: '0', images: [png(800, 800)] }), (e) => e.status === 400);
  await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(800, 800), png(800, 800)] }), (e) => e.status === 400);
  await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(800, 400)] }), (e) => e.status === 400);
  assert.strictEqual(calls.up.length, 0);
  /* None of those used the one photo the day allows. */
  await svc.make({ sku: SKU, view: 0, images: [png(800, 800)] });
});

test('make: the day\'s cap counts a photo that failed after Gooten was called', async () => {
  let first = true;
  const { svc, calls } = rig({ daily: 2, gen: () => { if (first) { first = false; return { error: true }; } return { error: false, url: 'https://gtn-imgmanip-v2-cdn.azureedge.net/a.png' }; } });
  const orig = console.error; console.error = () => {};
  try { await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(800, 800)] }), (e) => e.status === 502); }
  finally { console.error = orig; }
  await svc.make({ sku: SKU, view: 0, images: [png(800, 800)] });
  await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(800, 800)] }), (e) => e.status === 429 && /today/.test(e.message));
  assert.strictEqual(calls.gen.length, 2);
});

test('make: Cloudinary not set up = unavailable before any work', async () => {
  const svc = P.previewService({ env: KEYS, fetcher: async () => { throw new Error('no call expected'); }, gooten: {}, cloudinary: null, cloudReady: false });
  await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(800, 800)] }), (e) => e.status === 503);
});

test('routes: plan answers sides and shapes only; make answers the picture; a refusal is plain words with its status', async () => {
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h; }, post: (p, ...h) => { routes[`POST ${p}`] = h; } };
  const key = () => {};
  const { svc } = rig();
  P.registerPreview(app, { requireInternalKey: key, service: svc });
  assert.strictEqual(routes['GET /api/gooten/preview/plan'][0], key);
  assert.strictEqual(routes['POST /api/gooten/preview'][0], key);
  const call = async (k, req) => {
    const res = { code: 200, headers: {}, body: null, set(h, v) { this.headers[h] = v; return this; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await routes[k][1](req, res);
    return res;
  };
  const plan = await call('GET /api/gooten/preview/plan', { query: { sku: SKU } });
  assert.strictEqual(plan.headers['Cache-Control'], 'no-store');
  assert.deepStrictEqual(plan.body, { ok: true, views: [{ label: 'Center', areas: [{ side: 0, w: 3100, h: 3100 }] }, { label: 'Back', areas: [{ side: 1, w: 3100, h: 3100 }] }] });
  assert.ok(!JSON.stringify(plan.body).includes('Studio-Minimal'));
  const bad = await call('GET /api/gooten/preview/plan', { query: { sku: ['a', 'b'] } });
  assert.deepStrictEqual([bad.code, bad.body.ok], [400, false]);
  const made = await call('POST /api/gooten/preview', { body: { sku: SKU, view: 0, images: [png(700, 700)] } });
  assert.deepStrictEqual([made.code, made.body.ok, made.body.type, made.body.label], [200, true, 'image/png', 'Center']);
  const refused = await call('POST /api/gooten/preview', { body: 'nonsense' });
  assert.deepStrictEqual([refused.code, refused.body.ok, typeof refused.body.error], [400, false, 'string']);
});

test('server.js: the key is checked before the large body is read, and both routes are registered', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const mount = src.indexOf("app.use('/api/gooten/preview'");
  const general = src.indexOf('app.use(express.json({');
  assert.ok(mount > 0, "app.use('/api/gooten/preview' is in server.js");
  assert.ok(mount < general, 'the preview body parser comes before the general parser');
  const line = src.slice(mount, src.indexOf('\n', mount));
  const key = line.indexOf('requireInternalKey'), parser = line.indexOf('express.json(');
  assert.ok(key > 0 && parser > key, 'the key is checked before the body is parsed: ' + line);
  assert.ok(src.includes("require('./tools/lib/gooten-preview').registerPreview(app, {"));
});

test('templates: a refresh that fails keeps the old list and is not tried again for a minute', async () => {
  let t = 1e6; let down = false;
  const { svc, calls } = rig({ now: () => t, listAnswer: () => {
    if (down) return new Promise((_r, no) => no(new Error('hanging host')));
    return { ok: true, status: 200, json: async () => LIST };
  } });
  const orig = console.error; console.error = () => {};
  try {
    assert.strictEqual((await svc.plan(SKU)).length, 2);
    t += 13 * 3600e3; down = true;
    assert.strictEqual((await svc.plan(SKU)).length, 2, 'the old list answers');
    assert.strictEqual(calls.list, 2);
    await svc.plan(SKU); await svc.plan(SKU);
    assert.strictEqual(calls.list, 2, 'not asked again inside the minute');
    t += 61e3; down = false;
    await svc.plan(SKU);
    assert.strictEqual(calls.list, 3, 'asked again after it');
  } finally { console.error = orig; }
});

test('templates: a fetcher that throws at once does not leave the read stuck', async () => {
  let t = 1e6; let fail = true;
  const { svc, calls } = rig({ now: () => t, listAnswer: () => {
    if (fail) throw new Error('thrown at once');
    return { ok: true, status: 200, json: async () => LIST };
  } });
  const orig = console.error; console.error = () => {};
  try {
    await assert.rejects(svc.plan(SKU), (e) => e.status === 503);
    await new Promise((r) => setImmediate(r));
    t += 61e3; fail = false;
    assert.strictEqual((await svc.plan(SKU)).length, 2);
    assert.strictEqual(calls.list, 2);
  } finally { console.error = orig; }
});

test('product template: an unreadable answer is a failure held a minute, not 12 hours of no photos', async () => {
  let t = 1e6; let bad = true;
  const { svc, calls } = rig({ now: () => t, template: () => (bad ? { error: 'odd' } : PILLOW_TEMPLATE) });
  const orig = console.error; console.error = () => {};
  try {
    await assert.rejects(svc.plan(SKU), (e) => e.status === 503);
    await assert.rejects(svc.plan(SKU), (e) => e.status === 503);
    assert.strictEqual(calls.templates, 1, 'held for the minute');
    t += 61e3; bad = false;
    assert.strictEqual((await svc.plan(SKU)).length, 2);
  } finally { console.error = orig; }
});

test('template list: Gooten ids are kept whole up to 60 characters, and a longer one leaves its photo out', () => {
  const long = 'L'.repeat(50); const tooLong = 'L'.repeat(61);
  const got = P.templateList({ templates: [tpl('a', 'Center', [area(long, 'S1')]), tpl('b', 'Center', [area(tooLong, 'S1')])] });
  assert.deepStrictEqual(got.map((x) => x.areas[0].layerId), [long, '']);
  const layers = new Map([[long, 0], [tooLong.slice(0, 60), 0]]);
  assert.deepStrictEqual(P.viewsFor(SKU, got, layers).map((v) => v.name), ['a']);
});

test('daily cap: 0 turns previews off, a non-number falls back to the default', async () => {
  const orig = console.error; const logged = []; console.error = (m) => logged.push(m);
  try {
    assert.deepStrictEqual([P.dailyCap(undefined), P.dailyCap(''), P.dailyCap('0'), P.dailyCap(' 12 '), P.dailyCap('lots'), P.dailyCap('-3')],
      [P.DAILY_DEFAULT, P.DAILY_DEFAULT, 0, 12, P.DAILY_DEFAULT, P.DAILY_DEFAULT]);
    assert.strictEqual(logged.length, 2);
  } finally { console.error = orig; }
  const { svc, calls } = rig({ env: { ...KEYS, GOOTEN_PREVIEW_DAILY: '0' } });
  assert.deepStrictEqual(await svc.plan(SKU), [], 'no photos offered, so no button');
  await assert.rejects(svc.make({ sku: SKU, view: 0, images: [png(800, 800)] }), (e) => e.status === 400);
  assert.deepStrictEqual([calls.list, calls.up.length, calls.gen.length], [0, 0, 0]);
});

test('make: a label from a list that has since changed is refused before anything is uploaded', async () => {
  const { svc, calls } = rig();
  assert.strictEqual((await svc.make({ sku: SKU, view: 1, images: [png(800, 800)], label: 'Back' })).label, 'Back');
  await assert.rejects(svc.make({ sku: SKU, view: 1, images: [png(800, 800)], label: 'Center' }), (e) => e.status === 409 && /reload/.test(e.message));
  assert.strictEqual(calls.up.length, 1);
  const routes = {};
  P.registerPreview({ get: () => {}, post: (p, ...h) => { routes[p] = h[1]; } }, { requireInternalKey: () => {}, service: svc });
  const res = { code: 200, body: null, set() { return this; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await routes['/api/gooten/preview']({ body: { sku: SKU, view: 1, images: [png(800, 800)], label: 'Center' } }, res);
  assert.strictEqual(res.code, 409, 'the route passes the label on');
});

test('make: art left behind by a failed removal is swept by its tag, at most hourly, only once it is old', async () => {
  let t = Date.parse('2026-12-13T12:00:00Z');
  const swept = []; let asked = 0;
  const api = {
    resources_by_tag: async (tag) => { asked += 1; assert.strictEqual(tag, P.TMP_TAG); return { resources: [
      { public_id: 'old1', created_at: new Date(t - P.SWEEP_AGE_MS - 1000).toISOString() },
      { public_id: 'new1', created_at: new Date(t - 60e3).toISOString() }] }; },
    delete_resources: async (ids) => { swept.push(...ids); return {}; },
  };
  const { svc } = rig({ now: () => t, api });
  await svc.make({ sku: SKU, view: 0, images: [png(800, 800)] });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(swept, ['old1'], 'only art older than the sweep age');
  t += 60e3;
  await svc.make({ sku: SKU, view: 0, images: [png(800, 800)] });
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(asked, 1, 'not swept again inside the hour');
});
