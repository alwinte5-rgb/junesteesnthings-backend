'use strict';

/* Myra's day (owner, 2026-12-28: "I need her tasks to focus on social media
   engagement, rebranding, following up on leads, and making improvements ...
   She is very literal and will stop doing a task if it doesn't make sense").
   She sells June's Tees only: no design work, no posting, no software sales.

   Every block says what to press, when it is finished, and what to do instead
   when it cannot be done, so there is never a reason to stop. What she did is
   saved block by block, with her own words, and June reads the same list.

   The words name real buttons and real sections of the back office. A renamed
   button makes a literal reader stop: change it here too. */

const shifts = require('./work-shifts');

const ZONE = 'America/Chicago';
const MEETING_AT = 11 * 60;
const DEFAULT_START = 10 * 60;
const NOTE_MAX = 400;
/* The new look goes up everywhere on this day (owner, 2026-12-27). Before it
   she lists what is old; from then on she checks that it is gone. */
const NEW_LOOK_DAY = '2027-02-01';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dayOf = (now) => shifts.dateIn(now, ZONE);
/** Mon = 0 ... Fri = 4; a weekend shift reads as Friday. */
const weekdayIx = (d) => Math.min(shifts.weekdayOfDate(d) - 1, 4);
/** Which of `n` this work day is on, moving on by one each work day. */
function turn(d, n) {
  const weeks = Math.floor(Date.parse(`${shifts.addDays(d, 1 - shifts.weekdayOfDate(d))}T00:00:00Z`) / (7 * 864e5));
  return (weeks * 5 + weekdayIx(d)) % n;
}

/* ── What changes from day to day ─────────────────────────────────────────── */

const LOCAL_PAGES = [
  'restaurants and coffee shops', 'gyms and adult sports teams', 'hair salons and barber shops',
  'churches and community groups', 'party planners, bakeries and photographers',
];

const PLACES = [
  { name: 'our Facebook page', url: 'https://www.facebook.com/Jtees228', how: 'Look at the profile picture, the cover picture and "About".' },
  { name: 'our Instagram profile', url: 'https://www.instagram.com/jtees228/', how: 'Look at the profile picture, the words under it and the link.' },
  { name: 'our TikTok profile', url: 'https://www.tiktok.com/', how: 'Sign in, open our profile, and look at the picture, the words under it and the link.' },
  { name: 'our Google business listing', url: 'https://www.google.com/search?q=June%27s+Tees+Chicago', how: 'Look at the box about our shop on the results page: pictures, phone, address and hours.' },
  { name: 'our Yelp page', url: 'https://www.yelp.com/', how: 'Search Yelp for "June\'s Tees" in Chicago. Look at the pictures, phone, address and hours.' },
  { name: 'our website homepage', url: 'https://www.jtees.net/', how: 'Look at the top and the bottom of the page.' },
  { name: 'our contact page', url: 'https://www.jtees.net/contact.html', how: 'Look at the phone, address and hours.' },
  { name: 'Google Images', url: 'https://www.google.com/search?tbm=isch&q=June%27s+Tees+Chicago', how: 'Look at the first 20 pictures. Which ones still show our old logo?' },
  { name: 'Bing', url: 'https://www.bing.com/search?q=June%27s+Tees+Chicago', how: 'Look at the box about our shop: pictures, phone, address and hours.' },
  { name: 'Yahoo', url: 'https://search.yahoo.com/search?p=June%27s+Tees+Chicago', how: 'Look at the box about our shop: pictures, phone, address and hours.' },
];

const IMPROVE = [
  { title: 'order a shirt like a customer', url: 'https://www.jtees.net/', label: 'Our website',
    steps: ['Open www.jtees.net on your phone.', 'Pick a T-shirt, add any design, and go as far as the cart. Do not pay.'] },
  { title: 'read the quote form', url: 'https://www.jtees.net/', label: 'Our website',
    steps: ['Open www.jtees.net and find the quote form.', 'Read every question as if you have never ordered a shirt. Do not send the form.'] },
  { title: 'read 3 product pages', url: 'https://www.jtees.net/', label: 'Our website',
    steps: ['Open 3 products on www.jtees.net that you have not checked before.', 'On each one, look for the price, the sizes, the colors and a clear picture.'] },
  { title: 'one question customers keep asking', url: '/admin/playbook', label: 'Playbook',
    steps: ['Think of one question customers asked more than once this week.', 'Look for the answer in the Playbook. Write the question, and the best short answer.'] },
  { title: 'one thing that slowed you down', url: '/admin/playbook', label: 'Playbook',
    steps: ['Think of one thing in your work this week that was slow or confusing.', 'Write what you were trying to do and where you got stuck.'] },
];

