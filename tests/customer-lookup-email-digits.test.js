'use strict';
/* Clicking a customer opened other customers' jobs (owner, 2026-12-14).
   customerHistory took the digits out of an EMAIL as a phone number, so
   jane85@gmail.com also matched every quote whose phone ended in 85, and her
   profile showed their jobs, payments and name; New quote for them filled in
   from the same lookup. The phone match is for a phone search only.

   Runs the real functions from server.js with a pool that records what it is
   asked, so the test fails on the old code rather than on a spelling. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const between = (start, end) => {
  const i = src.indexOf(start);
  assert.ok(i > -1, `${start} not found in server.js`);
  const j = src.indexOf(end, i);
  assert.ok(j > -1, `end of ${start} not found`);
  return src.slice(i, j + end.length);
};

const asked = [];
global.__lookupPool = { query: async (sql, params) => { asked.push({ sql, params }); return { rows: [] }; } };

const customerHistory = vm.runInThisContext(
  `(() => { const pool = global.__lookupPool; return (${between('async function customerHistory(q)', '\n}\n')}); })()`);

/* The route's handler: its last argument, from the first `async (req, res)`
   after the path to the route's closing `});`. Found by the path alone, so a
   middleware added to the route does not break the test. */
const priorHandler = (() => {
  const route = between("'/admin/api/quotes/prior'", '\n});');
  const at = route.indexOf('async (req, res) =>');
  assert.ok(at > -1, 'the prior route handler is no longer `async (req, res) =>`');
  return vm.runInThisContext(
    `(() => { const pool = global.__lookupPool; return (${route.slice(at, -2)}); })()`);
})();

const historyParams = async (q) => {
  asked.length = 0;
  const out = await customerHistory(q);
  return { out, params: asked.map((a) => a.params) };
};

test('an email is looked up by that email alone, never by the digits inside it', async () => {
  for (const q of ['jane85@gmail.com', 'Mike1@Yahoo.com', '7735550185@txt.att.net']) {
    const { params } = await historyParams(q);
    assert.deepStrictEqual(params, [[q.trim().toLowerCase(), '']], q);
  }
});

test('a phone search still matches on the last 10 digits', async () => {
  const { params } = await historyParams('+1 (773) 555-0185');
  assert.deepStrictEqual(params, [['', '7735550185']]);
});

test('a name or a short number is not looked up at all', async () => {
  for (const q of ['Jane Smith', '555-0185', '']) {
    const { out, params } = await historyParams(q);
    assert.strictEqual(out, null, q);
    assert.deepStrictEqual(params, [], q);
  }
});

test("the quote form's past-quotes lookup does not read an email's digits as a phone", async () => {
  const run = async (q) => {
    asked.length = 0;
    let body = null;
    await priorHandler({ query: { q } }, { json: (b) => { body = b; } });
    return { body, params: asked.map((a) => a.params) };
  };
  const email = await run('7735550185@txt.att.net');
  assert.ok(email.params.length > 0, 'it looked the email up');
  for (const p of email.params) assert.deepStrictEqual(p, ['7735550185@txt.att.net', ''], 'no phone match for an email');
  assert.strictEqual(email.body.found, false);

  const phone = await run('(773) 555-0185');
  for (const p of phone.params) assert.deepStrictEqual(p, ['(773) 555-0185', '7735550185'], 'a phone still matches');
});
