'use strict';

/* Staff accounts: who may do what in the back office.

   Until this, the back office had one identity — whoever knew ADMIN_PASSWORD —
   and every page, Finances included, was open to it. Hiring a helper meant
   handing them the owner's password and the books with it, and nothing could
   say afterwards which of the two had sent a quote.

   Now the owner keeps that password and every page, and each helper has their
   own login carrying a set of PERMISSIONS the owner switches on and off. A
   permission is one of three levels:

     off       the page or action is refused, and hidden from the menu
     approval  the helper may do it, but it waits for the owner before it
               reaches a customer (a quote, a message)
     on        they may do it themselves — optionally up to a limit
               (a quote total, a discount percentage)

   Deny by default: a route the ROUTES table below does not name is refused to
   staff. A new admin route is therefore owner-only until someone decides who
   else should reach it, and a test fails if one is added without an entry. */

const crypto = require('node:crypto');

const LEVELS = ['off', 'approval', 'on'];

/* The permissions, in the order the owner reads them on /admin/staff.
   `levels` is what the toggle offers: some actions have no sensible
   "approval" step (a page you can or cannot read). `limit` names the number
   an "on" can be capped at. */
const PERMISSIONS = {
  'leads.view':            { group: 'Leads',      label: 'See leads and chats', levels: ['off', 'on'] },
  'leads.dismiss':         { group: 'Leads',      label: 'Dismiss leads and abandoned carts', levels: ['off', 'on'] },
  'software.leads':        { group: 'Leads',      label: 'Software leads board (their own leads) and its AI finder', levels: ['off', 'on'] },
  'quotes.view':           { group: 'Quotes',     label: 'See the quote and production boards', levels: ['off', 'on'] },
  'quotes.draft':          { group: 'Quotes',     label: 'Build and edit quotes', levels: ['off', 'on'] },
  'quotes.send':           { group: 'Quotes',     label: 'Send quotes to customers', levels: ['approval', 'on'],
                             limit: { key: 'maxTotal', label: 'Up to $', unit: '$' } },
  'quotes.discount':       { group: 'Quotes',     label: 'Discounts and prices below list', levels: ['off', 'approval', 'on'],
                             limit: { key: 'maxPct', label: 'Up to %', unit: '%' },
                             /* Owner, 2026-10-13: a Closer's 5% is only on 48 pieces or more. */
                             limit2: { key: 'minQty', label: 'Only from pieces', unit: 'pcs' } },
  'quotes.manage':         { group: 'Quotes',     label: 'Cancel and restore quotes', levels: ['off', 'on'] },
  /* Full price access (owner, 2026-10-08: "no price changes only me unless I
     grant full access to the helper"). Without it a helper cannot type an each
     price, change a garment cost or give a discount; the quote prices itself.
     In no preset, like buying labels: it is given on purpose, one person at a
     time. With it, quotes.discount above still decides what waits for approval. */
  'quotes.price':          { group: 'Quotes',     label: 'Change prices: type a price, garment cost or discount (full access)', levels: ['off', 'on'] },
  'customers.view':        { group: 'Customers',  label: 'See customers', levels: ['off', 'on'] },
  'customers.message':     { group: 'Customers',  label: 'Email and text customers', levels: ['off', 'approval', 'on'] },
  'production.stage':      { group: 'Production', label: 'Move jobs through production, shipping', levels: ['off', 'on'] },
  'orders.view':           { group: 'Production', label: 'See studio orders', levels: ['off', 'on'] },
  /* A designer's whole view of a job: what to print, where, by when, the
     customer's files and the notes. No prices, no payments, no contact
     details, and no other board (/admin/design). */
  'jobs.design':           { group: 'Production', label: 'Design jobs (no prices or contact details)', levels: ['off', 'on'] },
  /* Every helper sees the schedule (owner, 2026-10-13: "give all employees
     access to the production schedule so that the designers can communicate
     with customers and see files"). It opens every open job on the design
     job page: dates, what to make, the customer's files, the messages and
     notes. Never prices, payments or job costs. */
  'jobs.schedule':         { group: 'Production', label: 'Production schedule: every job, its files and messages (no prices or costs)', levels: ['off', 'on'] },
  'proofs.upload':         { group: 'Production', label: 'Upload proofs to jobs', levels: ['off', 'on'] },
  'art.request':           { group: 'Production', label: 'Send jobs to the designer, answer their questions', levels: ['off', 'on'] },
  'art.work':              { group: 'Production', label: 'Work on artwork: check and fix the art, upload and submit final art', levels: ['off', 'on'] },
  /* Its own toggle because it spends money: each label is charged to the
     owner's Shippo account. In no preset, like Finances: opened on purpose. */
  'shipping.labels':       { group: 'Production', label: 'Buy shipping labels (charged to your Shippo account)', levels: ['off', 'on'] },
  /* The same: each order is charged to the card on the owner's Gooten account. */
  'gooten.send':           { group: 'Production', label: 'Send orders to Gooten (charged to your Gooten account)', levels: ['off', 'on'] },
  'reviews.manage':        { group: 'Reviews',    label: 'Manage reviews', levels: ['off', 'on'] },
  'certificates.prescreen':{ group: 'Tax',        label: 'See and attach tax certificates', levels: ['off', 'on'] },
  'payments.record':       { group: 'Money',      label: 'Record cash payments (you confirm each one)', levels: ['off', 'on'] },
  'discounts.manage':      { group: 'Money',      label: 'Discount codes', levels: ['off', 'on'] },
  'dashboard.view':        { group: 'Money',      label: 'Dashboard (takings, money owed)', levels: ['off', 'on'] },
  /* Read only: the Finances page and the expense, payment and tax reports.
     Adding, editing or deleting anything there stays the owner's (NEVER_STAFF). */
  'finances.view':         { group: 'Money',      label: 'See Finances and download its reports (read only)', levels: ['off', 'on'] },
  'kb.edit':               { group: 'Playbook',   label: 'Write playbook articles', levels: ['off', 'approval', 'on'] },
  /* The blog written in the back office (tools/lib/blog.js; owner,
     2026-11-30: "I want Myra to run our blog", and "she sends it, I
     publish"). Write, preview and send posts; only the owner puts one on the
     website or takes it down, so there is no "on". In no preset: it is given
     to the person running the blog. */
  'blog.write':            { group: 'Marketing',  label: 'Write blog posts and send them to you to publish', levels: ['off', 'approval'] },
  /* The whole design back end, as the owner has it (owner, 2026-12-13: "I
     want Ellie to be able to see the full designer back end like I can";
     2026-12-21: given by a switch here). The Design library (Live switch,
     rename, delete, request changes, master files), Designer controls (print
     areas, fonts, collections, clipart, uploads) and, in the designer itself,
     the owner's tools (design.jtees.net reads /api/designer-managers), the
     Artwork workspace as the owner has it, every design request and the art
     tools on a job: send it to a designer, approve or send back the final
     art, Fix the words, cut files, Enhance again, remove proofs (owner,
     2026-12-23: "full access to the design and studio and artwork tools
     that I do"; "Ely can approve too"). Never
     prices: a product's details and prices, decoration pricing and the AI
     allowance stay the owner's (tools/lib/studio-controls.js OWNER_ACTIONS).
     In no preset: it is given on purpose, one person at a time. */
  'designs.manage':        { group: 'Designs',    label: 'Design library, designer controls and artwork tools: everything you can do with designs, approving art included (never prices or payments)', levels: ['off', 'on'] },
};

