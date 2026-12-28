'use strict';

/* Finished quotes give their Brevo deal slot back (server.js: brevoDealTidy).
 * The plan allows 50 open deals; expired quotes never closed theirs, and in
 * December 2026 new quotes were refused: "check plan: max limit reached".
 *
 * Run: node --test tests/*.test.js */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');
const grab = (start) => {
  const at = src.indexOf(start);
  assert.notStrictEqual(at, -1, start);
  return src.slice(at, src.indexOf('\n}\n', at) + 2);
};
const STAGES = { new: 'S-new', qualifying: 'S-qual', pending: 'S-pend', won: 'S-won', lost: 'S-lost' };
const make = vm.runInThisContext(`((brevo, pool, BREVO_STAGE, process, console) => {
  const BREVO_PIPELINE = 'pipe', BREVO_CATCH_UP_TRIES = 5, BREVO_QUOTE_CATCH_UP_SINCE = '2026-09-28';
  ${grab('function quoteStage(')}
  ${grab('async function brevoDealTidy(')}
  return brevoDealTidy;
})`);

const deal = (id, code, stage = 'S-new') => ({ id, attributes: { deal_name: `Quote — Dana Reed (${code})`, deal_stage: stage } });

async function tidy({ deals, quotes, refuse = [], getStatus = 0, ignoreFilter = false }) {
  const patched = {}, sql = [];
  const brevo = {
    get: async (_url, { params }) => {
      if (getStatus) throw Object.assign(new Error('refused'), { response: { status: getStatus } });
      const all = deals.filter((d) => ignoreFilter || d.attributes.deal_stage === params['filters[attributes.deal_stage]']);
      return { data: { items: all.slice(params.offset, params.offset + params.limit) } };
    },
    patch: async (url, body) => {
      const id = url.split('/').pop();
      if (refuse.includes(id)) throw new Error('nope');
      patched[id] = body.attributes.deal_stage;
    },
  };
  const pool = { query: async (q, params) => { sql.push(q); return { rows: /^SELECT/.test(q) ? quotes.filter((x) => params[0].includes(x.code)) : [] }; } };
  const out = await make(brevo, pool, STAGES, { env: { BREVO_API_KEY: 'x' } }, { error() {} })();
  return { patched, out, sql };
}

test('expired, cancelled and paid quotes close their deals; live ones stay open', async () => {
  const r = await tidy({
    deals: [deal('a', 'EXPIRED001'), deal('b', 'CANCEL0001', 'S-qual'), deal('c', 'PAID000001', 'S-pend'), deal('d', 'LIVE000001'), deal('e', 'DEPOSIT001', 'S-pend')],
    quotes: [
      { code: 'EXPIRED001', status: 'expired', total: 100, brevo_deal_id: 'a' },
      { code: 'CANCEL0001', status: 'accepted', cancelled_at: 'x', total: 100, brevo_deal_id: 'b' },
      { code: 'PAID000001', status: 'accepted', total: '100', paid_amount: '100', brevo_deal_id: 'c' },
      { code: 'LIVE000001', status: 'sent', total: 100, brevo_deal_id: 'd' },
      { code: 'DEPOSIT001', status: 'accepted', total: 100, paid_amount: 50, brevo_deal_id: 'e' },
    ] });
  assert.deepStrictEqual(r.patched, { a: 'S-lost', b: 'S-lost', c: 'S-won' });
  assert.strictEqual(r.out, '3 closed');
});

test('a spare deal of a live quote closes; the quote\'s own stays', async () => {
  const r = await tidy({ deals: [deal('old', 'LIVE000001'), deal('own', 'LIVE000001')],
    quotes: [{ code: 'LIVE000001', status: 'sent', total: 100, brevo_deal_id: 'own' }] });
  assert.deepStrictEqual(r.patched, { old: 'S-lost' });
});

test('a deal made in the last hour is left alone: its quote may not hold the id yet', async () => {
  const d = deal('new', 'LIVE000001');
  d.attributes.created_at = new Date().toISOString();
  const r = await tidy({ deals: [d], quotes: [{ code: 'LIVE000001', status: 'sent', total: 100, brevo_deal_id: 'old' }] });
  assert.deepStrictEqual(r.patched, {});
});

test('a deal that is not one of our quotes is never touched', async () => {
  const other = { id: 'z', attributes: { deal_name: 'School district contract', deal_stage: 'S-new' } };
  const r = await tidy({ deals: [other, deal('y', 'NOSUCH0001')], quotes: [] });
  assert.deepStrictEqual(r.patched, {});
});

test('every page is read, closed deals are left alone, and one refusal does not stop the rest', async () => {
  const codes = Array.from({ length: 70 }, (_, i) => `Q${String(i).padStart(9, '0')}`);
  const r = await tidy({ deals: [...codes.map((c, i) => deal(`d${i}`, c)), deal('won', codes[0], 'S-won')], refuse: ['d3'], ignoreFilter: true,
    quotes: codes.map((code, i) => ({ code, status: 'expired', total: 1, brevo_deal_id: `d${i}` })) });
  assert.strictEqual(Object.keys(r.patched).length, 69);
  assert.ok(!r.patched.won);
  assert.strictEqual(r.out, '69 closed, 1 refused');
  assert.ok(r.sql.some((q) => /SET brevo_attempts = 0/.test(q)), 'a cleared backlog retries the quotes given up on');
});

test('Brevo refusing the server is left to its own alert; any other failure is reported', async () => {
  assert.strictEqual((await tidy({ deals: [], quotes: [], getStatus: 401 })).out, '');
  await assert.rejects(tidy({ deals: [], quotes: [], getStatus: 500 }));
});

test('it runs hourly before the retries, and a full account never uses up a quote\'s tries', () => {
  const sweep = src.slice(src.indexOf('const runSweep'));
  const at = sweep.indexOf("step('brevo deal tidy', brevoDealTidy)");
  assert.ok(at > -1 && at < sweep.indexOf("step('brevo quote catch-up'"));
  const c = grab('async function brevoQuoteCatchUp(');
  assert.ok(c.indexOf('if (brevoDealsFull(err)) { full = err; continue; }') < c.indexOf('brevo_attempts = COALESCE'));
  assert.match(c, /reportError\('brevo-deals-full'/, 'a full account is reported, not silent');
  assert.match(grab('async function brevoQuoteResync('), /!brevoDealsFull\(ids\.error\) && Date\.now\(\)/, 'nor drops a re-sync');
  const full = vm.runInThisContext(`(() => { ${/function brevoDealsFull\(.*/.exec(src)[0]} return brevoDealsFull; })()`);
  assert.strictEqual(full({ response: { data: { message: 'check plan: max limit reached' } } }), true);
  assert.strictEqual(full(null), false);
});

test('it also runs once shortly after a deploy, which restarts the hourly timer', () => {
  assert.match(src, /setTimeout\(async \(\) => \{\n\s+await step\('expire quotes', expireOldQuotes\);\n\s+await step\('brevo deal tidy', brevoDealTidy\);\n\s+await step\('brevo quote re-sync', brevoQuoteResync\);\n\s+\}, 45 \* 1000\);/);
});
