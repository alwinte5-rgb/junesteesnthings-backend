'use strict';

/* Kit photos enhanced after payment (tools/lib/kit-enhance.js; owner,
 * 2026-12-13: "yes run enhancer", and "the sizes vary. Just ask for the
 * biggest version and it should fit on the smaller items").
 *
 * What must hold:
 *   - the size asked for is the kit's biggest item, worked out on the server
 *     as on the page, and written on the lead for the enhancer and Ely;
 *   - only the photos sent with the kit go to the enhancer, each to the
 *     designer's own endpoint with the size; a HEIC goes as a JPG, a file kept
 *     raw is left as it is;
 *   - each answer is kept on the photo; a gateway timeout is not a failure; a
 *     build the designer never got is sent once more, then failed; a failure
 *     is reported; nothing is sent past the time given;
 *   - only an enhanced copy in that job's own folder on the designer is shown;
 *   - the server starts it when a paid kit reaches the designer, fetches the
 *     photo from our own folder only, and "Enhance again" is the owner's.
 *
 * Run: node --test tests/kit-enhance.test.js
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../tools/lib/kit-enhance');
const KIT = require('../tools/lib/kit');
const STAFF = require('../tools/lib/staff');

const ROOT = path.join(__dirname, '..');
const SERVER = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const PAGE = fs.readFileSync(path.join(ROOT, 'public/assets/js/kit.js'), 'utf8');
const BASE = 'https://design.jtees.net';
const PH = (id, ext = 'jpg', type = 'image') => `https://res.cloudinary.com/jtees/${type}/upload/v1765/quote_photos/${id}.${ext}`;
const J = (c) => c.repeat(24);

test('the size asked for is the biggest item\'s, on the server as on the page', () => {
  const need = KIT.photoNeed([{ key: 'tee' }, { key: 'yard_sign_24' }, { key: 'stole' }], null);
  assert.deepStrictEqual(need, { key: 'yard_sign_24', label: 'Yard signs, 24 x 18 in, with stake', in: [16.75, 13.5], dpi: 150, px: [2513, 2025] });
  assert.strictEqual(KIT.photoNeed([{ key: 'standee' }, { key: 'banner_6x3' }, { key: 'big_head' }], null).key, 'standee');
  assert.strictEqual(KIT.photoNeed([{ key: 'banner_6x3' }, { key: 'big_head' }], null).key, 'banner_6x3', 'by pixels: 2700 x 2700 at 100 DPI beats 2250 x 2700 at 150');
  assert.strictEqual(KIT.photoNeed([{ key: 'banner_4x2' }, { key: 'big_head' }], null).key, 'big_head', '1800 x 1800 at 100 DPI does not');
  assert.strictEqual(KIT.photoNeed([], null), null);
  assert.strictEqual(KIT.photoNeed([{ key: 'nope' }], null), null);
  const design = { id: 7, kind: 'yard_sign', canvas_in: [24, 18], photo_in: [[10, 8], [20, 15]] };
  assert.deepStrictEqual(KIT.photoNeed([{ key: 'yard_sign' }], design).in, [13.33, 10], 'the design\'s own spot, scaled to the 18 x 12 sign by its tighter side');
  assert.deepStrictEqual(KIT.photoNeed([{ key: 'standee' }], { ...design, kind: 'big_head' }).in, [24, 72], 'a standee keeps its own spot');

  const occ = KIT.occasions(null).find((o) => o.key === 'graduation');
  const order = { occ, design: 'custom', answers: {}, picks: [{ key: 'stole', qty: 1 }, { key: 'yard_sign_24', qty: 1 }],
    priced: { complete: true, total: 1, saving: 0, lines: [] }, photos: [{ url: PH('a'), name: 'a.jpg' }] };
  const text = KIT.leadText(order);
  assert.match(text, /\nPhotos need: 2513 x 2025 px \(Yard signs, 24 x 18 in, with stake, 16\.75 x 13\.5 in at 150 DPI\)\nPhotos \(1\):\na\.jpg: /);
  assert.deepStrictEqual(KIT.leadNeed(text), { px: [2513, 2025], label: 'Yard signs, 24 x 18 in, with stake' });
  assert.deepStrictEqual(KIT.leadPhotos(text, 'jtees'), [{ url: PH('a'), name: 'a.jpg' }], 'the list still reads');
  assert.ok(!/Photos need/.test(KIT.leadText({ ...order, photos: [] })), 'no photos, no size line');
  assert.strictEqual(KIT.leadNeed('Name: Photos need: 1 x 1 px (x, 1 x 1 in at 150 DPI)'), null, 'only a line of its own');
  const brief = KIT.kitBrief(text);
  assert.deepStrictEqual(brief.need, { px: [2513, 2025], label: 'Yard signs, 24 x 18 in, with stake' });
  assert.match(KIT.briefHtml(brief, String), /Photos: about 2513 &times; 2025 px for the biggest item \(Yard signs, 24 x 18 in, with stake\)\.\s+Any smaller one is enhanced automatically once they pay/);
});

test('the page checks once, against the biggest picked item, in the designer\'s words', () => {
  assert.match(PAGE, /function biggest\(\) \{[^]*if \(!best \|\| px > best\.px\) best = /);
  assert.match(PAGE, /'Your photos are checked against your biggest item, the ' \+ b\.p\.label/);
  assert.match(PAGE, /' DPI at the size it will print \(' \+\s+Math\.round\(spot\[0\]\) \+ '" wide\)\. We will enhance it automatically before printing\. For the sharpest result, upload a file at least '/);
  assert.ok(!/data-chk/.test(PAGE), 'no check on each product any more');
  assert.match(PAGE, /function price\(\) \{\n\s+drawChecks\(\);/, 'redrawn as the kit changes');
  assert.match(fs.readFileSync(path.join(ROOT, 'tools/lib/kit-page.js'), 'utf8'), /<div class="kt-pchk" id="kit-photo-check" aria-live="polite"><\/div>/);
});

test('a photo\'s address for the enhancer, and the copies shown', () => {
  assert.strictEqual(E.fetchUrl(PH('a', 'heic')), PH('a', 'jpg'), 'a HEIC as a JPG');
  assert.strictEqual(E.fetchUrl(PH('a', 'png')), PH('a', 'png'));
  assert.strictEqual(E.fetchUrl(PH('a', 'jpg', 'raw')), null, 'a file kept raw is left as it is');
  assert.strictEqual(E.fetchUrl(PH('a', 'pdf')), null, 'a PDF is artwork, not a photo to enlarge');
  assert.strictEqual(E.fetchUrl(PH('a', 'svg')), null);
  const job = J('ab');
  assert.strictEqual(E.cleanCopy(`${BASE}/data/orders/upscaled/kit/${job}/photo.png`, BASE, job), `${BASE}/data/orders/upscaled/kit/${job}/photo.png`);
  for (const bad of [`https://evil.example/data/orders/upscaled/kit/${job}/photo.png`, `${BASE}/data/orders/upscaled/kit/${J('cd')}/photo.png`,
    `${BASE}/data/orders/upscaled/kit/${job}/photo.png.html`, 'javascript:alert(1)', `http://design.jtees.net/data/orders/upscaled/kit/${job}/photo.png`]) {
    assert.strictEqual(E.cleanCopy(bad, BASE, job), '', bad);
  }
  assert.deepStrictEqual(E.readAnswer({ ok: true, status: 'done', result: 'ok', before: [3000, 2000], after: [3000, 2000], note: 'Sharp enough already.' }, BASE, job),
    { status: 'done', result: 'ok', before: [3000, 2000], after: [3000, 2000], note: 'Sharp enough already.' });
  assert.deepStrictEqual(E.readAnswer({ ok: true, status: 'done', result: 'upscaled', url: `${BASE}/data/orders/upscaled/kit/${job}/photo.png`, before: [800, 600], after: [3200, 2400], note: 'Sharpened by AI.' }, BASE, job).url,
    `${BASE}/data/orders/upscaled/kit/${job}/photo.png`);
  assert.deepStrictEqual(E.readAnswer({ ok: true, status: 'done', result: 'upscaled', url: 'https://evil.example/x.png' }, BASE, job), { status: 'failed', note: 'The enhanced copy could not be read.' });
  assert.deepStrictEqual(E.readAnswer({ ok: true, status: 'failed', errors: ['The photo could not be read here.'] }, BASE, job), { status: 'failed', note: 'The photo could not be read here.' });
  assert.deepStrictEqual(E.readAnswer({ ok: true, status: 'working' }, BASE, job), { status: 'working' });
  assert.deepStrictEqual(E.readAnswer({ ok: true, status: 'none' }, BASE, job), { status: 'none' });
  assert.deepStrictEqual(E.readAnswer({ error: 'forbidden' }, BASE, job), { status: 'unknown' });
  assert.deepStrictEqual(E.describe({ status: 'done', result: 'ok', before: [3000, 2000] }), { text: 'Sharp enough for the biggest item (3000 x 2000 px).' });
  assert.deepStrictEqual(E.describe({ status: 'done', result: 'upscaled', url: 'u', before: [800, 600], after: [3200, 2400], note: 'Sharpened by AI.' }),
    { text: 'Enhanced: 800 x 600 px to 3200 x 2400 px. Sharpened by AI.', url: 'u' });
  assert.deepStrictEqual(E.describe({ status: 'failed', note: 'No' }), { text: 'Not enhanced: No.', failed: true });
  assert.deepStrictEqual(E.describe({ status: 'working' }), { text: 'Being enhanced.' });
  assert.strictEqual(E.describe({ status: 'skip' }), null);
  assert.strictEqual(E.describe(undefined), null);
});

/* A paid kit on a fake database, and the designer on a fake fetch. */
function world({ photos, description, answers, now = Date.parse('2026-12-13T12:00:00Z'), until = 0 }) {
  const writes = [], reports = [], calls = [];
  const q = { code: 'KIT123', customer_photos: photos, description };
  const pool = { query: async (sql, params) => {
    if (/SELECT q\.code, q\.customer_photos, s\.description/.test(sql)) return { rows: [q] };
    if (/UPDATE quotes SET customer_photos/.test(sql)) {
      const e = JSON.parse(params[2]);
      writes.push([params[1], e]);
      q.customer_photos = q.customer_photos.map((p) => (p.url === params[1] ? { ...p, enhance: e } : p));
      return { rowCount: 1 };
    }
    throw new Error('unexpected SQL ' + sql.slice(0, 60));
  } };
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const deps = {
    pool, base: BASE, cloud: 'jtees', until, now: () => now,
    photoUrlOk: (u) => /^https:\/\/res\.cloudinary\.com\/jtees\/image\/upload\/v\d+\/quote_photos\/[a-z0-9]+\.(jpg|png|webp)$/.test(u),
    leadPhotos: KIT.leadPhotos, leadNeed: KIT.leadNeed,
    report: (err, where) => reports.push([err.message, where]),
    fetchFile: async (u) => { calls.push(['file', u]); if (/broken/.test(u)) throw new Error('404'); return Buffer.from('jpegbytes'); },
    studioFetch: async (u, init = {}) => {
      calls.push(['designer', init.method || 'GET', u.replace(/job=[0-9a-f]{24}/, 'job=*'), init.body ? [init.body.get('need_w'), init.body.get('need_h')] : null]);
      const a = answers.shift();
      if (a instanceof Error) throw a;
      if (typeof a === 'function') return reply(200, a(u));
      return reply(a[0], a[1]);
    },
  };
  return { q, deps, writes, reports, calls };
}
const lead = (list, need = 'Photos need: 2513 x 2025 px (Yard signs, 24 x 18 in, with stake, 16.75 x 13.5 in at 150 DPI)') =>
  ['Occasion kit: Graduation', 'Design: Design it for me (we make it with them)', 'Kit: 1 x Stoles', 'Kit price shown: $45.00 before tax',
    ...(need ? [need] : []), `Photos (${list.length}):`, ...list.map((u, i) => `p${i}.jpg: ${u}`)].join('\n');