/* What no helper can ever be given, at any level, by preset or by toggle
   (owner, 2026-10-06: "they never gain these permissions even after
   training"). Tax decisions, money corrections and write-offs, sales credit,
   the books, staff and pay. These are not in PERMISSIONS at all, so there is
   no toggle to turn on; their routes are 'owner' in ROUTES, and a test checks
   every one stays that way. Reading the books is the one exception (owner,
   2026-10-09: "build read only finance" for the bookkeeper): finances.view
   opens the Finances page and its reports, and every change stays here. */
const NEVER_STAFF = [
  'POST /admin/certificates/:id/review',
  'POST /admin/quotes/:code/exemption',
  'POST /admin/quote/:code/correct-payment',
  'POST /admin/quote/:code/text-consent',
  'POST /admin/quote/:code/settle',
  'POST /admin/quote/:code/confirm-payment',
  'POST /admin/unlinked/:id/apply',
  'POST /admin/unlinked/:id/tax',
  'POST /admin/unlinked/:id/refund',
  'POST /admin/quote/:code/credit',
  'POST /admin/quote/:code/sale-type',
  'POST /admin/quote/:code/restore-version',
  'POST /admin/expenses',
  'POST /admin/expenses/:id',
  'POST /admin/expenses/:id/delete',
  'POST /admin/expenses/roll',
  'GET /admin/exports',
  'GET /admin/exports/quotes.csv',
  'POST /admin/tax/remit',
  'POST /admin/quote/:code/costs',
  'GET /admin/staff',
  'POST /admin/staff',
  'POST /admin/staff/:id',
  'GET /admin/approvals',
  'POST /admin/approvals/:id',
  'POST /admin/approvals-clear',
  'POST /admin/approvals-clear/undo',
  'GET /admin/commission',
  'POST /admin/commission/pay',
];

/* Starting points, not rules: applying one sets every toggle, and the owner can
   then change any single one. */
const PRESETS = {
  training: {
    label: 'Training',
    note: 'Sees the work, drafts quotes and messages; you approve everything before a customer sees it.',
    perms: {
      'leads.view': 'on', 'quotes.view': 'on', 'quotes.draft': 'on',
      'quotes.send': 'approval', 'quotes.discount': 'approval',
      'customers.view': 'on', 'customers.message': 'approval',
      'orders.view': 'on', 'art.request': 'on', 'kb.edit': 'approval', 'jobs.schedule': 'on',
    },
  },
  /* Designers see their design jobs and nothing else (owner, 2026-10-06: "no
     access to things that don't pertain to them"): no quote or production
     board, no prices, no customer list, no studio orders, no leads. Proof
     messages go out through the system, so the customer's address is never
     shown to them. */
  design: {
    label: 'Design training',
    note: 'Sees only their design jobs, uploads proofs and writes proof messages; you approve each message before it is sent.',
    perms: {
      'jobs.design': 'on', 'jobs.schedule': 'on', 'customers.message': 'approval',
      'proofs.upload': 'on', 'art.work': 'on', 'kb.edit': 'approval',
    },
  },
  designer: {
    label: 'Designer',
    note: 'Design training signed off: sends proofs to customers themselves. Still sees only their design jobs.',
    perms: {
      'jobs.design': 'on', 'jobs.schedule': 'on', 'customers.message': 'on',
      'proofs.upload': 'on', 'art.work': 'on', 'kb.edit': 'approval',
    },
  },
  /* Content, ads, bookkeeping and development happen outside the back
     office (owner, 2026-10-09: they need chat, the Playbook and their
     training without seeing jobs, prices or customers). Team chat, the
     Playbook, Resources, My Day and Training are open to every helper
     ('any' in ROUTES), so this preset switches everything else off and lets
     them suggest Playbook edits for June to approve. The production schedule
     is open to them too (owner, 2026-10-13: all employees), read only. */
  team: {
    label: 'Team (no back office)',
    note: 'Team chat, the Playbook, Resources, their own training and the production schedule (read only). No quotes, prices or customer list.',
    perms: { 'kb.edit': 'approval', 'jobs.schedule': 'on' },
  },
  /* The Team preset plus the software leads board (plan PR 4): the software
     sales agent's own prospects and the finder's software search. */
  software: {
    label: 'Software sales',
    note: 'Team chat, the Playbook, Resources, their training and the production schedule, plus their own Software leads board and its AI finder.',
    perms: { 'kb.edit': 'approval', 'jobs.schedule': 'on', 'software.leads': 'on' },
  },
  'dual-sales': {
    label: 'June’s Tees + COS sales (review required)',
    note: 'Draft apparel quotes and messages for owner review, plus own software leads. No finance, staff, tax or payout access.',
    perms: {
      'leads.view': 'on', 'quotes.view': 'on', 'quotes.draft': 'on',
      'quotes.send': 'approval', 'quotes.discount': 'approval',
      'customers.view': 'on', 'customers.message': 'approval',
      'orders.view': 'on', 'art.request': 'on', 'kb.edit': 'approval', 'jobs.schedule': 'on', 'software.leads': 'on',
    },
  },
  'design-marketing': {
    label: 'Design + marketing & light sales (review required)',
    note: 'Design work and proofs, plus apparel leads and draft quotes/messages for review. Publishing happens through approved tools. No finance, staff, tax or payout access.',
    perms: {
      'jobs.design': 'on', 'jobs.schedule': 'on', 'proofs.upload': 'on', 'art.work': 'on',
      'leads.view': 'on', 'quotes.view': 'on', 'quotes.draft': 'on', 'quotes.send': 'approval',
      'customers.view': 'on', 'customers.message': 'approval', 'kb.edit': 'approval',
    },
  },
  /* Where the two combined roles move up to once their training is signed
     off (tracks.js `trained`; owner, 2026-11-18): the apparel side becomes
     Supervised, and the design side sends proofs and messages itself, as a
     Designer does. Everything else in the role stays as it was. */
  'dual-sales-trained': {
    label: 'June’s Tees + COS sales (trained)',
    note: 'Apparel training signed off: sends quotes up to $500 and messages customers; discounts still come to you. Own software leads.',
    perms: {
      'leads.view': 'on', 'leads.dismiss': 'on', 'quotes.view': 'on', 'quotes.draft': 'on',
      'quotes.send': { level: 'on', maxTotal: 500 }, 'quotes.discount': 'approval',
      'customers.view': 'on', 'customers.message': 'on', 'production.stage': 'on',
      'orders.view': 'on', 'proofs.upload': 'on', 'art.request': 'on', 'certificates.prescreen': 'on', 'reviews.manage': 'on',
      'kb.edit': 'approval', 'jobs.schedule': 'on', 'software.leads': 'on',
    },
  },
  'design-marketing-trained': {
    label: 'Design + marketing & light sales (trained)',
    note: 'Training signed off: sends proofs and messages to customers itself. Quotes still come to you before they go.',
    perms: {
      'jobs.design': 'on', 'jobs.schedule': 'on', 'proofs.upload': 'on', 'art.work': 'on',
      'leads.view': 'on', 'quotes.view': 'on', 'quotes.draft': 'on', 'quotes.send': 'approval',
      'customers.view': 'on', 'customers.message': 'on', 'kb.edit': 'approval',
    },
  },
  /* The Team preset plus read-only Finances: what a bookkeeper needs to
     close a month, and nothing that changes the books. */
  books: {
    label: 'Bookkeeper (read-only finances)',
    note: 'Team chat, the Playbook and training, plus the Finances page and its reports to read and download. Cannot change anything there.',
    perms: { 'kb.edit': 'approval', 'finances.view': 'on', 'jobs.schedule': 'on' },
  },
  supervised: {
    label: 'Supervised',
    note: 'Sends quotes up to $500 and messages customers; discounts still come to you.',
    perms: {
      'leads.view': 'on', 'leads.dismiss': 'on', 'quotes.view': 'on', 'quotes.draft': 'on',
      'quotes.send': { level: 'on', maxTotal: 500 }, 'quotes.discount': 'approval',
      'customers.view': 'on', 'customers.message': 'on', 'production.stage': 'on',
      'orders.view': 'on', 'proofs.upload': 'on', 'art.request': 'on', 'certificates.prescreen': 'on', 'reviews.manage': 'on',
      'kb.edit': 'approval', 'jobs.schedule': 'on',
    },
  },
  trusted: {
    label: 'Trusted',
    note: 'Runs sales day to day: any quote, discounts up to 10%, cancels and restores.',
    perms: {
      'leads.view': 'on', 'leads.dismiss': 'on', 'quotes.view': 'on', 'quotes.draft': 'on',
      'quotes.send': 'on', 'quotes.discount': { level: 'on', maxPct: 10 }, 'quotes.manage': 'on',
      'customers.view': 'on', 'customers.message': 'on', 'production.stage': 'on',
      'orders.view': 'on', 'proofs.upload': 'on', 'art.request': 'on', 'certificates.prescreen': 'on', 'reviews.manage': 'on',
      'kb.edit': 'on', 'jobs.schedule': 'on',
    },
  },
};

