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
  assert.match(ask, /it gets fixed, and you are told when to check it again/);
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
  helpers = [{ id: 7, name: 'Ely' }], failWrite = false, mayUse = (m, r) => r !== '/admin/gooten/check/ask' || who.kind === 'owner',
  photo = async (gid) => `https://res.cloudinary.com/dhjtzewsx/image/upload/c_limit,w_1600/v1798330000/jtees/gooten-photos/g${gid}-0123456789abcdef.png`,
  keepsWrite = true, failList = false, fixes = [] } = {}) {
  const uploads = [], updates = [], dropped = [], reads = [];
  const routes = {}, checks = new Map(), messages = [], list = [], settled = [], told = [];
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
  const pool = { query: async (sql, params = []) => {
    if (/FROM gooten_checks/.test(sql)) return { rows: [...checks.values()] };
    if (/INSERT INTO gooten_checks/.test(sql)) {
      if (failWrite) throw new Error('pg down');
      const [gid, status, note, ticks, staff, name] = params;
      checks.set(String(gid), { gid, status, note, ticks: JSON.parse(ticks), staff_id: staff, by_name: name, checked_at: new Date('2026-12-26T18:00:00Z') });
      return { rowCount: 1, rows: [] };
    }
    if (/INSERT INTO send_backs/.test(sql)) {
      if (failList) throw new Error('list down');
      list.push({ kind: params[0][0], id: params[1][0], name: params[2][0], note: params[3], staff: params[4], by: params[5] });
      return { rowCount: 1, rows: [] };
    }
    if (/UPDATE send_backs SET status = 'closed'/.test(sql)) { settled.push([params[0], params[1]]); return { rowCount: 1, rows: [] }; }
    if (/SELECT DISTINCT ON \(item_id\) \* FROM send_backs/.test(sql)) return { rows: fixes };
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
  /* The designer in memory: the product list, a card picture UPDATE and its read-back. */
  const designer = designerRows === null ? { ready: () => false } : { ready: () => true,
    query: async (sql) => {
      const up = /^UPDATE lumise_products SET thumbnail_url='([^']*)', updated=NOW\(\) WHERE supplier='gooten' AND supplier_style_id=(\d+) AND id=(\d+);$/.exec(sql);
      if (up) { updates.push(up[1]); if (keepsWrite) for (const r of designerRows) if (String(r.id) === up[3] && String(r.gid) === up[2]) r.thumb = up[1]; return []; }
      const back = /^SELECT thumbnail_url AS thumb FROM lumise_products WHERE id=(\d+);$/.exec(sql);
      if (back) return designerRows.filter((r) => String(r.id) === back[1]).map((r) => ({ thumb: r.thumb }));
      reads.push(sql);
      return designerRows;
    },
    photo: async (gid, bytes, mime) => { uploads.push({ gid, bytes: bytes.length, mime }); return photo(gid, bytes, mime); },
    dropPhoto: async (url) => { dropped.push(url); return true; } };
  C.registerChecks(app, { pool, requireAdmin: () => {}, adminPage: (t, b) => b, pageHeader: (t) => `<h1>${t}</h1>`,
    back: (res, path, key, msg) => res.redirect(`${path}|${key}=${msg}`), esc: (s) => String(s).replace(/</g, '&lt;'),
    mayUse, designer, chosen: pick, actor: () => who, designHelpers: async () => helpers, studioBase: () => 'https://design.example',
    notifyAdd: async (l) => { told.push(...l); return l.length; },
    rawBody: () => (req, res, next) => next() });
  const call = async (key, { body = {}, query = {} } = {}) => {
    const out = {};
    const res = { status(c) { out.status = c; return res; }, set() { return res; }, send(b) { out.html = b; return res; }, redirect(u) { out.to = u; return res; },
      json(b) { out.json = b; return res; } };
    await routes[key]({ body, query, params: {} }, res);
    return out;
  };
  return { call, checks, messages, list, settled, told, uploads, updates, dropped, reads, rows: designerRows };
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

test('send back: needs a note; it goes on the fix list, not to the owner', async () => {
  const t = setup();
  const bad = await t.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'reject' } });
  assert.match(bad.to, /err=Say what is wrong/);
  assert.strictEqual(t.checks.size, 0);
  const body = { gid: '43', decision: 'reject', note: 'The white mug shows black. Ask: one side or both?', tick_works: 'on' };
  const r = await t.call('POST /admin/gooten/check', { body });
  assert.match(r.to, /ok=Canvas Wraps sent back\. It is on the fix list, and you will be told when it is fixed\.$/);
  assert.deepStrictEqual(t.list, [{ kind: 'gooten', id: 43, name: 'Canvas Wraps', note: body.note, staff: 7, by: 'Ely' }]);
  assert.deepStrictEqual([t.messages, t.told], [[], []], 'June is not messaged');
  assert.strictEqual(t.checks.get('43').status, 'rejected');
  const { html } = await t.call('GET /admin/gooten/check');
  assert.match(html, /The white mug shows black/);
  assert.match(html, /name="tick_works" checked/);
  /* The owner's own send-back is fixed too. */
  const o = setup({ who: { kind: 'owner', id: null, name: 'Owner' } });
  await o.call('POST /admin/gooten/check', { body });
  assert.strictEqual(o.checks.get('43').by_name, 'June');
  assert.deepStrictEqual(o.list.map((x) => [x.staff, x.by]), [[null, 'June']]);
});

