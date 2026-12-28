'use strict';

/* Projects (tools/lib/task-projects.js and their routes in server.js): a
 * campaign split into steps of about two hours, opened one at a time, drawn
 * on a timeline, carrying the same campaign rules every season.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const P = require('../tools/lib/task-projects');
const CAL = require('../tools/lib/marketing-calendar');
const FLOW = require('../tools/lib/task-flow');
const STAFF = require('../tools/lib/staff');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function route(signature) {
  const at = src.indexOf(signature);
  assert.notStrictEqual(at, -1, `${signature} not found in server.js`);
  return src.slice(at, src.indexOf('\n});', at));
}
const season = (id, y) => CAL.datesFor(CAL.OCCASIONS.find((o) => o.id === id), y);
const now = new Date(Date.UTC(2026, 9, 22, 18));

test('work days skip the weekend', () => {
  assert.strictEqual(P.workdayOnOrAfter('2026-10-24'), '2026-10-26', 'Saturday moves to Monday');
  assert.strictEqual(P.addWorkDays('2026-10-23', 1), '2026-10-26', 'Friday + 1 is Monday');
  assert.strictEqual(P.addWorkDays('2026-10-23', 5), '2026-10-30');
  assert.strictEqual(P.addWorkDays('nope', 1), null);
});

test('Christmas 2026 is the written-out project, dated from Oct 23 to Oct 30', () => {
  const p = P.seasonProject(season('christmas', 2026), { now, longDate: CAL.longDate });
  assert.strictEqual(p.title, 'Christmas 2026: Print the Magic of Christmas');
  assert.strictEqual(p.auto_ref, 'mcal:christmas:2026');
  assert.strictEqual(p.key_date, '2026-11-24', 'the shop is closed Nov 25 to 27');
  assert.deepStrictEqual(p.steps.map((s) => s.due_on),
    ['2026-10-23', '2026-10-26', '2026-10-27', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30']);
  assert.deepStrictEqual(p.steps.map((s) => s.step_no), [1, 2, 3, 4, 5, 6, 7]);
  for (const s of p.steps) {
    const b = FLOW.shapeBrief(s.brief);
    assert.ok(b.proof_required, `${s.title}: files are proof`);
    assert.match(b.time, /2 hours/, `${s.title}: about two hours`);
    assert.ok(b.done.includes(P.RULES_DONE), `${s.title}: checked against the campaign rules`);
  }
});

test('the shop\'s own date decides, not UTC', () => {
  /* 9pm in Chicago on Oct 22 is already Oct 23 in UTC. */
  const evening = new Date(Date.UTC(2026, 9, 23, 2));
  const p = P.seasonProject(season('valentines', 2027), { now: evening, today: '2026-10-22', longDate: CAL.longDate });
  assert.strictEqual(p.steps[0].due_on, '2026-10-23');
});

test('a locked step past its date is not painted overdue', () => {
  const svg = P.timelineSvg({ title: 't' }, [{ id: 1, step_no: 1, title: 'a', starts_on: '2026-10-20', due_on: '2026-10-20' },
    { id: 2, step_no: 2, title: 'b', starts_on: '2026-10-21', due_on: '2026-10-21' }], { today: '2026-10-26' });
  assert.strictEqual((svg.match(/fill="#dc2626"/g) || []).length, 1, 'only the step now is late');
});

test('a preset whose first day has passed starts on the next work day instead', () => {
  const later = new Date(Date.UTC(2026, 9, 28, 18));
  const p = P.seasonProject(season('christmas', 2026), { now: later, longDate: CAL.longDate });
  assert.strictEqual(p.steps[0].due_on, '2026-10-29');
});