/* The preset a new helper starts on for each training path: the path's own
   training preset, or Training for sales. */
const TRACK_PRESET = require('./tracks').PRESET_FOR_TRACK;
function presetForTrack(track) {
  return Object.prototype.hasOwnProperty.call(TRACK_PRESET, track) ? TRACK_PRESET[track] : 'training';
}

/** The preset to apply when June saves a helper's training path, or null.
 *  Only on a real change of path with the box ticked: saving the same path
 *  never resets a trained helper's permissions (code review, 2026-11-18). */
function presetOnPathChange(fromTrack, toTrack, applyBox) {
  return applyBox && fromTrack !== toTrack ? presetForTrack(toTrack) : null;
}

/* Every admin route, and the permission a helper needs for it.
   'owner'  only the owner, whatever toggles are set.
   'any'    any signed-in helper (the menu counts, the sign-in redirect).
   A list of permissions means any one of them opens the route.
   The key is "<METHOD> <route path as written in server.js>"; a route
   registered for several paths is keyed by the paths joined with "|". */
const ROUTES = {
  'POST /admin/orders/create': 'owner',
  'GET /admin/inventory': 'owner',
  'GET /admin': 'any',
  'GET /admin/data': 'owner',
  'GET /admin/nav-counts': 'any',
  'GET /admin/go': 'any',
  'GET /admin/api/test-email': 'owner',

  'GET /admin/leads': 'leads.view',
  'POST /admin/leads/dismiss-old': 'leads.dismiss',
  'POST /admin/lead/:id/dismiss': 'leads.dismiss',
  'POST /admin/cart/dismiss': 'leads.dismiss',

  'GET /admin/quotes': 'quotes.view',
  'GET /admin/production': 'quotes.view',
  'GET /admin/production/:code': 'quotes.view',
  'GET /admin/production/:code/sent-file/:id/:n': 'quotes.view',
  /* A file a customer's emailed reply carried (2026-10-06). */
  'GET /admin/production/:code/reply-file/:id/:n': 'quotes.view',
  /* The customer's artwork, one original or all of them zipped (2026-10-06).
     A designer reaches the same files from their design page. */
  'GET /admin/production/:code/artwork/:n': 'quotes.view',
  'GET /admin/production/:code/artwork.zip': 'quotes.view',
  'POST /admin/production/:code/sizes/start': 'quotes.view',
  'POST /admin/production/:code/sizes/close': 'quotes.view',
  'GET /admin/quote/new|/admin/quote/:code/edit': 'quotes.draft',
  'GET /admin/api/quotes/prior': 'quotes.draft',
  'POST /admin/api/sign-price': 'quotes.draft',
  'POST /admin/api/quotes|/admin/api/quotes/:code': 'quotes.draft',
  'POST /admin/quote/:code/cancel': 'quotes.manage',
  'POST /admin/quote/:code/uncancel': 'quotes.manage',
  'POST /admin/quote/:code/reinstate': 'quotes.manage',
  'POST /admin/quote/:code/follow-up': 'quotes.manage',
  'POST /admin/quote/:code/snooze': 'quotes.manage',

  'POST /admin/quote/:code/step': 'production.stage',
  'POST /admin/quote/:code/stage': 'production.stage',
  'POST /admin/quote/:code/mark': 'production.stage',
  'POST /admin/quote/:code/ready-date': 'owner',
  'POST /admin/quote/:code/target': 'production.stage',
  'POST /admin/quote/:code/shipping': 'production.stage',
  'POST /admin/quote/:code/shipping-fee': 'quotes.price',
  'GET /admin/shipping': 'production.stage',
  'POST /admin/shipping/shipped': 'production.stage',
  'POST /admin/studio/:id/delivered': 'production.stage',
  'POST /admin/studio/hide': 'leads.dismiss',
  /* A studio order's own page and messages (2026-11-23): the same permissions
     as a quote job's, and orders.view to open it. Each message route checks
     orders.view itself as well. */
  'GET /admin/studio/:id': 'orders.view',
  'GET /admin/studio/:id/sent-file/:mid/:n': 'orders.view',
  'GET /admin/studio/:id/reply-file/:mid/:n': 'orders.view',
  'POST /admin/studio/:id/stage': 'production.stage',
  'POST /admin/studio/:id/message': 'customers.message',
  'POST /admin/studio/:id/replies-handled': 'customers.message',
  'POST /admin/api/studio/:id/suggest-reply': 'customers.message',
  'POST /admin/api/studio/:id/review-message': 'customers.message',
  'GET /admin/cut-sheets': 'owner',
  'POST /admin/cut-sheets/make': 'owner',
  'GET /admin/cut-sheets/job/:job': 'owner',
  'POST /admin/settings/auto-art': 'owner',
  'POST /admin/shipping/address': 'production.stage',
  'POST /admin/shipping/check': 'production.stage',
  'POST /admin/shipping/buy': 'shipping.labels',
  'GET /admin/gooten': 'gooten.send',
  'POST /admin/gooten/designer': 'owner',
  'POST /admin/gooten/designer/all': 'owner',
  'POST /admin/gooten/on-sale': 'owner',
  /* The product check (owner, 2026-12-26: Ely checks every Gooten product,
     approves it or sends it back): the design back end. Asking a helper to
     do it is the owner's. No price or cost is on the page. */
  'GET /admin/gooten/check': 'designs.manage',
  'POST /admin/gooten/check': 'designs.manage',
  'POST /admin/gooten/check/ask': 'owner',
  'GET /admin/send-backs': 'owner',
  'POST /admin/send-backs': 'owner',
  'POST /admin/gooten/check/photo': 'designs.manage',
  'POST /admin/gooten/check/photo/reset': 'designs.manage',
  'GET /admin/cost-review': 'owner',
  'POST /admin/cost-review': 'owner',
  /* Prices are the owner's (2026-10-08 price lock): working them out and approving them. */
  'POST /admin/gooten/prices': 'owner',
  'POST /admin/gooten/prices/approve': 'owner',
  'GET /admin/gooten/prices/all': 'owner',
  'POST /admin/gooten/prices/approve-all': 'owner',
  'POST /admin/quote/:code/gooten/prepare': 'gooten.send',
  'POST /admin/quote/:code/gooten/discard': 'gooten.send',
  'POST /admin/quote/:code/gooten/send': 'gooten.send',
  'POST /admin/quote/:code/gooten/check': 'gooten.send',
  /* A designer order bought from Gooten (plan step 3): the same toggle. */
  'GET /admin/studio/:id/gooten': 'gooten.send',
  'POST /admin/studio/:id/gooten/prepare': 'gooten.send',
  'POST /admin/studio/:id/gooten/discard': 'gooten.send',
  'POST /admin/studio/:id/gooten/send': 'gooten.send',
  'POST /admin/studio/:id/gooten/check': 'gooten.send',

  /* Local delivery. Running the day is production work; what it costs and
     where it goes (zones, fees, windows, the courier's rates) is the owner's. */
  'GET /admin/delivery': 'production.stage',
  'GET /admin/delivery/job/:id': 'production.stage',
  'POST /admin/delivery/job/:id/move': 'production.stage',
  'POST /admin/delivery/job/:id/status': 'production.stage',
  'POST /admin/delivery/job/:id/courier': 'production.stage',
  'POST /admin/delivery/window-courier': 'production.stage',
  'POST /admin/delivery/day-move': 'production.stage',
  'GET /admin/delivery/new': 'production.stage',
  'POST /admin/delivery/new': 'production.stage',
  'GET /admin/delivery/settings': 'owner',
  'POST /admin/delivery/settings/zone': 'owner',
  'POST /admin/delivery/settings/zone/:id/delete': 'owner',
  'POST /admin/delivery/settings/window': 'owner',
  'POST /admin/delivery/settings/window/:id/delete': 'owner',
  'POST /admin/delivery/settings/blackout': 'owner',
  'POST /admin/delivery/settings/blackout/delete': 'owner',
  'POST /admin/delivery/settings/partner': 'owner',

  'POST /admin/quote/:code/message': 'customers.message',
  /* "No reply needed" on a customer's message (2026-10-06). */
  'POST /admin/quote/:code/replies-handled': 'customers.message',
  /* The owner records that a customer agreed to texts somewhere the shop's
     number could not see (2026-10-15). Consent is the owner's word, never a helper's. */
  'POST /admin/quote/:code/text-consent': 'owner',
  /* Skip one automatic reminder on a job (2026-10-15): it stops a message, so the same permission. */
  'POST /admin/quote/:code/skip-reminder': 'customers.message',
  'POST /admin/quote/:code/email': 'customers.message',
  /* Text the quote link from the shop's number (2026-10-19): the email's twin. */
  'POST /admin/quote/:code/text': 'customers.message',
  /* Email and text it in one tap (2026-10-24): both at once, so the same permission. */
  'POST /admin/quote/:code/send': 'customers.message',
  'POST /admin/quote/:code/milestone-text': 'customers.message',
  /* Marks a quote as sent by text or by hand (2026-10-06): sending, so the same permission. */
  'POST /admin/quote/:code/delivered': 'customers.message',
  'POST /admin/quote/:code/receipt': 'customers.message',
  'GET /admin/customers': 'customers.view',
  'GET /admin/customer': 'customers.view',
  /* Find an order: a quote code opens its job page, else a customer search. */
  'GET /admin/find': 'customers.view',
  'GET /admin/orders': 'orders.view',

  'GET /admin/reviews': 'reviews.manage',
  'POST /admin/reviews/google-reply': 'reviews.manage',
  'POST /admin/reviews/google-reply/send': 'reviews.manage',
  'POST /admin/reviews/:id': 'reviews.manage',
  'POST /admin/reviews/backfill': 'owner',

  'GET /admin/certificates': 'certificates.prescreen',
  'GET /admin/certificates/:id/file': 'certificates.prescreen',
  'POST /admin/quote/:code/certificate': 'certificates.prescreen',
  'POST /admin/certificates/:id/review': 'owner',
  'POST /admin/quotes/:code/exemption': 'owner',

  /* A helper's cash payment is recorded unconfirmed and counts for
     nothing (commission included) until the owner confirms it. Correcting,
     voiding, writing off and moving payments are the owner's alone. */
  'POST /admin/quote/:code/mark-paid': 'payments.record',
  'POST /admin/quote/:code/confirm-payment': 'owner',
  'POST /admin/quote/:code/correct-payment': 'owner',
  'POST /admin/quote/:code/settle': 'owner',
  'POST /admin/unlinked/:id/apply': 'owner',

  // Quote history: anyone who can see the job reads it; only the owner restores.
  'POST /admin/quote/:code/restore-version': 'owner',
  'POST /admin/followups/:id/done': 'owner',

  /* A designer's own board, and the job page with no money on it. The
     schedule opens the same job page for any open job (designJobFor). */
  'GET /admin/design': ['jobs.design', 'designs.manage'],
  'GET /admin/schedule': 'jobs.schedule',
  'GET /admin/design/:code': ['jobs.design', 'jobs.schedule', 'designs.manage'],
  'GET /admin/design/:code/artwork/:n': ['jobs.design', 'jobs.schedule', 'designs.manage'],
  'GET /admin/design/:code/artwork.zip': ['jobs.design', 'jobs.schedule', 'designs.manage'],
  'GET /admin/design/:code/sent-file/:id/:n': ['jobs.design', 'jobs.schedule', 'designs.manage'],
  'GET /admin/design/:code/reply-file/:id/:n': ['jobs.design', 'jobs.schedule', 'designs.manage'],
  'POST /admin/design/:code/note': ['jobs.design', 'jobs.schedule', 'designs.manage'],

  'GET /admin/discounts': 'discounts.manage',
  'POST /admin/discounts': 'discounts.manage',
  // The reintroduction campaign texts and emails the whole list: the owner's call.
  'GET /admin/campaign': 'owner',
  // When to prep, advertise and stop orders for each occasion: the owner's plan.
  'GET /admin/marketing-calendar': 'owner',
  'GET /admin/campaign/sign': 'owner',
  'POST /admin/campaign/test': 'owner',
  'POST /admin/campaign/text': 'owner',
  'POST /admin/campaign/email': 'owner',
  // Business Partners: the invite emails the whole list, and switching a
  // business off or merging one changes what discounts it gets.
  'POST /admin/campaign/partners/test': 'owner',
  'POST /admin/campaign/partners/email': 'owner',
  'GET /admin/partners': 'owner',
  'POST /admin/partners/action': 'owner',
  'POST /admin/discounts/send': 'discounts.manage',
  'POST /admin/discounts/off': 'discounts.manage',
  'POST /admin/discounts/on': 'discounts.manage',
  'POST /admin/discounts/remove': 'discounts.manage',

  'GET /admin/dashboard': 'dashboard.view',

  'GET /admin/finances': 'finances.view',
  'POST /admin/expenses': 'owner',
  'POST /admin/expenses/:id': 'owner',
  'POST /admin/expenses/:id/delete': 'owner',
  'POST /admin/expenses/roll': 'owner',
  'GET /admin/exports': 'owner',
  'GET /admin/exports/quotes.csv': 'owner',
  'GET /admin/exports/payments.csv': 'finances.view',
  'GET /admin/exports/expenses.csv': 'finances.view',
  'GET /admin/exports/unlinked.csv': 'finances.view',
  'GET /admin/tax.csv': 'finances.view',
  'POST /admin/tax/remit': 'owner',
  'POST /admin/unlinked/:id/tax': 'owner',
  'POST /admin/unlinked/:id/refund': 'owner',
  'POST /admin/quote/:code/costs': 'owner',

  // The staff workspace itself.
  'GET /admin/games': 'owner',
  'GET /admin/games/state': 'owner',
  'POST /admin/games/create': 'owner',
  'POST /admin/games/action': 'owner',
  'GET /admin/quest': 'any',
  'POST /admin/quest': 'any',
  'GET /admin/my-day': 'any',
  /* The occasion kit's staff preview (tools/lib/kit.js; owner, 2026-12-26:
     "a preview link to show ely and myra"): any helper may look at it and
     price a kit. Sending one from the preview makes a real lead and quote,
     so that stays the owner's. */
  'GET /admin/kit': 'any',
  'GET /admin/kit/page/:slug': 'any',
  'GET /admin/api/kit': 'any',
  'POST /admin/api/kit/price': 'any',
  'POST /admin/api/kit/order': 'owner',
  'GET /admin/my-day/checklist.json': 'any',
  'POST /admin/my-day/checklist.json': 'any',
  'GET /admin/shift-reports': 'any',
  'POST /admin/shift-reports': 'any',
  /* A helper answers which time zone they work from, once (owner, 2026-10-16). */
  'POST /admin/my-time-zone': 'any',
  'GET /admin/agreement': 'any',
  'POST /admin/agreement': 'any',
  'GET /admin/agreement/:id': 'owner',
  /* Homepage picks (tools/lib/home-picks.js): every helper may look; the
     save itself checks it is the helper's own turn this week, or the owner. */
  'GET /admin/home-picks': 'any',
  'POST /admin/home-picks': 'any',
  'GET /admin/playbook': 'any',
  'GET /admin/playbook/:id': 'any',
  'POST /admin/playbook': 'kb.edit',
  'POST /admin/playbook/:id': 'kb.edit',
  'GET /admin/api/playbook/replies': 'any',
  /* The blog (blog.write): publishing, taking down and deleting inside the
     save route are the owner's alone (blogSave checks). */
  'GET /admin/blog': 'blog.write',
  'GET /admin/blog/:id': 'blog.write',
  'POST /admin/blog/:id': 'blog.write',
  'POST /admin/blog/upload': 'blog.write',
  'POST /admin/blog/:id/upload': 'blog.write',
  'GET /admin/blog/:id/preview': 'blog.write',
  'POST /admin/api/blog-photo-signature': 'blog.write',
  'POST /admin/lead/:id/note': 'leads.view',
  'POST /admin/lead/:id/email': 'customers.message',
  'POST /admin/lead/:id/text': 'customers.message',
  'POST /admin/lead/:id/assign': 'leads.view',
  /* Add an email to a lead that has none (2026-11-18). */
  'POST /admin/lead/:id/contact-email': 'leads.view',
  /* Add a phone to a lead that has none (2026-11-19). */
  'POST /admin/lead/:id/contact-phone': 'leads.view',
  'POST /admin/lead/:id/outcome': 'leads.view',
  'POST /admin/leads/add': 'leads.view',
  /* The AI lead finder (tools/lib/lead-finder.js): capped per helper per day. */
  'GET /admin/leads/find': 'leads.view',
  'GET /admin/software-leads': 'software.leads',
  'POST /admin/software-leads': 'software.leads',
  'POST /admin/software-leads/:id': 'software.leads',
  'POST /admin/software-leads/:id/log': 'software.leads',
  'GET /admin/software-leads/find': 'software.leads',
  'POST /admin/software-leads/find': 'software.leads',
  'POST /admin/leads/find': 'leads.view',
  'POST /admin/leads/call': 'leads.view',
  'POST /admin/quote/:code/note': 'quotes.view',
  'POST /admin/weekly-priority': 'owner',
  'GET /admin/tasks': 'owner',
  'POST /admin/tasks': 'any',
  'POST /admin/tasks/:id/done': 'any',
  'GET /admin/tasks/:id/file/:n': 'any',
  'POST /admin/api/task-file-signature': 'any',
  'GET /admin/work-schedule': 'any',
  'POST /admin/work-schedule': 'owner',
  'POST /admin/tasks/:id/start': 'any',
  'GET /admin/projects': 'any',
  'GET /admin/projects/:id': 'any',
  'GET /admin/projects/:id/file/:n': 'any',
  'POST /admin/projects': 'owner',
  'POST /admin/projects/:id/steps': 'owner',
  'POST /admin/projects/:id/steps/:taskId': 'owner',
  'POST /admin/projects/:id/files': 'owner',
  'POST /admin/projects/:id/archive': 'owner',
  'POST /admin/projects/:id/guide': 'owner',
  'POST /admin/projects/:id/guide-text': 'owner',
  /* The backlogs (owner, 2026-10-21): only the owner fills and orders them. */
  'POST /admin/tasks/templates': 'owner',
  'POST /admin/tasks/templates/starters': 'owner',
  'POST /admin/tasks/templates/:id/top': 'owner',
  'POST /admin/tasks/templates/:id/archive': 'owner',
  /* The tools the team works in: everyone reads the list; only the owner edits it. */
  'GET /admin/resources': 'any',
  'POST /admin/resources': 'owner',
  'POST /admin/resources/:id': 'owner',
  /* Shared logins (owner, 2026-10-16): the owner shares and cancels; a helper
     opens only their own, once (checked in the handler). */
  'POST /admin/shared-logins': 'owner',
  'POST /admin/shared-logins/:id/cancel': 'owner',
  'POST /admin/shared-logins/:id/open': 'any',
  'POST /admin/quote/:code/credit': 'owner',
  // Shop lead or rep lead: decided by the records; only the owner relabels (tools/lib/sales-credit.js).
  'POST /admin/quote/:code/sale-type': 'owner',
  'GET /admin/my-earnings': 'any',
  'GET /admin/my-stats': 'any',
  'GET /admin/tour': 'any',
  'POST /admin/tour/:key': 'any',
  // Timeclock (tools/lib/timeclock.js): a helper's own clock; the owner reviews and approves.
  'GET /admin/clock': 'any',
  'POST /admin/clock/in': 'any',
  'POST /admin/clock/out': 'any',
  'POST /admin/clock/finish': 'any',
  'POST /admin/clock/ping': 'any',
  'GET /admin/timeclock': 'owner',
  'POST /admin/timeclock/shift': 'owner',
  'POST /admin/timeclock/shift/:id': 'owner',
  'POST /admin/timeclock/timeproof': 'owner',
  'POST /admin/timeclock/approve': 'owner',
  'POST /admin/bonuses': 'owner',
  'POST /admin/bonuses/:id/delete': 'owner',
  'POST /admin/incentives': 'owner',
  'POST /admin/incentives/:id/end': 'owner',
  'POST /admin/incentives/:id/award': 'owner',
  'GET /admin/training': 'any',
  'POST /admin/training/read': 'any',
  'POST /admin/training/tip': 'any',
  'GET /admin/training/quiz/:key': 'any',
  'GET /admin/training/lesson/:id': 'any',
  'GET /admin/training/paths': 'owner',
  'GET /admin/training/attempts': 'owner',
  'GET /admin/training/quiz/:key/result/:id': 'any',
  'POST /admin/api/proof-signature': 'proofs.upload',
  'POST /admin/quote/:code/proofs': 'proofs.upload',
  'POST /admin/quote/:code/proofs/remove': 'designs.manage',
  'POST /admin/quote/:code/art/request': ['art.request', 'designs.manage'],
  'POST /admin/quote/:code/art/work': 'art.work',
  'POST /admin/quote/:code/art/file': 'art.work',
  'POST /admin/api/art-signature': 'art.work',
  /* Files for an email from the job page (2026-10-06). */
  'POST /admin/api/message-file-signature': 'customers.message',
  /* Ask Claude for a suggested reply on the job page (2026-10-06). */
  'POST /admin/api/quote/:code/suggest-reply': 'customers.message',
  'POST /admin/api/lead/:id/suggest-followup': 'customers.message',
  'POST /admin/api/lead/:id/call-script': 'customers.message',
  /* Claude reads a message for accuracy and tone before it is sent. */
  'POST /admin/api/quote/:code/review-message': 'customers.message',
  /* Approving final art and the owner's art tools: also a helper with the
     design back end (designs.manage; owner, 2026-12-23: "Ely can approve too"). */
  'POST /admin/quote/:code/art/decide': 'designs.manage',
  /* Fix the words in the final art (tools/lib/art-fix.js). */
  'GET /admin/quote/:code/art/fix/:n': 'designs.manage',
  'GET /admin/quote/:code/art/fix/:n/source': 'designs.manage',
  'POST /admin/quote/:code/art/fix/:n': 'designs.manage',
  'GET /admin/art-fix/font': 'designs.manage',
  'GET /admin/art-fix.js': 'designs.manage',
  'POST /admin/quote/:code/art/ack': 'art.work',
  'POST /admin/quote/:code/photo-enhance': 'designs.manage',
  'POST /admin/quote/:code/art/cut-tag': 'art.work',
  'POST /admin/quote/:code/art/cut-make': 'designs.manage',
  'POST /admin/job-notes': 'any',
  'POST /admin/job-notes/:id/address': 'any',
  'POST /admin/job-notes/:id/edit': 'any',
  'GET /admin/job-notes/:id/file/:n': 'any',
  'POST /admin/training/quiz/:key': 'any',
  'POST /admin/training/signoff': 'owner',
  'POST /admin/training/tips-reset': 'owner',
  'POST /admin/training/restart': 'owner',
  'POST /admin/training/gap': 'owner',
  'GET /admin/training/exam/:key': 'any',
  'POST /admin/feedback': 'owner',
  'GET /admin/team-chat': 'any',
  'POST /admin/team-chat': 'any',
  'POST /admin/team-chat/edit': 'any',
  /* A helper opens a direct chat with a teammate (2026-11-18). */
  'POST /admin/team-chat/start': 'any',
  'GET /admin/api/team-chat': 'any',
  'POST /admin/api/chat-file-signature': 'any',
  'GET /admin/team-chat/file/:kind/:id': 'any',
  'POST /admin/team-chat/alerts': 'any',
  'POST /admin/team-chat/channels': 'owner',
  /* The Mailbox: every route checks the conversation itself (mailThreadFor;
     the bulk Done/Reopen through MAIL_MINE_SQL, the same rule in SQL). */
  'GET /admin/mailbox': 'any',
  'GET /admin/mailbox/new': 'any',
  'POST /admin/mailbox': 'any',
  'GET /admin/mailbox/:id': 'any',
  'POST /admin/mailbox/:id/reply': 'any',
  'POST /admin/mailbox/:id/status': 'any',
  'POST /admin/mailbox/bulk': 'any',
  'POST /admin/mailbox/:id/edit': 'any',
  'POST /admin/mailbox/:id/project': 'any',
  'GET /admin/mailbox/file/:id': 'any',
  /* Notifications: each route reads and writes only the caller's own rows. */
  'GET /admin/notifications': 'any',
  'POST /admin/notifications/:id/open': 'any',
  'POST /admin/notifications/read-all': 'any',
  'GET /admin/notifications/settings': 'any',
  'POST /admin/notifications/settings': 'any',
  'GET /admin/staff': 'owner',
  'POST /admin/staff': 'owner',
  'POST /admin/staff/:id': 'owner',
  'GET /admin/artwork': 'art.work',
  'GET /admin/artwork/data': 'art.work',
  'GET /admin/artwork/source': 'art.work',
  'GET /admin/artwork/file': 'art.work',
  'POST /admin/artwork/preview': 'art.work',
  'POST /admin/artwork/save': 'art.work',
  'POST /admin/artwork/submit': 'art.work',
  /* The design back end (designs.manage). Inside Designer controls the
     saves that change a price stay the owner's: the handler refuses them
     (tools/lib/studio-controls.js OWNER_ACTIONS). Design requests are
     customer jobs: a helper with the switch sees every one, with no
     payments (owner, 2026-12-23), so they can start without being told. */
  'GET /admin/studio-controls/stock': 'designs.manage',
  'POST /admin/studio-controls/stock': 'designs.manage',
  'GET /admin/studio-controls': 'designs.manage',
  'GET /admin/studio-controls/data': 'designs.manage',
  'POST /admin/studio-controls/data': 'designs.manage',
  'POST /admin/studio-controls/upload': 'designs.manage',
  'GET /admin/design-requests': 'designs.manage',
  'GET /admin/design-library/master': 'designs.manage',
  'POST /admin/design-library/master': 'designs.manage',
  'GET /admin/design-library': 'designs.manage',
  'POST /admin/design-library': 'designs.manage',
  'POST /admin/design-library/delete': 'designs.manage',
  'POST /admin/design-library/restore': 'designs.manage',
  'POST /admin/design-library/live': 'designs.manage',
  'POST /admin/design-library/changes': 'designs.manage',
  'GET /admin/approvals': 'owner',
  'POST /admin/approvals/:id': 'owner',
  'POST /admin/approvals-clear': 'owner',
  'POST /admin/approvals-clear/undo': 'owner',
  'POST /admin/approvals/:id/edit': 'any',
  'GET /admin/activity': 'owner',
  'GET /admin/team': 'owner',
  'POST /admin/team/hours': 'owner',
  'GET /admin/commission': 'owner',
  // Hiring is the owner's alone: applicants' answers and the scores.
  'GET /admin/hiring': 'owner',
  'POST /admin/hiring': 'owner',
  'GET /admin/hiring/test': 'owner',
  'GET /admin/hiring/:id': 'owner',
  'POST /admin/hiring/:id/grade': 'owner',
  'POST /admin/hiring/:id/link': 'owner',
  'POST /admin/hiring/:id/round2': 'owner',
  'POST /admin/hiring/:id/name': 'owner',
  'POST /admin/hiring/:id/decision': 'owner',
  'POST /admin/hiring/:id/fee': 'owner',
  'POST /admin/hiring/:id/cancel': 'owner',
  'POST /admin/commission/pay': 'owner',
};