test('approving closes the fix list entry; a lost list write is said; a fix shows on the card', async () => {
  const t = setup();
  await t.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'approve', ...all } });
  assert.deepStrictEqual(t.settled, [['gooten', 43]]);
  const f = setup({ failList: true });
  assert.match((await f.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'reject', note: 'x' } })).to, /err=.*did not reach the fix list\. Press Send back again/);
  const s = setup({ fixes: [{ item_id: 43, status: 'fixed', outcome: 'The <canvas> is right now', done_at: '2026-12-27T18:00:00Z' }] });
  await s.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'reject', note: 'cut off' } });
  assert.match((await s.call('GET /admin/gooten/check')).html, /Fixed Dec 27, please check it again:<\/b> The &lt;canvas> is right now/);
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
  assert.match(r.to, /told when it is fixed\. It is still on sale until June switches it off\./);
  assert.strictEqual(t.told.length, 1, 'switching off a live product is the owner’s call, so she hears of it');
  assert.match(t.told[0].title, /^Sent back while it is on sale: Duvet Covers/);
  assert.strictEqual(t.told[0].recipient, 'owner');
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

/* Replace the product photo (owner, 2026-12-26: "yes replace product photo"):
   Ely puts our logo on the front picture and it becomes the card picture. */
const { enjson } = require('../tools/lib/db');
const G = require('../tools/lib/gooten-designer');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(30, 3)]);
const NEW = 'https://res.cloudinary.com/dhjtzewsx/image/upload/c_limit,w_1600/v1798330000/jtees/gooten-photos/g43-0123456789abcdef.png';
const withFront = () => [{ id: '901', gid: '43', active: '1', thumb: PIC, stages: enjson({ front: { image: PIC, label: 'Front' } }) },
  { id: '904', gid: '81', active: '0', thumb: null }];

test('photoKind: told by the first bytes, only PNG, JPEG and WebP', () => {
  assert.strictEqual(C.photoKind(PNG), 'png');
  assert.strictEqual(C.photoKind(JPG), 'jpeg');
  assert.strictEqual(C.photoKind(WEBP), 'webp');
  for (const bad of [Buffer.from('GIF89a' + 'x'.repeat(20)), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), Buffer.from('<html><script>x</script></html>'),
    PNG.subarray(0, 10), Buffer.alloc(0), 'not a buffer', null]) assert.strictEqual(C.photoKind(bad), null);
  assert.ok(C.isReplacedPhoto(NEW));
  assert.ok(!C.isReplacedPhoto(PIC), 'an Add’s own picture is not a replaced photo');
  assert.ok(!C.isReplacedPhoto('https://evil.example/jtees/gooten-photos/a.png'));
});

