'use strict';

/* The grad questions on the quote form (owner, 2026-12-07: the retired 2026
 * grad order form's grad name, school, colors and dates, brought to the quote
 * form; "dont activate anything right now").
 *
 * What must hold:
 *   - the switch is OFF, in the server and in the browser's copy, and the two
 *     copies (switch and event list) agree;
 *   - while off, /submit writes nothing from grad_* fields, whatever is sent;
 *   - when on, the answers are one line of plain text, capped, with bad dates
 *     dropped (never refused), and a package named from the page data only;
 *   - /submit puts the line after any rush and before the picks.
 *
 * Run: node --test tests/grad-questions.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const QP = require('../tools/lib/quote-picks');
const GP = require('../tools/lib/grad-packages');

const ROOT = path.join(__dirname, '..');
const FORM = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'js', 'quote-form.js'), 'utf8');
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const NOW = new Date('2026-12-07T15:00:00Z');
const PACKAGES = [{ id: 'thats-my-grad', name: "That's My GRAD!!" }];
const FULL = { grad_event: 'graduation', grad_name: 'Alex Smith', grad_school: 'Lane Tech', grad_colors: 'navy and gold',
  grad_date: '2027-06-04', grad_by: '2027-06-01', grad_package: 'thats-my-grad' };

test('the switch is off, and the browser copy matches the server', () => {
  assert.strictEqual(QP.GRAD_QUESTIONS_ON, false);
  assert.match(FORM, /\n  var GRAD_ON = false;\n/);
  const m = FORM.match(/var GRAD_EVENTS = \[([\s\S]*?)\];/);
  const browser = [...m[1].matchAll(/\['([a-z_]+)', '([^']+)'\]/g)].map((x) => ({ key: x[1], label: x[2] }));
  assert.deepStrictEqual(browser, QP.GRAD_EVENTS);
  /* The browser draws nothing unless it is on and the request came from the
     graduation page. */
  assert.match(FORM, /function gradBox\(form, anchor, id\) \{\n    if \(!GRAD_ON\) return null;/);
  assert.match(FORM, /if \(q\.get\('for'\) !== 'graduation'\) return null;/);
});

test('while off, nothing from grad_* fields reaches the enquiry', () => {
  assert.strictEqual(QP.parseGrad(FULL, { now: NOW, packages: PACKAGES }), null);
  assert.strictEqual(QP.gradLine(QP.parseGrad(FULL)), '');
});

test('when on: one plain line, capped, bad dates dropped, package named from the page data', () => {
  const on = (b) => QP.parseGrad(b, { on: true, now: NOW, packages: PACKAGES });
  assert.strictEqual(QP.gradLine(on(FULL)),
    "\u{1F393} Graduation · Grad: Alex Smith · School: Lane Tech · Colors: navy and gold · Event date: Fri, Jun 4, 2027 · Needed by: Tue, Jun 1, 2027 · Package: That's My GRAD!!");
  assert.strictEqual(on({ ...FULL, grad_event: 'wedding' }), null, 'an unknown event is no grad answer at all');
  assert.strictEqual(on({ ...FULL, grad_event: 'toString' }), null);
  const g = on({ ...FULL, grad_name: 'Alex\n Smith\u0000', grad_school: 'x'.repeat(500), grad_date: '2027-02-30',
    grad_by: '2030-01-01', grad_package: 'constructor' });
  assert.strictEqual(g.name, 'Alex Smith');
  assert.strictEqual(g.school.length, 100);
  assert.strictEqual(g.date, '', 'not a real date');
  assert.strictEqual(g.by, '', 'more than a year out');
  assert.strictEqual(g.package, '', 'only a package the page data names');
  assert.strictEqual(on({ ...FULL, grad_package: "That's My GRAD!!" }).package, '', 'a name is not an id');
  /* Every field at its cap still makes a short line (the typed message is
     capped at 2,000 before this is added). */
  const longest = QP.gradLine(on({ grad_event: 'senior_night', grad_name: 'n'.repeat(999), grad_school: 's'.repeat(999),
    grad_colors: 'c'.repeat(999), grad_date: '2027-06-04', grad_by: '2027-06-01', grad_package: 'thats-my-grad' }));
  assert.ok(longest.length < 450, `grad line ${longest.length} characters`);
  const prom = QP.gradLine(on({ grad_event: 'prom' }));
  assert.strictEqual(prom, '\u{1F393} Prom');
});

test('the package list the server passes is the page data\'s own', () => {
  const names = GP.packageNames();
  assert.ok(names.length >= 6);
  assert.ok(names.every((p) => /^[a-z0-9][a-z0-9-]{1,39}$/.test(p.id) && p.name));
  assert.deepStrictEqual(GP.packageNames('/no/such/file.json'), []);
});

test('/submit writes the grad line after any rush and before the picks', () => {
  assert.match(SERVER, /const grad = QPICKS\.gradLine\(QPICKS\.parseGrad\(req\.body,\s*\{ packages: QPICKS\.GRAD_QUESTIONS_ON \? GRADPKG\.packageNames\(\) : \[\] \}\)\);\s*const fullDescription = \[rush, grad, QPICKS\.picksLine\(picks\), typed\]\.filter\(Boolean\)\.join\('\\n\\n'\);/);
});

test('the rush line is unchanged by the shared date check', () => {
  assert.strictEqual(QP.rushLine(QP.parseRush({ rush_needed: '1', rush_by: '2026-12-20' }, NOW)),
    '⚡ RUSH: needs it in under 5 business days, by Sun, Dec 20, 2026 (rush fee applies)');
  assert.strictEqual(QP.parseRush({ rush_needed: '1', rush_by: '2026-12-05' }, NOW).by, '', 'two days ago is dropped');
  assert.strictEqual(QP.parseRush({ rush_needed: '1', rush_by: '2026-12-06' }, NOW).by, '2026-12-06', 'yesterday is kept');
});
