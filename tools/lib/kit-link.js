'use strict';

/* The occasion toolkit on an occasion page: the kit itself, built in under
 * the hero (tools/lib/kit-page.js embedHtml), its gold buttons
 * (tools/occasion-pages.js) and its phone bar (tools/page-blocks.js), from
 * the page's `kit` in assets/data/occasion-pages.json
 * ({ occasion, label, also? }).
 *
 * Owner, 2026-12-12: "occasion cards on the front"; plan: "each occasion page
 * links to its own card". Owner, 2026-12-13, the phone bar: "make the best
 * choice for the customer". Owner, 2026-12-13 (later): "add this form to all
 * the event pages on my website so they can use it directly without
 * leaving": the kit is part of the page, and its buttons and phone bar jump
 * down to it (#build-kit) rather than opening /kit.
 *
 * It shows only while the kit itself is on (tools/lib/kit.js KIT_ON, the one
 * switch, which also opens the public kit routes the page reads), so a page
 * never carries a kit that answers "not available". `preview` (every block
 * on, tools/occasion-pages.js --preview) and `kitPreview` (staff, at
 * /admin/kit/page/<page>) show it anyway, to look at first. It is checked
 * whether shown or not, so a typo fails the build the day it is typed: every
 * occasion must be one the kit asks its own questions for, and the label
 * plain words.
 */

const OCC_RE = /^[a-z0-9]+(-[a-z0-9]+){0,5}$/;
const ANCHOR = 'build-kit';

/** What to draw, null for none: { href, label, occasion, occasions, staff }.
 *  occasions: the page's own first, then `also`. staff: read the owner-only
 *  routes (a preview while the kit is off, or the staff page). `where` names
 *  the page in errors. */
function kitLink(kit, where, opts = {}) {
  if (kit === undefined) return null;
  const KIT = require('./kit');
  const known = (o) => OCC_RE.test(String(o)) && Object.prototype.hasOwnProperty.call(KIT.QUESTIONS, o);
  if (!kit || typeof kit !== 'object' || !known(kit.occasion)) {
    throw new Error(`${where}: "kit.occasion" must be an occasion the kit asks its own questions for (tools/lib/kit.js QUESTIONS), got ${JSON.stringify(kit && kit.occasion)}`);
  }
  /* Plain words (escaped again on the way out): letters, numbers, spaces and
     ' & ! - , with at least one letter, single spaces, none at the ends. */
  if (typeof kit.label !== 'string' || !/^[A-Za-z0-9' &!-]{3,30}$/.test(kit.label) || !/[A-Za-z]/.test(kit.label) || kit.label !== kit.label.trim() || / {2}/.test(kit.label)) {
    throw new Error(`${where}: "kit.label" must be 3 to 30 letters, numbers, single spaces and ' & ! -, got ${JSON.stringify(kit.label)}`);
  }
  /* The other occasions the page's kit offers beside its own (the grad page:
     prom and senior night), as cards in step 1. */
  const also = kit.also === undefined ? [] : kit.also;
  if (!Array.isArray(also) || also.length > 6 || also.some((o) => !known(o) || o === kit.occasion) || new Set(also).size !== also.length) {
    throw new Error(`${where}: "kit.also" must list up to 6 other occasions the kit asks its own questions for, each once, got ${JSON.stringify(kit.also)}`);
  }
  const extra = Object.keys(kit).filter((k) => !['occasion', 'label', 'also'].includes(k));
  if (extra.length) throw new Error(`${where}: "kit" has only occasion, label and also, got ${extra.join(', ')}`);
  if (!(KIT.KIT_ON === true || opts.preview || opts.kitPreview)) return null;
  return { href: `#${ANCHOR}`, label: kit.label, occasion: kit.occasion, occasions: [kit.occasion, ...also],
    staff: !!opts.kitPreview || KIT.KIT_ON !== true };
}

module.exports = { kitLink, ANCHOR };