/* ── The blocks ───────────────────────────────────────────────────────────── */

/* A block's place in this list is how its record is saved, so new blocks go
   at the end; the order she works in is set by `layout`. */
const KEYS = ['leads', 'followups', 'facebook', 'instagram', 'meeting', 'local', 'rebrand', 'improve', 'project', 'recheck', 'record'];
const MINUTES = { recheck: 15, record: 15 };
/* What June reads beside each block, on her dashboard and in Shift Reports. */
const NAMES = { leads: 'New leads', followups: 'Follow-ups', facebook: 'Facebook', instagram: 'Instagram and TikTok', meeting: 'Team meeting',
  local: 'Local pages', rebrand: 'Rebrand check', improve: 'One improvement', project: 'Her task', recheck: 'Last check', record: 'Sent her day' };

const MAY_SAY = 'You can say these without asking June: hello, thank you, what we print, and "What is the best phone number or email for your quote?"';
const ASK_FIRST = 'Ask June before you write any of these: a price, a date, a discount, or an answer to a complaint.';
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** The day's blocks, in KEYS order. `live` carries what the page already
 *  knows: { leads, followUps } counts, `task` (her next step) and `priority`. */
function blocks(d, live = {}) {
  const place = PLACES[turn(d, PLACES.length)];
  const test = IMPROVE[weekdayIx(d)];
  const pages = LOCAL_PAGES[weekdayIx(d)];
  const newLook = d >= NEW_LOOK_DAY;
  const { task, priority } = live;
  const counted = (n, some, none) => (Number.isInteger(n) ? (n > 0 ? some : none) : '');
  const byKey = {
    leads: {
      title: 'Answer new leads',
      now: counted(live.leads, `${people(live.leads)} waiting for a reply.`, 'Nobody is waiting right now.'),
      links: [['Open Leads', '/admin/leads#to-answer']],
      steps: ['Open Leads. Find the heading "Answer these". Start with the first person.',
        'Press "Email them". Then press "Write a reply with Claude". Read it and fix anything that is wrong.',
        'Press "Send to June to check". June sends it. Do not wait for the answer. Do the next person.'],
      know: 'The person stays on the list until June approves your reply. That is normal. Do not write to them twice.',
      done: 'You wrote one reply to every person under "Answer these".',
      instead: 'Nobody is waiting? Press "Nothing to do" and start the next block early.',
    },
    followups: {
      title: 'Follow up on leads and quotes',
      now: counted(live.followUps, `${people(live.followUps)} to follow up with today.`, 'No lead follow-ups are due today. Check Quotes.'),
      links: [...(live.followUps > 0 ? [['Follow-ups due', '#sec-followups-due']] : []), ['Open Quotes', '/admin/quotes']],
      /* The list is only on the page when it has names: a step about a heading
         that is not there stops her. */
      steps: [...(live.followUps === 0 ? [] : ['On this page, find "Follow-ups due". Open each name and write to them the same way you answer a new lead.',
        'Under the lead, write a short note, pick a "follow up" date 3 days from today, and press "Save".']),
        'Open Quotes. Find the headings "Back from snooze" and "Gone quiet". On the first customer there, press "Open job".',
        'Go to the "Messages" box. Pick Email. Is Email gray? Pick Text. Write: "Hi [name], do you have any questions about your quote?" Press "Send".',
        'Claude reads it first. If Claude shows a better version, press "Use the corrected version" and press "Send" again. If you see "Send without the check", press it. Then June checks it. June sends it.',
        'Go back to Quotes and do the next customer.'],
      know: 'Skip the heading "New — not followed up yet". The system writes to those customers by itself.',
      done: `Every name in ${live.followUps === 0 ? '' : '"Follow-ups due", '}"Back from snooze" and "Gone quiet" has one message from you today.`,
      instead: 'Those headings are not there, or have no names? Press "Nothing to do" and start the next block early.',
    },
    facebook: {
      title: 'Answer Facebook comments and messages',
      links: [['Our Facebook page', 'https://www.facebook.com/Jtees228'], ['Add a lead', '/admin/leads']],
      steps: ['Open our Facebook page. Read the comments on the last 5 posts. Then open Messages.',
        'Answer everyone who wrote since your last shift. Leave older messages alone.',
        'If they want an order, ask: "What is the best phone number or email for your quote?"',
        'On Leads, open "Add a lead". Pick "A conversation I\'m having". Type their name, their phone or email, and their profile link. This is how you earn commission.'],
      know: `${MAY_SAY} ${ASK_FIRST}`,
      done: 'Every new comment and message has an answer. Every person who wants an order is on Leads.',
      instead: 'Nothing new? Open Reviews. Paste one Google review that has no reply. Press "Draft a reply, or use mine". Read the reply, then press "Send to June to post".',
      extra: [['Open Reviews', '/admin/reviews']],
    },
    instagram: {
      title: 'Answer Instagram and TikTok comments and messages',
      links: [['Our Instagram', 'https://www.instagram.com/jtees228/'], ['TikTok', 'https://www.tiktok.com/'], ['Add a lead', '/admin/leads']],
      steps: ['Open Instagram as @jtees228. Read the comments on the last 5 posts. Then open Messages.',
        'Do the same on TikTok.',
        'Answer everyone who wrote since your last shift. Leave older messages alone.',
        'If they want an order, ask for their phone or email. Then add them on Leads with "A conversation I\'m having".'],
      know: `${MAY_SAY} ${ASK_FIRST}`,
      done: 'Every new comment and message on both apps has an answer. Every person who wants an order is on Leads.',
      instead: 'Nothing new? Press "Nothing to do" and start the next block early.',
    },
    meeting: live.late ? {
      title: 'Ask June what is most important today',
      links: [['Open Team chat', '/admin/team-chat']],
      steps: ['The 11:00 meeting was before you started.', 'Write in Team chat: "What is the most important thing for me today?"',
        'Do not wait for the answer. Start the next block.'],
      know: priority ? `This week's priority from June: ${priority.goal}${priority.myra ? `. Your part: ${priority.myra}` : ''}` : '',
      done: 'Your question is in Team chat.',
      instead: 'Team chat does not open? Start the next block.',
    } : {
      title: 'Team meeting with June and Ely',
      links: [['Open Team chat', '/admin/team-chat']],
      steps: ['Join the meeting.', 'Tell June one thing you finished and one question you have.',
        'Ask June: "What is the most important thing for me today?"'],
      know: priority ? `This week's priority from June: ${priority.goal}${priority.myra ? `. Your part: ${priority.myra}` : ''}` : '',
      done: 'You know what is most important today.',
      instead: 'No meeting today? Write in Team chat: "What is the most important thing for me today?" Do not wait for the answer. Start the next block.',
    },
    local: {
      title: 'Comment on 10 local pages',
      links: [['Our Instagram', 'https://www.instagram.com/jtees228/'], ['Our Facebook page', 'https://www.facebook.com/Jtees228']],
      steps: [`Open Instagram as @jtees228. Today, find 10 Chicago pages that are ${pages}.`,
        'Read the newest post on each page. Write one kind, true sentence about it. Example: "The new menu looks great! Good luck this weekend."',
        'Follow the page.'],
      know: 'Do not sell in these comments. No prices, no links, and do not send them a message first. Skip schools.',
      done: 'You wrote 10 comments on 10 different pages.',
      instead: 'Instagram says "Try again later"? Stop there and use our Facebook page. If that stops too, write how many you did and start the next block.',
    },
    rebrand: {
      title: newLook ? `Rebrand: check the new look on ${place.name}` : `Rebrand: look for our old look on ${place.name}`,
      links: [[`Open ${place.name}`, place.url]],
      steps: [`Open ${place.name}. ${place.how}`,
        'Check these 5 things: 1) The logo is the pink "June\'s Tees" script. 2) The phone is (773) 900-4592. 3) The place is Lakeview, Chicago, by appointment. 4) The hours are Monday to Friday, 10:30 AM to 6 PM. 5) The website is jtees.net.',
        'In "What I did" below, write each one as OK or WRONG. Example: "Logo WRONG, phone OK, place OK, hours OK, website OK."',
        newLook ? 'If anything is WRONG, send the same words to June in the Mailbox.' : 'Do not change anything yourself. All the new logos go up together on February 1. Ely makes the pictures.'],
      know: 'You do not design anything in this block. You only look and write what you see.',
      done: 'All 5 things are written as OK, WRONG or "not shown".',
      instead: 'Cannot open the page, or one of the 5 is not there? Write "not shown" and go on.',
    },
    improve: {
      title: `Make one thing better: ${test.title}`,
      links: [[test.label, test.url], ['Write to June', '/admin/mailbox/new']],
      steps: [...test.steps,
        'In "What I did" below, write 3 things: what is wrong, where it is, and how you would fix it.',
        'If a picture helps, take a screenshot and send it to June in the Mailbox.'],
      know: 'One thing is enough. You do not fix it yourself. June decides.',
      done: 'You wrote one problem and one way to fix it.',
      instead: 'Nothing is wrong? Write "Checked, all good" and what you checked. That counts as done.',
    },
    project: task ? {
      title: 'Work on your next task',
      now: task.title,
      links: [['Open the task', task.url]],
      steps: ['Open the task and read all of it.', 'If you see "Start: I accept this task", press it.',
        'Work on it until this block ends.', 'If you finish the task, press "Mark completed" on it.'],
      know: 'Most tasks take more than one day. If you worked on it today, press "Done" here, even if the task is not finished. Go on with it tomorrow.',
      done: 'You worked on it for the whole block.',
      instead: 'The task does not make sense? Press "This doesn\'t make sense" and write your question. Then do 5 old leads: open Leads, press "Contacted", and write a note and a follow-up date on each.',
    } : {
      title: 'Tidy 5 old leads',
      links: [['Open contacted leads', '/admin/leads?status=contacted']],
      steps: ['Open Leads and press "Contacted".', 'Pick the 5 oldest that have no "follow up" date.',
        'On each one, write a short note, pick a "follow up" date in the next 7 days, and press "Save".'],
      know: 'You have no other task from June today, so this is your work for this block.',
      done: '5 leads have a note and a follow-up date.',
      instead: 'Fewer than 5 there? Do the ones you see. Then press "Done".',
    },
    recheck: {
      title: 'Check everything one more time',
      links: [['Open Leads', '/admin/leads#to-answer'], ['Our Facebook page', 'https://www.facebook.com/Jtees228'], ['Our Instagram', 'https://www.instagram.com/jtees228/']],
      steps: ['Leads: is anyone new under "Answer these"? Answer them.', 'Facebook, Instagram and TikTok: is there anything new? Answer it.',
        'On this page, look for "Waiting on the owner". If June sent something back, fix it and send it again.'],
      know: '',
      done: 'Nothing new is waiting for you.',
      instead: 'No time left? Write what is still waiting in "What I did", and go to the last block.',
    },
    record: {
      title: 'Send June your day',
      links: [],
      steps: ['Look at each block above. Press a button on any block that has none.', 'Fill in the numbers below. Write 0 if there were none.',
        'Press "Send my day to June". Then clock out.'],
      know: 'What you wrote in "What I did" is added by itself. Do not type it again.',
      done: 'The Shift Reports page opens and you see your day on it.',
      instead: 'Not sure about a number? Leave it empty and send it anyway.',
    },
  };
  return KEYS.map((key) => ({ key, mins: MINUTES[key] || 30, ...byKey[key] }));
}

