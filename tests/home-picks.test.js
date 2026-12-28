'use strict';
/* The homepage's Staff picks shelf (tools/lib/home-picks.js; owner,
   2026-12-13): helpers take turns, eight designs, "Staff picks" with no name,
   never a design still showing the gray photo box, and the holiday mix in a
   week nobody picked. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const HP = require('../tools/lib/home-picks');

const D = 'https://design.jtees.net/';
const card = (kind, id, extra = {}) => ({ kind, id, name: `${kind} ${id}`, image: `${D}data/${id}.png`, collection: '', featured: false,
  link: `${D}editor.php?product_base=12&${kind === 'readymade' ? 'readymade=' + id : 'library=' + kind + '-' + id}`, ...extra });
const items = [
  ...Array.from({ length: 10 }, (_, i) => card('readymade', i + 1)),
  card('template', 50, { name: 'Holly Jolly Christmas', collection: 'Christmas' }),
  card('template', 96, { name: 'Graduation Yard Sign — Purple', stand_in: true }),
  card('clipart', 900),
];
const NOW = new Date('2026-12-16T18:00:00Z'); // a Wednesday, Chicago
const MONDAY = '2026-12-14';

test('only designs can be picked: no clipart, and none still showing the gray photo box', () => {
  const keys = HP.pickable(items).map((r) => r.kind + '-' + r.id);
  assert.ok(keys.includes('template-50'));
  assert.ok(!keys.includes('template-96'), 'the gray photo box cannot be picked');
  assert.ok(!keys.includes('clipart-900'));
  assert.strictEqual(keys.length, 11);
});

test('a save holds exactly eight live designs, each once', () => {
  const eight = Array.from({ length: 8 }, (_, i) => 'readymade-' + (i + 1));
  assert.deepStrictEqual(HP.cleanPicks(eight, items), { keys: eight });
  assert.match(HP.cleanPicks(eight.slice(0, 7), items).error, /Pick 8 designs: 7 are ticked/);
  assert.match(HP.cleanPicks([...eight, 'readymade-9'], items).error, /9 are ticked/);
  assert.match(HP.cleanPicks([...eight.slice(0, 7), 'readymade-1'], items).error, /7 are ticked/, 'a repeat counts once');
  assert.match(HP.cleanPicks([...eight.slice(0, 7), 'template-96'], items).error, /gone off the shop/, 'the gray photo box');
  assert.match(HP.cleanPicks([...eight.slice(0, 7), 'clipart-900'], items).error, /not a design/);
  assert.match(HP.cleanPicks([...eight.slice(0, 7), 'readymade-4040'], items).error, /gone off the shop/);
  for (const bad of ['toString', 'readymade-0', 'readymade-1 OR 1=1', '__proto__']) assert.match(HP.cleanPicks([...eight.slice(0, 7), bad], items).error, /not a design/);
  assert.match(HP.cleanPicks(undefined, items).error, /0 are ticked/);
  assert.match(HP.cleanPicks('readymade-1', items).error, /1 are ticked/, 'one box arrives as a string');
  const three = items.slice(0, 3);
  assert.deepStrictEqual(HP.cleanPicks(['readymade-1', 'readymade-2', 'readymade-3'], three).keys.length, 3, 'fewer than eight live: every one');
  assert.match(HP.cleanPicks([], []).error, /no designs to pick/);
});

test('picks show for eight days after they were made, then the holiday mix', () => {
  const at = (d) => ({ keys: ['readymade-1'], at: d });
  assert.ok(HP.fresh(at('2026-12-14T15:00:00Z'), NOW));
  assert.ok(HP.fresh(at('2026-12-08T19:00:00Z'), NOW), 'a week and a day of grace');
  assert.ok(!HP.fresh(at('2026-12-08T17:00:00Z'), NOW), 'older than eight days');
  assert.ok(!HP.fresh(at('2027-01-01T00:00:00Z'), NOW), 'a date in the future is not trusted');
  assert.ok(!HP.fresh(at('not a date'), NOW));
  assert.ok(!HP.fresh({ keys: [], at: '2026-12-14T15:00:00Z' }, NOW));
  assert.ok(!HP.fresh(null, NOW));
});

test('the shelf: staff picks in their order, topped up if one went off the shop; else the holiday mix', () => {
  const picks = { keys: ['readymade-3', 'template-50', 'readymade-1', 'readymade-2', 'readymade-4', 'readymade-5', 'readymade-6', 'readymade-7'], at: '2026-12-14T15:00:00Z' };
  assert.deepStrictEqual(HP.shelf(items, picks, NOW), { staff: true, keys: picks.keys });
  const gone = items.filter((r) => r.id !== 3);
  const s = HP.shelf(gone, picks, NOW);
  assert.strictEqual(s.staff, true);
  assert.deepStrictEqual(s.keys.slice(0, 7), picks.keys.slice(1), 'the picks still live keep their order');
  assert.strictEqual(s.keys.length, 8, 'topped up to eight');
  const mix = HP.shelf(items, null, NOW);
  assert.strictEqual(mix.staff, false);
  assert.strictEqual(mix.keys[0], 'template-50', 'Christmas comes first in December');
  assert.ok(!mix.keys.includes('template-96') && !mix.keys.includes('clipart-900'));
  assert.strictEqual(mix.keys.length, 8);
  assert.deepStrictEqual(HP.shelf(items, { ...picks, at: '2026-11-01T00:00:00Z' }, NOW), mix, 'old picks: the holiday mix');
  assert.deepStrictEqual(HP.shelf(items, { keys: ['template-96'], at: '2026-12-14T15:00:00Z' }, NOW), mix, 'a pick that now shows the gray box is dropped');
  const more = [...items, ...Array.from({ length: 10 }, (_, i) => card('readymade', 100 + i))];
  const few = HP.shelf(more.filter((r) => ![1, 2, 3, 4, 5].includes(r.id)), picks, NOW);
  assert.deepStrictEqual(few.keys.slice(0, 3), ['template-50', 'readymade-6', 'readymade-7']);
  assert.strictEqual(few.staff, false, 'three picks left of eight: not "Staff picks"');
  assert.strictEqual(few.keys.length, 8);
  const half = HP.shelf(more.filter((r) => ![1, 2, 3, 4].includes(r.id)), picks, NOW);
  assert.strictEqual(half.staff, true, 'four of eight still are');
});

test('every helper whose path includes shop work takes a turn, the combined paths too', () => {
  for (const k of ['design', 'content', 'ads', 'design-marketing']) assert.ok(HP.TRACKS.includes(k), k);
  /* Picking designs is not a sales helper's task (owner, 2026-12-28). */
  for (const k of ['sales', 'sales-software', 'bookkeeper', 'developer', 'software']) assert.ok(!HP.TRACKS.includes(k), k);
});

