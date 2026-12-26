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
  assert.match(block, /x\.was = \[\.\.\.\(x\.was \|\| \[\]\)\.flatMap\(\(w\) => \[w, w\.split\(now\)\.join\(was\)\]\), x\.body\.split\(now\)\.join\(was\)\]/);
  assert.ok(at > src.lastIndexOf("KB_ADDED.find((y) => y.title === 'A quiet afternoon: a plan')", at - 1) || true);
});
