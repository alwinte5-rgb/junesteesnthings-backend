'use strict';
/* The Gooten product check (owner, 2026-12-26: "I want Ely to check all the
   gooten products in the designer. give him access to approve and send me a
   message for rejection"). */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../tools/lib/gooten-checks');
const STAFF = require('../tools/lib/staff');
const CHOSEN = require('../tools/data/gooten-chosen');

const pick = CHOSEN.filter((c) => [43, 81].includes(c.id));
const ids = new Set(pick.map((c) => String(c.id)));
const all = Object.fromEntries(C.KEYS.map((k) => [`tick_${k}`, 'on']));

test('parseDecision: approve needs every tick; send back needs a note; only chosen products', () => {
  assert.deepStrictEqual(C.parseDecision({ gid: '43', decision: 'approve', ...all }, ids),
    { gid: '43', decision: 'approved', note: '', ticks: C.KEYS });
  const { tick_preview, ...short } = all;
  assert.match(C.parseDecision({ gid: '43', decision: 'approve', ...short }, ids).error, /Tick every check/);
  assert.match(C.parseDecision({ gid: '43', decision: 'reject' }, ids).error, /Say what is wrong/);
  assert.deepStrictEqual(C.parseDecision({ gid: '43', decision: 'reject', note: '  the 8x10 canvas is cut off \r\n' }, ids),
    { gid: '43', decision: 'rejected', note: 'the 8x10 canvas is cut off', ticks: [] });
  assert.match(C.parseDecision({ gid: '999', decision: 'approve', ...all }, ids).error, /not one of the chosen/);
  assert.match(C.parseDecision({ gid: '43; DROP', decision: 'approve', ...all }, ids).error, /not one of the chosen/);
  assert.match(C.parseDecision({ gid: '43', decision: 'maybe' }, ids).error, /Approve or Send back/);
  assert.match(C.parseDecision({ gid: '43', decision: 'reject', note: 'x'.repeat(C.NOTE_MAX + 1) }, ids).error, /under 1000/);
  assert.deepStrictEqual(C.parseDecision({ gid: '43', decision: 'reject', note: 'no', tick_bogus: 'on', tick_works: 'on' }, ids).ticks, ['works']);
});

test('the check covers what the owner named: works, sizes, canvas, picture, See it in place, questions', () => {
  assert.deepStrictEqual(C.KEYS, ['works', 'sizes', 'canvas', 'picture', 'preview', 'questions']);
  const ask = C.askMessage(76);
  assert.match(ask, /76 of them/);
  for (const c of C.CHECKS) assert.ok(ask.includes(c.label));
  assert.match(ask, /front picture is there to download too \(the "Front pictures" tab has them all\): add our logo to them/);
  assert.match(C.sentBackMessage('Comforters', 'King picture is a queen'), /^Gooten product check: I sent back Comforters\.\nKing picture is a queen/);
});

