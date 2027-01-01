'use strict';

/* GOOTEN BLANKS IN THE DESIGNER (owner, 2026-11-26: "I just want the blank
 * templates in the designer for viewing and designing"; 2026-11-28: customers
 * order them themselves at one all-in price; 2026-12-01: they pick the color,
 * and the picture shows it).
 *
 * One Gooten product becomes ONE designer product, tagged supplier='gooten',
 * active=0: off the shop and the quote form, opened by its link. A size the
 * owner approved a price for can be ordered there (the designer reads the
 * price from /api/pricing-rules, gooten-prices.js forSale); any other size is
 * designed on and refused at cart and checkout. Gooten orders still go
 * through the job page's Send to Gooten button.
 *
 * What comes from Gooten (GET producttemplates, checked against a live answer
 * 2026-11-26): per SKU a template whose every print space is a canvas
 * (Design layers, e.g. 3660 x 1200) with the blank picture under the art
 * (BackgroundImageUrl), pictures over it (OverlayImageUrl: a colour rim, and
 * a grey MASK that hides everything outside the print area), and one Image
 * layer with IncludeInPrint = where the art goes.
 *
 * The designer shows ONE picture per side, under the art. So it gets the
 * blank with the colour overlays flattened on (Cloudinary does it on upload),
 * never the mask (it would grey the print area), and the Image layer's box as
 * the print box.
 *
 * SKUs differ by colour (the same canvas, another rim) and by size or shape
 * (another canvas). Each size/shape is a "Size" choice, up to MAX_TEMPLATES,
 * never merged with another even when the canvases match (each has its own
 * price); each colour of it is a "Color" choice with its own picture. Every
 * (size, colour) is a designer variation carrying its Gooten SKU (`sku`) and
 * its size's key (`gooten_size`: pickSkus key = gooten_prices.size_key). */

const crypto = require('crypto');
const { enjson, dejson, sq } = require('./db');
const { SKU_RE, MAX_QTY } = require('./gooten');
const PNG = require('./png-shrink');

const SUPPLIER = 'gooten';
/* Where a product photo a helper made (our logo on the front picture) is kept
   on Cloudinary. An Add never writes over a card picture from there
   (upsertSql), so re-adding a product keeps the photo that replaced it. */
const PHOTO_FOLDER = 'jtees/gooten-photos';
const MAX_TEMPLATES = 12;
const FALLBACKS = 2;
/* Colours offered per size, and templates read in one Add (Cloudflare cuts a
   page off at 100s; each read is a Gooten call and a picture to build). */
const MAX_COLOURS = 24;
const MAX_READS = 48;
/* Time one Add may spend, from its start: reading templates stops starting new
   batches after READ_BUDGET_MS, making pictures after ADD_BUDGET_MS (the first
   batch of pictures always runs), and what that left out is said. */
const READ_BUDGET_MS = 45000;
const ADD_BUDGET_MS = 75000;
const PRODUCT_WIDTH = 500;
/* Option names that only change colour or how it is printed, not the canvas. */
/* A mask is told by its own folder or file name, never the product's folder
   (product-facemasks/ would make every overlay a "mask"). */
const isMask = (u) => { try { const parts = new URL(u).pathname.split('/'); const file = parts.pop() || '';
  return parts.some((d) => /^masks?$/i.test(d)) || /mask|clip/i.test(file); } catch { return true; } };
const COSMETIC = /colou?r|decoration technique|underbase|accent/i;

/** "Name: Value, Name: Value" (gooten.js variantRows) -> [[name, value]]. */
function optionPairs(options) {
  /* Split only where the next "Name: " starts: a value may hold a comma. */
  return String(options || '').split(/, (?=[^,:]{1,40}: )/).map((p) => { const i = p.indexOf(': '); return i > 0 ? [p.slice(0, i), p.slice(i + 2)] : null; }).filter(Boolean);
}

/** One group per canvas-changing option set: [{ key, label, skus, costs }], label
 *  made of only the options that differ between groups. `skus` is that group's
 *  SKUs to try in turn (plain white first, then up to FALLBACKS more): one colour
 *  whose template cannot be read must not lose the whole size. `costs` is every
 *  SKU in the group with Gooten's catalog cost and its cosmetic options (colour,
 *  decoration technique...: [[name, value]]), so a price can cover the dearest
 *  of them and say which option made it dearest (gooten-prices.js dearestSku). */
function pickSkus(rows, max = MAX_TEMPLATES) {
  const groups = new Map();
  for (const r of rows || []) {
    if (!r || !r.sku) continue;
    const shape = optionPairs(r.options).filter(([n]) => !COSMETIC.test(n)).sort(([a], [b]) => a.localeCompare(b));
    const key = JSON.stringify(shape);
    /* Plain white shows the blank best; "White With Black Accents" is not it. */
    const white = optionPairs(r.options).some(([n, v]) => /colou?r/i.test(n) && /^\s*white\s*$/i.test(v));
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, shape, white: [], other: [], costs: [] }));
    (white ? g.white : g.other).push(r.sku);
    g.costs.push({ sku: r.sku, cost: r.cost == null ? null : r.cost, looks: optionPairs(r.options).filter(([n]) => COSMETIC.test(n)) });
  }
  const list = [...groups.values()];
  const names = new Set(list.flatMap((g) => g.shape.map(([n]) => n)));
  const varies = [...names].filter((n) => new Set(list.map((g) => (g.shape.find(([m]) => m === n) || [])[1] || '')).size > 1);
  return {
    total: list.length,
    picked: list.slice(0, max).map((g) => ({
      key: g.key, skus: [...g.white, ...g.other].slice(0, 1 + FALLBACKS), sku: [...g.white, ...g.other][0], costs: g.costs,
      label: (varies.length ? g.shape.filter(([n]) => varies.includes(n)) : g.shape).map(([n, v]) => (varies.length === 1 ? v : `${n}: ${v}`)).join(', ').slice(0, 80) || 'Standard',
    })),
  };
}

