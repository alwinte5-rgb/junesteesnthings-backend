'use strict';

/* The end of a shift and the end of the day (June, 2027-01-01: "list their
   tasks in the team chat. detailed with time frames listed at the end of
   shift. I want their numbers entered and this generated into a end of day
   report for all employees at the same time. I want to measure productivity").

   A helper fills in one form when they clock out: each task with its times,
   their numbers, what is not finished and what they need. That one send posts
   it to Team chat, saves it, and clocks them out. At 6 PM Chicago June gets
   one report for everybody.

   A helper types their own clock's times (June, 2026-10-16: the team in the
   Philippines sees only Philippine time); they are kept, and shown to June, in
   Chicago time. Nobody is ranked against anybody: each person's numbers are
   set beside their own last 30 days, because their jobs are different.

   Pure: no database here. */

const ZONE = 'America/Chicago';
const MAX_TASKS = 30;
const DID_MAX = 300;
const NOTE_MAX = 600;
const REPORT_HOUR = 18;
/* Fewer days than this is not a habit yet, so no "usual" is shown. */
const USUAL_DAYS = 3;

const FIELDS = {
  sales: ['Leads answered', 'Follow-ups sent', 'Customer comments answered', 'New people added to Leads', 'Local comments', 'Quote drafts'],
  creative: ['Designs reviewed', 'Product pictures finished', 'Graphics finished', 'Gooten products checked', 'Videos delivered'],
  other: ['Tasks finished', 'Customers helped'],
};
const fieldsOf = (role) => FIELDS[Object.hasOwn(FIELDS, role || '') ? role : 'other'];

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const oneLine = (v, max) => clean(String(v == null ? '' : v).replace(/[\r\n]+/g, ' '), max);
const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

