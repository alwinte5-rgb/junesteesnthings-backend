'use strict';

/* 158 of 159 website enquiries never became a quote. 132 of those were a March
 * spam wave, which leaves ~21 real leads that went cold — and the quote system
 * itself only existed from 4 Aug, so most of them never had a path forward at
 * all.
 *
 * Two faults, and the second is the one that matters:
 *
 *   1. Nothing surfaced them. They sat in a Leads tab behind an email alert,
 *      and `submissions.status` stays 'new' forever — it only moves when a
 *      Clover payment lands, so it never meant "unanswered".
 *   2. There was no way to turn one INTO a quote. Answering meant retyping the
 *      customer by hand, which is the friction that lost them.
 *
 * The rule: an alert you did not receive leaves no trace. Work that needs doing
 * belongs on the board, which is a place a person actually looks.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const board = src.slice(src.indexOf('async function renderBoard'));

/* The SQL as Postgres receives it, not as it is spelled in server.js. The two
   differ: in a template string '\D' is just 'D', and the phone match below read
   right in the source for a month while stripping capital Ds instead of the
   formatting. A test of the source text passed the whole time. */
const vm = require('node:vm');
function liftFn(name) {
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
const MATCH = (() => {
  const at = src.indexOf('const LEAD_QUOTE_MATCH = `');
  assert.notStrictEqual(at, -1, 'LEAD_QUOTE_MATCH not found');
  return src.slice(at, src.indexOf('`;', at) + 2);
})();
function leadsDesk(rows) {
  const seen = [];
  const sandbox = { pool: { query: async (sql) => { seen.push(sql); return { rows: rows.map((r) => ({ ...r })) }; } },
    LEADFU: require('../tools/lib/lead-followups'), LEADBOARD: require('../tools/lib/lead-board'),
    isFoundLead: (l) => !!l.finder_run_id };
  vm.createContext(sandbox);
  /* Found by name, whatever its layout, so a reformat reaches the behaviour
     assertions instead of crashing the extraction (Codex #179). */
  const kAt = src.indexOf('const CONTACT_KINDS =');
  assert.notStrictEqual(kAt, -1, 'CONTACT_KINDS is gone: leadsWithStatus reads it');
  const kinds = src.slice(kAt, src.indexOf(';', kAt) + 1);
  /* The card's last-word subquery (lead follow-ups, 2026-11-12). */
  const wAt = src.indexOf('const leadLastWordSql =');
  assert.notStrictEqual(wAt, -1, 'leadLastWordSql is gone: leadsWithStatus reads it');
  const lastWord = src.slice(wAt, src.indexOf('`;', wAt) + 2);
  const liveAt = src.indexOf('const LEAD_QUOTE_LIVE =');
  assert.notStrictEqual(liveAt, -1, 'LEAD_QUOTE_LIVE is gone: leadsWithStatus reads it');
  const live = src.slice(liveAt, src.indexOf('`;', liveAt) + 2);
  const pAt = src.indexOf('const LEAD_QUOTE_PENDING =');
  assert.notStrictEqual(pAt, -1, 'LEAD_QUOTE_PENDING is gone: leadsWithStatus reads it');
  const pending = src.slice(pAt, src.indexOf('`;', pAt) + 2);
  const tAt = src.indexOf('const LEAD_TEXTED =');
  assert.notStrictEqual(tAt, -1, 'LEAD_TEXTED is gone: leadsWithStatus reads it');
  const texted = src.slice(tAt, src.indexOf('`;', tAt) + 2);
  vm.runInContext([live, pending, texted, MATCH, kinds, lastWord, liftFn('leadsWithStatus'), liftFn('unansweredLeads')].join('\n'), sandbox);
  return { sandbox, seen };
}

test('unanswered enquiries are found by link AND by contact', async () => {
  /* The explicit link only exists for quotes raised after it was added. Older
     leads that WERE answered must not resurface as new, so the contact match is
     the fallback — and it needs both email and phone, because a customer who
     rang in gave one and not the other. */
  const { sandbox, seen } = leadsDesk([]);
  await sandbox.leadsWithStatus();
  const q = seen[0];
  assert.match(q, /SELECT q\.code FROM quotes q WHERE q\.from_submission_id = s\.id/);
  assert.match(q, /lower\(trim\(q\.email\)\)/, 'email is one way people are matched');
  assert.match(q, /right\(regexp_replace/, 'and the last 10 digits of the phone are the other');
  assert.match(q, /q\.created_at >= s\.created_at - interval '1 day'/,
    'only a quote raised since the enquiry answers it');
});

test('the phone match ignores formatting', async () => {
  /* (773) 555-1234 and 7735551234 are the same person. Comparing raw strings
     would treat every reformatted number as a different customer and leave the
     lead showing as unanswered forever. */
  const { sandbox, seen } = leadsDesk([]);
  await sandbox.leadsWithStatus();
  const q = seen[0];
  assert.ok(q.includes("regexp_replace(COALESCE(q.phone,''), '\\D', '', 'g')"),
    "the phone must be reduced to digits before comparing: '\\D' has to reach Postgres with its backslash");
  assert.ok(q.includes("right(regexp_replace(COALESCE(s.phone,''), '\\D', '', 'g'), 10)"),
    'on both sides of the comparison');
  assert.doesNotMatch(q, /'D'/, "a bare 'D' strips capital Ds instead of the formatting");
  assert.match(q, /length\(regexp_replace[\s\S]{0,80}>= 10/,
    'a short or partial number must not match everything');
});

test('a lead reads new, contacted, quoted or let go, and only new ones are waiting', async () => {
  const { sandbox } = leadsDesk([
    { id: 1, created_at: '2026-09-27', linked_quote: null, matched_quote: null, dismissed_at: null },
    { id: 2, created_at: '2026-09-26', linked_quote: 'AB12CD', matched_quote: null, dismissed_at: null },
    { id: 3, created_at: '2026-09-25', linked_quote: null, matched_quote: 'EF34GH', dismissed_at: null },
    { id: 4, created_at: '2026-09-24', linked_quote: null, matched_quote: null, dismissed_at: '2026-09-25' },
    /* Let go, then quoted anyway: it became work, so it reads quoted. */
    { id: 5, created_at: '2026-09-23', linked_quote: 'GH56JK', matched_quote: null, dismissed_at: '2026-09-24' },
    /* Answered (an email, call or text logged), not quoted yet: the next move is theirs. */
    { id: 6, created_at: '2026-09-22', linked_quote: null, matched_quote: null, dismissed_at: null, first_response_at: '2026-09-22' },
    /* Answered, and they wrote back: waiting on the shop again (2026-11-23). */
    { id: 7, created_at: '2026-09-21', linked_quote: null, matched_quote: null, dismissed_at: null, first_response_at: '2026-09-21',
      last_word: { kind: 'text_in', created_at: '2026-09-28' } },
    /* Found by the team, never contacted: Reach out, not waiting on a reply. */
    { id: 8, created_at: '2026-09-20', linked_quote: null, matched_quote: null, dismissed_at: null, finder_run_id: 3 },
  ]);
  const all = await sandbox.leadsWithStatus();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(all.map((l) => [l.id, l.lead_status, l.quote_code]))),
    [[1, 'new', null], [2, 'quoted', 'AB12CD'], [3, 'quoted', 'EF34GH'], [4, 'dismissed', null], [5, 'quoted', 'GH56JK'], [6, 'contacted', null], [7, 'contacted', null], [8, 'new', null]]);
  const waiting = await sandbox.unansweredLeads();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(waiting.map((l) => l.id))), [1, 7], 'the new enquiry and the reply, longest waiting first');
});

