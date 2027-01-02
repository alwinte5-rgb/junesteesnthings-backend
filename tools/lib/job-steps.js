'use strict';

/* One job in eight steps, and the one color that says who it is waiting on
   (June, 2027-01-01: "Maybe we need to make the steps longer and turn colors",
   "enhance the job steps to extend more than 3 sections").

   Everything is read from dates the job already has; nothing here is stored.
   The board, the job page, the dashboard and the staff schedule all read this
   file, so they cannot disagree about where a job is.

   A real approval is a date AND a name. Until 2027-01-01 moving a job to In
   production stamped proof_ok_at as well, so a date on its own only says the
   proof step was passed, never that the customer agreed.

   Pure: no database and no clock of its own, so it can be tested. */

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ZONE = 'America/Chicago';
const DAY_MS = 86400000;
const ms = (v) => { const t = v == null || v === '' ? NaN : new Date(v).getTime(); return Number.isFinite(t) ? t : null; };
const dayOf = (v, zone = ZONE) => new Date(v).toLocaleDateString('en-CA', { timeZone: zone });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Jan 7" from YYYY-MM-DD. */
const shortYmd = (ymd) => { const [, m, d] = String(ymd).split('-').map(Number); return `${MONTHS[m - 1]} ${d}`; };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY_MS);
/** A DATE column as YYYY-MM-DD: node-postgres gives local midnight. */
function ymdOf(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const t = v instanceof Date ? v : new Date(v);
  if (!Number.isFinite(t.getTime())) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
}

/* `col` is the date a step stamps. `stage` names the board move (JOB_STAGES)
   that stamps it, for the steps that can tell the customer something; the
   others are marked on their own and tell nobody. `do` is the button. */
const STEPS = [
  { key: 'artwork',     label: 'Artwork',        do: 'Artwork is ready',  col: 'artwork_at' },
  { key: 'proof_sent',  label: 'Proof sent',     do: 'I sent the proof',  col: 'proof_sent_at' },
  { key: 'proof_ok',    label: 'Proof approved', do: 'They approved it',  col: 'proof_ok_at' },
  { key: 'blanks_order', label: 'Blanks ordered', do: 'Blanks are ordered', col: 'blanks_ordered_at' },
  { key: 'blanks_in',   label: 'Blanks in',      do: 'Blanks are here',   col: 'blanks_in_at' },
  { key: 'printing',    label: 'Printing',       do: 'Start printing',    col: 'production_at', stage: 'production' },
  { key: 'ready',       label: 'Ready',          do: 'It is ready',       col: 'shipped_at', stage: 'out' },
  { key: 'delivered',   label: 'Delivered',      do: 'Delivered',         col: 'delivered_at', stage: 'done' },
];
const KEYS = STEPS.map((s) => s.key);

/* The board's columns. Delivered is not one: a delivered job leaves the board. */
const LANES = [
  { key: 'start',    label: 'To start',        hint: 'accepted, nothing done yet' },
  { key: 'proof',    label: 'Artwork & proof', hint: 'make it, send it, get a yes' },
  { key: 'blanks',   label: 'Blanks',          hint: 'approved: order the blanks, get them in' },
  { key: 'printing', label: 'Printing',        hint: 'being made now' },
  { key: 'ready',    label: 'Ready / Shipped', hint: 'finished: picked up or sent' },
];

/** The customer said yes: a date with a name, on the latest proof sent. */
function approved(q) {
  const ok = ms(q && q.proof_ok_at);
  if (!ok || !String(q.proof_ok_by || '').trim()) return false;
  const sent = ms(q.proof_sent_at);
  return !sent || ok >= sent;
}

/** A proof is with the customer and they have not answered it. */
function proofOut(q) {
  const sent = ms(q && q.proof_sent_at), ok = ms(q && q.proof_ok_at);
  return !!sent && (!ok || ok < sent);
}

/** They asked for changes on the proof that is out. `changesAt`: when. */
function changesAsked(q, changesAt) {
  const at = ms(changesAt);
  return !!at && proofOut(q) && at > ms(q.proof_sent_at);
}