test('server.js registers the check with the designer connection the Gooten page uses', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf("require('./tools/lib/gooten-checks').registerChecks(app, {");
  assert.ok(at > 0);
  assert.match(src.slice(at, at + 900), /designer: GOOTEN_DESIGNER,[\s\S]*actor: \(\) => currentActor\(\) \|\| OWNER_ACTOR/);
  assert.match(src, /registerGooten\(app, \{[\s\S]{0,800}designer: GOOTEN_DESIGNER,/);
});

test('permissions: the design back end checks; only the owner asks; nobody else gets in', () => {
  const ely = { kind: 'staff', id: 7, perms: { 'designs.manage': 'on' } };
  const other = { kind: 'staff', id: 8, perms: { 'gooten.send': 'on' } };
  assert.ok(STAFF.mayUseRoute(ely, 'GET', '/admin/gooten/check'));
  assert.ok(STAFF.mayUseRoute(ely, 'POST', '/admin/gooten/check'));
  assert.ok(!STAFF.mayUseRoute(ely, 'POST', '/admin/gooten/check/ask'));
  assert.ok(!STAFF.mayUseRoute(ely, 'POST', '/admin/gooten/on-sale'));
  assert.ok(!STAFF.mayUseRoute(ely, 'GET', '/admin/gooten'), 'the costs page stays closed to him');
  assert.ok(!STAFF.mayUseRoute(other, 'GET', '/admin/gooten/check'));
  assert.ok(!STAFF.mayUseRoute(other, 'POST', '/admin/gooten/check'));
  assert.ok(STAFF.mayUseRoute({ kind: 'owner' }, 'POST', '/admin/gooten/check/ask'));
});

/* The routes, with a pool and designer in memory. */
const PIC = 'https://res.cloudinary.com/dhjtzewsx/image/upload/c_limit,w_1600/v1792592979/jtees/gooten/g43-ab12.png';
function setup({ who = { kind: 'staff', id: 7, name: 'Ely' }, designerRows = [{ id: '901', gid: '43', active: '0', thumb: PIC }, { id: '904', gid: '81', active: '1', thumb: null }],
  helpers = [{ id: 7, name: 'Ely' }], failWrite = false, mayUse = (m, r) => r !== '/admin/gooten/check/ask' || who.kind === 'owner' } = {}) {
  const routes = {}, checks = new Map(), messages = [];
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
  const pool = { query: async (sql, params = []) => {
    if (/FROM gooten_checks/.test(sql)) return { rows: [...checks.values()] };
    if (/INSERT INTO gooten_checks/.test(sql)) {
      if (failWrite) throw new Error('pg down');
      const [gid, status, note, ticks, staff, name] = params;
      checks.set(String(gid), { gid, status, note, ticks: JSON.parse(ticks), staff_id: staff, by_name: name, checked_at: new Date('2026-12-26T18:00:00Z') });
      return { rowCount: 1, rows: [] };
    }
    if (/INSERT INTO team_messages/.test(sql)) {
      const [staff, body] = params;
      const fromOwner = /SELECT \$1, true/.test(sql);
      if (!messages.some((m) => m.staff === staff && m.body === body && m.fromOwner === fromOwner)) messages.push({ staff, fromOwner, body });
      return { rowCount: 1, rows: [] };
    }
    if (/FROM gooten_prices/.test(sql)) return { rows: [{ product_id: 43, size_key: '8x10', price: '81.29', approved_price: '81.29', fast_adds: null, approved_fast: null,
      over_adds: null, approved_over: null, missing_since: null, std_days: 8, fast_days: null, over_days: null, make_days: 3 }] };
    return { rows: [], rowCount: 0 };
  } };
  const designer = designerRows === null ? { ready: () => false } : { ready: () => true, query: async () => designerRows };
  C.registerChecks(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: (t) => `<h1>${t}</h1>`,
    back: (res, path, key, msg) => res.redirect(`${path}|${key}=${msg}`), esc: (s) => String(s).replace(/</g, '&lt;'),
    mayUse, designer, chosen: pick, actor: () => who, designHelpers: async () => helpers, studioBase: () => 'https://design.example' });
  const call = async (key, { body = {}, query = {} } = {}) => {
    const out = {};
    const res = { status(c) { out.status = c; return res; }, set() { return res; }, send(b) { out.html = b; return res; }, redirect(u) { out.to = u; return res; } };
    await routes[key]({ body, query, params: {} }, res);
    return out;
  };
  return { call, checks, messages };
}

test('page: each product opens in the designer, names its sizes, shows no price or cost', async () => {
  const t = setup();
  const { html } = await t.call('GET /admin/gooten/check');
  assert.match(html, /0 of 2 approved/);
  assert.match(html, /href="https:\/\/design\.example\/editor\.php\?product_base=901"/);
  assert.match(html, /product\.php\?product_id=904/);
  assert.match(html, /Sizes on sale: 8x10/);
  assert.match(html, /No size is on sale yet/);
  assert.doesNotMatch(html, /\$\d|81\.29|cost/i, 'no money on a helper’s page');
  assert.doesNotMatch(html, /action="\/admin\/gooten\/check\/ask"/, 'a helper cannot ask');
  const owner = await setup({ who: { kind: 'owner', id: null, name: 'Owner' } }).call('GET /admin/gooten/check');
  assert.match(owner.html, /action="\/admin\/gooten\/check\/ask"[\s\S]*<option value="7">Ely<\/option>/);
});

test('page: a product not in the designer has no form; the designer unreachable is said, not hidden', async () => {
  const t = setup({ designerRows: [{ id: '901', gid: '43', active: '0' }] });
  const { html } = await t.call('GET /admin/gooten/check', { query: { show: 'all' } });
  assert.match(html, /1 not in the designer yet/);
  assert.strictEqual((html.match(/name="gid"/g) || []).length, 1);
  const off = await setup({ designerRows: null }).call('GET /admin/gooten/check');
  assert.match(off.html, /could not be read just now/);
  assert.doesNotMatch(off.html, /name="gid"/);
});

