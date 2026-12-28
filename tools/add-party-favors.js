#!/usr/bin/env node
/* Party favors on the quote form (owner, 2026-12-08): photo magnets, the
 * photo sticker sheet, water bottle labels, gable favor boxes and can
 * koozies, each sold as a set at the owner's approved price; and the favor
 * template library (2026-12-09), once the owner approves its prices
 * (tools/lib/party-favors.js APPROVED_LIBRARY). A favor not yet approved is
 * listed and never written.
 *
 *   node tools/add-party-favors.js --vars=<(jtees-env)            # dry run
 *   node tools/add-party-favors.js --vars=<(jtees-env) --apply    # write
 *
 * THE OWNER'S PRICES AND THE MATH: tools/lib/party-favors.js.
 *
 * WHAT IT WRITES, for each favor (the table cover's pattern,
 * tools/add-table-cover.js):
 *   1. A price list (lumise_printings) named for the set, one band that
 *      carries the whole price of a set at any quantity (band CEILING 1000,
 *      the 3in-button shape, tools/add-buttons.js). The four Signs365 favors
 *      are named so server.js SIGNS365_FREIGHT_RE attaches the order's one
 *      $10 Signs365 delivery to them.
 *   2. A quote-only product (active=0, supplier 'shop', published to the
 *      quote form by the designer's jt-catalog.php), price 0 so nothing is
 *      added on top; supplier_cost keeps the set's cost for the margin report.
 * Nothing is shown in the shop or the designer: that is a later step.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { mysqlUrlFrom, mysql, enjson, dejson, sq, encodePrintings } = require('./lib/db');
const PF = require('./lib/party-favors');

/** The price list for a favor, in the shape the quote engine reads. Pure, so the test reads it. */
function favorCalc(key) {
  return { multi: false, type: 'fixed', show_detail: '1',
    values: { front: { 1000: { price: PF.FAVORS[key].price.toFixed(2) } } } };
}

module.exports = { favorCalc };
if (require.main !== module) return;

const argv = process.argv.slice(2);
const APPLY = argv.includes('--apply');
const varsFile = ((argv.find((a) => a.startsWith('--vars=')) || '').split('=').slice(1).join('=') || '')
  .replace(/^~/, process.env.HOME);
const env = varsFile ? JSON.parse(fs.readFileSync(varsFile, 'utf8')) : process.env;
const url = mysqlUrlFrom(env);
if (!url) { console.error('usage: add-party-favors.js --vars=<(jtees-env) [--apply]'); process.exit(2); }

console.log((APPLY ? 'APPLYING' : 'DRY RUN') + '\n');
/* Only the favors whose prices the owner has approved. */
const WRITE = Object.fromEntries(Object.entries(PF.FAVORS).filter(([key]) => PF.isApproved(key)));
const waiting = Object.keys(PF.FAVORS).filter((key) => !PF.isApproved(key));
for (const [key, f] of Object.entries(WRITE)) {
  const cost = PF.costOf(key);
  if (!(f.price > 0) || f.price < cost) { console.error('  !! ' + key + ': price $' + f.price + ' is under the cost $' + cost + ' — refusing'); process.exit(1); }
  console.log('  ' + f.product.padEnd(50) + ('$' + f.price.toFixed(2)).padStart(8) + ' a set (incl. $' + PF.DESIGN_FEE + ' design)   cost $' + cost.toFixed(2) +
    (f.signs365 ? '   + the order\'s $10 Signs365 delivery' : ''));
}

const authorRow = mysql(url, 'SELECT author FROM lumise_products WHERE active=1 LIMIT 1;', { rows: true })[0];
if (!authorRow) { console.error('no active product to take the author from — refusing'); process.exit(1); }

if (waiting.length) console.log('\n  waiting for the owner\'s approval, not written (' + waiting.length + '): ' + waiting.join(', '));

