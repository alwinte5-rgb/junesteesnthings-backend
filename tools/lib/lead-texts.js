'use strict';
/*
 * The texts on a lead's card (owner, 2027-01-01: "fix the leads cards ... the
 * texts should stay until a quote is generated").
 *
 * A text lead keeps only its first message as its description. When the first
 * contact was a missed call the card read "Missed phone call (no answer)", and
 * the request and pictures texted a minute later were in a closed notes panel,
 * or nowhere: a picture on its own left a blank note. The whole conversation
 * is in sms_messages, so the card reads it from there.
 */

/* Texts this long before the lead count as the same conversation: the window
 * textToLead uses to put a text on an open lead. */
const BEFORE_MS = 14 * 86400000;
/* The newest this many are drawn; a longer conversation says so. */
const MAX = 40;

/* What the shop sends a lead, by template. Anything else to that number (a
 * receipt, a reminder with an amount, a promotion) is not about the enquiry. */
const BY_HAND = ['lead-text', 'manual'];
const AUTOMATIC = ['missed-call', 'auto-reply', 'quote-link', 'grad-keyword', 'lead-followup-1', 'lead-followup-2'];
const INBOUND = 'reply';
const TEMPLATES = [INBOUND, ...BY_HAND, ...AUTOMATIC];

/** The lead's number as sms_messages keeps it (+1 and ten digits), or ''. */
function phoneOf(l) {
  const d = String((l && l.phone) || '').replace(/\D/g, '').slice(-10);
  return d.length === 10 ? '+1' + d : '';
}

/** A text's pictures and files: only ones kept on the shop's Cloudinary. */
function filesOf(media) {
  return (Array.isArray(media) ? media : []).filter((f) => f && /^https:\/\/res\.cloudinary\.com\//.test(String(f.url)))
    .map((f) => ({ url: String(f.url), name: String(f.name || 'File') }));
}

/**
 * The texts to draw on one lead, oldest first.
 * @param l     the lead, with lead_status
 * @param rows  sms_messages rows, oldest first (any numbers)
 * @returns { list: [{ theirs, auto, body, files, failed, at }], more }
 *          `more` is how many older ones were left out.
 */
function textsFor(l, rows) {
  const phone = phoneOf(l);
  const from = new Date(l && l.created_at).getTime() - BEFORE_MS;
  const all = !phone ? [] : (rows || []).filter((m) => {
    if (m.phone !== phone || !TEMPLATES.includes(m.template) || new Date(m.created_at).getTime() < from) return false;
    const theirs = m.kind === 'inbound';
    if (!theirs && m.kind !== 'transactional') return false;
    /* Tied to a job: what we wrote about it is on the job page. Theirs is
       matched to any quote they ever had, so it still counts here until this
       lead is quoted. */
    return !m.quote_code || (theirs && l.lead_status !== 'quoted');
  }).map((m) => ({ theirs: m.kind === 'inbound', auto: AUTOMATIC.includes(m.template), body: String(m.body || '').trim(),
    files: filesOf(m.media), failed: ['failed', 'undelivered', 'skipped'].includes(m.status), at: m.created_at }));
  return { list: all.slice(-MAX), more: Math.max(0, all.length - MAX) };
}

module.exports = { BEFORE_MS, MAX, TEMPLATES, phoneOf, filesOf, textsFor };
