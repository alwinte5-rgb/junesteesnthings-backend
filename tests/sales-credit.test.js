'use strict';

/* Shop lead or a salesperson's own (tools/lib/sales-credit.js and where
 * server.js applies it).
 *
 * Owner, 2026-10-06: "I would like any traffic I bring to be considered mine.
 * But if they bring in their own leads that is considered commission." and
 * "Make sure commission/non commission sales are labeled from the start."
 * Decided with the owner: a customer naming a salesperson waits for the
 * owner's OK; reorders stay the salesperson's for 12 months; shop leads a
 * salesperson closes pay a separate, smaller rate; quotes only.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const CREDIT = require('../tools/lib/sales-credit');
const STAFF = require('../tools/lib/staff');
const TEAM = require('../tools/lib/team-metrics');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

function route(signature) {
  const at = src.indexOf(signature);
  assert.notStrictEqual(at, -1, `${signature} not found in server.js`);
  return src.slice(at, src.indexOf('\n});', at));
}
const DAY = 86400000;

/* ── Leads ──────────────────────────────────────────────────────────────── */

test('everything that comes to the shop is the shop\'s', () => {
  assert.strictEqual(CREDIT.classifyLead({ by: 'public' }).sale_type, 'shop');
  assert.strictEqual(CREDIT.classifyLead({ by: 'staff', staffId: 3 }).sale_type, 'shop', 'a DM a helper typed in');
  assert.strictEqual(CREDIT.classifyLead({ by: 'owner', foundIt: true }).sale_type, 'shop');
  // Every public door the database knows about defaults to shop.
  assert.match(src, /ALTER TABLE submissions ADD COLUMN IF NOT EXISTS sale_type TEXT NOT NULL DEFAULT 'shop'/);
  assert.match(src, /ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sale_type TEXT NOT NULL DEFAULT 'shop'/);
});

test('a customer a helper found is theirs only if the shop never heard of them', () => {
  const mine = CREDIT.classifyLead({ by: 'staff', staffId: 3, foundIt: true, known: '' });
  assert.deepStrictEqual([mine.sale_type, mine.rep_id], ['rep', 3]);
  const known = CREDIT.classifyLead({ by: 'staff', staffId: 3, foundIt: true, known: 'Already a customer (quote AB12CD, 2026-03-01)' });
  assert.deepStrictEqual([known.sale_type, known.rep_id], ['shop', null]);
  assert.match(known.reason, /Already a customer/);
});

test('the known-customer check names what the shop already has', () => {
  assert.strictEqual(CREDIT.knownReason(null), '');
  assert.strictEqual(CREDIT.knownReason({ quote: null, lead: null, studio: null }), '');
  assert.match(CREDIT.knownReason({ quote: { code: 'AB12CD', created_at: '2026-03-01T00:00:00Z' } }), /quote AB12CD, 2026-03-01/);
  assert.match(CREDIT.knownReason({ lead: { id: 4, created_at: '2026-09-01T00:00:00Z' } }), /contacted the shop/);
  assert.match(CREDIT.knownReason({ studio: { created: '2026-05-05' } }), /ordered online/);
});

test('a website customer who names a salesperson waits for the owner', () => {
  const l = CREDIT.classifyLead({ by: 'public', heardRep: { id: 3, typed: 'Ana' } });
  assert.strictEqual(l.sale_type, 'pending');
  assert.strictEqual(l.rep_id, 3);
  const nobody = CREDIT.classifyLead({ by: 'public', heardRep: { id: null, typed: 'someone tall' } });
  assert.strictEqual(nobody.sale_type, 'pending', 'an unmatched name is still a claim for the owner');
  assert.strictEqual(nobody.rep_id, null);
});

test('a typed name matches one salesperson or nobody', () => {
  const reps = [{ id: 1, name: 'Ana Cruz' }, { id: 2, name: 'Ben Ode' }, { id: 3, name: 'Ana Lee' }];
  assert.strictEqual(CREDIT.matchRep('ben', reps), 2);
  assert.strictEqual(CREDIT.matchRep('Ana', reps), null, 'two Anas: the owner decides');
  assert.strictEqual(CREDIT.matchRep('ana lee', reps), 3);
  assert.strictEqual(CREDIT.matchRep('', reps), null);
  assert.strictEqual(CREDIT.matchRep('x', reps), null);
});

