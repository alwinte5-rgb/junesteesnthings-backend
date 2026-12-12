'use strict';
// Read-only views. Requests and shift summaries use the existing team Mailbox.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day = date => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Chicago'}).format(date);
const role = name => /^myra\b/i.test(name.trim()) ? 'sales' : /^(ely|eli|ellie)\b/i.test(name.trim()) ? 'creative' : '';
const fields = {
  sales: ['Meaningful interactions','Inquiries helped','Qualified organic leads','Quote drafts','Posts prepared','Stories prepared','Blog drafts','Orders confirmed','Decisions reviewed with June','Correct first decisions'],
  creative: ['Graphics uploaded','Videos delivered','Profiles improved','Experiments run','Website clicks','Organic inquiries attributed','Profile visits','Daily reach (sum)']
};
const cases = [
 ['Can you embroider my jacket?', 'Information first. Check the customer-supplied garment policy and fabric. Do not promise acceptance.'],
 ['How much for shirts?', 'Clarify quantity, garment, sizes, print locations, artwork, deadline and pickup or shipping. No price yet.'],
 ['Can I pick up Friday for a Saturday event?', 'Escalate timing to June before promising anything. Check the order and production status.'],
 ['Please quote the attached complete specs. All details are confirmed.', 'Check the playbook and specifications. Prepare a draft for June only.'],
 ['My order arrived with a mistake.', 'Acknowledge the issue in a draft, collect order details and escalate. Never promise a refund.']
];
function plan(sales, d) {
 const w = (new Date(d+'T12:00Z').getUTCDay()+6)%7;
 const focus = ['Plan this week with Ely. Agree on a topic and request assets.', 'Write or revise one blog section and check product links.', 'Find a local event or vendor application. Record the next legitimate step.', 'Review repeat order opportunities and draft a personal check-in.', 'Share results with Ely and propose one change for next week.'][w] || 'Review the active campaign with June.';
 if (!sales) return [
 ['8 AM','Email June your plan. Check paid artwork and deadline risks.'],
 ['8:10–11','Protected creative time. Prioritize customer work, graphics or the next video.'],
 ['11–11:15','Team meeting. Set the marketing priority and brief Myra.'],
 ['11:15–12:40','Flexible block. Manage profiles, review analytics, upload assets to COS and test improvements.'],
 ['12:40–1','Handoff to Myra. Send June results, links and blockers before signing off.']
 ];
 return [
 ['10–10:10','Review JTees and email June your priorities and blockers.'],
 ['10:10–10:45','Triage inquiries. Use the playbook and draft responses for review.'],
 ['10:45–11','Check Meta and TikTok. Bring one question and results to the meeting.'],
 ['11–11:15','Team meeting. Confirm today’s priorities with June and Ely.'],
 ['11:15–12','Engage with local accounts. Reply to ordinary public comments only.'],
 ['12–12:40','Use COS. Prepare captions and organize approved graphics for Ely.'],
 ['12:40–1','Follow up with Ely on uploads, content gaps and next steps.'],
 ['1–1:45',focus],
 ['1:45–2:20','Check inquiries, reorders and comments. Prepare follow-ups for approval.'],
 ['2:20–2:45','Practice one decision below, update COS and flag anything waiting on June.'],
 ['2:45–3','Send June the end-of-shift email and record results.']
 ];
}
const css = '<style>.shiftbox{overflow-wrap:anywhere}.shiftbox details,.shiftbox label{display:block;margin:10px 0}.shiftbox summary{cursor:pointer;font-weight:650}.shiftbox textarea,.shiftbox input:not([type=checkbox]){width:100%;box-sizing:border-box;padding:8px}.shiftbox .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:0 14px}.shiftbox small{display:block;margin:6px 0}.shiftbox pre{white-space:pre-wrap;font:inherit}</style>';
function requestForm(){
 return `<details><summary>Request from June</summary>
 <form method="post" action="/admin/mailbox" data-request>
 <input type="hidden" name="subject" value="Team help request"><input type="hidden" name="body">
 <label>What do you need June to do?<input required maxlength="180" placeholder="Film a 10-second clip of the embroidery machine"></label>
 <label>Needed by (Chicago time)<input required maxlength="65" placeholder="Wednesday by noon, or flexible"></label>
 <label>What is blocked? Include the job or file link if relevant.<textarea required maxlength="600"></textarea></label>
 <small>For help, files or decisions. Use Approvals for quotes and customer messages.</small>
 <button class="btn" disabled>Send to June’s support list</button></form></details>`;
}
function client(){
 const root = document.getElementById('shift-guide');
 const request = root.querySelector('[data-request]');
 request.onsubmit = e => {
   const parts = Array.from(request.querySelectorAll('label input,textarea'), x=>x.value.trim());
   if(parts.some(x=>!x)){e.preventDefault();return;}
   request.elements.namedItem('body').value = parts[0]+'\nNeeded by: '+parts[1]+'\nBlocked: '+parts[2];
   request.querySelector('button').disabled=true;
 };
 request.querySelector('button').disabled=false;
 const key = 'jtees.shift.'+root.dataset.person+'.'+root.dataset.day;
 root.querySelectorAll('[data-check]').forEach((el,i)=>{
   try { el.checked=localStorage.getItem(key+'.'+i)==='1'; } catch {}
   el.onchange=()=>{try{localStorage.setItem(key+'.'+i,el.checked?'1':'0');}catch{}};
 });
 for (const form of root.querySelectorAll('[data-report]')) {
   const subject = form.elements.namedItem('subject').value;
   const compose = () => {
     const results = Array.from(form.querySelectorAll('input[type=number]')).filter(i=>i.value!=='').map(i=>i.dataset.label+': '+Number(i.value));
     return [...results, 'Notes: '+form.querySelector('textarea').value.trim()].join('\n');
   };
   form.querySelector('[data-compose]').onclick=()=>{
     if(!form.reportValidity())return;
     location.href='mailto:?subject='+encodeURIComponent(subject+' • '+root.dataset.day)+'&body='+encodeURIComponent(compose());
   };
   form.querySelector('button:last-child').disabled=false;
   form.onsubmit=()=>{form.elements.namedItem('body').value=compose();};
 }
}
function staff(actor,now=new Date()){
 const r=role(actor.name||''), sales=r==='sales', d=day(now);
 const [question,answer]=cases[(new Date(d+'T12:00Z').getUTCDay()+6)%7%5];
 const report=end=>`<details><summary>${end?'End of shift • results':'Start of shift • plan'} for June</summary>
 <form method="post" action="/admin/mailbox" data-report>
 <input type="hidden" name="subject" value="Shift ${end?'results':'plan'}"><input type="hidden" name="body">
 ${end?`<small>Enter daily totals only. Leave unknowns blank. Use 0 for none.</small><div class="tiles">${fields[r].map(f=>`<label>${f}<input type="number" min="0" max="999999" data-label="${f}"></label>`).join('')}</div>`:''}
 <label>${end?'Completed work, evidence links, blockers and next steps':'Priorities, expected outputs and help needed'}<textarea required maxlength="900" rows="4"></textarea></label>
 <small>Open your email draft, address it to June and send it. Then save a copy to June’s JTees mailbox. This page cannot verify delivery. Leave customer details out.</small>
 <button type="button" class="btn btn-ghost" data-compose>Open email draft</button>
 <button class="btn" disabled>Save copy to June’s mailbox</button></form></details>`;
 return css+`<section id="shift-guide" class="card shiftbox" data-person="${Number(actor.id)}" data-day="${d}">
 ${requestForm()}
 ${r?`<h2 class="card-title">${sales?'Community engagement & customer support':'Marketing lead & graphic design'} · ${d}</h2>
 <small>Chicago time · On scheduled shifts only. Checks are personal to this browser. Urgent customer needs come first.</small>
 ${report(false)}
 ${plan(sales,d).map(([time,task])=>`<label><input type="checkbox" data-check> <b>${time}</b> ${task}</label>`).join('')}
 ${sales?`<details><summary>Before a quote • practice today’s decision</summary>
 <p>Does the customer need information, clarification, a quote or June? <a href="/admin/playbook">Look up the relevant article</a>. Include its title and your reasoning with the draft. If guidance is missing, ask June.</p>
 <p>${question}</p><details><summary>Check your answer</summary>${answer}</details>
 <p>Only draft a quote after the customer asks for pricing and you have the relevant product, quantity, sizes, decoration, artwork, deadline and fulfillment details. June approves every price, message, DM and commitment. No cold outreach or software prospecting.</p>
 <a href="/admin/training">Review sales lessons</a></details>
 <details><summary>30-day goals</summary>150–200 meaningful interactions, 8–12 qualified organic opportunities, 12–16 prepared feed posts, 20 Stories, two blog drafts for June and four weekly reports. Review decisions with June at 11 AM. Aim for 90% correct and zero unauthorized commitments.</details>`:
 `<details><summary>Marketing ownership and deadlines</summary>Lead Meta, TikTok and COS profile planning. Monday set direction. Wednesday review profile improvements. Friday compare reach, clicks and inquiries, then give Myra the next experiment. Deliver one finished video every 14 days with source, cover and captions. Aim for 12–16 graphics and two blog visuals per month. Use spare time for business improvements.</details>`}
 ${report(true)}`:''}</section><script>(${client.toString()})()</script>`;
}

