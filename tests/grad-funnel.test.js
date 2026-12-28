'use strict';

/* Grad Era 2027, the funnel pass (owner, 2026-11-30: "make sure tasks align
 * with our funnel and if they dont add relevant tasks and remove redundant
 * tasks"). Ely's and Myra's steps say what the shop's own systems do: a lead
 * Myra finds goes on Leads as "I found this customer" (the automatic lead
 * follow-ups skip those), her quote note comes after the automatic reminder,
 * "Text GRAD" leads every printed piece, and the last day to order is the
 * shop's 2 weeks. Two steps added (Ely's launch kit, Myra's test of every way
 * in), one merged away (the 8 questions, now in the practice call), one moved
 * (the email pictures, before the first email). Projects made before it get
 * the same changes once (syncGradFunnel), touching only steps nobody started.
 *
 * Run: node --test tests/grad-funnel.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../tools/lib/task-projects');
const FLOW = require('../tools/lib/task-flow');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const guide = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'guides', 'grad-era-2027.md'), 'utf8');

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

const ELY = P.GRAD_2027_DESIGN;
const MYRA = P.GRAD_2027_SALES;
const REV = P.GRAD_2027_REVISION;
const LAUNCH_KIT = REV.design.added[0];
const FUNNEL_TEST = REV.sales.added[0];
const MERGED = REV.sales.removed[0];
const PICTURES = 'Graduation email pictures';
const find = (preset, title) => preset.steps.find((s) => s.title === title);
const words = (s) => JSON.stringify(s);

/* What each project was made with, before the funnel pass (main at #604):
   Ely's 20 and Myra's 29 (her 20 plus the nine Challenges), with their days. */
const ELY_OLD = [
  ['Together with Myra: campaign kickoff (30 minutes)', '2027-01-04'], ['Grad product lineup: what we sell and what is missing', '2027-01-05'],
  ['The campaign look: headline, colors, fonts, hero sketch', '2027-01-06'], ['Photo and video shot list for June', '2027-01-07'],
  ['Four graduation family shirt designs', '2027-01-11'], ['Prom send-off designs', '2027-01-13'], ['Kindergarten and 8th grade designs', '2027-01-15'],
  ['Yard sign, banner and backdrop layouts', '2027-01-19'], ['Together with Myra: school and group flyer', '2027-01-21'],
  ['Campaign hero, website banner, email header and ad pictures', '2027-01-25'], ['The graduation page: photos and a phone check', '2027-01-27'],
  ['Eight flat product mockups', '2027-01-28'], ['February posts: schools and early families', '2027-02-01'], ["Two Reels from June's clips", '2027-02-10'],
  ['Together with Myra: February review (30 minutes)', '2027-02-25'], ['March and April posts: families and prom', '2027-03-01'],
  [PICTURES, '2027-04-01'], ['May and June posts: order-by countdown', '2027-04-28'],
  ['Together with Myra: mid-season review (30 minutes)', '2027-05-27'], ['Together with Myra: wrap-up and the holiday playbook', '2027-07-07'],
];
/* The funnel pass is checked on today's January days: Ely's were pulled forward
   on 2026-12-27 by a pass of their own (grad2027-ely-earlier, at the end). */
for (const row of ELY_OLD) {
  const now = find(ELY, row[0]) || (row[0] === 'Together with Myra: school and group flyer' ? find(ELY, 'Together with Myra: parent group flyer') : null);
  // The page check now shares the launch kit's day; a step put in goes after its equals, so here it keeps its old day.
  if (now && row[0] !== PICTURES && row[0] !== 'The graduation page: photos and a phone check') row[1] = now.on;
}
const MYRA_OLD = MYRA.steps.filter((s) => s.title !== FUNNEL_TEST).map((s) => [s.title, s.on]);
MYRA_OLD.splice(MYRA_OLD.findIndex(([t]) => t === 'Together with Ely: campaign kickoff (30 minutes)') + 1, 0, [MERGED, '2027-01-06']);
const rows = (list, more = {}) => list.map(([title, on], i) => ({ id: i + 1, title, step_no: i + 1, starts_on: on, started: false, done: false, touched: false, ...(more[title] || {}) }));

/* ── What the steps say ─────────────────────────────────────────────────── */

test('the funnel steps: added, merged, moved, and both projects still fit', () => {
  assert.strictEqual(ELY.steps.length, 24, '21 and the three design approvals (2026-12-27)');
  assert.strictEqual(MYRA.steps.length, 29);
  assert.ok(ELY.steps.length <= P.STEP_MAX && MYRA.steps.length <= P.STEP_MAX);
  assert.strictEqual(find(ELY, LAUNCH_KIT).on, '2027-01-15');
  assert.strictEqual(find(MYRA, FUNNEL_TEST).on, '2027-01-28', 'a work day before the Feb 1 launch');
  assert.strictEqual(find(MYRA, MERGED), undefined);
  assert.strictEqual(find(ELY, PICTURES).on, '2027-03-15');
  const practice = MYRA.steps.find((s) => /^Challenge: the hard questions/.test(s.title));
  assert.match(practice.how_to, /Learn the 8 questions/, 'the 8 questions live on in the practice call');
  assert.match(practice.how_to, /one who leaves out some of the 8/);
  for (const preset of [ELY, MYRA]) {
    const days = preset.steps.map((s) => s.on);
    assert.deepStrictEqual([...days].sort(), days, `${preset.key}: in day order`);
    for (const s of preset.steps) {
      assert.ok(![0, 6].includes(new Date(s.on + 'T12:00:00Z').getUTCDay()), `${s.title}: a work day`);
      assert.ok(FLOW.shapeBrief(s.brief), s.title);
    }
  }
  for (const day of ['2027-01-04', '2027-01-14', '2027-02-25', '2027-05-27', '2027-07-07']) {
    assert.ok(ELY.steps.some((s) => s.on === day && /^Together/.test(s.title)) && MYRA.steps.some((s) => s.on === day && /^Together/.test(s.title)), day);
  }
});

