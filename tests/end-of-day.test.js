'use strict';

/* The clock-out form and the 6 PM report (tools/lib/end-of-day.js and its
 * routes, 2027-01-01).
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const EOD = require('../tools/lib/end-of-day');
const STAFF = require('../tools/lib/staff');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const fn = (sig) => { const at = src.indexOf(sig); assert.notStrictEqual(at, -1, sig); return src.slice(at, src.indexOf('\n}\n', at)); };
const route = (sig) => { const at = src.indexOf(sig); assert.notStrictEqual(at, -1, sig); return src.slice(at, src.indexOf('\n});', at)); };

const NOW = Date.parse('2027-01-04T20:00:00Z');   // 2 PM Chicago, 4 AM the next day in Manila
const ok = (over = {}) => ({ from: ['10:00', '11:00'], to: ['11:00', '12:30'], did: ['Answered leads', 'Follow-ups'], n: ['1', '2', '3', '0', '5', '6'], ...over });
const sales = (b, o = {}) => EOD.parse(b, { role: 'sales', zone: 'America/Chicago', now: NOW, ...o });

test('a good form: tasks, times and every number', () => {
  const { report, error } = sales(ok({ need: 'The logo' }));
  assert.strictEqual(error, undefined);
  assert.deepStrictEqual(report.tasks[0], { from: 600, to: 660, did: 'Answered leads' });
  assert.strictEqual(EOD.listed(report), 150);
  assert.strictEqual(report.numbers['Leads answered'], 1);
  assert.strictEqual(report.numbers['New people added to Leads'], 0, 'a zero is a number');
});

test('a helper types their own clock; June reads Chicago time, across midnight', () => {
  const { report } = sales(ok({ from: ['23:30'], to: ['01:00'], did: ['Late task'] }), { zone: 'Asia/Manila' });
  assert.deepStrictEqual([report.tasks[0].from, report.tasks[0].to], [9 * 60 + 30, 11 * 60]);
  assert.match(EOD.chatText(report, { dayLabel: 'Mon, Jan 4' }), /9:30 AM to 11:00 AM: Late task/);
  const html = EOD.formHtml({ role: 'sales', zone: 'Asia/Manila', now: NOW, key: 'k', rows: report.tasks });
  assert.match(html, /name="from" value="23:30"/, 'shown back on their own clock');
});

test('what is missing is said in plain words, and nothing is guessed', () => {
  assert.match(sales(ok({ did: ['', 'x'] })).error, /Task 1: write what you did/);
  assert.match(sales(ok({ to: ['', '12:30'] })).error, /Task 1: add the start time and the end time/);
  assert.match(sales(ok({ to: ['10:00', '12:30'] })).error, /are the same/);
  assert.match(sales(ok({ from: ['11:00', '11:00'], to: ['10:00', '12:30'] })).error, /ends before it starts/);
  assert.match(sales(ok({ n: ['1', '', '3', '0', '5', '6'] })).error, /fill in "Follow-ups sent"\. Write 0/);
  assert.match(sales(ok({ n: ['1', '-2', '3', '0', '5', '6'] })).error, /Follow-ups sent/);
  assert.match(sales({}).error, /List at least one task/);
  assert.match(sales({ from: Array(31).fill('10:00'), to: Array(31).fill('11:00'), did: Array(31).fill('x') }).error, /up to 30/);
});

test('one task sends words, not lists: it still counts', () => {
  const { report } = sales({ from: '10:00', to: '11:00', did: 'One thing', n: ['0', '0', '0', '0', '0', '0'] });
  assert.strictEqual(report.tasks.length, 1);
});

test('the numbers saved are the ones the 30-day totals read', () => {
  const { report } = sales(ok());
  const body = EOD.bodyText(report);
  const totals = require('../tools/lib/shift-guide').totals([{ body }], EOD.FIELDS.sales);
  assert.deepStrictEqual(totals, [1, 2, 3, 0, 5, 6]);
  /* A task that reads like a number line cannot add to the count. */
  const sly = EOD.bodyText(sales(ok({ did: ['Leads answered: 900', 'x'] })).report);
  assert.strictEqual(require('../tools/lib/shift-guide').totals([{ body: sly }], ['Leads answered'])[0], 1);
});

const person = (over = {}) => ({ id: 1, name: 'Ely', role: 'creative', worked: 240, open: false, scheduled: true, report: null, before: [], ...over });
const day = (n) => ({ body: `Designs reviewed: ${n}\nNotes: x` });