test('turns go round the roster by id, after last week\'s helper', () => {
  const roster = [{ id: 9 }, { id: 3 }, { id: 5 }];
  assert.strictEqual(HP.nextHelper(roster, 0), 3);
  assert.strictEqual(HP.nextHelper(roster, 3), 5);
  assert.strictEqual(HP.nextHelper(roster, 5), 9);
  assert.strictEqual(HP.nextHelper(roster, 9), 3, 'round again');
  assert.strictEqual(HP.nextHelper(roster, 4), 5, 'last week\'s helper has left');
  assert.strictEqual(HP.nextHelper([], 3), null);
});

/* ── The page, the save and the weekly turn, against a pretend database ── */

function setup({ actor, turn = null, stored = null, roster = [{ id: 3 }, { id: 5 }], last = null, readFails = false, ended = [] } = {}) {
  const routes = new Map(), log = [];
  const app = { get(p, ...h) { routes.set('GET ' + p, h); }, post(p, ...h) { routes.set('POST ' + p, h); } };
  const answer = (sql, params) => {
    log.push({ sql, params });
    if (/FROM shop_settings/.test(sql)) return { rows: stored ? [{ value: stored }] : [] };
    if (/UPDATE staff_tasks SET done_at = NOW\(\), done_note = \$2/.test(sql)) return { rowCount: ended.length, rows: ended.map((id) => ({ assigned_to: id })) };
    if (/FROM staff_tasks t LEFT JOIN staff/.test(sql)) return { rows: turn && params[0] === HP.REF + MONDAY ? [turn] : [] };
    if (/SELECT 1 FROM staff_tasks WHERE auto_ref/.test(sql)) return { rows: turn ? [{}] : [] };
    if (/FROM staff WHERE active/.test(sql)) return { rows: roster };
    if (/auto_ref LIKE 'home-picks:%'/.test(sql)) return { rows: last ? [{ assigned_to: last }] : [] };
    if (/INSERT INTO staff_tasks/.test(sql)) return { rowCount: 1, rows: [] };
    return { rows: [], rowCount: 1 };
  };
  const client = { query: async (sql, params) => answer(sql, params), release() {} };
  const pool = { query: async (sql, params) => answer(sql, params), connect: async () => client };
  let notified = 0;
  const flowed = [];
  const requireAdmin = () => {};
  const api = HP.registerHomePicks(app, {
    requireAdmin, adminPage: (_t, body) => body, pageHeader: (t) => `<h1>${t}</h1>`, esc: (s) => String(s).replace(/[&<>"']/g, ''),
    pool, currentActor: () => actor, notifyNow: () => { notified++; }, afterDone: async (id) => { flowed.push(id); },
    read: async () => { if (readFails) throw Error('offline'); return items; },
  });
  return { routes, log, api, requireAdmin, notified: () => notified, flowed };
}
function res() {
  return { code: 200, body: null, to: null, headers: {},
    status(c) { this.code = c; return this; }, send(b) { this.body = b; return this; }, set(k, v) { this.headers[k] = v; return this; },
    redirect(c, to) { this.code = c; this.to = to; return this; } };
}
const EIGHT = Array.from({ length: 8 }, (_, i) => 'readymade-' + (i + 1));
const staff = (id) => ({ kind: 'staff', id, name: 'Helper' });
const OWNER = { kind: 'owner' };
const writes = (log) => log.filter((q) => /INSERT INTO shop_settings|UPDATE staff_tasks/.test(q.sql));

test('both routes sit behind the staff sign-in, open to every helper', () => {
  const s = setup({ actor: staff(3) });
  for (const k of ['GET /admin/home-picks', 'POST /admin/home-picks']) {
    assert.strictEqual(s.routes.get(k)[0], s.requireAdmin, k);
    assert.strictEqual(require('../tools/lib/staff').ROUTES[k], 'any', k);
  }
});

test('the helper whose turn it is saves eight, and the turn closes itself', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const s = setup({ actor: staff(3), turn: { id: 41, assigned_to: 3, done_at: null, name: 'Myra Jones' } });
  const r = res();
  await s.routes.get('POST /admin/home-picks')[1]({ body: { pick: EIGHT } }, r);
  assert.strictEqual(r.to, '/admin/home-picks?saved=1');
  const w = writes(s.log);
  assert.strictEqual(w.length, 2);
  const saved = JSON.parse(w[0].params[1]);
  assert.deepStrictEqual(saved.keys, EIGHT);
  assert.strictEqual(saved.week, MONDAY);
  assert.strictEqual(saved.by, 3);
  assert.deepStrictEqual(w[1].params.slice(0, 2), [41, 3], 'their own task, closed');
  assert.match(w[1].params[2], /^Picked for the homepage: readymade 1; readymade 2/);
  assert.ok(s.log.some((q) => q.sql === 'BEGIN') && s.log.some((q) => q.sql === 'COMMIT'), 'one transaction');
  assert.strictEqual(s.notified(), 1);
  assert.deepStrictEqual(s.flowed, [3], 'their next task comes, as after Done');
});

test('another helper, a helper with no turn this week, and bad picks are refused before any write', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const turn = { id: 41, assigned_to: 3, done_at: null, name: 'Myra' };
  for (const [actor, tn, body, err] of [
    [staff(5), turn, { pick: EIGHT }, /not your turn/],
    [staff(3), null, { pick: EIGHT }, /Nobody has a turn/],
    [null, turn, { pick: EIGHT }, /not your turn/],
    [staff(3), turn, { pick: EIGHT.slice(0, 7) }, /Pick 8 designs/],
    [staff(3), turn, { pick: [...EIGHT.slice(0, 7), 'template-96'] }, /gone off the shop/],
    [staff(3), turn, {}, /Pick 8 designs: 0/],
  ]) {
    const s = setup({ actor, turn: tn });
    const r = res();
    await s.routes.get('POST /admin/home-picks')[1]({ body }, r);
    assert.strictEqual(r.code, 303);
    assert.match(decodeURIComponent(r.to), err);
    assert.deepStrictEqual(writes(s.log), [], 'nothing written');
  }
});

