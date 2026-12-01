'use strict';

/* A rush order, wherever the shop looks at one.

   Owner, 2026-12-01: "I had an order that paid for rush and I didn't see the
   rush. Those orders come in a color like red and I'm able to see them
   clearly." The studio saved the rush fee and the needed-by date at checkout,
   but its orders feed never sent them, so nothing here could tell a rush
   order from any other.

   One definition for both halves of the shop, and only for orders with money
   in ("paid for rush"; an unpaid checkout or a quote still waiting on its
   deposit is not work to hurry yet):
   - a quote job is a rush when its agreed rush_pct is above 0 and something
     has been paid on it;
   - a studio order is a rush when the feed's rush_fee or rush_pct is above 0
     (the designer's jt-holiday-rush.php fee, already inside the total) and it
     is paid.
   An order stops being flagged once nothing is left to hurry: cancelled,
   shipped, delivered or picked up, or fully refunded.

   Dates are composed from their parts, never from a locale format, so the
   label reads the same on every server. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* The red every rush shows in: the card's edge, its chip and the dashboard. */
const RUSH_RED = '#b91c1c';

/** A DATE (a pg Date at local midnight, or 'YYYY-MM-DD...') as 'YYYY-MM-DD',
 *  or '' when there is none or it is not a real date. */
function rushYmd(v) {
  if (!v) return '';
  let y, m, d;
  if (v instanceof Date) {
    if (!Number.isFinite(v.getTime())) return '';
    y = v.getFullYear(); m = v.getMonth() + 1; d = v.getDate();
  } else {
    const hit = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    if (!hit) return '';
    y = Number(hit[1]); m = Number(hit[2]); d = Number(hit[3]);
  }
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' as 'Fri, Dec 5', or '' for no date. */
function rushDay(ymd) {
  const s = rushYmd(ymd);
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`;
}

function pctOf(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

/** A quote job's rush, or null when it has none or nothing is left to hurry. */
function rushOfQuote(q) {
  if (!q || q.cancelled_at || q.shipped_at || q.delivered_at) return null;
  if (!(Number(q.paid_amount) > 0)) return null;
  const pct = pctOf(q.rush_pct);
  if (!pct) return null;
  return { pct, fee: 0, by: rushYmd(q.needed_by) };
}

/** A studio order's rush (orders_feed.php), or null. */
function rushOfStudio(o) {
  if (!o) return null;
  const st = String(o.status || '').toLowerCase();
  if (st === 'cancel' || st === 'shipped' || st === 'complete') return null;
  const paid = Number(o.paid || 0);
  if (!(paid > 0)) return null;
  const refunded = Number(o.refunded || 0);
  if (refunded > 0 && refunded >= paid - 0.005) return null;
  const fee = Number(o.rush_fee);
  const pct = pctOf(o.rush_pct);
  const feeOk = Number.isFinite(fee) && fee > 0;
  if (!feeOk && !pct) return null;
  return { pct, fee: feeOk ? Math.round(fee * 100) / 100 : 0, by: rushYmd(o.needed_by) };
}

/** 'Rush 35% · needed by Fri, Dec 5' (plain text, no HTML). */
function rushLabel(r) {
  if (!r) return '';
  const pct = r.pct ? ` ${r.pct}%` : '';
  const day = rushDay(r.by);
  return `Rush${pct}${day ? ` · needed by ${day}` : ''}`;
}

/** The red chip. Every part is a number or a date built here, so the label
 *  needs no escaping. */
function rushChip(r) {
  if (!r) return '';
  return `<span class="chip rush-chip" style="background:${RUSH_RED};color:#fff">&#9889; ${
    rushLabel(r).replace('·', '&middot;')}</span>`;
}

/** Order rush work soonest first: the earliest needed-by date leads, and an
 *  order with no date goes last. */
function byRushDate(a, b) {
  const x = (a && a.by) || '9999-99-99';
  const y = (b && b.by) || '9999-99-99';
  return x < y ? -1 : x > y ? 1 : 0;
}

/* The board card and list row outline. One stylesheet rule, so every place a
   rush shows has the same red. */
const RUSH_CSS = `.kcard-rush{border:2px solid ${RUSH_RED};border-left-width:6px;background:#fff5f5}
.row-rush{border:2px solid ${RUSH_RED} !important;border-left-width:6px !important;background:#fff5f5}
.rush-chip{font-weight:800}`;

module.exports = { RUSH_RED, RUSH_CSS, rushYmd, rushDay, rushOfQuote, rushOfStudio, rushLabel, rushChip, byRushDate };
