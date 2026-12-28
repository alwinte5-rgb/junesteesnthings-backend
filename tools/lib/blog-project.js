'use strict';
/* The blog project (owner, 2026-11-30: "I also want Myra to run our blog. Give
 * me a task for that ... she can use ChatGPT to help but planning and executing
 * a thoughtful and engaging blog is key to SEO"; 2 posts a month). Written in
 * the back office's blog editor (tools/lib/blog.js) and published by June.
 *
 * A plan step, then 13 posts, December to June (14 until 2026-12-27: the
 * school staff one went with "no schools"; NO_SCHOOLS below brings a project
 * made before that up to date), each dated the day it is
 * sent to June (re-dated 2026-12-09, when it shipped), then a look back. Topics run ahead of their season, because a
 * post needs weeks before Google shows it. The owner starts it from Projects
 * ("Steps from: Run the blog") for whoever writes the blog.
 *
 * Built by a factory so it can use task-projects.js's helpers without a
 * circular require. */

const fs = require('node:fs');
const path = require('node:path');

module.exports = function blogProject({ step, res, R, workDaysBetween }) {
  const editor = res('Back office → Blog (the editor)', '/admin/blog');
  const blog = res('The blog on jtees.net', 'https://www.jtees.net/blog/');
  const chat = res('Back office → Team chat', '/admin/team-chat');
  const page = (label, rel) => res(label, `https://www.jtees.net${rel}`);
  const guide = fs.readFileSync(path.join(__dirname, 'guides', 'blog.md'), 'utf8');

  const FIRST = '2026-12-10';
  const dated = (on, ...rest) => ({ ...step(workDaysBetween(FIRST, on), ...rest), on });

  const POSTS = 13;
  const PLAN = 'The plan: 13 topics and keywords to June 30';

  /** One post: its topic, keyword, the pages it sends readers to and why now. */
  const post = (on, n, topic, keyword, links, why, example) => dated(on, `Blog post ${n} of ${POSTS}: ${topic}`,
    `Write a post for the keyword "${keyword}", check it and send it to June today. Link it to ${links.map((l) => l.label).join(' and ')}.`,
    [
      `1. Search "${keyword}" on Google in a private window. Read the top 3 results and the "People also ask" questions. Write down what they all answer and what they miss.`,
      '2. Make an outline: 5 or 6 section headings, most of them questions people ask. ChatGPT can suggest them (the prompt is in the guide at the top). Keep the ones a customer would really ask.',
      '3. Make the post as a whole page (.html, like the holiday gift post) with its title, short description and keyword in it. Your own words, 800 to 1,200 words, short paragraphs. Add what only we can say: how we make it, what customers usually order, when to order. Then Back office → Blog → Upload a new post.',
      `4. Link to ${links.map((l) => l.label).join(' and ')}, to two of our products in the online designer, and end with a button to design it or get a quote.`,
      '5. Put at least one photo of our own work inside the page, with alt text that says what it shows, and upload a cover photo in the editor for the blog list.',
      '6. Read "Fixed for you on the last upload", then work through "Before it can go live" and the Quality check until nothing is red. Press Preview and read it on your phone.',
      '7. Press "Save and send to June". If she sends it back, make her changes and send it again. When it is live, post the link in Team chat for Ely.',
    ].join('\n'),
    {
      why,
      gives: ['June reads it and publishes it, or sends it back with a note', 'Prices, product facts and photos you ask for in Team chat'],
      done: ['Sent to June with "Before it can go live" clear', 'Nothing red on the Quality check, and every tip done, or your note says which is not and why',
        'No price, date or product that is not on jtees.net or from June', 'Published, or June\'s changes made and sent again'],
      proof: 'The post\'s web address (jtees.net/blog/...).',
      proof_required: false,
      example,
      time: 'About 4 hours: research and outline one day, write and check the next',
      resources: [editor, ...links, R.photos],
    });

  const grad = page('the Graduation & Prom page', '/occasions/graduation-prom-chicago.html');
  const steps = [
    dated(FIRST, 'Meet the blog: the editor and our 13 posts',
      'Learn how a post is written and published here, and read every post we already have, so nothing you write repeats one.',
      '1. Read the guide at the top of this page.\n2. Open Back office → Blog. Press "Upload a new post", upload a test page (.html), check what it read, then Preview. (June deletes the test draft, or leave it as your first draft.)\n3. Open jtees.net/blog and read all 13 posts.\n4. For each post, write one line: the keyword it is for, and where it sends the reader.\n5. Write down three things the best posts do well, and three topics customers ask about that no post answers.',
      {
        why: 'You run the blog from today. Knowing what is there stops two posts competing for the same Google search, which makes both rank worse.',
        gives: ['Nothing yet'],
        done: ['A test draft saved and previewed', 'One line for each of the 13 posts', 'Three strengths and three missing topics written in your note'],
        proof: 'Your list (a document or your note).',
        proof_required: false,
        example: '"graduation-shirts-chicago: keyword graduation shirts Chicago, sends readers to the grad designs. Missing: nothing on stoles, prom send-offs or when to order."',
        time: 'About 2 hours',
        resources: [editor, blog],
      }),
    dated('2026-12-14', PLAN,
      'Check the 13 topics in this project against Google, suggest better ones where you find them, and get June\'s yes.',
      '1. Read steps 3 to 15: each is a suggested topic with a keyword and a date.\n2. Search each keyword on Google in a private window. Are people asking about it ("People also ask", the searches at the bottom)? Does a post of ours already answer it?\n3. Swap any weak topic for a better one from your missing-topics list: same season, a product we sell.\n4. Send June the list of 13 in Team chat: date, topic, keyword, the page it sends readers to.\n5. When she says yes, she renames any step you changed.',
      {
        why: 'Thirteen posts that each win one search are worth more than fifty that compete with each other. Planning them now also lets Ely and June get the photos ready.',
        gives: ['June\'s yes, or her changes, and the step titles renamed'],
        done: ['13 topics, each with a keyword, a date and the page it links to', 'No two posts for the same keyword, and none that repeats one of our 13', 'June\'s yes recorded in your note'],
        proof: 'The list of 13.',
        proof_required: true,
        example: '"Jan 6: Galentine\'s Day shirts, keyword galentines day shirts, links to the Valentine\'s page and the online designer."',
        time: 'About 2 hours',
        resources: [blog, chat],
      }),
    post('2026-12-17', 1, 'custom graduation stoles', 'custom graduation stoles',
      [grad, res('the stole in the online designer', 'https://design.jtees.net/product.php?product_id=539')],
      'Stoles are one of the grad products families order for themselves, and people search for them all winter while they plan.',
      'Title: "Custom Graduation Stoles: How to Design One With Your Grad\'s Photo and Name". Sections: What can go on a stole? How long does it take? Can the whole class order together?'),
    post('2026-12-22', 2, 'big head cutouts for graduation parties', 'graduation big head cutouts',
      [page('the big head cutouts page', '/services/big-head-cutouts.html'), grad],
      'Big heads are a grad party favorite, and the people searching for them are already planning the party.',
      'Title: "Graduation Big Head Cutouts: Sizes, Photos and How to Order". Sections: What photo works best? What sizes are there? How early should I order?'),
    post('2027-01-06', 3, 'Galentine\'s Day and Valentine\'s matching shirts', 'galentines day shirts',
      [page('the Valentine\'s page', '/occasions/valentines-day-gifts-chicago.html'), page('custom t-shirts', '/services/custom-tshirts-chicago.html')],
      'Friend groups plan Galentine\'s outings in January. A post up early catches them before they buy somewhere else.',
      'Title: "Galentine\'s Day Shirts for Your Crew: Ideas and How to Order in Chicago".'),
    post('2027-01-20', 4, 'Black History Month shirts for families, churches and groups', 'black history month shirts',
      [page('the Black History Month page', '/occasions/black-history-month-shirts-chicago.html'), page('the church group post', '/blog/church-group-shirts-chicago.html')],
      'Families, churches and teams order Black History Month shirts in late January for February events.',
      'Title: "Black History Month Shirts for Families, Churches and Groups in Chicago". Show designs we can print, and how a group orders sizes for everyone.'),
    post('2027-02-03', 5, 'prom send-off shirts', 'prom send off shirts',
      [grad, page('custom t-shirts', '/services/custom-tshirts-chicago.html')],
      'Prom send-offs are big in Chicago families, and almost nobody near us writes about them. This one can rank fast.',
      'Title: "Prom Send-Off Shirts: Ideas for the Whole Family". Sections: What is a prom send-off? What do families wear? When should we order?'),
    post('2027-02-17', 6, 'when to order graduation shirts', 'when to order graduation shirts',
      [grad, page('the graduation shirts post', '/blog/graduation-shirts-chicago.html')],
      'It answers the question every grad family asks us, and it sends readers straight to order before the rush.',
      'Title: "When to Order Graduation Shirts: A Timeline for the Class of 2027". A simple timeline from 8 weeks out to pickup, in the website\'s own words: order at least 2 weeks ahead; small orders take 5 to 10 business days, larger orders 7 to 14.'),
    post('2027-03-03', 7, 'custom Mother\'s Day gifts made in Chicago', 'custom mothers day gifts chicago',
      [page('the Mother\'s Day page', '/occasions/mothers-day-gifts-chicago.html'), page('custom glassware', '/services/custom-glassware.html')],
      'Mother\'s Day is May 9. People search for gift ideas from March, and a local maker stands out.',
      'Title: "Custom Mother\'s Day Gifts Made in Chicago: Shirts, Glassware and More". Only products we sell.'),
    post('2027-03-17', 8, 'graduation yard signs and banners', 'graduation yard signs',
      [page('banners and signs', '/services/banners-signs.html'), grad],
      'Yard signs and banners go up weeks before the ceremony. Families plan them with the party, in spring.',
      'Title: "Graduation Yard Signs and Banners: How to Celebrate Your Grad Out Front". Check with June which signs and banners are live before you write.'),
    post('2027-04-07', 9, 'family reunion shirts', 'family reunion shirts chicago',
      [page('custom t-shirts', '/services/custom-tshirts-chicago.html'), page('the group shirts post', '/blog/group-event-shirt-ideas.html')],
      'Reunions are in summer, but the family member organizing it starts in spring, and orders for 30 to 100 people.',
      'Title: "Family Reunion Shirts in Chicago: Ideas, Colors and How to Collect Sizes". Include how to collect names and sizes from everyone.'),
    post('2027-04-21', 10, 'Juneteenth shirts', 'juneteenth shirts chicago',
      [page('the Juneteenth page', '/occasions/juneteenth-shirts-chicago.html'), page('custom t-shirts', '/services/custom-tshirts-chicago.html')],
      'Juneteenth events are planned in April and May by churches, families and community groups.',
      'Title: "Juneteenth Shirts for Families, Churches and Events in Chicago".'),
    post('2027-05-05', 11, 'Father\'s Day shirts and gifts', 'custom fathers day shirts',
      [page('custom t-shirts', '/services/custom-tshirts-chicago.html'), page('custom glassware', '/services/custom-glassware.html')],
      'Father\'s Day is June 20. A post up in early May is in time for the people who plan ahead.',
      'Title: "Custom Father\'s Day Shirts and Gifts He\'ll Actually Use".'),
    post('2027-05-19', 12, 'Vacation Bible School and summer camp shirts', 'vbs shirts',
      [page('the church group post', '/blog/church-group-shirts-chicago.html'), page('custom t-shirts', '/services/custom-tshirts-chicago.html')],
      'VBS and camps order in May for June and July, in big quantities, often in bright colors for spotting kids on trips.',
      'Title: "VBS and Summer Camp Shirts: Colors, Sizes and Ordering for a Big Group".'),
    post('2027-06-02', 13, 'company picnic and staff shirts', 'company picnic shirts',
      [page('custom t-shirts', '/services/custom-tshirts-chicago.html'), page('embroidery', '/services/embroidery.html')],
      'Businesses plan summer picnics and outings in late spring, and a business that orders once often orders every year.',
      'Title: "Company Picnic and Staff Outing Shirts: A Simple Guide for Busy Office Managers".'),
    dated('2027-06-29', 'Look back: what worked, and the next six months',
      'See which posts are showing on Google and bringing customers, and plan July to December with June.',
      '1. For each of your posts, search its keyword on Google in a private window. Write down which page of results it is on (or "not yet").\n2. Ask June which posts customers have mentioned, and whether Google Search Console shows clicks for them.\n3. Pick the three posts that did best: what do they have in common?\n4. Suggest 12 topics for July to December (back to school, Halloween, Christmas, team season...), each with a keyword and a date.\n5. Send it to June in Team chat.',
      {
        why: 'A blog grows by doing more of what works. This turns six months of posts into a better plan for the next six.',
        gives: ['June\'s Search Console numbers, if she has them', 'Her yes on the next plan'],
        done: ['Every post checked on Google, with where it shows', 'Three lessons written down', '12 topics for July to December sent to June'],
        proof: 'The results list and the new plan.',
        proof_required: true,
        example: '"Prom send-off post: page 1 for prom send off shirts. Stole post: page 2. Lesson: posts that answer one exact question rank first."',
        time: 'About 2 hours',
        resources: [editor, blog, chat],
      }),
  ];

  /* No schools (owner, 2026-12-27): the school staff post goes, the Black
     History Month one is for families, and the rest count to 13. Read once per
     project by server.js syncGradFunnel, untouched steps only; `retitle` is
     old title -> new. `guides`: every blog.md a project can have been made
     with, PROJECTS.guideHash of each version on main to 2026-12-26. */
  const titles = steps.map((s) => s.title).filter((t) => /^Blog post /.test(t));
  const wasTitle = (t) => t.replace(` of ${POSTS}: `, ' of 14: ').replace('for families, churches and groups', 'for schools, churches and groups');
  const NO_SCHOOLS = {
    name: 'blog2027-no-schools',
    guides: ['3866989eebff9061e0a8c4d4f5824614fb447e582602dbefbce7f5c8eb4c0d71', 'b14e8c4fb65c7262d87808aec5fc054c892dc4daaeda79195d00c139a06d03f2',
      'd2db33475fb1e6934061ac9f8fd7e31e32f1228f37266ec0de6fe89da76e404e', 'fb78e17b5da1ddfbbab98385cec9dc74d53c3d65cf40f2fe421cde6aa96e1da5'],
    blog: {
      added: [], moved: {},
      removed: ['Blog post 14 of 14: shirts for teachers and school staff'],
      retitle: { ...Object.fromEntries(titles.map((t) => [wasTitle(t), t])), 'The plan: 14 topics and keywords to June 30': PLAN },
    },
  };

  return {
    revision: NO_SCHOOLS,
    key: 'blog',
    title: 'Run the blog: 2 posts a month',
    summary: 'You run the June\'s Tees blog at jtees.net/blog: two posts a month, December to June, each answering a question customers type into Google and sending them to a page where they can order. You write them in Back office → Blog and send each to June, who publishes it. ChatGPT may help you plan and draft; the words, the facts and the photos are ours.',
    first: FIRST,
    key_date: '2027-06-30',
    key_label: 'Last post of the season',
    guide,
    steps,
  };
};
