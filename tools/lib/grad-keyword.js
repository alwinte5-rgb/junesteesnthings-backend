'use strict';

/* "Text us GRAD" (Grad Era 2027, owner 2026-11-28). The campaign's posts, flyer
   and page tell families to text GRAD to the shop number. Whoever does gets the
   grad questions back once a season, as a reply to their own text, so they hear
   from us at once instead of waiting for someone to answer by hand. server.js
   sends it (sendGradKeywordReplies); this file says what counts and what it says.

   Only the keyword on its own: "GRAD", "Grad!", "GRAD2027", "Graduation". A
   sentence ("grad shirts for 12?") is an ordinary enquiry a person answers. */

const WORDS = ['GRAD', 'GRADUATION'];

function isKeyword(text) {
  const w = String(text || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  return WORDS.includes(w);
}

/* The class the season is for: graduations run Feb to June, so from July on a
   GRAD text is about next year's class. */
function seasonYear(now = new Date()) {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit' })
    .formatToParts(now).filter((p) => p.type !== 'literal').map((p) => Number(p.value));
  return m >= 7 ? y + 1 : y;
}

/* The dedupe key: one reply per phone per season (sms_messages_once). */
const ref = (now = new Date()) => 'grad-keyword:' + seasonYear(now);

/* Texts that already answer a GRAD text, so the reply is not sent after
   them: what a person sends (the owner's reply from her phone and the job
   page's message are 'manual', the lead card's "Text them" is 'lead-text'),
   a quote, and this reply itself. Automatic reminders (deposit, pickup...) do
   not count: they say nothing about graduation. */
const ANSWERED_BY = ['manual', 'lead-text', 'quote', 'grad-keyword'];

/* Twilio refusing the number (a landline, a carrier block): tried at most
   this many times, each reported, then left to a person. */
const MAX_TRIES = 3;

/* The 8 questions of the guide, cut to what a text can ask. Plain GSM-7
   characters, at most two segments (153 each); no prices, dates or promises. */
const REPLY = "June's Tees: Congrats to your grad! Reply with the grad's name, school colors, ceremony date and " +
  "what you need (family shirts, stole, yard sign, big heads) and we'll get you a quote. " +
  'Or start online: jtees.net/graduation Reply STOP to opt out.';

module.exports = { WORDS, ANSWERED_BY, MAX_TRIES, isKeyword, seasonYear, ref, REPLY };
