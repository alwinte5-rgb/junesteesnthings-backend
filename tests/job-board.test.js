/* Regression tests for the /admin/production kanban board (server.js).
 *
 * Run: node --test tests/*.test.js   (the files, not the directory — on
 * current Node a positional argument is a glob, so `tests/` fails)
 * Uses only the built-in node:test runner, so this adds no dependency.
 *
 * What these cover. The board's next-action button used to target the column
 * AFTER the one the card was sitting in. A card in Check & ship therefore
 * offered only "✓ Delivered": checked-and-shipped could never be recorded, and
 * a single tap stamped delivered_at and dropped the job off the board — so the
 * one column where a mistake is unrecoverable was also the one that took the
 * fewest taps to leave. #7 changed the rule to "finish the column you are in";
 * these lock that in, because the expression that decides it is three lines
 * buried in a 500-line template literal where nothing else would notice it
 * changing back.
 *
 * These lift the real expressions out of server.js rather than restating them,
 * so the tests cannot quietly drift from the code they are guarding. server.js
 * boots a listener and a DB pool on require, which is why it is not imported.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SERVER = path.join(__dirname, '..', 'server.js');
const src = fs.readFileSync(SERVER, 'utf8');

/** Lift one top-level `function name(...) { ... }` out of the source. */
function extractFn(name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notStrictEqual(start, -1, `function ${name} not found in server.js`);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`unbalanced braces reading ${name} from server.js`);
}

/**
 * Lift one `const NAME = ...;` statement, found by its opening text so the
 * anchor is the code itself. Reads to the semicolon that closes it at nesting
 * depth zero, which is what lets it carry arrow functions and template
 * literals without being cut short by the first `;` inside one.
 */
function extractConst(anchor) {
  const start = src.indexOf(anchor);
  assert.notStrictEqual(start, -1, `\`${anchor}\` not found in server.js — ` +
    'the board was rewritten and this test is guarding code that no longer exists');
  let depth = 0, tick = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === '`' && src[i - 1] !== '\\') tick = !tick;
    else if (!tick && '([{'.includes(c)) depth++;
    else if (!tick && ')]}'.includes(c)) depth--;
    else if (!tick && c === ';' && depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`unterminated statement reading \`${anchor}\` from server.js`);
}

/* The pieces of the board, exactly as server.js writes them: the stage list,
   the function that puts a job in a column, the expression that picks the
   button, and the SQL the button's POST builds.
 *
 * Anchored on the shortest text that is still unique in the file, NOT on the
 * expression itself. That is the difference between a test that guards
 * behaviour and one that guards a spelling: anchored on
 * `const act = JOB_STAGES[c.i].cols.every`, reverting to the old
 * `const act = JOB_STAGES[c.i + 1]` made the anchor vanish and the suite died
 * with "not found in server.js" — a real failure, but one that says the board
 * was rewritten rather than that it regressed. Anchored on `const act =`, the
 * revert is picked up and judged on what it does. `const live =` appears three
 * times, so that one has to carry enough of the line to disambiguate. */
const JOB_STAGES_SRC = extractConst('const JOB_STAGES = [');
const ACT_SRC = extractConst('const act = JOB_STAGES.find(');
const SETS_SRC = extractConst('const sets =');
const LIVE_SRC = extractConst('const live = rows.filter(q => !q.delivered_at');
const COLS_SRC = extractConst('const cols = JOBSTEPS.LANES');
globalThis.__JT_JOBSTEPS = require('../tools/lib/job-steps');
globalThis.__JT_RUSHFLAG = require('../tools/lib/rush-flag');

/* Run in THIS realm, not a fresh context. The unsubscribe tests next door use
   vm.createContext because they have to hand the code a fabricated
   process.env; none of the board code reads the environment, so there is
   nothing to fake. It also avoids a trap that costs an afternoon: a value
   built inside a new context carries that context's Array.prototype, and
   deepStrictEqual compares prototypes — so every array assertion fails with
   "same structure but not reference-equal" while printing two identical
   arrays. */
function load() {
  return vm.runInThisContext(`(function () {
    ${JOB_STAGES_SRC}
    const JOBSTEPS = globalThis.__JT_JOBSTEPS;
    /* The button the card shows, from the real expression. */
    function nextAction(q) { const step = JOBSTEPS.nextStep(q); ${ACT_SRC} return { label: step.label, move: act ? act.key : null }; }
    /* The columns the board renders, from the real expression. */
    const STUDIO_SHIPPED_DAYS = 14;
    ${extractConst('const STUDIO_LANE_KEYS = [')}
    ${extractFn('studioFullyRefunded')}
    ${extractFn('studioLane')}
    const round2 = (n) => Math.round(Number(n) * 100) / 100;
    const RUSHFLAG = globalThis.__JT_RUSHFLAG;
    ${extractConst('const quoteDue = (q)')} ${extractConst('const studioDue = (o)')} ${extractConst('const soonest = (due)')}
    function board(rows, studio = { orders: [] }) { ${LIVE_SRC} ${COLS_SRC} return cols; }
    /* The SET clause the stage POST builds for a given target index. */
    function setsFor(target, keepLater = false) { ${SETS_SRC} return sets; }
    return { JOB_STAGES, nextAction, board, setsFor };
  })`)();
}

