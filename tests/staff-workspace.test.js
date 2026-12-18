'use strict';

/* The staff workspace: helpers' logins, what each may do, what waits for the
 * owner, and the numbers the owner judges them by (tools/lib/staff.js,
 * tools/lib/team-metrics.js and the routes by /admin/staff in server.js).
 *
 * Until 2026-09-30 the back office had one password and no idea who used it.
 * Hiring a helper would have meant handing over that password, Finances and
 * all. The rules that matter most here are the ones that fail closed: a route
 * nobody gave a permission is the owner's, a typo in a stored permission takes
 * access away, and a quote a helper may not send never reaches the customer.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const STAFF = require('../tools/lib/staff');
const TEAM = require('../tools/lib/team-metrics');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function route(signature) {
  const at = src.indexOf(signature);
  assert.notStrictEqual(at, -1, `${signature} not found in server.js`);
  return src.slice(at, src.indexOf('\n});', at));
}

/* Every route registered with requireAdmin, as STAFF.routeKey would key it. */
function adminRoutes() {
  const out = [];
  const re = /app\.(get|post|put|patch|delete)\(\s*(\[[^\]]+\]|'[^']+'|FINANCES_PATH)\s*,\s*requireAdmin\b/g;
  let m;
  const modules=[...src.matchAll(/require\('(.\/tools\/lib\/[^']+)'\)\.register\w+\(app/g)].map(m=>fs.readFileSync(path.join(__dirname,'..',m[1]+'.js'),'utf8'));
  const registered=[src,...modules].join('\n');
  while ((m = re.exec(registered))) {
    let p = m[2];
    if (p === 'FINANCES_PATH') p = '/admin/finances';
    else if (p.startsWith('[')) p = p.slice(1, -1).split(',').map((x) => x.trim().replace(/^'|'$/g, '')).join('|');
    else p = p.slice(1, -1);
    out.push(STAFF.routeKey(m[1], p));
  }
  return out;
}

/* ── Every admin route is decided, and the table names only real routes ─── */

test('every admin route names the permission a helper needs', () => {
  const routes = adminRoutes();
  assert.ok(routes.length > 60, `found ${routes.length} admin routes`);
  const missing = routes.filter((k) => !STAFF.ROUTES[k]);
  assert.deepStrictEqual(missing, [],
    'add each to ROUTES in tools/lib/staff.js — until then a helper is refused it, which is safe but surprising');
});

test('the route table names no route that does not exist', () => {
  const routes = new Set(adminRoutes());
  const stale = Object.keys(STAFF.ROUTES).filter((k) => !routes.has(k));
  assert.deepStrictEqual(stale, []);
});

test('every permission a route asks for is a real one', () => {
  for (const [k, need] of Object.entries(STAFF.ROUTES)) {
    if (Array.isArray(need)) {
      assert.ok(need.length && need.every((n) => STAFF.PERMISSIONS[n]), `${k} → ${need}`);
      continue;
    }
    assert.ok(need === 'owner' || need === 'any' || STAFF.PERMISSIONS[need], `${k} → ${need}`);
  }
});

test('every admin route is registered before the 404 catch-all, or it can never answer', () => {
  const catchAll = src.indexOf('// ─── 404 catch-all');
  assert.notStrictEqual(catchAll, -1);
  const re = /app\.(get|post|put|patch|delete)\(\s*(\[[^\]]+\]|'[^']+'|FINANCES_PATH)\s*,\s*requireAdmin\b/g;
  let m;
  while ((m = re.exec(src))) assert.ok(m.index < catchAll, `${m[1]} ${m[2]} is after the 404 handler`);
});

test('the owner-only pages stay owner-only', () => {
  for (const k of ['GET /admin/staff', 'POST /admin/staff/:id', 'GET /admin/approvals', 'POST /admin/approvals/:id',
                   'GET /admin/activity', 'GET /admin/team', 'GET /admin/commission', 'POST /admin/commission/pay']) {
    assert.strictEqual(STAFF.ROUTES[k], 'owner', k);
  }
});

/* ── Permissions ──────────────────────────────────────────────────────────── */

const helper = (perms) => ({ kind: 'staff', id: 7, name: 'Ana', perms });

test('a typo or unknown value in a stored permission is off', () => {
  assert.deepStrictEqual(STAFF.normalizePerm('leads.view', 'yes'), { level: 'off' });
  assert.deepStrictEqual(STAFF.normalizePerm('leads.view', { level: 'ON' }), { level: 'off' });
  assert.deepStrictEqual(STAFF.normalizePerm('no.such', 'on'), { level: 'off' });
  assert.deepStrictEqual(STAFF.normalizePerm('leads.view', 'approval'), { level: 'off' },
    'a view has nothing to approve');
});

test('quote sending is never simply off: a quote a helper built goes to the owner', () => {
  assert.strictEqual(STAFF.normalizePerm('quotes.send', 'off').level, 'approval');
  assert.strictEqual(STAFF.normalizePerm('quotes.send', undefined).level, 'approval');
});

test('limits are kept only as real, non-negative numbers', () => {
  assert.deepStrictEqual(STAFF.normalizePerm('quotes.send', { level: 'on', maxTotal: 500 }), { level: 'on', maxTotal: 500 });
  assert.deepStrictEqual(STAFF.normalizePerm('quotes.send', { level: 'on', maxTotal: -1 }), { level: 'on' });
  assert.deepStrictEqual(STAFF.normalizePerm('quotes.send', { level: 'on', maxTotal: 'lots' }), { level: 'on' });
});

test('no preset opens the dashboard, payments or discount codes', () => {
  for (const name of Object.keys(STAFF.PRESETS)) {
    const p = STAFF.presetPerms(name);
    for (const k of ['dashboard.view', 'payments.record', 'discounts.manage']) {
      assert.strictEqual(p[k].level, 'off', `${name} → ${k}`);
    }
  }
});

/* Owner, 2026-10-06: "they never gain these permission even after training".
   The books and tax decisions are not toggles at all any more, so neither a
   preset nor a hand-made permission set can name them. */
test('Finances and certificate decisions cannot be given to a helper at all', () => {
  assert.ok(!STAFF.PERMISSIONS.finances, 'finances is not a toggle');
  assert.ok(!STAFF.PERMISSIONS['certificates.decide'], 'certificate decisions are not a toggle');
  const everything = {};
  for (const k of Object.keys(STAFF.PERMISSIONS)) everything[k] = { level: 'on' };
  everything.finances = 'on';
  everything['certificates.decide'] = 'on';
  const h = helper(everything);
  for (const k of STAFF.NEVER_STAFF) {
    assert.strictEqual(STAFF.ROUTES[k], 'owner', `${k} is the owner's in ROUTES`);
    const [method, ...rest] = k.split(' ');
    assert.ok(!STAFF.mayUseRoute(h, method, rest.join(' ')), `${k} refused to a helper with every toggle on`);
  }
});

test('a training helper sees the work, drafts, and needs approval to reach a customer', () => {
  const t = helper(STAFF.presetPerms('training'));
  assert.ok(STAFF.mayUseRoute(t, 'GET', '/admin/leads'));
  assert.ok(STAFF.mayUseRoute(t, 'POST', '/admin/api/quotes|/admin/api/quotes/:code'));
  assert.ok(STAFF.mayUseRoute(t, 'POST', '/admin/quote/:code/message'), 'may write one; the handler holds it');
  assert.ok(!STAFF.mayUseRoute(t, 'GET', '/admin/finances'));
  assert.ok(!STAFF.mayUseRoute(t, 'GET', '/admin/dashboard'));
  assert.ok(!STAFF.mayUseRoute(t, 'POST', '/admin/quote/:code/mark-paid'));
  assert.ok(!STAFF.mayUseRoute(t, 'GET', '/admin/staff'), 'never the staff page');
  assert.ok(!STAFF.mayUseRoute(t, 'GET', '/no/such/route'), 'deny by default');
  assert.ok(STAFF.mayUseRoute(t, 'GET', '/admin/my-day'));
  assert.ok(STAFF.mayUseRoute(t, 'HEAD', '/admin/leads'), 'HEAD is the GET route');
});

test('the owner may use every route, and nobody else without a login', () => {
  const owner = { kind: 'owner' };
  for (const k of Object.keys(STAFF.ROUTES)) {
    const [m, p] = k.split(' ');
    assert.ok(STAFF.mayUseRoute(owner, m, p), k);
    assert.ok(!STAFF.mayUseRoute(null, m, p), k);
  }
});

test('a form of toggles is read back as a permission set, fail-closed', () => {
  const p = STAFF.permsFromForm({ 'perm_leads.view': 'on', 'perm_quotes.send': 'on', 'limit_quotes.send': '250',
                                  'perm_dashboard.view': 'approval', 'perm_finances': 'on', 'perm_quotes.discount': 'bogus' });
  assert.deepStrictEqual(p['leads.view'], { level: 'on' });
  assert.deepStrictEqual(p['quotes.send'], { level: 'on', maxTotal: 250 });
  assert.strictEqual(p['dashboard.view'].level, 'off');
  assert.strictEqual(p.finances, undefined, 'a toggle that does not exist is not read back');
  assert.strictEqual(p['quotes.discount'].level, 'off');
  assert.strictEqual(p['customers.view'].level, 'off', 'an unposted toggle is off');
});

test('presets are recognised again after saving', () => {
  assert.strictEqual(STAFF.presetMatching(STAFF.presetPerms('supervised')), 'supervised');
  const custom = STAFF.presetPerms('supervised');
  custom['dashboard.view'] = { level: 'on' };
  assert.strictEqual(STAFF.presetMatching(custom), null);
});

/* ── Held quotes ──────────────────────────────────────────────────────────── */

test('a quote waits for the owner when the helper may not send it, with every reason', () => {
  const training = helper(STAFF.presetPerms('training'));
  const r = STAFF.quoteNeedsApproval(training, { total: 100, discountPct: 15 });
  assert.strictEqual(r.held, true);
  assert.strictEqual(r.reasons.length, 2, 'not allowed to send, and a discount');

  const supervised = helper(STAFF.presetPerms('supervised'));
  assert.strictEqual(STAFF.quoteNeedsApproval(supervised, { total: 499 }).held, false);
  assert.match(STAFF.quoteNeedsApproval(supervised, { total: 501 }).reasons[0], /\$500 limit/);
  assert.strictEqual(STAFF.quoteNeedsApproval(supervised, { total: 100, discountPct: 5 }).held, true,
    'supervised discounts still go to the owner');

  const trusted = helper(STAFF.presetPerms('trusted'));
  assert.strictEqual(STAFF.quoteNeedsApproval(trusted, { total: 5000, discountPct: 10 }).held, false);
  assert.match(STAFF.quoteNeedsApproval(trusted, { total: 5000, discountPct: 12 }).reasons[0], /10% limit/);
  assert.strictEqual(STAFF.quoteNeedsApproval({ kind: 'owner' }, { total: 1e6, discountPct: 90 }).held, false);
});

test('rounding noise is not a discount', () => {
  const supervised = helper(STAFF.presetPerms('supervised'));
  assert.strictEqual(STAFF.quoteNeedsApproval(supervised, { total: 100, discountPct: 0.3 }).held, false);
});

/* A DRAFT (2026-09-30) is kept out of every one of these in the same place. */
test('a held quote is invisible to the customer, Brevo and the studio', () => {
  for (const sig of ["app.get('/q/:code', async", "app.get(['/q/:code/pay/card'", "app.post('/q/:code/changes'",
                     "app.get('/q/:code/vcard'", "app.post('/q/:code/accept'", "app.post('/q/:code/certificate', orderRateLimit"]) {
    assert.match(route(sig), /status NOT IN \('held', 'draft'\)/, sig);
  }
  assert.match(src, /async function syncQuoteToBrevo[\s\S]{0,400}if \(q\.status === 'held' \|\| q\.status === 'draft'\) return out;/);
  assert.match(src, /async function syncQuoteToLumise[\s\S]{0,200}q\.status === 'held'/);
  assert.match(src, /async function syncQuoteContact[\s\S]{0,120}q\.status === 'held'/);
  assert.match(src, /async function brevoQuoteCatchUp[\s\S]{0,300}AND status NOT IN \('held', 'draft'\)/);
  assert.doesNotMatch(src, /status <> 'expired'(?! AND)/, "totals exclude held quotes too: NOT IN ('expired', 'held')");
});

test('a helper cannot edit a quote the customer already has when the edit needs approval', () => {
  const r = route("app.post(['/admin/api/quotes', '/admin/api/quotes/:code'], requireAdmin");
  /* A draft is not with the customer, so a helper may keep working on it. */
  assert.match(r, /if \(existingQuote && !wasHeld && !wasDraft && gate\.held\)/);
  assert.ok(r.indexOf('if (existingQuote && !wasHeld && !wasDraft && gate.held)') < r.indexOf('UPDATE quotes SET name=$2'),
    'refused before anything is written');
});

test('approving is claimed first, so a double press cannot send twice', () => {
  const r = route("app.post('/admin/approvals/:id', requireAdmin");
  /* Pending, or a claim a restart cut off over 10 minutes ago (Codex #123). */
  assert.match(r, /SET status = 'processing', claimed_at = NOW\(\)\s*WHERE id = \$1 AND \(status = 'pending' OR \(status = 'processing' AND COALESCE\(claimed_at, created_at\) < NOW\(\) - INTERVAL '10 minutes'\)\)\s*RETURNING \*/);
  assert.ok(r.indexOf("'processing'") < r.indexOf('sendJobMessage'));
});

test('Remove takes a request off the list without sending it or telling the helper', () => {
  const r = route("app.post('/admin/approvals/:id', requireAdmin");
  const rm = r.indexOf("if (decision === 'remove')");
  assert.ok(rm > r.indexOf("SET status = 'processing'"), 'claimed first, like every decision');
  assert.ok(rm < r.indexOf('releaseHeldQuote') && rm < r.indexOf('sendJobMessage') && rm < r.indexOf('sendLeadEmail'),
    'returns before anything can be sent');
  assert.match(r, /SET status = 'removed', decided_at = NOW\(\), decision_note = NULL/);
  /* Helpers are told only about approved and sent-back requests. */
  assert.match(src, /WHERE a\.status IN \('approved', 'rejected'\) AND a\.decided_at > NOW\(\)/);
  /* Both places that decide requests offer it. */
  assert.strictEqual((src.match(/name="decision" value="remove"/g) || []).length, 2);
});

test('a helper in training writes a message; it is held, not sent', () => {
  const r = route("app.post('/admin/quote/:code/message', requireAdmin");
  assert.ok(r.indexOf("actorLevel('customers.message') === 'approval'") < r.indexOf('sendJobMessage('));
});

/* ── Passwords and sessions ───────────────────────────────────────────────── */

test('passwords are salted scrypt, and only the right one verifies', () => {
  const h = STAFF.hashPassword('correct horse battery');
  assert.match(h, /^scrypt\$16384\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.notStrictEqual(h, STAFF.hashPassword('correct horse battery'), 'salted');
  assert.ok(STAFF.verifyPassword('correct horse battery', h));
  assert.ok(!STAFF.verifyPassword('correct horse batterx', h));
  assert.ok(!STAFF.verifyPassword('', h));
  assert.ok(!STAFF.verifyPassword('anything', 'not-a-hash'));
  assert.throws(() => STAFF.hashPassword('short'), /12/);
});

test('a generated password is long enough to be accepted', () => {
  const p = STAFF.generatePassword();
  assert.match(p, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.ok(STAFF.verifyPassword(p, STAFF.hashPassword(p)));
});

test('a session is signed, expires, and carries the account and its version', () => {
  const key = 'k'.repeat(40);
  const s = STAFF.makeSession(12, 3, key);
  assert.deepStrictEqual(STAFF.readSession(s, key), { id: 12, version: 3 });
  assert.strictEqual(STAFF.readSession(s, 'x'.repeat(40)), null, 'wrong key');
  assert.strictEqual(STAFF.readSession(s.replace(/^12\./, '13.'), key), null, 'another account');
  assert.strictEqual(STAFF.readSession(s.replace(/\.3\./, '.4.'), key), null, 'another version');
  const old = STAFF.makeSession(12, 3, key, 1000, Date.now() - 5000);
  assert.strictEqual(STAFF.readSession(old, key), null, 'expired');
  assert.strictEqual(STAFF.readSession('', key), null);
  assert.strictEqual(STAFF.readSession(s, ''), null, 'no key, no session');
  assert.throws(() => STAFF.makeSession(1, 1, ''), /STAFF_SESSION_SECRET/);
});

/* Signing in is Cloudflare Access (tools/lib/cf-access.js); the app keeps no
   password. These pin down what requireAdmin will and will not accept. */
const requireAdminSrc = src.slice(src.indexOf('async function requireAdmin('),
  src.indexOf('\n}\n', src.indexOf('async function requireAdmin(')));

test('there is no password: only a verified Cloudflare pass signs anyone in', () => {
  assert.match(requireAdminSrc, /CF_ACCESS\.verifyAccessToken\(req\.get\('cf-access-jwt-assertion'\), cfAccess, cfKeyFor\)/);
  for (const gone of ['Basic ', 'ADMIN_PASSWORD', 'cookie', 'checkStamp']) {
    assert.ok(!requireAdminSrc.includes(gone), `requireAdmin must not accept ${gone}`);
  }
  assert.ok(!src.includes("app.post('/signin'"), 'no password form to post to');
  assert.ok(!/app\.(get|post)\('\/admin\/account/.test(src), 'no password to change');
});

test('without Cloudflare configured, every staff page is refused, never opened', () => {
  assert.ok(requireAdminSrc.indexOf('if (!cfAccess) return res.status(503)') < requireAdminSrc.indexOf('verifyAccessToken'));
});

test('the owner is named by OWNER_EMAILS, a helper by an active staff row, anyone else is refused', () => {
  assert.ok(requireAdminSrc.indexOf('cfAccess.owners.includes(email)') < requireAdminSrc.indexOf('staffByEmail(email)'));
  assert.match(requireAdminSrc, /if \(!staff\) return notOnTeam\(req, res, email\);/);
  assert.match(requireAdminSrc, /if \(!STAFF\.mayUseRoute\(staff, req\.method, req\.route && req\.route\.path\)\) \{/);
  /* The one exception: viewing a job the owner tagged for this helper. */
  assert.match(requireAdminSrc, /req\.method === 'GET' && req\.route && TAGGED_JOB_ROUTES\.has\(req\.route\.path\) &&\s*await ownerTaggedFor\(/);
  assert.match(src, /const TAGGED_JOB_ROUTES = new Set\(\['\/admin\/production\/:code', '\/admin\/production\/:code\/artwork\/:n', '\/admin\/production\/:code\/artwork\.zip'\]\);/);
  assert.match(requireAdminSrc, /if \(!taggedJob\) return refuseStaff\(req, res, staff\);/);
  const lookup = src.slice(src.indexOf('async function staffByEmail('), src.indexOf('\n}\n', src.indexOf('async function staffByEmail(')));
  assert.match(lookup, /WHERE lower\(s\.email\) = \$1/);
  assert.match(lookup, /if \(!s \|\| !s\.active\) return null;/);
});

test('a state-changing request from another site is refused before anything else', () => {
  assert.ok(requireAdminSrc.indexOf('fromAnotherSite(req)') < requireAdminSrc.indexOf('verifyAccessToken'));
});

test('a page reached around Cloudflare is sent to the guarded address, never to one from the request', () => {
  assert.match(requireAdminSrc, /res\.redirect\(`\$\{PUBLIC_BASE_URL\}\$\{adminPathFor\(req\.originalUrl\)\}`\)/);
  assert.match(src, /function safeAdminPath\(raw, fallback = '\/admin\/dashboard'\) \{[\s\S]*?!s\.startsWith\('\/\/'\)/);
});

test('every staff route lives under /admin, where Cloudflare guards it', () => {
  const re = /app\.(get|post|put|patch|delete)\(\s*(\[[^\]]+\]|'[^']+'|FINANCES_PATH)\s*,\s*requireAdmin\b/g;
  let m, n = 0;
  const modules=[...src.matchAll(/require\('(.\/tools\/lib\/[^']+)'\)\.register\w+\(app/g)].map(m=>fs.readFileSync(path.join(__dirname,'..',m[1]+'.js'),'utf8'));
  const registered=[src,...modules].join('\n');
  while ((m = re.exec(registered))) {
    const paths = m[2] === 'FINANCES_PATH' ? ['/admin/finances'] : m[2].replace(/[[\]']/g, '').split(',').map((x) => x.trim());
    for (const p of paths) { n++; assert.ok(p === '/admin' || p.startsWith('/admin/'), `${m[1]} ${p} is outside /admin`); }
  }
  assert.ok(n > 80, `only ${n} staff routes found — the pattern stopped matching`);
});

test('old staff addresses forward into /admin, and only within the site', () => {
  const grab = (sig) => src.slice(src.indexOf(sig), src.indexOf('\n}\n', src.indexOf(sig)) + 2);
  const moved = src.slice(src.indexOf('const MOVED_TO_ADMIN'), src.indexOf(']);', src.indexOf('const MOVED_TO_ADMIN')) + 3);
  // eslint-disable-next-line no-new-func
  const adminPathFor = new Function(`${grab('function safeAdminPath(')}\n${moved}\n${grab('function adminPathFor(')}\nreturn adminPathFor;`)();
  assert.strictEqual(adminPathFor('/quotes'), '/admin/quotes');
  assert.strictEqual(adminPathFor('/quote/new'), '/admin/quote/new');
  assert.strictEqual(adminPathFor('/leads?x=1'), '/admin/leads?x=1');
  assert.strictEqual(adminPathFor('/admin/reviews'), '/admin/reviews');
  assert.strictEqual(adminPathFor('//evil.example.com/quotes'), '/admin');
  assert.strictEqual(adminPathFor('https://evil.example.com'), '/admin');
  assert.strictEqual(adminPathFor('/blog'), '/admin', 'a public page is not a staff address');
  assert.match(src, /app\.get\('\/admin\/sso', \(req, res\) => res\.redirect\(adminPathFor\(/);
});

test('helpers are added without a password, and an owner email cannot be a helper', () => {
  const r = route("app.post('/admin/staff', requireAdmin");
  assert.match(r, /VALUES \(\$1, \$2, '!', \$3, \$4, \$5, \$6\)/);
  assert.match(r, /cfAccess\.owners\.includes\(email\)/);
  assert.ok(!r.includes('generatePassword'));
});

test('disabling a helper locks them out on their next click', () => {
  assert.match(route("app.post('/admin/staff/:id', requireAdmin"), /SET active = FALSE WHERE id = \$1/);
});

test('a helper without Finances never receives supplier costs or margins', () => {
  assert.match(src, /var CAT = \$\{JSON\.stringify\(actorLevel\('finances'\) === 'on' \? catalog : catalogWithoutCosts\(catalog\)\)\};/);
  assert.match(route("app.get('/admin/api/quotes/prior', requireAdmin"), /margin: lastMg\.entered && actorLevel\('finances'\) === 'on'/);
});

/* ── Team numbers ─────────────────────────────────────────────────────────── */

test('reply time counts working hours only', () => {
  // Fri 2026-10-02 23:00 Chicago → Mon 2026-10-05 09:20 Chicago = 20 working minutes.
  assert.strictEqual(TEAM.businessMinutesBetween('2026-10-03T04:00:00Z', '2026-10-05T14:20:00Z'), 20);
  // Same morning, 10:00 → 10:30.
  assert.strictEqual(TEAM.businessMinutesBetween('2026-09-30T15:00:00Z', '2026-09-30T15:30:00Z'), 30);
  // A weekend only.
  assert.strictEqual(TEAM.businessMinutesBetween('2026-10-03T15:00:00Z', '2026-10-04T20:00:00Z'), 0);
  // 4pm Tuesday → 10am Wednesday: an hour each side.
  assert.strictEqual(TEAM.businessMinutesBetween('2026-09-29T21:00:00Z', '2026-09-30T15:00:00Z'), 120);
  // Across the November clock change: Fri 4pm CDT → Mon 10am CST.
  assert.strictEqual(TEAM.businessMinutesBetween('2026-10-30T21:00:00Z', '2026-11-02T16:00:00Z'), 120);
  assert.strictEqual(TEAM.businessMinutesBetween('2026-09-30T15:30:00Z', '2026-09-30T15:00:00Z'), 0, 'backwards is zero');
});

test('median of the answered leads', () => {
  assert.strictEqual(TEAM.median([]), null);
  assert.strictEqual(TEAM.median([30, 10, 20]), 20);
  assert.strictEqual(TEAM.median([10, 20, 30, 40]), 25);
});

test('commission is on money kept, before tax', () => {
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 1100, total: 1100, tax: 100, pct: 3 }), { base: 1000, amount: 30 });
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 550, total: 1100, tax: 100, pct: 3 }), { base: 500, amount: 15 },
    'a deposit earns its share');
  assert.deepStrictEqual(TEAM.commissionFor({ collected: -20, total: 100, tax: 0, pct: 3 }), { base: 0, amount: 0 },
    'refunded past zero earns nothing, and never owes');
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 100, total: 100, tax: 0, pct: 0 }), { base: 0, amount: 0 });
});

test('commission is on the price before tax: card fees and job costs are the shop\'s', () => {
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 1100, total: 1100, tax: 100, pct: 10 }), { base: 1000, amount: 100 });
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 1100, total: 1100, tax: 100, cost: 400, pct: 10 }), { base: 1000, amount: 100 },
    'costs are not taken off');
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 1150, total: 1100, tax: 100, pct: 10 }), { base: 1000, amount: 100 },
    'an overpayment never raises it past the price');
  assert.deepStrictEqual(TEAM.commissionFor({ collected: 880, total: 1100, tax: 100, pct: 10 }), { base: 800, amount: 80 },
    'a partial refund takes its share back');
});

