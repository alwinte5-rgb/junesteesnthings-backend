'use strict';

/* The occasion toolkit's link on an occasion page: its gold buttons
 * (tools/occasion-pages.js) and its phone bar (tools/page-blocks.js), from
 * the page's `kit` in assets/data/occasion-pages.json ({ occasion, label }).
 *
 * Owner, 2026-12-12: "occasion cards on the front"; plan: "each occasion page
 * links to its own card". Owner, 2026-12-13, the phone bar: "make the best
 * choice for the customer": with the kit on, the bar opens the kit too, since
 * it is the page's main way to order (one design on every item, a price as
 * they build, pay online).
 *
 * The link shows only while the kit itself is on (tools/lib/kit.js KIT_ON,
 * the one switch, which also opens the /kit page; tests/occasion-pages.test.js
 * checks kit.js serves it), so a page never links to a page that answers 404.
 * `preview` shows it anyway, to look at first. It is checked whether shown or
 * not, so a typo fails the build the day it is typed: the occasion must be
 * one the kit asks its own questions for, and the label plain words.
 */

const OCC_RE = /^[a-z0-9]+(-[a-z0-9]+){0,5}$/;

/** { href, label } to draw, null for none. `where` names the page in errors. */
function kitLink(kit, where, opts = {}) {
  if (kit === undefined) return null;
  const KIT = require('./kit');
  if (!kit || typeof kit !== 'object' || !OCC_RE.test(String(kit.occasion)) || !Object.prototype.hasOwnProperty.call(KIT.QUESTIONS, kit.occasion)) {
    throw new Error(`${where}: "kit.occasion" must be an occasion the kit asks its own questions for (tools/lib/kit.js QUESTIONS), got ${JSON.stringify(kit && kit.occasion)}`);
  }
  /* Plain words (escaped again on the way out): letters, numbers, spaces and
     ' & ! - , with at least one letter, single spaces, none at the ends. */
  if (typeof kit.label !== 'string' || !/^[A-Za-z0-9' &!-]{3,30}$/.test(kit.label) || !/[A-Za-z]/.test(kit.label) || kit.label !== kit.label.trim() || / {2}/.test(kit.label)) {
    throw new Error(`${where}: "kit.label" must be 3 to 30 letters, numbers, single spaces and ' & ! -, got ${JSON.stringify(kit.label)}`);
  }
  if (!(KIT.KIT_ON === true || opts.preview)) return null;
  return { href: `/kit?o=${kit.occasion}`, label: kit.label };
}

module.exports = { kitLink };
