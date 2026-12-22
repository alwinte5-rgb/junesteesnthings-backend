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

const helper = (perms) => ({ kind: 'staff', id: 9, name: 'Ely', perms });
const ON = helper({ 'designs.manage': 'on' });
const OFF = helper({ 'art.work': 'on', 'jobs.design': 'on' });

const LIBRARY_ROUTES = ['GET /admin/design-library', 'POST /admin/design-library', 'POST /admin/design-library/delete',
  'POST /admin/design-library/restore', 'POST /admin/design-library/live', 'POST /admin/design-library/changes',
  'GET /admin/design-library/master', 'POST /admin/design-library/master'];
const CONTROL_ROUTES = ['GET /admin/studio-controls', 'GET /admin/studio-controls/data', 'POST /admin/studio-controls/data',
  'POST /admin/studio-controls/upload', 'GET /admin/studio-controls/stock', 'POST /admin/studio-controls/stock'];

test('the switch: on or off, in no preset, given one person at a time', () => {
  const def = STAFF.PERMISSIONS['designs.manage'];
  assert.ok(def, 'designs.manage is a permission');
  assert.deepEqual(def.levels, ['off', 'on']);
  assert.match(def.label, /never prices/);
  for (const name of Object.keys(STAFF.PRESETS)) assert.equal(STAFF.presetPerms(name)['designs.manage'].level, 'off', name);
});

test('it opens the Design library and Designer controls, and nothing else', () => {
  for (const k of [...LIBRARY_ROUTES, ...CONTROL_ROUTES]) {
    assert.equal(STAFF.ROUTES[k], 'designs.manage', k);
    const [m, ...p] = k.split(' ');
    assert.ok(STAFF.mayUseRoute(ON, m, p.join(' ')), `${k}: open with the switch on`);
    assert.ok(!STAFF.mayUseRoute(OFF, m, p.join(' ')), `${k}: shut without it`);
  }
  /* Customer jobs and payments are not designs. */
  assert.equal(STAFF.ROUTES['GET /admin/design-requests'], 'owner');
  assert.ok(!STAFF.mayUseRoute(ON, 'GET', '/admin/design-requests'));
  const opened = Object.entries(STAFF.ROUTES).filter(([, need]) => need === 'designs.manage' || (Array.isArray(need) && need.includes('designs.manage'))).map(([k]) => k).sort();
  assert.deepEqual(opened, [...LIBRARY_ROUTES, ...CONTROL_ROUTES].sort());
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

test('Designer controls page: a helper sees no pricing, AI or design requests; the owner sees everything', async () => {
  const h = controls({ manage: true }), r = res();
  await h.routes.get('GET /admin/studio-controls').at(-1)({ query: {} }, r);
  assert.equal(r.code, 200);
  assert.ok(!/tab=pricing|tab=ai|design-requests|lumise-page=printings/.test(r.body), 'no price screens and no owner-login links');
  assert.match(r.body, /tab=products/); assert.match(r.body, /tab=fonts/); assert.match(r.body, /data-owner="0"/);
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
  const reqs = res(); await h.routes.get('GET /admin/design-requests').at(-1)({ query: {} }, reqs);
  assert.equal(reqs.code, 403, 'design requests stay the owner\'s');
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
