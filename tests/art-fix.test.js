'use strict';
/* "Fix the words" (tools/lib/art-fix.js): the owner retypes words in the final
   art's Affinity SVG and approves her version. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const FIX = require('../tools/lib/art-fix');
const ART = require('../tools/lib/art-pipeline');
const STAFF = require('../tools/lib/staff');

const CLOUD = 'jtees';
const url = (id, ext, kind = 'raw') => `https://res.cloudinary.com/${CLOUD}/${kind}/upload/v1/job_art/${id}.${ext}`;
const SVG = { url: url('frontsvg', 'svg'), name: 'Front.svg', by: 4 };
const PNG = { url: url('frontpng', 'png', 'image'), name: 'Front.png', by: 4 };
const BACK = { url: url('backpng', 'png', 'image'), name: 'Back.png', by: 4 };

test('only an SVG on our art folder can be fixed; pictures are png or jpg there', () => {
  assert.ok(FIX.isSvgFile(SVG, CLOUD, ART));
  assert.ok(!FIX.isSvgFile(PNG, CLOUD, ART));
  assert.ok(!FIX.isSvgFile({ url: 'https://evil.test/job_art/a.svg' }, CLOUD, ART));
  assert.ok(!FIX.isSvgFile({ url: url('x', 'svg').replace('job_art', 'other') }, CLOUD, ART));
  assert.ok(FIX.isPictureFile(PNG, CLOUD, ART) && !FIX.isPictureFile({ url: url('a', 'pdf') }, CLOUD, ART));
  assert.equal(FIX.parseIndex('3'), 3);
  for (const bad of ['', '-1', '1.5', '100', 'x', null, undefined]) assert.equal(FIX.parseIndex(bad), null, String(bad));
});

test('the print file replaces the print file of the same name, else the only picture, else she chooses', () => {
  assert.equal(FIX.pairFor([SVG, BACK, PNG], 0, CLOUD, ART), 2, 'Front.svg pairs with Front.png');
  assert.equal(FIX.pairFor([SVG, PNG], 0, CLOUD, ART), 1);
  assert.equal(FIX.pairFor([SVG, { ...BACK, name: 'other.png' }], 0, CLOUD, ART), 1, 'one picture is the one');
  assert.equal(FIX.pairFor([SVG, BACK, { ...PNG, name: 'Sleeve.png' }], 0, CLOUD, ART), null, 'two others: she must choose, never a silent "add"');
  assert.equal(FIX.pairFor([SVG], 0, CLOUD, ART), -1);
  /* A print-ready PDF, TIFF, PSD, AI or EPS is replaceable too: left on the job, it would be approved with the old words. */
  const PDF = { url: url('frontpdf', 'pdf'), name: 'Front.pdf', by: 4 };
  assert.equal(FIX.pairFor([SVG, PDF], 0, CLOUD, ART), 1, 'the PDF print file is the one');
  assert.equal(FIX.pairFor([SVG, BACK, PDF], 0, CLOUD, ART), 2, 'Front.svg pairs with Front.pdf');
  /* The only print file is chosen for her only when it is a picture: a PDF
     of another name may be another design, or a vector file she would not
     want swapped for a PNG. */
  assert.equal(FIX.pairFor([SVG, { ...PDF, name: 'Back.pdf' }], 0, CLOUD, ART), null, 'a lone PDF of another name: she must choose');
  assert.equal(FIX.pairFor([SVG, PDF, PNG], 0, CLOUD, ART), 2, 'two of his name: the picture is the one hers replaces');
  assert.equal(FIX.pairFor([SVG, PDF, { ...PNG, name: 'Front.tif', url: url('fronttif', 'tif') }], 0, CLOUD, ART), 1, 'none a picture: the first');
  for (const ext of ['pdf', 'tif', 'tiff', 'psd', 'ai', 'eps', 'png', 'jpg']) assert.ok(FIX.isPrintFile({ url: url('a', ext) }, CLOUD, ART), ext);
  for (const ext of ['svg', 'dst', 'pes', 'emb', 'exp', 'zip']) assert.ok(!FIX.isPrintFile({ url: url('a', ext) }, CLOUD, ART), `${ext} is never replaced by a PNG`);
  assert.equal(FIX.pairFor([SVG, { url: url('logo', 'dst'), name: 'Front.dst' }], 0, CLOUD, ART), -1, 'stitches are not a print file her PNG can stand in for');
  assert.equal(FIX.pairFor([{ ...SVG, name: 'Front (fixed).svg' }, PNG], 0, CLOUD, ART), 1, 'a fixed file still pairs');
  assert.equal(FIX.fixedName('Front.png', 'png'), 'Front (fixed).png');
  assert.equal(FIX.fixedName('Front (fixed).svg', 'svg'), 'Front (fixed).svg', 'never "(fixed) (fixed)"');
  assert.ok(!/[<>]/.test(FIX.fixedName('<b>x</b>.png', 'png')));
});

test('changes: word pairs only, cleaned, capped, and at least one real change', () => {
  assert.deepEqual(FIX.cleanChanges(JSON.stringify([{ from: 'GRAUDATE', to: 'GRADUATE' }])), [{ from: 'GRAUDATE', to: 'GRADUATE' }]);
  assert.deepEqual(FIX.cleanChanges(JSON.stringify([{ from: 'a\u0000b', to: 'a  b\n' }, { from: 'x', to: 'x' }])), null,
    'control characters and spacing are cleaned first, so this is no change at all');
  assert.deepEqual(FIX.cleanChanges(JSON.stringify([{ from: 'x', to: 'x' }, { from: 'A', to: '' }])), [{ from: 'A', to: '' }]);
  for (const bad of ['', 'nope', '{}', '[]', '[1]', JSON.stringify([{ from: 1, to: 'a' }]), JSON.stringify(Array(61).fill({ from: 'a', to: 'b' }))]) {
    assert.equal(FIX.cleanChanges(bad), null, bad.slice(0, 30));
  }
  assert.equal(FIX.cleanChanges(JSON.stringify([{ from: 'a', to: 'b'.repeat(500) }]))[0].to.length, 300);
  assert.equal(FIX.changeNote([{ from: 'GRAUDATE', to: 'GRADUATE' }, { from: 'Bye', to: '' }]), 'GRAUDATE → GRADUATE\nBye → (removed)');
});

test('a fix replaces the SVG and its picture, or adds the picture, and keeps what it replaced', () => {
  const svg = { url: url('newsvg', 'svg') }, png = { url: url('newpng', 'png', 'image') };
  const a = FIX.applyFix([SVG, BACK, PNG], { n: 0, replace: 2, svg, png });
  assert.deepEqual(a.files, [svg, BACK, png]);
  assert.deepEqual(a.setAside, [SVG, PNG]);
  const b = FIX.applyFix([SVG], { n: 0, replace: -1, svg, png });
  assert.deepEqual(b.files, [svg, png]);
  assert.deepEqual(b.setAside, [SVG]);
});

