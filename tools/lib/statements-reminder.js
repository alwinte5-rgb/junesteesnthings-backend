'use strict';

/* "Upload the statements and sort the rows" (owner, 2026-12-13: "add reminder
 * so that I can ... sort through the monthly statements ... so that I stay on
 * top of it"). Read from Books' finance feed (tools/lib/books-feed.js).
 *
 * Two outputs from one reading, so they never disagree:
 *  - the monthly email, from the 16th at 7am shop time: by then last month's
 *    statements are out, so anything missing is the owner's to download;
 *  - the "Books" lines on the owner's dashboard, which stay while a statement
 *    is overdue or rows are unsorted, and go when they are done.
 *
 * Pure: server.js reads the feed and sends; every rule here is tested without
 * a database or a network.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The day of the month the email goes, and the hour (shop time). */
const SEND_DAY = 16;
const SEND_HOUR = 7;
/** A statement is overdue this many days after its month ends. */
const OVERDUE_AFTER_DAYS = 5;
/** Books unreachable: keep trying, and send the plain reminder only from this day. */
const FALLBACK_DAY = 20;
/** At most this many runs of months are named per account; the rest are counted. */
const RUNS_SHOWN = 4;

const ym = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s));
const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const nextMonth = (m) => {
  const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7));
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "1,193": composed, not locale-formatted. */
const count = (n) => String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** ["2026-09","2026-10","2026-11","2023-06"] -> ["Jun 2023", "Sep–Nov 2026"]. */
function monthRuns(months) {
  const sorted = [...new Set((months || []).filter(ym))].sort();
  const runs = [];
  for (const m of sorted) {
    const last = runs[runs.length - 1];
    if (last && nextMonth(last.to) === m) last.to = m;
    else runs.push({ from: m, to: m });
  }
  return runs.map((r) => {
    if (r.from === r.to) return monthLabel(r.from);
    return r.from.slice(0, 4) === r.to.slice(0, 4)
      ? `${MONTHS[Number(r.from.slice(5, 7)) - 1]}–${monthLabel(r.to)}`
      : `${monthLabel(r.from)}–${monthLabel(r.to)}`;
  });
}

/** The runs, at most RUNS_SHOWN of them, newest last; "and N more" past that. */
function runsText(months) {
  const runs = monthRuns(months);
  if (runs.length <= RUNS_SHOWN) return runs.join(', ');
  return `${runs.slice(-RUNS_SHOWN).join(', ')} and ${plural(runs.length - RUNS_SHOWN, 'earlier stretch', 'earlier stretches')}`;
}

/** True once the month `m` ended more than OVERDUE_AFTER_DAYS ago. `today` is YYYY-MM-DD. */
function overdue(m, today) {
  const next = nextMonth(m);
  const due = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5, 7)) - 1, 1 + OVERDUE_AFTER_DAYS));
  return String(today) >= due.toISOString().slice(0, 10);
}

/**
 * What is outstanding in the books, from one feed reading.
 * `today` is YYYY-MM-DD in shop time.
 */
function outstanding(feed, { today }) {
  const accounts = (feed && Array.isArray(feed.statements) ? feed.statements : [])
    .map((s) => ({
      name: `${s.institution || ''} ${s.label || ''}`.replace(/\s+/g, ' ').trim() || 'An account',
      missing: (s.missing || []).filter(ym),
      overdue: (s.missing || []).filter((m) => ym(m) && overdue(m, today)),
      failed: (s.failed || []).filter(ym),
      onMac: (s.on_mac || []).filter(ym),
    }))
    .filter((a) => a.missing.length || a.failed.length || a.onMac.length);
  const toSort = (feed && Array.isArray(feed.to_sort) ? feed.to_sort : [])
    .filter((y) => Number(y.open) > 0)
    .map((y) => ({ year: Number(y.year), open: Number(y.open) }))
    .sort((a, b) => a.year - b.year);
  const sum = (k) => accounts.reduce((n, a) => n + a[k].length, 0);
  return {
    accounts, toSort,
    openRows: toSort.reduce((n, y) => n + y.open, 0),
    missing: sum('missing'), overdue: sum('overdue'), failed: sum('failed'), onMac: sum('onMac'),
  };
}

/** Is it time for this month's email? `local` is the shop's { day, hour }. */
function reminderDue(local) {
  return Number(local.day) > SEND_DAY || (Number(local.day) === SEND_DAY && Number(local.hour) >= SEND_HOUR);
}

/**
 * What the monthly email does with this reading: 'off' (no key: nothing, the
 * same as the dashboard), 'wait' (Books not read, or only an old copy: try
 * again next sweep, and spend nothing), or 'send'. From the FALLBACK_DAY a
 * Books still down gets the plain reminder, so a long outage cannot swallow
 * the month.
 */
function reminderAction(feed, local) {
  if (!feed || feed.off) return 'off';
  if (feed.data && !feed.stale) return 'send';
  return Number(local.day) >= FALLBACK_DAY ? 'send' : 'wait';
}

