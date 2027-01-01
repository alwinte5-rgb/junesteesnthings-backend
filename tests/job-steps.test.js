'use strict';

/* The eight steps and their colors (tools/lib/job-steps.js), and the rule that
   only a customer's own yes counts as an approval (June, 2027-01-01). */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const J = require('../tools/lib/job-steps');
const SD = require('../tools/lib/shop-days');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const NOW = '2027-01-06T18:00:00Z';   // a Wednesday, noon in Chicago
const job = (more = {}) => ({ code: 'AB12CD34EF', name: 'Maria', accepted_at: '2026-12-20T16:00:00Z', paid_amount: 50, items: [], ...more });
const at = (q, o = {}) => J.status(q, { now: NOW, ...o });
const todo = (q) => (J.nextStep(q) || {}).key;
const lane = (q) => (J.LANES[J.laneIndex(q)] || {}).key;

test('a job walks the eight steps in order, one column at a time', () => {
  let q = job();
  const seen = [];
  const mark = (set) => { seen.push([lane(q), todo(q), at(q).tone]); q = { ...q, ...set }; };
  mark({ artwork_at: '2027-01-02T16:00:00Z' });
  mark({ proof_sent_at: '2027-01-03T16:00:00Z' });
  mark({ proof_ok_at: '2027-01-04T16:00:00Z', proof_ok_by: 'Maria K' });
  mark({ blanks_ordered_at: '2027-01-04T17:00:00Z' });
  mark({ blanks_in_at: '2027-01-05T17:00:00Z' });
  mark({ production_at: '2027-01-05T19:00:00Z' });
  mark({ shipped_at: '2027-01-06T15:00:00Z' });
  mark({ delivered_at: '2027-01-06T17:00:00Z' });
  assert.deepStrictEqual(seen, [
    ['start', 'artwork', 'gray'], ['proof', 'proof_sent', 'green'], ['proof', 'proof_ok', 'yellow'],
    ['blanks', 'blanks_order', 'green'], ['blanks', 'blanks_in', 'green'], ['blanks', 'printing', 'green'],
    ['printing', 'ready', 'blue'], ['ready', 'delivered', 'yellow']]);
  assert.strictEqual(todo(q), undefined, 'nothing left once delivered');
  assert.strictEqual(J.laneIndex(q), -1, 'and it leaves the board');
  assert.strictEqual(at(q).label, 'Delivered');
});

test('a date with no name is not an approval', () => {
  const stamped = job({ proof_sent_at: '2027-01-02T10:00:00Z', proof_ok_at: '2027-01-02T10:00:00Z' });
  assert.strictEqual(J.approved(stamped), false);
  assert.strictEqual(J.proofOut(stamped), false, 'nor is it still out');
  const step = J.steps(stamped).find((s) => s.key === 'proof_ok');
  assert.strictEqual(step.done, false);
  assert.strictEqual(step.note, 'no approval on record');
  assert.ok(!/approved/i.test(at(stamped).label), 'never shown as approved');
});

test('a newer proof needs a new yes', () => {
  const q = job({ proof_ok_at: '2027-01-02T10:00:00Z', proof_ok_by: 'Maria', proof_sent_at: '2027-01-05T10:00:00Z' });
  assert.strictEqual(J.approved(q), false);
  assert.strictEqual(at(q).key, 'waiting');
  assert.match(at(q).sub, /proof sent yesterday/);
});

test('changes asked is red until the next proof goes out', () => {
  const q = job({ proof_sent_at: '2027-01-04T10:00:00Z' });
  assert.strictEqual(at(q, { changesAt: '2027-01-05T10:00:00Z' }).tone, 'red');
  assert.strictEqual(at({ ...q, proof_sent_at: '2027-01-06T10:00:00Z' }, { changesAt: '2027-01-05T10:00:00Z' }).tone, 'yellow');
  assert.strictEqual(at({ ...q, proof_ok_at: '2027-01-06T10:00:00Z', proof_ok_by: 'Maria' }, { changesAt: '2027-01-05T10:00:00Z' }).tone, 'green');
});

test('red for late is the promised day gone by, on paid work only', () => {
  assert.strictEqual(at(job({ target_date: '2027-01-05' })).label, 'Late: due Jan 5');
  assert.strictEqual(at(job({ target_date: '2027-01-06' })).tone, 'gray', 'due today is not late');
  assert.strictEqual(at(job({ target_date: '2027-01-05', paid_amount: 0 })).tone, 'gray');
  assert.notStrictEqual(at(job({ target_date: '2027-01-05', shipped_at: '2027-01-05T12:00:00Z' })).tone, 'red', 'ready is not late');
  assert.match(at(job({ needed_by: '2027-01-05', proof_sent_at: '2027-01-03T12:00:00Z' })).sub, /waiting on the customer, proof sent 3 days ago/);
});

