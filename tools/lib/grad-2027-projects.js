'use strict';
/* Grad Era 2027: the graduation and prom campaign, February to June 2027,
 * split between the designer and the sales helper (owner, 2026-11-28: "Ely is
 * the lead on this project and the designer and Myra is the sales agent.
 * Create tasks where they work together and individually ... Myra doesn't
 * have much on her plate and she needs more guidance").
 *
 * Two projects of up to STEP_MAX steps each, built from the team's own plan
 * ("The Grad Era 2027", cut down to what people actually do). Steps marked
 * TOGETHER sit in BOTH projects on the same day, each saying what that person
 * brings and what they hand over. Steps are dated (`on`, a work day); the
 * offsets are counted from the project's first day, so a project made late
 * keeps the same spacing.
 *
 * Myra's project also has nine Challenge steps (owner, 2026-11-30: "add some
 * more challenging tasks to Myra ... she has the most opportunity ... I am still
 * involved in her work"): closing, packages, a target, testing, partners and a
 * group order run start to finish, each with a check-in with June. A project
 * made before they were written gets them from syncGradSalesSteps (server.js).
 *
 * The funnel pass (owner, 2026-11-30: "make sure tasks align with our funnel
 * ... add relevant tasks and remove redundant tasks"): every step now matches
 * what the system does by itself. Leads Myra finds go on Leads as "I found
 * this customer" (the automatic lead follow-ups skip them, so she follows them
 * up); her personal quote note comes after the automatic reminder, not on the
 * same day; "Text GRAD" is the first way to order on the flyer and posts; the
 * last day to order is the shop's 2 weeks before the ceremony. Added: Ely's
 * launch kit (ads, Instagram bio, the GRAD auto-reply) and Myra's test of the
 * whole funnel before Feb 1. Merged away: "The 8 questions" (now in the
 * practice call). Moved: the email pictures, to before the prom emails.
 *
 * Built by a factory so it can use task-projects.js's helpers without a
 * circular require. */

const fs = require('node:fs');
const path = require('node:path');

