'use strict';

/* The customer can change sizes and quantities on their own quote page, and the
 * shop approves the result before anything is re-priced.
 *
 * The security shape matters more than the feature. `/q/:code/changes` is a
 * PUBLIC endpoint — the only thing in front of it is a six-character code — and
 * it writes to a row that carries prices. Two rules keep that safe, and both are
 * pinned below:
 *
 *   1. Size keys are read from the LINE, never from what was posted. A request
 *      naming `sz_0_FREE` must not be able to invent a size on the quote.
 *   2. The edit lands in `requested_items`, never in `items`. `items` is the
 *      quote AS PRICED; a customer who could move it could move the money,
 *      because a different quantity prices in a different volume band.
 *
 * That second point is also why nothing recalculates on the customer's page:
 * a total computed in their browser is a number the shop never agreed to,
 * displayed as though it had.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

/** Lift a top-level `function name(...) {...}` out of server.js by brace depth. */
function lift(name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notStrictEqual(start, -1, `function ${name} not found in server.js`);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error(`unbalanced braces reading ${name} from server.js`);
}

/* runInThisContext, not runInNewContext: a value built in a fresh realm carries
   that realm's Array.prototype, and deepStrictEqual compares prototypes — the
   assertion then fails while printing two identical-looking arrays. */
const describeRequestedEdits = vm.runInThisContext(
  lift('startSizes') + '\n' + lift('describeRequestedEdits') + '\ndescribeRequestedEdits');
const startSizes = vm.runInThisContext(lift('startSizes') + '\nstartSizes');

/* SIZE_ORDER is a const the function closes over, so it has to be evaluated in
   the same snippet rather than lifted separately. */
const SIZE_ORDER_SRC = src.match(/^const SIZE_ORDER = \[[^\]]*\];$/m);
assert.ok(SIZE_ORDER_SRC, 'SIZE_ORDER not found at module level in server.js');
const orderedSizeKeys = vm.runInThisContext(
  SIZE_ORDER_SRC[0] + '\n' + lift('orderedSizeKeys') + '\norderedSizeKeys');

const line = (over) => Object.assign(
  { description: 'Gildan 5000', qty: 100, size_mix: { S: 10, M: 30, L: 40, XL: 20 } }, over);

/* ── The diff ────────────────────────────────────────────────────────────── */

test('an untouched request is not a change', () => {
  /* The form posts every current value back, so submitting it without touching
     anything looks identical to a real request. If that counted, the shop's
     board would light up with requests that ask for nothing, and the alert would
     stop being read. */
  const items = [line()];
  const same = [{ qty: 100, sizes: [
    { size: 'S', n: 10 }, { size: 'M', n: 30 }, { size: 'L', n: 40 }, { size: 'XL', n: 20 }] }];
  assert.deepStrictEqual(describeRequestedEdits(items, same), []);
});

test('a changed size is reported with both numbers', () => {
  const items = [line()];
  const asked = [{ qty: 106, sizes: [
    { size: 'S', n: 10 }, { size: 'M', n: 36 }, { size: 'L', n: 40 }, { size: 'XL', n: 20 }] }];
  const out = describeRequestedEdits(items, asked);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0].sizes, [{ size: 'M', was: 30, now: 36 }]);
  assert.strictEqual(out[0].wasQty, 100);
  assert.strictEqual(out[0].nowQty, 106);
});

test('a size dropped to zero is a change, not an absence', () => {
  /* Removing a size is the commonest real edit — "no smalls after all" — and
     0 is falsy, so it is exactly the value a lazy check loses. */
  const items = [line()];
  const asked = [{ qty: 90, sizes: [
    { size: 'S', n: 0 }, { size: 'M', n: 30 }, { size: 'L', n: 40 }, { size: 'XL', n: 20 }] }];
  const out = describeRequestedEdits(items, asked);
  assert.deepStrictEqual(out[0].sizes, [{ size: 'S', was: 10, now: 0 }]);
});