const { JOB_STAGES, nextAction, board, setsFor } = load();

/** A job that has been accepted — an unaccepted quote never reaches the board. */
function job(milestones = {}) {
  return { code: 'JT-TEST', accepted_at: '2026-01-01', ...milestones };
}

/**
 * Tap the button on a card: apply the SET clause the real POST handler builds.
 * Split on the comma that starts a new `column = ` assignment, so the one
 * inside `COALESCE(col, NOW())` does not cut a clause in half. Only the two
 * forms that clause can emit are understood, so if the handler ever starts
 * writing something else this throws rather than passing.
 */
function tap(q, stageKey, keepLater = false) {
  const target = JOB_STAGES.findIndex(s => s.key === stageKey);
  assert.ok(target > 0, `no such stage: ${stageKey}`);
  const next = { ...q };
  for (const clause of setsFor(target, keepLater).split(/,\s*(?=\w+ = )/)) {
    const m = /^(\w+) = (.+)$/.exec(clause.trim());
    if (!m) throw new Error(`unparseable SET clause from server.js: ${clause}`);
    const [, col, value] = m;
    if (value === 'NULL') next[col] = null;
    else if (value === col) { /* keepLater: left as it is */ }
    else if (value === `COALESCE(${col}, NOW())`) next[col] ||= '2026-06-01';
    else throw new Error(`unrecognised SET clause from server.js: ${clause}`);
  }
  return next;
}

/** Where a card is, and what its button says — the two things the board shows. */
function cardIn(q) {
  const col = board([q]).find(c => c.jobs.length);
  return col ? { column: col.label, button: nextAction(q).label } : null;
}

/* ── Five columns, eight steps (2027-01-01) ─────────────────────────────── */

/* Every date the In production move stands for: the press and everything the
   shop does before it. The proof's dates are the customer's, never the move's. */
const PRODUCTION = { artwork_at: 'x', blanks_ordered_at: 'x', blanks_in_at: 'x', production_at: 'x' };

test('the board is five columns and Delivered is not one of them', () => {
  assert.deepStrictEqual(board([]).map(c => c.label), ['To start', 'Artwork & proof', 'Blanks', 'Printing', 'Ready / Shipped']);
});

test('a job can still go straight to printing and out in three moves', () => {
  let q = tap(job(), 'production');
  assert.deepStrictEqual(cardIn(q), { column: 'Printing', button: 'Ready' }, 'the card sits where the work is');
  q = tap(q, 'out');
  assert.ok(q.qc_at && q.shipped_at, 'the second move stamps checked and shipped');
  assert.ok(!q.delivered_at, 'and not delivered');
  assert.deepStrictEqual(cardIn(q), { column: 'Ready / Shipped', button: 'Delivered' });
  q = tap(q, 'done');
  assert.ok(q.delivered_at);
  assert.strictEqual(cardIn(q), null, 'a delivered job leaves the board');
});

test('In production stamps what the shop did, and never the customer\'s approval', () => {
  /* The daily digest, the schedule and the old checklist keys read these dates;
     one move has to leave all of them looking done, or "order blanks by" nags a
     job that is already printing. */
  const q = tap(job(), 'production');
  for (const col of Object.keys(PRODUCTION)) assert.ok(q[col], `${col} is stamped`);
  assert.ok(!q.proof_ok_at && !q.proof_sent_at, 'nobody approved anything');
  assert.ok(!q.qc_at && !q.shipped_at && !q.delivered_at, 'and nothing after it');
});

test('moving a card back keeps a real approval', () => {
  const q = tap(job({ ...PRODUCTION, proof_sent_at: '2026-05-01', proof_ok_at: '2026-05-02', proof_ok_by: 'Maria' }), 'production');
  assert.strictEqual(q.proof_ok_at, '2026-05-02');
  const sets = setsFor(0);
  assert.doesNotMatch(sets, /proof_/, 'not even all the way back to To start');
  assert.match(sets, /production_at = NULL/);
});