test('every other print file named like the SVG has the old words, so it is set aside with the one hers replaces', () => {
  const PDF = { url: url('frontpdf', 'pdf'), name: 'Front.pdf', by: 4 };
  const OLD = { url: url('oldfix', 'png', 'image'), name: 'Front (fixed).png', by: null };
  const DST = { url: url('frontdst', 'dst'), name: 'Front.dst', by: 4 };
  const files = [SVG, BACK, PNG, PDF, DST, OLD];
  assert.deepEqual(FIX.sameNamed(files, 0, CLOUD, ART), [2, 3, 5], 'Front.png, Front.pdf and an earlier fix; never stitches or Back');
  assert.deepEqual(FIX.alsoFor(files, 0, 2, CLOUD, ART), [3, 5]);
  assert.deepEqual(FIX.alsoFor(files, 0, -1, CLOUD, ART), [2, 3, 5], '"Nothing": all of them go as hers is added');
  assert.deepEqual(FIX.alsoFor([SVG, BACK], 0, 1, CLOUD, ART), []);
  /* A layered or vector master of the same name (PSD, AI, EPS) is never taken
     off on its own: production may print or edit from it. */
  const PSD = { url: url('frontpsd', 'psd'), name: 'Front.psd', by: 4 };
  const AI = { url: url('frontai', 'ai'), name: 'Front.ai', by: 4 };
  const EPS = { url: url('fronteps', 'eps'), name: 'Front.eps', by: 4 };
  const masters = [SVG, PNG, PSD, AI, EPS, PDF];
  assert.deepEqual(FIX.sameNamed(masters, 0, CLOUD, ART), [1, 5], 'only the flat exports: Front.png and Front.pdf');
  assert.deepEqual(FIX.alsoFor(masters, 0, 1, CLOUD, ART), [5]);
  assert.deepEqual(FIX.applyFix(masters, { n: 0, replace: 1, svg: { url: 'x.svg' }, png: { url: 'x.png' }, also: FIX.alsoFor(masters, 0, 1, CLOUD, ART) }).files,
    [{ url: 'x.svg' }, { url: 'x.png' }, PSD, AI, EPS], 'the masters stay on the job');
  assert.equal(FIX.pairFor([SVG, PSD], 0, CLOUD, ART), null, 'a lone master of his name is not chosen for her: she must choose');
  assert.equal(FIX.pairFor([SVG, EPS, PNG], 0, CLOUD, ART), 2, 'his PNG, not his EPS');
  assert.equal(FIX.isPrintFile(PSD, CLOUD, ART) && !FIX.isExportFile(PSD, CLOUD, ART) && FIX.isExportFile(PDF, CLOUD, ART), true,
    'a master can still be chosen by hand; it is just never taken on its own');
  const svg = { url: url('newsvg', 'svg') }, png = { url: url('newpng', 'png', 'image') };
  const a = FIX.applyFix(files, { n: 0, replace: 2, svg, png, also: [3, 5] });
  assert.deepEqual(a.files, [svg, BACK, png, DST], 'hers in Front.png\'s place; the PDF and the old fix gone');
  assert.deepEqual(a.setAside, [SVG, PNG, PDF, OLD], 'each kept for the History');
  const b = FIX.applyFix([SVG, PNG], { n: 0, replace: -1, svg, png, also: [1] });
  assert.deepEqual(b.files, [svg, png]);
  assert.deepEqual(b.setAside, [SVG, PNG]);
  /* What the page says it showed her: a short list of short strings. */
  assert.deepEqual(FIX.parseAlsoWas('', 30), []);
  assert.deepEqual(FIX.parseAlsoWas(undefined, 30), []);
  assert.deepEqual(FIX.parseAlsoWas(JSON.stringify([PDF.url]), 30), [PDF.url]);
  for (const bad of ['nope', '{}', '[1]', JSON.stringify(Array(31).fill('a')), JSON.stringify(['x'.repeat(401)]), 'x'.repeat(20001), ['a']]) {
    assert.equal(FIX.parseAlsoWas(bad, 30), null, String(bad).slice(0, 30));
  }
});

test('font requests: real names only, generic ones dropped, weights in hundreds', () => {
  assert.deepEqual(FIX.fontQuery({ n: "'Montserrat-Bold'|Montserrat|sans-serif", w: '700', i: '0' }),
    { names: ['Montserrat-Bold', 'Montserrat'], weight: 700, italic: 0 });
  assert.deepEqual(FIX.fontQuery({ n: 'Jimmy Script' }), { names: ['Jimmy Script'], weight: 400, italic: 0 });
  for (const q of [{}, { n: '' }, { n: 'serif' }, { n: 'a<b' }, { n: 'x', w: '750' }, { n: 'x', w: '1000' }, { n: 'a|b|c|d|e' },
    { n: ['x'] }, { n: 'x'.repeat(500) }]) {
    assert.equal(FIX.fontQuery(q), null, JSON.stringify(q).slice(0, 40));
  }
  assert.equal(FIX.customMatch(['JimmyScript-Regular', 'Jimmy Script'], ['Freshman', 'Jimmy Script']), 'Jimmy Script');
  assert.equal(FIX.customMatch(['PLBarnumBlock'], ['PL Barnum Block']), 'PL Barnum Block');
  assert.equal(FIX.customMatch(['Arial'], ['Freshman']), null);
  /* Pro and Std name their own fonts: 'Bebas Neue Pro' is never drawn from the upload 'Bebas Neue' with no warning. */
  assert.equal(FIX.customMatch(['BebasNeuePro-Regular', 'Bebas Neue Pro'], ['Bebas Neue']), null);
  assert.equal(FIX.customMatch(['MinionStd-Regular'], ['Minion Pro']), null);
  assert.equal(FIX.customMatch(['MinionPro-Regular'], ['Minion Pro']), 'Minion Pro', 'the same Pro font still matches');
  assert.equal(FIX.customMatch(['ArialMT'], ['Arial']), 'Arial', 'MT is only the PostScript name');
  /* Only a matching pair of quotes is taken off: a real name may end in an apostrophe. */
  assert.deepEqual(FIX.fontQuery({ n: "Wizards'" }).names, ["Wizards'"]);
  assert.deepEqual(FIX.fontQuery({ n: '"Wizards\'"|\'Jimmy Script\'' }).names, ["Wizards'", 'Jimmy Script']);
  /* A stray quote at either end (a hand-edited file) still finds the font. */
  assert.deepEqual(FIX.fontQuery({ n: "'Jimmy Script" }).names, ['Jimmy Script']);
  assert.deepEqual(FIX.fontQuery({ n: 'Jimmy Script"' }).names, ['Jimmy Script']);
  assert.deepEqual(FIX.fontQuery({ n: '"Wizards\'' }).names, ["Wizards'"], 'an opening double quote goes, the apostrophe that is the name stays');
  for (const n of ["'", '"', "''"]) assert.equal(FIX.fontQuery({ n }), null, n);
  /* Real names on the designer's Fonts page (named on core's admin, which checks nothing). */
  for (const n of ["Wizards' Magic", 'IMPOS+30', 'HBM Razed Bold (personal use only)', 'Birds of Paradise ∏ PERSONAL USE ONLY']) {
    assert.deepEqual(FIX.fontQuery({ n }), { names: [n], weight: 400, italic: 0 }, n);
  }
  for (const n of ['a"b', 'a\\b', 'a\u0001b']) assert.equal(FIX.fontQuery({ n }), null, JSON.stringify(n));
  assert.deepEqual(FIX.fontQuery({ n: '\u{1F393}'.repeat(100) }).names[0].length, 200, '100 emoji are 100 characters');
  assert.equal(FIX.fontQuery({ n: '\u{1F393}'.repeat(101) }), null);
  /* Google is never asked for a different font: Pro, Std, MT and PS name their own fonts. */
  for (const n of ['BebasNeuePro-Regular', 'Bebas Neue Pro', 'HelveticaNeueLTStd-Bd', 'ArialMT', 'MinionPro']) {
    const fams = FIX.googleFamilies([n]);
    assert.ok(!fams.some((f) => /^(Bebas Neue|Bebas|Arial|Minion|Helvetica Neue LT)$/i.test(f)), `${n} -> ${fams.join(', ')}`);
  }
  assert.deepEqual(FIX.googleFamilies(['AlfaSlabOne-Regular']).slice(0, 3), ['AlfaSlabOne Regular', 'AlfaSlabOne', 'Alfa Slab One']);
  assert.ok(FIX.googleFamilies(['Montserrat-Bold']).includes('Montserrat'));
  assert.equal(FIX.googleCssUrl('Alfa Slab One', 400, 0), 'https://fonts.googleapis.com/css2?family=Alfa+Slab+One:ital,wght@0,400');
  assert.equal(FIX.fontUrlFromCss("src: url(https://fonts.gstatic.com/s/montserrat/v31/abc.ttf) format('truetype');"),
    'https://fonts.gstatic.com/s/montserrat/v31/abc.ttf');
  assert.equal(FIX.fontUrlFromCss('src: url(https://evil.test/a.ttf)'), null, 'only Google\'s font host');
  assert.equal(FIX.fontMime(Buffer.from('wOF2' + '\0'.repeat(20), 'latin1')), 'font/woff2');
  assert.equal(FIX.fontMime(Buffer.from('\u0000\u0001\u0000\u0000' + '\0'.repeat(20), 'latin1')), 'font/ttf');
  assert.equal(FIX.fontMime(Buffer.from('<html>' + ' '.repeat(20))), null);
});