test('a paid kit: each kit photo sent at the biggest item\'s size, its answer kept; the rest set aside', async () => {
  const kitPhotos = [PH('a'), PH('b', 'heic'), PH('c', 'jpg', 'raw')];
  const w = world({
    photos: [{ url: PH('a') }, { url: PH('b', 'heic') }, { url: PH('c', 'jpg', 'raw') }, { url: PH('later') }],
    description: lead(kitPhotos),
    answers: [
      (u) => ({ ok: true, status: 'done', result: 'upscaled', url: `${BASE}/data/orders/upscaled/kit/${/job=([0-9a-f]{24})/.exec(u)[1]}/photo.png`, before: [800, 600], after: [2700, 2025], note: 'Sharpened by AI.' }),
      [200, { ok: true, status: 'done', result: 'ok', before: [4032, 3024], after: [4032, 3024], note: 'Sharp enough already.' }],
    ],
  });
  const n = await E.sweep(w.deps);
  assert.strictEqual(n, 3);
  assert.deepStrictEqual(w.calls.filter((c) => c[0] === 'designer').map((c) => c.slice(1)),
    [['POST', `${BASE}/jt-upscale-photo.php?job=*`, ['2513', '2025']], ['POST', `${BASE}/jt-upscale-photo.php?job=*`, ['2513', '2025']]]);
  assert.deepStrictEqual(w.calls.filter((c) => c[0] === 'file').map((c) => c[1]), [PH('a'), PH('b', 'jpg')], 'the HEIC fetched as a JPG');
  const by = Object.fromEntries(w.q.customer_photos.map((p) => [p.url, p.enhance]));
  assert.strictEqual(by[PH('a')].status, 'done');
  assert.strictEqual(by[PH('a')].result, 'upscaled');
  assert.match(by[PH('a')].url, /^https:\/\/design\.jtees\.net\/data\/orders\/upscaled\/kit\/[0-9a-f]{24}\/photo\.png$/);
  assert.strictEqual(by[PH('a')].url.includes(by[PH('a')].job), true);
  assert.deepStrictEqual([by[PH('b', 'heic')].status, by[PH('b', 'heic')].result], ['done', 'ok']);
  assert.deepStrictEqual(by[PH('c', 'jpg', 'raw')], { status: 'skip', why: 'a very large file, kept as it was sent' });
  assert.deepStrictEqual(by[PH('later')], { status: 'skip', why: 'not sent with the kit' }, 'a file added on the quote page later is not enhanced');
  assert.deepStrictEqual(w.writes.filter(([, e]) => e.status === 'working').map(([u, e]) => [u, e.tries]), [[PH('a'), 1], [PH('b', 'heic'), 1]], 'recorded as sent before the answer');
  assert.deepStrictEqual(w.reports, []);
});

