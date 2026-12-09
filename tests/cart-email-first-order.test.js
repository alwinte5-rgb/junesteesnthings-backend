'use strict';

/* Cart reminder emails carry the discount code only where the owner said
 * (2026-12-09): "remind them, send them code on attempt 3, but make sure only
 * first time customers; we can't have a code sent to everybody on every
 * transaction." A sign-in had emailed her the $15 code with nothing in her cart.
 *
 * What must hold:
 *   - an empty cart gets no email at all;
 *   - reminders 1, 2, 4 and 5 never name a code;
 *   - reminder 3 names it only when the designer says first_order (it checks
 *     the address has never paid and was never sent the code), and otherwise
 *     still reminds, without one.
 * And the discount form: a new code is for new customers unless the owner
 * unticks it, and a code cannot be both new-only and returning-only.
 *
 * Run: node --test tests/cart-email-first-order.test.js
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

/* The real handler, run with a fake request and a fake sendEmail. */
const at = src.indexOf("app.post('/api/abandoned-cart-email'");
const open = src.indexOf('async (req, res) => {', at);
const end = src.indexOf('\n});', open);
assert.ok(at > 0 && open > at && end > open, 'the cart email route is in server.js');
const handlerSrc = src.slice(open, end + 2).replace(/\);$/, '');
const CODE = 'WEEKCODE';
function run(body) {
  const sent = [];
  const make = new Function('sendEmail', 'activePromoCode', 'promoOffer', 'isValidEmail', 'escEmail', 'recentCartEmails', 'CART_EMAIL_DEDUP_MS',
    'return ' + handlerSrc);
  const h = make(async (m) => { sent.push(m); }, () => CODE, () => ({ off: '$15 off', floor: '$50' }),
    (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e), (s) => String(s), new Map(), 6 * 3600e3);
  let out;
  const res = { json(o) { out = o; return this; }, status() { return this; } };
  return h({ body: { email: 'new@example.com', restore_url: 'https://design.jtees.net/capture-cart.php?restore=' + 'a'.repeat(48), ...body } }, res)
    .then(() => ({ sent, out }));
}

test('an empty cart gets no email', async () => {
  for (const stage of [1, 2, 3, 4, 5]) {
    const { sent, out } = await run({ stage, item_count: 0, first_order: true });
    assert.strictEqual(sent.length, 0, `stage ${stage}`);
    assert.strictEqual(out.skipped, 'empty cart');
  }
});

test('reminders 1, 2, 4 and 5 never carry the code, even for a first order', async () => {
  for (const stage of [1, 2, 4, 5]) {
    const { sent } = await run({ stage, item_count: 2, total: 40, first_order: true });
    assert.strictEqual(sent.length, 1, `stage ${stage} still reminds`);
    assert.ok(!sent[0].html.includes(CODE) && !sent[0].subject.includes('$15'), `stage ${stage}: ${sent[0].subject}`);
  }
});

test('reminder 3 carries the code for a first-time customer the designer vouched for', async () => {
  const { sent } = await run({ stage: 3, item_count: 1, total: 60, first_order: true });
  assert.ok(sent[0].html.includes(CODE));
  assert.match(sent[0].subject, /first order/);
});

test('reminder 3 without first_order still reminds, with no code', async () => {
  for (const fo of [undefined, false, 0, '0', 'yes', 'true ']) {
    const { sent } = await run({ stage: 3, item_count: 1, total: 60, first_order: fo });
    assert.strictEqual(sent.length, 1);
    assert.ok(!sent[0].html.includes(CODE), `first_order ${JSON.stringify(fo)}`);
  }
});

test('the empty-cart welcome emails (code on every one) are gone', () => {
  assert.doesNotMatch(src, /Welcome to June's Tees — here's/);
  assert.doesNotMatch(src, /Your cart is saved \+ here's/);
});

const page = src.slice(src.indexOf("app.get('/admin/discounts'"), src.indexOf("app.post('/admin/discounts'"));
const post = src.slice(src.indexOf("app.post('/admin/discounts'"), src.indexOf("app.post('/admin/discounts/off'"));

test('a new code is for new customers unless the owner unticks it', () => {
  assert.match(page, /<input type="checkbox" name="new_only" value="1" checked/);
  assert.match(page, /New customers only \(never paid for an order\)/);
  /* Editing shows the rule the code HAS, so an old code is not silently narrowed. */
  assert.match(page, /if \(f\.new_only\) f\.new_only\.checked = !!c\.new_only;/);
  assert.match(page, /c\.new_only \? 'new customers only' : ''/);
});

test('the choice reaches the studio, and new-only plus returning-only is refused', () => {
  assert.match(post, /if \(b\.new_only\) form\.set\('new_only', '1'\);/);
  const refuse = post.indexOf('if (b.new_only && b.returning_only)');
  assert.ok(refuse > 0 && refuse < post.indexOf('studioFetch(PROMO_ADMIN()'), 'refused before anything is saved');
});

test('the weekly code shows as dollars off, not a percentage', () => {
  assert.doesNotMatch(page, /<td style="padding:9px 6px;white-space:nowrap"><b>\$\{c\.value\}% off<\/b>/);
  assert.match(page, /<b>\$\{escEmail\(worth\(c\)\)\}<\/b>/);
});