test('every fix route is the design back end\'s in the route table', () => {
  for (const k of ['GET /admin/quote/:code/art/fix/:n', 'GET /admin/quote/:code/art/fix/:n/source', 'POST /admin/quote/:code/art/fix/:n',
    'GET /admin/art-fix/font', 'GET /admin/art-fix.js']) {
    assert.equal(STAFF.ROUTES[k], 'designs.manage', k);
    assert.equal(STAFF.mayUseRoute({ kind: 'staff', id: 4, perms: { 'art.work': 'on', 'art.request': 'on' } }, k.split(' ')[0], k.split(' ')[1]), false, k);
    assert.equal(STAFF.mayUseRoute({ kind: 'staff', id: 4, perms: { 'designs.manage': 'on' } }, k.split(' ')[0], k.split(' ')[1]), true, k);
  }
});

test('the Artwork card offers Fix the words only to the owner, on submitted art, for an SVG, by its stored place', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const card = src.slice(src.indexOf('async function jobArtCard('), src.indexOf('const artBack ='));
  assert.match(card, /owner && st === 'submitted' && ART_FIX\.isSvgFile\(f, cloud, ART\)\s*\? `<a class="btn" href="\/admin\/quote\/\$\{escEmail\(q\.code\)\}\/art\/fix\/\$\{a\.files\.indexOf\(f\)\}">Fix the words<\/a>`/);
  assert.match(card, /Text as curves<\/b> off\), so June can fix a word herself/, 'the designer is asked for the SVG');
  assert.match(card, /name="remove" value="\$\{a\.files\.indexOf\(f\)\}"/, 'Remove names the stored place too, never the filtered one');
  assert.match(src, /require\('\.\/tools\/lib\/art-fix'\)\.registerArtFix\(app, \{/);
  assert.ok(src.indexOf("registerArtFix(app") < src.indexOf('// ─── 404 catch-all'), 'registered before the catch-all');
});

/* ── Routes, with a fake app and database ───────────────────────────────── */
function setup({ owner = true, row = null, fetchImpl, studio, approve, clock, connect, recheckWaitMs } = {}) {
  const routes = new Map();
  const app = { get(p, ...h) { routes.set('GET ' + p, h); }, post(p, ...h) { routes.set('POST ' + p, h); } };
  const sql = [], notes = [], logs = [], approvals = [];
  const state = { row: row && JSON.parse(JSON.stringify(row)) };
  const pool = {
    query: async (q, args) => { sql.push([q, args]); return { rows: state.row ? [state.row] : [] }; },
    connect: connect || (async () => ({
      query: async (q, args) => {
        sql.push([q, args]);
        if (/^SELECT/.test(q.trim())) return { rows: state.row ? [state.row] : [] };
        if (/^UPDATE art_requests/.test(q.trim())) { state.row.files = JSON.parse(args[1]); state.row.events = state.row.events.concat(JSON.parse(args[2])); }
        return { rows: [] };
      },
      release() {},
    })),
  };
  const admin = () => {};
  FIX.registerArtFix(app, {
    requireAdmin: admin, isOwner: () => owner, adminPage: (_t, b) => b, pageHeader: (t) => `<h1>${t}</h1>`, esc: (s) => String(s).replace(/[<>&"']/g, ''),
    pool, studioFetch: studio || (async () => { throw new Error('offline'); }), STUDIO_BASE: 'https://design.test', ART,
    cloudName: () => CLOUD, jobPath: (c) => `/admin/production/${c}`, notifyAdd: async (l) => { notes.push(...l); },
    logActivity: (...a) => logs.push(a), actor: () => ({ kind: 'owner' }), QUOTE_CODE_RE: /^[A-Z0-9]{6,12}$/,
    uploadFn: 'function jtCldUpload(){}', uploadMax: 10 * 1024 * 1024, fetch: fetchImpl || (async () => { throw new Error('no net'); }),
    pageJs: () => '/* page */', now: clock || (() => 1767225600000), recheckWaitMs,
    approve: async (code) => {
      approvals.push(code);
      if (approve) return approve(code, state);
      state.row.status = 'approved';
      return { ok: true, msg: 'Final art approved.' };
    },
  });
  return { routes, admin, sql, notes, logs, state, approvals };
}
function res() {
  return { code: 200, body: null, headers: {}, to: null,
    status(c) { this.code = c; return this; }, send(b) { this.body = b; return this; }, json(b) { this.body = b; return this; },
    set(k, v) { this.headers[k] = v; return this; }, redirect(u) { this.code = 302; this.to = u; return this; } };
}
const submitted = () => ({ status: 'submitted', files: [SVG, BACK, PNG], assigned_to: null,
  events: [{ action: 'request', by: null }, { action: 'submit', by: 4 }] });
const call = async (s, key, req) => { const h = s.routes.get(key); assert.equal(h[0], s.admin, `${key} signs in first`); const r = res(); await h[h.length - 1](req, r); return r; };

test('a helper is refused every fix route before anything is read', async () => {
  const s = setup({ owner: false, row: submitted() });
  for (const [key, req] of [
    ['GET /admin/art-fix.js', {}], ['GET /admin/art-fix/font', { query: { n: 'Arial' } }],
    ['GET /admin/quote/:code/art/fix/:n/source', { params: { code: 'ABC123', n: '0' } }],
    ['GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } }],
    ['POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' }, body: {} }]]) {
    const r = await call(s, key, req);
    assert.equal(r.code, 403, key);
  }
  assert.equal(s.sql.length, 0, 'no query ran');
});

test('the page opens only for submitted art and an SVG, and carries no raw HTML from the file names', async () => {
  const s = setup({ row: submitted() });
  const ok = await call(s, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'abc123', n: '0' } });
  assert.equal(ok.code, 200);
  assert.match(ok.body, /<option value="2" selected>Front\.png<\/option>/, 'Front.png is chosen to be replaced');
  assert.match(ok.body, /"source":"\/admin\/quote\/ABC123\/art\/fix\/0\/source"/);
  assert.match(ok.body, /<script src="\/admin\/art-fix\.js\?v=[0-9a-f]{10}"><\/script>/);
  assert.equal(ok.headers['Cache-Control'], 'private, no-store');
  const png = await call(s, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '2' } });
  assert.match(png.to, /art_err=.*SVG/, 'a picture cannot be opened as text');
  s.state.row.status = 'approved';
  const late = await call(s, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } });
  assert.match(late.to, /art_err=.*waiting%20for%20you/);
  const evil = setup({ row: { ...submitted(), files: [{ ...SVG, name: '</script><script>alert(1)</script>.svg' }, PNG] } });
  const page = await call(evil, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } });
  const cfg = page.body.slice(page.body.indexOf('id="artfix-cfg">'), page.body.indexOf('</script>', page.body.indexOf('id="artfix-cfg">')));
  assert.ok(!cfg.includes('</script'), 'a file name cannot close the config script');
  assert.ok(cfg.includes('\\u003c/script>'));
});