test('a shop lead is wage only', () => {
  const now = Date.parse('2026-10-30T12:00:00Z');
  const old = now - 30 * 86400000;
  assert.strictEqual(TEAM.commissionState({ paidInFull: true, lastMoneyAt: old, now }), 'payable');
  assert.strictEqual(TEAM.commissionState({ paidInFull: true, lastMoneyAt: old, noCommission: true, now }), 'wage only');
  assert.strictEqual(TEAM.commissionState({ paidInFull: true, lastMoneyAt: old, noCommission: true, alreadyPaid: true, now }), 'paid',
    'a payout already made stays on the books');
});

test('wages are the unpaid hours at the hourly rate', () => {
  assert.deepStrictEqual(TEAM.wagesFor([{ hours: 20 }, { hours: 12.5 }, { hours: 40, paid_at: '2026-10-01' }], 15),
    { hours: 32.5, rate: 15, amount: 487.5 });
  assert.deepStrictEqual(TEAM.wagesFor([{ hours: 10 }], 0), { hours: 10, rate: 0, amount: 0 });
  assert.deepStrictEqual(TEAM.wagesFor([], 18), { hours: 0, rate: 18, amount: 0 });
  assert.deepStrictEqual(TEAM.wagesFor([{ week_of: '2026-09-28', hours: 20 }, { week_of: '2026-10-05', hours: 8 }], 15, '2026-10-05'),
    { hours: 20, rate: 15, amount: 300 }, 'the week still under way is not paid yet');
});

