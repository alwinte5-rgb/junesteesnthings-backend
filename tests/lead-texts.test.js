'use strict';
/* Text leads (owner, 2027-01-01: "fix the leads cards and put them back the
   texts should stay until a quote is generated"): the card shows every text
   and picture, and the lead stays on Leads until it is quoted. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const T = require('../tools/lib/lead-texts');
const B = require('../tools/lib/lead-board');
const F = require('../tools/lib/lead-followups');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const found = (l) => !!l.finder_run_id;
const at = (mins) => new Date(Date.parse('2026-12-30T17:46:59Z') + mins * 60000).toISOString();
const lead = (o = {}) => ({ id: 5, source: 'text', phone: '(312) 555-0188', description: 'Missed phone call (no answer).',
  lead_status: 'new', created_at: at(0), ...o });
const sms = (o = {}) => ({ phone: '+13125550188', kind: 'inbound', template: 'reply', body: 'hi', status: 'received', media: null,
  quote_code: null, created_at: at(8), ...o });
const PIC = 'https://res.cloudinary.com/demo/image/upload/v1/job_messages/abc.jpg';

const lift = (name) => {
  const i = src.indexOf(`\nfunction ${name}(`);
  assert.ok(i >= 0, `${name} is in server.js`);
  return src.slice(i, src.indexOf('\n}\n', i) + 3);
};
const draw = (l) => {
  const box = { TMEDIA: require('../tools/lib/text-media'), whenShort: () => 'Dec 30' };
  vm.createContext(box);
  vm.runInContext(lift('escEmail') + lift('leadTextsHtml'), box);
  return box.leadTextsHtml(l);
};

test('a missed call that then texted: the texts and the picture are all there, oldest first', () => {
  const { list, more } = T.textsFor(lead(), [
    sms({ body: '', media: [{ url: PIC, name: 'Text photo 1.jpg' }] }),
    sms({ body: 'Is there any way to go over these letters?', created_at: at(9) }),
    sms({ kind: 'transactional', template: 'lead-text', body: "June's Tees: yes", status: 'sent', created_at: at(20) }),
  ]);
  assert.deepStrictEqual(list.map((m) => [m.theirs, m.body, m.files.length]),
    [[true, '', 1], [true, 'Is there any way to go over these letters?', 0], [false, "June's Tees: yes", 0]]);
  assert.strictEqual(more, 0);
});

test('only this number, only what is about the enquiry', () => {
  const keep = (m, l) => T.textsFor(lead(l), [sms(m)]).list.length;
  assert.strictEqual(keep({ phone: '+13125550199' }), 0, 'another number');
  assert.strictEqual(keep({ created_at: at(-15 * 1440) }), 0, 'weeks before the lead');
  assert.strictEqual(keep({ created_at: at(-3 * 1440) }), 1, 'the days before it (a call, then the form)');
  assert.strictEqual(keep({ kind: 'transactional', template: 'balance-reminder' }), 0, 'never an amount owed');
  assert.strictEqual(keep({ kind: 'marketing', template: 'manual' }), 0, 'never a promotion');
  assert.strictEqual(keep({ kind: 'transactional', template: 'manual', quote_code: 'ABC' }), 0, 'what we wrote about a job is on the job');
  assert.strictEqual(keep({ quote_code: 'ABC' }), 1, 'theirs, filed to an old quote of theirs: still the enquiry');
  assert.strictEqual(keep({ quote_code: 'ABC' }, { lead_status: 'quoted' }), 0, 'once quoted, job replies are on the job');
  assert.strictEqual(keep({}, { phone: '' }), 0);
  assert.strictEqual(T.phoneOf({ phone: '1-312-555-0188' }), '+13125550188');
});

test('a long conversation keeps the newest and says how many are left out', () => {
  const rows = Array.from({ length: T.MAX + 3 }, (_, i) => sms({ body: 'n' + i, created_at: at(i) }));
  const { list, more } = T.textsFor(lead(), rows);
  assert.strictEqual(list.length, T.MAX);
  assert.strictEqual(list[list.length - 1].body, `n${T.MAX + 2}`);
  assert.strictEqual(more, 3);
});

test('the card: words escaped, picture shown, a file from anywhere else never linked', () => {
  const html = draw({ texts: T.textsFor(lead(), [
    sms({ body: '<script>alert(1)</script>', media: [{ url: PIC, name: '"x' }, { url: 'https://evil.example/a.jpg', name: 'a' }, { url: 'javascript:alert(1)', name: 'b' }] }),
    sms({ body: '', created_at: at(9) }),
    sms({ kind: 'transactional', template: 'auto-reply', body: 'We got it', status: 'undelivered', created_at: at(10) }),
  ]) });
  assert.ok(html.includes('&lt;script&gt;alert(1)') && !html.includes('<script>'));
  assert.match(html, /<img src="https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/c_limit,w_400[^"]*abc\.jpg" alt="&quot;x"/);
  assert.ok(!/evil\.example|javascript:/.test(html));
  assert.match(html, /A picture or file that could not be saved/, 'a blank text is never drawn as nothing');
  assert.match(html, /Sent automatically[\s\S]*did not go/);
  assert.strictEqual(draw({}), '');
  assert.strictEqual(draw({ texts: { list: [], more: 0 } }), '');
  assert.match(draw({ texts: { list: [], more: 0, failed: true } }), /could not be loaded/, 'a failed read is not an empty one');
});

test('a text stays on Open until it is quoted or someone closes it', () => {
  const ours = { lead_status: 'contacted', texted: true, last_word: { kind: 'text', created_at: at(20) } };
  assert.strictEqual(B.bucketOf(ours, found), 'to_quote');
  assert.ok(B.isOpen(ours, found));
  assert.strictEqual(B.bucketOf({ ...ours, last_word: { kind: 'text_in', created_at: at(30) } }, found), 'answer', 'they wrote back');
  assert.strictEqual(B.bucketOf({ ...ours, pending_quote: 'X', owner_answered: true }, found), 'to_quote', 'a held quote has not reached them');
  assert.strictEqual(B.toAnswer([ours], found).length, 0, 'answered: not counted as waiting for a reply');
  for (const gone of [{ lead_status: 'quoted' }, { lead_status: 'dismissed' }, { outcome: 'lost' }, { texted: false }]) {
    assert.ok(!B.isOpen({ ...ours, ...gone }, found), JSON.stringify(gone));
  }
});

test('the follow-ups still go, but never let a text lead go', () => {
  const DAY = 86400000, now = Date.parse('2026-12-30T18:00:00Z'), ago = (d) => new Date(now - d * DAY).toISOString();
  const l = { lead_status: 'contacted', phone: '3125550188', first_response_at: ago(9), lead_fu1_at: ago(6) };
  const ok = () => '+13125550188';
  assert.strictEqual(F.decide({ ...l, texted: true }, null, now, ok).step, 'second');
  assert.strictEqual(F.decide({ ...l, lead_fu2_at: ago(3) }, null, now, ok).step, 'let_go');
  assert.strictEqual(F.decide({ ...l, lead_fu2_at: ago(3), texted: true }, null, now, ok), null);
  assert.match(F.cardLine({ ...l, lead_fu2_at: ago(1), texted: true }, null, String), /stays here until it is quoted/);
  assert.match(src.slice(src.indexOf('async function sendLeadFollowUps(')), /SELECT s\.\*, \$\{LEAD_TEXTED\} AS texted/);
});

test('a text lead still waiting for its quote takes their next text at any age; a quoted or finished one never does', () => {
  const f = src.slice(src.indexOf('async function textToLead('), src.indexOf('/* Their name, if they have ever given it to us'));
  assert.match(f, /s\.source = 'text' AND \(s\.created_at > NOW\(\) - INTERVAL '14 days'/);
  assert.match(f, /OR \(s\.dismissed_at IS NULL AND s\.outcome IS NULL\s+AND NOT EXISTS \(SELECT 1 FROM quotes q WHERE \(q\.from_submission_id = s\.id OR \(\$\{LEAD_QUOTE_MATCH\}\)\) AND \$\{LEAD_QUOTE_LIVE\}\)/);
});

test('the bulk clear leaves texts alone, on the button and in the query', () => {
  const r = src.slice(src.indexOf("app.post('/admin/leads/dismiss-old'"));
  assert.match(r.slice(0, 1500), /NOT EXISTS \(SELECT 1 FROM submissions s WHERE s\.id = submissions\.id AND \$\{LEAD_TEXTED\}\)/);
  assert.match(src, /const staleLeads = leads\.filter\(\(l\) => !l\.texted &&/);
});

test('both pages that draw lead cards read the texts first', () => {
  assert.match(src, /const leads = await addLeadTexts\(await unansweredLeads\(\)\);/);
  assert.match(src.slice(src.indexOf("app.get('/admin/leads', requireAdmin")), /addLeadTexts\(rendered\),/);
});

test('the three leads come back once, and not if they were quoted since', () => {
  const f = src.slice(src.indexOf('async function restoreTextLeadsOnce('), src.indexOf('async function letGoOldContactsOnce('));
  assert.match(f, /ON CONFLICT DO NOTHING RETURNING 1/);
  assert.match(f, /WHERE EXISTS \(SELECT 1 FROM claim\)/);
  assert.match(f, /NOT EXISTS \(SELECT 1 FROM quotes q/);
  assert.strictEqual((f.match(/'sms:[^']+'/g) || []).length, 3);
  assert.match(src, /await restoreTextLeadsOnce\(\);/);
});
