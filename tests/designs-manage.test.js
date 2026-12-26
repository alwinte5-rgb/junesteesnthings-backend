'use strict';
/* The design back end for a helper (owner 2026-12-13: "I want Ellie to be able
   to see the full designer back end like I can"; 2026-12-21: a switch on the
   Staff page). designs.manage opens the Design library and Designer controls,
   and design.jtees.net reads /api/designer-managers before it shows the
   owner's tools. Prices stay the owner's. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const STAFF = require('../tools/lib/staff');
const { registerDesignLibrary } = require('../tools/lib/design-library');
const { registerStudioControls } = require('../tools/lib/studio-controls');
const { registerArtworkWorkspace } = require('../tools/lib/artwork-workspace');

const helper = (perms) => ({ kind: 'staff', id: 9, name: 'Ely', perms });
const ON = helper({ 'designs.manage': 'on' });
const OFF = helper({ 'art.work': 'on', 'jobs.design': 'on' });

const LIBRARY_ROUTES = ['GET /admin/design-library', 'POST /admin/design-library', 'POST /admin/design-library/delete',
  'POST /admin/design-library/restore', 'POST /admin/design-library/live', 'POST /admin/design-library/changes',
  'GET /admin/design-library/master', 'POST /admin/design-library/master'];
const CONTROL_ROUTES = ['GET /admin/studio-controls', 'GET /admin/studio-controls/data', 'POST /admin/studio-controls/data',
  'POST /admin/studio-controls/upload', 'GET /admin/studio-controls/stock', 'POST /admin/studio-controls/stock'];
/* The owner's art tools on a job, and every design request (owner,
   2026-12-23: "full access to the design and studio and artwork tools that
   I do"; "Ely can approve too"; requests "but no payments"). */
const ART_ROUTES = ['GET /admin/design-requests', 'POST /admin/quote/:code/art/decide',
  'GET /admin/quote/:code/art/fix/:n', 'GET /admin/quote/:code/art/fix/:n/source', 'POST /admin/quote/:code/art/fix/:n',
  'GET /admin/art-fix/font', 'GET /admin/art-fix.js', 'POST /admin/quote/:code/photo-enhance',
  'POST /admin/quote/:code/art/cut-make', 'POST /admin/quote/:code/proofs/remove',
  /* The Gooten product check (owner, 2026-12-26: Ely approves or sends back). */
  'GET /admin/gooten/check', 'POST /admin/gooten/check', 'POST /admin/gooten/check/photo', 'POST /admin/gooten/check/photo/reset'];
/* Shared with a designer's own permissions: the switch adds itself. */
const SHARED_ROUTES = ['GET /admin/design', 'GET /admin/design/:code', 'GET /admin/design/:code/artwork/:n',
  'GET /admin/design/:code/artwork.zip', 'GET /admin/design/:code/sent-file/:id/:n', 'GET /admin/design/:code/reply-file/:id/:n',
  'POST /admin/design/:code/note', 'POST /admin/quote/:code/art/request'];

test('the switch: on or off, in no preset, given one person at a time', () => {
  const def = STAFF.PERMISSIONS['designs.manage'];
  assert.ok(def, 'designs.manage is a permission');
  assert.deepEqual(def.levels, ['off', 'on']);
  assert.match(def.label, /never prices/);
  for (const name of Object.keys(STAFF.PRESETS)) assert.equal(STAFF.presetPerms(name)['designs.manage'].level, 'off', name);
});

test('it opens the Design library, Designer controls, design requests and the art tools, and nothing else', () => {
  for (const k of [...LIBRARY_ROUTES, ...CONTROL_ROUTES, ...ART_ROUTES]) {
    assert.equal(STAFF.ROUTES[k], 'designs.manage', k);
    const [m, ...p] = k.split(' ');
    assert.ok(STAFF.mayUseRoute(ON, m, p.join(' ')), `${k}: open with the switch on`);
    assert.ok(!STAFF.mayUseRoute(OFF, m, p.join(' ')), `${k}: shut without it`);
  }
  for (const k of SHARED_ROUTES) {
    assert.ok(Array.isArray(STAFF.ROUTES[k]) && STAFF.ROUTES[k].includes('designs.manage'), k);
    const [m, ...p] = k.split(' ');
    assert.ok(STAFF.mayUseRoute(ON, m, p.join(' ')), `${k}: open with the switch on`);
  }
  const opened = Object.entries(STAFF.ROUTES).filter(([, need]) => need === 'designs.manage' || (Array.isArray(need) && need.includes('designs.manage'))).map(([k]) => k).sort();
  assert.deepEqual(opened, [...LIBRARY_ROUTES, ...CONTROL_ROUTES, ...ART_ROUTES, ...SHARED_ROUTES].sort());
  /* Payments, prices, quotes and the production board stay shut. */
  for (const k of ['GET /admin/production/:code', 'GET /admin/quotes', 'GET /admin/leads', 'POST /admin/quote/:code/confirm-payment',
    'GET /admin/exports', 'POST /admin/gooten/prices', 'GET /admin/staff']) {
    const [m, ...p] = k.split(' ');
    assert.ok(!STAFF.mayUseRoute(ON, m, p.join(' ')), `${k}: still shut`);
  }
});

