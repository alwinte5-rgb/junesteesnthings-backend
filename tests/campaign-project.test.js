'use strict';
/* The year's campaign graphics (owner, 2026-12-27): a dated set for each
   campaign, made from one set of master frames; uniforms in place of back to
   school on the marketing calendar. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../tools/lib/task-projects');
const CAL = require('../tools/lib/marketing-calendar');
const FLOW = require('../tools/lib/task-flow');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const make = (today = '2026-12-28', assignedTo = 3) => P.campaignProject({ today, assignedTo });
const all = (p) => [p.title, p.summary, p.guide, ...p.steps.map((s) => JSON.stringify(s))].join('\n');
const dates = (id) => CAL.datesFor(CAL.OCCASIONS.find((o) => o.id === id), 2027);

/* Step title -> the calendar occasion it is for. */
const FOR = { "Valentine's Day": 'valentines', 'Black History Month': 'black-history-month', 'Senior night (spring sports)': 'senior-night-spring', Easter: 'easter',
  "Mother's Day": 'mothers-day', Weddings: 'weddings', 'Family reunions': 'family-reunions', Juneteenth: 'juneteenth', "Father's Day": 'fathers-day', 'Fourth of July': 'july-4',
  Uniforms: 'uniforms', 'Senior night (fall sports)': 'senior-night-fall', 'Chicago Marathon': 'chicago-marathon', Halloween: 'halloween', Christmas: 'christmas' };
const nameOf = (s) => s.title.replace(/: (small|full) set.*$/, '');

test('a step for every campaign, in day order, on work days, each ready before its posts start', () => {
  const p = make();
  assert.strictEqual(p.steps.length, 19);
  assert.ok(p.steps.length <= P.STEP_MAX);
  assert.deepStrictEqual([...new Set(p.steps.map(nameOf))].sort(), Object.keys(FOR).sort());
  for (let i = 0; i < p.steps.length; i += 1) {
    const s = p.steps[i];
    if (i) assert.ok(s.starts_on > p.steps[i - 1].starts_on, `${s.title} after the step before it`);
    assert.ok(![0, 6].includes(new Date(s.starts_on).getUTCDay()), s.title);
    /* The new look launches Feb 1, so nothing is due sooner than the calendar's ads date or that day. */
    const start = CAL.ymd(dates(FOR[nameOf(s)]).ads);
    const by = start > '2027-02-01' ? start : '2027-02-01';
    assert.ok(s.starts_on < by, `${s.title}: ${s.starts_on} is before ${by}`);
  }
  /* Every occasion on the calendar has a set, but graduation (its own project) and winter senior night (over by then). */
  assert.deepStrictEqual(CAL.OCCASIONS.map((o) => o.id).filter((id) => !Object.values(FOR).includes(id)).sort(), ['graduation', 'senior-night-winter']);
});

test('the last days to order are the calendar\'s, on the steps and in the guide', () => {
  const p = make();
  for (const s of p.steps) {
    const e = dates(FOR[nameOf(s)]);
    const m = /(?:last call|one of them the last call): "Order by ([A-Z][a-z]+ \d+)"/.exec(s.how_to);
    if (m) assert.strictEqual(m[1], CAL.longDate(e.orderBy).split(', ')[1], s.title);
  }
  const short = (t) => CAL.shortDate(t).split(',')[0];
  for (const [label, id] of [["Valentine's Day", 'valentines'], ['Easter', 'easter'], ["Mother's Day", 'mothers-day'], ['Family reunions', 'family-reunions'], ['Juneteenth', 'juneteenth'],
    ["Father's Day", 'fathers-day'], ['Fourth of July', 'july-4'], ['Chicago Marathon', 'chicago-marathon'], ['Halloween', 'halloween'], ['Graduation and prom', 'graduation']]) {
    const row = p.guide.split('\n').find((l) => l.startsWith(`| ${label} |`));
    assert.ok(row.includes(`| ${short(dates(id).orderBy)} |`), row);
  }
  /* First posts: the calendar's ads date, or the Feb 1 launch when that is later. */
  for (const [label, id] of [['Senior night, spring', 'senior-night-spring'], ['Easter', 'easter'], ["Mother's Day", 'mothers-day'], ['Weddings', 'weddings'], ['Family reunions', 'family-reunions'],
    ['Juneteenth', 'juneteenth'], ["Father's Day", 'fathers-day'], ['Fourth of July', 'july-4'], ['Uniforms', 'uniforms'], ['Senior night, fall', 'senior-night-fall'],
    ['Chicago Marathon', 'chicago-marathon'], ['Halloween', 'halloween'], ['Christmas', 'christmas']]) {
    const ads = CAL.ymd(dates(id).ads) < '2027-02-01' ? new Date(Date.UTC(2027, 1, 1)) : dates(id).ads;
    assert.ok(p.guide.includes(`| ${label} | ${short(ads)} |`), `${label}: ${short(ads)}`);
  }
});

