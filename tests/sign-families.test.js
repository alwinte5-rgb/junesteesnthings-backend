'use strict';

/* Sign families for the designer (tools/lib/sign-families.js) and their products.
 * Run: node --test tests/*.test.js */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../tools/lib/sign-families');
const P = require('../tools/add-sign-products');
const sg = require('../tools/lib/signage');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('every family publishes only its own materials and upgrades', () => {
  const t = F.signsTable();
  assert.deepStrictEqual(Object.keys(t.families).sort(), Object.keys(P.NAMES).sort(), 'one designer product per family');
  for (const [key, fam] of Object.entries(t.families)) {
    const mats = new Set(fam.materials.map((m) => m.key));
    for (const u of fam.upgrades) for (const o of u.only) assert.ok(mats.has(o), `${key}: upgrade ${u.key} names unknown material ${o}`);
  }
  const has = (fam, up) => t.families[fam].upgrades.some((u) => u.key === up);
  assert.ok(has('yard_sign', 'stake') && !has('window_graphic', 'stake'), 'stakes on yard signs only');
  assert.ok(has('window_graphic', 'outside') && t.families.window_graphic.upgrades.find((u) => u.key === 'outside').only.join() === 'cling', 'mounting side on cling only');
  assert.ok(!t.families.rigid_sign.upgrades.find((u) => u.key === 'standoffs').only.includes('foam_s'), 'no standoffs through foamcore');
  assert.deepStrictEqual(Object.keys(t.families.yard_sign.sheet_upgrades).sort(), ['gloss', 'grommets']);
});

test('stock ladders never rise with quantity, never fall under x2, and honour the minimum', () => {
  const t = F.signsTable();
  for (const [key, fam] of Object.entries(t.families)) {
    if (fam.sizing !== 'stock') continue;
    for (const [mat, sizes] of Object.entries(fam.prices)) for (const [size, combos] of Object.entries(sizes)) for (const [combo, lad] of Object.entries(combos)) {
      for (let i = 1; i < lad.length; i++) assert.ok(lad[i][1] <= lad[i - 1][1], `${key} ${mat} ${size} ${combo}: rises at ${lad[i][0]}`);
    }
  }
  const y = t.families.yard_sign.prices['4s'];
  /* 18x12 and 24x18 sell one at a time on 4mm one side (owner, 2026-12-07,
     signage.js YARD_SIGN_SINGLE); everything else on them starts at 10. */
  assert.deepStrictEqual(y['24x18'][''][0], [1, sg.YARD_SIGN_SINGLE['24x18']], '24x18 sells one at a time');
  assert.deepStrictEqual(y['18x12'][''][0], [1, sg.YARD_SIGN_SINGLE['18x12']], '18x12 sells one at a time');
  assert.strictEqual(y['24x18']['gloss'][0][0], 10, 'a sheet upgrade keeps the sheet minimum');
  for (const mat of ['4d', '10s', '10d']) {
    assert.strictEqual(t.families.yard_sign.prices[mat]['24x18'][''][0][0], 10, `${mat} yard signs start at 10`);
  }
  /* The singles' cost, the owner's figures: sticker + blank + 5 minutes. */
  const single = (size) => sg.billableSqft(...size.split('x').map(Number)) * sg.GF_VINYL + sg.AMAZON_CORO_BLANK + (sg.SHOP_RATE * sg.YARD_SIGN_SINGLE_MINUTES) / 60;
  assert.strictEqual(Math.round(single('18x12') * 100) / 100, 13.65);
  assert.strictEqual(Math.round(single('24x18') * 100) / 100, 18.63);
  /* Owner, 2026-10-10: one 36x24 was $125 because one sign paid for the whole
     sheet. A yard-sign minimum is a full sheet (capped at 10), sold in sets
     of a sheet where 2-9 fit. */
  assert.strictEqual(y['36x24'][''][0][0], 4, '36x24 starts at a sheet of 4');
  assert.strictEqual(y['48x36'][''][0][0], 2, '48x36 starts at a sheet of 2');
  assert.strictEqual(y['96x48'][''][0][0], 1, 'a 96x48 is one board');
  for (const [size, step] of [['36x24', 4], ['48x36', 2]]) {
    for (const [q] of y[size]['']) assert.strictEqual(q % step, 0, `${size} bands are whole sheets (${q})`);
    assert.strictEqual(t.families.yard_sign.sizes.find((z) => z.key === size).step, step, `${size} publishes its step`);
  }
  /* Worked example: four 36x24 = one $44 sheet + labour (15 min + 4 x 0.5 min
     at $50/h) = $58.17, x2 = $116.33 -> $29.08 each -> evened up to $30. */
  const lab4 = sg.labourCost('yard_sign', 4);
  assert.strictEqual(Math.round(lab4 * 100) / 100, 14.17, 'labour is in the price');
  assert.strictEqual(y['36x24'][''][0][1], sg.evenUp(((sg.CORO[4].single + lab4) / 4) * sg.MARKUP));
  assert.strictEqual(y['36x24'][''][0][1], 30);
  const at10 = (lad) => lad.find(([q]) => q === 10)[1];
  assert.ok(at10(y['24x18']['gloss']) > at10(y['24x18']['']), 'gloss costs more');
  const cost10 = F.stockLadder('yard_sign', F.FAMILIES.yard_sign, F.FAMILIES.yard_sign.materials[0], 24, 18, '')[0][1] * 10;
  assert.ok(cost10 >= (sg.CORO[4].single + sg.labourCost('yard_sign', 10)) * sg.MARKUP, 'ten small signs carry their sheet x2');
  assert.strictEqual(t.families.yard_sign.freight_by_size['96x48:4s'], 75, 'a full coro board ships oversized');
  assert.strictEqual(t.families.rigid_sign.freight_by_size['96x48:foam_d'], 199, 'a full foam board ships at $199');
});

