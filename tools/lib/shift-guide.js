'use strict';
// Mailbox threads are the single source for owner support tasks.
const progressUI=require('./team-progress');
const shifts=require('./work-shifts');
const EOD=require('./end-of-day');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day = date => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Chicago'}).format(date);
const role = name => /^myra\b/i.test(name.trim()) ? 'sales' : /^(ely|eli|ellie|eleazr)\b/i.test(name.trim()) ? 'creative' : '';
// The numbers each job reports when clocking out. One list, used by the form, the report and these totals.
const fields = EOD.FIELDS;
const cases = [
 ['Can you embroider my jacket?', 'Information first. Check the customer-supplied garment policy and fabric. Do not promise acceptance.'],
 ['How much for shirts?', 'Clarify quantity, garment, sizes, print locations, artwork, deadline and pickup or shipping. No price yet.'],
 ['Can I pick up Friday for a Saturday event?', 'Escalate timing to June before promising anything. Check the order and production status.'],
 ['Please quote the attached complete specs. All details are confirmed.', 'Check the playbook and specifications. Prepare a draft for June only.'],
 ['My order arrived with a mistake.', 'Acknowledge the issue in a draft, collect order details and escalate. Never promise a refund.']
];
function plan(sales, d,priority=null) {
 const w = (new Date(d+'T12:00Z').getUTCDay()+6)%7;
 const focus = ['Plan this week with Ely. Agree on a topic and request assets.', 'Write or revise one blog section and check product links.', 'Find a local event or vendor application. Record the next legitimate step.', 'Review repeat order opportunities and draft a personal check-in.', 'Check next week’s 21 slots including both weekend days. Report gaps, inbound leads and conversions to Ely.'][w] || 'Review the active campaign with June.';
 if (!sales) return [
 ['8 AM','Save your plan here. Check paid artwork and deadline risks.'],
 ['8:10–11',w===4?'Before 11, compare each network in COS. Bring growth, comments, inquiries, orders and one test for the team to discuss.':'Protected creative time. Check June’s Drive folder before creating. Use ElevenLabs exclusively for new creative from approved visuals. If assets are missing, request them and continue paid artwork.'],
 ['11–11:30','Team meeting. Brief Myra. On Friday lead the performance review and agree on one change.'],
 ['11:30–12:40',priority?priorityWork(false,w,priority):'Flexible block. Manage profiles, review analytics, upload assets to COS and test improvements.'],
 ['12:40–1','Upload approved ElevenLabs assets for Myra. Send June links, results and blockers.']
 ];
 return [
 ['10–10:10','Review JTees and save your plan here, with any blockers.'],
 ['10:10–10:45','Triage inquiries. Use the playbook and draft responses for review.'],
 ['10:45–11','Check Meta and TikTok. Bring one question and results to the meeting.'],
 ['11–11:30','Team meeting. Confirm today’s priorities with June and Ely.'],
 ['11:30–12','Engage with local accounts. Reply to ordinary public comments only.'],
 ['12–12:20','Check June’s Drive uploads and Ely’s assets first. Upload pictures and the approved content plan to COS. Let AI write captions. Check accuracy and permissions. Flag missing assets.'],
 ['12:20–12:40','Publish or schedule approved posts in COS. Fill three slots per day Monday–Sunday (21 total, cross-posts count once). Queue the full week in advance. Verify links and photo previews. Exclude Google Business from all videos.'],
 ['12:40–1','Follow up with Ely on uploads, content gaps and next steps.'],
 ['1–1:45',priority?priorityWork(true,w,priority):focus],
 ['1:45–2:20','Reply to public comments. Log network, post link and customer intent. Track comment → inquiry → quote → paid order. Draft private replies and prices for June.'],
 ['2:20–2:45','Practice one decision below, update COS and flag anything waiting on June.'],
 ['2:45–3','Finish your shift: list your tasks and numbers, then clock out.']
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
 for (const form of root.querySelectorAll('[data-report]')) {
   const compose = () => 'Notes: '+form.querySelector('textarea').value.trim();
   form.querySelector('button').disabled=false;




   form.onsubmit=()=>{form.elements.namedItem('body').value=compose();form.querySelector('button').disabled=true;};
 }
}
function staff(actor,now=new Date(),context={}){
 const r=role(actor.name||''), sales=r==='sales', d=day(now);
 const [question,answer]=cases[(new Date(d+'T12:00Z').getUTCDay()+6)%7%5];
 const plan1=context.sent?.has('Shift plan')?'<p>✓ Plan saved today</p>':`<details><summary>Start of shift • plan for June</summary>
 <form method="post" action="/admin/shift-reports" data-report><input type="hidden" name="day" value="${d}">
 <input type="hidden" name="subject" value="Shift plan"><input type="hidden" name="body">
 <label>Priorities, expected outputs and help needed<textarea required maxlength="900" rows="4"></textarea></label>
 <small>June can read it in Team reports. Leave customer details out.</small>

 <button class="btn" disabled>Save my plan</button></form></details>`;
 const finish='<p><b>Finish your shift</b> · '+(context.sent?.has('Shift results')?'✓ Your report is in for today. <a href="/admin/clock#finish">Change it</a>':'Your tasks, their times and your numbers go in when you clock out. <a class="btn" href="/admin/clock#finish">Finish my shift</a>')+'</p>';
 return css+`<section id="shift-guide" class="card shiftbox" data-person="${Number(actor.id)}" data-day="${d}" data-version="3" data-revision="${Number(context.priority?.revision||0)}">
 <a href="/admin/shift-reports">My shift reports</a> ${requestForm()}
 ${context.off?`<p>${esc(context.off)}</p>`:r?`<h2 class="card-title">${sales?'Community engagement & customer support':'Marketing lead & graphic design'} · ${d}</h2>
 <small>Chicago time · On scheduled shifts only. Checks sync across devices and are visible to June. Urgent customer needs come first.</small>
 ${context.priority?`<p><b>Weekly priority</b> ${esc(context.priority.goal)}</p>`:''}
 <a href="https://coscreatorstudio.com/analytics" target="_blank" rel="noopener">Open COS analytics</a>
 ${context.notice||""}
 ${plan1}
 <p role="status" data-sync-message>Loading checklist…</p>
 ${plan(sales,d,context.priority).map(([time,task])=>`<label ${time==='1–1:45'||time==='11:30–12:40'?'data-focus':''}><input type="checkbox" data-check> <span><b>${time}</b> ${esc(task)}</span></label><select aria-label="Status for ${time}" style="margin-bottom:6px"><option>Unmarked</option><option>Blocked</option><option>Not needed</option><option>Deferred</option></select>`).join('')}
 ${sales?`<details><summary>Before a quote • practice today’s decision</summary>
 <p>Does the customer need information, clarification, a quote or June? <a href="/admin/playbook">Look up the relevant article</a>. Include its title and your reasoning with the draft. If guidance is missing, ask June.</p>
 <p>${question}</p><details><summary>Check your answer</summary>${answer}</details>
 <p>Only draft a quote after the customer asks for pricing and you have the relevant product, quantity, sizes, decoration, artwork, deadline and fulfillment details. June approves every price, message, DM and commitment. No cold outreach or software prospecting.</p>
 <a href="/admin/training">Review sales lessons</a></details>
 <details><summary>30-day goals</summary>150–200 meaningful interactions, 8–12 qualified organic opportunities, 21 scheduled posts per week including weekends, 20 Stories, two blog drafts for June and four weekly reports. Review decisions with June at 11 AM. Aim for 90% correct and zero unauthorized commitments.</details>`:
 `<details><summary>Marketing ownership and deadlines</summary>Lead Meta, TikTok and COS profile planning. Monday set direction. Wednesday review profile improvements. Friday compare reach, clicks and inquiries, then give Myra the next experiment. Use ElevenLabs exclusively for new creative from approved visuals. Deliver one finished video every 14 days with source, cover and captions. Aim for 12–16 graphics and two blog visuals per month. Use spare time for business improvements.</details>`}
 ${finish}`:''}</section><script>(${client.toString()})();(${progressUI.watch.toString()})()</script>`;
}

function totals(reports,labels){
 return labels.map(label=>{
   const nums=reports.map(x=>x.body.split('\nNotes:')[0].split('\n').find(l=>l.startsWith(label+': ')))
    .filter(l=>l&&/^\d{1,6}$/.test(l.slice(label.length+2))).map(l=>Number(l.slice(label.length+2)));
   return nums.length?nums.reduce((a,b)=>a+b,0):'—';
 });
}
async function owner(pool,roster,now=new Date()){
 const d=day(now), people=roster.filter(s=>s.active&&!s.archived_at);
 const ids=people.map(p=>p.id);
 const [logs,work]=await Promise.allSettled([
 readReports(pool,d,ids),
 pool.query(`SELECT done_by,$1::date-(done_at AT TIME ZONE 'America/Chicago')::date AS age,
 due_on IS NOT NULL AS dated,(done_at AT TIME ZONE 'America/Chicago')::date<=due_on AS timely
 FROM staff_tasks WHERE done_by=ANY($2::int[]) AND done_at >= (($1::date-59)::timestamp AT TIME ZONE 'America/Chicago')`,[d,ids])
 ]);
 const link=(t,label)=>`<a href="${t.subject?'/admin/shift-reports#report-'+Number(t.id):'/admin/mailbox/'+Number(t.id)}">${esc(label)}</a>`;
 const scores=people.map(p=>{
 const kind=role(p.name), labels=fields[kind||'other'], mine=(logs.value?.rows||[]).filter(x=>x.created_by==='staff:'+p.id);
 const recent=mine.filter(x=>x.subject==='Shift results').sort((a,b)=>a.age-b.age);
 const periods=[0,30].map(n=>{
   const within=x=>x.age>=n&&x.age<n+30;
   const tasks=(work.value?.rows||[]).filter(x=>x.done_by===p.id&&within(x));
   const dated=tasks.filter(x=>x.dated);
   const reports=recent.filter(within);
   const values=totals(reports,labels);
   return [work.value?tasks.length:'—',dated.length?Math.round(100*dated.filter(x=>x.timely).length/dated.length)+'%':'—',
   logs.value?reports.length:'—',...values];
 });
 const metrics=['Tasks closed personally','On time among dated completions','Days with results',...labels];
 return `<details open><summary>${esc(p.name)} · progress</summary>
 ${kind?`<p data-live-person="${Number(p.id)}">Loading today’s checklist…</p>${progressUI.bars(kind,recent,now,totals)}`:''}
 <p>Today’s reports · ${mine.filter(x=>x.age===0).map(x=>link(x,x.subject)).join(' · ')|| (logs.value?'None yet':'Unavailable')}</p>
 <p>Last 7 days · ${!logs.value?'Unavailable':recent.filter(x=>x.age<7).length} result reports. ${!logs.value?'—':recent.filter(x=>x.age<7&&/\nBlocked \|/.test(x.body)).length} with blockers.</p>
 <table style="width:100%;text-align:left"><thead><tr><th>Measure</th><th>Last 30 days</th><th>Prior 30</th></tr></thead>
 <tbody>${metrics.map((label,i)=>`<tr><td>${label}</td><td>${periods[0][i]}</td><td>${periods[1][i]}</td></tr>`).join('')}</tbody></table>
 <small>First two measures use task records. Other results are self-reported, latest entry per Chicago day. Missing counts are excluded. A dash means no data. Confirm orders before attributing revenue.</small>
 ${recent.slice(0,5).map(t=>link(t,t.age===0?'Today':t.age+'d ago')).join(' · ')}
 ${kind==='creative'?`<p>Video check · ${(()=>{const last=recent.find(x=>Number(totals([x],['Videos delivered'])[0])>0);return last?'Last reported '+last.age+' days ago. '+(last.age>=14?'Review the next delivery now.':'Next due in '+(14-last.age)+' days.'):'Confirm first delivery date at 11 AM.'})()}</p>`:kind==='sales'?
 '<p>Review one inquiry together. Did it need information, clarification, a draft quote or escalation? <a href="/admin/training/attempts">Training attempts</a></p>':''}
 </details>`;
 }).join('');
 /* A help request is waiting on June, so it is on Approvals, not here. */
 const routine=css+`<details class="card shiftbox" id="my-day-list"><summary>How to run your day</summary>
 <p>Upload approved photos and videos to the shared Google Drive folder before the team starts • Unblock the team • <a href="/admin/approvals">Review approvals</a> • Check paid orders and deadlines • Capture a clip or answer a question • Pick one business priority.</p>
 <p>11–11:30 AM Chicago · Extend if needed. Confirm the priority, review one customer decision, and agree on the next handoff. Friday review results and the next video date.</p>
 <a href="/admin/tasks">My to-do list</a></details>`;
 const progress=css+`<section class="card shiftbox" id="staff-progress"><h2 class="card-title">Team progress <span class="muted">last 30 days, against the 30 before</span></h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:0 24px">
 ${!logs.value||!work.value?'Some performance records could not load.':''}
 ${scores||'Nobody is active on Staff.'}</div></section><script>(${progressUI.watch.toString()})()</script>`;
 return {progress,routine};
}
async function hours(pool,roster,week,today,clock){
 const people=roster.filter(p=>p.active&&!p.archived_at);
 if(!people.length)return '<a href="/admin/timeclock">Check staff hours</a>';
 const {rows}=await pool.query(`SELECT staff_id, started_at, ended_at FROM staff_shifts
 WHERE staff_id=ANY($1::int[]) AND started_at >= ($2::date::timestamp AT TIME ZONE 'America/Chicago')
 AND started_at < (($2::date+7)::timestamp AT TIME ZONE 'America/Chicago')`,[people.map(p=>p.id),week]);
 const fmt=mins=>Math.floor(mins/60)+'h '+String(mins%60).padStart(2,'0')+'m';
 return `<section class="card" id="staff-hours"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><b>Staff hours</b>
 <a href="/admin/work-schedule">Schedule</a><a href="/admin/timeclock">Review week</a><a href="/admin/team">Team</a><a href="/admin/commission">Pay</a></div>
 <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:8px">${people.map(p=>{
   const shifts=rows.filter(s=>Number(s.staff_id)===Number(p.id));
   const sum=list=>fmt(list.reduce((n,s)=>n+clock.shiftMinutes(s),0));
   return `<div style="flex:1 1 220px"><a href="/admin/timeclock?staff=${Number(p.id)}"><b>${esc(p.name)}</b></a> · ${shifts.some(s=>!s.ended_at)?'Clocked in':'Off clock'}<br>
   Today <b>${sum(shifts.filter(s=>clock.dayOf(new Date(s.started_at))===today))}</b> · Week <b>${sum(shifts)}</b></div>`;
 }).join('')}</div>
 <details><summary>Weekly closeout and 11 AM follow-up</summary>Review the clock and any missing shifts with each person. Compare the weekly TimeProof total, resolve differences and approve the week once. Approval writes hours to pay. Check Team for existing manual hours before replacing any. At 11–11:30 AM review support requests, one inquiry and the next creative handoff.</details></section>`;
}
async function daily(pool,actor,rows,tasks,now=new Date()){
 const r=role(actor.name||''),d=day(now),zone='America/Chicago';
 if(!r)return staff(actor,now);
 if(!rows)return staff(actor,now,{off:'Schedule unavailable. Check with June.'});
 const scheduled=rows.length?shifts.weekOccurrences(rows,shifts.mondayOf(now,zone),zone).some(o=>day(o.start)===d):shifts.weekdayOfDate(d)<=5;
 if(!scheduled)return staff(actor,now,{off:'No shift on the Chicago schedule today. No routine or report is due.'});
 const history=await readReports(pool,d,[actor.id]);
 const sent=new Set(history.rows.filter(x=>x.age===0).map(x=>x.subject));
 const active=tasks.filter(x=>Number(x.assigned_to)===Number(actor.id)&&x.due_on).sort((a,b)=>new Date(a.due_on)-new Date(b.due_on)).slice(0,3);
 const results=history.rows.filter(x=>x.subject==='Shift results').sort((a,b)=>a.age-b.age);
 let reminder='';
 if(r==='creative'){
   const last=results.find(x=>Number(totals([x],['Videos delivered'])[0])>0);
   reminder=last?(last.age>=14?'Video due. Confirm footage or flag a blocker.':'Next video due '+shifts.addDays(d,14-last.age)):'Confirm the next video date with June. Report delivery to start the 14-day cycle.';
 }else{
   reminder='Follow the active blog project dates.';
 }
 const notice='<p>'+reminder+'</p>'+(active.length?'<b>Next assigned deadlines</b>'+active.map(t=>'<div>'+esc(new Date(t.due_on).toISOString().slice(0,10))+' · '+esc(t.title)+'</div>').join(''):'')+
 (shifts.weekdayOfDate(d)===5?'<p>Friday check-in • Include one result and one improvement for next week.</p>':'');
 const priority=await getPriority(pool,now).catch(()=>null);
 const stats=await progressUI.personal(pool,actor.id,d).catch(()=>'<p>Task counts unavailable.</p>');
 return staff(actor,now,{sent,notice:stats+progressUI.bars(r,results,now,totals)+notice,priority});
}
function readReports(pool,d,ids){
 return pool.query(`SELECT DISTINCT ON (staff_id,action,subject_id)
 id,staff_id,'staff:'||staff_id AS created_by,action AS subject,detail->>'body' AS body,
 subject_id AS day,$1::date-subject_id::date AS age,created_at
 FROM staff_activity WHERE subject_type='shift_report' AND action IN ('Shift plan','Shift results')
 AND staff_id=ANY($2::int[]) AND created_at >= (($1::date-59)::timestamp AT TIME ZONE 'America/Chicago')
 ORDER BY staff_id,action,subject_id,created_at DESC,id DESC`,[d,ids]);
}
async function saveReport(pool,actor,input,now=new Date()){
 if(actor?.kind!=='staff'||!role(actor.name||'')||!Number.isInteger(actor.id))throw Error('staff');
 const d=day(now),subject=input.subject,body=String(input.body||'').trim();
 if(d!==input.day||!['Shift plan','Shift results'].includes(subject)||!body||body.length>6000)throw Error('invalid');
 const db=await pool.connect();
 try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['shift-report:'+actor.id+':'+subject+':'+d]);
   const saved=await db.query(`INSERT INTO staff_activity(staff_id,action,subject_type,subject_id,detail)
   SELECT $1::int,$2::text,'shift_report',$3::text,$4::jsonb
   WHERE NOT EXISTS (SELECT 1 FROM staff_activity WHERE staff_id=$1 AND subject_type='shift_report' AND action=$2 AND subject_id=$3)
   RETURNING id`,[actor.id,subject,d,JSON.stringify({body})]);
   await db.query('COMMIT');
   return saved.rowCount?{subject,body}:null;
 }catch(err){await db.query('ROLLBACK').catch(()=>{});throw err;}finally{db.release();}
}
async function history(pool,actor,people,now=new Date()){
 const own=actor.kind==='owner';
 const allowed=own?people:[actor];
 const data=await readReports(pool,day(now),allowed.map(p=>p.id));
 const rows=data.rows.filter(x=>allowed.some(p=>p.id===x.staff_id));
 const dates=[...new Set(rows.map(x=>x.day))].sort().reverse();
 return css+'<section class="shiftbox"><p><a href="'+(own?'/admin/dashboard':'/admin/my-day')+'">'+(own?'Dashboard':'Back to My Day to submit')+'</a> · Last 60 Chicago days</p>'+
 (dates.map((date,i)=>'<section class="card"><h2>'+esc(date)+'</h2><div class="tiles">'+allowed.map(person=>{
   const entries=rows.filter(x=>x.staff_id===person.id&&x.day===date);
   return '<div><b>'+esc(person.name)+'</b>'+['Shift plan','Shift results'].map(subject=>{
     const t=entries.find(x=>x.subject===subject);
     if(!t)return '<p>'+subject+' · No entry</p>';
     return '<details id="report-'+Number(t.id)+'" '+(i===0?'open':'')+'><summary>'+subject+'</summary><pre>'+esc(t.body)+'</pre></details>';
   }).join('')+'</div>';
 }).join('')+'</div></section>').join('')||'<p>No shift reports yet.</p>')+
 '</section><script>const reportTarget=document.getElementById(location.hash.slice(1));if(reportTarget?.matches("details[id^=report-]"))reportTarget.open=true;</script>';
}
function priorityWork(sales,w,p){
 const steps=sales?['Plan approved posts and request assets from Ely','Upload the content plan to COS and review AI-generated posts','Engage with relevant local accounts and log useful conversations','Review comments and prepare warm follow-ups','Summarize posts, inquiries and the next opportunity']:['Set the creative direction and brief Myra','Produce graphics for the approved posts','Review account trends in COS and adjust creative','Finish assets or video and hand off to Myra','Compare results with last week and recommend one test'];
 return (steps[w]||'Review progress with June')+' — '+p.goal+(p[sales?'myra':'ely']?' · '+p[sales?'myra':'ely']:'');
}
const weekKey=(now,next=false)=>shifts.addDays(shifts.mondayOf(now,'America/Chicago'),next?7:0);
async function getPriority(pool,now,next=false){
 const x=await pool.query("SELECT value FROM shop_settings WHERE key=$1",['team-priority:'+weekKey(now,next)]);
 const p=x.rows[0]?.value;
 return p?.goal?p:null;
}
// Each explicit deliverable is one real task. Keep start, evidence and completion history.
async function setPriority(pool,input,now=new Date()){
 const week=input.week;
 if(![weekKey(now),weekKey(now,true)].includes(week))throw Error('week');
 const key='team-priority:'+week;
 const clear=input.clear==='1';
 const p={revision:now.getTime()};
 for(const k of ['goal','myra','ely'])p[k]=clear?'':String(input[k]||'').replace(/\s+/g,' ').trim().slice(0,180);
 if(!clear&&!p.goal)throw Error('goal');
 const db=await pool.connect();
 try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[key]);
   const roster=(await db.query('SELECT id,name FROM staff WHERE active AND archived_at IS NULL FOR SHARE')).rows;
   for(const [field,kind] of [['myra','sales'],['ely','creative']]){
     const ref=key+':'+field;
     if(!p[field]){
       // Withdraw untouched tasks without deleting related records or crediting a completion.
       await db.query(`UPDATE staff_tasks SET done_at=now(),done_note='Weekly priority withdrawn'
         WHERE auto_ref=$1 AND done_at IS NULL AND started_at IS NULL AND files='[]'::jsonb`,[ref]);
       continue;
     }
     const matches=roster.filter(person=>role(person.name||'')===kind);
     if(matches.length!==1)throw Error('ambiguous assignment');
     const values=[ref,matches[0].id,p[field],p.goal,week,shifts.addDays(week,4)];
     await db.query(`INSERT INTO staff_tasks(auto_ref,assigned_to,title,goal,starts_on,due_on)
       VALUES ($1,$2,$3,$4,$5::date,$6::date)
       ON CONFLICT(auto_ref) DO UPDATE SET title=excluded.title,goal=excluded.goal,
         assigned_to=excluded.assigned_to,done_at=NULL,done_note=NULL
       WHERE staff_tasks.started_at IS NULL AND staff_tasks.files='[]'::jsonb
       AND (staff_tasks.done_at IS NULL OR (staff_tasks.done_by IS NULL AND staff_tasks.done_note='Weekly priority withdrawn'))`,values);
   }
   if(clear)await db.query('DELETE FROM shop_settings WHERE key=$1',[key]);
   else await db.query("INSERT INTO shop_settings(key,value) VALUES ($1,$2::jsonb) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()",[key,JSON.stringify(p)]);
   await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}
