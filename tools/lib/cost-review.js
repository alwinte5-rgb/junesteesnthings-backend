'use strict';

/* The quarterly cost check (owner, 2026-12-15: "write a rule to reevaluate ...
   the cost of things every quarter so that we can make sure we're staying not
   only competitive but we're not losing money because our prices isn't changing
   at all"). The rule itself, in plain words, is docs/cost-review.md.

   Four times a year (January, April, July, October) every supplier cost behind
   our prices is read again and set beside the cost the price was built from:

   - S&S garments: the nightly sync (tools/ssa-sync.js) already moves the price
     with the cost. Here the quarter's moves are added up, and a garment whose
     price did not follow its cost is named.
   - Gooten: every approved size is priced again by the same function and rule
     as the Gooten page (gooten-prices.js quoteSku, firmPrice). Read only: it
     never writes gooten_prices, because a dearer figure there stops the size
     from selling, and a check must not take products down by itself.
   - Signs365, Anchorfish, SinaLite and store-bought supplies have no price
     feed: the page lists the costs our prices are built on, each read from the
     table that prices use (never a copy), and a person types today's.

   Nothing here changes a price. It says what moved and what the price would
   need to be; the owner decides.

   Storage is shop_settings, no new table: `cost-review:2027-Q1` is written only
   by the hourly sweep, `cost-review:2027-Q1:hand` only by the page, so neither
   can overwrite the other. */

const G = require('./gooten');
const GP = require('./gooten-prices');
const { sellPrice } = require('./markup');

const TZ = 'America/Chicago';
const SETTING = 'cost-review:';
const PAGE = '/admin/cost-review';
const MOVE = 0.02;                 // a cost within 2% counts as the same
const CARD = { pct: 0.029, flat: 0.30 };   // what the card company keeps of each sale
const STALE_DAYS = 14;             // as tools/ssa-sync.js: no S&S price for this long
const NUDGE_DAYS = 14;             // one reminder for suppliers nobody checked
const SLICE = 20;                  // Gooten sizes an hour: about 30 price calls each
const SLICE_MS = 4 * 60 * 1000;
const TRIES = 3;
const MARKET_ROWS = 8;
const MARKET_START = ['24 printed tees, 1 color', '12 full-color (DTF) tees', '1 custom hoodie', '3 x 6 ft banner', '10 yard signs, 24 x 18'];

const round2 = (n) => Math.round(Number(n) * 100) / 100;
const usd = (n) => `${Number(n) < 0 ? '-' : ''}$${Math.abs(Number(n)).toFixed(2)}`;
const pct = (n) => `${Math.abs(Math.round(n * 1000) / 10)}%`;
const on = (env = process.env) => !/^(0|off|false|no)$/i.test(String(env.JT_COST_REVIEW || '').trim());

/** The shop's quarter a moment falls in: { id: '2027-Q1', label: 'January to March 2027', next: 'April 1' }. */
function quarterOf(now = new Date()) {
  const [y, m] = now.toLocaleDateString('en-CA', { timeZone: TZ }).split('-').map(Number);
  return quarterInfo(`${y}-Q${Math.ceil(m / 3)}`);
}
function quarterInfo(id) {
  const m = /^(20\d\d)-Q([1-4])$/.exec(String(id || ''));
  if (!m) return null;
  const n = Number(m[2]) - 1;
  return { id: m[0], label: `${['January to March', 'April to June', 'July to September', 'October to December'][n]} ${m[1]}`,
    next: ['April 1', 'July 1', 'October 1', 'January 1'][n] };
}

/** What is left of a sale after the card fee and what the item cost us. */
const kept = (price, cost) => round2(price * (1 - CARD.pct) - CARD.flat - cost);

/** How a cost moved: { pct, dir: 'up' | 'down' | 'same' }, or null when either figure is missing. */
function moved(was, now) {
  const a = Number(was), b = Number(now);
  if (!(a > 0) || !(b > 0)) return null;
  /* Rounded, so a cost that moved exactly 2% is not read as 1.9999%. */
  const p = Math.round((b - a) / a * 1e6) / 1e6;
  return { pct: p, dir: p > MOVE ? 'up' : p < -MOVE ? 'down' : 'same' };
}

/* ── The suppliers a person has to look up ─────────────────────────────────── */

/** Every supplier with no price feed: { key, name, readOn, href, how, items:
 *  [{ key, label, have }] }. `have` comes from the tables the prices are built
 *  from, so once a table is updated the check compares with the new figure. */