test('the shop-mounted foam board: 18 x 24 and 20 x 30 only, sticker + board + 5 minutes, x2', () => {
  /* Owner, 2026-12-14/15: a $2.50 blank board with a Signs365 sticker, 20 x 30
     the biggest board; "Make a 18x24 version and a 20x30 version". */
  const t = F.signsTable().families.rigid_sign;
  const p = t.prices.foam_home;
  assert.deepStrictEqual(Object.keys(p).filter((k) => Object.keys(p[k]).length), ['24x18', '30x20'], 'two sizes, nothing bigger than the board');
  const cost = (w, h) => sg.billableSqft(w, h) * sg.GF_VINYL + sg.FOAM_BOARD_BLANK + (sg.SHOP_RATE * sg.FOAM_BOARD_MINUTES) / 60;
  assert.strictEqual(Math.round(cost(24, 18) * 100) / 100, 16.63);
  assert.strictEqual(Math.round(cost(30, 20) * 100) / 100, 21.61);
  assert.deepStrictEqual(p['24x18'][''][0], [1, 34], '$16.63 x2 evened up');
  assert.deepStrictEqual(p['30x20'][''][0], [1, 44], '$21.61 x2 evened up');
  for (const [q, each] of p['30x20']['']) assert.strictEqual(each, 44, `no sheet to share: ${q} cost the same each`);
  /* 20 x 30 is not a new size for the Signs365 boards. */
  for (const mat of Object.keys(t.prices)) if (mat !== 'foam_home') assert.deepStrictEqual(t.prices[mat]['30x20'], {}, mat);
  assert.ok(Object.keys(t.prices.foam_s['24x18']).length, 'the Signs365 foamcore keeps its sizes');
  assert.strictEqual(t.materials[0].key, 'foam_s', 'the designer still opens on the Signs365 foamcore');
  assert.ok(!t.upgrades.find((u) => u.key === 'standoffs').only.includes('foam_home'), 'no standoffs through foam board');
});

test('the area formula: whole feet for sqft, exact for sqin, limits refuse', () => {
  const W = F.FAMILIES.window_graphic, oww = W.materials[0], cling = W.materials.find((m) => m.key === 'cling');
  const exp = (units, cost, kind) => sg.evenUp((units * cost + sg.labourCost(kind, 1)) * sg.MARKUP);
  assert.strictEqual(F.areaPrice(W, oww, 36, 24), exp(6, sg.ONE_WAY_WINDOW.no_laminate, 'adhesive'));
  assert.strictEqual(F.areaPrice(W, oww, 37, 24), exp(8, sg.ONE_WAY_WINDOW.no_laminate, 'adhesive'), '37in bills as 4ft');
  assert.strictEqual(F.areaPrice(W, cling, 12, 12), exp(144, 0.02, 'adhesive'));
  assert.strictEqual(F.areaPrice(W, oww, 60, 60), null, 'both sides over the roll width');
  assert.strictEqual(F.areaPrice(W, oww, 4, 24), null, 'under the minimum');
});