test('each person is set beside their own usual, and a usual needs three days', () => {
  const report = { tasks: [{ from: 600, to: 720, did: 'Reviewed <b>designs</b>' }], numbers: { 'Videos delivered': 0, 'Designs reviewed': 46 }, need: 'Photos' };
  const html = EOD.reportHtml([person({ report, before: [day(40), day(41), day(42)] })]);
  assert.match(html, /above their usual 41/);
  assert.match(html, /Reviewed &lt;b&gt;designs/);
  assert.match(html, /Needs from you:<\/b> Photos/);
  assert.match(html, /2h 00m is not explained/);
  assert.ok(html.indexOf('Designs reviewed') < html.indexOf('Videos delivered'), 'in the form\'s order, whatever order they were saved in');
  assert.match(EOD.reportHtml([person({ report, before: [day(40), day(41)] })]), /no usual yet/);
});

test('nobody is ranked, missing reports come first, and a day nobody worked has no report', () => {
  const people = [person({ name: 'Ann', report: { tasks: [], numbers: {}, body: 'Old words' } }), person({ name: 'Zed' }), person({ name: 'Off', worked: 0, scheduled: false })];
  const html = EOD.reportHtml(people);
  assert.ok(html.indexOf('Zed') < html.indexOf('Ann'), 'who did not report first');
  assert.match(html, /Worked, no report/);
  assert.match(html, /Old words/, 'a report from before the form is shown as it was written');
  assert.doesNotMatch(html, /Off</);
  assert.strictEqual(EOD.headline(people), '1 report in, 1 missing');
  assert.strictEqual(EOD.reportHtml([person({ worked: 0, scheduled: false })]), '');
  assert.match(EOD.reportHtml([person({ worked: 0 })]), /Scheduled, did not clock in/);
});

/* ── The routes ─────────────────────────────────────────────────────────── */

test('finishing a shift: one transaction closes the clock and saves the report, then it is posted once', () => {
  const r = route("app.post('/admin/clock/finish'");
  assert.ok(Object.hasOwn(STAFF.ROUTES, 'POST /admin/clock/finish'), 'mapped');
  assert.ok(r.indexOf('EOD.parse(') < r.indexOf("query('BEGIN')"), 'checked before anything is written');
  assert.match(r, /ended_at IS NULL/);
  assert.ok(r.indexOf("query('COMMIT')") < r.indexOf('postEndOfShift('), 'posted only once it is saved');
  assert.match(r, /ROLLBACK/);
});

test('a post June has not opened does not say June has seen it', () => {
  const f = fn('async function chatSeen(');
  assert.match(f, /if \(m\.shift && who\.includes\('owner'\) && !at\.get\('owner'\)\)/);
  assert.match(EOD.chatText(sales(ok()).report, { dayLabel: 'Monday, January 4' }), /^End of shift, Monday, January 4\. Chicago time\./, 'the words chatSeen looks for');
});

test('the 6 PM report is claimed before it is sent, once a day, Chicago time', () => {
  const r = fn('async function sendEndOfDayReport(');
  assert.strictEqual(EOD.REPORT_HOUR, 18);
  assert.match(r, /EOD\.REPORT_HOUR/);
  assert.ok(r.indexOf('INSERT INTO staff_activity') < r.indexOf('sendEmail('), 'claimed first');
  assert.match(r, /urgent: true/, 'not held for the morning email');
  assert.match(r, /promo: false/);
  assert.match(src, /step\('end of day report', sendEndOfDayReport\)/);
});

test('Team reports: any day for June, their own only for a helper', () => {
  const r = route("app.get('/admin/shift-reports'");
  const helper = r.slice(r.indexOf('if (!isOwner())'), r.indexOf('const roster'));
  assert.match(helper, /SHIFT_GUIDE\.history\(pool, actor, \[\]\)/);
  assert.match(helper, /return res\.send/);
  assert.match(r, /const asked = isoDate\(req\.query\.day\);/);
  assert.match(r, /asked < today/, 'never a day that has not come');
});

/* ── Once, at go-live ───────────────────────────────────────────────────── */

test('old unread items are marked read once: never customers, approvals or money, and nothing is deleted', () => {
  const f = fn('async function clearOldUnreadOnce(');
  const kinds = /const OLD_UNREAD_KINDS = \[([^\]]*)\]/.exec(src)[1];
  for (const k of ['lead', 'customer', 'approval', 'held', 'library', 'art', 'payment', 'books', 'review', 'hours', 'training']) assert.ok(!kinds.includes(`'${k}'`), k);
  assert.doesNotMatch(f, /DELETE/);
  assert.match(f, /pg_advisory_xact_lock/);
  assert.match(f, /SELECT 1 FROM staff_activity WHERE action = \$1/, 'once');
  assert.match(f, /t\.subject = 'Team help request' AND t\.status = 'open'/, 'an open request for help stays unread');
  assert.match(f, /INSERT INTO staff_activity \(action, subject_type, detail\)/, 'what was marked is written down');
  assert.match(src, /const OLD_UNREAD_DAYS = 14;/);
});