module.exports = function gradProjects({ step, res, R, RULES_DONE, workDaysBetween }) {
  const page = res('Graduation & Prom page on jtees.net', 'https://www.jtees.net/occasions/graduation-prom-chicago.html');
  const collection = res('Graduation designs in the online designer', 'https://design.jtees.net/collection.php?c=graduation');
  const stole = res('Graduation stole in the online designer', 'https://design.jtees.net/product.php?product_id=539');
  const bigHeads = res('Big head cutouts page', 'https://www.jtees.net/services/big-head-cutouts.html');
  const leads = res('Back office → Leads', '/admin/leads');
  const quotes = res('Back office → Quotes', '/admin/quotes');
  const library = res('Back office → Design library, hidden graduation designs', '/admin/design-library?shown=hidden&q=graduation');
  const chat = res('Back office → Team chat', '/admin/team-chat');
  const capcut = res('CapCut (free video editor)', 'https://www.capcut.com/');

  const guide = fs.readFileSync(path.join(__dirname, 'guides', 'grad-era-2027.md'), 'utf8');

  /* A dated step: `on` is the work day it is planned for. */
  const dated = (first) => (on, ...rest) => ({ ...step(workDaysBetween(first, on), ...rest), on });
  const twoHours = 'About 2 hours';
  const withRules = (list) => [...list, RULES_DONE];

  /* ── Together steps: one in each project, same day ──────────────────────── */

  const KICKOFF = '2027-01-04';
  const FLYER = '2027-01-14';   // was Jan 21 (ELY_EARLIER_REVISION)
  const FEB_REVIEW = '2027-02-25';
  const MAY_REVIEW = '2027-05-27';
  const WRAP = '2027-07-07';

  /* The funnel pass (owner, 2026-11-30: "make sure tasks align with our
     funnel ... add relevant tasks and remove redundant tasks"): two steps
     added, one merged away, one moved. FUNNEL_REVISION below carries the same
     changes to the projects made before it. */
  const LAUNCH_KIT = 'Launch kit for June: ads, Instagram bio and the GRAD auto-reply';
  const FUNNEL_TEST = 'Test the grad funnel from your own phone';
  /* The grad designs go live (owner, 2026-12-27: "add task for ely to go
     through and approve designs ... Site goes live Feb 1st"): the party kit
     builder shows live designs only. Three sittings, done a week ahead. */
  const APPROVE_SMALL = 'Approve the grad signs, buttons and fans';
  const APPROVE_STOLES = 'Approve the graduation stoles';
  const APPROVE_SHIRTS = 'Approve the graduation shirts';
  const APPROVE_HOW = (what) => `1. Open the Design library (link below): it lists the hidden graduation designs. Pick ${what} under Collection and press Filter artwork.\n2. Look at every design at full size. Check: the words are spelled right, nothing is cut off at the edge, the sample name, school and photo spots are there to change, and nobody's real name, face or school logo is left in it.\n3. Good ones: tick them (or "Select all on this page" after you have looked at each one) and press Switch on.\n4. A design that needs work: fix it now if it is quick. If not, leave it off and write its name and what is wrong in your note.\n5. If one will not switch on, the page says why. When it asks for a preview, open it, press "Prepare artwork preview", then switch it on.\n6. Not sure we may sell it (a school logo, a team, a brand)? Leave it off and ask June.\n7. When you finish, open the graduation designs in the online designer (link below) and check a few on your phone.`;
  const APPROVE_WHY = 'The graduation party kit builder opens to customers on Feb 1, and it only shows designs that are switched on. Most of our grad designs are still hidden.';
  const MERGED_8_QUESTIONS = 'The 8 questions for every grad lead';
  const EMAIL_PICTURES_ON = '2027-03-15';   // was Apr 1: prom emails start about Mar 20

  /* No schools (owner, 2026-12-26: "schools require different documentation
     that I dont have ... remove schools"): a school buying from us needs vendor
     paperwork the shop does not have, so Myra sells to families and parent-run
     groups instead: booster clubs, teams, churches, parent groups. The grad's
     school colors, mascot and ceremony date stay: they are the family's. Five
     steps renamed; NO_SCHOOLS_REVISION below carries the change to the projects
     made before it. */
  const OLD_FLYER_ELY = 'Together with Myra: school and group flyer';
  const FLYER_ELY = 'Together with Myra: parent group flyer';
  const OLD_FEB_POSTS = 'February posts: schools and early families';
  const FEB_POSTS = 'February posts: parent groups and early families';
  const OLD_FLYER_MYRA = 'Together with Ely: words for the school and group flyer';
  const FLYER_MYRA = 'Together with Ely: words for the parent group flyer';
  const OLD_GROUP_AB = 'Challenge: a second school email, to test which gets more replies';
  const GROUP_AB = 'Challenge: a second group email, to test which gets more replies';
  const OLD_LAUNCH = 'Launch: email the first 20 schools and groups';
  const LAUNCH = 'Launch: email the first 20 parent groups';
  const NO_SCHOOLS = 'Not schools: a school buying from us needs vendor paperwork the shop does not have.';

  /* ── Ely: lead and designer ─────────────────────────────────────────────── */

  const E_FIRST = KICKOFF;
  const e = dated(E_FIRST);
  const DESIGN = {
    key: 'graduation-2027',
    title: 'Grad Era 2027: lead and design (Ely)',
    summary: 'Ely leads the graduation and prom campaign and makes everything people see: designs, photos, posts, Reels and email graphics. Myra sells it. Marketing starts Monday, Feb 1; the season runs to June 30, and the last day to order for a June 30 ceremony is Wednesday, June 16. Steps marked "Together" are in Myra\'s project on the same day.',
    first: E_FIRST,
    key_date: '2027-02-01',
    key_label: 'Campaign launch',
    guide,
    steps: [
      e(KICKOFF, 'Together with Myra: campaign kickoff (30 minutes)',
        'Meet Myra in Team chat or a call, agree who does what, and leave with one shared list of dates.',
        '1. Read the campaign guide at the top of this page before the call.\n2. Open Team chat and start a message to Myra titled "Grad Era 2027".\n3. Go through the guide together: the products, the three calls to action, the dates.\n4. Agree how you hand work to each other: files go on the step in each project, questions go in your Team chat thread.\n5. Ask Myra what she found in December (school dates, past grad customers). You will use her school dates for the posts.\n6. Write the agreed dates in your step note.',
        {
          why: 'You lead this campaign. One short call now means Myra never waits on a design and you never design something she cannot sell.',
          gives: ['Myra\'s December research (school dates, past grad customers)', 'June\'s answers on anything you two cannot settle'],
          done: ['Kickoff held with Myra', 'Your Team chat thread "Grad Era 2027" exists', 'The agreed dates written in your note'],
          proof: 'A screenshot of the Team chat thread, or the dates in your note.',
          proof_required: false,
          example: 'Note: "Kickoff done. Myra sends the school date list by Jan 6. I send the flyer draft Jan 14. Weekly check-in in our thread every Monday."',
          time: '30 minutes',
          resources: [chat, page],
        }),
      e(KICKOFF, 'Grad product lineup: what we sell and what is missing',
        'Check every graduation product in the online designer and list what is missing, so June can add the new grad products before launch.',
        '1. Ask Myra for her cheat sheet in your Team chat thread: it says what customers ask about each product.\n2. Open the graduation designs, the stole and big heads (links below).\n3. For each product we push (family shirts, stoles, big heads, yard signs, banners and backdrops, prom send-off shirts, class-of skirts) write: is it live, how many templates it has, and one thing that would make it sell better (Myra\'s customer questions help here).\n4. List new grad products we should add (June says more are coming). For each: what it is, who buys it, and a link to an example.\n5. Attach the list. June decides what is added and sets every price.',
        {
          why: 'The campaign can only sell what customers can find. Gaps found now can be filled before Feb 1; gaps found in May cost sales.',
          gives: ['Myra\'s cheat sheet', 'June\'s decision on new products and their prices'],
          done: ['Every grad product checked: live or not, template count, one improvement', 'A list of new products to add, with examples', 'No prices invented: prices are June\'s'],
          proof: 'The lineup list (a document or a picture of a table).',
          proof_required: true,
          example: '"Stoles: live, 14 layouts. Add 3 layouts with no photo for schools that do not allow photos. New product idea: graduation cap toppers, bought by 8th graders, example link..."',
          time: twoHours,
          resources: [collection, stole, bigHeads],
        }),
      e('2027-01-05', 'The campaign look: headline, colors, fonts, hero sketch',
        'Settle the look every piece will share, and get June\'s yes before you build anything from it.',
        '1. Headline: start from the team\'s line "Their Moment. Your Pride." Write it and two supporting lines.\n2. Colors: black and gold for graduation, with June\'s pink logo on every piece so it still reads as June\'s.\n3. Pick one headline font and one script font for the whole campaign.\n4. Sketch the hero: a family in matching grad shirts, the grad in a stole, a yard sign or banner behind them.\n5. Attach it all on one page and send June the link in Team chat.',
        {
          why: 'Every post, email, ad and the website are built from this. A yes now saves redoing twenty pieces later.',
          gives: ['June\'s yes or changes'],
          done: withRules(['Headline and two supporting lines', 'Colors and the two fonts', 'A rough hero sketch', 'June\'s yes recorded in your note']),
          proof: 'The one-page look and the sketch.',
          proof_required: true,
          example: '"Their Moment. Your Pride." in a heavy gold sans over a black band, "Class of 2027" in script, pink June\'s logo top center.',
          time: twoHours,
          resources: [page],
        }),
      e('2027-01-05', 'Photo and video shot list for June',
        'June photographs the real samples in the shop. Tell her exactly what to shoot, so the posts, page and ads show our own work.',
        '1. List 10 photos: the family shirt set laid out, a stole close-up, a stole on a hanger, big heads on sticks, a yard sign outside, a banner, the prom squad set, a class-of skirt, the press opening on a grad shirt, a bag of named shirts ready for pickup.\n2. List 6 short video clips (5 to 10 seconds, phone held upright): the press lifting, peeling a transfer, folding a family set, a stole being unrolled, big heads being cut, a finished order in a bag.\n3. For each, say the angle and the background (plain, light, no clutter, no dust).\n4. Attach the list and send it to June in Team chat.',
        {
          why: 'Our own photos sell better than stock and are allowed everywhere. The Reels in February need clips June has to film first.',
          gives: ['The photos and clips, uploaded by June to this project\'s Files'],
          done: ['10 photos and 6 clips listed, each with angle and background', 'Sent to June'],
          proof: 'The shot list.',
          proof_required: true,
          example: '"Clip 1: the press opening on a black grad shirt, gold print, filmed from the side at table height, 6 seconds."',
          time: '1 hour',
          resources: [page],
        }),
      e('2027-01-06', APPROVE_SMALL,
        'Look at every hidden grad yard sign, button and fan, and switch on the ones that are ready to sell.',
        APPROVE_HOW('"Graduation Yard Signs", then "Graduation Buttons", then "Graduation Fans"'),
        {
          why: APPROVE_WHY,
          gives: ['A yes or no on anything you are not sure about'],
          done: withRules(['Every hidden grad sign, button and fan looked at', 'Good ones switched on', 'The rest listed with what is wrong']),
          proof: 'How many you switched on, and the ones you sent back with why.',
          proof_required: true,
          example: '"Switched on 21 signs, 38 buttons, 14 fans. Off: button 12, the school name is cut off on the right."',
          time: twoHours,
          resources: [library, collection],
        }),
      e('2027-01-06', 'Four graduation family shirt designs',
        'Four designs families can pick and change in the online designer, each with the grad\'s name and year as their own text.',
        '1. "Proud Family of a Class of 2027 Graduate" with the grad\'s name.\n2. A role design: one layout, a line per shirt (Proud Mom, Proud Dad, Proud Grandma, Little Brother).\n3. A photo shirt with space for the grad\'s photo, name and school.\n4. A bold "Class of 2027" design with the school name, in two colors.\n5. Build each in Affinity with names, years and school as separate text layers (the designer makes those editable).\n6. Check each on a white, a black and a gold shirt.\n7. Attach the Affinity file and an SVG plus 300 dpi PNG of each.',
        {
          why: 'Families who start from a design they like order the same day. These four cover most grad family orders.',
          gives: ['June\'s yes, then June adds them to the designer'],
          done: withRules(['4 designs with editable name, year and school', 'Checked on white, black and gold shirts', 'Affinity file plus SVG and PNG for each']),
          proof: 'The 4 designs.',
          proof_required: true,
          example: 'Role design: "THE JOHNSON CREW" across the chest, "Class of 2027" under it, then one line per shirt: "Proud Mom", "Proud Dad", "Proud Grandma".',
          time: twoHours,
          resources: [collection],
        }),
      e('2027-01-07', 'Prom send-off designs',
        'Three prom send-off designs and one send-off sign layout, in prom colors the family can change.',
        '1. "Prom Squad" shirt with the year on the sleeve (see the pink and gold set on the page).\n2. "Prom Mom" and "Prom Dad" shirts that match it.\n3. A send-off design with the couple\'s names and the date.\n4. A yard sign layout: "[Name]\'s Prom Send-Off" with a photo spot.\n5. Names, dates and years as separate text layers.\n6. Attach Affinity files plus SVG and PNG.',
        {
          why: 'Prom send-offs come before graduation and bring the same families back in May. They are an easy second order.',
          gives: ['June\'s yes'],
          done: withRules(['3 shirt designs and 1 sign layout', 'Editable names, dates and years', 'Affinity file plus SVG and PNG for each']),
          proof: 'The 4 designs.',
          proof_required: true,
          example: '"Prom Squad" in pink script, "2027" in gold on the left sleeve, matching "Prom Mom" in gold script.',
          time: twoHours,
          resources: [page],
        }),
      e('2027-01-08', APPROVE_STOLES,
        'Look at every hidden stole design and switch on the ones that are ready to sell.',
        APPROVE_HOW('"Graduation Stoles"'),
        {
          why: APPROVE_WHY,
          gives: ['A yes or no on anything you are not sure about'],
          done: withRules(['Every hidden stole looked at, both sides', 'Good ones switched on', 'The rest listed with what is wrong']),
          proof: 'How many you switched on, and the ones you sent back with why.',
          proof_required: true,
          example: '"Switched on 131 stoles. Off: 9, the photo spot covers the name."',
          time: 'About 3 hours',
          resources: [library, collection],
        }),
      e('2027-01-11', 'Kindergarten and 8th grade designs',
        'Three designs for the younger grads: kindergarten, 8th grade, and a class-of skirt or denim layout.',
        '1. Kindergarten: "Class of 2039" (the year they finish high school) with the child\'s name.\n2. 8th grade: "8th Grade Graduate, Class of 2027" with the name and school.\n3. A class-of layout for skirts and denim: name, "Class of", year down the panels (see the skirts on the page).\n4. Separate text layers, checked on white and the school colors.\n5. Attach Affinity files plus SVG and PNG.',
        {
          why: 'Kindergarten and 8th grade families order early and in groups; they are half our grad photos.',
          gives: ['June\'s yes'],
          done: withRules(['3 designs with editable text', 'Affinity file plus SVG and PNG for each']),
          proof: 'The 3 designs.',
          proof_required: true,
          example: '"Class of 2039" in bright block numbers with "Maya" in script above, for a kindergarten tee.',
          time: twoHours,
          resources: [page, collection],
        }),
      e('2027-01-11', 'Yard sign, banner and backdrop layouts',
        'Layouts for the signs families put outside and the banners and backdrops for the party, ready for when they switch on in the designer.',
        '1. Three yard signs (24 x 18): "Congratulations [Name], Class of 2027", a photo sign, and a school-colors sign.\n2. Two banners (2 x 6 ft): a party banner with the name and photo, and a "Congrats Grad" banner with no name, for a team or group party.\n3. One photo backdrop (8 x 8 ft): a repeating pattern of the name and year, for photos at the party.\n4. Names, years, photos and school colors as their own layers.\n5. Attach Affinity files plus PDF.',
        {
          why: 'A yard sign and a banner turn a $30 shirt order into a $150 family order. June switches banners and backdrops on before the season.',
          gives: ['June\'s yes and the sizes we sell'],
          done: withRules(['3 yard signs, 2 banners, 1 backdrop', 'Editable layers', 'Affinity file plus PDF for each']),
          proof: 'The 6 layouts.',
          proof_required: true,
          example: 'Yard sign: black background, gold "CONGRATULATIONS", the grad\'s name in white, "Class of 2027" under it, school logo spot bottom right.',
          time: twoHours,
          resources: [res('Banners and signs page', 'https://www.jtees.net/services/banners-signs.html')],
        }),
      e('2027-01-12', APPROVE_SHIRTS,
        'Look at every hidden grad shirt design and switch on the ones that are ready to sell.',
        APPROVE_HOW('"Graduation Shirts"'),
        {
          why: APPROVE_WHY,
          gives: ['A yes or no on anything you are not sure about'],
          done: withRules(['Every hidden grad shirt looked at', 'Good ones switched on', 'The rest listed with what is wrong', 'June told in Team chat that the grad designs are ready for Feb 1']),
          proof: 'How many you switched on, and the ones you sent back with why.',
          proof_required: true,
          example: '"Switched on 230 shirts. Off: 17, list attached. June, the grad designs are ready for the kit."',
          time: 'About 4 hours, over two days if you need it',
          resources: [library, collection],
        }),
      e(FLYER, FLYER_ELY,
        'Myra writes what parent groups (booster clubs, teams, churches) need to know; you turn it into a one-page flyer and an email picture.',
        '1. Get Myra\'s words from your Team chat thread (she writes them on her step today).\n2. Design a one-page flyer (8.5 x 11) and a 1200 x 1500 picture for emails.\n3. Show: family and team shirts with names, stoles, yard signs, big heads; "No minimum"; how to order, in this order: "Text GRAD to (773) 900-4592" (the grad questions come back by text at once), jtees.net/graduation, or call (773) 900-4592.\n4. Put a QR code to jtees.net/graduation on the flyer, for the copies groups print and hand out.\n5. No prices unless June gives them to you.\n6. Send both to Myra and June.',
        {
          why: `Booster clubs, teams and churches plan in January and February. Myra needs something to send them on Feb 1, and "Text GRAD" is the one way to order that answers them at once, any time of day. ${NO_SCHOOLS}`,
          gives: ['Myra\'s words', 'June\'s yes'],
          done: withRules(['A one-page PDF flyer and a 1200 x 1500 email picture', '"Text GRAD to (773) 900-4592" and a QR code to jtees.net/graduation on it', 'Sent to Myra and June']),
          proof: 'The flyer PDF and the picture.',
          proof_required: true,
          example: 'Top: "Celebrate the Class of 2027". Middle: four photos with one line each. Bottom: "Text GRAD to (773) 900-4592, or order at jtees.net/graduation. No minimum." and the QR code.',
          time: twoHours,
          resources: [chat, page],
        }),
      e('2027-01-14', 'Campaign hero, website banner, email header and ad pictures',
        'The hero from your sketch, cut for every place it goes.',
        '1. Hero 1920 x 1080 from June\'s photos (or licensed stock if a photo is missing): a family in matching grad shirts.\n2. Website banner 1920 x 800 and a 1080 x 1080 phone crop.\n3. Email header 1200 x 600.\n4. Ad pictures 1080 x 1080 and 1080 x 1920.\n5. Check each on a phone: every word readable.',
        {
          why: 'One picture everywhere makes the campaign easy to recognise. Each place crops differently, so each needs its own file.',
          gives: ['June\'s photos in this project\'s Files'],
          done: withRules(['Hero, 2 banner sizes, email header, 2 ad sizes', 'Photo license or permission noted']),
          proof: 'The 6 files.',
          proof_required: true,
          example: 'Four family members in black and gold "Proud Family" shirts, the grad in a stole in the middle, headline above, pink logo top center.',
          time: twoHours,
          resources: [page],
        }),
      e('2027-01-15', LAUNCH_KIT,
        'Everything June needs to switch on for Feb 1 besides the posts: the Instagram bio, the automatic answer to a "GRAD" DM, and the ads, ready for her to turn on. You never post or spend.',
        '1. Instagram bio: write the line and the link, for example "Grad shirts, stoles and big heads, made in Lakeview. Text GRAD to (773) 900-4592" and jtees.net/graduation. Make a "GRAD" story highlight cover in the campaign look.\n2. The automatic Instagram answer: copy "The Instagram GRAD answer" from the campaign guide (change it only if June asks), so June can paste it into Meta Business Suite\'s automatic replies for the word GRAD. Instagram DMs are answered by hand until she does.\n3. Two Meta ads from your Jan 14 ad pictures, each a picture plus a caption of 2 short lines and "Learn more" to jtees.net/graduation: one family shirts and a stole, one big heads and prom send-offs.\n4. A Google search ad: 3 headlines (30 characters at most) and 2 descriptions (90 at most), sending people to jtees.net/graduation.\n5. No prices, discounts or dates June has not given you.\n6. Attach it all on one page and send June the link in Team chat. June sets the budget and switches each one on.',
        {
          why: 'Feb 1 is also the day the ads can start and families start typing GRAD. A kit that is ready lets June switch everything on in ten minutes, and the ad pictures you made yesterday get used.',
          gives: ['June\'s yes, the ad budget and the switch-on (hers)'],
          done: withRules(['Bio line, link and a GRAD highlight cover', 'The GRAD auto-reply words for Instagram', '2 Meta ads and 1 Google search ad, all pointing to jtees.net/graduation', 'Nothing posted, switched on or paid for by you']),
          proof: 'The one-page kit.',
          proof_required: true,
          example: 'Meta ad 2: the big head picture, "Their face, two feet tall, at the ceremony. Big heads and prom send-offs made in Lakeview." Learn more → jtees.net/graduation. Google headline: "Graduation Shirts Chicago".',
          time: twoHours,
          resources: [page, bigHeads],
        }),
      e('2027-01-15', 'The graduation page: photos and a phone check',
        'Check how the graduation page and the grad designs in the online designer look, on your phone, and send June the photos and fixes that would make them sell better. Myra tests the buttons and the GRAD text on Jan 28.',
        '1. Open the page on your phone and on a computer.\n2. Open the graduation designs in the online designer (link below): are your January designs there? Open one and change the name: does it change?\n3. Check the class years in the questions at the bottom ("Class of 2027", "Class of 2039") are this season\'s.\n4. Is the first photo the best grad photo we have? Send a better one if you have it (1200 px wide, no faces without permission).\n5. List up to 6 gallery photos from June\'s new shots to swap in.\n6. Note anything that looks broken or hard to read.\n7. Attach the photos and the list; June asks Claude to update the page.',
        {
          why: 'Every ad, post, email and the Instagram bio link point to this page, and families design from the grad designs. It is the shop window for the whole season.',
          gives: ['Nothing'],
          done: ['Checked on a phone and a computer', 'Your designs checked in the online designer', 'A list of photo swaps and fixes, with the photos attached'],
          proof: 'The list and photos.',
          proof_required: true,
          example: '"Swap the first photo for June\'s family set photo (attached). Gallery: replace the 2023 yard sign with the new 2027 one. The kindergarten design is not in the designer yet."',
          time: '1 hour',
          resources: [page, collection],
        }),
      e('2027-01-19', 'Eight flat product mockups',
        'One clean product picture for each thing we sell this season, 1080 x 1350.',
        '1. Family shirt set (adult, kid, toddler).\n2. Stole.\n3. Big heads.\n4. Yard sign.\n5. Banner.\n6. Prom squad set.\n7. Class-of skirt.\n8. A team shirt with a name on the back, for a group order.\nPlain background, print easy to read, logo small in a corner. Use June\'s photos where they exist.',
        {
          why: 'Lifestyle pictures stop the scroll; flat mockups show exactly what people get. Posts, emails and the page use these.',
          gives: ['June\'s product photos'],
          done: withRules(['8 mockups at 1080 x 1350, one per product above', 'Only products we sell']),
          proof: 'The 8 mockups.',
          proof_required: true,
          example: 'A black stole flat on cream, the grad\'s photo at the top, "Class of 2027" down one side, logo bottom left.',
          time: twoHours,
          resources: [page, stole],
        }),
      e('2027-02-01', FEB_POSTS,
        'Eight feed posts and four stories for February, saved as drafts in COS for June to approve.',
        '1. Two posts a week: one lifestyle, one product.\n2. February is for booster clubs, teams, churches and early planners: family and team shirts, senior night, stoles.\n3. Caption: what it is, one detail, one call to action ("Text GRAD to (773) 900-4592" or "Get your grad quote at jtees.net/graduation"), 3 to 5 local hashtags.\n4. Four stories: two finished orders, one "how it works", one "order early".\n5. Save all as drafts in COS. June approves and posts.\n6. Pick your best post of the month and size it 1200 x 900 for the shop\'s Google profile, with "Order online" to jtees.net/graduation. Attach it; June posts it there.',
        {
          why: 'Posting starts with the launch on Feb 1 and keeps the page in front of families before they start shopping in March. The Google post reaches people searching "graduation shirts near me".',
          gives: ['Your COS login'],
          done: withRules(['8 posts and 4 stories with captions', 'Saved as drafts in COS', 'One post sized for the Google profile']),
          proof: 'The pictures and a screenshot of the drafts.',
          proof_required: true,
          example: '"Their moment. Your pride. Family shirts, stoles and yard signs for the Class of 2027, printed in our Lakeview shop. Get your grad quote at jtees.net/graduation #chicagograd #classof2027 #chicagosmallbusiness"',
          time: twoHours,
          resources: [R.cos, page],
        }),
      e('2027-02-10', 'Two Reels from June\'s clips',
        'Two short vertical videos (15 to 30 seconds) from the clips June filmed.',
        '1. Edit in CapCut (free): use its auto captions so the video works with the sound off.\n2. Reel 1: "How a grad shirt is made": press, peel, fold, bag.\n3. Reel 2: "The family set": the shirts laid out one by one, then the stole.\n4. First 2 seconds must show the product. End on "jtees.net/graduation".\n5. A voice-over from ElevenLabs is fine; a trending sound with captions often works better.\n6. Export 1080 x 1920 and attach.',
        {
          why: 'Reels reach people who do not follow us yet. Real shop footage shows we really make it here.',
          gives: ['June\'s clips'],
          done: withRules(['2 Reels, 1080 x 1920, 15 to 30 seconds', 'Captions burned in', 'Product in the first 2 seconds']),
          proof: 'The 2 videos.',
          proof_required: true,
          example: 'Reel 1 caption on screen: "POV: your grad\'s family shirts being made" over the press opening, then "Order at jtees.net/graduation".',
          time: twoHours,
          resources: [capcut],
        }),
      e(FEB_REVIEW, 'Together with Myra: February review (30 minutes)',
        'Look at February\'s numbers with Myra and change one thing for March.',
        '1. Before the call, ask Myra for her numbers: groups contacted, replies, quotes, orders.\n2. Bring yours: which posts got the most likes, saves and shares.\n3. Agree one change for March (a different photo, a different offer to ask June about, a different group to contact).\n4. Write it in your note and in your Team chat thread.',
        {
          why: 'A campaign improves only if someone looks at what worked. One change a month is enough.',
          gives: ['Myra\'s numbers', 'The post numbers from COS'],
          done: ['Review held', 'One change for March written down'],
          proof: 'The note with the numbers and the change.',
          proof_required: false,
          example: '"Feb: 40 groups contacted, 6 replies, 3 quotes, 1 order. Best post: the stole close-up. March: more stole posts; Myra follows up the 3 quotes."',
          time: '30 minutes',
          resources: [chat],
        }),
      e('2027-03-01', 'March and April posts: families and prom',
        'Ten feed posts, six stories and two Reels for March and April, when families and prom shoppers order.',
        '1. Mix: family shirt sets, stoles, big heads, yard signs, prom send-offs.\n2. One post a week names a ceremony window from Myra\'s school date list ("Ceremony in late May? Order by late April").\n3. Two Reels: the prom send-off set, and big heads being cut.\n4. Save as drafts in COS.\n5. As in February, size your best post of each month 1200 x 900 for the shop\'s Google profile, with "Order online" to jtees.net/graduation. Attach them; June posts them there.',
        {
          why: 'March to April is when families decide. Posts that name their ceremony get them to act now instead of later.',
          gives: ['Myra\'s school date list'],
          done: withRules(['10 posts, 6 stories and 2 Reels', 'Saved as drafts in COS', 'One post a month sized for the Google profile']),
          proof: 'The pictures, videos and a screenshot of the drafts.',
          proof_required: true,
          example: '"Prom send-off this spring? Squad shirts, Prom Mom shirts and a sign for the driveway, all in your colors. Text GRAD to (773) 900-4592."',
          time: twoHours,
          resources: [R.cos, page],
        }),
      e(EMAIL_PICTURES_ON, 'Graduation email pictures',
        'Pictures for the prom email and the three graduation emails, ready before the prom email goes out around March 20.',
        '1. Prom (from about March 20): the send-off set.\n2. Early April: "Plan the whole day" (family set, stole, yard sign).\n3. Early May: "Ceremony coming up? Order this week" with big heads and banners, and "the last day for a late-May ceremony is May 14".\n4. June: last call, "The last day to order for a June 30 ceremony is June 16".\n5. Each: a 1200 x 600 header and two 600 x 600 product pictures, and "Text GRAD to (773) 900-4592" under the button.\n6. Attach; June or Claude builds the emails in Brevo.',
        {
          why: 'Email reaches every past customer at once and is our cheapest sale. Prom emails start first, about March 20, so the pictures must be ready before then.',
          gives: ['June\'s yes'],
          done: withRules(['4 email headers and 8 product pictures', 'The last day to order on the May and June emails']),
          proof: 'The 12 pictures.',
          proof_required: true,
          example: 'June header: black and gold, "Last call for grad shirts", "Order by Wednesday, June 16".',
          time: twoHours,
          resources: [page],
        }),
      e('2027-04-28', 'May and June posts: order-by countdown',
        'Eight posts and eight countdown stories from May to the last day to order, June 16.',
        '1. Posts: finished grad orders (with permission), family sets, big heads at ceremonies.\n2. Countdown stories, each naming a last day from Myra\'s last-day-to-order list (2 weeks before the ceremony): "Late-May ceremony? Order by May 14", "Early-June ceremony? Last week to order", "June 30 ceremony? Order by June 16", "Last day: June 16".\n3. Every countdown names the date. Nothing promises a date we have not checked.\n4. Save as drafts in COS.\n5. As before, size your best post of May and of June 1200 x 900 for the shop\'s Google profile, with "Order online" to jtees.net/graduation. Attach them; June posts them there.',
        {
          why: 'Most grad orders come in the last weeks. A countdown turns "later" into "now".',
          gives: ['Photos of finished orders June sends', 'Myra\'s last-day-to-order list'],
          done: withRules(['8 posts and 8 countdown stories', 'June 16 on the last-day pieces', 'Saved as drafts in COS', 'One post a month sized for the Google profile']),
          proof: 'The pictures and a screenshot of the drafts.',
          proof_required: true,
          example: 'Story: "LAST WEEK to order for June ceremonies" over a family set, "jtees.net/graduation" at the bottom.',
          time: twoHours,
          resources: [R.cos],
        }),
      e(MAY_REVIEW, 'Together with Myra: mid-season review (30 minutes)',
        'Check what is selling with Myra and put the last three weeks into it.',
        '1. Myra brings open quotes and orders; you bring the best posts.\n2. Which product sold most? Make two more posts about it.\n3. Which groups have ceremonies after June 1? Myra contacts them; you make one post for them.\n4. Write the plan in your note.',
        {
          why: 'The last three weeks decide the season. Put them into what is already selling.',
          gives: ['Myra\'s open quotes and orders'],
          done: ['Review held', 'The plan for the last weeks written down'],
          proof: 'The note.',
          proof_required: false,
          example: '"Stoles sold best (22). Two more stole posts this week. Myra calls the 5 open stole quotes."',
          time: '30 minutes',
          resources: [chat],
        }),
      e(WRAP, 'Together with Myra: wrap-up and the holiday playbook',
        'Write down what worked so Holiday 2027 starts from it.',
        '1. With Myra, list: what sold, the best 5 posts, the best messages, what took too long.\n2. Keep the designs and files that worked in one folder and say where it is.\n3. Write a one-page "next time" list: start dates, products, what to skip.\n4. Attach it; June uses it to plan the holidays.',
        {
          why: 'This campaign is the model for every season after it. Writing it down now saves a month of planning next time.',
          gives: ['Myra\'s numbers'],
          done: ['One-page "next time" list', 'Where the files are'],
          proof: 'The one-page list.',
          proof_required: true,
          example: '"Next time: start group outreach in January, not February. Stoles and big heads sold best. Skip TikTok posts; Instagram brought the leads."',
          time: '1 hour',
          resources: [chat],
        }),
    ],
  };

  /* ── Myra: sales ────────────────────────────────────────────────────────── */

  const M_FIRST = '2026-12-07';
  const m = dated(M_FIRST);
  const SALES = {
    key: 'graduation-2027-sales',
    title: 'Grad Era 2027: sales (Myra)',
    summary: 'Myra sells the graduation and prom season: parent groups (booster clubs, teams, churches) from February, families from March, order-by reminders in May and June. December is research and practice. Ely leads the campaign and makes the designs; steps marked "Together" are in Ely\'s project on the same day. The last day to order for a June 30 ceremony is Wednesday, June 16.',
    first: M_FIRST,
    key_date: '2027-02-01',
    key_label: 'Campaign launch',
    guide,
    steps: [
      m(M_FIRST, 'Learn the grad products and write your cheat sheet',
        'Open every graduation product we sell and write a one-page cheat sheet in your own words, so you can answer any customer without looking things up.',
        `1. Read the campaign guide at the top of this page.\n2. Open the graduation page on jtees.net and read it all, including the questions at the bottom.\n3. Open the stole in the online designer. Click a layout, change the name, and look at the price.\n4. Open big head cutouts. Read "How it works" and note the sizes and packs.\n5. Open the graduation designs and look at 10 of them.\n6. Write your cheat sheet: for each product (family shirts, stoles, big heads, yard signs, banners and backdrops, prom send-off shirts, class-of skirts): what it is, who buys it, how they order it (online or quote), and one question customers ask.\n7. Add the four ways a family reaches us, from "The three calls to action" in the guide: the quote form on the page, a call, a text that says GRAD (it gets the grad questions back by itself), and the online designer. Write what you do for each one.\n8. Attach it. Write any question you could not answer in your note; June answers it.`,
        {
          why: 'Customers buy from someone who knows the products and how they reach us. With this sheet you can answer most grad questions in a minute.',
          gives: ['Answers to the questions in your note'],
          done: ['A cheat sheet covering all 7 products', 'The four ways a family reaches us, and what you do for each', 'Your open questions written in your note'],
          proof: 'The cheat sheet.',
          proof_required: true,
          example: '"Stoles: printed with the grad\'s photo, name, school and year. Bought by parents and by grads. Order online in the designer. Customers ask: can it have two photos? (Ask June.)"',
          time: twoHours,
          resources: [page, stole, bigHeads, collection],
        }),
      m('2026-12-09', 'Practice quote: a family graduation order',
        'Build a practice quote for a made-up family, saved as a DRAFT, to learn how grad quotes work before real customers arrive.',
        '1. Go to Quotes and start a new quote. Customer: "Practice Family", no email and no phone, so nothing is sent.\n2. Add 6 black tees with a 1-color gold front print (the family shirts).\n3. Add a stole.\n4. Add a yard sign as an OPTIONAL item, so the customer can tick it or leave it.\n5. Save as a DRAFT. Do not send it.\n6. Take a screenshot and write the total in your note.\n7. Write down anything that confused you.',
        {
          why: 'Most grad orders are a family set plus extras. The optional item lets a customer add the yard sign or banner themselves, which raises the order without a hard sell.',
          gives: ['June checks your draft and tells you what to change'],
          done: ['A draft quote with 6 shirts, a stole and an optional yard sign', 'Not sent', 'The screenshot and total in your note'],
          proof: 'The screenshot of the draft.',
          proof_required: true,
          example: 'Note: "Practice quote PRACT-01 saved as a draft. Total $X with the yard sign ticked. I was not sure which shirt to pick for the gold print."',
          time: '1 hour',
          resources: [quotes],
        }),
      m('2026-12-11', 'Graduation and prom dates for 40 schools',
        'A list of 2027 graduation and prom dates for 40 Chicago-area schools. Ely uses it for posts; you use it to remind each group of its last day to order.',
        '1. Make a sheet with columns: school, type (kindergarten, 8th grade, high school, college), city or neighborhood, ceremony date, prom date, where you found it (link).\n2. Start with high schools on the North Side and near Lakeview, then Catholic and charter high schools, then the big colleges (Loyola, DePaul, UIC, Northwestern, Columbia College).\n3. Search "[school name] graduation 2027" and the school calendar page. If 2027 is not out yet, write last year\'s date and "2026 date".\n4. Add 10 elementary schools with 8th grade graduations.\n5. Stop at 40 rows. Attach the sheet.',
        {
          why: 'Every school has its own date. Knowing them lets us tell each family and group exactly when to order, which is the strongest reason to order now.',
          gives: ['Nothing'],
          done: ['40 schools with ceremony date (or last year\'s) and a source link', 'Prom date where you found one'],
          proof: 'The sheet.',
          proof_required: true,
          example: '"Lake View High School | high school | Lakeview | June 2027 (2026 date: June 11) | prom May 2027 | cps.edu link"',
          time: twoHours,
          resources: [],
        }),
      m('2026-12-14', 'Past graduation customers',
        'Find everyone who bought graduation or prom items from us before, so June can invite them back first.',
        '1. In Quotes, search for: grad, graduation, class of, senior, prom, stole, big head.\n2. For each customer found, write: name, what they ordered, the month and year, and whether they have an email.\n3. Note repeat customers and anyone with a younger child who graduates in 2027 (8th grade then high school, for example).\n4. Do not message anyone yet. Attach the list for June.',
        {
          why: 'A past customer is the easiest sale there is. Families with more than one child graduate again, and they already trust us.',
          gives: ['June adds them to a "Grad 2027" email list in Brevo'],
          done: ['A list of past grad and prom customers with what they bought and when', 'Nobody contacted yet'],
          proof: 'The list.',
          proof_required: true,
          example: '"Tanya R. | 8 family shirts + yard sign | May 2025 | has email | daughter was 8th grade in 2025, so high school in 2029"',
          time: twoHours,
          resources: [quotes],
        }),
      m('2026-12-16', 'Forty schools and groups to contact',
        'A list of 40 booster clubs, teams, churches and parent groups that order graduation shirts, each with a way to reach them that is allowed.',
        `1. ${NO_SCHOOLS}\n2. Find groups with the Leads page\'s Find button ("Booster clubs and parent groups", "Churches and faith groups") or your own web search: booster clubs, sports teams, parent groups, churches that hold a graduate Sunday, fraternities and sororities at the colleges. Dance studios wait for prom in March.\n3. For each: name, who to contact (role), their email or website contact form, and why they would order.\n4. Rule: never call or text a phone number you found online. Email and contact forms only.\n5. Put each one on Leads: Add a lead, choose "I found this customer", and give their email or contact page. That makes it your lead, and the system never sends a lead you found its automatic "following up on your request" message, because they never asked us for anything. You follow these up yourself.\n6. Attach the list.`,
        {
          why: 'One group order can be 50 to 200 shirts. Groups decide in January and February, so the list must be ready before the Feb 1 launch.',
          gives: ['Nothing'],
          done: ['40 groups with a contact role and an email or contact form', 'No schools', 'Each added on Leads as "I found this customer"', 'No phone numbers from the web used'],
          proof: 'The list.',
          proof_required: true,
          example: '"St. Andrew Parish | youth minister | email from the parish site | holds Graduate Sunday in June, could order shirts for all grads | added on Leads as found"',
          time: twoHours,
          resources: [leads],
        }),
      m('2026-12-18', 'Your grad message scripts',
        'Four short messages you will use all season, written in your words from the examples in the guide, with June\'s yes.',
        '1. Read the four examples in the campaign guide: the DM and chat reply, the quote follow-up, the parent group email, and the phone call guide.\n2. Rewrite each in your own words. Keep it short and friendly; always end with one clear next step.\n3. Your DM and chat reply also answers families who texted GRAD: they already got the grad questions by text, so thank them and ask only for what they left out.\n4. Your quote follow-up goes 2 work days after the system\'s own reminder (it sends one 3 days after a quote), so it must not repeat it: make it personal and name their last day to order.\n5. Check each against the rules: turnaround 5 to 10 business days for small orders and 7 to 14 for larger ones, pickup by appointment in Lakeview, no free shipping, never promise a date before checking.\n6. Attach them and send June the link in Team chat for her yes.',
        {
          why: 'Good replies sent fast win most grad orders. Scripts let you answer in a minute without forgetting the important questions.',
          gives: ['June\'s yes or changes'],
          done: withRules(['4 scripts in your own words', 'Each ends with one next step', 'June\'s yes in your note']),
          proof: 'The 4 scripts.',
          proof_required: true,
          example: 'DM reply: "Congrats to your grad! We would love to help. What is the grad\'s name, school colors and ceremony date, and what are you thinking: family shirts, a stole, a yard sign? I will send you a quote today."',
          time: twoHours,
          resources: [],
        }),
      m('2026-12-21', 'Challenge: three other grad shops, and why families should pick us',
        'Look at how three other Chicago print shops sell graduation shirts, from their websites only, and write five true reasons a family should order from us.',
        `1. Search "graduation shirts Chicago" and "custom grad shirts near me". Pick three local print shops (not big online stores).\n2. From their websites only, write for each: what they make for graduation, their minimum order, whether you can design online, the turnaround they state, and how you order.\n3. Never contact them and never pretend to be a customer.\n4. Compare with us: the online designer, no minimum, stoles and big heads, school colors matched, pickup by appointment in Lakeview.\n5. Write five short "why us" lines. Each must be true and something a family cares about.\n6. Attach it and post the five lines in your Team chat thread for June.`,
        {
          why: 'When a family says "I found it somewhere else", you need a calm, true answer. Knowing what others offer tells you what to lead with.',
          gives: ["June's yes on your five lines"],
          done: withRules(['Three shops compared, from their websites only', 'Five "why us" lines, all true', 'Nobody contacted or misled']),
          proof: 'The comparison and the five lines.',
          proof_required: true,
          example: '"No minimum: one shirt for the grad or 200 for the class." "Design it yourself online and see it before you buy."',
          time: twoHours,
          resources: [page, collection],
        }),
      m(KICKOFF, 'Together with Ely: campaign kickoff (30 minutes)',
        'Meet Ely, who leads the campaign, agree who does what, and give him your December research.',
        '1. Bring your school date list and past customer count.\n2. Go through the guide together: products, the three calls to action, the dates.\n3. Agree how you hand work to each other: files on the step, questions in your Team chat thread "Grad Era 2027".\n4. Agree a weekly check-in (Monday, in the thread).\n5. Write the agreed dates in your note.',
        {
          why: 'Ely makes everything you send to customers. Knowing his dates means you never promise a flyer that is not ready.',
          gives: ['Ely\'s design dates'],
          done: ['Kickoff held with Ely', 'School date list sent to Ely', 'Agreed dates in your note'],
          proof: 'A screenshot of the Team chat thread, or the dates in your note.',
          proof_required: false,
          example: '"Kickoff done. Flyer from Ely Jan 14. I start group emails Feb 1. Monday check-ins in our thread."',
          time: '30 minutes',
          resources: [chat],
        }),
      m('2027-01-08', 'Challenge: the hard questions, then a 15-minute practice call with June',
        'Learn the 8 things every grad quote needs and write your answers to the six hardest things grad customers say, then practice both out loud with June playing the customer.',
        `1. Learn the 8 questions from the guide: grad's name, school and colors, ceremony date, what they want (shirts, stole, signs, big heads), how many people and sizes, the grad's photo (if needed), pickup or shipping, and their email or phone.\n2. Write your answer to each: "That's more than I wanted to spend." "I found it cheaper online." "I need it by Friday." "Can I order just one?" "Can you put the school logo on it?" "I'll think about it."\n3. Each answer: agree with them first, give one true reason (use your five "why us" lines), and end with a question or a next step.\n4. Price: never lower a price or promise a discount. Offer a smaller order or a different item, and ask June about anything else.\n5. Rush: a rush has a fee and June confirms it. Never say the fee or promise a date.\n6. School logos: ask June how we handle a school's logo or mascot, and write her answer.\n7. Book 15 minutes with June in Team chat. She plays two customers: one who leaves out some of the 8 (ask only for what is missing), and one who says the hard things. You answer out loud.\n8. Write down what June told you to change, and change it.`,
        {
          why: 'A quote with all 8 answers can go out the same day, and most lost grad sales end on one of these sentences. An answer you have practiced out loud keeps the conversation going instead of ending it.',
          gives: ['15 minutes with June playing the customer', "June's answer on school logos"],
          done: withRules(['The 8 questions learned: you asked only for what was missing', 'Six written answers, each ending with a next step', 'Practice call held with June', 'Her changes made']),
          proof: "Your six answers with June's changes.",
          proof_required: true,
          example: '"I found it cheaper online." "That makes sense to check! Ours are printed here in Lakeview in your exact school colors, and when we design it for you, you see a proof first. Want me to send a quote so you can compare?"',
          time: twoHours,
          resources: [chat],
        }),
      m('2027-01-11', 'Challenge: three grad packages for June to price',
        'Put together three ready-made grad packages from what we sell. You choose what goes in each; June sets the prices.',
        `1. Use your cheat sheet and your past grad customers list: what did families buy together?\n2. Write three packages: one for a family (for example, matching shirts and a stole), one for a grad party (shirts, a yard sign, big heads), and one for a parent group or team (shirts with names, bagged by name).\n3. For each: a name, what is in it, who it is for, and one sentence on why it is a good choice.\n4. No prices. Leave a blank for June.\n5. Send them to June in Team chat.\n6. Once June has priced them, build each as a DRAFT quote with the extras as optional items (customer "Package: Family" and so on, no email or phone, so nothing is sent). Then you know exactly how to quote each one.`,
        {
          why: 'Families decide faster when they can pick a package than when they build an order from nothing, and a package brings in the extras they would not have thought of.',
          gives: ["June's prices for each package"],
          done: withRules(['Three packages: what is in each and who it is for', 'No prices made up', 'Each built as a draft quote once June priced it']),
          proof: 'The three packages and screenshots of the drafts.',
          proof_required: true,
          example: '"Proud Family Pack: 6 matching shirts in your school colors and a photo stole for the grad. For families going to the ceremony together."',
          time: twoHours,
          resources: [quotes, stole, chat],
        }),
      m('2027-01-13', 'Challenge: your season target, agreed with June',
        'Propose your own numbers for the season from your December research, and agree them with June. Every review after this compares against them.',
        `1. Count what you have: groups on your list, past grad customers, and how many grad orders we had last season (from your past customers list).\n2. Propose five numbers for February to June: groups contacted, replies, grad quotes sent, paid grad orders, and group orders of 20 or more shirts.\n3. For each, one line on how you got it ("40 groups, about 1 in 5 answer, so 8 replies").\n4. Book 15 minutes with June and agree the numbers. She may change them.\n5. Write the agreed numbers in your note and pin them in your Team chat thread.\n6. Every Monday from Feb 1, post your numbers so far beside the target in the thread. Count them the same way every week: your found leads on Leads, the leads with a "You texted:" note (GRAD texts), and Quotes searched for grad, prom, stole and big head.`,
        {
          why: 'A target you set and June agreed is yours to beat. It turns the season from a list of tasks into a goal, and shows early when something is not working.',
          gives: ["June's yes or changes to your numbers"],
          done: ['Five numbers proposed, each with how you got it', 'Agreed with June', 'Pinned in the Grad Era 2027 thread'],
          proof: 'The agreed numbers.',
          proof_required: true,
          example: '"Target Feb to June: 80 groups contacted, 16 replies, 40 grad quotes, 25 paid orders, 3 group orders of 20+. Agreed with June on Jan 13."',
          time: '1 hour',
          resources: [chat, leads],
        }),
      m(FLYER, FLYER_MYRA,
        'Write the words for the flyer Ely designs today: what parent groups need to know to order.',
        '1. Write a headline, 4 products with one line each (family and team shirts, stoles, yard signs, big heads), "No minimum", and how to order: "Text GRAD to (773) 900-4592" first (they get the grad questions back by text at once), then jtees.net/graduation, then call (773) 900-4592.\n2. Add 3 short lines answering what groups ask most: can you do our colors, can each shirt have a name, can you bag them by name.\n3. No prices unless June gives them.\n4. Post it in your Team chat thread for Ely by 10am Central.',
        {
          why: 'You talk to the groups; you know what they ask. Ely makes it look good. Together it becomes the piece you send on Feb 1, and every GRAD text it brings in is answered even when you are off shift.',
          gives: ['Ely\'s finished flyer'],
          done: withRules(['Flyer words posted for Ely', '"Text GRAD to (773) 900-4592" as the first way to order', 'No invented prices']),
          proof: 'The words you sent.',
          proof_required: true,
          example: '"Celebrate the Class of 2027. Shirts in your school colors, each with a name if you like. Bagged by name for easy hand-out. No minimum."',
          time: '1 hour',
          resources: [chat],
        }),
      m('2027-01-26', GROUP_AB,
        'Write a second version of the parent group email that tries one different idea. The first 20 groups get version A and the next 20 get version B.',
        `1. Version A is your parent group email script.\n2. Version B changes ONE thing: a different subject line, a shorter email, or leading with stoles instead of shirts.\n3. Write both subject lines and both emails.\n4. Send both to June in Team chat for her yes by Jan 28.\n5. On Feb 1 send A to the first 20; on Feb 8 send B to the next 20. Log which version each group got.\n6. At the Feb 25 review, compare the replies to A and to B. The winner is the email for March.`,
        {
          why: 'Changing one thing at a time shows what groups actually answer. The better email then works for the rest of the season.',
          gives: ["June's yes on both versions"],
          done: withRules(['Version B changes one thing only', "June's yes on both", 'Which group got which version, logged']),
          proof: 'Both versions.',
          proof_required: true,
          example: `A subject: "Class of 2027 shirts for [group]". B subject: "Stoles and shirts for [group]'s grads, no minimum".`,
          time: '1 hour',
          resources: [chat, leads],
        }),
      m('2027-01-28', FUNNEL_TEST,
        'Before Feb 1 sends families to us, go through every way in yourself, the way a family would, and tell June and Ely what works and what does not.',
        '1. Tell June in your Team chat thread that you are testing today, so she knows the test leads are you.\n2. On your phone, open jtees.net/graduation, jtees.net/grad and jtees.net/prom. Each must open the graduation page.\n3. Tap each button at the top of the page and write where each one goes. Do not finish the call. Does one open the graduation designs? Does one text GRAD for them?\n4. Between 9am and 6pm, text GRAD to (773) 900-4592 from your own phone. Within a few minutes a text that starts "June\'s Tees: Congrats to your grad!" should come back. Write when you sent it and when the answer came. (It answers each phone once a season, so this uses your phone\'s one.)\n5. On Leads, find your text under Answer these. It should show "You texted:" with that answer.\n6. Send the quote form on the page once, with "TEST from Myra, please ignore" as what you need. Check it reaches Leads.\n7. From your own Instagram, send @jtees228 a DM that says GRAD, and write whether an automatic answer comes back (June switches it on from Ely\'s launch kit).\n8. Ask June to let both test leads go.\n9. Post what worked and what did not in your Team chat thread for June and Ely.',
        {
          why: 'Every flyer, post, ad and email from Feb 1 sends families to these doors. A broken one found now costs nothing; found in March, it costs orders nobody sees.',
          gives: ['June lets your test leads go', 'June fixes what is broken, or asks Claude to'],
          done: ['The three short addresses and every button tried', 'The GRAD text answered, with the times written down', 'The test quote seen on Leads', 'The Instagram GRAD DM tried', 'What worked and what did not posted for June and Ely'],
          proof: 'Your list, with a screenshot of the GRAD answer on your phone.',
          proof_required: true,
          example: '"GRAD texted 10:02, answer 10:03. Test lead on Answer these with You texted. Quote form OK. jtees.net/prom OK. Instagram DM GRAD: no automatic answer yet. Request a Quote and Call Us OK."',
          time: '1 hour',
          resources: [page, leads, chat],
        }),
      m('2027-02-01', LAUNCH,
        'Send the parent group email with Ely\'s flyer to the first 20 groups on your list, and log each one.',
        '1. Use your parent group email script and attach Ely\'s flyer picture.\n2. Personalize the first line for each group (their name, their event).\n3. Send from the email address June gives you, or through their website contact form.\n4. Right after you send it, open that group\'s lead (you added it in December as "I found this customer") and log what you did: Email. Then Leads shows when you last wrote, and your Monday numbers count it.\n5. Write the count and any replies in your note.',
        {
          why: 'Feb 1 is the launch. Groups that hear from us first usually order from us.',
          gives: ['The email address to send from'],
          done: ['20 groups contacted, each personalized', 'All 20 logged on their leads'],
          proof: 'The count and a screenshot of the logged leads.',
          proof_required: true,
          example: '"Hi, I\'m Myra from June\'s Tees in Lakeview. Congratulations to your Class of 2027 grads! We print family and team shirts, stoles and yard signs in your colors, with no minimum..."',
          time: twoHours,
          resources: [leads],
        }),
      m('2027-02-08', 'Follow up the first 20 and email the next 20',
        'A short follow-up to anyone who has not answered, and the parent group email to the other 20 groups.',
        '1. For each of the first 20 with no reply: one short follow-up ("Just checking you got this. Happy to send ideas or a quote."). The system never follows up a lead you found, so this one is yours.\n2. Email the other 20 groups with the flyer.\n3. Log every email on its lead.\n4. Anyone who answers: ask the 8 questions and start a quote.\n5. Write the counts in your note: contacted, replied, quotes started.',
        {
          why: 'Most replies come after the second message. One polite follow-up doubles the answers.',
          gives: ['Nothing'],
          done: ['Follow-ups sent', '20 more groups contacted', 'Counts in your note'],
          proof: 'The counts.',
          proof_required: true,
          example: '"Contacted 40, replied 7, quotes started 3."',
          time: twoHours,
          resources: [leads],
        }),
      m('2027-02-15', 'Invite past grad customers back',
        'A personal message to each past grad and prom customer on your December list.',
        '1. Use the past customer list. Start with repeat customers and families with a 2027 grad. This is the one invitation for past prom customers too; they are not emailed again in March.\n2. Email each one a short personal note: you remember what they ordered, congratulations to the next grad, and one question ("Who is graduating this year?").\n3. Text only customers who signed up for texts; otherwise email. Never text a number that has not opted in.\n4. Log each one as a note on their old quote (they are already the shop\'s customers, so Leads will not take them as found). Answers go into a new quote with the 8 questions.',
        {
          why: 'Past customers order again when someone remembers them. A personal note beats any ad.',
          gives: ['Nothing'],
          done: ['Every past grad and prom customer with an email contacted', 'Texts only to customers signed up for texts', 'Each logged on their old quote'],
          proof: 'The count and any replies.',
          proof_required: true,
          example: '"Hi Tanya, Myra from June\'s Tees. We loved making your family\'s 8th grade shirts in 2025! Is anyone graduating this year? We would be glad to help again."',
          time: twoHours,
          resources: [leads, quotes],
        }),
      m('2027-02-18', 'Challenge: close your first group order',
        'From the groups that answered, take the three warmest and turn one into a paid order of 20 or more shirts. June backs you up.',
        `1. Pick the three groups that answered with the most interest.\n2. Ask each the 8 questions, plus: how many members, names on the backs or not, and who pays (the parents or the group).\n3. If they give you a phone number and ask for a call, call them. Never call a number you found online.\n4. Build the quote. Offer one of the packages and add extras as optional items.\n5. Before a group quote goes out, post it in your Team chat thread for June to check.\n6. The system sends one reminder 3 days after a quote. After that, follow up yourself every 3 to 4 work days until they say yes or no.\n7. When one says yes and the deposit is paid, tell June and Ely in the thread.\n8. In your note, for each of the three: where it stands and what they said.`,
        {
          why: 'One group order can be worth more than ten family orders. Closing one yourself is the biggest step from answering leads to selling.',
          gives: ['June checks each group quote before it goes', 'June joins a call if you ask'],
          done: withRules(['Three group quotes sent, each checked by June first', 'One accepted with its deposit paid, or each group\'s answer written down']),
          proof: 'The three quote codes and where each stands.',
          proof_required: true,
          example: '"Lake View boosters: 64 shirts with names, accepted Feb 26, deposit paid. St. Andrew: waiting on the pastor. Soccer club: no, they already have a shop."',
          time: 'About 3 hours over two weeks',
          resources: [quotes, leads, chat],
        }),
      m(FEB_REVIEW, 'Together with Ely: February review (30 minutes)',
        'Bring your numbers to Ely and agree one change for March.',
        '1. Your numbers: groups contacted, replies, quotes sent, orders paid.\n2. What did people ask most? What did nobody answer?\n3. Agree one change for March with Ely.\n4. Write it in your note.',
        {
          why: 'Numbers show what is working. You see the customers; Ely sees the posts. Together you spot what to change.',
          gives: ['Ely\'s post numbers'],
          done: ['Review held', 'Your numbers and the change in your note'],
          proof: 'The note.',
          proof_required: false,
          example: '"Feb: 55 contacted, 9 replies, 4 quotes, 1 paid. People ask about stoles most. March: lead with stoles."',
          time: '30 minutes',
          resources: [chat],
        }),
      m('2027-03-01', 'Families season: your daily grad routine for one week',
        'Families start shopping in March. Run the daily routine from the guide for 5 shifts and report how it went.',
        '1. Every shift, first 20 minutes: open Leads, "Answer these" first. Reply to every grad lead with your scripts. A lead showing "You texted:" already got the grad questions by text: answer what they sent back, do not ask again.\n2. Ask only for what is missing of the 8 questions; start a quote as soon as you have them.\n3. Check grad quotes not yet accepted. The system sends one reminder 3 days after a quote; if that gets no answer, send your personal note 2 work days later.\n4. Log every message.\n5. After 5 shifts, write in your note: leads answered, quotes sent, how fast you answered on average.',
        {
          why: 'In March speed wins. The family that gets an answer first usually orders there.',
          gives: ['Nothing'],
          done: ['Routine run for 5 shifts', 'Counts and average answer time in your note'],
          proof: 'The note with the counts.',
          proof_required: true,
          example: '"Week of Mar 1: 14 grad leads answered, 9 quotes sent, average answer 40 minutes."',
          time: '20 minutes a shift for a week',
          resources: [leads, quotes],
        }),
      m('2027-03-08', 'Challenge: grad party partners, 10 businesses and 2 who share our flyer',
        'Ask businesses that families hire for grad parties to share our grad flyer with their customers, and share theirs with ours.',
        `1. List 10 Chicago businesses grad parties use: party rentals, balloon decorators, photographers, bakeries, caterers, venues. Near Lakeview first.\n2. For each: name, who to contact (role), and their email or website contact form. Never a phone number you found online.\n3. Agree the offer with June first. For example: we share their flyer with our grad families, they share ours with theirs.\n4. No discounts, codes or money: anything like that is June's decision.\n5. Email each one. Keep them on a partner sheet, not on Leads: Leads is for people who may buy from us, and a partner is not one.\n6. When two say yes, send them Ely's flyer and tell June. Write who in your note.`,
        {
          why: 'A balloon decorator or a photographer talks to grad families before they think about shirts. A partner who mentions us brings customers our posts never reach.',
          gives: ["June's OK on what we offer partners", "Ely's flyer"],
          done: withRules(['10 businesses contacted by email or contact form', 'Each on your partner sheet with their answer', 'Two partners sharing our flyer, or each answer written down', 'Nothing offered that June did not approve']),
          proof: 'The list with each answer.',
          proof_required: true,
          example: `"Hi! I'm Myra from June's Tees in Lakeview. We make grad shirts, stoles and big head cutouts, and our families often ask who does balloons. Would you like to swap flyers for the grad season?"`,
          time: twoHours,
          resources: [leads, chat],
        }),
      m('2027-03-15', 'Prom send-off outreach',
        'Contact prom committees and the dance studios and salons families use before prom, about send-off shirts, signs and big heads.',
        `1. Email the groups on your list that answered before about prom send-offs: Prom Squad shirts, signs, big heads of the couple. Time it by the prom dates on your December sheet (fill in any still missing). Not schools, and not their prom committees: a school buying from us needs vendor paperwork the shop does not have.\n2. Add 10 dance studios and hair or nail salons near Lakeview that families use before prom; email them.\n3. Put each new contact on Leads as "I found this customer" and log the email on it.\n4. Past prom customers already heard from you on Feb 15: do not email them again now.\n5. Use the prom photos and Ely\'s prom designs.`,
        {
          why: 'Prom comes first in the spring; a family happy with prom comes back for graduation.',
          gives: ['Ely\'s prom designs'],
          done: ['Groups that answered before told about prom send-offs', 'No schools or prom committees', '10 studios or salons contacted', 'Each on Leads as found, with the email logged', 'No past customer emailed twice'],
          proof: 'The counts.',
          proof_required: true,
          example: '"Hi! Prom send-offs are getting big. We print Prom Squad and Prom Mom shirts and send-off signs in your colors..."',
          time: twoHours,
          resources: [leads],
        }),
      m('2027-03-22', 'Challenge: two-week test, one optional extra on every family quote',
        'For two weeks, add one optional extra to every family grad quote you send, and count how many families tick it.',
        `1. Pick the extra with June: a stole, a yard sign or big heads.\n2. For two weeks, every family grad quote gets it as an OPTIONAL item, so the customer ticks it or leaves it.\n3. Mention it in one line of your message: "I added a matching stole as an option in case you want one." Never push.\n4. Keep a tally: quotes sent, quotes accepted, and how many were accepted with the extra ticked.\n5. After two weeks, write the result in your note, post it in the thread, and say whether we should keep doing it.`,
        {
          why: 'The easiest extra sale is the one the customer adds herself. Your numbers tell June whether to put it on every grad quote.',
          gives: ["June's pick of the extra"],
          done: withRules(['Every family grad quote for two weeks had the optional extra', 'The tally in your note', 'Your suggestion for the rest of the season']),
          proof: 'The tally.',
          proof_required: true,
          example: '"Mar 22 to Apr 2: 18 family quotes, 11 accepted, 4 of them with the stole ticked. Suggest: keep the stole on every family quote."',
          time: '10 minutes a quote, then 30 minutes to report',
          resources: [quotes, chat],
        }),
      m('2027-04-05', 'Last-day-to-order list for every school',
        'For each school on your list, the last day to order: 2 weeks before its ceremony, the shop\'s rule (June 16 for June 30). Send it to Ely for posts and use it in your messages.',
        '1. Add a column "last day to order" to your school sheet: the ceremony date minus 14 days, moved back to a work day if it lands on a weekend.\n2. Update any 2027 dates that are out now.\n3. Send the sheet to Ely in your Team chat thread.\n4. Email each group contact who answered before with their last day. Ask everyone to order a month ahead if they can, as the page says: it leaves room to change the proof. A group of 20 or more should order a month ahead: larger orders take 7 to 14 business days after the order (or the approved proof, when we design it).',
        {
          why: '"Order by May 14 for your May 28 ceremony" makes families act. Without a date they wait until it is too late.',
          gives: ['Nothing'],
          done: ['A last day to order for every school, 2 weeks before its ceremony', 'Sheet sent to Ely', 'Group contacts told their date'],
          proof: 'The updated sheet.',
          proof_required: true,
          example: '"Lake View High School | ceremony June 10 | last day to order May 27"',
          time: twoHours,
          resources: [chat],
        }),
      m('2027-04-19', 'Challenge: run one group order from yes to pickup',
        'Take one group order from yes to pickup yourself: names and sizes, proof, payment, packing by name and pickup. June prints it.',
        `1. Use the group order you closed, or the largest grad order you have.\n2. Make a names and sizes sheet: name, size, and any extra (a stole, a different color). Send it to the group contact with a date to send it back.\n3. Check it: every row has a size, and each name is spelled the way they want it printed.\n4. Send the proof and get their OK in writing.\n5. Check the balance is paid before pickup, or that the payment link went to them.\n6. Make the packing list for June: bagged by name, in the sheet's order.\n7. Book the pickup appointment and send the pickup instructions.\n8. After pickup, ask for a photo of the group in their shirts, and their permission to share it, for Ely.`,
        {
          why: 'Groups order again from the shop that made the hand-out easy. Running one from start to finish teaches you everything a group needs, so the next one is quick.',
          gives: ['June prints and packs it'],
          done: withRules(['Names and sizes sheet complete and checked', 'Proof approved in writing', 'Paid, packed by name and picked up', 'A photo asked for, with permission']),
          proof: 'The completed sheet and the approved proof.',
          proof_required: true,
          example: '"Lake View boosters: 64 names and sizes back Apr 26, proof OK Apr 28, balance paid May 3, picked up May 10. Photo promised for Monday."',
          time: 'About 3 hours over three weeks',
          resources: [quotes, chat],
        }),
      m('2027-05-03', 'Open grad quotes: one personal follow-up each',
        'Every grad quote not yet accepted gets one personal message with its last day to order, and every prom family hears about graduation once.',
        '1. In Quotes, list every grad or prom quote not accepted.\n2. Send each a short personal note with their ceremony\'s last day to order and one easy next step ("Reply YES and I will lock in your order").\n3. If they want changes, change the quote and resend it.\n4. Families who ordered a prom send-off this spring: one short note asking whether anyone in the family graduates this year.\n5. Write the counts and results in your note.',
        {
          why: 'Families mean to order and forget. A personal reminder with a date brings many of them back, and a happy prom family is the easiest graduation order of the season.',
          gives: ['Nothing'],
          done: ['Every open grad quote followed up', 'Every prom family asked about graduation once', 'Counts in your note'],
          proof: 'The count and results.',
          proof_required: true,
          example: '"Hi Maria, your grad shirts quote is ready whenever you are. To have them for the May 28 ceremony, please accept by May 14. Want me to change anything?"',
          time: twoHours,
          resources: [quotes],
        }),
      m(MAY_REVIEW, 'Together with Ely: mid-season review (30 minutes)',
        'Bring open quotes and orders to Ely and plan the last three weeks.',
        '1. List open quotes, paid orders, and which products sold most.\n2. Which groups have ceremonies after June 1? Plan who you contact.\n3. Agree the plan with Ely; write it in your note.',
        {
          why: 'The last three weeks decide the season. Put them into what is already selling.',
          gives: ['Ely\'s best posts'],
          done: ['Review held', 'Plan for the last weeks in your note'],
          proof: 'The note.',
          proof_required: false,
          example: '"Open: 12 quotes. Paid: 31. Stoles sold most. I message the 6 families and groups with June ceremonies this week."',
          time: '30 minutes',
          resources: [chat],
        }),
      m('2027-06-07', 'Last call before June 16',
        'One last message to every open grad lead and quote: the last day to order for a June 30 ceremony is Wednesday, June 16.',
        '1. List every grad lead and quote that is still open.\n2. Send each a short last-call note with June 16.\n3. For anyone whose ceremony is sooner, give their own order-by date, or tell them to call (773) 900-4592 to ask June about a rush (a rush has a fee; never say how much).\n4. Write the count in your note.',
        {
          why: 'A clear last day gets the last orders in, and nobody is upset that they missed it.',
          gives: ['Nothing'],
          done: ['Every open grad lead and quote messaged', 'No promises of dates June has not confirmed'],
          proof: 'The count.',
          proof_required: true,
          example: '"Last call for graduation! To have your shirts for a June 30 ceremony, the last day to order is Wednesday, June 16. Reply here and I will get yours started."',
          time: '1 hour',
          resources: [leads, quotes],
        }),
      m(WRAP, 'Together with Ely: wrap-up and the holiday playbook',
        'Write down with Ely what worked, so Holiday 2027 starts from it.',
        '1. Your numbers for the whole season: contacted, replied, quotes, paid orders, the best groups.\n2. Which scripts worked best? Which groups never answered?\n3. With Ely, write the one-page "next time" list.\n4. Attach your numbers.',
        {
          why: 'Your notes are the start of the next campaign. Next season begins from what you learned, not from zero.',
          gives: ['Ely\'s list'],
          done: ['Season numbers attached', 'Your part of the "next time" list written'],
          proof: 'Your numbers.',
          proof_required: true,
          example: '"Season: 120 contacted, 31 replies, 48 quotes, 37 paid. Best: past customers (40% ordered). Worst: dance studios (no replies)."',
          time: '1 hour',
          resources: [chat],
        }),
    ],
  };

  /* What the funnel pass changed, for the projects made before it (server.js
     syncGradFunnel, once per project). Steps are matched by title, so a
     step the owner renamed is left as she has it. `added`: steps put in;
     `removed`: steps taken out (only if nobody has touched them); `moved`: a
     step's new day, used only while the step still has its old day (the
     owner may have moved it). Every other untouched step of the preset gets
     its new words. `guides`: PROJECTS.guideHash of each guide these
     projects were made with (the one #601 wrote); a guide the owner rewrote
     matches none and is kept. */
  const FUNNEL_REVISION = {
    name: 'grad2027-funnel',
    guides: ['7dd6d8caf5cef9e06c614911da4c0be86aed9ca3b2528b0990d4f2ea5aa2e343'],
    design: { added: [LAUNCH_KIT], removed: [], moved: { 'Graduation email pictures': { from: '2027-04-01' } } },
    sales: { added: [FUNNEL_TEST], removed: [MERGED_8_QUESTIONS], moved: {} },
  };

  /* No schools (owner, 2026-12-26): the five renamed steps swap in, the
     schools steps go (only if nobody has touched them), every other untouched
     step gets its new words. A school step someone already started stays, and
     its group step is not added beside it (`renamed`). `guides`: the guide the
     funnel pass wrote, guideHash of tools/lib/guides/grad-era-2027.md as it
     was on main at cbb98e8 (2026-12-26). */
  const swap = (pairs) => ({ added: pairs.map(([, now]) => now), removed: pairs.map(([was]) => was), moved: {},
    renamed: Object.fromEntries(pairs.map(([was, now]) => [now, was])) });
  const NO_SCHOOLS_REVISION = {
    name: 'grad2027-no-schools',
    guides: ['3bc2f6622e93607d5c72a107ee54bcca9c11f1af453c920fcda7fd3fb9ec804a'],
    design: swap([[OLD_FLYER_ELY, FLYER_ELY], [OLD_FEB_POSTS, FEB_POSTS]]),
    sales: swap([[OLD_FLYER_MYRA, FLYER_MYRA], [OLD_GROUP_AB, GROUP_AB], [OLD_LAUNCH, LAUNCH]]),
  };

  /* The Leads page's Find option "Schools and booster clubs" is now "Booster
     clubs and parent groups" (no schools, 2026-12-26, second pass): every
     untouched step that still has the old words gets the new ones. Nothing is
     added, removed or moved, and the guide is left alone (`guides` empty). */
  const FINDER_LABEL_REVISION = {
    name: 'grad2027-finder-label',
    guides: [],
    design: { added: [], removed: [], moved: {} },
    sales: { added: [], removed: [], moved: {} },
  };

  /* Ely's three "Approve the grad designs" steps, put into the project he
     already has. Myra's project has no part in it (no `sales`). */
  const APPROVE_REVISION = {
    name: 'grad2027-approve-designs',
    guides: [],
    design: { additive: true, added: [APPROVE_SMALL, APPROVE_STOLES, APPROVE_SHIRTS], removed: [], moved: {} },
  };

  /* Ely's January is pulled forward (owner, 2026-12-27: "adjust the dates so he
     can get more done. We still have a complete rebrand"): up to about four
     hours of steps a day instead of two, same order, done Jan 19 instead of
     Jan 28, so Jan 20 to 29 is free for the rebrand. The flyer is a shared
     step, so Myra's half moves with it. A step already started, or one the
     owner moved herself, keeps its day. `guides`: the guide as it was on main
     at 29b7fa9 (2026-12-27). */
  const ELY_EARLIER_REVISION = {
    name: 'grad2027-ely-earlier',
    guides: ['68cf4a9f710c3dfdcb9b19e4cd9e49d10177e57984a6ff06460c2ef395b0a0ac'],
    design: { added: [], removed: [], moved: {
      'Grad product lineup: what we sell and what is missing': { from: '2027-01-05' },
      'The campaign look: headline, colors, fonts, hero sketch': { from: '2027-01-06' },
      'Photo and video shot list for June': { from: '2027-01-07' },
      [APPROVE_SMALL]: { from: '2027-01-08' },
      'Four graduation family shirt designs': { from: '2027-01-11' },
      'Prom send-off designs': { from: '2027-01-13' },
      [APPROVE_STOLES]: { from: '2027-01-14' },
      'Kindergarten and 8th grade designs': { from: '2027-01-15' },
      'Yard sign, banner and backdrop layouts': { from: '2027-01-19' },
      [APPROVE_SHIRTS]: { from: '2027-01-20' },
      [FLYER_ELY]: { from: '2027-01-21' },
      'Campaign hero, website banner, email header and ad pictures': { from: '2027-01-25' },
      [LAUNCH_KIT]: { from: '2027-01-26' },
      'The graduation page: photos and a phone check': { from: '2027-01-27' },
      'Eight flat product mockups': { from: '2027-01-28' },
    } },
    sales: { added: [], removed: [], moved: { [FLYER_MYRA]: { from: '2027-01-21' } } },
  };

  return { GRAD_2027_DESIGN: DESIGN, GRAD_2027_SALES: SALES, GRAD_2027_REVISION: FUNNEL_REVISION,
    /* In order, each once per project (server.js syncGradFunnel). */
    GRAD_2027_REVISIONS: [FUNNEL_REVISION, NO_SCHOOLS_REVISION, FINDER_LABEL_REVISION, APPROVE_REVISION, ELY_EARLIER_REVISION] };
};