test('the SVG goes to the page as plain text that cannot run on this site, and only within 10 MB', async () => {
  const fetched = [];
  const s = setup({ row: submitted(), fetchImpl: async (u) => { fetched.push(u); return new Response('<svg xmlns="http://www.w3.org/2000/svg"/>'); } });
  const r = await call(s, 'GET /admin/quote/:code/art/fix/:n/source', { params: { code: 'ABC123', n: '0' } });
  assert.equal(r.code, 200);
  assert.deepEqual(fetched, [SVG.url], 'it reads the stored file, nothing the request names');
  assert.equal(r.headers['Content-Type'], 'text/plain; charset=utf-8');
  assert.match(r.headers['Content-Security-Policy'], /sandbox/);
  assert.equal(r.headers['X-Content-Type-Options'], 'nosniff');
  const big = setup({ row: submitted(), fetchImpl: async () => new Response('x', { headers: { 'content-length': String(11 * 1024 * 1024) } }) });
  assert.equal((await call(big, 'GET /admin/quote/:code/art/fix/:n/source', { params: { code: 'ABC123', n: '0' } })).code, 413);
  const down = setup({ row: submitted(), fetchImpl: async () => new Response('no', { status: 500 }) });
  assert.equal((await call(down, 'GET /admin/quote/:code/art/fix/:n/source', { params: { code: 'ABC123', n: '0' } })).code, 502);
  const none = setup({ row: { ...submitted(), status: 'changes' } });
  assert.equal((await call(none, 'GET /admin/quote/:code/art/fix/:n/source', { params: { code: 'ABC123', n: '0' } })).code, 409);
});

const TTF = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(40)]);
test('fonts: the designer\'s own first, then Google; missing is 404, an outage is 502', async () => {
  const asked = [];
  const studio = async (u) => {
    asked.push(u);
    if (u.endsWith('/jt-fonts.php')) return new Response(JSON.stringify({ fonts: [{ name: 'Jimmy Script' }, { name: 'bad<name' }] }));
    return new Response(TTF);
  };
  const google = [];
  const fetchImpl = async (u) => {
    google.push(u);
    if (u.includes('family=Montserrat:')) return new Response("src: url(https://fonts.gstatic.com/s/m/v1/a.ttf) format('truetype');");
    if (u.startsWith('https://fonts.gstatic.com/')) return new Response(TTF);
    return new Response('', { status: 400 });
  };
  const s = setup({ studio, fetchImpl });
  const own = await call(s, 'GET /admin/art-fix/font', { query: { n: 'JimmyScript-Regular|Jimmy Script', w: '400' } });
  assert.equal(own.code, 200);
  assert.equal(own.headers['Content-Type'], 'font/ttf');
  assert.equal(asked[1], 'https://design.test/jt-fonts.php?name=Jimmy%20Script');
  assert.equal(google.length, 0, 'an uploaded font never goes to Google');
  const g = await call(s, 'GET /admin/art-fix/font', { query: { n: 'Montserrat-Bold|Montserrat', w: '700' } });
  assert.equal(g.code, 200);
  assert.ok(google.some((u) => u.endsWith('family=Montserrat:ital,wght@0,700')));
  const miss = await call(s, 'GET /admin/art-fix/font', { query: { n: 'Arial' } });
  assert.equal(miss.code, 404);
  assert.equal((await call(s, 'GET /admin/art-fix/font', { query: { n: 'a<b' } })).code, 400);
  const down = setup({ studio: async () => new Response('', { status: 503 }) });
  assert.equal((await call(down, 'GET /admin/art-fix/font', { query: { n: 'Jimmy Script' } })).code, 502,
    'the designer being down never reads as a missing font');
  const gdown = setup({ studio, fetchImpl: async () => new Response('', { status: 500 }) });
  assert.equal((await call(gdown, 'GET /admin/art-fix/font', { query: { n: 'Arial' } })).code, 502);
  /* Bold or italic text that only matched the family on the Fonts page: Google's real face first, else the
     regular file marked approximate (the page then declares it regular and says so). */
  const boldAsked = [];
  const bold = setup({
    studio: async (u) => (u.endsWith('/jt-fonts.php') ? new Response(JSON.stringify({ fonts: [{ name: 'Montserrat' }, { name: 'Jimmy Script' }, { name: 'Freshman Bold' }] })) : new Response(TTF)),
    fetchImpl: async (u) => { boldAsked.push(u); return u.includes('family=Montserrat:') ? new Response("src: url(https://fonts.gstatic.com/s/m/v1/b.ttf) format('truetype');")
      : u.startsWith('https://fonts.gstatic.com/') ? new Response(TTF) : new Response('', { status: 400 }); },
  });
  const mb = await call(bold, 'GET /admin/art-fix/font', { query: { n: 'Montserrat-Bold|Montserrat', w: '700' } });
  assert.equal(mb.code, 200);
  assert.equal(mb.headers['X-Font-From'], 'Montserrat');
  assert.ok(boldAsked.some((u) => u.endsWith('family=Montserrat:ital,wght@0,700')), 'the real bold came from Google');
  assert.equal(mb.headers['X-Font-Approx'], undefined);
  const jb = await call(bold, 'GET /admin/art-fix/font', { query: { n: 'JimmyScript-Bold|Jimmy Script', w: '700' } });
  assert.equal(jb.code, 200);
  assert.equal(jb.headers['X-Font-Approx'], '1', 'only the regular file exists: sent, and marked approximate');
  const ji = await call(bold, 'GET /admin/art-fix/font', { query: { n: 'Jimmy Script', w: '400', i: '1' } });
  assert.equal(ji.headers['X-Font-Approx'], '1', 'italic too');
  const fb = await call(bold, 'GET /admin/art-fix/font', { query: { n: 'FreshmanBold|Freshman', w: '700' } });
  assert.equal(fb.code, 200);
  assert.equal(fb.headers['X-Font-Approx'], undefined, 'an upload named after the exact face is that face');
  const jr = await call(bold, 'GET /admin/art-fix/font', { query: { n: 'JimmyScript-Regular|Jimmy Script', w: '400' } });
  assert.equal(jr.headers['X-Font-Approx'], undefined, 'regular text gets the file as it is');
  const notFont = setup({ studio: async (u) => (u.endsWith('.php') ? new Response(JSON.stringify({ fonts: [{ name: 'X' }] })) : new Response('<html>not a font</html>')) });
  assert.equal((await call(notFont, 'GET /admin/art-fix/font', { query: { n: 'X' } })).code, 502, 'a page in place of a font is refused');
});