test('a gateway timeout waits; asked later; never heard of: sent once more, then failed and reported', async () => {
  const T0 = Date.parse('2026-12-13T12:00:00Z');
  const w = world({ photos: [{ url: PH('a') }], description: lead([PH('a')]), answers: [[524, null]], now: T0 });
  await E.sweep(w.deps);
  const e1 = w.q.customer_photos[0].enhance;
  assert.deepStrictEqual([e1.status, e1.tries], ['working', 1], 'a gateway timeout is not a failure');
  assert.deepStrictEqual(w.reports, []);

  const again = (now, answers, enhance) => world({ photos: [{ url: PH('a'), enhance }], description: lead([PH('a')]), answers, now });
  let x = again(T0 + 30 * 1000, [], e1);
  assert.strictEqual(await E.sweep(x.deps), 0, 'too soon to ask');
  x = again(T0 + 2 * 60 * 1000, [[200, { ok: true, status: 'working' }]], e1);
  await E.sweep(x.deps);
  assert.strictEqual(x.q.customer_photos[0].enhance.status, 'working', 'still on it');
  x = again(T0 + 2 * 60 * 1000, [[200, { ok: true, status: 'none' }]], e1);
  await E.sweep(x.deps);
  assert.strictEqual(x.q.customer_photos[0].enhance.status, 'working', 'not heard of, but there is time');
  x = again(T0 + 7 * 60 * 1000, [[200, { ok: true, status: 'none' }]], e1);
  await E.sweep(x.deps);
  assert.deepStrictEqual(x.q.customer_photos[0].enhance, { status: 'retry', tries: 1 }, 'lost: once more');
  x = again(T0 + 8 * 60 * 1000, [[524, null]], { status: 'retry', tries: 1 });
  await E.sweep(x.deps);
  const e2 = x.q.customer_photos[0].enhance;
  assert.deepStrictEqual([e2.status, e2.tries], ['working', 2]);
  x = again(T0 + 20 * 60 * 1000, [[200, { ok: true, status: 'none' }]], e2);
  await E.sweep(x.deps);
  assert.deepStrictEqual([x.q.customer_photos[0].enhance.status, x.q.customer_photos[0].enhance.note], ['failed', 'The enhancer never finished it.']);
  assert.match(x.reports[0][0], /never enhanced after 2 tries/);
  x = again(T0, [], { status: 'retry', tries: 2 });
  await E.sweep(x.deps);
  assert.strictEqual(x.q.customer_photos[0].enhance.status, 'failed', 'no third try');
  x = again(T0 + 2 * 60 * 1000, [(u) => ({ ok: true, status: 'done', result: 'resampled', url: `${BASE}/data/orders/upscaled/kit/${e1.job}/photo.png`, before: [500, 400], after: [2513, 2025], note: 'Enlarged smoothly.' })], e1);
  await E.sweep(x.deps);
  assert.deepStrictEqual([x.q.customer_photos[0].enhance.status, x.q.customer_photos[0].enhance.result], ['done', 'resampled'], 'a late answer is collected');
  /* A record with no readable time is asked about, never sent blind (code review: never paid twice). */
  x = again(T0, [[200, { ok: true, status: 'working' }]], { ...e1, at: 'garbled' });
  await E.sweep(x.deps);
  assert.deepStrictEqual([x.q.customer_photos[0].enhance.status, x.calls.filter((c) => c[0] === 'designer').map((c) => c[1])], ['working', ['GET']]);
  x = again(T0, [[200, { ok: true, status: 'none' }]], { ...e1, at: undefined });
  await E.sweep(x.deps);
  assert.deepStrictEqual(x.q.customer_photos[0].enhance, { status: 'retry', tries: 1 }, 'sent again only once the designer says it never got it');
  x = again(T0 + 25 * 60 * 60 * 1000, [new Error('down')], e1);
  await E.sweep(x.deps);
  assert.deepStrictEqual([x.q.customer_photos[0].enhance.status, x.q.customer_photos[0].enhance.note], ['failed', 'The enhancer could not be reached for a day.']);
});