const plan = Object.entries(WRITE).map(([key, f]) => {
  const m = mysql(url, 'SELECT id, active FROM lumise_printings WHERE title=' + sq(f.method) + ';', { rows: true });
  const p = mysql(url, 'SELECT id, active, supplier FROM lumise_products WHERE name=' + sq(f.product) + ';', { rows: true });
  if (m.length > 1 || p.length > 1) { console.error('  !! more than one row named for ' + key + ' — retire the extra by hand first; refusing'); process.exit(1); }
  if (p.length && p[0].supplier !== 'shop') { console.error('  !! "' + f.product + '" (#' + p[0].id + ') is not a shop row — refusing'); process.exit(1); }
  return { key, f, m: m[0] || null, p: p[0] || null };
});
console.log('');
for (const { f, m, p } of plan) {
  console.log('  price list: ' + (m ? 'update #' + m.id : 'create') + '  ' + f.method);
  console.log('  product:    ' + (p ? 'update #' + p.id + ' (active=' + p.active + ', left as it is)' : 'create (quote-only)') + '  ' + f.product);
}
if (!APPLY) { console.log('\n  dry run — pass --apply to write'); process.exit(0); }

const dir = path.join(os.homedir(), 'jtees-backups');
fs.mkdirSync(dir, { recursive: true });
const backup = path.join(dir, 'party-favors-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
fs.writeFileSync(backup, JSON.stringify(plan.map(({ key, m, p }) => ({ key, method: m, product: p })), null, 1));
console.log('\n  backup ' + backup);

let bad = 0;
for (const { key, f, m, p } of plan) {
  const calc = enjson(favorCalc(key));
  let mid;
  if (m) {
    mid = m.id;
    /* The title too: MySQL found the row ignoring case and trailing spaces,
       and the exact name is what attaches the delivery and the all-in price. */
    mysql(url, 'UPDATE lumise_printings SET title=' + sq(f.method) + ', calculate=' + sq(calc) + ', description=' + sq(f.description) + ', updated=NOW() WHERE id=' + Number(mid) + ';');
  } else {
    mysql(url, 'INSERT INTO lumise_printings (title,active,calculate,thumbnail,upload,description,author,created,updated) VALUES (' +
      sq(f.method) + ',1,' + sq(calc) + ",'',''," + sq(f.description) + ',' + sq(authorRow.author) + ',NOW(),NOW());');
    mid = mysql(url, 'SELECT id FROM lumise_printings WHERE title=' + sq(f.method) + ';', { rows: true })[0].id;
  }
  const printings = encodePrintings([mid]);
  const cost = PF.costOf(key).toFixed(2);
  if (p) {
    mysql(url, 'UPDATE lumise_products SET price=0, supplier_cost=' + sq(cost) + ', description=' + sq(f.description) +
      ', printings=' + sq(printings) + ', updated=NOW() WHERE id=' + Number(p.id) + " AND supplier='shop';");
  } else {
    /* The same columns tools/add-table-cover.js writes for a quote-only row. */
    mysql(url, 'INSERT INTO lumise_products (name,description,price,supplier_cost,supplier,stages,attributes,' +
      'printings,thumbnail_url,active,`order`,author,created,updated) VALUES (' +
      sq(f.product) + ',' + sq(f.description) + ",0," + sq(cost) + ",'shop'," +
      sq(enjson({})) + ',' + sq(enjson({})) + ',' + sq(printings) + ",'',0,999," + sq(authorRow.author) + ',NOW(),NOW());');
  }
  const vm = mysql(url, 'SELECT id, title, calculate FROM lumise_printings WHERE id=' + Number(mid) + ';', { rows: true })[0];
  const vp = mysql(url, 'SELECT id, price, printings, supplier FROM lumise_products WHERE name=' + sq(f.product) + ';', { rows: true })[0];
  /* The stored name is what attaches the Signs365 delivery (server.js
     SIGNS365_FREIGHT_RE) and the all-in price (allInMethods): it must be
     exactly the one in tools/lib/party-favors.js. */
  const ok = vm && vp && vm.title === f.method && JSON.stringify((dejson(vm.calculate) || {}).values) === JSON.stringify(favorCalc(key).values) &&
    Number(vp.price) === 0 && vp.printings === printings && vp.supplier === 'shop';
  console.log('  verified ' + key + ': price list #' + (vm && vm.id) + ', product #' + (vp && vp.id) + ' — ' + (ok ? 'match' : 'DO NOT MATCH'));
  if (!ok) bad++;
}
if (bad) process.exit(1);