test('fonts: a Google font in hand is never held up long by a slow designer site, and stands in when her upload cannot be sent', async () => {
  let t = 1767225600000;
  let mode = 'ok';
  let list = [{ name: 'Jimmy Script' }];
  const studio = (u) => {
    if (mode === 'hang') return new Promise(() => {});
    if (u.endsWith('/jt-fonts.php')) return Promise.resolve(new Response(JSON.stringify({ fonts: list })));
    return Promise.resolve(mode === 'filebroken' ? new Response('', { status: 500 }) : new Response(TTF));
  };
  /* Google's file is told apart from the designer's by its bytes. */
  const GTTF = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(40, 7)]);
  const fetchImpl = async (u) => {
    if (u.includes('family=Brandon:')) return new Response("src: url(https://fonts.gstatic.com/s/b/v1/b.ttf) format('truetype');");
    if (u.startsWith('https://fonts.gstatic.com/')) return new Response(GTTF);
    return new Response('', { status: 400 });
  };
  /* A wait of 1 s, so "waited" (at least 0.9 s) and "did not wait" (under
     0.9 s) stay far apart even on a slow machine. */
  const WAIT = 1000;
  const s = setup({ clock: () => t, studio, fetchImpl, recheckWaitMs: WAIT });
  assert.equal((await call(s, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } })).headers['X-Font-From'], 'Brandon', 'cached from Google');
  /* The designer site stops answering: the cached copy is sent after the short wait. */
  mode = 'hang';
  t += 6000;
  let started = Date.now();
  const slow = await call(s, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } });
  const took = Date.now() - started;
  assert.equal(slow.code, 200);
  assert.equal(slow.headers['X-Font-From'], 'Brandon', 'the cached Google font');
  assert.ok(Buffer.from(slow.body).equals(GTTF), 'its bytes, whole');
  assert.ok(took >= WAIT - 100 && took < 5000, `waited the short wait, not the 8 s timeout: ${took} ms`);
  /* For a minute after, an open no longer waits for the list at all. */
  t += 6000;
  started = Date.now();
  const next = await call(s, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } });
  assert.equal(next.code, 200);
  assert.ok(Buffer.from(next.body).equals(GTTF), 'the cached Google font again');
  assert.ok(Date.now() - started < WAIT - 100, `sent without waiting again: ${Date.now() - started} ms`);
  /* She uploads Brandon, but the designer cannot send its file just now: the Google copy, not an error. */
  const s2 = setup({ clock: () => t, studio, fetchImpl, recheckWaitMs: 50 });
  mode = 'ok';
  await call(s2, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } });
  list = [{ name: 'Jimmy Script' }, { name: 'Brandon' }];
  mode = 'filebroken';
  t += 6000;
  const g = await call(s2, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } });
  assert.equal(g.code, 200, 'never a 502 while a good copy is in hand');
  assert.ok(Buffer.from(g.body).equals(GTTF), 'the Google copy\'s bytes');
  assert.equal(g.headers['Cache-Control'], 'private, no-store', 'the Google copy, still not kept by the browser');
  /* Once her file can be sent, it is the one used. */
  mode = 'ok';
  t += 6000;
  assert.equal((await call(s2, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } })).headers['Cache-Control'], 'private, max-age=3600');
});

test('fonts: the designer\'s site down, or a listed font it cannot send, never stops a Google font', async () => {
  const gfetch = async (u) => (u.includes('family=Montserrat:') ? new Response("src: url(https://fonts.gstatic.com/s/m/v1/a.ttf) format('truetype');")
    : u.startsWith('https://fonts.gstatic.com/') ? new Response(TTF) : new Response('', { status: 400 }));
  const down = setup({ studio: async () => new Response('', { status: 503 }), fetchImpl: gfetch });
  assert.equal((await call(down, 'GET /admin/art-fix/font', { query: { n: 'Montserrat' } })).code, 200, 'Google fonts work while the designer is down');
  assert.equal((await call(down, 'GET /admin/art-fix/font', { query: { n: 'Jimmy Script' } })).code, 502,
    'a font Google lacks, with the designer down, is an outage: it may be one of hers');
  const slow = setup({ studio: async () => { throw new Error('timeout'); }, fetchImpl: gfetch });
  assert.equal((await call(slow, 'GET /admin/art-fix/font', { query: { n: 'Montserrat' } })).code, 200, 'a timeout too');
  /* Listed, but the designer answers 404 for its file (gone from the volume). */
  const gone = setup({
    studio: async (u) => (u.endsWith('/jt-fonts.php') ? new Response(JSON.stringify({ fonts: [{ name: 'Montserrat' }, { name: 'Lost Script' }] }))
      : new Response('{"error":"not found"}', { status: 404 })),
    fetchImpl: gfetch,
  });
  const m = await call(gone, 'GET /admin/art-fix/font', { query: { n: 'Montserrat' } });
  assert.equal(m.code, 200, 'Google is asked instead');
  assert.equal(m.headers['X-Font-From'], 'Montserrat');
  assert.equal((await call(gone, 'GET /admin/art-fix/font', { query: { n: 'Lost Script' } })).code, 404, 'and with no Google copy it is missing, not an outage');
});

test('fonts: a bold text drawn from the regular file is a stand-in, kept seconds, and the real face is used once added', async () => {
  let t = 1767225600000;
  let list = [{ name: 'Jimmy Script' }];
  const asked = [];
  const s = setup({
    clock: () => t,
    studio: async (u) => { asked.push(u); return u.endsWith('/jt-fonts.php') ? new Response(JSON.stringify({ fonts: list })) : new Response(TTF); },
    fetchImpl: async () => new Response('', { status: 400 }),
  });
  const q = { query: { n: 'JimmyScript-Bold|Jimmy Script', w: '700' } };
  const first = await call(s, 'GET /admin/art-fix/font', q);
  assert.equal(first.headers['X-Font-Approx'], '1');
  assert.equal(first.headers['Cache-Control'], 'private, no-store', 'the browser does not keep a stand-in');
  list = [{ name: 'Jimmy Script' }, { name: 'Jimmy Script Bold' }];
  t += 6000;
  const again = await call(s, 'GET /admin/art-fix/font', q);
  assert.equal(again.headers['X-Font-Approx'], undefined, 'the bold she added is the face sent now');
  assert.equal(again.headers['X-Font-From'], encodeURIComponent('Jimmy Script Bold'));
  assert.equal(again.headers['Cache-Control'], 'private, max-age=3600');
});

