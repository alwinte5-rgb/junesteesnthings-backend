'use strict';
// Mailbox threads are the single source for owner support tasks.
const progressUI=require('./team-progress');
const shifts=require('./work-shifts');
const salesDay=require('./sales-day');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day = date => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Chicago'}).format(date);
const role = name => /^myra\b/i.test(name.trim()) ? 'sales' : /^(ely|eli|ellie|eleazr)\b/i.test(name.trim()) ? 'creative' : '';
const fields = {
  sales: salesDay.FIELDS,
  creative: ['Graphics uploaded','Videos delivered','Profiles improved','Experiments run','Website clicks','Organic inquiries attributed','Profile visits','Blog visuals','Daily reach (sum)']
};
const cases = [
 ['Can you embroider my jacket?', 'Information first. Check the customer-supplied garment policy and fabric. Do not promise acceptance.'],
 ['How much for shirts?', 'Clarify quantity, garment, sizes, print locations, artwork, deadline and pickup or shipping. No price yet.'],
 ['Can I pick up Friday for a Saturday event?', 'Escalate timing to June before promising anything. Check the order and production status.'],
 ['Please quote the attached complete specs. All details are confirmed.', 'Check the playbook and specifications. Prepare a draft for June only.'],
 ['My order arrived with a mistake.', 'Acknowledge the issue in a draft, collect order details and escalate. Never promise a refund.']
];
function plan(sales, d,priority=null) {
 const w = (new Date(d+'T12:00Z').getUTCDay()+6)%7;
 if (sales) return salesDay.blocks(d,{priority}).map(b=>[b.key,[b.title,...b.steps].join(' ')]);
 return [
 ['8 AM','Email June your plan. Check paid artwork and deadline risks.'],
 ['8:10–11',w===4?'Before 11, compare each network in COS. Bring growth, comments, inquiries, orders and one test for the team to discuss.':'Protected creative time. Check June’s Drive folder before creating. Use ElevenLabs exclusively for new creative from approved visuals. If assets are missing, request them and continue paid artwork.'],
 ['11–11:30','Team meeting. Brief Myra. On Friday lead the performance review and agree on one change.'],
 ['11:30–12:40',priority?priorityWork(w,priority):'Flexible block. Manage profiles, review analytics, upload assets to COS and test improvements.'],
 ['12:40–1','Upload approved ElevenLabs assets for Myra. Send June links, results and blockers.']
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
   const subject = form.elements.namedItem('subject').value;
   const compose = () => {
     const results = Array.from(form.querySelectorAll('input[type=number]')).filter(i=>i.value!=='').map(i=>i.dataset.label+': '+Number(i.value));
     const checks=Array.from(root.querySelectorAll('[data-check]'),c=>c.closest('label'));
     const activity=checks.map(label=>label.querySelector('input').checked?'Done':label.nextElementSibling.value);
     const checklist=checks.map((label,i)=>activity[i]+' | '+label.querySelector('span').textContent.trim());
     const summary=['Done','Blocked','Not needed','Deferred','Unmarked'].map(s=>s+' '+activity.filter(a=>a===s).length).join(', ');
     return [...results, 'Notes: '+form.querySelector('textarea').value.trim(), ...(subject==='Shift results'?['Daily checklist · '+summary,...checklist]:[])].join('\n');
   };
   form.querySelector('button').disabled=false;




   form.onsubmit=()=>{form.elements.namedItem('body').value=compose();form.querySelector('button').disabled=true;};
 }
}
function salesExtra(d,goals=''){
 const [question,answer]=cases[(new Date(d+'T12:00Z').getUTCDay()+6)%7%5];
 return `<details><summary><b>Before you make a quote</b></summary>
 <p>Make a quote only after the customer asks for a price and you know the product, how many, sizes, print places, artwork, the date they need it, and pickup or shipping. June checks every quote and price before the customer sees it.</p>
 <p><b>Practice:</b> ${question}</p><details><summary>See the answer</summary>${answer}</details>
 <p><a href="/admin/playbook">Open the Playbook</a> · <a href="/admin/training">Review sales lessons</a></p></details>
 ${goals?`<details><summary><b>My goals</b></summary>${goals}</details>`:''}`;
}
function staff(actor,now=new Date(),context={}){
 const r=role(actor.name||''), d=day(now);
 if(r==='sales')return salesDay.page(actor,now,{sent:context.sent,work:context.work,
  live:{...context.live,priority:context.priority},extra:salesExtra(d,context.goals)});
 const report=end=>context.sent?.has(end?'Shift results':'Shift plan')?'<p>✓ '+(end?'Results':'Plan')+' saved today</p>':`<details><summary>${end?'End of shift • results':'Start of shift • plan'} for June</summary>
 <form method="post" action="/admin/shift-reports" data-report><input type="hidden" name="day" value="${d}">
 <input type="hidden" name="subject" value="Shift ${end?'results':'plan'}"><input type="hidden" name="body">
 ${end?`<small>Include post links and platform-specific inquiries in notes. Count new scheduled slots once. Enter daily totals only. Leave unknowns blank. Use 0 for none.</small><div class="tiles">${fields[r].map(f=>`<label>${f}<input type="number" min="0" max="999999" data-label="${f}"></label>`).join('')}</div>`:''}
 <label>${end?'Results, evidence links, blockers, help needed and spare capacity or work left over':'Priorities, expected outputs and help needed'}<textarea required maxlength="900" rows="4"></textarea></label>
 <small>One submission saves your shift report and emails June. Checked work is included in results. Leave customer details out.</small>

 <button class="btn" disabled>Submit to June</button></form></details>`;
 return css+`<section id="shift-guide" class="card shiftbox" data-person="${Number(actor.id)}" data-day="${d}" data-version="3" data-revision="${Number(context.priority?.revision||0)}">
 <a href="/admin/shift-reports">My shift reports</a> ${requestForm()}
 ${context.off?`<p>${esc(context.off)}</p>`:r?`<h2 class="card-title">Marketing lead & graphic design · ${d}</h2>
 <small>Chicago time · On scheduled shifts only. Checks sync across devices and are visible to June. Urgent customer needs come first.</small>
 ${context.priority?`<p><b>Weekly priority</b> ${esc(context.priority.goal)}</p>`:''}
 <a href="https://coscreatorstudio.com/analytics" target="_blank" rel="noopener">Open COS analytics</a>
 ${context.notice||""}
 ${report(false)}
 <p role="status" data-sync-message>Loading checklist…</p>
 ${plan(false,d,context.priority).map(([time,task])=>`<label ${time==='11:30–12:40'?'data-focus':''}><input type="checkbox" data-check> <span><b>${time}</b> ${esc(task)}</span></label><select aria-label="Status for ${time}" style="margin-bottom:6px"><option>Unmarked</option><option>Blocked</option><option>Not needed</option><option>Deferred</option></select>`).join('')}
 <details><summary>Marketing ownership and deadlines</summary>Lead Meta, TikTok and COS profile planning. Monday set direction. Wednesday review profile improvements. Friday compare reach, clicks and inquiries, then give Myra the next experiment. Use ElevenLabs exclusively for new creative from approved visuals. Deliver one finished video every 14 days with source, cover and captions. Aim for 12–16 graphics and two blog visuals per month. Use spare time for business improvements.</details>
 ${report(true)}`:''}</section><script>(${client.toString()})();(${progressUI.watch.toString()})()</script>`;
}