test('an Add keeps a replaced photo: the card picture is only written when it is not one', () => {
  const sql = String(G.upsertSql(43, { name: 'Canvas Wraps', stages: 's', attributes: 'a', variations: 'v' }, { thumb: PIC, description: 'd', author: 1 }));
  assert.match(sql, /thumbnail_url=IF\(thumbnail_url LIKE '%\/jtees\/gooten-photos\/%', thumbnail_url, 'https:\/\/res\.cloudinary\.com\/dhjtzewsx\/image\/upload\/c_limit,w_1600\/v1792592979\/jtees\/gooten\/g43-ab12\.png'\)/);
  assert.strictEqual(G.PHOTO_FOLDER, 'jtees/gooten-photos');
});

test('designerStore.photo: its own name in the photo folder, never over another; the card copy; size refusals named', async () => {
  const calls = [];
  const cloud = (answer) => ({ uploader: { upload: async (src, opts) => { calls.push({ src: src.slice(0, 32), opts }); if (answer instanceof Error) throw answer; return answer; } } });
  const store = (c) => G.designerStore({ cloudinary: c, mysql: async () => [], url: 'mysql://x', cloudReady: true });
  const ok = store(cloud({ secure_url: 'https://res.cloudinary.com/dhjtzewsx/image/upload/v1798330000/jtees/gooten-photos/g43-aa.png' }));
  assert.strictEqual(await ok.photo('43', PNG, 'image/png'), 'https://res.cloudinary.com/dhjtzewsx/image/upload/c_limit,w_1600/v1798330000/jtees/gooten-photos/g43-aa.png');
  assert.match(calls[0].opts.public_id, /^jtees\/gooten-photos\/g43-[0-9a-f]{16}$/);
  assert.strictEqual(calls[0].opts.overwrite, false);
  assert.strictEqual(calls[0].src, 'data:image/png;base64,iVBORw0KGg');
  await ok.photo('43', PNG, 'image/png');
  assert.notStrictEqual(calls[0].opts.public_id, calls[1].opts.public_id, 'two uploads never share a name');
  await assert.rejects(store(cloud(Object.assign(new Error('Maximum image size is 25 Megapixels. Got 30 Megapixels.'), { http_code: 400 }))).photo('43', PNG, 'image/png'), G.PictureTooBig);
  await assert.rejects(store(cloud({ error: { message: 'x' } })).photo('43', PNG, 'image/png'), /no picture address/);
  await assert.rejects(store(cloud({ secure_url: 'https://res.cloudinary.com/dhjtzewsx/image/upload/v1/other/a.png' })).photo('43', PNG, 'image/png'), /no picture address/);
  await assert.rejects(ok.photo('0', PNG, 'image/png'), /bad Gooten product id/);
  await assert.rejects(ok.photo('43/../x', PNG, 'image/png'), /bad Gooten product id/);
  /* Taking an upload back: only one of ours, by its own name. */
  const gone = [];
  const dropper = store({ uploader: { destroy: async (id, o) => { gone.push({ id, o }); return { result: 'ok' }; } } });
  assert.strictEqual(await dropper.dropPhoto(NEW), true);
  assert.deepStrictEqual(gone, [{ id: 'jtees/gooten-photos/g43-0123456789abcdef', o: { resource_type: 'image', invalidate: true } }]);
  for (const bad of [PIC, 'https://res.cloudinary.com/dhjtzewsx/image/upload/v1/jtees/gooten-photos/../gooten/g43-ab12.png',
    'https://res.cloudinary.com/dhjtzewsx/image/upload/v1/jtees/gooten-photos/g43-ab.png', '', null]) assert.strictEqual(await dropper.dropPhoto(bad), false);
  assert.strictEqual(gone.length, 1);
});

