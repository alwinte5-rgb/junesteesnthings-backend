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

/* The 8 questions of the guide, cut to what a text can ask. Plain GSM-7
   characters and under two segments; no prices, dates or promises. */
const REPLY = "June's Tees: Congrats to your grad! Reply with the grad's name, school colors, ceremony date and " +
  "what you need (family shirts, stole, yard sign, big heads) and we'll get you a quote. " +
  'Or start online: jtees.net/graduation Reply STOP to opt out.';

module.exports = { WORDS, isKeyword, seasonYear, ref, REPLY };
