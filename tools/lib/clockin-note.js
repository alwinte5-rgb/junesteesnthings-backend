'use strict';

/* The old clock-in note (2026-10-23 to 2027-01-01): a helper's first clock-in
   of the day used to post their open tasks in the owner's Mailbox. June turned
   it off ("clock in and daily tasks should not be mailboxed to me anymore");
   the day now arrives once, in the end of day report (end-of-day.js). What is
   left here is how to recognize the notes already in the Mailbox. */

/** "Thu Oct 23" for a YYYY-MM-DD day. Composed from parts so the server's ICU
 *  version cannot change it. */
function dayLabel(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${DAYS[dt.getUTCDay()]} ${MONTHS[m - 1]} ${d}`;
}

/** The end of every note's subject on one day, whatever the helper's name:
 *  the once-a-day key, so a rename on the day cannot send a second one. */
function subjectTail(ymd) {
  return `: today's tasks (${dayLabel(ymd)})`;
}

/* Any day's note subject, as a regular expression that reads the same in
   JavaScript and Postgres: so a page can tell the shop's own daily notes from
   conversations people started (the job page leaves them out of its order
   mentions: a task title with an order code in it would otherwise list every
   day's note on that order). */
const SUBJECT_PATTERN = ": today's tasks \\((Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{1,2}\\)$";

/** The subject for one helper's note on one day. */
function subjectFor(name, ymd) {
  /* The name is capped so the Mailbox's subject limit never cuts the date off. */
  return `${String(name || 'Helper').trim().slice(0, 60) || 'Helper'}${subjectTail(ymd)}`;
}

module.exports = { SUBJECT_PATTERN, dayLabel, subjectTail, subjectFor };