test('approve: saved with who and every tick; the page says it, no message sent', async () => {
  const t = setup();
  const r = await t.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'approve', ...all } });
  assert.strictEqual(r.to, '/admin/gooten/check?show=todo&open=43#g-43|ok=Canvas Wraps approved.');
  assert.deepStrictEqual({ ...t.checks.get('43'), checked_at: undefined },
    { gid: 43, status: 'approved', note: '', ticks: C.KEYS, staff_id: 7, by_name: 'Ely', checked_at: undefined });
  assert.deepStrictEqual(t.messages, []);
  const { html } = await t.call('GET /admin/gooten/check', { query: { show: 'approved' } });
  assert.match(html, /1 of 2 approved/);
  assert.match(html, /Approved<\/span> <span class="muted">by Ely, Dec 26/);
});

test('send back: needs a note; the helper’s note reaches the owner as a message from them, once', async () => {
  const t = setup();
  const bad = await t.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'reject' } });
  assert.match(bad.to, /err=Say what is wrong/);
  assert.strictEqual(t.checks.size, 0);
  const body = { gid: '43', decision: 'reject', note: 'The white mug shows black. Ask: one side or both?', tick_works: 'on' };
  const r = await t.call('POST /admin/gooten/check', { body });
  assert.match(r.to, /ok=Canvas Wraps sent back; June has your note as a message\./);
  await t.call('POST /admin/gooten/check', { body });   // a double click
  assert.deepStrictEqual(t.messages, [{ staff: 7, fromOwner: false, body: C.sentBackMessage('Canvas Wraps', body.note) }]);
  assert.strictEqual(t.checks.get('43').status, 'rejected');
  const { html } = await t.call('GET /admin/gooten/check');
  assert.match(html, /The white mug shows black/);
  assert.match(html, /name="tick_works" checked/);
  /* The owner sending one back is recorded, with no message to herself. */
  const o = setup({ who: { kind: 'owner', id: null, name: 'Owner' } });
  await o.call('POST /admin/gooten/check', { body });
  assert.strictEqual(o.checks.get('43').by_name, 'June');
  assert.deepStrictEqual(o.messages, []);
});

test('a decision on a product not in the designer, or a failed save, is refused and said', async () => {
  const t = setup({ designerRows: [{ id: '904', gid: '81', active: '0' }] });
  const r = await t.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'approve', ...all } });
  assert.match(r.to, /err=That product is not in the designer/);
  assert.strictEqual(t.checks.size, 0);
  const f = setup({ failWrite: true });
  assert.match((await f.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'approve', ...all } })).to, /err=That was not saved/);
  /* The designer unreadable: nothing is saved (it cannot be told what was tried). */
  const d = setup({ designerRows: null });
  assert.match((await d.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'approve', ...all } })).to, /err=The designer’s database could not be read just now, so nothing was saved/);
  assert.strictEqual(d.checks.size, 0);
  const { html } = await d.call('GET /admin/gooten/check');
  assert.match(html, /reload in a minute to check this one/);
  assert.ok(!/name="decision"/.test(html), 'no form to press while it cannot be saved');
});

test('sending back a product already on sale says it is still on sale; it is never switched off here', async () => {
  const t = setup();
  const body = { gid: '81', decision: 'reject', note: 'The duvet picture is a pillow.' };
  const r = await t.call('POST /admin/gooten/check', { body });
  assert.match(r.to, /sent back; June has your note as a message\. It is still on sale until June switches it off\./);
  assert.deepStrictEqual(t.messages, [{ staff: 7, fromOwner: false, body: C.sentBackMessage('Duvet Covers', body.note, true) }]);
  assert.match(t.messages[0].body, /It is still on sale: switch it off in the designer admin/);
  const o = setup({ who: { kind: 'owner', id: null, name: 'Owner' } });
  assert.match((await o.call('POST /admin/gooten/check', { body })).to, /It is still on sale: switch it off in the designer admin if it should not sell\./);
});

test('ask: the owner sends the list to a helper with the design back end, and only to one', async () => {
  const t = setup({ who: { kind: 'owner', id: null, name: 'Owner' } });
  const r = await t.call('POST /admin/gooten/check/ask', { body: { staff: '7' } });
  assert.strictEqual(r.to, '/admin/gooten/check|ok=Ely has the list as a message from you.');
  assert.deepStrictEqual(t.messages, [{ staff: 7, fromOwner: true, body: C.askMessage(2) }]);
  assert.match((await t.call('POST /admin/gooten/check/ask', { body: { staff: '8' } })).to, /err=Pick a helper/);
  assert.match((await t.call('POST /admin/gooten/check/ask', { body: { staff: 'x' } })).to, /err=Pick a helper/);
  assert.strictEqual(t.messages.length, 1);
});