test('replace the photo: uploaded, written to the designer, read back; the page shows it and the front picture stays the blank one', async () => {
  const t = setup({ designerRows: withFront() });
  const r = await t.call('POST /admin/gooten/check/photo', { body: PNG, query: { gid: '43', show: 'pictures' } });
  assert.deepStrictEqual(r.json, { ok: true, to: '/admin/gooten/check?show=pictures&open=43&ok=' + encodeURIComponent('Canvas Wraps: product photo replaced. The product page opens on it, and its card shows it.') + '#p-43' });
  assert.deepStrictEqual(t.uploads, [{ gid: '43', bytes: PNG.length, mime: 'image/png' }]);
  assert.strictEqual(t.rows[0].thumb, NEW);
  assert.deepStrictEqual(t.messages, [], 'no chat message for a photo: June asked for messages on send-backs');
  const { html } = await t.call('GET /admin/gooten/check', { query: { show: 'pictures' } });
  assert.match(html, /Product photo replaced/);
  assert.match(html, /c_fit,w_320,h_320,q_auto,f_auto\/v1798330000\/jtees\/gooten-photos\/g43-/);
  assert.match(html, /href="https:\/\/res\.cloudinary\.com\/dhjtzewsx\/image\/upload\/fl_attachment:canvas-wraps-front\/v1792592979\/jtees\/gooten\/g43-ab12\.png"/, 'the download is still the blank front picture');
  assert.match(html, /action="\/admin\/gooten\/check\/photo\/reset"/);
  assert.match(html, /Replace it again/);
  /* A JPEG or WebP is sent as what it is, whatever the browser called it. */
  await t.call('POST /admin/gooten/check/photo', { body: WEBP, query: { gid: '81' } });
  assert.strictEqual(t.uploads[1].mime, 'image/webp');
});

test('replace the photo: refused, and said, for a wrong product, a file that is not a picture, too big, or the designer down', async () => {
  const t = setup({ designerRows: withFront() });
  const no = async (body, query, code, re) => { const r = await t.call('POST /admin/gooten/check/photo', { body, query }); assert.strictEqual(r.status, code); assert.strictEqual(r.json.ok, false); assert.match(r.json.error, re); };
  await no(PNG, { gid: '999' }, 400, /not one of the chosen/);
  await no(PNG, { gid: '43 OR 1=1' }, 400, /not one of the chosen/);
  await no(PNG, {}, 400, /not one of the chosen/);
  await no(Buffer.from('<svg onload="x()"></svg>'.padEnd(40)), { gid: '43' }, 400, /not a PNG, JPEG or WebP/);
  await no({ some: 'json' }, { gid: '43' }, 400, /Pick a PNG/);
  await no(Buffer.concat([PNG, Buffer.alloc(C.PHOTO_MAX)]), { gid: '43' }, 413, /over 10 MB/);
  assert.deepStrictEqual(t.uploads, [], 'nothing reached Cloudinary');
  assert.strictEqual(t.rows[0].thumb, PIC);
  const down = setup({ designerRows: null });
  const d = await down.call('POST /admin/gooten/check/photo', { body: PNG, query: { gid: '43' } });
  assert.strictEqual(d.status, 503);
  assert.match(d.json.error, /could not be reached just now, so the photo was not changed/);
  const missing = setup({ designerRows: [{ id: '904', gid: '81', active: '0', thumb: null }] });
  assert.strictEqual((await missing.call('POST /admin/gooten/check/photo', { body: PNG, query: { gid: '43' } })).status, 409);
  assert.deepStrictEqual(missing.uploads, []);
  const big = setup({ designerRows: withFront(), photo: async () => { throw new G.PictureTooBig('Maximum image size is 25 Megapixels'); } });
  const b = await big.call('POST /admin/gooten/check/photo', { body: PNG, query: { gid: '43' } });
  assert.strictEqual(b.status, 413);
  assert.match(b.json.error, /too big for our picture host/);
  assert.strictEqual(big.rows[0].thumb, PIC);
  const lost = setup({ designerRows: withFront(), keepsWrite: false });
  const l = await lost.call('POST /admin/gooten/check/photo', { body: PNG, query: { gid: '43' } });
  assert.strictEqual(l.status, 502, 'a write the designer did not keep is never reported as saved');
  assert.match(l.json.error, /did not keep it, so it was taken back/);
  assert.deepStrictEqual(lost.dropped, [NEW], 'the upload is taken back');
  assert.deepStrictEqual(t.dropped, []);
  const odd = setup({ designerRows: withFront(), photo: async () => 'https://res.cloudinary.com/dhjtzewsx/image/upload/v1/elsewhere/x.png' });
  assert.strictEqual((await odd.call('POST /admin/gooten/check/photo', { body: PNG, query: { gid: '43' } })).status, 500);
  assert.deepStrictEqual(odd.updates, [], 'an address outside the photo folder is never written');
});