test('every step matches what the shop does by itself', () => {
  const all = [...ELY.steps, ...MYRA.steps];
  const say = all.map(words).join(' ');
  // The shop's rules (feedback: marketing rules).
  assert.doesNotMatch(say, /Oak Lawn|849-1854|(?<![Nn]o )free shipping|same[- ]day (rush|turnaround|printing)|rush fee of|\d+ ?% (rush|fee)/i);
  // The last day to order is 2 weeks before a ceremony, never 3 weeks or 21 days.
  assert.doesNotMatch(say + guide, /3 weeks before|21 days|minus 21/);
  assert.match(find(MYRA, 'Last-day-to-order list for every school').how_to, /ceremony date minus 14 days/);
  assert.match(guide, /last day to order is 2 weeks before the ceremony/);
  // Leads Myra finds are hers and are never followed up by the system.
  for (const t of ['Forty schools and groups to contact', 'Prom send-off outreach']) assert.match(find(MYRA, t).how_to, /I found this customer/, t);
  assert.match(find(MYRA, 'Follow up the first 20 and email the next 20').how_to, /never follows up a lead you found/);
  assert.doesNotMatch(say, /log each (one )?as a lead/i, 'partners go on a sheet, past customers on their quote');
  // Her quote note comes after the system's own 3-day reminder, not on top of it.
  assert.doesNotMatch(say + guide, /personal one after 3 days|not accepted after 3 days: one personal note/);
  assert.match(find(MYRA, 'Families season: your daily grad routine for one week').how_to, /one reminder 3 days after a quote/);
  // GRAD texters already have the grad questions: nobody asks them again.
  assert.match(find(MYRA, 'Families season: your daily grad routine for one week').how_to, /"You texted:" already got the grad questions/);
  // "Text GRAD" leads every printed piece and the posts; DM GRAD is gone from captions.
  for (const s of [find(ELY, 'Together with Myra: parent group flyer'), find(MYRA, 'Together with Ely: words for the parent group flyer')]) {
    assert.match(s.how_to, /Text GRAD to \(773\) 900-4592/, s.title);
  }
  assert.doesNotMatch(say, /DM us GRAD/);
});

test('nothing is done twice: one step tests the doors, one checks the look', () => {
  const taps = [...ELY.steps, ...MYRA.steps].filter((s) => /Tap each button/.test(s.how_to));
  assert.deepStrictEqual(taps.map((s) => s.title), [FUNNEL_TEST]);
  assert.doesNotMatch(find(ELY, 'The graduation page: photos and a phone check').how_to, /text GRAD|Tap/i);
  assert.match(find(MYRA, FUNNEL_TEST).how_to, /text GRAD to \(773\) 900-4592 from your own phone/);
  assert.match(find(MYRA, FUNNEL_TEST).how_to, /Ask June to let both test leads go/);
  // Past prom customers hear from Myra once in the spring, not twice.
  assert.match(find(MYRA, 'Prom send-off outreach').how_to, /do not email them again/);
  // The prom dates come from her December sheet, not a second search.
  assert.match(find(MYRA, 'Prom send-off outreach').how_to, /prom dates on your December sheet/);
});

test('the launch kit never posts, spends or prices anything, and the guide has the Instagram GRAD answer', () => {
  const kit = find(ELY, LAUNCH_KIT);
  assert.match(kit.how_to, /June sets the budget and switches each one on/);
  assert.ok(kit.brief.done.includes('Nothing posted, switched on or paid for by you'));
  assert.match(kit.how_to, /The Instagram GRAD answer/);
  assert.match(guide, /\*\*The Instagram GRAD answer\*\*/);
  const answer = guide.slice(guide.indexOf('**The Instagram GRAD answer**'));
  assert.match(answer.split('\n')[1], /^"Congrats to your grad!.*jtees\.net\/graduation.*text GRAD to \(773\) 900-4592\."$/);
  assert.match(guide, /\| Jan 15 \| Launch kit/);
  assert.match(guide, /\| Jan 28 \| Test every way in/);
});

test('the revision names the guide the old projects were made with, never the new one', () => {
  assert.strictEqual(REV.name, 'grad2027-funnel');
  assert.ok(REV.guides.every((h) => /^[0-9a-f]{64}$/.test(h)));
  assert.ok(!REV.guides.includes(P.guideHash(guide)), 'the new guide must not read as the old one');
  assert.strictEqual(P.guideHash('a\r\nb\n\n'), P.guideHash('a\nb'), 'line ends and trailing space do not count');
  assert.notStrictEqual(P.guideHash('a'), P.guideHash('b'));
  for (const t of [...REV.design.added, ...REV.sales.added]) assert.ok(find(ELY, t) || find(MYRA, t), t);
  for (const t of Object.keys(REV.design.moved)) assert.ok(find(ELY, t), t);
});

/* ── reviseSteps ────────────────────────────────────────────────────────── */

test("Myra's old project: the merged step out, the funnel test in on its day, every untouched step reworded", () => {
  const r = P.reviseSteps(rows(MYRA_OLD), MYRA, REV.sales, { today: '2026-12-02' });
  assert.ok(r.stale);
  assert.deepStrictEqual(r.remove, [MYRA_OLD.findIndex(([t]) => t === MERGED) + 1]);
  assert.deepStrictEqual(r.kept, []);
  assert.deepStrictEqual(r.add.map((s) => [s.title, s.starts_on, s.due_on]), [[FUNNEL_TEST, '2027-01-28', '2027-01-28']]);
  assert.strictEqual(r.update.length, 28);
  const lastDay = r.update.find((u) => u.id === MYRA_OLD.findIndex(([t]) => t === 'Last-day-to-order list for every school') + 1);
  assert.match(lastDay.how_to, /minus 14 days/);
  assert.ok(r.update.every((u) => !u.starts_on), 'nothing of hers moves');
});

test('started, done or worked-on steps are never changed or removed; renamed ones are the owner\'s', () => {
  const have = rows(MYRA_OLD, {
    [MERGED]: { started: true, touched: true },
    'Your grad message scripts': { done: true, touched: true },
    'Past graduation customers': { touched: true },          // files or a conversation on it
    'Prom send-off outreach': { title: 'Prom outreach (June\'s words)' },
  });
  const r = P.reviseSteps(have, MYRA, REV.sales, { today: '2026-12-02' });
  assert.deepStrictEqual(r.remove, []);
  assert.deepStrictEqual(r.kept, [have.find((x) => x.title === MERGED).id]);
  const ids = new Set(r.update.map((u) => u.id));
  for (const t of [MERGED, 'Your grad message scripts', 'Past graduation customers', "Prom outreach (June's words)"]) {
    assert.ok(!ids.has(have.find((x) => x.title === t).id), t);
  }
  assert.strictEqual(r.update.length, 25);
});

