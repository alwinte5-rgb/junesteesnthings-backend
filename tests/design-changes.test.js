'use strict';
/* "Request changes" reaches the designer, and the library's buttons answer in place (2026-11-23). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const CHANGES = require('../tools/lib/design-changes');
const { registerDesignLibrary } = require('../tools/lib/design-library');

const ELI = { id: 4, name: 'Eli Reyes', email: 'eli@example.test' };
const ANA = { id: 5, name: 'Ana Cruz', email: 'Ana@example.test' };
function deps(designers, over = {}) {
  const sql = [], mail = []; let rang = 0;
  const client = { query: async (q, p) => { sql.push({ q: q.replace(/\s+/g, ' ').trim(), p }); if (over.fail && q.includes('INSERT')) throw Error('db'); return { rows: [], rowCount: 0 }; }, release() {} };
  return { sql, mail, rang: () => rang, d: { pool: { ...client, connect: async () => client }, designersOnRoster: async () => designers, isValidEmail: (e) => /@/.test(e || ''),
    esc: (s) => String(s).replace(/</g, '&lt;'), notifyNow: () => { rang++; }, pinEmail: async (...a) => { if (over.mailFail) throw Error('mail'); mail.push(a); } } };
}
const REQ = { kind: 'template', id: 7, name: 'Trees', note: 'Make it <b>bigger</b>', submittedBy: '' };

test('the submitting designer gets it; unknown submitters go to every designer', () => {
  assert.deepEqual(CHANGES.designersFor([ELI, ANA], 'ana@EXAMPLE.test'), [ANA]);
  assert.deepEqual(CHANGES.designersFor([ELI, ANA], 'gone@example.test'), [ELI, ANA]);
  assert.deepEqual(CHANGES.designersFor([ELI, ANA], ''), [ELI, ANA]);
});
test('a task, a bell and an email with the note, replacing an older open request', async () => {
  const t = deps([ELI]);
  const r = await CHANGES.requestChanges(t.d, REQ);
  assert.deepEqual(r, { told: 1, emailed: 1, names: ['Eli'] });
  const at = (s) => t.sql.findIndex((x) => x.q.includes(s));
  assert.ok(at('UPDATE staff_tasks SET done_at') > at('BEGIN') && at('INSERT INTO staff_tasks') > at('UPDATE staff_tasks') && at('COMMIT') > at('INSERT INTO staff_tasks'));
  const ins = t.sql[at('INSERT INTO staff_tasks')];
  assert.equal(ins.p[1], 4); assert.equal(ins.p[2], REQ.note);
  assert.equal(JSON.parse(ins.p[4]).resources[0].url, '/admin/artwork?item=template-7');
  assert.equal(t.rang(), 1);
  assert.match(t.mail[0][3], /&lt;b>bigger/, 'the note is escaped in the email');
});
test('a lost email still leaves the task; a lost task is reported', async () => {
  const t = deps([ELI], { mailFail: true });
  assert.deepEqual(await CHANGES.requestChanges(t.d, REQ), { told: 1, emailed: 0, names: ['Eli'] });
  const f = deps([ELI], { fail: true });
  await assert.rejects(CHANGES.requestChanges(f.d, REQ));
  assert.ok(f.sql.some((x) => x.q === 'ROLLBACK')); assert.equal(f.mail.length, 0);
  assert.equal((await CHANGES.requestChanges(deps([]).d, REQ)).told, 0);
});

function lib({ owner = true, actor, failList = false, designers = [ELI], answer, over } = {}) {
  const routes = new Map(), app = { get(p, ...h) { routes.set('GET ' + p, h); }, post(p, ...h) { routes.set('POST ' + p, h); } };
  const t = deps(designers, over), sent = [], admin = () => {}; let changed = 0;
  const list = [];
  const pool = { query: async (q, p) => { if (/send_backs/.test(q)) { if (failList) throw Error('list'); list.push({ q, p }); } return { rows: [], rowCount: 0 }; }, connect: t.d.pool.connect };
  registerDesignLibrary(app, { ...(actor ? { actor: () => actor, mayManageDesigns: () => true } : {}), requireAdmin: admin, requireInternalKey: () => {}, rawBody: () => () => {}, isOwner: () => owner, adminPage: (_, b) => b, pageHeader: () => '', esc: String,
    getCatalog: async () => ({ products: [] }), notifyAdd: async () => 0, sendEmail: async () => {}, NOTIFY_EMAIL: '', pool, invalidate: () => { changed++; },
    designChanges: t.d, studioFetch: async (url, init) => { sent.push(Object.fromEntries(new URLSearchParams((init || {}).body || ''))); const a = answer ? answer(sent[sent.length - 1]) : { ok: true, item: { kind: 'template', id: 7, name: 'Trees', status: 'changes', settings: {} } }; return { ok: !!a.ok, status: a.ok ? 200 : 400, json: async () => a }; } });
  const call = async (path, body, accept = 'application/json') => { const r = { code: 200, set() { return r; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; }, send(b) { r.body = b; return r; }, redirect(c, u) { r.code = c; r.to = u; } }; const h = routes.get('POST ' + path); assert.equal(h[0], admin); await h[1]({ body, headers: { accept } }, r); return r; };
  return { call, sent, t, routes, list, changed: () => changed };
}
const FORM = { kind: 'template', id: '7', action: 'changes', name: 'Trees', note: 'Bigger' };

test('Request changes says who was told, and needs a note', async () => {
  const s = lib();
  assert.match((await s.call('/admin/design-library', { ...FORM, note: ' ' })).body.error, /Review note/);
  assert.equal(s.sent.length, 0);
  const r = await s.call('/admin/design-library', FORM);
  assert.equal(r.code, 200); assert.match(r.body.message, /Sent to Eli/); assert.equal(r.body.status, 'changes');
  assert.match((await lib({ designers: [] }).call('/admin/design-library', FORM)).body.message, /no one was told/);
  const lost = await lib({ over: { fail: true } }).call('/admin/design-library', FORM);
  assert.equal(lost.body.ok, true); assert.equal(lost.body.warn, true); assert.match(lost.body.message, /could not be told/);
});
test('sent back by a helper: the fix list, never the designers; June’s own request takes it over', async () => {
  const ely = { kind: 'staff', id: 4, name: 'Eli Reyes' };
  const s = lib({ actor: ely });
  const r = await s.call('/admin/design-library', FORM);
  assert.match(r.body.message, /on the fix list/); assert.equal(r.body.warn, false);
  assert.equal(s.t.mail.length, 0); assert.ok(!s.t.sql.some((x) => /INSERT INTO staff_tasks/.test(x.q)));
  const ins = s.list.filter((x) => /INSERT INTO send_backs/.test(x.q));
  assert.deepEqual(ins.map((x) => x.p), [[['template'], [7], ['Trees'], 'Bigger', 4, 'Eli Reyes']]);
  const m = lib({ actor: ely });
  const many = await m.call('/admin/design-library/changes', { items: '["template-7","template-8"]', note: 'Fix' });
  assert.match(many.body.message, /^Sent back 2 designs, now on the fix list/); assert.equal(m.t.mail.length, 0);
  assert.deepEqual(m.list.find((x) => /INSERT/.test(x.q)).p[1], [7, 8]);
  const lost = await lib({ actor: ely, failList: true }).call('/admin/design-library', FORM);
  assert.equal(lost.body.warn, true); assert.match(lost.body.message, /did not reach the fix list/);
  const june = lib({ actor: { kind: 'owner' } });
  assert.match((await june.call('/admin/design-library', FORM)).body.message, /Sent to Eli/);
  assert.ok(june.list.some((x) => /UPDATE send_backs SET status = 'closed'/.test(x.q)));
  assert.ok(!june.list.some((x) => /INSERT/.test(x.q)));
});
test('a plain form post still gets a page, and a studio refusal tells nobody', async () => {
  assert.equal((await lib().call('/admin/design-library', FORM, 'text/html')).code, 303);
  const s = lib({ answer: () => ({ ok: false, error: 'No.' }) });
  const r = await s.call('/admin/design-library', FORM);
  assert.equal(r.code, 400); assert.equal(r.body.error, 'No.'); assert.equal(s.t.mail.length, 0);
});
test('delete and restore: owner only, bounded, exact names, one answer per item', async () => {
  for (const p of ['/admin/design-library/delete', '/admin/design-library/restore']) {
    const no = lib({ owner: false }); assert.equal((await no.call(p, { items: '["template-7"]' })).code, 403); assert.equal(no.sent.length, 0);
    for (const items of ['', '[]', '{}', '["products-7"]', '["template-7; DROP"]', '["../template-7"]', JSON.stringify(Array(101).fill('template-7')), '[7]']) {
      const s = lib(); assert.equal((await s.call(p, { items })).code, 400, p + items); assert.equal(s.sent.length, 0);
    }
  }
  const s = lib({ answer: () => ({ ok: true, done: [{ kind: 'template', id: 7 }], failed: [{ item: 'clipart-8', error: 'Gone.' }] }) });
  const r = await s.call('/admin/design-library/delete', { items: '["template-7","clipart-8"]' });
  assert.deepEqual(r.body, { ok: true, done: ['template-7'], failed: [{ item: 'clipart-8', error: 'Gone.' }] });
  assert.deepEqual(s.sent[0], { action: 'delete', items: '["template-7","clipart-8"]' }); assert.equal(s.changed(), 1);
  assert.equal((await lib({ answer: () => { throw Error('offline'); } }).call('/admin/design-library/delete', { items: '["template-7"]' })).code, 503);
  const STAFF = require('../tools/lib/staff');
  for (const p of ['delete', 'restore']) assert.equal(STAFF.mayUseRoute({ kind: 'staff', id: 4, perms: { 'art.work': 'on' } }, 'POST', '/admin/design-library/' + p), false);
});
test('a proof too big for the file storage is sent smaller; the rest are untouched', async () => {
  const vm = require('node:vm');
  const run = async (w, h, size, type, sizes) => {
    const drawn = [];
    const ctx = { URL: { createObjectURL: () => 'u', revokeObjectURL() {} }, Promise, Math, Image: class { set src(v) { this.naturalWidth = w; this.naturalHeight = h; setImmediate(() => this.onload()); } },
      document: { createElement: () => ({ getContext: () => ({ drawImage() {} }), toBlob(cb, t) { drawn.push([this.width, this.height, t]); cb({ size: sizes[drawn.length - 1] }); } }) } };
    const fn = vm.runInNewContext('(' + require('../tools/lib/job-proofs').FIT_FN + ')', ctx);
    const file = { type, size }; const out = await fn(file); return { same: out === file, drawn };
  };
  assert.equal((await run(3000, 3000, 2e6, 'image/png', [])).same, true);
  assert.equal((await run(9000, 9000, 2e6, 'application/pdf', [])).same, true);
  assert.deepEqual((await run(9000, 6000, 2e6, 'image/jpeg', [3e6])).drawn, [[4000, 2667, 'image/jpeg']]);
  const png = await run(6000, 6000, 18e6, 'image/png', [14e6, 8e6]);
  assert.deepEqual(png.drawn, [[4000, 4000, 'image/png'], [3000, 3000, 'image/png']]);
});
test('designs gone from the library leave no open task or alert, and an empty list closes nothing', async () => {
  const seen = []; const db = { query: async (q, p) => { seen.push({ q, p }); return { rowCount: 1 }; } };
  assert.equal(await CHANGES.pruneGone(db, []), 0);
  assert.equal(await CHANGES.pruneGone(db, null), 0);
  assert.equal(seen.length, 0);
  assert.equal(await CHANGES.pruneGone(db, [{ kind: 'clipart', id: 3 }, { kind: 'template', id: 'x' }]), 2);
  const own = seen.filter((x) => x.p);
  assert.deepEqual(own[0].p, [['library-changes-clipart-3']]);
  assert.deepEqual(own[1].p, [['clipart-3']]);
});

/* Many designs at once (owner 2026-12-13: "can I mass flag them", "one task for all"). */
const MANY = { note: 'The fake person <b>stand-in</b> goes', items: [
  { kind: 'template', id: 9, name: 'Sign 03', submittedBy: '' }, { kind: 'template', id: 7, name: 'Sign 04', submittedBy: '' },
  { kind: 'clipart', id: 3, name: 'Star', submittedBy: 'ana@example.test' }] };