test('the board, the Leads page, the dashboard and the menu badge share one definition', () => {
  assert.ok(board.includes('const leads = await addLeadTexts(await unansweredLeads());'), 'the board');
  const leadsPage = src.slice(src.indexOf("app.get('/admin/leads', requireAdmin"));
  assert.match(leadsPage.slice(0, 2000), /await leadsWithStatus\(\)/, 'the Leads page');
  const counts = src.slice(src.indexOf("app.get('/admin/nav-counts', requireAdmin"));
  assert.match(counts.slice(0, 2500), /unansweredLeads\(\)\.then\(\(l\) => \{ out\.leads = l\.length; \}\)/, 'the menu badge');
  assert.match(src, /async function unansweredLeads\(\) \{\n\s+return LEADBOARD\.toAnswer\(await leadsWithStatus\(\), isFoundLead\);/, 'unansweredLeads is To answer');
  assert.match(leadsPage.slice(0, 6000), /const waiting = LEADBOARD\.toAnswer\(all, isFoundLead\)/, 'the Leads page tile counts To answer');
  const list = src.slice(src.indexOf('async function readNeedsYou('));
  assert.match(list.slice(0, 8000), /part\('leads', unansweredLeads\(\), \[\]\)/, 'the dashboard, the bell and Approvals count To answer');
  /* Other reads of submissions (a returning-customer lookup, a rep's counts)
     decide nothing about waiting; the linked-quote test that does is one copy. */
  assert.strictEqual((src.match(/\) AS linked_quote,/g) || []).length, 1,
    'one query decides who is waiting; a second copy drifts');
});

test('a quote raised from a lead records which one', () => {
  /* Otherwise the lead only leaves the board if the contact details happen to
     match exactly — and the whole point is that they are typed fresh. */
  assert.match(src, /from_submission_id(?:, [a-z_, ]+)?\)\s*\n?\s*VALUES/,
    'the insert must carry the link');
  assert.match(src, /<input type="hidden" name="from_submission_id" value="\$\{lead\.id\}">/,
    'and the form must post it');
});