test('printing with the proof still out says so', () => {
  const q = job({ proof_sent_at: '2027-01-03T12:00:00Z', production_at: '2027-01-05T12:00:00Z' });
  assert.match(at(q).warn, /never approved/);
  assert.strictEqual(lane(q), 'printing');
  assert.strictEqual(todo(q), 'ready', 'and the next step is not the proof');
});

test('blanks ordered early do not hide a proof that is still out', () => {
  const q = job({ proof_sent_at: '2027-01-05T12:00:00Z', blanks_ordered_at: '2027-01-05T13:00:00Z' });
  assert.strictEqual(lane(q), 'proof');
  assert.strictEqual(todo(q), 'proof_ok');
});

test('a customer who brings the garments has no blanks to order', () => {
  const q = job({ items: [{ product_id: 3, addons: [{ code: 'own_blanks' }] }], proof_ok_at: '2027-01-05T12:00:00Z', proof_ok_by: 'Maria' });
  assert.ok(!J.steps(q).some((s) => s.key === 'blanks_order'));
  assert.strictEqual(todo(q), 'blanks_in');
  assert.ok(J.steps(job({ items: 'not json' })).length === 8, 'unreadable lines read as ours');
});

/* ── The ready date ───────────────────────────────────────────────────────── */
const open = (d) => !SD.shopClosed(d);
const add = (ymd, n) => { let d = ymd; for (let i = 0; i < n;) { d = new Date(Date.parse(`${d}T12:00:00Z`) + 86400000).toISOString().slice(0, 10); if (open(d)) i++; } return d; };
const late = (q, o = {}) => J.lateApproval(q, { proofBy: '2027-01-05', open, add, ...o });
const yes = (when, more = {}) => job({ proof_ok_at: when, proof_ok_by: 'Maria', target_date: '2027-01-12', ...more });

test('a late yes suggests a later ready date, counted in open days', () => {
  assert.deepStrictEqual(late(yes('2027-01-07T18:00:00Z')), { days: 2, due: '2027-01-12', to: '2027-01-14', kind: 'target' });
  assert.strictEqual(late(yes('2027-01-05T18:00:00Z')), null, 'on the day is in time');
  /* Friday to Monday is one open day; an evening yes is still that day in Chicago. */
  assert.strictEqual(late(yes('2027-01-12T03:00:00Z'), { proofBy: '2027-01-08' }).days, 1);
});

test('the date a customer gave is never moved', () => {
  const r = late(yes('2027-01-07T18:00:00Z', { target_date: null, needed_by: '2027-01-12' }));
  assert.strictEqual(r.kind, 'needed');
  assert.strictEqual(r.to, null);
});

test('a job that came in late is not blamed on the customer', () => {
  assert.strictEqual(late(yes('2027-01-07T18:00:00Z'), { arrived: '2027-01-05' }), null);
  assert.strictEqual(late(yes('2027-01-08T18:00:00Z'), { arrived: '2027-01-05' }).days, 1);
});

test('no suggestion without a real yes, or once it is finished', () => {
  assert.strictEqual(late(yes('2027-01-07T18:00:00Z', { proof_ok_by: null })), null);
  assert.strictEqual(late(yes('2027-01-07T18:00:00Z', { shipped_at: '2027-01-08T12:00:00Z' })), null);
});

/* ── Wired in ─────────────────────────────────────────────────────────────── */
test('moving a job never writes or clears the customer\'s own dates', () => {
  const stages = src.slice(src.indexOf('const JOB_STAGES = ['), src.indexOf('];', src.indexOf('const JOB_STAGES = [')));
  const cols = [...stages.matchAll(/cols:\s*\[([^\]]*)\]/g)].map((m) => m[1]).join(',');
  assert.doesNotMatch(cols, /proof_/);
});

test('the alert needs a name, and stays until the job moves on', () => {
  const sql = src.slice(src.indexOf('SELECT code, name, proof_ok_at, proof_ok_by FROM quotes'), src.indexOf('/* Asked for, and no proof sent since'));
  assert.match(sql, /NULLIF\(btrim\(proof_ok_by\), ''\) IS NOT NULL/);
  assert.match(sql, /production_at IS NULL/);
  assert.doesNotMatch(sql, /interval|\$1/i, 'no three-day limit');
});