test('many designs: one task and one email for each designer, listing theirs', async () => {
  const t = deps([ELI, ANA]);
  const r = await CHANGES.requestChangesMany(t.d, MANY);
  assert.deepEqual(r, { told: 2, emailed: 2, names: ['Eli', 'Ana'] });
  const ins = t.sql.filter((x) => x.q.startsWith('INSERT INTO staff_tasks'));
  assert.equal(ins.length, 2, 'one task each, not one a design');
  const eli = ins.find((x) => x.p[1] === 4), ana = ins.find((x) => x.p[1] === 5);
  assert.equal(eli.p[0], 'June asked for changes on 2 designs');
  assert.deepEqual(JSON.parse(eli.p[4]).request_refs, ['library-changes-template-9', 'library-changes-template-7']);
  assert.deepEqual(JSON.parse(eli.p[4]).resources.map((x) => x.url), ['/admin/artwork?item=template-9', '/admin/artwork?item=template-7']);
  assert.match(eli.p[2], /^The fake person <b>stand-in<\/b> goes\n\nThe designs \(2\):\n- Sign 03\n- Sign 04$/);
  assert.equal(ana.p[0], 'June asked for changes on 3 designs', 'the clipart goes to its submitter only; the rest, with no known submitter, to every designer (as for one design)');
  assert.deepEqual(JSON.parse(ana.p[4]).request_refs, ['library-changes-template-9', 'library-changes-template-7', 'library-changes-clipart-3']);
  assert.ok(!JSON.parse(eli.p[4]).request_ref, 'no single ref: a design moving on alone does not close it');
  const locks = t.sql.filter((x) => x.q.includes('pg_advisory_xact_lock')).map((x) => x.p[0]);
  assert.deepEqual(locks, [...locks].sort(), 'locks taken in one order');
  const at = (s) => t.sql.findIndex((x) => x.q.includes(s));
  assert.ok(at("brief->>'request_ref' = ANY") > at('BEGIN') && at('INSERT INTO staff_tasks') > at("brief->>'request_ref' = ANY") && at('COMMIT') > at('INSERT INTO staff_tasks'),
    'an older open request on any of them is answered, inside the same transaction');
  assert.equal(t.rang(), 1);
  assert.equal(t.mail.length, 2); assert.match(t.mail[0][3], /&lt;b>stand-in/); assert.match(t.mail[0][3], /Sign 03<br>&bull; Sign 04/);
  assert.equal(t.mail[0][4], '/admin/artwork');
  const one = deps([ELI]); await CHANGES.requestChangesMany(one.d, { note: 'n', items: [MANY.items[2]] });
  assert.equal(one.sql.find((x) => x.q.startsWith('INSERT')).p[0], 'June asked for changes: Star', 'one design reads as one');
  assert.equal(one.mail[0][4], '/admin/artwork?item=clipart-3', 'and links straight to it');
  const big = deps([ELI]);
  await CHANGES.requestChangesMany(big.d, { note: 'n'.repeat(2000), items: Array.from({ length: 100 }, (_, i) => ({ kind: 'template', id: i + 1, name: 'x'.repeat(119) + i })) });
  const desc = big.sql.find((x) => x.q.startsWith('INSERT')).p[2];
  assert.equal((desc.match(/^- /gm) || []).length, 100, 'a long note and 100 long names: every design is still named');
  assert.equal((await CHANGES.requestChangesMany(deps([]).d, MANY)).told, 0);
  const f = deps([ELI], { fail: true });
  await assert.rejects(CHANGES.requestChangesMany(f.d, MANY)); assert.ok(f.sql.some((x) => x.q === 'ROLLBACK')); assert.equal(f.mail.length, 0);
});
test('a task for many closes when every design has moved on, not before', async () => {
  const task = { id: 11, refs: ['library-changes-template-9', 'library-changes-template-7'], settled: [] };
  const run = async (fn) => {
    const seen = [];
    const db = { query: async (q, p) => { seen.push({ q: q.replace(/\s+/g, ' ').trim(), p }); return /^\s*SELECT id, brief/.test(q) ? { rows: [task] } : { rows: [], rowCount: 0 }; } };
    await fn(db); return seen;
  };
  let seen = await run((db) => CHANGES.closeTasks(db, ['library-changes-template-9']));
  let add = seen.find((x) => x.q.startsWith("UPDATE staff_tasks SET brief = jsonb_set"));
  assert.deepEqual(add.p, [11, '["library-changes-template-9"]'], 'the design that moved on is noted on the task');
  assert.ok(seen.some((x) => /done_note, 'Closed: every design moved on'/.test(x.q) && /NOT \(COALESCE\(brief->'settled', '\[\]'::jsonb\) \? r\)/.test(x.q)),
    'closed only when no design of it is left unsettled');
  task.settled = ['library-changes-template-9'];
  seen = await run((db) => CHANGES.closeTasks(db, ['library-changes-template-9']));
  assert.ok(!seen.some((x) => x.q.startsWith("UPDATE staff_tasks SET brief")), 'one already noted is not noted twice');
  seen = await run((db) => CHANGES.pruneGone(db, [{ kind: 'template', id: 9 }]));
  add = seen.find((x) => x.q.startsWith("UPDATE staff_tasks SET brief = jsonb_set"));
  assert.deepEqual(add.p, [11, '["library-changes-template-7"]'], 'a design gone from the library has moved on too');
});
const MANYFORM = { items: '["template-9","template-7"]', note: 'The fake person goes' };
test('Request changes on many: owner (or designs.manage) only, bounded, a note, one task for the lot', async () => {
  const P = '/admin/design-library/changes';
  const no = lib({ owner: false }); assert.equal((await no.call(P, MANYFORM)).code, 403); assert.equal(no.sent.length, 0);
  for (const body of [{ ...MANYFORM, note: ' ' }, { ...MANYFORM, note: 'x'.repeat(2001) }, { ...MANYFORM, items: '[]' }, { ...MANYFORM, items: '["products-7"]' },
    { ...MANYFORM, items: '["template-7","template-7"]' }, { ...MANYFORM, items: JSON.stringify(Array.from({ length: 101 }, (_, i) => 'template-' + (i + 1))) },
    { ...MANYFORM, items: 'nope' }, { ...MANYFORM, kind: 'template' }]) {
    const s = lib(); assert.equal((await s.call(P, body)).code, 400, JSON.stringify(body).slice(0, 80)); assert.equal(s.sent.length, 0);
  }
  const s = lib({ answer: (b) => ({ ok: true, item: { kind: b.kind, id: Number(b.id), name: 'Sign ' + b.id, status: 'changes', settings: {} } }) });
  const r = await s.call(P, MANYFORM);
  assert.equal(r.code, 200);
  assert.deepEqual(s.sent.map((x) => x.id).sort(), ['7', '9']);
  assert.ok(s.sent.every((x) => x.action === 'changes' && x.note === 'The fake person goes' && Object.keys(x).sort().join() === 'action,id,kind,note'),
    'each design is sent back with the note only: nothing else of it changes');
  assert.deepEqual(r.body.done, ['template-9', 'template-7']); assert.deepEqual(r.body.failed, []);
  assert.equal(r.body.message, 'Sent 2 designs to Eli: one task on My Day and an email.');
  assert.equal(s.t.sql.filter((x) => x.q.startsWith('INSERT INTO staff_tasks')).length, 1, 'one task for all');
  assert.equal(s.changed(), 1);
  const part = lib({ answer: (b) => (b.id === '7' ? { ok: false, error: 'Design not found' } : { ok: true, item: { name: 'Sign 9', settings: {} } }) });
  const pr = await part.call(P, MANYFORM);
  assert.deepEqual(pr.body.done, ['template-9']); assert.deepEqual(pr.body.failed, [{ item: 'template-7', error: 'Design not found' }]);
  assert.equal(pr.body.warn, true); assert.match(pr.body.message, /^Sent 1 design to Eli/);
  const none = await lib({ answer: () => { throw Error('offline'); } }).call(P, MANYFORM);
  assert.equal(none.body.done.length, 0); assert.equal(none.body.message, 'Nothing was sent back.'); assert.equal(none.body.warn, true);
  assert.match((await lib({ designers: [] }).call(P, MANYFORM)).body.message, /no one was told/);
  const STAFF = require('../tools/lib/staff');
  /* The owner, or a helper given the design back end (designs.manage, owner 2026-12-21). */
  assert.equal(STAFF.permForRoute('POST', P), 'designs.manage');
  assert.equal(STAFF.mayUseRoute({ kind: 'staff', id: 4, perms: { 'art.work': 'on' } }, 'POST', P), false);
  assert.equal(STAFF.mayUseRoute({ kind: 'staff', id: 4, perms: { 'designs.manage': 'on' } }, 'POST', P), true);
});
