'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../tools/lib/gooten');
const GD = require('../tools/lib/gooten-designer');
const { dejson } = require('../tools/lib/db');

/* The live answer for Mug11oz-White-BlackAccent, 2026-11-26 (trimmed). */
const CDN = 'https://az412349.cdn.gooten.com/product-accentmugs/';
const MUG = { Options: [{ Name: 'Single', IsDefault: true, ImageUrl: CDN + 'Preview/Mug_black_PreviewImage.png', Spaces: [{
  Id: 'AADC6', Description: 'Default', FinalX1: 548, FinalY1: 102, FinalX2: 3086, FinalY2: 1047, Layers: [
    { Id: '0C6FD', Type: 'Design', X1: 0, Y1: 0, X2: 3660, Y2: 1200, ZIndex: 0, BackgroundImageUrl: CDN + 'Backgrounds/Accent-Mug_Background.png' },
    { Id: '6C9AC', Type: 'Image', IncludeInPrint: true, X1: 548, Y1: 102, X2: 3086, Y2: 1047, ZIndex: 1 },
    { Id: '6E61E', Type: 'Design', X1: 0, Y1: 0, X2: 3660, Y2: 1200, ZIndex: 2, OverlayImageUrl: CDN + 'Masks/Accent_Mugs-Mask.png' },
    { Id: 'BB771', Type: 'Design', X1: 0, Y1: 0, X2: 3660, Y2: 1200, ZIndex: 3, OverlayImageUrl: CDN + 'Overlays/New/Accent-Mugs_Overlay_Black.png' },
  ] }] }] };

test('sides: the blank under the art, colour overlays on, the mask left off, the print box', () => {
  const [s] = GD.sidesOf(G.templateOptions(MUG));
  assert.strictEqual(s.W, 3660); assert.strictEqual(s.H, 1200);
  assert.strictEqual(s.bg, CDN + 'Backgrounds/Accent-Mug_Background.png');
  assert.deepStrictEqual(s.overlays, [{ url: CDN + 'Overlays/New/Accent-Mugs_Overlay_Black.png', box: { x1: 0, y1: 0, x2: 3660, y2: 1200 } }]);
  const clip = JSON.parse(JSON.stringify(MUG)); clip.Options[0].Spaces[0].Layers[2].OverlayImageUrl = CDN + 'Overlays/Accent_Clip.png';
  assert.strictEqual(GD.sidesOf(G.templateOptions(clip))[0].overlays.length, 1, 'a clip mask is left off too');
  assert.deepStrictEqual(s.print, { x1: 548, y1: 102, x2: 3086, y2: 1047 });
  assert.deepStrictEqual(GD.sidesOf([]), []);
  const noPrint = JSON.parse(JSON.stringify(MUG)); noPrint.Options[0].Spaces[0].Layers[1].IncludeInPrint = false;
  assert.deepStrictEqual(GD.sidesOf(G.templateOptions(noPrint)), [], 'no print box: left out, never guessed');
  /* Step 3: Gooten takes each side's art by its place, so one side that
     cannot be built leaves the whole colour out, never a shifted set. */
  const two = JSON.parse(JSON.stringify(MUG)); const back = JSON.parse(JSON.stringify(two.Options[0].Spaces[0]));
  back.Id = 'B2'; back.Description = 'Back'; two.Options[0].Spaces.push(back);
  assert.strictEqual(GD.sidesOf(G.templateOptions(two)).length, 2);
  two.Options[0].Spaces[0].Layers[1].IncludeInPrint = false;
  assert.deepStrictEqual(GD.sidesOf(G.templateOptions(two)), [], 'the front cannot be built: the back is never sent as the front');
});

test('stage: edit zone in display pixels from the centre', () => {
  const [s] = GD.sidesOf(G.templateOptions(MUG));
  const st = GD.stageOf(s, 'https://res.cloudinary.com/c/image/upload/x.png');
  const u = 3660 / GD.PRODUCT_WIDTH;
  assert.strictEqual(st.product_width, 500);
  assert.strictEqual(st.product_height, Math.round(1200 / u * 10) / 10);
  assert.strictEqual(st.edit_zone.width, Math.round(2538 / u * 10) / 10);
  assert.strictEqual(st.edit_zone.left, Math.round(((548 + 3086) / 2 - 1830) / u * 10) / 10);
  assert.strictEqual(st.edit_zone.top, Math.round(((102 + 1047) / 2 - 600) / u * 10) / 10);
  assert.strictEqual(st.source, 'uploads'); assert.strictEqual(st.image, 'https://res.cloudinary.com/c/image/upload/x.png');
  assert.deepStrictEqual(st.size, { width: 2538, height: 945, unit: 'px' }, 'the print file is drawn at Gooten’s print size');
  assert.strictEqual(st.orientation, 'portrait');
  assert.deepStrictEqual(st.gooten_px, [2538, 945], 'small enough: the same as the size drawn');
  /* A 60x80 sherpa blanket (live 2026-12-08: 9375x12375) is drawn smaller, same shape. */
  const big = GD.printSize({ print: { x1: 0, y1: 0, x2: 9375, y2: 12375 } });
  assert.ok(big.width * big.height <= GD.PRINT_MAX_PX, 'a phone can draw it');
  assert.ok(Math.abs(big.width / big.height - 9375 / 12375) < 0.001, 'same shape');
  /* ...but the stage keeps Gooten's real print box, for the designer's photo check. */
  const bst = GD.stageOf({ ...s, W: 9375, H: 12375, print: { x1: 0, y1: 0, x2: 9375, y2: 12375 } }, 'https://res.cloudinary.com/c/image/upload/b.png');
  assert.deepStrictEqual(bst.gooten_px, [9375, 12375]);
  assert.deepStrictEqual({ width: bst.size.width, height: bst.size.height }, big);
});

test('pickSkus: one per size, white preferred, colour ignored, labels name only what differs', () => {
  const rows = [
    { sku: 'M11-Black', options: 'Size: 11 oz, Color: White With Black Accents, Decoration Technique: Dye Sublimation' },
    { sku: 'M11-White', options: 'Color: White, Size: 11 oz, Decoration Technique: Dye Sublimation' },
    { sku: 'M15-Black', options: 'Size: 15 oz, Color: Black' },
  ];
  const { total, picked } = GD.pickSkus(rows);
  assert.strictEqual(total, 2);
  assert.deepStrictEqual(picked.map((g) => [g.sku, g.label]), [['M11-White', '11 oz'], ['M15-Black', '15 oz']]);
  assert.deepStrictEqual(picked[0].skus, ['M11-White', 'M11-Black'], 'the other colour is the fallback');
  assert.strictEqual(GD.pickSkus(rows, 1).picked.length, 1);
  assert.deepStrictEqual(GD.pickSkus([{ sku: 'A', options: 'Color: Red' }]).picked.map((g) => g.label), ['Standard']);
});

test('colours: one per name, white first, only SKUs the shop can order, capped', () => {
  const g = { costs: [
    { sku: 'M11-Red', looks: [['Accent Color', 'Red']] },
    { sku: 'M11-White', looks: [['Color', 'White']] },
    { sku: 'M11-Red-2', looks: [['Accent Color', 'Red']] },
    { sku: 'M11#Blue', looks: [['Accent Color', 'Blue']] },
    { sku: 'M11-Plain', looks: [] }] };
  assert.deepStrictEqual(GD.coloursOf(g).colours, [{ sku: 'M11-White', label: 'White' }, { sku: 'M11-Red', label: 'Red' }, { sku: 'M11-Plain', label: 'Standard' }]);
  assert.deepStrictEqual(GD.coloursOf(g, 1), { colours: [{ sku: 'M11-White', label: 'White' }], more: 2 });
  assert.strictEqual(GD.colourName([['Color', 'White'], ['Decoration Technique', 'Sublimation']]), 'White, Sublimation');
});

test('one Add’s reads are shared out a size at a time', () => {
  assert.deepStrictEqual(GD.shareReads([1, 20, 3], 10), [1, 6, 3], 'a size with few colours leaves its share to one with many');
  assert.deepStrictEqual(GD.shareReads([2, 2], 48), [2, 2]);
  assert.deepStrictEqual(GD.shareReads([5, 5, 5], 4), [2, 1, 1]);
  assert.deepStrictEqual(GD.shareReads(Array(12).fill(24)).reduce((a, b) => a + b), GD.MAX_READS);
  assert.ok(GD.READ_BUDGET_MS < GD.ADD_BUDGET_MS && GD.ADD_BUDGET_MS <= 80000, 'inside Cloudflare’s 100 seconds');
});

