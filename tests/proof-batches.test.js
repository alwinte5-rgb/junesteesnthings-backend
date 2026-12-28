'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const src = require('node:fs').readFileSync(require.resolve('../server.js'), 'utf8');
const PROOFS = require('../tools/lib/job-proofs');
function fixture(owner, rows) {
  const sql = [];
  const db = { release() { sql.push('released'); }, async query(q, args) {
    sql.push(q);
    if (q.includes('ANY(')) assert.deepEqual(Array.from(args[1]), ['7','8']);
    return { rows, rowCount: q.includes('ANY(') ? rows.length : 1 };
  }};
  const ctx = {
    PROOFS, pool:{ ...db, connect:async () => db }, isOwner:()=>owner, mayManageDesigns:()=>owner,
    QPHOTOS:{cloudName:()=> 'shop'}, currentActor:()=>({kind:'owner'}),
    actorLevel:()=> 'on', logActivity(){}, QUOTE_CODE_RE:/^JOB$/,
    jobPath:()=>'/job', escEmail:String, pill:String, whenShort:()=>'', requireAdmin(){},
    app:{post(path, guard, fn){ assert.equal(guard, ctx.requireAdmin); ctx.remove = fn; }}
  };
  vm.runInNewContext(src.slice(src.indexOf('async function withProofLock('), src.indexOf('/* A signature for one upload into the proofs folder')),ctx);
  const res = {sendStatus:n=>n, status:n=>({send:()=>n}),redirect:(n,url)=>url};
  return {sql, card:()=>ctx.jobProofsCard({code:'JOB'},{}),
    remove:(confirm='yes')=>ctx.remove({params:{code:'JOB'},body:{confirm,proof:['7','8']}},res)};
}
test('owner and confirmation required before database access', async ()=>{
  const staff=fixture(false,[]), owner=fixture(true,[]);
  assert.equal(await staff.remove(),403);
  assert.equal(await owner.remove('no'),400);
  assert.equal(staff.sql.length+owner.sql.length,0);
});
test('mixed or stale selection removes nothing',async ()=>{
  const f=fixture(true,[{}]);
  assert.match(await f.remove(),/protected/);
  assert.ok(f.sql.some(q=>q.includes('p.sent_at > q.proof_ok_at') && q.includes('p.quote_code = $1')));
  assert.ok(!f.sql.some(q=>q.includes('DELETE')));
});
test('eligible batch removed under job lock',async ()=>{
  const f=fixture(true,[{},{}]);
  assert.match(await f.remove(),/removed/);
  assert.match(f.sql[1],/FOR UPDATE/);
  assert.match(f.sql[3],/DELETE FROM job_proofs WHERE quote_code = \$1/);
  assert.deepEqual(f.sql.slice(-2),['COMMIT','released']);
});
test('protected proofs have no checkbox and staff have no removal button',async ()=>{
  const rows=[{id:7,url:'',protected_proof:true},{id:8,url:''}];
  const html=await fixture(true,rows).card();
  assert.match(html,/repeating-conic-gradient/);
  assert.match(html,/name="proof" value="8"/);
  assert.doesNotMatch(html,/name="proof" value="7"/);
  assert.doesNotMatch(await fixture(false,rows).card(),/Remove selected proofs/);
});
test('file picker saves both valid files around an oversized PDF and reports the failure',async ()=>{
  const html=await fixture(true,[]).card();
  assert.match(html,/type="file" multiple/);
  let change,notice,redirect;
  const saved=[];
  const inp={files:[{name:'a.jpg'},{name:'big.pdf',size:11000000},{name:'b.jpg'}],
    addEventListener:(k,fn)=>{change=fn;}};
  const form={action:'/save',querySelector:k=>k.includes('prooffile')?inp:{}};
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],{
    document:{querySelector:()=>form},location:{pathname:'/job',assign:u=>{redirect=u;}},
    URLSearchParams, FormData:class{append(){}}, alert:s=>{notice=s;},
    fetch:async (url,opts)=>{
      if(url==='/save') saved.push(opts.body.get('name'));
      return {ok:true,json:async()=>({cloud:'shop',secure_url:'example',saved:true})};
    }
  });
  await change();
  assert.deepEqual(saved,['a.jpg','b.jpg']);
  assert.match(notice,/big.pdf/);
  assert.match(redirect,/proof_msg=added/);
  assert.equal(inp.disabled,false);
});