test('the stages are read only where the front picture is used, never on an approval', async () => {
  const t = setup({ designerRows: withFront() });
  await t.call('POST /admin/gooten/check', { body: { gid: '43', decision: 'approve', ...all } });
  assert.doesNotMatch(t.reads.pop(), /stages/);
  await t.call('GET /admin/gooten/check');
  assert.match(t.reads.pop(), /thumbnail_url AS thumb, stages FROM/);
  await t.call('POST /admin/gooten/check/photo', { body: PNG, query: { gid: '43' } });
  assert.match(t.reads.pop(), /, stages FROM/);
});

test('registerChecks refuses to start without the raw body parser the upload needs', () => {
  assert.throws(() => C.registerChecks({ get() {}, post() {} }, { pool: {}, requireAdmin() {}, chosen: pick }), /needs rawBody/);
});

test('use the original picture again: back to the front side’s own picture', async () => {
  const t = setup({ designerRows: withFront() });
  const same = await t.call('POST /admin/gooten/check/photo/reset', { body: { gid: '43', show: 'all' } });
  assert.match(decodeURIComponent(same.to), /ok=Canvas Wraps already shows its original picture\./);
  assert.deepStrictEqual(t.updates, []);
  t.rows[0].thumb = NEW;
  const r = await t.call('POST /admin/gooten/check/photo/reset', { body: { gid: '43', show: 'all' } });
  assert.strictEqual(r.to, '/admin/gooten/check?show=all&open=43&ok=' + encodeURIComponent('Canvas Wraps shows its original picture again.') + '#g-43');
  assert.strictEqual(t.rows[0].thumb, PIC);
  t.rows[1].thumb = NEW.replace('g43', 'g81');
  const none = await t.call('POST /admin/gooten/check/photo/reset', { body: { gid: '81', show: 'bogus"><script>' } });
  assert.match(decodeURIComponent(none.to), /^\/admin\/gooten\/check\?show=todo&open=81&err=Its original picture is not on file/);
  assert.match((await t.call('POST /admin/gooten/check/photo/reset', { body: { gid: '5' } })).to, /err=That is not one of the chosen/);
});

test('permissions: the design back end may replace a photo; other helpers may not', () => {
  const ely = { kind: 'staff', id: 7, perms: { 'designs.manage': 'on' } };
  const other = { kind: 'staff', id: 8, perms: { 'gooten.send': 'on' } };
  for (const r of ['/admin/gooten/check/photo', '/admin/gooten/check/photo/reset']) {
    assert.ok(STAFF.mayUseRoute(ely, 'POST', r));
    assert.ok(!STAFF.mayUseRoute(other, 'POST', r));
  }
});

