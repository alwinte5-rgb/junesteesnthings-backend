'use strict';

/* The 2026-10-13 content fixes from the training audit: what the lessons
 * teach matches what the back office does and what each helper can open.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const COURSES = require('../tools/lib/courses');
const TRAINING = require('../tools/lib/training');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const all = (key) => JSON.stringify(COURSES.COURSES[key].modules.map((m) => [m.lessons.map((l) => l.body), m.quiz, m.practice]))
  + JSON.stringify(COURSES.COURSES[key].final || {});

test('My Day lists an approved quote only when its email did not go, so it is never sent twice', () => {
  const at = src.indexOf("WHERE a.kind = 'quote' AND a.status = 'approved' AND a.requested_by = $1");
  assert.match(src.slice(at, at + 600), /AND \$\{QUOTE_TO_SEND_SQL\}/);
  assert.match(src, /const QUOTE_TO_SEND_SQL = `[^`]*AND q\.emailed_at IS NULL`/);
  assert.match(src, /const MY_DAY_TO_SEND = 'Approved, but not emailed: send these yourself';/);
  assert.match(src, /title: MY_DAY_TO_SEND, short: 'To send', n: released\.rows\.length,/);
  assert.doesNotMatch(all('sales-core'), /copy the message and send it/);
});

test('the bookkeeper prepares and June enters; no job page, no linking', () => {
  const books = all('books-core');
  assert.match(books, /You prepare, June enters/);
  assert.doesNotMatch(books, /open its costs on the job page|Change the amounts to what we actually paid|'Link that payment to its order'/);
});

test('the developer stops at an open pull request; June merges, deploys and rolls back', () => {
  const dev = all('dev-core');
  assert.match(dev, /Stop at the open pull request/);
  assert.doesNotMatch(dev, /\*\*Squash-merge\*\* when it is ready|Wait for Railway to show the deploy|redeploy it on Railway/);
  assert.match(dev, /Can write the rollback note/);
});

test('one end of shift form, which posts to Team chat; no hidden step for it', () => {
  assert.match(all('sales-core'), /\*\*Finish your shift\*\* on My hours before you clock out, as in Team basics/);
  assert.match(all('sales-core'), /It posts to Team chat for you/);
  for (const track of ['sales', 'design', 'content', 'ads', 'bookkeeper', 'developer']) {
    assert.ok(!TRAINING.visibleSteps(new Set(['eod', 'proofs']), track).some((s) => s.key === 'do:eod'), track);
  }
});

test('screen printing under 50 is charged as 50, embroidery starts at 5, Ads match the owner\'s figures', () => {
  const sales = all('sales-core');
  assert.doesNotMatch(sales, /Screen printing starts at 50|\*\*Minimum:\*\* 50 pieces\./);
  assert.match(sales, /\*\*Minimum:\*\* 5 pieces/);
  const ads = all('ads-core');
  assert.match(ads, /Our target is under \$15 a quote request/);
  assert.doesNotMatch(ads, /That is roughly what one quote request should cost|Spent \$140 of \$150/);
  assert.match(ads, /Spent \$22 of about \$23/);
  assert.doesNotMatch(all('sales-leadgen'), /which is how your reply rate is worked out/);
});

test('every reworded line still appears in a lesson, so a stale pair cannot hide a live copy', () => {
  const idx = fs.readFileSync(path.join(__dirname, '..', 'tools/lib/courses/index.js'), 'utf8');
  const block = idx.slice(idx.indexOf('const REWORDED = ['), idx.indexOf('\n];', idx.indexOf('const REWORDED = [')));
  const REWORDED = eval(block.replace('const REWORDED = ', '') + '\n]');
  /* In a lesson now, or in a wording a lesson will still match (a pair whose
     new side was itself reworded later is reached through the newer pair). */
  const texts = COURSES.lessonArticles().flatMap((a) => [a.body, ...(a.was || [])]).join('\n\u0000\n');
  for (const [now] of REWORDED) assert.ok(texts.includes(now), `no lesson says: ${now.slice(0, 80)}`);
});

test('a discount limited to 48 pieces or more holds smaller quotes for the owner', () => {
  const STAFF = require('../tools/lib/staff');
  const closer = { kind: 'staff', perms: { 'quotes.send': 'on', 'quotes.discount': { level: 'on', maxPct: 5, minQty: 48 } } };
  assert.strictEqual(STAFF.quoteNeedsApproval(closer, { total: 95, listTotal: 100, pieces: 12 }).held, true);
  assert.strictEqual(STAFF.quoteNeedsApproval(closer, { total: 95, listTotal: 100 }).held, true, 'unknown pieces count as too few');
  assert.strictEqual(STAFF.quoteNeedsApproval(closer, { total: 95, listTotal: 100, pieces: 48 }).held, false);
  assert.strictEqual(STAFF.quoteNeedsApproval(closer, { total: 100, listTotal: 100, pieces: 12 }).held, false, 'no discount, no hold');
  assert.deepStrictEqual(STAFF.permsFromForm({ 'perm_quotes.discount': 'on', 'limit_quotes.discount': '5', 'limit2_quotes.discount': '48' })['quotes.discount'],
    { level: 'on', maxPct: 5, minQty: 48 });
  // Trusted keeps its 10% with no piece rule.
  assert.deepStrictEqual(STAFF.presetPerms('trusted')['quotes.discount'], { level: 'on', maxPct: 10 });
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /pieces: items\.reduce\(\(n, i\) => n \+ \(Number\(i\.qty\) \|\| 0\), 0\)/);
});

/* The shop is not set up as a school vendor (owner, 2026-12-26: "remove
   schools"; 2026-12-27: "reword the school mentions on the website, fix all").
   A grad's own school, its colors and its mascot are fine: a family buys those.
   Customers' reviews are quoted word for word and are not checked. */
test('no public page sells to schools', () => {
  const PUB = path.join(__dirname, '..', 'public');
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(html|json)$/.test(e.name) || e.name === 'jt-chat.js') files.push(p);
    }
  })(PUB);
  assert.ok(files.length > 40, 'the pages were found');
  const PITCH = /\bschools (?:and|order|choose|studying|can)\b|(?:,|&|&amp;|and|for|from|whole|local|do|can) schools\b|\bPT[AO]s?\b|school (?:spirit|shirts|clubs|teams|uniforms|orders|fundraisers?|events?|open houses?)\b|school-wide|classrooms?\b|teachers order|teacher appreciation|student government/i;
  /* Where to look up a school's official colors is advice to a grad's family. */
  const FINE = /Many Chicago-area high schools and universities publish official color codes/g;
  for (const f of files) {
    const hit = fs.readFileSync(f, 'utf8').replace(FINE, '').match(PITCH);
    assert.strictEqual(hit && hit[0], null, path.relative(PUB, f));
  }
});