test('each step of the work has its own button, and only the last three are moves', () => {
  const walk = [[{}, 'Artwork', null], [{ artwork_at: '2026-05-01' }, 'Proof sent', null],
    [{ proof_sent_at: '2026-05-02' }, 'Proof approved', null], [{ proof_ok_at: '2026-05-03', proof_ok_by: 'Maria' }, 'Blanks ordered', null],
    [{ blanks_ordered_at: '2026-05-03' }, 'Blanks in', null], [{ blanks_in_at: '2026-05-04' }, 'Printing', 'production'],
    [{ production_at: '2026-05-05' }, 'Ready', 'out'], [{ shipped_at: '2026-05-06' }, 'Delivered', 'done']];
  let q = job();
  for (const [set, label, move] of walk) {
    q = { ...q, ...set };
    assert.deepStrictEqual(nextAction(q), { label, move });
  }
});

test('a shipped job does not jump to Delivered on its own', () => {
  const shipped = job({ ...PRODUCTION, qc_at: 'x', shipped_at: 'x' });
  assert.deepStrictEqual(cardIn(shipped), { column: 'Ready / Shipped', button: 'Delivered' });
});

test('only accepted, undelivered work reaches the board', () => {
  const unaccepted = { code: 'JT-2', artwork_at: 'x' };       // still a sales problem
  const delivered = job({ ...PRODUCTION, qc_at: 'x', shipped_at: 'x', delivered_at: 'x' });
  const shown = board([unaccepted, delivered, job()]).flatMap(c => c.jobs);
  assert.deepStrictEqual(shown.map(q => q.code), ['JT-TEST']);
});

test('each column is soonest due first, whatever is behind (June, 2027-01-01)', () => {
  const q = (code, over) => job({ code, paid_at: '2026-12-01', ...over });
  const o = (id, over) => ({ id, status: 'processing', paid: 20, created: '2026-12-0' + id, ...over });
  const [start] = board([q('later', { needed_by: '2027-01-20' }), q('none'), q('ours', { target_date: '2027-01-06' }), q('first', { needed_by: '2027-01-02', target_date: '2027-02-01' })],
    { orders: [o(1), o(2, { needed_by: '2027-01-09' }), o(3, { needed_by: '2027-01-03' })] });
  assert.deepStrictEqual(start.jobs.map((x) => x.code), ['first', 'ours', 'later', 'none']);
  assert.deepStrictEqual(start.studio.map((x) => x.id), [3, 2, 1]);
});

test('every card on the board has a button', () => {
  for (const q of [job(), job({ artwork_at: 'x' }), job(PRODUCTION),
                   job({ ...PRODUCTION, qc_at: 'x', shipped_at: 'x' })]) {
    const card = cardIn(q);
    assert.ok(card && card.button, `a card in ${card && card.column} has no button`);
  }
});

test('moving a card back clears the dates after its new stage', () => {
  const done = job({ ...PRODUCTION, qc_at: 'x', shipped_at: 'x' });
  const back = tap(done, 'production');
  assert.ok(back.production_at, 'the target stage stays stamped');
  assert.strictEqual(back.qc_at, null, 'later dates are cleared');
  assert.strictEqual(back.shipped_at, null);
  assert.deepStrictEqual(cardIn(back), { column: 'Printing', button: 'Ready' });
});

/* Codex #7: blanks recorded in while the proof was still out. The board's
   "finish this stage" button must not wipe it; an explicit move back still does. */
test('finishing the current stage keeps a later milestone recorded out of order', () => {
  const later = JOB_STAGES.slice(2).flatMap((st) => st.cols)[0];
  const q = job({ [later]: '2026-05-05' });
  const kept = tap(q, JOB_STAGES[1].key, true);
  assert.strictEqual(kept[later], '2026-05-05', 'the later milestone survives');
  JOB_STAGES[1].cols.forEach((c) => assert.ok(kept[c], `${c} stamped`));
  assert.strictEqual(tap(q, JOB_STAGES[1].key)[later], null, 'a move back still clears it');
});

/* Five columns scrolled sideways on a phone, which was right; three did too,
   and hid the third column, with the job in it, off the screen. */
test('on a phone the stages stack, so no job is off the screen', () => {
  const at = src.indexOf('.kanban{display:grid;');
  assert.ok(at > 0, 'the board is a grid');
  const css = src.slice(at, src.indexOf('.kcol-head', at));
  assert.match(css, /@media \(max-width:640px\)\{\s*\.kanban\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.doesNotMatch(css, /overflow-x:auto/, 'no sideways scroll at any width');
});

test('a page opened before the change still moves a card', () => {
  /* The five-column board posted design, blanks and press. */
  assert.match(src, /const OLD_STAGE_KEYS = \{ design: 'production', blanks: 'production', press: 'production' \};/);
  const route = src.slice(src.indexOf("app.post('/admin/quote/:code/stage'"));
  assert.match(route.slice(0, 600), /OLD_STAGE_KEYS\[asked\] \|\| asked/);
});