/** How many colours of each size one Add reads, given each size's colour
 *  count: one per size in turn until `max` are given out or none are left, so
 *  a size with one colour leaves its share to a size with many. */
function shareReads(counts, max = MAX_READS) {
  const take = counts.map(() => 0);
  let left = max, gave = true;
  while (left > 0 && gave) {
    gave = false;
    for (let i = 0; i < counts.length && left > 0; i++) if (take[i] < counts[i]) { take[i]++; left--; gave = true; }
  }
  return take;
}

/** A Size or Color choice's value, from what it names: `prefix` + 10 hex of
 *  its SHA-256 (the size key, or the colour name). */
const choiceValue = (prefix, text) => `${prefix}${crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 10)}`;

/** A colour's name for the customer: its cosmetic options' values ("Red",
 *  "White, Sublimation"), or "Standard" when it has none. */
const colourName = (looks) => (looks || []).map(([, v]) => String(v).trim()).filter(Boolean).join(', ').slice(0, 60) || 'Standard';

/** The colours of one size (a pickSkus group) a customer can pick: one SKU per
 *  colour name, plain white first, then Gooten's order, only SKUs the shop can
 *  order (gooten.js SKU_RE), up to `max`. { colours: [{ sku, label }], more:
 *  how many the cap left out }. */
function coloursOf(g, max = MAX_COLOURS) {
  const rows = ((g && g.costs) || []).filter((c) => c && SKU_RE.test(String(c.sku)));
  const white = (c) => (c.looks || []).some(([n, v]) => /colou?r/i.test(n) && /^\s*white\s*$/i.test(v));
  const seen = new Set(), out = [];
  for (const c of [...rows.filter(white), ...rows.filter((c) => !white(c))]) {
    const label = colourName(c.looks);
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({ sku: c.sku, label });
  }
  return { colours: out.slice(0, max), more: Math.max(0, out.length - max) };
}

/* FLAT PRINTS (owner, 2026-12-28: "fix the 8 gooten products that failed they
 * dont have a designer image"). Gooten sends no picture at all for a metal
 * print: the print covers the whole sheet, so its blank IS a plain white sheet
 * of the canvas's shape, and one is drawn here. (Posters and acrylic prints
 * are the same, but come from Signs365: owner, 2026-12-28.)
 * Told by the SKU, and only for these: a curtain with no picture is not a
 * white rectangle, and stays left out. */
const FLAT_SKU = /^metalprints?[-_]/i;
const isFlatPrint = (sku) => FLAT_SKU.test(String(sku || ''));
const PLAIN_RE = /^plain:(\d{1,5})x(\d{1,5})$/;
/** A drawn sheet's stand-in for a blank's address: "plain:3075x2475". */
const plainSheet = (canvas, print, layers) => {
  const same = ['x1', 'y1', 'x2', 'y2'].every((k) => canvas.box[k] === print.box[k]);
  const mark = `plain:${canvas.box.x2 - canvas.box.x1}x${canvas.box.y2 - canvas.box.y1}`;
  return same && !layers.some((l) => l.bg || l.overlay) && PLAIN_RE.test(mark) ? mark : '';
};
const PLAIN_LONG = 1600, PLAIN_EDGE = 3;
/** The sheet itself, as a PNG: white with a thin grey edge, so it can be seen
 *  on the shop's white pages. */
async function plainPng(mark) {
  const [, w, h] = PLAIN_RE.exec(mark).map(Number);
  const k = Math.min(1, PLAIN_LONG / Math.max(w, h));
  const width = Math.max(1, Math.round(w * k)), height = Math.max(1, Math.round(h * k));
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (Math.min(x, y, width - 1 - x, height - 1 - y) < PLAIN_EDGE) rgba.fill(208, (y * width + x) * 4, (y * width + x) * 4 + 3);
  }
  return PNG.encode({ width, height, rgba });
}

/** The template's sides that can be designed: [{ name, W, H, bg, overlays: [{ url, box }], print }],
 *  from gooten.js templateOptions(). A side with no blank picture or no print
 *  box is left out, never guessed; a flat print's (`sku`, isFlatPrint) blank
 *  is the plain sheet it is (`bg` "plain:WxH", drawn by the store). */
function sidesOf(options, sku = '') {
  const o = (options || []).find((x) => x.isDefault) || (options || [])[0];
  if (!o) return [];
  /* Every side or none (step 3, 2026-12-08): a Gooten order gives each
     side's art by its place (Images Index 1, 2, ...), and the designer's
     sides are front, back, side3... in Gooten's order. A side left out would
     shift every later side's art onto the wrong one. No pick had one
     (audit of all 174, 2026-12-08). */
  const sides = o.spaces.map((sp) => {
    const byZ = [...sp.layers].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
    const design = byZ.filter((l) => /design/i.test(l.type) && l.box);
    const canvas = design.find((l) => l.bg) || design[0];
    const print = byZ.find((l) => /image/i.test(l.type) && l.print && l.box);
    if (!canvas || !print) return null;
    const bg = canvas.bg || (isFlatPrint(sku) ? plainSheet(canvas, print, byZ) : '');
    if (!bg) return null;
    const W = canvas.box.x2 - canvas.box.x1, H = canvas.box.y2 - canvas.box.y1;
    const rel = (b) => ({ x1: b.x1 - canvas.box.x1, y1: b.y1 - canvas.box.y1, x2: b.x2 - canvas.box.x1, y2: b.y2 - canvas.box.y1 });
    /* Each overlay keeps its own box: it is placed there, scaled, never centred
       at whatever size its file happens to be. A mask (Gooten keeps them in a
       Masks folder; "mask"/"clip" in the name) would grey the print area. */
    const overlays = byZ.filter((l) => l !== canvas && l.overlay && l.box && !isMask(l.overlay) && (l.z ?? 0) > (print.z ?? 0))
      .map((l) => ({ url: l.overlay, box: rel(l.box) }));
    const p = rel(print.box);
    return { name: sp.name || sp.id || 'Front', W, H, bg, overlays, print: p };
  });
  return sides.every(Boolean) ? sides : [];
}

