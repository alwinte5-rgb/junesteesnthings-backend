'use strict';

/* Quote JJ8W4RNFNB, 2026-12-22: two shirts on Run 1, one screen print. The
 * form charged the screens once ($400.24); the save charged them on both
 * shirts ($450.24), because the save route copied each add-on without its
 * `runShared` flag. Lifts the real copy step, ADDONS row and priceLine out of
 * server.js, so it cannot pass against a copy of them. */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

const e = src.slice(src.indexOf('function quotePricingSource()'));
const code = e.slice(e.indexOf('return `') + 8, e.indexOf('\n`;'))
  .replace(/\\`/g, '`').replace(/\\\$/g, '$').replace(/\\\\/g, '\\');
const priceLine = vm.runInThisContext('(function(){' + code + '\nreturn priceLine;})()');

const copyStep = (src.match(/^const lineAddonOf = (.+);$/m) || [])[1];
assert.ok(copyStep, 'the save route lost its add-on copy step');
const lineAddonOf = vm.runInThisContext('(' + copyStep + ')');

const row = src.slice(src.indexOf("{ code: 'screens'"));
const SCREENS = { code: 'screens', label: 'Screens', kind: 'per_screen', rate: 25, orderShared: false,
  runShared: /runShared: true/.test(row.slice(0, row.indexOf('note:'))) };

const SCREEN = { id: 22, title: 'Screen Printing', type: 'color', min_order_qty: 50, max_screens: 0,
  colour_options: [1, 2], positions: { front: [{ min_qty: 99, price: 3.85, colors: { '1-color': 3.85, '2-color': 4.8 } }] } };
const saved = (price, qty, runPrimary, bandQty = 18) => priceLine({
  product: { price, sizes: [] }, qty, bandQty, runPrimary, blankTiers: [],
  prints: [{ loc: 'front', method: SCREEN, colours: 1 }], addons: [lineAddonOf(SCREENS)],
});

test("Tyler's quote saves at the total the form showed", () => {
  const first = saved(5.78, 8, true), second = saved(6.4, 10, false);
  assert.strictEqual(first.lineTotal, 202.91);
  assert.strictEqual(second.lineTotal, 197.33, 'the second shirt of the run paid for the screens again');
  assert.strictEqual(Math.round((first.lineTotal + second.lineTotal) * 100) / 100, 400.24);
  assert.ok(!second.addonLines.some((a) => a.code === 'screens'));
});

test('a line that is not in a run still pays for its own screens', () => {
  const alone = saved(6.4, 10, true, 0);
  assert.strictEqual(alone.addonLines.find((a) => a.code === 'screens').total, 50);
});

test('the save route copies every catalogue add-on through that one step', () => {
  const block = src.slice(src.indexOf('const lineAddons = [];'), src.indexOf('const priced = priceLine(priceArgs);'));
  assert.strictEqual((block.match(/lineAddons\.push\(lineAddonOf\(a\)\)/g) || []).length, 2);
  assert.doesNotMatch(block, /lineAddons\.push\(\{ code: a\.code/);
});
