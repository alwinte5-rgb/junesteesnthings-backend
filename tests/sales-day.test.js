'use strict';
/* Myra's day (tools/lib/sales-day.js; owner, 2026-12-28). */
const test = require('node:test');
const assert = require('node:assert/strict');
const SD = require('../tools/lib/sales-day');
const guide = require('../tools/lib/shift-guide');
const progress = require('../tools/lib/team-progress');

const myra = { kind: 'staff', id: 6, name: 'Myra May' };
const week = (starts_on, ends_on, days = [1, 2, 3], start = 600) =>
  days.map((weekday) => ({ weekday, start_min: start, end_min: start + 300, zone: 'America/Chicago', starts_on, ends_on }));
const MON = new Date('2026-12-28T17:00:00Z');   // Monday, 11 AM in Chicago
const db = (rows = {}) => ({ query: async (sql) => ({ rows: /FROM staff_shifts/.test(sql) ? rows.clock || [] : [] }) });
const times = (start) => SD.layout(SD.blocks('2026-12-28'), start).map((b) => `${b.from / 60}-${b.to / 60} ${b.key}`);

test('the day does not disappear when last week\'s hours run out', async () => {
  const last = week('2026-12-21', '2026-12-27');
  const html = await guide.daily(db(), myra, last, [], MON);
  assert.equal((html.match(/data-block=/g) || []).length, SD.KEYS.length);
  assert.match(html, /June has not entered your hours for this week yet/);
  assert.match(html, /What I did/);
  assert.match(html, /Send my day to June/);
  /* Nor when the schedule could not be read. */
  assert.match(await guide.daily(db(), myra, null, [], MON), /data-block/);
  /* The designer's guide had the same fault. */
  const ely = await guide.daily(db(), { kind: 'staff', id: 3, name: 'Eleazr D' }, last, [], MON);
  assert.match(ely, /data-check/);
});

test('a real day off stays off, unless she is clocked in', async () => {
  const thisWeek = week('2026-12-28', '2027-01-03', [2, 3]);
  assert.match(await guide.daily(db(), myra, thisWeek, [], MON), /You are not on the schedule today/);
  assert.match(await guide.daily(db({ clock: [{ started_at: '2026-12-28T14:02:00Z' }] }), myra, thisWeek, [], MON), /data-block/);
  assert.equal(SD.workday([], null, new Date('2027-01-02T17:00:00Z')).on, false, 'a Saturday with no hours');
});

test('the times follow her clock-in, then the schedule, then her usual hours', () => {
  const rows = week('2026-12-21', null, [1, 2, 3, 4, 5]);
  assert.deepEqual(SD.workday(rows, '2026-12-28T14:03:00Z', MON), { on: true, start: 480, why: 'clock' });
  assert.deepEqual(SD.workday(rows, null, MON), { on: true, start: 600, why: 'schedule' });
  assert.deepEqual(SD.workday(week('2026-12-21', '2026-12-27', [1], 540), null, MON), { on: true, start: 540, why: 'no-hours' });
});

test('five hours, no gap and no overlap, with the meeting at 11:00', () => {
  for (const start of [480, 510, 540, 570, 600, 630, 660]) {
    const rows = SD.layout(SD.blocks('2026-12-28'), start);
    assert.equal(rows.length, SD.KEYS.length);
    assert.equal(rows.find((b) => b.key === 'meeting').from, 660, `start ${start}`);
    rows.forEach((b, i) => { if (i) assert.equal(b.from, rows[i - 1].to, `${start} ${b.key}`); });
    assert.equal(rows.at(-1).key, 'record');
    assert.equal(rows.at(-1).to, start + 300);
  }
  assert.equal(times(480)[0], '8-8.5 leads');
  /* A day that starts after the meeting opens by asking June, not by joining it. */
  const late = SD.layout(SD.blocks('2026-12-28', { late: true }), 780);
  assert.deepEqual([late[0].key, late[0].from, late[1].from], ['meeting', 780, 810]);
  assert.doesNotMatch(late[0].steps.join(' '), /Join/);
  /* A late start or a very early one still lists every block once. */
  for (const start of [300, 780]) assert.equal(new Set(SD.layout(SD.blocks('2026-12-28'), start).map((b) => b.key)).size, SD.KEYS.length);
});

