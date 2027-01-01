'use strict';

/* What is waiting on June, in one list (June, 2027-01-01: "the dashboard is
   too cluttered. There are so many unread things that I don't see").

   The dashboard shows the five most urgent, the phone page (/admin/approvals)
   shows all of them, and the bell shows how many there are. All three are made
   from this one list, so they cannot disagree.

   Three groups, and nothing else gets in: a customer waiting, something only
   June can OK, and money that went wrong. News about the team (late tasks,
   idle time, lessons) is not waiting on June; it is on Team reports.

   Pure: server.js reads the tables and hands over what it read.

   A row: { group, rank, at, ref, tone, icon, title, sub, href, label, of }
     rank   lower is more urgent; the longest waiting goes first within one
     at     when it began to wait, if that is known
     of     what the row stands for, when that can grow under one ref: a row June
            cleared comes back when something new is in it (needs-clear.js)
     title, sub  plain text; the page escapes them
     label  what the row's one button says */

const GROUPS = {
  customers: { label: 'Customers waiting on you', clear: 'No customer is waiting on you.' },
  ok:        { label: 'Needs your OK', clear: 'Nothing is waiting for your OK.' },
  money:     { label: 'Money to sort out', clear: 'No money problems.' },
};
const SHOWN = 5;
const DAY = 86400000;