test('front picture: only our Cloudinary copies, full size, a download named for the product', () => {
  const f = C.frontPicture(PIC, 'Canvas Wraps', 43);
  assert.deepStrictEqual(f, {
    full: 'https://res.cloudinary.com/dhjtzewsx/image/upload/v1792592979/jtees/gooten/g43-ab12.png',
    preview: 'https://res.cloudinary.com/dhjtzewsx/image/upload/c_fit,w_320,h_320,q_auto,f_auto/v1792592979/jtees/gooten/g43-ab12.png',
    download: 'https://res.cloudinary.com/dhjtzewsx/image/upload/fl_attachment:canvas-wraps-front/v1792592979/jtees/gooten/g43-ab12.png',
  });
  assert.strictEqual(C.frontPicture(PIC.replace('c_limit,w_1600', 'c_limit,w_800/e_sharpen'), 'Canvas Wraps', 43).full, f.full, 'any resize is taken off');
  assert.strictEqual(C.frontPicture('https://res.cloudinary.com/dhjtzewsx/image/upload/jtees/a.png', 'A', 1).full, 'https://res.cloudinary.com/dhjtzewsx/image/upload/jtees/a.png', 'no version: left as it is');
  assert.match(C.frontPicture(PIC, 'Café Mugs & Tumblers (11 oz)', 9).download, /fl_attachment:cafe-mugs-tumblers-11-oz-front\//);
  assert.match(C.frontPicture(PIC, '★★★', 9).download, /fl_attachment:gooten-9-front\//, 'a name with no letters still makes a file name');
  for (const bad of ['', null, 'http://res.cloudinary.com/x/image/upload/v1/a.png', 'https://res.cloudinary.com.evil.test/x/image/upload/a.png',
    'https://evil.test/x/image/upload/a.png', 'https://res.cloudinary.com/x/image/upload/a.png?x=1', 'https://res.cloudinary.com/x/image/upload/a".png',
    'https://res.cloudinary.com/x/image/upload/a b.png', 'https://res.cloudinary.com/x/image/upload/../../a.png', 'https://res.cloudinary.com/x/image/upload//evil.test/a.png',
    'javascript:alert(1)', 'https://res.cloudinary.com/x/video/upload/a.mp4']) assert.strictEqual(C.frontPicture(bad, 'X', 1), null, String(bad));
});

test('the page: each product shows its front picture to download; the Front pictures tab lists them all', async () => {
  const t = setup();
  const { html } = await t.call('GET /admin/gooten/check', { query: { show: 'all' } });
  assert.match(html, /<img src="https:\/\/res\.cloudinary\.com\/dhjtzewsx\/image\/upload\/c_fit,w_320,h_320,q_auto,f_auto\/v1792592979\/jtees\/gooten\/g43-ab12\.png" alt="Front of Canvas Wraps" loading="lazy"/);
  assert.match(html, /href="https:\/\/res\.cloudinary\.com\/dhjtzewsx\/image\/upload\/fl_attachment:canvas-wraps-front\/v1792592979\/jtees\/gooten\/g43-ab12\.png">Download the front picture/);
  assert.match(html, /No front picture on file for it yet/, 'a product with no picture says so');
  assert.match(html, /href="\/admin\/gooten\/check\?show=pictures">Front pictures</);
  const g = (await t.call('GET /admin/gooten/check', { query: { show: 'pictures' } })).html;
  assert.match(g, /to add our logo to/);
  assert.match(g, /<div id="p-43"><b>Canvas Wraps<\/b>[\s\S]*fl_attachment:canvas-wraps-front/);
  assert.match(g, /<div id="p-81"><b>Duvet Covers<\/b>[\s\S]*No front picture on file/);
  assert.ok(!/name="decision"/.test(g), 'the pictures tab has no approve forms');
  /* A picture somewhere else on the row is never linked. */
  const odd = setup({ designerRows: [{ id: '901', gid: '43', active: '0', thumb: 'https://evil.test/a.png' }] });
  const oh = (await odd.call('GET /admin/gooten/check', { query: { show: 'pictures' } })).html;
  assert.ok(!/evil\.test/.test(oh));
  /* The designer unreadable: said, not an empty gallery. */
  const d = setup({ designerRows: null });
  assert.match((await d.call('GET /admin/gooten/check', { query: { show: 'pictures' } })).html, /pictures cannot be listed/);
});