test('every block says when it is finished and what to do instead', () => {
  for (const d of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-02-01']) {
    for (const live of [{}, { leads: 0, followUps: 0 }, { leads: 3, followUps: 2, task: { title: 'T', url: '#sec-tasks' }, priority: { goal: 'G' } }]) {
      const list = SD.blocks(d, live);
      assert.deepEqual(list.map((b) => b.key), SD.KEYS);
      for (const b of list) {
        assert.ok(b.title && b.steps.length && b.done && b.instead, `${d} ${b.key}`);
        assert.doesNotMatch(JSON.stringify(b), /undefined|\bNaN\b|oak lawn/i, `${d} ${b.key}`);
      }
    }
  }
});

test('sales work only: no design, posting or software sales in the steps', () => {
  for (let i = 0; i < 14; i++) {
    const d = new Date(Date.UTC(2026, 11, 28 + i)).toISOString().slice(0, 10);
    assert.doesNotMatch(JSON.stringify(SD.blocks(d)), /\bCOS\b|Creator Studio|mockup|Canva|Affinity|schedule (a |the )?post|upload|cold/i, d);
  }
});

test('the rebrand block looks before February 1 and checks after it', () => {
  const at = (d) => SD.blocks(d).find((b) => b.key === 'rebrand');
  assert.match(at('2027-01-29').title, /look for our old look/);
  assert.match(at('2027-01-29').steps.join(' '), /Do not change anything yourself/);
  assert.match(at('2027-02-01').title, /check the new look/);
  const two = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 11, 28 + i)).toISOString().slice(0, 10))
    .filter((d) => ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay()));
  assert.equal(new Set(two.map((d) => at(d).title)).size, SD.PLACES.length, 'a different place every work day for two weeks');
});

test('her next task is hers, startable today, and June\'s weekly ask comes first', () => {
  const t = (id, x) => ({ id, assigned_to: 6, title: `t${id}`, due_on: '2026-12-30', ...x });
  assert.equal(SD.nextTask([t(1, { assigned_to: null }), t(2, { assigned_to: 3 })], 6, '2026-12-28'), null);
  assert.equal(SD.nextTask([t(1, { starts_on: new Date('2027-01-04T00:00:00Z') })], 6, '2026-12-28'), null);
  assert.deepEqual(SD.nextTask([t(1, { due_on: '2026-12-18', project_id: 4 }), t(2)], 6, '2026-12-28'), { title: 't1', url: '/admin/projects/4#step-1' });
  assert.equal(SD.nextTask([t(1, { due_on: '2026-12-18' }), t(2, { auto_ref: 'team-priority:2026-12-28:myra' })], 6, '2026-12-28').title, 't2');
});

