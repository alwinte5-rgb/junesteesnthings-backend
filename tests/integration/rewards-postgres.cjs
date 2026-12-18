'use strict';
// Disposable local database only. Never import the production server or its network clients.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const R=require('../../tools/lib/rewards');
const {Pool}=require('pg');
const src=fs.readFileSync(path.join(__dirname,'../../server.js'),'utf8');
function lift(name) {
  const start=src.indexOf('function '+name+'(');
  assert.ok(start>=0,name);
  return src.slice(start,src.indexOf('\n}',start)+2);
}
const pricing=vm.runInNewContext(`
  const TAX_RATE=0.1025, DEPOSIT_FULL_UNDER=100, DEPOSIT_PC=0.5;
  const round2=n=>Math.round((Number(n)||0)*100)/100;
  ${['depositFor','quoteDiscount','quoteTotals','quoteTax','quoteTaxable','totalsForItems','quoteWithDiscount'].map(lift).join('\n')}
  ({quoteTotals,quoteWithDiscount})
`);
async function main() {
  assert.equal(process.env.JT_LOCAL_REWARDS_TEST,'yes');
  const schema='trial_'+require('node:crypto').randomBytes(8).toString('hex');
  const pool=new Pool({host:'127.0.0.1',port:56228,user:require('node:os').userInfo().username,
    database:'postgres',ssl:false,options:'-c search_path='+schema});
  try {
    await pool.query('CREATE SCHEMA '+schema);
    const fixture=fs.readFileSync(path.join(__dirname,'rewards-fixture.sql'),'utf8');
    await pool.query(fixture);
    await pool.query(`ALTER TABLE quote_payments ADD COLUMN stripe_session text; ALTER TABLE quotes ADD COLUMN taxable boolean DEFAULT false,
      ADD COLUMN shipping_fee numeric, ADD COLUMN delivery_fee numeric, ADD COLUMN written_off numeric DEFAULT 0,
      ADD COLUMN requested_items jsonb, ADD COLUMN stripe_session text`);
    await pool.query(R.schema);
    await pool.query(`INSERT INTO quotes(code,email,created_at)
      SELECT 'TEST0'||i,CASE WHEN i<=3 THEN 'retail@example.test' ELSE 'guest@example.test' END,
      '2027-01-01 12:00Z' FROM generate_series(1,6) i;
      UPDATE quotes SET rewards_allowed=true;
      UPDATE quotes SET paid_amount=500,delivered_at='2027-01-02 12:00Z' WHERE code='TEST01';
      UPDATE quotes SET taxable=true,shipping_fee=10,delivery_fee=5 WHERE code IN ('TEST02','TEST03')`);
    const rewards=R.service({pool,...pricing,isValidEmail:e=>e.includes('@'),clock:()=>new Date('2027-01-10T12:00Z')});
    const get=async code=>(await pool.query('SELECT * FROM quotes WHERE code=$1',[code])).rows[0];
    const before=await Promise.all(['TEST02','TEST03'].map(get));
    for (const [codes,action] of [[['TEST02','TEST03'],'redeem'],[['TEST04','TEST05'],'JTEES25']]) {
      const results=await Promise.allSettled(codes.map(code=>rewards.run({code,action,verified:'yes'})));
      assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
      assert.equal(results.find(r=>r.status==='rejected').reason.message,'Unavailable');
    }
    const winner=(await pool.query("SELECT * FROM quotes WHERE discount_note='Rewards credit'")).rows[0];
    assert.deepEqual([winner.discount_value,winner.tax,winner.total,winner.deposit].map(Number),[15,49.71,549.71,274.86]);
    assert.equal(await rewards.attachCheckout(before.find(q=>q.id===winner.id),'stale'),false);
    const attached=await Promise.all(['page1','page2'].map(id=>rewards.attachCheckout(winner,id)));
    assert.equal(attached.filter(Boolean).length,1);
    await pool.query("INSERT INTO stripe_disputes VALUES ('TEST01','needs_response')");
    const balance=async()=>(await rewards.run({code:'TEST01',action:'lookup'})).balance;
    assert.equal(await balance(),-1500);
    await pool.query("UPDATE stripe_disputes SET status='won'");
    assert.equal(await balance(),0);
    // Exercise the actual payment handler with a local processor double.
    const start=src.indexOf("app.get(['/q/:code/pay/card'");
    const block=src.slice(start,src.indexOf('\n});',start)+4);
    let card, charged, status='complete';
    const sandbox={
      app:{get:(_,fn)=>{card=fn;}},pool,REWARDS:R,rewards,quoteTotals:pricing.quoteTotals,
      QUOTE_CODE_RE:/^[A-Z0-9]{6}$/,quoteMissBudget:{exhausted:()=>false},
      TAXCERT:{quoteNeedsCertificate:()=>false},PUBLIC_BASE_URL:'https://example.test',
      process:{env:{STRIPE_SECRET_KEY:'fixture'}},URLSearchParams,AbortSignal,
      round2:n=>Math.round(n*100)/100,CARD_FEE:0.03,cardFee:n=>n*0.03,
      expireCheckoutSession:async()=>false,
      fetch:async(url,opts)=>({ok:true,json:async()=>{
        if (opts.method!=='POST') return {status,client_reference_id:'TEST06',payment_status:'paid'};
        charged=new URLSearchParams(opts.body).get('line_items[0][price_data][unit_amount]');
        return {id:'replacement',url:'https://example.test/pay'};
      }})
    };
    vm.runInNewContext(block,sandbox);
    await pool.query("UPDATE quotes SET stripe_session='deposit',paid_amount=250 WHERE code='TEST06'");
    const pay=async()=>{
      let dest;
      await card({params:{code:'TEST06'},path:'/q/TEST06/pay/balance'},
        {redirect:(...args)=>{dest=args.at(-1);}});
      return dest;
    };
    assert.equal(await pay(),'/q/TEST06');
    assert.equal(charged,undefined);
    await pool.query("INSERT INTO quote_payments(quote_code,amount,stripe_session) VALUES('TEST06',250,'deposit')");
    assert.equal(await pay(),'https://example.test/pay');
    assert.equal(charged,'25000');
    status='expired';
    assert.equal(await pay(),'https://example.test/pay');
    console.log('PostgreSQL race, quote pricing, session and dispute checks passed');
    const email='shopper@example.test';
    const plain={id:21,meta:{ref:'',email,net:50000,created:'2027-01-02T06:00:00Z'},
      total:550,paid:550,refunded:0,status:'complete'};
    const feed=[plain];
    let now=new Date('2027-01-10T12:00Z');
    const svc=R.service({pool,...pricing,isValidEmail:e=>e.includes('@'),clock:()=>now,
      studioFeed:async({after,ids})=>feed.filter(o=>ids?ids.split(',').includes(String(o.id)):o.id>after)});
    const member=()=>svc.profile({email});
    assert.equal((await member()).balance,0);
    await svc.refreshStudio();
    await svc.refreshStudio();
    const dashboard=await member();
    assert.equal(dashboard.balance,1500);
    assert.equal(dashboard.tier,'Gold');
    assert.ok(!JSON.stringify(dashboard).includes(email));
    assert.ok(!JSON.stringify(dashboard).includes('studio-'));
    assert.equal((await svc.profile({email:'other@example.test'})).balance,0);
    const reserve={email,action:'reserve',benefit:'redeem',subtotal:10000,total:8500,net:8500,expected:1500,verified:true};
    await assert.rejects(svc.studio({...reserve,verified:false}));
    await svc.profile({email,owner:true,action:'pause'});
    await assert.rejects(svc.studio(reserve));
    await svc.profile({email,owner:true,action:'resume'});
    await assert.rejects(svc.studio({...reserve,expected:1400}));
    const lost=await svc.studio(reserve);
    const claim=ref=>({...reserve,ref,action:'claim'});
    await assert.rejects(svc.studio({...claim(lost.ref),email:'other@example.test'}));
    await assert.rejects(svc.studio({email,action:'bind',order:22,ref:lost.ref}));
    now=new Date('2027-01-10T12:05Z');
    assert.equal((await member()).balance,1500);
    await assert.rejects(svc.studio(claim(lost.ref)));
    const failed=await svc.studio(reserve);
    await svc.studio(claim(failed.ref));
    const abort={email,action:'abort',ref:failed.ref};
    await assert.rejects(svc.studio({...abort,email:'other@example.test'}));
    await svc.studio(abort);
    await svc.studio(abort);
    assert.equal((await member()).balance,1500);
    await assert.rejects(svc.studio({email,action:'bind',order:22,ref:failed.ref}));
    const hold=await svc.studio(reserve);
    await assert.rejects(svc.studio({...claim(hold.ref),expected:1000}));
    const claims=await Promise.allSettled([svc.studio(claim(hold.ref)),svc.studio(claim(hold.ref))]);
    assert.equal(claims.filter(x=>x.status==='fulfilled').length,1);
    now=new Date('2027-01-10T13:00Z');
    await assert.rejects(svc.studio(reserve));
    assert.equal((await member()).balance,0);
    feed.push({id:22,meta:{ref:hold.ref,email,net:8500,created:plain.meta.created},total:85,paid:85,refunded:0,status:'complete'});
    const recovery={owner:true,email,action:'match',order:'22'};
    await assert.rejects(svc.profile({...recovery,owner:false}));
    await assert.rejects(svc.profile({...recovery,email:'other@example.test'}));
    await assert.rejects(svc.profile({...recovery,order:'21'}));
    feed[1].total=86;
    await assert.rejects(svc.profile(recovery));
    assert.equal((await svc.profile({email,owner:true})).pending,1);
    feed[1].total=85;
    assert.equal((await svc.profile(recovery)).pending,0);
    await assert.rejects(svc.profile(recovery));
    await svc.refreshStudio();
    await assert.rejects(svc.studio({...abort,ref:hold.ref}));
    assert.equal((await member()).balance,425);
    feed[1].refunded=85;
    await svc.refreshStudio();
    assert.equal((await member()).balance,1500);
    await svc.profile({email,owner:true,action:'exclude',order:21});
    assert.equal((await member()).balance,0);
    await svc.profile({email,owner:true,action:'include',order:21});
    await pool.query("INSERT INTO quotes(code,email,created_at,rewards_allowed) VALUES('TEST07',$1,'2027-01-06T12:00Z',true)",[email]);
    await assert.rejects(svc.run({code:'TEST07',customer:'other@example.test',action:'allow'}));
    const cross=await Promise.allSettled([svc.run({code:'TEST07',action:'redeem',verified:'yes'}),svc.studio(reserve)]);
    assert.equal(cross.filter(x=>x.status==='fulfilled').length,1);
    const holiday={email:'guest@example.test',action:'preview',benefit:'JTEES25',subtotal:10000};
    await assert.rejects(svc.studio(holiday));
    console.log('Dashboard isolation, studio refunds, checkout competition and account management passed');
    const a='one@company.test',b='two@company.test';
    const businessSvc=R.service({pool,...pricing,isValidEmail:e=>e.includes('@'),clock:()=>now,
      studioOrders:async()=>({orders:[]}),partners:async()=>({businesses:[{id:31,status:'active',members:[{email:a},{email:b}]}]})});
    await pool.query("INSERT INTO quotes(code,email,created_at,rewards_allowed) VALUES('BIZ001',$1,'2027-01-06T12:00Z',true)",[a]);
    for (const address of [a,b]) {
      await businessSvc.profile({email:address});
      await businessSvc.profile({email:address,owner:true,action:'link',business:'31',verified:'yes'});
    }
    const welcome={email:b,business:'31',addresses:[a,b],verified:true,benefit:'welcome',subtotal:50000,action:'reserve',expected:7500,total:42500,net:42500};
    await assert.rejects(businessSvc.studio({...welcome,verified:false}));
    await assert.rejects(businessSvc.studio({...welcome,net:40000}));
    await pool.query("UPDATE quotes SET promo_code='MAIL15',promo_business_id=31 WHERE code='BIZ001'");
    await assert.rejects(businessSvc.studio(welcome));
    await pool.query("UPDATE quotes SET promo_code=NULL,promo_business_id=NULL WHERE code='BIZ001'");
    const offers=await Promise.allSettled([businessSvc.run({action:'welcome',code:'BIZ001',verified:'yes'}),businessSvc.studio(welcome)]);
    assert.equal(offers.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(offers.find(x=>x.status==='rejected').reason.message,'Unavailable');
    console.log('Unclaimed expiry, abort, legacy MAIL15 and shared business welcome checks passed');
    const startReport=await businessSvc.overview();
    const change={email:a,owner:true,action:'adjust',verified:'yes',direction:'credit',amount:'15.01',
      account:'business:31',reason:'Private correction',requestId:require('node:crypto').randomUUID()};
    await Promise.all([businessSvc.profile(change),businessSvc.profile(change)]);
    const endReport=await businessSvc.overview();
    assert.equal(endReport.outstanding-startReport.outstanding,1501);
    assert.equal(endReport.members.find(x=>x.email===b).balance,1501);
    const sharedView=await businessSvc.profile({email:b,business:'31'});
    assert.equal(sharedView.balance,1501);
    assert.equal(sharedView.spend,0);
    assert.equal(sharedView.history,undefined);
    await assert.rejects(businessSvc.profile({...change,amount:'16'}));
    for (const bad of [{amount:'1.009'},{amount:'0'},{reason:'  '},{account:'business:32'},{verified:''},
      {direction:'debit',amount:'15.02'}])
      await assert.rejects(businessSvc.profile({...change,...bad,requestId:require('node:crypto').randomUUID()}));
    const debit=await businessSvc.profile({...change,direction:'debit',requestId:require('node:crypto').randomUUID()});
    assert.equal(debit.balance,0);
    assert.equal(debit.history.filter(x=>x.label.includes('Private correction')).length,2);
    assert.equal((await businessSvc.overview()).outstanding,startReport.outstanding);
    console.log('Shared liability, adjustment validation, replay and privacy passed');
    const personal='transfer@example.test';
    const transferSvc=R.service({pool,...pricing,isValidEmail:e=>e.includes('@'),clock:()=>now,
      partners:async()=>({businesses:[{id:31,status:'active',members:[{email:personal}]}]})});
    const link={email:personal,owner:true,action:'link',business:'31',verified:'yes'};
    const purchase={...plain,id:23,meta:{...plain.meta,email:personal}};
    feed.push(purchase);
    await svc.refreshStudio();
    assert.equal((await svc.profile({email:personal})).balance,1500);
    await assert.rejects(transferSvc.profile(link));
    const confirmed={...link,transfer:'yes'};
    await assert.rejects(transferSvc.profile({...confirmed,verified:''}));
    const transferred=await transferSvc.profile(confirmed);
    assert.equal(transferred.balance,1500);
    assert.equal(transferred.spend,0);
    await assert.rejects(transferSvc.profile(confirmed));
    await assert.rejects(svc.profile({email:personal}));
    assert.equal((await businessSvc.profile({email:b,business:'31'})).balance,1500);
    purchase.refunded=550;
    await svc.refreshStudio();
    assert.equal((await businessSvc.profile({email:b,business:'31'})).balance,0);
    console.log('Consent, personal earnings, shared access and post-transfer refund passed');
    if (process.argv.includes('--browser')) {
      const app=require('express')();
      app.use(require('express').urlencoded({extended:false}));
      let role='owner';
      const handler=vm.runInNewContext('async '+lift('rewardsPage')+'; rewardsPage',{
        emailPhotos:async()=>({photos:null,state:'unconfigured'}),REWARDS:R,REWARD_MAIL:require('../../tools/lib/rewards-messages'),rewards,pool,currentActor:()=>({kind:role}),adminPage:(_,html)=>html,
        escHtml:s=>String(s),QUOTE_CODE_RE:/^[A-Z0-9]{6}$/,brevoAllContacts:async()=>['guest','free','blocked','sent'].map(name=>({
          email:name+'@example.test',emailBlacklisted:false,listIds:[9]})),process:{env:{JT_REWARDS_CONSENT_LIST_ID:'9'}}
      });
      await pool.query('CREATE TABLE email_optouts(email text); CREATE TABLE campaign_emails(email text,campaign text,created_at timestamptz)');
      await pool.query("INSERT INTO email_optouts VALUES ('blocked@example.test'); INSERT INTO campaign_emails VALUES('sent@example.test','jtees25-2026',now())");
      role='staff';
      let denied;
      await handler({method:'GET'},{sendStatus:n=>{denied=n;}});
      assert.equal(denied,404);
      role='owner';
      const ui={REWARDS:R,rewards:svc,currentActor:()=>({kind:role}),escHtml:String,isValidEmail:e=>e.includes('@'),
        money:n=>'$'+n.toFixed(2)};
      const cardView=vm.runInNewContext('async '+lift('customerRewards')+'; customerRewards',ui);
      const postStart=src.indexOf("app.post('/admin/customer/rewards'");
      vm.runInNewContext(src.slice(postStart,src.indexOf('\n});',postStart)+4),{...ui,app,requireAdmin:(_req,_res,next)=>next()});
      app.get('/admin/customer',async(req,res)=>res.send(await cardView(req.query.q,false)));
      role='staff';
      assert.equal(await cardView(email,false),'');
      role='owner';
      app.all('/admin/rewards',handler);
      const server=app.listen(56229,'127.0.0.1');
      try { await new Promise((resolve,reject)=>{
        const child=require('node:child_process').spawn('python',['-u',path.join(__dirname,'rewards-browser.py')],{stdio:'inherit'});
        child.on('exit',n=>n===0?resolve():reject(new Error('Browser test failed')));
      }); } finally {server.close();}
    }
  } finally {await pool.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');await pool.end();}
}
main().catch(e=>{console.error(e.message,e.stack.split("\n").filter(x=>x.includes("rewards-postgres.cjs")).slice(0,2));process.exitCode=1;});