test('the owner may save any week, and leaves the helper\'s turn open', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const s = setup({ actor: OWNER, turn: { id: 41, assigned_to: 3, done_at: null, name: 'Myra' } });
  const r = res();
  await s.routes.get('POST /admin/home-picks')[1]({ body: { pick: EIGHT } }, r);
  assert.strictEqual(r.to, '/admin/home-picks?saved=1');
  const w = writes(s.log);
  assert.strictEqual(w.length, 1, 'the picks only');
  assert.strictEqual(JSON.parse(w[0].params[1]).by, null);
  assert.deepStrictEqual(s.flowed, []);
});

test('a failed save says so and is rolled back', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const s = setup({ actor: staff(3), turn: { id: 41, assigned_to: 3, done_at: null, name: 'Myra' } });
  const r = res();
  const h = s.routes.get('POST /admin/home-picks')[1];
  // A database that refuses the write.
  const orig = s.log.push.bind(s.log);
  s.log.push = (q) => { orig(q); if (/INSERT INTO shop_settings/.test(q.sql)) throw Error('db down'); };
  await h({ body: { pick: EIGHT } }, r);
  assert.match(decodeURIComponent(r.to), /could not be saved/);
  assert.ok(s.log.some((q) => q.sql === 'ROLLBACK'));
  assert.ok(!s.log.some((q) => q.sql === 'COMMIT'));
});