/** Every garment is the customer's own: there is nothing to order. */
function ownBlanks(q) {
  let items;
  try { items = typeof q.items === 'string' ? JSON.parse(q.items) : q.items; } catch { return false; }
  const garments = (Array.isArray(items) ? items : []).filter((it) => it && it.product_id != null);
  return garments.length > 0 && garments.every((it) => (it.addons || []).some((a) => a && a.code === 'own_blanks'));
}

/** The day a job is due: the customer's date, else the one we set. Or null. */
const dueOf = (q) => ymdOf(q && (q.needed_by || q.target_date));

/** Order cards by the day they are due, soonest first (June, 2027-01-01: "can
 *  we order the production by date due?"). Work with no date comes after every
 *  dated one, the longest waiting first. A card: { due: 'YYYY-MM-DD', since }. */
function byDue(a, b) {
  const x = a.due || '9999-99-99', y = b.due || '9999-99-99';
  return x < y ? -1 : x > y ? 1 : (ms(a.since) || Infinity) - (ms(b.since) || Infinity) || 0;
}

/** The day a card is due, for its corner. One that has gone by says so in plain
 *  words only: June turned the deadline warnings off (2026-11-05). */
function dueHtml(due, now = Date.now()) {
  const ymd = ymdOf(due);
  return `<span class="kcard-due">${ymd ? `Due ${shortYmd(ymd)}${ymd < dayOf(now) ? ', passed' : ''}` : 'No date'}</span>`;
}

/** Column index on the board (LANES), or -1 once delivered. */
function laneIndex(q) {
  if (!q || q.delivered_at) return -1;
  const at = (k) => LANES.findIndex((l) => l.key === k);
  if (q.shipped_at) return at('ready');
  if (q.production_at) return at('printing');
  if (proofOut(q)) return at('proof');
  if (q.proof_ok_at || q.blanks_ordered_at || q.blanks_in_at) return at('blanks');
  return q.artwork_at ? at('proof') : at('start');
}

/**
 * The eight steps of one job: [{ key, label, do, stage, done, at, by, note,
 * passed }]. `passed` is a step the job went past without it being recorded (a
 * reorder with no proof, a job moved straight to printing).
 */
function steps(q) {
  const own = ownBlanks(q);
  const printing = !!(q.production_at || q.shipped_at || q.delivered_at);
  const list = STEPS.filter((s) => !(own && s.key === 'blanks_order')).map((s) => {
    const out = { ...s, at: q[s.col] || null, done: !!q[s.col], by: '', note: '', passed: false };
    if (own && s.key === 'blanks_in') { out.label = 'Their blanks in'; out.do = 'Their blanks are here'; }
    if (s.key === 'proof_ok') {
      out.done = approved(q);
      if (out.done) out.by = String(q.proof_ok_by).trim();
      else if (q.proof_ok_at && !proofOut(q)) { out.passed = true; out.note = 'no approval on record'; }
      if (!out.done) out.at = null;
    }
    return out;
  });
  const last = list.reduce((n, s, i) => (s.done ? i : n), -1);
  list.forEach((s, i) => {
    if (s.done || s.passed) return;
    /* Once printing, everything before it is behind the job. Before that only
       the artwork is (a proof in front of the customer needed it), and sending
       the proof once it has a yes: blanks are often ordered while it is out. */
    if (i < last && (printing || s.key === 'artwork' || (s.key === 'proof_sent' && q.proof_ok_at))) { s.passed = true; s.note = s.key === 'proof_ok' && proofOut(q) ? 'never approved' : ''; }
  });
  return list;
}

/** The first step still to do, or null when it is delivered. */
function nextStep(q) { return steps(q).find((s) => !s.done && !s.passed) || null; }

const agoWords = (n) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
const WHAT_NEXT = { artwork: 'get the artwork ready', proof_sent: 'send the proof', proof_ok: 'get their yes',
  blanks_order: 'order the blanks', blanks_in: 'wait for the blanks', printing: 'start printing',
  ready: 'finish it', delivered: 'hand it over' };

/**
 * What a job is waiting on: { key, tone, label, sub, warn }.
 *   gray   not started          yellow  waiting on the customer
 *   green  your turn            blue    being made, or on its way
 *   red    late, or they asked for a change
 * `o`: { now, changesAt, deposit } where deposit is true while no deposit is in.
 */
