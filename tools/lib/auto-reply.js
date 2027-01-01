'use strict';

/* Every text to the shop gets an answer at once (owner, 2027-01-01: "Any text
 * messages should have an auto response"). A new number gets the quote form
 * (quote-link.js) and GRAD gets the grad questions (grad-keyword.js); everyone
 * else, a customer or someone we already know, gets this "we got it".
 *
 * One per conversation, not one per text: nothing goes when a person, or any
 * automatic answer, has texted them in the last QUIET_HOURS, so a back and
 * forth with June is never interrupted. It goes at any hour, because they
 * wrote first. Never after a STOP, to a blocked caller, or to a tapback
 * ("Liked ..."), which a phone sends by itself.
 *
 * It is not an answer: their text still waits for a person (the board's
 * unanswered list counts only messages a person wrote). */

const { CLOSED } = require('./shop-closed');
const TEMPLATE = 'auto-reply';
const QUIET_HOURS = 12;

const TAPBACK = /^\s*(?:liked|loved|disliked|laughed at|emphasized|questioned|removed an? \w+ from|reacted\b.{1,20}\bto)\s+(?:["“”]|an? (?:image|photo|picture|video|attachment|message))/i;
const isTapback = (text) => TAPBACK.test(String(text || ''));

function chicago(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/** A day the shop is shut on top of nights and weekends (shop-closed.js). */
const closedToday = (now = new Date()) => { const { day } = chicago(now); return CLOSED.some(([a, b]) => a <= day && day <= b); };

/* Plain GSM-7 characters, at most two segments; no prices, dates or promises. */
function body({ open, customer }) {
  return "June's Tees: Thanks for your text! " +
    (open ? 'We got it, and a real person will answer you here.'
      : "We're closed right now, and a real person will answer you when we open (Mon-Fri 10:30am-6pm).") +
    (customer ? ' jtees.net' : ' Need a price? jtees.net/contact') +
    ' Reply STOP to opt out.';
}

/* The dedupe key (sms_messages_once): at most one each half day per phone, so
   two texts that land together cannot both be answered. */
function ref(now = new Date()) {
  const { day, hour } = chicago(now);
  return `${TEMPLATE}:${day}-${hour < 12 ? 'am' : 'pm'}`;
}

module.exports = { TEMPLATE, QUIET_HOURS, isTapback, closedToday, body, ref };