test("Ely's old project: the launch kit in, the email pictures moved only while still on April 1", () => {
  const r = P.reviseSteps(rows(ELY_OLD), ELY, REV.design, { today: '2026-12-02' });
  assert.ok(r.stale);
  assert.deepStrictEqual(r.add.map((s) => [s.title, s.starts_on]), [[LAUNCH_KIT, '2027-01-15']]);
  assert.deepStrictEqual(r.remove, []);
  const pic = r.update.find((u) => u.id === ELY_OLD.findIndex(([t]) => t === PICTURES) + 1);
  assert.strictEqual(pic.starts_on, '2027-03-15');
  assert.strictEqual(pic.due_on, '2027-03-15');
  assert.strictEqual(r.update.filter((u) => u.starts_on).length, 1);
  // June moved it herself: her day stays, the words still change.
  const hers = P.reviseSteps(rows(ELY_OLD, { [PICTURES]: { starts_on: '2027-04-08' } }), ELY, REV.design, { today: '2026-12-02' });
  const p2 = hers.update.find((u) => u.id === ELY_OLD.findIndex(([t]) => t === PICTURES) + 1);
  assert.strictEqual(p2.starts_on, undefined);
  assert.match(p2.how_to, /Prom \(from about March 20\)/);
  // Late: a day gone by moves to today.
  const late = P.reviseSteps(rows(ELY_OLD), ELY, REV.design, { today: '2027-03-17' });
  assert.strictEqual(late.update.find((u) => u.starts_on).starts_on, '2027-03-17');
  assert.strictEqual(late.add[0].starts_on, '2027-03-17');
});

test('a project made from the new steps is not stale and gets nothing added or taken out', () => {
  for (const [preset, change] of [[ELY, REV.design], [MYRA, REV.sales]]) {
    const r = P.reviseSteps(rows(preset.steps.map((s) => [s.title, s.on])), preset, change, { today: '2026-12-02' });
    assert.strictEqual(r.stale, false, preset.key);
    assert.deepStrictEqual([r.add, r.remove, r.kept], [[], [], []], preset.key);
    assert.ok(r.update.every((u) => !u.starts_on), preset.key);
  }
  // Even with the new step renamed by the owner before the sync saw it.
  const renamed = rows(MYRA.steps.map((s) => [s.title === FUNNEL_TEST ? 'Myra tests the funnel' : s.title, s.on]));
  assert.strictEqual(P.reviseSteps(renamed, MYRA, REV.sales, { today: '2026-12-02' }).stale, false);
  assert.throws(() => P.reviseSteps([], MYRA, REV.sales, { today: 'soon' }), /YYYY-MM-DD/);
});

/* ── syncGradFunnel (server.js), against a fake database ────────────────── */