test('a line with no sizes reports its quantity alone', () => {
  const items = [line({ size_mix: null, qty: 12 })];
  const out = describeRequestedEdits(items, [{ qty: 24, sizes: null }]);
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual(out[0].sizes, []);
  assert.strictEqual(out[0].wasQty, 12);
  assert.strictEqual(out[0].nowQty, 24);
});

test('only the lines that moved are reported', () => {
  const items = [line(), line({ description: 'Tote', size_mix: null, qty: 50 })];
  const asked = [
    { qty: 100, sizes: [{ size: 'S', n: 10 }, { size: 'M', n: 30 },
                        { size: 'L', n: 40 }, { size: 'XL', n: 20 }] },  // untouched
    { qty: 75, sizes: null },                                            // moved
  ];
  const out = describeRequestedEdits(items, asked);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].index, 1);
  assert.strictEqual(out[0].description, 'Tote');
});

test('a request for a line that no longer exists is ignored', () => {
  /* The shop can delete a line between the customer loading the page and
     submitting it. Reading items[ix] blindly would throw inside the alert path
     and lose the whole request. */
  assert.deepStrictEqual(describeRequestedEdits([], [{ qty: 5, sizes: null }]), []);
  assert.deepStrictEqual(describeRequestedEdits([line()], [null, null]), []);
});

test('a stale request reads as no change once the shop has applied it', () => {
  /* Requests are compared against the quote AS PRICED, so applying the change
     and saving makes the request describe nothing — which is what stops an
     already-handled request from being shown a second time. */
  const applied = [line({ qty: 106, size_mix: { S: 10, M: 36, L: 40, XL: 20 } })];
  const asked = [{ qty: 106, sizes: [
    { size: 'S', n: 10 }, { size: 'M', n: 36 }, { size: 'L', n: 40 }, { size: 'XL', n: 20 }] }];
  assert.deepStrictEqual(describeRequestedEdits(applied, asked), []);
});

/* ── The trust boundary ──────────────────────────────────────────────────── */

const handler = src.slice(src.indexOf("app.post('/q/:code/changes'"));

/* 2026-12-28: a line saved with a quantity and no sizes (the kit's "One Size"
   stole, a team order whose sizes come later) opened with its boxes at 0, so a
   note alone asked for "1 -> 0" and put Accept and Pay on hold. */
const draftOf = (it, keys, body, asked = null) => {
  const from = handler.indexOf('const keys = orderedSizeKeys(it, catalog);');
  const code = handler.slice(from, handler.indexOf("const raw = one(b['qty'", from));
  return vm.runInThisContext(`(function (it, ix, b, q, catalog, orderedSizeKeys, startSizes, pendingLine, pendingSize, one) { ${code} })`)(
    it, 0, body, {}, {}, () => keys, startSizes, () => asked,
    (l, sz) => { const e = l && l.sizes.find((x) => x.size === sz); return e ? e.n : null; }, (v) => v);
};
const SIZES3 = ['S', 'M', 'L'];

test('one size to pick: the box starts at the whole quantity, and a note alone changes nothing', () => {
  const stole = line({ description: 'Stole', qty: 30, size_mix: {} });
  assert.deepStrictEqual(startSizes(stole, ['One Size']), { 'One Size': 30 });
  for (const body of [{}, { 'sz_0_One Size': '30' }]) {
    const d = draftOf(stole, ['One Size'], body);
    assert.strictEqual(d.qty, 30);
    assert.deepStrictEqual(describeRequestedEdits([stole], [d]), []);
  }
  const more = describeRequestedEdits([stole], [draftOf(stole, ['One Size'], { 'sz_0_One Size': '35' })]);
  assert.deepStrictEqual(more[0].sizes, [{ size: 'One Size', was: 30, now: 35 }]);
  assert.deepStrictEqual([more[0].wasQty, more[0].nowQty], [30, 35]);
  const none = describeRequestedEdits([stole], [draftOf(stole, ['One Size'], { 'sz_0_One Size': '0' })]);
  assert.strictEqual(none[0].nowQty, 0, 'typing 0 still asks for none');
});