/** The order she works in and the time of each block: one after another from
 *  `start` (minutes after midnight, Chicago), with the meeting at 11:00. A day
 *  that starts after it opens by asking June instead (`live.late`). */
const ORDER = ['leads', 'followups', 'facebook', 'instagram', 'local', 'rebrand', 'improve', 'project', 'recheck', 'record'];
function layout(list, start) {
  const by = new Map(list.map((b, index) => [b.key, { ...b, index }]));
  const out = [];
  const put = (key, from) => { const b = by.get(key); out.push({ ...b, from, to: from + b.mins }); return from + b.mins; };
  let at = start, met = start > MEETING_AT;
  if (met) at = put('meeting', at);
  for (const key of ORDER) {
    if (!met && at >= MEETING_AT) { at = put('meeting', at); met = true; }
    at = put(key, at);
  }
  if (!met) put('meeting', Math.max(at, MEETING_AT));
  return out;
}

/** To the nearest half hour, so the meeting always falls between two blocks. */
const halfHour = (min) => Math.round(min / 30) * 30;

/** Is today a work day, and from when? The clock wins over the schedule: she
 *  is working if she is clocked in. A week with no hours entered at all counts
 *  Monday to Friday (owner, 2026-12-28: the whole day disappeared when last
 *  week's hours ran out). `rows` null means the schedule could not be read. */