function res() {
  return { code: 200, body: null, status(c) { this.code = c; return this; }, send(b) { this.body = b; return this; },
    json(b) { this.body = b; return this; }, set() { return this; } };
}
function library({ owner = false, manage = false, hashes } = {}) {
  const routes = new Map(), app = { get(p, ...h) { routes.set('GET ' + p, h); }, post(p, ...h) { routes.set('POST ' + p, h); } };
  const sent = [], key = () => {};
  registerDesignLibrary(app, { requireAdmin: () => {}, requireInternalKey: key, rawBody: () => () => {}, isOwner: () => owner,
    mayManageDesigns: () => owner || manage, designsManagerHashes: hashes,
    studioFetch: async (url, o) => { sent.push({ url, o }); return { ok: true, status: 200, json: async () => ({ ok: true, done: ['template-4'], failed: [] }) }; },
    adminPage: (_, b) => b, pageHeader: () => '', esc: String, getCatalog: async () => ({ products: [] }),
    pool: { query: async () => ({ rows: [] }) }, notifyAdd: async () => {}, invalidate: () => {} });
  return { routes, sent, key };
}

test('Design library: a helper with the switch uses the Live switch and delete; without it, refused before the studio', async () => {
  for (const [route, body] of [['POST /admin/design-library/live', { items: '["template-4"]', on: '1' }],
                                ['POST /admin/design-library/delete', { items: '["template-4"]' }]]) {
    const off = library({ manage: false }), r1 = res();
    await off.routes.get(route).at(-1)({ body }, r1);
    assert.equal(r1.code, 403, route); assert.equal(off.sent.length, 0, route);
    assert.match(r1.body.error, /not switched on/);
    const on = library({ manage: true }), r2 = res();
    await on.routes.get(route).at(-1)({ body }, r2);
    assert.equal(r2.code, 200, route); assert.equal(on.sent.length, 1, route);
  }
});

test('Design library page: shut to a helper without the switch', async () => {
  const off = library({ manage: false }), r = res();
  await off.routes.get('GET /admin/design-library').at(-1)({ query: {} }, r);
  assert.equal(r.code, 403); assert.equal(off.sent.length, 0);
});

test('/api/designer-managers: internal key, hashes of the switched-on emails, never the emails', async () => {
  const H = require('node:crypto').createHash('sha256').update('ely@jtees.net').digest('hex');
  const s = library({ hashes: async () => [H] });
  const h = s.routes.get('GET /api/designer-managers');
  assert.equal(h[0], s.key, 'the internal key is checked first');
  const r = res(); await h[1]({}, r);
  assert.deepEqual(r.body, { ok: true, managers: [H] });
  assert.ok(!JSON.stringify(r.body).includes('@'), 'no email leaves the back office');
  for (const bad of [async () => ['ely@jtees.net'], async () => 'yes', async () => [H.toUpperCase()], async () => { throw new Error('db down'); }]) {
    const x = library({ hashes: bad }), rr = res();
    await x.routes.get('GET /api/designer-managers')[1]({}, rr);
    assert.equal(rr.code, 503, 'anything but a clean list of hashes is an error, never a yes');
  }
  const none = library({}), r5 = res();
  await none.routes.get('GET /api/designer-managers')[1]({}, r5);
  assert.equal(r5.code, 503);
});