test('no step points at a list that is not on the page', () => {
  const steps = (n) => SD.blocks('2026-12-28', { followUps: n }).find((b) => b.key === 'followups');
  assert.doesNotMatch(JSON.stringify(steps(0)), /find \\"Follow-ups due|sec-followups/);
  assert.match(steps(2).steps[0], /find "Follow-ups due"/);
  assert.match(JSON.stringify(steps(2).links), /sec-followups-due/);
});

test('names and tasks are escaped on the page', () => {
  const html = SD.page(myra, MON, { live: { task: { title: '<img src=x>', url: '#sec-tasks' }, priority: { goal: '<b>g</b>', myra: '"q"' } } });
  assert.doesNotMatch(html, /<img src=x>|<b>g<\/b>/);
});

test('her words are saved with the block, checked, and shown to June by name', async () => {
  const saved = [];
  const client = { query: async (sql, args) => { if (/^INSERT/.test(sql)) saved.push(args); return { rows: [] }; }, release() {} };
  const pool = { connect: async () => client, query: async () => ({ rows: [] }) };
  const call = async (body) => {
    const res = { code: 200, set() {}, sendStatus(c) { this.code = c; }, json(x) { this.body = x; } };
    await progress.handler(pool, () => myra, () => false, async () => [], guide)({ method: 'POST', body, is: () => true, get: () => '1' }, res);
    return res;
  };
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  /* No revision sent: a new weekly priority never stops her mid-block. */
  const base = { day, version: '0', status: 'Done' };
  const ok = await call({ ...base, index: 6, note: ' Logo WRONG ' });
  assert.equal(ok.code, 200);
  assert.deepEqual(JSON.parse(saved[0][3]), { block: 'rebrand', note: 'Logo WRONG' });
  assert.equal(ok.body.people[0].items.length, SD.KEYS.length);
  assert.equal(ok.body.people[0].items[6].name, 'Rebrand check');
  assert.equal((await call({ ...base, index: 6, note: 'x'.repeat(SD.NOTE_MAX + 1) })).code, 400);
  assert.equal((await call({ ...base, index: 6, note: { a: 1 } })).code, 400);
  assert.equal((await call({ ...base, index: SD.KEYS.length })).code, 400);
  assert.equal(saved.length, 1);
});

test('numbers sent by a real browser form are counted (its line breaks are \\r\\n)', async () => {
  const body = 'Local comments: 10\r\nLeads answered: 3\r\nNotes: None\r\nLocal comments: 99';
  assert.deepEqual(guide.totals([{ body }], ['Local comments', 'Leads answered', 'Quote drafts']), [10, 3, '—']);
  const saved = [];
  const pool = { connect: async () => ({ query: async (sql, a) => { if (/^INSERT/.test(sql)) saved.push(a); return { rowCount: 1, rows: [{}] }; }, release() {} }) };
  await guide.saveReport(pool, myra, { day: '2026-12-28', subject: 'Shift results', body }, MON);
  assert.doesNotMatch(JSON.parse(saved[0][3]).body, /\r/);
  /* Sending the day is its last block: June's list never says "not yet" after it. */
  assert.deepEqual([saved.length, saved[1][1], JSON.parse(saved[1][2]).block], [2, `2026-12-28:sales:${SD.KEYS.indexOf('record')}:0`, 'record']);
  saved.length = 0;
  await guide.saveReport(pool, { ...myra, id: 3, name: 'Ely' }, { day: '2026-12-28', subject: 'Shift results', body }, MON);
  assert.equal(saved.length, 1, 'the designer has no such block');
});

test('Shift Reports shows a sent day once, and never a missing plan for her', async () => {
  const pool = { query: async (sql) => ({ rows: /day_check/.test(sql)
    ? [{ staff_id: 6, day: '2026-12-28', status: 'Done', block: 'local', note: 'Ten pages' }]
    : /shift_report/.test(sql) ? [{ id: 1, staff_id: 6, day: '2026-12-28', subject: 'Shift results', body: 'Local comments: 10\nNotes: None\nMy day, block by block\nDone | Comment on 10 local pages — Ten pages' }] : [] }) };
  const html = await guide.history(pool, { kind: 'owner' }, [{ id: 6, name: 'Myra May' }], MON);
  assert.equal(html.split('Ten pages').length, 2);
  assert.match(html, /Local comments: 10/);
  assert.doesNotMatch(html, /Shift plan/);
});

test('Shift Reports keeps the day even when it was never sent, in her words, escaped', async () => {
  const pool = { query: async (sql) => ({ rows: /day_check/.test(sql) ? [
    { staff_id: 6, day: '2026-12-28', status: 'Blocked', block: 'local', note: '<script>x</script>' },
    { staff_id: 6, day: '2026-12-28', status: 'Done', block: 'toString', note: 'no such block' }] : [] }) };
  const html = await guide.history(pool, { kind: 'owner' }, [{ id: 6, name: 'Myra May' }], MON);
  assert.match(html, /Local pages<\/b> · asked June a question/);
  assert.match(html, /&lt;script&gt;x/);
  assert.doesNotMatch(html, /no such block/);
});
