'use strict';
/* The old blue-circle shirt logo and the old navy/red stay gone (rebrand,
   2027-01-01): the logo each page gives Google, the colors in the code, and
   the cutout price sheet customers download. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const pages = fs.readdirSync(PUB, { recursive: true }).map(String).filter((f) => f.endsWith('.html'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('no page gives Google the old logo, and the one it gives exists', () => {
  let seen = 0;
  for (const p of pages) {
    const html = fs.readFileSync(path.join(PUB, p), 'utf8');
    assert.ok(!html.includes('logo-design.jpg'), `${p} still names the old logo`);
    for (const [, f] of html.matchAll(/"logo": ?"https:\/\/www\.jtees\.net\/([^"]+)"/g)) {
      seen += 1;
      assert.ok(fs.existsSync(path.join(PUB, f)), `${p}: ${f} is missing`);
    }
  }
  assert.ok(seen >= 26, `only ${seen} pages name a logo`);
});

test('the old navy, red and blue are in no page and not in the server', () => {
  const OLD = /#0b1f4b|#f0275a|#1848b8|rgba?\(\s*(?:11,\s*31,\s*75|240,\s*39,\s*90|24,\s*72,\s*184)\b/i;
  for (const p of pages) assert.doesNotMatch(fs.readFileSync(path.join(PUB, p), 'utf8'), OLD, p);
  assert.doesNotMatch(read('server.js'), OLD);
});

test('the cutout price sheet carries the brand logo, in the tool that writes it too', () => {
  const head = (s) => s.slice(s.indexOf('  @page{size:letter'), s.indexOf('<p class="intro">'));
  const sheet = head(read('public/downloads/big-head-cutout-pricing.html'));
  assert.ok(sheet.includes('logo-2026-900.png'));
  assert.ok(read('tools/build-cutout-page.js').includes(sheet), 'the sheet and the tool that writes it have drifted apart');
});
