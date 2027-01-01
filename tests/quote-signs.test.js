/* Signs on the quote form are priced by the SERVER from their size, and only
 * the owner (or a helper given "Change prices") can type a price
 * (owner, 2026-10-08). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const QS = require('../tools/lib/quote-signs');
const STAFF = require('../tools/lib/staff');
const SG = require('../tools/lib/signage');

test('product names map to the sign kind that sizes them', () => {
  assert.strictEqual(QS.signKindOf('Custom Size Vinyl Banner'), 'banner');
  assert.strictEqual(QS.signKindOf('Retractable Banner Stand'), null, 'a stand is a fixed item');
  assert.strictEqual(QS.signKindOf('Yard Signs'), 'yard_sign');
  assert.strictEqual(QS.signKindOf('Vehicle Magnets'), 'vehicle_magnet');
  assert.strictEqual(QS.signKindOf('Custom Magnets'), 'custom_magnet');
  assert.strictEqual(QS.signKindOf('Stretched Canvas'), 'stretched_canvas');
  assert.strictEqual(QS.signKindOf('Bella+Canvas 3001 Unisex Jersey Tee'), null, 'a brand name is not a sign');
});

test('a banner prices from the designer\'s own table, delivery once', () => {
  const t = SG.bannerTable();
  const r = QS.priceSign('banner', { w: 8, h: 3, mat: '13', hang: 'rope_top' }, 1, true);
  assert.ok(r.ok);
  assert.strictEqual(r.piece, t.prices['13']['8x3'] + t.finishing['8x3'].rope_top);
  assert.strictEqual(r.each, r.piece + t.freight);
  const second = QS.priceSign('banner', { w: 8, h: 3, mat: '13', hang: 'rope_top' }, 1, false);
  assert.strictEqual(second.each, r.piece, 'a second banner does not pay delivery again');
  assert.match(QS.priceSign('banner', { w: 40, h: 40, mat: '13' }, 1, true).error, /No price/);
});

test('stock signs use the quantity ladder and keep their minimum', () => {
  /* Two-sided and 10mm stay sheet work, minimum 10 (owner's singles are 4mm one side). */
  assert.match(QS.priceSign('yard_sign', { size: '24x18', mat: '4d' }, 2, true).error, /minimum of 10/);
  assert.match(QS.priceSign('yard_sign', { size: '24x18', mat: '10s' }, 2, true).error, /minimum of 10/);
  assert.match(QS.priceSign('yard_sign', { size: '24x18', mat: '4s', up: ['gloss'] }, 2, true).error, /minimum of 10/);
  const ten = QS.priceSign('yard_sign', { size: '24x18', mat: '4s' }, 10, false);
  const hundred = QS.priceSign('yard_sign', { size: '24x18', mat: '4s' }, 100, false);
  assert.ok(ten.ok && hundred.ok && hundred.piece <= ten.piece, 'never dearer each at volume');
  const staked = QS.priceSign('yard_sign', { size: '24x18', mat: '4s', up: ['stake'] }, 10, false);
  assert.ok(staked.piece > ten.piece);
  const noStakeOn10mm = QS.priceSign('yard_sign', { size: '24x18', mat: '10s', up: ['stake'] }, 10, false);
  assert.deepStrictEqual(noStakeOn10mm.spec.up, [], 'an upgrade not offered on that material is dropped');
});

