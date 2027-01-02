'use strict';

/* What S&S has of the colors and sizes a product SELLS (owner, 2027-01-01:
 * "make sure only garments that are in stock are on the website").
 *
 * The sync used to count a style's every color. The Atlantis FRASER cap sat
 * live with none of its one color because S&S had 71 in Pink, which the shop
 * does not sell.
 *
 * A color with nothing in any size we sell, and a size with nothing in any
 * color, leave the product and come back by themselves. They wait on the field
 * itself (`jt_soldout`, each with the place it had, `jt_at`), so every page that
 * reads the choices stops offering them without knowing about stock. A size
 * that is out in one color only is named on that color (`jt_out`): the designer
 * closes its box.
 *
 * S&S leaves a sold-out color or size out of its answer as often as it lists it
 * at 0, so "not listed" counts as none, but only inside an answer that is whole
 * (stockTotal). An unreadable answer changes nothing.
 */

/** A missing inventory field is unknown, never a zero. Prices play no part. */
function stockTotal(rows){
 if(!Array.isArray(rows)||!rows.length)return null;
 let total=0;
 for(const row of rows){
  if(!row||typeof row.colorName!=='string'||typeof row.sizeName!=='string'||!Array.isArray(row.warehouses)||!row.warehouses.length)return null;
  for(const w of row.warehouses){if(!w||!['number','string'].includes(typeof w.qty)||String(w.qty).trim()===''||!Number.isSafeInteger(Number(w.qty))||Number(w.qty)<0)return null;total+=Number(w.qty);}
 }
 return total;
}

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();   // as the designer's jt_stock_qty

const label = (o) => o.title || o.value;
const isDefault = (o) => o.default === '1' || o.default === true;

/** A field's values, and how they were stored. */
function field(attrs, type) {
  const key = Object.keys(attrs || {}).find((k) => attrs[k] && attrs[k].type === type);
  if (!key) return null;
  let v = attrs[key].values;
  const asString = typeof v === 'string';
  if (asString) { try { v = JSON.parse(v); } catch { v = null; } }
  return { key, asString, values: v && typeof v === 'object' ? v : null };
}

/** The full list: what shows now, with what was hidden back in its place. A
 *  hidden default (`jt_default`) is the default again only while the color
 *  standing in for it (`jt_standin`) still is: a default a person has chosen
 *  since is theirs. */
function merge(shown, hidden) {
  const out = shown.map((o) => ({ ...o }));
  for (const h of [...hidden].sort((a, b) => a.jt_at - b.jt_at)) {
    const { jt_at: at, jt_default: was, ...o } = h;
    if (out.some((x) => norm(label(x)) === norm(label(o)))) continue;    // a person put it back by hand
    const sub = was === undefined ? null : out.find((x) => x.jt_standin !== undefined && isDefault(x));
    if (sub) { sub.default = sub.jt_standin; delete sub.jt_standin; o.default = was; }
    out.splice(Math.min(Number(at) || 0, out.length), 0, o);
  }
  return out;
}

const hiddenOf = (v) => (Array.isArray(v && v.jt_soldout) ? v.jt_soldout.filter((o) => o && label(o)) : []);

const parsed = (v) => { if (typeof v !== 'string') return v || {}; try { return JSON.parse(v) || {}; } catch { return {}; } };
/** What a field's values hide, and all it sells (shown and hidden), for the
 *  tools that compare a product's own lists with S&S's. */
const hiddenList = (values) => hiddenOf(parsed(values));
const fullList = (values, list) => { const v = parsed(values); return merge(Array.isArray(v[list]) ? v[list] : [], hiddenOf(v)); };

/** Split a full list; hidden ones keep their place. */
function split(full, has) {
  const shown = [], hidden = [];
  full.forEach((o, i) => (has(o) ? shown.push(o) : hidden.push({ ...o, jt_at: i })));
  return { shown, hidden };
}

/**
 * The product's fields as S&S can fill them today.
 *   null            S&S's answer or the product's own lists cannot be read
 *   { total: 0 }    nothing it sells is in stock: the product itself goes
 *   { total, attrs, changed, hid, back }   attrs is a new object
 * `price(values)` re-prices the size list, so a size that comes back carries
 * today's extra charge and not the one it left with.
 */
