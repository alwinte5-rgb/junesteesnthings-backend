'use strict';

/* Myra's Grad Era project gains nine Challenge steps (owner, 2026-11-30: "add
 * some more challenging tasks to Myra ... she has the most opportunity in her
 * project. I am still involved in her work"). Nothing of the first 20 steps is
 * removed, each Challenge has a check-in with June, and the project made on
 * 2026-11-29 gets them once, in date order (syncGradSalesSteps). The funnel
 * pass that came after (tests/grad-funnel.test.js) merged one of the 20 and
 * added a step; the fixtures below are the 20 that project really has.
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

/* The 20 steps Myra's project was made with on 2026-11-29, and their days. */
const FIRST_20_DAYS = [
  ['Learn the grad products and write your cheat sheet', '2026-12-07'], ['Practice quote: a family graduation order', '2026-12-09'],
  ['Graduation and prom dates for 40 schools', '2026-12-11'], ['Past graduation customers', '2026-12-14'],
  ['Forty schools and groups to contact', '2026-12-16'], ['Your grad message scripts', '2026-12-18'],
  ['Together with Ely: campaign kickoff (30 minutes)', '2027-01-04'], ['The 8 questions for every grad lead', '2027-01-06'],
  ['Together with Ely: words for the school and group flyer', '2027-01-21'], ['Launch: email the first 20 schools and groups', '2027-02-01'],
  ['Follow up the first 20 and email the next 20', '2027-02-08'], ['Invite past grad customers back', '2027-02-15'],
  ['Together with Ely: February review (30 minutes)', '2027-02-25'], ['Families season: your daily grad routine for one week', '2027-03-01'],
  ['Prom send-off outreach', '2027-03-15'], ['Last-day-to-order list for every school', '2027-04-05'],
  ['Open grad quotes: one personal follow-up each', '2027-05-03'], ['Together with Ely: mid-season review (30 minutes)', '2027-05-27'],
  ['Last call before June 16', '2027-06-07'], ['Together with Ely: wrap-up and the holiday playbook', '2027-07-07'],
];
const FIRST_20 = FIRST_20_DAYS.map(([t]) => t);
const MERGED = 'The 8 questions for every grad lead';
const FUNNEL_TEST = 'Test the grad funnel from your own phone';
const steps = P.GRAD_2027_SALES.steps;
const challenges = steps.filter((s) => /^Challenge: /.test(s.title));
/* The 29 the Challenge sync makes of those 20: the preset before the funnel
   pass (the merged step back after the kickoff, the funnel test not yet in). */
/* No schools (2026-12-26) renamed two of the first 20; a Challenge the sync adds has its new title. */
const NS = P.GRAD_2027_REVISIONS[1].sales;
const renamed = (t) => (NS.removed.includes(t) ? NS.added[NS.removed.indexOf(t)] : t);
const oldTitle = (t) => (/^Challenge: /.test(t) || !NS.added.includes(t) ? t : NS.removed[NS.added.indexOf(t)]);
const OLD_29 = steps.map((s) => s.title).filter((t) => t !== FUNNEL_TEST).map(oldTitle);
OLD_29.splice(OLD_29.indexOf('Together with Ely: campaign kickoff (30 minutes)') + 1, 0, MERGED);