test('yard signs sell one at a time at the owner\'s prices, stakes extra, never dearer than ten (owner, 2026-12-07)', () => {
  /* "lets do 25 & 30": 18x12 $25, 24x18 $30, 4mm one side. */
  const one18 = QS.priceSign('yard_sign', { size: '18x12', mat: '4s' }, 1, false);
  const one24 = QS.priceSign('yard_sign', { size: '24x18', mat: '4s' }, 1, false);
  assert.ok(one18.ok && one24.ok);
  assert.strictEqual(one18.each, 25);
  assert.strictEqual(one24.each, 30);
  /* Delivery is the order's $10, on the first sign, like every Signs365 item. */
  assert.strictEqual(QS.priceSign('yard_sign', { size: '24x18', mat: '4s' }, 1, true).each, 40);
  /* "they do not come with stakes": a stake is the $2.50 step-stake upgrade. */
  const staked = QS.priceSign('yard_sign', { size: '18x12', mat: '4s', up: ['stake'] }, 1, false);
  assert.strictEqual(staked.each, 27.5);
  assert.deepStrictEqual(staked.spec.up, ['stake']);
  /* 2-5 at the single price; from where ten cost no more, never dearer than ten. */
  assert.strictEqual(QS.priceSign('yard_sign', { size: '18x12', mat: '4s' }, 5, false).each, 25);
  for (const [size, tenTotal] of [['18x12', 130], ['24x18', 200]]) {
    for (let q = 1; q <= 9; q++) {
      const r = QS.priceSign('yard_sign', { size, mat: '4s' }, q, false);
      assert.ok(r.ok, `${size} x${q} sells`);
      assert.ok(r.each * q <= tenTotal, `${size} x${q} costs no more than ten`);
    }
    assert.strictEqual(QS.priceSign('yard_sign', { size, mat: '4s' }, 10, false).each * 10, tenTotal, 'ten keep today\'s sheet price');
  }
  /* Staff are told when ten cost the same. */
  const six = QS.priceSign('yard_sign', { size: '18x12', mat: '4s' }, 6, false);
  assert.strictEqual(six.each, 21.66);
  assert.strictEqual(six.hint.qty, 10);
  assert.match(six.hint.text, /6 yard signs cost \$129\.96, and 10 cost \$130\.00/);
  assert.strictEqual(QS.priceSign('yard_sign', { size: '18x12', mat: '4s' }, 5, false).hint, undefined, 'no hint while singles are cheaper');
  /* Never more than 9 cents between ten and the singles they replace. */
  for (const [size, tenTotal] of [['18x12', 130], ['24x18', 200]]) {
    for (let q = 2; q <= 9; q++) {
      const r = QS.priceSign('yard_sign', { size, mat: '4s' }, q, false);
      if (r.hint) assert.ok(tenTotal - r.each * q < 0.1, `${size} x${q}: ten within cents`);
    }
  }
  /* Only the sizes that sell singly: a 48x36 (sold in pairs) gets no singles hint. */
  assert.strictEqual(QS.priceSign('yard_sign', { size: '48x36', mat: '4s' }, 8, false).hint, undefined);
  /* With stakes, ten cost more (a stake each), so no hint. */
  assert.strictEqual(QS.priceSign('yard_sign', { size: '18x12', mat: '4s', up: ['stake'] }, 6, false).hint, undefined);
});

test('the shop-mounted foam board on the quote form: two sizes, one delivery, nothing else (owner, 2026-12-15)', () => {
  const one = QS.priceSign('rigid_sign', { size: '24x18', mat: 'foam_home' }, 1, true);
  assert.deepStrictEqual([one.ok, one.piece, one.freight, one.each], [true, 34, 10, 44]);
  const big = QS.priceSign('rigid_sign', { size: '30x20', mat: 'foam_home' }, 1, false);
  assert.deepStrictEqual([big.ok, big.piece, big.each], [true, 44, 44], 'a second sign does not pay delivery again');
  assert.match(QS.priceSign('rigid_sign', { size: '36x24', mat: 'foam_home' }, 1, true).error, /not made in that material/, 'bigger than the board');
  assert.match(QS.priceSign('rigid_sign', { size: '18x12', mat: 'foam_home' }, 1, true).error, /not made in that material/);
  assert.match(QS.priceSign('rigid_sign', { size: '30x20', mat: 'pvc3_s' }, 1, true).error, /not made in that material/, '20 x 30 is the foam board\'s size only');
  const sizer = QS.sizerOptions().rigid_sign;
  assert.ok(sizer.materials.some((m) => m.key === 'foam_home') && sizer.sizes.some((z) => z.key === '30x20'), 'the quote form can pick it');
});

test('area signs price by inches and refuse sizes outside the limits', () => {
  assert.ok(QS.priceSign('window_graphic', { w: 36, h: 24, mat: 'oww' }, 1, false).ok);
  assert.match(QS.priceSign('window_graphic', { w: 2, h: 2, mat: 'oww' }, 1, false).error, /No price/);
  assert.match(QS.priceSign('window_graphic', { w: 36, h: 24, mat: 'nope' }, 1, false).error, /material/);
});

test('"Change prices" is a helper permission, off unless given, and in no preset', () => {
  assert.ok(STAFF.PERMISSIONS['quotes.price']);
  assert.strictEqual(STAFF.levelOf({ kind: 'staff', perms: {} }, 'quotes.price'), 'off');
  assert.strictEqual(STAFF.levelOf({ kind: 'owner' }, 'quotes.price'), 'on');
  for (const name of Object.keys(STAFF.PRESETS)) {
    assert.notStrictEqual(STAFF.levelOf({ kind: 'staff', perms: STAFF.presetPerms(name) }, 'quotes.price'), 'on', name);
  }
});

test('the save route refuses a helper\'s price change before writing', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const lock = src.indexOf("STAFF.levelOf(saver, 'quotes.price') !== 'on'");
  assert.ok(lock > -1, 'the price lock is in the save route');
  const insert = src.indexOf('INSERT INTO quotes', lock);
  const refuse = src.indexOf('Only the owner can change prices', lock);
  assert.ok(refuse > -1 && refuse < insert, 'refused before the quote is written');
});