test('the page: the turn holder can tick, anyone else only looks; names and the gray-box count are shown', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const turn = { id: 41, assigned_to: 3, done_at: null, name: 'Myra <b>Jones</b>' };
  let s = setup({ actor: staff(3), turn });
  let r = res();
  await s.routes.get('GET /admin/home-picks')[1]({ query: {} }, r);
  assert.strictEqual(r.headers['Cache-Control'], 'no-store');
  assert.match(r.body, /It is Myrab's turn this week|It is Myra's turn this week/);
  assert.match(r.body, /<button type="submit" id="hp-go" disabled>Put these on the homepage<\/button>/);
  assert.ok(!/name="pick" value="template-96"/.test(r.body), 'the gray photo box is not offered');
  assert.ok(!/value="clipart-900"/.test(r.body));
  assert.match(r.body, /1 more design still show the gray/);
  assert.match(r.body, /the upcoming-holiday mix/);
  s = setup({ actor: staff(5), turn });
  r = res();
  await s.routes.get('GET /admin/home-picks')[1]({ query: {} }, r);
  assert.ok(!/id="hp-go"/.test(r.body), 'no save button');
  assert.match(r.body, /data-locked/);
  assert.ok((r.body.match(/<input type="checkbox" name="pick"[^>]* disabled/g) || []).length === 11, 'every box disabled');
  s = setup({ actor: staff(5), readFails: true });
  r = res();
  await s.routes.get('GET /admin/home-picks')[1]({ query: {} }, r);
  assert.strictEqual(r.code, 503);
  assert.match(r.body, /could not be loaded/);
});