const minutesOf = (t) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(t || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const wrap = (m) => ((m % 1440) + 1440) % 1440;
const inputTime = (m) => `${String(Math.floor(wrap(m) / 60)).padStart(2, '0')}:${String(wrap(m) % 60).padStart(2, '0')}`;
/** 600 -> "10:00 AM" */
const clock = (m) => { const x = wrap(m), h = Math.floor(x / 60); return `${h % 12 || 12}:${String(x % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const hm = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);
/** How long a task took; one that ends "before" it starts ran past midnight. */
const lengthOf = (t) => wrap(t.to - t.from);
const listed = (r) => (r && r.tasks ? r.tasks.reduce((n, t) => n + lengthOf(t), 0) : 0);

/** Minutes after midnight on a zone's clock at an instant. */
function localMinutes(at, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return (Number(p.hour) % 24) * 60 + Number(p.minute);
}
/** How far a helper's clock is ahead of Chicago's, in minutes. */
const aheadOf = (zone, at) => (zone && zone !== ZONE ? wrap(localMinutes(at, zone) - localMinutes(at, ZONE)) : 0);

/**
 * What the form sent, checked: { error } or { report }. `o`: { role, zone, now }.
 * The numbers must all be there (0 counts): an empty box is not a zero, and a
 * report with holes cannot be compared with the next one.
 */
function parse(input, o = {}) {
  const b = input || {};
  const from = list(b.from), to = list(b.to), did = list(b.did);
  const ahead = aheadOf(o.zone, o.now == null ? Date.now() : o.now);
  const rows = Math.max(from.length, to.length, did.length);
  if (rows > MAX_TASKS) return { error: `List up to ${MAX_TASKS} tasks.` };
  const tasks = [];
  for (let i = 0; i < rows; i++) {
    const words = oneLine(did[i], DID_MAX), a = String(from[i] || '').trim(), z = String(to[i] || '').trim();
    if (!words && !a && !z) continue;
    const start = minutesOf(a), end = minutesOf(z);
    if (!words) return { error: `Task ${i + 1}: write what you did.` };
    if (start == null || end == null) return { error: `Task ${i + 1}: add the start time and the end time.` };
    if (start === end) return { error: `Task ${i + 1}: the start time and the end time are the same.` };
    if (wrap(end - start) > 12 * 60) return { error: `Task ${i + 1}: check the times. It ends before it starts.` };
    tasks.push({ from: wrap(start - ahead), to: wrap(end - ahead), did: words });
  }
  if (!tasks.length) return { error: 'List at least one task, with its start time and end time.' };
  const numbers = {};
  const given = list(b.n);
  for (const [i, label] of fieldsOf(o.role).entries()) {
    const v = String(given[i] == null ? '' : given[i]).trim();
    if (!/^\d{1,4}$/.test(v)) return { error: `Your numbers: fill in "${label}". Write 0 if there were none.` };
    numbers[label] = Number(v);
  }
  return { report: { tasks, numbers, left: clean(b.left, NOTE_MAX), need: clean(b.need, NOTE_MAX) } };
}

/** The saved report as words: numbers first, one per line, the way Shift
 *  Reports and the 30-day totals already read them. */
function bodyText(r) {
  return [...Object.entries(r.numbers).map(([k, v]) => `${k}: ${v}`),
    `Notes: ${r.left ? `Not finished: ${r.left}` : 'Everything was finished.'}${r.need ? `\nNeed from June: ${r.need}` : ''}`,
    'Tasks (Chicago time)', ...r.tasks.map((t) => `${clock(t.from)} to ${clock(t.to)}: ${t.did}`)].join('\n');
}

/** The Team chat message. */
function chatText(r, { dayLabel, updated = false }) {
  return [`${updated ? 'End of shift (updated)' : 'End of shift'}, ${dayLabel}. Chicago time.`, '',
    ...r.tasks.map((t) => `${clock(t.from)} to ${clock(t.to)}: ${t.did}`), '', 'My numbers:',
    ...Object.entries(r.numbers).map(([k, v]) => `${k}: ${v}`), '',
    `Not finished: ${r.left || 'nothing'}`, `Need from June: ${r.need || 'nothing'}`].join('\n');
}

/** A label's number in a saved report: from the report itself, or read from
 *  the words of one sent before this form existed. Null when it has none. */
function numberIn(detail, label) {
  if (!detail) return null;
  if (detail.numbers && Object.hasOwn(detail.numbers, label)) { const n = Number(detail.numbers[label]); return Number.isFinite(n) ? n : null; }
  const line = String(detail.body || '').replace(/\r\n/g, '\n').split('\nNotes:')[0].split('\n').find((l) => l.startsWith(`${label}: `));
  const v = line ? line.slice(label.length + 2).trim() : '';
  return /^\d{1,6}$/.test(v) ? Number(v) : null;
}

/** A person's own usual day for a label, from their earlier reports. */
function usual(before, label) {
  const ns = (before || []).map((d) => numberIn(d, label)).filter((n) => n != null);
  return ns.length < USUAL_DAYS ? null : Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 10) / 10;
}

/* ── June's report ────────────────────────────────────────────────────────── */

const S = {
  box: 'border:1px solid #e3e8f2;border-radius:12px;padding:14px 16px;margin:0 0 14px;background:#fff',
  flag: 'display:inline-block;border-radius:100px;padding:3px 10px;font-size:12.5px;font-weight:700;',
  red: 'background:#fde4e1;color:#a11c14', yellow: 'background:#fff3cd;color:#7a5200', green: 'background:#dcf5e5;color:#11603a',
};
const flag = (tone, words) => `<span style="${S.flag}${S[tone]}">${esc(words)}</span>`;

/** One person: { name, role, worked (minutes), open, scheduled, report, before }. */
function personHtml(p) {
  const r = p.report;
  const state = r ? flag('green', 'Report sent') : p.open ? flag('yellow', 'Still on the clock')
    : p.worked ? flag('red', 'Worked, no report') : flag('red', 'Scheduled, did not clock in');
  const head = `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:space-between"><b style="font-size:17px">${esc(p.name)}</b>${state}</div>`;
  const total = listed(r), timed = !!(r && r.tasks && r.tasks.length);
  const share = timed && p.worked ? Math.round((total / p.worked) * 100) : null;
  const time = `<p style="margin:8px 0">On the clock <b>${hm(p.worked)}</b>${timed ? `. Tasks listed <b>${hm(total)}</b>${share == null ? '' : ` (${share}% of the time)`}` : ''}.${
    share != null && share < 80 ? ` <span style="color:#a11c14;font-weight:600">${hm(Math.max(0, p.worked - total))} is not explained.</span>` : ''}</p>`;
  if (!r) return `<div style="${S.box}">${head}${time}</div>`;
  /* In the form's order: the database does not keep the order they were sent in. */
  const given = Object.keys(r.numbers || {}), asked = fieldsOf(p.role);
  const nums = [...asked.filter((l) => given.includes(l)), ...given.filter((l) => !asked.includes(l))].map((label) => {
    const n = r.numbers[label], u = usual(p.before, label);
    const word = u == null ? '' : n > u ? 'above' : n < u ? 'below' : 'same as';
    return `<tr><td style="padding:4px 10px 4px 0">${esc(label)}</td><td style="padding:4px 10px;text-align:right"><b>${esc(n)}</b></td>
      <td style="padding:4px 0;color:${word === 'below' ? '#a11c14' : word === 'above' ? '#11603a' : '#5a6a86'}">${u == null ? 'no usual yet' : `${word} their usual ${esc(u)}`}</td></tr>`;
  }).join('');
  return `<div style="${S.box}">${head}${time}
    <table style="border-collapse:collapse;font-size:14px;width:100%">${nums}</table>
    <div style="margin-top:10px;font-weight:700">What they did</div>
    ${timed ? `<ul style="margin:4px 0 0;padding-left:18px">${r.tasks.map((t) =>
      `<li style="margin:3px 0"><span style="color:#5a6a86">${clock(t.from)} to ${clock(t.to)} (${hm(lengthOf(t))})</span> ${esc(t.did)}</li>`).join('')}</ul>`
      : `<div style="white-space:pre-wrap">${esc(r.body || '')}</div>`}
    ${r.left ? `<p style="margin:10px 0 0"><b>Not finished:</b> ${esc(r.left)}</p>` : ''}
    ${r.need ? `<p style="margin:10px 0 0;padding:8px 10px;background:#fff3cd;border-radius:8px"><b>Needs from you:</b> ${esc(r.need)}</p>` : ''}</div>`;
}

/** Who belongs on a day's report: anyone who worked, was due to, or reported. */
const onReport = (p) => !!(p.worked || p.open || p.scheduled || p.report);

/** The whole day, or '' when nobody worked or was due to. Missing reports and
 *  requests for June come first. */
function reportHtml(people) {
  const on = (people || []).filter(onReport);
  if (!on.length) return '';
  const rank = (p) => (p.report ? (p.report.need ? 1 : 2) : 0);
  return [...on].sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name))).map(personHtml).join('');
}

