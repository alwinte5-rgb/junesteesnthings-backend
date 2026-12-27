'use strict';

/* GOOTEN PRODUCTS ON SALE (owner, 2026-12-15: "I want all the products that I
 * chose to be on and in the designer and active and ready to go"; 2026-12-26:
 * new shelves Wall Art, Gifts & Accessories and Pets, stickers on their own).
 *
 * "Add every chosen product" puts each one in the designer switched off, and
 * a size sells once its price is approved. This switches on every chosen
 * product that has at least one size on sale (gooten-prices.js saleTable, the
 * very table the designer sells from) and files it on its shelf
 * (tools/data/gooten-chosen.js). A Gooten shelf (category-tree.js, gooten:
 * true) is made the first time a product goes on it, so no shelf is ever
 * empty. A product with no size on sale stays off and is named.
 *
 * Nothing is switched off here: the designer admin does that, and a product
 * this switched on before that is off now was switched off there on purpose,
 * so it is left off and named (`wasOn`, kept by the caller). A shelf switched
 * off in the designer admin is not filled either. A product whose prices are
 * withdrawn later shows "Call for a quote" on its sizes (designer #335) and
 * cannot be bought. */

const { sq } = require('./db');
const TREE = require('../data/category-tree');

const GROUPS = new Map(TREE.map((g) => [g.slug, g]));
const LOCK = 'jt-gooten-shelves';

/** What to change, from what the designer holds:
 *   products  [{ id, gid, active }], its supplier='gooten' rows
 *   cats      Map slug -> category id (type 'products')
 *   off       Set of slugs of shelves switched off in the designer admin
 *   refs      Set of 'categoryId:productId' already filed
 *   chosen    [{ id, name, shelf }], the owner's list
 *   sellable  Set of Gooten ids (strings) with a size on sale
 *   wasOn     Set of designer ids (strings) this switched on before
 *   checked   Map Gooten id (string) -> 'approved' | 'rejected', the product
 *             check (gooten-checks.js); only an approved one goes on sale.
 *             Left out (tests of the shelving alone), nothing is held back.
 *   pages     Set of Gooten ids (strings) whose product page is finished
 *             (designer jt-gooten-pages-ready.php; owner, 2026-12-27: "they
 *             cannot be turned on until they are complete"). Left out, as above.
 *  -> { create: [tree group], file: [{ slug, item }], on: [designer id],
 *       ready: [names put on sale or already on], skipped: [{ name, why }] } */
const NOT_CHECKED = 'not approved in the product check yet';
const SENT_BACK = 'sent back in the product check';
const NO_PAGE = 'its product page is not finished';

function plan({ products, cats, off = new Set(), refs, chosen, sellable, wasOn = new Set(), checked = null, pages = null }) {
  const byGid = new Map();
  for (const p of products) {
    const k = String(p.gid);
    byGid.set(k, byGid.has(k) ? null : p);   // two rows for one Gooten id: neither is touched
  }
  const out = { create: [], file: [], on: [], ready: [], skipped: [] };
  const making = new Set();
  for (const c of chosen) {
    const p = byGid.get(String(c.id));
    if (p === undefined) { out.skipped.push({ name: c.name, why: 'not in the designer yet' }); continue; }
    if (p === null) { out.skipped.push({ name: c.name, why: 'more than one designer product has its Gooten id' }); continue; }
    if (!sellable.has(String(c.id))) { out.skipped.push({ name: c.name, why: 'no size has an approved price yet' }); continue; }
    if (pages && !pages.has(String(c.id))) { out.skipped.push({ name: c.name, why: NO_PAGE }); continue; }
    if (checked && checked.get(String(c.id)) !== 'approved') {
      out.skipped.push({ name: c.name, why: checked.get(String(c.id)) === 'rejected' ? SENT_BACK : NOT_CHECKED });
      continue;
    }
    if (String(p.active) !== '1' && wasOn.has(String(p.id))) {
      out.skipped.push({ name: c.name, why: 'it was switched off in the designer admin; switch it on there' });
      continue;
    }
    const hidden = c.shelf.filter((s) => off.has(s));
    if (hidden.length) {
      out.skipped.push({ name: c.name, why: `its shelf (${hidden.join(', ')}) is switched off in the designer admin` });
      continue;
    }
    /* Only a Gooten shelf is made here; any other must already exist (the
       categorise run makes the tree), or the product would be half filed. */
    const lost = c.shelf.filter((s) => !cats.has(s) && !(GROUPS.get(s) && GROUPS.get(s).gooten));
    if (!c.shelf.length || lost.length) {
      out.skipped.push({ name: c.name, why: lost.length ? `its shelf (${lost.join(', ')}) is not in the designer` : 'it has no shelf' });
      continue;
    }
    for (const s of c.shelf) {
      if (!cats.has(s) && !making.has(s)) { making.add(s); out.create.push(GROUPS.get(s)); }
      if (!cats.has(s) || !refs.has(`${cats.get(s)}:${p.id}`)) out.file.push({ slug: s, item: Number(p.id) });
    }
    if (String(p.active) !== '1') out.on.push(Number(p.id));
    out.ready.push(c.name);
  }
  return out;
}

const posInt = (n) => Number.isSafeInteger(Number(n)) && Number(n) > 0;