function routeKey(method, routePath) {
  const p = Array.isArray(routePath) ? routePath.join('|') : String(routePath || '');
  // HEAD is served by the GET route.
  const m = String(method || '').toUpperCase() === 'HEAD' ? 'GET' : String(method || '').toUpperCase();
  return `${m} ${p}`;
}

/** The permission a route needs, or null when the table does not name it. */
function permForRoute(method, routePath) {
  return ROUTES[routeKey(method, routePath)] || null;
}

/** A stored permission value → { level, ...limits }. Anything unrecognised is
 *  'off', so a typo in the database can only ever take access away. */
/** A permission's limits, as [{ key, label, unit, field }]; `field` is the
 *  form input's prefix (limit_, limit2_). */
function limitsOf(def) {
  return [[def.limit, 'limit_'], [def.limit2, 'limit2_']].filter(([l]) => l).map(([l, field]) => ({ ...l, field }));
}

function normalizePerm(key, raw) {
  const def = PERMISSIONS[key];
  if (!def) return { level: 'off' };
  let level = 'off';
  const out = {};
  if (typeof raw === 'string') level = raw;
  else if (raw && typeof raw === 'object') {
    level = String(raw.level || 'off');
    for (const lim of limitsOf(def)) {
      const n = Number(raw[lim.key]);
      if (Number.isFinite(n) && n >= 0) out[lim.key] = n;
    }
  }
  if (!LEVELS.includes(level)) level = 'off';
  /* A level the toggle does not offer is folded to the nearest one it does:
     'approval' on a view-only permission is off, since there is nothing for
     the owner to approve; 'off' on quotes.send is 'approval', because a
     helper who can draft a quote must still be able to hand it over. */
  if (!def.levels.includes(level)) {
    level = def.levels.includes('approval') && level !== 'on' ? 'approval' : 'off';
  }
  return { level, ...out };
}