function totals(reports,labels){
 return labels.map(label=>{
   // A browser posts a form's line breaks as \r\n: without this every number typed read as none.
   const nums=reports.map(x=>x.body.replace(/\r\n/g,'\n').split('\nNotes:')[0].split('\n').find(l=>l.startsWith(label+': ')))
    .filter(l=>l&&/^\d{1,6}$/.test(l.slice(label.length+2))).map(l=>Number(l.slice(label.length+2)));
   return nums.length?nums.reduce((a,b)=>a+b,0):'—';
 });
}
async function owner(pool,roster,now=new Date(),split=false){
 const d=day(now), people=roster.filter(s=>s.active&&!s.archived_at&&role(s.name));
 const ids=people.map(p=>p.id);
 const [help,logs,work]=await Promise.allSettled([
 pool.query(`SELECT t.id,t.created_by,(SELECT max(id) FROM mail_messages WHERE thread_id=t.id) AS latest,m.body,t.created_at,t.last_message_at FROM mail_threads t
 JOIN LATERAL (SELECT body FROM mail_messages WHERE thread_id=t.id AND author=t.created_by ORDER BY id LIMIT 1) m ON true
 WHERE t.subject='Team help request' AND t.status='open' AND t.deleted_at IS NULL
 AND t.created_by LIKE 'staff:%' ORDER BY t.created_at`),
 readReports(pool,d,ids),
 pool.query(`SELECT done_by,$1::date-(done_at AT TIME ZONE 'America/Chicago')::date AS age,
 due_on IS NOT NULL AS dated,(done_at AT TIME ZONE 'America/Chicago')::date<=due_on AS timely
 FROM staff_tasks WHERE done_by=ANY($2::int[]) AND done_at >= (($1::date-59)::timestamp AT TIME ZONE 'America/Chicago')`,[d,ids])
 ]);
 const link=(t,label)=>`<a href="${t.subject?'/admin/shift-reports#report-'+Number(t.id):'/admin/mailbox/'+Number(t.id)}">${esc(label)}</a>`;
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
   return [work.value?tasks.length:'—',dated.length?Math.round(100*dated.filter(x=>x.timely).length/dated.length)+'%':'—',
   logs.value?reports.length:'—',...values];
 });
 const metrics=['Tasks closed personally','On time among dated completions','Days with results',...labels];
 return `<details open><summary>${esc(p.name)} · progress</summary>
 <p data-live-person="${Number(p.id)}">Loading today’s checklist…</p>
 ${progressUI.bars(role(p.name),recent,now,totals)}
 <p>Today’s reports · ${mine.filter(x=>x.age===0).map(x=>link(x,x.subject)).join(' · ')|| (logs.value?'None yet':'Unavailable')}</p>
 <p>Last 7 days · ${!logs.value?'Unavailable':recent.filter(x=>x.age<7).length} result reports. ${!logs.value?'—':recent.filter(x=>x.age<7&&/\nBlocked \|/.test(x.body)).length} with blockers.</p>
 <table style="width:100%;text-align:left"><thead><tr><th>Measure</th><th>Last 30 days</th><th>Prior 30</th></tr></thead>
 <tbody>${metrics.map((label,i)=>`<tr><td>${label}</td><td>${periods[0][i]}</td><td>${periods[1][i]}</td></tr>`).join('')}</tbody></table>
 <small>First two measures use task records. Other results are self-reported, latest entry per Chicago day. Missing counts are excluded. A dash means no data. Confirm orders before attributing revenue.</small>
 ${recent.slice(0,5).map(t=>link(t,t.age===0?'Today':t.age+'d ago')).join(' · ')}
 ${role(p.name)==='creative'?`<p>Video check · ${(()=>{const last=recent.find(x=>Number(totals([x],['Videos delivered'])[0])>0);return last?'Last reported '+last.age+' days ago. '+(last.age>=14?'Review the next delivery now.':'Next due in '+(14-last.age)+' days.'):'Confirm first delivery date at 11 AM.'})()}</p>`:
 '<p>Review one inquiry together. Did it need information, clarification, a draft quote or escalation? <a href="/admin/training/attempts">Training attempts</a></p>'}
 </details>`;
 }).join('');
 const requestsHtml=css+`<section class="card shiftbox" id="team-support"><h2 class="card-title">Your team needs you · ${requests?requests.length:'unavailable'}</h2>
 ${requests?requests.map(t=>`<div data-help="help:${Number(t.id)}:${Number(new Date(t.last_message_at))}"><details><summary>${esc(roster.find(p=>'staff:'+p.id===t.created_by)?.name||'Team')} · ${esc(t.body.split('\n')[0])} · ${esc(t.body.match(/^Needed by: (.*)$/m)?.[1]||'Check timing')}</summary><pre>${esc(t.body)}</pre>${link(t,'Read and reply')}</details>
 <form method="post" action="/admin/mailbox/${Number(t.id)}/status"><input type="hidden" name="last" value="${esc(t.latest)}"><input type="hidden" name="status" value="done"><button class="btn btn-ghost">Mark done</button></form></div>`).join('')||'<small>No open help requests.</small>':'<a href="/admin/mailbox">Could not load requests. Check Mailbox.</a>'}
 <details><summary>My flexible list · pick what matters today</summary>
 <p>Upload approved photos and videos to the shared Google Drive folder before the team starts • Unblock the team • <a href="/admin/approvals">Review approvals</a> • Check paid orders and deadlines • Capture a clip or answer a question • Pick one business priority.</p>
 <p>11–11:30 AM Chicago · Extend if needed. Confirm the priority, review one customer decision, and agree on the next handoff. Friday review results and the next video date.</p>
 <a href="#todo">My to-do list</a></details>
 </section>`;
 const progress=css+`<section class="card shiftbox" id="staff-progress"><h2 class="card-title">Team progress · 30-day comparison <a href="/admin/shift-reports">All shift reports</a></h2><div class="tiles">
 ${!logs.value||!work.value?'Some performance records could not load.':''}
 ${scores||'No matching active Myra or Ely profile. Check staff names.'}</div></section><script>(${progressUI.watch.toString()})()</script>`;
 return split?{progress,requests:requestsHtml}:progress+requestsHtml;
}
async function hours(pool,roster,week,today,clock){
 const people=roster.filter(p=>p.active&&!p.archived_at&&role(p.name));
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
function dashboardCleanup(){
 const bar=document.getElementById('dashboard-clean');
 if(!bar)return;
 const [all,clear,restore]=bar.querySelectorAll('button');
 const status=bar.querySelector('small');
 const key='jtees.owner.removed.v1';
 const read=k=>{try{const a=JSON.parse(localStorage.getItem(k)||'[]');return new Set(Array.isArray(a)?a:[]);}catch{return new Set();}};
 let removed=read(key);
 const hash=s=>{let n=2166136261;for(const c of s)n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0).toString(36);};
 const groups=['#needs .row-i','#todo [data-clear-key]','#pin-notes [data-clear-key]','#team-support [data-help]','#recent-activity .row-i'];
 const items=[];
 for(const row of document.querySelectorAll(groups.join(','))){
   if(row.parentElement.closest('.row-i'))continue;
   const title=(row.querySelector('b,summary')||row).textContent.trim().slice(0,85);
   const id=row.dataset.clearKey||row.dataset.help||'item:'+hash([row.closest('[id]')?.id,row.getAttribute('href'),row.querySelector('form')?.action,row.textContent.trim()].join('|'));
   const box=document.createElement('input');
   box.type='checkbox';box.setAttribute('aria-label','Select '+title);
   box.style.cssText='width:20px;height:20px;flex:none;cursor:pointer;margin:10px 8px 10px 0';
   const wrap=document.createElement('div');
   wrap.style.cssText='display:flex;align-items:flex-start;min-width:0';
   row.before(wrap);wrap.append(box,row);row.style.flex='1 1 0';row.style.minWidth='0';
   items.push({box,wrap,id,row});box.onchange=render;
   const remove=document.createElement('button');
   remove.type='button';remove.textContent='×';remove.title='Remove from this dashboard';
   remove.setAttribute('aria-label','Remove from this dashboard '+title);
   remove.style.cssText='cursor:pointer;flex:none;margin:4px 0;padding:4px 10px;background:transparent;border:0;color:inherit;font-size:21px';
   remove.onclick=()=>save(new Set([...removed,id]));
   wrap.append(remove);
 }
 if(!items.length)return;
 bar.hidden=false;
 function render(){
   let count=0,selected=0;
   for(const x of items){
     const hide=removed.has(x.id);
     x.wrap.style.display=hide?'none':'flex';
     if(hide){x.box.checked=false;count++;}
     if(x.box.checked)selected++;
   }
   for(const [selector,label] of [['#todo .card-title .muted',''],['#pin-notes .pin-title','Job messages for you'],['#team-support .card-title','Your team needs you']]){
     const node=document.querySelector(selector);
     if(!node)continue;
     const rows=items.filter(x=>x.row.closest(selector.split(' ')[0]));
     if(rows.length)node.textContent=(label?label+' · ':'')+rows.filter(x=>!removed.has(x.id)).length;
   }
   bar.style.cssText=selected?'position:sticky;top:64px;z-index:5;background:var(--card,#fff)':'';
   clear.textContent='Remove selected ('+selected+')';clear.disabled=!selected;
   restore.textContent='Restore hidden ('+count+')';restore.disabled=!count;
   status.textContent='This browser only. Removing items leaves records, approvals and assignments unchanged. Alert totals include hidden items.';
 }
 function save(next){
   try{localStorage.setItem(key,JSON.stringify(Array.from(next).slice(-3000)));}catch{status.textContent='Browser storage unavailable. No changes saved.';return;}
   removed=next;render();
 }
 all.onclick=()=>{
   const visible=items.filter(x=>x.wrap.getClientRects().length);
   const check=visible.some(x=>!x.box.checked);
   visible.forEach(x=>{x.box.checked=check;});render();
 };
 clear.onclick=()=>save(new Set([...removed,...items.filter(x=>x.box.checked).map(x=>x.id)]));
 restore.onclick=()=>save(new Set());
 render();
}
async function deliver(send,to,name,subject,body){
 if(!to||!['Shift plan','Shift results'].includes(subject))throw Error('Report unavailable');
 return send({to,subject:'JTees | '+subject+' | '+String(name).replace(/[\r\n]/g,' '),html:'<p>'+esc(name)+'</p><div style="white-space:pre-wrap">'+esc(body)+'</div>',promo:false,urgent:true});
}
async function daily(pool,actor,rows,tasks,now=new Date(),live={}){
 const r=role(actor.name||''),d=day(now);
 if(!r)return staff(actor,now);
 /* A week with no hours entered hid the whole day (owner, 2026-12-28), and so
    did a schedule that could not be read: neither is a day off. */
 const clocked=await pool.query(`SELECT started_at FROM staff_shifts WHERE staff_id=$1
  AND started_at >= ($2::date::timestamp AT TIME ZONE 'America/Chicago') ORDER BY started_at LIMIT 1`,[actor.id,d]).catch(()=>({rows:[]}));
 const work=salesDay.workday(rows,clocked.rows[0]?.started_at,now);
 if(!work.on)return staff(actor,now,{work,off:'No shift on the Chicago schedule today. If you are working, clock in and open My Day again.'});
 const history=await readReports(pool,d,[actor.id]);
 const sent=new Set(history.rows.filter(x=>x.age===0).map(x=>x.subject));
 const active=tasks.filter(x=>Number(x.assigned_to)===Number(actor.id)&&x.due_on).sort((a,b)=>new Date(a.due_on)-new Date(b.due_on)).slice(0,3);
 const results=history.rows.filter(x=>x.subject==='Shift results').sort((a,b)=>a.age-b.age);
 const priority=await getPriority(pool,now).catch(()=>null);
 const stats=await progressUI.personal(pool,actor.id,d).catch(()=>'<p>Task counts unavailable.</p>');
 const goals=stats+progressUI.bars(r,results,now,totals);
 if(r==='sales')return staff(actor,now,{sent,work,priority,goals,live:{...live,task:salesDay.nextTask(tasks,actor.id,d)}});
 const last=results.find(x=>Number(totals([x],['Videos delivered'])[0])>0);
 const reminder=last?(last.age>=14?'Video due. Confirm footage or flag a blocker.':'Next video due '+shifts.addDays(d,14-last.age)):'Confirm the next video date with June. Report delivery to start the 14-day cycle.';
 const notice=(work.why==='no-hours'?'<p>June has not entered your hours for this week yet. The routine below is still yours to follow.</p>':'')+'<p>'+reminder+'</p>'+(active.length?'<b>Next assigned deadlines</b>'+active.map(t=>'<div>'+esc(new Date(t.due_on).toISOString().slice(0,10))+' · '+esc(t.title)+'</div>').join(''):'')+
 (shifts.weekdayOfDate(d)===5?'<p>Friday check-in • Include one result and one improvement for next week.</p>':'');
 return staff(actor,now,{sent,notice:goals+notice,priority});
}
function readReports(pool,d,ids){
 return pool.query(`SELECT DISTINCT ON (staff_id,action,subject_id)
 id,staff_id,'staff:'||staff_id AS created_by,action AS subject,detail->>'body' AS body,
 subject_id AS day,$1::date-subject_id::date AS age,created_at
 FROM staff_activity WHERE subject_type='shift_report' AND action IN ('Shift plan','Shift results')
 AND staff_id=ANY($2::int[]) AND created_at >= (($1::date-59)::timestamp AT TIME ZONE 'America/Chicago')
 ORDER BY staff_id,action,subject_id,created_at DESC,id DESC`,[d,ids]);
}
/* The day block by block, as it was marked: kept even when the end-of-day
   report was never sent. */
