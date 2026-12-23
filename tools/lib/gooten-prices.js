'use strict';

/* Firm, all-in prices for Gooten products a customer orders on their own
 * (owner, 2026-11-28). No route lives here: the /admin/gooten page and its
 * buttons are in gooten-orders.js.
 *
 *   price       = 2 x Gooten's item cost + Gooten's standard shipping, at cost
 *
 *   item cost   = what Gooten bills us (its PartnerPrice; gooten.js estimate),
 *                 never its suggested retail. Until 2026-12-23 the retail was
 *                 read here by mistake, up to 39% too high. Owner 2026-12-23:
 *                 "all products are x2".
 *   faster adds = Gooten's expedited shipping - its standard shipping, at cost
 *   overnight adds = Gooten's overnight shipping - its standard shipping, at cost
 *
 * Every speed Gooten sells is offered (owner, 2026-12-07: "take all of
 * gootens shipping options"): standard inside the price, expedited and
 * overnight as add-ons.
 *
 * Shipping is never inside the x2 (owner rule 2026-10-10, reconfirmed for
 * Gooten 2026-11-28). It is built into the price, so it has to cover the
 * dearest address the shop ships to: the most expensive of a spread of
 * lower-48 addresses. Gooten products do not ship to Alaska, Hawaii or Puerto
 * Rico (owner, 2026-11-28). A price sells nothing until the owner approves it. */

const G = require('./gooten');

/* State capitols and city halls at the corners of the lower 48 and between,
   plus three towns carriers charge extra to reach (extended delivery areas:
   the Keys, rural Nevada, far northern Maine), so a remote ZIP's surcharge is
   in the dearest figure. Still a sample, not every ZIP. Only prices are asked
   for; nothing is ever ordered to these addresses. Every core address must
   answer; a remote town Gooten firmly will not ship to is left out of the
   price and said so on the row (quoteSku `skipped`), since one vendor's gap
   there must not make the whole product unpriceable.

   For the customer checkout (plan step 2):
   - expedited and overnight shipping are offered only where Gooten's own
     delivery days show each arrives sooner than the speed below it
     (shipDaysFor, fasterProven, overProven: AGENTS.md, a paid upgrade must be
     verified to be one). Its price answer carries amounts only.
   - still not done: a customer's own address costing Gooten more shipping
     than the figure built into the price is not checked at checkout (the
     sample above includes three remote towns; the x2 on the item absorbs a
     small surcharge). */
const PROBES = [
  { name: 'Washington State Capitol', street1: '416 Sid Snyder Ave SW', city: 'Olympia', state: 'WA', zip: '98504' },
  { name: 'California State Capitol', street1: '1315 10th St', city: 'Sacramento', state: 'CA', zip: '95814' },
  { name: 'Montana State Capitol', street1: '1301 E 6th Ave', city: 'Helena', state: 'MT', zip: '59601' },
  { name: 'Texas State Capitol', street1: '1100 Congress Ave', city: 'Austin', state: 'TX', zip: '78701' },
  { name: 'Miami City Hall', street1: '3500 Pan American Dr', city: 'Miami', state: 'FL', zip: '33133' },
  { name: 'Maine State House', street1: '210 State St', city: 'Augusta', state: 'ME', zip: '04330' },
  { name: 'North Dakota State Capitol', street1: '600 E Boulevard Ave', city: 'Bismarck', state: 'ND', zip: '58505' },
  { name: 'Key West City Hall', street1: '1300 White St', city: 'Key West', state: 'FL', zip: '33040', remote: true },
  { name: 'White Pine County Courthouse', street1: '801 Clark St', city: 'Ely', state: 'NV', zip: '89301', remote: true },
  { name: 'Fort Kent Town Office', street1: '416 W Main St', city: 'Fort Kent', state: 'ME', zip: '04743', remote: true },
];

/** The speeds a customer can choose, and Gooten's name for each. */
const SPEEDS = { std: 'standard', fast: 'expedited', over: 'overnight' };

/** Gooten products ship only here (no AK, HI, PR or the territories). The
 *  designer's checkout refuses a Gooten item shipped anywhere else (saleTable
 *  publishes the list). */
