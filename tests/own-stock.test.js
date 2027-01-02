'use strict';
/* Only what S&S can supply is offered (owner, 2027-01-01: "make sure only
   garments that are in stock are on the website"). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ownStock } = require('../tools/lib/own-stock');

const row = (colorName, sizeName, qty) => ({ colorName, sizeName, warehouses: [{ warehouseAbbr: 'IL', qty }, { warehouseAbbr: 'DS', qty: 0 }] });
const color = (title, extra) => ({ title, value: '#' + title.length.toString(16).repeat(6).slice(0, 6), price: '', default: '', ...extra });
const size = (title, price = '') => ({ title, value: title, price, default: '', min_qty: '', max_qty: '' });
const product = (colors, sizes, asString = true) => {
  const c = { options: colors }, z = { type: 'multiple', min_qty: '1', max_qty: '', multiple_options: sizes };
  return { BCOL: { id: 'BCOL', type: 'product_color', values: asString ? JSON.stringify(c) : c }, QTYS: { id: 'QTYS', type: 'quantity', values: asString ? JSON.stringify(z) : z } };
};
const val = (a, k) => (typeof a[k].values === 'string' ? JSON.parse(a[k].values) : a[k].values);
const titles = (a, k = 'BCOL') => val(a, k)[k === 'BCOL' ? 'options' : 'multiple_options'].map((o) => o.title);

test('stock in a color we do not sell does not keep a product on (the FRASER cap, 2027-01-01)', () => {
  assert.deepEqual(ownStock(product([color('Columbia Blue')], [size('Adjustable')]), [row('Pink', 'Adjustable', 71)]), { total: 0 });
  assert.deepEqual(ownStock(product([color('Navy')], [size('S')]), [row('Navy', 'S', 0), row('Navy', '3XL', 9)]), { total: 0 }, 'nor does a size we do not sell');
});

test('a color at zero, and one S&S does not list, are hidden; the rest keep their order', () => {
  const r = ownStock(product([color('Red'), color('Plum'), color('Navy'), color('Ash')], [size('S'), size('M')]),
    [row('Red', 'S', 4), row('Red', 'M', 4), row('Plum', 'S', 0), row('Plum', 'M', 0), row('Ash', 'S', 1), row('Ash', 'M', 1)]);
  assert.deepEqual(titles(r.attrs), ['Red', 'Ash']);
  assert.deepEqual(r.hid, { colors: ['Plum', 'Navy'], sizes: [] });
  assert.equal(r.changed, true);
});

test('what returns goes back to the place it had, and the product reads exactly as it did', () => {
  const before = product([color('Red'), color('Plum'), color('Navy', { default: '1' }), color('Ash')], [size('S'), size('M'), size('3XL', '3.81')]);
  const some = [row('Red', 'S', 4), row('Ash', 'M', 2)];
  const all = ['Red', 'Plum', 'Navy', 'Ash'].flatMap((c) => ['S', 'M', '3XL'].map((z) => row(c, z, 5)));
  const gone = ownStock(before, some);
  assert.deepEqual(titles(gone.attrs), ['Red', 'Ash']);
  assert.deepEqual(titles(gone.attrs, 'QTYS'), ['S', 'M'], 'a size out in every color is hidden');
  const back = ownStock(gone.attrs, all);
  assert.deepEqual(back.attrs, before);
  assert.deepEqual(back.back, { colors: ['Plum', 'Navy'], sizes: ['3XL'] });
  assert.equal(ownStock(before, all).changed, false, 'nothing to write when everything is in stock');
});

test('a second run with the same stock changes nothing', () => {
  const rows = [row('Red', 'S', 4), row('Ash', 'M', 2)];
  const one = ownStock(product([color('Red'), color('Plum'), color('Ash')], [size('S'), size('M')]), rows);
  const two = ownStock(one.attrs, rows);
  assert.equal(two.changed, false);
  assert.deepEqual([two.hid, two.back], [{ colors: [], sizes: [] }, { colors: [], sizes: [] }]);
});

test('a size out in one color only is named on that color, and unnamed when it returns', () => {
  const p = product([color('Red'), color('Ash')], [size('S'), size('M')]);
  const r = ownStock(p, [row('Red', 'S', 4), row('Red', 'M', 0), row('Ash', 'S', 1), row('Ash', 'M', 1)]);
  assert.deepEqual(val(r.attrs, 'BCOL').options.map((o) => o.jt_out), [['M'], undefined]);
  assert.deepEqual(titles(r.attrs, 'QTYS'), ['S', 'M']);
  const b = ownStock(r.attrs, [row('Red', 'S', 4), row('Red', 'M', 9), row('Ash', 'S', 1), row('Ash', 'M', 1)]);
  assert.deepEqual(b.attrs, p);
});

test('a hidden default hands over to White, then Black, then the first, and takes it back', () => {
  const p = product([color('Red', { default: '1' }), color('Black'), color('White')], [size('S')]);
  const r = ownStock(p, [row('Black', 'S', 1), row('White', 'S', 1)]);
  assert.deepEqual(val(r.attrs, 'BCOL').options.map((o) => [o.title, o.default]), [['Black', ''], ['White', '1']]);
  const b = ownStock(r.attrs, ['Red', 'Black', 'White'].map((c) => row(c, 'S', 1)));
  assert.deepEqual(b.attrs, p);
});

test('a default a person picks while the old one is sold out is kept', () => {
  const p = product([color('Red', { default: '1' }), color('Black'), color('White')], [size('S')]);
  const some = [row('Black', 'S', 1), row('White', 'S', 1)];
  const gone = ownStock(p, some).attrs;
  assert.equal(ownStock(gone, some).changed, false, 'the stand-in is settled once');
  const v = val(gone, 'BCOL');                            // as the Studio writes it: known keys only
  v.options = v.options.map((o) => ({ ...color(o.title), default: o.title === 'Black' ? '1' : '' }));
  gone.BCOL.values = JSON.stringify(v);
  const defaults = (a) => val(a, 'BCOL').options.filter((o) => o.default).map((o) => o.title);
  assert.deepEqual(defaults(ownStock(gone, some).attrs), ['Black']);
  assert.deepEqual(defaults(ownStock(gone, [...some, row('Red', 'S', 1)]).attrs), ['Black']);
});

test('the stand-in selling out too hands over again, and it all comes back as it was', () => {
  const p = product([color('Red', { default: '1' }), color('Black'), color('White')], [size('S')]);
  const a = ownStock(p, [row('Black', 'S', 1), row('White', 'S', 1)]).attrs;
  const b = ownStock(a, [row('Black', 'S', 1)]).attrs;
  assert.deepEqual(val(b, 'BCOL').options.map((o) => [o.title, o.default]), [['Black', '1']]);
  assert.deepEqual(ownStock(b, ['Red', 'Black', 'White'].map((c) => row(c, 'S', 1))).attrs, p);
});

test('a product with no fields stored is counted, never written', () => {
  const r = ownStock(null, [row('Red', 'S', 2)]);
  assert.equal(r.total, 2); assert.equal(r.changed, false);
});

test('an answer that is missing, empty or broken changes nothing', () => {
  const p = product([color('Red')], [size('S')]);
  for (const rows of [null, [], {}, [{ colorName: 'Red', sizeName: 'S' }], [row('Red', 'S', null)], [row('Red', 'S', 3), { ...row('Red', 'M', 1), warehouses: [] }]]) assert.equal(ownStock(p, rows), null);
  assert.equal(ownStock({ ...p, BCOL: { ...p.BCOL, values: '{broken' } }, [row('Red', 'S', 1)]), null, 'nor does a list of ours that cannot be read');
});

test('a size that returns carries today\'s extra charge; lists stored as objects stay objects', () => {
  const p = product([color('Red')], [size('S'), size('2XL', '1.00')], false);
  const gone = ownStock(p, [row('Red', 'S', 1)]);
  assert.equal(typeof gone.attrs.QTYS.values, 'object');
  const price = (v) => ({ ...v, multiple_options: v.multiple_options.map((o) => (o.title === '2XL' ? { ...o, price: '2.50' } : o)) });
  const back = ownStock(gone.attrs, [row('Red', 'S', 1), row('Red', '2XL', 1)], price);
  assert.deepEqual(val(back.attrs, 'QTYS').multiple_options.map((o) => o.price), ['', '2.50']);
});

test('a list the Studio wrote, with its own escapes, is not rewritten for nothing', () => {
  const p = product([color('Camo/ Black')], [size('S')]);
  p.BCOL.values = p.BCOL.values.replace(/\//g, '\\/');
  assert.equal(JSON.parse(p.BCOL.values).options[0].title, 'Camo/ Black');
  assert.equal(ownStock(p, [row('Camo/ Black', 'S', 2)]).changed, false);
});

test('the Studio\'s own stock refresh counts the same way', async () => {
  const { refreshStock } = require('../tools/lib/supplier-stock');
  const { enjson } = require('../tools/lib/db');
  const hidden = [];
  const attributes = enjson(product([color('Columbia Blue')], [size('Adjustable')]));
  const r = await refreshStock({ read: async () => [{ id: 1, name: 'Atlantis FRASER', sid: 7, attributes }, { id: 2, name: 'Same style, no list', sid: 7, attributes: '' }],
    fetchStyle: async () => [row('Pink', 'Adjustable', 71)], hide: async (id) => { hidden.push(id); } });
  assert.deepEqual(hidden, [1]); assert.equal(r.available, 1);
});

test('names match whatever their case and spacing; a color put back by hand is not doubled', () => {
  const r = ownStock(product([color('Camo/ Black')], [size('S')]), [row('camo/  black', 's', 2)]);
  assert.equal(r.total, 2); assert.deepEqual(r.hidden.colors, []);
  const p = product([color('Red'), color('Plum')], [size('S')]);
  const gone = ownStock(p, [row('Red', 'S', 1)]).attrs, v = val(gone, 'BCOL');
  v.options.push(color('Plum')); gone.BCOL.values = JSON.stringify(v);
  assert.deepEqual(titles(ownStock(gone, [row('Red', 'S', 1), row('Plum', 'S', 1)]).attrs), ['Red', 'Plum']);
});

test('a product with no size list is judged on its colors alone', () => {
  const p = { BCOL: product([color('Red'), color('Plum')], []).BCOL, QTYS: { type: 'quantity', values: '{}' } };
  const r = ownStock(p, [row('Red', 'One Size', 3), row('Plum', 'One Size', 0)]);
  assert.equal(r.total, 3); assert.deepEqual(titles(r.attrs), ['Red']);
});

test('a size whose value is a Studio slug is matched by its title', () => {
  const p = product([color('Red')], [{ ...size('One Size'), value: 'one-size' }, size('S')]);
  const r = ownStock(p, [row('Red', 'One Size', 3), row('Red', 'S', 1)]);
  assert.equal(r.total, 4); assert.equal(r.changed, false);
});

test('the sync: what it reads, hides and brings back', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'ssa-sync.js'), 'utf8');
  assert.match(src, /const gone = liveSsa && \(!bySize\.allQty \|\| \(own && !own\.total\)\);/, 'switched off on what it sells, not on every color of the style');
  assert.match(src, /const liveSsa = p\.supplier === 'ssa' && !atSanMar\(p\.name\);/, 'Bella+Canvas and staged rows are left alone');
  assert.match(src, /if \(!sanmar && \(!v \|\| !v\.total\)\) continue;/, 'revival needs something it sells');
  assert.match(src, /if \(rows === null\) return null;/, 'a 404 is the only "gone"');
  assert.equal(src.split('return { unpriced: true };').length, 3, 'an empty or odd answer, or one without prices, is not');
  assert.match(src, /if \(!bySize\) delisted\.add\(p\)/, 'only an S&S 404 counts as sold out today');
  assert.match(src, /const viewsHeld = !ACCEPT_HIDES && goneColors > colorsSeen \* HIDE_MAX_SHARE;/);
  assert.match(src, /if \(!viewsHeld \|\| !\(x\.v\.hid\.colors\.length \+ x\.v\.hid\.sizes\.length\)\) stmts\.push\(x\.sql\);/, 'a held run still brings back what returned');
  assert.ok(src.indexOf('stmts.push(x.sql)') > src.indexOf("sets.push(attrsSet())"), 'after the run\'s own rewrite of the field, which it builds on');
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const re = new RegExp(/\/(SKIPPED\|[^/]+)\/\.test\(l\)/.exec(server)[1]);
  assert.ok(!re.test('COLORS AND SIZES S&S HAS NONE OF (3 products changed) — hidden until they return'), 'an ordinary day sends no email');
  assert.ok(re.test('SKIPPED — 900 of 3000 colors read as out of stock in one run'), 'a held run does');
});

test('a style S&S was too busy for is asked once more at the end of the run (#137, 2027-01-01)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'ssa-sync.js'), 'utf8');
  assert.match(src, /const queue = \[\.\.\.products\], again = new Set\(\);\n  for \(const p of queue\) \{/);
  assert.match(src, /if \(!again\.has\(p\)\) \{ again\.add\(p\); queue\.push\(p\); continue; \}\n      unreachable\.push/, 'once, then reported');
});

test('the hand tools know the hidden ones are still the product\'s own', () => {
  const { missingSizes } = require('../tools/add-missing-sizes');
  const gone = ownStock(product([color('Red')], [size('S'), size('2XL')]), [row('Red', 'S', 1)]).attrs;
  assert.deepEqual(missingSizes(gone, [{ sizeName: 'S', piecePrice: 3 }, { sizeName: '2XL', piecePrice: 4 }, { sizeName: '3XL', piecePrice: 5 }]).missing, ['3XL']);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'tools', 'resync-colours.js'), 'utf8'), /const cur = colKey \? fullList\(attrs\[colKey\]\.values, 'options'\) : \[\];/);
});
