'use strict';

/* The "From the bank" card on the Finances page: what really went through the
 * accounts, from the statements sorted in Books (tools/lib/books-feed.js),
 * beside the page's own figures from quotes and payments. Owner only.
 *
 * It never shows an empty card: Books not connected, Books unreachable and a
 * stale copy each say so in words.
 */

const { runsText } = require('./statements-reminder');

const cents = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/**
 * read: books-feed read() result. view: { from, to, name } ("2026-11", "2026-11",
 * "November 2026"). Helpers: esc (HTML), money (dollars -> "$1.00").
 */
function financeCard(read, { from, to, name, booksUrl, esc, money, now = Date.now() }) {
  const open = (path, text) => `<a href="${booksUrl}${path}" style="color:#1848B8">${esc(text)}</a>`;
  const head = `<div class="card" style="margin-top:14px" id="from-the-bank">
    <h2 style="margin:0 0 4px;font-size:16px">From the bank</h2>
    <p class="muted" style="font-size:12.5px;margin:0 0 10px">What really went through the accounts in ${esc(name)},
      from the bank statements sorted in Books. Business only: personal spending is never counted.</p>`;
  if (!read || read.off) {
    return `${head}<p style="margin:0">Books is not connected yet. Once the same BOOKS_FEED_KEY is set on Books and on this site,
      the bank's figures show here. ${open('', 'Open Books')}</p></div>`;
  }
  if (!read.data) {
    return `${head}<p style="margin:0;color:#b45309">Books could not be read: ${esc(read.error || 'no answer')}.
      ${open('', 'Open Books')}</p></div>`;
  }

  const d = read.data;
  const months = d.months.filter((m) => m.month >= from && m.month <= to);
  const revenue = months.reduce((n, m) => n + cents(m.revenue_cents), 0);
  const expenses = months.reduce((n, m) => n + cents(m.expenses_cents), 0);
  const net = revenue - expenses;

  const byAccount = new Map();
  for (const m of months) for (const l of m.expenses || []) {
    const k = `${l.code} ${l.name}`;
    byAccount.set(k, { name: l.name, cents: (byAccount.get(k) ? byAccount.get(k).cents : 0) + cents(l.cents) });
  }
  const top = [...byAccount.values()].sort((a, b) => b.cents - a.cents);
  const shown = top.slice(0, 8);
  const rest = top.slice(8).reduce((n, l) => n + l.cents, 0);

  const years = new Set(months.map((m) => Number(m.month.slice(0, 4))));
  const unsorted = (d.to_sort || []).filter((y) => years.has(Number(y.year)) && Number(y.open) > 0);
  const gaps = (d.statements || []).filter((s) => (s.missing || []).length || (s.failed || []).length || (s.on_mac || []).length);

  const tile = (label, value, colour) => `<div style="flex:1 1 140px;background:#f8fafc;border:1px solid #e3e8f2;border-radius:10px;padding:10px 12px">
      <div class="muted" style="font-size:11px;letter-spacing:.06em;text-transform:uppercase">${label}</div>
      <div style="font-size:20px;font-weight:700;color:${colour};margin-top:2px">${money(value / 100)}</div></div>`;
  const ago = Math.max(0, Math.round((now - Number(read.at)) / 60000));

  return `${head}
    ${read.stale ? `<p style="color:#b45309;font-size:12.5px;margin:0 0 8px">Showing the copy from ${ago} minute${ago === 1 ? '' : 's'} ago:
      Books could not be read just now (${esc(read.error || 'no answer')}).</p>` : ''}
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin:0 0 10px">
      ${tile('Money in', revenue, '#111827')}${tile('Money out', expenses, '#111827')}
      ${tile('Net', net, net < 0 ? '#b91c1c' : '#047857')}
    </div>
    ${unsorted.length ? `<p style="color:#b45309;font-size:13px;margin:0 0 10px"><b>Short until sorted:</b>
      ${unsorted.map((y) => `${Number(y.year)}: ${Number(y.open)} transaction${Number(y.open) === 1 ? '' : 's'}`).join(' · ')}
      still to sort in the whole year, so the figures above may be low. ${open('/payers', 'Sort them in Books')}</p>` : ''}
    ${shown.length ? `<table style="width:100%;border-collapse:collapse;font-size:13px;margin:0 0 10px"><tbody>
      ${shown.map((l) => `<tr><td style="padding:4px 0">${esc(l.name)}</td>
        <td style="padding:4px 0;text-align:right;font-variant-numeric:tabular-nums">${money(l.cents / 100)}</td></tr>`).join('')}
      ${rest ? `<tr><td style="padding:4px 0" class="muted">Everything else</td>
        <td style="padding:4px 0;text-align:right;font-variant-numeric:tabular-nums">${money(rest / 100)}</td></tr>` : ''}
      </tbody></table>` : `<p class="muted" style="font-size:13px;margin:0 0 10px">Nothing sorted as spending in ${esc(name)} yet.</p>`}
    <p style="font-size:13px;margin:0 0 6px"><b>Statements, every account and month:</b> ${gaps.length
      ? gaps.map((s) => {
          const label = esc(`${s.institution || ''} ${s.label || ''}`.trim());
          const bits = [];
          if ((s.missing || []).length) bits.push(`missing ${esc(runsText(s.missing))}`);
          if ((s.on_mac || []).length) bits.push(`${(s.on_mac || []).length} on the Mac to upload`);
          if ((s.failed || []).length) bits.push(`${esc(runsText(s.failed))} to upload again`);
          return `${label}: ${bits.join(', ')}`;
        }).join(' · ') + ` ${open('/import', 'Upload')}`
      : 'every statement is in.'}</p>
    <p style="font-size:12.5px;margin:0">${open('/reports', 'Open the reports in Books')}</p>
  </div>`;
}

module.exports = { financeCard };
