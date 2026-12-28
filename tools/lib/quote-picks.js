'use strict';

/* WHAT THE CUSTOMER NEEDS, ticked on the quote form (owner, 2026-10-20).
 *
 * The form (public/assets/js/quote-form.js) shows a box per item, with a
 * quantity box beside it. /submit reads only the keys below, caps each
 * quantity, and writes the picks as the first line of the enquiry's
 * description ("Items: Wall calendars (50), Mugs & tumblers"), so they show
 * wherever the enquiry already does: /admin/leads, the shop email and Brevo.
 * No new column: the description is what every one of those reads.
 *
 * The browser keeps its own copy of this list (it is a static file);
 * tests/quote-picks.test.js fails if the two differ. */

/* Calendars and pouches are off for now (owner, 2026-10-20): no way to
   design a calendar yet, and pouches start at 500. */
const PICKS = [
  { key: 'apparel',     label: 'Shirts, hoodies & apparel' },
  { key: 'embroidery',  label: 'Embroidery' },
  { key: 'signs',       label: 'Banners & signs' },
  { key: 'drinkware',   label: 'Mugs & tumblers' },
  { key: 'stickers',    label: 'Roll labels' },
  { key: 'table_cover', label: 'Table covers' },
  { key: 'xframe',      label: 'X-frame banners' },
  { key: 'brochure',    label: 'Brochures & flyers' },
  { key: 'other',       label: 'Something else' },
];
/* The most of one item anyone is quoted (tools/lib/sinalite.js MAX_QTY). */
const MAX_QTY = 100000;

const ticked = (v) => v === true || v === 1 || /^(1|on|true|yes)$/i.test(String(v == null ? '' : v).trim());

/** The picks in a /submit body, in list order: [{ key, label, qty }].
 *  Only known keys; a quantity that is not a whole number from 1 to MAX_QTY
 *  is dropped rather than refused, so a typo never loses the enquiry. */
function parsePicks(body) {
  const b = body || {};
  const out = [];
  for (const p of PICKS) {
    if (!ticked(b['pick_' + p.key])) continue;
    const raw = String(b['pick_' + p.key + '_qty'] == null ? '' : b['pick_' + p.key + '_qty']).replace(/[,\s]/g, '');
    const n = /^\d{1,6}$/.test(raw) ? Number(raw) : NaN;
    out.push({ key: p.key, label: p.label, qty: n >= 1 && n <= MAX_QTY ? n : null });
  }
  return out;
}

/** "Items: Wall calendars (50), Mugs & tumblers" — or '' with none. */
function picksLine(picks) {
  if (!picks || !picks.length) return '';
  return 'Items: ' + picks.map((p) => p.label + (p.qty ? ' (' + p.qty.toLocaleString('en-US') + ')' : '')).join(', ');
}

/* A YYYY-MM-DD from the browser's date picker, kept only if it is a real
   calendar date from yesterday to a year out; '' otherwise, so a bad date is
   dropped rather than refused. */
function dateIn(value, now = new Date()) {
  const raw = String(value == null ? '' : value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const real = d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return real && d.getTime() >= today - 864e5 && d.getTime() <= today + 366 * 864e5 ? raw : '';
}

/* "Need it sooner?" (owner, 2026-10-28): small orders take 5–10 business
   days, so anything sooner is a rush, quoted with a fee the owner sets. The
   box (rush_needed) and an optional date (rush_by, YYYY-MM-DD from the
   browser's date picker) put a RUSH line at the very top of the enquiry. A
   date that is not a real calendar date, or is more than a year out, is
   dropped rather than refused, so a bad date never loses the enquiry. */
function parseRush(body, now = new Date()) {
  const b = body || {};
  if (!ticked(b.rush_needed)) return null;
  return { by: dateIn(b.rush_by, now) };
}

/* "Tue, Nov 3, 2026" from a YYYY-MM-DD. */
function longDate(ymd) {
  const [y, mo, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d)).toLocaleDateString('en-US',
    { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

/** "⚡ RUSH: needs it in under 5 business days, by Tue, Nov 3, 2026" — or ''. */
function rushLine(rush) {
  if (!rush) return '';
  return '\u26A1 RUSH: needs it in under 5 business days' + (rush.by ? ', by ' + longDate(rush.by) : '') + ' (rush fee applies)';
}

/* GRAD QUESTIONS (owner, 2026-12-07). The retired 2026 grad order form asked
   for the grad's name, school, school colors, the event date and the date it
   was needed by; the quote form now asks them too, so a grad enquiry arrives
   with what Myra would otherwise ask by hand.

   OFF until the owner switches them on ("dont activate anything right now").
   When on, the form asks them only on a quote request that came from the
   graduation page (/contact?for=graduation), and /submit writes them as one
   line at the top of the enquiry, like the picks: no new column. A package
   picked on the graduation page arrives as its id (grad_package) and is
   written by the name the page data gives it, never by text from the
   request.

   The browser keeps its own copy of the switch and the event list
   (public/assets/js/quote-form.js); tests/grad-questions.test.js fails if
   they differ. To switch on: set GRAD_QUESTIONS_ON here and GRAD_ON there to
   true, then run node tools/occasion-pages.js --write, which points the
   graduation page's quote buttons at /contact?for=graduation. */
const GRAD_QUESTIONS_ON = false;
const GRAD_EVENTS = [
  { key: 'graduation', label: 'Graduation' },
  { key: 'prom', label: 'Prom' },
  { key: 'senior_night', label: 'Senior night' },
];

/* One line of plain text: control characters and runs of space become one
   space, capped. */
const oneLine = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
  .replace(/\s+/g, ' ').trim().slice(0, max);

/** The grad answers in a /submit body, or null (switched off, or no event
 *  picked). opts: { on, now, packages: [{ id, name }] }. */
function parseGrad(body, opts = {}) {
  const on = opts.on === undefined ? GRAD_QUESTIONS_ON : opts.on === true;
  if (!on) return null;
  const b = body || {};
  const ev = GRAD_EVENTS.find((e) => e.key === String(b.grad_event == null ? '' : b.grad_event).trim());
  if (!ev) return null;
  const now = opts.now || new Date();
  const want = String(b.grad_package == null ? '' : b.grad_package).trim();
  const pkg = want ? (opts.packages || []).find((p) => p && p.id === want) : null;
  return { event: ev.label, name: oneLine(b.grad_name, 80), school: oneLine(b.grad_school, 100),
    colors: oneLine(b.grad_colors, 80), date: dateIn(b.grad_date, now), by: dateIn(b.grad_by, now),
    package: pkg ? oneLine(pkg.name, 60) : '' };
}

/** "\uD83C\uDF93 Graduation · Grad: Alex Smith · School: ... · Package: ..." — or ''. */
function gradLine(g) {
  if (!g) return '';
  const parts = ['\uD83C\uDF93 ' + g.event];
  if (g.name) parts.push('Grad: ' + g.name);
  if (g.school) parts.push('School: ' + g.school);
  if (g.colors) parts.push('Colors: ' + g.colors);
  if (g.date) parts.push('Event date: ' + longDate(g.date));
  if (g.by) parts.push('Needed by: ' + longDate(g.by));
  if (g.package) parts.push('Package: ' + g.package);
  return parts.join(' \u00B7 ');
}

module.exports = { PICKS, MAX_QTY, parsePicks, picksLine, parseRush, rushLine,
  GRAD_QUESTIONS_ON, GRAD_EVENTS, dateIn, parseGrad, gradLine };