test('fonts: a Google font gives way to the designer\'s own upload of that face, and is never kept by the browser', async () => {
  let t = 1767225600000;
  let list = [{ name: 'Jimmy Script' }];
  const studio = async (u) => (u.endsWith('/jt-fonts.php') ? new Response(JSON.stringify({ fonts: list })) : new Response(TTF));
  const fetchImpl = async (u) => {
    if (u.includes('family=Brandon:')) return new Response("src: url(https://fonts.gstatic.com/s/b/v1/b.ttf) format('truetype');");
    if (u.startsWith('https://fonts.gstatic.com/')) return new Response(TTF);
    return new Response('', { status: 400 });
  };
  const s = setup({ clock: () => t, studio, fetchImpl });
  const g = await call(s, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } });
  assert.equal(g.headers['X-Font-From'], 'Brandon');
  assert.equal(g.headers['Cache-Control'], 'private, no-store', 'the browser asks again on the next open');
  list = [{ name: 'Jimmy Script' }, { name: 'Brandon Grotesque' }, { name: 'Brandon' }];
  t += 6000;
  const own = await call(s, 'GET /admin/art-fix/font', { query: { n: 'Brandon' } });
  assert.equal(own.code, 200);
  assert.equal(own.headers['X-Font-From'], 'Brandon');
  assert.equal(own.headers['Cache-Control'], 'private, max-age=3600', 'now the designer\'s own file, not the cached Google one');
});

test('fonts: a font she has just added on the Fonts page is found when she opens the page again', async () => {
  let t = 1767225600000;
  let list = [{ name: 'Jimmy Script' }];
  const lists = [];
  const s = setup({
    clock: () => t,
    studio: async (u) => { if (u.endsWith('/jt-fonts.php')) { lists.push(t); return new Response(JSON.stringify({ fonts: list })); } return new Response(TTF); },
    fetchImpl: async () => new Response('', { status: 400 }),
  });
  assert.equal((await call(s, 'GET /admin/art-fix/font', { query: { n: 'Shorelines Script' } })).code, 404);
  list = [{ name: 'Jimmy Script' }, { name: 'Shorelines Script' }];
  t += 6000;
  assert.equal((await call(s, 'GET /admin/art-fix/font', { query: { n: 'Shorelines Script' } })).code, 200, 'found seconds later, not after 10 minutes');
  const n = lists.length;
  await Promise.all([1, 2, 3].map(() => call(s, 'GET /admin/art-fix/font', { query: { n: 'Jimmy Script' } })));
  assert.equal(lists.length, n, 'a font on the list does not re-read it');
});

const good = (over = {}) => ({
  svg_was: SVG.url, png_url: url('fixedpng', 'png', 'image'), png_name: 'Front (fixed).png', svg_url: url('fixedsvg', 'svg'),
  svg_name: 'Front (fixed).svg', replace: '2', replace_was: PNG.url, changes: JSON.stringify([{ from: 'GRAUDATE', to: 'GRADUATE' }]), ...over,
});
const post = (s, body, n = '0') => call(s, 'POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n }, body });

test('saving puts her files in place of his, keeps his in the History, and leaves the art waiting for her approval', async () => {
  const s = setup({ row: submitted() });
  const r = await post(s, good());
  assert.match(r.to, /^\/admin\/production\/ABC123\?art_ok=.*Approve%20final%20art\.#art$/);
  const f = s.state.row.files;
  assert.equal(f.length, 3);
  assert.equal(f[0].url, url('fixedsvg', 'svg'));
  assert.equal(f[1], s.state.row.files[1]);
  assert.equal(f[1].url, BACK.url, 'the other file is untouched');
  assert.equal(f[2].url, url('fixedpng', 'png', 'image'));
  assert.equal(f[0].by, null, 'the owner made it');
  assert.equal(s.state.row.status, 'submitted', 'not approved by saving');
  const ev = s.state.row.events.at(-1);
  assert.equal(ev.action, 'fix');
  assert.equal(ev.note, 'GRAUDATE → GRADUATE');
  assert.deepEqual(ev.set_aside.map((x) => x.url), [SVG.url, PNG.url]);
  assert.ok(s.sql.some(([q]) => /FOR UPDATE OF a/.test(q)), 'the row is locked while it is checked and changed');
  assert.equal(s.notes.length, 1);
  assert.equal(s.notes[0].recipient, 'staff:4', 'the designer who submitted it hears');
  assert.match(s.notes[0].title, /June fixed the words on the final art: ABC123/);
  assert.equal(s.logs[0][1], 'art: fix');
});

test('saving with nothing to replace adds the print file', async () => {
  const s = setup({ row: { ...submitted(), files: [SVG] } });
  await post(s, good({ replace: '-1', replace_was: '' }));
  assert.deepEqual(s.state.row.files.map((x) => x.url), [url('fixedsvg', 'svg'), url('fixedpng', 'png', 'image')]);
});

test('a save is refused, changing nothing, when the art moved on or the files are not ours', async () => {
  const cases = [
    [{ status: 'approved' }, good(), /changed while you were fixing/],
    [{ status: 'changes' }, good(), /changed while you were fixing/],
    [{}, good({ svg_was: url('older', 'svg') }), /changed while you were fixing/],
    [{}, good({ replace_was: BACK.url }), /changed while you were fixing/],
    [{}, good({ replace: '1', replace_was: BACK.url, png_url: url('p', 'pdf') }), /did not upload/],
    [{}, good({ png_url: 'https://evil.test/job_art/a.png' }), /did not upload/],
    [{}, good({ svg_url: url('fixedsvg', 'png', 'image') }), /did not upload/],
    [{}, good({ replace: 'x' }), /did not upload/],
    [{}, good({ changes: '[]' }), /No words were changed/],
    [{}, good({ changes: JSON.stringify([{ from: 'A', to: 'A' }]) }), /No words were changed/],
  ];
  for (const [over, body, msg] of cases) {
    const s = setup({ row: { ...submitted(), ...over } });
    const before = JSON.stringify(s.state.row);
    const r = await post(s, body);
    assert.match(decodeURIComponent(r.to), msg, JSON.stringify(body).slice(0, 80));
    assert.equal(JSON.stringify(s.state.row), before, 'nothing changed');
    assert.ok(!s.sql.some(([q]) => /^UPDATE/.test(q.trim())), 'no write');
    assert.equal(s.notes.length, 0);
  }
  const s = setup({ row: submitted() });
  assert.match(decodeURIComponent((await post(s, good(), '2')).to), /changed while you were fixing/, 'the file named must be the SVG');
  const full = setup({ row: { ...submitted(), files: [SVG, ...Array(ART.MAX_FILES - 1).fill(BACK)] } });
  const fr = await post(full, good({ replace: '-1' }));
  assert.equal(full.state.row.files.length, ART.MAX_FILES, 'never past the file limit');
  assert.match(decodeURIComponent(fr.to), new RegExp(`already has ${ART.MAX_FILES} final files.*Choose a file`), 'and it says why, not that the art changed');
});

test('a refused save names its own reason, and an unknown one is a plain "try again"', async () => {
  const cases = [
    [good({ changes: JSON.stringify(Array(61).fill({ from: 'a', to: 'b' })) }), /More than 60 lines were changed/],
    [good({ changes: 'nope' }), /That did not save\. Try again\./],
    [good({ changes: JSON.stringify([{ from: 1, to: 'a' }]) }), /That did not save\. Try again\./],
  ];
  for (const [body, msg] of cases) {
    const s = setup({ row: submitted() });
    const r = await post(s, body);
    assert.match(decodeURIComponent(r.to), msg, String(body.changes).slice(0, 40));
    assert.doesNotMatch(decodeURIComponent(r.to), /No words were changed/);
  }
  const gone = setup({ row: null });
  assert.match(decodeURIComponent((await post(gone, good())).to), /cancelled or has no final art/);
  /* The database cannot hand out a connection: she is told, the request never hangs. */
  const nodb = setup({ row: submitted(), connect: async () => { throw new Error('pool exhausted'); } });
  const r = await post(nodb, good());
  assert.equal(r.code, 302);
  assert.match(decodeURIComponent(r.to), /That did not save\. Try again\./);
  assert.equal(nodb.notes.length, 0);
});

test('check=1: before anything is uploaded the page learns whether the save would be taken, and nothing is written', async () => {
  const ask = (s, over = {}) => call(s, 'POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' },
    body: { check: '1', svg_was: SVG.url, replace: '2', replace_was: PNG.url, changes: JSON.stringify([{ from: 'GRAUDATE', to: 'GRADUATE' }]), ...over } });
  const s = setup({ row: submitted() });
  const before = JSON.stringify(s.state.row);
  const ok = await ask(s);
  assert.equal(ok.code, 200);
  assert.deepEqual(ok.body, { ok: true });
  assert.equal(JSON.stringify(s.state.row), before);
  assert.ok(!s.sql.some(([q]) => /^(UPDATE|BEGIN)/.test(q.trim())), 'no write, no lock');
  assert.equal(s.notes.length + s.logs.length + s.approvals.length, 0);
  for (const [over, row, msg] of [
    [{ svg_was: url('older', 'svg') }, submitted(), /changed while you were fixing/],
    [{}, { ...submitted(), status: 'approved' }, /changed while you were fixing/],
    [{ replace: '-1', replace_was: '' }, { ...submitted(), files: [SVG, ...Array(ART.MAX_FILES - 1).fill(BACK)] }, /already has 30 final files/],
    [{}, null, /cancelled or has no final art/],
    [{ changes: '[]' }, submitted(), /No words were changed/],
  ]) {
    const r = await ask(setup({ row }), over);
    assert.equal(r.code, 409, JSON.stringify(over));
    assert.equal(r.body.ok, false);
    assert.match(r.body.msg, msg);
  }
  assert.equal((await ask(setup({ row: submitted() }), { replace: 'x' })).code, 400);
  const helper = setup({ owner: false, row: submitted() });
  assert.equal((await ask(helper)).code, 403, 'owner only, like the save');
});

