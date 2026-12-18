import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(process.cwd()+'/server.js');
// Local fixtures only. MySQL storage and the email login are test doubles.
// Supply the optional PHP packages via NODE_PATH. Do not load server.js.
assert.equal(process.env.JT_LOCAL_REWARDS_TEST,'yes');
const {PHP}=require('@php-wasm/universal');
const {loadNodeRuntime}=require('@php-wasm/node');
const schema='bridge_'+crypto.randomBytes(8).toString('hex');
const src=fs.readFileSync('server.js','utf8');
const app=require('express')();
app.use(require('express').json());
const R=require('./tools/lib/rewards');
const pool=new (require('pg').Pool)({host:'127.0.0.1',database:'postgres',port:56228,user:os.userInfo().username,ssl:false,options:'-c search_path='+schema});
const lift=name=>{let i=src.indexOf('function '+name+'(');assert.ok(i>0);return src.slice(i,src.indexOf('\n}',i)+2)};
const start=src.indexOf("app.post('/api/rewards'");
const route=src.slice(start,src.indexOf('\n});',start)+4);
const feed=[];
const rewards=R.service({pool,isValidEmail:e=>e.includes('@'),clock:()=>new Date('2027-01-20T12:00Z'),
 quoteTotals:q=>({subtotal:Number(q.subtotal),total:Number(q.total),discount:Number(q.discount_value)}),
 studioFeed:async({ids,after})=>feed.filter(x=>ids?ids.split(',').includes(String(x.id)):x.id>after)});
const auth=crypto.randomBytes(24).toString('hex');
vm.runInNewContext(lift('hexEqual')+'\n'+lift('requireInternalKey')+'\n'+route,
 {app,REWARDS:R,rewards,process:{env:{JT_INTERNAL_KEY:auth}},Buffer,crypto});
const server=app.listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
async function request(payload,authenticated=true){
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/rewards',{method:'POST',headers:{'content-type':'application/json','X-JT-Key':authenticated?auth:''},body:JSON.stringify(payload)});
 return [r.status,await r.json().catch(()=>null)];
}
try{
 await pool.query('CREATE SCHEMA '+schema);
 await pool.query(fs.readFileSync('tests/integration/rewards-fixture.sql','utf8'));
 await pool.query(R.schema);
 await pool.query("INSERT INTO quotes(code,email,created_at,delivered_at,paid_amount,rewards_allowed) VALUES('BRIDGE','alice@example.test','2027-01-02T12:00Z','2027-01-03T12:00Z',500,true)");
 const profile={email:'alice@example.test',verified:true,action:'dashboard'};
 assert.equal((await request(profile,false))[0],403);
 assert.equal((await request({...profile,verified:false}))[0],403);
 assert.equal((await request({...profile,action:'pause'}))[0],400);
 assert.equal((await request({...profile,action:'reserve'}))[0],409);
 const php=new PHP(await loadNodeRuntime('8.3'));
 const read=name=>fs.readFileSync((process.env.JT_DESIGNER_DIR||'../lumise-designer')+'/'+name,'utf8');
 const connector=read('php_connector.php');
 const lo=connector.indexOf("        require_once __DIR__ . '/jt-rewards.php';",connector.indexOf('function save_order'));
 const hi=connector.indexOf('/* The rush fee',lo);
 const next=connector.indexOf('if (jt_rewards_on() && filter_var($rewardEmail',hi);
 const last=connector.indexOf('if ($jt_hold && $order_id',next);
 assert.ok(lo>0&&hi>lo&&next>hi&&last>next);
 php.writeFile('/internal/jt-rewards.php',read('jt-rewards.php'));
 const actions=[];
 php.onMessage(async raw=>{let p=JSON.parse(raw);actions.push(p.action);return JSON.stringify(await request(p))});
 const pre=`<?php
 putenv('JT_REWARDS=on');
 function jt_customer(){return ['email'=>'alice@example.test','id'=>1];}
 function jt_partners_on(){return false;}
 function jt_biz_backend($path,$payload,$timeout){return json_decode(post_message_to_js(json_encode($payload)),true);}
 function jt_px(){return 'test_';}
 function jt_db(){return $GLOBALS['db'];}
 class ShopDB{
   public $order=null;
   function rawQuery($sql){return [['matches_found'=>0]];}
   function insert($table,$order){$this->order=$order;return 72;}
 }
 class Cart{
   public $s=[];
   function set_session($k,$v){$this->s[$k]=$v;}
   function get_session($k){return $this->s[$k]??null;}
   function save(){
    global $db;
    $order_total=$jt_sub=100;
    $jt_pieces=1;
    ${connector.slice(lo,hi)}
    $order_data=['total'=>$order_total];
    ${connector.slice(next,last)}
    return $db->order;
   }
 }
 $db=new ShopDB();
 $lumise=(object)['connector'=>new Cart()];
 $cart=$lumise->connector;
 require '/internal/jt-rewards.php';
 `;
 const run=async code=>{let r=await php.run({code:pre+code});if(r.exitCode)throw Error('PHP failed');return r.text};
 const html=await run('jt_rewards_dashboard();');
 assert.ok(html.includes('$15.00')&&html.includes('Gold')&&!html.includes('BRIDGE'));
 const order=JSON.parse(await run(`
 $cart->set_session('lumise_cart',['items'=>[['price'=>['total'=>100]]]]);
 $_POST=['email'=>'alice@example.test','jt_rewards_nonce'=>jt_rewards_nonce(),'jt_reward_shown'=>1500];
 if(!jt_rewards_select('REWARDS')) exit(1);
 echo json_encode($cart->save());`));
 assert.equal(order.total,85);
 assert.deepEqual(actions,['dashboard','preview','reserve','claim','bind']);
 assert.equal((await request(profile))[1].balance,0);
 feed.push({meta:JSON.parse(order.jt_rewards_meta),id:72,total:order.total,paid:85,refunded:0,status:'complete'});
 await rewards.refreshStudio();
 assert.equal((await request(profile))[1].balance,425);
 feed[0].refunded=85;
 await rewards.refreshStudio();
 assert.equal((await request(profile))[1].balance,1500);
 assert.equal((await request({...profile,email:'other@example.test'}))[1].balance,0);
 console.log('PASS PHP dashboard -> Express -> PostgreSQL -> designer order -> completion -> full refund. Authentication and account separation passed.');
} finally {
 server.close();
 try { await pool.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE'); }
 finally { await pool.end(); }
}
process.exit(0)