async function priorityCard(pool,now=new Date()){
 const forms=await Promise.all([false,true].map(async next=>{
 const p=await getPriority(pool,now,next),week=weekKey(now,next);
 return `<details><summary>${next?'Next week':'This week'} · ${week} · ${esc(p?.goal||'Regular routine')}</summary>
 <form method="post" action="/admin/weekly-priority"><input type="hidden" name="week" value="${week}">
 ${[['goal','Team priority'],['myra','Myra’s deliverable (optional)'],['ely','Ely’s deliverable (optional)']].map(([k,label])=>`<label>${label}<input name="${k}" maxlength="180" ${k==='goal'?'required':''} value="${esc(p?.[k])}"></label>`).join('')}
 <button class="btn">Save priority</button> ${p?'<button class="btn btn-ghost" name="clear" value="1" formnovalidate>Use regular routine</button>':''}</form></details>`;
 }));
 return `<section id="weekly-priority" class="card shiftbox"><h2 class="card-title">Weekly priority</h2><p><b>June first</b> · Friday at 6 PM Chicago time, upload next week’s approved photos and clips to Google Drive. Confirm access for Ely and Myra before they prepare and schedule content.</p>${forms.join('')}<small>Monday–Sunday Chicago. Each filled deliverable creates one task due Friday. Edits and clearing affect untouched tasks only. Review started or finished work separately. Refresh My Day after changes. Customer work keeps priority.</small> <a href="https://coscreatorstudio.com/analytics" target="_blank" rel="noopener">Open COS analytics</a></section>`;
}
module.exports={getPriority,setPriority,priorityCard,history,saveReport,daily,owner,staff,plan,totals,role,hours};