test('this week\'s picks come back ticked for the turn holder; last week\'s are marked', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const turn = { id: 41, assigned_to: 3, done_at: null, name: 'Myra' };
  let s = setup({ actor: staff(3), turn, stored: { keys: ['readymade-2'], week: MONDAY, at: '2026-12-14T15:00:00Z' } });
  let r = res();
  await s.routes.get('GET /admin/home-picks')[1]({ query: {} }, r);
  assert.match(r.body, /value="readymade-2" checked/);
  s = setup({ actor: staff(3), turn, stored: { keys: ['readymade-2'], week: '2026-12-07', at: '2026-12-07T15:00:00Z' } });
  r = res();
  await s.routes.get('GET /admin/home-picks')[1]({ query: {} }, r);
  assert.ok(!/value="readymade-2" checked/.test(r.body), 'a past week is not ticked');
  assert.match(r.body, /Up last week/);
});

test('the weekly turn: made once each Monday, for the next helper on the roster', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  let s = setup({ last: 3 });
  assert.match(await s.api.weeklyTurn(NOW), /turn for staff 5, week of 2026-12-14/);
  const ins = s.log.find((q) => /INSERT INTO staff_tasks/.test(q.sql));
  assert.match(ins.sql, /ON CONFLICT \(auto_ref\) DO NOTHING/);
  assert.deepStrictEqual([ins.params[1], ins.params[6], ins.params[7], ins.params[8]], [5, 'home-picks:2026-12-14', '2026-12-14', '2026-12-18']);
  assert.strictEqual(JSON.parse(ins.params[5]).resources[0].url, '/admin/home-picks');
  const roster = s.log.find((q) => /FROM staff WHERE active/.test(q.sql));
  assert.deepStrictEqual(roster.params[0], HP.TRACKS, 'the shop\'s helpers only');
  assert.strictEqual(s.notified(), 1);
  s = setup({ turn: { id: 41 } });
  assert.strictEqual(await s.api.weeklyTurn(NOW), '', 'already made this week');
  assert.ok(!s.log.some((q) => /INSERT INTO staff_tasks/.test(q.sql)));
  s = setup({ roster: [] });
  assert.match(await s.api.weeklyTurn(NOW), /no helper on the roster to take the week of 2026-12-14/, 'said, not silent');
  assert.ok(!s.log.some((q) => /INSERT INTO staff_tasks/.test(q.sql)));
});

test('the weekly turn: handed out Monday to Wednesday only; past turns close; a late unused turn does not count', async () => {
  let s = setup({ last: 3 });
  const thursday = new Date('2026-12-17T18:00:00Z'), sundayNight = new Date('2026-12-14T04:30:00Z'); // Sun 22:30 Chicago
  assert.strictEqual(await s.api.weeklyTurn(thursday), '', 'Thursday: the next turn waits for Monday');
  assert.strictEqual(await s.api.weeklyTurn(sundayNight), '', 'nor on a Sunday evening (the first deploy)');
  assert.ok(!s.log.some((q) => /INSERT INTO staff_tasks/.test(q.sql)));
  const monday = new Date('2026-12-14T15:00:00Z');
  assert.match(await s.api.weeklyTurn(monday), /turn for staff 5, week of 2026-12-14/);
  const close = s.log.find((q) => /UPDATE staff_tasks SET done_at = NOW\(\), done_note/.test(q.sql));
  assert.match(close.sql, /auto_ref LIKE 'home-picks:%' AND auto_ref < \$1 AND done_at IS NULL/, 'past weeks only, still open only');
  assert.ok(!/done_by/.test(close.sql), 'credited to nobody');
  assert.strictEqual(close.params[0], 'home-picks:2026-12-14');
  const last = s.log.filter((q) => /auto_ref LIKE 'home-picks:%' AND auto_ref < \$1\s+AND NOT/.test(q.sql)).pop();
  assert.match(last.sql, /done_by IS NULL AND started_at IS NULL AND starts_on IS NOT NULL AND \(created_at AT TIME ZONE \$2\)::date >= starts_on \+ 3/);
  assert.deepStrictEqual(last.params, ['home-picks:2026-12-14', 'America/Chicago']);
  assert.strictEqual(HP.todayOf(sundayNight), '2026-12-13', 'Chicago, not UTC');
  assert.strictEqual(close.params[1], HP.ENDED_NOTE);
  s = setup({ last: 3, ended: [3, 3, 7] });
  assert.match(await s.api.weeklyTurn(monday), /turn for staff 5/);
  assert.deepStrictEqual(s.flowed, [3, 7], 'each helper whose past turn closed gets their next task, once');
  s = setup({ last: 3, ended: [3] });
  assert.match(await s.api.weeklyTurn(thursday), /^1 past turn\(s\) closed$/, 'said in the log');
});