function totals(reports,labels){
 return labels.map(label=>{
   const nums=reports.map(x=>x.body.split('\nNotes:')[0].split('\n').find(l=>l.startsWith(label+': ')))
    .filter(l=>l&&/^\d{1,6}$/.test(l.slice(label.length+2))).map(l=>Number(l.slice(label.length+2)));
   return nums.length?nums.reduce((a,b)=>a+b,0):'—';
 });
}
async function owner(pool,roster,now=new Date()){
 const d=day(now), people=roster.filter(s=>s.active&&!s.archived_at&&role(s.name));
 const ids=people.map(p=>p.id);
 const [help,logs,work]=await Promise.allSettled([
 pool.query(`SELECT t.id,t.created_by,m.body,t.created_at FROM mail_threads t
 JOIN LATERAL (SELECT body FROM mail_messages WHERE thread_id=t.id AND author=t.created_by ORDER BY id LIMIT 1) m ON true
 WHERE t.subject='Team help request' AND t.status='open' AND t.deleted_at IS NULL
 AND t.created_by LIKE 'staff:%' ORDER BY t.created_at`),
 pool.query(`SELECT DISTINCT ON (t.created_by,t.subject,(t.created_at AT TIME ZONE 'America/Chicago')::date)
 t.id,t.created_by,t.subject,m.body,$1::date-(t.created_at AT TIME ZONE 'America/Chicago')::date AS age
 FROM mail_threads t JOIN LATERAL (SELECT body FROM mail_messages WHERE thread_id=t.id AND author=t.created_by ORDER BY id LIMIT 1) m ON true
 WHERE t.deleted_at IS NULL AND t.created_by=ANY($2::text[]) AND t.subject IN ('Shift results','Shift plan')
 AND t.created_at >= (($1::date-59)::timestamp AT TIME ZONE 'America/Chicago')
 ORDER BY t.created_by,t.subject,(t.created_at AT TIME ZONE 'America/Chicago')::date,t.created_at DESC,t.id DESC`,[d,ids.map(id=>'staff:'+id)]),
 pool.query(`SELECT done_by,$1::date-(done_at AT TIME ZONE 'America/Chicago')::date AS age,
 due_on IS NOT NULL AS dated,(done_at AT TIME ZONE 'America/Chicago')::date<=due_on AS timely
 FROM staff_tasks WHERE done_by=ANY($2::int[]) AND done_at >= (($1::date-59)::timestamp AT TIME ZONE 'America/Chicago')`,[d,ids])
 ]);
 const link=(t,label)=>`<a href="/admin/mailbox/${Number(t.id)}">${esc(label)}</a>`;
 const requests=help.value?.rows;
 const scores=people.map(p=>{
 const labels=fields[role(p.name)], mine=(logs.value?.rows||[]).filter(x=>x.created_by==='staff:'+p.id);
 const recent=mine.filter(x=>x.subject==='Shift results').sort((a,b)=>a.age-b.age);
 const periods=[0,30].map(n=>{
   const within=x=>x.age>=n&&x.age<n+30;
   const tasks=(work.value?.rows||[]).filter(x=>x.done_by===p.id&&within(x));
   const dated=tasks.filter(x=>x.dated);
   const reports=recent.filter(within);
   const values=totals(reports,labels);
   if(role(p.name)==='sales'){
     const [all,right]=values.slice(-2);
     values.push(all>0&&right!=='—'&&right<=all?Math.round(100*right/all)+'%':'—');
   }
   return [work.value?tasks.length:'—',dated.length?Math.round(100*dated.filter(x=>x.timely).length/dated.length)+'%':'—',
   logs.value?reports.length:'—',...values];
 });
 const metrics=['Tasks closed personally','On time among dated completions','Days with results',...labels,...(role(p.name)==='sales'?['Decision accuracy']:[])];
 return `<details><summary>${esc(p.name)} · progress</summary>
 <p>Today’s mailbox copies · ${mine.filter(x=>x.age===0).map(x=>link(x,x.subject)).join(' · ')|| (logs.value?'None yet':'Unavailable')}</p>
 <table style="width:100%;text-align:left"><thead><tr><th>Measure</th><th>Last 30 days</th><th>Prior 30</th></tr></thead>
 <tbody>${metrics.map((label,i)=>`<tr><td>${label}</td><td>${periods[0][i]}</td><td>${periods[1][i]}</td></tr>`).join('')}</tbody></table>
 <small>First two measures use task records. Other results are self-reported, latest copy per Chicago day. Missing counts are excluded. A dash means no data. Confirm orders before attributing revenue.</small>
 ${recent.slice(0,5).map(t=>link(t,t.age===0?'Today':t.age+'d ago')).join(' · ')}
 ${role(p.name)==='creative'?`<p>Video check · ${(()=>{const last=recent.find(x=>Number(totals([x],['Videos delivered'])[0])>0);return last?'Last reported '+last.age+' days ago. '+(last.age>=14?'Review the next delivery now.':'Next due in '+(14-last.age)+' days.'):'Confirm first delivery date at 11 AM.'})()}</p>`:
 '<p>Review one inquiry together. Did it need information, clarification, a draft quote or escalation? <a href="/admin/training/attempts">Training attempts</a></p>'}
 </details>`;
 }).join('');
 return css+`<section class="card shiftbox" id="team-support"><h2 class="card-title">Your team needs you · ${requests?requests.length:'unavailable'}</h2>
 ${requests?requests.map(t=>`<details><summary>${esc(roster.find(p=>'staff:'+p.id===t.created_by)?.name||'Team')} · ${esc(t.body.split('\n')[0])} · ${esc(t.body.match(/^Needed by: (.*)$/m)?.[1]||'Check timing')}</summary><pre>${esc(t.body)}</pre>${link(t,'Reply or mark done in Mailbox')}</details>`).join('')||'<small>No open help requests.</small>':'<a href="/admin/mailbox">Could not load requests. Check Mailbox.</a>'}
 <details><summary>My flexible list · pick what matters today</summary>
 <p>Unblock the team • <a href="/admin/approvals">Review approvals</a> • Check paid orders and deadlines • Capture a clip or answer a question • Pick one business priority.</p>
 <p>11 AM Chicago · Confirm the priority, review one customer decision, and agree on the next handoff. Friday review results and the next video date.</p>
 <a href="#todo">My to-do list</a></details>
 <details><summary>Team progress · 30-day comparison</summary>
 ${!logs.value||!work.value?'Some performance records could not load.':''}
 ${scores||'No matching active Myra or Ely profile. Check staff names.'}</details></section>`;
}
module.exports={owner,staff,plan,totals,role};
