'use strict';
// Small team ledger. One transaction locks the ledger for both spending limits.
const launch='2027-01-01';
const eligibleFrom=Date.parse('2027-01-01T00:00:00-06:00');
function cents(value,min=0){
  check(/^\d{1,6}(?:\.\d{1,2})?$/.test(String(value)), 'Use USD with up to two decimals');
  const n=Math.round(Number(value)*100);
  check(n>=min,'Reward value must be positive');
  return n;
}
const usd=n=>'$'+(n/100).toFixed(n%100?2:0);
const init = () => ({
  goals: {}, rev: 0, ratePlan: 2027, month: 2000, year: 24000, grants: [], wishes: [], ideas: [], requests: [],
  shop: [
    { name: 'Mobile load', xp: 150, cents: 200 },
    { name: 'Grocery voucher', xp: 375, cents: 500 },
    { name: 'Lunch on JTees', xp: 750, cents: 1000 },
    { name: 'Coffee break', xp: 225, cents: 300 },
    { name: 'Shopping voucher', xp: 1125, cents: 1500 },
    { name: 'Home office credit', xp: 1875, cents: 2500 }
  ]
});
function check(ok, message='Action unavailable') {
  if (!ok) throw Object.assign(new Error(message), { quest: true });
}
const rates={
  assignment:['Verified assignment',3],
  exceptional:['Exceptional work',10],
  improvement:['Approved business improvement',50],
  checklist:['Completed daily checklist',2,'day'],
  daily:['Daily productivity goal',5,'day'],
  perfect:['Perfect workweek',15,'week'],
  weekly:['Weekly goals met',20,'week'],
  monthly:['Monthly goals exceeded',30,'month']
};
function periodKey(day,unit,today){
  check(typeof day==='string' && /^\d{4}-\d\d-\d\d$/.test(day)&&day>=launch&&day<=today,'Choose a date from launch through today');
  const d=new Date(day+'T00:00:00Z');
  check(Number.isFinite(+d)&&d.toISOString().slice(0,10)===day,'Invalid date');
  if(unit==='week')d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,unit==='month'?7:10);
}
const options=periodic=>Object.entries(rates).filter(([,v])=>!!v[2]===periodic)
  .map(([k,[name,xp]])=>'<option value="'+k+'">'+name+' · '+xp+' XP</option>').join('');
const guide='<details><summary>How to earn XP</summary>'+Object.values(rates).map(([name,xp])=>'<p>'+name+' · <b>'+xp+' XP</b></p>').join('')+
  '<p>One award per assignment. Each recurring goal counts once per person per period. Weeks start Monday, Chicago time. Verified XP never expires.</p></details>';
function upgrade(s){
  if(s.ratePlan===2027)return s;
  const plan=init();
  s.month=plan.month;s.year=plan.year;
  for(const item of s.shop){
    const standard=plan.shop.find(x=>x.name===item.name&&x.cents===item.cents);
    if(standard)item.xp=standard.xp;
  }
  s.ratePlan=2027;s.rev++;
  return s;
}
function review(s,date){
  const d=new Date(date+'T00:00:00Z'),q=Math.floor(d.getUTCMonth()/3);
  const range=n=>new Date(Date.UTC(d.getUTCFullYear(),3*(q+n),1)).toISOString().slice(0,10);
  return [-1,0].map(n=>{
    const from=range(n),to=range(n+1);
    const xp=s.grants.filter(g=>g.date>=from&&g.date<to).reduce((v,g)=>v+g.xp,0);
    const cost=s.requests.filter(r=>r.booked>=from&&r.booked<to).reduce((v,r)=>v+r.cents,0);
    return '<p>'+from.slice(0,4)+' Q'+(1+Math.floor((Number(from.slice(5,7))-1)/3))+' · '+xp+' XP awarded · '+usd(cost)+' committed</p>';
  }).join('');
}