/* The most pixels a print file may have: the designer draws it in the
   customer's browser at checkout, and phones refuse a canvas past 16,777,216
   pixels (app.js download_design). Gooten's own sizes reach 116 million
   (a 60x80 sherpa blanket), so those are drawn smaller, in the same shape,
   and Gooten scales them up. */
const PRINT_MAX_PX = 16000000;
/** The print file's size for a side: Gooten's print box in its own pixels
 *  (its Final size, where it gives one, is the same box), capped. */
function printSize(side) {
  const w = side.print.x2 - side.print.x1, h = side.print.y2 - side.print.y1;
  const r = Math.min(1, Math.sqrt(PRINT_MAX_PX / (w * h)));
  return { width: Math.floor(w * r), height: Math.floor(h * r) };
}

/* PICTURES THAT MATCH (owner, 2026-12-07: "make sure all the products match.
 * The mug colors do not match either"; ruling: leave out what cannot be
 * right). Gooten's templates sometimes give a colour another colour's
 * pictures (Metallic Mugs: gold, pink and silver all get the white mug) or
 * another product's (Fleece Sherpa 50x60: a coral velveteen blanket). Gooten
 * names its picture files by colour, so a colour whose files name only OTHER
 * colours cannot show it; and colours of one size that would get the very
 * same picture cannot all be right. */
const COLOUR_WORDS = new Set(['white', 'black', 'red', 'blue', 'green', 'yellow', 'orange', 'pink', 'purple', 'violet', 'gray', 'brown', 'tan',
  'coral', 'gold', 'silver', 'navy', 'beige', 'cream', 'ivory', 'natural', 'clear', 'maroon', 'teal', 'burgundy', 'charcoal', 'olive',
  'lavender', 'mint', 'turquoise', 'aqua', 'copper', 'bronze', 'rose', 'magenta', 'khaki', 'sand',
  /* Seen in the owner's picks' Gooten colour names, 2026-12-08. */
  'fuchsia', 'tangerine', 'ecru', 'walnut', 'espresso', 'royal',
  'lime', 'scarlet', 'indigo', 'mustard', 'peach', 'lilac', 'mauve', 'plum', 'emerald', 'cobalt', 'sapphire']);
/** The colour words in a name or file name ("CambridgeBlue" -> blue; grey -> gray). */
function colourWords(text) {
  const words = String(text || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/);
  return new Set(words.map((w) => (w === 'grey' ? 'gray' : w)).filter((w) => COLOUR_WORDS.has(w)));
}
/** A picture file's colour words, less any its product folder's name holds:
 *  in ".../product-markacoppertumblerswithstainlesssteelstraw/Background/
 *  MarkaCopperVacuumTumbler20oz_Background.png" copper is the product's name,
 *  not its colour (live 2026-12-08: the white tumbler's files). */
function fileColours(u) {
  let parts;
  try { parts = decodeURIComponent(new URL(u).pathname).split('/'); } catch { return []; }
  const folder = (parts.find((x) => /^product-/i.test(x)) || '').toLowerCase();
  const file = parts.pop() || '';
  const shows = MISNAMED.get(file.toLowerCase());
  if (shows) return [...shows];
  return [...colourWords(file)].filter((w) => !folder.includes(w));
}
/* Gooten files whose name gives a colour the picture does not show, read by
   what they show instead (owner, 2026-12-23: the sherpa is the main blanket).
   Measured 2026-12-26: the Fleece Sherpa 50x60 and 60x80 backgrounds, used by
   both its white and its tan SKUs, are named Velveteen_Coral but are plain
   white (average colour 255,254,254, fully opaque) under the sherpa's own
   overlay. So white is kept, and tan is still left out: its picture is white. */
const MISNAMED = new Map([
  ['velveteen_coral_background_50x60.png', ['white']],
  ['velveteen_coral_background_60x80.png', ['white']],
]);
/** The colour words the pictures a side is built from (blank + kept overlays) name. */
const pictureColours = (sides) => new Set((sides || []).flatMap((s) => [s.bg, ...(s.overlays || []).map((o) => o.url)])
  .flatMap(fileColours));
/** Why `sides` cannot show the colour `label` names, or null: its picture
 *  files name colours, and none of the label's. A label or files naming no
 *  colour decide nothing. */
function wrongColour(label, sides) {
  const want = colourWords(label), shown = pictureColours(sides);
  if (!want.size || !shown.size || [...want].some((w) => shown.has(w))) return null;
  return `Gooten’s picture for it is the ${[...shown].join('/')} one, so it would not show ${label}`;
}
/** For one size's readable colours [{ label, sides }]: why each is left out,
 *  or null to keep it. A wrong-colour picture is left out; then colours that
 *  would get the same picture as an earlier one (white first, coloursOf's
 *  order) with other colour words are left out too: the designer swaps in
 *  each colour's own pictures and never tints them, so one picture cannot
 *  show two colours. Choices differing only in something else (decoration
 *  technique) share a picture rightly and are kept, and so is a label naming
 *  no colour ("Dye Sublimation", "Walnut"): it decides nothing. */
