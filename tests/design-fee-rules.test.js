'use strict';
/* "Have us design it" (owner, 2026-12-26): the designer names the design fees
   from /api/pricing-rules, which reads them from the quote form's add-ons. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function slice(from, to) {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `${from} not in server.js`);
  const b = src.indexOf(to, a);
  assert.ok(b > a, `${to} not after ${from}`);
  return src.slice(a, b + to.length);
}

test('pricing rules publish the setup and new-design fees from ADDONS', () => {
  assert.match(slice("app.get('/api/pricing-rules'", '\n});'), /design_fees: designFeeRates\(\),/);
  const fn = slice('function designFeeRates() {', '\n}');
  const run = (ADDONS) => vm.runInThisContext(`(function (ADDONS) { ${fn}; return designFeeRates(); })`)(ADDONS);
  const addons = vm.runInThisContext(`(function () { const ANY_METHOD_RE = /./; return [${
    slice("{ code: 'design_tweak'", "{ code: 'design_revision'").replace(/,\s*\{ code: 'design_revision'$/, '')}]; })`)();
  assert.deepStrictEqual(run(addons), { setup: 30, commission: 60 });
  assert.deepStrictEqual(run([]), { setup: null, commission: null }, 'gone: null, never a made-up fee');
  assert.deepStrictEqual(run([{ code: 'design_setup', rate: 0 }, { code: 'design_commission', rate: '45' }]), { setup: null, commission: 45 });
});