test('"how did you hear about us" keys are the same on the page and the server', () => {
  const keys = [...html.matchAll(/<select id="f-heard" name="heard_from">([\s\S]*?)<\/select>/g)][0][1]
    .match(/value="([a-z_]*)"/g).map((v) => v.slice(7, -1)).filter(Boolean);
  assert.deepStrictEqual(keys, Object.keys(CREDIT.HEARD_FROM));
  assert.strictEqual(CREDIT.heardFromIn('rep'), 'rep');
  assert.strictEqual(CREDIT.heardFromIn('<script>'), null);
  assert.match(html, /name="heard_rep" maxlength="80"/);
});

/* ── Quotes ─────────────────────────────────────────────────────────────── */

test('a quote takes the label of the lead it answers', () => {
  assert.deepStrictEqual(CREDIT.classifyQuote({ lead: { sale_type: 'rep', rep_id: 3 }, builder: 9 }),
    { sale_type: 'rep', credited_to: 3, reason: 'Their own lead' });
  const shop = CREDIT.classifyQuote({ lead: { sale_type: 'shop', rep_id: null }, builder: 9 });
  /* A shop lead is the shop's sale, whoever built it (owner, 2026-11-24). */
  assert.deepStrictEqual([shop.sale_type, shop.credited_to], ['shop', 0], 'credited to the shop, not who built it');
  assert.strictEqual(CREDIT.classifyQuote({ lead: { sale_type: 'pending', rep_id: 3 }, builder: 9 }).sale_type, 'pending');
  assert.deepStrictEqual([CREDIT.classifyQuote({ builder: null }).sale_type, CREDIT.classifyQuote({ builder: null }).credited_to], ['shop', 0]);
});

test('a salesperson\'s customer reordering within 12 months stays theirs', () => {
  const now = Date.parse('2026-10-06T12:00:00Z');
  const first = (daysAgo) => ({ rep_id: 3, code: 'AB12CD', at: new Date(now - daysAgo * DAY).toISOString() });
  const in11 = CREDIT.classifyQuote({ reorder: first(335), lead: { sale_type: 'shop' }, builder: 9, now });
  assert.deepStrictEqual([in11.sale_type, in11.credited_to], ['rep', 3], 'even back through the website');
  const in13 = CREDIT.classifyQuote({ reorder: first(395), lead: null, builder: 9, now });
  assert.deepStrictEqual([in13.sale_type, in13.credited_to], ['shop', 0]);
  assert.strictEqual(CREDIT.REORDER_DAYS, 365);
});