function number(x, min=0) {
  check(/^\d{1,8}$/.test(String(x)) && +x >= min, 'Enter a valid whole number');
  return +x;
}
function label(x) {
  check(typeof x === 'string' && x.trim() && x.length <= 100, 'Use 1–100 characters');
  return x.trim();
}
function profile(s,id) {
  const all=s.grants.filter(g=>g.id===id), earned=all.filter(g=>!g.period);
  const lifetime = all.reduce((v,g)=>v+g.xp,0);
  const held = s.requests.filter(r=>r.id===id && r.status!=='Declined').reduce((v,r)=>v+r.xp,0);
  const badges = [];
  if (earned.length) badges.push('First win');
  if (earned.length>=5) badges.push('High five');
  if (lifetime>=500) badges.push('Print pro');
  if (earned.length>=15) badges.push("On a roll"); if(lifetime>=1500) badges.push("All-star");
  return {lifetime, available:lifetime-held, level:1+Math.floor(lifetime/250), badges};
}
function spend(s,date) {
  const sum = n => s.requests.filter(r=>r.booked?.slice(0,n)===date.slice(0,n))
    .reduce((v,r)=>v+r.cents,0);
  return {month:sum(7),year:sum(4)};
}
function within(s,date) {
  const cost = spend(s,date);
  check(cost.month<=s.month && cost.year<=s.year, 'Monthly or annual budget exceeded');
}
function change(input,actor,b,date,tasks=[],names={}) {
  const s=JSON.parse(JSON.stringify(input));
  check(String(s.rev)===b.rev,'Quest changed. Refresh and try again.');
  check(date>=launch || ['limits','item','wish','goal','suggest'].includes(b.op),'XP and redemptions open January 1, 2027');
  s.rev++;
  const owner=actor?.kind==='owner', id=actor?.id;
  check(owner || (actor?.kind==='staff' && Number.isInteger(id) && id>0));
  if (!owner) {
    if (b.op==='suggest') {
      check(s.ideas.filter(x=>x.id===id).length<30,'Suggestion limit reached');
      s.ideas.push({id,name:label(b.name),date});
    } else {
      const i=number(b.i), item=s.shop[i];
      check(item && !item.paused);
      if(b.op==='goal')s.goals[id]=i;
      else if (b.op==='wish') {
        const k=s.wishes.findIndex(x=>x.id===id && x.i===i);
        if (k<0) s.wishes.push({id,i}); else s.wishes.splice(k,1);
      } else {
        check(item.cents<=s.month&&item.cents<=s.year,'Reward exceeds the current budget limit');
        check(b.op==='request' && profile(s,id).available>=item.xp,'Insufficient XP or unavailable action');
        s.requests.push({...item,id,date,status:'Pending'});
      }
    }
  } else if (b.op==='verify') {
    const task=tasks.find(t=>t.id===number(b.i));
    check(task && Date.parse(task.done_at)>=eligibleFrom && task.business==='jtees' && task.assigned_to && task.assigned_to===task.done_by &&
      !s.grants.some(g=>g.task===task.id),'Task unavailable or credited already');
    const type=b.type??'assignment';
    check(typeof type==='string'&&Object.hasOwn(rates,type)&&!rates[type][2]);
    const [name,xp]=rates[type];
    s.grants.push({task:task.id,id:task.done_by,xp,date,type,title:name+' · '+task.title});
  } else if(b.op==='milestone'){
    const employee=number(b.i,1),type=b.type;
    check(Object.hasOwn(names,employee)&&typeof type==='string'&&Object.hasOwn(rates,type)&&rates[type][2]);
    const [name,xp,unit]=rates[type],period=periodKey(b.day,unit,date);
    check(!s.grants.some(g=>g.id===employee&&g.type===type&&g.period===period),'Already awarded for that period');
    s.grants.push({id:employee,xp,type,period,date,title:name+' · '+b.day});
  } else if (b.op==='limits') {
    s.month=cents(b.month);s.year=cents(b.year);within(s,date);
  } else if (b.op==='item') {
    const item={name:label(b.name),cents:cents(b.usd,1),xp:number(b.xp,1),paused:b.paused==='yes'};
    const i=number(b.i);
    check(i<=s.shop.length);s.shop[i]=item;
  } else {
    const r=s.requests[number(b.i)];
    check(r);
    if (b.op==='decline' && ['Pending','Approved'].includes(r.status)) {
      delete r.booked;r.status='Declined';
    } else if (b.op==='approve' && r.status==='Pending') {
      r.status='Approved';r.booked=date;r.approved=date;within(s,date);
    } else if (b.op==='fulfill' && r.status==='Approved') {
      r.status='Fulfilled';r.booked=date;r.fulfilled=date;within(s,date);
    } else check(false);
    r.updated=date;
  }
  return s;
}
const esc=x=>String(x).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function employee(s,id,date,names,form,field){
  const p=profile(s,id),mine=a=>a.filter(x=>x.id===id),history=mine(s.grants),tasks=history.filter(g=>!g.period),orders=mine(s.requests);
  const live=date>=launch, active=s.shop.map((r,i)=>({...r,i})).filter(r=>!r.paused&&r.cents<=s.month&&r.cents<=s.year);
  const saved=i=>s.wishes.some(w=>w.id===id&&w.i===i);
  const goal=active.find(r=>r.i===s.goals[id])||active.find(r=>saved(r.i))||active.find(r=>r.xp>p.available)||active[0];
  const gap=x=>Math.max(0,x.xp-p.available);
  const meter=(v,max)=>'<progress value="'+Math.min(v,max)+'" max="'+max+'"></progress>';
  const path=[
    ['First win',tasks.length,1,'verified task'],['High five',tasks.length,5,'tasks'],
    ['Print pro',p.lifetime,500,'XP'],['On a roll',tasks.length,15,'tasks'],['All-star',p.lifetime,1500,'XP']
  ];
  const icons=[
    '<rect x="28" y="9" width="34" height="60" rx="7"/><path d="M40 15h10M43 62h4M34 37q11-12 22 0M39 42q6-6 12 0M45 48h.1"/>',
    '<path d="M17 33h56l-6 31H23zM31 32l11-19m17 19L48 13M32 44l2 10m11-10v10m13-10-2 10"/>',
    '<path d="M15 39h60Q67 66 45 66T15 39zM29 29q-6-6 0-13m16 13q-6-6 0-13m16 13q-6-6 0-13"/>',
    '<path d="M19 20h47v20a23 23 0 01-47 0zM67 26q24 1 0 19M14 66h57"/>',
    '<path d="M13 27h64v36H13zM45 27v36M10 21h70v12H10zM45 21Q20 0 23 16q2 5 22 5Q68 0 67 16q-1 5-22 5"/>'
  ];
  const art=i=>'<svg aria-hidden="true" viewBox="0 0 90 78" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">'+icons[Math.min(i,4)]+'</svg>';
  const reward=r=>`<article><div class="qart a${r.i%5}">${art(r.i)}<b>${usd(r.cents)}</b></div><div class="qbody"><h3>${esc(r.name)}</h3>
    <b>${r.xp} XP</b> · ${gap(r)?gap(r)+' XP to go':live?'Ready to request':'Opens Jan 1'}
    ${meter(p.available,r.xp)}
    <div class="qbuttons">${live&&!gap(r)?form('request',r.i,'Request reward'):goal?.i===r.i?'<b>★ My goal</b>':form('goal',r.i,'Set goal')}
    ${form('wish',r.i,saved(r.i)?'♥ Remove from wishlist':'♡ Save')}</div></div></article>`;
  return `<style>
  .jquest,.jquest *{box-sizing:border-box}.jquest{max-width:1120px;margin:auto;color:#291c22;font:15px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}
  .jquest h1,.jquest h2,.jquest h3,.jquest p{margin:0;color:inherit;line-height:1.25}.jquest h1{font-size:32px;letter-spacing:-1.4px}.jquest h2{font-size:23px;margin:26px 0 13px;letter-spacing:-.6px}.jquest h3{font-size:18px;margin-bottom:6px}
  .jquest nav,.jquest .qbuttons,.jquest form,.jquest .qline{display:flex;flex-wrap:wrap;align-items:center;gap:10px}.jquest nav{margin:14px 0}.jquest a{color:#95212c;font-weight:700;text-decoration:underline;text-underline-offset:4px;padding:5px 6px}
  .jquest .qhero{background:radial-gradient(circle at 65% 0,#bb3843,transparent 56%),linear-gradient(125deg,#711625,#a52429);color:white;border-radius:24px;padding:28px;display:grid;grid-template-columns:1.35fr 1fr;gap:22px;align-items:center}
  .jquest .qbig{font-size:clamp(38px,5vw,60px);line-height:1.2;font-weight:900;letter-spacing:-2px}.jquest .qtag{font-size:12px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase}.jquest .qhero .qtag{color:#ffdf98}
  .jquest .qgoal{padding:20px;border-radius:18px;border:1px solid #ffffff57;background:#37152388}.jquest .qgoal h3{font-size:22px;margin:8px 0}.jquest .qline{justify-content:space-between}
  .jquest progress{display:block;width:100%;height:9px;border:none;border-radius:30px;overflow:hidden;accent-color:#a52429;margin:12px 0;background:#efe6df}.jquest progress::-webkit-progress-bar{background:#efe6df}.jquest progress::-webkit-progress-value{background:#a52429;border-radius:16px}.jquest .qhero progress::-webkit-progress-value{background:#ffca62}.jquest .qhero progress::-webkit-progress-bar{background:#ffffff40}
  .jquest .qbadges,.jquest .qshop{display:grid;grid-template-columns:repeat(5,1fr);gap:12px}.jquest article,.jquest .qrow{background:#fff;border:1px solid #e6deda;border-radius:18px;overflow:hidden}.jquest .qbadges article{text-align:center;padding:15px 6px}.jquest small{display:block;color:#65565b}
  .jquest .medal{margin:0 auto 8px;font-size:26px;line-height:48px;color:#8b390c;background:linear-gradient(135deg,#fff0ac,#ffb642);border:3px double #ce8522;border-radius:50%;height:54px;width:54px}.jquest .locked{filter:grayscale(1);opacity:.66}
  .jquest .qshop{grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr))}.jquest .qart{display:flex;padding:12px 18px;justify-content:space-between;align-items:center;color:#802b28;background:#ffe6d6}.jquest .a1{color:#10534c;background:#d9f1e8}.jquest .a2{color:#5a3981;background:#efe4ff}.jquest .a3{color:#78490b;background:#fff0c7}.jquest .a4{color:#214d7c;background:#dfeeff}.jquest svg{width:76px;height:66px}.jquest .qart b{font-size:35px;letter-spacing:-1px}
  .jquest .qbody,.jquest .qrow{padding:16px}.jquest .qrow{margin:8px 0}.jquest button,.jquest input{font:inherit;padding:9px 13px;max-width:100%;border-radius:10px;border:1px solid #d9c9c6}.jquest button{cursor:pointer;background:#a52429;color:white;font-weight:700;font-size:14px}.jquest .qbuttons form:last-child button{background:white;color:#90252b}.jquest button:hover{box-shadow:0 2px 6px #44112240}.jquest .note{padding:14px;background:#fff0cf;color:#643716;border-radius:12px;margin:12px 0}
  @media(max-width:720px){.jquest .qhero{grid-template-columns:1fr;padding:19px}.jquest .qbadges{grid-template-columns:repeat(2,1fr)}.jquest .qtag{letter-spacing:1px}}
  </style><div class="jquest"><div class="qline"><h1>JTees Quest</h1><b>${esc(names[id])}</b></div>
  <nav><a href="#qshop">Reward shop</a><a href="#qorders">My requests</a><a href="#qactivity">XP history</a><a href="/admin/my-day">My Day</a></nav>
  ${live?'':'<div class="note"><b>Opens January 1, 2027 · Chicago time</b> — Pick a goal and save favorites now. XP starts with work completed from launch day.</div>'}
  <div class="qhero"><div><div class="qtag">Level ${p.level} &nbsp; / &nbsp; Available to spend</div><div class="qbig">${p.available} XP</div>
  <div class="qline"><span>${p.lifetime} lifetime XP</span><span>${250-p.lifetime%250} XP to level ${p.level+1}</span></div>${meter(p.lifetime%250,250)}
  <p>${tasks.length} verified tasks · ${orders.filter(r=>['Pending','Approved'].includes(r.status)).reduce((v,r)=>v+r.xp,0)} XP reserved</p></div>
  <div class="qgoal"><div class="qtag">★ &nbsp; My reward goal</div>${goal?`<h3>${esc(goal.name)} · ${usd(goal.cents)}</h3>${meter(p.available,goal.xp)}${gap(goal)?gap(goal)+' more XP to unlock':'Goal reached'} · ${goal.xp} XP`:'Choose a reward in the shop.'}</div></div>
  <h2>My badges · ${path.filter(([,v,n])=>v>=n).length} of 5</h2><div class="qbadges">${path.map(([name,v,n,unit],i)=>`<article><div class="medal ${v<n?'locked':''}">${['★','5','♛','15','★'][i]}</div><b>${name}</b><small>${v>=n?'Earned · '+n:v+' / '+n} ${unit}</small></article>`).join('')}</div>
  <h2 id="qshop">Reward shop · USD</h2><div class="qshop">${active.sort((a,b)=>Number(saved(b.i))-Number(saved(a.i))).map(reward).join('')||'No rewards available yet.'}</div>
  ${guide}<p class="note">Complete assigned JTees tasks in My Day. June verifies your work and awards XP. Requests hold XP until delivery or decline. Your level stays with you when you spend XP.</p>
  <h2 id="qorders">My requests</h2>${orders.reverse().map(r=>`<div class="qrow qline"><b>${esc(r.name)} · ${usd(r.cents)}</b><span>${r.xp} XP · ${r.updated||r.date}</span><strong>${r.status}</strong></div>`).join('')||'Your reward requests will appear here.'}
  <h2>Suggest a reward</h2>${form('suggest',0,'Send suggestion',field('name'))}${mine(s.ideas).map(x=>'<div class="qrow">'+esc(x.name)+'</div>').join('')}
  <h2 id="qactivity">XP history</h2>${history.reverse().map(g=>`<div class="qrow qline"><span>${g.date} · ${esc(g.title)}</span><b>+${g.xp} XP</b></div>`).join('')||'Your first verified task will appear here.'}
  <p class="note">Manual rewards only. Separate from game prizes, wages and benefits.</p></div>`;
}