test('several print files and none of his name: she must choose, the PDF is offered, and the page lists what stays', async () => {
  const PDF = { url: url('sleevepdf', 'pdf'), name: 'Sleeve.pdf', by: 4 };
  const DST = { url: url('logodst', 'dst'), name: 'Logo.dst', by: 4 };
  const s = setup({ row: { ...submitted(), files: [SVG, BACK, PDF, DST] } });
  const r = await call(s, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } });
  assert.match(r.body, /<option value="" selected disabled>Choose which file…<\/option><option value="1">Back\.png<\/option><option value="2">Sleeve\.pdf<\/option>/);
  assert.match(r.body, /<option value="-1">Nothing/, '"Nothing" is there but not chosen for her');
  assert.ok(!/value="3"/.test(r.body), 'the stitch file is never offered');
  const cfg = JSON.parse(r.body.slice(r.body.indexOf('id="artfix-cfg">') + 16, r.body.indexOf('</script>', r.body.indexOf('id="artfix-cfg">'))));
  assert.deepEqual(cfg.pictures.map((p) => [p.name, p.picture]), [['Back.png', true], ['Sleeve.pdf', false]]);
  assert.deepEqual(cfg.files.map((f) => f.name), ['Back.png', 'Sleeve.pdf', 'Logo.dst'], 'every other final file, for "staying on the job"');
  assert.equal(cfg.minLong, 3600);
  /* A save that replaces the PDF is taken. */
  const ok = await call(s, 'POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' }, body: {
    svg_was: SVG.url, png_url: url('fixedpng', 'png', 'image'), png_name: 'Sleeve (fixed).png', svg_url: url('fixedsvg', 'svg'),
    svg_name: 'Front (fixed).svg', replace: '2', replace_was: PDF.url, changes: JSON.stringify([{ from: 'GRAUDATE', to: 'GRADUATE' }]) } });
  assert.match(decodeURIComponent(ok.to), /art_ok=/);
  assert.deepEqual(s.state.row.files.map((f) => f.name), ['Front (fixed).svg', 'Back.png', 'Sleeve (fixed).png', 'Logo.dst']);
  /* ...and one that names the stitch file is refused. */
  const t = setup({ row: { ...submitted(), files: [SVG, BACK, PDF, DST] } });
  const no = await call(t, 'POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' }, body: {
    svg_was: SVG.url, png_url: url('fixedpng', 'png', 'image'), svg_url: url('fixedsvg', 'svg'), replace: '3', replace_was: DST.url,
    changes: JSON.stringify([{ from: 'a', to: 'b' }]) } });
  assert.match(decodeURIComponent(no.to), /art_err=The final art changed/);
  assert.equal(t.state.row.files[3].url, DST.url);
});

test('the page posts the choice the save started with, and offers no new file when the job is full', async () => {
  const s = setup({ row: submitted() });
  const page = (await call(s, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } })).body;
  assert.match(page, /<input type="hidden" name="replace">/);
  assert.match(page, /<select data-af="replace">/, 'the menu itself posts nothing');
  assert.match(page, /<option value="-1">Nothing \(add it as a new file\)<\/option>/);
  const full = setup({ row: { ...submitted(), files: [SVG, ...Array(ART.MAX_FILES - 1).fill(BACK)] } });
  const fp = (await call(full, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } })).body;
  assert.match(fp, /<option value="-1" disabled>Nothing \(not possible: the job has 30 files/);
  /* Full, but with a print file of his name: "Nothing" takes it off as hers goes on, so there is room. */
  const room = setup({ row: { ...submitted(), files: [SVG, PNG, ...Array(ART.MAX_FILES - 2).fill(BACK)] } });
  const rp = (await call(room, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } })).body;
  assert.match(rp, /<option value="-1">Nothing \(add it as a new file\)/);
});