function pictureMismatches(entries) {
  const why = entries.map((e) => wrongColour(e.label, e.sides));
  const first = new Map();
  entries.forEach((e, i) => {
    if (why[i]) return;
    const k = sideKey(e.sides);
    if (!first.has(k)) { first.set(k, i); return; }
    const j = first.get(k), a = [...colourWords(e.label)].sort().join(), b = [...colourWords(entries[j].label)].sort().join();
    if (a && b && a !== b) why[i] = `Gooten gives it the same picture as ${entries[j].label}, so it would not show ${e.label}`;
  });
  return why;
}

/** Same canvas, same pictures, same box: the same designer choice. */
const sideKey = (sides) => JSON.stringify(sides.map((s) => [s.W, s.H, s.bg, s.overlays, s.print]));

const r1 = (n) => Math.round(n * 10) / 10;
/** A designer stage for one side, its picture at `image`. Lumise's edit zone
 *  is in display pixels, measured from the picture's centre. */
function stageOf(side, image) {
  const u = side.W / PRODUCT_WIDTH;
  const { x1, y1, x2, y2 } = side.print;
  return {
    label: side.name, source: 'uploads', overlay: false, url: String(image).split('/').pop(), image,
    edit_zone: { width: r1((x2 - x1) / u), height: r1((y2 - y1) / u), left: r1(((x1 + x2) / 2 - side.W / 2) / u), top: r1(((y1 + y2) / 2 - side.H / 2) / u), radius: '0' },
    product_width: PRODUCT_WIDTH, product_height: r1(side.H / u), template: {},
    /* The print file is drawn at Gooten's print size (printSize), upright:
       without these it took the print panel's last size and orientation. */
    size: { ...printSize(side), unit: 'px' }, orientation: 'portrait',
    /* Gooten's own print box, never capped: `size` is cut to what a phone can
       draw, so the designer's photo check measures against this instead (a
       60x80 blanket read as an 11 inch print and was never warned). */
    gooten_px: [Math.round(x2 - x1), Math.round(y2 - y1)],
  };
}

/** Stage keys by position: front, back, then side3, side4... (designs are
 *  saved by key; Lumise takes any key, e.g. #14's random ids). */
function stagesOf(sides, images) {
  const st = {};
  sides.forEach((s, i) => { st[i === 0 ? 'front' : i === 1 ? 'back' : `side${i + 1}`] = stageOf(s, images[i]); });
  return st;
}

/** The product's columns. `sizes` = [{ label, key, colours: [{ label, sku,
 *  stages }] }]; a colour without stages (its template could not be read) is
 *  left out, and a size left with none. Attributes: "Size" (GTPL, t1...),
 *  "Color" (GCOL, only when there is more than one colour name) and
 *  "Quantity" (QTY); each choice's value comes from what it names (choiceValue),
 *  never its place in the list, so a size or colour that cannot be read on a
 *  later Add never shifts the others under a cart or saved design made before
 *  it. One variation per (size, colour) swaps in that colour's
 *  pictures and carries its SKU and size key; its price stays empty (the
 *  designer prices it from /api/pricing-rules, never from this row). A size
 *  missing a colour the others have has no variation for it, and the
 *  designer says that colour is not made in that size. */
function productColumns({ name, sizes }) {
  const usable = (sizes || []).map((s) => ({ ...s, colours: (s.colours || []).filter((c) => c && c.stages) })).filter((s) => s.colours.length);
  if (!usable.length) throw new Error('no usable template');
  const names = [...new Set(usable.flatMap((s) => s.colours.map((c) => c.label)))];
  const many = names.length > 1;
  const cid = (label) => choiceValue('c', label);
  /* Size keys are distinct (pickSkus groups by them); a size with none is told by its label. */
  const tids = usable.map((s) => choiceValue('t', s.key || s.label));
  const tid = (i) => (tids.indexOf(tids[i]) === i ? tids[i] : `${tids[i]}-${i + 1}`);
  const first = usable[0].colours[0];
  const attributes = {
    GTPL: { id: 'GTPL', name: 'Size', type: 'select', required: true, use_variation: false,
      values: { options: usable.map((s, i) => ({ value: tid(i), title: s.label, price: '', default: i === 0 })) } },
  };
  if (many) {
    attributes.GCOL = { id: 'GCOL', name: 'Color', type: 'select', required: true, use_variation: false,
      values: { options: names.map((n) => ({ value: cid(n), title: n, price: '', default: n === first.label })) } };
  }
  attributes.QTY = { id: 'QTY', name: 'Quantity', type: 'quantity', required: true,
    values: { type: 'standard', min_qty: '1', max_qty: String(MAX_QTY) } };
  const vs = {};
  let n = 0;
  usable.forEach((s, i) => s.colours.forEach((c) => {
    n += 1;
    vs[String(n)] = { id: String(n), conditions: { GTPL: tid(i), ...(many ? { GCOL: cid(c.label) } : {}) },
      price: '', sku: c.sku, gooten_size: String(s.key || ''), minqty: '', maxqty: '', description: '',
      cfgstages: true, cfgprinting: false, stages: c.stages, printings: null };
  }));
  const variations = enjson({ default: { GTPL: tid(0), ...(many ? { GCOL: cid(first.label) } : {}) },
    attrs: many ? ['GTPL', 'GCOL'] : ['GTPL'], variations: vs });
  /* Cut by characters, not UTF-16 units: half an emoji is not storable. */
  return { name: Array.from(String(name)).slice(0, 200).join(''), stages: enjson(first.stages), attributes: enjson(attributes), variations,
    sizes: usable.length, colours: n };
}