test('refused, a photo that will not fetch, no size on the lead, out of time', async () => {
  let w = world({ photos: [{ url: PH('a') }], description: lead([PH('a')]), answers: [[403, { error: 'forbidden' }]] });
  await E.sweep(w.deps);
  assert.deepStrictEqual([w.q.customer_photos[0].enhance.status, w.q.customer_photos[0].enhance.note], ['failed', 'The enhancer refused it (403).']);
  assert.match(w.reports[0][0], /not enhanced: The enhancer refused it \(403\)/);
  w = world({ photos: [{ url: PH('a') }], description: lead([PH('a')]), answers: [[200, { ok: true, status: 'failed', errors: ['The photo could not be read here.'] }]] });
  await E.sweep(w.deps);
  assert.strictEqual(w.q.customer_photos[0].enhance.note, 'The photo could not be read here.');
  w = world({ photos: [{ url: PH('broken') }], description: lead([PH('broken')]), answers: [] });
  await E.sweep(w.deps);
  assert.deepStrictEqual([w.q.customer_photos[0].enhance.status, w.q.customer_photos[0].enhance.note], ['failed', 'The photo could not be sent to the enhancer.']);
  assert.strictEqual(w.reports.length, 2, 'the fetch error and the failure');
  w = world({ photos: [{ url: PH('doc', 'pdf') }], description: lead([PH('doc', 'pdf')]), answers: [] });
  await E.sweep(w.deps);
  assert.deepStrictEqual(w.q.customer_photos[0].enhance, { status: 'skip', why: 'not a photo the enhancer reads' });
  assert.deepStrictEqual(w.calls, [], 'never fetched or sent');
  w = world({ photos: [{ url: PH('a') }], description: lead([PH('a')], ''), answers: [] });
  await E.sweep(w.deps);
  assert.deepStrictEqual(w.q.customer_photos[0].enhance, { status: 'skip', why: 'the kit named no size' });
  const T = Date.parse('2026-12-13T12:00:00Z');
  w = world({ photos: [{ url: PH('a') }, { url: PH('b') }], description: lead([PH('a'), PH('b')]), answers: [], now: T, until: T - 1 });
  assert.strictEqual(await E.sweep(w.deps), 0, 'nothing sent past the time given');
  assert.deepStrictEqual(w.calls, []);
});