function status(q, o = {}) {
  const now = o.now == null ? Date.now() : ms(o.now);
  const today = dayOf(now);
  const due = ymdOf(q.needed_by || q.target_date);
  const next = nextStep(q);
  const nextIs = next ? WHAT_NEXT[next.key] : '';
  const sentAgo = q.proof_sent_at ? Math.max(0, daysBetween(dayOf(q.proof_sent_at), today)) : 0;
  const method = String(q.ship_method || '').toLowerCase();
  if (q.cancelled_at) return { key: 'cancelled', tone: 'gray', label: 'Cancelled', sub: '' };
  if (q.delivered_at) return { key: 'delivered', tone: 'green', label: 'Delivered', sub: '' };
  if (q.shipped_at) {
    return method && method !== 'pickup' && method !== 'local'
      ? { key: 'shipped', tone: 'blue', label: 'Shipped', sub: 'on its way to them' }
      : method === 'local' ? { key: 'ready', tone: 'green', label: 'Ready', sub: 'your turn: deliver it' }
        : { key: 'ready', tone: 'yellow', label: 'Ready for pickup', sub: 'waiting on the customer to collect it' };
  }
  let s;
  if (changesAsked(q, o.changesAt) && !q.production_at) {
    return { key: 'changes', tone: 'red', label: 'Changes asked', sub: 'fix the proof and send it again' };
  }
  if (q.production_at) {
    s = { key: 'printing', tone: 'blue', label: 'Printing', sub: `started ${agoWords(daysBetween(dayOf(q.production_at), today))}` };
    if (proofOut(q)) s.warn = 'The proof was never approved.';
  } else if (proofOut(q)) {
    s = { key: 'waiting', tone: 'yellow', label: 'Waiting on the customer', sub: `proof sent ${agoWords(sentAgo)}` };
  } else if (approved(q)) {
    const who = String(q.proof_ok_by).trim();
    s = { key: 'approved', tone: 'green', label: 'Approved', sub: `${who ? `by ${who}, ` : ''}${shortYmd(dayOf(q.proof_ok_at))}. ${nextIs ? `Next: ${nextIs}` : ''}`.trim() };
  } else if (o.deposit) {
    s = { key: 'deposit', tone: 'yellow', label: 'Waiting for the deposit', sub: 'the clock starts when they pay' };
  } else if (q.artwork_at || q.proof_ok_at || q.blanks_ordered_at || q.blanks_in_at) {
    s = { key: 'turn', tone: 'green', label: 'Your turn', sub: nextIs };
  } else {
    s = { key: 'start', tone: 'gray', label: 'Not started', sub: nextIs };
  }
  /* Late is the promised day itself having gone by on a paid job, and nothing
     softer: June turned the step-by-step deadline warnings off (2026-11-05). */
  if (due && due < today && Number(q.paid_amount || 0) > 0) {
    return { ...s, key: 'late', was: s.key, tone: 'red', label: `Late: due ${shortYmd(due)}`,
      sub: s.key === 'start' ? 'not started' : `${s.label.toLowerCase()}${s.key === 'waiting' ? `, ${s.sub}` : ''}` };
  }
  return s;
}

/**
 * The approval came after the day it was needed by, so the ready date is no
 * longer safe. Returns null, or { days, due, to, kind }:
 *   kind 'target'  our own date: `to` is the date to suggest;
 *   kind 'needed'  the customer's date, which is never moved: only a warning.
 * `o`: { proofBy, arrived (ymd), open(ymd) => is the shop open, add(ymd, n) }.
 * A proof day that had already gone by when the job came in counts from two
 * open days after it came in, as the schedule does.
 */