function render(s,actor,date,tasks=[],names={}) {
  const owner=actor.kind==='owner',id=actor.id;
  const who=i=>esc(names[i]||'Employee #'+i);
  const field=(k,v='',min=1)=>'<label>'+esc(({month:'Monthly $',year:'Annual $',usd:'Value $',xp:'XP',name:'Reward'})[k])+
    ' <input required name="'+k+'" value="'+esc(v)+'" '+(k==='name'?'maxlength="100"':'type="number" '+(k==='xp'?'min="1" max="99999999"':'step="0.01" min="'+(min?0.01:0)+'" max="999999.99"'))+'></label>';
  const form=(op,i,title,fields='')=>'<form method="post" action="/admin/quest"><input type="hidden" name="rev" value="'+s.rev+
    '"><input type="hidden" name="op" value="'+op+'"><input type="hidden" name="i" value="'+i+'">'+fields+
    '<button class="btn">'+title+'</button></form>';
  if(!owner)return employee(s,id,date,names,form,field);
  const card=body=>'<section>'+body+'</section>';
  const grid=items=>'<div class="qgrid">'+(items.join('')||'<p>Nothing here yet.</p>')+'</div>';
  const personal=i=>{
    const p=profile(s,i);
    return card('<b>'+who(i)+' · Level '+p.level+'</b><h2>'+p.available+' XP available</h2>'+p.lifetime+
      ' lifetime XP <progress max="250" value="'+p.lifetime%250+'"></progress><p>'+p.badges.join(' • ')+'</p>');
  };
  let html='<style>.quest .qgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:14px}.quest section{background:#fff9ef;color:#291b1b;padding:18px;border:1px solid #eed8bf;border-radius:18px;overflow-wrap:anywhere}.quest h2{color:#a52429}.quest input{max-width:100%;padding:8px}.quest form,.quest label{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0}.quest .btn{background:#a52429;color:white}.quest progress{accent-color:#168c69;display:block;width:100%}</style>'+
    '<div class="quest"><h1>JTees Quest</h1><a href="/admin/quest?preview=staff">Preview employee dashboard</a><p>Verified work earns XP. Every 250 lifetime XP unlocks another level. Requests reserve XP until declined or spent. Rewards are manual and separate from payroll, benefits and game prizes.</p>';
  if(owner){
    const used=spend(s,date);
    html+=card('<h2>USD rewards · '+date+'</h2>Starts January 1, 2027 · Chicago time<p>Approved and fulfilled this month '+usd(used.month)+' / '+usd(s.month)+
      ' · This year '+usd(used.year)+' / '+usd(s.year)+'<p>Chicago calendar. Fulfillment rechecks the current period. Confirm availability and full cost before manual delivery.</p>'+
      form('limits',0,'Save limits',field('month',s.month/100,0)+field('year',s.year/100,0)));
    html+='<h2>Quarterly review</h2>'+review(s,date)+guide+'<h2>Team progress</h2>'+grid(Object.keys(names).map(i=>personal(+i)+
      (date<launch?'':card('<b>'+who(i)+'</b>'+form('milestone',i,'Verify milestone','<label>Achievement <select name="type">'+options(true)+'</select></label><label>Work date <input type="date" required name="day" min="'+launch+'" max="'+date+'" value="'+date+'"></label>')))));
    html+='<h2>Verify completed work</h2><p>Review the result before awarding XP. Each task can earn XP once.</p>'+
      grid(tasks.filter(t=>!s.grants.some(g=>g.task===t.id)).map(t=>card(who(t.done_by)+' · #'+t.id+' '+esc(t.title)+'<p>'+esc(t.done_note||'')+'</p>'+form('verify',t.id,'Verify & award','<select aria-label="Award" name="type">'+options(false)+'</select>'))));
  }else html+=personal(id);
  html+='<h2>Reward shop</h2>'+grid((owner?[...s.shop,null]:s.shop).map((x,i)=>{
    if(owner)return card('<b>'+(x?'Edit reward':'Add a reward')+'</b>'+form('item',i,'Save reward',field('name',x?.name)+field('xp',x?.xp)+field('usd',x?x.cents/100:'')+
      '<label><input type="checkbox" name="paused" value="yes" '+(x?.paused?'checked':'')+'> Pause</label>')+
      (x&&(x.cents>s.month||x.cents>s.year)?'<p>Hidden · exceeds budget limit</p>':'')+'<p>Wishlist · '+s.wishes.filter(w=>w.i===i).map(w=>who(w.id)).join(', ')+'</p>');
  }));
  html+='<h2>Redemptions</h2>'+grid(s.requests.map((r,i)=>!owner&&r.id!==id?'':card(who(r.id)+' · '+r.date+'<h3>'+esc(r.name)+'</h3>'+r.xp+' XP · '+usd(r.cents)+' · '+r.status+' '+(r.updated||'')+
    (owner&&['Pending','Approved'].includes(r.status)?(r.status==='Pending'?form('approve',i,'Approve'):form('fulfill',i,'Mark delivered'))+form('decline',i,'Decline & return XP'):''))).filter(Boolean).reverse());
  html+='<h2>Suggestions</h2>'+(owner?'':form('suggest',0,'Suggest a reward',field('name')))+grid(s.ideas.filter(x=>owner||x.id===id).map(x=>card(who(x.id)+' · '+esc(x.name))));
  return html+'<h2>Verified XP</h2>'+grid(s.grants.filter(x=>owner||x.id===id).reverse().map(x=>card(who(x.id)+' · '+x.date+' · +'+x.xp+' XP<br>'+esc(x.title))))+'</div>';
}
function registerQuest(app,{requireAdmin,currentActor,adminPage,pool}){
  const ledgerKey='private:jtees:quest:usd:2027';
  async function route(req,res){
    const actor=currentActor();
    res.set('Cache-Control','private, no-store');
    if(!actor || !['owner','staff'].includes(actor.kind))return res.sendStatus(403);
    const post=req.method==='POST';
    if(post && !req.is('application/x-www-form-urlencoded'))return res.sendStatus(415);
    let db;
    try {
      db=await pool.connect();
      await db.query('BEGIN');
      await db.query('INSERT INTO shop_settings(key,value) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING',[ledgerKey,JSON.stringify(init())]);
      const s=(await db.query('SELECT value AS ledger FROM shop_settings WHERE key=$1 FOR UPDATE',[ledgerKey])).rows[0].ledger;
      if(s.ratePlan!==2027){
        upgrade(s);
        await db.query('UPDATE shop_settings SET value=$2::jsonb,updated_at=NOW() WHERE key=$1',[ledgerKey,JSON.stringify(s)]);
      }
      const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
      let tasks=[],names={};
      if(actor.kind==='owner'){
        if(!post || req.body.op==='verify'){
          tasks=(await db.query("SELECT t.id,t.title,t.done_note,t.done_at,t.business,t.assigned_to,t.done_by FROM staff_tasks t JOIN staff a ON a.id=t.done_by WHERE a.active AND t.business='jtees' AND t.assigned_to=t.done_by AND t.done_at >= TIMESTAMPTZ '2027-01-01 00:00:00-06' AND NOT (t.id=ANY($1::int[])) ORDER BY t.done_at DESC LIMIT 100"+(post?' FOR SHARE OF t,a':''),[s.grants.map(g=>g.task)])).rows;
        }
        if(!post||req.body.op==='milestone')names=Object.fromEntries((await db.query('SELECT id,name FROM staff WHERE active')).rows.map(x=>[x.id,x.name]));
      }else names[actor.id]=actor.name;
      if(!post&&actor.kind==='owner'&&req.query?.preview==='staff'){
        await db.query('COMMIT');
        const demo=init();
        demo.shop=s.shop;demo.month=s.month;demo.year=s.year;
        demo.grants=[3,10,3,3,50,10].map((xp,i)=>({id:1,xp,date:'2027-01-0'+(i+1),title:['Review proofs','Organize photos','Update leads','Check artwork','Plan content','Verify orders'][i]}));
        demo.requests=[];
        demo.goals[1]=0;
        const html=render(demo,{kind:'staff',id:1},'2027-01-07',[],{1:'Alex'}).replaceAll('<form ','<fieldset disabled ').replaceAll('</form>','</fieldset>').replaceAll('<fieldset disabled ', '<fieldset disabled style="border:0;margin:0;padding:0" ');
        return res.send(adminPage('Employee preview','<p>Sample activity · Read-only · <a href="/admin/quest">Back to Quest</a></p>'+html,'quest'));
      }
      if(post){
        const next=change(s,actor,req.body,date,tasks,names);
        await db.query('UPDATE shop_settings SET value=$2::jsonb,updated_at=NOW() WHERE key=$1',[ledgerKey,JSON.stringify(next)]);
      }
      await db.query('COMMIT');
      if(post)return res.redirect(303,'/admin/quest');
      return res.send(adminPage('JTees Quest',render(s,actor,date,tasks,names),'quest'));
    }catch(e){
      if(db)await db.query('ROLLBACK').catch(()=>{});
      return res.status(e.quest?409:503).send(adminPage('JTees Quest','<p>'+(e.quest?esc(e.message):'Quest unavailable. Check your history before retrying.')+'</p><a href="/admin/quest">Return to Quest</a>','quest'));
    }finally{if(db)db.release()}
  }
  app.get('/admin/quest',requireAdmin,route);
  app.post('/admin/quest',requireAdmin,route);
}
module.exports={upgrade,employee,init,profile,spend,change,render,registerQuest};

