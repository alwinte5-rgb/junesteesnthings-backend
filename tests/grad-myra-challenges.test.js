'use strict';

/* Myra's Grad Era project gains nine Challenge steps (owner, 2026-11-30: "add
 * some more challenging tasks to Myra ... she has the most opportunity in her
 * project. I am still involved in her work"). Nothing of the first 20 steps is
 * removed, each Challenge has a check-in with June, and the project made on
 * 2026-11-29 gets them once, in date order (syncGradSalesSteps).
 *
 * Run: node --test tests/grad-myra-challenges.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../tools/lib/task-projects');
const FLOW = require('../tools/lib/task-flow');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function lift(name) {
  let at = src.indexOf(`function ${name}(`);
  assert.notStrictEqual(at, -1, `${name} not found in server.js`);
  if (src.slice(at - 6, at) === 'async ') at -= 6;
  let i = src.indexOf('(', at);
  for (let paren = 0; i < src.length; i++) {
    if (src[i] === '(') paren++;
    else if (src[i] === ')' && --paren === 0) { i++; break; }
  }
  let depth = 0;
  for (i = src.indexOf('{', i); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error('unbalanced braces reading ' + name);
}

/* The 20 steps Myra's project was made with on 2026-11-29. */
const FIRST_20 = [
  'Learn the grad products and write your cheat sheet', 'Practice quote: a family graduation order',
  'Graduation and prom dates for 40 schools', 'Past graduation customers', 'Forty schools and groups to contact',
  'Your grad message scripts', 'Together with Ely: campaign kickoff (30 minutes)', 'The 8 questions for every grad lead',
  'Together with Ely: words for the school and group flyer', 'Launch: email the first 20 schools and groups',
  'Follow up the first 20 and email the next 20', 'Invite past grad customers back',
  'Together with Ely: February review (30 minutes)', 'Families season: your daily grad routine for one week',
  'Prom send-off outreach', 'Last-day-to-order list for every school', 'Open grad quotes: one personal follow-up each',
  'Together with Ely: mid-season review (30 minutes)', 'Last call before June 16',
  'Together with Ely: wrap-up and the holiday playbook',
];
const steps = P.GRAD_2027_SALES.steps;
const challenges = steps.filter((s) => /^Challenge: /.test(s.title));

test('the first 20 steps are all still there, in their order, and nine Challenges are added', () => {
  assert.strictEqual(JSON.stringify(steps.filter((s) => !/^Challenge: /.test(s.title)).map((s) => s.title)), JSON.stringify(FIRST_20));
  assert.strictEqual(challenges.length, 9);
  assert.strictEqual(steps.length, 29);
  assert.ok(steps.length <= P.STEP_MAX, 'the project fits');
  assert.strictEqual(P.STEP_MAX, 30);
  assert.strictEqual(new Set(challenges.map((s) => s.on)).size, 9, 'one Challenge a day, so each keeps its own key');
  assert.ok(P.GRAD_2027_DESIGN.steps.every((s) => !/^Challenge: /.test(s.title)), "Ely's project is unchanged");
});

test('each Challenge has a check-in with June and keeps the shop\'s rules', () => {
  for (const s of challenges) {
    const words = JSON.stringify(s);
    assert.match(JSON.stringify(s.brief.gives) + s.how_to, /June/, `${s.title}: June is in it`);
    assert.ok(s.brief.proof && s.brief.proof_required, `${s.title}: proof asked`);
    assert.ok(FLOW.shapeBrief(s.brief), s.title);
    assert.doesNotMatch(words, /(?<!no )free shipping|guarantee|24 hours|discount code|\$\d/i, s.title);
  }
  const say = challenges.map((s) => JSON.stringify(s)).join(' ');
  assert.match(say, /No prices\. Leave a blank for June/, 'June sets package prices');
  assert.match(say, /Never say the fee or promise a date/);
  assert.match(say, /Never call a number you found online/);
  assert.match(say, /Never contact them and never pretend to be a customer/);
});

