'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {photoSource,folder}=require('../tools/lib/email-photos');
const mail=require('../tools/lib/rewards-messages');
const file=id=>({id,parents:[folder],trashed:false,mimeType:'image/jpeg',size:id.length,md5Checksum:crypto.createHash('md5').update(id).digest('hex')});
test('read only approved direct files, rotate, and drop deleted or moved photos on next request',async()=>{
  let files=['a','b','c','d','e','f'].map(file);
  files.push({...file('a'),id:'twin'},{...file('trash'),trashed:true},{...file('elsewhere'),parents:[]},{...file('video'),mimeType:'video/mp4'});
  const request=async url=>{
    if(url.includes('oauth2')) return Response.json({access_token:'fixture'});
    if(url.includes('files?')) return Response.json({files});
    return new Response(url.split('?')[0].split('/').pop(),{headers:{'content-type':'image/jpeg'}});
  };
  const cloudinary={uploader:{upload_stream:(_,cb)=>({end:b=>cb(null,{secure_url:'https://res.cloudinary.com/test/image/upload/'+b})})}};
  const load=photoSource({cloudinary,request,env:{JT_DRIVE_CLIENT_ID:'test',JT_DRIVE_CLIENT_SECRET:'test',JT_DRIVE_REFRESH_TOKEN:'test'}});
  const a=await load(),b=await load();
  assert.deepEqual([...a.photos,...b.photos].map(p=>p.url.slice(-1)).sort(),['a','b','c','d','e','f']);
  files=[file('e')];
  assert.equal((await load()).photos.length,1);
  const pick=mail.photoRotation((await load()).photos);
  assert.match(mail.render(mail.holiday[0],pick()).html,/image\/upload\/e/);
  assert.doesNotMatch(mail.render(mail.holiday[1],pick()).html,/image\/upload|images\/email/);
  files=[];
  assert.deepEqual(await load(),{state:'empty',photos:[]});
});
test('failed Drive reads omit photos and never expose credentials',async()=>{
  const load=photoSource({env:{JT_DRIVE_CLIENT_ID:'test'},request:async()=>{throw Error('private')}});
  assert.deepEqual(await load(),{state:'unavailable',photos:[]});
});