test('every other season gets the same seven steps, named for it, from the next work day', () => {
  const e = season('valentines', 2027);
  const p = P.seasonProject(e, { now, longDate: CAL.longDate });
  assert.strictEqual(p.title, "Valentine's Day 2027 campaign");
  assert.strictEqual(p.steps.length, 7);
  assert.strictEqual(p.steps[0].due_on, '2026-10-23');
  assert.strictEqual(p.key_date, CAL.ymd(e.orderBy));
  assert.match(p.steps[0].description, new RegExp(e.push.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.strictEqual(P.seasonProject(season('halloween', 2026), { now, longDate: CAL.longDate }), null, 'orders already closed');
});

test('no step anywhere offers a product we do not sell', () => {
  const all = [P.CHRISTMAS_2026.steps, P.seasonSteps(season('valentines', 2027), { longDate: CAL.longDate })].flat();
  for (const s of all) {
    const words = JSON.stringify(s);
    assert.doesNotMatch(words, /gift wrap|wrapping paper|greeting card|holiday card/i, s.title);
  }
  assert.ok(P.RULES.some((g) => g.items.some((x) => /No gift wrap, no holiday cards/.test(x))));
});

test('Grad Era 2027: a design project and a sales project, their shared steps on the same days', () => {
  const e = season('graduation', 2027);
  const early = { today: '2026-12-01', longDate: CAL.longDate };
  const d = P.seasonProject(e, { ...early, lane: 'design' });
  const s = P.seasonProject(e, { ...early, lane: 'sales' });
  assert.strictEqual(d.auto_ref, 'mcal:graduation:2027');
  assert.strictEqual(s.auto_ref, 'mcal:graduation:2027:sales', 'its own ref, so both can exist');
  assert.match(d.title, /Ely/);
  assert.match(s.title, /Myra/);
  for (const p of [d, s]) {
    assert.ok(p.steps.length > 0 && p.steps.length <= P.STEP_MAX, `${p.title}: ${p.steps.length} steps`);
    assert.ok(p.guide && p.guide.length <= P.GUIDE_MAX, 'the guide fits');
    assert.ok(P.guideHtml(p.guide).includes('<table>'), 'the guide renders');
    for (const st of p.steps) {
      assert.ok(st.brief && st.brief.why && st.brief.done.length && st.brief.example && st.brief.time, `${st.title}: full brief`);
      assert.ok(FLOW.shapeBrief(st.brief), st.title);
      assert.ok(st.how_to && /^1\. /.test(st.how_to), `${st.title}: numbered how-to`);
      assert.ok(!P.workdayOnOrAfter(st.starts_on) || P.workdayOnOrAfter(st.starts_on) === st.starts_on, `${st.title}: a work day`);
    }
    const days = p.steps.map((x) => x.starts_on);
    assert.deepStrictEqual([...days].sort(), days, `${p.title}: steps in date order`);
  }
  const together = (p) => p.steps.filter((x) => /^Together with/.test(x.title)).map((x) => x.starts_on);
  assert.deepStrictEqual(together(d), together(s), 'each Together step is in both projects on the same day');
  assert.deepStrictEqual(together(d), ['2027-01-04', '2027-01-14', '2027-02-25', '2027-05-27', '2027-07-07']);
  assert.strictEqual(s.steps[0].starts_on, '2026-12-07', 'Myra starts with December research');
  assert.strictEqual(d.steps[0].starts_on, '2027-01-04', 'Ely starts after the Christmas rush');
  const lastCall = s.steps.find((x) => /Last call/.test(x.title));
  assert.match(lastCall.description, /June 16/);
  assert.strictEqual(CAL.ymd(e.orderBy), '2027-06-16', 'the date the steps name is the calendar\'s');
});

test('Grad Era 2027 made late keeps its fixed days: shared steps stay together, the last call stays before June 16', () => {
  const e = season('graduation', 2027);
  const at = (today, lane) => P.seasonProject(e, { today, longDate: CAL.longDate, lane });
  const shared = (p) => p.steps.filter((x) => /^Together with/.test(x.title)).map((x) => x.starts_on);
  // Ely's made by the calendar the morning of the kickoff; Myra's made weeks earlier.
  assert.deepStrictEqual(shared(at('2027-01-04', 'design')), shared(at('2026-12-01', 'sales')));
  assert.strictEqual(at('2027-01-04', 'design').steps[0].starts_on, '2027-01-04', 'the kickoff stays on its day');
  // Myra's made late (Feb 15): past steps move to that day, later ones keep theirs.
  const late = at('2027-02-15', 'sales');
  const days = late.steps.map((x) => x.starts_on);
  assert.ok(days.every((d) => d >= '2027-02-15'), 'nothing dated in the past');
  assert.deepStrictEqual([...days].sort(), days, 'still in order');
  assert.strictEqual(late.steps.find((x) => /Last call/.test(x.title)).starts_on, '2027-06-07');
  assert.deepStrictEqual(shared(late).slice(-3), ['2027-02-25', '2027-05-27', '2027-07-07']);
  // Steps without fixed days (Christmas) still count from the next work day.
  assert.strictEqual(P.seasonProject(season('christmas', 2026), { today: '2026-10-28', longDate: CAL.longDate }).steps[0].starts_on, '2026-10-29');
});

test('the calendar makes a season with written steps before generic ones', () => {
  assert.match(src, /const written = \(e\) => \(Object\.hasOwn\(PROJECTS\.SEASON_PRESETS, `\$\{e\.id\}:\$\{e\.year\}`\) \? 0 : 1\);\n  for \(const e of MKT_CAL\.dueNow\(now\)\.sort\(\(a, b\) => written\(a\) - written\(b\) \|\| a\.ads - b\.ads\)\)/);
  const due = CAL.dueNow(new Date(Date.UTC(2027, 0, 4, 15))).map((x) => `${x.id}:${x.year}`);
  assert.ok(due.includes('graduation:2027'), 'graduation is due on Jan 4');
  assert.ok(due.some((k) => !Object.hasOwn(P.SEASON_PRESETS, k)), 'beside seasons with generic steps');
});

test('Grad Era 2027 steps keep the shop\'s words: no free shipping, no fee amounts, no fast promises, no numbers from the web', () => {
  const all = [...P.GRAD_2027_DESIGN.steps, ...P.GRAD_2027_SALES.steps].map((x) => JSON.stringify(x)).join(' ') + P.GRAD_2027_DESIGN.guide;
  assert.doesNotMatch(all, /(?<!no )free shipping|same[- ]day (print|turnaround|pickup|delivery|shipping|order)|24 hours|1.2 days|guarantee|Oak Lawn|849-1854|rush[^.]{0,40}\d+ ?%/i);
  assert.match(all, /Never call or text a (phone )?number (you )?found online/i);
  assert.match(all, /5 to 10 business days/);
});

test('a season with no sales project is refused for a sales helper, never given the design steps', () => {
  const e = season('valentines', 2027);
  const a = P.seasonProject(e, { now, longDate: CAL.longDate });
  const b = P.seasonProject(e, { now, longDate: CAL.longDate, lane: 'sales' });
  assert.deepStrictEqual(b, a);
  const add = route("app.post('/admin/projects', requireAdmin");
  assert.match(add, /paths\.includes\('design'\) \? 'design' : 'sales'/);
  /* Senior night's hero image and mockups went to the sales helper (owner, 2026-12-28). */
  assert.match(add, /lane === 'sales' && paths\.includes\('sales'\) && !Object\.hasOwn\(PROJECTS\.SALES_PRESETS, season\)/);
  assert.ok(!Object.hasOwn(P.SALES_PRESETS, 'senior-night-winter:2027') && Object.hasOwn(P.SALES_PRESETS, 'graduation:2027'));
});

test('work days between two dates', () => {
  assert.strictEqual(P.workDaysBetween('2026-12-07', '2026-12-07'), 0);
  assert.strictEqual(P.workDaysBetween('2026-12-04', '2026-12-07'), 1, 'Friday to Monday');
  assert.strictEqual(P.workDaysBetween('2026-12-07', '2027-01-04'), 20);
  assert.throws(() => P.workDaysBetween('nope', '2026-12-07'));
});

test('steps open one at a time', () => {
  const steps = [{ id: 3, step_no: 3 }, { id: 1, step_no: 1, done_at: new Date() }, { id: 2, step_no: 2 }];
  assert.deepStrictEqual(P.stepStates(steps).map((s) => [s.id, s.state]), [[1, 'done'], [2, 'current'], [3, 'locked']]);
  assert.ok(P.canStart(steps, 2));
  assert.ok(!P.canStart(steps, 3), 'the next one waits');
  assert.ok(!P.canStart(steps, 1), 'a completed one is not started again');
  assert.ok(!P.canStart(steps, 99));
});

test('a step edit needs a title and dates in order', () => {
  assert.deepStrictEqual(P.shapeStepEdit({ title: '  Hero  ', starts_on: '2026-10-26', due_on: '2026-10-27' }),
    { ok: true, step: { title: 'Hero', starts_on: '2026-10-26', due_on: '2026-10-27' } });
  assert.match(P.shapeStepEdit({ title: '', starts_on: '2026-10-26', due_on: '2026-10-27' }).error, /title/);
  assert.match(P.shapeStepEdit({ title: 'x', starts_on: '2026-10-27', due_on: '2026-10-26' }).error, /before/);
  assert.match(P.shapeStepEdit({ title: 'x', starts_on: '26/10', due_on: '2026-10-26' }).error, /date/);
  assert.match(P.shapeStepEdit({ title: 'x', starts_on: '2026-02-31', due_on: '2026-03-02' }).error, /date/, 'Feb 31 is not a date');
  assert.strictEqual(P.validDate('2026-04-31'), null);
  assert.strictEqual(P.validDate('2026-04-30'), '2026-04-30');
});

test('the timeline escapes every word and marks today and the key date', () => {
  const p = { id: 1, title: '<b>x</b>', key_date: '2026-11-24', key_label: 'Last day <to> order' };
  const steps = [{ id: 1, step_no: 1, title: '<script>', starts_on: '2026-10-23', due_on: '2026-10-23', done_at: new Date() },
    { id: 2, step_no: 2, title: 'Hero', starts_on: '2026-10-26', due_on: '2026-10-26' }];
  const svg = P.timelineSvg(p, steps, { today: '2026-10-26' });
  assert.doesNotMatch(svg, /<script>|<b>x/);
  assert.match(svg, /&lt;script&gt;/);
  assert.match(svg, /Today/);
  assert.match(svg, /Last day &lt;to&gt; order: Tue Nov 24 →/, 'a deadline weeks away is named at the edge');
  assert.match(svg, /href="#step-2"/);
  assert.strictEqual(P.timelineSvg(p, [], { today: '2026-10-26' }), '');
});

test('helpers open only their own project; everything that changes one is the owner\'s', () => {
  for (const r of ['GET /admin/projects', 'GET /admin/projects/:id', 'GET /admin/projects/:id/file/:n']) assert.strictEqual(STAFF.ROUTES[r], 'any', r);
  for (const r of ['POST /admin/projects', 'POST /admin/projects/:id/steps', 'POST /admin/projects/:id/steps/:taskId',
    'POST /admin/projects/:id/files', 'POST /admin/projects/:id/archive', 'POST /admin/projects/:id/guide']) {
    assert.strictEqual(STAFF.ROUTES[r], 'owner', r);
  }
  assert.match(src, /return !!p && \(!actor \|\| actor\.kind !== 'staff' \|\| p\.assigned_to === actor\.id\);/);
  assert.match(route("app.get('/admin/projects/:id', requireAdmin"), /const p = await projectFor\(req, res\);/);
  assert.match(route("app.get('/admin/projects/:id/file/:n', requireAdmin"), /const p = await projectFor\(req, res\);/);
  assert.match(route("app.get('/admin/projects', requireAdmin"), /assigned_to = \$1/);
});

test('a later step cannot be started early, and lists show only the step now', () => {
  assert.match(route("app.post('/admin/tasks/:id/start', requireAdmin"), /if \(!PROJECTS\.canStart\(steps, id\)\)/);
  assert.match(route("app.get('/admin/my-day', requireAdmin"), /AND \$\{TASK_STEP_NOW\}/);
  assert.match(route("app.get('/admin/tasks', requireAdmin"), /AND \$\{TASK_STEP_NOW\}/);
  assert.match(route("app.get('/admin/dashboard', requireAdmin"), /AND \$\{TASK_STEP_NOW\}/);
});

test('the calendar never closes a started kit, and waits on it like an open project', () => {
  const at = src.indexOf('async function makeAutoTasks(');
  const a = src.slice(at, src.indexOf('\n}\n', at));
  assert.match(a, /AND done_at IS NULL AND started_at IS NULL`/);
  assert.match(a, /WHERE p\.assigned_to = \$1 AND p\.auto_ref LIKE 'mcal:%' AND \$\{PROJECT_OPEN\}/);
  assert.match(a, /SELECT 1 FROM staff_tasks WHERE assigned_to = \$1 AND auto_ref LIKE 'mcal:%' AND done_at IS NULL/);
  assert.match(a, /today: shopToday\(now\)/);
});

test('locked steps send no bell and count as no one\'s overdue', () => {
  assert.match(src, /WHERE done_at IS NULL AND started_at IS NULL AND \$\{TASK_STEP_NOW\} ORDER BY id DESC/);
  assert.match(src, /due_on < CURRENT_DATE AND \$\{TASK_STEP_NOW\}\)::int AS overdue/);
});

test('a project is saved whole or not at all, once per season', () => {
  const at = src.indexOf('async function saveProject(');
  const body = src.slice(at, src.indexOf('\n}\n', at));
  assert.match(body, /ON CONFLICT \(auto_ref\) DO NOTHING RETURNING id/);
  assert.match(body, /await client\.query\('BEGIN'\)/);
  assert.match(body, /await client\.query\('ROLLBACK'\)/);
});

test('files: only uploads to the task folder, at most 30, downloaded through the signed link', () => {
  assert.match(route("app.post('/admin/projects/:id/files', requireAdmin"), /CHATFILES\.pickTaskFiles\(/);
  assert.match(route("app.post('/admin/projects/:id/files', requireAdmin"), /jsonb_array_length\(files\) \+ \$3 <= \$4/);
  assert.match(route("app.get('/admin/projects/:id/file/:n', requireAdmin"), /CHATFILES\.downloadSource\(f\.url, QPHOTOS\.cloudName\(\), CHATFILES\.TASK_FOLDER\)/);
  assert.match(route("app.post('/admin/projects/:id/guide', requireAdmin"), /\^https:/);
});
