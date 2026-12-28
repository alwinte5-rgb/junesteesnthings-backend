'use strict';
const shifts=require('./work-shifts');
const salesDay=require('./sales-day');
const zone='America/Chicago';
const date=now=>new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(now);
const statuses=['Unmarked','Done','Blocked','Deferred','Not needed'];
// Only the designer's focus row starts again when June changes the weekly priority.
const key=(d,r,i,v)=>[d,r,i,r!=='sales'&&i===3?v:0].join(':');

async function read(db,persons,d,v){
 const result=await db.query(`SELECT DISTINCT ON(staff_id,subject_id) staff_id,subject_id,action,detail->>'note' AS note,detail->>'block' AS block,id::text AS version
 FROM staff_activity WHERE subject_type='day_check' AND staff_id=ANY($1::int[])
 AND subject_id LIKE $2 ORDER BY staff_id,subject_id,id DESC`,[persons.map(p=>p.id),d+':%']);
 const records=new Map(result.rows.map(x=>[x.staff_id+'/'+x.subject_id,x]));
 return persons.map(p=>({id:p.id,items:Array.from({length:p.size},(_,i)=>{
   let x=records.get(p.id+'/'+key(d,p.role,i,v));
   // A row ticked on the old checklist that day is not this block: only its version counts.
   if(x&&p.role==='sales'&&x.block!==salesDay.KEYS[i])x={version:x.version};
   return {status:x?.action||'Unmarked',version:x?.version||'0',...(p.role==='sales'?{note:x?.note||'',name:salesDay.NAMES[salesDay.KEYS[i]]}:{})};
 })}));
}

async function write(pool,p,d,v,input){
 const {index,status,version,note=''}=input;
 if(!Number.isInteger(index)||index<0||index>=p.size||!statuses.includes(status)||typeof version!=='string'||typeof note!=='string'||note.length>salesDay.NOTE_MAX)return 400;
 // What she wrote is kept with the block, so the day reads as a record later.
 const detail=p.role==='sales'?JSON.stringify({block:salesDay.KEYS[index],note:note.trim()}):null;
 const k=key(d,p.role,index,v);
 const db=await pool.connect();
 try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[p.id+'/'+k]);
   const old=await db.query("SELECT id::text AS version FROM staff_activity WHERE staff_id=$1 AND subject_type='day_check' AND subject_id=$2 ORDER BY id DESC LIMIT 1",[p.id,k]);
   if((old.rows[0]?.version||'0')!==version){await db.query('ROLLBACK');return 409;}
   await db.query("INSERT INTO staff_activity(staff_id,subject_type,subject_id,action,detail) VALUES ($1,'day_check',$2,$3,$4::jsonb)",[p.id,k,status,detail]);
   await db.query('COMMIT');
   return 200;
 }catch(err){await db.query('ROLLBACK').catch(()=>{});throw err;}
 finally{db.release();}
}

function handler(pool,actor,owner,roster,guide){
 async function handle(req,res){
   res.set('Cache-Control','private, no-store');
   try{
     const now=new Date(),d=date(now),me=actor(),isOwner=owner(),saving=req.method==='POST';
     if(!isOwner&&(me?.kind!=='staff'||!guide.role(me.name||'')||!Number.isInteger(me.id)))return res.sendStatus(403);
     if(saving&&(isOwner||req.get('X-Shift-Check')!=='1'||!req.is('application/json')))return res.sendStatus(403);
     const people=(isOwner?await roster():[me]).filter(p=>guide.role(p.name||'')).map(p=>{
       const role=guide.role(p.name);
       return {id:p.id,role,size:guide.plan(role==='sales',d).length};
     });
     const revision=Number((await guide.getPriority(pool,now))?.revision||0);
     if(saving){
       const input=req.body||{};
       // A new weekly priority changes the designer's list, never the sales helper's blocks:
       // she must not be stopped mid-block by it.
       if(input.day!==d||(people[0].role!=='sales'&&input.revision!==revision))return res.sendStatus(409);
       const code=await write(pool,people[0],d,revision,input);
       if(code!==200)return res.sendStatus(code);
     }
     return res.json({day:d,revision,people:await read(pool,people,d,revision)});
   }catch{return res.sendStatus(503);}
 }
 return handle;
}

