'use strict';
/* Snooze a quote to a date (owner, 2026-12-27, for the helper who chases
 * quotes: "Snooze to a date"). "Call me in March" takes the quote off the
 * working groups of /admin/quotes until that day, then it comes back at the
 * top of the board.
 *
 *   snoozed   its day has not come, and they have not written since
 *   due       its day is here and nobody has contacted them since it came, or
 *             they wrote back early (or asked for a change) and wait on us
 *   none      not snoozed, or dealt with: the board's own groups place it
 *
 * It outlives the quote's own "good through" date on purpose: a quote is good
 * for weeks and "call me in March" is often later, and an expired quote leaves
 * the board. The automatic follow-up skips a snoozed quote for good (server.js
 * sendQuoteFollowUps): the customer asked for a person on a day. */

const MAX_DAYS = 366;

/** A DATE column as YYYY-MM-DD: node-postgres hands it over at local midnight. */
function ymd(v) {
  if (v == null || v === '') return '';
  if (!(v instanceof Date)) return /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10) : '';
  if (Number.isNaN(v.getTime())) return '';
  return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
}

function addDays(iso, n) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
}

/** The date someone picked: { ok, until } or { ok: false, error }. `today` is
 *  the shop's day, YYYY-MM-DD. */
function pick(value, today) {
  const until = typeof value === 'string' ? value.trim() : '';
  const t = /^\d{4}-\d{2}-\d{2}$/.test(until) ? Date.parse(until + 'T00:00:00Z') : NaN;
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== until) return { ok: false, error: 'Pick the day to bring it back.' };
  if (until <= today) return { ok: false, error: 'Pick a day after today.' };
  if (until > addDays(today, MAX_DAYS)) return { ok: false, error: 'Pick a day within the next year.' };
  return { ok: true, until };
}

/** May this quote be snoozed? Only one waiting on the customer's answer. A
 *  change request waits on the shop, and held or draft ones were never sent. */
function canSnooze(q) {
  return !!q && !q.accepted_at && !q.cancelled_at && !(Number(q.paid_amount) > 0) && ['sent', 'viewed', 'expired'].includes(q.status);
}

/** Where a quote stands. `contact`: { last_in, last_out }, the newest message
 *  each way. `dayOf(date)`: the shop's day of a moment, YYYY-MM-DD. */
function state(q, contact, { today, dayOf }) {
  const until = q && ymd(q.snoozed_until);
  if (!until || q.accepted_at || q.cancelled_at || Number(q.paid_amount) > 0 || q.status === 'held' || q.status === 'draft') return 'none';
  /* Only a quote waiting on them can be snoozed, so a request came after. */
  if (q.status === 'changes') return 'due';
  const c = contact || {};
  const at = (d) => (d ? new Date(d).getTime() : 0);
  if (c.last_in && at(c.last_in) > at(q.snoozed_at) && at(c.last_out) <= at(c.last_in)) return 'due';
  if (until > today) return 'snoozed';
  return c.last_out && dayOf(new Date(c.last_out)) >= until ? 'none' : 'due';
}

module.exports = { MAX_DAYS, ymd, addDays, pick, canSnooze, state };