function workday(rows, clockedAt, now = new Date()) {
  const d = dayOf(now);
  const week = shifts.weekOccurrences(rows || [], shifts.mondayOf(now, ZONE), ZONE);
  const today = week.find((o) => shifts.dateIn(o.start, ZONE) === d);
  const past = (rows || []).filter((r) => r.zone === ZONE)
    .sort((a, b) => String(b.starts_on || '').localeCompare(String(a.starts_on || '')))[0];
  const usual = today ? shifts.localMinutes(today.start, ZONE) : past ? Number(past.start_min) : DEFAULT_START;
  if (clockedAt) return { on: true, start: halfHour(shifts.localMinutes(new Date(clockedAt), ZONE)), why: 'clock' };
  if (today) return { on: true, start: halfHour(usual), why: 'schedule' };
  if (!week.length && shifts.weekdayOfDate(d) <= 5) return { on: true, start: halfHour(usual), why: 'no-hours' };
  return { on: false, start: halfHour(usual), why: 'off' };
}

/** Her next task as { title, url }: June's weekly deliverable first, then the
 *  soonest due. A step that starts on a later day is not today's work. */
function nextTask(tasks, actorId, d) {
  const ymd = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '');
  const mine = (tasks || []).filter((t) => Number(t.assigned_to) === Number(actorId) && (!t.starts_on || ymd(t.starts_on) <= d));
  const rank = (t) => (String(t.auto_ref || '').startsWith('team-priority:') ? 0 : 1);
  const t = mine.sort((a, b) => rank(a) - rank(b) || (ymd(a.due_on) || '9999').localeCompare(ymd(b.due_on) || '9999') || a.id - b.id)[0];
  if (!t) return null;
  return { title: String(t.title || ''), url: t.project_id ? `/admin/projects/${Number(t.project_id)}#step-${Number(t.id)}` : '#sec-tasks' };
}