test('stretched canvas: Blick bars, priced on the face plus the 3in wrap (owner, 2026-10-20)', () => {
  // 24x18 face: printed 30x24 -> 3ft x 2ft = 6 sqft x $4.98, bars 2x$10.18 + 2x$7.36 (Blick).
  assert.strictEqual(Math.round(F.stretchedCanvasCost(24, 18) * 100) / 100, Math.round((6 * 4.98 + 2 * 10.18 + 2 * 7.36) * 100) / 100);
  // The customer's size is the face; the wrap is added, never counted in it.
  assert.ok(F.FAMILIES.stretched_canvas.sizes.some(([w, h]) => w === 24 && h === 18), 'sold as 24x18');
  for (const [w, h] of F.FAMILIES.stretched_canvas.sizes) {
    assert.ok(F.STRETCHER_BAR[w] && F.STRETCHER_BAR[h], `Blick sells bars for ${w}x${h}`);
    assert.ok(Math.max(w, h) <= 44, 'no size needs a brace');
  }
  assert.strictEqual(F.stretchedCanvasCost(14, 11), null, 'a size Blick has no bars for is not priced');
});

test('the products carry the option ids the designer reads', () => {
  const a = P.familyAttributes('yard_sign');
  assert.ok(a.SMAT && a.SSIZE && a.SUP_gloss && a.SUP_grommets && a.SUP_stake && a.QTY && !a.SW);
  assert.ok(a.SMAT.values.options.every((o) => /^yard_sign:/.test(o.value)), 'the family travels in the material value');
  const w = P.familyAttributes('window_graphic');
  assert.ok(w.SW && w.SH && !w.SSIZE && w.SUP_outside);
  assert.ok(w.SMAT.values.options.filter((o) => o.default === true).length === 1);
  assert.deepStrictEqual(Object.keys(P.familyStages()), ['front', 'back']);
});

test('/api/pricing-rules publishes the families', () => {
  const route = src.slice(src.indexOf("app.get('/api/pricing-rules'"), src.indexOf("app.get('/api/pricing-rules'") + 3500);
  assert.match(route, /const t = SIGN_FAMILIES\.signsTable\(\);/);
  assert.ok(JSON.stringify(F.signsTable()).length < 60000, 'small enough for every page');
});

test('every sign family is filed under exactly one storefront category', () => {
  const { NAMES, CATEGORIES } = require('../tools/add-sign-products');
  const filed = CATEGORIES.flatMap((c) => c.families || []);
  assert.deepStrictEqual([...filed].sort(), Object.keys(NAMES).sort());
  assert.strictEqual(new Set(CATEGORIES.map((c) => c.slug)).size, CATEGORIES.length);
});

test('contour-cut work carries the cut-file time, once a design (owner, 2026-10-10)', () => {
  assert.strictEqual(sg.CONTOUR_FILE_MINUTES, 25);
  assert.strictEqual(Math.round(sg.contourFileCost(1) * 100) / 100, 20.83);
  // The standee's Signs365 routes are contour cut: their cost includes the file.
  const r = sg.fullBodyCutoutCost(10);
  const s365 = sg.CORO[4].single * 10 + sg.FREIGHT.oversized_coro + sg.contourFileCost(1) + 24 * 10;
  if (r.route === 'signs365 4mm') assert.ok(Math.abs(r.cost - s365) < 0.01, 'the contour file is in the Signs365 route');
  assert.ok(Math.abs(r.premium10mm.cost - (sg.CORO[10].single * 10 + sg.FREIGHT.oversized_coro + sg.contourFileCost(1) + 24 * 10)) < 0.01);
});

test('every family publishes its own turnaround; canvas waits on its bars (sign launch, 2026-10-20)', () => {
  const t = F.signsTable().families;
  for (const [k, f] of Object.entries(t)) assert.ok(Number.isInteger(f.turnaround_days) && f.turnaround_days >= 1, k);
  assert.strictEqual(t.yard_sign.turnaround_days, sg.BANNER_TURNAROUND_DAYS);
  assert.strictEqual(t.stretched_canvas.turnaround_days, 5, 'every sign is 5 days, canvas too (owner, 2026-11-16)');
});

test('magnets print at 200 DPI, as planned (sign launch, 2026-10-20)', () => {
  assert.strictEqual(F.FAMILIES.vehicle_magnet.target_dpi, 200);
  assert.strictEqual(F.FAMILIES.custom_magnet.target_dpi, 200);
});

test('stretched canvas publishes its 3" wrap, the same wrap its print is billed at (sign launch, 2026-10-20)', () => {
  const t = F.signsTable().families;
  assert.strictEqual(t.stretched_canvas.wrap_in, 3);
  for (const [k, f] of Object.entries(t)) {
    assert.strictEqual(typeof f.bleed_in, 'number', k);
    if (k !== 'stretched_canvas') assert.strictEqual(f.wrap_in, 0, k);
  }
  // the print is the face plus the wrap on every side
  const sg = require('../tools/lib/signage');
  const bars = 2 * F.STRETCHER_BAR[24] + 2 * F.STRETCHER_BAR[18];
  assert.ok(Math.abs(F.stretchedCanvasCost(24, 18) - bars - sg.billableSqft(30, 24) * sg.CANVAS) < 1e-9);
});
