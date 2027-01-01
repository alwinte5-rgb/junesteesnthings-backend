/* June's Tees — Quick Answers: a chat-style FAQ tool.
   A persistent "Quick answers" pill sits above the Tawk bubble on every page.
   Tapping a question shows the answer INSTANTLY (canned, same answers as the
   Tawk agent shortcuts), chat-bubble style. "Chat with a real person" opens
   the live Tawk chat and tags the last question for the agent.

   A question typed in the box is answered by /api/ask with the page for what
   they named and the quote form (owner, 2027-01-01: "I want real responses. to
   go to the quote form or to the product they are asking about"). A visitor in
   a live chat gets the same answer as a card beside it, until an agent writes.

   The name and email form is the first thing in the panel when it opens
   (owner, 2026-10-15), above the quick answers, which still work without it.
   Before a live chat starts, the visitor gives their name and email, however
   they open it (this button, the Tawk bubble, a "Text us" link): Tawk's
   onChatMaximized is caught, the chat closed again and this panel's form
   shown. The details go to Tawk (setAttributes), so the chat and the lead
   it makes arrive with them. A chat already under way is never stopped. */
(function () {
  'use strict';
  if (window.__jtQAInit) return;
  window.__jtQAInit = true;

  var QA = [
    ['💲 How much does a custom shirt cost?', "Printing is priced per piece and drops fast with quantity — for example a full-color print runs about $20 at 1 piece down to $5.50 at 200+ (plus the garment). Design it at design.jtees.net to see your exact price live, or tell us what you need in chat and we'll quote it."],
    ['⏱️ How fast can I get my order?', 'Small orders take 5–10 business days and larger orders 7–14, depending on the project. Need it in under 5 days? Rush turnaround is available for a fee. Have a deadline? Chat with us and tell us the date.'],
    ['👕 Do you have minimums?', 'No minimums with DTF printing! Order a single shirt or hundreds at a great price. Screen printing starts at 50 pieces per design. Bulk orders get volume discounts with big breaks at 12, 24, 48, and 100+.'],
    ['🎨 Can you help me with my design?', 'Yes! Designing it yourself is free in our online Design Lab (jtees.net), with uploads, fonts, graphics, and an AI designer. Or press "Have us design it" there and our designer makes it for you, for a design fee shown on your quote before any work starts.'],
    ['🧵 Do you do embroidery?', 'We do! Embroidery is priced by size: small left-chest from $10/ea up to full-back from $45/ea, and prices drop with quantity. No stitch file? One-time digitizing is $30–$80 and reorders never pay it again.'],
    ['📦 Do you ship?', "Yes, we ship nationwide. Local Chicago customers can also pick up at 3047 N Lincoln Ave #435, Mon–Fri 10:30 AM–6 PM, by appointment — call or text (773) 900-4592 to set a time."],
    ['🏢 Business & team orders?', 'We outfit businesses and teams with embroidered polos, branded tees, hats, and jackets. Send your logo once — we keep it on file for every reorder. Volume pricing applies.'],
    ['🖼️ What files work best?', "Best: vector files (AI, EPS, SVG) or high-res PNG (300 DPI at print size). For embroidery: DST, PES, EXP, JEF, VP3, XXX, or EMB — or send regular art and we'll digitize it."],
    ['📝 How do I get a quote?', "Tell us the item, quantity, and your idea — in chat, through the form, or by text at (773) 900-4592 — and we'll price it, usually within 1 business day. Or design it yourself at design.jtees.net and see your price instantly."],
    ['🛒 How do I order?', "Two ways: design it yourself at design.jtees.net and check out online, or tell us what you need and we'll design it for you and send a proof before it prints."],
    ['👨‍👩‍👧 Family reunion, church & group orders?', "Yes — reunions, teams, churches, and events are our specialty. Any quantity, sizes from toddler to 5XL, and per-piece prices drop as your group gets bigger."],
    ['📍 Where are you, and can I pick up?', "We're at 3047 N Lincoln Ave #435 in Chicago's Lakeview neighborhood. We're a working print shop, so visits are by appointment only. It keeps our presses running and means you get our full attention when you stop in. To book a time, call or text (773) 900-4592. Picking up an order? When your order is complete, we'll send pickup instructions by email or text. Please follow them so your order is ready and waiting when you arrive."],
    ['🧺 How do I care for my shirt?', 'Machine wash cold, inside-out, and tumble dry low. Skip bleach and high heat, and your print will last for years.']
  ];

  /* The name/email step. Storage holds only that it was done, never the
     details, and may be unavailable (private mode), which just asks again. */
  var DONE_KEY = 'jt-chat-details';
  var givenHere = false;   // this page view, for when storage is unavailable
  function detailsGiven() {
    if (givenHere) return true;
    try { return window.localStorage.getItem(DONE_KEY) === '1'; } catch (e) { return false; }
  }
  function rememberDetails() {
    givenHere = true;
    try { window.localStorage.setItem(DONE_KEY, '1'); } catch (e) {}
  }
  function chatOngoing() {
    try { var t = window.Tawk_API; return Boolean(t && t.isChatOngoing && t.isChatOngoing()); } catch (e) { return false; }
  }
  var EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[A-Za-z0-9-]{2,63}$/;
  /** '' when fine, else what to fix. Exported for tests. */
  function checkDetails(name, email) {
    name = String(name || '').trim();
    email = String(email || '').trim();
    if (name.length < 2) return 'Please enter your name.';
    if (name.length > 60) return 'Please shorten your name to 60 characters.';
    if (!EMAIL_RE.test(email) || email.length > 120) return 'Please enter a valid email so we can reply if you step away.';
    return '';
  }
  window.__jtChatCheckDetails = checkDetails;
  /** The shop's hours in Chicago (tools/lib/voice.js OPEN), so a visitor at
      night is told when to expect an answer (owner, 2027-01-01). */
  function shopOpen(now) {
    try {
      var v = {};
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
        .formatToParts(now || new Date()).forEach(function (p) { v[p.type] = p.value; });
      var mins = (Number(v.hour) % 24) * 60 + Number(v.minute);
      return !/^S/.test(v.weekday) && mins >= 630 && mins < 1080;
    } catch (e) { return true; }
  }
  window.__jtShopOpen = shopOpen;
  /* site-nav.js opens chat through this, so "Text us" links get the same step. */
  window.jtOpenChat = function () { openTawk(); };
  window.__jtChatState = function () { return { given: detailsGiven(), pending: pending, shown: tawkShown }; };

  var gate = null;   // set once the panel exists: function () that shows the form
  window.Tawk_API = window.Tawk_API || {};

  /* Tawk's own bubble stays hidden until the visitor chooses a live chat:
     its greeting ("I have a question") was the first thing people saw, and
     most tapped it and left without a name or email. This panel is the way
     in. The bubble comes back for a chat under way, or when an agent writes
     first, so no conversation is ever hidden. */
  var tawkShown = false;
  function showTawk(on) {
    var t = window.Tawk_API;
    tawkShown = on;
    try { if (on) t.showWidget(); else t.hideWidget(); } catch (e) {}
    if (placeLauncher) placeLauncher();
  }
  var placeLauncher = null;   // set once the panel exists
  function chain(name, fn) {
    var prior = window.Tawk_API[name];
    window.Tawk_API[name] = function () {
      if (typeof prior === 'function') { try { prior.apply(this, arguments); } catch (e) {} }
      fn.apply(this, arguments);
    };
  }
  /* Details typed before Tawk finished loading, sent to it once it has. */
  var pending = null;
  function sendDetails(details, done) {
    var t = window.Tawk_API;
    if (!t || typeof t.setAttributes !== 'function') { pending = details; done(false); return; }
    var settled = false;
    var end = function (ok) { if (!settled) { settled = true; done(ok); } };
    /* Tawk may never answer (reconnecting): stop waiting, keep the details
       to send again, and let the visitor chat anyway. */
    setTimeout(function () { if (!settled) { pending = details; end(false); } }, 4000);
    try {
      t.setAttributes(details, function (error) {
        if (error) { console.warn('chat details not set:', error); pending = details; end(false); return; }
        pending = null;
        end(true);
      });
    } catch (e) { pending = details; end(false); }
  }
  chain('onLoad', function () {
    showTawk(chatOngoing());
    if (pending) sendDetails(pending, function (ok) { if (ok) rememberDetails(); });
  });
  chain('onChatStarted', function () { showTawk(true); });
  /* An agent writing first opens the chat for a visitor with no details yet;
     that chat is never closed on them. */
  var agentSpoke = false;
  chain('onChatMessageAgent', function () { agentSpoke = true; showTawk(true); });
  chain('onChatMinimized', function () { if (!chatOngoing()) showTawk(false); });
  chain('onChatEnded', function () { showTawk(false); });

  var priorMax = window.Tawk_API.onChatMaximized;
  window.Tawk_API.onChatMaximized = function () {
    if (typeof priorMax === 'function') { try { priorMax.apply(this, arguments); } catch (e) {} }
    if (detailsGiven() || chatOngoing() || agentSpoke || !gate) return;
    try { window.Tawk_API.minimize(); } catch (e) {}
    gate();
  };

  var lastQ = '';

  /* The answer to a typed question: { kind, text, links, person }. The words
     come back as text and are written as text; only our own pages are linked. */
  var ON_DESIGNER = false;
  try { ON_DESIGNER = window.location.hostname === 'design.jtees.net'; } catch (e) {}
  var ASK_URL = (ON_DESIGNER ? 'https://www.jtees.net' : '') + '/api/ask';
  var NO_ANSWER = { kind: 'none', person: true, links: [{ label: 'Get a quote', href: 'https://www.jtees.net/contact' }],
    text: 'I could not look that up just now. The quote form is the quickest way to a price, or chat with a real person below.' };
  function ask(text, done) {
    var settled = false;
    var end = function (a) { if (!settled) { settled = true; done(a && typeof a.text === 'string' && a.text ? a : NO_ANSWER); } };
    setTimeout(function () { end(null); }, 12000);
    try {
      window.fetch(ASK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: String(text).slice(0, 500) }) })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(end, function () { end(null); });
    } catch (e) { end(null); }
  }
  function linkRow(links) {
    var row = el('div', 'display:flex;flex-wrap:wrap;gap:6px;margin-top:9px;');
    (Array.isArray(links) ? links : []).slice(0, 4).forEach(function (l) {
      if (!l || !/^https:\/\/(www|design)\.jtees\.net\//.test(String(l.href))) return;
      var a = el('a', 'display:inline-block;padding:8px 13px;border-radius:100px;background:#E0107A;color:#fff;font-size:12.5px;font-weight:700;text-decoration:none;');
      a.href = l.href;
      a.textContent = String(l.label || 'Open').slice(0, 60);
      row.appendChild(a);
    });
    return row;
  }

  /* In a live chat the same answer shows as a card: Tawk lets a page listen,
     not write in the chat. Never over an agent, never the same one twice, and
     three at most on a page. */
  var tips = { count: 0, said: {}, box: null };
  function showTip(a) {
    if (agentSpoke || !a || ['buying', 'info', 'greeting'].indexOf(a.kind) < 0 || tips.count >= 3 || tips.said[a.text]) return;
    tips.count++; tips.said[a.text] = true;
    hideTip();
    var wide = (window.innerWidth || 1024) >= 820;
    var box = el('div', 'position:fixed;z-index:2147483647;box-sizing:border-box;background:#fff;border:1px solid #CFE8F6;border-top:4px solid #E0107A;' +
      'border-radius:14px;padding:13px 38px 14px 15px;box-shadow:0 16px 44px rgba(15,23,42,.28);font-size:13.5px;line-height:1.5;color:#1f2937;' +
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' + (wide ? 'right:420px;bottom:24px;width:300px;' : 'top:72px;left:12px;right:12px;'));
    box.setAttribute('role', 'status');
    var words = el('div'); words.textContent = a.text;
    var x = el('button', 'position:absolute;top:6px;right:8px;border:0;background:none;font-size:20px;line-height:1;color:#6b7280;cursor:pointer;padding:6px;', '×');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = hideTip;
    box.appendChild(x); box.appendChild(words); box.appendChild(linkRow(a.links));
    tips.box = box;
    document.body.appendChild(box);
  }
  function hideTip() {
    if (tips.box && tips.box.parentNode) tips.box.parentNode.removeChild(tips.box);
    tips.box = null;
  }
  chain('onChatMessageVisitor', function (m) {
    var text = typeof m === 'string' ? m : m && typeof m.message === 'string' ? m.message : m && typeof m.text === 'string' ? m.text : '';
    if (!text.trim() || agentSpoke || tips.count >= 3) return;
    ask(text, showTip);
  });
  chain('onChatMessageAgent', hideTip);
  chain('onChatMinimized', hideTip);
  chain('onChatEnded', hideTip);

  function openTawk(nudge) {
    if (!detailsGiven() && !chatOngoing() && gate) { gate(nudge); return; }
    try {
      if (window.Tawk_API && Tawk_API.maximize) {
        if (lastQ && Tawk_API.setAttributes) Tawk_API.setAttributes({ 'quick-question': lastQ }, function () {});
        if (lastQ && Tawk_API.addEvent) Tawk_API.addEvent('quick-question', { question: lastQ }, function () {});
        showTawk(true);
        Tawk_API.maximize();
      }
    } catch (e) {}
  }

  function el(tag, style, html) {
    var e = document.createElement(tag);
    if (style) e.setAttribute('style', style);
    if (html !== undefined) e.innerHTML = html;
    return e;
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var open = false;

    var launcher = el('button',
      'position:fixed;bottom:96px;right:18px;z-index:2147482998;border:0;cursor:pointer;' +
      'background:#0E78B8;color:#fff;font-weight:800;font-size:13px;padding:10px 16px;' +
      'border-radius:100px;box-shadow:0 8px 24px rgba(15,23,42,.28);' +
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;',
      '💬 Chat with us');
    launcher.type = 'button';
    launcher.setAttribute('aria-label', 'Chat with us: quick answers or a real person');
    /* On a phone with the sticky action bar, sit on the LEFT above it: on the
       right this button and the live-chat bubble stacked over the bar's
       "Call" button (2026-10-08). The panel opens from the same side. */
    var phoneBar = window.matchMedia && window.matchMedia('(max-width: 760px)').matches && document.querySelector('.jt-mcb');

    var panel = el('div',
      'position:fixed;bottom:96px;right:18px;z-index:2147482999;display:none;flex-direction:column;' +
      'width:min(340px,calc(100vw - 36px));height:min(560px,calc(100vh - 120px));' +
      'background:#fff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;' +
      'box-shadow:0 16px 44px rgba(15,23,42,.28);' +
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;');

    /* The visible screen, not the one behind a phone's address bar, so the
       header and its close button are never under the browser's own bar.
       A browser without dvh keeps the vh height set above. */
    panel.style.height = phoneBar ? 'min(560px,calc(100dvh - 150px))' : 'min(560px,calc(100dvh - 120px))';
    if (phoneBar) {
      launcher.style.right = 'auto'; launcher.style.left = '12px'; launcher.style.bottom = '84px';
      panel.style.right = 'auto'; panel.style.left = '12px'; panel.style.bottom = '84px';
    }
    /* With Tawk's bubble hidden this button takes its corner; it moves up
       above the bubble when that is showing. The phone layout keeps its spot. */
    placeLauncher = function () {
      if (phoneBar) return;
      var b = tawkShown ? '96px' : '18px';
      launcher.style.bottom = b; panel.style.bottom = b;
    };
    placeLauncher();

    var head = el('div',
      'background:#0E78B8;color:#fff;padding:13px 16px;display:flex;align-items:center;justify-content:space-between;flex:0 0 auto;',
      '<div><strong style="font-size:14px;display:block;">June’s Tees — Quick Answers</strong>' +
      '<span style="font-size:11px;opacity:.85;">Instant answers · real people one tap away</span></div>');
    var closeB = el('button',
      'border:0;background:none;color:#fff;font-size:20px;line-height:1;cursor:pointer;padding:2px 2px 2px 10px;', '×');
    closeB.type = 'button';
    head.appendChild(closeB);
    panel.appendChild(head);

    var feed = el('div', 'flex:1 1 auto;overflow-y:auto;padding:14px;background:#f6f8fc;');
    panel.appendChild(feed);

    function agentBubble(text) {
      var b = el('div', 'max-width:86%;margin:0 auto 10px 0;background:#fff;border:1px solid #e5e7eb;' +
        'border-radius:14px 14px 14px 4px;padding:10px 13px;font-size:13px;line-height:1.5;color:#1f2937;');
      b.textContent = text;
      return b;
    }
    function visitorBubble(text) {
      var b = el('div', 'max-width:86%;margin:0 0 10px auto;background:#0E78B8;color:#fff;' +
        'border-radius:14px 14px 4px 14px;padding:10px 13px;font-size:13px;line-height:1.5;');
      b.textContent = text;
      return b;
    }

    var chipWrap = el('div', 'flex:0 0 auto;max-height:150px;overflow-y:auto;padding:10px 12px 6px;background:#fff;border-top:1px solid #e5e7eb;');
    QA.forEach(function (qa) {
      var chip = el('button',
        'display:block;width:100%;text-align:left;margin:0 0 6px;padding:8px 12px;border:1px solid #CFE8F6;' +
        'border-radius:100px;background:#f4f7ff;color:#0E78B8;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;');
      chip.type = 'button';
      chip.textContent = qa[0];
      chip.onclick = function () {
        lastQ = qa[0].replace(/^[^ ]+ /, '');
        feed.appendChild(visitorBubble(lastQ));
        feed.appendChild(agentBubble(qa[1]));
        feed.scrollTop = feed.scrollHeight;
      };
      chipWrap.appendChild(chip);
    });
    panel.appendChild(chipWrap);

    var human = el('button',
      'flex:0 0 auto;margin:8px 12px 12px;padding:11px;border:0;border-radius:100px;background:#0E78B8;color:#fff;' +
      'font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;');
    human.type = 'button';
    human.textContent = 'Chat with a real person 💬';
    /* Details typed in the card, then this button pressed instead of Start
       chat: the same as Start chat. */
    human.onclick = function () {
      if (needsForm() && !checkDetails(nameIn.value, emailIn.value)) { form.onsubmit({ preventDefault: function () {} }); return; }
      toggle(false); openTawk(true);
    };

    /* Their own question, answered in the conversation above. */
    var askForm = el('form', 'flex:0 0 auto;display:flex;gap:8px;margin:8px 12px 0;');
    askForm.setAttribute('novalidate', '');
    var askIn = el('input', 'flex:1 1 auto;min-width:0;box-sizing:border-box;padding:10px 14px;border:1px solid #cbd5e1;border-radius:100px;font-size:16px;font-family:inherit;');
    askIn.type = 'text'; askIn.maxLength = 500; askIn.autocomplete = 'off'; askIn.placeholder = 'Ask about a product or price';
    askIn.setAttribute('aria-label', 'Type your question');
    var askB = el('button', 'flex:0 0 auto;padding:0 16px;border:0;border-radius:100px;background:#E0107A;color:#fff;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;');
    askB.type = 'submit'; askB.textContent = 'Ask';
    askForm.appendChild(askIn); askForm.appendChild(askB);
    askForm.onsubmit = function (e) {
      e.preventDefault();
      var q = askIn.value.trim();
      if (!q || askB.disabled) return;
      askB.disabled = true;
      askIn.value = '';
      lastQ = q.slice(0, 200);
      feed.appendChild(visitorBubble(q));
      var b = agentBubble('…');
      feed.appendChild(b);
      feed.scrollTop = feed.scrollHeight;
      ask(q, function (a) {
        askB.disabled = false;
        b.textContent = a.text;
        b.appendChild(linkRow(a.links));
        feed.scrollTop = feed.scrollHeight;
      });
    };
    panel.appendChild(askForm);
    panel.appendChild(human);

    /* The name/email form: a card at the top of the conversation, there from
       the moment the panel opens until the details are given. */
    var form = el('form', 'display:none;flex-direction:column;gap:8px;margin:0 0 12px;padding:12px;background:#fff;' +
      'border:1px solid #CFE8F6;border-radius:14px;');
    form.setAttribute('novalidate', '');
    var intro = el('div', 'font-size:13px;color:#1f2937;line-height:1.45;');
    intro.textContent = shopOpen() ? 'Hi! 👋 What’s your name and email? If you step away, we’ll reply by email.'
      : 'Hi! 👋 We’re closed right now, but leave us a message. What’s your name and email? We’ll reply by email when we open, Mon–Fri 10:30 AM–6 PM.';
    function field(type, label, auto) {
      var i = el('input', 'width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;font-family:inherit;');
      i.type = type; i.required = true; i.setAttribute('aria-label', label); i.placeholder = label; i.autocomplete = auto;
      i.maxLength = type === 'email' ? 120 : 60;
      return i;
    }
    var nameIn = field('text', 'Your name', 'name');
    var emailIn = field('email', 'Your email', 'email');
    var err = el('div', 'display:none;font-size:12px;color:#b91c1c;');
    err.setAttribute('role', 'alert');
    var go = el('button', 'padding:11px;border:0;border-radius:100px;background:#0E78B8;color:#fff;font-size:13px;font-weight:800;cursor:pointer;font-family:inherit;');
    go.type = 'submit';
    go.textContent = 'Start chat 💬';
    [intro, nameIn, emailIn, err, go].forEach(function (n) { form.appendChild(n); });
    feed.appendChild(form);
    feed.appendChild(agentBubble('Type a question or tap one below for an instant answer — or chat with a real person anytime.'));

    /* The questions take less room while the form is up, so Start chat is
       on screen without scrolling, phones included. */
    function showForm(on) {
      form.style.display = on ? 'flex' : 'none';
      var short = (window.innerHeight || 800) < 700;   // a small phone: one row of questions
      chipWrap.style.maxHeight = on ? (short ? '52px' : '104px') : '150px';
      err.style.display = 'none';
    }
    /* Not while a chat is going (an agent may have written first). */
    function needsForm() { return !detailsGiven() && !chatOngoing() && !agentSpoke; }
    showForm(needsForm());
    /* A hint goes once they start fixing what it asked for. */
    nameIn.oninput = emailIn.oninput = function () { err.style.display = 'none'; };
    form.onsubmit = function (e) {
      e.preventDefault();
      var problem = checkDetails(nameIn.value, emailIn.value);
      if (problem) { err.textContent = problem; err.style.display = 'block'; return; }
      go.disabled = true;
      sendDetails({ name: nameIn.value.trim(), email: emailIn.value.trim() }, function (ok) {
        go.disabled = false;
        /* Remembered only once Tawk has them; otherwise this page view goes
           on to the chat and the details are sent again when Tawk loads. */
        if (ok) rememberDetails(); else givenHere = true;
        var t = window.Tawk_API;
        if (!t || typeof t.maximize !== 'function') {
          givenHere = false;
          err.textContent = '';
          err.appendChild(document.createTextNode('Live chat could not load right now. Please text or call us at '));
          var a = el('a', 'color:#0E78B8;font-weight:700;');
          a.href = 'sms:+17739004592';
          a.textContent = '(773) 900-4592';
          err.appendChild(a);
          err.appendChild(document.createTextNode(' and we will reply quickly.'));
          err.style.display = 'block';
          return;
        }
        showForm(false);
        toggle(false);
        openTawk();
      });
    };
    /* Asked for a live chat without details: back to the form, at the top. */
    gate = function (nudge) {
      toggle(true); showForm(true); feed.scrollTop = 0;
      if (nudge) { err.textContent = 'Add your name and email to start the chat.'; err.style.display = 'block'; }
      setTimeout(function () { try { nameIn.focus(); } catch (x) {} }, 50);
    };

    function toggle(show) {
      open = show;
      panel.style.display = show ? 'flex' : 'none';
      launcher.style.display = show ? 'none' : 'block';
    }
    /* No focus on open: on a phone the keyboard would cover the panel. */
    launcher.onclick = function () { toggle(true); showForm(needsForm()); };
    closeB.onclick = function () { toggle(false); };

    document.body.appendChild(launcher);
    document.body.appendChild(panel);
  });
})();