/* PRINT AREAS PLACED BY HAND (June, 2027-01-01: Ely sizes the print area in
 * the designer). The designer marks each side it saves that way `hand_placed`
 * (its jt-printarea.php). Adding the product again rebuilds every side from
 * Gooten's template, so a marked box is carried over where it still means the
 * same: the same SKU and side, on the same picture, with the same print shape.
 * Where Gooten changed one of those, or the SKU was not read this time, the box
 * goes back to Gooten's own and the SKU is named, so somebody places it again. */
const sidesIn = (st) => (st && st.stages && typeof st.stages === 'object' && st.stages.front ? st.stages : st) || {};
const near = (a, b, by) => Math.abs(Number(a) - Number(b)) <= by;
/* Height over width of a side's print. Products added before 2026-12-26 carry
   only `size`, the same shape cut to what a phone can draw. */
const shapeOf = (x) => { const g = Array.isArray(x.gooten_px) ? x.gooten_px : x.size ? [x.size.width, x.size.height] : []; return Number(g[1]) / Number(g[0]); };
function samePlace(now, was) {
  const shape = shapeOf(now), before = shapeOf(was), z = was.edit_zone;
  if (!(shape > 0) || !(before > 0) || !z) return false;
  return now.url === was.url && near(now.product_width, was.product_width, 0.5) && near(now.product_height, was.product_height, 0.5)
    && near(before, shape, 0.005 * shape) && ['width', 'height', 'left', 'top'].every((k) => Number.isFinite(Number(z[k])))
    && Number(z.width) > 0 && near(Number(z.height) / Number(z.width), shape, 0.02 * shape);
}
/** `cols` (productColumns) with the stored row's hand-placed boxes kept:
 *  { cols, kept: n sides, moved: [SKUs whose box could not be kept] }. */
function keepPlaced(cols, old) {
  const read = (v) => { try { return (v && dejson(v)) || {}; } catch { return {}; } };
  const before = new Map();
  for (const v of Object.values(read(old && old.variations).variations || {})) {
    const sides = sidesIn(v && v.stages);
    if (Object.values(sides).some((x) => x && x.hand_placed)) before.set(String(v.sku || ''), sides);
  }
  if (!before.size) return { cols, kept: 0, moved: [] };
  const vars = read(cols.variations);
  const list = Object.values(vars.variations || {});
  let kept = 0;
  const moved = new Set(), still = new Set();
  for (const v of list) {
    const was = before.get(String(v.sku)) || {};
    for (const [k, side] of Object.entries(v.stages || {})) {
      if (!was[k] || !was[k].hand_placed) continue;
      if (!samePlace(side, was[k])) continue;
      const { width, height, left, top } = was[k].edit_zone;
      side.edit_zone = { ...side.edit_zone, width: Number(width), height: Number(height), left: Number(left), top: Number(top) };
      side.hand_placed = true;
      kept += 1;
      still.add(`${v.sku} ${k}`);
    }
  }
  /* Every box that did not make it is named, a SKU or side gone included. */
  for (const [sku, sides] of before) {
    for (const k of Object.keys(sides)) if (sides[k] && sides[k].hand_placed && !still.has(`${sku} ${k}`)) moved.add(sku || 'a choice with no SKU on file');
  }
  /* The product's own sides are its first choice's (productColumns). */
  return { cols: { ...cols, variations: enjson(vars), stages: enjson(list[0].stages) }, kept, moved: [...moved] };
}

/** Insert or update by Gooten product id, in one transaction under a named
 *  lock for that product, so two adds at once make one row. Never touches any
 *  other supplier's row. `keepName`: an update leaves the name alone (the
 *  catalog that names it could not be read). `was`: the stored variations the
 *  new ones were made from; a row changed since (a print area saved in the
 *  designer in between) is left alone, and save() says so. */
function upsertSql(gootenId, cols, { thumb, description, author, keepName = false, was = '' }) {
  const id = Number(gootenId);
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('bad Gooten product id');
  const set = `${keepName ? '' : `name=${sq(cols.name)}, `}description=${sq(description)}, stages=${sq(cols.stages)}, attributes=${sq(cols.attributes)}, ` +
    `variations=${sq(cols.variations)}, thumbnail_url=IF(thumbnail_url LIKE ${sq(`%/${PHOTO_FOLDER}/%`)}, thumbnail_url, ${sq(thumb)}), updated=NOW()`;
  return [
    /* A named lock per Gooten product serializes two adds across processes
       (gap locks from SELECT ... FOR UPDATE on a missing row deadlock instead).
       If it cannot be had in 20s, JSON_EXTRACT of 'no lock' errors and the
       batch stops before anything is written. (It depends on GET_LOCK's
       answer, so MySQL cannot work it out ahead of time.) */
    `DO JSON_EXTRACT(IF(GET_LOCK('jt-gooten-blank-${id}', 20) = 1, '1', 'no lock'), '$');`,
    'START TRANSACTION;',
    `UPDATE lumise_products SET ${set} WHERE supplier=${sq(SUPPLIER)} AND supplier_style_id=${id}${was ? ` AND variations=${sq(was)}` : ''};`,
    'INSERT INTO lumise_products (name, price, product, thumbnail, thumbnail_url, template, description, stages, variations, attributes, printings, ' +
      '`order`, active, author, created, updated, supplier, supplier_style_id, supplier_cost) ' +
      `SELECT ${sq(cols.name)}, 0, 0, '', ${sq(thumb)}, '', ${sq(description)}, ${sq(cols.stages)}, ${sq(cols.variations)}, ${sq(cols.attributes)}, '', ` +
      `990, 0, ${sq(author)}, NOW(), NOW(), ${sq(SUPPLIER)}, ${id}, 0 FROM DUAL ` +
      `WHERE NOT EXISTS (SELECT 1 FROM (SELECT id FROM lumise_products WHERE supplier=${sq(SUPPLIER)} AND supplier_style_id=${id}) AS t);`,
    'COMMIT;',
    `DO RELEASE_LOCK('jt-gooten-blank-${id}');`,
  ].join('\n');
}