test('kits waiting on the designer never crowd out a newly paid one', async () => {
  let sql = '', params = null;
  await E.candidates({ query: async (q, p) => { sql = q; params = p; return { rows: [] }; } }, Date.parse('2026-12-13T12:00:00Z'));
  assert.match(sql, /OR \(e->'enhance'->>'status' = 'working' AND COALESCE\(e->'enhance'->>'at', ''\) < \$1::text\)\)/);
  assert.deepStrictEqual(params, ['2026-12-13T11:59:00.000Z'], 'sent under a minute ago: not one to see to yet');
  assert.match(sql, /LIMIT 25$/);
});

test('the server: started as a paid kit reaches the designer, photos from our folder only, Enhance again is the owner\'s', () => {
  assert.match(SERVER, /const rows = \[\.\.\.added, \.\.\.released\];\n\s+\/\*[^]*?\*\/\n\s+if \(rows\.length\) kitEnhanceKick\(\);/);
  assert.match(SERVER, /await notifyPart\('auto art', autoArtSweep\(\)\);\n[^]*?kitEnhanceKick\(\);/);
  const kick = SERVER.slice(SERVER.indexOf('function kitEnhanceKick()'), SERVER.indexOf('function kitEnhanceList('));
  assert.match(kick, /if \(kitEnhanceRunning\) return kitEnhanceRunning;/, 'one pass at a time');
  assert.match(kick, /if \(!QPHOTOS\.photoUrlOk\(url, cloud\)\) throw/);
  assert.match(kick, /await fetch\(url, \{ redirect: 'error'/);
  assert.ok(!/studioFetch\(url/.test(kick), 'the studio key never goes to Cloudinary');
  const route = SERVER.slice(SERVER.indexOf("app.post('/admin/quote/:code/photo-enhance'"), SERVER.indexOf('function jobPhotosCard('));
  assert.match(route, /requireAdmin/);
  assert.match(route, /if \(!mayManageDesigns\(\)\) return back\(false/, 'the owner, or a helper with the design back end');
  assert.match(route, /res\.redirect\(`\$\{jobPath\(code\)\}\?/, 'back to the job page this person can open');
  assert.match(route, /if \(!QPHOTOS\.photoUrlOk\(url, QPHOTOS\.cloudName\(\)\)\) return back\(false, 'Unknown photo\.'\);/);
  assert.strictEqual(STAFF.ROUTES['POST /admin/quote/:code/photo-enhance'], 'designs.manage');
  const list = SERVER.slice(SERVER.indexOf('function kitEnhanceList('), SERVER.indexOf("app.post('/admin/quote/:code/photo-enhance'"));
  assert.match(list, /KITENH\.cleanCopy\(d\.url, STUDIO_BASE, p\.enhance\.job\)/, 'a copy shown only from its own folder on the designer');
  assert.match(list, /escEmail\(p\.name \|\| 'photo'\)/);
});
