'use strict';

/* THE OCCASION TOOLKIT PAGE (step 3 of ~/.claude/plans/occasion-toolkit.md;
 * owner, 2026-12-12: "occasion cards on the front once chosen, designs are
 * shown, package is built, all products chosen will use the same design").
 *
 * The page is served by the server (tools/lib/kit.js register), never from
 * public/, so while the toolkit is off there is no file a static path trick
 * could reach: /kit simply falls through to the 404. Staff preview it at
 * /admin/kit, which reads the owner-only routes.
 *
 * The page's header and footer are the site's own (tools/site-nav.js render
 * from public/assets/data/site-nav.json), built once a process, so the menu
 * is always the one every other page carries. No "join our texts" popup: it
 * would cover a kit half built (the contact page leaves it out for the same
 * reason). Everything it shows comes from public/assets/js/kit.js, which
 * reads /api/kit and prices with /api/kit/price.
 */

const fs = require('node:fs');
const path = require('node:path');
const SITENAV = require('../site-nav');
const { scriptTag } = require('./css-tag');
const { consentCheckboxesHtml } = require('./sms-consent');

/* Photos only, the types the quote page also takes (quote-photos.js). */
const PHOTO_ACCEPT = '.jpg,.jpeg,.png,.webp,.heic,.heif';

const NAV = path.join(__dirname, '..', '..', 'public', 'assets', 'data', 'site-nav.json');
const TITLE = 'Build Your Party &amp; Event Kit | June&#39;s Tees';
const DESC = 'Pick your occasion and one design, tell us the details once, and build a kit of shirts, signs, stoles, big heads and party favors, priced as you go.';

