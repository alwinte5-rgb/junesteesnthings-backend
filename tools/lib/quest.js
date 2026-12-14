'use strict';
// Small team ledger. One transaction locks the ledger for both spending limits.
const init = () => ({
  rev: 0, month: 0, year: 0, grants: [], wishes: [], ideas: [], requests: [],
  shop: [
    { name: 'Prepaid mobile load', xp: 100, php: 100 },
    { name: 'Philippines grocery voucher', xp: 250, php: 250 },
    { name: 'Local meal voucher', xp: 500, php: 500 }
  ]
});
function check(ok, message='Action unavailable') {
  if (!ok) throw Object.assign(new Error(message), { quest: true });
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
  const earned = s.grants.filter(g=>g.id===id);
  const lifetime = earned.reduce((v,g)=>v+g.xp,0);
  const held = s.requests.filter(r=>r.id===id && r.status!=='Declined').reduce((v,r)=>v+r.xp,0);
  const badges = [];
  if (earned.length) badges.push('First win');
  if (earned.length>=5) badges.push('High five');
  if (lifetime>=500) badges.push('Print pro');
  return {lifetime, available:lifetime-held, level:1+Math.floor(lifetime/250), badges};
}
function spend(s,date) {
  const sum = n => s.requests.filter(r=>r.booked?.slice(0,n)===date.slice(0,n))
    .reduce((v,r)=>v+r.php,0);
  return {month:sum(7),year:sum(4)};
}
function within(s,date) {
  const cost = spend(s,date);
  check(cost.month<=s.month && cost.year<=s.year, 'Monthly or annual budget exceeded');
}
function change(input,actor,b,date,tasks=[]) {
  const s=JSON.parse(JSON.stringify(input));
  check(String(s.rev)===b.rev,'Quest changed. Refresh and try again.');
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
      if (b.op==='wish') {
        const k=s.wishes.findIndex(x=>x.id===id && x.i===i);
        if (k<0) s.wishes.push({id,i}); else s.wishes.splice(k,1);
      } else {
        check(b.op==='request' && profile(s,id).available>=item.xp,'Insufficient XP or unavailable action');
        s.requests.push({...item,id,date,status:'Pending'});
      }
    }
  } else if (b.op==='verify') {
    const task=tasks.find(t=>t.id===number(b.i));
    check(task && task.done_at && task.business==='jtees' && task.assigned_to && task.assigned_to===task.done_by &&
      !s.grants.some(g=>g.task===task.id),'Task unavailable or credited already');
    s.grants.push({task:task.id,id:task.done_by,xp:number(b.xp,1),date,title:task.title});
  } else if (b.op==='limits') {
    s.month=number(b.month);s.year=number(b.year);within(s,date);
  } else if (b.op==='item') {
    const item={name:label(b.name),php:number(b.php,1),xp:number(b.xp,1),paused:b.paused==='yes'};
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
function render(s,actor,date,tasks=[],names={}) {
  const owner=actor.kind==='owner',id=actor.id;
  const who=i=>esc(names[i]||'Employee #'+i);
  const field=(k,v='',min=1)=>'<label>'+esc(({month:'Monthly ₱',year:'Annual ₱',php:'Cost ₱',xp:'XP',name:'Reward'})[k])+
    ' <input required name="'+k+'" value="'+esc(v)+'" '+(k==='name'?'maxlength="100"':'type="number" min="'+min+'" max="99999999"')+'></label>';
  const form=(op,i,title,fields='')=>'<form method="post" action="/admin/quest"><input type="hidden" name="rev" value="'+s.rev+
    '"><input type="hidden" name="op" value="'+op+'"><input type="hidden" name="i" value="'+i+'">'+fields+
    '<button class="btn">'+title+'</button></form>';
  const card=body=>'<section>'+body+'</section>';
  const grid=items=>'<div class="qgrid">'+(items.join('')||'<p>Nothing here yet.</p>')+'</div>';
  const personal=i=>{
    const p=profile(s,i);
    return card('<b>'+who(i)+' · Level '+p.level+'</b><h2>'+p.available+' XP available</h2>'+p.lifetime+
      ' lifetime XP <progress max="250" value="'+p.lifetime%250+'"></progress><p>'+p.badges.join(' • ')+'</p>');
  };
  let html='<style>.quest .qgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,265px),1fr));gap:14px}.quest section{background:#fff9ef;color:#291b1b;padding:18px;border:1px solid #eed8bf;border-radius:18px;overflow-wrap:anywhere}.quest h2{color:#a52429}.quest input{max-width:100%;padding:8px}.quest form,.quest label{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:6px 0}.quest .btn{background:#a52429;color:white}.quest progress{accent-color:#168c69;display:block;width:100%}</style>'+
    '<div class="quest"><h1>JTees Quest</h1><p>Verified work earns XP. Every 250 lifetime XP unlocks another level. Requests reserve XP until declined or spent. Rewards are manual and separate from payroll, benefits and game prizes.</p>';
  if(owner){
    const used=spend(s,date);
    html+=card('<h2>Philippines rewards · '+date+'</h2>Approved and fulfilled this month ₱'+used.month+' / ₱'+s.month+
      ' · This year ₱'+used.year+' / ₱'+s.year+'<p>Chicago calendar. Fulfillment rechecks the current period. Confirm availability and full cost before manual delivery.</p>'+
      form('limits',0,'Save limits',field('month',s.month,0)+field('year',s.year,0)));
    html+='<h2>Team progress</h2>'+grid(Object.keys(names).map(i=>personal(+i)));
    html+='<h2>Verify completed work</h2><p>Review the result before awarding XP. Each task can earn XP once.</p>'+
      grid(tasks.filter(t=>!s.grants.some(g=>g.task===t.id)).map(t=>card(who(t.done_by)+' · #'+t.id+' '+esc(t.title)+'<p>'+esc(t.done_note||'')+'</p>'+form('verify',t.id,'Verify & award',field('xp')))));
  }else html+=personal(id);
  html+='<h2>Reward shop</h2>'+grid((owner?[...s.shop,null]:s.shop).map((x,i)=>{
    if(owner)return card('<b>'+(x?'Edit reward':'Add a reward')+'</b>'+form('item',i,'Save reward',field('name',x?.name)+field('xp',x?.xp)+field('php',x?.php)+
      '<label><input type="checkbox" name="paused" value="yes" '+(x?.paused?'checked':'')+'> Pause</label>')+
      '<p>Wishlist · '+s.wishes.filter(w=>w.i===i).map(w=>who(w.id)).join(', ')+'</p>');
    if(x.paused)return '';
    const saved=s.wishes.some(w=>w.id===id && w.i===i);
    return card('<b>'+esc(x.name)+'</b><h2>'+x.xp+' XP · ₱'+x.php+'</h2>'+form('wish',i,saved?'♥ Remove from wishlist':'♡ Add to wishlist')+
      (profile(s,id).available>=x.xp?form('request',i,'Request reward'):'Earn more XP to redeem'));
  }));
  html+='<h2>Redemptions</h2>'+grid(s.requests.map((r,i)=>!owner&&r.id!==id?'':card(who(r.id)+' · '+r.date+'<h3>'+esc(r.name)+'</h3>'+r.xp+' XP · ₱'+r.php+' · '+r.status+' '+(r.updated||'')+
    (owner&&['Pending','Approved'].includes(r.status)?(r.status==='Pending'?form('approve',i,'Approve'):form('fulfill',i,'Mark delivered'))+form('decline',i,'Decline & return XP'):''))).filter(Boolean).reverse());
  html+='<h2>Suggestions</h2>'+(owner?'':form('suggest',0,'Suggest a reward',field('name')))+grid(s.ideas.filter(x=>owner||x.id===id).map(x=>card(who(x.id)+' · '+esc(x.name))));
  return html+'<h2>Verified XP</h2>'+grid(s.grants.filter(x=>owner||x.id===id).reverse().map(x=>card(who(x.id)+' · '+x.date+' · +'+x.xp+' XP<br>'+esc(x.title))))+'</div>';
}
function registerQuest(app,{requireAdmin,currentActor,adminPage,pool}){
  let ready;
  async function route(req,res){
    const actor=currentActor();
    res.set('Cache-Control','private, no-store');
    if(!actor || !['owner','staff'].includes(actor.kind))return res.sendStatus(403);
    const post=req.method==='POST';
    if(post && !req.is('application/x-www-form-urlencoded'))return res.sendStatus(415);
    let db;
    try {
      if(!ready)ready=pool.query('CREATE TABLE IF NOT EXISTS jtees_quest (id integer PRIMARY KEY CHECK(id=1), ledger jsonb NOT NULL)').catch(e=>{ready=null;throw e});
      await ready;
      db=await pool.connect();
      await db.query('BEGIN');
      await db.query('INSERT INTO jtees_quest(id,ledger) VALUES(1,$1) ON CONFLICT DO NOTHING',[JSON.stringify(init())]);
      const s=(await db.query('SELECT ledger FROM jtees_quest WHERE id=1'+(post?' FOR UPDATE':''))).rows[0].ledger;
      const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
      let tasks=[],names={};
      if(actor.kind==='owner'){
        if(!post || req.body.op==='verify'){
          tasks=(await db.query("SELECT t.id,t.title,t.done_note,t.done_at,t.business,t.assigned_to,t.done_by FROM staff_tasks t JOIN staff a ON a.id=t.done_by WHERE a.active AND t.business='jtees' AND t.assigned_to=t.done_by AND t.done_at IS NOT NULL AND NOT (t.id=ANY($1::int[])) ORDER BY t.done_at DESC LIMIT 100"+(post?' FOR SHARE OF t,a':''),[s.grants.map(g=>g.task)])).rows;
        }
        if(!post)names=Object.fromEntries((await db.query('SELECT id,name FROM staff WHERE active')).rows.map(x=>[x.id,x.name]));
      }else names[actor.id]=actor.name;
      if(post){
        const next=change(s,actor,req.body,date,tasks);
        await db.query('UPDATE jtees_quest SET ledger=$1 WHERE id=1',[JSON.stringify(next)]);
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
module.exports={init,profile,spend,change,render,registerQuest};