function handSuppliers() {
  const S365 = require('./signs365-catalog');
  const C = S365.CATALOG;
  const J = require('./job-costs');
  const SIGN = require('./signage');
  const SINA = require('../data/sinalite-costs.json');
  const { FAVORS } = require('./party-favors');
  /* Store-bought favor supplies, from each favor's own cost lines ("six white
     gable boxes ($0.69 each)", "12 Kit Kat 1.5 oz bars ($0.94 each, Walmart,
     36 for $33.99)"): the count comes off, the store and pack size are shown.
     The same supply in two favors is listed once. */
  const bought = new Map();
  for (const f of Object.values(FAVORS)) {
    for (const [line] of f.cost || []) {
      const m = /^(?:\d+|[a-z]+) (.+?) \(\$(\d+(?:\.\d+)?) each(?:, ([^)]*))?\)$/.exec(String(line));
      if (m) bought.set(m[1], { have: Number(m[2]), from: m[3] || '' });
    }
  }
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 60);
  /* Each key once within its supplier: two long names can share their first
     60 characters, and one form field would then fill both (code review
     2026-12-23). A repeat gets _2, _3 in list order. */
  const once = (list) => { const seen = new Map(); return list.map((it) => {
    const n = (seen.get(it.key) || 0) + 1; seen.set(it.key, n); return n > 1 ? { ...it, key: `${it.key}_${n}` } : it; }); };
  return [
    { key: 'signs365', name: 'Signs365 (signs, banners, magnets)', readOn: S365.READ_ON, href: 'https://signs365.com',
      how: 'Sign in and open each product’s order screen. The price is shown before you order.',
      items: [
        { key: 'banner13', label: '13oz banner, one side, per sq ft', have: C.banner.hd_banner.prices['13oz'].single },
        { key: 'coro4', label: 'Yard sign sheet (4mm coro, 48 x 96), one side', have: C.rigid.coro.prices['4mm'].single },
        { key: 'coro10', label: 'Cutout sheet (10mm coro, 48 x 96), one side', have: C.rigid.coro.prices['10mm'].single },
        { key: 'poster', label: 'Poster paper, per sq ft', have: C.banner.poster.prices.single },
        { key: 'vinyl', label: 'Sticker vinyl (GF 203), per sq ft', have: C.adhesive.gf203.prices.single },
        { key: 'magnet', label: 'Car magnet, 24 x 18', have: C.magnet.vehicle.prices['24x18'] },
        { key: 'stand', label: 'Retractable banner stand (Econo Plus)', have: C.banner.econo_stand_plus.prices.single },
        { key: 'freight', label: 'Delivery, per order', have: SIGN.FREIGHT.standard },
      ] },
    { key: 'anchorfish', name: 'Anchorfish (screen print and DTF)', readOn: '', readText: 'their 2026 price sheet', href: '',
      how: 'Ask Anchorfish for their current price sheet, or read the figures off your latest invoice.',
      items: [
        { key: 'sp50', label: 'Screen print, 1 color, 50 to 99 pieces, each', have: J.SCREEN_PRINT[50][0] },
        { key: 'sp100', label: 'Screen print, 1 color, 100 to 249 pieces, each', have: J.SCREEN_PRINT[100][0] },
        { key: 'screen', label: 'Screen setup, per screen', have: J.SCREEN_COST },
        { key: 'dtf1', label: 'DTF standard print, 1 to 11 pieces, each', have: J.DTF[1][1] },
        { key: 'dtf12', label: 'DTF standard print, 12 to 24 pieces, each', have: J.DTF[12][1] },
        { key: 'dtf50', label: 'DTF standard print, 50 to 99 pieces, each', have: J.DTF[50][1] },
      ] },
    { key: 'sinalite', name: 'SinaLite (print, table covers, stickers)', readOn: String(SINA.captured || '').slice(0, 10), href: 'https://sinalite.com/en_us/',
      how: 'Sign in and use the regular price, not a sale price. Leave shipping out.',
      items: Object.entries(SINA.products).filter(([, p]) => p.rows && p.rows[0]).map(([k, p]) => {
        const r = p.rows[0], size = (p.sizes || []).find((x) => x.key === r.size), mat = (p.materials || []).find((x) => x.key === r.mat);
        return { key: slug(k), label: `${p.label}: ${[size && size.label, mat && mat.label, `quantity ${r.qty}`].filter(Boolean).join(', ')}`, have: r.cost, href: p.url };
      }) },
    { key: 'store', name: 'Store-bought supplies', readOn: '', readText: 'September to December 2026', href: '',
      how: 'Home Depot for the blank boards, Amazon for the blank yard sign, and the store named beside each party favor supply. Divide the pack price by how many are in it.',
      items: [
        { key: 'board4', label: 'Blank white 4mm board, 48 x 96 (Home Depot)', have: SIGN.BLANK_BOARD['4mm_white'] },
        { key: 'board10', label: 'Blank white 10mm board, 48 x 96 (Home Depot)', have: SIGN.BLANK_BOARD['10mm_white'] },
        { key: 'yard', label: 'Blank yard sign, 24 x 18 (Amazon)', have: SIGN.AMAZON_CORO_BLANK },
        ...[...bought].map(([label, b]) => ({ key: slug(label), label: `${label[0].toUpperCase()}${label.slice(1)}, each${b.from ? ` (${b.from})` : ''}`, have: b.have })),
      ] },
  ].map((sup) => ({ ...sup, items: once(sup.items) }));
}

/** Designer products that carry a cost but no supplier feed reads it, as one
 *  more supplier to check by hand; null when there are none. */
function otherSupplier(others) {
  if (!others || !others.length) return null;
  return { key: 'other', name: 'Other products with a cost on file', readOn: '', readText: 'the day each was added', href: '',
    how: 'These are not bought from S&S, so no nightly check covers them.',
    items: others.map((p) => ({ key: `p${p.id}`, label: `${p.name}${p.supplier ? ` (${p.supplier})` : ''}`, have: p.cost, price: p.price })) };
}

/* ── Garments ──────────────────────────────────────────────────────────────── */

const GARMENT_SQL = `SELECT id, REPLACE(REPLACE(name, '\\t', ' '), '\\n', ' ') name, IFNULL(supplier,'') supplier,
  IFNULL(supplier_cost,0) cost, IFNULL(price,0) price,
  IFNULL(DATEDIFF(NOW(), ssa_seen_at), -1) seen_days FROM lumise_products WHERE active=1 ORDER BY id;`;