function run({ project = { id: 5, assigned_to: 9, created_by: null }, have = FIRST_20.map((title) => ({ title, auto_ref: null })), today = '2026-11-30', failAt = null } = {}) {
  const sql = [];
  const client = {
    query: async (q, args) => {
      sql.push([q.replace(/\s+/g, ' ').trim(), args]);
      if (failAt && q.includes(failAt)) throw new Error('db down');
      if (/FROM task_projects/.test(q)) return { rows: project ? [project] : [] };
      if (/SELECT title, auto_ref FROM staff_tasks/.test(q)) return { rows: have };
      if (/INSERT INTO staff_tasks/.test(q)) return { rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release() { this.released = true; },
  };
  const errors = [];
  const sandbox = {
    PROJECTS: P, FLOW, JSON, console: { log() {}, error() {} },
    shopToday: () => today,
    pool: { connect: async () => client },
  };
  vm.createContext(sandbox);
  vm.runInContext(lift('syncGradSalesSteps') + ';this.f = syncGradSalesSteps;', sandbox);
  return { f: sandbox.f, sql, client, errors };
}

test('the project made with 20 steps gets all nine Challenges once, each on its day, then every step is numbered by day', async () => {
  const r = run();
  assert.strictEqual(await r.f(), 9);
  const q = r.sql.map(([s]) => s);
  assert.strictEqual(q[0], 'BEGIN');
  assert.match(q[1], /WHERE auto_ref = 'mcal:graduation:2027:sales' AND archived_at IS NULL FOR UPDATE/);
  const ins = r.sql.filter(([s]) => /INSERT INTO staff_tasks/.test(s));
  assert.strictEqual(ins.length, 9);
  assert.match(ins[0][0], /ON CONFLICT \(auto_ref\) DO NOTHING/);
  assert.strictEqual(JSON.stringify(ins.map(([, a]) => a[7])), JSON.stringify(challenges.map((s) => s.on)), 'each on its written day');
  assert.strictEqual(JSON.stringify(ins.map(([, a]) => a[10])), JSON.stringify(challenges.map((s) => `grad2027-challenge:5:${s.on}`)));
  assert.ok(ins.every(([, a]) => a[1] === 9 && a[5] === 5), "Myra's, in her project");
  assert.ok(ins.every(([, a]) => JSON.parse(a[4]).why), 'with the full brief');
  const renumber = q.find((s) => /UPDATE staff_tasks t SET step_no = r\.n/.test(s));
  assert.match(renumber, /ROW_NUMBER\(\) OVER \(ORDER BY starts_on, step_no, id\)/);
  assert.match(renumber, /WHERE project_id = \$1/);
  assert.strictEqual(q[q.length - 1], 'COMMIT');
  assert.ok(r.client.released);
});

test('left alone: no project, one made from the new steps, one synced before (even renamed), or one with no room', async () => {
  const cases = {
    'no project': { project: null },
    'made with the Challenges': { have: steps.map((s) => ({ title: s.title, auto_ref: null })) },
    'synced, then a step renamed': { have: [...FIRST_20.map((title) => ({ title, auto_ref: null })), { title: 'Close a group', auto_ref: 'grad2027-challenge:5:2027-02-18' }] },
    'no room': { have: Array.from({ length: 22 }, (_, i) => ({ title: 'Step ' + i, auto_ref: null })) },
  };
  for (const [name, opts] of Object.entries(cases)) {
    const r = run(opts);
    assert.strictEqual(await r.f(), 0, name);
    assert.ok(!r.sql.some(([s]) => /INSERT INTO staff_tasks|UPDATE staff_tasks/.test(s)), name);
    assert.strictEqual(r.sql[r.sql.length - 1][0], 'ROLLBACK', name);
    assert.ok(r.client.released, name);
  }
});

test('a Challenge day already past when it syncs moves to today; a failure rolls everything back', async () => {
  const late = run({ today: '2026-12-22' });
  await late.f();
  const days = late.sql.filter(([s]) => /INSERT INTO staff_tasks/.test(s)).map(([, a]) => a[7]);
  assert.strictEqual(days[0], '2026-12-22', 'the Dec 21 step opens today, not in the past');
  assert.strictEqual(days[1], '2027-01-08');
  const broken = run({ failAt: 'UPDATE staff_tasks' });
  await assert.rejects(broken.f(), /db down/);
  assert.strictEqual(broken.sql[broken.sql.length - 1][0], 'ROLLBACK');
  assert.ok(broken.client.released);
});

test('it runs at boot after the staff tables, and a failure is reported, not fatal', () => {
  const boot = src.slice(src.indexOf('await initStaffTables();'), src.indexOf("console.log('Database ready.');"));
  assert.match(boot, /await syncGradSalesSteps\(\)\.catch\(\(e\) => \{[\s\S]*reportError\('grad-sales-sync', e\)/);
});