test('one per helper; started late, no step is in the past; nothing is cut off', () => {
  assert.strictEqual(make().auto_ref, 'campaigns:2027:3');
  assert.strictEqual(make('2026-12-28', 8).auto_ref, 'campaigns:2027:8');
  const late = make('2027-03-15');
  assert.ok(late.steps.every((s) => s.starts_on >= '2027-03-15'));
  /* Easter closed the day before (Mar 14): it and everything over before it are left out. */
  assert.deepStrictEqual(late.steps.map(nameOf).slice(0, 3), ['Senior night (spring sports)', "Mother's Day", 'Weddings']);
  assert.ok(make('2027-02-15').steps.every((s) => !["Valentine's Day", 'Black History Month'].includes(nameOf(s))));
  assert.strictEqual(make('2028-01-10'), null, 'nothing left: no project');
  assert.match(src, /if \(!p\) return back\(res, backTo, 'err', 'The 2027 campaigns are over\./);
  for (const s of P.CAMPAIGN_PROJECT.steps) assert.strictEqual(s.campaign, FOR[nameOf(s)], s.title);
  const p = make();
  assert.ok(p.guide.length < P.GUIDE_MAX);
  for (const s of p.steps) {
    assert.ok(s.title.length <= P.TITLE_MAX, s.title);
    const shaped = FLOW.shapeBrief(s.brief);
    assert.deepStrictEqual([shaped.why, shaped.example, shaped.done], [s.brief.why, s.brief.example, s.brief.done], s.title);
    assert.strictEqual(shaped.resources.length, s.brief.resources.length, s.title);
    for (const r of shaped.resources) {
      const m = /^https:\/\/www\.jtees\.net(\/.+\.html)$/.exec(r.url);
      if (m) assert.ok(fs.existsSync(path.join(root, 'public', m[1])), `${s.title} links a page that exists: ${m[1]}`);
    }
  }
});

test('the shop rules hold: no schools, no back to school, June posts, the homepage video stays', () => {
  const words = all(make());
  assert.doesNotMatch(words, /back.to.school|\bPTO\b|principal|walk-ins/i);
  assert.match(words, /Never aimed at schools/);
  assert.match(words, /June approves and posts/);
  assert.match(words, /below the video on the homepage; the video never changes/);
  assert.match(words, /Prices, discount codes, free shipping, rush or same-day promises/);
});

test('uniforms replace back to school on the calendar: posts from Jul 6, orders never close', () => {
  assert.ok(!CAL.OCCASIONS.some((o) => o.id === 'back-to-school'));
  const u = dates('uniforms');
  assert.deepStrictEqual([CAL.ymd(u.ads), CAL.ymd(u.season), u.noCutoff], ['2027-07-06', '2027-08-17', true]);
  assert.strictEqual(CAL.status(u, new Date(Date.UTC(2027, 8, 25))), 'in season', 'still open after the reckoned last day');
  assert.doesNotMatch(u.push, /school/i);
});

test('Projects offers it, makes it for the helper picked, and says so when they already have it', () => {
  assert.match(src, /<option value="campaigns">Campaign graphics: a set for each 2027 campaign<\/option>/);
  assert.match(src, /else if \(season === 'campaigns'\) \{[\s\S]{0,160}PROJECTS\.campaignProject\(\{ today: shopToday\(\), assignedTo: assignTo \}\)/);
  assert.match(src, /already has the campaign graphics project/);
});
