'use strict';

/* Finished quotes leave the dashboard, the bell and the morning email (owner,
 * 2026-12-23). An expired quote with a change request stayed on the first two
 * for good, and a cancelled job stayed in the third. */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8').replace(/\r\n/g, '\n');

test('one rule: cancelled, or run out unanswered and unpaid, is finished', () => {
  const rule = /const QUOTE_IN_PLAY_SQL = `([^`]+)`/.exec(src)[1].replace(/\s+/g, ' ');
  assert.strictEqual(rule, "cancelled_at IS NULL AND (accepted_at IS NOT NULL OR COALESCE(paid_amount,0) > 0"
    + " OR (status <> 'expired' AND (valid_until IS NULL OR valid_until >= CURRENT_DATE)))");
});

test('every list of change requests, and the morning email, uses it', () => {
  const lists = src.match(/WHERE NULLIF\(btrim\(change_request\), ''\) IS NOT NULL AND [^\n]+/g);
  assert.strictEqual(lists.length, 1, 'one list: the dashboard, the bell and Approvals all read it');
  for (const l of lists) assert.ok(l.includes('${QUOTE_IN_PLAY_SQL}'), l);
  const digest = src.slice(src.indexOf('async function sendDailyDigest('));
  assert.match(digest.slice(0, 6000), /delivered_at IS NULL AND \$\{QUOTE_IN_PLAY_SQL\}/);
});