async function dayRecords(pool,d,ids){
 const {rows}=await pool.query(`SELECT DISTINCT ON (staff_id,subject_id) staff_id,left(subject_id,10) AS day,action AS status,
 detail->>'block' AS block,detail->>'note' AS note FROM staff_activity
 WHERE subject_type='day_check' AND detail->>'block' IS NOT NULL AND staff_id=ANY($2::int[])
 AND created_at >= (($1::date-59)::timestamp AT TIME ZONE 'America/Chicago') ORDER BY staff_id,subject_id,id DESC`,[d,ids]);
 return rows.filter(x=>Object.hasOwn(salesDay.NAMES,x.block||''));
}
function dayRecordHtml(list,open){
 if(!list.length)return '';
 const words={Done:'done','Not needed':'nothing to do',Blocked:'asked June a question',Deferred:'later',Unmarked:'not marked'};
 const by=new Map(list.map(x=>[x.block,x]));
 return '<details '+(open?'open':'')+'><summary>The day, block by block</summary><ul style="padding-left:20px">'+salesDay.KEYS.filter(k=>by.has(k)).map(k=>{
   const x=by.get(k);
   return '<li><b>'+esc(salesDay.NAMES[k])+'</b> · '+esc(words[x.status]||x.status)+(x.note?'<div>'+esc(x.note)+'</div>':'')+'</li>';
 }).join('')+'</ul></details>';
}
async function saveReport(pool,actor,input,now=new Date()){
 if(actor?.kind!=='staff'||!role(actor.name||'')||!Number.isInteger(actor.id))throw Error('staff');
 const d=day(now),subject=input.subject,body=String(input.body||'').replace(/\r\n?/g,'\n').trim();
 if(d!==input.day||!['Shift plan','Shift results'].includes(subject)||!body||body.length>6000)throw Error('invalid');
 const db=await pool.connect();
 try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['shift-report:'+actor.id+':'+subject+':'+d]);
   const saved=await db.query(`INSERT INTO staff_activity(staff_id,action,subject_type,subject_id,detail)
   SELECT $1::int,$2::text,'shift_report',$3::text,$4::jsonb
   WHERE NOT EXISTS (SELECT 1 FROM staff_activity WHERE staff_id=$1 AND subject_type='shift_report' AND action=$2 AND subject_id=$3)
   RETURNING id`,[actor.id,subject,d,JSON.stringify({body})]);
   // Sending the day is its last block: marked here, so June's list cannot say otherwise.
   if(saved.rowCount&&subject==='Shift results'&&role(actor.name)==='sales'){
     const last=salesDay.KEYS.indexOf('record');
     await db.query(`INSERT INTO staff_activity(staff_id,subject_type,subject_id,action,detail) VALUES ($1,'day_check',$2,'Done',$3::jsonb)`,
      [actor.id,[d,'sales',last,0].join(':'),JSON.stringify({block:'record',note:''})]);
   }
   await db.query('COMMIT');
   return saved.rowCount?{subject,body}:null;
 }catch(err){await db.query('ROLLBACK').catch(()=>{});throw err;}finally{db.release();}
}
async function history(pool,actor,people,now=new Date()){
 const own=actor.kind==='owner';
 const allowed=own?people.filter(p=>role(p.name)):[actor];
 const data=await readReports(pool,day(now),allowed.map(p=>p.id));
 const rows=data.rows.filter(x=>allowed.some(p=>p.id===x.staff_id));
 const blocks=await dayRecords(pool,day(now),allowed.map(p=>p.id));
 const dates=[...new Set([...rows,...blocks].map(x=>x.day))].sort().reverse();
 return css+'<section class="shiftbox"><p><a href="'+(own?'/admin/dashboard':'/admin/my-day')+'">'+(own?'Dashboard':'Back to My Day to submit')+'</a> · Last 60 Chicago days</p>'+
 (dates.map((date,i)=>'<section class="card"><h2>'+esc(date)+'</h2><div class="tiles">'+allowed.map(person=>{
   const entries=rows.filter(x=>x.staff_id===person.id&&x.day===date);
   const done=blocks.filter(x=>x.staff_id===person.id&&x.day===date);
   return '<div><b>'+esc(person.name)+'</b>'+['Shift plan','Shift results'].map(subject=>{
     const t=entries.find(x=>x.subject===subject);
     // The sales helper has no morning plan form any more: say nothing, not "No entry".
     if(!t)return subject==='Shift plan'&&role(person.name)==='sales'?'':'<p>'+subject+' · '+(done.length?'Not sent yet':'No entry')+'</p>';
     // The blocks are listed live below; the copy inside the sent report would only repeat them.
     const body=done.length?t.body.split(/\r?\nMy day, block by block\r?\n/)[0]:t.body;
     return '<details id="report-'+Number(t.id)+'" '+(i===0?'open':'')+'><summary>'+subject+'</summary><pre>'+esc(body)+'</pre></details>';
   }).join('')+dayRecordHtml(done,i===0)+'</div>';
 }).join('')+'</div></section>').join('')||'<p>No shift reports yet.</p>')+
 '</section><script>const reportTarget=document.getElementById(location.hash.slice(1));if(reportTarget?.matches("details[id^=report-]"))reportTarget.open=true;</script>';
}
function priorityWork(w,p){
 const steps=['Set the creative direction and brief Myra','Produce graphics for the approved posts','Review account trends in COS and adjust creative','Finish assets or video and hand off to Myra','Compare results with last week and recommend one test'];
 return (steps[w]||'Review progress with June')+' — '+p.goal+(p.ely?' · '+p.ely:'');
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
module.exports={getPriority,setPriority,priorityCard,history,saveReport,daily,deliver,owner,staff,plan,totals,role,hours,dashboardCleanup};
