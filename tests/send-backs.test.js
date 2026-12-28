'use strict';
/* The fix list (owner, 2026-12-27): what the bell says, the command, who may see it.
   The SQL itself was run against a real Postgres when it was written; the
   index and the upsert are held together here. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SB = require('../tools/lib/send-backs');
const { main } = require('../tools/send-backs');
const STAFF = require('../tools/lib/staff');
const NOTIFY = require('../tools/lib/notifications');

const ago = (min) => new Date(Date.now() - min * 60000);
const row = (o) => ({ id: 1, kind: 'gooten', item_id: 43, name: 'Canvas Wraps', staff_id: 7, by_name: 'Ely', status: 'open', created_at: ago(60), done_at: null, reported_at: null, overdue: false, ...o });
const poolOf = (rows, log = []) => ({ log, query: async (q, p) => { log.push({ q, p }); return { rows, rowCount: rows.length }; } });

test('the upsert aims at the partial index with the index’s own WHERE', async () => {
  const pool = poolOf([]);
  await SB.ensureTable(pool);
  await SB.add(pool, [{ kind: 'gooten', id: '43', name: 'A' }, { kind: 'gooten', id: 43, name: 'B' }], 'note', { kind: 'staff', id: 7, name: 'Ely' });
  const where = /UNIQUE INDEX[\s\S]*\(kind, item_id\) WHERE (.+)$/.exec(pool.log[1].q)[1];
  assert.ok(pool.log[2].q.includes(`ON CONFLICT (kind, item_id) WHERE ${where} DO UPDATE SET id = EXCLUDED.id`));
  assert.deepStrictEqual(pool.log[2].p, [['gooten'], [43], ['B'], 'note', 7, 'Ely'], 'one row an item');
});

test('nothing rings while a fresh send-back waits; June hears of a decision and of two days’ silence', async () => {
  assert.deepStrictEqual(await SB.notices(poolOf([row({})])), { list: [], report: [] });
  const { list } = await SB.notices(poolOf([row({ status: 'june' }), row({ id: 2, overdue: true })]));
  assert.deepStrictEqual(list.map((n) => [n.recipient, n.ref.split(':')[0]]), [['owner', 'june'], ['owner', 'overdue']]);
});

test('a fix tells the helper at once and June once for the round, when it has gone quiet', async () => {
  const fixed = (id, min, o) => row({ id, status: 'fixed', done_at: ago(min), ...o });
  const busy = await SB.notices(poolOf([fixed(1, 40), fixed(2, 3)]));
  assert.deepStrictEqual(busy.list.map((n) => n.recipient), ['staff:7', 'staff:7']);
  assert.deepStrictEqual(busy.report, []);
  const quiet = await SB.notices(poolOf([fixed(1, 40), fixed(2, 20, { kind: 'template', item_id: 9, name: 'Trees', staff_id: null })]));
  assert.deepStrictEqual(quiet.report, [1, 2]);
  const june = quiet.list.filter((n) => n.recipient === 'owner');
  assert.strictEqual(june.length, 1);
  assert.match(june[0].title, /ready to check again \(2\): Canvas Wraps, Trees/);
  for (const n of [...busy.list, ...quiet.list]) {
    assert.strictEqual(NOTIFY.kindOf(n.kind), 'sendback');
    assert.strictEqual(NOTIFY.safeLink(n.link), n.link, 'the bell keeps the link');
  }
});

test('the sweep marks a round reported only after its line is saved', async () => {
  const pool = poolOf([row({ status: 'fixed', done_at: ago(30) })]);
  await assert.rejects(SB.sweep(pool, async () => { throw new Error('down'); }));
  assert.ok(!pool.log.some((x) => /reported_at = NOW/.test(x.q)));
  await SB.sweep(pool, async () => 1);
  assert.ok(pool.log.some((x) => /reported_at = NOW/.test(x.q)));
});

test('the command: list, one entry at a time, and words are needed', async () => {
  const said = [], say = (s) => said.push(s);
  assert.strictEqual(await main(['list'], poolOf([row({})]), say), 0);
  assert.strictEqual(JSON.parse(said[0])[0].name, 'Canvas Wraps');
  for (const bad of [[], ['fixed'], ['fixed', '1'], ['fixed', '1; DROP', 'x'], ['toString', '1', 'x'], ['june', '1', ' ']]) assert.strictEqual(await main(bad, poolOf([]), say), 2, bad.join(' '));
  assert.strictEqual(await main(['fixed', '9', 'done'], poolOf([]), say), 1);
  assert.strictEqual(await main(['june', '1', 'pick', 'one'], poolOf([row({ status: 'june' })]), say), 0);
  await assert.rejects(SB.finish(poolOf([]), 1, 'fixed', 'x'.repeat(1001)), /up to 1000/);
});

test('the page is the owner’s, escapes the notes, and the server runs the sweep and makes the table', async () => {
  assert.strictEqual(STAFF.permForRoute('GET', '/admin/send-backs'), 'owner');
  let h, post;
  const said = [];
  assert.strictEqual(STAFF.permForRoute('POST', '/admin/send-backs'), 'owner');
  SB.registerSendBacks({ get: (_p, _a, f) => { h = f; }, post: (_p, _a, f) => { post = f; } }, { pool: poolOf([row({ status: 'june', note: '<script>x', outcome: 'Pick a color' })]), requireAdmin: () => {},
    back: (_r, _p, k) => { said.push(k); }, adminPage: (_t, b) => b, pageHeader: (t) => t, esc: (s) => String(s).replace(/</g, '&lt;') });
  let html; const res = { set() { return res; }, status() { return res; }, send(b) { html = b; } };
  await h({ query: {} }, res);
  assert.match(html, /Question for you:<\/b> Pick a color/); assert.match(html, /name="answer"/);
  assert.match(html, /Needs your decision \(1\)/); assert.match(html, /&lt;script>x/); assert.doesNotMatch(html, /<script>x/);
  await post({ body: { id: '1', answer: ' ' } }, res); await post({ body: { id: '1;', answer: 'x' } }, res); await post({ body: { id: '1', answer: 'red' } }, res);
  assert.deepStrictEqual(said, ['err', 'err', 'ok']);
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /await SENDBACKS\.ensureTable\(pool\)/);
  assert.match(src, /SENDBACKS\.sweep\(pool, notifyAdd\)/);
});