test('the page script compiles and only sends pictures; server.js gives the route a raw body parser', async () => {
  const { html } = await setup({ designerRows: withFront() }).call('GET /admin/gooten/check', { query: { show: 'pictures' } });
  const js = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  assert.doesNotThrow(() => new Function(js));
  assert.ok(js.includes("/^image\\/(png|jpeg|webp)$/"));
  assert.ok(js.includes("webp:'image/webp'"), 'a file the browser gives no type is told by its name');
  assert.ok(js.includes("headers:{'Content-Type':type}"));
  assert.ok(js.includes(`file.size>${C.PHOTO_MAX}`));
  assert.ok(js.includes("credentials:'same-origin'"));
  assert.match(html, /<form class="jt-photo" data-gid="43" data-show="pictures"/);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /registerChecks\(app, \{\s*pool, requireAdmin, adminPage, pageHeader, esc: escEmail, rawBody: express\.raw,/);
});

test('the real express.raw parser: a picture reaches the route; a lie about the type, a form post or a big file is refused', async () => {
  /* No server is opened: a request stream is pushed through the route's own
     handlers (requireAdmin, the parser, the route), as express would. */
  const express = require('express');
  const { Readable } = require('stream');
  const handlers = {};
  const rows = withFront();
  const uploads = [];
  C.registerChecks({ get() {}, post: (p, ...h) => { handlers[p] = h; } }, { pool: { query: async () => ({ rows: [] }) },
    requireAdmin: (req, res, next) => next(), adminPage: (t, b) => b, pageHeader: (t) => t,
    back: (res, p, k, m) => res.redirect(`${p}?${k}=${encodeURIComponent(m)}`), esc: String, mayUse: () => true, chosen: pick, rawBody: express.raw,
    designer: { ready: () => true,
      query: async (sql) => { const m = /SET thumbnail_url='([^']*)'.*id=(\d+);$/.exec(sql); if (m) { rows.find((r) => r.id === m[2]).thumb = m[1]; return []; }
        const b = /WHERE id=(\d+);$/.exec(sql); if (b) return rows.filter((r) => r.id === b[1]).map((r) => ({ thumb: r.thumb })); return rows; },
      photo: async (gid, bytes, mime) => { uploads.push({ gid, n: bytes.length, mime }); return NEW; } } });
  const send = (type, body) => new Promise((resolve, reject) => {
    const req = Object.assign(Readable.from([body]), { method: 'POST', url: '/admin/gooten/check/photo?gid=43&show=pictures',
      query: { gid: '43', show: 'pictures' }, headers: { 'content-type': type, 'content-length': String(body.length) } });
    const out = { headers: {} };
    const res = { status(c) { out.status = c; return res; }, set(k, v) { out.headers[k.toLowerCase()] = v; return res; },
      json(b) { out.json = b; out.status = out.status || 200; resolve(out); return res; } };
    const chain = handlers['/admin/gooten/check/photo'];
    const run = (i) => (err) => { if (err) return reject(err); const h = chain[i]; if (!h) return resolve(out); try { const r = h(req, res, run(i + 1)); if (r && r.catch) r.catch(reject); } catch (e) { reject(e); } };
    run(0)();
  });
  const r = await send('image/png', PNG);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers['cache-control'], 'no-store');
  assert.strictEqual(r.json.ok, true);
  assert.deepStrictEqual(uploads, [{ gid: '43', n: PNG.length, mime: 'image/png' }]);
  assert.strictEqual(rows[0].thumb, NEW);
  /* A browser saying image/png for an HTML file: told by its bytes. */
  assert.strictEqual((await send('image/png', Buffer.from('<html><body>hello there, not a picture</body></html>'))).status, 400);
  /* A form post is not read by this parser: nothing arrives. */
  assert.match((await send('application/x-www-form-urlencoded', Buffer.from('a=1'))).json.error, /Pick a PNG/);
  const huge = await send('image/jpeg', Buffer.concat([JPG, Buffer.alloc(C.PHOTO_MAX + 2048)]));
  assert.strictEqual(huge.status, 413);
  assert.match(huge.json.error, /over 10 MB/);
  assert.strictEqual(uploads.length, 1);
});