/* ── The page ─────────────────────────────────────────────────────────────── */

const FIELDS = ['Leads answered', 'Follow-ups sent', 'Customer comments answered', 'New people added to Leads', 'Local comments', 'Quote drafts'];

const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')}`;
const ampm = (m) => (Math.floor(m / 60) % 24 < 12 ? 'AM' : 'PM');
const span = (b) => `${clock(b.from)}–${clock(b.to)} ${ampm(b.to)}`;

const CSS = `<style>
.sd h2{margin:0 0 4px}.sd-top{display:flex;flex-wrap:wrap;gap:6px 14px;justify-content:space-between;align-items:baseline}
.sd-b{border:1px solid #e3e8f2;border-left:5px solid #cbd5e1;border-radius:12px;margin:10px 0;background:#fff;overflow-wrap:anywhere}
.sd-b>summary{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;padding:12px 14px;cursor:pointer;list-style:none}
.sd-b>summary::-webkit-details-marker{display:none}
.sd-time{font-weight:700;color:#475569;min-width:112px;font-variant-numeric:tabular-nums}
.sd-title{font-weight:700;font-size:16px;flex:1 1 220px}
.sd-state{font-size:12.5px;font-weight:700;border-radius:999px;padding:2px 10px;background:#eef1f6;color:#475569}
.sd-b[data-status="Done"]{border-left-color:#15803d}.sd-b[data-status="Done"] .sd-state{background:#dcfce7;color:#166534}
.sd-b[data-status="Not needed"]{border-left-color:#15803d}.sd-b[data-status="Not needed"] .sd-state{background:#dcfce7;color:#166534}
.sd-b[data-status="Blocked"]{border-left-color:#b45309}.sd-b[data-status="Blocked"] .sd-state{background:#fef3c7;color:#92400e}
.sd-b.is-now{border-color:#E0107A;border-left-color:#E0107A;box-shadow:0 0 0 2px #E0107A22}
.sd-now{display:none;font-size:12px;font-weight:800;background:#E0107A;color:#fff;border-radius:999px;padding:2px 10px}
.sd-b.is-now .sd-now{display:inline}
.sd-in{padding:0 14px 14px}.sd-in p{margin:8px 0}.sd-in ol{margin:6px 0 10px 22px;padding:0}.sd-in li{margin:6px 0;line-height:1.5}
.sd-live{font-weight:700;color:#0D0D12}.sd-links{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.sd-box{border-radius:10px;padding:9px 12px;margin:8px 0;line-height:1.5}.sd-done{background:#f0fdf4}.sd-else{background:#fff7ed}.sd-know{background:#f1f5f9}
.sd textarea{width:100%;box-sizing:border-box;min-height:64px}.sd label{display:block;font-weight:600;margin:10px 0 4px}
.sd-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.sd-act button{margin:0}.sd-act button[hidden]{display:none}.sd-act button[aria-pressed="true"]{outline:3px solid #15803d55}
.sd-ask{margin-top:10px;padding:12px;border:1px solid #f5d0a9;border-radius:10px;background:#fffaf3}.sd-ask[hidden]{display:none}
.sd-nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:0 14px}.sd-nums input{width:100%;box-sizing:border-box}
.sd-msg{min-height:20px;font-weight:600}
</style>`;