/** The permission set a preset gives, fully normalised. */
function presetPerms(name) {
  const p = PRESETS[name];
  if (!p) return null;
  const out = {};
  for (const key of Object.keys(PERMISSIONS)) out[key] = normalizePerm(key, p.perms[key]);
  return out;
}

/** Everything an actor may do, fully normalised. The owner is 'on' for all. */
function effectivePerms(actor) {
  const out = {};
  for (const key of Object.keys(PERMISSIONS)) {
    out[key] = actor && actor.kind === 'owner'
      ? { level: 'on' }
      : normalizePerm(key, actor && actor.perms && actor.perms[key]);
  }
  return out;
}

function levelOf(actor, key) {
  if (actor && actor.kind === 'owner') return 'on';
  return normalizePerm(key, actor && actor.perms && actor.perms[key]).level;
}

/** May this actor open the route at all? ('approval' counts: they may start
 *  the action; the handler decides whether it is held.) */
function mayUseRoute(actor, method, routePath) {
  if (actor && actor.kind === 'owner') return true;
  if (!actor || actor.kind !== 'staff') return false;
  // Belt and braces: even a ROUTES slip cannot open one of these.
  if (NEVER_STAFF.includes(routeKey(method, routePath))) return false;
  const need = permForRoute(method, routePath);
  if (!need || need === 'owner') return false;
  if (need === 'any') return true;
  if (Array.isArray(need)) return need.some((k) => levelOf(actor, k) !== 'off');
  return levelOf(actor, need) !== 'off';
}