test('a prefilled lead posts as a NEW quote, not an edit', () => {
  /* `existing` now means two things — a saved quote, and a blank one prefilled
     from an enquiry. Only the first has a code. Treating them alike made the
     form POST to /admin/api/quotes/null and silently update nothing. */
  assert.match(src, /const isEdit = !!\(existing && existing\.code\);/);
  assert.match(src, /action="\$\{isEdit \? '\/admin\/api\/quotes\/' \+ existing\.code : '\/admin\/api\/quotes'\}"/);
  assert.doesNotMatch(src, /action="\$\{existing \? '\/admin\/api\/quotes\/'/,
    'posting on the truthiness of `existing` sends a new quote to /admin/api/quotes/null');
});

test('dismissing a lead keeps it, with the reason', () => {
  /* 132 of these were spam. That is only visible later if the dismissals say
     so — and an enquiry is evidence of demand either way. */
  const route = src.slice(src.indexOf("app.post('/admin/lead/:id/dismiss'"));
  assert.doesNotMatch(route.slice(0, 500), /DELETE FROM/);
  assert.match(route, /SET dismissed_at = NOW\(\), dismiss_reason = \$2/);
  assert.match(src, /app\.post\('\/admin\/lead\/:id\/dismiss', requireAdmin/);
});

test('enquiries are the first thing on the board', () => {
  /* They are the only group that represents money not yet asked for. */
  const e = board.indexOf("group('New enquiries'");
  const o = board.indexOf("group('Orders'");
  assert.ok(e > -1 && e < o, 'new enquiries must come before work in hand');
});

/* ── Collapsing ──────────────────────────────────────────────────────────── */

test('a folded section stays folded across reloads', () => {
  /* Otherwise folding is a gesture you repeat every time the page loads. */
  assert.match(board, /localStorage\.getItem\(KEY\)/);
  assert.match(board, /localStorage\.setItem\(KEY, JSON\.stringify\(v\)\)/);
  assert.match(board, /write\(state\);/, 'and the toggle must persist it');
});

test('storage failure cannot take the board down', () => {
  /* A browser with site data blocked THROWS on localStorage access rather than
     returning null. Unguarded, that kills the script and every section stays
     stuck in whatever state it rendered in. */
  const fn = board.slice(board.indexOf('function read()'), board.indexOf('var state = read()'));
  assert.match(fn, /try \{[\s\S]*?catch \(e\) \{ return \{\}; \}/, 'reads must be guarded');
  assert.match(board, /try \{ localStorage\.setItem[\s\S]*?catch \(e\) \{\}/, 'writes must be guarded');
});

test('sections start open', () => {
  /* A section that hides itself on first visit hides work. Only an explicit
     fold, remembered, may close one. */
  assert.match(board, /aria-expanded="true"/);
  assert.match(board, /Object\.keys\(state\)\.forEach\(function\(k\)\{ if \(state\[k\]\) apply\(k, true\); \}\)/,
    'only sections recorded as collapsed may start closed');
});

/* ── Clearing enquiries honestly ─────────────────────────────────────────── */

test('"too late" and "not a job" are recorded as different outcomes', () => {
  /* One is a judgement about the ENQUIRY — spam, wrong fit, a tyre-kicker. The
     other is a fact about TIME: a real job whose window closed. Filing the
     second under the first is untrue about the customer, and it destroys the
     only number that says the shop is leaving money on the table. */
  assert.match(board, /value="Too late — past the date they needed it"/,
    'the per-card action must record what actually happened');
  assert.match(board, /Not a job<\/button>/,
    'and the judgement action stays separate');
});

test('the bulk clear only offers itself for a real backlog', () => {
  /* A permanent "clear all" invites clearing work that is still live. It
     appears only when enough enquiries are old enough to be past acting on. */
  assert.match(board, /staleLeads\.length < 3 \? '' :/);
  assert.match(board, /86400000 > 30/, 'and "old" means older than 30 days');
});

test('the bulk clear cannot touch an enquiry that was quoted', () => {
  /* A quoted enquiry is already off the board by the link. Dismissing it would
     also write a false reason onto a job that was actually won. */
  const at = src.indexOf("app.post('/admin/leads/dismiss-old'");
  const route = src.slice(at, src.indexOf('\n});', at));
  assert.match(route, /NOT EXISTS \(SELECT 1 FROM quotes q WHERE q\.from_submission_id = submissions\.id\)/);
  assert.match(route, /dismissed_at IS NULL/, 'and it must not re-stamp one already cleared');
});

test('bulk clearing records the honest reason too', () => {
  const at = src.indexOf("app.post('/admin/leads/dismiss-old'");
  const route = src.slice(at, src.indexOf('\n});', at));
  assert.match(route, /Too late — cleared in bulk/,
    'so the backlog is still identifiable as missed rather than rejected');
  assert.doesNotMatch(route, /DELETE FROM/, 'nothing is destroyed');
});