test('product columns: a Size choice per size, a Color choice per colour name, one variation per pair carrying its SKU and size key', () => {
  const st = (n) => ({ front: { label: 'F' + n, image: `https://res.cloudinary.com/c/image/upload/${n}.png` } });
  const one = GD.productColumns({ name: 'Blanket', sizes: [{ label: '50x60', key: 'K50', colours: [{ label: 'Standard', sku: 'B50', stages: st(1) }] }] });
  assert.strictEqual(one.name, 'Blanket', 'the name customers see carries no supplier tag');
  const a1 = dejson(one.attributes), v1 = dejson(one.variations);
  assert.deepStrictEqual(Object.keys(a1), ['GTPL', 'QTY'], 'one colour: no Color choice');
  assert.strictEqual(a1.GTPL.name, 'Size'); assert.strictEqual(a1.QTY.type, 'quantity'); assert.strictEqual(a1.QTY.values.max_qty, String(G.MAX_QTY));
  assert.deepStrictEqual(v1.attrs, ['GTPL']);
  const t = (k) => GD.choiceValue('t', k), c = (n) => GD.choiceValue('c', n);
  assert.deepStrictEqual(v1.variations['1'], { id: '1', conditions: { GTPL: t('K50') }, price: '', sku: 'B50', gooten_size: 'K50', minqty: '', maxqty: '',
    description: '', cfgstages: true, cfgprinting: false, stages: st(1), printings: null });
  assert.deepStrictEqual(dejson(one.stages), st(1));
  const two = GD.productColumns({ name: 'Mugs', sizes: [
    { label: '11 oz', key: 'K11', colours: [{ label: 'Black', sku: 'M11-K', stages: st(1) }, { label: 'Red', sku: 'M11-R', stages: st(2) }] },
    { label: '15 oz', key: 'K15', colours: [{ label: 'Red', sku: 'M15-R', stages: st(3) }, { label: 'Pink', sku: 'M15-P' }] },
    { label: '20 oz', key: 'K20', colours: [{ label: 'Pink', sku: 'M20-P' }] }] });
  const a = dejson(two.attributes), v = dejson(two.variations);
  assert.deepStrictEqual(a.GTPL.values.options.map((o) => [o.value, o.title, o.default]), [[t('K11'), '11 oz', true], [t('K15'), '15 oz', false]], 'a size with no readable colour is left out');
  assert.deepStrictEqual(a.GCOL.values.options.map((o) => [o.value, o.title, o.default]), [[c('Black'), 'Black', true], [c('Red'), 'Red', false]]);
  assert.deepStrictEqual(v.default, { GTPL: t('K11'), GCOL: c('Black') }); assert.deepStrictEqual(v.attrs, ['GTPL', 'GCOL']);
  assert.deepStrictEqual(Object.values(v.variations).map((x) => [x.conditions, x.sku, x.gooten_size, x.stages.front.label]), [
    [{ GTPL: t('K11'), GCOL: c('Black') }, 'M11-K', 'K11', 'F1'], [{ GTPL: t('K11'), GCOL: c('Red') }, 'M11-R', 'K11', 'F2'], [{ GTPL: t('K15'), GCOL: c('Red') }, 'M15-R', 'K15', 'F3']]);
  /* An Add that cannot read the 11 oz this time: 15 oz Red keeps its values. */
  const later = dejson(GD.productColumns({ name: 'Mugs', sizes: [{ label: '15 oz', key: 'K15', colours: [{ label: 'Red', sku: 'M15-R', stages: st(3) }] }] }).variations);
  assert.deepStrictEqual(Object.values(later.variations)[0].conditions, { GTPL: t('K15') }, 'a size never takes another’s value when one is left out');
  assert.ok(/^t[0-9a-f]{10}$/.test(t('K11')) && t('K11') !== t('K15') && /^c[0-9a-f]{10}$/.test(c('Red')));
  assert.strictEqual(two.sizes, 2); assert.strictEqual(two.colours, 3);
  assert.ok(Object.values(v.variations).every((x) => x.price === ''), 'never a price on the row: the designer reads it from the backend');
  assert.throws(() => GD.productColumns({ name: 'x', sizes: [] }));
  assert.throws(() => GD.productColumns({ name: 'x', sizes: [{ label: 'a', key: 'k', colours: [{ label: 'W', sku: 'S' }] }] }));
});

test('upsert SQL: by Gooten id, hidden, never another supplier, quoted', () => {
  const cols = GD.productColumns({ name: "Kid's Mug", sizes: [{ label: 'x', key: 'k', colours: [{ label: 'W', sku: 'S', stages: { front: {} } }] }] });
  const sql = GD.upsertSql(42, cols, { thumb: 'https://res.cloudinary.com/c/image/upload/t.png', description: "it's", author: 'a' });
  assert.match(sql, /UPDATE lumise_products SET [^;]* WHERE supplier='gooten' AND supplier_style_id=42;/);
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM \(SELECT id FROM lumise_products WHERE supplier='gooten' AND supplier_style_id=42\) AS t\);/);
  assert.match(sql, /990, 0, 'a', NOW\(\), NOW\(\), 'gooten', 42, 0/, 'active=0');
  assert.ok(sql.includes("Kid\\'s Mug'") && sql.includes("it\\'s"));
  assert.throws(() => GD.upsertSql('1; DROP', cols, { thumb: '', description: '', author: '' }));
  const kept = GD.upsertSql(42, cols, { thumb: 't', description: 'd', author: 'a', keepName: true });
  assert.doesNotMatch(kept.split('\n').find((l) => l.startsWith('UPDATE')), /name=/, 'a catalog outage keeps the name');
  assert.strictEqual(Array.from(GD.productColumns({ name: 'x'.repeat(199) + '😀😀', sizes: [{ label: 'x', key: 'k', colours: [{ label: 'W', sku: 'S', stages: {} }] }] }).name).length, 200);
});