const STYLE = `<style>
    :root{--navy:#0D0D12;--pink:#E0107A;--pink-dk:#B80D64;--white:#ffffff;--off-white:#f7f6f3;--text:#374151;--muted:#6B7280;--border:#E5E7EB;--ok:#047857;--radius:10px;--radius-lg:16px;}
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
    html{scroll-behavior:smooth;}body{font-family:'Inter',sans-serif;color:var(--text);background:var(--white);line-height:1.6;}
    a{color:inherit;}
    .kt-wrap{max-width:1100px;margin:0 auto;padding:0 2rem;}
    .kt-hero{background:linear-gradient(135deg,#000 0%,var(--navy) 55%,#23232B 100%);color:#fff;padding:3.25rem 0 2.75rem;}
    .kt-eyebrow{font-size:.78rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--pink);margin-bottom:.75rem;}
    .kt-hero h1{font-size:clamp(1.8rem,4.6vw,2.8rem);font-weight:900;line-height:1.1;margin-bottom:1rem;}.kt-hero h1 em{font-style:normal;color:var(--pink);}
    .kt-hero p{font-size:1.02rem;color:rgba(255,255,255,.85);max-width:640px;line-height:1.7;}
    .kt-preview{background:#FEF3C7;color:#78350F;font-weight:600;font-size:.9rem;padding:.7rem 0;border-bottom:1px solid #FCD34D;}
    .kt-step{padding:2.5rem 0;border-bottom:1px solid var(--border);}.kt-step.alt{background:var(--off-white);}
    .kt-step[hidden]{display:none;}
    .kt-num{font-size:.75rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--pink);margin-bottom:.4rem;}
    .kt-step h2{font-size:clamp(1.4rem,3.2vw,2rem);font-weight:800;color:var(--navy);line-height:1.2;margin-bottom:.5rem;}
    .kt-lead{color:var(--muted);max-width:680px;margin-bottom:1.5rem;}
    .kt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px;}
    .kt-occ{display:flex;flex-direction:column;align-items:flex-start;gap:.2rem;text-align:left;background:#fff;border:2px solid var(--border);border-radius:var(--radius-lg);padding:1.1rem 1.2rem;font:inherit;color:var(--navy);cursor:pointer;transition:border-color .15s,transform .15s;}
    .kt-occ:hover{border-color:var(--pink);transform:translateY(-2px);}
    .kt-occ[aria-pressed="true"]{border-color:var(--pink);background:#FDF2F8;}
    .kt-occ b{font-size:1.05rem;font-weight:800;}.kt-occ span{font-size:.85rem;color:var(--muted);}
    .kt-chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:1rem;}
    .kt-chip{border:1px solid var(--border);background:#fff;border-radius:100px;padding:.35rem .9rem;font:inherit;font-size:.85rem;font-weight:600;color:var(--navy);cursor:pointer;}
    .kt-chip[aria-pressed="true"]{background:var(--navy);border-color:var(--navy);color:#fff;}
    .kt-designs{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px;}
    .kt-des{display:flex;flex-direction:column;background:#fff;border:2px solid var(--border);border-radius:var(--radius);overflow:hidden;font:inherit;text-align:left;color:var(--navy);cursor:pointer;padding:0;}
    .kt-des:hover{border-color:var(--pink);}
    .kt-des[aria-pressed="true"]{border-color:var(--pink);box-shadow:0 0 0 3px rgba(224,16,122,.18);}
    .kt-des .kt-im{aspect-ratio:1/1;background:#F3F4F6;display:flex;align-items:center;justify-content:center;width:100%;}
    .kt-des img{width:100%;height:100%;object-fit:contain;}
    .kt-des .kt-im.kt-own{font-size:2.2rem;background:#FDF2F8;}
    .kt-des .kt-dn{padding:.55rem .7rem .7rem;font-size:.85rem;font-weight:700;line-height:1.3;}
    .kt-des .kt-dk{display:block;font-size:.75rem;font-weight:500;color:var(--muted);}
    .kt-more{margin-top:1rem;}
    .kt-btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;border:0;border-radius:100px;padding:.65rem 1.4rem;font:inherit;font-weight:700;font-size:.92rem;cursor:pointer;background:var(--navy);color:#fff;}
    .kt-btn.alt{background:#fff;color:var(--navy);border:1px solid var(--border);}
    #kit [hidden]{display:none!important;}
    .kt-btn[aria-pressed="true"]{background:var(--pink);}
    .kt-form{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px 18px;max-width:820px;}
    .kt-form label{display:flex;flex-direction:column;gap:.3rem;font-size:.88rem;font-weight:600;color:var(--navy);}
    .kt-form input{font:inherit;font-weight:400;border:1px solid #D1D5DB;border-radius:8px;padding:.6rem .75rem;min-width:0;width:100%;background:#fff;}
    .kt-prods{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:14px;}
    .kt-prod{background:#fff;border:2px solid var(--border);border-radius:var(--radius);padding:1rem 1.1rem;display:flex;flex-direction:column;gap:.5rem;}
    .kt-prod.on{border-color:var(--pink);}
    .kt-prod h3{font-size:1rem;font-weight:800;color:var(--navy);line-height:1.3;}
    .kt-from{font-size:.88rem;color:var(--muted);}
    .kt-mock{align-self:center;width:100%;max-width:200px;aspect-ratio:1/1;background:#F3F4F6;border-radius:8px;display:flex;align-items:center;justify-content:center;overflow:hidden;}
    .kt-badge{align-self:flex-start;font-size:.72rem;font-weight:700;color:var(--ok);background:#ECFDF5;border-radius:100px;padding:.15rem .6rem;}
    .kt-qty{display:flex;align-items:center;gap:.5rem;font-size:.88rem;font-weight:600;color:var(--navy);}
    .kt-qty input{font:inherit;width:5.5rem;border:1px solid #D1D5DB;border-radius:8px;padding:.45rem .6rem;}
    .kt-sizes{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:6px;}
    .kt-sizes label{display:flex;flex-direction:column;gap:.15rem;font-size:.75rem;font-weight:700;color:var(--navy);text-align:center;}
    .kt-sizes input{font:inherit;font-weight:400;width:100%;min-width:0;border:1px solid #D1D5DB;border-radius:6px;padding:.35rem .3rem;text-align:center;}
    .kt-sizes small{font-weight:500;color:var(--muted);font-size:.68rem;}
    .kt-hint{font-size:.8rem;color:var(--muted);}
    .kt-sum{background:#fff;border:2px solid var(--navy);border-radius:var(--radius-lg);padding:1.25rem 1.4rem;max-width:560px;margin-top:2rem;}
    .kt-sum h3{font-size:1.15rem;font-weight:800;color:var(--navy);margin-bottom:.75rem;}
    .kt-sum ul{list-style:none;display:flex;flex-direction:column;gap:.45rem;margin-bottom:.75rem;}
    .kt-sum li{display:flex;justify-content:space-between;gap:1rem;font-size:.92rem;}
    .kt-sum li span:first-child{min-width:0;overflow-wrap:anywhere;}
    .kt-sum li span:last-child{white-space:nowrap;font-weight:600;}
    .kt-sum li.kt-save{color:var(--ok);}
    .kt-sum li.kt-tbd span:last-child{font-weight:500;color:var(--muted);}
    .kt-total{display:flex;justify-content:space-between;font-size:1.2rem;font-weight:800;color:var(--navy);border-top:1px solid var(--border);padding-top:.6rem;}
    .kt-note{font-size:.85rem;color:var(--muted);margin-top:.5rem;}
    .kt-err{color:#B91C1C;font-weight:600;font-size:.92rem;margin-top:.5rem;}
    #kit-sum-body[aria-busy="true"]{opacity:.55;transition:opacity .15s;}
    .kt-bar{position:sticky;bottom:0;z-index:50;background:var(--navy);color:#fff;padding:.7rem 0;box-shadow:0 -4px 16px rgba(0,0,0,.2);}
    .kt-bar[hidden]{display:none;}
    .kt-bar .kt-wrap{display:flex;align-items:center;justify-content:space-between;gap:1rem;}
    .kt-bar a{color:#fff;font-weight:700;text-decoration:underline;white-space:nowrap;}
    .kt-load{color:var(--muted);}
    .kt-consent,.kt-go{grid-column:1/-1;}
    .kt-go .kt-btn{padding:.85rem 2rem;font-size:1rem;}
    .kt-go .kt-btn[disabled]{opacity:.6;cursor:wait;}
    .kt-hp{position:absolute!important;left:-10000px!important;width:1px;height:1px;opacity:0;}
    .kt-photos{margin-top:2rem;max-width:820px;}
    .kt-photos h3{font-size:1.1rem;font-weight:800;color:var(--navy);}
    .kt-pgrid{display:flex;flex-wrap:wrap;gap:10px;margin:.9rem 0;}
    .kt-pgrid:empty{display:none;}
    .kt-ph{position:relative;width:88px;}
    .kt-ph .kt-pim{width:88px;height:88px;border-radius:8px;background:#E5E7EB;display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:.72rem;font-weight:700;color:var(--muted);text-align:center;}
    .kt-ph img{width:100%;height:100%;object-fit:cover;display:block;}
    .kt-ph .kt-pn{font-size:.7rem;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:3px;}
    .kt-ph .kt-pn.bad{color:#B91C1C;white-space:normal;}
    .kt-ph button{position:absolute;top:-7px;right:-7px;width:26px;height:26px;border-radius:13px;border:0;background:var(--navy);color:#fff;font-size:15px;line-height:26px;padding:0;cursor:pointer;}
    .kt-pchk{font-size:.85rem;line-height:1.45;margin:.9rem 0 0;}
    .kt-pchk:empty{display:none;}
    .kt-pchk p{margin:0 0 .3rem;}
    .kt-pchk .ok{color:var(--ok);font-weight:600;}
    .kt-pchk .low{color:#92400E;background:#FFFBEB;border:1px solid #FDE68A;border-radius:6px;padding:.4rem .55rem;}
    .kt-done{background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;border-radius:var(--radius);padding:1rem 1.2rem;font-weight:600;}
    @media(max-width:640px){.kt-wrap{padding:0 1rem;}.kt-step{padding:2rem 0;}.kt-grid{grid-template-columns:1fr 1fr;}.kt-designs{grid-template-columns:repeat(2,minmax(0,1fr));}.kt-occ{padding:.9rem;}}
  </style>`;

