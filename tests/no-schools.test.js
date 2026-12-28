'use strict';

/* No schools (owner, 2026-12-26: "schools require different documentation
 * that I dont have ... if have too become vendor then I dont have the
 * paperwork right now"). Nothing a helper is given sends them to sell to a
 * school: the AI lead finder, the task starters, the playbook. A school that
 * asks is passed to June. The Grad Era guide and steps: tests/grad-funnel.test.js.
 *
 * Run: node --test tests/no-schools.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const F = require('../tools/lib/lead-finder');
const STARTERS = require('../tools/lib/task-starters');
const HIRING = require('../tools/lib/hiring');

const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const finderSrc = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', 'lead-finder.js'), 'utf8');
const SELL_TO_SCHOOLS = [/schools and booster clubs/i, /\bPTOs?\b(?! or prom)/, /school websites/i, /Fifty schools/, /50 (local )?schools/,
  /schools, teams, churches/, /schools and PTOs/, /A business, school or team/, /reunions, schools/];

test('the AI lead finder never looks for schools', () => {
  const kind = F.NICHES ? F.NICHES.schools : null;
  const label = kind ? kind.label : (finderSrc.match(/schools:\s*\{ label: '([^']+)'/) || [])[1];
  assert.strictEqual(label, 'Booster clubs and parent groups', 'the key stays, so past runs still read');
  assert.match(finderSrc, /never a school, a school district or school staff/);
  assert.match(finderSrc, /Never a\s+school, a school district or school staff: the shop is not set up as a\s+school vendor\./);
  for (const re of SELL_TO_SCHOOLS) assert.doesNotMatch(finderSrc.replace(/\/\*[\s\S]*?\*\//g, ''), re);
});

test('no task starter sends a helper to a school', () => {
  const all = JSON.stringify(STARTERS.STARTERS || STARTERS);
  for (const re of SELL_TO_SCHOOLS) assert.doesNotMatch(all, re);
  assert.match(all, /Booster club and parent group pipeline/);
  assert.match(all, /If a school asks, take their name and email for June/);
});

test('the playbook passes a school to June, and unedited live copies update', () => {
  const at = src.indexOf('/* 2026-12-26: no schools');
  assert.ok(at > 0, 'the was block is there');
  const block = src.slice(at, src.indexOf('KB_ADDED.push(...TRAINING.lessonArticles());', at));
  assert.ok(block.length < 4000, 'the block ends at the lesson articles');
  const articles = src.slice(src.indexOf('const KB_ADDED = ['), at);
  for (const re of SELL_TO_SCHOOLS) assert.doesNotMatch(articles, re, 'no article text tells a helper to sell to schools');
  assert.match(articles, /A school asking to buy from us: take their name and email and pass them to June/);
  // Each old wording is recorded against its article, after every older `was`, so every older copy is matched too.
  for (const t of ['Finding new leads in quiet time', 'Customer situations: what to do', 'Reorders and replying to reviews', 'A quiet afternoon: a plan']) {
    assert.ok(block.includes(`['${t}', `), t);
    assert.ok(src.indexOf(`title: '${t}'`) > 0 && src.indexOf(`title: '${t}'`) < at, `${t} is a KB_ADDED article`);
  }
});

/* The real lists, built by the same code the server runs: a live copy still
   reading the wording before this change (every old line put back at once) is
   in the article's `was`, so addPlaybookArticles replaces it. */
test('a live copy of each article as it read before is updated', () => {
  const start = src.indexOf('const KB_SEED = [');
  const end = src.indexOf('KB_ADDED.push(...TRAINING.lessonArticles());');
  assert.ok(start > 0 && end > start);
  const { KB_ADDED } = new Function('require', src.slice(start, end) + '\nreturn { KB_ADDED };')(require);
  const OLD = {
    'Finding new leads in quiet time': [
      ['- Booster clubs and parent groups (spirit wear, team events, graduation parties)\n', '- Schools, PTOs and booster clubs (spirit wear, field day, graduation)\n'],
      ['- Google Maps and league or club websites near us. Never a school, a district or school staff: we are not set up as a school vendor right now\n', '- Google Maps and league or school websites near us\n']],
    'Customer situations: what to do': [
      ['- A business or team asking about one order often needs more: staff polos, embroidered jackets, new-hire kits, event shirts, reorders. Ask about them once, without pushing (/business)\n- A school asking to buy from us: take their name and email and pass them to June. We are not set up as a school vendor right now',
        '- A business, school or team asking about one order often needs more: staff polos, embroidered jackets, new-hire kits, event shirts, reorders. Ask about them once, without pushing (/business)']],
    'Reorders and replying to reviews': [['- Go further for the best customers: teams, churches', '- Go further for the best customers: schools, teams, churches']],
    'A quiet afternoon: a plan': [['booster clubs and parent groups with events', 'schools and PTOs with events']],
  };
  for (const [title, swaps] of Object.entries(OLD)) {
    const a = KB_ADDED.find((x) => x.title === title);
    let before = a.body;
    for (const [now, was] of swaps) { assert.ok(before.includes(now), title); before = before.split(now).join(was); }
    assert.ok(a.was.includes(before), `${title}: the text before this change is in was`);
    assert.strictEqual(new Set(a.was).size, a.was.length, `${title}: no repeated was entries`);
    for (const re of SELL_TO_SCHOOLS) assert.doesNotMatch(a.body, re, title);
  }
});

test('the sales hiring test does not score an applicant on finding schools', () => {
  // The sales role, its interview guide and the grader's view of the shop. (The developer test's sample text names a PTO: example data, not sales guidance.)
  const sales = JSON.stringify([HIRING.SALES, HIRING.INTERVIEW_GUIDE]) + HIRING.systemFor('sales');
  for (const re of SELL_TO_SCHOOLS) assert.doesNotMatch(sales, re);
  assert.doesNotMatch(sales, /customers are schools|schools, sports teams|leagues, schools/);
  assert.match(sales, /never schools, which need vendor paperwork the shop does not have/);
});

test('the emails to leads and past customers do not name schools', () => {
  for (const f of ['lead-email.js', 'reintro.js']) {
    const text = fs.readFileSync(path.join(__dirname, '..', 'tools', 'lib', f), 'utf8');
    assert.doesNotMatch(text, /\bschools?\b|\bPT[AO]s?\b|\bteachers?\b/i, f);
  }
});