/* ── Quotes: does this save go straight out, or wait for the owner? ─────────
   `quote` is the saved row's money: total, and the list price the lines were
   discounted from. Returns { held: bool, reasons: [..] } — every reason, so the
   helper is told all of them at once. */
function quoteNeedsApproval(actor, { total, listTotal, discountPct, customPriced = 0, forStaff = false, pieces = null } = {}) {
  if (!actor || actor.kind === 'owner') return { held: false, reasons: [] };
  const reasons = [];
  /* A quote whose email or phone is a staff member's: a helper selling to
     themselves (or a teammate) sets their own price and earns on it. */
  if (forStaff) reasons.push('The customer’s email or phone belongs to someone on the team.');
  const send = normalizePerm('quotes.send', actor.perms && actor.perms['quotes.send']);
  if (send.level !== 'on') reasons.push('Your quotes go to the owner before the customer sees them.');
  else if (send.maxTotal != null && Number(total) > send.maxTotal) {
    reasons.push(`The total is over your $${send.maxTotal} limit.`);
  }
  const pct = Math.max(0, Number(discountPct) || 0,
    listTotal > 0 && total < listTotal ? ((listTotal - total) / listTotal) * 100 : 0);
  if (pct > 0.5) {
    const disc = normalizePerm('quotes.discount', actor.perms && actor.perms['quotes.discount']);
    if (disc.level === 'off') reasons.push('Discounts and below-list prices need the owner.');
    else if (disc.level === 'approval') reasons.push('Discounts and below-list prices go to the owner first.');
    else {
      if (disc.maxPct != null && pct > disc.maxPct + 0.01) {
        reasons.push(`The discount (${Math.round(pct)}%) is over your ${disc.maxPct}% limit.`);
      }
      // Unknown piece count is treated as too few: the owner sees it.
      if (disc.minQty != null && !(Number(pieces) >= disc.minQty)) {
        reasons.push(`Your discounts are only for ${disc.minQty} pieces or more; this quote has ${Number(pieces) || 0}.`);
      }
    }
  }
  /* A line with no product and a typed price has no catalogue price, so how
     far below it is cannot be measured. Unless discounts are fully theirs, the
     owner sees it. */
  if (customPriced > 0) {
    const disc = normalizePerm('quotes.discount', actor.perms && actor.perms['quotes.discount']);
    if (disc.level !== 'on') reasons.push('A custom line with a typed price has no catalogue price to check it against.');
  }
  return { held: reasons.length > 0, reasons };
}