function lateApproval(q, o) {
  if (!approved(q) || q.shipped_at || q.delivered_at || q.cancelled_at) return null;
  const due = ymdOf(q.needed_by || q.target_date);
  if (!due || !o || !o.proofBy) return null;
  const grace = o.arrived ? o.add(o.arrived, 2) : null;
  const from = grace && grace > o.proofBy ? grace : o.proofBy;
  const on = dayOf(q.proof_ok_at);
  let days = 0;
  for (let d = from, n = 0; d < on && n < 400; n++) {
    d = new Date(Date.parse(`${d}T12:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
    if (d <= on && o.open(d)) days++;
  }
  if (!days) return null;
  return q.needed_by ? { days, due, to: null, kind: 'needed' } : { days, due, to: o.add(due, days), kind: 'target' };
}

/* ── How it looks ─────────────────────────────────────────────────────────── */

const CSS = `
.js-pill{display:inline-flex;align-items:center;gap:6px;border-radius:100px;padding:4px 10px;font-size:12px;font-weight:700;line-height:1.25;border:1px solid transparent}
.js-pill::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor;flex:none}
.js-gray{background:#eef1f6;color:#46505f;border-color:#dbe1ec}
.js-yellow{background:#fff3cd;color:#7a5200;border-color:#f0d78a}
.js-green{background:#dcf5e5;color:#11603a;border-color:#a9dfbf}
.js-blue{background:#e0eaff;color:#0E78B8;border-color:#b9cdfb}
.js-red{background:#fde4e1;color:#a11c14;border-color:#f3b6af}
.js-sub{font-size:12px;color:#46505f;margin-top:3px;overflow-wrap:anywhere}
.js-strip{display:flex;gap:3px;margin-top:8px}
.js-strip i{flex:1 1 0;height:7px;border-radius:4px;background:#dfe5ef}
.js-strip i.d{background:#2f9e63}.js-strip i.p{background:#b9c4d6}
.js-strip i.n-gray{background:#8a97ad}.js-strip i.n-yellow{background:#e3a008}.js-strip i.n-green{background:#2f9e63;opacity:.45}
.js-strip i.n-blue{background:#0E78B8}.js-strip i.n-red{background:#d92d20}
.js-list{list-style:none;margin:10px 0 0;padding:0}
.js-list li{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px solid #eef1f6;flex-wrap:wrap}
.js-dot{flex:none;width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:700;background:#eef1f6;color:#6b7280}
.js-dot.d{background:#2f9e63;color:#fff}
.js-dot.n-gray{background:#8a97ad;color:#fff}.js-dot.n-yellow{background:#e3a008;color:#fff}.js-dot.n-green{background:#11603a;color:#fff}
.js-dot.n-blue{background:#0E78B8;color:#fff}.js-dot.n-red{background:#d92d20;color:#fff}
.js-what{flex:1 1 170px;min-width:0}.js-what small{display:block;color:#5a6a86;overflow-wrap:anywhere}
.js-list form{margin:0}.js-do{min-height:40px}
.js-undo{background:none;border:0;color:#5a6a86;text-decoration:underline;font:inherit;font-size:12.5px;cursor:pointer;padding:8px 4px}
`;

const pillHtml = (s) => `<span class="js-pill js-${s.tone}">${esc(s.label)}</span>`;

/** The color, what it is waiting on and eight small bars, for a card. */
function cardHtml(q, o = {}) {
  const s = status(q, o), list = steps(q), next = list.find((x) => !x.done && !x.passed);
  const done = list.filter((x) => x.done || x.passed).length;
  return `<div style="margin-top:7px">${pillHtml(s)}${s.sub ? `<div class="js-sub">${esc(s.sub)}</div>` : ''}${
    s.warn ? `<div class="js-sub" style="color:#a11c14;font-weight:600">${esc(s.warn)}</div>` : ''}
    <div class="js-strip" role="img" aria-label="${done} of ${list.length} steps done${next ? `, next: ${esc(next.label)}` : ''}">${list.map((x) =>
      `<i class="${x.done ? 'd' : x.passed ? 'p' : x === next ? `n-${s.tone}` : ''}" title="${esc(x.label)}"></i>`).join('')}</div></div>`;
}

module.exports = { STEPS, KEYS, LANES, CSS, dueOf, byDue, dueHtml, approved, proofOut, changesAsked, ownBlanks, laneIndex, steps, nextStep,
  status, lateApproval, pillHtml, cardHtml, ymdOf, dayOf, shortYmd };