function skeleton(preview) {
  const api = preview ? '/admin/api/kit' : '/api/kit';
  const banner = (require('./kit').KIT_ON ? 'Staff preview: this is the kit builder customers see at /kit.'
    : 'Staff preview: customers cannot open the kit builder yet.') +
    ' "Get my quote" here makes a real lead and quote and emails it to the address you type: use your own.';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${TITLE}</title>
  <meta name="description" content="${DESC}" />
  ${preview ? '<meta name="robots" content="noindex, nofollow" />' : '<link rel="canonical" href="https://www.jtees.net/kit" />'}
  <link rel="icon" href="/favicon.ico" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <meta property="og:title" content="${TITLE}" />
  <meta property="og:description" content="${DESC}" />
  <meta property="og:image" content="https://www.jtees.net/assets/images/work/graduation-stacked-word-tee.jpg" />
  <meta property="og:url" content="https://www.jtees.net/kit" />
  <meta property="og:type" content="website" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
  ${STYLE}
  <script src="/assets/js/analytics.js"></script>
</head>
<body>
${SITENAV.START}
${SITENAV.END}
${preview ? `<div class="kt-preview"><div class="kt-wrap">${banner}</div></div>` : ''}
<section class="kt-hero">
  <div class="kt-wrap">
    <div class="kt-eyebrow">Party &amp; event kits</div>
    <h1>One design, <em>on everything</em> you need</h1>
    <p>Pick your occasion and a design, tell us the details once, and choose what you need: shirts, signs, stoles, big heads and party favors. Every piece carries the same design, and the price adds up as you go.</p>
  </div>
</section>
<main id="kit" data-api="${api}">
  <section class="kt-step" id="kit-occ">
    <div class="kt-wrap">
      <div class="kt-num">Step 1</div>
      <h2>What are you celebrating?</h2>
      <div class="kt-grid" id="kit-occasions"><p class="kt-load">Loading occasions…</p></div>
    </div>
  </section>
  <section class="kt-step alt" id="kit-des" hidden>
    <div class="kt-wrap">
      <div class="kt-num">Step 2</div>
      <h2>Pick a design</h2>
      <p class="kt-lead">Every product in your kit uses this one design. Don't see the right one? Choose <b>Design it for me</b> and we make yours with you.</p>
      <div class="kt-chips" id="kit-kinds"></div>
      <div class="kt-designs" id="kit-designs"></div>
      <div class="kt-more"><button type="button" class="kt-btn alt" id="kit-more" hidden>Show more designs</button></div>
      <div class="kt-photos" id="kit-photos">
        <h3>Your photos</h3>
        <p class="kt-note">Add the photos for your design, like a picture of the guest of honor, or one face for each big head.
          Send the largest, clearest version you have. We check each photo against every product you add in step 4.</p>
        <div class="kt-pgrid" id="kit-photo-grid"></div>
        <button type="button" class="kt-btn alt" id="kit-photo-pick">Add photos</button>
        <input type="file" id="kit-photo-file" accept="${PHOTO_ACCEPT}" multiple hidden />
        <p class="kt-note" id="kit-photo-msg" role="status" aria-live="polite"></p>
      </div>
    </div>
  </section>
  <section class="kt-step" id="kit-info" hidden>
    <div class="kt-wrap">
      <div class="kt-num">Step 3</div>
      <h2>Tell us once</h2>
      <p class="kt-lead">We put these on everything in your kit.</p>
      <div class="kt-form" id="kit-questions"></div>
    </div>
  </section>
  <section class="kt-step alt" id="kit-build" hidden>
    <div class="kt-wrap">
      <div class="kt-num">Step 4</div>
      <h2>Build your kit</h2>
      <p class="kt-lead" id="kit-build-lead">Add what you need. One setup fee puts your design on everything (party favor sets include their design).</p>
      <div class="kt-prods" id="kit-products"></div>
      <div class="kt-pchk" id="kit-photo-check" aria-live="polite"></div>
      <div class="kt-sum" id="kit-sum" aria-live="polite">
        <h3>Your kit</h3>
        <div id="kit-sum-body"><p class="kt-note">Add products to see your price.</p></div>
      </div>
    </div>
  </section>
  <section class="kt-step" id="kit-send-step" hidden>
    <div class="kt-wrap">
      <div class="kt-num">Step 5</div>
      <h2>Get your quote</h2>
      <p class="kt-lead">Your quote opens next, where you can pay the deposit or the full amount. We lay out your design on each item and send you a proof to approve before it prints.</p>
      <form class="kt-form" id="kit-send-form" novalidate>
        <label>Your name<input name="name" autocomplete="name" maxlength="120" required /></label>
        <label>Phone<input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="40" required /></label>
        <label>Email<input name="email" type="email" autocomplete="email" maxlength="200" required /></label>
        <div class="kt-consent">${consentCheckboxesHtml()}</div>
        <input class="kt-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />
        <div id="kit-ts"></div>
        <div class="kt-go">
          <button type="submit" class="kt-btn" id="kit-send">Get my quote</button>
          <p class="kt-note" id="kit-send-msg" role="status" aria-live="polite"></p>
        </div>
      </form>
    </div>
  </section>
</main>
<div class="kt-bar" id="kit-bar" hidden><div class="kt-wrap"><span id="kit-bar-text"></span><a href="#kit-sum">See price</a></div></div>
${scriptTag('/assets/js/kit.js').tag}
${SITENAV.FSTART}
${SITENAV.FEND}
</body>
</html>
`;
}

const built = new Map();
/** The page, built once a process: preview (staff, /admin/kit) or public (/kit). */
function pageHtml(preview) {
  const key = preview ? 'preview' : 'public';
  if (built.has(key)) return built.get(key);
  const nav = JSON.parse(fs.readFileSync(NAV, 'utf8'));
  const html = SITENAV.applyFooter(SITENAV.apply(skeleton(!!preview), SITENAV.render(nav)), SITENAV.renderFooter(nav));
  built.set(key, html);
  return html;
}

module.exports = { pageHtml };
