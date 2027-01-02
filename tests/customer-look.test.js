'use strict';
/* What a customer opens or gets by email is in the new look (rebrand 2026;
   owner, 2027-01-01), and so is the back office (owner, 2027-01-01:
   "continue the rebranding"). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const OLD = /#(?:1848B8|0B1F4B|F0275A|1a2e5a|1a3fa8|24457f)/i;
const fn = (name) => { const m = new RegExp(`^(?:async )?function ${name}\\(`, 'm').exec(src); assert.ok(m, name); return src.slice(m.index, src.indexOf('\n}\n', m.index) + 2); };
const route = (start) => { const at = src.indexOf(start); assert.ok(at > 0, start); return src.slice(at, src.indexOf('\n});\n', at)); };

test('every customer email opens with the logo band and has none of the old colors', () => {
  for (const name of ['customerEmailHtml', 'orderShell', 'deliveryEmailHtml', 'receiptHtml', 'emailQuote', 'sendDiscountEmail', 'requestReview',
    'sendQuoteFollowUp', 'sendDepositReminders', 'sendBalanceReminders', 'sendReorderNudges', 'sendTrackingEmail']) {
    const body = fn(name);
    assert.match(body, /\$\{emailBand\(\)\}/, name);
    assert.doesNotMatch(body, OLD, name);
  }
  for (const start of ["app.post('/api/balance-link-email'", "app.post('/api/abandoned-cart-email'", "app.post('/api/send-login-code'"]) {
    assert.match(route(start), /\$\{emailBand\(\)\}/, start);
    assert.doesNotMatch(route(start), OLD, start);
  }
  for (const f of ['reintro', 'partners-invite', 'quote-print']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', f + '.js'), 'utf8'), OLD, f);
});

test('the band is the season\'s logo on black, readable with pictures off', () => {
  const band = vm.runInNewContext(`(${fn('emailBand')})()`);
  assert.match(band, /background:#000;border-bottom:4px solid #E0107A/);
  assert.match(band, /src="https:\/\/www\.jtees\.net\/assets\/images\/brand\/logo-current\.png" alt="June's Tees &amp; Things"/);
  assert.match(band, /color:#fff/);
});

test('the quote page and every page a customer opens use the customer frame; the back office does not', () => {
  const q = route("app.get('/q/:code', async");
  assert.match(q, /res\.send\(customerPage\(`Your quote from/);
  assert.doesNotMatch(q, OLD);
  assert.doesNotMatch(q, /quotePage\(/);
  assert.match(src, /customerPage\('How did we do\?'/);
  assert.match(src, /customerPage\(`Delivery for/);
  assert.match(src, /quotePage\('New quote'/, 'the quote editor is the shop\'s');
  assert.match(fn('customerPage'), /css: CUSTOMER_CSS/);
});

test('the back office and the shop\'s own emails have none of the old colors', () => {
  const dir = path.join(__dirname, '..', 'tools', 'lib');
  const files = [dir, path.join(dir, 'courses')].flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.js')).map((f) => path.join(d, f)));
  for (const f of [path.join(__dirname, '..', 'server.js'), ...files]) {
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /#(?:1848B8|0B1F4B|F0275A)\b|rgba\(11, ?31, ?75|rgba\(24, ?72, ?184/i, path.basename(f));
  }
});