test('brochures take any typed quantity from 250, priced as the SinaLite runs that cover it (owner, 2026-11-24)', () => {
  const QS = require('../tools/lib/quote-signs.js');
  const SLb = require('../tools/lib/sinalite.js');
  const spec = { size: '8.5x11', mat: '2s' };
  assert.strictEqual(QS.priceSign('brochure', spec, 249, true).ok, false, 'still a 250 minimum');
  const lad = SLb.table().families.brochure.prices['2s']['8.5x11'][''];
  for (const q of [250, 300, 1050, 1200, 3000]) {
    const r = QS.priceSign('brochure', spec, q, true);
    assert.ok(r.ok, q + ' brochures must price: ' + r.error);
    /* The run mix, never the lower any-quantity price (keeps x2 on what is bought). */
    assert.strictEqual(r.piece, SLb.eachFor(lad.filter(([n]) => n >= 250), q, false), 'runs from 250 up, as the quote page');
  }
  assert.ok(QS.priceSign('brochure', spec, 300, true).hint, 'a quantity between runs still recommends the better run');
  /* Above the top run (10,000) it is still quoted by hand, as before. */
  const over = QS.priceSign('brochure', spec, 12000, true);
  assert.strictEqual(over.ok, false);
  assert.match(over.error, /quote the extra runs by hand/);
  /* The customer's quote page prices a typed quantity the same way. */
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /typed: !!fam\.typed_qty/);
  assert.match(src, /if \(L\.runs\.typed && qty <= L\.runs\.ladder\[L\.runs\.ladder\.length - 1\]\[0\]\) return null;/);
  /* Every other set-run SinaLite item still refuses an in-between quantity. */
  assert.strictEqual(QS.priceSign('table_cover', { size: '6ft', mat: '3sided' }, 4, true).ok, false);
});

test('car magnets: the owner\'s price each at any quantity, and the $10 delivery once for the order (2027-01-01)', () => {
  /* "$36.56 each should be the cost ... 2 of these should be no more than $75.
     the $10 delivery is for the whole order not per piece." */
  const QS = require('../tools/lib/quote-signs.js');
  const at = (size, q, freight) => QS.priceSign('vehicle_magnet', { size, mat: 'magnet' }, q, freight);
  for (const q of [1, 2, 10, 50, 250, 1000]) {
    assert.strictEqual(at('24x12', q, false).piece, 36.56, `24x12 at ${q}`);
    assert.strictEqual(at('18x12', q, false).piece, 30.56, `18x12 at ${q}`);
    assert.strictEqual(at('24x12', q, false).each, 36.56, 'a second sign line carries no delivery');
  }
  assert.ok(at('24x12', 2, false).each * 2 <= 75);
  assert.strictEqual(Math.round(at('24x12', 2, true).each * 2 * 100) / 100, 83.12, 'two, with the one $10 delivery');
  assert.strictEqual(Math.round(at('24x12', 10, true).each * 10 * 100) / 100, 375.6, 'ten, with the one $10 delivery');
  /* Every size is Signs365's price plus 4 minutes at the shop rate, doubled, to the cent. */
  const sg = require('../tools/lib/signage.js');
  for (const [size, cost] of Object.entries(sg.MAGNET_FIXED)) {
    const [w, h] = size.split('x').map(Number);
    const each = (Math.min(cost, w * h * sg.MAGNET_SQIN) + sg.labourCost('car_magnet', 1)) * sg.MARKUP;
    const cents = Math.floor(each * 100 + 1e-6) / 100;
    assert.strictEqual(at(size, 1, false).piece, cents, size);
    /* The list the website reads (/api/pricing-rules) says the same at every quantity. */
    const listed = JSON.stringify(require('../tools/lib/sign-families.js').signsTable().families.vehicle_magnet.prices);
    assert.ok(listed.includes(String(cents)), `${size} is in the published list`);
  }
  const ladders = require('../tools/lib/sign-families.js').signsTable().families.vehicle_magnet.prices;
  const bands = (x) => (Array.isArray(x) && typeof x[0] === 'number' ? [x] : Object.values(x).flatMap(bands));
  const published = bands(ladders).map(([, price]) => price);
  assert.deepStrictEqual([...new Set(published)].sort((a, b) => a - b), [30.56, 36.56, 48.56, 66.56, 186.06], 'five sizes, one price each');
  /* Magnets cut to any size are priced as before. */
  assert.deepStrictEqual(sg.LABOUR.magnet, { job: 20, piece: 4 });
});