/** The most a helper's discount CODE may take off, in percent: their quote
 *  discount limit when discounts are theirs, else nothing (0). A helper with
 *  discounts fully theirs and no limit gets the 10% a trusted helper has,
 *  since a code, unlike a quote, reaches anyone it is passed to. */
function discountCodeCap(actor) {
  if (!actor || actor.kind === 'owner') return 100;
  const d = normalizePerm('quotes.discount', actor.perms && actor.perms['quotes.discount']);
  if (d.level !== 'on') return 0;
  return d.maxPct != null ? d.maxPct : 10;
}

/* ── Passwords ─────────────────────────────────────────────────────────────
   scrypt with a random salt, stored as "scrypt$<N>$<salt hex>$<hash hex>" so
   the cost can be raised later without breaking stored hashes. */
const SCRYPT_N = 16384;
const MIN_PASSWORD = 12;
const MAX_PASSWORD = 200;

function hashPassword(password) {
  const pw = String(password || '');
  if (pw.length < MIN_PASSWORD || pw.length > MAX_PASSWORD) {
    throw new Error(`Password must be ${MIN_PASSWORD}–${MAX_PASSWORD} characters`);
  }
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 32, { N: SCRYPT_N });
  return `scrypt$${SCRYPT_N}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const pw = String(password || '');
  if (!pw || pw.length > MAX_PASSWORD) return false;
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  if (!Number.isInteger(N) || N < 1024 || N > 1 << 20) return false;
  const salt = Buffer.from(parts[2], 'hex');
  const want = Buffer.from(parts[3], 'hex');
  if (!salt.length || want.length !== 32) return false;
  const got = crypto.scryptSync(pw, salt, 32, { N });
  return crypto.timingSafeEqual(got, want);
}

/** A readable one-off password for the owner to hand over: 4 groups of 4. */
function generatePassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(16);
  let s = '';
  for (let i = 0; i < 16; i++) {
    s += alphabet[bytes[i] % alphabet.length];
    if (i % 4 === 3 && i < 15) s += '-';
  }
  return s;
}

/* ── Sessions ─────────────────────────────────────────────────────────────
   "<staff id>.<session version>.<expiry ms>.<hmac>". The version is the
   staff row's session_version; disabling a helper or resetting their password
   bumps it, which ends every session they have on their next request. */
const STAFF_SESSION_HOURS = 12;

function sign(payload, key) {
  return crypto.createHmac('sha256', key).update(String(payload)).digest('hex');
}

function makeSession(id, version, key, ttlMs = STAFF_SESSION_HOURS * 3600 * 1000, now = Date.now()) {
  if (!key) throw new Error('STAFF_SESSION_SECRET is required');
  const payload = `${Number(id)}.${Number(version)}.${now + ttlMs}`;
  return `${payload}.${sign(payload, key)}`;
}

/** → { id, version } for a valid unexpired session, else null. */
function readSession(value, key, now = Date.now()) {
  if (!key) return null;
  const s = String(value || '');
  if (s.length > 200) return null;
  const m = /^(\d{1,10})\.(\d{1,10})\.(\d{13})\.([0-9a-f]{64})$/.exec(s);
  if (!m) return null;
  const payload = `${m[1]}.${m[2]}.${m[3]}`;
  const want = Buffer.from(sign(payload, key), 'hex');
  const got = Buffer.from(m[4], 'hex');
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  if (Number(m[3]) < now) return null;
  return { id: Number(m[1]), version: Number(m[2]) };
}

/** Reads a permission form from /admin/staff into a stored permission set.
 *  Fields: perm_<key> = level, limit_<key> = number. */
function permsFromForm(body) {
  const b = body || {};
  const out = {};
  for (const [key, def] of Object.entries(PERMISSIONS)) {
    const level = String(b['perm_' + key] || 'off');
    const v = { level };
    for (const lim of limitsOf(def)) {
      const raw = String(b[lim.field + key] ?? '').trim();
      if (raw !== '') v[lim.key] = Number(raw);
    }
    out[key] = normalizePerm(key, v);
  }
  return out;
}

/** Which preset (if any) a permission set is exactly. */
function presetMatching(perms) {
  for (const name of Object.keys(PRESETS)) {
    const p = presetPerms(name);
    const same = Object.keys(PERMISSIONS).every((k) =>
      JSON.stringify(normalizePerm(k, perms && perms[k])) === JSON.stringify(p[k]));
    if (same) return name;
  }
  return null;
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

module.exports = { limitsOf, presetForTrack, presetOnPathChange,
  LEVELS, PERMISSIONS, PRESETS, ROUTES, NEVER_STAFF, STAFF_SESSION_HOURS, MIN_PASSWORD, EMAIL_RE,
  routeKey, permForRoute, normalizePerm, presetPerms, effectivePerms, levelOf, mayUseRoute,
  quoteNeedsApproval, discountCodeCap, hashPassword, verifyPassword, generatePassword,
  makeSession, readSession, permsFromForm, presetMatching,
};