/** The plan as one batch: shelves made, products filed, then switched on, in
 *  one transaction under a named lock (two presses cannot make a shelf twice).
 *  Every write re-checks the row is not there yet, so a re-run changes nothing. */
function planSql({ create, file, on }) {
  for (const g of create) if (!g || !g.gooten || !/^[a-z0-9-]{1,80}$/.test(g.slug)) throw new Error('not a Gooten shelf');
  if (![...file.map((f) => f.item), ...on].every(posInt)) throw new Error('bad designer product id');
  const lines = [
    /* If the lock cannot be had in 20s, JSON_EXTRACT of 'no lock' errors and
       the batch stops before anything is written (gooten-designer.js upsertSql). */
    `DO JSON_EXTRACT(IF(GET_LOCK('${LOCK}', 20) = 1, '1', 'no lock'), '$');`,
    'START TRANSACTION;',
  ];
  for (const g of create) {
    lines.push('INSERT INTO lumise_categories (name, slug, upload, thumbnail_url, parent, type, active, `order`, author, created, updated) ' +
      `SELECT ${sq(g.name)}, ${sq(g.slug)}, '', '', 0, 'products', 1, ${Number(g.order)}, '', NOW(), NOW() FROM DUAL ` +
      `WHERE NOT EXISTS (SELECT 1 FROM (SELECT id FROM lumise_categories WHERE slug=${sq(g.slug)} AND type='products') AS t);`);
  }
  for (const f of file) {
    lines.push('INSERT INTO lumise_categories_reference (category_id, item_id, author, type) ' +
      `SELECT c.id, ${Number(f.item)}, '', 'products' FROM lumise_categories c WHERE c.slug=${sq(f.slug)} AND c.type='products' ` +
      `AND NOT EXISTS (SELECT 1 FROM (SELECT category_id FROM lumise_categories_reference WHERE type='products' AND item_id=${Number(f.item)}) AS r WHERE r.category_id = c.id) ` +
      'ORDER BY c.id LIMIT 1;');
  }
  if (on.length) lines.push(`UPDATE lumise_products SET active=1, updated=NOW() WHERE supplier='gooten' AND id IN (${on.map(Number).join(',')});`);
  lines.push('COMMIT;', `DO RELEASE_LOCK('${LOCK}');`);
  return lines.join('\n');
}

/** What the designer holds now, for plan(). `query(sql, { rows })` runs SQL
 *  on the designer's MySQL (db.js mysqlAsync). */
async function readState(query) {
  const products = (await query("SELECT id, supplier_style_id AS gid, active FROM lumise_products WHERE supplier='gooten' ORDER BY id;", { rows: true }))
    .filter((p) => posInt(p.id) && /^\d{1,9}$/.test(String(p.gid)));
  const cats = new Map(), off = new Set();
  for (const c of await query("SELECT id, slug, active FROM lumise_categories WHERE type='products' ORDER BY id;", { rows: true })) {
    if (cats.has(c.slug)) continue;
    cats.set(c.slug, String(c.id));   // the oldest, as the SQL's ORDER BY c.id LIMIT 1 picks
    if (String(c.active) !== '1') off.add(c.slug);
  }
  const ids = products.map((p) => Number(p.id));
  const refs = new Set(ids.length ? (await query(
    `SELECT category_id, item_id FROM lumise_categories_reference WHERE type='products' AND item_id IN (${ids.join(',')});`, { rows: true }))
    .map((r) => `${r.category_id}:${r.item_id}`) : []);
  return { products, cats, off, refs };
}

/** Switches on and shelves every chosen product with a size on sale, then
 *  reads the designer again to prove it: { ready, skipped, switchedOn, filed,
 *  made, unproven, nowOn } where unproven names what the read-back did not
 *  find and nowOn every designer id on sale now (the caller keeps it as the
 *  next run's wasOn). */
async function putOnSale(query, chosen, sellable, wasOn = new Set(), checked, pages) {
  /* Never without the product check: a caller that forgot it would put every
     priced product on sale untried. */
  if (!(checked instanceof Map)) throw new Error('putOnSale needs the product check');
  if (!(pages instanceof Set)) throw new Error('putOnSale needs the finished product pages');
  const todo = plan({ ...await readState(query), chosen, sellable, wasOn, checked, pages });
  if (todo.create.length || todo.file.length || todo.on.length) await query(planSql(todo));
  const state = await readState(query);
  const after = plan({ ...state, chosen, sellable, wasOn, checked, pages });
  const unproven = [...new Set([...after.on, ...after.file.map((f) => f.item)])];
  const nowOn = state.products.filter((p) => String(p.active) === '1').map((p) => String(p.id));
  return { ready: todo.ready, skipped: todo.skipped, switchedOn: todo.on.length, filed: todo.file.length,
    made: todo.create.map((g) => g.name), unproven, nowOn };
}

/** The finished pages from the designer's answer, as a Set of Gooten ids
 *  (strings); throws when it is not one, so nothing goes on sale on a guess. */
function pagesOf(body) {
  if (!body || !Array.isArray(body.ready)) throw new Error('the designer did not list its finished product pages');
  return new Set(body.ready.slice(0, 1000).map(String).filter((g) => /^\d{1,9}$/.test(g)));
}

module.exports = { plan, planSql, readState, putOnSale, pagesOf, NOT_CHECKED, SENT_BACK, NO_PAGE };
