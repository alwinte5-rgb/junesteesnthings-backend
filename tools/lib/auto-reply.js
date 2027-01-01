'use strict';

/* Every text to the shop gets an answer at once (owner, 2027-01-01: "Any text
 * messages should have an auto response", then: "I want real responses. to go
 * to the quote form or to the product they are asking about"). What it says is
 * worked out from the text (instant-answer.js); this file says when one goes.
 * A new number's first text is answered by quote-link.js's sender and GRAD gets
 * the grad questions (grad-keyword.js); everyone else is answered here.
 *
 * Nothing goes when a person at the shop has texted them in the last
 * QUIET_HOURS, so a back and forth with June is never interrupted. After an
 * automatic answer, a new question ("Hi", then "how much for 10 shirts?") is
 * answered too, never the same words twice and at most MAX_ANSWERS in that
 * time. It goes at any hour, because they wrote first. Never after a STOP, to a
 * blocked caller, or to a tapback ("Liked ..."), which a phone sends by itself.
 *
 * Their text still waits for a person on Leads or the job (the unanswered list
 * counts only messages a person wrote). */

const crypto = require('crypto');
const { CLOSED } = require('./shop-closed');
const TEMPLATE = 'auto-reply';
const QUIET_HOURS = 12;
const MAX_ANSWERS = 3;
/* What a person here sent them, as opposed to an automatic answer. */
const PERSON = ['manual', 'lead-text', 'quote'];
/* After one automatic answer, only a question gets another. */
const AGAIN = ['buying', 'info'];

const TAPBACK = /^\s*(?:liked|loved|disliked|laughed at|emphasized|questioned|removed an? \w+ from|reacted\b.{1,20}\bto)\s+(?:["“”]|an? (?:image|photo|picture|video|attachment|message))/i;
const isTapback = (text) => TAPBACK.test(String(text || ''));

function chicago(now) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

/** A day the shop is shut on top of nights and weekends (shop-closed.js). */
const closedToday = (now = new Date()) => { const { day } = chicago(now); return CLOSED.some(([a, b]) => a <= day && day <= b); };

/* The dedupe key (sms_messages_once): the same answer at most once each half
   day per phone, so one text delivered twice is never answered twice. */
function ref(now = new Date(), body = '') {
  const { day, hour } = chicago(now);
  return `${TEMPLATE}:${day}-${hour < 12 ? 'am' : 'pm'}:${crypto.createHash('sha256').update(String(body)).digest('hex').slice(0, 10)}`;
}

module.exports = { TEMPLATE, QUIET_HOURS, MAX_ANSWERS, PERSON, AGAIN, isTapback, closedToday, ref };
