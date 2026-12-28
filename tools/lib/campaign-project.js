'use strict';
/* The year's campaign graphics (owner, 2026-12-27: "maybe he should make some
 * template frames that he can use for the campaigns. Make a list of campaigns
 * for the year"; then yes to dated tasks for Ely). One set of master frames is
 * re-dressed for each campaign (a small set); only family reunions and
 * Christmas get a full set here. Graduation has its own project (Grad Era
 * 2027), and back to school is out (owner: people do not buy custom for it),
 * with uniforms in its place.
 *
 * Every step is dated about a week or more before its campaign's first post in
 * the marketing calendar; the campaigns already running when this was written
 * (Valentine's, Black History Month, Easter) come first. The owner starts it
 * from Projects ("Steps from: Campaign graphics").
 *
 * Built by a factory so it can use task-projects.js's helpers without a
 * circular require. */

const fs = require('node:fs');
const path = require('node:path');

module.exports = function campaignProject({ step, res, R, workDaysBetween }) {
  const guide = fs.readFileSync(path.join(__dirname, 'guides', 'campaigns-2027.md'), 'utf8');
  const page = (label, rel) => res(label, `https://www.jtees.net${rel}`);
  const designs = (label, c) => res(label, `https://design.jtees.net/collection.php?c=${c}`);
  const bigHeads = page('Big head cutouts page', '/services/big-head-cutouts.html');

  const FIRST = '2027-01-07';
  /* `campaign`: its id on the marketing calendar, so a project started late
     leaves out the campaigns that are already over. */
  const dated = (on, campaign, ...rest) => ({ ...step(workDaysBetween(FIRST, on), ...rest), on, campaign });
  const CHECKED = 'Checked against "Which image to use" and "Never" in the guide at the top of this page';
  const YES = ['June\'s yes, or her changes'];

  /** A small set: the master frames with this campaign's photo, words and colors. */
  const small = (on, name, { id, show, look, last, why, example, links = [], first = '' }) => dated(on, id, `${name}: small set`,
    `Dress the master frames for ${name}: 3 posts, 2 stories and 1 Reel cover. Show ${show}.`,
    [
      `1. Open your master frames. Keep the layout and the logo where they are; change only the photo, the words, the colors and one decoration.${first ? ` ${first}` : ''}`,
      `2. Look: ${look}.`,
      '3. Three posts (1080 x 1350): one finished order, one product, and one that says what to do next ("Design yours at jtees.net").',
      `4. Two stories (1080 x 1920): one finished order, and one last call: "${last}".`,
      '5. One Reel cover (1080 x 1920) with 3 to 5 big words.',
      '6. Write a short caption for each post: what it is, one detail, what to do next.',
      '7. Attach the pictures and the captions. June approves and posts them.',
    ].join('\n'),
    {
      why, gives: YES,
      done: ['3 posts, 2 stories and 1 Reel cover', 'A caption for each post', `The last call says "${last}"`, CHECKED],
      proof: 'The 6 pictures and the captions.',
      proof_required: true, example, time: 'About 2 hours', resources: [...links, R.shop],
    });

  /** A full set, in three sittings: main image, posts, then everything else. */
  const full = (days, name, { id, show, look, last, starts, why, example, links = [] }) => [
    dated(days[0], id, `${name}: full set, 1 of 3: the main image`,
      `The one picture the whole ${name} campaign is built from. Show ${show}.`,
      `1. Write one headline and two supporting lines.\n2. Look: ${look}.\n3. Pick the photo first: a real order of ours, or licensed stock if we have none.\n4. Make the main image, 1920 x 1080, with the logo, the headline and one button.\n5. Check it on your phone: every word readable.\n6. Attach it and get June's yes before the next step.`,
      { why, gives: YES, done: ['One 1920 x 1080 main image', 'Headline and two supporting lines', 'The photo\'s source written in your note', CHECKED],
        proof: 'The main image.', proof_required: true, example, time: 'About 3 hours', resources: [...links, R.shop] }),
    dated(days[1], id, `${name}: full set, 2 of 3: posts, stories and Reel covers`,
      `The pictures that run from ${starts} to the last day to order.`,
      `1. Eight posts (1080 x 1350) from your master frames in the campaign look: four finished orders, two products, one review, one how it works.\n2. Four stories (1080 x 1920), one of them the last call: "${last}".\n3. Two Reel covers (1080 x 1920).\n4. A short caption for each post.\n5. Attach everything. June approves and posts.`,
      { why: 'Two or three posts a week keeps orders coming, and having them ready means nobody is making pictures in the busy weeks.', gives: YES,
        done: ['8 posts, 4 stories and 2 Reel covers', 'A caption for each post', `The last call says "${last}"`, CHECKED],
        proof: 'The pictures and the captions.', proof_required: true, example: 'Monday a finished order, Wednesday a product, Friday a review: the page never shows two graphics side by side.', time: 'About 4 hours', resources: [...links, R.shop] }),
    dated(days[2], id, `${name}: full set, 3 of 3: ads, email and website`,
      'The main image cut for every other place it goes.',
      '1. Two ad pictures: 1080 x 1080 and 1080 x 1920.\n2. Email header, 1200 x 600.\n3. Website banner, 1920 x 800, and a 1080 x 1080 phone crop. It goes below the video on the homepage; the video never changes.\n4. Google post, 1200 x 900.\n5. No prices or discounts unless June gives them to you.\n6. Check each one on your phone, then attach them.',
      { why: 'Each place crops differently, so each needs its own file.', gives: YES,
        done: ['2 ad pictures, 1 email header, 1 banner with its phone crop, 1 Google post', 'Readable on a phone', CHECKED],
        proof: 'The 6 pictures.', proof_required: true, example: 'The main image recropped square for phones, the headline above the people.', time: 'About 2 hours', resources: [...links] }),
  ];

  const steps = [
    small('2027-01-07', "Valentine's Day", { id: 'valentines',
      show: 'wine glass gift sets, couples paint kits and couples shirts', look: 'black background, our hot pink, red hearts as the one decoration',
      last: 'Order by January 31', links: [page("Valentine's Day page", '/occasions/valentines-day-gifts-chicago.html')],
      first: 'If the frames are not finished, make this set first and turn it into the frames.',
      why: 'Valentine\'s orders are open now and close January 31, so this one goes first.', example: '"Made for two": a couples shirt set on a plain background, "Order by January 31" on the last story.' }),
    small('2027-01-13', 'Black History Month', { id: 'black-history-month',
      show: 'family, church and group shirts and custom artwork', look: 'black background with red, green and gold accents, and our pink logo',
      last: 'Order by February 14', links: [page('Black History Month page', '/occasions/black-history-month-shirts-chicago.html')],
      why: 'Families, churches and groups wear these all of February, so the pictures have to be out in January.', example: '"Wear your history": a group order laid out flat, colors bright, no faces.' }),
    small('2027-01-21', 'Senior night (spring sports)', { id: 'senior-night-spring',
      show: 'big head cutouts, senior posters and parent shirts', look: 'the team\'s own colors, with a stadium light or a ball as the one decoration',
      last: 'Order by April 17', links: [bigHeads],
      why: 'Parents plan senior night weeks ahead, and one big head can turn into an order for the whole team.', example: '"Their last home game": big heads held up in the stands, faces only with permission.' }),
    small('2027-01-25', 'Easter', { id: 'easter',
      show: 'family Easter shirts, kids tees, baskets and bags', look: 'soft pastels behind the frames, our pink as the main color, one spring flower or egg',
      last: 'Order by March 14',
      why: 'Easter is early this year, March 28, so orders close in the middle of March.', example: '"Matching for Easter": four family shirts in pastel colors, laid out by size.' }),
    small('2027-01-27', "Mother's Day", { id: 'mothers-day',
      show: 'mom and grandma shirts, photo gifts, mugs and totes', look: 'our pink with white, and one flower as the decoration',
      last: 'Order by April 25', links: [page("Mother's Day page", '/occasions/mothers-day-gifts-chicago.html')],
      why: 'Its posts start with our February 1 launch, so the set has to be ready before it.', example: '"Her favorite people, on her favorite shirt": a grandma shirt with the grandkids\' names (made-up names).' }),
    small('2027-02-08', 'Weddings', { id: 'weddings',
      show: 'Mr and Mrs glassware, bridesmaid gifts and bachelorette shirts', look: 'black and white with thin pink lines and one ring or ribbon',
      last: 'Tell us your wedding date', links: [page('Wedding and bachelorette page', '/occasions/wedding-bachelorette-chicago.html')],
      why: 'Couples order from spring to September, so this set works for months.', example: '"The whole bride tribe": a bachelorette set on hangers, names on the backs.' }),
    ...full(['2027-03-08', '2027-03-10', '2027-03-12'], 'Family reunions', { id: 'family-reunions',
      show: 'family reunion shirts, banners and bulk orders', look: 'bright summer colors, a family tree or cookout theme, our pink on the button',
      last: 'Order by August 17', starts: 'March 20', links: [designs('Family reunion designs', 'family-reunion')],
      why: 'One family can mean dozens of shirts in one order, and reunions run all summer, so they get a full set.', example: '"One family. One shirt. Every generation." over a real reunion order in three bright colors.' }),
    small('2027-03-16', 'Juneteenth', { id: 'juneteenth',
      show: 'family, festival and Greek organization shirts', look: 'red, black and green, with a star as the one decoration',
      last: 'Order by June 5', links: [page('Juneteenth page', '/occasions/juneteenth-shirts-chicago.html')],
      why: 'Festival and family groups order together, and they start planning in spring.', example: '"Freedom looks good on us": a group order folded in a stack, prints showing.' }),
    small('2027-03-17', "Father's Day", { id: 'fathers-day',
      show: 'dad shirts, photo mugs, engraved flasks and tumblers', look: 'black with our blue as the main color, a tool or a grill as the one decoration',
      last: 'Order by June 6',
      why: 'Father\'s Day and Juneteenth are a day apart, so both sets have to be ready before posts start on March 20.', example: '"Dad joke approved": a dad shirt and an engraved tumbler, side by side.' }),
    small('2027-03-29', 'Fourth of July', { id: 'july-4',
      show: 'family cookout and reunion shirts', look: 'red, white and our blue, one firework burst from the logo style',
      last: 'Order by June 20',
      why: 'Cookouts and reunions often fall on the same weekend, so this set sells group shirts twice.', example: '"Cookout crew": family shirts on a picnic table.' }),
    small('2027-06-22', 'Uniforms', { id: 'uniforms',
      show: 'staff shirts, polos, hoodies, caps and team shirts with names on the back', look: 'clean black, white and our blue; no holiday decoration',
      last: 'Get your team matching', links: [designs('Staff uniforms page', 'staff-uniforms')],
      why: 'One business can order 10 to 50 shirts and come back for every new hire. Never aimed at schools.', example: '"Get your team matching": a salon\'s black polos with the logo on the chest, one folded and one on a hanger.' }),
    small('2027-06-24', 'Senior night (fall sports)', { id: 'senior-night-fall',
      show: 'big head cutouts, senior posters and parent shirts', look: 'your spring senior night set, with football, volleyball and cheer in place of the spring sports',
      last: 'Order by September 17', links: [bigHeads], first: 'Start from your spring set, not from empty frames.',
      why: 'The spring set already works, so this is a quick change of photos and dates.', example: '"One last Friday night": a big head and a parent shirt in the same team colors.' }),
    small('2027-06-28', 'Chicago Marathon', { id: 'chicago-marathon',
      show: 'big head cutouts, runner support shirts and race signs', look: 'our blue and pink on black with a road or running shoe. Never use the race\'s own logo',
      last: 'Order by September 26', links: [bigHeads],
      why: 'Runners\' friends and families want to be easy to spot along the route.', example: '"Run, Tasha, run!": a big head on a stick next to a cheer sign (made-up name).' }),
    small('2027-07-13', 'Halloween', { id: 'halloween',
      show: 'witch squad shirts, group costume shirts and kids shirts', look: 'black and orange with our pink, one bat or pumpkin. No movie or cartoon characters',
      last: 'Order by October 17', links: [page('Halloween page', '/occasions/halloween-shirts-chicago.html')],
      why: 'Groups pick a theme early, and shirts are the easy costume.', example: '"Witch squad": five matching shirts on a line, names on the backs.' }),
    ...full(['2027-08-30', '2027-09-01', '2027-09-03'], 'Christmas', { id: 'christmas',
      show: 'family Christmas shirts, photo gifts and Santa sacks', look: 'red and green with our pink on the button, lights or a ribbon as the one decoration',
      last: 'Ask us about your date', starts: 'September 20', links: [page('Christmas page', '/occasions/christmas-shirts-chicago.html')],
      why: 'Christmas runs for months, so it gets a full set, finished before posts start on September 20.', example: '"Matching for the photo": a family set from baby to grandpa, laid out by the tree.' }),
  ];

  return {
    key: 'campaigns-2027',
    title: 'Campaign graphics 2027 (Ely)',
    summary: 'The pictures for every campaign this year, ready before each one starts. Most campaigns are a small set made from the master frames; family reunions and Christmas get a full set. Graduation has its own project.',
    first: FIRST, key_date: '2027-09-20', key_label: 'Christmas posts start', guide, steps,
  };
};