test('the first 20 steps are still there in their order, less the merged one and with the funnel test, and nine Challenges are added', () => {
  const now = FIRST_20.filter((t) => t !== MERGED).map(renamed);
  now.splice(now.indexOf('Launch: email the first 20 parent groups'), 0, FUNNEL_TEST);
  assert.strictEqual(JSON.stringify(steps.filter((s) => !/^Challenge: /.test(s.title)).map((s) => s.title)), JSON.stringify(now));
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

test('placeSteps slots new steps in by day without moving anyone, never ahead of started or done work', () => {
  const ex = (id, step_no, starts_on, more = {}) => ({ id, step_no, starts_on, ...more });
  const base = [ex(1, 1, '2026-12-07'), ex(2, 2, '2026-12-18'), ex(3, 3, '2027-01-04'), ex(4, 4, '2027-01-21')];
  const add = [{ id: 11, starts_on: '2026-12-21' }, { id: 12, starts_on: '2027-01-08' }, { id: 13, starts_on: '2027-01-11' }, { id: 14, starts_on: '2027-04-19' }];
  assert.strictEqual(P.placeSteps(base, add).join(), '1,2,11,3,12,13,4,14', 'by day, the last at the end');
  // The owner's own step, dated early but put last on purpose, stays last; nobody else moves.
  const owner = [...base, ex(5, 5, '2026-12-10')];
  assert.strictEqual(P.placeSteps(owner, add).join(), '1,2,11,3,12,13,4,5,14');
  // Myra started step 3 early (a late sync): nothing new goes ahead of it.
  const started = base.map((s) => (s.id === 3 ? { ...s, started: true } : s));
  assert.strictEqual(P.placeSteps(started, [{ id: 11, starts_on: '2026-12-21' }, { id: 12, starts_on: '2027-01-08' }]).join(), '1,2,3,11,12,4',
    'both after the started step, in day order');
  const done = base.map((s) => (s.id === 4 ? { ...s, done: true } : s));
  assert.strictEqual(P.placeSteps(done, [{ id: 11, starts_on: '2026-12-21' }]).join(), '1,2,3,4,11', 'never ahead of a step already done');
  // Same day as an existing step: after it.
  assert.strictEqual(P.placeSteps(base, [{ id: 9, starts_on: '2027-01-04' }]).join(), '1,2,3,9,4');
  // Undated steps are never an anchor.
  assert.strictEqual(P.placeSteps([ex(1, 1, null), ex(2, 2, '2027-02-01')], [{ id: 9, starts_on: '2027-01-01' }]).join(), '1,9,2');
});

function run({ project = { id: 5, assigned_to: 9, created_by: null }, have = FIRST_20_DAYS.map(([title, on], i) => ({ id: i + 1, title, auto_ref: null, step_no: i + 1, starts_on: on, started: false, done: false })),
               today = '2026-11-30', failAt = null } = {}) {
  const sql = [];
  let nextId = 1000;
  const client = {
    query: async (q, args) => {
      sql.push([q.replace(/\s+/g, ' ').trim(), args]);
      if (failAt && q.includes(failAt)) throw new Error('db down');
      if (/FROM task_projects/.test(q)) return { rows: project ? [project] : [] };
      if (/FROM staff_tasks WHERE project_id/.test(q)) return { rows: have };
      if (/INSERT INTO staff_tasks/.test(q)) return { rows: [{ id: nextId++ }] };
      return { rows: [], rowCount: 0 };
    },
    release() { this.released = true; },
  };
  const errors = [];
  const sandbox = {
    PROJECTS: P, FLOW, JSON, console: { log() {}, error() {} },
    shopToday: () => today,
    pool: { connect: async () => client },
    reportError: async (...a) => { errors.push(a); },
  };
  vm.createContext(sandbox);
  vm.runInContext(lift('syncGradSalesSteps') + ';this.f = syncGradSalesSteps;', sandbox);
  return { f: sandbox.f, sql, client, errors };
}

test('the project made with 20 steps gets all nine Challenges once, each on its day, slotted in by day', async () => {
  const r = run();
  assert.strictEqual(await r.f(), 9);
  const q = r.sql.map(([s]) => s);
  assert.strictEqual(q[0], 'BEGIN');
  assert.match(q[1], /WHERE auto_ref = 'mcal:graduation:2027:sales' AND archived_at IS NULL FOR UPDATE/);
  const ins = r.sql.filter(([s]) => /INSERT INTO staff_tasks/.test(s));
  assert.strictEqual(ins.length, 9);
  assert.match(ins[0][0], /ON CONFLICT \(auto_ref\) DO NOTHING RETURNING id/);
  assert.strictEqual(JSON.stringify(ins.map(([, a]) => a[7])), JSON.stringify(challenges.map((s) => s.on)), 'each on its written day');
  assert.strictEqual(JSON.stringify(ins.map(([, a]) => a[10])), JSON.stringify(challenges.map((s) => `grad2027-challenge:5:${s.on}`)));
  assert.ok(ins.every(([, a]) => a[1] === 9 && a[5] === 5), "Myra's, in her project");
  assert.ok(ins.every(([, a]) => JSON.parse(a[4]).why), 'with the full brief');
  const [upd, args] = r.sql.find(([s]) => /UPDATE staff_tasks t SET step_no = v\.n/.test(s));
  assert.match(upd, /FROM unnest\(\$1::int\[\], \$2::int\[\]\) AS v\(id, n\) WHERE t\.id = v\.id AND t\.project_id = \$3/);
  // The 29 in the preset's own order: the 20 kept theirs, each Challenge on its day.
  const byId = Object.fromEntries([...FIRST_20.map((t, i) => [i + 1, t]), ...challenges.map((c, i) => [1000 + i, c.title])]);
  assert.strictEqual(JSON.stringify(args[0].map((id) => byId[id])), JSON.stringify(OLD_29));
  assert.strictEqual(JSON.stringify(args[1]), JSON.stringify(OLD_29.map((_, i) => i + 1)));
  assert.strictEqual(args[2], 5);
  assert.strictEqual(q[q.length - 1], 'COMMIT');
  assert.ok(r.client.released);
});

test('left alone: no project, one made from the new steps, one synced before (even renamed); the owner\'s own "Challenge:" step does not block it', async () => {
  const row = (title, auto_ref = null, i = 0) => ({ id: i + 1, title, auto_ref, step_no: i + 1, starts_on: null, started: false, done: false });
  const cases = {
    'no project': { project: null },
    'made with the Challenges': { have: steps.map((s, i) => row(s.title, null, i)) },
    'synced, then a step renamed': { have: [...FIRST_20.map((t, i) => row(t, null, i)), row('Close a group', 'grad2027-challenge:5:2027-02-18', 20)] },
  };
  for (const [name, opts] of Object.entries(cases)) {
    const r = run(opts);
    assert.strictEqual(await r.f(), 0, name);
    assert.ok(!r.sql.some(([s]) => /INSERT INTO staff_tasks|UPDATE staff_tasks/.test(s)), name);
    assert.strictEqual(r.sql[r.sql.length - 1][0], 'ROLLBACK', name);
    assert.ok(r.client.released, name);
    assert.strictEqual(r.errors.length, 0, name);
  }
  const own = run({ have: [...FIRST_20.map((t, i) => row(t, null, i)).slice(0, 19), row('Challenge: call 5 past customers', null, 19)] });
  assert.strictEqual(await own.f(), 9, 'only the written Challenge titles count');
});

test('no room for all nine: nothing added, and it is reported', async () => {
  const r = run({ have: Array.from({ length: 22 }, (_, i) => ({ id: i + 1, title: 'Step ' + i, auto_ref: null, step_no: i + 1, starts_on: null, started: false, done: false })) });
  assert.strictEqual(await r.f(), 0);
  assert.ok(!r.sql.some(([s]) => /INSERT INTO staff_tasks/.test(s)));
  assert.strictEqual(r.errors.length, 1);
  assert.match(r.errors[0][1].message, /22 steps: no room for the 9 Challenge steps \(30 at most\)/);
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