test('the server lists active, unarchived helpers who signed the agreement, with the switch on', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('async function designsManagerHashes(');
  assert.ok(at > -1);
  const fn = src.slice(at, at + 900);
  assert.match(fn, /WHERE s\.active AND s\.archived_at IS NULL AND s\.email IS NOT NULL/);
  assert.match(fn, /staff_agreements a WHERE a\.staff_id = s\.id AND a\.version = \$1\)/);
  assert.match(fn, /STAFF\.levelOf\(\{ kind: 'staff', perms: s\.perms \}, 'designs\.manage'\) === 'on'/);
  assert.match(fn, /createHash\('sha256'\)\.update\(String\(s\.email\)\.trim\(\)\.toLowerCase\(\)\)/);
  assert.match(src, /function mayManageDesigns\(\) \{\s*return actorLevel\('designs\.manage'\) === 'on';/);
  assert.match(src, /registerStudioControls\(app,\{requireAdmin,isOwner,mayManageDesigns,/);
  assert.match(src, /requireAdmin, isOwner, mayManageDesigns, designsManagerHashes, adminPage,/);
});

function controls({ owner = false, manage = false } = {}) {
  const routes = new Map(), app = { get(p, ...h) { routes.set('GET ' + p, h); }, post(p, ...h) { routes.set('POST ' + p, h); } };
  const sent = [];
  registerStudioControls(app, { requireAdmin: () => {}, isOwner: () => owner, mayManageDesigns: () => owner || manage,
    adminPage: (_, b) => b, pageHeader: () => '', esc: String, rawBody: () => () => {}, invalidate: () => {},
    pool: { query: async () => ({ rows: [] }) },
    studioFetch: async (url, o) => { sent.push({ url, o }); return { ok: true, status: 200, json: async () => ({ ok: true, data: {} }) }; } });
  return { routes, sent };
}

test('Designer controls page: a helper sees no pricing or AI; the owner sees everything', async () => {
  const h = controls({ manage: true }), r = res();
  await h.routes.get('GET /admin/studio-controls').at(-1)({ query: {} }, r);
  assert.equal(r.code, 200);
  assert.ok(!/tab=pricing|tab=ai|lumise-page=printings/.test(r.body), 'no price screens and no owner-login links');
  assert.match(r.body, /tab=products/); assert.match(r.body, /tab=fonts/); assert.match(r.body, /data-owner="0"/);
  assert.match(r.body, /href="\/admin\/design-requests"/, 'design requests are theirs too');
  const o = controls({ owner: true }), r2 = res();
  await o.routes.get('GET /admin/studio-controls').at(-1)({ query: {} }, r2);
  assert.match(r2.body, /tab=pricing/); assert.match(r2.body, /tab=ai/); assert.match(r2.body, /design-requests/); assert.match(r2.body, /data-owner="1"/);
  const n = controls({}), r3 = res();
  await n.routes.get('GET /admin/studio-controls').at(-1)({ query: {} }, r3);
  assert.equal(r3.code, 403);
});

test('Designer controls: prices stay the owner\'s, the rest is the helper\'s', async () => {
  const h = controls({ manage: true });
  const post = h.routes.get('POST /admin/studio-controls/data').at(-1), get = h.routes.get('GET /admin/studio-controls/data').at(-1);
  for (const action of ['product-save', 'method-save', 'ai-save']) {
    const r = res(); await post({ body: { action, id: 12 } }, r);
    assert.equal(r.code, 403, action); assert.match(r.body.error, /stay with the owner/);
  }
  for (const view of ['methods', 'method', 'ai']) {
    const r = res(); await get({ query: { view, id: '3' } }, r); assert.equal(r.code, 403, view);
  }
  assert.equal(h.sent.length, 0, 'nothing price-related reached the designer');
  for (const body of [{ action: 'printarea-save', id: 12 }, { action: 'font-save', id: 4 }, { action: 'category-save', id: 5 }, { action: 'organize-clipart' }]) {
    const r = res(); await post({ body }, r); assert.equal(r.code, 200, body.action);
  }
  for (const view of ['products', 'product', 'fonts', 'categories']) {
    const r = res(); await get({ query: view === 'product' ? { view, id: '12' } : { view } }, r); assert.equal(r.code, 200, view);
  }
  const up = res(); await h.routes.get('POST /admin/studio-controls/upload').at(-1)({ query: { type: 'clipart', id: '0', name: 'Star' }, body: Buffer.from('0123456789abcdef') }, up);
  assert.equal(up.code, 200, 'uploads are the helper\'s');
  /* The owner still saves prices. */
  const o = controls({ owner: true }), r = res();
  await o.routes.get('POST /admin/studio-controls/data').at(-1)({ body: { action: 'method-save', id: 3 } }, r);
  assert.equal(r.code, 200); assert.equal(o.sent.length, 1);
});

test('the page script shows a helper no product-details or price form', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'js', 'studio-controls.js'), 'utf8');
  assert.match(js, /owner=root\.getAttribute\('data-owner'\)!=='0'/);
  const prod = js.slice(js.indexOf('async function product('), js.indexOf('async function pricing('));
  const gate = prod.indexOf("if(!owner)para(box(root,d.name)");
  assert.ok(gate > -1 && gate < prod.indexOf("api('methods')") && gate < prod.indexOf("action:'product-save'"), 'the details form and its methods read sit behind the owner check');
  assert.ok(prod.indexOf("action:'printarea-save'") > prod.indexOf("status('Product saved and verified.');});});}"), 'print areas are outside it');
});