test('a payout books wages at today\'s rate and locks the week; a paid week cannot be edited', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  const pay = src.slice(src.indexOf("app.post('/admin/commission/pay'"), src.indexOf("app.post('/admin/commission/pay'") + 5000);
  assert.match(pay, /paid_at IS NULL AND hours > 0 AND week_of < \$2 FOR UPDATE/);
  assert.match(pay, /UPDATE staff_hours SET paid_at = NOW\(\), paid_rate = \$2, expense_id = \$3/);
  const hours = src.slice(src.indexOf("app.post('/admin/team/hours'"), src.indexOf("app.post('/admin/team/hours'") + 1500);
  assert.match(hours, /WHERE staff_hours\.paid_at IS NULL/);
});

test('commission is payable only once paid in full, 14 days on, with no open dispute', () => {
  const now = Date.parse('2026-10-30T12:00:00Z');
  const day = 86400000;
  assert.strictEqual(TEAM.commissionState({ paidInFull: false, lastMoneyAt: now - 30 * day, now }), 'earning');
  assert.strictEqual(TEAM.commissionState({ paidInFull: true, lastMoneyAt: now - 13 * day, now }), 'waiting');
  assert.strictEqual(TEAM.commissionState({ paidInFull: true, lastMoneyAt: now - 14 * day, now }), 'payable');
  assert.strictEqual(TEAM.commissionState({ paidInFull: true, lastMoneyAt: now - 30 * day, disputeOpen: true, now }), 'on hold');
  assert.strictEqual(TEAM.commissionState({ alreadyPaid: true, now }), 'paid');
});