const linkHtml = ([label, url]) => `<a class="btn btn-ghost" href="${esc(url)}"${/^https:/.test(url) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(label)} &rarr;</a>`;

function recordForm(d, sent) {
  if (sent) return '<p class="sd-box sd-done"><b>Your day was sent to June.</b> You can clock out.</p>';
  return `<form method="post" action="/admin/shift-reports" data-day-report>
    <input type="hidden" name="day" value="${esc(d)}"><input type="hidden" name="subject" value="Shift results"><input type="hidden" name="body">
    <div class="sd-nums">${FIELDS.map((f) => `<label>${esc(f)}<input type="number" min="0" max="999" inputmode="numeric" data-label="${esc(f)}"></label>`).join('')}</div>
    <label>Anything else June should know? (you can leave this empty)<textarea data-extra maxlength="900" rows="2"></textarea></label>
    <button class="btn" disabled>Send my day to June</button></form>`;
}

function blockHtml(b, d, sent) {
  const asks = b.key !== 'record';
  return `<details class="sd-b" data-block="${b.index}" data-from="${b.from}" data-to="${b.to}" data-status="Unmarked">
    <summary><span class="sd-time">${span(b)}</span><span class="sd-title">${esc(b.title)}</span><span class="sd-now">NOW</span><span class="sd-state" data-state>Not marked yet</span></summary>
    <div class="sd-in">
      ${b.now ? `<p class="sd-live">${esc(b.now)}</p>` : ''}
      <ol>${b.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      ${b.links.length || b.extra ? `<div class="sd-links">${[...b.links, ...(b.extra || [])].map(linkHtml).join('')}</div>` : ''}
      ${b.know ? `<div class="sd-box sd-know">${esc(b.know)}</div>` : ''}
      <div class="sd-box sd-done"><b>Finished when:</b> ${esc(b.done)}</div>
      <div class="sd-box sd-else"><b>If you can't:</b> ${esc(b.instead)}</div>
      ${b.key === 'record' ? recordForm(d, sent) : ''}
      ${asks ? `<label>What I did<textarea data-note maxlength="${NOTE_MAX}" rows="2" placeholder="One or two short sentences"></textarea></label>` : ''}
      ${asks ? `<div class="sd-act"><button type="button" class="btn" data-set="Done" disabled>Done</button>
        <button type="button" class="btn btn-ghost" data-set="Not needed" disabled>Nothing to do</button>
        <button type="button" class="btn btn-ghost" data-open-ask disabled>This doesn't make sense</button>
        <button type="button" class="btn btn-ghost" data-set="Unmarked" disabled hidden>Undo</button></div>
      <div class="sd-ask" hidden><label>What does not make sense? June gets your question.<textarea data-question maxlength="600" rows="3"></textarea></label>
        <button type="button" class="btn" data-ask disabled>Send to June and open the next block</button></div>` : ''}
    </div></details>`;
}

