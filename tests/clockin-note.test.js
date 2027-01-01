'use strict';

/* The clock-in note is gone (June, 2027-01-01: "clock in and daily tasks should
 * not be mailboxed to me anymore"). What is left of tools/lib/clockin-note.js
 * only recognizes the ones already in Mailbox.
 *
 * Run: node --test tests/*.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const NOTE = require('../tools/lib/clockin-note');
const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

test('clocking in writes nothing to June\'s Mailbox', () => {
  const at = src.indexOf("app.post('/admin/clock/in'");
  const route = src.slice(at, src.indexOf('\n});', at));
  assert.match(route, /INSERT INTO staff_shifts/);
  assert.doesNotMatch(route, /mail_threads|mail_messages|addMailMessage|ClockInNote/);
  assert.doesNotMatch(src, /sendClockInNote/, 'and nothing else sends one');
});

test('the old notes are still recognized by their subject', () => {
  assert.strictEqual(NOTE.dayLabel('2026-10-23'), 'Fri Oct 23');
  assert.strictEqual(NOTE.subjectFor('Eleazar', '2026-10-23'), "Eleazar: today's tasks (Fri Oct 23)");
  const long = NOTE.subjectFor('x'.repeat(500), '2026-10-23');
  assert.ok(long.length <= 120 && long.endsWith(NOTE.subjectTail('2026-10-23')), 'a long name never cuts the date off');
});