function ownStock(attrs, rows, price = (v) => v) {
  if (stockTotal(rows) === null) return null;
  const col = field(attrs, 'product_color'), siz = field(attrs, 'quantity');
  if ((col && !col.values) || (siz && !siz.values)) return null;
  const colors = col && Array.isArray(col.values.options) ? merge(col.values.options, hiddenOf(col.values)) : [];
  const sizes = siz && Array.isArray(siz.values.multiple_options) ? merge(siz.values.multiple_options, hiddenOf(siz.values)) : [];

  const grid = new Map();
  for (const r of rows) {
    const k = norm(r.colorName) + '\n' + norm(r.sizeName), c = norm(r.colorName) + '\n';
    const q = r.warehouses.reduce((n, w) => n + Number(w.qty), 0);
    grid.set(k, (grid.get(k) || 0) + q);
    grid.set(c, (grid.get(c) || 0) + q);                               // the color in every size
  }
  const all = [...new Set(rows.map((r) => norm(r.colorName)))];
  /* A product with no color list, or no size list, is counted over all of them. */
  const names = colors.length ? colors.map((o) => norm(o.title)) : all;
  /* A size edited in the Studio has a slug for its value ("one-size"), so S&S's
     name for it is the title; older rows have only the value. */
  const at = (c, z) => (z ? [z.title, z.value].map((n) => (n ? grid.get(c + '\n' + norm(n)) || 0 : 0)).reduce((a, b) => Math.max(a, b)) : grid.get(c + '\n') || 0);
  const ofColor = (c) => (sizes.length ? sizes.reduce((n, z) => n + at(c, z), 0) : at(c));
  const total = names.reduce((n, c) => n + ofColor(c), 0);
  if (!total) return { total: 0 };

  const c = split(colors, (o) => ofColor(norm(o.title)) > 0);
  const z = split(sizes, (o) => names.some((n) => at(n, o) > 0));
  for (const o of c.shown) {
    const out = z.shown.filter((s) => !at(norm(o.title), s)).map((s) => s.value || s.title);
    if (out.length) o.jt_out = out; else delete o.jt_out;
  }
  /* The default is hidden: White, then Black, then the first left, as when a
     discontinued color goes (ssa-sync). Undone by merge() when it returns. */
  const lost = c.hidden.find(isDefault);
  if (lost && c.shown.length) {
    const i = ['White', 'Black'].map((t) => c.shown.findIndex((o) => o.title === t)).find((x) => x > -1) ?? 0;
    c.shown[i].jt_standin = c.shown[i].default ?? ''; c.shown[i].default = '1';
    lost.jt_default = lost.default; lost.default = '';
  }

  const next = { ...attrs };
  const write = (f, list, r, fix = (v) => v) => {
    if (!f || !Array.isArray(f.values[list])) return;
    const v = fix({ ...f.values, [list]: r.shown });
    if (r.hidden.length) v.jt_soldout = r.hidden; else delete v.jt_soldout;
    /* The Studio writes the same list with other escapes: not a change. */
    if (JSON.stringify(v) === JSON.stringify(f.values)) return;
    next[f.key] = { ...attrs[f.key], values: f.asString ? JSON.stringify(v) : v };
  };
  write(col, 'options', c);
  /* Re-priced only when a size came back. */
  const wasOut = siz ? hiddenOf(siz.values).map((o) => norm(label(o))) : [];
  write(siz, 'multiple_options', z, (v) => (z.shown.some((o) => wasOut.includes(norm(label(o)))) ? price(v) : v));

  const t = (l) => l.map(label);
  const was = { c: col ? hiddenOf(col.values) : [], z: siz ? hiddenOf(siz.values) : [] };
  const less = (a, b) => a.filter((x) => !b.some((y) => norm(x) === norm(y)));
  return {
    total, attrs: next, changed: Boolean(attrs) && JSON.stringify(next) !== JSON.stringify(attrs), colors: colors.length,
    hid: { colors: less(t(c.hidden), t(was.c)), sizes: less(t(z.hidden), t(was.z)) },
    back: { colors: less(t(was.c), t(c.hidden)), sizes: less(t(was.z), t(z.hidden)) },
    hidden: { colors: t(c.hidden), sizes: t(z.hidden) },
  };
}

module.exports = { stockTotal, ownStock, hiddenList, fullList };