test('the quote save labels a new quote once, from the records', () => {
  const save = route("app.post(['/admin/api/quotes', '/admin/api/quotes/:code'], requireAdmin");
  const at = save.indexOf('CREDIT.classifyQuote(');
  assert.ok(at > 0);
  assert.match(save, /if \(!QUOTE_CODE_RE\.test\(editing\)\) \{\s*try \{/, 'new quotes only: an edit never relabels');
  assert.match(save, /x\.sale_type = 'rep' AND x\.credited_to > 0 AND x\.accepted_at IS NOT NULL/, 'the first ACCEPTED rep sale starts the 12 months');
  assert.ok(at < save.indexOf('setSalesCredit('), 'labelled before any credit the owner names on the form');
});

/* ── Rates and payouts ─────────────────────────────────────────────────── */

test('the rate follows the label: commission on their own leads, the wage alone on the shop\'s', () => {
  const s = { commission_pct: 8, shop_commission_pct: 2 };
  assert.strictEqual(CREDIT.rateFor('rep', s), 8);
  assert.strictEqual(CREDIT.rateFor('shop', s), 0, 'an old shop-lead rate is never paid');
  assert.strictEqual(CREDIT.rateFor('pending', s), 0);
  assert.strictEqual(CREDIT.rateFor('bogus', s), 0);
});

test('a sale waiting for the owner is never payable', () => {
  const st = TEAM.commissionState({ paidInFull: true, lastMoneyAt: '2026-01-01', disputeOpen: false, alreadyPaid: false, needsOk: true,
    now: Date.parse('2026-10-06') });
  assert.strictEqual(st, 'needs your OK');
  const lines = src.slice(src.indexOf('async function commissionLines('), src.indexOf('\n}\n', src.indexOf('async function commissionLines(')));
  assert.match(lines, /const pct = CREDIT\.rateFor\(r\.sale_type, rates \|\| \{\}\)/);
  assert.match(lines, /needsOk: r\.sale_type === 'pending'/);
  assert.match(lines, /noCommission: r\.sale_type === 'shop'/);
  assert.match(route("app.post('/admin/commission/pay', requireAdmin"), /filter\(\(l\) => l\.state === 'payable' && l\.amount > 0\)/);
});

/* ── Who may change a label ────────────────────────────────────────────── */

test('only the owner relabels, with a reason, and never after it is paid', () => {
  assert.strictEqual(STAFF.ROUTES['POST /admin/quote/:code/sale-type'], 'owner');
  assert.ok(STAFF.NEVER_STAFF.includes('POST /admin/quote/:code/sale-type'));
  const r = route("app.post('/admin/quote/:code/sale-type', requireAdmin");
  assert.match(r, /if \(!isOwner\(\)\) return res\.status\(403\)/);
  assert.match(r, /if \(q\.sale_type !== 'pending' && !why\)/, 'a relabel says why; approving a claim need not');
  assert.match(r, /NOT EXISTS \(SELECT 1 FROM commission_payouts c WHERE c\.quote_code = \$1\)/);
  assert.match(r, /snapshotQuote\(code, 'sale label'/);
});

test('a helper must say where a hand-added lead came from, and the records decide', () => {
  const r = route("app.post('/admin/leads/add', requireAdmin");
  assert.match(r, /if \(isStaff && !\['shop', 'conversation', 'found'\]\.includes\(origin\)\)/);
  assert.match(r, /CREDIT\.knownReason\(await seenCustomer\(\{ email, phone: /);
  assert.match(r, /CREDIT\.knownReason\(\{ lead: await seenProfile\(profileId\) \}, fmtDate\)/, 'a profile is checked too');
  assert.match(r, /CREDIT\.knownReason\(\{ lead: await seenWebsite\(websiteKey\) \}, fmtDate\)/, 'and the website domain');
  assert.match(r, /A lead you found needs their email, phone or profile link/, 'nothing to check means nothing to claim');
  assert.match(r, /if \(foundIt && !email && !FRAUD\.phoneKey\(phone\) && !profileId && !\(found && websiteKey\)\)/,
    'a website alone is enough only for a finder lead');
  assert.match(r, /if \(known && !conversation\) \{\s+logActivity\(actor, 'found lead refused: already known'.*\n\s+return \(\) => back\(res/, 'a known customer is refused, not saved');
});

/* Owner, 2026-12-26: "If myra lists it as a conversation myra gets credit. If
   they come from facebook without an interaction with myra no credit." */
test('a conversation a helper logs is theirs, on the same checks as a find', () => {
  const mine = CREDIT.classifyLead({ by: 'staff', staffId: 3, conversation: true });
  assert.deepStrictEqual([mine.sale_type, mine.rep_id], ['rep', 3]);
  assert.match(mine.reason, /^A conversation the salesperson is having/);
  const profile = CREDIT.classifyLead({ by: 'staff', staffId: 3, conversation: true, profileOnly: true });
  assert.deepStrictEqual([profile.sale_type, profile.rep_id], ['pending', 3], 'known only by a profile: June confirms');
  const known = CREDIT.classifyLead({ by: 'staff', staffId: 3, conversation: true, known: 'Already contacted the shop (2026-12-01)' });
  assert.deepStrictEqual([known.sale_type, known.rep_id, known.reason], ['shop', null, 'Already contacted the shop (2026-12-01)'], 'the website form, chat, a text or an email came first');
  assert.strictEqual(CREDIT.classifyLead({ by: 'owner', conversation: true }).sale_type, 'shop', 'June logging it keeps it the shop\'s');
  assert.strictEqual(CREDIT.classifyLead({ by: 'public', conversation: true }).sale_type, 'shop');
  assert.strictEqual(CREDIT.classifyLead({ by: 'staff', staffId: 3 }).sale_type, 'shop', '"They contacted the shop" is still a shop lead');
  // They wrote to us: never a "found" lead, so their number may be texted and the automatic follow-ups go.
  const isFound = new Function(`${src.slice(src.indexOf('function isFoundLead(l)'), src.indexOf('/** May whoever is signed in add a phone'))}; return isFoundLead;`)();
  for (const l of [mine, profile]) assert.strictEqual(isFound({ sale_type_reason: l.reason }), false, l.reason);
  assert.strictEqual(isFound({ sale_type_reason: CREDIT.classifyLead({ by: 'staff', staffId: 3, foundIt: true }).reason }), true);
});

test('the Add a lead form and route take a conversation, check it, and keep a known one as a shop lead', () => {
  const form = src.slice(src.indexOf('function addLeadForm()'), src.indexOf('/* ── AI lead finder'));
  assert.match(form, /<input type="radio" name="origin" value="conversation" required/);
  assert.match(form, /<b>A conversation I'm having<\/b> — a DM or comment on the shop's pages that I am answering/);
  assert.match(form, /<b>They contacted the shop<\/b> — a call, email, text or walk-in, or a message someone else is answering\. A shop lead\./);
  const r = route("app.post('/admin/leads/add', requireAdmin");
  assert.match(r, /const conversation = isStaff && origin === 'conversation';/, 'only a helper, never the owner or a finder add');
  assert.match(r, /if \(conversation && !email && !FRAUD\.phoneKey\(phone\) && !profileId\) \{\s+return \(\) => back\(res, '\/admin\/leads', 'err', `A conversation you log needs their email, phone or profile link/,
    'nothing to check means nothing to claim');
  assert.match(r, /const known = foundIt \|\| conversation \? \(CREDIT\.knownReason\(await seenCustomer/, 'checked against the shop\'s customers, profiles and websites');
  assert.match(r, /\|\| \(conversation && !email && !FRAUD\.phoneKey\(phone\) && !!profileId\);/, 'profile only: June confirms');
  assert.match(r, /CREDIT\.classifyLead\(\{ by: isStaff \? 'staff' : 'owner', staffId: isStaff \? actor\.id : null, foundIt, conversation, known, profileOnly \}\)/);
  // The two-helpers check after the save covers it too (rep or pending), and the result is said.
  assert.match(r, /if \(label\.sale_type === 'rep' \|\| label\.sale_type === 'pending'\) \{/);
  assert.match(r, /if \(conversation\) \{\s+logActivity\(actor, label\.sale_type === 'shop' \? 'conversation lead was already known' : 'lead registered as theirs'/);
  assert.match(r, /'Saved as your lead: a conversation you are having\. Log each message on the lead\.'/);
  assert.match(r, /if \(conversation\) \{[\s\S]*?return \(\) => back\(res, `\/admin\/leads#lead-\$\{l\.id\}`, 'ok',/, 'always saved, so never a red "not saved" banner');
  assert.match(r, /`Saved, as a shop lead: \$\{label\.reason\}\. The shop had heard from them before\.`/);
});

test('My earnings, the pay guide and the course say a logged conversation earns commission', () => {
  const earn = src.slice(src.indexOf("res.send(adminPage('My earnings'"), src.indexOf('${commissionStartNote(e, false)}'));
  assert.match(earn, /"A conversation I'm having" for a DM or comment on the shop's pages that you are answering/);
  const i = src.indexOf('const PAY_GUIDE_BODY_CONVERSATIONS = PAY_GUIDE_BODY_WISE');
  const fix = src.slice(i, src.indexOf('const PAY_GUIDE_BODY = PAY_GUIDE_BODY_CONVERSATIONS', i));
  assert.match(fix, /\*\*A conversation you log\*\* \(also yours\)/);
  assert.match(fix, /anyone who came to the shop on their own, with no conversation with you/);
  // Every replaced line is in the guide as it is live now, or the guide would silently keep it.
  const wise = src.slice(src.indexOf('const PAY_GUIDE_BODY_EASYPAY = '), i);
  const unescape = (x) => x.replace(/\\n/g, '\n').replace(/\\"/g, '"');
  const searches = [...fix.matchAll(/\.replace\("((?:[^"\\]|\\.)*)",/g)].map((m) => unescape(m[1]));
  assert.strictEqual(searches.length, 3);
  for (const x of searches) assert.ok(unescape(wise).includes(x), `in the live guide: ${x}`);
  const COURSES = require('../tools/lib/courses');
  const money = Object.values(COURSES.COURSES).flatMap((c) => c.modules.flatMap((m) => m.lessons)).find((l) => l.id === 's10-money');
  assert.match(money.body, /choose \*\*A conversation I'm having\*\*, pick the platform and paste their profile link\. Ask for their email or phone/);
  assert.match(money.body, /is your rep lead too, if the shop has not heard from them before\n- \*\*Shop leads\*\*/);
  const before = money.body
    .split("Leads: Add a lead, choose **A conversation I'm having**, pick the platform and paste their profile link. Ask for their email or phone in the conversation. A conversation you log is your lead if the shop has not heard from them before. Nothing")
    .join('Leads (Add a lead, pick the platform, paste their profile link). Nothing')
    .split("- A DM or comment on the shop's pages that you answer and log as **A conversation I'm having** is your rep lead too, if the shop has not heard from them before\n- **Shop leads** (the website form or chat, ads, calls, emails, texts, walk-ins, customers the shop knew)")
    .join('- **Shop leads** (website, chat, ads, calls, walk-ins, customers the shop knew)');
  assert.ok(money.was.includes(before), 'a live copy of the lesson as it reads now is rewritten');
  assert.match(COURSES.glossary()['rep lead'], /"A conversation I'm having"/);
});

test('labels show wherever a lead or sale is listed', () => {
  assert.match(src, /saleTypePill\(l\.sale_type \|\| 'shop'\)/, 'lead cards');
  assert.match(src, /saleTypePill\(q\.sale_type \|\| 'shop'\)/, 'the quote board');
  assert.match(src, /await jobSaleTypeHtml\(q, everyone\)/, 'the job page');
  assert.match(src, /<td>\$\{saleTypePill\(l\.sale_type\)\} <span class="muted">\$\{l\.pct\}%<\/span><\/td>/, 'the owner\'s commission page');
});

/* ── The worker's pay guide says what the code does ─────────────────────── */

test('the pay guide states the rules the code applies', () => {
  const title = src.indexOf("const PAY_GUIDE_TITLE = 'How the platform works and how you are paid';");
  assert.ok(title > 0, 'the guide has its title');
  const at = src.indexOf('Everything you do for June\'s Tees happens here', src.indexOf('const PAY_GUIDE_BODY_EASYPAY = '));
  const guide = src.slice(at, src.indexOf('The owner can see exactly how every figure was worked out.', at));
  assert.ok(at > 0 && guide.length > 1000, 'and its text');
  assert.strictEqual(TEAM.HOLD_DAYS, 14);
  assert.match(guide, /\*\*and 14 days have passed\*\*/);
  assert.strictEqual(CREDIT.REORDER_DAYS, 365);
  assert.match(guide, /reorders for 12 months/);
  assert.match(guide, /price \*\*before sales tax\*\*/);
  assert.match(guide, /never taken off your commission/);
  assert.match(guide, /\*\*wage only\*\*/);
  // The worked example is the formula.
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 1082.5, total: 1082.5, tax: 82.5, pct: 3 }), { base: 1000, amount: 30 });
  assert.match(guide, /3% of \$1,000 = \$30/);
  // Every status the code can show is explained.
  for (const st of ['earning', 'waiting', 'payable', 'paid', 'wage only', 'needs your OK', 'on hold']) {
    assert.ok(guide.includes(`**${st}**`), `explains "${st}"`);
  }
});

test('a live guide that still says 10% is rewritten to 3%', () => {
  assert.match(src, /body: PAY_GUIDE_BODY,\n  was: \[PAY_GUIDE_BODY_10PCT, PAY_GUIDE_BODY_EASYPAY, PAY_GUIDE_BODY_WISE, PAY_GUIDE_BODY_CONVERSATIONS\]/);
});

/* Owner, 2026-10-13: clock in on the platform, TimeProof alongside, paid by Wise. */
test('the pay guide explains the clock, TimeProof and Wise, and no longer EasyPay', () => {
  const i = src.indexOf('const PAY_GUIDE_BODY_WISE = PAY_GUIDE_BODY_EASYPAY');
  const fix = src.slice(i, src.indexOf('const PAY_GUIDE_BODY_CONVERSATIONS = PAY_GUIDE_BODY_WISE', i));
  assert.match(fix, /\*\*Clock in\*\* when you start/);
  assert.match(fix, /Keep \*\*TimeProof\*\* running/);
  assert.match(fix, /by \*\*Wise\*\*/);
  // Every replaced line is really in the old text, or the guide would silently keep it.
  const old = src.slice(src.indexOf('const PAY_GUIDE_BODY_EASYPAY = '), src.indexOf('/* The practice quote said'));
  const unescape = (x) => x.replace(/\\n/g, '\n');
  const oldText = unescape(old);
  const searches = [...fix.matchAll(/\.replace\("((?:[^"\\]|\\.)*)",/g)].map((m) => unescape(m[1]));
  assert.strictEqual(searches.length, 3);
  for (const x of searches) assert.ok(oldText.includes(x), `in the old guide: ${x}`);
  assert.doesNotMatch(src.slice(src.indexOf("app.get('/admin/commission'")), /<b>Pay \$\{money\(payNow\)\} through EasyPay/);
  assert.match(src, /'Paid by Wise'\]\.filter\(Boolean\)/);
});

test('a found lead\'s social profile: allowed hosts only, https, matched however it is written', () => {
  const same = ['https://www.facebook.com/JaneDoe', 'https://m.facebook.com/janedoe/', 'https://facebook.com/janedoe?ref=share'];
  for (const u of same) assert.strictEqual(CREDIT.profileKey(u), 'facebook.com/janedoe', u);
  assert.strictEqual(CREDIT.profileUrlIn('@jane.d', 'Instagram'), 'https://www.instagram.com/jane.d');
  assert.strictEqual(CREDIT.profileUrlIn('@jane', 'Phone'), null, 'a handle needs a platform');
  for (const bad of ['http://facebook.com/x', 'https://facebook.com.evil.com/x', 'https://evil.com/facebook.com/x',
    'https://user@facebook.com/x', 'https://facebook.com:8443/x', 'https://facebook.com/', 'https://facebook.com/profile.php',
    'https://facebook.com/%E0%A4%A', 'javascript:alert(1)', 'x'.repeat(400)]) {
    assert.strictEqual(CREDIT.profileUrlIn(bad), null, bad);
  }
  assert.strictEqual(CREDIT.profileKey('https://www.facebook.com/profile.php?id=123&ref=x'), 'facebook.com/id:123');
  // A post, reel, group or share link is not a person; the same person's links agree.
  for (const notPerson of ['https://www.instagram.com/p/ABC/', 'https://instagram.com/reel/x', 'https://facebook.com/groups/xyz',
    'https://facebook.com/share/abc', 'https://www.facebook.com/watch/?v=1', 'https://x.com/i/status/1']) {
    assert.strictEqual(CREDIT.profileKey(notPerson), '', notPerson);
  }
  assert.strictEqual(CREDIT.profileKey('https://www.tiktok.com/@jane/video/123'), CREDIT.profileKey('https://tiktok.com/@jane'));
  assert.strictEqual(CREDIT.profileKey('https://www.linkedin.com/in/jane-doe/'), 'linkedin.com/in/jane-doe');
});

test('a found lead known only by a profile waits for the owner: the shop\'s customers cannot be checked', () => {
  const l = CREDIT.classifyLead({ by: 'staff', staffId: 4, foundIt: true, known: '', profileOnly: true });
  assert.strictEqual(l.sale_type, 'pending');
  assert.strictEqual(l.rep_id, 4);
  assert.strictEqual(CREDIT.classifyLead({ by: 'staff', staffId: 4, foundIt: true, known: 'Already a customer', profileOnly: true }).sale_type, 'shop');
  assert.strictEqual(CREDIT.classifyQuote({ lead: { sale_type: 'pending', rep_id: 4 } }).sale_type, 'pending', 'its quotes need the owner\'s OK');
});

/* June, 2027-01-01: the day is listed on the clock-out form. */
test('the pay guide says how a shift ends, in the words the page uses', () => {
  const i = src.indexOf('const PAY_GUIDE_BODY = PAY_GUIDE_BODY_CONVERSATIONS');
  const fix = src.slice(i, src.indexOf('// tests/sales-credit.test.js', i));
  const unescape = (x) => x.replace(/\\n/g, '\n');
  const old = unescape(src.slice(src.indexOf('const PAY_GUIDE_BODY_EASYPAY = '), i));
  const searches = [...fix.matchAll(/\.replace\("((?:[^"\\]|\\.)*)",/g)].map((m) => unescape(m[1]));
  assert.strictEqual(searches.length, 2);
  for (const x of searches) assert.ok(old.includes(x), `in the guide before: ${x}`);
  const form = require('../tools/lib/end-of-day').formHtml({ role: 'sales', zone: 'America/Chicago', key: 'k' });
  assert.match(fix, /\*\*Send my day and clock out\*\*/);
  assert.match(form, />Send my day and clock out</);
  assert.match(fix, /\*\*Clock out for a break\*\*/);
  assert.match(src, />Clock out for a break</);
});