test('store: only Gooten hosts are fetched; overlays placed in their boxes; the write is read back', async () => {
  const calls = [];
  const cloudinary = { uploader: { upload: async (src, o) => { calls.push([src, o]); return { public_id: o.public_id, width: 2745, secure_url: `https://res.cloudinary.com/c/image/upload/v1/${o.public_id}.png` }; } } };
  const db = []; let rows = [];
  const mysql = async (url, sql, o) => { db.push(sql); if (/^SELECT author, COUNT/.test(sql)) return [{ author: 'a' }]; if (/^SELECT id, stages/.test(sql)) return rows; if (/^SELECT variations/.test(sql)) return []; return null; };
  const store = GD.designerStore({ cloudinary, mysql, url: 'mysql://x', cloudReady: true });
  assert.strictEqual(store.ready(), true);
  assert.strictEqual(GD.designerStore({ cloudinary, mysql, url: '', cloudReady: true }).ready(), false);
  const side = { W: 3660, H: 1200, bg: CDN + 'bg.png', overlays: [{ url: CDN + 'ov.png', box: { x1: 100, y1: 40, x2: 1930, y2: 640 } }] };
  const memo = new Map();
  const out = await store.picture('gooten-blanks/7-0123456789abcdef0123', side, memo);
  assert.strictEqual(out, 'https://res.cloudinary.com/c/image/upload/c_limit,w_1600/v1/gooten-blanks/7-0123456789abcdef0123.png');
  assert.match(calls[0][1].public_id, /^gooten-blanks\/7-bg-[0-9a-f]{20}$/, 'the plain blank is named for itself');
  /* 2745px file on a 3660 canvas: k = 0.75. */
  assert.deepStrictEqual(calls[2][1].transformation, [
    { overlay: 'gooten-blanks:7-0123456789abcdef0123-o1', width: 1373, height: 450, crop: 'scale' },
    { flags: 'layer_apply', gravity: 'north_west', x: 75, y: 30 }]);
  assert.ok(calls.every(([, o]) => o.overwrite === false));
  /* Another colour of the same blank: the blank is not copied again. */
  const before = calls.length;
  await store.picture('gooten-blanks/7-fedcba9876543210fedc', { ...side, overlays: [{ ...side.overlays[0], url: CDN + 'ov2.png' }] }, memo);
  assert.deepStrictEqual(calls.slice(before).map(([src, o]) => [src, !!o.transformation]), [[CDN + 'ov2.png', false], [side.bg, true]],
    'the plain blank is asked for once per Add: only its overlay and the flattened picture are new');
  /* A failed copy of the blank is forgotten: the next colour of the size tries again. */
  let fail = true;
  const flaky = GD.designerStore({ cloudinary: { uploader: { upload: async (src, o) => {
    if (fail && /-bg-/.test(o.public_id)) { fail = false; throw new Error('Cloudinary 503'); }
    return { public_id: o.public_id, width: 2745, secure_url: `https://res.cloudinary.com/c/image/upload/v1/${o.public_id}.png` };
  } } }, mysql, url: 'mysql://x', cloudReady: true });
  const memo2 = new Map();
  await assert.rejects(flaky.picture('gooten-blanks/7-0123456789abcdef0123', side, memo2), /503/);
  assert.strictEqual(memo2.size, 0, 'the failed copy is not kept for the rest of the Add');
  assert.match(await flaky.picture('gooten-blanks/7-fedcba9876543210fedc', side, memo2), /^https:\/\/res\.cloudinary\.com\//);
  const side2 = (u) => ({ W: 10, H: 10, bg: u, overlays: [] });
  await assert.rejects(store.picture('gooten-blanks/7-x', side2('https://evil.example.com/a.png')), /Gooten host/);
  await assert.rejects(store.picture('gooten-blanks/7-x', side2('https://gooten.com.evil.net/a.png')), /Gooten host/);
  await assert.rejects(store.picture('gooten-blanks/7-x', { ...side, overlays: [{ url: 'https://evil.example.com/o.png', box: side.overlays[0].box }] }), /Gooten host/);
  await assert.rejects(store.picture('gooten-blanks/7-x', side2('https://anyone.azureedge.net/a.png')), /Gooten host/);
  const cols = GD.productColumns({ name: 'Mugs', sizes: [{ label: 'x', key: 'k', colours: [{ label: 'W', sku: 'S', stages: { front: {} } }] }] });
  const h = cols.stages;
  await assert.rejects(store.save(7, cols, { thumb: 't', description: 'd' }), (e) => /could not be confirmed/.test(e.message) && e.maybeWritten === true);
  rows = [{ id: '501', stages: h, variations: cols.variations }, { id: '502', stages: h, variations: cols.variations }];
  await assert.rejects(store.save(7, cols, { thumb: 't', description: 'd' }), /more than one/);
  rows = [{ id: '501', stages: h, variations: 'older' }];
  await assert.rejects(store.save(7, cols, { thumb: 't', description: 'd' }), /could not be confirmed/, 'changed in between: said, never taken as written');
  rows = [{ id: '501', stages: h, variations: cols.variations }];
  assert.strictEqual(await store.save(7, cols, { thumb: 't', description: 'd' }), 501);
  const w = db.find((x) => x.startsWith('START TRANSACTION;'));
  assert.ok(w === undefined, 'the lock comes first');
  const w2 = db.find((x) => x.startsWith("DO JSON_EXTRACT(IF(GET_LOCK('jt-gooten-blank-7', 20) = 1, '1', 'no lock'), '$');"));
  assert.ok(w2 && /START TRANSACTION;/.test(w2) && /COMMIT;\nDO RELEASE_LOCK\('jt-gooten-blank-7'\);$/.test(w2), 'one transaction under a named lock');
  assert.strictEqual(GD.designerStore({ cloudinary, mysql, url: 'mysql://x', cloudReady: true, client: false }).ready(), false, 'no mysql client: refused before uploads');
  /* This shop's products carry an EMPTY author (the designer's vendor id):
     that is a real value and must be accepted, NULL is read as '' too. */
  const authorSql = db.filter((x) => /^SELECT author, COUNT/.test(x));
  assert.ok(authorSql.length && !/author<>''/.test(authorSql[0]) && /author IS NOT NULL GROUP BY author ORDER BY n DESC/.test(authorSql[0]), 'the most common non-NULL author, empty allowed');
  const empty = GD.designerStore({ cloudinary, url: 'mysql://x', cloudReady: true,
    mysql: async (u, sql) => (/^SELECT author, COUNT/.test(sql) ? [{ author: '' }] : /^SELECT id, stages/.test(sql) ? rows : /^SELECT variations/.test(sql) ? [] : null) });
  assert.strictEqual(await empty.save(7, cols, { thumb: 't', description: 'd' }), 501);
  const none = GD.designerStore({ cloudinary, url: 'mysql://x', cloudReady: true, mysql: async () => [] });
  await assert.rejects(none.save(7, cols, { thumb: 't', description: 'd' }), /author/);
});

/* June, 2027-01-01: Ely sizes the print area in the designer. Adding the
   product again must not undo it. */
test('a print area placed by hand is kept when the product is added again, and named when it cannot be', async () => {
  const { enjson } = require('../tools/lib/db');
  const side = (bg, print) => ({ name: 'Front', W: 4000, H: 4000, bg, overlays: [], print });
  const box = { x1: 500, y1: 1250, x2: 3500, y2: 2750 };   // 3000 x 1500: 375 x 187.5 on the page
  const build = (pic = 'a.png', print = box) => GD.productColumns({ name: 'Mat', sizes: [
    { label: 'Small', key: 's', colours: [{ label: 'White', sku: 'S-W', stages: GD.stagesOf([side(CDN + 'a', print)], [`https://x/${pic}`]) }] },
    { label: 'Large', key: 'l', colours: [{ label: 'White', sku: 'L-W', stages: GD.stagesOf([side(CDN + 'b', box)], ['https://x/b.png']) }] }] });
  const sidesOf = (cols) => Object.fromEntries(Object.values(dejson(cols.variations).variations).map((v) => [v.sku, v.stages.front]));
  /* As the designer stores it: this box, marked. */
  const byHand = (cols, sku, zone) => { const v = dejson(cols.variations);
    for (const x of Object.values(v.variations)) if (x.sku === sku) { Object.assign(x.stages.front.edit_zone, zone); x.stages.front.hand_placed = true; }
    return { variations: enjson(v) }; };
  const placed = byHand(build(), 'S-W', { width: 200, height: 100, left: 10, top: -20 });

  const same = GD.keepPlaced(build(), placed);
  assert.deepStrictEqual([same.kept, same.moved], [1, []]);
  assert.deepStrictEqual(sidesOf(same.cols)['S-W'].edit_zone, { width: 200, height: 100, left: 10, top: -20, radius: '0' });
  assert.strictEqual(sidesOf(same.cols)['S-W'].hand_placed, true, 'still marked, for the time after');
  assert.deepStrictEqual(sidesOf(same.cols)['L-W'], sidesOf(build())['L-W'], 'the other size is as Gooten gives it');
  assert.deepStrictEqual(dejson(same.cols.stages).front, sidesOf(same.cols)['S-W'], 'the product opens on the same box');

  const v = dejson(placed.variations);
  for (const x of Object.values(v.variations)) delete x.stages.front.gooten_px;
  assert.strictEqual(GD.keepPlaced(build(), { variations: enjson(v) }).kept, 1, 'a product from before gooten_px (every live one, 2027-01-01)');

  const pic = GD.keepPlaced(build('new.png'), placed);
  assert.deepStrictEqual([pic.kept, pic.moved], [0, ['S-W']], 'a new picture: the box meant the old one');
  assert.strictEqual(sidesOf(pic.cols)['S-W'].edit_zone.width, 375, 'Gooten’s own box');
  const shape = GD.keepPlaced(build('a.png', { ...box, y2: 3250 }), placed);
  assert.deepStrictEqual([shape.kept, shape.moved], [0, ['S-W']], 'a new print shape would stretch designs');
  assert.deepStrictEqual(GD.keepPlaced(build(), byHand(build(), 'S-W', { width: 200, height: 200 })).moved, ['S-W'], 'a box of another shape is never kept');

  /* A size not read this time (Gooten was slow, or dropped it). */
  const onlyLarge = GD.productColumns({ name: 'Mat', sizes: [{ label: 'Large', key: 'l', colours: [{ label: 'White', sku: 'L-W', stages: GD.stagesOf([side(CDN + 'b', box)], ['https://x/b.png']) }] }] });
  assert.deepStrictEqual(GD.keepPlaced(onlyLarge, placed).moved, ['S-W'], 'gone from the rebuild: named, never silent');

  const fresh = build();
  for (const old of [undefined, { variations: '' }, { variations: 'not readable' }, { variations: build().variations }]) {
    assert.strictEqual(GD.keepPlaced(fresh, old).cols, fresh, 'nothing placed by hand: written as built');
  }

  /* Through the save itself: read before the write, written, and named. */
  const sent = []; let old = placed;
  const store = GD.designerStore({ cloudinary: {}, url: 'mysql://x', cloudReady: true, mysql: async (u, sql) => {
    sent.push(sql);
    if (/^SELECT author/.test(sql)) return [{ author: '' }];
    if (/^SELECT variations/.test(sql)) return [old];
    const up = sent.find((x) => /^DO JSON_EXTRACT/.test(x));
    return /^SELECT id, stages/.test(sql) ? [{ id: '9', stages: /stages='([^']+)'/.exec(up)[1], variations: /variations='([^']+)'/.exec(up)[1] }] : null;
  } });
  assert.strictEqual(await store.save(7, build(), { thumb: 't', description: 'd' }), 9);
  assert.ok(sent[2].includes(same.cols.variations) && sent[2].includes(same.cols.stages), 'the kept box is what is written');
  assert.ok(sent[2].includes(`AND supplier_style_id=7 AND variations='${placed.variations}';`), 'only over the row it was made from, so a box saved in between is never lost');
  sent.length = 0; old = placed;
  const moved = [];
  await store.save(7, build('new.png'), { thumb: 't', description: 'd', moved });
  assert.deepStrictEqual(moved, ['S-W']);
});

test('masks are told by their own folder or file, and option values may hold commas', () => {
  assert.strictEqual(GD.isMask(CDN + 'Masks/Accent_Mugs-Mask.png'), true);
  assert.strictEqual(GD.isMask(CDN + 'Overlays/Accent_Clip.png'), true);
  assert.strictEqual(GD.isMask('https://az412349.cdn.gooten.com/product-facemasks/Overlays/Black.png'), false);
  assert.deepStrictEqual(GD.optionPairs('Color: Black, White, Size: 11 oz'), [['Color', 'Black, White'], ['Size', '11 oz']]);
});

test('picture ids are stable per picture set and per product', () => {
  assert.strictEqual(GD.pictureId(7, 'a', ['b']), GD.pictureId(7, 'a', ['b']));
  assert.notStrictEqual(GD.pictureId(7, 'a', ['b']), GD.pictureId(7, 'a', []));
  assert.match(GD.pictureId(7, 'a', []), /^gooten-blanks\/7-[0-9a-f]{20}$/);
});

test('Add to designer route: every size and colour read, each its own picture, sizes never merged, a colour that fails named; refuses cleanly', async () => {
  const O = require('../tools/lib/gooten-orders');
  const routes = {};
  const app = { get: () => {}, post: (p, ...h) => { routes[p] = h[h.length - 1]; } };
  /* Each colour's template is MUG with its own rim overlay; the 15 oz red one cannot be read. */
  const tpl = (sku) => { const t = JSON.parse(JSON.stringify(MUG)); t.Options[0].Spaces[0].Layers[3].OverlayImageUrl = `${CDN}Overlays/New/${sku}.png`; return t; };
  const asked = [];
  const fetcher = async (u) => {
    u = String(u);
    if (u.includes('catalog.json')) return { status: 200, ok: true, json: async () => ({ 'product-catalog': [{ name: 'Mugs', items: [{ type: 'product', product_id: 186, name: 'Accent Mugs' }] }] }) };
    if (u.includes('producttemplates')) {
      const sku = new URL(u).searchParams.get('sku');
      asked.push(sku);
      if (sku === 'Mug15oz-Red') return { status: 200, ok: true, json: async () => ({ HadError: true, Errors: [{ ErrorMessage: 'No template' }] }) };
      return { status: 200, ok: true, json: async () => tpl(sku) };
    }
    return { status: 200, ok: true, json: async () => ({ ProductVariants: [
      { Sku: 'Mug11oz-Black', Options: [{ Name: 'Size', Value: '11 oz' }, { Name: 'Accent Color', Value: 'Black' }] },
      { Sku: 'Mug11oz-Red', Options: [{ Name: 'Size', Value: '11 oz' }, { Name: 'Accent Color', Value: 'Red' }] },
      { Sku: 'Mug15oz-Black', Options: [{ Name: 'Size', Value: '15 oz' }, { Name: 'Accent Color', Value: 'Black' }] },
      { Sku: 'Mug15oz-Red', Options: [{ Name: 'Size', Value: '15 oz' }, { Name: 'Accent Color', Value: 'Red' }] }] }) };
  };
  const saved = [], pics = [];
  let ready = true;
  const designer = { ready: () => ready, picture: async (id, side, memo) => { pics.push([id, side, memo]); return `https://res.cloudinary.com/c/image/upload/c_limit,w_1600/${id}.png`; },
    save: async (pid, cols, meta) => { saved.push([pid, cols, meta]); return 777; } };
  O.registerGooten(app, { pool: {}, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: String,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true,
    env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' }, fetcher, designer });
  const run = async (body) => { const out = {}; const res = { status(c) { out.status = c; return res; }, send(b) { out.html = b; return res; } }; await routes['/admin/gooten/designer']({ body }, res); return out; };
  let r = await run({ product: '186' });
  assert.strictEqual(r.status, 200);
  assert.match(r.html, /editor\.php\?product_base=777/);
  assert.deepStrictEqual(asked.sort(), ['Mug11oz-Black', 'Mug11oz-Red', 'Mug15oz-Black', 'Mug15oz-Red'], 'every colour of every size is read');
  assert.strictEqual(saved.length, 1); assert.strictEqual(saved[0][0], 186); assert.strictEqual(saved[0][1].name, 'Accent Mugs');
  assert.strictEqual(saved[0][2].keepName, false);
  const a = dejson(saved[0][1].attributes), v = dejson(saved[0][1].variations);
  assert.deepStrictEqual(a.GTPL.values.options.map((o) => o.title), ['11 oz', '15 oz'], 'two sizes on the same canvas stay two choices: each has its own price');
  assert.deepStrictEqual(a.GCOL.values.options.map((o) => o.title), ['Black', 'Red']);
  const { picked } = GD.pickSkus(G.variantRows({ ProductVariants: [
    { Sku: 'Mug11oz-Black', Options: [{ Name: 'Size', Value: '11 oz' }, { Name: 'Accent Color', Value: 'Black' }] },
    { Sku: 'Mug15oz-Black', Options: [{ Name: 'Size', Value: '15 oz' }, { Name: 'Accent Color', Value: 'Black' }] }] }));
  assert.deepStrictEqual(Object.values(v.variations).map((x) => [x.sku, x.gooten_size]),
    [['Mug11oz-Black', picked[0].key], ['Mug11oz-Red', picked[0].key], ['Mug15oz-Black', picked[1].key]], 'each carries its SKU and the size key prices are stored under');
  const red = Object.values(v.variations).find((x) => x.sku === 'Mug11oz-Red');
  assert.match(red.stages.front.image, new RegExp(GD.pictureId(186, MUG.Options[0].Spaces[0].Layers[0].BackgroundImageUrl, [{ url: `${CDN}Overlays/New/Mug11oz-Red.png`, box: { x1: 0, y1: 0, x2: 3660, y2: 1200 } }]).replace('/', '\\/')),
    'the red colour shows the red rim');
  assert.ok(pics.every(([, , memo]) => memo === pics[0][2] && memo instanceof Map), 'one blank memo for the whole Add');
  assert.match(r.html, /2 sizes and 3 size-and-color choices/);
  assert.match(r.html, /15 oz, Red \(Mug15oz-Red\): No template/, 'a colour that failed is named');
  assert.strictEqual(saved[0][2].thumb, dejson(saved[0][1].stages).front.image);
  assert.strictEqual((await run({ product: 'x' })).status, 400);
  ready = false;
  r = await run({ product: '186' });
  assert.strictEqual(r.status, 503); assert.strictEqual(saved.length, 1, 'nothing written when the designer is unreachable');
  ready = true;
  designer.save = async () => { throw new Error('boom'); };
  r = await run({ product: '186' });
  assert.strictEqual(r.status, 500); assert.match(r.html, /not written/);
  designer.save = async () => { const e = new Error('boom'); e.maybeWritten = true; throw e; };
  r = await run({ product: '186' });
  assert.match(r.html, /may have been written/);
});

test('Add to designer route: past its time budget it reads no more, keeps what it has, and says so', async () => {
  const O = require('../tools/lib/gooten-orders');
  const routes = {};
  const app = { get: () => {}, post: (p, ...h) => { routes[p] = h[h.length - 1]; } };
  const tpl = (sku) => { const t = JSON.parse(JSON.stringify(MUG)); t.Options[0].Spaces[0].Layers[3].OverlayImageUrl = `${CDN}Overlays/New/${sku}.png`; return t; };
  const colours = ['Black', 'Red', 'Blue', 'Green', 'Pink', 'Gold'];
  const realNow = Date.now;
  let skew = 0;
  const asked = [];
  const fetcher = async (u) => {
    u = String(u);
    if (u.includes('catalog.json')) return { status: 200, ok: true, json: async () => ({ 'product-catalog': [] }) };
    if (u.includes('producttemplates')) {
      asked.push(new URL(u).searchParams.get('sku'));
      skew = GD.READ_BUDGET_MS + 1;                                   // the first batch of reads uses up the time
      return { status: 200, ok: true, json: async () => tpl(new URL(u).searchParams.get('sku')) };
    }
    return { status: 200, ok: true, json: async () => ({ ProductVariants: colours.map((c) => ({ Sku: `Mug11oz-${c}`, Options: [{ Name: 'Size', Value: '11 oz' }, { Name: 'Accent Color', Value: c }] })) }) };
  };
  const saved = [];
  const designer = { ready: () => true, picture: async (id) => `https://res.cloudinary.com/c/image/upload/c_limit,w_1600/${id}.png`,
    save: async (pid, cols, meta) => { saved.push([pid, cols, meta]); return 778; } };
  O.registerGooten(app, { pool: {}, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: String,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true,
    env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' }, fetcher, designer });
  Date.now = () => realNow() + skew;
  try {
    const out = {};
    const res = { status(c) { out.status = c; return res; }, send(b) { out.html = b; return res; } };
    await routes['/admin/gooten/designer']({ body: { product: '186' } }, res);
    assert.strictEqual(out.status, 200);
    assert.strictEqual(asked.length, 4, 'one batch of four reads, then the clock stops the rest');
    assert.strictEqual(dejson(saved[0][1].attributes).GCOL.values.options.length, 4, 'what was read is added');
    assert.match(out.html, /2 more colors were left out to keep this under a minute; press Add again to read more/);
  } finally { Date.now = realNow; }
});

test('mysqlAsync: a refusal carries the MySQL error line (needs a local client; skipped without one)', { skip: !require('../tools/lib/db').MYSQL }, async () => {
  const db = require('../tools/lib/db');
  await assert.rejects(db.mysqlAsync('mysql://u:secret@127.0.0.1:1/x', 'SELECT 1;', { timeoutMs: 8000 }),
    (e) => /^mysql failed: exit \d+: ERROR \d+/.test(e.message) && !e.message.includes('secret'));
});

test('pictures that match: a colour Gooten gives another colour’s picture is left out (owner, 2026-12-07)', () => {
  const C = 'https://az412349.cdn.gooten.com/';
  const side = (bg, ...ov) => [{ name: 'Default', W: 3660, H: 1200, bg: C + bg, overlays: ov.map((u) => ({ url: C + u, box: { x1: 0, y1: 0, x2: 3660, y2: 1200 } })), print: { x1: 1, y1: 1, x2: 2, y2: 2 } }];
  assert.deepStrictEqual([...GD.colourWords('White With Blue Accents')], ['white', 'blue']);
  assert.deepStrictEqual([...GD.colourWords('Accent-Mugs_Overlay_CambridgeBlue.png')], ['blue'], 'camel case is split');
  assert.deepStrictEqual([...GD.colourWords('Heather Grey')], ['gray']);
  assert.deepStrictEqual([...GD.colourWords('Dye Sublimation')], []);
  /* Live answers 2026-12-07. */
  const white = side('product-metallicmugs/Backgrounds/MetallicMugs_White_Background.png', 'product-metallicmugs/Overlays/MetallicMugs_White_Overlay.png');
  assert.match(GD.wrongColour('Gold', white), /the white one, so it would not show Gold/, 'metallic gold on the white mug');
  const coral = side('product-velveteenblankets/Backgrounds/Velveteen_Coral_Background_50x60.png', 'product-fleecesherpablankets/Overlays/50x60_Medium_Fleece_Throw_Sherpa_Overlay_copy_newOverlay.png');
  /* Measured 2026-12-26: that "coral" background is plain white, so the
     sherpa's white SKUs keep it and its tan SKUs (same file) are left out. */
  assert.strictEqual(GD.wrongColour('White', coral), null, 'the sherpa’s white blanket on Gooten’s misnamed white picture');
  assert.match(GD.wrongColour('Tan', coral), /the white one, so it would not show Tan/, 'tan has no picture of its own');
  const coral6080 = side('product-velveteenblankets/Backgrounds/Velveteen_Coral_Background_60x80.png', 'product-fleecesherpablankets/Overlays/60x80_Large_Medium_Fleece_Throw_Sherpa_Overlay_newOverlay.png');
  assert.strictEqual(GD.wrongColour('White', coral6080), null);
  assert.strictEqual(GD.wrongColour('Coral', side('product-velveteenblankets/Backgrounds/Velveteen_Coral_Background_50x60.png', 'product-velveteenblankets/Overlays/Velveteen_Coral_Overlay.png')), null,
    'a coral blanket whose own overlay is coral still shows coral on that white background');
  assert.strictEqual(GD.wrongColour('Coral', side('product-velveteenblankets/Backgrounds/Velveteen_Coral_Background_40x50.png')), null, 'another coral file still reads as coral');
  assert.deepStrictEqual(GD.pictureMismatches([{ label: 'White', sides: coral }, { label: 'Tan', sides: coral }]),
    [null, 'Gooten’s picture for it is the white one, so it would not show Tan'], 'the sherpa 50x60: white kept, tan left out');
  const blue = side('product-accentmugs/Backgrounds/Accent-Mug_Background.png', 'product-accentmugs/Overlays/New/Accent-Mugs_Overlay_CambridgeBlue.png');
  assert.strictEqual(GD.wrongColour('White With Blue Accents', blue), null, 'an accent mug shows its own rim');
  assert.strictEqual(GD.wrongColour('Standard', white), null, 'a label naming no colour decides nothing');
  assert.strictEqual(GD.wrongColour('Gold', side('p/Mug_Background.png')), null, 'files naming no colour decide nothing');
  assert.strictEqual(GD.wrongColour('White', white), null);
  /* One size's colours: wrong pictures out; one shared picture shows one colour only. */
  const plain = side('p/Tote_Background.png');
  const three = GD.pictureMismatches([{ label: 'White', sides: white }, { label: 'Gold', sides: white }, { label: 'Silver', sides: white }]);
  assert.strictEqual(three[0], null, 'white keeps the white picture');
  assert.match(three[1], /the white one, so it would not show Gold/);
  assert.match(three[2], /the white one, so it would not show Silver/);
  const shared = GD.pictureMismatches([{ label: 'Natural', sides: plain }, { label: 'Black', sides: plain }]);
  assert.strictEqual(shared[0], null, 'the first (white first) keeps the picture');
  assert.match(shared[1], /same picture as Natural, so it would not show Black/);
  assert.deepStrictEqual(GD.pictureMismatches([{ label: 'White, Dye Sublimation', sides: plain }, { label: 'White, UV', sides: plain }]), [null, null],
    'choices differing only in decoration technique share a picture rightly');
  assert.deepStrictEqual(GD.pictureMismatches([{ label: 'White With Red Accents', sides: side('a/BG.png', 'a/Overlay_Red.png') }, { label: 'White With Blue Accents', sides: blue }]), [null, null]);
  /* Code review 2026-12-08: a label naming no colour shares a picture rightly. */
  assert.deepStrictEqual(GD.pictureMismatches([{ label: 'White', sides: plain }, { label: 'Dye Sublimation', sides: plain }]), [null, null]);
  assert.deepStrictEqual(GD.pictureMismatches([{ label: 'Walnut', sides: plain }, { label: 'Ecru', sides: plain }]).map((x) => !!x), [false, true],
    'colour names seen in the owner’s picks are colours');
  /* Live 2026-12-08: the white Marka Copper tumbler's files name the product, not a colour. */
  const tumbler = side('product-markacoppertumblerswithstainlesssteelstraw/Background/MarkaCopperVacuumTumbler20oz_Background.png',
    'product-markacoppertumblerswithstainlesssteelstraw/Overlay/MarkaCopperVacuumTumbler20oz_Overlay.png');
  assert.deepStrictEqual([...GD.pictureColours(tumbler)], []);
  assert.strictEqual(GD.wrongColour('White', tumbler), null);
  const black = side('product-markacoppertumblerswithstainlesssteelstraw/Background/MarkaCopperVacuumTumbler20oz_Black_Background.png');
  assert.strictEqual(GD.wrongColour('Black', black), null);
  assert.match(GD.wrongColour('White', black), /the black one/, 'a colour still counts when the folder does not hold it');
  assert.deepStrictEqual([...GD.pictureColours(side('product-x/%E0%A4%A.png'))], [], 'a malformed address names nothing');
});

test('Add to designer route: a colour whose Gooten picture is another colour’s is left out and named; none left: nothing added', async () => {
  const O = require('../tools/lib/gooten-orders');
  const routes = {};
  const app = { get: () => {}, post: (p, ...h) => { routes[p] = h[h.length - 1]; } };
  /* Live 2026-12-07: every Metallic Mug colour gets the white mug's files. */
  const tpl = () => { const t = JSON.parse(JSON.stringify(MUG)); const L = t.Options[0].Spaces[0].Layers;
    L[0].BackgroundImageUrl = 'https://az412349.cdn.gooten.com/product-metallicmugs/Backgrounds/MetallicMugs_White_Background.png';
    L[3].OverlayImageUrl = 'https://az412349.cdn.gooten.com/product-metallicmugs/Overlays/MetallicMugs_White_Overlay.png'; return t; };
  let colours = ['White', 'Gold', 'Pink'], failTemplates = false;
  const fetcher = async (u) => {
    u = String(u);
    if (u.includes('catalog.json')) return { status: 200, ok: true, json: async () => ({ 'product-catalog': [] }) };
    if (u.includes('producttemplates')) return failTemplates ? { status: 404, ok: false, json: async () => ({}), text: async () => '' } : { status: 200, ok: true, json: async () => tpl() };
    return { status: 200, ok: true, json: async () => ({ ProductVariants: colours.map((c) => ({ Sku: `MetallicMug-${c}-11oz`, Options: [{ Name: 'Size', Value: '11 oz' }, { Name: 'Color', Value: c }] })) }) };
  };
  const saved = [];
  const designer = { ready: () => true, picture: async (id) => `https://res.cloudinary.com/c/image/upload/c_limit,w_1600/${id}.png`,
    save: async (pid, cols, meta) => { saved.push([pid, cols, meta]); return 779; } };
  O.registerGooten(app, { pool: {}, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: String,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true,
    env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' }, fetcher, designer });
  const run = async () => { const out = {}; const res = { status(c) { out.status = c; return res; }, send(b) { out.html = b; return res; } }; await routes['/admin/gooten/designer']({ body: { product: '382' } }, res); return out; };
  let r = await run();
  assert.strictEqual(r.status, 200);
  const a = dejson(saved[0][1].attributes);
  assert.strictEqual(a.GCOL, undefined, 'only White is left, so there is no colour choice to make');
  assert.deepStrictEqual(Object.values(dejson(saved[0][1].variations).variations).map((x) => x.sku), ['MetallicMug-White-11oz']);
  assert.match(r.html, /11 oz, Gold \(MetallicMug-Gold-11oz\): Gooten’s picture for it is the white one, so it would not show Gold/);
  assert.match(r.html, /11 oz, Pink \(MetallicMug-Pink-11oz\): Gooten’s picture for it is the white one/);
  colours = ['Gold', 'Silver'];
  r = await run();
  assert.strictEqual(r.status, 422);
  assert.match(r.html, /None of this product’s colors has a Gooten picture that shows it/);
  assert.match(r.html, /Silver \(MetallicMug-Silver-11oz\): Gooten’s picture for it is the white one/);
  assert.strictEqual(saved.length, 1, 'nothing written');
  /* Every template read failing is said as that, not as a picture problem. */
  failTemplates = true;
  r = await run();
  assert.strictEqual(r.status, 422);
  assert.match(r.html, /None of this product’s templates had a blank picture and a print area/);
  assert.doesNotMatch(r.html, /colors has a Gooten picture/);
  assert.strictEqual(saved.length, 1, 'nothing written');
});

/* Owner, 2026-12-14: "I added one and it gave an error" = Cloudinary's Free
   plan refused a 34.5 megapixel Gooten blank ("Maximum image size is 25
   Megapixels. Requested 34.5 Megapixels") and the whole Add failed. */
test('store: a blank Cloudinary refuses as too big is fetched from Gooten, shrunk, sent as a PNG, and its overlays placed on the shrunk size', async () => {
  const P = require('../tools/lib/png-shrink');
  const wide = await P.encode({ width: 2500, height: 10, rgba: Buffer.alloc(2500 * 10 * 4, 200) });
  const REFUSED = { message: 'Maximum image size is 25 Megapixels. Requested 34.5 Megapixels', http_code: 400 };
  const calls = [], fetched = [];
  let refuse = () => false;
  const cloudinary = { uploader: { upload: async (src, o) => {
    calls.push([src, o]);
    if (refuse(src, o)) throw REFUSED;                                  // the SDK rejects with a plain object
    const width = src.startsWith('data:image/png;base64,') ? Buffer.from(src.split(',')[1], 'base64').readUInt32BE(16) : 2745;
    return { public_id: o.public_id, width, secure_url: `https://res.cloudinary.com/c/image/upload/v1/${o.public_id}.png` };
  } } };
  let file = wide;
  const fetchImpl = async (u, o) => { fetched.push([u, o]); return { ok: true, status: 200, headers: new Map([['content-length', String(file.length)]]), body: [file] }; };
  const store = GD.designerStore({ cloudinary, mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl });
  const side = { W: 3660, H: 1200, bg: CDN + 'bg.png', overlays: [{ url: CDN + 'ov.png', box: { x1: 100, y1: 40, x2: 1930, y2: 640 } }] };
  refuse = (src, o) => src === side.bg && /-bg-/.test(o.public_id);
  const out = await store.picture('gooten-blanks/7-0123456789abcdef0123', side, new Map());
  assert.strictEqual(out, 'https://res.cloudinary.com/c/image/upload/c_limit,w_1600/v1/gooten-blanks/7-0123456789abcdef0123.png');
  assert.deepStrictEqual(fetched.map(([u, o]) => [u, o.redirect]), [[side.bg, 'manual']], 'only the refused picture is fetched, from Gooten; redirects are checked by hand');
  const bgCopy = calls.find(([src]) => src.startsWith('data:image/png;base64,'));
  assert.match(bgCopy[1].public_id, /^gooten-blanks\/7-bg-[0-9a-f]{20}$/, 'the shrunk copy keeps the blank’s own name');
  assert.strictEqual(Buffer.from(bgCopy[0].split(',')[1], 'base64').readUInt32BE(16), 1250, '2500px shrunk by a box of 2');
  /* 1250px copy on a 3660 canvas. */
  const k = 1250 / 3660;
  const flat = calls[calls.length - 1];
  assert.deepStrictEqual(flat[1].transformation, [
    { overlay: 'gooten-blanks:7-0123456789abcdef0123-o1', width: Math.round(1830 * k), height: Math.round(600 * k), crop: 'scale' },
    { flags: 'layer_apply', gravity: 'north_west', x: Math.round(100 * k), y: Math.round(40 * k) }]);
  assert.strictEqual(flat[0], `https://res.cloudinary.com/c/image/upload/v1/${bgCopy[1].public_id}.png`, 'flattened from the shrunk copy, not Gooten’s refused file');
  assert.ok(calls.every(([, o]) => o.overwrite === false));

  /* A re-Add: Cloudinary hands back the shrunk copy it holds without a word,
     then refuses Gooten's file for the flattened picture: tried from the copy. */
  calls.length = 0; fetched.length = 0;
  refuse = (src, o) => src === side.bg && !!o.transformation;
  await store.picture('gooten-blanks/7-0123456789abcdef0123', side, new Map());
  assert.deepStrictEqual(calls.filter(([, o]) => o.transformation).map(([src]) => src.startsWith(CDN) ? 'gooten' : 'copy'), ['gooten', 'copy']);
  assert.strictEqual(fetched.length, 0);

  /* Not a PNG: the colour is left out (PictureTooBig), with Cloudinary's words. */
  refuse = (src, o) => src === side.bg && /-bg-/.test(o.public_id);
  file = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  fetched.length = 0;
  const jpgMemo = new Map();
  await assert.rejects(store.picture('gooten-blanks/7-aaaaaaaaaaaaaaaaaaaa', side, jpgMemo),
    (e) => e instanceof GD.PictureTooBig && /not a PNG/.test(e.message) && /34\.5 Megapixels/.test(e.message));
  await assert.rejects(store.picture('gooten-blanks/7-bbbbbbbbbbbbbbbbbbbb', side, jpgMemo), GD.PictureTooBig);
  assert.strictEqual(fetched.length, 1, 'the size’s next colour is not fetched and refused all over again');
  /* Over 100 MB: not read at all. */
  fetched.length = 0;
  const huge = async (u, o) => { fetched.push(u); return { ok: true, status: 200, headers: new Map([['content-length', String(101 * 1024 * 1024)]]), body: [] }; };
  await assert.rejects(GD.designerStore({ cloudinary, mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl: huge }).picture('gooten-blanks/7-x', side, new Map()),
    (e) => e instanceof GD.PictureTooBig && /over 100 MB/.test(e.message));
  /* A redirect to another Gooten host is followed; one off Gooten is refused. */
  const hop = (to) => async (u, o) => { fetched.push(u); return u === side.bg
    ? { ok: false, status: 302, headers: new Map([['location', to]]), body: [] }
    : { ok: true, status: 200, headers: new Map(), body: [wide] }; };
  fetched.length = 0;
  const viaGooten = GD.designerStore({ cloudinary, mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl: hop('https://gtnadminassets.blob.core.windows.net/x/bg.png') });
  assert.match(await viaGooten.picture('gooten-blanks/7-cccccccccccccccccccc', side, new Map()), /^https:\/\/res\.cloudinary\.com\//);
  assert.deepStrictEqual(fetched, [side.bg, 'https://gtnadminassets.blob.core.windows.net/x/bg.png']);
  fetched.length = 0;
  const offGooten = GD.designerStore({ cloudinary, mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl: hop('http://169.254.169.254/latest/meta-data') });
  await assert.rejects(offGooten.picture('gooten-blanks/7-dddddddddddddddddddd', side, new Map()), (e) => /not on a Gooten host/.test(e.message) && !(e instanceof GD.PictureTooBig));
  assert.deepStrictEqual(fetched, [side.bg], 'the address it points at is never asked for');
  /* Past the Add's clock nothing is fetched or shrunk: the colour waits for the next press. */
  fetched.length = 0;
  await assert.rejects(store.picture('gooten-blanks/7-eeeeeeeeeeeeeeeeeeee', side, new Map(), Date.now() - 1),
    (e) => e instanceof GD.PictureTooBig && /no time left to shrink it: press Add again/.test(e.message));
  assert.strictEqual(fetched.length, 0);
  /* Cloudinary's other shape, { error: { message } }, is read too. */
  file = wide;
  refuse = () => false;
  const shaped = GD.designerStore({ cloudinary: { uploader: { upload: async (src, o) => {
    if (src === side.bg && /-bg-/.test(o.public_id)) throw { error: { message: REFUSED.message } };
    return cloudinary.uploader.upload(src, o);
  } } }, mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl });
  fetched.length = 0;
  await shaped.picture('gooten-blanks/7-ffffffffffffffffffff', side, new Map());
  assert.strictEqual(fetched.length, 1, 'shrunk');
  /* The colour laid on is refused even from our own copy: that colour is left out, named. */
  refuse = (src, o) => !!o.transformation;
  await assert.rejects(store.picture('gooten-blanks/7-abababababababababab', side, new Map()),
    (e) => e instanceof GD.PictureTooBig && /with the color laid on is too big/.test(e.message));
  refuse = () => false;
  /* Any other refusal is passed on as it was, and nothing is fetched. */
  fetched.length = 0;
  refuse = () => false;
  const flaky = GD.designerStore({ cloudinary: { uploader: { upload: async () => { throw new Error('Cloudinary 503'); } } }, mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl });
  await assert.rejects(flaky.picture('gooten-blanks/7-x', side, new Map()), (e) => !(e instanceof GD.PictureTooBig) && /503/.test(e.message));
  assert.strictEqual(fetched.length, 0);
});

test('Add to designer route: a colour whose picture is too big is left out and named, the rest added; all too big: nothing added; any other failure: nothing written', async () => {
  const O = require('../tools/lib/gooten-orders');
  const routes = {};
  const app = { get: () => {}, post: (p, ...h) => { routes[p] = h[h.length - 1]; } };
  const tpl = (sku) => { const t = JSON.parse(JSON.stringify(MUG)); t.Options[0].Spaces[0].Layers[3].OverlayImageUrl = `${CDN}Overlays/New/${sku}.png`; return t; };
  const fetcher = async (u) => {
    u = String(u);
    if (u.includes('catalog.json')) return { status: 200, ok: true, json: async () => ({ 'product-catalog': [{ name: 'Mugs', items: [{ type: 'product', product_id: 186, name: 'Accent Mugs' }] }] }) };
    if (u.includes('producttemplates')) return { status: 200, ok: true, json: async () => tpl(new URL(u).searchParams.get('sku')) };
    return { status: 200, ok: true, json: async () => ({ ProductVariants: [
      { Sku: 'Mug11oz-Black', Options: [{ Name: 'Size', Value: '11 oz' }, { Name: 'Accent Color', Value: 'Black' }] },
      { Sku: 'Mug11oz-Red', Options: [{ Name: 'Size', Value: '11 oz' }, { Name: 'Accent Color', Value: 'Red' }] }] }) };
  };
  const saved = [];
  let tooBig = (side) => /Mug11oz-Red/.test(side.overlays.map((o) => o.url).join());
  const designer = { ready: () => true,
    picture: async (id, side) => {
      if (tooBig(side)) throw new GD.PictureTooBig('its Gooten picture is too big for our picture storage (Maximum image size is 25 Megapixels. Requested 34.5 Megapixels) and is not a PNG this page can shrink');
      return `https://res.cloudinary.com/c/image/upload/c_limit,w_1600/${id}.png`;
    },
    save: async (pid, cols, meta) => { saved.push([pid, cols, meta]); return 779; } };
  O.registerGooten(app, { pool: {}, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: () => '', esc: (s) => String(s), money: String,
    quoteCodeRe: /^[A-Z0-9]+$/, SHIP: {}, ART: {}, PHOTOS: {}, shop: {}, mayUse: () => true,
    env: { GOOTEN_RECIPE_ID: 'r', GOOTEN_PARTNER_BILLING_KEY: 'k' }, fetcher, designer });
  const run = async () => { const out = {}; const res = { status(c) { out.status = c; return res; }, send(b) { out.html = b; return res; } }; await routes['/admin/gooten/designer']({ body: { product: '186' } }, res); return out; };
  let r = await run();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(saved.length, 1);
  assert.deepStrictEqual(Object.values(dejson(saved[0][1].variations).variations).map((x) => x.sku), ['Mug11oz-Black'], 'the black one is added without the red');
  assert.match(r.html, /11 oz, Red \(Mug11oz-Red\): its Gooten picture is too big for our picture storage/, 'the red one is named');
  assert.match(saved[0][2].thumb, /^https:\/\/res\.cloudinary\.com\//);
  tooBig = () => true;
  r = await run();
  assert.strictEqual(r.status, 422);
  assert.match(r.html, /No picture of this product could be copied/);
  assert.match(r.html, /Black \(Mug11oz-Black\): its Gooten picture is too big/);
  assert.strictEqual(saved.length, 1, 'nothing written');
  designer.picture = async () => { throw new Error('Cloudinary 503'); };
  r = await run();
  assert.strictEqual(r.status, 500);
  assert.match(r.html, /not written/);
  assert.strictEqual(saved.length, 1, 'a passing failure takes nothing off a product already in the designer');
});

/* Owner, 2026-12-28: "fix the 8 gooten products that failed they dont have a
   designer image". Layers below are Gooten's own answers, read that day. */
const L = (type, print, w, h, z, bg = '', overlay = '') => ({ type, print, box: { x1: 0, y1: 0, x2: w, y2: h }, z, bg, overlay });
const T1 = (...layers) => [{ name: 'Single', isDefault: true, spaces: [{ id: 'a', name: 'Default', layers }] }];
const FLAT = (w, h) => T1(L('Design', false, w, h, 0), L('Image', true, w, h, 1), L('Design', false, w, h, 2), L('Design', false, w, h, 3));

test('flat prints: a metal print with no Gooten picture gets a plain sheet of its own shape; nothing else does', async () => {
  for (const sku of ['MetalPrint_8X10', 'MetalPrint_12X18']) {
    const [s] = GD.sidesOf(FLAT(3075, 2475), sku);
    assert.strictEqual(s.bg, 'plain:3075x2475', sku);
    assert.deepStrictEqual([s.W, s.H, s.overlays, s.print], [3075, 2475, [], { x1: 0, y1: 0, x2: 3075, y2: 2475 }]);
  }
  assert.deepStrictEqual(GD.sidesOf(FLAT(5088, 9504), 'CurtainSheer-50x96-SinglePanel'), [], 'a curtain is not a white rectangle');
  for (const sku of ['Posters-8x10-Semi-Gloss', 'AcrylicPrint_1/4in_8x10']) assert.deepStrictEqual(GD.sidesOf(FLAT(3075, 2475), sku), [], 'made by Signs365');
  assert.deepStrictEqual(GD.sidesOf(FLAT(3075, 2475)), [], 'no SKU: left out, as before');
  const inset = T1(L('Design', false, 3075, 2475, 0), { ...L('Image', true, 0, 0, 1), box: { x1: 50, y1: 50, x2: 3025, y2: 2425 } });
  assert.deepStrictEqual(GD.sidesOf(inset, 'MetalPrint_8X10'), [], 'a print smaller than the sheet is not a plain sheet');
  assert.deepStrictEqual(GD.sidesOf(T1(L('Design', false, 9, 9, 0), L('Image', true, 9, 9, 1), L('Design', false, 9, 9, 2, '', CDN + 'frame.png')), 'MetalPrint_1'), [], 'a frame laid over nothing is not one either');
  assert.strictEqual(GD.pictureColours(GD.sidesOf(FLAT(3075, 2475), 'MetalPrint_8X10')).size, 0, 'the drawn sheet names no colour');
  const png = await GD.plainPng('plain:3075x2475');
  assert.deepStrictEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1600, 1288]);
  const calls = [];
  const store = GD.designerStore({ cloudinary: { uploader: { upload: async (src, o) => { calls.push([src, o]);
    return { public_id: o.public_id, width: 1600, height: 1288, secure_url: `https://res.cloudinary.com/c/image/upload/v1/${o.public_id}.png` }; } } },
  mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl: async () => { throw new Error('nothing to fetch'); } });
  const [side] = GD.sidesOf(FLAT(3075, 2475), 'MetalPrint_8X10');
  assert.match(await store.picture(GD.pictureId(39, side.bg, side.overlays), side), /^https:\/\/res\.cloudinary\.com\/c\/image\/upload\/c_limit,w_1600\/v1\/gooten-blanks\/39-bg-/);
  assert.strictEqual(calls.length, 1);
  assert.match(calls[0][0], /^data:image\/png;base64,/);
});

test('store: a blank or overlay Cloudinary keeps but will not lay on (over 25 megapixels) is laid from its smaller copy', async () => {
  const calls = [];
  const size = { 'bg.jpg': [5088, 8352], 'ov.png': [1000, 1642], 'big.png': [11814, 15990] };
  const cloudinary = { uploader: { upload: async (src, o) => {
    calls.push([src, o]);
    const cut = /c_limit,h_2400,w_2400/.test(src);
    if (o.transformation && !cut) throw { message: 'Maximum image size is 25 Megapixels. Requested 42.5 Megapixels', http_code: 400 };
    const [width, height] = size[src.split('/').pop()] || [1773, 2400];
    return { public_id: o.public_id, width, height, secure_url: `https://res.cloudinary.com/c/image/upload/v1/${o.public_id}.jpg` };
  } } };
  const store = GD.designerStore({ cloudinary, mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl: async () => { throw new Error('nothing to fetch'); } });
  const box = { x1: 0, y1: 0, x2: 5088, y2: 8352 };
  await store.picture('gooten-blanks/263-0123456789abcdef0123', { W: 5088, H: 8352, bg: CDN + 'bg.jpg', overlays: [{ url: CDN + 'ov.png', box }] });
  assert.strictEqual(calls.length, 3, 'blank, overlay, finished: no refused try');
  const [src, o] = calls[2];
  assert.match(src, /\/image\/upload\/c_limit,h_2400,w_2400\/v1\/gooten-blanks\/263-bg-/);
  assert.deepStrictEqual([o.transformation[0].width, o.transformation[0].height], [1462, 2400], 'the overlay covers the smaller copy exactly');
  calls.length = 0;
  await store.picture('gooten-blanks/378-0123456789abcdef0123', { W: 11814, H: 15990, bg: CDN + 'big.png', overlays: [{ url: CDN + 'big.png', box: { x1: 0, y1: 0, x2: 11814, y2: 15990 } }] });
  assert.match(calls[calls.length - 1][1].transformation[0].overlay, /-o1-small$/, 'a big overlay is laid from its small copy too');
  /* The small copy refused: that colour is left out, never the whole Add. Any other failure is passed on. */
  const failing = (err) => GD.designerStore({ cloudinary: { uploader: { upload: async (src, o) => { if (/-small$/.test(o.public_id)) throw err; return cloudinary.uploader.upload(src, o); } } },
    mysql: async () => null, url: 'mysql://x', cloudReady: true, fetchImpl: async () => { throw new Error('nothing to fetch'); } });
  const roll = { W: 11814, H: 15990, bg: CDN + 'big.png', overlays: [{ url: CDN + 'big.png', box: { x1: 0, y1: 0, x2: 11814, y2: 15990 } }] };
  await assert.rejects(failing({ message: 'File size too large. Got 11000000.', http_code: 400 }).picture('gooten-blanks/378-1123456789abcdef0123', roll), GD.PictureTooBig);
  await assert.rejects(failing(new Error('Cloudinary 503')).picture('gooten-blanks/378-2123456789abcdef0123', roll), (e) => !(e instanceof GD.PictureTooBig) && /503/.test(e.message));
  assert.deepStrictEqual(GD.layable({ width: 5000, height: 5000, secure_url: 'https://res.cloudinary.com/c/image/upload/v1/x.png' }).cut, false, '25 megapixels exactly is allowed');
});

test('Gooten hosts: the ornaments’ storage account is one, a look-alike is not', () => {
  assert.ok(GD.gootenPicture('https://printmeeappassets.blob.core.windows.net/product-porcelainornaments/x.png'));
  for (const u of ['http://printmeeappassets.blob.core.windows.net/x.png', 'https://evil.blob.core.windows.net/x.png', 'https://xprintmeeappassets.blob.core.windows.net/x.png',
    'https://printmeeappassets.blob.core.windows.net.evil.com/x.png']) assert.ok(!GD.gootenPicture(u), u);
});
