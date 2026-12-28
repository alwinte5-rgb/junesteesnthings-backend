'use strict';

/* A cached reader of one of the designer's feeds (the occasion feed, the
 * product spots): the shop feed's rules (server.js getShopFeed), in one place.
 *
 *   - a good copy is kept `ttl` and served from memory meanwhile;
 *   - when the designer is down the last good copy is served, and the next
 *     try waits a minute, whether or not a copy is held (with none, every
 *     visit would otherwise fetch and report again);
 *   - visitors arriving together share one fetch;
 *   - a failure goes to the error digest (deps.report).
 *
 * opts: { url, clean(json) -> data or null, ttl (ms), what (for the log) }.
 * deps: { fetch(url) -> Response, report(err), hasKey() }: with no key the
 * reader serves what it holds and never fetches.
 */

const RETRY_MS = 60 * 1000;

function feedCache(opts, deps) {
  let cache = { at: 0, data: null };
  let retryAt = 0, pending = null;
  const load = async () => {
    try {
      const r = await deps.fetch(opts.url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = opts.clean(await r.json());
      if (!d) throw new Error(`the designer sent no usable ${opts.what}`);
      cache = { at: Date.now(), data: d };
      retryAt = 0;
      return d;
    } catch (err) {
      console.error(`${opts.what} fetch failed:`, err.message);
      retryAt = Date.now() + RETRY_MS;
      deps.report(err);
      return cache.data;
    }
  };
  return async function get() {
    if (cache.data && Date.now() - cache.at < opts.ttl) return cache.data;
    if (Date.now() < retryAt || !deps.hasKey()) return cache.data;
    if (!pending) pending = load().finally(() => { pending = null; });
    return pending;
  };
}

module.exports = { feedCache, RETRY_MS };
