'use strict';
/* Tasks June asks for in a session go on one person's list, once. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { TASKS, addOwnerTasks } = require('../tools/lib/owner-tasks');
const { shapeBrief, GOALS } = require('../tools/lib/task-flow');

const fakePool = (people, had = []) => {
  const made = [];
  return { made, query: async (sql, args) => {
    if (/^SELECT 1 FROM once_fixes/.test(sql)) return { rows: had.includes(args[0]) || made.some((m) => m[6] === args[0]) ? [{}] : [] };
    if (/^SELECT id FROM staff/.test(sql)) return { rows: people.filter((p) => p.first === args[0]).map((p) => ({ id: p.id })) };
    if (/^WITH claim AS \(INSERT INTO once_fixes \(name\) VALUES \(\$7::text\) ON CONFLICT DO NOTHING RETURNING name\)\s+INSERT INTO staff_tasks/.test(sql)) { made.push(args); return { rowCount: 1 }; }
    throw new Error('unexpected: ' + sql);
  } };
};

test('the task goes to that person once, however often the site restarts', async () => {
  const pool = fakePool([{ id: 7, first: 'eleazr' }, { id: 8, first: 'myra' }]);
  assert.strictEqual(await addOwnerTasks(pool, { shapeBrief }), TASKS.length);
  assert.ok(pool.made.every((m) => m[1] === 7));
  assert.strictEqual(await addOwnerTasks(pool, { shapeBrief }), 0);
  assert.strictEqual(pool.made.length, TASKS.length);
});

test('nobody, or two people, of that name is an error, never a guess', async () => {
  await assert.rejects(addOwnerTasks(fakePool([]), { shapeBrief }), /0 active people are called eleazr/);
  await assert.rejects(addOwnerTasks(fakePool([{ id: 1, first: 'eleazr' }, { id: 2, first: 'eleazr' }]), { shapeBrief }), /2 active people/);
});

test('every task is whole: dates in order, a real goal, a unique ref, and no discount code in it', () => {
  assert.strictEqual(new Set(TASKS.map((t) => t.ref)).size, TASKS.length);
  for (const t of TASKS) {
    assert.match(t.ref, /^owner:/);
    assert.ok(t.starts_on <= t.due_on, t.title);
    assert.ok(Object.hasOwn(GOALS, t.goal), t.goal);
    const b = shapeBrief(t.brief);
    assert.deepStrictEqual(b.done, t.brief.done);
    assert.doesNotMatch(JSON.stringify(t), /BACKAGAIN|\d+% ?off/i);
  }
  assert.match(TASKS[0].how_to, /support@jtees\.net/);
  assert.match(TASKS[0].how_to, /3047 N Lincoln Ave #435, Chicago, IL 60657/);
});

test('the site adds them at start, and a failure is reported without stopping it', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /require\('\.\/tools\/lib\/owner-tasks'\)\.addOwnerTasks\(pool, \{ shapeBrief: FLOW\.shapeBrief \}\)/);
  assert.match(src, /reportError\('owner-tasks', e\)/);
});