/** A stable Cloudinary name for one flattened picture: the same Gooten
 *  pictures always give the same name, so a re-run reuses the upload. */
function pictureId(gootenId, bg, overlays = []) {
  return `gooten-blanks/${Number(gootenId)}-${crypto.createHash('sha256').update(JSON.stringify([bg, overlays])).digest('hex').slice(0, 20)}`;
}

/* Cloudinary is asked to fetch only Gooten's own picture hosts (seen live:
   az412349.cdn.gooten.com), never an address an answer could point anywhere.
   The two storage accounts are named whole: both hold pictures of Gooten's own
   public catalog (gooten.js CATALOG_URL; the porcelain ornaments' blanks are
   on printmeeappassets, seen 2026-12-28). */
const GOOTEN_STORES = new Set(['gtnadminassets.blob.core.windows.net', 'printmeeappassets.blob.core.windows.net']);
function gootenPicture(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && (/(^|\.)gooten\.com$/i.test(x.hostname) || GOOTEN_STORES.has(x.hostname));
  } catch { return false; }
}

/* Cloudinary's Free plan refuses a picture over 25 megapixels or a file over
   10 MB, in these words (seen live 2026-12-14: "Maximum image size is 25
   Megapixels. Requested 34.5 Megapixels"). */
const TOO_BIG = /Maximum image size is|File size too large/i;
const MAX_DOWNLOAD = 100 * 1024 * 1024;
/* Cloudinary keeps a bigger picture whose file is small (a 189 megapixel
   wrapping paper blank is 0.6 MB) but refuses to lay anything on it, from
   Gooten's file or from its own copy: that is why tablecloths, leggings,
   curtains and wrapping paper were never added (2026-12-26). It does hand
   out a smaller copy of one, PNG or JPEG, and that is what is laid on. */
const MAX_LAYER_PX = 25000000;
const SMALL_SIDE = 2400;
/** An upload answer as a picture small enough to lay on or be laid: itself,
 *  or its address cut to SMALL_SIDE with the size that gives. */
function layable(r) {
  const w = Number(r && r.width), h = Number(r && r.height);
  const src = String((r && r.secure_url) || '');
  if (!(w * h > MAX_LAYER_PX) || !CLOUD_RE.test(src)) return { src, width: w, cut: false };
  const k = Math.min(1, SMALL_SIDE / Math.max(w, h));
  return { src: src.replace('/image/upload/', `/image/upload/c_limit,h_${SMALL_SIDE},w_${SMALL_SIDE}/`), width: Math.round(w * k), cut: true };
}
const CLOUD_RE = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//;

/** A Gooten picture too big for Cloudinary that cannot be shrunk here: its
 *  colour is left out of the Add and named, never the whole product. */
class PictureTooBig extends Error {}

/** Cloudinary's words for a refusal: the SDK puts them in `message` (seen
 *  live), some answers in `error.message`. */
const refusal = (e) => String((e && (e.message || (e.error && e.error.message))) || '');

/** Gooten's picture, fetched by the server itself: Gooten's hosts only
 *  (`gootenPicture`, checked again on every redirect, at most 3), a time
 *  limit and a size cap. */
async function download(fetchImpl, u) {
  const signal = AbortSignal.timeout(45000);
  let res;
  for (let hop = 0; ; hop++) {
    if (!gootenPicture(u)) throw new Error('a template picture is not on a Gooten host');
    res = await fetchImpl(u, { redirect: 'manual', signal });
    const to = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!to) break;
    if (hop >= 3) throw new Error('Gooten sent a picture through too many redirects');
    u = new URL(to, u).href;
  }
  if (!res.ok) throw new Error(`Gooten answered ${res.status} for a picture`);
  if (Number(res.headers.get('content-length')) > MAX_DOWNLOAD) throw new PictureTooBig('its Gooten picture file is over 100 MB');
  const parts = [];
  let n = 0;
  for await (const part of res.body) {
    n += part.length;
    if (n > MAX_DOWNLOAD) throw new PictureTooBig('its Gooten picture file is over 100 MB');
    parts.push(Buffer.from(part));
  }
  return Buffer.concat(parts);
}

/** Where the blanks go: Cloudinary for pictures, the designer's MySQL for the
 *  product. `cloudinary` is the configured v2 SDK, `mysql(url, sql, opts)` and
 *  `url` from db.js. Both injected, so tests use fakes; so is `fetchImpl`,
 *  used only to shrink a picture Cloudinary refused as too big. */