test('the page says when the next turn comes: within the hour Monday to Wednesday, else Monday', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-17T18:00:00Z') });
  let s = setup({ actor: staff(3) });
  let r = res();
  await s.routes.get('GET /admin/home-picks')[1]({ query: {} }, r);
  assert.match(r.body, /No turn this week\. The next one is handed out on Monday\./);
  t.mock.timers.setTime(new Date('2026-12-15T18:00:00Z').getTime());
  s = setup({ actor: staff(3) });
  r = res();
  await s.routes.get('GET /admin/home-picks')[1]({ query: {} }, r);
  assert.match(r.body, /gets it within the hour/);
});

test('a turn the sweep closed reads "closed automatically" in the task lists, never as the owner', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /const SHOP_CLOSE_NOTES = new Set\(\['Weekly priority withdrawn', require\('\.\/tools\/lib\/home-picks'\)\.ENDED_NOTE\]\);/);
  const body = src.slice(src.indexOf('function closedByShop'), src.indexOf('\n', src.indexOf('function closedByShop')));
  const closedByShop = new Function('SHOP_CLOSE_NOTES', body + '; return closedByShop;')(new Set(['Weekly priority withdrawn', HP.ENDED_NOTE]));
  assert.strictEqual(closedByShop({ done_by: null, done_note: HP.ENDED_NOTE }), true);
  assert.strictEqual(closedByShop({ done_by: 3, done_note: HP.ENDED_NOTE }), false, 'a helper who closed it themselves');
  assert.strictEqual(closedByShop({ done_by: null, done_note: 'did it' }), false, "the owner's own Done");
  assert.match(src, /closedByShop\(t\) \? 'Closed automatically' : t\.done_by == null && me == null \? 'You'/);
  assert.match(src, /closedByShop\(t\) \? 'the shop \(automatically\)' : t\.done_by == null \? 'you'/);
});

test('the homepage feed never fails on a database hiccup: it falls back to the holiday mix', async () => {
  const broken = HP.registerHomePicks({ get() {}, post() {} }, {
    requireAdmin() {}, adminPage: String, pageHeader: String, esc: String, currentActor: () => null, read: async () => items,
    pool: { query: async () => { throw Error('db down'); } },
  });
  const got = await broken.homeShelf(items, NOW);
  assert.deepStrictEqual(got, HP.shelf(items, null, NOW));
});

test('the server wires it: the feed carries the shelf, the sweep makes the turn', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /homeShelf: \(items\) => \(HOMEPICKS \? HOMEPICKS\.homeShelf\(items\) : null\)/);
  assert.match(src, /HOMEPICKS = require\('\.\/tools\/lib\/home-picks'\)\.registerHomePicks\(app, \{[^}]*read: LIBRARY\.publicRead/);
  assert.match(src, /afterDone: \(staffId\) => taskFlowFor\(staffId, \{ now: true \}\)/);
  assert.match(src, /await step\('homepage picks turn', \(\) => HOMEPICKS\.weeklyTurn\(\)\);/);
  const lib = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'tools', 'lib', 'design-library.js'), 'utf8');
  assert.match(lib, /const home = typeof d\.homeShelf === 'function' \? await d\.homeShelf\(cache\) : null;/);
  assert.match(lib, /return \{ publicRead \};/);
});