function watch(){
 const root=document.getElementById('shift-guide');
 const boxes=root?Array.from(root.querySelectorAll('[data-check]')):[];
 const help=document.querySelector('[data-sync-message]');
 const trackers=Array.from(document.querySelectorAll('[data-live-person]'));
 if(!boxes.length&&!trackers.length)return;
 const reports=root?Array.from(root.querySelectorAll('[data-report] button')):[];
 const selections=boxes.map(b=>b.closest('label').nextElementSibling);
 let busy=false,stale=false,versions=[];
 function lock(flag){
   for(const x of [...boxes,...selections,...reports])x.disabled=flag;
 }
 function show(s){if(help)help.textContent=s;}
 async function sync(change){
   if(busy||stale)return;
   busy=true;
   lock(true);
   if(change)show('Saving…');
   try{
     const r=await fetch('/admin/my-day/checklist.json',change?{method:'POST',headers:{'Content-Type':'application/json','X-Shift-Check':'1'},body:JSON.stringify(change)}:{cache:'no-store'});
     if(r.status===409){stale=true;lock(true);show('The checklist changed. Refresh before continuing.');return;}
     if(!r.ok)throw Error();
     const data=await r.json();
     if(boxes.length){
       if(data.day!==root.dataset.day||data.revision!==Number(root.dataset.revision)){
         stale=true;lock(true);show('New day or priority. Refresh My Day.');return;
       }
       const items=data.people.find(p=>p.id===Number(root.dataset.person)).items;
       versions=items.map(x=>x.version);
       items.forEach(({status},i)=>{
         boxes[i].checked=status==='Done';
         selections[i].hidden=boxes[i].checked;
         selections[i].value=boxes[i].checked?'Unmarked':status;
       });
       show(items.filter(x=>x.status==='Done').length+' of '+items.length+' done · Saved in JTees');
     }
     for(const t of trackers){
       const row=data.people.find(p=>p.id===Number(t.dataset.livePerson));
       if(!row){t.textContent='Checklist unavailable';continue;}
       const count=s=>row.items.filter(x=>x.status===s).length;
       t.textContent=data.day+' · '+count('Done')+'/'+row.items.length+' done · '+count('Blocked')+' blocked · '+count('Deferred')+' deferred · '+count('Not needed')+' not needed';
       if(row.items.some(x=>x.name)){
         const list=document.createElement('ul');
         list.style.cssText='margin:8px 0 0 18px;padding:0';
         for(const x of row.items){
           const li=document.createElement('li');
           li.textContent=x.name+' · '+(x.status==='Unmarked'?'not yet':x.status==='Blocked'?'asked you a question':x.status)+(x.note?' · '+x.note:'');
           list.append(li);
         }
         t.append(list);
       }
     }

     lock(false);
   }catch{
     lock(true);
     show(change?'Save unconfirmed. Rechecking shortly.':'Sync unavailable. Retrying shortly.');
     trackers.forEach(t=>t.textContent='Live checklist unavailable');
   }finally{busy=false;}
 }
 boxes.forEach((b,index)=>{
   b.onchange=selections[index].onchange=()=>{
     const change={day:root.dataset.day,revision:Number(root.dataset.revision),index,version:versions[index],status:b.checked?'Done':selections[index].value};
     sync(change);
   };
 });
 sync();
 setInterval(()=>{if(!document.hidden)sync();},15000);
}
function bars(role,results,now,totals){
 const d=date(now),monday=shifts.mondayOf(now,zone);
 const lines=[];
 function add(label,actual,target,period,range=target){
   const known=Number.isFinite(actual);
   lines.push('<div style="margin:12px 0"><b>'+label+'</b> · '+(known?actual:'—')+' / '+range+' · '+period+
     (known?'<progress style="display:block;width:100%;accent-color:#087b68" aria-label="'+label+'" max="'+target+'" value="'+Math.min(actual,target)+'"></progress>':'')+'</div>');
 }
 const sum=(label,since)=>totals(results.filter(x=>x.age>=0&&shifts.addDays(d,-x.age)>=since),[label])[0];
 const month=shifts.addDays(d,-29);
 if(role==='sales'){
   add('Local comments',sum('Local comments',monday),50,'since Monday');
   add('New people added to Leads',sum('New people added to Leads',month),8,'30 days','8–12');
   add('Customer comments answered',sum('Customer comments answered',month),50,'30 days');
 }else{
   add('Videos delivered',sum('Videos delivered',shifts.addDays(d,-13)),1,'14 days');
   add('Graphics uploaded',sum('Graphics uploaded',d.slice(0,8)+'01'),12,'this month','12–16');
   add('Blog visuals',sum('Blog visuals',d.slice(0,8)+'01'),2,'this month');
 }
 return '<details open><summary>Goals · reported results</summary>'+lines.join('')+'<small>From submitted results. A dash means no reported count. Social totals are self-reported.</small></details>';
}
async function personal(pool,id,d){
 const {rows:[r]}=await pool.query(`SELECT count(*)::int AS closed,
 count(due_on)::int AS dated,count(*) FILTER (WHERE (done_at AT TIME ZONE 'America/Chicago')::date<=due_on)::int AS timely
 FROM staff_tasks WHERE done_by=$1 AND done_at >= (($2::date-29)::timestamp AT TIME ZONE 'America/Chicago')
 AND done_at < (($2::date+1)::timestamp AT TIME ZONE 'America/Chicago')`,[id,d]);
 return '<p><b>JTees · last 30 days</b> · '+Number(r.closed)+' tasks closed personally · '+(r.dated?Math.round(100*r.timely/r.dated)+'% on time ('+Number(r.timely)+'/'+Number(r.dated)+' dated)':'No dated completions')+'</p>';
}
module.exports={handler,watch,bars,personal,read,write};