function designerStore({ cloudinary, mysql, url, cloudReady, client = true, fetchImpl = globalThis.fetch }) {
  /* `client`: the mysql binary exists (db.js MYSQL). Without it every add would
     upload its pictures and then fail; it is refused before any upload. */
  const ready = () => !!(url && cloudReady && mysql && cloudinary && client);
  /* One big picture shrunk at a time: each holds its file and a copy in memory. */
  let shrinking = Promise.resolve();
  const oneAtATime = (fn) => { const run = shrinking.then(fn); shrinking = run.catch(() => {}); return run; };
  /** Copies a Gooten picture to Cloudinary. One Cloudinary refuses as too big
   *  (a 34.5 megapixel blanket, 2026-12-14) is fetched, shrunk to 2400px on
   *  its longer side and under 8 MB (png-shrink.js), and that copy is sent
   *  instead, marked `shrunk`. The designer shows it at most 1600px wide.
   *  Only a PNG can be shrunk here; anything else throws PictureTooBig. */
  async function copy(src, opts, deadline = Infinity) {
    try { return await cloudinary.uploader.upload(src, opts); } catch (e) {
      const why = refusal(e);
      if (!TOO_BIG.test(why)) throw e;
      return oneAtATime(async () => {
        /* Shrinking takes seconds; past the Add's clock it is left for the
           next press, so Cloudflare never cuts the page off at 100 seconds. */
        if (Date.now() > deadline) throw new PictureTooBig('its Gooten picture is too big for our picture storage and there was no time left to shrink it: press Add again');
        const file = await download(fetchImpl, src);
        if (!PNG.isPng(file)) throw new PictureTooBig(`its Gooten picture is too big for our picture storage (${why}) and is not a PNG this page can shrink`);
        let small;
        try { small = await PNG.shrinkPng(file); } catch (err) {
          if (err instanceof PNG.PngError) throw new PictureTooBig(`its Gooten picture is too big for our picture storage, and ${err.message}`);
          throw err;
        }
        const r = await cloudinary.uploader.upload(`data:image/png;base64,${small.buffer.toString('base64')}`, opts);
        return { ...r, shrunk: true };
      });
    }
  }
  /** The flattened picture's address (shown at most 1600px wide). `side` is a
   *  sidesOf() side: the blank, its canvas size W x H, and overlays with boxes
   *  on that canvas. The blank is uploaded plain first, to learn its real pixel
   *  size; each overlay is then scaled into its box at that size. */
  async function picture(publicId, side, memo = new Map(), deadline = Infinity) {
    const { bg, overlays = [], W } = side;
    const plain = PLAIN_RE.test(bg);
    for (const u of [...(plain ? [] : [bg]), ...overlays.map((o) => o.url)]) if (!gootenPicture(u)) throw new Error('a template picture is not on a Gooten host');
    /* The plain blank is shared by every colour of a size: copied once, named
       for the blank alone, and asked for once per Add (`memo`). */
    const bgId = `${publicId.replace(/-[0-9a-f]{20}$/, '')}-bg-${crypto.createHash('sha256').update(String(bg)).digest('hex').slice(0, 20)}`;
    /* A failed copy is forgotten, so the next colour of the size tries again;
       one too big to shrink (PictureTooBig) is kept, so the size's other
       colours are not each fetched and refused again. */
    if (!memo.has(bgId)) {
      const from = plain ? plainPng(bg).then((b) => `data:image/png;base64,${b.toString('base64')}`) : Promise.resolve(bg);
      memo.set(bgId, from.then((src) => copy(src, { public_id: bgId, overwrite: false, resource_type: 'image' }, deadline))
        .catch((e) => { if (!(e instanceof PictureTooBig)) memo.delete(bgId); throw e; }));
    }
    let r = await memo.get(bgId);
    if (overlays.length) {
      /* k is the copy's own size over the canvas, so a shrunk blank places
         its overlays just as a full-size one does. */
      const blank = layable(r);
      const k = blank.width / W;
      if (!(k > 0)) throw new Error('Cloudinary gave no picture size');
      const ups = await Promise.all(overlays.map(async (ov, i) => {
        const up = await copy(ov.url, { public_id: `${publicId}-o${i + 1}`, overwrite: false, resource_type: 'image' }, deadline);
        const lay = layable(up);
        /* Too many pixels to be laid on as it is: its smaller copy is, under a name of its own. */
        if (!lay.cut) return up;
        try { return await cloudinary.uploader.upload(lay.src, { public_id: `${publicId}-o${i + 1}-small`, overwrite: false, resource_type: 'image' }); } catch (e) {
          if (TOO_BIG.test(refusal(e))) throw new PictureTooBig(`one of its Gooten pictures is too big for our picture storage (${refusal(e)})`);
          throw e;
        }
      }));
      const layers = [];
      for (let i = 0; i < overlays.length; i++) {
        const o = ups[i];
        const b = overlays[i].box;
        layers.push({ overlay: String(o.public_id).replace(/\//g, ':'), width: Math.round((b.x2 - b.x1) * k), height: Math.round((b.y2 - b.y1) * k), crop: 'scale' },
          { flags: 'layer_apply', gravity: 'north_west', x: Math.round(b.x1 * k), y: Math.round(b.y1 * k) });
      }
      /* A shrunk blank is flattened from its Cloudinary copy: Gooten's own
         file is the one Cloudinary refused. On a re-Add Cloudinary may hand
         back the shrunk copy it already holds without saying so, so a "too
         big" from Gooten's file is tried again from the copy too. Refused
         from the copy as well, the colour is left out (PictureTooBig). */
      const flat = (src) => cloudinary.uploader.upload(src, { public_id: publicId, overwrite: false, resource_type: 'image', transformation: layers });
      const kept = blank.src;
      const keptOk = CLOUD_RE.test(kept);
      if (r.shrunk && !keptOk) throw new Error('Cloudinary gave no picture address');
      const tooBig = (e) => {
        if (TOO_BIG.test(refusal(e))) throw new PictureTooBig(`its picture with the color laid on is too big for our picture storage (${refusal(e)})`);
        throw e;
      };
      r = await (r.shrunk || blank.cut ? flat(kept).catch(tooBig) : flat(bg).catch((e) => {
        if (!keptOk || !TOO_BIG.test(refusal(e))) throw e;
        return flat(kept).catch(tooBig);
      }));
    }
    const out = String(r && r.secure_url || '');
    if (!CLOUD_RE.test(out)) throw new Error('Cloudinary gave no picture address');
    return out.replace('/image/upload/', '/image/upload/c_limit,w_1600/');
  }
  /** Writes the product, then reads it back: the write is proven by the
   *  stored print areas (stages is base64, so it reads back exactly; a name
   *  can come back escaped). `mysql` is db.js mysqlAsync: it
   *  never blocks the web server. An error after the write began carries
   *  `maybeWritten`, so the page never says "not written" when it may be.
   *  Print areas placed by hand are kept (keepPlaced); `moved`, when given, is
   *  filled with the SKUs whose box could not be. */
  async function save(gootenId, fresh, { thumb, description, keepName = false, moved = [] }) {
    /* The designer's own vendor id, as its live products carry it. On this
       shop that is the EMPTY string (lib.php loads by author = vendor_id, and
       the staged S&S rows are written with ''), so '' is a real value; only
       SQL NULL is not. */
    /* The author MOST live products share (one odd row cannot decide it);
       NULL authors are not a value and are never counted. */
    const [a] = await mysql(url, 'SELECT author, COUNT(*) AS n FROM lumise_products WHERE active=1 AND author IS NOT NULL GROUP BY author ORDER BY n DESC LIMIT 1;', { rows: true });
    if (!a || typeof a.author !== 'string') throw new Error('no designer product to take the author from');
    const [old] = await mysql(url, `SELECT variations FROM lumise_products WHERE supplier=${sq(SUPPLIER)} AND supplier_style_id=${Number(gootenId)} ORDER BY id LIMIT 1;`, { rows: true });
    const placed = keepPlaced(fresh, old), cols = placed.cols;
    moved.push(...placed.moved);
    try {
      await mysql(url, upsertSql(gootenId, cols, { thumb, description, author: a.author, keepName,
        was: old && /^[A-Za-z0-9+/=]+$/.test(String(old.variations || '')) ? old.variations : '' }));
      /* The stored stages themselves, compared here: production's MySQL has
         no MD5() ("FUNCTION railway.MD5 does not exist", 2026-11-26), and
         stages is base64, so it reads back byte for byte. */
      const got = await mysql(url, `SELECT id, stages, variations FROM lumise_products WHERE supplier=${sq(SUPPLIER)} AND supplier_style_id=${Number(gootenId)} ORDER BY id;`, { rows: true });
      if (got.length !== 1 || got[0].stages !== cols.stages || got[0].variations !== cols.variations) throw new Error(got.length > 1 ? 'more than one designer product has this Gooten id' : 'the designer product could not be confirmed');
      return Number(got[0].id);
    } catch (e) { e.maybeWritten = true; throw e; }
  }
  /** SQL on the designer's MySQL, for gooten-shelves.js (the switch-on). */
  const query = (sql, opts) => mysql(url, sql, opts);
  /** A product photo (bytes already checked as PNG, JPEG or WebP) put on
   *  Cloudinary under PHOTO_FOLDER with a name of its own, never over another.
   *  Its card address (cut to 1600 wide, as an Add's card picture is, so the
   *  card never loads a 10 MB file), or a throw: PictureTooBig when Cloudinary
   *  refuses its size. */
  async function photo(gootenId, bytes, mime) {
    const id = Number(gootenId);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('bad Gooten product id');
    const publicId = `${PHOTO_FOLDER}/g${id}-${crypto.randomBytes(8).toString('hex')}`;
    let r;
    try {
      r = await cloudinary.uploader.upload(`data:${mime};base64,${Buffer.from(bytes).toString('base64')}`,
        { public_id: publicId, overwrite: false, resource_type: 'image' });
    } catch (e) {
      const why = String((e && (e.message || (e.error && e.error.message))) || '');
      if (TOO_BIG.test(why)) throw new PictureTooBig(why);
      throw e;
    }
    const out = String(r && r.secure_url || '');
    if (!/^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/v\d+\//.test(out) || !out.includes(`/${PHOTO_FOLDER}/`)) throw new Error('Cloudinary gave no picture address');
    return out.replace('/image/upload/', '/image/upload/c_limit,w_1600/');
  }
  /** Take back a photo this store put up (its card address) when the designer
   *  did not keep it, so a failed replace leaves nothing behind. Only ever in
   *  PHOTO_FOLDER. True when Cloudinary says it is gone. */
  async function dropPhoto(url) {
    const m = new RegExp(`/image/upload/(?:[^/]+/)*?v\\d+/(${PHOTO_FOLDER}/g\\d{1,9}-[0-9a-f]{16})\\.(?:png|jpe?g|webp)$`).exec(String(url || ''));
    if (!m) return false;
    const r = await cloudinary.uploader.destroy(m[1], { resource_type: 'image', invalidate: true });
    return !!(r && r.result === 'ok');
  }
  return { ready, picture, save, query, photo, dropPhoto };
}

module.exports = { gootenPicture, designerStore, PictureTooBig, SUPPLIER, PHOTO_FOLDER, MAX_TEMPLATES, FALLBACKS, MAX_COLOURS, MAX_READS, READ_BUDGET_MS, ADD_BUDGET_MS, shareReads, isMask, PRODUCT_WIDTH, optionPairs, pickSkus,
  colourName, coloursOf, choiceValue, sidesOf, isFlatPrint, plainPng, layable, MAX_LAYER_PX, sideKey, colourWords, pictureColours, wrongColour, pictureMismatches, stageOf, stagesOf, productColumns, keepPlaced, upsertSql, pictureId, printSize, PRINT_MAX_PX };