const ms = (d) => {
  const t = d == null ? NaN : d instanceof Date ? d.getTime() : new Date(d).getTime();
  return Number.isFinite(t) ? t : 0;
};
const clip = (s, n = 110) => {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** The time a ref ends with ("reply:CODE:1767290000000"). */
const refTime = (ref) => Number(String(ref).split(':').pop()) || 0;

/* What each request from a helper is, and how soon it matters: a customer is
   waiting behind an email or a quote. */
const ASKS = {
  message:      [26, 'wants to send a customer message', 'Read and approve'],
  lead_email:   [26, 'wants to email a lead', 'Read and approve'],
  quote:        [27, 'wants to send a quote', 'Read and approve'],
  review_reply: [54, 'wrote a reply to a Google review', 'Read it'],
  blog:         [55, 'wrote a blog post', 'Read it'],
  kb:           [57, 'wrote a playbook article', 'Read it'],
};

/* The alert rows (tools/lib/owner-alerts.js) that are waiting on June, by how
   their ref starts: [starts with, group, rank, button, page on the phone list]. */
const ALERTS = [
  ['proof-ok:', 'customers', 22, 'Start job'],
  ['proof-chg:', 'customers', 24, 'See the changes'],
  ['change:', 'customers', 24, 'See the change'],
  ['gooten:', 'customers', 30, 'Open the order'],
  ['art:', 'ok', 40, 'See the art'],
  ['held:', 'ok', 41, 'Open the quote'],
  ['art-q:', 'ok', 42, 'Answer'],
  ['open:', 'ok', 44, 'Fix the hours'],
  ['approve:', 'ok', 45, 'Approve hours', '/admin/approvals#hours'],
  ['note:', 'ok', 52, 'Read it'],
  ['poll:', 'ok', 53, 'Approve it', '/admin/approvals#designs'],
  ['followup:', 'ok', 58, 'Close it', '/admin/approvals#followups'],
  ['signoff:', 'ok', 59, 'Sign off', '/admin/approvals#training'],
];
const alertRule = (ref) => ALERTS.find((a) => String(ref).startsWith(a[0]));

/**
 * Every row, most urgent first. `d` holds what was read; a part that could not
 * be read is simply missing (the page says which).
 */
function rows(d, o = {}) {
  const now = o.now || Date.now();
  const money = o.money || ((n) => `$${Number(n || 0).toFixed(2)}`);
  const nameOf = o.nameOf || (() => 'A helper');
  const age = o.age || (() => '');
  const day = o.day || String;
  const out = [];
  const add = (group, rank, r) => out.push({ group, rank, at: 0, tone: 'amber', icon: 'alert', label: 'Open', sub: '', ...r });

  /* One job, one row: a job that is a rush, late and just approved says all of
     it on the row that matters most. */
  const late = new Map((d.late || []).map((x) => [x.code, x]));
  const approved = new Set((d.alerts || []).filter((r) => r.ref.startsWith('proof-ok:')).map((r) => r.ref.split(':')[1]));
  const YES = 'They approved the proof. The job can start.';
  /* A promised day that has gone by makes no row of its own (June turned the
     deadline alerts off, 2026-11-05); it is said on a row the job already has. */
  const past = (code) => (d.pastDue && d.pastDue[code] ? `Its date, ${d.pastDue[code]}, has passed.` : '');
  const onRush = new Set();
  for (const x of d.rush || []) {
    const behind = late.get(x.code), yes = !!x.code && approved.has(x.code);
    if (x.code) { onRush.add(x.code); late.delete(x.code); }
    add('customers', 10, { ref: `rush:${x.ref}`, of: yes ? ['yes'] : [], tone: 'red', icon: 'clock', title: `Rush: ${x.name}`,
      sub: [yes ? YES : '', x.sub, behind ? behind.sub : past(x.code)].filter(Boolean).join(' · '), href: x.href, label: yes ? 'Start job' : 'Open the job' });
  }
  for (const x of late.values()) {
    if (approved.has(x.code)) continue;
    add('customers', 20, { ref: `late:${x.code}`, tone: 'red', icon: 'clock', title: `${x.name} is behind`, sub: x.sub, href: x.href, label: 'Open the job' });
  }
  for (const r of d.alerts || []) {
    const base = { ref: r.ref, tone: r.tone, icon: r.icon, title: r.title, sub: r.sub, href: r.href, act: r.act, at: r.at || 0 };
    if (r.ref.startsWith('reply:')) {
      const at = refTime(r.ref), old = now - at > DAY;
      add('customers', old ? 15 : 28, { ...base, tone: old ? 'red' : 'amber', sub: [r.sub, age(at)].filter(Boolean).join(' · '), at, label: 'Answer' });
      continue;
    }
    if (r.group === 'books') { add('money', 65, { ...base, label: 'Open Finances' }); continue; }
    const rule = alertRule(r.ref);
    /* A note that opened a discussion is a Mailbox message, counted there. */
    if (!rule || (rule[0] === 'note:' && r.threaded)) continue;
    if (rule[0] === 'proof-ok:') {
      /* Green, and here until the job moves on: the customer said yes, so the
         next move is the shop's. */
      const code = r.ref.split(':')[1], behind = late.get(code);
      if (onRush.has(code)) continue;
      const gone = behind ? `${behind.sub}.` : past(code);
      add('customers', gone ? 19 : rule[2], { ...base, tone: 'green', sub: gone ? `${YES} ${gone}` : YES, at: refTime(r.ref), label: rule[3] });
      continue;
    }
    add(rule[1], rule[2], { ...base, label: rule[3], ...(rule[4] ? { href: rule[4] } : {}),
      /* One ref for every change a customer asks for on a quote: a second ask is news. */
      ...(rule[0] === 'change:' ? { of: [r.sub] } : {}),
      /* The week's hours have waited since the week ended. */
      ...(rule[0] === 'approve:' ? { at: ms(`${r.ref.split(':')[2]}T12:00:00Z`) + 7 * DAY } : rule[0] === 'held:' || rule[0] === 'art:' || rule[0] === 'art-q:' ? { at: refTime(r.ref) } : {}) });
  }
  if (d.leads && d.leads.n) {
    add('customers', 29, { ref: 'leads', icon: 'inbox', title: `${many(d.leads.n, 'lead')} waiting for a reply`,
      sub: d.leads.oldest ? `The first one wrote ${age(d.leads.oldest)}` : '', href: '/admin/leads', at: ms(d.leads.oldest), of: d.leads.of, label: 'Answer' });
  }
  if (d.ship && d.ship.n) {
    const old = d.ship.oldest >= 7;
    add('customers', old ? 21 : 35, { ref: 'ship', tone: old ? 'red' : 'amber', icon: 'truck', title: `${many(d.ship.n, 'paid order')} waiting to go out`,
      sub: d.ship.oldest ? `The oldest has waited ${many(d.ship.oldest, 'day')}` : '', href: '/admin/shipping', at: d.ship.oldest ? now - d.ship.oldest * DAY : 0, of: d.ship.of, label: 'Ship' });
  }
  if (d.toStart && d.toStart.n) {
    add('customers', 36, { ref: 'start', icon: 'dollar', title: `${many(d.toStart.n, 'paid order')} not started`,
      sub: 'They paid and are waiting for work to begin', href: '/admin/production', at: ms(d.toStart.oldest), of: d.toStart.of, label: 'Open the board' });
  }
  if (d.leftCheckouts && d.leftCheckouts.n) {
    add('customers', 80, { ref: 'checkouts', tone: 'blue', icon: 'card', title: `${many(d.leftCheckouts.n, 'studio checkout')} left unpaid`,
      sub: 'They started paying and stopped', href: '/admin/production#studio-unpaid', at: ms(d.leftCheckouts.oldest), of: d.leftCheckouts.of, label: 'See them' });
  }

  for (const a of d.asks || []) {
    const [rank, words, label] = Object.hasOwn(ASKS, a.kind) ? ASKS[a.kind] : [56, 'needs your OK', 'Open'];
    const p = a.payload || {};
    add('ok', a.interrupted ? 18 : rank, { ref: `ask:${Number(a.id)}`, tone: a.interrupted ? 'red' : 'amber', icon: 'check',
      title: `${nameOf(a.requested_by)} ${words}`,
      sub: a.interrupted ? 'This was cut off by a restart. Decide it again.' : clip(p.text || p.subject || p.title || p.reply || ''),
      href: `/admin/approvals#ask-${Number(a.id)}`, at: ms(a.created_at), label });
  }
  for (const h of d.help || []) {
    add('ok', 43, { ref: `help:${Number(h.id)}`, icon: 'mail', title: `${h.name} needs your help`, sub: clip(h.words),
      href: `/admin/mailbox/${Number(h.id)}`, at: ms(h.created_at), label: 'Answer' });
  }
  /* Something sent back that only June can decide (tools/lib/send-backs.js). */
  for (const b of d.sentBack || []) {
    add('ok', 43, { ref: `sentback:${Number(b.id)}`, icon: 'edit', title: `Needs your decision: ${b.name || 'something sent back'}`,
      sub: clip(b.outcome || b.note), href: '/admin/send-backs', at: ms(b.created_at), label: 'Answer' });
  }
  if (d.certificates && d.certificates.n) {
    add('ok', 47, { ref: 'certificates', icon: 'cert', title: `${many(d.certificates.n, 'tax certificate')} to check`,
      sub: 'An order can be waiting on it', href: '/admin/certificates?status=pending', at: ms(d.certificates.oldest), of: d.certificates.of, label: 'Check' });
  }
  if (d.reviews && d.reviews.n) {
    add('ok', 60, { ref: 'reviews', tone: 'blue', icon: 'star', title: `${many(d.reviews.n, 'review')} to approve`,
      sub: 'Nothing shows on the site until you do', href: '/admin/reviews', at: ms(d.reviews.oldest), of: d.reviews.of, label: 'Read' });
  }

  for (const x of d.disputes || []) {
    add('money', 5, { ref: `dispute:${String(x.id)}`, tone: 'red', title: `Chargeback: ${money(x.amount)}${x.customer ? `, ${x.customer}` : ''}`,
      sub: x.evidence_due ? `Answer in Stripe by ${day(x.evidence_due)}` : 'Answer it in Stripe', href: x.href, label: 'Open the order' });
  }
  for (const u of d.unapplied || []) {
    add('money', 46, { ref: `unapplied:${Number(u.id)}`, icon: 'card', title: `${money(u.amount)} paid in Stripe, not on a quote`,
      sub: `${u.customer_name || u.customer_email || 'No name'}. Apply it from Record a payment.`, href: '/admin/quotes', at: ms(u.created_at), label: 'Apply it' });
  }
  for (const q of d.deliveredOwing || []) {
    add('money', 48, { ref: `owing:${q.code}`, icon: 'dollar', title: `${q.name || 'Customer'} still shows ${money(q.owes)} owed`,
      sub: 'Delivered. Record what they paid, or settle it.', href: q.href, at: ms(q.delivered_at), label: 'Fix it' });
  }
  if (d.taxToSettle) {
    add('money', 70, { ref: 'tax', icon: 'dollar', title: `${many(d.taxToSettle, 'payment')} with the sales tax still to work out`,
      sub: 'Settle them so the tax figure is complete', href: `${d.financesPath || '/admin/finances'}#settle-tax`, of: Array.from({ length: Math.min(300, d.taxToSettle) }, (_, i) => i + 1), label: 'Settle' });
  }
  return out.sort((a, b) => a.rank - b.rank || (a.at || Infinity) - (b.at || Infinity));
}

/** The alert rows that are news about the team, not waiting on June: Team
 *  reports shows these. Customers and Books have their own places. */
const teamNews = (alerts) => (alerts || []).filter((r) => !['customers', 'books'].includes(r.group) && !alertRule(r.ref));

/** Rows under their group, in GROUPS order. */
const byGroup = (list) => Object.fromEntries(Object.keys(GROUPS).map((g) => [g, (list || []).filter((r) => r.group === g)]));

module.exports = { GROUPS, SHOWN, ASKS, rows, teamNews, byGroup, clip };
