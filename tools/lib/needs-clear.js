'use strict';

/* Taking things off June's list, many at once (June, 2027-01-01: "the
   approvals section has a lot of things that are old also I can't remove any
   of them all at once. I don't want to have to click through ones I don't have
   to respond to").

   Clearing only takes a row off June's own list (the dashboard, the bell and
   Approvals, which are one list: needs-you.js). Nothing is sent, nobody is
   told, and nothing about the order, the message or the request changes, so
   every cleared row can be put back.

   A cleared row stays off until something new happens on it. Most refs carry
   the moment they are about ("reply:CODE:1767290000000"), so a new message is
   a new ref. A row that stands for several things ("3 leads waiting") says
   which in `of`, and comes back as soon as it holds one that was not there when
   it was cleared. Dealing with some of them never brings it back.

   Kept in one shop_settings row: { ref: { of, at } }. */

const crypto = require('node:crypto');

const KEY = 'approvals-cleared';
const DAY = 86400000;
const OLD_DAYS = 7;
const MAX_REFS = 600;      // one press
const MAX_KEPT = 2000;     // on file
const MAX_OF = 300;        // things one row stands for
const REF = /^[A-Za-z0-9_:.-]{1,160}$/;

/** A chargeback has a deadline and money on it: it leaves when it is answered. */
const canClear = (r) => !!r && REF.test(String(r.ref || '')) && !String(r.ref).startsWith('dispute:');
/** What a row stands for, as short words. */
const ofRow = (r) => [...new Set((r && Array.isArray(r.of) ? r.of : []).map((x) => String(x).slice(0, 80)))].slice(0, MAX_OF).sort();
/** What a tick box sends: the row and what it stood for when the page was
 *  opened, so what is cleared is what was on the screen. */
const valueOf = (r) => `${r.ref}~${crypto.createHash('sha256').update(JSON.stringify(ofRow(r))).digest('hex').slice(0, 16)}`;
/** Has it waited over a week? A row with no time on it is never called old, and
 *  neither are hours: those are somebody's pay, so June ticks them herself. */
const isOld = (r, now = Date.now()) => Number(r && r.at) > 0 && now - Number(r.at) > OLD_DAYS * DAY && !String(r.ref).startsWith('approve:');

function isCleared(r, kept) {
  if (!canClear(r) || !kept || !Object.hasOwn(kept, r.ref)) return false;
  const was = new Set((kept[r.ref] && kept[r.ref].of) || []);
  return ofRow(r).every((x) => was.has(x));
}

/** The rows still on the list, and the ones June took off it. */
function split(rows, kept) {
  const on = [], off = [];
  for (const r of rows || []) (isCleared(r, kept) ? off : on).push(r);
  return { rows: on, cleared: off };
}

/** The rows one press takes off. `ticked` is what the tick boxes sent
 *  (valueOf). Only rows on the list now count, and a row that has had something
 *  new since the page was opened stays. */
function picked(rows, ticked) {
  const sent = new Set((Array.isArray(ticked) ? ticked : ticked && typeof ticked === 'object' ? Object.values(ticked) : ticked == null ? [] : [ticked])
    .slice(0, MAX_REFS).map((v) => String(v).slice(0, 200)));
  return (rows || []).filter((r) => canClear(r) && sent.has(valueOf(r)));
}

async function read(pool) {
  const { rows: [r] } = await pool.query('SELECT value FROM shop_settings WHERE key = $1', [KEY]);
  return r && r.value && typeof r.value === 'object' && !Array.isArray(r.value) ? r.value : {};
}

/** Change the kept list under a row lock, so two presses never undo each other. */
async function change(pool, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO shop_settings (key, value) VALUES ($1, '{}'::jsonb) ON CONFLICT (key) DO NOTHING`, [KEY]);
    const { rows: [r] } = await c.query('SELECT value FROM shop_settings WHERE key = $1 FOR UPDATE', [KEY]);
    const kept = new Map(Object.entries((r && r.value) || {}));
    fn(kept);
    const newest = [...kept].sort((a, b) => Number(b[1].at || 0) - Number(a[1].at || 0)).slice(0, MAX_KEPT);
    await c.query('UPDATE shop_settings SET value = $2::jsonb, updated_at = NOW() WHERE key = $1', [KEY, JSON.stringify(Object.fromEntries(newest))]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { c.release(); }
}

/** Take these rows off the list. `waiting` is everything waiting now, cleared
 *  or not: a record of anything else is dropped, so the list never fills up
 *  with what was dealt with long ago. Null when part of it could not be read. */
const clear = (pool, rows, { waiting = null, now = Date.now() } = {}) => change(pool, (kept) => {
  if (waiting) {
    const live = new Set(waiting.map((r) => r.ref));
    for (const ref of [...kept.keys()]) if (!live.has(ref)) kept.delete(ref);
  }
  for (const r of rows) kept.set(r.ref, { of: ofRow(r), at: now });
});

/** Put one back on it, or every one (`ref` null). How many were off is returned. */
async function putBack(pool, ref = null) {
  let n = 0;
  await change(pool, (kept) => {
    if (ref == null) { n = kept.size; kept.clear(); } else if (kept.delete(String(ref))) n = 1;
  });
  return n;
}

module.exports = { KEY, canClear, valueOf, isOld, isCleared, split, picked, read, clear, putBack };