const OLD_GUIDE = 'The guide the projects were made with.\n';
function run({ projects = { 'mcal:graduation:2027': { id: 4, assigned_to: 7, created_by: null, guide: OLD_GUIDE },
  'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: OLD_GUIDE } },
steps = { 4: rows(ELY_OLD), 5: rows(MYRA_OLD).map((r) => ({ ...r, id: r.id + 100 })) }, claimed = [], today = '2026-12-02', failAt = null,
revisions = [{ ...REV, guides: [P.guideHash(OLD_GUIDE)] }], blogs = [] } = {}) {
  const sql = [];
  let nextId = 1000;
  /* The project's steps as the database holds them, so the order is worked
     out from what is there after the writes. */
  const state = Object.fromEntries(Object.entries(steps).map(([pid, list]) => [pid, list.map((r) => ({ ...r }))]));
  const client = {
    query: async (q, args) => {
      const one = q.replace(/\s+/g, ' ').trim();
      sql.push([one, args]);
      if (failAt && one.includes(failAt)) throw new Error('db down');
      if (/FROM task_projects/.test(one)) return { rows: projects[args[0]] ? [projects[args[0]]] : [] };
      if (/INSERT INTO once_fixes/.test(one)) return { rows: claimed.includes(args[0]) ? [] : [{ '?column?': 1 }] };
      if (/FROM staff_tasks t WHERE t.project_id/.test(one)) return { rows: (state[args[0]] || []).map((r) => ({ ...r })) };
      if (/FROM staff_tasks WHERE project_id = \$1 AND NOT/.test(one)) {
        return { rows: (state[args[0]] || []).filter((r) => !args[1].includes(r.id)).map((r) => ({ ...r })) };
      }
      if (/UPDATE staff_tasks t SET description/.test(one)) {
        const r = (state[args[1]] || []).find((x) => x.id === args[0] && !x.touched);
        if (r && args[5]) r.starts_on = args[5];
        return { rows: [], rowCount: r ? 1 : 0 };
      }
      if (/DELETE FROM staff_tasks/.test(one)) {
        const out = (state[args[1]] || []).filter((x) => args[0].includes(x.id) && !x.touched);
        state[args[1]] = state[args[1]].filter((x) => !out.includes(x));
        return { rows: out.map((x) => ({ id: x.id })) };
      }
      if (/INSERT INTO staff_tasks/.test(one)) return { rows: [{ id: nextId++ }] };
      return { rows: [], rowCount: 0 };
    },
    releases: 0,
    release() { this.releases++; },
  };
  const errors = [];
  const sandbox = {
    PROJECTS: { ...P, GRAD_2027_REVISION: revisions[0], GRAD_2027_REVISIONS: revisions },
    FLOW, JSON, String, Set, Map, Error, console: { log() {}, error() {} },
    shopToday: () => today,
    pool: { connect: async () => client, query: async () => ({ rows: blogs.map((auto_ref) => ({ auto_ref })) }) },
    reportError: async (...a) => { errors.push(a); },
  };
  vm.createContext(sandbox);
  vm.runInContext(lift('syncGradFunnel') + ';this.f = syncGradFunnel;', sandbox);
  return { f: sandbox.f, sql, client, errors, of: (pid) => sql.filter(([, a]) => Array.isArray(a) && a.includes(pid)) };
}

test('both old projects get the pass once: claimed, reworded, merged step out, new steps placed by day, guides updated', async () => {
  const r = run();
  assert.strictEqual(await r.f(), 2);
  const q = r.sql.map(([s]) => s);
  assert.strictEqual(q.filter((s) => s === 'BEGIN').length, 2);
  assert.strictEqual(q.filter((s) => s === 'COMMIT').length, 2);
  assert.strictEqual(r.client.releases, 2);
  assert.match(q[1], /WHERE auto_ref = \$1 AND archived_at IS NULL FOR UPDATE/);
  const claims = r.sql.filter(([s]) => /INSERT INTO once_fixes/.test(s)).map(([s, a]) => [s, a[0]]);
  assert.deepStrictEqual(claims.map(([, n]) => n), ['grad2027-funnel:4', 'grad2027-funnel:5']);
  assert.match(claims[0][0], /ON CONFLICT DO NOTHING RETURNING 1/);
  // Only untouched steps are written, and only in their own project.
  const upd = r.sql.filter(([s]) => /UPDATE staff_tasks t SET description/.test(s));
  const untouched = /t\.started_at IS NULL AND t\.done_at IS NULL AND t\.files = '\[\]'::jsonb AND NOT EXISTS \(SELECT 1 FROM mail_threads m WHERE m\.task_id = t\.id\)/;
  assert.ok(upd.every(([s]) => /WHERE t\.id = \$1 AND t\.project_id = \$2 AND /.test(s) && untouched.test(s)), 'each write re-checks untouched');
  // 20 less the two school steps the funnel pass does not know by their old titles (the no-schools pass renames them).
  assert.strictEqual(upd.filter(([, a]) => a[1] === 4).length, 18);
  assert.strictEqual(upd.filter(([, a]) => a[1] === 5).length, 28);
  assert.ok(upd.every(([, a]) => JSON.parse(a[4]).why), 'with the full brief');
  const moved = upd.filter(([, a]) => a[5]);
  assert.deepStrictEqual(moved.map(([, a]) => [a[0], a[5], a[6]]), [[ELY_OLD.findIndex(([t]) => t === PICTURES) + 1, '2027-03-15', '2027-03-15']]);
  // The merged step: deleted only if still untouched, in her project.
  const [del, dargs] = r.sql.find(([s]) => /DELETE FROM staff_tasks/.test(s));
  assert.match(del, /t\.project_id = \$2 AND /);
  assert.match(del, untouched);
  assert.strictEqual(JSON.stringify(dargs), JSON.stringify([[100 + MYRA_OLD.findIndex(([t]) => t === MERGED) + 1], 5]));
  // The new steps, with their days, the assignee and the full brief.
  const ins = r.sql.filter(([s]) => /INSERT INTO staff_tasks/.test(s));
  assert.deepStrictEqual(ins.map(([, a]) => [a[0], a[1], a[5], a[7]]), [[LAUNCH_KIT, 7, 4, '2027-01-15'], [FUNNEL_TEST, 9, 5, '2027-01-28']]);
  assert.ok(ins.every(([, a]) => JSON.parse(a[4]).done.length));
  // Each project ends in the new preset's order, numbered 1..n.
  const order = r.sql.filter(([s]) => /UPDATE staff_tasks t SET step_no = v\.n/.test(s));
  assert.strictEqual(order.length, 2);
  const titleOf = (pid) => {
    const m = new Map((pid === 4 ? rows(ELY_OLD) : rows(MYRA_OLD).map((x) => ({ ...x, id: x.id + 100 }))).map((x) => [x.id, x.title]));
    ins.forEach(([, a], i) => m.set(1000 + i, a[0]));
    return m;
  };
  for (const [pid, preset] of [[4, ELY], [5, MYRA]]) {
    const [, [ids, nums, p]] = order.find(([, a]) => a[2] === pid);
    /* Ely's old project still has the two school titles: the no-schools pass (next) renames them. */
    const NS = P.GRAD_2027_REVISIONS[1].design;
    /* The design approvals come in a later pass of their own. */
    const then = preset.steps.filter((s) => !P.GRAD_2027_REVISIONS[3].design.added.includes(s.title));
    const was = (t) => (pid === 4 && NS.added.includes(t) ? NS.removed[NS.added.indexOf(t)] : t);
    assert.strictEqual(JSON.stringify(ids.map((id) => titleOf(pid).get(id))), JSON.stringify(then.map((s) => was(s.title))), preset.key);
    assert.strictEqual(JSON.stringify(nums), JSON.stringify(then.map((_, i) => i + 1)));
    assert.strictEqual(p, pid);
  }
  const guides = r.sql.filter(([s]) => /UPDATE task_projects SET guide/.test(s));
  assert.deepStrictEqual(guides.map(([, a]) => [a[0], a[1] === ELY.guide && a[1] === MYRA.guide]), [[4, true], [5, true]]);
  assert.strictEqual(r.errors.length, 0);
});

test('left alone: no project, already done once, or made from the new steps (claimed, nothing changed)', async () => {
  const none = run({ projects: {} });
  assert.strictEqual(await none.f(), 0);
  assert.ok(!none.sql.some(([s]) => /once_fixes|UPDATE staff|UPDATE task|DELETE|INSERT INTO staff_tasks/.test(s)));
  assert.strictEqual(none.sql.filter(([s]) => s === 'ROLLBACK').length, 2);

  const twice = run({ claimed: ['grad2027-funnel:4', 'grad2027-funnel:5'] });
  assert.strictEqual(await twice.f(), 0);
  assert.ok(!twice.sql.some(([s]) => /UPDATE staff|UPDATE task|DELETE|INSERT INTO staff_tasks|FROM staff_tasks/.test(s)));
  assert.strictEqual(twice.sql.filter(([s]) => s === 'ROLLBACK').length, 2);

  const fresh = run({
    projects: { 'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: MYRA.guide } },
    steps: { 5: rows(MYRA.steps.map((s) => [s.title === FUNNEL_TEST ? 'Renamed by June' : s.title, s.on])) },
  });
  assert.strictEqual(await fresh.f(), 0);
  assert.ok(fresh.sql.some(([s, a]) => /INSERT INTO once_fixes/.test(s) && a[0] === 'grad2027-funnel:5'), 'claimed, so never looked at again');
  assert.ok(!fresh.sql.some(([s]) => /UPDATE staff|UPDATE task|DELETE|INSERT INTO staff_tasks/.test(s)), 'nothing changed, nothing re-added');
  assert.deepStrictEqual(fresh.sql.filter(([s]) => s === 'COMMIT').length, 1);
});

test('a guide the owner rewrote is kept; the steps still get the pass', async () => {
  const r = run({ projects: { 'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: 'June wrote her own.' } } });
  assert.strictEqual(await r.f(), 1);
  assert.ok(!r.sql.some(([s]) => /UPDATE task_projects SET guide/.test(s)));
  assert.ok(r.sql.some(([s]) => /DELETE FROM staff_tasks/.test(s)), 'the old steps still told it apart');
});

test('no room: its steps are kept and it is reported once (claimed); a failure rolls back and is thrown', async () => {
  const full = rows([...MYRA_OLD, ...Array.from({ length: 2 }, (_, i) => [`June's step ${i}`, '2027-07-08'])]);
  const r = run({ projects: { 'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: OLD_GUIDE } }, steps: { 5: full } });
  assert.strictEqual(full.length, 31);
  // 31 - 1 + 1 = 31 > 30: the steps stay as they are; the old guide is still replaced.
  assert.strictEqual(await r.f(), 1);
  assert.ok(!r.sql.some(([s]) => /UPDATE staff|DELETE|INSERT INTO staff_tasks/.test(s)));
  assert.ok(r.sql.some(([s]) => /UPDATE task_projects SET guide/.test(s)));
  assert.strictEqual(r.errors.length, 1);
  assert.match(r.errors[0][1].message, /Project 5 would have 31 steps after grad2027-funnel \(30 at most\): its steps are left as they are/);
  assert.strictEqual(r.sql[r.sql.length - 1][0], 'COMMIT', 'claimed, so the report comes once, not at every boot');

  const broken = run({ failAt: 'DELETE FROM staff_tasks' });
  await assert.rejects(broken.f(), /db down/);
  assert.strictEqual(broken.sql[broken.sql.length - 1][0], 'ROLLBACK');
  assert.strictEqual(broken.client.releases, 2, 'the first lane committed; the second rolled back and was released');
});

test("Ely's old project is still found when June moved the pictures and rewrote the guide: by its old words", async () => {
  const old = rows(ELY_OLD, { [PICTURES]: { starts_on: '2027-04-08' } }).map((x) => ({ ...x, how_to: 'the words it was made with' }));
  const plan = P.reviseSteps(old, ELY, REV.design, { today: '2026-12-02' });
  assert.ok(plan.stale);
  assert.deepStrictEqual(plan.add.map((a) => a.title), [LAUNCH_KIT]);
  const r = run({ projects: { 'mcal:graduation:2027': { id: 4, assigned_to: 7, created_by: null, guide: 'June wrote her own.' } }, steps: { 4: old } });
  assert.strictEqual(await r.f(), 1);
  assert.ok(r.sql.some(([s, a]) => /INSERT INTO staff_tasks/.test(s) && a[0] === LAUNCH_KIT));
  assert.ok(!r.sql.some(([s]) => /UPDATE task_projects SET guide/.test(s)), 'her guide is kept');
  // The new steps' own words are not "old": a fresh project is never stale.
  const fresh = rows(ELY.steps.map((x) => [x.title, x.on])).map((x) => ({ ...x, how_to: find(ELY, x.title).how_to }));
  assert.strictEqual(P.reviseSteps(fresh, ELY, REV.design, { today: '2026-12-02' }).stale, false);
});

test('it runs at boot after the Challenge sync, and a failure is reported, not fatal', () => {
  const boot = src.slice(src.indexOf('await initStaffTables();'), src.indexOf("console.log('Database ready.');"));
  assert.ok(boot.indexOf('await syncGradSalesSteps()') < boot.indexOf('await syncGradFunnel()'));
  assert.match(boot, /await syncGradFunnel\(\)\.catch\(\(e\) => \{[\s\S]*reportError\('grad-funnel-sync', e\)/);
  // once_fixes is made in initStaffTables, which runs first.
  const staff = lift('initStaffTables');
  assert.ok(staff.includes('once_fixes (name TEXT PRIMARY KEY'), 'once_fixes is there before the sync runs');
});

/* ── No schools (owner, 2026-12-26: "schools require different documentation
   that I dont have ... remove schools") ─────────────────────────────────── */

const NOSCH = P.GRAD_2027_REVISIONS[1];

test('no schools: nobody is sent to sell to a school, and the family\'s school details stay', () => {
  assert.deepStrictEqual(P.GRAD_2027_REVISIONS.map((r) => r.name), ['grad2027-funnel', 'grad2027-no-schools', 'grad2027-finder-label', 'grad2027-approve-designs', 'grad2027-ely-earlier'], 'the funnel pass first, each once');
  assert.strictEqual(P.GRAD_2027_REVISIONS[0], REV);
  // The guide main had at cbb98e8 (the funnel pass wrote it): checked against `git show cbb98e8:tools/lib/guides/grad-era-2027.md`.
  assert.deepStrictEqual(NOSCH.guides, ['3bc2f6622e93607d5c72a107ee54bcca9c11f1af453c920fcda7fd3fb9ec804a']);
  for (const lane of [NOSCH.design, NOSCH.sales]) {
    assert.deepStrictEqual(Object.entries(lane.renamed), lane.added.map((t, i) => [t, lane.removed[i]]), 'each new title names the old one it replaces');
  }
  assert.ok(!NOSCH.guides.includes(P.guideHash(guide)), 'the new guide must not read as the old one');
  /* Words, not titles: "Forty schools and groups to contact" (Dec 16) keeps its title, so a project
     where Myra already did it does not get it again as new work; its words say "Not schools". */
  const say = [...ELY.steps, ...MYRA.steps].map((st) => words({ ...st, title: '' })).join(' ') + guide;
  for (const re of [/school (or group )?email/i, /schools and groups/i, /class shirts for schools/i, /\bPTO\b/, /prom committee or student council contact/,
    /schools contacted/, /school outreach/, /who pays \(the school/, /for the copies schools print/, /schools, teams, churches/i]) {
    assert.doesNotMatch(say, re);
  }
  assert.match(guide, /Not schools/);
  assert.match(find(MYRA, 'Forty schools and groups to contact').how_to, /^1\. Not schools: a school buying from us needs vendor paperwork/);
  assert.match(find(MYRA, 'Prom send-off outreach').how_to, /Not schools, and not their prom committees/);
  // The grad's own school stays: colors, mascot, ceremony dates.
  assert.match(guide, /the grad's name; school and colors; ceremony date/);
  assert.match(find(MYRA, 'Last-day-to-order list for every school').how_to, /ceremony date minus 14 days/);
  for (const t of [...NOSCH.design.added, ...NOSCH.sales.added]) assert.ok(find(ELY, t) || find(MYRA, t), t);
  for (const t of [...NOSCH.design.removed, ...NOSCH.sales.removed]) assert.ok(!find(ELY, t) && !find(MYRA, t), t);
});

test('no schools: a project made before it swaps the school steps for the group steps, once, and gets the new guide', async () => {
  const back = Object.fromEntries([...NOSCH.design.added.map((t, i) => [t, NOSCH.design.removed[i]]), ...NOSCH.sales.added.map((t, i) => [t, NOSCH.sales.removed[i]])]);
  const before = (preset) => preset.steps.map((st) => [back[st.title] || st.title, st.on]);
  const ely = rows(before(ELY)), myra = rows(before(MYRA)).map((r) => ({ ...r, id: r.id + 100 }));
  const r = run({ steps: { 4: ely, 5: myra }, claimed: ['grad2027-funnel:4', 'grad2027-funnel:5'], today: '2026-12-28',
    revisions: [REV, { ...NOSCH, guides: [P.guideHash(OLD_GUIDE)] }] });
  assert.strictEqual(await r.f(), 2);
  const claims = r.sql.filter(([s]) => /INSERT INTO once_fixes/.test(s)).map(([, a]) => a[0]);
  assert.deepStrictEqual(claims, ['grad2027-funnel:4', 'grad2027-funnel:5', 'grad2027-no-schools:4', 'grad2027-no-schools:5']);
  const dels = r.sql.filter(([s]) => /DELETE FROM staff_tasks/.test(s)).map(([, a]) => [a[1], a[0]]);
  const idOf = (list, t) => list.find((x) => x.title === t).id;
  assert.deepStrictEqual(dels, [[4, NOSCH.design.removed.map((t) => idOf(ely, t))], [5, NOSCH.sales.removed.map((t) => idOf(myra, t))]]);
  const ins = r.sql.filter(([s]) => /INSERT INTO staff_tasks/.test(s)).map(([, a]) => [a[0], a[5], a[7]]);
  assert.deepStrictEqual(ins, [
    ['Together with Myra: parent group flyer', 4, '2027-01-14'], ['February posts: parent groups and early families', 4, '2027-02-01'],
    ['Together with Ely: words for the parent group flyer', 5, '2027-01-14'], ['Challenge: a second group email, to test which gets more replies', 5, '2027-01-26'],
    ['Launch: email the first 20 parent groups', 5, '2027-02-01'],
  ], 'on their own days');
  const g = r.sql.filter(([s]) => /UPDATE task_projects SET guide/.test(s)).map(([, a]) => [a[0], a[1] === guide]);
  assert.deepStrictEqual(g, [[4, true], [5, true]]);
  const reworded = r.sql.filter(([s]) => /UPDATE staff_tasks t SET description/.test(s));
  assert.ok(reworded.some(([, a]) => a[0] === idOf(myra, 'Prom send-off outreach') && /Not schools/.test(a[3])), 'untouched steps get the new words');
});

test('no schools: a started school step is kept, never deleted', async () => {
  const back = Object.fromEntries(NOSCH.sales.added.map((t, i) => [t, NOSCH.sales.removed[i]]));
  const myra = rows(MYRA.steps.map((st) => [back[st.title] || st.title, st.on]), { [NOSCH.sales.removed[2]]: { touched: true, started: true } })
    .map((x) => ({ ...x, id: x.id + 100 }));
  const r = run({ projects: { 'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: 'June wrote her own.' } },
    steps: { 5: myra }, claimed: ['grad2027-funnel:5'], today: '2026-12-28', revisions: [REV, { ...NOSCH, guides: [P.guideHash(OLD_GUIDE)] }] });
  await r.f();
  const del = r.sql.find(([s]) => /DELETE FROM staff_tasks/.test(s));
  assert.ok(!del[1][0].includes(myra.find((x) => x.title === NOSCH.sales.removed[2]).id), 'the started launch step stays');
  const added = r.sql.filter(([q]) => /INSERT INTO staff_tasks/.test(q)).map(([, a]) => a[0]);
  assert.ok(!added.includes(NOSCH.sales.added[2]), 'and no group launch step beside it: one step for one job (code review)');
  assert.deepStrictEqual(added, NOSCH.sales.added.slice(0, 2), 'the untouched ones still swap');
  assert.ok(!r.sql.some(([s]) => /UPDATE task_projects SET guide/.test(s)), 'her own guide is kept');
});

/* The Find option's new name (no schools, second pass): a project the first
   two passes already ran on still has "Schools and booster clubs" in the Dec 16
   step. Untouched, it gets the new words; started, it is left alone. Nothing is
   added or removed, and the guide is kept. */
const LABEL = P.GRAD_2027_REVISIONS[2];
const FORTY = 'Forty schools and groups to contact';
const oldHowTo = find(MYRA, FORTY).how_to.replace('("Booster clubs and parent groups", "Churches and faith groups")',
  '("Schools and booster clubs": add only the booster clubs it finds, never a school; "Churches and faith groups")');

test('finder label: the old Find option name is reworded on an untouched step, once, and nothing else changes', async () => {
  assert.notStrictEqual(oldHowTo, find(MYRA, FORTY).how_to, 'the old words are built from the new ones');
  assert.deepStrictEqual(LABEL.guides, [], 'the guide is never replaced by this pass');
  const myra = rows(MYRA.steps.map((st) => [st.title, st.on])).map((x) => ({ ...x, id: x.id + 100,
    how_to: x.title === FORTY ? oldHowTo : find(MYRA, x.title).how_to }));
  const r = run({ projects: { 'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: OLD_GUIDE } },
    steps: { 5: myra }, claimed: ['grad2027-funnel:5', 'grad2027-no-schools:5'], today: '2026-12-28', revisions: P.GRAD_2027_REVISIONS.slice(0, 4) });
  await r.f();
  const claims = r.sql.filter(([s]) => /INSERT INTO once_fixes/.test(s)).map(([, a]) => a[0]);
  assert.deepStrictEqual(claims, ['grad2027-funnel:5', 'grad2027-no-schools:5', 'grad2027-finder-label:5']);
  const upd = r.sql.filter(([s]) => /UPDATE staff_tasks t SET description/.test(s));
  const forty = upd.find(([, a]) => a[0] === myra.find((x) => x.title === FORTY).id);
  assert.ok(forty, 'the Dec 16 step is reworded');
  assert.match(forty[1][3], /"Booster clubs and parent groups", "Churches and faith groups"/);
  assert.ok(upd.every(([, a]) => !a[5]), 'no step moves');
  assert.ok(!r.sql.some(([s]) => /INSERT INTO staff_tasks|DELETE FROM staff_tasks|UPDATE task_projects SET guide/.test(s)), 'nothing added, removed, or a new guide');
});

test('finder label: a started Dec 16 step keeps its words; a project already up to date is only claimed', async () => {
  const started = rows(MYRA.steps.map((st) => [st.title, st.on]), { [FORTY]: { touched: true, started: true } })
    .map((x) => ({ ...x, id: x.id + 100, how_to: x.title === FORTY ? oldHowTo : find(MYRA, x.title).how_to }));
  const r = run({ projects: { 'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: OLD_GUIDE } },
    steps: { 5: started }, claimed: ['grad2027-funnel:5', 'grad2027-no-schools:5'], today: '2026-12-28', revisions: [LABEL] });
  await r.f();
  const id = started.find((x) => x.title === FORTY).id;
  assert.ok(!r.sql.some(([s, a]) => /UPDATE staff_tasks t SET description/.test(s) && a[0] === id), 'the started step is never written');
  assert.deepStrictEqual(r.sql.filter(([s]) => /INSERT INTO once_fixes/.test(s)).map(([, a]) => a[0]), ['grad2027-finder-label:5'], 'claimed, so it is not looked at again');
  assert.ok(!r.sql.some(([s]) => /UPDATE task_projects SET guide/.test(s)));

  const fresh = rows(MYRA.steps.map((st) => [st.title, st.on])).map((x) => ({ ...x, id: x.id + 100, how_to: find(MYRA, x.title).how_to }));
  const r2 = run({ projects: { 'mcal:graduation:2027:sales': { id: 5, assigned_to: 9, created_by: null, guide: OLD_GUIDE } },
    steps: { 5: fresh }, claimed: [], today: '2026-12-28', revisions: [LABEL] });
  await r2.f();
  assert.deepStrictEqual(r2.sql.filter(([s]) => /INSERT INTO once_fixes/.test(s)).map(([, a]) => a[0]), ['grad2027-finder-label:5']);
  assert.ok(!r2.sql.some(([s]) => /UPDATE staff_tasks|INSERT INTO staff_tasks|DELETE FROM staff_tasks|UPDATE task_projects SET guide/.test(s)), 'a project with the new words is left exactly as it is');
});

/* Ely approves the grad designs before the kit opens (owner, 2026-12-27: "add
   task for ely to go through and approve designs ... Site goes live Feb 1st"). */
const APPROVE = P.GRAD_2027_REVISIONS[3];
const NEW3 = ['Approve the grad signs, buttons and fans', 'Approve the graduation stoles', 'Approve the graduation shirts'];
const DONE3 = ['grad2027-funnel', 'grad2027-no-schools', 'grad2027-finder-label'].flatMap((n) => [`${n}:4`, `${n}:5`]);

test('approve designs: Ely\'s project gets the three steps on their days, once; nothing else changes; Myra\'s is not touched', async () => {
  assert.deepStrictEqual(APPROVE.design.added, NEW3);
  const before = ELY.steps.filter((s) => !NEW3.includes(s.title));
  const ely = rows(before.map((s) => [s.title, s.on])).map((x) => ({ ...x, how_to: find(ELY, x.title).how_to }));
  const r = run({ steps: { 4: ely, 5: [] }, claimed: DONE3, today: '2026-12-28', revisions: P.GRAD_2027_REVISIONS });
  await r.f();
  const ins = r.sql.filter(([s]) => /INSERT INTO staff_tasks/.test(s)).map(([, a]) => [a[0], a[1], a[5], a[7]]);
  assert.deepStrictEqual(ins.map(([t, , pid, on]) => [t, pid, on]), [[NEW3[0], 4, '2027-01-06'], [NEW3[1], 4, '2027-01-08'], [NEW3[2], 4, '2027-01-12']]);
  assert.ok(ins.every(([, who]) => who === ins[0][1] && who), 'given to whoever has the project');
  assert.ok(!r.sql.some(([s]) => /DELETE FROM staff_tasks|UPDATE task_projects SET guide/.test(s)));
  assert.ok(!r.sql.some(([, a]) => Array.isArray(a) && a[0] === 'grad2027-approve-designs:5'), 'not her project');
  for (const t of NEW3) {
    const s = find(ELY, t);
    assert.ok(s.on < '2027-02-01', 'before the kit opens');
    assert.match(s.how_to, /Switch on/);
  }
  /* Made from the new steps already: claimed, never doubled. */
  const fresh = rows(ELY.steps.map((s) => [s.title, s.on])).map((x) => ({ ...x, how_to: find(ELY, x.title).how_to }));
  const r2 = run({ steps: { 4: fresh, 5: [] }, claimed: DONE3, today: '2026-12-28', revisions: P.GRAD_2027_REVISIONS });
  await r2.f();
  assert.ok(!r2.sql.some(([s]) => /INSERT INTO staff_tasks|UPDATE staff_tasks t SET description/.test(s)));
});

/* The blog project loses its school post (owner, 2026-12-27). */
test('blog, no schools: untouched posts are renamed to 13, the school post goes, done ones keep their name, once', async () => {
  const B = P.BLOG_PROJECT, REV_B = B.revision, SCHOOL = REV_B.blog.removed[0];
  const back = Object.fromEntries(Object.entries(REV_B.blog.retitle).map(([was, now]) => [now, was]));
  assert.strictEqual(Object.keys(back).length, 14, '13 posts and the plan');
  const old = [...B.steps.map((s) => [back[s.title] || s.title, s.on]), [SCHOOL, '2027-06-16']];
  const first = 'Blog post 1 of 14: custom graduation stoles';
  const have = rows(old, { [first]: { touched: true, done: true } }).map((x) => ({ ...x, how_to: 'old words' }));
  const r = run({ projects: { 'blog:2027:9': { id: 7, assigned_to: 9, created_by: null, guide: 'June wrote her own.' } }, steps: { 7: have }, today: '2026-12-28', revisions: [], blogs: ['blog:2027:9'] });
  assert.strictEqual(await r.f(), 1);
  const idOf = (t) => have.find((x) => x.title === t).id;
  const upd = r.sql.filter(([s]) => /UPDATE staff_tasks t SET description/.test(s)).map(([, a]) => a);
  assert.ok(!upd.some((a) => a[0] === idOf(first)), 'the finished post is left alone');
  const bhm = upd.find((a) => a[0] === idOf('Blog post 4 of 14: Black History Month shirts for schools, churches and groups'));
  assert.strictEqual(bhm[7], 'Blog post 4 of 13: Black History Month shirts for families, churches and groups');
  assert.ok(!upd.some((a) => /of 14/.test(a[7] || '')));
  assert.deepStrictEqual(r.sql.filter(([s]) => /DELETE FROM staff_tasks/.test(s)).map(([, a]) => a[0]), [[idOf(SCHOOL)]]);
  assert.ok(!r.sql.some(([s]) => /INSERT INTO staff_tasks|SET guide/.test(s)), 'nothing added, her guide kept');
  const again = run({ projects: { 'blog:2027:9': { id: 7, assigned_to: 9, created_by: null, guide: '' } }, steps: { 7: have }, claimed: ['blog2027-no-schools:7'], revisions: [], blogs: ['blog:2027:9'] });
  assert.strictEqual(await again.f(), 0);
  assert.ok(!REV_B.guides.includes(P.guideHash(B.guide)), 'the new guide never reads as an old one');
  assert.doesNotMatch(B.steps.map((s) => s.title + JSON.stringify(s)).join(' '), /for schools|school staff|teachers/i);
});

/* Ely's January pulled forward (owner, 2026-12-27: "adjust the dates so he can
   get more done. We still have a complete rebrand, and graduation"). */
const EARLIER = P.GRAD_2027_REVISIONS[4];
const beforeEarlier = (preset, moved) => rows(preset.steps.map((s) => [s.title, moved[s.title] ? moved[s.title].from : s.on]))
  .map((x) => ({ ...x, how_to: find(preset, x.title).how_to }));

test("Ely's January: grad prep done by Jan 19, at most two steps a day, in the same order, Jan 20 to 29 free", () => {
  const days = ELY.steps.map((s) => s.on);
  assert.deepStrictEqual(days, [...days].sort(), 'steps still run in day order');
  const jan = ELY.steps.filter((s) => s.on < '2027-02-01');
  assert.strictEqual(jan.length, 16);
  assert.strictEqual(jan.at(-1).on, '2027-01-19');
  const perDay = {};
  for (const s of jan) {
    perDay[s.on] = (perDay[s.on] || 0) + 1;
    assert.ok(![0, 6].includes(new Date(s.on + 'T12:00:00Z').getUTCDay()), s.title);
    assert.notStrictEqual(s.on, '2027-01-18', 'the holiday stays free');
  }
  assert.ok(Object.values(perDay).every((n) => n <= 2));
  for (const [preset, moved] of [[ELY, EARLIER.design.moved], [MYRA, EARLIER.sales.moved]]) {
    for (const [t, m] of Object.entries(moved)) assert.ok(find(preset, t) && find(preset, t).on < m.from, t);
  }
  assert.ok(!EARLIER.guides.includes(P.guideHash(guide)), 'the new guide must not read as the old one');
  assert.match(find(ELY, LAUNCH_KIT).how_to, /your Jan 14 ad pictures/);
  assert.strictEqual(find(ELY, 'Campaign hero, website banner, email header and ad pictures').on, '2027-01-14', 'the day the launch kit names');
});

test("Ely's January: a live project moves once, with Myra's half of the flyer; started steps and days June picked stay", async () => {
  const LOOK = 'The campaign look: headline, colors, fonts, hero sketch', MOCKUPS = 'Eight flat product mockups';
  const ely = beforeEarlier(ELY, EARLIER.design.moved).map((x) => (x.title === LOOK ? { ...x, touched: true, started: true }
    : x.title === MOCKUPS ? { ...x, starts_on: '2027-01-29' } : x));
  const myra = beforeEarlier(MYRA, EARLIER.sales.moved).map((x) => ({ ...x, id: x.id + 100 }));
  const r = run({ steps: { 4: ely, 5: myra }, claimed: [], today: '2026-12-28', revisions: [EARLIER] });
  assert.strictEqual(await r.f(), 2);
  const title = new Map([...ely, ...myra].map((x) => [x.id, x.title]));
  const moved = r.sql.filter(([s, a]) => /UPDATE staff_tasks t SET description/.test(s) && a[5]).map(([, a]) => [title.get(a[0]), a[5], a[6]]);
  const want = [...Object.keys(EARLIER.design.moved).filter((t) => t !== LOOK && t !== MOCKUPS).map((t) => [t, find(ELY, t).on, find(ELY, t).on]),
    ...Object.keys(EARLIER.sales.moved).map((t) => [t, '2027-01-14', '2027-01-14'])];
  assert.deepStrictEqual(moved.sort(), want.sort());
  assert.ok(!r.sql.some(([s]) => /DELETE FROM staff_tasks|INSERT INTO staff_tasks/.test(s)), 'nothing added or taken out');
});