/** "2 reports in, 1 missing": the email's subject says it before it is opened. */
function headline(people) {
  const on = (people || []).filter(onReport), sent = on.filter((p) => p.report).length, missing = on.length - sent;
  return `${sent} report${sent === 1 ? '' : 's'} in${missing ? `, ${missing} missing` : ''}`;
}

/* ── The form ─────────────────────────────────────────────────────────────── */

/** `o`: { role, zone, zoneLabel, now, key, rows: [{from, to, did}] in Chicago
 *  minutes, numbers, left, need, sent }. */
function formHtml(o) {
  const ahead = aheadOf(o.zone, o.now == null ? Date.now() : o.now);
  const row = (t) => `<div class="eod-row" data-row>
      <label>Start <input type="time" name="from" value="${t ? inputTime(t.from + ahead) : ''}"></label>
      <label>End <input type="time" name="to" value="${t && t.to != null ? inputTime(t.to + ahead) : ''}"></label>
      <label class="eod-did">What you did, and the result <input name="did" maxlength="${DID_MAX}" value="${esc(t ? t.did : '')}" placeholder="Answered 4 new leads"></label></div>`;
  const rows = (o.rows || []).slice(0, MAX_TASKS);
  const blanks = Math.max(1, 4 - rows.length);
  return `<form method="post" action="/admin/clock/finish" data-once data-eod="${esc(o.key)}" class="eod">
    <h3 style="margin:0 0 4px">1. What you did today</h3>
    <p class="muted" style="margin:0 0 8px">One line for each task, in order, with the time it started and ended${o.zoneLabel ? ` (${esc(o.zoneLabel)} time)` : ''}. Include meetings and breaks.</p>
    <div data-rows>${rows.map(row).join('')}${Array.from({ length: blanks }, () => row(null)).join('')}</div>
    <button type="button" class="btn btn-ghost" data-add hidden>Add a task</button>
    <h3 style="margin:16px 0 4px">2. Your numbers</h3>
    <p class="muted" style="margin:0 0 8px">Write 0 if there were none.</p>
    <div class="eod-nums">${fieldsOf(o.role).map((f) => `<label>${esc(f)} <input type="number" name="n" min="0" max="9999" inputmode="numeric" required value="${
      o.numbers && Object.hasOwn(o.numbers, f) ? esc(o.numbers[f]) : ''}"></label>`).join('')}</div>
    <h3 style="margin:16px 0 4px">3. Anything left?</h3>
    <label>Not finished (leave empty if everything is done)<textarea name="left" rows="2" maxlength="${NOTE_MAX}">${esc(o.left || '')}</textarea></label>
    <label>What you need from June (leave empty if nothing)<textarea name="need" rows="2" maxlength="${NOTE_MAX}">${esc(o.need || '')}</textarea></label>
    <p class="muted" style="margin:10px 0">This goes to Team chat and into June's report. Use customers' first names only. Do not write phone numbers or email addresses.</p>
    <button type="submit" data-busy="Sending…">Send my day and clock out</button></form>`;
}

const CSS = `<style>.eod label{display:block;margin:0 0 8px;font-size:13.5px}.eod input,.eod textarea{width:100%;box-sizing:border-box;min-height:42px;font-size:16px}
.eod-row{display:grid;grid-template-columns:118px 118px minmax(0,1fr);gap:8px;padding:8px 0;border-top:1px solid #eef1f6}
.eod-nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:4px 12px;align-items:end}
@media (max-width:640px){.eod-row{grid-template-columns:1fr 1fr}.eod-did{grid-column:1/-1}}</style>`;

/* Runs in the page: another row, and what was typed is kept on this device
   until it is sent, so a refused form or a closed tab loses nothing. */
function client() {
  var f = document.querySelector('form[data-eod]');
  if (!f) return;
  var key = 'jt:eod:' + f.getAttribute('data-eod'), box = f.querySelector('[data-rows]'), add = f.querySelector('[data-add]');
  var MAX = 30;
  function addRow() {
    var rows = box.querySelectorAll('[data-row]');
    if (rows.length >= MAX) return null;
    var c = rows[0].cloneNode(true);
    c.querySelectorAll('input').forEach(function (i) { i.value = ''; i.removeAttribute('value'); });
    box.appendChild(c);
    return c;
  }
  function read() {
    return { rows: Array.from(box.querySelectorAll('[data-row]')).map(function (r) { return Array.from(r.querySelectorAll('input')).map(function (i) { return i.value; }); }),
      rest: Array.from(f.querySelectorAll('.eod-nums input, textarea')).map(function (i) { return i.value; }) };
  }
  function save() { try { localStorage.setItem(key, JSON.stringify(read())); } catch (e) { /* private window: nothing kept */ } }
  try {
    Object.keys(localStorage).forEach(function (k) { if (k.indexOf('jt:eod:') === 0 && k !== key) localStorage.removeItem(k); });
    var old = JSON.parse(localStorage.getItem(key) || 'null');
    if (old && old.rows) {
      old.rows.slice(0, MAX).forEach(function (vals, n) {
        var r = box.querySelectorAll('[data-row]')[n] || addRow();
        if (r) r.querySelectorAll('input').forEach(function (i, j) { if (vals[j]) i.value = vals[j]; });
      });
      f.querySelectorAll('.eod-nums input, textarea').forEach(function (i, n) { if (old.rest && old.rest[n]) i.value = old.rest[n]; });
    }
  } catch (e) { /* an unreadable draft is ignored */ }
  add.hidden = false;
  add.onclick = function () { var r = addRow(); if (r) r.querySelector('input').focus(); };
  f.addEventListener('input', save);
}

module.exports = { FIELDS, fieldsOf, MAX_TASKS, REPORT_HOUR, USUAL_DAYS, parse, bodyText, chatText, numberIn, usual, listed, localMinutes,
  clock, hm, onReport, reportHtml, headline, formHtml, CSS, client };