/** The catalog read into this quarter's record: { costs: { id: cost } for next
 *  quarter to compare with, count, up, down, movers, under, stale, others,
 *  noCost }. `before` is last quarter's costs, or null the first time. */
function readGarments(rows, before) {
  const all = rows.map((r) => ({ id: Number(r.id), name: String(r.name || '').slice(0, 120), supplier: String(r.supplier || ''),
    cost: Number(r.cost) || 0, price: Number(r.price) || 0, seen: Number(r.seen_days) }));
  const ssa = all.filter((p) => p.supplier === 'ssa' && p.cost > 0);
  const costs = Object.fromEntries(ssa.map((p) => [p.id, p.cost]));
  const compared = before ? ssa.filter((p) => Number(before[p.id]) > 0) : [];
  const moves = compared.map((p) => ({ id: p.id, name: p.name, was: Number(before[p.id]), now: p.cost, price: p.price, ...moved(before[p.id], p.cost) }));
  const list = moves.filter((m) => m.dir !== 'same').sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  const slim = (p) => ({ id: p.id, name: p.name, cost: p.cost, price: p.price, need: sellPrice(p.cost) });
  return {
    costs, count: ssa.length, compared: compared.length,
    up: list.filter((m) => m.dir === 'up').length, down: list.filter((m) => m.dir === 'down').length,
    average: moves.length ? moves.reduce((s, m) => s + m.pct, 0) / moves.length : null,
    movers: list.slice(0, 15).map(({ id, name, was, now, price, dir, pct: p }) => ({ id, name, was, now, price, dir, pct: p })),
    /* The nightly sync writes the price from the cost; one that is short was
       held by its 40% guard, or typed by hand. */
    under: ssa.filter((p) => p.price < sellPrice(p.cost) - 0.01).map(slim).slice(0, 40),
    stale: ssa.filter((p) => p.seen < 0 || p.seen > STALE_DAYS).map(slim).slice(0, 40),
    others: all.filter((p) => !['ssa', 'ssa-staged', 'ssa-retired', 'gooten'].includes(p.supplier) && p.cost > 0)
      .map((p) => ({ id: p.id, name: p.name, supplier: p.supplier, cost: p.cost, price: p.price })).slice(0, 40),
    noCost: all.filter((p) => p.supplier !== 'gooten' && !(p.cost > 0)).length,
  };
}

/* ── What needs a decision ─────────────────────────────────────────────────── */

/** Where one Gooten size stands: its cost today against the price it sells at.
 *  `need` is today's price by the shop's own Gooten rule (firmPrice). */
function gootenVerdict(row, approved) {
  const firm = GP.firmPrice({ item: row.item, std: row.ship });
  const a = Number(approved);
  if (!firm || !(a > 0)) return null;
  const keep = kept(a, row.item + row.ship), need = firm.price;
  const level = keep <= 0 ? 'loss' : need > a * (1 + MOVE) ? 'raise' : need < a * (1 - MOVE) ? 'lower' : 'ok';
  return { level, keep, need, approved: a };
}

/** Today's typed cost against the one our prices use, for one supplier:
 *  [{ label, have, now, pct, dir, loss, need }], only the ones that moved. */
function handMoves(supplier, entry) {
  if (!entry || entry.same || !entry.costs) return [];
  const out = [];
  for (const it of supplier.items) {
    const now = Object.prototype.hasOwnProperty.call(entry.costs, it.key) ? Number(entry.costs[it.key]) : null;
    const m = now == null ? null : moved(it.have, now);
    if (!m || m.dir === 'same') continue;
    /* A product with a price on file: the garment rule if it was priced by it,
       otherwise the same share over cost as today. */
    const byRule = it.price > 0 && Math.abs(it.price - sellPrice(it.have)) < 0.02;
    const need = it.price > 0 ? (byRule ? sellPrice(now) : round2(it.price * now / it.have)) : null;
    out.push({ ...it, now, ...m, need, loss: it.price > 0 && kept(it.price, now) <= 0 });
  }
  return out;
}

/** Everything the owner should decide, worst first: [{ level: 'loss' | 'raise'
 *  | 'lower' | 'look', text }]. Gooten and the suppliers read by hand are
 *  worked out when shown, from today's approved prices and tables, so one that
 *  was fixed drops off by itself; the page reads the garments again too. */