function requests({ owner = false, manage = false } = {}) {
  const routes = new Map(), app = { get(p, ...h) { routes.set('GET ' + p, h); }, post(p, ...h) { routes.set('POST ' + p, h); } };
  const sql = [];
  const job = { code: 'JT1234', name: 'Dana Smith', notes: '', change_request: null, accepted_at: new Date(), paid_amount: 180.5,
    proof_sent_at: null, proof_ok_at: null, needed_by: null, uploads: 3, art_status: null, designer: null };
  const lead = { id: 77, name: 'Robin Lee', description: 'Our logo for 40 shirts, call 773-555-0142 or robin@example.com', photo_url: 'https://res.cloudinary.com/demo/image/upload/v1/logo.png' };
  const bad = { id: 78, name: 'Sam', description: 'x', photo_url: 'javascript:alert(1)' };
  registerStudioControls(app, { requireAdmin: () => {}, isOwner: () => owner, mayManageDesigns: () => owner || manage,
    adminPage: (_, b) => b, pageHeader: (t, sub) => `<h1>${t}</h1><p>${sub}</p>`, esc: (x) => String(x).replace(/[&<>"']/g, ''),
    rawBody: () => () => {}, invalidate: () => {},
    pool: { query: async (q) => { sql.push(q); return { rows: /FROM submissions/.test(q) ? [lead, bad] : [job] }; } },
    studioFetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) });
  return { route: routes.get('GET /admin/design-requests').at(-1), sql };
}

test('Design requests: a helper with the switch sees every request and every upload, with no payments', async () => {
  const h = requests({ manage: true }), r = res();
  await h.route({ query: {} }, r);
  assert.equal(r.code, 200);
  assert.match(r.body, /href="\/admin\/design\/JT1234"/, 'the job opens on the design page, which has no money on it');
  assert.ok(!/\/admin\/production\//.test(r.body), 'never the production board');
  assert.ok(!/\/admin\/leads/.test(r.body), 'never the leads board');
  assert.ok(!/180|\$/.test(r.body), 'no payment amount');
  assert.match(r.body, /href="\/admin\/design\/JT1234#photos">3 customer files<\/a>/);
  assert.match(r.body, /<b>Robin<\/b> · not quoted yet · <a href="https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/v1\/logo\.png"/);
  assert.ok(!/javascript:/.test(r.body), 'only our own Cloudinary pictures are linked');
  assert.ok(!/Smith|Lee/.test(r.body), 'first names only');
  assert.match(r.body, /Our logo for 40 shirts, call \[phone\] or \[email\]/, 'no phone or email typed into a request');
  assert.ok(!/555|example\.com/.test(r.body));
  /* Every job a customer sent files for is listed, and every recent lead with a picture. */
  assert.match(h.sql[0], /jsonb_array_length\(q\.customer_photos\)>0/);
  assert.match(h.sql[1], /s\.photo_url LIKE 'https:\/\/res\.cloudinary\.com\/%' AND s\.created_at > NOW\(\) - interval '60 days'/);
  assert.match(h.sql[1], /NOT EXISTS \(SELECT 1 FROM quotes q WHERE q\.from_submission_id=s\.id\)/);
});

test('Design requests: the owner keeps the production and leads links; no switch, no page', async () => {
  const o = requests({ owner: true }), r = res();
  await o.route({ query: {} }, r);
  assert.match(r.body, /href="\/admin\/production\/JT1234"/);
  assert.match(r.body, /\/admin\/leads\?status=all/);
  assert.match(r.body, /Dana Smith/);
  assert.match(r.body, /773-555-0142 or robin@example\.com/, 'the owner sees what the customer wrote');
  const n = requests({}), r2 = res();
  await n.route({ query: {} }, r2);
  assert.equal(r2.code, 403); assert.equal(n.sql.length, 0, 'refused before the database');
});

function workspace({ owner = false, manage = false, work = false } = {}) {
  const routes = new Map(), app = { get(p, ...h) { routes.set('GET ' + p, h); }, post(p, ...h) { routes.set('POST ' + p, h); } };
  const sent = [];
  registerArtworkWorkspace(app, { requireAdmin: () => {}, isOwner: () => owner, mayManageDesigns: () => owner || manage,
    actorLevel: (k) => (k === 'art.work' && work ? 'on' : 'off'), adminPage: (_, b) => b, pageHeader: () => '', esc: String,
    rawBody: () => () => {}, invalidate: () => {},
    studioFetch: async (url) => { sent.push(url); return { ok: true, status: 200, json: async () => ({ ok: true, item: { id: 4, kind: 'template' } }) }; } });
  return { routes, sent };
}

test('Artwork workspace: the switch gives the owner\'s view, live artwork and not drafts', async () => {
  const h = workspace({ manage: true }), r = res();
  await h.routes.get('GET /admin/artwork').at(-1)({ query: {} }, r);
  assert.match(r.body, /data-owner="1"/); assert.match(r.body, /Approve submissions/); assert.match(r.body, /Owner view/);
  assert.match(r.body, /href="https:\/\/design\.jtees\.net\/jt-cutsheet\.php"/, 'the cut sheet maker, which follows the switch on the designer too');
  const s = res(); await h.routes.get('GET /admin/artwork/source').at(-1)({ query: { kind: 'template', id: '4' } }, s);
  assert.ok(!/draft=1/.test(h.sent[0]), 'the live design, as the owner opens it');
  /* A designer without the switch still works on drafts. */
  const d = workspace({ work: true }), r2 = res();
  await d.routes.get('GET /admin/artwork').at(-1)({ query: {} }, r2);
  assert.match(r2.body, /data-owner="0"/); assert.ok(!/Approve submissions|jt-cutsheet/.test(r2.body));
  const s2 = res(); await d.routes.get('GET /admin/artwork/source').at(-1)({ query: { kind: 'template', id: '4' } }, s2);
  assert.match(d.sent[0], /draft=1/);
  const n = workspace({}), r3 = res();
  await n.routes.get('GET /admin/artwork').at(-1)({ query: {} }, r3);
  assert.equal(r3.code, 403);
});

test('the server: the switch reaches every job and the owner\'s art tools, a designer\'s own rights unchanged', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const jobFor = src.slice(src.indexOf('async function designJobFor('), src.indexOf('function firstNameOf('));
  assert.match(jobFor, /const me = actor && actor\.kind === 'staff' && STAFF\.levelOf\(actor, 'designs\.manage'\) !== 'on' \? actor\.id : null;/);
  const board = src.slice(src.indexOf("app.get('/admin/design', requireAdmin"), src.indexOf('const SCHEDULED_JOB_SQL'));
  assert.match(board, /const me = actor\.kind === 'staff' && !mayManageDesigns\(\) \? actor\.id : null;/);
  const card = src.slice(src.indexOf('async function jobArtCard('), src.indexOf('const artBack ='));
  assert.match(card, /const owner = mayManageDesigns\(\);\n\s+const canRequest = actorLevel\('art\.request'\) === 'on' \|\| owner;/);
  assert.match(card, /const mine = canWork && a && !held && \(isOwner\(\) \|\| a\.assigned_to == null \|\| a\.assigned_to === me\);/,
    'uploading final art follows the server rule: only the owner reaches another designer\'s job');
  const proofs = src.slice(src.indexOf('async function jobProofsCard('), src.indexOf('async function jobProofsCard(') + 600);
  assert.match(proofs, /const owner = mayManageDesigns\(\);/);
  assert.match(src, /app\.post\('\/admin\/quote\/:code\/proofs\/remove', requireAdmin, async \(req, res\) => \{\n\s+if \(!mayManageDesigns\(\)\) return res\.sendStatus\(403\);/);
  assert.match(src, /function kitEnhanceList\([^]{0,200}const owner = mayManageDesigns\(\);/);
  assert.match(src, /registerArtworkWorkspace\(app,\{requireAdmin,isOwner,mayManageDesigns,/);
  assert.match(src, /registerArtFix\(app, \{\n\s+requireAdmin, isOwner, mayManageDesigns,/);
  const fix = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'art-fix.js'), 'utf8');
  assert.match(fix, /const ownerOnly = \(req, res\) => \{\n\s+if \(typeof d\.mayManageDesigns === 'function' \? d\.mayManageDesigns\(\) : isOwner\(\)\) return true;/);
  /* The sidebar offers the studio pages a helper may open, never the price ones. */
  for (const k of ['studio-products', 'studio-fonts', 'studio-collections', 'studio-uploads']) {
    assert.match(src, new RegExp(`\\{ key: '${k}', [^\\n]*icon: 'edit' \\},`), k);
  }
  for (const k of ['studio-pricing', 'studio-ai']) assert.match(src, new RegExp(`\\{ key: '${k}', [^\\n]*ownerOnly: true \\},`), k);
});