const LOWER_48 = new Set(('AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND '
  + 'OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' '));
const shipsTo = (state) => LOWER_48.has(String(state || '').trim().toUpperCase());

/** Up to the next cent, without float noise turning $117.23 into $117.24. */
const upCent = (n) => Math.ceil(Math.round(n * 10000) / 100) / 100;

/** { price, fastAdds, overAdds } from Gooten's figures, or null when they
 *  cannot make a safe price. An add-on is null when Gooten does not sell that
 *  speed for it, or sells it for no more than standard: a paid upgrade must be
 *  one (AGENTS.md). Its delivery days are checked apart (forSale). */
function firmPrice({ item, std, fast, over }) {
  if (!(typeof item === 'number' && item > 0) || !(typeof std === 'number' && std >= 0)) return null;
  const adds = (x) => (typeof x === 'number' && x > std ? upCent(x - std) : null);
  return { price: upCent(2 * item + std), fastAdds: adds(fast), overAdds: adds(over) };
}

/** The SKU a size is priced from (gooten-designer.js pickSkus group): the
 *  colour (or other cosmetic option: decoration technique, accent) with the
 *  highest catalog cost, so the one price covers every one of them. A tie goes
 *  to `prefer` (SKUs the size is already stored under, so a re-check never
 *  moves its approval for nothing), then to pickSkus's own pick (plain white),
 *  then to the lowest SKU: never to the order Gooten happened to list them in.
 *  A SKU the shop cannot take (G.SKU_RE) is left out: it cannot be ordered here
 *  (gooten.js parseLines refuses it) and must not stop its size being priced.
 *  { sku, varies: they cost different amounts, unknown: some have no cost,
 *    noCost: those SKUs, differs: names of the options that vary within the
 *    size, left: SKUs left out }. */
function dearestSku(grp, prefer = []) {
  const all = (grp && Array.isArray(grp.costs) ? grp.costs : []).filter((c) => c && c.sku);
  const ok = all.filter((c) => G.SKU_RE.test(c.sku));
  const known = ok.filter((c) => typeof c.cost === 'number' && c.cost > 0);
  const pref = new Set(prefer);
  const rank = (c) => (pref.has(c.sku) ? 0 : 2) + (c.sku === grp.sku ? 0 : 1);
  const first = (a, b) => rank(a) - rank(b) || (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0);
  let best = null;
  for (const c of known) if (!best || c.cost > best.cost || (c.cost === best.cost && first(c, best) < 0)) best = c;
  const stored = ok.find((c) => pref.has(c.sku));
  const sku = best ? best.sku : stored ? stored.sku : G.SKU_RE.test(String(grp.sku || '')) || !ok.length ? grp.sku : ok[0].sku;
  const looksOf = (c) => (c && Array.isArray(c.looks) ? c.looks : []);
  const names = [...new Set(ok.flatMap((c) => looksOf(c).map(([n]) => n)))];
  const differs = names.filter((n) => new Set(ok.map((c) => (looksOf(c).find(([m]) => m === n) || [])[1] || '')).size > 1);
  return { sku, varies: new Set(known.map((c) => c.cost)).size > 1, unknown: known.length < ok.length,
    noCost: ok.filter((c) => !known.includes(c)).map((c) => c.sku), differs,
    left: all.filter((c) => !G.SKU_RE.test(c.sku)).map((c) => c.sku) };
}

/** Gooten itself saying it has no such price (its own HadError answer, or a
 *  well-formed answer without one), as against no answer at all: a timeout, a
 *  throttle, a server error, a key refusal or an unreadable body says nothing
 *  about whether the speed is sold. */
const saidNo = (e) => e instanceof G.GootenError && e.kind === 'refused' && e.said === true
  && !(e.status >= 500 || [401, 403, 408, 425, 429].includes(e.status));

/* Gooten's own words naming the speed itself ("ShipType not available"):
   only then is its no a firm one. Any other refusal (a vague HadError, an
   answer without the figure) may be a passing fault, so it never wipes a
   faster price already stored (gooten-orders.js keeps it). Gooten documents
   no error list, so this reads its words, never our own message. */
const SPEED_NO = /ship\s*type|ship(?:ping)?\s*(?:method|option|speed)|expedited|overnight/i;
/* Gooten's own words that it cannot ship to an address: only then is a remote
   town left out of the price (a vague refusal fails the SKU instead). */
const PLACE_NO = /ship|deliver|postal|zip|address|destination|region|area|location/i;
/* Gooten's own words that an item cannot be had (gooten-orders.js: a colour
   with no catalog cost is then priced around, never on a vague refusal).
   Never words that are about an address or a speed: "Shipping not available
   for this address" says nothing about the item. Never words that say the
   fault may pass ("temporarily", "try again", a limit reached, a server or
   service error): those are no answer, whatever item words come with them. Plain words about the item itself (out of stock, discontinued,
   an inactive or unknown SKU) count wherever they sit ("Cannot price item:
   SKU discontinued"). "Not available", "unavailable", "not found" or
   "inactive" count only when they name the item, and not when what is
   unavailable is the price lookup or Gooten's service ("Product pricing is
   unavailable"); on its own any of them could be about anything. */
const ITEM_NO = /out of stock|discontinued|no longer (?:sold|offered|available|exists)|invalid\s*sku|unknown\s*sku|inactive\s+(?:sku|product|item|variant)/i;
const ITEM_NAMED = /(?:sku|product|item|variant)\b[^.]{0,40}\b(?:not found|unavailable|not available|inactive)/i;
const ABOUT_LOOKUP = /pric|quote|server|service|look\s*up/i;
const PASSING = /temporar|try again|retry|\blater\b|\bmoment|\bbusy\b|\blimit(?:s|ed)?\b|too many|time[sd]?\s*out|maintenance|(?:server|service|internal|system)\s+error|error\s+occurred/i;
const itemGone = (words) => !PLACE_NO.test(words) && !SPEED_NO.test(words) && !PASSING.test(words)
  && (ITEM_NO.test(words) || (ITEM_NAMED.test(words) && !ABOUT_LOOKUP.test(words)));

/** One SKU's costs: { item, std, fast, dearest, itemVaries, fastMixed,
 *  fastUnsure, skipped }. Every standard answer is required: a probe left out
 *  could be the dearest address, so one failure fails the SKU and nothing is
 *  priced from the rest. The one exception is a remote town Gooten firmly says
 *  no to (saidNo): it is left out of every speed and named in `skipped`
 *  ("Key West, FL: <Gooten's words>") for the row to say. Faster shipping
 *  (expedited `fast…`, and overnight the same way as `over`, `overMixed`,
 *  `overFirmNo`, `overUnsure`, `overOff`) is all or nothing too: if Gooten
 *  says any probe has none, fast is null; if Gooten did not answer for one,
 *  the SKU fails.
 *  fastFirmNo: a core address Gooten firmly does not sell faster shipping to
 *  (overFirmNo, overUnsure: the same for overnight, which alone never fails
 *  the SKU: an overnight call Gooten did not answer is unsure).
 *  fastUnsure: fast is null, no core address said a firm no, and some answer
 *  was not clear (its words did not name the speed), so a faster price
 *  already stored is kept rather than wiped. One address refusing is never
 *  read as the item being gone (gooten-orders.js asks itemCost that). */
async function quoteSku(api, sku, { probes = PROBES, concurrency = 4, pauseMs = 200, stopped = () => false } = {}) {
  if (!probes.length) throw new G.GootenError('There are no addresses to price shipping to.', 'refused');
  const jobs = [];
  for (const to of probes) for (const [k, speed] of Object.entries(SPEEDS)) jobs.push({ to, k, speed });
  const out = [];
  for (let i = 0; i < jobs.length; i += concurrency) {
    /* A short pause between batches: one press asks Gooten hundreds of prices. */
    if (i && pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    /* A run a newer press replaced asks Gooten nothing more. */
    if (stopped()) throw new G.GootenError('This check was replaced by a newer one.', 'unknown');
    /* allSettled: a failed batch finishes before the next SKU starts, so no
       more than `concurrency` calls are ever out at once. */
    const settled = await Promise.allSettled(jobs.slice(i, i + concurrency).map(async (j) => {
      const at = `${j.to.city}, ${j.to.state}`;
      try {
        const raw = await api.price([{ sku, qty: 1 }], j.to, j.speed);
        const est = G.estimate(raw, [sku]);
        /* A well-formed answer without the figure: a no, but not a firm one. */
        if (!est && j.k !== 'std') return { ...j, est: null, firm: false };
        /* Why, in its words (G.estimateGap), so a change in Gooten's answer
           reads differently from no price (code review 2026-12-23). */
        if (!est) throw new G.GootenError(`Gooten gave no ${j.speed} price to ${at} (${G.estimateGap(raw, [sku])}).`, 'refused', null, true);
        return { ...j, est };
      } catch (e) {
        if (j.k === 'std' && j.to.remote && saidNo(e) && PLACE_NO.test(e.message)) return { ...j, est: null, skip: `${at}: ${e.message}` };
        if (j.k !== 'std' && saidNo(e)) return { ...j, est: null, firm: SPEED_NO.test(e.message) };
        /* Overnight that Gooten did not answer (a throttle, a server error, a
           time-out) is no answer, never a reason to fail the size: standard
           and expedited are still priced, and overnight is unsure (a stored
           figure is kept, none is made from nothing). */
        if (j.k === 'over' && e instanceof G.GootenError) return { ...j, est: null, firm: false };
        const err = e instanceof G.GootenError && !e.message.includes(at) ? new G.GootenError(`${j.speed} to ${at}: ${e.message}`, e.kind, e.status, e.said) : e;
        /* A remote town's faster call with no answer counts only if the town
           stays in the price: its standard answer (perhaps in another batch)
           decides, below. */
        if (j.k !== 'std' && j.to.remote) return { ...j, est: null, err };
        throw err;
      }
    }));
    const bad = settled.find((s) => s.status === 'rejected');
    if (bad) throw bad.reason;
    out.push(...settled.map((s) => s.value));
  }
  /* A remote town Gooten will not ship to is left out of every speed. */
  const skipped = out.filter((o) => o.skip);
  const gone = new Set(skipped.map((o) => o.to));
  const lost = out.find((o) => o.err && !gone.has(o.to));
  if (lost) throw lost.err;
  const std = out.filter((o) => o.k === 'std' && !gone.has(o.to));
  /* Each faster speed is all or nothing over the core addresses. A remote
     town Gooten firmly does not sell it to (the Keys, say) is named in `off`
     instead of taking it from every customer; one it is sold to still counts
     in the dearest. A remote town with no clear answer is different: it may
     be sold there and be the dearest, so a price without it could fall short.
     It leaves the speed unsettled (unsure: a stored price for it is kept, and
     none is made from nothing) until it answers clearly. */
  const upgrade = (k) => {
    const all = out.filter((o) => o.k === k && !gone.has(o.to));
    const core = all.filter((o) => !o.to.remote);
    /* Only Gooten's own no names a town it does not sell the speed to; no
       clear answer anywhere decides nothing. */
    const off = all.filter((o) => o.to.remote && !o.est && o.firm);
    const vague = all.some((o) => !o.est && !o.firm);
    const firmNo = core.some((o) => !o.est && o.firm);
    const every = core.every((o) => o.est) && !vague;
    return {
      cost: every ? Math.max(...all.filter((o) => o.est).map((o) => o.est.shipping)) : null,
      /* Gooten priced it to some addresses and said no for others. */
      mixed: core.some((o) => o.est) && !every,
      /* A core address Gooten firmly does not sell it to: the speed is gone,
         whatever the other answers were. Only without one is a vague answer
         unsure. */
      firmNo,
      unsure: !every && !firmNo && vague,
      off: every ? off.map((o) => `${o.to.city}, ${o.to.state}`) : [],
    };
  };
  if (!std.length) throw new G.GootenError('Gooten would not price shipping to any of the addresses.', 'refused');
  const dearest = std.reduce((a, b) => (b.est.shipping > a.est.shipping ? b : a));
  const items = [...new Set(out.filter((o) => o.est && !gone.has(o.to)).map((o) => o.est.items))];
  /* Gooten's suggested retail beside it: only to compare with its catalog,
     whose variant prices are retail too. Never a cost. */
  const retails = out.filter((o) => o.est && !gone.has(o.to)).map((o) => o.est.retail);
  const F = upgrade('fast'), O = upgrade('over');
  return {
    item: Math.max(...items),
    retail: retails.length && retails.every((n) => typeof n === 'number') ? Math.max(...retails) : null,
    std: dearest.est.shipping,
    fast: F.cost,
    fastMixed: F.mixed,
    fastFirmNo: F.firmNo,
    fastUnsure: F.unsure,
    fastOff: F.off,
    over: O.cost,
    overMixed: O.mixed,
    overFirmNo: O.firmNo,
    overUnsure: O.unsure,
    overOff: O.off,
    dearest: `${dearest.to.city}, ${dearest.to.state}`,
    itemVaries: items.length > 1,
    skipped: skipped.map((o) => o.skip),
  };
}

/** Gooten's item cost for one SKU, from one standard price to the first core
 *  address (the item cost does not depend on where it goes): for a colour its
 *  catalog gives no cost. A GootenError with `gone` set is Gooten's own word
 *  that the item cannot be had (itemGone). */
async function itemCost(api, sku, opts) {
  return (await itemPrices(api, sku, opts)).item;
}

/** itemCost's answer with Gooten's suggested retail beside it:
 *  { item, retail } (retail null when Gooten did not give it). The retail is
 *  only for comparing with a catalog price, which is retail too. */
async function itemPrices(api, sku, { probe = PROBES[0], stopped = () => false } = {}) {
  if (stopped()) throw new G.GootenError('This check was replaced by a newer one.', 'unknown');
  const at = `${probe.city}, ${probe.state}`;
  let est, raw;
  try {
    raw = await api.price([{ sku, qty: 1 }], probe, SPEEDS.std);
    est = G.estimate(raw, [sku]);
  } catch (e) {
    if (!(e instanceof G.GootenError)) throw e;
    const out = new G.GootenError(`standard to ${at}: ${e.message}`, e.kind, e.status, e.said);
    out.gone = saidNo(e) && itemGone(e.message);
    throw out;
  }
  if (!est || !(est.items > 0)) throw new G.GootenError(`Gooten gave no item price to ${at} (${G.estimateGap(raw, [sku]) || 'no figure'}).`, 'refused');
  return { item: est.items, retail: est.retail };
}

/** Gooten's delivery days for one SKU to one address: { std, fast, over, make }
 *  (gooten.js shipDays), or null when Gooten gave no usable answer. Never
 *  throws for Gooten's sake: the days only decide whether faster shipping is
 *  offered and what date a customer is told, so a size is still priced
 *  without them. A run a newer press replaced still stops here. */
async function shipDaysFor(api, sku, { probe = PROBES[0], stopped = () => false } = {}) {
  if (stopped()) throw new G.GootenError('This check was replaced by a newer one.', 'unknown');
  try {
    const d = G.shipDays(await api.shipOptions([{ sku, qty: 1 }], probe));
    return d.std == null && d.fast == null && d.over == null && d.make == null ? null : d;
  } catch (e) {
    if (!(e instanceof G.GootenError)) throw e;
    return null;
  }
}

/** Faster shipping is an upgrade only when Gooten's own days say it arrives
 *  sooner (AGENTS.md: a paid upgrade must be verified to be one). */
const fasterProven = (row) => row.std_days != null && row.fast_days != null && Number(row.fast_days) < Number(row.std_days);
/** Overnight is an upgrade only when Gooten's days say it arrives sooner than
 *  the speed below it a customer is offered: expedited when that is offered
 *  (`withFast`), standard otherwise. */
const overProven = (row, withFast) => {
  const below = withFast ? row.fast_days : row.std_days;
  return row.std_days != null && row.over_days != null && below != null && Number(row.over_days) < Number(below);
};

/** What the designer may sell a size at (plan step 2, /api/pricing-rules):
 *  { price, fast, over } or null. Only an approved price, and only while Gooten's
 *  price now is no more than the one approved (a dearer Gooten stops the size
 *  until the owner approves again; a cheaper one keeps the approved price). A
 *  SKU Gooten's last check did not list is not sold. Faster shipping only
 *  when it was approved too, still costs no more than approved, and is proven
 *  faster; otherwise standard only (fast null). Overnight (over) the same
 *  way, proven sooner than expedited when that is offered. */
function forSale(row) {
  const n = (v) => (v == null ? null : Number(v));
  const approved = n(row.approved_price);
  if (approved == null || !(approved > 0) || row.missing_since != null) return null;
  if (n(row.price) == null || !(n(row.price) <= approved)) return null;
  const ok = (a, have) => a != null && a > 0 && have != null && have <= a;
  const af = n(row.approved_fast), fa = n(row.fast_adds);
  let fast = ok(af, fa) && fasterProven(row) ? af : null;
  const ao = n(row.approved_over), oa = n(row.over_adds);
  const over = ok(ao, oa) && overProven(row, fast != null) ? ao : null;
  /* Expedited that costs as much as overnight or more, while overnight
     arrives sooner, is no upgrade worth paying for: overnight alone is sold
     (it was proven sooner than expedited, so sooner than standard too). */
  if (fast != null && over != null && over <= fast) fast = null;
  return { price: approved, fast, over };
}

/** The approved prices the designer sells at (/api/pricing-rules `gooten`):
 *  { products: { <Gooten product id>: { <size key>: { price, fast, over,
 *  std_days, fast_days, over_days, make_days } } }, lower48: [states] }. Only sizes forSale() lets
 *  through, keyed as the designer product's variations are (gooten-designer.js
 *  gooten_size). A size a run left with more than one row (a colour kept
 *  because it may be dearer) sells only while EVERY one of them may (each
 *  approved, none dearer at Gooten now than approved): the designer sells
 *  every colour of the size at one price, so one colour stopped stops the
 *  size, never leaving it at a cheaper colour's price. It then sells at the
 *  highest of their approved prices, with each faster speed only if every one
 *  of them offers it, and the slowest of their days. A row Gooten's last list
 *  left out (missing_since) neither sells nor stops its size. A row from
 *  before sizes were keyed cannot be matched, so it is not sold. A database
 *  error is thrown: the designer then has no Gooten prices and sells none
 *  (never a guessed one). */
async function saleTable(pool) {
  const { rows } = await pool.query(`SELECT product_id, size_key, price, approved_price, fast_adds, approved_fast, over_adds, approved_over,
      missing_since, std_days, fast_days, over_days, make_days FROM gooten_prices WHERE size_key <> ''`);
  return { products: saleSizes(rows), lower48: [...LOWER_48].sort() };
}

/** saleTable's products from gooten_prices rows: { <product id>: { <size
 *  key>: { price, fast, over, std_days, fast_days, over_days, make_days } } }, by the rule
 *  above. The price card reads it too, so it says what the designer sells. */
function saleSizes(rows) {
  const sizes = new Map();
  for (const r of rows || []) {
    if (r.missing_since != null || !r.size_key) continue;
    const k = `${r.product_id}\n${r.size_key}`;
    if (!sizes.has(k)) sizes.set(k, { pid: String(r.product_id), key: r.size_key, list: [], stopped: false });
    const sale = forSale(r);
    if (!sale) { sizes.get(k).stopped = true; continue; }
    sizes.get(k).list.push({ ...sale, std: r.std_days, fastDays: r.fast_days, overDays: r.over_days, make: r.make_days });
  }
  const most = (vals) => (vals.every((v) => v != null) ? Math.max(...vals.map(Number)) : null);
  const products = {};
  for (const { pid, key, list, stopped } of sizes.values()) {
    if (stopped || !list.length) continue;
    (products[pid] || (products[pid] = {}))[key] = {
      price: Math.max(...list.map((x) => x.price)),
      fast: list.every((x) => x.fast != null) ? Math.max(...list.map((x) => x.fast)) : null,
      over: list.every((x) => x.over != null) ? Math.max(...list.map((x) => x.over)) : null,
      std_days: most(list.map((x) => x.std)),
      fast_days: most(list.map((x) => x.fastDays)),
      over_days: most(list.map((x) => x.overDays)),
      make_days: most(list.map((x) => x.make)),
    };
  }
  return products;
}

async function ensureTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gooten_prices (
      product_id      INT NOT NULL,
      sku             TEXT NOT NULL,
      product_name    TEXT NOT NULL,
      label           TEXT NOT NULL,
      item_cost       NUMERIC(10,2) NOT NULL,
      ship_std        NUMERIC(10,2) NOT NULL,
      ship_fast       NUMERIC(10,2),
      price           NUMERIC(10,2) NOT NULL,
      fast_adds       NUMERIC(10,2),
      dearest         TEXT NOT NULL DEFAULT '',
      checked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      approved_price  NUMERIC(10,2),
      approved_fast   NUMERIC(10,2),
      approved_at     TIMESTAMPTZ,
      /* What the owner must know about this price before approving it, one
         line each (lines starting "Check:" are warnings). Stored, so a
         restart never hides them. */
      notes           TEXT NOT NULL DEFAULT '',
      /* When the faster figures were last read from Gooten: a check that
         could not read them clearly keeps them, and says how old they are. */
      fast_checked_at TIMESTAMPTZ,
      /* The first check whose options list left this SKU out: it is removed
         only if a later check leaves it out too (one answer may skip it). */
      missing_since   TIMESTAMPTZ,
      /* pickSkus's key for the size (its canvas options), steadier than the
         label shown, which is rebuilt each check and cut to 80 characters. */
      size_key        TEXT NOT NULL DEFAULT '',
      /* Gooten's delivery days for the priced SKU (shipDaysFor): the most
         business days a standard and an expedited parcel take on the road,
         and the most days Gooten takes to make it. NULL: not given. */
      std_days        INT,
      fast_days       INT,
      make_days       INT,
      /* Overnight, as the faster (expedited) columns above: Gooten's cost to
         the dearest address, the add-on, the owner's approval of it, when it
         was last read clearly, and its days on the road. */
      ship_over       NUMERIC(10,2),
      over_adds       NUMERIC(10,2),
      approved_over   NUMERIC(10,2),
      over_checked_at TIMESTAMPTZ,
      over_days       INT,
      /* One product's price per SKU: a SKU Gooten lists under two products
         is priced, and approved, for each on its own. */
      PRIMARY KEY (product_id, sku)
    )`);
  /* Columns that came after the first version of this table. */
  await pool.query(`ALTER TABLE gooten_prices ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS fast_checked_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS missing_since TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS size_key TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS std_days INT, ADD COLUMN IF NOT EXISTS fast_days INT, ADD COLUMN IF NOT EXISTS make_days INT,
    ADD COLUMN IF NOT EXISTS ship_over NUMERIC(10,2), ADD COLUMN IF NOT EXISTS over_adds NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS approved_over NUMERIC(10,2), ADD COLUMN IF NOT EXISTS over_checked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS over_days INT`);
}

/** What has changed since the owner approved a row:
 *  { price: Gooten's price now needs more than was approved,
 *    fast: 'risen' (faster needs more), 'new' (faster is offered and was not
 *          approved), 'gone' (faster was approved and Gooten no longer sells
 *          it to every address), or null,
 *    over: the same for overnight }. */
function changes(row) {
  const n = (v) => (v == null ? null : Number(v));
  /* 'new' only for a speed the designer would sell once approved (its days
     prove it sooner, as forSale asks): never a prompt to approve an upgrade
     that is not one. It turns 'new' on the check whose days prove it. */
  const moved = (adds, ok, sells) => {
    const a = n(adds), o = n(ok);
    return a == null ? (o == null ? null : 'gone') : o == null ? (sells ? 'new' : null) : a > o ? 'risen' : null;
  };
  /* What forSale would sell once everything shown were approved: the one
     rule, so a speed asked for is a speed that then sells. */
  const after = forSale({ ...row, approved_price: row.price, approved_fast: row.fast_adds, approved_over: row.over_adds }) || {};
  return {
    price: n(row.price) > n(row.approved_price),
    fast: moved(row.fast_adds, row.approved_fast, after.fast != null),
    over: moved(row.over_adds, row.approved_over, after.over != null),
  };
}

/** Where a row stands, for the page: 'new' (never approved), 'ok' (approved
 *  and it still covers what Gooten sells and charges), 'changed' (Gooten costs
 *  more, or a faster speed came, went or rose: it must be approved again).
 *  A cheaper Gooten keeps the approved price. */
function standing(row) {
  if (row.approved_price == null) return 'new';
  const c = changes(row);
  return c.price || c.fast || c.over ? 'changed' : 'ok';
}

module.exports = { PROBES, SPEEDS, LOWER_48, shipsTo, upCent, firmPrice, dearestSku, saidNo, SPEED_NO, PLACE_NO, ITEM_NO, itemGone, itemCost, itemPrices, quoteSku,
  shipDaysFor, fasterProven, overProven, forSale, saleTable, saleSizes, ensureTable, changes, standing };