test('sizes not picked yet: empty boxes keep the quantity; typed sizes are the request', () => {
  for (const mix of [{}, null, undefined]) {
    const team = line({ qty: 24, size_mix: mix });
    for (const body of [{}, { sz_0_S: '', sz_0_M: '', sz_0_L: '' }, { sz_0_S: '0', sz_0_M: '0', sz_0_L: '0' }]) {
      const d = draftOf(team, SIZES3, body);
      assert.strictEqual(d.qty, 24);
      assert.deepStrictEqual(describeRequestedEdits([team], [d]), []);
    }
    const typed = describeRequestedEdits([team], [draftOf(team, SIZES3, { sz_0_S: '4', sz_0_M: '20', sz_0_L: '' })]);
    assert.deepStrictEqual(typed[0].sizes, [{ size: 'S', was: 0, now: 4 }, { size: 'M', was: 0, now: 20 }]);
    assert.strictEqual(typed[0].nowQty, 24);
  }
  /* Sizes already asked for are kept by a later note. */
  const team = line({ qty: 24, size_mix: {} });
  const asked = { qty: 24, sizes: [{ size: 'S', n: 4 }, { size: 'M', n: 20 }, { size: 'L', n: 0 }] };
  assert.strictEqual(describeRequestedEdits([team], [draftOf(team, SIZES3, {}, asked)])[0].sizes.length, 2);
});

test('a line with its sizes saved works as before: a box set to 0 is a change', () => {
  const l = line({ qty: 10, size_mix: { S: 4, M: 6 } });
  assert.strictEqual(draftOf(l, SIZES3, {}).qty, 10);
  const d = describeRequestedEdits([l], [draftOf(l, SIZES3, { sz_0_S: '0', sz_0_M: '0', sz_0_L: '0' })]);
  assert.strictEqual(d[0].nowQty, 0);
});

test('size keys come from the line, never from what was posted', () => {
  /* The endpoint is public. Iterating the posted body instead would let a
     request name any key it liked and write it onto a priced quote. */
  assert.match(handler, /const keys = orderedSizeKeys\(it, catalog\)/,
    'the size list must be derived server-side, not read out of the body');
  assert.match(handler, /for \(const sz of keys\)/,
    'the loop must iterate that derived list and look each name up in the body');
  assert.match(handler, /one\(b\['sz_' \+ ix \+ '_' \+ sz\]\)/,
    'each size is fetched by name from the body, not enumerated out of it');
});

test('quantities are clamped, not trusted', () => {
  assert.match(handler, /Math\.max\(0, Math\.min\(10000, parseInt\(raw, 10\) \|\| 0\)\)/,
    'a posted quantity must be bounded at both ends — it arrives over HTTP');
});

test('the customer edit never writes to items', () => {
  /* items is the quote as priced. requested_items is what was asked for. If the
     handler ever writes the first, a public form can move money. */
  assert.doesNotMatch(handler.slice(0, handler.indexOf('res.redirect')), /SET[\s\S]*?\bitems=/,
    'the changes endpoint must never UPDATE items');
  assert.match(handler, /requested_items = CASE WHEN \$5::boolean THEN NULL ELSE COALESCE\(\$3::jsonb, requested_items\) END/,
    'the request lands in requested_items');
});

test('a second request adds to the first, never replaces it (owner, 2026-11-07)', () => {
  /* A customer sent a size breakdown, then a note about the shirt four minutes
     later, and the second wiped the first off the quote. A note with no size
     edits also nulled requested_items, the money guard, so Accept and Pay
     reopened at the old total. */
  const sql = handler.slice(handler.indexOf('UPDATE quotes SET'), handler.indexOf('RETURNING *'));
  assert.match(sql, /WHEN \$2::text IS NULL THEN change_request/, 'sizes alone keep the notes already sent');
  assert.match(sql, /\|\| \$4::text \|\| \$2::text/, 'a new note goes under the old ones, after a time stamp');
  assert.match(sql, /COALESCE\(\$3::jsonb, requested_items\)/, 'a note alone keeps the sizes already asked for');
  assert.doesNotMatch(sql, /change_request=\$2/, 'never overwrite the earlier note');
});