/** Her whole day. `ctx`: { sent: Set, work, live, extra }. */
function page(actor, now, ctx = {}) {
  const d = dayOf(now);
  const work = ctx.work || { on: true, start: DEFAULT_START, why: 'schedule' };
  if (!work.on) {
    return `${CSS}<section id="sales-day" class="card sd"><h2 class="card-title">My day</h2>
      <p>You are not on the schedule today. If you are working, clock in and open My Day again. Your day will be here.</p>
      <p><a class="btn" href="/admin/clock">Clock in</a> <a class="btn btn-ghost" href="/admin/shift-reports">Days I sent</a></p></section>`;
  }
  const rows = layout(blocks(d, { ...ctx.live, late: work.start > MEETING_AT }), work.start);
  const p = (ctx.live || {}).priority;
  const dayName = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`));
  return `${CSS}<section id="sales-day" class="card sd" data-person="${Number(actor.id)}" data-day="${d}">
    <div class="sd-top"><h2 class="card-title">My day · ${esc(dayName)}</h2><a href="/admin/shift-reports">Days I sent</a></div>
    <p>Do one block, press a button, then do the next one. The pink block is the one for right now. All times are Chicago time.</p>
    ${work.why === 'no-hours' ? '<p class="sd-box sd-know">June has not entered your hours for this week yet. You can still do your day. The times change to match when you clock in.</p>' : ''}
    ${p ? `<p class="sd-box sd-know"><b>This week's priority:</b> ${esc(p.goal)}${p.myra ? ` <b>Your part:</b> ${esc(p.myra)}` : ''}</p>` : ''}
    <p class="sd-msg" role="status" data-day-msg>Loading your day…</p>
    ${rows.map((b) => blockHtml(b, d, ctx.sent && ctx.sent.has('Shift results'))).join('')}
    ${ctx.extra || ''}</section><script>(${client.toString()})()</script>`;
}

/* Runs in the page. Saves one block at a time; the server's answer is what is
   shown, never what was pressed. A note being typed is never replaced. */
function client() {
  const root = document.getElementById('sales-day');
  const cards = root ? Array.from(root.querySelectorAll('[data-block]')) : [];
  if (!cards.length) return;
  const msg = root.querySelector('[data-day-msg]');
  const form = root.querySelector('[data-day-report]');
  const words = { Done: '✓ Done', 'Not needed': '✓ Nothing to do', Blocked: 'Question sent to June', Deferred: 'Later', Unmarked: 'Not marked yet' };
  const versions = {}, state = {};
  let stale = false, ready = false, chain = Promise.resolve();
  /* One request at a time, in the order they were asked for: a save waits for
     the one before it, so it always carries the newest version. */
  const queue = (job) => (chain = chain.then(job, job));
  const say = (t) => { msg.textContent = t; };
  const note = (c) => c.querySelector('[data-note]');
  const ix = (c) => Number(c.dataset.block);
  function lock(on) {
    root.querySelectorAll('[data-set],[data-open-ask],[data-ask],[data-day-report] button').forEach((b) => { b.disabled = on; });
  }
  function minutes() {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map((x) => [x.type, x.value]));
    return Number(p.hour) * 60 + Number(p.minute);
  }
  function markNow(open) {
    const m = minutes();
    const cur = cards.find((c) => m >= Number(c.dataset.from) && m < Number(c.dataset.to));
    cards.forEach((c) => c.classList.toggle('is-now', c === cur));
    if (open) (cur || cards[0]).open = true;
  }
  function show(items) {
    items.forEach((it, i) => {
      const c = cards.find((x) => ix(x) === i);
      if (!c) return;
      versions[i] = it.version; state[i] = it.status;
      c.dataset.status = it.status;
      c.querySelector('[data-state]').textContent = words[it.status] || it.status;
      c.querySelectorAll('[data-set]').forEach((b) => {
        if (b.dataset.set === 'Unmarked') b.hidden = it.status === 'Unmarked';
        else b.setAttribute('aria-pressed', String(b.dataset.set === it.status));
      });
      const n = note(c);
      if (n && document.activeElement !== n && !n.dataset.dirty) n.value = it.note || '';
    });
    const marked = items.filter((x) => x.status !== 'Unmarked').length;
    say(marked + ' of ' + items.length + ' blocks marked. Saved.');
  }
  async function send(change) {
    const r = await fetch('/admin/my-day/checklist.json', change
      ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shift-Check': '1' }, body: JSON.stringify(change), keepalive: true } : { cache: 'no-store' });
    if (r.status === 409) { stale = true; lock(true); say('Your day changed in another window. Refresh this page.'); return false; }
    if (!r.ok) throw Error();
    const data = await r.json();
    if (data.day !== root.dataset.day) { stale = true; lock(true); say('A new day started. Refresh this page.'); return false; }
    show(data.people.find((p) => p.id === Number(root.dataset.person)).items);
    return true;
  }
  /* No status: her words alone, saved as she leaves the box. The buttons stay
     on for that one: leaving the box is often the press on "Done" itself. */
  async function save(c, status) {
    if (stale) return false;
    if (status) lock(true);
    say('Saving…');
    const ok = await queue(async () => {
      if (stale) return false;
      const i = ix(c), n = note(c);
      try {
        if (n) delete n.dataset.dirty;
        return await send({ day: root.dataset.day, index: i, version: versions[i], status: status || state[i] || 'Unmarked', note: n ? n.value.trim() : '' });
      } catch {
        if (n) n.dataset.dirty = '1';
        say('That did not save. Check your internet and press the button again.');
        return false;
      }
    });
    if (status && !stale) lock(false);
    return ok;
  }
  function next(c) {
    const after = cards.slice(cards.indexOf(c) + 1).find((x) => (state[ix(x)] || 'Unmarked') === 'Unmarked');
    c.open = false;
    if (after) { after.open = true; after.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }
  cards.forEach((c) => {
    const n = note(c), ask = c.querySelector('.sd-ask');
    if (n) {
      n.oninput = () => { n.dataset.dirty = '1'; };
      n.onchange = () => { if (ready) save(c); };
    }
    c.querySelectorAll('[data-set]').forEach((b) => { b.onclick = async () => {
      if (await save(c, b.dataset.set) && b.dataset.set !== 'Unmarked') next(c);
    }; });
    const open = c.querySelector('[data-open-ask]');
    if (open) open.onclick = () => { ask.hidden = !ask.hidden; if (!ask.hidden) ask.querySelector('textarea').focus(); };
    const go = c.querySelector('[data-ask]');
    if (go) go.onclick = async () => {
      const q = ask.querySelector('textarea'), text = q.value.trim();
      if (!text) { q.focus(); return say('Write your question first.'); }
      if (stale) return;
      lock(true); say('Sending…');
      let sent = false;
      try {
        const title = c.querySelector('.sd-title').textContent.trim();
        const r = await fetch('/admin/mailbox', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ subject: 'Team help request', body: text.split('\n')[0].slice(0, 160) + '\nNeeded by: today, during my shift\nBlocked: ' + title + '\n' + text }) });
        /* A refused question shows its form again with a 200: only its own new
           conversation means June has it. */
        sent = r.ok && /^\/admin\/mailbox\/\d+$/.test(new URL(r.url).pathname);
      } catch { sent = false; }
      lock(false);
      if (!sent) return say('Your question was not sent. Press the button again.');
      q.value = ''; ask.hidden = true;
      if (note(c) && !note(c).value.trim()) note(c).value = ('Asked June: ' + text).slice(0, 400);
      const ok = await save(c, 'Blocked') || await save(c, 'Blocked');
      if (stale) return;
      next(c);
      say('June has your question. Do not wait for the answer. Do the next block.' + (ok ? '' : ' (The mark on that block did not save.)'));
    };
  });
  if (form) form.onsubmit = () => {
    const nums = Array.from(form.querySelectorAll('input[type=number]')).filter((x) => x.value !== '').map((x) => x.dataset.label + ': ' + Number(x.value));
    const lines = cards.filter((c) => note(c)).map((c) => {
      const t = note(c).value.replace(/\s+/g, ' ').trim();
      return (state[ix(c)] || 'Unmarked') + ' | ' + c.querySelector('.sd-title').textContent.trim() + (t ? ' — ' + t : '');
    });
    const extra = form.querySelector('[data-extra]').value.trim() || 'None';
    form.elements.namedItem('body').value = [...nums, 'Notes: ' + extra, 'My day, block by block', ...lines].join('\n').slice(0, 5900);
    form.querySelector('button').disabled = true;
  };
  markNow(!location.hash);
  const load = () => (stale ? null : queue(() => send()).then((ok) => { if (ok && !ready) { ready = true; lock(false); } }).catch(() => say('Could not load your day. Trying again shortly.')));
  load();
  setInterval(() => { markNow(false); if (!document.hidden) load(); }, 20000);
}

module.exports = { KEYS, NAMES, FIELDS, NOTE_MAX, NEW_LOOK_DAY, PLACES, blocks, layout, workday, nextTask, page, turn };