function findings(rec, { approved = new Map(), hand = {} } = {}) {
  const out = [];
  const g = rec.garments;
  for (const p of (g && g.under) || []) {
    out.push({ level: kept(p.price, p.cost) <= 0 ? 'loss' : 'raise',
      text: `${p.name}: costs ${usd(p.cost)}, sells at ${usd(p.price)}. Our garment rule says ${usd(p.need)}.` });
  }
  for (const r of rec.gooten.rows) {
    const v = gootenVerdict(r, approved.get(`${r.product_id}:${r.sku}`));
    if (!v || v.level === 'ok') continue;
    const name = `Gooten ${r.name}${r.label ? `, ${r.label}` : ''}`;
    const costs = `costs ${usd(r.item + r.ship)} delivered, sells at ${usd(v.approved)}`;
    out.push({ level: v.level, text: v.level === 'loss' ? `${name}: ${costs}, so we lose ${usd(-v.keep)} on each. It needs ${usd(v.need)}.`
      : v.level === 'raise' ? `${name}: ${costs}. Raise it to ${usd(v.need)}.`
        : `${name}: ${costs}. It could drop to ${usd(v.need)} and still follow our rule.` });
  }
  for (const s of suppliersFor(rec)) {
    for (const m of handMoves(s, hand[s.key])) {
      const by = `${m.label}: was ${usd(m.have)}, now ${usd(m.now)} (${m.dir} ${pct(m.pct)})`;
      out.push({ level: m.loss ? 'loss' : m.dir === 'up' ? 'raise' : 'lower',
        text: m.need ? `${by}. It sells at ${usd(m.price)}; at the same markup it would be ${usd(m.need)}.`
          : `${by}. Prices built on it should go ${m.dir} about ${pct(m.pct)}.` });
    }
  }
  for (const m of marketRows(hand.market)) {
    if (m.ours > m.theirs * 1.1) out.push({ level: 'look', text: `${m.item}: we charge ${usd(m.ours)}, ${m.who || 'another shop'} charges ${usd(m.theirs)}. We are ${pct(m.ours / m.theirs - 1)} higher.` });
  }
  const order = { loss: 0, raise: 1, look: 2, lower: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

const suppliersFor = (rec) => [...handSuppliers(), otherSupplier(rec.garments && rec.garments.others)].filter(Boolean);
const marketRows = (entry) => ((entry && Array.isArray(entry.rows) && entry.rows) || []).filter((m) => m.ours > 0 && m.theirs > 0);

/** The posted form for one supplier, checked: { entry } or { error }. An empty
 *  box means "not looked up" and is left out, never read as zero. */
function readHandForm(body, supplier, now = new Date()) {
  const at = now.toISOString();
  if (body.action === 'same') return { entry: { at, same: true } };
  const costs = {};
  for (const it of supplier.items) {
    const raw = body['c_' + it.key];
    if (raw == null || raw === '') continue;
    if (typeof raw !== 'string') return { error: 'One of the costs could not be read. Type each as a number, like 1.25.' };
    const t = raw.trim().replace(/^\$/, '').replace(/,/g, '');
    if (!t) continue;
    if (!/^\d{1,6}(\.\d{1,4})?$/.test(t) || !(Number(t) > 0)) return { error: `“${it.label}” needs a number, like 1.25.` };
    costs[it.key] = Number(t);
  }
  if (!Object.keys(costs).length) return { error: 'Type at least one cost, or press “Nothing changed”.' };
  return { entry: { at, costs } };
}

/** The "other shops" form: { entry } or { error }. */
function readMarketForm(body, now = new Date()) {
  const rows = [];
  const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : '');
  for (let i = 0; i < MARKET_ROWS; i++) {
    const item = text(body[`m_item_${i}`]), who = text(body[`m_who_${i}`]);
    const money = [body[`m_ours_${i}`], body[`m_theirs_${i}`]].map((v) => text(v).replace(/^\$/, '').replace(/,/g, ''));
    if (!item) { if (money.some(Boolean)) return { error: 'One line has a price but no item name.' }; continue; }
    if (money.some((v) => v && (!/^\d{1,6}(\.\d{1,2})?$/.test(v) || !(Number(v) > 0)))) return { error: `“${item}” needs its prices as numbers, like 12.50.` };
    rows.push({ item, who, ours: money[0] ? Number(money[0]) : null, theirs: money[1] ? Number(money[1]) : null });
  }
  if (!rows.some((r) => r.ours && r.theirs)) return { error: 'Fill in at least one line with our price and theirs.' };
  return { entry: { at: now.toISOString(), rows } };
}

/* ── The sweep and the page ────────────────────────────────────────────────── */

function registerCostReview(app, d) {
  const { pool, requireAdmin, adminPage, pageHeader, esc, back, sendEmail, NOTIFY_EMAIL, publicBase, catalog, env = process.env } = d;
  const api = d.gooten || (() => G.client({ env }));
  const quote = d.quoteSku || GP.quoteSku;
  const gootenReady = d.gootenReady || (() => G.configured(env));

  const load = async (key) => {
    const { rows } = await pool.query('SELECT value FROM shop_settings WHERE key = $1', [key]);
    return rows[0] ? rows[0].value : null;
  };
  /* Only its own part, so it cannot put back an older copy of the rest. */
  /* One copy of the server prices Gooten at a time: a deploy runs two for a
     while, and each would price the same sizes and save over the other's
     (code review 2026-12-23). The claim runs out after 30 minutes, so a copy
     stopped mid-slice (a slice takes at most SLICE_MS) holds nothing for long. */
  const claimPricing = async (key) => (await pool.query(
    `UPDATE shop_settings SET value = value || jsonb_build_object('pricing_claim', NOW()::text) WHERE key = $1
       AND (value->>'pricing_claim' IS NULL OR (value->>'pricing_claim')::timestamptz < NOW() - INTERVAL '30 minutes')`, [key])).rowCount > 0;
  const releasePricing = (key) => pool.query(`UPDATE shop_settings SET value = value - 'pricing_claim' WHERE key = $1`, [key]);
  const saveGooten = (key, x) => pool.query(`UPDATE shop_settings SET value = value || jsonb_build_object('gooten', $2::jsonb), updated_at = NOW() WHERE key = $1`, [key, JSON.stringify(x)]);
  /* The prices Gooten sizes sell at now. */
  const approvals = async () => {
    const { rows } = await pool.query('SELECT product_id, sku, approved_price FROM gooten_prices WHERE approved_price IS NOT NULL');
    return new Map(rows.map((r) => [`${r.product_id}:${r.sku}`, Number(r.approved_price)]));
  };

  /** Send once: the claim is set first, so two servers cannot both send. It is
   *  taken back if the email fails, and runs out after 30 minutes, so a server
   *  stopped between the two does not lose the email: the next hour sends it. */
  async function sendOnce(key, mark, mail) {
    const claim = mark + '_claim';
    const { rowCount } = await pool.query(
      `UPDATE shop_settings SET value = value || jsonb_build_object($2::text, NOW()::text) WHERE key = $1 AND value->>($3::text) IS NULL
          AND (value->>($2::text) IS NULL OR (value->>($2::text))::timestamptz < NOW() - INTERVAL '30 minutes')`, [key, claim, mark]);
    if (!rowCount) return false;
    try { await sendEmail({ to: NOTIFY_EMAIL, promo: false, subject: mail.subject, html: mail.html }); }
    catch (e) {
      await pool.query('UPDATE shop_settings SET value = value - $2::text WHERE key = $1', [key, claim])
        .catch((e2) => console.error('cost review: claim not taken back:', e2.message));
      throw e;
    }
    await pool.query('UPDATE shop_settings SET value = value || jsonb_build_object($2::text, NOW()::text) WHERE key = $1', [key, mark]);
    return true;
  }

  function reportMail(rec, list, hand) {
    const q = quarterInfo(rec.quarter);
    const n = list.filter((f) => f.level !== 'look').length;
    const left = suppliersFor(rec).filter((s) => !hand[s.key]);
    const button = `<p style="margin-top:16px"><a href="${esc(publicBase + PAGE)}" style="background:#1848B8;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block">Open the cost check</a></p>`;
    return {
      subject: n ? `Cost check, ${q.label}: ${n} price${n === 1 ? '' : 's'} to decide on` : `Cost check, ${q.label}: no price needs changing so far`,
      html: `<p>${garmentLine(rec)}</p><p>${gootenLine(rec)}</p>
        ${list.length ? `<ul>${list.slice(0, 12).map((f) => `<li>${esc(f.text)}</li>`).join('')}</ul>${list.length > 12 ? `<p>And ${list.length - 12} more on the page.</p>` : ''}` : ''}
        ${rec.first ? `<p>This is the first check, so it is the starting point. The costs read by hand are from the last few weeks, so they can wait for ${q.next}.</p>`
          : left.length ? `<p><b>Still to look up by hand:</b> ${esc(left.map((s) => s.name).join('; '))}. The page lists which costs to check.</p>` : ''}
        ${button}
        <p style="color:#6b7280;font-size:12px">No price was changed. The next check is ${q.next}.</p>`,
    };
  }

  function garmentLine(rec) {
    const g = rec.garments;
    if (!g.compared) return `<b>S&amp;S garments:</b> ${g.count} costs recorded to compare with next quarter. Their prices already follow S&amp;S every night.`;
    const av = g.average == null ? '' : Math.abs(g.average) < 0.001 ? ' On average they did not move.' : ` On average they went ${g.average > 0 ? 'up' : 'down'} ${pct(g.average)}.`;
    return `<b>S&amp;S garments:</b> of ${g.compared} compared, ${g.up} cost more than last quarter and ${g.down} cost less.${av} Their prices already follow S&amp;S every night.`;
  }
  function gootenLine(rec) {
    const x = rec.gooten;
    if (x.note) return `<b>Gooten:</b> ${esc(x.note)}`;
    const total = x.rows.length + x.failed.length + x.todo.length;
    if (!total) return '<b>Gooten:</b> no size has an approved price yet, so there was nothing to check.';
    return `<b>Gooten:</b> ${x.rows.length} of ${total} approved size${total === 1 ? '' : 's'} priced again today.${x.todo.length ? ` ${x.todo.length} still to go.` : ''}${
      x.failed.length ? ` ${x.failed.length} could not be checked.` : ''}`;
  }

  /** The hourly step. The first run of a quarter reads the garments and lists
   *  the Gooten sizes; each run prices some of them; then one email goes out. */
  async function run(now = new Date()) {
    if (!on(env)) return '';
    const q = quarterOf(now), key = SETTING + q.id;
    let rec = await load(key);
    if (!rec) {
      const { rows: [last] } = await pool.query(
        `SELECT value FROM shop_settings WHERE key LIKE 'cost-review:____-Q_' AND key < $1 ORDER BY key DESC LIMIT 1`, [key]);
      /* A designer that does not answer throws here: nothing is stored and the
         next hour starts over, with the failure in the error digest. */
      const garments = readGarments(await catalog(GARMENT_SQL), last ? last.value.garments.costs : null);
      if (!garments.count) throw new Error('the designer listed no S&S garments, so the check was not started');
      const gooten = { todo: [], rows: [], failed: [], note: '' };
      if (!gootenReady()) gooten.note = 'not checked, because Gooten is not set up on the server.';
      else {
        const { rows } = await pool.query(
          `SELECT product_id, sku, product_name, label FROM gooten_prices WHERE approved_price IS NOT NULL AND missing_since IS NULL ORDER BY product_id, sku`);
        gooten.todo = rows.map((r) => ({ product_id: Number(r.product_id), sku: r.sku, name: r.product_name, label: r.label }));
      }
      rec = { quarter: q.id, started: now.toISOString(), first: !last, garments, gooten };
      const { rowCount } = await pool.query(
        `INSERT INTO shop_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING`, [key, JSON.stringify(rec)]);
      if (!rowCount) return '';        // another copy of the server started it
    }
    if (rec.gooten.todo.length) {
      if (!(await claimPricing(key))) return `${q.id}: another copy of the server is pricing the Gooten sizes`;
      try {
        rec = (await load(key)) || rec;   // the list as the last copy left it
        if (rec.gooten.todo.length) {
          await priceSlice(rec.gooten);
          await saveGooten(key, rec.gooten);
        }
      } finally {
        await releasePricing(key).catch((e) => console.error('cost review: pricing claim not taken back:', e.message));
      }
      if (rec.gooten.todo.length) return `${q.id}: ${rec.gooten.todo.length} Gooten sizes left`;
    }
    const hand = await load(key + ':hand') || {};
    if (!rec.mailed) {
      const sent = await sendOnce(key, 'mailed', reportMail(rec, findings(rec, { approved: await approvals(), hand }), hand));
      return sent ? `${q.id}: report sent` : '';
    }
    const left = suppliersFor(rec).filter((s) => !hand[s.key]);
    if (!rec.first && !rec.nudged && left.length && now - new Date(rec.started) >= NUDGE_DAYS * 86400000) {
      const sent = await sendOnce(key, 'nudged', {
        subject: `Cost check, ${q.label}: ${left.length} supplier${left.length === 1 ? '' : 's'} still to look up`,
        html: `<p>These have no automatic check, so a higher cost would go unnoticed until someone looks:</p>
          <ul>${left.map((s) => `<li>${esc(s.name)}</li>`).join('')}</ul>
          <p><a href="${esc(publicBase + PAGE)}">Open the cost check</a>. If nothing changed, one button says so.</p>
          <p style="color:#6b7280;font-size:12px">This is the only reminder this quarter.</p>`,
      });
      return sent ? `${q.id}: reminder sent` : '';
    }
    return '';
  }

  /** Price up to SLICE of the waiting sizes. One that fails goes to the back of
   *  the line, and is listed as not checked after TRIES. */
  async function priceSlice(x) {
    const t0 = Date.now(), client = api();
    for (let i = 0; i < SLICE && x.todo.length && Date.now() - t0 < SLICE_MS; i++) {
      const { tries = 0, ...it } = x.todo.shift();
      try {
        const c = await quote(client, it.sku);
        x.rows.push({ ...it, item: c.item, ship: c.std });
      } catch (e) {
        if (tries + 1 < TRIES) x.todo.push({ ...it, tries: tries + 1 });
        else x.failed.push({ ...it, why: String(e.message || 'no answer').slice(0, 200) });
      }
    }
  }

  /* ── The page ── */

  const NAMES = { loss: ['Losing money', 'background:#fee2e2;color:#991b1b'], raise: ['Raise', 'background:#fef3c7;color:#78350f'],
    look: ['Compare', 'background:#e0e7ff;color:#3730a3'], lower: ['Could lower', 'background:#dcfce7;color:#166534'] };
  const tag = (level) => `<span style="display:inline-block;border-radius:6px;padding:2px 8px;font-size:12px;font-weight:600;white-space:nowrap;${NAMES[level][1]}">${NAMES[level][0]}</span>`;
  const day = (iso) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' });
  const table = (head, rows) => `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr>${
    head.map((h, i) => `<th style="text-align:${i ? 'right' : 'left'};padding:6px 8px 6px 0;border-bottom:1px solid #e5e7eb">${h}</th>`).join('')}</tr></thead><tbody>${
    rows.map((r) => `<tr>${r.map((c, i) => `<td style="text-align:${i ? 'right' : 'left'};padding:6px 8px 6px 0;border-bottom:1px solid #f3f4f6;font-variant-numeric:tabular-nums">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

  function supplierCard(s, entry, quarter, open) {
    const read = entry ? `Checked ${day(entry.at)}${entry.same ? ': nothing changed' : ''}` : `Our figures are from ${s.readOn ? day(s.readOn + 'T12:00:00Z') : esc(s.readText)}`;
    const val = (it) => (entry && entry.costs && Object.prototype.hasOwnProperty.call(entry.costs, it.key) ? String(entry.costs[it.key]) : '');
    const rows = s.items.map((it) => {
      const m = val(it) ? moved(it.have, Number(val(it))) : null;
      const note = m && m.dir !== 'same' ? `<span class="muted" style="font-size:12px"> ${m.dir} ${pct(m.pct)}</span>` : '';
      return [it.href ? `<a href="${esc(it.href)}" target="_blank" rel="noopener">${esc(it.label)}</a>` : esc(it.label), usd(it.have),
        `${open ? `<input name="c_${esc(it.key)}" value="${esc(val(it))}" inputmode="decimal" maxlength="12" style="width:96px;text-align:right" aria-label="Today’s cost: ${esc(it.label)}">` : esc(val(it) || 'not checked')}${note}`];
    });
    const inner = `<p class="muted" style="margin:4px 0 10px">${esc(s.how)}${s.href ? ` <a href="${esc(s.href)}" target="_blank" rel="noopener">Open their site</a>` : ''}</p>
      ${table(['What we buy', 'We have', 'Today'], rows)}`;
    return `<div class="card" id="${esc(s.key)}"><h2 class="card-title">${esc(s.name)}</h2><div class="muted" style="font-size:13px">${read}</div>
      ${open ? `<form method="post" action="${PAGE}"><input type="hidden" name="quarter" value="${esc(quarter)}"><input type="hidden" name="supplier" value="${esc(s.key)}">${inner}
        <div class="row" style="gap:8px;margin-top:12px"><button class="btn" name="action" value="save">Save these costs</button>
        <button class="btn btn-ghost" name="action" value="same">Nothing changed</button></div></form>` : inner}</div>`;
  }

  function marketCard(entry, last, quarter, open) {
    const now = entry ? entry.rows : ((last && last.rows) || MARKET_START.map((item) => ({ item }))).map((r) => ({ item: r.item, who: r.who || '', ours: null, theirs: null }));
    const box = (n, i, v, w, label, extra = '') => `<input name="m_${n}_${i}" value="${esc(v == null ? '' : String(v))}" maxlength="80" style="width:${w}" aria-label="${label}, line ${i + 1}"${extra}>`;
    const money = ' inputmode="decimal"';
    const rows = open
      ? Array.from({ length: MARKET_ROWS }, (_, i) => now[i] || {}).map((r, i) => [box('item', i, r.item, '100%', 'Item'), box('ours', i, r.ours, '90px', 'Our price', money), box('theirs', i, r.theirs, '90px', 'Their price', money), box('who', i, r.who, '150px', 'Which shop')])
      : now.map((r) => [esc(r.item), r.ours ? usd(r.ours) : '', r.theirs ? usd(r.theirs) : '', esc(r.who || '')]);
    const inner = `<p class="muted" style="margin:4px 0 10px">The same item at another shop, with setup and shipping counted in both prices.</p>${table(['Item', 'Our price', 'Their price', 'Which shop'], rows)}`;
    return `<div class="card" id="market"><h2 class="card-title">What other shops charge</h2><div class="muted" style="font-size:13px">${entry ? `Checked ${day(entry.at)}` : 'Not checked this quarter'}</div>
      ${open ? `<form method="post" action="${PAGE}"><input type="hidden" name="quarter" value="${esc(quarter)}"><input type="hidden" name="supplier" value="market">${inner}
        <div class="row" style="margin-top:12px"><button class="btn" name="action" value="save">Save the comparison</button></div></form>` : inner}</div>`;
  }

  const rule = () => `<details class="card"><summary><b>The rule</b></summary><ul style="margin:10px 0 0;padding-left:18px">
    <li>Every cost is checked again on January 1, April 1, July 1 and October 1.</li>
    <li>A cost within ${pct(MOVE)} of ours counts as the same, and the price stays.</li>
    <li>If a cost went up more, the price goes up enough to keep the same markup.</li>
    <li>If we would lose money on a sale after the card fee, that price is fixed first.</li>
    <li>If a cost went down, we can lower the price to compete or keep the difference.</li>
    <li>If we are more than 10% above another shop for the same thing, we look at it.</li>
    <li>Only the owner changes a price. This page never does.</li></ul></details>`;

  app.get('/admin/cost-review', requireAdmin, async (req, res) => {
    try {
      const current = quarterOf(), asked = quarterInfo(typeof req.query.q === 'string' ? req.query.q : '') || current;
      const { rows: past } = await pool.query(`SELECT key FROM shop_settings WHERE key LIKE 'cost-review:____-Q_' ORDER BY key DESC LIMIT 12`);
      const rec = await load(SETTING + asked.id);
      const said = `${typeof req.query.ok === 'string' ? `<div class="ok">${esc(req.query.ok.slice(0, 200))}</div>` : ''}${typeof req.query.err === 'string' ? `<div class="warn">${esc(req.query.err.slice(0, 200))}</div>` : ''}`;
      const head = pageHeader('Cost check', `${esc(asked.label)}. The next one is ${asked.id === current.id ? current.next : `for ${esc(current.label)}`}.`);
      const tabs = past.length > 1 ? `<p>${past.map((r) => r.key.slice(SETTING.length)).map((id) => (id === asked.id ? `<b>${esc(id)}</b>` : `<a href="${PAGE}?q=${esc(id)}">${esc(id)}</a>`)).join(' &middot; ')}</p>` : '';
      res.set('Cache-Control', 'no-store');
      if (!rec) return res.send(adminPage('Cost check', `${head}${said}${tabs}<div class="card">${on(env) ? 'This quarter’s check has not started yet. It starts by itself within the hour.' : 'The cost check is switched off (JT_COST_REVIEW on the server).'}</div>${rule()}`, 'costs'));
      const hand = await load(SETTING + asked.id + ':hand') || {};
      const open = asked.id === current.id;
      const approved = await approvals();
      /* A garment whose price was fixed since the check drops off at once. If
         the designer does not answer, the day of the check is shown and said. */
      let old = '';
      if (open) {
        try {
          const fresh = readGarments(await catalog(GARMENT_SQL), null);
          if (!fresh.count) throw new Error('the designer listed no garments');
          rec.garments.under = fresh.under; rec.garments.stale = fresh.stale;
        } catch (e) { console.error('cost review: garments not read again:', e.message); old = `<p class="muted">The designer did not answer, so garments are as of ${day(rec.started)}.</p>`; }
      }
      const list = findings(rec, { approved, hand });
      let last = null;
      if (open && !hand.market) {
        const { rows } = await pool.query(`SELECT value->'market' AS market FROM shop_settings WHERE key LIKE 'cost-review:____-Q_:hand' AND key < $1 AND value ? 'market' ORDER BY key DESC LIMIT 1`, [SETTING + asked.id]);
        last = rows[0] ? rows[0].market : null;
      }
      const g = rec.garments, x = rec.gooten;
      const suppliers = suppliersFor(rec), done = suppliers.filter((s) => hand[s.key]).length;
      const body = `${head}${said}${tabs}
        <div class="card"><h2 class="card-title">${list.length ? `${list.length} to decide on` : 'Nothing to decide on'}</h2>
          ${list.length ? `<ul style="list-style:none;padding:0;margin:0">${list.map((f) => `<li style="padding:8px 0;border-bottom:1px solid #f3f4f6">${tag(f.level)} ${esc(f.text)}</li>`).join('')}</ul>` : '<p>Every cost checked so far still fits its price.</p>'}
          <p class="muted" style="margin-bottom:0">${done} of ${suppliers.length} suppliers without an automatic check are looked up this quarter. No price changes until you change it.</p>
          ${open ? '' : `<p class="muted" style="margin:6px 0 0">An earlier quarter: this list is worked out from today’s prices and cost tables, so it can differ from that quarter’s email.</p>`}</div>
        <div class="card"><h2 class="card-title">S&amp;S garments</h2><p>${garmentLine(rec)}</p>${old}
          ${g.movers.length ? table(['Biggest moves', 'Was', 'Now', 'Sells at'], g.movers.map((m) => [esc(m.name), usd(m.was), `${usd(m.now)} <span class="muted" style="font-size:12px">${m.dir} ${pct(m.pct)}</span>`, usd(m.price)])) : ''}
          ${g.stale.length ? `<p class="warn" style="margin-top:12px">S&amp;S has given no price for ${STALE_DAYS} days or more, so these costs may be old: ${esc(g.stale.map((p) => p.name).join('; '))}.</p>` : ''}</div>
        <div class="card"><h2 class="card-title">Gooten</h2><p>${gootenLine(rec)}</p>
          ${x.rows.length ? table(['Size', 'Item', 'Shipping', 'Sells at', 'We keep', 'By our rule'], x.rows.map((r) => {
            const v = gootenVerdict(r, approved.get(`${r.product_id}:${r.sku}`));
            return [`<a href="/admin/gooten?product=${Number(r.product_id)}">${esc(r.name)}</a>${r.label ? `, ${esc(r.label)}` : ''}`, usd(r.item), usd(r.ship), v ? usd(v.approved) : 'not approved', v ? usd(v.keep) : '', v ? usd(v.need) : ''];
          })) : ''}
          ${x.failed.length ? `<p class="warn" style="margin-top:12px">Not checked: ${esc(x.failed.map((r) => `${r.name}${r.label ? `, ${r.label}` : ''} (${r.why})`).join('; '))}</p>` : ''}</div>
        ${suppliers.map((s) => supplierCard(s, hand[s.key], asked.id, open)).join('')}
        ${marketCard(hand.market, last, asked.id, open)}${rule()}`;
      res.send(adminPage('Cost check', body, 'costs'));
    } catch (e) {
      console.error('cost review page:', e.message);
      res.status(503).send(adminPage('Cost check', `<div class="card"><p>The cost check could not be loaded. Nothing was changed.</p><a href="${PAGE}">Try again</a></div>`, 'costs'));
    }
  });

  app.post('/admin/cost-review', requireAdmin, async (req, res) => {
    const b = req.body || {};
    try {
      const q = quarterOf();
      if (b.quarter !== q.id) return back(res, PAGE, 'err', 'A new quarter has started. Check the costs on this page instead.');
      const rec = await load(SETTING + q.id);
      if (!rec) return back(res, PAGE, 'err', 'This quarter’s check has not started yet. Nothing was saved.');
      const s = b.supplier === 'market' ? { key: 'market', name: 'Other shops' } : suppliersFor(rec).find((x) => x.key === b.supplier);
      if (!s) return back(res, PAGE, 'err', 'That supplier is not on the list. Nothing was saved.');
      const { entry, error } = s.key === 'market' ? readMarketForm(b) : readHandForm(b, s);
      if (error) return back(res, `${PAGE}#${s.key}`, 'err', error);
      /* Merged by supplier in the database, so two saves at once both stay. */
      await pool.query(
        `INSERT INTO shop_settings (key, value) VALUES ($1, jsonb_build_object($2::text, $3::jsonb))
         ON CONFLICT (key) DO UPDATE SET value = shop_settings.value || excluded.value, updated_at = NOW()`,
        [`${SETTING}${q.id}:hand`, s.key, JSON.stringify(entry)]);
      return back(res, `${PAGE}#${s.key}`, 'ok', `${s.name}: saved.`);
    } catch (e) {
      console.error('cost review save:', e.message);
      return back(res, PAGE, 'err', 'The costs could not be saved. Nothing was changed; try again.');
    }
  });

  return { run };
}

module.exports = { registerCostReview, quarterOf, quarterInfo, kept, moved, handSuppliers, otherSupplier, readGarments, gootenVerdict,
  handMoves, findings, readHandForm, readMarketForm, on, SETTING, PAGE, MOVE, SLICE, TRIES, GARMENT_SQL };