test('the size boxes start from the sizes already asked for', () => {
  /* They started from the quote's own sizes, so a second size edit on another
     line silently put the first one back. */
  const page = src.slice(src.indexOf("app.get('/q/:code'"));
  assert.match(page, /line = pendingLine\(q, ix\);\s*return keys\.map\(\(sz\) => \{ const asked = pendingSize\(line, sz\)/, 'the page fills each box from the pending request');
  assert.match(handler, /const prev = pendingSize\(asked, sz\)/, 'and the handler falls back to it the same way');
  assert.match(handler, /else if \(q\.requested_items\) withdrawn = true/, 'setting the boxes back takes the request back');
  assert.match(handler, /if \(!msg && !requested && !withdrawn\) return res\.redirect/);
  assert.match(handler, /CASE WHEN \$5::boolean THEN NULL ELSE COALESCE\(\$3::jsonb, requested_items\) END/);
});

test('a mistyped shop time zone cannot lose a change request', () => {
  const at = handler.indexOf('let stamp');
  assert.ok(at > 0 && handler.slice(at, at + 400).includes('try {'), 'the time stamp is guarded');
});

test('saving the quote clears only the request the shop saw', () => {
  assert.match(src, /name="cr_seen" value="\$\{changeRequestSeen\(existing\)\}"/, 'the edit form posts what it showed');
  assert.match(src, /change_request = CASE WHEN \$23 THEN change_request END/, 'a newer note survives the save');
  assert.match(src, /WHEN \$23 THEN 'changes'/, 'and the job stays marked as changed');
});

test('a paid quote cannot be edited', () => {
  assert.match(handler, /Number\(q\.paid_amount \|\| 0\) > 0\) return res\.redirect/,
    'once money has moved the quote is not a proposal any more');
});

test('the handler accepts edits on exactly the quotes the page offers them on', () => {
  /* These two rules drifted and it cost money. The page was changed to show
     size boxes on an accepted quote while the handler still read
     `!q.accepted_at` — so the form took the edit, threw the numbers away, stored
     no request, and left Accept and Pay open at the ORIGINAL price. The customer
     saw their change accepted and then paid the old total.

     A form that accepts input and discards it is worse than no form. Both rules
     are now "not paid, not cancelled". */
  assert.match(handler, /const editable = !q\.cancelled_at/);
  assert.doesNotMatch(handler, /const editable = !q\.accepted_at/,
    'gating the handler on acceptance silently discards a real edit');

  const page = src.slice(src.indexOf("app.get('/q/:code'"));
  assert.match(page, /const canEditQty = !paid && !q\.cancelled_at/,
    'and the page must offer them on the same quotes');
});

test('the accepted-quote change request is no longer silently dropped', () => {
  /* The previous handler updated WHERE accepted_at IS NULL, so an accepted
     customer's message matched no row, sent no email and showed no confirmation.
     The form inviting it was rendered for exactly those customers. */
  assert.doesNotMatch(handler, /WHERE code=\$1 AND accepted_at IS NULL/,
    'the UPDATE must not exclude accepted quotes — the form is shown to them');
});

test('an empty submission is not a request', () => {
  assert.match(handler, /if \(!msg && !requested && !withdrawn\) return res\.redirect/,
    'nothing typed and nothing moved must not alert the shop');
});

/* ── Approval ────────────────────────────────────────────────────────────── */

test('saving the quote clears the request', () => {
  /* NULL unless a newer request arrived while the form was open ($23). */
  assert.match(src, /change_request = CASE WHEN \$23 THEN change_request END,\s*requested_items = CASE WHEN \$23 THEN requested_items END/,
    'a handled request must not survive the save, or the shop sees it forever');
});

test('the requested numbers are applied by a click, never on load', () => {
  /* Auto-filling would move the total with nobody having agreed to it — the
     whole reason this is an approval flow and not an edit. */
  assert.match(src, /function applyRequested\(\)/);
  assert.match(src, /onclick="applyRequested\(\)"/,
    'applying must be a deliberate click');
  assert.doesNotMatch(src, /applyRequested\(\);\s*\n\s*bind\(\)/,
    'applyRequested must not be called during page setup');
});

test('the customer page says the total is not final', () => {
  /* Sizes are editable there and nothing recalculates, so the page has to say
     so — otherwise the unchanged total reads as a promise. */
  const page = src.slice(src.indexOf("app.get('/q/:code'"));
  assert.match(page, /does not change until/,
    'the customer must be told the total is confirmed by the shop');
});

test('the size inputs actually post with the change form', () => {
  /* The inputs live in the items table and the form is further down the page,
     joined only by form="changeform" pointing at id="changeform". Nothing about
     the page LOOKS wrong if that id is renamed — the inputs simply stop being
     submitted, and every request arrives as an empty one. This is the wiring
     that has no visible failure. */
  const page = src.slice(src.indexOf("app.get('/q/:code'"));
  assert.match(page, /id="changeform"/, 'the change form must carry the id');
  assert.match(page, /<input form="changeform"[^>]*name="sz_\$\{ix\}_/,
    'per-size inputs must be associated with it');
  assert.match(page, /<input form="changeform"[^>]*name="qty_\$\{ix\}"/,
    'the plain-quantity input must be associated with it');
});

test('the posted field names are the ones the handler reads', () => {
  /* Both ends against the same literal. A rename on one side alone is silent:
     the form submits, the handler reads nothing, and the request is recorded as
     "no change". */
  const page = src.slice(src.indexOf("app.get('/q/:code'"));
  assert.match(page, /name="sz_\$\{ix\}_\$\{escEmail\(sz\)\}"/);
  assert.match(handler, /'sz_' \+ ix \+ '_' \+ sz/);
  assert.match(page, /name="qty_\$\{ix\}"/);
  assert.match(handler, /one\(b\['qty' \+ '_' \+ ix\]\)/);
});

test('sizes stay editable until money has moved, not until acceptance', () => {
  /* Gating on `accepted` made this feature INVISIBLE — every quote in the
     system is accepted, so no customer ever saw a size box. It also blocked the
     change at the exact moment people ask for one: accepting is when somebody
     re-reads their order and notices they need two more XLs.

     Accepting is not paying. Once a deposit lands the job is scheduled and
     blanks may be on order, so that is where a change becomes a conversation
     rather than a form. */
  const page = src.slice(src.indexOf("app.get('/q/:code'"));
  assert.match(page, /const canEditQty = !paid && !q\.cancelled_at/);
  assert.doesNotMatch(page, /const canEditQty = !accepted/,
    'gating on acceptance hides the feature from every quote that has one');
});

test('the change form is offered on an accepted quote too', () => {
  /* It used to be two forms — one before accepting, one after — and the second
     was the only one an accepted customer saw. One form now serves both, since
     the change somebody wants is the same question either way. */
  const page = src.slice(src.indexOf("app.get('/q/:code'"));
  assert.match(page, /\$\{\(paid \|\| q\.cancelled_at\) \? '' : `/,
    'only payment or cancellation removes the change form');
  assert.doesNotMatch(page, /Need a change before we start\?/,
    'the duplicate accepted-only form should be gone, not left dead');
});

test('one() is a module-level helper, reachable from every handler that reads a body', () => {
  /* This nearly shipped broken. `one` was a const declared INSIDE the quote-save
     handler, and the customer change-request endpoint called it from a scope
     that could not see it — a ReferenceError on the first real request, in a
     handler whose source reads perfectly. Same shape as the ${n} that took the
     quote builder down: valid code, wrong scope, invisible until it runs.

     Anchored on the declaration at column 0, because that is the property that
     matters — not that the function exists somewhere. */
  assert.match(src, /^const one = \(v\) => \(Array\.isArray\(v\) \? v\[0\] : v\);$/m,
    'one() must be declared at module level');
  assert.doesNotMatch(src, /^\s+const one = \(v\) =>/m,
    'a local re-declaration shadows the shared helper and invites the same bug back');
});

/* ── The two bugs the first version shipped ──────────────────────────────── */

test('every size the garment is sold in is offered, not just the ones ordered', () => {
  /* First version rendered from size_mix, which only ever held sizes with a
     count above zero. A quote of 100 mediums offered exactly one box, so there
     was no way to ask for two 2XLs. */
  const catalog = { products: [{ id: 12, sizes:
    [{ size: 'S' }, { size: 'M' }, { size: 'L' }, { size: 'XL' }, { size: '2XL' }] }] };
  const item = { product_id: 12, size_mix: { M: 100 } };
  assert.deepStrictEqual(orderedSizeKeys(item, catalog), ['S', 'M', 'L', 'XL', '2XL']);
});

test('sizes come back in catalogue order, not in JSONB order', () => {
  /* THE bug. Postgres JSONB normalises object keys by length then bytewise, so
     a mix written {S,M,L,XL} is read back {L,M,S,XL} — which is what the
     customer saw. The catalogue list is an array and keeps its order. */
  const catalog = { products: [{ id: 12, sizes:
    [{ size: 'S' }, { size: 'M' }, { size: 'L' }, { size: 'XL' }] }] };
  const jsonbScrambled = { product_id: 12, size_mix: { L: 40, M: 30, S: 10, XL: 20 } };
  assert.deepStrictEqual(orderedSizeKeys(jsonbScrambled, catalog), ['S', 'M', 'L', 'XL']);
});

test('with no catalogue the line is still sorted into a sane order', () => {
  /* The catalogue is fetched over the network and can come back empty, and a
     product can be retired out from under an old quote. Falling back to raw
     JSONB order would reproduce the bug exactly where it is hardest to notice. */
  const orphan = { product_id: 999, size_mix: { L: 40, M: 30, S: 10, XL: 20, '2XL': 4 } };
  assert.deepStrictEqual(orderedSizeKeys(orphan, { products: [] }),
    ['S', 'M', 'L', 'XL', '2XL']);
});

test('an unknown size sorts last rather than being dropped', () => {
  const odd = { product_id: 999, size_mix: { M: 2, Tall: 1, S: 3 } };
  assert.deepStrictEqual(orderedSizeKeys(odd, { products: [] }), ['S', 'M', 'Tall']);
});

test('adding a size the order never had reads as 0 to n', () => {
  /* The point of showing every size. The quote had no 2XL, so the diff has to
     report it against zero rather than skip it for being absent from the mix. */
  const items = [{ description: 'Gildan 5000', qty: 100, size_mix: { M: 100 } }];
  const asked = [{ qty: 102, sizes: [{ size: 'M', n: 100 }, { size: '2XL', n: 2 }] }];
  const out = describeRequestedEdits(items, asked);
  assert.deepStrictEqual(out[0].sizes, [{ size: '2XL', was: 0, now: 2 }]);
  assert.strictEqual(out[0].nowQty, 102);
});

test('the requested sizes are stored as an array, never as an object', () => {
  /* An object here would be re-ordered by JSONB on the way to disk and the
     shop would read the diff in a shuffled order. */
  assert.match(handler, /sizes\.push\(\{ size: sz, n \}\)/,
    'the request must be built as an ordered array');
  assert.doesNotMatch(handler, /return \{ qty: total, size_mix:/,
    'storing a size object reintroduces the JSONB ordering bug');
});

test('the diff is driven by the requested array, not by the stored object', () => {
  const fn = String(describeRequestedEdits);
  assert.match(fn, /Array\.isArray\(r\.sizes\)/,
    'order comes from the array; the quote mix is only looked up in');
});

/* ── Live estimate, and the guards that make it safe ─────────────────────── */

const custPage = src.slice(src.indexOf("app.get('/q/:code'"),
                           src.indexOf("app.get(['/q/:code/pay/card'"));

test('the customer payload carries no supplier cost', () => {
  /* THE disclosure risk. jt-catalog.php returns a `cost` field on every
     product — the shop's supplier cost — and the admin form receives the
     catalogue wholesale. This page is public: a customer who opened dev tools
     would read the margin on their own job.

     customerLinePricing rebuilds each line field by field rather than copying,
     so a field added to the catalogue later cannot leak by default. */
  const fn = src.slice(src.indexOf('function customerLinePricing'));
  /* Comments stripped first: this file's own prose explains WHY cost is
     excluded, and matching that would make the check pass by accident on a
     version that leaked it. The assertion is about the code. */
  const body = fn.slice(0, fn.indexOf('\n}\n'))
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(body, /\bcost\b/,
    'customerLinePricing must never read a cost field');
  assert.doesNotMatch(body, /\.\.\.p\b|Object\.assign\(\{\}, p\)|JSON\.parse\(JSON\.stringify\(p\)\)/,
    'the product must be rebuilt field by field, never spread — a spread ships ' +
    'whatever the catalogue adds next');
  assert.match(body, /price: Number\(p\.price\)/, 'only the SELL price is sent');
});

test('the whole catalogue is never serialised into the customer page', () => {
  /* The admin form does `var CAT = ${JSON.stringify(catalog)}`. Doing that here
     would ship cost, every other product, and the methods table to a public
     page. */
  assert.doesNotMatch(custPage, /JSON\.stringify\(catalog\)/,
    'the customer page must serialise only its own scrubbed line payload');
});

test('accepting is refused while a change is pending', () => {
  /* Without this the customer could edit, watch the total move, and accept —
     binding the shop to a figure nobody at the shop had priced. */
  const accept = src.slice(src.indexOf("app.post('/q/:code/accept'"));
  assert.match(accept.slice(0, accept.indexOf('RETURNING')),
    /AND requested_items IS NULL/,
    'the accept UPDATE must require that no request is outstanding');
});

test('paying is refused while a change is pending', () => {
  /* This route charges from the STORED total, which is not what the customer is
     looking at once they have edited. Taking that money is the one failure here
     that costs a refund and an apology. */
  const pay = src.slice(src.indexOf("app.get(['/q/:code/pay/card'"));
  assert.match(pay.slice(0, pay.indexOf('const t = quoteTotals')),
    /if \(q\.requested_items\) return res\.redirect/,
    'the payment route must refuse a quote with an outstanding request');
});

test('the estimate runs the shared engine, not a second copy of the rule', () => {
  /* Two ladders agree until the day one of them is changed. */
  assert.match(custPage, /\$\{quotePricingSource\(\)\}/,
    'the customer page must emit the shared pricing source');
  assert.match(custPage, /priceLine\(\{/, 'and call priceLine, not its own maths');
});

test('the quoted total stays on screen beside the estimate', () => {
  /* The stored figure is what the shop stands behind. Overwriting it would
     leave no record on the page of what was actually quoted. */
  assert.match(custPage, /id="qtotal"/);
  assert.match(custPage, /id="estrow"/);
  assert.match(custPage, /With your changes/,
    'the recalculated figure must be labelled as an estimate');
});

test('the estimate script the browser receives actually parses', () => {
  /* Same trap as the admin form: this script lives inside a template literal,
     so a broken line is just a string to Node and ships silently — the page
     then loads with no recalculation and no error. */
  const open = custPage.indexOf('${canEditQty ? `<script>');
  assert.notStrictEqual(open, -1, 'the estimate script block was not found');
  let js = custPage.slice(custPage.indexOf('<script>', open) + 8,
                          custPage.indexOf('</script>', open));
  /* Server-side interpolations are values at render time; substitute a literal
     so the surrounding control flow can be parsed. Brace MATCHING, not a regex:
     `${JSON.stringify(x.map(i => ({...})))}` contains nested braces, and a
     [^}]* stops at the first one and leaves stray parens behind — which reads
     as a syntax error in code that is perfectly fine. */
  js = js.replace(/\$\{quotePricingSource\(\)\}/,
    'function priceLine(){return {lineTotal:0,addonTotal:0};}');
  let out = '', i = 0;
  while (i < js.length) {
    const k = js.indexOf('${', i);
    if (k === -1) { out += js.slice(i); break; }
    out += js.slice(i, k);
    let depth = 0, j = k + 1;
    for (; j < js.length; j++) {
      if (js[j] === '{') depth++;
      else if (js[j] === '}' && --depth === 0) break;
    }
    out += '0'; i = j + 1;
  }
  assert.doesNotThrow(() => new Function(out));
});