test('a payout is recomputed from the ledger under a lock, never taken from the form', () => {
  const r = route("app.post('/admin/commission/pay', requireAdmin");
  assert.match(r, /pg_advisory_xact_lock/);
  assert.match(r, /commissionLines\(staffId/);
  assert.match(r, /ON CONFLICT \(staff_id, quote_code\) DO NOTHING/);
  assert.doesNotMatch(r, /req\.body\.amount/);
});

test('the week starts on Monday in the shop\'s zone', () => {
  assert.strictEqual(TEAM.weekOf('2026-10-04T15:00:00Z'), '2026-09-28', 'a Sunday belongs to the week before');
  assert.strictEqual(TEAM.weekOf('2026-10-05T04:30:00Z'), '2026-09-28', 'Sunday 11:30pm in Chicago is still Sunday');
  assert.strictEqual(TEAM.weekOf('2026-10-05T15:00:00Z'), '2026-10-05');
});

/* ── Playbook ─────────────────────────────────────────────────────────────── */

test('playbook text is escaped before its light formatting is applied', () => {
  const at = src.indexOf('function kbRender(body)');
  const fn = src.slice(at, src.indexOf('\n}\n', at) + 2);
  assert.ok(fn.indexOf('escEmail(') < fn.indexOf('<ul>'), 'escape first, format second');
  assert.match(src, /b\.textContent = \(a\.shortcut \? '\/' \+ a\.shortcut \+ ' ' : ''\) \+ a\.title;/,
    'the reply picker builds buttons from text');
});

test('the starter playbook is marked for the owner to check', () => {
  assert.match(src, /VALUES \(\$1, \$2, \$3, \$4, \$5, \$6, TRUE\) ON CONFLICT DO NOTHING/);
  assert.match(src, /if \(c\.n > 0\) return;/, 'written once, into an empty playbook');
});

test('playbook search takes a question in plain words: any word, as a prefix, best match first', () => {
  const at = src.indexOf('function kbMatch(p)');
  const fn = src.slice(at, src.indexOf('\n}\n', at) + 2);
  assert.match(fn, /plainto_tsquery/, 'user text is never parsed as tsquery syntax');
  assert.match(fn, /' & ', ' \| '/, 'words are ORed, not ANDed');
  assert.match(fn, /:\*/, 'each word matches as a prefix');
  assert.match(fn, /NULLIF\(/, 'a question of only stop words is no query, not an error');
  assert.doesNotMatch(src, /websearch_to_tsquery\(/, 'no search left that needs every word');
  assert.match(route("app.get('/admin/api/playbook/replies'"), /kbMatch\(1\)\.rank\} DESC/);
  assert.match(route("app.get('/admin/playbook', requireAdmin"), /order = 'rank DESC, title'/);
});

test('team chat: a helper reaches only their own conversation', () => {
  const at = src.indexOf('function chatThreadFor(');
  const fn = src.slice(at, src.indexOf('\n}\n', at));
  assert.match(fn, /a\.kind === 'staff'\) return a\.id;/, 'a helper\'s thread is always their own, whatever they send');
  assert.match(fn, /roster\.some\(\(r\) => r\.id === id\)/, 'the owner may only open a real helper');
  for (const r of ['GET /admin/team-chat', 'POST /admin/team-chat', 'GET /admin/api/team-chat']) {
    assert.strictEqual(STAFF.ROUTES[r], 'any', r);
  }
});

test('team chat lines are text, never markup', () => {
  const page = route("app.get('/admin/team-chat', requireAdmin");
  const line = src.slice(src.indexOf('function chatLineHtml('), src.indexOf('\n}\n', src.indexOf('function chatLineHtml(')));
  assert.match(line, /escEmail\(j\.body\)/);
  assert.match(line, /escEmail\(j\.who\)/);
  assert.match(line, /escEmail\(f\.url\)/, 'a file address is escaped');
  assert.match(line, /escEmail\(f\.name\)/, 'a file name is escaped');
  assert.match(page, /lineHtml = \(m\) => chatLineHtml\(/);
  assert.match(page, /bd\.textContent = m\.body \|\| ''/);
  assert.match(page, /tg\.textContent = '[^']*' \+ m\.tag\.code/, 'a polled order tag is text');
  assert.match(page, /b\.textContent = x\.body \|\| ''/, 'an edit arriving by poll is text');
  assert.match(line, /escEmail\(j\.original\)/, 'the first wording is escaped');
  assert.match(line, /escEmail\(j\.tag\.href\)/);
  assert.match(page, /b\.textContent = m\.who/);
  assert.match(page, /fa\.textContent = '[^']*' \+ m\.file\.name/, 'a polled file name is text');
  assert.doesNotMatch(page, /innerHTML/);
  const send = route("app.post('/admin/team-chat', requireAdmin");
  assert.match(send, /body\.length > TEAM_CHAT_MAX/, 'length is capped');
  assert.match(send, /interval '10 seconds'/, 'a double click does not post twice');
  assert.match(send, /who\.active/, 'the owner cannot write to a disabled helper');
});

test('sales credit: a helper can never take a sale credited to someone else, and paid credit is fixed', () => {
  const fn = src.slice(src.indexOf('async function setSalesCredit('), src.indexOf('\n}\n', src.indexOf('async function setSalesCredit(')));
  assert.match(fn, /if \(isStaff\) return \{ ok: false, msg: 'Only the owner can mark a sale as their own\.' \}/);
  assert.match(fn, /isStaff && cur != null && cur !== actor\.id/);
  assert.match(fn, /if \(q\.paid\) return/, 'no change once commission on it is paid');
  assert.match(fn, /credited_to IS NOT DISTINCT FROM \$3[\s\S]*NOT EXISTS \(SELECT 1 FROM commission_payouts/,
    'the same rules again in the UPDATE, against a race');
  // Credit decides commission, so only the owner changes it (2026-10-06).
  assert.strictEqual(STAFF.ROUTES['POST /admin/quote/:code/credit'], 'owner');
  assert.match(route("app.post('/admin/quote/:code/credit', requireAdmin"), /if \(!isOwner\(\)\) return res\.status\(403\)/);
});

test('commission, the scorecard and incentives follow the sales credit, not who pressed send', () => {
  assert.match(src.slice(src.indexOf('async function commissionLines(')), /WHERE q\.credited_to = \$1/);
  const score = src.slice(src.indexOf('async function helperScore('), src.indexOf('\n}\n', src.indexOf('async function helperScore(')));
  assert.match(score, /credited_to = \$1 AND accepted_at/);
  assert.match(score, /WHERE q\.credited_to = \$1 AND p\.created_at/);
});

test('bonuses and incentives are the owner\'s; a helper sees only their own earnings', () => {
  for (const r of ['POST /admin/bonuses', 'POST /admin/bonuses/:id/delete', 'POST /admin/incentives',
                   'POST /admin/incentives/:id/end', 'POST /admin/incentives/:id/award']) {
    assert.strictEqual(STAFF.ROUTES[r], 'owner', r);
  }
  assert.strictEqual(STAFF.ROUTES['GET /admin/my-earnings'], 'any');
  const page = route("app.get('/admin/my-earnings', requireAdmin");
  assert.match(page, /WHERE id = \$1', \[actor\.id\]/, 'the id is the signed-in helper, never the query');
  const award = route("app.post('/admin/incentives/:id/award', requireAdmin");
  assert.match(award, /incentiveProgress\(i, staffId\) < Number\(i\.target\)/, 'checked against the ledger, not the page');
  assert.match(award, /ON CONFLICT \(incentive_id, staff_id\)/, 'awarded once');
  const pay = route("app.post('/admin/commission/pay', requireAdmin");
  assert.match(pay, /paid_at IS NULL FOR UPDATE/, 'bonuses are locked while they are paid');
});

test('period edges are midnight on the shop\'s clock, not UTC', () => {
  assert.strictEqual(TEAM.localMidnight('2026-09-28', 'America/Chicago'), '2026-09-28T05:00:00.000Z');
  assert.strictEqual(TEAM.localMidnight('2026-01-15', 'America/Chicago'), '2026-01-15T06:00:00.000Z');
  assert.strictEqual(TEAM.localMidnight('2026-12-31', 'America/Chicago', 1), '2027-01-01T06:00:00.000Z');
  assert.strictEqual(TEAM.localMidnight('nope'), null);
});

test('a custom line with a typed price goes to the owner unless discounts are fully the helper\'s', () => {
  const sup = { kind: 'staff', perms: STAFF.presetPerms('supervised') };
  const g = STAFF.quoteNeedsApproval(sup, { total: 50, customPriced: 1 });
  assert.ok(g.held && g.reasons.some((r) => /no catalogue price/.test(r)));
  const open = { kind: 'staff', perms: { ...STAFF.presetPerms('supervised'), 'quotes.discount': { level: 'on' } } };
  assert.ok(!STAFF.quoteNeedsApproval(open, { total: 50, customPriced: 1 }).held);
  assert.ok(!STAFF.quoteNeedsApproval({ kind: 'owner' }, { total: 50, customPriced: 3 }).held);
});

test('a helper\'s discount is measured against catalogue price, not a typed garment price', () => {
  assert.match(src, /catalogueSum \+= priceLine\(\{ \.\.\.priceArgs, blankOverride: null, unitOverride: null,\n\s+addons: lineAddons\.filter\(\(a\) => a\.code !== 'own_blanks'\) \}\)\.lineTotal/);
  /* Customer-supplied blanks lower the line too, so they are measured the same way. */
  assert.match(src, /if \(prod && \(blankOverride != null \|\| typedUnit \|\| ownBlanks\)\) \{/);
  assert.match(src, /const listSubtotal = round2\(Math\.max\(catalogueSum,/);
});

test('nothing a helper can reach moves a quote out of held, except the owner\'s Approve', () => {
  assert.match(route("app.post('/admin/quote/:code/uncancel'"), /WHERE code = \$1 AND status <> 'held' RETURNING/);
  assert.match(route("app.post('/admin/quote/:code/mark-paid'"), /if \(q\.status === 'held'\) return/);
  assert.match(src, /UPDATE quotes SET status = 'accepted', accepted_at = COALESCE\(accepted_at, NOW\(\)\)\n      WHERE code = \$1 AND status <> 'held'/);
});

test('no customer message about a held quote, whose link the customer cannot open', () => {
  const fn = src.slice(src.indexOf('async function sendJobMessage('));
  assert.match(fn.slice(0, 800), /if \(q && q\.status === 'held'\) return 'held';/);
  assert.ok(src.includes("  held: 'This quote is still waiting for approval"));
});

test('costs, margin and monthly profit on the boards need Finances', () => {
  // The cost form is on the job page now (jobCostForm), gated twice: the card and the form.
  assert.match(src, /function jobCostForm\(q, costBook, open\) \{\n  \/\/ [^\n]*\n  if \(actorLevel\('finances'\) !== 'on'\) return '';\n  const mg = quoteMargin\(q\);/);
  assert.match(src, /\$\{actorLevel\('finances'\) === 'on' \? `<div class="card" id="costs"/);
  assert.match(src, /\$\{VIEW !== 'money' \|\| actorLevel\('finances'\) !== 'on' \? '' : `/);
});

test('a receipt is a customer email: a helper whose messages need approval cannot send one', () => {
  assert.match(route("app.post('/admin/quote/:code/receipt'"), /if \(actorLevel\('customers\.message'\) !== 'on'\)/);
});

test('a flash message goes before the #fragment, where the page can read it', () => {
  const m = /const back = \(res, path, key, msg\) => \{[\s\S]*?\n\};/.exec(src);
  assert.ok(m);
  let to = null;
  const back = new Function('encodeURIComponent', `${m[0]}; return back;`)(encodeURIComponent);
  back({ redirect: (u) => { to = u; } }, '/admin/staff#staff-5', 'ok', 'Saved.');
  assert.strictEqual(to, '/admin/staff?ok=Saved.#staff-5');
  back({ redirect: (u) => { to = u; } }, '/x?a=1', 'err', 'No');
  assert.strictEqual(to, '/x?a=1&err=No');
});

test('releasing a held quote starts the customer\'s clock then, keeping its days of validity', () => {
  const fn = src.slice(src.indexOf('async function releaseHeldQuote('), src.indexOf('\n}\n', src.indexOf('async function releaseHeldQuote(')));
  assert.match(fn, /created_at = NOW\(\)/);
  assert.match(fn, /CURRENT_DATE \+ GREATEST\(1, valid_until - created_at::date\)/);
});

/* Owner, 2026-10-09: content, ads, bookkeeping and development need chat, the
   Playbook and their training without seeing prices or customers. Since
   2026-10-13 every helper also sees the production schedule (no money). */
test('the Team preset opens chat, the Playbook, training and the schedule, and nothing that shows prices or customers', () => {
  const p = STAFF.presetPerms('team');
  assert.ok(p, 'the preset exists');
  for (const [k, v] of Object.entries(p)) {
    if (k === 'kb.edit') { assert.strictEqual(v.level, 'approval', 'Playbook suggestions wait for June'); continue; }
    if (k === 'jobs.schedule') { assert.strictEqual(v.level, 'on', 'every helper sees the schedule'); continue; }
    // The lowest level each permission has: 'off', or 'approval' where off is not an option (quotes.send).
    const levels = STAFF.PERMISSIONS[k].levels || [];
    assert.strictEqual(v.level, levels.includes('off') || !levels.length ? 'off' : levels[0], `team → ${k}`);
  }
  for (const route of ['GET /admin/training', 'GET /admin/team-chat', 'POST /admin/team-chat', 'GET /admin/playbook', 'GET /admin/resources', 'GET /admin/my-day']) {
    assert.strictEqual(STAFF.ROUTES[route], 'any', `${route} is open to every helper`);
  }
  for (const [route, need] of Object.entries(STAFF.ROUTES)) {
    if (need === 'any') continue;
    if (need === 'owner') continue;
    if (Array.isArray(need)) continue; // the schedule's job page: tested on its own
    const perm = typeof need === 'string' ? need : need.perm;
    if (perm && perm !== 'kb.edit' && perm !== 'jobs.schedule' && p[perm] && p[perm].level !== 'off') {
      assert.ok(perm === 'quotes.send' && p['quotes.view'].level === 'off', `${route} stays shut`);
    }
  }
  assert.strictEqual(STAFF.presetMatching(p), 'team', 'the Staff page names it');
});

test('a new helper starts on their training path\'s preset', () => {
  for (const t of ['content', 'ads', 'developer']) assert.strictEqual(STAFF.presetForTrack(t), 'team', t);
  assert.strictEqual(STAFF.presetForTrack('software'), 'software', 'the software agent starts with their leads board');
  assert.strictEqual(STAFF.presetForTrack('bookkeeper'), 'books', 'a bookkeeper can read the books');
  assert.strictEqual(STAFF.presetForTrack('design'), 'design');
  assert.strictEqual(STAFF.presetForTrack('sales'), 'training');
  assert.strictEqual(STAFF.presetForTrack('nonsense'), 'training');
  const post = src.slice(src.indexOf("app.post('/admin/staff', requireAdmin"), src.indexOf('\n});', src.indexOf("app.post('/admin/staff', requireAdmin")));
  assert.match(post, /STAFF\.PRESETS\[b\.preset\] \? b\.preset : STAFF\.presetForTrack\(track\)/, 'no preset sent: the path decides, never Training for a non-sales hire');
});

/* Owner, 2026-10-09: "build read only finance" for the bookkeeper. Reading the
   books is a toggle; changing them never is. */
test('finances.view reads the Finances page and its reports, and can change nothing', () => {
  const reader = helper({ ...STAFF.presetPerms('team'), 'finances.view': 'on' });
  for (const r of ['/admin/finances', '/admin/exports/payments.csv', '/admin/exports/expenses.csv', '/admin/exports/unlinked.csv', '/admin/tax.csv']) {
    assert.ok(STAFF.mayUseRoute(reader, 'GET', r), `${r} opens to a reader`);
    assert.ok(!STAFF.mayUseRoute(helper(STAFF.presetPerms('team')), 'GET', r), `${r} stays shut without the toggle`);
  }
  for (const k of ['POST /admin/expenses', 'POST /admin/expenses/:id', 'POST /admin/expenses/:id/delete', 'POST /admin/expenses/roll',
    'POST /admin/tax/remit', 'POST /admin/unlinked/:id/tax', 'POST /admin/quotes/:code/exemption', 'GET /admin/exports', 'GET /admin/exports/quotes.csv']) {
    assert.ok(STAFF.NEVER_STAFF.includes(k), `${k} is never a helper's`);
    const [method, ...rest] = k.split(' ');
    assert.ok(!STAFF.mayUseRoute(reader, method, rest.join(' ')), `${k} refused to a reader`);
  }
  // Every finance change is still refused to a helper with every toggle on.
  const everything = {};
  for (const k of Object.keys(STAFF.PERMISSIONS)) everything[k] = { level: 'on' };
  for (const k of STAFF.NEVER_STAFF.filter((x) => x.startsWith('POST'))) {
    const [method, ...rest] = k.split(' ');
    assert.ok(!STAFF.mayUseRoute(helper(everything), method, rest.join(' ')), k);
  }
  assert.ok(!Object.values(STAFF.PRESETS).some((p, i) => Object.keys(STAFF.PRESETS)[i] !== 'books' && p.perms['finances.view']), 'only the Bookkeeper preset reads the books');
  // The page leaves its forms out for anyone but the owner.
  const page = src.slice(src.indexOf('app.get(FINANCES_PATH, requireAdmin'), src.indexOf('\n});', src.indexOf('app.get(FINANCES_PATH, requireAdmin')));
  assert.match(page, /const canEdit = isOwner\(\);/);
  assert.match(page, /\$\{canEdit \? `\s*<form method="POST" action="\/admin\/expenses"/);
  assert.match(page, /g\.entries\.map\(e => !canEdit \?/);
  assert.match(page, /!canEdit \? '<span class="muted">June settles this<\/span>'/);
});

/* Owner, 2026-10-13: "give all employees access to the production schedule so
   that the designers can communicate with customers and see files". */
test('every preset opens the production schedule, and the schedule shows no money', () => {
  for (const name of Object.keys(STAFF.PRESETS)) {
    assert.strictEqual(STAFF.presetPerms(name)['jobs.schedule'].level, 'on', name);
  }
  const team = { kind: 'staff', id: 9, perms: STAFF.presetPerms('team') };
  for (const r of ['/admin/schedule', '/admin/design/:code', '/admin/design/:code/artwork/:n', '/admin/design/:code/sent-file/:id/:n']) {
    assert.ok(STAFF.mayUseRoute(team, 'GET', r), r);
  }
  assert.ok(STAFF.mayUseRoute(team, 'POST', '/admin/design/:code/note'));
  assert.ok(!STAFF.mayUseRoute(team, 'GET', '/admin/production/:code'), 'not the priced job page');
  assert.ok(!STAFF.mayUseRoute(team, 'GET', '/admin/design'), 'not the design queue');
  const off = { kind: 'staff', id: 9, perms: { ...STAFF.presetPerms('team'), 'jobs.schedule': { level: 'off' } } };
  assert.ok(!STAFF.mayUseRoute(off, 'GET', '/admin/design/:code'), 'switched off, the job page shuts');
  const fn = src.slice(src.indexOf("app.get('/admin/schedule'"), src.indexOf("app.get('/admin/production/:code/artwork/:n'"));
  assert.ok(fn.length > 100);
  assert.doesNotMatch(fn, /money\(|paid_amount|total\b|cost_/, 'no prices on the schedule');
  const page = src.slice(src.indexOf("app.get('/admin/design/:code', requireAdmin"), src.indexOf('async function designNotesCard'));
  assert.doesNotMatch(page, /money\(|jobCostForm|creditCard/, 'no prices on the job page');
});

test('the schedule opens only the jobs it lists, and shows no money emails', () => {
  const fn = src.slice(src.indexOf('async function designJobFor('), src.indexOf('function firstNameOf('));
  assert.match(fn, /OR \(\$3::boolean AND \$\{SCHEDULED_JOB_SQL\}\)/, 'never a draft, held or unaccepted quote');
  assert.match(src, /const SCHEDULED_JOB_SQL = `q\.accepted_at IS NOT NULL AND q\.delivered_at IS NULL AND COALESCE\(q\.status, ''\) NOT IN \('held', 'draft'\)`/);
  assert.match(src, /const shown = design \? history\.filter\(designVisibleMessage\) : history;/);
  for (const k of ['receipt', 'balance-reminder', 'deposit-reminder', 'accepted', 'follow-up', 'payment-received']) {
    assert.ok(!src.match(/const DESIGN_MESSAGE_KINDS = new Set\(\[([^\]]+)\]/)[1].includes(`'${k}'`), `${k} stays off the design page`);
  }
  assert.match(src, /if \(e && kind === 'design' && !designVisibleMessage\(e\)\) return res\.status\(404\)/);
  assert.match(src, /INSERT INTO staff_perm_grants \(grant_key\) VALUES \('jobs\.schedule:2026-10-13'\) ON CONFLICT DO NOTHING/, 'the switch-on runs once');
});

test('managing credit and campaign settings is reserved for the owner', () => {
  const staff = {kind:'staff',perms:Object.fromEntries(Object.keys(STAFF.PERMISSIONS).map(k=>[k,'full']))};
  for (const [method,path] of [['POST','/admin/customer/rewards'],['GET','/admin/rewards'],['POST','/admin/rewards']]) {
    assert.equal(STAFF.ROUTES[STAFF.routeKey(method,path)],'owner');
    assert.equal(STAFF.mayUseRoute(staff,method,path),false);
    assert.equal(STAFF.mayUseRoute({kind:'owner'},method,path),true);
  }
});