/**
 * The monthly email, or null when nothing is outstanding.
 * `feed` is books-feed's read(): { data, error, off }.
 */
function reminderEmail(feed, { today, booksUrl, esc }) {
  const link = (path, text) => `<a href="${booksUrl}${path}" style="color:#1848B8">${esc(text)}</a>`;
  if (!feed || feed.off) return null;
  if (!feed.data || feed.stale) {
    return {
      subject: 'Books: upload last month\'s statements and sort the new rows',
      html: `<p>It is past the ${SEND_DAY}th, so last month's bank and card statements are out.</p>
        <p>${esc(`Books could not be checked since the ${SEND_DAY}th: ${feed.error || 'no answer'}.`)} So this is the plain
        reminder: download each account's statement, then ${link('/import', 'upload them to Books')} and
        ${link('/review', 'sort the new rows')}.</p>`,
    };
  }
  /* The same rule as the dashboard: a month is asked for once it is overdue,
     never the month still running. */
  const o = outstanding(feed.data, { today });
  if (!o.overdue && !o.failed && !o.onMac && !o.openRows) return null;

  const parts = [];
  if (o.overdue || o.failed || o.onMac) parts.push(plural(o.overdue + o.failed + o.onMac, 'statement') + ' to upload');
  if (o.openRows) parts.push(`${count(o.openRows)} ${o.openRows === 1 ? 'transaction' : 'transactions'} to sort`);

  const rows = o.accounts.filter((a) => a.overdue.length || a.failed.length || a.onMac.length).map((a) => {
    const bits = [];
    if (a.overdue.length) bits.push(`download ${esc(runsText(a.overdue))}`);
    if (a.onMac.length) bits.push(`${plural(a.onMac.length, 'statement')} already on your Mac, not uploaded (${esc(runsText(a.onMac))})`);
    if (a.failed.length) bits.push(`${esc(runsText(a.failed))} did not match the bank's totals: upload again`);
    return `<li style="margin:0 0 6px"><b>${esc(a.name)}</b>: ${bits.join('; ')}</li>`;
  }).join('');
  const years = o.toSort.map((y) => `${y.year}: ${count(y.open)}`).join(' · ');

  return {
    subject: `Books: ${parts.join(', ')}`,
    html: `${rows ? `<h3 style="margin:0 0 6px">Statements</h3><ul style="padding-left:18px;margin:0 0 14px">${rows}</ul>
        <p style="margin:0 0 16px">${link('/import', 'Upload them to Books')}</p>` : ''}
      ${o.openRows ? `<h3 style="margin:0 0 6px">To sort</h3>
        <p style="margin:0 0 6px">${esc(years)}</p>
        <p style="margin:0 0 16px">${link('/payers', 'Sort whole payees at once')} or ${link('/review', 'go row by row')}.
        The oldest year first: it is the next tax return.</p>` : ''}
      <p style="color:#6b7280;font-size:12px">This comes once a month, from the ${SEND_DAY}th, while anything is left.</p>`,
  };
}

/**
 * The owner's dashboard lines (tools/lib/owner-alerts.js row shape).
 * A statement shows once it is overdue (OVERDUE_AFTER_DAYS after its month);
 * one still on the Mac or one that failed to tie shows at once.
 *
 * The ref carries this month: the bell keeps one row per ref for good, so a
 * plain 'books:sort' would ring once ever. Per month, it rings once a month
 * while there is something to do, and last month's is cleared.
 */
function alertRows(data, { today, href }) {
  const o = outstanding(data, { today });
  const month = String(today).slice(0, 7);
  const rows = [];
  const toUpload = o.overdue + o.failed + o.onMac;
  if (toUpload) {
    const names = o.accounts.filter((a) => a.overdue.length || a.failed.length || a.onMac.length).map((a) => a.name);
    rows.push({ group: 'books', kind: 'books', ref: `books:statements:${month}`, tone: 'amber', icon: 'alert',
      title: `${plural(toUpload, 'bank statement')} to upload to Books`,
      sub: names.slice(0, 3).join(' · ') + (names.length > 3 ? ` and ${names.length - 3} more` : ''), href });
  }
  if (o.openRows) {
    rows.push({ group: 'books', kind: 'books', ref: `books:sort:${month}`, tone: 'blue', icon: 'edit',
      title: `${count(o.openRows)} ${o.openRows === 1 ? 'transaction' : 'transactions'} to sort in Books`,
      sub: o.toSort.map((y) => `${y.year}: ${count(y.open)}`).join(' · '), href });
  }
  return rows;
}

module.exports = {
  SEND_DAY, SEND_HOUR, OVERDUE_AFTER_DAYS, FALLBACK_DAY,
  monthRuns, runsText, overdue, outstanding, reminderDue, reminderAction, reminderEmail, alertRows,
};