test('a yes is texted to June, and emailed at once when the text cannot go', () => {
  const fn = src.slice(src.indexOf('async function tellOwnerProofApproved'), src.indexOf('/* ── Proof approval from the quote page'));
  assert.match(fn, /sendOwnerSms\(/);
  assert.match(fn, /texted \? \{\} : \{ urgent: true \}/);
  const route = src.slice(src.indexOf("app.post('/q/:code/proof/approve'"), src.indexOf("app.post('/q/:code/proof/changes'"));
  assert.match(route, /tellOwnerProofApproved\(rows\[0\], name\)/);
});

test('only the shop\'s own approval record can be undone', () => {
  const route = src.slice(src.indexOf("app.post('/admin/quote/:code/mark'"), src.indexOf("app.post('/admin/quote/:code/ready-date'"));
  assert.match(route, /SET proof_ok_at = NULL, proof_ok_by = NULL WHERE code = \$1 AND \$\{live\} AND \$\{OUR_APPROVAL_SQL\}/);
  assert.match(src, /const OUR_APPROVAL_SQL = `\(NULLIF\(btrim\(q\.proof_ok_by\), ''\) IS NULL OR EXISTS \(SELECT 1 FROM lead_notes n WHERE n\.quote_code = q\.code/);
  assert.match(src, /x\.key === 'proof_ok' && x\.done && theirs/, 'no Undo is offered where it would be refused');
});

test('a name in a card is escaped', () => {
  const html = J.cardHtml(job({ proof_ok_at: '2027-01-05T12:00:00Z', proof_ok_by: '<img src=x>' }), { now: NOW });
  assert.ok(!html.includes('<img'));
});

test('only June accepts a new ready date; helpers who move jobs cannot', () => {
  const STAFF = require('../tools/lib/staff');
  assert.strictEqual(STAFF.permForRoute('POST', '/admin/quote/:code/ready-date'), 'owner');
  assert.match(src, /const ask = !late \|\| decided \|\| !mayDate \? ''/);
});

test('a job with a proof out or a yes is not "not started", even with no artwork tick', () => {
  assert.strictEqual(J.laneIndex(job()), 0);
  assert.notStrictEqual(J.laneIndex(job({ proof_sent_at: '2027-01-03T16:00:00Z' })), 0);
  assert.notStrictEqual(J.laneIndex(job({ proof_ok_at: '2027-01-04T16:00:00Z', proof_ok_by: 'Maria' })), 0);
  assert.match(src, /const unstarted = \[\s*\.\.\.jobs\.filter\(\(q\) => JOBSTEPS\.laneIndex\(q\) === 0/, 'the list counts the board\'s own first column');
});

test('the board is in order of the day each card is due, quotes and studio orders together (June, 2027-01-01)', () => {
  const card = (id, due, since) => ({ id, due, since });
  const order = [card('none-new', null, '2026-12-20'), card('jan14', '2027-01-14', '2026-12-01'), card('dec23', '2026-12-23', '2026-12-02'), card('none-old', '', '2026-11-12'),
    card('jan4b', '2027-01-04', '2026-12-09'), card('jan4a', '2027-01-04', '2026-12-01')].sort(J.byDue).map((x) => x.id);
  assert.deepStrictEqual(order, ['dec23', 'jan4a', 'jan4b', 'jan14', 'none-old', 'none-new'], 'no date comes last, the longest waiting first');
  assert.strictEqual(J.dueOf({ needed_by: '2027-01-04', target_date: '2027-01-02' }), '2027-01-04', 'the customer\'s own date, not ours');
  assert.strictEqual(J.dueOf({ target_date: new Date(2027, 0, 8) }), '2027-01-08');
  assert.strictEqual(J.dueOf({}), null);
  const words = (d) => J.dueHtml(d, Date.parse('2027-01-08T05:30:00Z')).replace(/<[^>]+>/g, '');
  assert.deepStrictEqual(['2027-01-07', '2027-01-06', null, '<b>'].map(words), ['Due Jan 7', 'Due Jan 6, passed', 'No date', 'No date'], 'the day is Chicago\'s, still the 7th at 11:30 PM');
  const board = src.slice(src.indexOf('const cols = JOBSTEPS.LANES.map((st, i) => ({\n          ...st, i'));
  assert.match(board.slice(0, 9000), /\.\.\.c\.studio\.map\(\(o\) => \(\{ \.\.\.studioDue\(o\), o \}\)\)\]\.sort\(JOBSTEPS\.byDue\)/, 'one order for the whole column');
  const team = src.slice(src.indexOf("app.get('/admin/schedule', requireAdmin"));
  assert.match(team.slice(0, 1500), /\.sort\(JOBSTEPS\.byDue\)/, 'the team sees the same order');
});

test('ticking Proof sent never cancels a yes, and a proof that went out is not "undone"', () => {
  const yes = { proof_ok_at: '2027-01-04T16:00:00Z', proof_ok_by: 'Maria' };
  assert.ok(J.approved(job({ ...yes, proof_sent_at: yes.proof_ok_at })), 'dated to the yes, it is still a yes');
  assert.ok(!J.approved(job({ ...yes, proof_sent_at: '2027-01-05T16:00:00Z' })), 'dated later, it would ask them again');
  const route = src.slice(src.indexOf("app.post('/admin/quote/:code/mark'"), src.indexOf("app.post('/admin/quote/:code/ready-date'"));
  assert.match(route, /COALESCE\(proof_sent_at, LEAST\(NOW\(\), proof_ok_at\)\)/);
  assert.match(route, /AND NOT EXISTS \(SELECT 1 FROM job_proofs WHERE quote_code = \$1 AND sent_at IS NOT NULL\)/);
});