test('saving sets aside his other print files of the same name, and only those the page showed her', async () => {
  const PDF = { url: url('frontpdf', 'pdf'), name: 'Front.pdf', by: 4 };
  const files = [SVG, PNG, PDF, BACK];
  const s = setup({ row: { ...submitted(), files } });
  const r = await call(s, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } });
  assert.match(r.body, /<option value="1" selected>Front\.png<\/option>/, 'his picture is the one hers replaces');
  assert.match(r.body, /<input type="hidden" name="also_was">/);
  const cfg = JSON.parse(r.body.slice(r.body.indexOf('id="artfix-cfg">') + 16, r.body.indexOf('</script>', r.body.indexOf('id="artfix-cfg">'))));
  assert.deepEqual(cfg.same, [1, 2], 'the page is told which go with it');
  const body = (also) => ({ svg_was: SVG.url, png_url: url('fixedpng', 'png', 'image'), png_name: 'Front (fixed).png', svg_url: url('fixedsvg', 'svg'),
    svg_name: 'Front (fixed).svg', replace: '1', replace_was: PNG.url, also_was: also, changes: JSON.stringify([{ from: 'GRAUDATE', to: 'GRADUATE' }]) });
  /* A page that did not show the PDF going (an old page, or the files changed) is refused. */
  for (const also of ['', '[]', JSON.stringify([BACK.url]), 'garbled']) {
    const t = setup({ row: { ...submitted(), files } });
    const chk = await call(t, 'POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' }, body: { ...body(also), check: '1' } });
    assert.equal(chk.code, 409, also);
    const no = await call(t, 'POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' }, body: body(also) });
    assert.match(decodeURIComponent(no.to), /art_err=The final art changed/, also);
    assert.deepEqual(t.state.row.files, files, 'nothing changed');
  }
  const ok = await call(s, 'POST /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' }, body: body(JSON.stringify([PDF.url])) });
  assert.match(decodeURIComponent(ok.to), /art_ok=/);
  assert.deepEqual(s.state.row.files.map((f) => f.name), ['Front (fixed).svg', 'Front (fixed).png', 'Back.png'], 'the PDF with the old words is off the job');
  const ev = s.state.row.events[s.state.row.events.length - 1];
  assert.deepEqual(ev.set_aside.map((f) => f.name), ['Front.svg', 'Front.png', 'Front.pdf'], 'all three kept in the History');
});

test('Save and approve: her version is saved first, then approved through the job\'s own Approve move', async () => {
  const s = setup({ row: submitted() });
  const r = await post(s, good({ approve: '1' }));
  assert.match(decodeURIComponent(r.to), /^\/admin\/production\/ABC123\?art_ok=Saved and approved\. Your fixed version is the approved final art\.#art$/);
  assert.deepEqual(s.approvals, ['ABC123']);
  assert.equal(s.state.row.status, 'approved');
  assert.equal(s.state.row.files[0].url, url('fixedsvg', 'svg'), 'what was approved is her fixed SVG');
  assert.equal(s.state.row.files[2].url, url('fixedpng', 'png', 'image'), 'and her print file');
  assert.equal(s.state.row.events.at(-1).action, 'fix');
  assert.match(s.notes[0].title, /June fixed the words and approved the final art: ABC123/);
  const later = setup({ row: submitted() });
  await post(later, good({ approve: '' }));
  assert.deepEqual(later.approvals, [], 'Save, approve later does not approve');
  assert.equal(later.state.row.status, 'submitted');
});

test('Save and approve: a refused or failed approval keeps the fix and says to press Approve final art', async () => {
  for (const approve of [async () => ({ ok: false, msg: 'That step is not open right now. Reload the page.' }), async () => { throw new Error('db down'); }]) {
    const s = setup({ row: submitted(), approve });
    const r = await post(s, good({ approve: '1' }));
    const to = decodeURIComponent(r.to);
    assert.match(to, /art_err=Your fixed version is on the job, but it was not approved: .+ Press Approve final art\.#art$/);
    assert.ok(to.slice(to.indexOf('art_err=') + 8, to.indexOf('#art')).length <= 160, 'the job card shows the whole message (it cuts at 160)');
    assert.equal(s.state.row.files[0].url, url('fixedsvg', 'svg'), 'the fix stays saved');
    assert.equal(s.state.row.status, 'submitted');
    assert.match(s.notes[0].title, /June fixed the words on the final art/, 'the designer is not told it was approved');
  }
  const stale = setup({ row: { ...submitted(), status: 'approved' } });
  await post(stale, good({ approve: '1' }));
  assert.deepEqual(stale.approvals, [], 'nothing is approved when the save was refused');
});

/* A PNG with a pHYs chunk (dots per metre), or none. */
function pngHead(dpi) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); return Buffer.concat([l, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(10, 0); ihdr.writeUInt32BE(10, 4);
  const phys = Buffer.alloc(9); if (dpi) { phys.writeUInt32BE(Math.round(dpi / 0.0254), 0); phys.writeUInt32BE(Math.round(dpi / 0.0254), 4); phys[8] = 1; }
  return Buffer.concat([sig, chunk('IHDR', ihdr), ...(dpi ? [chunk('pHYs', phys)] : []), chunk('IDAT', Buffer.alloc(20))]);
}
test('the print resolution a PNG or JPEG says it has', () => {
  assert.equal(FIX.dpiOf(pngHead(300)), 300);
  assert.equal(FIX.dpiOf(pngHead(150)), 150);
  assert.equal(FIX.dpiOf(pngHead(0)), null, 'no pHYs before the image data: none');
  const jfif = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x01, 0x2c, 0x01, 0x2c, 0x00, 0x00, 0xff, 0xda, 0, 0, 0, 0]);
  assert.equal(FIX.dpiOf(jfif), 300);
  const aspect = Buffer.from(jfif); aspect[13] = 0;
  assert.equal(FIX.dpiOf(aspect), null, 'a JFIF with only an aspect ratio: none');
  for (const bad of [null, Buffer.alloc(0), Buffer.from('<html>not a picture</html>'), pngHead(300).subarray(0, 40)]) assert.equal(FIX.dpiOf(bad), null);
});

test('the fix page carries each picture\'s print resolution, and a picture that cannot be read is just unknown', async () => {
  const asked = [];
  const s = setup({ row: { ...submitted(), files: [SVG, BACK, PNG] }, fetchImpl: async (u, init) => {
    asked.push([u, init && init.headers && init.headers.Range]);
    if (u === PNG.url) return new Response(pngHead(300));
    throw new Error('down');
  } });
  const r = await call(s, 'GET /admin/quote/:code/art/fix/:n', { params: { code: 'ABC123', n: '0' } });
  assert.equal(r.code, 200);
  const cfg = JSON.parse(r.body.slice(r.body.indexOf('id="artfix-cfg">') + 16, r.body.indexOf('</script>', r.body.indexOf('id="artfix-cfg">'))));
  assert.deepEqual(cfg.pictures.map((p) => [p.name, p.dpi]), [['Back.png', null], ['Front.png', 300]]);
  assert.ok(asked.every(([, range]) => range === 'bytes=0-65535'), 'only the first bytes are asked for');
});

test('Save and approve: an approval that throws says approving did not work, never that the save failed', async () => {
  const s = setup({ row: submitted(), approve: async () => { throw new Error('db blip'); } });
  const to = decodeURIComponent((await post(s, good({ approve: '1' }))).to);
  assert.match(to, /not approved: Approving did not work\. Press Approve final art\./);
  assert.doesNotMatch(to, /did not save/);
});
