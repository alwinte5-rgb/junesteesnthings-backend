'use strict';

/* The quote link, texted back to a new enquiry (owner, 2026-12-26: "I want an
   automated link to the create a quotes page when someone says they need a
   quote or have a price or something. It's easier to get them to the right
   place faster. When they can just use the quote page and I dont have to
   answer 30 text messages.").

   Who gets it: the FIRST text from a number new to the shop (it made a new
   lead: server.js textToLead), once in REPEAT_DAYS, and only when nobody has
   texted them since. Never to a number the shop knows: any other enquiry from
   it however old (a form, a call logged on Leads, an earlier text), any job
   ever, or any text the shop ever sent it; a person answers those. Never
   after a STOP. GRAD has its own reply (grad-keyword.js). server.js sends it
   (sendQuoteLinkReplies) from the webhook at any hour, since they wrote first
   (owner, 2027-01-01); what could not go at night, the hourly sweep retries
   from 9am, and a night text it then cannot answer goes to the owner's phone
   at that point (forwardHeldText). Anyone this is not for gets the plain "we
   got it" (auto-reply.js).

   It is an automatic note on their lead, as the GRAD reply is: the lead still
   waits on Leads for a person, and the lead follow-ups (which ask them to
   "reply here with any details") are not started by it. When the same phone
   sends the quote form, the text lead closes itself (CLOSED_REASON), and what
   they texted is copied onto the form's lead. */

const TEMPLATE = 'quote-link';
const REPEAT_DAYS = 30;
const MAX_TRIES = 3;
const FORM = 'jtees.net/contact';
const GRAD_PAGE = 'jtees.net/graduation';
/* How long after the link a quote form from the same phone closes the text lead. */
const CLOSE_WITHIN_DAYS = 30;
const CLOSED_REASON = 'They sent the quote form';

function chicago(now) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).filter((p) => p.type !== 'literal').map((p) => Number(p.value));
  return { y, m, d };
}

/* January to June: graduations run Feb to June and the campaign starts in January. */
function inGradSeason(now = new Date()) {
  return chicago(now).m <= 6;
}

/* Plain GSM-7 characters, at most two segments (153 each); no prices, dates
   or promises; jtees.net only. */
function reply(now = new Date()) {
  return "June's Tees: Thanks for your text! The fastest way to your price is our quote form: " + FORM +
    " Tell us what you need and we'll email your quote." +
    (inGradSeason(now) ? ' Planning a graduation? ' + GRAD_PAGE : '') +
    ' Reply STOP to opt out.';
}

/* The dedupe key (sms_messages_once): at most one a day per phone, so the
   webhook and the sweep can never both send it. The REPEAT_DAYS rule is the
   sender's own check. */
function ref(now = new Date()) {
  const { y, m, d } = chicago(now);
  return `${TEMPLATE}:${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

module.exports = { TEMPLATE, REPEAT_DAYS, MAX_TRIES, FORM, GRAD_PAGE, CLOSE_WITHIN_DAYS, CLOSED_REASON, inGradSeason, reply, ref };
