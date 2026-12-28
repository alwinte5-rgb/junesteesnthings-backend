'use strict';

/* The books, read from Books (https://books.jtees.net) for the owner.
 *
 * Books is where the bank statements come in and every transaction is sorted
 * (business, personal, transfer). Its finance feed (GET /api/feed/finances on
 * that app) gives TOTALS ONLY: each month's business P&L by account, which
 * statements are in or missing per account, and how many rows are still to
 * sort per year. The Finances page shows it beside its own estimates, and the
 * monthly reminder and the dashboard read it to say what to upload and sort.
 *
 * Same shape as the studio feed (fetchStudioOrders in server.js): the shared
 * key in a HEADER (a query string lands in access logs), our server user
 * agent, a short timeout, a cache, and an error the page shows -- never an
 * empty card that reads as "nothing happened".
 *
 * The address is Books' public one. Its proxy answers 404 to any other host,
 * and the old private address is retired (tests/books-address.test.js).
 *
 * A failed read falls back to the last good copy for at most a day, marked
 * stale; past that it is dropped, so an outage can never freeze an old answer
 * in place forever.
 */

const BOOKS_API_URL = 'https://books.jtees.net';
const CACHE_MS = 10 * 60 * 1000;
const STALE_MAX_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;
/* After a failed read, answer from memory for a minute instead of making every
   page load wait out the timeout again while Books is down. */
const RETRY_AFTER_MS = 60 * 1000;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_RANGES = 24;

/**
 * makeBooksFeed({ fetch, key, ua, now }) -> { read({ from, to }), url }
 *   key  () => the feed key or '' (read each call: Railway can change it)
 *   read -> { data, at, stale, error, off }
 *     off    no key set here: the feed is not switched on (not an error)
 *     error  what went wrong, in words the page can show; data may still be
 *            the last good copy (stale: true) when it is under a day old
 */
function makeBooksFeed({ fetch, key, ua, now = () => Date.now() }) {
  const cache = new Map();   // "from|to" -> { at, data }
  const failed = new Map();  // "from|to" -> { at, error }
  const inflight = new Map(); // "from|to" -> the read on its way, shared

  async function read({ from, to }) {
    if (!MONTH.test(String(from)) || !MONTH.test(String(to)) || from > to) {
      return { data: null, at: null, stale: false, error: 'bad month range', off: false };
    }
    const k = key();
    if (!k) return { data: null, at: null, stale: false, error: null, off: true };

    const id = `${from}|${to}`;
    const hit = cache.get(id);
    if (hit && now() - hit.at < CACHE_MS) return { data: hit.data, at: hit.at, stale: false, error: null, off: false };
    const fail = failed.get(id);
    if (fail && now() - fail.at < RETRY_AFTER_MS) return fallback(id, hit, fail.error);
    /* The page, the dashboard and the sweep can ask at the same moment: one
       request to Books, and they all wait on it. */
    if (inflight.has(id)) return inflight.get(id);
    const p = ask(id, hit, k, from, to).finally(() => inflight.delete(id));
    inflight.set(id, p);
    return p;
  }

  async function ask(id, hit, k, from, to) {
    try {
      const r = await fetch(`${BOOKS_API_URL}/api/feed/finances?from=${from}&to=${to}`, {
        headers: { 'User-Agent': ua, 'X-Books-Key': k, Accept: 'application/json' },
        /* fetch carries custom headers across a redirect to another host, so
           the key would follow one; Books never redirects this route. */
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!r.ok) {
        throw new Error(r.status === 401 ? 'Books refused the key (check BOOKS_FEED_KEY on both services)'
          : r.status === 503 ? 'the feed is off in Books (BOOKS_FEED_KEY not set there)'
          : `Books answered ${r.status}`);
      }
      const data = await r.json();
      if (!data || !Array.isArray(data.months) || !Array.isArray(data.statements) || !Array.isArray(data.to_sort)) {
        throw new Error('Books sent something that is not the finance feed');
      }
      const at = now();
      if (cache.size >= MAX_RANGES && !cache.has(id)) cache.delete(cache.keys().next().value);
      cache.set(id, { at, data });
      failed.delete(id);
      return { data, at, stale: false, error: null, off: false };
    } catch (e) {
      const error = e && e.name === 'TimeoutError' ? 'Books did not answer in time' : String((e && e.message) || e);
      if (failed.size >= MAX_RANGES && !failed.has(id)) failed.delete(failed.keys().next().value);
      failed.set(id, { at: now(), error });
      return fallback(id, hit, error);
    }
  }

  /* The last good copy while it is under a day old, marked stale; else nothing. */
  function fallback(id, hit, error) {
    if (hit && now() - hit.at < STALE_MAX_MS) return { data: hit.data, at: hit.at, stale: true, error, off: false };
    cache.delete(id);
    return { data: null, at: null, stale: false, error, off: false };
  }

  return { read, url: BOOKS_API_URL };
}

module.exports = { makeBooksFeed, BOOKS_API_URL, CACHE_MS, STALE_MAX_MS };
